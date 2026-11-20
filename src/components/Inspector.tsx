import { useEffect, useRef } from 'react';
import type { ImageEl, Page, TextEl } from '../model';
import { normAngle } from '../geometry';
import { PAGE_H, PAGE_W, pageLabel, PT_TO_MM } from '../model';
import {
  addText,
  deletePage,
  deleteSelected,
  duplicatePage,
  duplicateSelected,
  fitBox,
  getPhoto,
  insertPage,
  makeRealPage,
  movePage,
  reorderSelected,
  setPageBg,
  setSettings,
  updateEl,
  useSlots,
  useStore,
  type FitMode,
} from '../store';
import { FontPicker } from './FontPicker';
import { Icon, NumField, Section } from './ui';

const BG_SWATCHES = ['#ffffff', '#f3ede2', '#e6e6e6', '#1a1a1a', '#000000'];
const TEXT_SWATCHES = ['#111111', '#ffffff', '#7a7a7a', '#c8341f', '#1f4fc8'];

export function Inspector() {
  const sel = useStore((s) => s.sel);
  const pages = useStore((s) => s.doc.pages);
  const page = sel ? pages.find((p) => p.id === sel.pageId) : undefined;
  const el = page?.els.find((e) => e.id === sel?.elId);
  return (
    <aside className="panel inspector">
      {page && el ? (
        el.type === 'image' ? (
          <ImageProps page={page} el={el} />
        ) : (
          <TextProps page={page} el={el} />
        )
      ) : (
        <PageProps />
      )}
    </aside>
  );
}

function Arrange() {
  return (
    <Section title="Arrange">
      <div className="btn-row">
        <button className="btn" onClick={() => reorderSelected('front')} title="Bring to front">
          <Icon name="front" size={14} /> Front
        </button>
        <button className="btn" onClick={() => reorderSelected('back')} title="Send to back">
          <Icon name="back" size={14} /> Back
        </button>
        <button className="btn" onClick={duplicateSelected} title="Duplicate (⌘D)">
          <Icon name="copy" size={14} />
        </button>
        <button className="btn danger" onClick={deleteSelected} title="Delete (⌫)">
          <Icon name="trash" size={14} />
        </button>
      </div>
    </Section>
  );
}

function Position({ page, el, h }: { page: Page; el: ImageEl | TextEl; h: number }) {
  const key = (k: string) => `${k}:${el.id}`;
  return (
    <Section title="Position">
      <div className="grid2">
        <NumField label="X" suffix="mm" value={el.x} onChange={(x) => updateEl(page.id, el.id, { x }, key('x'))} />
        <NumField label="Y" suffix="mm" value={el.y} onChange={(y) => updateEl(page.id, el.id, { y }, key('y'))} />
        <NumField label="W" suffix="mm" min={3} value={el.w} onChange={(w) => updateEl(page.id, el.id, { w }, key('w'))} />
        {el.type === 'image' && <NumField label="H" suffix="mm" min={3} value={h} onChange={(nh) => updateEl(page.id, el.id, { w: (el.w * nh) / h }, key('w'))} />}
      </div>
      <div className="btn-row">
        <button className="btn" onClick={() => updateEl(page.id, el.id, { x: (PAGE_W - el.w) / 2 })}>
          Centre ↔
        </button>
        <button className="btn" onClick={() => updateEl(page.id, el.id, { y: (PAGE_H - h) / 2 })}>
          Centre ↕
        </button>
      </div>
    </Section>
  );
}

function ImageProps({ page, el }: { page: Page; el: ImageEl }) {
  const photo = getPhoto(el.photoId);
  const border = useStore((s) => s.settings.border);
  if (!photo) return null;
  const ar = photo.w / photo.h;
  const h = el.w / ar;
  const rot = el.rot ?? 0;
  const fitW = fitBox(photo, 'fit', 0, rot).w;
  const scale = Math.round((el.w / fitW) * 100);
  const dpi = Math.round(photo.w / (el.w / 25.4));

  const fit = (mode: FitMode) => updateEl(page.id, el.id, fitBox(photo, mode, border, rot));
  const setRot = (deg: number, coalesce?: string) =>
    updateEl(page.id, el.id, { rot: Math.round(normAngle(deg) * 10) / 10 || 0 }, coalesce);
  const setScale = (pct: number) => {
    const w = (fitW * pct) / 100;
    const cx = el.x + el.w / 2;
    const cy = el.y + h / 2;
    updateEl(page.id, el.id, { w, x: cx - w / 2, y: cy - w / ar / 2 }, 'scale:' + el.id);
  };

  return (
    <>
      <div className="panel-head">
        <h2>Photo</h2>
        <span className="muted ellipsis" title={photo.name}>
          {photo.name}
        </span>
      </div>
      <Section title="Fit">
        <div className="btn-row">
          <button className="btn" onClick={() => fit('fill')} title="Cover the whole page (edges get cropped)">
            Fill page
          </button>
          <button className="btn" onClick={() => fit('fit')} title="Whole photo, as big as fits">
            Fit page
          </button>
          <button className="btn" onClick={() => fit('border')} title={`Whole photo inside a ${border}mm border`}>
            Border
          </button>
        </div>
      </Section>
      <Section title="Scale" aside={<span className="muted">{scale}%</span>}>
        <input type="range" min={10} max={400} value={Math.min(400, scale)} onChange={(e) => setScale(+e.target.value)} />
        <p className="hint">100% = whole photo fits the page. Drag the corners on the page to resize, drag the photo to move it.</p>
      </Section>
      <Section title="Rotate" aside={<span className="muted">{rot}°</span>}>
        <div className="rotate-row">
          <NumField label="Angle" suffix="°" step={1} value={rot} onChange={(v) => setRot(v, 'rot:' + el.id)} />
          <div className="seg">
            <button onClick={() => setRot(rot - 90)} title="Rotate 90° left">
              <Icon name="rotateLeft" size={14} />
            </button>
            <button onClick={() => setRot(rot + 90)} title="Rotate 90° right">
              <Icon name="rotateRight" size={14} />
            </button>
            <button onClick={() => setRot(0)} disabled={!rot} title="Straighten">
              0°
            </button>
          </div>
        </div>
        <p className="hint">Or grab just outside a corner of the photo and drag. Hold ⇧ to snap to 15°.</p>
      </Section>
      <Position page={page} el={el} h={h} />
      <Section title="Print quality">
        <p className={'hint' + (dpi < 150 ? ' warn' : '')}>
          {dpi >= 250 ? '✓ ' : dpi < 150 ? '⚠ ' : ''}
          About {dpi} dpi at this size{dpi < 150 ? ' — may look soft when printed.' : dpi < 250 ? ' — fine for most prints.' : ' — sharp.'}
        </p>
      </Section>
      <Arrange />
    </>
  );
}

function TextProps({ page, el }: { page: Page; el: TextEl }) {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const focus = () => {
      area.current?.focus();
      area.current?.select();
    };
    window.addEventListener('zine:edit-text', focus);
    return () => window.removeEventListener('zine:edit-text', focus);
  }, []);
  const up = (patch: Partial<TextEl>, k?: string) => updateEl(page.id, el.id, patch, k ? `${k}:${el.id}` : undefined);

  return (
    <>
      <div className="panel-head">
        <h2>Text</h2>
      </div>
      <Section title="Content">
        <textarea ref={area} rows={4} value={el.text} onChange={(e) => up({ text: e.target.value }, 'text')} placeholder="Type something…" />
      </Section>
      <Section title="Font">
        <FontPicker value={el.font} onChange={(font) => up({ font })} />
        <div className="grid2">
          <NumField label="Size" suffix="pt" min={2} max={400} step={1} value={el.size} onChange={(size) => up({ size }, 'size')} />
          <NumField label="Line" suffix="×" min={0.5} max={4} step={0.05} digits={2} value={el.lineHeight} onChange={(lineHeight) => up({ lineHeight }, 'lh')} />
        </div>
        <div className="btn-row">
          <div className="seg">
            <button className={el.bold ? 'on' : ''} onClick={() => up({ bold: !el.bold })} title="Bold">
              <b>B</b>
            </button>
            <button className={el.italic ? 'on' : ''} onClick={() => up({ italic: !el.italic })} title="Italic">
              <i style={{ fontFamily: 'Georgia, serif' }}>I</i>
            </button>
          </div>
          <div className="seg">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={el.align === a ? 'on' : ''} onClick={() => up({ align: a })} title={`Align ${a}`}>
                <Icon name={a === 'left' ? 'alignLeft' : a === 'center' ? 'alignCenter' : 'alignRight'} size={14} />
              </button>
            ))}
          </div>
        </div>
        <div className="swatches">
          {TEXT_SWATCHES.map((c) => (
            <button key={c} title={c} aria-label={`Text colour ${c}`} className={'swatch' + (el.color.toLowerCase() === c ? ' on' : '')} style={{ background: c }} onClick={() => up({ color: c })} />
          ))}
          <label className="swatch custom" title="Pick a colour">
            <input type="color" value={el.color} onChange={(e) => up({ color: e.target.value }, 'color')} />
          </label>
        </div>
        <p className="hint">
          Tip: {el.size}pt ≈ {(el.size * PT_TO_MM).toFixed(1)}mm tall. Body text usually 9–12pt.
        </p>
      </Section>
      <Position page={page} el={el} h={0} />
      <Arrange />
    </>
  );
}

function PageProps() {
  const slots = useSlots();
  const total = slots.length;
  const activeSlot = useStore((s) => Math.min(s.activeSlot, total - 1));
  const pages = useStore((s) => s.doc.pages);
  const settings = useStore((s) => s.settings);
  const page = slots[activeSlot];
  const idx = page ? pages.indexOf(page) : -1;
  const name = activeSlot === 0 ? 'Front cover' : activeSlot === total - 1 ? 'Back cover' : `Page ${pageLabel(activeSlot, total)}`;

  return (
    <>
      <div className="panel-head">
        <h2>{page ? name : 'Blank page'}</h2>
      </div>
      {!page ? (
        <Section title="Auto blank">
          <p className="hint">
            Folded zines need a multiple of 4 pages, so this blank page was added for you. Drop a photo on it or add text to use it.
          </p>
          <button className="btn wide" onClick={() => makeRealPage(activeSlot)}>
            Use this page
          </button>
        </Section>
      ) : (
        <>
          <Section title="Add">
            <button className="btn wide" onClick={() => addText(activeSlot)}>
              <Icon name="text" size={14} /> Add text
            </button>
            <p className="hint">Drag photos from the left onto the page.</p>
          </Section>
          <Section title="Background">
            <div className="swatches">
              {BG_SWATCHES.map((c) => (
                <button key={c} title={c} aria-label={`Background ${c}`} className={'swatch' + (page.bg.toLowerCase() === c ? ' on' : '')} style={{ background: c }} onClick={() => setPageBg(page.id, c)} />
              ))}
              <label className="swatch custom" title="Pick a colour">
                <input type="color" value={page.bg} onChange={(e) => setPageBg(page.id, e.target.value)} />
              </label>
            </div>
          </Section>
          <Section title="Page">
            <div className="btn-grid">
              <button className="btn" onClick={() => insertPage(idx)}>
                Insert before
              </button>
              <button className="btn" onClick={() => insertPage(idx + 1)}>
                Insert after
              </button>
              <button className="btn" onClick={() => movePage(page.id, -1)} disabled={idx <= 0}>
                ← Move earlier
              </button>
              <button className="btn" onClick={() => movePage(page.id, 1)} disabled={idx >= pages.length - 1}>
                Move later →
              </button>
              <button className="btn" onClick={() => duplicatePage(page.id)}>
                Duplicate
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  if (page.els.length && !confirm('Delete this page and everything on it?')) return;
                  deletePage(page.id);
                }}
              >
                Delete
              </button>
            </div>
          </Section>
        </>
      )}
      <Section title="Printer & guides">
        <NumField label="Printer margin" suffix="mm" min={0} max={20} step={0.5} value={settings.printerMargin} onChange={(printerMargin) => setSettings({ printerMargin })} />
        <NumField label="Photo border" suffix="mm" min={0} max={40} step={1} value={settings.border} onChange={(border) => setSettings({ border })} />
        <label className="check">
          <input type="checkbox" checked={settings.showGuides} onChange={(e) => setSettings({ showGuides: e.target.checked })} />
          Show guides
        </label>
        <p className="hint">
          <span className="key red" /> Red = edge your printer probably can’t reach (set 0 if it prints borderless).
          <br />
          <span className="key blue" /> Blue dashes = the “Border” fit size.
        </p>
      </Section>
    </>
  );
}
