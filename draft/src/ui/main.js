// Alloy Draft in the browser: the canvas, the rulers, guides, the grid, units, pages and the theme (Draft v1, item 1 of
// docs/DRAFT_SPEC.md). Every change to the drawing is a typed op from src/doc.js, so it is checked, undoable and respects locks.
import { newDoc, act, fromFile, toFile, LIMIT } from '../doc.js';
import { UNITS, UNIT_NAMES, parseLength, formatLength } from '../units.js';
import { toScreen, toWorld, pan, zoomAt, zoomTo, fit, rulerTicks, gridLines, showPixelGrid, snapTo, guideAt, zoomPercent, Z_100 } from '../view.js';
import { createHistory } from '../../../packages/doc/src/index.js';
import { createKeep } from '../../../packages/pwa/src/keep.js';

const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)];
const cv = $('#cv'), rx = $('#rx'), ry = $('#ry'), cx = cv.getContext('2d'), rxc = rx.getContext('2d'), ryc = ry.getContext('2d');
const store = { get: (k, d) => { try { const v = localStorage.getItem('alloy.draft.' + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem('alloy.draft.' + k, JSON.stringify(v)); } catch (_) {} } };

const S = { doc: newDoc(), page: null, cam: { x: -20, y: -20, z: Z_100 }, view: { w: 1, h: 1 }, hover: null, cursor: null, sel: null, drag: null, sound: store.get('sound', true) };
S.page = S.doc.pages[0].id;
const H = createHistory({ cap: 200 }), keep = createKeep({ name: 'alloy-draft' });
const page = () => S.doc.pages.find((p) => p.id === S.page) || S.doc.pages[0];
const unit = () => S.doc.units;

// ───────── sound: short square-wave blips, switched off in Settings
let audio = null;
function blip(f = 660, d = 0.05) { if (!S.sound) return; try { audio = audio || new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.value = 0.03; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + d); } catch (_) {} }

// ───────── changes: one way in, through the ops
let noteTimer = 0;
function note(text, undoable = false) {
  const n = $('#note'); n.textContent = ''; n.append(text);
  if (undoable) { const a = document.createElement('a'); a.textContent = 'Undo'; a.onclick = () => { undo(); hideNote(); }; n.append(a); }
  n.hidden = false; clearTimeout(noteTimer); noteTimer = setTimeout(hideNote, 5000);
}
const hideNote = () => { $('#note').hidden = true; };
function change(ops, { merge = null, quiet = false } = {}) {
  try {
    const r = act(S.doc, ops, 'person');
    H.record(S.doc, r.log.join('. '), { merge }); S.doc = r.doc; saveSoon();
    if (!quiet) note(r.log.join('. ') + '.', true);
    paintChrome(); draw(); return r;
  } catch (e) { note(String(e.message || e)); blip(200, 0.08); return null; }
}
function undo() { const e = H.undo(S.doc); if (!e) return; S.doc = e.doc; fixPage(); saveSoon(); note(`Undone: ${e.label}`); paintChrome(); draw(); blip(500); }
function redo() { const e = H.redo(S.doc); if (!e) return; S.doc = e.doc; fixPage(); saveSoon(); note(`Redone: ${e.label}`); paintChrome(); draw(); blip(700); }
const fixPage = () => { if (!S.doc.pages.some((p) => p.id === S.page)) S.page = S.doc.pages[0].id; if (S.sel && !page().guides.some((g) => g.id === S.sel)) closeGuide(); };

// ───────── keeping the drawing on this device (no account, no server)
let saveT = 0;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(() => keep.save(toFile(S.doc)), 400); store.set('view', { page: S.page, cam: S.cam }); };

// ───────── drawing
const css = (k) => getComputedStyle(document.body).getPropertyValue(k).trim();
let colours = null;
const readColours = () => { colours = { ink: css('--ink-rgb'), acc: css('--acc'), accRgb: css('--acc-rgb'), ground: css('--ground'), dim: css('--dim'), faint: css('--faint') }; };
function size(c, ctx) {
  const r = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3), w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { w: r.width, h: r.height };
}
const crisp = (v) => Math.round(v) + 0.5;
let frame = 0;
const draw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; drawNow(); }); };
function drawNow() {
  if (!colours) readColours();
  S.view = size(cv, cx); const { w, h } = S.view, c = S.cam, g = S.doc.grid;
  cx.clearRect(0, 0, w, h);
  if (g.show) {
    for (const axis of ['x', 'y']) {
      const gl = gridLines(c, axis, axis === 'x' ? w : h, g.size, { every: g.every });
      for (const l of gl.lines) { cx.strokeStyle = `rgba(${colours.ink},${l.major ? 0.13 : 0.055})`; cx.lineWidth = 1; cx.beginPath(); if (axis === 'x') { cx.moveTo(crisp(l.at), 0); cx.lineTo(crisp(l.at), h); } else { cx.moveTo(0, crisp(l.at)); cx.lineTo(w, crisp(l.at)); } cx.stroke(); }
    }
  }
  if (showPixelGrid(c, unit())) { // a hairline per pixel at high zoom, for icons drawn in pixels
    cx.strokeStyle = `rgba(${colours.ink},0.07)`; cx.lineWidth = 1; cx.beginPath();
    for (const axis of ['x', 'y']) for (const l of gridLines(c, axis, axis === 'x' ? w : h, UNITS.px, { every: 1, minPx: 1 }).lines) { if (axis === 'x') { cx.moveTo(crisp(l.at), 0); cx.lineTo(crisp(l.at), h); } else { cx.moveTo(0, crisp(l.at)); cx.lineTo(w, crisp(l.at)); } }
    cx.stroke();
  }
  const [ox, oy] = toScreen(c, [0, 0]); // the origin: a small cross, not lines across the work
  cx.strokeStyle = `rgba(${colours.ink},0.35)`; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(crisp(ox) - 6, crisp(oy)); cx.lineTo(crisp(ox) + 6, crisp(oy)); cx.moveTo(crisp(ox), crisp(oy) - 6); cx.lineTo(crisp(ox), crisp(oy) + 6); cx.stroke();
  for (const gd of page().guides) {
    const s = gd.axis === 'x' ? (gd.pos - c.x) * c.z : (gd.pos - c.y) * c.z, hot = S.sel === gd.id || S.hover === gd.id || (S.drag && S.drag.id === gd.id);
    cx.strokeStyle = hot ? colours.acc : `rgba(${colours.accRgb},0.7)`; cx.lineWidth = hot ? 1.5 : 1; cx.setLineDash(gd.locked ? [4, 4] : []);
    cx.beginPath(); if (gd.axis === 'x') { cx.moveTo(crisp(s), 0); cx.lineTo(crisp(s), h); } else { cx.moveTo(0, crisp(s)); cx.lineTo(w, crisp(s)); } cx.stroke(); cx.setLineDash([]);
    if (hot) { const t = `${gd.axis === 'x' ? 'X' : 'Y'} ${formatLength(gd.pos, unit(), { withUnit: true })}${gd.locked ? ' · LOCKED' : ''}`; cx.font = '10.5px ' + css('--mono'); const tw = cx.measureText(t).width; const px = gd.axis === 'x' ? s + 6 : 8, py = gd.axis === 'x' ? 18 : s - 8; cx.fillStyle = colours.acc; cx.fillRect(px - 4, py - 12, tw + 8, 16); cx.fillStyle = colours.ground; cx.fillText(t, px, py); }
  }
  if (S.drag && S.drag.kind === 'guide' && S.drag.pos != null) { // a guide being pulled out of a ruler
    const s = S.drag.axis === 'x' ? (S.drag.pos - c.x) * c.z : (S.drag.pos - c.y) * c.z; cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; cx.beginPath();
    if (S.drag.axis === 'x') { cx.moveTo(crisp(s), 0); cx.lineTo(crisp(s), h); } else { cx.moveTo(0, crisp(s)); cx.lineTo(w, crisp(s)); } cx.stroke();
  }
  drawRuler(rx, rxc, 'x'); drawRuler(ry, ryc, 'y');
  $('#zoomv').textContent = zoomPercent(c);
}
function drawRuler(el, ctx, axis) {
  const { w, h } = size(el, ctx), len = axis === 'x' ? w : h, t = rulerTicks(S.cam, axis, len, unit());
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = colours.ground; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = `rgba(${colours.ink},0.35)`; ctx.fillStyle = `rgba(${colours.ink},0.62)`; ctx.font = '9.5px ' + css('--mono'); ctx.lineWidth = 1; ctx.beginPath();
  for (const m of t.minor) { const p = crisp(m); if (axis === 'x') { ctx.moveTo(p, h); ctx.lineTo(p, h - 4); } else { ctx.moveTo(w, p); ctx.lineTo(w - 4, p); } }
  for (const m of t.major) { const p = crisp(m.at); if (axis === 'x') { ctx.moveTo(p, h); ctx.lineTo(p, h - 9); } else { ctx.moveTo(w, p); ctx.lineTo(w - 9, p); } }
  ctx.stroke();
  for (const m of t.major) { if (axis === 'x') ctx.fillText(m.label, m.at + 3, 10); else { ctx.save(); ctx.translate(10, m.at - 3); ctx.rotate(-Math.PI / 2); ctx.fillText(m.label, 0, 0); ctx.restore(); } }
  for (const gd of page().guides) if (gd.axis === axis) { const p = (gd.pos - (axis === 'x' ? S.cam.x : S.cam.y)) * S.cam.z; ctx.fillStyle = colours.acc; if (axis === 'x') ctx.fillRect(p - 1, h - 6, 3, 6); else ctx.fillRect(w - 6, p - 1, 6, 3); }
  if (S.cursor) { const p = axis === 'x' ? S.cursor[0] : S.cursor[1]; ctx.strokeStyle = colours.acc; ctx.beginPath(); if (axis === 'x') { ctx.moveTo(crisp(p), 0); ctx.lineTo(crisp(p), h); } else { ctx.moveTo(0, crisp(p)); ctx.lineTo(w, crisp(p)); } ctx.stroke(); }
}

// ───────── chrome (the bars and the sheet follow the document)
function paintChrome() {
  $('#dname').textContent = S.doc.name;
  const ps = $('#page'); ps.textContent = '';
  for (const p of S.doc.pages) ps.append(new Option(p.name, p.id, false, p.id === S.page));
  for (const sel of ['#units', '#units2']) { const u = $(sel); if (!u.options.length) for (const k of Object.keys(UNITS)) u.append(new Option(k, k)); u.value = unit(); u.title = UNIT_NAMES[unit()]; }
  $('#corner').textContent = unit();
  const g = S.doc.grid;
  for (const [id, on] of [['#gridb', g.show], ['#snapb', g.snap], ['#snapb2', g.snap], ['#soundb', S.sound]]) { const b = $(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  $('#soundb').textContent = S.sound ? 'On' : 'Off'; $('#snapb2').textContent = g.snap ? 'On' : 'Off';
  for (const id of ['#gsize', '#gsize2']) if (document.activeElement !== $(id)) { $(id).value = formatLength(g.size, unit()); $(id).classList.remove('bad'); }
  if (document.activeElement !== $('#gevery')) $('#gevery').value = String(g.every);
  $('#undo').disabled = !H.canUndo(); $('#redo').disabled = !H.canRedo();
  if (S.sel) paintGuide();
}

// ───────── the guide card: type a position, lock, delete
function openGuide(id, at) {
  S.sel = id; const pop = $('#gpop'); pop.hidden = false; paintGuide();
  const r = pop.getBoundingClientRect(), x = Math.min(Math.max(8, at[0] + 12), innerWidth - r.width - 8), y = Math.min(Math.max(8, at[1] + 12), innerHeight - r.height - 8);
  pop.style.left = x + 'px'; pop.style.top = y + 'px'; $('#gp-pos').focus(); $('#gp-pos').select(); draw();
}
function paintGuide() {
  const g = page().guides.find((q) => q.id === S.sel); if (!g) return closeGuide();
  $('#gp-t').textContent = `${g.axis === 'x' ? 'Vertical' : 'Horizontal'} guide${g.locked ? ' · locked' : ''}`;
  if (document.activeElement !== $('#gp-pos')) $('#gp-pos').value = formatLength(g.pos, unit(), { withUnit: true });
  $('#gp-lock').textContent = g.locked ? 'Unlock' : 'Lock'; $('#gp-del').disabled = !!g.locked; $('#gp-pos').disabled = !!g.locked;
}
function closeGuide() { S.sel = null; $('#gpop').hidden = true; $('#gp-err').hidden = true; $('#gp-pos').classList.remove('bad'); draw(); }
function setGuideFromField() {
  const g = page().guides.find((q) => q.id === S.sel); if (!g) return;
  const r = parseLength($('#gp-pos').value, unit());
  if (r.error) { $('#gp-err').textContent = r.error; $('#gp-err').hidden = false; $('#gp-pos').classList.add('bad'); return; }
  $('#gp-err').hidden = true; $('#gp-pos').classList.remove('bad'); if (r.mm !== g.pos) change([{ op: 'move_guide', id: g.id, pos: r.mm }]); blip(880);
}

// ───────── the zoom menu
function zoomMenu() {
  closeMenus(); const b = $('#zoomv').getBoundingClientRect(), m = document.createElement('div'); m.className = 'menu glass'; m.id = 'zmenu'; m.setAttribute('role', 'menu');
  const item = (t, k, fn) => { const x = document.createElement('button'); x.setAttribute('role', 'menuitem'); x.dataset.zoom = t; x.innerHTML = `<span>${t}</span><kbd>${k}</kbd>`; x.onclick = () => { fn(); closeMenus(); }; m.append(x); };
  item('Zoom in', '+', () => zoomBy(1.5)); item('Zoom out', '−', () => zoomBy(1 / 1.5)); item('Zoom to fit', 'Shift+1', zoomFit); item('Zoom to 100%', 'Shift+0', () => { S.cam = zoomTo(S.cam, S.view); viewChanged(); });
  document.body.append(m); const r = m.getBoundingClientRect(); m.style.left = Math.min(b.left, innerWidth - r.width - 8) + 'px'; m.style.top = (b.top - r.height - 8) + 'px'; m.querySelector('button').focus(); blip(740);
}
const closeMenus = () => { const z = $('#zmenu'); if (z) z.remove(); };
const zoomBy = (f) => { S.cam = zoomAt(S.cam, f, [S.view.w / 2, S.view.h / 2]); viewChanged(); };
/** Fit: everything on the page (its guides and the origin); a page with nothing on it shows 200 mm round the origin. */
function zoomFit() {
  const gs = page().guides, xs = [0, ...gs.filter((g) => g.axis === 'x').map((g) => g.pos)], ys = [0, ...gs.filter((g) => g.axis === 'y').map((g) => g.pos)];
  let box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  if (box.x1 - box.x0 < 1 && box.y1 - box.y0 < 1) box = { x0: 0, y0: 0, x1: 200, y1: 200 };
  S.cam = fit(box, S.view, 64); viewChanged();
}
const viewChanged = () => { store.set('view', { page: S.page, cam: S.cam }); draw(); };

// ───────── pointers: pan and zoom on the canvas, guides from the rulers
const pts = new Map(); let pinch = null;
const local = (el, e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const canvasPt = (e) => local(cv, e);
const snapPos = (v, e) => (S.doc.grid.snap && !(e && e.altKey) ? snapTo(v, S.doc.grid.size) : v);
const inRuler = (axis, e) => { const r = (axis === 'x' ? rx : ry).getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };

for (const [el, axis] of [[rx, 'y'], [ry, 'x']]) { // the top ruler gives a horizontal guide (y), the left one a vertical guide (x)
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); closeGuide(); S.drag = { kind: 'guide', axis, pos: null, from: el, id: null }; });
  el.addEventListener('pointermove', (e) => { if (!S.drag || S.drag.from !== el) return; const w = toWorld(S.cam, canvasPt(e)); S.drag.pos = snapPos(axis === 'x' ? w[0] : w[1], e); S.cursor = canvasPt(e); draw(); });
  el.addEventListener('pointerup', (e) => { const d = S.drag; S.drag = null; if (!d || d.from !== el) return; const sp = canvasPt(e); if (d.pos != null && sp[0] >= 0 && sp[1] >= 0 && Math.abs(d.pos) <= LIMIT) { change([{ op: 'add_guide', page: S.page, axis, pos: d.pos }], { quiet: true }); blip(880); } draw(); });
  el.addEventListener('pointercancel', () => { S.drag = null; draw(); });
}

cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, canvasPt(e)); closeMenus();
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam: S.cam }; S.drag = null; return; }
  if (pts.size > 2) return;
  const p = canvasPt(e), g = e.button === 0 ? guideAt(S.cam, page().guides, p, e.pointerType === 'touch' ? 14 : 5) : null;
  if (g && !g.locked && !e.shiftKey) { S.drag = { kind: 'move', id: g.id, axis: g.axis, start: g.pos, pos: g.pos, at: p, moved: false }; return; }
  if (g && e.pointerType !== 'touch') { S.drag = { kind: 'pick', id: g.id, at: p }; return; }
  S.drag = { kind: 'pan', last: p, at: p, moved: false, guide: g ? g.id : null };
});
cv.addEventListener('pointermove', (e) => {
  const p = canvasPt(e); S.cursor = p;
  if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
  if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let c = zoomAt(pinch.cam, d / Math.max(pinch.d, 1), pinch.m); c = pan(c, m[0] - pinch.m[0], m[1] - pinch.m[1]); S.cam = c; viewChanged(); return; }
  const d = S.drag;
  if (!d) { const g = guideAt(S.cam, page().guides, p); const id = g ? g.id : null; if (id !== S.hover) { S.hover = id; cv.style.cursor = g ? (g.locked ? 'not-allowed' : g.axis === 'x' ? 'col-resize' : 'row-resize') : ''; } draw(); return; }
  if (d.kind === 'pan') { if (Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) > 3) d.moved = true; S.cam = pan(S.cam, p[0] - d.last[0], p[1] - d.last[1]); d.last = p; viewChanged(); }
  else if (d.kind === 'move') { if (Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) > 3) d.moved = true; if (!d.moved) return; const w = toWorld(S.cam, p); d.pos = snapPos(d.axis === 'x' ? w[0] : w[1], e); d.off = inRuler(d.axis === 'x' ? 'y' : 'x', e) || p[d.axis === 'x' ? 0 : 1] < 0; const g = page().guides.find((q) => q.id === d.id); if (g) { g.pos = d.pos; } draw(); }
});
let lastTap = { t: 0, id: null };
function endPointer(e) {
  pts.delete(e.pointerId); if (pinch) { if (pts.size < 2) pinch = null; return; }
  const d = S.drag; S.drag = null; if (!d) return;
  if (d.kind === 'move') {
    const g = page().guides.find((q) => q.id === d.id); if (g) g.pos = d.start; // the live drag was a preview: the op makes the change
    if (d.moved && d.off) { change([{ op: 'remove_guide', id: d.id }], { quiet: true }); blip(300); note('Guide removed.', true); }
    else if (d.moved && d.pos !== d.start) { change([{ op: 'move_guide', id: d.id, pos: d.pos }], { quiet: true }); blip(820); }
    else tapGuide(d.id, d.at);
  } else if (d.kind === 'pick') tapGuide(d.id, d.at);
  else if (d.kind === 'pan' && !d.moved) { if (d.guide) tapGuide(d.guide, d.at); else if (S.sel) closeGuide(); }
  draw();
}
function tapGuide(id, at) { const now = performance.now(), r = cv.getBoundingClientRect(), sp = [at[0] + r.left, at[1] + r.top]; if (lastTap.id === id && now - lastTap.t < 400) { openGuide(id, sp); lastTap = { t: 0, id: null }; return; } lastTap = { t: now, id }; S.sel = S.sel === id ? S.sel : null; }
cv.addEventListener('pointerup', endPointer); cv.addEventListener('pointercancel', endPointer);
cv.addEventListener('pointerleave', () => { S.cursor = null; S.hover = null; draw(); });
cv.addEventListener('dblclick', (e) => { const g = guideAt(S.cam, page().guides, canvasPt(e)); if (g) openGuide(g.id, [e.clientX, e.clientY]); });
cv.addEventListener('wheel', (e) => { // Ctrl or a trackpad pinch zooms about the cursor; otherwise the wheel and two fingers pan
  e.preventDefault(); const p = canvasPt(e), k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  if (e.ctrlKey || e.metaKey) S.cam = zoomAt(S.cam, Math.exp(-e.deltaY * k * 0.0025), p);
  else S.cam = pan(S.cam, -(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k);
  viewChanged();
}, { passive: false });
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault()); // Safari's own page zoom

// ───────── buttons, fields and keys
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) { if (!e.target.closest('.menu')) closeMenus(); return; }
  const a = b.dataset.act;
  if (a === 'undo') undo(); else if (a === 'redo') redo();
  else if (a === 'theme') { const light = !document.body.classList.contains('light'); document.body.classList.toggle('light', light); store.set('theme', light ? 'light' : 'dark'); readColours(); draw(); blip(600); }
  else if (a === 'settings') { $('#sheet').hidden = !$('#sheet').hidden; paintChrome(); blip(740); }
  else if (a === 'zoommenu') { if ($('#zmenu')) closeMenus(); else zoomMenu(); }
  else if (a === 'grid') change([{ op: 'set_grid', show: !S.doc.grid.show }], { quiet: true });
  else if (a === 'snap') change([{ op: 'set_grid', snap: !S.doc.grid.snap }], { quiet: true });
  else if (a === 'addpage') { const r = change([{ op: 'add_page', after: S.page }]); if (r) { S.page = r.steps[0].op.id; paintChrome(); zoomFit(); } }
  else if (a === 'clearguides') change([{ op: 'clear_guides', page: S.page }]);
  else if (a === 'sound') { S.sound = !S.sound; store.set('sound', S.sound); paintChrome(); blip(880); }
  else if (a === 'tip') { const t = $('#tip-guides'); t.hidden = !t.hidden; b.setAttribute('aria-expanded', String(!t.hidden)); }
  else if (a === 'gp-set') setGuideFromField();
  else if (a === 'gp-lock') { const g = page().guides.find((q) => q.id === S.sel); if (g) change([{ op: g.locked ? 'unlock_guide' : 'lock_guide', id: g.id }], { quiet: true }); blip(g && g.locked ? 500 : 300); }
  else if (a === 'gp-del') { if (S.sel) { change([{ op: 'remove_guide', id: S.sel }]); closeGuide(); } }
  else if (a === 'gp-close') closeGuide();
});
$('#page').addEventListener('change', (e) => { S.page = e.target.value; closeGuide(); viewChanged(); paintChrome(); });
for (const id of ['#units', '#units2']) $(id).addEventListener('change', (e) => change([{ op: 'set_units', units: e.target.value }]));
for (const id of ['#gsize', '#gsize2']) {
  const f = $(id), commit = () => { const r = parseLength(f.value, unit()); if (r.error || !(r.mm > 0)) { f.classList.add('bad'); f.title = r.error || 'The grid size has to be more than zero.'; note(f.title); return; } f.classList.remove('bad'); if (Math.abs(r.mm - S.doc.grid.size) > 1e-12) change([{ op: 'set_grid', size: r.mm }]); else paintChrome(); };
  f.addEventListener('change', commit); f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); f.blur(); } if (e.key === 'Escape') { f.blur(); paintChrome(); } });
}
$('#gevery').addEventListener('change', (e) => { const n = Number(e.target.value); if (!Number.isInteger(n)) { note('Type a whole number of cells.'); paintChrome(); return; } change([{ op: 'set_grid', every: n }]); });
$('#gp-pos').addEventListener('keydown', (e) => { if (e.key === 'Enter') setGuideFromField(); if (e.key === 'Escape') closeGuide(); });
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input,select,textarea')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key;
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (e.shiftKey && (k === '!' || e.code === 'Digit1')) { e.preventDefault(); zoomFit(); }
  else if (e.shiftKey && (k === ')' || e.code === 'Digit0')) { e.preventDefault(); S.cam = zoomTo(S.cam, S.view); viewChanged(); }
  else if (!mod && (k === '+' || k === '=')) zoomBy(1.5);
  else if (!mod && (k === '-' || k === '_')) zoomBy(1 / 1.5);
  else if ((k === 'Delete' || k === 'Backspace') && S.sel) { const g = page().guides.find((q) => q.id === S.sel); if (g && !g.locked) { change([{ op: 'remove_guide', id: g.id }]); closeGuide(); } else if (g) note('That guide is locked. Unlock it first.'); }
  else if (k === 'Escape') { closeMenus(); closeGuide(); if (!$('#sheet').hidden) $('#sheet').hidden = true; }
});
new ResizeObserver(() => draw()).observe(document.body);
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (store.get('theme', null) === null) { document.body.classList.toggle('light', matchMedia('(prefers-color-scheme: light)').matches); readColours(); draw(); } });

// ───────── start
async function boot() {
  const theme = store.get('theme', null) ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.body.classList.toggle('light', theme === 'light');
  const got = await keep.load({ wait: 3000 }).catch(() => null);
  if (got && got.text) { try { S.doc = fromFile(got.text); } catch (e) { note(`The saved drawing could not be opened, so a new one was started. ${e.message}`); } }
  const v = store.get('view', null);
  S.page = v && S.doc.pages.some((p) => p.id === v.page) ? v.page : S.doc.pages[0].id;
  readColours(); S.view = size(cv, cx);
  if (v && v.cam && [v.cam.x, v.cam.y, v.cam.z].every(Number.isFinite) && v.cam.z > 0) S.cam = v.cam; else zoomFit();
  paintChrome(); draw();
  window.__draft = { S, H, change, undo, redo, zoomFit, toFile: () => toFile(S.doc), ready: true };
}
boot();
