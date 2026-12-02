// The loop canvas: Forge's UI over the shared designer core (src/loop/designer.js). Draw a loop as steps and wires, drag steps, connect them,
// say what each wire tests, write the prompts, undo and redo, see how the loop fits this app, and save it to the library. All the editing
// rules (what an edit does, what makes a loop valid) are the core's; this file is only the drawing and the panels. Built-in loops open
// read-only: "Duplicate and edit" makes a copy that is yours.
import { FORGE_KINDS, openDraft, toDefinition, addStep, removeStep, moveStep, setStep, connect, disconnect, setWire, tidy, createHistory, validateLoop, defaultsOf, setDefaults, nameOf, fitsForge, OUTCOME_LABEL } from './loop-library.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
const NW = 96, NH = 34;
const clone = (o) => JSON.parse(JSON.stringify(o));

export function mountLoopCanvas({ h, root, library, say, blip, onSaved, onRun, getProfileOpts }) {
  const st = { hist: null, dr: null, sel: null, selWire: null, connect: null, dirty: false, readOnly: false, name: '', objective: '', defaults: {} };
  const holder = h('div', { class: 'lc-stage' }), bar = h('div', { class: 'lc-bar', role: 'toolbar', 'aria-label': 'Loop canvas' }), side = h('div', { class: 'lc-side' }), msgs = h('div', { class: 'lc-msgs', role: 'status' });
  const banner = h('div', { class: 'lc-banner', hidden: true }), head = h('div', { class: 'lc-head' });
  root.append(head, banner, bar, holder, side, msgs);
  const stepById = (id) => st.dr.steps.find((s) => s.id === id);

  /** An edit: the core returns the new draft; it goes on the undo stack. */
  function edit(fn, keepSel = false) {
    try { const next = fn(st.dr); st.hist.push(next); st.dr = next; st.dirty = true; if (next.added) { if (next.added.startsWith('w')) { st.selWire = next.added; st.sel = null; } else { st.sel = next.added; st.selWire = null; } } else if (!keepSel) { /* selection stays */ } blip && blip(780); renderAll(); }
    catch (e) { say('✕ ' + (e.message || e)); }
  }
  /** A change that is still being typed or dragged: shown now, put on the undo stack when it is finished. */
  const live = (fn) => { st.dr = fn(st.dr); st.dirty = true; };
  const settle = () => { st.hist.push(st.dr); renderAll(); };

  function load(def) {
    const ro = library.isBuiltin(def.loopId); st.dr = openDraft(def, FORGE_KINDS); st.hist = createHistory(st.dr);
    Object.assign(st, { sel: null, selWire: null, connect: null, dirty: false, readOnly: ro, name: def.name || nameOf(def), objective: def.objective || '', defaults: defaultsOf(def) }); renderAll();
  }
  const current = () => { const def = toDefinition(st.dr); def.name = st.name.trim() || 'My loop'; def.objective = st.objective; setDefaults(def, st.defaults); return def; };

  // ---------- drawing
  function bounds() { const xs = st.dr.steps.map((s) => s.x), ys = st.dr.steps.map((s) => s.y); return { x0: Math.min(0, ...xs) - 20, y0: Math.min(...ys, 80) - 30, x1: Math.max(...xs, 400) + NW + 30, y1: Math.max(...ys, 200) + NH + 40 }; }
  function wirePath(w) {
    const a = stepById(w.from), b = stepById(w.to); if (!a || !b) return null;
    const ax = a.x + NW / 2, ay = a.y + NH / 2, bx = b.x + NW / 2, by = b.y + NH / 2, back = b.x + 2 < a.x || (Math.abs(b.x - a.x) < 4 && b.y < a.y);
    if (back) { const top = Math.min(a.y, b.y) - 36; return { d: `M${ax} ${a.y} C ${ax} ${top}, ${bx} ${top}, ${bx} ${b.y}`, lx: (ax + bx) / 2, ly: top + 6 }; }
    const sx = a.x + NW, ex = b.x, same = Math.abs(ay - by) < 6;
    return { d: same ? `M${sx} ${ay} L${ex - 2} ${by}` : `M${sx} ${ay} C ${sx + 30} ${ay}, ${ex - 30} ${by}, ${ex - 2} ${by}`, lx: (sx + ex) / 2, ly: (ay + by) / 2 - 5 };
  }
  const trunc = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + '…' : t);
  function draw() {
    const B = bounds(), W = B.x1 - B.x0, H = B.y1 - B.y0, fit = st.fit;
    const s = svg('svg', { viewBox: `${B.x0} ${B.y0} ${W} ${H}`, width: Math.round(W * 1.15), height: Math.round(H * 1.15), class: 'lc-svg', role: 'group', 'aria-label': 'Loop canvas' });
    s.append(svg('defs', {}, svg('marker', { id: 'lc-arr', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto' }, svg('path', { d: 'M0 0L8 4L0 8z', fill: 'currentColor' }))));
    for (const w of st.dr.wires) {
      const p = wirePath(w); if (!p) continue;
      const g = svg('g', { class: 'lc-wire' + (st.selWire === w.id ? ' sel' : '') + (w.cond ? ' cond' : ''), 'data-wire': w.id });
      g.append(svg('path', { d: p.d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4, 'marker-end': 'url(#lc-arr)' }), svg('path', { d: p.d, fill: 'none', stroke: 'transparent', 'stroke-width': 14, class: 'hit' }));
      if (w.label) g.append(svg('text', { x: p.lx, y: p.ly, 'text-anchor': 'middle', class: 'lc-wl' }, w.label));
      g.addEventListener('click', (e) => { e.stopPropagation(); st.selWire = w.id; st.sel = null; renderSide(); draw(); });
      s.append(g);
    }
    for (const n of st.dr.steps) {
      const K = FORGE_KINDS.get(n.kind) || {}, state = fit && fit.perNode[n.id];
      const g = svg('g', { class: 'lc-node ' + n.kind + (st.sel === n.id ? ' sel' : '') + (st.connect === n.id ? ' from' : '') + (K.fixed ? ' pass' : '') + (state === 'missing' ? ' missing' : state === 'degraded' ? ' degraded' : ''), 'data-step': n.id, tabindex: 0, role: 'button', 'aria-label': `${K.label || n.kind} step ${n.name}${state && state !== 'ok' ? ', ' + state + ' in this app' : ''}` });
      g.append(svg('rect', { x: n.x, y: n.y, width: NW, height: NH, rx: K.fixed ? 17 : 9 }), svg('text', { x: n.x + NW / 2, y: n.y + NH / 2 + 3.5, 'text-anchor': 'middle' }, trunc(n.name, 14)));
      if (K.prompt) g.append(svg('text', { x: n.x + NW / 2, y: n.y - 4, 'text-anchor': 'middle', class: 'lc-kind' }, K.label));
      if (state === 'missing' || state === 'degraded') g.append(svg('text', { x: n.x + NW - 6, y: n.y + 11, 'text-anchor': 'end', class: 'lc-flag' }, state === 'missing' ? '✕' : '–'));
      bindDrag(g, n); s.append(g);
    }
    s.addEventListener('click', () => { if (st.sel || st.selWire) { st.sel = null; st.selWire = null; renderSide(); draw(); } });
    holder.textContent = ''; holder.append(s); st.svg = s;
  }
  function toSvg(e) { const pt = st.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const m = st.svg.getScreenCTM(); return m ? pt.matrixTransform(m.inverse()) : { x: e.clientX, y: e.clientY }; }
  function bindDrag(g, n) {
    let drag = null;
    g.addEventListener('pointerdown', (e) => { e.stopPropagation(); try { g.setPointerCapture(e.pointerId); } catch (_) { /* no capture for this pointer: dragging still works while it stays over the step */ } const p = toSvg(e); drag = { dx: p.x - n.x, dy: p.y - n.y, moved: false, x: e.clientX, y: e.clientY }; });
    g.addEventListener('pointermove', (e) => {
      if (!drag || st.readOnly) return; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      drag.moved = true; const p = toSvg(e); live((d) => moveStep(d, n.id, p.x - drag.dx, p.y - drag.dy)); draw();
      const el = st.svg.querySelector(`[data-step="${n.id}"]`); el && el.focus && el.focus({ preventScroll: true });
    });
    g.addEventListener('pointerup', () => { const moved = drag && drag.moved, tap = drag && !drag.moved; drag = null; if (moved) settle(); else if (tap) pick(n); });
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(n); } });
  }
  function pick(n) {
    if (st.connect && !st.readOnly) { const from = st.connect; st.connect = null; if (from !== n.id) edit((d) => connect(d, from, n.id)); else renderAll(); return; }
    st.sel = n.id; st.selWire = null; renderSide(); draw();
  }

  // ---------- panels
  function renderHead() {
    head.textContent = '';
    head.append(h('input', { class: 'lc-name', value: st.name, 'aria-label': 'Loop name', disabled: st.readOnly, oninput: (e) => { st.name = e.target.value; st.dirty = true; renderMsgs(); } }), h('span', { class: 'faint mono' }, st.dr ? st.dr.def.loopId : ''));
  }
  function renderBar() {
    bar.textContent = ''; const ro = st.readOnly;
    const b = (label, fn, o = {}) => h('button', { type: 'button', class: 'chip' + (o.on ? ' on' : ''), disabled: !!o.disabled, title: o.tip || label, 'aria-pressed': o.on != null ? String(!!o.on) : undefined, onclick: fn }, label);
    for (const k of ['review', 'critic', 'approve']) { const K = FORGE_KINDS.get(k); bar.append(b('+ ' + K.label, () => edit((d) => addStep(d, k)), { disabled: ro || (K.single && st.dr.steps.some((s) => s.kind === k)), tip: K.tip })); }
    const selStep = st.sel && stepById(st.sel), selK = selStep && FORGE_KINDS.get(selStep.kind);
    bar.append(b(st.connect ? 'Pick the target…' : 'Connect', () => { if (st.connect) st.connect = null; else if (st.sel) st.connect = st.sel; else say('Select a step first, then press Connect and pick the step it leads to.'); renderAll(); }, { disabled: ro, on: !!st.connect, tip: 'Select a step, press Connect, then pick the step it should lead to' }),
      b('Tidy', () => edit((d) => tidy(d), true), { disabled: ro, tip: 'Lay the steps out in order' }),
      b('Delete', () => { if (st.selWire) { const id = st.selWire; st.selWire = null; edit((d) => disconnect(d, id), true); } else if (st.sel) { const id = st.sel; st.sel = null; edit((d) => removeStep(d, id), true); } }, { disabled: ro || (!st.selWire && !(selStep && !selK.required && !selK.fixed)), tip: 'Delete the selected wire or step (the steps every loop needs stay)' }),
      b('Undo', () => { st.dr = st.hist.undo(); st.dirty = true; st.sel = st.selWire = null; renderAll(); }, { disabled: ro || !st.hist.canUndo(), tip: 'Undo the last change' }),
      b('Redo', () => { st.dr = st.hist.redo(); st.dirty = true; st.sel = st.selWire = null; renderAll(); }, { disabled: ro || !st.hist.canRedo(), tip: 'Redo' }));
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
        h('label', { class: 'lf' }, h('span', {}, 'Goes this way'), sel), h('div', { class: 'faint' }, 'A step with more than one way out needs a test on all but one wire; the one without a test is where the loop goes otherwise.'));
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
    msgs.append(h('div', { class: 'lbtns' }, h('button', { class: 'btn', type: 'button', disabled: st.readOnly || !v.ok || !st.dirty, onclick: save }, st.dirty ? 'Save loop' : 'Saved'),
      h('button', { class: 'btn ghost', type: 'button', disabled: !v.ok || st.dirty, title: st.dirty ? 'Save first' : 'Open this loop on the Run tab', onclick: () => onRun && onRun(st.dr.def.loopId) }, 'Use in Run')));
  }
  function save() {
    try { const def = current(); library.save(def); st.dr = { ...st.dr, def: clone(def) }; st.dirty = false; blip && blip(980); say(`Saved "${def.name}".`); onSaved && onSaved(def); renderAll(); }
    catch (e) { say('✕ ' + (e.message || e)); }
  }
  function renderAll() { renderHead(); renderBanner(); renderBar(); renderMsgs(); draw(); renderSide(); }

  return { open(def) { load(def); }, isDirty: () => st.dirty, current: () => (st.dr ? current() : null) };
}
