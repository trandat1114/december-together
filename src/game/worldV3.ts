import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData } from '../engine/renderer/meshBuilder';

const SAND = hexToRgb8('#D9B977');
const SAND_LIGHT = hexToRgb8('#F0D894');
const WATER = hexToRgb8('#4EA6B8');
const MALL = hexToRgb8('#B3C7D8');
const MALL_DARK = hexToRgb8('#5A6D83');
const GLASS = hexToRgb8('#B8E2E6');
const ROCK = hexToRgb8('#555A72');
const ROCK_LIGHT = hexToRgb8('#7D8295');
const ECO = hexToRgb8('#687E63');
const LEAF = hexToRgb8('#3C775E');
const TRUNK = hexToRgb8('#795548');
const ANIMAL = hexToRgb8('#A8664E');

function quad(b: MeshBuilder, a: readonly number[], c: readonly number[], d: readonly number[], e: readonly number[], color: readonly [number, number, number], cls: number): void {
  b.flatTri(a, c, d, color, cls);
  b.flatTri(a, d, e, color, cls);
}

function box(b: MeshBuilder, x: number, z: number, sx: number, sz: number, y0: number, y1: number, top: readonly [number, number, number], side: readonly [number, number, number], cls: number = MATERIAL.stone): void {
  const a = [x - sx, y0, z - sz];
  const c = [x + sx, y0, z - sz];
  const d = [x + sx, y0, z + sz];
  const e = [x - sx, y0, z + sz];
  const A = [x - sx, y1, z - sz];
  const C = [x + sx, y1, z - sz];
  const D = [x + sx, y1, z + sz];
  const E = [x - sx, y1, z + sz];
  quad(b, A, C, D, E, top, cls);
  quad(b, a, e, d, c, side, cls);
  quad(b, a, c, C, A, side, cls);
  quad(b, c, d, D, C, side, cls);
  quad(b, d, e, E, D, side, cls);
  quad(b, e, a, A, E, side, cls);
}

function cone(b: MeshBuilder, x: number, z: number, radius: number, y0: number, y1: number, sides: number, top: readonly [number, number, number], side: readonly [number, number, number], cls: number): void {
  const tip = [x, y1, z];
  for (let i = 0; i < sides; i += 1) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const p0 = [x + Math.cos(a0) * radius, y0, z + Math.sin(a0) * radius];
    const p1 = [x + Math.cos(a1) * radius, y0, z + Math.sin(a1) * radius];
    b.flatTri(p0, p1, tip, side, cls);
    b.flatTri([x, y0, z], p1, p0, top, cls);
  }
}

/** Three-storey miniature mall with an atrium, snow cap and a lit entrance band. */
export function buildMallMesh(): MeshData {
  const b = new MeshBuilder();
  box(b, 0, 0, 8.4, 5.2, 0.08, 4.2, MALL, MALL_DARK, MATERIAL.stone);
  box(b, 0, -5.1, 8.8, 0.25, 0.08, 1.0, MALL_DARK, MALL_DARK, MATERIAL.stone);
  box(b, 0, 0, 4.2, 5.35, 4.2, 4.48, SAND_LIGHT, SAND_LIGHT, MATERIAL.snow);
  for (const x of [-6.1, -3.2, 0, 3.2, 6.1]) {
    box(b, x, -5.38, 0.82, 0.08, 0.9, 2.5, GLASS, GLASS, MATERIAL.glass);
    box(b, x, -5.45, 0.36, 0.05, 2.75, 3.35, GLASS, GLASS, MATERIAL.glass);
  }
  box(b, 0, -5.55, 2.1, 0.1, 2.8, 3.55, SAND_LIGHT, MALL_DARK, MATERIAL.metal);
  return b.build();
}

/** Faceted reserve mountain with a dark road/train portal and snow-catching shoulders. */
export function buildEcoReserveMesh(): MeshData {
  const b = new MeshBuilder();
  cone(b, -6, 2, 8.5, 0.05, 10.5, 7, ROCK_LIGHT, ROCK, MATERIAL.stone);
  cone(b, 5, 3.5, 7.0, 0.05, 8.2, 7, ROCK_LIGHT, ROCK, MATERIAL.stone);
  cone(b, 0, -6.8, 5.8, 0.05, 6.5, 7, hexToRgb8('#9AA0B1'), ROCK, MATERIAL.snow);
  box(b, 0, -10.0, 2.1, 0.35, 0.12, 3.2, ROCK, ROCK, MATERIAL.stone);
  box(b, 0, -10.45, 1.45, 0.05, 0.72, 2.5, hexToRgb8('#242638'), hexToRgb8('#242638'), MATERIAL.default);
  for (const x of [-10, -3.5, 4.2, 10]) cone(b, x, 8.4, 1.0, 0.05, 4.5, 6, LEAF, LEAF, MATERIAL.pine);
  return b.build();
}

/** Warm climate bubble: sandy shore, lagoon and a compact palm grove. */
export function buildTropicalBiome(): MeshData {
  const b = new MeshBuilder();
  const rings = 32;
  for (let i = 0; i < rings; i += 1) {
    const a0 = (i / rings) * Math.PI * 2;
    const a1 = ((i + 1) / rings) * Math.PI * 2;
    const p0 = [Math.cos(a0) * 18, 0.12, Math.sin(a0) * 18];
    const p1 = [Math.cos(a1) * 18, 0.12, Math.sin(a1) * 18];
    quad(b, [0, 0.12, 0], p0, p1, [0, 0.12, 0], (i % 3 === 0 ? SAND_LIGHT : SAND), MATERIAL.stone);
  }
  for (let i = 0; i < 24; i += 1) {
    const a0 = (i / 24) * Math.PI * 2;
    const a1 = ((i + 1) / 24) * Math.PI * 2;
    quad(b, [0, 0.15, 0], [Math.cos(a0) * 7, 0.15, Math.sin(a0) * 7], [Math.cos(a1) * 7, 0.15, Math.sin(a1) * 7], [0, 0.15, 0], WATER, MATERIAL.ice);
  }
  for (const [x, z] of [[-10, -7], [9, -5], [-8, 8], [8, 9]] as [number, number][]) {
    box(b, x, z, 0.22, 0.22, 0.12, 3.3, TRUNK, TRUNK, MATERIAL.wood);
    cone(b, x, z, 1.6, 2.8, 4.3, 6, LEAF, LEAF, MATERIAL.pine);
  }
  return b.build();
}

/** Small shared wildlife silhouette for deer/fox/rabbit markers in the reserve. */
export function buildWildlifeMesh(): MeshData {
  const b = new MeshBuilder();
  box(b, 0, 0, 0.48, 0.82, 0.3, 0.95, ANIMAL, ANIMAL, MATERIAL.fabric);
  box(b, 0, -0.92, 0.32, 0.3, 0.45, 1.02, ANIMAL, ANIMAL, MATERIAL.fabric);
  for (const x of [-0.28, 0.28]) for (const z of [-0.55, 0.55]) box(b, x, z, 0.08, 0.08, 0, 0.35, ANIMAL, ANIMAL, MATERIAL.fabric);
  cone(b, 0, -1.25, 0.18, 0.78, 1.35, 5, ANIMAL, ANIMAL, MATERIAL.fabric);
  return b.build();
}
