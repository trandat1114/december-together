/** Deterministic graph search shared by the village locomotion layer. */
import type { NavGraph } from './villagers';

export interface PathScratch {
  readonly g: Float64Array;
  readonly parent: Int32Array;
  readonly open: Int32Array;
  readonly marks: Uint8Array;
  readonly nodeIndex?: ReadonlyMap<string, number>;
}

/**
 * Allocation-free A* for the fixed-step simulation. `out` receives node indices
 * from start to goal and the return value is its length, or zero when no route
 * exists. The caller owns all buffers and may reuse them on every decision.
 */
export function findPathInto(
  graph: NavGraph,
  startIndex: number,
  goalIndex: number,
  out: Int32Array,
  scratch: PathScratch,
): number {
  const nodes = graph.nodes;
  const count = nodes.length;
  if (startIndex < 0 || goalIndex < 0 || startIndex >= count || goalIndex >= count || out.length === 0) return 0;
  if (scratch.g.length < count || scratch.parent.length < count || scratch.open.length < count || scratch.marks.length < count) return 0;
  scratch.g.fill(Number.POSITIVE_INFINITY, 0, count);
  scratch.parent.fill(-1, 0, count);
  scratch.marks.fill(0, 0, count);

  let openCount = 1;
  scratch.open[0] = startIndex;
  scratch.marks[startIndex] = 1;
  scratch.g[startIndex] = 0;
  if (startIndex === goalIndex) {
    out[0] = startIndex;
    return 1;
  }

  while (openCount > 0) {
    let bestSlot = 0;
    let best = scratch.open[0]!;
    let bestScore = scratch.g[best]! + Math.hypot(nodes[best]!.x - nodes[goalIndex]!.x, nodes[best]!.z - nodes[goalIndex]!.z);
    for (let slot = 1; slot < openCount; slot += 1) {
      const candidate = scratch.open[slot]!;
      const score = scratch.g[candidate]! + Math.hypot(nodes[candidate]!.x - nodes[goalIndex]!.x, nodes[candidate]!.z - nodes[goalIndex]!.z);
      if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && candidate < best)) {
        bestSlot = slot;
        best = candidate;
        bestScore = score;
      }
    }
    openCount -= 1;
    scratch.open[bestSlot] = scratch.open[openCount]!;
    scratch.marks[best] = 2;
    if (best === goalIndex) {
      let length = 0;
      let cursor = goalIndex;
      while (cursor >= 0 && length < out.length) {
        out[length++] = cursor;
        cursor = scratch.parent[cursor]!;
      }
      for (let a = 0, b = length - 1; a < b; a += 1, b -= 1) {
        const value = out[a]!;
        out[a] = out[b]!;
        out[b] = value;
      }
      return length;
    }
    for (let edge = 0; edge < graph.edges.length; edge += 1) {
      const pair = graph.edges[edge]!;
      let next = -1;
      if (pair[0] === nodes[best]!.id) {
        const mapped = scratch.nodeIndex?.get(pair[1]);
        if (mapped !== undefined) next = mapped;
        else for (let node = 0; node < count; node += 1) if (nodes[node]!.id === pair[1]) { next = node; break; }
      } else if (pair[1] === nodes[best]!.id) {
        const mapped = scratch.nodeIndex?.get(pair[0]);
        if (mapped !== undefined) next = mapped;
        else for (let node = 0; node < count; node += 1) if (nodes[node]!.id === pair[0]) { next = node; break; }
      }
      if (next < 0 || scratch.marks[next] === 2) continue;
      const dx = nodes[next]!.x - nodes[best]!.x;
      const dz = nodes[next]!.z - nodes[best]!.z;
      const nextG = scratch.g[best]! + Math.hypot(dx, dz);
      if (nextG >= scratch.g[next]! - 1e-9) continue;
      scratch.g[next] = nextG;
      scratch.parent[next] = best;
      if (scratch.marks[next] === 0) {
        scratch.marks[next] = 1;
        scratch.open[openCount++] = next;
      }
    }
  }
  return 0;
}

/** Deterministic shortest path over the undirected village navigation graph. */
export function findPath(graph: NavGraph, startId: string, goalId: string): string[] | null {
  const nodes = graph.nodes;
  const start = nodes.findIndex((node) => node.id === startId);
  const goal = nodes.findIndex((node) => node.id === goalId);
  if (start < 0 || goal < 0) return null;
  if (start === goal) return [startId];

  const index = new Map<string, number>();
  for (let i = 0; i < nodes.length; i += 1) index.set(nodes[i]!.id, i);
  const neighbors: number[][] = Array.from({ length: nodes.length }, () => []);
  for (const [aId, bId] of graph.edges) {
    const a = index.get(aId);
    const b = index.get(bId);
    if (a === undefined || b === undefined || a === b) continue;
    if (!neighbors[a]!.includes(b)) neighbors[a]!.push(b);
    if (!neighbors[b]!.includes(a)) neighbors[b]!.push(a);
  }

  const g = new Float64Array(nodes.length);
  g.fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(nodes.length);
  parent.fill(-1);
  const open: number[] = [start];
  g[start] = 0;

  const heuristic = (a: number, b: number): number => {
    const dx = nodes[a]!.x - nodes[b]!.x;
    const dz = nodes[a]!.z - nodes[b]!.z;
    return Math.hypot(dx, dz);
  };
  const openHas = (value: number): boolean => open.includes(value);

  while (open.length > 0) {
    let bestSlot = 0;
    let best = open[0]!;
    let bestScore = g[best]! + heuristic(best, goal);
    for (let i = 1; i < open.length; i += 1) {
      const candidate = open[i]!;
      const score = g[candidate]! + heuristic(candidate, goal);
      if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && candidate < best)) {
        bestSlot = i;
        best = candidate;
        bestScore = score;
      }
    }
    open.splice(bestSlot, 1);
    if (best === goal) {
      const result: string[] = [];
      let cursor = goal;
      while (cursor >= 0) {
        result.push(nodes[cursor]!.id);
        cursor = parent[cursor]!;
      }
      result.reverse();
      return result;
    }
    for (const next of neighbors[best]!) {
      const dx = nodes[next]!.x - nodes[best]!.x;
      const dz = nodes[next]!.z - nodes[best]!.z;
      const nextG = g[best]! + Math.hypot(dx, dz);
      if (nextG >= g[next]! - 1e-9) continue;
      g[next] = nextG;
      parent[next] = best;
      if (!openHas(next)) open.push(next);
    }
  }
  return null;
}

export const shortestPath = findPath;
export const aStar = findPath;

