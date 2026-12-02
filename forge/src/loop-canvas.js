// The loop canvas: draw a loop as steps and wires, drag steps, connect them, say what each wire tests, write the prompts, and save it to
// the library. It edits the model in src/loop-library.js (steps and wires) and shows the validator's findings as you go; a loop that does
// not validate cannot be saved. Built-in loops open read-only: "Duplicate and edit" makes a copy that is yours.
import { STEP_TYPES, CONDITIONS, makeNode, freeId, stepsOf, definitionOf, validateLoop, defaultsOf, setDefaults, nameOf, slug } from './loop-library.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
const NW = 96, NH = 34;

export function mountLoopCanvas({ h, root, library, say, blip, onSaved, onRun }) {
  const st = { def: null, steps: [], wires: [], sel: null, selWire: null, connect: null, mode: 'move', dirty: false, readOnly: false, name: '', objective: '', defaults: {} };
  const holder = h('div', { class: 'lc-stage' });
  const bar = h('div', { class: 'lc-bar', role: 'toolbar', 'aria-label': 'Loop canvas' });
  const side = h('div', { class: 'lc-side' });
  const msgs = h('div', { class: 'lc-msgs', role: 'status' });
  const banner = h('div', { class: 'lc-banner', hidden: true });
  const head = h('div', { class: 'lc-head' });
  root.append(head, banner, bar, holder, side, msgs);

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const wid = () => { let i = 1; const ids = new Set(st.wires.map((w) => w.id)); while (ids.has('w' + i)) i++; return 'w' + i; };
  const stepById = (id) => st.steps.find((s) => s.id === id);
  const touch = () => { st.dirty = true; renderAll(); };

  function load(def) {
    const { steps, wires } = stepsOf(def); const ro = library.isBuiltin(def.loopId);
    Object.assign(st, { def: clone(def), steps, wires, sel: null, selWire: null, connect: null, mode: 'move', dirty: false, readOnly: ro, name: def.name || nameOf(def), objective: def.objective || '', defaults: defaultsOf(def) });
    wires.forEach((w, i) => { w.id = w.id || 'w' + (i + 1); });
    renderAll();
  }
  function current() {
    const def = definitionOf(st.def, st.steps, st.wires); def.name = st.name.trim() || 'My loop'; def.objective = st.objective; setDefaults(def, st.defaults); return def;
  }

  // ---------- drawing
  function bounds() { const xs = st.steps.map((s) => s.x), ys = st.steps.map((s) => s.y); return { x0: Math.min(0, ...xs) - 20, y0: Math.min(...ys, 80) - 30, x1: Math.max(...xs, 400) + NW + 30, y1: Math.max(...ys, 200) + NH + 40 }; }
  function wirePath(w) {
    const a = stepById(w.from), b = stepById(w.to); if (!a || !b) return null;
    const ax = a.x + NW / 2, ay = a.y + NH / 2, bx = b.x + NW / 2, by = b.y + NH / 2, back = b.x + 2 < a.x || (Math.abs(b.x - a.x) < 4 && b.y < a.y);
    if (back) { const top = Math.min(a.y, b.y) - 36; return { d: `M${ax} ${a.y} C ${ax} ${top}, ${bx} ${top}, ${bx} ${b.y}`, lx: (ax + bx) / 2, ly: top + 6 }; }
    const sx = a.x + NW, ex = b.x; const same = Math.abs(ay - by) < 6;
    return { d: same ? `M${sx} ${ay} L${ex - 2} ${by}` : `M${sx} ${ay} C ${sx + 30} ${ay}, ${ex - 30} ${by}, ${ex - 2} ${by}`, lx: (sx + ex) / 2, ly: (ay + by) / 2 - 5 };
  }
  function draw() {
    const B = bounds(), W = B.x1 - B.x0, H = B.y1 - B.y0;
    const s = svg('svg', { viewBox: `${B.x0} ${B.y0} ${W} ${H}`, width: Math.round(W * 1.15), height: Math.round(H * 1.15), class: 'lc-svg', role: 'group', 'aria-label': 'Loop canvas' });
    s.append(svg('defs', {}, svg('marker', { id: 'lc-arr', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto' }, svg('path', { d: 'M0 0L8 4L0 8z', fill: 'currentColor' }))));
    for (const w of st.wires) {
      const p = wirePath(w); if (!p) continue;
      const g = svg('g', { class: 'lc-wire' + (st.selWire === w.id ? ' sel' : '') + (w.cond ? ' cond' : ''), 'data-wire': w.id });
      g.append(svg('path', { d: p.d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4, 'marker-end': 'url(#lc-arr)' }), svg('path', { d: p.d, fill: 'none', stroke: 'transparent', 'stroke-width': 14, class: 'hit' }));
      if (w.label) g.append(svg('text', { x: p.lx, y: p.ly, 'text-anchor': 'middle', class: 'lc-wl' }, w.label));
      g.addEventListener('click', (e) => { e.stopPropagation(); st.selWire = w.id; st.sel = null; renderSide(); draw(); });
      s.append(g);
    }
    for (const n of st.steps) {
      const T = STEP_TYPES[n.type] || {};
      const g = svg('g', { class: 'lc-node ' + n.type + (st.sel === n.id ? ' sel' : '') + (st.connect === n.id ? ' from' : '') + (T.fixed ? ' pass' : ''), 'data-step': n.id, tabindex: 0, role: 'button', 'aria-label': `${T.label || n.type} step ${n.name}` });
      g.append(svg('rect', { x: n.x, y: n.y, width: NW, height: NH, rx: T.fixed ? 17 : 9 }), svg('text', { x: n.x + NW / 2, y: n.y + NH / 2 + 3.5, 'text-anchor': 'middle' }, trunc(n.name, 14)));
      if (T.prompt) g.append(svg('text', { x: n.x + NW / 2, y: n.y - 4, 'text-anchor': 'middle', class: 'lc-kind' }, T.label));
      bindDrag(g, n); s.append(g);
    }
    s.addEventListener('click', () => { if (st.sel || st.selWire) { st.sel = null; st.selWire = null; renderSide(); draw(); } });
    holder.textContent = ''; holder.append(s); st.svg = s;
  }
  const trunc = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + '…' : t);

  function toSvg(e) { const pt = st.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const m = st.svg.getScreenCTM(); return m ? pt.matrixTransform(m.inverse()) : { x: e.clientX, y: e.clientY }; }
  function bindDrag(g, n) {
    let drag = null;
    g.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); try { g.setPointerCapture(e.pointerId); } catch (_) { /* no capture for this pointer: dragging still works while the pointer stays over the step */ }
      const p = toSvg(e); drag = { dx: p.x - n.x, dy: p.y - n.y, moved: false, x: e.clientX, y: e.clientY };
    });
    g.addEventListener('pointermove', (e) => {
      if (!drag || st.readOnly) return; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      drag.moved = true; const p = toSvg(e); n.x = Math.max(0, Math.round((p.x - drag.dx) / 10) * 10); n.y = Math.max(40, Math.round((p.y - drag.dy) / 10) * 10); st.dirty = true; draw();
      const el = st.svg.querySelector(`[data-step="${n.id}"]`); el && el.focus && el.focus({ preventScroll: true });
    });
    g.addEventListener('pointerup', (e) => { if (drag && !drag.moved) pick(n); const moved = drag && drag.moved; drag = null; if (moved) renderAll(); });
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(n); } });
  }
  function pick(n) {
    if (st.connect && !st.readOnly) { const from = st.connect; st.connect = null; if (from !== n.id) addWire(from, n.id); renderAll(); return; }
    st.sel = n.id; st.selWire = null; renderSide(); draw();
  }

  // ---------- editing
  function addWire(from, to) {
    if (st.wires.some((w) => w.from === from && w.to === to)) { say('Those two steps are already wired.'); return; }
    const out = st.wires.filter((w) => w.from === from);
    const w = { id: wid(), from, to, label: '', cond: '' };
    st.wires.push(w);
    // a second way out of a step needs a test: the first wire gets the step's "passes" test, the new one is the default path
    if (out.length === 1 && !out[0].cond) { const T = CONDITIONS[stepById(from).type]; if (T) { out[0].cond = T[0][0]; out[0].label = out[0].label || 'pass'; w.label = 'otherwise'; } }
    st.selWire = w.id; st.sel = null; st.dirty = true; blip && blip(720);
  }
  function addStep(type) {
    const T = STEP_TYPES[type]; if (T.single && st.steps.some((s) => s.type === type)) return;
    const id = freeId({ nodes: st.steps.map((s) => ({ nodeId: s.id })) }, type);
    let x = 40, y = 300; while (st.steps.some((s) => Math.abs(s.x - x) < NW + 10 && Math.abs(s.y - y) < NH + 10)) { x += NW + 14; if (x > 760) { x = 40; y += NH + 30; } }
    const proto = makeNode(type, id, x, y);
    st.steps.push({ id, type, name: proto.config.name, prompt: proto.config.systemPrompt || '', x, y }); st.sel = id; st.selWire = null; st.dirty = true; blip && blip(800); renderAll();
  }
  function removeStep(id) {
    const s = stepById(id); if (!s || (STEP_TYPES[s.type] || {}).required) return;
    // the wires through it are closed up: whatever led in now leads to what it led to
    const ins = st.wires.filter((w) => w.to === id), outs = st.wires.filter((w) => w.from === id && w.to !== id);
    st.wires = st.wires.filter((w) => w.from !== id && w.to !== id);
    for (const a of ins) for (const b of outs.slice(0, 1)) if (a.from !== b.to && !st.wires.some((w) => w.from === a.from && w.to === b.to)) st.wires.push({ id: wid(), from: a.from, to: b.to, label: a.label, cond: a.cond });
    st.steps = st.steps.filter((x) => x.id !== id); st.sel = null; st.dirty = true; renderAll();
  }
  function layout() {
    const order = []; const seen = new Set(); const q = ['start'];
    while (q.length) { const id = q.shift(); if (seen.has(id)) continue; seen.add(id); order.push(id); for (const w of st.wires.filter((w) => w.from === id)) q.push(w.to); }
    st.steps.filter((s) => !seen.has(s.id)).forEach((s) => order.push(s.id));
    order.forEach((id, i) => { const s = stepById(id); if (s) { s.x = 30 + (i % 6) * (NW + 40); s.y = 120 + Math.floor(i / 6) * 120; } }); touch();
  }

  // ---------- panels
  function renderHead() {
    head.textContent = '';
    const nm = h('input', { class: 'lc-name', value: st.name, 'aria-label': 'Loop name', disabled: st.readOnly, oninput: (e) => { st.name = e.target.value; st.dirty = true; } });
    head.append(nm, h('span', { class: 'faint mono' }, st.def ? st.def.loopId : ''));
  }
  function renderBar() {
    bar.textContent = '';
    const b = (label, fn, o = {}) => h('button', { type: 'button', class: 'chip' + (o.on ? ' on' : ''), disabled: !!o.disabled, title: o.tip || label, 'aria-pressed': o.on != null ? String(!!o.on) : undefined, onclick: fn }, label);
    const ro = st.readOnly;
    for (const t of ['review', 'critic', 'approve']) { const T = STEP_TYPES[t]; bar.append(b('+ ' + T.label, () => addStep(t), { disabled: ro || (T.single && st.steps.some((s) => s.type === t)), tip: T.tip })); }
    bar.append(b(st.connect ? 'Pick the target…' : 'Connect', () => { st.connect = st.connect ? null : (st.sel || null); if (!st.connect && !st.sel) say('Select a step first, then press Connect and pick the step it leads to.'); renderAll(); }, { disabled: ro, on: !!st.connect, tip: 'Select a step, press Connect, then pick the step it should lead to' }),
      b('Tidy', layout, { disabled: ro, tip: 'Lay the steps out in order' }),
      b('Delete', () => { if (st.selWire) { st.wires = st.wires.filter((w) => w.id !== st.selWire); st.selWire = null; touch(); } else if (st.sel) removeStep(st.sel); }, { disabled: ro || (!st.selWire && !(st.sel && !(STEP_TYPES[(stepById(st.sel) || {}).type] || {}).required)), tip: 'Delete the selected wire or step (the steps every loop needs stay)' }));
  }
  function renderSide() {
    side.textContent = '';
    const ro = st.readOnly;
    if (st.selWire) {
      const w = st.wires.find((x) => x.id === st.selWire); if (!w) return;
      const T = CONDITIONS[(stepById(w.from) || {}).type] || [];
      const sel = h('select', { 'aria-label': 'What this wire tests', disabled: ro, onchange: (e) => { w.cond = e.target.value; st.dirty = true; renderAll(); } }, h('option', { value: '' }, 'always (the default way)'), ...T.map(([c, t]) => h('option', { value: c, selected: w.cond === c }, 'when ' + t)));
      if (w.cond && !T.some(([c]) => c === w.cond)) sel.append(h('option', { value: w.cond, selected: true }, w.cond));
      side.append(h('div', { class: 'mono' }, `Wire: ${(stepById(w.from) || {}).name} → ${(stepById(w.to) || {}).name}`),
        h('label', { class: 'lf' }, h('span', {}, 'Label'), h('input', { value: w.label, disabled: ro, oninput: (e) => { w.label = e.target.value; st.dirty = true; draw(); } })),
        h('label', { class: 'lf' }, h('span', {}, 'Goes this way'), sel),
        h('div', { class: 'faint' }, 'A step with more than one way out needs a test on all but one wire; the one without a test is where the loop goes otherwise.'));
      return;
    }
    const s = st.sel && stepById(st.sel);
    if (s) {
      const T = STEP_TYPES[s.type] || {};
      side.append(h('div', { class: 'mono' }, `${T.label || s.type} step`), h('div', { class: 'faint' }, T.tip || ''));
      if (!T.fixed) side.append(h('label', { class: 'lf' }, h('span', {}, 'Name'), h('input', { value: s.name, disabled: ro, oninput: (e) => { s.name = e.target.value; st.dirty = true; draw(); } })));
      if (T.prompt) side.append(h('label', { class: 'lf' }, h('span', {}, 'Prompt'), h('textarea', { rows: 6, value: s.prompt, disabled: ro, oninput: (e) => { s.prompt = e.target.value; st.dirty = true; } })), h('div', { class: 'faint' }, 'You can use ${goal}, ${styleBrief}, ${hint} and ${threshold}.'));
      return;
    }
    // nothing selected: the loop's own settings
    const field = (k, label, o = {}) => h('label', { class: 'lf' }, h('span', {}, label), o.area ? h('textarea', { rows: 2, value: st.defaults[k] ?? '', disabled: ro, oninput: (e) => { st.defaults[k] = e.target.value; st.dirty = true; } }) : h('input', { type: o.num ? 'number' : 'text', value: st.defaults[k] ?? '', disabled: ro, step: o.step, oninput: (e) => { st.defaults[k] = o.num ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value; st.dirty = true; } }));
    side.append(h('div', { class: 'mono' }, 'This loop'),
      h('label', { class: 'lf' }, h('span', {}, 'What it is for'), h('textarea', { rows: 2, value: st.objective, disabled: ro, oninput: (e) => { st.objective = e.target.value; st.dirty = true; } })),
      h('div', { class: 'mono' }, 'Starts with'), field('goal', 'Goal', { area: true }), field('styleBrief', 'Style brief', { area: true }), field('threshold', 'Score at least', { num: true, step: 0.5 }), field('maxRounds', 'Rounds', { num: true, step: 1 }), field('hint', 'Direction'));
  }
  function renderBanner() {
    banner.hidden = !st.readOnly; banner.textContent = '';
    if (st.readOnly) banner.append(h('span', {}, 'This loop ships with Forge and cannot be changed. '), h('button', { class: 'btn', type: 'button', onclick: () => { const d = library.duplicate(st.def.loopId); load(d); onSaved && onSaved(d); say('Made your own copy. Change it here.'); } }, 'Duplicate and edit'));
  }
  function renderMsgs() {
    msgs.textContent = '';
    let v; try { v = validateLoop(current()); } catch (e) { v = { ok: false, errors: [String(e.message || e)], warnings: [] }; }
    st.valid = v;
    msgs.append(h('div', { class: v.ok ? 'good' : 'warn' }, v.ok ? '✓ This loop is valid and can run.' : `✕ ${v.errors.length} thing${v.errors.length === 1 ? '' : 's'} to fix before it can be saved`));
    for (const e of v.errors) msgs.append(h('div', { class: 'warn small' }, e));
    for (const w of v.warnings) msgs.append(h('div', { class: 'faint small' }, '· ' + w));
    const acts = h('div', { class: 'lbtns' });
    acts.append(h('button', { class: 'btn', type: 'button', disabled: st.readOnly || !v.ok || !st.dirty, onclick: save }, st.dirty ? 'Save loop' : 'Saved'),
      h('button', { class: 'btn ghost', type: 'button', disabled: !v.ok || st.dirty, title: st.dirty ? 'Save first' : 'Open this loop on the Run tab', onclick: () => onRun && onRun(st.def.loopId) }, 'Use in Run'));
    msgs.append(acts);
  }
  function save() {
    try { const def = current(); library.save(def); st.def = clone(def); st.dirty = false; blip && blip(980); say(`Saved "${def.name}".`); onSaved && onSaved(def); renderAll(); }
    catch (e) { say('✕ ' + (e.message || e)); }
  }
  function renderAll() { renderHead(); renderBanner(); renderBar(); draw(); renderSide(); renderMsgs(); }

  return {
    /** Open a loop from the library (or a fresh one when no id is given). */
    open(def) { load(def); },
    isDirty: () => st.dirty, current: () => (st.def ? current() : null),
  };
}
