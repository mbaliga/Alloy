// The layers panel: the page's frames and groups as a tree, topmost first. A row picks its layer (Shift adds), double-click renames,
// the eye shows or hides, the lock locks, the dot soloes (a view setting, not saved), and dragging a row by its grip reorders it:
// onto the upper or lower part of a row it goes before or after it, onto the middle of a frame or group it goes inside.
// Every change is handed back to main.js as an op; this file changes nothing itself.
import { walk } from '../scene.js';

const ICON = {
  frame: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3v18M17 3v18M3 7h18M3 17h18"/></svg>',
  group: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 2.5"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>',
  eye: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  shut: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.6 3.5M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6"/></svg>',
  lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  open: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/></svg>',
  grip: '<svg width="12" height="16" viewBox="0 0 12 24" fill="currentColor"><circle cx="3" cy="7" r="1.6"/><circle cx="9" cy="7" r="1.6"/><circle cx="3" cy="12" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="3" cy="17" r="1.6"/><circle cx="9" cy="17" r="1.6"/></svg>',
};

/** The rows in panel order: topmost layer first, children under their parent. */
export function rowsOf(page) {
  const out = [], go = (list, parent, depth) => { for (let i = list.length - 1; i >= 0; i--) { const n = list[i]; out.push({ node: n, parent, depth, index: i }); go(n.children || [], n, depth + 1); } };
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

export function renderLayers(el, { page, sel, solo, tagRgb, on }) {
  const rows = rowsOf(page); el.textContent = '';
  if (!rows.length) { const e = document.createElement('div'); e.className = 'lempty'; e.textContent = 'No frames yet. Press F, or pick Frame, and drag on the canvas.'; el.append(e); return; }
  for (const r of rows) {
    const n = r.node, row = document.createElement('div');
    row.className = 'lrow' + (sel.has(n.id) ? ' on' : '') + (n.hidden ? ' off' : ''); row.dataset.id = n.id; row.style.paddingLeft = 6 + r.depth * 14 + 'px';
    row.setAttribute('role', 'treeitem'); row.setAttribute('aria-selected', String(sel.has(n.id))); row.setAttribute('aria-level', String(r.depth + 1));
    const tag = n.tag ? `<span class="ltag" title="Tagged ${n.tag}" style="background:rgb(${tagRgb(n.tag)})"></span>` : '';
    row.innerHTML = `<button class="lgrip" data-l="grip" aria-label="Drag to reorder ${esc(n.name)}">${ICON.grip}</button><span class="lic">${ICON[n.type] || ''}</span>${tag}<span class="lname" data-l="name">${esc(n.name)}</span>`
      + `<button class="lb${solo === n.id ? ' sol' : ''}" data-l="solo" aria-label="${solo === n.id ? 'Stop showing only' : 'Show only'} ${esc(n.name)}" title="Show only this">●</button>`
      + `<button class="lb${n.hidden ? ' act' : ''}" data-l="eye" aria-label="${n.hidden ? 'Show' : 'Hide'} ${esc(n.name)}" title="${n.hidden ? 'Show' : 'Hide'}">${n.hidden ? ICON.shut : ICON.eye}</button>`
      + `<button class="lb${n.locked ? ' act' : ''}" data-l="lock" aria-label="${n.locked ? 'Unlock' : 'Lock'} ${esc(n.name)}" title="${n.locked ? 'Unlock' : 'Lock'}">${n.locked ? ICON.lock : ICON.open}</button>`;
    el.append(row);
  }
  el.onclick = (e) => {
    const row = e.target.closest('.lrow'); if (!row) return; const id = row.dataset.id, what = e.target.closest('[data-l]')?.dataset.l;
    if (what === 'eye' || what === 'lock' || what === 'solo') on.toggle(id, what); else if (what !== 'grip') on.pick(id, e.shiftKey || e.metaKey || e.ctrlKey);
  };
  el.ondblclick = (e) => { const nm = e.target.closest('[data-l=name]'); if (!nm) return; const id = nm.closest('.lrow').dataset.id; rename(nm, (v) => on.rename(id, v)); };
  el.onpointerdown = (e) => { // reorder by the grip
    const g = e.target.closest('[data-l=grip]'); if (!g) return; e.preventDefault(); const id = g.closest('.lrow').dataset.id; g.setPointerCapture(e.pointerId);
    let drop = null; const mark = (t) => { for (const r of el.querySelectorAll('.lrow')) r.classList.remove('dropin', 'dropup', 'dropdown'); if (t) t.row.classList.add(t.cls); };
    g.onpointermove = (ev) => {
      const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.lrow'); if (!target || !el.contains(target)) { drop = null; mark(null); return; }
      const b = target.getBoundingClientRect(), frac = (ev.clientY - b.top) / b.height, over = rows.find((r) => r.node.id === target.dataset.id);
      drop = dropTarget(page, id, over, frac); mark(drop ? { row: target, cls: drop.parent === over.node.id ? 'dropin' : frac <= 0.5 ? 'dropup' : 'dropdown' } : null);
    };
    g.onpointerup = () => { g.onpointermove = g.onpointerup = null; mark(null); if (drop) on.move(id, drop.parent, drop.index); };
    g.onpointercancel = () => { g.onpointermove = g.onpointerup = null; mark(null); };
  };
}

function rename(span, done) {
  const inp = document.createElement('input'); inp.value = span.textContent; inp.className = 'lrename'; inp.setAttribute('aria-label', 'Layer name');
  span.replaceWith(inp); inp.focus(); inp.select(); let gone = false;
  const end = (ok) => { if (gone) return; gone = true; if (ok && inp.value.trim() && inp.value !== span.textContent) done(inp.value.trim()); else inp.replaceWith(span); };
  inp.onkeydown = (e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); e.stopPropagation(); }; inp.onblur = () => end(true);
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
