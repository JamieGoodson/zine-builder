import { describe, expect, it } from 'vitest';
import { fitBox, normAngle, resizeFromCorner, rotatedBounds } from './geometry';
import { PAGE_H, PAGE_W } from './model';

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('normAngle', () => {
  it('wraps into [-180, 180)', () => {
    expect(normAngle(0)).toBe(0);
    expect(normAngle(190)).toBe(-170);
    expect(normAngle(-190)).toBe(170);
    expect(normAngle(720 + 45)).toBe(45);
  });
});

describe('rotatedBounds', () => {
  it('swaps width and height at 90°', () => {
    const b = rotatedBounds({ x: 0, y: 0, w: 40, h: 20 }, 90);
    close(b.w, 20);
    close(b.h, 40);
    close(b.x, 10);
    close(b.y, -10);
  });
});

describe('resizeFromCorner', () => {
  it('matches plain corner resize when not rotated', () => {
    const r = resizeFromCorner({ x: 10, y: 10, w: 40, h: 20 }, 0, 1, 1, 40, 20);
    close(r.x, 10);
    close(r.y, 10);
    close(r.w, 80);
    close(r.h, 40);
  });

  it('keeps the opposite corner fixed on the page when rotated', () => {
    const o = { x: 10, y: 10, w: 40, h: 20 };
    const rot = 30;
    const corner = (b: typeof o, hx: number, hy: number) => {
      const c = Math.cos((rot * Math.PI) / 180);
      const s = Math.sin((rot * Math.PI) / 180);
      const u = (hx * b.w) / 2;
      const v = (hy * b.h) / 2;
      return { x: b.x + b.w / 2 + u * c - v * s, y: b.y + b.h / 2 + u * s + v * c };
    };
    const before = corner(o, -1, -1);
    const r = resizeFromCorner(o, rot, 1, 1, 15, 25);
    const after = corner(r, -1, -1);
    close(after.x, before.x);
    close(after.y, before.y);
    expect(r.w / r.h).toBeCloseTo(2, 6);
  });
});

describe('fitBox', () => {
  const landscape = { w: 3000, h: 2000 };

  it('fills the page without rotation', () => {
    const b = fitBox(landscape, 'fill', 0);
    close(b.w / 1.5, PAGE_H);
  });

  it('accounts for a 90° turn when filling', () => {
    // turned on its side, the photo's long edge runs down the page and its short edge across
    const b = fitBox(landscape, 'fill', 0, 90);
    close(b.w, Math.max(PAGE_H, 1.5 * PAGE_W));
    expect(b.w / 1.5).toBeGreaterThanOrEqual(PAGE_W - 1e-6);
  });

  it('fits inside the page at any angle', () => {
    for (const rot of [0, 15, 45, 90, 135]) {
      const f = fitBox(landscape, 'fit', 0, rot);
      const bounds = rotatedBounds({ x: f.x, y: f.y, w: f.w, h: f.w / 1.5 }, rot);
      expect(bounds.w).toBeLessThanOrEqual(PAGE_W + 1e-6);
      expect(bounds.h).toBeLessThanOrEqual(PAGE_H + 1e-6);
      close(bounds.x + bounds.w / 2, PAGE_W / 2);
    }
  });
});
