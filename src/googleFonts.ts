// Google Fonts, downloaded on demand. The list of what exists (googleFontList.json, made by
// scripts/google-fonts.mjs) is its own chunk that only loads when the font picker opens, and a
// font's files come from Fontsource's CDN the first time someone picks it.

export interface GoogleFontInfo {
  family: string;
  /** Fontsource's name for it, used in the file URLs. */
  id: string;
  category: string;
  /** The weights downloaded for regular and bold text. bold is 0 when the font has nothing heavy enough. */
  regular: number;
  bold: number;
  italic: boolean;
  latinExt: boolean;
}

/** One downloaded font file. */
export interface GoogleFace {
  subset: string;
  weight: number;
  style: 'normal' | 'italic';
  unicodeRange: string;
  data: Blob;
}

const CDN = 'https://cdn.jsdelivr.net/fontsource/fonts';

const CATEGORIES: Record<string, string> = { s: 'Sans', r: 'Serif', d: 'Display', h: 'Handwriting', m: 'Mono' };

// Only the latin files are fetched, which covers English and most European languages.
export const UNICODE_RANGES: Record<string, string> = {
  latin:
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};

type Row = [family: string, category: string, regular: number, bold: number, italic: 0 | 1, latinExt: 0 | 1, id?: string];

export function parseCatalogue(rows: Row[]): GoogleFontInfo[] {
  return rows.map(([family, category, regular, bold, italic, latinExt, id]) => ({
    family,
    id: id ?? family.toLowerCase().replace(/\s+/g, '-'),
    category: CATEGORIES[category] ?? 'Other',
    regular,
    bold,
    italic: !!italic,
    latinExt: !!latinExt,
  }));
}

let catalogue: Promise<GoogleFontInfo[]> | null = null;

/** Every Google font, most popular first. */
export function googleCatalogue(): Promise<GoogleFontInfo[]> {
  catalogue ??= import('./googleFontList.json')
    .then((m) => parseCatalogue(m.default as unknown as Row[]))
    .catch((e) => {
      catalogue = null; // let it try again next time
      throw e;
    });
  return catalogue;
}

export function fontFileUrl(f: GoogleFontInfo, subset: string, weight: number, style: string) {
  return `${CDN}/${f.id}@latest/${subset}-${weight}-${style}.woff2`;
}

/** The files to download for a font: regular and bold, upright and italic, where the font has them. */
export function fontFiles(f: GoogleFontInfo) {
  const out: (Omit<GoogleFace, 'data'> & { url: string })[] = [];
  for (const subset of f.latinExt ? ['latin', 'latin-ext'] : ['latin'])
    for (const weight of f.bold ? [f.regular, f.bold] : [f.regular])
      for (const style of f.italic ? (['normal', 'italic'] as const) : (['normal'] as const))
        out.push({ subset, weight, style, unicodeRange: UNICODE_RANGES[subset], url: fontFileUrl(f, subset, weight, style) });
  return out;
}

/** Fonts matching a search, most popular first. Matches on the name, or on a category like "serif". */
export function searchCatalogue(list: GoogleFontInfo[], query: string, skip: (family: string) => boolean): GoogleFontInfo[] {
  const q = query.trim().toLowerCase();
  return list.filter((f) => !skip(f.family) && (!q || f.family.toLowerCase().includes(q) || f.category.toLowerCase().startsWith(q)));
}
