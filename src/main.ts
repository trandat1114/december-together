import { GpuUnavailableError, initGpu } from './engine/gpu/device';
import triangleWgsl from './engine/gpu/triangle.wgsl?raw';

function showFallback(message: string): void {
  const el = document.getElementById('fallback');
  const msg = document.getElementById('fallback-msg');
  if (msg) msg.textContent = message;
  el?.classList.add('show');
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('gpu') as HTMLCanvasElement;
  const gpu = await initGpu(canvas);
  const { device, context, format } = gpu;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  const module = device.createShaderModule({ code: triangleWgsl, label: 'triangle' });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
  });
  const enc = device.createCommandEncoder();
  const pass = enc.beginRenderPass({
    colorAttachments: [
      {
        view: context.getCurrentTexture().createView(),
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: { r: 0.094, g: 0.137, b: 0.212, a: 1 },
      },
    ],
  });
  pass.setPipeline(pipeline);
  pass.draw(3);
  pass.end();
  device.queue.submit([enc.finish()]);
  (window as unknown as { __dt: unknown }).__dt = { ready: true, adapter: gpu.adapter };
}

boot().catch((e: unknown) => {
  console.error(e);
  showFallback(e instanceof GpuUnavailableError ? e.message : `Something went wrong starting the renderer: ${String(e)}`);
  (window as unknown as { __dt: unknown }).__dt = { ready: false, error: String(e) };
});
