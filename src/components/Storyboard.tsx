import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { previewImg, previewUrl } from '../images';
import type { PhotoMeta } from '../model';
import type { PhotoAdjust } from '../photoAdjust';
import { useStore } from '../store';
import {
  clearPhotos,
  importToStoryboard,
  movePhoto,
  removePhoto,
  sendToZine,
  setOptions,
  setTestPhoto,
  sortByName,
  useStoryboard,
} from '../storyboard';
import {
  A4_H,
  A4_W,
  clampBorder,
  gridFor,
  MAX_PRINTER_MARGIN,
  maxBorder,
  PER_SHEET_STEPS,
  photoSpace,
  snapPerSheet,
  stepPerSheet,
  type StoryboardOptions,
} from '../storyboardLayout';
import { drawStoryboardSheet } from '../storyboardRender';
import { PhotoAdjustControls, usePhotoAdjust } from './PhotoAdjust';
import { Icon, NumField, Section } from './ui';

const ORDER_MIME = 'application/x-storyboard-photo';
const A_SIZES: Record<number, string> = { 1: 'A4', 2: 'A5', 4: 'A6', 8: 'A7', 16: 'A8' };

const sheetId = (k: number) => `sb-sheet-${k}`;
const isFileDrag = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

function PhotoInput({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept="image/*,.heic,.heif"
      multiple
      hidden
      onChange={(e) => {
        importToStoryboard([...(e.target.files ?? [])]);
        e.target.value = '';
      }}
    />
  );
}

// --- left: the photos, in print order -------------------------------------------------

function PhotoList() {
  const photos = useStoryboard((s) => s.photos);
  const importing = useStoryboard((s) => s.importing);
  const per = useStoryboard((s) => snapPerSheet(s.options.perSheet));
  useStore((s) => s.imgEpoch);
  const [fileOver, setFileOver] = useState(false);
  const [drop, setDrop] = useState<{ i: number; after: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  return (
    <aside
      className={'panel library' + (fileOver ? ' drop-over' : '')}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setFileOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setFileOver(false);
        setDrop(null);
      }}
      onDrop={(e) => {
        setFileOver(false);
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        importToStoryboard([...e.dataTransfer.files]);
      }}
    >
      <div className="panel-head">
        <h2>
          Photos <span className="count">{photos.length}</span>
        </h2>
        <button className="btn small" onClick={() => input.current?.click()}>
          <Icon name="plus" size={14} /> Add
        </button>
        <PhotoInput inputRef={input} />
      </div>

      <div className="library-body">
        {photos.length === 0 ? (
          <p className="hint sb-none">No photos yet. They’ll show up here in print order.</p>
        ) : (
          <div
            className="thumbs sb-thumbs"
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(ORDER_MIME)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              const t = (e.target as HTMLElement).closest<HTMLElement>('[data-idx]');
              if (!t) return;
              const r = t.getBoundingClientRect();
              const next = { i: Number(t.dataset.idx), after: e.clientX > r.left + r.width / 2 };
              if (next.i !== drop?.i || next.after !== drop.after) setDrop(next);
            }}
            onDrop={(e) => {
              if (!e.dataTransfer.types.includes(ORDER_MIME)) return;
              e.preventDefault();
              const id = e.dataTransfer.getData(ORDER_MIME);
              if (id && drop) movePhoto(id, drop.i + (drop.after ? 1 : 0));
              setDrop(null);
            }}
          >
            {photos.map((p, i) => [
              per > 1 && i % per === 0 && (
                <div key={'g' + i} className="sb-group">
                  Sheet {i / per + 1}
                </div>
              ),
              <div
                key={p.id}
                data-idx={i}
                className={'thumb' + (drop?.i === i ? (drop.after ? ' drop-after' : ' drop-before') : '')}
                draggable
                title={`${i + 1}. ${p.name}\nDrag to change the order. Click to find it on the sheets.`}
                onDragStart={(e) => {
                  e.dataTransfer.setData(ORDER_MIME, p.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => setDrop(null)}
                onClick={() =>
                  document.getElementById(sheetId(Math.floor(i / per)))?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                }
              >
                {previewUrl(p.id) ? <img src={previewUrl(p.id)} alt={p.name} draggable={false} /> : <div className="thumb-loading" />}
                <span className="sb-num">{i + 1}</span>
                <button
                  className="thumb-x"
                  title="Remove from the storyboard"
                  onClick={(e) => {
                    e.stopPropagation();
                    removePhoto(p.id);
                  }}
                >
                  <Icon name="x" size={12} />
                </button>
              </div>,
            ])}
          </div>
        )}
        {importing && (
          <div className="importing">
            <div className="bar">
              <div style={{ width: `${(importing.done / Math.max(1, importing.total)) * 100}%` }} />
            </div>
            Importing {Math.min(importing.done + 1, importing.total)} of {importing.total}…
          </div>
        )}
      </div>

      <div className="panel-foot">
        <div className="btn-row">
          <button className="btn small" onClick={sortByName} disabled={photos.length < 2} title="Sort by filename (IMG_2 before IMG_10)">
            Sort by name
          </button>
          <button
            className="btn small danger"
            disabled={!photos.length}
            onClick={() => {
              if (confirm(`Take all ${photos.length} photos off the storyboard? (You can undo this.)`)) clearPhotos();
            }}
          >
            Clear all
          </button>
        </div>
        <p className="hint">Drag photos to change the print order. Numbers match the captions on the cards.</p>
      </div>
    </aside>
  );
}

// --- middle: the sheets as they'll print -----------------------------------------------

interface SheetProps {
  k: number;
  photos: PhotoMeta[];
  first: number;
  options: StoryboardOptions;
  adjust: PhotoAdjust;
  epoch: number;
}

const SheetPreview = memo(function SheetPreview({ k, photos, first, options, adjust, epoch }: SheetProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!w) return;
    const c = ref.current!;
    const s = (w / A4_W) * (window.devicePixelRatio || 1);
    c.width = Math.round(A4_W * s);
    c.height = Math.round(A4_H * s);
    drawStoryboardSheet(c.getContext('2d')!, photos, first, options, { s, img: previewImg, mode: 'preview', adjust });
  }, [w, photos, first, options, adjust, epoch]);

  return (
    <figure className="sb-sheet" id={sheetId(k)}>
      <canvas ref={ref} />
      <figcaption>
        <b>Sheet {k + 1}</b>
        <span>{photos.length > 1 ? `Photos ${first + 1}–${first + photos.length}` : `Photo ${first + 1}`}</span>
      </figcaption>
    </figure>
  );
});

function useCaptionFonts() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.all([document.fonts.load('400 12px Inter'), document.fonts.load('700 12px Inter')])
      .catch(() => undefined)
      .then(() => setReady(true));
  }, []);
  return ready;
}

function Sheets() {
  const photos = useStoryboard((s) => s.photos);
  const options = useStoryboard((s) => s.options);
  const imgEpoch = useStore((s) => s.imgEpoch);
  // deferred so dragging a colour slider stays smooth with lots of sheets
  const adjust = useDeferredValue(usePhotoAdjust());
  const fonts = useCaptionFonts();
  const per = snapPerSheet(options.perSheet);
  const sheets = useMemo(() => {
    const out: PhotoMeta[][] = [];
    for (let i = 0; i < photos.length; i += per) out.push(photos.slice(i, i + per));
    return out;
  }, [photos, per]);
  const input = useRef<HTMLInputElement>(null);

  if (!photos.length) {
    return (
      <main className="sb-stage">
        <button className="sb-empty" onClick={() => input.current?.click()}>
          <Icon name="image" size={34} />
          <strong>Drop your photos here</strong>
          <span>
            They get printed {per === 1 ? 'one' : per} to an A4 sheet as cards you can cut apart, so you can lay them out on a
            table and work out the order for your zine.
          </span>
          <em>or click to browse</em>
        </button>
        <PhotoInput inputRef={input} />
      </main>
    );
  }

  return (
    <main className="sb-stage">
      <div className="sb-sheets">
        {sheets.map((onSheet, k) => (
          <SheetPreview
            key={k}
            k={k}
            photos={onSheet}
            first={k * per}
            options={options}
            adjust={adjust}
            epoch={imgEpoch * 2 + (fonts ? 1 : 0)}
          />
        ))}
      </div>
    </main>
  );
}

// --- right: layout options --------------------------------------------------------------

function OptionsPanel() {
  const options = useStoryboard((s) => s.options);
  const count = useStoryboard((s) => s.photos.length);
  const sbPhotos = useStoryboard((s) => s.photos);
  const testId = useStoryboard((s) => s.testPhotoId);
  const library = useStore((s) => s.photos);
  // pick from the storyboard first, then any zine library photos that aren't on it
  const testChoices = useMemo(() => {
    const on = new Set(sbPhotos.map((p) => p.id));
    return [
      { title: 'Storyboard', photos: sbPhotos },
      { title: 'Zine library', photos: library.filter((p) => !p.hidden && !on.has(p.id)) },
    ];
  }, [sbPhotos, library]);
  const testPhoto =
    testChoices.flatMap((c) => c.photos).find((p) => p.id === testId) ?? sbPhotos[0] ?? testChoices[1].photos[0] ?? null;
  const per = snapPerSheet(options.perSheet);
  const grid = gridFor(per);
  const fmt = (v: number) => String(Math.round(v * 10) / 10);
  const aSize = A_SIZES[per];
  const maxB = maxBorder(grid);
  const border = clampBorder(options.border, grid);
  const space = photoSpace(grid, options);

  return (
    <aside className="panel inspector">
      <Section title="Photos per sheet">
        <div className="stepper">
          <button
            className="icon-btn"
            onClick={() => setOptions({ perSheet: stepPerSheet(per, -1) })}
            disabled={per === PER_SHEET_STEPS[0]}
            title="Fewer, bigger photos"
          >
            <Icon name="minus" />
          </button>
          <b>{per}</b>
          <button
            className="icon-btn"
            onClick={() => setOptions({ perSheet: stepPerSheet(per, 1) })}
            disabled={per === PER_SHEET_STEPS[PER_SHEET_STEPS.length - 1]}
            title="More, smaller photos"
          >
            <Icon name="plus" />
          </button>
        </div>
        <p className="hint">
          {grid.cols} × {grid.rows} grid · cards {fmt(grid.cellW)} × {fmt(grid.cellH)} mm{aSize ? ` (${aSize})` : ''}.
          {aSize && per > 1 && ' Same shape as your zine pages.'}
        </p>
      </Section>

      <Section title="Photos">
        <div className="seg sb-seg">
          <button className={options.fit === 'fit' ? 'on' : ''} onClick={() => setOptions({ fit: 'fit' })}>
            Whole photo
          </button>
          <button className={options.fit === 'fill' ? 'on' : ''} onClick={() => setOptions({ fit: 'fill' })}>
            Fill card
          </button>
        </div>
        <p className="hint">
          {options.fit === 'fit' ? 'Nothing gets cropped.' : 'Crops photos to fill the space inside the border.'}
        </p>
        <label className="check">
          <input type="checkbox" checked={options.autoRotate} onChange={(e) => setOptions({ autoRotate: e.target.checked })} />
          <span>
            <b>Auto-rotate</b>
            <small>Turns photos sideways when that prints them bigger. Doesn’t matter once they’re cut out.</small>
          </span>
        </label>
      </Section>

      <Section title="Border around each photo">
        <div className="sb-border">
          <input
            type="range"
            min={0}
            max={maxB}
            step={0.5}
            value={border}
            onChange={(e) => setOptions({ border: +e.target.value })}
            aria-label="Border around each photo"
          />
          <NumField label="" value={border} min={0} max={maxB} step={0.5} suffix="mm" onChange={(v) => setOptions({ border: v })} />
        </div>
        <p className="hint">
          {border === 0
            ? 'No border: photos go right up to the cut lines (except at the sheet edge, which the printer can’t reach).'
            : 'White space between each photo and the edge of its card.'}{' '}
          Photos print up to {fmt(space.w)} × {fmt(space.h)} mm.
        </p>
      </Section>

      <Section title="Cards">
        <label className="check">
          <input type="checkbox" checked={options.captions} onChange={(e) => setOptions({ captions: e.target.checked })} />
          <span>
            <b>Captions</b>
            <small>Number and filename under each photo, so you can find it again later.</small>
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={options.cutLines} onChange={(e) => setOptions({ cutLines: e.target.checked })} />
          <span>
            <b>Cut lines</b>
            <small>Thin grey lines between cards to cut along.</small>
          </span>
        </label>
      </Section>

      <Section title="Printing">
        <NumField
          label="Printer margin"
          suffix="mm"
          min={0}
          max={MAX_PRINTER_MARGIN}
          step={0.5}
          value={options.printerMargin}
          onChange={(printerMargin) => setOptions({ printerMargin })}
        />
        <p className="hint">
          <span className="key red" />
          The edge your printer can’t reach. Photos stay clear of it. Set to 0 if it prints borderless. Separate from the
          zine’s setting, so you can use a different printer or paper.
        </p>
        <p className="hint">
          Print the PDF single-sided on A4 at <b>100% / Actual size</b>, then cut along the lines.
        </p>
      </Section>

      <Section title="Photo colour">
        <PhotoAdjustControls testPhoto={testPhoto} note="Shared with the zine." testChoices={testChoices} onPickTest={setTestPhoto} />
      </Section>

      <div className="panel-foot sb-foot">
        <button className="btn wide" onClick={sendToZine} disabled={!count}>
          <Icon name="right" size={14} /> Add to zine library
        </button>
        <p className="hint">Puts these photos in your zine’s photo library in this order, ready to place on pages.</p>
      </div>
    </aside>
  );
}

export function StoryboardView() {
  return (
    <div className="main storyboard">
      <PhotoList />
      <Sheets />
      <OptionsPanel />
    </div>
  );
}
