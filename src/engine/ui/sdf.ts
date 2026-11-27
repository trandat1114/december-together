/**
 * Exact squared Euclidean distance transform using Felzenszwalb/Huttenlocher's
 * separable lower-envelope algorithm. The input is zero at feature pixels and
 * a large value elsewhere.
 */
export function edtSquared(source: ArrayLike<number>, width: number, height: number): Float32Array {
  if (width < 1 || height < 1 || source.length < width * height) return new Float32Array(Math.max(0, width * height));
  const horizontal = new Float32Array(width * height);
  const vertical = new Float32Array(width * height);
  const line = new Float64Array(Math.max(width, height));
  const output = new Float64Array(Math.max(width, height));

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) line[x] = source[y * width + x] ?? 1e20;
    edtLine(line, width, output);
    for (let x = 0; x < width; x += 1) horizontal[y * width + x] = Math.min(output[x]!, 1e20);
  }
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) line[y] = horizontal[y * width + x] ?? 1e20;
    edtLine(line, height, output);
    for (let y = 0; y < height; y += 1) vertical[y * width + x] = Math.min(output[y]!, 1e20);
  }
  return vertical;
}

function edtLine(source: Float64Array, length: number, result: Float64Array): void {
  let finite = false;
  for (let index = 0; index < length; index += 1) {
    if (source[index]! < 1e19) {
      finite = true;
      break;
    }
  }
  if (!finite) {
    for (let index = 0; index < length; index += 1) result[index] = 1e20;
    return;
  }

  const parabola = new Int32Array(length);
  const boundaries = new Float64Array(length + 1);
  let count = 0;
  parabola[0] = 0;
  boundaries[0] = -Infinity;
  boundaries[1] = Infinity;
  for (let q = 1; q < length; q += 1) {
    let intersection = intersectionAt(source, q, parabola[count]!);
    while (count > 0 && intersection <= boundaries[count]!) {
      count -= 1;
      intersection = intersectionAt(source, q, parabola[count]!);
    }
    count += 1;
    parabola[count] = q;
    boundaries[count] = intersection;
    boundaries[count + 1] = Infinity;
  }

  let k = 0;
  for (let q = 0; q < length; q += 1) {
    while (boundaries[k + 1]! < q) k += 1;
    const site = parabola[k]!;
    const distance = q - site;
    result[q] = distance * distance + source[site]!;
  }
}

function intersectionAt(source: Float64Array, q: number, site: number): number {
  return ((source[q]! + q * q) - (source[site]! + site * site)) / (2 * (q - site));
}

/** Builds a signed, normalized 8-bit distance field from an alpha bitmap. */
export function signedDistanceField(bitmap: ArrayLike<number>, width: number, height: number, spread = 8, threshold = 1): Uint8Array {
  const count = Math.max(0, width * height);
  const inside = new Float32Array(count);
  const outside = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const solid = (bitmap[index] ?? 0) >= threshold;
    inside[index] = solid ? 1e20 : 0;
    outside[index] = solid ? 0 : 1e20;
  }
  const toInside = edtSquared(inside, width, height);
  const toOutside = edtSquared(outside, width, height);
  const result = new Uint8Array(count);
  const scale = Math.max(0.0001, spread);
  for (let index = 0; index < count; index += 1) {
    const positive = Math.sqrt(toInside[index] ?? 1e20);
    const negative = Math.sqrt(toOutside[index] ?? 1e20);
    const signed = Math.min(scale, Math.max(-scale, positive - negative));
    result[index] = Math.round(Math.min(255, Math.max(0, 128 + (signed / scale) * 127)));
  }
  return result;
}
