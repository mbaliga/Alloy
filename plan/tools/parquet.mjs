// Reads the parts it is asked for out of a GeoParquet file on the web, with nothing to install: the footer, then only the columns and row
// groups that matter. Covers what Overture Maps writes: Thrift compact metadata, zstd, snappy-free pages v1 and v2, dictionaries, delta
// integers, nested columns. Used by the tools here to make the city list and a city pack. Not part of the app.
import zlib from 'node:zlib';

const inflate = { 0: (b) => b, 2: (b) => zlib.gunzipSync(b), 6: (b) => zlib.zstdDecompressSync(b) };
export async function range(url, a, b, tries = 5) {
  for (let i = 0; ; i++) { try { const r = await fetch(url, { headers: { range: a < 0 ? `bytes=${a}` : `bytes=${a}-${b - 1}` } }); if (r.status !== 206) throw new Error(`${r.status} for ${url}`); return Buffer.from(await r.arrayBuffer()); } catch (e) { if (i >= tries) throw e; await new Promise((ok) => setTimeout(ok, 400 * 2 ** i)); } }
}

/** Thrift compact protocol, as plain objects keyed by field number. */
class Thrift {
  constructor(b, p = 0) { this.b = b; this.p = p; }
  varint() { let r = 0, m = 1, c; do { c = this.b[this.p++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; }
  zig() { let r = 0n, s = 0n, c; do { c = this.b[this.p++]; r |= BigInt(c & 127) << s; s += 7n; } while (c & 128); return Number((r >> 1n) ^ -(r & 1n)); }
  value(t) {
    switch (t) {
      case 1: return true; case 2: return false; case 3: return this.b.readInt8(this.p++); case 4: case 5: case 6: return this.zig(); case 7: this.p += 8; return this.b.readDoubleLE(this.p - 8);
      case 8: { const n = this.varint(); this.p += n; return this.b.subarray(this.p - n, this.p); }
      case 9: case 10: { const h = this.b[this.p++], t2 = h & 15; let n = h >> 4; if (n === 15) n = this.varint(); const o = new Array(n); for (let i = 0; i < n; i++) o[i] = t2 < 3 ? this.b[this.p++] === 1 : this.value(t2); return o; }
      case 11: { const n = this.varint(), o = []; if (n) { const k = this.b[this.p++]; for (let i = 0; i < n; i++) o.push([this.value(k >> 4), this.value(k & 15)]); } return o; }
      case 12: return this.struct(); default: throw new Error('thrift type ' + t);
    }
  }
  struct() { const o = {}; let id = 0; for (;;) { const h = this.b[this.p++]; if (!h) return o; const t = h & 15, d = h >> 4; id = d ? id + d : this.zig(); o[id] = this.value(t); } }
}

/** The schema as leaves: { path, type, maxDef, maxRep, defs } where defs says at which definition level each list or map level begins. */
function leaves(schema) {
  const out = []; let i = 1;
  const walk = (n, path, def, rep, reps) => { for (let k = 0; k < n; k++) { const e = schema[i++], kind = e[3] || 0, d = def + (kind ? 1 : 0), r = rep + (kind === 2 ? 1 : 0), p = [...path, String(e[4])], rr = kind === 2 ? [...reps, d] : reps; if (e[5]) walk(e[5], p, d, r, rr); else out.push({ path: p.join('.'), type: e[1], len: e[2], maxDef: d, maxRep: r, reps: rr, text: e[6] === 0 || !!e[10]?.[1] }); } };
  walk(schema[0][5], [], 0, 0, []); return out;
}

export async function openFile(url) {
  const tail = await range(url, -65536), n = tail.readUInt32LE(tail.length - 8); const foot = n + 8 <= tail.length ? tail.subarray(tail.length - 8 - n, tail.length - 8) : (await range(url, -(n + 8))).subarray(0, n);
  const m = new Thrift(foot).struct(), cols = leaves(m[2]);
  return { url, rows: m[3], cols, groups: m[4].map((g) => ({ rows: g[3], chunks: g[1].map((c, i) => { const q = c[3], st = q[12]; return { col: cols[i], codec: q[4], values: q[5], size: q[7], at: q[11] ? Math.min(q[11], q[9]) : q[9], min: st?.[6] || st?.[2], max: st?.[5] || st?.[1] }; }) })) };
}
const statNum = (b, t) => (!b ? null : t === 4 ? b.readFloatLE(0) : t === 5 ? b.readDoubleLE(0) : t === 1 ? b.readInt32LE(0) : null);
/** Row groups that may hold something in [west, south, east, north]. */
export function groupsIn(f, [w, s, e, n]) {
  const at = (g, p, k) => { const c = g.chunks.find((q) => q.col.path === 'bbox.' + p); return statNum(c[k], c.col.type); };
  return f.groups.filter((g) => at(g, 'xmin', 'min') <= e && at(g, 'xmax', 'max') >= w && at(g, 'ymin', 'min') <= n && at(g, 'ymax', 'max') >= s);
}

const bits = (n) => (n ? 32 - Math.clz32(n) : 0);
/** The run-length and bit-packed mix used for levels and dictionary indices. */
function hybrid(b, p, end, width, count) {
  const out = new Int32Array(count); let k = 0; if (!width) return out; const t = { p };
  const vi = () => { let r = 0, m = 1, c; do { c = b[t.p++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
  while (k < count && t.p < end) { const h = vi(); if (h & 1) { let n = (h >> 1) * 8, acc = 0, have = 0; const mask = 2 ** width - 1; for (; n > 0; n--) { while (have < width) { acc += b[t.p++] * 2 ** have; have += 8; } const v = acc % (mask + 1); acc = (acc - v) / (mask + 1); have -= width; if (k < count) out[k++] = v; } } else { let v = 0; for (let i = 0; i < (width + 7) >> 3; i++) v += b[t.p++] * 2 ** (8 * i); const e = Math.min(count, k + (h >> 1)); out.fill(v, k, e); k = e; } }
  return out;
}
/** Delta-packed integers. Gives the values and where the block ends. */
function delta(b, p) {
  const t = new Thrift(b, p), block = t.varint(), minis = t.varint(), total = t.varint(), per = block / minis, out = [t.zig()]; while (out.length < total) { const min = t.zig(), w = b.subarray(t.p, t.p + minis); t.p += minis; for (let m = 0; m < minis && out.length < total; m++) { const width = w[m]; let acc = 0n, have = 0; const mask = (1n << BigInt(width)) - 1n, end = t.p + (per * width) / 8; for (let i = 0; i < per; i++) { while (have < width) { acc |= BigInt(b[t.p++]) << BigInt(have); have += 8; } const v = Number(acc & mask); acc >>= BigInt(width); have -= width; if (out.length < total) out.push(out[out.length - 1] + min + v); } t.p = end; } }
  return { v: out.slice(0, total), p: t.p };
}
function plain(b, p, end, col, n) {
  const o = new Array(n);
  switch (col.type) {
    case 0: for (let i = 0; i < n; i++) o[i] = !!((b[p + (i >> 3)] >> (i & 7)) & 1); break;
    case 1: for (let i = 0; i < n; i++, p += 4) o[i] = b.readInt32LE(p); break; case 2: for (let i = 0; i < n; i++, p += 8) o[i] = Number(b.readBigInt64LE(p)); break;
    case 4: for (let i = 0; i < n; i++, p += 4) o[i] = b.readFloatLE(p); break; case 5: for (let i = 0; i < n; i++, p += 8) o[i] = b.readDoubleLE(p); break;
    case 6: for (let i = 0; i < n; i++) { const l = b.readUInt32LE(p); p += 4; o[i] = b.subarray(p, p + l); p += l; } break; default: throw new Error('column type ' + col.type);
  }
  return o;
}
function values(b, p, end, col, enc, n, dict) {
  if (enc === 0) return plain(b, p, end, col, n); if (enc === 2 || enc === 8) { const ix = hybrid(b, p + 1, end, b[p], n), o = new Array(n); for (let i = 0; i < n; i++) o[i] = dict[ix[i]]; return o; }
  if (enc === 3) { const l = b.readUInt32LE(p); return Array.from(hybrid(b, p + 4, p + 4 + l, 1, n), Boolean); } if (enc === 5) return delta(b, p).v;
  if (enc === 6) { const { v, p: q } = delta(b, p), o = new Array(n); let k = q; for (let i = 0; i < n; i++) { o[i] = b.subarray(k, k + v[i]); k += v[i]; } return o; }
  if (enc === 7) { const pre = delta(b, p), suf = delta(b, pre.p), o = new Array(n); let k = suf.p, last = Buffer.alloc(0); for (let i = 0; i < n; i++) { last = Buffer.concat([last.subarray(0, pre.v[i]), b.subarray(k, k + suf.v[i])]); k += suf.v[i]; o[i] = last; } return o; }
  if (enc === 9) { const w = col.type === 5 || col.type === 2 ? 8 : 4, t = Buffer.alloc(n * w); for (let i = 0; i < n; i++) for (let k = 0; k < w; k++) t[i * w + k] = b[p + k * n + i]; return plain(t, 0, t.length, col, n); }
  throw new Error('encoding ' + enc);
}
/** One column of one row group: a value per row, or for a list column an array (of arrays) per row. Missing is null. */
function column(b, c) {
  const col = c.col, V = [], D = [], Rr = []; let p = 0, dict = null, got = 0;
  while (got < c.values) {
    const t = new Thrift(b, p), h = t.struct(), body = b.subarray(t.p, t.p + h[3]); p = t.p + h[3];
    if (h[1] === 2) { dict = plain(inflate[c.codec](body), 0, 0, col, h[7][1]); continue; }
    let n, def, rep, d, q, enc;
    if (h[1] === 0) { d = inflate[c.codec](body); n = h[5][1]; enc = h[5][2]; q = 0; const lv = (max) => { if (!max) return null; const l = d.readUInt32LE(q), o = hybrid(d, q + 4, q + 4 + l, bits(max), n); q += 4 + l; return o; }; rep = lv(col.maxRep); def = lv(col.maxDef); }
    else if (h[1] === 3) { const e = h[8]; n = e[1]; enc = e[4]; const rl = e[6], dl = e[5]; rep = col.maxRep ? hybrid(body, 0, rl, bits(col.maxRep), n) : null; def = col.maxDef ? hybrid(body, rl, rl + dl, bits(col.maxDef), n) : null; const rest = body.subarray(rl + dl); d = e[7] === false ? rest : inflate[c.codec](rest); q = 0; } else continue;
    let have = n; if (def) { have = 0; for (let i = 0; i < n; i++) if (def[i] === col.maxDef) have++; } const v = have ? values(d, q, d.length, col, enc, have, dict) : []; let k = 0;
    for (let i = 0; i < n; i++) { const e = def ? def[i] : 0; D.push(e); if (rep) Rr.push(rep[i]); V.push(!def || e === col.maxDef ? v[k++] : null); } got += n;
  }
  if (col.text) for (let i = 0; i < V.length; i++) if (V[i]) V[i] = V[i].toString('utf8');
  if (!col.maxRep) return V; const rows = [];
  for (let i = 0; i < V.length; i++) { const r = Rr[i]; if (!r) rows.push(D[i] >= col.reps[0] ? [] : D[i] === col.reps[0] - 1 ? [] : null); if (D[i] < col.reps[0]) continue; let a = rows[rows.length - 1]; for (let L = 1; L < col.maxRep; L++) { if (r <= L - 1 || !a.length) { a.push([]); } a = a[a.length - 1]; if (D[i] < col.reps[L]) { a = null; break; } } if (a) a.push(V[i]); }
  return rows;
}
/** Reads the named columns of a row group: { path: [value per row] }. */
export async function read(f, g, paths) {
  const out = {}; await Promise.all(g.chunks.filter((c) => paths.includes(c.col.path)).map(async (c) => { out[c.col.path] = column(await range(f.url, c.at, c.at + c.size), c); })); const miss = paths.filter((p) => !out[p]); if (miss.length) throw new Error('no column ' + miss.join()); return out;
}

/** Well-known binary to { type, c } with GeoJSON-style coordinates. */
export function wkb(b) {
  let p = 0; const one = () => { const le = b[p++] === 1, u = () => { p += 4; return le ? b.readUInt32LE(p - 4) : b.readUInt32BE(p - 4); }, f = () => { p += 8; return le ? b.readDoubleLE(p - 8) : b.readDoubleBE(p - 8); }; const t = u() % 1000, pt = () => [f(), f()], list = (g) => { const n = u(), o = new Array(n); for (let i = 0; i < n; i++) o[i] = g(); return o; }; return { type: t, c: t === 1 ? pt() : t === 2 ? list(pt) : t === 3 ? list(() => list(pt)) : list(() => one().c) }; };
  return one();
}
export const RELEASE = '2026-12-16.0', BUCKET = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com';
/** The files of one Overture type. */
export async function files(theme, type, release = RELEASE) {
  const t = await (await fetch(`${BUCKET}/?list-type=2&max-keys=1000&prefix=${encodeURIComponent(`release/${release}/theme=${theme}/type=${type}/`)}`)).text(); return [...t.matchAll(/<Key>([^<]+\.parquet)<\/Key>/g)].map((m) => `${BUCKET}/${m[1].split('/').map(encodeURIComponent).join('/')}`);
}
/** Work on a list, a few at a time. */
export async function pool(list, n, fn) { const out = new Array(list.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } })); return out; }
