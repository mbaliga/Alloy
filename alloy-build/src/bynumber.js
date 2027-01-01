// The building without a pointer: a list of its parts to choose from, a face pushed by a typed distance, a door or window at a typed distance from a
// corner. Everything is an ordinary control with a name, and does what the tools do.
import { TYPES, usualOf } from './doc.js';
import { mostOf, RUN } from './size.js';
import { partsByLevel, facesOf, openingFrom, wallFrom, lineOf, placeOf, placeAt, outlineOf } from './place.js';

/** ui: { h, ib, field, opts, sizeInput, commit, say, select, model(), units(), stack(), level(), side(): the panel } */
export function createByNumber(ui) {
  const { h, ib, field, opts, sizeInput } = ui, P = { face: '', by: '', push: false, open: false, place: false, wall: false, type: 'door', from: 'start', d: '', w: '', side: 'left', long: '', off: '' };
  const toTop = () => { const t = ui.side().querySelector('h2'); if (t) { t.tabIndex = -1; t.focus(); } };
  const btn = (text, click) => h('button', { type: 'button', className: 'btn', text, on: { click } }), fold = (k, title, ...kids) => { const d = h('details', { open: P[k] }, h('summary', { text: title }), ...kids); d.addEventListener('toggle', () => { P[k] = d.open; }); return d; };

  /** The list of parts, level by level, the one in hand open. */
  function list(p, close) {
    const L = partsByLevel(ui.model()); p.replaceChildren(h('h2', {}, 'Parts', ib('close', 'Close the list', close)), ...L.map((l) => h('details', { open: l.id === ui.level() || L.length === 1 }, h('summary', { text: `${l.name}, ${l.parts.length} ${l.parts.length === 1 ? 'part' : 'parts'}` }), h('ul', { className: 'parts', 'aria-label': `Parts on ${l.name}` }, ...l.parts.map((x) => h('li', {}, h('button', { type: 'button', text: x.line, 'data-id': x.id, on: { click: () => { ui.select([x.id]); toTop(); } } })))))));
  }
  /** For the one part that is chosen: push a face by a number and, on a wall, add an opening. */
  function extra(o) {
    if (o.locked) return []; const F = facesOf(o, ui.model().doc.site.north), out = []; if (!F.some(([k]) => k === P.face)) P.face = F[0]?.[0] || '';
    if (F.length) out.push(fold('push', 'Push a face by number', field('Face', opts(F.map(([k]) => k), P.face, (v) => { P.face = v; }, (k) => F.find((f) => f[0] === k)[1])), field('Outward by', sizeInput(P.by, (v) => { P.by = v; return true; }, { plain: true, most: RUN }), 'A minus sign pushes it in'), h('div', { className: 'row' }, btn('Push', () => { if (!P.by) return ui.say('Type how far first', true); ui.commit([{ op: 'push', id: o.id, face: P.face, by: P.by, stack: ui.stack() }]); }))));
    const at = placeOf(o); if (at) out.push(fold('place', 'Place it by number', ...['Across', 'Up the plan'].map((t, k) => field(t, sizeInput(at.at[k], (v) => (typeof v === 'number' ? !!ui.commit([placeAt(o, k, v)]) : false), { plain: true, most: Math.max(RUN, Math.abs(at.at[k])) }), `From the plan’s zero point to ${at.what}. A minus sign goes ${k ? 'down' : 'to the left'}`))));
    const own = outlineOf(o); if (own) out.push(h('div', { className: 'row' }, btn('Give it its own outline', () => { if (ui.commit([own])) ui.say('It no longer follows the walls. Push its edges, or change this back'); })));
    if ((o.type === 'slab' || o.type === 'roof') && !o.auto) out.push(h('div', { className: 'row' }, btn('Follow the walls', () => { ui.commit([{ op: 'set', id: o.id, set: { pts: null } }]); })));
    if (o.type === 'wall') out.push(fold('open', 'Add a door or window', field('What', opts(['door', 'window'], P.type, (v) => { P.type = v; }, (v) => TYPES[v].label)), field('Measured from', opts(['start', 'end'], P.from, (v) => { P.from = v; }, (v) => (v === 'start' ? 'Its start' : 'Its far end'))), field('From the corner', sizeInput(P.d, (v) => { P.d = v; return true; }, { plain: true, most: RUN }), 'From the corner of the room to the edge of the opening'), field('Width', sizeInput(P.w, (v) => { if (v !== '' && !(v > 0)) return false; P.w = v; return true; }, { plain: true, placeholder: 'usual', most: mostOf(P.type, 'w') })), h('div', { className: 'row' }, btn('Add', () => {
      const r = openingFrom(ui.model().byId.get(o.id), P.type, P.d || 0, P.from, P.w ? { w: P.w } : {}, {}, ui.units()); if (r.why) return ui.say(r.why, true); const ids = ui.commit([r.op]); if (ids?.length) { ui.select(ids); toTop(); }
    }))));
    if (o.type === 'wall' && !o.path.arc) { const N = Object.fromEntries(facesOf(o, ui.model().doc.site.north)); out.push(fold('wall', 'Start a wall from it', field('On its', opts(['left', 'right'], P.side, (v) => { P.side = v; }, (v) => (N[v] || v).replace(/^S/, 's'))), field('Measured from', opts(['start', 'end'], P.from, (v) => { P.from = v; }, (v) => (v === 'start' ? 'Its start' : 'Its far end'))), field('Starts from the corner', sizeInput(P.off, (v) => { P.off = v; return true; }, { plain: true, most: RUN }), 'From the corner of the room to the new wall'), field('Length', sizeInput(P.long, (v) => { if (v !== '' && !(v > 0)) return false; P.long = v; return true; }, { plain: true, placeholder: 'to the wall across', most: RUN })), h('div', { className: 'row' }, btn('Add the wall', () => {
      const r = wallFrom(ui.model().byId.get(o.id), P.off || 0, P.from, P.side === 'left' ? 1 : -1, P.long || 0, usualOf(ui.units()).inner, ui.units()); if (r.why) return ui.say(r.why, true); const ids = ui.commit([r.op]); if (ids?.length) { ui.select(ids); toTop(); }
    })))); }
    return out;
  }
  return { toTop, list, extra, label: (o) => lineOf(o, ui.units(), ui.model().doc.site.north) };
}
