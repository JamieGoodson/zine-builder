// Photo storage: originals live in IndexedDB (used for print), and a ~2000px preview is
// kept in memory for the editor so dragging stays snappy.
import { del, get, keys, set } from 'idb-keyval';
import type { PhotoMeta } from './model';
import { uid } from './model';

const PREVIEW_MAX = 2048;
const previews = new Map<string, HTMLImageElement>();
const previewUrls = new Map<string, string>();
export const imageEvents = new EventTarget();

// Other parts of the app (the storyboard) can hold on to photos the zine doesn't use, so
// cleaning up after the zine never deletes them.
const keepers: (() => Iterable<string>)[] = [];

export function keepPhotos(ids: () => Iterable<string>) {
  keepers.push(ids);
}

function keptIds(): Set<string> {
  const out = new Set<string>();
  for (const k of keepers) for (const id of k()) out.add(id);
  return out;
}

function dropPreviews(except: Set<string>) {
  for (const [id, url] of previewUrls) {
    if (except.has(id)) continue;
    URL.revokeObjectURL(url);
    previewUrls.delete(id);
    previews.delete(id);
  }
}

export function previewImg(id: string): HTMLImageElement | null {
  return previews.get(id) ?? null;
}

export function previewUrl(id: string): string | undefined {
  return previewUrls.get(id);
}

async function decode(blob: Blob): Promise<{ img: HTMLImageElement; url: string }> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  try {
    // wait for "load" rather than img.decode(): decode() can stall while the page isn't
    // being painted (e.g. a background tab), and drawImage decodes on demand anyway
    await new Promise<void>((resolve, reject) => {
      img.onload = () => (img.naturalWidth ? resolve() : reject(new Error('empty image')));
      img.onerror = () => reject(new Error('Could not read image'));
      img.src = url;
    });
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('Could not read image');
  }
  return { img, url };
}

function canvasToBlob(c: HTMLCanvasElement, type: string, q?: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), type, q));
}

async function makePreviewBlob(img: HTMLImageElement, keepAlpha: boolean): Promise<Blob> {
  const scale = Math.min(1, PREVIEW_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return keepAlpha ? canvasToBlob(c, 'image/png') : canvasToBlob(c, 'image/jpeg', 0.88);
}

async function installPreview(id: string, blob: Blob) {
  const { img, url } = await decode(blob);
  const old = previewUrls.get(id);
  if (old) URL.revokeObjectURL(old);
  previews.set(id, img);
  previewUrls.set(id, url);
  imageEvents.dispatchEvent(new Event('change'));
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp|tiff?)$/i;

export function isImageFile(f: File) {
  return f.type.startsWith('image/') || IMAGE_EXT.test(f.name);
}

export interface ImportResult {
  photos: PhotoMeta[];
  failed: string[];
}

export async function importFiles(files: File[], onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const list = files.filter(isImageFile);
  const photos: PhotoMeta[] = [];
  const failed: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    onProgress?.(i, list.length);
    try {
      const { img, url } = await decode(file);
      const id = uid('ph');
      const keepAlpha = /png|gif|webp/.test(file.type);
      const preview = await makePreviewBlob(img, keepAlpha);
      const meta: PhotoMeta = { id, name: file.name, w: img.naturalWidth, h: img.naturalHeight };
      URL.revokeObjectURL(url);
      await set('photo:' + id, file);
      await set('preview:' + id, preview);
      await installPreview(id, preview);
      photos.push(meta);
    } catch {
      failed.push(file.name);
    }
  }
  onProgress?.(list.length, list.length);
  return { photos, failed };
}

/** Load previews for saved photos (on startup / when opening a project). */
export async function hydratePhotos(metas: PhotoMeta[], onProgress?: (done: number, total: number) => void): Promise<void> {
  const queue = [...metas];
  let done = 0;
  onProgress?.(0, metas.length);
  const worker = async () => {
    for (let m = queue.shift(); m; m = queue.shift(), onProgress?.(++done, metas.length)) {
      if (previews.has(m.id)) continue; // already loaded (e.g. shared with the storyboard)
      try {
        let preview = (await get('preview:' + m.id)) as Blob | undefined;
        if (!preview) {
          const orig = (await get('photo:' + m.id)) as Blob | undefined;
          if (!orig) continue;
          const { img, url } = await decode(orig);
          preview = await makePreviewBlob(img, /png|gif|webp/.test(orig.type));
          URL.revokeObjectURL(url);
          await set('preview:' + m.id, preview);
        }
        await installPreview(m.id, preview);
      } catch (e) {
        console.warn('could not load photo', m.name, e);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

/** Full-resolution original for printing. Call release() when done with it. */
export async function loadFull(id: string): Promise<{ img: HTMLImageElement; release: () => void } | null> {
  const blob = (await get('photo:' + id)) as Blob | undefined;
  if (!blob) return null;
  const { img, url } = await decode(blob);
  return {
    img,
    release: () => {
      URL.revokeObjectURL(url);
      img.src = '';
    },
  };
}

/** Remove stored blobs that no photo refers to any more (photos held by keepPhotos() stay). */
export async function cleanupOrphans(keep: Set<string>): Promise<void> {
  const kept = keptIds();
  for (const k of await keys()) {
    const key = String(k);
    const m = /^(photo|preview):(.+)$/.exec(key);
    if (m && !keep.has(m[2]) && !kept.has(m[2])) await del(key);
  }
}

/** Forget in-memory previews (e.g. before switching to another project). */
export function resetPreviews() {
  dropPreviews(keptIds());
  imageEvents.dispatchEvent(new Event('change'));
}

export async function clearAllPhotos(): Promise<void> {
  await cleanupOrphans(new Set());
  dropPreviews(keptIds());
}
