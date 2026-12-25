// Reads the lines of a DXF drawing (ASCII, R12 to 2018) so it can be traced: lines, polylines with bulges, arcs, circles, ellipses, splines and
// blocks, by layer. Hatches and dimensions' own geometry are left out. Pure; nothing in the file is run or loaded.
// Moved here from Alloy Build on 25 Dec 2026, which still reads its underlays with it. With { survey: true } it also keeps heights, points,
// the corners of surfaces and the text, which is what a surveyor's drawing carries.

import { FileError } from './err.js';

const MM = { 0: null, 1: 25.4, 2: 304.8, 3: 1609344, 4: 1, 5: 10, 6: 1000, 8: 2.54e-5, 9: 0.0254, 10: 914.4, 14: 100, 15: 1e4, 16: 1e5, 21: (1200 / 3937) * 1000 }, MAX = 200000;
export class DxfError extends FileError {}
const add = (a, b) => [a[0] + b[0], a[1] + b[1]], rot = (p, deg) => { const r = (deg * Math.PI) / 180; return [p[0] * Math.cos(r) - p[1] * Math.sin(r), p[0] * Math.sin(r) + p[1] * Math.cos(r)]; };

/**
 * Returns { layers: [{ name, on, lines: [[x, y], ...][] }], unit (mm per drawing unit, or null when the file does not say), box, skipped }.
 * With survey: corners are [x, y, z] where the drawing has a height, and there are points: [{ layer, p }] and texts: [{ layer, p, text }].
 */
export function readDxf(text, { survey = false } = {}) {
  if (/^AutoCAD Binary DXF/.test(text)) throw new DxfError('This is a binary DXF. Save it as an ASCII DXF first');
  if (/^AC10\d\d/.test(text)) throw new DxfError('This is a DWG file. Save it as DXF first');
  const raw = text.split(/\r\n|\r|\n/), g = []; for (let i = 0; i + 1 < raw.length; i += 2) { const c = Number(raw[i]); if (!Number.isInteger(c)) { if (raw[i].trim() === '') { i--; continue; } throw new DxfError('This file is not a DXF drawing'); } g.push([c, raw[i + 1].trim()]); if (raw[i + 1].trim() === 'EOF') break; }
  let i = 0, unit = null; const layers = new Map(), blocks = new Map(), ents = [], skipped = {}, points = [], texts = []; let heights = false;
  const recs = (end) => { const out = []; while (i < g.length && !(g[i][0] === 0 && end.includes(g[i][1]))) { if (g[i][0] !== 0) { i++; continue; } const r = { t: g[i][1], c: [] }; i++; while (i < g.length && g[i][0] !== 0) r.c.push(g[i++]); out.push(r); } return out; };
  while (i < g.length) {
    if (!(g[i][0] === 0 && g[i][1] === 'SECTION')) { i++; continue; } i++; const name = g[i]?.[1]; i++;
    if (name === 'HEADER') { while (i < g.length && g[i][0] !== 0) { if (g[i][0] === 9 && g[i][1] === '$INSUNITS') { const v = Number(g[i + 1]?.[1]); unit = MM[v] ?? null; } i++; } }
    else if (name === 'TABLES') { for (const r of recs(['ENDSEC'])) if (r.t === 'LAYER') { const n = get(r, 2), f = Number(get(r, 70) || 0), col = Number(get(r, 62) || 7); if (n) layers.set(n, { name: n, on: !(f & 1) && col >= 0, lines: [] }); } }
    else if (name === 'BLOCKS') { let b = null; for (const r of recs(['ENDSEC'])) { if (r.t === 'BLOCK') { b = { base: [num(r, 10), num(r, 20)], e: [] }; blocks.set(get(r, 2), b); } else if (r.t === 'ENDBLK') b = null; else b?.e.push(r); } }
    else if (name === 'ENTITIES') ents.push(...recs(['ENDSEC'])); else recs(['ENDSEC']);
  }
  let count = 0; const box = { min: [Infinity, Infinity], max: [-Infinity, -Infinity] };
  /** z: one height for the whole line, or one for each corner. dz is what the blocks above it add. */
  const put = (layer, pts, T, z = null, dz = 0) => { if (pts.length < 2) return; if ((count += pts.length) > MAX * 4) throw new DxfError('This drawing has too many lines to trace here. Save only the plan you need'); const q = pts.map(T); if (survey && z != null) { q.forEach((p, i) => { const h = (Array.isArray(z) ? z[i] : z) + dz; p[2] = Number.isFinite(h) ? h : 0; if (h) heights = true; }); } for (const p of q) { if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return; for (const k of [0, 1]) { box.min[k] = Math.min(box.min[k], p[k]); box.max[k] = Math.max(box.max[k], p[k]); } } if (!layers.has(layer)) layers.set(layer, { name: layer, on: true, lines: [] }); layers.get(layer).lines.push(q); };
  const spot = (layer, p, T, z, dz) => { const q = T(p); if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || points.length > MAX) return; const h = z + dz; if (h) heights = true; points.push({ layer, p: [q[0], q[1], Number.isFinite(h) ? h : 0] }); };
  const walk = (list, T, over, depth, dz = 0) => {
    for (let k = 0; k < list.length; k++) {
      const r = list[k], own = get(r, 8) || '0', L = own === '0' && over ? over : own, flip = num(r, 230, 1) < 0 ? -1 : 1, Z = (p) => T([p[0] * flip, p[1]]), z30 = num(r, 30); if (Number(get(r, 60) || 0) === 1 || Number(get(r, 67) || 0) === 1) { if (r.t === 'POLYLINE') while (list[k + 1] && list[k + 1].t !== 'SEQEND') k++; continue; }
      switch (r.t) {
        case 'LINE': put(L, [[num(r, 10), num(r, 20)], [num(r, 11), num(r, 21)]], T, [z30, num(r, 31)], dz); break;
        case 'LWPOLYLINE': { const v = []; for (const [c, x] of r.c) { if (c === 10) v.push([Number(x), 0, 0]); else if (c === 20 && v.length) v.at(-1)[1] = Number(x); else if (c === 42 && v.length) v.at(-1)[2] = Number(x); } put(L, bulged(v, Number(get(r, 70) || 0) & 1), Z, num(r, 38), dz); break; }
        case 'POLYLINE': { const f = Number(get(r, 70) || 0), v = [], hs = []; while (list[k + 1] && list[k + 1].t === 'VERTEX') { const q = list[++k]; if (!(Number(get(q, 70) || 0) & 16)) { v.push([num(q, 10), num(q, 20), num(q, 42)]); hs.push(num(q, 30)); } } if (f & 80) { if (survey) v.forEach((p, i) => { if (p[0] || p[1]) spot(L, p, Z, hs[i], dz); }); else skipped.mesh = (skipped.mesh || 0) + 1; break; } put(L, bulged(v, f & 1), Z, f & 8 ? (f & 1 ? [...hs, hs[0]] : hs) : z30, dz); break; }
        case 'ARC': { let a = num(r, 50), b = num(r, 51); if (b <= a) b += 360; put(L, round([num(r, 10), num(r, 20)], num(r, 40), a, b), Z, z30, dz); break; }
        case 'CIRCLE': put(L, round([num(r, 10), num(r, 20)], num(r, 40), 0, 360), Z, z30, dz); break;
        case 'ELLIPSE': { const c = [num(r, 10), num(r, 20)], m = [num(r, 11), num(r, 21)], q = num(r, 40, 1), a = num(r, 41), b = num(r, 42, 2 * Math.PI), e = b <= a ? b + 2 * Math.PI : b, n = Math.max(8, Math.ceil((e - a) * 8)); put(L, Array.from({ length: n + 1 }, (_, j) => { const t = a + (e - a) * j / n; return [c[0] + m[0] * Math.cos(t) - m[1] * q * Math.sin(t), c[1] + m[1] * Math.cos(t) + m[0] * q * Math.sin(t)]; }), Z, z30, dz); break; }
        case 'SPLINE': put(L, spline(r), T, z30, dz); break;
        case 'POINT': if (survey) spot(L, [num(r, 10), num(r, 20)], T, z30, dz); break;
        case 'TEXT': case 'MTEXT': case 'ATTRIB': if (survey) { const s = said(r); if (s && texts.length < MAX) { const q = T([num(r, 10), num(r, 20)]); if (q.every(Number.isFinite)) texts.push({ layer: L, p: [q[0], q[1], z30 + dz], text: s }); } } else skipped.text = (skipped.text || 0) + 1; break;
        case '3DFACE': if (survey) for (const k of [0, 1, 2, 3]) if (get(r, 10 + k) != null) spot(L, [num(r, 10 + k), num(r, 20 + k)], T, num(r, 30 + k), dz); break;
        case 'SOLID': case 'TRACE': break;
        case 'INSERT': case 'DIMENSION': {
          if (r.t === 'DIMENSION') { skipped.dimensions = (skipped.dimensions || 0) + 1; break; } const b = blocks.get(get(r, 2)); if (!b || depth > 8) break; const at = [num(r, 10), num(r, 20)], sx = num(r, 41, 1), sy = num(r, 42, 1), a = num(r, 50), nc = Math.min(200, Math.max(1, num(r, 70, 1))), nr = Math.min(200, Math.max(1, num(r, 71, 1))), dc = num(r, 44), dr = num(r, 45);
          for (let m = 0; m < nc; m++) for (let n = 0; n < nr; n++) walk(b.e, (p) => Z(add(at, rot([(p[0] - b.base[0]) * sx + m * dc, (p[1] - b.base[1]) * sy + n * dr], a))), L, depth + 1, dz + z30); break; }
        default: { const w = { ATTDEF: 'text', HATCH: 'hatches', LEADER: 'dimensions', MULTILEADER: 'dimensions' }[r.t] || (['SEQEND', 'VERTEX', 'VIEWPORT'].includes(r.t) ? null : 'other'); if (w) skipped[w] = (skipped[w] || 0) + 1; }
      }
    }
  };
  walk(ents, (p) => p, null, 0); if (!count && !points.length && !texts.length) throw new DxfError(survey ? 'There is nothing Plan can read in this DXF' : 'There are no lines to trace in this DXF');
  if (survey) for (const { p } of [...points, ...(count ? [] : texts)]) for (const k of [0, 1]) { box.min[k] = Math.min(box.min[k], p[k]); box.max[k] = Math.max(box.max[k], p[k]); }
  return { layers: [...layers.values()].filter((l) => l.lines.length).sort((a, b) => b.lines.length - a.lines.length), unit, box, skipped, ...(survey ? { points, texts, heights } : {}) };
}
/** The words of a text without its formatting codes. */
const said = (r) => { const s = r.c.filter((x) => x[0] === 3).map((x) => x[1]).join('') + (get(r, 1) || ''); return s.replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '').replace(/%%[cdpCDP]/g, (m) => ({ c: 'Ø', d: '°', p: '±' })[m[2].toLowerCase()]).trim().slice(0, 200); };
const get = (r, c) => r.c.find((x) => x[0] === c)?.[1], num = (r, c, d = 0) => { const v = Number(get(r, c)); return get(r, c) == null || !Number.isFinite(v) ? d : v; };
const round = (c, r, a, b) => { const n = Math.max(4, Math.ceil((b - a) / 7.5)); return Array.from({ length: n + 1 }, (_, i) => { const t = (a + (b - a) * i / n) * Math.PI / 180; return [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]; }); };
function bulged(v, closed) { // a bulge is the tangent of a quarter of the arc's angle, positive to the left turn
  const out = [], n = v.length; if (!n) return out; for (let i = 0; i < n - (closed ? 0 : 1); i++) { const p = v[i], q = v[(i + 1) % n], b = p[2]; out.push([p[0], p[1]]); if (!b || Math.abs(b) < 1e-6) continue; const L = Math.hypot(q[0] - p[0], q[1] - p[1]), th = 4 * Math.atan(b), k = (1 - b * b) / (4 * b), c = [(p[0] + q[0]) / 2 - (q[1] - p[1]) * k, (p[1] + q[1]) / 2 + (q[0] - p[0]) * k], a = Math.atan2(p[1] - c[1], p[0] - c[0]), r = Math.hypot(p[0] - c[0], p[1] - c[1]), m = Math.max(2, Math.ceil(Math.abs(th) / 0.13)); if (L) for (let j = 1; j < m; j++) out.push([c[0] + r * Math.cos(a + th * j / m), c[1] + r * Math.sin(a + th * j / m)]); }
  out.push(closed ? [v[0][0], v[0][1]] : [v[n - 1][0], v[n - 1][1]]); return out;
}
function spline(r) { // de Boor on the control points; the fit points joined up when there are no others
  const K = r.c.filter((x) => x[0] === 40).map((x) => Number(x[1])), P = [], F = [], W = r.c.filter((x) => x[0] === 41).map((x) => Number(x[1])); for (const [c, x] of r.c) { if (c === 10) P.push([Number(x), 0]); if (c === 20 && P.length) P.at(-1)[1] = Number(x); if (c === 11) F.push([Number(x), 0]); if (c === 21 && F.length) F.at(-1)[1] = Number(x); }
  const p = num(r, 71, 3), n = P.length; if (n <= p || K.length !== n + p + 1) return F.length ? F : P; const lo = K[p], hi = K[n], m = Math.min(200, Math.max(12, n * 6)), out = [];
  for (let s = 0; s <= m; s++) { const t = s === m ? hi : lo + (hi - lo) * s / m; let k = p; while (k < n - 1 && t >= K[k + 1]) k++; const d = Array.from({ length: p + 1 }, (_, j) => { const q = P[j + k - p], w = W[j + k - p] || 1; return [q[0] * w, q[1] * w, w]; }); for (let a = 1; a <= p; a++) for (let j = p; j >= a; j--) { const den = K[j + 1 + k - a] - K[j + k - p], f = den ? (t - K[j + k - p]) / den : 0; d[j] = d[j].map((v, c) => (1 - f) * d[j - 1][c] + f * v); } out.push([d[p][0] / d[p][2], d[p][1] / d[p][2]]); }
  return out;
}
/** The corners and crossings a tracing pointer can snap to, on the layers that are shown, already placed in the building. Fast lookup by cell. */
export function tracer(lines, cell = 1000) {
  const pts = new Map(), segs = new Map(), key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell), put = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  for (const l of lines) for (let i = 0; i < l.length; i++) { if (i === 0 || i === l.length - 1 || l.length < 12) put(pts, key(...l[i]), l[i]); if (!i) continue; const a = l[i - 1], b = l[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.min(400, Math.ceil(L / cell * 2)); let last = ''; for (let s = 0; s <= n; s++) { const k = key(a[0] + (b[0] - a[0]) * s / (n || 1), a[1] + (b[1] - a[1]) * s / (n || 1)); if (k !== last) { put(segs, k, [a, b]); last = k; } } }
  const around = (m, p, r) => { const out = [], n = Math.min(4, Math.ceil(r / cell)), x = Math.floor(p[0] / cell), y = Math.floor(p[1] / cell); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) out.push(...(m.get((x + i) + ',' + (y + j)) || [])); return out; };
  return { points: (p, r) => around(pts, p, r), segments: (p, r) => [...new Set(around(segs, p, r))] };
}
