// Rebuilds src/googleFontList.json, the list of Google Fonts the font picker can search.
// Run with `npm run fonts:google` now and then to pick up new fonts.
//
// The font files themselves aren't bundled: the app downloads them from Fontsource's CDN when
// someone picks one. This list just says what exists, ordered most popular first.
import { writeFile } from 'node:fs/promises';

const OUT = new URL('../src/googleFontList.json', import.meta.url);
const CATEGORY = { 'sans-serif': 's', serif: 'r', display: 'd', handwriting: 'h', monospace: 'm' };

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const text = await res.text();
  return JSON.parse(text.slice(text.indexOf(text.trimStart()[0]))); // Google's endpoint prefixes junk
}

/** The weight closest to `target`, preferring the heavier on a tie. */
function closest(weights, target) {
  return [...weights].sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || b - a)[0];
}

const fonts = (await json('https://api.fontsource.org/v1/fonts')).filter(
  (f) => f.type === 'google' && CATEGORY[f.category] && f.subsets.includes('latin') && f.styles.includes('normal'),
);

// popularity ranks from Google (1 = most used); anything missing goes to the end
let rank = new Map();
try {
  const meta = await json('https://fonts.google.com/metadata/fonts');
  rank = new Map(meta.familyMetadataList.map((f) => [f.family, f.popularity]));
} catch (e) {
  console.warn('No popularity data, sorting alphabetically:', e.message);
}
fonts.sort((a, b) => (rank.get(a.family) ?? 1e9) - (rank.get(b.family) ?? 1e9) || a.family.localeCompare(b.family));

const slug = (family) => family.toLowerCase().replace(/\s+/g, '-');

// [family, category, regular weight, bold weight (0 = none), has italic, has latin-ext, fontsource id if not the slug]
const list = fonts.map((f) => {
  const regular = closest(f.weights, 400);
  const heavier = f.weights.filter((w) => w >= 600 && w > regular);
  const row = [
    f.family,
    CATEGORY[f.category],
    regular,
    heavier.length ? closest(heavier, 700) : 0,
    f.styles.includes('italic') ? 1 : 0,
    f.subsets.includes('latin-ext') ? 1 : 0,
  ];
  if (f.id !== slug(f.family)) row.push(f.id);
  return row;
});

await writeFile(OUT, '[\n' + list.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n');
console.log(`Wrote ${list.length} fonts to ${OUT.pathname}`);
