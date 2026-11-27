import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { mulberry32 } from '../engine/math/random';
import { RIG, rigAmplitude, rigTint } from './rig';

/**
 * Pigeons (owner request: "sitting on a bench feeding pigeons"). A small flock hops and pecks round its home
 * spots; whenever a villager is in the FEED pose, up to six pigeons fly over, land in front of the feeder and
 * peck at the crumbs; people walking too close make a pigeon flutter away. Fixed step, no allocation per step.
 * Pose: RIG.PECK (value = peck weight), tint alpha = flight (wings flap); hopping uses RIG.WALK strides.
 */
export interface PigeonHome {
  x: number;
  z: number;
  r: number;
}

const enum Mode { GROUND, FLY }

interface Bird {
  e: Entity;
  mode: Mode;
  x: number;
  y: number;
  z: number;
  heading: number;
  tx: number;
  tz: number;
  home: number;
  feeder: number;
  peck: number;
  timer: number;
  phase: number;
  // flight
  fx: number;
  fy: number;
  fz: number;
  gx: number;
  gz: number;
  u: number;
  dur: number;
  flap: number;
}

const SCALE = 0.3;
const HOP_SPEED = 0.32;
const MAX_FEEDERS = 8;

export class Pigeons {
  readonly entities: Entity[] = [];
  private readonly birds: Bird[] = [];
  private readonly rnd: () => number;
  private readonly feedX = new Float32Array(MAX_FEEDERS);
  private readonly feedZ = new Float32Array(MAX_FEEDERS);
  private readonly feedRot = new Float32Array(MAX_FEEDERS);
  private feedCount = 0;

  constructor(
    world: World,
    private readonly c: CoreComponents,
    mesh: number,
    private readonly homes: PigeonHome[],
    count: number,
    private readonly ground: (x: number, z: number) => number,
    seed = 77,
  ) {
    this.rnd = mulberry32(seed);
    for (let i = 0; i < count && homes.length; i++) {
      const home = i % homes.length;
      const [x, z] = this.pointNear(homes[home]!);
      const e = world.create();
      addComponent(c.Transform, e, { x, y: ground(x, z), z, rotY: this.rnd() * 6.28, scale: SCALE });
      addComponent(c.Renderable, e, { mesh, flags: 0b11, tint: rigTint(0) });
      addComponent(c.Sway, e, { amplitude: rigAmplitude(RIG.PECK, 0), frequency: 1, phase: this.rnd() * 6 });
      this.entities.push(e);
      this.birds.push({ e, mode: Mode.GROUND, x, y: ground(x, z), z, heading: this.rnd() * 6.28, tx: x, tz: z, home, feeder: -1, peck: 0, timer: this.rnd() * 2, phase: this.rnd() * 6, fx: 0, fy: 0, fz: 0, gx: 0, gz: 0, u: 0, dur: 1, flap: 0 });
    }
  }

  /** People currently feeding (x, z, rotY), collected by the caller from the villagers each step. */
  setFeeders(xz: Float32Array, rot: Float32Array, n: number): void {
    this.feedCount = Math.min(n, MAX_FEEDERS);
    for (let i = 0; i < this.feedCount; i++) {
      this.feedX[i] = xz[i * 2]!;
      this.feedZ[i] = xz[i * 2 + 1]!;
      this.feedRot[i] = rot[i]!;
    }
  }

  update(dt: number, walkers: Float32Array, walkerCount: number, reducedMotion: boolean): void {
    this.assignFeeders();
    for (const b of this.birds) {
      if (b.mode === Mode.FLY) this.fly(b, dt);
      else this.groundStep(b, dt, walkers, walkerCount);
      this.write(b, reducedMotion);
    }
  }

  // ------------------------------------------------------------------------------------------ behaviour
  private assignFeeders(): void {
    // release birds whose feeder stopped
    for (const b of this.birds) {
      if (b.feeder < 0) continue;
      if (b.feeder >= this.feedCount || Math.hypot(this.feedX[b.feeder]! - b.tx, this.feedZ[b.feeder]! - b.tz) > 2.2) {
        b.feeder = -1;
        if (b.mode === Mode.GROUND && this.rnd() < 0.6) this.takeOff(b, ...this.pointNear(this.homes[b.home]!));
      }
    }
    for (let f = 0; f < this.feedCount; f++) {
      let have = 0;
      for (const b of this.birds) if (b.feeder === f) have++;
      while (have < 6) {
        let best: Bird | null = null;
        let bd = 30;
        for (const b of this.birds) {
          if (b.feeder >= 0) continue;
          const d = Math.hypot(b.x - this.feedX[f]!, b.z - this.feedZ[f]!);
          if (d < bd) {
            bd = d;
            best = b;
          }
        }
        if (!best) break;
        best.feeder = f;
        const [x, z] = this.crumbPoint(f);
        this.takeOff(best, x, z);
        have++;
      }
    }
  }

  private crumbPoint(f: number): [number, number] {
    const rot = this.feedRot[f]!;
    const fwd = 0.55 + this.rnd() * 0.75;
    const side = (this.rnd() - 0.5) * 1.3;
    return [this.feedX[f]! + Math.sin(rot) * fwd + Math.cos(rot) * side, this.feedZ[f]! + Math.cos(rot) * fwd - Math.sin(rot) * side];
  }

  private pointNear(h: PigeonHome): [number, number] {
    const a = this.rnd() * Math.PI * 2;
    const r = Math.sqrt(this.rnd()) * h.r;
    return [h.x + Math.cos(a) * r, h.z + Math.sin(a) * r];
  }

  private takeOff(b: Bird, gx: number, gz: number): void {
    b.mode = Mode.FLY;
    b.fx = b.x;
    b.fy = b.y;
    b.fz = b.z;
    b.gx = gx;
    b.gz = gz;
    b.u = 0;
    const d = Math.hypot(gx - b.x, gz - b.z);
    b.dur = Math.max(0.8, d / 3.2);
    b.flap = 0;
  }

  private fly(b: Bird, dt: number): void {
    b.u = Math.min(1, b.u + dt / b.dur);
    const u = b.u;
    const s = u * u * (3 - 2 * u);
    const nx = b.fx + (b.gx - b.fx) * s;
    const nz = b.fz + (b.gz - b.fz) * s;
    const d = Math.hypot(b.gx - b.fx, b.gz - b.fz);
    const gy = this.ground(b.gx, b.gz);
    const ny = b.fy + (gy - b.fy) * u + Math.sin(Math.PI * u) * Math.min(2.4, 0.5 + d * 0.25);
    this.turnTowards(b, nx - b.x, nz - b.z, dt, 6);
    b.x = nx;
    b.y = ny;
    b.z = nz;
    b.flap = u < 0.85 ? 1 : (1 - u) / 0.15;
    b.phase += dt * 22;
    if (u >= 1) {
      b.mode = Mode.GROUND;
      b.y = gy;
      b.tx = b.x;
      b.tz = b.z;
      b.timer = 0.3 + this.rnd() * 0.8;
      b.flap = 0;
    }
  }

  private groundStep(b: Bird, dt: number, walkers: Float32Array, walkerCount: number): void {
    // people too close: flutter away
    for (let i = 0; i < walkerCount; i++) {
      const dx = b.x - walkers[i * 2]!;
      const dz = b.z - walkers[i * 2 + 1]!;
      const d = Math.hypot(dx, dz);
      if (d < 0.45 && b.feeder < 0) {
        const k = 1.2 / (d || 1);
        this.takeOff(b, b.x + dx * k, b.z + dz * k);
        return;
      }
    }
    b.timer -= dt;
    const dx = b.tx - b.x;
    const dz = b.tz - b.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05) {
      // hop towards the next crumb
      const step = Math.min(dist, HOP_SPEED * dt);
      b.x += (dx / dist) * step;
      b.z += (dz / dist) * step;
      b.y = this.ground(b.x, b.z);
      this.turnTowards(b, dx, dz, dt, 5);
      b.phase += (step / (0.42 * SCALE)) * Math.PI;
      b.peck = Math.max(0, b.peck - dt * 5);
    } else {
      b.peck = Math.min(1, b.peck + dt * 5);
      b.phase += dt * 3;
      if (b.timer <= 0) {
        // next crumb: near the feeder, or around home
        const [x, z] = b.feeder >= 0 && b.feeder < this.feedCount ? this.crumbPoint(b.feeder) : this.pointNear(this.homes[b.home]!);
        const far = Math.hypot(x - b.x, z - b.z);
        if (far > 1.6) {
          const k = (0.6 + this.rnd() * 0.8) / far;
          b.tx = b.x + (x - b.x) * k;
          b.tz = b.z + (z - b.z) * k;
        } else {
          b.tx = x;
          b.tz = z;
        }
        b.timer = 0.8 + this.rnd() * 2.2;
      }
    }
  }

  private turnTowards(b: Bird, dx: number, dz: number, dt: number, rate: number): void {
    if (Math.hypot(dx, dz) < 1e-5) return;
    let d = Math.atan2(dx, dz) - b.heading;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    b.heading += Math.max(-rate * dt, Math.min(rate * dt, d));
  }

  private write(b: Bird, reducedMotion: boolean): void {
    const i = entityIndex(b.e);
    const T = this.c.Transform;
    T.x[i] = b.x;
    T.y[i] = b.y;
    T.z[i] = b.z;
    T.rotY[i] = b.heading;
    const S = this.c.Sway;
    const moving = b.mode === Mode.GROUND && Math.hypot(b.tx - b.x, b.tz - b.z) > 0.05;
    S.amplitude[i] = moving ? rigAmplitude(RIG.WALK, 0.4) : rigAmplitude(RIG.PECK, reducedMotion ? b.peck * 0.4 : b.peck);
    S.phase[i] = b.phase;
    this.c.Renderable.tint[i] = rigTint(b.flap);
  }
}
