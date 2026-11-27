import { describe, expect, it } from 'vitest';
import { registerCoreComponents, World } from '../../src/engine/ecs';
import { RoadNet } from '../../src/game/roads';
import { LaneGraph } from '../../src/game/traffic/laneGraph';
import { Traffic } from '../../src/game/traffic/traffic';

const net = new RoadNet([
  { id: 'square', pts: [[-6, -4], [6, -4], [6, 4], [-6, 4]], closed: true, width: 3.2, walk: 1 },
  { id: 'spur', pts: [[0, -8], [0, -4]], closed: false, width: 3.2, walk: 1 },
]);

describe('LaneGraph', () => {
  it('creates directed lanes and finds a deterministic route', () => {
    const graph = new LaneGraph(net);
    expect(graph.size).toBeGreaterThan(8);
    const start = graph.nearest(-5, -3, 1);
    const goal = graph.nearest(5, 3, 1);
    const route = graph.route(start, goal);
    expect(route.length).toBeGreaterThan(1);
    expect(route[0]).toBe(start);
    expect(route[route.length - 1]).toBe(goal);
  });

  it('exposes junction connectors as conflict edges', () => {
    const graph = new LaneGraph(net);
    const conflictEdges = graph.nodes.flatMap((node) => graph.outgoing(node.id)).filter((edge) => edge.conflictZone >= 0);
    expect(conflictEdges.length).toBeGreaterThan(0);
  });
});

describe('Traffic', () => {
  it('keeps routed vehicles finite and exports positions/headings', () => {
    const world = new World(128);
    const components = registerCoreComponents(world);
    const graph = new LaneGraph(net);
    const traffic = new Traffic(world, components, () => 0, graph, [
      { mesh: 1, speed: 1.4, seed: 11, start: graph.nearest(-5, -3, 1), destination: graph.nearest(5, 3, 1) },
      { mesh: 1, speed: 1.6, seed: 29, start: graph.nearest(5, 3, -1), destination: graph.nearest(-5, -3, -1) },
    ]);
    const positions = new Float32Array(4);
    const headings = new Float32Array(2);
    for (let step = 0; step < 60 * 12; step += 1) traffic.update(1 / 60, step / 60, new Float32Array(0), 0);
    expect(traffic.positions(positions, headings)).toBe(2);
    for (const value of [...positions, ...headings]) expect(Number.isFinite(value)).toBe(true);
  });

  it('keeps a bounded four-minute synthetic probe moving', () => {
    const world = new World(256);
    const components = registerCoreComponents(world);
    const graph = new LaneGraph(net);
    const traffic = new Traffic(world, components, () => 0, graph, Array.from({ length: 12 }, (_, i) => ({
      mesh: 1, speed: 1.25 + (i % 3) * 0.15, seed: 101 + i * 7,
      start: graph.destination(101 + i * 7), destination: graph.destination(900 + i * 13),
    })));
    for (let step = 0; step < 60 * 240; step += 1) traffic.update(1 / 60, step / 60, new Float32Array(0), 0);
    expect(traffic.maxWaitingSeconds).toBeLessThan(20);
  });
});
