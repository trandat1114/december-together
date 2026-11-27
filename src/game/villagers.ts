/** DT-16a: pedestrian safety, displacement-driven poses, snowball throws, and optional traffic hooks. */
import { mulberry32 } from '../engine/math/random';
import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { RIG, rigAmplitude } from './rig';
import { findPath } from './pathfind';

export interface NavNode { id: string; x: number; z: number; dwell?: [number, number]; face?: [number, number]; social?: boolean }
export interface NavGraph { nodes: NavNode[]; edges: [string, string][] }
export interface Seat { x: number; z: number; rotY: number; seatY: number }
export interface ShopSpot { id: string; x: number; z: number; face: [number, number] }
export interface Town {
  graph: NavGraph;
  nodeFor: Record<string, string>;
  seats: Seat[];
  stall: { queue: [number, number][]; face: [number, number]; vendor: [number, number] };
  fire: { x: number; z: number; radius: number };
  carol: { x: number; z: number; face: [number, number]; spacing: number };
  snowball: { teamA: [number, number]; teamB: [number, number] };
  pond: { cx: number; cz: number; rx: number; rz: number };
  shops: ShopSpot[];
  /** Optional collision/navigation hooks supplied by the authored town. */
  walkable?: (x: number, z: number) => boolean;
  crossing?: (a: string, b: string) => boolean;
  blocked?: (x: number, z: number) => boolean;
}
export interface Person { mesh: number; scale: number; seed: number; kind: 'adult' | 'child' }
export interface VillageCast { wanderers: Person[]; carolers: Person[]; snowballKids: Person[]; skaters: Person[]; vendor: Person | null }

// Compatibility types allow the concurrently-integrated firstSnow.ts to compile.
export type VillagerRole =
  | { kind: 'stroller'; start: string }
  | { kind: 'child'; center: [number, number]; radius: number }
  | { kind: 'skater'; center: [number, number]; radii: [number, number] }
  | { kind: 'idler'; at: [number, number]; face: [number, number] };
export interface VillagerSpec { mesh: number; role: VillagerRole; scale?: number; seed: number }

interface Props { snowball: number; cup: number }
interface ChatGroup { members: number[]; node: number; centerX: number; centerZ: number; radius: number; started: boolean; time: number; duration: number }
interface Projectile { entity: Entity; active: boolean; owner: number; age: number; duration: number; sx: number; sy: number; sz: number; tx: number; ty: number; tz: number }

const TWO_PI = Math.PI * 2;
const EPSILON = 1e-5;
const STANDING = 1e-4;
const TURN_RATE = 3.5;
const ACCELERATION = 1.5;
const WALK_SPEED = 0.62;
const CHILD_SPEED = 0.95;
const MAX_STEP_SWING = 0.4498;
const MIN_WALK_SPEED = 0.03;
const CROSSING_CURB_DISTANCE = 0.35;

const enum Activity { STROLL, PAIR, CHAT, COCOA, HOLD, SIT, BENCH, SHOP, FIRE, CAROL, SNOWBALL, SKATE, VENDOR }
const enum PairPhase { MEET, WALK }

function finite(value: number, fallback: number): number { return Number.isFinite(value) ? value : fallback }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)) }
function range(random: () => number, a: number, b: number): number { return a + (b - a) * random() }
function approach(current: number, target: number, delta: number): number {
  return current < target ? Math.min(target, current + delta) : Math.max(target, current - delta)
}
function angleDelta(value: number): number { return Math.atan2(Math.sin(value), Math.cos(value)) }
function turnToward(current: number, target: number, maxDelta: number): number {
  const delta = angleDelta(target - current)
  return Math.abs(delta) <= maxDelta ? target : current + Math.sign(delta) * maxDelta
}
function wrap(value: number): number { const result = value % TWO_PI; return result < 0 ? result + TWO_PI : result }
function heading(dx: number, dz: number, fallback = 0): number { return Math.hypot(dx, dz) > EPSILON ? Math.atan2(dx, dz) : fallback }
function distance(ax: number, az: number, bx: number, bz: number): number { return Math.hypot(ax - bx, az - bz) }
function activityName(activity: number): string {
  switch (activity) {
    case Activity.STROLL: return 'stroll'
    case Activity.PAIR: return 'pairStroll'
    case Activity.CHAT: return 'chat'
    case Activity.COCOA: return 'cocoa'
    case Activity.HOLD: return 'hold'
    case Activity.SIT: return 'sit'
    case Activity.BENCH: return 'bench'
    case Activity.SHOP: return 'windowShop'
    case Activity.FIRE: return 'fire'
    case Activity.CAROL: return 'carol'
    case Activity.SNOWBALL: return 'snowball'
    case Activity.SKATE: return 'skate'
    case Activity.VENDOR: return 'vendor'
    default: return 'idle'
  }
}
function normalizeTown(town: Town): Town {
  const graph = town.graph ?? { nodes: [], edges: [] }
  const first = graph.nodes[0]
  const fallback: [number, number] = first ? [first.x, first.z] : [0, 0]
  return {
    graph, nodeFor: town.nodeFor ?? {}, seats: town.seats ?? [],
    stall: town.stall ?? { queue: [fallback], face: [0, 1], vendor: fallback },
    fire: town.fire ?? { x: fallback[0], z: fallback[1], radius: 1 },
    carol: town.carol ?? { x: fallback[0], z: fallback[1], face: [0, 1], spacing: 0.7 },
    snowball: town.snowball ?? { teamA: fallback, teamB: fallback },
    pond: town.pond ?? { cx: fallback[0], cz: fallback[1], rx: 1, rz: 1 }, shops: town.shops ?? [],
    walkable: town.walkable, crossing: town.crossing, blocked: town.blocked,
  }
}

function legacyTown(graph: NavGraph): Town {
  const first = graph.nodes[0]
  const p: [number, number] = first ? [first.x, first.z] : [0, 0]
  const nodeFor: Record<string, string> = {}
  for (const node of graph.nodes) nodeFor[node.id] = node.id
  return {
    graph, nodeFor, seats: [],
    stall: { queue: [p], face: [p[0], p[1] + 1], vendor: p },
    fire: { x: p[0], z: p[1], radius: 0.8 }, carol: { x: p[0], z: p[1], face: [0, 1], spacing: 0.7 },
    snowball: { teamA: p, teamB: p }, pond: { cx: p[0], cz: p[1], rx: 1, rz: 1 }, shops: [],
  }
}
function legacyCast(specs: VillagerSpec[]): VillageCast {
  const wanderers: Person[] = []; const snowballKids: Person[] = []; const skaters: Person[] = []
  for (const spec of specs) {
    const kind: Person['kind'] = spec.role.kind === 'child' || spec.role.kind === 'skater' ? 'child' : 'adult'
    const person: Person = { mesh: spec.mesh, scale: spec.scale ?? (kind === 'child' ? 0.5 : 1), seed: spec.seed, kind }
    if (spec.role.kind === 'child') snowballKids.push(person)
    else if (spec.role.kind === 'skater') skaters.push(person)
    else wanderers.push(person)
  }
  return { wanderers, carolers: [], snowballKids, skaters, vendor: null }
}

/** Art-directed, deterministic village life. */
export class Villagers {
  readonly entities: readonly Entity[]
  private readonly world: World; private readonly c: CoreComponents; private readonly ground: (x: number, z: number) => number
  private readonly town: Town; private readonly cast: VillageCast; private readonly props: Props; private readonly legacyRoles: VillagerRole[] | null
  private readonly entityList: Entity[]; private readonly people: Person[]; private readonly count: number
  private readonly wandererCount: number; private readonly carolerStart: number; private readonly snowballStart: number
  private readonly skaterStart: number; private readonly vendorIndex: number
  private readonly random: Array<() => number>; private readonly activity: Uint8Array; private readonly mode: Uint8Array
  private readonly activityTime: Float32Array; private readonly activityElapsed: Float32Array; private readonly speed: Float32Array; private readonly baseSpeed: Float32Array
  private readonly targetX: Float32Array; private readonly targetZ: Float32Array; private readonly targetNode: Int32Array; private readonly routeDestinationNode: Int32Array
  private readonly currentNode: Int32Array; private readonly routeCursor: Int32Array; private readonly routes: Array<number[] | null>; private readonly scale: Float32Array
  private readonly lastX: Float32Array; private readonly lastZ: Float32Array; private readonly crossingStarted: Uint8Array
  private readonly partner: Int32Array; private readonly pairLeader: Int32Array; private readonly pairPhase: Uint8Array; private readonly pairStop: Float32Array; private readonly pairNextStop: Float32Array; private readonly pairSide: Float32Array
  private readonly chatGroup: Int32Array; private readonly chatSlot: Int32Array; private readonly seat: Int32Array; private readonly queueSlot: Int32Array; private readonly fireSlot: Int32Array
  private readonly chatGroups = new Map<number, ChatGroup>(); private readonly seatOwner: Int32Array; private readonly queueOwner: Int32Array; private readonly fireOwner: Int32Array
  private readonly cups: Array<Entity | null>; private readonly projectiles: Projectile[]; private readonly waveTime: Float32Array
  private readonly childTeam: Int8Array; private readonly childDelay: Float32Array; private readonly throwElapsed: Float32Array; private readonly throwTarget: Int32Array; private readonly throwReleased: Uint8Array; private readonly runX: Float32Array; private readonly runZ: Float32Array
  private readonly skateAngle: Float32Array; private readonly skateDirection: Int8Array; private readonly skateSpeed: Float32Array; private readonly skateTargetSpeed: Float32Array; private readonly skatePause: Float32Array; private readonly skateCycle: Float32Array; private readonly phase: Float32Array
  private readonly nodeIndex = new Map<string, number>(); private nextChatId = 1
  private trafficXZ: Float32Array | null = null; private trafficHeading: Float32Array | null = null; private trafficCount = 0

  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, town: Town, cast: VillageCast, props: Props)
  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, graph: NavGraph, specs: VillagerSpec[])
  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, townOrGraph: Town | NavGraph, castOrSpecs: VillageCast | VillagerSpec[], props: Props = { snowball: 0, cup: 0 }) {
    this.world = world; this.c = c; this.ground = ground
    const legacy = Array.isArray(castOrSpecs)
    this.town = normalizeTown(legacy ? legacyTown(townOrGraph as NavGraph) : townOrGraph as Town)
    this.cast = legacy ? legacyCast(castOrSpecs as VillagerSpec[]) : castOrSpecs as VillageCast
    const legacySpecs = legacy ? castOrSpecs as VillagerSpec[] : null
    this.legacyRoles = legacySpecs ? [...legacySpecs.filter((spec) => spec.role.kind === 'stroller' || spec.role.kind === 'idler'), ...legacySpecs.filter((spec) => spec.role.kind === 'child'), ...legacySpecs.filter((spec) => spec.role.kind === 'skater')].map((spec) => spec.role) : null
    this.props = props
    this.people = [...this.cast.wanderers, ...this.cast.carolers, ...this.cast.snowballKids, ...this.cast.skaters]
    if (this.cast.vendor) this.people.push(this.cast.vendor)
    this.count = this.people.length; this.wandererCount = this.cast.wanderers.length; this.carolerStart = this.wandererCount
    this.snowballStart = this.carolerStart + this.cast.carolers.length; this.skaterStart = this.snowballStart + this.cast.snowballKids.length
    this.vendorIndex = this.cast.vendor ? this.skaterStart + this.cast.skaters.length : -1
    this.entityList = new Array<Entity>(this.count); this.entities = this.entityList
    for (let i = 0; i < this.town.graph.nodes.length; i += 1) this.nodeIndex.set(this.town.graph.nodes[i]!.id, i)
    this.random = new Array<() => number>(this.count); this.activity = new Uint8Array(this.count); this.mode = new Uint8Array(this.count)
    this.activityTime = new Float32Array(this.count); this.activityElapsed = new Float32Array(this.count); this.speed = new Float32Array(this.count); this.baseSpeed = new Float32Array(this.count)
    this.targetX = new Float32Array(this.count); this.targetZ = new Float32Array(this.count); this.targetNode = new Int32Array(this.count); this.routeDestinationNode = new Int32Array(this.count)
    this.currentNode = new Int32Array(this.count); this.routeCursor = new Int32Array(this.count); this.routes = new Array<number[] | null>(this.count).fill(null); this.scale = new Float32Array(this.count)
    this.lastX = new Float32Array(this.count); this.lastZ = new Float32Array(this.count); this.crossingStarted = new Uint8Array(this.count)
    this.partner = new Int32Array(this.count); this.pairLeader = new Int32Array(this.count); this.pairPhase = new Uint8Array(this.count); this.pairStop = new Float32Array(this.count); this.pairNextStop = new Float32Array(this.count); this.pairSide = new Float32Array(this.count)
    this.chatGroup = new Int32Array(this.count); this.chatSlot = new Int32Array(this.count); this.seat = new Int32Array(this.count); this.queueSlot = new Int32Array(this.count); this.fireSlot = new Int32Array(this.count)
    this.seatOwner = new Int32Array(this.town.seats.length); this.queueOwner = new Int32Array(this.town.stall.queue.length); this.fireOwner = new Int32Array(12)
    this.seatOwner.fill(-1); this.queueOwner.fill(-1); this.fireOwner.fill(-1); this.partner.fill(-1); this.pairLeader.fill(-1); this.chatGroup.fill(-1); this.chatSlot.fill(-1); this.seat.fill(-1); this.queueSlot.fill(-1); this.fireSlot.fill(-1); this.currentNode.fill(-1); this.targetNode.fill(-1); this.routeDestinationNode.fill(-1)
    this.cups = new Array<Entity | null>(this.count).fill(null); this.waveTime = new Float32Array(this.count); this.childTeam = new Int8Array(this.count); this.childDelay = new Float32Array(this.count); this.throwElapsed = new Float32Array(this.count); this.throwTarget = new Int32Array(this.count); this.throwReleased = new Uint8Array(this.count); this.runX = new Float32Array(this.count); this.runZ = new Float32Array(this.count)
    this.throwTarget.fill(-1); this.skateAngle = new Float32Array(this.count); this.skateDirection = new Int8Array(this.count); this.skateSpeed = new Float32Array(this.count); this.skateTargetSpeed = new Float32Array(this.count); this.skatePause = new Float32Array(this.count); this.skateCycle = new Float32Array(this.count); this.phase = new Float32Array(this.count); this.projectiles = []
    for (let i = 0; i < this.count; i += 1) this.createPerson(i)
    const projectileCount = this.cast.snowballKids.length > 0 ? this.cast.snowballKids.length : 0
    for (let i = 0; i < Math.min(projectileCount, Math.max(0, this.world.capacity - this.world.aliveCount)); i += 1) this.createProjectile()
    for (let i = 0; i < this.wandererCount; i += 1) this.startStroll(i)
  }

  update(dt: number, time: number, reducedMotion: boolean): void {
    void time; if (!(dt > 0) || !Number.isFinite(dt)) return
    const steps = Math.max(1, Math.min(8, Math.round(dt * 60)))
    for (let step = 0; step < steps; step += 1) this.step(1 / 60, reducedMotion)
  }
  positions(out: Float32Array): number {
    for (let i = 0; i < this.count; i += 1) { const index = entityIndex(this.entityList[i]!); out[i * 2] = finite(this.c.Transform.x[index]!, 0); out[i * 2 + 1] = finite(this.c.Transform.z[index]!, 0) }
    return this.count
  }
  /** Supplies the current vehicle positions/headings used for curb waits. */
  setTraffic(xz: Float32Array, headingValues: Float32Array, count: number): void {
    this.trafficXZ = xz; this.trafficHeading = headingValues; this.trafficCount = Math.max(0, Math.min(count | 0, Math.min(Math.floor(xz.length / 2), headingValues.length)))
  }
  debug(i: number): { activity: string; mode: number } { return i >= 0 && i < this.count ? { activity: activityName(this.activity[i]!), mode: this.mode[i]! } : { activity: 'idle', mode: RIG.WALK } }

  private createPerson(i: number): void {
    const person = this.people[i]!; const random = mulberry32(person.seed); this.random[i] = random; this.scale[i] = finite(person.scale, person.kind === 'child' ? 0.5 : 0.72); this.baseSpeed[i] = person.kind === 'child' ? CHILD_SPEED : WALK_SPEED
    const entity = this.world.create(); this.entityList[i] = entity; let x = 0; let z = 0; let rotY = 0
    const legacyRole = this.legacyRoles?.[i]
    if (legacyRole?.kind === 'child') { this.skateAngle[i] = random() * TWO_PI; this.skateDirection[i] = random() < 0.5 ? -1 : 1; const radius = Math.max(0, finite(legacyRole.radius, 0)); x = legacyRole.center[0] + Math.cos(this.skateAngle[i]!) * radius; z = legacyRole.center[1] + Math.sin(this.skateAngle[i]!) * radius; rotY = heading(-Math.sin(this.skateAngle[i]!) * this.skateDirection[i]!, Math.cos(this.skateAngle[i]!) * this.skateDirection[i]!) }
    else if (legacyRole?.kind === 'skater') { this.skateAngle[i] = random() * TWO_PI; this.skateDirection[i] = random() < 0.5 ? -1 : 1; const rx = Math.max(0, finite(legacyRole.radii[0], 0)); const rz = Math.max(0, finite(legacyRole.radii[1], 0)); x = legacyRole.center[0] + Math.cos(this.skateAngle[i]!) * rx; z = legacyRole.center[1] + Math.sin(this.skateAngle[i]!) * rz; rotY = heading(-rx * Math.sin(this.skateAngle[i]!) * this.skateDirection[i]!, rz * Math.cos(this.skateAngle[i]!) * this.skateDirection[i]!) }
    else if (legacyRole?.kind === 'idler') { x = legacyRole.at[0]; z = legacyRole.at[1]; rotY = heading(legacyRole.face[0] - x, legacyRole.face[1] - z) }
    else if (i < this.wandererCount) { const node = this.pickNode(random); this.currentNode[i] = node; x = this.nodeX(node); z = this.nodeZ(node) }
    else if (i < this.snowballStart) { const slot = i - this.carolerStart; const count = Math.max(1, this.cast.carolers.length); const tangent = this.carolTangent(); const offset = (slot - (count - 1) * 0.5) * finite(this.town.carol.spacing, 0.7); x = this.town.carol.x + tangent[0] * offset; z = this.town.carol.z + tangent[1] * offset; rotY = this.carolHeading(); this.activity[i] = Activity.CAROL; this.activityTime[i] = range(random, 40, 60) }
    else if (i < this.skaterStart) { const slot = i - this.snowballStart; const center = slot % 2 === 0 ? this.town.snowball.teamA : this.town.snowball.teamB; this.childTeam[i] = slot % 2 === 0 ? 0 : 1; x = center[0] + range(random, -0.45, 0.45); z = center[1] + range(random, -0.45, 0.45); this.runX[i] = x; this.runZ[i] = z; this.pickRunTarget(i); rotY = this.faceTeam(i, x, z); this.activity[i] = Activity.SNOWBALL; this.childDelay[i] = range(random, 0.2, 0.8) }
    else if (i < this.vendorIndex || this.vendorIndex < 0) { const rx = Math.max(0, finite(this.town.pond.rx, 1)); const rz = Math.max(0, finite(this.town.pond.rz, 1)); this.skateAngle[i] = random() * TWO_PI; this.skateDirection[i] = random() < 0.5 ? -1 : 1; this.skateTargetSpeed[i] = range(random, 0.42, 0.72); this.skateSpeed[i] = this.skateTargetSpeed[i]!; this.skateCycle[i] = range(random, 4, 9); x = this.town.pond.cx + Math.cos(this.skateAngle[i]!) * rx; z = this.town.pond.cz + Math.sin(this.skateAngle[i]!) * rz; rotY = this.ellipseHeading(this.skateAngle[i]!, this.skateDirection[i]!); this.activity[i] = Activity.SKATE }
    else { x = this.town.stall.vendor[0]; z = this.town.stall.vendor[1]; rotY = heading(this.town.stall.face[0] - x, this.town.stall.face[1] - z); this.activity[i] = Activity.VENDOR }
    addComponent(this.c.Transform, entity, { x, y: finite(this.ground(x, z), 0), z, rotY, scale: this.scale[i]! }); addComponent(this.c.Renderable, entity, { mesh: person.mesh, flags: 0b11, tint: 0xffffffff }); addComponent(this.c.Sway, entity, { amplitude: -STANDING, frequency: 1, phase: random() * TWO_PI }); this.phase[i] = this.c.Sway.phase[entityIndex(entity)]!; this.lastX[i] = x; this.lastZ[i] = z
    if (i < this.wandererCount) { const cup = this.world.create(); this.cups[i] = cup; addComponent(this.c.Transform, cup, { x, y: -100, z, rotY: 0, scale: this.scale[i]! }); addComponent(this.c.Renderable, cup, { mesh: this.props.cup, flags: 0, tint: 0xffffffff }) }
  }
  private createProjectile(): void { const entity = this.world.create(); addComponent(this.c.Transform, entity, { x: 0, y: -100, z: 0, rotY: 0, scale: 1 }); addComponent(this.c.Renderable, entity, { mesh: this.props.snowball, flags: 0, tint: 0xffffffff }); this.projectiles.push({ entity, active: false, owner: -1, age: 0, duration: 1, sx: 0, sy: 0, sz: 0, tx: 0, ty: 0, tz: 0 }) }
  private step(dt: number, reducedMotion: boolean): void { for (let i = 0; i < this.count; i += 1) { const role = this.legacyRoles?.[i]; if (role?.kind === 'child' || role?.kind === 'skater') this.updateLegacyMotion(i, role, dt, reducedMotion); else if (role?.kind === 'stroller') this.updateLegacyStroller(i, dt, reducedMotion); else if (i < this.wandererCount) this.updateWanderer(i, dt, reducedMotion) } for (let i = this.carolerStart; i < this.snowballStart; i += 1) if (!this.legacyRoles) this.updateCarol(i, dt); for (let i = this.snowballStart; i < this.skaterStart; i += 1) if (!this.legacyRoles) this.updateSnowballKid(i, dt, reducedMotion); const skaterEnd = this.vendorIndex >= 0 ? this.vendorIndex : this.count; for (let i = this.skaterStart; i < skaterEnd; i += 1) if (!this.legacyRoles) this.updateSkater(i, dt, reducedMotion); if (this.vendorIndex >= 0) this.updateVendor(this.vendorIndex, dt); this.updateProjectiles(dt); this.applySeparation(); this.enforceWalkable(); for (let i = 0; i < this.wandererCount; i += 1) this.updateCup(i); for (let i = 0; i < this.count; i += 1) this.writeGround(i); this.finalizeStep(dt) }

  private startNext(i: number): void {
    this.releaseResources(i); if (this.legacyRoles?.[i]?.kind === 'stroller') { this.startStroll(i); return } const random = this.random[i]!; const choices: [number, number][] = [[Activity.STROLL, 2.8], [Activity.PAIR, 1.8], [Activity.CHAT, 1.2], [Activity.COCOA, 1.35], [Activity.BENCH, 1.2], [Activity.SHOP, 1], [Activity.FIRE, 0.9]]; let pick = random() * choices.reduce((sum, choice) => sum + choice[1], 0)
    for (const [activity, weight] of choices) { pick -= weight; if (pick > 0) continue; if (activity === Activity.PAIR && this.startPair(i)) return; if (activity === Activity.CHAT && this.startChat(i)) return; if (activity === Activity.COCOA && this.startCocoa(i)) return; if (activity === Activity.BENCH && this.startBench(i)) return; if (activity === Activity.SHOP && this.startShop(i)) return; if (activity === Activity.FIRE && this.startFire(i)) return; break }
    this.startStroll(i)
  }
  private startStroll(i: number): void { this.activity[i] = Activity.STROLL; this.activityElapsed[i] = 0; this.activityTime[i] = range(this.random[i]!, 4, 10); const node = this.randomNodeOther(i); this.setRouteToNode(i, node); this.targetX[i] = this.nodeX(node); this.targetZ[i] = this.nodeZ(node) }
  private startPair(i: number): boolean {
    if (this.town.graph.nodes.length < 2 || this.partner[i]! >= 0) return false; let other = -1; for (let j = i + 1; j < this.wandererCount; j += 1) if (this.activity[j] === Activity.STROLL && this.partner[j]! < 0) { other = j; break }
    if (other < 0) return false; const meeting = this.randomNodeOther(i); let destination = this.randomNodeOther(i); if (destination === meeting && this.town.graph.nodes.length > 1) destination = (meeting + 1) % this.town.graph.nodes.length
    for (const member of [i, other]) { this.releaseResources(member); this.activity[member] = Activity.PAIR; this.activityElapsed[member] = 0; this.activityTime[member] = range(this.random[member]!, 25, 50); this.partner[member] = member === i ? other : i; this.pairLeader[member] = i; this.pairPhase[member] = PairPhase.MEET; this.pairStop[member] = 0; this.pairNextStop[member] = range(this.random[member]!, 3, 6); this.pairSide[member] = member === i ? 0 : ((other & 1) === 0 ? 1 : -1); this.targetNode[member] = meeting; this.setRouteToNode(member, meeting); this.targetX[member] = this.nodeX(meeting); this.targetZ[member] = this.nodeZ(meeting); this.routeDestinationNode[member] = destination }
    return true
  }
  private startChat(i: number): boolean {
    if (this.town.graph.nodes.length === 0 || this.partner[i]! >= 0) return false; const members = [i]; for (let j = 0; j < this.wandererCount && members.length < 3; j += 1) if (j !== i && this.activity[j] === Activity.STROLL && this.partner[j]! < 0) members.push(j); if (members.length < 2) return false
    const node = this.randomSocialNode(i); if (node < 0) return false; const radius = this.chatRadius(node, members.length); const chat: ChatGroup = { members, node, centerX: this.nodeX(node), centerZ: this.nodeZ(node), radius, started: false, time: 0, duration: range(this.random[i]!, 15, 30) }; const id = this.nextChatId++; this.chatGroups.set(id, chat)
    for (let slot = 0; slot < members.length; slot += 1) { const member = members[slot]!; this.releaseResources(member); this.activity[member] = Activity.CHAT; this.activityElapsed[member] = 0; this.activityTime[member] = chat.duration; this.chatGroup[member] = id; this.chatSlot[member] = slot; this.targetNode[member] = node; this.setRouteToNode(member, node); const a = TWO_PI * slot / members.length; this.targetX[member] = chat.centerX + Math.cos(a) * radius; this.targetZ[member] = chat.centerZ + Math.sin(a) * radius }
    return true
  }
  private startCocoa(i: number): boolean { let slot = -1; for (let q = 0; q < this.queueOwner.length; q += 1) if (this.queueOwner[q]! < 0) { slot = q; break } if (slot < 0 || this.town.stall.queue.length === 0) return false; this.queueOwner[slot] = i; this.queueSlot[i] = slot; this.activity[i] = Activity.COCOA; this.activityElapsed[i] = 0; this.activityTime[i] = range(this.random[i]!, 2, 3); this.setRouteToPoi(i, 'stall'); return true }
  private startBench(i: number): boolean { const slot = this.reserveSeat(i); if (slot < 0) return false; const seat = this.town.seats[slot]!; this.activity[i] = Activity.BENCH; this.activityElapsed[i] = 0; this.activityTime[i] = range(this.random[i]!, 15, 35); this.targetX[i] = seat.x; this.targetZ[i] = seat.z; this.targetNode[i] = this.nodeForKey(`seat:${slot}`); this.setRouteToNode(i, this.targetNode[i]!); return true }
  private startShop(i: number): boolean { if (this.town.shops.length === 0) return false; const shop = this.town.shops[Math.floor(this.random[i]!() * this.town.shops.length)]!; this.activity[i] = Activity.SHOP; this.activityElapsed[i] = 0; this.activityTime[i] = range(this.random[i]!, 6, 12); this.targetX[i] = shop.x; this.targetZ[i] = shop.z; this.targetNode[i] = this.nodeForKey(`shop:${shop.id}`); this.setRouteToNode(i, this.targetNode[i]!); return true }
  private startFire(i: number): boolean { let slot = -1; for (let f = 0; f < this.fireOwner.length; f += 1) if (this.fireOwner[f]! < 0) { slot = f; break } if (slot < 0) return false; this.fireOwner[slot] = i; this.fireSlot[i] = slot; const angle = TWO_PI * slot / this.fireOwner.length; const radius = Math.max(0, finite(this.town.fire.radius, 0.8)) + range(this.random[i]!, -0.15, 0.15); this.activity[i] = Activity.FIRE; this.activityElapsed[i] = 0; this.activityTime[i] = range(this.random[i]!, 10, 20); this.targetX[i] = this.town.fire.x + Math.cos(angle) * radius; this.targetZ[i] = this.town.fire.z + Math.sin(angle) * radius; this.setRouteToPoi(i, 'fire'); return true }

  private updateWanderer(i: number, dt: number, reducedMotion: boolean): void {
    this.activityElapsed[i] = this.activityElapsed[i]! + dt; const activity = this.activity[i]!
    if (activity === Activity.STROLL) { const arrived = this.moveOnRoute(i, dt, reducedMotion ? 0.6 : 1); if (arrived) { this.activityTime[i] = this.activityTime[i]! - dt; this.faceNodeOrForward(i); if (this.activityTime[i]! <= 0) this.startNext(i) } this.pose(i, RIG.WALK, this.moving(i) ? 0.45 : 0, this.moving(i) ? this.speed[i]! * 5 : 0.35, dt) }
    else if (activity === Activity.PAIR) this.updatePair(i, dt, reducedMotion)
    else if (activity === Activity.CHAT) this.updateChat(i, dt, reducedMotion)
    else if (activity === Activity.COCOA) this.updateCocoaQueue(i, dt, reducedMotion)
    else if (activity === Activity.HOLD) this.updateHold(i, dt, reducedMotion)
    else if (activity === Activity.SIT) this.updateSit(i, dt)
    else if (activity === Activity.BENCH) this.updateBench(i, dt)
    else if (activity === Activity.SHOP) this.updateShop(i, dt)
    else if (activity === Activity.FIRE) this.updateFire(i, dt)
  }
  private updateLegacyMotion(i: number, role: VillagerRole, dt: number, reducedMotion: boolean): void {
    const randomScale = reducedMotion ? 0.6 : 1
    if (role.kind === 'child') {
      const radius = Math.max(EPSILON, finite(role.radius, 0));
      this.skateAngle[i] = wrap(this.skateAngle[i]! + this.skateDirection[i]! * CHILD_SPEED * randomScale / radius * dt)
      this.setPosition(i, role.center[0] + Math.cos(this.skateAngle[i]!) * radius, role.center[1] + Math.sin(this.skateAngle[i]!) * radius)
      const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(-Math.sin(this.skateAngle[i]!) * this.skateDirection[i]!, Math.cos(this.skateAngle[i]!) * this.skateDirection[i]!), TURN_RATE * dt)
      this.pose(i, RIG.WALK, reducedMotion ? 0.36 : 0.4498, CHILD_SPEED * 5, dt)
    } else if (role.kind === 'skater') {
      const rx = Math.max(EPSILON, finite(role.radii[0], 0)); const rz = Math.max(EPSILON, finite(role.radii[1], 0)); const tangent = Math.hypot(rx * Math.sin(this.skateAngle[i]!), rz * Math.cos(this.skateAngle[i]!))
      this.skateAngle[i] = wrap(this.skateAngle[i]! + this.skateDirection[i]! * 0.8 * randomScale / Math.max(EPSILON, tangent) * dt)
      this.setPosition(i, role.center[0] + Math.cos(this.skateAngle[i]!) * rx, role.center[1] + Math.sin(this.skateAngle[i]!) * rz)
      const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(-rx * Math.sin(this.skateAngle[i]!) * this.skateDirection[i]!, rz * Math.cos(this.skateAngle[i]!) * this.skateDirection[i]!), TURN_RATE * dt)
      this.pose(i, RIG.WALK, reducedMotion ? 0.08 : 0.12, 0.52, dt)
    }
  }
  private updateLegacyStroller(i: number, dt: number, reducedMotion: boolean): void {
    for (let j = 0; j < i; j += 1) {
      if (this.legacyRoles?.[j]?.kind !== 'stroller') continue
      if (distance(this.x(i), this.z(i), this.x(j), this.z(j)) < 0.9) { this.speed[i] = approach(this.speed[i]!, 0, ACCELERATION * dt); this.pose(i, RIG.WALK, 0, 0.2, dt); return }
    }
    this.updateWanderer(i, dt, reducedMotion)
  }
  private updatePair(i: number, dt: number, reducedMotion: boolean): void {
    const other = this.partner[i]!; if (other < 0) { this.startNext(i); return } const leader = this.pairLeader[i]!
    if (this.pairStop[i]! > 0) { this.pairStop[i] = Math.max(0, this.pairStop[i]! - dt); this.facePerson(i, other, dt); this.pose(i, RIG.TALK, 0.8, 2.1, dt); if (this.pairStop[i]! <= 0 && i === leader) this.pairNextStop[i] = range(this.random[i]!, 3, 6); return }
    if (this.pairPhase[i] === PairPhase.MEET) { this.moveOnRoute(i, dt, reducedMotion ? 0.6 : 1); if (this.atTargetNode(i) && this.atTargetNode(other)) { this.pairPhase[i] = PairPhase.WALK; this.setPairDestination(i, this.routeDestinationNode[i]!); } this.pose(i, RIG.WALK, this.moving(i) ? 0.45 : 0, this.moving(i) ? this.speed[i]! * 5 : 0.2, dt) }
    else { if (i === leader) { const arrived = this.moveOnRoute(i, dt, reducedMotion ? 0.6 : 1); if (arrived) this.setPairDestination(i, this.randomNodeOther(i)); this.pairNextStop[i] = this.pairNextStop[i]! - dt; if (this.pairNextStop[i]! <= 0) { this.pairStop[i] = range(this.random[i]!, 3, 6); this.pairStop[other] = this.pairStop[i]! } } else this.followPair(i, leader); this.pose(i, RIG.WALK, this.moving(i) ? 0.45 : 0, this.moving(i) ? this.speed[i]! * 5 : 0.2, dt) }
    this.activityTime[i] = this.activityTime[i]! - dt; if (this.activityTime[i]! <= 0 && i === leader) this.finishPair(i, other)
  }
  private updateChat(i: number, dt: number, reducedMotion: boolean): void {
    const group = this.chatGroups.get(this.chatGroup[i]!); if (!group) { this.startNext(i); return } const slot = this.chatSlot[i]!; const a = TWO_PI * slot / group.members.length; this.targetX[i] = group.centerX + Math.cos(a) * group.radius; this.targetZ[i] = group.centerZ + Math.sin(a) * group.radius; const arrived = this.moveOnRoute(i, dt, reducedMotion ? 0.6 : 1); if (arrived && !group.started && group.members.every((member) => this.atTarget(member))) group.started = true
    if (!group.started) { this.pose(i, RIG.WALK, this.moving(i) ? 0.45 : 0, this.moving(i) ? this.speed[i]! * 5 : 0.2, dt); return }
    if (i === group.members[0]) group.time += dt; const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(group.centerX - this.x(i), group.centerZ - this.z(i)), TURN_RATE * dt); const talker = Math.floor(group.time / 2) % group.members.length === slot; this.pose(i, RIG.TALK, talker ? 0.9 : 0.2, 1.8, dt)
    if (group.time >= group.duration && i === group.members[0]) { const members = group.members.slice(); this.chatGroups.delete(this.chatGroup[i]!); for (const member of members) { this.chatGroup[member] = -1; this.chatSlot[member] = -1; this.startNext(member) } }
  }
  private updateCocoaQueue(i: number, dt: number, reducedMotion: boolean): void {
    let slot = this.queueSlot[i]!; if (slot > 0 && this.queueOwner[slot - 1]! < 0) { this.queueOwner[slot] = -1; slot -= 1; this.queueOwner[slot] = i; this.queueSlot[i] = slot }
    const queue = this.town.stall.queue[slot]; if (!queue) { this.startNext(i); return } this.targetX[i] = queue[0]; this.targetZ[i] = queue[1]; this.moveOnRoute(i, dt, reducedMotion ? 0.6 : 1)
    if (this.atTarget(i)) { const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, this.facePoint(i, this.town.stall.face), TURN_RATE * dt); if (slot === 0) { this.activityTime[i] = this.activityTime[i]! - dt * (reducedMotion ? 0.6 : 1); if (this.activityTime[i]! <= 0) this.beginHolding(i) } } this.pose(i, this.activity[i] === Activity.COCOA ? RIG.WALK : RIG.HOLD, 0, 0.2, dt)
  }
  private beginHolding(i: number): void { const slot = this.queueSlot[i]!; if (slot >= 0) this.queueOwner[slot] = -1; this.queueSlot[i] = -1; const seat = this.reserveSeat(i); this.activity[i] = Activity.HOLD; this.activityElapsed[i] = 0; this.activityTime[i] = seat >= 0 ? 0 : range(this.random[i]!, 8, 14); if (seat >= 0) { const target = this.town.seats[seat]!; this.targetX[i] = target.x; this.targetZ[i] = target.z; this.targetNode[i] = this.nodeForKey(`seat:${seat}`); this.setRouteToNode(i, this.targetNode[i]!) } else { this.targetX[i] = this.town.fire.x + range(this.random[i]!, -0.4, 0.4); this.targetZ[i] = this.town.fire.z + range(this.random[i]!, -0.4, 0.4); this.setRouteToPoi(i, 'fire') } }
  private updateHold(i: number, dt: number, reducedMotion: boolean): void { const arrived = this.moveOnRoute(i, dt, reducedMotion ? 0.6 : 1); if (arrived || this.atTarget(i)) { if (this.seat[i]! >= 0) { const s = this.town.seats[this.seat[i]!]!; const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, finite(s.rotY, 0), TURN_RATE * dt); this.activity[i] = Activity.SIT; this.activityElapsed[i] = 0; this.activityTime[i] = range(this.random[i]!, 20, 40) } else { this.activityTime[i] = this.activityTime[i]! - dt; if (this.activityTime[i]! <= 0) this.startNext(i) } } this.pose(i, RIG.HOLD, this.moving(i) ? 0.45 : 0, this.moving(i) ? this.speed[i]! * 5 : 0.2, dt) }
  private updateSit(i: number, dt: number): void { const slot = this.seat[i]!; if (slot >= 0) { const s = this.town.seats[slot]!; const index = entityIndex(this.entityList[i]!); this.c.Transform.x[index] = s.x; this.c.Transform.z[index] = s.z; this.c.Transform.y[index] = finite(s.seatY, this.c.Transform.y[index]!); this.c.Transform.rotY[index] = finite(s.rotY, this.c.Transform.rotY[index]!) } this.activityTime[i] = this.activityTime[i]! - dt; this.pose(i, RIG.SIT, 1, 1.1, dt); if (this.activityTime[i]! <= 0) this.startNext(i) }
  private updateBench(i: number, dt: number): void { const arrived = this.moveOnRoute(i, dt, 1); if (arrived || this.atTarget(i)) { const slot = this.seat[i]!; if (slot >= 0) { const s = this.town.seats[slot]!; const index = entityIndex(this.entityList[i]!); this.c.Transform.x[index] = s.x; this.c.Transform.z[index] = s.z; this.c.Transform.y[index] = finite(s.seatY, this.c.Transform.y[index]!); this.c.Transform.rotY[index] = finite(s.rotY, 0); this.activityTime[i] = this.activityTime[i]! - dt; this.pose(i, RIG.SIT, 0, 0.8, dt); if (this.activityTime[i]! <= 0) this.startNext(i); return } } this.pose(i, RIG.WALK, this.moving(i) ? 0.45 : 0, this.moving(i) ? this.speed[i]! * 5 : 0.2, dt) }
  private updateShop(i: number, dt: number): void { const arrived = this.moveOnRoute(i, dt, 1); if (arrived || this.atTarget(i)) { const shop = this.town.shops.find((candidate) => Math.abs(candidate.x - this.targetX[i]!) < 1e-4 && Math.abs(candidate.z - this.targetZ[i]!) < 1e-4); const index = entityIndex(this.entityList[i]!); if (shop) this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, this.facePoint(i, shop.face), TURN_RATE * dt); this.activityTime[i] = this.activityTime[i]! - dt; if (this.activityTime[i]! <= 0) this.startNext(i) } this.pose(i, RIG.TALK, 0.2, 1.3, dt) }
  private updateFire(i: number, dt: number): void { const arrived = this.moveOnRoute(i, dt, 1); const index = entityIndex(this.entityList[i]!); if (arrived || this.atTarget(i)) { this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(this.town.fire.x - this.x(i), this.town.fire.z - this.z(i)), TURN_RATE * dt); this.activityTime[i] = this.activityTime[i]! - dt; if (this.activityTime[i]! <= 0) this.startNext(i) } this.pose(i, RIG.WALK, this.moving(i) ? 0.45 : 0, this.moving(i) ? this.speed[i]! * 5 : 0.15, dt) }

  private updateCarol(i: number, dt: number): void { this.activityTime[i] = this.activityTime[i]! - dt; const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, this.carolHeading(), TURN_RATE * dt); if (this.activityTime[i]! <= 0) { this.activityTime[i] = range(this.random[i]!, 40, 60); this.activityElapsed[i] = 5 } if (this.activityElapsed[i]! > 0) { this.activityElapsed[i] = Math.max(0, this.activityElapsed[i]! - dt); this.pose(i, RIG.WALK, 0, 0.2, dt) } else this.pose(i, RIG.SING, 1, 2.3, dt) }
  private updateSnowballKid(i: number, dt: number, reducedMotion: boolean): void {
    const target = this.pickOpponent(i); if (reducedMotion) { this.throwElapsed[i] = 0; this.throwReleased[i] = 0; if (target >= 0) this.facePerson(i, target, dt); this.pose(i, RIG.TALK, 0.25, 1.2, dt); return }
    if (this.waveTime[i]! > 0) { this.waveTime[i] = Math.max(0, this.waveTime[i]! - dt); this.pose(i, RIG.WAVE, 0.8, 3, dt); return }
    if (this.throwElapsed[i]! > 0) { this.throwElapsed[i] = this.throwElapsed[i]! + dt; const phase = this.throwElapsed[i]! / 1.1 * TWO_PI; if (this.throwTarget[i]! >= 0) this.facePerson(i, this.throwTarget[i]!, dt); if (this.throwReleased[i] === 0 && phase >= 0.68 * TWO_PI) { this.throwReleased[i] = 1; this.launchSnowball(i, this.throwTarget[i]!) } if (this.throwElapsed[i]! >= 1.1) { this.throwElapsed[i] = 0; this.childDelay[i] = range(this.random[i]!, 0.5, 1.2); this.pickRunTarget(i) } this.pose(i, RIG.THROW, 1, phase, dt); return }
    if (this.childDelay[i]! > 0) { this.childDelay[i] = Math.max(0, this.childDelay[i]! - dt); if (target >= 0) this.facePerson(i, target, dt); this.pose(i, RIG.TALK, 0.2, 1.1, dt); return }
    const moved = this.moveDirect(i, this.runX[i]!, this.runZ[i]!, dt, 1); if (!moved) this.pose(i, RIG.WALK, MAX_STEP_SWING, 0, dt); else { this.throwTarget[i] = target; this.throwReleased[i] = 0; this.throwElapsed[i] = EPSILON; this.pose(i, RIG.THROW, 1, 0, dt) }
  }
  private updateSkater(i: number, dt: number, reducedMotion: boolean): void { const random = this.random[i]!; const rx = Math.max(0, finite(this.town.pond.rx, 1)); const rz = Math.max(0, finite(this.town.pond.rz, 1)); if (this.skatePause[i]! > 0) { this.skatePause[i] = Math.max(0, this.skatePause[i]! - dt); this.skateSpeed[i] = approach(this.skateSpeed[i]!, 0, 1.2 * dt) } else { this.skateCycle[i] = this.skateCycle[i]! - dt; this.skateTargetSpeed[i] = approach(this.skateTargetSpeed[i]!, range(random, 0.42, 0.75), 0.04 * dt); this.skateSpeed[i] = approach(this.skateSpeed[i]!, this.skateTargetSpeed[i]!, 0.8 * dt); const tx = -rx * Math.sin(this.skateAngle[i]!); const tz = rz * Math.cos(this.skateAngle[i]!); this.skateAngle[i] = wrap(this.skateAngle[i]! + this.skateDirection[i]! * this.skateSpeed[i]! / Math.max(EPSILON, Math.hypot(tx, tz)) * dt * (reducedMotion ? 0.6 : 1)); if (this.skateCycle[i]! <= 0) { this.skatePause[i] = range(random, 0.5, 1.3); this.skateCycle[i] = range(random, 4, 9); if (random() < 0.65) this.skateDirection[i] = -this.skateDirection[i]! } } this.setPosition(i, this.town.pond.cx + Math.cos(this.skateAngle[i]!) * rx, this.town.pond.cz + Math.sin(this.skateAngle[i]!) * rz); const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, this.ellipseHeading(this.skateAngle[i]!, this.skateDirection[i]!), TURN_RATE * dt); const wave = i === this.skaterStart && this.activityElapsed[i]! % 25 > 22; this.pose(i, wave ? RIG.WAVE : RIG.WALK, wave ? 0.4 : 0.1, this.skateSpeed[i]! * 4, dt); this.activityElapsed[i] = this.activityElapsed[i]! + dt }
  private updateVendor(i: number, dt: number): void { this.setPosition(i, this.town.stall.vendor[0], this.town.stall.vendor[1]); const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, this.facePoint(i, this.town.stall.face), TURN_RATE * dt); this.pose(i, this.queueOwner[0]! >= 0 ? RIG.TALK : RIG.WALK, this.queueOwner[0]! >= 0 ? 0.7 : 0, 1.4, dt) }
  private updateProjectiles(dt: number): void { for (const projectile of this.projectiles) { if (!projectile.active) continue; projectile.age += dt; const u = clamp(projectile.age / projectile.duration, 0, 1); const index = entityIndex(projectile.entity); this.c.Transform.x[index] = projectile.sx + (projectile.tx - projectile.sx) * u; this.c.Transform.z[index] = projectile.sz + (projectile.tz - projectile.sz) * u; this.c.Transform.y[index] = projectile.sy + (projectile.ty - projectile.sy) * u + 3.6 * u * (1 - u); if (u >= 1) { projectile.active = false; this.c.Renderable.flags[index] = 0; const target = this.nearestPerson(projectile.tx, projectile.tz, this.snowballStart, this.skaterStart); if (target >= 0 && this.random[target]!() < 0.45) this.waveTime[target] = 1 } } }
  private launchSnowball(owner: number, target: number): void { if (target < this.snowballStart || target >= this.skaterStart) return; const projectile = this.projectiles.find((candidate) => !candidate.active); if (!projectile) return; const oi = entityIndex(this.entityList[owner]!); const ti = entityIndex(this.entityList[target]!); const angle = this.c.Transform.rotY[oi]!; projectile.active = true; projectile.owner = owner; projectile.age = 0; projectile.duration = range(this.random[owner]!, 0.7, 0.95); projectile.sx = this.c.Transform.x[oi]! + Math.sin(angle) * 0.16 * this.scale[owner]!; projectile.sy = this.c.Transform.y[oi]! + 0.6 * this.scale[owner]! * 1.4; projectile.sz = this.c.Transform.z[oi]! + Math.cos(angle) * 0.16 * this.scale[owner]!; projectile.tx = this.c.Transform.x[ti]!; projectile.ty = this.c.Transform.y[ti]!; projectile.tz = this.c.Transform.z[ti]!; const projectileIndex = entityIndex(projectile.entity); this.c.Transform.scale[projectileIndex] = 1; this.c.Renderable.flags[projectileIndex] = 0b11 }

  private reserveSeat(i: number): number { for (let slot = 0; slot < this.seatOwner.length; slot += 1) if (this.seatOwner[slot]! < 0) { this.seatOwner[slot] = i; this.seat[i] = slot; return slot } return -1 }
  private releaseResources(i: number): void { const seat = this.seat[i]!; if (seat >= 0 && this.seatOwner[seat] === i) this.seatOwner[seat] = -1; this.seat[i] = -1; const queue = this.queueSlot[i]!; if (queue >= 0 && this.queueOwner[queue] === i) this.queueOwner[queue] = -1; this.queueSlot[i] = -1; const fire = this.fireSlot[i]!; if (fire >= 0 && this.fireOwner[fire] === i) this.fireOwner[fire] = -1; this.fireSlot[i] = -1; this.hideCup(i) }
  private finishPair(leader: number, other: number): void { for (const member of [leader, other]) { this.partner[member] = -1; this.pairLeader[member] = -1; this.startNext(member) } }
  private setPairDestination(i: number, node: number): void { this.routeDestinationNode[i] = node; this.targetX[i] = this.nodeX(node); this.targetZ[i] = this.nodeZ(node); this.setRouteToNode(i, node) }
  private setRouteToPoi(i: number, key: string): void { const node = this.nodeForKey(key); if (node >= 0) this.setRouteToNode(i, node) }
  private setRouteToNode(i: number, node: number): void { this.crossingStarted[i] = 0; if (node < 0 || node >= this.town.graph.nodes.length) { this.routes[i] = null; this.routeCursor[i] = 0; this.targetNode[i] = -1; return } const start = this.currentNode[i]! >= 0 ? this.currentNode[i]! : this.nearestNode(this.x(i), this.z(i)); if (start < 0) { this.routes[i] = null; this.routeCursor[i] = 0; this.targetNode[i] = node; return } const path = findPath(this.town.graph, this.town.graph.nodes[start]!.id, this.town.graph.nodes[node]!.id); this.routes[i] = path ? path.map((id) => this.nodeIndex.get(id)!).filter((value) => value !== undefined) : null; this.routeCursor[i] = path && path.length > 1 ? 1 : path ? path.length : 0; this.targetNode[i] = node }
  private moveOnRoute(i: number, dt: number, motionScale: number): boolean { const route = this.routes[i]; if (route && this.routeCursor[i]! < route.length) { const node = route[this.routeCursor[i]!]!; const reached = this.moveDirect(i, this.nodeX(node), this.nodeZ(node), dt, motionScale); if (reached) { this.currentNode[i] = node; this.routeCursor[i] = this.routeCursor[i]! + 1 } return false } return this.moveDirect(i, this.targetX[i]!, this.targetZ[i]!, dt, motionScale) }
  private moveDirect(i: number, tx: number, tz: number, dt: number, motionScale: number): boolean { const x = this.x(i); const z = this.z(i); const dx = tx - x; const dz = tz - z; const length = Math.hypot(dx, dz); if (length <= Math.max(0.018, 0.12 * this.scale[i]!)) { this.setPosition(i, tx, tz); this.speed[i] = approach(this.speed[i]!, 0, ACCELERATION * dt); return true } const edgeA = this.crossingNode(i, 0); const edgeB = this.crossingNode(i, 1); if (edgeA >= 0 && edgeB >= 0 && !this.crossingStarted[i] && this.nearCrossingCurb(i, edgeA, edgeB)) { this.speed[i] = approach(this.speed[i]!, 0, ACCELERATION * dt); return false } const desired = this.baseSpeed[i]! * motionScale; this.speed[i] = approach(this.speed[i]!, desired, ACCELERATION * dt); const travel = Math.min(length, this.speed[i]! * dt); const dirX = dx / length; const dirZ = dz / length; const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(dirX, dirZ), TURN_RATE * dt); this.setPosition(i, x + dirX * travel, z + dirZ * travel); if (edgeA >= 0 && edgeB >= 0 && distance(this.x(i), this.z(i), this.nodeX(edgeA), this.nodeZ(edgeA)) > CROSSING_CURB_DISTANCE) this.crossingStarted[i] = 1; return false }
  private followPair(i: number, leader: number): void { const index = entityIndex(this.entityList[i]!); const leaderIndex = entityIndex(this.entityList[leader]!); const t = this.c.Transform; const angle = t.rotY[leaderIndex]!; const side = this.pairSide[i]! * 0.6; const sideX = t.x[leaderIndex]! + Math.cos(angle) * side; const sideZ = t.z[leaderIndex]! - Math.sin(angle) * side; if (!this.town.walkable || this.town.walkable(sideX, sideZ)) { t.x[index] = sideX; t.z[index] = sideZ } else { t.x[index] = t.x[leaderIndex]! - Math.sin(angle) * 0.7; t.z[index] = t.z[leaderIndex]! - Math.cos(angle) * 0.7 } t.rotY[index] = angle; this.speed[i] = this.speed[leader]! }
  private applySeparation(): void { const t = this.c.Transform; for (let i = 0; i < this.count; i += 1) for (let j = i + 1; j < this.count; j += 1) { if (this.activity[i] === Activity.SIT || this.activity[i] === Activity.BENCH || this.activity[j] === Activity.SIT || this.activity[j] === Activity.BENCH) continue; if (this.activity[i] === Activity.SNOWBALL && this.activity[j] === Activity.SNOWBALL && this.childTeam[i] === this.childTeam[j] && (this.throwElapsed[i]! > 0 || this.throwElapsed[j]! > 0)) continue; const a = entityIndex(this.entityList[i]!); const b = entityIndex(this.entityList[j]!); let dx = t.x[b]! - t.x[a]!; let dz = t.z[b]! - t.z[a]!; let d = Math.hypot(dx, dz); const required = 0.5 * (this.scale[i]! + this.scale[j]!); if (d >= required) continue; if (d <= EPSILON) { dx = 1; dz = 0; d = 1 } const push = (required - d) * 0.5; t.x[a] = t.x[a]! - dx / d * push; t.z[a] = t.z[a]! - dz / d * push; t.x[b] = t.x[b]! + dx / d * push; t.z[b] = t.z[b]! + dz / d * push } }
  private updateCup(i: number): void { const cup = this.cups[i]; if (!cup) return; const cupIndex = entityIndex(cup); const visible = this.activity[i] === Activity.HOLD || this.activity[i] === Activity.SIT; this.c.Renderable.flags[cupIndex] = visible ? 0b11 : 0; if (!visible) { this.c.Transform.y[cupIndex] = -100; return } const villager = entityIndex(this.entityList[i]!); const angle = this.c.Transform.rotY[villager]!; const localX = -0.17 * this.scale[i]!; const localZ = 0.18 * this.scale[i]!; this.c.Transform.x[cupIndex] = this.c.Transform.x[villager]! + Math.cos(angle) * localX + Math.sin(angle) * localZ; this.c.Transform.z[cupIndex] = this.c.Transform.z[villager]! - Math.sin(angle) * localX + Math.cos(angle) * localZ; this.c.Transform.y[cupIndex] = this.c.Transform.y[villager]! + 0.67 * this.scale[i]!; this.c.Transform.rotY[cupIndex] = angle }
  private hideCup(i: number): void { const cup = this.cups[i]; if (cup) this.c.Renderable.flags[entityIndex(cup)] = 0 }
  private pose(i: number, mode: number, value: number, phaseRate: number, dt: number): void { const index = entityIndex(this.entityList[i]!); this.mode[i] = mode; if (mode !== RIG.WALK && mode !== RIG.HOLD) this.phase[i] = mode === RIG.THROW ? wrap(phaseRate) : wrap(this.phase[i]! + phaseRate * dt); this.c.Sway.phase[index] = this.phase[i]!; this.c.Sway.amplitude[index] = rigAmplitude(mode as typeof RIG[keyof typeof RIG], value) }
  private finalizeStep(dt: number): void { const safeDt = Math.max(EPSILON, dt); for (let i = 0; i < this.count; i += 1) { const dx = this.x(i) - this.lastX[i]!; const dz = this.z(i) - this.lastZ[i]!; const displacement = Math.hypot(dx, dz); const actualSpeed = displacement / safeDt; const index = entityIndex(this.entityList[i]!); if (this.mode[i] === RIG.WALK || this.mode[i] === RIG.HOLD) { const normalized = actualSpeed < MIN_WALK_SPEED ? 0 : clamp(actualSpeed / Math.max(EPSILON, this.baseSpeed[i]!), 0, 1); this.c.Sway.amplitude[index] = rigAmplitude(this.mode[i] as typeof RIG[keyof typeof RIG], MAX_STEP_SWING * normalized); this.phase[i] = wrap(this.phase[i]! + displacement / Math.max(EPSILON, 0.42 * this.scale[i]!) * Math.PI); this.c.Sway.phase[index] = this.phase[i]! } this.lastX[i] = finite(this.x(i), 0); this.lastZ[i] = finite(this.z(i), 0) } }
  private moving(i: number): boolean { return this.speed[i]! > 0.04 }
  private faceNodeOrForward(i: number): void { const node = this.targetNode[i]!; const value = this.town.graph.nodes[node]; if (value?.face) { const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(value.face[0] - this.x(i), value.face[1] - this.z(i)), TURN_RATE / 60) } }
  private facePerson(i: number, other: number, dt: number): void { if (other < 0 || other >= this.count) return; const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(this.x(other) - this.x(i), this.z(other) - this.z(i), this.c.Transform.rotY[index]!), TURN_RATE * dt) }
  private atTarget(i: number): boolean { return distance(this.x(i), this.z(i), this.targetX[i]!, this.targetZ[i]!) <= 0.04 }
  private atTargetNode(i: number): boolean { return this.targetNode[i]! < 0 || this.currentNode[i] === this.targetNode[i] }
  private x(i: number): number { return this.c.Transform.x[entityIndex(this.entityList[i]!)]! }
  private z(i: number): number { return this.c.Transform.z[entityIndex(this.entityList[i]!)]! }
  private setPosition(i: number, x: number, z: number): void { const index = entityIndex(this.entityList[i]!); this.c.Transform.x[index] = finite(x, 0); this.c.Transform.z[index] = finite(z, 0) }
  private writeGround(i: number): void { const index = entityIndex(this.entityList[i]!); this.c.Transform.y[index] = finite(this.ground(this.c.Transform.x[index]!, this.c.Transform.z[index]!), 0) }
  private enforceWalkable(): void {
    const walkable = this.town.walkable; if (!walkable) return
    for (let i = 0; i < this.count; i += 1) {
      const x = this.x(i); const z = this.z(i); if (walkable(x, z) || this.isCrossingEdge(i)) continue
      let found = false; let bestX = x; let bestZ = z; let bestDistance = Number.POSITIVE_INFINITY
      for (let ring = 1; ring <= 16; ring += 1) {
        const radius = ring * 0.18
        for (let sample = 0; sample < 12; sample += 1) {
          const a = TWO_PI * sample / 12; const candidateX = x + Math.cos(a) * radius; const candidateZ = z + Math.sin(a) * radius
          if (!walkable(candidateX, candidateZ)) continue
          const d = radius * radius; if (d < bestDistance) { bestDistance = d; bestX = candidateX; bestZ = candidateZ; found = true }
        }
        if (found) break
      }
      if (!found) for (let node = 0; node < this.town.graph.nodes.length; node += 1) { const candidateX = this.nodeX(node); const candidateZ = this.nodeZ(node); if (!walkable(candidateX, candidateZ)) continue; const dx = candidateX - x; const dz = candidateZ - z; const d = dx * dx + dz * dz; if (d < bestDistance) { bestDistance = d; bestX = candidateX; bestZ = candidateZ; found = true } }
      if (found) this.setPosition(i, bestX, bestZ)
    }
  }
  private crossingNode(i: number, side: 0 | 1): number {
    const route = this.routes[i]; const cursor = this.routeCursor[i]!; const crossing = this.town.crossing; if (!route || !crossing || cursor <= 0 || cursor >= route.length) return -1
    const a = route[cursor - 1]!; const b = route[cursor]!; const aId = this.town.graph.nodes[a]?.id; const bId = this.town.graph.nodes[b]?.id; if (!aId || !bId || (!crossing(aId, bId) && !crossing(bId, aId))) return -1
    return side === 0 ? a : b
  }
  private isCrossingEdge(i: number): boolean { return this.crossingNode(i, 0) >= 0 }
  private nearCrossingCurb(i: number, a: number, b: number): boolean {
    if (this.crossingStarted[i]) return false
    const sourceX = this.nodeX(a); const sourceZ = this.nodeZ(a); if (distance(this.x(i), this.z(i), sourceX, sourceZ) > CROSSING_CURB_DISTANCE) return false
    const targetX = this.nodeX(b); const targetZ = this.nodeZ(b); const midX = (sourceX + targetX) * 0.5; const midZ = (sourceZ + targetZ) * 0.5
    const xz = this.trafficXZ; const headings = this.trafficHeading; if (!xz || !headings) return false
    for (let vehicle = 0; vehicle < this.trafficCount; vehicle += 1) { const vx = xz[vehicle * 2]!; const vz = xz[vehicle * 2 + 1]!; const dx = midX - vx; const dz = midZ - vz; if (Math.hypot(dx, dz) > 4) continue; const angle = headings[vehicle]!; if (dx * Math.sin(angle) + dz * Math.cos(angle) > 0.1) return true }
    return false
  }
  private pickRunTarget(i: number): void {
    const centre = this.childTeam[i] === 0 ? this.town.snowball.teamA : this.town.snowball.teamB; const blocked = this.town.blocked
    for (let attempt = 0; attempt < 12; attempt += 1) { const x = centre[0] + range(this.random[i]!, -0.8, 0.8); const z = centre[1] + range(this.random[i]!, -0.8, 0.8); if (!blocked || !blocked(x, z)) { this.runX[i] = x; this.runZ[i] = z; return } }
    this.runX[i] = centre[0]; this.runZ[i] = centre[1]
  }
  private randomSocialNode(i: number): number {
    let count = 0; let result = -1; for (let node = 0; node < this.town.graph.nodes.length; node += 1) { if (!this.town.graph.nodes[node]!.social) continue; count += 1; if (this.random[i]!() < 1 / count) result = node }
    return result
  }
  private chatRadius(node: number, memberCount: number): number {
    const walkable = this.town.walkable; if (!walkable) return 0.7
    const cx = this.nodeX(node); const cz = this.nodeZ(node); const maxRadius = memberCount > 2 ? 0.58 : 0.7
    for (let radius = maxRadius; radius >= 0.2; radius -= 0.1) { let valid = true; for (let slot = 0; slot < memberCount; slot += 1) { const a = TWO_PI * slot / memberCount; if (!walkable(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius)) { valid = false; break } } if (valid) return radius }
    return 0.2
  }
  private nodeX(node: number): number { return finite(this.town.graph.nodes[node]?.x ?? 0, 0) }
  private nodeZ(node: number): number { return finite(this.town.graph.nodes[node]?.z ?? 0, 0) }
  private nodeForKey(key: string): number { const id = this.town.nodeFor[key]; return id === undefined ? -1 : this.nodeIndex.get(id) ?? -1 }
  private pickNode(random: () => number): number { return this.town.graph.nodes.length > 0 ? Math.floor(random() * this.town.graph.nodes.length) : -1 }
  private randomNodeOther(i: number): number { const count = this.town.graph.nodes.length; if (count === 0) return -1; const current = this.currentNode[i]!; let node = Math.floor(this.random[i]!() * count); if (count > 1 && node === current) node = (node + 1) % count; return node }
  private nearestNode(x: number, z: number): number { let result = -1; let best = Number.POSITIVE_INFINITY; for (let i = 0; i < this.town.graph.nodes.length; i += 1) { const d = distance(x, z, this.nodeX(i), this.nodeZ(i)); if (d < best) { best = d; result = i } } return result }
  private faceDirection(direction: [number, number]): number { return heading(direction[0], direction[1]) }
  /** Heading from villager i towards a world point (Town face targets are points). */
  private facePoint(i: number, point: [number, number]): number { return heading(point[0] - this.x(i), point[1] - this.z(i)) }
  private carolTangent(): [number, number] { const face: [number, number] = [this.town.carol.face[0] - this.town.carol.x, this.town.carol.face[1] - this.town.carol.z]; const length = Math.max(EPSILON, Math.hypot(face[0], face[1])); return [face[1] / length, -face[0] / length] }
  private carolHeading(): number { return this.faceDirection([this.town.carol.face[0] - this.town.carol.x, this.town.carol.face[1] - this.town.carol.z]) }
  private ellipseHeading(angle: number, direction: number): number { return heading(-this.town.pond.rx * Math.sin(angle) * direction, this.town.pond.rz * Math.cos(angle) * direction) }
  private faceTeam(i: number, x: number, z: number): number { const team = this.childTeam[i] === 0 ? this.town.snowball.teamB : this.town.snowball.teamA; return heading(team[0] - x, team[1] - z) }
  private pickOpponent(i: number): number { let result = -1; let count = 0; for (let j = this.snowballStart; j < this.skaterStart; j += 1) { if (this.childTeam[j] === this.childTeam[i]) continue; count += 1; if (this.random[i]!() < 1 / count) result = j } return result }
  private nearestPerson(x: number, z: number, start: number, end: number): number { let result = -1; let best = 0.6; for (let i = start; i < end; i += 1) { const d = distance(x, z, this.x(i), this.z(i)); if (d < best) { best = d; result = i } } return result }
}
