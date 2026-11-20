// A small, dependency-free zip writer/reader for project files.
//
// Writing uses "stored" (uncompressed) entries: photos are already compressed, and it lets
// us build the file by stitching existing Blobs together without copying every photo into
// one giant buffer. The result is a normal .zip, so the photos can always be pulled out
// with any unzip tool, even without this app.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, seed = 0): number {
  let c = seed ^ 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function blobCrc(blob: Blob): Promise<number> {
  const CHUNK = 8 * 1024 * 1024;
  let crc = 0;
  for (let at = 0; at < blob.size; at += CHUNK) {
    crc = crc32(new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer()), crc);
  }
  return crc;
}

function dosDateTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export interface ZipInput {
  name: string;
  data: Blob | Uint8Array | string;
}

const LIMIT = 0xffffffff;

export async function makeZip(entries: ZipInput[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  const { time, date } = dosDateTime(new Date());
  let offset = 0;

  for (let i = 0; i < entries.length; i++) {
    onProgress?.(i, entries.length);
    const e = entries[i];
    const blob = e.data instanceof Blob ? e.data : new Blob([e.data as BlobPart]);
    const crc = await blobCrc(blob);
    const name = enc.encode(e.name);
    if (offset + 30 + name.length + blob.size > LIMIT) throw new Error('Project is too big to save (over 4 GB).');

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, blob.size, true);
    local.setUint32(22, blob.size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(local.buffer, name, blob);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true); // version made by
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, blob.size, true);
    cd.setUint32(24, blob.size, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    const entry = new Uint8Array(46 + name.length);
    entry.set(new Uint8Array(cd.buffer), 0);
    entry.set(name, 46);
    central.push(entry);

    offset += 30 + name.length + blob.size;
  }

  const cdSize = central.reduce((n, c) => n + c.length, 0);
  if (entries.length > 0xffff || offset + cdSize > LIMIT) throw new Error('Project is too big to save.');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  onProgress?.(entries.length, entries.length);
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer], { type: 'application/zip' });
}

// --- reading --------------------------------------------------------------------------

interface EntryInfo {
  name: string;
  method: number;
  csize: number;
  headerOffset: number;
}

export interface ZipReader {
  names: string[];
  has(name: string): boolean;
  read(name: string): Promise<Blob>;
}

export async function readZip(file: Blob): Promise<ZipReader> {
  const tailLen = Math.min(file.size, 22 + 0xffff);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('This isn’t a zine project file.');
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  if (cdOffset === LIMIT || count === 0xffff) throw new Error('This file uses zip features that aren’t supported (zip64).');

  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const entries = new Map<string, EntryInfo>();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('The project file looks damaged.');
    const method = cd.getUint16(p + 10, true);
    const csize = cd.getUint32(p + 20, true);
    const nlen = cd.getUint16(p + 28, true);
    const xlen = cd.getUint16(p + 30, true);
    const clen = cd.getUint16(p + 32, true);
    const headerOffset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
    if (!name.endsWith('/')) entries.set(name, { name, method, csize, headerOffset });
    p += 46 + nlen + xlen + clen;
  }

  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    async read(name) {
      const e = entries.get(name);
      if (!e) throw new Error(`Missing ${name} in project file.`);
      const lh = new DataView(await file.slice(e.headerOffset, e.headerOffset + 30).arrayBuffer());
      if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('The project file looks damaged.');
      const start = e.headerOffset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      const raw = file.slice(start, start + e.csize);
      if (e.method === 0) return raw;
      // e.g. a project someone unzipped and re-zipped with Finder
      if (e.method === 8) return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      throw new Error(`Unsupported compression for ${name}.`);
    },
  };
}
