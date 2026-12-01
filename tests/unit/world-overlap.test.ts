import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createQuery, updateQuery } from '../../src/engine/ecs';
import { parseGlb } from '../../src/engine/assets/glb';
import { packGlb, type PackedMesh } from '../../src/engine/assets/pack';
import type { MeshData } from '../../src/engine/renderer/meshBuilder';
import type { Renderer } from '../../src/engine/renderer/renderer';
import type { WeatherEffects } from '../../src/engine/effects/particles';
import { FirstSnowScene, NET, SCENE_ASSETS, iceGap, inAnyMountain } from '../../src/game/firstSnow';
import { RAIL_ROUTE, RAIL_ROUTE_INNER } from '../../src/game/rail/railMesh';
import { inLineStation, nearIslandLine } from '../../src/game/rail/islandLine';

/**
 * World overlap audit (docs/DECOR_RULES.md): builds the real scene headlessly (fake renderer, real GLB bounds) and
 * checks every static thing it placed, by what is actually spawned rather than by the layout's own bookkeeping:
 *   box        building / prop footprints overlapping each other
 *   canopy     conifer or bush branches growing into a wall; a lamp or pole poking up through a conifer
 *   cover      grass, ferns, reeds and flowers growing out of a base, a trunk or a post
 *   base       trunks, bushes, rocks, posts and gifts inside or within 0.45 m of a footprint (posts and gifts: inside)
 *   trunk      tree trunks, bushes, rocks and posts closer than 0.45 m to each other (bases touching)
 *   road       on a carriageway, sidewalk, zebra or junction corner asphalt
 *   rail       on the town railway tracks; bridge: on a bridge deck; line: on Island Line stairs / platforms or
 *              something tall under its viaduct
 *   door       inside a door zone (1.8 m wide, 2.8 m deep in front of a door)
 *   gift       a gift on the ground with no real tree beside it
 *   ground     floating or buried (base height against walkHeight, corners of big footprints)
 *   water      standing on a pond's ice or in the lagoon; island: off the land; mountain: inside a tunnel mountain
 *              (only trees may stand on its slopes)
 *   zone       inside the mall's parking bays, turning aprons, forecourt or light tunnel
 *   dup        the same thing twice at the same spot
 */

type Role = 'building' | 'prop' | 'gift' | 'tree' | 'bush' | 'cover' | 'rock' | 'post' | 'poles' | 'zone' | 'flat' | 'dynamic';

/** Audit role per mesh label (asset id or procedural mesh label); first matching pattern wins. */
const ROLES: [RegExp, Role][] = [
    [/^(clouds|terrain-|ice-|cliffs-|paths-|bridges$|roads$|ferry-docks$|rail-track|rail-crossings|island-line-|line-station-|character-focus-ring$)/, 'flat'],
  [/^interior-/, 'flat'],
  [/^(traffic-signals|plaza|picnic-|snow-angel|stones-|field-|farm-plot-|eco-mountain|rail-mountain|tropical-string-lights)/, 'flat'],
  [/^(mall-forecourt|mall-parking|mall-apron|mall-light-tunnel)$/, 'zone'],
    [/^(villager_|ferry-boat$|santa_|sleigh_|sparkle_|pigeon_|bicycle_|snowball_|cup_|train|reindeer_|deer_|fox_|rabbit_|bus_a)/, 'dynamic'],
  [/^(swingseat_|carouselhorse_|turtle|ferris-cabin|ferris-wheel|balloon-|leaf|rein-|ladder-|barrier-|crossing-lamp|signal-lens)/, 'dynamic'],
  [/^gift_/, 'gift'],
  [/^(pine|fir|spruce|birch|poplar|roundtree|palm|herotree)_/, 'tree'],
  [/^(shrub|holly|topiary|hibiscus)_/, 'bush'],
  [/^(grass|fern|reeds|heather|hellebore)_/, 'cover'],
  [/^(rock|stump)_/, 'rock'],
  [/^(streetlamp|lantern|signpost|scarecrow|mailbox|birdfeeder)_|^tiki-torch$/, 'post'],
  [/^lightpoles_/, 'poles'],
  [/^(cottage|bakery|tudor|church|postoffice|toyshop|bluecottage|barn|greenhouse|mall|beachhut|stall|busstop|candycart)_/, 'building'],
  [/^(choirstand|carousel|cabin)_|^(rail-station|eco-lookout|ferris-frame)$/, 'building'],
  [/^(bench|logbench|cafetable|woodpile|gardenbed|picket|fence|sled|haybale|cornrow|pumpkins|snowfort|slide|seesaw|bike-parking)(_|$)/, 'prop'],
  [/^(springrider|swingframe|parasol|car|van|campfire|brazier|snowman|planter|poinsettia|hedge)_|^(sandcastle|eco-sign)$/, 'prop'],
  [/^woodcut-(axe|log)$/, 'dynamic'],
];

/** Trunk radius (m, before scale) for trees; bushes and rocks use their bounds. */
const TRUNK: Record<string, number> = { herotree: 0.5, palm: 0.16 };
const SPACING = 0.45;
/** trees with branches down to the ground */
const CONIFER = /^(pine|fir|spruce|herotree)_/;

interface Thing {
  id: number;
  label: string;
  role: Role;
  x: number;
  y: number;
  z: number;
  rot: number;
  s: number;
  /** footprint (local, scaled) */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** base circle radius for round things */
  r: number;
  /** canopy radius (bounds) for trees and bushes */
  canopy: number;
  height: number;
}
interface Violation {
  check: string;
  a: string;
  b?: string;
  at: [number, number];
  detail?: string;
}

/** Known, justified exceptions: [check, label a, label b or '', x, z, reason]. Matched within 1.5 m. */
const ALLOW: [string, string, string, number, number, string][] = [
  ['road', 'rail-station', '', -44.33, -22.33, 'the station forecourt meets the boulevard sidewalk: the way in from the street'],
  ['zone', 'streetlamp_a', 'mall-forecourt', 108.01, 36.41, 'planned lamp at the forecourt corner by the aisle (layoutMall)'],
  ['zone', 'streetlamp_a', 'mall-forecourt', 111.49, 27.8, 'planned lamp at the forecourt corner by the aisle (layoutMall)'],
];

const ROOT = process.cwd();

function loadMeshes(): Record<string, PackedMesh> {
  const meshes: Record<string, PackedMesh> = {};
  for (const id of SCENE_ASSETS) {
    const file = path.join(ROOT, 'assets', 'runtime', `${id}.glb`);
    if (!fs.existsSync(file)) continue;
    const b = fs.readFileSync(file);
    meshes[id] = packGlb(parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
  }
  return meshes;
}

function roleOf(label: string): Role | null {
  for (const [re, role] of ROLES) if (re.test(label)) return role;
  return null;
}

const rotate = (x: number, z: number, rot: number): [number, number] => [Math.cos(rot) * x + Math.sin(rot) * z, -Math.sin(rot) * x + Math.cos(rot) * z];
const toLocal = (t: Thing, x: number, z: number): [number, number] => {
  const dx = x - t.x;
  const dz = z - t.z;
  const c = Math.cos(t.rot);
  const s = Math.sin(t.rot);
  return [c * dx - s * dz, s * dx + c * dz];
};
const corners = (t: Thing, shrink: number): [number, number][] =>
  [
    [t.minX + shrink, t.minZ + shrink],
    [t.maxX - shrink, t.minZ + shrink],
    [t.maxX - shrink, t.maxZ - shrink],
    [t.minX + shrink, t.maxZ - shrink],
  ].map(([lx, lz]) => {
    const [ox, oz] = rotate(lx!, lz!, t.rot);
    return [t.x + ox, t.z + oz] as [number, number];
  });

/** Penetration depth of two oriented boxes (separating axis test); <= 0 when apart. */
function boxDepth(a: Thing, b: Thing, shrink: number): number {
  const A = corners(a, shrink);
  const B = corners(b, shrink);
  let depth = Infinity;
  for (const P of [A, B]) {
    for (let i = 0; i < 2; i++) {
      const ex = P[i + 1]![0] - P[i]![0];
      const ez = P[i + 1]![1] - P[i]![1];
      const l = Math.hypot(ex, ez) || 1;
      const nx = -ez / l;
      const nz = ex / l;
      let a0 = Infinity;
      let a1 = -Infinity;
      let b0 = Infinity;
      let b1 = -Infinity;
      for (const [x, z] of A) {
        const p = x * nx + z * nz;
        a0 = Math.min(a0, p);
        a1 = Math.max(a1, p);
      }
      for (const [x, z] of B) {
        const p = x * nx + z * nz;
        b0 = Math.min(b0, p);
        b1 = Math.max(b1, p);
      }
      depth = Math.min(depth, Math.min(a1, b1) - Math.max(a0, b0));
      if (depth <= 0) return depth;
    }
  }
  return depth;
}

/** Round buildings (a carousel): judged by a circle of their bounds' half size, not by the square round it. */
const ROUND = /^carousel_/;

/** Signed distance from a point to a box footprint (negative inside). */
function boxDistance(t: Thing, x: number, z: number): number {
  if (ROUND.test(t.label)) return Math.hypot(x - t.x, z - t.z) - Math.max(-t.minX, t.maxX, -t.minZ, t.maxZ);
  const [lx, lz] = toLocal(t, x, z);
  const dx = Math.max(t.minX - lx, 0, lx - t.maxX);
  const dz = Math.max(t.minZ - lz, 0, lz - t.maxZ);
  if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
  return -Math.min(lx - t.minX, t.maxX - lx, lz - t.minZ, t.maxZ - lz);
}

/** Base sample points of a thing (grid over a box, rim of a circle). */
function samples(t: Thing): [number, number][] {
  if (t.role === 'building' || t.role === 'prop' || t.role === 'gift') {
    const out: [number, number][] = [];
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 4; j++) {
        const [ox, oz] = rotate(t.minX + 0.05 + ((t.maxX - t.minX - 0.1) * i) / 4, t.minZ + 0.05 + ((t.maxZ - t.minZ - 0.1) * j) / 4, t.rot);
        out.push([t.x + ox, t.z + oz]);
      }
    }
    return out;
  }
  if (t.role === 'poles') {
    return [-1.62, 1.62].map((sx) => {
      const [ox, oz] = rotate(sx * t.s, 0, t.rot);
      return [t.x + ox, t.z + oz] as [number, number];
    });
  }
  const out: [number, number][] = [[t.x, t.z]];
  for (let k = 0; k < 4; k++) out.push([t.x + Math.cos(k * 1.57) * t.r * 0.8, t.z + Math.sin(k * 1.57) * t.r * 0.8]);
  return out;
}

function segDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function onGroundRail(x: number, z: number): boolean {
  if (Math.hypot(x, z) < 40) return false;
  for (const route of [RAIL_ROUTE, RAIL_ROUTE_INNER]) {
    for (let i = 0; i < route.length; i++) {
      const a = route[i]!;
      const b = route[(i + 1) % route.length]!;
      if (Math.abs(a[0] - x) > 6 && Math.abs(b[0] - x) > 6) continue;
      if (segDistance(x, z, a[0], a[1], b[0], b[1]) < 1.0) return true;
    }
  }
  return false;
}

/**
 * The road (id) whose carriageway or sidewalk is under (x, z), or ''. Unlike NET.paved this has no round cap past
 * the end of an open road (a spur that ends at another road's centre line paints nothing beyond it).
 */
function pavedBy(x: number, z: number): string {
  const d = NET.distances(x, z);
  for (let i = 0; i < d.length; i++) {
    const r = NET.roads[i]!;
    if (d[i]! > r.half + r.spec.walk) continue;
    if (!r.spec.closed) {
      const S = r.samples;
      const a = S[0]!;
      const b = S[S.length - 1]!;
      const beyond = (p: typeof a, q: typeof a): boolean => (x - p.x) * (p.x - q.x) + (z - p.z) * (p.z - q.z) > 0;
      const cap = r.half + r.spec.walk + 0.01;
      if (Math.hypot(x - a.x, z - a.z) < cap && beyond(a, S[1]!)) continue;
      if (Math.hypot(x - b.x, z - b.z) < cap && beyond(b, S[S.length - 2]!)) continue;
    }
    return r.spec.id;
  }
  return '';
}

/** Build the scene and run every check. */
export function auditWorld(): { things: Thing[]; violations: Violation[]; unknown: string[]; allowed: number } {
  const meshes = loadMeshes();
  const labels: string[] = [];
  const bounds: { min: number[]; max: number[] }[] = [];
  const renderer = {
    addMesh(m: MeshData | PackedMesh, label = 'mesh'): number {
      labels.push(label);
      bounds.push({ min: [...m.bounds.min], max: [...m.bounds.max] });
      return labels.length - 1;
    },
    setInstances() {},
    frame: { setVec() {}, setLightData() {}, lightCount: 0 },
  } as unknown as Renderer;
  const weather = { wind: [0, 0], setSmokeEmitters() {}, setClearZone() {} } as unknown as WeatherEffects;
  const scene = new FirstSnowScene(renderer, weather, meshes);
  const q = createQuery(scene.world, [scene.c.Transform, scene.c.Renderable] as const);
  updateQuery(q);
  const T = scene.c.Transform;
  const R = scene.c.Renderable;
  const things: Thing[] = [];
  const unknown = new Set<string>();
  for (let k = 0; k < q.count; k++) {
    const i = q.entities[k]!;
    const label = labels[R.mesh[i]!] ?? `mesh${R.mesh[i]}`;
    const role = roleOf(label);
    if (!role) {
      unknown.add(label);
      continue;
    }
    if (role === 'dynamic' || (R.flags[i]! & 1) === 0) continue;
    const b = bounds[R.mesh[i]!]!;
    const s = T.scale[i]!;
    const half = Math.max(-b.min[0]!, b.max[0]!, -b.min[2]!, b.max[2]!) * s;
    const fam = label.split('_')[0]!;
    let r = half;
    if (role === 'tree') r = (TRUNK[fam] ?? 0.13) * s;
    else if (role === 'bush' || role === 'rock') r = half * 0.7;
    else if (role === 'cover') r = half * 0.55;
    else if (role === 'post') r = Math.min(0.18, half);
    things.push({
      id: i, label, role, x: T.x[i]!, y: T.y[i]!, z: T.z[i]!, rot: T.rotY[i]!, s,
      minX: b.min[0]! * s, maxX: b.max[0]! * s, minZ: b.min[2]! * s, maxZ: b.max[2]! * s,
      r, canopy: half, height: (b.max[1]! - b.min[1]!) * s,
    });
  }
  // the static set only (built once; nothing has moved yet)
  const v: Violation[] = [];
  const add = (check: string, a: Thing, b?: Thing, detail?: string): void => {
    const where = b && b.role !== 'zone' ? ` (other at ${b.x.toFixed(2)}, ${b.z.toFixed(2)})` : '';
    v.push({ check, a: a.label, b: b?.label, at: [+a.x.toFixed(2), +a.z.toFixed(2)], detail: (detail ?? '') + where });
  };
  const ground = (x: number, z: number): number => scene.walkHeight(x, z);
  const solid = things.filter((t) => t.role !== 'flat' && t.role !== 'zone');
  // spatial hash for pair checks
  const CELL = 4;
  const grid = new Map<string, Thing[]>();
  const reach = (t: Thing): number => {
    if (t.role === 'building' || t.role === 'prop' || t.role === 'gift') return Math.max(-t.minX, t.maxX, -t.minZ, t.maxZ) * 1.42 + 0.6;
    return (t.role === 'poles' ? 1.7 * t.s : t.r) + 0.6;
  };
  for (const t of solid) {
    const e = reach(t);
    for (let cx = Math.floor((t.x - e) / CELL); cx <= Math.floor((t.x + e) / CELL); cx++) {
      for (let cz = Math.floor((t.z - e) / CELL); cz <= Math.floor((t.z + e) / CELL); cz++) {
        const key = `${cx},${cz}`;
        let list = grid.get(key);
        if (!list) grid.set(key, (list = []));
        list.push(t);
      }
    }
  }
  const seen = new Set<string>();
  const stacked = (t: Thing): boolean => t.role === 'gift' && t.y > ground(t.x, t.z) + 0.08;
  const boxy = (t: Thing): boolean => t.role === 'building' || t.role === 'prop' || t.role === 'gift';
  const round = (t: Thing): boolean => t.role === 'tree' || t.role === 'bush' || t.role === 'rock' || t.role === 'post';
  const circles = (t: Thing): [number, number, number][] =>
    t.role === 'poles' ? samples(t).map(([x, z]) => [x, z, 0.08] as [number, number, number]) : [[t.x, t.z, t.r]];
  for (const list of grid.values()) {
    for (let p = 0; p < list.length; p++) {
      for (let q2 = p + 1; q2 < list.length; q2++) {
        let a = list[p]!;
        let b = list[q2]!;
        const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (a.label === b.label && Math.hypot(a.x - b.x, a.z - b.z) < 0.05 && Math.abs(a.y - b.y) < 0.05) {
          add('dup', a, b);
          continue;
        }
        if (stacked(a) || stacked(b)) continue;
        if (boxy(a) && boxy(b)) {
          const d = boxDepth(a, b, 0.04);
          if (d > 0.04) add('box', a, b, `depth ${d.toFixed(2)}`);
          continue;
        }
        if (boxy(b) && !boxy(a)) [a, b] = [b, a];
        // ground cover grows anywhere round other plants and in clumps, but never inside a base, a trunk or a post
        if (a.role === 'cover' || b.role === 'cover') {
          const [c, o] = a.role === 'cover' ? [a, b] : [b, a];
          if (o.role === 'cover') continue;
          const inside = boxy(o) ? boxDistance(o, c.x, c.z) < c.r * 0.6 : circles(o).some(([x, z, r]) => Math.hypot(x - c.x, z - c.z) < r + c.r * 0.6);
          if (inside) add('cover', c, o);
          continue;
        }
        if (boxy(a)) {
          // b is round (or poles): trees, bushes and rocks keep 0.45 m from a footprint; posts stay out of it; gifts
          // belong under a tree, so a gift only must not cut into the trunk
          for (const [x, z, r] of circles(b)) {
            const gap = boxDistance(a, x, z) - r;
            const need = a.role !== 'gift' && (b.role === 'tree' || b.role === 'bush' || b.role === 'rock') ? SPACING : 0;
            if (gap < need - 1e-6) {
              add('base', b, a, `gap ${gap.toFixed(2)}`);
              break;
            }
          }
          // a conifer's or bush's lowest branches never grow into a wall (walls taken 0.3 m inside the roof's bounds)
          if (a.role === 'building' && (b.role === 'bush' || (b.role === 'tree' && CONIFER.test(b.label)))) {
            const into = 0.3 - (boxDistance(a, b.x, b.z) - b.canopy * 0.75);
            if (into > 0.15) add('canopy', b, a, `into ${into.toFixed(2)}`);
          }
          continue;
        }
        // both round: bases apart, trunks at least 0.45 m apart
        const ca = circles(a);
        const cb = circles(b);
        let hit = '';
        for (const [ax, az, ar] of ca) {
          for (const [bx, bz, br] of cb) {
            const d = Math.hypot(ax - bx, az - bz);
            if (d < SPACING || d < ar + br) hit = `d ${d.toFixed(2)}`;
          }
        }
        if (hit && (round(a) || a.role === 'poles') && (round(b) || b.role === 'poles')) add('trunk', a, b, hit);
        // a lamp, sign or light pole never pokes up through a conifer's branches
        for (const [tree, post] of [[a, b], [b, a]] as [Thing, Thing][]) {
          if (tree.role !== 'tree' || !CONIFER.test(tree.label) || (post.role !== 'post' && post.role !== 'poles')) continue;
          for (const [x, z] of circles(post)) {
            const d = Math.hypot(x - tree.x, z - tree.z);
            if (d < tree.canopy * 0.7 && d >= SPACING) add('canopy', post, tree, `d ${d.toFixed(2)}`);
          }
        }
      }
    }
  }
  // per thing: roads, rail, bridges, Island Line, water, island, ground
  const zones = things.filter((t) => t.role === 'zone');
  const doors = scene.doors;
  const mountains = things.filter((m) => m.label === 'eco-mountain' || m.label === 'rail-mountain');
  for (const t of solid) {
    // thin posts stand where their pole is; everything else by its whole base
    const pts = t.role === 'post' ? [[t.x, t.z] as [number, number]] : samples(t);
    const onBridge = pts.some(([x, z]) => scene.onSpan(x, z, 0));
    const bridgeLantern = t.label === 'lantern_a' && onBridge;
    // trees on a mountain stand on its slopes, above the tunnel road; nothing else stands inside its outline
    const inMountain = mountains.some((m) => Math.hypot(t.x - m.x, t.z - m.z) < Math.max(-m.minX, m.maxX, -m.minZ, m.maxZ) * 0.95);
    const aloft = inMountain && t.y > ground(t.x, t.z) + 1;
    if (!(t.role === 'tree' && aloft) && pts.some(([x, z]) => inAnyMountain(scene.mountains, x, z, 0))) {
      add('mountain', t, undefined, 'inside a tunnel mountain');
    }
    if (!bridgeLantern && !aloft) {
      const road = pts.map(([x, z]) => pavedBy(x, z)).find((id) => id);
      if (road) add('road', t, undefined, road);
      else if (pts.some(([x, z]) => NET.onJunctionAsphalt(x, z))) add('road', t, undefined, 'junction corner asphalt');
      if (onBridge) add('bridge', t);
    }
    if (t.label !== 'rail-station' && pts.some(([x, z]) => onGroundRail(x, z))) add('rail', t);
    if (pts.some(([x, z]) => inLineStation(x, z, 0))) add('line', t, undefined, 'stairs or platform');
    else if (t.height > 2.5 && pts.some(([x, z]) => nearIslandLine(x, z, 1.4))) add('line', t, undefined, 'tall thing under the viaduct');
    const isl = scene.islandAt(t.x, t.z, 0);
    if (!isl && !bridgeLantern) add('island', t, undefined, 'off the land');
    // on the ice sheet or in the lagoon (reeds stand on the bank just outside it)
    if (isl && pts.some(([x, z]) => iceGap(isl.id, x - isl.cx, z - isl.cz) < 0)) add('water', t);
    // ground: base at the walk height (bridge lanterns, stacked gifts, parked cars and mountain trees excepted)
    if (!bridgeLantern && !stacked(t) && !inMountain && !/^(car|van)_/.test(t.label)) {
      const g = ground(t.x, t.z);
      if (Math.abs(t.y - g) > 0.06) add('ground', t, undefined, `y ${t.y.toFixed(2)} ground ${g.toFixed(2)}`);
      else if (boxy(t) && t.maxX - t.minX > 1) {
        let lo = Infinity;
        let hi = -Infinity;
        for (const [x, z] of corners(t, 0.05)) {
          const h = ground(x, z);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        if (hi - t.y > 0.25) add('ground', t, undefined, `buried corner ${(hi - t.y).toFixed(2)}`);
        else if (t.y - lo > 0.3) add('ground', t, undefined, `floating corner ${(t.y - lo).toFixed(2)}`);
      }
    }
    // doors: nothing stands in front of a door (the house itself excepted)
    for (const d of doors) {
      let fx = d.x - d.face[0];
      let fz = d.z - d.face[1];
      const l = Math.hypot(fx, fz) || 1;
      fx /= l;
      fz /= l;
      if (Math.hypot(t.x - d.x, t.z - d.z) > 12) continue;
      if (t.role === 'building' && Math.hypot(t.x - d.face[0], t.z - d.face[1]) < 0.05) continue;
      const hitDoor = (x: number, z: number): boolean => {
        const along = (x - d.x) * fx + (z - d.z) * fz;
        const across = Math.abs(-(x - d.x) * fz + (z - d.z) * fx);
        return along > -0.3 && along < 2.8 && across < 0.9;
      };
      // round things (trunks, posts) by where they stand, footprints by their whole base
      const at: [number, number][] = boxy(t) ? pts : circles(t).map(([x, z]) => [x, z]);
      if (at.some(([x, z]) => hitDoor(x, z))) {
        add('door', t, undefined, d.id);
        break;
      }
    }
    // mall zones: only parked cars in the bays, nothing on the forecourt or the aprons, nothing in the light tunnel
    for (const zn of zones) {
      if (/^(car|van)_/.test(t.label) && zn.label === 'mall-parking') continue;
      if (t.label === 'mall_a' && zn.label === 'mall-forecourt') continue;
      if (pts.some(([x, z]) => boxDistance(zn, x, z) < -0.05)) add('zone', t, zn);
    }
  }
  // gifts only round a real tree
  const trees = things.filter((t) => t.role === 'tree' && /^(herotree|fir|pine|spruce)_/.test(t.label));
  for (const g of things.filter((t) => t.role === 'gift' && !stacked(t))) {
    if (!trees.some((t) => Math.hypot(t.x - g.x, t.z - g.z) < t.canopy + 1.7)) add('gift', g, undefined, 'no tree');
  }
  // the allow-list
  let allowed = 0;
  const left = v.filter((x) => {
    const ok = ALLOW.some(([check, a, b, ax, az]) => check === x.check && a === x.a && (!b || b === x.b) && Math.hypot(ax - x.at[0], az - x.at[1]) < 1.5);
    if (ok) allowed++;
    return !ok;
  });
  return { things, violations: left, unknown: [...unknown], allowed };
}

describe('world overlap audit', () => {
  it('places nothing illogically (DECOR_RULES)', () => {
    const { things, violations, unknown, allowed } = auditWorld();
    const by: Record<string, number> = {};
    for (const x of violations) by[x.check] = (by[x.check] ?? 0) + 1;
    const counts: Record<string, number> = {};
    for (const t of things) counts[t.role] = (counts[t.role] ?? 0) + 1;
    if (process.env.DT_AUDIT_VERBOSE) {
      console.log('things by role', JSON.stringify(counts), 'allowed', allowed);
      console.log('violations by check', JSON.stringify(by));
      for (const x of violations) {
        console.log(`${x.check.padEnd(6)} ${x.a.padEnd(16)} ${(x.b ?? '').padEnd(16)} ${x.at.join(', ').padEnd(16)} ${x.detail ?? ''}`);
      }
    }
    expect(unknown, 'unclassified mesh labels: add them to ROLES').toEqual([]);
    expect(violations.map((x) => `${x.check} ${x.a} ${x.b ?? ''} @ ${x.at.join(',')} ${x.detail ?? ''}`)).toEqual([]);
  }, 180_000);
});
