import { undoLink } from './undo-link.js';
import { unitWord, showMm, readMm, lengthBox } from './fields.js';
import { fmtLens, getUnits } from './units.js';
// The parts list of an imported assembly (top of the Layers panel): one row per solid with its role swatch, plain name, size, tag, and
// visible hide/show, delete and "more" buttons; the selected part opens a tray with Move (typed numbers, nudges), Rename, Isolate, Frame,
// Split and Lock. Everything is a typed op through applyOps (src/part-ops.js): validated, locks enforced, undoable.
// The same actions are offered in the selection bar (partActions), by the Delete key, by dragging the gizmo (attachPartGizmo) and by words.
import { applyOps } from '../../packages/core/src/model.js';
import { TAGS, setTag, setTagMany } from '../../packages/core/src/pcb-tags.js';
import { ASM_WORDS, roleLabel } from '../../packages/core/src/labels.js';
import { baseName, groupsOf, assemblyFromMeshes, previewCache, orientOf, orientBox } from '../../packages/core/src/assembly.js';
import { isLayer } from '../../packages/core/src/device.js';
import { live, offOf, onBoard, rotOf, partBox, splitCheck } from '../../packages/core/src/part-ops.js';
import { partSelection } from './part-words.js';
import { icon } from './icons.js';
import { keyLabel } from './shortcuts.js';
import { tagLabel } from '../../packages/core/src/labels.js';
import { renderFamilies, FAMILIES_FROM, LIST_COLLAPSE } from './families-panel.js';
import { fold } from './fold.js';
import { goneText } from './change-gate.js';
import { pressKeys, keepFocus, inQuotes } from './row-keys.js';

const TAG_LABEL = Object.fromEntries(TAGS);
// 'W x H x D mm' in the current unit (plain x, so it reads the same everywhere); the unit is appended by fmtLens
const dims = (p) => fmtLens([0, 1, 2].map((k) => p.bbox.max[k] - p.bbox.min[k]), { sep: ' x ', dec: Math.max(1, getUnits().dec) });
const r3 = (v) => Math.round(v * 1000) / 1000;
const AX = [['x', 'length', 'Along the length of the board (x). The front of the enclosure is at −x.'], ['y', 'up', 'Up, away from the board (y).'], ['z', 'width', 'Across the width of the board (z).']];

let hostRef = null; // the newest host the panel was drawn with: the selection bar uses it, and the Delete key through it (main.js keymap, which knows about open dialogs and the other pages)
const CSS = `
.asmrow{flex-wrap:wrap}.asmrow .nm{flex:1 1 90px}.asmrow.hid .nm{opacity:.55;font-style:italic}.asmrow.gone .nm{text-decoration:line-through}
.asmrow .rcl{display:flex;gap:2px;margin-left:auto;flex:none}
.pbtn{width:32px;height:32px;border-radius:var(--item-r);border:0;background:transparent;color:var(--dim);display:grid;place-items:center;cursor:pointer;padding:0}
.pbtn:hover{background:var(--glass2);color:var(--ink)}.pbtn.on{color:var(--acc)}.pbtn:disabled{opacity:.35;cursor:default}.pbtn.danger:hover{color:var(--bad)}
.ptray{margin:2px 0 8px;padding:10px;border-radius:var(--item-r);background:var(--glass2);display:grid;gap:8px}
.ptray .pacts{display:flex;flex-wrap:wrap;gap:6px}.ptray .chip{min-height:36px}
.pmove{display:grid;gap:6px}.pmove .ax{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.pmove label{font-family:var(--mono);font-size:var(--t-1);text-transform:uppercase;letter-spacing:.06em;color:var(--dim);width:62px;flex:none}
.pmove input{width:72px;box-sizing:border-box;font:var(--t-4) var(--sans)}.pmove .nb{min-width:40px;padding:0 6px;font-variant-numeric:tabular-nums}
.prename{display:flex;gap:6px}.prename input{flex:1;min-width:0;box-sizing:border-box;font:var(--t-4) var(--sans)}
.pstale{margin:6px 0 10px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;font-size:var(--t-4)}
.pstale b{color:var(--warn)}
.psingle{margin:6px 0;font-size:var(--t-4);display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.pdel{font-size:var(--t-3);color:var(--dim);margin:6px 0;display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}
.asmdet{margin-top:4px}
@media(max-width:899px),(pointer:coarse){.pbtn{width:44px;height:44px}.ptray .chip,.pmove .nb,.pmove input,.prename input{min-height:44px}.pmove .nb{min-width:44px}}
`;
function ensureCss() { if (typeof document === 'undefined' || document.getElementById('parts-css')) return; const s = document.createElement('style'); s.id = 'parts-css'; s.textContent = CSS; document.head.append(s); }

/** Run ops as the user: commit, or say why not. Returns the result or null. */
function run(host, ops) {
  try { const r = applyOps(host.S.project, ops, { actor: 'user' }); host.commit(r.project); return r; }
  catch (e) { host.say('✕ ' + String(e.message || e)); host.blip && host.blip(200, 0.08); return null; }
}
const partOf = (S, sel) => { const a = sel && S.project.assets[sel.id], p = a && a.parts[sel.i]; return p && !p.deleted ? { a, p, id: sel.id, i: sel.i } : null; };
const after = (host) => { host.syncAssemblies && host.syncAssemblies(); host.updateGizmo && host.updateGizmo(); host.renderPanes && host.renderPanes(); };

export function deletePart(host, id, i) {
  const a = host.S.project.assets[id], nm = a.parts[i].name;
  if (host.S.asmSel && host.S.asmSel.id === id && host.S.asmSel.i === i) host.S.asmSel = null;
  const opens = (P) => ((P.pcb || {}).cutouts || []).filter((c) => /^port: /.test(c.name || '')).length, had = opens(host.S.project), r = run(host, [{ op: 'delete_part', asset: id, part: i }]);
  if (!r) { return null; }
  host.blip && host.blip(200, 0.08);
  const warn = r.log.filter((l) => /^!/.test(l)).map((l) => l.slice(2));
  host.say(`Deleted "${nm}" from the assembly.${warn.length ? ' ' + warn.join(' ') : ''}${r.project.pcb && r.project.pcb.stale ? ` ${goneText(false, opens(r.project) < had)}` : ''}`,
    host.h('div', { class: 'log' }, r.log.map((l) => host.h('code', {}, l)), host.undo ? undoLink(host) : null));
  after(host); return r;
}
export function toggleHidden(host, id, i) { const p = host.S.project.assets[id].parts[i]; run(host, [{ op: 'set_part_visible', asset: id, part: i, visible: !!p.hidden }]); host.blip && host.blip(620); }
export function isolate(host, id, i) {
  const a = host.S.project.assets[id], others = a.parts.map((p, k) => k).filter((k) => k !== i && live(a.parts[k]));
  const isolated = others.every((k) => a.parts[k].hidden) && !a.parts[i].hidden;
  const ops = isolated ? [{ op: 'set_part_visible', asset: id, part: i, all: true }] : [...others.filter((k) => !a.parts[k].hidden).map((k) => ({ op: 'set_part_visible', asset: id, part: k, visible: false })), ...(a.parts[i].hidden ? [{ op: 'set_part_visible', asset: id, part: i, visible: true }] : [])];
  if (ops.length) run(host, ops);
  host.say(isolated ? 'Every part is shown again.' : `Showing only "${a.parts[i].name}". Press Isolate again to show everything.`); host.blip && host.blip(660);
}
export function frame(host, id, i) { const a = host.S.project.assets[id]; host.view.fit(partBox(a, i)); host.blip && host.blip(620); }
export function splitSolid(host, id, i) {
  const a = host.S.project.assets[id], why = splitCheck(id, a, i);
  if (why) { host.say(why); host.blip && host.blip(200, 0.08); return null; }
  host.S.asmSel = { id, i };
  const r = run(host, [{ op: 'split_part', asset: id, part: i }]);
  if (r) { host.say(`Split into ${r.project.assets[id].parts.filter((p) => p.comp != null && p.raw === a.parts[i].raw && p.name.startsWith(a.parts[i].name + ' ')).length || 'separate'} solids. Undo puts them back together.`); host.blip && host.blip(900); after(host); }
  return r;
}
function movePart(host, id, i, axis, value, relative) {
  const op = { op: 'move_part', asset: id, part: i, [(relative ? 'd' : '') + axis]: value };
  host.S.partUi = { ...(host.S.partUi || {}), id, i, open: true, mode: 'move', focus: axis };
  return run(host, [op]);
}

/** Selection bar actions for the chosen part (empty when something else is selected). */
export function partActions(ctx) {
  const host = hostRef || ctx, S = ctx.S;
  partSelection.cur = S.asmSel ? { ...S.asmSel } : null;
  if (!S.asmSel || S.sel || S.selBody) return [];
  const sp = partOf(S, S.asmSel); if (!sp || !hostRef) return [];
  const { p, id, i } = sp, lk = !!p.locked;
  const open = (mode) => { S.partUi = { id, i, open: true, mode }; host.renderPanes(); if (host.showSheet) host.showSheet('layers'); setTimeout(() => { const t = document.querySelector('#p-layers .ptray'); if (t) t.scrollIntoView({ block: 'nearest' }); const f = document.querySelector('#p-layers .ptray input'); if (f) f.focus({ preventScroll: true }); }, 30); };
  return [
    { id: 'pmove', label: 'Move', title: lk ? 'This part is locked' : 'Move this part: type millimetres, nudge, or drag the arrows in the view', disabled: lk, on: S.partUi && S.partUi.open && S.partUi.mode === 'move' && S.partUi.i === i, run: () => open('move') },
    { id: 'prot', label: 'Rotate', title: 'Rotate this part: drag the rings', on: S.gizmo === 'rotate', run: () => { if (ctx.setGizmo) ctx.setGizmo('rotate'); } },
    { id: 'pdel', label: 'Delete', key: keyLabel('del'), danger: true, title: lk ? 'This part is locked' : 'Remove this part from the assembly (undo brings it back)', disabled: lk, run: () => deletePart(host, id, i) },
    { id: 'phide', label: p.hidden ? 'Show' : 'Hide', title: p.hidden ? 'Draw this part again' : 'Stop drawing this part (nothing else changes)', run: () => toggleHidden(host, id, i) },
    { id: 'prename', label: 'Rename', title: 'Give this part a plain name', run: () => open('rename') },
    { id: 'pisolate', label: 'Isolate', title: 'Show only this part', run: () => isolate(host, id, i) },
    { id: 'pframe', label: 'Frame', title: 'Zoom the view to this part', run: () => frame(host, id, i) },
  ];
}

/**
 * The gizmo for the selected part: arrows to move it, rings to turn it about its own middle; the offset or angles are stored when you let go
 * (move_part / rotate_part, undoable, refused when locked). Returns null when it attached, else { why, act } (the reason shown near the selection bar).
 */
export function attachPartGizmo(ctx) {
  const { S, view } = ctx; const sp = partOf(S, S.asmSel); if (!sp) return { why: '' };
  const { a, p, id, i } = sp, rotate = S.gizmo === 'rotate', verb = rotate ? 'rotate' : 'move', h = hostRef || ctx;
  if (p.locked) return { why: `Locked: unlock to ${verb}`, act: { label: 'Unlock', run: () => run(h, [{ op: 'set_part_locked', asset: id, part: i, locked: false }]) } };
  if (p.hidden) return { why: `Hidden: show it to ${verb}`, act: { label: 'Show', run: () => toggleHidden(h, id, i) } };
  const kept = rotate && ((S.project.pcb && S.project.pcb.keep) || []).some((k) => k.source === id && k.pi === i);
  if (kept) return { why: 'Kept in the design: it can be moved, not rotated' };
  const riders = onBoard(a, i).map((k) => [k, offOf(a.parts[k]).slice()]); if (rotate && riders.length) return { why: 'The parts sit on the board, so it is moved, not turned' };
  const M = orientOf(a), ob = orientBox(p.bbox, M), off0 = offOf(p).slice(), rot0 = rotOf(p).slice();
  const c0 = [0, 1, 2].map((k) => (ob.min[k] + ob.max[k]) / 2 + off0[k]); // the part's own middle (the pivot), where it is now
  const snap = ctx.snapOpts ? ctx.snapOpts() : null;
  if (!rotate) {
    view.attachGizmo(c0, [0, 0, 0], 'translate', snap, {
      change: (v) => { for (const [n, o0] of [[i, off0], ...riders]) view.setPartOffset(id, n, o0.map((o, k) => o + v.pos[k] - c0[k])); }, // what sits on the board goes with it
      end: (v) => { const o = off0.map((x, k) => r3(x + v.pos[k] - c0[k])); if (!run(h, [{ op: 'move_part', asset: id, part: i, x: o[0], y: o[1], z: o[2] }])) { h.syncAssemblies && h.syncAssemblies(); h.updateGizmo && h.updateGizmo(); } },
    });
  } else {
    view.attachGizmo(c0, rot0, 'rotate', snap, {
      change: (v) => view.setPartOffset(id, i, off0, v.rot),
      end: (v) => { const r = v.rot.map((x) => Math.round(x * 100) / 100); if (!run(h, [{ op: 'rotate_part', asset: id, part: i, x: r[0], y: r[1], z: r[2] }])) { h.syncAssemblies && h.syncAssemblies(); h.updateGizmo && h.updateGizmo(); } },
    });
  }
  return null;
}

/** The parts block of one assembly: what is out of date, the Board row (`tools`, the review, the legend and the filter, folded until asked for), then the parts. Returns nothing; appends to box. */
export function renderParts(box, host, id, a, tools = []) {
  const { h, S } = host; hostRef = host; ensureCss();
  partSelection.cur = S.asmSel ? { ...S.asmSel } : null;
  const stale = S.project.pcb && S.project.pcb.stale;
  if (stale && S.project.features.some((f) => f.type === 'enclosure')) {
    const enc = S.project.features.find((f) => f.type === 'enclosure');
    box.append(h('div', { class: 'pstale', id: 'parts-stale', role: 'status' }, h('b', {}, 'Out of date'),
      h('span', {}, `${stale.parts.slice(0, 3).join(', ')}${stale.parts.length > 3 ? ` and ${stale.parts.length - 3} more` : ''} ${stale.why === 'deleted' ? 'was deleted' : stale.why === 'moved' ? 'was moved' : 'changed'}. ${stale.board ? 'It is the board the enclosure was fitted to. ' : 'The enclosure was designed around it. '}${stale.why === 'deleted' ? 'Its place is no longer kept free.' : 'The keep-out follows, the shell does not yet.'}`),
      h('button', { class: 'chip on', type: 'button', id: 'parts-redesign', title: 'Refit to the parts; openings kept',
        onclick: () => { const r = run(host, [{ op: 'design_enclosure', asset: id, orient: 'keep' }]); if (r) { host.blip && host.blip(980); host.say('Redesigned around the parts as they are now.'); } } }, 'Redesign')));
  }
  const lv = a.parts.filter(live);
  if (lv.length === 1) {
    const k = a.parts.findIndex(live);
    box.append(h('div', { class: 'psingle', id: 'parts-single' }, h('span', {}, 'This file is one solid, so there is nothing separate to tag or move.'),
      h('button', { class: 'chip', type: 'button', id: 'parts-split-one', title: 'Cut into separate pieces', onclick: () => splitSolid(host, id, k) }, 'Split into separate solids')));
  }
  if (host.review && lv.length > 1) tools.push(h('div', { class: 'chips asmctl asmrev' }, // the review card on demand: the model's (one call) or the rules'; Sort parts = the roles alone
    h('button', { class: 'chip', type: 'button', id: 'asm-review', title: 'Compare, suggest, quick-links', onclick: () => host.review('review') }, 'Review this model'),
    h('button', { class: 'chip', type: 'button', id: 'asm-sort', title: 'Suggest a role per family', onclick: () => host.review('sort') }, 'Sort parts')));
  const nTagged = lv.filter((p) => p.tag).length;
  tools.push(h('div', { class: 'legend asmlegend' }, ['board', 'component', 'keepout', 'keep', ''].map((t) => h('span', {}, h('i', { class: 'sw t-' + (t || 'none') }), t ? tagLabel(t).text : 'no role')),
    h('span', { class: 'tag' }, `${nTagged} of ${lv.length} have a role`)));
  const list = h('div', { class: 'asmlist', 'data-asm': id });
  const on = h('button', { class: 'chip asmq', type: 'button', id: 'asm-filter-on', title: 'Show every part again', onclick: () => { S.asmFilter = ''; const f = box.querySelector('.asmfilter'); if (f) f.value = ''; told(); fillList(list, host, id, a); } }), told = () => { const q = (S.asmFilter || '').trim(); on.hidden = !q; on.textContent = `Filter: ${q} ×`; on.setAttribute('aria-label', `Filter: ${q}. Press to clear it`); }; told(); // the box it is typed in folds away with the Board: the list says why it is short
  const filter = lv.length >= 4 ? (() => {
    const inp = h('input', { type: 'search', class: 'asmfilter', placeholder: 'Filter parts', 'aria-label': 'Filter parts by name', value: S.asmFilter || '', spellcheck: 'false',
      oninput: (e) => { S.asmFilter = e.target.value; told(); fillList(list, host, id, a); } });
    inp.addEventListener('keydown', (e) => e.stopPropagation()); // typing here never triggers editor shortcuts
    return inp;
  })() : null;
  if (filter && lv.length <= LIST_COLLAPSE) tools.push(filter);
  box.append(fold(h, 'board', h('span', { class: 'asmhd' }, h('span', { class: 'asmname', title: a.name }, a.name), h('span', { class: 'tag asmcount' }, `${lv.length} solids`)), tools, { id: 'asm-board', cls: 'asmdet' }));
  if (lv.length > FAMILIES_FROM) renderFamilies(box, host, id, a); // one role per family, in one tap (src/families-panel.js)
  if (lv.length > LIST_COLLAPSE) {
    // a big assembly: the per-solid list is drawn when it is opened (and in windows of 80 rows), so the panel stays fast with hundreds of solids
    const det = h('details', { class: 'asmdet', id: 'asm-all', ontoggle: (e) => { S.asmAllOpen = e.target.open; if (e.target.open && !list.childElementCount) fillList(list, host, id, a); } }, h('summary', {}, `All ${lv.length} solids, one by one`));
    if (filter) det.append(filter);
    det.append(list); box.append(det);
    if (S.asmAllOpen) { det.open = true; fillList(list, host, id, a); }
    return;
  }
  fillList(list, host, id, a);
  box.append(on, list);
}

function fillList(list, host, id, a) {
  const { h, S, commit, blip, view, syncAssemblies } = host;
  list.textContent = '';
  const v = S.asmView[id] || {}, q = (S.asmFilter || '').trim().toLowerCase();
  const groups = groupsOf(a.parts), LIMIT = S.asmLimit || 80;
  let shown = 0, hidden = 0;
  const ui = S.partUi && S.partUi.id === id ? S.partUi : null;
  a.parts.forEach((p, i) => {
    if (p.deleted) return;
    if (q && !`${p.name} ${p.what || ''}`.toLowerCase().includes(q)) return;
    if (v.onlyUntagged && (p.tag || isLayer(p))) return;
    shown++;
    if (shown > LIMIT) { hidden++; return; }
    const base = baseName(p.name), grp = (groups.get(base) || [i]).filter((k) => live(a.parts[k]));
    const sel = h('select', { 'aria-label': `Tag for ${p.name}`, title: 'Role in the enclosure', 'data-part': i, class: p.tag ? '' : 'untagged',
      onchange: (e) => { commit(setTag(S.project, id, i, e.target.value)); blip(700); } },
      TAGS.map(([val, t]) => h('option', { value: val, selected: (p.tag || '') === val }, val ? roleLabel(val, t) : isLayer(p) ? 'part of the board' : ASM_WORDS.noRole[0])));
    const isSel = S.asmSel && S.asmSel.id === id && S.asmSel.i === i;
    const moved = offOf(p).some((x) => x);
    const pb = (cls, ic, label, fn, extra = {}) => h('button', { class: 'pbtn ' + cls + (extra.on ? ' on' : ''), type: 'button', title: label, 'aria-label': `${label}: ${p.name}`, ...extra.attrs, disabled: !!extra.disabled, onclick: (e) => { e.stopPropagation(); fn(); } }, icon(ic, 18));
    const pick = () => { S.asmSel = isSel ? null : { id, i }; S.partUi = null; S.sel = null; S.selBody = null; syncAssemblies(); host.updateGizmo && host.updateGizmo(); blip(740); host.renderPanes(); };
    const row = h('div', { class: 'row asmrow' + (isSel ? ' sel' : '') + (p.hidden ? ' hid' : '') + (p.locked ? ' locked' : ''), tabindex: '0', role: 'button', 'aria-pressed': String(!!isSel), 'aria-label': `${p.name}${p.what ? `, ${p.what}` : ''}, ${p.tag ? tagLabel(p.tag).text : 'no role'}`, 'data-asm': id, 'data-part': i, title: `${p.name}\n${dims(p)} · ${p.tris} triangles${moved ? `\nmoved ${offOf(p).join(', ')} mm` : ''}`,
      onmouseenter: () => view.hoverPart(id, i), onmouseleave: () => view.hoverPart(null, null),
      onfocusin: () => view.hoverPart(id, i), onfocusout: () => view.hoverPart(null, null),
      onclick: (e) => {
        if (e.target.closest('select,button,input')) return;
        pick();
      }, onkeydown: (e) => { if (pressKeys(pick)(e)) keepFocus(`#p-layers .asmrow[data-asm="${inQuotes(id)}"][data-part="${i}"]`); } },
      h('i', { class: 'sw t-' + (p.tag || 'none'), 'aria-hidden': 'true' }),
      h('span', { class: 'nm', title: p.name }, h('span', { class: 'nt' }, p.name), p.what ? h('span', { class: 'tag', title: `${p.what}: its name in the board file's library` }, p.what) : null, moved ? h('span', { class: 'tag', title: 'Moved from the file position' }, 'moved') : null, p.locked ? h('span', { class: 'tag' }, 'locked') : null),
      h('span', { class: 'tag dims', title: 'Size (x, y, z)' }, dims(p)));
    // line 2 is the same on every row: the role select, then the optional "x N" chip, then the action cluster at the right edge
    const l2 = h('div', { class: 'arl2' }, sel);
    if (grp.length > 1) l2.append(h('button', { class: 'g many', type: 'button', 'data-many': i, title: `Tag all ${grp.length} "${base}" as ${p.tag ? TAG_LABEL[p.tag] : 'untagged'}`, 'aria-label': `Tag all ${grp.length} ${base} alike`,
      onclick: () => { commit(setTagMany(S.project, id, grp, p.tag || '')); blip(900); host.say(`Tagged ${grp.length} × ${base} as ${p.tag ? TAG_LABEL[p.tag] : 'untagged'}.`); } }, '×' + grp.length));
    l2.append(h('span', { class: 'rcl' },
      pb('', p.hidden ? 'eye-off' : 'eye', p.hidden ? 'Show' : 'Hide', () => toggleHidden(host, id, i), { on: !!p.hidden, attrs: { 'data-pact': 'vis', 'aria-pressed': String(!!p.hidden) } }),
      pb('danger', 'trash-2', p.locked ? 'Locked: cannot delete' : 'Delete', () => deletePart(host, id, i), { disabled: !!p.locked, attrs: { 'data-pact': 'del' } }),
      pb('', 'ellipsis', 'More: move, rename, isolate, split', () => { const open = ui && ui.i === i && ui.open; S.asmSel = { id, i }; S.partUi = { id, i, open: !open, mode: null }; syncAssemblies(); host.updateGizmo && host.updateGizmo(); host.renderPanes(); }, { on: !!(ui && ui.i === i && ui.open), attrs: { 'data-pact': 'more', 'aria-expanded': String(!!(ui && ui.i === i && ui.open)) } })));
    row.append(l2);
    list.append(row);
    if (ui && ui.i === i && ui.open && isSel) list.append(tray(host, id, a, i));
  });
  if (hidden) list.append(h('button', { class: 'chip', type: 'button', id: 'asm-more', onclick: () => { S.asmLimit = LIMIT + 80; fillList(list, host, id, a); } }, `Show ${Math.min(80, hidden)} more of ${hidden}`));
  if (!shown) list.append(h('div', { class: 'empty' }, q ? 'No part matches the filter' : 'Every solid is tagged'));
  const gone = a.parts.map((p, k) => k).filter((k) => a.parts[k].deleted);
  if (gone.length) list.append(h('details', { class: 'pdel', id: 'parts-deleted' }, h('summary', {}, `${gone.length} deleted part${gone.length === 1 ? '' : 's'}`),
    gone.map((k) => h('div', { class: 'row asmgone' }, h('span', { class: 'nm' }, a.parts[k].name), h('button', { class: 'chip', type: 'button', 'data-restore': k, title: 'Put this part back', onclick: () => { run(host, [{ op: 'restore_part', asset: id, part: k }]); blip(700); } }, 'Restore')))));
  if (ui && ui.focus) { const f = ui.focus; ui.focus = null; requestAnimationFrame(() => { const el = list.querySelector(`.pmove input[data-axis="${f}"]`); if (el) { el.focus({ preventScroll: true }); el.select(); } }); }
}

// The tray under the chosen row: actions, and the move or rename form.
function tray(host, id, a, i) {
  const { h, S } = host, p = a.parts[i], lk = !!p.locked, ui = S.partUi, off = offOf(p), moved = off.some((x) => x);
  const act = (label, title, fn, o = {}) => h('button', { class: 'chip' + (o.on ? ' on' : ''), type: 'button', title, 'aria-pressed': o.on === undefined || o.id === 'lock' ? null : String(!!o.on), 'data-tact': o.id || label.toLowerCase(), disabled: !!o.disabled, onclick: fn }, label);
  const T = h('div', { class: 'ptray', 'data-tray': i });
  T.append(h('div', { class: 'pacts' },
    act('Move', lk ? 'This part is locked' : 'Type millimetres or nudge it', () => { S.partUi = { ...ui, mode: ui.mode === 'move' ? null : 'move' }; host.renderPanes(); }, { id: 'move', disabled: lk, on: ui.mode === 'move' }),
    act('Rename', 'Give this part a plain name', () => { S.partUi = { ...ui, mode: ui.mode === 'rename' ? null : 'rename' }; host.renderPanes(); }, { id: 'rename', on: ui.mode === 'rename' }),
    act('Isolate', 'Show only this part; press again to show everything', () => isolate(host, id, i), { id: 'isolate' }),
    act('Frame', 'Zoom the view to this part', () => frame(host, id, i), { id: 'frame' }),
    act('Split', 'Cut a solid made of pieces that do not touch into separate solids', () => splitSolid(host, id, i), { id: 'split' }),
    act(p.locked ? 'Unlock' : 'Lock', p.locked ? 'Let this part be moved and deleted again' : 'Stop this part being moved or deleted by you or by the assistant', () => run(host, [{ op: 'set_part_locked', asset: id, part: i, locked: !p.locked }]), { id: 'lock', on: lk })));
  if (ui.mode === 'move') {
    const form = h('div', { class: 'pmove', 'data-move': i });
    for (const [k, [ax, word, tipTxt]] of AX.entries()) {
      const inp = h('input', { ...lengthBox(), value: String(showMm(off[k])), 'data-axis': ax, 'aria-label': `${word} offset of ${p.name}, ${unitWord('mm')}`, title: tipTxt, disabled: lk,
        onchange: (e) => { const val = readMm(e.target.value); if (!Number.isFinite(val)) { host.say(`✕ type a number (${unitWord('mm')})`); e.target.value = String(showMm(off[k])); return; } movePart(host, id, i, ax, r3(val), false); } });
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const st = (e.shiftKey ? 0.1 : 1) * (e.key === 'ArrowUp' ? 1 : -1); movePart(host, id, i, ax, st, true); }
        else if (e.key === 'Enter') inp.dispatchEvent(new Event('change'));
      });
      form.append(h('div', { class: 'ax' }, h('label', { title: tipTxt }, word), inp,
        [[-1, '−1'], [-0.1, '−0.1'], [0.1, '+0.1'], [1, '+1']].map(([d, t]) => h('button', { class: 'chip nb', type: 'button', 'data-nudge': `${ax}:${d}`, disabled: lk, 'aria-label': `Move ${p.name} ${t} millimetres ${word}`, onclick: () => movePart(host, id, i, ax, d, true) }, t))));
    }
    form.append(h('div', { class: 'pacts' }, h('button', { class: 'chip', type: 'button', id: 'parts-reset-pos', disabled: !moved || lk, title: 'Back to the file position', onclick: () => { run(host, [{ op: 'move_part', asset: id, part: i, reset: true }]); } }, 'Reset position'),
      h('span', { class: 'tag', title: 'Offset along the case axes' }, unitWord('mm') === 'mm' ? 'mm offset' : `${unitWord('mm')} offset, buttons in mm`)));
    T.append(form);
  } else if (ui.mode === 'rename') {
    const inp = h('input', { type: 'text', value: p.name, maxlength: '60', 'aria-label': 'New name', spellcheck: 'false' });
    const save = () => { const nn = inp.value.trim(); if (nn && nn !== p.name) run(host, [{ op: 'rename_part', asset: id, part: i, name: nn }]); S.partUi = { ...S.partUi, mode: null }; host.renderPanes(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') save(); else if (e.key === 'Escape') { S.partUi = { ...S.partUi, mode: null }; host.renderPanes(); } });
    T.append(h('div', { class: 'prename' }, inp, h('button', { class: 'chip on', type: 'button', 'data-tact': 'save-name', onclick: save }, 'Save')));
    setTimeout(() => { inp.focus(); inp.select(); }, 20);
  }
  return T;
}

// A hook for the browser test: it builds a one-solid-with-two-lumps assembly in the page (a STEP cannot be made to read that way here).
if (typeof window !== 'undefined') window.__afParts = { previewCache, assemblyFromMeshes };
