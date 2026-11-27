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

  constructor(net: RoadNet, laneOffset = 0.8) {
    this.roads = net.roads;
    this.laneOffset = laneOffset;
    for (const road of this.roads) this.addRoadNodes(road);
    for (const road of this.roads) this.addRoadEdges(road);
    for (let junction = 0; junction < net.junctions.length; junction += 1) this.addJunctionEdges(net.junctions[junction]!, junction);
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
    let best = 0;
    let distance = Number.POSITIVE_INFINITY;
    for (const node of this.nodes) {
      if (dir !== undefined && node.dir !== dir) continue;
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
    const value = Math.abs(Math.floor(seed * 1103515245 + 12345)) % this.nodes.length;
    return value;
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
    for (const dir of [1, -1] as LaneDirection[]) {
      for (let sample = 0; sample < n; sample += 1) {
        const next = sample + dir;
        if (road.spec.closed) {
          this.connect(road.index, sample, dir, (next + n) % n, dir, -1);
        } else if (next >= 0 && next < n) {
          this.connect(road.index, sample, dir, next, dir, -1);
        }
      }
    }
  }

  private addJunctionEdges(junction: RoadNet['junctions'][number], zone: number): void {
    const arriving = this.roads[junction.arriving]!;
    const main = this.roads[junction.main]!;
    const incomingDir: LaneDirection = junction.inside[0] === 0 ? 1 : -1;
    const outgoingSample = junction.inside[0] === 0 ? 0 : arriving.samples.length - 1;
    const q = arriving.samples[junction.mouth]!;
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
    const arrivingNode = this.get(arriving.index, outgoingSample, incomingDir);
    for (const mainDir of [1, -1] as LaneDirection[]) {
      const mainNode = this.get(main.index, mainSample, mainDir);
      this.connectIds(arrivingNode, mainNode, zone);
      this.connectIds(mainNode, arrivingNode, zone);
    }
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
