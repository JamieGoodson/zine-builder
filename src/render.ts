// One renderer for everything: the editor, thumbnails and the print PDF all go through
// drawSpread(), so what you see is what gets printed.
import { fontCss, fontGeneration, fontReady, textSizeMm } from './fonts';
import type { Box } from './geometry';
import type { El, ImageEl, Page, PhotoMeta, Slot, TextEl } from './model';
import { imageHeight, isRightSlot, PAGE_H, PAGE_W, spreadOfSlot } from './model';
import { adjustedSource, type PhotoAdjust } from './photoAdjust';

export interface RenderCtx {
  s: number; // pixels per mm
  img: (photoId: string) => CanvasImageSource | null;
  photo: (photoId: string) => PhotoMeta | undefined;
  mode: 'editor' | 'print';
  guides?: { printerMargin: number; border: number } | null;
  adjust?: PhotoAdjust | null; // print-only photo colour; never set for the editor
}

// --- text layout ----------------------------------------------------------------------

export interface TextLayout {
  lines: string[];
  lineH: number; // mm
  height: number; // mm
}

const MEASURE_S = 10; // measure at a fixed resolution so line breaks never depend on zoom
let measureCtx: CanvasRenderingContext2D | null = null;
const layoutCache = new Map<string, TextLayout>();

function getMeasureCtx() {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')!;
  return measureCtx;
}

function wrapParagraph(ctx: CanvasRenderingContext2D, para: string, maxW: number): string[] {
  const out: string[] = [];
  const fits = (t: string) => ctx.measureText(t).width <= maxW;
  let line = '';
  const pushWord = (word: string) => {
    // break words that are too long for a line on their own
    let chunk = '';
    for (const ch of word) {
      if (chunk && !fits(chunk + ch)) {
        out.push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    line = chunk;
  };
  for (const tok of para.split(/(\s+)/).filter(Boolean)) {
    const isSpace = /^\s+$/.test(tok);
    if (fits(line + tok)) {
      line += tok;
    } else if (isSpace) {
      out.push(line);
      line = '';
    } else if (line.trim() === '') {
      pushWord(tok);
    } else {
      out.push(line.trimEnd());
      line = '';
      if (fits(tok)) line = tok;
      else pushWord(tok);
    }
  }
  out.push(line.trimEnd());
  return out;
}

export function layoutText(el: TextEl): TextLayout {
  const ready = fontReady(el);
  // fontGeneration too: a font that turns up later (e.g. one still downloading) changes the wrapping
  // even when `ready` doesn't change, since browsers call a font they've never heard of "ready"
  const key = [el.text, el.font, el.bold, el.italic, el.size, el.w, el.lineHeight, ready, fontGeneration].join('\u0000');
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const ctx = getMeasureCtx();
  ctx.font = fontCss(el, textSizeMm(el) * MEASURE_S);
  const maxW = Math.max(1, el.w * MEASURE_S);
  const lines = el.text.split('\n').flatMap((p) => wrapParagraph(ctx, p, maxW));
  const lineH = textSizeMm(el) * el.lineHeight;
  const layout = { lines, lineH, height: Math.max(1, lines.length) * lineH };
  if (layoutCache.size > 400) layoutCache.clear();
  layoutCache.set(key, layout);
  return layout;
}

export type { Box };

export function rotOf(el: El): number {
  return el.type === 'image' ? (el.rot ?? 0) : 0;
}

export function elBox(el: El, photo: (id: string) => PhotoMeta | undefined): Box {
  if (el.type === 'image') return { x: el.x, y: el.y, w: el.w, h: imageHeight(el, photo(el.photoId)) };
  return { x: el.x, y: el.y, w: el.w, h: layoutText(el).height };
}

// --- drawing --------------------------------------------------------------------------

function drawImageEl(ctx: CanvasRenderingContext2D, el: ImageEl, ox: number, rc: RenderCtx) {
  const { s } = rc;
  const h = imageHeight(el, rc.photo(el.photoId));
  const src = rc.img(el.photoId);
  const rot = el.rot ?? 0;
  ctx.save();
  // draw around the centre so rotation pivots there
  ctx.translate((ox + el.x + el.w / 2) * s, (el.y + h / 2) * s);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  const x = (-el.w / 2) * s;
  const y = (-h / 2) * s;
  if (src) {
    ctx.drawImage(adjustedSource(src, el.w * s, h * s, s, rc.adjust), x, y, el.w * s, h * s);
  } else if (rc.mode === 'editor') {
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(x, y, el.w * s, h * s);
  }
  ctx.restore();
}

function drawTextEl(ctx: CanvasRenderingContext2D, el: TextEl, ox: number, rc: RenderCtx) {
  const { s } = rc;
  const layout = layoutText(el);
  ctx.font = fontCss(el, textSizeMm(el) * s);
  ctx.fillStyle = el.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = el.align;
  const ax = el.align === 'left' ? el.x : el.align === 'center' ? el.x + el.w / 2 : el.x + el.w;
  layout.lines.forEach((line, i) => {
    ctx.fillText(line, (ox + ax) * s, (el.y + (i + 0.5) * layout.lineH) * s);
  });
}

function drawBlankSlot(ctx: CanvasRenderingContext2D, ox: number, rc: RenderCtx) {
  const { s } = rc;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(ox * s, 0, PAGE_W * s, PAGE_H * s);
  if (rc.mode !== 'editor') return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox * s, 0, PAGE_W * s, PAGE_H * s);
  ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = Math.max(1, s * 0.6);
  for (let d = -PAGE_H; d < PAGE_W; d += 8) {
    ctx.beginPath();
    ctx.moveTo((ox + d) * s, PAGE_H * s);
    ctx.lineTo((ox + d + PAGE_H) * s, 0);
    ctx.stroke();
  }
  if (s > 1) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.font = `500 ${Math.max(10, 4 * s)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Blank page', (ox + PAGE_W / 2) * s, (PAGE_H / 2) * s);
  }
  ctx.restore();
}

function drawGuides(ctx: CanvasRenderingContext2D, ox: number, isLeft: boolean, rc: RenderCtx) {
  const g = rc.guides;
  if (!g) return;
  const { s } = rc;
  const m = g.printerMargin;
  ctx.save();
  if (m > 0) {
    // printers can't reach the outer edges of the sheet: top, bottom and the outside edge
    ctx.fillStyle = 'rgba(255, 70, 70, 0.18)';
    ctx.fillRect(ox * s, 0, PAGE_W * s, m * s);
    ctx.fillRect(ox * s, (PAGE_H - m) * s, PAGE_W * s, m * s);
    const sx = isLeft ? ox : ox + PAGE_W - m;
    ctx.fillRect(sx * s, m * s, m * s, (PAGE_H - 2 * m) * s);
  }
  if (g.border > 0) {
    ctx.strokeStyle = 'rgba(40, 140, 255, 0.55)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round((ox + g.border) * s) + 0.5,
      Math.round(g.border * s) + 0.5,
      Math.round((PAGE_W - 2 * g.border) * s),
      Math.round((PAGE_H - 2 * g.border) * s),
    );
  }
  ctx.restore();
}

/**
 * Draws a reader's spread with its origin at (0,0). `undefined` = no page on that side
 * (cover / back cover), `null` = auto-added blank page. Elements may overflow onto the
 * facing page, which is how panoramas across a spread work.
 */
export function drawSpread(
  ctx: CanvasRenderingContext2D,
  left: Slot | undefined,
  right: Slot | undefined,
  rc: RenderCtx,
) {
  const { s } = rc;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const sides: [Slot | undefined, number][] = [
    [left, 0],
    [right, PAGE_W],
  ];
  for (const [slot, ox] of sides) {
    if (slot === undefined) continue;
    if (slot === null) drawBlankSlot(ctx, ox, rc);
    else {
      ctx.fillStyle = slot.bg;
      ctx.fillRect(ox * s, 0, PAGE_W * s, PAGE_H * s);
    }
  }
  ctx.beginPath();
  for (const [slot, ox] of sides) if (slot !== undefined) ctx.rect(ox * s, 0, PAGE_W * s, PAGE_H * s);
  ctx.clip();
  for (const [slot, ox] of sides) {
    if (!slot) continue;
    for (const el of slot.els) {
      if (el.type === 'image') drawImageEl(ctx, el, ox, rc);
      else drawTextEl(ctx, el, ox, rc);
    }
  }
  if (rc.mode === 'editor' && rc.guides) {
    for (const [slot, ox] of sides) if (slot !== undefined) drawGuides(ctx, ox, ox === 0, rc);
  }
  ctx.restore();
}

/** Draws a single page (with any overflow from its facing page) at (dx, dy), clipped to the page. */
export function drawSlotAt(
  ctx: CanvasRenderingContext2D,
  slots: Slot[],
  slot: number,
  dx: number,
  dy: number,
  rc: RenderCtx,
) {
  const { s } = rc;
  const sp = spreadOfSlot(slot, slots.length);
  ctx.save();
  ctx.translate(dx, dy);
  ctx.beginPath();
  ctx.rect(0, 0, PAGE_W * s, PAGE_H * s);
  ctx.clip();
  if (isRightSlot(slot)) ctx.translate(-PAGE_W * s, 0);
  drawSpread(
    ctx,
    sp.left !== undefined ? slots[sp.left] : undefined,
    sp.right !== undefined ? slots[sp.right] : undefined,
    rc,
  );
  ctx.restore();
}

/** Photo ids that can appear on a given page, including overflow from the facing page. */
export function photosForSlot(slots: Slot[], slot: number): string[] {
  const sp = spreadOfSlot(slot, slots.length);
  const ids = new Set<string>();
  for (const i of [sp.left, sp.right]) {
    if (i === undefined) continue;
    const p = slots[i] as Page | null;
    p?.els.forEach((e) => e.type === 'image' && ids.add(e.photoId));
  }
  return [...ids];
}
