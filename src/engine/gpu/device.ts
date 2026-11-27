/** WebGPU feature detection, adapter/device creation and canvas configuration. */

export class GpuUnavailableError extends Error {
  constructor(
    message: string,
    readonly reason: 'insecure' | 'no-api' | 'no-adapter' | 'no-device' | 'no-context',
  ) {
    super(message);
    this.name = 'GpuUnavailableError';
  }
}

export interface GpuAdapterSummary {
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  isFallbackAdapter: boolean;
  timestampQuery: boolean;
}

export interface Gpu {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly format: GPUTextureFormat;
  readonly canvas: HTMLCanvasElement;
  readonly adapter: GpuAdapterSummary;
  /** Resolves with the loss info when the device is lost. */
  readonly lost: Promise<GPUDeviceLostInfo>;
}

export async function initGpu(canvas: HTMLCanvasElement): Promise<Gpu> {
  if (!globalThis.isSecureContext) {
    throw new GpuUnavailableError('WebGPU requires a secure context (HTTPS or localhost).', 'insecure');
  }
  if (!('gpu' in navigator) || !navigator.gpu) {
    throw new GpuUnavailableError('This browser does not expose WebGPU. Try a recent Chrome, Edge or Safari.', 'no-api');
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) {
    throw new GpuUnavailableError('No compatible GPU adapter was found.', 'no-adapter');
  }
  const timestampQuery = adapter.features.has('timestamp-query');
  const requiredFeatures: GPUFeatureName[] = timestampQuery ? ['timestamp-query'] : [];
  let device: GPUDevice;
  try {
    device = await adapter.requestDevice({ requiredFeatures, label: 'december-device' });
  } catch (e) {
    throw new GpuUnavailableError(`The GPU device could not be created: ${String(e)}`, 'no-device');
  }
  const context = canvas.getContext('webgpu');
  if (!context) {
    throw new GpuUnavailableError('The canvas could not provide a WebGPU context.', 'no-context');
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  device.addEventListener('uncapturederror', (ev) => {
    console.error('[gpu] uncaptured error:', (ev as GPUUncapturedErrorEvent).error.message);
  });

  const info = adapter.info;
  return {
    device,
    context,
    format,
    canvas,
    lost: device.lost,
    adapter: {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
      isFallbackAdapter: Boolean((info as GPUAdapterInfo & { isFallbackAdapter?: boolean }).isFallbackAdapter),
      timestampQuery,
    },
  };
}
