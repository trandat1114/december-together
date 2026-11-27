import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FRAME_BYTES, FRAME_FLOATS, FrameUniforms, MAX_LIGHTS } from '../../src/engine/renderer/frame';

/**
 * Guards the CPU mirror of the WGSL `Frame` uniform block against layout drift:
 * every vec4f/mat4x4f member is 16-byte aligned, so the byte offset is a running sum.
 */
describe('Frame uniform layout', () => {
  const wgsl = readFileSync(new URL('../../src/engine/renderer/shaders/common.wgsl', import.meta.url), 'utf8');
  const body = /struct Frame \{([\s\S]*?)\};/.exec(wgsl)![1]!;
  const members = [...body.matchAll(/^\s*(\w+):\s*([\w<>, ]+),/gm)].map((m) => [m[1]!, m[2]!.trim()] as const);

  it('matches the WGSL member order and sizes', () => {
    const size = (t: string): number => (t === 'mat4x4f' ? 64 : t === 'vec4f' ? 16 : t.startsWith('array<Light') ? MAX_LIGHTS * 32 : NaN);
    let offset = 0;
    const offsets: Record<string, number> = {};
    for (const [name, type] of members) {
      offsets[name] = offset;
      offset += size(type);
    }
    expect(offset).toBe(FRAME_BYTES);
    expect(FRAME_FLOATS * 4).toBe(FRAME_BYTES);
    expect(offsets.fogParams).toBe(256);
    expect(offsets.lights).toBe(320);
  });

  it('writes vectors and lights at the expected float offsets', () => {
    const f = new FrameUniforms();
    f.setVec('moonDir', 1, 2, 3, 4);
    expect([...f.data.subarray(44, 48)]).toEqual([1, 2, 3, 4]);
    f.setLights([{ x: 1, y: 2, z: 3, radius: 4, r: 5, g: 6, b: 7 }]);
    expect([...f.data.subarray(80, 88)]).toEqual([1, 2, 3, 4, 5, 6, 7, 0]);
    expect(f.data[64 + 3]).toBe(1); // light count lives in fogParams.w
  });
});
