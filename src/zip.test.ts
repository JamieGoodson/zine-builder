import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crc32, makeZip, readZip } from './zip';

const hasTool = (t: string) => {
  try {
    execFileSync('which', [t]);
    return true;
  } catch {
    return false;
  }
};

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('zip round trip', () => {
  it('reads back exactly what was written', async () => {
    const photo = bytes(300_000, 7);
    const zip = await makeZip([
      { name: 'project.json', data: '{"hello":"wörld"}' },
      { name: 'photos/001-café.jpg', data: new Blob([photo]) },
      { name: 'empty.txt', data: '' },
    ]);
    const r = await readZip(zip);
    expect(r.names).toEqual(['project.json', 'photos/001-café.jpg', 'empty.txt']);
    expect(await (await r.read('project.json')).text()).toBe('{"hello":"wörld"}');
    expect(new Uint8Array(await (await r.read('photos/001-café.jpg')).arrayBuffer())).toEqual(photo);
    expect((await r.read('empty.txt')).size).toBe(0);
  });

  it('rejects files that are not zips', async () => {
    await expect(readZip(new Blob(['nope']))).rejects.toThrow(/isn’t a zine project/);
  });
});

describe.runIf(hasTool('unzip') && hasTool('zip'))('interop with system zip tools', () => {
  it('produces a zip that unzip accepts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zine-zip-'));
    const zip = await makeZip([
      { name: 'project.json', data: '{}' },
      { name: 'photos/a.jpg', data: bytes(50_000, 1) },
    ]);
    const file = join(dir, 'test.zine');
    writeFileSync(file, new Uint8Array(await zip.arrayBuffer()));
    const out = execFileSync('unzip', ['-t', file]).toString();
    expect(out).toMatch(/No errors detected/);
  });

  it('reads a deflated zip made by the zip command (e.g. a re-zipped project)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zine-zip-'));
    const text = 'x'.repeat(20_000) + 'end';
    writeFileSync(join(dir, 'project.json'), text);
    execFileSync('zip', ['-q', '-9', 'out.zip', 'project.json'], { cwd: dir });
    expect(existsSync(join(dir, 'out.zip'))).toBe(true);
    const r = await readZip(new Blob([readFileSync(join(dir, 'out.zip'))]));
    expect(await (await r.read('project.json')).text()).toBe(text);
  });
});
