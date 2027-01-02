// Everything on the map that can be chosen, as a list to search: the way to a street, a junction, a plot or a way in without a pointer.
import { CLASSES } from './osm.js';
import { USES } from './zoning.js';
import { lineLength, centroid, area } from './geo.js';
import { streetKeys, goesOne } from './street.js';
import { carries } from './study.js';
import { PLACES, wayText } from './doc.js';
import { spanOf } from './network.js';

const CONTROL = { signal: 'Signals', priority: 'Give way', allway: 'All give way', roundabout: 'Roundabout', none: 'Junction' }, uniq = (l) => [...new Set(l.filter(Boolean))];
export const KINDS = { homes: 'Homes', shops: 'Shop', offices: 'Offices', school: 'School', civic: 'Public building', industry: 'Industry', minor: 'Outbuilding', parking: 'Car park', empty: 'Not in use' };
/** ", one-way, towards the north": said of a street that goes one way over its whole length. The two sides of a divided road go two ways. */
function oneWayText(all) { const way = goesOne(all); return way ? `, one-way${wayText(all, way > 0)}` : ''; }
/** [{ key, name, note, at: [x, y], sel }], streets first. sel is what the map would have picked at that spot. */
export function findable({ view, net, facts, demand }) {
  const [x0, y0, x1, y1] = view.box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, side = ([x, y]) => { const ew = (x - cx) / (x1 - x0), ns = (y - cy) / (y1 - y0), w = [ns > 0.17 ? 'north' : ns < -0.17 ? 'south' : '', ew > 0.17 ? 'east' : ew < -0.17 ? 'west' : ''].filter(Boolean); return w.length ? w.join('-') : 'centre'; }, out = [], by = new Map(), keys = streetKeys(view.source), parts = [];
  for (const r of view.source) if (!r.ring) { const k = keys.get(r.id), e = by.get(k) || { r, L: 0, n: 0, top: 0, all: [] }; e.all.push(r); const L = lineLength(r.pts); e.L += L; e.n++; if (L > e.top) { e.top = L; e.r = r; } by.set(k, e); }
  for (const [k, e] of by) { const r = e.r, at = r.pts[Math.floor(r.pts.length / 2)], kind = CLASSES[r.cls].label; out.push({ key: 's:' + k, group: 'Street', name: r.name || `${kind} with no name`, note: `${r.name ? `${kind}, ` : ''}${Math.round(e.all.some((q) => q.half) ? [...carries(e.all).values()].reduce((a, v) => a + v, 0) : e.L)} m, ${side(at)}${oneWayText(e.all)}${e.all.every((q) => q.closed) ? ', closed to cars' : ''}`, at, sel: { kind: 'street', ids: [r.id], name: r.name }, rank: CLASSES[r.cls].rank }); }
  out.sort((a, b) => !!b.sel.name - !!a.sel.name || a.name.localeCompare(b.name) || b.rank - a.rank); const names = (l) => uniq(l.map((q) => q.name)).slice(0, 3).join(' / '), J = [], meets = (r, n) => names(view.source.filter((q) => q !== r && q.name !== r.name && q.nodes.includes(n)));
  for (const e of by.values()) if (e.r.name && e.n > 1) for (const r of e.all) { const a = meets(r, r.nodes[0]), b = meets(r, r.nodes[r.nodes.length - 1]), at = r.pts[Math.floor(r.pts.length / 2)]; parts.push({ key: 'r:' + r.id, group: 'Piece', name: r.name, note: `One piece, ${Math.round(lineLength(r.pts))} m, ${a && b ? `from ${a} to ${b}` : a || b ? `at ${a || b}` : side(at)}`, at, sel: { kind: 'street', ids: [r.id], name: r.name } }); }
  const listed = new Set(); for (const j of net.junctions) { if (j.gate || j.ways < 3 || j.control === 'roundabout' || j.crossing.some((n) => listed.has(n))) continue; for (const n of j.crossing) listed.add(n); const c = spanOf(j); J.push({ key: 'j:' + j.key, group: 'Junction', name: names([...j.ins, ...j.outs]) || 'Junction with no name', note: `${CONTROL[j.control]}${j.main?.name && j.control === 'priority' ? `, ${j.main.name} goes first` : ''}, ${side([c.x, c.y])}`, at: [c.x, c.y], sel: { kind: 'junction', at: j.key, ...c } }); } // the corners of a divided road are one crossing, and one line
  for (const q of view.rounds || []) J.push({ key: 'j:' + q.at, group: 'Junction', name: names(view.source.filter((r) => r.nodes.some((k) => k === q.at || q.nodes?.includes(k)))) || 'Junction with no name', note: `Roundabout, ${side([q.x, q.y])}`, at: [q.x, q.y], sel: { kind: 'junction', at: q.at, x: q.x, y: q.y, r: q.r + 6 } });
  out.push(...J.sort((a, b) => a.name.localeCompare(b.name)));
  for (const [p, f] of facts) { const c = centroid(p.ring); out.push({ key: 'p:' + p.id, group: 'Plot', name: p.name || USES[p.use].label, note: `Plot, ${Math.round(f.area).toLocaleString('en')} m², ${side(c)}`, at: c, sel: { kind: 'plot', ids: [p.id] } }); }
  for (const g of demand.gates) out.push({ key: 'g:' + g.key, group: 'Way in', name: g.name || 'Way in and out', note: `Way in and out, ${side([g.x, g.y])}, ${g.counted ? 'your count' : 'a guess'}`, at: [g.x, g.y], sel: { kind: 'gate', at: g.key, x: g.x, y: g.y, r: 13 } });
  for (const p of view.places) if (!/^(park|school):/.test(p.id)) out.push({ key: 'k:' + p.id, group: 'Place', name: p.name || PLACES[p.kind], note: `${PLACES[p.kind]}${p.added ? ', added' : ''}, ${side([p.x, p.y])}`, at: [p.x, p.y], sel: { kind: 'place', ids: [p.id] } });
  out.push(...parts.sort((a, b) => a.name.localeCompare(b.name)));
  view.buildings.forEach((b) => { const c = centroid(b.ring); out.push({ key: 'b:' + b.id, group: 'Building', name: b.name || KINDS[b.use] || 'Building', note: `Building, ${b.levels} floor${b.levels === 1 ? '' : 's'}, ${Math.round(Math.abs(area(b.ring))).toLocaleString('en')} m², ${side(c)}`, at: c, sel: { kind: 'building', ids: [b.id] } }); });
  return out;
}
const plain = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
/** The ones that hold every word typed, in the name, the kind or the note. */
export const search = (list, q) => { const w = plain(q || '').split(/[\s,/]+/).filter(Boolean); return w.length ? list.filter((e) => { const t = plain(`${e.group} ${e.name} ${e.note}`); return w.every((x) => t.includes(x)); }) : list; };
