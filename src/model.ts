// Core data model + page/sheet maths. All positions are in millimetres.

export const SHEET_W = 297; // A4 landscape
export const SHEET_H = 210;
export const PAGE_W = SHEET_W / 2; // 148.5 — exactly half an A4 sheet (≈ A5)
export const PAGE_H = SHEET_H;
export const PT_TO_MM = 25.4 / 72;

export type Align = 'left' | 'center' | 'right';

export interface ImageEl {
  id: string;
  type: 'image';
  photoId: string;
  x: number;
  y: number;
  w: number; // height comes from the photo's aspect ratio
  rot?: number; // degrees clockwise, around the centre
}

export interface TextEl {
  id: string;
  type: 'text';
  text: string;
  x: number;
  y: number;
  w: number; // wrap width
  font: string;
  size: number; // points
  bold: boolean;
  italic: boolean;
  color: string;
  align: Align;
  lineHeight: number;
}

export type El = ImageEl | TextEl;

export interface Page {
  id: string;
  bg: string;
  els: El[];
}

export interface PhotoMeta {
  id: string;
  name: string;
  w: number;
  h: number;
  hidden?: boolean; // "removed" from the library but maybe still referenced by undo history
}

export type ExportFormat = 'single' | 'split' | 'reading';

export interface Settings {
  printerMargin: number;
  border: number;
  showGuides: boolean;
  rotateBacks: boolean;
  reverseBacks: boolean;
  format: ExportFormat;
  dpi: number;
  // print-only colour for every photo (see photoAdjust.ts); 0 = as shot
  photoBrightness: number;
  photoContrast: number;
  photoSaturation: number;
  photoSharpness: number;
}

export const DEFAULT_SETTINGS: Settings = {
  printerMargin: 4,
  border: 10,
  showGuides: true,
  rotateBacks: true,
  reverseBacks: false,
  format: 'single',
  dpi: 300,
  photoBrightness: 0,
  photoContrast: 0,
  photoSaturation: 0,
  photoSharpness: 0,
};

let idCounter = 0;
export function uid(prefix = ''): string {
  idCounter = (idCounter + 1) % 1e6;
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + idCounter.toString(36);
}

export function newPage(): Page {
  return { id: uid('p'), bg: '#ffffff', els: [] };
}

/**
 * A "slot" is a printed page position. Real pages fill most slots; if the page count
 * isn't a multiple of 4 we pad with blank slots (null) just before the back cover so
 * the covers stay on the outside of the folded zine.
 */
export type Slot = Page | null;

export function paddedSlots(pages: Page[]): Slot[] {
  const n = pages.length;
  const total = Math.max(4, Math.ceil(n / 4) * 4);
  const pad = total - n;
  if (pad === 0) return pages;
  const blanks: Slot[] = Array(pad).fill(null);
  if (n <= 1) return [...pages, ...blanks];
  return [...pages.slice(0, -1), ...blanks, pages[n - 1]];
}

/** A reader's-eye view: the cover alone, then facing pairs, then the back cover alone. */
export interface Spread {
  left?: number; // slot index
  right?: number;
}

export function spreadsFor(total: number): Spread[] {
  const out: Spread[] = [{ right: 0 }];
  for (let i = 1; i < total - 1; i += 2) out.push({ left: i, right: i + 1 });
  out.push({ left: total - 1 });
  return out;
}

export function spreadIndexOfSlot(slot: number): number {
  return slot === 0 ? 0 : Math.floor((slot + 1) / 2);
}

/** Even slot indices (odd page numbers) are right-hand pages. */
export function isRightSlot(slot: number): boolean {
  return slot % 2 === 0;
}

export function spreadOfSlot(slot: number, total: number): Spread {
  return spreadsFor(total)[spreadIndexOfSlot(slot)];
}

export interface SheetPlan {
  sheet: number; // 0-based, sheet 0 is the outermost
  front: [number, number]; // [left slot, right slot] as they sit on the printed side
  back: [number, number]; // as seen after flipping the sheet left-to-right
}

/** Saddle-stitch imposition for `total` pages (must be a multiple of 4). */
export function impose(total: number): SheetPlan[] {
  if (total % 4 !== 0) throw new Error('page count must be a multiple of 4');
  const sheets: SheetPlan[] = [];
  for (let s = 0; s < total / 4; s++) {
    sheets.push({
      sheet: s,
      front: [total - 1 - 2 * s, 2 * s],
      back: [2 * s + 1, total - 2 - 2 * s],
    });
  }
  return sheets;
}

export function pageLabel(slot: number, total: number): string {
  if (slot === 0) return 'Cover';
  if (slot === total - 1) return 'Back';
  return String(slot + 1);
}

export function imageHeight(el: ImageEl, photo?: PhotoMeta): number {
  if (!photo) return el.w;
  return (el.w * photo.h) / photo.w;
}

export function usageCounts(pages: Page[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of pages) for (const e of p.els) if (e.type === 'image') m.set(e.photoId, (m.get(e.photoId) ?? 0) + 1);
  return m;
}
