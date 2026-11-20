// Cursors that turn with the element, like Figma's.
import { normAngle } from './geometry';

/** Direction of each handle from the element's centre, in degrees (0 = right, clockwise). */
export const HANDLE_ANGLE = { e: 0, se: 45, sw: 135, w: 180, nw: 225, ne: 315 } as const;
export type Handle = keyof typeof HANDLE_ANGLE;
export type Corner = 'nw' | 'ne' | 'sw' | 'se';

export function resizeCursor(angle: number): string {
  const a = ((angle % 180) + 180) % 180;
  if (a < 22.5 || a >= 157.5) return 'ew-resize';
  if (a < 67.5) return 'nwse-resize';
  if (a < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

const rotateCache = new Map<number, string>();

/** A curved double arrow pointing out from a corner. The drawing faces the top-right (315°). */
export function rotateCursor(angle: number): string {
  const a = Math.round(normAngle(angle - 315) / 5) * 5;
  let css = rotateCache.get(a);
  if (!css) {
    const arc = 'M11 10 A12 12 0 0 1 22 21';
    const svg =
      `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'>` +
      `<g transform='rotate(${a} 16 16)'>` +
      `<path d='${arc}' fill='none' stroke='white' stroke-width='5' stroke-linecap='round'/>` +
      `<path d='M5.5 10 L12 4.5 L12 15.5 Z M22 26.5 L16.5 20 L27.5 20 Z' fill='white' stroke='white' stroke-width='2.5' stroke-linejoin='round'/>` +
      `<path d='${arc}' fill='none' stroke='black' stroke-width='1.8'/>` +
      `<path d='M7 10 L12 6 L12 14 Z M22 25 L18 20 L26 20 Z' fill='black'/>` +
      `</g></svg>`;
    css = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16, crosshair`;
    rotateCache.set(a, css);
  }
  return css;
}
