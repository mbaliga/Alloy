// Alloy Draft in the browser (docs/DRAFT_SPEC.md): the canvas, rulers, guides, grids, units, pages and themes; the tools, the layers
// panel, the cards, the File sheet and the Ask bar. Every change to the drawing is a typed op from src/doc.js, so it is checked, undoable
// and respects locks.
//
// It works the way Alloy Build's tools do: one Select tool, other tools go back to Select after making one thing (tap a tool twice to
// keep it), handles and sizes sit on the picked thing, a row of choices beside it, a menu at the cursor (right-click, or press and hold),
// a shortcut for every action from one list (src/ui/actions.js), double tap goes inside, two-finger tap undoes and three-finger tap redoes.
// On a touch screen a tool acts when the finger lifts, so a second finger can always turn it into a zoom; once a pen has been used, fingers
// only move the view, and a hand resting on the screen does nothing.
import { newDoc, act, tryAct, fromFile, toFile, exprUnits, scopeOf, styled, largest, LIMIT, TAGS } from '../doc.js';
import { costOf, pageChanged } from '../sharing.js';
import { isUnit, UNITS, UNIT_NAMES, parseLength, parseNumber, readAs, formatLength } from '../units.js';
import { toScreen, toWorld, pan, zoomAt, zoomTo, fit, visible, rulerTicks, gridLines, showPixelGrid, snapTo, guideAt, zoomPercent, Z_100 } from '../view.js';
import { find, walk, indexOf, boxOf, boxesOf, isEmpty, hitTest, marquee, scopeList, frameAt, settleInto, leftOut, inSightOf } from '../scene.js';
import { smartSnap, measure, resizeTo, snapPoint, snapAlong, straightTo, bandsOf, gridGuides, HANDLES, handlePoint, shift, alignMoves, distributeMoves, clearOf, roundly } from '../geom.js';
import { PRESETS, PRESET } from '../presets.js';
import { DEFAULT_STYLE, DEFAULT_FILL, PT, LINE_HEIGHT, cssFont, segments, smoothStroke, textBox, KINDS, LINES, lineKind, snapPointsOf } from '../shapes.js';
import { makeActions, keyOf, keyWords, whyNot } from './actions.js';
import { renderLayers } from './layers.js';
import { icon, el } from './icon.js';
import { freeArea, lane, moveInto, meet as meetBox, beside, aside } from './places.js';
import { readColour, readable, contrast, LOST as HARD } from '../colours.js';
import { createWork, hasWork, shelfLabel } from './keeping.js';
import { copyLayers, readClip, pasteShift, CLIP_TYPE } from '../clipboard.js';
import { exampleDrawing } from '../example.js';
import { createHistory } from '../../../packages/doc/src/index.js';
import { createKeep } from '../../../packages/pwa/src/keep.js';
import { createTabs } from '../../../packages/pwa/src/tabs.js';
import { createOffline } from '../../../packages/pwa/src/offline.js';
import { createInstall } from '../../../packages/pwa/src/install.js';
import { describeOffline } from '../../../packages/pwa/src/offline-words.js';
import { openFilePickers } from '../../../packages/pwa/src/platform.js';
import { saveFile } from '../../../packages/pwa/src/save-file.js';
import { toSVG } from '../svg.js';
import { toDXF } from '../dxf.js';
import { toPDFPages } from '../pdf.js';
import { createInk } from '../ink.js';
import { readAny, readFile, placeAt, inputsBox, kindOfBytes, exportSet, onlySheet, withDimensions, fileName, partName, pngSize, MAX_FILE } from '../files.js';
import { fitWords } from '../words.js';
import { readText } from '../decode.js';
import { pageGeometry, geometryIn, geometryOf, refsOf, offsetAt, kindOfRef, nodeOfRef, isRound, dimLayout, raysOf, freedomOf, constraintWords, DIM_TYPES } from '../constraints.js';
import { dimensionText } from '../dims.js';
import { nearestOn, runsOf, offsetOf, remember as keepOffset } from '../edit.js';
import { edgesOf, ringsOf, boxOfEdge, near as nearBox } from '../curves.js';
import { PROVIDERS, callModel, noModel, explainModelError, testModel } from '../../../packages/core/src/models.js';
import { askModel, applyPlan, fitPlan } from '../ai.js';
import { toForgeSketch } from '../forge-sketch.js';

const $ = (q) => document.querySelector(q);
const cv = $('#cv'), rx = $('#rx'), ry = $('#ry'), cx = cv.getContext('2d'), rxc = rx.getContext('2d'), ryc = ry.getContext('2d');
const store = { get: (k, d) => { try { const v = localStorage.getItem('alloy.draft.' + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem('alloy.draft.' + k, JSON.stringify(v)); } catch (_) {} } };
/** A screen where cards are sheets with a place of their own, not cards beside the selection. */
const compact = () => matchMedia('(max-width:899px),(max-height:520px)').matches;
/** A phone held upright has its tools in a row. Cards are sheets at the bottom under 900 px, and stand at the left of a screen on its side: there an open card takes the place of some bars. */
const upright = () => matchMedia('(max-width:699px) and (min-height:521px)').matches, lower = () => matchMedia('(max-width:899px) and (min-height:521px)').matches, sheets = () => lower() || matchMedia('(max-height:520px)').matches, coarse = () => matchMedia('(pointer:coarse)').matches;
/** What a field was last filled with: what it holds is taken as typed only when that has changed, so a number shown rounded is never sent back rounded. */
const fill = (f, v) => { f.dataset.was = v; f.value = v; }, touched = (f) => f.value.trim() !== (f.dataset.was ?? '').trim();
/** Put the keyboard in a field. On a touch screen that would bring up the keys over the drawing unasked, so there the field is only shown. */
const enter = (f) => { if (coarse()) { f.scrollIntoView?.({ block: 'nearest' }); return; } f.focus(); if (f.select) f.select(); };
const MAC = /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent || '');

const S = {
  doc: newDoc(), page: null, cam: { x: -20, y: -20, z: Z_100 }, view: { w: 1, h: 1 }, hover: null, hoverNode: null, cursor: null, guide: null, drag: null,
  sound: store.get('sound', true), tool: 'select', keepTool: false, sel: new Set(), scope: null, solo: null, layers: store.get('layers', matchMedia('(min-width:900px) and (min-height:521px)').matches),
  snapLines: [], gaps: [], measuring: false, what: 'page', space: false, recent: store.get('recent', []), preview: null, want: null, shift: null, menuAt: 0, loading: true, started: false, penSeen: false,
  styles: store.get('styles', {}), sizes: store.get('sizes', {}), pen: null, edit: null, anchor: null, dpr: 1, clip: null, dims: store.get('xdims', true), several: false,
};
S.page = S.doc.pages[0].id;
const count = (nodes) => [...walk(nodes)].filter(({ node }) => node.type !== 'group').length;
const countShown = (nodes) => nodes.reduce((n, q) => n + (q.hidden ? 0 : (q.type === 'group' ? 0 : 1) + countShown(q.children || [])), 0);
const H = createHistory({ cap: 200, most: 48e6 }), keep = createKeep({ name: 'alloy-draft' }), tabs = createTabs(store), ACTIONS = makeActions();
const work = createWork({ keep, tabs, read: fromFile, text: () => toFile(S.doc), label: (t) => shelfLabel(t, count), onState: (s) => { paintKept(); if (s === 'behind') askWindows(); else if (s === 'quota' || s === 'blocked') tellLost(s); } });
// While something is being sized or edited, the canvas shows S.preview: the same ops the drag will make, applied to a copy once a frame, so
// what you see is what you get. Layers that are only moved are drawn from where they stand (S.shift), and checked when they are let go.
const shown = () => S.preview || S.doc;
const page = () => shown().pages.find((p) => p.id === S.page) || shown().pages[0];
const real = () => S.doc.pages.find((p) => p.id === S.page) || S.doc.pages[0];
const preview = (ops) => { S.want = ops; draw(); };
const noPreview = () => { S.preview = null; S.want = null; S.shift = null; };
let found = null, foundFor = null;
/** A layer of the page on the screen, with its parent and whether it is locked or hidden, without walking the page each time. */
const at = (id) => { const p = page(); if (foundFor !== p) { foundFor = p; found = indexOf(p); } return found.get(id) || null; };
/** "Show only this": S.solo is { id, out }, and what is in `out` (or in a layer that is) cannot be seen, so it is not picked, snapped to or cut with either. What is drawn meanwhile is in sight, as it was not there to be left out. */
const isOut = (id) => { if (S.solo) for (let f = at(id); f; f = f.parent && at(f.parent.id)) if (S.solo.out.has(f.node.id)) return true; return false; };
let sight = null, sightOf = [];
/** The page as it can be worked on: all of it, or what "Show only this" leaves in sight. */
const workPage = () => { const p = page(); if (!S.solo) return p; if (sightOf[0] !== p || sightOf[1] !== S.solo) { sight = inSightOf(p, S.solo.out); sightOf = [p, S.solo]; } return sight; };
function showOnly(id) {
  S.solo = id ? { id, out: leftOut(page(), id) } : null; if (id) { const held = new Set(inSightOf(page(), S.solo.out).nodes.map((n) => n.id)), ok = (i) => { for (let f = at(i); f; f = f.parent && at(f.parent.id)) if (held.has(f.node.id)) return true; return false; }; S.sel = new Set([...S.sel].filter(ok)); if (S.scope && !ok(S.scope)) S.scope = null; if (S.edit && !ok(S.edit)) { S.edit = null; S.anchor = null; } S.dimPick = null; }
  paintChrome(); draw();
}
const boxes = new WeakMap(), lines = new WeakMap(); // a layer's box and drawn line: layers are replaced, never changed, so these hold as long as the layer does
const boxAt = (n) => { let b = boxes.get(n); if (!b) { b = boxOf(n); boxes.set(n, b); } return b; };
const unit = () => S.doc.units;
const fmt = (mm, u = true) => formatLength(mm, unit(), { withUnit: u });
const touchTol = (e) => (e && e.pointerType === 'touch' ? 14 : 6);
const selNodes = () => [...S.sel].map(at).filter(Boolean).map((f) => f.node);
const selBox = () => { const b = selNodes().map(boxAt).reduce((a, q) => (isEmpty(q) ? a : { x0: Math.min(a.x0, q.x0), y0: Math.min(a.y0, q.y0), x1: Math.max(a.x1, q.x1), y1: Math.max(a.y1, q.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }); return S.shift ? shift(b, S.shift.dx, S.shift.dy) : b; };
const canvasLocked = (id) => { const f = at(id); return !!f && f.locked; };

// ───────── sound
let audio = null;
function blip(f = 660, d = 0.05) { if (!S.sound) return; try { audio = audio || new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.value = 0.03; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + d); } catch (_) {} }

// ───────── words: a line at the bottom for what happened, a question in the middle when something has to be decided
let noteTimer = 0;
/** Says what happened. It goes by itself, except a fault (bad) or a list of what was left out (stay), which wait to be read. act: [words, what to do]; more: the rest, behind an i; up: at the top, where a hint for work on the page stands. */
function note(text, o = {}) {
  const { undo: back = o === true, bad = false, stay = bad, act: next = null, more = '', up = false } = o === true ? {} : o, n = $('#note'); n.textContent = ''; n.classList.toggle('bad', bad); n.classList.toggle('up', up); n.append(el('span', '', text));
  if (more) { const b = el('button', 'tip', 'i', { type: 'button', 'aria-label': 'More about this' }); b.addEventListener('click', () => note(`${text} ${more}`, { ...o, more: '', stay: true })); n.append(b); }
  const link = (words, run) => { const b = el('button', 'link', words, { type: 'button' }); b.addEventListener('click', () => { hideNote(); run(); }); n.append(b); };
  if (back) link('Undo', undo); if (next) link(next[0], next[1]);
  if (stay) { const x = el('button', 'ib', icon('x', 's'), { type: 'button', 'aria-label': 'Close this note', title: 'Close' }); x.addEventListener('click', hideNote); n.append(x); }
  n.hidden = false; clearTimeout(noteTimer); noteTimer = stay ? 0 : setTimeout(hideNote, 5000);
}
const hideNote = () => { clearTimeout(noteTimer); $('#note').hidden = true; };
const fault = (e, o = {}) => { note(String((e && e.message) || e), { bad: true, ...o }); blip(200, 0.08); };
/**
 * A question over the page. buttons: [{ label, run, quiet, danger }], the safe one first, which has the keyboard to begin with. run() may
 * return words that say why it could not be done: they are shown and the question stays.
 */
function question({ title, text, buttons, input = null, done = null }) {
  const d = $('#dlg'), err = $('#dlg-e'), acts = $('#dlg-a'), f = $('#dlg-i'); $('#dlg-h').textContent = title; $('#dlg-p').textContent = text || ''; $('#dlg-p').hidden = !text; err.hidden = true; acts.textContent = '';
  f.hidden = !input; if (input) { f.value = input.value; f.setAttribute('aria-label', input.label); }
  let busy = false; const press = async (b) => { if (busy) return; busy = true; try { const no = b.run ? await b.run(f.value) : null; if (typeof no === 'string') { err.textContent = no; err.hidden = false; return; } if (d.open && d.dataset.q === id) d.close(); } finally { busy = false; } };
  const id = String(Math.random()); d.dataset.q = id;
  for (const b of buttons) { const x = el('button', 'btn' + (b.danger ? ' danger' : b.quiet ? ' quiet' : ''), b.label, { type: 'button' }); x.addEventListener('click', () => press(b)); acts.append(x); }
  f.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); press(buttons.find((b) => b.main) || buttons[0]); } };
  d.onclose = () => { if (d.dataset.q === id) { d.dataset.q = ''; if (done) done(); } }; closeMenus(); if (!d.open) d.showModal(); if (input) { f.focus(); f.select(); } else acts.firstChild.focus();
}

// ───────── changes: one way in, through the ops
const ADDS = new Set(['add_shape', 'add_frame', 'import_nodes', 'paste_nodes']);
/** `help(e)`: for a refusal, a way on as [words, what to do], or null. */
function change(ops, { merge = null, quiet = false, help = null } = {}) {
  if (S.loading) { note('One moment: your drawing is still opening.'); return null; }
  try {
    const r = act(S.doc, ops, 'person');
    H.record(S.doc, r.log.join('. '), { merge, size: costOf(S.doc, r.doc) }); S.doc = r.doc; noPreview(); tidy(); work.changed();
    if (S.what === 'sel' && r.steps.some((q) => ADDS.has(q.op.op))) S.what = 'page'; // the choice was about what was picked then
    if (!quiet) note(r.log.join('. ') + '.', true); else if (r.said.length) note(r.said.join('. ') + '.', true); else if ($('#note').classList.contains('bad')) hideNote();
    paintChrome(); draw(); return r;
  } catch (e) { noPreview(); const way = help && help(e); fault(e, way ? { act: way } : {}); draw(); return null; }
}
function undo() {
  if (S.drag) { dropDrag(); draw(); return; } // in the middle of a drag there is nothing to take back yet but the drag
  if (S.pen) { S.pen.anchors.pop(); const l = S.pen.anchors.at(-1); if (!l) S.pen = null; note(l ? 'The last point is taken back.' : 'The path is taken back.'); paintScope(); draw(); blip(500); return; }
  const e = H.undo(S.doc); if (e) stepTo(e, 'Undone'); blip(500);
}
function redo() { if (S.drag || S.pen) return; const e = H.redo(S.doc); if (e) stepTo(e, 'Redone'); blip(700); }
/** One step of the history, on the page it changed: nothing is taken back where it cannot be seen. */
function stepTo(e, what) {
  const was = S.doc; S.doc = e.doc; const on = pageChanged(was, S.doc, S.page); if (on) goPage(on); tidy(); work.changed(); note(`${what}${on && was.id === S.doc.id ? ` on ${real().name}` : ''}: ${e.label}`); paintChrome(); if (on) seePage(); draw();
}
/** After any change: drop what no longer exists from the selection, the scope and the guide card. */
function tidy() {
  if (!S.doc.pages.some((p) => p.id === S.page)) S.page = S.doc.pages[0].id;
  for (const id of [...S.sel]) if (!at(id)) S.sel.delete(id);
  if (S.scope && !at(S.scope)) S.scope = null;
  if (S.solo && !at(S.solo.id)) S.solo = null;
  if (S.several && !real().nodes.length) S.several = false;
  if (S.edit && !at(S.edit)) { S.edit = null; S.anchor = null; }
  if (S.guide && !page().guides.some((g) => g.id === S.guide)) closeGuide();
  if (hasWork(S.doc)) S.started = true; store.set('view', { page: S.page, cam: S.cam });
}

// ───────── drawing
const css = (k) => getComputedStyle(document.body).getPropertyValue(k).trim();
let colours = null;
const readColours = () => { colours = { ink: css('--ink-rgb'), inkHex: css('--ink'), acc: css('--acc'), accRgb: css('--acc-rgb'), ground: css('--ground'), dim: css('--dim'), bad: css('--bad'), badRgb: css('--bad-rgb'), mono: css('--mono'), light: document.body.classList.contains('light') }; };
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
const visibleNode = (n) => { const f = at(n.id); return !!f && !f.hidden && !isOut(n.id); };
let labels = []; // frame name labels on screen, in world boxes, for picking
let grounds = []; // filled areas drawn so far this frame, to look under what is drawn next: { b, color, own } (own: shown in the colour it has)
let swapped = false; // whether an area drawn this frame has another colour than its own
let adapted = new Set(); // the layers that do
const HEX = /^#[0-9a-f]{6}$/i, clear = new Map(); // colours that can be read on the bare canvas, by theme and colour
const bare = () => (colours.light ? '#ffffff' : colours.ground), least = () => (colours.light ? 1.12 : HARD); // pale lines on a light page are meant; a dark one on a dark page was drawn for paper
const reads = (c) => { const k = bare() + c; let is = clear.get(k); if (is === undefined) { is = !HEX.test(c) || contrast(c, bare()) >= least(); clear.set(k, is); } return is; };
/** The area behind the middle of a layer. */
const behind = (n) => { const b = boxAt(n), x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2; for (let i = grounds.length - 1; i >= 0; i--) { const g = grounds[i]; if (x >= g.b.x0 && x <= g.b.x1 && y >= g.b.y0 && y <= g.b.y1) return g; } return { color: bare(), own: false }; };
/**
 * The colour to draw on the canvas. Ink from paper or CAD, near-black or white, can be lost on the page of a dark or a light theme: there it is
 * shown in a colour that can be read, unless the drawing itself put something under it. The drawing and every export keep the colour as it is.
 */
function onCanvas(colour, n) { if (reads(colour) && !swapped) return colour; const g = behind(n); if (g.own || !HEX.test(g.color)) return colour; const c = readable(colour, g.color, [colours.inkHex, colours.ground].filter((q) => HEX.test(q)), least()); if (c !== colour) adapted.add(n.id); return c; }
/** A filled shape's two colours. Its line shows it well enough when the fill cannot, and the other way round. */
function coloursOf(n) {
  const filled = !!n.fill && (n.type !== 'path' || n.closed), solid = filled && n.fill.opacity > 0.5, fill = filled ? (n.stroke || colours.light ? n.fill.color : onCanvas(n.fill.color, n)) : null;
  const stroke = n.stroke ? (solid && !reads(n.stroke.color) && contrast(fill, behind(n).color) >= least() ? n.stroke.color : onCanvas(n.stroke.color, n)) : null;
  if (solid) { const own = fill === n.fill.color; if (!own) swapped = true; grounds.push({ b: boxAt(n), color: fill, own }); } return { fill, stroke };
}

function drawNow() {
  if (!colours) readColours(); if (S.want) { const r = tryAct(S.doc, S.want); S.preview = r.ok ? r.doc : null; S.want = null; }
  S.view = size(cv, cx); const { w, h } = S.view, c = S.cam, g = S.doc.grid, ink = colours.ink;
  cx.clearRect(0, 0, w, h); grounds = []; swapped = false; adapted = new Set();
  const line = (axis, pos, a = 0, b = axis === 'x' ? h : w) => { cx.beginPath(); if (axis === 'x') { cx.moveTo(crisp(pos), a); cx.lineTo(crisp(pos), b); } else { cx.moveTo(a, crisp(pos)); cx.lineTo(b, crisp(pos)); } cx.stroke(); };
  if (g.show) for (const axis of ['x', 'y']) for (const l of gridLines(c, axis, axis === 'x' ? w : h, g.size, { every: g.every }).lines) { cx.strokeStyle = `rgba(${ink},${l.major ? 0.13 : 0.055})`; cx.lineWidth = 1; line(axis, l.at); }
  if (showPixelGrid(c, unit())) { cx.strokeStyle = `rgba(${ink},0.07)`; cx.lineWidth = 1; for (const axis of ['x', 'y']) for (const l of gridLines(c, axis, axis === 'x' ? w : h, UNITS.px, { every: 1, minPx: 1 }).lines) line(axis, l.at); }
  const [ox, oy] = toScreen(c, [0, 0]); cx.strokeStyle = `rgba(${ink},0.35)`; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(crisp(ox) - 6, crisp(oy)); cx.lineTo(crisp(ox) + 6, crisp(oy)); cx.moveTo(crisp(ox), crisp(oy) - 6); cx.lineTo(crisp(ox), crisp(oy) + 6); cx.stroke();
  // layers, back to front, children inside their parent. What solo leaves out and what lies off the screen is passed over
  labels = []; cx.font = '10.5px ' + colours.mono; let see = visible(c, S.view), lifting = false;
  const drawNode = (n, depth) => {
    if (n.hidden || S.solo?.out.has(n.id) || (S.shift && !lifting && S.shift.ids.has(n.id))) return;
    if (n.type === 'frame') {
      const b = sbox(boxAt(n)), ww = b.x1 - b.x0, hh = b.y1 - b.y0;
      cx.fillStyle = n.fill ? rgba(n.fill.color, n.fill.opacity) : colours.light ? 'rgba(255,255,255,0.92)' : `rgba(${ink},0.045)`; cx.fillRect(b.x0, b.y0, ww, hh); if (n.fill && n.fill.opacity > 0.5) grounds.push({ b: boxAt(n), color: n.fill.color, own: true });
      cx.strokeStyle = `rgba(${ink},${depth ? 0.22 : 0.3})`; cx.lineWidth = 1; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(ww), Math.round(hh));
      for (const lg of n.grids || []) drawLayoutGrid(n, lg, b);
      if (depth === 0 || S.scope) { const t = n.name + (n.locked ? ' · locked' : ''); cx.fillStyle = S.sel.has(n.id) ? colours.acc : `rgba(${ink},0.62)`; const tw = Math.min(cx.measureText(t).width, Math.max(ww, 24)); cx.save(); cx.beginPath(); cx.rect(b.x0, b.y0 - 18, Math.max(ww, 24), 16); cx.clip(); cx.fillText(t, b.x0, b.y0 - 6); cx.restore();
        const [lx0, ly0] = toWorld(S.cam, [b.x0, b.y0 - 18]), [lx1, ly1] = toWorld(S.cam, [b.x0 + tw, b.y0 - 2]); labels.push({ id: n.id, box: { x0: lx0, y0: ly0, x1: lx1, y1: ly1 } }); }
      if (n.tag) { cx.fillStyle = `rgb(${TAG_RGB[n.tag]})`; cx.fillRect(b.x0, b.y0 - 2, Math.min(ww, 18), 2); }
      cx.save(); cx.beginPath(); cx.rect(b.x0, b.y0, ww, hh); cx.clip(); for (const k of n.children || []) drawNode(k, depth + 1);
      for (const gd of page().guides) if (gd.frame === n.id) drawGuide(gd, b); cx.restore();
    } else if (n.type === 'group') for (const k of n.children || []) drawNode(k, depth + 1);
    else { const b = boxAt(n), m = (n.stroke ? n.stroke.width : 0) + 2 / S.cam.z; if (b.x1 + m >= see.x0 && b.x0 - m <= see.x1 && b.y1 + m >= see.y0 && b.y0 - m <= see.y1) drawShape(n); }
  };
  for (const n of page().nodes) drawNode(n, 0);
  /** Draw with the camera moved, so that what is being dragged appears where it will land. */
  const lifted = (f) => { if (!S.shift) { f(); return; } S.cam = { ...c, x: c.x - S.shift.dx, y: c.y - S.shift.dy }; see = visible(S.cam, S.view); lifting = true; try { f(); } finally { S.cam = c; see = visible(c, S.view); lifting = false; } };
  if (S.shift) lifted(() => { for (const id of S.sel) { const f = at(id); if (f && !f.hidden) drawNode(f.node, f.depth); } }); // on top and outside its frame: it may be on its way out of it
  drawConstraints();
  for (const gd of page().guides) if (!gd.frame) drawGuide(gd, null);
  if (S.drag && S.drag.kind === 'guide' && S.drag.pos != null) { cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; line(S.drag.axis, S.drag.axis === 'x' ? (S.drag.pos - c.x) * c.z : (S.drag.pos - c.y) * c.z); }
  drawToolPreview();
  if (S.snapMark && (S.drag || S.pen)) { const [mx, my] = toScreen(c, S.snapMark); cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(mx, my, 5, 0, Math.PI * 2); cx.moveTo(mx - 8, my); cx.lineTo(mx + 8, my); cx.moveTo(mx, my - 8); cx.lineTo(mx, my + 8); cx.stroke(); }
  // hover and selection
  if (!S.drag && S.hoverNode && !S.sel.has(S.hoverNode) && at(S.hoverNode)) outline(at(S.hoverNode).node);
  if (S.scope && at(S.scope)) { const b = sbox(boxAt(at(S.scope).node)); cx.setLineDash([2, 3]); cx.strokeStyle = `rgba(${colours.accRgb},0.6)`; cx.strokeRect(crisp(b.x0) - 3, crisp(b.y0) - 3, Math.round(b.x1 - b.x0) + 6, Math.round(b.y1 - b.y0) + 6); cx.setLineDash([]); }
  if (S.drag && S.drag.into && at(S.drag.into)) { const b = sbox(boxAt(at(S.drag.into).node)); cx.strokeStyle = colours.acc; cx.lineWidth = 2; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); }
  const nodes = selNodes();
  if (nodes.length) {
    if (nodes.length <= 200) lifted(() => { for (const n of nodes) { const b = sbox(boxAt(n)); cx.strokeStyle = colours.acc; cx.lineWidth = 1; cx.setLineDash(n.type === 'group' ? [4, 3] : []); cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); cx.setLineDash([]); } });
    const b = sbox(selBox()), locked = nodes.some((n) => canvasLocked(n.id));
    if (nodes.length > 1) { cx.strokeStyle = colours.acc; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); }
    if (S.edit) drawEditPoints();
    else if (!locked && !(S.drag && S.drag.kind === 'move' && S.drag.moved)) for (const hd of liveHandles(b)) { const [x, y] = handlePoint(b, hd); cx.fillStyle = colours.ground; cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; cx.fillRect(x - 4, y - 4, 8, 8); cx.strokeRect(x - 4, y - 4, 8, 8); }
    const wb = selBox(), t = nodes.length === 1 && circleOf(nodes[0]) ? `⌀${fmt(wb.x1 - wb.x0)}` : `${fmt(wb.x1 - wb.x0, false)} × ${fmt(wb.y1 - wb.y0)}`; cx.font = '10.5px ' + colours.mono; const tw = cx.measureText(t).width + 12, lx = (b.x0 + b.x1) / 2 - tw / 2, ly = b.y1 + 10;
    cx.fillStyle = colours.acc; roundRect(lx, ly, tw, 18, 6); cx.fill(); cx.fillStyle = colours.ground; cx.fillText(t, lx + 6, ly + 13); S.sizeLabel = { x0: lx, y0: ly, x1: lx + tw, y1: ly + 18 };
  } else S.sizeLabel = null;
  // smart guides, equal gaps and measurements
  cx.strokeStyle = colours.bad; cx.fillStyle = colours.bad; cx.lineWidth = 1;
  for (const l of S.snapLines) { const [a] = toScreen(c, [l.at, 0]), [, b] = toScreen(c, [0, l.at]); if (l.axis === 'x') line('x', a, Number.isFinite(l.from) ? (l.from - c.y) * c.z : 0, Number.isFinite(l.to) ? (l.to - c.y) * c.z : h); else line('y', b, Number.isFinite(l.from) ? (l.from - c.x) * c.z : 0, Number.isFinite(l.to) ? (l.to - c.x) * c.z : w); }
  for (const gp of S.gaps) for (const span of [gp.a, gp.b]) dim(gp.axis, span[0], span[1], gp.axis === 'x' ? (selBox().y0 + selBox().y1) / 2 : (selBox().x0 + selBox().x1) / 2, gp.size);
  if (S.measuring && nodes.length && S.hoverNode && !S.sel.has(S.hoverNode) && at(S.hoverNode)) for (const m of measure(selBox(), boxAt(at(S.hoverNode).node))) dim(m.axis, m.from, m.to, m.at, m.size);
  if (S.drag && S.drag.kind === 'marquee') { const b = sbox(S.drag.box); cx.fillStyle = `rgba(${colours.accRgb},0.08)`; cx.strokeStyle = colours.acc; cx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); }
  if (S.drag && S.drag.kind === 'draw' && S.drag.box && S.drag.shape !== 'ellipse') { const b = sbox(S.drag.box); cx.strokeStyle = colours.acc; cx.lineWidth = 1.5; cx.strokeRect(crisp(b.x0), crisp(b.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)); }
  drawRuler(rx, rxc, 'x'); drawRuler(ry, ryc, 'y'); if (S.textAt) placeText();
  $('#zoomv').textContent = zoomPercent(c); placeRow(); if (!$('#boxcard').hidden) paintShown();
}
const rgba = (hex, a = 1) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
/** A shape's outline as a Path2D in millimetres (draw it under worldOn()). */
function pathOf(n) {
  const kept = lines.get(n); if (kept) return kept; const p = new Path2D(); lines.set(n, p);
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
  const p = pathOf(n), as = coloursOf(n); cx.save(); worldOn();
  if (as.fill) { cx.fillStyle = rgba(as.fill, n.fill.opacity); cx.fill(p, 'evenodd'); }
  if (n.stroke) { const st = n.stroke; cx.strokeStyle = rgba(as.stroke, st.opacity); cx.lineWidth = Math.max(st.width, 0.8 / S.cam.z); cx.lineCap = st.cap; cx.lineJoin = st.join; cx.setLineDash(st.dash || []); cx.stroke(p); }
  cx.restore();
}
let mctx = null;
/** How wide a line of text is, in millimetres, at the node's size and font. */
const measureMm = (n) => (line) => { mctx = mctx || document.createElement('canvas').getContext('2d'); mctx.font = cssFont(n, 100); return (mctx.measureText(line).width / 100) * n.size; };
function drawText(n) {
  if (S.editingText === n.id) return; const z = S.cam.z, lines = String(n.text).split('\n'), px = n.size * z; if (px < 0.5) return;
  cx.save(); cx.font = cssFont(n, px); cx.fillStyle = rgba(onCanvas(n.fill.color, n), n.fill.opacity); cx.textBaseline = 'alphabetic'; cx.textAlign = n.align;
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
    const l = a.at(-1); if (l.ox !== undefined) { const o = toScreen(c, [l.ox, l.oy]), i = toScreen(c, [l.ix ?? l.x, l.iy ?? l.y]); cx.beginPath(); cx.moveTo(...i); cx.lineTo(...o); cx.stroke(); for (const q of [i, o]) { cx.beginPath(); cx.arc(q[0], q[1], 3.5, 0, Math.PI * 2); cx.fillStyle = colours.ground; cx.fill(); cx.stroke(); }}
  }
  cx.restore();
}
/** A path being edited: its points (the picked one filled) and the handles of every curve. */
function drawEditPoints() {
  const f = at(S.edit); if (!f || f.node.type !== 'path') return; const c = S.cam; outline(f.node);
  cx.save(); cx.strokeStyle = colours.acc; cx.lineWidth = 3; { const g = geometryOf(f.node); for (const r of sidesNow()) { const [a, b] = g.lines[r].map((q) => toScreen(c, g.points[q])); cx.beginPath(); cx.moveTo(...a); cx.lineTo(...b); cx.stroke(); } } cx.lineWidth = 1;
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
  cx.fillStyle = colours.bad; roundRect(mx - tw / 2, my - 8, tw, 16, 4); cx.fill(); cx.fillStyle = colours.ground; cx.fillText(t, mx - tw / 2 + 4, my + 4);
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
  else for (const [a, z] of bandsOf(n, lg)) { const r = lg.kind === 'columns' ? sbox({ x0: n.x + a, y0: n.y, x1: n.x + z, y1: n.y + n.h }) : sbox({ x0: n.x, y0: n.y + a, x1: n.x + n.w, y1: n.y + z }); cx.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); }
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
const LOST = {
  unread: 'This browser has not been able to read what is stored on this device. Your drawing may still be there, so nothing is saved over it.',
  damaged: 'The drawing kept here could not be opened, and there is no room to put it away. Nothing is saved over it until you let it go.',
  behind: 'Another window of Draft has saved since this one did. Nothing is saved here until you choose which drawing stays.',
  quota: 'This device has no room left for the drawing. Save a copy as a file, or remove recent drawings.',
  blocked: 'This browser is not keeping the drawing. Save a copy as a file before you close this page.',
};
/** Whether the drawing is kept on this device, under its name in the header, and in the File sheet why not and what to do. */
function paintKept() {
  const s = work.state, lost = !!s, acts = $('#f-warn-a'); $('#pn').classList.toggle('lost', lost); $('#pstate').textContent = lost ? 'Not saved' : 'Draft'; $('#f-warn').hidden = !lost; acts.textContent = '';
  if (!lost) return; $('#f-warn-t').textContent = LOST[s]; const add = (label, run, quiet = true) => { const b = el('button', 'btn' + (quiet ? ' quiet' : ''), label, { type: 'button' }); b.addEventListener('click', run); acts.append(b); };
  if (s === 'behind') add('Choose', () => askWindows(), false); if (s === 'unread') add('Try again', () => readAgain(true), false); if (s === 'damaged') { add('Save the old one', () => saveText(S.oldText, 'Old drawing'), false); add('Let it go', letGo); } add('Save a copy', saveCopy);
}
function tellLost(s) { note(LOST[s], { bad: true, act: ['Save a copy', saveCopy] }); }
/** Fields for a length. A phone's number pad has no space, slash or inch mark, so in an inch drawing they get all the letters. */
const LENGTH_FIELDS = [...document.querySelectorAll('input[inputmode=decimal]')];
function paintChrome() {
  $('#dname').textContent = S.doc.name; document.title = S.doc.name === 'Untitled' ? 'Alloy Draft' : `${S.doc.name} · Alloy Draft`; if (document.activeElement !== $('#fname')) $('#fname').value = S.doc.name;
  const ps = $('#page'); ps.textContent = ''; for (const p of S.doc.pages) ps.append(new Option(p.name, p.id, false, p.id === S.page)); ps.value = S.page;
  for (const sel of ['#units', '#units2']) { const u = $(sel); if (!u.options.length) for (const k of Object.keys(UNITS)) u.append(new Option(sel === '#units2' ? UNIT_NAMES[k] : k, k)); u.value = unit(); u.title = UNIT_NAMES[unit()]; }
  $('#corner').textContent = unit();
  const g = S.doc.grid, light = document.body.classList.contains('light');
  for (const [id, on] of [['#gridb', g.show], ['#snapb', g.snap]]) { const b = $(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  for (const [id, on] of [['#gridb2', g.show], ['#snapb2', g.snap], ['#soundb', S.sound], ['#themeb', !light], ['#xdims', S.dims]]) $(id).setAttribute('aria-checked', String(on));
  if (!$('#sheet').hidden) paintAI();
  for (const id of ['#gsize', '#gsize2']) if (document.activeElement !== $(id)) { fill($(id), formatLength(g.size, unit())); $(id).classList.remove('bad'); }
  for (const f of LENGTH_FIELDS) f.setAttribute('inputmode', unit() === 'in' ? 'text' : 'decimal');
  if (document.activeElement !== $('#gevery')) fill($('#gevery'), String(g.every));
  $('#undo').disabled = !H.canUndo() && !S.pen; $('#redo').disabled = !H.canRedo();
  for (const b of document.querySelectorAll('[data-tool]')) { const on = b.dataset.tool === S.tool; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('kept', on && S.keepTool); }
  { const own = $(`#tbar [data-tool=${S.tool}]`), more = upright() && own.classList.contains('more'), t = $('#toolsb'); t.classList.toggle('on', more); t.classList.toggle('kept', more && S.keepTool); t.setAttribute('aria-pressed', String(more)); t.querySelector('use').setAttribute('href', more ? own.querySelector('use').getAttribute('href') : '#i-more'); t.querySelector('span').textContent = more ? own.querySelector('span').textContent : 'More'; } // on a phone the last tool stands for those it holds
  for (const [id, on] of [['#set', !$('#sheet').hidden], ['#askb', !$('#ask').hidden]]) { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', String(on)); } $('#pn').setAttribute('aria-expanded', String(!$('#files').hidden));
  $('#layersb').classList.toggle('on', S.layers); $('#layersb').setAttribute('aria-pressed', String(S.layers)); $('#layers').hidden = !S.layers;
  if (S.layers) renderLayers($('#ltree'), { page: real(), sel: S.sel, solo: S.solo && S.solo.id, out: S.solo && isOut, several: S.several, tagRgb: (t) => TAG_RGB[t], on: layerHandlers });
  paintScope();
  { const b = $('#lpick'); b.classList.toggle('on', S.several); b.setAttribute('aria-pressed', String(S.several)); b.hidden = real().nodes.length < 2 && !real().nodes.some((n) => n.children); }
  if (S.guide) paintGuide(); if (!$('#boxcard').hidden) paintBox(); if (!$('#dpop').hidden) paintDim(); $('#params').hidden = !S.params; $('#paramsb').classList.toggle('on', !!S.params); $('#paramsb').setAttribute('aria-pressed', String(!!S.params)); if (S.params) paintParams();
  if (!$('#files').hidden) paintWhat(); paintStart(); arrange(); paintRow();
}
/** The bar that says what goes on and how it ends: a path being drawn, several layers being picked, one layer shown by itself, or a group or frame that was gone into. */
function paintScope() {
  const pen = S.pen && S.pen.anchors.length > 1, only = !pen && !S.several && S.solo && at(S.solo.id), in1 = only || (!pen && !S.several && S.scope && at(S.scope)), b = $('#scope [data-act=leave]'); $('#scope').hidden = !pen && !S.several && !S.solo && !S.scope; $('#scope-p').hidden = !pen; $('#scope-in').hidden = pen || S.several; $('#scope-n').hidden = pen || !S.several;
  if (pen) $('#scope-p').textContent = S.pen.anchors.length > 2 ? 'Tap the first point to close, the last one to finish' : 'Tap the last point to finish'; if (in1) { $('#scope-w').textContent = only ? 'Only' : 'Inside'; $('#scope-name').textContent = in1.node.name; } if (S.several) $('#scope-n').textContent = S.sel.size ? `${S.sel.size} picked` : 'Tap to pick';
  b.textContent = pen || S.several ? 'Done' : only ? 'Show all' : 'Leave'; b.title = pen ? 'Done (Enter)' : S.several ? 'Done (Esc)' : only ? 'Show all layers (Esc)' : 'Leave (Esc)';
}
/** The first card: only in a drawing with nothing in it, until a tool is picked or anything is there. */
function paintStart() { $('#start').hidden = S.loading || S.started || S.tool !== 'select' || !!S.pen || hasWork(S.doc); }
const layerHandlers = {
  pick(id, add) { if (add) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); } else { S.sel = new Set([id]); } const f = at(id); S.scope = f && f.parent ? f.parent.id : null; blip(760); paintChrome(); draw(); },
  toggle(id, what) {
    const n = at(id).node;
    if (what === 'eye') change([{ op: 'show_nodes', page: S.page, ids: [id], hidden: !n.hidden }], { quiet: true });
    else if (what === 'lock') change([{ op: n.locked ? 'unlock_nodes' : 'lock_nodes', page: S.page, ids: [id] }], { quiet: true });
    else showOnly(S.solo && S.solo.id === id ? null : id);
    blip(600);
  },
  rename(id, name) { change([{ op: 'rename_node', page: S.page, id, name }], { quiet: true }); },
  move(id, parent, index) { change([{ op: 'reorder_node', page: S.page, id, parent, index }], { quiet: true }); blip(820); },
};
/** The side of the screen each card stands at. */
const DOCKS = { '#files': 'left', '#layers': 'left', '#sheet': 'right', '#params': 'right', '#boxcard': 'right' };
/** One card at a time at the right-hand side, and on a small screen one in all: opening a card closes the one in its place. */
function onlyCard(keepOpen) {
  const all = compact(), side = DOCKS[keepOpen], goes = (id) => id !== keepOpen && (all || (side === 'right' && DOCKS[id] === 'right') || (side && !DOCKS[id])); for (const id of ['#sheet', '#files', '#boxcard', '#gpop', '#dpop']) if (goes(id)) $(id).hidden = true;
  if (S.layers && goes('#layers')) { S.layers = false; $('#layers').hidden = true; } if (S.params && goes('#params')) { S.params = false; $('#params').hidden = true; } if (goes('#dpop')) S.dimSel = null; if (goes('#gpop')) S.guide = null; arrange();
}
/** The part of the window the bars and, unless told otherwise, the open cards leave for the drawing. */
function freeNow(cards = true) {
  const c = cv.getBoundingClientRect(), at = { left: [], top: [], right: [], bottom: [] }, up = upright(), low = lower(), flat = sheets(), put = (side, q) => { if (!$(q).hidden) at[side].push($(q).getBoundingClientRect()); }, open = flat && document.body.classList.contains('sheet');
  put('top', '#hr'); if (!up || !open) put(up ? 'bottom' : 'right', '#tbar'); if (low || !open) put('bottom', '#bot'); if (cards) for (const [q, side] of Object.entries(DOCKS)) put(low ? 'bottom' : flat ? 'left' : side, q); if (cards && flat) for (const q of ['#gpop', '#dpop']) put(low ? 'bottom' : 'left', q);
  return freeArea({ left: c.left, top: c.top, right: innerWidth, bottom: innerHeight }, at);
}
/** After a card opens or closes: the bars it stands in place of give way, and the notes, the Ask bar and the first card keep to the lane that is left. */
function arrange() {
  const b = document.body; b.classList.toggle('sheet', sheets() && [...Object.keys(DOCKS), '#gpop', '#dpop'].some((q) => !$(q).hidden));
  const l = upright() ? null : lane(freeNow(), innerWidth, { want: sheets() ? Infinity : 420 }); for (const k of ['left', 'right']) b.style.setProperty(k === 'left' ? '--l0' : '--l1', l ? Math.round(l[k]) + 'px' : '');
}
/** Put the small card of a guide or a dimension at a place on the screen, whole and clear of the bars; on a small screen it is a sheet and has its place already. */
function placeCard(card, x, y) { if (sheets()) { card.style.left = card.style.top = ''; return; } const f = freeNow(), w = card.offsetWidth, h = card.offsetHeight; card.style.left = Math.max(f.left + 8, Math.min(x, f.right - w - 8)) + 'px'; card.style.top = Math.max(f.top + 8, Math.min(y, f.bottom - h - 8)) + 'px'; }
/** The selection on the screen, in pixels of the window. */
const selOnScreen = () => { const b = sbox(selBox()), c = cv.getBoundingClientRect(); return { left: b.x0 + c.left, top: b.y0 + c.top, right: b.x1 + c.left, bottom: b.y1 + c.top }; };
/** What should stay in sight when a card opens, on the screen: what is picked, with the size written under it, or else everything on the page. */
function inSight() {
  if (S.sel.size) { const b = selOnScreen(); return { ...b, bottom: b.bottom + 30 }; }
  const all = boxesOf(workPage().nodes.filter((n) => !n.hidden)); if (sheets() || isEmpty(all)) return null; const b = sbox(all), c = cv.getBoundingClientRect(); return { left: b.x0 + c.left, top: b.y0 + c.top, right: b.x1 + c.left, bottom: b.y1 + c.top };
}
/** Open a card with `show`, and bring what should stay in sight out from under it if it was between the bars before. */
function openBeside(show) {
  const was = inSight(), before = S.cam, m0 = was && moveInto(was, freeNow(false), 0), seen = !!m0 && !m0.dx && !m0.dy; show(); if (!seen) return;
  const m = moveInto(inSight(), freeNow()); if (!m) { if (S.sel.size) S.cam = fitFree(selBox(), 38); else S.cam = fitFree(boxesOf(workPage().nodes.filter((n) => !n.hidden)), 24); } else if (m.dx || m.dy) S.cam = pan(S.cam, m.dx, m.dy); else return;
  if (!S.sel.size) S.back = { from: before, to: S.cam }; viewChanged();
}
/** A card that moved the whole drawing aside gives the view back when it closes, unless it has been moved since. */
function viewBack() { const b = S.back; S.back = null; if (b && S.cam === b.to && !S.sel.size) { S.cam = b.from; viewChanged(); } }
const cameFrom = {}; // the control a card was opened from: with the keyboard in use it has it again when the card closes
const arrive = (q) => { const f = document.activeElement, c = $(q); if (!keyed || coarse() || (f && c.contains(f))) return; cameFrom[q] = f; const all = [...c.querySelectorAll('input,select,button')].filter((x) => !x.disabled && !x.closest('[hidden]') && !/^(file|color)$/.test(x.getAttribute('type') || '')), to = all.find((x) => !x.matches('button')) || all[0]; if (to) to.focus(); };
const depart = (q) => { const f = cameFrom[q], c = $(q); delete cameFrom[q]; if (!c.contains(document.activeElement)) return; document.activeElement.blur(); if (keyed && f && f !== document.body && f.isConnected) f.focus(); };

// ───────── the row of choices beside the selection, and the menu at the cursor (both read from ACTIONS)
function ctx() {
  const ids = () => [...S.sel], one = (r) => { if (r) { S.sel = new Set([r.steps[0].op.id]); paintChrome(); draw(); } };
  return {
    sel: ids(), nodes: selNodes(), locked: canvasLocked, touch: coarse(), several: S.several, list: () => scopeList(workPage(), S.scope), pages: () => S.doc.pages.length,
    setTool, openBox, duplicate: () => { const sheet = topIds().some(isSheet), d = sheet ? { dx: besideSheets(selBox()), dy: 0 } : { dx: copyStep(), dy: copyStep() }, r = change([{ op: 'duplicate_nodes', page: S.page, ids: ids(), ...d }]); if (r) S.sel = new Set(r.steps[0].op.ids.map((id) => r.steps[0].op.map[id])); paintChrome(); if (r && sheet) bringToView([...S.sel]); draw(); },
    copy: () => copyNow(true), cut: () => cutNow(true), paste: () => pasteClip(), canPaste: () => !!S.clip || !!store.get('clip', null),
    group: () => one(change([{ op: 'group_nodes', page: S.page, ids: ids() }])),
    ungroup: () => { const ids = topIds(), groups = ids.map((id) => at(id).node).filter((n) => n.type === 'group'), next = ids.flatMap((id) => { const n = at(id).node; return n.type === 'group' ? n.children.map((k) => k.id) : [id]; }); if (change(groups.map((n) => ({ op: 'ungroup', page: S.page, id: n.id })))) { S.sel = new Set(next); paintChrome(); draw(); } },
    turnBy: (by) => change([{ op: 'turn_nodes', page: S.page, ids: ids(), by }]), mirror: (axis) => change([{ op: 'mirror_nodes', page: S.page, ids: ids(), axis }]),
    turn: () => { const n = selNodes()[0]; change([{ op: 'set_box', page: S.page, id: n.id, x: n.x, y: n.y, w: n.h, h: n.w }]); },
    restack: (to) => { const fs = topIds().map(at).sort((a, b) => (to === 'front' ? a.index - b.index : b.index - a.index)); change(fs.map((f) => ({ op: 'reorder_node', page: S.page, id: f.node.id, parent: f.parent ? f.parent.id : null, index: to === 'front' ? f.list.length - 1 : 0 })), { quiet: true }); }, // one after another, so that they keep their order among themselves
    lock: (on) => change([{ op: on ? 'lock_nodes' : 'unlock_nodes', page: S.page, ids: ids() }], { quiet: true }),
    hide: () => { change([{ op: 'show_nodes', page: S.page, ids: ids(), hidden: true }]); S.sel.clear(); paintChrome(); draw(); },
    selectAll: () => { S.sel = new Set(scopeList(workPage(), S.scope).filter((n) => !n.hidden && !n.locked).map((n) => n.id)); paintChrome(); draw(); },
    enter: () => { const n = selNodes()[0]; S.scope = n.id; S.sel.clear(); paintChrome(); draw(); },
    remove: () => { if (change([{ op: 'remove_nodes', page: S.page, ids: ids() }])) { S.sel.clear(); paintChrome(); draw(); } },
    zoomSel: () => { const b = selBox(); if (!isEmpty(b)) { S.cam = fitFree(b, 60); viewChanged(); } },
    zoomFit, zoom100: () => { S.cam = zoomTo(S.cam, S.view); viewChanged(); },
    edit: () => startEdit(ids()[0]), pickSeveral: () => pickSeveral(), toPath: () => toPath(),
    anchor: () => (S.edit && S.anchor !== null && S.anchor !== undefined ? S.anchor : null),
    join: joinRuns, apart: () => takeApart(ids()[0]),
    combine: (how) => one(change([{ op: 'combine', page: S.page, ids: ids(), how }], { help: how === 'subtract' ? fromLargest : null })),
    inFrame: () => S.sel.size === 1 && at(ids()[0])?.parent?.type === 'frame',
    align: (how) => { const nodes = selNodes(), bs = nodes.map(boxOf), ref = nodes.length > 1 ? selBox() : boxOf(at(nodes[0].id).parent); moveEach(nodes, alignMoves(bs, how, ref)); },
    distribute: (axis) => { const nodes = selNodes(); moveEach(nodes, distributeMoves(nodes.map(boxOf), axis)); },
    toggleLayers: () => { S.layers = !S.layers; store.set('layers', S.layers); if (S.layers) onlyCard('#layers'); paintChrome(); },
    con: (t) => conOps(t), constrain, toggleAsk: () => toggleAsk(), toggleParams: () => toggleParams(), addPage, renamePage, deletePage,
    showKeys, newDrawing, openFile: () => $('#fpick').click(), saveHere, saveCopy, exportSheet: () => toggleFiles(true, true),
    print: () => { finishAll(); toggleFiles(true, true); note('Save a PDF and print that at 100%: it is true size.', { act: ['Save a PDF', () => exportNow('pdf')], stay: true }); },
  };
}
/** How far a copy lands from what was copied: a step of the grid, or as many as it takes to be seen at this zoom. */
const copyStep = () => { const g = S.doc.grid.size, k = 10 / (g * S.cam.z); return k > 1 ? g * roundly(k, true) : g; };
/** A frame on the page itself: a copy of one goes beside the others, as two drawings cannot be read through each other. */
const isSheet = (id) => { const f = at(id); return !!f && f.node.type === 'frame' && !f.parent; };
function besideSheets(b) { const g = S.doc.grid.size, gap = Math.max(1, Math.ceil((b.x1 - b.x0) / 10 / g)) * g; return clearOf(b, page().nodes.filter((n) => n.type === 'frame' && !n.hidden).map(boxAt), gap); }
/** When nothing is left because the large shape lies over the small ones: a way to put it under them and subtract all the same. */
function fromLargest(e) {
  const big = largest(selNodes()), f = at(big.id), low = Math.min(...[...S.sel].map((id) => at(id).index)); if (f.index === low || !/to the back first/.test(e.message)) return null;
  return [`Subtract from ${big.name}`, () => { const r = change([{ op: 'reorder_node', page: S.page, id: big.id, parent: f.parent ? f.parent.id : null, index: low }, { op: 'combine', page: S.page, ids: [...S.sel], how: 'subtract' }]); if (r) { S.sel = new Set([r.steps[1].op.id]); paintChrome(); draw(); } }];
}
/** Move each layer by its own amount, as one change (one undo). */
function moveEach(nodes, moves) {
  const ops = nodes.map((n, i) => ({ op: 'move_nodes', page: S.page, ids: [n.id], dx: moves[i].dx, dy: moves[i].dy })).filter((o) => Math.abs(o.dx) > 1e-12 || Math.abs(o.dy) > 1e-12);
  if (!ops.length) { note('Already lined up.'); return; } change(ops, { quiet: true });
}
/** Do one thing from the list. Picking several ends with the first thing done to what was picked. */
function perform(a, c = ctx()) { a.run(c); if (S.several && !['View', 'Select', 'Tools'].includes(a.group) && !['copy', 'size', 'style'].includes(a.id)) { S.several = false; paintChrome(); } blip(760); }
function runAction(id) { const a = ACTIONS.find((x) => x.id === id), c = ctx(); if (a && a.when(c)) { perform(a, c); return true; } return false; }
/** Every tap adds a layer or takes it away, until Done. */
function pickSeveral(on = !S.several) { if (on && S.tool !== 'select') setTool('select'); if (on) { S.edit = null; S.anchor = null; closeBoxCard(); } S.several = on; paintChrome(); draw(); }
function toggleOne(id) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); paintChrome(); draw(); blip(S.sel.has(id) ? 760 : 560); }
/** The open lines among what is picked, each run that meets end to end as one outline. What is closed already, and lines that meet no other, stay as they are. */
function joinRuns() {
  const open = selNodes().filter((n) => n.type === 'path' && !n.closed), { runs, alone } = runsOf(open.map((n) => n.anchors)), r = change((runs.length ? runs : [open.map((_, i) => i)]).map((run) => ({ op: 'join_paths', page: S.page, ids: run.map((i) => open[i].id) })), { quiet: runs.length > 1 }); if (!r) return;
  S.sel = new Set(r.steps.map((q) => q.op.id)); paintChrome(); draw(); const left = alone.length ? ` ${alone.length === 1 ? '1 line meets' : `${alone.length} lines meet`} no other, so ${alone.length === 1 ? 'it stays' : 'they stay'} as ${alone.length === 1 ? 'it is' : 'they are'}.` : '';
  if (runs.length > 1 || left) note(`${runs.length === 1 ? `${r.log[0]}.` : `${runs.reduce((n, q) => n + q.length, 0)} lines joined into ${runs.length} outlines.`}${left}${r.said.map((w) => ` ${w}.`).join('')}`, { undo: true });
}
/** Rectangles and ellipses as paths, whose points can be moved. */
function toPath(ids = selNodes().filter((n) => n.type === 'rect' || n.type === 'ellipse').map((n) => n.id)) { const r = change([{ op: 'to_path', page: S.page, ids }], { quiet: true }); if (!r) return; if (ids.length === 1) startEdit(ids[0]); if (ids.length > 1 || r.said.length) note([r.log[0], ...r.said].join('. ') + '.', true); }
let rowIs = ''; // the choices the row has now: with the same ones it stays as it is, and so does the keyboard's place in it
function paintRow() {
  const row = $('#selrow'), c = ctx(), acts = S.sel.size && !(S.drag && ['move', 'resize'].includes(S.drag.kind)) ? ACTIONS.filter((a) => a.row && a.when(c) && (!a.inRow || a.inRow(c))) : [], had = row.contains(document.activeElement) ? document.activeElement.dataset.action : null;
  if (!acts.length) { rowIs = ''; row.textContent = ''; row.hidden = true; if (had) cv.focus(); return; } row.hidden = false;
  const is = acts.map((a) => a.id).join(); if (is !== rowIs) {
    rowIs = is; row.textContent = ''; const strip = el('div', 'strip'); row.append(strip); strip.addEventListener('scroll', () => fade(strip));
    for (const a of acts) { const b = el('button', 'ib' + (a.danger ? ' danger' : ''), icon(a.row), { type: 'button', 'aria-label': a.label, title: `${a.label} (${keyWords(a.key, MAC)})` }); b.dataset.action = a.id; strip.append(b); }
    const more = el('button', 'ib', icon('more'), { type: 'button', 'aria-label': 'More choices', title: 'More choices', 'aria-haspopup': 'menu' }); more.dataset.action = 'more'; row.append(more);
    if (had) (row.querySelector(`[data-action=${had}]`) || more).focus();
  }
  placeRow();
}
/** The choices that do not fit are scrolled to: the side where there are more fades. */
const fade = (s) => { const over = s.scrollWidth - s.clientWidth; s.classList.toggle('fl', over > 1 && s.scrollLeft > 1); s.classList.toggle('fr', over > 1 && s.scrollLeft < over - 1); };
function placeRow() {
  const row = $('#selrow'); if (row.hidden || !S.sel.size) return; const f = freeNow(), c = cv.getBoundingClientRect(); row.style.maxWidth = f.right - f.left - 16 + 'px'; const r = row.getBoundingClientRect();
  const lies = [...dimHits.map(({ box: q }) => ({ left: q.x0 + c.left, top: q.y0 + c.top, right: q.x1 + c.left, bottom: q.y1 + c.top })), ...['#note', '#scope', '#ask', '#dpop', '#gpop'].filter((q) => !$(q).hidden).map((q) => $(q).getBoundingClientRect())];
  const p = beside(selOnScreen(), { w: r.width, h: r.height }, f, lies); row.style.left = Math.round(p.x) + 'px'; row.style.top = Math.round(p.y) + 'px'; fade(row.firstChild);
}
// ── menus: one way to make them, with the arrow keys, Home and End, and the key each item has
let menuFrom = null, keyed = false; // keyed: the last thing pressed was a key, so a menu starts with its first item marked
/** A finger held down has done its work when a menu or a name appears: the click that may follow when it lifts is not a press on what is under it then. */
let spent = 0;
const isSpent = (e) => e.detail > 0 && performance.now() < spent;
document.addEventListener('pointerdown', () => { spent = 0; keyed = false; }); for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { if (spent === Infinity) spent = performance.now() + 700; });
/** A finger has no pointer to rest on a button: held there, it reads the button's name. */
let naming = 0; const says = el('div', 'glass', null, { id: 'says', role: 'status', hidden: '' }); document.body.append(says); const hush = () => { clearTimeout(naming); says.hidden = true; };
document.addEventListener('pointerdown', (e) => {
  hush(); const b = e.pointerType === 'touch' && e.target.closest && e.target.closest('.ib,.lb'), name = b && b.getAttribute('aria-label'); if (!name || b.matches('.top0 .ib') || (upright() && b.closest('#tbar'))) return;
  naming = setTimeout(() => { spent = Infinity; says.textContent = name; says.hidden = false; const r = b.getBoundingClientRect(), w = says.offsetWidth, h = says.offsetHeight; says.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) + 'px'; says.style.top = (r.top > h + 16 ? r.top - h - 8 : r.bottom + 8) + 'px'; }, 450);
});
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, hush); document.addEventListener('scroll', hush, true);
function openMenu(id, place) {
  closeMenus(); menuFrom = document.activeElement; const m = el('div', 'menu glass', null, { role: 'menu', tabindex: -1 }); m.id = id; let into = m;
  const item = (label, key, run, o = {}) => { const b = el('button', (o.danger ? 'danger' : '') + (o.on ? ' on' : ''), [el('span', o.icon ? 'pic' : '', o.icon ? [icon(o.icon), label] : label), el('kbd', '', key ? keyWords(key, MAC) : '')], { type: 'button', role: o.on === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': o.on }); if (o.data) Object.assign(b.dataset, o.data); if (run) b.addEventListener('click', (e) => { if (isSpent(e)) return; closeMenus(); run(); }); into.append(b); return b; };
  const space = () => { if (m.childElementCount) m.append(el('div', 'msep')); };
  const put = () => { const r = m.getBoundingClientRect(), [x, y] = place(r); m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px'; m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px'; };
  /** Items behind one name; one such part is open at a time. */
  const fold = (name, fill) => {
    const box = el('div', 'mbox', null, { role: 'group', 'aria-label': name }), head = el('button', 'fold', [el('span', '', name), icon('right', 's')], { type: 'button', role: 'menuitem', 'aria-expanded': 'false' }); box.hidden = true;
    head.addEventListener('click', (e) => { if (isSpent(e)) return; const on = box.hidden; for (const q of m.querySelectorAll('.fold')) q.setAttribute('aria-expanded', String(on && q === head)); for (const q of m.querySelectorAll('.mbox')) q.hidden = !(on && q === box); put(); blip(700); }); m.append(head, box); into = box; fill(); into = m;
  };
  m.addEventListener('keydown', (e) => {
    const all = [...m.querySelectorAll('button')].filter((b) => !b.closest('.mbox')?.hidden), i = all.indexOf(document.activeElement), on = all[i], open = on?.classList.contains('fold') && on.getAttribute('aria-expanded') === 'true';
    if (on?.classList.contains('fold') && e.key === (open ? 'ArrowLeft' : 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); on.click(); return; }
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: Math.max(i, 0) - 1, ArrowLeft: Math.max(i, 0) - 1, Home: 0, End: all.length - 1 }[e.key]; if (to === undefined) { if (e.key === 'Tab') closeMenus(); return; } e.preventDefault(); e.stopPropagation(); all[(to + all.length) % all.length].focus();
  });
  return { m, item, space, fold, show() { document.body.append(m); put(); (keyed ? m.querySelector('button') : m)?.focus(); S.menuAt = performance.now(); blip(740); } };
}
/** Everything that can be done here. What is used most stands open, the rest is behind the name of its set. */
function cursorMenu(where) {
  const c = ctx(), { m, item, space, fold, show } = openMenu('cmenu', () => where), some = S.sel.size > 0, can = ACTIONS.filter((a) => a.when(c) && a.id !== 'keys'), add = (acts) => { for (const a of acts) item(a.label, a.key, null, { danger: a.danger, data: { action: a.id } }); }, part = (acts) => { if (acts.length) { space(); add(acts); } }, by = (...ids) => can.filter((a) => ids.includes(a.id));
  const of = (g) => can.filter((a) => a.group === g && a.id !== 'delete' && !(some && a.id === 'style' && !a.inRow(c))); // one layer's card has its fill and stroke too
  part(some ? [...of('Edit'), ...by('enter', 'unlock', 'several')] : of('Edit')); const sets = (some ? ['Turn', 'Align', 'Combine', 'Constrain', 'Shape', 'Arrange'] : ['Tools']).filter((g) => of(g).length || (g === 'Arrange' && some)); if (sets.length) space();
  for (const g of sets) fold(g, () => add(g === 'Arrange' ? [...of(g), ...by('lock', 'hide', 'zoom-sel')] : of(g)));
  part(some ? by('delete') : of('Select')); if (!some) part(of('View'));
  if (some) { const sub = el('div', 'mtags', null, { role: 'group', 'aria-label': 'Colour tag' }); for (const t of [null, ...TAGS]) { const dot = el('i'), b = el('button', '', dot, { type: 'button', title: t ? `Tag ${t}` : 'No tag', 'aria-label': t ? `Tag ${t}` : 'No tag' }); b.dataset.tag = t || ''; dot.style.background = t ? `rgb(${TAG_RGB[t]})` : 'transparent'; sub.append(b); } m.append(sub); }
  show();
}
/** The tools a phone has no room for, behind the last one of its row. */
function toolsMenu() {
  const b = $('#toolsb').getBoundingClientRect(), { item, show } = openMenu('tmenu', (r) => [b.right - r.width, b.top - r.height - 12]), narrow = matchMedia('(max-width:339px)').matches;
  for (const t of document.querySelectorAll('#tbar [data-tool]')) if (t.classList.contains('more') || (narrow && t.classList.contains('tight'))) item(t.querySelector('span').textContent, '', null, { on: t.dataset.tool === S.tool, icon: t.querySelector('use').getAttribute('href').slice(3), data: { tool: t.dataset.tool } }); show();
}
function closeMenus(back = false) { for (const id of ['#zmenu', '#cmenu', '#pmenu', '#tmenu']) { const z = $(id); if (z) { z.remove(); if (back && menuFrom && menuFrom.isConnected) menuFrom.focus(); } } menuFrom = null; }
function showKeys() {
  const k = $('#keys'), list = $('#keylist'); list.textContent = ''; const row = (l, key) => list.append(el('div', 'krow', [el('span', '', l), el('kbd', '', keyWords(key, MAC))]));
  for (const g of [...new Set(ACTIONS.map((a) => a.group))]) { list.append(el('h3', 'mono', g)); for (const a of ACTIONS) if (a.group === g) row(a.label, a.key); }
  list.append(el('h3', 'mono', 'Moving about')); for (const [l, key] of [['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Shift+Z'], ['Nudge', 'Arrows (Shift: 10 times)'], ['Pan', 'Space and drag, wheel'], ['Zoom', 'Ctrl+wheel, pinch'], ['Measure to what is under the pointer', 'Hold Alt'], ['Leave a group or frame', 'Esc']]) row(l, key);
  k.hidden = false; k.querySelector('button').focus();
}

// ───────── pages
const goPage = (id) => { if (S.pen && id !== S.page) finishAll(); S.page = id; S.several = false; S.back = null; S.sel.clear(); S.scope = null; S.solo = null; S.edit = null; S.anchor = null; closeGuide(); closeBoxCard(); closeDim(); };
/** After going to another page: when nothing of it would be in sight, all of it is shown. */
function seePage() { const b = boxesOf(page().nodes.filter((n) => !n.hidden)), v = visible(S.cam, S.view); if (!isEmpty(b) && (b.x0 > v.x1 || b.x1 < v.x0 || b.y0 > v.y1 || b.y1 < v.y0)) zoomFit(); }
function addPage() { finishAll(); const r = change([{ op: 'add_page', after: S.page }]); if (r) { goPage(r.steps[0].op.id); paintChrome(); zoomFit(); } }
function renamePage() { question({ title: 'Rename this page', input: { value: real().name, label: 'Page name' }, buttons: [{ label: 'Rename', main: true, run: (v) => (v.trim() ? void (v.trim() !== real().name && change([{ op: 'rename_page', id: S.page, name: v }])) : 'A page needs a name.') }, { label: 'Cancel', quiet: true }] }); }
function deletePage() {
  const p = real(), n = count(p.nodes), i = S.doc.pages.indexOf(p), next = (S.doc.pages[i + 1] || S.doc.pages[i - 1] || p).id, go = () => { if (change([{ op: 'remove_page', id: p.id }])) { goPage(next); paintChrome(); zoomFit(); } };
  if (S.doc.pages.length < 2) { note('A drawing keeps at least one page.'); return; } if (!n) { go(); return; }
  question({ title: `Delete ${p.name}?`, text: `${n === 1 ? 'The layer' : `The ${n} layers`} on it ${n === 1 ? 'goes' : 'go'} too. Undo brings the page back.`, buttons: [{ label: 'Cancel', quiet: true }, { label: 'Delete', danger: true, run: go }] });
}
function pageMenu() {
  const b = $('#pageb').getBoundingClientRect(), { item, space, show } = openMenu('pmenu', (r) => [b.left + b.width / 2 - r.width / 2, b.top - r.height - 12]), c = ctx();
  if (S.doc.pages.length > 1) for (const p of S.doc.pages) item(p.name, '', () => { goPage(p.id); viewChanged(); paintChrome(); seePage(); }, { on: p.id === S.page });
  space(); for (const a of ACTIONS) if (a.group === 'Page' && a.when(c)) item(a.label, a.key, null, { danger: a.danger, data: { action: a.id } }); show();
}

// ───────── copy, cut and paste
/** The picked layers onto the clipboard: as layers for Draft, as SVG for anything else. `own` is a menu's copy, which has no clipboard event to write into. */
function copyNow(own = false, e = null, cut = false) {
  const c = copyLayers(S.doc, page(), [...S.sel]); if (!c) return false; const svg = toSVG(c.nodes, { title: S.doc.name }), text = JSON.stringify(c);
  S.clip = { ...c, svg, text, put: cut ? {} : { [S.doc.id + S.page]: 0 } }; store.set('clip', text.length < 2e6 ? { text, svg } : null);
  if (e && e.clipboardData) { e.preventDefault(); e.clipboardData.setData('text/plain', svg); e.clipboardData.setData(CLIP_TYPE, text); } else if (own && navigator.clipboard) navigator.clipboard.writeText(svg).catch(() => {});
  if (!cut) note(`${c.nodes.length === 1 ? c.nodes[0].name : `${c.nodes.length} layers`} copied.${c.cut ? ` ${c.cut === 1 ? 'A dimension or constraint that also holds' : `${c.cut} dimensions or constraints that also hold`} other layers ${c.cut === 1 ? 'is' : 'are'} left behind.` : ''}`); blip(880); return true;
}
function cutNow(own = false, e = null) {
  const gone = [...S.sel]; if (gone.some(canvasLocked)) { if (e) e.preventDefault(); note('A locked layer cannot be cut. Unlock it first.', { bad: true }); return; }
  const inIt = new Set([...deepIds(topIds())]), tied = (real().constraints || []).filter((c) => { const n = c.refs.filter((r) => inIt.has(nodeOfRef(r))).length; return n && n < c.refs.length; }), dims = tied.every((c) => DIM_TYPES.includes(c.type)) ? 'dimension' : 'constraint', name = gone.length === 1 ? at(gone[0]).node.name : 'the layers';
  const r = copyNow(own, e, true) && change([{ op: 'remove_nodes', page: S.page, ids: gone }], { quiet: true }); if (!r) return; S.sel.clear(); note(['Cut', ...r.said, tied.length ? `Paste puts ${name} back, without ${tied.length === 1 ? `that ${dims}` : `those ${dims}s`}` : 'Paste puts it back, here or on another page'].join('. ') + '.', true); paintChrome(); draw();
}
const ownClip = (text, svg) => { if (S.clip && S.clip.text === text) return S.clip; const c = readClip(text); if (c) S.clip = { ...c, svg, text, put: { [c.doc + c.page]: 0 } }; return c ? S.clip : null; };
/** The layers of the last copy, which may have been made in another window of Draft. With `svg`, only if that is what was copied. */
function lastClip(svg = null) { if (svg !== null && S.clip && S.clip.svg === svg) return S.clip; const k = store.get('clip', null); return k && (svg === null || k.svg === svg) ? ownClip(k.text, k.svg) : svg === null ? S.clip : null; }
/** Whether the person has gone into a frame that takes layers in. */
const scopedFrame = () => { const f = S.scope && at(S.scope); return !!f && f.node.type === 'frame' && !f.locked && !f.hidden && !isOut(S.scope); };
function pasteClip(c = lastClip()) {
  if (!c) return; const where = S.doc.id + S.page, times = c.put[where] === undefined ? 0 : c.put[where] + 1, d = pasteShift({ ...c, doc: S.doc.id, page: S.page }, { doc: S.doc.id, page: S.page, view: visible(S.cam, S.view), step: c.nodes.some((n) => n.type === 'frame') ? 0 : copyStep(), times }), b = boxesOf(c.nodes), sheet = !scopedFrame() && c.nodes.some((n) => n.type === 'frame'); if (sheet) d.dx += besideSheets(shift(b, d.dx, d.dy)); const mid = [(b.x0 + b.x1) / 2 + d.dx, (b.y0 + b.y1) / 2 + d.dy];
  const into = scopedFrame() ? S.scope : isEmpty(b) || c.nodes.some((n) => n.type === 'frame') ? undefined : parentAt(mid);
  const r = change([{ op: 'paste_nodes', page: S.page, parent: into, nodes: c.nodes, constraints: c.constraints, ...d }], { quiet: true }); if (!r) return;
  c.put[where] = times; if (into !== S.scope) S.scope = null; S.sel = new Set(r.steps[0].op.nodes.map((n) => n.id)); note(r.log[0] + '.', true); paintChrome(); if (sheet || c.doc !== S.doc.id || c.page !== S.page) bringToView([...S.sel]); draw(); blip(900);
}

// ───────── tools
function setTool(t, keepIt = false) { if (t !== 'select') S.several = false; S.dimPick = null; S.dimHover = null; if (S.pen && t !== 'pen') finishPen(false); if (S.edit) { S.edit = null; S.anchor = null; } closeText(); S.keepTool = t !== 'select' && (keepIt || (S.tool === t && t !== 'select' && !S.keepTool && S.lastToolTap && performance.now() - S.lastToolTap < 600)); S.tool = t; S.lastToolTap = performance.now(); cv.style.cursor = toolCursor(); if (t !== 'select') S.started = true; paintChrome(); }
const toolDone = () => { if (!S.keepTool) setTool('select'); };
/** The frame size people use most: the last one they made, then A4. It is remembered on this device. */
const lastSize = () => { const r = S.recent[0]; return r && PRESET[r] ? PRESET[r] : r && r.w ? r : PRESET.a4; };
function remember(sizeOrPreset) { S.recent = [sizeOrPreset, ...S.recent.filter((x) => JSON.stringify(x) !== JSON.stringify(sizeOrPreset))].slice(0, 4); store.set('recent', S.recent); }

// ───────── the guide card
function openGuide(id, where) {
  S.guide = id; const pop = $('#gpop'); pop.hidden = false; paintGuide();
  onlyCard('#gpop'); placeCard(pop, where[0] + 12, where[1] + 12); enter($('#gp-pos')); draw();
}
function paintGuide() {
  const g = page().guides.find((q) => q.id === S.guide); if (!g) return closeGuide();
  $('#gp-t').textContent = `${g.axis === 'x' ? 'Vertical' : 'Horizontal'} guide${g.frame && at(g.frame) ? ' in ' + at(g.frame).node.name : ''}${g.locked ? ' · locked' : ''}`;
  if (document.activeElement !== $('#gp-pos')) fill($('#gp-pos'), fmt(g.pos));
  $('#gp-lock').textContent = g.locked ? 'Unlock' : 'Lock'; $('#gp-del').disabled = !!g.locked; $('#gp-pos').disabled = !!g.locked;
}
function closeGuide() { S.guide = null; if ($('#gpop').contains(document.activeElement)) document.activeElement.blur(); $('#gpop').hidden = true; $('#gp-err').hidden = true; $('#gp-pos').classList.remove('bad'); arrange(); draw(); }
function setGuideFromField() {
  const g = page().guides.find((q) => q.id === S.guide); if (!g) return;
  if (!touched($('#gp-pos'))) { blip(880); return; } const r = parseLength($('#gp-pos').value, unit());
  if (r.error) { $('#gp-err').textContent = r.error; $('#gp-err').hidden = false; $('#gp-pos').classList.add('bad'); return; }
  $('#gp-err').hidden = true; $('#gp-pos').classList.remove('bad'); const said = readAs($('#gp-pos').value, unit()); if (r.mm !== g.pos && !change([{ op: 'move_guide', id: g.id, pos: r.mm }])) return; fill($('#gp-pos'), fmt(r.mm)); if (said) note(said, { stay: true, undo: true }); blip(880);
}

// ───────── the position and size card, its style, and a frame's preset and layout grid. With several layers picked, or a group, the numbers
// are those of all of it together, and a style goes to every shape in it.
function openBox(focus = 'w') {
  if (!S.sel.size) return; openBeside(() => { $('#boxcard').hidden = false; paintBox(); onlyCard('#boxcard'); paintChrome(); });
  const q = focus === 'grids' ? '#bx-gkind' : focus === 'off' ? '#bx-offby' : focus === 'fil' ? '#bx-filr' : focus === 'turn' ? '#bx-turnby' : focus === 'fill' ? (boxStyle().fills.length ? '#bx-fillhex' : '#bx-fillon') : '#bx-' + focus, f = $(q);
  if (keyed && !cameFrom['#boxcard']) cameFrom['#boxcard'] = document.activeElement; if (f) enter(f);
}
/** Says so when the picked layer is drawn in another colour than the one the card names. */
function paintShown() { const is = S.sel.size === 1 && adapted.has([...S.sel][0]), q = $('#bx-shown'); if (is) $('#bx-shown-t').textContent = colours.light ? 'Shown darker here' : 'Shown lighter here'; if (q.hidden === is) { q.hidden = !is; if (!is) { $('#tip-shown').hidden = true; q.querySelector('button').setAttribute('aria-expanded', 'false'); } } }
/** The shapes a style goes to: all: every one picked or in a picked group; fills and strokes: those that have one; filled: those that can have a fill, as an open path has no inside; inked: those that can have a stroke. */
function boxStyle() { const all = styled(page(), [...S.sel]), fills = all.filter((n) => n.fill), strokes = all.filter((n) => n.stroke); return { all, fills, strokes, filled: all.filter((n) => n.type !== 'path' || n.closed), inked: all.filter((n) => n.type !== 'text' && n.type !== 'frame') }; }
/** What all of them share, or undefined where they differ. */
const shared = (list, f) => { const v = list.length ? f(list[0]) : undefined; return list.every((n) => f(n) === v) ? v : undefined; };
/** `all`: also the field that has the keyboard, after what was typed in it is done or refused. */
function paintBox(all = false) {
  const ns = selNodes(), n = ns[0], card = $('#boxcard'); if (!n) { card.hidden = true; return; }
  const b = S.sel.size === 1 ? boxOf(n) : selBox(), one = ns.length === 1, locked = ns.some((q) => canvasLocked(q.id)), st = boxStyle(), only = one && st.all[0] === n;
  const set = (id, v) => { const f = $(id); if (!all && document.activeElement === f) return; fill(f, v === undefined ? '' : v); f.placeholder = v === undefined ? 'Mixed' : ''; f.classList.remove('bad'); }, off = (id, is) => { $(id).disabled = is; };
  const all1 = ns.map(boxOf), each = (a, z) => shared(all1, (q) => (isEmpty(q) ? '' : fmt(q[z] - q[a], false))), round = ns.every(circleOf);
  for (const [k, v] of [['x', b.x0], ['y', b.y0], ['w', b.x1 - b.x0], ['h', b.y1 - b.y0]]) { const ok = Number.isFinite(v); set('#bx-' + k, !ok ? '' : k === 'w' ? each('x0', 'x1') : k === 'h' ? each('y0', 'y1') : fmt(v, false)); off('#bx-' + k, locked || !ok); }
  for (const [q, short, long] of [['#bx-wf', round ? 'Diameter' : 'W', round ? 'Diameter' : 'Width'], ['#bx-hf', 'H', 'Height']]) { $(`${q} span`).textContent = short + (one ? '' : ' each'); $(`${q} input`).setAttribute('aria-label', long + (one ? '' : ' of each')); } // several layers each take the size that is typed
  if (round && document.activeElement === $('#bx-h')) $('#bx-w').focus(); $('#bx-hf').hidden = round; $('#bx-wf').classList.toggle('both', round);
  $('#bx-t').textContent = (one ? n.name : `${ns.length} layers`) + (locked ? ' · locked' : ''); card.setAttribute('aria-label', one ? 'Position and size' : 'Position, size and style of the picked layers');
  const frame = one && n.type === 'frame', pr = $('#bx-preset'); pr.hidden = !frame; pr.disabled = locked;
  if (!pr.options.length) { pr.append(new Option('Custom size', '')); for (const g of PRESETS) { const og = document.createElement('optgroup'); og.label = g.group; for (const p of g.items) og.append(new Option(p.name, p.id)); pr.append(og); } }
  pr.value = frame && n.preset && PRESET[n.preset] && Math.abs(PRESET[n.preset].w - n.w) < 1e-6 && Math.abs(PRESET[n.preset].h - n.h) < 1e-6 ? n.preset : '';
  const lg = frame && (n.grids || [])[0], gk = $('#bx-gkind'); $('#bx-grids').hidden = !frame; gk.disabled = locked;
  if (document.activeElement !== gk) gk.value = lg ? lg.kind : '';
  $('#bx-gnum').hidden = !lg || lg.kind === 'square'; $('#bx-gsq').hidden = !lg || lg.kind !== 'square';
  if (lg && lg.kind !== 'square') for (const [k, v] of [['count', String(lg.count)], ['gutter', fmt(lg.gutter, false)], ['margin', fmt(lg.margin, false)]]) set('#bx-g' + k, v);
  if (lg && lg.kind === 'square') set('#bx-gsize', fmt(lg.size, false));
  // fill and stroke (a frame takes a fill only), the kind of line, corners for rectangles, letters for text
  $('#bx-style').hidden = !st.all.length; $('#bx-fillrow').hidden = !st.filled.length;
  for (const [k, has, no] of [['fill', st.fills, only && n.type === 'text'], ['stroke', st.strokes, false]]) { // what they have, its colour in words, and one button that takes it off or puts it on
    const b = $(`#bx-${k}on`), is = has.length > 0, say = is ? `Remove the ${k}` : `Add a ${k}`, c = shared(has, (q) => q[k].color); $(`#bx-${k}hue`).hidden = $(`#bx-${k}pc`).hidden = !is; b.hidden = no; b.disabled = locked; b.setAttribute('aria-label', say); b.title = say; b.querySelector('use').setAttribute('href', is ? '#i-x' : '#i-plus');
    for (const q of [`#bx-${k}`, `#bx-${k}hex`, k === 'fill' ? '#bx-fillop' : '#bx-sw']) off(q, !is || locked); if (is) { set(`#bx-${k}`, (c || has[0][k].color).toLowerCase()); set(`#bx-${k}hex`, c && c.toUpperCase()); }
  }
  const op = shared(st.fills, (q) => Math.round(q.fill.opacity * 100)), sw = shared(st.strokes, (q) => q.stroke.width), kind = shared(st.strokes, (q) => lineKind(q.stroke)), ds = $('#bx-dash'), texts = ns.every((q) => q.type === 'text'), rects = ns.every((q) => q.type === 'rect');
  set('#bx-fillop', st.fills.length ? op === undefined ? undefined : String(op) : ''); $('#bx-strokerow').hidden = !st.inked.length; set('#bx-sw', st.strokes.length ? sw === undefined ? undefined : fmt(sw) : '');
  $('#bx-dashrow').hidden = !st.strokes.length; ds.disabled = locked; { const odd = kind === undefined ? 'Mixed' : kind === 'other' ? 'Its own dashes' : ''; const last = ds.options[ds.options.length - 1]; if (last.value === '' && last.textContent !== odd) last.remove(); if (odd && ds.options[ds.options.length - 1].value !== '') ds.append(new Option(odd, '')); ds.value = odd ? '' : kind || 'solid'; }
  const rad = shared(ns, (q) => q.radius || 0); $('#bx-radrow').hidden = !rects; set('#bx-rad', rects ? rad === undefined ? undefined : fmt(rad, false) : ''); off('#bx-rad', locked);
  const shape = one && ['rect', 'ellipse', 'path'].includes(n.type), fil = one && S.edit === n.id && S.anchor !== null && S.anchor !== undefined;
  $('#bx-off').hidden = !shape; set('#bx-offby', fmt(offsetBy(), false)); off('#bx-offby', locked);
  $('#bx-turn').hidden = !ns.every((q) => ['rect', 'ellipse', 'path', 'group'].includes(q.type)); set('#bx-turnby', String(store.get('turn', 90))); off('#bx-turnby', locked);
  $('#bx-fil').hidden = !fil; $('#bx-shape').hidden = ['#bx-turn', '#bx-off', '#bx-fil'].every((q) => $(q).hidden); set('#bx-filr', fmt(store.get('fillet', 5), false));
  const ln = one && isLine(n); $('#bx-line').hidden = !ln;
  if (ln) { const q = lineNow(n); set('#bx-len', fmt(q.len, false)); set('#bx-ang', String(Math.round(q.deg * 100) / 100)); off('#bx-len', locked); off('#bx-ang', locked); }
  if (one) paintCons(n, locked); else $('#bx-cons').hidden = true;
  $('#bx-text').hidden = !texts;
  if (texts) { const z = shared(ns, (q) => q.size), bold = ns.every((q) => q.weight === 700); set('#bx-tsize', z === undefined ? undefined : formatLength(z, 'pt', { withUnit: true })); for (const [id, k] of [['#bx-font', 'font'], ['#bx-align', 'align']]) { $(id).value = shared(ns, (q) => q[k]) ?? n[k]; off(id, locked); } off('#bx-tsize', locked); $('#bx-bold').disabled = locked; $('#bx-bold').classList.toggle('on', bold); $('#bx-bold').setAttribute('aria-pressed', String(bold)); }
}
/** A length from a field: as typed, or the exact one it stands for when it was left as it is. */
const lengthIn = (q, exact, u = unit()) => (touched($(q)) ? parseLength($(q).value, u) : { mm: exact });
/** Words a field could not take: they stay there, marked, to be put right. */
const refuse = (q, words) => { $(q).classList.add('bad'); note(words, { bad: true }); return false; };
const offsetBy = () => S.offsetBy ?? store.get('offset', 5);
/** A straight line of two points: the card offers its length and angle. */
const isLine = (n) => n.type === 'path' && n.anchors.length === 2 && !n.rings && !n.closed && !n.anchors.some((a) => a.ox !== undefined || a.ix !== undefined);
const lineNow = (n) => { const [a, z] = n.anchors; return { len: Math.hypot(z.x - a.x, z.y - a.y), deg: (Math.atan2(-(z.y - a.y), z.x - a.x) * 180) / Math.PI }; };
/**
 * The dimension that holds a size of one layer by itself: k is 'w', 'h' or, for a line, 'len'. Typing that size changes the dimension, as
 * the two are the same number.
 */
function dimOf(n, k) {
  const [lo, hi] = k === 'w' ? ['w', 'e'] : ['n', 's'], rest = (t) => t.replace(lo, '').replace(hi, '');
  return (real().constraints || []).find((c) => {
    if (c.driving === false || !DIM_TYPES.includes(c.type) || !c.refs.every((r) => nodeOfRef(r) === n.id)) return false; if (c.type === 'radius') return k !== 'len'; if (c.type !== 'distance') return false; if (k === 'len') return !c.axis;
    const [a, b] = c.refs.map((r) => r.slice(n.id.length + 1)), side = a === lo || a === hi || b === lo || b === hi; return ((a.includes(lo) && b.includes(hi)) || (a.includes(hi) && b.includes(lo))) && (side || c.axis === (k === 'w' ? 'x' : 'y') || (!c.axis && rest(a) === rest(b)));
  });
}
/** A way on when a dimension keeps a layer from changing: to that dimension, or for a group or several layers, which can have many, `ops` again with theirs only showing the size. */
const dimHelp = (ns, ops = null) => () => {
  const on = (real().constraints || []).filter((q) => q.driving !== false && DIM_TYPES.includes(q.type)), one = ns.length === 1 && ns[0].type !== 'group' && on.find((q) => q.refs.some((r) => nodeOfRef(r) === ns[0].id)); if (one) return ['Change the dimension', () => openDim(one.id)];
  const ids = deepIds(ns.map((n) => n.id)), held = on.filter((q) => q.refs.some((r) => ids.has(nodeOfRef(r)))); return ops && held.length ? [held.length === 1 ? 'Make it reference only' : 'Make them reference only', () => { change([...held.map((q) => ({ op: 'set_constraint', page: S.page, id: q.id, driving: false })), ...ops], { quiet: true }); paintBox(true); }] : null;
};
/** A hole that is part of a shape takes a size once it is a layer of its own. */
const holeHelp = (c) => () => { const n = at(nodeOfRef(c.refs.find(isRound) || ''))?.node; return n && n.rings ? ['Take apart', () => takeApart(n.id)] : null; };
/** A size typed for layers, as one change: through its dimension for each that has one, or else by its own step. list: [{ n, op }]. */
function setSize(list, k, mm) {
  const held = list.map(({ n }) => dimOf(n, k)), c = held.find((q) => q && q.expr);
  if (c) { note(`${list.length === 1 ? 'This size' : `The size of ${at(nodeOfRef(c.refs[0])).node.name}`} follows ${c.expr}, so it is changed there.`, { bad: true, act: ['Change the dimension', () => openDim(c.id)] }); return null; }
  return change(list.map(({ op }, i) => (held[i] ? { op: 'set_constraint', page: S.page, id: held[i].id, value: held[i].type === 'radius' && !held[i].diameter ? mm / 2 : mm } : op)), { quiet: true, help: dimHelp(list.map(({ n }) => n), list.map(({ op }) => op)) });
}
/** The step that gives a layer a typed width or height ('w', 'h'). A circle stays one, and it and an oval keep their middle; so does each of `many` layers, whose words grow with their box. */
function sizeStep(n, k, mm, many) {
  const b = boxOf(n), was = { w: b.x1 - b.x0, h: b.y1 - b.y0 }, f = mm / was[k], to = circleOf(n) ? { w: mm, h: mm } : many && n.type === 'text' ? { w: was.w * f, h: was.h * f } : { ...was, [k]: mm }, mid = many || n.type === 'ellipse' ? 0.5 : 0;
  return { op: 'set_box', page: S.page, id: n.id, x: b.x0 + (was.w - to.w) * mid, y: b.y0 + (was.h - to.h) * mid, ...to };
}
/** Sizing a group or an outline one way makes ovals of the round holes in it, which is hard to see on the page and wrong in the file: it is said. A circle by itself is an oval because its handle was pulled. */
function sizing(ns, run) {
  const ids = ns.map((n) => n.id), lone = ns.length === 1 && circleOf(ns[0]), rounds = () => ids.map(at).filter(Boolean).flatMap((f) => [...walk([f.node])]).reduce((sum, { node }) => sum + Object.keys(geometryOf(node).circles).length, 0), was = lone ? 0 : rounds(), r = run(); if (!r || lone) return r;
  const lost = was - rounds(); if (lost > 0) note([...r.said, `${lost === 1 ? '1 circle is an oval' : `${lost} circles are ovals`} now, as width and height did not change alike`].join('. ') + '.', true); else if (lost < 0) hideNote(); return r;
}
/** Set a line's length and angle (degrees, counterclockwise from the right, as on a drawing), keeping its start. */
function lineField() {
  const n = selNodes()[0]; if (!n || !isLine(n)) return; const now = lineNow(n), L = lengthIn('#bx-len', now.len), turned = touched($('#bx-ang')), A = turned ? parseNumber($('#bx-ang').value) : now.deg;
  if (L.error || !(L.mm > 0)) return refuse('#bx-len', L.error || 'A length has to be above zero.'); if (!Number.isFinite(A)) return refuse('#bx-ang', 'Type the angle in degrees, such as 30 or -45.');
  const [a, z] = n.anchors, t = (A * Math.PI) / 180, k = L.mm / now.len, end = turned ? { x: a.x + L.mm * Math.cos(t), y: a.y - L.mm * Math.sin(t) } : { x: a.x + (z.x - a.x) * k, y: a.y + (z.y - a.y) * k }, ops = [{ op: 'set_path', page: S.page, id: n.id, anchors: [{ x: a.x, y: a.y }, end], closed: false }];
  const r = keepInView([n.id], () => (turned ? change(ops, { quiet: true, help: dimHelp([n]) }) : setSize([{ n, op: ops[0] }], 'len', L.mm))); paintBox(true); return !!r;
}
/** Make an offset copy at the distance typed (out if positive, in if negative); the distance is remembered for next time. One that takes longer than a moment is worked out off the page's thread, and can be stopped. */
function runOffset() {
  const n = selNodes()[0], r = lengthIn('#bx-offby', offsetBy()); if (!n) return; if (r.error || !r.mm) return refuse('#bx-offby', r.error || 'Type a distance, out as a positive number, in as a negative one.');
  store.set('offset', r.mm); S.offsetBy = r.mm; stopOffset(); if (n.type === 'path' && typeof Worker === 'function') { try { keepOffset(n, r.mm, offsetOf(n, r.mm, 300)); } catch (e) { if (e.name === 'TooLong') return offsetAside(n, r.mm); } } return makeOffset(n, r.mm);
}
function makeOffset(n, by) { const res = change([{ op: 'offset', page: S.page, id: n.id, by }]); if (res) { S.sel = new Set([res.steps[0].op.new]); paintChrome(); draw(); } return !!res; }
/** The worker that has an offset in hand, if any. */
let offsetter = null; const stopOffset = () => { if (offsetter) { offsetter.terminate(); offsetter = null; } };
function offsetAside(n, by) {
  let w; try { w = offsetter = new Worker('offset.js'); } catch (_) { return makeOffset(n, by); } const page = S.page, end = () => { const mine = offsetter === w; if (mine) { stopOffset(); hideNote(); } return mine; };
  note('Working on the offset.', { stay: true, act: ['Stop', () => { stopOffset(); note('Stopped. Nothing was offset.'); }] });
  w.onmessage = ({ data }) => { if (!end()) return; if (data.error) { fault(data.error); return; } if (S.page !== page || at(n.id)?.node !== n) { note(`${n.name} has changed meanwhile, so it was not offset. Try again.`); return; } keepOffset(n, by, data.lists); if (makeOffset(n, by)) blip(900); };
  w.onerror = (e) => { e.preventDefault?.(); if (end()) makeOffset(n, by); }; // no worker to be had here: on the page, for as long as an offset may take there
  w.postMessage({ n: { type: n.type, closed: n.closed, anchors: n.anchors, rings: n.rings }, by });
}
/** Turn what is picked by the angle typed: counterclockwise if positive, as on a drawing. */
function runTurn() {
  const by = parseNumber($('#bx-turnby').value); if (!S.sel.size) return; if (!Number.isFinite(by) || !(by % 360)) return refuse('#bx-turnby', 'Type an angle to turn by, such as 90 or -45.');
  const r = change([{ op: 'turn_nodes', page: S.page, ids: [...S.sel], by }], { help: dimHelp(selNodes()) }); if (r) store.set('turn', by); return !!r;
}
function runFillet() {
  const n = selNodes()[0], r = lengthIn('#bx-filr', store.get('fillet', 5)); if (!n || S.anchor === null) return; if (r.error || !(r.mm > 0)) return refuse('#bx-filr', r.error || 'A rounding radius has to be above zero.');
  store.set('fillet', r.mm); const res = change([{ op: 'fillet', page: S.page, id: n.id, index: S.anchor, radius: r.mm }]); if (res) { S.anchor = null; paintChrome(); draw(); } return !!res;
}
/** Change the style of what is picked, and remember it as how this person likes that kind of shape. */
function restyle(ops) { const r = change(ops.map((o) => ({ page: S.page, ids: [...S.sel], ...o })), { quiet: true }); paintBox(true); if (!r) return false; const st = boxStyle(); if (st.all.length === 1) learnStyle(st.all[0]); blip(880); return true; }
/** Take the fill or the stroke off, or put it on. What loses its fill gets a line when it has none; a line alone is not taken off, as nothing would be left to see. */
function toggleStyle(k) {
  const st = boxStyle(), n = (k === 'fill' ? st.filled : st.inked)[0]; if (!n) return; const like = (q, what) => styleFor(q.type === 'frame' ? 'rect' : q.type)[what] || (what === 'fill' ? DEFAULT_FILL : DEFAULT_STYLE.path.stroke);
  if (!st[k + 's'].length) { const ok = restyle([{ op: 'set_style', [k]: like(n, k) }]), open = st.all.length - st.filled.length; if (ok && k === 'fill' && open) note(`${open === 1 ? '1 open path takes' : `${open} open paths take`} no fill.`, true); return ok; } const only = st[k + 's'].filter((q) => q.type !== 'frame' && q.type !== 'text' && (k === 'fill' ? !q.stroke : !q.fill));
  if (k === 'stroke' && only.length) { note('Its line is all there is to see. Add a fill first, or hide the layer.'); return; }
  return restyle([...(only.length ? [{ op: 'set_style', ids: only.map((q) => q.id), stroke: like(only[0], 'stroke') }] : []), { op: 'set_style', [k]: null }]);
}
function styleField(which) {
  const ns = selNodes(), v = (q) => $(q).value.trim(), part = (o) => restyle([{ op: 'set_style', part: true, ...o }]); if (!ns.length) return;
  if (which === 'fillhex' || which === 'strokehex') { const q = `#bx-${which}`, t = v(q), c = readColour(/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t) ? '#' + t : t); return c ? part({ [which.slice(0, -3)]: { color: c.color } }) : refuse(q, 'Type a colour such as #CFE3D9 or teal.'); }
  if (which === 'fill' || which === 'stroke') return part({ [which]: { color: v(`#bx-${which}`) } });
  if (which === 'opacity') { const o = parseNumber(v('#bx-fillop')); return o >= 0 && o <= 100 ? part({ fill: { opacity: o / 100 } }) : refuse('#bx-fillop', 'Opacity goes from 0 to 100%.'); }
  if (which === 'width') { const r = parseLength(v('#bx-sw'), unit()); return !r.error && r.mm > 0 ? part({ stroke: { width: r.mm } }) : refuse('#bx-sw', r.error || 'A stroke width has to be above zero.'); }
  if (which === 'line') return LINES[v('#bx-dash')] || v('#bx-dash') === 'solid' ? part({ stroke: { line: v('#bx-dash') } }) : undefined;
  if (which === 'radius') { const r = parseLength(v('#bx-rad'), unit()); return !r.error && r.mm >= 0 ? restyle([{ op: 'set_style', radius: r.mm }]) : refuse('#bx-rad', r.error || 'Corners cannot be negative.'); }
  const texts = ns.filter((n) => n.type === 'text'); if (!texts.length) return; const sz = which === 'tsize' ? parseLength(v('#bx-tsize'), 'pt') : null; if (sz && (sz.error || !(sz.mm > 0))) return refuse('#bx-tsize', sz.error || 'A text size has to be above zero.');
  if (sz) S.lastText = texts.at(-1).id; const bold = texts.every((n) => n.weight === 700), set = which === 'tsize' ? { size: sz.mm } : which === 'bold' ? { weight: bold ? 400 : 700 } : { [which]: v('#bx-' + which) };
  return restyle(texts.map((n) => { const t = { ...n, ...set }, b = textBox(n.text, t.size, measureMm(t)); return { op: 'set_text', id: n.id, ids: undefined, ...set, w: b.w, h: b.h }; }));
}
/** Do what changes the size or the place of layers, and bring them back into sight if that took them out of it or made them larger than the view. */
function keepInView(ids, run) {
  // what lay in the strip beside the bars, in sight but not between them, was drawn there: a new size does not carry the page away from under it
  const c0 = cv.getBoundingClientRect(), strip = (q) => { const m = q && moveInto(q, c0, 0); return !!m && !m.dx && !m.dy && !meetBox(q, freeNow(false)); }, on = () => { const b = boxesOf(ids.map(at).filter(Boolean).map((f) => f.node)); if (isEmpty(b)) return null; const q = sbox(b), c = cv.getBoundingClientRect(); return { left: q.x0 + c.left, top: q.y0 + c.top, right: q.x1 + c.left, bottom: q.y1 + c.top }; }, b0 = on(), was = b0 && moveInto(b0, freeNow(), 0), beyond = strip(b0), r = run(), now = r && on();
  if (now && !(beyond && strip(now)) && ((was && ((!was.dx && !was.dy) || !moveInto(now, freeNow(), 0))) || !meetBox(now, freeNow()))) bringToView(ids); return r;
}
function boxField(k) {
  const ns = selNodes(), n = ns[0], q = '#bx-' + k; if (!n || !touched($(q))) return; const r = parseLength($(q).value, unit()), sized = k === 'w' || k === 'h';
  if (r.error || (sized && !(r.mm > 0))) return refuse(q, r.error || 'A size has to be above zero.');
  const can = sized ? ns.filter((m) => { const b = boxOf(m); return b[k === 'w' ? 'x1' : 'y1'] - b[k === 'w' ? 'x0' : 'y0'] > 1e-9; }) : ns; // a level line among others has no height to take
  if (!can.length) return refuse(q, k === 'h' ? `This is level, so it has no height to change.${ns.length === 1 && isLine(n) ? ' Use Angle to tilt it.' : ''}` : `This is upright, so it has no width to change.${ns.length === 1 && isLine(n) ? ' Use Angle to tilt it.' : ''}`);
  const ids = topIds(), b = selBox(), moved = { dx: k === 'x' ? r.mm - b.x0 : 0, dy: k === 'y' ? r.mm - b.y0 : 0 }, as = (m) => { const o = boxOf(m); return k === 'w' ? o.x1 - o.x0 : o.y1 - o.y0; };
  if (sized ? can.every((m) => Math.abs(as(m) - r.mm) < 1e-9) : Math.abs(moved.dx + moved.dy) < 1e-9) { if ($('#note').classList.contains('bad')) hideNote(); paintBox(true); return true; } // the same size written another way
  const res = keepInView(ids, () => (sized ? sizing(ns, () => setSize(can.map((m) => ({ n: m, op: sizeStep(m, k, r.mm, ns.length > 1) })), k, r.mm)) : change([{ op: 'move_nodes', page: S.page, ids, ...moved }, ...settle(ids, moved)], { quiet: true, help: dimHelp(ns) })));
  paintBox(true); if (res) blip(880); return !!res;
}
function gridFields() {
  const n = selNodes()[0]; if (!n) return; const kind = $('#bx-gkind').value, set = (grids) => { const r = change([{ op: 'set_layout_grids', page: S.page, id: n.id, grids }], { quiet: true }); paintBox(true); return !!r; };
  if (!kind) return set([]); const cur = (n.grids || [])[0] || {};
  if (kind === 'square') { const r = cur.kind === 'square' ? lengthIn('#bx-gsize', cur.size) : { mm: S.doc.grid.size }; return r.error ? refuse('#bx-gsize', r.error) : set([{ kind, size: r.mm }]); }
  const same = cur.kind === kind || (cur.kind && cur.kind !== 'square'), count = same ? Math.round(parseNumber($('#bx-gcount').value)) : 12, g = same ? lengthIn('#bx-ggutter', cur.gutter) : { mm: Math.min(5, n.w / 40) }, m = same ? lengthIn('#bx-gmargin', cur.margin) : { mm: Math.min(10, n.w / 20) };
  for (const [q, r] of [['#bx-ggutter', g], ['#bx-gmargin', m]]) if (r.error) return refuse(q, r.error); if (!(count > 0)) return refuse('#bx-gcount', 'Type how many there are, such as 12.');
  return set([{ kind, count, gutter: g.mm, margin: m.mm }]);
}
const ends = new Map(); // how what is typed in a field is taken, as Enter does
/**
 * A field that is done when it is left or Enter is pressed, and only when what is in it has changed. Esc puts back what was there. When a comma
 * could have meant thousands, how it was read is said. `deed`: it makes something new each time, so it is done only when asked for.
 */
function field(id, done, { leave = closeBoxCard, stay = false, always = false, deed = false } = {}) {
  const f = $(id), go = () => { const text = f.value; if ((!always && !touched(f)) || !done()) return; const said = readAs(text, id === '#bx-tsize' ? 'pt' : unit()); if (said) note(said, { stay: true, undo: true }); }, pickOne = f.tagName === 'SELECT' || f.getAttribute('type') === 'color';
  if (!always) f.addEventListener('change', pickOne ? done : go); if (!pickOne && !deed) ends.set(f, () => { if (touched(f)) go(); });
  f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && f.tagName !== 'SELECT') { e.preventDefault(); if (always || stay) { go(); f.select?.(); } else f.blur(); } if (e.key === 'Escape') { if (!pickOne) f.value = f.dataset.was ?? f.value; leave(); } });
}

// ───────── zoom
function zoomMenu() {
  const b = $('#zoomv').getBoundingClientRect(), { item, show } = openMenu('zmenu', (r) => [b.left, b.top - r.height - 12]), add = (t, key, run) => item(t, key, run, { data: { zoom: t } });
  add('Zoom in', '+', () => zoomBy(1.5)); add('Zoom out', '−', () => zoomBy(1 / 1.5)); add('Zoom to fit', 'Shift+1', zoomFit); add('Zoom to 100%', 'Shift+0', () => { S.cam = zoomTo(S.cam, S.view); viewChanged(); });
  if (S.sel.size) add('Zoom to selection', 'Shift+2', () => runAction('zoom-sel')); show();
}
const zoomBy = (f) => { S.cam = zoomAt(S.cam, f, [S.view.w / 2, S.view.h / 2]); viewChanged(); };
/** The view that shows `box` in the part of the canvas the bars and the open cards leave free. */
function fitFree(box, margin = 40) {
  const c = cv.getBoundingClientRect(), f = freeNow(), w = f.right - f.left, h = f.bottom - f.top; if (w < 90 || h < 90) return fit(box, S.view, Math.min(margin, S.view.w / 8, S.view.h / 8));
  const q = fit(box, { w, h }, Math.min(margin, w / 8, h / 8)); return { ...q, x: q.x - (f.left - c.left) / q.z, y: q.y - (f.top - c.top) / q.z };
}
/** Fit: everything on the page (its frames, guides and the origin); a page with nothing on it shows 200 mm round the origin. */
function zoomFit() {
  const gs = page().guides.filter((g) => !g.frame), xs = [0, ...gs.filter((g) => g.axis === 'x').map((g) => g.pos)], ys = [0, ...gs.filter((g) => g.axis === 'y').map((g) => g.pos)];
  let box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const nb = boxesOf(workPage().nodes.filter((n) => !n.hidden)); if (!isEmpty(nb)) box = { x0: Math.min(box.x0, nb.x0), y0: Math.min(box.y0, nb.y0), x1: Math.max(box.x1, nb.x1), y1: Math.max(box.y1, nb.y1) };
  if (box.x1 - box.x0 < 1 && box.y1 - box.y0 < 1) box = { x0: 0, y0: 0, x1: 200, y1: 200 };
  S.cam = fitFree(box); viewChanged();
}
const viewChanged = () => { store.set('view', { page: S.page, cam: S.cam }); draw(); };

// ───────── pointers
const pts = new Map(); let pinch = null, press = null;
const local = (el, e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const canvasPt = (e) => local(cv, e);
const snapPos = (v, e) => (S.doc.grid.snap && !(e && e.altKey) ? snapTo(v, S.doc.grid.size) : v);
const inRuler = (axis, e) => { const r = (axis === 'x' ? rx : ry).getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
const tolMm = (e) => touchTol(e) / S.cam.z;
const toolCursor = () => (S.tool === 'hand' ? 'grab' : S.tool === 'text' ? 'text' : S.tool === 'select' ? '' : 'crosshair');
/** The picked layers without those inside another picked one, and every layer in them. */
const topIds = () => [...S.sel].filter((id) => { for (let p = at(id)?.parent; p; p = at(p.id)?.parent) if (S.sel.has(p.id)) return false; return !!at(id); });
const deepIds = (ids) => new Set(ids.flatMap((id) => [...walk([at(id).node])].map(({ node }) => node.id)));
/** The steps that put moved layers into the frame they now lie on, or out of the one they left. */
const settle = (ids, how) => settleInto(real(), ids, { ...how, box: boxAt, skip: S.solo?.out }).map((o) => ({ ...o, page: S.page }));
// Snapping while drawing and sizing: guides and the layout grids of frames first, then corners, middles and centres of boxes and the points of paths,
// then where lines cross and the sides of shapes, then the grid. Alt is free.
let snapCache = null; // { points, sides: [{ b, n }], ruled: the frames in sight with a layout grid }
const gridMm = (e) => (S.doc.grid.snap && !(e && e.altKey) ? S.doc.grid.size : 0);
const guidesNow = () => page().guides.filter((g) => !g.frame || (at(g.frame) && visibleNode(at(g.frame).node)));
/** The frames in sight that have a layout grid, and the lines of those under `w` as guides, next to the places `by` (`w` itself unless told otherwise). */
const ruledFrames = (but = new Set()) => [...walk(page().nodes)].map(({ node }) => node).filter((n) => n.type === 'frame' && n.grids && !but.has(n.id) && visibleNode(n));
const rulesAt = (frames, w, by = { x: [w[0]], y: [w[1]] }) => frames.filter((n) => nearBox(boxAt(n), { x0: w[0], y0: w[1], x1: w[0], y1: w[1] }, 8 / S.cam.z)).flatMap((n) => gridGuides(n, by));
/** A layer's line as its edges, each with its box. More of them than MOST_SIDES under the pointer is a texture, not a side to draw to. */
const sideCache = new WeakMap(), MOST_SIDES = 24, sidesOf = (n) => { let s = sideCache.get(n); if (!s) { s = (n.type === 'path' && !n.closed ? edgesOf(n.anchors, false) : ringsOf(n).flat()).map((e) => ({ e, b: boxOfEdge(e) })); sideCache.set(n, s); } return s; };
function snapPt(w, e, skip = null, from = null) { // `from`: where the line starts. With Shift it goes level, upright or at 45 degrees from there, and lands along that way
  S.snapMark = null; S.snapLines = []; const way = from && e.shiftKey; if (way) w = straightTo(from, w); if (e && e.altKey) return [w[0], w[1]];
  if (!snapCache) { snapCache = { points: [], sides: [], ruled: ruledFrames() }; for (const { node } of walk(page().nodes)) if (node.type !== 'group' && node.id !== skip && visibleNode(node)) { snapCache.points.push(...snapPointsOf(node, boxAt(node))); if (node.type !== 'text') snapCache.sides.push({ b: boxAt(node), n: node }); } }
  const tol = 8 / S.cam.z, here = { x0: w[0], y0: w[1], x1: w[0], y1: w[1] }, sides = snapCache.sides.filter((q) => nearBox(q.b, here, tol)).flatMap((q) => sidesOf(q.n)).filter((q) => nearBox(q.b, here, tol)).slice(-MOST_SIDES).map((q) => q.e);
  const to = { tol, guides: [...guidesNow(), ...rulesAt(snapCache.ruled, w)], points: snapCache.points, sides, grid: gridMm(e) }, q = way ? snapAlong(from, w, to) : snapPoint(w, to); if (q.mark) S.snapMark = q.at; S.snapLines = q.lines; return q.at;
}
/** Let go of what is being dragged as if it had never begun: the second finger of a pinch landed, a pen came down, or Esc or Ctrl+Z was pressed. */
function dropDrag() {
  const d = S.drag; clearTimeout(press); S.drag = null; noPreview(); S.snapLines = []; S.gaps = []; S.snapMark = null; snapCache = null; if (!d) return;
  if (d.before !== undefined) S.pen = d.before ? { anchors: d.before } : null; if (d.selBefore) S.sel = new Set([...d.selBefore].filter(at)); cv.style.cursor = toolCursor(); paintChrome(); draw();
}

for (const [el, axis] of [[rx, 'y'], [ry, 'x']]) { // the top ruler gives a horizontal guide (y), the left one a vertical guide (x)
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (S.loading) return; el.setPointerCapture(e.pointerId); closeGuide(); S.drag = { kind: 'guide', axis, pos: null, from: el, id: null }; });
  el.addEventListener('pointermove', (e) => { if (!S.drag || S.drag.from !== el) return; const w = toWorld(S.cam, canvasPt(e)); S.drag.pos = snapPos(axis === 'x' ? w[0] : w[1], e); S.cursor = canvasPt(e); draw(); });
  el.addEventListener('pointerup', (e) => {
    const d = S.drag; if (!d || d.from !== el) return; S.drag = null; const sp = canvasPt(e);
    if (d.pos != null && sp[0] >= 0 && sp[1] >= 0 && Math.abs(d.pos) <= LIMIT) {
      const w = toWorld(S.cam, sp), one = selNodes().length === 1 && selNodes()[0].type === 'frame' ? selNodes()[0] : null; // with one frame picked, a guide dropped on it belongs to it
      const frame = one && w[0] >= one.x && w[0] <= one.x + one.w && w[1] >= one.y && w[1] <= one.y + one.h ? one.id : undefined;
      change([{ op: 'add_guide', page: S.page, axis, pos: d.pos, frame }], { quiet: true }); blip(880);
    } else if (d.pos === null) note('Drag from the ruler onto the drawing for a guide.');
    draw();
  });
  el.addEventListener('pointercancel', () => { if (S.drag && S.drag.from === el) { S.drag = null; draw(); } });
}

cv.addEventListener('contextmenu', (e) => { e.preventDefault(); if (S.loading) return; if ([...pts.values()].some((q) => q.type === 'touch')) spent = Infinity; dropDrag(); const n = hitTest(workPage(), toWorld(S.cam, canvasPt(e)), { scope: S.scope, tol: tolMm(e), labels, box: boxAt, within: true }); if (n && !S.sel.has(n.id)) S.sel = new Set([n.id]); else if (!n) S.sel.clear(); paintChrome(); draw(); cursorMenu([e.clientX, e.clientY]); });
cv.addEventListener('pointerdown', (e) => {
  e.preventDefault(); const fe = document.activeElement; if (fe && fe !== document.body && fe.blur) fe.blur(); // a tap on the canvas finishes typing anywhere, and no mouse events follow a touch
  if (S.loading) return; const touch = e.pointerType === 'touch', p = canvasPt(e), now = performance.now();
  if (e.pointerType === 'pen') { S.penSeen = true; pinch = null; for (const [id, q] of pts) if (q.type === 'touch') pts.delete(id); if (S.drag && S.drag.touch) dropDrag(); } // the hand came down before the pen: it meant nothing
  else if (touch && ([...pts.values()].some((q) => q.type === 'pen') || (S.penSeen && Math.max(e.width || 0, e.height || 0) > 50))) return; // a hand resting on the screen
  cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { at: p, start: p, type: e.pointerType }); closeMenus();
  if (pts.size >= 2) { // two fingers pinch and pan, whatever the tool; a tap with two or three fingers undoes or redoes
    if (!touch) { pts.delete(e.pointerId); return; } if (!pinch) dropDrag(); pinch = { ...pinchBase(), fingers: pts.size, t: pinch ? pinch.t : now, moved: !!pinch && pinch.moved }; return;
  }
  const selBefore = new Set(S.sel), start = (d) => { S.drag = { at: p, moved: false, touch, selBefore, ...d }; }, slide = (tap) => start({ kind: 'pan', last: p, tap });
  if (e.button === 1 || (e.button === 0 && (S.space || S.tool === 'hand'))) { slide(null); cv.style.cursor = 'grabbing'; return; }
  if (e.button !== 0) return; const w = toWorld(S.cam, p), tol = touchTol(e);
  if (touch && S.penSeen && S.tool !== 'select') { slide(null); return; } // the pen draws, the fingers move the page
  /** With a finger, what a tap does waits until it lifts, and a drag moves the page; with a mouse or a pen it is done at once. */
  const tap = (run) => { if (touch) slide(run); else { run(); start({ kind: 'none' }); } };
  if (touch && S.tool === 'select') press = setTimeout(() => { if (S.drag && !S.drag.moved) { spent = Infinity; dropDrag(); const n = hitTest(workPage(), w, { scope: S.scope, tol: tolMm(e), labels, box: boxAt, within: true }); if (n && !S.sel.has(n.id)) S.sel = new Set([n.id]); paintChrome(); draw(); cursorMenu([e.clientX, e.clientY]); } }, 550); // press and hold: the menu at the finger
  if (S.edit) {
    const got = editDown(p, w, tol, tolMm(e)); if (got) { start(got); paintRow(); draw(); return; }
    const leave = () => { S.edit = null; S.anchor = null; paintChrome(); }; if (touch) { slide(() => { leave(); const n = hitTest(workPage(), w, { scope: S.scope, tol: tolMm(e) / 2, labels, box: boxAt, within: true }); S.sel = new Set(n ? [n.id] : []); paintChrome(); }); return; } leave();
  }
  snapCache = null;
  if (['frame', 'rect', 'ellipse'].includes(S.tool)) { start({ kind: 'draw', shape: S.tool, start: snapPt(w, e), box: null }); return; }
  if (S.tool === 'line') { start({ kind: 'line', start: snapPt(w, e), end: null }); return; }
  if (S.tool === 'pencil') { start({ kind: 'pencil', pts: [w], last: p }); return; }
  if (S.tool === 'pen') { penDown(e, p, w, tol, start, tap); return; }
  if (S.tool === 'trim') { tap(() => { const n = shapeAt(w, tolMm(e)); if (n && ['path', 'rect', 'ellipse'].includes(n.type) && !canvasLocked(n.id)) { if (change([...(n.type === 'path' ? [] : [{ op: 'to_path', page: S.page, ids: [n.id] }]), { op: 'trim', page: S.page, id: n.id, at: w, ...(S.solo ? { unseen: [...S.solo.out] } : {}) }], { quiet: true })) { blip(500); if (n.fill) note(`${n.name} is open now, so its fill is gone.`, true); } } else note('Tap the part of an outline to cut away, where something crosses it.'); }); return; }
  if (S.tool === 'text') { start({ kind: 'textplace', w0: snapPt(w, e) }); return; }
  if (S.tool === 'dim') { tap(() => dimTap(w, tolMm(e), e)); return; }
  { const near = touch ? 12 : 4, hit = dimHits.find((q) => p[0] >= q.box.x0 - near && p[0] <= q.box.x1 + near && p[1] >= q.box.y0 - near && p[1] <= q.box.y1 + near); if (hit) { const k = (page().constraints || []).find((c) => c.id === hit.id); start({ kind: 'dimlabel', id: hit.id, w0: w, off0: (k && k.dim && k.dim.off) || 0 }); return; } }
  // the selection's handles first, then guides, then layers
  const nodes = selNodes();
  if (nodes.length && !nodes.some((n) => canvasLocked(n.id))) {
    const b = sbox(selBox()); for (const hd of liveHandles(b)) { const [hx, hy] = handlePoint(b, hd); if (Math.abs(hx - p[0]) <= tol && Math.abs(hy - p[1]) <= tol) { start({ kind: 'resize', handle: hd, start: selBox() }); return; } }
    const l = S.sizeLabel, near = touch ? 12 : 0; if (l && p[0] >= l.x0 - near && p[0] <= l.x1 + near && p[1] >= l.y0 && p[1] <= l.y1 + near && nodes.length === 1) { start({ kind: 'sizelabel' }); return; }
  }
  const g = guideAt(S.cam, guidesNow(), p, touch ? 10 : 4);
  if (g && !e.shiftKey) { start(g.locked ? { kind: 'gpick', id: g.id } : { kind: 'gmove', id: g.id, axis: g.axis, start: g.pos, pos: g.pos }); return; }
  // inside an outline without a fill a tap picks it, and a drag moves it once it is picked; until then a drag is for what lies behind it, or draws round what is in it
  const look = { scope: S.scope, tol: tolMm(e) / 2, labels, box: boxAt }, hit = hitTest(workPage(), w, look), round = hitTest(workPage(), w, { ...look, within: true }), n = round && (e.shiftKey || S.sel.has(round.id)) ? round : hit;
  if (n) {
    if (e.shiftKey) { const was = S.sel.has(n.id); if (!was) { S.sel.add(n.id); paintChrome(); draw(); } start(was || hit ? { kind: 'move', w0: w, start: selBox(), node: n.id, off: was ? n.id : null } : { kind: 'none' }); return; } // one that is picked is let go of on the lift, if nothing was dragged
    if (S.several && !S.sel.has(round.id)) { tap(() => toggleOne(round.id)); return; }
    if (!S.sel.has(n.id)) { S.sel = new Set([n.id]); paintChrome(); }
    start({ kind: 'move', w0: w, start: selBox(), node: round.id }); draw(); return;
  }
  if (touch) { slide(() => { if (S.several) { if (round) toggleOne(round.id); return; } if (round) { tapNode(round.id, p, e); return; } S.sel.clear(); closeBoxCard(); paintChrome(); }); return; } // on a phone an empty drag pans; a tap clears
  start({ kind: 'marquee', node: round && round.id, w0: w, box: { x0: w[0], y0: w[1], x1: w[0], y1: w[1] }, add: e.shiftKey || S.several ? new Set(S.sel) : new Set() });
});
const pinchBase = () => { const [a, b] = [...pts.values()].map((q) => q.at); return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam: S.cam }; };
/** What a dragged selection is measured against, worked out once when the drag begins. */
function startMove(d) {
  d.ids = topIds(); d.deep = deepIds([...S.sel]); d.ruled = ruledFrames(d.deep); d.others = scopeList(workPage(), S.scope).filter((n) => !d.deep.has(n.id) && visibleNode(n)).map(boxAt).filter((b) => !isEmpty(b));
  d.held = (page().constraints || []).some((k) => k.refs.some((r) => d.deep.has(nodeOfRef(r)))); // something else follows: show what the solver makes of it
}
cv.addEventListener('pointermove', (e) => {
  const p = canvasPt(e), touch = e.pointerType === 'touch', rec = pts.get(e.pointerId); if (touch && !rec) return; S.cursor = touch ? null : p; if (rec) rec.at = p;
  if (pinch) { if (pts.size < 2) return; const { d, m } = pinchBase(); if (Math.abs(d - pinch.d) > 8 || Math.hypot(m[0] - pinch.m[0], m[1] - pinch.m[1]) > 8) pinch.moved = true; if (!pinch.moved) return; const c = zoomAt(pinch.cam, d / Math.max(pinch.d, 1), pinch.m); S.cam = pan(c, m[0] - pinch.m[0], m[1] - pinch.m[1]); viewChanged(); return; }
  const d = S.drag;
  if (!d) { // hover
    if (rec) return; const w = toWorld(S.cam, p), g = guideAt(S.cam, guidesNow(), p), n = g || S.tool !== 'select' ? null : hitTest(workPage(), w, { scope: S.scope, labels, box: boxAt, within: true });
    S.hover = g ? g.id : null; S.hoverNode = n ? n.id : null; S.measuring = e.altKey; S.dimHover = S.tool === 'dim' ? pickTarget(w, touchTol(e) / S.cam.z) : null;
    let cur = S.space ? 'grab' : S.tool !== 'select' ? toolCursor() : g ? (g.locked ? 'not-allowed' : g.axis === 'x' ? 'col-resize' : 'row-resize') : '';
    if (!cur && S.sel.size && !selNodes().some((q) => canvasLocked(q.id))) { const b = sbox(selBox()); for (const hd of liveHandles(b)) { const [hx, hy] = handlePoint(b, hd); if (Math.abs(hx - p[0]) <= 6 && Math.abs(hy - p[1]) <= 6) cur = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' }[hd]; } }
    cv.style.cursor = cur; draw(); return;
  }
  if (!rec) return;
  if (Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) > (touch ? 6 : 3)) { if (!d.moved) { clearTimeout(press); d.moved = true; if (d.kind === 'move' || d.kind === 'resize') startMove(d); } }
  if (!d.moved) return;
  const w = toWorld(S.cam, p);
  if (d.kind === 'pan') { S.cam = pan(S.cam, p[0] - d.last[0], p[1] - d.last[1]); d.last = p; viewChanged(); }
  else if (d.kind === 'gmove') { d.pos = snapPos(d.axis === 'x' ? w[0] : w[1], e); d.off = inRuler(d.axis === 'x' ? 'y' : 'x', e) || p[d.axis === 'x' ? 0 : 1] < 0; preview([{ op: 'move_guide', id: d.id, pos: d.pos }]); }
  else if (d.kind === 'dimlabel') { const to = dimOffsetAt(d, w); if (to !== null) { d.to = typeof to === 'number' ? { off: to } : to; preview([{ op: 'set_constraint', page: S.page, id: d.id, ...d.to }]); } }
  else if (d.kind === 'move') {
    let dx = w[0] - d.w0[0], dy = w[1] - d.w0[1]; const only = e.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? 'x' : 'y') : null; if (only === 'x') dy = 0; else if (only) dx = 0; // Shift keeps the move straight
    const to = shift(d.start, dx, dy), s = e.altKey ? { dx: 0, dy: 0, lines: [], gaps: [] } : smartSnap(to, d.others, { tol: 6 / S.cam.z, guides: [...guidesNow().filter((g) => !d.deep.has(g.frame)), ...rulesAt(d.ruled, w, { x: [to.x0, to.x1], y: [to.y0, to.y1] })], grid: S.doc.grid.snap ? S.doc.grid.size : 0, only });
    d.dx = dx + s.dx; d.dy = dy + s.dy; S.snapLines = s.lines; S.gaps = s.gaps; d.pt = w; const into = settle(d.ids, { dx: d.dx, dy: d.dy, pt: w })[0]; d.into = into ? into.parent : null;
    if (d.held) preview([{ op: 'move_nodes', page: S.page, ids: d.ids, dx: d.dx, dy: d.dy }]); else S.shift = { ids: new Set(d.ids), dx: d.dx, dy: d.dy }; $('#selrow').hidden = true; draw();
  } else if (d.kind === 'resize') {
    const r = resizeTo(d.start, d.handle, w, { grid: gridMm(e), guides: [...guidesNow(), ...rulesAt(d.ruled, w)], others: d.others, tol: e.altKey ? 0 : 6 / S.cam.z, ratio: e.shiftKey, centre: e.altKey, min: 1 / S.cam.z }); d.box = r.box; S.snapLines = r.lines; preview(boxOps(d.start, d.box)); $('#selrow').hidden = true;
  } else if (d.kind === 'marquee') {
    d.box = { x0: Math.min(d.w0[0], w[0]), y0: Math.min(d.w0[1], w[1]), x1: Math.max(d.w0[0], w[0]), y1: Math.max(d.w0[1], w[1]) };
    S.sel = new Set([...d.add, ...marquee(workPage(), d.box, S.scope, boxAt).map((n) => n.id)]); $('#selrow').hidden = true; draw();
  } else if (d.kind === 'draw') {
    const a = d.start; let b = snapPt(w, e).map((v, i) => (Math.abs(v - a[i]) < 1e-9 && Math.abs(p[i] - d.at[i]) >= 2 ? a[i] + (p[i] - d.at[i]) / S.cam.z : v)); // thinner than the grid: as thin as it was drawn
    if (e.shiftKey) { const s = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); b = b.map((v, i) => a[i] + Math.sign(v - a[i] || p[i] - d.at[i] || 1) * s); }
    d.box = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) }; draw();
  } else if (d.kind === 'line') { d.end = snapPt(w, e, null, d.start); if (d.end[0] === d.start[0] && d.end[1] === d.start[1] && Math.hypot(p[0] - d.at[0], p[1] - d.at[1]) >= 4) d.end = e.shiftKey ? straightTo(d.start, w) : w; draw(); } // shorter than the grid: as short as it was drawn
  else if (d.kind === 'pencil') { if (Math.hypot(p[0] - d.last[0], p[1] - d.last[1]) >= 1.5) { d.pts.push(w); d.last = p; draw(); } }
  else if (d.kind === 'pen') { const a = S.pen.anchors.at(-1); a.ox = w[0]; a.oy = w[1]; a.ix = 2 * a.x - w[0]; a.iy = 2 * a.y - w[1]; draw(); }
  else if (d.kind === 'anchor' || d.kind === 'handle') preview([{ op: 'set_path', page: S.page, id: S.edit, anchors: editAnchors(d, w, e), closed: find(real(), S.edit).node.closed }]);
});

// ───────── making shapes
/** With a tool for one thing picked, Enter puts that thing in the middle of the view, the size it last was: the arrows and the size card do the rest. */
function placeByKey() {
  if (!['frame', 'rect', 'ellipse', 'line', 'text'].includes(S.tool) || S.drag || S.pen || S.textAt) return false; const f = freeNow(), c = cv.getBoundingClientRect(), mid = toWorld(S.cam, [(f.left + f.right) / 2 - c.left, (f.top + f.bottom) / 2 - c.top]), ls = lastSize();
  const z = S.tool === 'frame' ? ls : S.tool === 'line' ? { w: tapSize('line').w, h: 0 } : S.tool === 'text' ? { w: 0, h: 0 } : tapSize(S.tool), [x, y] = [snapPos(mid[0] - z.w / 2), snapPos(mid[1] - z.h / 2)];
  if (S.tool === 'text') openText(null, [x, y]); else if (S.tool === 'line') addPath([{ x, y }, { x: x + z.w, y }], false, [x, y]); else if (S.tool === 'frame') addFrame({ x0: x, y0: y, x1: x + z.w, y1: y + z.h }, ls.id); else addShape(S.tool, null, [x, y]);
  return true;
}
function addFrame(b, preset) {
  if (scopedGroup()) S.scope = null; // a frame is a sheet of its own, not a part of a group
  const r = change([{ op: 'add_frame', page: S.page, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, preset, parent: parentAt([b.x0, b.y0]) }], { quiet: true }); if (!r) return;
  const op = r.steps[0].op; remember(op.preset || { w: op.w, h: op.h }); S.sel = new Set([op.id]); blip(900); note(r.log[0] + '.', true); toolDone(); paintChrome();
}
/** The style a new shape of this kind starts with: the last one the person gave that kind, on this device, or the default. */
const styleFor = (kind) => ({ ...DEFAULT_STYLE[kind], ...(S.styles[kind] || {}) });
function learnStyle(n) { // remember how this person styles each kind of shape, so the next one starts that way
  if (!KINDS.includes(n.type)) return; const keep = { fill: n.fill, stroke: n.stroke }; if (n.type === 'text') Object.assign(keep, { font: n.font, weight: n.weight, align: n.align }); if (n.type === 'rect' && n.radius) keep.radius = n.radius;
  S.styles = { ...S.styles, [n.type]: keep }; store.set('styles', S.styles);
}
/** Where something new at a place belongs: in the frame under it, or in the group a person has gone into. */
const parentAt = (pt) => { const f = frameAt(page(), pt, S.solo?.out), g = scopedGroup(); if (g) { for (let p = f && at(f.id); p; p = p.parent && at(p.parent.id)) if (p.node.id === g) return canvasLocked(f.id) ? g : f.id; return g; } return f && !canvasLocked(f.id) && !at(f.id).hidden ? f.id : undefined; };
const scopedGroup = () => { const f = S.scope && at(S.scope); return f && f.node.type === 'group' && !f.locked && !f.hidden && !isOut(S.scope) ? S.scope : null; };
function made(r) { if (!r) return; const op = r.steps[0].op; S.sel = new Set([op.id]); blip(900); note(r.log[0] + '.', true); toolDone(); paintChrome(); }
/** A rectangle or an ellipse from a dragged box, or, for a tap, the size this person last used for that shape (40 mm to start). */
/** The size a tap places: the last one drawn with this tool, or 40 mm, unless that would be a speck or larger than the view at this zoom. */
const tapSize = (kind) => { const s = S.sizes[kind] || { w: 40, h: 40 }, px = Math.max(s.w, s.h) * S.cam.z; if (px >= 16 && px <= Math.max(S.view.w, S.view.h)) return s; const q = roundly(100 / S.cam.z); return { w: q, h: q }; };
function addShape(kind, box, at) {
  const sz = tapSize(kind), b = box || { x0: at[0], y0: at[1], x1: at[0] + sz.w, y1: at[1] + sz.h }, st = styleFor(kind);
  if (box) { S.sizes = { ...S.sizes, [kind]: { w: b.x1 - b.x0, h: b.y1 - b.y0 } }; store.set('sizes', S.sizes); }
  made(change([{ op: 'add_shape', page: S.page, kind, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, fill: st.fill, stroke: st.stroke, radius: kind === 'rect' ? st.radius : undefined, parent: parentAt([b.x0, b.y0]) }], { quiet: true }));
}
function addPath(anchors, closed, at) { const st = styleFor('path'); made(change([{ op: 'add_shape', page: S.page, kind: 'path', anchors, closed, fill: closed ? st.fill : null, stroke: st.stroke || DEFAULT_STYLE.path.stroke, parent: parentAt(at) }], { quiet: true })); }
// The pen: a tap adds a corner, a drag pulls out a curve; tap the first point to close, the last point, Enter or Esc to finish.
function penDown(e, p, w, tol, start, tap) {
  const a = S.pen ? S.pen.anchors : [], near = (q) => { const s = toScreen(S.cam, [q.x, q.y]); return Math.hypot(s[0] - p[0], s[1] - p[1]) <= tol; };
  if (a.length > 2 && near(a[0])) { tap(() => finishPen(true)); return; } if (a.length >= 2 && near(a.at(-1))) { tap(() => finishPen(false)); return; }
  const before = S.pen ? a.map((q) => ({ ...q })) : null; if (!S.pen) { S.pen = { anchors: a }; if (S.sel.size) { S.sel.clear(); closeBoxCard(); paintChrome(); } } // a new line: what was picked before is let go
  const q = snapPt(w, e, null, a.length ? [a.at(-1).x, a.at(-1).y] : null);
  const on = (z) => z && Math.abs(z.x - q[0]) < 1e-9 && Math.abs(z.y - q[1]) < 1e-9; if (on(a.at(-1))) { start({ kind: 'none' }); return; } if (a.length > 2 && on(a[0])) { tap(() => finishPen(true)); return; } // a side of no length is none; on the first point it is closed
  a.push({ x: q[0], y: q[1] }); start({ kind: 'pen', before }); $('#undo').disabled = false; paintStart(); paintScope(); draw();
}
/** Whatever is still being drawn or typed becomes part of the drawing, before it is saved, exported or left. What was picked stays picked. */
function finishAll() { closeText(); if (S.pen) { const sel = S.sel; finishPen(false); S.sel = new Set([...sel].filter(at)); paintChrome(); draw(); } }
function finishPen(closed) {
  const a = S.pen ? S.pen.anchors : []; S.pen = null;
  if (a.length >= 2) addPath(a.map((q) => ({ ...q })), closed, [a[0].x, a[0].y]); else { paintChrome(); draw(); }
}
// Editing a path's points: drag a point or a handle; a picked point goes with Delete. Esc, or a tap away from the path, finishes.
function editDown(p, w, tol, near) {
  const f = at(S.edit); if (!f || f.node.type !== 'path' || f.locked) return null;
  const on = (x, y) => { const s = toScreen(S.cam, [x, y]); return Math.hypot(s[0] - p[0], s[1] - p[1]) <= tol; };
  for (const [i, a] of f.node.anchors.entries()) for (const side of ['i', 'o']) if (a[side + 'x'] !== undefined && on(a[side + 'x'], a[side + 'y'])) return { kind: 'handle', i, side };
  for (const [i, a] of f.node.anchors.entries()) if (on(a.x, a.y)) { S.anchor = i; S.sides = []; return { kind: 'anchor', i, w0: w }; }
  if (hitTest(workPage(), w, { scope: S.scope, tol: near, box: boxAt })?.id !== S.edit) return null; const side = pickTarget(w, near, f.node, 'line'); return { kind: 'side', ref: side && side.ref };
}
/** The sides picked of the path being edited, one or two, for a size or to hold them level, upright, square or alike. */
const sidesNow = () => { const n = S.edit && at(S.edit)?.node; if (!n || n.type !== 'path' || !S.sides) return []; const all = geometryOf(n).lines; return S.sides.filter((r) => r in all); };
function tapSide(ref, w, tol) { const was = sidesNow(); if (!ref && holeAt(w, tol, S.edit)) tellHole(S.edit); S.anchor = null; S.sides = !ref ? [] : was.includes(ref) ? was.filter((r) => r !== ref) : [...was, ref].slice(-2); blip(760); paintChrome(); draw(); }
/** The shape whose line or fill is here, in whatever groups it lies: every file comes in as a group, and the tools that work on a line reach it there. */
function shapeAt(w, tol) { let n = hitTest(workPage(), w, { scope: S.scope, tol, box: boxAt }); while (n && (n.type === 'group' || n.type === 'frame')) n = hitTest(workPage(), w, { scope: n.id, tol, box: boxAt }); return n; }
/** The shape one of whose holes has its edge here: its holes are not layers of their own. */
function holeAt(w, tol, id = null) { const n = shapeAt(w, tol); if (!n || n.type !== 'path' || !n.rings || (id && n.id !== id)) return null; const far = (a) => nearestOn(edgesOf(a, true), w).d, d = Math.min(...n.rings.map(far)); return d <= tol && d < far(n.anchors) ? n : null; }
function tellHole(id) { note(`This hole is part of ${at(id).node.name}. Take the shape apart to measure, size or move it.`, { act: ['Take apart', () => takeApart(id)] }); }
/** The outside of a shape and each of its holes as layers of their own, all picked. */
function takeApart(id) { const r = change([{ op: 'take_apart', page: S.page, id }]); if (!r) return; S.edit = null; S.anchor = null; S.sel = new Set([id, ...r.steps[0].op.parts.map((q) => q.id).filter(Boolean)]); paintChrome(); draw(); blip(900); }
/** The edited path's points with the dragged point (its handles go with it) or handle (the other handle mirrors it, unless Alt) moved to `w`. */
function editAnchors(d, w, e) {
  const n = find(real(), S.edit).node, list = n.anchors.map((a) => ({ ...a })), a = list[d.i];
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
  const n = find(page(), id)?.node; if (!n || canvasLocked(id)) return;
  if (n.type === 'text') { openText(id); return; }
  if (n.type === 'path') { S.edit = id; S.anchor = null; S.sides = []; S.sel = new Set([id]); note('Tap a side to size it or hold it level.', { up: true, more: `Drag a point or a handle to move it. Tap two sides to make them square or alike.${coarse() ? '' : ' Delete removes the picked point; Esc finishes.'}` }); paintChrome(); draw(); }
}
/**
 * How large new words are: as large as the last ones of this drawing (the ones typed or sized last, or else the topmost), when those can be read
 * at this zoom, or else about 14 px on the screen, to a round number of points. What another drawing has does not count: it may be a room.
 */
function textSize() {
  const texts = (p) => [...walk(p.nodes)].map(({ node }) => node).filter((n) => n.type === 'text'), last = at(S.lastText)?.node || texts(real()).at(-1) || S.doc.pages.flatMap(texts).at(-1), px = last && last.type === 'text' ? last.size * S.cam.z : 0;
  return px >= 5 && px <= 100 ? last.size : roundly(14 / S.cam.z / PT) * PT;
}
// Text: typed straight onto the canvas in a box laid over it; it becomes a layer, or changes one, when you finish.
function openText(id, where) {
  const ted = $('#ted'), n = id ? find(page(), id).node : { ...styleFor('text'), fill: styleFor('text').fill, size: textSize(), font: styleFor('text').font || 'sans', weight: styleFor('text').weight || 400, align: 'left', x: where[0], y: where[1], text: '' };
  S.editingText = id || 'new'; S.textAt = { id, n }; Object.assign(ted.style, { lineHeight: String(LINE_HEIGHT), color: rgba(onCanvas(n.fill.color, id ? n : { ...n, type: 'text', w: 1, h: n.size }), n.fill.opacity), textAlign: n.align });
  ted.value = n.text; ted.hidden = false; placeText(); ted.focus(); ted.select(); draw();
}
/** The box being typed in lies over its place in the drawing, at its size, wherever the view goes. */
function placeText() { const ted = $('#ted'), { n } = S.textAt, [sx, sy] = toScreen(S.cam, [n.x, n.y]), r = cv.getBoundingClientRect(); Object.assign(ted.style, { left: r.left + sx + 'px', top: r.top + sy + 'px', font: cssFont(n, n.size * S.cam.z), lineHeight: String(LINE_HEIGHT) }); sizeText(); }
function sizeText() { const ted = $('#ted'), n = S.textAt.n, px = n.size * S.cam.z, t = textBox(ted.value || ' ', n.size, measureMm(n)); ted.style.width = Math.max(24, t.w * S.cam.z + px) + 'px'; ted.style.height = t.lines.length * LINE_HEIGHT * px + 4 + 'px'; }
function closeText() {
  const ted = $('#ted'); if (ted.hidden || !S.textAt) return; const { id, n } = S.textAt, v = ted.value.replace(/\s+$/, ''); ted.hidden = true; S.editingText = null; S.textAt = null;
  if (!v.trim()) { if (id) change([{ op: 'remove_nodes', page: S.page, ids: [id] }]); draw(); return; } // emptied text goes, as in Figma
  const t = textBox(v, n.size, measureMm(n));
  if (id) { if (v !== n.text) change([{ op: 'set_text', page: S.page, id, text: v, w: t.w, h: t.h }], { quiet: true }); draw(); return; }
  const r = change([{ op: 'add_shape', page: S.page, kind: 'text', x: n.x, y: n.y, w: t.w, h: t.h, text: v, size: n.size, font: n.font, weight: n.weight, align: n.align, fill: n.fill, parent: parentAt([n.x, n.y]) }], { quiet: true }); if (r) S.lastText = r.steps[0].op.id; made(r);
}

/** The step that takes the selection from box `b` to box `nb`, each layer keeping its place and share of the whole. */
function boxOps(b, nb) {
  const sx = (nb.x1 - nb.x0) / Math.max(b.x1 - b.x0, 1e-12), sy = (nb.y1 - nb.y0) / Math.max(b.y1 - b.y0, 1e-12), all = indexOf(real());
  const list = [...S.sel].map((id) => all.get(id)).filter(Boolean).map(({ node }) => { const o = boxAt(node); return { id: node.id, x: nb.x0 + (o.x0 - b.x0) * sx, y: nb.y0 + (o.y0 - b.y0) * sy, w: (o.x1 - o.x0) * sx, h: (o.y1 - o.y0) * sy }; });
  return list.length === 1 ? [{ op: 'set_box', page: S.page, ...list[0] }] : [{ op: 'set_boxes', page: S.page, boxes: list }];
}
let lastTap = { t: 0, id: null };
function endPointer(e) {
  const rec = pts.get(e.pointerId); if (!rec) return; pts.delete(e.pointerId); clearTimeout(press);
  if (pinch) { if (pts.size >= 2) { Object.assign(pinch, pinchBase()); return; } if (!pts.size) { const q = pinch; pinch = null; if (!q.moved && !S.penSeen && performance.now() - q.t < 350) { if (q.fingers === 2) undo(); else redo(); } } return; }
  const d = S.drag; S.drag = null; S.snapLines = []; S.gaps = []; S.snapMark = null; snapCache = null; if (!d) return; cv.style.cursor = toolCursor(); noPreview();
  const p = canvasPt(e), w = toWorld(S.cam, p);
  if (d.kind === 'gmove') {
    if (d.moved && d.off) { change([{ op: 'remove_guide', id: d.id }], { quiet: true }); blip(300); note('Guide removed.', true); }
    else if (d.moved && d.pos !== d.start) { change([{ op: 'move_guide', id: d.id, pos: d.pos }], { quiet: true }); blip(820); }
    else tapGuide(d.id, d.at);
  } else if (d.kind === 'gpick') tapGuide(d.id, d.at);
  else if (d.kind === 'move') {
    if (d.moved && (d.dx || d.dy)) { const into = settle(d.ids, { dx: d.dx, dy: d.dy, pt: d.pt }); if (change([{ op: 'move_nodes', page: S.page, ids: d.ids, dx: d.dx, dy: d.dy }, ...into], { quiet: true })) { blip(into.length ? 980 : 820); if (into.length && S.scope) { S.scope = into[0].parent; paintChrome(); } } }
    else if (!d.moved && d.off !== undefined) { if (d.off) { S.sel.delete(d.off); paintChrome(); } } else if (!d.moved) { if (S.several) toggleOne(d.node); else tapNode(d.node, d.at, e); }
  } else if (d.kind === 'resize') { if (d.moved && d.box) { const ns = selNodes(); if (sizing(ns, () => change(boxOps(d.start, d.box), { quiet: true, help: dimHelp(ns, boxOps(d.start, d.box)) }))) blip(820); } else if (S.several && !d.moved) { const n = hitTest(workPage(), w, { scope: S.scope, tol: tolMm(e) / 2, labels, box: boxAt, within: true }); if (n) toggleOne(n.id); } else if (!d.moved && S.sel.size === 1) tapNode([...S.sel][0], d.at, e); } // a handle that was not dragged: a tap on the layer
  else if (d.kind === 'sizelabel') { if (!d.moved) openBox('w'); }
  else if (d.kind === 'dimlabel') { if (d.moved && d.to) change([{ op: 'set_constraint', page: S.page, id: d.id, ...d.to }], { quiet: true }); else { const r = cv.getBoundingClientRect(); openDim(d.id, [d.at[0] + r.left, d.at[1] + r.top]); } }
  else if (d.kind === 'marquee') { if (!d.moved && d.node) { if (S.several) toggleOne(d.node); else tapNode(d.node, d.at, e); } else if (!d.moved && !e.shiftKey && !S.several) { if (!S.sel.size && S.scope) S.scope = null; S.sel.clear(); closeBoxCard(); } paintChrome(); }
  else if (d.kind === 'pan') { if (!d.moved && d.tap) d.tap(); }
  else if (d.kind === 'draw') {
    let b = d.box; const px = 1 / S.cam.z, tapped = !d.moved || !b || (b.x1 - b.x0 < 4 * px && b.y1 - b.y0 < 4 * px), ls = lastSize(); // a drag as long as this is a shape, however thin
    if (tapped) b = { x0: d.start[0], y0: d.start[1], x1: d.start[0] + ls.w, y1: d.start[1] + ls.h };
    else b = { ...b, x1: Math.max(b.x1, b.x0 + px), y1: Math.max(b.y1, b.y0 + px) };
    if (d.shape !== 'frame') addShape(d.shape, tapped ? null : b, d.start);
    else addFrame(b, tapped && ls.id ? ls.id : undefined);
  } else if (d.kind === 'line') { if (d.moved && d.end && Math.hypot(d.end[0] - d.start[0], d.end[1] - d.start[1]) > 0) addPath([{ x: d.start[0], y: d.start[1] }, { x: d.end[0], y: d.end[1] }], false, d.start); else note('Drag to draw a line. The pen joins several.'); }
  else if (d.kind === 'pencil') {
    if (d.pts.length > 2) { const a = d.pts[0], z = d.pts.at(-1), shut = d.pts.length > 8 && Math.hypot(a[0] - z[0], a[1] - z[1]) * S.cam.z < 10; addPath(smoothStroke(shut ? d.pts.slice(0, -1) : d.pts, 1.2 / S.cam.z, { closed: shut }), shut, a); }
  } else if (d.kind === 'anchor' || d.kind === 'handle') { if (d.moved) { change([{ op: 'set_path', page: S.page, id: S.edit, anchors: editAnchors(d, w, e), closed: find(page(), S.edit).node.closed }], { quiet: true }); blip(820); } }
  else if (d.kind === 'side') { if (!d.moved) tapSide(d.ref, w, tolMm(e)); }
  else if (d.kind === 'textplace') { if (!d.moved) openText(null, d.w0); }
  draw(); paintRow();
}
function tapNode(id, where, e) { // a second tap on the same thing goes inside it
  const now = performance.now(), n = find(page(), id)?.node;
  if (lastTap.id === id && now - lastTap.t < 400 && n && (n.children || []).length) { S.scope = id; const w = toWorld(S.cam, where), k = hitTest(workPage(), w, { scope: id, tol: tolMm(e) / 2, box: boxAt, within: true }); S.sel = new Set(k ? [k.id] : []); lastTap = { t: 0, id: null }; paintChrome(); draw(); blip(900); return; }
  if (lastTap.id === id && now - lastTap.t < 400 && n && ['path', 'text'].includes(n.type)) { lastTap = { t: 0, id: null }; startEdit(id); return; }
  if (lastTap.id === id && now - lastTap.t < 400 && n && ['rect', 'ellipse'].includes(n.type) && !canvasLocked(id)) { lastTap = { t: 0, id: null }; note(`${n.type === 'rect' ? 'A rectangle' : 'An ellipse'} has sizes, not points.`, { act: ['Turn into a path', () => toPath([id])] }); return; }
  lastTap = { t: now, id }; if (!(e && e.shiftKey)) S.sel = new Set([id]); paintChrome();
}
function tapGuide(id, where) { const now = performance.now(), r = cv.getBoundingClientRect(), sp = [where[0] + r.left, where[1] + r.top]; if (lastTap.id === id && now - lastTap.t < 400) { openGuide(id, sp); lastTap = { t: 0, id: null }; return; } lastTap = { t: now, id }; }
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', (e) => { if (!pts.delete(e.pointerId)) return; if (!pts.size) pinch = null; dropDrag(); });
cv.addEventListener('pointerleave', () => { S.cursor = null; S.hover = null; S.hoverNode = null; draw(); });
cv.addEventListener('dblclick', (e) => { const g = guideAt(S.cam, guidesNow(), canvasPt(e)); if (g) openGuide(g.id, [e.clientX, e.clientY]); });
cv.addEventListener('wheel', (e) => {
  e.preventDefault(); const p = canvasPt(e), k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  if (e.ctrlKey || e.metaKey) S.cam = zoomAt(S.cam, Math.exp(-e.deltaY * k * 0.0025), p);
  else S.cam = pan(S.cam, -(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k);
  viewChanged();
}, { passive: false });
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault());

// ───────── buttons, fields and keys
/** Words typed in a field are the field's; a button or a row with the keyboard on it has Enter and Space to itself. */
/** Ctrl+Z and Ctrl+Y in a field that holds just what it was given are the drawing's: there is no typing in it to take back. */
function stepInField(e) {
  const f = e.target, k = String(e.key).toLowerCase(); if (!(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && k !== 'y') || S.loading || f.tagName === 'TEXTAREA' || (f.tagName === 'INPUT' && touched(f))) return false;
  e.preventDefault(); if (k === 'y' || e.shiftKey) redo(); else undo(); if (!$('#boxcard').hidden) paintBox(true); if (!$('#dpop').hidden) paintDim(true); if (f === document.activeElement) f.select?.(); return true;
}
const typing = (t) => !!(t && t.matches && t.matches('input,select,textarea')), held = (t) => !!(t && t.closest && t.closest('button,a,summary,[role=treeitem]'));
const closeBoxCard = () => { depart('#boxcard'); $('#boxcard').hidden = true; arrange(); };
const settings = (on = $('#sheet').hidden) => { if (on === !$('#sheet').hidden) return; if (on) { openBeside(() => { $('#sheet').hidden = false; onlyCard('#sheet'); paintChrome(); }); arrive('#sheet'); } else { depart('#sheet'); $('#sheet').hidden = true; viewBack(); paintChrome(); } };
document.addEventListener('click', (e) => {
  if (isSpent(e)) { e.preventDefault(); return; } if (e.detail === 0) keyed = true; if (!$('#keys').hidden && !e.target.closest('#keys,[data-action]')) $('#keys').hidden = true;
  if (e.detail > 0) { const b = e.target.closest('#hl button,#hr button,#tbar button,#bot button,#selrow button'); if (b) b.blur(); } // a click leaves the keyboard with the drawing, so Space pans and Enter ends a path
  const act = e.target.closest('[data-action]'); if (act) { closeMenus(keyed); if (act.dataset.action === 'more') { const r = act.getBoundingClientRect(); cursorMenu([r.left, r.bottom + 6]); } else runAction(act.dataset.action); return; }
  const tg = e.target.closest('[data-tag]'); if (tg) { closeMenus(); change([{ op: 'tag_nodes', page: S.page, ids: [...S.sel], tag: tg.dataset.tag || null }], { quiet: true }); return; }
  const tl = e.target.closest('[data-tool]'); if (tl) { closeMenus(); setTool(tl.dataset.tool); blip(700); return; }
  const b = e.target.closest('[data-act]'); if (!b) { if (!e.target.closest('.menu') && performance.now() - S.menuAt > 400) closeMenus(); return; }
  const a = b.dataset.act;
  if (a === 'undo') undo(); else if (a === 'redo') redo();
  else if (a === 'theme') { const light = !document.body.classList.contains('light'); document.body.classList.toggle('light', light); store.set('theme', light ? 'light' : 'dark'); readColours(); paintChrome(); draw(); blip(600); }
  else if (a === 'settings') { settings(); blip(740); }
  else if (a === 'zoommenu') { if ($('#zmenu')) closeMenus(); else zoomMenu(); }
  else if (a === 'moretools') { if ($('#tmenu')) closeMenus(); else toolsMenu(); }
  else if (a === 'grid') change([{ op: 'set_grid', show: !S.doc.grid.show }], { quiet: true });
  else if (a === 'snap') change([{ op: 'set_grid', snap: !S.doc.grid.snap }], { quiet: true });
  else if (a === 'pagemenu') { if ($('#pmenu')) closeMenus(); else pageMenu(); }
  else if (a === 'clearguides') change([{ op: 'clear_guides', page: S.page }]);
  else if (a === 'sound') { S.sound = !S.sound; store.set('sound', S.sound); paintChrome(); blip(880); }
  else if (a === 'tip') { const t = $('#' + (b.dataset.for || 'tip-guides')); t.hidden = !t.hidden; b.setAttribute('aria-expanded', String(!t.hidden)); }
  else if (a === 'gp-set') setGuideFromField();
  else if (a === 'several') pickSeveral();
  else if (a === 'gp-lock') { const g = page().guides.find((q) => q.id === S.guide); if (g) change([{ op: g.locked ? 'unlock_guide' : 'lock_guide', id: g.id }], { quiet: true }); blip(g && g.locked ? 500 : 300); }
  else if (a === 'gp-del') { if (S.guide) { change([{ op: 'remove_guide', id: S.guide }]); closeGuide(); } }
  else if (a === 'gp-close') closeGuide();
  else if (a === 'layers') runAction('layers');
  else if (a === 'leave' && S.pen) finishPen(false);
  else if (a === 'leave' && S.several) pickSeveral(false);
  else if (a === 'leave' && S.solo) showOnly(null);
  else if (a === 'leave') { S.scope = null; S.sel.clear(); paintChrome(); draw(); }
  else if (a === 'bx-close') closeBoxCard();
  else if (a === 'bx-fill' || a === 'bx-stroke') { toggleStyle(a.slice(3)); }
  else if (a === 'bx-bold') styleField('bold');
  else if (['bx-offset', 'bx-fillet', 'bx-turn'].includes(a)) { const [q, run] = { 'bx-offset': ['#bx-offby', runOffset], 'bx-fillet': ['#bx-filr', runFillet], 'bx-turn': ['#bx-turnby', runTurn] }[a], said = readAs($(q).value, unit()); if (run()) { blip(900); if (said) note(said, { stay: true, undo: true }); } }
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
  else if (a === 'f-new') newDrawing();
  else if (a === 'example') openExample();
  else if (a === 'xdims') { S.dims = !S.dims; store.set('xdims', S.dims); paintChrome(); blip(880); }
  else if (a === 'f-open') $('#fpick').click();
  else if (a === 'f-save') saveCopy();
  else if (a.startsWith('x-')) exportNow(a.slice(2));
  else if (a === 'f-tap') { const go = tapWaiting; tapWaiting = null; $('#fsave').hidden = true; if (go) go(); }
  else if (a === 'f-install') installNow();
  else if (a === 'f-update') offline.applyUpdate();
});
$('#page').addEventListener('change', (e) => { goPage(e.target.value); e.target.blur(); viewChanged(); paintChrome(); seePage(); });
for (const id of ['#units', '#units2']) $(id).addEventListener('change', (e) => { if (change([{ op: 'set_units', units: e.target.value }])) store.set('unit', e.target.value); if (id === '#units') e.target.blur(); });
for (const id of ['#gsize', '#gsize2']) field(id, () => { const r = parseLength($(id).value, unit()); if (r.error || !(r.mm > 0)) return refuse(id, r.error || 'The grid size has to be more than zero.'); const ok = change([{ op: 'set_grid', size: r.mm }]); fill($(id), formatLength(S.doc.grid.size, unit())); return !!ok; }, { leave: () => { if (id === '#gsize') $(id).blur(); } });
field('#gevery', () => { const n = parseNumber($('#gevery').value); if (!Number.isInteger(n)) return refuse('#gevery', 'Type a whole number of cells.'); const ok = change([{ op: 'set_grid', every: n }]); fill($('#gevery'), String(S.doc.grid.every)); return !!ok; }, { leave: () => {} });
field('#gp-pos', () => setGuideFromField(), { leave: closeGuide, always: true });
for (const k of ['x', 'y', 'w', 'h']) field('#bx-' + k, () => boxField(k), { stay: true });
$('#bx-preset').addEventListener('change', (e) => { const n = selNodes()[0], p = PRESET[e.target.value]; if (!n || !p) return; if (change([{ op: 'set_box', page: S.page, id: n.id, x: n.x, y: n.y, w: p.w, h: p.h }], { quiet: true })) remember(p.id); });
for (const id of ['#bx-gkind', '#bx-gcount', '#bx-ggutter', '#bx-gmargin', '#bx-gsize']) field(id, gridFields);
for (const [id, w] of [['#bx-fill', 'fill'], ['#bx-fillop', 'opacity'], ['#bx-stroke', 'stroke'], ['#bx-sw', 'width'], ['#bx-dash', 'line'], ['#bx-fillhex', 'fillhex'], ['#bx-strokehex', 'strokehex'], ['#bx-rad', 'radius'], ['#bx-tsize', 'tsize'], ['#bx-font', 'font'], ['#bx-align', 'align']]) field(id, () => styleField(w));
for (const [id, fn] of [['#bx-offby', runOffset], ['#bx-filr', runFillet], ['#bx-turnby', runTurn]]) field(id, () => { const ok = fn(); if (ok) blip(900); return ok; }, { always: true, deed: true });
for (const id of ['#bx-len', '#bx-ang']) field(id, () => { const ok = lineField(); if (ok) blip(880); return ok; });
$('#xwhat').addEventListener('change', () => { S.what = $('#xwhat').value; paintExports(); });
field('#dp-val', () => setDimFromField(), { leave: closeDim, always: true }); $('#dp-val').addEventListener('keydown', (e) => { stepInField(e); e.stopPropagation(); });
$('#pe-new').addEventListener('keydown', (e) => { stepInField(e); if (e.key === 'Enter') addParam(); if (e.key !== 'Escape') e.stopPropagation(); }); $('#pn-new').addEventListener('keydown', (e) => { stepInField(e); if (e.key === 'Enter') $('#pe-new').focus(); if (e.key !== 'Escape') e.stopPropagation(); });
$('#plist').addEventListener('change', (e) => { const f = e.target.closest('[data-param]'); if (!f) return; const v = f.value.trim(), q = (S.doc.params || []).find((x) => x.name === f.dataset.param); if (!q || v === q.expr) return; const said = readAs(v, exprUnits(S.doc)); if (!keepInView(page().nodes.map((n) => n.id), () => change([{ op: 'set_param', name: q.name, expr: v }], { quiet: true }))) { f.classList.add('bad'); } else { blip(880); if (said) note(said, { stay: true, undo: true }); } paintParams(); });
$('#plist').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-param]')) e.target.blur(); if (e.key !== 'Escape') e.stopPropagation(); });
$('#askin').addEventListener('input', paintAsk);
$('#askin').addEventListener('keydown', (e) => { stepInField(e); if (e.key === 'Enter') { e.preventDefault(); askNow(); } if (e.key === 'Escape') { e.preventDefault(); if (asking) asking.abort(); else toggleAsk(false); } e.stopPropagation(); });
for (const id of ['#ai-prov', '#ai-key', '#ai-model', '#ai-base']) $(id).addEventListener('change', saveAI);
for (const id of ['#ai-key', '#ai-model', '#ai-base']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(id).blur(); if (e.key !== 'Escape') e.stopPropagation(); });
$('#ted').addEventListener('input', sizeText);
$('#ted').addEventListener('keydown', (e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); $('#ted').blur(); } e.stopPropagation(); });
$('#ted').addEventListener('blur', closeText);
/**
 * The keys for files (Ctrl+S, Ctrl+Shift+S, Ctrl+O, Ctrl+P) count while typing too, where the browser would save or print the page itself: first what is
 * typed is taken, as Enter does, and if it cannot be, the word about that stands and nothing else is done. Those with Alt are left alone, as on many keyboards they type a letter.
 */
document.addEventListener('keydown', (e) => {
  const f = e.target; if (!typing(f) || S.loading || $('#dlg').open || e.altKey || !(e.ctrlKey || e.metaKey)) return; const key = keyOf(e), a = ACTIONS.find((x) => x.group === 'File' && x.key === key); if (!a) return;
  e.preventDefault(); e.stopPropagation(); if (ends.has(f)) ends.get(f)(); else if (f !== $('#askin')) f.blur(); if (!f.classList.contains('bad')) perform(a);
}, true);
let clipWait = 0; // a browser that sends no clipboard event for the keys still copies and pastes, a moment later
document.addEventListener('keydown', (e) => {
  if ($('#dlg').open) return; keyed = true; if (e.key === 'Alt') { S.measuring = true; draw(); }
  if (typing(e.target) && e.key === 'Escape') { const c = e.target.closest('#sheet,#files,#params'); if (c) { e.preventDefault(); ({ sheet: () => settings(false), files: () => toggleFiles(false), params: () => toggleParams(false) })[c.id](); } } // in a card's field Esc closes the card
  if (typing(e.target)) { stepInField(e); return; } if (S.loading) return; const mod = e.ctrlKey || e.metaKey, k = e.key;
  if ((k === ' ' || k === 'Enter') && !mod && held(e.target)) return;
  if (S.drag) { if (k === 'Escape' || (mod && k.toLowerCase() === 'z')) { e.preventDefault(); dropDrag(); } return; } // in the middle of a drag only the ways out of it count
  if ((k === 'Delete' || k === 'Backspace') && !mod && S.dimSel && !$('#dpop').hidden) { e.preventDefault(); if ($('#dp-del').disabled) note('That layer is locked. Unlock it first.'); else $('#dp-del').click(); return; } // the open card's own Delete
  if (S.pen && (k === 'Enter' || k === 'Escape')) { e.preventDefault(); finishPen(false); return; }
  if (S.several && k === 'Escape' && !$('#cmenu') && $('#boxcard').hidden) { e.preventDefault(); pickSeveral(false); return; }
  if (k === 'Enter' && !mod && !e.altKey && placeByKey()) { e.preventDefault(); return; }
  if (S.edit && k === 'Escape' && !$('#cmenu')) { S.edit = null; S.anchor = null; paintChrome(); draw(); return; }
  if (S.edit && !mod && !e.shiftKey && (k === 'Delete' || k === 'Backspace')) { e.preventDefault(); if (S.anchor === null) note('Pick a point to delete it. To delete the whole path, press Esc first.'); else removeAnchor(); return; }
  if (k === ' ') { e.preventDefault(); if (!e.repeat) { S.space = true; cv.style.cursor = 'grab'; } return; }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (k.startsWith('Arrow') && S.sel.size && !mod && !e.altKey) { // nudge: one step of the drawing unit, ten with Shift
    e.preventDefault(); const step = { mm: 1, cm: 1, in: 25.4 / 16, pt: UNITS.pt, px: UNITS.px }[unit()] * (e.shiftKey ? 10 : 1), dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0, ids = topIds();
    if (change([{ op: 'move_nodes', page: S.page, ids, dx, dy }, ...settle(ids, { dx, dy })], { quiet: true, merge: 'nudge:' + ids.join() })) { const b = selBox(); $('#said').textContent = `X ${fmt(b.x0)}, Y ${fmt(b.y0)}`; } return;
  }
  if ((k === 'Delete' || k === 'Backspace') && S.guide && !S.sel.size) { const g = page().guides.find((q) => q.id === S.guide); if (g && !g.locked) { change([{ op: 'remove_guide', id: g.id }]); closeGuide(); } else if (g) note('That guide is locked. Unlock it first.'); return; }
  if (k === 'Escape') { // the first Esc closes whatever is open on top; the next lets go of the selection, then leaves the group or frame
    const open = ['#cmenu', '#zmenu', '#pmenu', '#tmenu'].some((q) => $(q)) ? 'menu' : ['#keys', '#sheet', '#files', '#dpop', '#boxcard', '#gpop'].some((q) => !$(q).hidden) || !!S.dimPick;
    closeMenus(true); if (open !== 'menu') { closeGuide(); closeBoxCard(); closeDim(); S.dimPick = null; $('#keys').hidden = true; settings(false); toggleFiles(false); arrange(); }
    if (open) { paintChrome(); draw(); return; }
    if (S.sel.size) S.sel.clear(); else if (S.solo) { if (S.tool === 'select') { showOnly(null); return; } } else if (S.scope) { const f = at(S.scope); S.sel = new Set([S.scope]); S.scope = f && f.parent ? f.parent.id : null; } if (S.tool !== 'select') setTool('select'); paintChrome(); draw(); return; }
  if (!mod && (k === '+' || k === '=')) { zoomBy(1.5); return; }
  if (!mod && (k === '-' || k === '_')) { zoomBy(1 / 1.5); return; }
  const key = keyOf(e), a = ACTIONS.find((x) => x.key === key && x.when(ctx()));
  if (a && a.native) { clearTimeout(clipWait); clipWait = setTimeout(() => a.run(ctx()), 150); return; }
  if (a) { e.preventDefault(); perform(a); return; }
  const no = whyNot(ACTIONS.find((x) => x.key === key), ctx()); if (no) { e.preventDefault(); note(no); }
});
document.addEventListener('keyup', (e) => { if (e.key === 'Alt') { S.measuring = false; draw(); } if (e.key === ' ') { S.space = false; cv.style.cursor = toolCursor(); } });
addEventListener('blur', () => { S.space = false; S.measuring = false; });
const leftAlone = (e) => typing(e.target) || $('#dlg').open || !!String((window.getSelection && window.getSelection()) || ''); // a field's words, or words marked on the page, are the browser's to copy
document.addEventListener('copy', (e) => { clearTimeout(clipWait); if (!leftAlone(e) && S.sel.size) copyNow(false, e); });
document.addEventListener('cut', (e) => { clearTimeout(clipWait); if (!leftAlone(e) && S.sel.size) cutNow(false, e); });
document.addEventListener('paste', (e) => { // Draft's own layers, or SVG copied from Figma, Illustrator or a web page
  clearTimeout(clipWait); const cd = e.clipboardData; if (typing(e.target) || $('#dlg').open || !cd || S.loading) return; e.preventDefault();
  const own = cd.getData(CLIP_TYPE), svg = cd.getData('image/svg+xml') || cd.getData('text/plain'), c = (own && ownClip(own, svg)) || (svg && lastClip(svg)); if (c) { pasteClip(c); return; }
  if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg)) { bringIn('Pasted SVG', svg); return; }
  const fs = [...(cd.files || [])]; if (fs.length) openFiles(fs); else note('There is nothing to paste here. Draft takes layers copied in Draft, and SVG from Figma, Illustrator or a web page.');
});
new ResizeObserver(() => { for (const q of ['#gpop', '#dpop']) if (!$(q).hidden) { const r = $(q).getBoundingClientRect(); placeCard($(q), r.left, r.top); } arrange(); draw(); }).observe(document.body);
for (const q of ['(max-width:699px)', '(max-height:520px)', '(max-width:899px)']) matchMedia(q).addEventListener?.('change', () => paintChrome());
{ // the keys on the screen of a phone: what stands at the bottom goes up with them
  const v = window.visualViewport, up = () => { const k = v.scale > 1.01 ? 0 : Math.round(innerHeight - v.height - v.offsetTop), on = coarse() && k > 120, root = document.documentElement; root.style.setProperty('--kb', on ? k + 'px' : '0px'); root.classList.toggle('typing', on); };
  if (v) for (const t of ['resize', 'scroll']) v.addEventListener(t, up);
}
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (store.get('theme', null) === null) { document.body.classList.toggle('light', matchMedia('(prefers-color-scheme: light)').matches); readColours(); paintChrome(); draw(); } });

// ───────── constraints, dimensions and parameters
let dimHits = []; // dimension labels and constraint marks on the screen, for picking
const GLYPH = { horizontal: 'H', vertical: 'V', parallel: '∥', perpendicular: '⊥', equal: '=', tangent: 'T', coincident: '•', fixed: 'F' };
const round2 = (v) => Math.round(v * 100) / 100;
/** Constraint marks and dimensions, over the shapes. Hidden layers keep theirs hidden too. */
function drawConstraints() {
  dimHits = []; const pg = page(), cons = pg.constraints || [], c = S.cam;
  if (!cons.length && !S.dimPick && !S.dimHover) return;
  const geo = pageGeometry(pg, [...refsOf(pg), ...[S.dimPick, S.dimHover].filter(Boolean).map((t) => t.ref)]), hotIds = new Set([...S.sel].flatMap((id) => { const f = at(id); return f ? [...walk([f.node])].map(({ node }) => node.id) : []; }));
  cx.save(); screenOn(); cx.lineWidth = 1; cx.font = '10.5px ' + colours.mono; const count = new Map();
  const pill = (x, y, text, col, id, bold) => { const tw = cx.measureText(text).width + 10, b = { x0: x - tw / 2, y0: y - 9, x1: x + tw / 2, y1: y + 9 }; cx.fillStyle = colours.ground; cx.globalAlpha = 0.88; cx.beginPath(); cx.roundRect ? cx.roundRect(b.x0, b.y0, tw, 18, 6) : cx.rect(b.x0, b.y0, tw, 18); cx.fill(); cx.globalAlpha = 1; if (bold) { cx.strokeStyle = col; cx.stroke(); } cx.fillStyle = col; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(text, x, y + 0.5); cx.textAlign = 'start'; cx.textBaseline = 'alphabetic'; dimHits.push({ id, box: b }); };
  const markAt = (r) => { if (r in geo.points) return geo.points[r]; if (r in geo.lines) { const [a, b] = geo.lines[r].map((q) => geo.points[q]); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } const ci = geo.circles[r]; const ctr = geo.points[ci.c]; return [ctr[0], ctr[1] - ci.r]; };
  for (const k of cons) {
    if (!k.refs.every((r) => kindOfRef(geo, r)) || k.refs.every((r) => !visibleNode(at(nodeOfRef(r)).node))) continue;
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
  cx.stroke(); const [mx, my] = sc(lay.mid); pill(mx, my, dimensionText(k, unit(), { withExpr: true }), col, k.id, hot);
}
/** The point, side or circle under the pointer: points first, then sides, then circles; or only the sides of one layer. */
function pickTarget(w, tol, only = null, kind = null) {
  const by = (n) => { const b = boxAt(n); return w[0] >= b.x0 - tol && w[0] <= b.x1 + tol && w[1] >= b.y0 - tol && w[1] <= b.y1 + tol; }, geo = only ? geometryOf(only) : geometryIn([...walk(page().nodes)].map(({ node }) => node).filter((n) => n.type !== 'group' && by(n))), seen = (r) => { const f = at(nodeOfRef(r)); return !!f && visibleNode(f.node); };
  let best = null, bd = tol;
  if (!kind) for (const [r, q] of Object.entries(geo.points)) { const d = Math.hypot(q[0] - w[0], q[1] - w[1]); if (d <= bd && seen(r)) { best = { kind: 'point', ref: r }; bd = d; } }
  if (best) return best; bd = tol;
  for (const [r, [i, j]] of Object.entries(geo.lines)) { const a = geo.points[i], b = geo.points[j], d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((w[0] - a[0]) * d[0] + (w[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1))), dist = Math.hypot(a[0] + t * d[0] - w[0], a[1] + t * d[1] - w[1]); if (dist <= bd && seen(r)) { best = { kind: 'line', ref: r }; bd = dist; } }
  if (best || kind) return best; bd = tol;
  for (const [r, ci] of Object.entries(geo.circles)) { const q = geo.points[ci.c], dist = Math.abs(Math.hypot(q[0] - w[0], q[1] - w[1]) - ci.r); if (dist <= bd && seen(r)) { best = { kind: 'circle', ref: r }; bd = dist; } }
  return best;
}
/** The Dimension tool: tap one thing, then another (or empty space to finish with one). */
function dimTap(w, tol, e) {
  const t = pickTarget(w, tol), A = S.dimPick, geo = pageGeometry(page(), [A, t].filter(Boolean).map((q) => q.ref));
  if (!A) { const whole = t ? null : holeAt(w, tol); if (whole) tellHole(whole.id); else if (!t) note('Tap a point, a side or a circle to measure it. Then tap a second one, or empty space to finish.'); else S.dimPick = { ...t, at: w }; draw(); return; }
  const B = t && t.ref !== A.ref ? t : null, P = (r) => geo.points[r];
  const axisOf = (p, q) => (e.shiftKey ? (Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]) ? 'x' : 'y') : Math.abs(q[1] - p[1]) < 1e-7 ? 'x' : Math.abs(q[0] - p[0]) < 1e-7 ? 'y' : undefined);
  const pp = (r1, r2) => { const ax = axisOf(P(r1), P(r2)); return { type: 'distance', refs: [r1, r2], ...(ax ? { axis: ax } : {}) }; };
  const centre = (r) => geo.circles[r].c;
  let op = null;
  if (A.kind === 'point' && !B) { note('Tap a second point or a side, or Esc to stop.'); return; }
  if (A.kind === 'point' && B.kind === 'point') op = pp(A.ref, B.ref);
  else if (A.kind === 'point' && B.kind === 'line' || A.kind === 'line' && B && B.kind === 'point') op = { type: 'distance', refs: [A.ref, B.ref] };
  else if (A.kind === 'line' && !B) { const [i, j] = geo.lines[A.ref]; op = pp(i, j); }
  else if (A.kind === 'line' && B.kind === 'line') { const [a, b] = geo.lines[A.ref].map(P), [p, q] = geo.lines[B.ref].map(P), cr = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]); op = Math.abs(cr) < 1e-9 * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(q[0] - p[0], q[1] - p[1]) ? { type: 'distance', refs: [A.ref, geo.lines[B.ref][0]] } : { type: 'angle', refs: [A.ref, B.ref], rays: raysOf(geo, [A.ref, B.ref], [A.at, w]) }; }
  else if (A.kind === 'circle' && !B) op = { type: 'radius', refs: [A.ref], diameter: !e.altKey };
  else if (A.kind === 'circle' && B.kind === 'circle') op = pp(centre(A.ref), centre(B.ref));
  else if (A.kind === 'circle' || B.kind === 'circle') { const [a, b] = [A, B].map((t) => (t.kind === 'circle' ? centre(t.ref) : t.ref)); op = A.kind === 'line' || B.kind === 'line' ? { type: 'distance', refs: [a, b] } : pp(a, b); }
  S.dimPick = null; if (!op) return draw();
  const off = op.type === 'angle' ? 36 / S.cam.z : t ? offsetAt(geo, op, 24 / S.cam.z) : offsetAt(geo, op, 12 / S.cam.z, w), r = change([{ op: 'add_constraint', page: S.page, ...op, dim: { off } }], { quiet: true }); // where the second tap was, if that was on nothing
  if (r) { blip(900); toolDone(); const cr = cv.getBoundingClientRect(), sp = toScreen(S.cam, w); openDim(r.steps[0].op.id, [sp[0] + cr.left, sp[1] + cr.top]); } else draw();
}
/** The side of the corner an angle's label is dragged to, as the rays it lies between; nothing while it stays on its side, or when a formula sets the angle. */
function sideOf(geo, k, v, w) {
  const [u, t] = k.refs.map((r) => { const [a, b] = geo.lines[r].map((q) => geo.points[q]); return [b[0] - a[0], b[1] - a[1]]; }), d = [w[0] - v[0], w[1] - v[1]], den = u[0] * t[1] - u[1] * t[0], rays = [(d[0] * t[1] - d[1] * t[0]) / den, (u[0] * d[1] - u[1] * d[0]) / den].map((x) => (x < 0 ? -1 : 1)), now = k.rays || [1, 1];
  return (rays[0] === now[0] && rays[1] === now[1]) || (k.expr && rays[0] * rays[1] !== now[0] * now[1]) ? {} : { rays };
}
/** Where a dimension's label is dragged to, as its offset; for an angle { off, rays? }. */
function dimOffsetAt(d, w) {
  const pg = page(), k = (pg.constraints || []).find((c) => c.id === d.id); if (!k) return null; const geo = pageGeometry(pg, k.refs), lay = dimLayout(geo, k); if (!lay) return null;
  if (lay.kind === 'radius') return offsetAt(geo, k, 0, w);
  if (lay.kind === 'angle') return { off: Math.max(1, Math.hypot(w[0] - lay.v[0], w[1] - lay.v[1])), ...sideOf(geo, k, lay.v, w) };
  const dir = [lay.b2[0] - lay.a2[0], lay.b2[1] - lay.a2[1]], n = Math.hypot(...dir) || 1, nrm = [dir[1] / n, -dir[0] / n];
  return d.off0 + (w[0] - d.w0[0]) * nrm[0] + (w[1] - d.w0[1]) * nrm[1];
}
const dimSelected = () => (page().constraints || []).find((c) => c.id === S.dimSel);
/** A place for a dimension's card beside the layers it holds and its own line, or null when there is no room there. */
function cardBeside(id, pop) {
  const k = (page().constraints || []).find((c) => c.id === id), b = k && boxesOf([...new Set(k.refs.map(nodeOfRef))].map(at).filter(Boolean).map((f) => f.node)); if (!b || isEmpty(b)) return null;
  const q = sbox(b), r = cv.getBoundingClientRect(), h = dimHits.find((x) => x.id === id), l = h ? h.box : q; return aside({ left: Math.min(q.x0, l.x0) + r.left, top: Math.min(q.y0, l.y0) + r.top, right: Math.max(q.x1, l.x1) + r.left, bottom: Math.max(q.y1 + 30, l.y1) + r.top }, { w: pop.offsetWidth, h: pop.offsetHeight }, freeNow()); // 30: the size written under what is picked
}
function openDim(id, where) {
  S.dimSel = id; const pop = $('#dpop'), p = where || [innerWidth / 2, innerHeight / 2]; openBeside(() => { pop.hidden = false; paintDim(); onlyCard('#dpop'); }); const by = sheets() ? null : cardBeside(id, pop); placeCard(pop, by ? by.x : p[0] + 12, by ? by.y : p[1] + 12);
  if (keyed && !pop.contains(document.activeElement)) cameFrom['#dpop'] = document.activeElement; if (!$('#dp-vrow').hidden) enter($('#dp-val')); draw();
}
function paintDim(all = false) {
  const k = dimSelected(); if (!k) return closeDim(); const dimmed = DIM_TYPES.includes(k.type), locked = k.refs.some((r) => canvasLocked(nodeOfRef(r)));
  $('#dp-t').textContent = constraintWords(page(), k, (v) => fmt(v)).replace(/^./, (x) => x.toUpperCase()) + (locked ? ' · locked' : '');
  $('#dp-vrow').hidden = !dimmed; $('#dp-ref').hidden = !dimmed || k.refs.some(isRound); $('#dp-ref').textContent = k.driving === false ? 'Make driving' : 'Reference only';
  if (dimmed && (all || document.activeElement !== $('#dp-val'))) { fill($('#dp-val'), k.expr || (k.type === 'angle' ? String(round2(Math.abs(k.value))) : fmt(k.value, false))); $('#dp-val').classList.remove('bad'); }
  $('#dp-val').disabled = $('#dp-del').disabled = $('#dp-ref').disabled = locked; $('#dp-u').hidden = !dimmed || k.type === 'angle' || !(S.doc.params || []).length || exprUnits(S.doc) === unit(); $('#dp-u').textContent = exprLine();
}
/** Parameters keep the unit they were written in: said only when it is not the drawing's own, which every other number typed is in. */
const exprLine = () => `Parameters are in ${UNIT_NAMES[exprUnits(S.doc)].toLowerCase()}.`;
function closeDim() { depart('#dpop'); $('#dpop').hidden = true; S.dimSel = null; arrange(); draw(); }
function setDimFromField() {
  const k = dimSelected(), f = $('#dp-val'); if (!k) return; const v = f.value.trim(); if (!v) return;
  if (!touched(f)) return; if (!keepInView(k.refs.map(nodeOfRef), () => change([{ op: 'set_constraint', page: S.page, id: k.id, expr: v }], { quiet: true, help: holeHelp(k) }))) { f.classList.add('bad'); return; } const said = readAs(v, unit()); blip(880); paintDim(true); f.select(); if (said) note(said, { stay: true, undo: true });
}
// constraints for the picked layers: what fits, as add_constraint steps (null when nothing fits)
const lineOf = (n) => { if (n.type !== 'path' || n.anchors.length !== 2) return null; const ks = Object.keys(geometryOf(n).lines); return ks.length === 1 ? ks[0] : null; };
const circleOf = (n) => (n.type === 'ellipse' && Math.abs(n.w - n.h) <= 1e-9 * Math.max(1, n.w) ? n.id : null);
function conOps(type) {
  const ns = selNodes(), P = S.page; if (!ns.length || ns.some((n) => canvasLocked(n.id))) return null;
  const sides = sidesNow(), L = sides.length ? sides : ns.map(lineOf), C = sides.length ? [] : ns.map(circleOf), two = (sides.length || ns.length) === 2, add = (o) => ({ op: 'add_constraint', page: P, ...o }), off = 24 / S.cam.z;
  if (sides.length) { if (['tangent', 'concentric', 'join'].includes(type)) return null; if (type === 'fix') return [add({ type: 'fixed', refs: sides })]; if (type === 'clear') { const ks = (page().constraints || []).filter((k) => k.refs.some((r) => sides.includes(r))).map((k) => k.id); return ks.length ? [{ op: 'remove_constraints', page: P, ids: ks }] : null; } }
  if (type === 'horizontal' || type === 'vertical') return L.every(Boolean) ? L.map((l) => add({ type, refs: [l] })) : null;
  if (type === 'parallel' || type === 'perpendicular') return two && L.every(Boolean) ? [add({ type, refs: L })] : null;
  if (type === 'equal') return two && (L.every(Boolean) || (C.length && C.every(Boolean))) ? [add({ type, refs: L.every(Boolean) ? L : C })] : null;
  if (type === 'tangent') { const r = ns.map((n, i) => L[i] || C[i]); return two && r.every(Boolean) && (C[0] || C[1]) ? [add({ type, refs: r })] : null; }
  if (type === 'concentric') return two && ns.every((n) => n.type === 'ellipse') ? [add({ type: 'coincident', refs: ns.map((n) => `${n.id}:c`) })] : null;
  if (type === 'join') {
    if (!two || !ns.every((n) => n.type === 'path' && !n.closed)) return null; const ends = (n) => [0, n.anchors.length - 1].map((i) => ({ r: `${n.id}:${i}`, p: n.anchors[i] }));
    let best = null; for (const a of ends(ns[0])) for (const b of ends(ns[1])) { const d = Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y); if (!best || d < best.d) best = { d, refs: [a.r, b.r] }; } return [add({ type: 'coincident', refs: best.refs })];
  }
  if (type === 'fix') { const refs = ns.flatMap((n) => { const g = geometryOf(n); return [...Object.keys(g.points), ...Object.keys(g.circles)].filter((r) => !isRound(r)); }); return refs.length && ns.every((n) => n.type !== 'frame') ? [add({ type: 'fixed', refs })] : null; }
  if (type === 'clear') { const ids = new Set(ns.flatMap((n) => [...walk([n])].map(({ node }) => node.id))), ks = (page().constraints || []).filter((k) => k.refs.some((r) => ids.has(nodeOfRef(r)))).map((k) => k.id); return ks.length ? [{ op: 'remove_constraints', page: P, ids: ks }] : null; }
  if (type === 'dims') {
    if (L.length === 1) { const n = ns[0];
      if (L[0]) { const g = geometryOf(n), [i, j] = g.lines[L[0]], [a, b] = [g.points[i], g.points[j]], ax = Math.abs(b[1] - a[1]) < 1e-7 ? 'x' : Math.abs(b[0] - a[0]) < 1e-7 ? 'y' : undefined, o = { type: 'distance', refs: [i, j], ...(ax ? { axis: ax } : {}) }; return [add({ ...o, dim: { off: offsetAt(geometryIn([n]), o, off) } })]; }
      if (n.type === 'rect') return [add({ type: 'distance', refs: [`${n.id}:nw`, `${n.id}:ne`], axis: 'x', dim: { off } }), add({ type: 'distance', refs: [`${n.id}:nw`, `${n.id}:sw`], axis: 'y', dim: { off: -off } })];
      if (C[0]) return [add({ type: 'radius', refs: [C[0]], diameter: true, dim: { off: -45 } })];
    }
    if (two && L.every(Boolean)) { const g0 = geometryOf(ns[0]), g1 = geometryOf(ns.at(-1)), [a, b] = g0.lines[L[0]].map((q) => g0.points[q]), [p, q] = g1.lines[L[1]].map((x) => g1.points[x]), cr = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]);
      const o = { type: 'distance', refs: [L[0], g1.lines[L[1]][0]] }; return [add(Math.abs(cr) < 1e-9 ? { ...o, dim: { off: offsetAt(geometryIn([ns[0], ns.at(-1)]), o, off) } } : { type: 'angle', refs: L, dim: { off: off * 1.5 } })]; }
    if (two && ns.every((n) => n.type === 'ellipse')) { const refs = ns.map((n) => `${n.id}:c`), g = geometryIn(ns), [a, b] = refs.map((r) => g.points[r]), ax = Math.abs(b[1] - a[1]) < 1e-7 ? 'x' : Math.abs(b[0] - a[0]) < 1e-7 ? 'y' : undefined, o = { type: 'distance', refs, ...(ax ? { axis: ax } : {}) }; if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6) return [add({ ...o, dim: { off: offsetAt(g, o, off) } })]; } // from centre to centre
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
  for (const k of ks) { const words = constraintWords(page(), k, (v) => fmt(v)).replace(/^./, (x) => x.toUpperCase()) + (k.driving === false ? ' (reference)' : ''); const x = el('button', 'ib', icon('x', 's'), { type: 'button', 'aria-label': 'Remove this constraint', title: 'Remove' }); x.dataset.act = 'bx-conrm'; x.dataset.id = k.id; x.disabled = locked; list.append(el('div', 'srow', [el('span', '', words), x])); }
  const f = freedomOf(page(), n.id); $('#bx-free').textContent = f === null ? '' : f === 0 ? 'Fully defined' : `Free to change ${f} ${f === 1 ? 'way' : 'ways'}`;
}
// the parameters panel
function toggleParams(on = !S.params) {
  const go = () => { S.params = on; store.set('params', on); if (on) onlyCard('#params'); paintChrome(); }; if (on) { openBeside(go); arrive('#params'); enter($('#pn-new')); } else { depart('#params'); go(); viewBack(); } blip(740);
}
function paintParams() {
  const list = $('#plist'), ps = S.doc.params || []; $('#p-unit').hidden = !ps.length || exprUnits(S.doc) === unit(); $('#p-unit').textContent = exprLine(); let vals = {}; try { vals = scopeOf(S.doc).values(); } catch (_) { /* shown as no value */ }
  if (list.contains(document.activeElement) && list.dataset.n === String(ps.length)) { for (const q of ps) { const v = list.querySelector(`[data-val="${CSS.escape(q.name)}"]`); if (v) v.textContent = Number.isFinite(vals[q.name]) ? '= ' + round2(vals[q.name]) : ''; } return; }
  list.textContent = ''; list.dataset.n = String(ps.length);
  if (!ps.length) list.append(el('div', 'lempty', 'No parameters yet. Add one, such as width = 40, and type its name in a dimension.'));
  for (const q of ps) {
    const ex = el('input', '', null, { 'aria-label': `${q.name} value`, autocomplete: 'off' }); ex.value = q.expr; ex.dataset.param = q.name;
    const v = el('span', 'pval', Number.isFinite(vals[q.name]) && String(vals[q.name]) !== q.expr ? '= ' + round2(vals[q.name]) : ''); v.dataset.val = q.name;
    const del = el('button', 'ib', icon('x', 's'), { type: 'button', 'aria-label': `Remove ${q.name}`, title: 'Remove' }); del.dataset.act = 'p-del'; del.dataset.name = q.name;
    list.append(el('div', 'prow', [el('span', 'mono pname', q.name, { title: q.name }), ex, v, del]));
  }
}
function addParam() {
  const n = $('#pn-new'), e = $('#pe-new'), name = n.value.trim(); if (!name) { n.focus(); return; } n.classList.remove('bad');
  if ((S.doc.params || []).some((q) => q.name === name)) { refuse('#pn-new', `There is a parameter called ${name} already. Change its value in the list, or pick another name.`); enter($(`#plist [data-param="${CSS.escape(name)}"]`)); return; }
  const said = readAs(e.value, exprUnits(S.doc)); if (change([{ op: 'set_param', name: n.value.trim(), expr: e.value.trim() }], { quiet: true })) { n.value = ''; e.value = ''; paintParams(); n.focus(); blip(880); if (said) note(said, { stay: true, undo: true }); }
}

// ───────── ask: say what to change; the model's steps are checked like a person's and undo in one step
const aiCfg = () => ({ provider: window.claude ? 'claude' : 'anthropic', key: '', model: '', base: '', ...store.get('ai', {}) });
let asking = null, aiHistory = [], aiOf = null; // aiOf: the drawing the earlier requests were about; another drawing starts without them
const ASK_LIMIT = 300; // seconds: a model on this computer can take minutes
function toggleAsk(on = $('#ask').hidden) { $('#ask').hidden = !on; document.body.classList.toggle('asking', on); if (on) { paintAsk(); $('#askin').focus(); } else if ($('#ask').contains(document.activeElement)) document.activeElement.blur(); paintChrome(); blip(740); }
function paintAsk() { const c = aiCfg(), b = $('#asksend'), no = !$('#askin').value.trim(); b.disabled = no; b.classList.toggle('ready', !no); b.title = `Ask ${c.provider === 'claude' ? 'Claude' : (PROVIDERS[c.provider] || {}).label || 'your model'} (Enter)`; b.hidden = !!asking; $('#askstop').hidden = !asking; $('#askin').readOnly = !!asking; }
async function askNow() {
  const text = $('#askin').value.trim(); if (!text || asking) return; const cfg = aiCfg(); cfg.model = cfg.model || (PROVIDERS[cfg.provider] || {}).model || '';
  if (noModel(cfg)) { toggleFiles(false); settings(true); enter($('#ai-key')); note('Pick a model and add your key in Settings first. The key stays in this browser.'); return; }
  if (aiOf !== S.doc.id) { aiHistory = []; aiOf = S.doc.id; }
  const ctrl = new AbortController(), on = S.page; let late = false; const limit = setTimeout(() => { late = true; ctrl.abort(); }, ASK_LIMIT * 1000); asking = ctrl; paintAsk(); $('#askst').textContent = 'Working on it…'; // `on`: the page that was asked about, wherever the person is when the answer comes
  const actor = { kind: 'model', name: cfg.provider, request: text };
  try {
    const out = await askModel({ cfg, prompt: text, doc: S.doc, page: on, sel: [...S.sel], history: aiHistory, call: callModel, signal: ctrl.signal, apply: (ops) => { if (!S.doc.pages.some((p) => p.id === on)) throw Object.assign(new Error('page gone'), { plain: 'The page you asked about is not in this drawing any more.', over: true }); return fitPlan(S.doc, applyPlan(S.doc, ops, { page: on, actor }), measureMm, actor); } });
    if (out.result) {
      H.record(S.doc, `Asked: ${text.slice(0, 60)}`, { size: costOf(S.doc, out.result.doc) }); S.doc = out.result.doc; if (S.page !== on) goPage(on); tidy(); work.changed();
      const made = out.result.steps.map((st) => st.op.id).filter((id) => id && at(id)); if (made.length) { S.sel = new Set(made); bringToView(made); }
    }
    if (aiOf === S.doc.id) aiHistory = [...aiHistory, { role: 'user', content: text }, { role: 'assistant', content: out.text }].slice(-8);
    note([out.plan.explanation || (out.result ? 'Done.' : 'Nothing was changed.'), ...(out.result ? out.result.said.map((w) => `${w}.`) : [])].join(' '), !!out.result); $('#askin').value = ''; blip(900);
  } catch (e) { if (late) fault(`Nothing was changed. ${explainModelError(cfg, e, true, ASK_LIMIT)}`); else if (ctrl.signal.aborted) note('Stopped. Nothing was changed.'); else fault(`Nothing was changed. ${(e && e.plain) || explainModelError(cfg, e)}`); }
  finally { clearTimeout(limit); asking = null; $('#askst').textContent = ''; paintAsk(); paintChrome(); draw(); }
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
const offline = createOffline({ beforeReload: async () => { finishAll(); return work.flush(); } }), install = createInstall({ app: 'Draft' });
openFilePickers();
let tapWaiting = null;
function toggleFiles(on = $('#files').hidden, exporting = false) {
  if (on && !$('#files').hidden && !exporting) on = false; const open = !$('#files').hidden;
  if (!on) { if (open) depart('#files'); $('#files').hidden = true; $('#fsave').hidden = true; tapWaiting = null; $('#pn').setAttribute('aria-expanded', 'false'); arrange(); if (open) viewBack(); return; }
  paintWhat(); paintRecent(); paintApp();
  if (open) { onlyCard('#files'); paintChrome(); } else { openBeside(() => { $('#files').hidden = false; onlyCard('#files'); paintChrome(); }); arrive('#files'); } blip(740); if (exporting) enter($('#xwhat'));
}
/** What an export holds: the page, unless the person chose otherwise for this drawing. What has just been drawn is picked too, so a selection alone says nothing. */
function paintWhat() {
  const w = $('#xwhat'), several = S.doc.pages.length > 1, all = [...w.options].find((o) => o.value === 'all'); if (several && !all) w.append(new Option('All pages, as one PDF', 'all')); if (!several && all) all.remove();
  [...w.options].find((o) => o.value === 'sel').disabled = !S.sel.size; w.value = (S.what === 'sel' && S.sel.size) || (S.what === 'all' && several) ? S.what : 'page'; paintExports();
}
/** All pages at once go into a PDF: the other kinds of file hold one. */
function paintExports() { const all = $('#xwhat').value === 'all'; for (const b of document.querySelectorAll('#files [data-act^=x-]')) if (b.dataset.act !== 'x-pdf') b.disabled = all; }
/** Put a whole drawing in place of this one, as one step that Undo takes back. */
function replaceDoc(doc, label, kept = false) {
  closeText(); const had = hasWork(S.doc); S.pen = null; H.record(S.doc, label, { size: costOf(S.doc, doc) }); S.doc = doc; goPage(doc.pages[0].id); setTool('select'); S.started = false; S.what = 'page'; tidy(); work.changed(); paintChrome(); zoomFit(); note(`${label}.${kept ? ' Your last drawing is in Recent drawings.' : ''}`, had); blip(880);
}
/** The drawing that was kept here is read after all, or another window's newer one is shown: nothing of it is a change to take back. */
function showDoc(doc) { closeText(); dropDrag(); S.pen = null; H.clear(); S.doc = doc; if (!doc.pages.some((p) => p.id === S.page)) { goPage(doc.pages[0].id); zoomFit(); } tidy(); paintChrome(); draw(); }
/** The entry in Recent drawings that the open drawing was opened from or last put away as, by the drawing's id: null forgets it. Forgotten when a file or another window brings a version of its own, so that no work is dropped for an older one. */
function lastOf(id, entry) { const k = store.get('from', {}) || {}; if (entry === undefined) return k[id] || null; delete k[id]; if (entry) k[id] = entry; store.set('from', Object.fromEntries(Object.entries(k).slice(-20))); return entry; }
/**
 * Before another drawing takes this one's place, it goes to Recent drawings. Resolves { ok, kept }: with no room for it there, the person is
 * asked, and nothing is replaced until they have saved it as a file or said that it may go.
 */
async function park(next) {
  finishAll(); if (!hasWork(S.doc)) return { ok: true, kept: false }; const put = await work.shelve(toFile(S.doc));
  if (put) { const was = lastOf(S.doc.id); if (was && was !== put.id) await keep.shelf.drop(was); lastOf(S.doc.id, put.id); return { ok: true, kept: true }; } // the version this one was made from gives way to it
  return new Promise((done) => { let ok = false; question({ title: 'There is no room to keep this drawing', text: `${next} takes its place, and this device has no room to put "${S.doc.name}" away. Save it as a file first.`, buttons: [{ label: 'Cancel', quiet: true }, { label: 'Replace it', danger: true, run: () => { ok = true; } }, { label: 'Save a copy', main: true, run: async () => ((ok = await saveCopy()) ? undefined : 'It was not saved, so this drawing stays.') }], done: () => done({ ok, kept: false }) }); });
}
/** The unit chosen last, which a new drawing starts in. */
const lastUnit = () => { const u = store.get('unit', 'mm'); return isUnit(u) ? u : 'mm'; };
async function newDrawing() { const p = await park('A new drawing'); if (!p.ok) return; toggleFiles(false); replaceDoc(newDoc({ units: lastUnit() }), 'New drawing', p.kept); }
async function openExample() { const p = await park('The example'); if (!p.ok) return; toggleFiles(false); replaceDoc(exampleDrawing(newDoc()), 'Opened the example', p.kept); }
/** The drawings that made room for another one, newest first. */
async function paintRecent() {
  const list = await keep.shelf.list(), box = $('#f-list'); $('#f-recent').hidden = !list.length; box.textContent = '';
  for (const r of list) {
    const when = new Date(r.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }), b = el('button', 'open', [el('b', '', r.name), el('span', 'dim', [r.info, when].filter(Boolean).join(' · '))], { type: 'button' }), x = el('button', 'ib', icon('x', 's'), { type: 'button', 'aria-label': `Remove ${r.name}`, title: 'Remove' });
    b.addEventListener('click', () => openRecent(r)); x.addEventListener('click', () => question({ title: `Remove ${r.name}?`, text: 'It is deleted from this device. This cannot be taken back.', buttons: [{ label: 'Cancel', quiet: true }, { label: 'Remove', danger: true, run: async () => { await keep.shelf.drop(r.id); await paintRecent(); } }] })); box.append(el('div', 'rec', [b, x]));
  }
}
async function openRecent(r) {
  const text = await keep.shelf.text(r.id); if (text === null) { fault(`${r.name} could not be read. Try again.`); return; }
  let doc; try { doc = fromFile(text); } catch (e) { question({ title: 'This drawing cannot be opened', text: `${e.message} You can still save it as a file, just as it is.`, buttons: [{ label: 'Cancel', quiet: true }, { label: 'Save it as a file', main: true, run: async () => ((await saveText(text, r.name)) ? undefined : 'It was not saved.') }] }); return; }
  const p = await park(`"${r.name}"`); if (!p.ok) return; toggleFiles(false); replaceDoc(doc, `Opened ${r.name}`, p.kept); lastOf(doc.id, r.id);
}
/** A file large enough to take a moment, as one with a few thousand dots is: said before the page is busy with it. */
const reading = (name, size) => (size > 1e5 ? (note(`Reading ${name}…`), new Promise((r) => setTimeout(r, 40))) : null);
let booted = null; const bootDone = new Promise((r) => { booted = r; });
async function openFiles(files) {
  await bootDone; // a file handed over at launch waits for the saved drawing to load, or the drawing would replace it
  const got = [], faults = [];
  for (const f of files) {
    if (f.size > MAX_FILE) { faults.push(`"${f.name}" is larger than 30 MB, which is more than Draft can open on a phone.`); continue; }
    let bytes; try { bytes = new Uint8Array(await f.arrayBuffer()); } catch (_) { faults.push(`"${f.name}" could not be read.`); continue; }
    try { if (kindOfBytes(f.name, bytes) === 'fig') { note(`Reading ${f.name}…`); got.push({ name: f.name, r: await readFile(f.name, bytes) }); continue; } await reading(f.name, bytes.length); const text = readText(bytes), r = readAny(f.name, text); if (r.kind === 'drawing') await openDrawing(f.name, r.doc); else got.push({ name: f.name, r, text }); } catch (e) { faults.push(e.message); }
  }
  if (got.length) placeShapes(got, faults); else if (faults.length) fault(faults.join(' '));
}
/** A drawing takes this one's place; the shapes of an SVG or DXF come in as one group, picked. */
async function bringIn(name, text) {
  await reading(name, text.length); let r; try { r = readAny(name, text); } catch (e) { fault(e); return; } if (r.kind === 'drawing') await openDrawing(name, r.doc); else placeShapes([{ name, r, text, pasted: true }]);
}
async function openDrawing(name, doc) { const p = await park(`"${name}"`); if (p.ok) { toggleFiles(false); replaceDoc(doc, `Opened ${name}`, p.kept); lastOf(doc.id, null); } }
/** A file that does not say how large it is, read the other way: { said(width), label, how, by }, or null. `by`: how much larger it is then. */
const otherWay = (r, { ppi = 96 } = {}) => { const o = ppi === 96 ? 72 : 96, inch = r.unitless === 'in'; return r.sizeless ? { said: (w) => `The file gives no size. At ${ppi} units to the inch it is ${w} wide.`, label: `Use ${o} to the inch`, how: { ppi: o }, by: ppi / o } : r.unitless ? { said: (w) => `It is ${w} wide.`, label: `Read as ${inch ? 'millimetres' : 'inches'}`, how: { unit: inch ? 'mm' : 'in' }, by: inch ? 1 / 25.4 : 25.4 } : null; };
const middle = () => { const f = freeNow(), c = cv.getBoundingClientRect(); return toWorld(S.cam, [(f.left + f.right) / 2 - c.left, (f.top + f.bottom) / 2 - c.top]); };
/** Bring layers that have just come in into sight: all of them, closer or further, when they do not fit or are too small to make out (`small`), or always (`all`). */
function bringToView(ids, { all = false, small = false } = {}) {
  const b = boxesOf(ids.map(at).filter(Boolean).map((f) => f.node)); if (isEmpty(b)) return; const q = sbox(b), c = cv.getBoundingClientRect(), f = freeNow(), m = moveInto({ left: q.x0 + c.left, right: q.x1 + c.left, top: q.y0 + c.top, bottom: q.y1 + c.top }, f, 0);
  if (all || !m || (small && Math.max(q.x1 - q.x0, q.y1 - q.y0) < Math.min(f.right - f.left, f.bottom - f.top) / 8)) S.cam = fitFree(b, 60); else if (m.dx || m.dy) S.cam = pan(S.cam, m.dx, m.dy); else return; viewChanged();
}
/** A file's name without its ending: what the group it becomes is called, and a drawing that had none. */
const plainName = (name) => name.replace(/\.(svg|dxf|fig|txt)$/i, '') || name;
/** list: [{ name, r, text }], put side by side in the middle of the view, each as a group, in one step. `text` is the file, for reading it again another way; `faults` are words about files that could not be read. */
function placeShapes(list, faults = []) {
  const parent = scopedFrame() ? S.scope : undefined, was = boxesOf(page().nodes.filter((n) => !n.hidden)), first = !hasWork(S.doc) && S.doc.name === 'Untitled' && !list[0].pasted;
  const parts = list.map(({ r }) => fitWords(r.nodes, measureMm)), wide = parts.map(inputsBox).map((b) => b.x1 - b.x0), gap = Math.max(S.doc.grid.size, Math.max(...wide) / 20), [mx, my] = middle(); let x = mx - (wide.reduce((a, b) => a + b, 0) + gap * (list.length - 1)) / 2;
  const res = change([...(first ? [{ op: 'rename_drawing', name: plainName(list[0].name) }] : []), ...list.map(({ name, r }, i) => { const at = [x + wide[i] / 2, my]; x += wide[i] + gap; return { op: 'import_nodes', page: S.page, parent, ...(r.layer ? { layer: r.layer } : {}), nodes: placeAt(parts[i], at), name: plainName(name) }; })], { quiet: true });
  if (!res) return; const ids = res.steps.filter((q) => q.op.op === 'import_nodes').map((q) => q.op.id); S.sel = new Set(ids); toggleFiles(false); paintChrome(); bringToView(ids, { all: isEmpty(was), small: true }); draw(); blip(880);
  if (list.length === 1) { sayIn(res.log.at(-1), list[0], ids[0], {}, faults); return; }
  const more = list.flatMap(({ name, r }) => [...(r.notes.length ? [`${name}: left out or changed: ${r.notes.join(', ')}.`] : []), ...(r.sizeless ? [`${name} gives no size, so it was read at 96 units to the inch.`] : r.unitless ? [`${name} names no unit, so it was read in ${r.unitless === 'in' ? 'inches' : 'millimetres'}.`] : [])]);
  note([`${list.length} files brought in, side by side.`, ...faults, ...more].join(' '), { undo: true, bad: faults.length > 0, stay: faults.length + more.length > 0 });
}
/** What came in, and for a file that does not say how large it is, a way to read it the other way. Work done on it since is kept: then the group grows or shrinks as it is. */
function sayIn(words, { name, r, text }, id, how, faults = []) {
  const other = text && otherWay(r, how), n = find(page(), id).node, b = other && boxOf(n), as = other && JSON.stringify(n);
  const again = () => {
    const f = at(id); if (!f) { note(`${plainName(name)} is not one group on this page any more, so its size stays.`); return; } const box = boxOf(f.node), same = JSON.stringify(f.node) === as && (!f.parent || f.parent.type === 'frame'), next = same ? readAny(name, text, other.how) : null;
    const done = change(same ? [{ op: 'remove_nodes', page: S.page, ids: [id] }, { op: 'import_nodes', page: S.page, parent: f.parent ? f.parent.id : undefined, ...(next.layer ? { layer: next.layer } : {}), nodes: placeAt(fitWords(next.nodes, measureMm), [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]), name: f.node.name }] : [{ op: 'scale_nodes', page: S.page, ids: [id], by: other.by, ...(r.unitless ? { lines: false } : {}) }], { quiet: true });
    if (!done) return; const now = same ? done.steps.at(-1).op.id : id; S.sel = new Set([now]); paintChrome(); bringToView([now], { small: true }); draw(); blip(880); sayIn(`${done.log.at(-1)}`, { name, r: next || { ...r, ...(r.unitless ? { unitless: other.how.unit } : {}) }, text }, now, other.how);
  };
  note([`${words}.`, ...(r.notes.length ? [`Left out or changed: ${r.notes.join(', ')}.`] : []), ...(b ? [other.said(fmt(b.x1 - b.x0))] : []), ...faults].join(' '), { undo: true, bad: faults.length > 0, stay: faults.length + r.notes.length > 0 || !!b, ...(b ? { act: [other.label, again] } : {}) });
}
$('#fpick').addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) openFiles(fs); });
addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('#drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('#drop').hidden = true; });
addEventListener('drop', (e) => { e.preventDefault(); $('#drop').hidden = true; const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) openFiles(fs); });
$('#fname').addEventListener('change', () => { const v = $('#fname').value.trim(); if (v && v !== S.doc.name) change([{ op: 'rename_drawing', name: v }], { quiet: true }); else paintChrome(); });
$('#fname').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#fname').blur(); if (e.key === 'Escape') { $('#fname').value = S.doc.name; $('#fname').blur(); } e.stopPropagation(); });
/** The share sheet on an iPhone app opens only from a tap: when the tap is too long ago, a Save button stands in for it. */
const askTap = (name, go) => new Promise((resolve) => { $('#files').hidden = false; $('#fsave-t').textContent = `${name} is ready.`; $('#fsave').hidden = false; tapWaiting = async () => resolve(await go()); });
// Inside a Claude page preview, files go out through the preview's own save prompt, which takes SVG, PDF, PNG and JSON only.
const previewSaver = window.claude && typeof window.claude.use === 'function' ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);
async function saveInPreview(host, blob, name, part = '') {
  const as = /\.(svg|pdf|png|json)$/i.test(name) ? name : /\.(alloy-draft|alloy-sketch)$/i.test(name) ? name + '.json' : null;
  if (!as) { note(`${name.split('.').pop().toUpperCase()} files cannot be saved from this preview. Open Draft on its own to save them.`); return false; }
  try { await host.save({ filename: as, data: blob }); note(`Saved ${as}${part}.`); blip(880); return true; }
  catch (e) { if (e && e.code === 'declined') return false; fault(`${as} could not be saved here. ${(e && e.message) || ''}`); return false; }
}
async function save(blob, name, notes = [], part = '', next = null) {
  const host = await Promise.race([previewSaver, new Promise((r) => setTimeout(() => r(null), 30))]); if (host) return saveInPreview(host, blob, name, part);
  try {
    const r = await saveFile(blob, name, { askTap }); if (r === 'cancelled') return false;
    note(`${r === 'shared' ? 'Shared' : 'Saved'} ${name}${part}.${notes.length ? ' ' + notes.join('. ') + '.' : ''}${r === 'saved' && inFrame ? ' If nothing downloads, this page sits inside another that blocks downloads: use Copy SVG, or open Draft on its own.' : ''}`, { stay: notes.length > 0, act: next }); blip(880); return true;
  } catch (e) { fault(`${name} could not be saved. ${e.message || ''}`); return false; }
}
const saveText = (text, name) => save(new Blob([text], { type: 'application/json' }), fileName(name, '', 'alloy-draft'));
async function saveCopy() { finishAll(); const text = toFile(S.doc), ok = await saveText(text, S.doc.name); if (ok) { S.copied = text; await work.exported(text); paintKept(); } return !!ok; }
/** Ctrl+S: the drawing is kept as it changes, so this saves what is left and says where it is. */
async function saveHere() { finishAll(); await work.flush(); if (work.state) tellLost(work.state); else { note('Saved on this device.', { act: ['Save a copy', saveCopy] }); blip(880); } }
function exportPick() {
  const set = exportSet(page().nodes, $('#xwhat').value === 'sel' ? selNodes() : null);
  if (!set) note('There is nothing to export here: draw something first, or show the hidden layers.'); return set;
}
/** `cut`: a page with one frame is cut to that frame, whatever lies beside it. `one`: several sheets go on one page of a PDF, as they lie. */
async function exportNow(kind, cut = false, one = false) {
  finishAll(); const whole = $('#xwhat').value === 'all', sent = [], withDims = (set, p) => (S.dims && kind !== 'forge' ? withDimensions(set, p, unit()) : set);
  const sets = (was, p) => { if (!was) return []; const set = cut ? onlySheet(was) : was, each = kind === 'pdf' && !one && set.sheets; sent.push({ set, p, each }); return (each || [set]).map((q) => withDims(q, p)); };
  const sheets = whole ? S.doc.pages.flatMap((p) => sets(exportSet(p.nodes, null), p)) : sets(exportPick(), page()), set = whole ? null : sheets[0], what = whole ? 'page' : sent[0]?.set.what; if (!set && !whole) return; if (!sheets.length) { note('There is nothing to export here: draw something first, or show the hidden layers.'); return; }
  const name = (ext) => fileName(S.doc.name, whole ? 'page' : partName(S.doc, real(), what), ext), words = [], wide = ['svg', 'png', 'pdf'].includes(kind) ? sent.filter(({ set: q }) => q.beside && !q.box) : [], next = wide.length ? [whole ? 'Only the frames' : `Only ${wide[0].set.beside.frame.name}`, () => exportNow(kind, true)] : null, parted = sent.filter((q) => q.each), lost = parted.reduce((n, q) => n + q.set.off, 0);
  const beyond = wide.map(({ set: { beside: { frame, n } }, p }) => `${whole ? p.name : kind === 'pdf' ? 'The page' : 'The picture'} is larger than ${frame.name}: ${n === 1 ? '1 layer reaches' : `${n} layers reach`} past it`), apart = parted.length ? [`${sheets.length} sheets, a page for each${lost ? `. ${lost === 1 ? '1 layer beside them is' : `${lost} layers beside them are`} left out` : ''}`] : [], unseen = S.solo && $('#xwhat').value !== 'sel' ? ['The layers that are out of sight now are in it too'] : [], off = [...unseen, ...apart, ...beyond, ...sheets.map((q) => q.cutOff).filter(Boolean)];
  const from = whole ? S.doc.pages.reduce((n, p) => n + count(p.nodes), 0) : count(page().nodes), went = sent.reduce((n, { set: q, each }) => n + countShown(each ? q.nodes.filter((k) => each.some((one) => one.nodes.includes(k))) : q.nodes), 0), part = went < from ? `: ${went} of ${from} layers` : '';
  try {
    if (kind === 'svg') await save(new Blob([toSVG(set.nodes, { box: set.box, title: S.doc.name })], { type: 'image/svg+xml' }), name('svg'), off, part, next);
    else if (kind === 'forge') { const out = toForgeSketch(set.nodes, { box: set.box, name: S.doc.name }), notes = out.notes.map((n) => `Left out or changed: ${n}`); delete out.notes; await save(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }), name('alloy-sketch'), [...unseen, ...notes, 'Open it in Forge to add the sketches to your project'], part); }
    else if (kind === 'dxf') { const dxf = toDXF(set.nodes, { name: S.doc.name, notes: words }); await save(new Blob([dxf], { type: 'application/dxf' }), name('dxf'), [...unseen, ...words], `, in millimetres${part}`); }
    else if (kind === 'pdf') { const { bytes, notes } = toPDFPages(sheets, { title: S.doc.name, ink: createInk(document) }); await save(new Blob([bytes], { type: 'application/pdf' }), name('pdf'), [...off, ...notes], part, next || (parted.length ? ['All on one page', () => exportNow('pdf', false, true)] : null)); }
    else if (kind === 'png') { const r = await pngOf(set, Number($('#xdpi').value) || 300); await save(r.blob, name('png'), r.dpi < Number($('#xdpi').value) ? [...off, `It is ${r.dpi} dpi: larger would be more than a browser can draw`] : off, part, next); }
    else if (kind === 'copy') { const svg = toSVG(set.nodes, { box: set.box, title: S.doc.name }); try { await navigator.clipboard.writeText(svg); note([`SVG copied${part}. Paste it into Figma, Illustrator or a web page`, ...unseen, ...sheets.map((q) => q.cutOff).filter(Boolean)].join('. ') + '.', { stay: off.length > 0 }); blip(880); } catch (_) { note('This browser did not allow copying here.'); } }
  } catch (e) { fault(e); }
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
  const ol = $('#f-steps'); ol.textContent = ''; for (const st of install.steps()) { ol.append(el('li', '', st)); }
  if (install.state.platform.apple) { ol.append(el('li', '', 'The app starts empty: Save a copy here first, then open it in the app.')); }
  ol.hidden = !ol.hidden; blip(740);
}
offline.subscribe(paintApp); install.subscribe(paintApp);
if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { const fs = []; for (const h of p.files || []) { try { fs.push(await h.getFile()); } catch (_) { /* a file the system could not hand over */ } } if (fs.length) openFiles(fs); }); // a file opened with the installed app
addEventListener('load', () => setTimeout(() => offline.start(), 600));

// ───────── keeping the drawing: what could not be read, and a second window
/** Try to read the drawing kept on this device again. What was drawn meanwhile goes to Recent drawings first. */
async function readAgain(asked = false) {
  if (S.reading) return; S.reading = true; if (asked) note('Reading your saved drawing…'); let r;
  try { r = await work.again({ mine: () => { finishAll(); const t = toFile(S.doc); return hasWork(S.doc) && t !== S.copied ? t : null; } }); } finally { S.reading = false; }
  if (r.doc) { showDoc(r.doc); zoomFit(); note(`Your saved drawing is open.${r.put ? ' What you drew meanwhile is in Recent drawings.' : ''}`, { stay: !!r.put }); takeUpOpen(true); }
  else if (r.why === 'room') note('Your saved drawing can be read again, but this device has no room to put away what you drew meanwhile. Save a copy, then try again.', { bad: true, act: ['Save a copy', saveCopy] });
  else if (r.why === 'damaged') note(`Your saved drawing could not be opened. ${r.put ? 'It is in Recent drawings, just as it was.' : r.words}`, { bad: true });
  else if (r.why === 'unread') { if (!$('#dlg').open) question({ title: 'Your saved drawing could not be read', text: 'It may still be on this device. Until it is read, nothing you draw here is saved over it. Closing other windows of Draft, or this browser, often helps.', buttons: [{ label: 'Later', quiet: true }, { label: 'Save a copy', quiet: true, run: async () => ((await saveCopy()) ? undefined : 'It was not saved.') }, { label: 'Try again', main: true, run: () => { setTimeout(() => readAgain(true), 0); } }] }); }
  else if (asked) hideNote(); paintKept();
}
/** The person lets go of a drawing that could neither be opened nor put away. */
function letGo() { question({ title: 'Let the old drawing go?', text: 'The drawing you have open now is saved in its place. The old one cannot be brought back.', buttons: [{ label: 'Cancel', quiet: true }, { label: 'Let it go', danger: true, run: async () => { await work.release(); S.oldText = null; paintKept(); } }] }); }
/** Another window of Draft has saved. With nothing unsaved here its drawing is simply shown; otherwise the person chooses. */
async function askWindows() {
  if (document.hidden || S.loading || S.catching || $('#dlg').open) return;
  if (!work.dirty && !S.drag && !S.pen && $('#ted').hidden) { S.catching = true; const r = await work.giveWay(null).finally(() => { S.catching = false; }); if (r.doc) { showDoc(r.doc); note('Your other window changed this drawing. This is the newer one.'); } else if (work.hold === 'behind') askWindows.ask(); return; }
  askWindows.ask();
}
askWindows.ask = () => question({
  title: 'This drawing changed in another window', text: 'One of the two stays open here. The other goes to Recent drawings, so nothing is lost.',
  buttons: [
    { label: 'Keep this one', quiet: true, run: async () => { finishAll(); store.set('from', {}); if (!(await work.takeOver())) return work.state === 'behind' ? 'This device has no room to put the other one away. Save a copy of this one, then show the newer one.' : 'It could not be saved. Save a copy as a file.'; note('Kept. The other one is in Recent drawings.'); } },
    { label: 'Show the newer one', main: true, run: async () => { finishAll(); store.set('from', {}); const t = toFile(S.doc), r = await work.giveWay(hasWork(S.doc) && t !== S.copied ? t : null); if (!r.room) return 'This device has no room to put this one away. Save a copy of it in File first.'; if (!r.doc) return 'The newer one could not be read. Try again.'; showDoc(r.doc); note(`This is the newer one.${r.put ? ' Yours is in Recent drawings.' : ''}`, { stay: !!r.put }); } },
  ],
});
tabs.watch(window, () => { if (!S.loading && work.behind()) askWindows(); });
// A path or words not finished yet are no layer, so they are kept beside the drawing when the page is hidden: a phone can drop a hidden page without another word.
let putBy = false; // this window has put something by
function putOpenBy() {
  const t = S.textAt && $('#ted').value.trim() ? S.textAt : null, open = S.pen && S.pen.anchors.length > 1 ? { pen: S.pen.anchors } : t ? { text: $('#ted').value, id: t.id, x: t.n.x, y: t.n.y } : null;
  if (open) { store.set('open', { ...open, doc: S.doc.id, page: S.page }); putBy = true; }
}
const dropPutBy = () => { if (putBy) { store.set('open', null); putBy = false; } };
/** Take up the path or the words that were open when the page went away, unless they made it into the drawing after all. `kept`: whether the drawing itself was read, and so has to be the same one. */
function takeUpOpen(kept) {
  const o = store.get('open', null); if (!o) return; store.set('open', null); if (kept && o.doc !== S.doc.id) return; if (S.doc.pages.some((p) => p.id === o.page) && o.page !== S.page) { goPage(o.page); zoomFit(); } const there = [...walk(page().nodes)].map(({ node }) => node), ok = (v) => Number.isFinite(v) && Math.abs(v) <= LIMIT;
  if (Array.isArray(o.pen) && o.pen.length > 1 && o.pen.every((a) => a && ok(a.x) && ok(a.y) && Object.values(a).every(ok))) {
    if (there.some((n) => n.type === 'path' && n.anchors.length === o.pen.length && n.anchors.every((a, i) => Math.hypot(a.x - o.pen[i].x, a.y - o.pen[i].y) < 1e-6))) return;
    setTool('pen'); S.pen = { anchors: o.pen }; paintChrome(); draw(); note('The path you were drawing is still here. Go on with it, or tap Done.'); return;
  }
  if (typeof o.text !== 'string' || !ok(o.x) || !ok(o.y) || (o.id ? !at(o.id) || at(o.id).node.text === o.text : there.some((q) => q.type === 'text' && q.text === o.text.replace(/\s+$/, '') && q.x === o.x && q.y === o.y))) return;
  openText(o.id, [o.x, o.y]); $('#ted').value = o.text; closeText(); note('The words you were typing are kept.', true);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { putOpenBy(); work.flush(); return; } dropPutBy(); if (!S.loading && work.behind()) askWindows(); });
addEventListener('pagehide', async () => { putOpenBy(); finishAll(); if (await work.flush()) dropPutBy(); });

// ───────── start
async function boot() {
  const theme = store.get('theme', null) ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.body.classList.toggle('light', theme === 'light'); readColours(); S.view = size(cv, cx); draw();
  const slow = setTimeout(() => note('Opening your drawing…', { stay: true }), 800), got = await work.open(); clearTimeout(slow); hideNote();
  if (got.doc) S.doc = got.doc; const v = store.get('view', null); S.params = store.get('params', false) && !compact(); if (compact()) S.layers = false; S.loading = false;
  S.page = v && S.doc.pages.some((p) => p.id === v.page) ? v.page : S.doc.pages[0].id;
  paintChrome(); if (got.doc && v && v.cam && [v.cam.x, v.cam.y, v.cam.z].every(Number.isFinite) && v.cam.z > 0) S.cam = v.cam; else zoomFit(); draw();
  if (got.why !== 'unread') takeUpOpen(!!got.doc);
  if (got.why === 'damaged') { S.oldText = got.text; note(`The drawing kept here could not be opened, so this is a new one. ${got.words} ${got.put ? 'The old one is in Recent drawings, just as it was.' : ''}`, { bad: true, act: ['Save it as a file', () => saveText(got.text, 'Old drawing')] }); }
  if (got.why === 'unread') { tellLost('unread'); readAgain(); }
  window.__draft = { S, H, work, keep, change, undo, redo, zoomFit, runAction, setTool, toFile: () => toFile(S.doc), page, ready: true };
  booted();
}
boot();
