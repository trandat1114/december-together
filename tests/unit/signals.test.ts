import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { RoadNet } from '../../src/game/roads';
import { LaneGraph } from '../../src/game/traffic/laneGraph';
import { SIGNAL_TIMING, SignalAspect, TrafficSignals, planSignals, type SignalApproach, type SignalPlan } from '../../src/game/traffic/signals';
import { Traffic } from '../../src/game/traffic/traffic';

const dt = 1 / 60;
const T = SIGNAL_TIMING;

/** A plan with one controller whose phases hold the given approach counts (geometry unused by the controller). */
function syntheticPlan(phases: number[][]): SignalPlan {
  const count = Math.max(...phases.flat()) + 1;
  const approaches = Array.from({ length: count }, (_, a): SignalApproach => ({
    controller: 0, phase: phases.findIndex((p) => p.includes(a)), box: 0, road: 0, dir: 1, lineNode: 0, x: 0, z: 0, tx: 1, tz: 0,
    half: 1.6, surfaceY: 0.03, railLine: false, poleX: 0, poleZ: 0, poleY: 0, head: true,
  }));
  return { controllers: [{ junctions: [0], box: 0, phases }], approaches, junctions: [0] };
}

/** Run a controller; returns the aspect strings over time ("G", "A", "R" per approach) whenever they change. */
function run(signals: TrafficSignals, seconds: number, demand: (t: number) => number[]): { t: number; aspects: string }[] {
  const out: { t: number; aspects: string }[] = [];
  const d = new Uint8Array(signals.plan.approaches.length);
  const name = (a: number): string => (a === SignalAspect.GREEN ? 'G' : a === SignalAspect.AMBER ? 'A' : 'R');
  for (let step = 0; step < seconds * 60; step += 1) {
    const t = step * dt;
    d.set(demand(t));
    signals.update(dt, d);
    const aspects = Array.from(signals.aspects, name).join('');
    if (out.length === 0 || out[out.length - 1]!.aspects !== aspects) out.push({ t: Math.round(t * 100) / 100, aspects });
  }
  return out;
}

describe('traffic signal controller', () => {
  it('runs main green, amber, all-red, side green, amber, all-red and back with the configured times', () => {
    // approach 0 is the main road, 1 the side road; vehicles wait on both all the time
    const signals = new TrafficSignals(syntheticPlan([[0], [1]]));
    const changes = run(signals, 60, () => [1, 1]);
    expect(changes.slice(0, 7).map((c) => c.aspects)).toEqual(['GR', 'AR', 'RR', 'RG', 'RA', 'RR', 'GR']);
    const at = (k: number): number => changes[k]!.t;
    // main green to its maximum while the main road also has traffic; amber; all-red clearance; side green maximum
    expect(at(1) - at(0)).toBeCloseTo(T.mainMax, 1);
    expect(at(2) - at(1)).toBeCloseTo(T.amber, 1);
    expect(at(3) - at(2)).toBeCloseTo(T.allRed, 1);
    expect(at(4) - at(3)).toBeCloseTo(T.sideMax, 1);
    expect(at(5) - at(4)).toBeCloseTo(T.amber, 1);
    expect(at(6) - at(5)).toBeCloseTo(T.allRed, 1);
  });

  it('rests on the main road without side demand, serves the side road on demand and ends its green early', () => {
    const signals = new TrafficSignals(syntheticPlan([[0], [1]]));
    // nobody on the side road for 40 s; then one vehicle arrives and has gone 3 s into its green
    let sideGreenAt = -1;
    const changes = run(signals, 70, (t) => {
      if (sideGreenAt < 0 && signals.aspects[1] === SignalAspect.GREEN) sideGreenAt = t;
      return [0, t >= 40 && (sideGreenAt < 0 || t < sideGreenAt + 3) ? 1 : 0];
    });
    expect(changes[0]!.aspects).toBe('GR');
    // main stays green until the side demand; it changes at once then (it has had more than its minimum)
    expect(changes[1]!.aspects).toBe('AR');
    expect(changes[1]!.t).toBeGreaterThanOrEqual(40);
    expect(changes[1]!.t).toBeLessThan(40.1);
    // the side green ends at its minimum once nobody is left
    const sideGreen = changes.findIndex((c) => c.aspects === 'RG');
    expect(changes[sideGreen + 1]!.t - changes[sideGreen]!.t).toBeCloseTo(T.sideMin, 1);
    // and the main road is green again, resting
    expect(changes[changes.length - 1]!.aspects).toBe('GR');
  });

  it('runs a merged staggered pair as one controller: never two phases off red at once, each side in turn', () => {
    // main road (both ways) = approaches 0 and 1; side road A = 2; side road B = 3
    const signals = new TrafficSignals(syntheticPlan([[0, 1], [2], [3]]));
    const changes = run(signals, 120, () => [1, 1, 1, 1]);
    for (const c of changes) {
      const open = [c.aspects.slice(0, 2), c.aspects[2], c.aspects[3]].filter((p) => p!.replace(/R/g, '') !== '').length;
      expect(open).toBeLessThanOrEqual(1);
      // both main approaches always show the same
      expect(c.aspects[0]).toBe(c.aspects[1]);
    }
    const greens = changes.filter((c) => c.aspects.includes('G')).map((c) => c.aspects);
    expect(greens.slice(0, 4)).toEqual(['GGRR', 'RRGR', 'RRRG', 'GGRR']);
  });

  it('staggers the junctions so they do not all switch together', () => {
    const plan = syntheticPlan([[0], [1]]);
    plan.controllers.push({ junctions: [1], box: 1, phases: [[2], [3]] }, { junctions: [2], box: 2, phases: [[4], [5]] });
    for (let a = 2; a < 6; a += 1) plan.approaches.push({ ...plan.approaches[a % 2]!, controller: a >> 1 });
    const signals = new TrafficSignals(plan);
    const changes = run(signals, 40, () => [1, 1, 1, 1, 1, 1]);
    // the three main greens end at different times
    const ends = [0, 2, 4].map((a) => changes.find((c) => c.aspects[a] === 'A')!.t);
    expect(new Set(ends.map((t) => Math.round(t))).size).toBe(3);
  });
});

describe('vehicles at a traffic light', () => {
  // a town block with a spur meeting its bottom edge: one T-junction on an ordinary street
  const net = new RoadNet([
    { id: 'block', pts: [[-20, -15], [20, -15], [20, 15], [-20, 15]], closed: true, width: 3.2, walk: 1 },
    // (the block's corners are splined: its bottom edge passes x = 0 at z ≈ -18.75, where the spur must end; long
    // enough that the box at its far end, where vehicles turn back, stays apart from the junction's)
    { id: 'spur', pts: [[0, -38], [0, -18.75]], closed: false, width: 3.2, walk: 1 },
  ]);

  it('plans one controller with the main road both ways and the side road, stop lines outside the box', () => {
    const graph = new LaneGraph(net, 0.85);
    const plan = planSignals(net, graph);
    expect(plan.controllers.length).toBe(1);
    expect(plan.controllers[0]!.phases.map((p) => p.length)).toEqual([2, 1]);
    for (const a of plan.approaches) {
      expect(graph.boxOf(a.lineNode)).toBe(-1);
      // the pole stands off the road and its sidewalk
      expect(net.paved(a.poleX, a.poleZ)).toBe(false);
    }
  });

  it('stops at the stop line on red (waiting at the light) and drives through on green', () => {
    const world = new World(64);
    const c = registerCoreComponents(world);
    const graph = new LaneGraph(net, 0.85);
    const plan = planSignals(net, graph);
    // along the block's bottom edge, dir 1 drives +x through the junction at x = 0
    const traffic = new Traffic(world, c, () => 0, graph, [
      { mesh: 1, speed: 1.5, seed: 3, start: graph.nearest(-15, -18.75, 1), destination: graph.nearest(15, -18.75, 1) },
    ]);
    traffic.setSignals(plan.approaches);
    const approach = plan.approaches.find((a) => a.road === 0 && a.dir === 1)!;
    const aspects = new Uint8Array(plan.approaches.length).fill(SignalAspect.RED);
    const id = entityIndex(traffic.entities[0]!);
    const X = c.Transform.x;
    const Z = c.Transform.z;
    // the car's front relative to the stop line along the lane (negative: before it)
    const past = (): number => (X[id]! - approach.x) * approach.tx + (Z[id]! - approach.z) * approach.tz + 0.97;
    let furthest = -Infinity;
    for (let step = 0; step < 60 * 20; step += 1) {
      traffic.setSignalAspects(aspects);
      traffic.update(dt, step * dt, new Float32Array(0), 0);
      furthest = Math.max(furthest, past());
    }
    const d = traffic.diagnose()[0]!;
    expect(d.block).toBe(`signal${plan.approaches.indexOf(approach)}`);
    expect(d.v).toBeLessThan(0.05);
    expect(furthest).toBeLessThan(0.05);
    expect(furthest).toBeGreaterThan(-0.6);
    expect(d.signal).toBeGreaterThan(10);
    expect(traffic.stats.signalWaiting).toBe(1);
    expect(traffic.stats.redStops).toBe(1);
    // waiting at a red light is not a standstill
    expect(traffic.stats.maxStill).toBeLessThan(1);
    aspects.fill(SignalAspect.GREEN);
    for (let step = 0; step < 60 * 10; step += 1) {
      traffic.setSignalAspects(aspects);
      traffic.update(dt, 20 + step * dt, new Float32Array(0), 0);
    }
    expect(past()).toBeGreaterThan(6);
    expect(traffic.stats.signalWaiting).toBe(0);
  });

  it('goes on amber when too close to stop, stops on amber when it can', () => {
    const world = new World(64);
    const c = registerCoreComponents(world);
    const graph = new LaneGraph(net, 0.85);
    const plan = planSignals(net, graph);
    const traffic = new Traffic(world, c, () => 0, graph, [
      { mesh: 1, speed: 1.5, seed: 3, start: graph.nearest(-15, -18.75, 1), destination: graph.nearest(15, -18.75, 1) },
    ]);
    traffic.setSignals(plan.approaches);
    const approach = plan.approaches.find((a) => a.road === 0 && a.dir === 1)!;
    const id = entityIndex(traffic.entities[0]!);
    const past = (): number => (c.Transform.x[id]! - approach.x) * approach.tx + (c.Transform.z[id]! - approach.z) * approach.tz + 0.97;
    const aspects = new Uint8Array(plan.approaches.length).fill(SignalAspect.GREEN);
    // green until the car is 0.2 m from its line at full speed: then amber, then red
    let step = 0;
    for (; step < 60 * 20 && past() < -0.2; step += 1) {
      traffic.setSignalAspects(aspects);
      traffic.update(dt, step * dt, new Float32Array(0), 0);
    }
    aspects.fill(SignalAspect.AMBER);
    for (let k = 0; k < 120; k += 1) {
      if (k === 60) aspects.fill(SignalAspect.RED);
      traffic.setSignalAspects(aspects);
      traffic.update(dt, (step + k) * dt, new Float32Array(0), 0);
    }
    // it could not stop comfortably in 0.2 m: it went through
    expect(past()).toBeGreaterThan(1.5);
  });
});
