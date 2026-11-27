/** DT-16a compatibility: deterministic graph search remains the shared route primitive for safe walkers. */
import type { NavGraph } from './villagers';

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

