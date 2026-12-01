import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData } from '../engine/renderer/meshBuilder';
import { beam, box, face } from './meshKit';

/** A small, readable low-poly log used as the target of the woodcutting activity. */
export function buildWoodcutLog(): MeshData {
  const b = new MeshBuilder();
  const bark = hexToRgb8('#7B4C35');
  const barkLight = hexToRgb8('#A66B46');
  const end = hexToRgb8('#C48B58');
  const cut = hexToRgb8('#E0B979');
  beam(b, [-0.72, 0.23, 0], [0.72, 0.23, 0], 0.22, bark, MATERIAL.wood, 8, true);
  // End rings keep the target legible as a log, even at a small orthographic zoom.
  for (const x of [-0.735, 0.735]) {
    const sign = x < 0 ? -1 : 1;
    const outer = 0.225;
    const inner = 0.15;
    for (let k = 0; k < 8; k += 1) {
      const a0 = (k / 8) * Math.PI * 2;
      const a1 = ((k + 1) / 8) * Math.PI * 2;
      const p0 = [x, 0.23 + Math.cos(a0) * outer, Math.sin(a0) * outer];
      const p1 = [x, 0.23 + Math.cos(a1) * outer, Math.sin(a1) * outer];
      const q1 = [x, 0.23 + Math.cos(a1) * inner, Math.sin(a1) * inner];
      const q0 = [x, 0.23 + Math.cos(a0) * inner, Math.sin(a0) * inner];
      face(b, p0, p1, q1, end, MATERIAL.wood, [sign, 0, 0]);
      face(b, p0, q1, q0, end, MATERIAL.wood, [sign, 0, 0]);
    }
    face(b, [x, 0.23, 0], [x, 0.23 + inner * 0.82, 0], [x, 0.23, inner * 0.82], cut, MATERIAL.wood, [sign, 0, 0]);
  }
  // A restrained bark strip and split line add a crafted silhouette without a texture.
  box(b, -0.52, 0.42, -0.18, 0.52, 0.46, 0.18, barkLight, MATERIAL.wood);
  box(b, -0.045, 0.435, -0.225, 0.045, 0.47, 0.225, cut, MATERIAL.wood);
  return b.build();
}

/** A separate 3D axe, pivoted at the bottom of its handle for the chop swing. */
export function buildWoodcutAxe(): MeshData {
  const b = new MeshBuilder();
  const handle = hexToRgb8('#8B5B3E');
  const grip = hexToRgb8('#C28A55');
  const iron = hexToRgb8('#566A78');
  const edge = hexToRgb8('#B8C4C7');
  beam(b, [0, 0.05, 0], [0, 1.18, 0.18], 0.055, handle, MATERIAL.wood, 6, true);
  beam(b, [-0.015, 0.16, 0.025], [0, 0.34, 0.052], 0.069, grip, MATERIAL.wood, 6, true);
  box(b, -0.19, 1.03, -0.045, 0.18, 1.28, 0.045, iron, MATERIAL.metal, undefined, edge);
  box(b, -0.25, 1.00, -0.06, -0.18, 1.29, 0.06, edge, MATERIAL.metal);
  return b.build();
}
