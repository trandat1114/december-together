import { mulberry32 } from '../engine/math/random';
import {
  addComponent,
  entityIndex,
  type CoreComponents,
  type Entity,
  type World,
} from '../engine/ecs';

export interface NavNode {
  id: string;
  x: number;
  z: number;
  /** points of interest: villagers may stop here */
  dwell?: [number, number];
  /** optional point to face while dwelling */
  face?: [number, number];
}

export interface NavGraph {
  nodes: NavNode[];
  edges: [string, string][];
}

export type VillagerRole =
  | { kind: 'stroller'; start: string }
  | { kind: 'child'; center: [number, number]; radius: number }
  | { kind: 'skater'; center: [number, number]; radii: [number, number] }
  | { kind: 'idler'; at: [number, number]; face: [number, number] };

export interface VillagerSpec {
  mesh: number;
  role: VillagerRole;
  scale?: number;
  seed: number;
}

const ROLE_STROLLER = 0;
const ROLE_CHILD = 1;
const ROLE_SKATER = 2;
const ROLE_IDLER = 3;

const TWO_PI = Math.PI * 2;
const PHASE_WRAP = TWO_PI * 1000;
const STANDING_SWAY = 0.0001;
const ACCELERATION = 1.2;
const TURN_RATE = 3.5;
const EPSILON = 0.000001;
const MOVING_EPSILON = 0.0001;
const SEPARATION = 0.55;

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function positive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > EPSILON ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + maxDelta);
  return Math.max(target, current - maxDelta);
}

function shortestAngle(delta: number): number {
  return Math.atan2(Math.sin(delta), Math.cos(delta));
}

function turnToward(current: number, target: number, maxDelta: number): number {
  const delta = shortestAngle(target - current);
  if (Math.abs(delta) <= maxDelta) return target;
  return current + Math.sign(delta) * maxDelta;
}

function randomRange(random: () => number, a: number, b: number): number {
  const min = Math.min(finite(a, 0), finite(b, 0));
  const max = Math.max(finite(a, 0), finite(b, 0));
  return min + (max - min) * random();
}

function normalizePhase(phase: number): number {
  if (phase >= PHASE_WRAP) return phase - Math.floor(phase / PHASE_WRAP) * PHASE_WRAP;
  if (phase < 0) return phase + Math.ceil(-phase / PHASE_WRAP) * PHASE_WRAP;
  return phase;
}

function writeGround(transform: CoreComponents['Transform'], index: number, ground: (x: number, z: number) => number): void {
  const x = transform.x[index]!;
  const z = transform.z[index]!;
  transform.y[index] = finite(ground(x, z), 0);
}

/**
 * Small deterministic village population. Each villager owns one ECS entity;
 * locomotion state is kept in fixed-size arrays so the fixed-timestep update
 * does not create temporary objects or collections.
 */
export class Villagers {
  readonly entities: readonly Entity[];

  private readonly entityList: Entity[];
  private readonly world: World;
  private readonly c: CoreComponents;
  private readonly ground: (x: number, z: number) => number;
  private readonly count: number;
  private readonly role: Uint8Array;
  private readonly scale: Float32Array;
  private readonly baseSpeed: Float32Array;
  private readonly speed: Float32Array;
  private readonly random: Array<() => number>;
  private readonly active: Uint8Array;

  private readonly fromNode: Int32Array;
  private readonly toNode: Int32Array;
  private readonly previousNode: Int32Array;
  private readonly progress: Float32Array;
  private readonly dwellLeft: Float32Array;
  private readonly strollerWait: Float32Array;

  private readonly childAngle: Float32Array;
  private readonly childDirection: Int8Array;
  private readonly childCycle: Float32Array;
  private readonly childPause: Float32Array;

  private readonly skateAngle: Float32Array;
  private readonly skateDirection: Int8Array;
  private readonly skateCycle: Float32Array;
  private readonly skatePause: Float32Array;

  private readonly idleTimer: Float32Array;
  private readonly idleDuration: Float32Array;
  private readonly idleElapsed: Float32Array;
  private readonly idleOffsetX: Float32Array;
  private readonly idleOffsetZ: Float32Array;
  private readonly idleTurn: Float32Array;
  private readonly idleBaseX: Float32Array;
  private readonly idleBaseZ: Float32Array;
  private readonly idleBaseFace: Float32Array;

  private readonly motionX: Float32Array;
  private readonly motionZ: Float32Array;
  private readonly desiredSpeed: Float32Array;
  private readonly separationFactor: Float32Array;
  private readonly blockedBy: Int32Array;
  private readonly moving: Uint8Array;

  private readonly nodeX: Float32Array;
  private readonly nodeZ: Float32Array;
  private readonly nodeDwellMin: Float32Array;
  private readonly nodeDwellMax: Float32Array;
  private readonly nodeFaceX: Float32Array;
  private readonly nodeFaceZ: Float32Array;
  private readonly nodeHasDwell: Uint8Array;
  private readonly nodeHasFace: Uint8Array;
  private readonly nodeNeighbors: number[][];
  private readonly nodeById: Map<string, number>;

  constructor(
    world: World,
    c: CoreComponents,
    ground: (x: number, z: number) => number,
    graph: NavGraph,
    specs: VillagerSpec[],
  ) {
    this.world = world;
    this.c = c;
    this.ground = ground;
    this.count = specs.length;
    this.entityList = new Array<Entity>(this.count);
    this.entities = this.entityList;

    this.nodeById = new Map<string, number>();
    this.nodeX = new Float32Array(graph.nodes.length);
    this.nodeZ = new Float32Array(graph.nodes.length);
    this.nodeDwellMin = new Float32Array(graph.nodes.length);
    this.nodeDwellMax = new Float32Array(graph.nodes.length);
    this.nodeFaceX = new Float32Array(graph.nodes.length);
    this.nodeFaceZ = new Float32Array(graph.nodes.length);
    this.nodeHasDwell = new Uint8Array(graph.nodes.length);
    this.nodeHasFace = new Uint8Array(graph.nodes.length);
    this.nodeNeighbors = new Array<number[]>(graph.nodes.length);
    for (let n = 0; n < graph.nodes.length; n += 1) {
      const node = graph.nodes[n]!;
      this.nodeById.set(node.id, n);
      this.nodeX[n] = finite(node.x, 0);
      this.nodeZ[n] = finite(node.z, 0);
      this.nodeNeighbors[n] = [];
      if (node.dwell !== undefined) {
        this.nodeHasDwell[n] = 1;
        this.nodeDwellMin[n] = Math.max(0, Math.min(finite(node.dwell[0], 0), finite(node.dwell[1], 0)));
        this.nodeDwellMax[n] = Math.max(0, Math.max(finite(node.dwell[0], 0), finite(node.dwell[1], 0)));
      }
      if (node.face !== undefined) {
        this.nodeHasFace[n] = 1;
        this.nodeFaceX[n] = finite(node.face[0], this.nodeX[n]!);
        this.nodeFaceZ[n] = finite(node.face[1], this.nodeZ[n]!);
      }
    }
    for (let e = 0; e < graph.edges.length; e += 1) {
      const edge = graph.edges[e]!;
      const a = this.nodeById.get(edge[0]);
      const b = this.nodeById.get(edge[1]);
      if (a === undefined || b === undefined || a === b) continue;
      this.addNeighbor(a, b);
      this.addNeighbor(b, a);
    }

    this.specs = specs;
    const role = new Uint8Array(this.count);
    const active = new Uint8Array(this.count);
    this.scale = new Float32Array(this.count);
    this.baseSpeed = new Float32Array(this.count);
    this.speed = new Float32Array(this.count);
    this.random = new Array<() => number>(this.count);
    this.fromNode = new Int32Array(this.count);
    this.toNode = new Int32Array(this.count);
    this.previousNode = new Int32Array(this.count);
    this.progress = new Float32Array(this.count);
    this.dwellLeft = new Float32Array(this.count);
    this.strollerWait = new Float32Array(this.count);
    this.childAngle = new Float32Array(this.count);
    this.childDirection = new Int8Array(this.count);
    this.childCycle = new Float32Array(this.count);
    this.childPause = new Float32Array(this.count);
    this.skateAngle = new Float32Array(this.count);
    this.skateDirection = new Int8Array(this.count);
    this.skateCycle = new Float32Array(this.count);
    this.skatePause = new Float32Array(this.count);
    this.idleTimer = new Float32Array(this.count);
    this.idleDuration = new Float32Array(this.count);
    this.idleElapsed = new Float32Array(this.count);
    this.idleOffsetX = new Float32Array(this.count);
    this.idleOffsetZ = new Float32Array(this.count);
    this.idleTurn = new Float32Array(this.count);
    this.idleBaseX = new Float32Array(this.count);
    this.idleBaseZ = new Float32Array(this.count);
    this.idleBaseFace = new Float32Array(this.count);
    this.motionX = new Float32Array(this.count);
    this.motionZ = new Float32Array(this.count);
    this.desiredSpeed = new Float32Array(this.count);
    this.separationFactor = new Float32Array(this.count);
    this.blockedBy = new Int32Array(this.count);
    const moving = new Uint8Array(this.count);

    this.role = role;
    this.active = active;
    this.moving = moving;

    for (let i = 0; i < this.count; i += 1) {
      const spec = specs[i]!;
      const random = mulberry32(spec.seed);
      this.random[i] = random;
      const kind = this.roleFor(spec.role.kind);
      role[i] = kind;
      const villagerScale = spec.scale === undefined
        ? kind === ROLE_CHILD ? 0.72 : 1
        : positive(spec.scale, kind === ROLE_CHILD ? 0.72 : 1);
      this.scale[i] = villagerScale;
      this.baseSpeed[i] = kind === ROLE_STROLLER ? 0.5 + random() * 0.2 : kind === ROLE_CHILD ? 0.9 : kind === ROLE_SKATER ? 0.8 : 0;
      this.speed[i] = 0;
      this.fromNode[i] = -1;
      this.toNode[i] = -1;
      this.previousNode[i] = -1;
      this.blockedBy[i] = -1;

      const entity = world.create();
      this.entityList[i] = entity;
      const index = entityIndex(entity);
      let x = 0;
      let z = 0;
      let rotY = 0;

      if (spec.role.kind === 'stroller') {
        const start = this.nodeById.get(spec.role.start);
        const node = start !== undefined && start < graph.nodes.length ? start : -1;
        this.fromNode[i] = node;
        x = node >= 0 ? this.nodeX[node]! : 0;
        z = node >= 0 ? this.nodeZ[node]! : 0;
        this.childDirection[i] = 1;
        this.beginStrollerAtNode(i, node, random);
        rotY = this.strollerHeading(i, 0);
      } else if (spec.role.kind === 'child') {
        const child = spec.role;
        const radius = Math.max(0, finite(child.radius, 0));
        this.childAngle[i] = random() * TWO_PI;
        this.childDirection[i] = random() < 0.5 ? -1 : 1;
        this.childCycle[i] = randomRange(random, 1.5, 3.5);
        x = finite(child.center[0], 0) + Math.cos(this.childAngle[i]!) * radius;
        z = finite(child.center[1], 0) + Math.sin(this.childAngle[i]!) * radius;
        rotY = this.tangentHeading(-Math.sin(this.childAngle[i]!), Math.cos(this.childAngle[i]!), this.childDirection[i]!);
      } else if (spec.role.kind === 'skater') {
        const skater = spec.role;
        this.skateAngle[i] = random() * TWO_PI;
        this.skateDirection[i] = random() < 0.5 ? -1 : 1;
        this.skateCycle[i] = randomRange(random, 2.5, 5.5);
        const rx = Math.max(0, finite(skater.radii[0], 0));
        const rz = Math.max(0, finite(skater.radii[1], 0));
        x = finite(skater.center[0], 0) + Math.cos(this.skateAngle[i]!) * rx;
        z = finite(skater.center[1], 0) + Math.sin(this.skateAngle[i]!) * rz;
        rotY = this.tangentHeading(-rx * Math.sin(this.skateAngle[i]!), rz * Math.cos(this.skateAngle[i]!), this.skateDirection[i]!);
      } else {
        const idler = spec.role;
        x = finite(idler.at[0], 0);
        z = finite(idler.at[1], 0);
        const faceX = finite(idler.face[0], x);
        const faceZ = finite(idler.face[1], z);
        this.idleBaseX[i] = x;
        this.idleBaseZ[i] = z;
        this.idleBaseFace[i] = Math.atan2(faceX - x, faceZ - z);
        this.idleTimer[i] = randomRange(random, 6, 14);
        rotY = this.idleBaseFace[i]!;
      }

      addComponent(c.Transform, entity, { x, y: finite(ground(x, z), 0), z, rotY, scale: villagerScale });
      addComponent(c.Renderable, entity, { mesh: spec.mesh, flags: 0b11, tint: 0xffffffff });
      addComponent(c.Sway, entity, { amplitude: -STANDING_SWAY, frequency: 1, phase: random() * TWO_PI });
      c.Sway.phase[index] = normalizePhase(c.Sway.phase[index]!);
    }
  }

  /** fixed-timestep update (dt = 1/60), time = absolute seconds */
  update(dt: number, time: number, reducedMotion: boolean): void {
    void time;
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    const step = Math.min(dt, 0.25);
    const motionScale = reducedMotion ? 0.6 : 1;

    this.planMotion(motionScale);
    this.planSeparation();

    for (let i = 0; i < this.count; i += 1) {
      this.moving[i] = 0;
      if (this.role[i] === ROLE_STROLLER) {
        this.updateStroller(i, step, motionScale);
      } else if (this.role[i] === ROLE_CHILD) {
        this.updateChild(i, step, motionScale);
      } else if (this.role[i] === ROLE_SKATER) {
        this.updateSkater(i, step, motionScale);
      } else {
        this.updateIdler(i, step, motionScale);
      }
      const entity = this.entities[i]!;
      const index = entityIndex(entity);
      writeGround(this.c.Transform, index, this.ground);
      if (this.moving[i] === 0) {
        this.c.Sway.amplitude[index] = -STANDING_SWAY;
      }
    }
  }

  private readonly roleFor = (kind: VillagerRole['kind']): number => {
    if (kind === 'stroller') return ROLE_STROLLER;
    if (kind === 'child') return ROLE_CHILD;
    if (kind === 'skater') return ROLE_SKATER;
    return ROLE_IDLER;
  };

  private addNeighbor(a: number, b: number): void {
    const list = this.nodeNeighbors[a];
    if (list === undefined) return;
    for (let i = 0; i < list.length; i += 1) if (list[i] === b) return;
    list.push(b);
  }

  private beginStrollerAtNode(i: number, node: number, random: () => number): void {
    this.fromNode[i] = node;
    this.toNode[i] = -1;
    this.progress[i] = 0;
    if (this.nodeHasDwell[node] === 1) {
      this.dwellLeft[i] = randomRange(random, this.nodeDwellMin[node]!, this.nodeDwellMax[node]!);
      if (this.dwellLeft[i]! <= EPSILON) this.chooseNextNode(i, random);
    } else {
      this.dwellLeft[i] = 0;
      this.chooseNextNode(i, random);
    }
  }

  private chooseNextNode(i: number, random: () => number): void {
    const node = this.fromNode[i]!;
    const list = this.nodeNeighbors[node];
    if (list === undefined || list.length === 0) {
      this.toNode[i] = -1;
      return;
    }
    let candidates = 0;
    for (let n = 0; n < list.length; n += 1) {
      if (list[n] !== this.previousNode[i]) candidates += 1;
    }
    if (candidates === 0) candidates = list.length;
    let pick = Math.floor(random() * candidates);
    if (pick >= candidates) pick = candidates - 1;
    let selected = list[0]!;
    for (let n = 0; n < list.length; n += 1) {
      const candidate = list[n]!;
      if (candidates !== list.length && candidate === this.previousNode[i]) continue;
      if (pick === 0) {
        selected = candidate;
        break;
      }
      pick -= 1;
    }
    this.toNode[i] = selected;
    this.progress[i] = 0;
  }

  private strollerHeading(i: number, fallback: number): number {
    const from = this.fromNode[i]!;
    const to = this.toNode[i]!;
    if (this.dwellLeft[i]! > EPSILON && this.nodeHasFace[from] === 1) {
      return Math.atan2(this.nodeFaceX[from]! - this.nodeX[from]!, this.nodeFaceZ[from]! - this.nodeZ[from]!);
    }
    if (from >= 0 && to >= 0) {
      return Math.atan2(this.nodeX[to]! - this.nodeX[from]!, this.nodeZ[to]! - this.nodeZ[from]!);
    }
    return fallback;
  }

  private reverseStroller(i: number): void {
    const from = this.fromNode[i]!;
    const to = this.toNode[i]!;
    if (from < 0 || to < 0) return;
    this.fromNode[i] = to;
    this.toNode[i] = from;
    this.progress[i] = 1 - this.progress[i]!;
    this.strollerWait[i] = 0;
  }

  private planMotion(motionScale: number): void {
    const transform = this.c.Transform;
    for (let i = 0; i < this.count; i += 1) {
      this.motionX[i] = 0;
      this.motionZ[i] = 0;
      this.desiredSpeed[i] = 0;
      const kind = this.role[i]!;
      if (kind === ROLE_STROLLER) {
        const from = this.fromNode[i]!;
        const to = this.toNode[i]!;
        if (this.dwellLeft[i]! <= EPSILON && from >= 0 && to >= 0) {
          const dx = this.nodeX[to]! - this.nodeX[from]!;
          const dz = this.nodeZ[to]! - this.nodeZ[from]!;
          const length = Math.sqrt(dx * dx + dz * dz);
          if (length > EPSILON) {
            this.motionX[i] = dx / length;
            this.motionZ[i] = dz / length;
            this.desiredSpeed[i] = this.baseSpeed[i]! * motionScale;
          }
        }
      } else if (kind === ROLE_CHILD) {
        const spec = this.specFor(i).role;
        if (spec.kind === 'child' && this.childPause[i]! <= EPSILON) {
          const dx = -Math.sin(this.childAngle[i]!) * this.childDirection[i]!;
          const dz = Math.cos(this.childAngle[i]!) * this.childDirection[i]!;
          const length = Math.sqrt(dx * dx + dz * dz);
          if (length > EPSILON && spec.radius > EPSILON) {
            this.motionX[i] = dx / length;
            this.motionZ[i] = dz / length;
            this.desiredSpeed[i] = this.baseSpeed[i]! * motionScale;
          }
        }
      } else if (kind === ROLE_SKATER) {
        const spec = this.specFor(i).role;
        if (spec.kind === 'skater' && this.skatePause[i]! <= EPSILON) {
          const rx = Math.max(0, finite(spec.radii[0], 0));
          const rz = Math.max(0, finite(spec.radii[1], 0));
          const dx = -rx * Math.sin(this.skateAngle[i]!) * this.skateDirection[i]!;
          const dz = rz * Math.cos(this.skateAngle[i]!) * this.skateDirection[i]!;
          const length = Math.sqrt(dx * dx + dz * dz);
          if (length > EPSILON && rx > EPSILON && rz > EPSILON) {
            this.motionX[i] = dx / length;
            this.motionZ[i] = dz / length;
            this.desiredSpeed[i] = this.baseSpeed[i]! * motionScale;
          }
        }
      }
      // Keep the read explicit so a component-less role never produces stale motion.
      void transform;
    }
  }

  private planSeparation(): void {
    const transform = this.c.Transform;
    for (let i = 0; i < this.count; i += 1) {
      this.separationFactor[i] = 1;
      this.blockedBy[i] = -1;
    }

    for (let i = 0; i < this.count; i += 1) {
      if (this.desiredSpeed[i]! <= EPSILON) continue;
      const entityI = this.entities[i]!;
      const indexI = entityIndex(entityI);
      const xi = transform.x[indexI]!;
      const zi = transform.z[indexI]!;
      for (let j = 0; j < this.count; j += 1) {
        if (i === j) continue;
        const entityJ = this.entities[j]!;
        const indexJ = entityIndex(entityJ);
        const dx = transform.x[indexJ]! - xi;
        const dz = transform.z[indexJ]! - zi;
        const distance = Math.sqrt(dx * dx + dz * dz);
        if (distance <= EPSILON) continue;
        const forward = dx * this.motionX[i]! + dz * this.motionZ[i]!;
        if (forward <= distance * 0.4) continue;
        const gap = SEPARATION * Math.min(this.scale[i]!, this.scale[j]!);
        const buffer = 0.5;
        if (distance >= gap + buffer) continue;
        const factor = clamp((distance - gap) / buffer, 0, 1);
        if (factor < this.separationFactor[i]!) {
          this.separationFactor[i] = factor;
          this.blockedBy[i] = j;
        }
      }
      if (this.separationFactor[i]! < 0.05 && this.role[i] === ROLE_STROLLER) {
        this.strollerWait[i] = this.strollerWait[i]! + 1 / 60;
        const blocker = this.blockedBy[i]!;
        if (this.strollerWait[i]! > 3 && blocker >= 0 && i > blocker) this.reverseStroller(i);
      } else if (this.separationFactor[i]! > 0.2) {
        this.strollerWait[i] = Math.max(0, this.strollerWait[i]! - 0.1);
      }
    }
  }

  private updateStroller(i: number, dt: number, motionScale: number): void {
    const entity = this.entities[i]!;
    const index = entityIndex(entity);
    const transform = this.c.Transform;
    const random = this.random[i]!;
    const from = this.fromNode[i]!;
    const to = this.toNode[i]!;
    const targetSpeed = this.desiredSpeed[i]! * this.separationFactor[i]!;
    this.speed[i] = approach(this.speed[i]!, targetSpeed, ACCELERATION * dt);
    this.speed[i] = this.limitSpeedBySeparation(i, index, dt, this.speed[i]!);

    if (this.dwellLeft[i]! > EPSILON || from < 0 || to < 0) {
      this.speed[i] = approach(this.speed[i]!, 0, ACCELERATION * dt);
      if (from >= 0) {
        transform.x[index] = this.nodeX[from]!;
        transform.z[index] = this.nodeZ[from]!;
        const target = this.strollerHeading(i, transform.rotY[index]!);
        transform.rotY[index] = turnToward(transform.rotY[index]!, target, TURN_RATE * dt);
        if (this.dwellLeft[i]! > EPSILON) {
          this.dwellLeft[i] = Math.max(0, this.dwellLeft[i]! - dt);
          if (this.dwellLeft[i]! <= EPSILON) this.chooseNextNode(i, random);
        }
      }
      return;
    }

    const dx = this.nodeX[to]! - this.nodeX[from]!;
    const dz = this.nodeZ[to]! - this.nodeZ[from]!;
    const length = Math.sqrt(dx * dx + dz * dz);
    if (!(length > EPSILON)) {
      this.previousNode[i] = from;
      this.fromNode[i] = to;
      this.beginStrollerAtNode(i, to, random);
      return;
    }

    const target = Math.atan2(dx, dz);
    transform.rotY[index] = turnToward(transform.rotY[index]!, target, TURN_RATE * dt);
    const travel = Math.min(this.speed[i]! * dt, length * (1 - this.progress[i]!));
    if (travel > MOVING_EPSILON) {
      this.progress[i] = this.progress[i]! + travel / length;
      this.moving[i] = 1;
      const swing = 0.45 * clamp(this.speed[i]! / Math.max(this.baseSpeed[i]! * motionScale, EPSILON), 0, 1);
      this.writeMotionSway(i, index, swing, this.speed[i]!, dt);
    }
    if (this.progress[i]! >= 1 - EPSILON) {
      this.progress[i] = 0;
      this.previousNode[i] = from;
      this.fromNode[i] = to;
      this.toNode[i] = -1;
      transform.x[index] = this.nodeX[to]!;
      transform.z[index] = this.nodeZ[to]!;
      if (this.nodeHasDwell[to] === 1) {
        this.dwellLeft[i] = randomRange(random, this.nodeDwellMin[to]!, this.nodeDwellMax[to]!);
        if (this.dwellLeft[i]! <= EPSILON) this.chooseNextNode(i, random);
      } else {
        this.chooseNextNode(i, random);
      }
    } else {
      const p = this.progress[i]!;
      transform.x[index] = this.nodeX[from]! + dx * p;
      transform.z[index] = this.nodeZ[from]! + dz * p;
    }
  }

  private updateChild(i: number, dt: number, motionScale: number): void {
    const spec = this.specFor(i).role;
    if (spec.kind !== 'child') return;
    const entity = this.entities[i]!;
    const index = entityIndex(entity);
    const transform = this.c.Transform;
    const radius = Math.max(0, finite(spec.radius, 0));
    const centerX = finite(spec.center[0], 0);
    const centerZ = finite(spec.center[1], 0);
    if (this.childPause[i]! > EPSILON) {
      this.childPause[i] = Math.max(0, this.childPause[i]! - dt);
      this.speed[i] = approach(this.speed[i]!, 0, ACCELERATION * dt);
    } else {
      this.childCycle[i] = this.childCycle[i]! - dt;
      const targetSpeed = this.desiredSpeed[i]! * this.separationFactor[i]!;
      this.speed[i] = approach(this.speed[i]!, targetSpeed, ACCELERATION * dt);
      this.speed[i] = this.limitSpeedBySeparation(i, index, dt, this.speed[i]!);
      if (radius > EPSILON) {
        this.childAngle[i] = this.childAngle[i]! + this.childDirection[i]! * (this.speed[i]! / radius) * dt;
        this.childAngle[i] = normalizePhase(this.childAngle[i]!);
      }
      if (this.childCycle[i]! <= 0) {
        const random = this.random[i]!;
        this.childPause[i] = randomRange(random, 0.45, 1.1);
        this.childCycle[i] = randomRange(random, 1.5, 3.5);
        this.childDirection[i] = (this.childDirection[i]! * -1) as -1 | 1;
      }
    }
    transform.x[index] = centerX + Math.cos(this.childAngle[i]!) * radius;
    transform.z[index] = centerZ + Math.sin(this.childAngle[i]!) * radius;
    if (this.speed[i]! > MOVING_EPSILON && this.childPause[i]! <= EPSILON && radius > EPSILON) {
      const dx = -Math.sin(this.childAngle[i]!) * this.childDirection[i]!;
      const dz = Math.cos(this.childAngle[i]!) * this.childDirection[i]!;
      transform.rotY[index] = turnToward(transform.rotY[index]!, Math.atan2(dx, dz), TURN_RATE * dt);
      this.moving[i] = 1;
      const maxSwing = motionScale < 1 ? 0.45 : 0.6;
      const swing = maxSwing * clamp(this.speed[i]! / Math.max(this.baseSpeed[i]! * motionScale, EPSILON), 0, 1);
      this.writeMotionSway(i, index, swing, this.speed[i]!, dt);
    }
  }

  private updateSkater(i: number, dt: number, motionScale: number): void {
    const spec = this.specFor(i).role;
    if (spec.kind !== 'skater') return;
    const entity = this.entities[i]!;
    const index = entityIndex(entity);
    const transform = this.c.Transform;
    const rx = Math.max(0, finite(spec.radii[0], 0));
    const rz = Math.max(0, finite(spec.radii[1], 0));
    const centerX = finite(spec.center[0], 0);
    const centerZ = finite(spec.center[1], 0);
    if (this.skatePause[i]! > EPSILON) {
      this.skatePause[i] = Math.max(0, this.skatePause[i]! - dt);
      this.speed[i] = approach(this.speed[i]!, 0, ACCELERATION * dt);
    } else {
      this.skateCycle[i] = this.skateCycle[i]! - dt;
      const targetSpeed = this.desiredSpeed[i]! * this.separationFactor[i]!;
      this.speed[i] = approach(this.speed[i]!, targetSpeed, ACCELERATION * dt);
      this.speed[i] = this.limitSpeedBySeparation(i, index, dt, this.speed[i]!);
      const tangentX = -rx * Math.sin(this.skateAngle[i]!);
      const tangentZ = rz * Math.cos(this.skateAngle[i]!);
      const tangentLength = Math.sqrt(tangentX * tangentX + tangentZ * tangentZ);
      if (tangentLength > EPSILON) this.skateAngle[i] = this.skateAngle[i]! + this.skateDirection[i]! * (this.speed[i]! / tangentLength) * dt;
      this.skateAngle[i] = normalizePhase(this.skateAngle[i]!);
      if (this.skateCycle[i]! <= 0) {
        const random = this.random[i]!;
        this.skatePause[i] = randomRange(random, 0.8, 1.6);
        this.skateCycle[i] = randomRange(random, 2.5, 5.5);
        this.skateDirection[i] = (this.skateDirection[i]! * -1) as -1 | 1;
      }
    }
    transform.x[index] = centerX + Math.cos(this.skateAngle[i]!) * rx;
    transform.z[index] = centerZ + Math.sin(this.skateAngle[i]!) * rz;
    if (this.speed[i]! > MOVING_EPSILON && this.skatePause[i]! <= EPSILON && rx > EPSILON && rz > EPSILON) {
      const dx = -rx * Math.sin(this.skateAngle[i]!) * this.skateDirection[i]!;
      const dz = rz * Math.cos(this.skateAngle[i]!) * this.skateDirection[i]!;
      transform.rotY[index] = turnToward(transform.rotY[index]!, Math.atan2(dx, dz), TURN_RATE * dt);
      this.moving[i] = 1;
      const swing = (motionScale < 1 ? 0.08 : 0.12) * clamp(this.speed[i]! / Math.max(this.baseSpeed[i]! * motionScale, EPSILON), 0, 1);
      this.writeMotionSway(i, index, swing, this.speed[i]! * 0.65, dt);
    }
  }

  private updateIdler(i: number, dt: number, motionScale: number): void {
    const entity = this.entities[i]!;
    const index = entityIndex(entity);
    const transform = this.c.Transform;
    if (this.active[i] === 0) {
      this.idleTimer[i] = Math.max(0, this.idleTimer[i]! - dt);
      transform.x[index] = this.idleBaseX[i]!;
      transform.z[index] = this.idleBaseZ[i]!;
      transform.rotY[index] = turnToward(transform.rotY[index]!, this.idleBaseFace[i]!, TURN_RATE * dt);
      if (this.idleTimer[i]! <= EPSILON) {
        const random = this.random[i]!;
        const angle = random() * TWO_PI;
        const distance = randomRange(random, 0.03, 0.06);
        this.idleOffsetX[i] = Math.cos(angle) * distance;
        this.idleOffsetZ[i] = Math.sin(angle) * distance;
        this.idleTurn[i] = (random() * 2 - 1) * 0.25;
        this.idleDuration[i] = randomRange(random, 1.2, 2) / motionScale;
        this.idleElapsed[i] = 0;
        this.active[i] = 1;
      }
      return;
    }

    this.idleElapsed[i] = this.idleElapsed[i]! + dt;
    const progress = clamp(this.idleElapsed[i]! / Math.max(this.idleDuration[i]!, EPSILON), 0, 1);
    const wave = Math.sin(Math.PI * progress);
    transform.x[index] = this.idleBaseX[i]! + this.idleOffsetX[i]! * wave;
    transform.z[index] = this.idleBaseZ[i]! + this.idleOffsetZ[i]! * wave;
    transform.rotY[index] = turnToward(transform.rotY[index]!, this.idleBaseFace[i]! + this.idleTurn[i]! * wave, TURN_RATE * dt);
    if (progress < 1) {
      this.moving[i] = 1;
      this.writeMotionSway(i, index, 0.1 * Math.abs(Math.cos(Math.PI * progress)), 0.03 * motionScale, dt);
    } else {
      this.active[i] = 0;
      this.idleTimer[i] = randomRange(this.random[i]!, 6, 14);
      transform.x[index] = this.idleBaseX[i]!;
      transform.z[index] = this.idleBaseZ[i]!;
      transform.rotY[index] = turnToward(transform.rotY[index]!, this.idleBaseFace[i]!, TURN_RATE * dt);
    }
  }

  private writeMotionSway(i: number, index: number, swing: number, phaseSpeed: number, dt: number): void {
    const sway = this.c.Sway;
    const scale = Math.max(this.scale[i]!, EPSILON);
    sway.phase[index] = normalizePhase(sway.phase[index]! + (phaseSpeed / (0.5 * scale)) * Math.PI * dt);
    sway.amplitude[index] = -Math.max(STANDING_SWAY, Math.min(0.6, swing));
  }

  private limitSpeedBySeparation(i: number, index: number, dt: number, speed: number): number {
    const blocker = this.blockedBy[i]!;
    if (blocker < 0 || this.separationFactor[i]! >= 1) return speed;
    const blockerIndex = entityIndex(this.entities[blocker]!);
    const transform = this.c.Transform;
    const dx = transform.x[blockerIndex]! - transform.x[index]!;
    const dz = transform.z[blockerIndex]! - transform.z[index]!;
    const distance = Math.sqrt(dx * dx + dz * dz);
    const gap = SEPARATION * Math.min(this.scale[i]!, this.scale[blocker]!);
    const available = Math.max(0, distance - gap);
    return Math.min(speed, available / Math.max(dt * 2, EPSILON));
  }

  private tangentHeading(dx: number, dz: number, direction: number): number {
    return Math.atan2(dx * direction, dz * direction);
  }

  private specFor(i: number): VillagerSpec {
    // The specs array is captured in the constructor closure-free through this
    // private table, keeping update logic on typed state only.
    return this.specs[i]!;
  }

  private readonly specs: VillagerSpec[];
}
