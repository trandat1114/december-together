import type { GltfAccessorType, GltfDocument, GltfMaterial, GltfPrimitive, Mat4, Vec3 } from './glb';

export const VERTEX_STRIDE = 32;
export const MATERIAL_CLASS = {
  NONE: 0,
  SNOW: 1,
  FOLIAGE: 2,
  GLASS: 3,
  METAL: 4,
  WOOD: 5,
  STONE: 6,
  FABRIC: 7,
  SMOKE: 8,
  ICE: 9,
  FLAME: 10,
  /** festive light bulbs: emissive, twinkle per bulb in the shader */
  BULB: 11,
  /** Procedural character rig (villagers): parts animated in the vertex shader. */
  RIG_BODY: 16,
  RIG_HEAD: 17,
  RIG_LEG_L: 18,
  RIG_LEG_R: 19,
  RIG_ARM_L: 20,
  RIG_ARM_R: 21,
  RIG_SHIN_L: 22,
  RIG_SHIN_R: 23,
  RIG_PELVIS: 24,
  RIG_FOREARM_L: 25,
  RIG_FOREARM_R: 26,
  RIG_HAIR: 27,
  RIG_SKIRT: 28,
} as const;

const RIG_PARTS: Record<string, number> = {
  body: MATERIAL_CLASS.RIG_BODY,
  head: MATERIAL_CLASS.RIG_HEAD,
  legl: MATERIAL_CLASS.RIG_LEG_L,
  legr: MATERIAL_CLASS.RIG_LEG_R,
  arml: MATERIAL_CLASS.RIG_ARM_L,
  armr: MATERIAL_CLASS.RIG_ARM_R,
  shinl: MATERIAL_CLASS.RIG_SHIN_L,
  shinr: MATERIAL_CLASS.RIG_SHIN_R,
  pelvis: MATERIAL_CLASS.RIG_PELVIS,
  forearml: MATERIAL_CLASS.RIG_FOREARM_L,
  forearmr: MATERIAL_CLASS.RIG_FOREARM_R,
  hair: MATERIAL_CLASS.RIG_HAIR,
  skirt: MATERIAL_CLASS.RIG_SKIRT,
};

export interface Socket {
  name: string;
  position: Vec3;
  forward: Vec3;
}

export interface PackedMesh {
  vertexData: ArrayBuffer;
  indexData: Uint16Array | Uint32Array;
  vertexCount: number;
  indexCount: number;
  triangleCount: number;
  bounds: { min: Vec3; max: Vec3 };
  materials: string[];
  sockets: Socket[];
  warnings: string[];
}

export interface UnpackedVertex {
  position: Vec3;
  normal: Vec3;
  color: [number, number, number, number];
  emissive: [number, number, number, number];
}

const DEFAULT_MATERIAL: GltfMaterial = {
  name: '',
  baseColorFactor: [1, 1, 1, 1],
  metallicFactor: 1,
  roughnessFactor: 1,
  emissiveFactor: [0, 0, 0],
  emissiveStrength: 1,
  hasTexture: false,
};

function componentCount(type: GltfAccessorType): number {
  if (type === 'SCALAR') return 1;
  if (type === 'VEC2') return 2;
  if (type === 'VEC3') return 3;
  return 4;
}
function componentSize(type: number): number {
  if (type === 5121) return 1;
  if (type === 5123) return 2;
  return 4;
}
function componentMax(type: number): number {
  if (type === 5121) return 255;
  if (type === 5123) return 65535;
  return 1;
}
function readAccessor(document: GltfDocument, accessorIndex: number, elementIndex: number, normalize = true): number[] {
  const accessor = document.accessors[accessorIndex];
  if (!accessor) throw new Error(`Accessor ${accessorIndex} is missing while packing.`);
  if (accessor.bufferView === undefined) throw new Error(`Accessor ${accessorIndex} has no bufferView while packing.`);
  const view = document.bufferViews[accessor.bufferView];
  if (!view) throw new Error(`bufferView ${accessor.bufferView} is missing while packing.`);
  const count = componentCount(accessor.type);
  const size = componentSize(accessor.componentType);
  const stride = view.byteStride ?? size * count;
  const start = view.byteOffset + accessor.byteOffset + elementIndex * stride;
  const data = new DataView(document.buffer);
  const values: number[] = [];
  for (let component = 0; component < count; component += 1) {
    const offset = start + component * size;
    let value: number;
    if (accessor.componentType === 5121) value = data.getUint8(offset);
    else if (accessor.componentType === 5123) value = data.getUint16(offset, true);
    else if (accessor.componentType === 5125) value = data.getUint32(offset, true);
    else value = data.getFloat32(offset, true);
    values.push(normalize && accessor.normalized ? value / componentMax(accessor.componentType) : value);
  }
  return values;
}
function normalizeVector(x: number, y: number, z: number, fallback: Vec3 = [0, 0, 1]): Vec3 {
  const length = Math.hypot(x, y, z);
  return length > 0 ? [x / length, y / length, z / length] : fallback;
}
function transformPoint(matrix: Mat4, vector: Vec3): Vec3 {
  return [
    matrix[0]! * vector[0] + matrix[4]! * vector[1] + matrix[8]! * vector[2] + matrix[12]!,
    matrix[1]! * vector[0] + matrix[5]! * vector[1] + matrix[9]! * vector[2] + matrix[13]!,
    matrix[2]! * vector[0] + matrix[6]! * vector[1] + matrix[10]! * vector[2] + matrix[14]!,
  ];
}
function determinant3(matrix: Mat4): number {
  const a = matrix[0]!; const b = matrix[4]!; const c = matrix[8]!;
  const d = matrix[1]!; const e = matrix[5]!; const f = matrix[9]!;
  const g = matrix[2]!; const h = matrix[6]!; const i = matrix[10]!;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}
function transformNormal(matrix: Mat4, vector: Vec3): Vec3 {
  const a = matrix[0]!; const b = matrix[4]!; const c = matrix[8]!;
  const d = matrix[1]!; const e = matrix[5]!; const f = matrix[9]!;
  const g = matrix[2]!; const h = matrix[6]!; const i = matrix[10]!;
  const determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(determinant) < 1e-12) throw new Error('Cannot pack a mesh with a singular node transform for normal inverse-transpose.');
  const r00 = (e * i - f * h) / determinant;
  const r01 = (f * g - d * i) / determinant;
  const r02 = (d * h - e * g) / determinant;
  const r10 = (c * h - b * i) / determinant;
  const r11 = (a * i - c * g) / determinant;
  const r12 = (b * g - a * h) / determinant;
  const r20 = (b * f - c * e) / determinant;
  const r21 = (c * d - a * f) / determinant;
  const r22 = (a * e - b * d) / determinant;
  return normalizeVector(
    r00 * vector[0] + r01 * vector[1] + r02 * vector[2],
    r10 * vector[0] + r11 * vector[1] + r12 * vector[2],
    r20 * vector[0] + r21 * vector[1] + r22 * vector[2],
    [0, 1, 0],
  );
}
function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }
function srgb8(linear: number): number {
  const value = clamp(linear, 0, 1);
  const encoded = value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  return Math.round(clamp(encoded, 0, 1) * 255);
}
function materialClass(name: string): number {
  const lower = name.toLowerCase();
  // rig_<part>_<anything>: villager parts; checked first because the suffix may name a fabric or colour
  const rig = /^rig_(body|head|legl|legr|arml|armr|shinl|shinr|pelvis|forearml|forearmr|hair|skirt)(_|$)/.exec(lower);
  if (rig) return RIG_PARTS[rig[1]!]!;
  if (lower.includes('snow')) return MATERIAL_CLASS.SNOW;
  if (lower.includes('ice')) return MATERIAL_CLASS.ICE;
  if (lower.includes('flame') || lower.includes('fire')) return MATERIAL_CLASS.FLAME;
  if (lower.includes('pine') || lower.includes('foliage') || lower.includes('leaf') || lower.includes('needle')) return MATERIAL_CLASS.FOLIAGE;
  if (lower.includes('bulb')) return MATERIAL_CLASS.BULB;
  if (lower.includes('glass') || lower.includes('window')) return MATERIAL_CLASS.GLASS;
  if (lower.includes('metal') || lower.includes('brass') || lower.includes('iron')) return MATERIAL_CLASS.METAL;
  if (lower.includes('wood')) return MATERIAL_CLASS.WOOD;
  if (lower.includes('stone') || lower.includes('brick') || lower.includes('plaster')) return MATERIAL_CLASS.STONE;
  if (lower.includes('fabric') || lower.includes('ribbon') || lower.includes('cloth')) return MATERIAL_CLASS.FABRIC;
  if (lower.includes('smoke')) return MATERIAL_CLASS.SMOKE;
  return MATERIAL_CLASS.NONE;
}
function materialName(material: GltfMaterial): string { return material.name; }
function writeMaterialColor(material: GltfMaterial, color: number[]): [number, number, number, number] {
  return [
    srgb8((color[0] ?? 1) * material.baseColorFactor[0]),
    srgb8((color[1] ?? 1) * material.baseColorFactor[1]),
    srgb8((color[2] ?? 1) * material.baseColorFactor[2]),
    materialClass(material.name),
  ];
}
function writeEmissive(material: GltfMaterial): [number, number, number, number] {
  const e: Vec3 = [
    material.emissiveFactor[0] * material.emissiveStrength,
    material.emissiveFactor[1] * material.emissiveStrength,
    material.emissiveFactor[2] * material.emissiveStrength,
  ];
  const maximum = Math.max(e[0], e[1], e[2]);
  if (maximum === 0) return [0, 0, 0, 0];
  return [srgb8(e[0] / maximum), srgb8(e[1] / maximum), srgb8(e[2] / maximum), clamp(Math.round(maximum * 16), 0, 255)];
}
function appendPrimitive(
  document: GltfDocument,
  primitive: GltfPrimitive,
  matrix: Mat4,
  positions: number[],
  normals: number[],
  colors: number[],
  emissives: number[],
  indices: number[],
  usedMaterials: string[],
): void {
  const positionIndex = primitive.attributes.POSITION;
  const normalIndex = primitive.attributes.NORMAL;
  if (positionIndex === undefined || normalIndex === undefined) throw new Error('Packed primitive is missing POSITION or NORMAL.');
  const positionAccessor = document.accessors[positionIndex];
  if (!positionAccessor) throw new Error(`Accessor ${positionIndex} is missing while packing positions.`);
  const normalAccessor = document.accessors[normalIndex];
  if (!normalAccessor) throw new Error(`Accessor ${normalIndex} is missing while packing normals.`);
  const colorIndex = primitive.attributes.COLOR_0;
  const material = primitive.material === undefined ? DEFAULT_MATERIAL : document.materials[primitive.material];
  if (!material) throw new Error(`Material ${primitive.material} is missing while packing.`);
  if (material.name && !usedMaterials.includes(materialName(material))) usedMaterials.push(materialName(material));
  const materialColor = writeEmissive(material);
  const baseVertex = positions.length / 3;
  const determinant = determinant3(matrix);
  for (let vertex = 0; vertex < positionAccessor.count; vertex += 1) {
    const sourcePosition = readAccessor(document, positionIndex, vertex, false);
    const sourceNormal = readAccessor(document, normalIndex, vertex, false);
    const position = transformPoint(matrix, [sourcePosition[0]!, sourcePosition[1]!, sourcePosition[2]!]);
    const normal = transformNormal(matrix, [sourceNormal[0]!, sourceNormal[1]!, sourceNormal[2]!]);
    const sourceColor = colorIndex === undefined ? [1, 1, 1] : readAccessor(document, colorIndex, vertex);
    const color = writeMaterialColor(material, sourceColor);
    positions.push(position[0], position[1], position[2]);
    normals.push(normal[0], normal[1], normal[2]);
    colors.push(color[0], color[1], color[2], color[3]);
    emissives.push(materialColor[0], materialColor[1], materialColor[2], materialColor[3]);
  }
  const sourceIndices: number[] = [];
  if (primitive.indices === undefined) {
    for (let index = 0; index < positionAccessor.count; index += 1) sourceIndices.push(index);
  } else {
    const indexAccessor = document.accessors[primitive.indices];
    if (!indexAccessor) throw new Error(`Index accessor ${primitive.indices} is missing while packing.`);
    for (let index = 0; index < indexAccessor.count; index += 1) sourceIndices.push(readAccessor(document, primitive.indices, index, false)[0]!);
  }
  for (let index = 0; index < sourceIndices.length; index += 3) {
    const a = sourceIndices[index]! + baseVertex;
    const b = sourceIndices[index + 1]! + baseVertex;
    const c = sourceIndices[index + 2]! + baseVertex;
    if (a < baseVertex || b < baseVertex || c < baseVertex || a >= baseVertex + positionAccessor.count || b >= baseVertex + positionAccessor.count || c >= baseVertex + positionAccessor.count) throw new Error('Mesh index is outside its primitive vertex range.');
    if (determinant < 0) indices.push(a, c, b);
    else indices.push(a, b, c);
  }
}

export function packGlb(document: GltfDocument): PackedMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const emissives: number[] = [];
  const indices: number[] = [];
  const usedMaterials: string[] = [];
  const sockets: Socket[] = [];
  const visited = new Set<number>();
  const scene = document.scenes[document.scene];
  const visit = (nodeIndex: number): void => {
    if (visited.has(nodeIndex)) return;
    visited.add(nodeIndex);
    const node = document.nodes[nodeIndex];
    if (!node) throw new Error(`Scene node ${nodeIndex} is missing while packing.`);
    if (node.name.startsWith('socket_')) {
      const forward = normalizeVector(node.worldMatrix[8]!, node.worldMatrix[9]!, node.worldMatrix[10]!);
      sockets.push({ name: node.name, position: [node.worldMatrix[12]!, node.worldMatrix[13]!, node.worldMatrix[14]!], forward });
    } else if (node.mesh !== undefined) {
      const mesh = document.meshes[node.mesh];
      if (!mesh) throw new Error(`Node ${nodeIndex} references missing mesh ${node.mesh} while packing.`);
      for (const primitive of mesh.primitives) appendPrimitive(document, primitive, node.worldMatrix, positions, normals, colors, emissives, indices, usedMaterials);
    }
    for (const child of node.children) visit(child);
  };
  if (scene) for (const node of scene.nodes) visit(node);

  const vertexCount = positions.length / 3;
  const vertexData = new ArrayBuffer(vertexCount * VERTEX_STRIDE);
  const data = new DataView(vertexData);
  const minimum: Vec3 = [Infinity, Infinity, Infinity];
  const maximum: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const offset = vertex * VERTEX_STRIDE;
    const positionOffset = vertex * 3;
    for (let component = 0; component < 3; component += 1) {
      const value = positions[positionOffset + component]!;
      if (!Number.isFinite(value)) throw new Error(`Vertex ${vertex} position is not finite.`);
      data.setFloat32(offset + component * 4, value, true);
      minimum[component] = Math.min(minimum[component]!, value);
      maximum[component] = Math.max(maximum[component]!, value);
      data.setFloat32(offset + 12 + component * 4, normals[positionOffset + component]!, true);
    }
    const colorOffset = vertex * 4;
    for (let component = 0; component < 4; component += 1) {
      data.setUint8(offset + 24 + component, colors[colorOffset + component]!);
      data.setUint8(offset + 28 + component, emissives[colorOffset + component]!);
    }
  }
  const IndexArray = vertexCount <= 65535 ? Uint16Array : Uint32Array;
  const indexCount = indices.length;
  // Uint16 index bytes must be 4-byte aligned. The trailing repeated index is
  // padding only; indexCount and triangleCount always describe real geometry.
  const paddedLength = IndexArray === Uint16Array && indices.length % 2 === 1 ? indices.length + 1 : indices.length;
  const indexData = new IndexArray(paddedLength);
  indexData.set(indices);
  if (paddedLength !== indexCount) indexData[indexCount] = indices[indexCount - 1]!;
  return {
    vertexData,
    indexData,
    vertexCount,
    indexCount,
    triangleCount: indexCount / 3,
    bounds: vertexCount === 0 ? { min: [0, 0, 0], max: [0, 0, 0] } : { min: minimum, max: maximum },
    materials: usedMaterials,
    sockets,
    warnings: [...document.warnings],
  };
}

export function unpackVertex(packed: PackedMesh, index: number): UnpackedVertex {
  if (!Number.isInteger(index) || index < 0 || index >= packed.vertexCount) throw new RangeError(`Vertex index ${index} is outside the packed mesh.`);
  const data = new DataView(packed.vertexData);
  const offset = index * VERTEX_STRIDE;
  return {
    position: [data.getFloat32(offset, true), data.getFloat32(offset + 4, true), data.getFloat32(offset + 8, true)],
    normal: [data.getFloat32(offset + 12, true), data.getFloat32(offset + 16, true), data.getFloat32(offset + 20, true)],
    color: [data.getUint8(offset + 24), data.getUint8(offset + 25), data.getUint8(offset + 26), data.getUint8(offset + 27)],
    emissive: [data.getUint8(offset + 28), data.getUint8(offset + 29), data.getUint8(offset + 30), data.getUint8(offset + 31)],
  };
}
