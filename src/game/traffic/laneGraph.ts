import type { Road, RoadNet } from '../roads';

export type LaneDirection = 1 | -1;

export interface LaneNode {
  readonly id: number;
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
      if (!ends.has(0)) this.connectIds(this.get(road.index, 0, -1), this.get(road.index, 0, 1), -1);
      if (!ends.has(n - 1)) this.connectIds(this.get(road.index, n - 1, 1), this.get(road.index, n - 1, -1), -1);
    }
    this.isRoutable = new Uint8Array(this.nodes.length);
    this.findRoutable();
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

  /** A* route over directed lanes. Returns an empty route only when no route exists. */
  route(start: number, goal: number): Int32Array {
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
        const nextG = g[current]! + edge.length;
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
    const enter = this.get(arriving.index, mouth, away);
    const leave = this.get(arriving.index, mouth, (-away) as LaneDirection);
    const reach = main.half * 0.6;
    for (const mainDir of [1, -1] as LaneDirection[]) {
      const before = this.offsetSample(main, mainSample, -mainDir, reach);
      const after = this.offsetSample(main, mainSample, mainDir, reach);
      this.connectIds(this.get(main.index, before, mainDir), enter, zone);
      this.connectIds(leave, this.get(main.index, after, mainDir), zone);
    }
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
        list.push(i);
        this.isRoutable[i] = 1;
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
