import { mulberry32 } from '../engine/math/random';
import { ISLANDS, type IslandKind } from './islands';
import type { HouseLot } from './firstSnow';

/**
 * The lively pass (owner 2026-11-29: "more trees, grass, flowers and leaves, houses, villagers… so the land feels
 * alive, but nothing may overlap anything illogically"). Everything here goes through the scene's own placement
 * rules (DressKit, built by FirstSnowScene.dressKit) and is checked afterwards by tests/unit/world-overlap.test.ts.
 *
 * - dressGardens: a doorstep (poinsettias, a planter or a lantern beside the step, against the wall), a front garden
 *   edge (hedge or picket fence with a gate at the door), corner shrubs and winter flowers, a mailbox at the gate, a
 *   woodpile at the side or back, a bird feeder, a tree in the back garden.
 * - dressIslands: the eco reserve's ranger cabins, cocoa hut and hikers' campfire; the mall market's brazier and
 *   benches facing the Ferris wheel; the tropical island's hibiscus and parasols.
 * - dressGroves: groves of mixed trees on each island's bare ground (tall conifers behind, lower trees towards the
 *   camera), irregular in size and rhythm.
 * - dressGround: grass poking through the snow along the verges and paths and at the feet of trees, reeds on the pond
 *   banks, ferns on the forest floor, Christmas roses and heather in the gardens and the park; lush grass, ferns and
 *   hibiscus on the tropical island.
 */

export interface FreeOpts {
  /** respect keepouts (activity areas, trees' spacing); false keeps only the big ones (r >= 1) */
  keep?: boolean;
  /** ignore every keepout (reeds on a bank inside the pond's own keepout) */
  open?: boolean;
  /** may stand in a door zone (only things placed beside a step, outside its walking strip) */
  door?: boolean;
  /** least distance from a terrain path (default r + 0.35) */
  path?: number;
  /** least distance from a pond's edge (default r + 0.35) */
  pond?: number;
  /** inset from the island rim (default 0.8) */
  inset?: number;
  /** extra pad round footprints (default 0.1) */
  pad?: number;
  /** extra margin from the sidewalk's edge (default 0.12) */
  road?: number;
}

export interface Grove {
  x: number;
  z: number;
  r: number;
  n: number;
  kinds: string[];
  s: [number, number];
}

interface Light {
  lightRadius: number;
  lightIntensity: number;
  hex?: string;
  flicker?: number;
}

/** What the dressing may do in the scene (FirstSnowScene.dressKit). */
export interface DressKit {
  readonly houses: readonly HouseLot[];
  /** trees that stand: x, z, asset id, scale */
  readonly trees: readonly (readonly [number, number, string, number])[];
  setIsland(id: IslandKind): void;
  free(x: number, z: number, r: number, o?: FreeOpts): boolean;
  /** metres beyond the nearest sidewalk's outer edge (negative on a road or sidewalk) */
  roadGap(x: number, z: number): number;
  /** signed distance to the pond or lagoon of the island under (x, z) (negative in the water) */
  pond(x: number, z: number): number;
  /** a prop or a tree through the scene's rules (greenery spacing, colliders); false when refused */
  place(id: string, x: number, z: number, rot: number, scale: number, sway?: number, tint?: number): boolean;
  /** a prop with its light sockets (not used for new lights: the light pool is full) */
  lit(id: string, x: number, z: number, rot: number, scale: number, light: Light, keepout: number): boolean;
  /** ground cover: drawn only (people step past grass and flowers) */
  cover(id: string, x: number, z: number, rot: number, scale: number, sway?: number): void;
  reserve(x: number, z: number, r: number): void;
  house(id: string, x: number, z: number, rot: number, scale: number): boolean;
  /** the islands' ponds and the lagoon (world centre, radii) */
  ponds(): { island: IslandKind; cx: number; cz: number; rx: number; rz: number }[];
  /** logs round a fire for a sitting circle of people (life.ts) */
  circle(island: IslandKind, x: number, z: number, logs: number, seed: number): void;
  groves(id: IslandKind, groves: Grove[], seed: number): void;
  bench(x: number, z: number, rot: number): void;
  spot(island: IslandKind, name: string, at: [number, number]): void;
  spots(island: IslandKind): Record<string, [number, number]>;
  fitAround(
    island: IslandKind,
    ext: [number, number, number, number],
    dMin: number,
    dMax: number,
    extra?: (x: number, z: number) => boolean,
    prefer?: (x: number, z: number) => number,
    turns?: number[],
  ): [number, number, number] | null;
  rectFree(x: number, z: number, rot: number, ext: [number, number, number, number]): boolean;
  walkHeight(x: number, z: number): number;
  inDoorZone(x: number, z: number): boolean;
  /** inside a tunnel mountain's outline (with a pad) */
  mountain(x: number, z: number, pad: number): boolean;
  /** largest horizontal extent of a model at scale 1 */
  meshReach(id: string): number;
}

const rotate = (x: number, z: number, rot: number): [number, number] => [Math.cos(rot) * x + Math.sin(rot) * z, -Math.sin(rot) * x + Math.cos(rot) * z];
const facing = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);
const pick = <T>(rnd: () => number, list: readonly T[]): T => list[Math.floor(rnd() * list.length) % list.length]!;
const island = (id: IslandKind) => ISLANDS.find((i) => i.id === id)!;
/** the camera looks from +x+z: a point's side of its island (> 0 towards the camera) */
const cameraSide = (id: IslandKind, x: number, z: number): number => {
  const I = island(id);
  return (x - I.cx + (z - I.cz)) * Math.SQRT1_2;
};

// ------------------------------------------------------------------------------------------------ gardens
/** Every house gets a lived-in garden; no two gardens are dressed the same (seeded per house). */
export function dressGardens(k: DressKit): void {
  const rnd = mulberry32(4401);
  for (const h of [...k.houses]) {
    if (/^(church|greenhouse|barn)_/.test(h.id)) continue;
    k.setIsland(h.island);
    const at = (lx: number, lz: number): [number, number] => {
      const [ox, oz] = rotate(lx, lz, h.rot);
      return [h.x + ox, h.z + oz];
    };
    const half = Math.max(-h.minX, h.maxX);
    const front = h.maxZ;
    // the doorstep: a pair of poinsettias, a planter or a lantern either side of the step, against the wall, outside
    // the door's walking strip (1.8 m wide)
    const style = rnd();
    /** the whole base (a box of half size r round the point) stays out of every door's walking strip */
    const besideDoor = (lx: number, lz: number, r: number): boolean =>
      [[-r, -r], [r, -r], [r, r], [-r, r], [0, 0]].every(([dx, dz]) => !k.inDoorZone(...at(lx + dx!, lz + dz!)));
    // a potted poinsettia's leaves spread wider than its pot: its whole box keeps out of the strip and off the wall
    const potScale = 0.82 + rnd() * 0.1;
    const pot = k.meshReach('poinsettia_a') * potScale * 1.42;
    for (const side of [-1, 1]) {
      // as close beside the step as the strip allows (it runs from the house centre through the door)
      const across = [1.2, 1.4, 1.6].map((d) => h.doorX + side * d).find((lx) => besideDoor(lx, front + pot + 0.08, pot));
      if (across === undefined || Math.abs(across) > half - 0.15) continue;
      const [px, pz] = at(across, front + pot + 0.08);
      if (style < 0.6) {
        if (k.free(px, pz, pot, { door: true, keep: false, pad: -0.05 }) && !nearPlant(k, px, pz, pot + 0.47)) {
          k.place('poinsettia_a', px, pz, rnd() * 6.28, potScale);
        }
      } else if (style < 0.82) {
        const lx = across + side * 0.5;
        const [qx, qz] = at(lx, front + 0.36);
        const ends = [-0.5, 0, 0.5].map((dx) => at(lx + dx, front + 0.36));
        if (Math.abs(lx) + 0.5 < half && besideDoor(lx - 0.5, front + 0.36, 0.22) && besideDoor(lx + 0.5, front + 0.36, 0.22) &&
          ends.every(([x, z]) => k.free(x, z, 0.2, { door: true, keep: false, pad: 0.02 }) && !nearPlant(k, x, z, 0.7))) {
          k.place('planter_a', qx, qz, h.rot, 1);
        }
      } else if (side === (rnd() < 0.5 ? -1 : 1) && k.free(px, pz, 0.22, { door: true, keep: false, pad: 0.02 }) && !nearPlant(k, px, pz, 0.5)) {
        k.place('lantern_a', px, pz, h.rot, 0.62);
      }
    }
    // the front garden's edge along the sidewalk, with a gate at the door
    const [gx, gz] = at(h.doorX, front + 0.5);
    const gap = k.roadGap(gx, gz);
    const edge = rnd();
    let fenced = false;
    if (gap > 1.3 && gap < 6 && edge < 0.62) {
      const lz = front + 0.5 + gap - 0.5;
      const hedge = edge < 0.3;
      const len = hedge ? 1.6 : 2.0;
      for (const side of [-1, 1]) {
        for (let j = 0; j < 3; j++) {
          const lx = h.doorX + side * (1.0 + len / 2 + j * len);
          if (Math.abs(lx) - len / 2 > half + 0.6) break;
          // the whole run: off the sidewalk, clear of every base, and 0.45 m from any trunk or bush (DECOR_RULES)
          const pts = Array.from({ length: Math.ceil(len / 0.3) + 1 }, (_, i) => at(lx - len / 2 + 0.05 + ((len - 0.1) * i) / Math.ceil(len / 0.3), lz));
          if (!pts.every(([x, z]) => k.free(x, z, 0.12, { keep: false, road: 0.25, pad: 0.05 }) && k.roadGap(x, z) > 0.3 && !nearPlant(k, x, z, 0.5))) break;
          const [cx, cz] = at(lx, lz);
          if (k.place(hedge ? 'hedge_a' : 'picket_a', cx, cz, h.rot, 1)) fenced = true;
        }
      }
    }
    // a mailbox at the front edge when there is no fence, beside the path to the door, facing the street
    if (!fenced && gap > 0.9 && rnd() < 0.45) {
      const side = rnd() < 0.5 ? -1 : 1;
      const [mx, mz] = at(h.doorX + side * 1.3, front + 0.5 + gap - 0.4);
      if (k.free(mx, mz, 0.2, { keep: false, road: 0.2 }) && !nearPlant(k, mx, mz, 0.5)) k.place('mailbox_a', mx, mz, h.rot, 1);
    }
    // corner plantings: a holly or a shrub at one front corner, winter flowers at the other
    const flip = rnd() < 0.5 ? -1 : 1;
    for (const side of [flip, -flip]) {
      const [cx, cz] = at(side * (half + 0.75), front - 0.35);
      if (side === flip) {
        if (k.free(cx, cz, 0.4, { keep: false })) k.place(pick(rnd, ['holly_a', 'shrub_b', 'shrub_a', 'topiary_a']), cx, cz, rnd() * 6.28, 0.5 + rnd() * 0.15);
      } else if (h.island !== 'tropical') {
        const flower = pick(rnd, ['hellebore_a', 'heather_a', 'heather_b', 'hellebore_a']);
        for (let f = 0; f < 3; f++) {
          const [fx, fz] = at(side * (half + 0.45 + f * 0.42), front - 0.2 - (f % 2) * 0.45);
          if (!k.free(fx, fz, 0.22, { keep: false })) continue;
          k.cover(flower, fx, fz, rnd() * 6.28, 0.85 + rnd() * 0.3);
          // later trees and shrubs keep off the bed
          k.reserve(fx, fz, 0.35);
        }
      }
    }
    // the side or back: a woodpile under its roof (never in front of the door), a bird feeder, a snowman or a sled
    const side = rnd() < 0.5 ? -1 : 1;
    const back = rnd();
    if (back < 0.3) {
      const [wx, wz] = at(side * (half + 0.95), h.minZ + 1.0);
      if (k.free(wx, wz, 0.9, { keep: false }) && !nearPlant(k, wx, wz, 1.4)) k.place('woodpile_a', wx, wz, h.rot + side * Math.PI / 2, 0.9);
    } else if (back < 0.55) {
      const [bx, bz] = at(side * (half + 1.3), (h.minZ + h.maxZ) / 2);
      if (k.free(bx, bz, 0.3, { keep: false }) && !nearPlant(k, bx, bz, 0.5)) k.place('birdfeeder_a', bx, bz, h.rot + side * 0.6, 1);
    } else if (back < 0.68 && h.island !== 'tropical') {
      const [sx, sz] = at(side * (half + 1.4), h.minZ + 0.6);
      const snowman = rnd() < 0.5;
      if (k.free(sx, sz, 0.7, { keep: false }) && !nearPlant(k, sx, sz, 1.3)) k.place(snowman ? 'snowman_a' : 'sled_a', sx, sz, h.rot + side * 0.8, snowman ? 0.62 : 0.9);
    }
    // a tree in the back garden
    if (rnd() < 0.55) {
      const [tx, tz] = at((rnd() - 0.5) * half * 1.4, h.minZ - 1.7 - rnd() * 0.9);
      const id = pick(rnd, h.island === 'tropical' ? ['palm_a'] : ['fir_b', 'birch_a', 'roundtree_a', 'fir_a', 'roundtree_b', 'spruce_a']);
      if (k.free(tx, tz, 0.6)) k.place(id, tx, tz, rnd() * 6.28, 0.55 + rnd() * 0.3, 0.3, tint(rnd));
    }
  }
}

/** A trunk or a bush stands within d m (plus its own base) of (x, z). */
function nearPlant(k: DressKit, x: number, z: number, d: number): boolean {
  const base = (id: string, s: number): number => (/^(holly|shrub|topiary|hibiscus)_/.test(id) ? k.meshReach(id) * s * 0.7 : 0.16 * s);
  return k.trees.some(([tx, tz, id, s]) => Math.hypot(tx - x, tz - z) < d + base(id, s));
}

/** A bush (hibiscus) through the scene's rules, with its whole spread 0.45 m clear of every base. */
function bush(k: DressKit, id: string, x: number, z: number, rot: number, s: number): boolean {
  const spread = k.meshReach(id) * s * 0.7;
  if (!k.free(x, z, spread + 0.42, { keep: false }) || nearPlant(k, x, z, spread + 0.45)) return false;
  return k.place(id, x, z, rot, s);
}

/** Per-tree foliage tint, as the scene's own trees (small value and hue shifts). */
function tint(rnd: () => number): number {
  const v = 0.86 + rnd() * 0.14;
  const warm = rnd();
  const r = Math.round(255 * v * (0.9 + warm * 0.1));
  const g = Math.round(255 * v);
  const b = Math.round(255 * v * (0.92 + (1 - warm) * 0.08));
  return (r | (g << 8) | (b << 16) | (255 << 24)) >>> 0;
}

// ------------------------------------------------------------------------------------------------ the new islands
export function dressIslands(k: DressKit): void {
  dressEco(k);
  dressMall(k);
  dressTropical(k);
  // the hill hamlet had only its chapel, the market and the lake one home or none: a few cottages by their streets
  moreHomes(k, 'hamlet', 3, ['cottage_golden', 'bluecottage_a', 'cottage_b'], 7301);
  moreHomes(k, 'market', 2, ['bluecottage_a', 'cottage_golden'], 3301);
  moreHomes(k, 'lake', 1, ['bluecottage_a'], 4101);
}

/**
 * Homes on free ground by an island's streets: front to the nearest road (1–3 m of front garden), never showing its
 * back to the camera, its doorway and walls clear of everything that stands (house() also refuses overlaps).
 */
function moreHomes(k: DressKit, id: IslandKind, n: number, kinds: string[], seed: number): void {
  const I = island(id);
  const rnd = mulberry32(seed);
  k.setIsland(id);
  for (let t = 0, made = 0; t < 2000 && made < n; t++) {
    const kind = kinds[(made + t) % kinds.length]!;
    const reach = k.meshReach(kind) * 1.0;
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * (I.radius - 2.5);
    const x = I.cx + Math.cos(a) * d;
    const z = I.cz + Math.sin(a) * d;
    // the way to the street: down the slope of the distance to it
    const g = k.roadGap(x, z);
    if (g < reach + 0.7 || g > reach + 3.0) continue;
    const gx = k.roadGap(x + 0.5, z) - k.roadGap(x - 0.5, z);
    const gz = k.roadGap(x, z + 0.5) - k.roadGap(x, z - 0.5);
    const rot = Math.atan2(-gx, -gz);
    if ((Math.sin(rot) + Math.cos(rot)) * Math.SQRT1_2 < -0.45) continue;
    const ext: [number, number, number, number] = [-reach - 0.4, reach + 0.4, -reach - 0.4, reach + 0.9];
    if (!k.rectFree(x, z, rot, ext) || !k.free(x, z, reach)) continue;
    if (k.house(kind, x, z, rot, 0.92)) made++;
  }
}

/**
 * The eco reserve: two ranger cabins beside the lodge, a cocoa hut for the hikers, a campfire ringed by logs, benches
 * looking at the mountain and spots for the hikers' walks (the eco town in town.ts).
 */
function dressEco(k: DressKit): void {
  k.setIsland('eco');
  const lodge = k.houses.find((h) => h.island === 'eco');
  const near = (x: number, z: number): number => (lodge ? -Math.hypot(x - lodge.x, z - lodge.z) * 0.25 : 0);
  // never hidden behind the mountain: no part of it between the spot and the camera (which looks from +x+z)
  const hidden = (x: number, z: number): boolean => {
    for (let t = 1; t <= 14; t++) if (k.mountain(x + t * Math.SQRT1_2, z + t * Math.SQRT1_2, 0.5)) return true;
    return false;
  };
  const blocked = (x: number, z: number): boolean => k.inDoorZone(x, z) || hidden(x, z);
  // ranger cabins: the lodge's log cabin, smaller, near it and facing the roundabout
  const reach = k.meshReach('cottage_b');
  for (let c = 0; c < 2; c++) {
    // the rectangle runs on 3 m in front: the cabin's own doorway stays clear of everything already standing
    const at = k.fitAround('eco', [-reach * 0.8 - 0.4, reach * 0.8 + 0.4, -reach * 0.75 - 0.4, reach * 0.8 + 3.2], 1.5, 13, blocked, near, [0, 0.35, -0.35]);
    if (at) k.house('cottage_b', at[0], at[1], at[2], 0.74);
  }
  // the cocoa hut: a stall the hikers queue at
  const stall = k.fitAround('eco', [-1.4, 1.4, -1.0, 2.2], 2, 12, blocked, near);
  if (stall) {
    const [x, z, rot] = stall;
    k.place('stall_a', x, z, rot, 1);
    const [qx, qz] = rotate(0, 1.15, rot);
    const [vx, vz] = rotate(0, -0.55, rot);
    k.spot('eco', 'stallQueue0', [x + qx, z + qz]);
    k.spot('eco', 'stallVendor0', [x + vx, z + vz]);
    k.reserve(x + qx * 2, z + qz * 2, 1.4);
  }
  // the hikers' campfire, ringed by three logs (the circle in life.ts sits on them)
  const fire = k.fitAround('eco', [-2.4, 2.4, -2.4, 2.4], 3, 14, blocked, near);
  if (fire) {
    const [x, z] = fire;
    k.place('campfire_a', x, z, 0, 1);
    k.circle('eco', x, z, 3, 1311);
    k.spot('eco', 'fire', [x, z]);
    k.reserve(x, z, 2.6);
  }
  // benches beside the lookout tower, looking out over the meadow, and a spot at the tower's foot
  const spots = k.spots('eco');
  const lookout = spots.lookout;
  const hub = spots.hub;
  if (lookout && hub) {
    const L = Math.hypot(hub[0] - lookout[0], hub[1] - lookout[1]) || 1;
    const ux = (hub[0] - lookout[0]) / L;
    const uz = (hub[1] - lookout[1]) / L;
    for (const d of [2.4, 3.2, 4.0]) {
      const x = lookout[0] + ux * d;
      const z = lookout[1] + uz * d;
      if (!k.free(x, z, 0.5)) continue;
      k.spot('eco', 'lookoutFoot', [x, z]);
      break;
    }
    let made = 0;
    for (const side of [1, -1, 1.6, -1.6]) {
      if (made >= 2) break;
      const x = lookout[0] + ux * 3.0 - uz * side * 2.6;
      const z = lookout[1] + uz * 3.0 + ux * side * 2.6;
      if (!k.free(x, z, 0.9)) continue;
      k.bench(x, z, facing(x, z, x + ux, z + uz));
      made++;
    }
  }
  playField(k, 'eco', 1319, hidden);
}

/** The mall island: a brazier by the market for the shoppers, benches facing the Ferris wheel, trees along the drive. */
function dressMall(k: DressKit): void {
  k.setIsland('mall');
  const S = k.spots('mall');
  const market = S.marketTree;
  if (market) {
    for (let a = 0; a < 360; a += 20) {
      const x = market[0] + Math.cos((a * Math.PI) / 180) * 5.9;
      const z = market[1] + Math.sin((a * Math.PI) / 180) * 5.9;
      if (!k.free(x, z, 0.7) || cameraSide('mall', x, z) < cameraSide('mall', market[0], market[1]) - 2) continue;
      k.place('brazier_a', x, z, 0, 1);
      k.spot('mall', 'fire', [x, z]);
      k.reserve(x, z, 1.3);
      break;
    }
  }
  const wheel = S.wheel;
  if (wheel) {
    let made = 0;
    for (let a = 0; a < 360 && made < 2; a += 24) {
      const x = wheel[0] + Math.cos((a * Math.PI) / 180) * 7.4;
      const z = wheel[1] + Math.sin((a * Math.PI) / 180) * 7.4;
      if (!k.free(x, z, 0.9)) continue;
      k.bench(x, z, facing(x, z, wheel[0], wheel[1]));
      // people stop to watch the wheel turn a little nearer than the bench
      if (!made) k.spot('mall', 'wheelView', [wheel[0] + Math.cos((a * Math.PI) / 180) * 5.9, wheel[1] + Math.sin((a * Math.PI) / 180) * 5.9]);
      made++;
    }
  }
  playField(k, 'mall', 7101);
}

/**
 * An open patch of snow for a snowball fight (two ends 5.2 m apart), kept free of later dressing; null when the
 * island has no such room.
 */
function playField(k: DressKit, id: IslandKind, seed: number, avoid?: (x: number, z: number) => boolean): void {
  const I = island(id);
  const rnd = mulberry32(seed);
  for (let t = 0; t < 300; t++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * (I.radius - 4);
    const x = I.cx + Math.cos(a) * d;
    const z = I.cz + Math.sin(a) * d;
    const rot = rnd() * Math.PI;
    if (k.roadGap(x, z) < 2 || avoid?.(x, z) || !k.free(x, z, 1.2) || !k.rectFree(x, z, rot, [-3.8, 3.8, -1.8, 1.8])) continue;
    const [ox, oz] = rotate(2.6, 0, rot);
    k.spot(id, 'snowballA', [x - ox, z - oz]);
    k.spot(id, 'snowballB', [x + ox, z + oz]);
    k.spot(id, 'meadow', [x + rotate(0, 2.6, rot)[0], z + rotate(0, 2.6, rot)[1]]);
    k.reserve(x, z, 3.6);
    return;
  }
}

/** The tropical island: no snow; parasols on the far shore too. */
function dressTropical(k: DressKit): void {
  k.setIsland('tropical');
  const S = k.spots('tropical');
  const hub = S.hub;
  if (!hub) return;
  let made = 0;
  for (let a = 0; a < 360 && made < 2; a += 15) {
    const x = hub[0] + Math.cos((a * Math.PI) / 180) * 8.6;
    const z = hub[1] + Math.sin((a * Math.PI) / 180) * 6.2;
    if (!k.free(x, z, 1.4) || !k.rectFree(x, z, 0, [-1.4, 1.4, -1.4, 1.4]) || k.pond(x, z) < 1.4) continue;
    if (k.place('parasol_a', x, z, facing(x, z, hub[0], hub[1]), 0.9)) {
      k.reserve(x, z, 1.6);
      made++;
    }
  }
}

// ------------------------------------------------------------------------------------------------ groves
/** Groves of mixed trees on bare ground: [island, groves, trees per grove]. */
const GROVES: [IslandKind, number, [number, number]][] = [
  ['main', 26, [3, 6]], ['market', 4, [3, 5]], ['hamlet', 3, [3, 5]], ['workshop', 3, [3, 5]], ['forest', 2, [4, 6]],
  ['lake', 5, [3, 5]], ['farm', 5, [3, 4]], ['mall', 5, [3, 5]], ['eco', 10, [4, 7]],
];

export function dressGroves(k: DressKit): void {
  const rnd = mulberry32(5501);
  const back = ['fir_a', 'fir_b', 'spruce_a', 'pine_c', 'pine_a', 'birch_a', 'poplar_a'];
  const front = ['birch_a', 'roundtree_a', 'roundtree_b', 'holly_a', 'shrub_b', 'pine_b', 'topiary_a', 'fir_b'];
  for (const [id, count, [n0, n1]] of GROVES) {
    const I = island(id);
    k.setIsland(id);
    const groves: Grove[] = [];
    for (let t = 0; t < 400 && groves.length < count; t++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * (I.radius - 3);
      const x = I.cx + Math.cos(a) * d;
      const z = I.cz + Math.sin(a) * d;
      if (k.roadGap(x, z) < 2.6 || !k.free(x, z, 1.6)) continue;
      if (groves.some((g) => Math.hypot(g.x + I.cx - x, g.z + I.cz - z) < 7)) continue;
      const near = cameraSide(id, x, z) > I.radius * 0.25;
      const kinds = near ? front : back;
      // each grove its own mix of two or three kinds, its own size
      const mix = [pick(rnd, kinds), pick(rnd, kinds), pick(rnd, kinds)];
      const r = 1.8 + rnd() * 1.6;
      const n = n0 + Math.floor(rnd() * (n1 - n0 + 1));
      groves.push({ x: x - I.cx, z: z - I.cz, r, n, kinds: mix, s: near ? [0.55, 0.85] : [0.75, 1.2] });
    }
    k.groves(id, groves, 5600 + I.seed);
  }
}

// ------------------------------------------------------------------------------------------------ ground cover
export function dressGround(k: DressKit): void {
  const rnd = mulberry32(6601);
  const placed: [number, number, number][] = [];
  const CELL = 2;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);
  const clear = (x: number, z: number, r: number): boolean => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        for (const p of grid.get(key(i, j)) ?? []) {
          const [px, pz, pr] = placed[p]!;
          if (Math.hypot(px - x, pz - z) < pr + r) return false;
        }
      }
    }
    return true;
  };
  const put = (id: string, x: number, z: number, r: number, scale: number, sway = 0): boolean => {
    if (!clear(x, z, r)) return false;
    k.cover(id, x, z, rnd() * 6.28, scale, sway);
    const kk = key(Math.floor(x / CELL), Math.floor(z / CELL));
    let list = grid.get(kk);
    if (!list) grid.set(kk, (list = []));
    list.push(placed.length);
    placed.push([x, z, r]);
    return true;
  };
  const warm = (x: number, z: number): boolean => {
    const t = island('tropical');
    return Math.hypot(x - t.cx, z - t.cz) < t.radius + 2;
  };
  const grass = (x: number, z: number): string => (warm(x, z) ? 'grass_b' : 'grass_a');
  /** a little clump of one to three tufts round (x, z) */
  const clump = (x: number, z: number, o: FreeOpts = {}): number => {
    let n = 0;
    const count = 1 + Math.floor(rnd() * 3);
    for (let c = 0; c < count; c++) {
      const a = rnd() * Math.PI * 2;
      const d = c === 0 ? 0 : 0.22 + rnd() * 0.2;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (!k.free(px, pz, 0.15, { keep: false, ...o })) continue;
      if (put(grass(px, pz), px, pz, 0.14, 1.25 + rnd() * 0.8, 0.5)) n++;
    }
    return n;
  };

  // 1. the verges: tufts poking through the snow just beyond the sidewalks, in loose runs with gaps
  for (const I of ISLANDS) {
    k.setIsland(I.id);
    const steps = Math.round(I.radius * 30);
    for (let s = 0; s < steps; s++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * (I.radius - 1.5);
      const x = I.cx + Math.cos(a) * d;
      const z = I.cz + Math.sin(a) * d;
      const g = k.roadGap(x, z);
      // keep only points in the band 0.35–1.4 m beyond a sidewalk, so the tufts follow the streets
      if (g < 0.35 || g > 1.4) continue;
      clump(x, z, { road: 0.3 });
    }
  }
  // 2. the feet of trees: a tuft, a fern on the forest floors, a hellebore now and then in town
  for (const [tx, tz, id, s] of k.trees) {
    if (rnd() > 0.42) continue;
    const isl = ISLANDS.find((I) => Math.hypot(tx - I.cx, tz - I.cz) < I.radius + 2)!;
    if (!isl) continue;
    k.setIsland(isl.id);
    const forest = isl.id === 'eco' || isl.id === 'forest';
    const a = rnd() * Math.PI * 2;
    const d = 0.75 + rnd() * 0.5 + (id.startsWith('spruce') ? 0.4 : 0) + s * 0.1;
    const x = tx + Math.cos(a) * d;
    const z = tz + Math.sin(a) * d;
    if (isl.id === 'tropical') {
      if (rnd() < 0.6) {
        if (k.free(x, z, 0.3, { keep: false })) put('fern_b', x, z, 0.4, 0.8 + rnd() * 0.3, 0.3);
      } else if (clear(x, z, 0.6)) bush(k, 'hibiscus_a', x, z, rnd() * 6.28, 0.8 + rnd() * 0.25);
    } else if (forest && rnd() < 0.7) {
      if (k.free(x, z, 0.3, { keep: false })) put('fern_a', x, z, 0.35, 0.8 + rnd() * 0.4, 0.3);
    } else if (!forest && rnd() < 0.18) {
      if (k.free(x, z, 0.22, { keep: false })) put(rnd() < 0.5 ? 'hellebore_a' : 'heather_b', x, z, 0.3, 0.9 + rnd() * 0.25);
    } else {
      clump(x, z);
    }
  }
  // 3. the pond banks: reeds in clumps where the snow meets the ice, with open gaps between (no reeds by the lagoon)
  for (const P of k.ponds()) {
    if (P.island === 'tropical') continue;
    k.setIsland(P.island);
    for (let a = rnd(); a < Math.PI * 2; a += 0.16 + rnd() * 0.3) {
      if (rnd() < 0.35) continue;
      // walk out from the centre to the bank, then a little further into the snow
      let r = 0.5;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      while (r < 3 && k.pond(P.cx + c * P.rx * r, P.cz + sn * P.rz * r) < 0.2) r += 0.02;
      // Keep the reed base on the snowy bank; a zero outward offset lets the wide mesh bounds dip into the ice.
      const out = 0.45 + rnd() * 0.45;
      const x = P.cx + c * (P.rx * r + out);
      const z = P.cz + sn * (P.rz * r + out);
      // the pond's own keepout covers its banks: reeds ignore keepouts (benches, lamps, fires and trunks still count)
      if (k.free(x, z, 0.25, { open: true, pond: 0.1 })) put('reeds_a', x, z, 0.3, 0.8 + rnd() * 0.35, 0.6);
    }
  }
  // 4. flower beds: Christmas roses and heather in small drifts on open snow near benches and houses (never in front
  //    of a door or on a path), a few in the park
  const flowers = ['hellebore_a', 'heather_a', 'heather_b'];
  for (const h of k.houses) {
    if (h.island === 'tropical' || rnd() > 0.5) continue;
    k.setIsland(h.island);
    const side = rnd() < 0.5 ? -1 : 1;
    const [ox, oz] = rotate(side * (Math.max(-h.minX, h.maxX) + 0.5), (h.minZ + h.maxZ) / 2, h.rot);
    const id = pick(rnd, flowers);
    for (let f = 0; f < 4; f++) {
      const x = h.x + ox + (rnd() - 0.5) * 1.1;
      const z = h.z + oz + (rnd() - 0.5) * 1.1;
      if (k.free(x, z, 0.22, { keep: false })) put(id, x, z, 0.28, 0.8 + rnd() * 0.35);
    }
  }
  // 5. the tropical island: lush tufts, ferns and hibiscus on the sand away from the water and the roads
  const T = island('tropical');
  k.setIsland('tropical');
  for (let t = 0; t < 500; t++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * (T.radius - 2);
    const x = T.cx + Math.cos(a) * d;
    const z = T.cz + Math.sin(a) * d;
    if (k.pond(x, z) < 1.2 || k.roadGap(x, z) < 0.5) continue;
    const r = rnd();
    if (r < 0.5) {
      if (k.free(x, z, 0.15, { keep: false })) put('grass_b', x, z, 0.14, 1.0 + rnd() * 0.6, 0.5);
    } else if (r < 0.75) {
      if (k.free(x, z, 0.32, { keep: false })) put('fern_b', x, z, 0.4, 0.8 + rnd() * 0.4, 0.3);
    } else if (clear(x, z, 0.6)) {
      bush(k, 'hibiscus_a', x, z, rnd() * 6.28, 0.8 + rnd() * 0.3);
    }
  }
  // 6b. patches on the open snow: a few tufts poking through where the snow lies thin, now and then a heather or a
  //     Christmas rose among them (sparse: the open snow is for play)
  for (const I of ISLANDS) {
    if (I.id === 'tropical') continue;
    k.setIsland(I.id);
    const want = I.id === 'main' ? 24 : 3;
    for (let t = 0, made = 0; t < want * 30 && made < want; t++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * (I.radius - 2);
      const x = I.cx + Math.cos(a) * d;
      const z = I.cz + Math.sin(a) * d;
      if (k.roadGap(x, z) < 2.5 || !k.free(x, z, 1.0)) continue;
      made++;
      const n = 3 + Math.floor(rnd() * 4);
      for (let c = 0; c < n; c++) clump(x + (rnd() - 0.5) * 1.8, z + (rnd() - 0.5) * 1.8);
      if (rnd() < 0.6) {
        const fx = x + (rnd() - 0.5) * 1.2;
        const fz = z + (rnd() - 0.5) * 1.2;
        if (k.free(fx, fz, 0.22, { keep: false })) put(pick(rnd, flowers), fx, fz, 0.28, 0.85 + rnd() * 0.3);
      }
    }
  }
  // 6. the forest floors: ferns and grass between the trees of the eco reserve and the forest island
  for (const id of ['eco', 'forest'] as IslandKind[]) {
    const I = island(id);
    k.setIsland(id);
    for (let t = 0; t < 600; t++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * (I.radius - 1.5);
      const x = I.cx + Math.cos(a) * d;
      const z = I.cz + Math.sin(a) * d;
      if (!k.trees.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 2.4)) continue;
      if (rnd() < 0.55) {
        if (k.free(x, z, 0.3, { keep: false })) put('fern_a', x, z, 0.36, 0.75 + rnd() * 0.45, 0.3);
      } else clump(x, z);
    }
  }
}
