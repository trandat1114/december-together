import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../../engine/ecs';
import type { RoadNet } from '../roads';
import { CROSSING_LAYOUT } from '../rail/crossings';
import { LaneGraph, type LaneDirection } from './laneGraph';

/**
 * Traffic lights at the T-junctions of the ordinary streets (owner: "giao lộ cần đèn xanh đèn đỏ"). Roundabout rings
 * and the parking aisle keep give-way. Each signalised junction box gets one controller that runs its phases in turn
 * (the main road both ways, then each side road): green, amber, all-red clearance. Two junctions whose boxes merged
 * (a staggered pair) share one controller, so they never give conflicting greens into the same box. The controller is
 * demand-actuated: the main road rests on green until a vehicle waits on a side road, and a side green ends early when
 * nobody is left to go. Road traffic (traffic.ts) stops at each approach's stop line on red, and on amber when it can
 * stop comfortably; a green approach still needs its junction box granted, so turning vehicles still yield.
 */

/** Main roads whose junctions keep give-way: the roundabout rings and the parking aisle (no sidewalks). */
const GIVE_WAY_MAIN = new Set(['ring', 'ring_mall', 'ring_tropical', 'ring_eco', 'aisle_mall']);

/** Lane offset of the town traffic (life.ts LANE); the shared lane graph is built with it. */
export const TOWN_LANE = 0.85;

export const SignalAspect = { RED: 0, AMBER: 1, GREEN: 2 } as const;
export type SignalAspectValue = (typeof SignalAspect)[keyof typeof SignalAspect];

/** Seconds: main road green 12–16 (rests on green without side demand), side road green 7–9, amber, all-red. */
export const SIGNAL_TIMING = { mainMin: 12, mainMax: 16, sideMin: 7, sideMax: 9, amber: 2, allRed: 1.5 } as const;

/** Heights of the head: the pole top, and the three lens centres (red, amber, green) above the pole's foot. */
export const SIGNAL_HEAD = { poleTop: 1.62, lensY: [2.04, 1.87, 1.7], lensR: 0.062, front: 0.085 } as const;

/** One lane arriving at a signalised junction box. */
export interface SignalApproach {
  /** controller and the phase (0 = main road) that gives this approach green */
  controller: number;
  phase: number;
  /** the junction box it enters and the lane it arrives on (road index, travel direction along the road) */
  box: number;
  road: number;
  dir: LaneDirection;
  /** the lane node at the stop line: vehicles' fronts stop before it on red */
  lineNode: number;
  /** the stop line's centre on the road centre line, the travel direction, and the road's half width */
  x: number;
  z: number;
  tx: number;
  tz: number;
  half: number;
  /** road surface height (for the painted line) */
  surfaceY: number;
  /** the stop line is a level crossing's (already painted there): no second line */
  railLine: boolean;
  /** the signal pole: on the driver's right on the verge at the stop line; `head` false where none fits */
  poleX: number;
  poleZ: number;
  poleY: number;
  head: boolean;
}

/** One signalised junction box: the junctions in it and its phases (approach indices given green together). */
export interface SignalController {
  junctions: number[];
  box: number;
  phases: number[][];
}

export interface SignalPlan {
  controllers: SignalController[];
  approaches: SignalApproach[];
  /** junction indices (RoadNet.junctions) that carry signals */
  junctions: number[];
}

const graphs = new WeakMap<RoadNet, LaneGraph>();
const plans = new WeakMap<RoadNet, SignalPlan>();

/** The town's lane graph, built once and shared (the signal plan and the traffic in life.ts use the same one). */
export function townLaneGraph(net: RoadNet): LaneGraph {
  let graph = graphs.get(net);
  if (!graph) {
    graph = new LaneGraph(net, TOWN_LANE);
    graphs.set(net, graph);
  }
  return graph;
}

/** The town's signal plan, built once from the road net (firstSnow.ts settles the poles, life.ts drives it). */
export function townSignals(net: RoadNet, rail: readonly (readonly number[])[] = []): SignalPlan {
  let plan = plans.get(net);
  if (!plan) {
    plan = planSignals(net, townLaneGraph(net), rail);
    plans.set(net, plan);
  }
  return plan;
}

/** Junctions that get traffic lights: the main road is an ordinary street (not a roundabout ring, has sidewalks). */
export function signalisedJunctions(net: RoadNet): number[] {
  const out: number[] = [];
  net.junctions.forEach((j, i) => {
    const main = net.roads[j.main]!;
    if (!GIVE_WAY_MAIN.has(main.spec.id) && main.spec.walk > 0) out.push(i);
  });
  return out;
}

/**
 * Lay out the controllers and their approaches. `rail` lists level crossings as [x, z, ...] (railCrossings()): an
 * approach that crosses the tracks just before its junction stops at the crossing's own stop line, never on the tracks.
 */
export function planSignals(net: RoadNet, graph: LaneGraph, rail: readonly (readonly number[])[] = []): SignalPlan {
  const junctions = signalisedJunctions(net);
  // the junction box each signalised junction lies in (its centre is the main road sample nearest its mouth)
  const boxOfJunction = new Map<number, number>();
  for (const ji of junctions) {
    const c = junctionCentre(net, ji);
    let best = -1;
    let bd = 2.5;
    for (const n of graph.nodes) {
      const b = graph.boxOf(n.id);
      const d = Math.hypot(n.x - c[0], n.z - c[1]);
      if (b >= 0 && d < bd) {
        bd = d;
        best = b;
      }
    }
    if (best >= 0) boxOfJunction.set(ji, best);
  }
  // incoming edges, to walk back from a box entry to the stop line
  const pred = new Int32Array(graph.nodes.length).fill(-1);
  for (const n of graph.nodes) {
    for (const e of graph.outgoing(n.id)) {
      const to = graph.node(e.to);
      if (to.road >= 0 && n.road === to.road && n.dir === to.dir) pred[e.to] = n.id;
    }
  }
  const controllers: SignalController[] = [];
  const approaches: SignalApproach[] = [];
  const boxes = [...new Set(boxOfJunction.values())].sort((a, b) => a - b);
  for (const box of boxes) {
    const members = junctions.filter((ji) => boxOfJunction.get(ji) === box);
    const mains = new Set(members.map((ji) => net.junctions[ji]!.main));
    const sides = members.map((ji) => net.junctions[ji]!.arriving);
    const controller: SignalController = { junctions: members, box, phases: [[], ...sides.map((): number[] => [])] };
    // every lane that drives into the box from outside it is an approach
    const seen = new Set<string>();
    for (const n of graph.nodes) {
      if (n.road < 0 || graph.boxOf(n.id) === box) continue;
      if (!graph.outgoing(n.id).some((e) => graph.boxOf(e.to) === box)) continue;
      const key = `${n.road}:${n.dir}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const side = sides.indexOf(n.road);
      if (!mains.has(n.road) && side < 0) continue;
      const phase = mains.has(n.road) ? 0 : 1 + side;
      const approach = placeApproach(net, graph, pred, n.id, rail);
      approach.controller = controllers.length;
      approach.phase = phase;
      approach.box = box;
      controller.phases[phase]!.push(approaches.length);
      approaches.push(approach);
    }
    controller.phases = controller.phases.filter((p) => p.length > 0);
    // phase indices may have shifted after dropping empty ones
    controller.phases.forEach((p, k) => p.forEach((a) => (approaches[a]!.phase = k)));
    controllers.push(controller);
  }
  return { controllers, approaches, junctions: [...boxOfJunction.keys()] };
}

function junctionCentre(net: RoadNet, ji: number): [number, number] {
  const j = net.junctions[ji]!;
  const q = net.roads[j.arriving]!.samples[j.mouth]!;
  let best = net.roads[j.main]!.samples[0]!;
  for (const p of net.roads[j.main]!.samples) if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < (best.x - q.x) ** 2 + (best.z - q.z) ** 2) best = p;
  return [best.x, best.z];
}

/**
 * Where an approach stops and where its signal stands. The stop line lies 1.2 m before the box (room for a turning
 * bus's corners), moved back clear of a zebra crossing just before the junction, or to a level crossing's stop line
 * when the tracks lie just before it. The pole stands on the verge on the driver's right at the line, never on a
 * sidewalk or a junction's corner asphalt (it steps back along the road until it is clear).
 */
function placeApproach(net: RoadNet, graph: LaneGraph, pred: Int32Array, entry: number, rail: readonly (readonly number[])[]): SignalApproach {
  const e = graph.node(entry);
  const road = net.roads[e.road]!;
  const tx = e.tx;
  const tz = e.tz;
  // upstream distance from the entry (positive: before the box)
  const back = (x: number, z: number): number => -((x - e.x) * tx + (z - e.z) * tz);
  let need = 1.2;
  let railLine = false;
  for (const c of net.crossings) {
    if (c.road !== road.spec.id) continue;
    const p = road.at(c.s);
    const d = back(p.x, p.z);
    // a zebra (1.3 m wide) overlapping the stop line or the first waiting car: stop before it
    if (d > -0.65 && d < need + 0.65 + 2.6) need = Math.max(need, d + 0.65 + 0.35);
  }
  for (const r of rail) {
    const d = back(r[0]!, r[1]!);
    const lateral = Math.abs(-(r[0]! - e.x) * tz + (r[1]! - e.z) * tx);
    if (lateral < road.half + 1 && d > -2.5 && d < need + CROSSING_LAYOUT.stopU + 2.6) {
      need = Math.max(need, d + CROSSING_LAYOUT.stopU);
      railLine = true;
    }
  }
  // walk back along the lane to the stop line
  let node = entry;
  let walked = 0;
  while (walked < need && pred[node]! >= 0) {
    const p = pred[node]!;
    walked += Math.hypot(graph.node(p).x - graph.node(node).x, graph.node(p).z - graph.node(node).z);
    node = p;
  }
  const L = graph.node(node);
  // the lane runs TOWN_LANE to the right of the road's centre line (+normal of the travel direction)
  const nx = -L.tz;
  const nz = L.tx;
  const x = L.x - nx * TOWN_LANE;
  const z = L.z - nz * TOWN_LANE;
  const out = road.half + road.spec.walk + 0.35;
  let step = railLine ? 0.45 : 0;
  let poleX = x + nx * out - L.tx * step;
  let poleZ = z + nz * out - L.tz * step;
  for (; step < 3 && (net.paved(poleX, poleZ, 0.12) || net.onJunctionAsphalt(poleX, poleZ)); step += 0.25) {
    poleX = x + nx * out - L.tx * step;
    poleZ = z + nz * out - L.tz * step;
  }
  return {
    controller: -1, phase: -1, box: -1, road: road.index, dir: L.dir, lineNode: node,
    x, z, tx: L.tx, tz: L.tz, half: road.half, surfaceY: 0.03 + road.index * 0.002, railLine,
    poleX, poleZ, poleY: 0, head: true,
  };
}

/**
 * Settle the poles once the houses stand (firstSnow.ts): a pole never stands in a door zone or wherever `blocked`
 * says (bridges, off the island); it steps back along its road up to 1.5 m, or the approach goes without a head.
 * `ground` gives each pole's foot height.
 */
export function settleSignalPoles(plan: SignalPlan, blocked: (x: number, z: number) => boolean, ground: (x: number, z: number) => number): void {
  for (const a of plan.approaches) {
    let ok = !blocked(a.poleX, a.poleZ);
    for (let k = 1; k <= 6 && !ok; k += 1) {
      const x = a.poleX - a.tx * 0.25;
      const z = a.poleZ - a.tz * 0.25;
      a.poleX = x;
      a.poleZ = z;
      ok = !blocked(x, z);
    }
    a.head = ok;
    a.poleY = ground(a.poleX, a.poleZ);
  }
}

interface ControllerState {
  phase: number;
  /** 0 green, 1 amber, 2 all-red */
  stage: number;
  timer: number;
}

/**
 * The signal controllers: deterministic, driven by the simulation step and by each approach's demand (a vehicle
 * waiting or arriving there, from Traffic.signalDemand). Their starting points are staggered so the junctions do not
 * all switch together.
 */
export class TrafficSignals {
  readonly plan: SignalPlan;
  private readonly states: ControllerState[];
  private readonly aspect: Uint8Array;

  constructor(plan: SignalPlan) {
    this.plan = plan;
    this.states = plan.controllers.map((_, i) => ({ phase: 0, stage: 0, timer: (i * 3.7) % SIGNAL_TIMING.mainMin }));
    this.aspect = new Uint8Array(plan.approaches.length);
    this.refresh();
  }

  /** Advance every controller by dt seconds; `demand[a]` is nonzero while a vehicle waits or arrives at approach a. */
  update(dt: number, demand: Uint8Array): void {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    const T = SIGNAL_TIMING;
    this.plan.controllers.forEach((c, i) => {
      const s = this.states[i]!;
      s.timer += dt;
      const wants = (phase: number): boolean => c.phases[phase]!.some((a) => demand[a]! > 0);
      const committed = c.phases[s.phase]!.some((a) => demand[a]! >= 2);
      const committedPhase = c.phases.findIndex((phase) => phase.some((a) => demand[a]! >= 2));
      if (s.stage === 0 && committedPhase >= 0 && committedPhase !== s.phase) {
        // A vehicle already inside the preceding box must clear the junction even if the controller changed phase
        // between frames. Give its downstream approach the green immediately; ordinary approaches still use the
        // normal amber/all-red cycle below.
        s.phase = committedPhase;
        s.timer = 0;
        return;
      }
      if (s.stage === 0) {
        if (s.phase === 0) {
          // the main road rests on green until a side road has demand; then it changes after its minimum, at once
          // when nobody is coming on the main road, or at its maximum
          const side = c.phases.some((_, k) => k > 0 && wants(k));
          if (!committed && side && s.timer >= T.mainMin && (!wants(0) || s.timer >= T.mainMax)) this.go(s, 1);
        } else if (!committed && (s.timer >= T.sideMax || (s.timer >= T.sideMin && !wants(s.phase)))) this.go(s, 1);
      } else if (s.stage === 1) {
        if (s.timer >= T.amber) this.go(s, 2);
      } else if (s.timer >= T.allRed) {
        // the next side phase (after this one) that has demand, else back to the main road
        let next = 0;
        for (let k = s.phase + 1; k < c.phases.length; k += 1) {
          if (wants(k)) {
            next = k;
            break;
          }
        }
        s.phase = next;
        this.go(s, 0);
      }
    });
    this.refresh();
  }

  private go(s: ControllerState, stage: number): void {
    s.stage = stage;
    s.timer = 0;
  }

  private refresh(): void {
    this.aspect.fill(SignalAspect.RED);
    this.plan.controllers.forEach((c, i) => {
      const s = this.states[i]!;
      if (s.stage === 2) return;
      for (const a of c.phases[s.phase]!) this.aspect[a] = s.stage === 0 ? SignalAspect.GREEN : SignalAspect.AMBER;
    });
  }

  /** Current aspect of approach a. */
  aspectOf(a: number): SignalAspectValue {
    return (this.aspect[a] ?? SignalAspect.RED) as SignalAspectValue;
  }

  /** Every approach's aspect (index = approach). */
  get aspects(): Uint8Array {
    return this.aspect;
  }

  /** Controller i's phase, stage (0 green, 1 amber, 2 all-red) and seconds in it (probes). */
  controllerState(i: number): [number, number, number] {
    const s = this.states[i];
    return s ? [s.phase, s.stage, s.timer] : [0, 0, 0];
  }
}

/** Meshes of the lit lenses (red, amber, green), each a small glowing gem at the origin. */
export type SignalLensMeshes = readonly [number, number, number];

/**
 * The lit lenses: three per head, drawn only while their aspect shows (the unlit lenses are dark in the static mesh).
 * No point lights: the scene's light budget is full.
 */
export class SignalHeads {
  private readonly c: CoreComponents;
  /** per approach, its three lens entities (or none without a head) */
  private readonly lenses: (Entity[] | null)[];

  constructor(world: World, c: CoreComponents, plan: SignalPlan, meshes: SignalLensMeshes) {
    this.c = c;
    this.lenses = plan.approaches.map((a) => {
      if (!a.head) return null;
      return [0, 1, 2].map((k) => {
        const e = world.create();
        const x = a.poleX - a.tx * SIGNAL_HEAD.front;
        const z = a.poleZ - a.tz * SIGNAL_HEAD.front;
        addComponent(c.Transform, e, { x, y: a.poleY + SIGNAL_HEAD.lensY[k]!, z, rotY: 0, scale: 1 });
        addComponent(c.Renderable, e, { mesh: meshes[k]!, flags: 0, tint: 0xffffffff });
        return e;
      });
    });
  }

  /** Light the lens of each approach's current aspect. */
  update(signals: TrafficSignals): void {
    const R = this.c.Renderable;
    this.lenses.forEach((list, a) => {
      if (!list) return;
      const aspect = signals.aspectOf(a);
      // lens 0 red, 1 amber, 2 green
      const lit = aspect === SignalAspect.RED ? 0 : aspect === SignalAspect.AMBER ? 1 : 2;
      for (let k = 0; k < 3; k += 1) R.flags[entityIndex(list[k]!)] = k === lit ? 0b01 : 0;
    });
  }
}
