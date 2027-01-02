// The scorecard: plain-code checks on the open option. Each says what it measured, against what, and whether that is met.
import { FIT } from './count.js';
import { nearest, inRing, cumLength, along, bounds, Grid, cross, hyp, apart, area } from './geo.js';
import { walkReport } from './access.js';
import { CLASSES } from './osm.js';
import { landUse, overlap } from './land.js';
import { leftOut } from './demand.js';

/** Streets with no way left to the rest of the district or from it, which they had today. A piece that still has an edge of the map to itself is cut off too. */
function sundered(net, was) {
  if (!was.links.some((l) => l.loop)) return []; const tied = (n, l) => l.into || l.outOf || (l.twin >= 0 && (n.links[l.twin].into || n.links[l.twin].outOf)), on = (l, road) => l.road === road || l.alias?.includes(road);
  return net.links.filter((l) => { if (l.len <= 20 || tied(net, l)) return false; const m = along(l.pts, l.cum, l.len / 2); return was.links.some((q) => [l.road, ...(l.alias || [])].some((r) => on(q, r)) && nearest(q.pts, m.x, m.y).d < 2 && tied(was, q)); }).map((l) => l.road);
}
/** Width between the buildings on either side of a street, measured across it every 12 m; the tightest 10th percentile. */
export function streetRoom(road, grid) {
  const c = cumLength(road.pts), L = c[c.length - 1], w = []; for (let s = Math.min(8, L / 2); s < L; s += 12) {
    const p = along(road.pts, c, s); let a = 40, b = 40;
    for (const r of grid.near(p.x, p.y, 40)) for (let i = 0; i < r.length; i++) { const u = r[i], v = r[(i + 1) % r.length], h = cross([p.x, p.y], [p.x - p.uy * 40, p.y + p.ux * 40], u, v), k = cross([p.x, p.y], [p.x + p.uy * 40, p.y - p.ux * 40], u, v); if (h) a = Math.min(a, h[0] * 40); if (k) b = Math.min(b, k[0] * 40); }
    if (a < 40 && b < 40) w.push(a + b);
  }
  if (!w.length) return null; w.sort((x, y) => x - y); return w[Math.floor(w.length * 0.1)];
}
export const needsWidth = (r) => (r.f + r.b) * r.laneW + 2 * (r.foot ?? 1.5) + 2 * (r.cycle || 0) + (r.park || 0) * 2;
const REACH = 5, FRONT = 3.5, served = (r) => !r.closed && !r.bridge && !r.tunnel && r.cls !== 'motorway';
/** Metres of a plot's side that lie along one open street, the longest there is; 0 when no street is within reach of its edge. A corner that only points at a street has next to none. */
export function frontage(ring, roads) {
  let best = 0; const B = bounds(ring), out = [...ring, ring[0]];
  for (const r of roads) {
    if (!served(r)) continue; const edge = needsWidth(r) / 2, C = bounds(r.pts); if (C[0] - B[2] > edge + REACH || B[0] - C[2] > edge + REACH || C[1] - B[3] > edge + REACH || B[1] - C[3] > edge + REACH) continue;
    const d = apart(ring, r.pts).d; if (d > edge + REACH) continue; const lim = Math.max(edge, d) + 1.5, at = []; // the side nearest to the street, and what runs within 1.5 m of as near
    for (let i = 1; i < out.length; i++) { const L = hyp(out[i - 1], out[i]), n = Math.max(1, Math.ceil(L / 0.5)); for (let k = 0; k <= n; k++) { const h = nearest(r.pts, out[i - 1][0] + ((out[i][0] - out[i - 1][0]) * k) / n, out[i - 1][1] + ((out[i][1] - out[i - 1][1]) * k) / n); if (h.d <= lim) at.push(h.s); } }
    at.sort((a, b) => a - b); let from = at[0]; at.forEach((s, i) => { if (i && s - at[i - 1] > 2) from = s; best = Math.max(best, s - from); }); if (!best && at.length) best = 0.1;
  }
  return best;
}
/** Metres from a plot's or a building's edge to that of the nearest street it could be reached from. */
const toStreet = (ring, roads) => roads.reduce((m, r) => (served(r) ? Math.min(m, apart(ring, r.pts).d - needsWidth(r) / 2) : m), Infinity);
/** The building of today that most of a plot takes the place of. The map does not show the land that goes with a building, so its way in is the plot's too. */
const stoodAt = (ring, buildings) => { const A = Math.abs(area(ring)), B = bounds(ring); return buildings.find((b) => { const C = bounds(b.ring); return C[0] < B[2] && B[0] < C[2] && C[1] < B[3] && B[1] < C[3] && overlap(ring, b.ring) > A / 2; }); };
export function buildingGrid(view) { const g = new Grid(60); for (const b of view.buildings) g.add(b.ring, bounds(b.ring)); return g; }

export function runChecks(view, net, facts, base = null, walk = walkReport(view, facts), demand = null) {
  const out = [], add = (id, label, status, value, tip, where) => out.push({ id, label, status, value, tip, where });
  // 1. nobody is cut off
  const loose = new Set(base ? base.net.links.filter((l) => !l.core).map((l) => l.road) : []), cut = [...new Set([...net.links.filter((l) => !l.core && l.len > 20 && !(l.from.gate || l.to.gate) && !loose.has(l.road)).map((l) => l.road), ...(base ? sundered(net, base.net) : [])])]; // from outside, and from the rest of the streets
  add('reach', 'Every street can be driven to', cut.length ? 'fail' : 'ok', cut.length ? `${cut.length} cut off` : 'all reached', 'Streets that could be driven to and from the rest of the district today and no longer can. Streets that are already loose ends on the map are left out.', cut);
  // 2. new and changed streets fit between the buildings
  const g = buildingGrid(view), tight = []; let seen = 0, same = 0, open = false; // one that is no wider than today takes nothing from the buildings, even where the map has it too wide already
  for (const r of view.source) { if (!view.touched.has(r.id) || r.closed || r.bridge) continue; open = true; const need = needsWidth(r), was = base?.view?.source.find((q) => q.id === r.id); if (was && need <= needsWidth(was) + 0.01) { same++; continue; } const room = streetRoom(r, g); if (room == null) continue; seen++; if (need > room + 0.2) tight.push([r.id, need, room]); }
  if (open) add('fit', 'Changed streets fit between buildings', tight.length ? 'fail' : seen || same ? 'ok' : 'none', tight.length ? `${tight.length} too wide, worst by ${Math.max(...tight.map((t) => t[1] - t[2])).toFixed(1)} m` : seen ? `${seen} checked` : same ? 'none is wider than today' : 'no buildings alongside', 'Lanes, footpaths (1.5 m each side if not set), cycle tracks and parking, against the gap between buildings on both sides. Only streets that are new or wider than today are judged. Plot boundaries are not on the map, so a street that fits here may still need land.', tight.map((t) => t[0]));
  // 3. buildings in the way of a new street
  const hit = new Set(); for (const r of view.source) if (r.added && !r.bridge) for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i]; for (const q of view.buildings) { if (hit.has(q.id)) continue; for (let k = 0; k < q.ring.length; k++) if (cross(a, b, q.ring[k], q.ring[(k + 1) % q.ring.length])) { hit.add(q.id); break; } } }
  if (view.source.some((r) => r.added)) add('clear', 'New streets are clear of buildings', hit.size ? 'fail' : 'ok', hit.size ? `${hit.size} in the way` : 'clear', 'Buildings the centre line of a new street runs through.', [...hit]);
  // 4. what plots and new streets stand on
  const land = landUse(view, facts), size = (m2) => (m2 >= 5000 ? `${(m2 / 10000).toFixed(1)} ha` : `${Math.round(m2).toLocaleString('en')} m²`), ids = (l) => [...new Set(l.map((q) => q.id))], called = (q, what) => q.name || (q.stream ? 'a stream' : what), top = (l, k) => [...l].sort((a, b) => (b[k] || 0) - (a[k] || 0))[0];
  if (facts.length || view.source.some((r) => r.added)) {
    const w = land.wet, near = [...land.near].sort((a, b) => a.m - b.m)[0], big = top(w, 'm2');
    add('water', 'Nothing is built on water', w.length ? 'fail' : near || land.ford.length ? 'warn' : 'ok', w.length ? (big.m2 ? `${size(w.reduce((s, q) => s + (q.m2 || 0), 0))} on ${called(big, 'a lake')}` : big.street ? `a street through ${called(big, 'a lake')}` : `${called(big)} runs through a plot`) : near ? `${Math.max(0, near.m).toFixed(0)} m from ${called(near, 'a lake')}, ${near.keep} m asked` : land.ford.length ? `a street crosses ${land.ford[0].name || 'a stream'}` : 'clear', 'Plots and new streets against the lakes and streams on the map. New buildings should also stay 30 m from a lake of 10 hectares or more, and 9 m from a smaller one or a stream: those are Telangana’s building rules, and other places have their own. The map shows the usual shore, not how far the water reaches in a flood.', ids(w.length ? w : [...land.near, ...land.ford]));
    const g = land.parks.length ? land.parks : land.green, G = top(g, 'm2'); add('parks', 'Parks and green land are kept', land.parks.length ? 'fail' : g.length ? 'warn' : 'ok', g.length ? `${size(g.reduce((s, q) => s + q.m2, 0))} of ${called(G, land.parks.length ? 'a park' : 'green land')} built on` : 'kept', 'Land the map shows as a park, garden or playground, or as grass, trees or a cemetery, that a plot or a new street takes.', ids(g));
  }
  if (facts.length > 1) { const t = land.twice; add('twice', 'Plots do not overlap', t.length ? 'fail' : 'ok', t.length ? `${size(t.reduce((s, q) => s + q.m2, 0))} drawn twice` : 'clear', 'Two plots on the same land. The homes and trips on the shared part are counted once, in the plot that was drawn first.', [...new Set(t.flatMap((q) => [q.id, q.of]))]); }
  // 5. plots
  if (facts.length) {
    const bad = facts.filter(([, f]) => f.notes.length && f.gfa < f.asked * f.area * 0.98 && f.asked), front = facts.map(([p]) => { const w = frontage(p.ring, view.source), was = w < FRONT && base && stoodAt(p.ring, base.view.buildings), had = was ? toStreet(was.ring, base.view.source) : Infinity; return [p.id, had < Infinity && toStreet(p.ring, view.source) <= Math.max(REACH, had) + 0.5 ? FRONT : w]; }), far = front.filter(([, w]) => w === 0), slim = front.filter(([, w]) => w > 0 && w < FRONT);
    add('plots', 'Plots hold what is asked of them', bad.length ? 'warn' : 'ok', bad.length ? `${bad.length} fall short` : `${facts.length} checked`, 'Whether the floor space asked for fits inside the setbacks, coverage and height set on each plot.', bad.map(([p]) => p.id));
    add('street', 'Every plot has a street', far.length ? 'fail' : slim.length ? 'warn' : 'ok', far.length ? `${far.length} without` : slim.length ? `${slim.length} with ${Math.min(...slim.map(([, w]) => w)).toFixed(1)} m of it, ${FRONT} m needed` : 'all served', `The edge of the plot against the edge of the nearest open street, footpath included: within ${REACH} m, and along ${FRONT} m or more, the width a fire engine needs to turn in. A plot without that cannot be reached by people, bins or fire engines. One that takes the place of a building is judged by the street that building has, since the map does not show the land that goes with it.`, (far.length ? far : slim).map(([id]) => id));
    const over = facts.filter(([p]) => view.source.some((r) => !r.closed && !r.bridge && r.pts.some((q, i) => i && crosses(r.pts[i - 1], q, p.ring)))); if (over.length) add('over', 'Plots keep off the streets', 'fail', `${over.length} on a street`, 'A plot that lies across a street that is still open. Close or move the street, or redraw the plot.', over.map(([p]) => p.id));
    const ppl = facts.reduce((s, [, f]) => s + f.people, 0), park = facts.reduce((s, [, f]) => s + f.park, 0) - land.parkLost; if (ppl) add('green', 'Park space for new residents', park / ppl >= 10 ? 'ok' : park / ppl >= 3 ? 'warn' : 'fail', park < 0 ? `${size(-park)} less than today` : `${(park / ppl).toFixed(1)} m² each`, 'New park area, less any park that is built on, over new residents. 10 to 12 m² of open space a person is the figure India’s URDPFI guidelines use for a whole town; a single site can lean on parks nearby.', []);
  }
  if (demand?.lost.places.length) { const l = demand.lost, plots = l.places.filter((q) => q.key?.startsWith('plot:')), v = Math.round(leftOut(demand)); if (v) add('placed', 'Every trip has a street to use', plots.length ? 'fail' : 'warn', `${v.toLocaleString('en')} trips an hour left out`, 'Trips to and from plots, buildings and ways in that no street here can take: none is near enough, or none leads where they have to go any more. They are not in the traffic, so it looks lighter than it would be. Some would go round outside this map; a larger area shows where.', plots.map((q) => q.key.slice(5))); }
  // 6. walking
  const names = { transit: 'a transit stop', food: 'a food shop', school: 'a school', park: 'a park' };
  for (const k in names) { const q = walk.kinds[k], v = q.share10; add('walk-' + k, `10 minutes’ walk to ${names[k]}`, !q.places || !walk.people ? 'none' : v >= 0.8 ? 'ok' : v >= 0.5 ? 'warn' : 'fail', q.places ? (walk.people ? `${Math.round(v * 100)} % of people` : 'no homes on the map') : 'none on the map', 'Share of the people living here who are within 10 minutes on foot (4.8 km/h) along streets and paths. How many live in each building is a guess from its size, floors and use. Places just outside the area are not counted, and OpenStreetMap may not have them all.', []); }
  // 7. what the traffic rests on
  if (demand) { const n = demand.gates.filter((g) => g.counted).length, all = demand.gates.length, tuned = demand.fit != null; add('counts', 'Traffic is counted, not guessed', tuned ? (demand.fit < FIT ? 'warn' : 'ok') : n && n === all ? 'ok' : 'warn', tuned ? (demand.fit < FIT ? `tuned, but only ${Math.floor(demand.fit * 100)} % of turns fit` : 'tuned to a junction count') : n ? `${n} of ${all} ways in counted` : 'a guess', 'With no counts, traffic is guessed from the kinds of road and from the buildings. Options can then be compared with each other, but speeds and queues can be far from the real ones: a real street is often much slower. Count one busy junction, or type in the ways in at the edge of the map.', []); }
  return out;
}
/** Does this piece of street run through the plot, more than just along its edge? */
function crosses(a, b, ring) { for (let k = 1; k < 8; k++) { const p = [a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8]; if (inRing(p, ring) && nearest([...ring, ring[0]], p[0], p[1]).d > 3) return true; } return false; }
export { CLASSES };
