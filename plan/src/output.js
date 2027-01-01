// Files that leave Plan. Anything made from OpenStreetMap carries its credit and licence with it.
import { gridOf } from './geo.js';
import { MEASURES } from './study.js';
import { roundAt, cornersOf } from './doc.js';

export function toGeoJSON(project, view, facts, net = null) {
  const P = gridOf(project.base), c = ([x, y]) => { const [la, lo] = P.from(x, y); return [Math.round(lo * 1e7) / 1e7, Math.round(la * 1e7) / 1e7]; }, F = [], osm = project.base.source.licence;
  for (const r of view.source) F.push({ type: 'Feature', id: r.id, properties: { layer: 'street', name: r.name, class: r.cls, lanes_along: r.f, lanes_against: r.b, speed_kmh: r.speed, closed: !!r.closed, new: !!r.added, changed: view.touched.has(r.id), ...(view.fixed.has(r.id) ? { corrected: true } : {}), ...(r.bridge ? { bridge: true } : {}), ...(r.foot != null ? { footpath_m: r.foot } : {}), ...(r.cycle ? { cycle_m: r.cycle } : {}) }, geometry: { type: 'LineString', coordinates: r.pts.map(c) } });
  for (const r of view.roads) if (r.ring) F.push({ type: 'Feature', id: r.id, properties: { layer: 'roundabout', lanes_round: r.f || r.b, speed_kmh: r.speed, new: true }, geometry: { type: 'LineString', coordinates: r.pts.map(c) } }); // the ring itself; the streets above are as drawn, without it
  const done = new Set(), ats = [...new Set([...view.set, ...[...view.fixed].filter((id) => id[0] === 'j' && view.source.some((r) => r.nodes.includes(id.slice(1)))).map((id) => id.slice(1))])]; for (const at of ats) for (const k of cornersOf(view, net, at)) done.add(k); // what an option sets, and what was corrected on the map under it
  for (const j of net?.junctions || []) { if (j.ways < 3) continue; const l = cornersOf(view, net, j.key); if (l.some((k) => done.has(k))) continue; for (const k of l) done.add(k); ats.push(j.setAt ?? j.key); } // then every other one as it stands, a crossing with several corners once
  for (const at of ats) {
    const k = view.control[at] || {}, j = net?.byKey.get(at), r = view.source.find((q) => q.nodes.includes(at)), q = roundAt(view, at), p = q ? [q.x, q.y] : r?.pts[r.nodes.indexOf(at)]; if (!p) continue;
    F.push({ type: 'Feature', id: 'j' + at, properties: { layer: 'junction', control: { signal: 'signals', priority: 'give way', allway: 'all give way', roundabout: 'roundabout' }[k.type || j?.control] || 'none', changed: view.set.has(at) && project.active !== 'today', ...(view.fixed.has('j' + at) ? { corrected: true } : {}), ...(j?.main && j.control === 'priority' ? { main_road: j.main.name || j.main.id } : {}), ...(j?.plan && k.type !== 'roundabout' ? { cycle_s: j.plan.cycle, green_s: j.plan.phases.map((q) => q.green), phasing: j.plan.style, offset_s: j.plan.offset } : {}) }, geometry: { type: 'Point', coordinates: c(p) } });
  }
  for (const [p, f] of facts) F.push({ type: 'Feature', id: p.id, properties: { layer: 'plot', name: p.name || '', use: p.use, floor_space_ratio: p.far, floors: f.floors, height_m: f.height, floor_area_m2: Math.round(f.gfa), homes: f.homes, jobs: f.jobs }, geometry: { type: 'Polygon', coordinates: [[...p.ring, p.ring[0]].map(c)] } });
  return { type: 'FeatureCollection', name: `${project.name}, ${project.options.find((o) => o.id === project.active).name}`, ...(osm ? { attribution: project.base.source.credit, licence: `Street data ${osm}. If you publish this file, that part must stay under ${osm}.` } : {}), features: F };
}
/** streets: { optionId: streetShift() }. Named streets follow the measures, with the same columns, then whose map it is. It opens with the mark that tells Excel the letters are UTF-8. */
export function toCsv(project, table, streets = {}) {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`, rows = [['Measure', 'Unit', ...project.options.filter((o) => table[o.id]).flatMap((o) => [o.name, `${o.name} 95 % ±`, ...(o.id === 'today' ? [] : [`${o.name} change`, `${o.name} verdict`])])]];
  for (const k in MEASURES) rows.push([MEASURES[k].label, MEASURES[k].unit, ...project.options.filter((o) => table[o.id]).flatMap((o) => { const m = table[o.id][k]; return [m.mean.toFixed(2), Number.isFinite(m.ci) ? m.ci.toFixed(2) : '', ...(o.id === 'today' ? [] : [m.diff?.toFixed(2) ?? '', m.verdict || ''])]; })]);
  rows.push(['Vehicles taken off after being stuck', 'a run', ...project.options.filter((o) => table[o.id]).flatMap((o) => [(table[o.id].stuck || 0).toFixed(1), '', ...(o.id === 'today' ? [] : [((table[o.id].stuck || 0) - (table.today?.stuck || 0)).toFixed(1), table[o.id].locked ? 'traffic locks up' : ''])])]);
  const row = (g) => `${g.key}|${g.name}`, some = [...new Map(Object.values(streets).flat().map((g) => [row(g), g])).values()], opts = project.options.filter((o) => table[o.id]), sm = new Map(Object.entries(streets).map(([id, l]) => [id, new Map(l.map((g) => [row(g), g]))])); for (const g of some) if (g.name) rows.push([`Vehicles on ${g.name}`, 'an hour', ...opts.flatMap((o) => { if (o.id === 'today') return [g.fresh ? '' : g.was.toFixed(0), '']; const q = sm.get(o.id)?.get(row(g)); return q ? [q.now.toFixed(0), Number.isFinite(q.ci) ? q.ci.toFixed(0) : '', q.diff.toFixed(0), q.verdict || 'no clear change'] : ['', '', '', '']; })]);
  const src = project.base.source; if (src.credit) rows.push(['Street data', `${src.credit}${src.licence ? `, ${src.licence}` : ''}`]);
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
