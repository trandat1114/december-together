import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { mulberry32 } from '../engine/math/random';
import { RIG, rigAmplitude, rigTint, type RigMode } from './rig';

/**
 * Crowds strolling round the town square (owner: "add crowds walking around the square"). Small groups of one to
 * three walk the square's promenade in both directions on two lanes, side by side, at their own pace; now and then a
 * group stops to look at the tree, chat or wave, then walks on. The path bulges out behind the carol crowd.
 */
export interface PromenadePath {
  /** radius of the promenade at a given angle (radians) */
  radius: (a: number) => number;
}

interface Group {
  angle: number;
  dir: 1 | -1;
  speed: number;
  pause: number;
  next: number;
  members: number[];
}

const BLEND = 3;

export class Promenade {
  readonly entities: Entity[] = [];
  private readonly groups: Group[] = [];
  private readonly lateral: Float32Array;
  private readonly scale: Float32Array;
  private readonly mode: Uint8Array;
  private readonly weight: Float32Array;
  private readonly rnd: () => number;
  private readonly lastX: Float32Array;
  private readonly lastZ: Float32Array;

  constructor(
    world: World,
    private readonly c: CoreComponents,
    adults: number[],
    kids: number[],
    private readonly path: PromenadePath,
    private readonly ground: (x: number, z: number) => number,
    groupSizes: number[],
    seed: number,
  ) {
    this.rnd = mulberry32(seed);
    const total = groupSizes.reduce((a, b) => a + b, 0);
    this.lateral = new Float32Array(total);
    this.scale = new Float32Array(total);
    this.mode = new Uint8Array(total).fill(RIG.WALK);
    this.weight = new Float32Array(total);
    this.lastX = new Float32Array(total);
    this.lastZ = new Float32Array(total);
    let k = 0;
    groupSizes.forEach((size, g) => {
      const group: Group = {
        angle: (g / groupSizes.length) * Math.PI * 2 + this.rnd() * 0.3,
        dir: g % 2 === 0 ? 1 : -1,
        speed: 0.5 + this.rnd() * 0.3,
        pause: 0,
        next: 6 + this.rnd() * 20,
        members: [],
      };
      for (let m = 0; m < size; m++) {
        const kid = size === 3 && m === 2 && this.rnd() < 0.7;
        const list = kid && kids.length ? kids : adults;
        const mesh = list[Math.floor(this.rnd() * list.length)]!;
        const e = world.create();
        this.scale[k] = kid ? 0.56 + this.rnd() * 0.05 : 0.76 + this.rnd() * 0.06;
        this.lateral[k] = (m - (size - 1) / 2) * 0.46;
        addComponent(c.Transform, e, { x: 0, y: 0, z: 0, rotY: 0, scale: this.scale[k]! });
        addComponent(c.Renderable, e, { mesh, flags: 0b11, tint: rigTint(1) });
        addComponent(c.Sway, e, { amplitude: rigAmplitude(RIG.WALK, 0), frequency: 1, phase: this.rnd() * Math.PI * 2 });
        this.entities.push(e);
        group.members.push(k);
        k++;
      }
      this.groups.push(group);
    });
    this.place(0, true);
  }

  update(dt: number, _time: number, reducedMotion: boolean): void {
    for (const g of this.groups) {
      if (g.pause > 0) {
        g.pause -= dt;
      } else {
        g.next -= dt;
        if (g.next <= 0) {
          g.pause = 4 + this.rnd() * 5;
          g.next = 14 + this.rnd() * 22;
        }
        const r = this.path.radius(g.angle);
        g.angle += (g.dir * g.speed * dt) / Math.max(4, r);
      }
    }
    this.place(dt, false, reducedMotion);
  }

  /** Lay every member out beside the group's point on its lane; pose from real displacement (no treadmill). */
  private place(dt: number, first: boolean, reducedMotion = false): void {
    const T = this.c.Transform;
    const S = this.c.Sway;
    for (const g of this.groups) {
      const lane = g.dir > 0 ? -0.35 : 0.35;
      const r = this.path.radius(g.angle) + lane;
      const cx = Math.cos(g.angle) * r;
      const cz = Math.sin(g.angle) * r;
      // travel direction (tangent) and the outward normal
      const tx = -Math.sin(g.angle) * g.dir;
      const tz = Math.cos(g.angle) * g.dir;
      const nx = Math.cos(g.angle);
      const nz = Math.sin(g.angle);
      for (const k of g.members) {
        const e = entityIndex(this.entities[k]!);
        const x = cx + nx * this.lateral[k]!;
        const z = cz + nz * this.lateral[k]!;
        T.x[e] = x;
        T.z[e] = z;
        T.y[e] = this.ground(x, z);
        const moved = first ? 0 : Math.hypot(x - this.lastX[k]!, z - this.lastZ[k]!);
        this.lastX[k] = x;
        this.lastZ[k] = z;
        if (first) {
          T.rotY[e] = Math.atan2(tx, tz);
          continue;
        }
        // standing groups turn to the tree (or to each other) and chat; walkers face the way they go
        const want = g.pause > 0 ? Math.atan2(-x, -z) + this.lateral[k]! * 0.8 : Math.atan2(tx, tz);
        let d = want - T.rotY[e]!;
        d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
        T.rotY[e] = T.rotY[e]! + Math.sign(d) * Math.min(Math.abs(d), 3.5 * dt);
        const target: RigMode = g.pause > 0 ? (k % 3 === 0 ? RIG.WAVE : RIG.TALK) : RIG.WALK;
        if (this.mode[k] !== target) {
          this.weight[k] = Math.max(0, this.weight[k]! - dt * BLEND);
          if (this.weight[k]! <= 0.02) {
            this.mode[k] = target;
            this.weight[k] = 0;
          }
        } else if (target === RIG.WALK) {
          this.weight[k] = 0.55 * Math.min(1.2, moved / Math.max(1e-5, dt * 0.62));
        } else {
          this.weight[k] = Math.min(0.6, this.weight[k]! + dt * BLEND);
        }
        if (this.mode[k] === RIG.WALK && this.mode[k] !== target) this.weight[k] = Math.min(this.weight[k]!, 0.55 * Math.min(1.2, moved / Math.max(1e-5, dt * 0.62)));
        S.amplitude[e] = rigAmplitude(this.mode[k] as RigMode, this.weight[k]!);
        S.phase[e] = S.phase[e]! + (this.mode[k] === RIG.WALK ? (moved / Math.max(1e-4, 0.42 * this.scale[k]!)) * Math.PI : dt * (reducedMotion ? 0.8 : 2.2));
      }
    }
  }

  /** x/z pairs of everyone (for pigeons and anyone else avoiding people). */
  positions(out: Float32Array): number {
    const T = this.c.Transform;
    const n = Math.min(this.entities.length, out.length >> 1);
    for (let k = 0; k < n; k++) {
      const e = entityIndex(this.entities[k]!);
      out[k * 2] = T.x[e]!;
      out[k * 2 + 1] = T.z[e]!;
    }
    return n;
  }
}
