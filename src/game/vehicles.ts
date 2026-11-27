/** DT-16a: lane-only pedestrian yielding, hard collision stops, bus dwell, and independent road loops. */
import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';

/** A closed centre-line road. `crosswalks` remains part of the public data for authored layouts. */
export interface Road { loop: [number, number][]; crosswalks: { a: [number, number]; b: [number, number]; width: number }[]; busStop?: [number, number] }
export interface CarSpec { mesh: number; speed: number; seed: number; bus?: boolean; startT?: number; road?: number }

interface LoopState {
  road: Road;
  cumulative: Float64Array;
  segmentLengths: Float64Array;
  totalLength: number;
  busStopDistance: number;
}

const EPSILON = 1e-5;
const CAR_GAP = 2.6;
const DEADLOCK_GAP = 2.4;
const LANE_HALF_WIDTH = 0.66;

function finite(value: number, fallback: number): number { return Number.isFinite(value) ? value : fallback }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)) }
function approach(current: number, target: number, delta: number): number { return current < target ? Math.min(target, current + delta) : Math.max(target, current - delta) }
function wrap(value: number, total: number): number { if (!(total > EPSILON)) return 0; const result = value % total; return result < 0 ? result + total : result }

/** Small deterministic road traffic system. Cars own only Transform/Renderable. */
export class Vehicles {
  readonly entities: readonly Entity[]
  private readonly entityList: Entity[]
  private readonly world: World
  private readonly c: CoreComponents
  private readonly ground: (x: number, z: number) => number
  private readonly loops: LoopState[]
  private readonly cars: CarSpec[]
  private readonly count: number
  private readonly roadIndex: Uint16Array
  private readonly distances: Float32Array
  private readonly speed: Float32Array
  private readonly targetSpeed: Float32Array
  private readonly busDwell: Float32Array
  private readonly waiting: Float32Array
  private readonly bus: Uint8Array

  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, road: Road | Road[], cars: CarSpec[]) {
    this.world = world; this.c = c; this.ground = ground
    const roads = Array.isArray(road) ? road : [road]
    this.loops = (roads.length > 0 ? roads : [{ loop: [], crosswalks: [] }]).map((candidate) => this.makeLoop(candidate))
    this.cars = cars.slice(); this.count = this.cars.length; this.entityList = new Array<Entity>(this.count); this.entities = this.entityList
    this.roadIndex = new Uint16Array(this.count); this.distances = new Float32Array(this.count); this.speed = new Float32Array(this.count); this.targetSpeed = new Float32Array(this.count); this.busDwell = new Float32Array(this.count); this.waiting = new Float32Array(this.count); this.bus = new Uint8Array(this.count)
    for (let i = 0; i < this.count; i += 1) this.createCar(i)
    for (let i = 0; i < this.count; i += 1) {
      const loop = this.loops[this.roadIndex[i]!]!
      if (!(loop.totalLength > this.count * CAR_GAP)) continue
      for (let j = 0; j < i; j += 1) {
        if (this.roadIndex[j] !== this.roadIndex[i]) continue
        const gap = wrap(this.distances[i]! - this.distances[j]!, loop.totalLength)
        if (gap < CAR_GAP) this.distances[i] = wrap(this.distances[j]! + CAR_GAP, loop.totalLength)
      }
      this.writeTransform(i)
    }
  }

  update(dt: number, time: number, pedestrians: Float32Array, pedestrianCount: number): void {
    void time
    if (!(dt > 0) || !Number.isFinite(dt)) return
    const stepCount = Math.max(1, Math.min(8, Math.round(dt * 60))); const step = dt / stepCount
    for (let s = 0; s < stepCount; s += 1) {
      for (let i = 0; i < this.count; i += 1) this.updateCar(i, step, pedestrians, pedestrianCount)
      for (let i = 0; i < this.count; i += 1) this.writeTransform(i)
    }
  }

  /** Writes current car positions as x/z pairs and headings as rotY values. */
  positions(out: Float32Array, headings: Float32Array): number {
    for (let i = 0; i < this.count; i += 1) {
      const index = entityIndex(this.entityList[i]!); out[i * 2] = finite(this.c.Transform.x[index]!, 0); out[i * 2 + 1] = finite(this.c.Transform.z[index]!, 0); headings[i] = finite(this.c.Transform.rotY[index]!, 0)
    }
    return this.count
  }

  private makeLoop(input: Road): LoopState {
    const road: Road = { loop: input.loop ?? [], crosswalks: input.crosswalks ?? [], busStop: input.busStop }
    const pointCount = road.loop.length; const cumulative = new Float64Array(pointCount + 1); const segmentLengths = new Float64Array(pointCount); let totalLength = 0
    for (let i = 0; i < pointCount; i += 1) { const a = road.loop[i]!; const b = road.loop[(i + 1) % Math.max(pointCount, 1)] ?? a; const length = Math.hypot(b[0] - a[0], b[1] - a[1]); segmentLengths[i] = length; totalLength += length; cumulative[i + 1] = totalLength }
    const loop: LoopState = { road, cumulative, segmentLengths, totalLength, busStopDistance: -1 }
    if (road.busStop) loop.busStopDistance = this.nearestDistance(loop, road.busStop[0], road.busStop[1])
    return loop
  }

  private createCar(i: number): void {
    const spec = this.cars[i]!; const entity = this.world.create(); this.entityList[i] = entity
    const requestedRoad = Number.isFinite(spec.road) ? Math.floor(spec.road!) : 0; const selectedRoad = clamp(requestedRoad, 0, this.loops.length - 1); this.roadIndex[i] = selectedRoad
    const loop = this.loops[selectedRoad]!; const start = spec.startT === undefined ? (i + 0.5) / Math.max(1, this.count) : spec.startT
    this.distances[i] = wrap(finite(start, 0) * loop.totalLength, loop.totalLength); this.speed[i] = 0; this.targetSpeed[i] = Math.max(0, finite(spec.speed, 1.2)); this.bus[i] = spec.bus ? 1 : 0
    if (this.bus[i] === 1 && loop.busStopDistance >= 0 && Math.abs(this.distances[i]! - loop.busStopDistance) < 0.1) this.busDwell[i] = 6
    addComponent(this.c.Transform, entity, { x: 0, y: 0, z: 0, rotY: 0, scale: 1 }); addComponent(this.c.Renderable, entity, { mesh: spec.mesh, flags: 0b11, tint: 0xffffffff }); this.writeTransform(i)
  }

  private updateCar(i: number, dt: number, pedestrians: Float32Array, pedestrianCount: number): void {
    const spec = this.cars[i]!; const loop = this.loops[this.roadIndex[i]!]!; const current = this.distances[i]!; const hardStop = this.pedestrianAhead(i, 0, 1.2, pedestrians, pedestrianCount); const pedestrianBlock = this.pedestrianAhead(i, 0.4, 3, pedestrians, pedestrianCount)
    const aheadGap = this.distanceToCarAhead(i); const gapLimit = this.waiting[i]! > 6 ? DEADLOCK_GAP : CAR_GAP; const carBlock = aheadGap < gapLimit; const dwell = this.busDwell[i]! > 0
    const blocked = hardStop || pedestrianBlock || carBlock || dwell; const nominal = Math.max(0, finite(spec.speed, 1.2)); const corner = this.cornerFactor(loop, current); const creep = !hardStop && !carBlock && !dwell && pedestrianBlock && this.waiting[i]! > 8; this.targetSpeed[i] = creep ? 0.3 : blocked ? 0 : nominal * corner
    if (hardStop) this.speed[i] = 0
    else this.speed[i] = approach(this.speed[i]!, this.targetSpeed[i]!, (blocked ? 3.2 : 1.25) * dt)
    if (blocked && this.speed[i]! < 0.03) this.waiting[i] = this.waiting[i]! + dt
    else if (!blocked) this.waiting[i] = 0
    if (this.busDwell[i]! > 0) this.busDwell[i] = Math.max(0, this.busDwell[i]! - dt)
    let travel = Math.max(0, this.speed[i]!) * dt
    if (this.bus[i] === 1 && loop.busStopDistance >= 0 && this.busDwell[i]! <= 0 && this.crossesDistance(loop, current, travel, loop.busStopDistance)) { this.distances[i] = loop.busStopDistance; this.busDwell[i] = 6; this.speed[i] = 0; this.waiting[i] = 0; return }
    if (aheadGap < loop.totalLength) travel = Math.min(travel, Math.max(0, aheadGap - gapLimit))
    this.distances[i] = wrap(current + travel, loop.totalLength)
  }

  private writeTransform(i: number): void {
    const index = entityIndex(this.entityList[i]!); const loop = this.loops[this.roadIndex[i]!]!; const p = this.pointAt(loop, this.distances[i]!); const next = this.pointAt(loop, this.distances[i]! + 0.08); this.c.Transform.x[index] = p[0]; this.c.Transform.z[index] = p[1]; this.c.Transform.y[index] = finite(this.ground(p[0], p[1]), 0); this.c.Transform.rotY[index] = Math.atan2(next[0] - p[0], next[1] - p[1])
  }

  private pointAt(loop: LoopState, distanceAlong: number): [number, number] {
    if (loop.road.loop.length === 0 || !(loop.totalLength > EPSILON)) return [0, 0]
    const d = wrap(distanceAlong, loop.totalLength); let segment = 0; while (segment + 1 < loop.cumulative.length && loop.cumulative[segment + 1]! <= d) segment += 1
    segment = Math.min(segment, loop.road.loop.length - 1); const a = loop.road.loop[segment]!; const b = loop.road.loop[(segment + 1) % loop.road.loop.length]!; const length = Math.max(EPSILON, loop.segmentLengths[segment]!); const t = clamp((d - loop.cumulative[segment]!) / length, 0, 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  }

  private nearestDistance(loop: LoopState, x: number, z: number): number {
    if (loop.road.loop.length === 0 || !(loop.totalLength > EPSILON)) return -1
    let best = Number.POSITIVE_INFINITY; let bestDistance = 0
    for (let i = 0; i < loop.road.loop.length; i += 1) { const a = loop.road.loop[i]!; const b = loop.road.loop[(i + 1) % loop.road.loop.length]!; const dx = b[0] - a[0]; const dz = b[1] - a[1]; const length2 = dx * dx + dz * dz; const t = length2 > EPSILON ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / length2, 0, 1) : 0; const px = a[0] + dx * t; const pz = a[1] + dz * t; const d = Math.hypot(x - px, z - pz); if (d < best) { best = d; bestDistance = loop.cumulative[i]! + Math.sqrt(length2) * t } }
    return wrap(bestDistance, loop.totalLength)
  }

  private distanceToCarAhead(i: number): number {
    const loop = this.loops[this.roadIndex[i]!]!; if (!(loop.totalLength > EPSILON)) return loop.totalLength
    let best = loop.totalLength
    for (let j = 0; j < this.count; j += 1) { if (j === i || this.roadIndex[j] !== this.roadIndex[i]) continue; const gap = wrap(this.distances[j]! - this.distances[i]!, loop.totalLength); if (gap <= 0.001) return 0; if (gap < best) best = gap }
    return best
  }

  private pedestrianAhead(i: number, minAhead: number, maxAhead: number, pedestrians: Float32Array, pedestrianCount: number): boolean {
    const index = entityIndex(this.entityList[i]!); const x = this.c.Transform.x[index]!; const z = this.c.Transform.z[index]!; const angle = this.c.Transform.rotY[index]!; const forwardX = Math.sin(angle); const forwardZ = Math.cos(angle); const rightX = Math.cos(angle); const rightZ = -Math.sin(angle)
    for (let p = 0; p < pedestrianCount; p += 1) { const dx = pedestrians[p * 2]! - x; const dz = pedestrians[p * 2 + 1]! - z; const ahead = dx * forwardX + dz * forwardZ; const lateral = Math.abs(dx * rightX + dz * rightZ); if (ahead >= minAhead && ahead <= maxAhead && lateral <= LANE_HALF_WIDTH) return true }
    return false
  }

  private crossesDistance(loop: LoopState, from: number, travel: number, target: number): boolean { if (!(loop.totalLength > EPSILON) || !(travel > 0)) return false; const ahead = wrap(target - from, loop.totalLength); return ahead > EPSILON && ahead <= travel + EPSILON }
  private cornerFactor(loop: LoopState, distanceAlong: number): number {
    if (loop.road.loop.length < 3 || !(loop.totalLength > EPSILON)) return 1
    const d = wrap(distanceAlong, loop.totalLength); for (let i = 0; i < loop.road.loop.length; i += 1) { const corner = loop.cumulative[i]!; const distanceToCorner = Math.min(wrap(corner - d, loop.totalLength), wrap(d - corner, loop.totalLength)); if (distanceToCorner < 0.55) return 0.62 }
    return 1
  }
}
