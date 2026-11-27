/**
 * Santa's flight v2 (owner feedback 2026-11-27: "fly low and visit every house", "smoother movement", "reins on
 * the reindeer"). A lead point flies smooth Bézier legs from chimney to chimney with eased speed; the team follows
 * its trail like a train (each reindeer pair and the sleigh sample the trail at a fixed distance behind the lead),
 * so turns and climbs are continuous for every member. Harness: a gangline from the sleigh to the lead pair, a short
 * trace from every reindeer and two reins in Santa's hands, drawn as small bead instances. At each house the sleigh
 * hovers beside the chimney over the street side, Santa climbs onto the chimney, slips down, leaves a present at the
 * door and climbs back. Fixed step, no allocation per step.
 */
import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData } from '../engine/renderer/meshBuilder';
import { RIG, rigAmplitude, rigTint } from './rig';

export interface Rooftop {
  x: number;
  z: number;
  /** top of the building (ridge) */
  roofY: number;
  /** top centre of the flue */
  chimney: [number, number, number];
  /** unit direction from the house towards its street (the team hovers over the street) */
  front?: [number, number];
  /** where the present is left */
  door?: [number, number];
  /** ground height at the door */
  doorY?: number;
}
export interface TallObstacle {
  x: number;
  z: number;
  top: number;
  r: number;
}
export interface SantaSpec {
  sleigh: number;
  reindeer: number;
  santa: number;
  sparkle: number;
  rein?: number;
  /** rope-ladder segment mesh (buildLadderSegment) */
  ladder?: number;
  gifts?: number[];
  rooftops: Rooftop[];
  obstacles?: TallObstacle[];
  start: [number, number, number];
  seed: number;
  /** kept for compatibility with the v1 spec; unused */
  route?: [number, number, number][];
}
export type SantaState = 'flying' | 'descending' | 'delivering' | 'ascending';

const STEP = 1 / 60;
const REINDEER = 8;
const PAIR_GAP = 1.15;
const SLEIGH_BACK = (REINDEER / 2 - 1) * PAIR_GAP + 2.05; // lead pair → sleigh centre
const SPEED = 4.2;
const ACCEL = 1.6;
const TRAIL_STEP = 0.08;
const TRAIL_LEN = 256;
const PATH_MAX = 512;
const SPARKLES = 40;
const BEADS = 240;
/** spacing of the rope beads (each 0.11 long, so neighbours overlap into a continuous cord) */
const BEAD_STEP = 0.075;
const GIFT_POOL = 24;
const REINDEER_SCALE = 0.62;
/** height of the sleigh floor (where Santa stands) above the sleigh origin; seated origin is 0.435 */
const SLEIGH_FLOOR = 0.6;
/** sleigh origin above the flue rim while Santa uses the rope ladder; lateral distance from the flue */
const LADDER_DROP = 0.95;
const HOVER_SIDE = 0.72;
const RUNG = 0.28;
const LADDER_SEGMENTS = 10;
const SEAT_Y = 0.435;
const SANTA_SCALE = 0.72;

type Phase = 'leg' | 'hover' | 'ladderDown' | 'standUp' | 'toLadder' | 'climbDown' | 'toRim' | 'sink' | 'inside' | 'rise' | 'climbOut' | 'wave' | 'toFoot' | 'climbUp' | 'stepIn' | 'sitDown' | 'ladderUp';

/** One rope-ladder segment (RUNG tall, centred): two rope pieces and a wooden rung across x. */
export function buildLadderSegment(): MeshData {
  const b = new MeshBuilder();
  const rope = hexToRgb8('#D9C29A');
  const wood = hexToRgb8('#8A5A3C');
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: typeof rope): void => {
    const P = (x: number, y: number, z: number): number[] => [x, y, z];
    const q = (a: number[], bb: number[], cc: number[], d: number[]): void => {
      b.flatTri(a, bb, cc, c, MATERIAL.wood);
      b.flatTri(a, cc, d, c, MATERIAL.wood);
    };
    q(P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0));
    q(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1));
    q(P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0));
    q(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1));
    q(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0));
    q(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1));
  };
  for (const x of [-0.17, 0.17]) box(x - 0.012, -0.14, -0.012, x + 0.012, 0.14, 0.012, rope);
  box(-0.19, -0.02, -0.02, 0.19, 0.02, 0.02, wood);
  return b.build();
}

/** Gold harness-cord bead (0.11 long along +Z, octagonal, tapered ends) — the reference's golden traces. */
export function buildReinBead(): MeshData {
  const b = new MeshBuilder();
  const cord = hexToRgb8('#E0AE48');
  const shade = hexToRgb8('#C08C30');
  const sides = 8;
  const r = 0.019;
  const rings: [number, number][] = [[-0.055, 0.6], [-0.035, 1], [0.035, 1], [0.055, 0.6]];
  const ring = (z: number, k: number): number[][] => Array.from({ length: sides }, (_, j) => {
    const a = (j / sides) * Math.PI * 2;
    return [Math.cos(a) * r * k, Math.sin(a) * r * k, z];
  });
  const pts = rings.map(([z, k]) => ring(z, k));
  for (let ri = 0; ri < pts.length - 1; ri++) {
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      const c = j % 2 === 0 ? cord : shade;
      b.flatTri(pts[ri]![j]!, pts[ri + 1]![j]!, pts[ri + 1]![j1]!, c, MATERIAL.fabric);
      b.flatTri(pts[ri]![j]!, pts[ri + 1]![j1]!, pts[ri]![j1]!, c, MATERIAL.fabric);
    }
  }
  for (const [end, dir] of [[0, -1], [pts.length - 1, 1]] as [number, number][]) {
    const tip = [0, 0, rings[end]![0] + dir * 0.004];
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      if (dir > 0) b.flatTri(pts[end]![j]!, pts[end]![j1]!, tip, cord, MATERIAL.fabric);
      else b.flatTri(pts[end]![j1]!, pts[end]![j]!, tip, cord, MATERIAL.fabric);
    }
  }
  return b.build();
}

/** Former leather bead (kept for reference meshes; unused). */
function buildLeatherBead(): MeshData {
  const b = new MeshBuilder();
  const leather = hexToRgb8('#6B2E28');
  const brass = hexToRgb8('#E2B45A');
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: typeof leather): void => {
    const P = (x: number, y: number, z: number): number[] => [x, y, z];
    const q = (a: number[], bb: number[], cc: number[], d: number[]): void => {
      b.flatTri(a, bb, cc, c, MATERIAL.fabric);
      b.flatTri(a, cc, d, c, MATERIAL.fabric);
    };
    q(P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0));
    q(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1));
    q(P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0));
    q(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1));
    q(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0));
    q(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1));
  };
  box(-0.018, -0.014, -0.125, 0.018, 0.014, 0.125, leather);
  box(-0.024, -0.02, -0.02, 0.024, 0.02, 0.02, brass);
  return b.build();
}

export class SantaFlight {
  readonly entities: Entity[] = [];
  private readonly c: CoreComponents;
  private readonly spec: SantaSpec;
  private readonly rnd: () => number;
  private readonly sleigh: Entity;
  private readonly deer: Entity[] = [];
  private readonly santa: Entity;
  private readonly sparkles: { e: Entity; age: number; x: number; y: number; z: number; on: boolean }[] = [];
  private readonly beads: Entity[] = [];
  private readonly gifts: Entity[] = [];
  private carry: Entity | null = null;
  private readonly ladderSegs: Entity[] = [];
  private ladder = 0;
  private hoverSide: [number, number] = [1, 0];
  private carrying = false;
  private hoverBob = 1;
  private giftNext = 0;
  // lead point and its planned path
  private lx: number;
  private ly: number;
  private lz: number;
  private heading = 0;
  private speed = 0;
  private readonly path = new Float32Array(PATH_MAX * 3);
  private pathCount = 0;
  private pathIndex = 0;
  // trail of the lead (ring buffer of points every TRAIL_STEP of travel)
  private readonly trail = new Float32Array(TRAIL_LEN * 3);
  private trailHead = 0;
  private trailFill = 0;
  private trailCarry = 0;
  // visit planning
  private readonly order: number[] = [];
  private visit = 0;
  private phase: Phase = 'leg';
  private timer = 0;
  private hover: [number, number, number] = [0, 0, 0];
  private hoverDir: [number, number] = [0, 1];
  private gallop = 0;
  private time = 0;
  private sparkleTimer = 0;
  private santaX = 0;
  private santaY = 0;
  private santaZ = 0;
  private santaRot = 0;
  private santaMode: number = RIG.SIT;
  private santaValue = 1;
  private santaPhase = 0;
  private hidden = false;
  private currentState: SantaState = 'flying';
  private readonly scratch = new Float32Array(4);

  constructor(world: World, c: CoreComponents, spec: SantaSpec) {
    this.c = c;
    this.spec = spec;
    let s = spec.seed >>> 0 || 1;
    this.rnd = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const make = (mesh: number, scale: number, rigged: boolean, flags = 0b11): Entity => {
      const e = world.create();
      addComponent(c.Transform, e, { x: spec.start[0], y: spec.start[1], z: spec.start[2], rotY: 0, scale });
      addComponent(c.Renderable, e, { mesh, flags, tint: rigged ? rigTint(1) : 0xffffffff });
      if (rigged) addComponent(c.Sway, e, { amplitude: rigAmplitude(RIG.WALK, 0), frequency: 1, phase: 0 });
      this.entities.push(e);
      return e;
    };
    this.sleigh = make(spec.sleigh, 1, false);
    for (let i = 0; i < REINDEER; i++) this.deer.push(make(spec.reindeer, REINDEER_SCALE, true));
    this.santa = make(spec.santa, SANTA_SCALE, true);
    for (let i = 0; i < SPARKLES; i++) this.sparkles.push({ e: make(spec.sparkle, 0, false, 0), age: 0, x: 0, y: -50, z: 0, on: false });
    if (spec.rein !== undefined) for (let i = 0; i < BEADS; i++) this.beads.push(make(spec.rein, 1, false, 0));
    if (spec.ladder !== undefined) for (let i = 0; i < LADDER_SEGMENTS; i++) this.ladderSegs.push(make(spec.ladder, 1, false, 0));
    if (spec.gifts?.length) {
      for (let i = 0; i < GIFT_POOL; i++) this.gifts.push(make(spec.gifts[i % spec.gifts.length]!, 0, false, 0));
      this.carry = make(spec.gifts[0]!, 0.5, false, 0);
    }
    [this.lx, this.ly, this.lz] = spec.start;
    // prime the trail behind the start so the team is laid out from the first frame
    for (let k = 0; k < TRAIL_LEN; k++) this.pushTrail(this.lx, this.ly, this.lz - (TRAIL_LEN - 1 - k) * TRAIL_STEP);
    this.planOrder();
    this.planLeg();
    this.layout(0);
  }

  get state(): SantaState {
    return this.currentState;
  }

  /** [reindeer nose x,y,z, sleigh lantern x,y,z] for the two moving lights. */
  lights(out: Float32Array): void {
    const d = entityIndex(this.deer[0]!);
    const T = this.c.Transform;
    const h = T.rotY[d]!;
    out[0] = T.x[d]! + Math.sin(h) * 0.42;
    out[1] = T.y[d]! + 0.6;
    out[2] = T.z[d]! + Math.cos(h) * 0.42;
    const s = entityIndex(this.sleigh);
    const hs = T.rotY[s]!;
    out[3] = T.x[s]! + Math.sin(hs) * 1.08;
    out[4] = T.y[s]! + 1.0;
    out[5] = T.z[s]! + Math.cos(hs) * 1.08;
  }

  update(dt: number, _time: number, reducedMotion: boolean): void {
    if (!(dt > 0)) return;
    this.time += dt;
    const k = reducedMotion ? 0.6 : 1;
    this.gallop += dt * 9 * k * (0.45 + 0.55 * Math.min(1, this.speed / SPEED));
    if (this.phase === 'leg') this.fly(dt, k);
    else this.atHouse(dt, k);
    this.layout(dt);
    this.updateSparkles(dt, reducedMotion);
    this.updateGifts(dt);
  }

  // ------------------------------------------------------------------------------------------ planning
  /** Greedy nearest-neighbour tour over every chimney, starting near the start point. */
  private planOrder(): void {
    const roofs = this.spec.rooftops;
    const left = roofs.map((_, i) => i);
    let x = this.lx;
    let z = this.lz;
    while (left.length) {
      let bi = 0;
      let bd = Infinity;
      for (let i = 0; i < left.length; i++) {
        const r = roofs[left[i]!]!;
        const d = Math.hypot(r.chimney[0] - x, r.chimney[2] - z);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      const idx = left.splice(bi, 1)[0]!;
      this.order.push(idx);
      x = roofs[idx]!.chimney[0];
      z = roofs[idx]!.chimney[2];
    }
  }

  /** Bézier from the current lead state to the approach point, then a straight descent onto the hover point. */
  private planLeg(): void {
    const roofs = this.spec.rooftops;
    if (!roofs.length) {
      this.pathCount = 0;
      return;
    }
    const roof = roofs[this.order[this.visit % this.order.length]!]!;
    const [cx, cy, cz] = roof.chimney;
    let fx = roof.front?.[0] ?? cx - roof.x;
    let fz = roof.front?.[1] ?? cz - roof.z;
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    // hover just above the flue, side-on and facing the street, so the rope ladder from the side rail lands on
    // the rim edge
    const hy = cy + LADDER_DROP;
    this.hoverSide = [-fz, fx];
    const sx = cx - fz * HOVER_SIDE;
    const sz = cz + fx * HOVER_SIDE;
    this.hover = [sx, hy, sz];
    this.hoverDir = [fx, fz];
    // the lead stops SLEIGH_BACK ahead of the sleigh along the street direction
    const ex = sx + fx * SLEIGH_BACK;
    const ez = sz + fz * SLEIGH_BACK;
    // straight final approach longer than the team so the sleigh's stop lies on it
    const approach = SLEIGH_BACK + 7;
    const ax = ex - fx * approach;
    const az = ez - fz * approach;
    let cruise = Math.max(hy + 2.6, 6.2);
    for (const o of this.spec.obstacles ?? []) {
      if (segDist(o.x, o.z, this.lx, this.lz, ax, az) < o.r + 2.5) cruise = Math.max(cruise, o.top + 2.2);
    }
    const hx = Math.sin(this.heading);
    const hz = Math.cos(this.heading);
    // 1) Dubins path (radius 3.2) from the lead's pose to the runway start A, arriving lined up with the street
    const ds = 0.25;
    let k = 0;
    const toMath = (compass: number): number => Math.PI / 2 - compass;
    const curve = dubinsPath(this.lx, this.lz, toMath(this.heading), ax, az, Math.atan2(fz, fx), 3.2, ds);
    for (const [px, pz] of curve) {
      if (k >= PATH_MAX - 80) break;
      this.path[k * 3] = px;
      this.path[k * 3 + 2] = pz;
      k++;
    }
    let x = k ? this.path[(k - 1) * 3]! : this.lx;
    let z = k ? this.path[(k - 1) * 3 + 2]! : this.lz;
    // 3) exact straight run to E: the sleigh stops SLEIGH_BACK behind the lead, right beside the chimney
    {
      const d = Math.hypot(ex - x, ez - z);
      const n = Math.max(1, Math.ceil(d / ds));
      for (let i = 1; i <= n && k < PATH_MAX; i++) {
        const t = i / n;
        this.path[k * 3] = x + (ex - x) * t;
        this.path[k * 3 + 2] = z + (ez - z) * t;
        k++;
      }
    }
    // altitude: climb to cruise over the first stretch, glide down along the approach line onto the hover height
    const y0 = this.ly;
    let travelled = 0;
    for (let i = 0; i < k; i++) {
      travelled += ds;
      const px = this.path[i * 3]!;
      const pz = this.path[i * 3 + 2]!;
      const proj = (px - ax) * fx + (pz - az) * fz;
      const climb = y0 + (cruise - y0) * smooth(travelled / 6);
      const lateral = Math.abs(-(px - ax) * fz + (pz - az) * fx);
      // continuous blend onto the approach line (no switch at a lateral threshold: that made the team jump)
      const tail = smooth((travelled - (k * ds - approach - 2.5)) / 2.5); // only the final stretch of the leg
      // the whole team is level with the rim by the time the sleigh reaches its stop (SLEIGH_BACK before E)
      const glide = smooth(proj / Math.max(1, approach - SLEIGH_BACK - 0.5)) * (1 - smooth((lateral - 1.5) / 2.5)) * tail;
      this.path[i * 3 + 1] = climb + (hy - climb) * glide;
    }
    // limit the climb/descent rate between path points (≤ 0.09 per 0.25 travelled) so heights never step:
    // pin the end to the hover height first, then smooth backwards from it and forwards from the lead
    if (k > 0) this.path[(k - 1) * 3 + 1] = hy;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = k - 2; i >= 0; i--) {
        const next = this.path[(i + 1) * 3 + 1]!;
        const cur = this.path[i * 3 + 1]!;
        if (Math.abs(cur - next) > 0.09) this.path[i * 3 + 1] = next + Math.sign(cur - next) * 0.09;
      }
      for (let i = 0; i < k; i++) {
        const prev = i === 0 ? this.ly : this.path[(i - 1) * 3 + 1]!;
        const cur = this.path[i * 3 + 1]!;
        if (Math.abs(cur - prev) > 0.09) this.path[i * 3 + 1] = prev + Math.sign(cur - prev) * 0.09;
      }
    }
    this.pathCount = k;
    this.pathIndex = 0;
    this.currentState = 'flying';
  }

  // ------------------------------------------------------------------------------------------ motion
  private fly(dt: number, k: number): void {
    // remaining distance along the planned path → ease out to a stop at the end
    let remain = 0;
    let px = this.lx;
    let pz = this.lz;
    for (let i = this.pathIndex; i < this.pathCount && remain < 12; i++) {
      remain += Math.hypot(this.path[i * 3]! - px, this.path[i * 3 + 2]! - pz);
      px = this.path[i * 3]!;
      pz = this.path[i * 3 + 2]!;
    }
    const target = Math.min(SPEED * k, Math.sqrt(2 * ACCEL * Math.max(0, remain - 0.05)) + 0.05);
    this.speed += Math.max(-ACCEL * 1.5 * dt, Math.min(ACCEL * dt, target - this.speed));
    if (remain < 2) this.currentState = 'descending';
    let travel = this.speed * dt;
    while (travel > 1e-5 && this.pathIndex < this.pathCount) {
      const tx = this.path[this.pathIndex * 3]!;
      const ty = this.path[this.pathIndex * 3 + 1]!;
      const tz = this.path[this.pathIndex * 3 + 2]!;
      const d = Math.hypot(tx - this.lx, tz - this.lz);
      if (d <= travel) {
        this.moveLead(tx, ty, tz);
        travel -= d;
        this.pathIndex++;
      } else {
        const f = travel / d;
        this.moveLead(this.lx + (tx - this.lx) * f, this.ly + (ty - this.ly) * f, this.lz + (tz - this.lz) * f);
        travel = 0;
      }
    }
    if (this.pathIndex >= this.pathCount && this.speed < 0.3) {
      this.speed = 0;
      this.phase = 'hover';
      this.timer = 0.6;
      this.currentState = 'descending';
    }
  }

  private moveLead(x: number, y: number, z: number): void {
    const dx = x - this.lx;
    const dz = z - this.lz;
    const d = Math.hypot(dx, dz);
    if (d > 1e-5) this.heading = Math.atan2(dx, dz);
    const dy = y - this.ly;
    this.lx = x;
    this.ly = y;
    this.lz = z;
    this.trailCarry += d;
    // trail points sit exactly every TRAIL_STEP of travel: the newest one is `carry` behind the lead
    while (this.trailCarry >= TRAIL_STEP) {
      this.trailCarry -= TRAIL_STEP;
      const back = d > 1e-6 ? Math.min(1, this.trailCarry / d) : 0;
      this.pushTrail(x - dx * back, y - dy * back, z - dz * back);
    }
  }

  private pushTrail(x: number, y: number, z: number): void {
    this.trailHead = (this.trailHead + 1) % TRAIL_LEN;
    this.trail[this.trailHead * 3] = x;
    this.trail[this.trailHead * 3 + 1] = y;
    this.trail[this.trailHead * 3 + 2] = z;
    this.trailFill = Math.min(TRAIL_LEN, this.trailFill + 1);
  }

  /** Point and heading on the trail `back` units behind the lead. */
  private sampleTrail(back: number, out: Float32Array): void {
    const steps = (back - this.trailCarry) / TRAIL_STEP;
    if (steps <= 0) {
      out[0] = this.lx + (this.trail[this.trailHead * 3]! - this.lx) * Math.max(0, back / Math.max(1e-4, this.trailCarry));
      out[1] = this.ly;
      out[2] = this.lz + (this.trail[this.trailHead * 3 + 2]! - this.lz) * Math.max(0, back / Math.max(1e-4, this.trailCarry));
      out[3] = this.heading;
      return;
    }
    const i0 = Math.min(this.trailFill - 2, Math.floor(steps));
    const f = Math.min(1, steps - i0);
    const a = (this.trailHead - i0 + TRAIL_LEN) % TRAIL_LEN;
    const b = (a - 1 + TRAIL_LEN) % TRAIL_LEN;
    const ax = this.trail[a * 3]!;
    const bx = this.trail[b * 3]!;
    const az = this.trail[a * 3 + 2]!;
    const bz = this.trail[b * 3 + 2]!;
    out[0] = ax + (bx - ax) * f;
    out[1] = this.trail[a * 3 + 1]! + (this.trail[b * 3 + 1]! - this.trail[a * 3 + 1]!) * f;
    out[2] = az + (bz - az) * f;
    // heading from a wider window for smoothness (newer minus older; never past the newest point)
    const newer = (this.trailHead - Math.max(0, i0 - 8) + TRAIL_LEN) % TRAIL_LEN;
    const older = (this.trailHead - Math.min(this.trailFill - 1, i0 + 9) + TRAIL_LEN) % TRAIL_LEN;
    const hx = this.trail[newer * 3]! - this.trail[older * 3]!;
    const hz = this.trail[newer * 3 + 2]! - this.trail[older * 3 + 2]!;
    out[3] = Math.hypot(hx, hz) > 1e-4 ? Math.atan2(hx, hz) : this.heading;
  }

  // ------------------------------------------------------------------------------------------ the visit
  /**
   * Rope-ladder visit (owner: "add rope-ladder logic, fix Santa's height against the chimney"). The sleigh hovers a
   * little above the flue, a rope ladder unrolls from its side down to the rim, Santa climbs down facing the ladder,
   * stands on the rim edge with a present, slips into the flue arms up, comes back up hand over hand, crouches onto
   * the rim, waves, climbs the ladder back into the sleigh and sits; the ladder rolls up. His feet are always on the
   * sleigh floor, a rung, the rim, or inside the flue.
   */
  private atHouse(dt: number, k: number): void {
    this.timer -= dt * k;
    const roof = this.spec.rooftops[this.order[this.visit % this.order.length]!]!;
    const [cx, cy, cz] = roof.chimney;
    const [lx, lz] = this.hoverSide; // unit direction from the chimney towards the sleigh
    const seat = this.seat(SEAT_Y);
    const stand = this.seat(SLEIGH_FLOOR, 0.05);
    const top = this.ladderTop();
    const rimY = cy + 0.04;
    const perch: [number, number, number] = [cx + lx * 0.22, rimY, cz + lz * 0.22];
    const foot: [number, number, number] = [top[0] - lx * 0.12, rimY, top[2] - lz * 0.12];
    const upper: [number, number, number] = [top[0] - lx * 0.12, stand[1], top[2] - lz * 0.12];
    const towardSleigh = Math.atan2(lx, lz);
    const towardFlue = Math.atan2(-lx, -lz);
    const u = (total: number): number => 1 - Math.max(0, this.timer) / total;
    const move = (from: [number, number, number], to: [number, number, number], total: number, mode: number, value: number, bump = 0): void => {
      const t = smooth(u(total));
      const px = this.santaX;
      const py = this.santaY;
      const pz = this.santaZ;
      this.santaX = from[0] + (to[0] - from[0]) * t;
      this.santaY = from[1] + (to[1] - from[1]) * t + Math.sin(Math.PI * t) * bump;
      this.santaZ = from[2] + (to[2] - from[2]) * t;
      const d = Math.hypot(this.santaX - px, this.santaY - py, this.santaZ - pz);
      this.santaPhase += (d / (0.42 * SANTA_SCALE)) * Math.PI;
      this.santaMode = mode;
      this.santaValue = value;
    };
    const turn = (target: number, rate = 6): void => {
      let dr = target - this.santaRot;
      dr -= Math.round(dr / (Math.PI * 2)) * Math.PI * 2;
      this.santaRot += dr * Math.min(1, dt * rate);
    };
    const ladderTime = (): number => Math.max(0.8, (upper[1] - foot[1]) / 0.55);
    switch (this.phase) {
      case 'hover':
        if (this.timer <= 0) this.next('ladderDown', 0.9);
        break;
      case 'ladderDown':
        this.ladder = smooth(u(0.9));
        if (this.timer <= 0) this.next('standUp', 0.7);
        break;
      case 'standUp': {
        const t = smooth(u(0.7));
        this.santaX = seat[0] + (stand[0] - seat[0]) * t;
        this.santaY = seat[1] + (stand[1] - seat[1]) * t;
        this.santaZ = seat[2] + (stand[2] - seat[2]) * t;
        turn(towardFlue);
        this.santaMode = RIG.SIT;
        this.santaValue = 1 - t;
        if (this.timer <= 0) this.next('toLadder', 0.6);
        break;
      }
      case 'toLadder':
        move(stand, upper, 0.6, RIG.WALK, 0.3);
        turn(towardSleigh, 8);
        if (this.timer <= 0) this.next('climbDown', ladderTime());
        break;
      case 'climbDown':
        move(upper, foot, ladderTime(), RIG.CLIMB, 1);
        turn(towardSleigh, 10);
        if (this.timer <= 0) this.next('toRim', 0.6);
        break;
      case 'toRim':
        move(foot, perch, 0.6, RIG.HOLD, 0.25, 0.03);
        turn(towardFlue, 8);
        this.carrying = true;
        if (this.timer <= 0) this.next('sink', 1.5);
        break;
      case 'sink': {
        const t = u(1.5);
        const s = smooth(t);
        this.santaX = perch[0] + (cx - perch[0]) * Math.min(1, s * 3);
        this.santaZ = perch[2] + (cz - perch[2]) * Math.min(1, s * 3);
        this.santaY = rimY - 1.5 * s;
        this.santaMode = t < 0.1 ? RIG.HOLD : RIG.CHEER;
        this.santaValue = t < 0.1 ? 0 : Math.min(1, (t - 0.1) * 6);
        this.santaPhase = 0;
        this.currentState = 'delivering';
        if (this.timer <= 0) {
          this.hidden = true;
          this.carrying = false;
          this.dropGift(roof);
          this.next('inside', 3.2);
        }
        break;
      }
      case 'inside':
        if (this.timer <= 0) {
          this.hidden = false;
          this.next('rise', 1.5);
        }
        break;
      case 'rise': {
        const t = u(1.5);
        const pulls = Math.min(1, t * 2) * 0.5 + Math.max(0, t * 2 - 1) * 0.5;
        this.santaX = cx;
        this.santaZ = cz;
        this.santaY = rimY - 1.5 + 1.0 * smooth(pulls);
        this.santaMode = RIG.CHEER;
        this.santaValue = 1;
        this.santaPhase = 0;
        this.santaRot = towardSleigh;
        this.currentState = 'ascending';
        if (this.timer <= 0) this.next('climbOut', 0.9);
        break;
      }
      case 'climbOut': {
        const t = u(0.9);
        const s = smooth(Math.min(1, t * 1.6));
        this.santaX = cx + (perch[0] - cx) * s;
        this.santaZ = cz + (perch[2] - cz) * s;
        this.santaY = rimY - 0.5 + 0.5 * s;
        this.santaMode = RIG.CROUCH;
        this.santaValue = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
        if (this.timer <= 0) this.next('wave', 0.9);
        break;
      }
      case 'wave':
        this.santaMode = RIG.WAVE;
        this.santaValue = Math.sin(Math.PI * u(0.9));
        this.santaPhase += dt * 3;
        turn(Math.atan2(1, 1), 5);
        if (this.timer <= 0) this.next('toFoot', 0.5);
        break;
      case 'toFoot':
        move(perch, foot, 0.5, RIG.WALK, 0.25);
        turn(towardSleigh, 8);
        if (this.timer <= 0) this.next('climbUp', ladderTime());
        break;
      case 'climbUp':
        move(foot, upper, ladderTime(), RIG.CLIMB, 1);
        turn(towardSleigh, 10);
        if (this.timer <= 0) this.next('stepIn', 0.6);
        break;
      case 'stepIn':
        move(upper, stand, 0.6, RIG.WALK, 0.3);
        turn(this.sleighHeading(), 6);
        if (this.timer <= 0) this.next('sitDown', 0.7);
        break;
      case 'sitDown': {
        const t = smooth(u(0.7));
        this.santaX = stand[0] + (seat[0] - stand[0]) * t;
        this.santaY = stand[1] + (seat[1] - stand[1]) * t;
        this.santaZ = stand[2] + (seat[2] - stand[2]) * t;
        turn(this.sleighHeading());
        this.santaMode = RIG.SIT;
        this.santaValue = t;
        if (this.timer <= 0) this.next('ladderUp', 0.8);
        break;
      }
      case 'ladderUp':
        this.ladder = 1 - smooth(u(0.8));
        if (this.timer <= 0) {
          this.ladder = 0;
          this.visit++;
          this.phase = 'leg';
          this.planLeg();
        }
        break;
      default:
        break;
    }
  }

  private next(phase: Phase, time: number): void {
    this.phase = phase;
    this.timer = time;
  }

  private sleighHeading(): number {
    return this.c.Transform.rotY[entityIndex(this.sleigh)]!;
  }

  /** A point in the sleigh at the given height above its origin (the seat is 0.2 behind the centre). */
  private seat(height: number, back = 0.2): [number, number, number] {
    const s = entityIndex(this.sleigh);
    const T = this.c.Transform;
    const h = T.rotY[s]!;
    return [T.x[s]! - Math.sin(h) * back, T.y[s]! + height, T.z[s]! - Math.cos(h) * back];
  }

  /** Where the rope ladder hangs from: the sleigh's side rail facing the chimney. */
  private ladderTop(): [number, number, number] {
    const s = entityIndex(this.sleigh);
    const T = this.c.Transform;
    return [T.x[s]! - this.hoverSide[0] * 0.44, T.y[s]! + 0.92, T.z[s]! - this.hoverSide[1] * 0.44];
  }

  // ------------------------------------------------------------------------------------------ pose the team
  private layout(dt: number): void {
    const T = this.c.Transform;
    const S = this.c.Sway;
    const o = this.scratch;
    const bobT = this.time * 1.4;
    // sleigh
    this.sampleTrail(SLEIGH_BACK, o);
    const si = entityIndex(this.sleigh);
    this.hoverBob += ((this.phase === 'leg' ? 1 : 0.15) - this.hoverBob) * Math.min(1, dt * 2);
    const sleighY = o[1]! + Math.sin(bobT) * 0.12 * this.hoverBob;
    T.x[si] = o[0]!;
    T.y[si] = sleighY;
    T.z[si] = o[2]!;
    T.rotY[si] = o[3]!;
    const sh = o[3]!;
    const sx = o[0]!;
    const sz = o[2]!;
    // reindeer pairs along the trail
    for (let i = 0; i < REINDEER; i++) {
      const pair = Math.floor(i / 2);
      const side = i % 2 === 0 ? -0.36 : 0.36;
      this.sampleTrail((REINDEER / 2 - 1 - pair) * PAIR_GAP, o);
      const e = entityIndex(this.deer[i]!);
      const h = o[3]!;
      T.x[e] = o[0]! + Math.cos(h) * side;
      T.z[e] = o[2]! - Math.sin(h) * side;
      T.y[e] = o[1]! + 0.12 + (Math.sin(this.gallop + i * 0.7) * 0.05 + Math.sin(bobT + 0.6) * 0.1) * this.hoverBob;
      T.rotY[e] = h;
      // flying gallop, easing to a gentle paw in the air while hovering
      S.amplitude[e] = rigAmplitude(RIG.GALLOP, 0.25 + 0.75 * Math.min(1, this.speed / SPEED));
      S.phase[e] = this.gallop + i * 0.35;
    }
    // Santa: riding on the seat, or at the chimney during a visit
    const se = entityIndex(this.santa);
    const riding = this.phase === 'leg' || this.phase === 'hover' || this.phase === 'ladderDown' || this.phase === 'ladderUp';
    if (riding) {
      this.santaX = sx - Math.sin(sh) * 0.2;
      this.santaY = sleighY + 0.43;
      this.santaZ = sz - Math.cos(sh) * 0.2;
      this.santaRot = sh;
      if (this.phase === 'leg') {
        this.santaMode = RIG.SIT;
        this.santaValue = 1;
      }
    }
    T.x[se] = this.santaX;
    T.y[se] = this.santaY;
    T.z[se] = this.santaZ;
    T.rotY[se] = this.santaRot;
    S.amplitude[se] = rigAmplitude(this.santaMode as typeof RIG.SIT, this.santaValue);
    S.phase[se] = this.santaPhase;
    this.c.Renderable.flags[se] = this.hidden ? 0 : 0b11;
    // the present in Santa's arms (HOLD keeps the hands at the chest, in front)
    if (this.carry) {
      const ci = entityIndex(this.carry);
      const show = this.carrying && !this.hidden;
      this.c.Renderable.flags[ci] = show ? 0b11 : 0;
      if (show) {
        T.x[ci] = this.santaX + Math.sin(this.santaRot) * 0.2;
        T.y[ci] = this.santaY + 0.36;
        T.z[ci] = this.santaZ + Math.cos(this.santaRot) * 0.2;
        T.rotY[ci] = this.santaRot;
      }
    }
    this.layoutReins(sx, sleighY, sz, sh, riding);
    this.layoutLadder();
    void dt;
  }

  /** Rope ladder from the side rail down to the flue rim, unrolled by `ladder` (0..1). */
  private layoutLadder(): void {
    if (!this.ladderSegs.length) return;
    const T = this.c.Transform;
    const roof = this.spec.rooftops[this.order[this.visit % Math.max(1, this.order.length)]!];
    const show = this.ladder > 0.001 && roof !== undefined;
    const top = show ? this.ladderTop() : [0, 0, 0];
    const length = show ? Math.max(0, top[1]! - (roof!.chimney[1] + 0.04)) : 0;
    const visible = length * this.ladder;
    const rot = this.sleighHeading() - Math.PI / 2;
    for (let k = 0; k < this.ladderSegs.length; k++) {
      const i = entityIndex(this.ladderSegs[k]!);
      const on = show && (k + 1) * RUNG <= visible + RUNG * 0.5 && (k + 0.5) * RUNG <= length;
      this.c.Renderable.flags[i] = on ? 0b11 : 0;
      if (!on) continue;
      T.x[i] = top[0]!;
      T.y[i] = top[1]! - (k + 0.5) * RUNG;
      T.z[i] = top[2]!;
      T.rotY[i] = rot;
      T.scale[i] = 1;
    }
  }

  /**
   * Harness as in the owner's reference: each column of reindeer has its own gold trace. It leaves the sleigh's
   * front corner, sags up to the nearest reindeer's hip, runs taut along its flank to the collar, then sags forward
   * to the next reindeer's hip, and so on to the lead. Two reins run from Santa's hands to the bridles of the pair
   * nearest the sleigh (tied to the dash while he is out). Pair 0 is nearest the sleigh, pair 3 leads.
   */
  private layoutReins(sx: number, sy: number, sz: number, sh: number, riding: boolean): void {
    if (!this.beads.length) return;
    let n = 0;
    const T = this.c.Transform;
    const put = (a: readonly number[], b: readonly number[], sag: number): void => {
      const len = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
      const count = Math.max(1, Math.round(len / BEAD_STEP));
      for (let k = 0; k < count && n < this.beads.length; k++) {
        const t0 = k / count;
        const t1 = (k + 1) / count;
        const tm = (k + 0.5) / count;
        const x0 = a[0]! + (b[0]! - a[0]!) * t0;
        const z0 = a[2]! + (b[2]! - a[2]!) * t0;
        const x1 = a[0]! + (b[0]! - a[0]!) * t1;
        const z1 = a[2]! + (b[2]! - a[2]!) * t1;
        const i = entityIndex(this.beads[n++]!);
        T.x[i] = (x0 + x1) / 2;
        T.y[i] = a[1]! + (b[1]! - a[1]!) * tm - Math.sin(Math.PI * tm) * sag;
        T.z[i] = (z0 + z1) / 2;
        T.rotY[i] = Math.atan2(x1 - x0, z1 - z0);
        T.scale[i] = 1;
        this.c.Renderable.flags[i] = 0b11;
      }
    };
    const slack = (a: readonly number[], b: readonly number[]): number => Math.min(0.12, 0.07 * Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!));
    /** point on a reindeer: forward / up / outward (towards its column's outer side) in model units × scale */
    const on = (e: number, fwd: number, up: number, out: number, outward: number): number[] => {
      const h = T.rotY[e]!;
      const ox = Math.cos(h) * out * outward;
      const oz = -Math.sin(h) * out * outward;
      return [T.x[e]! + Math.sin(h) * fwd + ox, T.y[e]! + up, T.z[e]! + Math.cos(h) * fwd + oz];
    };
    const fx = Math.sin(sh);
    const fz = Math.cos(sh);
    const rx = Math.cos(sh);
    const rz = -Math.sin(sh);
    const pairs = REINDEER / 2;
    for (const column of [0, 1]) {
      const outward = column === 0 ? -1 : 1; // deer[2p] stand on the left (-right), deer[2p+1] on the right
      let prev = [sx + fx * 0.95 + rx * outward * 0.3, sy + 0.5, sz + fz * 0.95 + rz * outward * 0.3];
      for (let pair = 0; pair < pairs; pair++) {
        const e = entityIndex(this.deer[pair * 2 + column]!);
        const hip = on(e, -0.17, 0.36, 0.155, outward);
        const flank = on(e, 0.06, 0.38, 0.16, outward);
        const collar = on(e, 0.17, 0.45, 0.08, outward);
        put(prev, hip, slack(prev, hip));
        put(hip, flank, 0);
        put(flank, collar, 0);
        prev = collar;
      }
    }
    // reins: Santa's hands (or the dash ring) to the bridles of the pair nearest the sleigh
    const dash = [sx + fx * 0.9, sy + 0.78, sz + fz * 0.9];
    for (const column of [0, 1]) {
      const outward = column === 0 ? -1 : 1;
      const e = entityIndex(this.deer[column]!);
      const bridle = on(e, 0.3, 0.56, 0.06, outward);
      const from = riding
        ? [this.santaX + fx * 0.24 + rx * outward * 0.12, this.santaY + 0.42, this.santaZ + fz * 0.24 + rz * outward * 0.12]
        : [dash[0]! + rx * outward * 0.1, dash[1]!, dash[2]! + rz * outward * 0.1];
      put(from, bridle, slack(from, bridle) * 0.6);
    }
    for (let k = n; k < this.beads.length; k++) this.c.Renderable.flags[entityIndex(this.beads[k]!)] = 0;
  }

  // ------------------------------------------------------------------------------------------ effects
  private updateSparkles(dt: number, reducedMotion: boolean): void {
    const T = this.c.Transform;
    this.sparkleTimer -= dt;
    const moving = this.phase === 'leg' && this.speed > 0.8;
    if (moving && this.sparkleTimer <= 0) {
      this.sparkleTimer = reducedMotion ? 0.12 : 0.04;
      const sp = this.sparkles.find((p) => !p.on);
      if (sp) {
        const s = entityIndex(this.sleigh);
        const h = T.rotY[s]!;
        sp.on = true;
        sp.age = 0;
        sp.x = T.x[s]! - Math.sin(h) * 0.9 + (this.rnd() - 0.5) * 0.5;
        sp.y = T.y[s]! + 0.2 + this.rnd() * 0.4;
        sp.z = T.z[s]! - Math.cos(h) * 0.9 + (this.rnd() - 0.5) * 0.5;
      }
    }
    for (const sp of this.sparkles) {
      const i = entityIndex(sp.e);
      if (!sp.on) continue;
      sp.age += dt;
      sp.y -= 0.3 * dt;
      const life = 1.4;
      if (sp.age >= life) {
        sp.on = false;
        this.c.Renderable.flags[i] = 0;
        continue;
      }
      T.x[i] = sp.x;
      T.y[i] = sp.y;
      T.z[i] = sp.z;
      T.scale[i] = 1 - sp.age / life;
      T.rotY[i] = sp.age * 3;
      this.c.Renderable.flags[i] = 0b11;
    }
  }

  private dropGift(roof: Rooftop): void {
    if (!this.gifts.length || !roof.door) return;
    const e = this.gifts[this.giftNext % this.gifts.length]!;
    this.giftNext++;
    const i = entityIndex(e);
    const T = this.c.Transform;
    T.x[i] = roof.door[0] + (this.rnd() - 0.5) * 0.4;
    T.y[i] = roof.doorY ?? 0;
    T.z[i] = roof.door[1] + (this.rnd() - 0.5) * 0.4;
    T.rotY[i] = this.rnd() * 6.28;
    T.scale[i] = 0.01;
    this.c.Renderable.flags[i] = 0b11;
  }

  private updateGifts(dt: number): void {
    const T = this.c.Transform;
    for (const e of this.gifts) {
      const i = entityIndex(e);
      if (this.c.Renderable.flags[i] && T.scale[i]! < 0.8) T.scale[i] = Math.min(0.8, T.scale[i]! + dt * 1.6);
    }
  }
}

function smooth(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export const SANTA_STEP = STEP;

/**
 * Shortest bounded-curvature path (Dubins) between two poses in the ground plane; headings are maths angles
 * (radians from +x towards +z). Returns sample points every `ds` (excluding the start), or null if degenerate.
 */
export function dubinsPath(x0: number, z0: number, th0: number, x1: number, z1: number, th1: number, r: number, ds: number): [number, number][] {
  const TWO_PI = Math.PI * 2;
  const mod = (a: number): number => ((a % TWO_PI) + TWO_PI) % TWO_PI;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const d = Math.hypot(dx, dz) / r;
  const theta = mod(Math.atan2(dz, dx));
  const a = mod(th0 - theta);
  const b = mod(th1 - theta);
  const sa = Math.sin(a);
  const sb = Math.sin(b);
  const ca = Math.cos(a);
  const cb = Math.cos(b);
  const cab = Math.cos(a - b);
  type Word = { kind: string; t: number; p: number; q: number };
  const words: Word[] = [];
  {
    const p2 = 2 + d * d - 2 * cab + 2 * d * (sa - sb);
    if (p2 >= 0) {
      const tmp = Math.atan2(cb - ca, d + sa - sb);
      words.push({ kind: 'LSL', t: mod(-a + tmp), p: Math.sqrt(p2), q: mod(b - tmp) });
    }
  }
  {
    const p2 = 2 + d * d - 2 * cab + 2 * d * (sb - sa);
    if (p2 >= 0) {
      const tmp = Math.atan2(ca - cb, d - sa + sb);
      words.push({ kind: 'RSR', t: mod(a - tmp), p: Math.sqrt(p2), q: mod(-b + tmp) });
    }
  }
  {
    const p2 = -2 + d * d + 2 * cab + 2 * d * (sa + sb);
    if (p2 >= 0) {
      const p = Math.sqrt(p2);
      const tmp = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p);
      words.push({ kind: 'LSR', t: mod(-a + tmp), p, q: mod(-b + tmp) });
    }
  }
  {
    const p2 = -2 + d * d + 2 * cab - 2 * d * (sa + sb);
    if (p2 >= 0) {
      const p = Math.sqrt(p2);
      const tmp = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p);
      words.push({ kind: 'RSL', t: mod(a - tmp), p, q: mod(b - tmp) });
    }
  }
  {
    const tmp = (6 - d * d + 2 * cab + 2 * d * (sa - sb)) / 8;
    if (Math.abs(tmp) <= 1) {
      const p = mod(TWO_PI - Math.acos(tmp));
      const t = mod(a - Math.atan2(ca - cb, d - sa + sb) + p / 2);
      words.push({ kind: 'RLR', t, p, q: mod(a - b - t + p) });
    }
  }
  {
    const tmp = (6 - d * d + 2 * cab + 2 * d * (sb - sa)) / 8;
    if (Math.abs(tmp) <= 1) {
      const p = mod(TWO_PI - Math.acos(tmp));
      const t = mod(-a - Math.atan2(ca - cb, d + sa - sb) + p / 2);
      words.push({ kind: 'LRL', t, p, q: mod(b - a - t + p) });
    }
  }
  if (!words.length) return [];
  let best = words[0]!;
  for (const w of words) if (w.t + w.p + w.q < best.t + best.p + best.q) best = w;
  // sample segment by segment with the exact arc / line formulas
  const out: [number, number][] = [];
  let x = x0;
  let z = z0;
  let th = th0;
  const segs: [string, number][] = [[best.kind[0]!, best.t], [best.kind[1]!, best.p], [best.kind[2]!, best.q]];
  for (const [type, len] of segs) {
    const L = len * r;
    const n = Math.max(1, Math.ceil(L / ds));
    const sx = x;
    const sz = z;
    const sth = th;
    for (let i = 1; i <= n; i++) {
      const s = (L * i) / n;
      if (type === 'S') {
        x = sx + Math.cos(sth) * s;
        z = sz + Math.sin(sth) * s;
      } else {
        const phi = s / r;
        if (type === 'L') {
          x = sx + r * (Math.sin(sth + phi) - Math.sin(sth));
          z = sz - r * (Math.cos(sth + phi) - Math.cos(sth));
          th = sth + phi;
        } else {
          x = sx - r * (Math.sin(sth - phi) - Math.sin(sth));
          z = sz + r * (Math.cos(sth - phi) - Math.cos(sth));
          th = sth - phi;
        }
      }
      if (L > 1e-6) out.push([x, z]);
    }
  }
  return out;
}
