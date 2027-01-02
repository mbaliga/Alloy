// The layers panel: the page's layers as a tree, topmost first. A row picks its layer (Shift adds), double-click or F2 renames, the eye
// shows or hides, the lock locks, the dot soloes (a view setting, not saved), the arrow folds a frame or a group, and dragging a row by its
// grip reorders it (with "Pick several" on, every row has a tick in its place): onto the upper or lower part of a row it goes before or after it, onto the middle of a frame or group it goes inside.
// From the keyboard: up and down move, left and right fold and unfold, Enter or Space picks. Names and tags are put in as text, never as
// HTML. Every change is handed back to main.js as an op; this file changes nothing itself.
import { walk } from '../scene.js';
import { icon, el } from './icon.js';

/** A group this long starts folded: a file with thousands of layers opens as one row. */
export const FOLD_AT = 60;
const ICONS = { frame: 'frame', group: 'group', rect: 'rect', ellipse: 'ellipse', path: 'path', text: 'text' };
export const iconOf = (n) => (n.type === 'path' && n.anchors && n.anchors.length === 2 && !n.closed ? 'line' : ICONS[n.type]);

/** The rows in panel order: topmost layer first, children under their parent, without what is inside a folded one. */
export function rowsOf(page, folded = () => false) {
  const out = [], go = (list, parent, depth) => { for (let i = list.length - 1; i >= 0; i--) { const n = list[i], kids = (n.children || []).length, shut = kids > 0 && folded(n); out.push({ node: n, parent, depth, index: i, kids, shut }); if (kids && !shut) go(n.children, n, depth + 1); } };
  go(page.nodes || [], null, 0); return out;
}

/**
 * Where a dragged row lands, from the row under the pointer and how far down that row the pointer is (0 to 1). Returns { parent, index }
 * in op terms (index counts from the bottom of the list, as the document stores it), or null when it would land inside itself.
 */
export function dropTarget(page, dragId, over, frac) {
  if (!over || over.node.id === dragId) return null;
  const inside = new Set([...walk([rowsOf(page).find((r) => r.node.id === dragId).node])].map(({ node }) => node.id));
  if (inside.has(over.node.id)) return null;
  if (frac > 0.3 && frac < 0.7 && (over.node.type === 'frame' || over.node.type === 'group')) return { parent: over.node.id, index: (over.node.children || []).filter((c) => c.id !== dragId).length };
  const list = (over.parent ? over.parent.children : page.nodes).filter((c) => c.id !== dragId), at = list.findIndex((c) => c.id === over.node.id);
  return { parent: over.parent ? over.parent.id : null, index: frac <= 0.5 ? at + 1 : at }; // the panel lists top first: above a row is after it in the document
}

const folds = new Map(); // what the person folded or unfolded, by layer
const foldedNow = (n) => folds.get(n.id) ?? (n.children || []).length > FOLD_AT;
let shown = null; // what the panel holds now, so that a new selection only marks rows and leaves the keyboard's place alone
/** Rows made at a time: a page of thousands of layers gets more as the list is scrolled. */
export const AT_ONCE = 300;
/** Everything a row shows, as text: a row whose text is the same after a change stays as it is. */
const face = (r, solo, out) => [!!out?.(r.node.id), r.node.name, r.node.type, iconOf(r.node), r.depth, r.kids > 0, r.shut, !!r.node.hidden, !!r.node.locked, r.node.tag, solo === r.node.id].join('|');

const button = (what, label, title, ic, cls) => { const b = el('button', cls, icon(ic, 's'), { type: 'button', 'data-l': what, 'aria-label': label, title }); return b; };
function rowFor(r, { solo, out, tagRgb }) {
  const n = r.node, row = el('div', 'lrow' + (n.hidden ? ' off' : '') + (out?.(n.id) ? ' away' : ''), null, { role: 'treeitem', 'aria-level': r.depth + 1, 'aria-expanded': r.kids ? !r.shut : undefined }); row.dataset.id = n.id; row.style.setProperty('--d', String(r.depth));
  row.append(button('grip', `Drag to reorder ${n.name}`, 'Drag to reorder', 'grip', 'lgrip'), el('span', 'ltick', icon('tick', 's')));
  if (r.kids) { const f = button('fold', `${r.shut ? 'Unfold' : 'Fold'} ${n.name}`, r.shut ? 'Unfold' : 'Fold', 'right', 'lfold'); f.setAttribute('aria-expanded', String(!r.shut)); row.append(f); } else row.append(el('span', 'lfold'));
  row.append(el('span', 'lic', icon(iconOf(n), 's'))); if (n.tag && tagRgb(n.tag)) { const t = el('span', 'ltag', null, { title: `Tagged ${n.tag}` }); t.style.background = `rgb(${tagRgb(n.tag)})`; row.append(t); }
  const name = el('span', 'lname', n.name, { title: n.name }); name.dataset.l = 'name'; row.append(name);
  row.append(button('solo', `${solo === n.id ? 'Stop showing only' : 'Show only'} ${n.name}`, 'Show only this', 'solo', `lb${solo === n.id ? ' sol' : ''}`), button('eye', `${n.hidden ? 'Show' : 'Hide'} ${n.name}`, n.hidden ? 'Show' : 'Hide', n.hidden ? 'shut' : 'eye', `lb${n.hidden ? ' act' : ''}`), button('lock', `${n.locked ? 'Unlock' : 'Lock'} ${n.name}`, n.locked ? 'Unlock' : 'Lock', n.locked ? 'lock' : 'open', `lb${n.locked ? ' act' : ''}`));
  return row;
}

/** `several`: every tap on a row adds it or takes it away, and each row shows a tick. */
export function renderLayers(tree, { page, sel, solo, out = null, several = false, tagRgb, on }) {
  const again = () => { shown.page = null; renderLayers(tree, { page, sel, solo, out, several, tagRgb, on }); }; tree.classList.toggle('picking', several);
  if (!shown || shown.tree !== tree) shown = { tree, page: null, els: new Map(), faces: new Map(), rows: [], limit: AT_ONCE };
  if (shown.page !== page || shown.solo !== solo) {
    if (shown.id !== page.id) { shown.limit = AT_ONCE; shown.id = page.id; } const had = tree.contains(document.activeElement) ? document.activeElement.closest('.lrow')?.dataset.id : null, rows = rowsOf(page, foldedNow), els = new Map(), faces = new Map();
    for (const r of rows.slice(0, shown.limit)) { const id = r.node.id, f = face(r, solo, out), was = shown.faces.get(id) === f && shown.els.get(id); els.set(id, was || rowFor(r, { solo, out, tagRgb })); faces.set(id, f); }
    const want = [...els.values()], now = shown.at || []; if (!rows.length) { tree.textContent = ''; tree.append(el('div', 'lempty', 'Nothing drawn yet. Every shape you draw is listed here.')); } else if (want.length !== now.length || want.some((x, i) => x !== now[i])) { tree.textContent = ''; tree.append(...want); }
    tree.classList.toggle('flat', !rows.some((r) => r.kids)); Object.assign(shown, { page, solo, rows, els, faces, at: want }); if (had && els.has(had) && !tree.contains(document.activeElement)) els.get(had).focus();
  }
  const { rows, els } = shown, first = rows.find((r) => sel.has(r.node.id) && els.has(r.node.id)) || rows[0];
  for (const [id, row] of els) { const is = sel.has(id); if (row.classList.contains('on') !== is || !row.hasAttribute('aria-selected')) { row.classList.toggle('on', is); row.setAttribute('aria-selected', String(is)); } reach(row, !!first && id === first.node.id); }
  tree.onscroll = () => { if (shown.limit < rows.length && tree.scrollTop + tree.clientHeight > tree.scrollHeight - 400) { shown.limit += AT_ONCE; again(); } };
  tree.onclick = (e) => {
    const row = e.target.closest('.lrow'); if (!row) return; const id = row.dataset.id, what = e.target.closest('[data-l]')?.dataset.l;
    if (what === 'fold') { folds.set(id, !rows.find((r) => r.node.id === id).shut); again(); } else if (what === 'eye' || what === 'lock' || what === 'solo') on.toggle(id, what); else if (what !== 'grip') on.pick(id, several || e.shiftKey || e.metaKey || e.ctrlKey);
  };
  const startRename = (row) => rename(row.querySelector('[data-l=name]'), (v) => on.rename(row.dataset.id, v));
  tree.ondblclick = (e) => { if (e.target.closest('[data-l=name]')) startRename(e.target.closest('.lrow')); };
  tree.onkeydown = (e) => {
    const row = e.target.closest('.lrow'); if (!row || e.target.matches('input') || e.ctrlKey || e.metaKey || e.altKey) return; const i = rows.findIndex((r) => r.node.id === row.dataset.id), r = rows[i], go = (k) => { if (rows[k] && k >= shown.limit) { shown.limit = k + AT_ONCE; again(); } const t = rows[k] && shown.els.get(rows[k].node.id); if (!t) return; for (const x of shown.els.values()) reach(x, x === t); t.focus(); t.scrollIntoView?.({ block: 'nearest' }); };
    const does = { ArrowDown: () => go(i + 1), ArrowUp: () => go(i - 1), Home: () => go(0), End: () => go(rows.length - 1), F2: () => startRename(row), ArrowRight: () => { if (r.kids && r.shut) { folds.set(r.node.id, false); again(); } else if (r.kids) go(i + 1); }, ArrowLeft: () => { if (r.kids && !r.shut) { folds.set(r.node.id, true); again(); } else if (r.parent) go(rows.findIndex((x) => x.node.id === r.parent.id)); }, ...(e.target === row ? { Enter: () => on.pick(r.node.id, several || e.shiftKey), ' ': () => on.pick(r.node.id, several || e.shiftKey) } : {}) }[e.key];
    if (does) { e.preventDefault(); e.stopPropagation(); does(); }
  };
  tree.onpointerdown = (e) => { // reorder by the grip
    const g = e.target.closest('[data-l=grip]'); if (!g) return; e.preventDefault(); const id = g.closest('.lrow').dataset.id; g.setPointerCapture(e.pointerId);
    let drop = null; const mark = (t) => { for (const r of tree.querySelectorAll('.lrow')) r.classList.remove('dropin', 'dropup', 'dropdown'); if (t) t.row.classList.add(t.cls); };
    g.onpointermove = (ev) => {
      const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.lrow'); if (!target || !tree.contains(target)) { drop = null; mark(null); return; }
      const b = target.getBoundingClientRect(), frac = (ev.clientY - b.top) / b.height, over = rows.find((r) => r.node.id === target.dataset.id);
      drop = dropTarget(page, id, over, frac); mark(drop ? { row: target, cls: drop.parent === over.node.id ? 'dropin' : frac <= 0.5 ? 'dropup' : 'dropdown' } : null);
    };
    g.onpointerup = () => { g.onpointermove = g.onpointerup = null; mark(null); if (drop) on.move(id, drop.parent, drop.index); };
    g.onpointercancel = () => { g.onpointermove = g.onpointerup = null; mark(null); };
  };
}
/** One row at a time is in the tab order, with its buttons; the arrow keys reach the others. */
function reach(row, is) { const to = is ? 0 : -1; if (row.tabIndex === to && row.dataset.reach) return; row.dataset.reach = '1'; row.tabIndex = to; for (const b of row.querySelectorAll('button')) b.tabIndex = is ? 0 : -1; }

function rename(span, done) {
  if (!span) return; const inp = el('input', 'lrename', null, { 'aria-label': 'Layer name' }); inp.value = span.textContent; const was = inp.value, row = span.closest('.lrow');
  span.replaceWith(inp); inp.focus(); inp.select(); let gone = false;
  const end = (ok, back) => { if (gone) return; gone = true; const v = inp.value.trim(); inp.replaceWith(span); if (back) row.focus(); if (ok && v && v !== was) done(v); };
  inp.onkeydown = (e) => { if (e.key === 'Enter') end(true, true); if (e.key === 'Escape') end(false, true); e.stopPropagation(); }; inp.onblur = () => end(true, false);
}
