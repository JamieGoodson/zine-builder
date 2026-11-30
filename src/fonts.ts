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
import { fontFiles, fontFileUrl, type GoogleFace, type GoogleFontInfo } from './googleFonts';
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

/** Goes up whenever a font is added or finishes loading, so cached text layouts know they're stale. */
export let fontGeneration = 0;

function notify() {
  fontGeneration++;
  fontEvents.dispatchEvent(new Event('change'));
}

type FontUse = FontStyle & { text?: string };

// The characters to load a font for: a space (the basic latin file) plus anything non-ASCII, so
// fonts split into several files (Google ones are) also fetch the file for e.g. accented letters.
function sample(text = ''): string {
  let extra = '';
  for (const ch of new Set(text)) if (ch > '\u007f') extra += ch;
  return ' ' + [...extra].sort().join('').slice(0, 200);
}

/** Returns true if the font is ready to draw. Otherwise kicks off loading and fires a change event later. */
export function fontReady(el: FontUse): boolean {
  const css = fontCss(el, 20);
  const text = sample(el.text);
  if (document.fonts.check(css, text)) return true;
  const key = css + '\u0000' + text;
  if (!pending.has(key)) {
    pending.add(key);
    document.fonts
      .load(css, text)
      .catch(() => undefined)
      .finally(() => {
        notify();
      });
  }
  return false;
}

export async function loadFonts(els: FontUse[]): Promise<void> {
  await Promise.all(els.map((el) => document.fonts.load(fontCss(el, 20), sample(el.text)).catch(() => undefined)));
}

/** True if a font of this name is already in the picker. */
function taken(family: string) {
  return BUILTIN_FONTS.some((f) => f.family === family) || customFonts.includes(family) || googleFonts.includes(family);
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
  if (taken(family)) return;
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
  while (taken(family)) family = `${base} ${n++}`;
  await register(family, data); // throws if the file isn't a usable font
  await set('font:' + family, data);
  customFonts = [...customFonts, family];
  await set(FONT_LIST_KEY, customFonts);
  notify();
  return family;
}

// --- Google Fonts -----------------------------------------------------------------------
// Picking one downloads its files once and keeps them in IndexedDB, so it works offline from
// then on and can go into saved project files.

const GOOGLE_LIST_KEY = 'googleFonts';
/** Google fonts that have been downloaded, in the order they were picked. */
export let googleFonts: string[] = [];

function registerGoogle(family: string, faces: GoogleFace[]) {
  for (const f of faces) {
    // a URL rather than the bytes, so the browser only reads the files it needs
    const src = `url(${URL.createObjectURL(f.data)}) format("woff2")`;
    document.fonts.add(new FontFace(family, src, { weight: String(f.weight), style: f.style, unicodeRange: f.unicodeRange }));
  }
}

async function saveGoogle(family: string, faces: GoogleFace[]) {
  registerGoogle(family, faces);
  await set('gfont:' + family, faces);
  googleFonts = [...googleFonts, family];
  await set(GOOGLE_LIST_KEY, googleFonts);
  notify();
}

export async function loadGoogleFonts(): Promise<void> {
  const list = ((await get(GOOGLE_LIST_KEY)) as string[] | undefined) ?? [];
  const ok: string[] = [];
  for (const family of list) {
    try {
      const faces = (await get('gfont:' + family)) as GoogleFace[] | undefined;
      if (!faces?.length) continue;
      registerGoogle(family, faces);
      ok.push(family);
    } catch (e) {
      console.warn('could not load font', family, e);
    }
  }
  googleFonts = ok;
  notify();
}

export async function googleFontFaces(family: string): Promise<GoogleFace[] | undefined> {
  return (await get('gfont:' + family)) as GoogleFace[] | undefined;
}

const downloads = new Map<string, Promise<void>>();

/** Download a Google font (if it isn't already here). Throws if its main file can't be fetched. */
export function installGoogleFont(info: GoogleFontInfo): Promise<void> {
  if (taken(info.family)) return Promise.resolve();
  let p = downloads.get(info.family);
  if (!p) {
    p = (async () => {
      const files = fontFiles(info);
      const got = await Promise.all(
        files.map(async ({ url, ...face }) => {
          const res = await fetch(url).catch(() => null);
          if (!res?.ok) return null;
          return { ...face, data: new Blob([await res.arrayBuffer()], { type: 'font/woff2' }) };
        }),
      );
      // the regular latin file has to be there; the rest are nice to have
      if (!got[0]) throw new Error(`couldn’t download ${info.family}`);
      if (!taken(info.family)) await saveGoogle(info.family, got.filter((f): f is GoogleFace => !!f));
    })().finally(() => downloads.delete(info.family));
    downloads.set(info.family, p);
  }
  return p;
}

/** Add a Google font from a project file (skipped if it's already here). */
export async function installGoogleFontFaces(family: string, faces: GoogleFace[]): Promise<void> {
  if (!faces.length || taken(family)) return;
  await saveGoogle(family, faces);
}

const previews = new Map<string, string>();

/** A family name for showing a font's name in the picker before it's downloaded. Only fetches its regular file. */
export function previewFamily(info: GoogleFontInfo): string {
  if (taken(info.family)) return info.family;
  let name = previews.get(info.family);
  if (!name) {
    name = 'Zine preview ' + info.family;
    const src = `url(${fontFileUrl(info, 'latin', info.regular, 'normal')}) format("woff2")`;
    document.fonts.add(new FontFace(name, src, { unicodeRange: 'U+0000-00FF' }));
    previews.set(info.family, name);
  }
  return name;
}
