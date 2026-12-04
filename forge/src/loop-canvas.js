// The loop canvas: Forge's UI over the shared designer core (src/loop/designer.js). Draw a loop as steps and wires, drag steps, connect them,
// say what each wire tests, write the prompts, undo and redo, see how the loop fits this app, and save it to the library. All the editing
// rules (what an edit does, what makes a loop valid) are the core's; this file is only the drawing and the panels. Built-in loops open
// read-only: "Duplicate and edit" makes a copy that is yours.
import { FORGE_KINDS, openDraft, toDefinition, addStep, removeStep, moveStep, setStep, connect, disconnect, setWire, tidy, createHistory, validateLoop, defaultsOf, setDefaults, nameOf, fitsForge, OUTCOME_LABEL } from './loop-library.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
const NW = 104, NH = 38, K_MIN = 0.25, K_MAX = 3, GRID = 24;
import { icon } from './icons.js';
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clone = (o) => JSON.parse(JSON.stringify(o));

export function mountLoopCanvas({ h, root, library, say, blip, onSaved, onRun, getProfileOpts }) {
  const st = { hist: null, dr: null, sel: null, selWire: null, connect: null, dirty: false, readOnly: false, name: '', objective: '', defaults: {}, view: { x: 0, y: 0, k: 1 }, auto: true };
  const holder = h('div', { class: 'lc-stage' }), bar = h('div', { class: 'lc-bar', role: 'toolbar', 'aria-label': 'Loop canvas tools' }), zoomBar = h('div', { class: 'lc-zoom', role: 'toolbar', 'aria-label': 'Zoom' }), histBar = h('div', { class: 'lc-hist', role: 'toolbar', 'aria-label': 'Undo and redo' });
  const side = h('div', { class: 'lc-side' }), msgs = h('div', { class: 'lc-msgs', role: 'status' }), actions = h('div', { class: 'lc-acts' });
  const banner = h('div', { class: 'lc-banner', hidden: true }), head = h('div', { class: 'lc-head' }), anchor = h('div', { class: 'lc-anchor', hidden: true });
  const foot = h('div', { class: 'lc-foot' }, histBar, zoomBar), dockEl = h('div', { class: 'lc-dock' }, bar, foot); holder.append(dockEl);
  root.append(head, banner, anchor, msgs, side); anchor.after(holder);
  const stepById = (id) => st.dr.steps.find((s) => s.id === id);

  /** An edit: the core returns the new draft; it goes on the undo stack. */
  function edit(fn, keepSel = false) {
    try { let next = fn(st.dr); if (next.added && !next.added.startsWith('w')) next = clearOfOthers(next, next.added); st.hist.push(next); st.dr = next; st.dirty = true; if (next.added) { if (next.added.startsWith('w')) { st.selWire = next.added; st.sel = null; } else { st.sel = next.added; st.selWire = null; } } else if (!keepSel) { /* selection stays */ } blip && blip(780); renderAll(); if (st.auto) fitView(); }
    catch (e) { say('✕ ' + (e.message || e)); }
  }
  /** A new step never lands on top of another: it slides down to the first free spot. */
  function clearOfOthers(d, id) {
    const me = d.steps.find((x) => x.id === id); if (!me) return d; let y = me.y;
    for (let i = 0; i < 30 && d.steps.some((o) => o.id !== id && me.x < o.x + NW + 16 && me.x + NW + 16 > o.x && y < o.y + NH + 16 && y + NH + 16 > o.y); i++) y += NH + 20;
    if (y === me.y) return d; const m = moveStep(d, id, me.x, y); return { ...m, added: d.added };
  }
  /** A change that is still being typed or dragged: shown now, put on the undo stack when it is finished. */
  const live = (fn) => { st.dr = fn(st.dr); st.dirty = true; };
  const settle = () => { st.hist.push(st.dr); renderAll(); };

  function load(def) {
    const ro = library.isBuiltin(def.loopId); st.dr = openDraft(def, FORGE_KINDS); st.hist = createHistory(st.dr);
    Object.assign(st, { sel: null, selWire: null, connect: null, dirty: false, readOnly: ro, auto: true, name: def.name || nameOf(def), objective: def.objective || '', defaults: defaultsOf(def) }); renderAll(); requestAnimationFrame(() => st.auto && fitView());
  }
  const current = () => { const def = toDefinition(st.dr); def.name = st.name.trim() || 'My loop'; def.objective = st.objective; setDefaults(def, st.defaults); return def; };

  // ---------- the view: pan and zoom (the dot grid moves with the graph)
  /** What the floating tools take from the stage: in the pane they sit top and bottom; on the page's surface they share one row at the bottom (the top is where Forge's messages appear). */
  const reserves = () => { const row = getComputedStyle(dockEl).display === 'flex'; return row ? { top: 16, bot: (dockEl.offsetHeight || 40) + 14 } : { top: (bar.offsetHeight || 36) + 16, bot: (foot.offsetHeight || 36) + 14 }; };
  const TB = () => reserves().top;
  function contentBox() { const xs = st.dr.steps.map((s) => s.x), ys = st.dr.steps.map((s) => s.y); const x0 = Math.min(...xs, 0) - 12, y0 = Math.min(...ys, 80) - 44; return { x0, y0, x1: Math.max(...xs, 0) + NW + 12, y1: Math.max(...ys, 0) + NH + 20 }; }
  function applyView() {
    const { x, y, k } = st.view; if (st.world) st.world.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
    holder.style.setProperty('--gx', x + 'px'); holder.style.setProperty('--gy', y + 'px'); holder.style.setProperty('--gk', String(GRID * k) + 'px');
  }
  /** Fit every step into the stage (below the tools); on a phone the floor is higher so the text stays readable and the rest is reached by panning. */
  function fitView() {
    const w = holder.clientWidth, hh = holder.clientHeight; if (!w || !hh || !st.dr || !st.dr.steps.length) return;
    const B = contentBox(), bw = B.x1 - B.x0, bh = B.y1 - B.y0, pad = 16, top = TB(), bot = reserves().bot, aw = w - 2 * pad, ah = hh - top - bot;
    const k = clamp(Math.min(aw / bw, ah / bh), coarse() ? 0.42 : 0.3, 1.4);
    const x = bw * k <= aw ? (w - bw * k) / 2 - B.x0 * k : pad - B.x0 * k, y = bh * k <= ah ? top + (ah - bh * k) / 2 - B.y0 * k : top - B.y0 * k;
    st.view = { x, y, k }; st.auto = true; applyView();
  }
  function zoomAt(cx, cy, f) { const r = holder.getBoundingClientRect(), v = st.view, k = clamp(v.k * f, K_MIN, K_MAX), px = cx - r.left, py = cy - r.top, r2 = k / v.k; st.view = { k, x: px - (px - v.x) * r2, y: py - (py - v.y) * r2 }; st.auto = false; applyView(); }
  const zoomCentre = (f) => { const r = holder.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
  function panIntoView(el) {
    const r = el.getBoundingClientRect(), s = holder.getBoundingClientRect(); if (!r.width) return; const top = s.top + TB(), bottom = s.bottom - reserves().bot + 12, m = 12; let dx = 0, dy = 0;
    if (r.left < s.left + m) dx = s.left + m - r.left; else if (r.right > s.right - m) dx = s.right - m - r.right;
    if (r.top < top) dy = top - r.top; else if (r.bottom > bottom) dy = bottom - r.bottom;
    if (dx || dy) { st.view = { ...st.view, x: st.view.x + dx, y: st.view.y + dy }; st.auto = false; applyView(); }
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (st.dr && st.auto) fitView(); else applyView(); }).observe(holder);

  // ---------- drawing
  function wirePath(w) {
    const a = stepById(w.from), b = stepById(w.to); if (!a || !b) return null;
    const ax = a.x + NW / 2, ay = a.y + NH / 2, bx = b.x + NW / 2, by = b.y + NH / 2, back = b.x + 2 < a.x || (Math.abs(b.x - a.x) < 4 && b.y < a.y);
    if (back) { const top = Math.min(a.y, b.y) - 36; return { d: `M${ax} ${a.y} C ${ax} ${top}, ${bx} ${top}, ${bx} ${b.y}`, lx: (ax + bx) / 2, ly: (a.y + b.y + 6 * top) / 8 - 9 }; }
    const sx = a.x + NW, ex = b.x, same = Math.abs(ay - by) < 6;
    return { d: same ? `M${sx} ${ay} L${ex - 2} ${by}` : `M${sx} ${ay} C ${sx + 30} ${ay}, ${ex - 30} ${by}, ${ex - 2} ${by}`, lx: (sx + ex) / 2, ly: (ay + by) / 2 - 10 };
  }
  const trunc = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + '…' : t);
  /** A wire's label sits on a pill above its line; if the pill would cover a step it is lifted clear. */
  function labelBox(p, text) {
    const w = Math.max(24, String(text).length * 6.2 + 12), hh = 14; let y = p.ly;
    for (let i = 0; i < 8; i++) { const hit = st.dr.steps.find((n) => p.lx + w / 2 > n.x - 2 && p.lx - w / 2 < n.x + NW + 2 && y + hh / 2 > n.y - 2 && y - hh / 2 < n.y + NH + 2); if (!hit) break; y = hit.y - hh / 2 - 6; }
    return { x: p.lx - w / 2, y: y - hh / 2, w, h: hh, cy: y };
  }
  function draw() {
    const ae = document.activeElement, fid = ae && holder.contains(ae) ? (ae.dataset.step ? 'step:' + ae.dataset.step : ae.dataset.wire ? 'wire:' + ae.dataset.wire : null) : null;
    const fit = st.fit, tw = coarse();
    const s = svg('svg', { class: 'lc-svg', role: 'group', 'aria-label': 'Loop canvas' }), world = svg('g', { class: 'lc-world' });
    s.append(svg('defs', {}, svg('marker', { id: 'lc-arr', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto' }, svg('path', { d: 'M0 0L8 4L0 8z', fill: 'currentColor' }))), world);
    const labels = [];
    for (const w of st.dr.wires) {
      const p = wirePath(w); if (!p) continue;
      const g = svg('g', { class: 'lc-wire' + (st.selWire === w.id ? ' sel' : '') + (w.cond ? ' cond' : ''), 'data-wire': w.id, tabindex: 0, role: 'button', 'aria-label': `Wire ${(stepById(w.from) || {}).name} to ${(stepById(w.to) || {}).name}${w.label ? ', ' + w.label : ''}${w.cond ? ', conditional' : ''}` });
      g.append(svg('path', { d: p.d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'marker-end': 'url(#lc-arr)', class: 'lc-line' }), svg('path', { d: p.d, fill: 'none', stroke: 'transparent', 'stroke-width': Math.max(14, (tw ? 44 : 16) / st.view.k), class: 'hit' }));
      world.append(g);
      if (w.label) { const b = labelBox(p, w.label); labels.push(svg('g', { class: 'lc-wl' + (st.selWire === w.id ? ' sel' : ''), 'data-wire': w.id, 'data-for': w.id }, svg('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 7, class: 'lc-pill' }), svg('text', { x: p.lx, y: b.cy + 3, 'text-anchor': 'middle' }, trunc(w.label, 18)))); }
    }
    for (const n of st.dr.steps) {
      const K = FORGE_KINDS.get(n.kind) || {}, state = fit && fit.perNode[n.id];
      const g = svg('g', { class: 'lc-node ' + n.kind + (st.sel === n.id ? ' sel' : '') + (st.connect === n.id ? ' from' : '') + (K.fixed ? ' pass' : '') + (state === 'missing' ? ' missing' : state === 'degraded' ? ' degraded' : ''), 'data-step': n.id, tabindex: 0, role: 'button', 'aria-pressed': String(st.sel === n.id), 'aria-label': `${K.label || n.kind} step ${n.name}${state && state !== 'ok' ? ', ' + state + ' in this app' : ''}` });
      const hx = Math.max(0, (44 / st.view.k - NW) / 2), hy = Math.max(0, (44 / st.view.k - NH) / 2);
      g.append(svg('title', {}, n.name + (K.label ? ' (' + K.label + ')' : '')), svg('rect', { x: n.x - 5, y: n.y - 5, width: NW + 10, height: NH + 10, rx: (K.fixed ? 22 : 14), class: 'lc-ring' }),
        tw ? svg('rect', { x: n.x - hx, y: n.y - hy, width: NW + 2 * hx, height: NH + 2 * hy, class: 'lc-hit', fill: 'transparent' }) : null,
        svg('rect', { x: n.x, y: n.y, width: NW, height: NH, rx: K.fixed ? 20 : 10, class: 'lc-body' }), svg('text', { x: n.x + NW / 2, y: n.y + (K.prompt ? 17 : NH / 2 + 4), 'text-anchor': 'middle', class: 'lc-name-t' }, trunc(n.name, 12)));
      if (K.prompt) g.append(svg('text', { x: n.x + NW / 2, y: n.y + 29, 'text-anchor': 'middle', class: 'lc-kind' }, trunc(K.label, 16)));
      if (state === 'missing' || state === 'degraded') g.append(svg('text', { x: n.x + NW - 8, y: n.y + 13, 'text-anchor': 'end', class: 'lc-flag' }, state === 'missing' ? '✕' : '–'));
      world.append(g);
    }
    world.append(...labels); // labels last: above every wire and step
    for (const b of [...holder.querySelectorAll(':scope > svg')]) b.remove();
    holder.prepend(s); st.svg = s; st.world = world; applyView();
    if (fid) { const [k, id] = fid.split(':'); const el = s.querySelector(`[data-${k === 'step' ? 'step' : 'wire'}="${id}"]`); el && el.focus({ preventScroll: true }); }
  }
  function toWorld(e) { const v = st.view, r = holder.getBoundingClientRect(); return { x: (e.clientX - r.left - v.x) / v.k, y: (e.clientY - r.top - v.y) / v.k }; }

  // ---------- pointer: drag a step, pan on the empty grid, pinch to zoom, tap to select
  const ptrs = new Map(); let gest = null;
  holder.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.lc-dock') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { holder.setPointerCapture(e.pointerId); } catch (_) { /* no capture: the gesture still works while the pointer is over the stage */ }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gest = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: st.view.k }; return; }
    const ne = e.target.closest('[data-step]'), we = e.target.closest('[data-wire]'), n = ne && stepById(ne.dataset.step);
    if (n && !st.readOnly) { const p = toWorld(e); gest = { type: 'node', n, dx: p.x - n.x, dy: p.y - n.y, moved: false, x: e.clientX, y: e.clientY }; }
    else gest = { type: 'pan', node: n, wire: we && we.dataset.wire, moved: false, x: e.clientX, y: e.clientY, vx: st.view.x, vy: st.view.y };
    holder.classList.add('gripping');
  });
  holder.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (!gest) return;
    if (gest.type === 'pinch' && ptrs.size >= 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, v = st.view, k = clamp(gest.k * d / gest.d, K_MIN, K_MAX); zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, k / v.k); return; }
    if (Math.hypot(e.clientX - gest.x, e.clientY - gest.y) < 4 && !gest.moved) return;
    gest.moved = true;
    if (gest.type === 'node') { const p = toWorld(e), n = gest.n; live((d) => moveStep(d, n.id, p.x - gest.dx, p.y - gest.dy)); draw(); }
    else if (gest.type === 'pan') { st.view = { ...st.view, x: gest.vx + e.clientX - gest.x, y: gest.vy + e.clientY - gest.y }; st.auto = false; applyView(); holder.classList.add('panning'); }
  });
  const endGesture = (e, cancel) => {
    ptrs.delete(e.pointerId); const g = gest; if (ptrs.size) { if (g && g.type === 'pinch') gest = null; return; } gest = null; holder.classList.remove('gripping', 'panning'); if (!g || cancel) { if (g && g.type === 'node' && g.moved) settle(); return; }
    if (g.type === 'node') { if (g.moved) settle(); else pick(g.n); }
    else if (g.type === 'pan' && !g.moved) { if (g.node) pick(g.node); else if (g.wire) { st.selWire = g.wire; st.sel = null; renderSide(); renderBar(); draw(); } else if (st.sel || st.selWire || st.connect) { st.sel = st.selWire = st.connect = null; renderAll(); } }
  };
  holder.addEventListener('pointerup', (e) => endGesture(e, false)); holder.addEventListener('pointercancel', (e) => endGesture(e, true));
  holder.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016))); }, { passive: false });

  // ---------- keyboard: Tab through steps and wires; arrows to the neighbour; Enter selects; Delete removes; Shift+arrows nudge; Escape lets go
  function neighbour(n, dir) {
    let best = null, bd = 1e9; const [dx, dy] = dir;
    for (const m of st.dr.steps) { if (m === n) continue; const vx = m.x - n.x, vy = m.y - n.y, along = vx * dx + vy * dy; if (along <= 4) continue; const d = along + 2.2 * Math.abs(dx ? vy : vx); if (d < bd) { bd = d; best = m; } }
    return best;
  }
  const focusStep = (id) => { const el = st.svg && st.svg.querySelector(`[data-step="${id}"]`); if (el) el.focus(); };
  function del() { const selStep = st.sel && stepById(st.sel), K = selStep && FORGE_KINDS.get(selStep.kind); if (st.readOnly) return; if (st.selWire) { const id = st.selWire; st.selWire = null; edit((d) => disconnect(d, id), true); } else if (selStep && !K.required && !K.fixed) { const id = st.sel; st.sel = null; edit((d) => removeStep(d, id), true); } }
  const undo = () => { if (st.readOnly || !st.hist.canUndo()) return; st.dr = st.hist.undo(); st.dirty = true; st.sel = st.selWire = null; renderAll(); };
  const redo = () => { if (st.readOnly || !st.hist.canRedo()) return; st.dr = st.hist.redo(); st.dirty = true; st.sel = st.selWire = null; renderAll(); };
  holder.addEventListener('focusin', (e) => { const el = e.target.closest && e.target.closest('[data-step],[data-wire]'); if (el) panIntoView(el); });
  holder.addEventListener('keydown', (e) => {
    if (e.target.closest('.lc-dock')) return;
    const ne = e.target.closest('[data-step]'), we = e.target.closest('[data-wire]'), n = ne && stepById(ne.dataset.step), mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; } if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (n) pick(n); else if (we) { st.selWire = we.dataset.wire; st.sel = null; renderSide(); renderBar(); draw(); } return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (n && st.sel !== n.id) { st.sel = n.id; st.selWire = null; } else if (we && st.selWire !== we.dataset.wire) { st.selWire = we.dataset.wire; st.sel = null; } del(); return; }
    if (e.key === 'Escape') { if (st.connect || st.sel || st.selWire) { st.connect = st.sel = st.selWire = null; renderAll(); } return; }
    if (e.key === '+' || e.key === '=') { zoomCentre(1.25); return; } if (e.key === '-') { zoomCentre(0.8); return; } if (e.key === '0') { fitView(); return; }
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (dir && n) { e.preventDefault(); if (e.shiftKey) { if (!st.readOnly) { const k = 16; live((d) => moveStep(d, n.id, n.x + dir[0] * k, n.y + dir[1] * k)); draw(); clearTimeout(st.nudge); st.nudge = setTimeout(settle, 500); } } else { const m = neighbour(n, dir); if (m) focusStep(m.id); } }
  });

  function pick(n) {
    if (st.connect && !st.readOnly) { const from = st.connect; st.connect = null; if (from !== n.id) edit((d) => connect(d, from, n.id)); else renderAll(); return; }
    st.sel = n.id; st.selWire = null; renderSide(); renderBar(); draw();
  }

  // ---------- panels
  function renderHead() {
    head.textContent = '';
    head.append(h('input', { class: 'lc-name', value: st.name, 'aria-label': 'Loop name', disabled: st.readOnly, oninput: (e) => { st.name = e.target.value; st.dirty = true; renderMsgs(); } }), actions);
  }
  function renderBar() {
    bar.textContent = ''; zoomBar.textContent = ''; histBar.textContent = ''; const ro = st.readOnly;
    const b = (ic, label, fn, o = {}) => h('button', { type: 'button', class: 'ib' + (o.on ? ' on' : ''), disabled: !!o.disabled, title: o.tip || label, 'aria-label': label, 'data-tool': o.id || ic, 'aria-pressed': o.on != null ? String(!!o.on) : undefined, onclick: fn }, ic.length > 2 ? icon(ic, 16) : ic);
    const sep = () => h('span', { class: 'lc-sep', 'aria-hidden': 'true' });
    const adds = [['review', 'eye'], ['critic', 'sparkles'], ['approve', 'circle-check']];
    for (const [k, ic] of adds) { const K = FORGE_KINDS.get(k); bar.append(b(ic, 'Add ' + K.label.toLowerCase(), () => edit((d) => addStep(d, k)), { id: 'add-' + k, disabled: ro || (K.single && st.dr.steps.some((s) => s.kind === k)), tip: 'Add ' + K.label.toLowerCase() + ': ' + (K.tip || '') })); }
    const selStep = st.sel && stepById(st.sel), selK = selStep && FORGE_KINDS.get(selStep.kind);
    bar.append(sep(), b('spline', st.connect ? 'Pick the target' : 'Connect', () => { if (st.connect) st.connect = null; else if (st.sel) st.connect = st.sel; else say('Select a step first, then press Connect and pick the step it leads to.'); renderAll(); }, { id: 'connect', disabled: ro, on: !!st.connect, tip: 'Connect: select a step, press this, then pick the step it should lead to' }),
      b('layout-template', 'Tidy', () => edit((d) => tidy(d), true), { id: 'tidy', disabled: ro, tip: 'Tidy: lay the steps out in order' }),
      b('trash-2', 'Delete', del, { id: 'delete', disabled: ro || (!st.selWire && !(selStep && !selK.required && !selK.fixed)), tip: 'Delete the selected wire or step (the steps every loop needs stay)' }));
    histBar.append(b('undo-2', 'Undo', undo, { id: 'undo', disabled: ro || !st.hist.canUndo(), tip: 'Undo the last change' }), b('redo-2', 'Redo', redo, { id: 'redo', disabled: ro || !st.hist.canRedo(), tip: 'Redo' }));
    zoomBar.append(b('maximize', 'Fit the graph', fitView, { id: 'fit', tip: 'Fit the whole graph' }), b('−', 'Zoom out', () => zoomCentre(0.8), { id: 'zoom-out', tip: 'Zoom out' }), b('+', 'Zoom in', () => zoomCentre(1.25), { id: 'zoom-in', tip: 'Zoom in' }));
  }
  function renderSide() {
    side.textContent = ''; const ro = st.readOnly;
    if (st.selWire) {
      const w = st.dr.wires.find((x) => x.id === st.selWire); if (!w) return;
      const T = (FORGE_KINDS.get((stepById(w.from) || {}).kind) || {}).conditions || [];
      const sel = h('select', { 'aria-label': 'What this wire tests', disabled: ro, onchange: (e) => edit((d) => setWire(d, w.id, { cond: e.target.value }), true) }, h('option', { value: '' }, 'always (the default way)'), ...T.map(([c, t]) => h('option', { value: c, selected: w.cond === c }, 'when ' + t)));
      if (w.cond && !T.some(([c]) => c === w.cond)) sel.append(h('option', { value: w.cond, selected: true }, w.cond));
      side.append(h('div', { class: 'mono' }, `Wire: ${(stepById(w.from) || {}).name} → ${(stepById(w.to) || {}).name}`),
        h('label', { class: 'lf' }, h('span', {}, 'Label'), h('input', { value: w.label, disabled: ro, oninput: (e) => { live((d) => setWire(d, w.id, { label: e.target.value })); draw(); }, onchange: settle })),
        h('label', { class: 'lf' }, h('span', {}, 'Goes this way'), sel), h('div', { class: 'faint' }, 'Test all but one wire; the untested wire is the default.'));
      return;
    }
    const s = st.sel && stepById(st.sel);
    if (s) {
      const K = FORGE_KINDS.get(s.kind) || {};
      side.append(h('div', { class: 'mono' }, `${K.label || s.kind} step`), h('div', { class: 'faint' }, K.tip || ''));
      const f = st.fit && st.fit.findings.filter((x) => x.node === s.id); for (const x of f || []) side.append(h('div', { class: x.degraded ? 'faint small' : 'warn small' }, `${x.degraded ? '–' : '✕'} ${x.requirement}: ${x.observed}. ${x.remediation}`));
      if (!K.fixed) side.append(h('label', { class: 'lf' }, h('span', {}, 'Name'), h('input', { value: s.name, disabled: ro, oninput: (e) => { live((d) => setStep(d, s.id, { name: e.target.value })); draw(); }, onchange: settle })));
      if (K.prompt) side.append(h('label', { class: 'lf' }, h('span', {}, 'Prompt'), h('textarea', { rows: 6, value: s.prompt, disabled: ro, oninput: (e) => live((d) => setStep(d, s.id, { prompt: e.target.value })), onchange: settle })), h('div', { class: 'faint' }, 'You can use ${goal}, ${styleBrief}, ${hint} and ${threshold}.'));
      return;
    }
    const field = (k, label, o = {}) => h('label', { class: 'lf' }, h('span', {}, label), o.area ? h('textarea', { rows: 2, value: st.defaults[k] ?? '', disabled: ro, oninput: (e) => { st.defaults[k] = e.target.value; st.dirty = true; } }) : h('input', { type: o.num ? 'number' : 'text', value: st.defaults[k] ?? '', disabled: ro, step: o.step, oninput: (e) => { st.defaults[k] = o.num ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value; st.dirty = true; } }));
    side.append(h('div', { class: 'mono' }, 'This loop'), h('label', { class: 'lf' }, h('span', {}, 'What it is for'), h('textarea', { rows: 2, value: st.objective, disabled: ro, oninput: (e) => { st.objective = e.target.value; st.dirty = true; } })),
      h('div', { class: 'mono' }, 'Starts with'), field('goal', 'Goal', { area: true }), field('styleBrief', 'Style brief', { area: true }), field('threshold', 'Score at least', { num: true, step: 0.5 }), field('maxRounds', 'Rounds', { num: true, step: 1 }), field('hint', 'Direction'));
  }
  function renderBanner() {
    banner.hidden = !st.readOnly; banner.textContent = '';
    if (st.readOnly) banner.append(h('span', {}, 'This loop ships with Forge and cannot be changed. '), h('button', { class: 'btn', type: 'button', onclick: () => { const d = library.duplicate(st.dr.def.loopId); load(d); onSaved && onSaved(d); say('Made your own copy. Change it here.'); } }, 'Duplicate and edit'));
  }
  function renderMsgs() {
    msgs.textContent = ''; let v, fit;
    try { const def = current(); v = validateLoop(def); fit = fitsForge(def, getProfileOpts && getProfileOpts()); } catch (e) { v = { ok: false, errors: [String(e.message || e)], warnings: [] }; fit = null; }
    const changed = st.fit && fit && JSON.stringify(st.fit.perNode) !== JSON.stringify(fit.perNode); st.fit = fit; if (changed) draw();
    msgs.append(h('div', { class: v.ok ? 'good' : 'warn' }, v.ok ? '✓ This loop is valid and can run.' : `✕ ${v.errors.length} thing${v.errors.length === 1 ? '' : 's'} to fix before it can be saved`));
    for (const e of v.errors) msgs.append(h('div', { class: 'warn small' }, e)); for (const w of v.warnings) msgs.append(h('div', { class: 'faint small' }, '· ' + w));
    if (fit) { msgs.append(h('div', { class: 'fitline ' + (fit.runnable ? 'good' : 'warn') }, h('span', { class: 'mono' }, 'In this app'), ' ' + OUTCOME_LABEL[fit.outcome])); for (const f of fit.findings.slice(0, 4)) msgs.append(h('div', { class: 'faint small' }, `· ${f.requirement}: ${f.observed}. ${f.remediation}`)); }
    actions.textContent = '';
    actions.append(h('button', { class: 'btn', type: 'button', 'data-act': 'save', disabled: st.readOnly || !v.ok || !st.dirty, onclick: save }, st.dirty ? 'Save loop' : 'Saved'),
      h('button', { class: 'btn ghost', type: 'button', 'data-act': 'copy', disabled: st.dirty || !st.dr, title: st.dirty ? 'Save first' : 'Make a copy to edit', onclick: copy }, 'Copy'),
      h('button', { class: 'btn ghost', type: 'button', 'data-act': 'run', disabled: !v.ok || st.dirty, title: st.dirty ? 'Save first' : 'Open this loop on the Run tab', onclick: () => onRun && onRun(st.dr.def.loopId) }, 'Use in Run'));
  }
  function copy() { try { const d = library.duplicate(st.dr.def.loopId); load(d); onSaved && onSaved(d); say('Made your own copy. Change it here.'); } catch (e) { say('✕ ' + (e.message || e)); } }
  function save() {
    try { const def = current(); library.save(def); st.dr = { ...st.dr, def: clone(def) }; st.dirty = false; blip && blip(980); say(`Saved "${def.name}".`); onSaved && onSaved(def); renderAll(); }
    catch (e) { say('✕ ' + (e.message || e)); }
  }
  function renderAll() { renderHead(); renderBanner(); renderBar(); renderMsgs(); draw(); renderSide(); }

  return { open(def) { load(def); }, isDirty: () => st.dirty, current: () => (st.dr ? current() : null), stage: holder, fit: fitView, zoom: (f) => zoomCentre(f), view: () => ({ ...st.view }),
    /** Put the stage in another element (the page's surface), or back in the pane when called with nothing. */
    dock(host) { if (host) { if (holder.parentNode !== host) host.append(holder); } else if (holder.previousSibling !== anchor) anchor.after(holder); requestAnimationFrame(() => (st.auto ? fitView() : applyView())); } };
}
