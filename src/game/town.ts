import { LAYOUT, NET, rotate, type FirstSnowScene, type Seat } from './firstSnow';
import type { IslandKind } from './islands';
import type { NavGraph, NavNode, ShopSpot, SwingSeat, Town } from './villagers';

/**
 * Walk graphs for the villagers (owner feedback: people walk the sidewalks together, cross only at zebra
 * crossings, never stand on the road). Nodes run along both sidewalks of every road, stitched at junctions;
 * crossing edges are flagged so the villager system waits at the curb for traffic. Activity spots (stall,
 * fire, carols, snowball field, pond, benches, doors) hang off the nearest sidewalk node with a clear line.
 * Three towns: the main island, the east islands (R1) and the west islands (R2); each owns its activities.
 * The lively pass added two more of its own: the mall island and the eco reserve (each linked to the main island
 * only, so each is a town by itself).
 */
interface TownConfig {
  islands: IslandKind[];
  stall?: { queue0: [number, number]; vendor: [number, number]; face: [number, number] };
  fire?: [number, number];
  carol?: { at: [number, number]; face: [number, number] };
  snowball?: { a: [number, number]; b: [number, number] };
  pond?: { cx: number; cz: number; rx: number; rz: number; view: [number, number] };
  seats: Seat[];
  spots: { id: string; at: [number, number]; face?: [number, number]; dwell?: [number, number]; social?: boolean }[];
  plazaRing?: { cx: number; cz: number; r: number; from?: number; to?: number };
  duel?: { a: [number, number]; b: [number, number] };
  /** window-shopping spots of this town (the main town uses the scene's shop fronts) */
  shops?: ShopSpot[];
}

/** Scene swing seats, angels and shovel paths of the given islands, in the shapes the villager system expects. */
function interactions(scene: FirstSnowScene, islands: IslandKind[]): { swings: SwingSeat[]; angels: { x: number; z: number; rotY: number }[]; shovel: [number, number][][] } {
  const local = new Map<number, number>();
  scene.swings.forEach((s, i) => {
    if (islands.includes(s.island)) local.set(i, local.size);
  });
  const swings: SwingSeat[] = [];
  scene.swings.forEach((s, i) => {
    if (!local.has(i)) return;
    swings.push({ x: s.x, z: s.z, rotY: s.rotY, groundY: s.groundY, pivotY: s.pivotY, seat: s.seat, pair: local.get(s.pair) });
  });
  return {
    swings,
    angels: scene.angels.filter((a) => islands.includes(a.island)).map((a) => ({ x: a.x, z: a.z, rotY: a.rotY })),
    shovel: scene.shovelPaths.filter((p) => islands.includes(p.island)).map((p) => p.pts),
  };
}

export function buildTowns(scene: FirstSnowScene): { main: Town; east: Town; west: Town; mall: Town | null; eco: Town | null } {
  const S = scene.spots;
  const I = scene.islandSpots;
  const main = buildRoadTown(scene, {
    islands: ['main'],
    stall: S.stallQueue0 && S.stallVendor && S.stallFace ? { queue0: S.stallQueue0, vendor: S.stallVendor, face: S.stallFace } : undefined,
    fire: S.fire,
    carol: S.carol ? { at: S.carol, face: S.carolFace ?? [0, 0] } : undefined,
    snowball: S.snowballA && S.snowballB ? { a: S.snowballA, b: S.snowballB } : undefined,
    pond: { cx: LAYOUT.pond.cx, cz: LAYOUT.pond.cz, rx: LAYOUT.pond.rx, rz: LAYOUT.pond.rz, view: polarFrom(LAYOUT.pond.cx, LAYOUT.pond.cz, -2.4, -3.0) },
    seats: scene.seats,
    spots: [
      ...(S.busStop ? [{ id: 'bus_stop', at: offset(S.busStop, 1.6), dwell: [6, 12] as [number, number], face: [0, 0] as [number, number] }] : []),
      ...(S.bikeParking ? [{ id: 'bike_parking', at: offset(S.bikeParking, 1.15), dwell: [4, 8] as [number, number], face: [S.bikeParking[0], S.bikeParking[1]] as [number, number], social: true }] : []),
      ...(S.reindeerPen ? [{ id: 'reindeer_pen', at: S.reindeerPen, dwell: [6, 12] as [number, number], face: [S.reindeerPen[0] - 2.9, S.reindeerPen[1]] as [number, number], social: true }] : []),
      ...scene.shops.map((s) => ({ id: `shop_${s.id}`, at: [s.x, s.z] as [number, number], face: s.face, dwell: [5, 10] as [number, number] })),
    ],
    // walkway round the big square, between the benches and the stalls, open where the carol stage and its crowd are
    plazaRing: { cx: 0, cz: 0, r: 8.7, from: 138, to: 428 },
    duel: S.duelA && S.duelB ? { a: S.duelA, b: S.duelB } : undefined,
  });
  const m = I.market ?? {};
  const h = I.hamlet ?? {};
  const w = I.workshop ?? {};
  const east = buildRoadTown(scene, {
    islands: ['market', 'hamlet', 'workshop'],
    stall: m.stallQueue0 && m.stallVendor0 ? { queue0: m.stallQueue0, vendor: m.stallVendor0, face: m.stallVendor0 } : undefined,
    fire: m.fire,
    carol: h.church ? { at: h.church, face: h.square ?? h.church } : undefined,
    snowball: m.snowballA && m.snowballB ? { a: m.snowballA, b: m.snowballB } : undefined,
    seats: [...(scene.islandSeats.market ?? []), ...(scene.islandSeats.hamlet ?? []), ...(scene.islandSeats.workshop ?? [])],
    spots: [
      ...(m.hub ? [{ id: 'market_square', at: m.hub, dwell: [4, 8] as [number, number], face: m.tree, social: true }] : []),
      ...(h.square ? [{ id: 'hamlet_square', at: offset(h.square, 1.4), dwell: [4, 8] as [number, number], face: h.square, social: true }] : []),
      ...(w.yard ? [{ id: 'workshop_yard', at: w.yard, dwell: [5, 9] as [number, number], social: true }] : []),
      ...(w.paddock ? [{ id: 'paddock', at: offset(w.paddock, 2.9), dwell: [6, 12] as [number, number], face: w.paddock, social: true }] : []),
    ],
  });
  const f = I.forest ?? {};
  const l = I.lake ?? {};
  const fa = I.farm ?? {};
  const lakePond = scene.lakePond();
  const west = buildRoadTown(scene, {
    islands: ['forest', 'lake', 'farm'],
    stall: l.stallQueue0 && l.stallVendor0 ? { queue0: l.stallQueue0, vendor: l.stallVendor0, face: l.stallVendor0 } : undefined,
    fire: f.fire,
    snowball: l.snowballA && l.snowballB ? { a: l.snowballA, b: l.snowballB } : undefined,
    pond: lakePond ? { ...lakePond, view: l.pondView ?? [lakePond.cx, lakePond.cz - lakePond.rz - 1.4] } : undefined,
    seats: [...(scene.islandSeats.forest ?? []), ...(scene.islandSeats.lake ?? []), ...(scene.islandSeats.farm ?? [])],
    spots: [
      ...(f.hillTop && f.stairsFoot ? [{ id: 'stairs_foot', at: f.stairsFoot }, { id: 'hill_top', at: f.hillTop, dwell: [5, 10] as [number, number], social: true }] : []),
      ...(fa.yard ? [{ id: 'farm_yard', at: fa.yard, dwell: [5, 9] as [number, number], social: true }] : []),
    ],
  });
  return { main, east, west, mall: mallTown(scene), eco: ecoTown(scene) };
}

/** Spots every town needs, or no town at all: an activity without its spot would send people towards the origin. */
function needs(S: Record<string, [number, number]>, keys: string[]): boolean {
  return keys.every((k) => !!S[k]);
}

/**
 * The mall island's own town (its bridge leads to the main island only): shoppers queue at the Christmas market's
 * stalls and browse the others, warm up at the brazier, sing by the market tree, sit facing the Ferris wheel, and
 * the kids have a snowball fight on the open snow.
 */
function mallTown(scene: FirstSnowScene): Town | null {
  const S = scene.islandSpots.mall ?? {};
  if (!needs(S, ['stallQueue0', 'stallVendor0', 'fire', 'marketFront', 'marketTree', 'snowballA', 'snowballB'])) return null;
  const shops: ShopSpot[] = [1, 2, 3].flatMap((k) => {
    const q = S[`stallQueue${k}`];
    const v = S[`stallVendor${k}`];
    return q && v ? [{ id: `mall${k}`, x: q[0], z: q[1], face: v }] : [];
  });
  return buildRoadTown(scene, {
    islands: ['mall'],
    stall: { queue0: S.stallQueue0!, vendor: S.stallVendor0!, face: S.stallVendor0! },
    fire: S.fire,
    carol: { at: S.marketFront!, face: S.marketTree! },
    snowball: { a: S.snowballA!, b: S.snowballB! },
    seats: scene.islandSeats.mall ?? [],
    spots: [
      { id: 'market_square', at: S.marketFront!, dwell: [4, 9], face: S.marketTree, social: true },
      ...(S.wheelView && S.wheel ? [{ id: 'wheel_view', at: S.wheelView, dwell: [6, 12] as [number, number], face: S.wheel, social: true }] : []),
      ...shops.map((s) => ({ id: `shop_${s.id}`, at: [s.x, s.z] as [number, number], face: s.face, dwell: [5, 10] as [number, number] })),
    ],
    shops,
  });
}

/**
 * The eco reserve's town: hikers buy cocoa at the ranger's hut, warm up at the campfire, sing at the lodge door,
 * climb to the lookout's foot and sit looking at the mountain; children throw snowballs on the meadow.
 */
function ecoTown(scene: FirstSnowScene): Town | null {
  const S = scene.islandSpots.eco ?? {};
  const door = scene.doors.find((d) => d.island === 'eco');
  if (!door || !needs(S, ['stallQueue0', 'stallVendor0', 'fire', 'snowballA', 'snowballB'])) return null;
  const ox = door.x - door.face[0];
  const oz = door.z - door.face[1];
  const l = Math.hypot(ox, oz) || 1;
  return buildRoadTown(scene, {
    islands: ['eco'],
    stall: { queue0: S.stallQueue0!, vendor: S.stallVendor0!, face: S.stallVendor0! },
    fire: S.fire,
    carol: { at: [door.x + (ox / l) * 1.3, door.z + (oz / l) * 1.3], face: [door.x, door.z] },
    snowball: { a: S.snowballA!, b: S.snowballB! },
    seats: scene.islandSeats.eco ?? [],
    spots: [
      ...(S.lookoutFoot && S.lookout
        ? [{ id: 'lookout_foot', at: S.lookoutFoot, dwell: [6, 12] as [number, number], face: S.lookout, social: true }]
        : []),
      ...(S.meadow ? [{ id: 'meadow', at: S.meadow, dwell: [5, 10] as [number, number], social: true }] : []),
    ],
  });
}

/**
 * Join the parts of a walk graph nothing linked to the rest (2026-11-30: the plaza promenade inside the main
 * roundabout, the market's fire, stall and square behind its stalls, café seats whose front lands on the table, and
 * more; anyone sent there had no route, walked straight at it and stuck against the kerb or a wall). Each cut-off
 * part searches a grid over walkable ground of the town (never a carriageway, so no new road crossings) for the
 * nearest node of another part, and the path found is added as a few nodes joined by clear straight lines. Two
 * sides of a road with no zebra between them stay apart: no walkable path joins them.
 */
function joinCutOff(
  nodes: NavNode[],
  edges: [string, string][],
  add: (id: string, x: number, z: number) => string,
  link: (a: string, b: string) => void,
  open: (x: number, z: number) => boolean,
  clear: (ax: number, az: number, bx: number, bz: number) => boolean,
): void {
  const CELL = 0.4;
  const REACH = 16;
  const key = (cx: number, cz: number): number => (cx + 4096) * 8192 + (cz + 4096);
  let added = 0;
  // parts that found no way out (named by their first node): searched once
  const stuck = new Set<string>();
  for (let pass = 0; pass < 64; pass++) {
    const parent = new Map<string, string>(nodes.map((n) => [n.id, n.id]));
    const find = (a: string): string => {
      let r = a;
      while (parent.get(r) !== r) r = parent.get(r)!;
      return r;
    };
    for (const [a, b] of edges) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(ra, rb);
    }
    const parts = new Map<string, NavNode[]>();
    for (const n of nodes) {
      const r = find(n.id);
      let list = parts.get(r);
      if (!list) parts.set(r, (list = []));
      list.push(n);
    }
    if (parts.size <= 1) return;
    // smallest cut-off part first; the biggest (the town's sidewalks) never needs to reach out
    const ordered = [...parts.entries()].sort((a, b) => a[1].length - b[1].length);
    let joined = false;
    for (const [root, part] of ordered.slice(0, -1)) {
      if (stuck.has(part[0]!.id)) continue;
      // other parts' nodes by grid cell (the goal of the search)
      const goal = new Map<number, NavNode>();
      for (const n of nodes) {
        if (find(n.id) === root) continue;
        goal.set(key(Math.round(n.x / CELL), Math.round(n.z / CELL)), n);
      }
      const from = new Map<number, number>();
      const queue: number[] = [];
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const n of part) {
        const k = key(Math.round(n.x / CELL), Math.round(n.z / CELL));
        if (from.has(k)) continue;
        from.set(k, -1);
        queue.push(k);
        minX = Math.min(minX, n.x);
        maxX = Math.max(maxX, n.x);
        minZ = Math.min(minZ, n.z);
        maxZ = Math.max(maxZ, n.z);
      }
      let found = -1;
      let hit: NavNode | undefined;
      for (let qi = 0; qi < queue.length && found < 0; qi++) {
        const k = queue[qi]!;
        const cx = Math.floor(k / 8192) - 4096;
        const cz = (k % 8192) - 4096;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
          const nx = cx + dx;
          const nz = cz + dz;
          const nk = key(nx, nz);
          if (from.has(nk)) continue;
          const x = nx * CELL;
          const z = nz * CELL;
          if (x < minX - REACH || x > maxX + REACH || z < minZ - REACH || z > maxZ + REACH) continue;
          const g = goal.get(nk);
          // the goal node's own cell may be blocked (a seat front by a table): reaching it is enough
          if (!g && !open(x, z)) continue;
          // diagonal steps may not cut a blocked corner
          if (dx !== 0 && dz !== 0 && (!open(cx * CELL + dx * CELL, cz * CELL) || !open(cx * CELL, cz * CELL + dz * CELL))) continue;
          from.set(nk, k);
          if (g) {
            found = nk;
            hit = g;
            break;
          }
          queue.push(nk);
        }
      }
      if (found < 0 || !hit) {
        stuck.add(part[0]!.id);
        continue;
      }
      // path back to the part, as points
      const path: [number, number][] = [];
      for (let k = from.get(found)!; k !== -1 && k !== undefined; k = from.get(k)!) path.push([(Math.floor(k / 8192) - 4096) * CELL, ((k % 8192) - 4096) * CELL]);
      const start = path[path.length - 1]!;
      const startNode = part.reduce((best, n) => (Math.hypot(n.x - start[0], n.z - start[1]) < Math.hypot(best.x - start[0], best.z - start[1]) ? n : best), part[0]!);
      // string-pull: from the goal node, keep the farthest point still in a clear straight line, down to the part
      const pts: [number, number][] = [[hit.x, hit.z], ...path, [startNode.x, startNode.z]];
      const keep: [number, number][] = [pts[0]!];
      let at = 0;
      while (at < pts.length - 1) {
        let next = at + 1;
        for (let j = pts.length - 1; j > at + 1; j--) {
          if (clear(pts[at]![0], pts[at]![1], pts[j]![0], pts[j]![1])) {
            next = j;
            break;
          }
        }
        keep.push(pts[next]!);
        at = next;
      }
      // nodes for the bends, linked goal → bends → the part's node
      let prev = hit.id;
      for (let j = 1; j < keep.length - 1; j++) {
        const id = add(`jn${added++}`, keep[j]![0], keep[j]![1]);
        link(prev, id);
        prev = id;
      }
      link(prev, startNode.id);
      joined = true;
      break;
    }
    if (!joined) return;
  }
}

function offset(p: [number, number], d: number): [number, number] {
  const l = Math.hypot(p[0], p[1]) || 1;
  return [p[0] + (p[0] / l) * d, p[1] + (p[1] / l) * d];
}
function polarFrom(cx: number, cz: number, dx: number, dz: number): [number, number] {
  return [cx + dx, cz + dz];
}

function buildRoadTown(scene: FirstSnowScene, cfg: TownConfig): Town {
  const nodes: NavNode[] = [];
  const edges: [string, string][] = [];
  const byId = new Map<string, NavNode>();
  const degree = new Map<string, number>();
  const run = new Map<string, string>();
  const crossings = new Set<string>();
  const add = (id: string, x: number, z: number, extra: Partial<NavNode> = {}, runId = ''): string => {
    const n: NavNode = { id, x, z, ...extra };
    nodes.push(n);
    byId.set(id, n);
    degree.set(id, 0);
    run.set(id, runId);
    return id;
  };
  const link = (a: string, b: string): void => {
    if (!a || !b || a === b) return;
    edges.push([a, b]);
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  };
  const allowed = (x: number, z: number): boolean => {
    const isl = scene.islandAt(x, z, 0.4);
    if (isl) return cfg.islands.includes(isl.id);
    // bridge sidewalks belong to the town when either island at its ends does
    if (scene.onSpan(x, z)) return cfg.islands.some((id) => spanTouches(scene, x, z, id));
    // the landing strip between a span's end and the island's inset rim belongs to that island: it was neither, so
    // its sidewalk node was dropped and every bridge walk came out cut off from the town at both ends
    const rim = scene.islandAt(x, z, 0) ?? null;
    if (rim) return cfg.islands.includes(rim.id);
    return cfg.islands.some((id) => spanTouches(scene, x, z, id));
  };
  /** Straight line stays on walkable ground (never crosses a carriageway or a building). */
  const clear = (ax: number, az: number, bx: number, bz: number): boolean => {
    const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.3));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (!scene.walkable(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  };
  const nearestClear = (x: number, z: number, filter: (n: NavNode) => boolean = () => true, maxD = 9): string => {
    let best = '';
    let bd = maxD;
    for (const n of nodes) {
      if (!filter(n)) continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd && clear(x, z, n.x, n.z)) {
        bd = d;
        best = n.id;
      }
    }
    return best;
  };

  // ---- sidewalk runs along every road, both sides
  for (const r of NET.roads) {
    const off = r.half + r.spec.walk / 2;
    for (const side of [1, -1]) {
      const runId = `${r.spec.id}:${side}`;
      let prev = '';
      let skipped = 0;
      let k = 0;
      const step = 2.2;
      const count = Math.max(2, Math.floor(r.length / step));
      for (let i = 0; i <= count; i++) {
        if (!r.spec.closed && i === count) break;
        const p = r.at((i / count) * r.length);
        const x = p.x - p.tz * off * side;
        const z = p.z + p.tx * off * side;
        if (!allowed(x, z)) {
          prev = '';
          continue;
        }
        if (!scene.walkable(x, z)) {
          skipped += 1;
          continue;
        }
        const id = add(`w_${runId}_${k++}`, x, z, {}, runId);
        // a lamp, a tree or a sign standing on the sample point drops that one node, not the sidewalk: link round
        // it when the straight line is clear (it was left as a gap the stitch below never closes, since it only
        // joins different runs, and split the town's walk into islands people could not route between)
        if (prev && skipped <= 2 && clear(byId.get(prev)!.x, byId.get(prev)!.z, x, z)) link(prev, id);
        prev = id;
        skipped = 0;
      }
    }
  }
  // ---- the sidewalk round every junction corner: the wide curb returns (4.5 m, for long vehicles) left the two
  // runs about 6 m apart, more than the stitch below bridges, so each corner was a dead end where walkers bunched
  // up and twitched against the asphalt (owner 2026-11-29)
  NET.junctions.forEach((j, ji) => {
    j.corners.forEach((c, ci) => {
      const runId = `corner${ji}_${ci}`;
      let prev = '';
      NET.cornerWalk(c).forEach(([x, z], k) => {
        if (!allowed(x, z) || !scene.walkable(x, z)) {
          prev = '';
          return;
        }
        const id = add(`w_${runId}_${k}`, x, z, {}, runId);
        if (prev && clear(byId.get(prev)!.x, byId.get(prev)!.z, x, z)) link(prev, id);
        prev = id;
      });
    });
  });
  // ---- stitch run ends at junctions to the nearest node of another run (clear line, no road crossing)
  for (const n of [...nodes]) {
    if ((degree.get(n.id) ?? 0) > 1) continue;
    const other = nearestClear(n.x, n.z, (m) => run.get(m.id) !== run.get(n.id), 3.4);
    if (other) link(n.id, other);
  }

  // ---- zebra crossings: flagged edges between the two sidewalks
  NET.crossings.forEach((c, ci) => {
    const r = NET.road(c.road);
    if (!r) return;
    const p = r.at(c.s);
    const off = r.half + r.spec.walk / 2;
    const a: [number, number] = [p.x - p.tz * off, p.z + p.tx * off];
    const b: [number, number] = [p.x + p.tz * off, p.z - p.tx * off];
    if (!allowed(a[0], a[1]) || !allowed(b[0], b[1])) return;
    const ida = add(`x${ci}a`, a[0], a[1], {}, `x${ci}a`);
    const idb = add(`x${ci}b`, b[0], b[1], {}, `x${ci}b`);
    link(ida, idb);
    crossings.add(`${ida}|${idb}`);
    crossings.add(`${idb}|${ida}`);
    link(ida, nearestClear(a[0], a[1], (m) => m.id.startsWith('w_'), 3));
    link(idb, nearestClear(b[0], b[1], (m) => m.id.startsWith('w_'), 3));
  });

  /** A spot inside a trunk, a stall or a wall can't be reached: the nearest walkable ground within 1.5 m instead. */
  const settle = (at: [number, number]): [number, number] => {
    if (scene.walkable(at[0], at[1])) return at;
    for (let r = 0.2; r <= 3.5; r += 0.2) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = at[0] + Math.cos(a) * r;
        const z = at[1] + Math.sin(a) * r;
        if (allowed(x, z) && scene.walkable(x, z)) return [x, z];
      }
    }
    return at;
  };
  const nodeFor: Record<string, string> = {};
  const hang = (id: string, spot: [number, number], extra: Partial<NavNode> = {}): string => {
    const at = settle(spot);
    const nid = add(id, at[0], at[1], extra, id);
    link(nid, nearestClear(at[0], at[1], (m) => m.id !== nid && !m.id.startsWith('seat') && !m.id.startsWith('door'), 12));
    return nid;
  };

  // ---- promenade round the main tree
  if (cfg.plazaRing) {
    const { cx, cz, r } = cfg.plazaRing;
    const from = cfg.plazaRing.from ?? 0;
    const to = cfg.plazaRing.to ?? 360;
    const closed = to - from >= 359;
    const count = Math.max(4, Math.round((to - from) / 30) + (closed ? 0 : 1));
    const ring: string[] = [];
    for (let k = 0; k < count; k++) {
      const a = ((from + ((to - from) * k) / (closed ? count : count - 1)) * Math.PI) / 180;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      ring.push(add(`ring${k}`, x, z, k % 2 === 1 ? { dwell: [4, 9], face: [cx, cz], social: true } : { social: true }, 'plaza'));
    }
    for (let k = 0; k < count - (closed ? 0 : 1); k++) link(ring[k]!, ring[(k + 1) % count]!);
    // plaza exits to the inner sidewalk of the roundabout
    for (let k = 0; k < count; k += 2) {
      const n = byId.get(ring[k]!)!;
      link(ring[k]!, nearestClear(n.x, n.z, (m) => m.id.startsWith('w_ring'), 3.2));
    }
  }

  // ---- activities
  let queue: [number, number][] = [];
  if (cfg.stall) {
    const { queue0, vendor } = cfg.stall;
    const ux = queue0[0] - vendor[0];
    const uz = queue0[1] - vendor[1];
    const l = Math.hypot(ux, uz) || 1;
    queue = [0, 1, 2].map((i) => settle([queue0[0] + (ux / l) * 0.62 * i, queue0[1] + (uz / l) * 0.62 * i]));
    nodeFor.stall = hang('stall_q', [queue[2]![0] + (ux / l) * 0.5, queue[2]![1] + (uz / l) * 0.5]);
  }
  if (cfg.fire) nodeFor.fire = hang('fire_spot', [cfg.fire[0] - 1.0, cfg.fire[1] - 0.3], { social: true });
  if (cfg.carol) nodeFor.carol = hang('carol', cfg.carol.at);
  if (cfg.snowball) {
    const { a, b } = cfg.snowball;
    nodeFor.snowball = hang('field_edge', [a[0] - (b[0] - a[0]) * 0.35, a[1] - (b[1] - a[1]) * 0.35], { dwell: [4, 8], face: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], social: true });
  }
  if (cfg.pond) nodeFor.pond = hang('pond_view', cfg.pond.view, { dwell: [5, 10], face: [cfg.pond.cx, cfg.pond.cz], social: true });
  for (const s of cfg.spots) {
    const id = hang(s.id, s.at, { dwell: s.dwell, face: s.face, social: s.social });
    nodeFor[s.id] = id;
    if (s.id.startsWith('shop_')) nodeFor[`shop:${s.id.slice(5)}`] = id;
  }
  // forest hill: the stairs edge goes straight up the flight
  if (byId.has('stairs_foot') && byId.has('hill_top')) link('stairs_foot', 'hill_top');
  // doors (people pause at their door)
  for (const d of scene.doors) {
    if (!cfg.islands.includes(d.island)) continue;
    // The authored socket is the threshold itself. Move the navigation node a short step towards the front so a
    // building footprint can never leave an isolated door node (greenhouses on the resized farm were the edge case).
    let fx = d.x - d.face[0];
    let fz = d.z - d.face[1];
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    // A threshold can sit inside the building footprint, especially on the resized farm. Search a short fan in
    // front of it for the first legal ground point so the door node lands on the aisle rather than becoming a
    // singleton. The small lateral offsets handle door sockets that are slightly off the authored centre line.
    let x = d.x;
    let z = d.z;
    const laterals = [0, -0.45, 0.45];
    const px = -fz;
    const pz = fx;
    for (let step = 0.5; step <= 6 && x === d.x && z === d.z; step += 0.25) {
      for (const lateral of laterals) {
        const ax = d.x + fx * step + px * lateral;
        const az = d.z + fz * step + pz * lateral;
        if (allowed(ax, az) && scene.walkable(ax, az)) {
          x = ax;
          z = az;
          break;
        }
      }
    }
    const id = add(`door_${d.id}`, x, z, { dwell: [2, 5] }, `door_${d.id}`);
    link(id, nearestClear(x, z, (m) => m.id.startsWith('w_') || m.id.startsWith('ring'), 8));
  }
  // benches: a node in front of each seat
  cfg.seats.forEach((s, i) => {
    const [fx, fz] = rotate(0, 0.75, s.rotY);
    const id = add(`seat${i}`, s.x + fx, s.z + fz, {}, `seat${i}`);
    link(id, nearestClear(s.x + fx, s.z + fz, (m) => !m.id.startsWith('seat') && !m.id.startsWith('door'), 8));
    nodeFor[`seat:${i}`] = id;
  });
  joinCutOff(nodes, edges, (id, x, z) => add(id, x, z, {}, id), link, (x, z) => allowed(x, z) && scene.walkable(x, z), clear);
  // dead ends at the far end of a bridge to another town: a viewpoint to turn around at
  for (const n of nodes) {
    if ((degree.get(n.id) ?? 0) > 1 || !n.id.startsWith('w_') || n.dwell) continue;
    const e = edges.find(([a, b]) => a === n.id || b === n.id);
    const nb = e ? byId.get(e[0] === n.id ? e[1] : e[0]) : undefined;
    n.dwell = [2, 5];
    if (nb) n.face = [n.x + (n.x - nb.x), n.z + (n.z - nb.z)];
  }

  const graph: NavGraph = { nodes, edges: edges.filter(([a, b]) => byId.has(a) && byId.has(b)) };
  const extra = interactions(scene, cfg.islands);
  const doors = scene.doors.filter((d) => cfg.islands.includes(d.island) && byId.has(`door_${d.id}`)).map((d) => ({ node: `door_${d.id}`, x: d.x, z: d.z, face: d.face }));
  const fire = cfg.fire ?? [nodes[0]?.x ?? 0, nodes[0]?.z ?? 0];
  const carol = cfg.carol ?? { at: [nodes[0]?.x ?? 0, nodes[0]?.z ?? 0] as [number, number], face: [0, 0] as [number, number] };
  const pond = cfg.pond ?? { cx: 0, cz: 0, rx: 1, rz: 1 };
  return {
    graph,
    nodeFor,
    seats: cfg.seats.map((s) => ({ ...s })),
    stall: { queue, face: cfg.stall?.face ?? [0, 0], vendor: cfg.stall?.vendor ?? [0, 0] },
    fire: { x: fire[0], z: fire[1], radius: 0.95 },
    carol: { x: carol.at[0], z: carol.at[1], face: carol.face, spacing: 0.62 },
    snowball: { teamA: cfg.snowball?.a ?? [0, 0], teamB: cfg.snowball?.b ?? [0, 0] },
    pond: { cx: pond.cx, cz: pond.cz, rx: pond.rx * 0.6, rz: pond.rz * 0.55 },
    shops: cfg.shops ?? (cfg.islands.includes('main') ? scene.shops.map((s) => ({ ...s })) : []),
    walkable: (x, z) => scene.walkable(x, z),
    playerWalkable: (x, z) => scene.playerWalkable(x, z),
    crossing: (a, b) => crossings.has(`${a}|${b}`),
    blocked: (x, z) => !scene.walkable(x, z),
    swings: extra.swings,
    slides: scene.slides.filter((s) => cfg.islands.includes(s.island)).map((s) => ({ x: s.x, z: s.z, rotY: s.rotY, groundY: s.groundY })),
    carousel: cfg.islands.includes('main') && scene.carouselSpot ? scene.carouselSpot : undefined,
    snowmen: scene.snowmanSites.filter((s) => cfg.islands.includes(s.island)).flatMap((s) => {
      const st = [scene.meshId('snowman_d'), scene.meshId('snowman_e'), scene.meshId(s.full)];
      return st.every((m) => m !== undefined) ? [{ x: s.x, z: s.z, entity: s.entity, stages: st as [number, number, number], progress: 0, builders: 0, hold: 0, melt: 0 }] : [];
    }),
    duel: cfg.duel,
    shovel: extra.shovel,
    doors,
    angels: extra.angels,
  };
}

function spanTouches(scene: FirstSnowScene, x: number, z: number, id: IslandKind): boolean {
  return scene.spanAt(x, z)?.some((k) => k === id) ?? false;
}

