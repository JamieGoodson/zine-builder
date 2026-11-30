import { describe, expect, it } from 'vitest';
import type { Page, PhotoMeta } from './model';
import { DEFAULT_SETTINGS } from './model';
import { buildProject, openProject } from './project';
import { DEFAULT_STORYBOARD_OPTIONS } from './storyboardLayout';
import { makeZip, readZip } from './zip';

const photoA = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'image/jpeg' });
const photoB = new Blob([new Uint8Array([9, 9, 9])], { type: 'image/png' });
const fontData = new Uint8Array([7, 7, 7, 7]).buffer;

const photos: PhotoMeta[] = [
  { id: 'a', name: 'beach/day.jpg', w: 4000, h: 3000 },
  { id: 'b', name: 'unused', w: 100, h: 200 },
  { id: 'gone', name: 'removed.jpg', w: 10, h: 10, hidden: true },
];
const pages: Page[] = [
  {
    id: 'p1',
    bg: '#000000',
    els: [
      { id: 'e1', type: 'image', photoId: 'a', x: 1, y: 2, w: 100, rot: 30 },
      { id: 'e2', type: 'text', text: 'Hi', x: 0, y: 0, w: 50, font: 'My Font', size: 20, bold: true, italic: false, color: '#fff', align: 'center', lineHeight: 1 },
    ],
  },
  { id: 'p2', bg: '#ffffff', els: [] },
];

const photoC = new Blob([new Uint8Array([4, 4])], { type: 'image/jpeg' });
const noStoryboard = { photos: [], options: DEFAULT_STORYBOARD_OPTIONS };

const sources = {
  photo: async (id: string) => ({ a: photoA, b: photoB, c: photoC })[id as 'a' | 'b' | 'c'],
  font: async (f: string) => (f === 'My Font' ? fontData : undefined),
  customFonts: ['My Font', 'Unused Font'],
  googleFont: async () => undefined,
  googleFonts: [],
};

describe('project files', () => {
  it('round-trips pages, photos (bytes included), settings and fonts', async () => {
    const settings = { ...DEFAULT_SETTINGS, printerMargin: 2, rotateBacks: false };
    const { blob, photoCount, missing } = await buildProject({ name: 'Summer', pages, photos, settings, storyboard: noStoryboard }, sources);
    expect(photoCount).toBe(2); // used + unused library photo; the removed one is dropped
    expect(missing).toEqual([]);

    const p = await openProject(blob, 'Summer Rolls.zine');
    expect(p.name).toBe('Summer Rolls');
    expect(p.pages).toEqual(pages);
    expect(p.settings).toEqual(settings);
    expect(p.photos.map((x) => x.id)).toEqual(['a', 'b']);
    expect(new Uint8Array(await p.photoBlobs.get('a')!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    expect(p.photoBlobs.get('b')!.type).toBe('image/png');
    expect(p.fonts.map((f) => f.family)).toEqual(['My Font']);
    expect(new Uint8Array(p.fonts[0].data)).toEqual(new Uint8Array(fontData));
  });

  it('opens a project that was re-zipped inside a folder', async () => {
    const { blob } = await buildProject({ name: 'x', pages, photos, settings: DEFAULT_SETTINGS, storyboard: noStoryboard }, sources);
    const orig = await readZip(blob);
    const nested = await makeZip(await Promise.all(orig.names.map(async (n) => ({ name: 'My zine/' + n, data: await orig.read(n) }))));
    const p = await openProject(nested, 'My zine.zip');
    expect(p.photos).toHaveLength(2);
    expect(p.pages[0].els).toHaveLength(2);
  });

  it('round-trips the storyboard, storing photos it shares with the zine only once', async () => {
    const storyboard = {
      // c is storyboard-only, a is in the zine too; order matters
      photos: [
        { id: 'c', name: 'card.jpg', w: 300, h: 400 },
        { id: 'a', name: 'beach/day.jpg', w: 4000, h: 3000 },
      ],
      options: { ...DEFAULT_STORYBOARD_OPTIONS, perSheet: 9, fit: 'fill' as const, captions: false },
    };
    const { blob, photoCount } = await buildProject({ name: 's', pages, photos, settings: DEFAULT_SETTINGS, storyboard }, sources);
    expect(photoCount).toBe(3); // a, b, c
    expect((await readZip(blob)).names.filter((n) => n.startsWith('photos/'))).toHaveLength(3);

    const p = await openProject(blob, 's.zine');
    expect(p.photos.map((x) => x.id)).toEqual(['a', 'b']);
    expect(p.storyboard).toEqual(storyboard);
    expect(new Uint8Array(await p.photoBlobs.get('c')!.arrayBuffer())).toEqual(new Uint8Array([4, 4]));
  });

  it('opens files from before the storyboard was saved, and tidies odd storyboard options', async () => {
    const old = { format: 'zine-builder-project', version: 1, pages, photos: [] };
    const p = await openProject(await makeZip([{ name: 'project.json', data: JSON.stringify(old) }]), 'old.zine');
    expect(p.storyboard).toBeUndefined();

    const odd = { ...old, storyboard: { photos: [{ id: 'z', name: 'gone.jpg', file: 'photos/nope.jpg' }], options: { perSheet: 7, fit: 'stretch', border: 'big', cutLines: false } } };
    const q = await openProject(await makeZip([{ name: 'project.json', data: JSON.stringify(odd) }]), 'odd.zine');
    expect(q.storyboard).toEqual({ photos: [], options: { ...DEFAULT_STORYBOARD_OPTIONS, perSheet: 6, cutLines: false } });
    expect(q.missing).toEqual(['gone.jpg']);
  });

  it('fills in defaults for odd data instead of crashing', async () => {
    const json = { format: 'zine-builder-project', version: 1, pages: [{ els: [{ type: 'text' }, { type: 'mystery' }] }], photos: [] };
    const zip = await makeZip([{ name: 'project.json', data: JSON.stringify(json) }]);
    const p = await openProject(zip, 'odd.zine');
    expect(p.pages[0].els).toHaveLength(1);
    expect(p.pages[0].els[0]).toMatchObject({ type: 'text', font: 'Inter', size: 14, align: 'left' });
  });

  it('refuses other zips and newer versions', async () => {
    const other = await makeZip([{ name: 'readme.txt', data: 'hi' }]);
    await expect(openProject(other, 'a.zip')).rejects.toThrow(/isn’t a zine project/);
    const newer = await makeZip([{ name: 'project.json', data: JSON.stringify({ format: 'zine-builder-project', version: 99, pages: [] }) }]);
    await expect(openProject(newer, 'b.zine')).rejects.toThrow(/newer version/);
  });

  it('round-trips the Google fonts the zine uses, every file of them', async () => {
    const face = (subset: string, weight: number, style: 'normal' | 'italic', byte: number) => ({
      subset,
      weight,
      style,
      unicodeRange: subset === 'latin' ? 'U+0000-00FF' : 'U+0100-02BA',
      data: new Blob([new Uint8Array([byte, byte])]),
    });
    const lobster = [face('latin', 400, 'normal', 1), face('latin-ext', 400, 'normal', 2), face('latin', 700, 'italic', 3)];
    const withLobster: Page[] = [{ ...pages[0], els: [{ ...pages[0].els[1], id: 'e3', font: 'Lobster' } as Page['els'][number]] }];
    const { blob } = await buildProject(
      { name: 'g', pages: withLobster, photos: [], settings: DEFAULT_SETTINGS, storyboard: noStoryboard },
      { ...sources, googleFonts: ['Lobster', 'Unused Google'], googleFont: async (f) => (f === 'Lobster' ? lobster : [face('latin', 400, 'normal', 9)]) },
    );
    const p = await openProject(blob, 'g.zine');
    expect(p.fonts).toEqual([]);
    expect(p.googleFonts.map((f) => f.family)).toEqual(['Lobster']);
    const faces = p.googleFonts[0].faces;
    expect(faces.map(({ data: _, ...f }) => f)).toEqual(lobster.map(({ data: _, ...f }) => f));
    expect(await Promise.all(faces.map(async (f) => [...new Uint8Array(await f.data.arrayBuffer())]))).toEqual([[1, 1], [2, 2], [3, 3]]);
  });
});
