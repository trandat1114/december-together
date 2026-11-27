import { readFile } from 'node:fs/promises';
import { parseGlb } from '../src/engine/assets/glb.ts';
import { packGlb } from '../src/engine/assets/pack.ts';

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function resultFor(path: string, bytes: number, packed: ReturnType<typeof packGlb>): Record<string, unknown> {
  const min = packed.bounds.min;
  const max = packed.bounds.max;
  return {
    path,
    bytes,
    triangleCount: packed.triangleCount,
    vertexCount: packed.vertexCount,
    bounds: packed.bounds,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    materials: packed.materials,
    sockets: packed.sockets,
    warnings: packed.warnings,
    ok: true,
  };
}

const paths = process.argv.slice(2);
if (paths.length === 0) {
  console.error('Usage: node tools/glb-validate.ts <file.glb> [more.glb]');
  process.exitCode = 2;
} else {
  let failed = false;
  for (const path of paths) {
    let byteLength = 0;
    try {
      const bytes = await readFile(path);
      byteLength = bytes.byteLength;
      const document = parseGlb(asArrayBuffer(bytes));
      const packed = packGlb(document);
      console.log(JSON.stringify(resultFor(path, byteLength, packed)));
    } catch (error) {
      failed = true;
      console.log(JSON.stringify({
        path,
        bytes: byteLength,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }
  process.exitCode = failed ? 1 : 0;
}
