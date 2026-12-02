import type { PackedMesh } from '../engine/assets/pack';
import {
  InstanceBatches,
  RENDERABLE_FLAG_ALWAYS_VISIBLE,
  RENDERABLE_FLAG_INTERIOR,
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
import { MeshBuilder, type MeshData } from '../engine/renderer/meshBuilder';
import type { DrawRange, Renderer } from '../engine/renderer/renderer';
import {
  boulevardR,
  LEGACY_ISLANDS,
  ISLANDS,
  RING_WALK,
  RING_WIDTH,
  PLAZA_R,
  RING_R,
  ROADS,
  SPANS,
  buildBridge,
  buildCloudFloor,
  buildField,
  buildPlaza,
  buildRoundPlaza,
  buildSnowAngel,
  buildLawn,
  buildStones,
  buildBlanket,
  ISLAND_RING_R,
  MALL_PLAN,
  ROAD_WALK,
  ROAD_WIDTH,
  islandById,
  islandFramePoint,
  islandLayout,
  islandPolar,
  islandRingCentre,
  legacyRoadRingCentre,
  legacyRoadRingRadius,
  polar,
  type IslandKind,
  type IslandSpec,
} from './islands';
import { RIG, rigAmplitude, rigTint } from './rig';
import { ROAD_Y, RoadNet, WALK_Y } from './roads';
import { buildCrossingSigns, buildRailStation, buildRailTrack, buildTrainMesh, RAIL_ROUTE, RAIL_ROUTE_INNER, RAIL_STATION } from './rail/railMesh';
import { buildForecourt, buildParkingBays, buildTunnelMountain, buildTurningApron, findPortals, insideMountain, LOT_TOP, mountainHeight, type MountainSpec } from './worldV3';
import {
  BALLOON_PALETTES,
  CABIN_TINTS,
  FERRIS,
  buildBalloon,
  buildFerrisCabin,
  buildFerrisFrame,
  buildFerrisWheel,
  buildLightTunnel,
  buildLookoutTower,
  buildReserveSign,
  buildSandcastle,
  buildTikiTorch,
  buildTurtle,
  ferrisCabinPivot,
} from './landmarks';
import { BALLOON_ROUTES, balloonPose } from './balloons';
import { DECK_HALF, ISLAND_LINE, LINE_Y, PLATFORM_HALF, PLATFORM_TOP, PLATFORM_W, buildLineStation, buildViaduct, inLineStation, nearIslandLine } from './rail/islandLine';
import type { CommuterStation } from './commuters';
import { stringLights } from './meshKit';
import { buildBikeParking } from './bicycles';
import { hexToRgb8 } from '../engine/renderer/meshBuilder';
import { buildInteriorFurniture, buildInteriorRoom, buildInteriorSelectionRing } from './interior3d';
import { ROOM_SIZE, furnitureFootprint, type FurnitureKind, type InteriorRenderState } from './interior';
import { Terrain, type TerrainLayout } from './terrain';
import { settleSignalPoles, townSignals } from './traffic/signals';
import { buildSignals } from './traffic/signalMesh';
import { dressGardens, dressGround, dressGroves, dressIslands, type DressKit, type FreeOpts } from './dressing';
import type { ActivityVisualState } from './minigames';
import { buildWoodcutAxe, buildWoodcutLog } from './woodcutting3d';

/**
 * "The First Snow" — a winter archipelago of floating islands (owner feedback 2026-11-27, round 5):
 * a large main island with a roundabout town square, the church at its head, houses along soft curved roads,
 * a park, fields and an orchard; all satellite islands use straight concrete links and local roundabouts, while the
 * existing railway carries residents between distant islands.
 * World: Y up, XZ ground, the camera looks from +X+Z, so +Z/+X faces are fronts.
 */
export const SCENE_ASSETS = [
  'cottage_golden', 'cottage_b', 'bakery_a', 'tudor_a', 'church_a', 'postoffice_a', 'toyshop_a', 'bluecottage_a',
  'herotree_a', 'pine_a', 'pine_b', 'pine_c', 'fir_a', 'fir_b', 'spruce_a', 'birch_a', 'roundtree_a', 'roundtree_b',
  'poplar_a', 'topiary_a', 'shrub_a', 'shrub_b', 'holly_a', 'rock_a', 'rock_b', 'rock_c', 'streetlamp_a', 'busstop_a',
  'gardenbed_a', 'picket_a', 'gift_a', 'gift_b', 'gift_c', 'snowman_a', 'woodpile_a', 'sled_a', 'bench_a', 'stall_a',
  'brazier_a', 'lightpoles_a', 'stump_a', 'signpost_a', 'van_a', 'car_a', 'bus_a', 'snowball_a', 'cup_a', 'snowfort_a',
  'villager_a', 'villager_b', 'villager_c', 'villager_d', 'villager_e', 'villager_f', 'villager_g', 'villager_h',
  'villager_i', 'villager_j', 'santa_a', 'sleigh_a', 'reindeer_a', 'reindeer_b', 'sparkle_a', 'lantern_a',
  'barn_a', 'haybale_a', 'greenhouse_a', 'scarecrow_a', 'villager_k', 'swingframe_a', 'swingseat_a', 'pigeon_a', 'bicycle_a', 'bicycle_b', 'villager_l', 'villager_m',
  'herotree_b', 'choirstand_a', 'church_b', 'villager_n', 'villager_o', 'villager_p', 'villager_q',
  'snowman_b', 'snowman_c', 'snowman_d', 'snowman_e', 'carousel_a', 'cafetable_a',
  'slide_a', 'seesaw_a', 'springrider_a', 'springrider_b', 'candycart_a', 'carouselhorse_a', 'campfire_a', 'logbench_a',
  'stall_b', 'stall_c', 'stall_d', 'cornrow_a', 'pumpkins_a', 'train_a', 'train_b',
  'mall_a', 'palm_a', 'palm_b', 'beachhut_a', 'parasol_a', 'deer_a', 'fox_a', 'rabbit_a',
  // lively pass (2026-11-29): ground cover, flowers and garden props (tools/asset-factory/flora.py)
  'grass_a', 'grass_b', 'reeds_a', 'fern_a', 'fern_b', 'hellebore_a', 'heather_a', 'heather_b', 'poinsettia_a', 'planter_a', 'hedge_a',
  'hibiscus_a', 'mailbox_a', 'birdfeeder_a',
] as const;

/** rotY that makes a model's +Z front face the point (tx, tz) from (x, z). */
export const facing = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);
/** Rotate a local (x, z) offset by rotY (same convention as the mesh shader). */
export const rotate = (x: number, z: number, rot: number): [number, number] => [Math.cos(rot) * x + Math.sin(rot) * z, -Math.sin(rot) * x + Math.cos(rot) * z];

// ------------------------------------------------------------------------------------------ world plan
export const NET = new RoadNet(ROADS);
/** Zebra crossings: [road, island, degrees, radius] (polar around the island centre). */
const CROSSINGS: [string, IslandKind, number, number][] = [
  ...[27, 52, 96, 118, 143, 196, 228, 271, 309, 336].map((d): [string, IslandKind, number, number] => ['ring', 'main', d, RING_R]),
  ...([12, 71, 92, 160, 203, 236, 263, 352] as number[]).map((d): [string, IslandKind, number, number] => ['boulevard', 'main', d, boulevardR(d)]),
  ['avenueWest', 'main', 141, 31], ['avenueEast', 'main', 316, 30],
];
/** Add a zebra at the nearest authored sample; this keeps crossings on the real spline after a road is reshaped. */
const addCrossingAt = (roadId: string, x: number, z: number): void => {
  const road = NET.road(roadId);
  if (!road || road.samples.length === 0) return;
  let best = road.samples[0]!;
  let bestDistance = Math.hypot(best.x - x, best.z - z);
  for (const sample of road.samples) {
    const d = Math.hypot(sample.x - x, sample.z - z);
    if (d < bestDistance) {
      best = sample;
      bestDistance = d;
    }
  }
  NET.crossings.push({ road: roadId, s: clearOfCorners(road, best.s) });
};
for (const [road, isl, deg, r] of CROSSINGS) {
  const [x, z] = isl === 'main' ? polar(deg, r) : islandPolar(isl, deg, r);
  addCrossingAt(road, x, z);
}

// Each legacy island now has its own smooth roundabout. Four local zebras keep both sidewalks connected while the
// single straight concrete link to the main island replaces the old zig-zag legacy road network.
for (const island of LEGACY_ISLANDS) {
  const [cx, cz] = legacyRoadRingCentre(island);
  const ringR = legacyRoadRingRadius(island);
  for (const degrees of [0, 90, 180, 270]) {
    const [x, z] = polar(degrees, ringR, cx, cz);
    addCrossingAt(`ring_${island}`, x, z);
  }
}

// A crossing on the main-island mouth of each legacy link joins the two concrete sidewalks to the boulevard.
// The old islands remain separate towns; the existing Island Line still handles resident travel between them.
for (const island of LEGACY_ISLANDS) {
  const road = NET.road(`link_${island}`);
  if (!road) continue;
  const p = road.at(Math.min(6, road.length * 0.25));
  addCrossingAt(road.spec.id, p.x, p.z);
}

// The newer mall/eco/tropical islands use their own roundabout road. Four evenly spaced crossings make the ring
// traversable from either sidewalk while preserving the same curb/traffic rules as the main town.
for (const island of ['mall', 'eco', 'tropical'] as const) {
  const [cx, cz] = islandRingCentre(island);
  for (const degrees of [0, 90, 180, 270]) {
    const [x, z] = polar(degrees, ISLAND_RING_R, cx, cz);
    addCrossingAt(`ring_${island}`, x, z);
  }
}

/**
 * Slide a zebra along its road (the least distance either way) until both of its ends stand on real sidewalk, clear
 * of a junction's curb-return asphalt (owner: wide junctions for long vehicles moved the corners out).
 */
function clearOfCorners(R: NonNullable<ReturnType<typeof NET.road>>, s0: number): number {
  const off = R.half + R.spec.walk / 2;
  const ok = (s: number): boolean => {
    if (s < 0.5 || s > R.length - 0.5) return R.spec.closed;
    const p = R.at(((s % R.length) + R.length) % R.length);
    return [1, -1].every((side) => {
      const x = p.x - p.tz * off * side;
      const z = p.z + p.tx * off * side;
      return !NET.onJunctionAsphalt(x, z) && !NET.onRoad(x, z, 0.1);
    });
  };
  for (let d = 0; d <= 8; d += 0.35) {
    if (ok(s0 + d)) return s0 + d;
    if (ok(s0 - d)) return s0 - d;
  }
  return s0;
}

/** Road centre lines near an island (for terrain flattening). */
function linesNear(spec: IslandSpec): [number, number][][] {
  const out: [number, number][][] = [];
  for (const r of NET.roads) {
    let run: [number, number][] = [];
    for (const p of r.samples) {
      if (Math.hypot(p.x - spec.cx, p.z - spec.cz) < spec.radius + 3) run.push([p.x, p.z]);
      else if (run.length) {
        out.push(run);
        run = [];
      }
    }
    if (run.length) out.push(run);
  }
  return out;
}

/** Main island plan (radius 68): plaza r 14, roundabout, inner circle of civic buildings, park on the camera side. */
export const LAYOUT = {
  pond: { cx: polar(82, 28)[0], cz: polar(82, 28)[1], rx: 6.5, rz: 4.2 },
  snowball: { a: polar(8, 25), b: polar(24, 31) },
  /** a small market corner of three stalls (owner: too many stalls); the carol stage backs onto the tree at the
   *  centre and faces out towards the road (owner: so people can watch and listen), its crowd in front */
  stalls: [300, 321, 342] as number[],
  choir: 112,
  /** the stage turns this way (degrees) so the singers are seen at an angle, their crowd off to the side */
  choirFace: 88,
  church: { deg: 225 },
  busStop: 90,
  /** playground: two swing frames [degrees, radius] facing out towards the camera side */
  swings: [[108, 23.5]] as [number, number][],
  /** owner: a slide instead of the second swing, a seesaw and spring riders beside them */
  slide: [119, 26.4] as [number, number],
  /** Mỹ Ngọc and Thùy Trang's snowball duel, beside the playground */
  duel: { a: polar(56, 22.5), b: polar(62, 31) },
  /** open snow for snow angels */
  angels: [[30, 36], [100, 35], [122, 35.5]] as [number, number][],
} as const;

const ROAD_HALF_WALK = RING_WIDTH / 2 + RING_WALK;
/** the town-square tree and the church at the head of the square, twice their old size (owner request) */
const PLAZA_TREE_SCALE = 1.85; // owner: smaller, so its star no longer hides the church door
const CHURCH_SCALE = 1.12;
/** no two street lamps closer than this (one lamp lights one place) */
/** Per-tree foliage tint (multiplies albedo): small value and hue shifts so neighbouring trees are never twins. */
function foliageTint(rnd: () => number): number {
  const k = 0.84 + rnd() * 0.16;
  const warm = rnd();
  const r = Math.round(255 * k * (0.9 + warm * 0.1));
  const g = Math.round(255 * k);
  const b = Math.round(255 * k * (0.92 + (1 - warm) * 0.08));
  return (r | (g << 8) | (b << 16) | (255 << 24)) >>> 0;
}
const LAMP_SPACING = 4.2;
/** owner: houses, trees and people a little bigger */
const HOUSE_SCALE = 1.1;
const TREE_SCALE = 1.15;
const TREE_KINDS = /^(pine|fir|spruce|birch|roundtree|poplar|holly|topiary|shrub)_/;
/** props that must never sit on a road or sidewalk (slid off, or skipped) */
const ROAD_SHY = new Set(['stall_a', 'stall_b', 'stall_c', 'stall_d', 'woodpile_a', 'snowman_a', 'haybale_a', 'scarecrow_a', 'brazier_a', 'sled_a', 'stump_a', 'rock_c', 'herotree_a', 'lightpoles_a', 'gardenbed_a']);

/** Swing bar height and seat offsets (tools/asset-factory/playground.py). */
const SWING_BAR = 2.0;
const SWING_SEAT_X = 0.65;
export interface SwingSeatSpot {
  x: number;
  z: number;
  rotY: number;
  groundY: number;
  pivotY: number;
  seat: Entity;
  pair: number;
  island: IslandKind;
}

/** Fields: [degrees, radius, width, depth] around the island centre (flattened ground under each). */
// (the field at 76° made way for the road to the tropical island)
const MAIN_FIELDS: [number, number, number, number][] = [[9, 55, 9.5, 5], [33, 60, 6, 4], [61, 55, 7, 5.5], [92, 61, 8.5, 4.2]];
const FARM_FIELDS: [number, number, number, number][] = [[40, 6.5, 6.4, 4.2], [95, 8.5, 5.6, 4.0], [150, 7.6, 5.0, 3.6]];
/** Local polar on a satellite with its layout rotation, relative to the island centre (for terrain layouts). */
const localRot = (id: IslandKind, deg: number, r: number): [number, number] => {
  const I = islandById(id);
  const [x, z] = islandPolar(id, deg, r);
  return [x - I.cx, z - I.cz];
};
const fieldFlats = (list: [number, number, number, number][], id: IslandKind = 'main'): { x: number; z: number; r: number }[] =>
  list.map(([deg, r, w, d]) => {
    const [x, z] = id === 'main' ? polar(deg, r) : localRot(id, deg, r);
    return { x, z, r: Math.hypot(w, d) / 2 / 0.75 + 0.4 };
  });

/** World v3 tropical island: its lagoon lies beyond the roundabout, on the camera side (local to the island centre). */
const LAGOON = (() => {
  const I = islandById('tropical');
  const [rx, rz] = islandRingCentre('tropical');
  const L = Math.hypot(I.cx, I.cz) || 1;
  const ux = I.cx / L;
  const uz = I.cz / L;
  const d = ISLAND_RING_R + ROAD_WIDTH / 2 + ROAD_WALK + 1.4 + 3.6;
  return { cx: rx + ux * d - I.cx, cz: rz + uz * d - I.cz, rx: 6.4, rz: 3.6, rot: Math.atan2(ux, -uz), depth: 0.45 };
})();

const EXTRA: Partial<Record<IslandKind, Partial<TerrainLayout>>> = {
  main: {
    flats: [{ x: 0, z: 0, r: 46 }, ...fieldFlats(MAIN_FIELDS)],
    pond: { cx: LAYOUT.pond.cx, cz: LAYOUT.pond.cz, rx: LAYOUT.pond.rx, rz: LAYOUT.pond.rz, rot: 0.4, depth: 0.45 },
    paths: [
      [polar(72, RING_R + 3.2), polar(67, 24), polar(57, 28), polar(61, 34.5), polar(79, 36), polar(99, 34.5), polar(106, 29.5), polar(99, 24), polar(86, RING_R + 3.2)],
      [polar(17, RING_R + 3.2), polar(15, 25.5), polar(27, 30.5), polar(40, 31.5)],
      [polar(47, 45.6), polar(48.5, 48.5), polar(47, 50.8)],
    ],
  },
  // the farm island is farmland: flat all over so the plots, rows and greenhouses sit level
  farm: { flats: [{ x: 0, z: 0, r: 19 }] },
  mall: { flats: [{ x: 0, z: 0, r: 19 }] },
  eco: { flats: [{ x: 0, z: 0, r: 18 }] },
  // warm sand instead of snow, and a turquoise lagoon (owner: a Hawaii climate even at Christmas)
  tropical: {
    flats: [{ x: 0, z: 0, r: 18 }],
    pond: LAGOON,
    ground: { base: '#E4CB98', hi: '#F2E0B6', packed: '#D3B783', lip: '#DABF8C' },
  },
  lake: { pond: { cx: localRot('lake', 150, 4)[0], cz: localRot('lake', 150, 4)[1], rx: 6.6, rz: 4.4, rot: -0.5, depth: 0.45 } },
  forest: {
    mesas: [{ cx: localRot('forest', 232, 6.2)[0], cz: localRot('forest', 232, 6.2)[1], r: 3.6, h: 1.8, seed: 9 }],
    stairs: [{ mesa: 0, angle: Math.PI / 4, width: 1.1 }],
  },
};

export const TERRAINS = Object.fromEntries(ISLANDS.map((spec) => [spec.id, new Terrain(islandLayout(spec, spec.id === 'main' ? [...linesNear(spec), [...RAIL_ROUTE], [...RAIL_ROUTE_INNER]] : linesNear(spec), EXTRA[spec.id] ?? {}))])) as Record<IslandKind, Terrain>;

/** Distance from (x, z) to the nearer railway track centre line is under 1.1 + margin (keep things off the tracks). */
/** Near the ground railway on the main island rim only (the Island Line viaduct is above it). */
function nearGroundRail(x: number, z: number, margin: number): boolean {
  const reach = 1.1 + margin;
  if (Math.hypot(x, z) < 40) return false;
  for (const route of [RAIL_ROUTE, RAIL_ROUTE_INNER]) {
    for (let i = 0; i < route.length; i += 1) {
      const a = route[i]!;
      const b = route[(i + 1) % route.length]!;
      if (Math.abs(a[0] - x) > reach + 3 && Math.abs(b[0] - x) > reach + 3) continue;
      if (segDistance(x, z, a[0], a[1], b[0], b[1]) < reach) return true;
    }
  }
  return false;
}

export function nearRail(x: number, z: number, margin: number): boolean {
  const reach = 1.1 + margin;
  const r = Math.hypot(x, z);
  if (r < 40) return false;
  // nothing tall under the Island Line viaduct, and its stations' stairs stay clear
  if (nearIslandLine(x, z, Math.min(4, 1.7 + margin)) || inLineStation(x, z, 0.3 + margin * 0.5)) return true;
  for (const route of [RAIL_ROUTE, RAIL_ROUTE_INNER]) {
    for (let i = 0; i < route.length; i += 1) {
      const a = route[i]!;
      const b = route[(i + 1) % route.length]!;
      if (Math.abs(a[0] - x) > reach + 3 && Math.abs(b[0] - x) > reach + 3) continue;
      if (segDistance(x, z, a[0], a[1], b[0], b[1]) < reach) return true;
    }
  }
  return false;
}

function segDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/**
 * Where roads cross the railway: centre of the two tracks, road tangent, half width with one sidewalk, the
 * carriageway's half width and its surface height (for the crossing signs, barriers and stop lines).
 */
export function railCrossings(): [number, number, number, number, number, number, number][] {
  const out: [number, number, number, number, number, number, number][] = [];
  for (const road of NET.roads) {
    const S = road.samples;
    for (let i = 0; i + 1 < S.length; i += 1) {
      const p = S[i]!;
      const q = S[i + 1]!;
      const mx = (p.x + q.x) / 2;
      const mz = (p.z + q.z) / 2;
      if (!nearGroundRail(mx, mz, -0.9)) continue;
      if (out.some(([x, z]) => Math.hypot(x - mx, z - mz) < 4.5)) continue;
      // the middle of the double track along this road
      let sx = 0;
      let sz = 0;
      let n = 0;
      for (let k = Math.max(0, i - 12); k < Math.min(S.length, i + 12); k += 1) {
        if (nearGroundRail(S[k]!.x, S[k]!.z, -0.6)) {
          sx += S[k]!.x;
          sz += S[k]!.z;
          n += 1;
        }
      }
      if (n) out.push([sx / n, sz / n, p.tx, p.tz, road.half + road.spec.walk, road.half, ROAD_Y + road.index * 0.002]);
    }
  }
  return out;
}
export const SATELLITES: { spec: IslandSpec; terrain: Terrain }[] = ISLANDS.filter((i) => i.id !== 'main').map((spec) => ({ spec, terrain: TERRAINS[spec.id] }));

const LIGHT_HEX = '#F6B85D';
const FIRE_HEX = '#FF9A4A';
const MAX_SCENE_LIGHTS = 1024;

interface Cluster {
  x: number;
  z: number;
  r: number;
  n: number;
  kinds: string[];
  s: [number, number];
}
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
interface Footprint {
  x: number;
  z: number;
  rot: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
/** A building that stood: its walls (local extents of the scaled model, front +z) and its door spot. */
export interface HouseLot extends Footprint {
  id: string;
  island: IslandKind;
  /** door spot (world), 0.35 m in front of the step */
  door: [number, number];
  /** local x of the door on the front */
  doorX: number;
}

/** A small authored world prop that owns a location activity (currently wood piles). */
export interface ActivityPlace {
  id: string;
  island: IslandKind;
  x: number;
  z: number;
  rot: number;
}

interface WoodcutRig {
  readonly key: string;
  readonly body: Entity;
  readonly axe: Entity;
  readonly log: Entity;
  readonly bodyX: number;
  readonly bodyY: number;
  readonly bodyZ: number;
  readonly bodyRot: number;
  readonly axeX: number;
  readonly axeY: number;
  readonly axeZ: number;
  readonly axeRot: number;
  readonly logX: number;
  readonly logY: number;
  readonly logZ: number;
  readonly seed: number;
}

export class FirstSnowScene {
  readonly terrain = TERRAINS.main;
  readonly net = NET;
  readonly world = new World(12288);
  readonly c: CoreComponents;
  readonly missing: string[] = [];
  readonly seats: Seat[] = [];
  /** Named spots for villagers / vehicles (filled during layout). */
  readonly spots: Record<string, [number, number]> = {};
  readonly shops: { id: string; x: number; z: number; face: [number, number] }[] = [];
  readonly doors: { id: string; x: number; z: number; island: IslandKind; face: [number, number] }[] = [];
  /** Swing seats (scene-owned seat entities the villager system swings with their riders). */
  readonly swings: SwingSeatSpot[] = [];
  /** Snow-angel spots and duel / shovel areas per island (world coordinates). */
  readonly angels: { x: number; z: number; rotY: number; island: IslandKind }[] = [];
  readonly shovelPaths: { island: IslandKind; pts: [number, number][] }[] = [];
  private readonly lamps: [number, number][] = [];
  private readonly benchSpots: [number, number][] = [];
  /** snowman-building spots: the entity is driven by the villager system (grows, stands, melts) */
  readonly snowmanSites: { x: number; z: number; island: IslandKind; entity: Entity; full: string }[] = [];
  /** playground slides (villager SLIDE activity) */
  readonly slides: { x: number; z: number; rotY: number; groundY: number; island: IslandKind }[] = [];
  /** the turning carousel and its bobbing horses (villager RIDE activity reads the saddles) */
  carouselSpot: { x: number; z: number; count: number; seat: (k: number, out: Float32Array) => void } | null = null;
  /** campfire circle on the picnic lawn: seats on the logs and standing singers (life.ts CampfireCircle) */
  readonly campfireSeats: { x: number; z: number; rotY: number; seatY: number }[] = [];
  readonly campfireStands: { x: number; z: number; rotY: number }[] = [];
  /** crowns of the leafy trees (falling leaves) */
  readonly leafTrees: [number, number, number][] = [];
  /** last camera focus (extract) for effects that favour what is on screen */
  readonly focus: [number, number] = [0, 0];
  /** the crowd at the carol stage (spawned and animated by life.ts) */
  readonly audience: { x: number; z: number; rotY: number; child: boolean; seed: number }[] = [];
  /** Hooks for the living village (villagers, vehicles) installed after layout. */
  readonly tickers: ((dt: number, time: number, reducedMotion: boolean) => void)[] = [];
  /** Per-island points of interest for the living village (world coordinates). */
  readonly islandSpots: Record<string, Record<string, [number, number]>> = {};
  readonly islandSeats: Record<string, Seat[]> = {};
  /** Building / snow-fort footprints (oriented boxes, world) that walkers must stay out of. */
  readonly footprints: Footprint[] = [];
  /** Chimney tops (world) for Santa's visits. */
  readonly chimneys: [number, number, number][] = [];
  /** Santa's rooftops: chimney top, ridge height, street direction, door. */
  readonly rooftops: { x: number; z: number; roofY: number; chimney: [number, number, number]; front: [number, number]; door: [number, number]; doorY: number }[] = [];
  /** Tall things the sleigh must clear (hero trees, church towers). */
  readonly tall: { x: number; z: number; top: number; r: number }[] = [];
  private readonly renderQuery;
  private readonly lightQuery;
  private readonly batches: InstanceBatches;
  private readonly allLights = new Float32Array(MAX_SCENE_LIGHTS * 8);
  private readonly lightOut = new Float32Array(MAX_LIGHTS * 8);
  private readonly lightIdx: number[] = [];
  private readonly lightDist = new Float32Array(MAX_SCENE_LIGHTS);
  private readonly meshIds = new Map<string, number>();
  private readonly woodcutRigs: WoodcutRig[] = [];
  private woodcutKey: string | null = null;
  private woodcutActive = false;
  private woodcutPulse = 0;
  private readonly interiorMeshIds = new Map<FurnitureKind, number>();
  private readonly interiorFurnitureEntities: Entity[] = [];
  private readonly interiorLightEntities: Entity[] = [];
  private readonly interiorRoomEntity: Entity;
  private readonly interiorSelectionEntity: Entity;
  private readonly characterFocusEntity: Entity;
  private characterFocus: Entity | null = null;
  private interiorState: InteriorRenderState | null = null;
  private flicker: { e: Entity; base: number; phase: number; amount: number }[] = [];
  private readonly draws: DrawRange[] = [];
  private readonly keepouts: Keepout[] = [];
  private readonly meshes: Record<string, PackedMesh>;
  private smokeCandidates: [number, number, number, number][] = [];
  /** Render interpolation (owner: "characters stutter"): transforms before the last fixed step, and scratch. */
  private prev: Float32Array[] = [];
  private saved: Float32Array[] = [];
  /** Island being laid out; its plazas (world). */
  private isl: IslandSpec = islandById('main');
  private readonly plazas: { x: number; z: number; half: number }[] = [];
  private angelMesh: number | undefined;
  private readonly colliders: { x: number; z: number; r: number }[] = [];
  private readonly colliderGrid = new Map<number, number[]>();
  /** round props greenery keeps clear of (place, placeWithSockets); posts also keep conifer branches off them */
  private readonly solids: { x: number; z: number; r: number; post: boolean }[] = [];
  /** every building that stood (gardens are laid out round them, dressing.ts) */
  readonly houses: HouseLot[] = [];
  /** Authored interactive props that are not buildings, such as the wood storage piles. */
  readonly activityPlaces: ActivityPlace[] = [];
  /** the tunnel mountains (eco reserve, rail tunnel): centre, turn and shape, for "inside the mountain" tests */
  readonly mountains: { x: number; z: number; rot: number; spec: MountainSpec }[] = [];
  /** people sitting round a fire on logs (life.ts CampfireCircle): the beach bonfire, the hikers' campfire */
  readonly circles: { island: IslandKind; seats: Seat[]; stands: { x: number; z: number; rotY: number }[] }[] = [];
  /** every tree that stood: x, z, asset, scale (ground cover gathers at their feet) */
  private readonly treeSpots: [number, number, string, number][] = [];
  /** gravel paths (stonePath polylines), kept clear of plants and props */
  private readonly gravel: [number, number][][] = [];

  /** live wind (x, z) shared with the snow (main.ts updates it with the weather) */
  readonly wind: [number, number];

  constructor(private readonly renderer: Renderer, weather: WeatherEffects, meshes: Record<string, PackedMesh>) {
    this.wind = weather.wind;
    this.meshes = meshes;
    this.c = registerCoreComponents(this.world);
    this.renderQuery = createQuery(this.world, [this.c.Transform, this.c.Renderable]);
    this.lightQuery = createQuery(this.world, [this.c.Transform, this.c.Light]);
    for (const [id, mesh] of Object.entries(meshes)) this.meshIds.set(id, renderer.addMesh(mesh, id));
    this.meshIds.set('train_red', renderer.addMesh(buildTrainMesh(), 'train-red'));
    this.meshIds.set('woodcut-axe', renderer.addMesh(buildWoodcutAxe(), 'woodcut-axe'));
    this.meshIds.set('woodcut-log', renderer.addMesh(buildWoodcutLog(), 'woodcut-log'));
    this.meshIds.set('bike-parking', renderer.addMesh(buildBikeParking(), 'bike-parking'));
    for (const id of SCENE_ASSETS) if (!meshes[id]) this.missing.push(id);

    // The room is procedural and deterministic so it stays lightweight on review devices and does not mutate the
    // shared cottage Blender source. It lives in a separate render layer and is hidden until the HUD opens a house.
    const roomMesh = renderer.addMesh(buildInteriorRoom(), 'interior-room');
    this.interiorRoomEntity = this.spawnInterior(roomMesh, 0, 0, 0);
    for (const kind of ['fireplace', 'rug', 'table', 'armchair', 'tree', 'bed', 'bookshelf', 'lamp'] as FurnitureKind[]) {
      this.interiorMeshIds.set(kind, renderer.addMesh(buildInteriorFurniture(kind), `interior-${kind}`));
    }
    const fallbackMesh = this.interiorMeshIds.get('rug') ?? roomMesh;
    for (let i = 0; i < 32; i += 1) this.interiorFurnitureEntities.push(this.spawnInterior(fallbackMesh, 0, 0, 0));
    this.interiorSelectionEntity = this.spawnInterior(renderer.addMesh(buildInteriorSelectionRing(), 'interior-selection'), 0, 0, 0);
    this.characterFocusEntity = this.spawn(renderer.addMesh(buildInteriorSelectionRing(), 'character-focus-ring'), 0, -100, 0, 0, 1, 0, 0, 0xffffffff, true);
    this.c.Renderable.flags[entityIndex(this.characterFocusEntity)] = 0;
    for (const [x, y, z, intensity, radius] of ([[0, 2.8, -0.2, 1.45, 5.5], [2.9, 2.1, 1.8, 0.72, 3.6], [-2.7, 1.55, -2.5, 0.9, 3.8]] as [number, number, number, number, number][])) {
      const e = this.world.create();
      addComponent(this.c.Transform, e, { x, y, z, rotY: 0, scale: 1 });
      const [r, g, b] = hexLinear('#FFD786');
      addComponent(this.c.Light, e, { r, g, b, intensity: 0, radius, offsetY: 0 });
      this.interiorLightEntities.push(e);
    }
    this.syncInterior();

    // ground, sea of clouds, bridges and roads
    this.spawn(renderer.addMesh(buildCloudFloor(), 'clouds'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    for (const spec of ISLANDS) {
      const T = TERRAINS[spec.id];
      const big = spec.id === 'main';
      this.spawn(renderer.addMesh(T.buildMesh(big ? 150 : 48, big ? 340 : 120), `terrain-${spec.id}`), spec.cx, 0, spec.cz, 0, 1, 0, 0, 0xffffffff, true);
      if (T.layout.pond) this.spawn(renderer.addMesh(spec.id === 'tropical' ? T.land.buildLagoon() : T.land.buildIce(), `ice-${spec.id}`), spec.cx, 0, spec.cz, 0, 1, 0, 0, 0xffffffff, true);
      if (T.layout.mesas?.length) this.spawn(renderer.addMesh(T.land.buildCliffs(), `cliffs-${spec.id}`), spec.cx, 0, spec.cz, 0, 1, 0, 0, 0xffffffff, true);
      if (T.layout.paths.length) this.spawn(renderer.addMesh(T.buildPathStones(), `paths-${spec.id}`), spec.cx, 0, spec.cz, 0, 1, 0, 0, 0xffffffff, true);
    }
    const bb = new MeshBuilder();
    const lanterns: [number, number, number][] = [];
    SPANS.forEach((e, i) => lanterns.push(...buildBridge(bb, e, 700 + i)));
    this.spawn(renderer.addMesh(bb.build(), 'bridges'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    const tropicIsl = islandById('tropical');
    const inTropic = (x: number, z: number): boolean => Math.hypot(x - tropicIsl.cx, z - tropicIsl.cz) < tropicIsl.radius + 2;
    // traffic lights at the street junctions (traffic/signals.ts) paint their own stop lines instead of give-way ones
    for (const j of townSignals(NET, railCrossings()).junctions) NET.signalised.add(j);
    this.spawn(renderer.addMesh(NET.build((x, z) => this.onSpan(x, z) || inTropic(x, z)), 'roads'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    // the railway: two tracks near the rim (rails flush where roads cross), the station, crossing signs
    const onRoad = (x: number, z: number): boolean => NET.onRoad(x, z, 0.35);
    this.spawn(renderer.addMesh(buildRailTrack(RAIL_ROUTE, true, onRoad), 'rail-track'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    this.spawn(renderer.addMesh(buildRailTrack(RAIL_ROUTE_INNER, true, onRoad), 'rail-track-inner'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    this.spawn(renderer.addMesh(buildRailStation(), 'rail-station'), RAIL_STATION.x, this.walkHeight(RAIL_STATION.x, RAIL_STATION.z), RAIL_STATION.z, RAIL_STATION.rot, 1, 0, 0, 0xffffffff, true);
    this.footprints.push({ x: RAIL_STATION.x, z: RAIL_STATION.z, rot: RAIL_STATION.rot, minX: -7.6, maxX: 7.6, minZ: -2.3, maxZ: 2.5 });
    this.keepouts.push({ x: RAIL_STATION.x, z: RAIL_STATION.z, r: 8.5 });
    this.spawn(renderer.addMesh(buildCrossingSigns(railCrossings()), 'rail-crossings'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    // decor keeps clear of each barrier unit (sign post, boom drive and the boom's counterweight; rail/crossings.ts)
    for (const [x, z, rx, rz, half] of railCrossings()) {
      for (const s of [1, -1]) {
        const out = half + 0.55;
        this.keepouts.push({ x: x + rx * s * 3.3 + rz * s * out, z: z + rz * s * 3.3 - rx * s * out, r: 0.9 });
      }
    }
    // decor keeps clear of each traffic-light pole, and street lamps keep their spacing from it as from a lamp post
    for (const a of townSignals(NET).approaches) {
      this.keepouts.push({ x: a.poleX, z: a.poleZ, r: 1.1 });
      this.lamps.push([a.poleX, a.poleZ]);
    }
    this.railTunnel();
    this.islandLine();
    for (const [x, y, z] of lanterns) {
      const id = this.meshIds.get('lantern_a');
      if (id === undefined) continue;
      this.spawn(id, x, y, z, 0, 1);
      this.light(x, y + 1.6, z, 2.6, 1.2, 0.06);
    }

    // main island
    this.layoutPlaza();
    this.layoutTownCircle();
    this.layoutPark();
    this.layoutFields();
    // satellites
    const layouts: Record<string, () => void> = {
      market: () => this.layoutMarket(),
      hamlet: () => this.layoutHamlet(),
      workshop: () => this.layoutWorkshop(),
      forest: () => this.layoutForestIsland(),
      lake: () => this.layoutLake(),
      farm: () => this.layoutFarm(),
      mall: () => this.layoutMall(),
      eco: () => this.layoutEcoIsland(),
      tropical: () => this.layoutTropicalIsland(),
    };
    for (const sat of SATELLITES) {
      this.isl = sat.spec;
      this.islandSpots[sat.spec.id] = {};
      this.islandSeats[sat.spec.id] = [];
      layouts[sat.spec.id]?.();
    }
    this.isl = islandById('main');
    // houses along every road first (their doors decide where nothing tall may stand), then lamps, trees, forests
    this.houseLots();
    // the traffic-light poles step out of any door zone now the houses stand; then the lights are built
    const signals = townSignals(NET);
    const poleBlocked = (x: number, z: number): boolean => this.inDoorZone(x, z) || this.onSpan(x, z, 0.5) || !this.islandAt(x, z, 0.3);
    settleSignalPoles(signals, poleBlocked, (x, z) => this.walkHeight(x, z));
    this.spawn(this.renderer.addMesh(buildSignals(signals), 'traffic-signals'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    this.streetLamps();
    this.avenueTrees();
    // the lively pass (dressing.ts): gardens round every house and life on the new islands, then more groves; the
    // rim forest fills what is left; grass, ferns, flowers and reeds come last, round whatever stands
    const kit = this.dressKit();
    dressIslands(kit);
    dressGardens(kit);
    dressGroves(kit);
    for (const spec of ISLANDS) {
      this.isl = spec;
      if (spec.id !== 'tropical') this.rimForest(spec.id === 'main' ? 320 : spec.id === 'forest' ? 95 : spec.id === 'farm' ? 14 : spec.id === 'eco' ? 55 : 26, spec.seed * 7 + 3);
    }
    dressGround(kit);
    this.isl = islandById('main');
    weather.setSmokeEmitters(this.pickSmoke());
    // no snow falls on the tropical island (its own climate)
    const tropic = islandById('tropical');
    weather.setClearZone(tropic.cx, tropic.cz, tropic.radius + 1, 6);
    renderer.frame.setVec('climate', tropic.cx, tropic.cz, tropic.radius + 0.5, 5);
    this.balloons();
    this.createWoodcutRigs();
    this.tickers.push((dt, time, reducedMotion) => this.updateWoodcutRigs(dt, time, reducedMotion));
    this.buildColliderGrid();
    this.batches = new InstanceBatches(this.world.capacity, 256);
  }

  /** Return the nearest authored house under a ground click, including its small doorstep area. */
  houseAt(x: number, z: number): HouseLot | null {
    let found: HouseLot | null = null;
    let distance = Infinity;
    for (const house of this.houses) {
      const inWalls = inBox(house, x, z, 0.22);
      const atDoor = Math.hypot(x - house.door[0], z - house.door[1]) <= 1.25;
      if (!inWalls && !atDoor) continue;
      const nextDistance = Math.hypot(x - house.x, z - house.z);
      if (nextDistance < distance) {
        found = house;
        distance = nextDistance;
      }
    }
    return found;
  }

  /** Return the nearest non-building activity prop under a ground click. */
  activityAt(x: number, z: number): ActivityPlace | null {
    let found: ActivityPlace | null = null;
    let distance = Infinity;
    for (const place of this.activityPlaces) {
      const nextDistance = Math.hypot(x - place.x, z - place.z);
      if (nextDistance > 1.65 || nextDistance >= distance) continue;
      found = place;
      distance = nextDistance;
    }
    return found;
  }

  /** Return only a selected main-cast character under the ground click; NPCs intentionally do not participate. */
  characterAt(x: number, z: number, candidates: readonly Entity[]): Entity | null {
    let found: Entity | null = null;
    let distance = 1.15;
    for (const entity of candidates) {
      if (!this.world.isAlive(entity)) continue;
      const i = entityIndex(entity);
      const nextDistance = Math.hypot(this.c.Transform.x[i]! - x, this.c.Transform.z[i]! - z);
      if (nextDistance < distance) {
        found = entity;
        distance = nextDistance;
      }
    }
    return found;
  }

  /** Show a soft selection ring under the focused hero and keep it attached to the moving ECS entity. */
  setCharacterFocus(entity: Entity | null): void {
    this.characterFocus = entity && this.world.isAlive(entity) ? entity : null;
    if (!this.characterFocus) this.c.Renderable.flags[entityIndex(this.characterFocusEntity)] = 0;
  }

  private updateCharacterFocus(time: number): void {
    const ring = entityIndex(this.characterFocusEntity);
    if (!this.characterFocus || !this.world.isAlive(this.characterFocus)) {
      this.characterFocus = null;
      this.c.Renderable.flags[ring] = 0;
      return;
    }
    const target = entityIndex(this.characterFocus);
    const T = this.c.Transform;
    T.x[ring] = T.x[target]!;
    T.z[ring] = T.z[target]!;
    T.y[ring] = this.walkHeight(T.x[target]!, T.z[target]!) + 0.025;
    T.rotY[ring] = time * 0.35;
    T.scale[ring] = 0.92 + Math.sin(time * 3.5) * 0.05;
    this.c.Renderable.flags[ring] = 0b11;
  }

  /** Connects the HUD's woodcutting session to the persistent 3D actor rig. */
  setActivityState(state: ActivityVisualState | null): void {
    if (!state || state.kind !== 'woodcut') {
      this.woodcutKey = null;
      this.woodcutActive = false;
      return;
    }
    this.woodcutKey = state.key;
    this.woodcutActive = state.active;
    this.woodcutPulse = state.pulse;
  }

  private createWoodcutRigs(): void {
    const bodyMesh = this.meshIds.get('villager_j');
    const axeMesh = this.meshIds.get('woodcut-axe');
    const logMesh = this.meshIds.get('woodcut-log');
    if (bodyMesh === undefined || axeMesh === undefined || logMesh === undefined) return;

    for (const place of this.activityPlaces) {
      const [logOffsetX, logOffsetZ] = rotate(0, 0.78, place.rot);
      const logX = place.x + logOffsetX;
      const logZ = place.z + logOffsetZ;
      // Stand beside the target rather than directly behind the authored stack so the actor remains readable in the
      // woodcutting review camera.
      const [bodyOffsetX, bodyOffsetZ] = rotate(0.92, -0.55, place.rot);
      const bodyX = place.x + bodyOffsetX;
      const bodyZ = place.z + bodyOffsetZ;
      const bodyY = this.walkHeight(bodyX, bodyZ);
      const bodyRot = facing(bodyX, bodyZ, logX, logZ);
      const [axeOffsetX, axeOffsetZ] = rotate(0, 0.28, bodyRot);
      const axeX = bodyX + axeOffsetX;
      const axeZ = bodyZ + axeOffsetZ;
      const axeY = bodyY + 0.38;
      const key = `${place.island}:${place.id}:${place.x.toFixed(2)}:${place.z.toFixed(2)}`;
      const body = this.spawn(bodyMesh, bodyX, bodyY, bodyZ, bodyRot, 0.82, rigAmplitude(RIG.WALK, 0), place.x * 0.17 + place.z * 0.11, rigTint(0));
      const axe = this.spawn(axeMesh, axeX, axeY, axeZ, bodyRot, 0.76);
      const log = this.spawn(logMesh, logX, this.walkHeight(logX, logZ), logZ, place.rot, 0.92);
      this.woodcutRigs.push({
        key,
        body,
        axe,
        log,
        bodyX,
        bodyY,
        bodyZ,
        bodyRot,
        axeX,
        axeY,
        axeZ,
        axeRot: bodyRot,
        logX,
        logY: this.walkHeight(logX, logZ),
        logZ,
        seed: place.x * 0.37 + place.z * 0.19,
      });
    }
  }

  private updateWoodcutRigs(_dt: number, time: number, reducedMotion: boolean): void {
    const T = this.c.Transform;
    const S = this.c.Sway;
    for (const rig of this.woodcutRigs) {
      const bodyIndex = entityIndex(rig.body);
      const axeIndex = entityIndex(rig.axe);
      const active = this.woodcutActive && this.woodcutKey === rig.key;
      const phase = (active ? time * 7.1 : time * 0.32) + rig.seed + this.woodcutPulse * 0.28;
      const weight = active ? (reducedMotion ? 0.55 : 1) : 0;
      S.amplitude[bodyIndex] = rigAmplitude(active ? RIG.CHOP : RIG.WALK, weight);
      S.phase[bodyIndex] = phase;
      T.x[bodyIndex] = rig.bodyX;
      T.y[bodyIndex] = rig.bodyY;
      T.z[bodyIndex] = rig.bodyZ;
      T.rotY[bodyIndex] = rig.bodyRot;
      T.x[axeIndex] = rig.axeX;
      T.y[axeIndex] = rig.axeY + (active && !reducedMotion ? Math.max(0, Math.sin(phase)) * 0.045 : 0);
      T.z[axeIndex] = rig.axeZ;
      T.rotY[axeIndex] = rig.axeRot + (active ? Math.sin(phase) * (reducedMotion ? 0.28 : 0.72) : 0.06 * Math.sin(phase));
      T.y[entityIndex(rig.log)] = rig.logY + (active && !reducedMotion ? Math.max(0, Math.sin(phase * 0.5)) * 0.012 : 0);
    }
  }

  /** Switches the render layer and synchronizes persisted furniture into 3D ECS transforms. */
  setInteriorState(state: InteriorRenderState | null): void {
    this.interiorState = state;
    this.syncInterior();
  }

  private spawnInterior(mesh: number, x: number, y: number, z: number, rotY = 0, scale = 1): Entity {
    const e = this.world.create();
    addComponent(this.c.Transform, e, { x, y, z, rotY, scale });
    addComponent(this.c.Renderable, e, { mesh, flags: RENDERABLE_FLAG_INTERIOR, tint: 0xffffffff });
    return e;
  }

  private syncInterior(): void {
    const state = this.interiorState;
    const active = state !== null;
    const roomIndex = entityIndex(this.interiorRoomEntity);
    const selectionIndex = entityIndex(this.interiorSelectionEntity);
    this.c.Renderable.flags[roomIndex] = active ? RENDERABLE_FLAG_INTERIOR | 0b11 : RENDERABLE_FLAG_INTERIOR;
    this.c.Renderable.flags[selectionIndex] = RENDERABLE_FLAG_INTERIOR;
    for (const e of this.interiorFurnitureEntities) this.c.Renderable.flags[entityIndex(e)] = RENDERABLE_FLAG_INTERIOR;
    for (const e of this.interiorLightEntities) this.c.Light.intensity[entityIndex(e)] = 0;
    if (!state) return;

    const design = state.design;
    const selected = design.items.find((item) => item.id === state.selectedItemId) ?? null;
    const T = this.c.Transform;
    const R = this.c.Renderable;
    for (let index = 0; index < design.items.length && index < this.interiorFurnitureEntities.length; index += 1) {
      const item = design.items[index]!;
      const e = this.interiorFurnitureEntities[index]!;
      const entity = entityIndex(e);
      const mesh = this.interiorMeshIds.get(item.kind);
      if (mesh === undefined) continue;
      R.mesh[entity] = mesh;
      R.flags[entity] = RENDERABLE_FLAG_INTERIOR | 0b11;
      T.x[entity] = item.x - ROOM_SIZE.width / 2;
      T.y[entity] = 0;
      T.z[entity] = item.y - ROOM_SIZE.height / 2;
      T.rotY[entity] = item.rotation * Math.PI / 2;
      T.scale[entity] = 1;
    }
    if (selected) {
      const f = furnitureFootprint(selected);
      T.x[selectionIndex] = selected.x - ROOM_SIZE.width / 2;
      T.y[selectionIndex] = 0;
      T.z[selectionIndex] = selected.y - ROOM_SIZE.height / 2;
      T.rotY[selectionIndex] = selected.rotation * Math.PI / 2;
      T.scale[selectionIndex] = Math.max(f.width, f.height) / 1.24;
      R.flags[selectionIndex] = RENDERABLE_FLAG_INTERIOR | 0b11;
    }
    const lightLevels = [1.45, 0.72, 0.9];
    for (let i = 0; i < this.interiorLightEntities.length; i += 1) this.c.Light.intensity[entityIndex(this.interiorLightEntities[i]!)] = lightLevels[i] ?? 0.7;
  }

  /** Model bounds of a loaded asset (body sizes for traffic). */
  meshBounds(id: string): { min: number[]; max: number[] } | undefined {
    const b = this.meshes[id]?.bounds;
    return b ? { min: [...b.min], max: [...b.max] } : undefined;
  }

  meshId(id: string): number | undefined {
    return this.meshIds.get(id);
  }

  /** Register a procedural mesh (e.g. Santa's rein beads) and return its id. */
  addMesh(mesh: MeshData, label: string): number {
    return this.renderer.addMesh(mesh, label);
  }

  /** Ground for walkers and vehicles: carriageway, sidewalks, plazas, island snow, bridge decks. */
  walkHeight(x: number, z: number): number {
    const d = NET.distances(x, z);
    let road = false;
    let walk = false;
    for (let i = 0; i < d.length; i++) {
      const r = NET.roads[i]!;
      if (d[i]! <= r.half) road = true;
      else if (d[i]! <= r.half + r.spec.walk) walk = true;
    }
    if (road) return ROAD_Y;
    if (walk) return WALK_Y;
    if (Math.hypot(x, z) < PLAZA_R) return 0.11;
    for (const p of this.plazas) if (Math.abs(x - p.x) < p.half && Math.abs(z - p.z) < p.half) return 0.06;
    const isl = this.islandAt(x, z, -0.2);
    if (isl) return TERRAINS[isl.id].surfaceHeight(x - isl.cx, z - isl.cz);
    return -0.32;
  }

  /** On a bridge span between two islands (beyond both rims). */
  onSpan(x: number, z: number, margin = 0): boolean {
    for (const e of SPANS) {
      const px = x - e.ax;
      const pz = z - e.az;
      const along = px * e.dx + pz * e.dz;
      if (along >= -margin && along <= e.length + margin && Math.abs(-px * e.dz + pz * e.dx) <= 2.4 + margin) return true;
    }
    return false;
  }

  /** The two islands joined by the bridge span under (x, z), if any. */
  spanAt(x: number, z: number): [IslandKind, IslandKind] | null {
    for (const e of SPANS) {
      const px = x - e.ax;
      const pz = z - e.az;
      const along = px * e.dx + pz * e.dz;
      if (along >= -0.5 && along <= e.length + 0.5 && Math.abs(-px * e.dz + pz * e.dx) <= 2.4) return [e.a, e.b];
    }
    return null;
  }

  /** The skating pond on the lake island (world). */
  lakePond(): { cx: number; cz: number; rx: number; rz: number } | null {
    const p = TERRAINS.lake.layout.pond;
    const spec = islandById('lake');
    return p ? { cx: spec.cx + p.cx, cz: spec.cz + p.cz, rx: p.rx, rz: p.rz } : null;
  }

  /** Where people may stand: sidewalks, plazas, island land; never a carriageway or inside a building. */
  walkable(x: number, z: number): boolean {
    if (NET.onRoad(x, z) || NET.onJunctionAsphalt(x, z)) return false;
    if (!NET.paved(x, z) && !this.islandAt(x, z, 0.7)) return false;
    return this.clearStaticCollision(x, z, 0);
  }

  /** Player surface: keeps the same static props out of the hero's path, while allowing roads and bridge decks. */
  playerWalkable(x: number, z: number): boolean {
    if (!this.walkable(x, z) && !NET.onRoad(x, z) && !NET.onJunctionAsphalt(x, z) && !this.onSpan(x, z, 0.2)) return false;
    return this.clearStaticCollision(x, z, 0.28);
  }

  /** Props people and the player walk round: tree trunks, lamps, stalls, fences, bench backs, houses… */
  private clearStaticCollision(x: number, z: number, margin: number): boolean {
    const cell = this.colliderGrid.get(gridKey(Math.floor(x / COLLIDER_CELL), Math.floor(z / COLLIDER_CELL)));
    if (cell) {
      for (const k of cell) {
        if (k >= 0) {
          const c = this.colliders[k]!;
          const reach = c.r + margin;
          if ((x - c.x) * (x - c.x) + (z - c.z) * (z - c.z) < reach * reach) return false;
        } else if (inBox(this.footprints[-k - 1]!, x, z, margin)) return false;
      }
    }
    return true;
  }

  /** Index colliders and footprints into the grid used by walkable(). */
  private buildColliderGrid(): void {
    this.colliderGrid.clear();
    const add = (k: number, x0: number, z0: number, x1: number, z1: number): void => {
      for (let cx = Math.floor(x0 / COLLIDER_CELL); cx <= Math.floor(x1 / COLLIDER_CELL); cx++) {
        for (let cz = Math.floor(z0 / COLLIDER_CELL); cz <= Math.floor(z1 / COLLIDER_CELL); cz++) {
          const key = gridKey(cx, cz);
          let list = this.colliderGrid.get(key);
          if (!list) this.colliderGrid.set(key, (list = []));
          list.push(k);
        }
      }
    };
    this.colliders.forEach((c, k) => add(k, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r));
    this.footprints.forEach((f, k) => {
      const r = Math.max(Math.abs(f.minX), Math.abs(f.maxX), Math.abs(f.minZ), Math.abs(f.maxZ)) * 1.42;
      add(-k - 1, f.x - r, f.z - r, f.x + r, f.z + r);
    });
  }

  /** A round obstacle for walkers. */
  private collider(x: number, z: number, r: number): void {
    this.colliders.push({ x, z, r });
  }

  /** Which island (if any) contains the point (inset shrinks the rim). */
  islandAt(x: number, z: number, inset = 0): IslandSpec | null {
    for (const spec of ISLANDS) {
      const lx = x - spec.cx;
      const lz = z - spec.cz;
      const r = Math.hypot(lx, lz);
      if (r > spec.radius * 1.12) continue;
      if (r < TERRAINS[spec.id].edgeRadius(Math.atan2(lz, lx)) - inset) return spec;
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------ main island
  /** Big round town square (r 14): the tree, a ring of market stalls, two braziers, benches, lamps, gifts. */
  private layoutPlaza(): void {
    this.spawn(this.renderer.addMesh(buildRoundPlaza(PLAZA_R, 77), 'plaza'), 0, 0, 0);
    // the town-square tree, twice its old size and dressed in multicolour lights (owner request)
    this.placeWithSockets('herotree_b', 0, 0, 0.2, PLAZA_TREE_SCALE, { lightRadius: 5.5, lightIntensity: 1.9 }, 6.4);
    const rnd = mulberry32(1225);
    const ids = ['gift_a', 'gift_b', 'gift_c'];
    // a heap of presents all round the tree (owner: many more), some stacked two high
    const giftR = 2.08 * PLAZA_TREE_SCALE + 0.35;
    const heap: [number, number, number][] = [];
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + rnd() * 0.12;
      if (Math.abs((((a * 180) / Math.PI - LAYOUT.choir + 540) % 360) - 180) < 26) continue; // the stage stands here
      const r = giftR + (i % 3) * 0.55 + rnd() * 0.3;
      const s = 0.85 + rnd() * 0.75;
      const id = ids[Math.floor(rnd() * 3)]!;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const rot = rnd() * 6.28;
      // boxes sit side by side, never one inside another
      if (heap.some(([hx, hz, hs]) => Math.hypot(hx - x, hz - z) < 0.36 * (hs + s))) continue;
      heap.push([x, z, s]);
      this.place(id, x, z, rot, s);
      if (s > 1.25 && rnd() < 0.55) {
        const top = ids[Math.floor(rnd() * 3)]!;
        const h = (this.meshes[id]?.bounds.max[1] ?? 0.4) * s;
        const m = this.meshIds.get(top);
        if (m !== undefined) this.spawn(m, x, this.walkHeight(x, z) + h, z, rot + 0.5 + rnd(), s * (0.5 + rnd() * 0.15));
      }
    }
    // carol stage at the foot of the tree, facing out to the road; singers in front of the shell
    {
      const [x, z] = polar(LAYOUT.choir, 6.9);
      const [fx0, fz0] = polar(LAYOUT.choirFace, 10);
      const rot = facing(x, z, x + fx0, z + fz0);
      this.placeWithSockets('choirstand_a', x, z, rot, 1, { lightRadius: 2.6, lightIntensity: 1.3 }, 0);
      // the shell behind the singers blocks; the music stands in front are thin posts
      this.footprints.push({ x, z, rot, minX: -2.0, maxX: 2.0, minZ: -1.1, maxZ: 0.05 });
      for (const sx of [-0.93, -0.31, 0.31, 0.93]) {
        const [mx, mz] = rotate(sx, 1.25, rot);
        this.collider(x + mx, z + mz, 0.12);
      }
      const [sx, sz] = rotate(0, 0.72, rot);
      this.spots.carol = [x + sx, z + sz];
      const [fx, fz] = rotate(0, 10, rot);
      this.spots.carolFace = [x + fx, z + fz];
      // a crowd watching and listening: kids in front, grown-ups behind, loosely staggered rows
      const crowd = mulberry32(2412);
      const rows: [number, number, boolean][] = [[2.45, 6, true], [3.25, 7, false], [4.05, 7, false]];
      let seed = 0;
      for (const [rz, n, kids] of rows) {
        const span = (n - 1) * 0.78;
        for (let k = 0; k < n; k++) {
          const lx = -span / 2 + k * 0.78 + (crowd() - 0.5) * 0.25 + (rz > 3 && rz < 4 ? 0.39 : 0);
          const lz = rz + (crowd() - 0.5) * 0.22;
          const [ox, oz] = rotate(lx, lz, rot);
          const px = x + ox;
          const pz = z + oz;
          if (this.lamps.some(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 0.7) || Math.hypot(px, pz) > PLAZA_R - 0.9) continue;
          const [tx, tz] = rotate(0, 0.9, rot);
          const look = facing(px, pz, x + tx, z + tz) + (crowd() - 0.5) * 0.25;
          this.audience.push({ x: px, z: pz, rotY: look, child: kids || crowd() < 0.12, seed: seed++ });
          this.collider(px, pz, 0.24);
        }
      }
      this.keepouts.push({ x: x + rotate(0, 3.6, rot)[0], z: z + rotate(0, 3.6, rot)[1], r: 3.4 });
    }
    LAYOUT.stalls.forEach((deg, i) => {
      const [x, z] = polar(deg, 10.4);
      const rot = facing(x, z, x + 10, z + 10);
      // one cocoa stall; the others sell ornaments and knitwear (owner: fewer food stalls)
      this.placeWithSockets(['stall_a', 'stall_b', 'stall_c'][i] ?? 'stall_a', x, z, rot, 1, { lightRadius: 2.5, lightIntensity: 1.4 }, 1.3);
      if (i === 0) {
        const [qx, qz] = rotate(0, 1.15, rot);
        const [vx, vz] = rotate(0, -0.55, rot);
        this.spots.stallQueue0 = [x + qx, z + qz];
        this.spots.stallVendor = [x + vx, z + vz];
        this.spots.stallFace = [x, z];
      }
    });
    // benches looking at the tree, at uneven spacing; lamps only where the benches and paths need them
    for (const deg of [4, 160, 251, 284, 330]) {
      const [x, z] = polar(deg, 6.9);
      this.bench(x, z, facing(x, z, 0, 0));
    }
    for (const deg of [58, 236]) {
      const [x, z] = polar(deg, 12.4);
      this.bench(x, z, facing(x, z, 0, 0));
    }
    for (const deg of [74, 132, 215, 286, 8]) {
      const [x, z] = polar(deg, 13.1);
      this.lamp(x, z);
    }
  }

  /** The church at the head of the square and a full arc of civic buildings round the back half, facing the tree. */
  private layoutTownCircle(): void {
    // uneven spacing, setbacks and a slight turn per building: a street that grew, not a stamped ring
    // (a cottage at 149°: the wide Tudor house slid off the West avenue's sidewalk into the bakery)
    const inner: [string, number, number, number, number][] = [
      ['cottage_golden', 149, 1, 0.6, 0.05], ['bakery_a', 162, 1, 0, -0.04], ['postoffice_a', 177, 1, 1.4, 0.03], ['toyshop_a', 190, 0.95, 0.3, 0.07],
      ['cottage_golden', 203, 1.1, 1.6, -0.06], ['church_b', LAYOUT.church.deg, CHURCH_SCALE, 0, 0], ['bluecottage_a', 247, 1, 0.2, 0.05],
      ['cottage_b', 260, 1.05, 1.7, -0.08], ['bakery_a', 274, 1, 0.4, 0.02], ['tudor_a', 290, 1, 2.6, -0.05],
    ];
    const frontLine = RING_R + ROAD_HALF_WALK + 1.4;
    for (const [id, deg, s, setback, turn] of inner) {
      const mesh = this.meshes[id];
      if (!mesh) continue;
      const front = mesh.bounds.max[2] * s * (id.startsWith('church') ? 1 : HOUSE_SCALE);
      const [cx, cz] = polar(deg, frontLine + setback + front);
      const rot = facing(cx, cz, 0, 0) + turn;
      if (!this.house(id, cx, cz, rot, s)) continue;
      if (/bakery|toyshop|postoffice/.test(id)) {
        const local = id === 'bakery_a' ? -0.55 : id === 'toyshop_a' ? -0.45 : 1.45;
        const [ox, oz] = rotate(local, front + 0.55, rot);
        const [fx, fz] = rotate(local, front - 0.5, rot);
        this.shops.push({ id: `${id}-${deg}`, x: cx + ox, z: cz + oz, face: [cx + fx, cz + fz] });
      }
      if (id.startsWith('church')) {
        const [ox, oz] = rotate(0, front + 0.6, rot);
        this.spots.churchDoor = [cx + ox, cz + oz];
      }
    }
  }

  /** Park on the camera side: a skating pond, benches round it, kids' snowball field with forts, snowmen, bus stop. */
  private layoutPark(): void {
    const p = LAYOUT.pond;
    this.keepouts.push({ x: p.cx, z: p.cz, r: Math.max(p.rx, p.rz) * 1.08 });
    this.spots.pond = [p.cx, p.cz];
    for (const deg of [20, 70, 120, 160, 200, 250, 300, 340]) {
      const a = (deg * Math.PI) / 180;
      const x = p.cx + Math.cos(a) * p.rx * 1.3;
      const z = p.cz + Math.sin(a) * p.rz * 1.4;
      if (!this.blocked(x, z, 0.2)) this.bench(x, z, facing(x, z, p.cx, p.cz));
    }
    for (const deg of [45, 135, 225, 315]) {
      const a = (deg * Math.PI) / 180;
      const x = p.cx + Math.cos(a) * p.rx * 1.5;
      const z = p.cz + Math.sin(a) * p.rz * 1.65;
      if (!this.blocked(x, z, 0.1)) this.lamp(x, z);
    }
    // a warming fire for the skaters at the pond side (the square's braziers made way for the carol stage)
    for (const deg of [228, 205, 250, 180, 275]) {
      const a = (deg * Math.PI) / 180;
      const fx = p.cx + Math.cos(a) * p.rx * 1.62;
      const fz = p.cz + Math.sin(a) * p.rz * 1.78;
      if (this.blocked(fx, fz, 0.5)) continue;
      this.placeWithSockets('brazier_a', fx, fz, 0, 1, { lightRadius: 3.0, lightIntensity: 1.9, hex: FIRE_HEX, flicker: 0.22 }, 1.0);
      this.spots.fire = [fx, fz];
      break;
    }
    const [ax, az] = LAYOUT.snowball.a;
    const [bx, bz] = LAYOUT.snowball.b;
    this.spots.snowballA = [ax, az];
    this.spots.snowballB = [bx, bz];
    this.fort(ax + (bx - ax) * 0.22, az + (bz - az) * 0.22, facing(ax, az, bx, bz));
    this.fort(bx + (ax - bx) * 0.22, bz + (az - bz) * 0.22, facing(bx, bz, ax, az));
    this.keepouts.push({ x: (ax + bx) / 2, z: (az + bz) / 2, r: 3.2 });
    for (const [deg, r, s] of [[40, 37, 0.9], [92, 38, 0.8], [8, 35, 0.75]] as [number, number, number][]) {
      const [x, z] = polar(deg, r);
      this.place('snowman_a', x, z, facing(x, z, x + 10, z + 10), s);
      this.keepouts.push({ x, z, r: 1.0 });
    }
    const [slx, slz] = polar(44, 35.5);
    this.place('sled_a', slx, slz, 0.7);
    const [bsx, bsz] = polar(LAYOUT.busStop, RING_R + ROAD_HALF_WALK + 0.75);
    this.place('busstop_a', bsx, bsz, facing(bsx, bsz, 0, 0)); // shelter and bench face the road
    this.keepouts.push({ x: bsx, z: bsz, r: 1.3 });
    this.spots.busStop = polar(LAYOUT.busStop, RING_R + 0.95);
    // A visible place to leave a bicycle beside the playground and park paths. Try a few authored clearings so the
    // rack never lands in the pond, on a road or on a prop after the old-island road plan changes.
    const bikeRack = this.meshIds.get('bike-parking');
    if (bikeRack !== undefined) {
      for (const [x, z] of [polar(65, 33), polar(145, 32), polar(20, 35)] as [number, number][]) {
        if (this.blocked(x, z, 1.4) || !this.islandAt(x, z, 1.4) || NET.paved(x, z, 1.0)) continue;
        const rot = facing(x, z, p.cx, p.cz);
        this.spawn(bikeRack, x, this.walkHeight(x, z), z, rot, 1, 0, 0, 0xffffffff, true);
        this.footprints.push({ x, z, rot, minX: -1.55, maxX: 1.65, minZ: -0.3, maxZ: 0.3 });
        this.keepouts.push({ x, z, r: 1.8 });
        this.spots.bikeParking = [x, z];
        break;
      }
    }
    // park trees in loose groups
    this.plantClusters([
      { x: polar(25, 22)[0], z: polar(25, 22)[1], r: 2.5, n: 4, kinds: ['roundtree_a', 'roundtree_b', 'birch_a'], s: [0.8, 1.0] },
      { x: polar(40, 30)[0], z: polar(40, 30)[1], r: 2.2, n: 3, kinds: ['roundtree_b', 'poplar_a'], s: [0.8, 1.0] },
      { x: polar(102, 38)[0], z: polar(102, 38)[1], r: 2.5, n: 4, kinds: ['birch_a', 'roundtree_a'], s: [0.8, 1.0] },
      { x: polar(352, 34)[0], z: polar(352, 34)[1], r: 3, n: 5, kinds: ['roundtree_a', 'holly_a', 'shrub_b'], s: [0.75, 1.0] },
    ], 4242);
  }

  /** A snowman yard (owner: kids and grown-ups building snowmen): a finished snowman, a sled, a bench, three build spots. */
  private snowmanYard(cx: number, cz: number): void {
    const spots: [number, number][] = [[0, 0], [2.6, 0.9], [-2.3, 1.4], [0.6, -2.5]];
    let k = 0;
    for (const [dx, dz] of spots) {
      const x = cx + dx;
      const z = cz + dz;
      if (this.blocked(x, z, 0.8)) continue;
      if (k === 0) {
        this.place('snowman_b', x, z, facing(x, z, x + 10, z + 10), 1);
        this.keepouts.push({ x, z, r: 1.1 });
      } else {
        const m = this.meshIds.get('snowman_d');
        if (m === undefined) break;
        const e = this.spawn(m, x, this.walkHeight(x, z), z, facing(x, z, x + 10, z + 10) + (k - 2) * 0.4, 1);
        this.c.Renderable.flags[entityIndex(e)] = 0;
        this.snowmanSites.push({ x, z, island: this.isl.id, entity: e, full: k % 2 === 0 ? 'snowman_c' : 'snowman_b' });
        this.collider(x, z, 0.4);
        this.keepouts.push({ x, z, r: 1.6 });
      }
      k++;
    }
    const [bx, bz] = [cx - 1.2, cz - 3.4];
    if (!this.blocked(bx, bz, 0.3)) this.bench(bx, bz, facing(bx, bz, cx, cz), true);
    if (!this.blocked(cx + 3.4, cz - 1.8, 0.3)) this.place('sled_a', cx + 3.4, cz - 1.8, 1.1);
  }

  /**
   * Vignettes so the big island never looks empty (owner): a turning carousel with benches, a cocoa terrace by the
   * stalls, a reindeer pen, and arches of lights over the park path.
   */
  private vignettes(): void {
    // carousel on open ground, turning slowly
    for (const [deg, r] of [[346, 31], [352, 34], [336, 33], [20, 36]] as [number, number][]) {
      const [x, z] = polar(deg, r);
      if (this.blocked(x, z, 3.0) || this.footprints.some((f) => inBox(f, x, z, 3.2))) continue;
      const e = this.placeWithSockets('carousel_a', x, z, 0, 1, { lightRadius: 4.2, lightIntensity: 1.8 }, 3.4);
      if (!e) break;
      this.collider(x, z, 2.85);
      const i = entityIndex(e);
      // six horses ride up and down their poles as it turns (owner: people can ride it)
      const horseMesh = this.meshIds.get('carouselhorse_a');
      const gy = this.walkHeight(x, z);
      const horses: Entity[] = [];
      const tints = [0xffffffff, 0xff5a7398, 0xffc6bcb8, 0xffbfe3ff, 0xff4c5a72, 0xff8cd8ff];
      if (horseMesh !== undefined) for (let k = 0; k < 6; k++) horses.push(this.spawn(horseMesh, x, gy + 1, z, 0, 1, 0, 0, tints[k]!));
      const local = Array.from({ length: 6 }, (_, k) => {
        const a = (2 * Math.PI * k) / 6 + 0.26;
        return [Math.cos(a) * 1.55, -Math.sin(a) * 1.55] as [number, number];
      });
      const state = { angle: 0 };
      const seat = (k: number, out: Float32Array): void => {
        const [lx, lz] = local[k]!;
        const c = Math.cos(state.angle);
        const s = Math.sin(state.angle);
        out[0] = x + c * lx + s * lz;
        out[2] = z - s * lx + c * lz;
        out[1] = gy + 1.0 + 0.16 * Math.sin(state.angle * 3 + k * 2.1) + 0.18;
        out[3] = Math.atan2(-s * lx + c * lz, -c * lx - s * lz);
      };
      const tmp = new Float32Array(4);
      this.tickers.push((dt) => {
        state.angle = (state.angle + dt * 0.42) % (Math.PI * 2);
        this.c.Transform.rotY[i] = state.angle;
        horses.forEach((h, k) => {
          seat(k, tmp);
          const hi = entityIndex(h);
          this.c.Transform.x[hi] = tmp[0]!;
          this.c.Transform.y[hi] = tmp[1]! - 0.18;
          this.c.Transform.z[hi] = tmp[2]!;
          this.c.Transform.rotY[hi] = tmp[3]!;
        });
      });
      if (horses.length) this.carouselSpot = { x, z, count: horses.length, seat };
      // cotton-candy cart beside it, a little shop the kids queue at
      for (const da of [1.9, -1.9, 2.6]) {
        const ca = (deg * Math.PI) / 180 + da;
        const cx2 = x + Math.cos(ca) * 4.9;
        const cz2 = z + Math.sin(ca) * 4.9;
        if (this.blocked(cx2, cz2, 1.0)) continue;
        const rot = facing(cx2, cz2, x, z);
        this.placeWithSockets('candycart_a', cx2, cz2, rot, 1, { lightRadius: 2.2, lightIntensity: 1.2 }, 1.6);
        this.footprint('candycart_a', cx2, cz2, rot, 1, 0.05);
        const [ox, oz] = rotate(0, 1.0, rot);
        this.shops.push({ id: 'candy', x: cx2 + ox, z: cz2 + oz, face: [cx2, cz2] });
        break;
      }
      for (const a of [0.6, 2.4]) {
        const bx = x + Math.cos(deg * (Math.PI / 180) + a) * 4.1;
        const bz = z + Math.sin(deg * (Math.PI / 180) + a) * 4.1;
        if (!this.blocked(bx, bz, 0.2)) this.bench(bx, bz, facing(bx, bz, x, z), true);
      }
      this.lamp(x + 3.6, z - 2.2);
      break;
    }
    // cocoa terrace beside the stalls: tables for two people sit at
    for (const deg of [306, 323, 340]) {
      const [x, z] = polar(deg, 12.7);
      const rot = (deg * Math.PI) / 180;
      const m = this.meshIds.get('cafetable_a');
      if (m === undefined) break;
      this.spawn(m, x, this.walkHeight(x, z), z, rot);
      this.collider(x, z, 0.45);
      for (const sx of [-0.62, 0.62]) {
        const [ox, oz] = rotate(sx, 0, rot);
        this.seats.push({ x: x + ox, z: z + oz, rotY: rot + (sx > 0 ? -Math.PI / 2 : Math.PI / 2), seatY: this.walkHeight(x, z) + 0.45 });
      }
      const [lx, ly, lz] = [x, this.walkHeight(x, z) + 0.84, z];
      this.light(lx, ly, lz, 1.4, 0.8, 0.12);
    }
    // reindeer pen with hay
    for (const [deg, r] of [[196, 36], [188, 34], [204, 37.5]] as [number, number][]) {
      const [cx, cz] = polar(deg, r);
      if (this.blocked(cx, cz, 3.2)) continue;
      const fence: [number, number, number][] = [
        [-1, -2, 0], [1, -2, 0], [-1, 2, 0], [1, 2, 0], [-2, -1, Math.PI / 2], [-2, 1, Math.PI / 2], [2, -1, Math.PI / 2], [2, 1, Math.PI / 2],
      ];
      for (const [fx, fz, fr] of fence) this.place('picket_a', cx + fx, cz + fz, fr);
      this.keepouts.push({ x: cx, z: cz, r: 3.0 });
      const deer: [number, number, number][] = [[-0.8, -0.5, 0.6], [0.8, 0.8, -2.2], [0.4, -1.0, 2.6]];
      const herd = deer.map(([dx, dz, dr], i) => this.place('reindeer_a', cx + dx, cz + dz, dr, 0.95, rigAmplitude(RIG.WALK, 0), i * 1.7)).filter((e): e is Entity => !!e);
      this.wanderPen(herd, cx, cz, 1.35, 41);
      this.place('haybale_a', cx - 0.6, cz + 1.1, 0.4, 0.8);
      this.spots.reindeerPen = [cx + 2.9, cz + 0.4];
      break;
    }
    // arches of lights over the park path round the pond
    const path = TERRAINS.main.layout.paths?.[0];
    if (path) {
      for (const k of [2, 3, 4, 5]) {
        const a = path[k]!;
        const b = path[k + 1]!;
        const x = (a[0] + b[0]) / 2;
        const z = (a[1] + b[1]) / 2;
        if (this.blocked(x, z, 0.4) && NET.paved(x, z, 0.6)) continue;
        this.placeWithSockets('lightpoles_a', x, z, Math.atan2(b[0] - a[0], b[1] - a[1]), 0.85, { lightRadius: 2.0, lightIntensity: 0.7 }, 0);
      }
    }
  }

  /** Reindeer in a pen stroll to a spot, stop and look about, stroll on (owner: they shouldn't just stand). */
  private wanderPen(herd: Entity[], cx: number, cz: number, half: number, seed: number): void {
    const rnd = mulberry32(seed);
    const st = herd.map(() => ({ tx: cx, tz: cz, wait: rnd() * 4, phase: rnd() * 6 }));
    this.tickers.push((dt, _t, reducedMotion) => {
      const T = this.c.Transform;
      herd.forEach((e, k) => {
        const i = entityIndex(e);
        const s = st[k]!;
        const x = T.x[i]!;
        const z = T.z[i]!;
        let stride = 0;
        if (s.wait > 0) {
          s.wait -= dt;
          if (s.wait <= 0) {
            // a new spot inside the pen, clear of the others
            for (let tries = 0; tries < 6; tries++) {
              s.tx = cx + (rnd() * 2 - 1) * half;
              s.tz = cz + (rnd() * 2 - 1) * half;
              if (herd.every((o, j) => j === k || Math.hypot(T.x[entityIndex(o)]! - s.tx, T.z[entityIndex(o)]! - s.tz) > 0.9)) break;
            }
          }
        } else {
          const dx = s.tx - x;
          const dz = s.tz - z;
          const d = Math.hypot(dx, dz);
          if (d < 0.08) s.wait = 3 + rnd() * 7;
          else {
            const want = Math.atan2(dx, dz);
            let dr = want - T.rotY[i]!;
            dr -= Math.round(dr / (Math.PI * 2)) * Math.PI * 2;
            T.rotY[i] = T.rotY[i]! + Math.sign(dr) * Math.min(Math.abs(dr), 1.8 * dt);
            const v = Math.abs(dr) < 0.6 ? (reducedMotion ? 0.2 : 0.32) : 0.05;
            const step = Math.min(d, v * dt);
            T.x[i] = x + Math.sin(T.rotY[i]!) * step;
            T.z[i] = z + Math.cos(T.rotY[i]!) * step;
            stride = 0.55 * Math.min(1, v / 0.4);
            s.phase += (step / (0.42 * T.scale[i]!)) * Math.PI;
          }
        }
        T.y[i] = this.walkHeight(T.x[i]!, T.z[i]!);
        this.c.Sway.amplitude[i] = rigAmplitude(RIG.WALK, stride);
        this.c.Sway.phase[i] = s.phase;
      });
    });
  }

  /**
   * Picnic lawn (owner): a cleared patch of grass with blankets, a campfire ringed by log benches where a group sits
   * and sings, string lights and lamps round it, stepping stones from the boulevard and trees framing it.
   */
  private picnicPark(cx: number, cz: number): void {
    const gy = this.walkHeight(cx, cz);
    this.spawn(this.renderer.addMesh(buildLawn(5.4, 4242), 'picnic-lawn'), cx, gy + 0.012, cz);
    this.placeWithSockets('campfire_a', cx, cz, 0, 1, { lightRadius: 4.8, lightIntensity: 2.4, hex: FIRE_HEX, flicker: 0.26 }, 1.2);
    this.collider(cx, cz, 0.75);
    this.spots.campfire = [cx, cz];
    for (const deg of [25, 115, 205, 295]) {
      const [bx, bz] = polar(deg, 1.95, cx, cz);
      const rot = facing(bx, bz, cx, cz);
      const m = this.meshIds.get('logbench_a');
      if (m === undefined) break;
      this.spawn(m, bx, this.walkHeight(bx, bz), bz, rot);
      this.footprints.push({ x: bx, z: bz, rot, minX: -0.66, maxX: 0.66, minZ: -0.2, maxZ: 0.2 });
      for (const sx of [-0.36, 0.36]) {
        const [ox, oz] = rotate(sx, 0.02, rot);
        this.campfireSeats.push({ x: bx + ox, z: bz + oz, rotY: rot, seatY: this.walkHeight(bx, bz) + 0.42 });
      }
    }
    for (const deg of [70, 250]) {
      const [sx, sz] = polar(deg, 2.55, cx, cz);
      this.campfireStands.push({ x: sx, z: sz, rotY: facing(sx, sz, cx, cz) });
    }
    // blankets with baskets on the grass
    const blanket = this.renderer.addMesh(buildBlanket(), 'picnic-blanket');
    for (const [deg, r, turn] of [[160, 3.7, 0.4], [340, 3.8, -0.3]] as [number, number, number][]) {
      const [x, z] = polar(deg, r, cx, cz);
      this.spawn(blanket, x, this.walkHeight(x, z) + 0.02, z, (deg * Math.PI) / 180 + turn);
      this.keepouts.push({ x, z, r: 0.9 });
    }
    // string lights on poles round the lawn, two lamps at the path
    for (const deg of [0, 130, 230]) {
      const [x, z] = polar(deg, 4.6, cx, cz);
      this.placeWithSockets('lightpoles_a', x, z, (deg * Math.PI) / 180, 0.85, { lightRadius: 2.0, lightIntensity: 0.7 }, 0);
    }
    this.lamp(...polar(300, 5.3, cx, cz));
    this.lamp(...polar(60, 5.4, cx, cz));
    this.keepouts.push({ x: cx, z: cz, r: 5.4 });
    // a frame of firs and birches, two little lit firs
    this.plantClusters([
      { x: polar(110, 7.2, cx, cz)[0], z: polar(110, 7.2, cx, cz)[1], r: 2.0, n: 5, kinds: ['fir_a', 'fir_b', 'spruce_a', 'birch_a'], s: [0.75, 1.1] },
      { x: polar(200, 7.0, cx, cz)[0], z: polar(200, 7.0, cx, cz)[1], r: 1.8, n: 4, kinds: ['birch_a', 'roundtree_b', 'fir_b'], s: [0.7, 1.0] },
      { x: polar(330, 7.4, cx, cz)[0], z: polar(330, 7.4, cx, cz)[1], r: 1.6, n: 3, kinds: ['pine_b', 'holly_a', 'shrub_b'], s: [0.7, 1.0] },
    ], 5454);
    for (const deg of [165, 15]) {
      const [x, z] = polar(deg, 6.0, cx, cz);
      if (!this.blocked(x, z, 0.3)) this.placeWithSockets('herotree_a', x, z, 0.3, 0.32, { lightRadius: 1.6, lightIntensity: 0.7 }, 0.8);
    }
  }

  /** Winter fields and orchards beyond the boulevard on the camera side; the playground, duel field and angels. */
  private layoutFields(): void {
    // fields turned a little off the radial so the rows don't line up like spokes
    const twist = [7, -11, 4, 15, -6];
    MAIN_FIELDS.forEach(([deg, r, w, d], i) => this.field(polar(deg, r), w, d, deg + twist[i % twist.length]!, 11 + i));
    this.orchard(polar(103, 52), 3, 4, 117);
    this.orchard(polar(349, 56), 2, 5, 338);
    this.orchard(polar(48, 63), 2, 3, 61);
    for (const [deg, r] of LAYOUT.swings) {
      const [x, z] = polar(deg, r);
      this.swingFrame(x, z, Math.atan2(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)));
    }
    {
      const [x, z] = polar(...LAYOUT.slide);
      const rot = facing(x, z, x + 10, z + 10);
      const m = this.meshIds.get('slide_a');
      if (m !== undefined) {
        const gy = this.walkHeight(x, z);
        this.spawn(m, x, gy, z, rot);
        // platform/ladder posts and the chute block walkers; the ladder foot and chute end stay free
        this.footprints.push({ x, z, rot, minX: -0.42, maxX: 0.42, minZ: -0.6, maxZ: 0.1 });
        this.footprints.push({ x, z, rot, minX: -0.3, maxX: 0.3, minZ: 0.1, maxZ: 1.6 });
        this.keepouts.push({ x, z, r: 2.3 });
        this.slides.push({ x, z, rotY: rot, groundY: gy, island: 'main' });
      }
      for (const [id, deg, r, turn] of [['seesaw_a', 128, 27.6, 0.6], ['springrider_a', 113, 28.9, 0.3], ['springrider_b', 117, 29.6, -0.4]] as [string, number, number, number][]) {
        const [px, pz] = polar(deg, r);
        if (this.blocked(px, pz, 0.6)) continue;
        this.place(id, px, pz, facing(px, pz, px + 10, pz + 10) + turn);
        this.footprint(id, px, pz, facing(px, pz, px + 10, pz + 10) + turn, 1, 0.05);
        this.keepouts.push({ x: px, z: pz, r: id === 'seesaw_a' ? 1.5 : 0.7 });
      }
    }
    this.spots.duelA = LAYOUT.duel.a;
    this.spots.duelB = LAYOUT.duel.b;
    this.keepouts.push({ x: (LAYOUT.duel.a[0] + LAYOUT.duel.b[0]) / 2, z: (LAYOUT.duel.a[1] + LAYOUT.duel.b[1]) / 2, r: 3.6 });
    for (const [deg, r] of LAYOUT.angels) this.angelSpot(...polar(deg, r), Math.PI / 4);
    this.snowmanYard(...polar(157, 34.5));
    this.snowmanYard(...polar(292, 33.5));
    this.vignettes();
    this.picnicPark(...polar(47, 54));
    // sidewalks the shoveller keeps clear: in front of the bakery and the post office
    for (const [a0, a1] of [[160, 176], [264, 296]] as [number, number][]) {
      const pts: [number, number][] = [];
      for (let d = a0; d <= a1; d += 3) pts.push(polar(d, RING_R + ROAD_HALF_WALK - 0.45));
      this.shovelPaths.push({ island: 'main', pts });
    }
  }

  /** A-frame with two seats; seats are separate entities swung by the villager system (RIG.SWING). */
  private swingFrame(x: number, z: number, rot: number): void {
    const frame = this.meshIds.get('swingframe_a');
    const seatMesh = this.meshIds.get('swingseat_a');
    if (frame === undefined || seatMesh === undefined) return;
    const gy = this.walkHeight(x, z);
    this.spawn(frame, x, gy, z, rot);
    // only the A-legs block walkers; the seats are approached from the front
    this.footprints.push({ x, z, rot, minX: -1.45, maxX: -0.98, minZ: -0.75, maxZ: 0.75 });
    this.footprints.push({ x, z, rot, minX: 0.98, maxX: 1.45, minZ: -0.75, maxZ: 0.75 });
    this.keepouts.push({ x, z, r: 1.7 });
    const first = this.swings.length;
    for (const sx of [-SWING_SEAT_X, SWING_SEAT_X]) {
      const [ox, oz] = rotate(sx, 0, rot);
      const seat = this.spawn(seatMesh, x + ox, gy, z + oz, rot, 1, rigAmplitude(RIG.SWING, SWING_BAR), 0, rigTint(0));
      this.swings.push({ x: x + ox, z: z + oz, rotY: rot, groundY: gy, pivotY: gy + SWING_BAR, seat, pair: -1, island: this.isl.id });
    }
    this.swings[first]!.pair = first + 1;
    this.swings[first + 1]!.pair = first;
  }

  /** Open snow where people lie down; a soft imprint stays in the snow. */
  private angelSpot(x: number, z: number, rot: number): void {
    const mesh = this.angelMesh ?? (this.angelMesh = this.renderer.addMesh(buildSnowAngel(), 'snow-angel'));
    const [ox, oz] = rotate(0, -0.36, rot);
    this.spawn(mesh, x + ox, this.walkHeight(x + ox, z + oz) + 0.012, z + oz, rot);
    this.angels.push({ x, z, rotY: rot, island: this.isl.id });
    this.keepouts.push({ x: x + ox, z: z + oz, r: 1.0 });
  }


  // ------------------------------------------------------------------------------------------ satellites
  /** Local polar (degrees, radius) on the island being laid out -> world. */
  private L(deg: number, r: number): [number, number] {
    return islandPolar(this.isl.id, deg, r);
  }

  private layoutMarket(): void {
    const S = this.islandSpots.market!;
    const [px, pz] = this.L(55, 4.2);
    this.plaza(px, pz, 3.4, 3101);
    S.hub = [px, pz];
    S.tree = [px, pz];
    this.treeWithGifts(px, pz, 0.9, 0.6, { lightRadius: 2.6, lightIntensity: 1.1 }, 1.4, 1.2, 4, 31);
    const stalls: [number, number][] = [[-4.0, -3.5], [4.0, -3.0], [-4.0, 3.8]];
    stalls.forEach(([dx, dz], i) => {
      const x = px + dx;
      const z = pz + dz;
      const rot = facing(x, z, px + 8, pz + 8);
      this.placeWithSockets(['stall_a', 'stall_d', 'stall_b'][i] ?? 'stall_a', x, z, rot, 1, { lightRadius: 2.4, lightIntensity: 1.4 }, 1.2);
      const [qx, qz] = rotate(0, 1.15, rot);
      const [vx, vz] = rotate(0, -0.55, rot);
      S[`stallQueue${i}`] = [x + qx, z + qz];
      S[`stallVendor${i}`] = [x + vx, z + vz];
    });
    S.fire = [px + 2.4, pz + 2.4];
    this.placeWithSockets('brazier_a', px + 2.4, pz + 2.4, 0, 1, { lightRadius: 3.0, lightIntensity: 1.8, hex: FIRE_HEX, flicker: 0.22 }, 1.0);
    this.pBench(px - 0.2, pz + 2.9, px, pz);
    this.pBench(px + 2.9, pz - 0.1, px, pz);
    for (const [dx, dz] of [[-3.9, -3.9], [3.9, -3.9], [-3.9, 3.9], [3.9, 3.9]] as [number, number][]) this.lamp(px + dx, pz + dz);
    this.placeWithSockets('lightpoles_a', px, pz - 3.75, 0, 1, { lightRadius: 2.2, lightIntensity: 0.8 }, 0);
    const a = this.L(115, 7.2);
    const b = this.L(140, 9.6);
    S.snowballA = a;
    S.snowballB = b;
    this.fort(a[0] + (b[0] - a[0]) * 0.22, a[1] + (b[1] - a[1]) * 0.22, facing(a[0], a[1], b[0], b[1]));
    this.fort(b[0] + (a[0] - b[0]) * 0.22, b[1] + (a[1] - b[1]) * 0.22, facing(b[0], b[1], a[0], a[1]));
    this.keepouts.push({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, r: 2.6 });
    const [smx, smz] = this.L(20, 10);
    this.place('snowman_a', smx, smz, facing(smx, smz, smx + 9, smz + 9), 0.75);
    this.angelSpot(...this.L(160, 10), Math.PI / 4);
    this.plantClusters([
      { x: 9.5, z: -5, r: 2.2, n: 5, kinds: ['roundtree_a', 'roundtree_b', 'poplar_a'], s: [0.75, 1.0] },
      { x: -4, z: 10, r: 2.0, n: 4, kinds: ['birch_a', 'shrub_b', 'pine_b'], s: [0.7, 0.9] },
    ], 3131);
    // Keep the play seat in a real clearing after the market landscaping is planted.
    for (const [deg, r] of [[105, 11.5], [125, 11.5], [85, 10.5]] as [number, number][]) {
      const [swx, swz] = this.L(deg, r);
      if (this.blocked(swx, swz, 1.7)) continue;
      this.swingFrame(swx, swz, Math.atan2(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)));
      break;
    }
  }

  private layoutHamlet(): void {
    const S = this.islandSpots.hamlet!;
    const [px, pz] = this.L(15, 3.6);
    this.plaza(px, pz, 2.4, 7101);
    S.hub = [px, pz];
    S.square = [px, pz];
    this.treeWithGifts(px, pz, 1.7, 0.42, { lightRadius: 2.2, lightIntensity: 1.0 }, 1.0, 0.9, 2, 71);
    this.pBench(px + 1.7, pz - 1.6, px, pz);
    this.pBench(px - 1.7, pz + 1.7, px, pz);
    // the chapel faces the square; carols on its steps
    const [chx, chz] = this.L(295, 7.6);
    const crot = facing(chx, chz, px, pz);
    this.house('church_a', chx, chz, crot, 0.85);
    const front = (this.meshes.church_a?.bounds.max[2] ?? 3.8) * 0.85;
    const [ox, oz] = rotate(0, front + 0.6, crot);
    S.church = [chx + ox, chz + oz];
    // vegetable gardens behind pickets
    const [gx, gz] = this.L(55, 8.5);
    for (const [dx, dz] of [[-1.2, -1.1], [1.2, -1.1], [-1.2, 1.1], [1.2, 1.1]] as [number, number][]) this.place('gardenbed_a', gx + dx, gz + dz, 0);
    for (const [dx, dz, r] of [[0, -2.4, 0], [0, 2.4, 0], [-2.5, 0, Math.PI / 2], [2.5, 0, Math.PI / 2]] as [number, number, number][]) {
      const horizontal = r === 0;
      for (const [px2, pz2] of [[gx + dx + (horizontal ? -1 : 0), gz + dz + (horizontal ? 0 : -1)], [gx + dx + (horizontal ? 1 : 0), gz + dz + (horizontal ? 0 : 1)] ] as [number, number][]) {
        if (!this.blocked(px2, pz2, 0.2)) this.place('picket_a', px2, pz2, r);
      }
    }
    this.keepouts.push({ x: gx, z: gz, r: 3.2 });
    // the square's lamps after the gardens, so a lamp never stands in a vegetable bed (lamp() skips footprints)
    for (const [dx, dz] of [[-2.9, -2.9], [2.9, 2.9], [3.1, 1.6]] as [number, number][]) this.lamp(px + dx, pz + dz);
    this.place('snowman_a', ...this.L(100, 8), 0.8, 0.7);
    this.angelSpot(...this.L(78, 10.2), Math.PI / 4);
    this.shovelPaths.push({ island: 'hamlet', pts: [[px - 2.4, pz + 3.0], [px, pz + 3.1], [px + 2.4, pz + 3.0]] });
  }

  private layoutWorkshop(): void {
    const S = this.islandSpots.workshop!;
    const [wx, wz] = this.L(248, 4.6);
    this.house('toyshop_a', wx, wz, facing(wx, wz, wx + 6, wz + 6), 1.45);
    const [yx, yz] = this.L(60, 1.0);
    S.hub = [yx, yz];
    S.yard = [yx, yz];
    // the day's wrapped toys heaped round a little lit fir in the yard, clear of the workshop's door and walls
    // (owner rule: presents only round a real tree, never in a doorway)
    const pile = (x: number, z: number): boolean =>
      !this.blocked(x, z, 1.2) && !this.footprints.some((f) => inBox(f, x, z, 1.9)) &&
      [0, 1, 2, 3, 4, 5, 6, 7].every((k) => !this.inDoorZone(x + Math.cos(k * 0.785) * 1.8, z + Math.sin(k * 0.785) * 1.8));
    let yard: [number, number] | null = null;
    for (const d of [1.6, 2.4, 3.2, 4.0]) {
      for (let a = 0; a < 360 && !yard; a += 30) {
        const x = yx + Math.cos((a * Math.PI) / 180) * d;
        const z = yz + Math.sin((a * Math.PI) / 180) * d;
        if (pile(x, z)) yard = [x, z];
      }
      if (yard) break;
    }
    if (yard) {
      this.treeWithGifts(yard[0], yard[1], 0.4, 0.42, { lightRadius: 2.0, lightIntensity: 0.9 }, 1.7, 1.15, 9, 61);
      // a string of lights across the yard beside the heap, wherever both poles find free ground
      for (const [dx, dz, r] of [[0, -2.4, 0], [-2.4, 0, Math.PI / 2], [0, 2.4, 0], [2.4, 0, Math.PI / 2]] as [number, number, number][]) {
        if (this.placeWithSockets('lightpoles_a', yard[0] + dx, yard[1] + dz, r, 1, { lightRadius: 2.2, lightIntensity: 0.8 }, 0)) break;
      }
    }
    const [lx, lz] = this.L(150, 9);
    this.house('tudor_a', lx, lz, facing(lx, lz, lx + 8, lz + 4), 1.0);
    const [mx, mz] = this.L(318, 8);
    this.house('postoffice_a', mx, mz, facing(mx, mz, mx + 6, mz + 8), 0.95);
    const [tx, tz] = this.L(30, 9.5);
    this.placeWithSockets('herotree_a', tx, tz, 0.4, 0.55, { lightRadius: 2.4, lightIntensity: 1.0 }, 1.3);
    // reindeer paddock
    const [cx, cz] = this.L(205, 9.6);
    S.paddock = [cx, cz];
    const fence: [number, number, number][] = [
      [-1, -2, 0], [1, -2, 0], [-1, 2, 0], [1, 2, 0], [-2, -1, Math.PI / 2], [-2, 1, Math.PI / 2], [2, -1, Math.PI / 2], [2, 1, Math.PI / 2],
    ];
    for (const [fx, fz, fr] of fence) this.place('picket_a', cx + fx, cz + fz, fr);
    this.keepouts.push({ x: cx, z: cz, r: 2.9 });
    const deer: [number, number, number][] = [[-0.9, -0.6, 0.8], [0.9, 0.9, -2.4], [0.5, -1.0, 2.4]];
    const herd = deer.map(([dx, dz, dr], i) => this.place('reindeer_a', cx + dx, cz + dz, dr, 0.9, rigAmplitude(RIG.WALK, 0), i * 2.1)).filter((e): e is Entity => !!e);
    this.wanderPen(herd, cx, cz, 1.3, 61);
    this.place('snowman_a', ...this.L(345, 5.5), 0.9, 0.7);
  }

  private layoutForestIsland(): void {
    const S = this.islandSpots.forest!;
    const T = TERRAINS.forest;
    const [lx, lz] = this.L(150, 8.6);
    this.house('tudor_a', lx, lz, facing(lx, lz, lx + 8, lz + 3), 0.9);
    // the woodcutting corner sits to the right of the house as seen from the camera, not in front of its door (owner)
    const right: [number, number] = [Math.SQRT1_2, -Math.SQRT1_2];
    let wood: [number, number] | null = null;
    for (const d of [4.4, 5.2, 6.0, 3.8]) {
      const wx = lx + right[0] * d;
      const wz = lz + right[1] * d;
      if (!this.blocked(wx, wz, 1.0) && this.islandAt(wx, wz, 2)) {
        wood = [wx, wz];
        break;
      }
    }
    if (wood) {
      this.place('woodpile_a', wood[0], wood[1], Math.PI / 4);
      this.place('stump_a', wood[0] + 0.9, wood[1] + 0.9, 0.4);
      this.place('stump_a', wood[0] + 1.5, wood[1] + 0.2, 1.7, 0.8);
      this.keepouts.push({ x: wood[0], z: wood[1], r: 1.8 });
    }
    const [fx, fz] = this.L(330, 6.4);
    S.hub = [fx, fz];
    S.fire = [fx, fz];
    this.placeWithSockets('brazier_a', fx, fz, 0, 1, { lightRadius: 3.2, lightIntensity: 2.0, hex: FIRE_HEX, flicker: 0.24 }, 1.0);
    this.pBench(fx - 1.4, fz + 0.6, fx, fz);
    this.pBench(fx + 0.5, fz + 1.5, fx, fz);
    for (const st of T.land.stairs) {
      const f = T.land.stairFrame(st);
      for (let t = 0; t <= f.length + 0.6; t += 0.6) this.keepouts.push({ x: this.isl.cx + f.ax + f.dx * t, z: this.isl.cz + f.az + f.dz * t, r: 1.1 });
      S.stairsFoot = [this.isl.cx + f.ax + f.dx * (f.length + 0.5), this.isl.cz + f.az + f.dz * (f.length + 0.5)];
      S.hillTop = [this.isl.cx + f.ax - f.dx * 1.2, this.isl.cz + f.az - f.dz * 1.2];
      this.place('sled_a', S.stairsFoot[0] + 0.8, S.stairsFoot[1] - 0.5, 0.9);
    }
    // gravel paths from the road to the door, the woodcutting corner, the fire and the stairs
    const roadside = (x: number, z: number): [number, number] => {
      const n = NET.nearest(x, z);
      if (!n) return [x, z];
      const p = n.road.samples[n.i]!;
      const d = Math.hypot(x - p.x, z - p.z) || 1;
      const off = n.road.half + n.road.spec.walk + 0.15;
      return [p.x + ((x - p.x) / d) * off, p.z + ((z - p.z) / d) * off];
    };
    const door = this.doors.length ? ([this.doors[this.doors.length - 1]!.x, this.doors[this.doors.length - 1]!.z] as [number, number]) : ([lx, lz] as [number, number]);
    this.stonePath([roadside(...door), door], 51);
    if (wood) this.stonePath([door, [wood[0] + 0.6, wood[1] + 1.2]], 52);
    this.stonePath([roadside(fx, fz), [fx, fz]], 53);
    if (S.stairsFoot) this.stonePath([[fx, fz], S.stairsFoot], 54);
    // a deeper forest behind (the island is bigger now)
    this.plantClusters([
      { x: -13, z: -9, r: 3.6, n: 14, kinds: ['fir_a', 'fir_b', 'spruce_a', 'pine_c', 'pine_a'], s: [0.9, 1.35] },
      { x: -6, z: -15, r: 3.4, n: 12, kinds: ['spruce_a', 'fir_a', 'pine_c', 'birch_a'], s: [0.9, 1.3] },
      { x: 4, z: -15, r: 3.0, n: 10, kinds: ['fir_b', 'spruce_a', 'pine_a'], s: [0.85, 1.25] },
      { x: -15, z: 2, r: 3.0, n: 10, kinds: ['fir_a', 'pine_c', 'birch_a', 'spruce_a'], s: [0.85, 1.25] },
      { x: 12, z: -11, r: 2.8, n: 8, kinds: ['spruce_a', 'fir_b', 'birch_a'], s: [0.85, 1.2] },
      { x: -5, z: -10, r: 3.0, n: 10, kinds: ['fir_a', 'fir_b', 'spruce_a', 'pine_c'], s: [0.9, 1.25] },
      { x: -10.5, z: -2, r: 3.0, n: 9, kinds: ['fir_a', 'spruce_a', 'pine_c', 'pine_a'], s: [0.85, 1.2] },
      { x: 3, z: -10, r: 2.6, n: 7, kinds: ['fir_b', 'spruce_a', 'fir_a'], s: [0.85, 1.2] },
      { x: 9.5, z: -6, r: 2.6, n: 6, kinds: ['spruce_a', 'pine_a', 'fir_a'], s: [0.85, 1.1] },
      { x: -9, z: 7, r: 2.4, n: 6, kinds: ['pine_a', 'spruce_a', 'birch_a'], s: [0.8, 1.1] },
    ], 5151);
  }

  private layoutLake(): void {
    const S = this.islandSpots.lake!;
    const pond = TERRAINS.lake.layout.pond!;
    const pcx = this.isl.cx + pond.cx;
    const pcz = this.isl.cz + pond.cz;
    S.pond = [pcx, pcz];
    this.keepouts.push({ x: pcx, z: pcz, r: 7.4 });
    const [cx, cz] = this.L(222, 10.6);
    this.house('cottage_b', cx, cz, facing(cx, cz, pcx + 4, pcz + 4), 0.95);
    this.place('woodpile_a', ...this.L(238, 11.6), 0.4);
    const [sx, sz] = this.L(350, 3.4);
    const sr = facing(sx, sz, pcx, pcz);
    this.placeWithSockets('stall_a', sx, sz, sr, 1, { lightRadius: 2.4, lightIntensity: 1.4 }, 1.2);
    const [qx, qz] = rotate(0, 1.15, sr);
    const [vx, vz] = rotate(0, -0.55, sr);
    S.stallQueue0 = [sx + qx, sz + qz];
    S.stallVendor0 = [sx + vx, sz + vz];
    S.hub = [sx + qx * 2, sz + qz * 2];
    // shore viewpoint: walk from the stall towards the ice and stop at the bank
    let t = 0;
    while (t < 1 && TERRAINS.lake.land.pondDistance(sx + (pcx - sx) * (t + 0.05) - this.isl.cx, sz + (pcz - sz) * (t + 0.05) - this.isl.cz) > 1.25) t += 0.05;
    S.pondView = [sx + (pcx - sx) * t, sz + (pcz - sz) * t];
    S.snowballA = this.L(112, 11.2);
    S.snowballB = this.L(78, 12.2);
    const [bx, bz] = this.L(20, 6.5);
    S.fire = [bx, bz];
    this.placeWithSockets('brazier_a', bx, bz, 0, 1, { lightRadius: 3.0, lightIntensity: 1.8, hex: FIRE_HEX, flicker: 0.22 }, 1.0);
    for (const deg of [60, 100, 200, 260]) {
      const a = (deg * Math.PI) / 180;
      const x = pcx + Math.cos(a) * pond.rx * 1.28;
      const z = pcz + Math.sin(a) * pond.rz * 1.32;
      if (this.islandAt(x, z, 2) && !NET.paved(x, z, 0.5) && !this.inDoorZone(x, z)) this.bench(x, z, facing(x, z, pcx, pcz));
    }
    for (const deg of [40, 140, 240, 320]) {
      const a = (deg * Math.PI) / 180;
      const x = pcx + Math.cos(a) * pond.rx * 1.42;
      const z = pcz + Math.sin(a) * pond.rz * 1.5;
      if (this.islandAt(x, z, 1.5) && !NET.paved(x, z, 0.4)) this.lamp(x, z);
    }
    this.place('snowman_a', ...this.L(55, 11.5), 1.0, 0.75);
    this.place('rock_c', ...this.L(175, 11.5), 1.1, 0.8);
    this.angelSpot(...this.L(96, 12.2), Math.PI / 4);
    this.keepouts.push({ x: (S.snowballA[0] + S.snowballB[0]) / 2, z: (S.snowballA[1] + S.snowballB[1]) / 2, r: 2.2 });
  }

  /**
   * The farm island, planned (owner: houses sat on the fields; corn and pumpkin fields lit up, a few greenhouses).
   * A local frame from the road: u points at the road's bend near the centre, v runs along it. The farmstead
   * (house, barn, yard, hay) sits inside the bend by the road; across the island a 3 × 2 grid of plots (corn,
   * pumpkins, ploughed beds) with gravel paths between them strung with lights; three greenhouses in a row between
   * the road and the plots.
   */
  private layoutFarm(): void {
    const S = this.islandSpots.farm!;
    const I = this.isl;
    const road = NET.road('ring_farm');
    let ux = 1;
    let uz = 0;
    if (road) {
      let best = road.samples[0]!;
      for (const p of road.samples) if (Math.hypot(p.x - I.cx, p.z - I.cz) < Math.hypot(best.x - I.cx, best.z - I.cz)) best = p;
      const d = Math.hypot(best.x - I.cx, best.z - I.cz) || 1;
      ux = (best.x - I.cx) / d;
      uz = (best.z - I.cz) / d;
    }
    const vx = -uz;
    const vz = ux;
    const P = (a: number, b: number): [number, number] => [I.cx + ux * a + vx * b, I.cz + uz * a + vz * b];
    const rotU = Math.atan2(ux, uz); // facing +u
    // ---- farmstead inside the bend, fronts to the road
    const [hx, hz] = P(12.6, -4.6);
    this.house('cottage_b', hx, hz, rotU + Math.PI, 1.0);
    const [bx, bz] = P(13.2, 4.2);
    this.house('barn_a', bx, bz, rotU + Math.PI, 1.0);
    const [yx, yz] = P(10.6, 0);
    S.hub = [yx, yz];
    S.yard = [yx, yz];
    for (const [a, b, r] of [[17.2, -1.2, 0.3], [17.8, 2.4, 1.4], [17.2, 8.2, 2.2]] as [number, number, number][]) {
      const [hx, hz] = P(a, b);
      if (!this.blocked(hx, hz, 0.7)) this.place('haybale_a', hx, hz, r, 1);
    }
    this.place('woodpile_a', ...P(15.2, -8.4), rotU + Math.PI);
    this.lamp(...P(10.0, -2.2));
    // ---- three greenhouses in a row, between the road and the plots
    for (const b of [-6.4, 0, 6.4]) {
      const [gx, gz] = P(-2.2, b);
      this.house('greenhouse_a', gx, gz, rotU + Math.PI, 1.0);
    }
    // ---- the plots: 3 across (v) × 2 deep (u), paths between, lights along the paths
    const kinds: ('corn' | 'pumpkin' | 'beds')[] = ['pumpkin', 'corn', 'beds', 'corn', 'pumpkin', 'corn'];
    const plotW = 5.4;
    const plotD = 4.2;
    let k = 0;
    for (const a of [-6.2, -11.4]) {
      for (const b of [-6.3, 0, 6.3]) {
        const [cx, cz] = P(a, b);
        const kind = kinds[k++]!;
        if (!this.islandAt(cx, cz, 2.5) || NET.paved(cx, cz, 2.2)) continue;
        const rot = rotU;
        this.spawn(this.renderer.addMesh(buildField(plotW, plotD, 300 + k), `farm-plot-${k}`), cx, this.walkHeight(cx, cz), cz, rotU);
        this.footprints.push({ x: cx, z: cz, rot, minX: -plotW / 2, maxX: plotW / 2, minZ: -plotD / 2, maxZ: plotD / 2 });
        this.keepouts.push({ x: cx, z: cz, r: Math.hypot(plotW, plotD) / 2 + 0.2 });
        if (kind === 'corn') {
          // a scarecrow stands where one row was left out, not inside the corn (owner rule: nothing inside anything)
          const scare = k % 2 === 0;
          for (const da of [-1.4, -0.45, 0.5, 1.45]) {
            if (scare && da === 0.5) continue;
            const [rx, rz] = P(a + da, b);
            if (!this.blocked(rx, rz, 0.25) && !this.inDoorZone(rx, rz)) this.spawn(this.meshIds.get('cornrow_a')!, rx, this.walkHeight(rx, rz), rz, rotU, 1.15);
          }
          if (scare) this.place('scarecrow_a', ...P(a + 0.5, b + 1.2), rotU + Math.PI);
        } else if (kind === 'pumpkin') {
          for (const [da, db] of [[-0.9, -1.2], [0.9, 1.1]] as [number, number][]) {
            const [px, pz] = P(a + da, b + db);
            this.placeWithSockets('pumpkins_a', px, pz, rotU + Math.PI, 1, { lightRadius: 1.6, lightIntensity: 0.9, hex: FIRE_HEX, flicker: 0.2 }, 0);
          }
        }
      }
    }
    // lights all over the fields: string lights along the paths between the plots (both poles on the path: the
    // string's local x runs along the path), lanterns at the crossings
    for (const b of [-3.15, 3.15]) {
      for (const a of [-6.2, -11.4]) {
        const [x, z] = P(a, b);
        if (this.islandAt(x, z, 1.5)) this.placeWithSockets('lightpoles_a', x, z, Math.atan2(vx, vz), 0.95, { lightRadius: 2.2, lightIntensity: 0.8 }, 0);
      }
    }
    for (const b of [-6.3, 0, 6.3]) {
      const [x, z] = P(-8.8, b);
      if (this.islandAt(x, z, 1.5)) this.placeWithSockets('lightpoles_a', x, z, Math.atan2(ux, uz), 0.95, { lightRadius: 2.2, lightIntensity: 0.8 }, 0);
    }
    for (const [a, b] of [[-3.4, -9.4], [-3.4, 9.4], [-14.2, -3.15], [-14.2, 3.15]] as [number, number][]) {
      const [x, z] = P(a, b);
      if (this.islandAt(x, z, 1.2)) this.lamp(x, z);
    }
    // gravel paths: road → farmstead, road → greenhouses → plots
    this.stonePath([P(7.2, -1.2), P(9.0, -0.4), P(10.6, 0)], 81);
    this.stonePath([P(3.6, 2.8), P(2.6, 3.2), P(-1.6, 3.15), P(-3.6, 3.15), P(-8.8, 3.15), P(-13.6, 3.15)], 82);
    this.stonePath([P(-3.6, -3.15), P(-8.8, -3.15), P(-13.6, -3.15)], 83);
    this.stonePath([P(-8.8, -8.6), P(-8.8, 8.6)], 84);
    // Three greenhouse doors share a compact gravel aisle; the upper aisle keeps the third house connected to the
    // farm roundabout without making a second island-to-island road.
    for (const [b, seed] of [[-6.4, 85], [0, 86], [6.4, 87]] as [number, number][]) {
      this.stonePath([P(5.0, b), P(2.5, b), P(-4.5, b)], seed);
    }
    this.orchard(P(12.4, 10.6), 2, 3, (Math.atan2(uz, ux) * 180) / Math.PI);
  }

  /** A new island's frame: its roundabout centre, the axis out from the town (u) and across it (t). */
  private ringFrame(id: IslandKind): { rx: number; rz: number; ux: number; uz: number; tx: number; tz: number; outer: number } {
    const I = islandById(id);
    const [rx, rz] = islandRingCentre(id);
    const L = Math.hypot(I.cx, I.cz) || 1;
    const ux = I.cx / L;
    const uz = I.cz / L;
    return { rx, rz, ux, uz, tx: -uz, tz: ux, outer: ISLAND_RING_R + ROAD_WIDTH / 2 + ROAD_WALK };
  }

  /** A rectangle (local x, z extents, rotated) is on the island, off every road and clear of everything laid so far. */
  private rectFree(x: number, z: number, rot: number, minX: number, maxX: number, minZ: number, maxZ: number, extra?: (x: number, z: number) => boolean): boolean {
    for (let i = 0; i <= 5; i++) {
      for (let j = 0; j <= 4; j++) {
        const [ox, oz] = rotate(minX + ((maxX - minX) * i) / 5, minZ + ((maxZ - minZ) * j) / 4, rot);
        const wx = x + ox;
        const wz = z + oz;
        if (!this.islandAt(wx, wz, 1.2) || NET.paved(wx, wz, 0.25) || this.onSpan(wx, wz, 1) || nearRail(wx, wz, 0.5)) return false;
        if (this.keepouts.some((k) => Math.hypot(wx - k.x, wz - k.z) < k.r * 0.85)) return false;
        if (this.footprints.some((f) => inBox(f, wx, wz, 0.3))) return false;
        if (extra?.(wx, wz)) return false;
      }
    }
    return true;
  }

  /**
   * Somewhere round a new island's roundabout for a building facing it: tries every bearing and distance, keeps the
   * spots that fit, and prefers fronts the camera sees (it looks from +x+z) and spots close to the road.
   */
  private fitAround(F: ReturnType<FirstSnowScene['ringFrame']>, ext: [number, number, number, number], dMin: number, dMax: number, extra?: (x: number, z: number) => boolean, prefer?: (x: number, z: number) => number, turns: number[] = [0]): [number, number, number] | null {
    let best: [number, number, number] | null = null;
    let bestScore = -Infinity;
    for (let deg = 0; deg < 360; deg += 7.5) {
      const a = (deg * Math.PI) / 180;
      for (let d = dMin; d <= dMax; d += 0.5) {
        const x = F.rx + Math.cos(a) * d;
        const z = F.rz + Math.sin(a) * d;
        for (const turn of turns) {
          // the front looks at the roundabout, or turned a little away from it towards the camera
          const rot = facing(x, z, F.rx, F.rz) + turn;
          // the camera looks from +x+z and the moon lights the +x faces: fronts turned that way read best
          const cam = Math.sin(rot) * 0.8 + Math.cos(rot) * 0.6;
          const score = cam * 3 - Math.abs(turn) * 0.8 - d * 0.08 + (prefer?.(x, z) ?? 0);
          if (score <= bestScore) continue;
          if (!this.rectFree(x, z, rot, ext[0], ext[1], ext[2], ext[3], extra)) continue;
          best = [x, z, rot];
          bestScore = score;
        }
      }
    }
    return best;
  }

  /**
   * World-v3 shopping island, laid out to its plan (MALL_PLAN in islands.ts, island frame u/t): the access road runs
   * on from the roundabout to a parking street; the mall stands right of the road, doors to the aisle over a
   * forecourt; across the aisle a row of bays with parked cars nosing in; the Ferris wheel balances the mall left of
   * the roundabout, with the market and the tunnel of lights on the open ground below it.
   */
  private layoutMall(): void {
    const S = this.islandSpots.mall!;
    const F = this.ringFrame('mall');
    S.hub = [F.rx, F.rz];
    const m = this.meshes['mall_a'];
    if (!m) return;
    const P = (u: number, t: number): [number, number] => islandFramePoint('mall', u, t);
    // a model's front (local +z) turned to +u faces the aisle, and three quarters of the way to the camera
    const rotU = Math.atan2(F.ux, F.uz);
    const kerb = ROAD_WIDTH / 2;
    const ua = MALL_PLAN.aisleU;
    const scale = 0.85;
    const b = m.bounds;
    const halfW = ((b.max[0] - b.min[0]) * scale) / 2;
    const front = ua - kerb - MALL_PLAN.forecourt;
    const mu = front - b.max[2] * scale;
    const mt = -(MALL_PLAN.mallT + halfW);
    const [x, z] = P(mu, mt);
    this.placeWithSockets('mall_a', x, z, rotU, scale, { lightRadius: 4.2, lightIntensity: 1.6 }, 0);
    // shoppers look in at the glass doors under the canopy (the mall town's shop spot)
    const [dox, doz] = rotate(0, b.max[2] * scale + 0.9, rotU);
    S.mallDoor = [x + dox, z + doz];
    S.mallDoorFace = [x, z];
    this.footprint('mall_a', x, z, rotU, scale);
    // the forecourt from under the canopy to the aisle's edge, from the access road's curb return to past the mall
    const ft0 = -(kerb + 4.6);
    const ft1 = mt - halfW - 0.4;
    const fu0 = front - 1.0;
    const fu1 = ua - kerb - 0.14;
    const [fx, fz] = P((fu0 + fu1) / 2, (ft0 + ft1) / 2);
    this.spawn(this.renderer.addMesh(buildForecourt(ft0 - ft1, fu1 - fu0, 6101), 'mall-forecourt'), fx, this.walkHeight(fx, fz), fz, rotU);
    S.hub = [fx, fz];
    // lamps at the forecourt's two aisle corners, clear of the doors (before its footprint, which lamps avoid)
    for (const t of [ft0 - 0.5, ft1 + 0.5]) this.lamp(...P(ua - kerb - 0.45, t));
    this.footprints.push({ x: fx, z: fz, rot: rotU, minX: -(ft0 - ft1) / 2, maxX: (ft0 - ft1) / 2, minZ: -(fu1 - fu0) / 2, maxZ: (fu1 - fu0) / 2 });
    // a Christmas tree with presents between the access road and the mall (or past the mall's far end)
    for (const [u, t] of [[12.4, -4.7], [front - 1.4, ft1 - 1.6]] as [number, number][]) {
      const [tx, tz] = P(u, t);
      if (!this.rectFree(tx, tz, rotU, -1.3, 1.3, -1.3, 1.3)) continue;
      this.place('fir_b', tx, tz, 0.3, 0.95, 0.3, 4);
      for (let k = 0; k < 5; k++) {
        const a = k * 1.25;
        this.place((['gift_a', 'gift_b', 'gift_c'] as const)[k % 3]!, tx + Math.cos(a) * 1.0, tz + Math.sin(a) * 1.0, a, 0.9);
      }
      this.keepouts.push({ x: tx, z: tz, r: 1.4 });
      break;
    }
    this.mallParking(P, rotU);
    // the island's signature: a Christmas Ferris wheel left of the roundabout, balancing the mall on the right
    // (owner 2026-11-29)
    this.ferrisWheel(F, P(1, 13.5));
    // an open-air Christmas market on the open ground below the wheel, left of the access road: stalls in an arc
    // round a lit tree
    // (open side to the camera, stalls behind the tree)
    const mk = this.fitGrid(P, [-5.5, 5.5, -3.5, 3.5], [12, 10.5], [6, 16], [4, 17], [rotU]);
    if (mk) {
      const [kx, kz, krot] = mk;
      this.placeWithSockets('herotree_a', kx, kz, krot, 0.5, { lightRadius: 2.4, lightIntensity: 1.1 }, 1.2);
      const stalls = ['stall_b', 'stall_c', 'stall_d', 'stall_b'];
      S.marketTree = [kx, kz];
      // the open side of the market, in front of the tree between the two benches (carols, chats)
      const [fx2, fz2] = rotate(0, 2.6, krot);
      S.marketFront = [kx + fx2, kz + fz2];
      stalls.forEach((id, k) => {
        const a = -1.05 + k * 0.7;
        const [ox, oz] = rotate(Math.sin(a) * 4.2, -Math.cos(a) * 3.0, krot);
        const srot = facing(kx + ox, kz + oz, kx, kz);
        this.placeWithSockets(id, kx + ox, kz + oz, srot, 0.9, { lightRadius: 2.0, lightIntensity: 0.9 }, 0);
        // the shoppers' queue and the vendor of each stall (the mall town in town.ts)
        const [qx, qz] = rotate(0, 1.1, srot);
        const [vx, vz] = rotate(0, -0.5, srot);
        S[`stallQueue${k}`] = [kx + ox + qx, kz + oz + qz];
        S[`stallVendor${k}`] = [kx + ox + vx, kz + oz + vz];
      });
      for (const sx of [-1, 1]) {
        const [ox, oz] = rotate(sx * 3.4, 1.9, krot);
        this.bench(kx + ox, kz + oz, facing(kx + ox, kz + oz, kx, kz));
      }
      const [ax, az] = rotate(-4.6, 1.2, krot);
      const [bx, bz] = rotate(4.6, 1.2, krot);
      // the string runs from a to b (local x), in front of the tree; turned a quarter it ran through the tree's trunk
      this.placeWithSockets('lightpoles_a', kx + (ax + bx) / 2, kz + (az + bz) / 2, krot, 0.85, { lightRadius: 2.0, lightIntensity: 0.7 }, 0);
      this.keepouts.push({ x: kx, z: kz, r: 5 });
    }
    // a tunnel of light arches on the open ground left of the access road, near the market
    const tl = 8;
    const tunnel = this.fitGrid(P, [-tl / 2 - 0.4, tl / 2 + 0.4, -1.7, 1.7], [9, 15.5], [3, 17], [6, 19], [rotU + Math.PI / 2, rotU]);
    if (tunnel) {
      const [ux, uz, urot] = tunnel;
      this.spawn(this.renderer.addMesh(buildLightTunnel(tl, 6), 'mall-light-tunnel'), ux, this.walkHeight(ux, uz), uz, urot);
      this.footprints.push({ x: ux, z: uz, rot: urot, minX: -tl / 2 - 0.1, maxX: tl / 2 + 0.1, minZ: -1.45, maxZ: -1.15 });
      this.footprints.push({ x: ux, z: uz, rot: urot, minX: -tl / 2 - 0.1, maxX: tl / 2 + 0.1, minZ: 1.15, maxZ: 1.45 });
      for (const sx of [-1, 1]) {
        const [ox, oz] = rotate(sx * tl * 0.3, 0, urot);
        this.light(ux + ox, 1.8, uz + oz, 3.2, 0.9, 0.08, '#FFD08A');
      }
      this.islandSpots.mall!.tunnel = [ux, uz];
      // the walk under the arches stays open (decor keeps out; people walk through)
      this.keepouts.push({ x: ux, z: uz, r: tl / 2 + 0.6 });
    }
  }

  /**
   * The free spot nearest a planned point (island frame u, t) on a 0.5 m grid within the given u and t ranges, for a
   * rectangle (local x, z extents) turned by one of `rots`: [x, z, rot], or null when nothing fits.
   */
  private fitGrid(P: (u: number, t: number) => [number, number], ext: [number, number, number, number], [u0, t0]: [number, number], [uMin, uMax]: [number, number], [tMin, tMax]: [number, number], rots: number[]): [number, number, number] | null {
    let best: [number, number, number] | null = null;
    let bestD = Infinity;
    for (let u = uMin; u <= uMax; u += 0.5) {
      for (let t = tMin; t <= tMax; t += 0.5) {
        for (const [k, rot] of rots.entries()) {
          const d = Math.hypot(u - u0, t - t0) + k * 1.5;
          if (d >= bestD) continue;
          const [x, z] = P(u, t);
          if (!this.rectFree(x, z, rot, ...ext)) continue;
          best = [x, z, rot];
          bestD = d;
        }
      }
    }
    return best;
  }

  /**
   * The mall's parking street (MALL_PLAN): one row of bays along the far side of the aisle, trimmed to the island,
   * cars and vans parked nose-in (headlights towards the camera, some bays left free), and a turning apron at each of
   * the aisle's dead ends where vehicles turn back.
   */
  private mallParking(P: (u: number, t: number) => [number, number], rotU: number): void {
    const { aisleU: ua, aisleT, bayT, bayWidth: w, bayDepth: depth } = MALL_PLAN;
    const kerb = ROAD_WIDTH / 2;
    // the bays whose four corners stand on the island; keep the longest unbroken run
    const fits = (t: number): boolean =>
      [[kerb, t - w / 2], [kerb, t + w / 2], [kerb + depth + 0.4, t - w / 2], [kerb + depth + 0.4, t + w / 2]].every(([du, tt]) => {
        const [x, z] = P(ua + du!, tt!);
        return !!this.islandAt(x, z, 0.9) && !nearRail(x, z, 0.3);
      });
    const count = Math.floor((bayT[1] - bayT[0]) / w);
    const t0 = (bayT[0] + bayT[1]) / 2 + (count * w) / 2;
    let best: [number, number] = [0, -1];
    for (let k = 0, run = 0; k < count; k++) {
      run = fits(t0 - (k + 0.5) * w) ? run + 1 : 0;
      if (run > best[1] - best[0] + 1) best = [k - run + 1, k];
    }
    const n = best[1] - best[0] + 1;
    if (n > 0) {
      // local x of the row runs along -t (rotU turns +x to -t), so bay k sits at t = tc - (k + 0.5 - n / 2)·w
      const tc = t0 - ((best[0] + best[1] + 1) / 2) * w;
      const [bx, bz] = P(ua + kerb + depth / 2, tc);
      this.spawn(this.renderer.addMesh(buildParkingBays(n * w, depth, n), 'mall-parking'), bx, 0, bz, rotU);
      // the footprint runs on to the rim: no tree may stand between the parked cars and the camera
      this.footprints.push({ x: bx, z: bz, rot: rotU, minX: (-n * w) / 2 - 0.6, maxX: (n * w) / 2 + 0.6, minZ: -depth / 2, maxZ: depth / 2 + 6 });
      const rnd = mulberry32(617);
      const kinds = ['car_a', 'car_a', 'van_a'].filter((id) => this.meshIds.has(id));
      for (let k = 0; k < n && kinds.length; k++) {
        if (rnd() < 0.3) continue;
        const id = kinds[Math.floor(rnd() * kinds.length)]!;
        const nose = this.meshes[id]?.bounds.max[2] ?? 1;
        // nose 0.26 m short of the bay's end line, so even the van's tail stays clear of the aisle
        const [cx, cz] = P(ua + kerb + depth - 0.26 - nose, tc - (k + 0.5 - n / 2) * w);
        this.spawn(this.meshIds.get(id)!, cx, LOT_TOP, cz, rotU + (rnd() - 0.5) * 0.06);
      }
    }
    // turning aprons past the aisle's two dead ends (the lane graph turns vehicles back there)
    const apron = this.renderer.addMesh(buildTurningApron(ROAD_WIDTH + 0.2, 3.4), 'mall-apron');
    for (const [t, dir] of [[aisleT[0], -1], [aisleT[1], 1]] as [number, number][]) {
      const [ax, az] = P(ua, t);
      const [ox, oz] = P(ua, t + dir);
      const rot = facing(ax, az, ox, oz);
      this.spawn(apron, ax, 0, az, rot);
      this.footprints.push({ x: ax, z: az, rot, minX: -kerb - 0.2, maxX: kerb + 0.2, minZ: 0, maxZ: 3.5 });
    }
  }

  /**
   * A Christmas Ferris wheel (landmarks.ts): the frame stands on a boarding deck, the wheel turns in the vertex shader
   * (material class 13) and twelve cabins hang level from its cross-bars, moved here at the same angle each step.
   * The axle is turned towards the camera so the wheel reads as a lit ring from the whole-world view.
   */
  private ferrisWheel(F: ReturnType<FirstSnowScene['ringFrame']>, [ax, az]: [number, number]): [number, number] | null {
    const scale = 0.92;
    const ext: [number, number, number, number] = [-4.5 * scale, 4.5 * scale, -2.5 * scale, 2.6 * scale];
    const turns = [-1.2, -0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9, 1.2, Math.PI];
    // as near the planned spot as it fits (the plan keeps it from hiding the road or crowding the doors)
    const near = (px: number, pz: number): number => -Math.hypot(px - ax, pz - az) * 0.6;
    const at = this.fitAround(F, ext, F.outer + 0.5, F.outer + 15, undefined, near, turns);
    if (!at) return null;
    const [x, z, rot] = at;
    const y = this.walkHeight(x, z);
    this.spawn(this.renderer.addMesh(buildFerrisFrame(), 'ferris-frame'), x, y, z, rot, scale);
    this.spawn(this.renderer.addMesh(buildFerrisWheel(), 'ferris-wheel'), x, y + FERRIS.hubY * scale, z, rot, scale);
    const cabinMesh = this.renderer.addMesh(buildFerrisCabin(), 'ferris-cabin');
    const cabins = Array.from({ length: FERRIS.cabins }, (_, k) => this.spawn(cabinMesh, x, y, z, rot, scale, 0, 0, CABIN_TINTS[k % CABIN_TINTS.length]));
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const T = this.c.Transform;
    const hang = (time: number): void => {
      for (let k = 0; k < cabins.length; k++) {
        const [px, py] = ferrisCabinPivot(k, time);
        const i = entityIndex(cabins[k]!);
        T.x[i] = x + c * px * scale;
        T.y[i] = y + py * scale;
        T.z[i] = z - sn * px * scale;
      }
    };
    hang(0);
    this.tickers.push((_dt, time) => hang(time));
    this.footprints.push({ x, z, rot, minX: ext[0], maxX: ext[1], minZ: ext[2], maxZ: ext[3] });
    this.keepouts.push({ x, z, r: 5.2 });
    this.light(x, y + FERRIS.hubY * scale, z, 7.5, 1.3, 0);
    this.light(x, y + 1.4, z, 4.8, 1.1, 0.05);
    this.tall.push({ x, z, top: y + (FERRIS.hubY + FERRIS.radius + 1.6) * scale, r: 6 });
    this.islandSpots.mall!.wheel = [x, z];
    return [x, z];
  }

  /** Hot-air balloons drifting in wide loops over the archipelago, burners glowing (balloons.ts). */
  private balloons(): void {
    const meshes = BALLOON_PALETTES.map((p, k) => this.renderer.addMesh(buildBalloon(p), `balloon-${k}`));
    const T = this.c.Transform;
    const list = BALLOON_ROUTES.map((r, k) => {
      const [x, y, z, rot] = balloonPose(r, 0);
      return { r, e: this.spawn(meshes[k % meshes.length]!, x, y, z, rot, 0.85) };
    });
    this.tickers.push((_dt, time) => {
      for (const b of list) {
        const i = entityIndex(b.e);
        const [x, y, z, rot] = balloonPose(b.r, time);
        T.x[i] = x;
        T.y[i] = y;
        T.z[i] = z;
        T.rotY[i] = rot;
      }
    });
  }

  /** World-v3 eco reserve: a mountain the island road tunnels through, forest round it and animals roaming. */
  private layoutEcoIsland(): void {
    const S = this.islandSpots.eco!;
    const F = this.ringFrame('eco');
    S.hub = [F.rx, F.rz];
    const ring = NET.roads.find((r) => r.spec.id === 'ring_eco');
    const mcx = F.rx + F.ux * 6.4;
    const mcz = F.rz + F.uz * 6.4;
    const spec: MountainSpec = {
      radius: 8.2,
      wall: 3.4,
      peaks: [[F.ux * 2.2, F.uz * 2.2, 7.6, 9.2], [F.ux * 0.6 + F.tx * 3.8, F.uz * 0.6 + F.tz * 3.8, 5.0, 5.6], [F.ux * 1.4 - F.tx * 3.6, F.uz * 1.4 - F.tz * 3.6, 4.8, 4.6]],
      portals: [],
      seed: 131,
    };
    if (ring) spec.portals = findPortals(spec, ring.samples.map((p) => [p.x - mcx, p.z - mcz] as [number, number]), true, ROAD_WIDTH + 2 * ROAD_WALK + 0.5, 2.7);
    this.spawn(this.renderer.addMesh(buildTunnelMountain(spec), 'eco-mountain'), mcx, 0, mcz);
    this.keepouts.push({ x: mcx, z: mcz, r: spec.radius + 0.8 });
    this.mountains.push({ x: mcx, z: mcz, rot: 0, spec });
    const inMountain = (x: number, z: number): boolean => insideMountain(spec, x - mcx, z - mcz, 0.9);
    // a ranger lodge by the roundabout, a sign and a lamp at the gate
    const lodge = this.meshes['cottage_b'];
    if (lodge) {
      const b = lodge.bounds;
      const at = this.fitAround(F, [b.min[0] - 0.3, b.max[0] + 0.3, b.min[2] - 0.3, b.max[2] + 0.6], F.outer + b.max[2] + 0.5, F.outer + 6, inMountain);
      if (at) this.house('cottage_b', at[0], at[1], at[2], 0.95);
    }
    // the animals: deer, foxes and rabbits wandering the reserve between the trees
    const I = this.isl;
    const free = (x: number, z: number): boolean => !!this.islandAt(x, z, 1.4) && !NET.paved(x, z, 0.7) && !inMountain(x, z) && !this.footprints.some((f) => inBox(f, x, z, 0.4));
    const rnd = mulberry32(1311);
    const herd: { e: Entity; speed: number; hop: number }[] = [];
    for (const [id, n, speed, hop, sc] of [['deer_a', 5, 0.55, 0, 0.9], ['fox_a', 3, 0.7, 0, 1.0], ['rabbit_a', 6, 0.9, 0.12, 1.1]] as [string, number, number, number, number][]) {
      const mesh = this.meshIds.get(id);
      if (mesh === undefined) continue;
      for (let k = 0, tries = 0; k < n && tries < 80; tries++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * (I.radius - 2.5);
        const x = I.cx + Math.cos(a) * d;
        const z = I.cz + Math.sin(a) * d;
        if (!free(x, z)) continue;
        herd.push({ e: this.spawn(mesh, x, this.walkHeight(x, z), z, rnd() * Math.PI * 2, sc), speed, hop });
        k++;
      }
    }
    this.wildlife(herd, free, I.cx, I.cz, I.radius - 2.5, 1312);
    // pines climb the lower slopes of the mountain (never over a portal), so it reads as a wooded massif
    const pines = ['pine_a', 'pine_b', 'spruce_a', 'pine_c'].map((id) => this.meshIds.get(id)).filter((v): v is number => v !== undefined);
    const snowLine = spec.wall + Math.max(...spec.peaks.map((p) => p[3])) * 0.5;
    const trnd = mulberry32(1317);
    const slope: [number, number][] = [];
    for (let k = 0, made = 0; k < 220 && made < 26 && pines.length; k++) {
      const a = trnd() * Math.PI * 2;
      const f = 0.32 + trnd() * 0.48;
      const lx = Math.cos(a) * spec.radius * 0.84 * f;
      const lz = Math.sin(a) * spec.radius * 0.84 * f;
      if (spec.portals.some((p) => Math.hypot(lx - p.x, lz - p.z) < 3.2)) continue;
      const h = mountainHeight(spec, lx, lz);
      if (h > snowLine - 0.6 || h < spec.wall + 0.3) continue;
      // two trunks never grow from one spot (they read as a doubled tree)
      if (slope.some(([px, pz]) => Math.hypot(px - lx, pz - lz) < 1.0)) continue;
      slope.push([lx, lz]);
      this.spawn(pines[Math.floor(trnd() * pines.length)]!, mcx + lx, h - 0.15, mcz + lz, trnd() * 6.28, (0.55 + trnd() * 0.3) * TREE_SCALE, 0.3, trnd(), foliageTint(trnd));
      made++;
    }
    // a ranger lookout tower on open ground, lit at the top, and a carved reserve sign at the gate
    const nearMountain = (px: number, pz: number): number => -Math.abs(Math.hypot(px - mcx, pz - mcz) - 12) * 0.3;
    const tower = this.fitAround(F, [-1.5, 1.5, -1.5, 1.5], F.outer + 5, F.outer + 15, inMountain, nearMountain);
    if (tower) {
      const [tx, tz, trot] = tower;
      const ty = this.walkHeight(tx, tz);
      this.spawn(this.renderer.addMesh(buildLookoutTower(), 'eco-lookout'), tx, ty, tz, trot, 1);
      this.footprints.push({ x: tx, z: tz, rot: trot, minX: -1.4, maxX: 1.4, minZ: -1.4, maxZ: 1.5 });
      this.keepouts.push({ x: tx, z: tz, r: 2 });
      this.light(tx, ty + 5.9, tz, 3.6, 1.2, 0.04);
      this.tall.push({ x: tx, z: tz, top: ty + 7.3, r: 1.6 });
      S.lookout = [tx, tz];
    }
    const signAt = this.fitAround(F, [-0.8, 0.8, -0.2, 0.3], F.outer + 0.6, F.outer + 3, (x, z) => inMountain(x, z) || this.inDoorZone(x, z));
    if (signAt) this.spawn(this.renderer.addMesh(buildReserveSign(), 'eco-sign'), signAt[0], this.walkHeight(signAt[0], signAt[1]), signAt[1], signAt[2]);
  }

  /** Wild animals stroll between random spots, stop to graze or look about, and stroll on; rabbits hop. */
  private wildlife(animals: { e: Entity; speed: number; hop: number }[], free: (x: number, z: number) => boolean, cx: number, cz: number, r: number, seed: number): void {
    const rnd = mulberry32(seed);
    const T = this.c.Transform;
    const st = animals.map(() => ({ tx: 0, tz: 0, wait: rnd() * 5, phase: rnd() * 6 }));
    const pick = (k: number): void => {
      const s = st[k]!;
      const i = entityIndex(animals[k]!.e);
      for (let tries = 0; tries < 12; tries++) {
        // mostly short hops from where it stands, sometimes a longer walk across the reserve
        const far = rnd() < 0.3;
        const a = rnd() * Math.PI * 2;
        const d = far ? Math.sqrt(rnd()) * r : 1.5 + rnd() * 3;
        const x = far ? cx + Math.cos(a) * d : T.x[i]! + Math.cos(a) * d;
        const z = far ? cz + Math.sin(a) * d : T.z[i]! + Math.sin(a) * d;
        if (free(x, z)) {
          s.tx = x;
          s.tz = z;
          return;
        }
      }
      s.tx = T.x[i]!;
      s.tz = T.z[i]!;
    };
    this.tickers.push((dt, _t, reducedMotion) => {
      animals.forEach((A, k) => {
        const i = entityIndex(A.e);
        const s = st[k]!;
        const x = T.x[i]!;
        const z = T.z[i]!;
        let lift = 0;
        if (s.wait > 0) {
          s.wait -= dt;
          if (s.wait <= 0) pick(k);
        } else {
          const dx = s.tx - x;
          const dz = s.tz - z;
          const d = Math.hypot(dx, dz);
          if (d < 0.1) s.wait = 2 + rnd() * 7;
          else {
            const want = Math.atan2(dx, dz);
            let dr = want - T.rotY[i]!;
            dr -= Math.round(dr / (Math.PI * 2)) * Math.PI * 2;
            T.rotY[i] = T.rotY[i]! + Math.sign(dr) * Math.min(Math.abs(dr), 2.4 * dt);
            const v = Math.abs(dr) < 0.5 ? A.speed * (reducedMotion ? 0.5 : 1) : 0.04;
            const step = Math.min(d, v * dt);
            const nx = x + Math.sin(T.rotY[i]!) * step;
            const nz = z + Math.cos(T.rotY[i]!) * step;
            if (!free(nx, nz)) s.wait = 0.4;
            else {
              T.x[i] = nx;
              T.z[i] = nz;
              s.phase += (step / (A.hop > 0 ? 0.32 : 0.45)) * Math.PI;
              lift = Math.abs(Math.sin(s.phase)) * (A.hop > 0 ? A.hop : 0.025);
            }
          }
        }
        T.y[i] = this.walkHeight(T.x[i]!, T.z[i]!) + lift;
      });
    });
  }

  /** World-v3 tropical island: sand, a turquoise lagoon, palms, a tiki bar and parasols; no snow falls here. */
  private layoutTropicalIsland(): void {
    const I = this.isl;
    const S = this.islandSpots.tropical!;
    const F = this.ringFrame('tropical');
    const lx = I.cx + LAGOON.cx;
    const lz = I.cz + LAGOON.cz;
    S.hub = [lx, lz];
    const c = Math.cos(LAGOON.rot);
    const sn = Math.sin(LAGOON.rot);
    const lagoon = (x: number, z: number, pad: number): number => {
      const dx = x - lx;
      const dz = z - lz;
      const along = (dx * c + dz * sn) / (LAGOON.rx + pad);
      const across = (-dx * sn + dz * c) / (LAGOON.rz + pad);
      return Math.hypot(along, across);
    };
    const wet = (x: number, z: number): boolean => lagoon(x, z, 0.6) < 1;
    // the tiki bar by the lagoon, facing the roundabout and the camera
    const hut = this.meshes['beachhut_a'];
    if (hut) {
      const b = hut.bounds;
      const at = this.fitAround(F, [b.min[0] - 0.2, b.max[0] + 0.2, b.min[2] - 0.2, b.max[2] + 0.4], F.outer + b.max[2] + 0.4, F.outer + 8, wet, (x, z) => -Math.abs(lagoon(x, z, 0) - 1.6) * 0.6);
      if (at) this.placeWithSockets('beachhut_a', at[0], at[1], at[2], 1, { lightRadius: 2.6, lightIntensity: 1.3, hex: '#FFB86B', flicker: 0.15 }, 0);
    }
    const rnd = mulberry32(1511);
    const sandFree = (x: number, z: number, pad: number): boolean =>
      !!this.islandAt(x, z, 1.0) && !NET.paved(x, z, 0.8) && lagoon(x, z, pad) >= 1 && !this.footprints.some((f) => inBox(f, x, z, 0.5)) && !this.keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.r * 0.7);
    // parasols on the lagoon shore (the side the camera sees), loungers turned to the water
    let parasols = 0;
    for (let k = 0; k < 24 && parasols < 3; k++) {
      const a = LAGOON.rot + (k / 24) * Math.PI * 2;
      const ex = Math.cos(a) * LAGOON.rx * 1.32;
      const ez = Math.sin(a) * LAGOON.rz * 1.55;
      const x = lx + ex * c - ez * sn;
      const z = lz + ex * sn + ez * c;
      if ((x - lx + z - lz) < 0 || !sandFree(x, z, 1.1)) continue;
      if (!this.rectFree(x, z, 0, -1.3, 1.3, -1.3, 1.3)) continue;
      this.place('parasol_a', x, z, Math.atan2(x - lx, z - lz), 0.9);
      this.keepouts.push({ x, z, r: 1.6 });
      parasols++;
    }
    // palms: a fringe round the lagoon and groves along the shore of the island
    const palms: [number, number, number][] = [];
    for (let k = 0, made = 0; k < 120 && made < 26; k++) {
      let x: number;
      let z: number;
      if (made < 10) {
        const a = rnd() * Math.PI * 2;
        const f = 1.3 + rnd() * 0.5;
        const ex = Math.cos(a) * LAGOON.rx * f;
        const ez = Math.sin(a) * LAGOON.rz * f;
        x = lx + ex * c - ez * sn;
        z = lz + ex * sn + ez * c;
      } else {
        const a = rnd() * Math.PI * 2;
        const d = (I.radius - 2.2) * (0.62 + rnd() * 0.3);
        x = I.cx + Math.cos(a) * d;
        z = I.cz + Math.sin(a) * d;
      }
      if (!sandFree(x, z, 0.7) || Math.hypot(x - F.rx, z - F.rz) < F.outer + 0.8) continue;
      // a trunk keeps 0.45 m from the parasols and the bar, and off the Island Line station's stairs
      if (this.footprints.some((f) => inBox(f, x, z, 0.65)) || nearRail(x, z, 0.5)) continue;
      const ps = 0.85 + rnd() * 0.35;
      if (this.place(rnd() < 0.5 ? 'palm_a' : 'palm_b', x, z, rnd() * Math.PI * 2, ps, 0.25, rnd())) palms.push([x, z, ps]);
      this.keepouts.push({ x, z, r: 0.9 });
      made++;
    }
    for (let k = 0; k < 5; k++) {
      const a = rnd() * Math.PI * 2;
      const ex = Math.cos(a) * LAGOON.rx * 1.08;
      const ez = Math.sin(a) * LAGOON.rz * 1.12;
      const x = lx + ex * c - ez * sn;
      const z = lz + ex * sn + ez * c;
      const fits = this.islandAt(x, z, 1) && !NET.paved(x, z, 0.6) && !nearRail(x, z, 0.5) && !this.footprints.some((f) => inBox(f, x, z, 0.65));
      if (fits) this.place(k % 2 ? 'palm_b' : 'palm_a', x, z, rnd() * 6, 0.7 + rnd() * 0.25, 0.25, rnd());
    }
    // a tall palm crowns the roundabout island
    this.place('palm_a', F.rx, F.rz, 0.7, 1.25, 0.25, 0.4);
    this.beachNight(lx, lz, c, sn, sandFree, palms);
  }

  /**
   * A summer night on the tropical island: tiki torches ring the glowing lagoon, string lights hang between palms, a
   * bonfire circle on the sand, a sandcastle, and sea turtles (some swimming at the surface, one resting on the beach).
   */
  private beachNight(lx: number, lz: number, c: number, sn: number, sandFree: (x: number, z: number, pad: number) => boolean, palms: [number, number, number][]): void {
    const S = this.islandSpots.tropical!;
    const rnd = mulberry32(1533);
    const onEllipse = (a: number, fx: number, fz: number): [number, number] => {
      const ex = Math.cos(a) * LAGOON.rx * fx;
      const ez = Math.sin(a) * LAGOON.rz * fz;
      return [lx + ex * c - ez * sn, lz + ex * sn + ez * c];
    };
    // torches round the lagoon, mostly on the camera side
    const torch = this.renderer.addMesh(buildTikiTorch(), 'tiki-torch');
    let torches = 0;
    for (let k = 0; k < 18 && torches < 9; k++) {
      const [x, z] = onEllipse(LAGOON.rot + (k / 18) * Math.PI * 2, 1.2, 1.3);
      if (!sandFree(x, z, 0.4) || this.footprints.some((f) => inBox(f, x, z, 0.4))) continue;
      const y = this.walkHeight(x, z);
      this.spawn(torch, x, y, z, rnd() * 6, 1);
      this.light(x, y + 2.1, z, 2.6, 1.1, 0.25, FIRE_HEX);
      this.colliders.push({ x, z, r: 0.15 });
      torches++;
    }
    // string lights between neighbouring palms (trunks at about 2.3 m)
    const sb = new MeshBuilder();
    const used = new Set<number>();
    const bulbs = ['#FFE1A2', '#F6B85D', '#FF8F7A', '#9FE6B4', '#FFE1A2'].map(hexToRgb8);
    let strands = 0;
    for (let i = 0; i < palms.length && strands < 7; i++) {
      if (used.has(i)) continue;
      const [ax, az, as] = palms[i]!;
      let best = -1;
      let bestD = Infinity;
      for (let j = 0; j < palms.length; j++) {
        if (j === i || used.has(j)) continue;
        const d = Math.hypot(palms[j]![0] - ax, palms[j]![1] - az);
        if (d > 2.4 && d < 5.2 && d < bestD) {
          best = j;
          bestD = d;
        }
      }
      if (best < 0) continue;
      const [bx, bz, bs] = palms[best]!;
      used.add(i);
      used.add(best);
      stringLights(sb, [ax, this.walkHeight(ax, az) + 2.2 * as, az], [bx, this.walkHeight(bx, bz) + 2.2 * bs, bz], 0.35, Math.round(bestD * 2.2), bulbs, hexToRgb8('#3A3A40'), 4.5, 0.085);
      strands++;
    }
    if (strands) this.spawn(this.renderer.addMesh(sb.build(), 'tropical-string-lights'), 0, 0, 0);
    // bonfire circle with log seats on open sand
    const I = this.isl;
    for (let k = 0; k < 40; k++) {
      const a = rnd() * Math.PI * 2;
      const d = (I.radius - 4) * (0.35 + rnd() * 0.55);
      const x = I.cx + Math.cos(a) * d;
      const z = I.cz + Math.sin(a) * d;
      if (!sandFree(x, z, 1.6) || !this.rectFree(x, z, 0, -2.2, 2.2, -2.2, 2.2)) continue;
      this.placeWithSockets('campfire_a', x, z, 0, 1, { lightRadius: 3.6, lightIntensity: 1.5, hex: FIRE_HEX, flicker: 0.3 }, 0);
      // three logs round it; the beach-goers sit on them (life.ts)
      this.logCircle('tropical', x, z, 3, 1533);
      this.keepouts.push({ x, z, r: 2.4 });
      S.bonfire = [x, z];
      break;
    }
    // a sandcastle near the water's edge
    const castle = this.renderer.addMesh(buildSandcastle(), 'sandcastle');
    for (let k = 0; k < 24; k++) {
      const [x, z] = onEllipse(rnd() * Math.PI * 2, 1.12 + rnd() * 0.12, 1.2 + rnd() * 0.15);
      if (!sandFree(x, z, 0.3) || this.footprints.some((f) => inBox(f, x, z, 0.7))) continue;
      // clear of the palm trunks and the torches round the lagoon, and of the roundabout's sidewalk
      if (this.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1.1) || NET.paved(x, z, 1.3)) continue;
      this.spawn(castle, x, this.walkHeight(x, z) - 0.02, z, rnd() * 6, 0.9);
      this.colliders.push({ x, z, r: 0.75 });
      break;
    }
    // sea turtles: three glide round the lagoon at the surface, one rests on the sand
    const turtle = this.renderer.addMesh(buildTurtle(), 'turtle');
    const T = this.c.Transform;
    const waterY = -LAGOON.depth + 0.16 - 0.2;
    const swimmers = [0, 2.1, 4.2].map((ph, k) => ({ ph, f: 0.45 + k * 0.13, speed: (k % 2 ? -1 : 1) * (0.045 + k * 0.01), e: this.spawn(turtle, lx, waterY, lz, 0, 1.6) }));
    this.tickers.push((_dt, time, reducedMotion) => {
      for (const t of swimmers) {
        const a = t.ph + time * t.speed * (reducedMotion ? 0.5 : 1);
        const [x, z] = onEllipse(a, t.f, t.f);
        const [nx, nz] = onEllipse(a + 0.05 * Math.sign(t.speed), t.f, t.f);
        const i = entityIndex(t.e);
        T.x[i] = x;
        T.z[i] = z;
        T.y[i] = waterY + Math.sin(time * 0.8 + t.ph) * 0.02;
        T.rotY[i] = Math.atan2(nx - x, nz - z);
      }
    });
    for (let k = 0; k < 20; k++) {
      const [x, z] = onEllipse(rnd() * Math.PI * 2, 1.15, 1.25);
      if (!sandFree(x, z, 0.3)) continue;
      this.spawn(turtle, x, this.walkHeight(x, z), z, Math.atan2(lx - x, lz - z), 1.4);
      break;
    }
  }

  /**
   * The railway runs through a mountain at the back of the main island (owner: a tunnel scene for the train): picks the
   * bearing clear of every level crossing and the station, and opens a portal where each end of the double track runs in.
   */
  private railTunnel(): void {
    const N = RAIL_ROUTE.length;
    const avoid = [...railCrossings().map(([x, z]) => Math.atan2(z, x)), Math.atan2(RAIL_STATION.z, RAIL_STATION.x)];
    const gapTo = (a: number): number => Math.min(...avoid.map((b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))));
    let best = -1;
    let bestGap = 0;
    for (let deg = 240; deg <= 310; deg += 2) {
      const a = (deg * Math.PI) / 180;
      const g = gapTo(a);
      if (g > bestGap) {
        bestGap = g;
        best = a;
      }
    }
    if (best < 0 || bestGap < (13 * Math.PI) / 180) return;
    const i = ((Math.round((best / (Math.PI * 2)) * N) % N) + N) % N;
    const mid = (k: number): [number, number] => {
      const o = RAIL_ROUTE[(k + N) % N]!;
      const n = RAIL_ROUTE_INNER[(k + N) % N]!;
      return [(o[0] + n[0]) / 2, (o[1] + n[1]) / 2];
    };
    const [cx, cz] = mid(i);
    const [ax, az] = mid(i - 2);
    const [bx, bz] = mid(i + 2);
    const tl = Math.hypot(bx - ax, bz - az) || 1;
    const rot = Math.atan2(-(bz - az) / tl, (bx - ax) / tl);
    const spec: MountainSpec = { radius: 5.2, wall: 2.6, stretch: 1.45, peaks: [[0, 1.2, 6.4, 5.6], [-4.2, 0.4, 3.8, 3.4], [4.4, 1.6, 3.6, 3.9]], portals: [], seed: 77 };
    const line = Array.from({ length: N }, (_, k) => {
      const [x, z] = mid(k);
      return rotate(x - cx, z - cz, -rot);
    });
    spec.portals = findPortals(spec, line, true, 4.9, 2.5);
    this.spawn(this.renderer.addMesh(buildTunnelMountain(spec), 'rail-mountain'), cx, 0, cz, rot);
    this.keepouts.push({ x: cx, z: cz, r: spec.radius * (spec.stretch ?? 1) + 1.2 });
    this.mountains.push({ x: cx, z: cz, rot, spec });
  }

  /** Island Line stations for the commuters (platform frame, stairs, linger spots near the foot). */
  readonly lineStations: CommuterStation[] = [];

  /**
   * The Island Line (rail/islandLine.ts): the viaduct with its piers (colliders on the ground), the elevated track,
   * and a station on each island with lit canopies and stairs; nothing is laid out under it afterwards (nearRail).
   */
  private islandLine(): void {
    const ground = (x: number, z: number): number | null => (this.islandAt(x, z, 0.2) ? this.walkHeight(x, z) : null);
    const clear = (x: number, z: number): boolean => !NET.paved(x, z, 0.45) && !NET.onJunctionAsphalt(x, z) && !this.onSpan(x, z, 1.5) && !nearGroundRail(x, z, 0.7) && !inLineStation(x, z, 0.5);
    const { mesh, piers } = buildViaduct(ground, clear);
    this.spawn(this.renderer.addMesh(mesh, 'island-line-viaduct'), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
    for (const [x, z] of piers) this.colliders.push({ x, z, r: 0.55 });
    this.spawn(this.renderer.addMesh(buildRailTrack(ISLAND_LINE.points as [number, number][], true), 'island-line-track'), 0, LINE_Y, 0, 0, 1, 0, 0, 0xffffffff, true);
    const edge = DECK_HALF + PLATFORM_W;
    for (const st of ISLAND_LINE.stations) {
      const footY = this.walkHeight(st.foot[0], st.foot[1]);
      const rot = Math.atan2(-st.tz, st.tx);
      this.spawn(this.renderer.addMesh(buildLineStation(footY), `line-station-${st.island}`), st.x, LINE_Y, st.z, rot);
      // canopy lamps and the lamp at the foot of the stairs
      for (const u of [-3, 3]) this.light(st.x + st.tx * u + st.nx * (DECK_HALF + PLATFORM_W / 2), LINE_Y + 2.3, st.z + st.tz * u + st.nz * (DECK_HALF + PLATFORM_W / 2), 4.2, 1.1, 0.03);
      this.light(st.foot[0], footY + 2.2, st.foot[1], 3, 0.9, 0.04);
      // the stairs on the ground: walk round them; the landing stays clear
      const su = PLATFORM_HALF - 0.8;
      this.footprints.push({ x: st.x, z: st.z, rot, minX: su - 0.9, maxX: su + 0.9, minZ: edge - 0.3, maxZ: edge + 6.6 - 0.9 });
      this.keepouts.push({ x: st.foot[0], z: st.foot[1], r: 2.4 });
      // linger spots round the foot, each in a straight walkable line from it. The line test starts clear of the
      // stairs: the foot itself lies in the station's footprint, so testing from t = 0 failed every spot and all the
      // commuters of a station stood stacked on the one fallback point (they looked like duplicated villagers)
      const spots: [number, number][] = [];
      for (let k = 0; k < 24 && spots.length < 6; k += 1) {
        const a = (k / 24) * Math.PI * 2;
        const d = 2.6 + (k % 3) * 1.6;
        const x = st.foot[0] + Math.cos(a) * d;
        const z = st.foot[1] + Math.sin(a) * d;
        let ok = !!this.islandAt(x, z, 0.8) && !NET.paved(x, z, 0.7) && !spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 1.2);
        for (let t = 0.3; ok && t <= 1; t += 0.07) {
          const px = st.foot[0] + (x - st.foot[0]) * t;
          const pz = st.foot[1] + (z - st.foot[1]) * t;
          ok = !NET.paved(px, pz, 0.2) && !NET.onJunctionAsphalt(px, pz) && !inLineStation(px, pz, 0.1) && !piers.some(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 0.8);
        }
        if (ok) spots.push([x, z]);
      }
      this.lineStations.push({
        id: st.id, x: st.x, z: st.z, ux: st.tx, uz: st.tz, nx: st.nx, nz: st.nz, edge: DECK_HALF,
        floorY: LINE_Y + PLATFORM_TOP, top: st.top, foot: st.foot, footY,
        // no clear spot at all: a ring round the foot rather than the foot itself, so nobody stacks
        spots: spots.length ? spots : [0, 1, 2].map((k): [number, number] => [st.foot[0] + Math.cos(k * 2.1) * 1.4, st.foot[1] + Math.sin(k * 2.1) * 1.4]),
      });
      this.islandSpots[st.island] ??= {};
      this.islandSpots[st.island]!.lineStation = st.foot;
    }
  }

  /** A gravel path of flat stepping stones along a polyline (two staggered rows). */
  private stonePath(pts: [number, number][], seed: number): void {
    this.gravel.push(pts);
    const rnd = mulberry32(seed);
    const stones: [number, number, number, number][] = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, az] = pts[k]!;
      const [bx, bz] = pts[k + 1]!;
      const L = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / (L || 1);
      const nz = (bx - ax) / (L || 1);
      for (let t = 0; t < L; t += 0.42) {
        const side = (Math.round(t / 0.42) % 2 === 0 ? 1 : -1) * 0.2;
        const x = ax + ((bx - ax) * t) / L + nx * (side + (rnd() - 0.5) * 0.08);
        const z = az + ((bz - az) * t) / L + nz * (side + (rnd() - 0.5) * 0.08);
        if (NET.paved(x, z, 0.05)) continue;
        stones.push([x, this.walkHeight(x, z) + 0.015, z, 0.15 + rnd() * 0.06]);
      }
    }
    if (stones.length) this.spawn(this.renderer.addMesh(buildStones(stones, seed), `stones-${seed}`), 0, 0, 0, 0, 1, 0, 0, 0xffffffff, true);
  }

  // ------------------------------------------------------------------------------------------ roads furniture, lots, trees
  /** Street lamps on the verge every ~8 units, alternating sides; never on bridges or at junctions. */
  private streetLamps(): void {
    for (const r of NET.roads) {
      const legacyLocal = r.spec.id.startsWith('ring_') && LEGACY_ISLANDS.some((id) => r.spec.id === `ring_${id}`);
      if (legacyLocal) continue;
      const hw = r.half + r.spec.walk + 0.3;
      let side = 1;
      const step = r.spec.id === 'ring' ? 5.2 : 8;
      for (let s = 2; s < r.length - 1; s += step) {
        const p = r.at(s);
        const x = p.x - p.tz * hw * side;
        const z = p.z + p.tx * hw * side;
        side = -side;
        if (this.onSpan(x, z, 1.5) || NET.paved(x, z, 0.15) || !this.islandAt(x, z, 1.2)) continue;
        // never inside a tunnel mountain (the eco road runs through one)
        if (inAnyMountain(this.mountains, x, z, 0.5)) continue;
        if (this.keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.r * 0.6)) continue;
        if (this.footprints.some((f) => inBox(f, x, z, 0.3))) continue;
        if (this.audience.some((a) => Math.hypot(a.x - x, a.z - z) < 1.6)) continue;
        this.lamp(x, z);
      }
    }
  }

  /** Houses along the roads (fronts to the street), skipping lots that would show their backs to the camera. */
  private houseLots(): void {
    const kinds: Partial<Record<IslandKind, string[]>> = {
      main: ['cottage_golden', 'bluecottage_a', 'cottage_b', 'tudor_a', 'cottage_golden', 'bakery_a', 'bluecottage_a', 'postoffice_a'],
      market: ['bakery_a', 'toyshop_a', 'bluecottage_a', 'postoffice_a'],
      hamlet: ['cottage_golden', 'bluecottage_a', 'cottage_b', 'tudor_a'],
      lake: ['cottage_b', 'bluecottage_a'],
      forest: ['cottage_b'],
      farm: ['cottage_golden'],
      workshop: ['cottage_golden', 'bluecottage_a'],
    };
    // the lively pass: a few more homes wherever the satellite streets still have free lots
    const limit: Partial<Record<IslandKind, number>> = { main: 80, market: 6, hamlet: 8, lake: 3, forest: 2, farm: 2, workshop: 2 };
    const count: Partial<Record<IslandKind, number>> = {};
    const rnd = mulberry32(2718);
    for (const r of NET.roads) {
      for (const side of [1, -1]) {
        let s = 1.5;
        while (s < r.length - 1.5) {
          const p = r.at(s);
          const isl = this.islandAt(p.x, p.z, 3);
          const list = isl ? kinds[isl.id] : undefined;
          if (!isl || !list || (count[isl.id] ?? 0) >= (limit[isl.id] ?? 0)) {
            s += 1.5;
            continue;
          }
          const id = list[Math.floor(rnd() * list.length)]!;
          const mesh = this.meshes[id];
          if (!mesh) {
            s += 1.5;
            continue;
          }
          const scale = 0.9 + rnd() * 0.12;
          const front = mesh.bounds.max[2] * scale * HOUSE_SCALE;
          const width = (mesh.bounds.max[0] - mesh.bounds.min[0]) * scale * HOUSE_SCALE;
          // normal pointing away from the road on this side; the house front faces back towards the road
          const nx = -p.tz * side;
          const nz = p.tx * side;
          // uneven setbacks, an occasional garden gap and a slight turn so the street doesn't read stamped
          if (isl.id === 'main' && rnd() < 0.16) {
            s += 3 + rnd() * 4;
            continue;
          }
          const off = r.half + r.spec.walk + 0.9 + front + (isl.id === 'main' ? rnd() * 1.6 : rnd() * 0.4);
          const x = p.x + nx * off;
          const z = p.z + nz * off;
          const rot = Math.atan2(-nx, -nz) + (rnd() - 0.5) * 0.14;
          const camDot = (-nx - nz) * Math.SQRT1_2;
          if (camDot < -0.45 || !this.lotFree(id, x, z, rot, scale * HOUSE_SCALE)) {
            s += 1.2;
            continue;
          }
          this.isl = isl;
          this.house(id, x, z, rot, scale);
          count[isl.id] = (count[isl.id] ?? 0) + 1;
          s += width + 1.4 + rnd() * 1.2;
        }
      }
    }
    this.isl = islandById('main');
  }

  /** A building footprint fits: on the island, off every road, clear of other footprints and keepouts. */
  private lotFree(id: string, x: number, z: number, rot: number, scale: number): boolean {
    const m = this.meshes[id];
    if (!m) return false;
    const b = m.bounds;
    const box: Footprint = { x, z, rot, minX: b.min[0] * scale - 0.3, maxX: b.max[0] * scale + 0.3, minZ: b.min[2] * scale - 0.3, maxZ: b.max[2] * scale + 0.3 };
    // posts, light poles, snowmen, sleds and trees laid out earlier stay outside the walls
    if (this.solids.some((s) => inBox(box, s.x, s.z, s.r)) || this.colliders.some((c) => inBox(box, c.x, c.z, c.r + 0.3))) return false;
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 4; j++) {
        const lx = box.minX + ((box.maxX - box.minX) * i) / 4;
        const lz = box.minZ + ((box.maxZ - box.minZ) * j) / 4;
        const [ox, oz] = rotate(lx, lz, rot);
        const wx = x + ox;
        const wz = z + oz;
        if (!this.islandAt(wx, wz, 1.6) || NET.paved(wx, wz, 0.2) || this.onSpan(wx, wz, 1) || nearRail(wx, wz, 0.5)) return false;
        if (Math.hypot(wx, wz) < PLAZA_R + 0.5) return false;
        if (this.keepouts.some((k) => Math.hypot(wx - k.x, wz - k.z) < k.r * 0.85)) return false;
        if (this.footprints.some((f) => inBox(f, wx, wz, 0.4))) return false;
        for (const p of this.plazas) if (Math.abs(wx - p.x) < p.half + 0.4 && Math.abs(wz - p.z) < p.half + 0.4) return false;
      }
    }
    return true;
  }

  /** Avenue trees on the verges of the planned local rings and main avenues. */
  private avenueTrees(): void {
    const rnd = mulberry32(99);
    for (const id of ['boulevard', 'avenueWest', 'avenueEast', ...LEGACY_ISLANDS.map((island) => `ring_${island}`)]) {
      const r = NET.road(id);
      if (!r) continue;
      const off = r.half + r.spec.walk + 0.85;
      // each street gets its own mix (owner: identical trees everywhere looked spammed)
      const mixes: Record<string, string[]> = {
        boulevard: ['roundtree_a', 'birch_a', 'roundtree_b', 'topiary_a', 'poplar_a'],
        avenueFront: ['topiary_a', 'roundtree_a'], avenueWest: ['birch_a', 'holly_a'], avenueEast: ['roundtree_b', 'poplar_a'],
      };
      const mix = mixes[id] ?? ['roundtree_a'];
      for (const side of [1, -1]) {
        for (let s = 1 + (side > 0 ? 0 : 1.7) + rnd() * 2; s < r.length; s += 2.8 + rnd() * 3.4) {
          if (rnd() < 0.22) continue;
          const p = r.at(s);
          const x = p.x - p.tz * off * side;
          const z = p.z + p.tx * off * side;
          const isl = this.islandAt(x, z, 1.4);
          if (!isl || !['main', 'market', 'hamlet', 'farm'].includes(isl.id)) continue;
          if (this.onSpan(x, z, 1.5) || NET.paved(x, z, 0.3) || this.blocked(x, z, 0.3, isl)) continue;
          // never in front of a door (docs/DECOR_RULES.md)
          if (this.footprints.some((f) => inBox(f, x, z, 0.6)) || this.inDoorZone(x, z)) continue;
          const kind = isl.id === 'farm' ? 'poplar_a' : mix[Math.floor(rnd() * mix.length)]!;
          this.isl = isl;
          this.place(kind, x, z, rnd() * 6.28, 0.45 + rnd() * 0.3, 0.25, rnd(), foliageTint(rnd));
          this.keepouts.push({ x, z, r: 0.6 });
        }
      }
    }
    this.isl = islandById('main');
  }

  /**
   * Trees in the free ground of an island: tall firs/spruce on the far side (-X-Z), lower pines, birches and
   * shrubs on the camera side so they never hide the village.
   */
  private rimForest(count: number, seed: number): void {
    const spec = this.isl;
    const T = TERRAINS[spec.id];
    const rnd = mulberry32(seed);
    const back = ['fir_a', 'fir_b', 'spruce_a', 'pine_c', 'pine_a', 'birch_a', 'fir_a', 'spruce_a', 'poplar_a'];
    const front = ['pine_b', 'shrub_a', 'shrub_b', 'birch_a', 'holly_a', 'roundtree_a', 'roundtree_b', 'topiary_a', 'pine_a'];
    let made = 0;
    // groves: trees gather round a few centres with clearings between (not an even sprinkle)
    const groves = Array.from({ length: spec.id === 'main' ? 26 : 6 }, () => {
      const a = rnd() * Math.PI * 2;
      return { a, rr: T.edgeRadius(a) - 1.5 - rnd() * (spec.id === 'main' ? 18 : 4), spread: 2 + rnd() * 4 };
    });
    for (let attempt = 0; attempt < count * 16 && made < count; attempt++) {
      const g = groves[Math.floor(rnd() * groves.length)]!;
      const gr = Math.sqrt(rnd()) * g.spread;
      const ga = rnd() * Math.PI * 2;
      const gx = Math.cos(g.a) * g.rr + Math.cos(ga) * gr;
      const gz = Math.sin(g.a) * g.rr + Math.sin(ga) * gr;
      const a = Math.atan2(gz, gx);
      const edge = T.edgeRadius(a);
      const rr = Math.min(Math.hypot(gx, gz), edge - 1.0);
      const lx = Math.cos(a) * rr;
      const lz = Math.sin(a) * rr;
      const x = lx + spec.cx;
      const z = lz + spec.cz;
      if (this.blocked(x, z, 0.45, spec) || NET.paved(x, z, 0.6)) continue;
      if (this.footprints.some((f) => inBox(f, x, z, 0.8))) continue;
      if (T.land.mesas.some((m) => Math.abs(Math.hypot(lx - m.cx, lz - m.cz) - T.land.mesaRadius(m, Math.atan2(lz - m.cz, lx - m.cx))) < 0.9)) continue;
      const near = (lx + lz) / Math.SQRT2 > 2;
      const kinds = near ? front : back;
      const kind = kinds[Math.floor(rnd() * kinds.length)]!;
      const sc = (near ? 0.55 + rnd() * 0.4 : 0.7 + rnd() * 0.6) * (rnd() < 0.08 ? 1.35 : 1);
      this.place(kind, x, z, rnd() * Math.PI * 2, sc, kind.startsWith('shrub') || kind.startsWith('holly') ? 0 : 0.3, rnd(), foliageTint(rnd));
      this.keepouts.push({ x, z, r: 0.55 * sc + 0.2 });
      made++;
    }
  }

  /** Seeded tree clusters; coordinates local to the island being laid out. */
  private plantClusters(clusters: Cluster[], seed: number): void {
    const spec = this.isl;
    const T = TERRAINS[spec.id];
    const rnd = mulberry32(seed);
    for (const cl of clusters) {
      let made = 0;
      for (let attempt = 0; attempt < 90 && made < cl.n; attempt++) {
        const a = rnd() * Math.PI * 2;
        const rr = Math.sqrt(rnd()) * cl.r;
        const lx = cl.x + Math.cos(a) * rr;
        const lz = cl.z + Math.sin(a) * rr;
        if (Math.hypot(lx, lz) > T.edgeRadius(Math.atan2(lz, lx)) - 1.0) continue;
        if (T.land.mesas.some((m) => Math.abs(Math.hypot(lx - m.cx, lz - m.cz) - T.land.mesaRadius(m, Math.atan2(lz - m.cz, lx - m.cx))) < 0.9)) continue;
        const x = lx + spec.cx;
        const z = lz + spec.cz;
        if (this.blocked(x, z, 0.4, spec) || NET.paved(x, z, 0.5)) continue;
        const kind = cl.kinds[Math.floor(rnd() * cl.kinds.length)]!;
        const s = cl.s[0] + rnd() * (cl.s[1] - cl.s[0]);
        const k = 0.88 + rnd() * 0.12;
        const tint = (Math.round(255 * k * (0.97 + rnd() * 0.03)) | (Math.round(255 * k) << 8) | (Math.round(255 * k * (0.96 + rnd() * 0.04)) << 16) | (255 << 24)) >>> 0;
        this.place(kind, x, z, rnd() * Math.PI * 2, s, kind.startsWith('birch') ? 0.4 : 0.3, rnd(), tint);
        this.keepouts.push({ x, z, r: 0.5 * s + 0.2 });
        made++;
      }
    }
  }

  // ------------------------------------------------------------------------------------------ dressing (dressing.ts)
  /** The scene's placement rules for the lively pass, as plain functions (dressing.ts never sees the private lists). */
  private dressKit(): DressKit {
    const houseCentres = new Set(this.houses.map((h) => `${h.x.toFixed(3)},${h.z.toFixed(3)}`));
    return {
      houses: this.houses,
      trees: this.treeSpots,
      setIsland: (id) => {
        this.isl = islandById(id);
        this.islandSpots[id] ??= {};
        this.islandSeats[id] ??= [];
      },
      free: (x, z, r, o) => this.dressFree(x, z, r, houseCentres, o),
      roadGap: (x, z) => {
        const d = NET.distances(x, z);
        let gap = Infinity;
        for (let i = 0; i < d.length; i++) gap = Math.min(gap, d[i]! - NET.roads[i]!.half - NET.roads[i]!.spec.walk);
        return gap;
      },
      pond: (x, z) => {
        const s = this.islandAt(x, z, -1);
        return s ? iceGap(s.id, x - s.cx, z - s.cz) : Infinity;
      },
      place: (id, x, z, rot, scale, sway = 0, tint = 0xffffffff) => {
        const e = this.place(id, x, z, rot, scale, sway, (x * 7.31 + z * 3.17) % 1, tint);
        if (e && (TREE_KINDS.test(id) || id.startsWith('palm'))) this.keepouts.push({ x, z, r: 0.5 * scale + 0.2 });
        return !!e;
      },
      lit: (id, x, z, rot, scale, light, keepout) => !!this.placeWithSockets(id, x, z, rot, scale, light, keepout),
      cover: (id, x, z, rot, scale, sway = 0) => {
        // Ground tufts are decorative, but a tuft should not visibly grow through a planted bush/tree base.
        if (/^(grass|fern|hellebore|heather|poinsettia)_/.test(id) && this.treeSpots.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 0.58)) return;
        const m = this.meshIds.get(id);
        if (m !== undefined) this.spawn(m, x, this.walkHeight(x, z), z, rot, scale, sway, (x * 3.7 + z * 1.3) % 1);
      },
      reserve: (x, z, r) => this.keepouts.push({ x, z, r }),
      house: (id, x, z, rot, scale) => {
        if (!this.house(id, x, z, rot, scale)) return false;
        const h = this.houses[this.houses.length - 1]!;
        houseCentres.add(`${h.x.toFixed(3)},${h.z.toFixed(3)}`);
        return true;
      },
      ponds: () =>
        ISLANDS.flatMap((s) => {
          const p = TERRAINS[s.id].layout.pond;
          return p ? [{ island: s.id, cx: s.cx + p.cx, cz: s.cz + p.cz, rx: p.rx, rz: p.rz }] : [];
        }),
      circle: (island, x, z, logs, seed) => this.logCircle(island, x, z, logs, seed),
      groves: (id, clusters, seed) => {
        this.isl = islandById(id);
        this.plantClusters(clusters, seed);
      },
      bench: (x, z, rot) => this.bench(x, z, rot),
      spot: (island, name, at) => {
        (this.islandSpots[island] ??= {})[name] = at;
      },
      spots: (island) => this.islandSpots[island] ?? {},
      // nothing the dressing lays out may stand inside a tunnel mountain
      fitAround: (island, ext, dMin, dMax, extra, prefer, turns) => {
        const F = this.ringFrame(island);
        const blocked = (x: number, z: number): boolean => inAnyMountain(this.mountains, x, z, 0.9) || (extra?.(x, z) ?? false);
        return this.fitAround(F, ext, F.outer + dMin, F.outer + dMax, blocked, prefer, turns);
      },
      rectFree: (x, z, rot, ext) => this.rectFree(x, z, rot, ...ext, (px, pz) => inAnyMountain(this.mountains, px, pz, 0.9)),
      mountain: (x, z, pad) => inAnyMountain(this.mountains, x, z, pad),
      walkHeight: (x, z) => this.walkHeight(x, z),
      inDoorZone: (x, z) => this.inDoorZone(x, z),
      meshReach: (id) => this.reach(id, 1),
    };
  }

  /**
   * Logs round a fire at (x, z) for a sitting circle (CampfireCircle in life.ts): each log seats two, facing the fire;
   * two standing spots between the logs.
   */
  private logCircle(island: IslandKind, x: number, z: number, logs: number, seed: number): void {
    const seats: Seat[] = [];
    const stands: { x: number; z: number; rotY: number }[] = [];
    const a0 = (seed % 7) * 0.4;
    for (let s = 0; s < logs; s++) {
      const a = a0 + (s * Math.PI * 2) / logs;
      const bx = x + Math.cos(a) * 1.6;
      const bz = z + Math.sin(a) * 1.6;
      const rot = facing(bx, bz, x, z);
      if (!this.place('logbench_a', bx, bz, rot, 0.9)) continue;
      for (const sx of [-0.33, 0.33]) {
        const [ox, oz] = rotate(sx, 0.02, rot);
        seats.push({ x: bx + ox, z: bz + oz, rotY: rot, seatY: this.walkHeight(bx, bz) + 0.42 * 0.9 });
      }
      const sa = a + Math.PI / logs;
      const sx2 = x + Math.cos(sa) * 2.2;
      const sz2 = z + Math.sin(sa) * 2.2;
      if (stands.length < 2 && this.walkable(sx2, sz2)) stands.push({ x: sx2, z: sz2, rotY: facing(sx2, sz2, x, z) });
    }
    if (seats.length) this.circles.push({ island, seats, stands });
  }

  /**
   * Clear ground for a round thing of radius r: on the land, off every road, sidewalk, junction corner, bridge,
   * railway and Island Line station, out of door zones, paths, ponds, stairs and plazas, and clear of every base laid
   * so far (footprints, trunks, posts, benches); keepouts too unless `keep` is false (house keepouts never count: a
   * garden grows right up to the walls).
   */
  private dressFree(x: number, z: number, r: number, houseCentres: Set<string>, o: FreeOpts = {}): boolean {
    const spec = this.islandAt(x, z, (o.inset ?? 0.8) + r);
    if (!spec) return false;
    if (Math.hypot(x, z) < PLAZA_R + 0.6 + r) return false;
    if (NET.paved(x, z, r + (o.road ?? 0.12)) || NET.onJunctionAsphalt(x, z)) return false;
    if (this.onSpan(x, z, r + 1) || nearRail(x, z, r + 0.2) || inAnyMountain(this.mountains, x, z, r + 0.6)) return false;
    // the whole base keeps out of every doorway, not just its centre
    const rim = (k: number): [number, number] => (k ? [x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r] : [x, z]);
    if (!o.door && [0, 1, 2, 3, 4, 5, 6, 7, 8].some((k) => this.inDoorZone(...rim(k)))) return false;
    const T = TERRAINS[spec.id];
    const lx = x - spec.cx;
    const lz = z - spec.cz;
    if (T.pathDistance(lx, lz) < (o.path ?? r + 0.35)) return false;
    if (iceGap(spec.id, lx, lz) < (o.pond ?? r + 0.35)) return false;
    if (T.land.stairHeight(lx, lz) !== null) return false;
    if (T.land.mesas.some((m) => Math.abs(Math.hypot(lx - m.cx, lz - m.cz) - T.land.mesaRadius(m, Math.atan2(lz - m.cz, lx - m.cx))) < 0.9 + r)) return false;
    for (const p of this.plazas) if (Math.abs(x - p.x) < p.half + r + 0.2 && Math.abs(z - p.z) < p.half + r + 0.2) return false;
    // (each list is scanned with a cheap axis test first: the dressing asks this thousands of times)
    const pad = r + (o.pad ?? 0.1);
    for (const f of this.footprints) {
      const reach = Math.max(-f.minX, f.maxX, -f.minZ, f.maxZ) * 1.42 + pad;
      if (Math.abs(x - f.x) < reach && Math.abs(z - f.z) < reach && inBox(f, x, z, pad)) return false;
    }
    const near = (cx: number, cz: number, d: number): boolean => Math.abs(cx - x) < d && Math.abs(cz - z) < d && Math.hypot(cx - x, cz - z) < d;
    if (this.colliders.some((c) => near(c.x, c.z, c.r + r + 0.08))) return false;
    if (this.solids.some((s) => near(s.x, s.z, s.r + r + 0.08))) return false;
    if (this.benchSpots.some(([bx, bz]) => near(bx, bz, 1.0 + r))) return false;
    if (this.lamps.some(([qx, qz]) => near(qx, qz, 0.35 + r))) return false;
    for (const k of this.keepouts) {
      if (o.open || (o.keep === false && k.r < 1.0)) continue;
      if (!near(k.x, k.z, k.r * (o.keep === false ? 1 : 0.85) + r * 0.5)) continue;
      if (houseCentres.has(`${k.x.toFixed(3)},${k.z.toFixed(3)}`)) continue;
      return false;
    }
    for (const g of this.gravel) {
      for (let i = 0; i + 1 < g.length; i++) {
        if (segDistance(x, z, g[i]![0], g[i]![1], g[i + 1]![0], g[i + 1]![1]) < r + 0.35) return false;
      }
    }
    return true;
  }

  // ------------------------------------------------------------------------------------------ helpers
  private blocked(x: number, z: number, margin: number, spec: IslandSpec = this.isl): boolean {
    if (this.onSpan(x, z, 1.2)) return true;
    if (nearRail(x, z, margin + 0.4)) return true;
    if (NET.paved(x, z, margin + 0.3)) return true;
    if (Math.hypot(x, z) < PLAZA_R + 0.4) return true;
    const T = TERRAINS[spec.id];
    const lx = x - spec.cx;
    const lz = z - spec.cz;
    if (T.pathDistance(lx, lz) < 0.8 + margin) return true;
    if (T.land.pondDistance(lx, lz) < 1.2) return true;
    if (T.land.stairHeight(lx, lz) !== null) return true;
    for (const p of this.plazas) if (Math.abs(x - p.x) < p.half + margin + 0.3 && Math.abs(z - p.z) < p.half + margin + 0.3) return true;
    for (const k of this.keepouts) {
      const d = k.r + margin;
      if (Math.abs(x - k.x) < d && Math.abs(z - k.z) < d && Math.hypot(x - k.x, z - k.z) < d) return true;
    }
    return false;
  }

  private pBench(x: number, z: number, tx: number, tz: number): void {
    // The local legacy rings are newly planned; a fixed authored bench can otherwise land on their new carriageway.
    if (NET.paved(x, z, 0.55) || NET.onJunctionAsphalt(x, z)) return;
    if (this.keepouts.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + 0.75)) return;
    if (this.footprints.some((f) => inBox(f, x, z, 0.45))) return;
    this.bench(x, z, facing(x, z, tx, tz));
  }

  private bench(x: number, z: number, rot: number, tree = false): void {
    this.place('bench_a', x, z, rot);
    this.benchSpots.push([x, z]);
    if (tree) {
      // a little lit fir beside the bench, a touch behind it (a cosy, cinematic corner)
      const [ox, oz] = rotate(1.25, -0.55, rot);
      if (!this.blocked(x + ox, z + oz, 0.2)) this.placeWithSockets('herotree_a', x + ox, z + oz, rot, 0.3, { lightRadius: 1.6, lightIntensity: 0.7 }, 0.8);
    }
    for (const sx of [-0.35, 0.35]) {
      const [ox, oz] = rotate(sx, 0.06, rot);
      const seat = { x: x + ox, z: z + oz, rotY: rot, seatY: this.walkHeight(x, z) + 0.48 };
      if (this.isl.id === 'main') this.seats.push(seat);
      else this.islandSeats[this.isl.id]!.push(seat);
    }
    this.keepouts.push({ x, z, r: 0.9 });
  }

  private fort(x: number, z: number, rot: number): void {
    if (NET.paved(x, z, 0.7) || NET.onJunctionAsphalt(x, z)) return;
    this.place('snowfort_a', x, z, rot);
    this.footprint('snowfort_a', x, z, rot, 1, 0.05);
  }

  /** A street lamp, unless another lamp already lights this spot (owner: one lamp per place, like real lighting). */
  private lamp(x: number, z: number): void {
    if (this.lamps.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < LAMP_SPACING)) return;
    if (this.audience.some((a) => Math.hypot(a.x - x, a.z - z) < 1.4)) return;
    if (this.inDoorZone(x, z) || nearRail(x, z, 0.4)) return;
    // never out on a junction's filleted corner asphalt (a lamp stood at a splitter nose)
    if (NET.paved(x, z, 0.4) || [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].some(([dx, dz]) => NET.onJunctionAsphalt(x + dx!, z + dz!))) return;
    // never on top of a fire, a stall, a bench or a tree trunk (owner: a lamp stood on the brazier)
    if (this.colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.6) || this.footprints.some((f) => inBox(f, x, z, 0.4))) return;
    this.lamps.push([x, z]);
    if (this.place('streetlamp_a', x, z, Math.PI / 4)) this.light(x, this.walkHeight(x, z) + 2.0, z, 2.8, 1.25, 0.05);
    this.keepouts.push({ x, z, r: 0.45 });
  }

  /** A little Christmas tree with presents round its foot, wherever the tree really ended up (or neither). */
  private treeWithGifts(x: number, z: number, rot: number, scale: number, light: { lightRadius: number; lightIntensity: number }, keepout: number, r: number, n: number, seed: number): void {
    const e = this.placeWithSockets('herotree_a', x, z, rot, scale, light, keepout);
    if (!e) return;
    const i = entityIndex(e);
    this.giftsAround(this.c.Transform.x[i]!, this.c.Transform.z[i]!, r, n, seed);
  }

  /**
   * The strip in front of a door (1.8 wide, 2.8 deep from the step) where nothing tall may stand: no lamp posts, sign
   * posts or light poles in front of a door (docs/DECOR_RULES.md).
   */
  private inDoorZone(x: number, z: number): boolean {
    for (const d of this.doors) {
      let fx = d.x - d.face[0];
      let fz = d.z - d.face[1];
      const l = Math.hypot(fx, fz) || 1;
      fx /= l;
      fz /= l;
      const along = (x - d.x) * fx + (z - d.z) * fz;
      const across = Math.abs(-(x - d.x) * fz + (z - d.z) * fx);
      if (along > -0.4 && along < 3.2 && across < 1.2) return true;
    }
    return false;
  }

  private giftsAround(x: number, z: number, r: number, n: number, seed: number): void {
    const rnd = mulberry32(seed);
    const ids = ['gift_a', 'gift_b', 'gift_c'];
    const heap: [number, number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
      const gx = x + Math.cos(a) * r * (0.8 + rnd() * 0.4);
      const gz = z + Math.sin(a) * r * (0.8 + rnd() * 0.4);
      const rot = rnd() * 6.28;
      const s = 0.7 + rnd() * 0.3;
      // boxes side by side, never one inside another
      if (heap.some(([hx, hz, hs]) => Math.hypot(hx - gx, hz - gz) < 0.36 * (hs + s))) continue;
      heap.push([gx, gz, s]);
      this.place(ids[i % 3]!, gx, gz, rot, s);
    }
  }

  /** A furrowed field, rotated so its rows run tangentially around the island centre. */
  private field([x, z]: [number, number], w: number, d: number, deg: number, seed: number): void {
    const rot = Math.PI / 2 - (deg * Math.PI) / 180;
    this.spawn(this.renderer.addMesh(buildField(w, d, seed), `field-${seed}`), x, this.walkHeight(x, z), z, rot);
    this.footprints.push({ x, z, rot, minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 });
    this.keepouts.push({ x, z, r: Math.hypot(w, d) / 2 + 0.3 });
    // a low hedge of shrubs along the near edge
    for (let t = -w / 2 + 0.5; t <= w / 2 - 0.4; t += 1.1) {
      const [fx, fz] = rotate(t, d / 2 + 0.45, rot);
      if (!NET.paved(x + fx, z + fz, 0.3)) this.place('shrub_a', x + fx, z + fz, t * 3, 0.55);
    }
  }

  /** Rows of small round fruit trees. */
  private orchard([x, z]: [number, number], rows: number, cols: number, deg: number): void {
    const rot = Math.PI / 2 - (deg * Math.PI) / 180;
    const rnd = mulberry32(Math.round(x * 13 + z * 7));
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const [ox, oz] = rotate((j - (cols - 1) / 2) * 1.5, (i - (rows - 1) / 2) * 1.5, rot);
        const px = x + ox;
        const pz = z + oz;
        if (!this.islandAt(px, pz, 1.2) || NET.paved(px, pz, 0.4)) continue;
        this.place(rnd() < 0.5 ? 'roundtree_a' : 'roundtree_b', px, pz, rnd() * 6.28, 0.5 + rnd() * 0.08, 0.2, rnd());
      }
    }
    this.keepouts.push({ x, z, r: Math.max(rows, cols) * 0.85 + 0.6 });
  }

  /**
   * Keep a placed thing off every carriageway and sidewalk: if its footprint touches one, slide it straight away
   * from the nearest road (up to 8 units, staying on the island); null when there is no room (skip it).
   */
  private offRoad(id: string, x: number, z: number, rot: number, scale: number): [number, number] | null {
    const m = this.meshes[id];
    if (!m) return [x, z];
    const b = m.bounds;
    const hits = (cx: number, cz: number): boolean => {
      for (let u = b.min[0] * scale; u <= b.max[0] * scale + 1e-6; u += Math.max(0.3, (b.max[0] - b.min[0]) * scale / 6)) {
        for (let v = b.min[2] * scale; v <= b.max[2] * scale + 1e-6; v += Math.max(0.3, (b.max[2] - b.min[2]) * scale / 6)) {
          const [ox, oz] = rotate(u, v, rot);
          // the curb returns' filleted asphalt is carriageway too (docs/DECOR_RULES.md)
          if (NET.paved(cx + ox, cz + oz, 0.12) || NET.onJunctionAsphalt(cx + ox, cz + oz) || this.onSpan(cx + ox, cz + oz, 0.4) || nearRail(cx + ox, cz + oz, 0.3)) return true;
        }
      }
      return false;
    };
    if (!hits(x, z)) return [x, z];
    const near = NET.nearest(x, z);
    if (!near) return null;
    const p = near.road.samples[near.i]!;
    let dx = x - p.x;
    let dz = z - p.z;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) {
      dx = -p.tz;
      dz = p.tx;
    } else {
      dx /= l;
      dz /= l;
    }
    for (const sgn of [1, -1]) {
      for (let t = 0.25; t <= 8; t += 0.25) {
        const nx = x + dx * t * sgn;
        const nz = z + dz * t * sgn;
        if (!this.islandAt(nx, nz, 1.0)) break;
        if (!hits(nx, nz)) return [nx, nz];
      }
    }
    return null;
  }

  /** A building: sockets (window lights, chimney), footprint, keepout, door spot. False when it did not fit. */
  private house(id: string, x0: number, z0: number, rot: number, scale0 = 1): boolean {
    const mesh = this.meshes[id];
    if (!mesh) return false;
    const scale = id.startsWith('church') ? scale0 : scale0 * HOUSE_SCALE;
    const at = this.offRoad(id, x0, z0, rot, scale);
    if (!at) return false;
    const [x, z] = at;
    // sliding off a road must never push one building into another (walls taken without the footprint padding)
    const b = mesh.bounds;
    const walls: Footprint = { x, z, rot, minX: b.min[0] * scale, maxX: b.max[0] * scale, minZ: b.min[2] * scale, maxZ: b.max[2] * scale };
    const unpadded = (f: Footprint): Footprint => ({ ...f, minX: f.minX + 0.1, maxX: f.maxX - 0.1, minZ: f.minZ + 0.1, maxZ: f.maxZ - 0.1 });
    if (this.footprints.some((f) => boxOverlap(walls, unpadded(f)) > 0.02)) return false;
    const firstChimney = this.chimneys.length;
    this.placeWithSockets(id, x, z, rot, scale, { lightRadius: 2.5, lightIntensity: 1.3 }, 0);
    const y0 = this.walkHeight(x, z);
    const top = y0 + mesh.bounds.max[1] * scale;
    if (id.startsWith('church')) this.tall.push({ x, z, top, r: (id === 'church_b' ? 5.6 : 2.5) * scale });
    this.footprint(id, x, z, rot, scale);
    const front = mesh.bounds.max[2] * scale;
    const back = -mesh.bounds.min[2] * scale;
    const half = (mesh.bounds.max[0] - mesh.bounds.min[0]) * 0.5 * scale;
    this.keepouts.push({ x, z, r: Math.max(half, (front + back) / 2) + 0.3 });
    const door = mesh.sockets.find((s) => s.name.includes('door') || s.name.includes('shop'));
    const [dx, dz] = rotate(door ? door.position[0] * scale : 0, front + 0.35, rot);
    const doorX = x + dx;
    const doorZ = z + dz;
    // A tree or small prop may have been dressed before a later house lot was found. Keep the doorstep clear in both
    // construction orders so the final decoration audit cannot leave a trunk in the player's approach lane.
    if (this.colliders.some((c) => Math.hypot(c.x - doorX, c.z - doorZ) < c.r + 0.75)) return false;
    const doorLength = Math.hypot(doorX - x, doorZ - z) || 1;
    const doorFx = (doorX - x) / doorLength;
    const doorFz = (doorZ - z) / doorLength;
    const treeInDoorLane = this.treeSpots.some(([tx, tz, treeId, treeScale]) => {
      const reach = Math.max(0.35, this.reach(treeId, treeScale) * 0.55);
      const along = (tx - doorX) * doorFx + (tz - doorZ) * doorFz;
      const across = Math.abs(-(tx - doorX) * doorFz + (tz - doorZ) * doorFx);
      return along > -0.3 - reach && along < 2.8 + reach && across < 0.9 + reach;
    });
    if (treeInDoorLane) return false;
    this.doors.push({ id: `${this.isl.id}:${id}:${this.doors.length}`, x: x + dx, z: z + dz, island: this.isl.id, face: [x, z] });
    this.houses.push({ ...walls, id, island: this.isl.id, door: [doorX, doorZ], doorX: door ? door.position[0] * scale : 0 });
    const [fx, fz] = rotate(0, 1, rot);
    for (let k = firstChimney; k < this.chimneys.length; k++) {
      this.rooftops.push({ x, z, roofY: top, chimney: this.chimneys[k]!, front: [fx, fz], door: [x + dx, z + dz], doorY: this.walkHeight(x + dx, z + dz) });
    }
    return true;
  }

  private plaza(x: number, z: number, half: number, seed: number): void {
    this.plazas.push({ x, z, half });
    this.spawn(this.renderer.addMesh(buildPlaza(half, seed), `plaza-${seed}`), x, 0, z);
  }

  private footprint(id: string, x: number, z: number, rot: number, scale: number, pad = 0.1): void {
    const m = this.meshes[id];
    if (!m) return;
    const b = m.bounds;
    this.footprints.push({ x, z, rot, minX: b.min[0] * scale - pad, maxX: b.max[0] * scale + pad, minZ: b.min[2] * scale - pad, maxZ: b.max[2] * scale + pad });
  }

  private spawn(mesh: number, x: number, y: number, z: number, rotY = 0, scale = 1, sway = 0, phase = 0, tint = 0xffffffff, alwaysVisible = false): Entity {
    const e = this.world.create();
    addComponent(this.c.Transform, e, { x, y, z, rotY, scale });
    addComponent(this.c.Renderable, e, { mesh, flags: 0b11 | (alwaysVisible ? RENDERABLE_FLAG_ALWAYS_VISIBLE : 0), tint });
    if (sway !== 0) addComponent(this.c.Sway, e, { amplitude: sway, frequency: 1, phase });
    return e;
  }

  private place(id: string, x0: number, z0: number, rot = 0, scale0 = 1, sway = 0, seed = 0, tint = 0xffffffff): Entity | null {
    const mesh = this.meshIds.get(id);
    if (mesh === undefined) return null;
    const scale = TREE_KINDS.test(id) ? scale0 * TREE_SCALE : scale0;
    // greenery and rocks never grow into a bench, a fence, a stall or a building (owner: bench and rock stuck together)
    if ((TREE_KINDS.test(id) || id.startsWith('rock')) && !this.greeneryFits(id, x0, z0, scale)) return null;
    if (/^(birch|roundtree|poplar)_/.test(id)) this.leafTrees.push([x0, this.walkHeight(x0, z0) + (this.meshes[id]?.bounds.max[1] ?? 2) * scale * 0.85, z0]);
    let x = x0;
    let z = z0;
    if (ROAD_SHY.has(id)) {
      const at = this.offRoad(id, x0, z0, rot, scale);
      if (!at) return null;
      [x, z] = at;
    }
    if (id === 'woodpile_a') this.activityPlaces.push({ id, island: this.isl.id, x, z, rot });
    this.obstacleFor(id, x, z, rot, scale);
    this.solid(id, x, z, scale);
    if (TREE_KINDS.test(id) || id.startsWith('palm')) this.treeSpots.push([x, z, id, scale]);
    return this.spawn(mesh, x, this.walkHeight(x, z), z, rot, scale, sway, seed, tint);
  }

  /** Horizontal reach of a model from its pivot (largest bounds extent, scaled). */
  private reach(id: string, scale: number): number {
    const b = this.meshes[id]?.bounds;
    return b ? Math.max(-b.min[0], b.max[0], -b.min[2], b.max[2]) * scale : 0.5;
  }

  /**
   * Greenery and rocks keep 0.45 m from every base (docs/DECOR_RULES.md); a conifer's or a bush's low branches also
   * stay out of walls and fences and clear of lamp posts and light poles.
   */
  private greeneryFits(id: string, x: number, z: number, scale: number): boolean {
    const low = /^(pine|fir|spruce|holly|shrub|topiary)_/.test(id);
    const reach = this.reach(id, scale);
    // the base: a trunk, or a bush's whole spread (it grows from the ground up)
    const bush = /^(holly|shrub|topiary)_/.test(id);
    const base = bush ? reach * 0.7 : 0.13 * scale;
    // footprints carry up to 0.1 m of padding of their own, hence 0.45 - 0.05
    const pad = Math.max(0.42 + base, low ? reach * 0.75 + 0.1 : 0);
    if (this.footprints.some((f) => inBox(f, x, z, pad))) return false;
    if (this.benchSpots.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 1.15) || nearRail(x, z, 0.6) || this.inDoorZone(x, z)) return false;
    // nor into the roof of a big round thing (the carousel, a decorated tree) that walkers go round by a collider
    if (low && this.colliders.some((c) => c.r > 1.2 && Math.hypot(c.x - x, c.z - z) < c.r + reach * 0.75 + 0.15)) return false;
    if (this.solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 0.47 + base)) return false;
    if (low && this.solids.some((s) => s.post && Math.hypot(s.x - x, s.z - z) < reach * 0.72 + 0.1)) return false;
    if (low && this.lamps.some(([lx, lz]) => Math.hypot(lx - x, lz - z) < reach * 0.72 + 0.1)) return false;
    return true;
  }

  /** Small props without a footprint (snowmen, sleds, rocks, posts…) that greenery must keep clear of. */
  private solid(id: string, x: number, z: number, scale: number): void {
    if (TREE_KINDS.test(id) || /^(palm|gift|bench|picket|stall|busstop|woodpile|gardenbed|cornrow|pumpkins)_/.test(id)) return;
    if (/^(beachhut|parasol|reindeer|planter)_/.test(id)) return;
    const post = /^(streetlamp|lantern|signpost|scarecrow|mailbox|birdfeeder)_/.test(id);
    // a prop is judged by its bounds box: turned, the box reaches out to its corner (~1.42 x its half-size)
    this.solids.push({ x, z, r: post ? 0.15 : this.reach(id, scale) * (id.startsWith('rock') ? 0.7 : 1.42), post });
  }

  /** Walk-around shapes per prop kind (trunks rather than canopies; the bench only by its backrest). */
  private obstacleFor(id: string, x: number, z: number, rot: number, scale: number): void {
    const round: Record<string, number> = {
      pine_a: 0.42, pine_b: 0.4, pine_c: 0.42, fir_a: 0.45, fir_b: 0.42, spruce_a: 0.45, holly_a: 0.35, topiary_a: 0.3,
      roundtree_a: 0.2, roundtree_b: 0.2, birch_a: 0.14, poplar_a: 0.2, shrub_a: 0.3, shrub_b: 0.32,
      streetlamp_a: 0.16, lantern_a: 0.14, signpost_a: 0.12, snowman_a: 0.55, brazier_a: 0.5, rock_a: 0.4, rock_b: 0.35,
      rock_c: 0.5, stump_a: 0.3, sled_a: 0.35, gift_a: 0.22, gift_b: 0.2, gift_c: 0.2, haybale_a: 0.5, scarecrow_a: 0.14,
      herotree_a: 1.7, herotree_b: 1.75, reindeer_a: 0.35, palm_a: 0.2, palm_b: 0.2,
      poinsettia_a: 0.18, mailbox_a: 0.12, birdfeeder_a: 0.12, hibiscus_a: 0.45, campfire_a: 0.7,
    };
    const r = round[id];
    if (r !== undefined) {
      this.collider(x, z, r * scale);
      return;
    }
    if (id === 'bench_a') this.footprints.push({ x, z, rot, minX: -0.72 * scale, maxX: 0.72 * scale, minZ: -0.3 * scale, maxZ: -0.12 * scale });
    else if (id === 'lightpoles_a') {
      // only the two poles block; people walk under the string of lights
      for (const sx of [-1.62, 1.62]) {
        const [ox, oz] = rotate(sx * scale, 0, rot);
        this.collider(x + ox, z + oz, 0.12);
      }
    } else if (['stall_a', 'stall_b', 'stall_c', 'stall_d', 'busstop_a', 'woodpile_a', 'gardenbed_a', 'picket_a', 'cornrow_a', 'pumpkins_a', 'beachhut_a', 'parasol_a', 'hedge_a', 'planter_a', 'logbench_a'].includes(id)) this.footprint(id, x, z, rot, scale, 0.05);
  }

  private placeWithSockets(
    id: string,
    x: number,
    z: number,
    rot: number,
    scale: number,
    light: { lightRadius: number; lightIntensity: number; hex?: string; flicker?: number },
    keepout: number,
  ): Entity | null {
    if ((id === 'lightpoles_a' || id === 'signpost_a') && this.inDoorZone(x, z)) return null;
    // both poles of a string of lights stand on free ground: never in a doorway, a wall, a field or a stall, never
    // against a trunk or another post, never on a sidewalk (owner: a light pole stood inside the corn)
    const pole = (sx: number): [number, number] => {
      const [ox, oz] = rotate(sx * scale, 0, rot);
      return [x + ox, z + oz];
    };
    const poles = id === 'lightpoles_a' ? [pole(-1.62), pole(1.62)] : [];
    for (const [px, pz] of poles) {
      if (this.inDoorZone(px, pz) || NET.paved(px, pz, 0.05) || this.footprints.some((f) => inBox(f, px, pz, 0.2))) return null;
      if (this.colliders.some((c) => Math.hypot(c.x - px, c.z - pz) < c.r + 0.3)) return null;
    }
    for (const [px, pz] of poles) this.solids.push({ x: px, z: pz, r: 0.1, post: true });
    if (ROAD_SHY.has(id)) {
      const at = this.offRoad(id, x, z, rot, scale);
      if (!at) return null;
      [x, z] = at;
    }
    if (id === 'brazier_a' || id === 'campfire_a') {
      // a fire never sits under a street lamp (owner): slide it clear of the nearest lamp
      for (const [lx, lz] of this.lamps) {
        const d = Math.hypot(x - lx, z - lz);
        if (d < 1.6) {
          const k = (1.6 - d) / Math.max(d, 1e-3);
          x += (x - lx) * k + (d < 1e-3 ? 1.6 : 0);
          z += (z - lz) * k;
        }
      }
    }
    if (keepout > 0) this.keepouts.push({ x, z, r: keepout });
    const mesh = this.meshIds.get(id);
    if (mesh === undefined) return null;
    const y0 = this.walkHeight(x, z);
    const entity = this.spawn(mesh, x, y0, z, rot, scale);
    if (!this.meshes[id]?.sockets.some((sk) => sk.name === 'socket_smoke') || id === 'brazier_a') this.obstacleFor(id, x, z, rot, scale);
    if (id.startsWith('herotree')) this.tall.push({ x, z, top: y0 + (this.meshes[id]?.bounds.max[1] ?? 7) * scale, r: 2.2 * scale });
    for (const sk of this.meshes[id]?.sockets ?? []) {
      const [sx, sy, sz] = sk.position;
      const [ox, oz] = rotate(sx * scale, sz * scale, rot);
      const wx = x + ox;
      const wz = z + oz;
      const wy = y0 + sy * scale;
      if (sk.name.startsWith('socket_smoke')) {
        // chimneys only: fire / pot steam columns would hang in front of the Christmas tree
        if (sk.name === 'socket_smoke') {
          this.smokeCandidates.push([wx, wy, wz, Math.hypot(wx, wz)]);
          this.chimneys.push([wx, wy - 0.15, wz]);
        }
      } else if (sk.name.startsWith('socket_light')) {
        const strong = sk.name.includes('door') || sk.name.includes('low') || sk.name.includes('fire') || sk.name.includes('shop');
        this.light(wx, wy, wz, light.lightRadius * (strong ? 1.15 : 1), light.lightIntensity * (strong ? 1.2 : 1), light.flicker ?? 0.07, light.hex);
      }
    }
    return entity;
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
    this.snapshot();
    for (const t of this.tickers) t(1 / 60, time, reducedMotion);
    this.updateCharacterFocus(time);
    const L = this.c.Light;
    for (const f of this.flicker) {
      const i = entityIndex(f.e);
      const a = f.amount;
      const k = reducedMotion ? 1 : 1 - a + a * (0.55 + 0.3 * Math.sin(time * 7.1 + f.phase) + 0.15 * Math.sin(time * 13.7 + f.phase * 2.3));
      L.intensity[i] = f.base * k;
    }
  }

  /** Copy the simulated state before a fixed step so frames between steps can be interpolated. */
  private snapshot(): void {
    const T = this.c.Transform;
    const cur = [T.x, T.y, T.z, T.rotY, this.c.Sway.phase];
    if (!this.prev.length) {
      this.prev = cur.map((a) => new Float32Array(a.length));
      this.saved = cur.map((a) => new Float32Array(a.length));
    }
    for (let k = 0; k < cur.length; k++) this.prev[k]!.set(cur[k]!);
  }

  /**
   * The simulation runs at a fixed 60 Hz while the display may run at 120–144 Hz: draw every moving entity at
   * prev + (current − prev)·alpha (shortest arc for heading, snap on teleports), then restore the state.
   */
  private interpolate(alpha: number): boolean {
    if (!this.prev.length || alpha >= 0.999) return false;
    const T = this.c.Transform;
    const cur = [T.x, T.y, T.z, T.rotY, this.c.Sway.phase];
    for (let k = 0; k < cur.length; k++) this.saved[k]!.set(cur[k]!);
    const [px, py, pz, pr, pp] = this.prev as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array];
    const n = Math.min(T.x.length, px.length);
    for (let i = 0; i < n; i++) {
      const dx = T.x[i]! - px[i]!;
      const dy = T.y[i]! - py[i]!;
      const dz = T.z[i]! - pz[i]!;
      if (dx !== 0 || dy !== 0 || dz !== 0) {
        if (dx * dx + dy * dy + dz * dz < 4) {
          T.x[i] = px[i]! + dx * alpha;
          T.y[i] = py[i]! + dy * alpha;
          T.z[i] = pz[i]! + dz * alpha;
        }
      }
      let dr = T.rotY[i]! - pr[i]!;
      if (dr !== 0) {
        dr -= Math.round(dr / (Math.PI * 2)) * Math.PI * 2;
        T.rotY[i] = pr[i]! + dr * alpha;
      }
      const dp = this.c.Sway.phase[i]! - pp[i]!;
      if (dp !== 0 && Math.abs(dp) < 1.5) this.c.Sway.phase[i] = pp[i]! + dp * alpha;
    }
    return true;
  }

  private restore(): void {
    const T = this.c.Transform;
    const cur = [T.x, T.y, T.z, T.rotY, this.c.Sway.phase];
    for (let k = 0; k < cur.length; k++) cur[k]!.set(this.saved[k]!);
  }

  /** ECS render extraction -> instances; warm lights pooled to the MAX_LIGHTS closest to the camera focus. */
  extract(focusX = 0, focusZ = 0, alpha = 1, visibleRadius = Number.POSITIVE_INFINITY, interiorOnly = false): void {
    this.focus[0] = focusX;
    this.focus[1] = focusZ;
    const lerped = this.interpolate(alpha);
    const total = extractRenderables(this.world, this.c, this.renderQuery, this.batches, focusX, focusZ, visibleRadius, interiorOnly);
    this.draws.length = 0;
    const b = this.batches;
    for (let m = 0; m < b.maxMeshes; m++) {
      const count = b.count[m]!;
      if (count > 0) this.draws.push({ mesh: m, first: b.offset[m]!, count });
    }
    this.renderer.setInstances(b.data, total, this.draws);
    const n = interiorOnly ? this.extractInteriorLights() : extractLights(this.c, this.lightQuery, this.allLights, MAX_SCENE_LIGHTS);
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
    if (lerped) this.restore();
  }

  private extractInteriorLights(): number {
    let count = 0;
    for (const e of this.interiorLightEntities) {
      if (count >= MAX_SCENE_LIGHTS) break;
      const index = entityIndex(e);
      const base = count * 8;
      const intensity = this.c.Light.intensity[index]!;
      this.allLights[base] = this.c.Transform.x[index]!;
      this.allLights[base + 1] = this.c.Transform.y[index]! + this.c.Light.offsetY[index]!;
      this.allLights[base + 2] = this.c.Transform.z[index]!;
      this.allLights[base + 3] = this.c.Light.radius[index]!;
      this.allLights[base + 4] = this.c.Light.r[index]! * intensity;
      this.allLights[base + 5] = this.c.Light.g[index]! * intensity;
      this.allLights[base + 6] = this.c.Light.b[index]! * intensity;
      this.allLights[base + 7] = 0;
      count += 1;
    }
    return count;
  }
}

const COLLIDER_CELL = 2;
function gridKey(cx: number, cz: number): number {
  return (cx + 4096) * 8192 + (cz + 4096);
}

/** Inside one of the tunnel mountains' base outline (with a pad), at world (x, z). */
export function inAnyMountain(
  list: readonly { x: number; z: number; rot: number; spec: MountainSpec }[],
  x: number,
  z: number,
  pad: number,
): boolean {
  return list.some((m) => {
    const [lx, lz] = rotate(x - m.x, z - m.z, -m.rot);
    return insideMountain(m.spec, lx, lz, pad);
  });
}

/**
 * Metres from the edge of an island's ice sheet (or the lagoon's water) at island-local (x, z): negative on the ice.
 * The pond's own distance is relative (1 = its rim); the ice sheet ends at 0.87 of it (landforms buildIce).
 */
export function iceGap(id: IslandKind, x: number, z: number): number {
  const p = TERRAINS[id].layout.pond;
  if (!p) return Infinity;
  return (TERRAINS[id].land.pondDistance(x, z) - 0.87) * Math.min(p.rx, p.rz);
}

/** Penetration depth of two oriented footprint boxes (separating axis test); <= 0 when they are apart. */
function boxOverlap(a: Footprint, b: Footprint): number {
  const corners = (f: Footprint): [number, number][] =>
    [[f.minX, f.minZ], [f.maxX, f.minZ], [f.maxX, f.maxZ], [f.minX, f.maxZ]].map(([lx, lz]) => {
      const [ox, oz] = rotate(lx!, lz!, f.rot);
      return [f.x + ox, f.z + oz] as [number, number];
    });
  const A = corners(a);
  const B = corners(b);
  let depth = Infinity;
  for (const P of [A, B]) {
    for (let i = 0; i < 2; i++) {
      const ex = P[i + 1]![0] - P[i]![0];
      const ez = P[i + 1]![1] - P[i]![1];
      const l = Math.hypot(ex, ez) || 1;
      const nx = -ez / l;
      const nz = ex / l;
      const span = (Q: [number, number][]): [number, number] => {
        let lo = Infinity;
        let hi = -Infinity;
        for (const [x, z] of Q) {
          lo = Math.min(lo, x * nx + z * nz);
          hi = Math.max(hi, x * nx + z * nz);
        }
        return [lo, hi];
      };
      const [a0, a1] = span(A);
      const [b0, b1] = span(B);
      depth = Math.min(depth, Math.min(a1, b1) - Math.max(a0, b0));
      if (depth <= 0) return depth;
    }
  }
  return depth;
}

/** Point inside an oriented footprint box (with padding). */
function inBox(f: Footprint, x: number, z: number, pad: number): boolean {
  const dx = x - f.x;
  const dz = z - f.z;
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const lx = c * dx - s * dz;
  const lz = s * dx + c * dz;
  return lx > f.minX - pad && lx < f.maxX + pad && lz > f.minZ - pad && lz < f.maxZ + pad;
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
  f.setVec('fogColor', ...hexLinear('#2B2F5C'), 0);
  f.setVec('fogParams', 14, 23, 1 / 2048, 0);
  f.setVec('wind', 0.22, 0.12, 0, 1);
}
