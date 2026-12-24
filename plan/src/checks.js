// The scorecard: plain-code checks on the open option. Each says what it measured, against what, and whether that is met.
import { nearest, inRing, centroid, cumLength, along, bounds, Grid, cross } from './geo.js';
import { walkReport } from './access.js';
import { CLASSES } from './osm.js';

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
export function buildingGrid(view) { const g = new Grid(60); for (const b of view.buildings) g.add(b.ring, bounds(b.ring)); return g; }

export function runChecks(view, net, facts, base = null, walk = walkReport(view, facts)) {
  const out = [], add = (id, label, status, value, tip, where) => out.push({ id, label, status, value, tip, where });
  // 1. nobody is cut off
  const loose = new Set(), all = new Set(); for (const l of net.links) { all.add(l.road); if (!l.core && l.len > 20 && !(l.from.gate || l.to.gate)) loose.add(l.road); }
  const was = base ? new Set(base.net.links.filter((l) => !l.core).map((l) => l.road)) : new Set(), cut = [...loose].filter((r) => !was.has(r));
  add('reach', 'Every street can be driven to', cut.length ? 'fail' : 'ok', cut.length ? `${cut.length} cut off` : 'all reached', 'Streets that could be driven to and from today and no longer can. Streets that are already loose ends on the map are left out.', cut);
  // 2. new and changed streets fit between the buildings
  const g = buildingGrid(view), tight = []; let seen = 0; for (const r of view.source) { if (!view.touched.has(r.id) || r.closed || r.bridge) continue; const room = streetRoom(r, g); if (room == null) continue; seen++; const need = needsWidth(r); if (need > room + 0.2) tight.push([r.id, need, room]); }
  if (view.touched.size) add('fit', 'Changed streets fit between buildings', tight.length ? 'fail' : seen ? 'ok' : 'none', tight.length ? `${tight.length} too wide, worst by ${Math.max(...tight.map((t) => t[1] - t[2])).toFixed(1)} m` : seen ? `${seen} checked` : 'no buildings alongside', 'Lanes, footpaths (1.5 m each side if not set), cycle tracks and parking, against the gap between buildings on both sides. Plot boundaries are not on the map, so a street that fits here may still need land.', tight.map((t) => t[0]));
  // 3. buildings in the way of a new street
  const hit = new Set(); for (const r of view.source) if (r.added && !r.bridge) for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i]; for (const q of view.buildings) { if (hit.has(q.id)) continue; for (let k = 0; k < q.ring.length; k++) if (cross(a, b, q.ring[k], q.ring[(k + 1) % q.ring.length])) { hit.add(q.id); break; } } }
  if (view.source.some((r) => r.added)) add('clear', 'New streets are clear of buildings', hit.size ? 'fail' : 'ok', hit.size ? `${hit.size} in the way` : 'clear', 'Buildings the centre line of a new street runs through.', [...hit]);
  // 4. plots
  if (facts.length) {
    const bad = facts.filter(([, f]) => f.notes.length && f.gfa < f.asked * f.area * 0.98 && f.asked), far = facts.filter(([p]) => { const c = centroid(p.ring); return !view.source.some((r) => !r.closed && nearest(r.pts, c[0], c[1]).d < Math.sqrt(Math.abs(p.ring.length ? f_area(p.ring) : 0)) + 14); });
    add('plots', 'Plots hold what is asked of them', bad.length ? 'warn' : 'ok', bad.length ? `${bad.length} fall short` : `${facts.length} checked`, 'Whether the floor space asked for fits inside the setbacks, coverage and height set on each plot.', bad.map(([p]) => p.id));
    add('street', 'Every plot has a street', far.length ? 'fail' : 'ok', far.length ? `${far.length} without` : 'all served', 'A plot with no street next to it cannot be reached by people, bins or fire engines.', far.map(([p]) => p.id));
    const over = facts.filter(([p]) => view.source.some((r) => !r.closed && !r.bridge && r.pts.some((q, i) => i && crosses(r.pts[i - 1], q, p.ring)))); if (over.length) add('over', 'Plots keep off the streets', 'fail', `${over.length} on a street`, 'A plot that lies across a street that is still open. Close or move the street, or redraw the plot.', over.map(([p]) => p.id));
    const ppl = facts.reduce((s, [, f]) => s + f.people, 0), park = facts.reduce((s, [, f]) => s + f.park, 0); if (ppl) add('green', 'Park space for new residents', park / ppl >= 10 ? 'ok' : park / ppl >= 3 ? 'warn' : 'fail', `${(park / ppl).toFixed(1)} m² each`, 'New park area over new residents. 10 to 12 m² of open space a person is the figure India’s URDPFI guidelines use for a whole town; a single site can lean on parks nearby.', []);
  }
  // 5. walking
  const names = { transit: 'a transit stop', food: 'a food shop', school: 'a school', park: 'a park' };
  for (const k in names) { const q = walk.kinds[k], v = q.share10; add('walk-' + k, `10 minutes’ walk to ${names[k]}`, !q.places ? 'none' : v >= 0.8 ? 'ok' : v >= 0.5 ? 'warn' : 'fail', q.places ? `${Math.round(v * 100)} % of buildings` : 'none on the map', 'Share of buildings within 10 minutes on foot (4.8 km/h) along streets and paths. Places just outside the area are not counted, and OpenStreetMap may not have them all.', []); }
  return out;
}
/** Does this piece of street run through the plot, more than just along its edge? */
function crosses(a, b, ring) { for (let k = 1; k < 8; k++) { const p = [a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8]; if (inRing(p, ring) && nearest([...ring, ring[0]], p[0], p[1]).d > 3) return true; } return false; }
const f_area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
export { CLASSES };
