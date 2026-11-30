import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { CROSSING_DUE, CROSSING_LAYOUT, CROSSING_SOON, CROSSING_STOP } from '../../src/game/rail/crossings';
import { CrossingState, CrossingStates, type LevelCrossing } from '../../src/game/rail/crossings';
import { RailSystem, type RailTrackSpec, type TrainSpec } from '../../src/game/rail/rail';
import { RoadNet } from '../../src/game/roads';
import { LaneGraph } from '../../src/game/traffic/laneGraph';
import { Traffic } from '../../src/game/traffic/traffic';
import { Villagers, type NavGraph, type Person, type Town } from '../../src/game/villagers';

/** A loop round an 80 × 40 m rectangle; its bottom edge runs along x at z = -20 (+x, or -x when reversed). */
const OUTER: [number, number][] = [[-40, -20], [40, -20], [40, 20], [-40, 20]];
/** The parallel inner track 2.2 m in, run the other way round. */
const INNER: [number, number][] = [[-37.8, 17.8], [37.8, 17.8], [37.8, -17.8], [-37.8, -17.8]];
/** A road along z crossing both tracks of the bottom edge at x = 0. */
const CROSSING: LevelCrossing = { x: 0, z: -18.9, rx: 0, rz: 1, half: 2.6, road: 1.6 };
const CONSIST = [{ mesh: 1, length: 3.4 }, { mesh: 1, length: 3.6 }, { mesh: 1, length: 3.6 }];

function railWith(tracks: RailTrackSpec[], trains: TrainSpec[]): RailSystem {
  const world = new World(64);
  return new RailSystem(world, registerCoreComponents(world), () => 0, tracks, [], trains);
}

interface Run {
  /** every state the crossing went through, in order (repeats collapsed) */
  states: number[];
  /** seconds the booms were fully down before a train first reached the road; frames a train was on the road with the booms not down */
  downBefore: number[];
  unsafe: number;
}

/** Run the rail and the crossing; a train is "on the road" when any car centre is within the road corridor. */
function run(rail: RailSystem, crossing: LevelCrossing, seconds: number): Run {
  const cr = new CrossingStates([crossing], rail);
  const xz = new Float32Array(2 * 16);
  const out: Run = { states: [cr.state(0)], downBefore: [], unsafe: 0 };
  let downSince = -1;
  let onRoad = false;
  for (let step = 0; step < seconds * 60; step += 1) {
    rail.update(1 / 60, step / 60);
    cr.update(1 / 60);
    const s = cr.state(0);
    if (s !== out.states[out.states.length - 1]) out.states.push(s);
    if (s === CrossingState.CLOSED && downSince < 0) downSince = step / 60;
    if (s !== CrossingState.CLOSED) downSince = -1;
    const n = rail.carPositions(xz);
    let nowOnRoad = false;
    for (let k = 0; k < n; k += 1) {
      if (Math.abs(xz[k * 2]! - crossing.x) < crossing.half + 1.8 && Math.abs(xz[k * 2 + 1]! - crossing.z) < 3) nowOnRoad = true;
    }
    if (nowOnRoad && !onRoad) out.downBefore.push(downSince < 0 ? -1 : step / 60 - downSince);
    if (nowOnRoad && cr.lowered(0) < 1) out.unsafe += 1;
    onRoad = nowOnRoad;
  }
  return out;
}

describe('level crossing state machine', () => {
  it('closes before a train arrives and opens after it has cleared (CLEAR → WARNING → CLOSED → OPENING → CLEAR)', () => {
    // the nose starts 30 m before the crossing on the outer track, running +x
    const rail = railWith([{ id: 'outer', points: OUTER, closed: true }], [{ mesh: 1, speed: 3, seed: 1, startT: 8.3 / 240, cars: CONSIST }]);
    const r = run(rail, CROSSING, 40);
    expect(r.states).toEqual([CrossingState.CLEAR, CrossingState.WARNING, CrossingState.CLOSED, CrossingState.OPENING, CrossingState.CLEAR]);
    expect(r.downBefore.length).toBe(1);
    expect(r.downBefore[0]).toBeGreaterThan(1.5);
    expect(r.unsafe).toBe(0);
  });

  it('works the same for a train coming the other way', () => {
    // the same loop run the other way round: along the bottom edge the train now runs -x, its nose 30 m before x = 0
    const reversed: [number, number][] = [[-40, 20], [40, 20], [40, -20], [-40, -20]];
    const startT = (80 + 40 + 40 - 30 - 1.7) / 240;
    const rail = railWith([{ id: 'outer', points: reversed, closed: true }], [{ mesh: 1, speed: 3, seed: 1, startT, cars: CONSIST }]);
    const r = run(rail, CROSSING, 40);
    expect(r.states).toEqual([CrossingState.CLEAR, CrossingState.WARNING, CrossingState.CLOSED, CrossingState.OPENING, CrossingState.CLEAR]);
    expect(r.downBefore[0]).toBeGreaterThan(1.5);
    expect(r.unsafe).toBe(0);
  });

  it('stays closed for a second train on the other track and opens only after both have cleared', () => {
    // A runs +x on the outer track (nose 30 m out); B runs -x on the inner track and reaches the road a few seconds later
    const innerLength = 2 * (75.6 + 35.6);
    const rail = railWith(
      [{ id: 'outer', points: OUTER, closed: true }, { id: 'inner', points: INNER, closed: true }],
      [
        { mesh: 1, speed: 3, seed: 1, track: 'outer', startT: 8.3 / 240, cars: CONSIST },
        { mesh: 1, speed: 3, seed: 2, track: 'inner', startT: (149 - 42 - 1.7) / innerLength, cars: CONSIST },
      ],
    );
    const r = run(rail, CROSSING, 50);
    expect(r.states[0]).toBe(CrossingState.CLEAR);
    expect(r.states[r.states.length - 1]).toBe(CrossingState.CLEAR);
    // one closure for both trains: never back to CLEAR in between
    expect(r.states.filter((s) => s === CrossingState.CLEAR).length).toBe(2);
    expect(r.unsafe).toBe(0);
  });

  it('ignores a train standing far off and raises the soon and due flags ahead of the closure', () => {
    const rail = railWith([{ id: 'outer', points: OUTER, closed: true }], [{ mesh: 1, speed: 0, seed: 1, startT: 0.6, cars: CONSIST }]);
    const cr = new CrossingStates([CROSSING], rail);
    const flags = new Uint8Array(1);
    for (let step = 0; step < 600; step += 1) {
      rail.update(1 / 60, step / 60);
      cr.update(1 / 60);
    }
    cr.flags(flags);
    expect(cr.state(0)).toBe(CrossingState.CLEAR);
    expect(flags[0]).toBe(0);
    // a train coming: villagers stop starting across first, then junction entries, then the booms come down
    const coming = railWith([{ id: 'outer', points: OUTER, closed: true }], [{ mesh: 1, speed: 3, seed: 1, startT: 160 / 240, cars: CONSIST }]);
    const watch = new CrossingStates([CROSSING], coming);
    const first: Record<number, number> = {};
    for (let step = 0; step < 60 * 60; step += 1) {
      coming.update(1 / 60, step / 60);
      watch.update(1 / 60);
      watch.flags(flags);
      for (const bit of [CROSSING_SOON, CROSSING_DUE, CROSSING_STOP]) if ((flags[0]! & bit) !== 0 && first[bit] === undefined) first[bit] = step;
    }
    expect(first[CROSSING_SOON]).toBeLessThan(first[CROSSING_DUE]!);
    expect(first[CROSSING_DUE]).toBeLessThan(first[CROSSING_STOP]!);
  });
});

describe('road traffic at a level crossing', () => {
  // a town block; the crossing sits in the middle of its top edge, where the road runs along x
  const block = new RoadNet([
    { id: 'block', pts: [[-20, -15], [20, -15], [20, 15], [-20, 15]], closed: true, width: 3.2, walk: 1 },
    { id: 'spur', pts: [[0, -27], [0, -15]], closed: false, width: 3.2, walk: 1 },
  ]);
  // (the block's corners are splined, so take the crossing from the road itself: the top sample nearest x = 0)
  const top = block.roads[0]!.samples.filter((p) => p.z > 0).reduce((a, b) => (Math.abs(b.x) < Math.abs(a.x) ? b : a));
  const gate = { x: top.x, z: top.z, rx: top.tx, rz: top.tz };

  it('stops at the stop line while the crossing is not clear (waiting for the train) and drives on when it opens', () => {
    const world = new World(64);
    const c = registerCoreComponents(world);
    const graph = new LaneGraph(block);
    // the block's top edge runs -x along its samples (dir 1), so dir -1 drives +x towards the crossing from x = -14
    const traffic = new Traffic(world, c, () => 0, graph, [
      { mesh: 1, speed: 1.5, seed: 3, start: graph.nearest(-14, 15, -1), destination: graph.nearest(14, 15, -1) },
      { mesh: 1, speed: 1.4, seed: 5, start: graph.nearest(14, 15, 1), destination: graph.nearest(-14, 15, 1) },
    ]);
    traffic.setCrossings([gate]);
    const flags = new Uint8Array([CROSSING_STOP | CROSSING_DUE | CROSSING_SOON]);
    const ids = traffic.entities.map((e) => entityIndex(e));
    const T = c.Transform;
    const start = ids.map((i) => T.x[i]!);
    let closestFront = Infinity;
    for (let step = 0; step < 60 * 30; step += 1) {
      traffic.setCrossingFlags(flags);
      traffic.update(1 / 60, step / 60, new Float32Array(0), 0);
      // front bumper's distance from the crossing centre, for each car still on its own side
      ids.forEach((i, k) => {
        if (Math.sign(T.x[i]!) === Math.sign(start[k]!)) closestFront = Math.min(closestFront, Math.abs(T.x[i]!) - 0.97);
      });
    }
    const diag = traffic.diagnose();
    // both wait at their stop lines: never under the boom, and pulled up close to the painted line
    expect(closestFront).toBeGreaterThan(CROSSING_LAYOUT.armU + 0.1);
    for (const d of diag) {
      expect(d.block).toBe('rail0');
      expect(d.v).toBeLessThan(0.05);
      expect(Math.abs(d.x) - 0.97).toBeLessThan(CROSSING_LAYOUT.stopU + 0.6);
      expect(d.train).toBeGreaterThan(10);
    }
    const waiting = traffic.stats;
    expect(waiting.trainWaiting).toBe(2);
    expect(waiting.railStops).toBe(2);
    // waiting for a train is not a standstill (the network probe's 20 s limit stays meaningful)
    expect(waiting.maxStill).toBeLessThan(1);
    expect(waiting.maxTrainWait).toBeGreaterThan(20);
    // the booms go up: both drive over the crossing
    flags[0] = 0;
    for (let step = 0; step < 60 * 15; step += 1) {
      traffic.setCrossingFlags(flags);
      traffic.update(1 / 60, 30 + step / 60, new Float32Array(0), 0);
    }
    ids.forEach((i, k) => expect(Math.sign(T.x[i]!)).toBe(-Math.sign(start[k]!)));
    expect(traffic.stats.trainWaiting).toBe(0);
  });

  it('keeps the tracks clear: does not drive onto the crossing when a queue beyond it leaves no room', () => {
    const world = new World(64);
    const c = registerCoreComponents(world);
    const graph = new LaneGraph(block);
    // a stalled car just past the crossing (it never moves: speed ~0) and one arriving behind it
    const traffic = new Traffic(world, c, () => 0, graph, [
      { mesh: 1, speed: 0.2, seed: 7, start: graph.nearest(3.6, 15, -1), destination: graph.nearest(14, 15, -1) },
      { mesh: 1, speed: 1.5, seed: 3, start: graph.nearest(-14, 15, -1), destination: graph.nearest(14, 15, -1) },
    ]);
    traffic.setCrossings([gate]);
    const ids = traffic.entities.map((e) => entityIndex(e));
    const T = c.Transform;
    let onTracks = 0;
    let keptClear = false;
    for (let step = 0; step < 60 * 8; step += 1) {
      traffic.setCrossingFlags(new Uint8Array(1));
      traffic.update(1 / 60, step / 60, new Float32Array(0), 0);
      // the slow car crawls on at 0.2 m/s, so the follower may cross only once there is room for it beyond the tracks
      const lead = T.x[ids[0]!]!;
      const x = T.x[ids[1]!]!;
      if (Math.abs(x) < CROSSING_LAYOUT.clearU + 0.97 && lead - x < 2 * 0.97 + 0.3) onTracks += 1;
      if (traffic.diagnose()[1]!.block === 'keep-clear0') keptClear = true;
    }
    expect(onTracks).toBe(0);
    expect(keptClear).toBe(true);
  });
});

describe('villagers at a level crossing', () => {
  /** A sidewalk along x from -12 to 12 over a level crossing at x = 0, with things to do at both ends. */
  function sidewalkTown(): Town {
    const nodes = Array.from({ length: 17 }, (_, k) => ({ id: `n${k}`, x: -12 + k * 1.5, z: 0, social: k % 4 === 0 }));
    const graph: NavGraph = { nodes, edges: nodes.slice(1).map((n, k) => [nodes[k]!.id, n.id] as [string, string]) };
    return {
      graph,
      nodeFor: { stall: 'n0', fire: 'n16', carol: 'n1', snowball: 'n15', 'seat:0': 'n2', 'seat:1': 'n14', 'shop:gift': 'n16' },
      seats: [{ x: -9, z: 0, rotY: 0, seatY: 0.1 }, { x: 9, z: 0, rotY: 0, seatY: 0.1 }],
      stall: { queue: [[-11.5, 0]], face: [-12, 0], vendor: [-12.5, 0] },
      fire: { x: 12, z: 0, radius: 1 },
      carol: { x: -10.5, z: 0, face: [-10.5, 1], spacing: 0.7 },
      snowball: { teamA: [10.5, 1], teamB: [11.5, 1] },
      pond: { cx: 11, cz: 2, rx: 0.7, rz: 0.5 },
      shops: [{ id: 'gift', x: 12, z: 0, face: [12, 1] }],
      walkable: () => true,
    };
  }

  it('wait on the sidewalk before the tracks while a train is coming, then walk on', () => {
    const world = new World(256);
    const c = registerCoreComponents(world);
    const cast: Person[] = Array.from({ length: 10 }, (_, i) => ({ mesh: 1, scale: 0.8, seed: 300 + i * 17, kind: 'adult', role: 'stroller' }));
    const villagers = new Villagers(world, c, () => 0, sidewalkTown(), { people: cast }, { snowball: 2, cup: 3 });
    const wait = new Uint8Array([1]);
    villagers.setRailCrossings([{ x: 0, z: 0, rx: 1, rz: 0, waitU: CROSSING_LAYOUT.walkU, halfV: 3 }], wait);
    const ids = villagers.entities.map((e) => entityIndex(e));
    const T = c.Transform;
    // who has been outside the wait line since the crossing closed: they must not walk onto the tracks
    const outside = ids.map((i) => Math.abs(T.x[i]!) > CROSSING_LAYOUT.walkU);
    let entered = 0;
    let mostWaiting = 0;
    for (let step = 0; step < 60 * 120; step += 1) {
      villagers.update(1 / 60, step / 60, false);
      mostWaiting = Math.max(mostWaiting, villagers.waitingForTrain);
      ids.forEach((i, k) => {
        if (Math.abs(T.x[i]!) > CROSSING_LAYOUT.walkU) outside[k] = true;
        else if (outside[k] && Math.abs(T.x[i]!) < 2.05) entered += 1;
      });
    }
    expect(entered).toBe(0);
    expect(mostWaiting).toBeGreaterThan(0);
    // open: people walk over the tracks again
    wait[0] = 0;
    const side = ids.map((i) => Math.sign(T.x[i]!));
    let crossed = 0;
    for (let step = 0; step < 60 * 90; step += 1) {
      villagers.update(1 / 60, 120 + step / 60, false);
      ids.forEach((i, k) => {
        if (side[k] !== 0 && Math.sign(T.x[i]!) === -side[k]! && Math.abs(T.x[i]!) > 2.5) {
          crossed += 1;
          side[k] = 0;
        }
      });
    }
    expect(villagers.waitingForTrain).toBe(0);
    expect(crossed).toBeGreaterThan(0);
  });
});
