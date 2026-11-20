// Box maths for placing, resizing and rotating elements. A box is the element's
// un-rotated rectangle (mm); rotation (degrees, clockwise) is always around its centre.
import type { PhotoMeta } from './model';
import { PAGE_H, PAGE_W } from './model';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const RAD = Math.PI / 180;

/** Wrap an angle into [-180, 180). */
export function normAngle(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

function rotate(u: number, v: number, deg: number) {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return { x: u * c - v * s, y: u * s + v * c };
}

/** Axis-aligned bounding box of a rotated box. */
export function rotatedBounds(b: Box, rot: number): Box {
  const c = Math.abs(Math.cos(rot * RAD));
  const s = Math.abs(Math.sin(rot * RAD));
  const w = b.w * c + b.h * s;
  const h = b.w * s + b.h * c;
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
}

/**
 * Scale a (possibly rotated) box by dragging one of its corners. hx/hy are the corner's
 * direction (-1 or 1) in the box's own frame; dx/dy is the pointer movement in mm.
 * The opposite corner stays put on the page.
 */
export function resizeFromCorner(o: Box, rot: number, hx: number, hy: number, dx: number, dy: number, minW = 3): Box {
  const local = rotate(dx, dy, -rot);
  const k = Math.max(0.03, ((o.w + hx * local.x) / o.w + (o.h + hy * local.y) / o.h) / 2);
  const w = Math.max(minW, o.w * k);
  const h = o.h * (w / o.w);
  const anchorOff = rotate((-hx * o.w) / 2, (-hy * o.h) / 2, rot);
  const anchor = { x: o.x + o.w / 2 + anchorOff.x, y: o.y + o.h / 2 + anchorOff.y };
  const toCentre = rotate((hx * w) / 2, (hy * h) / 2, rot);
  return { x: anchor.x + toCentre.x - w / 2, y: anchor.y + toCentre.y - h / 2, w, h };
}

export type FitMode = 'fill' | 'fit' | 'border';

/** Size + position a photo on a page: cover it, contain it, or contain it inside a border. Rotation-aware. */
export function fitBox(photo: Pick<PhotoMeta, 'w' | 'h'>, mode: FitMode, border: number, rot = 0) {
  const ar = photo.w / photo.h;
  const box =
    mode === 'border'
      ? { x: border, y: border, w: PAGE_W - 2 * border, h: PAGE_H - 2 * border }
      : { x: 0, y: 0, w: PAGE_W, h: PAGE_H };
  const c = Math.abs(Math.cos(rot * RAD));
  const s = Math.abs(Math.sin(rot * RAD));
  const w =
    mode === 'fill'
      ? Math.max(box.w * c + box.h * s, ar * (box.w * s + box.h * c))
      : Math.min(box.w / (c + s / ar), box.h / (s + c / ar));
  const h = w / ar;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w };
}
