import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { mulberry32 } from '../engine/math/random';
import { RIG, rigAmplitude, rigTint, type RigMode } from './rig';

export interface CircleSeat {
  x: number;
  z: number;
  rotY: number;
  /** world height of the seat surface */
  seatY: number;
}
export interface CircleStand {
  x: number;
  z: number;
  rotY: number;
}

/**
 * A group round the campfire on the picnic lawn (owner: "people sitting round a fire, singing"). Seated people on the
 * log benches warm their hands, sip and chat; two stand and sing with the group; a song ends now and then with a
 * cheer. Poses blend through zero weight; seated people never stand up (their legs stay folded on the log).
 */
export class CampfireCircle {
  readonly entities: Entity[] = [];
  private readonly seated: boolean[] = [];
  private readonly mode: Uint8Array;
  private readonly want: Uint8Array;
  private readonly weight: Float32Array;
  private readonly goal: Float32Array;
  private readonly timer: Float32Array;
  private readonly rnd: () => number;

  constructor(
    world: World,
    private readonly c: CoreComponents,
    adults: number[],
    kids: number[],
    seats: readonly CircleSeat[],
    stands: readonly CircleStand[],
    ground: (x: number, z: number) => number,
    seed: number,
  ) {
    this.rnd = mulberry32(seed);
    const n = seats.length + stands.length;
    this.mode = new Uint8Array(n);
    this.want = new Uint8Array(n);
    this.weight = new Float32Array(n);
    this.goal = new Float32Array(n);
    this.timer = new Float32Array(n);
    const add = (x: number, y: number, z: number, rotY: number, seated: boolean, kid: boolean): void => {
      const list = kid && kids.length ? kids : adults;
      const mesh = list[Math.floor(this.rnd() * list.length)]!;
      const scale = kid ? 0.56 + this.rnd() * 0.04 : 0.77 + this.rnd() * 0.05;
      const e = world.create();
      const yy = seated ? y - 0.42 * scale * 0.95 : y;
      addComponent(c.Transform, e, { x, y: yy, z, rotY, scale });
      addComponent(c.Renderable, e, { mesh, flags: 0b11, tint: rigTint(1) });
      addComponent(c.Sway, e, { amplitude: rigAmplitude(seated ? RIG.SIT : RIG.SING, seated ? 1 : 0.6), frequency: 1, phase: this.rnd() * Math.PI * 2 });
      const k = this.entities.length;
      this.entities.push(e);
      this.seated.push(seated);
      this.mode[k] = seated ? RIG.SIT : RIG.SING;
      this.want[k] = this.mode[k]!;
      this.weight[k] = seated ? 1 : 0.6;
      this.goal[k] = this.weight[k]!;
      this.timer[k] = this.rnd() * 6;
    };
    seats.forEach((s, k) => add(s.x, s.seatY, s.z, s.rotY, true, k % 4 === 3));
    stands.forEach((s) => add(s.x, ground(s.x, s.z), s.z, s.rotY, false, false));
  }

  update(dt: number, time: number, reducedMotion: boolean): void {
    const S = this.c.Sway;
    const cheer = time % 40 > 37;
    for (let k = 0; k < this.entities.length; k++) {
      const e = entityIndex(this.entities[k]!);
      this.timer[k] = this.timer[k]! - dt;
      if (this.seated[k]) {
        // seated: warm hands (sip), chat in between; legs stay folded (SIT weight 1 or sipping 2..3)
        if (this.timer[k]! <= 0) {
          this.goal[k] = this.rnd() < 0.45 ? 2 + 0.6 + this.rnd() * 0.4 : 1;
          this.timer[k] = 4 + this.rnd() * 6;
        }
        const g = this.goal[k]!;
        const w = this.weight[k]!;
        // between 1 (seated) and 2.x (seated, sipping) jump through the seated pose without standing up
        this.weight[k] = Math.abs(g - w) > 0.9 ? g : w + Math.sign(g - w) * Math.min(Math.abs(g - w), dt);
        S.amplitude[e] = rigAmplitude(RIG.SIT, this.weight[k]!);
        S.phase[e] = S.phase[e]! + dt * (reducedMotion ? 0.6 : 1.6);
        continue;
      }
      const target: RigMode = cheer ? RIG.CHEER : RIG.SING;
      if (this.mode[k] !== target) {
        this.weight[k] = Math.max(0, this.weight[k]! - dt * 3);
        if (this.weight[k]! <= 0.02) {
          this.mode[k] = target;
          this.weight[k] = 0;
        }
      } else this.weight[k] = Math.min(cheer ? 1 : 0.7, this.weight[k]! + dt * 3);
      S.amplitude[e] = rigAmplitude(this.mode[k] as RigMode, this.weight[k]!);
      S.phase[e] = S.phase[e]! + dt * (reducedMotion ? 0.8 : cheer ? 5 : 2.2);
    }
  }
}
