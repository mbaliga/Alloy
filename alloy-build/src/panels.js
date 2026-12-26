// Panels that are only markup and ops: the choices of a tool, what can be done with a selection, wall types, and a drawing under the model.
import { TYPES, MATERIALS, BUILDS, clone } from './doc.js';
import { icon } from './icons.js';

/** ui: { h, ib, field, opts, sizeInput, cap, len, dialog, confirmBox, commit, doc(), say, blip, inMm(text): a size whose bare number is in mm } */
export function createPanels(ui) {
  const { h, ib, field, opts, sizeInput, cap, len, dialog, commit, doc } = ui, mats = Object.keys(MATERIALS), mat = (k) => MATERIALS[k].label;
  const thick = (L) => L.reduce((s, l) => s + l.t, 0);
  /** Every wall type to choose from: the document's own, then the ready ones it does not have yet. */
  const types = () => { const d = doc(); return [...d.builds.map((b) => [b.id, b.name]), ...Object.entries(BUILDS).filter(([k]) => !d.builds.some((b) => b.id === k)).map(([k, b]) => [k, b.name])]; };
  const nameOf = (v) => types().find(([k]) => k === v)?.[1] || v;
  const skin = (L) => h('div', { className: 'skin', title: 'Outside on the left' }, ...L.map((l) => h('i', { style: `flex:${l.t};background:${MATERIALS[l.mat].color}` })));

  /** The build-up of one wall type. `then` runs when it changed. */
  function wallType(id) {
    const b = doc().builds.find((x) => x.id === id); if (!b) return; const L = clone(b.layers), keep = (more = {}) => { if (commit([{ op: 'set_build', id, layers: L, ...more }])) wallType(id); }, used = doc().elements.filter((e) => e.build === id).length;
    dialog(b.name, (d) => [skin(L), h('p', { className: 'dim', style: 'margin:0 0 8px', text: `${len(thick(L))} thick, from the outside in${used ? `  /  ${used} ${used > 1 ? 'walls change' : 'wall changes'} with it` : ''}` }), ...L.map((l, i) => h('div', { className: 'lay' }, opts(mats, l.mat, (v) => { l.mat = v; keep(); }, mat), h('input', { value: l.t, inputMode: 'text', enterKeyHint: 'done', autocomplete: 'off', 'aria-label': 'Thickness in mm', on: { keydown: (e) => { if (e.key === 'Enter') e.target.blur(); }, change: (e) => { const v = ui.inMm(e.target.value); if (!(v > 0)) { e.target.classList.add('err'); return; } l.t = v; keep(); } } }), L.length > 1 ? ib('close', 'Remove this layer', () => { L.splice(i, 1); keep(); }) : h('span'))),
      h('div', { className: 'row', style: 'margin:10px 0 14px' }, h('button', { className: 'btn', html: icon('plus') + 'Inside layer', on: { click: () => { L.push({ mat: 'board', t: 13 }); keep(); } } }), h('button', { className: 'btn', html: icon('plus') + 'Outside layer', on: { click: () => { L.unshift({ mat: 'insulation', t: 50 }); keep(); } } })), field('Name', h('input', { value: b.name, on: { change: (e) => keep({ name: e.target.value.trim() || b.name }) } })),
      h('div', { className: 'row' }, h('button', { className: 'btn', text: 'Make a copy of this type', on: { click: () => { const n = commit([{ op: 'set_build', name: `${b.name} 2`, layers: L }]); if (n) wallType(doc().builds.at(-1).id); } } }), !used && h('button', { className: 'btn danger', text: 'Remove', on: { click: () => { if (commit([{ op: 'remove_build', id }])) d.close(); } } }))]);
  }
  /** The type field of one or more walls. */
  const buildField = (e, set) => field('Type', opts(['', ...types().map((t) => t[0])], e.build || '', (v) => { if (set(v) && v) ui.say(`${nameOf(v)}. Edit its layers below`); }, (v) => (v ? nameOf(v) : 'One material')), 'A wall made of layers. Its layers set the thickness, the hatch in the plan and the materials in the lists');

  // ── the choices of the tool in hand
  const seg = (list, v, set) => list.map(([k, l]) => h('button', { type: 'button', className: k === v ? 'on' : '', 'aria-pressed': k === v, text: l, on: { click: () => { set(k); ui.blip(620); } } })), gap = () => h('span', { className: 'gap' }), lab = (t) => h('span', { className: 'mono', text: t });
  function toolBar(bar, T) {
    const M = T.mode, put = (k) => (v) => { M[k] = v; toolBar(bar, T); T.again(); }, end = (t, f) => h('button', { type: 'button', className: 'go', html: icon('check') + t, on: { click: f } });
    const type = () => { const s = opts(['', ...types().map((t) => t[0]), 'curtain'], M.build, put('build'), (v) => (v === 'curtain' ? 'Glass wall' : v ? nameOf(v) : 'One material')); s.setAttribute('aria-label', 'Wall type'); return s; };
    const thickBox = () => { const i = sizeInput(M.t || T.thick(), (v) => { if (v !== '' && !(v > 0)) return false; M.t = v || 0; T.again(); return true; }, { plain: true }); i.setAttribute('aria-label', 'Wall thickness'); return i; };
    const sizes = (t, list) => list.flatMap(([k, l]) => { const Z = M.size[t], i = sizeInput(Z[k] ?? TYPES[t].fields[k].def, (v) => { if (v !== '' && !(v > 0 || (k === 'sill' && v === 0))) return false; if (v === '') delete Z[k]; else Z[k] = v; T.again(); return true; }, { plain: true }); i.setAttribute('aria-label', l); return [lab(l), i]; });
    const step = (d) => ib(d < 0 ? 'minus' : 'plus', d < 0 ? 'One fewer' : 'One more', () => { M.n = Math.max(2, Math.min(200, M.n + d)); toolBar(bar, T); T.again(); }), cancel = () => h('button', { type: 'button', text: 'Cancel', on: { click: () => T.set('select') } });
    const kids = { wall: () => [...seg([['straight', 'Straight'], ['curved', 'Curved']], M.shape, put('shape')), gap(), type(), !M.build && thickBox(), gap(), lab('Draw its'), ...seg([['left', 'left'], ['centre', 'centre'], ['right', 'right']], M.face, put('face')), T.drawing() && gap(), T.drawing() && end('Finish', T.finish)], room: () => [type(), !M.build && thickBox(), gap(), lab('Size is'), ...seg([['left', 'inside'], ['centre', 'centre lines'], ['right', 'outside']], M.room, put('room'))],
      door: () => [...seg([['swing', 'Swing'], ['double', 'Double'], ['sliding', 'Sliding'], ['opening', 'No leaf']], M.door, put('door')), ...sizes('door', [['w', 'width'], ['h', 'height']])], window: () => sizes('window', [['w', 'width'], ['h', 'height'], ['sill', 'sill']]),
      railing: () => [...seg([['bars', 'Bars'], ['glass', 'Glass'], ['cable', 'Wires']], M.rail, put('rail')), T.drawing() && gap(), T.drawing() && end('Finish', T.finish)], stair: () => [...seg([['straight', 'Straight'], ['corner', 'L-shaped'], ['dogleg', 'Dog-leg'], ['well', 'U-shaped']], M.stair, put('stair')), gap(), h('button', { type: 'button', html: icon('turn') + 'Turn', on: { click: () => T.turn() } }), M.stair !== 'straight' && gap(), ...(M.stair !== 'straight' ? seg([['left', 'goes left'], ['right', 'goes right']], M.hand, put('hand')) : [])], dormer: () => seg([['gable', 'Gable'], ['shed', 'Shed']], M.dormer, put('dormer')),
      repeat: () => [step(-1), h('span', { style: 'min-width:64px;text-align:center', text: `${M.n} in all` }), step(1), gap(), cancel()], copy: () => [end('Done', () => T.set('select'))], mirror: () => [cancel()], scale: () => [cancel()], shift: () => [cancel()], select: () => (M.multi ? [h('span', { style: 'padding:0 6px 0 12px', text: `${ui.selection().length || 'No'} ${ui.selection().length === 1 ? 'part' : 'parts'}` }), end('Done', () => { M.multi = false; ui.refresh(); })] : null) }[T.tool]?.();
    bar.hidden = !kids; if (kids) { const x = bar.scrollLeft; bar.replaceChildren(...kids.filter(Boolean)); bar.scrollLeft = x; }
  }

  /** What can be done with the selected parts. */
  function actions(list, T) {
    const ids = list.map((o) => o.id), g = list[0].src.group, all = g && list.every((o) => o.src.group === g), whole = list.filter((o) => !o.around && !o.auto && o.type !== 'repeat'), A = (ic, l, f, c) => h('button', { type: 'button', className: c || '', html: icon(ic) + `<span>${l}</span>`, on: { click: f } }), locked = list.some((o) => o.locked);
    const can = whole.length === list.length; return h('div', { className: 'acts' }, can && A('copy', 'Copy', () => T.begin('copy', ids)), can && A('repeat', 'Repeat', () => T.begin('repeat', ids)), can && !list.every((o) => TYPES[o.type].host) && A('mirror', 'Mirror', () => T.begin('mirror', ids)), !T.mode.multi && A('more', 'Add more', () => { T.mode.multi = true; ui.refresh(); ui.say('Tap parts to add them or take them out'); }), !locked && list.length > 1 && !all && A('group', 'Group', () => commit([{ op: 'group', ids }])), !locked && all && A('ungroup', 'Ungroup', () => commit([{ op: 'ungroup', ids }])),
      A(list[0].locked ? 'unlock' : 'lock', list[0].locked ? 'Unlock' : 'Lock', () => commit(ids.map((id) => ({ op: 'lock', id, locked: !list[0].locked })))), !locked && A('trash', 'Remove', ui.remove, 'danger'));
  }

  /** The panel of a drawing under the model. */
  function under(p, u, a, T, close, note = '') {
    const set = (o, quiet) => commit([{ op: 'set_underlay', id: u.id, ...o }], { quiet }), size = a && `${len(a.w * u.scale)} × ${len(a.h * u.scale)}`; let t;
    p.replaceChildren(...[h('h2', {}, u.name, ib('close', 'Close', close)), h('p', { className: 'dim', style: 'margin:0 0 6px', text: a ? `${size} as it lies now` : 'The drawing itself is not in this browser. Add it again to see it' }), note && h('p', { className: 'warn', text: note }), h('div', { className: 'acts' }, h('button', { html: icon('tape') + '<span>Set scale</span>', on: { click: () => T.begin('scale', u.id) } }), h('button', { html: icon('move') + '<span>Move</span>', on: { click: () => T.begin('shift', u.id) } }), h('button', { html: icon('turn') + '<span>Turn 90°</span>', on: { click: () => set({ turn: ((u.turn || 0) + 90) % 360 }) } }), h('button', { className: 'danger', html: icon('trash') + '<span>Remove</span>', on: { click: () => { if (commit([{ op: 'remove_underlay', id: u.id }])) close(); } } })),
      field('Shown', opts(['yes', 'no'], u.hidden ? 'no' : 'yes', (v) => set({ hidden: v === 'no' }), cap)), field('Strength', h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: u.fade, on: { input: (e) => { clearTimeout(t); const v = +e.target.value; t = setTimeout(() => set({ fade: v }, true), 120); } } })), field('Level', opts(doc().levels.map((l) => l.id), u.level, (v) => set({ level: v }), (v) => doc().levels.find((l) => l.id === v).name)), field('Turned by', sizeInput(u.turn || 0, (v) => set({ turn: v || 0 }), { unit: '°' })),
      a?.kind === 'dxf' && h('details', { open: a.layers.length < 9 }, h('summary', { className: 'dim', style: 'padding:10px 0;cursor:pointer', text: `Layers, ${a.layers.length - u.off.length} of ${a.layers.length} shown` }), ...a.layers.map((l) => h('div', { className: 'f' }, h('span', { style: 'overflow:hidden;text-overflow:ellipsis', text: l.name }), opts(['on', 'off'], u.off.includes(l.name) ? 'off' : 'on', (v) => set({ off: v === 'off' ? [...u.off, l.name] : u.off.filter((x) => x !== l.name) }), cap))))].filter(Boolean));
  }
  return { wallType, buildField, toolBar, actions, under, skin, nameOf };
}
