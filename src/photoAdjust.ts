// Print-only photo colour. Some printers (and papers) print photos darker and duller than
// they look on screen, and not every printer takes an ICC profile, so this pushes the
// photos the other way before they go into the PDF. It's one setting for every photo, and
// only photos get it: text, page colours and the white of the paper print as they are.
import type { Settings } from './model';

export interface PhotoAdjust {
  brightness: number; // lifts (or darkens) the midtones; pure black and white stay put
  contrast: number; // an S-curve round middle grey, also keeping black and white fixed
  saturation: number; // percent more (or less) colour
  sharpness: number; // 0..100, an unsharp mask sized for print (see SHARPEN_RADIUS_MM)
}

export const ADJUST_RANGE: Record<keyof PhotoAdjust, { min: number; max: number }> = {
  brightness: { min: -50, max: 50 },
  contrast: { min: -50, max: 50 },
  saturation: { min: -50, max: 100 },
  sharpness: { min: 0, max: 100 },
};

export const NO_ADJUST: PhotoAdjust = { brightness: 0, contrast: 0, saturation: 0, sharpness: 0 };

function clean(v: unknown, key: keyof PhotoAdjust): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  const { min, max } = ADJUST_RANGE[key];
  return Math.min(max, Math.max(min, Math.round(v)));
}

/** The adjustment stored in the settings, made safe (old or hand-edited files can hold anything). */
export function adjustOf(
  s: Partial<Pick<Settings, 'photoBrightness' | 'photoContrast' | 'photoSaturation' | 'photoSharpness'>>,
): PhotoAdjust {
  return {
    brightness: clean(s.photoBrightness, 'brightness'),
    contrast: clean(s.photoContrast, 'contrast'),
    saturation: clean(s.photoSaturation, 'saturation'),
    sharpness: clean(s.photoSharpness, 'sharpness'),
  };
}

function colourNeutral(a: PhotoAdjust): boolean {
  return !a.brightness && !a.contrast && !a.saturation;
}

export function isNeutral(a: PhotoAdjust): boolean {
  return colourNeutral(a) && !a.sharpness;
}

/** "+15", "0", "−15" (a real minus sign). */
export function signed(v: number): string {
  return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0';
}

/** The tone curve for one channel, 0..1 in and out. */
export function toneCurve(x: number, a: PhotoAdjust): number {
  // brightness is a gamma curve rather than a straight multiply, so highlights don't blow
  // out: +50 takes middle grey from 50% to about 71%
  let y = Math.pow(x, Math.pow(2, -a.brightness / 50));
  // contrast blends towards an S-curve (or away from it, for less)
  const k = a.contrast / 50;
  if (k) {
    const s = y < 0.5 ? 2 * y * y : 1 - 2 * (1 - y) * (1 - y);
    y += k * (s - y);
  }
  return Math.min(1, Math.max(0, y));
}

/** Adjusts the colour of RGBA pixels in place (not sharpness, see sharpen()). Alpha is left alone. */
export function adjustPixels(d: Uint8ClampedArray, a: PhotoAdjust): void {
  if (colourNeutral(a)) return;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = toneCurve(i / 255, a) * 255;
  const f = 1 + a.saturation / 100;
  for (let i = 0; i < d.length; i += 4) {
    const r = lut[d[i]];
    const g = lut[d[i + 1]];
    const b = lut[d[i + 2]];
    // saturation pushes each channel away from (or towards) the pixel's own grey, the same
    // maths as CSS saturate(); the clamped array rounds and clips for us
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    d[i] = y + f * (r - y);
    d[i + 1] = y + f * (g - y);
    d[i + 2] = y + f * (b - y);
  }
}

// Sharpening works at a fixed size on paper, so it looks the same at 200 and 300 dpi.
// 0.12 mm is about 1.4 pixels at 300 dpi: fine detail, the size ink spread softens.
export const SHARPEN_RADIUS_MM = 0.12;
// below this (in pixels) a blur barely changes anything, e.g. the small on-screen previews
const MIN_SIGMA = 0.25;

/**
 * Unsharp mask, in place: each pixel moves away from a blurred copy of itself, which
 * crispens edges and leaves flat areas alone. Only brightness is sharpened, so colours
 * don't pick up fringes. `sigma` is the blur size in pixels; 100 sharpness = 200%.
 */
export function sharpen(d: Uint8ClampedArray, w: number, h: number, sharpness: number, sigma: number): void {
  if (!(sharpness > 0) || !(sigma >= MIN_SIGMA) || w < 1 || h < 1) return;
  const amount = sharpness / 50;
  const n = w * h;
  const lum = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) lum[i] = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2];

  const r = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let k = -r; k <= r; k++) sum += kernel[k + r] = Math.exp(-(k * k) / (2 * sigma * sigma));
  for (let k = 0; k < kernel.length; k++) kernel[k] /= sum;

  // a Gaussian blur is two 1-D passes; edges repeat their last pixel
  const across = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        acc += kernel[k + r] * lum[row + (xx < 0 ? 0 : xx >= w ? w - 1 : xx)];
      }
      across[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let blur = 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        blur += kernel[k + r] * across[(yy < 0 ? 0 : yy >= h ? h - 1 : yy) * w + x];
      }
      const i = y * w + x;
      const delta = amount * (lum[i] - blur);
      const j = i * 4;
      // the clamped array rounds and clips
      d[j] += delta;
      d[j + 1] += delta;
      d[j + 2] += delta;
    }
  }
}

// --- drawing -------------------------------------------------------------------------

// Big enough for any photo on a 300 dpi page; it only stops a giant overflowing photo
// asking for a canvas the browser won't make.
const MAX_AREA = 24e6;
let scratch: HTMLCanvasElement | null = null;

function sourceSize(src: CanvasImageSource): [number, number] {
  if (src instanceof HTMLImageElement) return [src.naturalWidth, src.naturalHeight];
  const { width, height } = src as { width?: unknown; height?: unknown };
  return typeof width === 'number' && typeof height === 'number' ? [width, height] : [Infinity, Infinity];
}

/**
 * The photo with `a` applied, to draw at w × h canvas pixels on a canvas with `pxPerMm`
 * pixels to the millimetre. It works at the size the photo will be drawn (or the photo's
 * own size if that's smaller), so the cost follows the page, not the camera. The result is
 * a shared scratch canvas, so draw it straight away.
 */
export function adjustedSource(
  src: CanvasImageSource,
  w: number,
  h: number,
  pxPerMm: number,
  a: PhotoAdjust | null | undefined,
): CanvasImageSource {
  if (!a || isNeutral(a) || !(w > 0) || !(h > 0)) return src;
  const [nw, nh] = sourceSize(src);
  const k = Math.min(1, nw / w, nh / h, Math.sqrt(MAX_AREA / (w * h)));
  const pw = Math.max(1, Math.round(w * k));
  const ph = Math.max(1, Math.round(h * k));
  scratch ??= document.createElement('canvas');
  scratch.width = pw; // resizing clears it, even to the same size
  scratch.height = ph;
  const ctx = scratch.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, pw, ph);
  const px = ctx.getImageData(0, 0, pw, ph);
  adjustPixels(px.data, a);
  sharpen(px.data, pw, ph, a.sharpness, SHARPEN_RADIUS_MM * pxPerMm * k);
  ctx.putImageData(px, 0, 0);
  return scratch;
}

/** Let go of the scratch canvas's memory (it can be a whole page's worth after an export). */
export function releaseAdjustScratch(): void {
  if (scratch) scratch.width = scratch.height = 0;
}

// --- colour test ---------------------------------------------------------------------

export const TEST_STEP = { brightness: 15, saturation: 20 };

/** Three values a step apart that include `v`: v in the middle unless that would leave the range. */
function around(v: number, step: number, key: keyof PhotoAdjust): number[] {
  const { min, max } = ADJUST_RANGE[key];
  if (v - step < min) return [v, v + step, v + 2 * step];
  if (v + step > max) return [v - 2 * step, v - step, v];
  return [v - step, v, v + step];
}

/**
 * The colour test's 3 × 3 grid round the current settings: brighter going down, more colour
 * going right, contrast and sharpness the same in every square.
 */
export function colourTestGrid(current: PhotoAdjust): PhotoAdjust[][] {
  const bs = around(current.brightness, TEST_STEP.brightness, 'brightness');
  const ss = around(current.saturation, TEST_STEP.saturation, 'saturation');
  return bs.map((brightness) => ss.map((saturation) => ({ ...current, brightness, saturation })));
}
