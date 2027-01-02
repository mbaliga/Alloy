// Headless tests (node --test) for round two of "point at a part and improve it": a spot on the shell or the whole Shell resolves "this opening"
// to the nearest connector opening (and says which, and its size before and after); the whole case is never redesigned from a focused request;
// "screw boss" is a boss; repeated asks update instead of stacking; the model is told the opening and the nearest port.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { starterProject } from './src/starter.js';
import { applyOps } from '../packages/core/src/model.js';
import { planFocus, partFocusOfComp, componentFor, focusActions } from './src/local-focus.js';
import { focusFromHit, focusForAI } from './src/ask-focus.js';
import { openingsOf, nearestOpening, openingPickBoxes, distToBox } from './src/focus-open.js';

let base, asm;
const mk = () => JSON.parse(JSON.stringify(base));
const apply = (P, ops) => applyOps(P, ops, { actor: 'user' });
const ctxOf = () => ({ bodies: [{ name: 'Shell', bbox: { min: [-34.15, -3.65, -17.85], max: [34.15, 12.75, 17.85] } }] });
before(() => { const P = starterProject(); asm = Object.keys(P.assets)[0]; base = apply(P, [{ op: 'design_enclosure', asset: asm, style: 'monolith', wall: 1.2, clearance: 0.2 }]).project; });
const centre = (b) => [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2];
const outsideOf = (o) => { const c = centre(o.box), a = 'xyz'.indexOf(o.dir[1]); c[a] = o.dir[0] === '+' ? o.box[a * 2 + 1] + 1 : o.box[a * 2] - 1; return c; };
const pointAt = (o, over = {}) => ({ kind: 'point', body: 'Shell', point: outsideOf(o).map((v) => Math.round(v * 100) / 100), normal: [0, 0, 1], face: o.dir, ...over });

test('a spot next to an opening resolves "make this opening bigger" to that opening, and says which and its size before and after', () => {
  const P = mk(), usb = openingsOf(P).find((o) => o.name === 'USB_DATA'); assert.ok(usb);
  const r = planFocus('make this opening bigger', pointAt(usb), P, ctxOf());
  assert.ok(r.handled && r.ops.length === 1 && r.ops[0].op === 'set_port' && r.ops[0].part === 'USB_DATA', JSON.stringify(r));
  assert.match(r.say, /Nearest opening to where you pointed: USB data connector/); assert.match(r.say, /The opening is [\d.]+ mm wide, [\d.]+ mm high \(was [\d.]+ by [\d.]+ mm\)/);
  const [w, h, w0, h0] = r.say.match(/The opening is ([\d.]+) mm wide, ([\d.]+) mm high \(was ([\d.]+) by ([\d.]+) mm\)/).slice(1).map(Number); assert.ok(w > w0 && h > h0, r.say);
  const P2 = apply(P, r.ops).project; assert.ok(P2.pcb.portOverrides.USB_DATA.pad > 0.3);
});

test('the other openings are found from their own spots; the opening nearest wins, not the first one', () => {
  const P = mk(), os = openingsOf(P); assert.equal(os.length, 5);
  for (const o of os) { const n = nearestOpening(P, outsideOf(o), o.dir); assert.equal(n.name, o.name); assert.ok(n.dist <= 1.5); }
  assert.equal(nearestOpening(P, [1000, 1000, 1000], '+z'), null, 'far away: none');
});

test('close, restore, smaller and move work from a shell spot; move without a direction asks which way with chips', () => {
  let P = mk(); const usb = openingsOf(P).find((o) => o.name === 'USB_DATA'), f = pointAt(usb);
  let r = planFocus('close this opening', f, P, ctxOf()); assert.deepEqual(r.ops, [{ op: 'set_port', part: 'USB_DATA', remove: true }]); P = apply(P, r.ops).project;
  r = planFocus('restore this opening', f, P, ctxOf()); assert.equal(r.ops[0].reset, true);
  P = mk(); r = planFocus('make this opening smaller', f, P, ctxOf()); assert.ok(r.ops[0].pad < 0.3 || r.nochange, JSON.stringify(r));
  r = planFocus('move this opening', f, P, ctxOf()); assert.equal(r.ops.length, 0); assert.match(r.say, /Which way/); assert.deepEqual(r.choices.map((c) => c.label), ['up', 'down', 'left', 'right']);
  const r2 = planFocus(r.choices[0].text, f, P, ctxOf()); assert.equal(r2.ops[0].op, 'set_port'); assert.ok(r2.ops[0].shift.some((v) => v));
});

test('a spot far from every opening says so, and changes nothing', () => {
  const P = mk(), r = planFocus('make this opening bigger', { kind: 'point', body: 'Shell', point: [0, 500, 0], normal: [0, 1, 0], face: '+y' }, P, ctxOf());
  assert.equal(r.ops.length, 0); assert.match(r.say, /No connector opening within/);
});

test('the whole Shell as focus never runs a global design_enclosure from "make this opening bigger"', () => {
  const P = mk(), r = planFocus('make this opening bigger', { kind: 'body', name: 'Shell' }, P, ctxOf());
  assert.equal(r.handled, true); assert.ok(!r.ops.some((o) => o.op === 'design_enclosure'));
  assert.equal(r.ops.length, 0); assert.match(r.say, /5 openings/); assert.match(r.say, /whole case was not touched/);
  const g = planFocus('make this bigger', { kind: 'body', name: 'Shell' }, P, ctxOf()); assert.ok(g.handled && !g.ops.length); assert.ok(!g.ops.some((o) => o.op === 'design_enclosure'));
  const w = planFocus('make the enclosure looser', { kind: 'body', name: 'Shell' }, P, ctxOf()); assert.ok(w.handled === false || w.ops.some((o) => o.op === 'design_enclosure'), 'an explicit whole-case request still works');
});

test('a Shell-focus opening request with exactly one opening uses it', () => {
  let P = mk(); P = apply(P, [{ op: 'set_port', part: 'USB_DATA', remove: true }]).project; // closed openings still count
  const one = JSON.parse(JSON.stringify(P)); one.pcb.components = one.pcb.components.filter((c) => c.role === 'board' || c.name === 'USB_DATA');
  const r = planFocus('restore this opening', { kind: 'body', name: 'Shell' }, one, ctxOf());
  assert.ok(r.ops.length === 1 && r.ops[0].reset, JSON.stringify(r)); assert.match(r.say, /The only opening/);
});

test('"add a screw boss here" adds a boss, "add a screw hole here" a hole; round corner / heatsink / text get specific replies', () => {
  const P = mk(), f = { kind: 'point', body: 'Shell', point: [-4.6, 8, 17.9], normal: [0, 0, 1], face: '+z' };
  assert.equal(planFocus('add a screw boss here', f, P, ctxOf()).ops[0].feature.type, 'standoff');
  assert.equal(planFocus('add a mounting hole here', f, P, ctxOf()).ops[0].feature.type, 'hole');
  assert.equal(planFocus('add a screw hole here', f, P, ctxOf()).ops[0].feature.type, 'hole');
  const rc = planFocus('round this corner', f, P, ctxOf()); assert.ok(!rc.ops.length && /one corner is not rounded by itself/.test(rc.say));
  assert.match(planFocus('add a heatsink here', f, P, ctxOf()).say, /heatsink is a part/);
  const tx = planFocus('add text here', f, P, ctxOf()); assert.equal(tx.ops[0].feature.name, 'Label here'); assert.equal(tx.ops[0].feature.op, 'cut'); assert.match(tx.say, /cannot engrave/);
});

test('repeating "thicker here" or "add vents here" updates the spot instead of stacking', () => {
  let P = mk(); const f = { kind: 'point', body: 'Shell', point: [-4.6, 8, 17.9], normal: [0, 0, 1], face: '+z' };
  for (const ask of ['add vents here', 'thicker here', 'add a hole here', 'add a boss here']) {
    const r1 = planFocus(ask, f, P, ctxOf()); P = apply(P, r1.ops).project;
    const r2 = planFocus(ask, f, P, ctxOf()); assert.ok(r2.nochange && /already there/.test(r2.say), ask + ' ' + r2.say);
  }
  const n = (re) => P.features.filter((x) => re.test(x.name || '')).length;
  assert.equal(n(/^Vents here/), 1); assert.equal(n(/^Thicker here/), 1);
  const r3 = planFocus('make this face thicker by 3 mm', f, P, ctxOf()); assert.equal(r3.ops.filter((o) => o.op === 'remove_feature').length, 1); assert.match(r3.say, /replaces the earlier/);
  P = apply(P, r3.ops).project; assert.equal(n(/^Thicker here/), 1);
  const r4 = planFocus('add 3 vents here', f, P, ctxOf()); P = apply(P, r4.ops).project; assert.equal(n(/^Vents here/), 1); assert.equal(P.features.find((x) => /^Vents here/.test(x.name)).patN, '3');
});

test('a click on an opening is the connector: focusFromHit takes hit.opening, and the boxes to test a click against reach only 0.5 mm past the wall', () => {
  const P = mk(), S = { project: P }, f = focusFromHit(S, { point: [0, 0, 0], normal: null, body: null, opening: 'USB_DATA' });
  assert.equal(f.kind, 'part'); assert.equal(f.label, 'USB data connector'); assert.equal(componentFor(P, f).name, 'USB_DATA');
  assert.equal(partFocusOfComp(P, componentFor(P, f)).i, f.i);
  const pb = openingPickBoxes(P), os = openingsOf(P); assert.equal(pb.length, 5);
  for (const b of pb) { const o = os.find((x) => x.name === b.name), a = 'xyz'.indexOf(o.dir[1]); assert.ok(b.box[a * 2 + 1] - b.box[a * 2] < o.box[a * 2 + 1] - o.box[a * 2] + 1e-6 && b.box.every(Number.isFinite)); }
  assert.equal(distToBox([0, 0, 0], [-1, 1, -1, 1, -1, 1]), 0);
});

test('the model is given the opening (box, pad, shift, size) for a part and the nearest opening for a spot, numbers only', () => {
  let P = apply(mk(), [{ op: 'set_port', part: 'USB_DATA', pad: 0.9, shift: [0, 1, 0] }]).project;
  const comp = P.pcb.components.find((c) => c.name === 'USB_DATA'), pf = partFocusOfComp(P, comp), ai = focusForAI(pf, P);
  assert.equal(ai.assembly_part, 'USB_DATA'); assert.equal(ai.opening.part, 'USB_DATA'); assert.equal(ai.opening.pad_mm, 0.9); assert.deepEqual(ai.opening.shift_mm, [0, 1, 0]); assert.equal(ai.opening.box.length, 6); assert.equal(ai.opening.size_mm.length, 2);
  const o = openingsOf(P).find((x) => x.name === 'USB_DATA'), pt = focusForAI(pointAt(o), P);
  assert.equal(pt.nearest_opening.part, 'USB_DATA'); assert.ok(pt.nearest_opening.distance_mm <= 1.5);
  assert.ok(!JSON.stringify(ai).includes('vertices'));
  assert.deepEqual(focusForAI({ kind: 'point', body: 'Shell', point: [1, 2, 3], face: '+z' }), { body: 'Shell', point: [1, 2, 3], normal_axis: '+z', face: 'top' }, 'without the project: unchanged');
});

// ───────────────────────── round 3: which opening, and which thing was selected
import { nearestOpenings } from './src/focus-open.js';
import { selectionKey } from './src/ask-focus.js';
test('nearestOpenings lists every opening in reach, best first, with its distance; nearestOpening is its first', () => {
  const P = mk(), list = nearestOpenings(P, [15.15, 4, 17.9], '+z', 8);
  assert.deepEqual(list.map((o) => o.name), ['USB_DATA', 'USB_POWER'].sort((a, b) => list.findIndex((x) => x.name === a) - list.findIndex((x) => x.name === b)));
  assert.equal(list.length, 2); assert.ok(Math.abs(list[0].dist - list[1].dist) <= 0.1, 'between the two: 2.25 mm from each');
  assert.equal(nearestOpening(P, [15.15, 4, 17.9], '+z', 8).name, list[0].name);
  assert.deepEqual(nearestOpenings(P, [1000, 0, 0], '+z', 8), []);
  assert.equal(nearestOpenings(P, null, '+z').length, 0);
});

test('a spot between two openings asks which one and changes nothing; a spot clearly nearer one does not ask', () => {
  const P = mk(), at = (x) => ({ kind: 'point', body: 'Shell', point: [x, 4, 17.9], normal: [0, 0, 1], face: '+z' });
  for (const words of ['make this opening bigger', 'close this opening', 'move this opening up']) {
    const r = planFocus(words, at(15.15), P, ctxOf()); assert.deepEqual(r.ops, [], words); assert.equal(r.choices.length, 2, words); assert.match(r.say, /Which one\?.*Nothing changed yet\./);
  }
  const clear = planFocus('make this opening bigger', at(10), P, ctxOf()); assert.equal(clear.ops[0].part, 'USB_DATA'); assert.ok(!clear.choices);
});

test('selectionKey tells a selection made since the focus was set from one already used', () => {
  assert.equal(selectionKey({}), ''); assert.equal(selectionKey({ asmSel: { id: 'a', i: 3 } }), 'part:a:3'); assert.equal(selectionKey({ sel: 'f1' }), 'step:f1'); assert.equal(selectionKey({ selBody: 'Shell' }), 'body:Shell');
  assert.equal(selectionKey({ asmSel: { id: 'a', i: 3 }, selBody: 'Shell' }), 'part:a:3', 'a part wins, as in focusFromSelection');
});
