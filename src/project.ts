// Project files (.zine): a zip holding project.json plus every photo (and any of your own or
// Google fonts) the zine and storyboard use, so nothing depends on where the original files live.
// A photo that's in both is only stored once.
import type { GoogleFace } from './googleFonts';
import type { Align, El, Page, PhotoMeta, Settings } from './model';
import { DEFAULT_SETTINGS, uid, usageCounts } from './model';
import { DEFAULT_STORYBOARD_OPTIONS, snapPerSheet, type StoryboardOptions } from './storyboardLayout';
import { makeZip, readZip } from './zip';

export const PROJECT_EXT = '.zine';
const FORMAT = 'zine-builder-project';
const VERSION = 1;

export function isProjectFile(f: File) {
  return f.name.toLowerCase().endsWith(PROJECT_EXT);
}

export function projectNameFromFile(fileName: string) {
  return fileName.replace(/\.zine$/i, '').replace(/\.zip$/i, '') || 'Untitled zine';
}

type PackedPhoto = PhotoMeta & { file: string; type: string };
type PackedFont = { family: string; file: string } & Partial<{ source: 'google' } & Omit<GoogleFace, 'data'>>;

interface ProjectJson {
  format: typeof FORMAT;
  version: number;
  savedAt: string;
  name: string;
  pages: Page[];
  photos: PackedPhoto[];
  settings: Settings;
  /** Your own fonts are one file each. Google fonts are several, each with the extra fields. */
  fonts: PackedFont[];
  /** Missing from files saved before the storyboard went into projects. */
  storyboard?: { photos: PackedPhoto[]; options: StoryboardOptions };
}

export interface StoryboardData {
  photos: PhotoMeta[];
  options: StoryboardOptions;
}

export interface ProjectState {
  name: string;
  pages: Page[];
  photos: PhotoMeta[];
  settings: Settings;
  storyboard: StoryboardData;
}

export interface ProjectSources {
  photo: (id: string) => Promise<Blob | undefined>;
  font: (family: string) => Promise<ArrayBuffer | undefined>;
  customFonts: string[];
  googleFont: (family: string) => Promise<GoogleFace[] | undefined>;
  googleFonts: string[];
}

function safeName(name: string) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim() || 'file';
}

const EXT_FOR_TYPE: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/heic': '.heic',
};

export async function buildProject(
  state: ProjectState,
  src: ProjectSources,
  onProgress?: (done: number, total: number) => void,
): Promise<{ blob: Blob; photoCount: number; missing: string[] }> {
  const used = usageCounts(state.pages);
  const keep = state.photos.filter((p) => !p.hidden || used.has(p.id));
  const files: { name: string; data: Blob | Uint8Array }[] = [];
  const missing: string[] = [];

  // each photo goes in the zip once, even if the zine and the storyboard both use it
  const packed = new Map<string, { file: string; type: string } | null>();
  let photoCount = 0;
  async function pack(p: PhotoMeta): Promise<PackedPhoto | null> {
    if (!packed.has(p.id)) {
      const blob = await src.photo(p.id);
      if (!blob) {
        missing.push(p.name);
        packed.set(p.id, null);
      } else {
        let name = safeName(p.name);
        if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += EXT_FOR_TYPE[blob.type] ?? '';
        const file = `photos/${String(++photoCount).padStart(3, '0')}-${name}`;
        files.push({ name: file, data: blob });
        packed.set(p.id, { file, type: blob.type });
      }
    }
    const at = packed.get(p.id);
    return at ? { ...p, ...at } : null;
  }

  const photos: PackedPhoto[] = [];
  for (const p of keep) {
    const pp = await pack(p);
    if (pp) photos.push(pp);
  }
  const storyboardPhotos: PackedPhoto[] = [];
  for (const p of state.storyboard.photos) {
    const pp = await pack(p);
    if (pp) storyboardPhotos.push(pp);
  }

  const usedFonts = new Set(state.pages.flatMap((p) => p.els.filter((e) => e.type === 'text').map((e) => (e as { font: string }).font)));
  const fonts: ProjectJson['fonts'] = [];
  for (const family of src.customFonts.filter((f) => usedFonts.has(f))) {
    const data = await src.font(family);
    if (!data) continue;
    const file = `fonts/${safeName(family)}.font`;
    files.push({ name: file, data: new Uint8Array(data) });
    fonts.push({ family, file });
  }
  for (const family of src.googleFonts.filter((f) => usedFonts.has(f))) {
    for (const { data, ...face } of (await src.googleFont(family)) ?? []) {
      const file = `fonts/${safeName(family)}-${face.subset}-${face.weight}-${face.style}.woff2`;
      files.push({ name: file, data });
      fonts.push({ family, file, source: 'google', ...face });
    }
  }

  const json: ProjectJson = {
    format: FORMAT,
    version: VERSION,
    savedAt: new Date().toISOString(),
    name: state.name,
    pages: state.pages,
    photos,
    settings: state.settings,
    fonts,
    storyboard: { photos: storyboardPhotos, options: state.storyboard.options },
  };
  const blob = await makeZip([{ name: 'project.json', data: JSON.stringify(json, null, 1) }, ...files], onProgress);
  return { blob, photoCount, missing };
}

// --- opening --------------------------------------------------------------------------

export interface OpenedProject extends Omit<ProjectState, 'storyboard'> {
  /** Undefined for files saved before the storyboard went into projects. */
  storyboard?: StoryboardData;
  photoBlobs: Map<string, Blob>;
  fonts: { family: string; data: ArrayBuffer }[];
  googleFonts: { family: string; faces: GoogleFace[] }[];
  missing: string[];
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' && v ? v : d);

function cleanEl(e: Record<string, unknown>): El | null {
  const base = { id: str(e.id, uid('e')), x: num(e.x, 0), y: num(e.y, 0) };
  if (e.type === 'image' && typeof e.photoId === 'string') {
    const rot = num(e.rot, 0);
    return { ...base, type: 'image', photoId: e.photoId, w: Math.max(1, num(e.w, 50)), ...(rot ? { rot } : {}) };
  }
  if (e.type === 'text') {
    const align: Align = e.align === 'center' || e.align === 'right' ? e.align : 'left';
    return {
      ...base,
      type: 'text',
      text: typeof e.text === 'string' ? e.text : '',
      w: Math.max(1, num(e.w, 100)),
      font: str(e.font, 'Inter'),
      size: Math.max(1, num(e.size, 14)),
      bold: !!e.bold,
      italic: !!e.italic,
      color: str(e.color, '#111111'),
      align,
      lineHeight: num(e.lineHeight, 1.25),
    };
  }
  return null;
}

function cleanStoryboardOptions(raw: unknown): StoryboardOptions {
  const o = { ...DEFAULT_STORYBOARD_OPTIONS };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(o) as (keyof StoryboardOptions)[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === typeof o[k] && (typeof v !== 'number' || Number.isFinite(v))) (o as Record<string, unknown>)[k] = v;
    }
  }
  if (o.fit !== 'fit' && o.fit !== 'fill') o.fit = DEFAULT_STORYBOARD_OPTIONS.fit;
  return { ...o, perSheet: snapPerSheet(o.perSheet) };
}

function cleanPages(raw: unknown): Page[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error('The project file has no pages.');
  return raw.map((p: Record<string, unknown>) => ({
    id: str(p?.id, uid('p')),
    bg: str(p?.bg, '#ffffff'),
    els: (Array.isArray(p?.els) ? p.els : []).map(cleanEl).filter((e): e is El => !!e),
  }));
}

export async function openProject(file: Blob, fileName: string): Promise<OpenedProject> {
  const zip = await readZip(file);
  // allow for a project that was unzipped and re-zipped into a folder (and skip macOS junk)
  const jsonPath = zip.names
    .filter((n) => n.endsWith('project.json') && !n.startsWith('__MACOSX/'))
    .sort((a, b) => a.length - b.length)[0];
  if (!jsonPath) throw new Error('This isn’t a zine project file.');
  const root = jsonPath.slice(0, -'project.json'.length);

  let json: ProjectJson;
  try {
    json = JSON.parse(await (await zip.read(jsonPath)).text());
  } catch {
    throw new Error('The project file looks damaged.');
  }
  if (json.format !== FORMAT) throw new Error('This isn’t a zine project file.');
  if (json.version > VERSION) throw new Error('This project was saved by a newer version of Zine Builder.');

  const pages = cleanPages(json.pages);
  const photoBlobs = new Map<string, Blob>();
  const missing = new Set<string>();
  async function unpack(list: unknown): Promise<PhotoMeta[]> {
    const out: PhotoMeta[] = [];
    for (const p of Array.isArray(list) ? (list as Partial<PackedPhoto>[]) : []) {
      if (!p || typeof p.id !== 'string') continue;
      if (!photoBlobs.has(p.id)) {
        const path = root + p.file;
        if (!p.file || !zip.has(path)) {
          missing.add(p.name ?? p.id);
          continue;
        }
        const raw = await zip.read(path);
        photoBlobs.set(p.id, new Blob([raw], { type: p.type || raw.type }));
      }
      out.push({ id: p.id, name: str(p.name, 'photo'), w: num(p.w, 1000), h: num(p.h, 1000), ...(p.hidden ? { hidden: true } : {}) });
    }
    return out;
  }
  const photos = await unpack(json.photos);
  const sb = json.storyboard;
  const storyboard = sb && typeof sb === 'object' ? { photos: await unpack(sb.photos), options: cleanStoryboardOptions(sb.options) } : undefined;

  const fonts: OpenedProject['fonts'] = [];
  const google = new Map<string, GoogleFace[]>();
  for (const f of Array.isArray(json.fonts) ? json.fonts : []) {
    if (!f?.family || !zip.has(root + f.file)) continue;
    const raw = await zip.read(root + f.file);
    if (f.source === 'google') {
      const faces = google.get(f.family) ?? [];
      faces.push({
        subset: str(f.subset, 'latin'),
        weight: num(f.weight, 400),
        style: f.style === 'italic' ? 'italic' : 'normal',
        unicodeRange: str(f.unicodeRange, 'U+0-10FFFF'),
        data: new Blob([raw], { type: 'font/woff2' }),
      });
      google.set(f.family, faces);
    } else fonts.push({ family: f.family, data: await raw.arrayBuffer() });
  }

  return {
    name: projectNameFromFile(fileName),
    pages,
    photos,
    settings: { ...DEFAULT_SETTINGS, ...(json.settings ?? {}) },
    storyboard,
    photoBlobs,
    fonts,
    googleFonts: [...google].map(([family, faces]) => ({ family, faces })),
    missing: [...missing],
  };
}

// --- file pickers ---------------------------------------------------------------------
// Chrome/Edge can save straight back to the same file; other browsers fall back to
// downloading a copy and a normal file input.

export interface FileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}

type PickerWindow = Window & {
  showSaveFilePicker?: (o: unknown) => Promise<FileHandle>;
  showOpenFilePicker?: (o: unknown) => Promise<FileHandle[]>;
};

const pickerTypes = [{ description: 'Zine project', accept: { 'application/zip': [PROJECT_EXT] } }];

export const canSaveInPlace = typeof window !== 'undefined' && 'showSaveFilePicker' in window;

export function isAbort(e: unknown) {
  return e instanceof DOMException && e.name === 'AbortError';
}

export function pickSaveFile(suggestedName: string): Promise<FileHandle> {
  return (window as PickerWindow).showSaveFilePicker!({ suggestedName, types: pickerTypes });
}

export async function ensureWritable(h: FileHandle): Promise<boolean> {
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return (await h.requestPermission?.({ mode: 'readwrite' })) === 'granted';
}

export async function writeFile(h: FileHandle, blob: Blob) {
  const w = await h.createWritable();
  await w.write(blob);
  await w.close();
}

/** Returns null if the person cancels. */
export async function pickOpenFile(): Promise<{ file: File; handle?: FileHandle } | null> {
  const w = window as PickerWindow;
  if (w.showOpenFilePicker) {
    try {
      const [handle] = await w.showOpenFilePicker({ types: pickerTypes, multiple: false });
      return { file: await handle.getFile(), handle };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `${PROJECT_EXT},.zip`;
    input.onchange = () => resolve(input.files?.[0] ? { file: input.files[0] } : null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 100 * 1024 * 1024 ? 1 : 0)} MB`;
}
