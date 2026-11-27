export interface MakeGlbOptions {
  /** Extra bytes reserved after the JSON and BIN payloads before 4-byte alignment. */
  padding?: number;
  /** Extra JSON-only padding bytes. */
  jsonPadding?: number;
  /** Extra BIN-only padding bytes. */
  binPadding?: number;
  /** Align the BIN chunk to this stride as well as the GLB 4-byte rule. */
  stride?: number;
}

function align4(value: number): number { return (value + 3) & ~3; }
function asBytes(value: ArrayBuffer | Uint8Array): Uint8Array {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  return new Uint8Array(value.slice(0));
}

/** Build a minimal in-memory GLB for parser and packer tests. */
export function makeGlb(
  json: Record<string, unknown>,
  binary: ArrayBuffer | Uint8Array = new Uint8Array(),
  options: MakeGlbOptions = {},
): ArrayBuffer {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const commonPadding = Math.max(0, options.padding ?? 0);
  const jsonLength = align4(jsonBytes.byteLength + commonPadding + (options.jsonPadding ?? 0));
  const rawBinary = asBytes(binary);
  const requestedStride = Math.max(1, options.stride ?? 1);
  const binLength = Math.ceil((rawBinary.byteLength + commonPadding + (options.binPadding ?? 0)) / requestedStride) * requestedStride;
  const paddedBinLength = align4(binLength);
  const totalLength = 12 + 8 + jsonLength + (paddedBinLength > 0 ? 8 + paddedBinLength : 0);
  const result = new ArrayBuffer(totalLength);
  const view = new DataView(result);
  const bytes = new Uint8Array(result);
  bytes.set([0x67, 0x6c, 0x54, 0x46], 0);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);
  let offset = 12;
  view.setUint32(offset, jsonLength, true);
  view.setUint32(offset + 4, 0x4e4f534a, true);
  bytes.set(jsonBytes, offset + 8);
  bytes.fill(0x20, offset + 8 + jsonBytes.byteLength, offset + 8 + jsonLength);
  offset += 8 + jsonLength;
  if (paddedBinLength > 0) {
    view.setUint32(offset, paddedBinLength, true);
    view.setUint32(offset + 4, 0x004e4942, true);
    bytes.set(rawBinary, offset + 8);
  }
  return result;
}
