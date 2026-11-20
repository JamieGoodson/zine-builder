// Bundled fonts (served locally via @fontsource, so everything works offline).
import '@fontsource/inter/400.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/400-italic.css';
import '@fontsource/inter/700-italic.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/archivo-black/400.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/oswald/400.css';
import '@fontsource/oswald/700.css';
import '@fontsource/playfair-display/400.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/playfair-display/400-italic.css';
import '@fontsource/playfair-display/700-italic.css';
import '@fontsource/libre-baskerville/400.css';
import '@fontsource/libre-baskerville/700.css';
import '@fontsource/libre-baskerville/400-italic.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/700.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/cormorant-garamond/700-italic.css';
import '@fontsource/dm-serif-display/400.css';
import '@fontsource/dm-serif-display/400-italic.css';
import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/700.css';
import '@fontsource/eb-garamond/400-italic.css';
import '@fontsource/eb-garamond/700-italic.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import '@fontsource/space-mono/400-italic.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/700.css';
import '@fontsource/ibm-plex-mono/400-italic.css';
import '@fontsource/special-elite/400.css';
import '@fontsource/courier-prime/400.css';
import '@fontsource/courier-prime/700.css';
import '@fontsource/courier-prime/400-italic.css';
import '@fontsource/caveat/400.css';
import '@fontsource/caveat/700.css';
import '@fontsource/permanent-marker/400.css';

import { get, set } from 'idb-keyval';
import type { TextEl } from './model';
import { PT_TO_MM } from './model';

export interface FontDef {
  family: string;
  group: string;
}

export const BUILTIN_FONTS: FontDef[] = [
  { family: 'Inter', group: 'Sans' },
  { family: 'Space Grotesk', group: 'Sans' },
  { family: 'Archivo Black', group: 'Sans' },
  { family: 'Oswald', group: 'Sans' },
  { family: 'Bebas Neue', group: 'Sans' },
  { family: 'Playfair Display', group: 'Serif' },
  { family: 'Libre Baskerville', group: 'Serif' },
  { family: 'Cormorant Garamond', group: 'Serif' },
  { family: 'EB Garamond', group: 'Serif' },
  { family: 'DM Serif Display', group: 'Serif' },
  { family: 'Special Elite', group: 'Typewriter & mono' },
  { family: 'Courier Prime', group: 'Typewriter & mono' },
  { family: 'Space Mono', group: 'Typewriter & mono' },
  { family: 'IBM Plex Mono', group: 'Typewriter & mono' },
  { family: 'Caveat', group: 'Handwritten' },
  { family: 'Permanent Marker', group: 'Handwritten' },
  { family: 'Helvetica Neue', group: 'System' },
  { family: 'Georgia', group: 'System' },
  { family: 'Times New Roman', group: 'System' },
  { family: 'American Typewriter', group: 'System' },
];

type FontStyle = Pick<TextEl, 'font' | 'bold' | 'italic'>;

export function fontCss(el: FontStyle, px: number): string {
  return `${el.italic ? 'italic ' : ''}${el.bold ? 700 : 400} ${px}px "${el.font}", sans-serif`;
}

export function textSizeMm(el: Pick<TextEl, 'size'>): number {
  return el.size * PT_TO_MM;
}

// --- loading -------------------------------------------------------------------------

export const fontEvents = new EventTarget();
const pending = new Set<string>();

function notify() {
  fontEvents.dispatchEvent(new Event('change'));
}

/** Returns true if the font is ready to draw. Otherwise kicks off loading and fires a change event later. */
export function fontReady(el: FontStyle): boolean {
  const css = fontCss(el, 20);
  if (document.fonts.check(css)) return true;
  if (!pending.has(css)) {
    pending.add(css);
    document.fonts
      .load(css)
      .catch(() => undefined)
      .finally(() => {
        notify();
      });
  }
  return false;
}

export async function loadFonts(els: FontStyle[]): Promise<void> {
  await Promise.all(els.map((el) => document.fonts.load(fontCss(el, 20)).catch(() => undefined)));
}

// --- user-supplied font files ---------------------------------------------------------

const FONT_LIST_KEY = 'customFonts';
export let customFonts: string[] = [];

async function register(family: string, data: ArrayBuffer) {
  const face = new FontFace(family, data);
  await face.load();
  document.fonts.add(face);
}

export async function loadCustomFonts(): Promise<void> {
  const list = ((await get(FONT_LIST_KEY)) as string[] | undefined) ?? [];
  const ok: string[] = [];
  for (const family of list) {
    try {
      const data = (await get('font:' + family)) as ArrayBuffer | undefined;
      if (!data) continue;
      await register(family, data);
      ok.push(family);
    } catch (e) {
      console.warn('could not load font', family, e);
    }
  }
  customFonts = ok;
  notify();
}

/** Add a font from a project file under its saved name (skipped if it's already here). */
export async function installFont(family: string, data: ArrayBuffer): Promise<void> {
  if (customFonts.includes(family) || BUILTIN_FONTS.some((f) => f.family === family)) return;
  await register(family, data);
  await set('font:' + family, data);
  customFonts = [...customFonts, family];
  await set(FONT_LIST_KEY, customFonts);
  notify();
}

export async function addFontFile(file: File): Promise<string> {
  const data = await file.arrayBuffer();
  const base = file.name.replace(/\.(ttf|otf|woff2?|)$/i, '').replace(/[^\w\s-]/g, ' ').trim() || 'Custom font';
  let family = base;
  let n = 2;
  while (customFonts.includes(family) || BUILTIN_FONTS.some((f) => f.family === family)) family = `${base} ${n++}`;
  await register(family, data); // throws if the file isn't a usable font
  await set('font:' + family, data);
  customFonts = [...customFonts, family];
  await set(FONT_LIST_KEY, customFonts);
  notify();
  return family;
}
