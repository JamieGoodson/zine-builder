import { useEffect, useRef, useState } from 'react';
import { addFontFile, BUILTIN_FONTS, customFonts } from '../fonts';
import { toast, useStore } from '../store';

export function FontPicker({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  useStore((s) => s.fontEpoch); // refresh when custom fonts load
  const [open, setOpen] = useState(false);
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

  const groups = new Map<string, string[]>();
  for (const f of BUILTIN_FONTS) groups.set(f.group, [...(groups.get(f.group) ?? []), f.family]);
  if (customFonts.length) groups.set('Your fonts', customFonts);

  return (
    <div className="font-picker" ref={root}>
      <button className="font-current" style={{ fontFamily: `"${value}"` }} onClick={() => setOpen(!open)}>
        {value}
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="font-menu">
          {[...groups].map(([group, fams]) => (
            <div key={group}>
              <div className="font-group">{group}</div>
              {fams.map((f) => (
                <button
                  key={f}
                  className={'font-option' + (f === value ? ' active' : '')}
                  style={{ fontFamily: `"${f}"` }}
                  onClick={() => {
                    onChange(f);
                    setOpen(false);
                  }}
                >
                  {f}
                </button>
              ))}
            </div>
          ))}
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
