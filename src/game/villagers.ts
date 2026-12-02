/** DT-17a: needs-driven villagers, smooth locomotion, blended rig poses, and object interactions. */
import { mulberry32 } from '../engine/math/random';
import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { RIG, rigAmplitude, rigTint, rigTintColor, swingPivot } from './rig';
import { findPathInto, type PathScratch } from './pathfind';

export interface NavNode { id: string; x: number; z: number; dwell?: [number, number]; face?: [number, number]; social?: boolean }
export interface NavGraph { nodes: NavNode[]; edges: [string, string][] }
export interface Seat { x: number; z: number; rotY: number; seatY: number }
export interface SwingSeat { x: number; z: number; rotY: number; groundY: number; pivotY: number; seat: Entity; pair?: number }
export interface ShopSpot { id: string; x: number; z: number; face: [number, number] }
/** A spot where people build a snowman together (owner request): the entity grows ball by ball, stands a while, melts. */
/** A playground slide: ladder foot at local z -1.35, top at height 1.3, chute end at local z +1.95 (owner request). */
export interface SlideSpot { x: number; z: number; rotY: number; groundY: number }
/** The carousel: `seat(k, out)` writes horse k's saddle as x, y, z, rotY into out (it turns and bobs every frame). */
export interface CarouselSpot { x: number; z: number; count: number; seat: (k: number, out: Float32Array) => void }
export interface SnowmanSite { x: number; z: number; entity: Entity; stages: [number, number, number]; progress: number; builders: number; hold: number; melt: number }
export type Role = 'stroller' | 'elder' | 'kid' | 'vendor' | 'caroler' | 'skater' | 'shoveler';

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
  walkable?: (x: number, z: number) => boolean;
  /** A wider controller surface for the selected hero; roads and bridges may be valid here. */
  playerWalkable?: (x: number, z: number) => boolean;
  crossing?: (a: string, b: string) => boolean;
  blocked?: (x: number, z: number) => boolean;
  swings?: SwingSeat[];
  duel?: { a: [number, number]; b: [number, number] };
  shovel?: [number, number][][];
  doors?: { node: string; x: number; z: number; face: [number, number] }[];
  angels?: { x: number; z: number; rotY: number }[];
  feedSeats?: number[];
  snowmen?: SnowmanSite[];
  slides?: SlideSpot[];
  carousel?: CarouselSpot;
}

/**
 * A level crossing as villagers see it: the centre of the tracks on the road, the road's tangent, the wait line's
 * distance from the centre along the road, and the half width of the road with its sidewalks.
 */
export interface RailWalkZone { x: number; z: number; rx: number; rz: number; waitU: number; halfV: number }

/** `role` is optional only for the in-flight life.ts integration; it is filled to stroller at construction. */
export interface Person { mesh: number; scale: number; seed: number; kind: 'adult' | 'child'; role?: Role; friend?: number; hero?: boolean; tint?: number }

/** The public cast is `people`; optional pools keep the concurrently edited life installer type-safe during migration. */
export interface VillageCast { people?: Person[]; wanderers?: Person[]; carolers?: Person[]; snowballKids?: Person[]; skaters?: Person[]; vendor?: Person | null }
interface Props { snowball: number; cup: number }

const TWO_PI = Math.PI * 2;
const EPSILON = 1e-5;
const TURN_RATE = 4;
const MAX_ACCEL = 1.6;
const CROSSING_CURB_DISTANCE = 0.35;
const MAX_ACTIVITY = 20;
/** One short in-world day: enough variation to feel alive without making a player wait for a real-time day. */
const ROUTINE_CYCLE_SECONDS = 180;
const STANDING = 1e-4;
const ROT_COS = [Math.cos(Math.PI / 7.2), Math.cos(-Math.PI / 7.2), Math.cos(Math.PI / 3.6), Math.cos(-Math.PI / 3.6)] as const;
const ROT_SIN = [Math.sin(Math.PI / 7.2), Math.sin(-Math.PI / 7.2), Math.sin(Math.PI / 3.6), Math.sin(-Math.PI / 3.6)] as const;

const Activity = { WANDER: 0, CHAT: 1, COCOA: 2, BENCH: 3, FEED: 4, FIRE: 5, HOUSE: 6, ANGEL: 7, SWING: 8, SNOWBALL: 9, DUEL: 10, SKATE: 11, SHOVEL: 12, CAROL: 13, SHOP: 14, VENDOR: 15, WAVE: 16, BUILD: 17, SLIDE: 18, RIDE: 19 } as const;
const ActivityState = { APPROACH: 0, ACTIVE: 1, EXIT: 2, CHOOSE: 3, HIDDEN: 4 } as const;
const KID_PLAY_ACTIVITIES = new Set<number>([Activity.ANGEL, Activity.BUILD, Activity.SLIDE, Activity.RIDE, Activity.SWING, Activity.SNOWBALL]);

function finite(value: number, fallback: number): number { return Number.isFinite(value) ? value : fallback }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)) }
function approach(value: number, target: number, delta: number): number { return value < target ? Math.min(target, value + delta) : Math.max(target, value - delta) }
function distance(ax: number, az: number, bx: number, bz: number): number { return Math.hypot(ax - bx, az - bz) }
function wrap(value: number): number { const v = value % TWO_PI; return v < 0 ? v + TWO_PI : v }
function angleDelta(value: number): number { return Math.atan2(Math.sin(value), Math.cos(value)) }
function turnToward(current: number, target: number, maxDelta: number): number { const d = angleDelta(target - current); return Math.abs(d) <= maxDelta ? target : current + Math.sign(d) * maxDelta }
function heading(dx: number, dz: number, fallback = 0): number { return Math.hypot(dx, dz) > EPSILON ? Math.atan2(dx, dz) : fallback }
function range(random: () => number, a: number, b: number): number { return a + (b - a) * random() }
function activityName(activity: number): string {
  switch (activity) {
    case Activity.WANDER: return 'wander'; case Activity.CHAT: return 'chat'; case Activity.COCOA: return 'cocoa'; case Activity.BENCH: return 'bench'; case Activity.FEED: return 'feed'; case Activity.FIRE: return 'warm'; case Activity.HOUSE: return 'house'; case Activity.ANGEL: return 'angel'; case Activity.SWING: return 'swing'; case Activity.SNOWBALL: return 'snowball'; case Activity.DUEL: return 'duel'; case Activity.SKATE: return 'skate'; case Activity.SHOVEL: return 'shovel'; case Activity.CAROL: return 'carol'; case Activity.SHOP: return 'windowShop'; case Activity.VENDOR: return 'vendor'; case Activity.WAVE: return 'wave'; case Activity.BUILD: return 'build'; case Activity.SLIDE: return 'slide'; case Activity.RIDE: return 'carousel'; default: return 'wander';
  }
}

function defaultTown(town: Town): Town {
  const graph = town.graph ?? { nodes: [], edges: [] }; const first = graph.nodes[0]; const p: [number, number] = first ? [first.x, first.z] : [0, 0];
  return { graph, nodeFor: town.nodeFor ?? {}, seats: town.seats ?? [], stall: town.stall ?? { queue: [p], face: [p[0], p[1] + 1], vendor: p }, fire: town.fire ?? { x: p[0], z: p[1], radius: 1 }, carol: town.carol ?? { x: p[0], z: p[1], face: [p[0], p[1] + 1], spacing: 0.7 }, snowball: town.snowball ?? { teamA: p, teamB: p }, pond: town.pond ?? { cx: p[0], cz: p[1], rx: 1, rz: 1 }, shops: town.shops ?? [], walkable: town.walkable, playerWalkable: town.playerWalkable, crossing: town.crossing, blocked: town.blocked, swings: town.swings, duel: town.duel, shovel: town.shovel, doors: town.doors, angels: town.angels, feedSeats: town.feedSeats, snowmen: town.snowmen, slides: town.slides, carousel: town.carousel };
}
function fallbackRole(person: Person, cast: VillageCast): Role { if (cast.vendor === person) return 'vendor'; if (cast.carolers?.includes(person)) return 'caroler'; if (cast.snowballKids?.includes(person)) return 'kid'; if (cast.skaters?.includes(person)) return 'skater'; return person.role ?? (person.kind === 'child' ? 'kid' : 'stroller') }
function collectPeople(cast: VillageCast): Person[] { if (cast.people && cast.people.length > 0) return cast.people.slice(); const result: Person[] = []; const append = (pool: Person[] | undefined): void => { if (pool) for (const person of pool) result.push(person) }; append(cast.wanderers); append(cast.carolers); append(cast.snowballKids); append(cast.skaters); if (cast.vendor) result.push(cast.vendor); return result }

export class Villagers {
  readonly entities: readonly Entity[];
  /** Main-cast entities that may be selected by clicking; ordinary town NPCs stay camera-independent. */
  readonly heroEntities: readonly Entity[];
  private readonly world: World; private readonly c: CoreComponents; private readonly ground: (x: number, z: number) => number; private readonly town: Town; private readonly props: Props; private readonly people: Person[]; private readonly count: number; private readonly roles: Role[]; private readonly entityList: Entity[]; private readonly entityIndices: Uint32Array; private readonly random: Array<() => number>;
  private readonly scale: Float32Array; private readonly appearanceTint: Uint32Array; private readonly baseSpeed: Float32Array; private readonly vx: Float32Array; private readonly vz: Float32Array; private readonly desiredVX: Float32Array; private readonly desiredVZ: Float32Array; private readonly frameX: Float64Array; private readonly frameZ: Float64Array; private readonly frameRot: Float32Array; private readonly goalBest: Float32Array; private readonly escaping: Uint8Array; private readonly ghost: Float32Array; private readonly blockedTime: Float32Array; private readonly rideStage: Int8Array; private readonly rideTime: Float32Array; private readonly rideY: Float32Array; private readonly rideFromX: Float32Array; private readonly rideFromZ: Float32Array; private readonly slideOwner: Int32Array; private readonly horseOwner: Int32Array; private readonly seatScratch = new Float32Array(4); private readonly goalAnchorZ: Float32Array; private readonly buildSlot: Int32Array; private readonly buildCheer: Float32Array; private readonly goalStuck: Float32Array; private readonly crossWait: Float32Array; private readonly lastX: Float32Array; private readonly lastZ: Float32Array; private readonly targetX: Float32Array; private readonly targetZ: Float32Array; private readonly targetNode: Int32Array; private readonly currentNode: Int32Array; private readonly routeCursor: Int32Array; private readonly routeLength: Int32Array; private readonly routes: Int32Array; private readonly routeScratch: Int32Array; private readonly pathScratch: PathScratch; private readonly nodeIndex = new Map<string, number>(); private readonly seatNodes: Int32Array; private readonly shopNodes: Int32Array; private readonly crossingStarted: Uint8Array;
  private readonly activity: Uint8Array; private readonly activityState: Uint8Array; private readonly activityElapsed: Float32Array; private readonly activityDuration: Float32Array; private readonly activitySpot: Int32Array; private readonly activityExit: Uint8Array; private readonly lastActivity: Int8Array; private readonly lastSpot: Int32Array; private readonly repeatCount: Uint8Array; private readonly seenActivities: Uint32Array;
  private readonly energy: Float32Array; private readonly warmth: Float32Array; private readonly thirst: Float32Array; private readonly social: Float32Array; private readonly fun: Float32Array; private readonly curiosity: Float32Array; private readonly personality: Float32Array; private readonly chatty: Float32Array; private readonly playful: Float32Array; private readonly friend: Int32Array;
  /** Index of the one hero currently driven by the player; NPCs keep the normal needs-driven loop. */
  private playerIndex = -1;
  private readonly seatOwner: Int32Array; private readonly seatSlot: Int32Array; private readonly swingOwner: Int32Array; private readonly swingSlot: Int32Array; private readonly doorOwner: Int32Array; private readonly doorSlot: Int32Array; private readonly angelOwner: Int32Array; private readonly angelSlot: Int32Array; private readonly queueOwner: Int32Array; private readonly queueSlot: Int32Array;
  private readonly shovelLine: Int32Array; private readonly shovelPoint: Int32Array; private readonly cocoaStage: Uint8Array; private readonly feedStage: Uint8Array; private readonly angelStage: Uint8Array; private readonly swingStage: Uint8Array; private readonly swingAlpha: Float32Array; private readonly doorHidden: Float32Array; private readonly cups: Array<Entity | null>;
  private readonly throwStage: Uint8Array; private readonly throwTimer: Float32Array; private readonly throwTarget: Int32Array; private readonly throwReleased: Uint8Array; private readonly projectiles: Entity[]; private readonly projectileActive: Uint8Array; private readonly projectileAge: Float32Array; private readonly projectileDuration: Float32Array; private readonly projectileSX: Float32Array; private readonly projectileSY: Float32Array; private readonly projectileSZ: Float32Array; private readonly projectileTX: Float32Array; private readonly projectileTY: Float32Array; private readonly projectileTZ: Float32Array;
  private readonly poseMode: Uint8Array; private readonly poseTargetMode: Uint8Array; private readonly poseValue: Float32Array; private readonly poseTargetValue: Float32Array; private readonly poseP2: Float32Array; private readonly poseTargetP2: Float32Array; private readonly posePhase: Float32Array; private readonly choiceScores: Float32Array; private readonly topScores: Float32Array; private readonly topActivities: Uint8Array; private readonly overlapX: Float32Array; private readonly overlapZ: Float32Array; private trafficXZ: Float32Array | null = null; private trafficHeading: Float32Array | null = null; private trafficCount = 0; private carolPhase = 0;
  /** level crossings on this town's sidewalks, which of them nobody may start across, and how long each person waited */
  private railZones: readonly RailWalkZone[] = [];
  private railWaitFlags: Uint8Array | null = null;
  private railWait = new Float32Array(0);

  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, town: Town, cast: VillageCast, props: Props) {
    this.world = world; this.c = c; this.ground = ground; this.town = defaultTown(town); this.props = props; const source = collectPeople(cast); this.people = new Array<Person>(source.length); this.roles = new Array<Role>(source.length);
    for (let i = 0; i < source.length; i += 1) { const p = source[i]!; this.people[i] = { mesh: p.mesh, scale: p.scale, seed: p.seed, kind: p.kind, role: fallbackRole(p, cast), friend: p.friend, hero: p.hero, tint: p.tint }; this.roles[i] = this.people[i]!.role!; }
    this.count = this.people.length; this.entityList = new Array<Entity>(this.count); this.entities = this.entityList; this.entityIndices = new Uint32Array(this.count); for (let i = 0; i < this.town.graph.nodes.length; i += 1) this.nodeIndex.set(this.town.graph.nodes[i]!.id, i); this.seatNodes = new Int32Array(this.town.seats.length); this.shopNodes = new Int32Array(this.town.shops.length); this.seatNodes.fill(-1); this.shopNodes.fill(-1); for (let i = 0; i < this.seatNodes.length; i += 1) this.seatNodes[i] = this.nodeForKey(`seat:${i}`); for (let i = 0; i < this.shopNodes.length; i += 1) this.shopNodes[i] = this.nodeForKey(`shop:${this.town.shops[i]!.id}`);
    const n = this.count; this.random = new Array<() => number>(n); this.scale = new Float32Array(n); this.appearanceTint = new Uint32Array(n); this.baseSpeed = new Float32Array(n); this.vx = new Float32Array(n); this.vz = new Float32Array(n); this.desiredVX = new Float32Array(n); this.desiredVZ = new Float32Array(n); this.frameX = new Float64Array(n); this.frameZ = new Float64Array(n); this.frameRot = new Float32Array(n); this.goalBest = new Float32Array(n).fill(Infinity); this.escaping = new Uint8Array(n); this.ghost = new Float32Array(n); this.blockedTime = new Float32Array(n); this.rideStage = new Int8Array(n).fill(-1); this.rideTime = new Float32Array(n); this.rideY = new Float32Array(n); this.rideFromX = new Float32Array(n); this.rideFromZ = new Float32Array(n); this.slideOwner = new Int32Array(Math.max(1, town.slides?.length ?? 0)).fill(-1); this.horseOwner = new Int32Array(Math.max(1, town.carousel?.count ?? 0)).fill(-1); this.goalAnchorZ = new Float32Array(n); this.buildSlot = new Int32Array(n).fill(-1); this.buildCheer = new Float32Array(n); this.goalStuck = new Float32Array(n); this.crossWait = new Float32Array(n); this.lastX = new Float32Array(n); this.lastZ = new Float32Array(n); this.targetX = new Float32Array(n); this.targetZ = new Float32Array(n); this.targetNode = new Int32Array(n); this.currentNode = new Int32Array(n); this.routeCursor = new Int32Array(n); this.routeLength = new Int32Array(n);
    const maxNodes = Math.max(1, this.town.graph.nodes.length); this.routes = new Int32Array(Math.max(1, n * maxNodes)); this.routeScratch = new Int32Array(maxNodes); this.pathScratch = { g: new Float64Array(maxNodes), parent: new Int32Array(maxNodes), open: new Int32Array(maxNodes), marks: new Uint8Array(maxNodes), nodeIndex: this.nodeIndex }; this.crossingStarted = new Uint8Array(n);
    this.activity = new Uint8Array(n); this.activityState = new Uint8Array(n); this.activityElapsed = new Float32Array(n); this.activityDuration = new Float32Array(n); this.activitySpot = new Int32Array(n); this.activityExit = new Uint8Array(n); this.lastActivity = new Int8Array(n); this.lastSpot = new Int32Array(n); this.repeatCount = new Uint8Array(n); this.seenActivities = new Uint32Array(n);
    this.energy = new Float32Array(n); this.warmth = new Float32Array(n); this.thirst = new Float32Array(n); this.social = new Float32Array(n); this.fun = new Float32Array(n); this.curiosity = new Float32Array(n); this.personality = new Float32Array(n); this.chatty = new Float32Array(n); this.playful = new Float32Array(n); this.friend = new Int32Array(n);
    this.seatOwner = new Int32Array(this.town.seats.length); this.seatSlot = new Int32Array(n); this.swingOwner = new Int32Array(this.town.swings?.length ?? 0); this.swingSlot = new Int32Array(n); this.doorOwner = new Int32Array(this.town.doors?.length ?? 0); this.doorSlot = new Int32Array(n); this.angelOwner = new Int32Array(this.town.angels?.length ?? 0); this.angelSlot = new Int32Array(n); this.queueOwner = new Int32Array(this.town.stall.queue.length); this.queueSlot = new Int32Array(n); this.shovelLine = new Int32Array(n); this.shovelPoint = new Int32Array(n); this.cocoaStage = new Uint8Array(n); this.feedStage = new Uint8Array(n); this.angelStage = new Uint8Array(n); this.swingStage = new Uint8Array(n); this.swingAlpha = new Float32Array(n); this.doorHidden = new Float32Array(n); this.cups = new Array<Entity | null>(n);
    const projectileCount = Math.max(1, Math.min(24, n * 2)); this.throwStage = new Uint8Array(n); this.throwTimer = new Float32Array(n); this.throwTarget = new Int32Array(n); this.throwReleased = new Uint8Array(n); this.projectiles = new Array<Entity>(0); this.projectileActive = new Uint8Array(projectileCount); this.projectileAge = new Float32Array(projectileCount); this.projectileDuration = new Float32Array(projectileCount); this.projectileSX = new Float32Array(projectileCount); this.projectileSY = new Float32Array(projectileCount); this.projectileSZ = new Float32Array(projectileCount); this.projectileTX = new Float32Array(projectileCount); this.projectileTY = new Float32Array(projectileCount); this.projectileTZ = new Float32Array(projectileCount);
    this.poseMode = new Uint8Array(n); this.poseTargetMode = new Uint8Array(n); this.poseValue = new Float32Array(n); this.poseTargetValue = new Float32Array(n); this.poseP2 = new Float32Array(n); this.poseTargetP2 = new Float32Array(n); this.posePhase = new Float32Array(n); this.choiceScores = new Float32Array(MAX_ACTIVITY); this.topScores = new Float32Array(3); this.topActivities = new Uint8Array(3); this.overlapX = new Float32Array(n); this.overlapZ = new Float32Array(n);
    this.targetNode.fill(-1); this.currentNode.fill(-1); this.activitySpot.fill(-1); this.lastActivity.fill(-1); this.lastSpot.fill(-1); this.seatSlot.fill(-1); this.swingSlot.fill(-1); this.doorSlot.fill(-1); this.angelSlot.fill(-1); this.queueSlot.fill(-1); this.throwTarget.fill(-1); this.seatOwner.fill(-1); this.swingOwner.fill(-1); this.doorOwner.fill(-1); this.angelOwner.fill(-1); this.queueOwner.fill(-1); this.friend.fill(-1); this.poseP2.fill(1); this.poseTargetP2.fill(1);
    for (let i = 0; i < n; i += 1) this.createPerson(i); this.heroEntities = this.entityList.filter((_, i) => this.people[i]?.hero === true); for (let i = 0; i < (this.town.swings?.length ?? 0); i += 1) this.prepareSwingSeat(i); this.createProps(); for (let i = 0; i < n; i += 1) { const f = this.people[i]!.friend; if (f !== undefined && f >= 0 && f < n) this.friend[i] = f; }
    for (let i = 0; i < n; i += 1) { const f = this.friend[i]!; if (f > i && (this.roles[i] === 'kid' || this.roles[f] === 'kid' || this.town.duel || (this.town.swings?.length ?? 0) > 1)) this.startFriendActivity(i, f); else if (this.activityState[i] === ActivityState.CHOOSE) this.startWander(i); }
  }

  private worldTime = 0;
  update(dt: number, time: number, reducedMotion: boolean): void { if (!(dt > 0) || !Number.isFinite(dt)) return; this.worldTime = Number.isFinite(time) ? Math.max(0, time) : this.worldTime + dt; this.refreshNeighbours(dt); const steps = Math.max(1, Math.min(8, Math.ceil(dt / (1 / 60)))); const stepDt = dt / steps; for (let step = 0; step < steps; step += 1) this.step(stepDt, reducedMotion); }

  /** Assign the single selected hero to the player controller; all other people remain autonomous. */
  setPlayerControl(entity: Entity | null): void {
    let next = -1;
    if (entity !== null) {
      const index = entityIndex(entity);
      for (let i = 0; i < this.count; i += 1) if (this.entityIndices[i] === index && this.people[i]?.hero) { next = i; break; }
    }
    if (next === this.playerIndex) return;
    if (this.playerIndex >= 0) this.resetAfterPlayerControl(this.playerIndex);
    this.playerIndex = next;
    if (next < 0) return;

    const i = next;
    this.releaseResources(i);
    this.activity[i] = Activity.WANDER;
    this.activityState[i] = ActivityState.ACTIVE;
    this.activityElapsed[i] = 0;
    this.activityDuration[i] = 0;
    this.activityExit[i] = 0;
    this.targetNode[i] = -1;
    this.routeCursor[i] = 0;
    this.routeLength[i] = 0;
    this.crossingStarted[i] = 0;
    this.vx[i] = 0;
    this.vz[i] = 0;
    this.desiredVX[i] = 0;
    this.desiredVZ[i] = 0;
    this.smoothPending[i] = 0;
    this.ghost[i] = 0;
    this.blockedTime[i] = 0;
    this.lastX[i] = this.x(i);
    this.lastZ[i] = this.z(i);
    this.requestPose(i, RIG.WALK, 0, 1);
  }

  /** Move the selected hero relative to the third-person camera, with axis sliding at static obstacles. */
  movePlayer(forward: number, strafe: number, cameraYaw: number, dt: number): void {
    const i = this.playerIndex;
    if (i < 0 || !(dt > 0) || !Number.isFinite(dt) || !Number.isFinite(cameraYaw)) return;
    const inputLength = Math.hypot(forward, strafe);
    const index = entityIndex(this.entityList[i]!);
    this.desiredVX[i] = 0;
    this.desiredVZ[i] = 0;
    this.vx[i] = 0;
    this.vz[i] = 0;
    this.requestPose(i, RIG.WALK, 0, 1);
    if (inputLength <= EPSILON) return;

    const inputScale = Math.min(1, 1 / inputLength);
    const fx = -Math.sin(cameraYaw);
    const fz = -Math.cos(cameraYaw);
    const rx = Math.cos(cameraYaw);
    const rz = -Math.sin(cameraYaw);
    const speed = 3.2;
    const vx = (fx * forward + rx * strafe) * inputScale * speed;
    const vz = (fz * forward + rz * strafe) * inputScale * speed;
    const x = this.c.Transform.x[index]!;
    const z = this.c.Transform.z[index]!;
    const candidateX = x + vx * dt;
    const candidateZ = z + vz * dt;
    const canStand = this.town.playerWalkable ?? this.town.walkable;
    let nextX = x;
    let nextZ = z;
    if (!canStand || canStand(candidateX, candidateZ)) {
      nextX = candidateX;
      nextZ = candidateZ;
    } else {
      if (canStand(candidateX, z)) nextX = candidateX;
      if (canStand(nextX, candidateZ)) nextZ = candidateZ;
    }
    this.c.Transform.x[index] = nextX;
    this.c.Transform.z[index] = nextZ;
    this.c.Transform.y[index] = finite(this.ground(nextX, nextZ), this.c.Transform.y[index] ?? 0);
    const actualVX = (nextX - x) / dt;
    const actualVZ = (nextZ - z) / dt;
    this.desiredVX[i] = actualVX;
    this.desiredVZ[i] = actualVZ;
    this.vx[i] = actualVX;
    this.vz[i] = actualVZ;
    if (Math.hypot(actualVX, actualVZ) > EPSILON) this.c.Transform.rotY[index] = heading(actualVX, actualVZ, this.c.Transform.rotY[index]!);
  }

  private resetAfterPlayerControl(i: number): void {
    this.releaseResources(i);
    this.activity[i] = Activity.WANDER;
    this.activityState[i] = ActivityState.CHOOSE;
    this.activityElapsed[i] = 0;
    this.activityDuration[i] = 0;
    this.activityExit[i] = 0;
    this.targetNode[i] = -1;
    this.routeCursor[i] = 0;
    this.routeLength[i] = 0;
    this.vx[i] = 0;
    this.vz[i] = 0;
    this.desiredVX[i] = 0;
    this.desiredVZ[i] = 0;
    this.smoothPending[i] = 0;
    this.requestPose(i, RIG.WALK, 0, 1);
  }

  positions(out: Float32Array): number { const limit = Math.min(this.count, out.length >> 1); for (let i = 0; i < limit; i += 1) { const index = entityIndex(this.entityList[i]!); out[i * 2] = finite(this.c.Transform.x[index]!, 0); out[i * 2 + 1] = finite(this.c.Transform.z[index]!, 0); } return this.count; }
  setTraffic(xz: Float32Array, headingValues: Float32Array, count: number): void { this.trafficXZ = xz; this.trafficHeading = headingValues; this.trafficCount = Math.max(0, Math.min(count | 0, Math.min(xz.length >> 1, headingValues.length))); }

  /**
   * Everyone else on foot (the other towns' villagers on shared bridges, strollers, commuters), as x/z pairs in a
   * stable order each frame; entries [selfStart, selfStart + selfCount) are this town's own people and are skipped.
   * They do not step aside for us, so we pass them.
   */
  setWalkers(xz: Float32Array, count: number, selfStart: number, selfCount: number): void {
    this.walkerXZ = xz;
    this.walkerCount = Math.max(0, Math.min(count | 0, xz.length >> 1));
    this.walkerSelf0 = selfStart;
    this.walkerSelf1 = selfStart + selfCount;
  }
  /**
   * The walking velocity eases towards the desired one (bounded acceleration). It runs after passing, not inside
   * computeDesired as before: there it came before any steering, so every step aside was thrown away and people met
   * head-on walked into each other (owner 2026-11-29).
   */
  private smoothVelocity(i: number, dt: number): void {
    const dvx = this.desiredVX[i]! - this.vx[i]!;
    const dvz = this.desiredVZ[i]! - this.vz[i]!;
    const delta = Math.hypot(dvx, dvz);
    const maxDelta = MAX_ACCEL * dt;
    if (delta > maxDelta) {
      this.vx[i] = this.vx[i]! + (dvx / delta) * maxDelta;
      this.vz[i] = this.vz[i]! + (dvz / delta) * maxDelta;
    } else {
      this.vx[i] = this.desiredVX[i]!;
      this.vz[i] = this.desiredVZ[i]!;
    }
  }
  private smoothPending = new Uint8Array(0);
  /** the last route asked for had no path (the goal is on a part of the walk the person cannot reach) */
  private routeFailed = new Uint8Array(0);
  /** times someone was held up over a second while trying to walk and had to slip through (probes) */
  stuckEvents = 0;
  private walkerXZ: Float32Array | null = null;
  private walkerCount = 0;
  private walkerSelf0 = 0;
  private walkerSelf1 = 0;
  /** the walkers' and road users' positions a frame ago and their velocities / whether they are really moving */
  private walkerPrev = new Float32Array(0);
  private walkerV = new Float32Array(0);
  private trafficPrev = new Float32Array(0);
  private trafficMoving = new Uint8Array(0);
  /** who each person is passing (-1 nobody; -2 - k the k-th other walker) and on which hand (+1 right, -1 left, 0 hold) */
  private passWith = new Int32Array(0);
  private passSide = new Int8Array(0);

  /** Velocities of the other walkers and which road users move, from last frame's positions (stable orders). */
  private refreshNeighbours(dt: number): void {
    if (this.smoothPending.length !== this.count) this.smoothPending = new Uint8Array(this.count);
    if (this.routeFailed.length !== this.count) this.routeFailed = new Uint8Array(this.count);
    const xz = this.walkerXZ;
    const n = this.walkerCount;
    if (xz && n > 0) {
      if (this.walkerPrev.length < n * 2) {
        this.walkerPrev = Float32Array.from(xz.subarray(0, n * 2));
        this.walkerV = new Float32Array(n * 2);
      }
      for (let k = 0; k < n * 2; k += 1) {
        this.walkerV[k] = (xz[k]! - this.walkerPrev[k]!) / dt;
        this.walkerPrev[k] = xz[k]!;
      }
    }
    const txz = this.trafficXZ;
    const m = this.trafficCount;
    if (txz && m > 0) {
      if (this.trafficPrev.length < m * 2) {
        this.trafficPrev = Float32Array.from(txz.subarray(0, m * 2));
        this.trafficMoving = new Uint8Array(m);
      }
      for (let v = 0; v < m; v += 1) {
        const d = Math.hypot(txz[v * 2]! - this.trafficPrev[v * 2]!, txz[v * 2 + 1]! - this.trafficPrev[v * 2 + 1]!);
        this.trafficMoving[v] = d / dt > 0.35 ? 1 : 0;
        this.trafficPrev[v * 2] = txz[v * 2]!;
        this.trafficPrev[v * 2 + 1] = txz[v * 2 + 1]!;
      }
    }
  }

  /**
   * Level crossings on this town's sidewalks. `wait[k]` is read every step (the caller rewrites it each frame): while it
   * is nonzero nobody starts across crossing k; they stop on the sidewalk at its wait line (see `holdForTrain`).
   */
  setRailCrossings(zones: readonly RailWalkZone[], wait: Uint8Array): void {
    this.railZones = zones;
    this.railWaitFlags = wait;
    if (this.railWait.length !== this.count) this.railWait = new Float32Array(this.count);
  }

  /** How many villagers are standing at a level crossing waiting for a train right now (probes). */
  get waitingForTrain(): number {
    let n = 0;
    for (let i = 0; i < this.railWait.length; i += 1) if (this.railWait[i]! > 0) n += 1;
    return n;
  }

  /** Append x, z of everyone waiting at a level crossing for a train (probes). */
  trainWaiters(out: number[]): void {
    for (let i = 0; i < this.railWait.length; i += 1) if (this.railWait[i]! > 0) out.push(this.x(i), this.z(i));
  }
  debug(i: number): { activity: string; mode: number; value: number; routine: number; needs: [number, number, number, number, number, number] } { if (i < 0 || i >= this.count) return { activity: 'wander', mode: RIG.WALK, value: 0, routine: this.routinePhase(), needs: [0, 0, 0, 0, 0, 0] }; return { activity: activityName(this.activity[i]!), mode: this.poseMode[i]!, value: this.poseValue[i]!, routine: this.routinePhase(), needs: [this.energy[i]!, this.warmth[i]!, this.thirst[i]!, this.social[i]!, this.fun[i]!, this.curiosity[i]!] }; }

  private createPerson(i: number): void {
    const person = this.people[i]!; const random = mulberry32(person.seed); this.random[i] = random; this.scale[i] = finite(person.scale, person.kind === 'child' ? 0.5 : 0.72); const role = this.roles[i]!; this.baseSpeed[i] = role === 'kid' ? 0.95 : role === 'elder' ? 0.45 : role === 'skater' ? 0.9 : role === 'shoveler' ? 0.3 : range(random, 0.5, 0.7); this.personality[i] = range(random, 0.8, 1.2); this.chatty[i] = range(random, 0.6, 1.4); this.playful[i] = range(random, 0.7, 1.35); this.energy[i] = range(random, 0.15, 0.48); this.warmth[i] = range(random, 0.2, 0.58); this.thirst[i] = range(random, 0.15, 0.52); this.social[i] = range(random, 0.15, 0.55); this.fun[i] = range(random, 0.15, 0.62); this.curiosity[i] = range(random, 0.2, 0.65);
    let x = this.town.graph.nodes.length > 0 ? this.nodeX(i % this.town.graph.nodes.length) : 0; let z = this.town.graph.nodes.length > 0 ? this.nodeZ(i % this.town.graph.nodes.length) : 0; let rotY = random() * TWO_PI; if (role === 'vendor') { x = this.town.stall.vendor[0]; z = this.town.stall.vendor[1]; rotY = this.facePoint(x, z, this.town.stall.face); } else if (role === 'caroler') { const spot = this.carolSpot(i); x = spot[0]; z = spot[1]; rotY = this.carolHeading(i); } else if (role === 'skater') { const a = random() * TWO_PI; x = this.town.pond.cx + Math.cos(a) * Math.max(0.1, this.town.pond.rx); z = this.town.pond.cz + Math.sin(a) * Math.max(0.1, this.town.pond.rz); this.activitySpot[i] = Math.round(a * 100000); rotY = heading(-Math.sin(a), Math.cos(a)); } else if (role === 'shoveler' && this.town.shovel?.[0]?.[0]) { x = this.town.shovel[0][0]![0]; z = this.town.shovel[0][0]![1]; rotY = heading(1, 0); }
    this.appearanceTint[i] = person.tint ?? 0x00ffffff; this.targetX[i] = x; this.targetZ[i] = z; const entity = this.world.create(); this.entityList[i] = entity; addComponent(this.c.Transform, entity, { x, y: finite(this.ground(x, z), 0), z, rotY, scale: this.scale[i]! }); addComponent(this.c.Renderable, entity, { mesh: person.mesh, flags: 0b11, tint: rigTintColor(this.appearanceTint[i]!, 1) }); addComponent(this.c.Sway, entity, { amplitude: rigAmplitude(RIG.WALK, 0), frequency: 1, phase: random() * TWO_PI }); const index = entityIndex(entity); this.entityIndices[i] = index; this.posePhase[i] = this.c.Sway.phase[index]!; this.lastX[i] = x; this.lastZ[i] = z; this.frameX[i] = x; this.frameZ[i] = z; this.activity[i] = role === 'vendor' ? Activity.VENDOR : role === 'caroler' ? Activity.CAROL : role === 'skater' ? Activity.SKATE : role === 'shoveler' ? Activity.SHOVEL : Activity.WANDER; this.activityState[i] = role === 'vendor' || role === 'caroler' || role === 'skater' ? ActivityState.ACTIVE : role === 'shoveler' ? ActivityState.APPROACH : ActivityState.CHOOSE; this.activityDuration[i] = role === 'vendor' ? 1e9 : role === 'caroler' ? 1e9 : role === 'skater' ? range(random, 30, 70) : role === 'shoveler' ? range(random, 35, 70) : 0;
  }
  private createProps(): void { for (let i = 0; i < this.count; i += 1) { this.cups[i] = null; if (this.world.aliveCount >= this.world.capacity) continue; const cup = this.world.create(); this.cups[i] = cup; addComponent(this.c.Transform, cup, { x: 0, y: -100, z: 0, rotY: 0, scale: this.scale[i]! }); addComponent(this.c.Renderable, cup, { mesh: this.props.cup, flags: 0, tint: rigTint(1) }); } for (let p = 0; p < this.projectileActive.length; p += 1) { if (this.world.aliveCount >= this.world.capacity) break; const entity = this.world.create(); this.projectiles.push(entity); addComponent(this.c.Transform, entity, { x: 0, y: -100, z: 0, rotY: 0, scale: 1 }); addComponent(this.c.Renderable, entity, { mesh: this.props.snowball, flags: 0, tint: rigTint(1) }); } }
  private prepareSwingSeat(slot: number): void { const swing = this.town.swings?.[slot]; if (!swing || !this.world.isAlive(swing.seat)) return; addComponent(this.c.Sway, swing.seat, { amplitude: rigAmplitude(RIG.SWING, Math.max(0, swing.pivotY - swing.groundY)), frequency: 1, phase: 0 }); addComponent(this.c.Renderable, swing.seat, { tint: rigTint(0) }); }
  private step(dt: number, reducedMotion: boolean): void { for (let i = 0; i < this.count; i += 1) this.frameRot[i] = this.c.Transform.rotY[this.entityIndices[i]!]!; this.driftNeeds(dt); this.carolPhase = wrap(this.carolPhase + dt * 1.5); for (let i = 0; i < this.count; i += 1) if (i !== this.playerIndex) this.updateActivity(i, dt, reducedMotion); for (let i = 0; i < this.count; i += 1) { this.frameX[i] = this.x(i); this.frameZ[i] = this.z(i); if (i !== this.playerIndex) this.computeDesired(i, dt); } this.applyPassing(); for (let i = 0; i < this.count; i += 1) if (this.smoothPending[i]) { this.smoothPending[i] = 0; this.smoothVelocity(i, dt); } for (let i = 0; i < this.count; i += 1) if (i !== this.playerIndex) this.move(i, dt); for (let i = 0; i < this.count; i += 1) { this.frameX[i] = this.x(i); this.frameZ[i] = this.z(i); } this.applyTinyOverlapCorrection(); for (let i = 0; i < this.count; i += 1) this.finishMotion(i, dt, reducedMotion); for (let i = 0; i < this.count; i += 1) { this.frameX[i] = this.x(i); this.frameZ[i] = this.z(i); } this.limitTurns(dt); this.updateSnowmen(dt); this.updateProjectiles(dt); this.writeSwingSeats(); }
  /** One turn budget per step however many systems steered the heading (locomotion, nav face, activity face). */
  private limitTurns(dt: number): void { const max = TURN_RATE * dt; for (let i = 0; i < this.count; i += 1) { if (this.activity[i] === Activity.RIDE && this.rideStage[i] === 1) continue; const index = this.entityIndices[i]!; const before = this.frameRot[i]!; const d = angleDelta(this.c.Transform.rotY[index]! - before); if (Math.abs(d) > max) this.c.Transform.rotY[index] = before + Math.sign(d) * max; } }
  private driftNeeds(dt: number): void { for (let i = 0; i < this.count; i += 1) { const role = this.roles[i]!; this.energy[i] = clamp(this.energy[i]! + (role === 'elder' ? 0.004 : 0.0017) * dt, 0, 1); this.warmth[i] = clamp(this.warmth[i]! + 0.0014 * dt, 0, 1); this.thirst[i] = clamp(this.thirst[i]! + 0.0022 * dt, 0, 1); this.social[i] = clamp(this.social[i]! + 0.0018 * dt, 0, 1); this.fun[i] = clamp(this.fun[i]! + 0.0015 * dt, 0, 1); this.curiosity[i] = clamp(this.curiosity[i]! + 0.0012 * dt, 0, 1); } }

  private updateActivity(i: number, dt: number, reducedMotion: boolean): void {
    if (this.unstick(i, dt)) return;
    // no walk leads there (the far side of a road with no zebra, another part of the town): do something else rather
    // than set off in a straight line at it
    if (this.routeFailed[i] === 1 && this.activityState[i] === ActivityState.APPROACH) { this.routeFailed[i] = 0; this.requestExit(i); return; }
    if (this.activityState[i] === ActivityState.CHOOSE) { this.chooseActivity(i); return; } if (this.activityState[i] === ActivityState.EXIT) { this.updateExit(i, dt); return; } if (this.activity[i] === Activity.VENDOR) { this.updateVendor(i, dt); return; } if (this.activity[i] === Activity.SKATE) { this.updateSkate(i, dt, reducedMotion); return; } if (this.activityState[i] === ActivityState.HIDDEN) { this.updateHidden(i, dt); return; } if (this.activity[i] === Activity.COCOA) { this.updateCocoa(i, dt); return; } if (this.activity[i] === Activity.BENCH) { this.updateBench(i, dt); return; } if (this.activity[i] === Activity.FEED) { this.updateFeed(i, dt); return; } if (this.activity[i] === Activity.ANGEL) { this.updateAngel(i, dt); return; } if (this.activity[i] === Activity.BUILD) { this.updateBuild(i, dt); return; } if (this.activity[i] === Activity.SLIDE) { this.updateSlide(i, dt); return; } if (this.activity[i] === Activity.RIDE) { this.updateRide(i, dt); return; } if (this.activity[i] === Activity.SWING) { this.updateSwing(i, dt, reducedMotion); return; } if (this.activity[i] === Activity.SNOWBALL || this.activity[i] === Activity.DUEL) { this.updateSnowball(i, dt); return; } if (this.activity[i] === Activity.SHOVEL) { this.updateShovel(i, dt); return; }
    if (this.activityState[i] === ActivityState.APPROACH && this.atGoal(i)) this.enterActive(i); if (this.activityState[i] === ActivityState.ACTIVE && this.shouldInterruptForNeed(i)) { this.requestExit(i); return; } if (this.activityState[i] === ActivityState.ACTIVE) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); if (this.activity[i] === Activity.CAROL) this.faceAngle(i, this.carolHeading(i), dt); if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); } if (this.activityState[i] !== ActivityState.EXIT && this.activityState[i] !== ActivityState.HIDDEN) this.requestActivityPose(i);
  }
  private shouldInterruptForNeed(i: number): boolean { const activity = this.activity[i]!; if (activity === Activity.CAROL && this.roles[i] === 'caroler') return false; if (this.energy[i]! > 0.85 && activity !== Activity.BENCH && activity !== Activity.FEED && activity !== Activity.COCOA && activity !== Activity.HOUSE) return true; if (this.warmth[i]! > 0.85 && activity !== Activity.FIRE && activity !== Activity.COCOA && activity !== Activity.HOUSE) return true; if (this.thirst[i]! > 0.85 && activity !== Activity.COCOA) return true; if (this.social[i]! > 0.85 && activity !== Activity.CHAT && activity !== Activity.CAROL && activity !== Activity.FEED && activity !== Activity.DUEL && activity !== Activity.WAVE) return true; if (this.fun[i]! > 0.85 && activity !== Activity.SWING && activity !== Activity.ANGEL && activity !== Activity.SNOWBALL && activity !== Activity.DUEL && activity !== Activity.SKATE) return true; if (this.curiosity[i]! > 0.85 && activity !== Activity.WANDER && activity !== Activity.SHOP) return true; return false; }
  private chooseActivity(i: number): void { const f = this.friend[i]!; if (f >= 0 && f < this.count && f !== i && (this.activityState[f] === ActivityState.CHOOSE || this.activityState[f] === ActivityState.EXIT) && (this.roles[i] === 'kid' || this.roles[f] === 'kid' || this.town.duel || (this.town.swings?.length ?? 0) > 1)) { this.startFriendActivity(i, f); return; } this.choiceScores.fill(-Infinity); this.topScores.fill(-Infinity); this.topActivities.fill(0); for (let activity = 0; activity < MAX_ACTIVITY; activity += 1) this.choiceScores[activity] = this.activityScore(i, activity); for (let activity = 0; activity < MAX_ACTIVITY; activity += 1) { const score = this.choiceScores[activity]!; if (!Number.isFinite(score)) continue; if (score > this.topScores[0]!) { this.topScores[2] = this.topScores[1]!; this.topActivities[2] = this.topActivities[1]!; this.topScores[1] = this.topScores[0]!; this.topActivities[1] = this.topActivities[0]!; this.topScores[0] = score; this.topActivities[0] = activity; } else if (score > this.topScores[1]!) { this.topScores[2] = this.topScores[1]!; this.topActivities[2] = this.topActivities[1]!; this.topScores[1] = score; this.topActivities[1] = activity; } else if (score > this.topScores[2]!) { this.topScores[2] = score; this.topActivities[2] = activity; } } let total = 0; for (let k = 0; k < 3; k += 1) if (Number.isFinite(this.topScores[k]!)) total += Math.max(0.05, this.topScores[k]!); if (!(total > 0)) { this.startWander(i); return; } let pick = this.random[i]!() * total; let chosen = this.topActivities[0]!; for (let k = 0; k < 3; k += 1) { const weight = Number.isFinite(this.topScores[k]!) ? Math.max(0.05, this.topScores[k]!) : 0; pick -= weight; if (pick <= 0) { chosen = this.topActivities[k]!; break; } } if (!this.startActivity(i, chosen)) this.startWander(i); }
  private activityScore(i: number, activity: number): number { const role = this.roles[i]!; if (activity === Activity.VENDOR) return role === 'vendor' ? 10 : Number.NEGATIVE_INFINITY; if (role === 'vendor') return Number.NEGATIVE_INFINITY; if (activity === Activity.BENCH && this.findFreeSeat() < 0) return Number.NEGATIVE_INFINITY; if (activity === Activity.FEED && (this.findFreeFeedSeat() < 0 || (role !== 'elder' && this.social[i]! < 0.55))) return Number.NEGATIVE_INFINITY; if (activity === Activity.SWING && this.findFreeSwing(i) < 0) return Number.NEGATIVE_INFINITY; if (activity === Activity.HOUSE && (this.town.doors?.length ?? 0) === 0) return Number.NEGATIVE_INFINITY; if (activity === Activity.ANGEL && (this.town.angels?.length ?? 0) === 0) return Number.NEGATIVE_INFINITY; if (activity === Activity.BUILD && this.findSnowmanSite() < 0) return Number.NEGATIVE_INFINITY; if (activity === Activity.SLIDE && ((this.town.slides?.length ?? 0) === 0 || (role !== 'kid' && this.playful[i]! < 0.7))) return Number.NEGATIVE_INFINITY; if (activity === Activity.RIDE && this.freeHorse() < 0) return Number.NEGATIVE_INFINITY; if (activity === Activity.SHOVEL && (role !== 'shoveler' || (this.town.shovel?.length ?? 0) === 0)) return Number.NEGATIVE_INFINITY; if (activity === Activity.DUEL && (this.town.duel === undefined || this.friend[i]! < 0)) return Number.NEGATIVE_INFINITY; if (activity === Activity.SKATE && (role !== 'skater' && this.town.pond.rx <= 0)) return Number.NEGATIVE_INFINITY; let score = 0.25 + this.personality[i]! * 0.15; switch (activity) { case Activity.WANDER: score += this.curiosity[i]! * 1.2 + this.fun[i]! * 0.2; break; case Activity.CHAT: score += this.social[i]! * 1.5 * this.chatty[i]!; break; case Activity.COCOA: score += this.thirst[i]! * 1.45 + this.warmth[i]! * 0.35; break; case Activity.BENCH: score += 0.5 + this.energy[i]! * (role === 'elder' ? 2.4 : 1.5); break; case Activity.FEED: score += (role === 'elder' ? 3.0 : 0.9) + this.social[i]! * 0.9; break; case Activity.FIRE: score += this.warmth[i]! * 1.6; break; case Activity.HOUSE: score += this.energy[i]! * 0.55 + this.warmth[i]! * 0.45; break; case Activity.ANGEL: score += this.fun[i]! * (role === 'kid' ? 2.2 : this.playful[i]! * 0.6); break; case Activity.BUILD: score += this.fun[i]! * (role === 'kid' ? 3.4 : 0.7 + this.playful[i]! * 1.1) + (this.snowmanBuilding() ? 1.0 : 0); break; case Activity.SLIDE: score += this.fun[i]! * (role === 'kid' ? 3.2 : 0.6); break; case Activity.RIDE: score += this.fun[i]! * (role === 'kid' ? 3.0 : 0.6 + this.playful[i]! * 0.9); break; case Activity.SWING: score += this.fun[i]! * (role === 'kid' ? 2.7 : this.playful[i]! * 0.9); break; case Activity.SNOWBALL: score += (role === 'kid' ? 3.6 + (this.kidsSnowballing() > 0 ? 1.2 : 0) : this.playful[i]! * 0.35) * this.fun[i]!; break; case Activity.DUEL: score += (this.roleIsFriendKid(i) ? 2.2 : 2.0) * this.fun[i]!; break; case Activity.SKATE: score += (role === 'skater' ? 2.5 : 0.45) * this.fun[i]!; break; case Activity.SHOVEL: score += role === 'shoveler' ? 3 : 0; break; case Activity.CAROL: score += role === 'caroler' ? 4.5 : 0.45 * this.social[i]!; break; case Activity.SHOP: score += this.curiosity[i]! * 1.3; break; case Activity.WAVE: score += this.social[i]! * 0.25; break; default: break; } if ((this.seenActivities[i]! & (1 << activity)) === 0) score += 2.8; if (this.lastActivity[i] === activity) score -= 0.45 + this.repeatCount[i]! * 0.35; return score + this.routineBias(i, activity) + (this.random[i]!() - 0.5) * 0.12; }

  /** Gentle schedule bias: needs still win, but the village has a believable morning/play/evening rhythm. */
  private routineBias(i: number, activity: number): number {
    const phase = this.routinePhase();
    const role = this.roles[i]!;
    let bias = 0;
    if (phase < 0.25) {
      if (activity === Activity.WANDER) bias += 0.3;
      if (activity === Activity.SHOP) bias += 0.45;
      if (activity === Activity.SHOVEL && role === 'shoveler') bias += 0.8;
    } else if (phase < 0.68) {
      if (activity === Activity.CHAT) bias += 0.3;
      if (activity === Activity.SHOP) bias += 0.2;
      if (role === 'kid' && KID_PLAY_ACTIVITIES.has(activity)) bias += 0.75;
      if (activity === Activity.CAROL && role === 'caroler') bias += 0.35;
    } else {
      if (activity === Activity.FIRE) bias += 0.55;
      if (activity === Activity.COCOA) bias += 0.45;
      if (activity === Activity.HOUSE) bias += 0.4;
      if (activity === Activity.BENCH) bias += 0.2;
      if (activity === Activity.FEED && role === 'elder') bias += 0.45;
    }
    if (role === 'caroler' && activity === Activity.CAROL) bias += phase >= 0.5 ? 0.35 : 0.1;
    if (role === 'shoveler' && activity === Activity.SHOVEL) bias += phase < 0.45 ? 0.45 : 0.15;
    return bias;
  }

  private routinePhase(): number { return ((this.worldTime % ROUTINE_CYCLE_SECONDS) + ROUTINE_CYCLE_SECONDS) % ROUTINE_CYCLE_SECONDS / ROUTINE_CYCLE_SECONDS; }

  private startActivity(i: number, activity: number): boolean {
    this.releaseResources(i); this.seenActivities[i] = this.seenActivities[i]! | (1 << activity); this.activityExit[i] = 0; this.activityElapsed[i] = 0; this.activitySpot[i] = -1; this.activity[i] = activity; this.activityState[i] = ActivityState.APPROACH; this.vx[i] = 0; this.vz[i] = 0; const random = this.random[i]!;
    switch (activity) {
      case Activity.WANDER: this.startWander(i); return true;
      case Activity.CHAT: { const node = this.randomSocialNode(i); if (node < 0) return false; this.activityDuration[i] = range(random, 12, 30); this.routeToNode(i, node); this.activitySpot[i] = node; return true; }
      case Activity.COCOA: this.activityDuration[i] = range(random, 16, 32); this.cocoaStage[i] = 0; this.activitySpot[i] = this.reserveQueue(i); this.routeToPoint(i, this.activitySpot[i]! >= 0 ? this.town.stall.queue[this.activitySpot[i]!]![0] : this.town.stall.vendor[0], this.activitySpot[i]! >= 0 ? this.town.stall.queue[this.activitySpot[i]!]![1] : this.town.stall.vendor[1], this.nodeForKey('stall')); return true;
      case Activity.BENCH: { const seat = this.reserveSeat(i, -1); if (seat < 0) return false; this.activitySpot[i] = seat; this.activityDuration[i] = range(random, this.roles[i] === 'elder' ? 30 : 15, this.roles[i] === 'elder' ? 70 : 45); const s = this.town.seats[seat]!; this.routeToPoint(i, s.x, s.z, this.seatNodes[seat]!); return true; }
      case Activity.FEED: { const seat = this.reserveSeat(i, 1); if (seat < 0) return false; this.activitySpot[i] = seat; this.activityDuration[i] = range(random, 20, 45); this.feedStage[i] = 0; const s = this.town.seats[seat]!; this.routeToPoint(i, s.x, s.z, this.seatNodes[seat]!); return true; }
      case Activity.FIRE: this.activityDuration[i] = range(random, 10, 24); this.routeToPoint(i, this.town.fire.x, this.town.fire.z, this.nodeForKey('fire')); return true;
      case Activity.HOUSE: { const slot = this.reserveDoor(i); if (slot < 0) return false; const door = this.town.doors![slot]!; this.activitySpot[i] = slot; this.activityDuration[i] = range(random, 8, 25); this.routeToPoint(i, door.x, door.z, this.nodeForKey(door.node)); return true; }
      case Activity.SLIDE: { const slides = this.town.slides!; let k = 0; for (let s = 1; s < slides.length; s += 1) if (distance(this.x(i), this.z(i), slides[s]!.x, slides[s]!.z) < distance(this.x(i), this.z(i), slides[k]!.x, slides[k]!.z)) k = s; const sl = slides[k]!; this.activitySpot[i] = k; this.rideStage[i] = -1; this.activityDuration[i] = range(random, 25, 45); const [fx, fz] = this.slideLocal(sl, 0.25 * ((i % 3) - 1), -1.55 - 0.45 * (i % 2)); this.routeToPoint(i, fx, fz, this.nearestNode(fx, fz)); return true; }
      case Activity.RIDE: { const k = this.freeHorse(); const car = this.town.carousel; if (k < 0 || !car) return false; this.horseOwner[k] = i; this.activitySpot[i] = k; this.rideStage[i] = -1; this.activityDuration[i] = range(random, 25, 45); const d = Math.max(EPSILON, distance(this.x(i), this.z(i), car.x, car.z)); const bx = car.x + (this.x(i) - car.x) / d * 3.15; const bz = car.z + (this.z(i) - car.z) / d * 3.15; this.routeToPoint(i, bx, bz, this.nearestNode(bx, bz)); return true; }
      case Activity.BUILD: { const slot = this.findSnowmanSite(); if (slot < 0) return false; const site = this.town.snowmen![slot]!; const a = site.builders * 2.1 + 0.9; site.builders += 1; this.buildSlot[i] = slot; this.buildCheer[i] = 0; this.activityDuration[i] = 75; const px = site.x + Math.cos(a) * 0.95; const pz = site.z + Math.sin(a) * 0.95; this.routeToPoint(i, px, pz, this.nearestNode(px, pz)); return true; }
      case Activity.ANGEL: { const slot = this.reserveAngel(i); if (slot < 0) return false; const angel = this.town.angels![slot]!; this.activitySpot[i] = slot; this.activityDuration[i] = range(random, 6, 14); this.angelStage[i] = 0; this.routeToPoint(i, angel.x, angel.z, this.nearestNode(angel.x, angel.z)); return true; }
      case Activity.SWING: { const slot = this.findFreeSwing(i); if (slot < 0) return false; this.swingOwner[slot] = i; this.swingSlot[i] = slot; this.activitySpot[i] = slot; this.activityDuration[i] = range(random, 15, 40); this.swingStage[i] = 0; this.swingAlpha[i] = 0; const swing = this.town.swings![slot]!; this.routeToPoint(i, swing.x, swing.z, this.nearestNode(swing.x, swing.z)); return true; }
      case Activity.SNOWBALL: { this.activityDuration[i] = range(random, 22, 42); this.routeToPoint(i, (this.town.snowball.teamA[0] + this.town.snowball.teamB[0]) * 0.5, (this.town.snowball.teamA[1] + this.town.snowball.teamB[1]) * 0.5, this.nodeForKey('snowball')); return true; }
      case Activity.DUEL: { const f = this.friend[i]!; if (!this.town.duel || f < 0) return false; this.activityDuration[i] = range(random, 25, 42); const point = i < f ? this.town.duel.a : this.town.duel.b; this.routeToPoint(i, point[0], point[1], this.nearestNode(point[0], point[1])); this.activitySpot[i] = i < f ? 0 : 1; return true; }
      case Activity.SHOVEL: { const lines = this.town.shovel?.length ?? 0; if (lines === 0) return false; const line = Math.floor(random() * lines) % lines; const point = this.town.shovel![line]![0]; if (!point) return false; this.shovelLine[i] = line; this.shovelPoint[i] = 0; this.activityDuration[i] = range(random, 35, 70); this.routeToPoint(i, point[0], point[1], this.nearestNode(point[0], point[1])); return true; }
      case Activity.CAROL: this.activityDuration[i] = this.roles[i] === 'caroler' ? 1e9 : range(random, 20, 45); { const spot = this.carolSpot(i); this.routeToPoint(i, spot[0], spot[1], this.nodeForKey('carol')); } return true;
      case Activity.SHOP: { if (this.town.shops.length === 0) return false; const slot = Math.floor(random() * this.town.shops.length) % this.town.shops.length; const shop = this.town.shops[slot]!; this.activitySpot[i] = slot; this.activityDuration[i] = range(random, 5, 14); this.routeToPoint(i, shop.x, shop.z, this.shopNodes[slot]!); return true; }
      case Activity.WAVE: this.activityDuration[i] = range(random, 1, 2); return true;
      default: return false;
    }
  }
  private startWander(i: number): void { this.releaseResources(i); this.seenActivities[i] = this.seenActivities[i]! | (1 << Activity.WANDER); this.activity[i] = Activity.WANDER; this.activityState[i] = ActivityState.APPROACH; this.activityExit[i] = 0; this.activityElapsed[i] = 0; this.activityDuration[i] = range(this.random[i]!, 5, 16); const node = this.randomNodeOther(i); this.activitySpot[i] = node; this.routeToNode(i, node); }
  private startFriendActivity(i: number, f: number): void { this.releaseResources(i); this.releaseResources(f); const random = this.random[i]!; let activity: number = Activity.WANDER; const kidPair = this.roles[i] === 'kid' || this.roles[f] === 'kid'; const elderPair = this.roles[i] === 'elder' && this.roles[f] === 'elder'; /* owner: kids really play snowball, the elders sit and feed the pigeons, Mỹ Ngọc and Thùy Trang throw snowballs together */ if (elderPair) { const a = this.findFreeFeedSeat() >= 0 && random() < 0.7 && this.startActivity(i, Activity.FEED); const b = a && this.startActivity(f, Activity.FEED); if (!a) this.startWander(i); if (!b) this.startWander(f); return; } if (kidPair && this.freeHorse() >= 0 && random() < 0.2) { const a = this.startActivity(i, Activity.RIDE); const b = a && this.startActivity(f, Activity.RIDE); if (!a) this.startWander(i); if (!b) this.startWander(f); return; } if (kidPair && (this.town.slides?.length ?? 0) > 0 && random() < 0.25) { const a = this.startActivity(i, Activity.SLIDE); const b = a && this.startActivity(f, Activity.SLIDE); if (!a) this.startWander(i); if (!b) this.startWander(f); return; } if (kidPair && this.findSnowmanSite() >= 0 && random() < 0.35) { const a = this.startActivity(i, Activity.BUILD); const b = a && this.startActivity(f, Activity.BUILD); if (!a) this.startWander(i); if (!b) this.startWander(f); return; } if (kidPair && random() < 0.6) { const a = this.startActivity(i, Activity.SNOWBALL); const b = this.startActivity(f, Activity.SNOWBALL); if (!a) this.startWander(i); if (!b) this.startWander(f); else if (a) this.activityDuration[f] = this.activityDuration[i]!; return; } if (this.town.duel && random() < (kidPair ? 0.4 : 0.55)) activity = Activity.DUEL; else if ((this.town.swings?.length ?? 0) > 1 && random() < 0.75) activity = Activity.SWING; else if (this.town.angels?.length && random() < 0.35) activity = Activity.ANGEL; if (activity === Activity.DUEL) { if (!this.startActivity(i, Activity.DUEL)) { this.startWander(i); this.startWander(f); return; } if (!this.startActivity(f, Activity.DUEL)) this.startWander(f); else this.activityDuration[f] = this.activityDuration[i]!; return; } if (activity === Activity.SWING) { const a = this.findFreeSwing(i); const b = a >= 0 ? this.town.swings?.[a]?.pair ?? -1 : -1; if (a < 0 || b < 0 || b >= (this.town.swings?.length ?? 0) || this.swingOwner[b]! >= 0) { this.startWander(i); this.startWander(f); return; } this.swingOwner[a] = i; this.swingOwner[b] = f; this.swingSlot[i] = a; this.swingSlot[f] = b; this.seenActivities[i] = this.seenActivities[i]! | (1 << Activity.SWING); this.seenActivities[f] = this.seenActivities[f]! | (1 << Activity.SWING); this.activity[i] = Activity.SWING; this.activity[f] = Activity.SWING; this.activityState[i] = ActivityState.APPROACH; this.activityState[f] = ActivityState.APPROACH; this.activityDuration[i] = this.activityDuration[f] = range(random, 15, 40); this.activitySpot[i] = a; this.activitySpot[f] = b; const sa = this.town.swings![a]!; const sb = this.town.swings![b]!; this.routeToPoint(i, sa.x, sa.z, this.nearestNode(sa.x, sa.z)); this.routeToPoint(f, sb.x, sb.z, this.nearestNode(sb.x, sb.z)); return; } const node = this.randomNodeOther(i); this.seenActivities[i] = this.seenActivities[i]! | (1 << Activity.WANDER); this.seenActivities[f] = this.seenActivities[f]! | (1 << Activity.WANDER); this.activity[i] = Activity.WANDER; this.activity[f] = Activity.WANDER; this.activityState[i] = ActivityState.APPROACH; this.activityState[f] = ActivityState.APPROACH; this.activityDuration[i] = this.activityDuration[f] = range(random, 10, 24); this.activitySpot[i] = node; this.activitySpot[f] = node; this.routeToNode(i, node); this.routeToNode(f, node); }

  private enterActive(i: number): void { this.activityState[i] = ActivityState.ACTIVE; this.activityElapsed[i] = 0; this.vx[i] = 0; this.vz[i] = 0; }
  private requestExit(i: number): void { if (this.activityState[i] === ActivityState.EXIT || this.activityState[i] === ActivityState.HIDDEN) return; if (this.activity[i] === Activity.HOUSE) { this.activityState[i] = ActivityState.HIDDEN; this.doorHidden[i] = this.activityDuration[i]!; this.c.Renderable.flags[entityIndex(this.entityList[i]!)] = 0; return; } this.activityExit[i] = 1; this.activityState[i] = ActivityState.EXIT; this.activityElapsed[i] = 0; if (this.activity[i] === Activity.ANGEL) { this.angelStage[i] = 2; this.requestPose(i, RIG.CROUCH, 0.7, 1); } else this.requestPose(i, RIG.WALK, 0, this.activity[i] === Activity.SWING ? 0 : 1); }
  private updateExit(i: number, dt: number): void { if (this.activity[i] === Activity.ANGEL) { if (this.angelStage[i] === 2) { if (this.poseMode[i] === RIG.CROUCH && this.poseValue[i]! >= 0.65) { this.angelStage[i] = 3; this.requestPose(i, RIG.CHEER, 0.55, 1); } return; } if (this.angelStage[i] === 3) { if (this.poseMode[i] === RIG.CHEER && this.poseValue[i]! >= 0.45) { this.angelStage[i] = 4; this.requestPose(i, RIG.WALK, 0, 1); } return; } }
    if (this.activity[i] === Activity.SWING) { this.swingAlpha[i] = approach(this.swingAlpha[i]!, 0, 0.85 / 3 * dt); this.requestPose(i, RIG.WALK, 0, 0); if (this.poseMode[i] === RIG.WALK && this.poseValue[i]! <= 0.06 && this.swingAlpha[i]! <= 0.01 && this.atGoal(i)) this.finishActivity(i); return; }
    if (this.poseValue[i]! <= 0.06 && this.poseMode[i] === RIG.WALK) this.finishActivity(i); }
  private updateHidden(i: number, dt: number): void { this.doorHidden[i] = Math.max(0, this.doorHidden[i]! - dt); if (this.doorHidden[i]! <= 0) { const slot = this.doorSlot[i]!; const door = slot >= 0 ? this.town.doors?.[slot] : undefined; if (door) { this.setPosition(i, door.x, door.z); this.c.Renderable.flags[entityIndex(this.entityList[i]!)] = 0b11; } this.activityState[i] = ActivityState.EXIT; this.requestPose(i, RIG.WALK, 0, 1); } }
  private finishActivity(i: number): void { const old = this.activity[i]!; const spot = this.activitySpot[i]!; if (this.lastActivity[i] === old && this.lastSpot[i] === spot) this.repeatCount[i] = Math.min(255, this.repeatCount[i]! + 1); else this.repeatCount[i] = 0; this.lastActivity[i] = old; this.lastSpot[i] = spot; this.releaseResources(i); this.activity[i] = Activity.WANDER; this.activityState[i] = ActivityState.CHOOSE; this.activityExit[i] = 0; this.activityElapsed[i] = 0; this.swingAlpha[i] = 0; this.vx[i] = 0; this.vz[i] = 0; this.poseTargetP2[i] = 1; this.hideCup(i); }
  private updateVendor(i: number, dt: number): void { const index = entityIndex(this.entityList[i]!); this.c.Transform.x[index] = this.town.stall.vendor[0]; this.c.Transform.z[index] = this.town.stall.vendor[1]; this.c.Transform.y[index] = finite(this.ground(this.town.stall.vendor[0], this.town.stall.vendor[1]), 0); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, this.facePoint(this.x(i), this.z(i), this.town.stall.face), TURN_RATE * dt); this.requestPose(i, RIG.TALK, this.queueHasOwner() ? 0.7 : 0, 1); }

  private updateCocoa(i: number, dt: number): void { const stage = this.cocoaStage[i]!; if (this.activityState[i] === ActivityState.APPROACH) { this.requestPose(i, stage === 1 ? RIG.HOLD : RIG.WALK, stage === 1 ? 0.25 : 0, 1); if (this.atGoal(i)) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; if (stage === 0 && this.activityElapsed[i]! > 1.2) { const seat = this.reserveSeat(i, -1); if (seat >= 0) { this.activitySpot[i] = seat; this.cocoaStage[i] = 1; this.activityElapsed[i] = 0; const s = this.town.seats[seat]!; this.routeToPoint(i, s.x, s.z, this.seatNodes[seat]!); this.showCup(i); } else if (this.activityElapsed[i]! > 3) this.requestExit(i); } else if (stage === 1 && distance(this.x(i), this.z(i), this.targetX[i]!, this.targetZ[i]!) < 0.06) { this.cocoaStage[i] = 2; this.activityState[i] = ActivityState.ACTIVE; this.activityElapsed[i] = 0; this.vx[i] = 0; this.vz[i] = 0; } } return; } if (this.activityState[i] === ActivityState.ACTIVE) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); const seat = this.seatSlot[i]! >= 0 ? this.town.seats[this.seatSlot[i]!] : undefined; if (seat) this.faceAngle(i, seat.rotY, dt); if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); else this.requestPose(i, RIG.SIT, 2.35, 1); } }

  private updateBench(i: number, dt: number): void { const slot = this.seatSlot[i]!; const seat = slot >= 0 ? this.town.seats[slot] : undefined; if (!seat) { this.requestExit(i); return; } if (this.activityState[i] === ActivityState.APPROACH) { this.faceAngle(i, seat.rotY, dt); if (distance(this.x(i), this.z(i), seat.x, seat.z) < 0.6) this.requestPose(i, RIG.SIT, 1, 1); if (this.atGoal(i)) { this.enterActive(i); this.requestPose(i, RIG.SIT, 2.2, 1); } return; } if (this.activityState[i] === ActivityState.ACTIVE) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); this.faceAngle(i, seat.rotY, dt); if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); else this.requestPose(i, RIG.SIT, 2.2, 1); } }
  private updateFeed(i: number, dt: number): void { if (this.activityState[i] === ActivityState.APPROACH) { const seat = this.seatSlot[i]! >= 0 ? this.town.seats[this.seatSlot[i]!] : undefined; if (seat) this.faceAngle(i, seat.rotY, dt); if (distance(this.x(i), this.z(i), this.targetX[i]!, this.targetZ[i]!) < 0.6) this.requestPose(i, RIG.SIT, 1, 1); if (this.atGoal(i)) { this.enterActive(i); this.feedStage[i] = 0; } return; } if (this.activityState[i] === ActivityState.ACTIVE) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); const seat = this.seatSlot[i]! >= 0 ? this.town.seats[this.seatSlot[i]!] : undefined; if (seat) this.faceAngle(i, seat.rotY, dt); if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); else { if (this.feedStage[i] === 0 && this.activityElapsed[i]! > 0.8) this.feedStage[i] = 1; this.requestPose(i, this.feedStage[i] ? RIG.FEED : RIG.SIT, 1, 1); } } }
  private freeHorse(): number { const car = this.town.carousel; if (!car) return -1; for (let k = 0; k < car.count; k += 1) if (this.horseOwner[k]! < 0) return k; return -1; }
  private slideLocal(sl: SlideSpot, lx: number, lz: number): [number, number] { const c = Math.cos(sl.rotY); const s = Math.sin(sl.rotY); return [sl.x + c * lx + s * lz, sl.z - s * lx + c * lz]; }
  /** Hold someone in place (they are on a ladder, a chute or a horse): no steering, no shoving. */
  private pin(i: number, x: number, z: number): void { this.setPosition(i, x, z); this.targetX[i] = x; this.targetZ[i] = z; this.routeLength[i] = 0; this.routeCursor[i] = 0; this.vx[i] = 0; this.vz[i] = 0; this.desiredVX[i] = 0; this.desiredVZ[i] = 0; this.ghost[i] = Math.max(this.ghost[i]!, 0.3); }
  /** Slide: wait at the ladder, climb, sit at the top, whoosh down, cheer, walk round and queue again. One at a time. */
  private updateSlide(i: number, dt: number): void {
    const sl = this.town.slides?.[this.activitySpot[i]!]; if (!sl) { this.requestExit(i); return; }
    if (this.activityState[i] === ActivityState.APPROACH) { if (this.atGoal(i)) { this.enterActive(i); this.rideStage[i] = 0; this.rideTime[i] = 0; } return; }
    if (this.activityState[i] !== ActivityState.ACTIVE) return;
    this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); this.rideTime[i] = this.rideTime[i]! + dt;
    const k = this.activitySpot[i]!; const st = this.rideStage[i]!; const t = this.rideTime[i]!; const hip = 0.42 * this.scale[i]! * 0.95;
    const next = (stage: number): void => { this.rideStage[i] = stage; this.rideTime[i] = 0; };
    if (st === 0) { this.faceAngle(i, sl.rotY, dt); this.requestPose(i, RIG.WALK, 0, 1); if (this.activityElapsed[i]! >= this.activityDuration[i]!) { this.requestExit(i); return; } if (this.slideOwner[k]! < 0) { this.slideOwner[k] = i; const [fx, fz] = this.slideLocal(sl, 0, -1.35); this.rideFromX[i] = fx; this.rideFromZ[i] = fz; next(1); } return; }
    if (st === 1) { const u = Math.min(1, t / 1.7); const [x, z] = this.slideLocal(sl, 0, -1.35 + 0.8 * u); this.pin(i, x, z); this.rideY[i] = sl.groundY + 1.3 * u; this.faceAngle(i, sl.rotY, dt); this.requestPose(i, RIG.CLIMB, 1, 1); if (u >= 1) next(2); return; }
    if (st === 2) { const [x, z] = this.slideLocal(sl, 0, -0.2); this.pin(i, x, z); this.rideY[i] = sl.groundY + 1.33 - hip; this.faceAngle(i, sl.rotY, dt); this.requestPose(i, RIG.SIT, 1, 1); if (t > 0.6) next(3); return; }
    if (st === 3) { const u = Math.min(1, Math.pow(t / 1.1, 1.5)); const [x, z] = this.slideLocal(sl, 0, -0.2 + 2.05 * u); this.pin(i, x, z); this.rideY[i] = sl.groundY + (1.33 - 1.0 * u) - hip; this.requestPose(i, RIG.SIT, 1, 1); if (u >= 1) { this.slideOwner[k] = -1; next(4); } return; }
    if (st === 4) { this.requestPose(i, RIG.CHEER, 1, 1); if (t > 0.9) { const [wx, wz] = this.slideLocal(sl, (i & 1) ? 1.0 : -1.0, 0.4); this.routeToPoint(i, wx, wz, -1); next(5); } return; }
    if (st === 5) { this.requestPose(i, RIG.WALK, 0, 1); if (distance(this.x(i), this.z(i), this.targetX[i]!, this.targetZ[i]!) < 0.3 || t > 4) { const [fx, fz] = this.slideLocal(sl, 0.25 * ((i % 3) - 1), -1.6); this.routeToPoint(i, fx, fz, -1); next(6); } return; }
    if (st === 6) { this.requestPose(i, RIG.WALK, 0, 1); if (distance(this.x(i), this.z(i), this.targetX[i]!, this.targetZ[i]!) < 0.3 || t > 5) next(0); }
  }
  /** Carousel: step up onto a horse, ride it round (it bobs on its pole), step down when the ride is over. */
  private updateRide(i: number, dt: number): void {
    const car = this.town.carousel; const k = this.activitySpot[i]!; if (!car || this.horseOwner[k] !== i) { this.requestExit(i); return; }
    if (this.activityState[i] === ActivityState.APPROACH) { if (this.atGoal(i)) { this.enterActive(i); this.rideStage[i] = 0; this.rideTime[i] = 0; this.rideFromX[i] = this.x(i); this.rideFromZ[i] = this.z(i); this.rideY[i] = finite(this.ground(this.x(i), this.z(i)), 0); } return; }
    if (this.activityState[i] !== ActivityState.ACTIVE) return;
    this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); this.rideTime[i] = this.rideTime[i]! + dt;
    const out = this.seatScratch; car.seat(k, out); const hip = 0.42 * this.scale[i]! * 0.95; const g = finite(this.ground(this.rideFromX[i]!, this.rideFromZ[i]!), 0); const st = this.rideStage[i]!; const t = this.rideTime[i]!;
    const index = entityIndex(this.entityList[i]!);
    if (st === 0) { const u = Math.min(1, t / 0.9); const e = u * u * (3 - 2 * u); this.pin(i, this.rideFromX[i]! + (out[0]! - this.rideFromX[i]!) * e, this.rideFromZ[i]! + (out[2]! - this.rideFromZ[i]!) * e); this.rideY[i] = g + (out[1]! - hip - g) * e; this.faceAngle(i, out[3]!, dt * 2); this.requestPose(i, RIG.RIDE, 1, 0); if (u >= 1) { this.rideStage[i] = 1; this.rideTime[i] = 0; } return; }
    if (st === 1) { this.pin(i, out[0]!, out[2]!); this.rideY[i] = out[1]! - hip; this.c.Transform.rotY[index] = out[3]!; this.requestPose(i, RIG.RIDE, 1, 0); if (this.activityElapsed[i]! >= this.activityDuration[i]!) { const d = Math.max(EPSILON, distance(out[0]!, out[2]!, car.x, car.z)); this.rideFromX[i] = car.x + (out[0]! - car.x) / d * 3.15; this.rideFromZ[i] = car.z + (out[2]! - car.z) / d * 3.15; this.rideStage[i] = 2; this.rideTime[i] = 0; } return; }
    if (st === 2) { const u = Math.min(1, t / 0.9); const e = u * u * (3 - 2 * u); this.pin(i, out[0]! + (this.rideFromX[i]! - out[0]!) * e, out[2]! + (this.rideFromZ[i]! - out[2]!) * e); this.rideY[i] = out[1]! - hip + (g - (out[1]! - hip)) * e; this.requestPose(i, RIG.WALK, 0, 1); if (u >= 1) { this.horseOwner[k] = -1; this.rideStage[i] = -1; this.requestExit(i); } }
  }
  private findSnowmanSite(): number { const sites = this.town.snowmen; if (!sites) return -1; let best = -1; for (let k = 0; k < sites.length; k += 1) { const s = sites[k]!; if (s.progress >= 1 || s.melt > 0 || s.builders >= 3) continue; if (best < 0 || s.builders > sites[best]!.builders) best = k; } return best; }
  private snowmanBuilding(): boolean { return !!this.town.snowmen?.some((s) => s.builders > 0 && s.progress < 1); }
  /** Building: crouch and pat the snow, the snowman grows with every builder; when it is done everyone cheers and goes. */
  private updateBuild(i: number, dt: number): void { const site = this.town.snowmen?.[this.buildSlot[i]!]; if (!site) { this.requestExit(i); return; } if (this.activityState[i] === ActivityState.APPROACH) { if (this.atGoal(i)) this.enterActive(i); return; } if (this.activityState[i] !== ActivityState.ACTIVE) return; this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); this.faceToward(i, site.x, site.z, dt); if (site.progress >= 1) { this.buildCheer[i] = this.buildCheer[i]! + dt; this.requestPose(i, RIG.CHEER, 1, 1); if (this.buildCheer[i]! > 2.6) this.requestExit(i); return; } const before = site.progress; site.progress = Math.min(1, site.progress + dt / 55); if (before < 1 && site.progress >= 1) { site.hold = 120 + (((site.x * 13.7 + site.z * 7.1) % 1) + 1) % 1 * 60; site.melt = 0; } this.requestPose(i, (Math.floor(this.activityElapsed[i]! / 3) & 1) === 0 ? RIG.CROUCH : RIG.SHOVEL, 0.85, 1); if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); }
  /** Snowmen stand for a couple of minutes once finished, then melt away and the spot is free again. */
  private updateSnowmen(dt: number): void { const sites = this.town.snowmen; if (!sites) return; for (const s of sites) { const index = entityIndex(s.entity); if (s.progress >= 1 && s.melt <= 0) { s.hold -= dt; if (s.hold <= 0) s.melt = 1; } if (s.melt > 0) { s.melt = Math.max(0, s.melt - dt / 3); if (s.melt <= 0) { s.progress = 0; s.hold = 0; } } const p = s.progress; this.c.Renderable.flags[index] = p > 0 ? 0b11 : 0; if (p <= 0) continue; this.c.Renderable.mesh[index] = p < 0.45 ? s.stages[0] : p < 1 ? s.stages[1] : s.stages[2]; const grow = p < 0.45 ? 0.35 + (p / 0.45) * 0.65 : 1; this.c.Transform.scale[index] = grow * (s.melt > 0 ? 0.3 + 0.7 * s.melt : 1); } }
  private updateAngel(i: number, dt: number): void { if (this.activityState[i] === ActivityState.APPROACH) { const angel = this.town.angels?.[this.activitySpot[i]!]; if (angel) { const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, angel.rotY, TURN_RATE * dt); } if (distance(this.x(i), this.z(i), this.targetX[i]!, this.targetZ[i]!) < 0.6) this.requestPose(i, RIG.SIT, 1, 1); if (this.atGoal(i)) { this.enterActive(i); this.angelStage[i] = 0; } return; } if (this.activityState[i] === ActivityState.ACTIVE) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); else { if (this.angelStage[i] === 0 && this.activityElapsed[i]! > 0.8) this.angelStage[i] = 1; this.requestPose(i, this.angelStage[i] ? RIG.LIE : RIG.SIT, 1, 1); } } }
  private updateSwing(i: number, dt: number, reducedMotion: boolean): void { const slot = this.swingSlot[i]!; const swing = slot >= 0 ? this.town.swings?.[slot] : undefined; if (!swing) { this.requestExit(i); return; } const index = entityIndex(this.entityList[i]!); if (this.activityState[i] === ActivityState.APPROACH) { if (distance(this.x(i), this.z(i), swing.x, swing.z) < 0.6) this.requestPose(i, RIG.SIT, 1, 1); if (this.atGoal(i)) { this.enterActive(i); this.swingStage[i] = 0; this.swingAlpha[i] = 0; } return; } if (this.activityState[i] === ActivityState.ACTIVE) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; if (this.activityElapsed[i]! >= this.activityDuration[i]!) { this.swingStage[i] = 2; this.targetX[i] = swing.x - Math.sin(swing.rotY) * 0.6; this.targetZ[i] = swing.z - Math.cos(swing.rotY) * 0.6; this.routeToPoint(i, this.targetX[i]!, this.targetZ[i]!, this.nearestNode(this.targetX[i]!, this.targetZ[i]!)); this.requestExit(i); return; } if (this.swingStage[i] === 0 && this.activityElapsed[i]! > 0.7) this.swingStage[i] = 1; if (this.swingStage[i]) this.swingAlpha[i] = approach(this.swingAlpha[i]!, reducedMotion ? 0.25 : 0.85, 0.85 / 3 * dt); this.requestPose(i, this.swingStage[i] ? RIG.SWING : RIG.SIT, this.swingStage[i] ? swingPivot(swing.pivotY, swing.groundY, this.scale[i]!) : 1, this.swingAlpha[i]!); } this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, swing.rotY, TURN_RATE * dt); }
  private updateSnowball(i: number, dt: number): void { if (this.activityState[i] === ActivityState.APPROACH) { if (this.atGoal(i)) this.enterActive(i); return; } if (this.activityState[i] !== ActivityState.ACTIVE) return; this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); const target = this.chooseThrowTarget(i); if (target >= 0) { this.throwTarget[i] = target; this.faceToward(i, this.x(target), this.z(target), dt); } this.throwTimer[i] = this.throwTimer[i]! - dt; if (this.throwStage[i] === 0 && this.throwTimer[i]! <= 0) { this.throwStage[i] = 1; this.throwTimer[i] = 0.68; this.throwReleased[i] = 0; this.requestPose(i, RIG.CROUCH, 1, 1); } else if (this.throwStage[i] === 1) { this.throwTimer[i] = this.throwTimer[i]! - dt; if (this.throwTimer[i]! <= 0) { this.throwStage[i] = 2; this.throwTimer[i] = 0.42; this.requestPose(i, RIG.THROW, 1, 1); } } else if (this.throwStage[i] === 2) { this.throwTimer[i] = this.throwTimer[i]! - dt; if (!this.throwReleased[i] && this.poseMode[i] === RIG.THROW && this.poseValue[i]! > 0.45) { this.throwReleased[i] = 1; this.launchSnowball(i, target); } if (this.throwTimer[i]! <= 0) { this.throwStage[i] = 3; this.throwTimer[i] = 0.45; this.requestPose(i, RIG.CHEER, 0.7, 1); } } else { this.throwTimer[i] = this.throwTimer[i]! - dt; if (this.throwTimer[i]! <= 0) { this.throwStage[i] = 0; this.throwTimer[i] = range(this.random[i]!, 1.3, 2.6); this.requestPose(i, RIG.WALK, 0, 1); } } if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); }
  private updateShovel(i: number, dt: number): void { const line = this.town.shovel?.[this.shovelLine[i]!]; if (!line || line.length === 0) { this.requestExit(i); return; } if (this.activityState[i] === ActivityState.APPROACH && this.atGoal(i)) this.enterActive(i); if (this.activityState[i] === ActivityState.ACTIVE) { this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); this.requestPose(i, RIG.SHOVEL, 1, 1); if (this.atGoal(i)) { this.shovelPoint[i] = (this.shovelPoint[i]! + 1) % line.length; const point = line[this.shovelPoint[i]!]!; this.routeToPoint(i, point[0], point[1], this.nearestNode(point[0], point[1])); } if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); } }
  private updateSkate(i: number, dt: number, reducedMotion: boolean): void { { const p = this.town.pond; const qx = (this.x(i) - p.cx) / Math.max(0.1, p.rx); const qz = (this.z(i) - p.cz) / Math.max(0.1, p.rz); if (qx * qx + qz * qz > 1.35) { if (this.activityState[i] !== ActivityState.APPROACH) { this.activityState[i] = ActivityState.APPROACH; const a = Math.atan2(qz, qx); const ex = p.cx + Math.cos(a) * p.rx * 0.85; const ez = p.cz + Math.sin(a) * p.rz * 0.85; this.routeToPoint(i, ex, ez, this.nearestNode(ex, ez)); } this.requestPose(i, RIG.WALK, 0, 1); return; } } this.activityState[i] = ActivityState.ACTIVE; this.activityElapsed[i] = this.activityElapsed[i]! + dt; this.relieve(i, dt); const rx = Math.max(0.1, this.town.pond.rx); const rz = Math.max(0.1, this.town.pond.rz); const angle = wrap(this.skateAngle(i) + dt * 0.9 / Math.max(rx, rz) * (reducedMotion ? 0.6 : 1)); this.activitySpot[i] = Math.round(angle * 100000); this.targetX[i] = this.town.pond.cx + Math.cos(angle) * rx; this.targetZ[i] = this.town.pond.cz + Math.sin(angle) * rz; if (this.activityElapsed[i]! >= this.activityDuration[i]!) this.requestExit(i); else this.requestPose(i, RIG.SKATE, 0.55, 1); }
  private requestActivityPose(i: number): void {
    // A person may move for several seconds before reaching an interaction spot. Keep the locomotion rig active
    // for the whole approach; assigning TALK/WARM/SING/WAVE here made the mesh slide with planted feet and made
    // its idle head glance look like repeated shaking (the floating/ghost-like villagers seen in the scene).
    if (this.activityState[i] === ActivityState.APPROACH) {
      this.requestPose(i, RIG.WALK, 0, 1);
      return;
    }
    switch (this.activity[i]) {
      case Activity.CHAT: this.requestPose(i, RIG.TALK, 0.7, 1); break;
      case Activity.FIRE: this.requestPose(i, RIG.WARM, 0.8, 1); break;
      case Activity.CAROL: this.requestPose(i, RIG.SING, 0.8, 1); this.posePhase[i] = this.carolPhase + i * 0.18; break;
      case Activity.SHOP: this.requestPose(i, RIG.TALK, 0.3, 1); break;
      case Activity.WAVE: this.requestPose(i, RIG.WAVE, 0.5, 1); break;
      case Activity.WANDER: this.requestPose(i, RIG.WALK, 0, 1); break;
      default: break;
    }
  }
  private relieve(i: number, dt: number): void { const a = this.activity[i]!; this.energy[i] = clamp(this.energy[i]! - (a === Activity.BENCH || a === Activity.FEED || a === Activity.COCOA || a === Activity.HOUSE ? 0.035 : 0) * dt, 0, 1); this.warmth[i] = clamp(this.warmth[i]! - (a === Activity.FIRE || a === Activity.COCOA ? 0.04 : 0) * dt, 0, 1); this.thirst[i] = clamp(this.thirst[i]! - (a === Activity.COCOA ? 0.08 : 0) * dt, 0, 1); this.social[i] = clamp(this.social[i]! - (a === Activity.CHAT || a === Activity.CAROL || a === Activity.FEED || a === Activity.DUEL ? 0.045 : 0) * dt, 0, 1); this.fun[i] = clamp(this.fun[i]! - (a === Activity.SWING || a === Activity.ANGEL || a === Activity.SNOWBALL || a === Activity.DUEL || a === Activity.SKATE ? 0.055 : 0) * dt, 0, 1); this.curiosity[i] = clamp(this.curiosity[i]! - (a === Activity.WANDER || a === Activity.SHOP ? 0.035 : 0) * dt, 0, 1); }

  private computeDesired(i: number, dt: number): void { if (this.escapeRoad(i, dt)) return;
    this.desiredVX[i] = 0; this.desiredVZ[i] = 0; const state = this.activityState[i]!; if (state === ActivityState.HIDDEN || state === ActivityState.ACTIVE && (this.activity[i] === Activity.BENCH || this.activity[i] === Activity.FEED || this.activity[i] === Activity.ANGEL || this.activity[i] === Activity.FIRE || this.activity[i] === Activity.CHAT || this.activity[i] === Activity.CAROL || this.activity[i] === Activity.SHOP || this.activity[i] === Activity.WAVE || this.activity[i] === Activity.VENDOR)) return; if (this.activity[i] === Activity.SKATE && state === ActivityState.ACTIVE) { const p = this.town.pond; const rx = Math.max(0.1, p.rx); const rz = Math.max(0.1, p.rz); const a = this.skateAngle(i); const w = 0.9 / Math.max(rx, rz); this.desiredVX[i] = -Math.sin(a) * rx * w + (this.targetX[i]! - this.x(i)) * 1.5; this.desiredVZ[i] = Math.cos(a) * rz * w + (this.targetZ[i]! - this.z(i)) * 1.5; this.smoothPending[i] = 1; return; } if (this.activity[i] === Activity.SWING && this.poseMode[i] === RIG.SWING && this.poseValue[i]! > 0.06) return; if ((this.activity[i] === Activity.BENCH || this.activity[i] === Activity.FEED || this.activity[i] === Activity.SWING) && this.poseMode[i] === RIG.SIT && this.poseValue[i]! > 0.5 && (state === ActivityState.ACTIVE || this.atGoal(i))) return; if (this.activity[i] === Activity.ANGEL && this.poseMode[i] === RIG.LIE && this.poseValue[i]! > 0.5) return;
    let tx = this.targetX[i]!; let tz = this.targetZ[i]!; let walkingWithFriend = false; const f = this.friend[i]!;
    // friends walking together: the lower index leads along its own route and only the other walks at its side.
    // When both chased each other's side point they had no leader, collapsed to a few centimetres apart and twitched
    // in place (owner 2026-11-29: villagers stuck jittering, looking duplicated)
    if (f >= 0 && f < this.count && f < i && !this.isCrossingEdge(i) && !this.isCrossingEdge(f) && this.sharedWalk(i, f)) {
      const other = entityIndex(this.entityList[f]!);
      const fx = this.c.Transform.x[other]!;
      const fz = this.c.Transform.z[other]!;
      const angle = this.c.Transform.rotY[other]!;
      // side by side, coats not touching (a coat is about 0.3 of the body scale in radius)
      const side = (this.scale[i]! + this.scale[f]!) * 0.32;
      const sx = fx + Math.cos(angle) * side;
      const sz = fz - Math.sin(angle) * side;
      if (!this.town.walkable || this.town.walkable(sx, sz)) { tx = sx; tz = sz; } else { tx = fx - Math.sin(angle) * 0.6; tz = fz - Math.cos(angle) * 0.6; }
      walkingWithFriend = true;
    }
    const routeNode = walkingWithFriend ? -1 : this.routeLookahead(i); if (routeNode >= 0) { tx = this.nodeX(routeNode); tz = this.nodeZ(routeNode); } const dx = tx - this.x(i); const dz = tz - this.z(i); const d = Math.hypot(dx, dz); if (d <= 0.015) return; let desiredSpeed = this.baseSpeed[i]!; if (this.activity[i] === Activity.SHOVEL) desiredSpeed = 0.3; if (this.activity[i] === Activity.COCOA && this.cocoaStage[i] === 1) desiredSpeed *= 0.75; desiredSpeed *= Math.min(1, d / 0.6); this.desiredVX[i] = dx / d * desiredSpeed; this.desiredVZ[i] = dz / d * desiredSpeed; if (this.crossingWaiting(i)) { this.crossWait[i] = this.crossWait[i]! + dt; if (this.crossWait[i]! < 5) { this.desiredVX[i] = 0; this.desiredVZ[i] = 0; } else this.crossingStarted[i] = 1; } else this.crossWait[i] = 0;
    this.holdForTrain(i, dt);
    // the velocity follows the desired one after passing has had its say (smoothVelocity, in step)
    this.smoothPending[i] = 1;
  }
  /**
   * Passing (owner 2026-11-29: people walking towards each other bumped into each other and got stuck). Everyone on
   * the move looks a few seconds ahead for anyone whose path comes closer than a shoulder's width and steps aside in
   * good time: two people meeting head-on both keep to their right, or both to their left where the right is the
   * kerb, a wall or a fence (one alone steps aside when only one can); round someone standing they take the free
   * side; a faster walker overtakes on the free side or falls in behind; where paths cross, the later one eases off.
   * The hand chosen for a meeting is kept until the two have passed, so nobody wavers between sides. Close contact is
   * still settled by the overlap push and, as a last resort, by letting a blocked walker slip through.
   */
  private applyPassing(): void {
    const n = this.count;
    if (this.passWith.length !== n) {
      this.passWith = new Int32Array(n).fill(-1);
      this.passSide = new Int8Array(n);
    }
    const ext = this.walkerXZ;
    for (let i = 0; i < n; i += 1) {
      if (i === this.playerIndex) {
        this.passWith[i] = -1;
        continue;
      }
      const vx = this.desiredVX[i]!;
      const vz = this.desiredVZ[i]!;
      const si = Math.hypot(vx, vz);
      if (this.activityState[i] === ActivityState.HIDDEN || this.ghost[i]! > 0 || si < 0.05) {
        this.passWith[i] = -1;
        continue;
      }
      const ix = this.frameX[i]!;
      const iz = this.frameZ[i]!;
      let best = -1;
      let bestT = Infinity;
      let ox = 0;
      let oz = 0;
      let ovx = 0;
      let ovz = 0;
      for (let j = 0; j < n; j += 1) {
        if (j === i || this.activityState[j] === ActivityState.HIDDEN) continue;
        const t = this.meetTime(i, ix, iz, vx, vz, si, this.frameX[j]!, this.frameZ[j]!, this.desiredVX[j]!, this.desiredVZ[j]!, j);
        if (t < bestT) {
          bestT = t;
          best = j;
          ox = this.frameX[j]!;
          oz = this.frameZ[j]!;
          ovx = this.desiredVX[j]!;
          ovz = this.desiredVZ[j]!;
        }
      }
      if (ext) {
        for (let k = 0; k < this.walkerCount; k += 1) {
          if (k >= this.walkerSelf0 && k < this.walkerSelf1) continue;
          const wx = ext[k * 2]!;
          const wz = ext[k * 2 + 1]!;
          if (Math.abs(wx - ix) > 3 || Math.abs(wz - iz) > 3) continue;
          const wvx = this.walkerV[k * 2] ?? 0;
          const wvz = this.walkerV[k * 2 + 1] ?? 0;
          const t = this.meetTime(i, ix, iz, vx, vz, si, wx, wz, wvx, wvz, -2 - k);
          if (t < bestT) {
            bestT = t;
            best = -2 - k;
            ox = wx;
            oz = wz;
            ovx = wvx;
            ovz = wvz;
          }
        }
      }
      if (best === -1) {
        this.passWith[i] = -1;
        continue;
      }
      const ux = vx / si;
      const uz = vz / si;
      // the right hand of the way i is going (the same convention for everyone, so "both keep right" separates two
      // people facing each other)
      const nx = uz;
      const nz = -ux;
      const so = Math.hypot(ovx, ovz);
      const lat = (ox - ix) * nx + (oz - iz) * nz;
      const urgency = Math.max(0, Math.min(1, 1 - bestT / 2.5));
      const local = best >= 0;
      let side = 0;
      let slow = 1;
      if (so > 0.1 && (ux * ovx + uz * ovz) / so < -0.4) {
        // head-on: a hand for the pair, kept until they have passed
        if (this.passWith[i] === best) side = this.passSide[i]!;
        else if (local && this.passWith[best] === i) side = this.passSide[best]!;
        else {
          const first = Math.abs(lat) > 0.1 ? (lat > 0 ? -1 : 1) : 1;
          const oux = ovx / so;
          const ouz = ovz / so;
          for (const s of [first, -first]) {
            if (this.passFree(i, ix, iz, ux, uz, s) && (!local || this.passFree(best, ox, oz, oux, ouz, s))) {
              side = s;
              break;
            }
          }
          if (side === 0) {
            for (const s of [first, -first]) {
              if (this.passFree(i, ix, iz, ux, uz, s)) {
                side = s;
                break;
              }
            }
          }
          if (local && this.passWith[best] !== i) {
            this.passWith[best] = i;
            this.passSide[best] = side !== 0 && this.passFree(best, ox, oz, oux, ouz, side) ? side : 0;
          }
        }
        if (side === 0) slow = Math.max(0.2, 1 - urgency);
      } else if (so <= 0.1) {
        // someone standing: round them on the free side, else wait a moment
        side = this.passWith[i] === best ? this.passSide[i]! : this.freeSide(i, ix, iz, ux, uz, lat);
        if (side === 0) slow = Math.max(0.2, 1 - urgency);
      } else if ((ux * ovx + uz * ovz) / so > 0.6) {
        // catching up from behind: overtake on the free side, else fall in behind at their pace
        side = this.passWith[i] === best ? this.passSide[i]! : this.freeSide(i, ix, iz, ux, uz, lat);
        if (side === 0) slow = Math.max(0.2, Math.min(1, (ux * ovx + uz * ovz) / si));
      } else if (!local || best < i || this.passWith[best] === i) {
        // crossing paths: the other goes first (the lower index, or a walker who will not yield), this one eases off
        slow = 0.35 + 0.65 * (1 - urgency);
      }
      this.passWith[i] = best;
      this.passSide[i] = side;
      let dvx = vx * slow;
      let dvz = vz * slow;
      if (side !== 0) {
        // a zebra is wide but the road beside it is not a sidewalk: a smaller step there
        const lateral = Math.min(0.55, si * (0.3 + 0.6 * urgency)) * (this.isCrossingEdge(i) ? 0.5 : 1);
        dvx = ux * si * (1 - 0.3 * urgency) + nx * side * lateral;
        dvz = uz * si * (1 - 0.3 * urgency) + nz * side * lateral;
      }
      this.desiredVX[i] = dvx;
      this.desiredVZ[i] = dvz;
    }
  }

  /** The side away from someone at lateral offset `lat` if it is free, else the other side if free, else 0. */
  private freeSide(i: number, x: number, z: number, ux: number, uz: number, lat: number): number {
    const away = lat > 0 ? -1 : 1;
    if (this.passFree(i, x, z, ux, uz, away)) return away;
    if (this.passFree(i, x, z, ux, uz, -away)) return -away;
    return 0;
  }

  /**
   * When i (at x, z with velocity vx, vz, speed s) and someone at (ox, oz) moving at (ovx, ovz) come closest within the
   * next 2.5 s while that someone is ahead, if they would come closer than a shoulder's width (a little more once a
   * pass is under way, so the step aside is not undone half way); Infinity otherwise.
   */
  private meetTime(i: number, x: number, z: number, vx: number, vz: number, s: number, ox: number, oz: number, ovx: number, ovz: number, who: number): number {
    const rx = ox - x;
    const rz = oz - z;
    const d2 = rx * rx + rz * rz;
    if (d2 > 9 || d2 < 1e-6) return Infinity;
    if ((rx * vx + rz * vz) / s < 0.05) return Infinity;
    const wx = ovx - vx;
    const wz = ovz - vz;
    const ww = wx * wx + wz * wz;
    if (ww < 1e-4) return Infinity;
    const t = -(rx * wx + rz * wz) / ww;
    if (t < 0 || t > 2.5) return Infinity;
    const cx = rx + wx * t;
    const cz = rz + wz * t;
    const reach = this.passWith[i] === who ? 0.85 : 0.62;
    return cx * cx + cz * cz < reach * reach ? t : Infinity;
  }

  /** Can person i (at x, z heading ux, uz) step to its side `s` (+1 right, -1 left)? On a zebra the stripes are wide. */
  private passFree(i: number, x: number, z: number, ux: number, uz: number, s: number): boolean {
    const w = this.town.walkable;
    if (!w || this.isCrossingEdge(i)) return true;
    const nx = uz * s;
    const nz = -ux * s;
    return w(x + nx * 0.42, z + nz * 0.42) && w(x + ux * 0.5 + nx * 0.42, z + uz * 0.5 + nz * 0.42);
  }
  private move(i: number, dt: number): void { if (this.roles[i] === 'vendor' || this.activityState[i] === ActivityState.HIDDEN) { this.vx[i] = 0; this.vz[i] = 0; return; } let vx = this.vx[i]!; let vz = this.vz[i]!; const speed = Math.hypot(vx, vz); if (speed <= EPSILON) { this.faceIdle(i, dt); return; } if (!this.validNext(i, vx, vz, dt)) { let found = false; for (let k = 0; k < 4; k += 1) { const rvx = vx * ROT_COS[k]! - vz * ROT_SIN[k]!; const rvz = vx * ROT_SIN[k]! + vz * ROT_COS[k]!; if (this.validNext(i, rvx, rvz, dt)) { vx = rvx; vz = rvz; found = true; break; } } if (!found) { this.vx[i] = 0; this.vz[i] = 0; this.faceIdle(i, dt); return; } } this.vx[i] = vx; this.vz[i] = vz; const index = entityIndex(this.entityList[i]!); this.c.Transform.x[index] = this.c.Transform.x[index]! + vx * dt; this.c.Transform.z[index] = this.c.Transform.z[index]! + vz * dt;
    // face the smoothed way of travel, not this step's: along a wall or past someone the step alternated between the
    // straight and a sidestepping direction, and the body swung 4° back and forth every frame (owner 2026-11-29:
    // villagers standing still, twitching)
    if (this.headVX.length !== this.count) { this.headVX = new Float32Array(this.count); this.headVZ = new Float32Array(this.count); }
    const blend = Math.min(1, dt / 0.25);
    this.headVX[i] = this.headVX[i]! + (vx - this.headVX[i]!) * blend;
    this.headVZ[i] = this.headVZ[i]! + (vz - this.headVZ[i]!) * blend;
    if (Math.hypot(this.headVX[i]!, this.headVZ[i]!) > Math.max(0.04, speed * 0.35)) this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(this.headVX[i]!, this.headVZ[i]!, this.c.Transform.rotY[index]!), TURN_RATE * dt);
    this.advanceRoute(i); }
  /** smoothed velocity per person, for the way they face while walking */
  private headVX = new Float32Array(0);
  private headVZ = new Float32Array(0);
  private finishMotion(i: number, dt: number, reducedMotion: boolean): void { const x = this.x(i); const z = this.z(i); const displacement = Math.hypot(x - this.lastX[i]!, z - this.lastZ[i]!); const want = Math.hypot(this.desiredVX[i]!, this.desiredVZ[i]!); if (this.ghost[i]! > 0) this.ghost[i] = Math.max(0, this.ghost[i]! - dt); else if (want > 0.15 && displacement < want * dt * 0.3) { this.blockedTime[i] = this.blockedTime[i]! + dt; if (this.blockedTime[i]! > 1.0) { this.ghost[i] = 2.2; this.blockedTime[i] = 0; this.stuckEvents += 1; } } else this.blockedTime[i] = 0; const mode = this.poseMode[i]!; const targetMode = this.poseTargetMode[i]!; if ((mode === RIG.WALK || mode === RIG.HOLD || mode === RIG.SKATE) && targetMode === mode) this.poseValue[i] = 0.55 * clamp(displacement / Math.max(EPSILON, dt * 0.62), 0, 1.2); this.updatePose(i, dt, displacement, reducedMotion); this.writeY(i); this.lastX[i] = finite(x, 0); this.lastZ[i] = finite(z, 0); }
  private updatePose(i: number, dt: number, displacement: number, reducedMotion: boolean): void { let mode = this.poseMode[i]!; let value = this.poseValue[i]!; const targetMode = this.poseTargetMode[i]!; const rate = mode === RIG.THROW || mode === RIG.CROUCH || mode === RIG.CHEER ? 6 : mode === RIG.SIT || mode === RIG.LIE || mode === RIG.SWING ? 2.4 : 4; if (mode !== targetMode && ((mode === RIG.SIT && targetMode === RIG.FEED) || (mode === RIG.FEED && targetMode === RIG.SIT)) && value > 0.9) { mode = targetMode; value = Math.min(value, 1); } else if (mode !== targetMode) { if (value <= 0.06) { mode = targetMode; value = 0; } else { value = approach(value, 0, rate * dt); if (mode === RIG.WALK || mode === RIG.HOLD || mode === RIG.SKATE) value = Math.min(value, 0.55 * clamp(displacement / Math.max(EPSILON, dt * 0.62), 0, 1.2)); } } else if (mode === RIG.WALK || mode === RIG.HOLD || mode === RIG.SKATE) value = 0.55 * clamp(displacement / Math.max(EPSILON, dt * 0.62), 0, 1.2); else value = approach(value, this.poseTargetValue[i]!, rate * dt); const p2Rate = mode === RIG.SWING ? 0.85 / 3 : 6; const p2 = approach(this.poseP2[i]!, this.poseTargetP2[i]!, p2Rate * dt); let phase = this.posePhase[i]!; if (mode === RIG.WALK || mode === RIG.HOLD || mode === RIG.SKATE) phase = wrap(phase + displacement / Math.max(EPSILON, 0.42 * this.scale[i]!) * Math.PI); else if (mode === RIG.LIE) phase = wrap(phase + 2.4 * dt); else if (mode === RIG.SWING) phase = wrap(phase + 2.2 * dt); else if (mode === RIG.FEED || mode === RIG.THROW || mode === RIG.SHOVEL || mode === RIG.WAVE || mode === RIG.TALK) phase = wrap(phase + (reducedMotion ? 0.6 : 1.6) * dt); this.poseMode[i] = mode; this.poseValue[i] = value; this.poseP2[i] = p2; this.posePhase[i] = phase; const index = entityIndex(this.entityList[i]!); const swing = mode === RIG.SWING && this.swingSlot[i]! >= 0 ? this.town.swings?.[this.swingSlot[i]!] : undefined; const riderOriginY = swing ? swing.groundY + 0.48 - 0.42 * this.scale[i]! * 0.95 : 0; const encodedValue = swing ? swingPivot(swing.pivotY, riderOriginY, this.scale[i]!) : value; this.c.Sway.amplitude[index] = rigAmplitude(mode as typeof RIG[keyof typeof RIG], encodedValue); this.c.Sway.phase[index] = phase; this.c.Renderable.tint[index] = rigTintColor(this.appearanceTint[i]!, p2); void displacement; }
  private requestPose(i: number, mode: number, value: number, p2: number): void { this.poseTargetMode[i] = mode; this.poseTargetValue[i] = value; this.poseTargetP2[i] = clamp(p2, 0, 1); }
  private writeSwingSeats(): void { const swings = this.town.swings; if (!swings) return; for (let slot = 0; slot < swings.length; slot += 1) { const swing = swings[slot]!; if (!this.world.isAlive(swing.seat)) continue; const index = entityIndex(swing.seat); const owner = this.swingOwner[slot]!; const active = owner >= 0 && this.activity[owner] === Activity.SWING && this.poseMode[owner] === RIG.SWING; this.c.Sway.amplitude[index] = rigAmplitude(RIG.SWING, Math.max(0, swing.pivotY - swing.groundY)); this.c.Sway.phase[index] = active ? this.posePhase[owner]! : 0; this.c.Renderable.tint[index] = rigTint(active ? this.poseP2[owner]! : 0); } }
  private applyTinyOverlapCorrection(): void { this.overlapX.fill(0); this.overlapZ.fill(0); for (let i = 0; i < this.count; i += 1) for (let j = i + 1; j < this.count; j += 1) { if (this.activityState[i] === ActivityState.HIDDEN || this.activityState[j] === ActivityState.HIDDEN) continue; if ((this.ghost[i]! > 0 && Math.hypot(this.desiredVX[i]!, this.desiredVZ[i]!) > 0.1) || (this.ghost[j]! > 0 && Math.hypot(this.desiredVX[j]!, this.desiredVZ[j]!) > 0.1)) continue; if ((this.activity[i] === Activity.RIDE && this.rideStage[i]! >= 0) || (this.activity[j] === Activity.RIDE && this.rideStage[j]! >= 0)) continue; const dx = this.frameX[j]! - this.frameX[i]!; const dz = this.frameZ[j]! - this.frameZ[i]!; const distanceSquared = dx * dx + dz * dz; if (!(distanceSquared < 0.1296)) continue; const d = Math.sqrt(distanceSquared); const nx = d > EPSILON ? dx / d : 1; const nz = d > EPSILON ? dz / d : 0; const correction = Math.min(0.006, (0.36 - d) * 0.5); this.overlapX[i] = this.overlapX[i]! - nx * correction; this.overlapZ[i] = this.overlapZ[i]! - nz * correction; this.overlapX[j] = this.overlapX[j]! + nx * correction; this.overlapZ[j] = this.overlapZ[j]! + nz * correction; } for (let i = 0; i < this.count; i += 1) { const dx = this.overlapX[i]!; const dz = this.overlapZ[i]!; const length = Math.hypot(dx, dz); if (length <= EPSILON) continue; const scale = Math.min(1, 0.006 / length); const x = this.frameX[i]! + dx * scale; const z = this.frameZ[i]! + dz * scale; if (!this.town.walkable || this.town.walkable(x, z) || this.isCrossingEdge(i)) this.setPosition(i, x, z); } }
  private updateProjectiles(dt: number): void { for (let p = 0; p < this.projectiles.length; p += 1) { if (!this.projectileActive[p]) continue; this.projectileAge[p] = this.projectileAge[p]! + dt; const u = clamp(this.projectileAge[p]! / this.projectileDuration[p]!, 0, 1); const index = entityIndex(this.projectiles[p]!); this.c.Transform.x[index] = this.projectileSX[p]! + (this.projectileTX[p]! - this.projectileSX[p]!) * u; this.c.Transform.z[index] = this.projectileSZ[p]! + (this.projectileTZ[p]! - this.projectileSZ[p]!) * u; this.c.Transform.y[index] = this.projectileSY[p]! + (this.projectileTY[p]! - this.projectileSY[p]!) * u + 0.9 * 4 * u * (1 - u); if (u >= 1) { this.projectileActive[p] = 0; this.c.Renderable.flags[index] = 0; } } }
  private launchSnowball(owner: number, target: number): void { if (target < 0 || target >= this.count) return; let pool = -1; for (let p = 0; p < this.projectiles.length; p += 1) if (!this.projectileActive[p]) { pool = p; break; } if (pool < 0) return; const oi = entityIndex(this.entityList[owner]!); const ti = entityIndex(this.entityList[target]!); const angle = this.c.Transform.rotY[oi]!; this.projectileActive[pool] = 1; this.projectileAge[pool] = 0; this.projectileDuration[pool] = range(this.random[owner]!, 0.7, 0.95); this.projectileSX[pool] = this.c.Transform.x[oi]! + Math.sin(angle) * 0.16 * this.scale[owner]!; this.projectileSY[pool] = this.c.Transform.y[oi]! + 0.6 * this.scale[owner]! * 1.4; this.projectileSZ[pool] = this.c.Transform.z[oi]! + Math.cos(angle) * 0.16 * this.scale[owner]!; this.projectileTX[pool] = this.c.Transform.x[ti]!; this.projectileTY[pool] = this.c.Transform.y[ti]!; this.projectileTZ[pool] = this.c.Transform.z[ti]!; const pi = entityIndex(this.projectiles[pool]!); this.c.Transform.scale[pi] = 1; this.c.Renderable.flags[pi] = 0b11; }
  private updateCup(i: number): void { const cup = this.cups[i]; if (!cup) return; const cupIndex = entityIndex(cup); const visible = this.activity[i] === Activity.COCOA && this.cocoaStage[i]! >= 1; this.c.Renderable.flags[cupIndex] = visible ? 0b11 : 0; if (!visible) { this.c.Transform.y[cupIndex] = -100; return; } const villager = entityIndex(this.entityList[i]!); const angle = this.c.Transform.rotY[villager]!; this.c.Transform.x[cupIndex] = this.c.Transform.x[villager]! - Math.cos(angle) * 0.17 * this.scale[i]! + Math.sin(angle) * 0.18 * this.scale[i]!; this.c.Transform.z[cupIndex] = this.c.Transform.z[villager]! + Math.sin(angle) * 0.17 * this.scale[i]! + Math.cos(angle) * 0.18 * this.scale[i]!; this.c.Transform.y[cupIndex] = this.c.Transform.y[villager]! + 0.67 * this.scale[i]!; this.c.Transform.rotY[cupIndex] = angle; }
  private showCup(i: number): void { this.updateCup(i); }
  private hideCup(i: number): void { const cup = this.cups[i]; if (cup) this.c.Renderable.flags[entityIndex(cup)] = 0; }
  private releaseResources(i: number): void { for (let k = 0; k < this.slideOwner.length; k += 1) if (this.slideOwner[k] === i) this.slideOwner[k] = -1; for (let k = 0; k < this.horseOwner.length; k += 1) if (this.horseOwner[k] === i) this.horseOwner[k] = -1; this.rideStage[i] = -1; const build = this.buildSlot[i]!; if (build >= 0) { const site = this.town.snowmen?.[build]; if (site) site.builders = Math.max(0, site.builders - 1); this.buildSlot[i] = -1; } const seat = this.seatSlot[i]!; if (seat >= 0 && this.seatOwner[seat] === i) this.seatOwner[seat] = -1; this.seatSlot[i] = -1; const swing = this.swingSlot[i]!; if (swing >= 0 && this.swingOwner[swing] === i) this.swingOwner[swing] = -1; this.swingSlot[i] = -1; const door = this.doorSlot[i]!; if (door >= 0 && this.doorOwner[door] === i) this.doorOwner[door] = -1; this.doorSlot[i] = -1; const angel = this.angelSlot[i]!; if (angel >= 0 && this.angelOwner[angel] === i) this.angelOwner[angel] = -1; this.angelSlot[i] = -1; const queue = this.queueSlot[i]!; if (queue >= 0 && this.queueOwner[queue] === i) this.queueOwner[queue] = -1; this.queueSlot[i] = -1; this.hideCup(i); }
  private reserveSeat(i: number, feedOnly: number): number { const wanted = feedOnly > 0 ? this.findFreeFeedSeat() : this.findFreeSeat(); if (wanted < 0) return -1; this.seatOwner[wanted] = i; this.seatSlot[i] = wanted; return wanted; }
  private reserveQueue(i: number): number { for (let slot = 0; slot < this.queueOwner.length; slot += 1) if (this.queueOwner[slot]! < 0) { this.queueOwner[slot] = i; this.queueSlot[i] = slot; return slot; } return -1; }
  private reserveDoor(i: number): number { for (let slot = 0; slot < this.doorOwner.length; slot += 1) if (this.doorOwner[slot]! < 0) { this.doorOwner[slot] = i; this.doorSlot[i] = slot; return slot; } return -1; }
  private reserveAngel(i: number): number { for (let slot = 0; slot < this.angelOwner.length; slot += 1) if (this.angelOwner[slot]! < 0) { this.angelOwner[slot] = i; this.angelSlot[i] = slot; return slot; } return -1; }
  private findFreeSeat(): number { for (let slot = 0; slot < this.seatOwner.length; slot += 1) if (this.seatOwner[slot]! < 0) return slot; return -1; }
  private findFreeFeedSeat(): number { const seats = this.town.feedSeats; if (seats) for (let k = 0; k < seats.length; k += 1) { const slot = seats[k]!; if (slot >= 0 && slot < this.seatOwner.length && this.seatOwner[slot]! < 0) return slot; } return seats ? -1 : this.findFreeSeat(); }
  private findFreeSwing(i: number): number { const swings = this.town.swings; if (!swings) return -1; const f = this.friend[i]!; if (f > i) for (let slot = 0; slot < swings.length; slot += 1) { const pair = swings[slot]!.pair; if (this.swingOwner[slot]! < 0 && pair !== undefined && pair >= 0 && pair < swings.length && this.swingOwner[pair]! < 0) return slot; } for (let slot = 0; slot < swings.length; slot += 1) if (this.swingOwner[slot]! < 0) return slot; return -1; }
  private queueHasOwner(): boolean { for (let i = 0; i < this.queueOwner.length; i += 1) if (this.queueOwner[i]! >= 0) return true; return false; }

  private routeToPoint(i: number, x: number, z: number, node: number): void { this.targetX[i] = finite(x, 0); this.targetZ[i] = finite(z, 0); this.targetNode[i] = node; this.crossingStarted[i] = 0; if (this.routeFailed.length !== this.count) this.routeFailed = new Uint8Array(this.count); this.routeFailed[i] = 0; const start = this.startNode(this.x(i), this.z(i)); if (node >= 0 && start >= 0) { const length = findPathInto(this.town.graph, start, node, this.routeScratch, this.pathScratch); this.routeLength[i] = Math.min(length, this.town.graph.nodes.length); if (length === 0 && start !== node) this.routeFailed[i] = 1; const first = this.routeLength[i]! > 1 ? this.routeScratch[1]! : -1; this.routeCursor[i] = this.routeLength[i]! > 1 && (distance(this.x(i), this.z(i), this.nodeX(start), this.nodeZ(start)) < 0.7 || this.lineWalkable(this.x(i), this.z(i), this.nodeX(first), this.nodeZ(first))) ? 1 : this.routeLength[i]! > 1 ? 0 : this.routeLength[i]!; const offset = i * Math.max(1, this.town.graph.nodes.length); for (let k = 0; k < this.routeLength[i]!; k += 1) this.routes[offset + k] = this.routeScratch[k]!; } else { this.routeLength[i] = 0; this.routeCursor[i] = 0; } }
  private routeToNode(i: number, node: number): void { this.routeToPoint(i, this.nodeX(node), this.nodeZ(node), node); }
  private routeLookahead(i: number): number { const length = this.routeLength[i]!; let cursor = this.routeCursor[i]!; if (cursor >= length) return -1; const current = this.routeNode(i, cursor); if (distance(this.x(i), this.z(i), this.nodeX(current), this.nodeZ(current)) < 0.12) { cursor += 1; this.routeCursor[i] = cursor; } if (cursor >= length) return -1; const next = this.routeNode(i, cursor); if (cursor + 1 < length && distance(this.x(i), this.z(i), this.nodeX(next), this.nodeZ(next)) < 0.7 && this.shortcutWalkable(i, next, this.routeNode(i, cursor + 1))) { this.routeCursor[i] = cursor + 1; return this.routeNode(i, cursor + 1); } return next; }
  private shortcutWalkable(i: number, _a: number, b: number): boolean { if (this.edgeIsCrossing(_a, b)) return true; if (!this.town.walkable) return true; const x = this.x(i); const z = this.z(i); const bx = this.nodeX(b); const bz = this.nodeZ(b); for (let sample = 1; sample <= 3; sample += 1) { const t = sample / 4; if (!this.town.walkable(x + (bx - x) * t, z + (bz - z) * t)) return false; } return true; }
  private advanceRoute(i: number): void { const length = this.routeLength[i]!; while (this.routeCursor[i]! < length && distance(this.x(i), this.z(i), this.nodeX(this.routeNode(i, this.routeCursor[i]!)), this.nodeZ(this.routeNode(i, this.routeCursor[i]!))) < 0.12) { this.currentNode[i] = this.routeNode(i, this.routeCursor[i]!); this.routeCursor[i] = this.routeCursor[i]! + 1; } }
  private routeNode(i: number, cursor: number): number { return this.routes[i * Math.max(1, this.town.graph.nodes.length) + cursor]!; }
  private crossingWaiting(i: number): boolean { if (this.crossingStarted[i]) return false; const cursor = this.routeCursor[i]!; if (cursor <= 0 || cursor >= this.routeLength[i]!) return false; const a = this.routeNode(i, cursor - 1); const b = this.routeNode(i, cursor); if (!this.edgeIsCrossing(a, b) || distance(this.x(i), this.z(i), this.nodeX(a), this.nodeZ(a)) > CROSSING_CURB_DISTANCE) return false; const xz = this.trafficXZ; const headings = this.trafficHeading; if (!xz || !headings) return false; const mx = (this.nodeX(a) + this.nodeX(b)) * 0.5; const mz = (this.nodeZ(a) + this.nodeZ(b)) * 0.5; for (let v = 0; v < this.trafficCount; v += 1) { const dx = mx - xz[v * 2]!; const dz = mz - xz[v * 2 + 1]!; if (Math.hypot(dx, dz) > 4) continue;
      // only a car or bike really coming: one that has stopped for us (or is queued behind one that has) is waiting for
      // us to cross. Counting those kept people at the kerb while the cyclist waited for them (owner 2026-11-29)
      if (!this.trafficMoving[v]) continue; const angle = headings[v]!; if (dx * Math.sin(angle) + dz * Math.cos(angle) > 0.1) return true; } return false; }
  /**
   * Level crossings: someone walking towards the tracks while a train is coming slows down and stops on the sidewalk at
   * the wait line (just before the boom), or behind someone already waiting there, and walks on when the crossing
   * opens. Anyone pushed past the line by the crowd steps back to it; anyone already on or over the tracks keeps going
   * and clears them. The wait never counts as being stuck (`unstick`).
   */
  private holdForTrain(i: number, dt: number): void {
    const wait = this.railWaitFlags;
    let hold = false;
    if (wait) {
      const x = this.x(i);
      const z = this.z(i);
      const waiting = (this.railWait[i] ?? 0) > 0;
      for (let k = 0; k < this.railZones.length && !hold; k += 1) {
        if (!wait[k]) continue;
        const zone = this.railZones[k]!;
        const dx = x - zone.x;
        const dz = z - zone.z;
        const u = dx * zone.rx + dz * zone.rz;
        const v = -dx * zone.rz + dz * zone.rx;
        // how far outside the wait line (negative: past it, towards the tracks); past the ballast's edge: walk on
        const out = Math.abs(u) - zone.waitU;
        if (Math.abs(v) > zone.halfV || out > 4 || Math.abs(u) < (waiting ? 2.3 : zone.waitU - 0.6)) continue;
        const inward = -(this.desiredVX[i]! * zone.rx + this.desiredVZ[i]! * zone.rz) * Math.sign(u);
        if (inward <= 0.02 && !waiting) continue;
        // room left to walk: up to the line, or to a step behind someone already waiting ahead in the same file
        let free = out;
        for (let j = 0; j < this.railWait.length; j += 1) {
          if (j === i || this.railWait[j]! <= 0) continue;
          const jx = this.x(j) - zone.x;
          const jz = this.z(j) - zone.z;
          const ju = jx * zone.rx + jz * zone.rz;
          if (Math.sign(ju) !== Math.sign(u) || Math.abs(-jx * zone.rz + jz * zone.rx - v) > 0.45) continue;
          const ahead = Math.abs(u) - Math.abs(ju);
          if (ahead > 0 && ahead < free + 0.55) free = ahead - 0.55;
        }
        if (free <= 0.03) {
          hold = true;
          // stand still; pushed in past the line by the crowd: step back out to it
          const back = out < -0.05 ? 0.25 * Math.sign(u) : 0;
          this.desiredVX[i] = zone.rx * back;
          this.desiredVZ[i] = zone.rz * back;
        } else if (free < 1.5) {
          const slow = Math.min(1, free / 0.6);
          this.desiredVX[i] = this.desiredVX[i]! * slow;
          this.desiredVZ[i] = this.desiredVZ[i]! * slow;
        }
      }
    }
    if (i < this.railWait.length) this.railWait[i] = hold ? this.railWait[i]! + dt : 0;
  }
  private validNext(i: number, vx: number, vz: number, dt: number): boolean { if (!this.town.walkable || this.isCrossingEdge(i) || this.escaping[i] === 1) return true; return this.town.walkable(this.x(i) + vx * dt, this.z(i) + vz * dt); }
  private isCrossingEdge(i: number): boolean { const cursor = this.routeCursor[i]!; return cursor > 0 && cursor < this.routeLength[i]! && this.edgeIsCrossing(this.routeNode(i, cursor - 1), this.routeNode(i, cursor)); }
  private edgeIsCrossing(a: number, b: number): boolean { const crossing = this.town.crossing; if (!crossing) return false; const aId = this.town.graph.nodes[a]?.id; const bId = this.town.graph.nodes[b]?.id; return !!aId && !!bId && (crossing(aId, bId) || crossing(bId, aId)); }
  /**
   * At the goal, or, for the free-standing activities (strolling, window shopping, chatting), as near as the crowd
   * lets them: someone else already stands nearer the spot. The overlap push kept a late arrival about 0.36 m off a
   * taken spot, so it never "arrived" and shoved on the spot for 6 s; several of them made a twitching knot at the
   * same point (owner 2026-11-29: villagers bunched up in one lump).
   */
  private atGoal(i: number): boolean {
    const tx = this.targetX[i]!;
    const tz = this.targetZ[i]!;
    const d = distance(this.x(i), this.z(i), tx, tz);
    if (d <= 0.12) return true;
    const a = this.activity[i]!;
    if (d > 0.7 || (a !== Activity.WANDER && a !== Activity.SHOP && a !== Activity.CHAT)) return false;
    // only once held up (the stride has died away), so the pose still blends out before the activity's own
    if (this.poseValue[i]! > 0.06) return false;
    for (let j = 0; j < this.count; j += 1) {
      if (j === i || this.activityState[j] === ActivityState.HIDDEN) continue;
      const dj = distance(this.x(j), this.z(j), tx, tz);
      if (dj < 0.5 && dj < d) return true;
    }
    return false;
  }
  private x(i: number): number { return this.c.Transform.x[this.entityIndices[i]!]!; }
  private z(i: number): number { return this.c.Transform.z[this.entityIndices[i]!]!; }
  private setPosition(i: number, x: number, z: number): void { const index = entityIndex(this.entityList[i]!); this.c.Transform.x[index] = finite(x, 0); this.c.Transform.z[index] = finite(z, 0); }
  private writeY(i: number): void { const index = entityIndex(this.entityList[i]!); if ((this.activity[i] === Activity.SLIDE && this.rideStage[i]! >= 1 && this.rideStage[i]! <= 3) || (this.activity[i] === Activity.RIDE && this.rideStage[i]! >= 0)) { this.c.Transform.y[index] = this.rideY[i]!; return; } const swing = this.swingSlot[i]! >= 0 ? this.town.swings?.[this.swingSlot[i]!] : undefined; const seatedSwing = swing && (this.poseMode[i] === RIG.SIT || this.poseMode[i] === RIG.SWING) && this.poseValue[i]! > 0.06; if (seatedSwing) this.c.Transform.y[index] = finite(swing.groundY + 0.48 - 0.42 * this.scale[i]! * 0.95, 0); else if ((this.activity[i] === Activity.BENCH || this.activity[i] === Activity.FEED || (this.activity[i] === Activity.COCOA && this.cocoaStage[i] === 2)) && (this.poseMode[i] === RIG.SIT || this.poseMode[i] === RIG.FEED) && this.poseValue[i]! > 0.02 && this.seatSlot[i]! >= 0) { const g = finite(this.ground(this.x(i), this.z(i)), 0); const seatOrigin = this.town.seats[this.seatSlot[i]!]!.seatY - 0.42 * this.scale[i]! * 0.95; const t = Math.min(1, this.poseValue[i]!); this.c.Transform.y[index] = finite(g + (seatOrigin - g) * t, g); } else this.c.Transform.y[index] = finite(this.ground(this.x(i), this.z(i)), 0); this.updateCup(i); }
  private faceIdle(i: number, dt: number): void { const index = entityIndex(this.entityList[i]!); const node = this.targetNode[i]!; const nav = node >= 0 ? this.town.graph.nodes[node] : undefined; const target = nav?.face ? heading(nav.face[0] - this.x(i), nav.face[1] - this.z(i), this.c.Transform.rotY[index]!) : this.c.Transform.rotY[index]!; this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, target, TURN_RATE * dt); }
  private faceToward(i: number, x: number, z: number, dt: number): void { const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, heading(x - this.x(i), z - this.z(i), this.c.Transform.rotY[index]!), TURN_RATE * dt); }
  /**
   * Owner fix: carolers stood stacked on one spot. Caroler k of n takes slot k in a row along the stage (`spacing`
   * apart, one behind each music stand) facing the audience; anyone else who comes to listen stands off to the
   * sides in front of the stage, facing the singers.
   */
  /** Anyone on the way somewhere who has not moved half a step in 6 s (wedged against a bench back, a fence or a crowd) gives up and picks something else; waiting at a curb does not count. */
  private unstick(i: number, dt: number): boolean {
    if (this.activityState[i] !== ActivityState.APPROACH || this.crossWait[i]! > 0 || (this.railWait[i] ?? 0) > 0) { this.goalBest[i] = this.x(i); this.goalAnchorZ[i] = this.z(i); this.goalStuck[i] = 0; return false; }
    if (!Number.isFinite(this.goalBest[i]!) || distance(this.x(i), this.z(i), this.goalBest[i]!, this.goalAnchorZ[i]!) > 0.5) { this.goalBest[i] = this.x(i); this.goalAnchorZ[i] = this.z(i); this.goalStuck[i] = 0; return false; }
    this.goalStuck[i] = this.goalStuck[i]! + dt;
    if (this.goalStuck[i]! < 6) return false;
    this.goalStuck[i] = 0; this.startWander(i); return true;
  }
  /**
   * Someone standing on a carriageway (not on a zebra, not riding/sliding) walks straight to the nearest walkable spot
   * (owner: people must keep to the sidewalks; strollers on the road were stopping the traffic).
   */
  private escapeRoad(i: number, dt: number): boolean {
    this.escaping[i] = 0;
    const w = this.town.walkable;
    if (!w || this.isCrossingEdge(i) || this.activityState[i] === ActivityState.HIDDEN || (this.activity[i] === Activity.RIDE && this.rideStage[i]! >= 0) || (this.activity[i] === Activity.SLIDE && this.rideStage[i]! >= 1 && this.rideStage[i]! <= 3) || this.activity[i] === Activity.SKATE || this.activity[i] === Activity.SWING || this.activity[i] === Activity.VENDOR || this.roles[i] === 'vendor') return false;
    const x = this.x(i); const z = this.z(i);
    if (w(x, z)) return false;
    for (const r of [0.35, 0.7, 1.05, 1.5, 2.0, 2.6, 3.3]) {
      for (let k = 0; k < 12; k += 1) {
        const a = (k / 12) * TWO_PI;
        const px = x + Math.cos(a) * r; const pz = z + Math.sin(a) * r;
        if (!w(px, pz)) continue;
        const d = Math.hypot(px - x, pz - z); const v = Math.min(0.9, d / Math.max(dt, 1e-3));
        this.desiredVX[i] = ((px - x) / d) * v; this.desiredVZ[i] = ((pz - z) / d) * v;
        // step off at once: computeDesired returns before its velocity smoothing, so a stale velocity would otherwise
        // carry the person on along the carriageway (owner: people kept walking in the road and on the bridges)
        this.vx[i] = this.desiredVX[i]!; this.vz[i] = this.desiredVZ[i]!; this.escaping[i] = 1; return true;
      }
    }
    return false;
  }
  private carolSpot(i: number): [number, number] {
    const c = this.town.carol; let ux = c.face[0] - c.x; let uz = c.face[1] - c.z; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l; const tx = uz; const tz = -ux;
    if (this.roles[i] === 'caroler') { let k = 0; let n = 0; for (let j = 0; j < this.count; j += 1) if (this.roles[j] === 'caroler') { if (j < i) k += 1; n += 1; } const o = (k - (n - 1) / 2) * finite(c.spacing, 0.62); return [c.x + tx * o, c.z + tz * o]; }
    const side = (i & 1) === 0 ? -1 : 1; const lat = side * (2.7 + ((i * 37) % 7) * 0.1); const fwd = 1.1 + ((i * 53) % 5) * 0.28; return [c.x + tx * lat + ux * fwd, c.z + tz * lat + uz * fwd];
  }
  private carolHeading(i: number): number { const [x, z] = this.carolSpot(i); return this.roles[i] === 'caroler' ? this.facePoint(x, z, this.town.carol.face) : this.facePoint(x, z, [this.town.carol.x, this.town.carol.z]); }
  private facePoint(x: number, z: number, point: [number, number]): number { return heading(point[0] - x, point[1] - z); }
  private faceAngle(i: number, angle: number, dt: number): void { const index = entityIndex(this.entityList[i]!); this.c.Transform.rotY[index] = turnToward(this.c.Transform.rotY[index]!, angle, TURN_RATE * dt); }
  private nodeX(node: number): number { return finite(this.town.graph.nodes[node]?.x ?? 0, 0); }
  private nodeZ(node: number): number { return finite(this.town.graph.nodes[node]?.z ?? 0, 0); }
  private nearestNode(x: number, z: number): number { let result = -1; let best = Number.POSITIVE_INFINITY; for (let i = 0; i < this.town.graph.nodes.length; i += 1) { const d = distance(x, z, this.nodeX(i), this.nodeZ(i)); if (d < best) { best = d; result = i; } } return result; }
  /**
   * Where a route starts: the nearest node the person can walk to in a straight line. The nearest by distance alone
   * was often on the far sidewalk, so the route began by walking straight across the road into the kerb (2026-11-30).
   */
  private startNode(x: number, z: number): number {
    if (!this.town.walkable) return this.nearestNode(x, z);
    const near: number[] = [];
    for (let k = 0; k < this.town.graph.nodes.length; k += 1) if (distance(x, z, this.nodeX(k), this.nodeZ(k)) < 14) near.push(k);
    near.sort((a, b) => distance(x, z, this.nodeX(a), this.nodeZ(a)) - distance(x, z, this.nodeX(b), this.nodeZ(b)));
    for (let k = 0; k < Math.min(near.length, 12); k += 1) if (this.lineWalkable(x, z, this.nodeX(near[k]!), this.nodeZ(near[k]!))) return near[k]!;
    return this.nearestNode(x, z);
  }
  /** A straight walk on walkable ground (the first half metre is left out: the person may be on a bench or at a stall). */
  private lineWalkable(ax: number, az: number, bx: number, bz: number): boolean {
    const w = this.town.walkable;
    if (!w) return true;
    const d = distance(ax, az, bx, bz);
    for (let s = 0.5; s < d; s += 0.3) if (!w(ax + ((bx - ax) * s) / d, az + ((bz - az) * s) / d)) return false;
    return true;
  }
  private randomNodeOther(i: number): number {
    const count = this.town.graph.nodes.length;
    if (count === 0) return -1;
    let node = Math.floor(this.random[i]!() * count) % count;
    if (count > 1 && node === this.currentNode[i]) node = (node + 1) % count;
    // never a spot to stand about on a level crossing (between the wait lines): people would idle on the tracks
    for (let k = 0; k < count && this.onRailCrossing(this.nodeX(node), this.nodeZ(node)); k += 1) node = (node + 1) % count;
    return node;
  }
  /** (x, z) lies on a level crossing: between its wait lines, on the road or its sidewalks. */
  private onRailCrossing(x: number, z: number): boolean {
    for (const zone of this.railZones) {
      const dx = x - zone.x;
      const dz = z - zone.z;
      if (Math.abs(dx * zone.rx + dz * zone.rz) < zone.waitU && Math.abs(-dx * zone.rz + dz * zone.rx) < zone.halfV) return true;
    }
    return false;
  }
  private randomSocialNode(i: number): number { let count = 0; let result = -1; for (let node = 0; node < this.town.graph.nodes.length; node += 1) if (this.town.graph.nodes[node]!.social) { count += 1; if (this.random[i]!() < 1 / count) result = node; } return result >= 0 ? result : this.randomNodeOther(i); }
  private nodeForKey(key: string): number { const id = this.town.nodeFor[key]; return id === undefined ? -1 : this.nodeIndex.get(id) ?? -1; }
  /** Walking at a friend's side: same activity, both on the way, and to the same place (else each keeps its route). */
  private sharedWalk(i: number, f: number): boolean { const a = this.activity[i]!; return f >= 0 && (a === Activity.WANDER || a === Activity.SHOP || a === Activity.CHAT || a === Activity.COCOA || a === Activity.ANGEL) && this.activity[f] === a && this.activityState[i] === ActivityState.APPROACH && this.activityState[f] === ActivityState.APPROACH && this.targetNode[i] === this.targetNode[f]; }
  private kidsSnowballing(): number { let n = 0; for (let j = 0; j < this.count; j += 1) if (this.activity[j] === Activity.SNOWBALL) n += 1; return n; }
  private roleIsFriendKid(i: number): boolean { const f = this.friend[i]!; return f >= 0 && (this.roles[i] === 'kid' || this.roles[f] === 'kid'); }
  private chooseThrowTarget(i: number): number { if (this.activity[i] === Activity.DUEL) return this.friend[i]!; const own = (i & 1) === 0 ? 1 : 0; for (let j = 0; j < this.count; j += 1) if (j !== i && this.roles[j] === 'kid' && ((j & 1) === own || this.activity[j] === Activity.SNOWBALL)) return j; return -1; }
  private skateAngle(i: number): number { const value = this.activitySpot[i]! / 100000; return Number.isFinite(value) ? value : 0; }
}
