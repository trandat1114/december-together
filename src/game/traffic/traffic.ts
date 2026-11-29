import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../../engine/ecs';
import { bodiesTouch, type LaneGraph } from './laneGraph';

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
}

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
}

interface Movement {
  box: number;
  sIn: number;
  sOut: number;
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
  private readonly path = new Float32Array(4 * 96);
  private pathCount = 0;
  private readonly moves: (Movement | null)[] = [];
  /** the vehicle with the longest standstill so far (diagnostics) */
  worst = -1;
  private readonly stat: TrafficStats = { maxStill: 0, overtakes: 0, breakers: 0, inBoxes: 0 };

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

  /** Hard obstacles that never step aside (trains at level crossings). */
  setBarriers(xz: Float32Array, count: number): void {
    if (this.barrierXZ.length < count * 2) this.barrierXZ = new Float32Array(count * 2);
    this.barrierXZ.set(xz.subarray(0, count * 2));
    this.barrierCount = count;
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
    return { ...this.stat };
  }

  /** Diagnostics for probes: every vehicle's place, speed, standstill time, held box and what holds it back. */
  diagnose(): { i: number; x: number; z: number; v: number; still: number; box: number; block: string; deny: string; wait: number; passing: number }[] {
    const blockNames = ['', 'car', 'bike', 'person', 'train', 'box'];
    const denyNames = ['', 'holding', 'crosses', 'after', 'exit'];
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

  /** Keep at least LOOK + 12 m of route ahead, and drop the part already driven. */
  private extendRoute(car: CarState): void {
    while (car.cum[car.cum.length - 1]! - car.s < LOOK + 12) {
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
      } else if (b !== box) {
        return { box, sIn, sOut: car.cum[k]!, nodes, cum };
      }
      nodes.push(id);
      cum.push(car.cum[k]!);
    }
    return box >= 0 ? { box, sIn, sOut: car.cum[car.cum.length - 1]!, nodes, cum } : null;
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
      // a car that finds itself inside a box it does not hold (spawn) takes it
      if (m && car.box < 0 && m.sIn - car.s <= 0.05 && this.graph.boxOf(car.route[car.cursor]!) === m.box) this.grant(car, m);
    }
    const order = this.cars.filter((car) => {
      const m = this.moves[car.index];
      if (!m || car.box === m.box) return false;
      const toLine = m.sIn - car.s - car.hl - this.setback(car, m);
      return toLine < 5.5 && car.freeAhead >= toLine - 0.15;
    });
    order.sort((a, b) => b.boxWait - a.boxWait || a.index - b.index);
    const denied: { m: Movement; car: CarState }[] = [];
    for (const car of order) {
      const m = this.moves[car.index]!;
      const holding = car.box >= 0;
      const against = holding ? [] : this.boxHolders[m.box]!.filter((h) => h.car !== car.index && this.conflict(m.nodes, car, this.remaining(h), this.cars[h.car]!));
      const waiting = holding || against.length ? [] : denied.filter((d) => d.m.box === m.box && this.conflict(m.nodes, car, d.m.nodes, d.car));
      const exitBlocked = !holding && !against.length && !waiting.length && !this.exitClear(car, m);
      if (holding || against.length || waiting.length || exitBlocked) {
        car.denyKind = holding ? 1 : against.length ? 2 : waiting.length ? 3 : 4;
        car.denyId = against.length ? against[0]!.car : waiting.length ? waiting[0]!.car.index : -1;
        car.boxWait += dt;
        denied.push({ m, car });
      } else {
        this.grant(car, m);
      }
    }
  }

  private grant(car: CarState, m: Movement): void {
    car.box = m.box;
    car.boxOut = m.sOut + car.hl;
    car.boxWait = 0;
    car.denyKind = 0;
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
    const need = car.hl * 2 + MIN_GAP + 0.3;
    for (const other of this.cars) {
      if (other === car || other.v > 0.35) continue;
      if ((other.x - car.x) ** 2 + (other.z - car.z) ** 2 > (m.sOut - car.s + need + 4) ** 2) continue;
      const p = this.projectRoute(car, m.sOut - other.hl, m.sOut + need + other.hl, other.x, other.z);
      if (p && p[1] < car.hw + other.hw - 0.1 && p[0] > m.sOut - other.hl && p[0] < m.sOut + need + other.hl) return false;
    }
    return true;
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
    // junction stop line: wait before the box until it is granted
    const m = this.moves[car.index] ?? null;
    if (m && car.box !== m.box) {
      const g = m.sIn - car.s - car.hl - this.setback(car, m);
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

    // bookkeeping: standstill, people, last-resort breaker
    if (car.v < 0.05) car.still += dt;
    else car.still = 0;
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
      const giveUp = !alongside && (car.v < 0.05 || boxNear || !this.oncomingClear(car, 7));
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
