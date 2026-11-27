import { signedDistanceField } from './sdf';

export type UiFont = 'body' | 'title';

export interface GlyphRect {
  id: string;
  width: number;
  height: number;
}

export interface PackedGlyph extends GlyphRect {
  x: number;
  y: number;
}

export interface Glyph {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly advance: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface GlyphAtlas {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  readonly glyphs: ReadonlyMap<string, Glyph>;
  measure(text: string, font: UiFont, size: number): number;
  get(font: UiFont, character: string): Glyph | undefined;
}

export interface AtlasPacking {
  readonly width: number;
  readonly height: number;
  readonly glyphs: PackedGlyph[];
}

/** Deterministic shelf packing used by the runtime atlas and unit tests. */
export function packGlyphRects(rects: readonly GlyphRect[], maxWidth = 1024, padding = 1): AtlasPacking {
  const width = Math.max(1, maxWidth);
  let x = padding;
  let y = padding;
  let rowHeight = 0;
  const glyphs: PackedGlyph[] = [];
  for (const rect of rects) {
    const paddedWidth = rect.width + padding * 2;
    const paddedHeight = rect.height + padding * 2;
    if (x > padding && x + paddedWidth > width) {
      x = padding;
      y += rowHeight;
      rowHeight = 0;
    }
    glyphs.push({ ...rect, x, y });
    x += paddedWidth;
    rowHeight = Math.max(rowHeight, paddedHeight);
  }
  return { width, height: Math.max(1, y + rowHeight + padding), glyphs };
}

const FONT_FILES: readonly { font: UiFont; url: string; unicodeRange: string }[] = [
  { font: 'body', url: `${import.meta.env.BASE_URL}fonts/nunito-latin-600-normal.woff2`, unicodeRange: 'U+0000-00FF' },
  { font: 'body', url: `${import.meta.env.BASE_URL}fonts/nunito-latin-ext-600-normal.woff2`, unicodeRange: 'U+0100-024F' },
  { font: 'body', url: `${import.meta.env.BASE_URL}fonts/nunito-vietnamese-600-normal.woff2`, unicodeRange: 'U+0300-036F,U+1EA0-1EFF,U+0110-0111' },
  { font: 'title', url: `${import.meta.env.BASE_URL}fonts/fraunces-latin-600-normal.woff2`, unicodeRange: 'U+0000-00FF' },
  { font: 'title', url: `${import.meta.env.BASE_URL}fonts/fraunces-latin-ext-600-normal.woff2`, unicodeRange: 'U+0100-024F' },
  { font: 'title', url: `${import.meta.env.BASE_URL}fonts/fraunces-vietnamese-600-normal.woff2`, unicodeRange: 'U+0300-036F,U+1EA0-1EFF,U+0110-0111' },
];

// full Vietnamese alphabet incl. the plain vowels with tone marks (names such as "Mỹ Ngọc", "Khánh Linh")
const VIETNAMESE = [
  'àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ',
  'ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ',
].join('');
const GLYPH_CHARACTERS = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('') + VIETNAMESE + '…·•♪';
const ATLAS_FONT_SIZE = 48;
const GLYPH_PADDING = 8;

interface MeasuredGlyph {
  key: string;
  font: UiFont;
  character: string;
  width: number;
  height: number;
  advance: number;
  offsetX: number;
  offsetY: number;
  bitmap: Uint8Array;
}

function fontFamily(font: UiFont): string {
  return font === 'title' ? 'Fraunces' : 'Nunito';
}

async function loadFonts(): Promise<void> {
  const faces = FONT_FILES.map((file) => new FontFace(
    fontFamily(file.font),
    `url(${file.url}) format("woff2")`,
    { weight: '600', style: 'normal', unicodeRange: file.unicodeRange },
  ));
  for (const face of faces) document.fonts.add(face);
  await Promise.all(faces.map((face) => face.load()));
}

function makeGlyph(ctx: OffscreenCanvasRenderingContext2D, font: UiFont, character: string): MeasuredGlyph {
  ctx.font = `600 ${ATLAS_FONT_SIZE}px ${fontFamily(font)}`;
  const metrics = ctx.measureText(character);
  const advance = metrics.width;
  const ascent = Math.max(1, Math.ceil(metrics.actualBoundingBoxAscent || ATLAS_FONT_SIZE * 0.74));
  const descent = Math.max(1, Math.ceil(metrics.actualBoundingBoxDescent || ATLAS_FONT_SIZE * 0.2));
  const left = Math.max(0, Math.ceil(metrics.actualBoundingBoxLeft || 0));
  const right = Math.max(0, Math.ceil(metrics.actualBoundingBoxRight || advance));
  const width = Math.max(1, left + right + GLYPH_PADDING * 2);
  const height = Math.max(1, ascent + descent + GLYPH_PADDING * 2);
  const bitmapCanvas = new OffscreenCanvas(width, height);
  const bitmapCtx = bitmapCanvas.getContext('2d', { willReadFrequently: true });
  if (!bitmapCtx) throw new Error('Canvas2D is required to build the glyph atlas.');
  bitmapCtx.clearRect(0, 0, width, height);
  bitmapCtx.fillStyle = '#fff';
  bitmapCtx.font = ctx.font;
  bitmapCtx.textBaseline = 'alphabetic';
  bitmapCtx.fillText(character, GLYPH_PADDING + left, GLYPH_PADDING + ascent);
  const alpha = bitmapCtx.getImageData(0, 0, width, height).data;
  const coverage = new Uint8Array(width * height);
  for (let index = 0; index < coverage.length; index += 1) coverage[index] = alpha[index * 4 + 3] ?? 0;
  return {
    key: `${font}:${character}`,
    font,
    character,
    width,
    height,
    advance,
    offsetX: -left - GLYPH_PADDING,
    offsetY: -ascent - GLYPH_PADDING,
    bitmap: signedDistanceField(coverage, width, height, GLYPH_PADDING, 8),
  };
}

export async function createGlyphAtlas(): Promise<GlyphAtlas> {
  await loadFonts();
  const measureCanvas = new OffscreenCanvas(16, 16);
  const measureContext = measureCanvas.getContext('2d');
  if (!measureContext) throw new Error('Canvas2D is required to measure UI text.');
  const measured: MeasuredGlyph[] = [];
  for (const font of ['body', 'title'] as const) {
    for (const character of Array.from(new Set(Array.from(GLYPH_CHARACTERS)))) measured.push(makeGlyph(measureContext, font, character));
  }
  const packing = packGlyphRects(measured.map((item) => ({ id: item.key, width: item.width, height: item.height })), 1024, 1);
  const pixels = new Uint8Array(packing.width * packing.height);
  const glyphs = new Map<string, Glyph>();
  for (const packed of packing.glyphs) {
    const source = measured.find((item) => item.key === packed.id);
    if (!source) continue;
    for (let row = 0; row < source.height; row += 1) {
      pixels.set(source.bitmap.subarray(row * source.width, (row + 1) * source.width), (packed.y + 1 + row) * packing.width + packed.x + 1);
    }
    glyphs.set(source.key, {
      x: packed.x + 1,
      y: packed.y + 1,
      width: source.width,
      height: source.height,
      advance: source.advance,
      offsetX: source.offsetX,
      offsetY: source.offsetY,
    });
  }
  return {
    width: packing.width,
    height: packing.height,
    pixels,
    glyphs,
    measure(text, font, size) {
      measureContext.font = `600 ${size}px ${fontFamily(font)}`;
      return measureContext.measureText(text).width;
    },
    get(font, character) {
      return glyphs.get(`${font}:${character}`) ?? glyphs.get(`${font}:?`) ?? glyphs.get(`body:?`);
    },
  };
}
