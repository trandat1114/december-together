import type { Gpu } from '../gpu/device';
import { lookAt, mat4, multiply, ortho, type Vec3 } from '../math/mat4';
import type { IsoCamera } from './camera';
import { FRAME_BYTES, FrameUniforms } from './frame';
import { VERTEX_STRIDE, type MeshData } from './meshBuilder';
import commonWgsl from './shaders/common.wgsl?raw';
import meshWgsl from './shaders/mesh.wgsl?raw';
import postWgsl from './shaders/post.wgsl?raw';
import skyWgsl from './shaders/sky.wgsl?raw';

export const INSTANCE_FLOATS = 8;
const HDR: GPUTextureFormat = 'rgba16float';
const DEPTH: GPUTextureFormat = 'depth32float';

export interface DrawRange {
  mesh: number;
  first: number;
  count: number;
}

/** Hooks for effects that render inside the main HDR pass (snow, smoke). */
export interface PassContributor {
  compute?(encoder: GPUCommandEncoder): void;
  draw(pass: GPURenderPassEncoder): void;
}

/**
 * Optional GPU pass timing (implemented by the profiler with 'timestamp-query').
 * Pass names: 'shadow' | 'main' | 'bloom' | 'composite'. Return undefined when timing is off/unsupported.
 */
export interface PassTimer {
  timestampWrites(pass: string, edge: 'begin' | 'end' | 'both'): GPURenderPassTimestampWrites | undefined;
  /** Encode query resolution/copies after all passes (before finish). */
  resolve(encoder: GPUCommandEncoder): void;
  /** Called right after queue.submit (start async readback here, never block). */
  submitted(): void;
}

/** Hook for screen-space overlays drawn after tone mapping (canvas UI). */
export interface OverlayContributor {
  draw(pass: GPURenderPassEncoder): void;
}

interface GpuMesh {
  vb: GPUBuffer;
  ib: GPUBuffer;
  indexFormat: GPUIndexFormat;
  indexCount: number;
  triangles: number;
}

interface Targets {
  width: number;
  height: number;
  msaaColor: GPUTexture;
  msaaDepth: GPUTexture;
  hdr: GPUTexture;
  bloom: GPUTexture[];
  postBindGroups: { prefilter: GPUBindGroup; down: GPUBindGroup[]; up: GPUBindGroup[]; composite0: GPUBindGroup; composite1: GPUBindGroup };
  postUniforms: GPUBuffer[];
}

export interface RendererStats {
  drawCalls: number;
  triangles: number;
  instances: number;
  width: number;
  height: number;
}

export class Renderer {
  readonly frame = new FrameUniforms();
  readonly device: GPUDevice;
  readonly sampleCount = 4;
  bloomThreshold = 1.25;
  bloomIntensity = 0.42;
  shadowSize = 2048;
  shadowCenter: Vec3 = [0, 0, 0];
  shadowRadius = 17;
  readonly frameBuffer: GPUBuffer;
  readonly stats: RendererStats = { drawCalls: 0, triangles: 0, instances: 0, width: 0, height: 0 };

  private readonly gpu: Gpu;
  private meshes: GpuMesh[] = [];
  private instanceBuffer: GPUBuffer;
  private instanceCapacity = 4096;
  private draws: DrawRange[] = [];
  private shadowTex: GPUTexture;
  private frameBGL: GPUBindGroupLayout;
  private mainBindGroup!: GPUBindGroup;
  private shadowBindGroup: GPUBindGroup;
  private meshPipeline: GPURenderPipeline;
  private shadowPipeline: GPURenderPipeline;
  private skyPipeline: GPURenderPipeline;
  private postPipelines: Record<'prefilter' | 'down' | 'up' | 'composite', GPURenderPipeline>;
  private linearSampler: GPUSampler;
  private targets: Targets | null = null;
  private contributors: PassContributor[] = [];
  /** Optional GPU timer (profiler). */
  timer: PassTimer | null = null;
  /** CPU time spent encoding + submitting the last frame (ms). */
  lastEncodeMs = 0;
  private overlays: OverlayContributor[] = [];
  private lightView = mat4();
  private lightProj = mat4();
  private lightViewProj = mat4();

  constructor(gpu: Gpu) {
    this.gpu = gpu;
    const device = (this.device = gpu.device);
    this.frameBuffer = device.createBuffer({ size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'frame' });
    this.instanceBuffer = this.createInstanceBuffer(this.instanceCapacity);
    this.shadowTex = device.createTexture({
      size: [this.shadowSize, this.shadowSize],
      format: DEPTH,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      label: 'shadow-map',
    });
    this.linearSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

    const all = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    this.frameBGL = device.createBindGroupLayout({
      label: 'frame-bgl',
      entries: [
        { binding: 0, visibility: all | GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      ],
    });
    const shadowBGL = device.createBindGroupLayout({
      label: 'shadow-bgl',
      entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }],
    });
    this.shadowBindGroup = device.createBindGroup({ layout: shadowBGL, entries: [{ binding: 0, resource: { buffer: this.frameBuffer } }] });
    this.createMainBindGroup();

    const meshModule = device.createShaderModule({ code: commonWgsl + meshWgsl, label: 'mesh.wgsl' });
    const vertexBuffers: GPUVertexBufferLayout[] = [
      {
        arrayStride: VERTEX_STRIDE,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'unorm8x4' },
          { shaderLocation: 3, offset: 28, format: 'unorm8x4' },
        ],
      },
      {
        arrayStride: INSTANCE_FLOATS * 4,
        stepMode: 'instance',
        attributes: [
          { shaderLocation: 4, offset: 0, format: 'float32x4' },
          { shaderLocation: 5, offset: 16, format: 'float32x4' },
        ],
      },
    ];
    this.meshPipeline = device.createRenderPipeline({
      label: 'mesh',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.frameBGL] }),
      vertex: { module: meshModule, entryPoint: 'vs', buffers: vertexBuffers },
      fragment: { module: meshModule, entryPoint: 'fs', targets: [{ format: HDR }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less' },
      multisample: { count: this.sampleCount },
    });
    this.shadowPipeline = device.createRenderPipeline({
      label: 'shadow',
      layout: device.createPipelineLayout({ bindGroupLayouts: [shadowBGL] }),
      vertex: { module: meshModule, entryPoint: 'vs_shadow', buffers: vertexBuffers },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less', depthBias: 3, depthBiasSlopeScale: 2.5 },
    });
    const skyModule = device.createShaderModule({ code: commonWgsl + skyWgsl, label: 'sky.wgsl' });
    const skyBGL = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
    this.skyPipeline = device.createRenderPipeline({
      label: 'sky',
      layout: device.createPipelineLayout({ bindGroupLayouts: [skyBGL] }),
      vertex: { module: skyModule, entryPoint: 'vs' },
      fragment: { module: skyModule, entryPoint: 'fs', targets: [{ format: HDR }] },
      // drawn after the opaque meshes at the far plane: only pixels nothing covers run the (aurora) sky shader
      depthStencil: { format: DEPTH, depthWriteEnabled: false, depthCompare: 'less-equal' },
      multisample: { count: this.sampleCount },
    });
    this.skyBindGroup = device.createBindGroup({ layout: skyBGL, entries: [{ binding: 0, resource: { buffer: this.frameBuffer } }] });

    const postModule = device.createShaderModule({ code: postWgsl, label: 'post.wgsl' });
    const postBGL0 = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    const postBGL1 = device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } }],
    });
    this.postBGL0 = postBGL0;
    this.postBGL1 = postBGL1;
    const postLayout = device.createPipelineLayout({ bindGroupLayouts: [postBGL0] });
    const mk = (entryPoint: string, format: GPUTextureFormat, additive = false, layout = postLayout): GPURenderPipeline =>
      device.createRenderPipeline({
        label: `post-${entryPoint}`,
        layout,
        vertex: { module: postModule, entryPoint: 'vs' },
        fragment: {
          module: postModule,
          entryPoint,
          targets: [
            additive
              ? { format, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } }
              : { format },
          ],
        },
      });
    this.postPipelines = {
      prefilter: mk('fs_prefilter', HDR),
      down: mk('fs_down', HDR),
      up: mk('fs_up', HDR, true),
      composite: mk('fs_composite', gpu.format, false, device.createPipelineLayout({ bindGroupLayouts: [postBGL0, postBGL1] })),
    };
  }

  private skyBindGroup: GPUBindGroup;
  private postBGL0: GPUBindGroupLayout;
  private postBGL1: GPUBindGroupLayout;

  get frameBindGroupLayout(): GPUBindGroupLayout {
    return this.frameBGL;
  }

  get hdrFormat(): GPUTextureFormat {
    return HDR;
  }

  get depthFormat(): GPUTextureFormat {
    return DEPTH;
  }

  get swapFormat(): GPUTextureFormat {
    return this.gpu.format;
  }

  addContributor(c: PassContributor): void {
    this.contributors.push(c);
  }

  addOverlay(o: OverlayContributor): void {
    this.overlays.push(o);
  }

  private createMainBindGroup(): void {
    this.mainBindGroup = this.device.createBindGroup({
      layout: this.frameBGL,
      entries: [
        { binding: 0, resource: { buffer: this.frameBuffer } },
        { binding: 1, resource: this.shadowTex.createView() },
        { binding: 2, resource: this.device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' }) },
      ],
    });
  }

  private createInstanceBuffer(capacity: number): GPUBuffer {
    return this.device.createBuffer({
      size: capacity * INSTANCE_FLOATS * 4,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      label: 'instances',
    });
  }

  /** Upload an immutable mesh; returns its id. */
  addMesh(src: MeshData, label = 'mesh'): number {
    const vb = this.device.createBuffer({ size: Math.max(4, src.vertexData.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, label: `${label}-vb` });
    this.device.queue.writeBuffer(vb, 0, src.vertexData);
    const ib = this.device.createBuffer({ size: Math.max(4, src.indexData.byteLength), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, label: `${label}-ib` });
    this.device.queue.writeBuffer(ib, 0, src.indexData.buffer, src.indexData.byteOffset, src.indexData.byteLength);
    this.meshes.push({
      vb,
      ib,
      indexFormat: src.indexData instanceof Uint32Array ? 'uint32' : 'uint16',
      indexCount: src.indexCount,
      triangles: src.indexCount / 3,
    });
    return this.meshes.length - 1;
  }

  meshTriangles(id: number): number {
    return this.meshes[id]?.triangles ?? 0;
  }

  /** Upload instance data (8 floats per instance) and the per-mesh draw ranges for this frame. */
  setInstances(data: Float32Array, instanceCount: number, draws: readonly DrawRange[]): void {
    if (instanceCount > this.instanceCapacity) {
      this.instanceBuffer.destroy();
      while (this.instanceCapacity < instanceCount) this.instanceCapacity *= 2;
      this.instanceBuffer = this.createInstanceBuffer(this.instanceCapacity);
    }
    if (instanceCount > 0) {
      this.device.queue.writeBuffer(this.instanceBuffer, 0, data.buffer, data.byteOffset, instanceCount * INSTANCE_FLOATS * 4);
    }
    this.draws = draws.slice();
  }

  resize(width: number, height: number): void {
    width = Math.max(1, Math.floor(width));
    height = Math.max(1, Math.floor(height));
    if (this.targets && this.targets.width === width && this.targets.height === height) return;
    if (this.targets) {
      this.targets.msaaColor.destroy();
      this.targets.msaaDepth.destroy();
      this.targets.hdr.destroy();
      for (const t of this.targets.bloom) t.destroy();
      for (const b of this.targets.postUniforms) b.destroy();
    }
    const d = this.device;
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const msaaColor = d.createTexture({ size: [width, height], format: HDR, sampleCount: this.sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'msaa-color' });
    const msaaDepth = d.createTexture({ size: [width, height], format: DEPTH, sampleCount: this.sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'msaa-depth' });
    const hdr = d.createTexture({ size: [width, height], format: HDR, usage, label: 'hdr' });
    const bloom: GPUTexture[] = [];
    let bw = width;
    let bh = height;
    for (let i = 0; i < 5; i++) {
      bw = Math.max(1, Math.floor(bw / 2));
      bh = Math.max(1, Math.floor(bh / 2));
      bloom.push(d.createTexture({ size: [bw, bh], format: HDR, usage, label: `bloom-${i}` }));
    }
    const postUniforms: GPUBuffer[] = [];
    const ubuf = (x: number, y: number, z: number): GPUBuffer => {
      const b = d.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      d.queue.writeBuffer(b, 0, new Float32Array([x, y, z, 0]));
      postUniforms.push(b);
      return b;
    };
    const bg = (tex: GPUTexture, buf: GPUBuffer): GPUBindGroup =>
      d.createBindGroup({
        layout: this.postBGL0,
        entries: [
          { binding: 0, resource: tex.createView() },
          { binding: 1, resource: this.linearSampler },
          { binding: 2, resource: { buffer: buf } },
        ],
      });
    const prefilter = bg(hdr, ubuf(1 / width, 1 / height, this.bloomThreshold));
    const down: GPUBindGroup[] = [];
    for (let i = 1; i < bloom.length; i++) {
      const s = bloom[i - 1]!;
      down.push(bg(s, ubuf(1 / s.width, 1 / s.height, 0)));
    }
    const up: GPUBindGroup[] = [];
    for (let i = bloom.length - 1; i > 0; i--) {
      const s = bloom[i]!;
      up.push(bg(s, ubuf(1 / s.width, 1 / s.height, 0)));
    }
    const compositeUniform = ubuf(1 / width, 1 / height, this.bloomIntensity);
    const composite0 = bg(hdr, compositeUniform);
    const composite1 = d.createBindGroup({ layout: this.postBGL1, entries: [{ binding: 0, resource: bloom[0]!.createView() }] });
    this.targets = { width, height, msaaColor, msaaDepth, hdr, bloom, postUniforms, postBindGroups: { prefilter, down, up, composite0, composite1 } };
    this.stats.width = width;
    this.stats.height = height;
  }

  /** Fit the directional moon shadow map around `shadowCenter` (texel-snapped to avoid shimmer). */
  private updateShadowMatrix(): void {
    const md = [this.frame.get('moonDir', 0), this.frame.get('moonDir', 1), this.frame.get('moonDir', 2)] as const;
    const R = this.shadowRadius;
    const c = this.shadowCenter;
    const eye: Vec3 = [c[0] - md[0] * 60, c[1] - md[1] * 60, c[2] - md[2] * 60];
    lookAt(this.lightView, eye, c, [0, 1, 0]);
    ortho(this.lightProj, -R, R, -R, R, 1, 140);
    multiply(this.lightViewProj, this.lightProj, this.lightView);
    // snap translation to whole shadow texels
    const texelNdc = 2 / this.shadowSize;
    this.lightViewProj[12] = Math.round(this.lightViewProj[12]! / texelNdc) * texelNdc;
    this.lightViewProj[13] = Math.round(this.lightViewProj[13]! / texelNdc) * texelNdc;
    this.frame.setMat('lightViewProj', this.lightViewProj);
  }

  render(camera: IsoCamera, time: number): void {
    const t = this.targets;
    if (!t) return;
    const d = this.device;
    const f = this.frame;
    camera.setViewport(t.width, t.height);
    f.setMat('viewProj', camera.viewProj);
    f.setVec('camRight', ...camera.right, 0);
    f.setVec('camUp', ...camera.up, 0);
    f.setVec('camFwd', ...camera.forward, time);
    f.setVec('viewport', t.width, t.height, 1 / t.width, 1 / t.height);
    f.setVec('focus', camera.current.x, camera.focusY, camera.current.z, camera.current.zoom);
    f.data[64 + 2] = 1 / this.shadowSize;
    this.updateShadowMatrix();
    d.queue.writeBuffer(this.frameBuffer, 0, f.data);

    const cpuStart = performance.now();
    const tw = this.timer;
    const enc = d.createCommandEncoder({ label: 'frame' });
    for (const c of this.contributors) c.compute?.(enc);

    // 1) moon shadow map
    const sp = enc.beginRenderPass({
      label: 'shadow',
      colorAttachments: [],
      depthStencilAttachment: { view: this.shadowTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
      timestampWrites: tw?.timestampWrites('shadow', 'both'),
    });
    sp.setPipeline(this.shadowPipeline);
    sp.setBindGroup(0, this.shadowBindGroup);
    this.drawMeshes(sp, false);
    sp.end();

    // 2) main HDR pass: sky, opaque geometry, particles
    const mp = enc.beginRenderPass({
      label: 'main',
      colorAttachments: [{ view: t.msaaColor.createView(), resolveTarget: t.hdr.createView(), loadOp: 'clear', storeOp: 'discard', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      depthStencilAttachment: { view: t.msaaDepth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      timestampWrites: tw?.timestampWrites('main', 'both'),
    });
    mp.setPipeline(this.meshPipeline);
    mp.setBindGroup(0, this.mainBindGroup);
    this.drawMeshes(mp, true);
    mp.setPipeline(this.skyPipeline);
    mp.setBindGroup(0, this.skyBindGroup);
    mp.draw(3);
    for (const c of this.contributors) c.draw(mp);
    mp.end();

    // 3) bloom chain
    const bloomPasses = 1 + (t.bloom.length - 1) * 2;
    let bloomIndex = 0;
    const fullscreen = (target: GPUTexture, pipeline: GPURenderPipeline, group: GPUBindGroup, load: GPULoadOp): void => {
      const edge = bloomIndex === 0 ? 'begin' : bloomIndex === bloomPasses - 1 ? 'end' : null;
      bloomIndex++;
      const p = enc.beginRenderPass({
        colorAttachments: [{ view: target.createView(), loadOp: load, storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
        timestampWrites: edge ? tw?.timestampWrites('bloom', edge) : undefined,
      });
      p.setPipeline(pipeline);
      p.setBindGroup(0, group);
      p.draw(3);
      p.end();
    };
    const pb = t.postBindGroups;
    fullscreen(t.bloom[0]!, this.postPipelines.prefilter, pb.prefilter, 'clear');
    for (let i = 1; i < t.bloom.length; i++) fullscreen(t.bloom[i]!, this.postPipelines.down, pb.down[i - 1]!, 'clear');
    for (let i = t.bloom.length - 1, k = 0; i > 0; i--, k++) fullscreen(t.bloom[i - 1]!, this.postPipelines.up, pb.up[k]!, 'load');

    // 4) composite to the swap chain + screen-space overlays (canvas UI)
    const swap = this.gpu.context.getCurrentTexture();
    const cp = enc.beginRenderPass({
      label: 'composite',
      colorAttachments: [{ view: swap.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      timestampWrites: tw?.timestampWrites('composite', 'both'),
    });
    cp.setPipeline(this.postPipelines.composite);
    cp.setBindGroup(0, pb.composite0);
    cp.setBindGroup(1, pb.composite1);
    cp.draw(3);
    for (const o of this.overlays) o.draw(cp);
    cp.end();
    tw?.resolve(enc);
    d.queue.submit([enc.finish()]);
    tw?.submitted();
    this.lastEncodeMs = performance.now() - cpuStart;
  }

  private drawMeshes(pass: GPURenderPassEncoder, countStats: boolean): void {
    pass.setVertexBuffer(1, this.instanceBuffer);
    let calls = 0;
    let tris = 0;
    let inst = 0;
    for (const dr of this.draws) {
      const m = this.meshes[dr.mesh];
      if (!m || dr.count === 0) continue;
      pass.setVertexBuffer(0, m.vb);
      pass.setIndexBuffer(m.ib, m.indexFormat);
      pass.drawIndexed(m.indexCount, dr.count, 0, 0, dr.first);
      calls++;
      tris += m.triangles * dr.count;
      inst += dr.count;
    }
    if (countStats) {
      this.stats.drawCalls = calls;
      this.stats.triangles = tris;
      this.stats.instances = inst;
    }
  }

  setCompositeTime(time: number): void {
    const t = this.targets;
    if (!t) return;
    const buf = t.postUniforms[t.postUniforms.length - 1]!;
    this.device.queue.writeBuffer(buf, 0, new Float32Array([1 / t.width, 1 / t.height, this.bloomIntensity, time % 100]));
  }
}
