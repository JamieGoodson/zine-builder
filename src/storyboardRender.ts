// Draws one storyboard sheet. The preview and the PDF both come through here, so what you
// see is what prints.
import type { PhotoMeta } from './model';
import { adjustedSource, type PhotoAdjust } from './photoAdjust';
import { A4_H, A4_W, cutLines, gridFor, layoutCard, type StoryboardOptions } from './storyboardLayout';

export interface SheetRenderCtx {
  s: number; // pixels per mm
  img: (photoId: string) => CanvasImageSource | null;
  mode: 'preview' | 'print';
  adjust?: PhotoAdjust | null; // print-only photo colour
}

const CAPTION_FONT = 'Inter, system-ui, sans-serif';

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  // keep the end of the name (the number part of IMG_2041.jpg) and lose the middle
  const dot = text.lastIndexOf('.');
  const tail = text.slice(dot > 0 ? Math.max(dot - 4, Math.floor(text.length / 2)) : -6);
  let head = text.slice(0, text.length - tail.length);
  while (head.length && ctx.measureText(head + '…' + tail).width > maxW) head = head.slice(0, -1);
  return head.length ? head + '…' + tail : '';
}

/** `photos` are the ones on this sheet, `first` is the storyboard number of the first one (0-based). */
export function drawStoryboardSheet(
  ctx: CanvasRenderingContext2D,
  photos: PhotoMeta[],
  first: number,
  opts: StoryboardOptions,
  rc: SheetRenderCtx,
) {
  const { s } = rc;
  const grid = gridFor(opts.perSheet);
  const margin = opts.printerMargin;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W * s, A4_H * s);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // cut lines go underneath, so with no border the photos cover them
  if (opts.cutLines) {
    ctx.strokeStyle = '#b8b8b8';
    ctx.lineWidth = Math.max(1, 0.2 * s);
    ctx.beginPath();
    for (const l of cutLines(grid, margin)) {
      ctx.moveTo(l.x1 * s, l.y1 * s);
      ctx.lineTo(l.x2 * s, l.y2 * s);
    }
    ctx.stroke();
  }

  photos.forEach((photo, i) => {
    const l = layoutCard(grid, i, photo, opts, margin);
    const p = l.photo;
    const src = rc.img(photo.id);
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.clip.x * s, p.clip.y * s, p.clip.w * s, p.clip.h * s);
    ctx.clip();
    if (src) {
      ctx.translate(p.cx * s, p.cy * s);
      if (p.rot) ctx.rotate((p.rot * Math.PI) / 180);
      ctx.drawImage(adjustedSource(src, p.w * s, p.h * s, s, rc.adjust), (-p.w / 2) * s, (-p.h / 2) * s, p.w * s, p.h * s);
    } else if (rc.mode === 'preview') {
      ctx.fillStyle = '#e4e4e4';
      ctx.fillRect(p.clip.x * s, p.clip.y * s, p.clip.w * s, p.clip.h * s);
    }
    ctx.restore();

    if (l.caption) {
      const c = l.caption;
      const num = String(first + i + 1);
      const gap = '  ';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.font = `700 ${c.size * s}px ${CAPTION_FONT}`;
      const numW = ctx.measureText(num + gap).width;
      ctx.font = `400 ${c.size * s}px ${CAPTION_FONT}`;
      const name = fitText(ctx, photo.name, c.w * s - numW);
      const total = numW + ctx.measureText(name).width;
      const x = (c.x + c.w / 2) * s - total / 2;
      ctx.fillStyle = '#222';
      ctx.font = `700 ${c.size * s}px ${CAPTION_FONT}`;
      ctx.fillText(num, x, c.y * s);
      ctx.fillStyle = '#777';
      ctx.font = `400 ${c.size * s}px ${CAPTION_FONT}`;
      ctx.fillText(name, x + numW, c.y * s);
    }
  });

  // on screen only: the strip round the edge the printer can't reach, like the zine's guides
  if (rc.mode === 'preview' && margin > 0) {
    ctx.fillStyle = 'rgba(255, 70, 70, 0.16)';
    ctx.fillRect(0, 0, A4_W * s, margin * s);
    ctx.fillRect(0, (A4_H - margin) * s, A4_W * s, margin * s);
    ctx.fillRect(0, margin * s, margin * s, (A4_H - 2 * margin) * s);
    ctx.fillRect((A4_W - margin) * s, margin * s, margin * s, (A4_H - 2 * margin) * s);
  }
  ctx.restore();
}
