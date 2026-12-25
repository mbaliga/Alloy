// GeoJSON: one collection, or one feature to a line. Coordinates are degrees unless the file names a grid, as older exports do.
import { FileError, LIMIT } from './err.js';
import { fromEpsg } from './crs.js';

export function readGeoJson(text) {
  let j = null; try { j = JSON.parse(text); } catch { const l = text.split('\n').map((q) => q.replace(/^\u001e/, '').trim().replace(/,$/, '')).filter(Boolean), f = []; for (const q of l) { try { f.push(JSON.parse(q)); } catch { throw new FileError('This GeoJSON file is damaged: it cannot be read past a point.'); } } j = { type: 'FeatureCollection', features: f }; }
  if (j?.type === 'Topology') throw new FileError('This is TopoJSON. Save it as GeoJSON first.'); const out = [], c = new Counter(), list = Array.isArray(j?.features) ? j.features : j?.type === 'Feature' ? [j] : j?.type ? [{ geometry: j, properties: {} }] : null; if (!list) throw new FileError('This JSON file has no places in it.');
  const put = (g, p) => { if (!g) return; switch (g.type) { case 'Point': c.put(out, 'p', g.coordinates, p); break; case 'MultiPoint': g.coordinates.forEach((q) => c.put(out, 'p', q, p)); break; case 'LineString': c.put(out, 'l', g.coordinates, p); break; case 'MultiLineString': g.coordinates.forEach((q) => c.put(out, 'l', q, p)); break; case 'Polygon': c.put(out, 'a', g.coordinates, p); break; case 'MultiPolygon': g.coordinates.forEach((q) => c.put(out, 'a', q, p)); break; case 'GeometryCollection': (g.geometries || []).forEach((q) => q?.type !== 'GeometryCollection' && put(q, p)); break; } };
  for (const f of list) { const p = {}; for (const [k, v] of Object.entries(f?.properties || {}).slice(0, LIMIT.columns)) p[k] = v && typeof v === 'object' ? null : v; put(f?.geometry, p); }
  if (!out.length) throw new FileError('This file has no places in it.');
  const n = String(j.crs?.properties?.name || ''), code = /CRS84/.test(n) ? 4326 : Number(/EPSG:+(?:[\d.]*:)?(\d+)/i.exec(n)?.[1]) || 4326, crs = fromEpsg(code); if (!crs) throw new FileError(`This file uses map grid EPSG:${code}, which Plan does not know. Save it in latitude and longitude.`); return { features: out, crs };
}
/** Puts checked shapes on a list and stops a file with too many. */
export class Counter {
  n = 0;
  put(out, t, c, p) {
    const pt = (q) => { if (!Array.isArray(q) && !ArrayBuffer.isView(q)) return null; const x = Number(q[0]), y = Number(q[1]), z = q[2] == null ? NaN : Number(q[2]); return Number.isFinite(x) && Number.isFinite(y) ? (Number.isFinite(z) ? [x, y, z] : [x, y]) : null; }, line = (l) => (Array.isArray(l) ? l.map(pt).filter(Boolean) : []);
    const v = t === 'p' ? pt(c) : t === 'l' ? line(c) : (Array.isArray(c) ? c : []).map((r) => { const q = line(r); if (q.length > 1 && q[0][0] === q.at(-1)[0] && q[0][1] === q.at(-1)[1]) q.pop(); return q; }).filter((r) => r.length > 2); if (!v || (t === 'l' && v.length < 2) || (t === 'a' && !v.length)) return;
    this.n += t === 'p' ? 1 : t === 'l' ? v.length : v.reduce((s, r) => s + r.length, 0); if (this.n > LIMIT.corners || out.length >= LIMIT.features) throw new FileError(`This file has more than ${(out.length >= LIMIT.features ? LIMIT.features : LIMIT.corners).toLocaleString('en')} ${out.length >= LIMIT.features ? 'things' : 'corners'} in it. Cut it to your area first.`); out.push({ t, c: v, p });
  }
}
