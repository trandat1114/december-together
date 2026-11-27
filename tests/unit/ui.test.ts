import { describe, expect, it } from 'vitest';
import { edtSquared, signedDistanceField } from '../../src/engine/ui/sdf';
import { packGlyphRects } from '../../src/engine/ui/atlas';
import { contains, hitTestWidgets, nextFocusId, scaleRect, type LayoutWidget } from '../../src/engine/ui/layout';
import { DEFAULT_UI_SETTINGS, loadUiSettings, validateUiSettings } from '../../src/engine/ui/settings';

describe('UI distance fields', () => {
  it('computes exact squared distances for a one-dimensional impulse', () => {
    expect([...edtSquared([1e20, 0, 1e20], 3, 1)]).toEqual([1, 0, 1]);
  });

  it('makes the solid side of a synthetic glyph positive', () => {
    const sdf = signedDistanceField([
      0, 0, 0,
      0, 255, 0,
      0, 0, 0,
    ], 3, 3, 4);
    expect(sdf[4]).toBeGreaterThan(128);
    expect(sdf[0]).toBeLessThan(128);
    expect(sdf[1]).toBeLessThan(128);
  });
});

describe('glyph atlas packing', () => {
  it('does not overlap packed rectangles', () => {
    const result = packGlyphRects([
      { id: 'a', width: 10, height: 9 },
      { id: 'b', width: 40, height: 8 },
      { id: 'c', width: 18, height: 30 },
      { id: 'd', width: 12, height: 12 },
    ], 64, 2);
    for (let first = 0; first < result.glyphs.length; first += 1) {
      for (let second = first + 1; second < result.glyphs.length; second += 1) {
        const a = result.glyphs[first]!;
        const b = result.glyphs[second]!;
        const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
    expect(result.height).toBeGreaterThan(0);
  });
});

describe('UI layout and focus', () => {
  const widgets: LayoutWidget[] = [
    { id: 'first', rect: { x: 10, y: 20, w: 44, h: 44 }, visible: true, enabled: true, focusable: true, order: 2 },
    { id: 'hidden', rect: { x: 60, y: 20, w: 44, h: 44 }, visible: false, enabled: true, focusable: true, order: 1 },
    { id: 'second', rect: { x: 110, y: 20, w: 44, h: 44 }, visible: true, enabled: true, focusable: true, order: 3 },
    { id: 'disabled', rect: { x: 160, y: 20, w: 44, h: 44 }, visible: true, enabled: false, focusable: true, order: 4 },
  ];

  it('keeps CSS hit testing independent from backing-store DPR', () => {
    const scaled = scaleRect(widgets[0]!.rect, 2);
    expect(scaled).toEqual({ x: 20, y: 40, w: 88, h: 88 });
    expect(contains(widgets[0]!.rect, 30, 40)).toBe(true);
    expect(hitTestWidgets(widgets, 70, 40)).toBeNull();
    expect(hitTestWidgets(widgets, 120, 40)?.id).toBe('second');
  });

  it('traverses the explicit focus order and skips hidden/disabled widgets', () => {
    expect(nextFocusId(widgets, null, 1)).toBe('first');
    expect(nextFocusId(widgets, 'first', 1)).toBe('second');
    expect(nextFocusId(widgets, 'second', 1)).toBe('first');
    expect(nextFocusId(widgets, 'first', -1)).toBe('second');
  });
});

describe('persisted UI settings', () => {
  it('falls back safely when storage is corrupt', () => {
    const storage = {
      getItem: () => '{not-json',
      setItem: () => undefined,
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      length: 0,
    } as Storage;
    expect(loadUiSettings(storage, true)).toEqual({ ...DEFAULT_UI_SETTINGS, reducedMotion: true });
  });

  it('validates the version, preset and volume values', () => {
    expect(validateUiSettings({ version: 1, snowPreset: 'high', weather: 'blizzard', music: 'jingle-bells', reducedMotion: true, ambient: true, musicVolume: 4, ambienceVolume: -2 })).toEqual({
      version: 1,
      snowPreset: 'high',
      weather: 'blizzard',
      music: 'jingle-bells',
      reducedMotion: true,
      ambient: true,
      musicVolume: 1,
      ambienceVolume: 0,
    });
    expect(validateUiSettings({ version: 99 }, false)).toEqual(DEFAULT_UI_SETTINGS);
    expect(validateUiSettings({ version: 1, weather: 'hurricane', music: '../x' }).weather).toBe('breezy');
    expect(validateUiSettings({ version: 1, music: '../x' }).music).toBe('all');
  });
});
