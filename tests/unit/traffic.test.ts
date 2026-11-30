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

  it('routes between any two lanes of the real town network (no one-way traps at junctions)', async () => {
    const { NET } = await import('../../src/game/firstSnow');
    const graph = new LaneGraph(NET, 0.85);
    // every lane outside the junction boxes is routable (inside a box, turns leave the lane stubs on curves)
    const lanes = graph.nodes.filter((node) => node.road >= 0 && graph.boxOf(node.id) < 0);
    expect(lanes.filter((node) => graph.routableNode(node.id)).length / lanes.length).toBeGreaterThan(0.98);
    const roads = new Set(graph.nodes.filter((node) => node.road >= 0 && graph.routableNode(node.id)).map((node) => node.road));
    expect(roads.size).toBe(NET.roads.length);
    for (let k = 0; k < 40; k += 1) expect(graph.route(graph.destination(700 + k * 19), graph.destination(831 + k * 23)).length).toBeGreaterThan(1);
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
    // a town-sized block with a cul-de-sac spur (the tiny square above is all junction)
    const block = new RoadNet([
      { id: 'block', pts: [[-20, -15], [20, -15], [20, 15], [-20, 15]], closed: true, width: 3.2, walk: 1 },
      { id: 'spur', pts: [[0, -27], [0, -15]], closed: false, width: 3.2, walk: 1 },
    ]);
    const graph = new LaneGraph(block);
    const traffic = new Traffic(world, components, () => 0, graph, Array.from({ length: 12 }, (_, i) => ({
      mesh: 1, speed: 1.25 + (i % 3) * 0.15, seed: 101 + i * 7,
      start: graph.destination(101 + i * 7), destination: graph.destination(900 + i * 13),
    })));
    for (let step = 0; step < 60 * 240; step += 1) traffic.update(1 / 60, step / 60, new Float32Array(0), 0);
    // a real standstill measure now (the old one was reset by its own deadlock breaker every 8 s)
    expect(traffic.maxWaitingSeconds).toBeLessThan(20);
    expect(traffic.stats.breakers).toBe(0);
  });
});
