import { describe, expect, it } from 'vitest';
import { parseGlb } from '../../src/engine/assets/glb';
import { MATERIAL_CLASS, packGlb, unpackVertex } from '../../src/engine/assets/pack';
import { makeGlb } from './fixtures/makeGlb';

const TRIANGLE_POSITIONS = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const TRIANGLE_NORMALS = [0, 0, 1, 0, 0, 1, 0, 0, 1];

function floatBytes(values: number[]): Uint8Array {
  const result = new Uint8Array(values.length * 4);
  new Float32Array(result.buffer).set(values);
  return result;
}
function uint16Bytes(values: number[]): Uint8Array {
  const result = new Uint8Array(values.length * 2);
  new Uint16Array(result.buffer).set(values);
  return result;
}
function concat(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}
function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }

interface TriangleFixture { json: Record<string, unknown>; binary: Uint8Array; glb: ArrayBuffer }

function triangleFixture(options: {
  material?: Record<string, unknown>;
  node?: Record<string, unknown>;
  color?: { componentType: number; type: 'VEC3' | 'VEC4'; normalized: boolean; values: number[] };
  stride?: number;
} = {}): TriangleFixture {
  const positionBytes = floatBytes(TRIANGLE_POSITIONS);
  const normalBytes = floatBytes(TRIANGLE_NORMALS);
  let binary: Uint8Array;
  let bufferViews: Record<string, unknown>[];
  let accessors: Record<string, unknown>[];
  const attributes: Record<string, number> = { POSITION: 0, NORMAL: 1 };
  if (options.stride) {
    const interleaved = new Uint8Array(options.stride * 3);
    for (let vertex = 0; vertex < 3; vertex += 1) {
      interleaved.set(positionBytes.subarray(vertex * 12, vertex * 12 + 12), vertex * options.stride);
      interleaved.set(normalBytes.subarray(vertex * 12, vertex * 12 + 12), vertex * options.stride + 12);
    }
    binary = interleaved;
    bufferViews = [{ buffer: 0, byteLength: binary.byteLength, byteStride: options.stride }];
    accessors = [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 0, byteOffset: 12, componentType: 5126, count: 3, type: 'VEC3' },
    ];
  } else {
    binary = concat(positionBytes, normalBytes, uint16Bytes([0, 1, 2]));
    bufferViews = [
      { buffer: 0, byteOffset: 0, byteLength: positionBytes.byteLength },
      { buffer: 0, byteOffset: positionBytes.byteLength, byteLength: normalBytes.byteLength },
      { buffer: 0, byteOffset: positionBytes.byteLength + normalBytes.byteLength, byteLength: 6 },
    ];
    accessors = [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' },
    ];
  }
  if (options.color) {
    const colorBytes = options.color.componentType === 5126
      ? floatBytes(options.color.values)
      : options.color.componentType === 5121
        ? Uint8Array.from(options.color.values)
        : new Uint8Array(new Uint16Array(options.color.values).buffer);
    const colorOffset = binary.byteLength;
    binary = concat(binary, colorBytes);
    bufferViews.push({ buffer: 0, byteOffset: colorOffset, byteLength: colorBytes.byteLength });
    accessors.push({ bufferView: bufferViews.length - 1, componentType: options.color.componentType, count: 3, type: options.color.type, normalized: options.color.normalized });
    attributes.COLOR_0 = accessors.length - 1;
  }
  const json: Record<string, unknown> = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: binary.byteLength }],
    bufferViews,
    accessors,
    materials: options.material ? [options.material] : [],
    meshes: [{ primitives: [{ attributes, indices: options.stride ? undefined : 2, ...(options.material ? { material: 0 } : {}) }] }],
    nodes: [{ mesh: 0, ...(options.node ?? {}) }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
  return { json, binary, glb: makeGlb(json, binary, { padding: 1, stride: options.stride ?? 1 }) };
}

function parseFixture(fixture: TriangleFixture): ReturnType<typeof parseGlb> {
  return parseGlb(fixture.glb);
}

function expectGlbError(buffer: ArrayBuffer, pattern: RegExp): void {
  expect(() => parseGlb(buffer)).toThrowError(pattern);
}

describe('GLB subset parser and packer', () => {
  it('parses and packs a valid normal triangle with padded Uint16 indices', () => {
    const packed = packGlb(parseFixture(triangleFixture()));
    expect(packed.vertexCount).toBe(3);
    expect(packed.indexCount).toBe(3);
    expect(packed.triangleCount).toBe(1);
    expect(packed.indexData).toBeInstanceOf(Uint16Array);
    expect(packed.indexData.byteLength % 4).toBe(0);
    expect(Array.from(packed.indexData)).toEqual([0, 1, 2, 2]);
    expect(packed.bounds).toEqual({ min: [0, 0, 0], max: [1, 1, 0] });
    expect(unpackVertex(packed, 1).normal).toEqual([0, 0, 1]);
  });

  it('bakes node translation, rotation and scale into positions and inverse-transpose normals', () => {
    const fixture = triangleFixture({ node: { translation: [10, 2, 3], rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], scale: [2, 1, 1] } });
    const packed = packGlb(parseFixture(fixture));
    expect(unpackVertex(packed, 1).position).toEqual([10, 4, 3]);
    expect(unpackVertex(packed, 1).normal).toEqual([0, 0, 1]);
  });

  it('flips triangle winding for a negative node determinant', () => {
    const packed = packGlb(parseFixture(triangleFixture({ node: { scale: [-1, 1, 1] } })));
    expect(Array.from(packed.indexData).slice(0, 3)).toEqual([0, 2, 1]);
  });

  it('decodes float VEC4, normalized u8 VEC3 and normalized u16 VEC4 colors', () => {
    const floatColor = packGlb(parseFixture(triangleFixture({ color: { componentType: 5126, type: 'VEC4', normalized: false, values: [0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 1] } })));
    expect(unpackVertex(floatColor, 0).color.slice(0, 3)).toEqual([188, 188, 188]);
    const u8 = packGlb(parseFixture(triangleFixture({ color: { componentType: 5121, type: 'VEC3', normalized: true, values: [255, 128, 0, 255, 128, 0, 255, 128, 0] } })));
    expect(unpackVertex(u8, 0).color.slice(0, 3)).toEqual([255, 188, 0]);
    const u16 = packGlb(parseFixture(triangleFixture({ color: { componentType: 5123, type: 'VEC4', normalized: true, values: [32768, 0, 65535, 65535, 32768, 0, 65535, 65535, 32768, 0, 65535, 65535] } })));
    expect(unpackVertex(u16, 0).color.slice(0, 3)).toEqual([188, 0, 255]);
  });

  it('multiplies vertex and material colors and encodes emissive strength', () => {
    const fixture = triangleFixture({ material: {
      name: 'Snow Lamp',
      pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 1, 1] },
      emissiveFactor: [0.5, 0.25, 0],
      extensions: { KHR_materials_emissive_strength: { emissiveStrength: 4 } },
    }, color: { componentType: 5126, type: 'VEC3', normalized: false, values: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] } });
    const packed = packGlb(parseFixture(fixture));
    expect(unpackVertex(packed, 0).color).toEqual([188, 137, 188, MATERIAL_CLASS.SNOW]);
    expect(unpackVertex(packed, 0).emissive).toEqual([255, 188, 0, 32]);
  });

  it('maps material classes in the required priority order', () => {
    const names = ['snow pine', 'pine', 'glass', 'brass', 'wood', 'brick', 'ribbon', 'smoke', 'plain'];
    const positionBytes = floatBytes([...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS, ...TRIANGLE_POSITIONS]);
    const normalBytes = floatBytes([...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS, ...TRIANGLE_NORMALS]);
    const binary = concat(positionBytes, normalBytes);
    const views = [{ buffer: 0, byteOffset: 0, byteLength: positionBytes.byteLength }, { buffer: 0, byteOffset: positionBytes.byteLength, byteLength: normalBytes.byteLength }];
    const json: Record<string, unknown> = {
      asset: { version: '2.0' }, buffers: [{ byteLength: binary.byteLength }], bufferViews: views,
      accessors: [{ bufferView: 0, componentType: 5126, count: 27, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 27, type: 'VEC3' }],
      materials: names.map((name) => ({ name })),
      meshes: names.map((_, index) => ({ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: index }] })),
      nodes: names.map((_, index) => ({ mesh: index })), scenes: [{ nodes: names.map((_, index) => index) }], scene: 0,
    };
    const packed = packGlb(parseGlb(makeGlb(json, binary)));
    expect(names.map((_, index) => unpackVertex(packed, index * 27).color[3])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 0]);
  });

  it('maps villager rig parts, ice and flame (rig prefix wins over the fabric suffix)', () => {
    const names = ['rig_legl_fabric_red', 'rig_armr_wood', 'rig_head_skin', 'rig_body', 'ice_pond', 'flame_brazier', 'rigging_rope'];
    const n = names.length;
    const positionBytes = floatBytes(Array.from({ length: n }, () => TRIANGLE_POSITIONS).flat());
    const normalBytes = floatBytes(Array.from({ length: n }, () => TRIANGLE_NORMALS).flat());
    const binary = concat(positionBytes, normalBytes);
    const views = [{ buffer: 0, byteOffset: 0, byteLength: positionBytes.byteLength }, { buffer: 0, byteOffset: positionBytes.byteLength, byteLength: normalBytes.byteLength }];
    const json: Record<string, unknown> = {
      asset: { version: '2.0' }, buffers: [{ byteLength: binary.byteLength }], bufferViews: views,
      accessors: [{ bufferView: 0, componentType: 5126, count: 3 * n, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 3 * n, type: 'VEC3' }],
      materials: names.map((name) => ({ name })),
      meshes: names.map((_, index) => ({ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: index }] })),
      nodes: names.map((_, index) => ({ mesh: index })), scenes: [{ nodes: names.map((_, index) => index) }], scene: 0,
    };
    const packed = packGlb(parseGlb(makeGlb(json, binary)));
    expect(names.map((_, index) => unpackVertex(packed, index * 3 * n).color[3])).toEqual([
      MATERIAL_CLASS.RIG_LEG_L, MATERIAL_CLASS.RIG_ARM_R, MATERIAL_CLASS.RIG_HEAD, MATERIAL_CLASS.RIG_BODY,
      MATERIAL_CLASS.ICE, MATERIAL_CLASS.FLAME, MATERIAL_CLASS.NONE,
    ]);
  });

  it('extracts sockets and excludes socket nodes from geometry', () => {
    const fixture = triangleFixture();
    const json = clone(fixture.json);
    json.nodes = [{ mesh: 0 }, { name: 'socket_lantern', mesh: 0, translation: [2, 3, 4] }];
    json.scenes = [{ nodes: [0, 1] }];
    const packed = packGlb(parseGlb(makeGlb(json, fixture.binary)));
    expect(packed.vertexCount).toBe(3);
    expect(packed.sockets).toEqual([{ name: 'socket_lantern', position: [2, 3, 4], forward: [0, 0, 1] }]);
  });

  it('reads interleaved buffer views using byteStride and accessor byteOffset', () => {
    const packed = packGlb(parseFixture(triangleFixture({ stride: 24 })));
    expect(unpackVertex(packed, 2).position).toEqual([0, 1, 0]);
    expect(unpackVertex(packed, 2).normal).toEqual([0, 0, 1]);
  });

  it('uses Uint32 indices when the packed vertex count exceeds 65535', () => {
    const count = 65538;
    const positions = new Array<number>(count * 3).fill(0);
    const normals = new Array<number>(count * 3).fill(0);
    for (let index = 0; index < count; index += 3) {
      positions[index * 3] = index;
      positions[index * 3 + 1] = 0;
      positions[index * 3 + 3] = index;
      positions[index * 3 + 4] = 1;
      positions[index * 3 + 6] = index;
      positions[index * 3 + 7] = 0;
    }
    for (let index = 2; index < count * 3; index += 3) normals[index] = 1;
    const positionBytes = floatBytes(positions);
    const normalBytes = floatBytes(normals);
    const binary = concat(positionBytes, normalBytes);
    const json: Record<string, unknown> = {
      asset: { version: '2.0' }, buffers: [{ byteLength: binary.byteLength }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positionBytes.byteLength }, { buffer: 0, byteOffset: positionBytes.byteLength, byteLength: normalBytes.byteLength }],
      accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count, type: 'VEC3' }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 } }] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }], scene: 0,
    };
    const packed = packGlb(parseGlb(makeGlb(json, binary)));
    expect(packed.indexData).toBeInstanceOf(Uint32Array);
    expect(packed.vertexCount).toBe(count);
    expect(packed.indexCount).toBe(count);
  });

  it('reports unknown used extensions as warnings and rejects unsupported required extensions', () => {
    const fixture = triangleFixture();
    const warningJson = clone(fixture.json);
    warningJson.extensionsUsed = ['EXT_unknown'];
    expect(parseGlb(makeGlb(warningJson, fixture.binary)).warnings).toEqual(['Unknown glTF extension used: EXT_unknown.']);
    const requiredJson = clone(fixture.json);
    requiredJson.extensionsRequired = ['EXT_not_supported', 'EXT_other'];
    expectGlbError(makeGlb(requiredJson, fixture.binary), /EXT_not_supported, EXT_other/);
  });

  it.each([
    ['missing POSITION', (json: Record<string, unknown>) => { const meshes = json.meshes as { primitives: { attributes: Record<string, number> }[] }[]; delete meshes[0]!.primitives[0]!.attributes.POSITION; }, /missing required POSITION/],
    ['missing NORMAL', (json: Record<string, unknown>) => { const meshes = json.meshes as { primitives: { attributes: Record<string, number> }[] }[]; delete meshes[0]!.primitives[0]!.attributes.NORMAL; }, /missing required NORMAL/],
    ['mode other than triangles', (json: Record<string, unknown>) => { const meshes = json.meshes as { primitives: { mode?: number }[] }[]; meshes[0]!.primitives[0]!.mode = 1; }, /only TRIANGLES/],
    ['external URI', (json: Record<string, unknown>) => { const buffers = json.buffers as { byteLength: number }[]; buffers[0] = { byteLength: buffers[0]!.byteLength, uri: 'data:application/octet-stream;base64,AA==' } as { byteLength: number }; }, /External buffer URI/],
  ])('%s', (_, mutate, message) => {
    const fixture = triangleFixture();
    const json = clone(fixture.json);
    mutate(json);
    expectGlbError(makeGlb(json, fixture.binary), message);
  });

  it('rejects bad magic, wrong version and truncated chunks', () => {
    const fixture = triangleFixture();
    const badMagic = new Uint8Array(fixture.glb.slice(0));
    badMagic[0] = 0;
    expectGlbError(badMagic.buffer, /Invalid GLB magic/);
    const badVersion = new Uint8Array(fixture.glb.slice(0));
    new DataView(badVersion.buffer).setUint32(4, 1, true);
    expectGlbError(badVersion.buffer, /Unsupported GLB version/);
    expectGlbError(fixture.glb.slice(0, fixture.glb.byteLength - 2), /total length|truncated/i);
  });
});
