import { LAYOUT, NET, rotate, type FirstSnowScene, type Seat } from './firstSnow';
import type { IslandKind } from './islands';
import type { NavGraph, NavNode, SwingSeat, Town } from './villagers';

/**
 * Walk graphs for the villagers (owner feedback: people walk the sidewalks together, cross only at zebra
 * crossings, never stand on the road). Nodes run along both sidewalks of every road, stitched at junctions;
 * crossing edges are flagged so the villager system waits at the curb for traffic. Activity spots (stall,
 * fire, carols, snowball field, pond, benches, doors) hang off the nearest sidewalk node with a clear line.
 * Three towns: the main island, the east islands (R1) and the west islands (R2); each owns its activities.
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

export function buildTowns(scene: FirstSnowScene): { main: Town; east: Town; west: Town } {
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
  return { main, east, west };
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
    return scene.onSpan(x, z) && cfg.islands.some((id) => spanTouches(scene, x, z, id));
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
      let k = 0;
      const step = 2.2;
      const count = Math.max(2, Math.floor(r.length / step));
      for (let i = 0; i <= count; i++) {
        if (!r.spec.closed && i === count) break;
        const p = r.at((i / count) * r.length);
        const x = p.x - p.tz * off * side;
        const z = p.z + p.tx * off * side;
        if (!allowed(x, z) || !scene.walkable(x, z)) {
          prev = '';
          continue;
        }
        const id = add(`w_${runId}_${k++}`, x, z, {}, runId);
        if (prev && clear(byId.get(prev)!.x, byId.get(prev)!.z, x, z)) link(prev, id);
        prev = id;
      }
    }
  }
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

  const nodeFor: Record<string, string> = {};
  const hang = (id: string, at: [number, number], extra: Partial<NavNode> = {}): string => {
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
    queue = [0, 1, 2].map((i) => [queue0[0] + (ux / l) * 0.62 * i, queue0[1] + (uz / l) * 0.62 * i]);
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
    const id = add(`door_${d.id}`, d.x, d.z, { dwell: [2, 5] }, `door_${d.id}`);
    link(id, nearestClear(d.x, d.z, (m) => m.id.startsWith('w_') || m.id.startsWith('ring'), 6));
  }
  // benches: a node in front of each seat
  cfg.seats.forEach((s, i) => {
    const [fx, fz] = rotate(0, 0.75, s.rotY);
    const id = add(`seat${i}`, s.x + fx, s.z + fz, {}, `seat${i}`);
    link(id, nearestClear(s.x + fx, s.z + fz, (m) => !m.id.startsWith('seat') && !m.id.startsWith('door'), 8));
    nodeFor[`seat:${i}`] = id;
  });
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
    shops: cfg.islands.includes('main') ? scene.shops.map((s) => ({ ...s })) : [],
    walkable: (x, z) => scene.walkable(x, z),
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

