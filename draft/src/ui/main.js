// Alloy Draft in the browser (docs/DRAFT_SPEC.md, v1 items 1 and 2): the canvas, rulers, guides, grids, units, pages and themes;
// frames with presets, groups, the layers panel, selecting, moving and sizing with smart guides, and measuring. Every change to the
// drawing is a typed op from src/doc.js, so it is checked, undoable and respects locks.
//
// It works the way Alloy Build's tools do (see /mnt/project-files/alloy-review/build-tools.md): one Select tool, other tools go back
// to Select after making one thing (tap a tool twice to keep it), handles and sizes sit on the picked thing, a row of choices beside
// it, a menu at the cursor (right-click, or press and hold), a shortcut for every action from one list (src/ui/actions.js), double
// tap goes inside, two-finger tap undoes and three-finger tap redoes.
import { newDoc, act, tryAct, fromFile, toFile, LIMIT, TAGS } from '../doc.js';
import { UNITS, UNIT_NAMES, parseLength, formatLength } from '../units.js';
import { toScreen, toWorld, pan, zoomAt, zoomTo, fit, rulerTicks, gridLines, showPixelGrid, snapTo, guideAt, zoomPercent, Z_100 } from '../view.js';
import { find, walk, boxOf, boxesOf, isEmpty, isLocked, isHidden, hitTest, marquee, scopeList, frameAt, ancestors } from '../scene.js';
import { smartSnap, measure, resize, HANDLES, handlePoint, shift, alignMoves, distributeMoves } from '../geom.js';
import { PRESETS, PRESET } from '../presets.js';
import { DEFAULT_STYLE, PT, LINE_HEIGHT, cssFont, segments, smoothStroke, textBox, KINDS, snapPointsOf, nearestPoint } from '../shapes.js';
import { makeActions, keyOf } from './actions.js';
import { renderLayers } from './layers.js';
import { createHistory } from '../../../packages/doc/src/index.js';
import { createKeep } from '../../../packages/pwa/src/keep.js';
import { createOffline } from '../../../packages/pwa/src/offline.js';
import { createInstall } from '../../../packages/pwa/src/install.js';
import { describeOffline } from '../../../packages/pwa/src/offline-words.js';
import { openFilePickers } from '../../../packages/pwa/src/platform.js';
import { saveFile } from '../../../packages/pwa/src/save-file.js';
import { toSVG } from '../svg.js';
import { toDXF } from '../dxf.js';
import { toPDF } from '../pdf.js';
import { readAny, readFile, kindOfBytes, placeAt, exportSet, fileName, pngSize, MAX_FILE } from '../files.js';
import { pageGeometry, geometryOf, kindOfRef, nodeOfRef, dimLayout, measure as measureCon, freedomOf, constraintWords, DIM_TYPES } from '../constraints.js';
import { makeScope } from '../../../packages/core/src/expr.js';
import { PROVIDERS, callModel, noModel, explainModelError, testModel } from '../../../packages/core/src/models.js';
import { askModel, applyPlan } from '../ai.js';
import { toForgeSketch } from '../forge-sketch.js';

const $ = (q) => document.querySelector(q);
const cv = $('#cv'), rx = $('#rx'), ry = $('#ry'), cx = cv.getContext('2d'), rxc = rx.getContext('2d'), ryc = ry.getContext('2d');
const store = { get: (k, d) => { try { const v = localStorage.getItem('alloy.draft.' + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem('alloy.draft.' + k, JSON.stringify(v)); } catch (_) {} } };

const S = {
  doc: newDoc(), page: null, cam: { x: -20, y: -20, z: Z_100 }, view: { w: 1, h: 1 }, hover: null, hoverNode: null, cursor: null, guide: null, drag: null,
  sound: store.get('sound', true), tool: 'select', keepTool: false, sel: new Set(), scope: null, solo: null, layers: store.get('layers', matchMedia('(min-width:900px)').matches),
  snapLines: [], gaps: [], measuring: false, space: false, recent: store.get('recent', []), preview: null, menuAt: 0,
  styles: store.get('styles', {}), sizes: store.get('sizes', {}), pen: null, edit: null, anchor: null, dpr: 1,
};
S.page = S.doc.pages[0].id;
const H = createHistory({ cap: 200 }), keep = createKeep({ name: 'alloy-draft' }), ACTIONS = makeActions();
// While a drag is on, the canvas shows S.preview: the same ops the drag will make, applied to a copy, so what you see is what you get.
const shown = () => S.preview || S.doc;
const page = () => shown().pages.find((p) => p.id === S.page) || shown().pages[0];
const preview = (ops) => { const r = tryAct(S.doc, ops); S.preview = r.ok ? r.doc : null; };
const unit = () => S.doc.units;
const fmt = (mm, u = true) => formatLength(mm, unit(), { withUnit: u });
const touchTol = (e) => (e && e.pointerType === 'touch' ? 14 : 6);
const selNodes = () => [...S.sel].map((id) => find(page(), id)).filter(Boolean).map((f) => f.node);
const selBox = () => boxesOf(selNodes());

// ───────── sound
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
    H.record(S.doc, r.log.join('. '), { merge }); S.doc = r.doc; tidy(); saveSoon();
    if (!quiet) note(r.log.join('. ') + '.', true);
    paintChrome(); draw(); return r;
  } catch (e) { note(String(e.message || e)); blip(200, 0.08); return null; }
}
function undo() { const e = H.undo(S.doc); if (!e) return; S.doc = e.doc; tidy(); saveSoon(); note(`Undone: ${e.label}`); paintChrome(); draw(); blip(500); }
function redo() { const e = H.redo(S.doc); if (!e) return; S.doc = e.doc; tidy(); saveSoon(); note(`Redone: ${e.label}`); paintChrome(); draw(); blip(700); }
/** After any change: drop what no longer exists from the selection, the scope and the guide card. */
function tidy() {
  if (!S.doc.pages.some((p) => p.id === S.page)) S.page = S.doc.pages[0].id;
  for (const id of [...S.sel]) if (!find(page(), id)) S.sel.delete(id);
  if (S.scope && !find(page(), S.scope)) S.scope = null;
  if (S.solo && !find(page(), S.solo)) S.solo = null;
  if (S.edit && !find(page(), S.edit)) { S.edit = null; S.anchor = null; }
  if (S.guide && !page().guides.some((g) => g.id === S.guide)) closeGuide();
}
let saveT = 0;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(() => keep.save(toFile(S.doc)), 400); store.set('view', { page: S.page, cam: S.cam }); };

// ───────── drawing
const css = (k) => getComputedStyle(document.body).getPropertyValue(k).trim();
let colours = null;
const readColours = () => { colours = { ink: css('--ink-rgb'), acc: css('--acc'), accRgb: css('--acc-rgb'), ground: css('--ground'), dim: css('--dim'), bad: css('--bad'), badRgb: css('--bad-rgb'), mono: css('--mono'), light: document.body.classList.contains('light') }; };
const TAG_RGB = { red: '232,92,92', orange: '240,150,60', yellow: '226,196,60', green: '80,190,120', blue: '80,150,240', violet: '150,110,240', grey: '150,156,160' };
function size(c, ctx) {
  const r = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3), w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); if (c === cv) S.dpr = dpr; return { w: r.width, h: r.height };
}
const crisp = (v) => Math.round(v) + 0.5;
let frame = 0;
const draw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; drawNow(); }); };
/** The handles worth showing on a screen box: a flat box (a level line) keeps only its end handles, so a tap on it still picks it. */
const liveHandles = (b) => { const fw = b.x1 - b.x0 < 14, fh = b.y1 - b.y0 < 14; return HANDLES.filter((h) => (fh ? h === 'e' || h === 'w' : true) && (fw ? h === 'n' || h === 's' : true) && !(fw && fh)); };
const sbox = (b) => { const [x0, y0] = toScreen(S.cam, [b.x0, b.y0]), [x1, y1] = toScreen(S.cam, [b.x1, b.y1]); return { x0, y0, x1, y1 }; };
const visibleNode = (n) => !isHidden(page(), n.id) && (!S.solo || n.id === S.solo || ancestors(page(), n.id).some((a) => a.id === S.solo) || [...walk([n])].some(({ node }) => node.id === S.solo));
let labels = []; // frame name labels on screen, in world boxes, for picking

function drawNow() {
  if (!colours) readColours();
  S.view = size(cv, cx); const { w, h } = S.view, c = S.cam, g = S.doc.grid, ink = colours.ink;
  cx.clearRect(0, 0, w, h);
  const line = (axis, at, a = 0, b = axis === 'x' ? h : w) => { cx.beginPath(); if (axis === 'x') { cx.moveTo(crisp(at), a); cx.lineTo(crisp(at), b); } else { cx.moveTo(a, crisp(at)); cx.lineTo(b, crisp(at)); } cx.stroke(); };
  if (g.show) for (const axis of ['x', 'y']) for (const l of gridLines(c, axis, axis === 'x' ? w : h, g.size, { every: g.every }).lines) { cx.strokeStyle = `rgba(${ink},${l.major ? 0.13 : 0.055})`; cx.lineWidth = 1; line(axis, l.at); }
  if (showPixelGrid(c, unit())) { cx.strokeStyle = `rgba(${ink},0.07)`; cx.lineWidth = 1; for (const axis of ['x', 'y']) for (const l of gridLines(c, axis, axis === 'x' ? w : h, UNITS.px, { every: 1, minPx: 1 }).lines) line(axis, l.at); }
  const [ox, oy] = toScreen(c, [0, 0]); cx.strokeStyle = `rgba(${ink},0.35)`; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(crisp(ox) - 6, crisp(oy)); cx.lineTo(crisp(ox) + 6, crisp(oy)); cx.moveTo(crisp(ox), crisp(oy) - 6); cx.lineTo(crisp(ox), crisp(oy) + 6); cx.stroke();
  // frames, back to front, children inside their parent
  labels = []; cx.font = '10.5px ' + colours.mono;
  const drawNode = (n, depth) => {
    if (!visibleNode(n)) return;
    if (n.type === 'frame') {
      const b = sbox(boxOf(n)), ww = b.x1 - b.x0, hh = b.y1 - b.y0;
      cx.fillStyle = n.fill ? rgba(n.fill.color, n.fill.opacity) : colours.light ? 'rgba(255,255,255,0.92)' : `rgba(${ink},0.045)`; cx.fillRect(b.x0, b.y0, ww, hh);
      cx.strokeStyle = `rgba(${ink},${depth ? 0.22 : 0.3})`; cx.lineWidth = 1; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(ww), Math.round(hh));
      for (const lg of n.grids || []) drawLayoutGrid(n, lg, b);
      if (depth === 0 || S.scope) { const t = n.name + (n.locked ? ' · locked' : ''); cx.fillStyle = S.sel.has(n.id) ? colours.acc : `rgba(${ink},0.62)`; const tw = Math.min(cx.measureText(t).width, Math.max(ww, 24)); cx.save(); cx.beginPath(); cx.rect(b.x0, b.y0 - 18, Math.max(ww, 24), 16); cx.clip(); cx.fillText(t, b.x0, b.y0 - 6); cx.restore();
        const [lx0, ly0] = toWorld(c, [b.x0, b.y0 - 18]), [lx1, ly1] = toWorld(c, [b.x0 + tw, b.y0 - 2]); labels.push({ id: n.id, box: { x0: lx0, y0: ly0, x1: lx1, y1: ly1 } }); }
      if (n.tag) { cx.fillStyle = `rgb(${TAG_RGB[n.tag]})`; cx.fillRect(b.x0, b.y0 - 2, Math.min(ww, 18), 2); }
      cx.save(); cx.beginPath(); cx.rect(b.x0, b.y0, ww, hh); cx.clip(); for (const k of n.children || []) drawNode(k, depth + 1);
      for (const gd of page().guides) if (gd.frame === n.id) drawGuide(gd, b); cx.restore();
    } else if (n.type === 'group') for (const k of n.children || []) drawNode(k, depth + 1);
    else drawShape(n);
  };
  for (const n of page().nodes) drawNode(n, 0);
  drawConstraints();
  for (const gd of page().guides) if (!gd.frame) drawGuide(gd, null);
  if (S.drag && S.drag.kind === 'guide' && S.drag.pos != null) { cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; line(S.drag.axis, S.drag.axis === 'x' ? (S.drag.pos - c.x) * c.z : (S.drag.pos - c.y) * c.z); }
  drawToolPreview();
  if (S.snapMark && (S.drag || S.pen)) { const [mx, my] = toScreen(c, S.snapMark); cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(mx, my, 5, 0, Math.PI * 2); cx.moveTo(mx - 8, my); cx.lineTo(mx + 8, my); cx.moveTo(mx, my - 8); cx.lineTo(mx, my + 8); cx.stroke(); }
  // hover and selection
  if (S.hoverNode && !S.sel.has(S.hoverNode) && find(page(), S.hoverNode)) outline(find(page(), S.hoverNode).node);
  if (S.scope && find(page(), S.scope)) { const b = sbox(boxOf(find(page(), S.scope).node)); cx.setLineDash([2, 3]); cx.strokeStyle = `rgba(${colours.accRgb},0.6)`; cx.strokeRect(crisp(b.x0) - 3, crisp(b.y0) - 3, Math.round(b.x1 - b.x0) + 6, Math.round(b.y1 - b.y0) + 6); cx.setLineDash([]); }
  const nodes = selNodes();
  if (nodes.length) {
    for (const n of nodes) { const b = sbox(boxOf(n)); cx.strokeStyle = colours.acc; cx.lineWidth = 1; cx.setLineDash(n.type === 'group' ? [4, 3] : []); cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); cx.setLineDash([]); }
    const b = sbox(selBox()), locked = nodes.some((n) => isLocked(page(), n.id));
    if (nodes.length > 1) { cx.strokeStyle = colours.acc; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); }
    if (S.edit) drawEditPoints();
    else if (!locked && !(S.drag && S.drag.kind === 'move')) for (const hd of liveHandles(b)) { const [x, y] = handlePoint(b, hd); cx.fillStyle = colours.ground; cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; cx.fillRect(x - 4, y - 4, 8, 8); cx.strokeRect(x - 4, y - 4, 8, 8); }
    const wb = selBox(), t = `${fmt(wb.x1 - wb.x0, false)} × ${fmt(wb.y1 - wb.y0)}`; cx.font = '10.5px ' + colours.mono; const tw = cx.measureText(t).width + 12, lx = (b.x0 + b.x1) / 2 - tw / 2, ly = b.y1 + 10;
    cx.fillStyle = colours.acc; roundRect(lx, ly, tw, 18, 6); cx.fill(); cx.fillStyle = colours.ground; cx.fillText(t, lx + 6, ly + 13); S.sizeLabel = { x0: lx, y0: ly, x1: lx + tw, y1: ly + 18 };
  } else S.sizeLabel = null;
  // smart guides, equal gaps and measurements
  cx.strokeStyle = colours.bad; cx.fillStyle = colours.bad; cx.lineWidth = 1;
  for (const l of S.snapLines) { const [a] = toScreen(c, [l.at, 0]), [, b] = toScreen(c, [0, l.at]); if (l.axis === 'x') line('x', a, Number.isFinite(l.from) ? (l.from - c.y) * c.z : 0, Number.isFinite(l.to) ? (l.to - c.y) * c.z : h); else line('y', b, Number.isFinite(l.from) ? (l.from - c.x) * c.z : 0, Number.isFinite(l.to) ? (l.to - c.x) * c.z : w); }
  for (const gp of S.gaps) for (const span of [gp.a, gp.b]) dim(gp.axis, span[0], span[1], gp.axis === 'x' ? (selBox().y0 + selBox().y1) / 2 : (selBox().x0 + selBox().x1) / 2, gp.size);
  if (S.measuring && nodes.length && S.hoverNode && !S.sel.has(S.hoverNode) && find(page(), S.hoverNode)) for (const m of measure(selBox(), boxOf(find(page(), S.hoverNode).node))) dim(m.axis, m.from, m.to, m.at, m.size);
  if (S.drag && S.drag.kind === 'marquee') { const b = sbox(S.drag.box); cx.fillStyle = `rgba(${colours.accRgb},0.08)`; cx.strokeStyle = colours.acc; cx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); }
  if (S.drag && S.drag.kind === 'draw' && S.drag.box) { const b = sbox(S.drag.box); cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); }
  drawRuler(rx, rxc, 'x'); drawRuler(ry, ryc, 'y');
  $('#zoomv').textContent = zoomPercent(c); placeRow();
}
const rgba = (hex, a = 1) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
/** A shape's outline as a Path2D in millimetres (draw it under worldOn()). */
function pathOf(n) {
  const p = new Path2D();
  if (n.type === 'rect') { const r = Math.min(n.radius || 0, n.w / 2, n.h / 2); if (r > 0 && p.roundRect) p.roundRect(n.x, n.y, n.w, n.h, r); else p.rect(n.x, n.y, n.w, n.h); }
  else if (n.type === 'ellipse') p.ellipse(n.x + n.w / 2, n.y + n.h / 2, n.w / 2, n.h / 2, 0, 0, Math.PI * 2);
  else if (n.type === 'path') for (const [a, shut] of [[n.anchors, n.closed], ...(n.rings || []).map((r) => [r, true])]) { if (a.length) { p.moveTo(a[0].x, a[0].y); for (const [, c1, c2, q] of segments(a, shut)) p.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], q[0], q[1]); if (shut) p.closePath(); } }
  else if (n.type === 'text') p.rect(n.x, n.y, n.w, n.h);
  return p;
}
const worldOn = () => { const c = S.cam, k = S.dpr; cx.setTransform(k * c.z, 0, 0, k * c.z, -k * c.x * c.z, -k * c.y * c.z); };
const screenOn = () => cx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
function drawShape(n) {
  if (n.type === 'text') { drawText(n); return; }
  const p = pathOf(n); cx.save(); worldOn();
  if (n.fill && n.type !== 'path' || (n.fill && n.closed)) { cx.fillStyle = rgba(n.fill.color, n.fill.opacity); cx.fill(p, 'evenodd'); }
  if (n.stroke) { const st = n.stroke; cx.strokeStyle = rgba(st.color, st.opacity); cx.lineWidth = Math.max(st.width, 0.8 / S.cam.z); cx.lineCap = st.cap; cx.lineJoin = st.join; cx.setLineDash(st.dash || []); cx.stroke(p); }
  cx.restore();
}
let mctx = null;
/** How wide a line of text is, in millimetres, at the node's size and font. */
const measureMm = (n) => (line) => { mctx = mctx || document.createElement('canvas').getContext('2d'); mctx.font = cssFont(n, 100); return (mctx.measureText(line).width / 100) * n.size; };
function drawText(n) {
  if (S.editingText === n.id) return; const z = S.cam.z, lines = String(n.text).split('\n'), px = n.size * z; if (px < 0.5) return;
  cx.save(); cx.font = cssFont(n, px); cx.fillStyle = rgba(n.fill.color, n.fill.opacity); cx.textBaseline = 'alphabetic'; cx.textAlign = n.align;
  const [sx, sy] = toScreen(S.cam, [n.x, n.y]), w = n.w * z, ox = n.align === 'center' ? w / 2 : n.align === 'right' ? w : 0;
  lines.forEach((l, i) => cx.fillText(l, sx + ox, sy + (i * LINE_HEIGHT + 0.5 * (LINE_HEIGHT - 1) + 0.8) * px));
  cx.restore();
}
/** The hover or selection outline that follows a shape's own line. */
function outline(n, colour = colours.acc) {
  if (n.type === 'frame' || n.type === 'group' || n.type === 'text') { const b = sbox(boxOf(n)); cx.strokeStyle = colour; cx.lineWidth = 1; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); return; }
  cx.save(); worldOn(); cx.strokeStyle = colour; cx.lineWidth = 1.5 / S.cam.z; cx.stroke(pathOf(n)); cx.restore();
}
/** What a tool is in the middle of making: a box, an ellipse, a line, the pencil's stroke or the pen's path so far. */
function drawToolPreview() {
  const d = S.drag, c = S.cam;
  cx.save(); cx.strokeStyle = colours.acc; cx.lineWidth = 1.5;
  if (d && d.kind === 'draw' && d.box && d.shape === 'ellipse') { const b = sbox(d.box); cx.beginPath(); cx.ellipse((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, 0, 0, Math.PI * 2); cx.stroke(); }
  if (d && d.kind === 'line' && d.end) { const a = toScreen(c, d.start), b = toScreen(c, d.end); cx.beginPath(); cx.moveTo(...a); cx.lineTo(...b); cx.stroke(); }
  if (d && d.kind === 'pencil') { cx.beginPath(); d.pts.forEach((q, i) => { const s = toScreen(c, q); if (i) cx.lineTo(...s); else cx.moveTo(...s); }); cx.stroke(); }
  if (S.pen && S.pen.anchors.length) {
    const a = S.pen.anchors; cx.save(); worldOn(); const p = new Path2D(); p.moveTo(a[0].x, a[0].y); for (const [, c1, c2, q] of segments(a, false)) p.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], q[0], q[1]);
    if (S.cursor && !(d && d.kind === 'pen')) { const w = toWorld(c, S.cursor), l = a.at(-1); p.bezierCurveTo(l.ox ?? l.x, l.oy ?? l.y, w[0], w[1], w[0], w[1]); }
    cx.lineWidth = 1.5 / c.z; cx.stroke(p); cx.restore();
    for (const [i, q] of a.entries()) { const s = toScreen(c, [q.x, q.y]); cx.fillStyle = i === 0 && a.length > 2 ? colours.acc : colours.ground; cx.fillRect(s[0] - 4, s[1] - 4, 8, 8); cx.strokeRect(s[0] - 4, s[1] - 4, 8, 8); }
    const l = a.at(-1); if (l.ox !== undefined) { const s = toScreen(c, [l.x, l.y]), o = toScreen(c, [l.ox, l.oy]), i = toScreen(c, [l.ix ?? l.x, l.iy ?? l.y]); cx.beginPath(); cx.moveTo(...i); cx.lineTo(...o); cx.stroke(); for (const q of [i, o]) { cx.beginPath(); cx.arc(q[0], q[1], 3.5, 0, Math.PI * 2); cx.fillStyle = colours.ground; cx.fill(); cx.stroke(); } void s; }
  }
  cx.restore();
}
/** A path being edited: its points (the picked one filled) and the handles of every curve. */
function drawEditPoints() {
  const f = find(page(), S.edit); if (!f || f.node.type !== 'path') return; const c = S.cam; outline(f.node);
  cx.save(); cx.strokeStyle = colours.acc; cx.lineWidth = 1;
  for (const [i, a] of f.node.anchors.entries()) {
    const s = toScreen(c, [a.x, a.y]);
    for (const [hx, hy] of [[a.ix, a.iy], [a.ox, a.oy]]) if (hx !== undefined) { const h = toScreen(c, [hx, hy]); cx.beginPath(); cx.moveTo(...s); cx.lineTo(...h); cx.stroke(); cx.beginPath(); cx.arc(h[0], h[1], 3.5, 0, Math.PI * 2); cx.fillStyle = colours.ground; cx.fill(); cx.stroke(); }
    cx.fillStyle = S.anchor === i ? colours.acc : colours.ground; cx.beginPath(); cx.arc(s[0], s[1], 4.5, 0, Math.PI * 2); cx.fill(); cx.stroke();
  }
  cx.restore();
}
function roundRect(x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
/** A red distance with its number: from `a` to `b` along `axis`, drawn at `at` across it (all in mm). */
function dim(axis, a, b, at, size) {
  const c = S.cam, p0 = axis === 'x' ? toScreen(c, [a, at]) : toScreen(c, [at, a]), p1 = axis === 'x' ? toScreen(c, [b, at]) : toScreen(c, [at, b]);
  cx.strokeStyle = colours.bad; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(p0[0], p0[1]); cx.lineTo(p1[0], p1[1]); cx.stroke();
  const t = fmt(size, false); cx.font = '10px ' + colours.mono; const tw = cx.measureText(t).width + 8, mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
  cx.fillStyle = colours.bad; roundRect(mx - tw / 2, my - 8, tw, 16, 4); cx.fill(); cx.fillStyle = '#fff'; cx.fillText(t, mx - tw / 2 + 4, my + 4);
}
function drawGuide(gd, clip) {
  const c = S.cam, s = gd.axis === 'x' ? (gd.pos - c.x) * c.z : (gd.pos - c.y) * c.z, hot = S.guide === gd.id || S.hover === gd.id || (S.drag && S.drag.id === gd.id);
  cx.strokeStyle = hot ? colours.acc : `rgba(${colours.accRgb},0.7)`; cx.lineWidth = hot ? 1.5 : 1; cx.setLineDash(gd.locked ? [4, 4] : []);
  const [a, b] = clip ? (gd.axis === 'x' ? [clip.y0, clip.y1] : [clip.x0, clip.x1]) : [0, gd.axis === 'x' ? S.view.h : S.view.w];
  cx.beginPath(); if (gd.axis === 'x') { cx.moveTo(crisp(s), a); cx.lineTo(crisp(s), b); } else { cx.moveTo(a, crisp(s)); cx.lineTo(b, crisp(s)); } cx.stroke(); cx.setLineDash([]);
  if (hot) { const t = `${gd.axis === 'x' ? 'X' : 'Y'} ${fmt(gd.pos)}${gd.locked ? ' · LOCKED' : ''}`; cx.font = '10.5px ' + colours.mono; const tw = cx.measureText(t).width; const px = gd.axis === 'x' ? s + 6 : (clip ? clip.x0 : 0) + 8, py = gd.axis === 'x' ? (clip ? clip.y0 : 0) + 18 : s - 8; cx.fillStyle = colours.acc; cx.fillRect(px - 4, py - 12, tw + 8, 16); cx.fillStyle = colours.ground; cx.fillText(t, px, py); }
}
function drawLayoutGrid(n, lg, b) {
  cx.save(); cx.fillStyle = `rgba(${colours.badRgb},0.07)`; cx.strokeStyle = `rgba(${colours.badRgb},0.25)`; cx.lineWidth = 1;
  if (lg.kind === 'square') { for (const axis of ['x', 'y']) for (const l of gridLines({ x: S.cam.x - n.x, y: S.cam.y - n.y, z: S.cam.z }, axis, axis === 'x' ? S.view.w : S.view.h, lg.size, { every: 1 }).lines) { cx.beginPath(); if (axis === 'x') { cx.moveTo(crisp(l.at), b.y0); cx.lineTo(crisp(l.at), b.y1); } else { cx.moveTo(b.x0, crisp(l.at)); cx.lineTo(b.x1, crisp(l.at)); } cx.stroke(); } }
  else { const cols = lg.kind === 'columns', len = cols ? n.w : n.h, cell = (len - 2 * lg.margin - (lg.count - 1) * lg.gutter) / lg.count; if (cell > 0) for (let i = 0; i < lg.count; i++) { const s0 = lg.margin + i * (cell + lg.gutter); const r = cols ? sbox({ x0: n.x + s0, y0: n.y, x1: n.x + s0 + cell, y1: n.y + n.h }) : sbox({ x0: n.x, y0: n.y + s0, x1: n.x + n.w, y1: n.y + s0 + cell }); cx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); } }
  cx.restore();
}
function drawRuler(el, ctx, axis) {
  const { w, h } = size(el, ctx), len = axis === 'x' ? w : h, t = rulerTicks(S.cam, axis, len, unit());
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = colours.ground; ctx.fillRect(0, 0, w, h);
  const sb = S.sel.size ? selBox() : null; // the selection's extent, shaded on the ruler as Figma does
  if (sb && !isEmpty(sb)) { const a = ((axis === 'x' ? sb.x0 : sb.y0) - (axis === 'x' ? S.cam.x : S.cam.y)) * S.cam.z, b = ((axis === 'x' ? sb.x1 : sb.y1) - (axis === 'x' ? S.cam.x : S.cam.y)) * S.cam.z; ctx.fillStyle = `rgba(${colours.accRgb},0.18)`; if (axis === 'x') ctx.fillRect(a, 0, b - a, h); else ctx.fillRect(0, a, w, b - a); }
  ctx.strokeStyle = `rgba(${colours.ink},0.35)`; ctx.fillStyle = `rgba(${colours.ink},0.62)`; ctx.font = '9.5px ' + colours.mono; ctx.lineWidth = 1; ctx.beginPath();
  for (const m of t.minor) { const p = crisp(m); if (axis === 'x') { ctx.moveTo(p, h); ctx.lineTo(p, h - 4); } else { ctx.moveTo(w, p); ctx.lineTo(w - 4, p); } }
  for (const m of t.major) { const p = crisp(m.at); if (axis === 'x') { ctx.moveTo(p, h); ctx.lineTo(p, h - 9); } else { ctx.moveTo(w, p); ctx.lineTo(w - 9, p); } }
  ctx.stroke();
  for (const m of t.major) { if (axis === 'x') ctx.fillText(m.label, m.at + 3, 10); else { ctx.save(); ctx.translate(10, m.at - 3); ctx.rotate(-Math.PI / 2); ctx.fillText(m.label, 0, 0); ctx.restore(); } }
  for (const gd of page().guides) if (gd.axis === axis) { const p = (gd.pos - (axis === 'x' ? S.cam.x : S.cam.y)) * S.cam.z; ctx.fillStyle = colours.acc; if (axis === 'x') ctx.fillRect(p - 1, h - 6, 3, 6); else ctx.fillRect(w - 6, p - 1, 6, 3); }
  if (S.cursor) { const p = axis === 'x' ? S.cursor[0] : S.cursor[1]; ctx.strokeStyle = colours.acc; ctx.beginPath(); if (axis === 'x') { ctx.moveTo(crisp(p), 0); ctx.lineTo(crisp(p), h); } else { ctx.moveTo(0, crisp(p)); ctx.lineTo(w, crisp(p)); } ctx.stroke(); }
}

// ───────── chrome
function paintChrome() {
  $('#dname').textContent = S.doc.name; if (document.activeElement !== $('#fname')) $('#fname').value = S.doc.name;
  const ps = $('#page'); ps.textContent = ''; for (const p of S.doc.pages) ps.append(new Option(p.name, p.id, false, p.id === S.page));
  for (const sel of ['#units', '#units2']) { const u = $(sel); if (!u.options.length) for (const k of Object.keys(UNITS)) u.append(new Option(k, k)); u.value = unit(); u.title = UNIT_NAMES[unit()]; }
  $('#corner').textContent = unit();
  const g = S.doc.grid;
  for (const [id, on] of [['#gridb', g.show], ['#snapb', g.snap], ['#snapb2', g.snap], ['#soundb', S.sound]]) { const b = $(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  if (!$('#sheet').hidden) paintAI();
  $('#soundb').textContent = S.sound ? 'On' : 'Off'; $('#snapb2').textContent = g.snap ? 'On' : 'Off';
  for (const id of ['#gsize', '#gsize2']) if (document.activeElement !== $(id)) { $(id).value = formatLength(g.size, unit()); $(id).classList.remove('bad'); }
  if (document.activeElement !== $('#gevery')) $('#gevery').value = String(g.every);
  $('#undo').disabled = !H.canUndo(); $('#redo').disabled = !H.canRedo();
  for (const b of document.querySelectorAll('[data-tool]')) { const on = b.dataset.tool === S.tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('kept', on && S.keepTool); }
  $('#layersb').classList.toggle('on', S.layers); $('#layersb').setAttribute('aria-pressed', String(S.layers)); $('#layers').hidden = !S.layers;
  if (S.layers) renderLayers($('#ltree'), { page: page(), sel: S.sel, solo: S.solo, tagRgb: (t) => TAG_RGB[t], on: layerHandlers });
  $('#scope').hidden = !S.scope; if (S.scope && find(page(), S.scope)) $('#scope-name').textContent = find(page(), S.scope).node.name;
  if (S.guide) paintGuide(); if (!$('#boxcard').hidden) paintBox(); if (!$('#dpop').hidden) paintDim(); $('#params').hidden = !S.params; $('#paramsb').classList.toggle('on', S.params); if (S.params) paintParams();
  paintRow();
}
const layerHandlers = {
  pick(id, add) { if (add) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); } else { S.sel = new Set([id]); } const f = find(page(), id); S.scope = f && f.parent ? f.parent.id : null; blip(760); paintChrome(); draw(); },
  toggle(id, what) {
    const n = find(page(), id).node;
    if (what === 'eye') change([{ op: 'show_nodes', page: S.page, ids: [id], hidden: !n.hidden }], { quiet: true });
    else if (what === 'lock') change([{ op: n.locked ? 'unlock_nodes' : 'lock_nodes', page: S.page, ids: [id] }], { quiet: true });
    else { S.solo = S.solo === id ? null : id; paintChrome(); draw(); }
    blip(600);
  },
  rename(id, name) { change([{ op: 'rename_node', page: S.page, id, name }], { quiet: true }); },
  move(id, parent, index) { change([{ op: 'reorder_node', page: S.page, id, parent, index }], { quiet: true }); blip(820); },
};

// ───────── the row of choices beside the selection, and the menu at the cursor (both read from ACTIONS)
function ctx() {
  return {
    sel: [...S.sel], nodes: selNodes(), locked: (id) => isLocked(page(), id), list: () => scopeList(page(), S.scope),
    setTool, openBox, duplicate: () => { const r = change([{ op: 'duplicate_nodes', page: S.page, ids: [...S.sel], dx: S.doc.grid.size, dy: S.doc.grid.size }]); if (r) S.sel = new Set(r.steps[0].op.ids.map((id) => r.steps[0].op.map[id])); paintChrome(); draw(); },
    group: () => { const r = change([{ op: 'group_nodes', page: S.page, ids: [...S.sel] }]); if (r) { S.sel = new Set([r.steps[0].op.id]); paintChrome(); draw(); } },
    ungroup: () => { const g = selNodes()[0], kids = g.children.map((k) => k.id); if (change([{ op: 'ungroup', page: S.page, id: g.id }])) { S.sel = new Set(kids); paintChrome(); draw(); } },
    turn: () => { const n = selNodes()[0]; change([{ op: 'set_box', page: S.page, id: n.id, x: n.x, y: n.y, w: n.h, h: n.w }]); },
    restack: (to) => { const f = find(page(), [...S.sel][0]); change([{ op: 'reorder_node', page: S.page, id: f.node.id, parent: f.parent ? f.parent.id : null, index: to === 'front' ? f.list.length - 1 : 0 }], { quiet: true }); },
    lock: (on) => change([{ op: on ? 'lock_nodes' : 'unlock_nodes', page: S.page, ids: [...S.sel] }], { quiet: true }),
    hide: () => { change([{ op: 'show_nodes', page: S.page, ids: [...S.sel], hidden: true }]); S.sel.clear(); paintChrome(); draw(); },
    selectAll: () => { S.sel = new Set(scopeList(page(), S.scope).filter((n) => !n.hidden && !n.locked).map((n) => n.id)); paintChrome(); draw(); },
    enter: () => { const n = selNodes()[0]; S.scope = n.id; S.sel.clear(); paintChrome(); draw(); },
    remove: () => { if (change([{ op: 'remove_nodes', page: S.page, ids: [...S.sel] }])) { S.sel.clear(); paintChrome(); draw(); } },
    zoomSel: () => { const b = selBox(); if (!isEmpty(b)) { S.cam = fit(b, S.view, 80); viewChanged(); } },
    zoomFit, zoom100: () => { S.cam = zoomTo(S.cam, S.view); viewChanged(); },
    edit: () => startEdit([...S.sel][0]),
    anchor: () => (S.edit && S.anchor !== null && S.anchor !== undefined ? S.anchor : null),
    combine: (how) => { const r = change([{ op: 'combine', page: S.page, ids: [...S.sel], how }]); if (r) { S.sel = new Set([r.steps[0].op.id]); paintChrome(); draw(); } },
    inFrame: () => S.sel.size === 1 && !!find(page(), [...S.sel][0])?.parent && find(page(), [...S.sel][0]).parent.type === 'frame',
    align: (how) => { const nodes = selNodes(), boxes = nodes.map(boxOf), ref = nodes.length > 1 ? selBox() : boxOf(find(page(), nodes[0].id).parent); moveEach(nodes, alignMoves(boxes, how, ref)); },
    distribute: (axis) => { const nodes = selNodes(); moveEach(nodes, distributeMoves(nodes.map(boxOf), axis)); },
    toggleLayers: () => { S.layers = !S.layers; store.set('layers', S.layers); paintChrome(); },
    con: (t) => conOps(t), constrain, toggleAsk: () => toggleAsk(), toggleParams: () => toggleParams(),
    showKeys, openFile: () => $('#fpick').click(), saveCopy, exportSheet: () => toggleFiles(true, true),
  };
}
/** Move each layer by its own amount, as one change (one undo). */
function moveEach(nodes, moves) {
  const ops = nodes.map((n, i) => ({ op: 'move_nodes', page: S.page, ids: [n.id], dx: moves[i].dx, dy: moves[i].dy })).filter((o) => Math.abs(o.dx) > 1e-12 || Math.abs(o.dy) > 1e-12);
  if (!ops.length) { note('Already lined up.'); return; } change(ops, { quiet: true });
}
function runAction(id) { const a = ACTIONS.find((x) => x.id === id), c = ctx(); if (a && a.when(c)) { a.run(c); blip(760); return true; } return false; }
function paintRow() {
  const row = $('#selrow'), c = ctx(); row.textContent = '';
  const acts = S.sel.size && !(S.drag && ['move', 'resize'].includes(S.drag.kind)) ? ACTIONS.filter((a) => a.row && a.when(c)) : [];
  row.hidden = !acts.length; if (!acts.length) return;
  for (const a of acts) { const b = document.createElement('button'); b.className = 'chip mono' + (a.danger ? ' danger' : ''); b.dataset.action = a.id; b.textContent = a.label; b.title = `${a.label} (${a.key})`; row.append(b); }
  const more = document.createElement('button'); more.className = 'chip mono'; more.dataset.action = 'more'; more.textContent = '…'; more.setAttribute('aria-label', 'More choices'); row.append(more);
  placeRow();
}
function placeRow() {
  const row = $('#selrow'); if (row.hidden || !S.sel.size) return; const b = sbox(selBox()), r = cv.getBoundingClientRect(), rr = row.getBoundingClientRect();
  let x = r.left + (b.x0 + b.x1) / 2 - rr.width / 2, y = r.top + b.y0 - rr.height - 26;
  if (y < r.top + 60) y = r.top + b.y1 + 34; x = Math.max(8, Math.min(x, innerWidth - rr.width - 8)); y = Math.max(8, Math.min(y, innerHeight - rr.height - 80));
  row.style.left = x + 'px'; row.style.top = y + 'px';
}
function cursorMenu(at) {
  closeMenus(); const c = ctx(), m = document.createElement('div'); m.className = 'menu glass'; m.id = 'cmenu'; m.setAttribute('role', 'menu');
  const groups = S.sel.size ? ['Edit', 'Constrain', 'Combine', 'Align', 'Arrange', 'Layer', 'Select', 'View'] : ['Tools', 'Select', 'View'];
  for (const gname of groups) { const acts = ACTIONS.filter((a) => a.group === gname && a.when(c) && a.id !== 'keys'); if (!acts.length) continue; if (m.childElementCount) { const hr = document.createElement('div'); hr.className = 'msep'; m.append(hr); } for (const a of acts) { const b = document.createElement('button'); b.setAttribute('role', 'menuitem'); b.dataset.action = a.id; b.innerHTML = `<span></span><kbd></kbd>`; b.firstChild.textContent = a.label; b.lastChild.textContent = a.key; if (a.danger) b.classList.add('danger'); m.append(b); } }
  if (S.sel.size) { const sub = document.createElement('div'); sub.className = 'mtags'; sub.setAttribute('aria-label', 'Colour tag'); for (const t of [null, ...TAGS]) { const b = document.createElement('button'); b.dataset.tag = t || ''; b.title = t ? `Tag ${t}` : 'No tag'; b.setAttribute('aria-label', b.title); b.style.background = t ? `rgb(${TAG_RGB[t]})` : 'transparent'; sub.append(b); } m.append(sub); }
  document.body.append(m); const r = m.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(at[0], innerWidth - r.width - 8)) + 'px'; m.style.top = Math.max(8, Math.min(at[1], innerHeight - r.height - 8)) + 'px'; m.querySelector('button')?.focus(); S.menuAt = performance.now(); blip(740);
}
const closeMenus = () => { for (const id of ['#zmenu', '#cmenu', '#pmenu']) { const z = $(id); if (z) z.remove(); } };
function showKeys() {
  const k = $('#keys'), list = $('#keylist'); list.textContent = '';
  for (const a of ACTIONS) { const r = document.createElement('div'); r.className = 'krow'; r.innerHTML = '<span></span><kbd></kbd>'; r.firstChild.textContent = a.label; r.lastChild.textContent = a.key; list.append(r); }
  for (const [l, key] of [['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Shift+Z'], ['Nudge', 'Arrows (Shift: 10×)'], ['Pan', 'Space+drag, wheel'], ['Zoom', 'Ctrl+wheel, pinch'], ['Measure to what is under the pointer', 'Hold Alt'], ['Leave a group or frame', 'Esc']]) { const r = document.createElement('div'); r.className = 'krow'; r.innerHTML = '<span></span><kbd></kbd>'; r.firstChild.textContent = l; r.lastChild.textContent = key; list.append(r); }
  k.hidden = false; k.querySelector('button').focus();
}

// ───────── tools
function setTool(t, keepIt = false) { S.dimPick = null; S.dimHover = null; if (S.pen && t !== 'pen') finishPen(false); if (S.edit) { S.edit = null; S.anchor = null; } closeText(); S.keepTool = t !== 'select' && (keepIt || (S.tool === t && t !== 'select' && !S.keepTool && S.lastToolTap && performance.now() - S.lastToolTap < 600)); S.tool = t; S.lastToolTap = performance.now(); cv.style.cursor = t === 'hand' ? 'grab' : t === 'text' ? 'text' : t === 'select' ? '' : 'crosshair'; paintChrome(); }
const toolDone = () => { if (!S.keepTool) setTool('select'); };
/** The frame size people use most: the last one they made, then A4. It is remembered on this device. */
const lastSize = () => { const r = S.recent[0]; return r && PRESET[r] ? PRESET[r] : r && r.w ? r : PRESET.a4; };
function remember(sizeOrPreset) { S.recent = [sizeOrPreset, ...S.recent.filter((x) => JSON.stringify(x) !== JSON.stringify(sizeOrPreset))].slice(0, 4); store.set('recent', S.recent); }

// ───────── the guide card
function openGuide(id, at) {
  S.guide = id; const pop = $('#gpop'); pop.hidden = false; paintGuide();
  const r = pop.getBoundingClientRect(), x = Math.min(Math.max(8, at[0] + 12), innerWidth - r.width - 8), y = Math.min(Math.max(8, at[1] + 12), innerHeight - r.height - 8);
  pop.style.left = x + 'px'; pop.style.top = y + 'px'; $('#gp-pos').focus(); $('#gp-pos').select(); draw();
}
function paintGuide() {
  const g = page().guides.find((q) => q.id === S.guide); if (!g) return closeGuide();
  $('#gp-t').textContent = `${g.axis === 'x' ? 'Vertical' : 'Horizontal'} guide${g.frame && find(page(), g.frame) ? ' in ' + find(page(), g.frame).node.name : ''}${g.locked ? ' · locked' : ''}`;
  if (document.activeElement !== $('#gp-pos')) $('#gp-pos').value = fmt(g.pos);
  $('#gp-lock').textContent = g.locked ? 'Unlock' : 'Lock'; $('#gp-del').disabled = !!g.locked; $('#gp-pos').disabled = !!g.locked;
}
function closeGuide() { S.guide = null; $('#gpop').hidden = true; $('#gp-err').hidden = true; $('#gp-pos').classList.remove('bad'); draw(); }
function setGuideFromField() {
  const g = page().guides.find((q) => q.id === S.guide); if (!g) return;
  const r = parseLength($('#gp-pos').value, unit());
  if (r.error) { $('#gp-err').textContent = r.error; $('#gp-err').hidden = false; $('#gp-pos').classList.add('bad'); return; }
  $('#gp-err').hidden = true; $('#gp-pos').classList.remove('bad'); if (r.mm !== g.pos) change([{ op: 'move_guide', id: g.id, pos: r.mm }]); blip(880);
}

// ───────── the position and size card (and a frame's preset and layout grid)
function openBox(focus = 'w') {
  if (S.sel.size !== 1) return; const card = $('#boxcard'); card.hidden = false; paintBox();
  const b = S.sizeLabel || sbox(selBox()), r = cv.getBoundingClientRect(); card.style.left = Math.max(8, Math.min(r.left + b.x0, innerWidth - card.offsetWidth - 8)) + 'px'; card.style.top = Math.max(8, Math.min(r.top + b.y1 + 8, innerHeight - card.offsetHeight - 8)) + 'px';
  const f = focus === 'grids' ? $('#bx-gkind') : focus === 'off' ? $('#bx-offby') : focus === 'fil' ? $('#bx-filr') : $('#bx-' + focus); if (f) { f.focus(); if (f.select) f.select(); }
}
function paintBox() {
  const n = selNodes()[0]; if (!n || S.sel.size !== 1) { $('#boxcard').hidden = true; return; }
  const b = boxOf(n), locked = isLocked(page(), n.id);
  for (const [k, v] of [['x', b.x0], ['y', b.y0], ['w', b.x1 - b.x0], ['h', b.y1 - b.y0]]) { const f = $('#bx-' + k); if (document.activeElement !== f) { f.value = fmt(v, false); f.classList.remove('bad'); } f.disabled = locked; }
  $('#bx-t').textContent = n.name + (locked ? ' · locked' : '');
  const pr = $('#bx-preset'); pr.hidden = n.type !== 'frame'; pr.disabled = locked;
  if (!pr.options.length) { pr.append(new Option('Custom size', '')); for (const g of PRESETS) { const og = document.createElement('optgroup'); og.label = g.group; for (const p of g.items) og.append(new Option(p.name, p.id)); pr.append(og); } }
  pr.value = n.type === 'frame' && n.preset && PRESET[n.preset] && Math.abs(PRESET[n.preset].w - n.w) < 1e-6 && Math.abs(PRESET[n.preset].h - n.h) < 1e-6 ? n.preset : '';
  const lg = (n.grids || [])[0], gk = $('#bx-gkind'); $('#bx-grids').hidden = n.type !== 'frame'; gk.disabled = locked;
  if (document.activeElement !== gk) gk.value = lg ? lg.kind : '';
  $('#bx-gnum').hidden = !lg || lg.kind === 'square'; $('#bx-gsq').hidden = !lg || lg.kind !== 'square';
  if (lg && lg.kind !== 'square') for (const [k, v] of [['count', String(lg.count)], ['gutter', fmt(lg.gutter, false)], ['margin', fmt(lg.margin, false)]]) { const f = $('#bx-g' + k); if (document.activeElement !== f) f.value = v; }
  if (lg && lg.kind === 'square' && document.activeElement !== $('#bx-gsize')) $('#bx-gsize').value = fmt(lg.size, false);
  // fill and stroke (a frame takes a fill only), corners for a rectangle, letters for text
  const shape = KINDS.includes(n.type), st = $('#bx-style'); st.hidden = n.type === 'group';
  const set = (id, v) => { const f = $(id); if (document.activeElement !== f) f.value = v; };
  $('#bx-fillon').textContent = n.fill ? 'None' : 'Add'; $('#bx-fill').disabled = $('#bx-fillop').disabled = !n.fill || locked; $('#bx-fillon').disabled = locked || n.type === 'text';
  set('#bx-fill', n.fill ? n.fill.color : '#c9ced4'); set('#bx-fillop', n.fill ? String(Math.round(n.fill.opacity * 100)) : '');
  $('#bx-strokerow').hidden = !shape || n.type === 'text'; $('#bx-strokeon').textContent = n.stroke ? 'None' : 'Add'; $('#bx-stroke').disabled = $('#bx-sw').disabled = !n.stroke || locked; $('#bx-strokeon').disabled = locked;
  set('#bx-stroke', n.stroke ? n.stroke.color : '#5b6570'); set('#bx-sw', n.stroke ? fmt(n.stroke.width) : '');
  $('#bx-radrow').hidden = n.type !== 'rect'; set('#bx-rad', fmt(n.radius || 0, false)); $('#bx-rad').disabled = locked;
  $('#bx-text').hidden = n.type !== 'text';
  $('#bx-off').hidden = !['rect', 'ellipse', 'path'].includes(n.type); set('#bx-offby', fmt(S.offsetBy ?? store.get('offset', 5), false)); $('#bx-offby').disabled = locked;
  const fil = S.edit === n.id && S.anchor !== null && S.anchor !== undefined; $('#bx-fil').hidden = !fil; set('#bx-filr', fmt(store.get('fillet', 5), false));
  const ln = isLine(n); $('#bx-line').hidden = !ln;
  if (ln) { const [a, z] = n.anchors; set('#bx-len', fmt(Math.hypot(z.x - a.x, z.y - a.y), false)); set('#bx-ang', String(Math.round(Math.atan2(-(z.y - a.y), z.x - a.x) * 180 / Math.PI * 100) / 100)); $('#bx-len').disabled = $('#bx-ang').disabled = locked; }
  paintCons(n, locked);
  if (n.type === 'text') { set('#bx-tsize', formatLength(n.size, 'pt', { withUnit: true })); set('#bx-font', n.font); set('#bx-align', n.align); $('#bx-bold').classList.toggle('on', n.weight === 700); $('#bx-bold').setAttribute('aria-pressed', String(n.weight === 700)); }
}
/** Change the picked layer's style, and remember it as how this person likes that kind of shape. */
/** A straight line of two points: the card offers its length and angle. */
const isLine = (n) => n.type === 'path' && n.anchors.length === 2 && !n.rings && !n.closed && !n.anchors.some((a) => a.ox !== undefined || a.ix !== undefined);
/** Set a line's length and angle (degrees, counterclockwise from the right, as on a drawing), keeping its start. */
function lineField() {
  const n = selNodes()[0]; if (!n || !isLine(n)) return; const L = parseLength($('#bx-len').value, unit()), A = Number(String($('#bx-ang').value).replace(/[°\s]|deg/g, ''));
  if (L.error || !(L.mm > 0)) return note(L.error || 'A length has to be above zero.'); if (!Number.isFinite(A)) return note('Type the angle in degrees, such as 30 or -45.');
  const [a] = n.anchors, t = (A * Math.PI) / 180;
  if (change([{ op: 'set_path', page: S.page, id: n.id, anchors: [{ x: a.x, y: a.y }, { x: a.x + L.mm * Math.cos(t), y: a.y - L.mm * Math.sin(t) }], closed: false }], { quiet: true })) blip(880);
}
/** Make an offset copy at the distance typed (out if positive, in if negative); the distance is remembered for next time. */
function runOffset() {
  const n = selNodes()[0], r = parseLength($('#bx-offby').value, unit()); if (!n) return; if (r.error || !r.mm) return note(r.error || 'Type a distance, out as a positive number, in as a negative one.');
  store.set('offset', r.mm); S.offsetBy = r.mm; const res = change([{ op: 'offset', page: S.page, id: n.id, by: r.mm }]); if (res) { S.sel = new Set([res.steps[0].op.new]); paintChrome(); draw(); blip(900); }
}
function runFillet() {
  const n = selNodes()[0], r = parseLength($('#bx-filr').value, unit()); if (!n || S.anchor === null) return; if (r.error || !(r.mm > 0)) return note(r.error || 'A rounding radius has to be above zero.');
  store.set('fillet', r.mm); if (change([{ op: 'fillet', page: S.page, id: n.id, index: S.anchor, radius: r.mm }])) { S.anchor = null; paintChrome(); draw(); blip(900); }
}
function restyle(ops) { const n = selNodes()[0]; if (!n) return; if (change(ops.map((o) => ({ page: S.page, id: n.id, ids: [n.id], ...o })), { quiet: true })) { const m = selNodes()[0]; if (m) learnStyle(m); blip(880); } }
function styleField(which) {
  const n = selNodes()[0]; if (!n) return;
  if (which === 'fill') { const op = Number($('#bx-fillop').value); if (!(op >= 0 && op <= 100)) return note('Opacity goes from 0 to 100%.'); return restyle([{ op: 'set_style', fill: { color: $('#bx-fill').value, opacity: op / 100 } }]); }
  if (which === 'stroke') { const r = parseLength($('#bx-sw').value, unit()); if (r.error || !(r.mm > 0)) return note(r.error || 'A stroke width has to be above zero.'); return restyle([{ op: 'set_style', stroke: { ...(n.stroke || DEFAULT_STYLE.path.stroke), color: $('#bx-stroke').value, width: r.mm } }]); }
  if (which === 'radius') { const r = parseLength($('#bx-rad').value, unit()); if (r.error || r.mm < 0) return note(r.error || 'Corners cannot be negative.'); return restyle([{ op: 'set_style', radius: r.mm }]); }
  if (n.type !== 'text') return;
  const sz = parseLength($('#bx-tsize').value, 'pt'); if (sz.error) return note(sz.error);
  const t = { ...n, size: sz.mm, font: $('#bx-font').value, align: $('#bx-align').value, weight: which === 'bold' ? (n.weight === 700 ? 400 : 700) : n.weight }, b = textBox(n.text, t.size, measureMm(t));
  restyle([{ op: 'set_text', size: t.size, font: t.font, align: t.align, weight: t.weight, w: b.w, h: b.h }]);
}
function boxField(k) {
  const n = selNodes()[0]; if (!n) return; const f = $('#bx-' + k), r = parseLength(f.value, unit()), b = boxOf(n);
  if (r.error || ((k === 'w' || k === 'h') && !(r.mm > 0))) { f.classList.add('bad'); note(r.error || 'A size has to be above zero.'); return; }
  const v = { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; if (Math.abs(v[k] - r.mm) < 1e-12) return; v[k] = r.mm;
  f.classList.remove('bad'); change([{ op: 'set_box', page: S.page, id: n.id, ...v }], { quiet: true }); blip(880);
}
function gridFields() {
  const n = selNodes()[0]; if (!n) return; const kind = $('#bx-gkind').value;
  if (!kind) return change([{ op: 'set_layout_grids', page: S.page, id: n.id, grids: [] }], { quiet: true });
  const cur = (n.grids || [])[0] || {};
  if (kind === 'square') { const r = cur.kind === 'square' ? parseLength($('#bx-gsize').value, unit()) : { mm: S.doc.grid.size }; if (r.error) return note(r.error); return change([{ op: 'set_layout_grids', page: S.page, id: n.id, grids: [{ kind, size: r.mm }] }], { quiet: true }); }
  const same = cur.kind === kind || (cur.kind && cur.kind !== 'square'), count = same ? Number($('#bx-gcount').value) : 12, g = same ? parseLength($('#bx-ggutter').value, unit()) : { mm: Math.min(5, n.w / 40) }, m = same ? parseLength($('#bx-gmargin').value, unit()) : { mm: Math.min(10, n.w / 20) };
  if (g.error || m.error) return note(g.error || m.error);
  change([{ op: 'set_layout_grids', page: S.page, id: n.id, grids: [{ kind, count, gutter: g.mm, margin: m.mm }] }], { quiet: true });
}

// ───────── zoom
function zoomMenu() {
  closeMenus(); const b = $('#zoomv').getBoundingClientRect(), m = document.createElement('div'); m.className = 'menu glass'; m.id = 'zmenu'; m.setAttribute('role', 'menu');
  const item = (t, k, fn) => { const x = document.createElement('button'); x.setAttribute('role', 'menuitem'); x.dataset.zoom = t; x.innerHTML = `<span>${t}</span><kbd>${k}</kbd>`; x.onclick = () => { fn(); closeMenus(); }; m.append(x); };
  item('Zoom in', '+', () => zoomBy(1.5)); item('Zoom out', '−', () => zoomBy(1 / 1.5)); item('Zoom to fit', 'Shift+1', zoomFit); item('Zoom to 100%', 'Shift+0', () => { S.cam = zoomTo(S.cam, S.view); viewChanged(); });
  if (S.sel.size) item('Zoom to selection', 'Shift+2', () => runAction('zoom-sel'));
  document.body.append(m); const r = m.getBoundingClientRect(); m.style.left = Math.min(b.left, innerWidth - r.width - 8) + 'px'; m.style.top = (b.top - r.height - 8) + 'px'; m.querySelector('button').focus(); blip(740);
}
const zoomBy = (f) => { S.cam = zoomAt(S.cam, f, [S.view.w / 2, S.view.h / 2]); viewChanged(); };
/** Fit: everything on the page (its frames, guides and the origin); a page with nothing on it shows 200 mm round the origin. */
function zoomFit() {
  const gs = page().guides.filter((g) => !g.frame), xs = [0, ...gs.filter((g) => g.axis === 'x').map((g) => g.pos)], ys = [0, ...gs.filter((g) => g.axis === 'y').map((g) => g.pos)];
  let box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const nb = boxesOf(page().nodes.filter((n) => !n.hidden)); if (!isEmpty(nb)) box = { x0: Math.min(box.x0, nb.x0), y0: Math.min(box.y0, nb.y0), x1: Math.max(box.x1, nb.x1), y1: Math.max(box.y1, nb.y1) };
  if (box.x1 - box.x0 < 1 && box.y1 - box.y0 < 1) box = { x0: 0, y0: 0, x1: 200, y1: 200 };
  S.cam = fit(box, S.view, 64); viewChanged();
}
const viewChanged = () => { store.set('view', { page: S.page, cam: S.cam }); draw(); };

// ───────── pointers
const pts = new Map(); let pinch = null, press = null;
const local = (el, e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const canvasPt = (e) => local(cv, e);
const snapPos = (v, e) => (S.doc.grid.snap && !(e && e.altKey) ? snapTo(v, S.doc.grid.size) : v);
const inRuler = (axis, e) => { const r = (axis === 'x' ? rx : ry).getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
const tolMm = (e) => touchTol(e) / S.cam.z;
// Point snapping while drawing: corners, middles and centres of boxes and the points of paths come first, then the grid. Alt is free.
let snapCache = null;
function snapPt(w, e, skip = null) {
  S.snapMark = null; if (e && e.altKey) return [w[0], w[1]];
  if (!snapCache) { snapCache = []; for (const { node } of walk(page().nodes)) if (node.type !== 'group' && node.id !== skip && visibleNode(node)) snapCache.push(...snapPointsOf(node, boxOf(node))); }
  const q = nearestPoint(snapCache, w, 8 / S.cam.z); if (q) { S.snapMark = q; return [q[0], q[1]]; }
  return [snapPos(w[0], e), snapPos(w[1], e)];
}

for (const [el, axis] of [[rx, 'y'], [ry, 'x']]) { // the top ruler gives a horizontal guide (y), the left one a vertical guide (x)
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); closeGuide(); S.drag = { kind: 'guide', axis, pos: null, from: el, id: null }; });
  el.addEventListener('pointermove', (e) => { if (!S.drag || S.drag.from !== el) return; const w = toWorld(S.cam, canvasPt(e)); S.drag.pos = snapPos(axis === 'x' ? w[0] : w[1], e); S.cursor = canvasPt(e); draw(); });
  el.addEventListener('pointerup', (e) => {
    const d = S.drag; S.drag = null; if (!d || d.from !== el) return; const sp = canvasPt(e);
    if (d.pos != null && sp[0] >= 0 && sp[1] >= 0 && Math.abs(d.pos) <= LIMIT) {
      const w = toWorld(S.cam, sp), one = selNodes().length === 1 && selNodes()[0].type === 'frame' ? selNodes()[0] : null; // with one frame picked, a guide dropped on it belongs to it
      const frame = one && w[0] >= one.x && w[0] <= one.x + one.w && w[1] >= one.y && w[1] <= one.y + one.h ? one.id : undefined;
      change([{ op: 'add_guide', page: S.page, axis, pos: d.pos, frame }], { quiet: true }); blip(880);
    }
    draw();
  });
  el.addEventListener('pointercancel', () => { S.drag = null; draw(); });
}

cv.addEventListener('contextmenu', (e) => { e.preventDefault(); const p = canvasPt(e), w = toWorld(S.cam, p), n = hitTest(page(), w, { scope: S.scope, tol: tolMm(e), labels }); if (n && !S.sel.has(n.id)) { S.sel = new Set([n.id]); paintChrome(); draw(); } else if (!n && S.sel.size) { S.sel.clear(); paintChrome(); draw(); } cursorMenu([e.clientX, e.clientY]); });
cv.addEventListener('pointerdown', (e) => {
  e.preventDefault(); const fe = document.activeElement; if (fe && fe !== document.body && fe.blur) fe.blur(); // a tap on the canvas finishes typing anywhere, and no mouse events follow a touch
  cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { at: canvasPt(e), t: performance.now(), moved: false }); closeMenus();
  if (pts.size >= 2) { // two fingers pinch and pan; a tap with two or three fingers undoes or redoes
    S.preview = null; S.drag = null; clearTimeout(press);
    const [a, b] = [...pts.values()].map((q) => q.at); pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam: S.cam, fingers: pts.size, t: performance.now(), moved: false }; return;
  }
  if (e.button === 1 || (e.button === 0 && (S.space || S.tool === 'hand'))) { S.drag = { kind: 'pan', last: canvasPt(e), at: canvasPt(e), moved: false }; cv.style.cursor = 'grabbing'; return; }
  if (e.button !== 0) return;
  const p = canvasPt(e), w = toWorld(S.cam, p), tol = touchTol(e);
  if (e.pointerType === 'touch' && S.tool === 'select') press = setTimeout(() => { if (S.drag && !S.drag.moved) { const n = hitTest(page(), w, { scope: S.scope, tol: tolMm(e), labels }); if (n && !S.sel.has(n.id)) S.sel = new Set([n.id]); S.preview = null; S.drag = null; paintChrome(); draw(); cursorMenu([e.clientX, e.clientY]); } }, 550); // press and hold: the menu at the finger
  if (S.edit && editDown(e, p, w, tol)) return;
  snapCache = null;
  if (['frame', 'rect', 'ellipse'].includes(S.tool)) { const s = snapPt(w, e); S.drag = { kind: 'draw', shape: S.tool, start: s, box: null, at: p, moved: false }; return; }
  if (S.tool === 'line') { S.drag = { kind: 'line', start: snapPt(w, e), end: null, at: p, moved: false }; return; }
  if (S.tool === 'pencil') { S.drag = { kind: 'pencil', pts: [w], last: p, at: p, moved: false }; return; }
  if (S.tool === 'pen') { penDown(e, p, w, tol); return; }
  if (S.tool === 'trim') { const n = hitTest(page(), w, { scope: S.scope, tol: tolMm(e) }); if (n && n.type === 'path' && !isLocked(page(), n.id)) { if (change([{ op: 'trim', page: S.page, id: n.id, at: w }], { quiet: true })) blip(500); } else note('Tap the part of a line or path to cut away, where something crosses it.'); S.drag = { kind: 'none', at: p, moved: false }; return; }
  if (S.tool === 'text') { S.drag = { kind: 'textplace', at: p, w0: snapPt(w, e), moved: false }; return; }
  if (S.tool === 'dim') { dimTap(w, tolMm(e), e); S.drag = { kind: 'none', at: p, moved: false }; return; }
  { const hit = dimHits.find((q) => p[0] >= q.box.x0 - 4 && p[0] <= q.box.x1 + 4 && p[1] >= q.box.y0 - 4 && p[1] <= q.box.y1 + 4); if (hit) { const k = (page().constraints || []).find((c) => c.id === hit.id); S.drag = { kind: 'dimlabel', id: hit.id, at: p, w0: w, moved: false, off0: (k && k.dim && k.dim.off) || 0 }; return; } }
  // the selection's handles first, then guides, then layers
  const nodes = selNodes();
  if (nodes.length && !nodes.some((n) => isLocked(page(), n.id))) {
    const b = sbox(selBox()); for (const hd of liveHandles(b)) { const [hx, hy] = handlePoint(b, hd); if (Math.abs(hx - p[0]) <= tol && Math.abs(hy - p[1]) <= tol) { S.drag = { kind: 'resize', handle: hd, start: selBox(), at: p, moved: false }; return; } }
    if (S.sizeLabel && p[0] >= S.sizeLabel.x0 && p[0] <= S.sizeLabel.x1 && p[1] >= S.sizeLabel.y0 && p[1] <= S.sizeLabel.y1 && nodes.length === 1) { S.drag = { kind: 'sizelabel', at: p, moved: false }; return; }
  }
  const g = guideAt(S.cam, page().guides.filter((q) => !q.frame || (find(page(), q.frame) && !isHidden(page(), q.frame))), p, e.pointerType === 'touch' ? 10 : 4);
  if (g && !e.shiftKey) { if (!g.locked) S.drag = { kind: 'gmove', id: g.id, axis: g.axis, start: g.pos, pos: g.pos, at: p, moved: false }; else S.drag = { kind: 'gpick', id: g.id, at: p, moved: false }; return; }
  const n = hitTest(page(), w, { scope: S.scope, tol: tolMm(e) / 2, labels });
  if (n) {
    if (e.shiftKey) { if (S.sel.has(n.id)) S.sel.delete(n.id); else S.sel.add(n.id); paintChrome(); draw(); S.drag = { kind: 'none', at: p, moved: false }; return; }
    if (!S.sel.has(n.id)) { S.sel = new Set([n.id]); paintChrome(); }
    S.drag = { kind: 'move', at: p, w0: w, moved: false, start: selBox(), node: n.id }; draw(); return;
  }
  if (e.pointerType === 'touch') { S.drag = { kind: 'pan', last: p, at: p, moved: false, clear: true }; return; } // on a phone an empty drag pans; a tap clears
  S.drag = { kind: 'marquee', at: p, w0: w, box: { x0: w[0], y0: w[1], x1: w[0], y1: w[1] }, add: e.shiftKey ? new Set(S.sel) : new Set(), moved: false };
});
cv.addEventListener('pointermove', (e) => {
  const p = canvasPt(e); S.cursor = p; const rec = pts.get(e.pointerId); if (rec) { rec.at = p; if (Math.hypot(p[0] - (rec.start || (rec.start = p))[0], p[1] - rec.start[1]) > 8) rec.moved = true; }
  if (pinch && pts.size >= 2) { const [a, b] = [...pts.values()].map((q) => q.at), d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (Math.abs(d - pinch.d) > 8 || Math.hypot(m[0] - pinch.m[0], m[1] - pinch.m[1]) > 8) pinch.moved = true; let c = zoomAt(pinch.cam, d / Math.max(pinch.d, 1), pinch.m); c = pan(c, m[0] - pinch.m[0], m[1] - pinch.m[1]); S.cam = c; viewChanged(); return; }
  const d = S.drag;
  if (!d) { // hover
    const w = toWorld(S.cam, p), g = guideAt(S.cam, page().guides, p), n = g ? null : hitTest(page(), w, { scope: S.scope, labels });
    S.hover = g ? g.id : null; S.hoverNode = n ? n.id : null; S.measuring = e.altKey; S.dimHover = S.tool === 'dim' ? pickTarget(w, (e.pointerType === 'touch' ? 14 : 6) / S.cam.z) : null;
    let cur = S.tool === 'hand' || S.space ? 'grab' : S.tool === 'text' ? 'text' : S.tool !== 'select' ? 'crosshair' : g ? (g.locked ? 'not-allowed' : g.axis === 'x' ? 'col-resize' : 'row-resize') : '';
    if (!cur && S.sel.size && !selNodes().some((q) => isLocked(page(), q.id))) { const b = sbox(selBox()); for (const hd of liveHandles(b)) { const [hx, hy] = handlePoint(b, hd); if (Math.abs(hx - p[0]) <= 6 && Math.abs(hy - p[1]) <= 6) cur = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' }[hd]; } }
    cv.style.cursor = cur; draw(); return;
  }
  if (Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) > (e.pointerType === 'touch' ? 6 : 3)) { if (!d.moved) clearTimeout(press); d.moved = true; }
  if (!d.moved) return;
  const w = toWorld(S.cam, p);
  if (d.kind === 'pan') { S.cam = pan(S.cam, p[0] - d.last[0], p[1] - d.last[1]); d.last = p; viewChanged(); }
  else if (d.kind === 'gmove') { d.pos = snapPos(d.axis === 'x' ? w[0] : w[1], e); d.off = inRuler(d.axis === 'x' ? 'y' : 'x', e) || p[d.axis === 'x' ? 0 : 1] < 0; preview([{ op: 'move_guide', id: d.id, pos: d.pos }]); draw(); }
  else if (d.kind === 'dimlabel') { const off = dimOffsetAt(d, w); if (off !== null) { d.off = off; preview([{ op: 'set_constraint', page: S.page, id: d.id, off }]); } draw(); }
  else if (d.kind === 'move') {
    let dx = w[0] - d.w0[0], dy = w[1] - d.w0[1]; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } // Shift keeps the move straight
    const sel = new Set([...S.sel].flatMap((id) => [...walk([find(page(), id).node])].map(({ node }) => node.id)));
    const others = [...walk(scopeList(page(), S.scope))].filter(({ node, depth }) => depth === 0 && !sel.has(node.id) && visibleNode(node)).map(({ node }) => boxOf(node)).filter((b) => !isEmpty(b));
    const s = e.altKey ? { dx: 0, dy: 0, lines: [], gaps: [] } : smartSnap(shift(d.start, dx, dy), others, { tol: 6 / S.cam.z, guides: page().guides.filter((g) => !g.frame), grid: S.doc.grid.snap ? S.doc.grid.size : 0 });
    d.dx = dx + s.dx; d.dy = dy + s.dy; S.snapLines = s.lines; S.gaps = s.gaps; preview([{ op: 'move_nodes', page: S.page, ids: [...S.sel], dx: d.dx, dy: d.dy }]); $('#selrow').hidden = true; draw();
  } else if (d.kind === 'resize') {
    let nb = resize(d.start, d.handle, w, { ratio: e.shiftKey, centre: e.altKey, min: 1 / S.cam.z });
    if (S.doc.grid.snap && !e.altKey) { const g = S.doc.grid.size, k = d.handle; if (k.includes('w')) nb.x0 = snapTo(nb.x0, g); if (k.includes('e')) nb.x1 = snapTo(nb.x1, g); if (k.includes('n')) nb.y0 = snapTo(nb.y0, g); if (k.includes('s')) nb.y1 = snapTo(nb.y1, g); if (nb.x1 <= nb.x0 || nb.y1 <= nb.y0) nb = resize(d.start, d.handle, w, { ratio: e.shiftKey, min: 1 / S.cam.z }); }
    d.box = nb; preview(boxOps(d.start, nb)); $('#selrow').hidden = true; draw();
  } else if (d.kind === 'marquee') {
    d.box = { x0: Math.min(d.w0[0], w[0]), y0: Math.min(d.w0[1], w[1]), x1: Math.max(d.w0[0], w[0]), y1: Math.max(d.w0[1], w[1]) };
    S.sel = new Set([...d.add, ...marquee(page(), d.box, S.scope).map((n) => n.id)]); paintRow(); draw();
  } else if (d.kind === 'draw') {
    let a = d.start, b = snapPt(w, e); if (e.shiftKey) { const s = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); b = [a[0] + Math.sign(b[0] - a[0] || 1) * s, a[1] + Math.sign(b[1] - a[1] || 1) * s]; }
    d.box = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) }; draw();
  } else if (d.kind === 'line') { d.end = e.shiftKey ? angleSnap(d.start, w) : snapPt(w, e); draw(); }
  else if (d.kind === 'pencil') { if (Math.hypot(p[0] - d.last[0], p[1] - d.last[1]) >= 1.5) { d.pts.push(w); d.last = p; draw(); } }
  else if (d.kind === 'pen') { const a = S.pen.anchors.at(-1); a.ox = w[0]; a.oy = w[1]; a.ix = 2 * a.x - w[0]; a.iy = 2 * a.y - w[1]; draw(); }
  else if (d.kind === 'anchor' || d.kind === 'handle') { preview([{ op: 'set_path', page: S.page, id: S.edit, anchors: editAnchors(d, w, e), closed: find(S.doc.pages.find((q) => q.id === S.page), S.edit).node.closed }]); draw(); }
});
/** Snap a line's end to the nearest 45 degrees (Shift). */
function angleSnap(a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], r = Math.hypot(dx, dy), t = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4); return [a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]; }

// ───────── making shapes
/** The style a new shape of this kind starts with: the last one the person gave that kind, on this device, or the default. */
const styleFor = (kind) => ({ ...DEFAULT_STYLE[kind], ...(S.styles[kind] || {}) });
function learnStyle(n) { // remember how this person styles each kind of shape, so the next one starts that way
  if (!KINDS.includes(n.type)) return; const keep = { fill: n.fill, stroke: n.stroke }; if (n.type === 'text') Object.assign(keep, { size: n.size, font: n.font, weight: n.weight, align: n.align }); if (n.type === 'rect' && n.radius) keep.radius = n.radius;
  S.styles = { ...S.styles, [n.type]: keep }; store.set('styles', S.styles);
}
const parentAt = (pt) => { const f = frameAt(page(), pt); return f && !isLocked(page(), f.id) && !isHidden(page(), f.id) ? f.id : undefined; };
function made(r) { if (!r) return; const op = r.steps[0].op; S.sel = new Set([op.id]); blip(900); note(r.log[0] + '.', true); toolDone(); paintChrome(); }
/** A rectangle or an ellipse from a dragged box, or, for a tap, the size this person last used for that shape (40 mm to start). */
function addShape(kind, box, at) {
  const sz = S.sizes[kind] || { w: 40, h: 40 }, b = box || { x0: at[0], y0: at[1], x1: at[0] + sz.w, y1: at[1] + sz.h }, st = styleFor(kind);
  if (box) { S.sizes = { ...S.sizes, [kind]: { w: b.x1 - b.x0, h: b.y1 - b.y0 } }; store.set('sizes', S.sizes); }
  made(change([{ op: 'add_shape', page: S.page, kind, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, fill: st.fill, stroke: st.stroke, radius: kind === 'rect' ? st.radius : undefined, parent: parentAt([b.x0, b.y0]) }], { quiet: true }));
}
function addPath(anchors, closed, at) { const st = styleFor('path'); made(change([{ op: 'add_shape', page: S.page, kind: 'path', anchors, closed, fill: closed ? st.fill : null, stroke: st.stroke || DEFAULT_STYLE.path.stroke, parent: parentAt(at) }], { quiet: true })); }
// The pen: a tap adds a corner, a drag pulls out a curve; tap the first point to close, the last point, Enter or Esc to finish.
function penDown(e, p, w, tol) {
  if (!S.pen) S.pen = { anchors: [] }; const a = S.pen.anchors, near = (q) => { const s = toScreen(S.cam, [q.x, q.y]); return Math.hypot(s[0] - p[0], s[1] - p[1]) <= tol; };
  if (a.length > 2 && near(a[0])) { finishPen(true); return; }
  if (a.length >= 2 && near(a.at(-1))) { finishPen(false); return; }
  let q = snapPt(w, e); if (e.shiftKey && a.length) q = angleSnap([a.at(-1).x, a.at(-1).y], w);
  a.push({ x: q[0], y: q[1] }); S.drag = { kind: 'pen', at: p, moved: false }; draw();
}
function finishPen(closed) {
  const a = S.pen ? S.pen.anchors : []; S.pen = null;
  if (a.length >= 2) addPath(a.map((q) => ({ ...q })), closed, [a[0].x, a[0].y]); else draw();
}
// Editing a path's points: drag a point or a handle; a picked point goes with Delete. Esc, or a tap away from the path, finishes.
function editDown(e, p, w, tol) {
  const f = find(page(), S.edit); if (!f || f.node.type !== 'path' || isLocked(page(), S.edit)) { S.edit = null; return false; }
  const near = (x, y) => { const s = toScreen(S.cam, [x, y]); return Math.hypot(s[0] - p[0], s[1] - p[1]) <= tol; };
  for (const [i, a] of f.node.anchors.entries()) for (const side of ['i', 'o']) if (a[side + 'x'] !== undefined && near(a[side + 'x'], a[side + 'y'])) { S.drag = { kind: 'handle', i, side, at: p, moved: false }; return true; }
  for (const [i, a] of f.node.anchors.entries()) if (near(a.x, a.y)) { S.anchor = i; S.drag = { kind: 'anchor', i, w0: w, at: p, moved: false }; paintRow(); draw(); return true; }
  if (hitTest(page(), w, { scope: S.scope, tol: tolMm(e) })?.id === S.edit) { S.drag = { kind: 'none', at: p, moved: false }; return true; }
  S.edit = null; S.anchor = null; paintChrome(); return false;
}
/** The edited path's points with the dragged point (its handles go with it) or handle (the other handle mirrors it, unless Alt) moved to `w`. */
function editAnchors(d, w, e) {
  const n = find(S.doc.pages.find((q) => q.id === S.page), S.edit).node, list = n.anchors.map((a) => ({ ...a })), a = list[d.i];
  if (d.kind === 'anchor') { const [x, y] = snapPt(w, e, S.edit), dx = x - a.x, dy = y - a.y; a.x = x; a.y = y; if (a.ix !== undefined) { a.ix += dx; a.iy += dy; } if (a.ox !== undefined) { a.ox += dx; a.oy += dy; } }
  else { const o = d.side === 'i' ? 'o' : 'i'; a[d.side + 'x'] = w[0]; a[d.side + 'y'] = w[1]; if (!e.altKey && a[o + 'x'] !== undefined) { const len = Math.hypot(a[o + 'x'] - a.x, a[o + 'y'] - a.y), dl = Math.hypot(w[0] - a.x, w[1] - a.y) || 1; a[o + 'x'] = a.x - ((w[0] - a.x) / dl) * len; a[o + 'y'] = a.y - ((w[1] - a.y) / dl) * len; } }
  return list;
}
function removeAnchor() {
  const n = find(page(), S.edit)?.node; if (!n || S.anchor === null) return;
  if (n.anchors.length <= 2) { note('A path keeps at least two points. Delete the path to remove it.'); return; }
  change([{ op: 'set_path', page: S.page, id: n.id, anchors: n.anchors.filter((_, i) => i !== S.anchor), closed: n.closed && n.anchors.length > 3 }], { quiet: true }); S.anchor = null;
}
function startEdit(id) {
  const n = find(page(), id)?.node; if (!n || isLocked(page(), id)) return;
  if (n.type === 'text') { openText(id); return; }
  if (n.type === 'path') { S.edit = id; S.anchor = null; S.sel = new Set([id]); note('Drag a point or a handle. Delete removes the picked point; Esc finishes.'); paintChrome(); draw(); }
}
// Text: typed straight onto the canvas in a box laid over it; it becomes a layer, or changes one, when you finish.
function openText(id, at) {
  const ted = $('#ted'), n = id ? find(page(), id).node : { ...styleFor('text'), fill: styleFor('text').fill, size: styleFor('text').size || 12 * PT, font: styleFor('text').font || 'sans', weight: styleFor('text').weight || 400, align: 'left', x: at[0], y: at[1], text: '' };
  S.editingText = id || 'new'; S.textAt = { id, n }; const [sx, sy] = toScreen(S.cam, [n.x, n.y]), r = cv.getBoundingClientRect(), px = n.size * S.cam.z;
  Object.assign(ted.style, { left: r.left + sx + 'px', top: r.top + sy + 'px', font: cssFont(n, px), lineHeight: String(LINE_HEIGHT), color: rgba(n.fill.color, n.fill.opacity), textAlign: n.align });
  ted.value = n.text; ted.hidden = false; sizeText(); ted.focus(); ted.select(); draw();
}
function sizeText() { const ted = $('#ted'), n = S.textAt.n, px = n.size * S.cam.z, t = textBox(ted.value || ' ', n.size, measureMm(n)); ted.style.width = Math.max(24, t.w * S.cam.z + px) + 'px'; ted.style.height = t.lines.length * LINE_HEIGHT * px + 4 + 'px'; }
function closeText() {
  const ted = $('#ted'); if (ted.hidden || !S.textAt) return; const { id, n } = S.textAt, v = ted.value.replace(/\s+$/, ''); ted.hidden = true; S.editingText = null; S.textAt = null;
  if (!v.trim()) { if (id) change([{ op: 'remove_nodes', page: S.page, ids: [id] }]); draw(); return; } // emptied text goes, as in Figma
  const t = textBox(v, n.size, measureMm(n));
  if (id) { if (v !== n.text) change([{ op: 'set_text', page: S.page, id, text: v, w: t.w, h: t.h }], { quiet: true }); draw(); return; }
  made(change([{ op: 'add_shape', page: S.page, kind: 'text', x: n.x, y: n.y, w: t.w, h: t.h, text: v, size: n.size, font: n.font, weight: n.weight, align: n.align, fill: n.fill, parent: parentAt([n.x, n.y]) }], { quiet: true }));
}

/** The set_box steps that take the selection from box `b` to box `nb`, each layer keeping its place and share of the whole. */
function boxOps(b, nb) {
  const sx = (nb.x1 - nb.x0) / Math.max(b.x1 - b.x0, 1e-12), sy = (nb.y1 - nb.y0) / Math.max(b.y1 - b.y0, 1e-12);
  return [...S.sel].map((id) => find(S.doc.pages.find((p) => p.id === S.page), id)).filter(Boolean).map(({ node }) => { const o = boxOf(node); return { op: 'set_box', page: S.page, id: node.id, x: nb.x0 + (o.x0 - b.x0) * sx, y: nb.y0 + (o.y0 - b.y0) * sy, w: (o.x1 - o.x0) * sx, h: (o.y1 - o.y0) * sy }; });
}
let lastTap = { t: 0, id: null };
function endPointer(e) {
  const rec = pts.get(e.pointerId); pts.delete(e.pointerId); clearTimeout(press);
  if (pinch) { if (!pts.size) { if (!pinch.moved && performance.now() - pinch.t < 350) { if (pinch.fingers === 2) undo(); else if (pinch.fingers >= 3) redo(); } pinch = null; } return; }
  const d = S.drag; S.drag = null; S.snapLines = []; S.gaps = []; S.snapMark = null; snapCache = null; if (!d) return;
  cv.style.cursor = S.tool === 'hand' ? 'grab' : S.tool === 'text' ? 'text' : S.tool === 'select' ? '' : 'crosshair';
  const p = canvasPt(e), w = toWorld(S.cam, p);
  if (d.kind === 'gmove') {
    S.preview = null;
    if (d.moved && d.off) { change([{ op: 'remove_guide', id: d.id }], { quiet: true }); blip(300); note('Guide removed.', true); }
    else if (d.moved && d.pos !== d.start) { change([{ op: 'move_guide', id: d.id, pos: d.pos }], { quiet: true }); blip(820); }
    else tapGuide(d.id, d.at);
  } else if (d.kind === 'gpick') tapGuide(d.id, d.at);
  else if (d.kind === 'move') {
    S.preview = null;
    if (d.moved && (d.dx || d.dy)) { change([{ op: 'move_nodes', page: S.page, ids: [...S.sel], dx: d.dx, dy: d.dy }], { quiet: true }); blip(820); }
    else if (!d.moved) tapNode(d.node, d.at, e);
  } else if (d.kind === 'resize') {
    S.preview = null;
    if (d.moved && d.box) { change(boxOps(d.start, d.box), { quiet: true }); blip(820); }
  } else if (d.kind === 'sizelabel') { if (!d.moved) openBox('w'); }
  else if (d.kind === 'dimlabel') { S.preview = null; if (d.moved && d.off !== undefined) change([{ op: 'set_constraint', page: S.page, id: d.id, off: d.off }], { quiet: true }); else { const r = cv.getBoundingClientRect(); openDim(d.id, [d.at[0] + r.left, d.at[1] + r.top]); } }
  else if (d.kind === 'marquee') { if (!d.moved) { if (S.sel.size || S.scope) { if (!S.sel.size && S.scope) S.scope = null; S.sel.clear(); closeBoxCard(); } } paintChrome(); }
  else if (d.kind === 'pan') { if (!d.moved && d.clear) { S.sel.clear(); closeBoxCard(); paintChrome(); } }
  else if (d.kind === 'draw') {
    let b = d.box; const tapped = !d.moved || !b || b.x1 - b.x0 < 1 / S.cam.z * 4 || b.y1 - b.y0 < 1 / S.cam.z * 4, ls = lastSize();
    if (tapped) b = { x0: d.start[0], y0: d.start[1], x1: d.start[0] + ls.w, y1: d.start[1] + ls.h };
    const parent = frameAt(page(), [b.x0, b.y0]);
    if (d.shape !== 'frame') addShape(d.shape, tapped ? null : b, d.start);
    else { const r = change([{ op: 'add_frame', page: S.page, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, preset: tapped && ls.id ? ls.id : undefined, parent: parent && !isLocked(page(), parent.id) ? parent.id : undefined }], { quiet: true });
      if (r) { const op = r.steps[0].op; remember(op.preset || { w: op.w, h: op.h }); S.sel = new Set([op.id]); blip(900); note(r.log[0] + '.', true); toolDone(); paintChrome(); } }
  } else if (d.kind === 'line') { if (d.moved && d.end && Math.hypot(d.end[0] - d.start[0], d.end[1] - d.start[1]) > 0) addPath([{ x: d.start[0], y: d.start[1] }, { x: d.end[0], y: d.end[1] }], false, d.start); }
  else if (d.kind === 'pencil') {
    if (d.pts.length > 2) { const a = d.pts[0], z = d.pts.at(-1), shut = d.pts.length > 8 && Math.hypot(a[0] - z[0], a[1] - z[1]) * S.cam.z < 10; addPath(smoothStroke(shut ? d.pts.slice(0, -1) : d.pts, 1.2 / S.cam.z, { closed: shut }), shut, a); }
  } else if (d.kind === 'anchor' || d.kind === 'handle') { S.preview = null; if (d.moved) { change([{ op: 'set_path', page: S.page, id: S.edit, anchors: editAnchors(d, w, e), closed: find(page(), S.edit).node.closed }], { quiet: true }); blip(820); } }
  else if (d.kind === 'textplace') { if (!d.moved) openText(null, d.w0); }
  draw(); paintRow();
}
function tapNode(id, at, e) { // a second tap on the same thing goes inside it
  const now = performance.now(), n = find(page(), id)?.node;
  if (lastTap.id === id && now - lastTap.t < 400 && n && (n.children || []).length) { S.scope = id; const w = toWorld(S.cam, at), k = hitTest(page(), w, { scope: id }); S.sel = new Set(k ? [k.id] : []); lastTap = { t: 0, id: null }; paintChrome(); draw(); blip(900); return; }
  if (lastTap.id === id && now - lastTap.t < 400 && n && ['path', 'text'].includes(n.type)) { lastTap = { t: 0, id: null }; startEdit(id); return; }
  lastTap = { t: now, id }; if (!(e && e.shiftKey)) S.sel = new Set([id]); paintChrome();
}
function tapGuide(id, at) { const now = performance.now(), r = cv.getBoundingClientRect(), sp = [at[0] + r.left, at[1] + r.top]; if (lastTap.id === id && now - lastTap.t < 400) { openGuide(id, sp); lastTap = { t: 0, id: null }; return; } lastTap = { t: now, id }; }
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); pinch = null; S.preview = null; S.drag = null; S.snapLines = []; S.gaps = []; draw(); });
cv.addEventListener('pointerleave', () => { S.cursor = null; S.hover = null; S.hoverNode = null; draw(); });
cv.addEventListener('dblclick', (e) => { const g = guideAt(S.cam, page().guides, canvasPt(e)); if (g) openGuide(g.id, [e.clientX, e.clientY]); });
cv.addEventListener('wheel', (e) => {
  e.preventDefault(); const p = canvasPt(e), k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  if (e.ctrlKey || e.metaKey) S.cam = zoomAt(S.cam, Math.exp(-e.deltaY * k * 0.0025), p);
  else S.cam = pan(S.cam, -(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k);
  viewChanged();
}, { passive: false });
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault());

// ───────── buttons, fields and keys
const closeBoxCard = () => { if ($('#boxcard').contains(document.activeElement)) document.activeElement.blur(); $('#boxcard').hidden = true; };
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-action]'); if (act) { closeMenus(); if (act.dataset.action === 'more') { const r = act.getBoundingClientRect(); cursorMenu([r.left, r.bottom + 6]); } else runAction(act.dataset.action); return; }
  const tg = e.target.closest('[data-tag]'); if (tg) { closeMenus(); change([{ op: 'tag_nodes', page: S.page, ids: [...S.sel], tag: tg.dataset.tag || null }], { quiet: true }); return; }
  const tl = e.target.closest('[data-tool]'); if (tl) { setTool(tl.dataset.tool); blip(700); return; }
  const b = e.target.closest('[data-act]'); if (!b) { if (!e.target.closest('.menu') && performance.now() - S.menuAt > 400) closeMenus(); return; }
  const a = b.dataset.act;
  if (a === 'undo') undo(); else if (a === 'redo') redo();
  else if (a === 'theme') { const light = !document.body.classList.contains('light'); document.body.classList.toggle('light', light); store.set('theme', light ? 'light' : 'dark'); readColours(); draw(); blip(600); }
  else if (a === 'settings') { $('#sheet').hidden = !$('#sheet').hidden; paintChrome(); blip(740); }
  else if (a === 'zoommenu') { if ($('#zmenu')) closeMenus(); else zoomMenu(); }
  else if (a === 'grid') change([{ op: 'set_grid', show: !S.doc.grid.show }], { quiet: true });
  else if (a === 'snap') change([{ op: 'set_grid', snap: !S.doc.grid.snap }], { quiet: true });
  else if (a === 'addpage') { const r = change([{ op: 'add_page', after: S.page }]); if (r) { S.page = r.steps[0].op.id; S.sel.clear(); S.scope = null; paintChrome(); zoomFit(); } }
  else if (a === 'clearguides') change([{ op: 'clear_guides', page: S.page }]);
  else if (a === 'sound') { S.sound = !S.sound; store.set('sound', S.sound); paintChrome(); blip(880); }
  else if (a === 'tip') { const t = $('#' + (b.dataset.for || 'tip-guides')); t.hidden = !t.hidden; b.setAttribute('aria-expanded', String(!t.hidden)); }
  else if (a === 'gp-set') setGuideFromField();
  else if (a === 'gp-lock') { const g = page().guides.find((q) => q.id === S.guide); if (g) change([{ op: g.locked ? 'unlock_guide' : 'lock_guide', id: g.id }], { quiet: true }); blip(g && g.locked ? 500 : 300); }
  else if (a === 'gp-del') { if (S.guide) { change([{ op: 'remove_guide', id: S.guide }]); closeGuide(); } }
  else if (a === 'gp-close') closeGuide();
  else if (a === 'layers') runAction('layers');
  else if (a === 'leave') { S.scope = null; S.sel.clear(); paintChrome(); draw(); }
  else if (a === 'bx-close') closeBoxCard();
  else if (a === 'bx-fill') { const n = selNodes()[0]; if (n) restyle([{ op: 'set_style', fill: n.fill ? null : (styleFor(n.type === 'frame' ? 'rect' : n.type).fill || DEFAULT_STYLE.rect.fill) }]); }
  else if (a === 'bx-stroke') { const n = selNodes()[0]; if (n) restyle([{ op: 'set_style', stroke: n.stroke ? null : (styleFor(n.type).stroke || DEFAULT_STYLE.path.stroke) }]); }
  else if (a === 'bx-bold') styleField('bold');
  else if (a === 'bx-offset') runOffset();
  else if (a === 'bx-fillet') runFillet();
  else if (a === 'keys-close') $('#keys').hidden = true;
  else if (a === 'files') toggleFiles();
  else if (a === 'params') toggleParams();
  else if (a === 'ask') toggleAsk();
  else if (a === 'ask-go') askNow();
  else if (a === 'ask-stop') { if (asking) asking.abort(); }
  else if (a === 'ai-test') testAI();
  else if (a === 'p-add') addParam();
  else if (a === 'p-del') { if (change([{ op: 'remove_param', name: b.dataset.name }], { quiet: true })) { paintParams(); blip(500); } }
  else if (a === 'dp-set') setDimFromField();
  else if (a === 'dp-ref') { const k = dimSelected(); if (k) change([{ op: 'set_constraint', page: S.page, id: k.id, driving: k.driving === false }], { quiet: true }); paintDim(); }
  else if (a === 'dp-del') { if (S.dimSel) change([{ op: 'remove_constraints', page: S.page, ids: [S.dimSel] }]); closeDim(); }
  else if (a === 'dp-close') closeDim();
  else if (a === 'bx-conrm') change([{ op: 'remove_constraints', page: S.page, ids: [b.dataset.id] }]);
  else if (a === 'f-new') { replaceDoc(newDoc(), 'New drawing'); toggleFiles(false); }
  else if (a === 'f-open') $('#fpick').click();
  else if (a === 'f-save') saveCopy();
  else if (a.startsWith('x-')) exportNow(a.slice(2));
  else if (a === 'f-tap') { const go = tapWaiting; tapWaiting = null; $('#fsave').hidden = true; if (go) go(); }
  else if (a === 'f-install') installNow();
  else if (a === 'f-update') offline.applyUpdate();
});
$('#page').addEventListener('change', (e) => { S.page = e.target.value; S.sel.clear(); S.scope = null; S.solo = null; closeGuide(); viewChanged(); paintChrome(); });
for (const id of ['#units', '#units2']) $(id).addEventListener('change', (e) => change([{ op: 'set_units', units: e.target.value }]));
for (const id of ['#gsize', '#gsize2']) {
  const f = $(id), commit = () => { const r = parseLength(f.value, unit()); if (r.error || !(r.mm > 0)) { f.classList.add('bad'); f.title = r.error || 'The grid size has to be more than zero.'; note(f.title); return; } f.classList.remove('bad'); if (Math.abs(r.mm - S.doc.grid.size) > 1e-12) change([{ op: 'set_grid', size: r.mm }]); else paintChrome(); };
  f.addEventListener('change', commit); f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); f.blur(); } if (e.key === 'Escape') { f.blur(); paintChrome(); } });
}
$('#gevery').addEventListener('change', (e) => { const n = Number(e.target.value); if (!Number.isInteger(n)) { note('Type a whole number of cells.'); paintChrome(); return; } change([{ op: 'set_grid', every: n }]); });
$('#gp-pos').addEventListener('keydown', (e) => { if (e.key === 'Enter') setGuideFromField(); if (e.key === 'Escape') closeGuide(); });
for (const k of ['x', 'y', 'w', 'h']) { const f = $('#bx-' + k); f.addEventListener('change', () => boxField(k)); f.addEventListener('keydown', (e) => { if (e.key === 'Enter') { boxField(k); f.select(); } if (e.key === 'Escape') closeBoxCard(); }); }
$('#bx-preset').addEventListener('change', (e) => { const n = selNodes()[0], p = PRESET[e.target.value]; if (!n || !p) return; if (change([{ op: 'set_box', page: S.page, id: n.id, x: n.x, y: n.y, w: p.w, h: p.h }], { quiet: true })) remember(p.id); });
for (const id of ['#bx-gkind', '#bx-gcount', '#bx-ggutter', '#bx-gmargin', '#bx-gsize']) $(id).addEventListener('change', gridFields);
for (const [id, w] of [['#bx-fill', 'fill'], ['#bx-fillop', 'fill'], ['#bx-stroke', 'stroke'], ['#bx-sw', 'stroke'], ['#bx-rad', 'radius'], ['#bx-tsize', 'text'], ['#bx-font', 'text'], ['#bx-align', 'text']]) { const f = $(id); f.addEventListener('change', () => styleField(w)); f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); if (e.key === 'Escape') closeBoxCard(); }); }
for (const [id, fn] of [['#bx-offby', runOffset], ['#bx-filr', runFillet]]) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } if (e.key === 'Escape') closeBoxCard(); });
for (const id of ['#bx-len', '#bx-ang']) { const f = $(id); f.addEventListener('change', lineField); f.addEventListener('keydown', (e) => { if (e.key === 'Enter') f.blur(); if (e.key === 'Escape') closeBoxCard(); }); }
$('#dp-val').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); setDimFromField(); } if (e.key === 'Escape') closeDim(); e.stopPropagation(); });
$('#pe-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') addParam(); e.stopPropagation(); }); $('#pn-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#pe-new').focus(); e.stopPropagation(); });
$('#plist').addEventListener('change', (e) => { const f = e.target.closest('[data-param]'); if (!f) return; const v = f.value.trim(), q = (S.doc.params || []).find((x) => x.name === f.dataset.param); if (!q || v === q.expr) return; if (!change([{ op: 'set_param', name: q.name, expr: v }], { quiet: true })) { f.classList.add('bad'); } else blip(880); paintParams(); });
$('#plist').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-param]')) e.target.blur(); e.stopPropagation(); });
$('#askin').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); askNow(); } if (e.key === 'Escape') { e.preventDefault(); if (asking) asking.abort(); else toggleAsk(false); } e.stopPropagation(); });
for (const id of ['#ai-prov', '#ai-key', '#ai-model', '#ai-base']) $(id).addEventListener('change', saveAI);
for (const id of ['#ai-key', '#ai-model', '#ai-base']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(id).blur(); e.stopPropagation(); });
$('#ted').addEventListener('input', sizeText);
$('#ted').addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); $('#ted').blur(); } e.stopPropagation(); });
$('#ted').addEventListener('blur', closeText);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Alt') { S.measuring = true; draw(); }
  if (e.target.matches('input,select,textarea')) return;
  if (S.pen && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); finishPen(false); return; }
  if (S.edit && e.key === 'Escape') { S.edit = null; S.anchor = null; paintChrome(); draw(); return; }
  if (S.edit && S.anchor !== null && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); removeAnchor(); return; }
  if (e.key === ' ' && !e.repeat) { S.space = true; cv.style.cursor = 'grab'; e.preventDefault(); return; }
  const mod = e.ctrlKey || e.metaKey, k = e.key;
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (k.startsWith('Arrow') && S.sel.size) { // nudge: one step of the drawing unit, ten with Shift
    e.preventDefault(); const step = { mm: 1, cm: 1, in: 25.4 / 16, pt: UNITS.pt, px: UNITS.px }[unit()] * (e.shiftKey ? 10 : 1), dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
    change([{ op: 'move_nodes', page: S.page, ids: [...S.sel], dx, dy }], { quiet: true, merge: 'nudge:' + [...S.sel].join() }); return;
  }
  if ((k === 'Delete' || k === 'Backspace') && S.guide && !S.sel.size) { const g = page().guides.find((q) => q.id === S.guide); if (g && !g.locked) { change([{ op: 'remove_guide', id: g.id }]); closeGuide(); } else if (g) note('That guide is locked. Unlock it first.'); return; }
  if (k === 'Escape') { // the first Esc closes whatever is open on top; the next lets go of the selection, then leaves the group or frame
    const open = $('#cmenu') || $('#zmenu') || !$('#keys').hidden || !$('#sheet').hidden || !$('#files').hidden || !$('#dpop').hidden || !!S.dimPick || !$('#boxcard').hidden || !$('#gpop').hidden;
    closeMenus(); closeGuide(); closeBoxCard(); closeDim(); S.dimPick = null; $('#keys').hidden = true; $('#sheet').hidden = true; toggleFiles(false);
    if (open) { paintChrome(); draw(); return; }
    if (S.sel.size) S.sel.clear(); else if (S.scope) { const f = find(page(), S.scope); S.sel = new Set([S.scope]); S.scope = f && f.parent ? f.parent.id : null; } if (S.tool !== 'select') setTool('select'); paintChrome(); draw(); return; }
  if (!mod && (k === '+' || k === '=')) { zoomBy(1.5); return; }
  if (!mod && (k === '-' || k === '_')) { zoomBy(1 / 1.5); return; }
  const key = keyOf(e), a = ACTIONS.find((x) => x.key === key && x.when(ctx()));
  if (a) { e.preventDefault(); a.run(ctx()); blip(760); }
});
document.addEventListener('keyup', (e) => { if (e.key === 'Alt') { S.measuring = false; draw(); } if (e.key === ' ') { S.space = false; cv.style.cursor = S.tool === 'hand' ? 'grab' : ''; } });
addEventListener('blur', () => { S.space = false; S.measuring = false; });
new ResizeObserver(() => draw()).observe(document.body);
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (store.get('theme', null) === null) { document.body.classList.toggle('light', matchMedia('(prefers-color-scheme: light)').matches); readColours(); draw(); } });

// ───────── constraints, dimensions and parameters
let dimHits = []; // dimension labels and constraint marks on the screen, for picking
const GLYPH = { horizontal: 'H', vertical: 'V', parallel: '∥', perpendicular: '⊥', equal: '=', tangent: 'T', coincident: '•', fixed: 'F' };
const round2 = (v) => Math.round(v * 100) / 100;
const dimText = (k, v) => { const t0 = k.type === 'angle' ? `${round2(Math.abs(v))}°` : (k.type === 'radius' ? (k.diameter ? '⌀' : 'R') : '') + fmt(v), t = k.expr ? `${k.expr} = ${t0}` : t0; return k.driving === false ? `(${t})` : t; };
/** Constraint marks and dimensions, over the shapes. Hidden layers keep theirs hidden too. */
function drawConstraints() {
  dimHits = []; const pg = page(), cons = pg.constraints || [], c = S.cam;
  if (!cons.length && !S.dimPick && !S.dimHover) return;
  const geo = pageGeometry(pg), hotIds = new Set([...S.sel].flatMap((id) => { const f = find(pg, id); return f ? [...walk([f.node])].map(({ node }) => node.id) : []; }));
  cx.save(); screenOn(); cx.lineWidth = 1; cx.font = '10.5px ' + colours.mono; const count = new Map();
  const pill = (x, y, text, col, id, bold) => { const tw = cx.measureText(text).width + 10, b = { x0: x - tw / 2, y0: y - 9, x1: x + tw / 2, y1: y + 9 }; cx.fillStyle = colours.ground; cx.globalAlpha = 0.88; cx.beginPath(); cx.roundRect ? cx.roundRect(b.x0, b.y0, tw, 18, 6) : cx.rect(b.x0, b.y0, tw, 18); cx.fill(); cx.globalAlpha = 1; if (bold) { cx.strokeStyle = col; cx.stroke(); } cx.fillStyle = col; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(text, x, y + 0.5); cx.textAlign = 'start'; cx.textBaseline = 'alphabetic'; dimHits.push({ id, box: b }); };
  const markAt = (r) => { if (r in geo.points) return geo.points[r]; if (r in geo.lines) { const [a, b] = geo.lines[r].map((q) => geo.points[q]); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } const ci = geo.circles[r]; const ctr = geo.points[ci.c]; return [ctr[0], ctr[1] - ci.r]; };
  for (const k of cons) {
    if (!k.refs.every((r) => kindOfRef(geo, r)) || k.refs.every((r) => !visibleNode(find(pg, nodeOfRef(r)).node))) continue;
    const hot = k.refs.some((r) => hotIds.has(nodeOfRef(r))) || S.dimSel === k.id;
    if (DIM_TYPES.includes(k.type)) { drawDim(geo, k, hot, pill); continue; }
    const seen = new Set();
    for (const r of k.refs) { const nid = nodeOfRef(r); if (seen.has(nid)) continue; seen.add(nid); const [sx, sy] = toScreen(c, markAt(r)), key = `${Math.round(sx)},${Math.round(sy)}`, nth = count.get(key) || 0; count.set(key, nth + 1); pill(sx + 14 + nth * 22, sy - 12, GLYPH[k.type], hot ? colours.acc : `rgba(${colours.ink},0.5)`, k.id, false); }
  }
  for (const t of [S.dimPick, S.dimHover].filter(Boolean)) { // what the Dimension tool would take
    cx.strokeStyle = colours.acc; cx.lineWidth = t === S.dimPick ? 3 : 2;
    if (t.kind === 'point') { const [x, y] = toScreen(c, geo.points[t.ref] || [0, 0]); cx.beginPath(); cx.arc(x, y, 6, 0, Math.PI * 2); cx.stroke(); }
    else if (t.kind === 'line' && geo.lines[t.ref]) { const [a, b] = geo.lines[t.ref].map((q) => toScreen(c, geo.points[q])); cx.beginPath(); cx.moveTo(...a); cx.lineTo(...b); cx.stroke(); }
    else if (t.kind === 'circle' && geo.circles[t.ref]) { const ci = geo.circles[t.ref], [x, y] = toScreen(c, geo.points[ci.c]); cx.beginPath(); cx.arc(x, y, ci.r * c.z, 0, Math.PI * 2); cx.stroke(); }
  }
  cx.restore();
}
function drawDim(geo, k, hot, pill) {
  const lay = dimLayout(geo, k); if (!lay) return; const c = S.cam, sc = (q) => toScreen(c, q), col = k.driving === false ? `rgba(${colours.ink},0.55)` : hot ? colours.acc : `rgba(${colours.accRgb},0.75)`;
  cx.strokeStyle = col; cx.fillStyle = col; cx.lineWidth = 1; cx.setLineDash([]);
  const tick = (p, dir) => { const n = Math.hypot(...dir) || 1, u = [dir[0] / n, dir[1] / n], q = [u[0] + u[1], u[1] - u[0]]; cx.moveTo(p[0] - q[0] * 3.5, p[1] - q[1] * 3.5); cx.lineTo(p[0] + q[0] * 3.5, p[1] + q[1] * 3.5); };
  cx.beginPath();
  if (lay.kind === 'linear') {
    const [a, b, a2, b2] = [lay.a, lay.b, lay.a2, lay.b2].map(sc), ext = (p, q) => { const d = [q[0] - p[0], q[1] - p[1]], n = Math.hypot(...d); if (n < 3) return; const u = [d[0] / n, d[1] / n]; cx.moveTo(p[0] + u[0] * 3, p[1] + u[1] * 3); cx.lineTo(q[0] + u[0] * 5, q[1] + u[1] * 5); };
    ext(a, a2); ext(b, b2); cx.moveTo(...a2); cx.lineTo(...b2); tick(a2, [b2[0] - a2[0], b2[1] - a2[1]]); tick(b2, [b2[0] - a2[0], b2[1] - a2[1]]);
  } else if (lay.kind === 'radius') { const [s0, e0] = [lay.s, lay.e].map(sc); cx.moveTo(...s0); cx.lineTo(...e0); tick(e0, [e0[0] - s0[0], e0[1] - s0[1]]); if (k.diameter) tick(s0, [e0[0] - s0[0], e0[1] - s0[1]]); }
  else { const v = sc(lay.v); cx.arc(v[0], v[1], lay.r * c.z, lay.a0, lay.a1, lay.a1 < lay.a0); }
  cx.stroke(); const [mx, my] = sc(lay.mid); pill(mx, my, dimText(k, measureCon(geo, k)), col, k.id, hot);
}
/** The point, side or circle under the pointer: points first, then sides, then circles. */
function pickTarget(w, tol) {
  const pg = page(), geo = pageGeometry(pg), seen = (r) => { const f = find(pg, nodeOfRef(r)); return f && visibleNode(f.node) && !isHidden(pg, f.node.id); };
  let best = null, bd = tol;
  for (const [r, q] of Object.entries(geo.points)) { const d = Math.hypot(q[0] - w[0], q[1] - w[1]); if (d <= bd && seen(r)) { best = { kind: 'point', ref: r }; bd = d; } }
  if (best) return best; bd = tol;
  for (const [r, [i, j]] of Object.entries(geo.lines)) { const a = geo.points[i], b = geo.points[j], d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((w[0] - a[0]) * d[0] + (w[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1))), dist = Math.hypot(a[0] + t * d[0] - w[0], a[1] + t * d[1] - w[1]); if (dist <= bd && seen(r)) { best = { kind: 'line', ref: r }; bd = dist; } }
  if (best) return best; bd = tol;
  for (const [r, ci] of Object.entries(geo.circles)) { const q = geo.points[ci.c], dist = Math.abs(Math.hypot(q[0] - w[0], q[1] - w[1]) - ci.r); if (dist <= bd && seen(r)) { best = { kind: 'circle', ref: r }; bd = dist; } }
  return best;
}
/** The Dimension tool: tap one thing, then another (or empty space to finish with one). */
function dimTap(w, tol, e) {
  const geo = pageGeometry(page()), t = pickTarget(w, tol), A = S.dimPick;
  if (!A) { if (!t) note('Tap a point, a side or a circle to measure it. Then tap a second one, or empty space to finish.'); else S.dimPick = t; draw(); return; }
  const B = t && t.ref !== A.ref ? t : null, P = (r) => geo.points[r], off = 24 / S.cam.z;
  const axisOf = (p, q) => (e.shiftKey ? (Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]) ? 'x' : 'y') : Math.abs(q[1] - p[1]) < 1e-7 ? 'x' : Math.abs(q[0] - p[0]) < 1e-7 ? 'y' : undefined);
  const pp = (r1, r2) => { const ax = axisOf(P(r1), P(r2)); return { type: 'distance', refs: [r1, r2], ...(ax ? { axis: ax } : {}) }; };
  const centre = (r) => geo.circles[r].c;
  let op = null;
  if (A.kind === 'point' && !B) { note('Tap a second point or a side, or Esc to stop.'); return; }
  if (A.kind === 'point' && B.kind === 'point') op = pp(A.ref, B.ref);
  else if (A.kind === 'point' && B.kind === 'line' || A.kind === 'line' && B && B.kind === 'point') op = { type: 'distance', refs: [A.ref, B.ref] };
  else if (A.kind === 'line' && !B) { const [i, j] = geo.lines[A.ref]; op = pp(i, j); }
  else if (A.kind === 'line' && B.kind === 'line') { const [a, b] = geo.lines[A.ref].map(P), [p, q] = geo.lines[B.ref].map(P), cr = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]); op = Math.abs(cr) < 1e-9 * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(q[0] - p[0], q[1] - p[1]) ? { type: 'distance', refs: [geo.lines[B.ref][0], A.ref] } : { type: 'angle', refs: [A.ref, B.ref] }; }
  else if (A.kind === 'circle' && !B) op = { type: 'radius', refs: [A.ref], diameter: !e.altKey };
  else if (A.kind === 'circle' && B.kind === 'circle') op = pp(centre(A.ref), centre(B.ref));
  else if (A.kind === 'circle' || B.kind === 'circle') { const ci = A.kind === 'circle' ? A : B, o = A.kind === 'circle' ? B : A; op = o.kind === 'point' ? pp(centre(ci.ref), o.ref) : { type: 'distance', refs: [centre(ci.ref), o.ref] }; }
  S.dimPick = null; if (!op) return draw();
  const r = change([{ op: 'add_constraint', page: S.page, ...op, dim: { off: op.type === 'radius' ? -45 : op.type === 'angle' ? off * 1.5 : off } }], { quiet: true });
  if (r) { blip(900); toolDone(); const cr = cv.getBoundingClientRect(), sp = toScreen(S.cam, w); openDim(r.steps[0].op.id, [sp[0] + cr.left, sp[1] + cr.top]); } else draw();
}
/** Where a dimension's label is dragged to, as its offset. */
function dimOffsetAt(d, w) {
  const pg = page(), k = (pg.constraints || []).find((c) => c.id === d.id); if (!k) return null; const geo = pageGeometry(pg), lay = dimLayout(geo, k); if (!lay) return null;
  if (lay.kind === 'radius') { const ctr = geo.points[geo.circles[k.refs[0]].c]; return (Math.atan2(w[1] - ctr[1], w[0] - ctr[0]) * 180) / Math.PI; }
  if (lay.kind === 'angle') return Math.max(1, Math.hypot(w[0] - lay.v[0], w[1] - lay.v[1]));
  const dir = [lay.b2[0] - lay.a2[0], lay.b2[1] - lay.a2[1]], n = Math.hypot(...dir) || 1, nrm = [dir[1] / n, -dir[0] / n];
  return d.off0 + (w[0] - d.w0[0]) * nrm[0] + (w[1] - d.w0[1]) * nrm[1];
}
const dimSelected = () => (page().constraints || []).find((c) => c.id === S.dimSel);
function openDim(id, at) {
  S.dimSel = id; const pop = $('#dpop'); pop.hidden = false; paintDim();
  const r = pop.getBoundingClientRect(), p = at || [innerWidth / 2, innerHeight / 2]; pop.style.left = Math.min(Math.max(8, p[0] + 12), innerWidth - r.width - 8) + 'px'; pop.style.top = Math.min(Math.max(8, p[1] + 12), innerHeight - r.height - 8) + 'px';
  if (!$('#dp-vrow').hidden) { $('#dp-val').focus(); $('#dp-val').select(); } draw();
}
function paintDim() {
  const k = dimSelected(); if (!k) return closeDim(); const dimmed = DIM_TYPES.includes(k.type), locked = k.refs.some((r) => isLocked(page(), nodeOfRef(r)));
  $('#dp-t').textContent = constraintWords(page(), k, (v) => fmt(v)).replace(/^./, (x) => x.toUpperCase()) + (locked ? ' · locked' : '');
  $('#dp-vrow').hidden = !dimmed; $('#dp-ref').hidden = !dimmed; $('#dp-ref').textContent = k.driving === false ? 'Make driving' : 'Reference only';
  if (dimmed && document.activeElement !== $('#dp-val')) { $('#dp-val').value = k.expr || (k.type === 'angle' ? String(round2(Math.abs(k.value))) : fmt(k.value, false)); $('#dp-val').classList.remove('bad'); }
  $('#dp-val').disabled = $('#dp-del').disabled = locked;
}
function closeDim() { if ($('#dpop').contains(document.activeElement)) document.activeElement.blur(); $('#dpop').hidden = true; S.dimSel = null; draw(); }
function setDimFromField() {
  const k = dimSelected(), f = $('#dp-val'); if (!k) return; const v = f.value.trim(); if (!v) return;
  if (v === (k.expr || '')) return; if (change([{ op: 'set_constraint', page: S.page, id: k.id, expr: v }], { quiet: true })) { f.classList.remove('bad'); blip(880); paintDim(); f.select(); } else f.classList.add('bad');
}
// constraints for the picked layers: what fits, as add_constraint steps (null when nothing fits)
const lineOf = (n) => { if (n.type !== 'path' || n.anchors.length !== 2) return null; const ks = Object.keys(geometryOf(n).lines); return ks.length === 1 ? ks[0] : null; };
const circleOf = (n) => (n.type === 'ellipse' && Math.abs(n.w - n.h) <= 1e-9 * Math.max(1, n.w) ? n.id : null);
function conOps(type) {
  const ns = selNodes(), P = S.page; if (!ns.length || ns.some((n) => isLocked(page(), n.id))) return null;
  const L = ns.map(lineOf), C = ns.map(circleOf), two = ns.length === 2, add = (o) => ({ op: 'add_constraint', page: P, ...o }), off = 24 / S.cam.z;
  if (type === 'horizontal' || type === 'vertical') return L.every(Boolean) ? L.map((l) => add({ type, refs: [l] })) : null;
  if (type === 'parallel' || type === 'perpendicular') return two && L.every(Boolean) ? [add({ type, refs: L })] : null;
  if (type === 'equal') return two && (L.every(Boolean) || C.every(Boolean)) ? [add({ type, refs: L.every(Boolean) ? L : C })] : null;
  if (type === 'tangent') { const r = ns.map((n, i) => L[i] || C[i]); return two && r.every(Boolean) && (C[0] || C[1]) ? [add({ type, refs: r })] : null; }
  if (type === 'concentric') return two && ns.every((n) => n.type === 'ellipse') ? [add({ type: 'coincident', refs: ns.map((n) => `${n.id}:c`) })] : null;
  if (type === 'join') {
    if (!two || !ns.every((n) => n.type === 'path' && !n.closed)) return null; const ends = (n) => [0, n.anchors.length - 1].map((i) => ({ r: `${n.id}:${i}`, p: n.anchors[i] }));
    let best = null; for (const a of ends(ns[0])) for (const b of ends(ns[1])) { const d = Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y); if (!best || d < best.d) best = { d, refs: [a.r, b.r] }; } return [add({ type: 'coincident', refs: best.refs })];
  }
  if (type === 'fix') { const refs = ns.flatMap((n) => { const g = geometryOf(n); return [...Object.keys(g.points), ...Object.keys(g.circles)]; }); return refs.length && ns.every((n) => n.type !== 'frame') ? [add({ type: 'fixed', refs })] : null; }
  if (type === 'clear') { const ids = new Set(ns.flatMap((n) => [...walk([n])].map(({ node }) => node.id))), ks = (page().constraints || []).filter((k) => k.refs.some((r) => ids.has(nodeOfRef(r)))).map((k) => k.id); return ks.length ? [{ op: 'remove_constraints', page: P, ids: ks }] : null; }
  if (type === 'dims') {
    if (ns.length === 1) { const n = ns[0];
      if (L[0]) { const g = geometryOf(n), [i, j] = g.lines[L[0]], [a, b] = [g.points[i], g.points[j]], ax = Math.abs(b[1] - a[1]) < 1e-7 ? 'x' : Math.abs(b[0] - a[0]) < 1e-7 ? 'y' : undefined; return [add({ type: 'distance', refs: [i, j], ...(ax ? { axis: ax } : {}), dim: { off } })]; }
      if (n.type === 'rect') return [add({ type: 'distance', refs: [`${n.id}:nw`, `${n.id}:ne`], axis: 'x', dim: { off } }), add({ type: 'distance', refs: [`${n.id}:nw`, `${n.id}:sw`], axis: 'y', dim: { off: -off } })];
      if (C[0]) return [add({ type: 'radius', refs: [C[0]], diameter: true, dim: { off: -45 } })];
    }
    if (two && L.every(Boolean)) { const g0 = geometryOf(ns[0]), g1 = geometryOf(ns[1]), [a, b] = g0.lines[L[0]].map((q) => g0.points[q]), [p, q] = g1.lines[L[1]].map((x) => g1.points[x]), cr = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]);
      return [add(Math.abs(cr) < 1e-9 ? { type: 'distance', refs: [g1.lines[L[1]][0], L[0]], dim: { off } } : { type: 'angle', refs: L, dim: { off: off * 1.5 } })]; }
    return null;
  }
  return null;
}
function constrain(type) {
  const ops = conOps(type); if (!ops) return; const r = change(ops, { quiet: type !== 'clear' }); if (!r) return; blip(900);
  if (type === 'dims') { const b = sbox(selBox()), cr = cv.getBoundingClientRect(); openDim(r.steps[0].op.id, [cr.left + b.x1, cr.top + b.y0]); }
  else if (type !== 'clear') note(r.log.join('. ') + '.', true);
}
/** The constraints on the picked layer, in the card: what holds it, how free it still is, and a way to take each off. */
function paintCons(n, locked) {
  const list = $('#bx-clist'), ks = (page().constraints || []).filter((k) => k.refs.some((r) => nodeOfRef(r) === n.id)); list.textContent = ''; $('#bx-cons').hidden = !ks.length; if (!ks.length) return;
  for (const k of ks) { const row = document.createElement('div'); row.className = 'srow crow'; const t = document.createElement('span'); t.textContent = constraintWords(page(), k, (v) => fmt(v)).replace(/^./, (x) => x.toUpperCase()) + (k.driving === false ? ' (reference)' : ''); const x = document.createElement('button'); x.className = 'chip mono'; x.dataset.act = 'bx-conrm'; x.dataset.id = k.id; x.textContent = 'Remove'; x.disabled = locked; row.append(t, x); list.append(row); }
  const f = freedomOf(page(), n.id); $('#bx-free').textContent = f === null ? '' : f === 0 ? 'Fully defined' : `Can still move or change ${f} ${f === 1 ? 'way' : 'ways'}`;
}
// the parameters panel
function toggleParams(on = !S.params) { S.params = on; store.set('params', on); paintChrome(); if (on) $('#pn-new').focus(); blip(740); }
function paintParams() {
  const list = $('#plist'), ps = S.doc.params || []; let vals = {}; try { vals = makeScope(ps).values(); } catch (_) { /* shown as no value */ }
  if (list.contains(document.activeElement) && list.dataset.n === String(ps.length)) { for (const q of ps) { const v = list.querySelector(`[data-val="${CSS.escape(q.name)}"]`); if (v) v.textContent = Number.isFinite(vals[q.name]) ? '= ' + round2(vals[q.name]) : ''; } return; }
  list.textContent = ''; list.dataset.n = String(ps.length);
  if (!ps.length) { const e = document.createElement('div'); e.className = 'lempty'; e.textContent = 'No parameters yet. Add one, such as width = 40, and type its name in a dimension.'; list.append(e); }
  for (const q of ps) {
    const row = document.createElement('div'); row.className = 'prow'; const nm = document.createElement('span'); nm.className = 'mono pname'; nm.textContent = q.name;
    const ex = document.createElement('input'); ex.value = q.expr; ex.dataset.param = q.name; ex.setAttribute('aria-label', `${q.name} value`); ex.autocomplete = 'off';
    const v = document.createElement('span'); v.className = 'pval'; v.dataset.val = q.name; v.textContent = Number.isFinite(vals[q.name]) && String(vals[q.name]) !== q.expr ? '= ' + round2(vals[q.name]) : '';
    const del = document.createElement('button'); del.className = 'ib'; del.dataset.act = 'p-del'; del.dataset.name = q.name; del.setAttribute('aria-label', `Remove ${q.name}`); del.textContent = '×';
    row.append(nm, ex, v, del); list.append(row);
  }
}
function addParam() {
  const n = $('#pn-new'), e = $('#pe-new'); if (!n.value.trim()) { n.focus(); return; }
  if (change([{ op: 'set_param', name: n.value.trim(), expr: e.value.trim() }], { quiet: true })) { n.value = ''; e.value = ''; paintParams(); n.focus(); blip(880); }
}

// ───────── ask: say what to change; the model's steps are checked like a person's and undo in one step
const aiCfg = () => ({ provider: window.claude ? 'claude' : 'anthropic', key: '', model: '', base: '', ...store.get('ai', {}) });
let asking = null, aiHistory = [];
function toggleAsk(on = $('#ask').hidden) { $('#ask').hidden = !on; if (on) { paintAsk(); $('#askin').focus(); } else if ($('#ask').contains(document.activeElement)) document.activeElement.blur(); blip(740); }
function paintAsk() { const c = aiCfg(); $('#askwho').textContent = c.provider === 'claude' ? 'Claude' : (PROVIDERS[c.provider] || {}).label || ''; $('#asksend').hidden = !!asking; $('#askstop').hidden = !asking; $('#askin').readOnly = !!asking; }
async function askNow() {
  const text = $('#askin').value.trim(); if (!text || asking) return; const cfg = aiCfg(); cfg.model = cfg.model || (PROVIDERS[cfg.provider] || {}).model || '';
  if (noModel(cfg)) { $('#sheet').hidden = false; toggleFiles(false); paintChrome(); $('#ai-key').focus(); note('Pick a model and add your key in Settings first. The key stays in this browser.'); return; }
  const ctrl = new AbortController(); asking = ctrl; paintAsk(); $('#askst').textContent = 'Working on it…';
  const actor = { kind: 'model', name: cfg.provider, request: text };
  try {
    const out = await askModel({ cfg, prompt: text, doc: S.doc, page: S.page, sel: [...S.sel], history: aiHistory, call: callModel, signal: ctrl.signal, apply: (ops) => applyPlan(S.doc, ops, { page: S.page, actor }) });
    if (out.result) {
      H.record(S.doc, `Asked: ${text.slice(0, 60)}`); S.doc = out.result.doc; tidy(); saveSoon();
      const made = out.result.steps.map((st) => st.op.id).filter((id) => id && find(page(), id)); if (made.length) S.sel = new Set(made);
    }
    aiHistory = [...aiHistory, { role: 'user', content: text }, { role: 'assistant', content: out.text }].slice(-8);
    note(out.plan.explanation || (out.result ? 'Done.' : 'Nothing was changed.'), !!out.result); $('#askin').value = ''; blip(900);
  } catch (e) { note(ctrl.signal.aborted ? 'Stopped. Nothing was changed.' : `Nothing was changed. ${String(e && e.message || '').startsWith('Step ') ? e.message : explainModelError(cfg, e)}`); blip(200, 0.08); }
  finally { asking = null; $('#askst').textContent = ''; paintAsk(); paintChrome(); draw(); }
}
function paintAI() {
  const c = aiCfg(), p = $('#ai-prov');
  if (!p.options.length) for (const k of ['claude', 'anthropic', 'openai', 'local']) if (k !== 'claude' || window.claude) p.append(new Option(k === 'claude' ? 'Claude in this preview' : PROVIDERS[k].label, k));
  p.value = c.provider; const needs = !['claude', 'local'].includes(c.provider);
  $('#ai-keyrow').hidden = !needs; $('#ai-modelrow').hidden = c.provider === 'claude'; $('#ai-baserow').hidden = !['openai', 'local'].includes(c.provider);
  for (const [id, k] of [['#ai-key', 'key'], ['#ai-model', 'model'], ['#ai-base', 'base']]) if (document.activeElement !== $(id)) $(id).value = c[k] || '';
  $('#ai-model').placeholder = (PROVIDERS[c.provider] || {}).model || 'model name'; $('#ai-base').placeholder = (PROVIDERS[c.provider] || {}).base || '';
}
function saveAI() { store.set('ai', { provider: $('#ai-prov').value, key: $('#ai-key').value.trim(), model: $('#ai-model').value.trim(), base: $('#ai-base').value.trim() }); $('#ai-st').textContent = ''; paintAI(); if (!$('#ask').hidden) paintAsk(); }
async function testAI() {
  saveAI(); const cfg = aiCfg(); cfg.model = cfg.model || (PROVIDERS[cfg.provider] || {}).model || ''; $('#ai-st').textContent = 'Testing…';
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 20000);
  try { await testModel(cfg, ctrl.signal); $('#ai-st').textContent = 'It works.'; blip(900); } catch (e) { $('#ai-st').textContent = explainModelError(cfg, e, ctrl.signal.aborted); blip(200, 0.08); } finally { clearTimeout(t); }
}

// ───────── files: open, bring in, save, export, install
const inFrame = (() => { try { return window.self !== window.top; } catch (_) { return true; } })();
const offline = createOffline({ beforeReload: async () => { keep.save(toFile(S.doc)); return keep.flush(); } }), install = createInstall({ app: 'Draft' });
openFilePickers();
let tapWaiting = null;
function toggleFiles(on = $('#files').hidden, exporting = false) {
  if (!on && $('#files').contains(document.activeElement)) document.activeElement.blur();
  if (on && !$('#files').hidden && !exporting) on = false;
  $('#files').hidden = !on; if (!on) { $('#fsave').hidden = true; if (tapWaiting) { tapWaiting = null; } return; }
  $('#sheet').hidden = true; const w = $('#xwhat'); w.options[0].disabled = !S.sel.size; w.value = S.sel.size ? 'sel' : 'page';
  paintApp(); paintChrome(); blip(740); if (exporting) $('#xwhat').focus();
}
/** Put a whole drawing in place of this one, as one step that Undo takes back. */
function replaceDoc(doc, label) {
  H.record(S.doc, label); S.doc = doc; S.page = doc.pages[0].id; S.sel.clear(); S.scope = null; S.solo = null; S.edit = null; S.anchor = null;
  tidy(); saveSoon(); zoomFit(); paintChrome(); draw(); note(label + '.', true); blip(880);
}
let booted = null; const bootDone = new Promise((r) => { booted = r; });
async function openFiles(files) {
  await bootDone; // a file handed over at launch waits for the saved drawing to load, or the drawing would replace it
  for (const f of files) {
    if (f.size > MAX_FILE) { note(`"${f.name}" is larger than 30 MB, which is more than Draft can open on a phone.`); continue; }
    let bytes; try { bytes = new Uint8Array(await f.arrayBuffer()); } catch (_) { note(`"${f.name}" could not be read.`); continue; }
    if (kindOfBytes(f.name, bytes) === 'fig') { note(`Reading ${f.name}…`); let r; try { r = await readFile(f.name, bytes); } catch (e) { note(String(e.message || e)); blip(200, 0.08); continue; } placeShapes(f.name, r); continue; }
    bringIn(f.name, new TextDecoder().decode(bytes));
  }
}
/** A drawing replaces this one; the shapes of an SVG or DXF come in as one group in the middle of the view, picked. */
function bringIn(name, text) {
  let r; try { r = readAny(name, text); } catch (e) { note(String(e.message || e)); blip(200, 0.08); return; }
  if (r.kind === 'drawing') { replaceDoc(r.doc, `Opened ${name}`); toggleFiles(false); return; }
  placeShapes(name, r);
}
function placeShapes(name, r) {
  const scope = S.scope && find(page(), S.scope), parent = scope && scope.node.type === 'frame' ? scope.node.id : undefined;
  const res = change([{ op: 'import_nodes', page: S.page, parent, nodes: placeAt(r.nodes, toWorld(S.cam, [S.view.w / 2, S.view.h / 2])), name }], { quiet: true });
  if (!res) return;
  S.sel = new Set([res.steps[0].op.id]); toggleFiles(false); paintChrome(); draw(); blip(880);
  note(`${res.log[0]}.${r.notes.length ? ` Left out or changed: ${r.notes.join(', ')}.` : ''}`, true);
}
$('#fpick').addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) openFiles(fs); });
addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('#drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('#drop').hidden = true; });
addEventListener('drop', (e) => { e.preventDefault(); $('#drop').hidden = true; const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) openFiles(fs); });
document.addEventListener('paste', (e) => { // SVG copied from Figma, Illustrator or a web page comes in as shapes
  if (e.target.matches && e.target.matches('input,textarea,select')) return; const t = e.clipboardData && (e.clipboardData.getData('image/svg+xml') || e.clipboardData.getData('text/plain'));
  if (t && /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(t)) { e.preventDefault(); bringIn('Pasted SVG', t); }
});
$('#fname').addEventListener('change', () => { const v = $('#fname').value.trim(); if (v && v !== S.doc.name) change([{ op: 'rename_drawing', name: v }], { quiet: true }); else paintChrome(); });
$('#fname').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#fname').blur(); if (e.key === 'Escape') { $('#fname').value = S.doc.name; $('#fname').blur(); } e.stopPropagation(); });
/** The share sheet on an iPhone app opens only from a tap: when the tap is too long ago, a Save button stands in for it. */
const askTap = (name, go) => new Promise((resolve) => { $('#files').hidden = false; $('#fsave-t').textContent = `${name} is ready.`; $('#fsave').hidden = false; tapWaiting = async () => resolve(await go()); });
// Inside a Claude page preview, files go out through the preview's own save prompt, which takes SVG, PDF, PNG and JSON only.
const previewSaver = window.claude && typeof window.claude.use === 'function' ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);
async function saveInPreview(host, blob, name) {
  const as = /\.(svg|pdf|png|json)$/i.test(name) ? name : /\.(alloy-draft|alloy-sketch)$/i.test(name) ? name + '.json' : null;
  if (!as) { note(`${name.split('.').pop().toUpperCase()} files cannot be saved from this preview. Open Draft on its own to save them.`); return false; }
  try { await host.save({ filename: as, data: blob }); note(`Saved ${as}.`); blip(880); return true; }
  catch (e) { if (e && e.code === 'declined') return false; note(`${as} could not be saved here. ${(e && e.message) || ''}`); blip(200, 0.08); return false; }
}
async function save(blob, name, notes = []) {
  const host = await Promise.race([previewSaver, new Promise((r) => setTimeout(() => r(null), 30))]); if (host) return saveInPreview(host, blob, name);
  try {
    const r = await saveFile(blob, name, { askTap }); if (r === 'cancelled') return false;
    note(`${r === 'shared' ? 'Shared' : 'Saved'} ${name}.${notes.length ? ' ' + notes.join('. ') + '.' : ''}${r === 'saved' && inFrame ? ' If nothing downloads, this page sits inside another that blocks downloads: use Copy SVG, or open Draft on its own.' : ''}`); blip(880); return true;
  } catch (e) { note(`${name} could not be saved. ${e.message || ''}`); blip(200, 0.08); return false; }
}
async function saveCopy() { const text = toFile(S.doc); if (await save(new Blob([text], { type: 'application/json' }), fileName(S.doc.name, '', 'alloy-draft'))) keep.exported(text); }
function exportPick() {
  const set = exportSet(page().nodes, $('#files').hidden ? (S.sel.size ? selNodes() : null) : $('#xwhat').value === 'sel' ? selNodes() : null);
  if (!set) note('There is nothing to export here: draw something first, or show the hidden layers.'); return set;
}
async function exportNow(kind) {
  const set = exportPick(); if (!set) return; const name = (ext) => fileName(S.doc.name, set.what, ext);
  try {
    if (kind === 'svg') await save(new Blob([toSVG(set.nodes, { box: set.box, title: S.doc.name })], { type: 'image/svg+xml' }), name('svg'));
    else if (kind === 'forge') { const out = toForgeSketch(set.nodes, { box: set.box, name: S.doc.name }), notes = out.notes.map((n) => `Left out or changed: ${n}`); delete out.notes; await save(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }), name('alloy-sketch'), [...notes, 'Open it in Forge to add the sketches to your project']); }
    else if (kind === 'dxf') await save(new Blob([toDXF(set.nodes, { name: S.doc.name })], { type: 'application/dxf' }), name('dxf'));
    else if (kind === 'pdf') { const { bytes, notes } = toPDF(set.nodes, { box: set.box, title: S.doc.name }); await save(new Blob([bytes], { type: 'application/pdf' }), name('pdf'), notes); }
    else if (kind === 'png') { const r = await pngOf(set, Number($('#xdpi').value) || 300); await save(r.blob, name('png'), r.dpi < Number($('#xdpi').value) ? [`It is ${r.dpi} dpi: larger would be more than a browser can draw`] : []); }
    else if (kind === 'copy') { const svg = toSVG(set.nodes, { box: set.box, title: S.doc.name }); try { await navigator.clipboard.writeText(svg); note('SVG copied. Paste it into Figma, Illustrator or a web page.'); blip(880); } catch (_) { note('This browser did not allow copying here.'); } }
  } catch (e) { note(String(e.message || e)); blip(200, 0.08); }
}
/** A PNG drawn from the SVG export, so the picture matches the SVG exactly. Frames give it a ground; anything else is clear. */
async function pngOf(set, dpi) {
  const svg = toSVG(set.nodes, { box: set.box }), vb = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number), size = pngSize({ x0: vb[0], y0: vb[1], x1: vb[0] + vb[2], y1: vb[1] + vb[3] }, dpi);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), img = new Image();
  try {
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('This browser could not draw the picture.')); img.src = url; });
    const c = document.createElement('canvas'); c.width = size.w; c.height = size.h; c.getContext('2d').drawImage(img, 0, 0, size.w, size.h);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png')); if (!blob) throw new Error('This browser ran out of memory for a picture that large. Pick a lower dpi.');
    return { blob, dpi: size.dpi };
  } finally { URL.revokeObjectURL(url); }
}
function paintApp() {
  const d = describeOffline(offline.state, { app: 'Draft', holds: "Draft's files", installed: install.state.installed });
  $('#f-off').textContent = d.line; $('#tip-off').textContent = d.detail;
  $('#f-inst').hidden = install.state.how === 'none'; $('#f-upd').hidden = !offline.state.update;
}
async function installNow() {
  if (install.state.how === 'prompt') { await install.prompt(); paintApp(); return; }
  const ol = $('#f-steps'); ol.textContent = ''; for (const st of install.steps()) { const li = document.createElement('li'); li.textContent = st; ol.append(li); }
  if (install.state.platform.apple) { const li = document.createElement('li'); li.textContent = 'The app starts empty: Save a copy here first, then open it in the app.'; ol.append(li); }
  ol.hidden = !ol.hidden; blip(740);
}
offline.subscribe(paintApp); install.subscribe(paintApp);
if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { const fs = []; for (const h of p.files || []) { try { fs.push(await h.getFile()); } catch (_) { /* a file the system could not hand over */ } } if (fs.length) openFiles(fs); }); // a file opened with the installed app
addEventListener('load', () => setTimeout(() => offline.start(), 600));

// ───────── start
async function boot() {
  const theme = store.get('theme', null) ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.body.classList.toggle('light', theme === 'light');
  const got = await keep.load({ wait: 3000 }).catch(() => null);
  if (got && got.text) { try { S.doc = fromFile(got.text); } catch (e) { note(`The saved drawing could not be opened, so a new one was started. ${e.message}`); } }
  const v = store.get('view', null); S.params = store.get('params', false);
  S.page = v && S.doc.pages.some((p) => p.id === v.page) ? v.page : S.doc.pages[0].id;
  readColours(); S.view = size(cv, cx);
  if (v && v.cam && [v.cam.x, v.cam.y, v.cam.z].every(Number.isFinite) && v.cam.z > 0) S.cam = v.cam; else zoomFit();
  paintChrome(); draw();
  window.__draft = { S, H, change, undo, redo, zoomFit, runAction, setTool, toFile: () => toFile(S.doc), page, ready: true };
  booted();
}
boot();
