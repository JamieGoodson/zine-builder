import { describe, expect, it } from 'vitest';
import {
  A4_H,
  A4_W,
  cellBox,
  compareNames,
  cutLines,
  gridFor,
  layoutCard,
  maxBorder,
  photoSpace,
  PER_SHEET_STEPS,
  sheetCount,
  snapPerSheet,
  stepPerSheet,
} from './storyboardLayout';

const opts = { fit: 'fit' as const, autoRotate: true, border: 6, captions: false };

describe('grids', () => {
  it('has a grid for every step that uses every card', () => {
    for (const n of PER_SHEET_STEPS) {
      const g = gridFor(n);
      expect(g.cols * g.rows).toBe(n);
      expect(g.cellW * g.cols).toBeCloseTo(A4_W);
      expect(g.cellH * g.rows).toBeCloseTo(A4_H);
    }
  });

  it('gives A6 cards at 4 per sheet', () => {
    expect(gridFor(4)).toMatchObject({ cols: 2, rows: 2, cellW: 105, cellH: 148.5 });
  });

  it('prints photos smaller with every extra step', () => {
    // biggest 4:3 photo (either way round) that fits a card, with no border
    let last = Infinity;
    for (const n of PER_SHEET_STEPS) {
      const l = layoutCard(gridFor(n), 0, { w: 4000, h: 3000 }, { ...opts, border: 0 }, 0);
      const area = l.photo.w * l.photo.h;
      expect(area).toBeLessThan(last);
      last = area;
    }
  });

  it('steps through the list and stops at the ends', () => {
    expect(stepPerSheet(4, 1)).toBe(6);
    expect(stepPerSheet(4, -1)).toBe(2);
    expect(stepPerSheet(1, -1)).toBe(1);
    expect(stepPerSheet(20, 1)).toBe(20);
    expect(snapPerSheet(5)).toBe(4);
    expect(snapPerSheet(100)).toBe(20);
  });

  it('counts sheets', () => {
    expect(sheetCount(0, 4)).toBe(0);
    expect(sheetCount(4, 4)).toBe(1);
    expect(sheetCount(9, 4)).toBe(3);
  });

  it('orders cards left to right, then down', () => {
    const g = gridFor(4);
    expect(cellBox(g, 1)).toMatchObject({ x: 105, y: 0 });
    expect(cellBox(g, 2)).toMatchObject({ x: 0, y: 148.5 });
  });
});

describe('layoutCard', () => {
  const g = gridFor(4); // portrait cards

  it('turns a landscape photo sideways on a portrait card', () => {
    const l = layoutCard(g, 0, { w: 4000, h: 3000 }, opts, 4);
    expect(l.photo.rot).toBe(-90);
    // on paper it's taller than wide
    expect(l.photo.clip.h).toBeGreaterThan(l.photo.clip.w);
    // fills the width inside the border
    expect(l.photo.clip.w).toBeCloseTo(105 - 12);
  });

  it('leaves photos alone when auto-rotate is off', () => {
    const l = layoutCard(g, 0, { w: 3000, h: 2000 }, { ...opts, autoRotate: false }, 4);
    expect(l.photo.rot).toBe(0);
    expect(l.photo.w).toBeCloseTo(105 - 12);
  });

  it('keeps the whole photo inside the border when fitting', () => {
    for (let i = 0; i < 4; i++) {
      const l = layoutCard(g, i, { w: 1000, h: 1000 }, opts, 4);
      const { clip } = l.photo;
      expect(clip.x).toBeGreaterThanOrEqual(l.card.x + 6 - 1e-9);
      expect(clip.x + clip.w).toBeLessThanOrEqual(l.card.x + l.card.w - 6 + 1e-9);
      expect(l.photo.w).toBeCloseTo(clip.w);
    }
  });

  it('crops to the photo area when filling', () => {
    const l = layoutCard(g, 0, { w: 1000, h: 1000 }, { ...opts, fit: 'fill' }, 4);
    expect(l.photo.clip).toMatchObject({ w: 105 - 12, h: 148.5 - 12 });
    expect(l.photo.h).toBeCloseTo(148.5 - 12);
  });

  it('keeps photos clear of the printer margin even with no border', () => {
    const l = layoutCard(g, 0, { w: 1000, h: 1000 }, { ...opts, border: 0, fit: 'fill' }, 5);
    expect(l.photo.clip.x).toBe(5);
    expect(l.photo.clip.y).toBe(5);
    // the inside edge goes right up to the cut
    expect(l.photo.clip.x + l.photo.clip.w).toBeCloseTo(105);
  });

  it('puts the caption under the photo, inside the card', () => {
    const l = layoutCard(g, 2, { w: 2000, h: 3000 }, { ...opts, captions: true }, 4);
    expect(l.caption).not.toBeNull();
    const cap = l.caption!;
    expect(cap.y).toBeGreaterThan(l.photo.clip.y + l.photo.clip.h);
    expect(cap.y + cap.size).toBeLessThanOrEqual(l.card.y + l.card.h - 4);
  });
});

describe('cutLines', () => {
  it('cuts once each way at 4 per sheet, inside the printer margin', () => {
    expect(cutLines(gridFor(4), 4)).toEqual([
      { x1: 105, y1: 4, x2: 105, y2: A4_H - 4 },
      { x1: 4, y1: 148.5, x2: A4_W - 4, y2: 148.5 },
    ]);
  });

  it('needs no cuts for one per sheet', () => {
    expect(cutLines(gridFor(1), 4)).toEqual([]);
  });
});

describe('compareNames', () => {
  it('sorts numbers naturally', () => {
    expect(['IMG_10.jpg', 'img_2.jpg', 'IMG_1.jpg'].sort(compareNames)).toEqual(['IMG_1.jpg', 'img_2.jpg', 'IMG_10.jpg']);
  });
});

describe('borders', () => {
  it('lets big cards have up to 20mm, small cards less', () => {
    expect(maxBorder(gridFor(4))).toBe(20);
    const small = gridFor(20);
    expect(maxBorder(small)).toBeLessThan(20);
    // still leaves at least 40% of the card for the photo
    expect(small.cellW - 2 * maxBorder(small)).toBeGreaterThanOrEqual(small.cellW * 0.4 - 1e-9);
  });

  it('works out the space a photo gets', () => {
    expect(photoSpace(gridFor(4), { border: 6, captions: false })).toEqual({ w: 93, h: 136.5 });
    expect(photoSpace(gridFor(4), { border: 0, captions: false })).toEqual({ w: 105, h: 148.5 });
    expect(photoSpace(gridFor(4), { border: 6, captions: true }).h).toBeLessThan(136.5);
  });

  it('caps a border left over from a bigger layout', () => {
    const g = gridFor(20);
    const l = layoutCard(g, 5, { w: 1000, h: 1000 }, { ...opts, border: 20 }, 0);
    expect(l.photo.clip.w).toBeCloseTo(g.cellW - 2 * maxBorder(g));
  });
});
