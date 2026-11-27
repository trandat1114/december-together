import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';

export interface Road { loop: [number, number][]; crosswalks: { a: [number, number]; b: [number, number]; width: number }[]; busStop?: [number, number] }
export interface CarSpec { mesh: number; speed: number; seed: number; bus?: boolean; startT?: number }

interface Crosswalk { a: [number, number]; b: [number, number]; width: number; distance: number }
const EPSILON = 1e-5;
const CAR_GAP = 2.6;

function finite(value: number, fallback: number): number { return Number.isFinite(value) ? value : fallback }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)) }
function approach(current: number, target: number, delta: number): number { return current < target ? Math.min(target, current + delta) : Math.max(target, current - delta) }
function wrap(value: number, total: number): number { if (!(total > EPSILON)) return 0; const result = value % total; return result < 0 ? result + total : result }
function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax; const dz = bz - az; const length2 = dx * dx + dz * dz; const t = length2 > EPSILON ? clamp(((x - ax) * dx + (z - az) * dz) / length2, 0, 1) : 0
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t))
}

/** Small deterministic road traffic system. Cars own only Transform/Renderable. */
export class Vehicles {
  readonly entities: readonly Entity[]
  private readonly entityList: Entity[]
  private readonly world: World
  private readonly c: CoreComponents
  private readonly ground: (x: number, z: number) => number
  private readonly road: Road
  private readonly cars: CarSpec[]
  private readonly count: number
  private readonly distances: Float32Array
  private readonly speed: Float32Array
  private readonly targetSpeed: Float32Array
  private readonly busDwell: Float32Array
  private readonly cumulative: Float64Array
  private readonly segmentLengths: Float64Array
  private readonly crosswalks: Crosswalk[]
  private readonly busStopDistance: number
  private readonly bus: Uint8Array

  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, road: Road, cars: CarSpec[]) {
    this.world = world; this.c = c; this.ground = ground
    this.road = { loop: road.loop ?? [], crosswalks: road.crosswalks ?? [], busStop: road.busStop }
    this.cars = cars.slice(); this.count = this.cars.length; this.entityList = new Array<Entity>(this.count); this.entities = this.entityList
    const pointCount = this.road.loop.length
    this.cumulative = new Float64Array(pointCount + 1); this.segmentLengths = new Float64Array(pointCount)
    let total = 0
    for (let i = 0; i < pointCount; i += 1) {
      const a = this.road.loop[i]!; const b = this.road.loop[(i + 1) % Math.max(pointCount, 1)] ?? a; const length = Math.hypot(b[0] - a[0], b[1] - a[1]); this.segmentLengths[i] = length; total += length; this.cumulative[i + 1] = total
    }
    this.totalLength = total
    this.crosswalks = (this.road.crosswalks ?? []).map((crosswalk) => ({ a: crosswalk.a, b: crosswalk.b, width: Math.max(0, finite(crosswalk.width, 0.8)), distance: this.nearestDistance((crosswalk.a[0] + crosswalk.b[0]) * 0.5, (crosswalk.a[1] + crosswalk.b[1]) * 0.5) }))
    this.busStopDistance = this.road.busStop ? this.nearestDistance(this.road.busStop[0], this.road.busStop[1]) : -1
    this.distances = new Float32Array(this.count); this.speed = new Float32Array(this.count); this.targetSpeed = new Float32Array(this.count); this.busDwell = new Float32Array(this.count); this.bus = new Uint8Array(this.count)
    for (let i = 0; i < this.count; i += 1) this.createCar(i)
    if (this.totalLength >= this.count * CAR_GAP) for (let i = 1; i < this.count; i += 1) {
      const previous = this.distances[i - 1]!
      if (wrap(this.distances[i]! - previous, this.totalLength) < CAR_GAP) this.distances[i] = wrap(previous + CAR_GAP, this.totalLength)
      this.writeTransform(i)
    }
  }

  update(dt: number, time: number, pedestrians: Float32Array, pedestrianCount: number): void {
    void time
    if (!(dt > 0) || !Number.isFinite(dt)) return
    const stepCount = Math.max(1, Math.min(8, Math.round(dt * 60)))
    const step = dt / stepCount
    for (let s = 0; s < stepCount; s += 1) {
      for (let i = 0; i < this.count; i += 1) this.updateCar(i, step, pedestrians, pedestrianCount)
      for (let i = 0; i < this.count; i += 1) this.writeTransform(i)
    }
  }

  private readonly totalLength: number

  private createCar(i: number): void {
    const spec = this.cars[i]!; const entity = this.world.create(); this.entityList[i] = entity
    const start = spec.startT === undefined ? (i + 0.5) / Math.max(1, this.count) : spec.startT
    this.distances[i] = wrap(finite(start, 0) * this.totalLength, this.totalLength)
    this.speed[i] = 0; this.targetSpeed[i] = Math.max(0, finite(spec.speed, 1.2)); this.bus[i] = spec.bus ? 1 : 0
    if (this.bus[i] === 1 && this.busStopDistance >= 0 && Math.abs(this.distances[i]! - this.busStopDistance) < 0.1) this.busDwell[i] = 6
    addComponent(this.c.Transform, entity, { x: 0, y: 0, z: 0, rotY: 0, scale: 1 }); addComponent(this.c.Renderable, entity, { mesh: spec.mesh, flags: 0b11, tint: 0xffffffff }); this.writeTransform(i)
  }

  private updateCar(i: number, dt: number, pedestrians: Float32Array, pedestrianCount: number): void {
    const spec = this.cars[i]!; const current = this.distances[i]!; let blocked = this.crosswalkAhead(current, pedestrians, pedestrianCount)
    const aheadGap = this.distanceToCarAhead(i)
    if (aheadGap < CAR_GAP) blocked = true
    if (this.busDwell[i]! > 0) { this.busDwell[i] = Math.max(0, this.busDwell[i]! - dt); blocked = true }
    const nominal = Math.max(0, finite(spec.speed, 1.2)); const corner = this.cornerFactor(current); this.targetSpeed[i] = blocked ? 0 : nominal * corner
    this.speed[i] = approach(this.speed[i]!, this.targetSpeed[i]!, (blocked ? 3.2 : 1.25) * dt)
    let travel = this.speed[i]! * dt
    if (this.bus[i] === 1 && this.busStopDistance >= 0 && this.busDwell[i]! <= 0 && this.crossesDistance(current, current + travel, this.busStopDistance)) { this.distances[i] = this.busStopDistance; this.busDwell[i] = 6; this.speed[i] = 0; return }
    if (aheadGap < CAR_GAP && travel > Math.max(0, aheadGap - CAR_GAP)) travel = Math.max(0, aheadGap - CAR_GAP)
    this.distances[i] = wrap(current + travel, this.totalLength)
  }

  private writeTransform(i: number): void {
    const index = entityIndex(this.entityList[i]!); const p = this.pointAt(this.distances[i]!); const next = this.pointAt(this.distances[i]! + 0.08); this.c.Transform.x[index] = p[0]; this.c.Transform.z[index] = p[1]; this.c.Transform.y[index] = finite(this.ground(p[0], p[1]), 0); this.c.Transform.rotY[index] = Math.atan2(next[0] - p[0], next[1] - p[1])
  }

  private pointAt(distanceAlong: number): [number, number] {
    if (this.road.loop.length === 0 || !(this.totalLength > EPSILON)) return [0, 0]
    const d = wrap(distanceAlong, this.totalLength); let segment = 0
    while (segment + 1 < this.cumulative.length && this.cumulative[segment + 1]! <= d) segment += 1
    segment = Math.min(segment, this.road.loop.length - 1); const a = this.road.loop[segment]!; const b = this.road.loop[(segment + 1) % this.road.loop.length]!; const length = Math.max(EPSILON, this.segmentLengths[segment]!); const t = clamp((d - this.cumulative[segment]!) / length, 0, 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  }
  private nearestDistance(x: number, z: number): number {
    if (this.road.loop.length === 0 || !(this.totalLength > EPSILON)) return -1
    let best = Number.POSITIVE_INFINITY; let bestDistance = 0
    for (let i = 0; i < this.road.loop.length; i += 1) { const a = this.road.loop[i]!; const b = this.road.loop[(i + 1) % this.road.loop.length]!; const dx = b[0] - a[0]; const dz = b[1] - a[1]; const length2 = dx * dx + dz * dz; const t = length2 > EPSILON ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / length2, 0, 1) : 0; const px = a[0] + dx * t; const pz = a[1] + dz * t; const d = Math.hypot(x - px, z - pz); if (d < best) { best = d; bestDistance = this.cumulative[i]! + Math.sqrt(length2) * t } }
    return wrap(bestDistance, this.totalLength)
  }
  private distanceToCarAhead(i: number): number {
    let best = this.totalLength
    for (let j = 0; j < this.count; j += 1) { if (j === i) continue; const gap = wrap(this.distances[j]! - this.distances[i]!, this.totalLength); if (gap <= 0.001) return 0; if (gap < best) best = gap }
    return best
  }
  private crosswalkAhead(carDistance: number, pedestrians: Float32Array, pedestrianCount: number): boolean {
    for (const crosswalk of this.crosswalks) {
      const ahead = wrap(crosswalk.distance - carDistance, this.totalLength)
      if (ahead > 0.02 && ahead <= 3 && this.pedestrianOn(crosswalk, pedestrians, pedestrianCount)) return true
    }
    return false
  }
  private pedestrianOn(crosswalk: Crosswalk, pedestrians: Float32Array, pedestrianCount: number): boolean {
    const limit = crosswalk.width * 0.5 + 0.4
    for (let i = 0; i < pedestrianCount; i += 1) if (segmentDistance(pedestrians[i * 2]!, pedestrians[i * 2 + 1]!, crosswalk.a[0], crosswalk.a[1], crosswalk.b[0], crosswalk.b[1]) <= limit) return true
    return false
  }
  private crossesDistance(from: number, to: number, target: number): boolean { const travel = to - from; if (travel < 0) return false; return (target > from && target <= to) || (to >= this.totalLength && target <= to - this.totalLength) }
  private cornerFactor(distanceAlong: number): number {
    if (this.road.loop.length < 3) return 1
    const d = wrap(distanceAlong, this.totalLength)
    for (let i = 0; i < this.road.loop.length; i += 1) { const corner = this.cumulative[i]!; const distanceToCorner = Math.min(wrap(corner - d, this.totalLength), wrap(d - corner, this.totalLength)); if (distanceToCorner < 0.55) return 0.62 }
    return 1
  }
}

