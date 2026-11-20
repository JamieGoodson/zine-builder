import { memo, useLayoutEffect, useRef } from 'react';
import { previewImg } from '../images';
import type { PhotoMeta, Slot } from '../model';
import { PAGE_H, PAGE_W, pageLabel, spreadIndexOfSlot, spreadsFor } from '../model';
import { drawSpread } from '../render';
import { addSheet, select, setActiveSlot, usePhotoLookup, useSlots, useStore } from '../store';
import { Icon } from './ui';

const THUMB_H = 78;

interface ThumbProps {
  left: Slot | undefined;
  right: Slot | undefined;
  photo: (id: string) => PhotoMeta | undefined;
  epoch: number;
}

const SpreadCanvas = memo(function SpreadCanvas({ left, right, photo, epoch }: ThumbProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const s = THUMB_H / PAGE_H;
  const w = 2 * PAGE_W * s;
  useLayoutEffect(() => {
    const c = ref.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(THUMB_H * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, THUMB_H);
    drawSpread(ctx, left, right, { s, img: previewImg, photo, mode: 'editor' });
  }, [left, right, photo, epoch, s, w]);
  return <canvas ref={ref} style={{ width: w, height: THUMB_H }} />;
});

export function PageStrip() {
  const slots = useSlots();
  const total = slots.length;
  const activeSlot = useStore((s) => Math.min(s.activeSlot, total - 1));
  const epoch = useStore((s) => s.imgEpoch + s.fontEpoch * 1000);
  const photo = usePhotoLookup();
  const list = spreadsFor(total);
  const current = spreadIndexOfSlot(activeSlot);
  const activeRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  return (
    <footer className="strip">
      {list.map((sp, i) => {
        const left = sp.left !== undefined ? slots[sp.left] : undefined;
        const right = sp.right !== undefined ? slots[sp.right] : undefined;
        return (
          <div key={i} ref={i === current ? activeRef : undefined} className={'strip-item' + (i === current ? ' active' : '')}>
            <div className="strip-spread">
              <SpreadCanvas left={left} right={right} photo={photo} epoch={epoch} />
              <div className="strip-hit">
                {[sp.left, sp.right].map((slot, k) => (
                  <button
                    key={k}
                    className={slot === activeSlot ? 'on' : ''}
                    disabled={slot === undefined}
                    onClick={() => {
                      if (slot === undefined) return;
                      setActiveSlot(slot);
                      select(null);
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="strip-label">
              {i === 0 ? 'Cover' : i === list.length - 1 ? 'Back' : `${pageLabel(sp.left!, total)} · ${pageLabel(sp.right!, total)}`}
            </div>
          </div>
        );
      })}
      <button className="add-sheet" onClick={addSheet} title="Adds one more A4 sheet (4 pages) before the back cover">
        <Icon name="plus" size={18} />
        <span>4 pages</span>
      </button>
    </footer>
  );
}
