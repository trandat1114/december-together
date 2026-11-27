import { describe, expect, it } from 'vitest';
import { findPath } from '../../src/game/pathfind';
import type { NavGraph } from '../../src/game/villagers';

describe('village pathfinding', () => {
  it('returns the shortest deterministic graph path', () => {
    const graph: NavGraph = {
      nodes: [
        { id: 'a', x: 0, z: 0 }, { id: 'b', x: 1, z: 0 }, { id: 'c', x: 2, z: 0 }, { id: 'd', x: 0, z: 2 },
      ],
      edges: [['a', 'b'], ['b', 'c'], ['a', 'd'], ['d', 'c']],
    };
    expect(findPath(graph, 'a', 'c')).toEqual(['a', 'b', 'c']);
  });

  it('returns null for an unreachable target', () => {
    const graph: NavGraph = { nodes: [{ id: 'a', x: 0, z: 0 }, { id: 'b', x: 1, z: 0 }], edges: [] };
    expect(findPath(graph, 'a', 'b')).toBeNull();
    expect(findPath(graph, 'missing', 'b')).toBeNull();
  });
});

