import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData } from '../engine/renderer/meshBuilder';
import { RIG, decodeRig, rigAmplitude, rigTint, type RigMode } from './rig';
import { beam, bulb, box } from './meshKit';

/**
 * Bicycles (owner request: "Thanh Hưng gives cô Năm a ride; Minh Wang rides Cẩm Tú on his bicycle"). Each bike
 * follows a lane loop near the curb at an easy pace, slows for cars and people ahead, rings its bell at people in
 * the way; the rider pedals (RIG.RIDE, crank phase from distance) and the passenger rides side-saddle on the rack
 * (RIG.PASSENGER). Fixed step, no allocation per step.
 */
/** A zebra crossing a bike may meet: centre, the road's unit tangent there, and the carriageway half width. */
export interface Zebra {
  x: number;
  z: number;
  tx: number;
  tz: number;
  half: number;
}

export interface BikeSpec {
  /** Stable story/debug id; ordinary ambient bikes may omit it. */
  id?: string;
  /** The renderer treats a motorbike like a cycle for pose and lane-following purposes. */
  vehicle?: 'bicycle' | 'motorbike';
  bike: number;
  /** Optional per-bike colour multiplier; riders and passengers keep their original materials. */
  tint?: number;
  /** Optional sparkle mesh; when set, a small star trail follows the moving bicycle. */
  sparkle?: number;
  /** Optional small Christmas-light garland attached to the bicycle frame. */
  lights?: number;
  /** Optional faceted exhaust puff mesh for a scripted motorbike rev. */
  exhaustSmoke?: number;
  /** Optional emissive exhaust flame mesh for an occasional high-rev wheelie burst. */
  exhaustFlame?: number;
  /** Named ride whose face the exhaust should reach. */
  exhaustTargetId?: string;
  /** Closed wheelie mesh with the same origin; the ride swaps to it during a stunt. */
  wheelieBike?: number;
  /** Fast named rides may weave around cars when a side gap is clear. */
  overtake?: boolean;
  rider: { mesh: number; scale: number; headLift?: number };
  passenger?: { mesh: number; scale: number };
  /** Seat height and rear-rider offset in model units; the motorbike has a slightly taller seat. */
  saddleY?: number;
  passengerOffset?: number;
  lane: [number, number][];
  speed: number;
  /** Cruise speed after a scripted acceleration beat; ordinary bicycles leave this unset. */
  fastSpeed?: number;
  startT: number;
}

interface BikeSparkle {
  e: Entity;
  age: number;
  x: number;
  y: number;
  z: number;
  on: boolean;
}

interface BikeSmokePuff {
  e: Entity;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  on: boolean;
}

interface BikeFlamePuff {
  e: Entity;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  on: boolean;
}

interface Bike {
  spec: BikeSpec;
  bike: Entity;
  rider: Entity;
  passenger: Entity | null;
  cum: Float64Array;
  total: number;
  s: number;
  v: number;
  heading: number;
  crank: number;
  bellCooldown: number;
  x: number;
  z: number;
  /** seconds stopped behind a car; then the bike goes round it for a moment (no car/bike stand-off) */
  wait: number;
  ghost: number;
  /** what it stopped for last (diagnostics): 0 nothing, 1 car, 2 person, 3 bike */
  held: number;
  /** seconds held by someone standing in the way, then seconds edging round them */
  peopleWait: number;
  edge: number;
  sparkles: BikeSparkle[];
  sparkleTimer: number;
  sparkleSeed: number;
  lights: Entity | null;
  passengerScale: number;
  scriptedStop: boolean;
  speedOverride: number | null;
  smokePuffs: BikeSmokePuff[];
  smokeBursts: number;
  smokeTimer: number;
  smokeSeed: number;
  flamePuffs: BikeFlamePuff[];
  flameCooldown: number;
  flameSeed: number;
  laneShift: number;
  laneTarget: number;
  passSide: number;
  passTimer: number;
  passCooldown: number;
  overtakes: number;
  wheelieRemaining: number;
  wheelieCooldown: number;
  wheelieActive: boolean;
}

export interface RidePose {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
}

export interface PassengerPose {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

const SADDLE_Y = 0.535;
const RACK_Y = 0.475;

function approach(value: number, target: number, amount: number): number {
  if (value < target) return Math.min(target, value + amount);
  return Math.max(target, value - amount);
}

/** Small double-sided Christmas-light garland covering the frame, handlebar and both wheels. */
export function buildBikeLightMesh(): MeshData {
  const b = new MeshBuilder();
  const wire = hexToRgb8('#274339');
  const palette = ['#FFE1A2', '#F6B85D', '#FF8F7A', '#9FE6B4', '#A6D8FF'].map(hexToRgb8);

  // Engine bicycle coordinates: front is +Z, the wheel centres are at z ±0.34 and y 0.21.
  const framePath: readonly (readonly [number, number])[] = [
    [-0.34, 0.22], [-0.15, 0.43], [-0.08, 0.54], [0.0, 0.27], [0.30, 0.49], [0.34, 0.22], [0.0, 0.27], [-0.34, 0.22],
  ];
  const addPath = (x: number, path: readonly (readonly [number, number])[], phase: number): void => {
    for (let i = 0; i < path.length; i += 1) {
      const [z, y] = path[i]!;
      if (i > 0) {
        const [pz, py] = path[i - 1]!;
        beam(b, [x, py, pz], [x, y, z], 0.005, wire, MATERIAL.metal, 4, false);
      }
      bulb(b, x, y, z, 0.019, palette[(i + phase) % palette.length]!, 2.1);
    }
  };
  for (const x of [-0.16, 0.16]) {
    addPath(x, framePath, x > 0 ? 1 : 0);
  }

  // A small strand follows each wheel rim, keeping the whole bicycle readable at isometric distance.
  for (const wheelZ of [-0.34, 0.34]) {
    for (const x of [-0.14, 0.14]) {
      const points: [number, number, number][] = [];
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * Math.PI * 2;
        points.push([x, 0.21 + Math.sin(a) * 0.18, wheelZ + Math.cos(a) * 0.18]);
      }
      for (let k = 0; k < points.length; k += 1) {
        beam(b, points[k]!, points[(k + 1) % points.length]!, 0.004, wire, MATERIAL.metal, 3, false);
        if (k % 2 === 0) {
          const [px, py, pz] = points[k]!;
          bulb(b, px, py, pz, 0.017, palette[(k / 2 + (x > 0 ? 1 : 0)) % palette.length]!, 2.0);
        }
      }
    }
  }

  // Handlebar strand: five tiny bulbs sit on the crossbar without obscuring the rider's hands.
  beam(b, [-0.21, 0.65, 0.22], [0.21, 0.65, 0.22], 0.005, wire, MATERIAL.metal, 4, false);
  for (let k = 0; k < 5; k += 1) {
    bulb(b, -0.2 + k * 0.1, 0.65, 0.22, 0.018, palette[(k + 2) % palette.length]!, 2.2);
  }
  return b.build();
}

/** A compact bike rack for the park: three coloured hoops, a timber base and a small sign plate. */
export function buildBikeParking(): MeshData {
  const b = new MeshBuilder();
  const steel = hexToRgb8('#33485A');
  const wood = hexToRgb8('#7E5A4C');
  const accent = hexToRgb8('#F1B85B');
  box(b, -1.35, 0.02, -0.16, 1.35, 0.16, 0.16, wood, MATERIAL.wood);
  for (const [x, color] of [[-0.82, '#F27D72'], [0, '#78C8E8'], [0.82, '#A6D98C']] as [number, string][]) {
    beam(b, [x - 0.33, 0.16, 0], [x - 0.33, 0.72, 0], 0.055, steel, MATERIAL.metal, 6);
    beam(b, [x - 0.33, 0.72, 0], [x + 0.33, 0.72, 0], 0.055, steel, MATERIAL.metal, 6);
    beam(b, [x + 0.33, 0.72, 0], [x + 0.33, 0.16, 0], 0.055, steel, MATERIAL.metal, 6);
    bulb(b, x, 0.72, 0, 0.07, hexToRgb8(color), 1.4);
  }
  box(b, 1.45, 0.75, -0.06, 1.58, 1.45, 0.06, steel, MATERIAL.metal);
  box(b, 1.47, 1.02, -0.075, 1.56, 1.37, 0.075, accent, MATERIAL.snow);
  return b.build();
}

export class Bicycles {
  readonly entities: Entity[] = [];
  readonly riders: Entity[] = [];
  readonly passengers: Entity[] = [];
  private readonly bikes: Bike[] = [];

  constructor(
    world: World,
    private readonly c: CoreComponents,
    private readonly ground: (x: number, z: number) => number,
    specs: BikeSpec[],
    private readonly onBell: (x: number, z: number) => void = () => {},
  ) {
    for (const spec of specs) {
      const n = spec.lane.length;
      const cum = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) {
        const a = spec.lane[i]!;
        const b = spec.lane[(i + 1) % n]!;
        cum[i + 1] = cum[i]! + Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      const make = (mesh: number, scale: number, rigged: boolean, tint = 0xffffffff, track = true, rig: RigMode = RIG.RIDE, poseParam = 0): Entity => {
        const e = world.create();
        addComponent(c.Transform, e, { x: 0, y: 0, z: 0, rotY: 0, scale });
        addComponent(c.Renderable, e, { mesh, flags: 0b11, tint: rigged ? rigTint(poseParam) : tint });
        if (rigged) addComponent(c.Sway, e, { amplitude: rigAmplitude(rig, 1), frequency: 1, phase: 0 });
        if (track) this.entities.push(e);
        return e;
      };
      const bike = make(spec.bike, 1, false, spec.tint);
      // Every cyclist keeps a relaxed, forward-looking head. Named riders may still override the weight.
      const rider = make(spec.rider.mesh, spec.rider.scale, true, 0xffffffff, true, RIG.RIDE, spec.rider.headLift ?? 1);
      const passenger = spec.passenger ? make(spec.passenger.mesh, spec.passenger.scale, true, 0xffffffff, true, RIG.PASSENGER) : null;
      const lights = spec.lights === undefined ? null : make(spec.lights, 1, false, 0xffffffff, false);
      const sparkles: BikeSparkle[] = spec.sparkle === undefined ? [] : Array.from({ length: 8 }, () => ({
        e: make(spec.sparkle!, 0, false, 0xffffffff, false), age: 0, x: 0, y: -50, z: 0, on: false,
      }));
      const smokePuffs: BikeSmokePuff[] = spec.exhaustSmoke === undefined ? [] : Array.from({ length: 8 }, () => ({
        e: make(spec.exhaustSmoke!, 0, false, 0xffa9afb8, false), age: 1, life: 0, x: 0, y: -50, z: 0,
        vx: 0, vy: 0, vz: 0, on: false,
      }));
      for (const puff of smokePuffs) this.c.Renderable.flags[entityIndex(puff.e)] = 0;
      const flamePuffs: BikeFlamePuff[] = spec.exhaustFlame === undefined ? [] : Array.from({ length: 4 }, () => ({
        e: make(spec.exhaustFlame!, 0, false, 0xffffffff, false), age: 1, life: 0, x: 0, y: -50, z: 0, on: false,
      }));
      for (const puff of flamePuffs) this.c.Renderable.flags[entityIndex(puff.e)] = 0;
      this.riders.push(rider);
      if (passenger) this.passengers.push(passenger);
      const total = cum[n]!;
      const b: Bike = {
        spec,
        bike,
        rider,
        passenger,
        cum,
        total,
        s: total * spec.startT,
        v: spec.speed,
        heading: 0,
        crank: 0,
        bellCooldown: 2,
        x: 0,
        z: 0,
        wait: 0,
        ghost: 0,
        held: 0,
        peopleWait: 0,
        edge: 0,
        sparkles,
        sparkleTimer: 0.04,
        sparkleSeed: Math.floor(spec.startT * 100000 + spec.speed * 1000) + 1,
        lights,
        passengerScale: spec.passenger?.scale ?? 0,
        scriptedStop: false,
        speedOverride: null,
        smokePuffs,
        smokeBursts: 0,
        smokeTimer: 0,
        smokeSeed: Math.floor(spec.startT * 100000 + spec.speed * 1000) + 17,
        flamePuffs,
        flameCooldown: 0.3,
        flameSeed: Math.floor(spec.startT * 100000 + spec.speed * 1000) + 29,
        laneShift: 0,
        laneTarget: 0,
        passSide: 1,
        passTimer: 0,
        passCooldown: 0,
        overtakes: 0,
        wheelieRemaining: 0,
        wheelieCooldown: 0,
        wheelieActive: false,
      };
      this.locate(b);
      b.heading = this.tangent(b);
      this.bikes.push(b);
      this.write(b, 0);
    }
  }

  /** Bike positions (x, z) for cars to give way to. */
  /** Diagnostics: x, z, speed and what each bike is holding back for (0 none, 1 car, 2 person, 3 bike). */
  debug(): number[][] {
    return this.bikes.map((b) => {
      const [x, z] = this.positionOf(b);
      return [Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(b.v * 100) / 100, b.held, Math.round(b.ghost * 10) / 10];
    });
  }

  /** Dev-only diagnostic: active star particles per bicycle. */
  sparkleDebug(): number[] {
    return this.bikes.map((b) => b.sparkles.reduce((count, sparkle) => count + (sparkle.on ? 1 : 0), 0));
  }

  /** Dev-only diagnostic: [rider mode, rider value, passenger mode or -1, passenger value or -1, rider head-lift]. */
  poseDebug(): number[][] {
    const S = this.c.Sway;
    return this.bikes.map((b) => {
      const rider = decodeRig(S.amplitude[entityIndex(b.rider)] ?? 0);
      const passenger = b.passenger ? decodeRig(S.amplitude[entityIndex(b.passenger)] ?? 0) : null;
      return [rider?.mode ?? -1, rider?.value ?? -1, passenger?.mode ?? -1, passenger?.value ?? -1, b.spec.rider.headLift ?? 1];
    });
  }

  /** Whether a named story ride exists. */
  has(id: string): boolean {
    return this.bikes.some((b) => b.spec.id === id);
  }

  /** Hold or release a named ride at its current lane position for a scripted scene. */
  setScriptedStop(id: string, stopped: boolean): boolean {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b) return false;
    b.scriptedStop = stopped;
    if (stopped) {
      b.laneTarget = 0;
      b.wheelieRemaining = 0;
      b.wheelieActive = false;
      b.flameCooldown = 0.4;
    }
    if (!stopped) {
      b.wait = 0;
      b.peopleWait = 0;
      b.edge = 0;
    }
    return true;
  }

  /** Release a named ride at its authored fast speed, with a short launch kick. */
  setFastSpeed(id: string): boolean {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b || b.spec.fastSpeed === undefined) return false;
    b.speedOverride = b.spec.fastSpeed;
    b.v = Math.max(b.v, b.spec.fastSpeed * 0.72);
    if (b.spec.wheelieBike !== undefined) {
      b.wheelieRemaining = 1.65;
      b.wheelieCooldown = 5.5;
      b.wheelieActive = true;
      b.flameCooldown = 0.24;
    }
    return true;
  }

  /** Trigger a short front-wheel lift on a named ride. */
  triggerWheelie(id: string, seconds = 1.35): boolean {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b || b.spec.wheelieBike === undefined) return false;
    b.wheelieRemaining = Math.max(b.wheelieRemaining, Math.max(0.2, seconds));
    b.wheelieCooldown = Math.max(b.wheelieCooldown, 4.5);
    b.wheelieActive = true;
    b.flameCooldown = Math.min(b.flameCooldown, 0.18);
    return true;
  }

  /** Dev-only diagnostic: [lateral weave, active wheelie, completed overtakes] per ride. */
  stuntDebug(): number[][] {
    return this.bikes.map((b) => [Math.round(b.laneShift * 100) / 100, b.wheelieActive ? 1 : 0, b.overtakes]);
  }

  /** Queue a visible exhaust burst aimed at the configured target ride. */
  revExhaust(id: string, puffs = 5): boolean {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b || !b.smokePuffs.length) return false;
    b.smokeBursts = Math.max(b.smokeBursts, Math.max(1, Math.floor(puffs)));
    b.smokeTimer = 0;
    return true;
  }

  /** Dev-only diagnostic: active exhaust puffs per ride. */
  exhaustDebug(): number[] {
    return this.bikes.map((b) => b.smokePuffs.reduce((count, puff) => count + (puff.on ? 1 : 0), 0));
  }

  /** Dev-only diagnostic: active exhaust flames per ride. */
  flameDebug(): number[] {
    return this.bikes.map((b) => b.flamePuffs.reduce((count, puff) => count + (puff.on ? 1 : 0), 0));
  }

  /** Current world-space pose of a named ride. */
  ridePose(id: string): RidePose | null {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b) return null;
    const [x, z] = this.positionOf(b);
    return { x, y: this.ground(x, z), z, heading: b.heading, speed: b.v };
  }

  /** Position where a passenger would sit on a named ride. */
  passengerPose(id: string, scale: number): PassengerPose | null {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b) return null;
    return this.passengerPoseFor(b, scale);
  }

  /** Transfer a passenger entity away from a ride without destroying its name tag or rig state. */
  detachPassenger(id: string): { entity: Entity; scale: number } | null {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b || !b.passenger) return null;
    const entity = b.passenger;
    const scale = b.passengerScale;
    b.passenger = null;
    b.passengerScale = 0;
    return { entity, scale };
  }

  /** Mount an existing passenger entity on another named ride. */
  mountPassenger(id: string, entity: Entity, scale: number): boolean {
    const b = this.bikes.find((candidate) => candidate.spec.id === id);
    if (!b || b.passenger) return false;
    b.passenger = entity;
    b.passengerScale = scale;
    if (!this.passengers.includes(entity)) this.passengers.push(entity);
    return true;
  }

  /** Place a detached passenger during a short scripted transfer animation. */
  placePassenger(entity: Entity, pose: PassengerPose, scale: number): void {
    const i = entityIndex(entity);
    this.c.Transform.x[i] = pose.x;
    this.c.Transform.y[i] = pose.y;
    this.c.Transform.z[i] = pose.z;
    this.c.Transform.rotY[i] = pose.rotY;
    this.c.Transform.scale[i] = scale;
    this.c.Sway.amplitude[i] = rigAmplitude(RIG.PASSENGER, 1);
  }

  /** Bike positions (x, z), and their headings when `headings` is given (people at a zebra watch them). */
  positions(out: Float32Array, headings?: Float32Array): number {
    let n = 0;
    for (const b of this.bikes) {
      if (n * 2 + 1 >= out.length || (headings && n >= headings.length)) break;
      const [x, z] = this.positionOf(b);
      out[n * 2] = x;
      out[n * 2 + 1] = z;
      if (headings) headings[n] = b.heading;
      n++;
    }
    return n;
  }

  /** Zebra crossings on the bikes' roads: centre, road tangent and carriageway half width. */
  setZebras(zebras: readonly Zebra[]): void {
    this.zebras = zebras;
  }
  private zebras: readonly Zebra[] = [];

  /**
   * How far ahead (from the bike) to stop for a zebra in use: someone on its stripes or standing at its kerb, on the
   * bike's road within 5 m; Infinity when none. A bike already at the stripes rides on.
   */
  private zebraStop(b: Bike, fx: number, fz: number, people: Float32Array, peopleCount: number): number {
    let stop = Infinity;
    const [bx, bz] = this.positionOf(b);
    for (const z of this.zebras) {
      const dx = z.x - bx;
      const dz = z.z - bz;
      const along = dx * fx + dz * fz;
      if (along < 1.0 || along > 5) continue;
      if (Math.abs(fx * z.tx + fz * z.tz) < 0.7 || Math.abs(-dx * z.tz + dz * z.tx) > z.half + 0.5) continue;
      for (let i = 0; i < peopleCount; i++) {
        const px = people[i * 2]! - z.x;
        const pz = people[i * 2 + 1]! - z.z;
        if (Math.abs(px * z.tx + pz * z.tz) < 0.9 && Math.abs(-px * z.tz + pz * z.tx) < z.half + 0.8) {
          // the front wheel stops short of the stripes (the target speed reaches 0 at 1.1 m from an obstacle)
          stop = Math.min(stop, along - 0.25);
          break;
        }
      }
    }
    return stop;
  }

  update(dt: number, cars: Float32Array, carCount: number, people: Float32Array, peopleCount: number, reducedMotion: boolean): void {
    for (const b of this.bikes) {
      const fx = Math.sin(b.heading);
      const fz = Math.cos(b.heading);
      b.passCooldown = Math.max(0, b.passCooldown - dt);
      b.wheelieCooldown = Math.max(0, b.wheelieCooldown - dt);
      if (b.wheelieRemaining > 0) {
        b.wheelieRemaining = Math.max(0, b.wheelieRemaining - dt);
        if (b.wheelieRemaining <= 0) b.wheelieActive = false;
      } else if (b.speedOverride !== null && b.spec.wheelieBike !== undefined && b.wheelieCooldown <= 0 && b.v > 2.1 && !b.scriptedStop) {
        b.wheelieRemaining = 1.1;
        b.wheelieCooldown = 6;
        b.wheelieActive = true;
        b.flameCooldown = Math.min(b.flameCooldown, 0.18);
      }
      const [bx, bz] = this.positionOf(b);
      // nearest obstacle ahead in the lane corridor (cars, other bikes, people on the road)
      let ahead = Infinity;
      let person = Infinity;
      let carAhead = Infinity;
      const scan = (xs: Float32Array, count: number, isPerson: boolean): void => {
        for (let i = 0; i < count; i++) {
          const dx = xs[i * 2]! - bx;
          const dz = xs[i * 2 + 1]! - bz;
          const along = dx * fx + dz * fz;
          const lateral = Math.abs(-dx * fz + dz * fx);
          // people only when on the carriageway in front of the wheel (someone waiting at the kerb is 0.6 m out)
          if (along > 0.3 && along < 4 && lateral < (isPerson ? 0.5 : 0.75)) {
            ahead = Math.min(ahead, along);
            if (isPerson) person = Math.min(person, along);
            else carAhead = Math.min(carAhead, along);
          }
        }
      };
      if (b.ghost > 0) b.ghost -= dt;
      else scan(cars, carCount, false);
      // after ringing for a moment the rider edges round someone standing in the way (people never step aside)
      if (b.edge > 0) b.edge -= dt;
      else scan(people, peopleCount, true);
      // a zebra in use: stop before the stripes and let them cross, never edge through people there and no bell
      // (owner 2026-11-29: a cyclist pushed through someone crossing, who could not cross, and both were stuck)
      const zebra = this.zebraStop(b, fx, fz, people, peopleCount);
      if (zebra < ahead) ahead = zebra;
      if (b.v < 0.05 && person < 1.3) {
        b.peopleWait += dt;
        if (b.peopleWait > 2.5) {
          b.edge = 2.5;
          b.peopleWait = 0;
        }
      } else b.peopleWait = 0;
      if (b.v < 0.05 && carAhead < 3) {
        b.wait += dt;
        if (b.wait > 3) {
          b.ghost = 3;
          b.wait = 0;
        }
      } else b.wait = 0;
      const overtaking = this.updateOvertake(b, cars, carCount, people, peopleCount, fx, fz, dt);
      if (overtaking && carAhead < 4) {
        ahead = Math.min(person, zebra);
        carAhead = Infinity;
      }
      // Once the PKL has its fast-speed override it is the scripted overtaking beat; it may pass the bicycle at a
      // roundabout corner instead of treating the adjacent lane's turning arc as a deadlock.
      if (b.speedOverride === null) {
        for (const o of this.bikes) {
          if (o === b) continue;
          const [ox, oz] = this.positionOf(o);
          const dx = ox - bx;
          const dz = oz - bz;
          const along = dx * fx + dz * fz;
          if (along > 0.3 && along < 3 && Math.abs(-dx * fz + dz * fx) < 0.6) ahead = Math.min(ahead, along);
        }
      }
      b.held = ahead >= 3.2 ? 0 : ahead === carAhead ? 1 : ahead === person ? 2 : 3;
      const cruise = b.scriptedStop ? 0 : (b.speedOverride ?? b.spec.speed) * (reducedMotion ? 0.7 : 1);
      const target = ahead < 1.1 ? 0 : ahead < 3.2 ? cruise * ((ahead - 1.1) / 2.1) : cruise;
      b.v += Math.max(-2.2 * dt, Math.min(0.9 * dt, target - b.v));
      b.bellCooldown -= dt;
      if (person < 3.2 && b.bellCooldown <= 0) {
        this.onBell(bx, bz);
        b.bellCooldown = 5;
      }
      b.s = (b.s + b.v * dt) % b.total;
      this.locate(b);
      // smooth heading (bounded turn rate) towards the lane tangent
      let d = this.tangent(b) - b.heading;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      b.heading += Math.max(-3 * dt, Math.min(3 * dt, d));
      b.crank = (b.crank + (b.v * dt) / 0.21 * 0.55) % (Math.PI * 2);
      this.write(b, dt);
      this.updateExhaustSmoke(b, dt, reducedMotion);
      this.updateExhaustFlame(b, dt);
      this.updateSparkles(b, dt, reducedMotion);
    }
  }

  /** Current world-space position including the short lateral weaving offset used by fast named rides. */
  private positionOf(b: Bike): [number, number] {
    const fx = Math.sin(b.heading);
    const fz = Math.cos(b.heading);
    return [b.x - fz * b.laneShift, b.z + fx * b.laneShift];
  }

  private sideClear(
    b: Bike,
    side: number,
    cars: Float32Array,
    carCount: number,
    people: Float32Array,
    peopleCount: number,
    fx: number,
    fz: number,
  ): boolean {
    const cx = b.x - fz * side * 0.95;
    const cz = b.z + fx * side * 0.95;
    const blocked = (xs: Float32Array, count: number, width: number): boolean => {
      for (let i = 0; i < count; i += 1) {
        const dx = xs[i * 2]! - cx;
        const dz = xs[i * 2 + 1]! - cz;
        const along = dx * fx + dz * fz;
        const lateral = Math.abs(-dx * fz + dz * fx);
        if (along > -1.15 && along < 3.4 && lateral < width) return false;
      }
      return true;
    };
    return blocked(cars, carCount, 0.78) && blocked(people, peopleCount, 0.52);
  }

  /** Pick a free side and ease into it; return true only after the bike has cleared the original car lane. */
  private updateOvertake(
    b: Bike,
    cars: Float32Array,
    carCount: number,
    people: Float32Array,
    peopleCount: number,
    fx: number,
    fz: number,
    dt: number,
  ): boolean {
    const enabled = b.spec.overtake === true && b.speedOverride !== null && !b.scriptedStop;
    if (!enabled) {
      b.laneTarget = 0;
      b.laneShift = approach(b.laneShift, 0, dt * 3.8);
      return false;
    }
    const [bx, bz] = this.positionOf(b);
    let carAhead = Infinity;
    for (let i = 0; i < carCount; i += 1) {
      const dx = cars[i * 2]! - bx;
      const dz = cars[i * 2 + 1]! - bz;
      const along = dx * fx + dz * fz;
      const lateral = Math.abs(-dx * fz + dz * fx);
      // Cars can be on the other side of a junction connector before their centre reaches the PKL's lane. Keep a
      // wider forward window than the normal brake scan, then let sideClear choose a safe side instead of stopping.
      if (along > 0.35 && along < 7.5 && lateral < 1.65) carAhead = Math.min(carAhead, along);
    }
    if (b.laneTarget === 0 && b.passCooldown <= 0 && carAhead < 4.2) {
      const preferred = b.passSide === 0 ? 1 : b.passSide;
      const side = this.sideClear(b, preferred, cars, carCount, people, peopleCount, fx, fz)
        ? preferred
        : this.sideClear(b, -preferred, cars, carCount, people, peopleCount, fx, fz) ? -preferred : 0;
      if (side !== 0) {
        b.passSide = side;
        b.laneTarget = side * 0.95;
        b.passTimer = 0;
        b.overtakes += 1;
      }
    }
    if (b.laneTarget === 0) {
      b.laneShift = approach(b.laneShift, 0, dt * 3.8);
      return false;
    }
    if (!this.sideClear(b, Math.sign(b.laneTarget), cars, carCount, people, peopleCount, fx, fz)) {
      const alternate = -Math.sign(b.laneTarget);
      if (this.sideClear(b, alternate, cars, carCount, people, peopleCount, fx, fz)) {
        b.passSide = alternate;
        b.laneTarget = alternate * 0.95;
        b.passTimer = 0;
      } else {
        b.laneTarget = 0;
        b.passCooldown = 0.9;
        b.laneShift = approach(b.laneShift, 0, dt * 4.8);
        return false;
      }
    }
    b.laneShift = approach(b.laneShift, b.laneTarget, dt * 3.8);
    b.passTimer += dt;
    if (b.passTimer > 0.8 && carAhead > 3.5) {
      b.laneTarget = 0;
      b.passCooldown = 0.85;
    }
    return Math.abs(b.laneShift) > 0.28;
  }

  private updateExhaustSmoke(b: Bike, dt: number, reducedMotion: boolean): void {
    if (!b.smokePuffs.length) return;
    const T = this.c.Transform;
    b.smokeTimer -= dt;
    if (b.smokeBursts > 0 && b.smokeTimer <= 0 && b.v > 0.05) {
      this.spawnExhaustPuff(b);
      b.smokeBursts -= 1;
      b.smokeTimer = reducedMotion ? 0.24 : 0.14;
    }
    for (const puff of b.smokePuffs) {
      const i = entityIndex(puff.e);
      if (!puff.on) continue;
      puff.age += dt;
      if (puff.age >= puff.life) {
        puff.on = false;
        this.c.Renderable.flags[i] = 0;
        continue;
      }
      const k = puff.age / puff.life;
      T.x[i] = puff.x + puff.vx * puff.age;
      T.y[i] = puff.y + puff.vy * puff.age;
      T.z[i] = puff.z + puff.vz * puff.age;
      T.rotY[i] = puff.age * 2.4;
      T.scale[i] = 0.75 + k * 0.38;
      this.c.Renderable.flags[i] = 0b11;
    }
  }

  private spawnExhaustPuff(b: Bike): void {
    const target = b.spec.exhaustTargetId ? this.bikes.find((candidate) => candidate.spec.id === b.spec.exhaustTargetId) : null;
    if (!target) return;
    let puff: BikeSmokePuff | undefined;
    for (const candidate of b.smokePuffs) {
      if (!candidate.on) {
        puff = candidate;
        break;
      }
    }
    if (!puff) return;
    const spread = (this.smokeRandom(b) - 0.5) * 0.12;
    const [ex, ey, ez] = this.exhaustPosition(b, spread);
    const y = ey + 0.22;
    const ri = entityIndex(target.rider);
    const tx = this.c.Transform.x[ri] ?? target.x;
    const ty = (this.c.Transform.y[ri] ?? this.ground(target.x, target.z)) + 1.08;
    const tz = this.c.Transform.z[ri] ?? target.z;
    const dx = tx - ex;
    const dy = ty - y;
    const dz = tz - ez;
    const distance = Math.hypot(dx, dy, dz);
    if (!(distance > 0.1) || Math.hypot(dx, dz) > 4.5) return;
    const life = Math.max(0.62, Math.min(1.1, distance / 2.7));
    puff.on = true;
    puff.age = 0;
    puff.life = life;
    puff.x = ex;
    puff.y = y;
    puff.z = ez;
    puff.vx = dx / life;
    puff.vy = dy / life + 0.12;
    puff.vz = dz / life;
    this.c.Renderable.flags[entityIndex(puff.e)] = 0b11;
  }

  private updateExhaustFlame(b: Bike, dt: number): void {
    if (!b.flamePuffs.length) return;
    const T = this.c.Transform;
    b.flameCooldown -= dt;
    if (b.wheelieActive && b.v > 1.7 && b.flameCooldown <= 0) {
      this.spawnExhaustFlame(b);
      b.flameCooldown = 3.2 + this.flameRandom(b) * 3.2;
    }
    for (const puff of b.flamePuffs) {
      const i = entityIndex(puff.e);
      if (!puff.on) continue;
      puff.age += dt;
      if (puff.age >= puff.life) {
        puff.on = false;
        this.c.Renderable.flags[i] = 0;
        continue;
      }
      const k = puff.age / puff.life;
      T.x[i] = puff.x;
      T.y[i] = puff.y + Math.sin(k * Math.PI) * 0.015;
      T.z[i] = puff.z;
      T.rotY[i] = b.heading;
      T.scale[i] = 0.42 + Math.sin(k * Math.PI) * 0.32;
      this.c.Renderable.flags[i] = 0b11;
    }
  }

  private spawnExhaustFlame(b: Bike): void {
    let puff: BikeFlamePuff | undefined;
    for (const candidate of b.flamePuffs) {
      if (!candidate.on) {
        puff = candidate;
        break;
      }
    }
    if (!puff) return;
    const [x, y, z] = this.exhaustPosition(b);
    puff.on = true;
    puff.age = 0;
    puff.life = 0.28 + this.flameRandom(b) * 0.12;
    puff.x = x;
    puff.y = y;
    puff.z = z;
    this.c.Renderable.flags[entityIndex(puff.e)] = 0b11;
  }

  private exhaustPosition(b: Bike, lateralOffset = 0): [number, number, number] {
    const [bx, bz] = this.positionOf(b);
    const h = b.heading;
    let localX = 0.16 + lateralOffset;
    let localY = 0.4;
    let localZ = -0.61;
    if (b.wheelieActive) {
      // Keep smoke and flame attached to the baked wheelie mesh's actual exhaust instead of leaving the effect behind.
      const angle = -0.42;
      const cy = Math.cos(angle);
      const sy = Math.sin(angle);
      const y = localY - 0.22;
      const z = localZ + 0.47;
      localY = cy * y - sy * z + 0.22;
      localZ = sy * y + cy * z - 0.47;
    }
    return [
      bx + Math.cos(h) * localX + Math.sin(h) * localZ,
      this.ground(bx, bz) + localY,
      bz - Math.sin(h) * localX + Math.cos(h) * localZ,
    ];
  }

  private smokeRandom(b: Bike): number {
    b.smokeSeed = (b.smokeSeed * 1664525 + 1013904223) >>> 0;
    return b.smokeSeed / 4294967296;
  }

  private flameRandom(b: Bike): number {
    b.flameSeed = (b.flameSeed * 1664525 + 1013904223) >>> 0;
    return b.flameSeed / 4294967296;
  }

  /** Reuses a tiny pool of sparkle meshes so the two named bikes leave the same star trail as Santa. */
  private updateSparkles(b: Bike, dt: number, reducedMotion: boolean): void {
    if (!b.sparkles.length) return;
    const T = this.c.Transform;
    b.sparkleTimer -= dt;
    if (b.v > 0.8 && b.sparkleTimer <= 0) {
      b.sparkleTimer = reducedMotion ? 0.14 : 0.055;
      let sparkle: BikeSparkle | undefined;
      for (const candidate of b.sparkles) {
        if (!candidate.on) {
          sparkle = candidate;
          break;
        }
      }
      if (sparkle) {
        const h = b.heading;
        const random = this.sparkleRandom(b);
        sparkle.on = true;
        sparkle.age = 0;
        const [bx, bz] = this.positionOf(b);
        sparkle.x = bx - Math.sin(h) * 0.62 + (random - 0.5) * 0.34;
        sparkle.y = this.ground(bx, bz) + 0.26 + this.sparkleRandom(b) * 0.36;
        sparkle.z = bz - Math.cos(h) * 0.62 + (this.sparkleRandom(b) - 0.5) * 0.34;
      }
    }
    for (const sparkle of b.sparkles) {
      const i = entityIndex(sparkle.e);
      if (!sparkle.on) continue;
      sparkle.age += dt;
      sparkle.y += 0.2 * dt;
      const life = 1.05;
      if (sparkle.age >= life) {
        sparkle.on = false;
        this.c.Renderable.flags[i] = 0;
        continue;
      }
      T.x[i] = sparkle.x;
      T.y[i] = sparkle.y;
      T.z[i] = sparkle.z;
      T.scale[i] = 0.7 * (1 - sparkle.age / life);
      T.rotY[i] = sparkle.age * 4.5;
      this.c.Renderable.flags[i] = 0b11;
    }
  }

  private sparkleRandom(b: Bike): number {
    b.sparkleSeed = (b.sparkleSeed * 1664525 + 1013904223) >>> 0;
    return b.sparkleSeed / 4294967296;
  }

  private locate(b: Bike): void {
    const lane = b.spec.lane;
    const n = lane.length;
    let lo = 0;
    let hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (b.cum[mid]! <= b.s) lo = mid;
      else hi = mid;
    }
    const a = lane[lo]!;
    const c = lane[(lo + 1) % n]!;
    const seg = b.cum[lo + 1]! - b.cum[lo]! || 1;
    const t = (b.s - b.cum[lo]!) / seg;
    b.x = a[0] + (c[0] - a[0]) * t;
    b.z = a[1] + (c[1] - a[1]) * t;
  }

  /** Lane direction averaged over ±0.8 for a smooth line through the curves. */
  private tangent(b: Bike): number {
    const save = b.s;
    const x0 = b.x;
    const z0 = b.z;
    b.s = (save + 0.8) % b.total;
    this.locate(b);
    const x1 = b.x;
    const z1 = b.z;
    b.s = (save - 0.8 + b.total) % b.total;
    this.locate(b);
    const h = Math.atan2(x1 - b.x, z1 - b.z);
    b.s = save;
    b.x = x0;
    b.z = z0;
    return h;
  }

  private write(b: Bike, _dt: number): void {
    const T = this.c.Transform;
    const S = this.c.Sway;
    const [x, z] = this.positionOf(b);
    const y = this.ground(x, z);
    const h = b.heading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const bi = entityIndex(b.bike);
    T.x[bi] = x;
    T.y[bi] = y;
    T.z[bi] = z;
    T.rotY[bi] = h;
    T.scale[bi] = 1;
    if (b.spec.wheelieBike !== undefined) this.c.Renderable.mesh[bi] = b.wheelieActive ? b.spec.wheelieBike : b.spec.bike;
    if (b.lights) {
      const li = entityIndex(b.lights);
      T.x[li] = x;
      T.y[li] = y;
      T.z[li] = z;
      T.rotY[li] = h;
      T.scale[li] = 1;
    }
    const ri = entityIndex(b.rider);
    const rs = b.spec.rider.scale;
    T.x[ri] = x - fx * 0.08;
    T.z[ri] = z - fz * 0.08;
    T.y[ri] = y + (b.spec.saddleY ?? SADDLE_Y) - 0.42 * rs + (b.wheelieActive ? 0.08 : 0);
    T.rotY[ri] = h;
    // stand on one foot at a stop, pedal while rolling
    S.amplitude[ri] = rigAmplitude(RIG.RIDE, b.v < 0.05 ? 0.7 : 1);
    S.phase[ri] = b.crank;
    if (b.passenger && b.passengerScale > 0) {
      const pi = entityIndex(b.passenger);
      const ps = b.passengerScale;
      const passengerOffset = b.spec.passengerOffset ?? 0.3;
      T.x[pi] = x - fx * passengerOffset;
      T.z[pi] = z - fz * passengerOffset;
      T.y[pi] = y + (b.spec.saddleY ?? RACK_Y) - 0.42 * ps + 0.02 + (b.wheelieActive ? 0.08 : 0);
      T.rotY[pi] = h - Math.PI / 2;
      S.amplitude[pi] = rigAmplitude(RIG.PASSENGER, 1);
      S.phase[pi] = b.crank * 0.3;
    }
  }

  private passengerPoseFor(b: Bike, scale: number): PassengerPose {
    const [x, z] = this.positionOf(b);
    const y = this.ground(x, z);
    const fx = Math.sin(b.heading);
    const fz = Math.cos(b.heading);
    const offset = b.spec.passengerOffset ?? 0.3;
    return {
      x: x - fx * offset,
      y: y + (b.spec.saddleY ?? RACK_Y) - 0.42 * scale + 0.02 + (b.wheelieActive ? 0.08 : 0),
      z: z - fz * offset,
      rotY: b.heading - Math.PI / 2,
    };
  }
}
