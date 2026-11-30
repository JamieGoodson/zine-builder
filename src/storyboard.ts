// State for the storyboard: a list of photos (in print order) plus layout options. It has
// its own undo and its own autosave slot in the browser, but goes into the same .zine
// project file as the zine (see store.ts). Photo blobs live in the same IndexedDB store as
// the zine's, so sending them to the zine doesn't copy anything.
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { create } from 'zustand';
import { downloadFile, exportStoryboard } from './export';
import { hydratePhotos, importFiles, isImageFile, keepPhotos } from './images';
import type { PhotoMeta } from './model';
import { adjustOf } from './photoAdjust';
import * as project from './project';
import { addToLibrary, openProjectFile, setBusy, setMode, toast, useStore } from './store';
import { compareNames, DEFAULT_STORYBOARD_OPTIONS, snapPerSheet, type StoryboardOptions } from './storyboardLayout';

interface StoryboardState {
  photos: PhotoMeta[];
  options: StoryboardOptions;
  past: PhotoMeta[][];
  future: PhotoMeta[][];
  importing: { done: number; total: number } | null;
  testPhotoId: string | null; // the colour test's photo (not saved; falls back to the first photo)
}

export const useStoryboard = create<StoryboardState>(() => ({
  photos: [],
  options: DEFAULT_STORYBOARD_OPTIONS,
  past: [],
  future: [],
  importing: null,
  testPhotoId: null,
}));

const get = useStoryboard.getState;
const setS = useStoryboard.setState;

// photos that are (or could be, via undo) on the storyboard must survive the zine's cleanup
keepPhotos(() => {
  const { photos, past, future } = get();
  return [photos, ...past, ...future].flat().map((p) => p.id);
});

// --- photo list, with undo ------------------------------------------------------------

function changePhotos(next: PhotoMeta[]) {
  const { photos, past } = get();
  setS({ photos: next, past: [...past.slice(-99), photos], future: [] });
}

export function undo() {
  const { past, future, photos } = get();
  if (!past.length) return;
  setS({ photos: past[past.length - 1], past: past.slice(0, -1), future: [photos, ...future] });
}

export function redo() {
  const { past, future, photos } = get();
  if (!future.length) return;
  setS({ photos: future[0], future: future.slice(1), past: [...past, photos] });
}

export function removePhoto(id: string) {
  changePhotos(get().photos.filter((p) => p.id !== id));
}

/** Move a photo so it ends up just before what's currently at `to` (`to` = length puts it last). */
export function movePhoto(id: string, to: number) {
  const list = [...get().photos];
  const from = list.findIndex((p) => p.id === id);
  if (from < 0) return;
  const [p] = list.splice(from, 1);
  const at = to > from ? to - 1 : to;
  if (at === from) return;
  list.splice(at, 0, p);
  changePhotos(list);
}

export function sortByName() {
  const sorted = [...get().photos].sort((a, b) => compareNames(a.name, b.name));
  if (sorted.every((p, i) => p === get().photos[i])) return toast('Already sorted by name.');
  changePhotos(sorted);
}

export function clearPhotos() {
  if (!get().photos.length) return;
  changePhotos([]);
}

export function setOptions(patch: Partial<StoryboardOptions>) {
  setS({ options: { ...get().options, ...patch } });
}

/** Swap in a whole storyboard (opening a project, starting a new one). Clears its undo. */
export function replaceStoryboard(photos: PhotoMeta[], options: StoryboardOptions) {
  setS({ photos, options: { ...options, perSheet: snapPerSheet(options.perSheet) }, past: [], future: [] });
}

// --- importing ------------------------------------------------------------------------

export async function importToStoryboard(files: File[]) {
  const proj = files.find(project.isProjectFile);
  if (proj) {
    // a .zine file is a whole project, not photos
    openProjectFile(proj);
    return;
  }
  const images = files.filter(isImageFile);
  if (!images.length) {
    if (files.length) toast('Those files don’t look like photos.');
    return;
  }
  setS({ importing: { done: 0, total: images.length } });
  try {
    const res = await importFiles(images, (done, total) => setS({ importing: { done, total } }));
    if (res.photos.length) changePhotos([...get().photos, ...res.photos]);
    if (res.failed.length) {
      const heic = res.failed.some((n) => /\.hei[cf]$/i.test(n));
      toast(`Couldn’t read ${res.failed.join(', ')}.${heic ? ' HEIC only works in Safari — export as JPEG instead.' : ''}`);
    }
  } finally {
    setS({ importing: null });
  }
}

// --- output ---------------------------------------------------------------------------

export function setTestPhoto(id: string) {
  setS({ testPhotoId: id });
}

export async function downloadStoryboard() {
  const { photos, options } = get();
  if (!photos.length || useStore.getState().busy) return;
  const label = 'Rendering storyboard…';
  setBusy({ label, done: 0, total: 1 });
  try {
    const adjust = adjustOf(useStore.getState().settings);
    const file = await exportStoryboard(photos, options, adjust, (done, total) => setBusy({ label, done, total }));
    downloadFile(file);
    toast(`Saved ${file.name}. Print it at 100% / Actual size.`);
  } catch (e) {
    console.error(e);
    toast('Export failed: ' + (e as Error).message);
  } finally {
    setBusy(null);
  }
}

/** Put the storyboard photos into the zine's library, in storyboard order, and go there. */
export function sendToZine() {
  const { photos } = get();
  if (!photos.length) return;
  const added = addToLibrary(photos);
  setMode('zine');
  if (!added) return toast('Those photos are already in your zine’s library.');
  toast(
    `Added ${added} photo${added === 1 ? '' : 's'} to your zine’s library in storyboard order. ` +
      '“Place unused photos” puts them on pages in that order.',
  );
}

// --- persistence ----------------------------------------------------------------------

const SAVE_KEY = 'storyboard';
let saveTimer: number | undefined;

/** Load the saved storyboard. Must finish before the zine cleans up unused photos. */
export async function loadStoryboard() {
  try {
    const saved = (await idbGet(SAVE_KEY)) as { photos?: PhotoMeta[]; options?: Partial<StoryboardOptions> } | undefined;
    if (saved) {
      const options = { ...DEFAULT_STORYBOARD_OPTIONS, ...saved.options };
      setS({ photos: saved.photos ?? [], options: { ...options, perSheet: snapPerSheet(options.perSheet) } });
    }
  } catch (e) {
    console.error('could not load the storyboard', e);
  }
  useStoryboard.subscribe((s, prev) => {
    if (s.photos === prev.photos && s.options === prev.options) return;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      const { photos, options } = get();
      idbSet(SAVE_KEY, { version: 1, photos, options }).catch((e) => console.error('storyboard save failed', e));
    }, 400);
  });
}

export function loadStoryboardPreviews() {
  return hydratePhotos(get().photos);
}
