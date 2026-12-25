// A small reader for height files in GeoTIFF: strips or tiles, plain, LZW or deflate, predictors 1 to 3, whole and decimal numbers, 8 to 64 bits.
// It reads through `get(from, to)`, so a file on a server can be read a piece at a time and only the part that is needed is fetched.
const TYPES = { 1: [1, 'getUint8'], 2: [1, 'getUint8'], 3: [2, 'getUint16'], 4: [4, 'getUint32'], 6: [1, 'getInt8'], 7: [1, 'getUint8'], 8: [2, 'getInt16'], 9: [4, 'getInt32'], 11: [4, 'getFloat32'], 12: [8, 'getFloat64'], 16: [8, 'big'] };
export class TiffError extends Error {}
const fail = (m) => { throw new TiffError(m); };

/** Unpacks zlib data with what every browser and Node already have. */
export async function inflate(u) { const s = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate')); return new Uint8Array(await new Response(s).arrayBuffer()); }
function lzw(u, most) {
  const out = new Uint8Array(most); let o = 0, bits = 0, held = 0, p = 0, w = 9, prev = null, n = 258; const from = new Int32Array(4097), size = new Int32Array(4097); // each word is a piece of the output already written
  for (;;) { while (bits < w && p < u.length) { held = ((held << 8) | u[p++]) >>> 0; bits += 8; } if (bits < w) break; const c = (held >>> (bits - w)) & ((1 << w) - 1); bits -= w; held &= (1 << bits) - 1; if (c === 257) break; if (c === 256) { w = 9; n = 258; prev = null; continue; }
    const at = o; if (c < 256) out[o++] = c; else if (c < n) for (let i = 0; i < size[c] && o < most; i++) out[o++] = out[from[c] + i]; else if (prev) { for (let i = 0; i < prev[1] && o < most; i++) out[o++] = out[prev[0] + i]; if (o < most) out[o++] = out[prev[0]]; } else fail('The file is damaged.');
    if (prev && n < 4096) { from[n] = prev[0]; size[n] = prev[1] + 1; n++; } prev = [at, o - at]; w = n >= 2047 ? 12 : n >= 1023 ? 11 : n >= 511 ? 10 : 9; if (o >= most) break; }
  return out.subarray(0, o);
}

/** Opens a file. get: (from, to) => Promise<ArrayBuffer>, `to` not included. Returns the images in it, the largest first. */
export async function openTiff(get, first = 32768) {
  let buf = await get(0, first), base = 0, v = new DataView(buf); const mark = v.byteLength > 8 ? v.getUint16(0) : 0, le = mark === 0x4949; if (!le && mark !== 0x4d4d) fail('This is not a TIFF file.'); const ver = v.getUint16(2, le); if (ver === 43) fail('This is a BigTIFF. Save it as a plain GeoTIFF.'); if (ver !== 42) fail('This is not a TIFF file.');
  const need = async (at, n) => { if (at >= base && at + n <= base + buf.byteLength) return; const b = await get(at, at + Math.max(n, 16384)); if (b.byteLength < n) fail('The file ends too soon.'); buf = b; base = at; v = new DataView(buf); };
  const images = []; let at = v.getUint32(4, le);
  while (at && images.length < 24) {
    await need(at, 2); const n = v.getUint16(at - base, le); await need(at, 2 + n * 12 + 4); const raw = []; for (let i = 0; i < n; i++) { const p = at - base + 2 + i * 12; raw.push([v.getUint16(p, le), v.getUint16(p + 2, le), v.getUint32(p + 4, le), at + 2 + i * 12 + 8]); } const next = v.getUint32(at - base + 2 + n * 12, le), T = {};
    for (const [tag, type, count, where] of raw) { const t = TYPES[type]; if (!t || t[1] === 'big' || count > 4e6) continue; let p = where; if (t[0] * count > 4) { await need(where, 4); p = v.getUint32(where - base, le); } await need(p, t[0] * count); const l = []; for (let i = 0; i < count; i++) l.push(v[t[1]](p - base + i * t[0], le)); T[tag] = type === 2 ? String.fromCharCode(...l).replace(/\0+$/, '') : l; }
    images.push(T); at = next;
  }
  return images.map((T) => image(T, get, le)).filter(Boolean).sort((a, b) => b.width - a.width);
}
function image(T, get, le) {
  const one = (t, d) => T[t]?.[0] ?? d, width = one(256), height = one(257), bits = one(258, 1), fmt = one(339, 1), comp = one(259, 1), pred = one(317, 1), per = one(277, 1), planar = one(284, 1), tiled = !!T[322], tw = tiled ? one(322) : width, th = tiled ? one(323) : one(278, height), offs = T[324] || T[273], lens = T[325] || T[279]; if (!width || !height || !offs || !lens) return null;
  const across = Math.ceil(width / tw), nodata = T[42113] != null ? Number(T[42113]) : null, keys = {}; const G = T[34735]; if (G) for (let i = 4; i + 3 < G.length; i += 4) keys[G[i]] = G[i + 1] === 0 ? G[i + 3] : G[i + 1] === 34736 ? T[34736]?.[G[i + 3]] : null; const epsg = [keys[3072], keys[2048]].find((k) => k && k !== 32767) || null;
  const s = T[33550], q = T[33922], m = T[34264], half = keys[1025] === 2 ? 0 : 0.5; /** The file's own coordinates of the middle of a pixel, as [x0, dx, y0, dy]. */ let place = null; if (s && q) place = [q[3] + (half - q[0]) * s[0], s[0], q[4] - (half - q[1]) * s[1], -s[1]]; else if (m && !m[1] && !m[4]) place = [m[3] + half * m[0], m[0], m[7] + half * m[5], m[5]];
  const kept = new Map(), cell = async (k) => {
    if (kept.has(k)) return kept.get(k); const job = (async () => {
      if (!lens[k]) return null; const raw = new Uint8Array(await get(offs[k], offs[k] + lens[k])), most = (tw * th * per * bits) / 8; if (![8, 16, 32, 64].includes(bits)) fail(`Heights of ${bits} bits cannot be read.`); if (per > 1 && planar !== 1) fail('The colours of this file are kept apart, which cannot be read.');
      let u; if (comp === 1) u = raw.slice(); else if (comp === 5) u = lzw(raw, most); else if (comp === 8 || comp === 32946) u = await inflate(raw); else fail(`This file is packed in a way that cannot be read (TIFF compression ${comp}).`);
      const B = bits / 8, row = tw * per * B, rows = Math.floor(u.length / row); if (pred === 3) { const line = new Uint8Array(row); for (let y = 0; y < rows; y++) { const o = y * row; for (let i = per; i < row; i++) u[o + i] = (u[o + i] + u[o + i - per]) & 255; line.set(u.subarray(o, o + row)); const w = tw * per; for (let i = 0; i < w; i++) for (let b = 0; b < B; b++) u[o + i * B + (le ? B - 1 - b : b)] = line[b * w + i]; } }
      if (pred === 2 && fmt === 3) { if (bits !== 32) fail('The numbers in this file cannot be read.'); const w = new DataView(u.buffer, u.byteOffset, u.byteLength); for (let y = 0; y < rows; y++) for (let x = per; x < tw * per; x++) { const i = y * row + x * 4; w.setUint32(i, (w.getUint32(i, le) + w.getUint32(i - per * 4, le)) >>> 0, le); } } // decimal numbers are differenced as if they were whole ones
      const d = new DataView(u.buffer, u.byteOffset, u.byteLength), name = fmt === 3 ? { 32: 'getFloat32', 64: 'getFloat64' }[bits] : `get${fmt === 2 ? 'Int' : 'Uint'}${bits}`; if (!name || !d[name] || bits === 64 && fmt !== 3) fail('The numbers in this file cannot be read.'); const out = new Float64Array(tw * rows * per);
      const span = 2 ** bits, wrap = (x) => { x = ((x % span) + span) % span; return fmt === 2 && x >= span / 2 ? x - span : x; }; for (let y = 0; y < rows; y++) for (let b = 0; b < per; b++) { let run = 0; for (let x = 0; x < tw; x++) { const i = (y * tw + x) * per + b; let z = d[name](i * B, le); if (pred === 2 && fmt !== 3) z = run = x ? wrap(run + z) : z; out[i] = z; } }
      return out;
    })(); kept.set(k, job); return job;
  };
  /** Heights of the pixels from column c0 to c1 and row r0 to r1 (ends included), row by row from the top, NaN where there is none. */
  async function read(c0 = 0, r0 = 0, c1 = width - 1, r1 = height - 1, { band = 0, most = 12000 } = {}) {
    c0 = Math.max(0, c0); r0 = Math.max(0, r0); c1 = Math.min(width - 1, c1); r1 = Math.min(height - 1, r1); const w = c1 - c0 + 1, h = r1 - r0 + 1; if (w < 1 || h < 1) fail('That part is outside the file.'); if (w * h > 1.6e7) fail('That is too many heights at once.'); const z = new Float32Array(w * h).fill(NaN), jobs = [];
    for (let j = Math.floor(r0 / th); j <= Math.floor(r1 / th); j++) for (let i = Math.floor(c0 / tw); i <= Math.floor(c1 / tw); i++) jobs.push(cell(j * across + i).then((t) => { if (!t) return; for (let y = Math.max(r0, j * th); y <= Math.min(r1, j * th + th - 1); y++) for (let x = Math.max(c0, i * tw); x <= Math.min(c1, i * tw + tw - 1); x++) { const q = t[((y - j * th) * tw + x - i * tw) * per + band]; if (q !== undefined && q !== nodata && Number.isFinite(q) && Math.abs(q) < most) z[(y - r0) * w + x - c0] = q; } })); await Promise.all(jobs); return { width: w, height: h, c0, r0, z };
  }
  /** What a picture or a file of several measurements needs besides: how many bands, what they mean, and the packed tiles themselves. */
  const raw = async (k) => (lens[k] ? new Uint8Array(await get(offs[k], offs[k] + lens[k])) : null);
  return { width, height, epsg, place, nodata, read, bands: per, bits, whole: fmt !== 3, colours: one(262), part: one(254, 0), palette: T[320] || null, names: String(T[42112] || ''), citation: String(T[34737] || ''), packing: comp, tables: T[347] ? Uint8Array.from(T[347]) : null, tiles: { across, tw, th, count: offs.length }, raw, forget: () => kept.clear() };
}
export const fromBuffer = (b) => async (from, to) => b.slice(from, Math.min(to, b.byteLength));
