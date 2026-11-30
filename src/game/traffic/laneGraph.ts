import type { Road, RoadNet } from '../roads';

export type LaneDirection = 1 | -1;

export interface LaneNode {
  readonly id: number;
  /** road index, or -1 for a point inside a curved junction connector */
  readonly road: number;
  readonly sample: number;
  readonly dir: LaneDirection;
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
}

export interface LaneEdge {
  readonly from: number;
  readonly to: number;
  readonly length: number;
  /** Junction id, or -1 for a normal road segment. */
  readonly conflictZone: number;
}

/** A junction box: the area round one or more close junctions that crossing movements must reserve. */
export interface JunctionBox {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

/** Two oriented bodies (centre, unit heading, half length, half width) overlap by more than `margin` (SAT). */
export function bodiesTouch(ax: number, az: number, atx: number, atz: number, ahl: number, ahw: number, bx: number, bz: number, btx: number, btz: number, bhl: number, bhw: number, margin: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  // bounding circles first (most pairs are far apart)
  const ra0 = ahl + ahw;
  const rb0 = bhl + bhw;
  if (dx * dx + dz * dz > (ra0 + rb0 + margin) ** 2) return false;
  const ab = Math.abs(atx * btx + atz * btz);
  const ac = Math.abs(-atz * btx + atx * btz);
  // axes of A: its heading and its side
  if (Math.abs(dx * atx + dz * atz) > ahl + bhl * ab + bhw * ac + margin) return false;
  if (Math.abs(-dx * atz + dz * atx) > ahw + bhl * ac + bhw * ab + margin) return false;
  // axes of B
  if (Math.abs(dx * btx + dz * btz) > bhl + ahl * ab + ahw * ac + margin) return false;
  if (Math.abs(-dx * btz + dz * btx) > bhw + ahl * ac + ahw * ab + margin) return false;
  return true;
}


/** The largest vehicle body (bus_a): half length, half width. */
const BUS_HL = 1.67;
const BUS_HW = 0.565;

/**
 * Junctions whose circles are closer than this along the road are one box: a stopped bus (3.4 m) plus its stop-line
 * margin always fits between two separate boxes, so no vehicle waits for one box while still inside another.
 */
const MERGE_GAP = 4.6;

interface HeapItem {
  node: number;
  score: number;
}

/**
 * Directed lane graph extracted from the authored RoadNet.
 *
 * Road samples remain the source of truth for geometry. A node is one sample
 * on one travel direction; T-junction connectors are explicit edges so path
 * finding can choose either turn without depending on visual mesh overlap.
 */
export class LaneGraph {
  readonly nodes: LaneNode[] = [];
  private readonly edges: LaneEdge[][] = [];
  private readonly lookup = new Map<string, number>();
  private readonly roads: Road[];
  private readonly laneOffset: number;
  /** open roads: the sample range outside the junction mouths (the stub inside a main carriageway carries no lane) */
  private readonly span = new Map<number, [number, number]>();
  /** nodes of the largest strongly connected component: every one can reach every other one */
  private routable: Int32Array = new Int32Array(0);
  private readonly isRoutable: Uint8Array;
  /** junction boxes (close junctions merged) and the box each node lies in (-1 outside) */
  readonly boxes: JunctionBox[] = [];
  private nodeBox: Int32Array = new Int32Array(0);
  /** the part of a box a node lies in: one junction circle, or the road joining two merged circles */
  private nodeSub: Int32Array = new Int32Array(0);
  /** number of box parts */
  subCount = 0;
  private readonly junctionCircles: { x: number; z: number; r: number }[] = [];
  /** tight curves where two buses cannot meet: long vehicles route round them when they can */
  private readonly narrowCircles: { x: number; z: number; r: number }[] = [];
  private narrow: Uint8Array = new Uint8Array(0);

  constructor(net: RoadNet, laneOffset = 0.8) {
    this.roads = net.roads;
    this.laneOffset = laneOffset;
    for (const j of net.junctions) {
      const road = this.roads[j.arriving]!;
      const [a, b] = this.span.get(road.index) ?? [0, road.samples.length - 1];
      this.span.set(road.index, j.inside[0] === 0 ? [Math.max(a, j.mouth), b] : [a, Math.min(b, j.mouth)]);
    }
    for (const road of this.roads) this.addRoadNodes(road);
    for (const road of this.roads) this.addRoadEdges(road);
    for (let junction = 0; junction < net.junctions.length; junction += 1) this.addJunctionEdges(net.junctions[junction]!, junction);
    // a free end of an open road (a cul-de-sac) turns back onto the other lane
    for (const road of this.roads) {
      if (road.spec.closed) continue;
      const n = road.samples.length;
      const ends = new Set(net.junctions.filter((j) => j.arriving === road.index).map((j) => (j.inside[0] === 0 ? 0 : n - 1)));
      // the turn crosses the other lane, so it is a box of its own
      const turnBack = (from: number, to: number, end: number): void => {
        this.connectCurve(from, to, -1, 1.1);
        const p = road.samples[end]!;
        const dir = end === 0 ? -1 : 1;
        this.junctionCircles.push({ x: p.x + p.tx * dir * 0.6, z: p.z + p.tz * dir * 0.6, r: this.laneOffset + 1.9 });
      };
      if (!ends.has(0)) turnBack(this.get(road.index, 0, -1), this.get(road.index, 0, 1), 0);
      if (!ends.has(n - 1)) turnBack(this.get(road.index, n - 1, 1), this.get(road.index, n - 1, -1), n - 1);
    }
    for (const road of this.roads) this.findNarrows(road);
    this.narrow = new Uint8Array(this.nodes.length);
    for (const node of this.nodes) if (this.narrowCircles.some((c) => Math.hypot(node.x - c.x, node.z - c.z) < c.r)) this.narrow[node.id] = 1;
    this.isRoutable = new Uint8Array(this.nodes.length);
    this.findRoutable();
    this.buildBoxes();
  }

  /**
   * Narrow sections: where two buses meeting in opposite lanes would touch (tight curves), the road is a box of its
   * own, so oncoming vehicles take turns through it while vehicles the same way still follow one another.
   */
  private findNarrows(road: Road): void {
    // where two buses would touch: a one-lane box (vehicles that still clear each other pass together; the box only
    // serialises bodies that would touch), and long vehicles route round it when they can
    for (const run of this.narrowRuns(road, BUS_HL, BUS_HW)) {
      this.narrowCircles.push({ x: run.x, z: run.z, r: run.span / 2 + 1.5 });
      this.junctionCircles.push({ x: run.x, z: run.z, r: run.span / 2 + BUS_HL + 1.2 });
    }
  }

  /** Runs of samples where two bodies of the given size meeting in opposite lanes would touch. */
  private narrowRuns(road: Road, hl: number, hw: number): { x: number; z: number; span: number }[] {
    const n = road.samples.length;
    const narrow = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      const a = this.lookup.get(this.key(road.index, i, 1));
      if (a === undefined) continue;
      const A = this.node(a);
      for (let d = -8; d <= 8 && !narrow[i]; d += 1) {
        const j = road.spec.closed ? (i + d + n) % n : i + d;
        if (j < 0 || j >= n) continue;
        const b = this.lookup.get(this.key(road.index, j, -1));
        if (b === undefined) continue;
        const B = this.node(b);
        if (bodiesTouch(A.x, A.z, A.tx, A.tz, hl, hw, B.x, B.z, B.tx, B.tz, hl, hw, 0.06)) narrow[i] = 1;
      }
    }
    const runs: { x: number; z: number; span: number }[] = [];
    for (let i = 0; i < n; i += 1) {
      if (!narrow[i] || (i > 0 && narrow[i - 1])) continue;
      let j = i;
      while (j + 1 < n && narrow[j + 1]) j += 1;
      const mid = road.samples[Math.floor((i + j) / 2)]!;
      runs.push({ x: mid.x, z: mid.z, span: Math.hypot(road.samples[j]!.x - road.samples[i]!.x, road.samples[j]!.z - road.samples[i]!.z) });
      i = j;
    }
    return runs;
  }

  /** The junction box a node lies in, or -1. */
  boxOf(id: number): number {
    return this.nodeBox[id] ?? -1;
  }

  /** The part of its box a node lies in (a junction circle or a merged link), or -1. */
  subOf(id: number): number {
    return this.nodeSub[id] ?? -1;
  }

  /**
   * Junction circles closer than a bus length are merged into one box, so a car never holds one box while waiting
   * for the next one a few metres on (the classic two-junction gridlock), and a car leaving a box always fits.
   */
  private buildBoxes(): void {
    const circles = this.junctionCircles;
    const parent = circles.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
    // pairs merged directly: the road between them belongs to the box too (a capsule joining the two circles)
    const links: [number, number][] = [];
    for (let i = 0; i < circles.length; i += 1) {
      for (let j = i + 1; j < circles.length; j += 1) {
        const a = circles[i]!;
        const b = circles[j]!;
        if (Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r + MERGE_GAP) {
          parent[find(i)] = find(j);
          links.push([i, j]);
        }
      }
    }
    const boxOfCircle = new Map<number, number>();
    const members: number[][] = [];
    for (let i = 0; i < circles.length; i += 1) {
      const root = find(i);
      if (!boxOfCircle.has(root)) {
        boxOfCircle.set(root, members.length);
        members.push([]);
      }
      members[boxOfCircle.get(root)!]!.push(i);
    }
    for (const list of members) {
      const x = list.reduce((sum, i) => sum + circles[i]!.x, 0) / list.length;
      const z = list.reduce((sum, i) => sum + circles[i]!.z, 0) / list.length;
      const r = Math.max(...list.map((i) => Math.hypot(circles[i]!.x - x, circles[i]!.z - z) + circles[i]!.r));
      this.boxes.push({ x, z, r });
    }
    this.nodeBox = new Int32Array(this.nodes.length).fill(-1);
    this.nodeSub = new Int32Array(this.nodes.length).fill(-1);
    this.subCount = circles.length + links.length;
    for (const node of this.nodes) {
      for (let k = 0; k < circles.length; k += 1) {
        const c = circles[k]!;
        if (Math.hypot(node.x - c.x, node.z - c.z) < c.r) {
          this.nodeBox[node.id] = boxOfCircle.get(find(k))!;
          this.nodeSub[node.id] = k;
          break;
        }
      }
      if (this.nodeBox[node.id]! >= 0) continue;
      for (let li = 0; li < links.length; li += 1) {
        const [i, j] = links[li]!;
        const a = circles[i]!;
        const b = circles[j]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((node.x - a.x) * dx + (node.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(node.x - (a.x + dx * t), node.z - (a.z + dz * t)) < Math.min(a.r, b.r)) {
          this.nodeBox[node.id] = boxOfCircle.get(find(i))!;
          this.nodeSub[node.id] = circles.length + li;
          break;
        }
      }
    }
  }

  /** Number of nodes every route can start from and end at. */
  get routableSize(): number {
    return this.routable.length;
  }

  get size(): number {
    return this.nodes.length;
  }

  node(id: number): LaneNode {
    return this.nodes[id] ?? this.nodes[0]!;
  }

  outgoing(id: number): readonly LaneEdge[] {
    return this.edges[id] ?? [];
  }

  edge(from: number, to: number): LaneEdge | undefined {
    return this.edges[from]?.find((candidate) => candidate.to === to);
  }

  /** Nearest lane node. Supplying a direction avoids switching lanes during a re-plan. */
  nearest(x: number, z: number, dir?: LaneDirection): number {
    const found = this.nearestWhere(x, z, dir, true);
    return found >= 0 ? found : Math.max(0, this.nearestWhere(x, z, dir, false));
  }

  private nearestWhere(x: number, z: number, dir: LaneDirection | undefined, routableOnly: boolean): number {
    let best = -1;
    let distance = Number.POSITIVE_INFINITY;
    for (const node of this.nodes) {
      if (dir !== undefined && node.dir !== dir) continue;
      if (routableOnly && this.isRoutable[node.id] === 0) continue;
      const d = (node.x - x) ** 2 + (node.z - z) ** 2;
      if (d < distance) {
        distance = d;
        best = node.id;
      }
    }
    return best;
  }

  /** Deterministic destination selection for simulation probes and replays. */
  destination(seed: number): number {
    if (this.nodes.length === 0) return 0;
    const pool = this.routable.length > 0 ? this.routable.length : this.nodes.length;
    const value = Math.abs(Math.floor(seed * 1103515245 + 12345)) % pool;
    return this.routable.length > 0 ? this.routable[value]! : value;
  }

  /** A node routes to and from every other routable node (it lies in the network's largest strongly connected part). */
  routableNode(id: number): boolean {
    return this.isRoutable[id] === 1;
  }

  /** A node lies on a tight curve too narrow for two buses to meet. */
  isNarrow(id: number): boolean {
    return this.narrow[id] === 1;
  }

  /** A destination for a long vehicle: a routable lane node off the narrow curves when one can be found. */
  destinationAvoiding(seed: number): number {
    let d = this.destination(seed);
    for (let k = 1; k < 24 && this.narrow[d] === 1; k += 1) d = this.destination(seed + k * 7919);
    return d;
  }

  /**
   * A* route over directed lanes. Returns an empty route only when no route exists. A long vehicle (`avoidNarrow`)
   * pays eight times the length through tight curves, so it takes them only when there is no other way.
   */
  route(start: number, goal: number, avoidNarrow = false): Int32Array {
    if (start === goal) return Int32Array.of(start);
    const count = this.nodes.length;
    if (count === 0 || start < 0 || start >= count || goal < 0 || goal >= count) return new Int32Array(0);
    const g = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
    const parent = new Int32Array(count).fill(-1);
    const open: HeapItem[] = [];
    g[start] = 0;
    this.push(open, { node: start, score: this.heuristic(start, goal) });
    const closed = new Uint8Array(count);
    while (open.length > 0) {
      const current = this.pop(open)!.node;
      if (closed[current] === 1) continue;
      closed[current] = 1;
      if (current === goal) return this.reconstruct(parent, goal);
      for (const edge of this.outgoing(current)) {
        if (closed[edge.to] === 1) continue;
        const nextG = g[current]! + (avoidNarrow && this.narrow[edge.to] === 1 ? edge.length * 8 : edge.length);
        if (nextG >= g[edge.to]!) continue;
        g[edge.to] = nextG;
        parent[edge.to] = current;
        this.push(open, { node: edge.to, score: nextG + this.heuristic(edge.to, goal) });
      }
    }
    return new Int32Array(0);
  }

  private addRoadNodes(road: Road): void {
    for (const dir of [1, -1] as LaneDirection[]) {
      for (let sample = 0; sample < road.samples.length; sample += 1) {
        const p = road.samples[sample]!;
        const offset = this.laneOffset * dir;
        const id = this.nodes.length;
        this.nodes.push({ id, road: road.index, sample, dir, x: p.x - p.tz * offset, z: p.z + p.tx * offset, tx: p.tx * dir, tz: p.tz * dir });
        this.edges.push([]);
        this.lookup.set(this.key(road.index, sample, dir), id);
      }
    }
  }

  private addRoadEdges(road: Road): void {
    const n = road.samples.length;
    const [lo, hi] = this.span.get(road.index) ?? [0, n - 1];
    for (const dir of [1, -1] as LaneDirection[]) {
      for (let sample = 0; sample < n; sample += 1) {
        const next = sample + dir;
        if (road.spec.closed) {
          this.connect(road.index, sample, dir, (next + n) % n, dir, -1);
        } else if (next >= lo && next <= hi && sample >= lo && sample <= hi) {
          this.connect(road.index, sample, dir, next, dir, -1);
        }
      }
    }
  }

  /**
   * A T-junction: at the arriving road's mouth (where it leaves the main carriageway) the lane heading away from the
   * junction is entered from both main lanes a little before the crossing point, and the lane heading into the
   * junction leaves onto both main lanes a little after it, so every turn is a short, forward-pointing connector.
   */
  private addJunctionEdges(junction: RoadNet['junctions'][number], zone: number): void {
    const arriving = this.roads[junction.arriving]!;
    const main = this.roads[junction.main]!;
    const atStart = junction.inside[0] === 0;
    const away: LaneDirection = atStart ? 1 : -1;
    const mouth = junction.mouth;
    const q = arriving.samples[mouth]!;
    let mainSample = 0;
    let nearest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < main.samples.length; i += 1) {
      const p = main.samples[i]!;
      const d = (p.x - q.x) ** 2 + (p.z - q.z) ** 2;
      if (d < nearest) {
        nearest = d;
        mainSample = i;
      }
    }
    // turns start a little before the crossing point and end a little into the arriving road: a wide, smooth arc
    const into = Math.max(0, Math.min(arriving.samples.length - 1, mouth + away * 6));
    const enter = this.get(arriving.index, into, away);
    const leave = this.get(arriving.index, into, (-away) as LaneDirection);
    const reach = main.half * 0.6 + 2.2;
    const ends: number[] = [enter, leave];
    for (const mainDir of [1, -1] as LaneDirection[]) {
      const before = this.get(main.index, this.offsetSample(main, mainSample, -mainDir, reach), mainDir);
      const after = this.get(main.index, this.offsetSample(main, mainSample, mainDir, reach), mainDir);
      this.connectCurve(before, enter, zone, 0.5);
      this.connectCurve(leave, after, zone, 0.5);
      ends.push(before, after);
    }
    // the box: every connector end lies inside it, plus a little room for the car bodies
    const c = main.samples[mainSample]!;
    // room beyond the connector ends for the swing of a bus's corners
    const r = Math.max(...ends.map((id) => Math.hypot(this.node(id).x - c.x, this.node(id).z - c.z))) + 1.0;
    this.junctionCircles.push({ x: c.x, z: c.z, r });
  }

  /**
   * A curved connector: a cubic Bezier from one lane node to another along their tangents, sampled into short edges
   * through new nodes (road -1), so cars turn on a smooth arc instead of pivoting on a corner. `bend` scales the
   * control arms by the chord (U-turns pass an absolute arm length instead, when the chord is tiny).
   */
  private connectCurve(from: number, to: number, zone: number, bend: number): void {
    if (from === to) return;
    const a = this.node(from);
    const b = this.node(to);
    const chord = Math.hypot(b.x - a.x, b.z - a.z);
    const arm = zone < 0 ? bend : chord * bend;
    const p1 = [a.x + a.tx * arm, a.z + a.tz * arm];
    const p2 = [b.x - b.tx * arm, b.z - b.tz * arm];
    const at = (t: number): [number, number, number, number] => {
      const u = 1 - t;
      const x = u * u * u * a.x + 3 * u * u * t * p1[0]! + 3 * u * t * t * p2[0]! + t * t * t * b.x;
      const z = u * u * u * a.z + 3 * u * u * t * p1[1]! + 3 * u * t * t * p2[1]! + t * t * t * b.z;
      const dx = 3 * u * u * (p1[0]! - a.x) + 6 * u * t * (p2[0]! - p1[0]!) + 3 * t * t * (b.x - p2[0]!);
      const dz = 3 * u * u * (p1[1]! - a.z) + 6 * u * t * (p2[1]! - p1[1]!) + 3 * t * t * (b.z - p2[1]!);
      const l = Math.hypot(dx, dz) || 1;
      return [x, z, dx / l, dz / l];
    };
    const length = chord + arm;
    const steps = Math.max(2, Math.round(length / 0.4));
    let prev = from;
    for (let k = 1; k < steps; k += 1) {
      const [x, z, tx, tz] = at(k / steps);
      const id = this.nodes.length;
      this.nodes.push({ id, road: -1, sample: -1, dir: 1, x, z, tx, tz });
      this.edges.push([]);
      this.connectIds(prev, id, zone);
      prev = id;
    }
    this.connectIds(prev, to, zone);
  }

  /** The sample `distance` along the road from `sample` in direction `dir` (clamped on open roads). */
  private offsetSample(road: Road, sample: number, dir: number, distance: number): number {
    const S = road.samples;
    const n = S.length;
    const p = S[sample]!;
    let k = sample;
    for (let step = 0; step < n; step += 1) {
      const next = road.spec.closed ? (k + dir + n) % n : k + dir;
      if (next < 0 || next >= n) break;
      k = next;
      if (Math.hypot(S[k]!.x - p.x, S[k]!.z - p.z) >= distance) break;
    }
    return k;
  }

  /** Kosaraju over the directed lanes; keeps the largest strongly connected component as the routable set. */
  private findRoutable(): void {
    const n = this.nodes.length;
    if (n === 0) return;
    const reverse: number[][] = Array.from({ length: n }, () => []);
    for (let a = 0; a < n; a += 1) for (const e of this.edges[a]!) reverse[e.to]!.push(a);
    const order: number[] = [];
    const seen = new Uint8Array(n);
    for (let s = 0; s < n; s += 1) {
      if (seen[s]) continue;
      // iterative post-order DFS
      const stack: [number, number][] = [[s, 0]];
      seen[s] = 1;
      while (stack.length > 0) {
        const top = stack[stack.length - 1]!;
        const out = this.edges[top[0]]!;
        if (top[1] < out.length) {
          const to = out[top[1]]!.to;
          top[1] += 1;
          if (!seen[to]) {
            seen[to] = 1;
            stack.push([to, 0]);
          }
        } else {
          order.push(top[0]);
          stack.pop();
        }
      }
    }
    const comp = new Int32Array(n).fill(-1);
    const sizes: number[] = [];
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const root = order[i]!;
      if (comp[root] !== -1) continue;
      const id = sizes.length;
      let size = 0;
      const stack = [root];
      comp[root] = id;
      while (stack.length > 0) {
        const c = stack.pop()!;
        size += 1;
        for (const from of reverse[c]!) {
          if (comp[from] !== -1) continue;
          comp[from] = id;
          stack.push(from);
        }
      }
      sizes.push(size);
    }
    let best = 0;
    for (let i = 1; i < sizes.length; i += 1) if (sizes[i]! > sizes[best]!) best = i;
    const list: number[] = [];
    for (let i = 0; i < n; i += 1) {
      if (comp[i] === best) {
        this.isRoutable[i] = 1;
        // routes start and end on real lanes, never halfway round a junction curve
        if (this.nodes[i]!.road >= 0) list.push(i);
      }
    }
    this.routable = Int32Array.from(list);
  }

  private get(road: number, sample: number, dir: LaneDirection): number {
    return this.lookup.get(this.key(road, sample, dir)) ?? 0;
  }

  private connect(road: number, fromSample: number, fromDir: LaneDirection, toSample: number, toDir: LaneDirection, zone: number): void {
    this.connectIds(this.get(road, fromSample, fromDir), this.get(road, toSample, toDir), zone);
  }

  private connectIds(from: number, to: number, conflictZone: number): void {
    if (from === to) return;
    const a = this.node(from);
    const b = this.node(to);
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (!(length > 1e-5) || this.edges[from]!.some((edge) => edge.to === to)) return;
    this.edges[from]!.push({ from, to, length, conflictZone });
  }

  private heuristic(a: number, b: number): number {
    const p = this.node(a);
    const q = this.node(b);
    return Math.hypot(q.x - p.x, q.z - p.z);
  }

  private reconstruct(parent: Int32Array, goal: number): Int32Array {
    const result: number[] = [];
    for (let node = goal; node >= 0; node = parent[node]!) result.push(node);
    result.reverse();
    return Int32Array.from(result);
  }

  private key(road: number, sample: number, dir: LaneDirection): string {
    return `${road}:${sample}:${dir}`;
  }

  private push(heap: HeapItem[], item: HeapItem): void {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]!.score <= heap[i]!.score) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  }

  private pop(heap: HeapItem[]): HeapItem | undefined {
    const first = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last !== undefined) {
      heap[0] = last;
      let i = 0;
      while (true) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heap.length && heap[left]!.score < heap[smallest]!.score) smallest = left;
        if (right < heap.length && heap[right]!.score < heap[smallest]!.score) smallest = right;
        if (smallest === i) break;
        [heap[i], heap[smallest]] = [heap[smallest]!, heap[i]!];
        i = smallest;
      }
    }
    return first;
  }
}
