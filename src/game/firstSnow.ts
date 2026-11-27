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
import { Villagers, type NavGraph, type VillagerSpec } from './villagers';

/**
 * Golden Scene — "The First Snow" (round 2, owner feedback 2026-11-27: more life, detail and depth).
 * Hierarchy: hero tree > windows, plaza & villagers > cottage > props > layered mesas and forest.
 * World: Y up, XZ ground, camera looks from +X+Z, so +Z faces are fronts. Screen-up ≈ (-x, -z).
 */
export const SCENE_ASSETS = [
  'cottage_golden', 'herotree_a', 'pine_a', 'pine_b', 'pine_c', 'fir_a', 'fir_b', 'spruce_a', 'birch_a',
  'shrub_a', 'shrub_b', 'holly_a', 'rock_a', 'rock_b', 'rock_c', 'lantern_a', 'fence_a', 'gift_a', 'gift_b', 'gift_c',
  'snowman_a', 'woodpile_a', 'sled_a', 'bench_a', 'stall_a', 'brazier_a', 'lightpoles_a', 'stump_a', 'signpost_a',
  'villager_a', 'villager_b', 'villager_c', 'villager_d', 'villager_e',
] as const;

const FACE_CAMERA = Math.PI / 4;
/** rotY that makes a model's +Z front face the point (tx, tz) from (x, z). */
export const facing = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

export const LAYOUT = {
  cottage: { x: -3.0, z: -2.6, rot: 0 },
  heroTree: { x: 2.3, z: -1.0 },
  snowman: { x: -0.35, z: 2.0, rot: FACE_CAMERA + 0.35 },
  stall: { x: 4.6, z: 0.3 },
  brazier: { x: 5.0, z: 3.0 },
  lanterns: [
    [-1.6, 0.05],
    [1.05, 1.5],
    [3.95, 3.05],
    [-0.15, -2.2],
  ] as [number, number][],
  fences: [
    { x: -5.55, z: -0.15, rot: 0 },
    { x: -3.75, z: -0.15, rot: 0.04 },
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
    { x: LAYOUT.stall.x, z: LAYOUT.stall.z, r: 1.6 },
    { x: LAYOUT.brazier.x, z: LAYOUT.brazier.z, r: 1.5 },
  ],
  paths: [
    [[-2.64, -1.2], [-2.3, 0.3], [-0.9, 0.9], [0.6, 0.7], [1.5, 0.6], [2.6, 1.6], [3.4, 3.6], [4.6, 6.2], [6.0, 9.0]],
    // stall / fire side path, continuing round the stall to the plateau stairs
    [[2.6, 1.6], [3.9, 1.9], [5.3, 1.2], [5.6, -0.9], [5.0, -2.8]],
    // behind the cottage: a quiet footpath towards the back woods
    [[0.2, 0.75], [-0.6, -1.2], [-0.6, -3.6]],
  ],
  mesas: [
    { cx: 3.0, cz: -7.4, r: 2.8, h: 1.4, seed: 3 }, // back-right plateau with stairs + lookout
    { cx: -8.6, cz: -2.0, r: 2.0, h: 0.9, seed: 7 }, // back-left grove
    { cx: 8.4, cz: 1.6, r: 1.8, h: 0.7, seed: 11 }, // front-right ledge (foreground depth)
  ],
  stairs: [{ mesa: 0, angle: Math.atan2(0.932, 0.362), width: 1.1 }],
  pond: { cx: -5.2, cz: 3.4, rx: 2.5, rz: 1.6, rot: 0.6, depth: 0.45 },
};

const LIGHT_HEX = '#F6B85D';
const FIRE_HEX = '#FF9A4A';

interface Keepout {
  x: number;
  z: number;
  r: number;
}

export class FirstSnowScene {
  readonly terrain = new Terrain(TERRAIN);
  readonly world = new World(8192);
  readonly c: CoreComponents;
  readonly smoke: [number, number, number][] = [];
  readonly missing: string[] = [];
  /** World points of interest for villagers (filled during layout). */
  readonly poi: Record<string, [number, number]> = {};
  private readonly renderQuery;
  private readonly lightQuery;
  private readonly batches: InstanceBatches;
  private readonly lightOut = new Float32Array(MAX_LIGHTS * 8);
  private readonly meshIds = new Map<string, number>();
  private flicker: { e: Entity; base: number; phase: number; amount: number }[] = [];
  private readonly draws: DrawRange[] = [];
  private readonly keepouts: Keepout[] = [];
  private readonly meshes: Record<string, PackedMesh>;
  readonly villagers: Villagers | null = null;

  constructor(private readonly renderer: Renderer, weather: WeatherEffects, meshes: Record<string, PackedMesh>) {
    this.meshes = meshes;
    this.c = registerCoreComponents(this.world);
    this.renderQuery = createQuery(this.world, [this.c.Transform, this.c.Renderable]);
    this.lightQuery = createQuery(this.world, [this.c.Transform, this.c.Light]);
    const T = this.terrain;

    this.spawn(renderer.addMesh(T.buildMesh(), 'terrain'), 0, 0, 0);
    this.spawn(renderer.addMesh(T.land.buildCliffs(), 'cliffs'), 0, 0, 0);
    this.spawn(renderer.addMesh(T.land.buildIce(), 'ice'), 0, 0, 0);
    this.spawn(renderer.addMesh(T.buildPathStones(), 'path-stones'), 0, 0, 0);
    for (const [id, mesh] of Object.entries(meshes)) this.meshIds.set(id, renderer.addMesh(mesh, id));
    for (const id of SCENE_ASSETS) if (!meshes[id]) this.missing.push(id);

    // ---- landmarks
    const cot = LAYOUT.cottage;
    this.placeWithSockets('cottage_golden', cot.x, cot.z, cot.rot, 1, { lightRadius: 2.4, lightIntensity: 1.35 }, 2.7);
    const ht = LAYOUT.heroTree;
    this.placeWithSockets('herotree_a', ht.x, ht.z, 0.2, 1, { lightRadius: 3.0, lightIntensity: 1.3 }, 2.6);
    const st = LAYOUT.stall;
    this.placeWithSockets('stall_a', st.x, st.z, facing(st.x, st.z, 8, 8), 1, { lightRadius: 2.6, lightIntensity: 1.5 }, 1.5);
    const br = LAYOUT.brazier;
    this.placeWithSockets('brazier_a', br.x, br.z, 0, 1, { lightRadius: 3.4, lightIntensity: 2.1, hex: FIRE_HEX, flicker: 0.22 }, 1.2);

    for (const [x, z] of LAYOUT.lanterns) {
      if (this.place('lantern_a', x, z, FACE_CAMERA)) this.light(x, T.surfaceHeight(x, z) + 1.55, z, 2.6, 1.45, 0.07);
      this.keepouts.push({ x, z, r: 0.5 });
    }
    for (const f of LAYOUT.fences) this.place('fence_a', f.x, f.z, f.rot);
    for (const g of LAYOUT.gifts) this.place(g.id, g.x, g.z, g.rot, g.s);
    const sm = LAYOUT.snowman;
    this.place('snowman_a', sm.x, sm.z, sm.rot, 0.82);
    this.keepouts.push({ x: sm.x, z: sm.z, r: 1.6 });

    // ---- string lights across the plaza paths
    this.placeWithSockets('lightpoles_a', 3.0, 2.9, 0.38, 1, { lightRadius: 2.6, lightIntensity: 1.0 }, 0);
    this.placeWithSockets('lightpoles_a', -1.75, 0.45, -1.97, 1, { lightRadius: 2.4, lightIntensity: 0.9 }, 0);

    // ---- storytelling props around the cottage and plaza
    this.place('woodpile_a', -1.4, -2.75, Math.PI / 2);
    this.place('stump_a', -1.55, -1.75, 0.4);
    this.place('sled_a', -1.75, -0.6, 0.9);
    this.place('bench_a', 1.1, 2.75, facing(1.1, 2.75, ht.x, ht.z));
    this.place('signpost_a', -0.15, 1.45, 0.3);
    this.keepouts.push({ x: -1.4, z: -2.75, r: 1.1 }, { x: 1.1, z: 2.75, r: 0.9 }, { x: -1.75, z: -0.6, r: 0.6 });

    // ---- stairs, lookout on the back plateau
    const sf = T.land.stairFrame(TERRAIN.stairs![0]!);
    const base: [number, number] = [sf.ax + sf.dx * (sf.length + 0.5), sf.az + sf.dz * (sf.length + 0.5)];
    const top: [number, number] = [sf.ax - sf.dx * 0.7, sf.az - sf.dz * 0.7];
    this.poi.stairsBase = base;
    this.poi.stairsTop = top;
    const lookout: [number, number] = [top[0] - sf.dx * 0.6 + sf.tx * 1.0, top[1] - sf.dz * 0.6 + sf.tz * 1.0];
    this.poi.lookout = lookout;
    this.place('bench_a', lookout[0] - sf.tx * 0.2, lookout[1] - sf.tz * 0.2, facing(lookout[0], lookout[1], 6, 6));
    const lamp: [number, number] = [top[0] - sf.tx * 0.9, top[1] - sf.tz * 0.9];
    if (this.place('lantern_a', lamp[0], lamp[1], FACE_CAMERA)) this.light(lamp[0], T.surfaceHeight(...lamp) + 1.55, lamp[1], 2.6, 1.45, 0.07);
    this.place('signpost_a', base[0] + sf.tx * 0.9, base[1] + sf.tz * 0.9, 0.8);
    this.keepouts.push({ x: lookout[0], z: lookout[1], r: 1.2 }, { x: lamp[0], z: lamp[1], r: 0.5 });

    // ---- frozen pond: rocks, shrubs and holly on the banks
    const pond = TERRAIN.pond!;
    this.keepouts.push({ x: pond.cx, z: pond.cz, r: Math.max(pond.rx, pond.rz) * 1.05 });
    this.poi.pond = [pond.cx, pond.cz];
    const banks: [string, number, number, number][] = [
      ['rock_c', -7.4, 2.6, 0.3], ['rock_a', -2.95, 4.5, 1.2], ['shrub_b', -6.9, 4.9, 0.4], ['holly_a', -3.2, 2.0, 0.2],
      ['shrub_a', -4.3, 5.3, 1.1], ['rock_b', -7.0, 1.4, 2.0],
    ];
    for (const [id, x, z, r] of banks) this.place(id, x, z, r);

    // ---- cliff bases and yard: ground cover
    const cover: [string, number, number, number, number][] = [
      ['rock_a', 0.9, -4.9, 0.4, 1], ['shrub_a', -3.4, -5.5, 0.0, 1], ['holly_a', -4.6, -1.0, 0.5, 0.9],
      ['rock_b', -5.0, -3.6, 1.0, 1], ['shrub_b', 1.2, -4.8, 0.7, 1], ['rock_c', 6.6, -1.6, 0.3, 0.8],
      ['shrub_a', 6.7, 3.6, 2.0, 1], ['holly_a', 0.9, -2.9, 1.0, 0.8], ['rock_a', -6.4, -3.6, 0.6, 1.1],
      ['shrub_a', 2.6, -4.6, 0.9, 1], ['rock_b', 6.3, -4.2, 2.4, 0.9], ['shrub_b', 6.0, 6.4, 0.2, 1],
      ['rock_a', -2.2, 6.6, 1.7, 0.8], ['shrub_a', 3.0, 7.0, 0.5, 0.8], ['shrub_b', -0.4, 5.8, 2.2, 0.7],
      ['rock_c', 1.4, 9.2, 0.9, 0.7], ['holly_a', -6.6, -0.6, 0.3, 0.8],
    ];
    for (const [id, x, z, r, s] of cover) this.place(id, x, z, r, s);

    this.plantForest();
    this.villagers = this.spawnVillagers();
    weather.setSmokeEmitters(this.smoke);
    this.batches = new InstanceBatches(this.world.capacity, 64);
  }

  /** Mesh id of a loaded asset (villager system, benchmark). */
  meshId(id: string): number | undefined {
    return this.meshIds.get(id);
  }

  private spawn(mesh: number, x: number, y: number, z: number, rotY = 0, scale = 1, sway = 0, phase = 0, tint = 0xffffffff): Entity {
    const e = this.world.create();
    addComponent(this.c.Transform, e, { x, y, z, rotY, scale });
    addComponent(this.c.Renderable, e, { mesh, flags: 0b11, tint });
    if (sway !== 0) addComponent(this.c.Sway, e, { amplitude: sway, frequency: 1, phase });
    return e;
  }

  private place(id: string, x: number, z: number, rot = 0, scale = 1, sway = 0, seed = 0, tint = 0xffffffff): Entity | null {
    const mesh = this.meshIds.get(id);
    if (mesh === undefined) return null;
    return this.spawn(mesh, x, this.terrain.surfaceHeight(x, z), z, rot, scale, sway, seed, tint);
  }

  /** Place an asset and turn its sockets into lights / smoke emitters (sockets rotate with the instance). */
  private placeWithSockets(
    id: string,
    x: number,
    z: number,
    rot: number,
    scale: number,
    light: { lightRadius: number; lightIntensity: number; hex?: string; flicker?: number },
    keepout: number,
  ): void {
    if (keepout > 0) this.keepouts.push({ x, z, r: keepout });
    if (!this.place(id, x, z, rot, scale)) return;
    const y0 = this.terrain.surfaceHeight(x, z);
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (const sk of this.meshes[id]?.sockets ?? []) {
      const [sx, sy, sz] = sk.position;
      const wx = x + (c * sx + s * sz) * scale;
      const wz = z + (-s * sx + c * sz) * scale;
      const wy = y0 + sy * scale;
      if (sk.name.startsWith('socket_smoke')) this.smoke.push([wx, wy, wz]);
      else if (sk.name.startsWith('socket_light')) {
        const strong = sk.name.includes('door') || sk.name.includes('low') || sk.name.includes('fire');
        this.light(wx, wy, wz, light.lightRadius * (strong ? 1.15 : 1), light.lightIntensity * (strong ? 1.25 : 1), light.flicker ?? 0.07, light.hex);
      }
    }
  }

  private light(x: number, y: number, z: number, radius: number, intensity: number, flicker: number, hex = LIGHT_HEX): void {
    const e = this.world.create();
    const [r, g, b] = hexLinear(hex);
    addComponent(this.c.Transform, e, { x, y, z, rotY: 0, scale: 1 });
    addComponent(this.c.Light, e, { r, g, b, intensity, radius, offsetY: 0 });
    if (flicker > 0) this.flicker.push({ e, base: intensity, phase: this.flicker.length * 1.7, amount: flicker });
  }

  private blocked(x: number, z: number, margin: number): boolean {
    const T = this.terrain;
    if (T.pathDistance(x, z) < 0.9 + margin) return true;
    if (T.land.stairHeight(x, z) !== null) return true;
    if (T.land.pondDistance(x, z) < 1.15) return true;
    for (const f of TERRAIN.flats) if (Math.hypot(x - f.x, z - f.z) < f.r + margin * 0.5) return true;
    for (const k of this.keepouts) if (Math.hypot(x - k.x, z - k.z) < k.r + margin) return true;
    return false;
  }

  /**
   * Forest in authored clusters (not uniform scatter): tall fir spires and spruces on the mesas and the back,
   * birch groves by the pond, small pines in the foreground. Seeded and deterministic.
   */
  private plantForest(): void {
    const T = this.terrain;
    const rnd = mulberry32(TERRAIN.seed + 404);
    const clusters: { x: number; z: number; r: number; n: number; kinds: string[]; s: [number, number] }[] = [
      { x: 3.2, z: -8.0, r: 2.0, n: 6, kinds: ['fir_a', 'fir_a', 'fir_b', 'spruce_a'], s: [0.85, 1.15] }, // back plateau
      { x: -8.7, z: -2.3, r: 1.4, n: 4, kinds: ['fir_b', 'fir_a', 'birch_a'], s: [0.8, 1.05] }, // back-left grove
      { x: 8.5, z: 1.7, r: 1.1, n: 3, kinds: ['fir_b', 'pine_b', 'shrub_a'], s: [0.6, 0.8] }, // front-right ledge
      { x: -1.6, z: -7.8, r: 2.4, n: 7, kinds: ['pine_c', 'spruce_a', 'fir_b', 'pine_a'], s: [0.8, 1.1] }, // back centre
      { x: -4.6, z: -9.0, r: 2.0, n: 5, kinds: ['pine_a', 'pine_c', 'spruce_a'], s: [0.8, 1.05] }, // far back
      { x: 8.4, z: -3.4, r: 2.0, n: 6, kinds: ['spruce_a', 'pine_a', 'pine_c', 'fir_b'], s: [0.75, 1.05] }, // right flank
      { x: -8.8, z: 2.6, r: 1.6, n: 5, kinds: ['birch_a', 'birch_a', 'pine_b', 'spruce_a'], s: [0.75, 1.0] }, // pond grove
      { x: -6.8, z: 7.0, r: 1.8, n: 4, kinds: ['pine_b', 'pine_a', 'birch_a'], s: [0.7, 0.95] }, // front-left
      { x: 1.6, z: 7.6, r: 1.4, n: 3, kinds: ['pine_b', 'shrub_b'], s: [0.7, 0.9] }, // foreground small
      { x: 9.2, z: 0.6, r: 1.4, n: 3, kinds: ['pine_c', 'birch_a'], s: [0.8, 1.0] },
    ];
    const placed: [number, number, number][] = [];
    for (const cl of clusters) {
      let made = 0;
      for (let attempt = 0; attempt < 80 && made < cl.n; attempt++) {
        const a = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd()) * cl.r;
        const x = cl.x + Math.cos(a) * rr;
        const z = cl.z + Math.sin(a) * rr;
        if (Math.hypot(x, z) > T.edgeRadius(Math.atan2(z, x)) - 0.9) continue;
        const onMesa = T.land.mesaAt(x, z);
        if (!onMesa && this.blocked(x, z, 0.3)) continue;
        if (onMesa && this.keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + 0.4)) continue;
        // keep trees off mesa rims so roots never hang over the cliff
        if (onMesa) {
          const th = Math.atan2(z - onMesa.cz, x - onMesa.cx);
          if (Math.hypot(x - onMesa.cx, z - onMesa.cz) > T.land.mesaRadius(onMesa, th) - 0.7) continue;
        }
        const kind = cl.kinds[Math.floor(rnd() * cl.kinds.length)]!;
        const s = cl.s[0] + rnd() * (cl.s[1] - cl.s[0]);
        if (placed.some(([px, pz, ps]) => Math.hypot(x - px, z - pz) < 0.95 * (s + ps))) continue;
        placed.push([x, z, s]);
        const k = 0.88 + rnd() * 0.12;
        const tint = (Math.round(255 * k * (0.97 + rnd() * 0.03)) | (Math.round(255 * k) << 8) | (Math.round(255 * k * (0.96 + rnd() * 0.04)) << 16) | (255 << 24)) >>> 0;
        const sway = kind.startsWith('birch') ? 0.4 : kind.startsWith('shrub') ? 0 : 0.3;
        this.place(kind, x, z, rnd() * Math.PI * 2, s, sway, rnd(), tint);
        made++;
      }
    }
  }

  /** Walk graph over the paths, points of interest and villager roles (owner feedback: a lived-in village). */
  private spawnVillagers(): Villagers | null {
    const v = (id: string): number | undefined => this.meshIds.get(`villager_${id}`);
    if (['a', 'b', 'c', 'd', 'e'].some((k) => v(k) === undefined)) return null;
    const P = this.poi;
    const ht = LAYOUT.heroTree;
    const br = LAYOUT.brazier;
    const st = LAYOUT.stall;
    const pond = TERRAIN.pond!;
    const sm = LAYOUT.snowman;
    const stallFront: [number, number] = [5.0, 1.4];
    const graph: NavGraph = {
      nodes: [
        { id: 'door', x: -2.64, z: -0.85, dwell: [2, 4], face: [-2.64, 3] },
        { id: 'yard', x: -2.3, z: 0.3 },
        { id: 'pondView', x: -3.25, z: 2.2, dwell: [4, 8], face: [pond.cx, pond.cz] },
        { id: 'junction', x: -0.9, z: 0.9 },
        { id: 'plaza', x: 0.6, z: 0.7 },
        { id: 'treeFront', x: 1.3, z: 0.4, dwell: [4, 8], face: [ht.x, ht.z] },
        { id: 'lights', x: 2.6, z: 1.6 },
        { id: 'bench', x: 1.6, z: 2.2, dwell: [5, 10], face: [ht.x, ht.z] },
        { id: 'stallWalk', x: 3.9, z: 1.9 },
        { id: 'stallFront', x: stallFront[0], z: stallFront[1], dwell: [4, 8], face: [st.x, st.z] },
        { id: 'fire', x: 4.2, z: 2.35, dwell: [5, 9], face: [br.x, br.z] },
        { id: 'south', x: 3.4, z: 3.6 },
        { id: 'gate', x: 4.6, z: 6.2, dwell: [3, 6], face: [1.5, 2.0] },
        { id: 'side1', x: 5.6, z: -0.9 },
        { id: 'side2', x: 5.0, z: -2.8 },
        { id: 'stairsBase', x: P.stairsBase![0], z: P.stairsBase![1] },
        { id: 'stairsTop', x: P.stairsTop![0], z: P.stairsTop![1] },
        { id: 'lookout', x: P.lookout![0], z: P.lookout![1], dwell: [6, 12], face: [6, 6] },
        { id: 'backA', x: -0.6, z: -1.2 },
        { id: 'woods', x: -0.6, z: -3.6, dwell: [3, 6], face: [-1.6, -7.8] },
      ],
      edges: [
        ['door', 'yard'], ['yard', 'junction'], ['yard', 'pondView'], ['junction', 'plaza'], ['plaza', 'treeFront'],
        ['treeFront', 'lights'], ['lights', 'bench'], ['lights', 'stallWalk'], ['stallWalk', 'stallFront'],
        ['stallWalk', 'fire'], ['lights', 'south'], ['south', 'fire'], ['south', 'gate'], ['stallFront', 'side1'],
        ['side1', 'side2'], ['side2', 'stairsBase'], ['stairsBase', 'stairsTop'], ['stairsTop', 'lookout'],
        ['plaza', 'backA'], ['backA', 'woods'],
      ],
    };
    // stall vendor stands behind the counter (stall faces the camera; local -Z is behind)
    const sr = facing(st.x, st.z, 8, 8);
    const vendor: [number, number] = [st.x - Math.sin(sr) * 0.55, st.z - Math.cos(sr) * 0.55];
    const specs: VillagerSpec[] = [
      { mesh: v('a')!, role: { kind: 'stroller', start: 'door' }, seed: 11 },
      { mesh: v('c')!, role: { kind: 'stroller', start: 'treeFront' }, seed: 23 },
      { mesh: v('e')!, role: { kind: 'stroller', start: 'lookout' }, seed: 37 },
      { mesh: v('b')!, role: { kind: 'stroller', start: 'gate' }, seed: 41 },
      { mesh: v('d')!, role: { kind: 'child', center: [sm.x, sm.z], radius: 1.15 }, scale: 0.72, seed: 53 },
      { mesh: v('b')!, role: { kind: 'child', center: [sm.x, sm.z], radius: 1.3 }, scale: 0.7, seed: 59 },
      { mesh: v('a')!, role: { kind: 'skater', center: [pond.cx, pond.cz], radii: [1.15, 0.95] }, seed: 61 },
      { mesh: v('d')!, role: { kind: 'skater', center: [pond.cx, pond.cz], radii: [0.75, 0.6] }, scale: 0.78, seed: 67 },
      { mesh: v('c')!, role: { kind: 'idler', at: [br.x - 0.75, br.z + 0.6], face: [br.x, br.z] }, seed: 71 },
      { mesh: v('e')!, role: { kind: 'idler', at: [br.x + 0.65, br.z - 0.65], face: [br.x, br.z] }, seed: 73 },
      { mesh: v('b')!, role: { kind: 'idler', at: vendor, face: [8, 8] }, seed: 79 },
    ];
    return new Villagers(this.world, this.c, (x, z) => this.terrain.surfaceHeight(x, z), graph, specs);
  }

  /** Candle-like flicker on warm lights ("quiet liveliness"); steady with reduced motion. */
  update(time: number, reducedMotion: boolean): void {
    this.villagers?.update(1 / 60, time, reducedMotion);
    const L = this.c.Light;
    for (const f of this.flicker) {
      const i = entityIndex(f.e);
      const a = f.amount;
      const k = reducedMotion ? 1 : 1 - a + a * (0.55 + 0.3 * Math.sin(time * 7.1 + f.phase) + 0.15 * Math.sin(time * 13.7 + f.phase * 2.3));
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

/** Blue-hour lighting, pushed slightly violet (TUNIC-like shadow hue) with a warmer key balance. */
export function applyBlueHour(renderer: Renderer): void {
  const f = renderer.frame;
  // Blender light travel (-0.5, -0.42, -0.76) Z-up -> engine Y-up (x, z, -y)
  const d = [-0.5, -0.76, 0.42];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  f.setVec('moonDir', d[0]! / l, d[1]! / l, d[2]! / l, 0.85);
  f.setVec('moonColor', ...hexLinear('#C8CDF4'), 0);
  f.setVec('skyAmb', 0.11, 0.12, 0.27, 0);
  f.setVec('groundAmb', 0.07, 0.06, 0.1, 0);
  f.setVec('fogColor', ...hexLinear('#2E3456'), 0);
  f.setVec('fogParams', 11, 18, 1 / 2048, 0);
  f.setVec('wind', 0.22, 0.12, 0, 1);
}
