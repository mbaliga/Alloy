// Everything on the map that can be chosen, as a list to search: the way to a street, a junction, a plot or a way in without a pointer.
import { CLASSES } from './osm.js';
import { USES } from './zoning.js';
import { lineLength, centroid, area } from './geo.js';

const CONTROL = { signal: 'Signals', priority: 'Give way', allway: 'All give way', roundabout: 'Roundabout', none: 'Junction' }, uniq = (l) => [...new Set(l.filter(Boolean))];
export const KINDS = { homes: 'Homes', shops: 'Shop', offices: 'Offices', school: 'School', civic: 'Public building', industry: 'Industry', minor: 'Outbuilding' };
/** [{ key, name, note, at: [x, y], sel }], streets first. sel is what the map would have picked at that spot. */
export function findable({ view, net, facts, demand }) {
  const [x0, y0, x1, y1] = view.box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, side = ([x, y]) => { const ew = (x - cx) / (x1 - x0), ns = (y - cy) / (y1 - y0), w = [ns > 0.17 ? 'north' : ns < -0.17 ? 'south' : '', ew > 0.17 ? 'east' : ew < -0.17 ? 'west' : ''].filter(Boolean); return w.length ? w.join('-') : 'centre'; }, out = [], by = new Map();
  for (const r of view.source) if (!r.ring) { const k = r.name || r.id, e = by.get(k) || { r, L: 0, n: 0, top: 0 }; const L = lineLength(r.pts); e.L += L; e.n++; if (L > e.top) { e.top = L; e.r = r; } by.set(k, e); }
  for (const [k, e] of by) { const r = e.r, at = r.pts[Math.floor(r.pts.length / 2)], kind = CLASSES[r.cls].label; out.push({ key: 's:' + k, group: 'Street', name: r.name || `${kind} with no name`, note: `${r.name ? `${kind}, ` : ''}${Math.round(e.L)} m, ${side(at)}${r.closed ? ', closed to cars' : ''}`, at, sel: { kind: 'street', ids: [r.id], name: r.name }, rank: CLASSES[r.cls].rank }); }
  out.sort((a, b) => !!b.sel.name - !!a.sel.name || a.name.localeCompare(b.name) || b.rank - a.rank); const names = (l) => uniq(l.map((q) => q.name)).slice(0, 3).join(' / '), J = [];
  for (const j of net.junctions) { if (j.gate || j.ways < 3 || j.control === 'roundabout') continue; J.push({ key: 'j:' + j.key, group: 'Junction', name: names([...j.ins, ...j.outs]) || 'Junction with no name', note: `${CONTROL[j.control]}, ${side([j.x, j.y])}`, at: [j.x, j.y], sel: { kind: 'junction', at: j.key, x: j.x, y: j.y, r: 13 } }); }
  for (const q of view.rounds || []) J.push({ key: 'j:' + q.at, group: 'Junction', name: names(view.source.filter((r) => r.nodes.includes(q.at))) || 'Junction with no name', note: `Roundabout, ${side([q.x, q.y])}`, at: [q.x, q.y], sel: { kind: 'junction', at: q.at, x: q.x, y: q.y, r: q.r + 6 } });
  out.push(...J.sort((a, b) => a.name.localeCompare(b.name)));
  for (const [p, f] of facts) { const c = centroid(p.ring); out.push({ key: 'p:' + p.id, group: 'Plot', name: p.name || USES[p.use].label, note: `Plot, ${Math.round(f.area).toLocaleString('en')} m², ${side(c)}`, at: c, sel: { kind: 'plot', ids: [p.id] } }); }
  for (const g of demand.gates) out.push({ key: 'g:' + g.key, group: 'Way in', name: g.name || 'Way in and out', note: `Way in and out, ${side([g.x, g.y])}, ${g.counted ? 'your count' : 'a guess'}`, at: [g.x, g.y], sel: { kind: 'gate', at: g.key, x: g.x, y: g.y, r: 13 } });
  view.buildings.forEach((b) => { const c = centroid(b.ring); out.push({ key: 'b:' + b.id, group: 'Building', name: b.name || KINDS[b.use] || 'Building', note: `Building, ${b.levels} floor${b.levels === 1 ? '' : 's'}, ${Math.round(Math.abs(area(b.ring))).toLocaleString('en')} m², ${side(c)}`, at: c, sel: { kind: 'building', ids: [b.id] } }); });
  return out;
}
const plain = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
/** The ones that hold every word typed, in the name, the kind or the note. */
export const search = (list, q) => { const w = plain(q || '').split(/[\s,/]+/).filter(Boolean); return w.length ? list.filter((e) => { const t = plain(`${e.group} ${e.name} ${e.note}`); return w.every((x) => t.includes(x)); }) : list; };
