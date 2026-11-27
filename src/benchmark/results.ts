import type { GpuPassTimes } from '../engine/profiler/gpuTimer';

export type BenchmarkWorkload = 'gpu-snow' | 'mesh-instances' | 'ecs-cpu';
export type BenchmarkStatus = 'ok' | 'stopped' | 'skipped' | 'error';

export interface BenchmarkEnvironment {
  seed: number;
  timestamp: string;
  userAgent: string;
  resolution: { width: number; height: number };
  dpr: number;
  quality: string;
  adapter: {
    vendor: string;
    architecture: string;
    device: string;
    description: string;
    isFallbackAdapter: boolean;
  } | null;
  timestampSupport: boolean;
  timestampPrecision: string;
}

export interface BenchmarkRow {
  workload: BenchmarkWorkload;
  count: number;
  validSamples: number;
  frames: number;
  avgFps: number | null;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  onePercentLowFps: number | null;
  cpuEncodeMs: number | null;
  gpu: GpuPassTimes | null;
  drawCalls: number | null;
  instances: number | null;
  triangles: number | null;
  allocatedBytesEstimate: number;
  status: BenchmarkStatus;
  note: string;
}

export interface BenchmarkDocument {
  schemaVersion: 'dt-12.v1';
  protocol: {
    warmupMs: number;
    sampleMs: number;
    samples: number;
    cooldownMs: number;
    totalCapMs: number;
  };
  environment: BenchmarkEnvironment;
  rows: BenchmarkRow[];
}

export function createEmptyGpuTimes(): GpuPassTimes {
  return { shadow: null, main: null, bloom: null, composite: null, total: null };
}

export function exportJson(document: BenchmarkDocument): string {
  return JSON.stringify(document, null, 2);
}

const CSV_COLUMNS: (keyof BenchmarkRow | 'gpuShadow' | 'gpuMain' | 'gpuBloom' | 'gpuComposite' | 'gpuTotal')[] = [
  'workload', 'count', 'validSamples', 'frames', 'avgFps', 'p50', 'p95', 'p99', 'onePercentLowFps', 'cpuEncodeMs',
  'gpuShadow', 'gpuMain', 'gpuBloom', 'gpuComposite', 'gpuTotal', 'drawCalls', 'instances', 'triangles', 'allocatedBytesEstimate', 'status', 'note',
];

function csvValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function exportCsv(rows: readonly BenchmarkRow[]): string {
  const header = CSV_COLUMNS.join(',');
  const lines = rows.map((row) => {
    const values: unknown[] = [];
    for (const column of CSV_COLUMNS) {
      if (column === 'gpuShadow' || column === 'gpuMain' || column === 'gpuBloom' || column === 'gpuComposite' || column === 'gpuTotal') {
        values.push(row.gpu?.[column.slice(3).toLowerCase() as keyof GpuPassTimes] ?? null);
      } else {
        values.push(row[column]);
      }
    }
    return values.map(csvValue).join(',');
  });
  return [header, ...lines].join('\n') + '\n';
}

export function skippedRow(workload: BenchmarkWorkload, count: number, note: string): BenchmarkRow {
  return {
    workload, count, validSamples: 0, frames: 0, avgFps: null, p50: null, p95: null, p99: null, onePercentLowFps: null,
    cpuEncodeMs: null, gpu: workload === 'ecs-cpu' ? null : createEmptyGpuTimes(), drawCalls: null, instances: null, triangles: null,
    allocatedBytesEstimate: 0, status: 'skipped', note,
  };
}

