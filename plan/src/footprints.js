// A second source for buildings. OpenStreetMap has few buildings in many Indian cities; Google, Microsoft and Overture publish outlines
// traced from satellite pictures. This reads their files and adds only the buildings the map does not have, so what people drew always wins.
//   Google Open Buildings: CSV (or .csv.gz), CC BY 4.0 or ODbL. Microsoft footprints: one GeoJSON a line, ODbL. Overture: GeoJSON, ODbL.
import { Said } from './said.js';
import { gridOf, bounds, centroid, inRing, area, dedupe, nearest, Grid } from './geo.js';

export const SOURCES = {
  google: { name: 'Google Open Buildings', credit: 'Google Open Buildings', licence: 'ODbL 1.0' }, // offered under CC BY 4.0 or ODbL: ODbL is the one that can be mixed with OpenStreetMap
  microsoft: { name: 'Microsoft building footprints', credit: 'Microsoft', licence: 'ODbL 1.0' },
  overture: { name: 'Overture Maps', credit: 'Overture Maps Foundation', licence: 'ODbL 1.0' },
};
/** Outlines a machine is unsure of are left out: these files give each a confidence from 0 to 1. */
export const SURE = 0.75;

const wkt = (s) => { const m = /\(\(([^()]+)\)/.exec(s); return m ? m[1].split(',').map((p) => p.trim().split(/\s+/).map(Number)) : null; };
/** Shapes of land: lots, wards, land uses, and the streets and plots of Plan's own GeoJSON. One that is said to be a building as well is a building. */
const isLand = (p) => p.layer === 'plot' || (Object.keys(p).some((k) => /^(layer|landuse|admin_level|boundary|parcel.*)$/i.test(k) && p[k] != null) && !Object.keys(p).some((k) => /^(building|bldg|height|num_floors|floors|levels|storeys|stories)/i.test(k) && p[k] != null && p[k] !== 'no'));
/** One CSV line into cells, with quoted commas kept together. */
function cells(line) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }

/** Text in pieces to lines, unpacking gzip on the way, so that a file far bigger than memory can be read for one small area. */
async function* lines(file) {
  let s = file.stream(); if (/\.gz$/i.test(file.name || '')) s = s.pipeThrough(new DecompressionStream('gzip')); const r = s.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
  for (;;) { const { value, done } = await r.read(); if (done) break; rest += value; let k, from = 0; while ((k = rest.indexOf('\n', from)) >= 0) { yield rest.slice(from, k); from = k + 1; } rest = rest.slice(from); if (rest.length > 4e8) throw new Error('This file is too big to read in one piece. Cut it to your area first.'); }
  if (rest) yield rest;
}
/**
 * Reads the outlines that fall inside `base` (the open map). file: a File or Blob with a name.
 * Returns { source, found: [{ ring, h, levels }], middle } with rings in the map's own metres. middle: the m² of the middle one.
 */
export async function readFootprints(file, base) {
  const P = gridOf(base), B = base.box, found = []; let source = null, head = null, seen = 0, col = null, unsure = 0, shapes = 0, land = 0;
  const inside = (x, y) => x > B[0] && y > B[1] && x < B[2] && y < B[3];
  const put = (ll, p = {}) => { if (!ll || ll.length < 4) return; const c = P.to(ll[0][1], ll[0][0]); if (!inside(c[0], c[1])) return; if (p.confidence != null && +p.confidence >= 0 && +p.confidence < SURE) { unsure++; return; } const ring = dedupe(ll.map(([lo, la]) => P.to(la, lo).map((v) => Math.round(v * 10) / 10))); if (ring.length < 3 || Math.abs(area(ring)) < 9) return; const h = +p.height > 1 ? +p.height : 0, lv = +p.num_floors || 0; found.push({ ring, h, levels: lv }); };
  const feature = (f) => { const g = f?.geometry, p = f?.properties || {}; if (!g) return; seen++; if (/Polygon$/.test(g.type)) shapes++; if (isLand(p)) { land++; return; } if (!source) source = p.sources || p.num_floors !== undefined || p.subtype !== undefined || p.theme ? 'overture' : p.full_plus_code || p.area_in_meters ? 'google' : 'height' in p || 'confidence' in p ? 'microsoft' : null; if (Array.isArray(p.sources) && p.sources[0]?.dataset === 'OpenStreetMap') return; for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []) put(poly[0], p); };
  let whole = null; const json = (t) => { try { return JSON.parse(t); } catch { return null; } };
  const all = lines(file)[Symbol.asyncIterator](), next = async () => { try { return await all.next(); } catch (e) { throw e.constructor === Error ? e : new Error(/\.gz$/i.test(file.name || '') ? 'This packed file is damaged or cut short. Get it again, or unpack it first.' : 'This file could not be read to its end. Get it again.'); } };
  for (let q = await next(); !q.done; q = await next()) { let line = q.value;
    line = line.trim(); if (!line) continue;
    if (whole) { whole.push(line); continue; }
    if (!head) {
      head = line; if (line[0] !== '{') { const h = cells(line.toLowerCase()); col = { g: h.indexOf('geometry'), c: h.indexOf('confidence'), la: h.indexOf('latitude'), lo: h.indexOf('longitude') }; if (col.g < 0) throw new Error('This file has no building outlines in it.'); if (h.includes('full_plus_code') || h.includes('area_in_meters')) source = 'google'; continue; }
      const j = json(line); if (j?.type === 'Feature') feature(j); else if (j?.features) j.features.forEach(feature); else whole = [line]; continue;
    }
    if (col) { // latitude and longitude come first, so rows from the rest of the country cost next to nothing
      seen++; if (col.la === 0 && col.lo === 1) { const a = line.indexOf(','), b = line.indexOf(',', a + 1), c = P.to(+line.slice(0, a), +line.slice(a + 1, b)); if (!inside(c[0], c[1])) continue; }
      const v = cells(line); put(wkt(v[col.g] || ''), { confidence: col.c >= 0 ? v[col.c] : null }); continue;
    }
    const j = json(line.replace(/,$/, '')); if (j) feature(j);
  }
  if (whole) { const j = json(whole.join('\n')); if (!j?.features) throw new Error('This file has no building outlines in it.'); j.features.forEach(feature); }
  if (!seen) throw new Error('This file has no building outlines in it.'); if (!col && !shapes) throw new Said('This file holds lines or points, not the outlines of buildings. Plan reads streets from .osm files and Overpass JSON.'); if (!found.length && land) throw new Said('This file holds pieces of land, not the outlines of buildings. Nothing was added.'); if (!found.length) throw new Error('None of the buildings in this file are in the area that is open.');
  const sizes = found.map((f) => Math.abs(area(f.ring))).sort((a, b) => a - b); return { source, found, unsure, middle: sizes[sizes.length >> 1] };
}

/** The buildings in `found` that the map does not have: not on top of one it has, and not standing in a street. */
export function newBuildings(base, found, tag = 'x') {
  const g = new Grid(60), out = []; for (const b of base.buildings) g.add(b.ring, bounds(b.ring));
  const roads = new Grid(60); for (const r of base.roads) if (!r.tunnel && !r.bridge) roads.add(r, bounds(r.pts));
  let n = 0;
  for (const f of found) {
    const c = centroid(f.ring), q = bounds(f.ring), R = Math.max(q[2] - q[0], q[3] - q[1]);
    if ([...g.near(c[0], c[1], R)].some((o) => { const d = centroid(o); return inRing(c, o) || inRing(d, f.ring) || f.ring.some((p) => inRing(p, o)) || o.some((p) => inRing(p, f.ring)); })) continue;
    if ([...roads.near(c[0], c[1], 12)].some((r) => nearest(r.pts, c[0], c[1]).d < ((r.f + r.b) * r.laneW) / 2)) continue;
    const small = Math.abs(area(f.ring)) < 25, levels = f.levels || (f.h ? Math.max(1, Math.round(f.h / 3.2)) : small ? 1 : 2);
    const b = { id: `${tag}${++n}`, ring: f.ring, levels, h: f.h || levels * 3.2, use: small ? 'minor' : 'homes', ...(f.levels || f.h ? {} : { gh: 1 }), src: tag }; g.add(b.ring, q); out.push(b);
  }
  return out;
}
/** The map with those buildings added and their maker credited. */
export function withBuildings(base, list, source) {
  const S = SOURCES[source], had = base.source.more || []; return { ...base, buildings: [...base.buildings, ...list], source: { ...base.source, credit: [base.source.credit, S && !had.includes(source) ? S.credit : ''].filter(Boolean).join(', '), licence: base.source.licence || S?.licence || '', more: S && !had.includes(source) ? [...had, source] : had }, quality: { ...base.quality, buildings: (base.quality.buildings || 0) + list.length, height: base.quality.buildings || list.length ? ((base.quality.height || 0) * (base.quality.buildings || 0) + list.filter((b) => !b.gh).length) / ((base.quality.buildings || 0) + list.length) : 0 } };
}
