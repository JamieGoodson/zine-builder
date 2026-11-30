import { describe, expect, it } from 'vitest';
import { fontFiles, parseCatalogue, searchCatalogue } from './googleFonts';
import list from './googleFontList.json';

const [lobster, roboto, bebas] = parseCatalogue([
  ['Lobster', 'd', 400, 0, 0, 1],
  ['Roboto', 's', 400, 700, 1, 1],
  ['Bebas Neue', 'd', 400, 0, 0, 0, 'bebas-neue-odd'],
]);

describe('Google fonts', () => {
  it('reads the generated list', () => {
    const all = parseCatalogue(list as Parameters<typeof parseCatalogue>[0]);
    expect(all.length).toBeGreaterThan(1000);
    expect(all.every((f) => f.family && f.id && f.regular > 0 && f.category !== 'Other')).toBe(true);
  });

  it('works out the fontsource id', () => {
    expect(roboto.id).toBe('roboto');
    expect(bebas.id).toBe('bebas-neue-odd');
  });

  it('downloads regular/bold × upright/italic for each latin subset the font has', () => {
    expect(fontFiles(bebas).map((f) => f.url)).toEqual(['https://cdn.jsdelivr.net/fontsource/fonts/bebas-neue-odd@latest/latin-400-normal.woff2']);
    expect(fontFiles(lobster).map((f) => `${f.subset}-${f.weight}-${f.style}`)).toEqual(['latin-400-normal', 'latin-ext-400-normal']);
    const r = fontFiles(roboto);
    expect(r).toHaveLength(8);
    expect(r[0]).toMatchObject({ subset: 'latin', weight: 400, style: 'normal' }); // the one that must download
    expect(r.every((f) => f.unicodeRange.startsWith('U+'))).toBe(true);
  });

  it('searches by name or category, skipping fonts already in the picker', () => {
    const all = [lobster, roboto, bebas];
    expect(searchCatalogue(all, 'rob', () => false)).toEqual([roboto]);
    expect(searchCatalogue(all, 'display', () => false)).toEqual([lobster, bebas]);
    expect(searchCatalogue(all, '', (f) => f === 'Roboto')).toEqual([lobster, bebas]);
  });
});
