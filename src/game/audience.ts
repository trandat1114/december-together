import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { mulberry32 } from '../engine/math/random';
import { RIG, rigAmplitude, rigTint, type RigMode } from './rig';

export interface Spectator {
  x: number;
  z: number;
  rotY: number;
  child: boolean;
  seed: number;
}

/** The carols run in a loop: a song, then applause. */
const SONG = 24;
const APPLAUSE = 3.5;
const BLEND = 2.5;

/**
 * The crowd at the carol stage (owner: "add a big crowd watching and listening"). Everyone stands facing the
 * singers and sways; during a song some hum along, kids wave or bounce, a few turn to chat; at the end of each carol
 * the whole crowd claps and cheers. Pose changes blend through zero weight (rig contract), so nothing pops.
 */
export class Audience {
  readonly entities: Entity[] = [];
  private readonly mode: Uint8Array;
  private readonly want: Uint8Array;
  private readonly weight: Float32Array;
  private readonly goal: Float32Array;
  private readonly timer: Float32Array;
  private readonly baseRot: Float32Array;
  private readonly kidFlags: boolean[];
  private readonly rnd: () => number;

  constructor(
    world: World,
    private readonly c: CoreComponents,
    adults: number[],
    kids: number[],
    spots: readonly Spectator[],
    ground: (x: number, z: number) => number,
    seed: number,
  ) {
    this.rnd = mulberry32(seed);
    const n = spots.length;
    this.mode = new Uint8Array(n).fill(RIG.WALK);
    this.want = new Uint8Array(n).fill(RIG.WALK);
    this.weight = new Float32Array(n);
    this.goal = new Float32Array(n);
    this.timer = new Float32Array(n);
    this.baseRot = new Float32Array(n);
    spots.forEach((s, i) => {
      const list = s.child && kids.length ? kids : adults;
      const mesh = list[(s.seed * 7 + 3) % list.length]!;
      const e = world.create();
      const scale = s.child ? 0.56 + this.rnd() * 0.05 : 0.77 + this.rnd() * 0.05;
      addComponent(c.Transform, e, { x: s.x, y: ground(s.x, s.z), z: s.z, rotY: s.rotY, scale });
      addComponent(c.Renderable, e, { mesh, flags: 0b11, tint: rigTint(1) });
      addComponent(c.Sway, e, { amplitude: rigAmplitude(RIG.WALK, 0), frequency: 1, phase: this.rnd() * Math.PI * 2 });
      this.entities.push(e);
      this.baseRot[i] = s.rotY;
      this.timer[i] = this.rnd() * 6;
    });
    this.kidFlags = spots.map((s) => s.child);
  }

  update(dt: number, time: number, reducedMotion: boolean): void {
    const T = this.c.Transform;
    const S = this.c.Sway;
    const cycle = time % (SONG + APPLAUSE);
    const applause = cycle > SONG;
    for (let i = 0; i < this.entities.length; i++) {
      const e = entityIndex(this.entities[i]!);
      this.timer[i] = this.timer[i]! - dt;
      if (applause) {
        // everyone claps / cheers, staggered by a beat
        if (cycle - SONG > (i % 5) * 0.12) this.choose(i, RIG.CHEER, 1);
      } else if (this.timer[i]! <= 0) {
        const r = this.rnd();
        const kid = this.kidFlags[i]!;
        if (kid) {
          if (r < 0.35) this.choose(i, RIG.WAVE, 0.8);
          else if (r < 0.55) this.choose(i, RIG.SING, 0.6);
          else this.choose(i, RIG.WALK, 0);
        } else if (r < 0.4) this.choose(i, RIG.SING, 0.45 + this.rnd() * 0.35);
        else if (r < 0.52) this.choose(i, RIG.TALK, 0.5);
        else if (r < 0.6) this.choose(i, RIG.WARM, 0.7);
        else this.choose(i, RIG.WALK, 0);
        this.timer[i] = 4 + this.rnd() * 7;
      }
      // blend: fade the current pose out before switching, then fade the new one in
      if (this.mode[i] !== this.want[i]) {
        this.weight[i] = Math.max(0, this.weight[i]! - dt * BLEND);
        if (this.weight[i]! <= 0.02) {
          this.mode[i] = this.want[i]!;
          this.weight[i] = 0;
        }
      } else {
        const g = this.goal[i]!;
        const w = this.weight[i]!;
        this.weight[i] = w + Math.sign(g - w) * Math.min(Math.abs(g - w), dt * BLEND);
      }
      S.amplitude[e] = rigAmplitude(this.mode[i] as RigMode, this.weight[i]!);
      S.phase[e] = S.phase[e]! + dt * (reducedMotion ? 0.8 : this.mode[i] === RIG.CHEER ? 5.5 : 2.3);
      // a gentle sway towards the music, and a glance at a neighbour while chatting
      const chat = this.mode[i] === RIG.TALK ? this.weight[i]! * 0.5 * (i % 2 === 0 ? 1 : -1) : 0;
      T.rotY[e] = this.baseRot[i]! + (reducedMotion ? 0 : Math.sin(time * 0.9 + i) * 0.05) + chat;
    }
  }

  private choose(i: number, mode: number, weight: number): void {
    this.want[i] = mode;
    this.goal[i] = weight;
  }
}
