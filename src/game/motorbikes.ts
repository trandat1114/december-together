import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData } from '../engine/renderer/meshBuilder';
import { beam, box, bulb, lathe, obox } from './meshKit';

/**
 * A compact PKL sport motorbike, authored for the same miniature scale as the bicycles.
 *
 * Front is +Z, the origin is centred on the wheelbase at ground level, and the mesh stays below the small-prop
 * budget. The silhouette is intentionally clearer than a photorealistic motorcycle: two thick wheels, a cranberry
 * fairing, a raised tank, brass controls and one warm headlamp read at the game's isometric distance.
 */
export function buildMotorbikeMesh(): MeshData {
  const b = new MeshBuilder();
  const tire = hexToRgb8('#263040');
  const rubber = hexToRgb8('#344052');
  const cranberry = hexToRgb8('#A54B46');
  const cranberryDark = hexToRgb8('#713A3B');
  const metal = hexToRgb8('#33485A');
  const brass = hexToRgb8('#BA9459');
  const glass = hexToRgb8('#8FB6C8');
  const candle = hexToRgb8('#FFE1A2');

  // Wheels run on the X axis. Four spokes per side are enough to make the PKL silhouette legible without noise.
  for (const wheelZ of [-0.47, 0.47]) {
    beam(b, [-0.14, 0.22, wheelZ], [0.14, 0.22, wheelZ], 0.19, tire, MATERIAL.metal, 12);
    beam(b, [-0.155, 0.22, wheelZ], [0.155, 0.22, wheelZ], 0.055, brass, MATERIAL.metal, 8);
    for (const side of [-0.16, 0.16]) {
      for (let spoke = 0; spoke < 4; spoke += 1) {
        const a = (spoke / 4) * Math.PI * 2;
        beam(
          b,
          [side, 0.22, wheelZ],
          [side, 0.22 + Math.sin(a) * 0.145, wheelZ + Math.cos(a) * 0.145],
          0.008,
          rubber,
          MATERIAL.metal,
          3,
          false,
        );
      }
    }
  }

  // Twin rails, swingarm and engine block establish a deliberate low-poly mechanical core.
  for (const side of [-0.13, 0.13]) {
    beam(b, [side, 0.32, -0.43], [side, 0.45, -0.02], 0.035, metal, MATERIAL.metal, 5);
    beam(b, [side, 0.45, -0.02], [side, 0.58, 0.25], 0.035, metal, MATERIAL.metal, 5);
    beam(b, [side, 0.45, -0.02], [side, 0.34, 0.24], 0.045, brass, MATERIAL.metal, 5);
  }
  box(b, -0.16, 0.27, -0.08, 0.16, 0.54, 0.2, metal, MATERIAL.metal, undefined, brass);
  box(b, -0.17, 0.5, -0.23, 0.17, 0.58, 0.08, cranberryDark, MATERIAL.metal);

  // Fuel tank and sport fairing are stacked edge-to-edge. The old overlapping shells caused bright seams and
  // depth fighting when the camera looked through the tank at a shallow isometric angle.
  obox(b, 0, 0, 0, 1, 0.22, 0.19, 0.28, 0.6, cranberry, cranberryDark, MATERIAL.wood);
  obox(b, 0, 0.04, 0, 1, 0.18, 0.16, 0.6, 0.74, cranberry, cranberryDark, MATERIAL.wood);
  box(b, -0.14, 0.58, 0.22, 0.14, 0.64, 0.4, metal, MATERIAL.metal);
  box(b, -0.145, 0.73, 0.31, 0.145, 0.82, 0.49, glass, MATERIAL.glass);
  box(b, -0.17, 0.59, -0.39, 0.17, 0.68, -0.08, cranberryDark, MATERIAL.wood);
  box(b, -0.18, 0.59, -0.5, 0.18, 0.65, -0.36, tire, MATERIAL.fabric);

  // Front suspension, handlebar and mirrors keep the front of the model readable from either camera yaw.
  for (const side of [-0.105, 0.105]) {
    beam(b, [side, 0.31, 0.44], [side, 0.68, 0.27], 0.026, brass, MATERIAL.metal, 5);
    beam(b, [side, 0.68, 0.27], [side, 0.7, 0.45], 0.018, metal, MATERIAL.metal, 5);
    beam(b, [side, 0.71, 0.44], [side * 1.65, 0.79, 0.45], 0.014, metal, MATERIAL.metal, 4);
  }
  beam(b, [-0.2, 0.72, 0.44], [0.2, 0.72, 0.44], 0.018, metal, MATERIAL.metal, 5);
  bulb(b, 0, 0.77, 0.52, 0.07, candle, 2.8);
  bulb(b, 0, 0.65, -0.52, 0.035, cranberry, 1.2);

  // A short exhaust and rear plate give the rear wheel a strong silhouette without a texture dependency.
  beam(b, [0.16, 0.4, -0.22], [0.16, 0.35, -0.61], 0.032, brass, MATERIAL.metal, 6);
  box(b, -0.08, 0.31, -0.65, 0.08, 0.5, -0.62, glass, MATERIAL.metal);
  return b.build();
}

/**
 * Wheelie variant of the same sealed mesh. Rotating the baked geometry around the rear axle keeps the rider's
 * Transform contract unchanged while lifting the front wheel without a second overlapping vehicle shell.
 */
export function buildMotorbikeWheelieMesh(): MeshData {
  const source = buildMotorbikeMesh();
  const data = new Float32Array(source.vertexData.slice(0));
  // A restrained 24° lift keeps the front wheel visibly up without pushing the compact PKL silhouette far above the
  // authored bounds used by the town's low-poly camera framing.
  const angle = -0.42;
  const cy = Math.cos(angle);
  const sy = Math.sin(angle);
  const pivotY = 0.22;
  const pivotZ = -0.47;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < source.vertexCount; i += 1) {
    const o = i * 8;
    const x = data[o]!;
    const y = data[o + 1]! - pivotY;
    const z = data[o + 2]! - pivotZ;
    data[o + 1] = cy * y - sy * z + pivotY;
    data[o + 2] = sy * y + cy * z + pivotZ;
    const ny = data[o + 4]!;
    const nz = data[o + 5]!;
    data[o + 4] = cy * ny - sy * nz;
    data[o + 5] = sy * ny + cy * nz;
    min[0] = Math.min(min[0], x);
    min[1] = Math.min(min[1], data[o + 1]!);
    min[2] = Math.min(min[2], data[o + 2]!);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], data[o + 1]!);
    max[2] = Math.max(max[2], data[o + 2]!);
  }
  return { ...source, vertexData: data.buffer, bounds: { min, max } };
}

/** A faceted exhaust puff used for the scripted PKL rev; the ride system moves each puff toward its target. */
export function buildExhaustSmokeMesh(): MeshData {
  const b = new MeshBuilder();
  const shades = [hexToRgb8('#7D8592'), hexToRgb8('#B3BAC3'), hexToRgb8('#646C78')];
  lathe(
    b,
    0,
    0,
    [[0.055, 0], [0.15, 0.045], [0.22, 0.14], [0.19, 0.27], [0.12, 0.39], [0, 0.47]],
    8,
    (_segment, band) => shades[band % shades.length]!,
    MATERIAL.smoke,
    () => [210, 220, 232, 7],
  );
  return b.build();
}

/** A short emissive exhaust flame; the ride system only enables it during an occasional wheelie burst. */
export function buildExhaustFlameMesh(): MeshData {
  const b = new MeshBuilder();
  const orange = hexToRgb8('#F04A1B');
  const gold = hexToRgb8('#FFD15A');
  lathe(
    b,
    0,
    0,
    [[0.018, 0], [0.09, 0.06], [0.12, 0.15], [0.085, 0.27], [0.045, 0.4], [0.012, 0.52], [0, 0.6]],
    7,
    (_segment, band) => (band < 2 ? gold : orange),
    MATERIAL.flame,
    () => [255, 92, 18, 13],
  );
  return b.build();
}
