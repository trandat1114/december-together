/** DT-16a: deterministic fixed-step Santa flight, rooftop delivery, reindeer rigging, and sparkle pooling. */
import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { mulberry32 } from '../engine/math/random';
import { RIG, rigAmplitude } from './rig';

export interface Rooftop { x: number; z: number; roofY: number; chimney: [number, number, number] }
export interface SantaSpec { sleigh: number; reindeer: number; santa: number; sparkle: number; route: [number, number, number][]; rooftops: Rooftop[]; seed: number }
export type SantaState = 'flying' | 'descending' | 'delivering' | 'ascending';

type VisitPhase = 'toRoof' | 'walkOut' | 'sink' | 'wait' | 'rise' | 'walkBack' | 'sit' | 'toRoute';
interface Sparkle { entity: Entity; active: boolean; age: number; x: number; y: number; z: number; }

const FIXED_STEP = 1 / 60;
const TWO_PI = Math.PI * 2;
const ROUTE_SPEED = 4.5;
const REINDEER_COUNT = 8;
const SPARKLE_COUNT = 48;

function finite(value: number, fallback: number): number { return Number.isFinite(value) ? value : fallback }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)) }
function smoothstep(value: number): number { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t) }
function wrap(value: number, total: number): number { if (!(total > 1e-5)) return 0; const result = value % total; return result < 0 ? result + total : result }
function heading(dx: number, dz: number, fallback = 0): number { return Math.hypot(dx, dz) > 1e-5 ? Math.atan2(dx, dz) : fallback }

/** Deterministic Santa and sleigh flight. Meshes are supplied by the scene asset registry. */
export class SantaFlight {
  readonly entities: readonly Entity[]
  private readonly world: World
  private readonly c: CoreComponents
  private readonly spec: SantaSpec
  private readonly entityList: Entity[]
  private readonly reindeerEntities: Entity[]
  private readonly santaEntity: Entity
  private readonly sparkles: Sparkle[]
  private readonly random: () => number
  private readonly routeCumulative: Float64Array
  private readonly routeScratch = new Float64Array(6)
  private readonly from = new Float64Array(3)
  private readonly to = new Float64Array(3)
  private readonly santaPosition = new Float64Array(3)
  private routeDistance = 0
  private routeLength = 0
  private savedRouteDistance = 0
  private sleighX = 0
  private sleighY = 0
  private sleighZ = 0
  private sleighHeading = 0
  private gallopTime = 0
  private flightTime = 0
  private nextVisit = 50
  private sparkleTimer = 0
  private accumulator = 0
  private visitPhase: VisitPhase | null = null
  private visitTime = 0
  private visitDuration = 1
  private rooftop: Rooftop | null = null
  private santaHidden = false
  private currentState: SantaState = 'flying'
  private sleighInitialized = false

  constructor(world: World, c: CoreComponents, spec: SantaSpec) {
    this.world = world; this.c = c; this.spec = { ...spec, route: spec.route.slice(), rooftops: spec.rooftops.slice() }; this.random = mulberry32(spec.seed); this.entityList = []; this.reindeerEntities = []; this.sparkles = []
    this.routeCumulative = new Float64Array(this.spec.route.length + 1)
    for (let i = 0; i < this.spec.route.length; i += 1) { const a = this.spec.route[i]!; const b = this.spec.route[(i + 1) % Math.max(1, this.spec.route.length)] ?? a; this.routeLength += Math.hypot(b[0] - a[0], b[2] - a[2]); this.routeCumulative[i + 1] = this.routeLength }
    this.entityList.push(this.createEntity(spec.sleigh, 1, 0b11, false))
    for (let i = 0; i < REINDEER_COUNT; i += 1) { const reindeer = this.createEntity(spec.reindeer, 0.62, 0b11, true); this.reindeerEntities.push(reindeer); this.entityList.push(reindeer) }
    this.santaEntity = this.createEntity(spec.santa, 0.72, 0b11, true); this.entityList.push(this.santaEntity)
    for (let i = 0; i < SPARKLE_COUNT; i += 1) { const sparkle = this.createEntity(spec.sparkle, 0, 0, false); this.sparkles.push({ entity: sparkle, active: false, age: 0, x: 0, y: -100, z: 0 }); this.entityList.push(sparkle) }
    this.entities = this.entityList
    this.nextVisit = 50 + this.random() * 20
    this.setRouteSleigh()
    this.updateReindeer()
    this.updateSanta(0)
  }

  get state(): SantaState { return this.currentState }

  update(dt: number, time: number, reducedMotion: boolean): void {
    void time
    if (!(dt > 0) || !Number.isFinite(dt)) return
    this.accumulator += Math.min(dt, 0.25)
    let steps = 0
    while (this.accumulator >= FIXED_STEP && steps < 8) { this.fixedStep(reducedMotion); this.accumulator -= FIXED_STEP; steps += 1 }
  }

  /** [reindeer nose x/y/z, sleigh x/y/z]. */
  lights(out: Float32Array): void {
    const reindeer = entityIndex(this.reindeerEntities[0]!); const sleigh = entityIndex(this.entityList[0]!); const noseAngle = this.c.Transform.rotY[reindeer]!; out[0] = finite(this.c.Transform.x[reindeer]! + Math.sin(noseAngle) * 0.28, 0); out[1] = finite(this.c.Transform.y[reindeer]! + 0.08, 0); out[2] = finite(this.c.Transform.z[reindeer]! + Math.cos(noseAngle) * 0.28, 0); out[3] = finite(this.c.Transform.x[sleigh]!, 0); out[4] = finite(this.c.Transform.y[sleigh]!, 0); out[5] = finite(this.c.Transform.z[sleigh]!, 0)
  }

  private createEntity(mesh: number, scale: number, flags: number, rigged: boolean): Entity {
    const entity = this.world.create(); addComponent(this.c.Transform, entity, { x: 0, y: -100, z: 0, rotY: 0, scale }); addComponent(this.c.Renderable, entity, { mesh, flags, tint: 0xffffffff }); if (rigged) addComponent(this.c.Sway, entity, { amplitude: -0.0001, frequency: 1, phase: 0 }); return entity
  }

  private fixedStep(reducedMotion: boolean): void {
    const speedScale = reducedMotion ? 0.6 : 1; const travelSpeed = ROUTE_SPEED * speedScale; this.gallopTime += 9 * speedScale * FIXED_STEP
    if (this.currentState === 'flying') {
      this.routeDistance = wrap(this.routeDistance + travelSpeed * FIXED_STEP, this.routeLength); this.flightTime += FIXED_STEP; this.setRouteSleigh(speedScale)
      if (this.flightTime >= this.nextVisit && this.spec.rooftops.length > 0) this.beginVisit(travelSpeed)
    } else { this.updateVisit(travelSpeed); this.writeSleighTransform() }
    this.updateReindeer(); this.updateSanta(FIXED_STEP); this.updateSparkles(FIXED_STEP, reducedMotion)
  }

  private setRouteSleigh(speedScale = 1): void { this.sampleRoute(this.routeDistance, this.routeScratch); const desiredX = this.routeScratch[0]!; const desiredY = this.routeScratch[1]! + Math.sin(this.gallopTime * 0.65) * 0.25; const desiredZ = this.routeScratch[2]!; if (!this.sleighInitialized) { this.sleighX = desiredX; this.sleighY = desiredY; this.sleighZ = desiredZ; this.sleighInitialized = true } else { const dx = desiredX - this.sleighX; const dy = desiredY - this.sleighY; const dz = desiredZ - this.sleighZ; const length = Math.hypot(dx, dy, dz); const maxTravel = ROUTE_SPEED * speedScale * FIXED_STEP * 1.45; const fraction = length > maxTravel && length > 1e-5 ? maxTravel / length : 1; this.sleighX += dx * fraction; this.sleighY += dy * fraction; this.sleighZ += dz * fraction } this.sleighHeading = heading(this.routeScratch[3]!, this.routeScratch[4]!, this.sleighHeading); this.writeSleighTransform() }
  private writeSleighTransform(): void { const index = entityIndex(this.entityList[0]!); this.c.Transform.x[index] = finite(this.sleighX, 0); this.c.Transform.y[index] = finite(this.sleighY, 0); this.c.Transform.z[index] = finite(this.sleighZ, 0); this.c.Transform.rotY[index] = finite(this.sleighHeading, 0) }

  private beginVisit(travelSpeed: number): void {
    const index = Math.floor(this.random() * this.spec.rooftops.length); this.rooftop = this.spec.rooftops[index] ?? null; if (!this.rooftop) return
    this.savedRouteDistance = this.routeDistance; this.from[0] = this.sleighX; this.from[1] = this.sleighY; this.from[2] = this.sleighZ; this.to[0] = this.rooftop.chimney[0] + 0.7; this.to[1] = this.rooftop.roofY + 0.5; this.to[2] = this.rooftop.chimney[2]; this.visitTime = 0; this.visitDuration = Math.max(0.5, Math.hypot(this.to[0]! - this.from[0]!, this.to[1]! - this.from[1]!, this.to[2]! - this.from[2]!) / Math.max(0.1, travelSpeed)); this.visitPhase = 'toRoof'; this.currentState = 'descending'; this.flightTime = 0
  }

  private updateVisit(travelSpeed: number): void {
    const roof = this.rooftop; const phase = this.visitPhase; if (!roof || !phase) { this.currentState = 'flying'; return }
    if (phase === 'toRoof' || phase === 'toRoute') { this.visitTime += FIXED_STEP; const u = smoothstep(this.visitTime / this.visitDuration); const desiredX = this.from[0]! + (this.to[0]! - this.from[0]!) * u; const desiredY = this.from[1]! + (this.to[1]! - this.from[1]!) * u; const desiredZ = this.from[2]! + (this.to[2]! - this.from[2]!) * u; const arrived = this.moveSleigh(desiredX, desiredY, desiredZ, travelSpeed * FIXED_STEP * 1.45); this.sleighHeading = heading(this.to[0]! - this.from[0]!, this.to[2]! - this.from[2]!, this.sleighHeading); if (u >= 1 && arrived) { if (phase === 'toRoof') this.beginWalkOut(); else this.finishVisit(travelSpeed) }; return }
    if (phase === 'walkOut' || phase === 'walkBack') { this.visitTime += FIXED_STEP; const u = smoothstep(this.visitTime / this.visitDuration); const seat = this.seatPosition(); const chimney = roof.chimney; const out = phase === 'walkOut'; this.santaPosition[0] = out ? seat[0] + (chimney[0] - seat[0]) * u : chimney[0] + (seat[0] - chimney[0]) * u; this.santaPosition[1] = out ? seat[1] + (chimney[1] - seat[1]) * u : chimney[1] + (seat[1] - chimney[1]) * u; this.santaPosition[2] = out ? seat[2] + (chimney[2] - seat[2]) * u : chimney[2] + (seat[2] - chimney[2]) * u; if (u >= 1) { if (out) { this.visitPhase = 'sink'; this.visitTime = 0; this.visitDuration = 1.4; this.currentState = 'delivering' } else { this.visitPhase = 'sit'; this.visitTime = 0; this.visitDuration = 0.4 } }; return }
    if (phase === 'sink' || phase === 'rise') { this.visitTime += FIXED_STEP; const u = smoothstep(this.visitTime / this.visitDuration); this.santaPosition[0] = roof.chimney[0]; this.santaPosition[2] = roof.chimney[2]; this.santaPosition[1] = phase === 'sink' ? roof.chimney[1] - 1.3 * u : roof.chimney[1] - 1.3 * (1 - u); if (phase === 'sink' && u >= 1) { this.santaHidden = true; this.visitPhase = 'wait'; this.visitTime = 0; this.visitDuration = 4 }; if (phase === 'rise' && u >= 1) { this.santaHidden = false; this.visitPhase = 'walkBack'; this.visitTime = 0; this.visitDuration = Math.max(0.4, this.walkDuration()); this.currentState = 'ascending' }; return }
    if (phase === 'wait') { this.visitTime += FIXED_STEP; this.santaPosition[0] = roof.chimney[0]; this.santaPosition[1] = roof.chimney[1] - 1.3; this.santaPosition[2] = roof.chimney[2]; if (this.visitTime >= this.visitDuration) { this.santaHidden = false; this.visitPhase = 'rise'; this.visitTime = 0; this.visitDuration = 1.4; this.currentState = 'ascending' }; return }
    if (phase === 'sit') { this.visitTime += FIXED_STEP; const seat = this.seatPosition(); this.santaPosition[0] = seat[0]; this.santaPosition[1] = seat[1]; this.santaPosition[2] = seat[2]; if (this.visitTime >= this.visitDuration) { this.from[0] = this.sleighX; this.from[1] = this.sleighY; this.from[2] = this.sleighZ; this.sampleRoute(this.savedRouteDistance, this.routeScratch); this.to[0] = this.routeScratch[0]!; this.to[1] = this.routeScratch[1]! + Math.sin(this.gallopTime * 0.65) * 0.25; this.to[2] = this.routeScratch[2]!; this.visitTime = 0; this.visitDuration = Math.max(0.5, Math.hypot(this.to[0]! - this.from[0]!, this.to[1]! - this.from[1]!, this.to[2]! - this.from[2]!) / Math.max(0.1, travelSpeed)); this.visitPhase = 'toRoute' } }
  }

  private beginWalkOut(): void { const roof = this.rooftop!; const seat = this.seatPosition(); this.santaPosition[0] = seat[0]; this.santaPosition[1] = seat[1]; this.santaPosition[2] = seat[2]; this.visitPhase = 'walkOut'; this.visitTime = 0; this.visitDuration = Math.max(0.4, this.walkDuration()); }
  private finishVisit(travelSpeed: number): void { this.visitPhase = null; this.rooftop = null; this.santaHidden = false; this.currentState = 'flying'; this.routeDistance = this.savedRouteDistance; this.flightTime = 0; this.nextVisit = 50 + this.random() * 40; this.setRouteSleigh(); void travelSpeed }
  private moveSleigh(targetX: number, targetY: number, targetZ: number, maxTravel: number): boolean { const dx = targetX - this.sleighX; const dy = targetY - this.sleighY; const dz = targetZ - this.sleighZ; const length = Math.hypot(dx, dy, dz); if (length <= Math.max(1e-4, maxTravel)) { this.sleighX = targetX; this.sleighY = targetY; this.sleighZ = targetZ; return true } const fraction = maxTravel / length; this.sleighX += dx * fraction; this.sleighY += dy * fraction; this.sleighZ += dz * fraction; return false }
  private walkDuration(): number { const roof = this.rooftop; if (!roof) return 0.5; const seat = this.seatPosition(); return Math.hypot(roof.chimney[0] - seat[0], roof.chimney[1] - seat[1], roof.chimney[2] - seat[2]) / 1.1 }

  private seatPosition(): [number, number, number] { return [this.sleighX - Math.sin(this.sleighHeading) * 0.2, this.sleighY + 0.43, this.sleighZ - Math.cos(this.sleighHeading) * 0.2] }

  private updateReindeer(): void {
    const forwardX = Math.sin(this.sleighHeading); const forwardZ = Math.cos(this.sleighHeading); const rightX = Math.cos(this.sleighHeading); const rightZ = -Math.sin(this.sleighHeading)
    for (let i = 0; i < REINDEER_COUNT; i += 1) { const pair = Math.floor(i / 2); const side = i % 2 === 0 ? -0.38 : 0.38; const along = 2.1 + pair * 1.15; const index = entityIndex(this.reindeerEntities[i]!); this.c.Transform.x[index] = this.sleighX + forwardX * along + rightX * side; this.c.Transform.y[index] = this.sleighY + 0.12 + Math.sin(this.gallopTime * 2 + i * 0.7) * 0.06; this.c.Transform.z[index] = this.sleighZ + forwardZ * along + rightZ * side; this.c.Transform.rotY[index] = this.sleighHeading; this.c.Sway.amplitude[index] = rigAmplitude(RIG.WALK, 0.75); this.c.Sway.phase[index] = this.gallopTime + i * 0.43 }
  }

  private updateSanta(dt: number): void {
    const index = entityIndex(this.santaEntity); const phase = this.visitPhase; const visible = !this.santaHidden; this.c.Renderable.flags[index] = visible ? 0b11 : 0
    // riding: Santa sits on the seat (the transform is written below for every phase)
    if (!phase || phase === 'toRoof' || phase === 'toRoute') { const seat = this.seatPosition(); this.santaPosition[0] = seat[0]; this.santaPosition[1] = seat[1]; this.santaPosition[2] = seat[2]; this.setSantaPose(RIG.SIT, 0, dt) }
    else if (phase === 'walkOut' || phase === 'walkBack') { this.setSantaPose(RIG.WALK, 0.35, dt); }
    else if (phase === 'rise') this.setSantaPose(RIG.WAVE, 0.8, dt)
    else this.setSantaPose(RIG.SIT, 0, dt)
    this.c.Transform.x[index] = finite(this.santaPosition[0]!, 0); this.c.Transform.y[index] = finite(this.santaPosition[1]!, 0); this.c.Transform.z[index] = finite(this.santaPosition[2]!, 0); this.c.Transform.rotY[index] = this.sleighHeading
  }

  private setSantaPose(mode: number, value: number, dt: number): void { const index = entityIndex(this.santaEntity); const phase = this.c.Sway.phase[index]! + (mode === RIG.SIT ? 1.1 : mode === RIG.WAVE ? 3 : 5) * dt; this.c.Sway.phase[index] = wrap(phase, TWO_PI); this.c.Sway.amplitude[index] = rigAmplitude(mode as typeof RIG[keyof typeof RIG], value) }

  private updateSparkles(dt: number, reducedMotion: boolean): void {
    for (const sparkle of this.sparkles) { if (!sparkle.active) continue; sparkle.age += dt; const u = clamp(sparkle.age / 1.4, 0, 1); const index = entityIndex(sparkle.entity); sparkle.y -= 0.3 * dt; this.c.Transform.x[index] = sparkle.x; this.c.Transform.y[index] = sparkle.y; this.c.Transform.z[index] = sparkle.z; this.c.Transform.scale[index] = 0.14 * (1 - u); if (u >= 1) { sparkle.active = false; this.c.Renderable.flags[index] = 0; this.c.Transform.scale[index] = 0 } }
    if (this.currentState === 'delivering') return
    this.sparkleTimer -= dt; const interval = reducedMotion ? 0.12 : 0.04; if (this.sparkleTimer > 0) return; this.sparkleTimer += interval; const sparkle = this.sparkles.find((candidate) => !candidate.active); if (!sparkle) return
    const index = entityIndex(sparkle.entity); const forwardX = Math.sin(this.sleighHeading); const forwardZ = Math.cos(this.sleighHeading); const jitter = (this.random() - 0.5) * 0.22; sparkle.active = true; sparkle.age = 0; sparkle.x = this.sleighX - forwardX * 0.55 + jitter; sparkle.y = this.sleighY - 0.08; sparkle.z = this.sleighZ - forwardZ * 0.55 + jitter; this.c.Transform.x[index] = sparkle.x; this.c.Transform.y[index] = sparkle.y; this.c.Transform.z[index] = sparkle.z; this.c.Transform.scale[index] = 0.14; this.c.Renderable.flags[index] = 0b11
  }

  private sampleRoute(distanceAlong: number, out: Float64Array): void {
    const points = this.spec.route; if (points.length === 0 || !(this.routeLength > 1e-5)) { out[0] = 0; out[1] = 2; out[2] = 0; out[3] = 0; out[4] = 1; return }
    const d = wrap(distanceAlong, this.routeLength); let segment = 0; while (segment + 1 < this.routeCumulative.length && this.routeCumulative[segment + 1]! <= d) segment += 1; const p1Index = segment % points.length; const p2Index = (segment + 1) % points.length; const p0 = points[(segment - 1 + points.length) % points.length]!; const p1 = points[p1Index]!; const p2 = points[p2Index]!; const p3 = points[(segment + 2) % points.length]!; const length = Math.max(1e-5, this.routeCumulative[segment + 1]! - this.routeCumulative[segment]!); const t = clamp((d - this.routeCumulative[segment]!) / length, 0, 1); const t2 = t * t; const t3 = t2 * t
    const cubic = (a: number, b: number, c: number, e: number): number => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - e) * t2 + (-a + 3 * b - 3 * c + e) * t3)
    const tangent = (a: number, b: number, c: number, e: number): number => 0.5 * ((-a + c) + 2 * (2 * a - 5 * b + 4 * c - e) * t + 3 * (-a + 3 * b - 3 * c + e) * t2)
    out[0] = cubic(p0[0], p1[0], p2[0], p3[0]); out[1] = cubic(p0[1], p1[1], p2[1], p3[1]); out[2] = cubic(p0[2], p1[2], p2[2], p3[2]); const tx = tangent(p0[0], p1[0], p2[0], p3[0]); const tz = tangent(p0[2], p1[2], p2[2], p3[2]); const magnitude = Math.max(1e-5, Math.hypot(tx, tz)); out[3] = tx / magnitude; out[4] = tz / magnitude
  }
}
