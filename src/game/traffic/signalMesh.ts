import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../../engine/renderer/meshBuilder';
import { bulb, obox, quad } from '../meshKit';
import { SIGNAL_HEAD, type SignalPlan } from './signals';

const POLE: Rgb8 = hexToRgb8('#2F2B38');
const HOUSING: Rgb8 = hexToRgb8('#23212B');
const BACKPLATE: Rgb8 = hexToRgb8('#17161D');
const RIM: Rgb8 = hexToRgb8('#E9E4DA');
const LINE: Rgb8 = hexToRgb8('#ECEFF4');
const SNOW: Rgb8 = hexToRgb8('#E4ECF4');
/** unlit lenses: dark, but still read as red, amber and green */
const LENS_OFF: readonly Rgb8[] = [hexToRgb8('#4A1517'), hexToRgb8('#4A3412'), hexToRgb8('#123A22')];
/** lit lenses */
const LENS_ON: readonly Rgb8[] = [hexToRgb8('#FF3B2C'), hexToRgb8('#FFB224'), hexToRgb8('#3BFF7A')];

/**
 * The static part of the traffic lights: per approach a painted stop line across its lane (unless a level crossing's
 * line is the stop line) and, where it fits, a pole on the verge with a three-aspect head facing the arriving traffic:
 * a dark housing with a white-rimmed backplate, three dark lenses (red over amber over green) under visors and a snow
 * cap. The lit lenses are separate entities (`buildSignalLens`, signals.ts SignalHeads).
 */
export function buildSignals(plan: SignalPlan): MeshData {
  const b = new MeshBuilder();
  for (const a of plan.approaches) {
    if (!a.railLine) {
      // across the approach lane, a hand's width inside the centre line and the kerb (lane side is +normal)
      const nx = -a.tz;
      const nz = a.tx;
      const mid = a.half / 2;
      const y = a.surfaceY + 0.006;
      obox(b, a.x + nx * mid, a.z + nz * mid, a.tx, a.tz, 0.07, mid - 0.1, y - 0.002, y, LINE, LINE, MATERIAL.snow);
    }
    if (a.head) head(b, a.poleX, a.poleY, a.poleZ, -a.tx, -a.tz);
  }
  return b.build();
}

/** A pole with its head; (fx, fz) is the way the lenses face (towards the arriving traffic). */
function head(b: MeshBuilder, x: number, y: number, z: number, fx: number, fz: number): void {
  const H = SIGNAL_HEAD;
  // pole and a small foot
  obox(b, x, z, fx, fz, 0.09, 0.09, y - 0.05, y + 0.06, POLE, POLE, MATERIAL.metal);
  obox(b, x, z, fx, fz, 0.035, 0.035, y, y + H.poleTop, POLE, POLE, MATERIAL.metal);
  // the housing on top of the pole, a little towards the road's traffic
  const top = y + H.lensY[0] + 0.1;
  const bottom = y + H.lensY[2] - 0.1;
  obox(b, x, z, fx, fz, 0.06, 0.1, bottom, top, HOUSING, HOUSING, MATERIAL.metal);
  obox(b, x, z, fx, fz, 0.065, 0.105, top, top + 0.025, SNOW, SNOW, MATERIAL.snow);
  // a backplate with a white rim behind the housing
  const bx = x - fx * 0.07;
  const bz = z - fz * 0.07;
  obox(b, bx, bz, fx, fz, 0.012, 0.17, bottom - 0.06, top + 0.06, RIM, RIM, MATERIAL.metal);
  obox(b, bx + fx * 0.004, bz + fz * 0.004, fx, fz, 0.012, 0.15, bottom - 0.04, top + 0.04, BACKPLATE, BACKPLATE, MATERIAL.metal);
  for (let k = 0; k < 3; k += 1) {
    const ly = y + H.lensY[k]!;
    // the dark lens on the housing's front face
    const lx = x + fx * 0.062;
    const lz = z + fz * 0.062;
    const sx = -fz;
    const sz = fx;
    const r = H.lensR;
    const P = (u: number, v: number): number[] => [lx + sx * u, ly + v, lz + sz * u];
    quad(b, P(-r, -r), P(r, -r), P(r, r), P(-r, r), LENS_OFF[k]!, MATERIAL.glass, [fx, 0, fz]);
    // a visor over it
    obox(b, x + fx * 0.1, z + fz * 0.1, fx, fz, 0.04, 0.075, ly + r + 0.005, ly + r + 0.02, HOUSING, HOUSING, MATERIAL.metal);
  }
}

/** A lit lens of aspect k (0 red, 1 amber, 2 green): a small glowing gem at the origin. */
export function buildSignalLens(k: number): MeshData {
  const b = new MeshBuilder();
  bulb(b, 0, 0, 0, SIGNAL_HEAD.lensR * 0.95, LENS_ON[k] ?? LENS_ON[0]!, 6, MATERIAL.default);
  return b.build();
}
