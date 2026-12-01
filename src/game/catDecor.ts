import { addComponent, entityIndex, type Entity } from '../engine/ecs';
import { MATERIAL, MeshBuilder, hexToRgb8, type MeshData, type Rgb8 } from '../engine/renderer/meshBuilder';
import { beam, box, bulb, face, lathe, stringLights } from './meshKit';
import { facing, rotate, type FirstSnowScene } from './firstSnow';

const CAT_FUR = hexToRgb8('#8E6A59');
const CAT_FUR_DARK = hexToRgb8('#62483E');
const CAT_CREAM = hexToRgb8('#F4DCC0');
const CAT_EYE = hexToRgb8('#FFD86A');
const CAT_PINK = hexToRgb8('#E88992');
const WOOD = hexToRgb8('#6B4534');
const WOOD_LIGHT = hexToRgb8('#A8784E');
const STOCKING_RED = hexToRgb8('#D84F52');
const STOCKING_GREEN = hexToRgb8('#4C9A72');
const STOCKING_CREAM = hexToRgb8('#E9D8B2');
const CUFF = hexToRgb8('#F4F0DE');
const YARN = hexToRgb8('#E87362');
const YARN_DARK = hexToRgb8('#B84D52');

function stocking(b: MeshBuilder, x: number, color: Rgb8): void {
  // The shaft hangs from the rail; the short foot points towards the viewer.
  box(b, x - 0.13, 0.78, -0.06, x + 0.13, 1.27, 0.06, color, MATERIAL.fabric);
  box(b, x - 0.13, 0.62, -0.02, x + 0.13, 0.82, 0.25, color, MATERIAL.fabric);
  box(b, x - 0.17, 1.24, -0.09, x + 0.17, 1.38, 0.09, CUFF, MATERIAL.fabric);
  beam(b, [x - 0.1, 1.35, 0.095], [x + 0.1, 1.35, 0.095], 0.018, CAT_PINK, MATERIAL.bulb, 4, true, [255, 210, 220, 18]);
}

/** A small freestanding low-poly rack with three colourful Christmas stockings. */
export function buildStockingDecorMesh(): MeshData {
  const b = new MeshBuilder();
  beam(b, [-0.86, 0.03, 0], [-0.86, 1.47, 0], 0.055, WOOD, MATERIAL.wood, 5);
  beam(b, [0.86, 0.03, 0], [0.86, 1.47, 0], 0.055, WOOD, MATERIAL.wood, 5);
  beam(b, [-0.98, 1.47, 0], [0.98, 1.47, 0], 0.06, WOOD_LIGHT, MATERIAL.wood, 5);
  beam(b, [-0.98, 0.04, 0], [0.98, 0.04, 0], 0.045, WOOD, MATERIAL.wood, 5);
  stocking(b, -0.56, STOCKING_RED);
  stocking(b, 0, STOCKING_GREEN);
  stocking(b, 0.56, STOCKING_CREAM);
  stringLights(b, [-0.82, 1.57, 0.02], [0.82, 1.57, 0.02], 0.045, 7, [CAT_EYE, CAT_PINK, STOCKING_GREEN], WOOD, 1.8, 0.025);
  return b.build();
}

function catEar(b: MeshBuilder, x: number): void {
  const front: [number, number, number] = [x, 1.43, 0.18];
  const left: [number, number, number] = [x - 0.15, 1.08, 0.08];
  const right: [number, number, number] = [x + 0.15, 1.08, 0.08];
  const backLeft: [number, number, number] = [x - 0.14, 1.08, -0.08];
  const backRight: [number, number, number] = [x + 0.14, 1.08, -0.08];
  face(b, left, right, front, CAT_FUR_DARK, MATERIAL.default, [0, 1, 0]);
  face(b, right, backRight, front, CAT_FUR, MATERIAL.default, [0.2, 0.7, -0.4]);
  face(b, backRight, backLeft, front, CAT_FUR, MATERIAL.default, [-0.2, 0.7, -0.4]);
  face(b, backLeft, left, front, CAT_FUR, MATERIAL.default, [-0.2, 0.7, 0.4]);
  face(b, [x, 1.36, 0.19], [x - 0.08, 1.14, 0.12], [x + 0.08, 1.14, 0.12], CAT_PINK, MATERIAL.fabric, [0, 1, 1]);
}

/** A friendly low-poly cat crouched over its yarn ball. */
export function buildCatMesh(): MeshData {
  const b = new MeshBuilder();
  lathe(b, 0, 0, [[0.18, 0.05], [0.34, 0.13], [0.39, 0.34], [0.34, 0.56], [0.2, 0.7], [0.04, 0.74]], 9, () => CAT_FUR, MATERIAL.default);
  lathe(b, 0, 0.12, [[0.18, 0.68], [0.29, 0.78], [0.32, 0.99], [0.23, 1.17], [0.05, 1.23]], 9, () => CAT_FUR, MATERIAL.default);
  lathe(b, 0, 0.31, [[0.06, 0.86], [0.13, 0.92], [0.11, 1.04], [0.04, 1.08]], 8, () => CAT_CREAM, MATERIAL.fabric);
  catEar(b, -0.16);
  catEar(b, 0.16);

  bulb(b, -0.115, 1.08, 0.385, 0.038, CAT_EYE, 2.2);
  bulb(b, 0.115, 1.08, 0.385, 0.038, CAT_EYE, 2.2);
  bulb(b, 0, 1.005, 0.435, 0.026, CAT_PINK, 0.6);
  beam(b, [-0.06, 1.0, 0.4], [-0.29, 1.03, 0.37], 0.009, CAT_CREAM, MATERIAL.fabric, 4);
  beam(b, [-0.06, 0.97, 0.4], [-0.3, 0.96, 0.4], 0.009, CAT_CREAM, MATERIAL.fabric, 4);
  beam(b, [0.06, 1.0, 0.4], [0.29, 1.03, 0.37], 0.009, CAT_CREAM, MATERIAL.fabric, 4);
  beam(b, [0.06, 0.97, 0.4], [0.3, 0.96, 0.4], 0.009, CAT_CREAM, MATERIAL.fabric, 4);

  // Front paws reach towards the yarn instead of hanging straight down.
  beam(b, [-0.2, 0.36, 0.2], [-0.2, 0.3, 0.38], 0.07, CAT_FUR, MATERIAL.default, 6);
  beam(b, [0.2, 0.36, 0.2], [0.2, 0.3, 0.38], 0.07, CAT_FUR, MATERIAL.default, 6);
  beam(b, [-0.19, 0.3, 0.38], [-0.19, 0.28, 0.46], 0.06, CAT_CREAM, MATERIAL.fabric, 6);
  beam(b, [0.19, 0.3, 0.38], [0.19, 0.28, 0.46], 0.06, CAT_CREAM, MATERIAL.fabric, 6);
  beam(b, [-0.2, 0.16, 0.04], [-0.2, 0.08, 0.2], 0.075, CAT_FUR_DARK, MATERIAL.default, 6);
  beam(b, [0.2, 0.16, 0.04], [0.2, 0.08, 0.2], 0.075, CAT_FUR_DARK, MATERIAL.default, 6);

  // Raised tail, made from short prisms so it remains crisp at the game's camera distance.
  beam(b, [0.29, 0.35, -0.2], [0.48, 0.48, -0.27], 0.065, CAT_FUR_DARK, MATERIAL.default, 6);
  beam(b, [0.48, 0.48, -0.27], [0.54, 0.69, -0.13], 0.06, CAT_FUR, MATERIAL.default, 6);
  beam(b, [0.54, 0.69, -0.13], [0.46, 0.79, 0.01], 0.055, CAT_FUR_DARK, MATERIAL.default, 6);
  return b.build();
}

/** A low-poly yarn ball with visible winding and a loose strand leading towards the cat. */
export function buildYarnBallMesh(): MeshData {
  const b = new MeshBuilder();
  lathe(b, 0, 0, [[0.025, 0.03], [0.12, 0.05], [0.22, 0.12], [0.26, 0.2], [0.2, 0.29], [0.08, 0.35], [0.01, 0.37]], 10, () => YARN, MATERIAL.fabric);
  for (let band = 0; band < 3; band += 1) {
    const y = 0.1 + band * 0.095;
    const r = 0.2 - Math.abs(band - 1) * 0.025;
    for (let k = 0; k < 10; k += 1) {
      const a0 = (k / 10) * Math.PI * 2 + band * 0.55;
      const a1 = ((k + 1) / 10) * Math.PI * 2 + band * 0.55;
      beam(b, [Math.cos(a0) * r, y + Math.sin(a0) * 0.035, Math.sin(a0) * r], [Math.cos(a1) * r, y + Math.sin(a1) * 0.035, Math.sin(a1) * r], 0.012, band === 1 ? YARN_DARK : CAT_CREAM, MATERIAL.fabric, 4, false);
    }
  }
  beam(b, [0.16, 0.06, 0.08], [0.34, 0.035, 0.2], 0.012, YARN_DARK, MATERIAL.fabric, 4);
  beam(b, [0.34, 0.035, 0.2], [0.49, 0.05, 0.17], 0.009, YARN_DARK, MATERIAL.fabric, 4);
  return b.build();
}

interface Part {
  entity: Entity;
  x: number;
  z: number;
  y: number;
  rotY: number;
}

/** Small plaza vignette: a cat, a stocking rack and an animated yarn ball beside the cocoa stall. */
export class CatDecor {
  private readonly cat: Part;
  private readonly stockings: Part;
  private readonly yarn: Part;

  constructor(private readonly scene: FirstSnowScene) {
    const [ax, az] = scene.spots.stallVendor ?? [8, 8];
    const [sx, sz] = scene.spots.stallFace ?? [ax, az - 1];
    const faceRot = facing(sx, sz, ax, az);
    const point = (lx: number, lz: number): [number, number] => {
      const [ox, oz] = rotate(lx, lz, faceRot);
      return [ax + ox, az + oz];
    };
    // Step out from the stall's vendor footprint so the vignette is visible and never sits inside the counter.
    const [catX, catZ] = point(-0.78, 1.7);
    const [stockX, stockZ] = point(0.82, 1.6);
    const [yarnX, yarnZ] = point(-0.08, 2.18);
    const catRot = facing(catX, catZ, yarnX, yarnZ);
    this.cat = this.spawn(scene.addMesh(buildCatMesh(), 'cat-plaza'), catX, catZ, catRot, 0.84);
    this.stockings = this.spawn(scene.addMesh(buildStockingDecorMesh(), 'christmas-stocking-rack'), stockX, stockZ, faceRot, 0.82);
    this.yarn = this.spawn(scene.addMesh(buildYarnBallMesh(), 'cat-yarn-ball'), yarnX, yarnZ, 0.3, 0.78);
    scene.tickers.push((_dt, time, reducedMotion) => this.update(time, reducedMotion));
  }

  /** Dev-only world positions: cat, stocking rack, yarn ball. */
  debugSpots(): number[][] {
    return [this.cat, this.stockings, this.yarn].map((part) => [part.x, part.z, 1]);
  }

  private spawn(mesh: number, x: number, z: number, rotY: number, scale: number): Part {
    const y = this.scene.walkHeight(x, z);
    const entity = this.scene.world.create();
    addComponent(this.scene.c.Transform, entity, { x, y, z, rotY, scale });
    addComponent(this.scene.c.Renderable, entity, { mesh, flags: 0b11, tint: 0xffffffff });
    return { entity, x, z, y, rotY };
  }

  private update(time: number, reducedMotion: boolean): void {
    const i = entityIndex(this.yarn.entity);
    const motion = reducedMotion ? 0 : 1;
    const T = this.scene.c.Transform;
    T.x[i] = this.yarn.x + motion * Math.sin(time * 1.15) * 0.11;
    T.z[i] = this.yarn.z + motion * (0.08 + Math.sin(time * 1.7) * 0.08);
    T.y[i] = this.yarn.y + 0.02 + motion * (0.035 + Math.abs(Math.sin(time * 2.2)) * 0.035);
    T.rotY[i] = this.yarn.rotY + motion * time * 0.8;
  }
}
