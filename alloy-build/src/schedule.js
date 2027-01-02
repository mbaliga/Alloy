// Lists that come from the model: rooms with their targets, doors and windows by size, materials by volume.
import { MATERIALS } from './doc.js';
import { compass, missing, lights, OPEN } from './resolve.js';
import { mul } from './geom.js';
import { dormerPane } from './parts.js';
import { isBulk, volumes, sharedNote } from './volumes.js';
import { plotRows, inRow, plotNote, plotUnsure, plotRule } from './land.js';
import { fmtLen } from './drawings.js';
import { inWords } from './words.js';

export function rooms(model) {
  const T = model.doc.targets, out = [];
  for (const l of model.levels) for (const r of l.rooms) {
    const over = model.levels.flatMap((x) => x.rooms.filter((q) => q !== r && lights(q) === r)), all = r.open ? [r] : [r, ...over], glass = [...new Set(all.flatMap((q) => q.openings))].filter((o) => o.type === 'window' || o.kind === 'sliding').reduce((s, o) => s + o.lit.reduce((t, k) => t + (all.includes(k.room) ? (k.s1 - k.s0) * k.clear : 0), 0) / 1e6, all.reduce((s, q) => s + q.glass, 0)), min = r.use === 'habitable' ? T.habitable : r.use === 'kitchen' ? T.kitchen : 0, lit = r.use === 'habitable' || r.use === 'kitchen';
    const flags = []; if (r.gaps?.length) flags.push('Not closed all round'); if (min && r.area < min - 0.005) flags.push(`Under the ${model.doc.units === 'ft' ? `${Math.round(min * 10.7639)} sq ft` : `${min} m²`} target`); if (lit && glass / r.area < T.glazing - 0.0005) flags.push(glass ? `Windows are ${Math.floor(1000 * glass / r.area) / 10}% of the floor. Target ${Math.round(T.glazing * 100)}%` : 'No window to the outside'); if (r.open) flags.push(`${OPEN[r.open]}: not in the totals`); else if (!r.openings.some((o) => o.type === 'door')) flags.push('No door');
    out.push({ id: r.id, level: l.id, levelName: l.name, name: r.name, use: r.use, area: r.area, open: r.open, perimeter: r.perimeter, glazing: glass / r.area, glass, flags, room: r });
  }
  return out;
}
/** Doors or windows by mark. The marks live in the document, so a list printed last month still holds. */
export function openings(model, type) {
  const g = new Map();
  for (const o of model.items) if (o.type === type) { const k = o.src.mark; if (!g.has(k)) g.set(k, { mark: k, w: o.w, h: o.h, sill: o.sill, kind: o.kind, ids: [], faces: new Set() }); const e = g.get(k); e.ids.push(o.id); for (const k of new Set(o.lit.map((x) => x.out))) e.faces.add(compass(mul(o.n, k), model.doc.site.north)); }
  if (type === 'window') for (const o of model.items) if (o.type === 'dormer') { const p = dormerPane(o), k = o.src.mark; if (!p || !k) continue; if (!g.has(k)) g.set(k, { mark: k, w: p.w, h: p.h, sill: null, kind: 'dormer', ids: [], faces: new Set() }); const e = g.get(k); e.ids.push(o.id); e.faces.add(compass(p.n, model.doc.site.north)); } // the window in a dormer. It stands in the roof, so it has no sill above a floor
  return [...g.values()].sort((a, b) => a.mark.slice(1) - b.mark.slice(1)).map((e) => ({ count: e.ids.length, ...e, faces: [...e.faces] }));
}
/** Volumes by part and material. They add up to what is there: what two parts share is counted once (volumes.js). */
export function materials(bodies) {
  const g = new Map(), V = volumes(bodies); for (const b of bodies) if (isBulk(b)) { const k = b.role + '|' + b.mat; g.set(k, (g.get(k) || 0) + V.of(b) / 1e9); }
  return [...g].map(([k, v]) => { const [role, m] = k.split('|'); return { role, mat: m, label: MATERIALS[m]?.label || m, volume: v }; }).sort((a, b) => b.volume - a.volume);
}
/** Floor area inside the walls and over them. A void or a courtyard is in neither, nor is the part of a room that has no floor under it. */
export function totals(model) {
  const all = model.levels.flatMap((l) => l.rooms), floor = all.reduce((t, r) => t + (r.open ? 0 : r.area), 0), none = all.reduce((t, r) => t + (r.open ? r.area : (r.gross ?? r.area) - r.area), 0), built = model.levels.reduce((s, l) => s + l.tops.reduce((t, o) => t + Math.abs(o.reduce((a, p, i) => { const q = o[(i + 1) % o.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2), 0) / 1e6, 0) - none;
  return { carpet: floor, built, levels: model.levels.length };
}
const q = (v) => (/[",\n]/.test(String(v)) || /^[=+\-@]/.test(String(v)) && isNaN(v) ? `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : String(v));
/** The lists as a table in the building's unit: square metres and millimetres, or square feet and inches. */
export function csv(model, bodies) {
  const ft = model.doc.units === 'ft', U = ft ? { area: 'sq ft', run: 'ft', size: 'in', vol: 'cu ft' } : { area: 'm2', run: 'm', size: 'mm', vol: 'm3' }, A = (v) => (ft ? v * 10.7639 : v).toFixed(2), R = (v) => (ft ? v / 0.3048 : v).toFixed(2), Z = (v) => (ft ? Math.round(v / 25.4 * 16) / 16 : Math.round(v)), V = (v, n) => (ft ? v * 35.3147 : v).toFixed(n);
  const L = [['Rooms'], ['Level', 'Room', 'Use', `Area ${U.area}`, `Perimeter ${U.run}`, `Window ${U.area}`, 'Notes'], ...rooms(model).map((r) => [r.levelName, r.name, r.use, A(r.area), R(r.perimeter), A(r.glass), r.flags.join('; ')]), [],
    ['Doors'], ['Mark', 'Count', `Width ${U.size}`, `Height ${U.size}`, 'Kind', 'Ids'], ...openings(model, 'door').map((d) => [d.mark, d.count, Z(d.w), Z(d.h), d.kind, d.ids.join(' ')]), [],
    ['Windows'], ['Mark', 'Count', `Width ${U.size}`, `Height ${U.size}`, `Sill ${U.size}`, 'Faces', 'Ids'], ...openings(model, 'window').map((d) => [d.mark, d.count, Z(d.w), Z(d.h), d.sill == null ? 'in a dormer' : Z(d.sill), d.faces.join(' '), d.ids.join(' ')]), [],
    ['Materials'], ['Element', 'Material', `Volume ${U.vol}`], ...materials(bodies).map((m) => [m.role, m.label, V(m.volume, 3)]),
    ...[sharedNote(bodies), missing(model)].filter(Boolean).flatMap((n) => [[], [inWords(n, model.doc)]])];
  const P = plotRows(model); if (P) {
    const nums = (x) => { const n = x.what === 'height' || x.what === 'side' ? inRow(x, ft ? 1 / 0.3048 : 1, 2, ft ? 2 : 3) : inRow(x, 1, 3); return [n.value, n.limit ?? (x.unset ? 'not set' : '')]; };
    L.unshift(['Plot'], ['What', 'Used', 'Limit', 'Inside the limit', 'Note'], [`Area ${U.area}`, A(P.area), '', '', ''], ...P.rows.map((x) => [x.what === 'side' ? `From side ${x.side} (${x.faces}) ${U.run}` : { coverage: 'Ground covered', far: 'Floor space ratio', height: `Height to the highest point ${U.run}` }[x.what], ...nums(x), x.ok == null ? '' : x.ok ? 'yes' : 'no', plotNote(x, (v) => fmtLen(v, model.doc.units))]), ...(P.dig && !P.dig.why ? [[`Dug out ${U.vol}`, V(P.dig.cut, 1), '', '', ''], [`Filled ${U.vol}`, V(P.dig.fill, 1), '', '', '']] : []), ...[plotUnsure(P), ...plotRule(model.doc.units)].filter(Boolean).map((t) => [t]), []);
  }
  return L.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
