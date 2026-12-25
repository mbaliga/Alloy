// A small ZIP reader for KMZ, XLSX and zipped shapefiles. Names come from the file's directory; nothing is written anywhere, so a name with
// ".." in it is only a name. What comes out is counted as it is unpacked, and it stops at a limit whatever sizes the file claims.
import { FileError, LIMIT } from './err.js';
import { decode } from './text.js';

export const isZip = (b) => b.length > 21 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);
/** { names, has(name), get(name) -> Promise<Uint8Array> }. Folders and macOS's own files are left out. */
export function openZip(b, limit = LIMIT.out) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), bad = (m = 'This ZIP file is damaged or incomplete.') => { throw new FileError(m); }; let e = b.length - 22; const stop = Math.max(0, e - 65536); while (e >= stop && v.getUint32(e, true) !== 0x06054b50) e--; if (e < stop) bad();
  const n = v.getUint16(e + 10, true), at = v.getUint32(e + 16, true), files = new Map(); if (n === 0xffff || at === 0xffffffff) bad('This ZIP file is too large. Take out the files you need first.'); if (n > 5000) bad('This ZIP file holds more than 5,000 files. Take out the ones you need first.');
  for (let i = 0, p = at; i < n; i++) { if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) bad(); const flag = v.getUint16(p + 8, true), how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), skip = nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true), off = v.getUint32(p + 42, true), name = decode(b.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/'); p += 46 + skip; if (name.endsWith('/') || /(^|\/)(__MACOSX\/|\._|\.DS_Store)/.test(name)) continue; files.set(name, { flag, how, size, off }); }
  let out = 0; const kept = new Map();
  return {
    names: [...files.keys()], has: (k) => files.has(k),
    async get(name) {
      if (kept.has(name)) return kept.get(name); const f = files.get(name); if (!f) bad(`"${name}" is missing from the ZIP file.`); if (f.flag & 1) bad('This ZIP file has a password. Open it on your device and save it without one.'); if (f.off + 30 > b.length || v.getUint32(f.off, true) !== 0x04034b50) bad();
      const s = f.off + 30 + v.getUint16(f.off + 26, true) + v.getUint16(f.off + 28, true), raw = b.subarray(s, s + f.size); if (raw.length < f.size) bad(); let r;
      if (f.how === 0) { r = raw; out += r.length; } else if (f.how === 8) { r = await inflate(raw, 'deflate-raw', limit - out); out += r.length; } else bad('This ZIP file was packed in a way Plan cannot open. Pack it again as a plain ZIP.'); if (out > limit) bad('What is inside this ZIP file is too big to open.'); kept.set(name, r); return r;
    },
  };
}
/** Unpacks with the browser's own decompressor, piece by piece, so a small file that swells to gigabytes is dropped at the limit. */
export async function inflate(raw, how = 'deflate', limit = LIMIT.out) {
  const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream(how)).getReader(), parts = []; let n = 0;
  try { for (;;) { const { value, done } = await r.read(); if (done) break; n += value.length; if (n > limit) { r.cancel().catch(() => {}); throw new FileError('What is inside this file is too big to open.'); } parts.push(value); } } catch (e) { if (e instanceof FileError) throw e; throw new FileError('This file is damaged: a part of it does not unpack.'); }
  if (parts.length === 1) return parts[0]; const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o;
}
