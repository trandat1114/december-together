import type { WeatherEffects } from '../engine/effects/particles';
import { hexLinear, type PointLight } from '../engine/renderer/frame';
import type { MeshData } from '../engine/renderer/meshBuilder';
import type { Renderer } from '../engine/renderer/renderer';
import { Terrain, type TerrainLayout } from './terrain';

/**
 * Golden Scene — "The First Snow". Authored composition (ART_BIBLE §8):
 * hero tree > windows & plaza > cottage > path & props > forest edge.
 * World: Y up, XZ ground, camera looks from +X+Z, so +Z faces are fronts.
 */
export const LAYOUT = {
  cottage: { x: -3.0, z: -2.6, rot: 0 },
  heroTree: { x: 2.3, z: -1.0 },
  snowman: { x: -0.4, z: 1.7, rot: 0.5 },
} as const;

export const TERRAIN: TerrainLayout = {
  radius: 12.5,
  seed: 1225,
  pathWidth: 0.55,
  flats: [
    { x: LAYOUT.cottage.x, z: LAYOUT.cottage.z, r: 2.6 },
    { x: LAYOUT.heroTree.x, z: LAYOUT.heroTree.z, r: 2.4 },
  ],
  path: [
    [-2.64, -1.2],
    [-2.3, 0.3],
    [-0.9, 0.9],
    [0.6, 0.7],
    [1.5, 0.6],
    [2.6, 1.6],
    [3.4, 3.6],
    [4.6, 6.2],
    [6.0, 9.0],
  ],
};

export interface Instance {
  mesh: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  tint?: number;
  sway?: number;
  seed?: number;
}

export interface SceneAssets {
  /** Packed meshes keyed by asset id (from GLB). Missing ids are simply skipped. */
  meshes: Record<string, MeshData & { sockets?: { name: string; position: [number, number, number] }[] }>;
}

export class FirstSnowScene {
  readonly terrain = new Terrain(TERRAIN);
  readonly instances: Instance[] = [];
  readonly lights: PointLight[] = [];
  readonly smoke: [number, number, number][] = [];
  private flicker: { index: number; base: [number, number, number]; phase: number }[] = [];

  constructor(private readonly renderer: Renderer, private readonly weather: WeatherEffects, assets: SceneAssets) {
    const r = renderer;
    const ground = r.addMesh(this.terrain.buildMesh(), 'terrain');
    const stones = r.addMesh(this.terrain.buildPathStones(), 'path-stones');
    this.add({ mesh: ground, x: 0, y: 0, z: 0, rotY: 0, scale: 1 });
    this.add({ mesh: stones, x: 0, y: 0, z: 0, rotY: 0, scale: 1 });

    const m = assets.meshes;
    const cottage = m['cottage_golden'];
    if (cottage) {
      const id = r.addMesh(cottage, 'cottage_golden');
      const c = LAYOUT.cottage;
      this.add({ mesh: id, x: c.x, y: 0, z: c.z, rotY: c.rot, scale: 1 });
      for (const s of cottage.sockets ?? []) {
        const [sx, sy, sz] = s.position;
        const wx = c.x + sx;
        const wz = c.z + sz;
        if (s.name.startsWith('socket_smoke')) this.smoke.push([wx, sy, wz]);
        if (s.name.startsWith('socket_light')) this.addWarmLight(wx, sy, wz, s.name.includes('door') ? 2.6 : 2.1, s.name.includes('door') ? 1.4 : 1.0, true);
      }
    }
    weather.setSmokeEmitters(this.smoke);
    renderer.frame.setLights(this.lights);
  }

  add(i: Instance): void {
    this.instances.push(i);
  }

  addWarmLight(x: number, y: number, z: number, radius: number, intensity: number, flicker = false, hex = '#F6B85D'): void {
    const [cr, cg, cb] = hexLinear(hex, intensity);
    if (flicker) this.flicker.push({ index: this.lights.length, base: [cr, cg, cb], phase: this.lights.length * 1.7 });
    this.lights.push({ x, y, z, radius, r: cr, g: cg, b: cb });
  }

  /** Gentle candle-like flicker on warm lights ("quiet liveliness"); disabled with reduced motion. */
  update(time: number, reducedMotion: boolean): void {
    for (const f of this.flicker) {
      const l = this.lights[f.index]!;
      const k = reducedMotion ? 1 : 0.93 + 0.05 * Math.sin(time * 7.1 + f.phase) + 0.03 * Math.sin(time * 13.7 + f.phase * 2.3);
      l.r = f.base[0] * k;
      l.g = f.base[1] * k;
      l.b = f.base[2] * k;
    }
    this.renderer.frame.setLights(this.lights);
  }

  /** Pack instances grouped by mesh (counting sort) into the renderer's instance buffer layout. */
  upload(): void {
    const n = this.instances.length;
    const data = new Float32Array(Math.max(1, n) * 8);
    const u32 = new Uint32Array(data.buffer);
    const order = [...this.instances].sort((a, b) => a.mesh - b.mesh);
    const draws: { mesh: number; first: number; count: number }[] = [];
    order.forEach((it, i) => {
      const o = i * 8;
      data[o] = it.x;
      data[o + 1] = it.y;
      data[o + 2] = it.z;
      data[o + 3] = it.rotY;
      data[o + 4] = it.scale;
      u32[o + 5] = it.tint ?? 0xffffffff;
      data[o + 6] = it.sway ?? 0;
      data[o + 7] = it.seed ?? 0;
      const last = draws[draws.length - 1];
      if (last && last.mesh === it.mesh) last.count++;
      else draws.push({ mesh: it.mesh, first: i, count: 1 });
    });
    this.renderer.setInstances(data, n, draws);
  }
}

/** Blue-hour lighting setup (mirrors the Blender canonical review rig, converted to Y-up). */
export function applyBlueHour(renderer: Renderer): void {
  const f = renderer.frame;
  // Blender light travel (-0.5, -0.42, -0.76) Z-up -> engine Y-up (x, z, -y)
  const d = [-0.5, -0.76, 0.42];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  f.setVec('moonDir', d[0]! / l, d[1]! / l, d[2]! / l, 1.45);
  f.setVec('moonColor', ...hexLinear('#C9D8F0'), 0);
  f.setVec('skyAmb', 0.15, 0.2, 0.33, 0);
  f.setVec('groundAmb', 0.09, 0.1, 0.13, 0);
  f.setVec('fogColor', ...hexLinear('#2A3B54'), 0);
  f.setVec('fogParams', 10.5, 17.5, 1 / 2048, 0);
  f.setVec('wind', 0.22, 0.12, 0, 1);
}
