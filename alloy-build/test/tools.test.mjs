// The drawing tools with a stand-in for the view: what the keyboard and typed sizes do.
import test from 'node:test'; import assert from 'node:assert/strict';
import { emptyDoc, applyOps, byId, OpError, BUILDS } from '../src/doc.js'; import { createTools } from '../src/tools.js'; import { readSize, readPair } from '../src/size.js'; import { clearOf } from '../src/resolve.js'; import { reach, fromCorners, slideTo, openingFrom, freeCorner, facesOf, partsByLevel } from '../src/place.js'; import { sample } from '../src/samples.js';
import { make } from './helpers.mjs';
const box = (x, y, w, d, more = {}) => ({ op: 'add_walls', closed: true, pts: [[x, y], [x + w, y], [x + w, y + d], [x, y + d]], ...more });
/** A page with no page: the document, its undo list, and a pointer that is put where a test wants it. */
function desk(doc = emptyDoc()) {
  const S = { doc, undo: [], redo: [], sel: [], said: [], pick: null, along: 0, model: make(doc).model, hud: null }, put = (d) => { S.doc = d; S.model = make(d).model; };
  const el = { style: {}, on: {}, addEventListener(t, f) { this.on[t] = f; }, setPointerCapture() {} }, view = { el, controls: {}, plan: false, nav() {}, overlay() {}, showFace() {}, frame() { S.framed = true; }, onPlane: (x, y) => [x, y], pick: () => S.pick, alongLine: () => S.along, mmPerPx: () => 1 };
  const step = (a, b) => { if (!S[a].length) return; T.cancel(); S[b].push(S.doc); put(S[a].pop()); }; let T;
  const commit = (ops) => { let r; try { r = applyOps(S.doc, ops, { actor: 'user' }); } catch (e) { if (!(e instanceof OpError)) throw e; S.said.push(e.message); return null; } S.undo.push(S.doc); S.redo = []; put(r.doc); T.changed(); return r.ids; };
  T = createTools({ view, model: () => S.model, kept: () => S.model, level: () => S.model.levels[0], commit, preview: (ops) => { if (!ops) return false; try { applyOps(S.doc, ops, { actor: 'user' }); return true; } catch (e) { return false; } }, say: (m) => S.said.push(m), select: (ids) => { S.sel = ids; }, selection: () => S.sel, hud: (h) => { S.hud = h; }, units: () => S.doc.units, stack: () => false, blip() {}, doc: () => S.doc, undo: () => step('undo', 'redo'), redo: () => step('redo', 'undo'), size: (t) => readSize(t, S.doc).mm, pair: (t) => readPair(t, S.doc), roomAt: () => null, tapped() {}, bodyKey: () => null, trace: () => null, underlay: () => null, middle: () => [0, 0], builds: BUILDS, opts() {}, toolChanged() {}, focusSize() {} });
  const E = (x, y) => ({ clientX: x, clientY: y, button: 0, pointerType: 'mouse', pointerId: 1, timeStamp: 0 }), type = (t) => { for (const k of t) T.key({ key: k }); return T.key({ key: 'Enter' }); };
  const pushIt = (id, normal, point, by) => { T.set('push'); S.pick = { id, key: id, role: 'wall', el: S.model.byId.get(id), point, normal }; S.along = 0; el.on.pointerdown(E(0, 0)); S.along = by; el.on.pointermove(E(0, 40)); el.on.pointerup(E(0, 40)); S.pick = null; };
  return { S, T, E, el, type, commit, pushIt };
}

test('a size typed after a push corrects that push, and nothing that came later', () => {
  const start = () => { const d = desk(applyOps(emptyDoc(), [box(0, 0, 8000, 6000)]).doc); d.pushIt('w1', [0, -1, 0], [4000, -115, 1500], 1000); assert.equal(byId(d.S.doc, 'w1').a[1], -1000); return d; };
  let d = start(); d.type('1.2'); assert.equal(byId(d.S.doc, 'w1').a[1], -1200); d.type('0.4'); assert.equal(byId(d.S.doc, 'w1').a[1], -400, 'again and again'); assert.equal(d.S.undo.length, 1, 'as one step');
  d = start(); d.commit([{ op: 'add', type: 'column', at: [2000, 2000] }]); assert.equal(d.S.hud, null, 'and the size box goes'); d.type('1.2'); assert.ok(byId(d.S.doc, 'c1'), 'the column stays'); assert.equal(byId(d.S.doc, 'w1').a[1], -1000);
  d = start(); d.commit([{ op: 'set', id: 'w3', set: { t: 300 } }]); d.type('9'); assert.equal(byId(d.S.doc, 'w3').t, 300);
  d = start(); d.type('-7'); assert.equal(byId(d.S.doc, 'w1').a[1], -1000, 'a size that is refused leaves the push as it was'); assert.ok(d.S.said.length); d.type('2'); assert.equal(byId(d.S.doc, 'w1').a[1], -2000); assert.equal(d.S.undo.length, 1);
  d = start(); d.commit([{ op: 'add', type: 'column', at: [2000, 2000] }]); d.T.set('push'); d.pushIt('w3', [0, 1, 0], [4000, 6115, 1500], 500); d.type('0'); assert.ok(byId(d.S.doc, 'c1')); assert.equal(byId(d.S.doc, 'w3').a[1], 6000); d.type('0.8'); assert.ok(byId(d.S.doc, 'c1'), 'after a 0 there is nothing left to take back'); assert.equal(byId(d.S.doc, 'w3').a[1], 6800);
});
test('Enter and Space belong to the control that has the focus, unless a size is being typed', () => {
  const d = desk(), on = { closest: (s) => (/button/.test(s) ? {} : null) }; for (const t of ['select', 'wall', 'room', 'stair', 'door']) { d.T.set(t); assert.equal(d.T.key({ key: 'Enter', target: on }), false, t); assert.equal(d.T.key({ key: ' ', target: on }), false, t); }
  d.T.set('select'); assert.equal(d.T.key({ key: 'Enter' }), false, 'nor does it take one it has no use for'); d.T.set('stair'); assert.equal(d.T.key({ key: ' ' }), true); d.T.set('room'); for (const k of '4x3') d.T.key({ key: k, target: on }); assert.equal(d.T.key({ key: 'Enter', target: on }), true); assert.equal(d.S.doc.elements.length, 4);
});
test('rooms typed with no pointer stand beside each other, and one that cannot be added says why', () => {
  const d = desk(); d.T.set('room'); d.type('6x4'); d.type('3x2.5'); d.type('4x4'); assert.deepEqual(d.S.model.levels[0].rooms.map((r) => Number(r.area.toFixed(2))).sort((a, b) => b - a), [24, 16, 7.5]); assert.ok(d.S.framed); assert.match(d.S.said.at(-1), /beside the others/); const n = d.S.doc.elements.length; d.type('0.05x3'); assert.equal(d.S.doc.elements.length, n); assert.match(d.S.said.at(-1), /too small/);
  const p = desk(run(emptyDoc(), { op: 'set_param', name: 'bay', expr: '3600' })); p.T.set('room'); p.T.type('bay x 3'); p.T.enter(); assert.equal(p.S.model.levels[0].rooms[0].area.toFixed(2), '10.80'); p.T.type('bya x 3'); p.T.enter(); assert.match(p.S.said.at(-1), /"bya x 3"|no parameter/);
  const again = desk(run(emptyDoc(), box(0, 0, 4000, 3000))); again.T.mode.room = 'centre'; again.T.set('room'); again.el.on.pointerdown(again.E(0, 0)); again.el.on.pointermove(again.E(4000, 3000)); again.el.on.pointerup(again.E(4000, 3000)); assert.equal(again.S.doc.elements.length, 4); assert.match(again.S.said.at(-1), /walls there already/);
  const w = (...o) => make(run(emptyDoc(), ...o)).model.levels[0].walls; assert.deepEqual(freeCorner([]), [0, 0]); assert.deepEqual(freeCorner([], w(box(500, 700, 4000, 3000))), [500, 700]); assert.deepEqual(freeCorner(w(box(500, 700, 4000, 3000))), [4500, 700]); assert.equal(freeCorner(w({ op: 'add', type: 'wall', a: [0, 0], b: [3000, 1000] }))[0], 4000, 'clear of one it cannot share');
});
const run = (d, ...ops) => applyOps(d, ops, { actor: 'user' }).doc;
test('an opening is measured from the corner of the room, and stays out of the walls at the ends', () => {
  const d = desk(run(emptyDoc(), box(0, 0, 8000, 6000))), w = d.S.model.byId.get('w1'); assert.deepEqual(clearOf(w), [115, 7885]); d.T.set('door'); d.S.pick = { id: 'w1', role: 'wall', el: w, point: [100, 115, 1000] }; d.el.on.pointermove(d.E(100, 115)); assert.match(d.S.hud.text, /^0\.00  \/  6\.87$/); d.el.on.pointerdown(d.E(100, 115)); d.el.on.pointerup(d.E(100, 115)); assert.equal(byId(d.S.doc, 'd1').at, 565, 'its edge is at the face of the side wall'); assert.deepEqual(d.S.model.notes, []);
  assert.deepEqual(reach(w, 900), [565, 7435]); assert.deepEqual(fromCorners(w, 565, 900), [0, 6870]); assert.equal(slideTo(w, 900, 1000), 1015, 'steps count from the corner'); assert.equal(slideTo(w, 900, 9000), 7435);
  assert.equal(openingFrom(w, 'window', 1000, 'start', {}).op.at, 1865); assert.equal(openingFrom(w, 'door', 0, 'end', {}).op.at, 7435); assert.match(openingFrom(w, 'door', 7000, 'start', {}).why, /0\.00 to 6\.87/); assert.match(make(run(d.S.doc, { op: 'add', type: 'door', wall: 'w3', at: 450 })).model.notes.join(), /d2 runs into the wall at the corner of w3/);
  const t = make(run(d.S.doc, { op: 'add', type: 'wall', a: [4000, 0], b: [4000, 6000], t: 115 })).model.byId.get('w5'); assert.deepEqual(clearOf(t), [115, 5885]);
});
test('without a pointer: every part is in the list, with its faces by name', () => {
  const m = make(sample('house')).model, L = partsByLevel(m), ids = L.flatMap((l) => l.parts.map((p) => p.id)); assert.deepEqual(L.map((l) => l.name), ['First', 'Ground']); assert.deepEqual([...ids].sort(), m.doc.elements.map((e) => e.id).sort()); assert.ok(L[1].parts.some((p) => p.line === 'Wall w1, 11.00 long, facing south')); assert.ok(L[1].parts.some((p) => p.line === 'Window n1, 2.10 × 1.50, in w1'), L[1].parts.map((p) => p.line).join());
  for (const o of m.items) for (const [f] of facesOf(o)) assert.doesNotThrow(() => applyOps(m.doc, [{ op: 'push', id: o.id, face: f, by: 10 }], { actor: 'user' }), `${o.id} ${f}`); assert.deepEqual(facesOf(m.byId.get('w1')).slice(0, 2), [['left', 'Side facing north'], ['right', 'Side facing south']]);
});
