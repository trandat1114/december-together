import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../engine/ecs';
import { mulberry32 } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData } from '../engine/renderer/meshBuilder';

/** A small curled leaf, double-sided (autumn colours left on the deciduous trees). */
export function buildLeaf(): MeshData {
  const b = new MeshBuilder();
  const a = hexToRgb8('#C9772E');
  const c = hexToRgb8('#D9A23A');
  const base = [0, 0, -0.06];
  const tip = [0, 0.012, 0.075];
  const l = [-0.045, 0.012, 0.0];
  const r = [0.045, 0.004, 0.0];
  b.flatTri(base, l, tip, a, MATERIAL.default);
  b.flatTri(base, tip, l, a, MATERIAL.default);
  b.flatTri(base, tip, r, c, MATERIAL.default);
  b.flatTri(base, r, tip, c, MATERIAL.default);
  return b.build();
}

interface Leaf {
  e: Entity;
  on: boolean;
  x: number;
  y: number;
  z: number;
  vy: number;
  phase: number;
  spin: number;
  ground: number;
  rest: number;
}

/**
 * Now and then a leaf lets go of a tree near the view and flutters down, swaying and spinning, rests on the snow for a
 * moment and fades (owner: "sometimes leaves fall from the trees"). A small pool of entities; trees near the camera
 * focus are preferred so the effect is seen.
 */
export class LeafFall {
  private readonly leaves: Leaf[] = [];
  private readonly rnd: () => number;
  private timer = 0;

  constructor(
    world: World,
    private readonly c: CoreComponents,
    mesh: number,
    private readonly trees: readonly [number, number, number][],
    private readonly ground: (x: number, z: number) => number,
    private readonly focus: () => [number, number],
    seed: number,
    count = 48,
  ) {
    this.rnd = mulberry32(seed);
    for (let i = 0; i < count; i++) {
      const e = world.create();
      addComponent(c.Transform, e, { x: 0, y: -100, z: 0, rotY: 0, scale: 1 });
      addComponent(c.Renderable, e, { mesh, flags: 0, tint: 0xffffffff });
      this.leaves.push({ e, on: false, x: 0, y: 0, z: 0, vy: 0, phase: 0, spin: 0, ground: 0, rest: 0 });
    }
  }

  update(dt: number, time: number, wind: [number, number], reducedMotion: boolean): void {
    if (!this.trees.length) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = reducedMotion ? 1.6 : 0.35 + this.rnd() * 0.5;
      const free = this.leaves.find((l) => !l.on);
      const [fx, fz] = this.focus();
      // a tree near the view (a few random picks, keep the closest)
      let best: [number, number, number] | null = null;
      let bd = Infinity;
      for (let k = 0; k < 6; k++) {
        const t = this.trees[Math.floor(this.rnd() * this.trees.length)]!;
        const d = Math.hypot(t[0] - fx, t[2] - fz);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      if (free && best && bd < 45) {
        free.on = true;
        free.x = best[0] + (this.rnd() - 0.5) * 1.2;
        free.z = best[2] + (this.rnd() - 0.5) * 1.2;
        free.y = best[1] * (0.7 + this.rnd() * 0.3);
        free.vy = 0.35 + this.rnd() * 0.3;
        free.phase = this.rnd() * Math.PI * 2;
        free.spin = (this.rnd() - 0.5) * 4;
        free.ground = this.ground(free.x, free.z) + 0.02;
        free.rest = 0;
      }
    }
    const T = this.c.Transform;
    for (const l of this.leaves) {
      if (!l.on) continue;
      const i = entityIndex(l.e);
      if (l.y > l.ground) {
        const sway = Math.sin(time * 2.1 + l.phase);
        l.x += (sway * 0.45 + wind[0] * 0.35) * dt;
        l.z += (Math.cos(time * 1.7 + l.phase) * 0.3 + wind[1] * 0.35) * dt;
        l.y = Math.max(l.ground, l.y - l.vy * dt * (0.7 + 0.3 * Math.abs(sway)));
        T.rotY[i] = T.rotY[i]! + l.spin * dt;
        T.scale[i] = 1;
      } else {
        l.rest += dt;
        T.scale[i] = Math.max(0, 1 - Math.max(0, l.rest - 3) / 1.5);
        if (l.rest > 4.5) {
          l.on = false;
          this.c.Renderable.flags[i] = 0;
          continue;
        }
      }
      T.x[i] = l.x;
      T.y[i] = l.y;
      T.z[i] = l.z;
      this.c.Renderable.flags[i] = 0b11;
    }
  }
}
