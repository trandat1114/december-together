import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../../engine/ecs';
import { CROSSING_DUE, CROSSING_LAYOUT, CROSSING_STOP } from '../rail/crossings';
import { bodiesTouch, type LaneGraph } from './laneGraph';
import { SignalAspect } from './signals';

export interface TrafficSpec {
  mesh: number;
  speed: number;
  seed: number;
  start?: number;
  destination?: number;
  /** body half length and half width (m); defaults fit car_a */
  halfLength?: number;
  halfWidth?: number;
}

/** Probe numbers (dev bridge, tests). */
export interface TrafficStats {
  /** longest time any vehicle has stood still (s) */
  maxStill: number;
  /** passes of a cyclist that started */
  overtakes: number;
  /** times the last-resort breaker let a vehicle through a stopped vehicle */
  breakers: number;
  /** vehicles holding a junction box right now */
  inBoxes: number;
  /** vehicles waiting for a train right now (at a level-crossing stop line, or queued behind one that is) */
  trainWaiting: number;
  /** longest continuous wait for a train (s); not counted in maxStill */
  maxTrainWait: number;
  /** times a vehicle stopped at a level-crossing stop line for a train */
  railStops: number;
  /** vehicles waiting at a red (or amber) light right now, or queued behind one that is */
  signalWaiting: number;
  /** longest continuous wait at a traffic light (s); not counted in maxStill */
  maxSignalWait: number;
  /** times a vehicle stopped at a signal's stop line */
  redStops: number;
}

/** One vehicle in `Traffic.diagnose()`. */
export interface TrafficDiagnosis {
  i: number;
  x: number;
  z: number;
  v: number;
  still: number;
  box: number;
  block: string;
  deny: string;
  wait: number;
  passing: number;
  /** seconds this vehicle has been waiting for a train (0 when it is not) */
  train: number;
  /** seconds this vehicle has been waiting at a traffic light (0 when it is not) */
  signal: number;
}

/** A level crossing as road traffic sees it: centre of the tracks on the road and the road's tangent. */
export interface RailGate {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

/** A signalised approach as road traffic sees it (traffic/signals.ts SignalApproach). */
export interface SignalLane {
  box: number;
  road: number;
  dir: number;
  /** lane node at the stop line */
  lineNode: number;
}

/** What held a vehicle back on its last step (`diagnose().block`). */
export const BLOCK = { NONE: 0, CAR: 1, BIKE: 2, PERSON: 3, TRAIN: 4, BOX: 5, RAIL: 6, KEEP_CLEAR: 7, SIGNAL: 8 } as const;
/** Why a junction box was refused (`diagnose().deny`): a train is due, or the approach's light is not green. */
const DENY_RAIL = 5;
const DENY_SIGNAL = 6;

interface CarState {
  readonly spec: TrafficSpec;
  readonly entity: Entity;
  readonly index: number;
  readonly hl: number;
  readonly hw: number;
  readonly v0: number;
  route: number[];
  /** cumulative path length at each route node */
  cum: number[];
  cursor: number;
  /** distance travelled along the route from route[0] */
  s: number;
  v: number;
  x: number;
  z: number;
  heading: number;
  laneShift: number;
  laneTarget: number;
  /** cyclist being passed (index) or -1 */
  passing: number;
  /** time spent following a slower cyclist closely, and time into the current pass */
  follow: number;
  passTime: number;
  /** junction box held, and the route distance where the car has left it */
  box: number;
  boxOut: number;
  /** waiting for a junction box (priority) */
  boxWait: number;
  still: number;
  blockedByPeople: number;
  ghost: number;
  plans: number;
  /** what held the car back on its last step (BLOCK kind, id) and why its box request was refused (diagnostics) */
  blockKind: number;
  blockId: number;
  denyKind: number;
  denyId: number;
  /** free distance ahead to the nearest vehicle, cyclist or person on the last step (the stop line excluded) */
  freeAhead: number;
  /** the level crossing on the route ahead (or under the car), -1 none, and its route distance */
  rail: number;
  railS: number;
  /** the crossing the car decided to stop for, and the one it is committed to drive over (it will not stop) */
  railStop: number;
  railGo: number;
  /** waiting for a train (stopped at a crossing, by a train, or queued behind such a vehicle) and for how long */
  trainWait: boolean;
  trainStill: number;
  /** route distance of the next signal's stop line, the approach it decided to stop at and the one it goes through */
  sigS: number;
  sigStop: number;
  sigGo: number;
  /** waiting at a traffic light (at the line, refused the box on red, or queued behind such a vehicle), how long */
  signalWait: boolean;
  signalStill: number;
}

interface Movement {
  box: number;
  sIn: number;
  sOut: number;
  /** the signalised approach the car enters the box from, or -1 */
  signal: number;
  /** route nodes inside the box */
  nodes: number[];
  /** route distance at each of those nodes */
  cum: number[];
}

// IDM (intelligent driver model) in miniature-world units
const ACCEL = 1.1;
const BRAKE = 2.2;
const HEADWAY = 0.85;
const MIN_GAP = 0.4;
const LOOK = 11;
const CAR_HALF_LENGTH = 0.97;
const CAR_HALF_WIDTH = 0.515;
const BIKE_HALF_LENGTH = 0.58;
const BIKE_HALF_WIDTH = 0.24;
const PASS_SHIFT = -0.92;
const YAW_RATE = 2.6;
/** a vehicle standing this long though nothing it waits for moves is let through (a true deadlock, never queues) */
const BREAKER_SECONDS = 60;
/**
 * Level crossings: a waiting vehicle may never bring its front nearer the crossing centre than RAIL_LINE − RAIL_CREEP
 * (the IDM keeps MIN_GAP, so it settles a little before the painted stop line); its rear is clear of the tracks and the
 * trains beyond RAIL_CLEAR.
 */
const RAIL_LINE = CROSSING_LAYOUT.waitU;
const RAIL_CREEP = 0.3;
const RAIL_CLEAR = CROSSING_LAYOUT.clearU;
/** A vehicle's front settles a little before a signal's stop line (IDM keeps MIN_GAP) and never passes it. */
const SIGNAL_CREEP = 0.3;
/** how far along its route ahead a vehicle looks for a level crossing (through a junction box to one beyond it) */
const RAIL_REACH = LOOK + 20;

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function approach(value: number, target: number, amount: number): number {
  return value < target ? Math.min(target, value + amount) : Math.max(target, value - amount);
}

function wrapAngle(a: number): number {
  return a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
}

/**
 * Graph traffic v3 (owner: "cars stuck behind slow cyclists, turns not smooth"):
 * - each car follows its A* route over the lane graph, whose junction turns are Bezier curves;
 * - speed comes from the intelligent driver model against the nearest obstacle on the path ahead (car, cyclist,
 *   person, train or a junction stop line), so queues are smooth and bodies never overlap;
 * - crossing movements reserve a junction box: a car enters only when its movement does not cross a holder's,
 *   no longer-waiting car's, and there is room to leave the box (never block the box); a long wait wins priority;
 * - a car behind a slower cyclist passes when the oncoming lane is clear and no junction is near, then merges back;
 * - heading follows the path a little ahead with a turn-rate limit.
 * Deterministic; no allocation per step beyond route planning.
 */
export class Traffic {
  readonly entities: readonly Entity[];
  private readonly world: World;
  private readonly c: CoreComponents;
  private readonly ground: (x: number, z: number) => number;
  private readonly graph: LaneGraph;
  private readonly cars: CarState[] = [];
  private readonly boxHolders: { car: number; nodes: number[]; cum: number[] }[][];
  private readonly conflictCache = new Map<string, boolean>();
  private bikeXZ = new Float32Array(0);
  private bikePrev = new Float32Array(0);
  private bikeV = new Float32Array(0);
  private bikeCount = 0;
  private barrierXZ = new Float32Array(0);
  private barrierCount = 0;
  private gates: readonly RailGate[] = [];
  private gateFlags = new Uint8Array(0);
  /** signalised approaches: (box, road, direction) key → approach; its stop line node; current aspects */
  private readonly signalOf = new Map<number, number>();
  private signalLines: readonly SignalLane[] = [];
  /** stop line node → approach */
  private readonly lineOf = new Map<number, number>();
  private aspects = new Uint8Array(0);
  private readonly path = new Float32Array(4 * 96);
  private pathCount = 0;
  private readonly moves: (Movement | null)[] = [];
  /** the vehicle with the longest standstill so far (diagnostics) */
  worst = -1;
  private readonly stat: TrafficStats = { maxStill: 0, overtakes: 0, breakers: 0, inBoxes: 0, trainWaiting: 0, maxTrainWait: 0, railStops: 0, signalWaiting: 0, maxSignalWait: 0, redStops: 0 };

  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, graph: LaneGraph, specs: TrafficSpec[]) {
    this.world = world;
    this.c = c;
    this.ground = ground;
    this.graph = graph;
    this.boxHolders = graph.boxes.map(() => []);
    const taken: [number, number][] = [];
    specs.forEach((spec, index) => {
      // start on a road lane, out of any junction box, clear of the cars placed so far
      let start = spec.start ?? graph.destination(spec.seed);
      for (let k = 0; k < 64; k += 1) {
        const n = graph.node(start);
        const clear = graph.boxOf(start) < 0 && taken.every(([x, z]) => Math.hypot(x - n.x, z - n.z) > 4.5);
        if (clear) break;
        start = graph.destination(spec.seed + 977 * (k + 1));
      }
      const n = graph.node(start);
      taken.push([n.x, n.z]);
      this.cars.push(this.createCar(spec, index, start));
    });
    this.entities = this.cars.map((car) => car.entity);
    this.moves = this.cars.map(() => null);
    for (const car of this.cars) this.writeTransform(car, 0, true);
  }

  /** Cyclists on the carriageway (positions, world xz), updated before `update`. */
  setBicycles(xz: Float32Array, count: number): void {
    if (this.bikeXZ.length < count * 2) {
      this.bikeXZ = new Float32Array(count * 2);
      this.bikePrev = new Float32Array(count * 2);
      this.bikeV = new Float32Array(count * 2);
      this.bikePrev.set(xz.subarray(0, count * 2));
    }
    this.bikeXZ.set(xz.subarray(0, count * 2));
    this.bikeCount = count;
  }

  /** Hard obstacles that never step aside (trains at level crossings; the last safety net behind the barriers). */
  setBarriers(xz: Float32Array, count: number): void {
    if (this.barrierXZ.length < count * 2) this.barrierXZ = new Float32Array(count * 2);
    this.barrierXZ.set(xz.subarray(0, count * 2));
    this.barrierCount = count;
  }

  /** The level crossings on the network (once; their states come every frame through `setCrossingFlags`). */
  setCrossings(gates: readonly RailGate[]): void {
    this.gates = gates;
    this.gateFlags = new Uint8Array(gates.length);
  }

  /** Each crossing's CROSSING_STOP / CROSSING_DUE bits (rail/crossings.ts), updated before `update`. */
  setCrossingFlags(flags: Uint8Array): void {
    this.gateFlags.set(flags.subarray(0, this.gateFlags.length));
  }

  /** The signalised approaches (once; index = approach). Their aspects come every frame through `setSignalAspects`. */
  setSignals(lanes: readonly SignalLane[]): void {
    this.signalLines = lanes;
    this.signalOf.clear();
    this.lineOf.clear();
    lanes.forEach((lane, a) => {
      this.signalOf.set(this.signalKey(lane.box, lane.road, lane.dir), a);
      this.lineOf.set(lane.lineNode, a);
    });
    this.aspects = new Uint8Array(lanes.length).fill(SignalAspect.GREEN);
  }

  /** Each approach's SignalAspect (traffic/signals.ts), updated before `update`. */
  setSignalAspects(aspects: Uint8Array): void {
    this.aspects.set(aspects.subarray(0, this.aspects.length));
  }

  /**
   * Demand for the signal controllers: `out[a]` = 1 while a vehicle heading into approach a's box from that approach is
   * within 14 m of its stop line (waiting or arriving), as of the last step.
   */
  signalDemand(out: Uint8Array): void {
    out.fill(0);
    for (const car of this.cars) {
      const m = this.moves[car.index];
      if (!m || m.signal < 0 || car.box === m.box || m.signal >= out.length) continue;
      if (car.sigS - car.s - car.hl < (car.box >= 0 ? 30 : 14)) {
        // Once a vehicle has entered the preceding box on green, keep that downstream approach green until the
        // vehicle clears the box. This prevents a phase change from trapping its rear in the junction.
        out[m.signal] = Math.max(out[m.signal]!, car.box >= 0 ? 2 : 1);
      }
    }
  }

  private signalKey(box: number, road: number, dir: number): number {
    return (box * 4096 + road) * 2 + (dir > 0 ? 1 : 0);
  }

  /** The signalised approach a car on lane node `from` enters box `box` by, or -1. */
  private signalFor(box: number, from: number): number {
    if (this.signalOf.size === 0) return -1;
    const n = this.graph.node(from);
    if (n.road < 0) return -1;
    return this.signalOf.get(this.signalKey(box, n.road, n.dir)) ?? -1;
  }

  update(dt: number, time: number, pedestrians: Float32Array, pedestrianCount: number): void {
    void time;
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    const steps = Math.max(1, Math.min(8, Math.round(dt * 60)));
    const step = dt / steps;
    // cyclist velocities from their last positions
    for (let i = 0; i < this.bikeCount * 2; i += 1) {
      this.bikeV[i] = (this.bikeXZ[i]! - this.bikePrev[i]!) / dt;
      this.bikePrev[i] = this.bikeXZ[i]!;
    }
    for (let s = 0; s < steps; s += 1) {
      for (const car of this.cars) this.extendRoute(car);
      for (const car of this.cars) this.findRail(car);
      this.reserveBoxes(step);
      for (const car of this.cars) this.updateCar(car, step, pedestrians, pedestrianCount);
      for (const car of this.cars) this.writeTransform(car, step, false);
    }
  }

  positions(out: Float32Array, headings: Float32Array): number {
    const count = Math.min(this.cars.length, Math.floor(out.length / 2), headings.length);
    for (let i = 0; i < count; i += 1) {
      const index = entityIndex(this.cars[i]!.entity);
      out[i * 2] = finite(this.c.Transform.x[index]!, 0);
      out[i * 2 + 1] = finite(this.c.Transform.z[index]!, 0);
      headings[i] = finite(this.c.Transform.rotY[index]!, 0);
    }
    return count;
  }

  /** Number of cars passing a cyclist right now. */
  get overtaking(): number {
    return this.cars.reduce((count, car) => count + (car.passing >= 0 ? 1 : 0), 0);
  }

  /** Longest continuous standstill observed since construction (s). */
  get maxWaitingSeconds(): number {
    return this.stat.maxStill;
  }

  get stats(): TrafficStats {
    this.stat.inBoxes = this.cars.reduce((n, car) => n + (car.box >= 0 ? 1 : 0), 0);
    this.stat.trainWaiting = this.cars.reduce((n, car) => n + (car.trainWait ? 1 : 0), 0);
    this.stat.signalWaiting = this.cars.reduce((n, car) => n + (car.signalWait ? 1 : 0), 0);
    return { ...this.stat };
  }

  /**
   * Diagnostics for probes: every vehicle's place, speed, standstill time, held box, what holds it back and whether it
   * is waiting for a train (`train`: seconds so far, 0 when it is not).
   */
  diagnose(): TrafficDiagnosis[] {
    const blockNames = ['', 'car', 'bike', 'person', 'train', 'box', 'rail', 'keep-clear', 'signal'];
    const denyNames = ['', 'holding', 'crosses', 'after', 'exit', 'rail', 'signal'];
    return this.cars.map((car) => ({
      i: car.index,
      x: Math.round(car.x * 10) / 10,
      z: Math.round(car.z * 10) / 10,
      v: Math.round(car.v * 100) / 100,
      still: Math.round(car.still),
      box: car.box,
      block: car.blockKind ? `${blockNames[car.blockKind]}${car.blockKind === 3 || car.blockKind === 4 ? '' : car.blockId}` : '',
      deny: car.denyKind ? `${denyNames[car.denyKind]}${car.denyId >= 0 ? ` ${car.denyId}` : ''}` : '',
      wait: Math.round(car.boxWait),
      passing: car.passing,
      train: car.trainWait ? Math.round(car.trainStill * 10) / 10 : 0,
      signal: car.signalWait ? Math.round(car.signalStill * 10) / 10 : 0,
    }));
  }

  // ------------------------------------------------------------------------------------------- routes

  private createCar(spec: TrafficSpec, index: number, start: number): CarState {
    const entity = this.world.create();
    addComponent(this.c.Transform, entity, { x: 0, y: 0, z: 0, rotY: 0, scale: 1 });
    addComponent(this.c.Renderable, entity, { mesh: spec.mesh, flags: 0b11, tint: 0xffffffff });
    const n = this.graph.node(start);
    const car: CarState = {
      spec, entity, index, hl: spec.halfLength ?? CAR_HALF_LENGTH, hw: spec.halfWidth ?? CAR_HALF_WIDTH, v0: Math.max(0.2, finite(spec.speed, 1.4)),
      route: [start], cum: [0], cursor: 0, s: 0, v: 0, x: n.x, z: n.z, heading: Math.atan2(n.tx, n.tz), laneShift: 0, laneTarget: 0,
      passing: -1, follow: 0, passTime: 0, box: -1, boxOut: 0, boxWait: 0, still: 0, blockedByPeople: 0, ghost: 0, plans: 0, blockKind: 0, blockId: -1, denyKind: 0, denyId: -1, freeAhead: Infinity,
      rail: -1, railS: 0, railStop: -1, railGo: -1, trainWait: false, trainStill: 0,
      sigS: 0, sigStop: -1, sigGo: -1, signalWait: false, signalStill: 0,
    };
    this.append(car, spec.destination);
    return car;
  }

  /** Append a route from the last node to a new goal (the car keeps driving without a seam). */
  private append(car: CarState, goal?: number): void {
    const last = car.route[car.route.length - 1]!;
    for (let k = 0; k < 6; k += 1) {
      const long = car.hl > 1.4;
      const pick = car.spec.seed * 31 + car.plans * 7919 + k * 104729;
      const target = k === 0 && goal !== undefined ? goal : long ? this.graph.destinationAvoiding(pick) : this.graph.destination(pick);
      car.plans += 1;
      if (target === last) continue;
      const leg = this.graph.route(last, target, long);
      if (leg.length < 2) continue;
      for (let i = 1; i < leg.length; i += 1) {
        const a = this.graph.node(car.route[car.route.length - 1]!);
        const b = this.graph.node(leg[i]!);
        car.cum.push(car.cum[car.cum.length - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
        car.route.push(leg[i]!);
      }
      return;
    }
    // nowhere to go (should not happen on a strongly connected graph): turn round on the spot next step
    const out = this.graph.outgoing(last)[0];
    if (out) {
      car.route.push(out.to);
      car.cum.push(car.cum[car.cum.length - 1]! + out.length);
    }
  }

  /** Keep at least LOOK + 12 m of route ahead (and enough to see a level crossing), and drop the part driven. */
  private extendRoute(car: CarState): void {
    while (car.cum[car.cum.length - 1]! - car.s < Math.max(LOOK + 12, RAIL_REACH + 4)) {
      const before = car.route.length;
      this.append(car);
      if (car.route.length === before) break;
    }
    if (car.cursor > 160) {
      const drop = car.cursor - 2;
      const base = car.cum[drop]!;
      car.route.splice(0, drop);
      car.cum.splice(0, drop);
      for (let i = 0; i < car.cum.length; i += 1) car.cum[i] = car.cum[i]! - base;
      car.s -= base;
      car.boxOut -= base;
      car.railS -= base;
      car.sigS -= base;
      for (const list of this.boxHolders) {
        for (const e of list) if (e.car === car.index) for (let i = 0; i < e.cum.length; i += 1) e.cum[i] = e.cum[i]! - base;
      }
      car.cursor -= drop;
      const m = this.moves[car.index] ?? null;
      if (m) {
        m.sIn -= base;
        m.sOut -= base;
        for (let i = 0; i < m.cum.length; i += 1) m.cum[i] = m.cum[i]! - base;
      }
    }
  }

  /** Point and unit tangent on the route at distance s. */
  private pointAt(car: CarState, s: number, out: Float32Array, o: number, hint = -1): number {
    let k = hint >= 0 ? hint : car.cursor;
    while (k > 0 && car.cum[k]! > s) k -= 1;
    while (k < car.route.length - 2 && car.cum[k + 1]! < s) k += 1;
    const a = this.graph.node(car.route[k]!);
    const b = this.graph.node(car.route[Math.min(car.route.length - 1, k + 1)]!);
    const len = car.cum[Math.min(car.cum.length - 1, k + 1)]! - car.cum[k]!;
    const t = len > 1e-6 ? Math.max(0, Math.min(1, (s - car.cum[k]!) / len)) : 0;
    out[o] = a.x + (b.x - a.x) * t;
    out[o + 1] = a.z + (b.z - a.z) * t;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz);
    out[o + 2] = l > 1e-6 ? dx / l : a.tx;
    out[o + 3] = l > 1e-6 ? dz / l : a.tz;
    return k;
  }

  /** The path ahead as a polyline (x, z, s from the car, unused) from the car's position to LOOK metres on. */
  private buildPath(car: CarState): void {
    const P = this.path;
    // the lane centre line from the car's place on it (its body may be shifted out to pass a cyclist)
    this.pointAt(car, car.s, P, 0);
    P[2] = 0;
    let n = 1;
    for (let k = car.cursor + 1; k < car.route.length && n < 96; k += 1) {
      const d = car.cum[k]! - car.s;
      if (d <= 1e-4) continue;
      const node = this.graph.node(car.route[k]!);
      P[n * 4] = node.x;
      P[n * 4 + 1] = node.z;
      P[n * 4 + 2] = d;
      n += 1;
      if (d > LOOK) break;
    }
    this.pathCount = n;
  }

  /**
   * Project a point onto the path ahead: distance along it (from the car centre), signed lateral offset (+ towards
   * the kerb, - towards the centre line and the oncoming lane) and the segment direction. False when beside none.
   */
  private project(px: number, pz: number, out: Float32Array): boolean {
    const P = this.path;
    let best = Infinity;
    for (let k = 0; k < this.pathCount - 1; k += 1) {
      const ax = P[k * 4]!;
      const az = P[k * 4 + 1]!;
      const dx = P[(k + 1) * 4]! - ax;
      const dz = P[(k + 1) * 4 + 1]! - az;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-8) continue;
      const t = ((px - ax) * dx + (pz - az) * dz) / l2;
      if (t < (k === 0 ? 0 : -0.05) || t > 1.05) continue;
      const l = Math.sqrt(l2);
      const lat = ((px - ax) * -dz + (pz - az) * dx) / l;
      if (Math.abs(lat) >= best) continue;
      best = Math.abs(lat);
      out[0] = P[k * 4 + 2]! + t * (P[(k + 1) * 4 + 2]! - P[k * 4 + 2]!);
      out[1] = lat;
      out[2] = dx / l;
      out[3] = dz / l;
    }
    return best < Infinity;
  }

  // ------------------------------------------------------------------------------------------- junction boxes

  /** The next junction box on the route ahead of the car (entry/exit distances and the nodes inside). */
  private nextMovement(car: CarState): Movement | null {
    let box = -1;
    let sIn = 0;
    let signal = -1;
    const nodes: number[] = [];
    const cum: number[] = [];
    for (let k = car.cursor; k < car.route.length; k += 1) {
      const d = car.cum[k]! - car.s;
      if (d > LOOK + 6 && box < 0) break;
      const id = car.route[k]!;
      const b = this.graph.boxOf(id);
      if (box < 0) {
        if (b < 0 || b === car.box) continue;
        box = b;
        sIn = car.cum[Math.max(0, k - 1)]!;
        signal = this.signalFor(b, car.route[Math.max(0, k - 1)]!);
      } else if (b !== box) {
        return { box, sIn, sOut: car.cum[k]!, signal, nodes, cum };
      }
      nodes.push(id);
      cum.push(car.cum[k]!);
    }
    return box >= 0 ? { box, sIn, sOut: car.cum[car.cum.length - 1]!, signal, nodes, cum } : null;
  }

  /**
   * Two movements through a box conflict when the vehicles' bodies, swept along their paths inside the box, would
   * touch where they travel in different directions (crossing, merging or splitting). Where both run along the same
   * lane the same way, car following keeps them apart, so that is no conflict. Cached per movement and body size.
   */
  private conflict(a: readonly number[], ca: CarState, b: readonly number[], cb: CarState): boolean {
    if (a.length === 0 || b.length === 0) return false;
    if (a[0] === b[0] && a[a.length - 1] === b[b.length - 1]) return false;
    const ka = `${a[0]}:${a[a.length - 1]}:${ca.hl}`;
    const kb = `${b[0]}:${b[b.length - 1]}:${cb.hl}`;
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    const cached = this.conflictCache.get(key);
    if (cached !== undefined) return cached;
    const reach = ca.hl + cb.hl + 0.4;
    let hit = false;
    for (let i = 0; i < a.length && !hit; i += 1) {
      const p = this.graph.node(a[i]!);
      for (let j = 0; j < b.length; j += 1) {
        const q = this.graph.node(b[j]!);
        if (Math.abs(p.x - q.x) > reach || Math.abs(p.z - q.z) > reach) continue;
        // the same lane, the same way: following, not a conflict
        const lateral = Math.abs((q.x - p.x) * -p.tz + (q.z - p.z) * p.tx);
        if (p.tx * q.tx + p.tz * q.tz > 0.97 && lateral < 0.35) continue;
        // a generous margin: real headings lag the path a little in a turn
        if (bodiesTouch(p.x, p.z, p.tx, p.tz, ca.hl, ca.hw, q.x, q.z, q.tx, q.tz, cb.hl, cb.hw, 0.3)) {
          hit = true;
          break;
        }
      }
    }
    this.conflictCache.set(key, hit);
    return hit;
  }

  /** Allow a long-waiting approach to follow a moving holder that is already queued for the next box. */
  private queuedMergeClear(car: CarState, a: Movement, lead: CarState, b: { nodes: number[]; cum: number[] }): boolean {
    // Signal stop lines add a second owner; keep their stricter reservation ordering intact. Crossings use the same
    // movement reservation and still retain their independent rail stop/clear checks below.
    if (this.signalLines.length > 0) return false;
    const next = this.moves[lead.index];
    if (car.boxWait < 4 || lead.v < 0.8 || !next || next.box === a.box) return false;
    let ia = a.nodes.length - 1;
    let ib = b.nodes.length - 1;
    let shared = 0;
    while (ia >= 0 && ib >= 0 && a.nodes[ia] === b.nodes[ib]) {
      shared += 1;
      ia -= 1;
      ib -= 1;
    }
    if (shared < 3) return false;
    if (ia < 0 || ib < 0) return false;
    // The reservation exception is only safe once the lead vehicle is physically ahead on the shared lane. Without
    // this spacing check two approaches could be admitted into the same merge tail before the normal car-following
    // pass sees the common nodes, which creates an overlap inside the box.
    const leadOnRoute = this.projectRoute(car, car.s - lead.hl - 0.5, car.s + 24, lead.x, lead.z);
    if (!leadOnRoute || leadOnRoute[1] > car.hw + lead.hw + 0.25 || leadOnRoute[0] - car.s < car.hl + lead.hl + MIN_GAP + 0.3) return false;
    // Both routes already share the final lane nodes in the same direction. The physical spacing check above makes
    // the merge safe even when the approach geometry bends into that lane, which is common at the town's wide boxes.
    return true;
  }

  /** Let a long-waiting approach reserve a crossing before a moving holder that reaches that conflict later. */
  private movingConflictClear(car: CarState, a: Movement, lead: CarState, b: { nodes: number[]; cum: number[] }): boolean {
    // Signalised approaches keep their stricter phase/reservation ordering; this relief is for unsignalised town
    // boxes and level-crossing queues, where holding a whole moving path can starve the approach that will arrive first.
    if (this.signalLines.length > 0 || this.gates.length === 0 || car.boxWait < 8 || lead.v < 0.8) return false;
    let best: { carTime: number; leadTime: number } | null = null;
    const reach = car.hl + lead.hl + 0.4;
    for (let i = 0; i < a.nodes.length; i += 1) {
      const p = this.graph.node(a.nodes[i]!);
      const carDistance = a.cum[i]! - car.s;
      if (carDistance < -car.hl || carDistance > 16) continue;
      for (let j = 0; j < b.nodes.length; j += 1) {
        const q = this.graph.node(b.nodes[j]!);
        const leadDistance = b.cum[j]! - lead.s;
        if (leadDistance < -lead.hl || leadDistance > 16) continue;
        if (Math.abs(p.x - q.x) > reach || Math.abs(p.z - q.z) > reach) continue;
        const lateral = Math.abs((q.x - p.x) * -p.tz + (q.z - p.z) * p.tx);
        if (p.tx * q.tx + p.tz * q.tz > 0.97 && lateral < 0.35) continue;
        if (!bodiesTouch(p.x, p.z, p.tx, p.tz, car.hl, car.hw, q.x, q.z, q.tx, q.tz, lead.hl, lead.hw, 0.3)) continue;
        const carTime = Math.max(0, carDistance) / Math.max(car.v0, 0.8);
        const leadTime = Math.max(0, leadDistance) / Math.max(lead.v, 0.8);
        if (!best || carTime < best.carTime) best = { carTime, leadTime };
      }
    }
    // A full second of arrival separation lets the later vehicle yield through normal car-following before the
    // paths meet; without that margin the reservation remains exclusive.
    return best !== null && best.carTime + 1 < best.leadTime;
  }

  /** The part of a holder's claim still ahead of its rear bumper (what it has driven past is free again). */
  private remaining(h: { car: number; nodes: number[]; cum: number[] }): number[] {
    const holder = this.cars[h.car]!;
    const rear = holder.s - holder.hl - 0.3;
    let k = 0;
    while (k < h.nodes.length && h.cum[k]! < rear) k += 1;
    return k === 0 ? h.nodes : h.nodes.slice(k);
  }

  /**
   * Release boxes the cars have left, then grant requests in priority order (longest wait first): a car may enter
   * only if its movement crosses neither what a holder still has ahead of its rear bumper (a holder's claim shrinks
   * as it drives through) nor the movement of a car that has waited longer, and there is room to leave the box.
   */
  private reserveBoxes(dt: number): void {
    for (const car of this.cars) {
      if (car.box >= 0 && car.s > car.boxOut) {
        const list = this.boxHolders[car.box]!;
        const at = list.findIndex((e) => e.car === car.index);
        if (at >= 0) list.splice(at, 1);
        car.box = -1;
      }
      const m = this.nextMovement(car);
      this.moves[car.index] = m;
      // where the next traffic light's stop line is on the route (a car already past it is committed and goes)
      if (m && m.signal >= 0 && car.box !== m.box) car.sigS = this.lineS(car, m);
      // a car that finds itself inside a box it does not hold (spawn) takes it
      if (m && car.box < 0 && m.sIn - car.s <= 0.05 && this.graph.boxOf(car.route[car.cursor]!) === m.box) this.grant(car, m);
    }
    const order = this.cars.filter((car) => {
      const m = this.moves[car.index];
      if (!m || car.box === m.box) return false;
      const toLine = this.boxStop(car, m) - car.s;
      return toLine < 5.5 && car.freeAhead >= toLine - 0.15;
    });
    order.sort((a, b) => {
      const wait = b.boxWait - a.boxWait;
      if (Math.abs(wait) > 2) return wait || a.index - b.index;
      const ma = this.moves[a.index]!;
      const mb = this.moves[b.index]!;
      const da = this.boxStop(a, ma) - a.s;
      const db = this.boxStop(b, mb) - b.s;
      // When two requests have nearly the same age, let the nearer stop line claim the turn. This avoids making a
      // car that is already at the mouth of a merge wait behind a slightly older request approaching from a crossing
      // leg, while the age ordering still prevents starvation for materially older queues.
      return da - db || wait || a.index - b.index;
    });
    // A merged box can have two approaches whose paths overlap at the exit. If the older request is inspected first,
    // it may see the nearer request sitting on its exit and refuse the box; the nearer request then refuses because
    // the older request has priority. Give the exit occupant a turn first when it is itself an eligible request for
    // this box. This preserves the physical clearance check and only changes the order needed to break that cycle.
    for (let pass = 0; pass < order.length; pass += 1) {
      let moved = false;
      for (let i = 0; i < order.length; i += 1) {
        const car = order[i]!;
        const m = this.moves[car.index]!;
        const blocker = this.exitBlocker(car, m.sOut);
        if (!blocker || blocker === car) continue;
        const j = order.findIndex((candidate) => candidate.index === blocker.index && this.moves[candidate.index]?.box === m.box);
        if (j <= i) continue;
        order.splice(j, 1);
        order.splice(i, 0, blocker);
        moved = true;
        break;
      }
      if (!moved) break;
    }
    const denied: { m: Movement; car: CarState }[] = [];
    for (const car of order) {
      const m = this.moves[car.index]!;
      // a red light (or amber, for a car that is stopping) denies the box; a car committed to its light goes on.
      // Like a train wait below, it does not stand in other cars' way meanwhile (not `denied`).
      if (m.signal >= 0 && this.aspects[m.signal] !== SignalAspect.GREEN && car.sigGo !== m.signal) {
        car.denyKind = DENY_SIGNAL;
        car.denyId = m.signal;
        car.boxWait += dt;
        continue;
      }
      // a box tied to a level crossing is not entered while a train is due: the car would wait for the train inside
      // the box (or hold it from before the crossing). It does not stand in other cars' way meanwhile (not `denied`).
      const tied = this.railTied(car, m);
      if (tied && (this.gateFlags[car.rail]! & (CROSSING_STOP | CROSSING_DUE)) !== 0) {
        car.denyKind = DENY_RAIL;
        car.denyId = car.rail;
        car.boxWait += dt;
        continue;
      }
      const holding = car.box >= 0;
      const against = holding ? [] : this.boxHolders[m.box]!.filter((h) => {
        if (h.car === car.index) return false;
        const lead = this.cars[h.car]!;
        return !this.queuedMergeClear(car, m, lead, h) && !this.movingConflictClear(car, m, lead, h) && this.conflict(m.nodes, car, this.remaining(h), lead);
      });
      const waiting = holding || against.length ? [] : denied.filter((d) => d.m.box === m.box && this.conflict(m.nodes, car, d.m.nodes, d.car));
      const exitBlocked = !holding && !against.length && !waiting.length && !this.exitClear(car, m);
      if (holding || against.length || waiting.length || exitBlocked) {
        car.denyKind = holding ? 1 : against.length ? 2 : waiting.length ? 3 : 4;
        car.denyId = against.length ? against[0]!.car : waiting.length ? waiting[0]!.car.index : -1;
        car.boxWait += dt;
        denied.push({ m, car });
      } else {
        this.grant(car, m);
        // granted with no train due: it drives through the box and over the crossing without stopping in between
        if (tied && car.railS > m.sIn) car.railGo = car.rail;
      }
    }
  }

  /** Route distance of approach m.signal's stop line on the car's route (−Infinity once the car is past it). */
  private lineS(car: CarState, m: Movement): number {
    const node = this.signalLines[m.signal]?.lineNode ?? -1;
    for (let k = Math.max(0, car.cursor - 1); k < car.route.length && car.cum[k]! <= m.sIn + 0.01; k += 1) {
      if (car.route[k] === node) return car.cum[k]!;
    }
    return -Infinity;
  }

  /** Route distance where the car's centre may come at most before a level crossing (the painted line). */
  private railStopS(car: CarState): number {
    return car.railS - RAIL_LINE + RAIL_CREEP - car.hl;
  }

  /**
   * Route distance where the car's centre waits for box m. A level crossing just before the box leaves no room to wait
   * between them clear of the tracks, so then the car waits before the crossing instead.
   */
  private boxStop(car: CarState, m: Movement): number {
    const s = m.sIn - car.hl - this.setback(car, m);
    if (car.rail < 0 || car.railGo === car.rail || car.railS >= m.sIn) return s;
    return s < car.railS + RAIL_CLEAR + car.hl ? Math.min(s, this.railStopS(car)) : s;
  }

  /**
   * Box m and the level crossing on the car's route are tied: the crossing lies just before the box (its stop line
   * moved back before the crossing), or just after it (a car waiting at the crossing would still stand in the box).
   */
  private railTied(car: CarState, m: Movement): boolean {
    if (car.rail < 0 || car.railGo === car.rail) return false;
    if (car.railS < m.sIn) return m.sIn - car.hl - this.setback(car, m) < car.railS + RAIL_CLEAR + car.hl;
    return this.railStopS(car) - car.hl < m.sOut + 0.3;
  }

  private readonly railPose = new Float32Array(4);

  /** The level crossing on the car's route just ahead of it or under it (index and route distance; -1 none). */
  private findRail(car: CarState): void {
    let best = -1;
    let bestS = 0;
    const behind = RAIL_CLEAR + 2 * car.hl + 0.5;
    for (let i = 0; i < this.gates.length; i += 1) {
      const g = this.gates[i]!;
      if ((g.x - car.x) ** 2 + (g.z - car.z) ** 2 > (RAIL_REACH + 2) ** 2) continue;
      const p = this.projectRoute(car, car.s - behind, car.s + RAIL_REACH, g.x, g.z);
      // on the route (the lane runs 0.85 m beside the road's centre line) and not yet behind the car's rear
      if (!p || p[1] > 1.4 || car.s - car.hl > p[0] + RAIL_CLEAR) continue;
      // the route runs along the road there, over the tracks (not past the crossing on another road)
      this.pointAt(car, p[0], this.railPose, 0);
      if (Math.abs(this.railPose[2]! * g.rx + this.railPose[3]! * g.rz) < 0.6) continue;
      if (best >= 0 && p[0] >= bestS) continue;
      best = i;
      bestS = p[0];
    }
    if (best !== car.rail) {
      car.railStop = -1;
      car.railGo = -1;
    }
    car.rail = best;
    car.railS = bestS;
  }

  private grant(car: CarState, m: Movement): void {
    car.box = m.box;
    car.boxOut = m.sOut + car.hl;
    car.boxWait = 0;
    car.denyKind = 0;
    // through the light: forget it (the next one is another approach)
    car.sigStop = -1;
    car.sigGo = -1;
    this.boxHolders[m.box]!.push({ car: car.index, nodes: m.nodes, cum: m.cum });
  }

  private readonly setbacks = new Map<string, number>();
  private boxNodes: number[][] | null = null;
  private readonly setPose = new Float32Array(4);

  /**
   * How far before a box this car must stop so that no vehicle turning through the box can sweep its body: the
   * waiting body is moved back until it clears a bus-sized body at every node inside the box that is not on this
   * car's own lane. Cached per entry and body length.
   */
  private setback(car: CarState, m: Movement): number {
    const entry = m.nodes[0]!;
    const key = `${entry}:${car.hl}`;
    const cached = this.setbacks.get(key);
    if (cached !== undefined) return cached;
    if (!this.boxNodes) {
      this.boxNodes = this.graph.boxes.map(() => []);
      for (const node of this.graph.nodes) {
        const b = this.graph.boxOf(node.id);
        if (b >= 0) this.boxNodes[b]!.push(node.id);
      }
    }
    const P = this.setPose;
    let back = 0.15;
    for (; back < 3.5; back += 0.15) {
      this.pointAt(car, m.sIn - car.hl - back, P, 0);
      const x = P[0]!;
      const z = P[1]!;
      let touch = false;
      for (const id of this.boxNodes[m.box]!) {
        const q = this.graph.node(id);
        if (Math.abs(q.x - x) > 3 || Math.abs(q.z - z) > 3) continue;
        // this car's own lane, the same way: it will follow along it, not be swept by it
        const lateral = Math.abs((q.x - x) * -P[3]! + (q.z - z) * P[2]!);
        if (P[2]! * q.tx + P[3]! * q.tz > 0.9 && lateral < 0.5) continue;
        if (bodiesTouch(x, z, P[2]!, P[3]!, car.hl, car.hw, q.x, q.z, q.tx, q.tz, 1.67, 0.565, 0.1)) {
          touch = true;
          break;
        }
      }
      if (!touch) break;
    }
    this.setbacks.set(key, back);
    return back;
  }

  /**
   * Where a point lies relative to the car's own route between distances s0 and s1: along-route distance and
   * unsigned lateral offset of the nearest segment, or null when it lies beside none.
   */
  private projectRoute(car: CarState, s0: number, s1: number, px: number, pz: number): [number, number] | null {
    let best: [number, number] | null = null;
    let k = car.cursor;
    while (k > 0 && car.cum[k]! > s0) k -= 1;
    for (; k < car.route.length - 1 && car.cum[k]! <= s1; k += 1) {
      const a = this.graph.node(car.route[k]!);
      const b = this.graph.node(car.route[k + 1]!);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-8) continue;
      const t = ((px - a.x) * dx + (pz - a.z) * dz) / l2;
      if (t < -0.05 || t > 1.05) continue;
      const lat = Math.abs((px - a.x) * -dz + (pz - a.z) * dx) / Math.sqrt(l2);
      if (!best || lat < best[1]) best = [car.cum[k]! + t * (car.cum[k + 1]! - car.cum[k]!), lat];
    }
    return best;
  }

  /** Room to leave the box: no stopped vehicle in this car's lane within a car length past the exit. */
  private exitClear(car: CarState, m: Movement): boolean {
    return this.exitClearAt(car, m.sOut) && this.roomBeforeLight(car, m.sOut);
  }

  /**
   * A traffic light just past the box (two junctions close together): its stop line must not fall within a car
   * length of the exit while it is not green, or the car would wait for it with its rear still in this box.
   */
  private roomBeforeLight(car: CarState, sOut: number): boolean {
    if (this.lineOf.size === 0) return true;
    const end = sOut + car.hl * 2 + MIN_GAP + 0.3;
    for (let k = car.cursor; k < car.route.length && car.cum[k]! <= end; k += 1) {
      if (car.cum[k]! < sOut) continue;
      const a = this.lineOf.get(car.route[k]!);
      if (a !== undefined && this.aspects[a] !== SignalAspect.GREEN) return false;
    }
    return true;
  }

  /**
   * No stopped vehicle in this car's lane within a car length past route distance sOut (a box exit, the tracks). One
   * that decided to stop at its light or crossing counts as stopped; past the tracks (`tracks`) a slow one does too:
   * a queue that creeps there now may stand a moment later, with this car still on the crossing.
   */
  private exitBlocker(car: CarState, sOut: number, tracks = false): CarState | null {
    const need = car.hl * 2 + MIN_GAP + 0.3;
    for (const other of this.cars) {
      if (other === car) continue;
      // stopped, or about to: it decided to stop at its light or crossing
      const stopped = other.v <= 0.35 || other.sigStop >= 0 || other.railStop >= 0 || (tracks && other.v < 0.8);
      if (!stopped) continue;
      if ((other.x - car.x) ** 2 + (other.z - car.z) ** 2 > (sOut - car.s + need + 4) ** 2) continue;
      const p = this.projectRoute(car, sOut - other.hl, sOut + need + other.hl, other.x, other.z);
      if (p && p[1] < car.hw + other.hw - 0.1 && p[0] > sOut - other.hl && p[0] < sOut + need + other.hl) return other;
    }
    return null;
  }

  private exitClearAt(car: CarState, sOut: number, tracks = false): boolean {
    return this.exitBlocker(car, sOut, tracks) === null;
  }

  // ------------------------------------------------------------------------------------------- motion

  private readonly proj = new Float32Array(4);

  private updateCar(car: CarState, dt: number, people: Float32Array, peopleCount: number): void {
    this.buildPath(car);
    const pr = this.proj;
    let gap = Infinity;
    let leadV = 0;
    let leadIsBike = -1;
    let peopleAhead = false;
    car.blockKind = 0;
    const near = (x: number, z: number, r: number): boolean => (x - car.x) ** 2 + (z - car.z) ** 2 < r * r;
    const shift = car.laneShift;
    // other cars: how far this car can drive along its path before its body would touch theirs
    if (car.ghost <= 0) {
      const mhx = Math.sin(car.heading);
      const mhz = Math.cos(car.heading);
      for (const other of this.cars) {
        if (other === car || !near(other.x, other.z, LOOK + 3)) continue;
        const ohx = Math.sin(other.heading);
        const ohz = Math.cos(other.heading);
        const facing = ohx * mhx + ohz * mhz;
        let g: number;
        if (facing < 0.5) {
          // crossing or oncoming: every crossing is a junction box and every curve too tight for two buses is a
          // narrow box, so outside them each keeps to its own lane. Only a vehicle out of its lane to pass a cyclist
          // can be in the way; then both wait and the passer returns to its lane (considerPass).
          if (car.laneShift > -0.1 && other.laneShift > -0.1) continue;
          g = this.sweepGap(car, other, ohx, ohz, Math.min(gap, LOOK), true);
        } else {
          g = this.sweepGap(car, other, ohx, ohz, Math.min(gap, LOOK));
        }
        if (g < gap) {
          gap = g;
          leadV = Math.max(0, other.v * (ohx * mhx + ohz * mhz));
          leadIsBike = -1;
          car.blockKind = 1;
          car.blockId = other.index;
        }
      }
    }
    // cyclists: followed like slow cars, and passed when the way is clear
    for (let i = 0; i < this.bikeCount; i += 1) {
      const bx = this.bikeXZ[i * 2]!;
      const bz = this.bikeXZ[i * 2 + 1]!;
      if (!near(bx, bz, LOOK + 2) || !this.project(bx, bz, pr)) continue;
      if (Math.abs(pr[1]! - shift) > car.hw + BIKE_HALF_WIDTH + 0.12) continue;
      const g = pr[0]! - car.hl - BIKE_HALF_LENGTH;
      if (pr[0]! <= 0 || g >= gap) continue;
      gap = g;
      leadV = Math.max(0, this.bikeV[i * 2]! * pr[2]! + this.bikeV[i * 2 + 1]! * pr[3]!);
      leadIsBike = i;
      car.blockKind = 2;
      car.blockId = i;
    }
    // people step out of the way in their own time; a car that has waited long creeps past slowly
    if (car.blockedByPeople < 12) {
      for (let i = 0; i < peopleCount; i += 1) {
        const px = people[i * 2]!;
        const pz = people[i * 2 + 1]!;
        if (!near(px, pz, LOOK) || !this.project(px, pz, pr)) continue;
        // only someone on the carriageway: people waiting at the kerb (0.75 m out from the lane centre) do not count
        if (Math.abs(pr[1]! - shift) > car.hw + 0.22 || pr[0]! <= 0) continue;
        const g = pr[0]! - car.hl - 0.3;
        if (g < gap) {
          gap = g;
          leadV = 0;
          leadIsBike = -1;
          peopleAhead = true;
          car.blockKind = 3;
        }
      }
    }
    // trains at level crossings never step aside
    for (let i = 0; i < this.barrierCount; i += 1) {
      const px = this.barrierXZ[i * 2]!;
      const pz = this.barrierXZ[i * 2 + 1]!;
      if (!near(px, pz, LOOK) || !this.project(px, pz, pr)) continue;
      if (Math.abs(pr[1]! - shift) > car.hw + 0.9 || pr[0]! <= 0) continue;
      const g = pr[0]! - car.hl - 0.9;
      if (g < gap) {
        gap = g;
        leadV = 0;
        leadIsBike = -1;
        peopleAhead = false;
        car.blockKind = 4;
      }
    }
    // nothing but the stop line ahead? (only the first car of a queue may ask for the box)
    car.freeAhead = gap;
    // level crossing: wait at the stop line while the booms are not up, or while there is no room beyond the tracks
    if (car.rail >= 0 && car.railGo !== car.rail) {
      const line = this.railStopS(car) - car.s;
      if (line <= 0) car.railGo = car.rail;
      else {
        const closed = (this.gateFlags[car.rail]! & CROSSING_STOP) !== 0;
        const full = !closed && !this.exitClearAt(car, car.railS + RAIL_CLEAR, true);
        // stop where it comfortably can (or already decided to); a car too close to stop drives on and clears it
        if ((closed || full) && (car.railStop === car.rail || (car.v * car.v) / (4 * BRAKE) <= line)) {
          if (closed && car.railStop !== car.rail) this.stat.railStops += 1;
          car.railStop = car.rail;
          if (line < gap) {
            gap = line;
            leadV = 0;
            leadIsBike = -1;
            peopleAhead = false;
            car.blockKind = closed ? BLOCK.RAIL : BLOCK.KEEP_CLEAR;
            car.blockId = car.rail;
          }
        } else if (closed || full) car.railGo = car.rail;
        else car.railStop = -1;
      }
    }
    const m = this.moves[car.index] ?? null;
    // traffic light: stop at the line on red, and on amber when the car can stop comfortably; past the line it goes
    if (m && m.signal >= 0 && car.box !== m.box && car.sigGo !== m.signal) {
      const line = car.sigS - car.hl + SIGNAL_CREEP - car.s;
      const aspect = this.aspects[m.signal];
      if (line <= 0) car.sigGo = m.signal;
      else if (aspect === SignalAspect.GREEN) car.sigStop = -1;
      else if (aspect === SignalAspect.RED || car.sigStop === m.signal || (car.v * car.v) / (2 * BRAKE) <= line) {
        if (car.sigStop !== m.signal) this.stat.redStops += 1;
        car.sigStop = m.signal;
        if (line < gap) {
          gap = line;
          leadV = 0;
          leadIsBike = -1;
          peopleAhead = false;
          car.blockKind = BLOCK.SIGNAL;
          car.blockId = m.signal;
        }
      } else car.sigGo = m.signal;
    }
    // junction stop line: wait before the box until it is granted
    if (m && car.box !== m.box) {
      const g = this.boxStop(car, m) - car.s;
      if (g < gap) {
        gap = g;
        leadV = 0;
        leadIsBike = -1;
        peopleAhead = false;
        car.blockKind = 5;
        car.blockId = m.box;
      }
    }
    this.considerPass(car, leadIsBike, gap, leadV, m, dt);

    // intelligent driver model
    const v = car.v;
    let a: number;
    if (gap === Infinity) a = ACCEL * (1 - (v / car.v0) ** 4);
    else if (gap <= 0.02) a = -BRAKE * 4;
    else {
      const sStar = MIN_GAP + Math.max(0, v * HEADWAY + (v * (v - leadV)) / (2 * Math.sqrt(ACCEL * BRAKE)));
      a = ACCEL * (1 - (v / car.v0) ** 4 - (sStar / Math.max(gap, 0.05)) ** 2);
    }
    car.v = Math.max(0, Math.min(car.v0 * 1.05, v + Math.max(-BRAKE * 4, a) * dt));
    let travel = car.v * dt;
    if (gap !== Infinity) travel = Math.min(travel, Math.max(0, gap - 0.02));
    if (travel <= 1e-4) car.v = Math.min(car.v, 0.05);
    car.s += travel;
    while (car.cursor < car.route.length - 2 && car.cum[car.cursor + 1]! <= car.s) car.cursor += 1;

    // bookkeeping: waiting for a train (at a crossing, before a train, refused a box for one, or queued behind such a
    // vehicle) is a legitimate wait and is kept out of the standstill clock; standstill, people, last-resort breaker
    // (and so is waiting at a red light: at its line, refused the box on red, or queued behind such a vehicle)
    const k = car.blockKind;
    const lead = k === BLOCK.CAR ? this.cars[car.blockId] : undefined;
    const forTrain = k === BLOCK.TRAIN || k === BLOCK.RAIL || (k === BLOCK.BOX && car.denyKind === DENY_RAIL);
    const forSignal = k === BLOCK.SIGNAL || (k === BLOCK.BOX && car.denyKind === DENY_SIGNAL);
    car.trainWait = car.v < 0.05 && (forTrain || lead?.trainWait === true);
    car.signalWait = car.v < 0.05 && !car.trainWait && (forSignal || lead?.signalWait === true);
    car.trainStill = car.trainWait ? car.trainStill + dt : 0;
    car.signalStill = car.signalWait ? car.signalStill + dt : 0;
    if (car.trainStill > this.stat.maxTrainWait) this.stat.maxTrainWait = car.trainStill;
    if (car.signalStill > this.stat.maxSignalWait) this.stat.maxSignalWait = car.signalStill;
    if (car.v >= 0.05) car.still = 0;
    else if (!car.trainWait && !car.signalWait) car.still += dt;
    if (car.still > this.stat.maxStill) {
      this.stat.maxStill = car.still;
      this.worst = car.index;
    }
    car.blockedByPeople = peopleAhead && car.v < 0.05 ? car.blockedByPeople + dt : car.blockedByPeople >= 12 ? car.blockedByPeople + dt : 0;
    if (car.blockedByPeople > 15) car.blockedByPeople = 0;
    if (car.ghost > 0) car.ghost -= dt;
    else if (car.still > BREAKER_SECONDS && car.box < 0 && !(m && m.sIn - car.s - car.hl < 0.3)) {
      car.ghost = 2.5;
      car.still = 0;
      this.stat.breakers += 1;
    }
  }

  /** Start, hold or end a pass of the cyclist ahead. */
  private considerPass(car: CarState, bike: number, gap: number, bikeV: number, m: Movement | null, dt: number): void {
    // Signalised streets have tighter stop-line and crossing interactions; keep cars in their lane there so a pass
    // cannot put a vehicle into a conflicting approach while the lights are changing.
    if (this.signalLines.length > 0) {
      car.passing = -1;
      car.laneTarget = 0;
      car.follow = 0;
      return;
    }
    const P = this.path;
    if (car.passing >= 0) {
      const i = car.passing;
      // how far ahead of the car centre the cyclist is, along the car's heading
      const ahead = i < this.bikeCount
        ? (this.bikeXZ[i * 2]! - car.x) * Math.sin(car.heading) + (this.bikeXZ[i * 2 + 1]! - car.z) * Math.cos(car.heading)
        : -Infinity;
      const far = i >= this.bikeCount || Math.hypot(this.bikeXZ[i * 2]! - car.x, this.bikeXZ[i * 2 + 1]! - car.z) > 7;
      const passed = ahead < -(car.hl + BIKE_HALF_LENGTH + 0.7);
      const alongside = Math.abs(ahead) <= car.hl + BIKE_HALF_LENGTH + 0.2;
      car.passTime += dt;
      // merge back once the cyclist is well behind; give up and fall in behind it when a car comes the other way or
      // the pass stalls (never while still alongside the cyclist)
      const boxNear = m !== null && m.sIn - car.s < car.hl + 2.5;
      const giveUp = !this.oncomingClear(car, 18) || (!alongside && (car.v < 0.05 || boxNear || !this.oncomingClear(car, 7)));
      if (passed || far || car.passTime > 10 || giveUp) {
        car.passing = -1;
        car.laneTarget = 0;
      }
      return;
    }
    car.laneTarget = 0;
    if (bike < 0 || gap > 3.5 || car.v0 < bikeV + 0.1) {
      car.follow = 0;
      return;
    }
    car.follow += dt;
    if (car.follow < 0.8 || car.box >= 0) return;
    // no junction within the pass, and a clear oncoming lane for the whole manoeuvre
    const passLength = gap + 2 * car.hl + 2 * BIKE_HALF_LENGTH + 2.5;
    if (m && m.sIn - car.s < passLength + 1.5) return;
    if (this.pathCount < 2 || P[(this.pathCount - 1) * 4 + 2]! < Math.min(LOOK, passLength)) return;
    if (!this.oncomingClear(car, 18)) return;
    car.passing = bike;
    car.passTime = 0;
    car.laneTarget = PASS_SHIFT;
    car.follow = 0;
    this.stat.overtakes += 1;
  }

  /** No vehicle heading the other way in the oncoming lane within `dist` along the path ahead. */
  private readonly oncomingPr = new Float32Array(4);

  private oncomingClear(car: CarState, dist: number): boolean {
    const pr = this.oncomingPr;
    for (const other of this.cars) {
      if (other === car || (other.x - car.x) ** 2 + (other.z - car.z) ** 2 > (dist + 2) ** 2) continue;
      if (!this.project(other.x, other.z, pr)) {
        // beyond the built path: judge by straight-line distance and heading
        const dx = other.x - car.x;
        const dz = other.z - car.z;
        const fwd = dx * Math.sin(car.heading) + dz * Math.cos(car.heading);
        const opposite = Math.sin(other.heading) * Math.sin(car.heading) + Math.cos(other.heading) * Math.cos(car.heading) < 0;
        if (opposite && fwd > 0 && fwd < dist && Math.abs(dx * Math.cos(car.heading) - dz * Math.sin(car.heading)) < 3) return false;
        continue;
      }
      const opposite = Math.sin(other.heading) * pr[2]! + Math.cos(other.heading) * pr[3]! < 0;
      if (opposite && pr[0]! > -1 && pr[0]! < dist && pr[1]! < 0.2 && pr[1]! > -2.8) return false;
    }
    return true;
  }

  private readonly tmp = new Float32Array(8);
  private readonly sweep = new Float32Array(4);

  /**
   * Distance this car can still drive along its path before its body (shifted by laneShift) would come within a
   * hand's width of the other's body; Infinity when it never does within `limit`. Two bodies already touching:
   * the one behind waits, the one ahead drives on (ties go to the lower index), so they never lock each other.
   */
  private sweepGap(car: CarState, other: CarState, ohx: number, ohz: number, limit: number, yieldAlways = false): number {
    const mhx = Math.sin(car.heading);
    const mhz = Math.cos(car.heading);
    const rel = (other.x - car.x) * mhx + (other.z - car.z) * mhz;
    if (rel < -(car.hl + other.hl)) return Infinity;
    const P = this.sweep;
    const dist = Math.hypot(other.x - car.x, other.z - car.z);
    const reach = car.hl + car.hw + other.hl + other.hw + 0.1;
    // only the stretch of path that can come within reach of the other body
    const start = Math.max(0, dist - reach - 0.2);
    const end = Math.min(limit, dist + reach);
    let k = -1;
    for (let d = start; d <= end; d += 0.2) {
      k = this.pointAt(car, car.s + d, P, 0, k);
      const x = P[0]! - P[3]! * car.laneShift;
      const z = P[1]! + P[2]! * car.laneShift;
      if (!bodiesTouch(x, z, P[2]!, P[3]!, car.hl, car.hw, other.x, other.z, ohx, ohz, other.hl, other.hw, 0.05)) continue;
      if (d > start || start > 0) return Math.max(0, d - 0.2);
      return yieldAlways || rel > 0.05 || (Math.abs(rel) <= 0.05 && car.index > other.index) ? 0 : Infinity;
    }
    return Infinity;
  }

  private writeTransform(car: CarState, dt: number, snap: boolean): void {
    const T = this.tmp;
    this.pointAt(car, car.s, T, 0);
    // heading looks a little ahead along the path (smooth through curves), with a turn-rate limit
    this.pointAt(car, car.s + car.hl * 0.9, T, 4);
    const want = Math.atan2(T[4]! - T[0]!, T[5]! - T[1]!);
    const dx = T[4]! - T[0]!;
    const dz = T[5]! - T[1]!;
    if (snap || Math.hypot(dx, dz) < 1e-4) car.heading = Math.hypot(dx, dz) < 1e-4 ? Math.atan2(T[2]!, T[3]!) : want;
    else car.heading = wrapAngle(car.heading + Math.max(-YAW_RATE * dt, Math.min(YAW_RATE * dt, wrapAngle(want - car.heading))));
    car.laneShift = approach(car.laneShift, car.laneTarget, 0.95 * dt);
    // the lane side is +normal of the path; the centre line is towards -normal
    const nx = -T[3]!;
    const nz = T[2]!;
    // (laneShift < 0 moves the body towards the centre line)
    car.x = T[0]! + nx * car.laneShift;
    car.z = T[1]! + nz * car.laneShift;
    const index = entityIndex(car.entity);
    this.c.Transform.x[index] = car.x;
    this.c.Transform.z[index] = car.z;
    this.c.Transform.y[index] = finite(this.ground(car.x, car.z), 0);
    this.c.Transform.rotY[index] = car.heading;
  }
}
