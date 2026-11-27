import type { PackedMesh } from '../engine/assets/pack';
import {
  InstanceBatches,
  World,
  addComponent,
  createQuery,
  entityIndex,
  extractLights,
  extractRenderables,
  registerCoreComponents,
  type CoreComponents,
  type Entity,
} from '../engine/ecs';
import type { WeatherEffects } from '../engine/effects/particles';
import { mulberry32 } from '../engine/math/random';
import { MAX_LIGHTS, hexLinear } from '../engine/renderer/frame';
import type { DrawRange, Renderer } from '../engine/renderer/renderer';
import { Terrain, type TerrainLayout } from './terrain';

/**
 * Golden Scene — "The First Snow". Authored composition (ART_BIBLE §8):
 * hero tree > windows & plaza > cottage > path & props > forest edge.
 * World: Y up, XZ ground, camera looks from +X+Z, so +Z faces are fronts.
 */
export const SCENE_ASSETS = [
  'cottage_golden',
  'herotree_a',
  'pine_a',
  'pine_b',
  'pine_c',
  'lantern_a',
  'fence_a',
  'gift_a',
  'gift_b',
  'gift_c',
  'snowman_a',
] as const;

const FACE_CAMERA = Math.PI / 4;

export const LAYOUT = {
  cottage: { x: -3.0, z: -2.6, rot: 0 },
  heroTree: { x: 2.3, z: -1.0 },
  snowman: { x: -0.35, z: 2.0, rot: FACE_CAMERA + 0.35 },
  lanterns: [
    [-1.6, 0.05],
    [1.05, 1.5],
    [3.95, 3.05],
  ] as [number, number][],
  fences: [
    { x: -5.55, z: -0.15, rot: 0 },
    { x: -3.6, z: -0.15, rot: 0.04 },
    { x: -6.6, z: -1.2, rot: Math.PI / 2 },
  ],
  gifts: [
    { id: 'gift_a', x: 3.35, z: 0.25, rot: 0.3, s: 1 },
    { id: 'gift_b', x: 2.75, z: 0.65, rot: -0.4, s: 1 },
    { id: 'gift_c', x: 3.95, z: -0.4, rot: 0.9, s: 1 },
    { id: 'gift_a', x: 3.75, z: 0.75, rot: 1.2, s: 0.75 },
    { id: 'gift_c', x: 1.35, z: -0.05, rot: -0.2, s: 0.85 },
  ],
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

const LIGHT_HEX = '#F6B85D';

export class FirstSnowScene {
  readonly terrain = new Terrain(TERRAIN);
  readonly world = new World(4096);
  readonly c: CoreComponents;
  readonly smoke: [number, number, number][] = [];
  readonly missing: string[] = [];
  private readonly renderQuery;
  private readonly lightQuery;
  private readonly batches: InstanceBatches;
  private readonly lightOut = new Float32Array(MAX_LIGHTS * 8);
  private readonly meshIds = new Map<string, number>();
  private flicker: { e: Entity; base: number; phase: number }[] = [];
  private readonly draws: DrawRange[] = [];

  constructor(private readonly renderer: Renderer, weather: WeatherEffects, meshes: Record<string, PackedMesh>) {
    this.c = registerCoreComponents(this.world);
    this.renderQuery = createQuery(this.world, [this.c.Transform, this.c.Renderable]);
    this.lightQuery = createQuery(this.world, [this.c.Transform, this.c.Light]);

    const ground = renderer.addMesh(this.terrain.buildMesh(), 'terrain');
    const stones = renderer.addMesh(this.terrain.buildPathStones(), 'path-stones');
    this.spawn(ground, 0, 0, 0);
    this.spawn(stones, 0, 0, 0);
    for (const [id, mesh] of Object.entries(meshes)) this.meshIds.set(id, renderer.addMesh(mesh, id));
    for (const id of SCENE_ASSETS) if (!meshes[id]) this.missing.push(id);

    const ground_y = (x: number, z: number): number => this.terrain.height(x, z);
    const place = (id: string, x: number, z: number, rot = 0, scale = 1, sway = 0, seed = 0, tint = 0xffffffff): Entity | null => {
      const mesh = this.meshIds.get(id);
      if (mesh === undefined) return null;
      return this.spawn(mesh, x, ground_y(x, z), z, rot, scale, sway, seed, tint);
    };

    // cottage + socket-driven lights and chimney smoke
    const cot = LAYOUT.cottage;
    if (place('cottage_golden', cot.x, cot.z, cot.rot)) {
      for (const s of meshes['cottage_golden']?.sockets ?? []) {
        const [sx, sy, sz] = s.position;
        const p: [number, number, number] = [cot.x + sx, sy, cot.z + sz];
        if (s.name.startsWith('socket_smoke')) this.smoke.push(p);
        else if (s.name.startsWith('socket_light')) {
          const door = s.name.includes('door');
          this.light(p[0], p[1], p[2], door ? 2.8 : 2.3, door ? 1.9 : 1.35, true);
        }
      }
    }

    // hero tree: warm pools at the base and the star
    const ht = LAYOUT.heroTree;
    if (place('herotree_a', ht.x, ht.z, 0.2)) {
      for (const s of meshes['herotree_a']?.sockets ?? []) {
        const [sx, sy, sz] = s.position;
        const top = s.name.includes('top');
        const low = s.name.includes('low');
        this.light(ht.x + sx, sy, ht.z + sz, top ? 2.2 : low ? 3.8 : 2.8, top ? 1.1 : low ? 1.6 : 1.1, true);
      }
    }

    for (const [x, z] of LAYOUT.lanterns) {
      if (place('lantern_a', x, z, FACE_CAMERA)) this.light(x, ground_y(x, z) + 1.55, z, 2.6, 1.45, true);
    }
    for (const f of LAYOUT.fences) place('fence_a', f.x, f.z, f.rot);
    for (const g of LAYOUT.gifts) place(g.id, g.x, g.z, g.rot, g.s);
    place('snowman_a', LAYOUT.snowman.x, LAYOUT.snowman.z, LAYOUT.snowman.rot, 0.82);
    this.plantForest();

    weather.setSmokeEmitters(this.smoke);
    this.batches = new InstanceBatches(this.world.capacity, 64);
  }

  private spawn(mesh: number, x: number, y: number, z: number, rotY = 0, scale = 1, sway = 0, phase = 0, tint = 0xffffffff): Entity {
    const e = this.world.create();
    addComponent(this.c.Transform, e, { x, y, z, rotY, scale });
    addComponent(this.c.Renderable, e, { mesh, flags: 0b11, tint });
    if (sway > 0) addComponent(this.c.Sway, e, { amplitude: sway, frequency: 1, phase });
    return e;
  }

  private light(x: number, y: number, z: number, radius: number, intensity: number, flicker: boolean): void {
    const e = this.world.create();
    const [r, g, b] = hexLinear(LIGHT_HEX);
    addComponent(this.c.Transform, e, { x, y, z, rotY: 0, scale: 1 });
    addComponent(this.c.Light, e, { r, g, b, intensity, radius, offsetY: 0 });
    if (flicker) this.flicker.push({ e, base: intensity, phase: this.flicker.length * 1.7 });
  }

  /** Forest edge: seeded, rejection-sampled pines framing the clearing (denser behind, open towards the camera). */
  private plantForest(): void {
    const rnd = mulberry32(TERRAIN.seed + 404);
    const kinds = ['pine_a', 'pine_c', 'pine_b'];
    const placed: [number, number, number][] = [];
    const keepOut = [
      { x: LAYOUT.cottage.x, z: LAYOUT.cottage.z, r: 2.9 },
      { x: LAYOUT.heroTree.x, z: LAYOUT.heroTree.z, r: 3.0 },
      { x: LAYOUT.snowman.x, z: LAYOUT.snowman.z, r: 1.4 },
    ];
    let attempts = 0;
    while (placed.length < 40 && attempts++ < 4000) {
      const a = rnd() * Math.PI * 2;
      const r = 4.2 + Math.sqrt(rnd()) * (this.terrain.edgeRadius(a) - 5.0);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const v = -(x + z) / Math.SQRT2; // screen-up (far) coordinate
      const u = (x - z) / Math.SQRT2;
      // keep the near-centre view lane open; thin the foreground
      if (v < -2.5 && Math.abs(u) < 5.5) continue;
      if (v < -4 && rnd() < 0.6) continue;
      if (this.terrain.pathDistance(x, z) < 1.3) continue;
      if (keepOut.some((k) => Math.hypot(x - k.x, z - k.z) < k.r)) continue;
      const s = 0.65 + rnd() * rnd() * 0.85;
      if (placed.some(([px, pz, ps]) => Math.hypot(x - px, z - pz) < 0.9 * (s + ps))) continue;
      placed.push([x, z, s]);
      const kind = kinds[v < 0 ? 2 : Math.floor(rnd() * 2)]!;
      // subtle hue/value variation through the instance tint (RGBA8, R in the low byte)
      const k = 0.88 + rnd() * 0.12;
      const tint = (Math.round(255 * k * (0.97 + rnd() * 0.03)) | (Math.round(255 * k) << 8) | (Math.round(255 * k * (0.96 + rnd() * 0.04)) << 16) | (255 << 24)) >>> 0;
      const mesh = this.meshIds.get(kind);
      if (mesh === undefined) continue;
      this.spawn(mesh, x, this.terrain.height(x, z) - 0.05, z, rnd() * Math.PI * 2, s, 0.22, rnd(), tint);
    }
  }

  /** Gentle candle-like flicker on warm lights ("quiet liveliness"); steady with reduced motion. */
  update(time: number, reducedMotion: boolean): void {
    const L = this.c.Light;
    for (const f of this.flicker) {
      const i = entityIndex(f.e);
      const k = reducedMotion ? 1 : 0.93 + 0.05 * Math.sin(time * 7.1 + f.phase) + 0.03 * Math.sin(time * 13.7 + f.phase * 2.3);
      L.intensity[i] = f.base * k;
    }
  }

  /** ECS render extraction -> GPU instance buffer + pooled light list. */
  extract(): void {
    const total = extractRenderables(this.world, this.c, this.renderQuery, this.batches);
    this.draws.length = 0;
    const b = this.batches;
    for (let m = 0; m < b.maxMeshes; m++) {
      const count = b.count[m]!;
      if (count > 0) this.draws.push({ mesh: m, first: b.offset[m]!, count });
    }
    this.renderer.setInstances(b.data, total, this.draws);
    const n = extractLights(this.c, this.lightQuery, this.lightOut, MAX_LIGHTS);
    this.renderer.frame.setLightData(this.lightOut, n);
  }
}

/** Blue-hour lighting setup (mirrors the Blender canonical review rig, converted to Y-up). */
export function applyBlueHour(renderer: Renderer): void {
  const f = renderer.frame;
  // Blender light travel (-0.5, -0.42, -0.76) Z-up -> engine Y-up (x, z, -y)
  const d = [-0.5, -0.76, 0.42];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  f.setVec('moonDir', d[0]! / l, d[1]! / l, d[2]! / l, 0.78);
  f.setVec('moonColor', ...hexLinear('#BCD0F2'), 0);
  f.setVec('skyAmb', 0.085, 0.13, 0.25, 0);
  f.setVec('groundAmb', 0.05, 0.06, 0.09, 0);
  f.setVec('fogColor', ...hexLinear('#2A3B54'), 0);
  f.setVec('fogParams', 10.5, 17.5, 1 / 2048, 0);
  f.setVec('wind', 0.22, 0.12, 0, 1);
}
