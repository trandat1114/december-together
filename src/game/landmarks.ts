import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';
import { beam, box, bulb, face, glow, hash, lathe, obox, quad, stringLights } from './meshKit';

/**
 * Signature landmarks for the world-v3 islands (owner: "make the map the best"): each island gets one silhouette and
 * one night-light signature that reads from the whole-world view.
 * - Mall: a Christmas Ferris wheel (frame, a wheel that spins in the vertex shader, cabins hung by the CPU) and a
 *   tunnel of light arches.
 * - Tropical: tiki torches, a sandcastle, sea turtles; the lagoon itself is bioluminescent water (terrain).
 * - Eco reserve: a ranger lookout tower with a lit cabin.
 * - Sky: hot-air balloons drifting between the islands with glowing burners.
 * Palette tokens follow ART_BIBLE §4.
 */
const C = {
  cream: hexToRgb8('#F4E9D6'),
  frame: hexToRgb8('#E6DDCB'),
  frameDark: hexToRgb8('#B9AE9C'),
  cranberry: hexToRgb8('#A54B46'),
  cranberryDark: hexToRgb8('#7E3532'),
  pine: hexToRgb8('#426A54'),
  pineDark: hexToRgb8('#23453D'),
  wood: hexToRgb8('#98765B'),
  woodDark: hexToRgb8('#604439'),
  brass: hexToRgb8('#BA9459'),
  amber: hexToRgb8('#F6B85D'),
  candle: hexToRgb8('#FFE1A2'),
  snow: hexToRgb8('#E4ECF4'),
  stone: hexToRgb8('#9C98A8'),
  stoneDark: hexToRgb8('#7C788C'),
  glassDark: hexToRgb8('#3A3550'),
  bamboo: hexToRgb8('#C29A5C'),
  bambooDark: hexToRgb8('#8A6A3E'),
  flame: hexToRgb8('#FFB060'),
  flameCore: hexToRgb8('#FFE6A8'),
  sand: hexToRgb8('#E8D2A0'),
  sandDark: hexToRgb8('#CDB27C'),
  shell: hexToRgb8('#8A7A44'),
  shellDark: hexToRgb8('#5E5230'),
  skin: hexToRgb8('#B8C49A'),
  red: hexToRgb8('#C8403A'),
  gold: hexToRgb8('#E8B85A'),
  green: hexToRgb8('#4E9A68'),
  blue: hexToRgb8('#4F78B8'),
};
const FESTIVE: Rgb8[] = [C.candle, C.amber, hexToRgb8('#FF7A6A'), C.candle, hexToRgb8('#8FE0A8'), C.amber];

// --------------------------------------------------------------------------------------------- Ferris wheel

/** Ferris wheel geometry shared by the meshes and the cabin placement (local units, before instance scale). */
export const FERRIS = {
  /** hub height above the ground */
  hubY: 6.8,
  /** radius of the cabin pivots */
  radius: 5.0,
  cabins: 12,
  /** half width of the wheel across its plane (local z) */
  halfWidth: 0.6,
  /** rad/s; must match SPIN_RATE in mesh.wgsl */
  spinRate: 0.16,
} as const;

/** Local position of cabin k's pivot at wheel angle `a` (the wheel turns about local z through the hub). */
export function ferrisCabinPivot(k: number, time: number, phase = 0): [number, number] {
  const a = (k / FERRIS.cabins) * Math.PI * 2 + time * FERRIS.spinRate + phase;
  return [Math.cos(a) * FERRIS.radius, FERRIS.hubY + Math.sin(a) * FERRIS.radius];
}

/** The standing frame: a boarding deck with steps, two splayed A-frames, braces, the axle and a ticket booth. */
export function buildFerrisFrame(): MeshData {
  const b = new MeshBuilder();
  const H = FERRIS.hubY;
  // deck and steps
  box(b, -4.2, -0.1, -2.1, 4.2, 0.28, 2.1, C.stoneDark, MATERIAL.stone, undefined, C.stone);
  box(b, -1.4, 0.28, 1.0, 1.4, 0.5, 2.0, C.woodDark, MATERIAL.wood, undefined, C.wood);
  for (let s = 0; s < 2; s += 1) box(b, -1.1, 0.28 - s * 0.14, 2.0 + s * 0.3, 1.1, 0.42 - s * 0.14, 2.3 + s * 0.3, C.stone, MATERIAL.stone);
  box(b, -4.3, 0.28, -2.2, 4.3, 0.36, 2.2, C.snow, MATERIAL.snow);
  // A-frames on both sides of the wheel, splayed out for stability
  for (const sz of [-1, 1]) {
    const hz = sz * (FERRIS.halfWidth + 0.35);
    const fz = sz * (FERRIS.halfWidth + 1.25);
    for (const sx of [-1, 1]) {
      beam(b, [sx * 3.4, 0.3, fz], [0, H, hz], 0.12, C.frame, MATERIAL.metal, 6);
      beam(b, [sx * 2.9, 0.3, fz], [sx * 0.2, H - 0.3, hz], 0.06, C.frameDark, MATERIAL.metal, 4);
    }
    // braces across each A-frame
    for (const t of [0.3, 0.6]) {
      const y = 0.3 + (H - 0.3) * t;
      const x = 3.4 * (1 - t);
      const z = fz + (hz - fz) * t;
      beam(b, [-x, y, z], [x, y, z], 0.06, C.frameDark, MATERIAL.metal, 4);
    }
    beam(b, [-3.4, 0.3, fz], [3.4, 0.3, fz], 0.09, C.frameDark, MATERIAL.metal, 4);
  }
  // diagonal braces between the two A-frames
  for (const sx of [-1, 1]) beam(b, [sx * 3.4, 0.3, -(FERRIS.halfWidth + 1.25)], [sx * 1.7, H * 0.5, FERRIS.halfWidth + 0.8], 0.05, C.frameDark, MATERIAL.metal, 4);
  // axle with brass caps and warm hub lamps
  beam(b, [0, H, -(FERRIS.halfWidth + 0.55)], [0, H, FERRIS.halfWidth + 0.55], 0.16, C.brass, MATERIAL.metal, 8);
  for (const sz of [-1, 1]) bulb(b, 0, H, sz * (FERRIS.halfWidth + 0.62), 0.16, C.candle, 6);
  // ticket booth beside the steps: candy-striped kiosk with a lit window
  const bx = 2.7;
  const bz = 1.3;
  obox(b, bx, bz, 1, 0, 0.55, 0.45, 0.28, 1.6, C.cream, C.cranberry, MATERIAL.wood);
  quad(b, [bx - 0.35, 0.95, bz + 0.46], [bx + 0.35, 0.95, bz + 0.46], [bx + 0.35, 1.4, bz + 0.46], [bx - 0.35, 1.4, bz + 0.46], C.candle, MATERIAL.glass, [0, 0, 1], glow(C.candle, 2.2));
  const roof = [[bx - 0.7, 1.6, bz - 0.6], [bx + 0.7, 1.6, bz - 0.6], [bx + 0.7, 1.6, bz + 0.6], [bx - 0.7, 1.6, bz + 0.6]];
  for (let k = 0; k < 4; k += 1) face(b, roof[k]!, roof[(k + 1) % 4]!, [bx, 2.05, bz], k % 2 ? C.snow : C.cream, MATERIAL.snow, [roof[k]![0]! - bx, 0.6, roof[k]![2]! - bz]);
  // string lights from the booth to the frame foot
  stringLights(b, [bx + 0.4, 1.6, bz + 0.5], [3.4, 1.8, FERRIS.halfWidth + 1.25], 0.25, 7, FESTIVE, C.woodDark, 3);
  return b.build();
}

/**
 * The turning wheel (material class 13 spins it about local z through the origin = the hub): twin rims with a truss,
 * spokes, cabin cross-bars and rim bulbs. Place it at the hub height; its instance phase offsets the angle.
 */
export function buildFerrisWheel(): MeshData {
  const b = new MeshBuilder();
  const S = MATERIAL.spinZ;
  const R = FERRIS.radius;
  const n = 36;
  const P = (a: number, r: number, z: number): number[] => [Math.cos(a) * r, Math.sin(a) * r, z];
  for (const sz of [-1, 1]) {
    const z = sz * FERRIS.halfWidth;
    for (let k = 0; k < n; k += 1) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      beam(b, P(a0, R + 0.25, z), P(a1, R + 0.25, z), 0.08, C.frame, S, 4, false);
      beam(b, P(a0, R * 0.82, z), P(a1, R * 0.82, z), 0.055, C.frame, S, 4, false);
      // zigzag truss between the rims
      beam(b, P(a0, R * 0.82, z), P(a1, R + 0.25, z), 0.035, C.frameDark, S, 3, false);
      // bulbs along the outer rim: warm white with a red one every few
      bulb(b, ...(P(a0 + Math.PI / n, R + 0.42, z) as [number, number, number]), 0.11, k % 4 === 0 ? hexToRgb8('#FF8070') : C.candle, 5, S);
    }
    for (let k = 0; k < FERRIS.cabins; k += 1) {
      const a = (k / FERRIS.cabins) * Math.PI * 2;
      beam(b, [0, 0, z * 0.6], P(a, R + 0.25, z), 0.06, C.frame, S, 4, false);
      // a bulb halfway along each spoke
      bulb(b, ...(P(a, R * 0.5, z + sz * 0.05) as [number, number, number]), 0.08, C.amber, 4, S);
    }
  }
  // hub drum
  beam(b, [0, 0, -FERRIS.halfWidth - 0.1], [0, 0, FERRIS.halfWidth + 0.1], 0.42, C.brass, S, 10);
  // cabin cross-bars between the two rims (the cabins hang from these)
  for (let k = 0; k < FERRIS.cabins; k += 1) {
    const a = (k / FERRIS.cabins) * Math.PI * 2;
    beam(b, P(a, R, -FERRIS.halfWidth), P(a, R, FERRIS.halfWidth), 0.05, C.frameDark, S, 4);
  }
  return b.build();
}

/** A gondola that hangs from its pivot (local origin at the pivot): hanger, cabin with lit windows, snowy roof. */
export function buildFerrisCabin(): MeshData {
  const b = new MeshBuilder();
  beam(b, [0, 0, 0], [0, -0.42, 0], 0.035, C.frameDark, MATERIAL.metal, 4);
  // body is white so the instance tint colours it (windows stay warm: emissive is not tinted)
  obox(b, 0, 0, 1, 0, 0.42, 0.36, -1.3, -0.62, C.cream, C.cream, MATERIAL.wood);
  obox(b, 0, 0, 1, 0, 0.45, 0.39, -1.36, -1.28, C.frameDark, C.frameDark, MATERIAL.metal);
  for (const [nx, nz, hl] of [[0, 1, 0.3], [0, -1, 0.3], [1, 0, 0.24], [-1, 0, 0.24]] as const) {
    const ox = nx * 0.425;
    const oz = nz * 0.365;
    const ax = -nz;
    const az = nx;
    quad(b, [ox - ax * hl, -1.18, oz - az * hl], [ox + ax * hl, -1.18, oz + az * hl], [ox + ax * hl, -0.78, oz + az * hl], [ox - ax * hl, -0.78, oz - az * hl], C.candle, MATERIAL.glass, [nx, 0, nz], glow(C.candle, 2.4));
  }
  const roof = [[-0.5, -0.62, -0.44], [0.5, -0.62, -0.44], [0.5, -0.62, 0.44], [-0.5, -0.62, 0.44]];
  for (let k = 0; k < 4; k += 1) face(b, roof[k]!, roof[(k + 1) % 4]!, [0, -0.38, 0], k % 2 ? C.snow : C.cream, MATERIAL.snow, [roof[k]![0]!, 0.6, roof[k]![2]!]);
  return b.build();
}

/** Cabin tints (multiply the cream body): cranberry, pine, gold, sky blue, rose. */
export const CABIN_TINTS = [0xff8a8ad0, 0xff9ec49a, 0xff7ad8f0, 0xffe8b88c, 0xffb4a0f0, 0xffffffff];

// --------------------------------------------------------------------------------------------- light tunnel

/** A walk-through tunnel of light arches along local x (length), each arch a hoop of twinkling bulbs. */
export function buildLightTunnel(length: number, arches: number, width = 2.6, height = 2.5): MeshData {
  const b = new MeshBuilder();
  const hw = width / 2;
  for (let k = 0; k < arches; k += 1) {
    const x = -length / 2 + (length * k) / Math.max(1, arches - 1);
    const seg = 10;
    const pt = (s: number): number[] => {
      const a = Math.PI * (s / seg);
      return [x, Math.sin(a) * (height - 0.9) + 0.9 * Math.min(1, Math.sin(a) * 3), Math.cos(a) * hw];
    };
    beam(b, [x, 0, hw], [x, 0.9, hw], 0.04, C.frameDark, MATERIAL.metal, 4, false);
    beam(b, [x, 0, -hw], [x, 0.9, -hw], 0.04, C.frameDark, MATERIAL.metal, 4, false);
    for (let s = 0; s < seg; s += 1) beam(b, pt(s), pt(s + 1), 0.03, C.frameDark, MATERIAL.metal, 3, false);
    for (let s = 0; s <= seg * 2; s += 1) {
      const p = pt(s / 2);
      bulb(b, p[0]!, p[1]! - 0.02, p[2]!, 0.085, FESTIVE[(s + k) % FESTIVE.length]!, 5.5);
    }
    for (const sz of [-1, 1]) for (let y = 0.2; y < 0.9; y += 0.25) bulb(b, x, y, sz * hw, 0.055, FESTIVE[Math.round(y * 8 + k) % FESTIVE.length]!, 4);
  }
  // garlands along the top between arches
  for (let k = 0; k < arches - 1; k += 1) {
    const x0 = -length / 2 + (length * k) / Math.max(1, arches - 1);
    const x1 = -length / 2 + (length * (k + 1)) / Math.max(1, arches - 1);
    stringLights(b, [x0, height, 0], [x1, height, 0], 0.18, 5, FESTIVE, C.pineDark, 3.5);
  }
  return b.build();
}

// --------------------------------------------------------------------------------------------- tropical props

/** A bamboo tiki torch with a woven cup and a flickering flame (flame top at y ≈ 2.05). */
export function buildTikiTorch(): MeshData {
  const b = new MeshBuilder();
  beam(b, [0, 0, 0], [0, 1.7, 0], 0.045, C.bamboo, MATERIAL.wood, 6);
  for (const y of [0.4, 0.85, 1.3]) beam(b, [0, y, 0], [0, y + 0.05, 0], 0.055, C.bambooDark, MATERIAL.wood, 6);
  lathe(b, 0, 0, [[0.05, 1.66], [0.12, 1.75], [0.15, 1.9], [0.12, 1.93]], 8, (k) => (k % 2 ? C.bambooDark : C.bamboo), MATERIAL.wood);
  const fl = glow(C.flame, 7);
  const fc = glow(C.flameCore, 9);
  const flame: [number, number][] = [[0.1, 1.9], [0.12, 2.0], [0.07, 2.15], [0.0001, 2.32]];
  lathe(b, 0, 0, flame, 6, () => C.flame, MATERIAL.flame, () => fl);
  lathe(b, 0, 0, [[0.05, 1.92], [0.05, 2.02], [0.0001, 2.14]], 5, () => C.flameCore, MATERIAL.flame, () => fc);
  return b.build();
}

/** A sandcastle: a keep with crenellations, four corner towers, a gate and a little flag. */
export function buildSandcastle(): MeshData {
  const b = new MeshBuilder();
  box(b, -0.7, 0, -0.7, 0.7, 0.35, 0.7, C.sandDark, MATERIAL.stone, undefined, C.sand);
  box(b, -0.42, 0.35, -0.42, 0.42, 0.78, 0.42, C.sand, MATERIAL.stone);
  for (let k = 0; k < 8; k += 1) {
    const u = -0.36 + (k % 4) * 0.24;
    const side = k < 4 ? 1 : -1;
    box(b, u - 0.05, 0.78, side * 0.42 - 0.05, u + 0.05, 0.88, side * 0.42 + 0.05, C.sand, MATERIAL.stone);
    box(b, side * 0.42 - 0.05, 0.78, u - 0.05, side * 0.42 + 0.05, 0.88, u + 0.05, C.sand, MATERIAL.stone);
  }
  for (const [x, z] of [[-0.62, -0.62], [0.62, -0.62], [0.62, 0.62], [-0.62, 0.62]] as const) {
    lathe(b, x, z, [[0.2, 0.3], [0.17, 0.62], [0.2, 0.66], [0.0001, 0.86]], 7, (k) => (k % 2 ? C.sand : C.sandDark), MATERIAL.stone);
  }
  quad(b, [-0.14, 0.0, 0.71], [0.14, 0.0, 0.71], [0.14, 0.26, 0.71], [-0.14, 0.26, 0.71], hexToRgb8('#6E5A44'), MATERIAL.stone, [0, 0, 1]);
  beam(b, [0, 0.78, 0], [0, 1.25, 0], 0.012, C.woodDark, MATERIAL.wood, 3);
  face(b, [0, 1.25, 0], [0, 1.1, 0], [0.24, 1.18, 0.02], C.red, MATERIAL.fabric, [0, 0, 1]);
  return b.build();
}

/** A sea turtle (shell dome, head, four flippers); local +z is its front. */
export function buildTurtle(): MeshData {
  const b = new MeshBuilder();
  lathe(b, 0, 0, [[0.38, 0.05], [0.36, 0.13], [0.26, 0.24], [0.0001, 0.29]], 9, (k, j) => ((k + j) % 2 ? C.shell : C.shellDark), MATERIAL.default);
  beam(b, [0, 0.1, 0.3], [0, 0.13, 0.52], 0.07, C.skin, MATERIAL.default, 5);
  lathe(b, 0, 0, [[0.4, 0.04], [0.4, 0.07], [0.37, 0.09]], 9, () => C.skin, MATERIAL.default);
  lathe(b, 0, 0.56, [[0.09, 0.08], [0.1, 0.14], [0.0001, 0.2]], 6, () => C.skin, MATERIAL.default);
  for (const [sx, sz, len] of [[1, 0.18, 0.42], [-1, 0.18, 0.42], [1, -0.24, 0.24], [-1, -0.24, 0.24]] as const) {
    face(b, [sx * 0.3, 0.09, sz + 0.1], [sx * 0.3, 0.09, sz - 0.1], [sx * (0.3 + len), 0.06, sz - 0.16], C.skin, MATERIAL.default, [0, 1, 0]);
  }
  return b.build();
}

// --------------------------------------------------------------------------------------------- eco reserve

/** A ranger lookout: four splayed legs with braces, a ladder, a lit cabin and a snowy pyramid roof (top ≈ 7). */
export function buildLookoutTower(): MeshData {
  const b = new MeshBuilder();
  const top = 4.6;
  const feet = 1.25;
  const head = 0.85;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) beam(b, [sx * feet, 0, sz * feet], [sx * head, top, sz * head], 0.09, C.woodDark, MATERIAL.wood, 4);
  for (const t of [0.25, 0.55, 0.85]) {
    const y = top * t;
    const r = feet + (head - feet) * t;
    for (let k = 0; k < 4; k += 1) {
      const a = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k]!;
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]][(k + 1) % 4]!;
      beam(b, [a[0]! * r, y, a[1]! * r], [c[0]! * r, y, c[1]! * r], 0.05, C.wood, MATERIAL.wood, 4, false);
    }
  }
  // ladder up the front
  beam(b, [-0.18, 0, feet + 0.1], [-0.18, top, head + 0.1], 0.03, C.wood, MATERIAL.wood, 4);
  beam(b, [0.18, 0, feet + 0.1], [0.18, top, head + 0.1], 0.03, C.wood, MATERIAL.wood, 4);
  for (let y = 0.3; y < top; y += 0.35) {
    const z = feet + 0.1 + ((head - feet) * y) / top;
    beam(b, [-0.18, y, z], [0.18, y, z], 0.02, C.wood, MATERIAL.wood, 3, false);
  }
  // deck, cabin, windows, roof
  box(b, -1.15, top, -1.15, 1.15, top + 0.15, 1.15, C.woodDark, MATERIAL.wood, undefined, C.wood);
  box(b, -0.85, top + 0.15, -0.85, 0.85, top + 0.75, 0.85, C.woodDark, MATERIAL.wood, undefined, C.wood);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
    const ox = nx * 0.86;
    const oz = nz * 0.86;
    const ax = -nz;
    const az = nx;
    quad(b, [ox - ax * 0.6, top + 0.75, oz - az * 0.6], [ox + ax * 0.6, top + 0.75, oz + az * 0.6], [ox + ax * 0.6, top + 1.35, oz + az * 0.6], [ox - ax * 0.6, top + 1.35, oz - az * 0.6], C.candle, MATERIAL.glass, [nx, 0, nz], glow(C.candle, 2.6));
  }
  for (const [x, z] of [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85]] as const) beam(b, [x, top + 0.15, z], [x, top + 1.45, z], 0.06, C.woodDark, MATERIAL.wood, 4);
  const eave = [[-1.3, top + 1.45, -1.3], [1.3, top + 1.45, -1.3], [1.3, top + 1.45, 1.3], [-1.3, top + 1.45, 1.3]];
  for (let k = 0; k < 4; k += 1) {
    face(b, eave[k]!, eave[(k + 1) % 4]!, [0, top + 2.5, 0], k % 2 ? C.snow : hexToRgb8('#D3DEEA'), MATERIAL.snow, [eave[k]![0]!, 0.8, eave[k]![2]!]);
    face(b, eave[k]!, eave[(k + 1) % 4]!, [0, top + 1.3, 0], C.woodDark, MATERIAL.wood, [0, -1, 0]);
  }
  return b.build();
}

/** A carved wooden reserve sign on two posts. */
export function buildReserveSign(): MeshData {
  const b = new MeshBuilder();
  for (const sx of [-1, 1]) beam(b, [sx * 0.55, 0, 0], [sx * 0.55, 1.25, 0], 0.05, C.woodDark, MATERIAL.wood, 4);
  obox(b, 0, 0, 1, 0, 0.7, 0.05, 0.7, 1.15, C.snow, C.wood, MATERIAL.wood);
  quad(b, [-0.5, 0.82, 0.056], [0.5, 0.82, 0.056], [0.5, 1.03, 0.056], [-0.5, 1.03, 0.056], C.pine, MATERIAL.wood, [0, 0, 1]);
  // a carved deer-and-pine motif in cream
  face(b, [-0.35, 0.86, 0.06], [-0.22, 0.86, 0.06], [-0.285, 1.0, 0.06], C.cream, MATERIAL.wood, [0, 0, 1]);
  for (let k = 0; k < 3; k += 1) box(b, -0.1 + k * 0.16, 0.9, 0.055, -0.02 + k * 0.16, 0.96, 0.065, C.cream, MATERIAL.wood);
  return b.build();
}

// --------------------------------------------------------------------------------------------- balloons

/** Envelope palettes: [gore A, gore B, band]. */
export const BALLOON_PALETTES: [string, string, string][] = [
  ['#A54B46', '#F4E9D6', '#BA9459'],
  ['#426A54', '#F4E9D6', '#A54B46'],
  ['#D9A441', '#7E3532', '#F4E9D6'],
  ['#5B6FA8', '#E8D9C0', '#D9A441'],
];

/**
 * A hot-air balloon: a 12-gore envelope (lower panels glow faintly, lit from the burner inside), a wicker basket on
 * ropes and a burner flame. Origin at the basket floor.
 */
export function buildBalloon(palette: [string, string, string]): MeshData {
  const b = new MeshBuilder();
  const [ga, gb, band] = palette.map(hexToRgb8) as [Rgb8, Rgb8, Rgb8];
  const prof: [number, number][] = [[0.42, 1.7], [0.9, 2.05], [1.55, 2.65], [1.95, 3.35], [2.08, 4.05], [1.96, 4.75], [1.6, 5.35], [1.0, 5.82], [0.0001, 6.02]];
  const warm = hexToRgb8('#FFB070');
  lathe(b, 0, 0, prof, 14, (k, j) => (j === 4 ? band : k % 2 ? ga : gb), MATERIAL.fabric, (_k, j) => (j < 3 ? glow(warm, 0.55 - j * 0.15) : undefined));
  // basket
  obox(b, 0, 0, 1, 0, 0.42, 0.42, 0, 0.62, C.wood, C.woodDark, MATERIAL.wood);
  obox(b, 0, 0, 1, 0, 0.46, 0.46, 0.55, 0.66, C.woodDark, C.woodDark, MATERIAL.wood);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) beam(b, [sx * 0.4, 0.62, sz * 0.4], [sx * 0.42 * 0.72, 1.72, sz * 0.42 * 0.72], 0.012, C.woodDark, MATERIAL.wood, 3, false);
  // burner frame and flame
  obox(b, 0, 0, 1, 0, 0.16, 0.16, 1.05, 1.15, C.frameDark, C.frameDark, MATERIAL.metal);
  lathe(b, 0, 0, [[0.1, 1.15], [0.12, 1.3], [0.06, 1.5], [0.0001, 1.66]], 6, () => C.flame, MATERIAL.flame, () => glow(C.flame, 8));
  return b.build();
}

/** Sky lanterns: a glowing paper lantern (open at the bottom), origin at its base. */
export function buildSkyLantern(): MeshData {
  const b = new MeshBuilder();
  const paper = hexToRgb8('#FFD7A0');
  lathe(b, 0, 0, [[0.16, 0], [0.22, 0.18], [0.24, 0.4], [0.2, 0.52], [0.0001, 0.56]], 6, () => paper, MATERIAL.glass, (_k, j) => glow(paper, 3.2 - j * 0.4));
  return b.build();
}

export { hash };
