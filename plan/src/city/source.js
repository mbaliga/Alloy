// Where a city's map and its streets come from. With a city pack beside the page, from there. Everywhere else the map comes from
// OpenFreeMap (free, paid products allowed, credit asked) and the streets from an Overpass server (OpenStreetMap, ODbL). Nothing is
// asked of either until a person looks at a city or presses the button.
import { readOsm, overpassQuery, ATTRIBUTION } from '../osm.js';
import { degree, projector, hyp, area } from '../geo.js';
import { boxOf, metres } from './region.js';
import { cutTo, EDGE } from './cut.js';
import { openPack } from './pack.js';

export const MAP_SERVER = 'https://tiles.openfreemap.org/planet', STREET_SERVER = 'https://overpass.private.coffee/api/interpreter';
export const MAP_CREDIT = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const wait = (ms, stop) => new Promise((ok, no) => { const t = setTimeout(ok, ms); stop?.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('stopped', 'AbortError')); }, { once: true }); });

/** The live map: where its tiles are is asked once, because the address changes with each week's map. */
export function liveMap(server = MAP_SERVER, get = fetch) {
  let at = null; const where = () => (at = at || get(server).then(async (r) => { if (!r.ok) throw new Error(`The map server said no (${r.status}).`); const j = await r.json(); if (!/^https:\/\//.test(j.tiles?.[0] || '')) throw new Error('The map server gave no map.'); return j; }).catch((e) => { at = null; throw e; }));
  return { credit: MAP_CREDIT, minZoom: 0, maxZoom: 14, async tile(z, x, y) { const j = await where(), n = 2 ** z; if (y < 0 || y >= n) return null; const url = j.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y); let r = await get(url).catch(() => null); if (!r || r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 1200)); r = await get(url); } if (r.status === 404 || r.status === 204) return null; if (!r.ok) throw new Error(`The map server said no (${r.status}).`); return new Uint8Array(await r.arrayBuffer()); } };
}

/** The outline with room to spare, as a box, and the part of the query that names it. A long or slanted region asks for its own shape, not for the whole box round it. */
export function reach(ring) {
  const b = boxOf(ring), d = degree((b[0] + b[2]) / 2), m = EDGE.margin, box = [b[0] - m / d.y, b[1] - m / d.x, b[2] + m / d.y, b[3] + m / d.x], M = metres(ring), h = hull(M.ring), c = h.reduce((s, p) => [s[0] + p[0] / h.length, s[1] + p[1] / h.length], [0, 0]);
  const wide = h.map((p) => { const l = hyp(p, c) || 1, k = (l + m * 1.6) / l; return M.back([c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]); }), whole = (box[2] - box[0]) * d.y * (box[3] - box[1]) * d.x;
  return { box, poly: Math.abs(area(metres(wide).ring)) < 0.75 * whole ? wide.map((p) => p.map((v) => v.toFixed(5)).join(' ')).join(' ') : null };
}
function hull(p) { const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l) => { const o = []; for (const q of l) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (q[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (q[0] - o.at(-2)[0]) <= 0) o.pop(); o.push(q); } o.pop(); return o; }; return [...half(s), ...half(s.reverse())]; }
export function streetQuery(ring) { const { box, poly } = reach(ring), q = overpassQuery(box); return poly ? q.replaceAll(`(${box.map((v) => v.toFixed(6)).join(',')})`, `(poly:"${poly}")`) : q; }

/** Asks an Overpass server, and waits its turn when it is busy: free servers often are, and asking again too soon only keeps one out. `tell({ busy: seconds })` while waiting. */
export async function ask(server, query, { stop, tell, get = fetch, tries = 3, nap = wait, keeps = ' Your region stays drawn.' } = {}) {
  for (let i = 0; ; i++) {
    const r = await get(server, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query), signal: stop }); let busy = r.status === 429 || r.status === 502 || r.status === 503 || r.status === 504;
    if (r.ok) { try { const j = await r.json(); if (!/timed out|out of memory/i.test(j.remark || '')) return j; busy = true; } catch (e) { if (e.name === 'AbortError') throw e; busy = true; } }
    if (!busy) throw new Error(`The street server said no (${r.status}).`); if (i + 1 >= tries) throw new Error('The free street server is busy right now. Try again in a few minutes.' + keeps);
    const after = Number(r.headers?.get?.('retry-after')) || 0; if (after > 90) throw new Error(`The free street server is busy and asks for a wait of ${Math.ceil(after / 60)} minutes.${keeps && `${keeps.slice(0, -1)}, so you can try again then.`}`); // its own wish, never cut short
    const s = Math.max(5, after || 60); // a page cannot read the wait that this server asks for; it was 60 seconds when seen from outside a page
    for (let k = s; k > 0; k--) { tell?.({ busy: k }); await nap(1000, stop); } tell?.({ busy: 0 });
  }
}
const why = (e) => { if (e.name === 'AbortError') throw e; throw e instanceof TypeError ? new Error('This page cannot reach the street server. Check the connection, or open a file instead.') : e; };

/** The region as a map ready for a plan: fetched, read and cut to its outline. */
export async function fetchRegion(ring, { name, city = '', pack = null, server = STREET_SERVER, stop, tell, get } = {}) {
  const { box } = reach(ring), own = pack?.holds(box); tell?.({ step: 'streets' });
  const json = own ? await pack.streets(box, (f) => { if (stop?.aborted) throw new DOMException('stopped', 'AbortError'); tell?.({ step: 'streets', f }); }).catch(why) : await ask(server, streetQuery(ring), { stop, tell, get }).catch(why); tell?.({ step: 'cut' }); await wait(20, stop);
  const base = readOsm(json, { box, name: name || 'Region' }), P = projector(...base.origin), cut = cutTo(base, ring.map((p) => P.to(...p))); if (cut.quality.roadKm < 0.3 || !cut.roads.length) throw new Error('There are no streets for cars in this region, or hardly any. Draw it somewhere else.');
  return { ...cut, ...(city ? { city } : {}), source: { ...cut.source, credit: own ? pack.credit : ATTRIBUTION } };
}

/** Ward and district outlines for a part of the map: [{ name, kind, ring }]. */
export async function fetchWards([s, w, n, e], { server = STREET_SERVER, stop, tell, get } = {}) { return wardsFrom(await ask(server, `[out:json][timeout:25];rel["boundary"="administrative"]["admin_level"~"^(7|8|9|10|11)$"](${[s, w, n, e].map((v) => v.toFixed(4)).join(',')});out geom;`, { stop, tell, get, tries: 3 }).catch(why)); }
export function wardsFrom(json) {
  const out = []; for (const r of json.elements || []) {
    if (r.type !== 'relation' || !r.members) continue; const t = r.tags || {}, name = t['name:en'] || t.name; if (!name) continue; const left = r.members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry?.length > 1).map((m) => m.geometry.filter(Boolean).map((g) => [g.lat, g.lon])), same = (a, b) => a[0] === b[0] && a[1] === b[1];
    while (left.length) { const g = left.pop(); let grew = true; while (grew && !same(g[0], g.at(-1))) { grew = false; for (let i = 0; i < left.length; i++) { const l = left[i], e = g.at(-1); if (same(l[0], e)) g.push(...l.slice(1)); else if (same(l.at(-1), e)) g.push(...[...l].reverse().slice(1)); else continue; left.splice(i, 1); grew = true; break; } } if (g.length > 3 && same(g[0], g.at(-1))) out.push({ name, kind: 'level ' + t.admin_level, ring: g.slice(0, -1) }); }
  } return out;
}
export { openPack };
