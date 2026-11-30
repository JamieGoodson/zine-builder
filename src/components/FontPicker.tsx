import { useEffect, useRef, useState } from 'react';
import { addFontFile, BUILTIN_FONTS, customFonts, googleFonts, installGoogleFont, previewFamily } from '../fonts';
import { googleCatalogue, searchCatalogue, type GoogleFontInfo } from '../googleFonts';
import { toast, useStore } from '../store';

const PAGE = 30;

export function FontPicker({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  useStore((s) => s.fontEpoch); // refresh when custom fonts load
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [catalogue, setCatalogue] = useState<GoogleFontInfo[] | 'loading' | 'failed'>('loading');
  const [downloading, setDownloading] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  // the Google list is its own chunk, fetched the first time the menu opens
  useEffect(() => {
    if (open && !Array.isArray(catalogue)) googleCatalogue().then(setCatalogue, () => setCatalogue('failed'));
  }, [open, catalogue]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setLimit(PAGE);
    }
  }, [open]);

  const q = query.trim().toLowerCase();
  const match = (f: string) => !q || f.toLowerCase().includes(q);
  const builtIn = new Set(BUILTIN_FONTS.map((f) => f.family));

  const groups = new Map<string, string[]>();
  for (const f of BUILTIN_FONTS) if (match(f.family)) groups.set(f.group, [...(groups.get(f.group) ?? []), f.family]);
  const yours = customFonts.filter(match);
  if (yours.length) groups.set('Your fonts', yours);
  const google = googleFonts.filter(match);
  if (google.length) groups.set('From Google Fonts', google);

  const results = Array.isArray(catalogue)
    ? searchCatalogue(catalogue, query, (f) => builtIn.has(f) || customFonts.includes(f) || googleFonts.includes(f))
    : [];

  function pick(family: string) {
    onChange(family);
    setOpen(false);
  }

  async function pickGoogle(f: GoogleFontInfo) {
    if (downloading) return;
    setDownloading(f.family);
    try {
      await installGoogleFont(f);
      pick(f.family);
    } catch {
      toast(`Couldn’t download ${f.family}. Are you offline?`);
    } finally {
      setDownloading(null);
    }
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Escape') setOpen(false);
    if (e.key === 'Enter') {
      const first = [...groups.values()].flat()[0];
      if (first) pick(first);
      else if (results[0]) pickGoogle(results[0]);
    }
  }

  return (
    <div className="font-picker" ref={root}>
      <button className="font-current" style={{ fontFamily: `"${value}"` }} onClick={() => setOpen(!open)}>
        {value}
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="font-menu">
          <div className="font-search">
            <input
              autoFocus
              type="search"
              value={query}
              placeholder={Array.isArray(catalogue) ? `Search ${catalogue.length.toLocaleString()} fonts…` : 'Search fonts…'}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE);
              }}
              onKeyDown={onKey}
            />
          </div>
          {[...groups].map(([group, fams]) => (
            <div key={group}>
              <div className="font-group">{group}</div>
              {fams.map((f) => (
                <button key={f} className={'font-option' + (f === value ? ' active' : '')} style={{ fontFamily: `"${f}"` }} onClick={() => pick(f)}>
                  {f}
                </button>
              ))}
            </div>
          ))}
          <div className="font-group">{q ? 'More on Google Fonts' : 'Popular on Google Fonts'}</div>
          {catalogue === 'loading' && <div className="font-note">Loading…</div>}
          {catalogue === 'failed' && <div className="font-note">Couldn’t load the Google Fonts list.</div>}
          {Array.isArray(catalogue) && !results.length && <div className="font-note">No Google fonts match “{query.trim()}”.</div>}
          {results.slice(0, limit).map((f) => (
            <GoogleOption key={f.family} font={f} busy={downloading === f.family} onPick={() => pickGoogle(f)} />
          ))}
          {results.length > limit && (
            <button className="font-more" onClick={() => setLimit(limit + PAGE)}>
              Show more ({(results.length - limit).toLocaleString()} left)
            </button>
          )}
          <button className="font-add" onClick={() => input.current?.click()}>
            + Add a font file (.ttf, .otf, .woff)
          </button>
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept=".ttf,.otf,.woff,.woff2,font/*"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            const fam = await addFontFile(file);
            onChange(fam);
            setOpen(false);
          } catch {
            toast(`Couldn’t load ${file.name} as a font.`);
          }
        }}
      />
    </div>
  );
}

/** A Google font that isn't downloaded yet. Its name shows in its own face once it scrolls into view. */
function GoogleOption({ font, busy, onPick }: { font: GoogleFontInfo; busy: boolean; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setSeen(true);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);

  return (
    <button ref={ref} className="font-option google" style={seen ? { fontFamily: `"${previewFamily(font)}", sans-serif` } : undefined} onClick={onPick}>
      <span>{font.family}</span>
      <span className="font-tag">{busy ? 'Downloading…' : font.category}</span>
    </button>
  );
}
