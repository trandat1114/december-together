import { mulberry32 } from '../engine/math/random';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';

/**
 * Orderly street plan (owner feedback: tidy, planned streets like a well-kept farm town):
 * a paved town square, a ring road with curbs and sidewalks, zebra crosswalks and plowed snowbanks.
 */
export interface StreetPlan {
  /** half size of the paved square around the hero tree */
  plaza: number;
  /** centre line half size of the square ring road */
  ring: number;
  roadWidth: number;
  sidewalk: number;
  /** ring sides that get a sidewalk on the outer (building) side */
  outerWalks: ('n' | 's' | 'e' | 'w')[];
  crosswalks: ('n' | 's' | 'e' | 'w')[];
  cornerRadius: number;
}

const COBBLE: Rgb8[] = [hexToRgb8('#77728A'), hexToRgb8('#807A90'), hexToRgb8('#716D86'), hexToRgb8('#878196')];
const TILE: Rgb8[] = [hexToRgb8('#AEA8BC'), hexToRgb8('#A39DB2'), hexToRgb8('#B6B0C2')];
const SNOW_DUST = hexToRgb8('#DDE6F0');
const TRACK = hexToRgb8('#615D72');

/** Blend a paving colour towards snow (patchy dusting). */
function dust(c: Rgb8, k: number): Rgb8 {
  return [0, 1, 2].map((i) => Math.round(c[i]! + (SNOW_DUST[i]! - c[i]!) * k)) as unknown as Rgb8;
}
const TILE_RING = hexToRgb8('#B9A58E');
const WALK = hexToRgb8('#A7A2B3');
const CURB = hexToRgb8('#C9C4D1');
const STRIPE = hexToRgb8('#EDE6D6');
const BANK = hexToRgb8('#DCE7F1');

export class Streets {
  constructor(readonly plan: StreetPlan) {}

  /** True when (x, z) is on road, sidewalk or plaza paving (no trees/props there). */
  paved(x: number, z: number, margin = 0): boolean {
    const p = this.plan;
    const ax = Math.abs(x);
    const az = Math.abs(z);
    if (ax <= p.plaza + margin && az <= p.plaza + margin) return true;
    const outer = p.ring + p.roadWidth / 2 + margin;
    const inner = p.ring - p.roadWidth / 2 - margin;
    const m = Math.max(ax, az);
    if (m <= outer && m >= inner) return true;
    const walkOuter = outer + p.sidewalk;
    if (m > outer && m <= walkOuter) {
      if (z < 0 && az >= ax && p.outerWalks.includes('n')) return true;
      if (z > 0 && az >= ax && p.outerWalks.includes('s')) return true;
      if (x > 0 && ax > az && p.outerWalks.includes('e')) return true;
      if (x < 0 && ax > az && p.outerWalks.includes('w')) return true;
    }
    return false;
  }

  /** Closed centre-line loop of the ring road with rounded corners (for vehicles). */
  roadLoop(samplesPerCorner = 6): [number, number][] {
    const { ring: R, cornerRadius: c } = this.plan;
    const out: [number, number][] = [];
    // clockwise seen from above starting at the north-west corner going east along z = -R
    const corners: [number, number, number][] = [
      [R - c, -R + c, -Math.PI / 2],
      [R - c, R - c, 0],
      [-R + c, R - c, Math.PI / 2],
      [-R + c, -R + c, Math.PI],
    ];
    for (const [cx, cz, a0] of corners) {
      for (let i = 0; i <= samplesPerCorner; i++) {
        const a = a0 + (i / samplesPerCorner) * (Math.PI / 2);
        out.push([cx + Math.cos(a) * c, cz + Math.sin(a) * c]);
      }
    }
    return out;
  }

  /** Crosswalk segments across the ring road (a = plaza side, b = outer side). */
  crosswalkSegments(): { a: [number, number]; b: [number, number]; width: number }[] {
    const p = this.plan;
    const i = p.ring - p.roadWidth / 2;
    const o = p.ring + p.roadWidth / 2;
    const map: Record<string, { a: [number, number]; b: [number, number] }> = {
      n: { a: [0, -i], b: [0, -o] },
      s: { a: [0, i], b: [0, o] },
      e: { a: [i, 0], b: [o, 0] },
      w: { a: [-i, 0], b: [-o, 0] },
    };
    return p.crosswalks.map((k) => ({ ...map[k]!, width: 1.4 }));
  }

  build(): MeshData {
    const b = new MeshBuilder();
    const p = this.plan;
    const rnd = mulberry32(4242);
    const up = [0, 1, 0];
    const quad = (x0: number, z0: number, x1: number, z1: number, y: number, c: Rgb8, cls: number = MATERIAL.stone): void => {
      const a = b.vertex([x0, y, z0], up, c, cls);
      const bb = b.vertex([x1, y, z0], up, c, cls);
      const cc = b.vertex([x1, y, z1], up, c, cls);
      const d = b.vertex([x0, y, z1], up, c, cls);
      b.tri(a, d, cc);
      b.tri(a, cc, bb);
    };
    const block = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, top: Rgb8, side: Rgb8): void => {
      const P = (x: number, y: number, z: number): number[] => [x, y, z];
      b.flatTri(P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), top, MATERIAL.stone);
      b.flatTri(P(x0, y1, z0), P(x1, y1, z1), P(x1, y1, z0), top, MATERIAL.stone);
      b.flatTri(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), side, MATERIAL.stone);
      b.flatTri(P(x0, y0, z1), P(x1, y1, z1), P(x0, y1, z1), side, MATERIAL.stone);
      b.flatTri(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), side, MATERIAL.stone);
      b.flatTri(P(x1, y0, z0), P(x1, y1, z1), P(x1, y0, z1), side, MATERIAL.stone);
      b.flatTri(P(x0, y0, z0), P(x0, y1, z1), P(x0, y1, z0), side, MATERIAL.stone);
      b.flatTri(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), side, MATERIAL.stone);
      b.flatTri(P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), side, MATERIAL.stone);
      b.flatTri(P(x0, y0, z0), P(x1, y1, z0), P(x1, y0, z0), side, MATERIAL.stone);
    };

    // ---- town square: concentric tile rings around the tree (Stardew-like order)
    const S = p.plaza;
    const tile = 0.75;
    for (let x = -S; x < S - 1e-6; x += tile) {
      for (let z = -S; z < S - 1e-6; z += tile) {
        const ring = Math.max(Math.abs(x + tile / 2), Math.abs(z + tile / 2));
        const base = Math.abs(ring - 2.6) < tile / 2 ? TILE_RING : TILE[Math.floor(rnd() * TILE.length)]!;
        // swept centre, snow lingering towards the edges and in patches
        const edge = Math.max(0, (ring - 3.2) / 1.3);
        const k = rnd() < 0.28 + edge * 0.5 ? 0.45 + rnd() * 0.45 : rnd() * 0.12;
        quad(x, z, x + tile, z + tile, 0.035, dust(base, k));
      }
    }
    // ---- ring road: cobble strips along each side + corner fills
    const R = p.ring;
    const hw = p.roadWidth / 2;
    const cob = 0.6;
    for (let t = -R - hw; t < R + hw - 1e-6; t += cob) {
      for (const side of [-1, 1]) {
        for (let k = -hw; k < hw - 1e-6; k += cob) {
          // wheel tracks stay dark; the crown and kerb side keep a dusting of snow
          const lane = Math.abs(Math.abs(k + cob / 2) - 0.55) < 0.3;
          const tone = (): Rgb8 => (lane ? (rnd() < 0.7 ? TRACK : COBBLE[0]!) : dust(COBBLE[Math.floor(rnd() * COBBLE.length)]!, rnd() < 0.55 ? 0.4 + rnd() * 0.45 : rnd() * 0.15));
          // north / south strips (along x)
          quad(t, side * R + k, t + cob, side * R + k + cob, 0.025, tone());
          // east / west strips (along z), skipping the corners already covered
          if (t > -R + hw - 1e-6 && t < R - hw - 1e-6) {
            quad(side * R + k, t, side * R + k + cob, t + cob, 0.025, tone());
          }
        }
      }
    }
    // ---- curbs on both edges of the road (raised, light stone) and outer sidewalks
    const curb = 0.14;
    const inner = R - hw;
    const outer = R + hw;
    block(-inner, -inner - curb, inner, -inner, 0, 0.09, CURB, CURB);
    block(-inner, inner, inner, inner + curb, 0, 0.09, CURB, CURB);
    block(-inner - curb, -inner, -inner, inner, 0, 0.09, CURB, CURB);
    block(inner, -inner, inner + curb, inner, 0, 0.09, CURB, CURB);
    const W = p.sidewalk;
    for (const side of p.outerWalks) {
      if (side === 'n') block(-outer - W, -outer - W, outer + W, -outer, 0, 0.08, WALK, CURB);
      if (side === 's') block(-outer - W, outer, outer + W, outer + W, 0, 0.08, WALK, CURB);
      if (side === 'w') block(-outer - W, -outer, -outer, outer, 0, 0.08, WALK, CURB);
      if (side === 'e') block(outer, -outer, outer + W, outer, 0, 0.08, WALK, CURB);
    }
    // ---- zebra crosswalks
    for (const cw of this.crosswalkSegments()) {
      const along = cw.a[0] === 0 ? 'z' : 'x';
      for (let i = 0; i < 5; i++) {
        const o = -0.6 + i * 0.3;
        if (along === 'z') {
          const z0 = Math.min(cw.a[1], cw.b[1]);
          const z1 = Math.max(cw.a[1], cw.b[1]);
          quad(o, z0 + 0.1, o + 0.16, z1 - 0.1, 0.035, STRIPE, MATERIAL.snow);
        } else {
          const x0 = Math.min(cw.a[0], cw.b[0]);
          const x1 = Math.max(cw.a[0], cw.b[0]);
          quad(x0 + 0.1, o, x1 - 0.1, o + 0.16, 0.035, STRIPE, MATERIAL.snow);
        }
      }
    }
    // ---- plowed snowbanks hugging the plaza curb (broken at the crosswalks)
    for (let i = 0; i < 4; i++) {
      for (let s = -inner + 0.4; s < inner - 0.4; s += 0.55) {
        if (Math.abs(s) < 1.0) continue; // crosswalk gap
        const h = 0.08 + rnd() * 0.07;
        const along = s + 0.28;
        const [x, z] = i === 0 ? [along, -inner + 0.25] : i === 1 ? [along, inner - 0.25] : i === 2 ? [-inner + 0.25, along] : [inner - 0.25, along];
        this.mound(b, x, z, 0.3, h, BANK);
      }
    }
    return b.build();
  }

  private mound(b: MeshBuilder, x: number, z: number, r: number, h: number, c: Rgb8): void {
    const n = 6;
    const top = b.vertex([x, h, z], [0, 1, 0], c, MATERIAL.snow);
    const ring: number[] = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      ring.push(b.vertex([x + Math.cos(a) * r, 0.02, z + Math.sin(a) * r * 0.7], [Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6], c, MATERIAL.snow));
    }
    for (let k = 0; k < n; k++) b.tri(top, ring[(k + 1) % n]!, ring[k]!);
  }
}
