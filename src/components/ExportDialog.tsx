import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { downloadFile, exportTestSheets, exportZine, renderSide } from '../export';
import { previewImg } from '../images';
import type { ExportFormat, PhotoMeta, Slot } from '../model';
import { impose, pageLabel } from '../model';
import type { PhotoAdjust } from '../photoAdjust';
import { setExportOpen, setSettings, toast, usePhotoLookup, useSlots, useStore } from '../store';
import { PhotoAdjustControls, usePhotoAdjust } from './PhotoAdjust';
import { Icon } from './ui';

interface SheetSideProps {
  slots: Slot[];
  pair: [number, number];
  photo: (id: string) => PhotoMeta | undefined;
  adjust: PhotoAdjust | null;
}

function SheetSide({ slots, pair, photo, adjust }: SheetSideProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const epoch = useStore((s) => s.imgEpoch + s.fontEpoch);
  useLayoutEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    renderSide(ref.current!, slots, { pair, rotate: false }, { s: 0.5 * dpr, img: previewImg, photo, mode: 'print', adjust });
  }, [slots, pair, photo, epoch, adjust]);
  const total = slots.length;
  return (
    <div className="sheet-side">
      <canvas ref={ref} />
      <div className="sheet-nums">
        <span>{pageLabel(pair[0], total)}</span>
        <span>{pageLabel(pair[1], total)}</span>
      </div>
    </div>
  );
}

const FORMATS: { id: ExportFormat; title: string; desc: string }[] = [
  { id: 'single', title: 'One PDF', desc: 'All fronts, then all backs. You print it in two goes.' },
  { id: 'split', title: 'Two PDFs', desc: 'Fronts and backs as separate files — harder to mix up.' },
  { id: 'reading', title: 'A5 pages in reading order', desc: 'For sharing on screen. Not for printing the zine.' },
];

export function ExportDialog() {
  const slots = useSlots();
  const photo = usePhotoLookup();
  const settings = useStore((s) => s.settings);
  const pages = useStore((s) => s.doc.pages.length);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const plan = useMemo(() => impose(slots.length), [slots.length]);
  const S = plan.length;
  const blanks = slots.length - pages;
  // the previews show the photo colour too (deferred, so the sliders stay smooth); reading-order
  // pages are for screens and don't get it
  const adjust = useDeferredValue(usePhotoAdjust());
  const previewAdjust = settings.format === 'reading' ? null : adjust;
  // the colour test uses the selected photo, else the first one in the zine, else the library's first
  const testPhoto = useStore((s) => {
    const byId = (id: string | undefined) => (id ? s.photos.find((p) => p.id === id) : undefined);
    const sel = s.sel && s.doc.pages.find((p) => p.id === s.sel!.pageId)?.els.find((e) => e.id === s.sel!.elId);
    const first = s.doc.pages.flatMap((p) => p.els).find((e) => e.type === 'image');
    return (
      byId(sel?.type === 'image' ? sel.photoId : undefined) ??
      byId(first?.type === 'image' ? first.photoId : undefined) ??
      s.photos.find((p) => !p.hidden) ??
      null
    );
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && setExportOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy]);

  async function run() {
    setBusy({ done: 0, total: 1 });
    try {
      const files = await exportZine(slots, photo, settings, (done, total) => setBusy({ done, total }));
      for (const f of files) {
        downloadFile(f);
        await new Promise((r) => setTimeout(r, 400));
      }
      toast(files.length > 1 ? `Saved ${files.map((f) => f.name).join(' and ')}` : `Saved ${files[0].name}`);
    } catch (e) {
      console.error(e);
      toast('Export failed: ' + (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const range = (a: number, b: number) => (a === b ? `page ${a}` : `pages ${a}–${b}`);
  const frontsStep =
    settings.format === 'split' ? <>Print <b>zine-1-fronts.pdf</b></> : <>Print <b>{range(1, S)}</b> of zine-print.pdf</>;
  const backsStep =
    settings.format === 'split' ? <>print <b>zine-2-backs.pdf</b></> : <>print <b>{range(S + 1, 2 * S)}</b></>;

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && setExportOpen(false)}>
      <div className="modal" role="dialog" aria-label="Print your zine">
        <header className="modal-head">
          <div>
            <h2>Print your zine</h2>
            <p className="muted">
              {pages} pages → {S} sheet{S > 1 ? 's' : ''} of A4, printed on both sides, folded in half and stapled.
              {blanks > 0 && ` ${blanks} blank page${blanks > 1 ? 's were' : ' was'} added before the back cover to make a multiple of 4.`}
            </p>
          </div>
          <button className="icon-btn" onClick={() => setExportOpen(false)} disabled={!!busy} title="Close">
            <Icon name="x" />
          </button>
        </header>

        <div className="modal-body">
          <div className="col">
            <h3>Sheets</h3>
            <div className="sheets">
              {plan.map((sh) => (
                <div key={sh.sheet} className="sheet">
                  <div className="sheet-title">Sheet {sh.sheet + 1}</div>
                  <div className="sheet-sides">
                    <div>
                      <SheetSide slots={slots} pair={sh.front} photo={photo} adjust={previewAdjust} />
                      <small>Front</small>
                    </div>
                    <div>
                      <SheetSide slots={slots} pair={sh.back} photo={photo} adjust={previewAdjust} />
                      <small>Back (after flipping)</small>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="col">
            <h3>Your printer (no double-sided)</h3>
            <label className="check">
              <input type="checkbox" checked={settings.rotateBacks} onChange={(e) => setSettings({ rotateBacks: e.target.checked })} />
              <span>
                <b>Rotate backs 180°</b>
                <small>Most printers need this when you feed the stack back in the same edge first.</small>
              </span>
            </label>
            <label className="check">
              <input type="checkbox" checked={settings.reverseBacks} onChange={(e) => setSettings({ reverseBacks: e.target.checked })} />
              <span>
                <b>Reverse back order</b>
                <small>Turn on if sheet 1’s back ends up printed on the last sheet.</small>
              </span>
            </label>
            <button className="btn" onClick={async () => downloadFile(await exportTestSheets(settings))}>
              <Icon name="file" size={14} /> Download printer test (2 sheets)
            </button>
            <p className="hint">Print it once on scrap paper. The backs tell you which switch to flip if anything’s wrong.</p>

            <h3>File</h3>
            <div className="formats">
              {FORMATS.map((f) => (
                <label key={f.id} className={'format' + (settings.format === f.id ? ' on' : '')}>
                  <input type="radio" name="format" checked={settings.format === f.id} onChange={() => setSettings({ format: f.id })} />
                  <span>
                    <b>{f.title}</b>
                    <small>{f.desc}</small>
                  </span>
                </label>
              ))}
            </div>
            <div className="quality">
              <span>Quality</span>
              <div className="seg">
                {[300, 200].map((d) => (
                  <button key={d} className={settings.dpi === d ? 'on' : ''} onClick={() => setSettings({ dpi: d })}>
                    {d} dpi
                  </button>
                ))}
              </div>
            </div>

            <h3>Photo colour</h3>
            <PhotoAdjustControls
              testPhoto={testPhoto}
              testNote="Select a photo on a page to test with that one instead."
              note={settings.format === 'reading' ? 'Not used for A5 pages in reading order, which are for screens.' : undefined}
            />

            {settings.format !== 'reading' && (
              <>
                <h3>Printing &amp; folding</h3>
                <ol className="steps">
                  <li>
                    {frontsStep} on A4. Set scale to <b>100% / Actual size</b> (not “Fit to page”).
                  </li>
                  <li>Put the printed sheets back in the tray so the blank side gets printed — same edge going in first.</li>
                  <li>Then {backsStep}.</li>
                  <li>Stack the sheets with sheet 1 at the bottom, cover side facing down.</li>
                  <li>Fold the stack in half and staple twice along the fold.</li>
                </ol>
              </>
            )}
          </div>
        </div>

        <footer className="modal-foot">
          {busy ? (
            <div className="export-progress">
              <div className="bar">
                <div style={{ width: `${(busy.done / Math.max(1, busy.total)) * 100}%` }} />
              </div>
              Rendering {Math.min(busy.done + 1, busy.total)} of {busy.total} at {settings.dpi} dpi…
            </div>
          ) : (
            <span className="muted">Rendered at {settings.dpi} dpi from your original photos.</span>
          )}
          <button className="btn primary big" onClick={run} disabled={!!busy}>
            <Icon name="download" size={16} /> {settings.format === 'split' ? 'Download PDFs' : 'Download PDF'}
          </button>
        </footer>
      </div>
    </div>
  );
}
