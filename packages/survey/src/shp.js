// Shapefiles: shapes (.shp), their table (.dbf), the grid (.prj) and the letters used (.cpg). Written from Esri's published description of 1998.
import { FileError, LIMIT } from './err.js';
import { Counter } from './geojson.js';
import { fromWkt } from './crs.js';
import { decode } from './text.js';

export const isShp = (b) => b.length >= 100 && new DataView(b.buffer, b.byteOffset).getInt32(0) === 9994;
/** { features, crs } from the parts as bytes. crs is null without a .prj: the file then says nothing about where it lies. */
export function readShp({ shp, dbf, prj, cpg }) {
  if (!shp || !isShp(shp)) throw new FileError('This is not a shapefile.'); const v = new DataView(shp.buffer, shp.byteOffset, shp.byteLength), out = [], c = new Counter(), T = dbf ? readDbf(dbf, cpg && decode(cpg).trim()) : null; let p = 100, skipped = 0;
  for (let i = 0; p + 12 <= shp.length; i++) {
    const len = v.getInt32(p + 4) * 2, s = p + 8, end = s + len; if (len < 4) break; if (end > shp.length) throw new FileError('This shapefile is cut short. Copy it again.'); p = end; const type = v.getInt32(s, true); if (!type) continue; const kind = type % 10, hasZ = type > 10 && type < 20, row = T?.rows[i]; if (T && row === null) continue; const q = row || {};
    const F = (o) => v.getFloat64(o, true), z = (o) => { const h = F(o); return h < -1e37 ? NaN : h; }; const need = (n) => { if (s + n > end) throw new FileError('This shapefile is damaged: a shape breaks off.'); };
    if (kind === 1) { need(hasZ ? 28 : 20); c.put(out, 'p', [F(s + 4), F(s + 12), hasZ ? z(s + 20) : null], q); continue; }
    if (kind === 8) { need(40); const n = v.getInt32(s + 36, true); need(40 + n * 16); for (let k = 0; k < n; k++) c.put(out, 'p', [F(s + 40 + k * 16), F(s + 48 + k * 16), hasZ ? z(s + 40 + n * 16 + 16 + k * 8) : null], q); continue; }
    if (kind !== 3 && kind !== 5) { skipped++; continue; }
    need(44); const np = v.getInt32(s + 36, true), n = v.getInt32(s + 40, true); if (np < 0 || n < 0) throw new FileError('This shapefile is damaged.'); const P = s + 44 + np * 4, Z = P + n * 16 + 16; need(44 + np * 4 + n * 16 + (hasZ ? 16 + n * 8 : 0));
    const parts = []; for (let k = 0; k < np; k++) { const a = v.getInt32(s + 44 + k * 4, true), b = k + 1 < np ? v.getInt32(s + 48 + k * 4, true) : n, l = []; for (let m = Math.max(0, a); m < Math.min(b, n); m++) l.push([F(P + m * 16), F(P + m * 16 + 8), hasZ ? z(Z + m * 8) : null]); parts.push(l); }
    if (kind === 3) { parts.forEach((l) => c.put(out, 'l', l, q)); continue; }
    const turn = (r) => r.reduce((t, a, k) => { const b = r[(k + 1) % r.length]; return t + (a[0] - r[0][0]) * (b[1] - r[0][1]) - (b[0] - r[0][0]) * (a[1] - r[0][1]); }, 0), polys = []; // outer rings run clockwise, holes the other way and after the ring they are in
    for (const r of parts) { if (r.length < 3) continue; if (turn(r) <= 0 || !polys.length) polys.push([r]); else (polys.find((o) => within(r[0], o[0])) || polys.at(-1)).push(r); } polys.forEach((o) => c.put(out, 'a', o, q));
  }
  if (!out.length) throw new FileError(skipped ? 'This shapefile holds 3D surfaces, which Plan cannot show. Save it as points, lines or areas.' : 'There is nothing in this shapefile.'); return { features: out, crs: prj ? fromWkt(decode(prj)) : null, noTable: !dbf };
}
const within = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const PAGES = { 0x57: 'windows-1252', 0x03: 'windows-1252', 0x01: 'windows-1252', 0x02: 'windows-1252', 0xc8: 'windows-1250', 0xc9: 'windows-1251', 0x4e: 'euc-kr', 0x4d: 'gbk', 0x4f: 'big5', 0x13: 'shift_jis' };
function readDbf(b, cpg) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b.length < 33) return null; const n = v.getUint32(4, true), H = v.getUint16(8, true), R = v.getUint16(10, true), page = cpg && /^\d+$/.test(cpg) ? (cpg === '65001' ? 'utf-8' : 'windows-' + cpg) : cpg || PAGES[b[29]] || 'windows-1252', F = []; let o = 1;
  for (let p = 32; p + 32 <= H && b[p] !== 0x0d && F.length < LIMIT.columns; p += 32) { let e = p; while (e < p + 11 && b[e]) e++; F.push({ name: decode(b.subarray(p, e), page).trim(), type: String.fromCharCode(b[p + 11]), at: o, len: b[p + 16] }); o += b[p + 16]; } if (!R || !F.length) return null;
  const rows = []; for (let i = 0; i < n && H + (i + 1) * R <= b.length + 1; i++) { const s = H + i * R; if (b[s] === 0x2a) { rows.push(null); continue; } const q = {}; for (const f of F) { const t = decode(b.subarray(s + f.at, s + f.at + f.len), page).replace(/\0/g, '').trim(); q[f.name] = t === '' || /^\*+$/.test(t) ? null : f.type === 'N' || f.type === 'F' ? (Number.isFinite(Number(t)) ? Number(t) : null) : f.type === 'L' ? /[yt]/i.test(t) : f.type === 'D' && /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : t; } rows.push(q); } return { rows };
}
