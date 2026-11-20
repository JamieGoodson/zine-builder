// Storyboard: prints every photo on its own card, several cards to a portrait A4 sheet,
// so you can cut them apart and shuffle them around on a table. Cards are equal slices of
// the sheet, so a few straight cuts right across the paper separate them. All sizes in mm.
import type { Box } from './geometry';

export const A4_W = 210;
export const A4_H = 297;

/** Cards per sheet you can step through. Each one tiles A4 with no empty cards and prints bigger than the next. */
export const PER_SHEET_STEPS = [1, 2, 4, 6, 8, 9, 12, 16, 20] as const;

// [cols, rows]. 1, 2, 4, 8 and 16 give A5, A6, A7 and A8 cards: the same shape as a zine page.
const GRIDS: Record<number, [number, number]> = {
  1: [1, 1],
  2: [1, 2],
  4: [2, 2],
  6: [2, 3],
  8: [2, 4],
  9: [3, 3],
  12: [3, 4],
  16: [4, 4],
  20: [4, 5],
};

export type CardFit = 'fit' | 'fill';

export interface StoryboardOptions {
  perSheet: number;
  fit: CardFit; // fit = whole photo shows, fill = photo covers the card's photo area (cropped)
  autoRotate: boolean; // turn photos sideways when that makes them bigger
  border: number; // white space round each photo, inside its card
  captions: boolean; // number + filename under each photo
  cutLines: boolean;
  printerMargin: number; // the edge of the sheet this printer can't reach (separate from the zine's)
}

export const DEFAULT_STORYBOARD_OPTIONS: StoryboardOptions = {
  perSheet: 4,
  fit: 'fit',
  autoRotate: true,
  border: 6,
  captions: true,
  cutLines: true,
  printerMargin: 4,
};

export const MAX_BORDER = 20;
export const MAX_PRINTER_MARGIN = 20;

export interface Grid {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
}

/** Snap any number to the nearest step we support. */
export function snapPerSheet(n: number): number {
  return PER_SHEET_STEPS.reduce((best, s) => (Math.abs(s - n) < Math.abs(best - n) ? s : best), PER_SHEET_STEPS[0]);
}

/** The next (+1) or previous (-1) step, or the same one at either end. */
export function stepPerSheet(n: number, dir: 1 | -1): number {
  const i = PER_SHEET_STEPS.indexOf(snapPerSheet(n) as (typeof PER_SHEET_STEPS)[number]);
  return PER_SHEET_STEPS[Math.max(0, Math.min(PER_SHEET_STEPS.length - 1, i + dir))];
}

export function gridFor(perSheet: number): Grid {
  const [cols, rows] = GRIDS[snapPerSheet(perSheet)];
  return { cols, rows, cellW: A4_W / cols, cellH: A4_H / rows };
}

export function sheetCount(photos: number, perSheet: number): number {
  return Math.ceil(photos / snapPerSheet(perSheet));
}

/** Card `i` on a sheet, left to right then top to bottom. */
export function cellBox(grid: Grid, i: number): Box {
  const col = i % grid.cols;
  const row = Math.floor(i / grid.cols);
  return { x: col * grid.cellW, y: row * grid.cellH, w: grid.cellW, h: grid.cellH };
}

/** Caption text height for a card size: readable on big cards, still fits on tiny ones. */
export function captionSize(grid: Grid): number {
  return Math.max(1.8, Math.min(2.8, Math.min(grid.cellW, grid.cellH) * 0.03));
}

function captionSpace(grid: Grid, captions: boolean): number {
  return captions ? captionSize(grid) * 1.9 : 0;
}

/** Biggest border that still leaves a decent photo: 20mm, or less on small cards. */
export function maxBorder(grid: Grid): number {
  return Math.min(MAX_BORDER, Math.floor(Math.min(grid.cellW, grid.cellH) * 0.6) / 2);
}

export function clampBorder(border: number, grid: Grid): number {
  return Math.max(0, Math.min(border, maxBorder(grid)));
}

/** The space a photo gets on a card (away from the sheet edges), i.e. the most it can print at. */
export function photoSpace(grid: Grid, opts: Pick<StoryboardOptions, 'border' | 'captions'>): { w: number; h: number } {
  const b = clampBorder(opts.border, grid);
  return { w: Math.max(1, grid.cellW - 2 * b), h: Math.max(1, grid.cellH - 2 * b - captionSpace(grid, opts.captions)) };
}

export interface PhotoPlacement {
  cx: number; // centre of the photo on the sheet
  cy: number;
  w: number; // the photo's own width/height, before turning it
  h: number;
  rot: 0 | -90;
  clip: Box; // what's actually visible (smaller than the photo when filling)
}

export interface CardLayout {
  card: Box;
  photo: PhotoPlacement;
  caption: { x: number; y: number; w: number; size: number } | null;
}

/**
 * Where the photo goes on card `i`: inside the card's border, kept clear of the edge the
 * printer can't reach, with room underneath for the caption.
 */
export function layoutCard(
  grid: Grid,
  i: number,
  photo: { w: number; h: number },
  opts: Pick<StoryboardOptions, 'fit' | 'autoRotate' | 'border' | 'captions'>,
  printerMargin: number,
): CardLayout {
  const card = cellBox(grid, i);
  const b = clampBorder(opts.border, grid);
  const m = Math.max(0, printerMargin);
  const x0 = Math.max(card.x + b, m);
  const y0 = Math.max(card.y + b, m);
  const x1 = Math.min(card.x + card.w - b, A4_W - m);
  const y1 = Math.min(card.y + card.h - b, A4_H - m);
  const size = captionSize(grid);
  const capH = captionSpace(grid, opts.captions);
  const area: Box = { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0 - capH) };

  const photoLandscape = photo.w > photo.h;
  const areaLandscape = area.w > area.h;
  const turn = opts.autoRotate && photo.w !== photo.h && area.w !== area.h && photoLandscape !== areaLandscape;
  // size of the photo as it sits on the paper (after turning)
  const pw = turn ? photo.h : photo.w;
  const ph = turn ? photo.w : photo.h;
  const k = opts.fit === 'fill' ? Math.max(area.w / pw, area.h / ph) : Math.min(area.w / pw, area.h / ph);
  const onW = pw * k;
  const onH = ph * k;
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2;
  const visW = Math.min(onW, area.w);
  const visH = Math.min(onH, area.h);
  const clip = { x: cx - visW / 2, y: cy - visH / 2, w: visW, h: visH };

  return {
    card,
    photo: { cx, cy, w: turn ? onH : onW, h: turn ? onW : onH, rot: turn ? -90 : 0, clip },
    caption: opts.captions ? { x: area.x, y: clip.y + clip.h + size * 0.45, w: area.w, size } : null,
  };
}

/** Cut lines between cards, trimmed to the area the printer can reach. */
export function cutLines(grid: Grid, printerMargin: number): { x1: number; y1: number; x2: number; y2: number }[] {
  const m = Math.max(0, printerMargin);
  const out = [];
  for (let c = 1; c < grid.cols; c++) out.push({ x1: c * grid.cellW, y1: m, x2: c * grid.cellW, y2: A4_H - m });
  for (let r = 1; r < grid.rows; r++) out.push({ x1: m, y1: r * grid.cellH, x2: A4_W - m, y2: r * grid.cellH });
  return out;
}

/** Filenames sort the way people expect: IMG_2 before IMG_10. */
export function compareNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}
