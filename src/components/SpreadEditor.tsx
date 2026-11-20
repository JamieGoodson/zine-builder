import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { HANDLE_ANGLE, resizeCursor, rotateCursor, type Corner, type Handle } from '../cursors';
import { normAngle, resizeFromCorner, rotatedBounds } from '../geometry';
import { previewImg, previewUrl } from '../images';
import type { El, Slot, TextEl } from '../model';
import { PAGE_H, PAGE_W, pageLabel, spreadIndexOfSlot, spreadsFor } from '../model';
import { drawSpread, elBox, rotOf, type Box } from '../render';
import {
  checkpoint,
  findPage,
  importPhotos,
  live,
  placePhoto,
  select,
  setActiveSlot,
  transferEl,
  usePhotoLookup,
  useSlots,
  useStore,
} from '../store';
import { PHOTO_MIME } from './Library';
import { Icon } from './ui';

const PAD = 56;
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];

interface Item {
  el: El;
  pageId: string;
  ox: number; // page offset within the spread, mm
  box: Box;
  rot: number;
}

interface SnapLines {
  x: number[];
  y: number[];
}

export function goSpread(delta: number) {
  const st = useStore.getState();
  const total = Math.max(4, Math.ceil(st.doc.pages.length / 4) * 4);
  const list = spreadsFor(total);
  const i = Math.max(0, Math.min(list.length - 1, spreadIndexOfSlot(st.activeSlot) + delta));
  setActiveSlot(list[i].left ?? list[i].right!);
  select(null);
}

export function SpreadEditor() {
  const slots = useSlots();
  const total = slots.length;
  const activeSlot = useStore((s) => Math.min(s.activeSlot, total - 1));
  const settings = useStore((s) => s.settings);
  const sel = useStore((s) => s.sel);
  const imgEpoch = useStore((s) => s.imgEpoch);
  const fontEpoch = useStore((s) => s.fontEpoch);
  const photo = usePhotoLookup();

  const list = spreadsFor(total);
  const spreadIdx = spreadIndexOfSlot(activeSlot);
  const sp = list[spreadIdx];
  const left: Slot | undefined = sp.left !== undefined ? slots[sp.left] : undefined;
  const right: Slot | undefined = sp.right !== undefined ? slots[sp.right] : undefined;

  const stageRef = useRef<HTMLDivElement>(null);
  const spreadRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [snap, setSnap] = useState<SnapLines>({ x: [], y: [] });
  const [dropSide, setDropSide] = useState<'left' | 'right' | null>(null);
  const [gestureCursor, setGestureCursor] = useState<string | null>(null);
  const [rotTip, setRotTip] = useState<{ x: number; y: number; deg: number } | null>(null);

  useLayoutEffect(() => {
    const el = stageRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const s = Math.max(0.5, Math.min((size.w - PAD * 2) / (2 * PAGE_W), (size.h - PAD * 2 - 24) / PAGE_H));
  const spreadW = 2 * PAGE_W * s;
  const spreadH = PAGE_H * s;

  useLayoutEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(spreadW * dpr);
    c.height = Math.round(spreadH * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, spreadW, spreadH);
    drawSpread(ctx, left, right, {
      s,
      img: previewImg,
      photo,
      mode: 'editor',
      guides: settings.showGuides ? { printerMargin: settings.printerMargin, border: settings.border } : null,
    });
  }, [left, right, s, spreadW, spreadH, settings.showGuides, settings.printerMargin, settings.border, imgEpoch, fontEpoch, photo]);

  const items: Item[] = [];
  for (const [slot, ox] of [
    [left, 0],
    [right, PAGE_W],
  ] as [Slot | undefined, number][]) {
    if (!slot) continue;
    for (const el of slot.els) items.push({ el, pageId: slot.id, ox, box: elBox(el, photo), rot: rotOf(el) });
  }
  const selItem = sel ? items.find((it) => it.el.id === sel.elId && it.pageId === sel.pageId) : undefined;

  /** Absolutely positions a DOM overlay over an element, rotated to match. */
  const boxStyle = (it: Item): CSSProperties => ({
    left: (it.ox + it.box.x) * s,
    top: it.box.y * s,
    width: it.box.w * s,
    height: it.box.h * s,
    transform: it.rot ? `rotate(${it.rot}deg)` : undefined,
  });

  // --- gestures -----------------------------------------------------------------------

  function snapTargets() {
    const xs: number[] = [];
    const b = settings.border;
    for (const [slot, ox] of [
      [left, 0],
      [right, PAGE_W],
    ] as [Slot | undefined, number][]) {
      if (slot === undefined) continue;
      xs.push(ox, ox + PAGE_W / 2, ox + PAGE_W);
      if (b > 0) xs.push(ox + b, ox + PAGE_W - b);
    }
    const ys = [0, PAGE_H / 2, PAGE_H, ...(b > 0 ? [b, PAGE_H - b] : [])];
    return { xs, ys };
  }

  function snap1(pos: number, size: number, targets: number[], thr: number) {
    let best: { d: number; line: number } | null = null;
    for (const t of targets) {
      for (const off of [0, size / 2, size]) {
        const d = t - (pos + off);
        if (Math.abs(d) < thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, line: t };
      }
    }
    return best ? { pos: pos + best.d, lines: [best.line] } : { pos, lines: [] as number[] };
  }

  function sideOfX(xmm: number) {
    return xmm < PAGE_W ? 'left' : 'right';
  }

  /** Shared pointer plumbing: waits for a few px of movement before starting, then tracks until release. */
  function track(e: React.PointerEvent, cursor: string, onDrag: (ev: PointerEvent) => void, onEnd: (moved: boolean) => void) {
    const sx = e.clientX;
    const sy = e.clientY;
    let started = false;
    const onMove = (ev: PointerEvent) => {
      if (!started) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        checkpoint();
        started = true;
        setGestureCursor(cursor);
      }
      onDrag(ev);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setGestureCursor(null);
      setSnap({ x: [], y: [] });
      onEnd(started);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  const editEl = (pageId: string, elId: string, fn: (el: El) => void) =>
    live((d) => {
      const el = findPage(d, pageId)?.els.find((x) => x.id === elId);
      if (el) fn(el as El);
    });

  function startMove(e: React.PointerEvent, it: Item) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    select({ pageId: it.pageId, elId: it.el.id });
    const o = it.box;
    // snap using the box you actually see, which is bigger when rotated
    const b = rotatedBounds(o, it.rot);
    const offX = b.x - o.x;
    const offY = b.y - o.y;
    const targets = snapTargets();
    const thr = 6 / s;
    track(
      e,
      'move',
      (ev) => {
        let nx = o.x + (ev.clientX - e.clientX) / s;
        let ny = o.y + (ev.clientY - e.clientY) / s;
        if (!ev.altKey) {
          const rx = snap1(nx + offX + it.ox, b.w, targets.xs, thr);
          const ry = snap1(ny + offY, b.h, targets.ys, thr);
          nx = rx.pos - offX - it.ox;
          ny = ry.pos - offY;
          setSnap({ x: rx.lines, y: ry.lines });
        } else setSnap({ x: [], y: [] });
        editEl(it.pageId, it.el.id, (el) => Object.assign(el, { x: nx, y: ny }));
      },
      (moved) => {
        if (!moved) return;
        // dragged across the fold? hand the element over to the facing page
        const el = useStore.getState().doc.pages.find((p) => p.id === it.pageId)?.els.find((x) => x.id === it.el.id);
        if (!el) return;
        const box = elBox(el, photo);
        const centre = it.ox + box.x + box.w / 2;
        const other = it.ox === 0 ? right : left;
        if (other && sideOfX(centre) !== (it.ox === 0 ? 'left' : 'right')) {
          transferEl(it.pageId, other.id, it.el.id, it.ox === 0 ? -PAGE_W : PAGE_W);
        }
      },
    );
  }

  function startResize(e: React.PointerEvent, it: Item, handle: Handle) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const o = it.box;
    const size0 = it.el.type === 'text' ? it.el.size : 0;
    const hx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
    const hy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
    track(
      e,
      resizeCursor(HANDLE_ANGLE[handle] + it.rot),
      (ev) => {
        const dx = (ev.clientX - e.clientX) / s;
        const dy = (ev.clientY - e.clientY) / s;
        editEl(it.pageId, it.el.id, (el) => {
          if (hy === 0) {
            // text side handle: change the wrap width only
            const w = Math.max(5, o.w + hx * dx);
            el.w = w;
            if (hx < 0) el.x = o.x + o.w - w;
            return;
          }
          const r = resizeFromCorner(o, it.rot, hx, hy, dx, dy);
          Object.assign(el, { x: r.x, y: r.y, w: r.w });
          if (el.type === 'text') (el as TextEl).size = Math.max(2, Math.round(((size0 * r.w) / o.w) * 10) / 10);
        });
      },
      () => undefined,
    );
  }

  function startRotate(e: React.PointerEvent, it: Item, corner: Corner) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = spreadRef.current!.getBoundingClientRect();
    const stageRect = stageRef.current!.getBoundingClientRect();
    const cx = rect.left + (it.ox + it.box.x + it.box.w / 2) * s;
    const cy = rect.top + (it.box.y + it.box.h / 2) * s;
    const a0 = Math.atan2(e.clientY - cy, e.clientX - cx);
    const last = { x: e.clientX, y: e.clientY, shift: e.shiftKey, active: false };

    const apply = () => {
      const a = Math.atan2(last.y - cy, last.x - cx);
      let deg = it.rot + ((a - a0) * 180) / Math.PI;
      if (last.shift) deg = Math.round(deg / 15) * 15;
      deg = Math.round(normAngle(deg) * 10) / 10 || 0;
      editEl(it.pageId, it.el.id, (el) => {
        if (el.type === 'image') el.rot = deg;
      });
      setGestureCursor(rotateCursor(HANDLE_ANGLE[corner] + deg));
      setRotTip({ x: last.x - stageRect.left, y: last.y - stageRect.top, deg });
    };
    // pressing or letting go of Shift mid-drag snaps straight away
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Shift' || !last.active) return;
      last.shift = ev.type === 'keydown';
      apply();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    track(
      e,
      rotateCursor(HANDLE_ANGLE[corner] + it.rot),
      (ev) => {
        Object.assign(last, { x: ev.clientX, y: ev.clientY, shift: ev.shiftKey, active: true });
        apply();
      },
      () => {
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('keyup', onKey);
        setRotTip(null);
      },
    );
  }

  function onBackgroundDown(e: React.PointerEvent) {
    const rect = spreadRef.current!.getBoundingClientRect();
    const xmm = (e.clientX - rect.left) / s;
    const idx = sideOfX(xmm) === 'left' ? sp.left : sp.right;
    if (idx !== undefined) setActiveSlot(idx);
    select(null);
  }

  // --- drag & drop --------------------------------------------------------------------

  function dropTarget(e: React.DragEvent) {
    const rect = spreadRef.current!.getBoundingClientRect();
    const xmm = (e.clientX - rect.left) / s;
    const ymm = (e.clientY - rect.top) / s;
    let side = sideOfX(xmm) as 'left' | 'right';
    if (side === 'left' && sp.left === undefined) side = 'right';
    if (side === 'right' && sp.right === undefined) side = 'left';
    const slot = side === 'left' ? sp.left! : sp.right!;
    return { side, slot, at: { x: xmm - (side === 'left' ? 0 : PAGE_W), y: ymm } };
  }

  const accepts = (e: React.DragEvent) => e.dataTransfer.types.includes(PHOTO_MIME) || e.dataTransfer.types.includes('Files');

  const selHandles: Handle[] = selItem?.el.type === 'text' ? ['nw', 'ne', 'sw', 'se', 'e', 'w'] : CORNERS;

  return (
    <div
      className="stage"
      ref={stageRef}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) select(null);
      }}
    >
      <button className="nav prev" onClick={() => goSpread(-1)} disabled={spreadIdx === 0} title="Previous spread (←)">
        <Icon name="left" size={22} />
      </button>
      <button className="nav next" onClick={() => goSpread(1)} disabled={spreadIdx === list.length - 1} title="Next spread (→)">
        <Icon name="right" size={22} />
      </button>

      <div
        className="spread"
        ref={spreadRef}
        style={{ left: (size.w - spreadW) / 2, top: (size.h - spreadH) / 2 - 10, width: spreadW, height: spreadH }}
        onDragOver={(e) => {
          if (!accepts(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDropSide(dropTarget(e).side);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropSide(null);
        }}
        onDrop={async (e) => {
          setDropSide(null);
          if (!accepts(e)) return;
          e.preventDefault();
          e.stopPropagation();
          const t = dropTarget(e);
          const id = e.dataTransfer.getData(PHOTO_MIME);
          if (id) return placePhoto(t.slot, id, t.at);
          const added = await importPhotos([...e.dataTransfer.files]);
          if (added[0]) placePhoto(t.slot, added[0].id, t.at);
        }}
      >
        {([['left', left], ['right', right]] as const).map(([side, slot]) =>
          slot === undefined ? null : (
            <div key={side} className={'page-shadow' + (dropSide === side ? ' drop' : '')} style={{ left: side === 'left' ? 0 : PAGE_W * s, width: PAGE_W * s, height: spreadH }} />
          ),
        )}
        {selItem && selItem.el.type === 'image' && previewUrl(selItem.el.photoId) && (
          <img className="img-ghost" src={previewUrl(selItem.el.photoId)} alt="" style={boxStyle(selItem)} />
        )}
        <canvas ref={canvasRef} style={{ width: spreadW, height: spreadH }} onPointerDown={onBackgroundDown} />
        <div className="hits">
          {items.map((it) => (
            <div
              key={it.el.id}
              className={'hit' + (it.el.type === 'text' ? ' text' : '')}
              style={boxStyle(it)}
              onPointerDown={(e) => startMove(e, it)}
              onDoubleClick={() => {
                if (it.el.type === 'text') window.dispatchEvent(new Event('zine:edit-text'));
              }}
            />
          ))}
        </div>
        {selItem && (
          <div className="selection" style={boxStyle(selItem)}>
            {selItem.el.type === 'image' &&
              CORNERS.map((c) => (
                <div
                  key={'r' + c}
                  className={'rotate-zone ' + c}
                  style={{ cursor: rotateCursor(HANDLE_ANGLE[c] + selItem.rot) }}
                  onPointerDown={(e) => startRotate(e, selItem, c)}
                />
              ))}
            {selHandles.map((h) => (
              <div
                key={h}
                className={'handle ' + h}
                style={{ cursor: resizeCursor(HANDLE_ANGLE[h] + selItem.rot) }}
                onPointerDown={(e) => startResize(e, selItem, h)}
              />
            ))}
          </div>
        )}
        {snap.x.map((x) => (
          <div key={'x' + x} className="snap-line v" style={{ left: x * s }} />
        ))}
        {snap.y.map((y) => (
          <div key={'y' + y} className="snap-line h" style={{ top: y * s }} />
        ))}
        <div className="page-labels">
          {([['left', sp.left], ['right', sp.right]] as const).map(([side, idx]) => (
            <span key={side} className={idx === activeSlot ? 'active' : ''} onClick={() => idx !== undefined && setActiveSlot(idx)}>
              {idx === undefined ? '' : slots[idx] === null ? 'Blank (auto)' : idx === 0 ? 'Front cover' : idx === total - 1 ? 'Back cover' : `Page ${pageLabel(idx, total)}`}
            </span>
          ))}
        </div>
      </div>

      {rotTip && (
        <div className="rot-tip" style={{ left: rotTip.x + 18, top: rotTip.y + 18 }}>
          {rotTip.deg}°
        </div>
      )}
      {gestureCursor && <div className="gesture-overlay" style={{ cursor: gestureCursor }} />}
    </div>
  );
}
