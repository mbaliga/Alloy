/* What was asked for is kept, and what is said is what is there: the vent count, the plain box and lid at its edges, the size of a box whose lid is drawn open, the words of two replies, a package's
   pane and the turn buttons of an assembly. Headless; the plain box on the mesh kernel. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module from 'manifold-3d';
import { applyOps, clone, wizardProject, WIZARD_DEFAULTS } from '../packages/core/src/model.js';
import { asUsed, wizardProblems } from '../packages/core/src/box-lid.js';
import { an } from '../packages/core/src/article.js';
import { build } from '../packages/kernel/src/kernel.js';
import { runChecks } from '../packages/core/src/checks.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { plainLabel, planFocus } from './src/local-focus.js';
import { paneDocument, PANE_CSP } from './src/ext/panes.js';
import { renderPcbSection } from './src/pcb-ui.js';
import { STEP_BOARDS, stepProject } from './tools/varied-boards.mjs';

const wasm = await Module(); wasm.setup();
const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
const say = (P, text, bodies = []) => { const r = localPlan(text, P, { bodies }); return { r, project: r.ops.length ? apply(P, ...r.ops) : P }; };
const rows = (P) => P.features.filter((f) => f.row).map((f) => +f.patN), encOf = (P) => P.features.find((f) => f.type === 'enclosure');

// ───────── vents
test('a vent count that was asked for holds at every later step', () => {
  for (const later of ['2 mm walls', 'make it a snap fit', 'round the corners more', 'the board uses 3 W', 'make it organic']) {
    let P = say(starterProject(), 'design an enclosure with 8 vents').project; assert.deepEqual(rows(P), [8, 8]); assert.equal(encOf(P).spec.vents.asked, 8);
    P = say(P, later).project; assert.equal(rows(P)[0], 8, later);
    P = say(P, 'the board uses 3 W').project; P = say(P, 'more room around the hdmi').project; assert.equal(rows(P)[0], 8, `${later}, then the watts and a redesign`);
  }
  const P = apply(starterProject(), { op: 'design_enclosure', vents: 10 }), Q = apply(P, { op: 'design_enclosure', wall: 2 }); assert.equal(rows(Q)[0], 10);
  assert.equal(rows(apply(Q, { op: 'design_enclosure', vents: 6 }))[0], 6, 'a new count takes over');
  const free = apply(Q, { op: 'design_enclosure', vents: true }); assert.equal(encOf(free).spec.vents.asked, undefined, 'vents with no number: worked out again');
  const none = apply(apply(Q, { op: 'design_enclosure', vents: false }), { op: 'design_enclosure', wall: 2 }); assert.deepEqual(rows(none), [], 'none stays none'); assert.equal(encOf(none).spec.vents.asked, undefined);
});
test('a count that is worked out anew is said, with the watts it is for', () => {
  let P = say(starterProject(), 'design an enclosure').project; const n = rows(P)[0]; P = apply(P, { op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: P.pcb.components.find((c) => c.role === 'board').name }, power_W: 3 } });
  const x = say(P, '2 mm walls'), m = rows(x.project)[0]; assert.notEqual(n, m); assert.match(x.r.say, new RegExp(`the vents go from ${n} to ${m} slots in the top row, for 3 W`));
  assert.doesNotMatch(say(x.project, '1.8 mm walls').r.say, /vents go/, 'and only when it changes');
});

// ───────── the plain box and lid
const built = (o, move = (P) => P) => { const P = move(wizardProject(o)), b = build(P, wasm); return { P, b, failed: Object.values(b.status).filter((s) => s.ok === false).map((s) => s.error), card: runChecks(P, b).checks }; };
test('a lip or standoffs of 0 mm: the box is made without them, and nothing fails', () => {
  for (const o of [{ lipH: 0 }, { standoffH: 0 }, { lipH: 0, standoffH: 0 }]) {
    assert.deepEqual(wizardProblems({ ...WIZARD_DEFAULTS, ...o }), []); const { P, b, failed, card } = built(o); assert.deepEqual(failed, []); assert.deepEqual(card.filter((c) => !c.pass).map((c) => c.label), []);
    const off = P.features.filter((f) => f.suppressed).map((f) => f.name); assert.deepEqual(off, [...('standoffH' in o ? ['PCB standoffs'] : []), ...('lipH' in o ? ['Lid lip'] : [])]);
    const lid = b.bodies.find((x) => x.name === 'Lid'); if ('lipH' in o) assert.ok(Math.abs(lid.bbox.max[2] - lid.bbox.min[2] - WIZARD_DEFAULTS.lidT) < 1e-3, 'a flat lid');
  }
  assert.ok(wizardProject().features.every((f) => !f.suppressed));
});
test('a wall of exactly the least passes the wall row, and a thinner one does not', () => {
  const row = (wall, cornerR) => built({ wall, cornerR, clr: 2 }).card.find((c) => c.id === 'min_wall');
  for (const r of [0, 3, 6]) { const c = row(1.2, r); assert.ok(c.pass, `${r}: ${c.detail}`); assert.ok(!c.items || !c.items.length); }
  const thin = built({ cornerR: 3, clr: 2 }, (P) => { P.params.find((x) => x.name === 'wall').expr = '1.1'; return P; }).card.find((c) => c.id === 'min_wall'); assert.equal(thin.pass, false); assert.throws(() => wizardProject({ wall: 1.1 }), /thinnest that prints well is 1\.2 mm/);
});
test('an opening beside a well-rounded corner goes right through the wall', () => {
  const M = (m) => { const q = new wasm.Mesh({ numProp: 3, vertProperties: Float32Array.from(m.pos), triVerts: Uint32Array.from(m.idx) }); q.merge(); return wasm.Manifold.ofMesh(q); };
  for (const [cornerR, clr, wall] of [[0, 0.5, 2], [3, 0.5, 2], [7.5, 3.5, 1.2], [11, 3.9, 1.4]]) for (const side of ['-y', '+y', '-x', '+x']) for (const at of [-1, 0, 1]) {
    const o = { ...WIZARD_DEFAULTS, cornerR, clr, wall, ports: [] }, horiz = /x/.test(side), s = side[0] === '-' ? -1 : 1, inner = (horiz ? o.pcbW : o.pcbL) / 2 + clr, w = 9, along = at * (inner - w / 2 - 1); o.ports = [{ name: 'P', side, along: 0, z: 0, w, h: 3 }];
    const { P, b, failed } = built(o, (Q) => { const f = Q.features.find((x) => x.name === 'P'); return apply(Q, { op: 'update_feature', id: f.id, set: { pos: f.pos.map((v, i) => (i === (horiz ? 1 : 0) ? String(along) : v)) } }); }), // the wizard keeps an opening off the curve of a corner; one moved by hand may reach it
      base = M(b.bodies.find((x) => x.name === 'Base').mesh), z = o.floor + o.standoffH + o.pcbT, lo = (horiz ? o.pcbL : o.pcbW) / 2, hi = lo + o.clr + o.wall + 1, A = [w - 0.1, hi - lo, 2.9], c = [along, s * (lo + hi) / 2, z + 1.5];
    const v = wasm.Manifold.cube(horiz ? [A[1], A[0], A[2]] : A, true).translate(horiz ? [c[1], c[0], c[2]] : c).intersect(base).volume(); assert.deepEqual(failed, []); assert.ok(v < 0.01, `corner ${cornerR}, ${side} at ${along}: ${v.toFixed(2)} mm³ left`);
    assert.match(P.features.find((f) => f.name === 'P').size[horiz ? 0 : 1], /wall/, 'the words of the box know an opening by it (box-words.js)');
  }
});
test('"how big is it" measures the box shut, however far its lid is drawn up', () => {
  const P = wizardProject(), b = build(P, wasm), H = WIZARD_DEFAULTS.floor + WIZARD_DEFAULTS.innerH + WIZARD_DEFAULTS.lidT, r1 = (v) => Math.round(v * 10) / 10;
  assert.match(say(P, 'how big is it', asUsed(P, b).bodies).r.say, new RegExp(`× ${String(r1(H)).replace('.', '\\.')} mm`));
  const main = readFileSync('src/main.js', 'utf8'); assert.match(main, /usedBodies = \(\) => \(S\.result && asUsed\(S\.project, S\.result\)\.bodies\)/); assert.match(main, /createAsk\(\{[^}]*\busedBodies\b/); assert.match(readFileSync('src/ask.js', 'utf8'), /\(away \? awayPlan : localPlan\)\(prompt, S\.project, \{ bodies: E\.usedBodies\(\) \}\)/);
});

// ───────── words
test('"connector" is said once, and "an" stands before a vowel', () => {
  STEP_BOARDS.camera = { size: [-30, 30, -20, 20], holes: [], vias: [], parts: { Camera_connector: [-6, 6, -22, -14, 1.6, 4.6], USB_C: [10, 19, 14, 21.5, 1.6, 4.8] } };
  const P = apply(stepProject(wasm, 'camera'), { op: 'design_enclosure' }), of = (re) => { const c = P.pcb.components.find((x) => re.test(x.name)); return { kind: 'part', asset: c.source, i: c.part, name: c.name }; }; delete STEP_BOARDS.camera;
  for (const c of P.pcb.components.filter((x) => x.opening)) { const l = plainLabel(P, of(new RegExp(c.name))); assert.match(l, /connector/i, c.name); assert.doesNotMatch(l, /connector connector/i); }
  assert.ok(P.pcb.components.some((c) => /camera/i.test(c.name) && c.opening), 'the camera connector has an opening');
  const spot = say(P, 'add an opening').r.say; assert.match(spot, /An opening goes where you point: tap the face, then say "cut a 20 by 10 mm hole here"/, 'the words a tapped face takes: an opening belongs to a part');
  assert.match(say(P, 'add a boss').r.say, /A boss goes where you point.*"add a boss here"/); assert.match(say(P, 'add a hole').r.say, /A hole goes .*"add a 5 mm hole here"/);
  assert.deepEqual(['opening', 'USB-C receptacle', 'LED 3 mm (through-hole)', 'LiPo pouch cell', 'HDMI port', 'SIM card', '8 mm', '18 mm', '180 mm', '1.8 mm', 'M3 screw', 'slot'].filter((w) => an(w).startsWith('an ')), ['opening', 'LED 3 mm (through-hole)', 'HDMI port', '8 mm', '18 mm', 'M3 screw']);
  assert.equal(an('slot', true), 'A slot'); assert.equal(typeof planFocus, 'function');
});

// ───────── a package's pane
test('nothing a pane file holds comes before its policy, whatever the file looks like', () => {
  const pages = ['<p>hi</p>', '<head><title>t</title></head><p>x</p>', '<!doctype html><html lang="en"><head><title>t</title></head><body>x</body></html>', '<script>window.early=1</script><!doctype html><html><head></head><body></body></html>',
    '<!-- <head> --><script>early()</script><html><head></head></html>', '<script>var a="<head>";early()</script>', '<img src="https://example.com/a.png"><head></head>', '<script src="a.js"></script><head></head>', '<header>x</header><script>1</script>'];
  for (const page of pages) {
    const out = paneDocument(new Map([['p.html', new TextEncoder().encode(page)], ['a.js', new TextEncoder().encode('early()')]]), 'p.html'), meta = out.indexOf(`<meta http-equiv="Content-Security-Policy" content="${PANE_CSP}">`);
    assert.match(out.slice(0, meta), /^<!doctype html><html><head><meta charset="utf-8">$/, page); assert.match(out.slice(meta), /^<meta[^>]*><script>\(function\(\)\{var pend/, 'then the bridge'); assert.ok(out.includes(page.includes('src="a.js"') ? 'early()</script><head></head>' : page), `then the file, as it is: ${page}`);
    assert.equal(out.split('http-equiv').length, 2);
  }
  // a pane has no network of its own, and the page does not let its frame go to an address either
  assert.match(/Content-Security-Policy" content="([^"]+)"/.exec(readFileSync('index.src.html', 'utf8'))[1], /frame-src about:(;|$)/);
});

// ───────── the turn buttons
test('the view of an assembly turns with the click, not when the next build lands', () => {
  const all = [], h = (tag, attrs, ...kids) => { const el = { tag, attrs: attrs || {}, kids: kids.flat(), append(...k) { this.kids.push(...k); }, querySelector: () => null, querySelectorAll: () => [], classList: { add() {}, toggle() {} }, style: {}, dataset: {}, addEventListener() {}, setAttribute(k, v) { this.attrs[k] = v; } }; all.push(el); return el; };
  const id = Object.keys(starterProject().assets).find((k) => starterProject().assets[k].kind === 'assembly'), S = { project: clone(starterProject()), asmView: {}, asmPrev: {}, partUi: null, result: null }, seen = [];
  const orientNow = () => JSON.stringify(S.project.assets[id].orient || null), host = { h, S, commit: (P) => { S.project = P; }, blip() {}, say() {}, tip: null, view: { asmInfo: () => [] }, renderPanes() {}, nextStrip: () => h('div'), undo() {}, updateGizmo() {}, showSheet() {}, syncAssemblies: () => seen.push(orientNow()) };
  const before = globalThis.document, node = () => ({ content: { firstChild: {} }, setAttribute() {}, append() {}, style: {}, classList: { add() {} } }); globalThis.document = { addEventListener() {}, getElementById: () => ({}), createElementNS: node, createElement: node, createTextNode: String };
  try {
  const draw = () => { all.length = 0; renderPcbSection(h('div'), host); }, press = (a) => { draw(); all.find((e) => e.attrs['data-turn'] === a).attrs.onclick(); };
  const start = orientNow(); press('z'); assert.equal(seen.length, 1); assert.notEqual(seen[0], start); assert.equal(seen[0], orientNow(), 'drawn from the turned project');
  press('reset'); assert.equal(seen.length, 2); assert.equal(seen[1], orientNow()); assert.notEqual(seen[1], seen[0]);
  } finally { globalThis.document = before; }
});
