/** Strict, dependency-free GLB 2.0 subset loader used by the December runtime. */

export const KHR_MATERIALS_EMISSIVE_STRENGTH = 'KHR_materials_emissive_strength';
export type GltfAccessorType = 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4';
export type Vec3 = [number, number, number];
export type Vec4 = [number, number, number, number];
export type Quat = [number, number, number, number];
export type Mat4 = number[];

export class GlbError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GlbError';
  }
}

export interface GltfBufferView { buffer: number; byteOffset: number; byteLength: number; byteStride?: number }
export interface GltfAccessor {
  bufferView?: number;
  byteOffset: number;
  componentType: number;
  normalized: boolean;
  count: number;
  type: GltfAccessorType;
}
export interface GltfPrimitive { attributes: Record<string, number>; indices?: number; material?: number; mode: number }
export interface GltfMesh { name: string; primitives: GltfPrimitive[] }
export interface GltfMaterial {
  name: string;
  baseColorFactor: Vec4;
  metallicFactor: number;
  roughnessFactor: number;
  emissiveFactor: Vec3;
  emissiveStrength: number;
  hasTexture: boolean;
}
export interface GltfNode {
  name: string;
  mesh?: number;
  children: number[];
  translation: Vec3;
  rotation: Quat;
  scale: Vec3;
  localMatrix: Mat4;
  worldMatrix: Mat4;
}
export interface GltfScene { nodes: number[] }
export interface GltfDocument {
  /** The GLB BIN chunk, including its GLB padding bytes. */
  buffer: ArrayBuffer;
  bufferViews: GltfBufferView[];
  accessors: GltfAccessor[];
  meshes: GltfMesh[];
  materials: GltfMaterial[];
  nodes: GltfNode[];
  scenes: GltfScene[];
  scene: number;
  warnings: string[];
}

interface JsonObject { [key: string]: unknown }
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

function fail(message: string): never { throw new GlbError(message) }
function object(value: unknown, context: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${context} must be an object.`);
  return value as JsonObject;
}
function array(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) fail(`${context} must be an array.`);
  return value;
}
function optionalArray(value: JsonObject, key: string, context: string): unknown[] | undefined {
  return value[key] === undefined ? undefined : array(value[key], `${context}.${key}`);
}
function numberValue(value: unknown, context: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${context} must be a finite number.`);
  return value;
}
function integer(value: unknown, context: string): number {
  const result = numberValue(value, context);
  if (!Number.isInteger(result)) fail(`${context} must be an integer.`);
  return result;
}
function nonNegative(value: unknown, context: string): number {
  const result = integer(value, context);
  if (result < 0) fail(`${context} must not be negative.`);
  return result;
}
function stringValue(value: unknown, context: string): string {
  if (typeof value !== 'string') fail(`${context} must be a string.`);
  return value;
}
function strings(value: unknown, context: string): string[] {
  return array(value, context).map((item, index) => stringValue(item, `${context}[${index}]`));
}
function numericArray(value: unknown, length: number, context: string): number[] {
  const result = array(value, context);
  if (result.length !== length) fail(`${context} must contain exactly ${length} numbers.`);
  return result.map((item, index) => numberValue(item, `${context}[${index}]`));
}
function componentCount(type: GltfAccessorType): number {
  if (type === 'SCALAR') return 1;
  if (type === 'VEC2') return 2;
  if (type === 'VEC3') return 3;
  return 4;
}
function componentSize(type: number): number {
  if (type === 5121) return 1;
  if (type === 5123) return 2;
  if (type === 5125 || type === 5126) return 4;
  fail(`Unsupported accessor componentType ${type}; expected FLOAT, UNSIGNED_BYTE, UNSIGNED_SHORT or UNSIGNED_INT.`);
}
function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function hasTexture(value: JsonObject): boolean {
  for (const [key, child] of Object.entries(value)) {
    if (key.toLowerCase().endsWith('texture') && isRecord(child)) return true;
    if (key === 'extensions' && isRecord(child) && hasTexture(child)) return true;
  }
  return false;
}
function identity(): Mat4 { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
function multiply(a: Mat4, b: Mat4): Mat4 {
  const result = new Array<number>(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      result[column * 4 + row] = a[row]! * b[column * 4]!
        + a[row + 4]! * b[column * 4 + 1]!
        + a[row + 8]! * b[column * 4 + 2]!
        + a[row + 12]! * b[column * 4 + 3]!;
    }
  }
  return result;
}
function trs(translation: Vec3, rotation: Quat, scale: Vec3): Mat4 {
  let [x, y, z, w] = rotation;
  const length = Math.hypot(x, y, z, w);
  if (length > 0) { x /= length; y /= length; z /= length; w /= length } else { x = 0; y = 0; z = 0; w = 1 }
  const xx = x * x; const yy = y * y; const zz = z * z;
  const xy = x * y; const xz = x * z; const yz = y * z;
  const wx = w * x; const wy = w * y; const wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * scale[0]!, (2 * (xy + wz)) * scale[0]!, (2 * (xz - wy)) * scale[0]!, 0,
    (2 * (xy - wz)) * scale[1]!, (1 - 2 * (xx + zz)) * scale[1]!, (2 * (yz + wx)) * scale[1]!, 0,
    (2 * (xz + wy)) * scale[2]!, (2 * (yz - wx)) * scale[2]!, (1 - 2 * (xx + yy)) * scale[2]!, 0,
    translation[0]!, translation[1]!, translation[2]!, 1,
  ];
}
function checkAccessorBounds(accessor: GltfAccessor, index: number, views: GltfBufferView[]): void {
  if (accessor.bufferView === undefined) return;
  const view = views[accessor.bufferView];
  if (!view) fail(`Accessor ${index} references missing bufferView ${accessor.bufferView}.`);
  const elementSize = componentSize(accessor.componentType) * componentCount(accessor.type);
  const stride = view.byteStride ?? elementSize;
  if (stride < elementSize) fail(`Accessor ${index} has byteStride ${stride}, smaller than its ${elementSize}-byte element.`);
  if (accessor.byteOffset > view.byteLength) fail(`Accessor ${index} byteOffset exceeds bufferView ${accessor.bufferView}.`);
  const required = accessor.count === 0 ? accessor.byteOffset : accessor.byteOffset + (accessor.count - 1) * stride + elementSize;
  if (required > view.byteLength) fail(`Accessor ${index} data exceeds bufferView ${accessor.bufferView}.`);
}
function accessorIndex(value: unknown, context: string, accessors: GltfAccessor[]): number {
  const index = nonNegative(value, context);
  if (!accessors[index]) fail(`${context} references missing accessor ${index}.`);
  return index;
}
function requiredAttribute(primitive: GltfPrimitive, semantic: string, mesh: number, primitiveIndex: number, accessors: GltfAccessor[]): GltfAccessor {
  const index = primitive.attributes[semantic];
  if (index === undefined) fail(`Mesh ${mesh} primitive ${primitiveIndex} is missing required ${semantic}.`);
  const result = accessors[index];
  if (!result) fail(`Mesh ${mesh} primitive ${primitiveIndex} ${semantic} references missing accessor ${index}.`);
  if (result.bufferView === undefined) fail(`Mesh ${mesh} primitive ${primitiveIndex} ${semantic} accessor has no bufferView.`);
  return result;
}
function validatePrimitive(primitive: GltfPrimitive, mesh: number, primitiveIndex: number, accessors: GltfAccessor[], materials: GltfMaterial[]): void {
  const position = requiredAttribute(primitive, 'POSITION', mesh, primitiveIndex, accessors);
  if (position.type !== 'VEC3' || position.componentType !== 5126) fail(`Mesh ${mesh} primitive ${primitiveIndex} POSITION must be a FLOAT VEC3 accessor.`);
  const normal = requiredAttribute(primitive, 'NORMAL', mesh, primitiveIndex, accessors);
  if (normal.type !== 'VEC3' || normal.componentType !== 5126) fail(`Mesh ${mesh} primitive ${primitiveIndex} NORMAL must be a FLOAT VEC3 accessor.`);
  if (position.count !== normal.count) fail(`Mesh ${mesh} primitive ${primitiveIndex} POSITION and NORMAL counts differ.`);
  const colorIndex = primitive.attributes.COLOR_0;
  if (colorIndex !== undefined) {
    const color = accessors[colorIndex];
    if (!color) fail(`Mesh ${mesh} primitive ${primitiveIndex} COLOR_0 references missing accessor ${colorIndex}.`);
    const validType = color.type === 'VEC3' || color.type === 'VEC4';
    const validComponent = color.componentType === 5126 || ((color.componentType === 5121 || color.componentType === 5123) && color.normalized);
    if (!validType || !validComponent) fail(`Mesh ${mesh} primitive ${primitiveIndex} COLOR_0 must be FLOAT or normalized UNSIGNED_BYTE/UNSIGNED_SHORT VEC3/VEC4.`);
    if (color.count !== position.count) fail(`Mesh ${mesh} primitive ${primitiveIndex} POSITION and COLOR_0 counts differ.`);
  }
  const texcoordIndex = primitive.attributes.TEXCOORD_0;
  if (texcoordIndex !== undefined) {
    const texcoord = accessors[texcoordIndex];
    if (!texcoord) fail(`Mesh ${mesh} primitive ${primitiveIndex} TEXCOORD_0 references missing accessor ${texcoordIndex}.`);
    if (texcoord.type !== 'VEC2') fail(`Mesh ${mesh} primitive ${primitiveIndex} TEXCOORD_0 must be a VEC2 accessor.`);
  }
  if (primitive.indices !== undefined) {
    const indices = accessors[primitive.indices];
    if (!indices) fail(`Mesh ${mesh} primitive ${primitiveIndex} references missing index accessor ${primitive.indices}.`);
    if (indices.bufferView === undefined) fail(`Mesh ${mesh} primitive ${primitiveIndex} index accessor has no bufferView.`);
    if (indices.type !== 'SCALAR' || ![5121, 5123, 5125].includes(indices.componentType)) fail(`Mesh ${mesh} primitive ${primitiveIndex} indices must be an unsigned scalar accessor.`);
    if (indices.count % 3 !== 0) fail(`Mesh ${mesh} primitive ${primitiveIndex} index count must be a multiple of 3.`);
  } else if (position.count % 3 !== 0) {
    fail(`Mesh ${mesh} primitive ${primitiveIndex} non-indexed vertex count must be a multiple of 3.`);
  }
  if (primitive.material !== undefined && !materials[primitive.material]) fail(`Mesh ${mesh} primitive ${primitiveIndex} references missing material ${primitive.material}.`);
}
function parseMaterials(root: JsonObject, warnings: string[]): GltfMaterial[] {
  const values = optionalArray(root, 'materials', 'glTF') ?? [];
  return values.map((value, index) => {
    const material = object(value, `materials[${index}]`);
    const pbr = material.pbrMetallicRoughness === undefined ? {} : object(material.pbrMetallicRoughness, `materials[${index}].pbrMetallicRoughness`);
    const base = material.pbrMetallicRoughness === undefined || pbr.baseColorFactor === undefined ? [1, 1, 1, 1] : numericArray(pbr.baseColorFactor, 4, `materials[${index}].pbrMetallicRoughness.baseColorFactor`);
    const emissive = material.emissiveFactor === undefined ? [0, 0, 0] : numericArray(material.emissiveFactor, 3, `materials[${index}].emissiveFactor`);
    const metallic = pbr.metallicFactor === undefined ? 1 : numberValue(pbr.metallicFactor, `materials[${index}].pbrMetallicRoughness.metallicFactor`);
    const roughness = pbr.roughnessFactor === undefined ? 1 : numberValue(pbr.roughnessFactor, `materials[${index}].pbrMetallicRoughness.roughnessFactor`);
    const extensions = material.extensions === undefined ? undefined : object(material.extensions, `materials[${index}].extensions`);
    let strength = 1;
    const extensionValue = extensions?.[KHR_MATERIALS_EMISSIVE_STRENGTH];
    if (extensionValue !== undefined) {
      const extension = object(extensionValue, `materials[${index}].extensions.${KHR_MATERIALS_EMISSIVE_STRENGTH}`);
      strength = numberValue(extension.emissiveStrength, `materials[${index}].extensions.${KHR_MATERIALS_EMISSIVE_STRENGTH}.emissiveStrength`);
      if (strength < 0) fail(`materials[${index}].extensions.${KHR_MATERIALS_EMISSIVE_STRENGTH}.emissiveStrength must not be negative.`);
    }
    const name = material.name === undefined ? '' : stringValue(material.name, `materials[${index}].name`);
    const textured = hasTexture(material) || hasTexture(pbr);
    if (textured) warnings.push(`Material ${index}${name ? ` ("${name}")` : ''} references a texture; textures are not supported in this subset.`);
    return {
      name,
      baseColorFactor: [base[0]!, base[1]!, base[2]!, base[3]!],
      metallicFactor: metallic,
      roughnessFactor: roughness,
      emissiveFactor: [emissive[0]!, emissive[1]!, emissive[2]!],
      emissiveStrength: strength,
      hasTexture: textured,
    };
  });
}
function parseNodes(root: JsonObject, meshes: GltfMesh[]): GltfNode[] {
  const values = optionalArray(root, 'nodes', 'glTF') ?? [];
  const nodes = values.map((value, index): GltfNode => {
    const node = object(value, `nodes[${index}]`);
    const t = node.translation === undefined ? [0, 0, 0] : numericArray(node.translation, 3, `nodes[${index}].translation`);
    const r = node.rotation === undefined ? [0, 0, 0, 1] : numericArray(node.rotation, 4, `nodes[${index}].rotation`);
    const s = node.scale === undefined ? [1, 1, 1] : numericArray(node.scale, 3, `nodes[${index}].scale`);
    const translation: Vec3 = [t[0]!, t[1]!, t[2]!];
    const rotation: Quat = [r[0]!, r[1]!, r[2]!, r[3]!];
    const scale: Vec3 = [s[0]!, s[1]!, s[2]!];
    const matrix = node.matrix === undefined ? undefined : numericArray(node.matrix, 16, `nodes[${index}].matrix`);
    const mesh = node.mesh === undefined ? undefined : nonNegative(node.mesh, `nodes[${index}].mesh`);
    if (mesh !== undefined && !meshes[mesh]) fail(`nodes[${index}] references missing mesh ${mesh}.`);
    const childValues = node.children === undefined ? [] : array(node.children, `nodes[${index}].children`);
    return {
      name: node.name === undefined ? '' : stringValue(node.name, `nodes[${index}].name`),
      mesh,
      children: childValues.map((child, childIndex) => nonNegative(child, `nodes[${index}].children[${childIndex}]`)),
      translation,
      rotation,
      scale,
      localMatrix: matrix ?? trs(translation, rotation, scale),
      worldMatrix: identity(),
    };
  });
  const parents = new Array<number>(nodes.length).fill(-1);
  for (let index = 0; index < nodes.length; index += 1) {
    for (const child of nodes[index]!.children) {
      if (!nodes[child]) fail(`nodes[${index}] references missing child node ${child}.`);
      if (parents[child] !== -1) fail(`Node ${child} has more than one parent (${parents[child]} and ${index}).`);
      parents[child] = index;
    }
  }
  return nodes;
}
function computeWorld(nodes: GltfNode[], scenes: GltfScene[]): void {
  const state = new Array<number>(nodes.length).fill(0);
  const visit = (index: number, parent: Mat4 | undefined): void => {
    if (state[index] === 1) fail(`Node hierarchy contains a cycle at node ${index}.`);
    if (state[index] === 2) return;
    const node = nodes[index];
    if (!node) fail(`Node ${index} is missing while computing world matrices.`);
    state[index] = 1;
    node.worldMatrix = parent ? multiply(parent, node.localMatrix) : [...node.localMatrix];
    for (const child of node.children) visit(child, node.worldMatrix);
    state[index] = 2;
  };
  for (const scene of scenes) for (const node of scene.nodes) {
    if (!nodes[node]) fail(`Scene references missing node ${node}.`);
    visit(node, undefined);
  }
  for (let index = 0; index < nodes.length; index += 1) if (state[index] === 0) visit(index, undefined);
}

export function parseGlb(buffer: ArrayBuffer): GltfDocument {
  if (buffer.byteLength < 12) fail(`GLB header is truncated: expected 12 bytes, got ${buffer.byteLength}.`);
  const view = new DataView(buffer);
  if (view.getUint8(0) !== 0x67 || view.getUint8(1) !== 0x6c || view.getUint8(2) !== 0x54 || view.getUint8(3) !== 0x46) fail("Invalid GLB magic: expected 'glTF'.");
  const version = view.getUint32(4, true);
  if (version !== 2) fail(`Unsupported GLB version ${version}; expected version 2.`);
  const totalLength = view.getUint32(8, true);
  if (totalLength % 4 !== 0) fail(`GLB total length ${totalLength} is not 4-byte aligned.`);
  if (totalLength !== buffer.byteLength) fail(`GLB total length ${totalLength} does not match buffer length ${buffer.byteLength}.`);
  let offset = 12;
  if (offset + 8 > totalLength) fail('GLB is truncated before the JSON chunk header.');
  const jsonLength = view.getUint32(offset, true);
  if (view.getUint32(offset + 4, true) !== JSON_CHUNK) fail('The first GLB chunk must be a JSON chunk.');
  if (jsonLength % 4 !== 0) fail(`GLB JSON chunk length ${jsonLength} is not 4-byte aligned.`);
  const jsonStart = offset + 8;
  const jsonEnd = jsonStart + jsonLength;
  if (jsonEnd > totalLength) fail(`GLB JSON chunk is truncated: ends at ${jsonEnd}, buffer ends at ${totalLength}.`);
  let jsonText: string;
  try {
    jsonText = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(buffer, jsonStart, jsonLength)).replace(/\u0000+$/g, '').trim();
  } catch {
    fail('GLB JSON chunk is not valid UTF-8.');
  }
  let root: JsonObject;
  try { root = object(JSON.parse(jsonText) as unknown, 'GLB JSON') } catch (error) {
    if (error instanceof GlbError) throw error;
    fail(`GLB JSON chunk is invalid: ${error instanceof Error ? error.message : String(error)}.`);
  }
  offset = jsonEnd;
  let bin = new ArrayBuffer(0);
  let sawBin = false;
  while (offset < totalLength) {
    if (offset + 8 > totalLength) fail('GLB is truncated in a chunk header.');
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (length % 4 !== 0) fail(`GLB chunk at byte ${offset} has unaligned length ${length}.`);
    const start = offset + 8;
    const end = start + length;
    if (end > totalLength) fail(`GLB chunk at byte ${offset} is truncated: ends at ${end}, buffer ends at ${totalLength}.`);
    if (type !== BIN_CHUNK || sawBin) fail('GLB may contain only one optional BIN chunk after the JSON chunk.');
    bin = buffer.slice(start, end);
    sawBin = true;
    offset = end;
  }
  const warnings: string[] = [];
  const required = root.extensionsRequired === undefined ? [] : strings(root.extensionsRequired, 'glTF.extensionsRequired');
  const unsupported = required.filter((name) => name !== KHR_MATERIALS_EMISSIVE_STRENGTH);
  if (unsupported.length > 0) fail(`Unsupported required glTF extensions: ${unsupported.join(', ')}.`);
  const used = root.extensionsUsed === undefined ? [] : strings(root.extensionsUsed, 'glTF.extensionsUsed');
  for (const name of used) if (name !== KHR_MATERIALS_EMISSIVE_STRENGTH) warnings.push(`Unknown glTF extension used: ${name}.`);

  const bufferValues = root.buffers === undefined ? [] : array(root.buffers, 'glTF.buffers');
  if (bufferValues.length > 1) fail(`GLB subset supports one BIN buffer, but glTF declares ${bufferValues.length}.`);
  if (bufferValues.length === 0 && bin.byteLength > 0) fail('GLB has a BIN chunk but glTF declares no buffer.');
  let declaredLength = 0;
  if (bufferValues.length === 1) {
    const bufferObject = object(bufferValues[0], 'buffers[0]');
    if (bufferObject.uri !== undefined) fail('External buffer URI is not supported; GLB data must be in the BIN chunk (data URIs are also rejected).');
    declaredLength = nonNegative(bufferObject.byteLength, 'buffers[0].byteLength');
    if (declaredLength > bin.byteLength) fail(`buffers[0].byteLength ${declaredLength} exceeds BIN chunk length ${bin.byteLength}.`);
  }
  const viewValues = optionalArray(root, 'bufferViews', 'glTF') ?? [];
  const bufferViews = viewValues.map((value, index): GltfBufferView => {
    const viewObject = object(value, `bufferViews[${index}]`);
    const buffer = nonNegative(viewObject.buffer, `bufferViews[${index}].buffer`);
    if (buffer !== 0 || bufferValues.length === 0) fail(`bufferViews[${index}] must reference the GLB BIN buffer at index 0.`);
    const byteOffset = viewObject.byteOffset === undefined ? 0 : nonNegative(viewObject.byteOffset, `bufferViews[${index}].byteOffset`);
    const byteLength = nonNegative(viewObject.byteLength, `bufferViews[${index}].byteLength`);
    const byteStride = viewObject.byteStride === undefined ? undefined : nonNegative(viewObject.byteStride, `bufferViews[${index}].byteStride`);
    if (byteStride !== undefined && (byteStride < 1 || byteStride > 255)) fail(`bufferViews[${index}].byteStride must be between 1 and 255.`);
    if (byteOffset + byteLength > declaredLength) fail(`bufferViews[${index}] exceeds buffers[0].byteLength.`);
    return byteStride === undefined ? { buffer, byteOffset, byteLength } : { buffer, byteOffset, byteLength, byteStride };
  });
  const accessorValues = optionalArray(root, 'accessors', 'glTF') ?? [];
  const accessors = accessorValues.map((value, index): GltfAccessor => {
    const accessorObject = object(value, `accessors[${index}]`);
    if (accessorObject.sparse !== undefined) fail(`Accessor ${index} uses sparse storage, which is not supported.`);
    const componentType = integer(accessorObject.componentType, `accessors[${index}].componentType`);
    componentSize(componentType);
    const type = stringValue(accessorObject.type, `accessors[${index}].type`);
    if (!['SCALAR', 'VEC2', 'VEC3', 'VEC4'].includes(type)) fail(`Accessor ${index} type ${type} is not supported; expected SCALAR, VEC2, VEC3 or VEC4.`);
    const bufferView = accessorObject.bufferView === undefined ? undefined : nonNegative(accessorObject.bufferView, `accessors[${index}].bufferView`);
    if (bufferView !== undefined && !bufferViews[bufferView]) fail(`Accessor ${index} references missing bufferView ${bufferView}.`);
    const normalized = accessorObject.normalized === undefined ? false : accessorObject.normalized;
    if (typeof normalized !== 'boolean') fail(`accessors[${index}].normalized must be a boolean.`);
    const result: GltfAccessor = {
      bufferView,
      byteOffset: accessorObject.byteOffset === undefined ? 0 : nonNegative(accessorObject.byteOffset, `accessors[${index}].byteOffset`),
      componentType,
      normalized,
      count: nonNegative(accessorObject.count, `accessors[${index}].count`),
      type: type as GltfAccessorType,
    };
    checkAccessorBounds(result, index, bufferViews);
    return result;
  });
  const materials = parseMaterials(root, warnings);
  const meshValues = optionalArray(root, 'meshes', 'glTF') ?? [];
  const meshes = meshValues.map((value, meshIndex): GltfMesh => {
    const meshObject = object(value, `meshes[${meshIndex}]`);
    const primitiveValues = array(meshObject.primitives, `meshes[${meshIndex}].primitives`);
    const primitives = primitiveValues.map((value, primitiveIndex): GltfPrimitive => {
      const primitiveObject = object(value, `meshes[${meshIndex}].primitives[${primitiveIndex}]`);
      const attributesObject = object(primitiveObject.attributes, `meshes[${meshIndex}].primitives[${primitiveIndex}].attributes`);
      const attributes: Record<string, number> = {};
      for (const [semantic, accessorValue] of Object.entries(attributesObject)) {
        if (!['POSITION', 'NORMAL', 'COLOR_0', 'TEXCOORD_0'].includes(semantic)) fail(`Mesh ${meshIndex} primitive ${primitiveIndex} uses unsupported attribute ${semantic}.`);
        attributes[semantic] = accessorIndex(accessorValue, `meshes[${meshIndex}].primitives[${primitiveIndex}].attributes.${semantic}`, accessors);
      }
      const primitive: GltfPrimitive = { attributes, mode: primitiveObject.mode === undefined ? 4 : integer(primitiveObject.mode, `meshes[${meshIndex}].primitives[${primitiveIndex}].mode`) };
      if (primitive.mode !== 4) fail(`Mesh ${meshIndex} primitive ${primitiveIndex} mode ${primitive.mode} is unsupported; only TRIANGLES (4) is allowed.`);
      if (primitiveObject.indices !== undefined) primitive.indices = accessorIndex(primitiveObject.indices, `meshes[${meshIndex}].primitives[${primitiveIndex}].indices`, accessors);
      if (primitiveObject.material !== undefined) primitive.material = nonNegative(primitiveObject.material, `meshes[${meshIndex}].primitives[${primitiveIndex}].material`);
      validatePrimitive(primitive, meshIndex, primitiveIndex, accessors, materials);
      return primitive;
    });
    return { name: meshObject.name === undefined ? '' : stringValue(meshObject.name, `meshes[${meshIndex}].name`), primitives };
  });
  const nodes = parseNodes(root, meshes);
  const sceneValues = optionalArray(root, 'scenes', 'glTF');
  const scenes = (sceneValues ?? [{ nodes: [] }]).map((value, sceneIndex): GltfScene => {
    const sceneObject = object(value, `scenes[${sceneIndex}]`);
    const values = sceneObject.nodes === undefined ? [] : array(sceneObject.nodes, `scenes[${sceneIndex}].nodes`);
    return { nodes: values.map((node, nodeIndex) => nonNegative(node, `scenes[${sceneIndex}].nodes[${nodeIndex}]`)) };
  });
  const scene = root.scene === undefined ? 0 : nonNegative(root.scene, 'glTF.scene');
  if (!scenes[scene]) fail(`glTF.scene ${scene} references a missing scene.`);
  computeWorld(nodes, scenes);
  return { buffer: bin, bufferViews, accessors, meshes, materials, nodes, scenes, scene, warnings };
}
