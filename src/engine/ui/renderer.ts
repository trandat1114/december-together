import type { GlyphAtlas, UiFont } from './atlas';
import type { UiRect } from './layout';
import uiWgsl from './shaders/ui.wgsl?raw';
import type { OverlayContributor, Renderer } from '../renderer/renderer';

export type UiColor = readonly [number, number, number, number];

export interface RectCommand {
  rect: UiRect;
  fill: UiColor;
  border?: UiColor;
  radius?: number;
  borderWidth?: number;
  shadowBlur?: number;
  shadowAlpha?: number;
}

export interface TextCommand {
  text: string;
  x: number;
  baseline: number;
  font: UiFont;
  size: number;
  color: UiColor;
  align?: 'left' | 'center' | 'right';
}

export interface UiDrawList {
  rects: readonly RectCommand[];
  texts: readonly TextCommand[];
}

const INSTANCE_FLOATS = 16;
const INSTANCE_BYTES = INSTANCE_FLOATS * 4;

function color(value: UiColor | undefined, fallback: UiColor): UiColor {
  return value ?? fallback;
}

/**
 * Full-canvas UI overlay. Palette values are authored in canonical sRGB token
 * space and written directly to the non-sRGB swap chain for a consistent,
 * intentionally illustrated appearance.
 */
export class UiRenderer implements OverlayContributor {
  private readonly device: GPUDevice;
  private readonly canvas: HTMLCanvasElement;
  private readonly atlas: GlyphAtlas;
  private instanceBuffer: GPUBuffer;
  private readonly uniformBuffer: GPUBuffer;
  private readonly rectPipeline: GPURenderPipeline;
  private readonly textPipeline: GPURenderPipeline;
  private readonly rectBindGroup: GPUBindGroup;
  private readonly textBindGroup: GPUBindGroup;
  private readonly glyphTexture: GPUTexture;
  private drawData = new Float32Array(16 * INSTANCE_FLOATS);
  private readonly uniformData = new Float32Array(4);
  private capacity = 16;
  private frame: UiDrawList = { rects: [], texts: [] };
  private rectCount = 0;
  private textCount = 0;

  constructor(renderer: Renderer, canvas: HTMLCanvasElement, atlas: GlyphAtlas) {
    this.device = renderer.device;
    this.canvas = canvas;
    this.atlas = atlas;
    this.instanceBuffer = this.device.createBuffer({ size: this.capacity * INSTANCE_BYTES, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, label: 'ui-instances' });
    this.uniformBuffer = this.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST, label: 'ui-uniforms' });
    this.glyphTexture = this.device.createTexture({
      size: [atlas.width, atlas.height, 1],
      format: 'r8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      label: 'ui-glyph-atlas',
    });
    const alignedRow = Math.ceil(atlas.width / 256) * 256;
    const textureBytes = new Uint8Array(alignedRow * atlas.height);
    for (let row = 0; row < atlas.height; row += 1) textureBytes.set(atlas.pixels.subarray(row * atlas.width, (row + 1) * atlas.width), row * alignedRow);
    this.device.queue.writeTexture(
      { texture: this.glyphTexture },
      textureBytes,
      { bytesPerRow: alignedRow, rowsPerImage: atlas.height },
      { width: atlas.width, height: atlas.height, depthOrArrayLayers: 1 },
    );

    const uniformBgl = this.device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
    const textBgl = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    const module = this.device.createShaderModule({ code: uiWgsl, label: 'ui.wgsl' });
    const format = renderer.swapFormat;
    const blend: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
    const buffers: GPUVertexBufferLayout[] = [{
      arrayStride: INSTANCE_BYTES,
      stepMode: 'instance',
      attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' },
        { shaderLocation: 1, offset: 16, format: 'float32x4' },
        { shaderLocation: 2, offset: 32, format: 'float32x4' },
        { shaderLocation: 3, offset: 48, format: 'float32x4' },
      ],
    }];
    this.rectPipeline = this.device.createRenderPipeline({
      label: 'ui-rounded-rect',
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [uniformBgl] }),
      vertex: { module, entryPoint: 'rectVs', buffers },
      fragment: { module, entryPoint: 'rectFs', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list' },
      multisample: { count: 1 },
    });
    this.textPipeline = this.device.createRenderPipeline({
      label: 'ui-sdf-text',
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [textBgl] }),
      vertex: { module, entryPoint: 'textVs', buffers },
      fragment: { module, entryPoint: 'textFs', targets: [{ format, blend }] },
      primitive: { topology: 'triangle-list' },
      multisample: { count: 1 },
    });
    this.rectBindGroup = this.device.createBindGroup({ layout: uniformBgl, entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }] });
    this.textBindGroup = this.device.createBindGroup({
      layout: textBgl,
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: this.glyphTexture.createView() },
        { binding: 2, resource: this.device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }) },
      ],
    });
  }

  setFrame(frame: UiDrawList): void {
    this.frame = frame;
  }

  draw(pass: GPURenderPassEncoder): void {
    const cssWidth = Math.max(1, this.canvas.clientWidth || this.canvas.getBoundingClientRect().width);
    const cssHeight = Math.max(1, this.canvas.clientHeight || this.canvas.getBoundingClientRect().height);
    const scaleX = this.canvas.width / cssWidth;
    const scaleY = this.canvas.height / cssHeight;
    const xScale = scaleX || 1;
    const yScale = scaleY || 1;
    const rects = this.frame.rects;
    const texts = this.frame.texts;
    const total = rects.length + this.countTextGlyphs(texts);
    this.ensureCapacity(total);
    this.rectCount = rects.length;
    this.textCount = 0;
    let instance = 0;
    for (const command of rects) {
      this.writeRect(instance++, command, xScale, yScale);
    }
    for (const command of texts) {
      this.textCount += this.writeText(instance, command, xScale, yScale);
      instance += this.textCountFor(command);
    }
    if (instance > 0) this.device.queue.writeBuffer(this.instanceBuffer, 0, this.drawData.buffer, 0, instance * INSTANCE_BYTES);
    this.uniformData[0] = this.canvas.width;
    this.uniformData[1] = this.canvas.height;
    this.uniformData[2] = this.atlas.width;
    this.uniformData[3] = this.atlas.height;
    this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData);
    if (this.rectCount > 0) {
      pass.setPipeline(this.rectPipeline);
      pass.setBindGroup(0, this.rectBindGroup);
      pass.setVertexBuffer(0, this.instanceBuffer, 0, this.rectCount * INSTANCE_BYTES);
      pass.draw(6, this.rectCount);
    }
    if (this.textCount > 0) {
      pass.setPipeline(this.textPipeline);
      pass.setBindGroup(0, this.textBindGroup);
      pass.setVertexBuffer(0, this.instanceBuffer, this.rectCount * INSTANCE_BYTES, this.textCount * INSTANCE_BYTES);
      pass.draw(6, this.textCount);
    }
  }

  private ensureCapacity(required: number): void {
    if (required <= this.capacity) return;
    // The steady state has no allocation; this only grows for a genuinely larger retained draw list.
    while (this.capacity < required) this.capacity *= 2;
    // GPUBuffer is deliberately kept stable in steady state. A larger draw list is rare during startup,
    // so the old buffer is replaced only here; callers never create one per frame.
    this.instanceBuffer.destroy();
    this.instanceBuffer = this.device.createBuffer({ size: this.capacity * INSTANCE_BYTES, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, label: 'ui-instances-grown' });
    if (this.drawData.length < this.capacity * INSTANCE_FLOATS) {
      this.drawData = new Float32Array(this.capacity * INSTANCE_FLOATS);
    }
  }

  private writeRect(index: number, command: RectCommand, scaleX: number, scaleY: number): void {
    const offset = index * INSTANCE_FLOATS;
    const rect = command.rect;
    const fill = color(command.fill, [0, 0, 0, 0]);
    const border = color(command.border, [0, 0, 0, 0]);
    this.drawData.set([rect.x * scaleX, rect.y * scaleY, rect.w * scaleX, rect.h * scaleY], offset);
    this.drawData.set([command.radius ?? 10, command.borderWidth ?? 0, command.shadowBlur ?? 0, command.shadowAlpha ?? 0], offset + 4);
    this.drawData.set(fill, offset + 8);
    this.drawData.set(border, offset + 12);
  }

  private countTextGlyphs(texts: readonly TextCommand[]): number {
    let count = 0;
    for (const command of texts) count += this.textCountFor(command);
    return count;
  }

  private textCountFor(command: TextCommand): number {
    let count = 0;
    for (const character of Array.from(command.text)) if (this.atlas.get(command.font, character)) count += 1;
    return count;
  }

  private writeText(startIndex: number, command: TextCommand, scaleX: number, scaleY: number): number {
    const textWidth = this.atlas.measure(command.text, command.font, command.size);
    let cursor = command.x;
    if (command.align === 'center') cursor -= textWidth / 2;
    if (command.align === 'right') cursor -= textWidth;
    const glyphScale = command.size / 48;
    let count = 0;
    for (const character of Array.from(command.text)) {
      const glyph = this.atlas.get(command.font, character);
      if (!glyph) continue;
      const offset = (startIndex + count) * INSTANCE_FLOATS;
      if (glyph.width > 1 && glyph.height > 1) {
        this.drawData.set([ (cursor + glyph.offsetX * glyphScale) * scaleX, (command.baseline + glyph.offsetY * glyphScale) * scaleY, glyph.width * glyphScale * scaleX, glyph.height * glyphScale * scaleY ], offset);
        this.drawData.set([glyph.x, glyph.y, glyph.width, glyph.height], offset + 4);
        this.drawData.set(command.color, offset + 8);
        this.drawData.set([this.atlas.width, this.atlas.height, 0, 0], offset + 12);
        count += 1;
      }
      cursor += (glyph.advance * glyphScale);
    }
    return count;
  }
}
