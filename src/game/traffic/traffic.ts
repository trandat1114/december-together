import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../../engine/ecs';
import type { LaneEdge, LaneGraph } from './laneGraph';

export interface TrafficSpec {
  mesh: number;
  speed: number;
  seed: number;
  start?: number;
  destination?: number;
}

interface CarState {
  readonly spec: TrafficSpec;
  readonly entity: Entity;
  route: Int32Array;
  cursor: number;
  progress: number;
  speed: number;
  waiting: number;
  laneShift: number;
  laneTarget: number;
  overtake: number;
}

const EPSILON = 1e-5;
const CAR_GAP = 2.7;
const MAX_LATERAL_SHIFT = 0.9;

function finite(value: number, fallback: number): number { return Number.isFinite(value) ? value : fallback; }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }
function approach(value: number, target: number, amount: number): number { return value < target ? Math.min(target, value + amount) : Math.max(target, value - amount); }

/**
 * Deterministic graph traffic with route planning, junction reservations and
 * bounded overtaking. It keeps the public positions() contract used by the
 * pedestrian and bicycle systems, so integration is incremental and reversible.
 */
export class Traffic {
  readonly entities: readonly Entity[];
  private readonly entityList: Entity[];
  private readonly world: World;
  private readonly c: CoreComponents;
  private readonly ground: (x: number, z: number) => number;
  private readonly graph: LaneGraph;
  private readonly cars: CarState[];
  private readonly reservations = new Map<number, number>();
  private observedMaxWaiting = 0;

  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, graph: LaneGraph, specs: TrafficSpec[]) {
    this.world = world;
    this.c = c;
    this.ground = ground;
    this.graph = graph;
    this.entityList = [];
    this.cars = specs.map((spec, index) => this.createCar(spec, index));
    this.entityList.push(...this.cars.map((car) => car.entity));
    this.entities = this.entityList;
    for (const car of this.cars) this.writeTransform(car, 0);
  }

  update(dt: number, time: number, pedestrians: Float32Array, pedestrianCount: number): void {
    void time;
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    const steps = Math.max(1, Math.min(8, Math.round(dt * 60)));
    const step = dt / steps;
    for (let s = 0; s < steps; s += 1) {
      this.refreshReservations();
      for (const car of this.cars) this.updateCar(car, step, pedestrians, pedestrianCount);
      for (const car of this.cars) this.writeTransform(car, step);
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

  /** Number of cars currently performing the bounded overtake manoeuvre. */
  get overtaking(): number {
    return this.cars.reduce((count, car) => count + (car.overtake > 0 ? 1 : 0), 0);
  }

  /** Highest continuous wait observed since construction; used by bounded probes. */
  get maxWaitingSeconds(): number {
    return this.observedMaxWaiting;
  }

  private createCar(spec: TrafficSpec, index: number): CarState {
    const entity = this.world.create();
    addComponent(this.c.Transform, entity, { x: 0, y: 0, z: 0, rotY: 0, scale: 1 });
    addComponent(this.c.Renderable, entity, { mesh: spec.mesh, flags: 0b11, tint: 0xffffffff });
    const start = spec.start ?? this.graph.destination(spec.seed + index * 17);
    const state: CarState = { spec, entity, route: new Int32Array(0), cursor: 0, progress: 0, speed: 0, waiting: 0, laneShift: 0, laneTarget: 0, overtake: 0 };
    this.plan(state, start, spec.destination);
    return state;
  }

  private updateCar(car: CarState, dt: number, pedestrians: Float32Array, pedestrianCount: number): void {
    if (car.route.length < 2 || car.cursor >= car.route.length - 1) {
      const start = car.route.length > 0 ? car.route[car.route.length - 1]! : this.graph.destination(car.spec.seed);
      this.plan(car, start, this.graph.destination(car.spec.seed + car.cursor + 97));
    }
    const from = this.graph.node(car.route[car.cursor] ?? 0);
    const to = this.graph.node(car.route[Math.min(car.route.length - 1, car.cursor + 1)] ?? from.id);
    const edge = this.graph.edge(from.id, to.id);
    if (!edge || !(edge.length > EPSILON)) {
      car.cursor = Math.min(car.route.length - 1, car.cursor + 1);
      car.progress = 0;
      return;
    }
    const t = clamp(car.progress / edge.length, 0, 1);
    const px = from.x + (to.x - from.x) * t;
    const pz = from.z + (to.z - from.z) * t;
    const blockedByPedestrian = this.pedestrianAhead(px, pz, from.tx, from.tz, pedestrians, pedestrianCount);
    const blockedByCar = this.carAhead(car, px, pz, from.tx, from.tz);
    const blockedByJunction = edge.conflictZone >= 0 && this.reservations.get(edge.conflictZone) !== undefined && this.reservations.get(edge.conflictZone) !== this.cars.indexOf(car);
    const blocked = blockedByPedestrian || blockedByCar || blockedByJunction;
    const nominal = Math.max(0, finite(car.spec.speed, 1.4));
    if (blocked) {
      car.waiting += dt;
      this.observedMaxWaiting = Math.max(this.observedMaxWaiting, car.waiting);
      if (car.waiting > 8) {
        // Deterministic deadlock breaker: abandon the blocked destination and
        // choose a fresh graph goal instead of keeping an entire lane stopped.
        const current = car.route[car.cursor] ?? 0;
        const nextGoal = this.graph.destination(car.spec.seed + car.cursor * 53 + Math.floor(this.observedMaxWaiting * 17) + 41);
        this.plan(car, current, nextGoal);
        car.waiting = 0;
        car.speed = 0.35;
        car.laneTarget = 0;
        car.laneShift = 0;
        return;
      }
      car.speed = approach(car.speed, car.waiting > 8 ? 0.35 : 0, (car.waiting > 8 ? 0.8 : 3.2) * dt);
      if (car.waiting > 1.2 && !blockedByJunction) this.beginOvertake(car, from);
    } else {
      car.waiting = 0;
      car.speed = approach(car.speed, nominal, 1.4 * dt);
      if (car.overtake > 0) car.overtake = Math.max(0, car.overtake - dt);
      if (car.overtake <= 0) car.laneTarget = 0;
    }
    car.laneShift = approach(car.laneShift, car.laneTarget, 2.8 * dt);
    let travel = Math.max(0, car.speed) * dt;
    if (blockedByCar && car.waiting <= 8) travel = Math.min(travel, Math.max(0, CAR_GAP - 0.15));
    car.progress += travel;
    while (car.progress >= edge.length && car.cursor < car.route.length - 1) {
      car.progress -= edge.length;
      car.cursor += 1;
      if (car.cursor >= car.route.length - 1) {
        const next = this.graph.destination(car.spec.seed + car.cursor * 31 + Math.floor(car.waiting));
        this.plan(car, car.route[car.cursor]!, next);
        break;
      }
    }
  }

  private beginOvertake(car: CarState, from: { road: number; tx: number; tz: number }): void {
    if (car.overtake > 0) return;
    // Two-lane authored roads have a safe visual passing pocket inside their
    // carriageway. Never shift on a junction edge; the reservation system owns it.
    const side = ((car.spec.seed + from.road) & 1) === 0 ? 1 : -1;
    car.laneTarget = side * MAX_LATERAL_SHIFT;
    car.overtake = 2.2;
  }

  private plan(car: CarState, start: number, destination: number | undefined): void {
    const goal = destination ?? this.graph.destination(car.spec.seed + car.cursor * 13 + 7);
    let route = this.graph.route(start, goal);
    if (route.length < 2) {
      const fallback = this.graph.destination(car.spec.seed + 29);
      route = this.graph.route(start, fallback);
    }
    car.route = route.length > 0 ? route : Int32Array.of(start);
    car.cursor = 0;
    car.progress = 0;
  }

  private refreshReservations(): void {
    this.reservations.clear();
    for (let i = 0; i < this.cars.length; i += 1) {
      const car = this.cars[i]!;
      const from = this.graph.node(car.route[car.cursor] ?? 0);
      const to = this.graph.node(car.route[Math.min(car.route.length - 1, car.cursor + 1)] ?? from.id);
      const edge = this.graph.edge(from.id, to.id);
      if (!edge || edge.conflictZone < 0 || edge.length - car.progress > 2.0) continue;
      const owner = this.reservations.get(edge.conflictZone);
      if (owner === undefined) this.reservations.set(edge.conflictZone, i);
      else if (i < owner) this.reservations.set(edge.conflictZone, i);
    }
  }

  private carAhead(car: CarState, x: number, z: number, tx: number, tz: number): boolean {
    const current = this.cars.indexOf(car);
    for (let i = 0; i < this.cars.length; i += 1) {
      if (i === current) continue;
      const other = this.cars[i]!;
      const oi = entityIndex(other.entity);
      const dx = this.c.Transform.x[oi]! - x;
      const dz = this.c.Transform.z[oi]! - z;
      const ahead = dx * tx + dz * tz;
      const lateral = Math.abs(dx * -tz + dz * tx);
      if (ahead > 0 && ahead < CAR_GAP && lateral < 0.72) return true;
    }
    return false;
  }

  private pedestrianAhead(x: number, z: number, tx: number, tz: number, pedestrians: Float32Array, count: number): boolean {
    for (let i = 0; i < count; i += 1) {
      const dx = pedestrians[i * 2]! - x;
      const dz = pedestrians[i * 2 + 1]! - z;
      const ahead = dx * tx + dz * tz;
      const lateral = Math.abs(dx * -tz + dz * tx);
      if (ahead >= -0.2 && ahead <= 2.8 && lateral <= 0.72) return true;
    }
    return false;
  }

  private writeTransform(car: CarState, dt: number): void {
    void dt;
    const from = this.graph.node(car.route[car.cursor] ?? 0);
    const to = this.graph.node(car.route[Math.min(car.route.length - 1, car.cursor + 1)] ?? from.id);
    const edge = this.graph.edge(from.id, to.id);
    const t = edge && edge.length > EPSILON ? clamp(car.progress / edge.length, 0, 1) : 0;
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    const nx = -from.tz;
    const nz = from.tx;
    const index = entityIndex(car.entity);
    this.c.Transform.x[index] = x + nx * car.laneShift;
    this.c.Transform.z[index] = z + nz * car.laneShift;
    this.c.Transform.y[index] = finite(this.ground(this.c.Transform.x[index]!, this.c.Transform.z[index]!), 0);
    this.c.Transform.rotY[index] = Math.atan2(to.x - from.x, to.z - from.z);
  }
}
