import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';
import { beam, box, bulb, glow, lathe } from './meshKit';
import type { FurnitureKind } from './interior';

const WALL = hexToRgb8('#D5D7E3');
const WALL_SHADOW = hexToRgb8('#A9A9BC');
const FLOOR = hexToRgb8('#75483B');
const FLOOR_LIGHT = hexToRgb8('#9A6350');
const WOOD = hexToRgb8('#7B3F35');
const WOOD_LIGHT = hexToRgb8('#A8674E');
const CRANBERRY = hexToRgb8('#A63D50');
const PINE = hexToRgb8('#2F6B56');
const PINE_DARK = hexToRgb8('#1D4D40');
const BRASS = hexToRgb8('#D7A64D');
const BRASS_DARK = hexToRgb8('#8D5C32');
const SNOW = hexToRgb8('#E8EEF4');
const BLUE_GLASS = hexToRgb8('#89B8D0');
const STONE = hexToRgb8('#77748A');
const STONE_DARK = hexToRgb8('#4C4A60');
const CANDLE = hexToRgb8('#FFD786');
const BOOKS = [hexToRgb8('#C95B62'), hexToRgb8('#5E8FB0'), hexToRgb8('#D7A64D'), hexToRgb8('#6B9C75')];

function mesh(build: (b: MeshBuilder) => void): MeshData {
  const b = new MeshBuilder();
  build(b);
  return b.build();
}

function panel(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, d: number, color: Rgb8, cls = MATERIAL.wood): void {
  box(b, x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, color, cls);
}

function buildFloor(b: MeshBuilder): void {
  box(b, -5, -0.12, -3.5, 5, 0.08, 3.5, FLOOR, MATERIAL.wood, undefined, FLOOR_LIGHT);
  for (let x = -4.5; x < 5; x += 1) box(b, x, 0.08, -3.46, x + 0.035, 0.105, 3.46, WOOD_LIGHT, MATERIAL.wood);
  box(b, -5, 0.08, -3.5, 5, 0.18, -3.36, WOOD, MATERIAL.wood, undefined, WOOD_LIGHT);
  box(b, -4.98, 0.08, 3.32, 4.98, 0.18, 3.5, WOOD, MATERIAL.wood, undefined, WOOD_LIGHT);
}

/** Open-front winter cabin shell: the camera looks through the missing +X/+Z corner. */
export function buildInteriorRoom(): MeshData {
  return mesh((b) => {
    buildFloor(b);
    box(b, -5, 0.08, -3.5, -4.78, 3.18, 3.5, WALL_SHADOW, MATERIAL.stone, undefined, WALL);
    box(b, -4.78, 0.08, -3.5, 5, 3.18, -3.28, WALL, MATERIAL.stone, undefined, WALL_SHADOW);
    box(b, -5.02, 3.0, -3.52, 5.02, 3.3, -3.22, WOOD, MATERIAL.wood, undefined, WOOD_LIGHT);
    box(b, -5.02, 3.0, -3.48, -4.72, 3.3, 3.52, WOOD, MATERIAL.wood, undefined, WOOD_LIGHT);

    // Snowy back window with a deep frame and a warm sill.
    box(b, -1.65, 1.32, -3.46, 1.45, 2.65, -3.27, BLUE_GLASS, MATERIAL.glass, glow(BLUE_GLASS, 0.35), BLUE_GLASS);
    box(b, -1.78, 1.2, -3.5, -1.52, 2.78, -3.18, WOOD, MATERIAL.wood);
    box(b, 1.32, 1.2, -3.5, 1.58, 2.78, -3.18, WOOD, MATERIAL.wood);
    box(b, -1.78, 1.2, -3.5, 1.58, 1.47, -3.18, WOOD, MATERIAL.wood);
    box(b, -1.78, 2.5, -3.5, 1.58, 2.78, -3.18, WOOD, MATERIAL.wood);
    box(b, -0.25, 1.34, -3.52, 0.03, 2.64, -3.16, WOOD_LIGHT, MATERIAL.wood);
    box(b, -1.62, 1.93, -3.52, 1.42, 2.18, -3.16, WOOD_LIGHT, MATERIAL.wood);
    for (const x of [-1.25, -0.5, 0.35, 1.05]) {
      box(b, x, 2.12 + Math.abs(x) * 0.03, -3.62, x + 0.22, 2.16 + Math.abs(x) * 0.03, -3.22, SNOW, MATERIAL.snow);
    }
    box(b, -1.95, 1.08, -3.62, 1.75, 1.25, -3.17, WOOD_LIGHT, MATERIAL.wood, undefined, BRASS);

    // Small winter art and a hanging garland make the shell read as a lived-in room.
    box(b, 2.15, 1.82, -3.54, 3.35, 2.45, -3.35, CRANBERRY, MATERIAL.fabric, undefined, CANDLE);
    box(b, 2.27, 1.94, -3.66, 3.23, 2.33, -3.48, CANDLE, MATERIAL.snow, glow(CANDLE, 0.12));
    beam(b, [-4.05, 2.88, -3.58], [3.85, 2.88, -3.58], 0.025, BRASS_DARK, MATERIAL.metal, 4, false);
    for (let i = 0; i < 8; i += 1) bulb(b, -3.7 + i * 1.02, 2.67, -3.61, 0.075, i % 2 ? CANDLE : CRANBERRY, 2.8);
  });
}

function buildFireplace(): MeshData {
  return mesh((b) => {
    box(b, -0.68, 0, -0.33, 0.68, 0.72, 0.33, STONE, MATERIAL.stone, undefined, STONE_DARK);
    box(b, -0.78, 0.72, -0.44, 0.78, 0.9, 0.44, WOOD, MATERIAL.wood, undefined, WOOD_LIGHT);
    box(b, -0.38, 0.17, -0.39, 0.38, 0.5, -0.31, STONE_DARK, MATERIAL.stone);
    box(b, -0.22, 0.22, -0.43, 0.22, 0.42, -0.34, CANDLE, MATERIAL.flame, glow(CANDLE, 5.5));
    beam(b, [-0.25, 0.2, -0.25], [0.05, 0.53, -0.25], 0.055, WOOD_LIGHT, MATERIAL.wood, 4);
    beam(b, [0.25, 0.2, -0.25], [-0.03, 0.53, -0.25], 0.055, WOOD_LIGHT, MATERIAL.wood, 4);
  });
}

function buildRug(): MeshData {
  return mesh((b) => {
    box(b, -1.575, 0.095, -1.025, 1.575, 0.13, 1.025, CRANBERRY, MATERIAL.fabric, undefined, CRANBERRY);
    box(b, -1.32, 0.132, -0.78, 1.32, 0.15, 0.78, WOOD_LIGHT, MATERIAL.fabric, undefined, CRANBERRY);
    box(b, -1.05, 0.151, -0.48, 1.05, 0.165, 0.48, CRANBERRY, MATERIAL.fabric, undefined, CANDLE);
    for (const x of [-1.42, -1.15, 1.15, 1.42]) box(b, x - 0.025, 0.095, -1.12, x + 0.025, 0.16, 1.12, CANDLE, MATERIAL.fabric);
  });
}

function buildTable(): MeshData {
  return mesh((b) => {
    box(b, -0.775, 0.66, -0.575, 0.775, 0.82, 0.575, WOOD_LIGHT, MATERIAL.wood, undefined, WOOD);
    for (const x of [-0.58, 0.58]) for (const z of [-0.4, 0.4]) box(b, x - 0.07, 0.08, z - 0.07, x + 0.07, 0.68, z + 0.07, WOOD, MATERIAL.wood);
    lathe(b, 0, 0, [[0.15, 0.82], [0.11, 0.92], [0, 0.99]], 8, () => BRASS, MATERIAL.metal, () => glow(CANDLE, 0.6));
    bulb(b, 0, 1.02, 0, 0.06, CANDLE, 2.4);
  });
}

function buildArmchair(): MeshData {
  return mesh((b) => {
    box(b, -0.58, 0.24, -0.55, 0.58, 0.72, 0.5, PINE, MATERIAL.fabric, undefined, PINE_DARK);
    box(b, -0.5, 0.72, -0.45, 0.5, 1.48, -0.18, PINE_DARK, MATERIAL.fabric, undefined, PINE);
    box(b, -0.64, 0.55, -0.46, -0.48, 1.0, 0.38, PINE_DARK, MATERIAL.fabric);
    box(b, 0.48, 0.55, -0.46, 0.64, 1.0, 0.38, PINE_DARK, MATERIAL.fabric);
    box(b, -0.48, 0.77, 0.03, 0.48, 0.92, 0.43, WOOD_LIGHT, MATERIAL.fabric, undefined, PINE);
    for (const x of [-0.44, 0.44]) box(b, x - 0.055, 0, -0.38, x + 0.055, 0.27, -0.27, WOOD, MATERIAL.wood);
  });
}

function buildTree(): MeshData {
  return mesh((b) => {
    beam(b, [0, 0, 0], [0, 0.52, 0], 0.12, WOOD, MATERIAL.wood, 6);
    lathe(b, 0, 0, [[0.02, 0.38], [0.62, 0.48], [0.47, 1.0], [0.39, 1.42], [0.25, 1.78], [0, 2.18]], 10, (seg, band) => (seg + band) % 3 === 0 ? PINE : PINE_DARK, MATERIAL.pine);
    const bulbs = [CANDLE, CRANBERRY, BLUE_GLASS, CANDLE, CRANBERRY, CANDLE];
    for (const [x, y, z, k] of [[0.32, 0.63, 0.22, 0], [-0.3, 0.83, 0.12, 1], [0.2, 1.08, -0.22, 2], [-0.2, 1.33, 0.1, 3], [0.12, 1.62, 0.03, 4], [0, 1.93, 0, 5]] as [number, number, number, number][]) bulb(b, x, y, z, 0.075, bulbs[k]!, 3.2);
    beam(b, [-0.3, 0.7, 0], [0.25, 1.75, 0], 0.018, BRASS, MATERIAL.metal, 3, false);
  });
}

function buildBed(): MeshData {
  return mesh((b) => {
    box(b, -1.175, 0.18, -0.675, 1.175, 0.48, 0.675, WOOD, MATERIAL.wood, undefined, WOOD_LIGHT);
    box(b, -1.08, 0.48, -0.6, 1.08, 0.78, 0.6, SNOW, MATERIAL.fabric, undefined, SNOW);
    box(b, -1.08, 0.48, 0.1, 1.08, 0.84, 0.6, CRANBERRY, MATERIAL.fabric, undefined, CRANBERRY);
    box(b, -1.02, 0.78, -0.58, 1.02, 1.16, -0.42, WOOD_LIGHT, MATERIAL.wood, undefined, WOOD);
    box(b, -0.82, 0.79, -0.42, -0.16, 0.95, -0.08, SNOW, MATERIAL.fabric, undefined, SNOW);
    box(b, 0.16, 0.79, -0.42, 0.82, 0.95, -0.08, SNOW, MATERIAL.fabric, undefined, SNOW);
  });
}

function buildBookshelf(): MeshData {
  return mesh((b) => {
    box(b, -0.925, 0, -0.3, -0.74, 2.42, 0.3, WOOD, MATERIAL.wood);
    box(b, 0.74, 0, -0.3, 0.925, 2.42, 0.3, WOOD, MATERIAL.wood);
    for (const y of [0.04, 0.82, 1.58, 2.32]) box(b, -0.94, y, -0.36, 0.94, y + 0.13, 0.36, WOOD_LIGHT, MATERIAL.wood, undefined, WOOD);
    for (let shelf = 0; shelf < 3; shelf += 1) {
      const y = 0.2 + shelf * 0.76;
      for (let k = 0; k < 5; k += 1) {
        const x = -0.65 + k * 0.3;
        box(b, x, y, -0.28, x + 0.18, y + 0.48 + (k % 2) * 0.08, 0.12, BOOKS[(k + shelf) % BOOKS.length]!, MATERIAL.fabric);
      }
    }
  });
}

function buildLamp(): MeshData {
  return mesh((b) => {
    lathe(b, 0, 0, [[0.28, 0.04], [0.24, 0.12], [0.1, 0.18], [0.07, 1.05]], 8, () => BRASS, MATERIAL.metal, () => glow(BRASS, 0.4));
    lathe(b, 0, 0, [[0.34, 1.02], [0.27, 1.3], [0.12, 1.48], [0, 1.52]], 8, (_seg, band) => band % 2 ? CANDLE : WOOD_LIGHT, MATERIAL.fabric, () => glow(CANDLE, 1.9));
    bulb(b, 0, 1.43, 0, 0.1, CANDLE, 4.2);
  });
}

export function buildInteriorFurniture(kind: FurnitureKind): MeshData {
  switch (kind) {
    case 'fireplace': return buildFireplace();
    case 'rug': return buildRug();
    case 'table': return buildTable();
    case 'armchair': return buildArmchair();
    case 'tree': return buildTree();
    case 'bed': return buildBed();
    case 'bookshelf': return buildBookshelf();
    case 'lamp': return buildLamp();
  }
}

export function buildInteriorSelectionRing(): MeshData {
  return mesh((b) => {
    box(b, -0.62, 0.025, -0.025, 0.62, 0.055, 0.025, BRASS, MATERIAL.metal, glow(BRASS, 2.5));
    box(b, -0.62, 0.025, -0.025, -0.59, 0.055, 0.62, BRASS, MATERIAL.metal, glow(BRASS, 2.5));
    box(b, -0.62, 0.025, 0.59, 0.62, 0.055, 0.62, BRASS, MATERIAL.metal, glow(BRASS, 2.5));
    box(b, 0.59, 0.025, -0.025, 0.62, 0.055, 0.62, BRASS, MATERIAL.metal, glow(BRASS, 2.5));
  });
}
