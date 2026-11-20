import { describe, expect, it } from 'vitest';
import type { Page, PhotoMeta } from './model';
import { DEFAULT_SETTINGS } from './model';
import { buildProject, openProject } from './project';
import { makeZip } from './zip';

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

const sources = {
  photo: async (id: string) => ({ a: photoA, b: photoB })[id as 'a' | 'b'],
  font: async (f: string) => (f === 'My Font' ? fontData : undefined),
  customFonts: ['My Font', 'Unused Font'],
};

describe('project files', () => {
  it('round-trips pages, photos (bytes included), settings and fonts', async () => {
    const settings = { ...DEFAULT_SETTINGS, printerMargin: 2, rotateBacks: false };
    const { blob, photoCount, missing } = await buildProject({ name: 'Summer', pages, photos, settings }, sources);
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
    const { blob } = await buildProject({ name: 'x', pages, photos, settings: DEFAULT_SETTINGS }, sources);
    const { readZip } = await import('./zip');
    const orig = await readZip(blob);
    const nested = await makeZip(await Promise.all(orig.names.map(async (n) => ({ name: 'My zine/' + n, data: await orig.read(n) }))));
    const p = await openProject(nested, 'My zine.zip');
    expect(p.photos).toHaveLength(2);
    expect(p.pages[0].els).toHaveLength(2);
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
});
