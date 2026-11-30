// Print output: imposes pages onto A4 sheets for a folded + stapled A5 zine and writes PDFs.
import { PDFDocument } from 'pdf-lib';
import { loadFonts } from './fonts';
import { loadFull } from './images';
import type { PhotoMeta, Settings, Slot, TextEl } from './model';
import { impose, PAGE_H, PAGE_W, SHEET_H, SHEET_W } from './model';
import { adjustedSource, adjustOf, colourTestGrid, releaseAdjustScratch, signed, type PhotoAdjust } from './photoAdjust';
import { drawSlotAt, photosForSlot, type RenderCtx } from './render';
import { A4_H, A4_W, sheetCount, snapPerSheet, type StoryboardOptions } from './storyboardLayout';
import { drawStoryboardSheet } from './storyboardRender';

const MM_TO_PT = 72 / 25.4;

export interface Side {
  sheet: number;
  face: 'front' | 'back';
  pair: [number, number];
  rotate: boolean;
}

/** Order the sheet sides for a printer without duplex: all fronts, then all backs. */
export function printSides(total: number, settings: Pick<Settings, 'rotateBacks' | 'reverseBacks'>) {
  const plan = impose(total);
  const fronts: Side[] = plan.map((p) => ({ sheet: p.sheet, face: 'front', pair: p.front, rotate: false }));
  const backs: Side[] = plan.map((p) => ({ sheet: p.sheet, face: 'back', pair: p.back, rotate: settings.rotateBacks }));
  if (settings.reverseBacks) backs.reverse();
  return { fronts, backs };
}

export function renderSide(
  canvas: HTMLCanvasElement,
  slots: Slot[],
  side: Pick<Side, 'pair' | 'rotate'>,
  rc: RenderCtx,
) {
  const { s } = rc;
  canvas.width = Math.round(SHEET_W * s);
  canvas.height = Math.round(SHEET_H * s);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (side.rotate) {
    ctx.translate(canvas.width, canvas.height);
    ctx.rotate(Math.PI);
  }
  drawSlotAt(ctx, slots, side.pair[0], 0, 0, rc);
  drawSlotAt(ctx, slots, side.pair[1], PAGE_W * s, 0, rc);
}

function toJpeg(canvas: HTMLCanvasElement, q = 0.92): Promise<ArrayBuffer> {
  return new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? b.arrayBuffer().then(res, rej) : rej(new Error('Could not encode page'))), 'image/jpeg', q),
  );
}

async function addCanvasPage(pdf: PDFDocument, canvas: HTMLCanvasElement, wMm: number, hMm: number) {
  const jpg = await pdf.embedJpg(await toJpeg(canvas));
  const page = pdf.addPage([wMm * MM_TO_PT, hMm * MM_TO_PT]);
  page.drawImage(jpg, { x: 0, y: 0, width: wMm * MM_TO_PT, height: hMm * MM_TO_PT });
}

/** Keeps only the full-res originals needed for the current sheet side in memory. */
class FullRes {
  private map = new Map<string, { img: HTMLImageElement; release: () => void }>();
  async ensure(ids: string[]) {
    const want = new Set(ids);
    for (const [id, v] of this.map) if (!want.has(id)) (v.release(), this.map.delete(id));
    for (const id of want) {
      if (this.map.has(id)) continue;
      const v = await loadFull(id);
      if (v) this.map.set(id, v);
    }
  }
  get = (id: string) => this.map.get(id)?.img ?? null;
  releaseAll() {
    this.ensure([]);
  }
}

export interface OutputFile {
  name: string;
  bytes: Uint8Array;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function newPdf(title: string) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator('Zine Builder');
  return pdf;
}

export async function exportZine(
  slots: Slot[],
  photo: (id: string) => PhotoMeta | undefined,
  settings: Settings,
  onProgress: (done: number, total: number) => void,
): Promise<OutputFile[]> {
  const texts = slots.flatMap((p) => (p ? p.els.filter((e): e is TextEl => e.type === 'text') : []));
  await loadFonts(texts);

  const s = settings.dpi / 25.4;
  const cache = new FullRes();
  // reading-order pages are for screens, so they keep the photos as shot
  const adjust = settings.format === 'reading' ? null : adjustOf(settings);
  const rc: RenderCtx = { s, img: cache.get, photo, mode: 'print', adjust };
  const canvas = document.createElement('canvas');

  try {
    if (settings.format === 'reading') {
      const pdf = await newPdf('Zine (A5 pages)');
      const real = slots.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
      for (let k = 0; k < real.length; k++) {
        onProgress(k, real.length);
        await tick();
        const slot = real[k];
        await cache.ensure(photosForSlot(slots, slot));
        canvas.width = Math.round(PAGE_W * s);
        canvas.height = Math.round(PAGE_H * s);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        drawSlotAt(ctx, slots, slot, 0, 0, rc);
        await addCanvasPage(pdf, canvas, PAGE_W, PAGE_H);
      }
      onProgress(real.length, real.length);
      return [{ name: 'zine-a5-pages.pdf', bytes: await pdf.save() }];
    }

    const { fronts, backs } = printSides(slots.length, settings);
    const all = [...fronts, ...backs];
    const pdfs =
      settings.format === 'split' ? { front: await newPdf('Zine – fronts'), back: await newPdf('Zine – backs') } : null;
    const single = pdfs ? null : await newPdf('Zine (print sheets)');

    for (let k = 0; k < all.length; k++) {
      onProgress(k, all.length);
      await tick();
      const side = all[k];
      await cache.ensure([...photosForSlot(slots, side.pair[0]), ...photosForSlot(slots, side.pair[1])]);
      renderSide(canvas, slots, side, rc);
      const target = pdfs ? pdfs[side.face] : single!;
      await addCanvasPage(target, canvas, SHEET_W, SHEET_H);
    }
    onProgress(all.length, all.length);
    if (pdfs) {
      return [
        { name: 'zine-1-fronts.pdf', bytes: await pdfs.front.save() },
        { name: 'zine-2-backs.pdf', bytes: await pdfs.back.save() },
      ];
    }
    return [{ name: 'zine-print.pdf', bytes: await single!.save() }];
  } finally {
    cache.releaseAll();
    releaseAdjustScratch();
    canvas.width = canvas.height = 0;
  }
}

/** Storyboard: portrait A4 sheets of photo cards to cut apart. Single-sided, so no imposition. */
export async function exportStoryboard(
  photos: PhotoMeta[],
  options: StoryboardOptions,
  adjust: PhotoAdjust,
  onProgress: (done: number, total: number) => void,
  dpi = 300,
): Promise<OutputFile> {
  const per = snapPerSheet(options.perSheet);
  const total = sheetCount(photos.length, per);
  if (options.captions) await Promise.all([document.fonts.load('400 12px Inter'), document.fonts.load('700 12px Inter')]);
  const s = dpi / 25.4;
  const cache = new FullRes();
  const canvas = document.createElement('canvas');
  const pdf = await newPdf('Storyboard');
  try {
    for (let k = 0; k < total; k++) {
      onProgress(k, total);
      await tick();
      const onSheet = photos.slice(k * per, (k + 1) * per);
      await cache.ensure(onSheet.map((p) => p.id));
      canvas.width = Math.round(A4_W * s);
      canvas.height = Math.round(A4_H * s);
      const ctx = canvas.getContext('2d')!;
      drawStoryboardSheet(ctx, onSheet, k * per, options, { s, img: cache.get, mode: 'print', adjust });
      await addCanvasPage(pdf, canvas, A4_W, A4_H);
    }
    onProgress(total, total);
    return { name: `storyboard-${per}-per-sheet.pdf`, bytes: await pdf.save() };
  } finally {
    cache.releaseAll();
    releaseAdjustScratch();
    canvas.width = canvas.height = 0;
  }
}

/**
 * One landscape A4 sheet with the same photo nine ways round the current photo colour
 * settings, so you can see what your printer does with them and pick the best.
 */
export async function exportColourTest(photo: PhotoMeta, current: PhotoAdjust, dpi = 300): Promise<OutputFile> {
  const full = await loadFull(photo.id);
  if (!full) throw new Error(`Couldn’t load ${photo.name}`);
  await Promise.all([document.fonts.load('400 12px Inter'), document.fonts.load('700 12px Inter')]);
  const s = dpi / 25.4;
  const mm = (v: number) => v * s;
  const canvas = document.createElement('canvas');
  try {
    canvas.width = Math.round(SHEET_W * s);
    canvas.height = Math.round(SHEET_H * s);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.textBaseline = 'alphabetic';

    // header: well inside any printer's margin
    const M = 12;
    ctx.fillStyle = '#111';
    ctx.textAlign = 'left';
    ctx.font = `700 ${mm(5)}px Inter, sans-serif`;
    ctx.fillText('Photo colour test', mm(M), mm(M + 5));

    const grid = colourTestGrid(current);
    const top = M + 11;
    const gap = 4;
    const label = 5.5;
    const cellW = (SHEET_W - 2 * M - 2 * gap) / 3;
    const cellH = (SHEET_H - top - M - 2 * gap) / 3;
    const boxH = cellH - label;
    const aspect = photo.w / photo.h;
    grid.forEach((row, r) =>
      row.forEach((a, c) => {
        const x = M + c * (cellW + gap);
        const y = top + r * (cellH + gap);
        // fill the box (cropping the photo's edges) so every square is as big as it can be
        const [w, h] = aspect > cellW / boxH ? [boxH * aspect, boxH] : [cellW, cellW / aspect];
        ctx.save();
        ctx.beginPath();
        ctx.rect(mm(x), mm(y), mm(cellW), mm(boxH));
        ctx.clip();
        ctx.drawImage(adjustedSource(full.img, mm(w), mm(h), s, a), mm(x + (cellW - w) / 2), mm(y + (boxH - h) / 2), mm(w), mm(h));
        ctx.restore();

        const isCurrent = a.brightness === current.brightness && a.saturation === current.saturation;
        if (isCurrent) {
          ctx.strokeStyle = '#111';
          ctx.lineWidth = mm(0.6);
          ctx.strokeRect(mm(x - 0.8), mm(y - 0.8), mm(cellW + 1.6), mm(boxH + 1.6));
        }
        ctx.textAlign = 'center';
        ctx.fillStyle = '#222';
        ctx.font = `${isCurrent ? 700 : 400} ${mm(2.9)}px Inter, sans-serif`;
        const text = `Brightness ${signed(a.brightness)}  ·  Saturation ${signed(a.saturation)}${isCurrent ? '  (current)' : ''}`;
        ctx.fillText(text, mm(x + cellW / 2), mm(y + boxH + 4.2));
      }),
    );

    const pdf = await newPdf('Photo colour test');
    await addCanvasPage(pdf, canvas, SHEET_W, SHEET_H);
    return { name: 'photo-colour-test.pdf', bytes: await pdf.save() };
  } finally {
    full.release();
    releaseAdjustScratch();
    canvas.width = canvas.height = 0;
  }
}

/** Two labelled sheets so you can check how your printer flips paper before using photo paper. */
export async function exportTestSheets(settings: Settings): Promise<OutputFile> {
  const s = 150 / 25.4;
  const pdf = await newPdf('Zine printer test');
  const canvas = document.createElement('canvas');
  await document.fonts.load('700 40px Inter');
  const sides = [
    { sheet: 0, face: 'front' as const, rotate: false },
    { sheet: 1, face: 'front' as const, rotate: false },
    ...(settings.reverseBacks ? [1, 0] : [0, 1]).map((sheet) => ({ sheet, face: 'back' as const, rotate: settings.rotateBacks })),
  ];
  for (const side of sides) {
    canvas.width = Math.round(SHEET_W * s);
    canvas.height = Math.round(SHEET_H * s);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (side.rotate) {
      ctx.translate(canvas.width, canvas.height);
      ctx.rotate(Math.PI);
    }
    const mm = (v: number) => v * s;
    const isFront = side.face === 'front';
    ctx.fillStyle = '#111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // fold line
    ctx.strokeStyle = '#999';
    ctx.setLineDash([mm(3), mm(3)]);
    ctx.lineWidth = mm(0.3);
    ctx.beginPath();
    ctx.moveTo(mm(SHEET_W / 2), 0);
    ctx.lineTo(mm(SHEET_W / 2), mm(SHEET_H));
    ctx.stroke();
    ctx.setLineDash([]);
    // "top" arrows
    for (const cx of [SHEET_W / 4, (SHEET_W * 3) / 4]) {
      ctx.beginPath();
      ctx.moveTo(mm(cx), mm(14));
      ctx.lineTo(mm(cx - 8), mm(26));
      ctx.lineTo(mm(cx + 8), mm(26));
      ctx.closePath();
      ctx.fill();
      ctx.font = `700 ${mm(5)}px Inter, sans-serif`;
      ctx.fillText('TOP', mm(cx), mm(33));
    }
    ctx.font = `700 ${mm(70)}px Inter, sans-serif`;
    ctx.fillText(String(side.sheet + 1), mm(SHEET_W / 2 - 50), mm(100));
    ctx.font = `700 ${mm(14)}px Inter, sans-serif`;
    ctx.fillText(isFront ? 'FRONT' : 'BACK', mm(SHEET_W / 2 + 50), mm(88));
    ctx.font = `400 ${mm(6)}px Inter, sans-serif`;
    ctx.fillText(`Sheet ${side.sheet + 1}`, mm(SHEET_W / 2 + 50), mm(108));
    ctx.font = `400 ${mm(4.2)}px Inter, sans-serif`;
    const lines = isFront
      ? ['Print pages 1–2 (both fronts) first.', 'Put the printed sheets back in the tray so the blank side gets printed,', 'then print pages 3–4 (the backs).']
      : [
          'Flip the sheet left-to-right, like turning a page in a book.',
          'Upside down compared with the front?  → switch "Rotate backs 180°"',
          'Different sheet number on each side?  → switch "Reverse back order"',
        ];
    lines.forEach((l, i) => ctx.fillText(l, mm(SHEET_W / 2), mm(150 + i * 8)));
    await addCanvasPage(pdf, canvas, SHEET_W, SHEET_H);
  }
  return { name: 'zine-printer-test.pdf', bytes: await pdf.save() };
}

export function downloadFile(file: OutputFile) {
  const blob = new Blob([file.bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
