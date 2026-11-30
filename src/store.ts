import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import { produce, type Draft } from 'immer';
import { useMemo } from 'react';
import { create } from 'zustand';
import { customFonts, fontEvents, googleFontFaces, googleFonts, installFont, installGoogleFontFaces, loadCustomFonts, loadGoogleFonts } from './fonts';
import { cleanupOrphans, clearAllPhotos, hydratePhotos, imageEvents, importFiles, isImageFile, resetPreviews } from './images';
import * as project from './project';
import type { El, ImageEl, Page, PhotoMeta, Settings, Slot, TextEl } from './model';
import { replaceStoryboard, useStoryboard } from './storyboard';
import { fitBox } from './geometry';
import { DEFAULT_SETTINGS, newPage, PAGE_H, PAGE_W, paddedSlots, uid, usageCounts } from './model';

export interface Doc {
  pages: Page[];
}

/** Which tool is on screen. The storyboard lives at #storyboard so refresh / back work. */
export type Mode = 'zine' | 'storyboard';

export interface Selection {
  pageId: string;
  elId: string;
}

interface State {
  doc: Doc;
  photos: PhotoMeta[];
  settings: Settings;
  past: Doc[];
  future: Doc[];
  activeSlot: number;
  sel: Selection | null;
  imgEpoch: number;
  fontEpoch: number;
  loaded: boolean;
  importing: { done: number; total: number } | null;
  toast: string | null;
  exportOpen: boolean;
  projectName: string;
  dirty: boolean; // changed since the last save to / open from a file
  busy: { label: string; done?: number; total?: number } | null;
  mode: Mode;
}

const UNTITLED = 'Untitled zine';

function modeFromUrl(): Mode {
  return location.hash === '#storyboard' ? 'storyboard' : 'zine';
}

function freshDoc(): Doc {
  return { pages: Array.from({ length: 8 }, newPage) };
}

export const useStore = create<State>(() => ({
  doc: freshDoc(),
  photos: [],
  settings: DEFAULT_SETTINGS,
  past: [],
  future: [],
  activeSlot: 0,
  sel: null,
  imgEpoch: 0,
  fontEpoch: 0,
  loaded: false,
  importing: null,
  toast: null,
  exportOpen: false,
  projectName: UNTITLED,
  dirty: false,
  busy: null,
  mode: modeFromUrl(),
}));

const get = useStore.getState;
const setS = useStore.setState;

// --- history --------------------------------------------------------------------------

let lastKey: string | null = null;
let lastTime = 0;

/** Apply a change as one undo step. Changes with the same `coalesce` key in quick succession merge. */
export function commit(recipe: (d: Draft<Doc>) => void, coalesce?: string) {
  const st = get();
  const next = produce(st.doc, recipe);
  if (next === st.doc) return;
  const now = Date.now();
  const merge = !!coalesce && coalesce === lastKey && now - lastTime < 1200;
  lastKey = coalesce ?? null;
  lastTime = now;
  setS({ doc: next, past: merge ? st.past : [...st.past.slice(-99), st.doc], future: [] });
}

/** Save an undo point before a live gesture (drag / resize). */
export function checkpoint() {
  const st = get();
  lastKey = null;
  setS({ past: [...st.past.slice(-99), st.doc], future: [] });
}

/** Apply a change without creating an undo step (used while dragging). */
export function live(recipe: (d: Draft<Doc>) => void) {
  setS({ doc: produce(get().doc, recipe) });
}

function fixSelection() {
  const { sel, doc, activeSlot } = get();
  const slots = paddedSlots(doc.pages);
  const patch: Partial<State> = {};
  if (sel) {
    const pg = doc.pages.find((p) => p.id === sel.pageId);
    if (!pg || !pg.els.some((e) => e.id === sel.elId)) patch.sel = null;
  }
  if (activeSlot >= slots.length) patch.activeSlot = slots.length - 1;
  setS(patch);
}

export function undo() {
  const { past, future, doc } = get();
  if (!past.length) return;
  lastKey = null;
  setS({ doc: past[past.length - 1], past: past.slice(0, -1), future: [doc, ...future] });
  fixSelection();
}

export function redo() {
  const { past, future, doc } = get();
  if (!future.length) return;
  lastKey = null;
  setS({ doc: future[0], future: future.slice(1), past: [...past, doc] });
  fixSelection();
}

// --- helpers --------------------------------------------------------------------------

export function useSlots(): Slot[] {
  const pages = useStore((s) => s.doc.pages);
  return useMemo(() => paddedSlots(pages), [pages]);
}

export function usePhotoLookup(): (id: string) => PhotoMeta | undefined {
  const photos = useStore((s) => s.photos);
  return useMemo(() => {
    const m = new Map(photos.map((p) => [p.id, p]));
    return (id: string) => m.get(id);
  }, [photos]);
}

export { usageCounts } from './model';

export function slotOfPage(pages: Page[], pageId: string): number {
  const slots = paddedSlots(pages);
  return slots.findIndex((s) => s?.id === pageId);
}

export function findPage(d: Draft<Doc> | Doc, pageId: string) {
  return d.pages.find((p) => p.id === pageId);
}

export function getPhoto(id: string) {
  return get().photos.find((p) => p.id === id);
}

/** Turns an auto-added blank slot into real pages and returns the page id at that slot. */
function materialize(d: Draft<Doc>, slot: number): string | null {
  const slots = paddedSlots(d.pages as Page[]);
  const at = slots[slot];
  if (at) return at.id;
  if (at === undefined) return null;
  const n = d.pages.length;
  const padStart = n >= 2 ? n - 1 : n;
  const count = slot - padStart + 1;
  const added = Array.from({ length: count }, newPage);
  d.pages.splice(padStart, 0, ...added);
  return added[added.length - 1].id;
}

export function toast(msg: string) {
  setS({ toast: msg });
  const t = msg;
  setTimeout(() => {
    if (get().toast === t) setS({ toast: null });
  }, 4000);
}

// --- selection / navigation -----------------------------------------------------------

export function setActiveSlot(slot: number) {
  setS({ activeSlot: slot });
}

export function select(sel: Selection | null) {
  if (!sel) return setS({ sel: null });
  const slot = slotOfPage(get().doc.pages, sel.pageId);
  setS({ sel, activeSlot: slot >= 0 ? slot : get().activeSlot });
}

export function setSettings(patch: Partial<Settings>) {
  setS({ settings: { ...get().settings, ...patch } });
}

export function setMode(mode: Mode) {
  if (mode === get().mode) return;
  history.pushState(null, '', mode === 'storyboard' ? '#storyboard' : location.pathname + location.search);
  setS({ mode, exportOpen: false, sel: null });
}
window.addEventListener('popstate', () => setS({ mode: modeFromUrl(), exportOpen: false }));

export function setExportOpen(open: boolean) {
  setS({ exportOpen: open });
}

// --- photos ---------------------------------------------------------------------------

export function addPhotos(metas: PhotoMeta[]) {
  setS({ photos: [...get().photos, ...metas] });
}

/** Add photos to the zine's library (from the storyboard). Ones already there are shown again if they'd been removed. */
export function addToLibrary(metas: PhotoMeta[]): number {
  const have = new Map(get().photos.map((p) => [p.id, p]));
  const back = new Set(metas.filter((m) => have.get(m.id)?.hidden).map((m) => m.id));
  const fresh = metas.filter((m) => !have.has(m.id));
  if (!fresh.length && !back.size) return 0;
  setS({ photos: [...get().photos.map((p) => (back.has(p.id) ? { ...p, hidden: false } : p)), ...fresh] });
  return fresh.length + back.size;
}

export function setImporting(v: State['importing']) {
  setS({ importing: v });
}

export function removePhoto(id: string) {
  commit((d) => {
    for (const p of d.pages) p.els = p.els.filter((e) => !(e.type === 'image' && e.photoId === id));
  });
  setS({ photos: get().photos.map((p) => (p.id === id ? { ...p, hidden: true } : p)) });
  fixSelection();
}

export { fitBox, type FitMode } from './geometry';

/** Put a photo on the page at `slot`. `at` is the drop point in page mm (optional). */
export function placePhoto(slot: number, photoId: string, at?: { x: number; y: number }) {
  const photo = getPhoto(photoId);
  if (!photo) return;
  const { border } = get().settings;
  let newSel: Selection | null = null;
  commit((d) => {
    const pageId = materialize(d, slot);
    if (!pageId) return;
    const pg = findPage(d, pageId)!;
    let box = fitBox(photo, 'border', border);
    if (pg.els.length && at) {
      const w = PAGE_W * 0.6;
      const h = (w * photo.h) / photo.w;
      box = { x: at.x - w / 2, y: at.y - h / 2, w };
    }
    const el: ImageEl = { id: uid('e'), type: 'image', photoId, ...box };
    pg.els.push(el);
    newSel = { pageId, elId: el.id };
  });
  if (newSel) select(newSel);
}

/** Fill empty pages (not the back cover) with photos that aren't used yet, adding pages if needed. */
export function autoPlace() {
  const { photos, settings, doc } = get();
  const used = usageCounts(doc.pages);
  const todo = photos.filter((p) => !p.hidden && !used.has(p.id));
  if (!todo.length) return toast('Every photo is already placed.');
  commit((d) => {
    const queue = [...todo];
    const place = (pg: Draft<Page>) => {
      const photo = queue.shift()!;
      pg.els.push({ id: uid('e'), type: 'image', photoId: photo.id, ...fitBox(photo, 'border', settings.border) });
    };
    for (let i = 0; i < d.pages.length - 1 && queue.length; i++) if (!d.pages[i].els.length) place(d.pages[i]);
    while (queue.length) {
      const pg = newPage();
      d.pages.splice(d.pages.length - 1, 0, pg);
      place(d.pages[d.pages.length - 2]);
    }
  });
  toast(`Placed ${todo.length} photo${todo.length === 1 ? '' : 's'}.`);
}

// --- elements -------------------------------------------------------------------------

export function addText(slot: number) {
  const { border } = get().settings;
  let newSel: Selection | null = null;
  commit((d) => {
    const pageId = materialize(d, slot);
    if (!pageId) return;
    const pg = findPage(d, pageId)!;
    const dark = isDark(pg.bg);
    const el: TextEl = {
      id: uid('e'),
      type: 'text',
      text: 'Your text here',
      x: border,
      y: PAGE_H / 2 - 5,
      w: PAGE_W - 2 * border,
      font: 'Inter',
      size: 14,
      bold: false,
      italic: false,
      color: dark ? '#ffffff' : '#111111',
      align: 'center',
      lineHeight: 1.25,
    };
    pg.els.push(el);
    newSel = { pageId, elId: el.id };
  });
  if (newSel) select(newSel);
}

export function isDark(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum < 110;
}

export function updateEl(pageId: string, elId: string, patch: Partial<ImageEl> | Partial<TextEl>, coalesce?: string) {
  commit((d) => {
    const el = findPage(d, pageId)?.els.find((e) => e.id === elId);
    if (el) Object.assign(el, patch);
  }, coalesce);
}

export function selectedEl(): { page: Page; el: El } | null {
  const { sel, doc } = get();
  if (!sel) return null;
  const page = doc.pages.find((p) => p.id === sel.pageId);
  const el = page?.els.find((e) => e.id === sel.elId);
  return page && el ? { page, el } : null;
}

export function deleteSelected() {
  const s = selectedEl();
  if (!s) return;
  commit((d) => {
    const pg = findPage(d, s.page.id)!;
    pg.els = pg.els.filter((e) => e.id !== s.el.id);
  });
  setS({ sel: null });
}

export function duplicateSelected() {
  const s = selectedEl();
  if (!s) return;
  const copy = { ...s.el, id: uid('e'), x: s.el.x + 5, y: s.el.y + 5 };
  commit((d) => {
    findPage(d, s.page.id)!.els.push(copy);
  });
  select({ pageId: s.page.id, elId: copy.id });
}

export function reorderSelected(dir: 'front' | 'back' | 'forward' | 'backward') {
  const s = selectedEl();
  if (!s) return;
  commit((d) => {
    const els = findPage(d, s.page.id)!.els;
    const i = els.findIndex((e) => e.id === s.el.id);
    const [el] = els.splice(i, 1);
    const j = dir === 'front' ? els.length : dir === 'back' ? 0 : dir === 'forward' ? Math.min(els.length, i + 1) : Math.max(0, i - 1);
    els.splice(j, 0, el);
  });
}

export function nudgeSelected(dx: number, dy: number) {
  const s = selectedEl();
  if (!s) return;
  updateEl(s.page.id, s.el.id, { x: s.el.x + dx, y: s.el.y + dy }, 'nudge:' + s.el.id);
}

/** Move an element to the facing page, keeping its position on the spread. */
export function transferEl(fromId: string, toId: string, elId: string, dx: number) {
  live((d) => {
    const from = findPage(d, fromId);
    const to = findPage(d, toId);
    if (!from || !to) return;
    const i = from.els.findIndex((e) => e.id === elId);
    if (i < 0) return;
    const [el] = from.els.splice(i, 1);
    el.x += dx;
    to.els.push(el);
  });
  select({ pageId: toId, elId });
}

// --- pages ----------------------------------------------------------------------------

export function setPageBg(pageId: string, bg: string) {
  commit((d) => {
    const pg = findPage(d, pageId);
    if (pg) pg.bg = bg;
  }, 'bg:' + pageId);
}

export function insertPage(pageIndex: number) {
  const pg = newPage();
  commit((d) => {
    d.pages.splice(pageIndex, 0, pg);
  });
  setS({ sel: null, activeSlot: slotOfPage(get().doc.pages, pg.id) });
}

export function duplicatePage(pageId: string) {
  const { doc } = get();
  const i = doc.pages.findIndex((p) => p.id === pageId);
  if (i < 0) return;
  const src = doc.pages[i];
  const copy: Page = { id: uid('p'), bg: src.bg, els: src.els.map((e) => ({ ...e, id: uid('e') })) };
  commit((d) => {
    d.pages.splice(i + 1, 0, copy);
  });
  setS({ sel: null, activeSlot: slotOfPage(get().doc.pages, copy.id) });
}

export function deletePage(pageId: string) {
  const { doc } = get();
  if (doc.pages.length <= 1) return toast("A zine needs at least one page.");
  const slot = slotOfPage(doc.pages, pageId);
  commit((d) => {
    d.pages = d.pages.filter((p) => p.id !== pageId);
  });
  setS({ sel: null, activeSlot: Math.max(0, Math.min(slot, paddedSlots(get().doc.pages).length - 1)) });
}

export function movePage(pageId: string, delta: number) {
  const { doc } = get();
  const i = doc.pages.findIndex((p) => p.id === pageId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= doc.pages.length) return;
  commit((d) => {
    const [pg] = d.pages.splice(i, 1);
    d.pages.splice(j, 0, pg);
  });
  setS({ activeSlot: slotOfPage(get().doc.pages, pageId) });
}

export function addSheet() {
  commit((d) => {
    const at = Math.max(1, d.pages.length - 1);
    d.pages.splice(at, 0, ...Array.from({ length: 4 }, newPage));
  });
}

export function makeRealPage(slot: number) {
  commit((d) => {
    materialize(d, slot);
  });
}

/** Start over: an empty zine and an empty storyboard (layout settings are kept). */
export async function newProject() {
  replaceStoryboard([], useStoryboard.getState().options);
  setS({ doc: freshDoc(), photos: [], past: [], future: [], sel: null, activeSlot: 0, projectName: UNTITLED });
  markClean();
  await idbDel(HANDLE_KEY).catch(() => undefined);
  await clearAllPhotos();
}

// --- persistence ----------------------------------------------------------------------

const SAVE_KEY = 'zine';
// version 2: `dirty` covers the storyboard too (it goes into project files)
const SAVE_VERSION = 2;
let saveTimer: number | undefined;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const { doc, photos, settings, projectName, dirty } = get();
    idbSet(SAVE_KEY, { version: SAVE_VERSION, pages: doc.pages, photos, settings, name: projectName, dirty }).catch((e) =>
      console.error('save failed', e),
    );
  }, 400);
}

// "dirty" = the zine or storyboard is different from what was last saved to (or opened
// from) a file. Comparing references means undoing back to the saved state counts as clean.
interface Snapshot {
  doc: Doc;
  photos: PhotoMeta[];
  settings: Settings;
  storyboard: project.StoryboardData;
}

function snapshot(): Snapshot {
  const { doc, photos, settings } = get();
  const sb = useStoryboard.getState();
  return { doc, photos, settings, storyboard: { photos: sb.photos, options: sb.options } };
}

function same(a: Snapshot, b: Snapshot) {
  return (
    a.doc === b.doc &&
    a.photos === b.photos &&
    a.settings === b.settings &&
    a.storyboard.photos === b.storyboard.photos &&
    a.storyboard.options === b.storyboard.options
  );
}

let clean: Snapshot | null = null;

function markClean() {
  clean = snapshot();
  setS({ dirty: false });
}

function updateDirty() {
  const dirty = !clean || !same(snapshot(), clean);
  if (dirty !== get().dirty) setS({ dirty });
}

export async function hydrate() {
  try {
    const saved = (await idbGet(SAVE_KEY)) as
      | { version?: number; pages: Page[]; photos: PhotoMeta[]; settings: Partial<Settings>; name?: string; dirty?: boolean }
      | undefined;
    // the storyboard (already loaded) only started going into project files with save
    // version 2, so before that it has never been saved to a file
    const unsavedStoryboard = (saved?.version ?? 1) < SAVE_VERSION && useStoryboard.getState().photos.length > 0;
    if (saved?.pages?.length) {
      const used = usageCounts(saved.pages);
      const photos = (saved.photos ?? []).filter((p) => !p.hidden || used.has(p.id));
      setS({
        doc: { pages: saved.pages },
        photos,
        settings: { ...DEFAULT_SETTINGS, ...saved.settings },
        projectName: saved.name || UNTITLED,
        // older saves don't record this: treat anything with content as unsaved
        dirty: unsavedStoryboard || (saved.dirty ?? saved.pages.some((p) => p.els.length > 0)),
      });
      if (!get().dirty) markClean();
    } else if (unsavedStoryboard) setS({ dirty: true });
    else markClean();
  } catch (e) {
    console.error('could not load saved zine', e);
  }
  await Promise.all([loadCustomFonts().catch(() => undefined), loadGoogleFonts().catch(() => undefined)]);
  setS({ loaded: true });
  useStore.subscribe((s, prev) => {
    const changed = s.doc !== prev.doc || s.photos !== prev.photos || s.settings !== prev.settings;
    if (changed) updateDirty();
    if (changed || s.projectName !== prev.projectName || s.dirty !== prev.dirty) scheduleSave();
  });
  useStoryboard.subscribe((s, prev) => {
    if (s.photos !== prev.photos || s.options !== prev.options) updateDirty();
  });
  const photos = get().photos;
  await hydratePhotos(photos);
  cleanupOrphans(new Set(photos.map((p) => p.id))).catch(() => undefined);
}

// re-render when previews or fonts finish loading
function bump(key: 'imgEpoch' | 'fontEpoch') {
  let bumpQueued = false;
  return () => {
    if (bumpQueued) return;
    bumpQueued = true;
    // a timer rather than requestAnimationFrame, which pauses in background tabs
    setTimeout(() => {
      bumpQueued = false;
      setS((s) => ({ [key]: s[key] + 1 }) as Partial<State>);
    }, 16);
  };
}
imageEvents.addEventListener('change', bump('imgEpoch'));
fontEvents.addEventListener('change', bump('fontEpoch'));

// --- importing ------------------------------------------------------------------------

export async function importPhotos(files: File[]): Promise<PhotoMeta[]> {
  const proj = files.find(project.isProjectFile);
  if (proj) {
    openProjectFile(proj);
    return [];
  }
  const images = files.filter(isImageFile);
  if (!images.length) {
    if (files.length) toast('Those files don’t look like photos.');
    return [];
  }
  setImporting({ done: 0, total: images.length });
  try {
    const res = await importFiles(images, (done, total) => setImporting({ done, total }));
    addPhotos(res.photos);
    if (res.failed.length) {
      const heic = res.failed.some((n) => /\.hei[cf]$/i.test(n));
      toast(`Couldn’t read ${res.failed.join(', ')}.${heic ? ' HEIC only works in Safari — export as JPEG instead.' : ''}`);
    }
    return res.photos;
  } finally {
    setImporting(null);
  }
}

// --- project files --------------------------------------------------------------------

const HANDLE_KEY = 'projectHandle';

export function setBusy(busy: State['busy']) {
  setS({ busy });
}

/** Save the zine and storyboard to a .zine file. Re-saves to the same file where the browser allows it. */
export async function saveProject(saveAs = false) {
  const st = get();
  if (st.busy) return;
  const suggested = `${st.projectName === UNTITLED ? 'My zine' : st.projectName}${project.PROJECT_EXT}`;
  let handle: project.FileHandle | null = null;
  // pickers + permission prompts must happen straight away, while the click/keypress still counts
  if (project.canSaveInPlace) {
    try {
      if (!saveAs) {
        handle = ((await idbGet(HANDLE_KEY)) as project.FileHandle | undefined) ?? null;
        if (handle && !(await project.ensureWritable(handle))) handle = null;
      }
      if (!handle) handle = await project.pickSaveFile(suggested);
    } catch (e) {
      if (project.isAbort(e)) return;
      console.error(e);
      return toast('Couldn’t open the save dialog: ' + (e as Error).message);
    }
  }

  setBusy({ label: 'Saving…' });
  try {
    const name = project.projectNameFromFile(handle?.name ?? suggested);
    // remember exactly what goes in the file, so edits made while it's written still count as unsaved
    const snap = snapshot();
    const { blob, photoCount, missing } = await project.buildProject(
      { name, pages: snap.doc.pages, photos: snap.photos, settings: snap.settings, storyboard: snap.storyboard },
      {
        photo: async (id) => (await idbGet('photo:' + id)) as Blob | undefined,
        font: async (f) => (await idbGet('font:' + f)) as ArrayBuffer | undefined,
        customFonts,
        googleFont: googleFontFaces,
        googleFonts,
      },
      (done, total) => setBusy({ label: 'Saving…', done, total }),
    );
    let fileName = suggested;
    if (handle) {
      try {
        await project.writeFile(handle, blob);
      } catch (e) {
        await idbDel(HANDLE_KEY).catch(() => undefined);
        throw new Error(`couldn’t write to ${handle.name} (${(e as Error).message}). Try “Save as…”.`);
      }
      fileName = handle.name;
      await idbSet(HANDLE_KEY, handle).catch(() => undefined);
    } else {
      project.downloadBlob(blob, suggested);
    }
    setS({ projectName: project.projectNameFromFile(fileName) });
    clean = snap;
    updateDirty();
    const where = handle ? '' : ' to your Downloads';
    toast(
      `Saved ${fileName}${where} — ${photoCount} photo${photoCount === 1 ? '' : 's'}, ${project.formatBytes(blob.size)}.` +
        (missing.length ? ` Couldn’t find: ${missing.join(', ')}.` : ''),
    );
  } catch (e) {
    console.error(e);
    toast('Save failed: ' + (e as Error).message);
  } finally {
    setBusy(null);
  }
}

/** Open a .zine file, replacing the current zine and storyboard. Pass a file (e.g. from drag & drop) or omit to pick one. */
export async function openProjectFile(file?: File) {
  if (get().busy) return;
  if (get().dirty && !confirm('Open another project? Changes to your zine or storyboard that you haven’t saved to a file will be lost.')) return;
  let picked: { file: File; handle?: project.FileHandle } | null = file ? { file } : null;
  if (!picked) {
    try {
      picked = await project.pickOpenFile();
    } catch (e) {
      return toast('Couldn’t open the file dialog: ' + (e as Error).message);
    }
    if (!picked) return;
  }

  setBusy({ label: `Opening ${picked.file.name}…` });
  try {
    const p = await project.openProject(picked.file, picked.file.name);
    let n = 0;
    for (const [id, blob] of p.photoBlobs) {
      setBusy({ label: 'Unpacking photos…', done: n++, total: p.photoBlobs.size });
      await idbSet('photo:' + id, blob);
    }
    for (const f of p.fonts) await installFont(f.family, f.data).catch(() => undefined);
    for (const f of p.googleFonts) await installGoogleFontFaces(f.family, f.faces).catch(() => undefined);

    // the storyboard goes first: its photos are kept through the cleanup below. Files from
    // before the storyboard went into projects have none, so it starts empty.
    const sb = p.storyboard ?? { photos: [], options: useStoryboard.getState().options };
    replaceStoryboard(sb.photos, sb.options);
    resetPreviews();
    setS({
      doc: { pages: p.pages },
      photos: p.photos,
      settings: p.settings,
      past: [],
      future: [],
      sel: null,
      activeSlot: 0,
      projectName: p.name,
    });
    markClean();
    if (picked.handle) await idbSet(HANDLE_KEY, picked.handle).catch(() => undefined);
    else await idbDel(HANDLE_KEY).catch(() => undefined);
    await cleanupOrphans(new Set(p.photos.map((x) => x.id)));

    const zineIds = new Set(p.photos.map((x) => x.id));
    const toLoad = [...p.photos, ...useStoryboard.getState().photos.filter((x) => !zineIds.has(x.id))];
    await hydratePhotos(toLoad, (done, total) => setBusy({ label: 'Loading photos…', done, total }));
    toast(`Opened ${p.name}.` + (p.missing.length ? ` Missing from the file: ${p.missing.join(', ')}.` : ''));
  } catch (e) {
    console.error(e);
    toast(`Couldn’t open ${picked.file.name}: ${(e as Error).message}`);
  } finally {
    setBusy(null);
  }
}
