import { useMemo, useRef, useState } from 'react';
import { previewUrl } from '../images';
import { autoPlace, importPhotos, placePhoto, removePhoto, usageCounts, useStore } from '../store';
import { Icon } from './ui';

export const PHOTO_MIME = 'application/x-zine-photo';

export function Library() {
  const photos = useStore((s) => s.photos);
  const pages = useStore((s) => s.doc.pages);
  const importing = useStore((s) => s.importing);
  useStore((s) => s.imgEpoch);
  const used = useMemo(() => usageCounts(pages), [pages]);
  const visible = photos.filter((p) => !p.hidden || used.has(p.id));
  const unused = visible.filter((p) => !used.has(p.id)).length;
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const isFileDrag = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

  return (
    <aside
      className={'panel library' + (over ? ' drop-over' : '')}
      onDragOver={(e) => {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
      }}
      onDrop={(e) => {
        setOver(false);
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        importPhotos([...e.dataTransfer.files]);
      }}
    >
      <div className="panel-head">
        <h2>
          Photos <span className="count">{visible.length}</span>
        </h2>
        <button className="btn small" onClick={() => input.current?.click()}>
          <Icon name="plus" size={14} /> Add
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          hidden
          onChange={(e) => {
            importPhotos([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>

      <div className="library-body">
        {visible.length === 0 ? (
          <button className="dropzone" onClick={() => input.current?.click()}>
            <Icon name="image" size={28} />
            <strong>Drop your photos here</strong>
            <span>or click to browse</span>
          </button>
        ) : (
          <div className="thumbs">
            {visible.map((p) => {
              const n = used.get(p.id) ?? 0;
              return (
                <div
                  key={p.id}
                  className={'thumb' + (n ? ' used' : '')}
                  draggable
                  title={`${p.name}\n${p.w} × ${p.h}px\nDrag onto a page, or double-click to add to the current page`}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(PHOTO_MIME, p.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onDoubleClick={() => placePhoto(useStore.getState().activeSlot, p.id)}
                >
                  {previewUrl(p.id) ? <img src={previewUrl(p.id)} alt={p.name} draggable={false} /> : <div className="thumb-loading" />}
                  {n > 0 && <span className="badge">{n > 1 ? `×${n}` : '✓'}</span>}
                  <button
                    className="thumb-x"
                    title="Remove from library"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (n && !confirm(`This photo is on ${n} page${n > 1 ? 's' : ''}. Remove it from those too?`)) return;
                      removePhoto(p.id);
                    }}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </div>
              );
            })}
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
        <button className="btn wide" onClick={autoPlace} disabled={!unused}>
          <Icon name="sparkle" size={14} /> Place {unused || ''} unused photo{unused === 1 ? '' : 's'}
        </button>
        <p className="hint">Puts each unplaced photo on the next empty page, adding pages if needed.</p>
      </div>
    </aside>
  );
}
