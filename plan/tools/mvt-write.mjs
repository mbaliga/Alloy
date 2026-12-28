// Writes vector map tiles in the layers that OpenStreetMap tile servers use (the OpenMapTiles names), so that a city pack is drawn by
// the same code as the live map. Lines and areas are cut to the tile and thinned to what can be seen at its zoom.
const EXT = 4096, BUF = 96, enc = new TextEncoder();
class Out { constructor() { this.a = []; } int(n) { while (n > 127) { this.a.push((n % 128) | 128); n = Math.floor(n / 128); } this.a.push(n); } key(f, w) { this.int(f * 8 + w); } bytes(f, b) { this.key(f, 2); this.int(b.length); for (const x of b) this.a.push(x); } text(f, s) { this.bytes(f, enc.encode(s)); } num(f, n) { this.key(f, 0); this.int(n); } }
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
export const lonX = (lon, z) => ((lon + 180) / 360) * 2 ** z, latY = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };

function thin(p, tol) {
  if (p.length < 3) return p; const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let m = 0, k = -1; const [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, L = dx * dx + dy * dy; for (let i = a + 1; i < b; i++) { let u = L ? ((p[i][0] - ax) * dx + (p[i][1] - ay) * dy) / L : 0; u = Math.max(0, Math.min(1, u)); const d = (p[i][0] - ax - u * dx) ** 2 + (p[i][1] - ay - u * dy) ** 2; if (d > m) { m = d; k = i; } } if (m > tol * tol) { keep[k] = 1; st.push([a, k], [k, b]); } }
  return p.filter((_, i) => keep[i]);
}
const LO = -BUF, HI = EXT + BUF, SIDES = [[0, LO, 1], [0, HI, -1], [1, LO, 1], [1, HI, -1]];
function cutLine(p) {
  const out = []; let run = null;
  for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i]; let t0 = 0, t1 = 1; for (const [k, v, s] of SIDES) { const d = (b[k] - a[k]) * s, q = (v - a[k]) * s; if (!d) { if (q > 0) { t0 = 2; break; } } else if (d > 0) t0 = Math.max(t0, q / d); else t1 = Math.min(t1, q / d); } if (t0 > t1) { run = null; continue; } const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; if (!run || t0 > 0) out.push(run = [at(t0)]); run.push(at(t1)); if (t1 < 1) run = null; }
  return out;
}
function cutRing(r) { let p = r; for (const [k, v, s] of SIDES) { const o = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], ia = (a[k] - v) * s >= 0, ib = (b[k] - v) * s >= 0; if (ia) o.push(a); if (ia !== ib) { const t = (v - a[k]) / (b[k] - a[k]); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } p = o; if (p.length < 3) return []; } return p; }
const area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

/** One tile. features: [{ layer, type: 1|2|3, tags, c }] with c in degrees: a point, a line, or rings. */
export function writeTile(z, x, y, features) {
  const L = new Map(), at = ([lon, lat]) => [(lonX(lon, z) - x) * EXT, (latY(lat, z) - y) * EXT];
  for (const f of features) {
    let g = []; if (f.type === 1) { const p = at(f.c); if (p[0] >= 0 && p[0] < EXT && p[1] >= 0 && p[1] < EXT) g = [[p]]; } else if (f.type === 2) g = cutLine(f.c.map(at)).map((l) => thin(l, 5)); else g = f.c.map((r) => thin(cutRing(r.map(at)), 5)).filter((r) => r.length > 2 && Math.abs(area(r)) > 160);
    const o = new Out(); let cx = 0, cy = 0, any = false; const pt = (p) => { o.int(zig(p[0] - cx)); o.int(zig(p[1] - cy)); [cx, cy] = p; };
    g.forEach((r, i) => { let q = r.map((p) => p.map(Math.round)).filter((p, k, a) => !k || p[0] !== a[k - 1][0] || p[1] !== a[k - 1][1]); if (f.type === 3) { if (q.length > 1 && q[0].join() === q.at(-1).join()) q.pop(); if (q.length < 3) return; if (area(q) > 0 !== (i === 0)) q.reverse(); } else if (f.type === 2 && q.length < 2) return; any = true; o.int(9); pt(q[0]); if (f.type === 1) return; o.int((q.length - 1) * 8 + 2); for (let k = 1; k < q.length; k++) pt(q[k]); if (f.type === 3) o.int(15); }); if (!any) continue;
    let l = L.get(f.layer); if (!l) L.set(f.layer, l = { o: new Out(), k: new Map(), v: new Map() }); if (!l.o.a.length) { l.o.num(15, 2); l.o.text(1, f.layer); }
    const tags = new Out(); for (const [k, v] of Object.entries(f.tags)) { if (v === undefined || v === null || v === '') continue; const id = (m, q) => { let n = m.get(q); if (n === undefined) m.set(q, n = m.size); return n; }; tags.int(id(l.k, k)); tags.int(id(l.v, v)); }
    const e = new Out(); e.bytes(2, tags.a); e.num(3, f.type); e.bytes(4, o.a); l.o.bytes(2, e.a);
  }
  const t = new Out(); for (const l of L.values()) { for (const k of l.k.keys()) l.o.text(3, k); for (const v of l.v.keys()) { const q = new Out(); if (typeof v === 'number') q.num(5, v); else q.text(1, v); l.o.bytes(4, q.a); } l.o.num(5, EXT); t.bytes(3, l.o.a); } return Buffer.from(t.a);
}
