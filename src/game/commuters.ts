import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { mulberry32 } from '../engine/math/random';
import type { RailSystem } from './rail/rail';
import { RIG, rigAmplitude, rigTint } from './rig';

/**
 * Island Line passengers (owner: "let people walk to the station and catch the train"). Each commuter lives near one
 * station: they linger on the island, walk to the station, climb the stairs, wait on the platform facing the track,
 * board when a train stands there (walking to the nearest car's door, then hidden while riding), ride to another
 * station, step off, walk down the stairs and settle near that station until the next trip. Paths are straight
 * lines checked walkable when the stations were placed, so commuters never step onto a road.
 */
export interface CommuterStation {
  id: string;
  /** platform centre on the track, the platform axis (u) and the normal towards the platform (n) */
  x: number;
  z: number;
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  /** track edge of the platform (distance from the track centre to the platform edge) */
  edge: number;
  /** platform floor height, stair top (platform level) and foot (ground) */
  floorY: number;
  top: [number, number];
  foot: [number, number];
  footY: number;
  /** places to linger near the foot, each reachable in a straight walkable line */
  spots: [number, number][];
}

export interface CommuterSpec {
  mesh: number;
  scale: number;
  home: number;
}

const enum S {
  LINGER,
  TO_FOOT,
  UP,
  TO_WAIT,
  WAIT,
  TO_DOOR,
  RIDE,
  OFF,
  DOWN,
  TO_SPOT,
}

interface Commuter {
  entity: Entity;
  state: S;
  station: number;
  dest: number;
  train: number;
  timer: number;
  tx: number;
  tz: number;
  slot: number;
  phase: number;
  speed: number;
}

const WALK = 0.75;
const SLOTS = 7;

export class Commuters {
  readonly entities: Entity[] = [];
  private readonly people: Commuter[] = [];
  private readonly rnd: () => number;
  private readonly cars = new Float32Array(16);
  /** waiting slots taken per station */
  private readonly taken: Uint8Array[];

  constructor(
    world: World,
    private readonly c: CoreComponents,
    private readonly ground: (x: number, z: number) => number,
    private readonly stations: CommuterStation[],
    private readonly rail: RailSystem,
    specs: CommuterSpec[],
    seed: number,
  ) {
    this.rnd = mulberry32(seed);
    this.taken = stations.map(() => new Uint8Array(SLOTS));
    for (const spec of specs) {
      const st = stations[spec.home % stations.length]!;
      const spot = this.freeSpot(spec.home % stations.length);
      const e = world.create();
      addComponent(c.Transform, e, { x: spot[0], y: ground(spot[0], spot[1]), z: spot[1], rotY: this.rnd() * 6.28, scale: spec.scale });
      addComponent(c.Renderable, e, { mesh: spec.mesh, flags: 0b11, tint: rigTint(1) });
      addComponent(c.Sway, e, { amplitude: rigAmplitude(RIG.WALK, 0), frequency: 1, phase: this.rnd() * 6.28 });
      this.entities.push(e);
      this.people.push({ entity: e, state: S.LINGER, station: spec.home % stations.length, dest: -1, train: -1, timer: 4 + this.rnd() * 30, tx: spot[0], tz: spot[1], slot: -1, phase: this.rnd() * 6.28, speed: WALK * (0.85 + this.rnd() * 0.3) });
    }
  }

  /** Ground positions of the commuters walking on the islands (for traffic and name tags), count written. */
  positions(out: Float32Array): number {
    let n = 0;
    for (const p of this.people) {
      if (p.state === S.RIDE || (n + 1) * 2 > out.length) continue;
      const i = entityIndex(p.entity);
      out[n * 2] = this.c.Transform.x[i]!;
      out[n * 2 + 1] = this.c.Transform.z[i]!;
      n += 1;
    }
    return n;
  }

  /** How many are riding a train right now (probes). */
  get riding(): number {
    return this.people.reduce((n, p) => n + (p.state === S.RIDE ? 1 : 0), 0);
  }

  update(dt: number, reducedMotion: boolean): void {
    for (const p of this.people) this.step(p, dt, reducedMotion);
  }

  private step(p: Commuter, dt: number, reducedMotion: boolean): void {
    const st = this.stations[p.station]!;
    const T = this.c.Transform;
    const i = entityIndex(p.entity);
    switch (p.state) {
      case S.LINGER:
        p.timer -= dt;
        this.pose(i, 0, p);
        if (p.timer <= 0) this.go(p, S.TO_FOOT, st.foot[0], st.foot[1]);
        return;
      case S.WAIT: {
        this.face(i, -st.nx, -st.nz, dt);
        this.pose(i, 0, p);
        const train = this.rail.dwellingAt(st.id);
        if (train >= 0 && this.rail.dwellLeft(train) > 2.2) {
          const door = this.door(st, train, T.x[i]!, T.z[i]!);
          if (door) {
            this.free(p);
            p.train = train;
            this.go(p, S.TO_DOOR, door[0], door[1]);
          }
        }
        return;
      }
      case S.RIDE: {
        const dest = this.stations[p.dest]!;
        if (this.rail.dwellingAt(dest.id) !== p.train) return;
        const n = this.rail.trainCars(p.train, this.cars);
        const k = Math.floor(this.rnd() * Math.max(1, n));
        // a little along the car, so two riders getting off the same car do not step out on one point
        const along = (this.rnd() - 0.5) * 0.8;
        const x = (this.cars[k * 2] ?? dest.x) + dest.nx * (dest.edge + 0.3) + dest.ux * along;
        const z = (this.cars[k * 2 + 1] ?? dest.z) + dest.nz * (dest.edge + 0.3) + dest.uz * along;
        T.x[i] = x;
        T.z[i] = z;
        T.y[i] = dest.floorY;
        this.c.Renderable.flags[i] = 0b11;
        p.station = p.dest;
        p.dest = -1;
        this.go(p, S.OFF, dest.top[0], dest.top[1]);
        return;
      }
      default:
        break;
    }
    // walking states: head for the target, then move on to the next state
    const x = T.x[i]!;
    const z = T.z[i]!;
    const dx = p.tx - x;
    const dz = p.tz - z;
    const d = Math.hypot(dx, dz);
    const v = p.speed * (reducedMotion ? 0.7 : 1) * (p.state === S.UP || p.state === S.DOWN ? 0.7 : 1);
    if (d > 0.04) {
      const stepLen = Math.min(d, v * dt);
      T.x[i] = x + (dx / d) * stepLen;
      T.z[i] = z + (dz / d) * stepLen;
      this.face(i, dx, dz, dt);
      p.phase += (stepLen / 0.36) * Math.PI;
      this.pose(i, 0.5, p);
    }
    T.y[i] = this.heightFor(p, st, T.x[i]!, T.z[i]!);
    if (d > 0.04) return;
    switch (p.state) {
      case S.TO_FOOT:
        this.go(p, S.UP, st.top[0], st.top[1]);
        break;
      case S.UP: {
        const slot = this.claim(p);
        const u = (slot - (SLOTS - 1) / 2) * 1.35;
        this.go(p, S.TO_WAIT, st.x + st.ux * u + st.nx * (st.edge + 0.95), st.z + st.uz * u + st.nz * (st.edge + 0.95));
        break;
      }
      case S.TO_WAIT:
        p.state = S.WAIT;
        break;
      case S.TO_DOOR: {
        // aboard: hidden until the train stands at the destination
        if (this.rail.dwellingAt(st.id) !== p.train) {
          // the train left before we reached the door: wait for the next one
          const slot = this.claim(p);
          const u = (slot - (SLOTS - 1) / 2) * 1.35;
          this.go(p, S.TO_WAIT, st.x + st.ux * u + st.nx * (st.edge + 0.95), st.z + st.uz * u + st.nz * (st.edge + 0.95));
          break;
        }
        let dest = Math.floor(this.rnd() * (this.stations.length - 1));
        if (dest >= p.station) dest += 1;
        p.dest = dest;
        p.state = S.RIDE;
        this.c.Renderable.flags[i] = 0;
        this.c.Sway.amplitude[i] = rigAmplitude(RIG.WALK, 0);
        break;
      }
      case S.OFF:
        this.go(p, S.DOWN, st.foot[0], st.foot[1]);
        break;
      case S.DOWN: {
        const spot = this.freeSpot(p.station);
        this.go(p, S.TO_SPOT, spot[0], spot[1]);
        break;
      }
      case S.TO_SPOT:
        p.state = S.LINGER;
        p.timer = 10 + this.rnd() * 40;
        break;
      default:
        break;
    }
  }

  /**
   * A linger spot at a station that the fewest commuters are already standing at or heading for (random among the
   * emptiest), nudged aside when every spot is taken, so commuters never stand stacked on one point.
   */
  private freeSpot(station: number): [number, number] {
    const st = this.stations[station]!;
    const used = st.spots.map(([x, z]) => this.people.filter((q) => q.station === station && (q.state === S.LINGER || q.state === S.TO_SPOT) && Math.hypot(q.tx - x, q.tz - z) < 0.7).length);
    const least = Math.min(...used);
    const free = st.spots.filter((_, k) => used[k] === least);
    const [x, z] = free[Math.floor(this.rnd() * free.length)] ?? st.foot;
    if (least === 0) return [x, z];
    const a = least * 2.4 + this.rnd();
    return [x + Math.cos(a) * 0.55, z + Math.sin(a) * 0.55];
  }

  private go(p: Commuter, state: S, x: number, z: number): void {
    p.state = state;
    p.tx = x;
    p.tz = z;
  }

  /** Height along the way: the ground, the stairs (by how far down them), or the platform floor. */
  private heightFor(p: Commuter, st: CommuterStation, x: number, z: number): number {
    if (p.state === S.UP || p.state === S.DOWN) {
      const run = Math.hypot(st.foot[0] - st.top[0], st.foot[1] - st.top[1]) || 1;
      const t = Math.max(0, Math.min(1, ((x - st.top[0]) * st.nx + (z - st.top[1]) * st.nz) / run));
      return st.floorY + (st.footY - st.floorY) * t;
    }
    if (p.state === S.TO_WAIT || p.state === S.WAIT || p.state === S.TO_DOOR || p.state === S.OFF) return st.floorY;
    return this.ground(x, z);
  }

  /** The door of the train car nearest to (x, z): the car centre moved out to the platform edge. */
  private door(st: CommuterStation, train: number, x: number, z: number): [number, number] | null {
    const n = this.rail.trainCars(train, this.cars);
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let k = 0; k < n; k += 1) {
      const px = this.cars[k * 2]! + st.nx * (st.edge + 0.25);
      const pz = this.cars[k * 2 + 1]! + st.nz * (st.edge + 0.25);
      const d = Math.hypot(px - x, pz - z);
      if (d < bd) {
        bd = d;
        best = [px, pz];
      }
    }
    return best && bd < 7 ? best : null;
  }

  private claim(p: Commuter): number {
    const taken = this.taken[p.station]!;
    let slot = Math.floor(this.rnd() * SLOTS);
    for (let k = 0; k < SLOTS && taken[slot]; k += 1) slot = (slot + 1) % SLOTS;
    taken[slot] = 1;
    p.slot = slot;
    return slot;
  }

  private free(p: Commuter): void {
    if (p.slot >= 0) this.taken[p.station]![p.slot] = 0;
    p.slot = -1;
  }

  private face(i: number, dx: number, dz: number, dt: number): void {
    const want = Math.atan2(dx, dz);
    const T = this.c.Transform;
    let d = want - T.rotY[i]!;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    T.rotY[i] = T.rotY[i]! + Math.max(-4 * dt, Math.min(4 * dt, d));
  }

  private pose(i: number, stride: number, p: Commuter): void {
    this.c.Sway.amplitude[i] = rigAmplitude(RIG.WALK, stride);
    this.c.Sway.phase[i] = p.phase;
  }
}
