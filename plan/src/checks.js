// The scorecard: plain-code checks on the open option. Each says what it measured, against what, and whether that is met.
import { FIT } from './count.js';
import { nearest, inRing, cumLength, along, bounds, Grid, cross, hyp, apart, area } from './geo.js';
import { walkReport } from './access.js';
import { CLASSES } from './osm.js';
import { landUse, overlap } from './land.js';
import { leftOut, hourOf, knownText } from './demand.js';
import { livingIn } from './people.js';

/** Streets with no way left to the rest of the district or from it, which they had today. A piece that still has an edge of the map to itself is cut off too. */
function sundered(net, was) {
  if (!was.links.some((l) => l.loop)) return []; const tied = (n, l) => l.into || l.outOf || (l.twin >= 0 && (n.links[l.twin].into || n.links[l.twin].outOf)), on = (l, road) => l.road === road || l.alias?.includes(road);
  return net.links.filter((l) => { if (l.len <= 20 || tied(net, l)) return false; const m = along(l.pts, l.cum, l.len / 2); return was.links.some((q) => [l.road, ...(l.alias || [])].some((r) => on(q, r)) && nearest(q.pts, m.x, m.y).d < 2 && tied(was, q)); }).map((l) => l.road);
}
/** What runs along a street at its edge. Each half of a divided road has it on the outer side only. */
const beside = (r) => (r.foot ?? 1.5) + (r.cycle || 0) + (r.park || 0);
export const needsWidth = (r) => (r.f + r.b) * r.laneW + (r.half ? 1 : 2) * beside(r);
/** From the line of a street to its outer edge. */
export const edgeOf = (r) => ((r.f + r.b) * r.laneW) / 2 + beside(r);
/**
 * Width between the buildings on either side of a street and what has to fit there, measured across it every 12 m: where it is tightest, by the
 * 10th percentile. others: the other side of a divided road (sidesAt), held against the same gap where no building stands in between.
 * Returns { room, need, both, apart, one }, or null with no buildings alongside. apart: metres between the two lines. one: buildings on one side
 * only, as along a lake; room and need are then from the line of the street to them and to its edge on that side.
 */
export function streetGap(road, grid, others = []) {
  const c = cumLength(road.pts), L = c[c.length - 1], own = needsWidth(road), w = [], lone = [], sides = [], mates = others.map((r) => ({ r, c: cumLength(r.pts) })); for (let s = Math.min(8, L / 2); s < L; s += 12) {
    const p = along(road.pts, c, s), at = mates.map(({ r, c: cr }) => { const h = nearest(r.pts, p.x, p.y), dx = h.x - p.x, dy = h.y - p.y, q = along(r.pts, cr, h.s); return Math.abs(dx * p.ux + dy * p.uy) > 12 || Math.abs(q.ux * p.ux + q.uy * p.uy) < 0.7 ? null : { r, o: dy * p.ux - dx * p.uy }; }).filter(Boolean).sort((x, y) => Math.abs(x.o) - Math.abs(y.o))[0] || null;
    const A = 40 + Math.max(0, at?.o || 0), B = 40 + Math.max(0, -(at?.o || 0)); let a = A, b = B;
    for (const r of grid.near(p.x, p.y, Math.max(A, B))) for (let i = 0; i < r.length; i++) { const u = r[i], v = r[(i + 1) % r.length], h = cross([p.x, p.y], [p.x - p.uy * A, p.y + p.ux * A], u, v), k = cross([p.x, p.y], [p.x + p.uy * B, p.y - p.ux * B], u, v); if (h) a = Math.min(a, h[0] * A); if (k) b = Math.min(b, k[0] * B); }
    sides.push([a < A, b < B]); if (a < A !== b < B) { const m = a < A ? a : b, o = at && at.o * (a < A ? 1 : -1), both = !!at && o < m; lone.push({ i: sides.length - 1, room: m, need: o > 0 ? (both ? o + edgeOf(at.r) : ((road.f + road.b) * road.laneW) / 2) : edgeOf(road), both, apart: both ? Math.abs(at.o) : 0, one: true }); } // o: how far the other side of the road lies towards the buildings
    if (a < A && b < B) { const both = !!at && (at.o > 0 ? at.o < a : -at.o < b); w.push({ room: a + b, need: own + (both ? needsWidth(at.r) : 0), both, apart: both ? Math.abs(at.o) : 0 }); }
  }
  for (const { i, ...q } of lone) { const k = sides[i][0] ? 1 : 0; if (![-2, -1, 1, 2].some((d) => sides[i + d]?.[k])) w.push(q); } // not where the side is open only for the gap between two buildings
  if (!w.length) return null; w.sort((x, y) => x.room - x.need - (y.room - y.need)); return w[Math.floor(w.length * 0.1)];
}
/** The other side of a divided road, as it is in this view. */
export const sidesAt = (view, r) => (r.half?.of || []).map((id) => view.source.find((q) => q.id === id)).filter((q) => q && !q.bridge && !q.tunnel);
const LANE = 5, WALK = 1.5; // metres: the lane of a new roundabout, and the footpath round it
/** What a new roundabout measures from kerb to kerb, and the buildings that its lane and footpath would run over. q: one of view.rounds. */
export const acrossOf = (q) => 2 * q.r + LANE;
export const inRound = (view, q) => view.buildings.filter((b) => inRing([q.x, q.y], b.ring) || nearest([...b.ring, b.ring[0]], q.x, q.y).d < q.r + LANE / 2 + WALK - 0.2);
const REACH = 5, FRONT = 3.5, served = (r) => !r.closed && !r.bridge && !r.tunnel && r.cls !== 'motorway';
/** Metres of a plot's side that lie along one open street, the longest there is; 0 when no street is within reach of its edge. A corner that only points at a street has next to none. */
export function frontage(ring, roads) {
  let best = 0; const B = bounds(ring), out = [...ring, ring[0]];
  for (const r of roads) {
    if (!served(r)) continue; const edge = edgeOf(r), C = bounds(r.pts); if (C[0] - B[2] > edge + REACH || B[0] - C[2] > edge + REACH || C[1] - B[3] > edge + REACH || B[1] - C[3] > edge + REACH) continue;
    const d = apart(ring, r.pts).d; if (d > edge + REACH) continue; const lim = Math.max(edge, d) + 1.5, at = []; // the side nearest to the street, and what runs within 1.5 m of as near
    for (let i = 1; i < out.length; i++) { const L = hyp(out[i - 1], out[i]), n = Math.max(1, Math.ceil(L / 0.5)); for (let k = 0; k <= n; k++) { const h = nearest(r.pts, out[i - 1][0] + ((out[i][0] - out[i - 1][0]) * k) / n, out[i - 1][1] + ((out[i][1] - out[i - 1][1]) * k) / n); if (h.d <= lim) at.push(h.s); } }
    at.sort((a, b) => a - b); let from = at[0]; at.forEach((s, i) => { if (i && s - at[i - 1] > 2) from = s; best = Math.max(best, s - from); }); if (!best && at.length) best = 0.1;
  }
  return best;
}
/** Metres from a plot's or a building's edge to that of the nearest street it could be reached from. */
const toStreet = (ring, roads) => roads.reduce((m, r) => (served(r) ? Math.min(m, apart(ring, r.pts).d - edgeOf(r)) : m), Infinity);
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
  for (const r of view.source) { if (!view.touched.has(r.id) || r.closed || r.bridge) continue; open = true; const mate = sidesAt(view, r), old = (q) => base?.view?.source.find((x) => x.id === q.id), was = old(r), wide = (q) => needsWidth(q) + (mate.length ? needsWidth(q === was ? old(mate[0]) || mate[0] : mate[0]) : 0); if (was && wide(r) <= wide(was) + 0.01) { same++; continue; } const at = streetGap(r, g, mate); if (!at) continue; seen++; if (at.need > at.room + 0.2) tight.push([r.id, at.need, at.room]); }
  const rounds = (view.rounds || []).filter((q) => !base?.view?.rounds?.some((o) => o.at === q.at && o.r === q.r)), under = new Set(rounds.flatMap((q) => inRound(view, q)).map((b) => b.id)), over = [tight.length && `${tight.length} too wide, worst by ${Math.max(...tight.map((t) => t[1] - t[2])).toFixed(1)} m`, under.size && `a roundabout over ${under.size} building${under.size > 1 ? 's' : ''}`].filter(Boolean); seen += rounds.length;
  if (open || rounds.length) add('fit', 'Changed streets fit between buildings', over.length ? 'fail' : seen || same ? 'ok' : 'none', over.length ? over.join(', ') : seen ? `${seen} checked` : same ? 'none is wider than today' : 'no buildings alongside', 'Lanes, footpaths (1.5 m each side if not set), cycle tracks and parking, against the gap between buildings on both sides, or half of it against the buildings where they stand on one side only. A new roundabout is held against them with its lane and footpath. The two sides of a divided road are held against it together, without the strip between them. Only streets that are new or wider than today are judged. Plot boundaries are not on the map, so a street that fits here may still need land.', [...tight.map((t) => t[0]), ...under]);
  // 3. buildings in the way of a new street, its footpaths included
  const hit = new Set(); for (const r of view.source) if (r.added && !r.bridge) { const e = edgeOf(r) - 0.2, B = bounds(r.pts); for (const q of view.buildings) { const C = bounds(q.ring); if (C[0] < B[2] + e && B[0] < C[2] + e && C[1] < B[3] + e && B[1] < C[3] + e && apart(q.ring, r.pts).d < e) hit.add(q.id); } }
  if (view.source.some((r) => r.added)) add('clear', 'New streets are clear of buildings', hit.size ? 'fail' : 'ok', hit.size ? `${hit.size} in the way` : 'clear', 'Buildings that a new street would run over, its footpaths included.', [...hit]);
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
    const thin = facts.filter(([, f]) => f.thin), bad = facts.filter(([, f]) => !f.thin && f.notes.length && f.gfa < f.asked * f.area * 0.98 && f.asked), front = facts.map(([p]) => { const w = frontage(p.ring, view.source), was = w < FRONT && base && stoodAt(p.ring, base.view.buildings), had = was ? toStreet(was.ring, base.view.source) : Infinity; return [p.id, had < Infinity && toStreet(p.ring, view.source) <= Math.max(REACH, had) + 0.5 ? FRONT : w]; }), far = front.filter(([, w]) => w === 0), slim = front.filter(([, w]) => w > 0 && w < FRONT);
    add('plots', 'Plots hold what is asked of them', bad.length || thin.length ? 'warn' : 'ok', [thin.length && `${thin.length} too narrow to build`, bad.length && `${bad.length} ${bad.length > 1 ? 'fall' : 'falls'} short`].filter(Boolean).join(', ') || `${facts.length} checked`, 'Whether the floor space asked for fits inside the setbacks, coverage and height set on each plot, on floors big enough to use and in a building not too slender to stand.', [...thin, ...bad].map(([p]) => p.id));
    add('street', 'Every plot has a street', far.length ? 'fail' : slim.length ? 'warn' : 'ok', far.length ? `${far.length} without` : slim.length ? `${slim.length} with ${Math.min(...slim.map(([, w]) => w)).toFixed(1)} m of it, ${FRONT} m needed` : 'all served', `The edge of the plot against the edge of the nearest open street, footpath included: within ${REACH} m, and along ${FRONT} m or more, the width a fire engine needs to turn in. A plot without that cannot be reached by people, bins or fire engines. One that takes the place of a building is judged by the street that building has, since the map does not show the land that goes with it.`, (far.length ? far : slim).map(([id]) => id));
    const over = facts.filter(([p]) => view.source.some((r) => !r.closed && !r.bridge && r.pts.some((q, i) => i && crosses(r.pts[i - 1], q, p.ring)))); if (over.length) add('over', 'Plots keep off the streets', 'fail', `${over.length} on a street`, 'A plot that lies across a street that is still open. Close or move the street, or redraw the plot.', over.map(([p]) => p.id));
    const ppl = facts.reduce((s, [, f]) => s + f.people, 0) + (base?.view ? livingIn(view.buildings).people - livingIn(base.view.buildings).people : 0), park = facts.reduce((s, [, f]) => s + f.park, 0) - land.parkLost; if (ppl >= 1) add('green', 'Park space for new residents', park / ppl >= 10 ? 'ok' : park / ppl >= 3 ? 'warn' : 'fail', park < 0 ? `${size(-park)} less than today` : `${(park / ppl).toFixed(1)} m² each`, 'New park area, less any park that is built on, over the people who live here on top of those of today. 10 to 12 m² of open space a person is the figure India’s URDPFI guidelines use for a whole town; a single site can lean on parks nearby.', []);
  }
  if (demand?.lost.places.length) { const l = demand.lost, plots = l.places.filter((q) => q.key?.startsWith('plot:')), v = Math.round(leftOut(demand)); if (v) add('placed', 'Every trip has a street to use', plots.length ? 'fail' : 'warn', `${v.toLocaleString('en')} trips an hour left out`, 'Trips to and from plots, buildings and ways in that no street here can take: none is near enough, or none leads where they have to go any more. They are not in the traffic, so it looks lighter than it would be. Some would go round outside this map; a larger area shows where.', plots.map((q) => q.key.slice(5))); }
  // 6. walking
  const names = { transit: 'a transit stop', food: 'a food shop', school: 'a school', park: 'a park' };
  for (const k in names) { const q = walk.kinds[k], v = q.share10; add('walk-' + k, `10 minutes’ walk to ${names[k]}`, !q.places || !walk.people ? 'none' : v >= 0.8 ? 'ok' : v >= 0.5 ? 'warn' : 'fail', q.places ? (walk.people ? `${Math.round(v * 100)} % of people` : 'no homes on the map') : 'none on the map', 'Share of the people living here who are within 10 minutes on foot (4.8 km/h) along streets and paths. How many live in each building is a guess from its size, floors and use. Places just outside the area are not counted, and OpenStreetMap may not have them all.', []); }
  // 7. what the traffic rests on
  if (demand) { const n = demand.gates.filter((g) => g.counted).length, all = demand.gates.length, tuned = demand.fit != null, poor = tuned && demand.fit < FIT, most = !poor && demand.known >= 0.5; add('counts', 'Traffic is counted, not guessed', most ? 'ok' : 'warn', poor ? `tuned, but only ${Math.floor(demand.fit * 100)} % of turns fit` : tuned ? `tuned, ${knownText(demand)} of trips counted` : n ? `${n} of ${all} ways in, ${knownText(demand)} of trips` : demand.known > 0 ? `${knownText(demand)} of trips counted` : demand.elsewhere ? `a guess, your counts are of the ${hourOf(demand.elsewhere)} peak` : 'a guess', 'With no counts, traffic is guessed from the kinds of road and from the buildings. Options can then be compared with each other, but speeds and queues can be far from the real ones: a real street is often much slower. Count the busiest junctions, or type in the ways in at the edge of the map: this is met when half the trips rest on a count.', []); }
  return out;
}
/** Does this piece of street run through the plot, more than just along its edge? */
function crosses(a, b, ring) { for (let k = 1; k < 8; k++) { const p = [a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8]; if (inRing(p, ring) && nearest([...ring, ring[0]], p[0], p[1]).d > 3) return true; } return false; }
export { CLASSES };
