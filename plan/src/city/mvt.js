// Vector map tiles (Mapbox Vector Tile 2.1): the few parts of protocol buffers they need, read into { layer: [{ t: type, p: properties, g: rings }] }.
// Points are in tile units, 0 to `extent`, y down.
const utf = new TextDecoder();
class Pb {
  constructor(b, p = 0, end = b.length) { this.b = b; this.p = p; this.end = end; }
  int() { let r = 0, m = 1, c; do { c = this.b[this.p++]; r += (c & 127) * m; m *= 128; } while (c & 128 && this.p < this.end); return r; }
  skip(w) { if (w === 0) this.int(); else if (w === 1) this.p += 8; else if (w === 5) this.p += 4; else if (w === 2) { const n = this.int(); this.p += n; } else throw new Error('This map tile is damaged.'); }
  /** Calls f(field, wire) for each field; f reads it or returns false to pass over it. */
  each(f) { while (this.p < this.end) { const k = this.int(); if (f(k >> 3, k & 7) === false) this.skip(k & 7); } }
  sub() { const n = this.int(), s = new Pb(this.b, this.p, this.p + n); this.p += n; return s; }
  text() { const s = this.sub(); return utf.decode(this.b.subarray(s.p, s.end)); }
}
const zig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);
function value(s) { let v = null; const D = new DataView(s.b.buffer, s.b.byteOffset); s.each((f) => { if (f === 1) v = s.text(); else if (f === 2) { v = D.getFloat32(s.p, true); s.p += 4; } else if (f === 3) { v = D.getFloat64(s.p, true); s.p += 8; } else if (f === 4 || f === 5) v = s.int(); else if (f === 6) v = zig(s.int()); else if (f === 7) v = !!s.int(); else return false; }); return v; }
function shape(s) {
  const out = []; let x = 0, y = 0, ring = null;
  while (s.p < s.end) { const c = s.int(), n = c >> 3; if ((c & 7) === 7) { if (ring?.length) ring.push([...ring[0]]); continue; } for (let i = 0; i < n; i++) { x += zig(s.int()); y += zig(s.int()); if ((c & 7) === 1) out.push(ring = [[x, y]]); else ring.push([x, y]); } }
  return out;
}
/** `want`: the names of the layers to read, the rest are passed over unread. */
export function readTile(buf, want = null) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf), out = {}, s = new Pb(b);
  s.each((f, w) => {
    if (w === 7 || (f === 3 && w !== 2)) throw new Error('This map tile is damaged.'); if (f !== 3) return false; const l = s.sub(), at = l.p; let name = '', extent = 4096; l.each((q) => { if (q === 1) name = l.text(); else if (q === 5) extent = l.int(); else return false; }); if (want && !want.has(name)) return true;
    const keys = [], vals = [], raw = []; l.p = at; l.each((q) => { if (q === 3) keys.push(l.text()); else if (q === 4) vals.push(value(l.sub())); else if (q === 2) raw.push(l.sub()); else return false; });
    out[name] = { extent, list: raw.map((r) => { let t = 0, tags = null, geo = null; r.each((q) => { if (q === 3) t = r.int(); else if (q === 2) tags = r.sub(); else if (q === 4) geo = r.sub(); else return false; }); const p = {}; if (tags) while (tags.p < tags.end) { const k = keys[tags.int()]; p[k] = vals[tags.int()]; } return { t, p, g: geo ? shape(geo) : [] }; }) }; return true;
  });
  return out;
}
