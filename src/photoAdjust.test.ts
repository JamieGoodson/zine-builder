import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './model';
import { ADJUST_RANGE, adjustOf, adjustPixels, colourTestGrid, NO_ADJUST, sharpen, signed, toneCurve, type PhotoAdjust } from './photoAdjust';

const adj = (a: Partial<PhotoAdjust>): PhotoAdjust => ({ ...NO_ADJUST, ...a });
const px = (...rgb: number[]) => new Uint8ClampedArray(rgb.flatMap((v, i) => (i % 3 === 2 ? [v, 255] : [v])));

describe('tone curve', () => {
  it('keeps black and white where they are at every setting', () => {
    for (const brightness of [-50, -20, 0, 25, 50])
      for (const contrast of [-50, 0, 30, 50]) {
        expect(toneCurve(0, adj({ brightness, contrast }))).toBeCloseTo(0, 6);
        expect(toneCurve(1, adj({ brightness, contrast }))).toBeCloseTo(1, 6);
      }
  });

  it('does nothing at zero', () => {
    for (const x of [0.1, 0.37, 0.5, 0.9]) expect(toneCurve(x, NO_ADJUST)).toBeCloseTo(x, 9);
  });

  it('brightness lifts the midtones most and never reverses tones', () => {
    const a = adj({ brightness: 50 });
    expect(toneCurve(0.5, a)).toBeCloseTo(Math.SQRT1_2, 6);
    expect(toneCurve(0.5, a) - 0.5).toBeGreaterThan(toneCurve(0.97, a) - 0.97);
    expect(toneCurve(0.5, adj({ brightness: -50 }))).toBeLessThan(0.5);
    for (const a of [adj({ brightness: 50, contrast: 50 }), adj({ brightness: -50, contrast: -50 })]) {
      let prev = -1;
      for (let i = 0; i <= 255; i++) {
        const y = toneCurve(i / 255, a);
        expect(y).toBeGreaterThanOrEqual(prev);
        prev = y;
      }
    }
  });

  it('contrast darkens shadows and brightens highlights round middle grey', () => {
    const a = adj({ contrast: 30 });
    expect(toneCurve(0.25, a)).toBeLessThan(0.25);
    expect(toneCurve(0.75, a)).toBeGreaterThan(0.75);
    expect(toneCurve(0.5, a)).toBeCloseTo(0.5, 9);
  });
});

describe('adjustPixels', () => {
  it('leaves pixels (and alpha) alone when neutral', () => {
    const d = new Uint8ClampedArray([10, 200, 30, 128, 0, 0, 0, 255, 255, 255, 255, 0]);
    const before = d.slice();
    adjustPixels(d, NO_ADJUST);
    expect(d).toEqual(before);
  });

  it('saturation spreads colour channels apart but leaves greys grey', () => {
    const d = px(200, 120, 80, 90, 90, 90);
    adjustPixels(d, adj({ saturation: 50 }));
    expect(d[0] - d[2]).toBeGreaterThan(200 - 80);
    expect([d[4], d[5], d[6]]).toEqual([90, 90, 90]);
    expect(d[3]).toBe(255);
  });

  it('saturation −50 halves the distance from grey', () => {
    const d = px(255, 0, 0);
    adjustPixels(d, adj({ saturation: -50 }));
    const y = 0.2126 * 255;
    expect(d[0]).toBe(Math.round(y + 0.5 * (255 - y)));
    expect(d[1]).toBe(Math.round(y / 2));
  });
});

describe('sharpen', () => {
  // a w × 1 strip of greys
  const strip = (vals: number[]) => new Uint8ClampedArray(vals.flatMap((v) => [v, v, v, 255]));
  const greys = (d: Uint8ClampedArray) => [...d].filter((_, i) => i % 4 === 0);

  it('makes an edge crisper: darker on the dark side, lighter on the light side', () => {
    const d = strip([60, 60, 60, 60, 60, 200, 200, 200, 200, 200]);
    sharpen(d, 10, 1, 60, 1.4);
    const g = greys(d);
    expect(g[4]).toBeLessThan(60);
    expect(g[5]).toBeGreaterThan(200);
    expect(g[0]).toBe(60); // far from the edge nothing moves
    expect(g[9]).toBe(200);
  });

  it('leaves flat areas, alpha and greys-as-greys alone', () => {
    const d = new Uint8ClampedArray(Array.from({ length: 25 }, () => [120, 80, 40, 200]).flat());
    const before = d.slice();
    sharpen(d, 5, 5, 100, 1.4);
    expect(d).toEqual(before);
    const e = strip([30, 30, 30, 220, 220, 220]);
    sharpen(e, 6, 1, 100, 1);
    for (let i = 0; i < e.length; i += 4) expect(e[i]).toBe(e[i + 1]);
  });

  it('does nothing at 0, or when the blur is too small to matter', () => {
    const vals = [10, 10, 250, 250];
    for (const [amt, sigma] of [
      [0, 1.4],
      [80, 0.1],
    ]) {
      const d = strip(vals);
      sharpen(d, 4, 1, amt, sigma);
      expect(greys(d)).toEqual(vals);
    }
  });
});

describe('settings', () => {
  it('defaults to no adjustment', () => {
    expect(adjustOf(DEFAULT_SETTINGS)).toEqual(NO_ADJUST);
  });

  it('copes with junk from old or hand-edited files', () => {
    expect(adjustOf({})).toEqual(NO_ADJUST);
    expect(
      adjustOf({ photoBrightness: 999, photoContrast: NaN, photoSaturation: '20' as unknown as number, photoSharpness: -5 }),
    ).toEqual({ brightness: 50, contrast: 0, saturation: 0, sharpness: 0 });
    expect(adjustOf({ photoBrightness: 12.6, photoSaturation: -80, photoSharpness: 300 })).toEqual({
      brightness: 13,
      contrast: 0,
      saturation: -50,
      sharpness: 100,
    });
  });

  it('formats numbers with a sign', () => {
    expect([signed(15), signed(0), signed(-15)]).toEqual(['+15', '0', '−15']);
  });
});

describe('colour test grid', () => {
  const flat = (g: PhotoAdjust[][]) => g.flat();

  it('is 3 × 3 round the current settings, brighter down and more colourful right', () => {
    const g = colourTestGrid(adj({ brightness: 10, contrast: 5, saturation: 20, sharpness: 40 }));
    expect(g.map((row) => row[0].brightness)).toEqual([-5, 10, 25]);
    expect(g[0].map((c) => c.saturation)).toEqual([0, 20, 40]);
    expect(g[1][1]).toEqual({ brightness: 10, contrast: 5, saturation: 20, sharpness: 40 });
    expect(flat(g).every((c) => c.contrast === 5 && c.sharpness === 40)).toBe(true);
  });

  it('always includes the current settings and stays in range near the ends', () => {
    for (const brightness of [-50, -45, -36, 0, 36, 45, 50])
      for (const saturation of [-50, -40, 0, 90, 100]) {
        const cur = adj({ brightness, saturation });
        const cells = flat(colourTestGrid(cur));
        expect(cells).toContainEqual(cur);
        expect(new Set(cells.map((c) => `${c.brightness}/${c.saturation}`)).size).toBe(9);
        for (const c of cells) {
          expect(c.brightness).toBeGreaterThanOrEqual(ADJUST_RANGE.brightness.min);
          expect(c.brightness).toBeLessThanOrEqual(ADJUST_RANGE.brightness.max);
          expect(c.saturation).toBeGreaterThanOrEqual(ADJUST_RANGE.saturation.min);
          expect(c.saturation).toBeLessThanOrEqual(ADJUST_RANGE.saturation.max);
        }
      }
  });
});
