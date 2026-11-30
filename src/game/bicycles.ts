import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { RIG, rigAmplitude, rigTint } from './rig';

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
  bike: number;
  rider: { mesh: number; scale: number };
  passenger?: { mesh: number; scale: number };
  lane: [number, number][];
  speed: number;
  startT: number;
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
}

const SADDLE_Y = 0.535;
const RACK_Y = 0.475;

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
      const make = (mesh: number, scale: number, rigged: boolean): Entity => {
        const e = world.create();
        addComponent(c.Transform, e, { x: 0, y: 0, z: 0, rotY: 0, scale });
        addComponent(c.Renderable, e, { mesh, flags: 0b11, tint: rigged ? rigTint(1) : 0xffffffff });
        if (rigged) addComponent(c.Sway, e, { amplitude: rigAmplitude(RIG.RIDE, 1), frequency: 1, phase: 0 });
        this.entities.push(e);
        return e;
      };
      const bike = make(spec.bike, 1, false);
      const rider = make(spec.rider.mesh, spec.rider.scale, true);
      const passenger = spec.passenger ? make(spec.passenger.mesh, spec.passenger.scale, true) : null;
      this.riders.push(rider);
      if (passenger) this.passengers.push(passenger);
      const total = cum[n]!;
      const b: Bike = { spec, bike, rider, passenger, cum, total, s: total * spec.startT, v: spec.speed, heading: 0, crank: 0, bellCooldown: 2, x: 0, z: 0, wait: 0, ghost: 0, held: 0, peopleWait: 0, edge: 0 };
      this.locate(b);
      b.heading = this.tangent(b);
      this.bikes.push(b);
      this.write(b, 0);
    }
  }

  /** Bike positions (x, z) for cars to give way to. */
  /** Diagnostics: x, z, speed and what each bike is holding back for (0 none, 1 car, 2 person, 3 bike). */
  debug(): number[][] {
    return this.bikes.map((b) => [Math.round(b.x * 10) / 10, Math.round(b.z * 10) / 10, Math.round(b.v * 100) / 100, b.held, Math.round(b.ghost * 10) / 10]);
  }

  /** Bike positions (x, z), and their headings when `headings` is given (people at a zebra watch them). */
  positions(out: Float32Array, headings?: Float32Array): number {
    let n = 0;
    for (const b of this.bikes) {
      if (n * 2 + 1 >= out.length || (headings && n >= headings.length)) break;
      out[n * 2] = b.x;
      out[n * 2 + 1] = b.z;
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
    for (const z of this.zebras) {
      const dx = z.x - b.x;
      const dz = z.z - b.z;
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
      // nearest obstacle ahead in the lane corridor (cars, other bikes, people on the road)
      let ahead = Infinity;
      let person = Infinity;
      let carAhead = Infinity;
      const scan = (xs: Float32Array, count: number, isPerson: boolean): void => {
        for (let i = 0; i < count; i++) {
          const dx = xs[i * 2]! - b.x;
          const dz = xs[i * 2 + 1]! - b.z;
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
      for (const o of this.bikes) {
        if (o === b) continue;
        const dx = o.x - b.x;
        const dz = o.z - b.z;
        const along = dx * fx + dz * fz;
        if (along > 0.3 && along < 3 && Math.abs(-dx * fz + dz * fx) < 0.6) ahead = Math.min(ahead, along);
      }
      b.held = ahead >= 3.2 ? 0 : ahead === carAhead ? 1 : ahead === person ? 2 : 3;
      const cruise = b.spec.speed * (reducedMotion ? 0.7 : 1);
      const target = ahead < 1.1 ? 0 : ahead < 3.2 ? cruise * ((ahead - 1.1) / 2.1) : cruise;
      b.v += Math.max(-2.2 * dt, Math.min(0.9 * dt, target - b.v));
      b.bellCooldown -= dt;
      if (person < 3.2 && b.bellCooldown <= 0) {
        this.onBell(b.x, b.z);
        b.bellCooldown = 5;
      }
      b.s = (b.s + b.v * dt) % b.total;
      this.locate(b);
      // smooth heading (bounded turn rate) towards the lane tangent
      let d = this.tangent(b) - b.heading;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      b.heading += Math.max(-3 * dt, Math.min(3 * dt, d));
      b.crank += (b.v * dt) / 0.21 * 0.55;
      this.write(b, dt);
    }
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
    const y = this.ground(b.x, b.z);
    const h = b.heading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const bi = entityIndex(b.bike);
    T.x[bi] = b.x;
    T.y[bi] = y;
    T.z[bi] = b.z;
    T.rotY[bi] = h;
    const ri = entityIndex(b.rider);
    const rs = b.spec.rider.scale;
    T.x[ri] = b.x - fx * 0.08;
    T.z[ri] = b.z - fz * 0.08;
    T.y[ri] = y + SADDLE_Y - 0.42 * rs;
    T.rotY[ri] = h;
    // stand on one foot at a stop, pedal while rolling
    S.amplitude[ri] = rigAmplitude(RIG.RIDE, b.v < 0.05 ? 0.7 : 1);
    S.phase[ri] = b.crank;
    if (b.passenger && b.spec.passenger) {
      const pi = entityIndex(b.passenger);
      const ps = b.spec.passenger.scale;
      T.x[pi] = b.x - fx * 0.3;
      T.z[pi] = b.z - fz * 0.3;
      T.y[pi] = y + RACK_Y - 0.42 * ps + 0.02;
      T.rotY[pi] = h - Math.PI / 2;
      S.amplitude[pi] = rigAmplitude(RIG.PASSENGER, 1);
      S.phase[pi] = b.crank * 0.3;
    }
  }
}
