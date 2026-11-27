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
import { Streets, type StreetPlan } from './streets';
import { Terrain, type TerrainLayout } from './terrain';

/**
 * "The First Snow" — Christmas village round 3 (owner feedback 2026-11-27): a planned village.
 * Town square with the Christmas tree, a ring road with sidewalks, lamps and crosswalks, house rows that face the
 * street (and the camera), an open park in front, gardens and a tree lot to the east, forest behind.
 * World: Y up, XZ ground, camera looks from +X+Z, so +Z faces are fronts.
 */
export const SCENE_ASSETS = [
  'cottage_golden', 'cottage_b', 'bakery_a', 'tudor_a', 'church_a', 'postoffice_a', 'toyshop_a', 'bluecottage_a',
  'herotree_a', 'pine_a', 'pine_b', 'pine_c', 'fir_a', 'fir_b', 'spruce_a', 'birch_a', 'roundtree_a', 'roundtree_b',
  'poplar_a', 'topiary_a', 'shrub_a', 'shrub_b', 'holly_a', 'rock_a', 'rock_b', 'rock_c', 'streetlamp_a', 'busstop_a',
  'gardenbed_a', 'picket_a', 'gift_a', 'gift_b', 'gift_c', 'snowman_a', 'woodpile_a', 'sled_a', 'bench_a', 'stall_a',
  'brazier_a', 'lightpoles_a', 'stump_a', 'signpost_a', 'van_a', 'car_a', 'bus_a', 'snowball_a', 'cup_a', 'snowfort_a',
  'villager_a', 'villager_b', 'villager_c', 'villager_d', 'villager_e',
] as const;

/** rotY that makes a model's +Z front face the point (tx, tz) from (x, z). */
export const facing = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);
/** Rotate a local (x, z) offset by rotY (same convention as the mesh shader). */
export const rotate = (x: number, z: number, rot: number): [number, number] => [Math.cos(rot) * x + Math.sin(rot) * z, -Math.sin(rot) * x + Math.cos(rot) * z];

export const STREETS: StreetPlan = { plaza: 4.5, ring: 5.9, roadWidth: 2.4, sidewalk: 0.8, outerWalks: ['n', 'w', 'e', 's'], crosswalks: ['n', 'w', 'e', 's'], cornerRadius: 1.8 };
export const WALK_LINE = STREETS.ring + STREETS.roadWidth / 2 + STREETS.sidewalk / 2; // sidewalk centre line (7.5)
const FRONT_LINE = STREETS.ring + STREETS.roadWidth / 2 + STREETS.sidewalk + 0.55; // building front line

/** House rows: north row faces +Z, west row faces +X; positions along the row are authored for rhythm. */
export const BUILDINGS: { id: string; row: 'n' | 'w'; at: number; scale: number }[] = [
  { id: 'tudor_a', row: 'n', at: -10.4, scale: 1 },
  { id: 'bakery_a', row: 'n', at: -5.9, scale: 1 },
  { id: 'church_a', row: 'n', at: -1.2, scale: 1 },
  { id: 'cottage_golden', row: 'n', at: 3.4, scale: 1.15 },
  { id: 'postoffice_a', row: 'n', at: 8.0, scale: 1 },
  { id: 'toyshop_a', row: 'w', at: -3.6, scale: 1 },
  { id: 'bluecottage_a', row: 'w', at: 0.9, scale: 1 },
  { id: 'cottage_b', row: 'w', at: 5.4, scale: 1.05 },
];

export const LAYOUT = {
  heroTree: { x: 0, z: 0 },
  stall: { x: -2.9, z: 2.9 },
  stall2: { x: 2.9, z: -2.9 },
  brazier: { x: 2.7, z: 2.7 },
  carol: { x: 0.3, z: 2.55 },
  snowman: { x: 1.6, z: 9.4 },
  busStop: { x: 8.7, z: 1.8 },
  pond: { cx: -2.2, cz: 11.4, rx: 3.0, rz: 1.8 },
  snowball: { a: [3.6, 10.6] as [number, number], b: [7.2, 11.4] as [number, number] },
} as const;

export const TERRAIN: TerrainLayout = {
  radius: 17.5,
  seed: 1225,
  pathWidth: 0.55,
  flats: [{ x: 0, z: 0, r: 15.5 }],
  // park footpaths (the streets are built separately)
  paths: [
    [[0, 7.9], [0.2, 9.0], [-0.4, 9.6]],
    [[0.2, 9.0], [2.4, 9.5], [4.6, 9.4]],
  ],
  pond: { cx: LAYOUT.pond.cx, cz: LAYOUT.pond.cz, rx: LAYOUT.pond.rx, rz: LAYOUT.pond.rz, rot: 0, depth: 0.45 },
};

const LIGHT_HEX = '#F6B85D';
const FIRE_HEX = '#FF9A4A';
const MAX_SCENE_LIGHTS = 128;

interface Keepout {
  x: number;
  z: number;
  r: number;
}
export interface Seat {
  x: number;
  z: number;
  rotY: number;
  seatY: number;
}

export class FirstSnowScene {
  readonly terrain = new Terrain(TERRAIN);
  readonly streets = new Streets(STREETS);
  readonly world = new World(8192);
  readonly c: CoreComponents;
  readonly missing: string[] = [];
  readonly seats: Seat[] = [];
  /** Named spots for villagers / vehicles (filled during layout). */
  readonly spots: Record<string, [number, number]> = {};
  readonly shops: { id: string; x: number; z: number; face: [number, number] }[] = [];
  readonly doors: { id: string; x: number; z: number }[] = [];
  /** Hooks for the living village (villagers, vehicles) installed after layout. */
  readonly tickers: ((dt: number, time: number, reducedMotion: boolean) => void)[] = [];
  private readonly renderQuery;
  private readonly lightQuery;
  private readonly batches: InstanceBatches;
  private readonly allLights = new Float32Array(MAX_SCENE_LIGHTS * 8);
  private readonly lightOut = new Float32Array(MAX_LIGHTS * 8);
  private readonly lightIdx: number[] = [];
  private readonly lightDist = new Float32Array(MAX_SCENE_LIGHTS);
  private readonly meshIds = new Map<string, number>();
  private flicker: { e: Entity; base: number; phase: number; amount: number }[] = [];
  private readonly draws: DrawRange[] = [];
  private readonly keepouts: Keepout[] = [];
  private readonly meshes: Record<string, PackedMesh>;
  private smokeCandidates: [number, number, number, number][] = [];

  constructor(private readonly renderer: Renderer, weather: WeatherEffects, meshes: Record<string, PackedMesh>) {
    this.meshes = meshes;
    this.c = registerCoreComponents(this.world);
    this.renderQuery = createQuery(this.world, [this.c.Transform, this.c.Renderable]);
    this.lightQuery = createQuery(this.world, [this.c.Transform, this.c.Light]);
    const T = this.terrain;

    this.spawn(renderer.addMesh(T.buildMesh(72, 168), 'terrain'), 0, 0, 0);
    this.spawn(renderer.addMesh(this.streets.build(), 'streets'), 0, 0, 0);
    this.spawn(renderer.addMesh(T.land.buildIce(), 'ice'), 0, 0, 0);
    this.spawn(renderer.addMesh(T.buildPathStones(), 'path-stones'), 0, 0, 0);
    for (const [id, mesh] of Object.entries(meshes)) this.meshIds.set(id, renderer.addMesh(mesh, id));
    for (const id of SCENE_ASSETS) if (!meshes[id]) this.missing.push(id);

    this.layoutBuildings();
    this.layoutSquare();
    this.layoutStreetFurniture();
    this.layoutEast();
    this.layoutPark();
    this.plantForest();
    weather.setSmokeEmitters(this.pickSmoke());
    this.batches = new InstanceBatches(this.world.capacity, 96);
  }

  meshId(id: string): number | undefined {
    return this.meshIds.get(id);
  }

  /** Ground for walkers and vehicles: sidewalks/plaza paving sit slightly above the snow. */
  walkHeight(x: number, z: number): number {
    return this.streets.paved(x, z) ? 0.05 : this.terrain.surfaceHeight(x, z);
  }

  // ------------------------------------------------------------------------------------------ layout
  private layoutBuildings(): void {
    for (const b of BUILDINGS) {
      const mesh = this.meshes[b.id];
      if (!mesh) continue;
      const front = mesh.bounds.max[2] * b.scale; // local +Z extent (front)
      const back = -mesh.bounds.min[2] * b.scale;
      const half = (mesh.bounds.max[0] - mesh.bounds.min[0]) * 0.5 * b.scale;
      let x: number;
      let z: number;
      let rot: number;
      if (b.row === 'n') {
        x = b.at;
        z = -FRONT_LINE - front;
        rot = 0;
      } else {
        x = -FRONT_LINE - front;
        z = b.at;
        rot = Math.PI / 2;
      }
      this.placeWithSockets(b.id, x, z, rot, b.scale, { lightRadius: 2.5, lightIntensity: 1.3 }, 0);
      this.keepouts.push({ x, z, r: Math.max(half, (front + back) / 2) + 0.4 });
      const door = mesh.sockets.find((s) => s.name.includes('door') || s.name.includes('shop'));
      const [dx, dz] = rotate(door ? door.position[0] * b.scale : 0, front + 0.35, rot);
      this.doors.push({ id: b.id, x: x + dx, z: z + dz });
      if (/bakery|toyshop|postoffice/.test(b.id)) {
        const shopLocal = b.id === 'bakery_a' ? -0.55 : b.id === 'toyshop_a' ? -0.45 : 1.45;
        const [sx, sz] = rotate(shopLocal, front + 0.55, rot);
        const [fx, fz] = rotate(shopLocal, front - 0.5, rot);
        this.shops.push({ id: b.id, x: x + sx, z: z + sz, face: [x + fx, z + fz] });
      }
    }
  }

  private layoutSquare(): void {
    const ht = LAYOUT.heroTree;
    this.placeWithSockets('herotree_a', ht.x, ht.z, 0.2, 1, { lightRadius: 3.0, lightIntensity: 1.3 }, 2.4);
    const gifts: [string, number, number, number, number][] = [
      ['gift_a', 1.3, 1.5, 0.3, 1], ['gift_b', 1.8, 0.7, -0.4, 1], ['gift_c', 0.6, 1.9, 0.9, 1], ['gift_a', 2.0, 1.5, 1.2, 0.75],
      ['gift_c', -1.4, 1.4, -0.2, 0.85], ['gift_b', 1.5, -1.3, 0.5, 0.9],
    ];
    for (const [id, x, z, r, s] of gifts) this.place(id, x, z, r, s);
    // benches on the four sides, facing the tree (two seats each)
    // pinwheel layout keeps the four crosswalk axes clear for walkers
    for (const [x, z] of [[-1.5, -3.5], [1.5, 3.5], [-3.5, 1.5], [3.5, -1.5]] as [number, number][]) this.bench(x, z, facing(x, z, ht.x, ht.z));
    // market: cocoa stall + ornament stall, both facing the camera; brazier; carol spot
    const st = LAYOUT.stall;
    const stRot = facing(st.x, st.z, 10, 10);
    this.placeWithSockets('stall_a', st.x, st.z, stRot, 1, { lightRadius: 2.6, lightIntensity: 1.5 }, 1.5);
    const [qx, qz] = rotate(0, 1.15, stRot);
    const [vx, vz] = rotate(0, -0.55, stRot);
    this.spots.stallQueue0 = [st.x + qx, st.z + qz];
    this.spots.stallVendor = [st.x + vx, st.z + vz];
    this.spots.stallFace = [st.x, st.z];
    const st2 = LAYOUT.stall2;
    this.placeWithSockets('stall_a', st2.x, st2.z, facing(st2.x, st2.z, 10, 10), 1, { lightRadius: 2.4, lightIntensity: 1.3 }, 1.5);
    const br = LAYOUT.brazier;
    this.placeWithSockets('brazier_a', br.x, br.z, 0, 1, { lightRadius: 3.2, lightIntensity: 2.0, hex: FIRE_HEX, flicker: 0.22 }, 1.2);
    this.spots.fire = [br.x, br.z];
    this.spots.carol = [LAYOUT.carol.x, LAYOUT.carol.z];
    // lamps at the four plaza corners and string lights across two market edges
    for (const [x, z] of [[-3.9, -3.9], [3.9, -3.9], [-3.9, 3.9], [3.9, 3.9]] as [number, number][]) this.lamp(x, z);
    this.placeWithSockets('lightpoles_a', 0, -4.25, 0, 1, { lightRadius: 2.2, lightIntensity: 0.8 }, 0);
    this.placeWithSockets('lightpoles_a', -4.25, 0, Math.PI / 2, 1, { lightRadius: 2.2, lightIntensity: 0.8 }, 0);
  }

  private bench(x: number, z: number, rot: number): void {
    this.place('bench_a', x, z, rot);
    for (const sx of [-0.35, 0.35]) {
      const [ox, oz] = rotate(sx, 0.06, rot);
      this.seats.push({ x: x + ox, z: z + oz, rotY: rot, seatY: this.walkHeight(x, z) + 0.48 });
    }
    this.keepouts.push({ x, z, r: 0.9 });
  }

  private layoutStreetFurniture(): void {
    const L = WALK_LINE;
    // street lamps and topiary planters alternate along the outer sidewalks (skipping the crosswalks)
    for (const a of [-10.5, -6.5, -2.5, 2.5, 6.5, 10.5]) this.lamp(a, -L - 0.25);
    for (const a of [-6.5, -2.5, 2.5, 6.5, 10.5]) this.lamp(-L - 0.25, a);
    for (const a of [-4.5, 4.5]) {
      this.lamp(L + 0.25, a);
      this.lamp(a, L + 0.25);
    }
    for (const a of [-8.5, -4.5, 4.5, 8.5]) this.place('topiary_a', a, -L - 0.25, 0, 0.9);
    for (const a of [-4.5, 4.5, 8.5]) this.place('topiary_a', -L - 0.25, a, 0, 0.9);
    for (const a of [-2.2, 2.2]) this.place('topiary_a', a, L + 0.25, 0, 0.8);
    this.place('signpost_a', 1.2, -L - 0.3, 0.4);
    this.place('signpost_a', -L - 0.3, -1.2, 1.2);
  }

  private layoutEast(): void {
    const bs = LAYOUT.busStop;
    this.place('busstop_a', bs.x, bs.z, -Math.PI / 2);
    this.spots.busStop = [STREETS.ring, bs.z];
    this.keepouts.push({ x: bs.x, z: bs.z, r: 1.3 });
    // fenced garden plots in a tidy grid
    for (const x of [9.9, 12.3]) for (const z of [-5.6, -3.2]) this.place('gardenbed_a', x, z, 0);
    const fence: [number, number, number][] = [
      [9.9, -7.0, 0], [12.3, -7.0, 0], [9.9, -1.8, 0], [12.3, -1.8, 0], [8.65, -5.75, Math.PI / 2], [8.65, -3.05, Math.PI / 2], [13.55, -4.4, Math.PI / 2],
    ];
    for (const [x, z, r] of fence) this.place('picket_a', x, z, r);
    this.keepouts.push({ x: 11.1, z: -4.4, r: 3.0 });
    // Christmas tree lot: rows of small cut pines
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) this.place('pine_b', 10.0 + i * 1.0, 3.6 + j * 1.0, i * 1.3 + j, 0.42, 0.25, i + j * 0.3);
    this.place('signpost_a', 9.2, 2.9, -0.6);
    this.place('picket_a', 11.0, 2.75, 0);
    this.keepouts.push({ x: 11.0, z: 4.6, r: 2.2 });
    // a woodpile and stump behind the Tudor house
    this.place('woodpile_a', -13.2, -6.6, Math.PI / 2);
    this.place('stump_a', -12.4, -5.2, 0.4);
    this.keepouts.push({ x: -13.0, z: -6.2, r: 1.4 });
  }

  private layoutPark(): void {
    const p = LAYOUT.pond;
    this.keepouts.push({ x: p.cx, z: p.cz, r: Math.max(p.rx, p.rz) * 1.05 });
    this.spots.pond = [p.cx, p.cz];
    this.place('snowman_a', LAYOUT.snowman.x, LAYOUT.snowman.z, facing(LAYOUT.snowman.x, LAYOUT.snowman.z, 9, 14), 0.75);
    this.keepouts.push({ x: LAYOUT.snowman.x, z: LAYOUT.snowman.z, r: 0.9 });
    for (const [x, z] of [[-5.9, 10.0], [1.4, 11.9]] as [number, number][]) this.bench(x, z, facing(x, z, p.cx, p.cz));
    this.spots.snowballA = LAYOUT.snowball.a;
    this.spots.snowballB = LAYOUT.snowball.b;
    // a snow fort in front of each team, facing the other team
    const [ax, az] = LAYOUT.snowball.a;
    const [bx, bz] = LAYOUT.snowball.b;
    this.place('snowfort_a', ax + (bx - ax) * 0.22, az + (bz - az) * 0.22, facing(ax, az, bx, bz));
    this.place('snowfort_a', bx + (ax - bx) * 0.22, bz + (az - bz) * 0.22, facing(bx, bz, ax, az));
    this.keepouts.push({ x: 5.4, z: 11.0, r: 2.6 });
    this.place('sled_a', 3.0, 8.8, 0.7);
    const park: [string, number, number, number, number][] = [
      ['roundtree_a', -7.0, 13.0, 0.3, 1], ['roundtree_b', 2.6, 13.8, 1.2, 0.9], ['poplar_a', -6.4, 8.6, 0, 1],
      ['poplar_a', 6.8, 8.4, 0, 0.9], ['roundtree_b', 9.4, 11.0, 2.0, 1], ['holly_a', -4.6, 13.6, 0.4, 0.9],
      ['shrub_a', 0.8, 13.6, 0.0, 0.9], ['rock_c', -0.9, 13.9, 0.9, 0.8], ['shrub_b', -7.8, 11.2, 0.5, 0.8],
    ];
    for (const [id, x, z, r, s] of park) this.place(id, x, z, r, s, id.includes('tree') || id.includes('poplar') ? 0.25 : 0);
  }

  /**
   * Forest backdrop in clusters: fir spires and spruce behind the north row, pine/birch strip west, mixed east;
   * keeps clear of streets, buildings and the park. Seeded and deterministic.
   */
  private plantForest(): void {
    const T = this.terrain;
    const rnd = mulberry32(TERRAIN.seed + 404);
    const clusters: { x: number; z: number; r: number; n: number; kinds: string[]; s: [number, number] }[] = [
      { x: -8.0, z: -13.6, r: 2.4, n: 7, kinds: ['fir_a', 'fir_b', 'spruce_a', 'pine_c'], s: [0.85, 1.15] },
      { x: -1.0, z: -14.8, r: 2.0, n: 5, kinds: ['fir_a', 'pine_c', 'fir_b'], s: [0.9, 1.2] },
      { x: 5.6, z: -13.6, r: 2.4, n: 7, kinds: ['spruce_a', 'fir_a', 'pine_a', 'roundtree_a'], s: [0.85, 1.1] },
      { x: 11.6, z: -10.6, r: 2.0, n: 5, kinds: ['pine_a', 'fir_b', 'spruce_a'], s: [0.8, 1.05] },
      { x: -13.4, z: -10.0, r: 2.2, n: 6, kinds: ['fir_a', 'pine_c', 'birch_a'], s: [0.8, 1.1] },
      { x: -13.8, z: 2.2, r: 2.0, n: 5, kinds: ['birch_a', 'pine_a', 'roundtree_b'], s: [0.8, 1.0] },
      { x: -12.0, z: 9.6, r: 2.2, n: 5, kinds: ['spruce_a', 'pine_b', 'birch_a'], s: [0.75, 1.0] },
      { x: 14.2, z: 1.2, r: 1.8, n: 4, kinds: ['pine_a', 'roundtree_a', 'fir_b'], s: [0.8, 1.0] },
      { x: 12.4, z: 9.4, r: 2.0, n: 4, kinds: ['pine_b', 'spruce_a', 'poplar_a'], s: [0.75, 0.95] },
      { x: -3.8, z: 15.4, r: 1.6, n: 3, kinds: ['pine_b', 'shrub_b'], s: [0.65, 0.85] },
    ];
    const placed: [number, number, number][] = [];
    for (const cl of clusters) {
      let made = 0;
      for (let attempt = 0; attempt < 90 && made < cl.n; attempt++) {
        const a = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd()) * cl.r;
        const x = cl.x + Math.cos(a) * rr;
        const z = cl.z + Math.sin(a) * rr;
        if (Math.hypot(x, z) > T.edgeRadius(Math.atan2(z, x)) - 1.0) continue;
        if (this.blocked(x, z, 0.4)) continue;
        const kind = cl.kinds[Math.floor(rnd() * cl.kinds.length)]!;
        const s = cl.s[0] + rnd() * (cl.s[1] - cl.s[0]);
        if (placed.some(([px, pz, ps]) => Math.hypot(x - px, z - pz) < 0.95 * (s + ps))) continue;
        placed.push([x, z, s]);
        const k = 0.88 + rnd() * 0.12;
        const tint = (Math.round(255 * k * (0.97 + rnd() * 0.03)) | (Math.round(255 * k) << 8) | (Math.round(255 * k * (0.96 + rnd() * 0.04)) << 16) | (255 << 24)) >>> 0;
        this.place(kind, x, z, rnd() * Math.PI * 2, s, kind.startsWith('birch') ? 0.4 : 0.3, rnd(), tint);
        made++;
      }
    }
  }

  // ------------------------------------------------------------------------------------------ helpers
  private blocked(x: number, z: number, margin: number): boolean {
    if (this.streets.paved(x, z, margin + 0.4)) return true;
    if (this.terrain.pathDistance(x, z) < 0.8 + margin) return true;
    if (this.terrain.land.pondDistance(x, z) < 1.2) return true;
    for (const k of this.keepouts) if (Math.hypot(x - k.x, z - k.z) < k.r + margin) return true;
    return false;
  }

  private lamp(x: number, z: number): void {
    if (this.place('streetlamp_a', x, z, Math.PI / 4)) this.light(x, this.walkHeight(x, z) + 2.0, z, 2.8, 1.25, 0.05);
    this.keepouts.push({ x, z, r: 0.45 });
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
    return this.spawn(mesh, x, this.walkHeight(x, z), z, rot, scale, sway, seed, tint);
  }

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
    const y0 = this.walkHeight(x, z);
    for (const sk of this.meshes[id]?.sockets ?? []) {
      const [sx, sy, sz] = sk.position;
      const [ox, oz] = rotate(sx * scale, sz * scale, rot);
      const wx = x + ox;
      const wz = z + oz;
      const wy = y0 + sy * scale;
      // chimneys only: fire / pot steam columns would hang in front of the Christmas tree
      if (sk.name.startsWith('socket_smoke')) {
        if (sk.name === 'socket_smoke') this.smokeCandidates.push([wx, wy, wz, Math.hypot(wx, wz)]);
      }
      else if (sk.name.startsWith('socket_light')) {
        const strong = sk.name.includes('door') || sk.name.includes('low') || sk.name.includes('fire') || sk.name.includes('shop');
        this.light(wx, wy, wz, light.lightRadius * (strong ? 1.15 : 1), light.lightIntensity * (strong ? 1.2 : 1), light.flicker ?? 0.07, light.hex);
      }
    }
  }

  /** The smoke system has a fixed emitter budget: keep the chimneys closest to the square. */
  private pickSmoke(): [number, number, number][] {
    return this.smokeCandidates
      .sort((a, b) => a[3] - b[3])
      .slice(0, 8)
      .map(([x, y, z]) => [x, y, z] as [number, number, number]);
  }

  private light(x: number, y: number, z: number, radius: number, intensity: number, flicker: number, hex = LIGHT_HEX): void {
    const e = this.world.create();
    const [r, g, b] = hexLinear(hex);
    addComponent(this.c.Transform, e, { x, y, z, rotY: 0, scale: 1 });
    addComponent(this.c.Light, e, { r, g, b, intensity, radius, offsetY: 0 });
    if (flicker > 0) this.flicker.push({ e, base: intensity, phase: this.flicker.length * 1.7, amount: flicker });
  }

  // ------------------------------------------------------------------------------------------ frame
  update(time: number, reducedMotion: boolean): void {
    for (const t of this.tickers) t(1 / 60, time, reducedMotion);
    const L = this.c.Light;
    for (const f of this.flicker) {
      const i = entityIndex(f.e);
      const a = f.amount;
      const k = reducedMotion ? 1 : 1 - a + a * (0.55 + 0.3 * Math.sin(time * 7.1 + f.phase) + 0.15 * Math.sin(time * 13.7 + f.phase * 2.3));
      L.intensity[i] = f.base * k;
    }
  }

  /** ECS render extraction -> instances; warm lights pooled to the MAX_LIGHTS closest to the camera focus. */
  extract(focusX = 0, focusZ = 0): void {
    const total = extractRenderables(this.world, this.c, this.renderQuery, this.batches);
    this.draws.length = 0;
    const b = this.batches;
    for (let m = 0; m < b.maxMeshes; m++) {
      const count = b.count[m]!;
      if (count > 0) this.draws.push({ mesh: m, first: b.offset[m]!, count });
    }
    this.renderer.setInstances(b.data, total, this.draws);
    const n = extractLights(this.c, this.lightQuery, this.allLights, MAX_SCENE_LIGHTS);
    const idx = this.lightIdx;
    idx.length = n;
    for (let i = 0; i < n; i++) {
      idx[i] = i;
      this.lightDist[i] = Math.hypot(this.allLights[i * 8]! - focusX, this.allLights[i * 8 + 2]! - focusZ);
    }
    idx.sort((a, c) => this.lightDist[a]! - this.lightDist[c]!);
    const keep = Math.min(n, MAX_LIGHTS);
    for (let k = 0; k < keep; k++) this.lightOut.set(this.allLights.subarray(idx[k]! * 8, idx[k]! * 8 + 8), k * 8);
    this.renderer.frame.setLightData(this.lightOut, keep);
  }
}

/** Blue-hour lighting, pushed slightly violet (TUNIC-like shadow hue) with a warmer key balance. */
export function applyBlueHour(renderer: Renderer): void {
  const f = renderer.frame;
  const d = [-0.5, -0.76, 0.42];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  f.setVec('moonDir', d[0]! / l, d[1]! / l, d[2]! / l, 0.85);
  f.setVec('moonColor', ...hexLinear('#C8CDF4'), 0);
  f.setVec('skyAmb', 0.11, 0.12, 0.27, 0);
  f.setVec('groundAmb', 0.07, 0.06, 0.1, 0);
  f.setVec('fogColor', ...hexLinear('#2E3456'), 0);
  f.setVec('fogParams', 14, 23, 1 / 2048, 0);
  f.setVec('wind', 0.22, 0.12, 0, 1);
}
