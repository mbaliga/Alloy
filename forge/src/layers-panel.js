// The Layers panel: bodies are groups, their features nest in history order, all-bodies ("*") steps sit in their own group.
// Each row has visibility, lock and an overflow menu (the universal selection actions); double-click renames; shift / cmd-click selects
// several; the grip reorders features in history through the typed `move_feature` op (see layers-tree.js for what is refused).
import { buildLayerTree, planDrop, checkMove, ALL } from './layers-tree.js';
import { featureLocked, bodyLocked } from '../../packages/core/src/model.js';
import { soloOf } from './selbar.js';
import { icon } from './icons.js';
import { pressKeys, keepFocus, inQuotes } from './row-keys.js';
import { tipText } from './shortcuts.js';
import { tagLabel } from '../../packages/core/src/labels.js';

export const TYPE_ICON = { box: 'box', cylinder: 'cylinder', sphere: 'circle', slot: 'rectangle-horizontal', hole: 'circle-dot', standoff: 'cone', shell_box: 'package', enclosure: 'container', import: 'file-box', transform: 'move', split: 'split' };
const PRIMS = new Set(['box', 'cylinder', 'sphere', 'slot']);
export const typeIcon = (f) => (f.op === 'cut' && PRIMS.has(f.type) ? 'scissors' : TYPE_ICON[f.type] || 'puzzle');

export function createLayersPanel(env) {
  const { h, S, $, blip, say } = env;
  S.multi = new Set(); S.collapsed = new Set();
  const keyF = (id) => 'f:' + id, keyB = (n) => 'b:' + n;
  let order = []; // visible selectable keys, top to bottom, for shift-range

  const act = (cls, ic, tip, keyId, fn, on) => {
    const b = h('button', { class: 'ra ' + cls + (on ? ' on' : ''), type: 'button', 'aria-pressed': on == null ? null : String(!!on), onclick: (e) => { e.stopPropagation(); fn(e); } });
    b.append(icon(ic, 16)); const t = tipText(tip, keyId); b.title = t; b.setAttribute('aria-label', t); if (keyId) { b.dataset.tipBase = tip; b.dataset.tipKey = keyId; } return b;
  };
  function select(key, e, row) {
    const [k, id] = [key.slice(0, 1), key.slice(2)];
    const cur = S.sel ? keyF(S.sel) : S.selBody ? keyB(S.selBody) : null;
    if (e && (e.metaKey || e.ctrlKey)) { if (S.multi.has(key)) S.multi.delete(key); else { if (!S.multi.size && cur) S.multi.add(cur); S.multi.add(key); } }
    else if (e && e.shiftKey && order.length) {
      const a = order.indexOf(cur || key), b2 = order.indexOf(key);
      const [lo, hi] = a < 0 ? [b2, b2] : [Math.min(a, b2), Math.max(a, b2)];
      S.multi = new Set(order.slice(lo, hi + 1));
    } else S.multi = new Set();
    if (k === 'f') { const f = S.project.features.find((x) => x.id === id); S.sel = id; S.selBody = f && f.body !== ALL ? f.body : null; }
    else { S.sel = null; S.selBody = id; }
    blip(740); env.refreshSel(); if (!(e && (e.shiftKey || e.metaKey || e.ctrlKey))) env.showSheet('insp');
  }
  function rename(nmEl, current, commit) {
    const inp = h('input', { class: 'rn', value: current, spellcheck: 'false', 'aria-label': 'Rename' });
    nmEl.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = (ok) => { if (done) return; done = true; if (document.activeElement === inp) inp.blur(); /* focus leaves the box now, not at the next render: a Ctrl+Z right after Enter is the app's undo, not the box's */ if (ok && inp.value.trim() && inp.value.trim() !== current) commit(inp.value.trim()); else render(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); });
    inp.addEventListener('blur', () => fin(true)); inp.addEventListener('click', (e) => e.stopPropagation()); inp.addEventListener('dblclick', (e) => e.stopPropagation());
  }
  function menuAt(el, key) {
    const r = el.getBoundingClientRect(), x = r.right, y = r.bottom;
    S.gzQuiet = key; // opening the tray selects the row, it does not ask to move it: no lock pill until Move or Rotate is pressed (src/main.js updateGizmo)
    if (!(S.multi.has(key))) { S.multi = new Set(); const [k, id] = [key[0], key.slice(2)]; if (k === 'f') { const f = S.project.features.find((q) => q.id === id); S.sel = id; S.selBody = f && f.body !== ALL ? f.body : null; } else { S.sel = null; S.selBody = id; } env.refreshSel(); }
    env.openMenu(x - 190, y + 2);
  }

  // ── drag to reorder (pointer events, so it works with touch too); a drop is checked first and refused with its reason
  let drag = null;
  const clearMarks = () => document.querySelectorAll('#p-layers .drop-before,#p-layers .drop-after,#p-layers .drop-bad').forEach((r) => r.classList.remove('drop-before', 'drop-after', 'drop-bad'));
  function gripEvents(grip, f, row) {
    grip.addEventListener('pointerdown', (e) => { if (featureLocked(S.project, f)) { say(`"${f.name}" is locked. Unlock it to reorder.`); return; } e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId); drag = { id: f.id, row }; row.classList.add('dragging'); });
    grip.addEventListener('pointermove', (e) => {
      if (!drag) return; clearMarks();
      const t = document.elementFromPoint(e.clientX, e.clientY)?.closest('.row.feat'); drag.plan = null;
      if (!t || t.dataset.fid === drag.id) return;
      const r = t.getBoundingClientRect(), where = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
      drag.plan = planDrop(S.project, drag.id, t.dataset.fid, where); drag.t = t;
      t.classList.add(drag.plan.ok ? 'drop-' + where : 'drop-bad');
    });
    const end = (e, cancel) => {
      if (!drag) return; const d = drag; drag = null; clearMarks(); d.row.classList.remove('dragging');
      if (cancel || !d.plan) return;
      if (d.plan.ok) env.moveFeature(d.id, d.plan.index); else if (d.plan.reason) { say(d.plan.reason); blip(150, 0.1); }
    };
    grip.addEventListener('pointerup', (e) => end(e)); grip.addEventListener('pointercancel', (e) => end(e, true));
  }
  function keyMove(f, d) {
    const feats = S.project.features, i = feats.findIndex((x) => x.id === f.id);
    // the nearest neighbour in the same group, so Alt+Arrow reorders within the group
    let j = i + d; while (j >= 0 && j < feats.length && feats[j].body !== f.body) j += d;
    if (j < 0 || j >= feats.length) return;
    const rest = feats.filter((x) => x.id !== f.id), ti = rest.findIndex((x) => x.id === feats[j].id);
    const idx = d < 0 ? ti : ti + 1, res = checkMove(S.project, f.id, idx);
    if (res.ok) env.moveFeature(f.id, res.index, true); else if (res.reason) say(res.reason);
  }

  function featRow(f, group) {
    const st = S.result?.status?.[f.id] || {}, T = env.typeOf(f), lk = featureLocked(S.project, f), inh = lk && !f.locked;
    const key = keyF(f.id), sel = S.sel === f.id, multi = S.multi.has(key);
    order.push(key);
    const nm = h('span', { class: 'nm', title: `${T.label}: ${f.name || T.label}` }, f.name || T.label);
    const tg = (cls, ic, text, title) => { const t = h('span', { class: 'tag ' + cls, title }); t.append(icon(ic, 11), text); return t; };
    const tag = (() => {
      if (f.type === 'split') return tg('xf', 'split', 'split', `Split: cuts body ${f.body} in two; the other half becomes ${f.other || 'nothing (discarded)'}`);
      if (f.type === 'transform') return tg('xf', 'move', f.mode, `Transform: ${f.mode}`);
      if (f.op === 'ref') return tg('ref', 'eye', tagLabel('ref').text, tagLabel('ref').tip);
      if (f.op === 'cut') return tg('cut', 'scissors', 'cut', 'Cut: removes material' + (group.kind === 'all' ? ' (every body)' : ''));
      if (f.op === 'intersect') return tg('add', 'circle', tagLabel('int').text, tagLabel('int').tip);
      return group.kind === 'all' ? tg('all', 'layers-2', 'all', 'Applies to every body built before this step') : null;
    })();
    const row = h('div', { class: 'row feat' + (sel ? ' sel' : '') + (multi ? ' multi' : '') + (f.suppressed ? ' off' : '') + (lk ? ' locked' : ''), 'data-fid': f.id, 'data-key': key, tabindex: '0', role: 'button', 'aria-pressed': String(sel),
      onclick: (e) => select(key, e, row), ondblclick: (e) => { if (e.target.closest('.ra,.grip')) return; env.showSheet('layers'); const el = document.querySelector(`#p-layers [data-fid="${f.id}"] .nm`) || row.querySelector('.nm'); if (el) rename(el, f.name || T.label, (v) => env.renameFeature(f.id, v)); },
      onkeydown: (e) => {
        if (e.target !== row) return;
        if (pressKeys((x) => select(key, x, row))(e)) keepFocus(`#p-layers [data-fid="${f.id}"]`);
        else if (e.key === 'F2') { e.preventDefault(); rename(row.querySelector('.nm'), f.name || T.label, (v) => env.renameFeature(f.id, v)); }
        else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); keyMove(f, e.key === 'ArrowUp' ? -1 : 1); }
      } });
    const grip = h('span', { class: 'grip', title: 'Drag to reorder (Alt+↑/↓)', 'aria-hidden': 'true' }); grip.append(icon('grip-vertical', 14)); gripEvents(grip, f, row);
    const ti = h('span', { class: 'ti', title: T.label }); ti.append(icon(typeIcon(f), 16));
    row.append(...[grip, ti, nm, tag,
      st.skipped && st.warning ? h('span', { class: 'tag cut needs', title: st.warning }, 'needs ' + (env.extName(f))) : null,
      st.ok === false ? h('span', { class: 'err', role: 'img', title: st.error, 'aria-label': `Did not build: ${st.error}` }, '!') : st.warning && !st.skipped ? h('span', { class: 'err note', role: 'img', title: st.warning, 'aria-label': st.warning }, '!') : null,
      act('hid' + (f.suppressed ? '' : ''), f.suppressed ? 'eye-off' : 'eye', f.suppressed ? 'Show' : 'Hide', 'hide', () => env.setFeatureFlag(f, 'suppressed', S.multi.has(key) ? S.multi : null), !!f.suppressed),
      act('lk' + (inh ? ' inh' : ''), lk ? 'lock' : 'lock-open', inh ? `Locked by body ${f.body}` : f.locked ? 'Unlock' : 'Lock', 'lock', () => (inh ? say(`Body ${f.body} is locked. Unlock the body to change this step.`) : env.setFeatureFlag(f, 'locked', S.multi.has(key) ? S.multi : null)), lk),
      (() => { const b = act('', 'ellipsis', 'More actions', null, () => menuAt(b, key)); return b; })()].filter(Boolean));
    return row;
  }
  function groupRow(g) {
    const key = g.kind === 'all' ? null : keyB(g.name);
    if (key) order.push(key);
    const closed = S.collapsed.has(g.key), m = (S.project.bodies || {})[g.name] || {}, sel = key && S.selBody === g.name && !S.sel, multi = key && S.multi.has(key);
    const ghost = g.kind === 'ref', lk = key && bodyLocked(S.project, g.name);
    const turn = () => { closed ? S.collapsed.delete(g.key) : S.collapsed.add(g.key); render(); }, mine = `#p-layers .row.grp[data-body="${inQuotes(g.key)}"]`, word = closed ? 'Expand' : 'Collapse';
    const chev = h('button', { class: 'chev', type: 'button', 'aria-expanded': String(!closed), 'aria-label': `${word} ${g.kind === 'all' ? 'All bodies' : g.name}`, title: word, onclick: (e) => { e.stopPropagation(); turn(); keepFocus(`${mine} .chev`); } }); chev.append(icon('chevron-down', 14));
    const lead = g.kind === 'all' ? (() => { const s = h('span', { class: 'ti', title: 'Steps that apply to every body' }); s.append(icon('layers', 16)); return s; })() : h('i', { class: 'dot', style: `background:${g.result?.color || 'var(--pal-aqua)'};margin:0 5px`, title: ghost ? 'Reference body' : 'Body' });
    const nm = h('span', { class: 'nm', title: g.kind === 'all' ? 'Steps for every earlier body' : g.name }, g.kind === 'all' ? 'All bodies' : g.name);
    const row = h('div', { class: 'row grp' + (closed ? ' closed' : '') + (sel ? ' sel' : '') + (multi ? ' multi' : '') + (m.hidden ? ' off' : '') + (soloOf(S) && S.solo !== g.name && key ? ' dimmed' : '') + (lk ? ' locked' : ''), 'data-body': g.key, 'data-key': key || '', tabindex: '0', role: 'button', ...(key ? { 'aria-pressed': String(!!sel) } : { 'aria-expanded': String(!closed) }),
      onclick: (e) => { if (key) select(key, e, row); else turn(); },
      ondblclick: (e) => { if (!key || ghost || e.target.closest('.ra')) return; env.showSheet('layers'); rename((document.querySelector(`#p-layers [data-key="${key}"] .nm`) || row.querySelector('.nm')), g.name, (v) => env.renameBody(g.name, v)); },
      onkeydown: (e) => { if (e.target !== row) return; if (pressKeys((x) => (key ? select(key, x, row) : turn()))(e) || (e.key === 'ArrowLeft' && !closed || e.key === 'ArrowRight' && closed) && (turn(), true)) keepFocus(mine); else if (e.key === 'F2' && key && !ghost) rename(row.querySelector('.nm'), g.name, (v) => env.renameBody(g.name, v)); } });
    row.append(...[chev, lead, nm,
      ghost ? h('span', { class: 'tag ref', title: tagLabel('ref').tip }, tagLabel('ref').long) : g.result ? h('span', { class: 'tag', title: 'Volume' }, `${(g.result.volume / 1000).toFixed(1)} cm³`) : h('span', { class: 'tag', title: 'Applies to every body' }, 'all')].filter(Boolean));
    if (key) {
      row.append(...[act('hid', m.hidden ? 'eye-off' : 'eye', m.hidden ? 'Show body' : 'Hide body', 'hide', () => env.setBodyFlag(g.name, 'hidden', S.multi.has(key) ? S.multi : null), !!m.hidden),
        ghost ? null : act('lk', lk ? 'lock' : 'lock-open', m.locked ? 'Unlock body' : 'Lock body', 'lock', () => env.setBodyFlag(g.name, 'locked', S.multi.has(key) ? S.multi : null), !!m.locked),
        (() => { const b = act('', 'ellipsis', 'More actions', null, () => menuAt(b, key)); return b; })()].filter(Boolean));
    }
    return row;
  }

  function render() {
    const box = $('#p-layers'); if (!box) return; box.textContent = ''; order = [];
    const R = S.result, P = S.project;
    const [ib, it] = env.tip('Each body groups the steps that build it, in history order. Drag the grip or press Alt+arrow to reorder; Shift or Cmd/Ctrl-click selects more, double-click renames.');
    const lhd = h('div', { class: 'lhd' }, 'Layers', ib);
    if (S.multi.size > 1) lhd.append(h('span', { class: 'bulk' }, h('span', {}, `${S.multi.size} selected`),
      act('', 'eye-off', 'Hide / show selected', 'hide', () => env.bulk('hide')), act('', 'lock', 'Lock / unlock selected', 'lock', () => env.bulk('lock')), act('', 'trash-2', 'Delete selected', 'del', () => env.bulk('del')), act('', 'x', 'Clear selection', 'deselect', () => { S.multi = new Set(); render(); })));
    box.append(lhd, it);
    // task first: a board with no enclosure yet puts its design controls on top, the (empty) layer tree below
    const asmFirst = env.renderPcb && Object.values(P.assets || {}).some((a) => a && a.kind === 'assembly'); // the parts of an imported board come first, with or without an enclosure
    if (asmFirst) env.renderPcb(box);
    const tree = buildLayerTree(P, R);
    for (const g of tree) {
      box.append(groupRow(g));
      if (!S.collapsed.has(g.key)) g.features.forEach((f) => box.append(featRow(f, g)));
    }
    if (!tree.length && !asmFirst) box.append(h('div', { class: 'empty' }, 'No bodies or steps yet. Use Add.'));
    if (env.renderPcb && !asmFirst) env.renderPcb(box);
  }
  return { render };
}
