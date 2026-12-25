// KML and KMZ, as Google Earth, drones and phone apps save them. Always latitude and longitude. A KMZ is a ZIP with a KML and its pictures.
// Links to files elsewhere are never followed.
import { FileError } from './err.js';
import { parseXml, find, kid } from './text.js';
import { Counter } from './geojson.js';
import { fromEpsg } from './crs.js';

export const isKml = (t) => /<(?:\w+:)?kml[\s>]/i.test(t.slice(0, 4000));
/** { features, pictures: [{ name, href, box: [w, s, e, n], turn, corners }], crs, links }. */
export function readKml(text) {
  const doc = parseXml(text), out = [], c = new Counter(), txt = (e, n) => kid(e, n)?.t.trim() || '', num = (e, n, d = NaN) => { const v = parseFloat(txt(e, n)); return Number.isFinite(v) ? v : d; };
  const coords = (e) => (kid(e, 'coordinates')?.t || '').trim().split(/\s+/).map((s) => s.split(',').map(Number)).filter((p) => p.length > 1 && p.every(Number.isFinite) && Math.abs(p[0]) <= 360 && Math.abs(p[1]) <= 90); let z = false;
  const geom = (e, p) => { for (const g of e.c) { if (g.n === 'Point') coords(g).slice(0, 1).forEach((q) => c.put(out, 'p', q, p)); else if (g.n === 'LineString' || g.n === 'LinearRing') c.put(out, 'l', coords(g), p); else if (g.n === 'Polygon') c.put(out, 'a', g.c.filter((r) => /BoundaryIs$/.test(r.n)).sort((a, b) => (a.n < b.n ? 1 : -1)).map((r) => coords(kid(r, 'LinearRing') || { c: [] })), p); else if (g.n === 'MultiGeometry') geom(g, p); else if (g.n === 'Track') c.put(out, 'l', g.c.filter((q) => q.n === 'coord').map((q) => q.t.trim().split(/\s+/).map(Number)), p); else if (g.n === 'MultiTrack') geom(g, p); } };
  const walk = (e, folder) => { for (const q of e.c) if (q.n === 'Placemark') { const p = {}; const name = txt(q, 'name'); if (name) p.name = plain(name); if (folder) p.folder = folder; for (const d of find(q, 'Data')) p[d.a.name || 'value'] = value(txt(d, 'value')); for (const d of find(q, 'SimpleData')) p[d.a.name || 'value'] = value(d.t.trim()); const t = txt(q, 'description'); if (t) { const T = table(t); if (T) for (const k in T) { if (!(k in p)) p[k] = T[k]; } else p.note = plain(t).slice(0, 300); } geom(q, p); } else if (['Folder', 'Document', 'kml'].includes(q.n)) walk(q, q.n === 'Folder' ? plain(txt(q, 'name')) || folder : folder); }; walk(doc, '');
  for (const f of out) if (f.t === 'p' ? f.c[2] : (f.t === 'l' ? f.c : f.c[0]).some((q) => q[2])) { z = true; break; } if (!z) for (const f of out) { if (f.t === 'p') f.c.length = 2; else (f.t === 'l' ? [f.c] : f.c).forEach((l) => l.forEach((q) => { q.length = 2; })); } // a file full of zeros has no heights
  const pictures = find(doc, 'GroundOverlay').map((g) => { const b = kid(g, 'LatLonBox'), q = kid(g, 'LatLonQuad'), href = txt(kid(g, 'Icon') || { c: [] }, 'href'); return { name: plain(txt(g, 'name')) || 'Picture', href, ...(b ? { box: [num(b, 'west'), num(b, 'south'), num(b, 'east'), num(b, 'north')], turn: num(b, 'rotation', 0) } : q ? { corners: coords(q) } : {}) }; }).filter((g) => g.href && (g.corners?.length === 4 || g.box?.every(Number.isFinite)));
  const links = find(doc, 'NetworkLink').length; if (!out.length && !pictures.length) throw new FileError(links ? 'This file only points to data kept on a server. In Google Earth, open it, then save the place itself as KMZ.' : 'There are no places in this KML file.'); return { features: out, pictures, crs: fromEpsg(4326), links };
}
export const value = (t) => { if (t === '' || /^<?null>?$/i.test(t)) return null; const s = t.replace(/^([-+]?\d{1,3}(?:,\d{2,3})+)(\.\d+)?$/, (m) => m.replace(/,/g, '')); return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s) ? Number(s) : t; };
const plain = (s) => s.replace(/<(br|\/tr|\/p|\/div)[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** GIS programs write a shape's table into its description as HTML. Rows of two cells are read as names and values; the HTML itself is never shown. */
function table(h) { if (!/<td/i.test(h)) return null; const o = {}; for (const r of h.slice(0, 200000).split(/<tr[^>]*>/i)) { const c = r.split(/<t[dh][^>]*>/i).slice(1).map((s) => plain(s)); if (c.length === 2 && c[0] && c[0].length < 60) o[c[0]] = value(c[1]); } return Object.keys(o).length ? o : null; }
