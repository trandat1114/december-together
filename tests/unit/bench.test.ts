import { describe, expect, it } from 'vitest';
import { earlyStopReason, ProtocolStepScheduler, shouldSkipLargerSteps } from '../../src/benchmark/protocol';
import { exportCsv, exportJson, type BenchmarkDocument, type BenchmarkRow } from '../../src/benchmark/results';

describe('benchmark protocol scheduler', () => {
  it('advances warmup, each sample, cooldown and completion on a fake clock', () => {
    const scheduler = new ProtocolStepScheduler({ warmupMs: 100, sampleMs: 200, samples: 2, cooldownMs: 50 });
    scheduler.start(0);
    expect(scheduler.advance(99).phase).toBe('warmup');
    expect(scheduler.advance(100)).toMatchObject({ phase: 'sample', sampleIndex: 0 });
    expect(scheduler.advance(299)).toMatchObject({ phase: 'sample', sampleIndex: 0 });
    expect(scheduler.advance(300)).toMatchObject({ phase: 'sample', sampleIndex: 1 });
    expect(scheduler.advance(499).phase).toBe('sample');
    expect(scheduler.advance(500).phase).toBe('cooldown');
    expect(scheduler.advance(550)).toMatchObject({ phase: 'done', completed: true });
  });

  it('makes early-stop decisions for responsiveness and safety limits', () => {
    expect(earlyStopReason({ p95Ms: 100.01 })).toBe('frame-budget');
    expect(earlyStopReason({ allocatedBytesEstimate: 513 * 1024 * 1024 })).toBe('allocation-cap');
    expect(earlyStopReason({ hidden: true })).toBe('hidden-tab');
    expect(shouldSkipLargerSteps('frame-budget')).toBe(true);
    expect(shouldSkipLargerSteps('stopped')).toBe(false);
  });
});

describe('benchmark exports', () => {
  const row: BenchmarkRow = {
    workload: 'gpu-snow', count: 2000, validSamples: 1, frames: 60, avgFps: 60, p50: 16.6, p95: 17, p99: 18,
    onePercentLowFps: 55, cpuEncodeMs: 1.2, gpu: { shadow: 0.2, main: 1.1, bloom: 0.3, composite: 0.1, total: 1.7 },
    drawCalls: 5, instances: 10, triangles: 20, allocatedBytesEstimate: 1234, status: 'ok', note: 'note, with comma',
  };

  it('keeps JSON schema and nullable GPU metrics intact', () => {
    const document: BenchmarkDocument = {
      schemaVersion: 'dt-12.v1',
      protocol: { warmupMs: 500, sampleMs: 1000, samples: 1, cooldownMs: 250, totalCapMs: 240000 },
      environment: {
        seed: 2026, timestamp: '2026-11-27T00:00:00.000Z', userAgent: 'test', resolution: { width: 1, height: 1 }, dpr: 1, quality: 'test',
        adapter: null, timestampSupport: false, timestampPrecision: 'quantized',
      },
      rows: [row],
    };
    const parsed = JSON.parse(exportJson(document)) as BenchmarkDocument;
    expect(parsed.schemaVersion).toBe('dt-12.v1');
    expect(parsed.rows[0]?.gpu?.main).toBe(1.1);
  });

  it('exports one CSV row with quoted notes and GPU columns', () => {
    const csv = exportCsv([row]);
    expect(csv.split('\n')[0]).toContain('gpuShadow,gpuMain,gpuBloom,gpuComposite,gpuTotal');
    expect(csv).toContain('"note, with comma"');
    expect(csv).toContain('0.2,1.1,0.3,0.1,1.7');
  });
});

