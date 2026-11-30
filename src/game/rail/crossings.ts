import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../../engine/ecs';
import { FERRIS } from '../landmarks';
import type { TrainSpan } from './rail';

/**
 * Level crossings on the town railway (owner: "barriers where the roads cross the tracks, and a wait for the train").
 * Each crossing runs a small state machine from the train positions:
 *   CLEAR → WARNING (a train is near and coming: lamps flash, then the booms come down) → CLOSED (booms down)
 *   → OPENING (the last car has cleared the road: booms rise, lamps still flash) → CLEAR.
 * Road traffic stops at a painted stop line before the boom while the crossing is not CLEAR; villagers wait on the
 * sidewalk before the boom, and do not start across when a train is due soon (they walk slowly).
 */

/** A level crossing: centre of the double track on the road, road tangent, half width (road + sidewalk), road half. */
export interface LevelCrossing {
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** half the carriageway plus one sidewalk (the posts stand just beyond it) */
  half: number;
  /** half the carriageway */
  road: number;
}

export const CrossingState = { CLEAR: 0, WARNING: 1, CLOSED: 2, OPENING: 3 } as const;
export type CrossingStateValue = (typeof CrossingState)[keyof typeof CrossingState];

/**
 * Layout along the road from the crossing centre (m): the meshes, traffic and villagers all use these. The tracks lie
 * at ±1.1 with ballast to ±2.05; the sign post stands at 3.0, the barrier drive just before it, the boom on the
 * drive's approach face, then the stop line.
 */
export const CROSSING_LAYOUT = {
  postU: 3.0,
  cabinetU: 3.45,
  armU: 3.63,
  stopU: 4.0,
  /** where a vehicle's front waits (a hand's width before the painted line) */
  waitU: 4.08,
  /** villagers wait here on the sidewalk, a step before the lowered boom */
  walkU: 4.2,
  /** a vehicle whose rear is beyond this is clear of the tracks and the trains */
  clearU: 2.4,
  /** posts and drives stand this far beyond the sidewalk's outer edge */
  postOut: 0.55,
  /** boom pivot height above the ground and boom length (from the pivot to the tip over the centre line) */
  pivotY: 0.78,
  armLength: 3.05,
} as const;

/** Timing and look-ahead (s, m). */
export const CROSSING_TIMING = {
  /** a train this many seconds (at its speed) or `warnMin` metres away closes the crossing */
  warnSeconds: 8,
  warnMin: 16,
  /** vehicles do not enter a junction box that ends at the crossing (they would wait for the train in it) */
  dueSeconds: 12,
  dueMin: 30,
  /** villagers do not start across this early (they walk slowly) */
  soonSeconds: 16,
  soonMin: 36,
  /** lamps flash this long before the booms move */
  lead: 1,
  /** time for a boom to come down and to go up */
  lower: 2.5,
  raise: 2.2,
  /** the booms stay down this long after the last car has cleared */
  holdAfter: 0.8,
  /** a train that closed a crossing keeps it closed while it is this close (it may stop at a signal) */
  latchWindow: 60,
} as const;

/** Extra length of the road corridor along the track beyond road + sidewalk (posts, and the loco's nose overhang). */
const CORRIDOR_MARGIN = 0.9;

/** Read-only view of the trains the crossings watch (RailSystem implements it). */
export interface RailView {
  readonly trainCount: number;
  readonly trackCount: number;
  trackLength(track: number): number;
  trackClosed(track: number): boolean;
  nearestOnTrack(track: number, x: number, z: number, out: Float64Array): void;
  trainSpan(train: number, out: TrainSpan): boolean;
}

/**
 * Bits of `CrossingStates.flags`: vehicles stop at the line (not CLEAR); a train is due for vehicles about to enter a
 * junction box tied to the crossing; a train is coming soon for villagers. DUE and SOON are also set when not CLEAR.
 */
export const CROSSING_STOP = 1;
export const CROSSING_SOON = 2;
export const CROSSING_DUE = 4;

function smoothstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

/** The level-crossing state machines for one railway. Pure logic: no ECS, so tests drive it directly. */
export class CrossingStates {
  readonly crossings: readonly LevelCrossing[];
  private readonly rail: RailView;
  private readonly tracks: number;
  private readonly trains: number;
  private readonly states: Uint8Array;
  private readonly down: Float32Array;
  private readonly timer: Float32Array;
  private readonly soonFlags: Uint8Array;
  private readonly dueFlags: Uint8Array;
  private readonly etas: Float32Array;
  /** where each crossing lies on each track (NaN where the track does not pass it) */
  private readonly at: Float64Array;
  /** half the road corridor's length along each track (the road crosses at an angle) */
  private readonly along: Float64Array;
  /** per crossing and train: this train closed the crossing and has not yet cleared it */
  private readonly latch: Uint8Array;
  private readonly spans: TrainSpan[];

  constructor(crossings: readonly LevelCrossing[], rail: RailView) {
    this.crossings = crossings;
    this.rail = rail;
    this.tracks = rail.trackCount;
    this.trains = rail.trainCount;
    const n = crossings.length;
    this.states = new Uint8Array(n);
    this.down = new Float32Array(n);
    this.timer = new Float32Array(n);
    this.soonFlags = new Uint8Array(n);
    this.dueFlags = new Uint8Array(n);
    this.etas = new Float32Array(n).fill(Infinity);
    this.at = new Float64Array(n * this.tracks).fill(NaN);
    this.along = new Float64Array(n * this.tracks);
    this.latch = new Uint8Array(n * this.trains);
    this.spans = Array.from({ length: this.trains }, () => ({ track: -1, nose: 0, length: 0, speed: 0 }));
    const hit = new Float64Array(4);
    crossings.forEach((c, i) => {
      for (let t = 0; t < this.tracks; t += 1) {
        rail.nearestOnTrack(t, c.x, c.z, hit);
        // only tracks that pass through the crossing (the double track lies 1.1 m either side of its centre)
        if (!(hit[1]! < 2.5)) continue;
        // the road's normal is (-rz, rx): how fast the track runs across the road
        const across = Math.abs(hit[2]! * -c.rz + hit[3]! * c.rx);
        this.at[i * this.tracks + t] = hit[0]!;
        this.along[i * this.tracks + t] = (c.half + CORRIDOR_MARGIN) / Math.max(0.4, across);
      }
    });
  }

  get count(): number {
    return this.crossings.length;
  }

  /** Advance every crossing by dt seconds from the trains' current places. */
  update(dt: number): void {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    const T = CROSSING_TIMING;
    for (let t = 0; t < this.trains; t += 1) if (!this.rail.trainSpan(t, this.spans[t]!)) this.spans[t]!.track = -1;
    for (let i = 0; i < this.crossings.length; i += 1) {
      let needed = false;
      let soon = false;
      let due = false;
      let eta = Infinity;
      for (let t = 0; t < this.trains; t += 1) {
        const span = this.spans[t]!;
        if (span.track < 0) continue;
        const s = this.at[i * this.tracks + span.track]!;
        if (Number.isNaN(s)) continue;
        const W = this.along[i * this.tracks + span.track]!;
        const L = this.rail.trackLength(span.track);
        // signed distance from the train's nose forward to the crossing centre (half a loop either way)
        let a = s - span.nose;
        if (this.rail.trackClosed(span.track)) a = ((((a + L / 2) % L) + L) % L) - L / 2;
        const occupying = a <= W && a >= -(span.length + W);
        const gap = a - W;
        const approaching = gap > 0 && gap <= Math.max(T.warnMin, span.speed * T.warnSeconds);
        const k = i * this.trains + t;
        if (approaching || occupying) this.latch[k] = 1;
        else if (a < -(span.length + W) || gap > T.latchWindow) this.latch[k] = 0;
        if (this.latch[k]) needed = true;
        if (this.latch[k] || (gap > 0 && gap <= Math.max(T.soonMin, span.speed * T.soonSeconds))) soon = true;
        if (this.latch[k] || (gap > 0 && gap <= Math.max(T.dueMin, span.speed * T.dueSeconds))) due = true;
        if (gap > 0) eta = Math.min(eta, gap / Math.max(0.5, span.speed));
        else if (occupying) eta = 0;
      }
      this.step(i, needed, dt);
      const open = this.states[i] === CrossingState.CLEAR;
      this.soonFlags[i] = soon || !open ? 1 : 0;
      this.dueFlags[i] = due || !open ? 1 : 0;
      this.etas[i] = eta;
    }
  }

  private step(i: number, needed: boolean, dt: number): void {
    const T = CROSSING_TIMING;
    this.timer[i] = this.timer[i]! + dt;
    switch (this.states[i]) {
      case CrossingState.CLEAR:
        if (needed) this.enter(i, CrossingState.WARNING);
        break;
      case CrossingState.WARNING:
        if (!needed) {
          this.enter(i, CrossingState.OPENING);
          break;
        }
        // the lamps flash first; a boom already part way down (a second train while opening) goes straight on
        if (this.timer[i]! >= T.lead || this.down[i]! > 0) this.down[i] = Math.min(1, this.down[i]! + dt / T.lower);
        if (this.down[i]! >= 1) this.enter(i, CrossingState.CLOSED);
        break;
      case CrossingState.CLOSED:
        if (needed) this.timer[i] = 0;
        else if (this.timer[i]! >= T.holdAfter) this.enter(i, CrossingState.OPENING);
        break;
      case CrossingState.OPENING:
        if (needed) {
          this.enter(i, CrossingState.WARNING);
          break;
        }
        this.down[i] = Math.max(0, this.down[i]! - dt / T.raise);
        if (this.down[i]! <= 0) this.enter(i, CrossingState.CLEAR);
        break;
      default:
        this.enter(i, CrossingState.CLEAR);
    }
  }

  private enter(i: number, state: CrossingStateValue): void {
    this.states[i] = state;
    this.timer[i] = 0;
  }

  state(i: number): CrossingStateValue {
    return (this.states[i] ?? CrossingState.CLEAR) as CrossingStateValue;
  }

  /** How far the booms are down: 0 up, 1 down (linear in time; `armAngle` eases it). */
  lowered(i: number): number {
    return this.down[i] ?? 0;
  }

  /** Boom angle above the horizontal (rad): π/2 straight up, 0 down across the lane; eased like a motor drive. */
  armAngle(i: number): number {
    return (Math.PI / 2) * (1 - smoothstep(this.lowered(i)));
  }

  /** Vehicles must stop at the line (the crossing is not CLEAR). */
  closed(i: number): boolean {
    return this.state(i) !== CrossingState.CLEAR;
  }

  /** A train is due within the long look-ahead, or the crossing is not CLEAR (villagers do not start across). */
  soon(i: number): boolean {
    return this.soonFlags[i] === 1;
  }

  /** A train is due within the vehicles' look-ahead, or the crossing is not CLEAR. */
  due(i: number): boolean {
    return this.dueFlags[i] === 1;
  }

  /** Seconds until the next train reaches crossing i's road (0 while one is on it, Infinity when none is coming). */
  eta(i: number): number {
    return this.etas[i] ?? Infinity;
  }

  /** Write the CROSSING_STOP / SOON / DUE bits of every crossing into `out` (for traffic and villagers). */
  flags(out: Uint8Array): void {
    for (let i = 0; i < this.crossings.length && i < out.length; i += 1) {
      out[i] = (this.closed(i) ? CROSSING_STOP : 0) | (this.soon(i) ? CROSSING_SOON : 0) | (this.due(i) ? CROSSING_DUE : 0);
    }
  }
}

/** Meshes the gates use: the boom (material class 13, pivot at the origin, along +x when down) and a lit lamp. */
export interface GateMeshes {
  arm: number;
  lamp: number;
}

/** Height of the lamps' centres and their spacing either side of the post (railMesh.ts builds the housings there). */
export const LAMP_Y = 1.29;
export const LAMP_SPREAD = 0.16;

/**
 * The visible part: per approach one boom, two flashing lamps and a red glow light. The boom is drawn with material
 * class 13, which the vertex shader turns about the mesh's local z axis by `time · SPIN_RATE + phase` (the Ferris
 * wheel uses it with phase 0). Setting the phase to `angle − time · SPIN_RATE` every tick holds the boom at any angle
 * we like, with no shader change and no per-frame mesh upload; the frame interpolation lerps the phase smoothly.
 */
export class CrossingGates {
  private readonly c: CoreComponents;
  private readonly arms: Entity[] = [];
  private readonly lamps: Entity[] = [];
  private readonly lights: Entity[] = [];
  /** crossing index of each approach (two per crossing) */
  private readonly owner: number[] = [];

  /**
   * Heights are absolute, like the static crossing mesh the booms hang on (railMesh.ts `buildCrossingSigns` is drawn at
   * y = 0), so each boom's hub always meets its drive cabinet.
   */
  constructor(world: World, c: CoreComponents, crossings: readonly LevelCrossing[], meshes: GateMeshes) {
    this.c = c;
    const L = CROSSING_LAYOUT;
    crossings.forEach((cr, i) => {
      const nx = -cr.rz;
      const nz = cr.rx;
      for (const s of [1, -1]) {
        // the drive stands on the right of the traffic arriving on side s; the boom swings over the approach lane
        const out = cr.half + L.postOut;
        const px = cr.x + cr.rx * s * L.armU - nx * s * out;
        const pz = cr.z + cr.rz * s * L.armU - nz * s * out;
        // local +x (the boom when down) must point across the road towards its centre line (+n·s); local +z then
        // points to the tracks: rotY θ maps local x to (cos θ, −sin θ)
        const rot = Math.atan2(-nz * s, nx * s);
        const arm = world.create();
        addComponent(c.Transform, arm, { x: px, y: L.pivotY, z: pz, rotY: rot, scale: 1 });
        addComponent(c.Renderable, arm, { mesh: meshes.arm, flags: 0b11, tint: 0xffffffff });
        addComponent(c.Sway, arm, { amplitude: 0, frequency: 0, phase: 0 });
        this.arms.push(arm);
        this.owner.push(i);
        // lamps on the sign post, facing the arriving traffic
        const postX = cr.x + cr.rx * s * L.postU - nx * s * out;
        const postZ = cr.z + cr.rz * s * L.postU - nz * s * out;
        for (const side of [-1, 1]) {
          const lx = postX + nx * side * LAMP_SPREAD + cr.rx * s * 0.075;
          const lz = postZ + nz * side * LAMP_SPREAD + cr.rz * s * 0.075;
          const lamp = world.create();
          addComponent(c.Transform, lamp, { x: lx, y: LAMP_Y, z: lz, rotY: rot, scale: 1 });
          addComponent(c.Renderable, lamp, { mesh: meshes.lamp, flags: 0, tint: 0xffffffff });
          this.lamps.push(lamp);
        }
        const light = world.create();
        addComponent(c.Transform, light, { x: postX + cr.rx * s * 0.4, y: LAMP_Y, z: postZ + cr.rz * s * 0.4, rotY: 0, scale: 1 });
        addComponent(c.Light, light, { r: 1, g: 0.08, b: 0.05, intensity: 0, radius: 2.6, offsetY: 0 });
        this.lights.push(light);
      }
    });
  }

  /**
   * Pose the booms and flash the lamps (alternately, about once a second each, only while the crossing is not CLEAR;
   * with reduced motion both lamps glow steadily instead of flashing). `time` must be the time the renderer draws with.
   */
  update(states: CrossingStates, time: number, reducedMotion: boolean): void {
    const R = this.c.Renderable;
    const spin = time * FERRIS.spinRate;
    const beat = Math.floor(time * 2) % 2;
    for (let k = 0; k < this.arms.length; k += 1) {
      const i = this.owner[k]!;
      const a = entityIndex(this.arms[k]!);
      // keep the phase small (f32) by wrapping it; a 2π jump is skipped by the frame interpolation
      const phase = states.armAngle(i) - spin;
      this.c.Sway.phase[a] = phase - Math.floor(phase / (Math.PI * 2)) * Math.PI * 2;
      const flashing = states.state(i) !== CrossingState.CLEAR;
      for (let side = 0; side < 2; side += 1) {
        const lamp = entityIndex(this.lamps[k * 2 + side]!);
        R.flags[lamp] = flashing && (reducedMotion || beat === side) ? 0b01 : 0;
      }
      const light = entityIndex(this.lights[k]!);
      this.c.Light.intensity[light] = flashing ? (reducedMotion ? 0.9 : 1.5) : 0;
    }
  }
}
