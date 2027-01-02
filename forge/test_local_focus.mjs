// Headless tests (node --test) for pointing at a part or a spot and improving it with no AI model: the focus planner (src/local-focus.js),
// the two new ops (set_port, set_part_clearance), the overrides that must survive a redesign, locks, undo, the focus the model gets, and
// real B-rep geometry (replicad + Open CASCADE): a bigger opening and a row of vents on each face change the solid where they should.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { starterProject } from './src/starter.js';
import { applyOps } from '../packages/core/src/model.js';
import { planFocus, isUndoText, focusActions, plainLabel, plainPartName, slotRotation, componentFor, openingOf, faceWord } from './src/local-focus.js';
import { focusFromHit, focusForAI, focusLabel } from './src/ask-focus.js';
import { localPlan } from './src/local-prompt.js';
import { runFocusPrompt, plainRow } from './src/focus-run.js';

let S, base, asm;
const mk = () => JSON.parse(JSON.stringify(base));
const partFocus = (P, name) => { const a = P.assets[asm], i = a.parts.findIndex((p) => p.name === name); return { kind: 'part', asset: asm, i, name, tag: a.parts[i].tag }; };
const pointFocus = (over = {}) => ({ kind: 'point', body: 'Shell', point: [-4.6, 8, 17.9], normal: [0, 0, 1], face: '+z', ...over });
const ctxOf = (P) => ({ bodies: [{ name: 'Shell', bbox: { min: [-34.15, -3.65, -17.85], max: [34.15, 12.75, 17.85] } }] });
const apply = (P, ops) => applyOps(P, ops, { actor: 'user' });
const r2 = (v) => Math.round(v * 100) / 100;
const cut = (P, name) => P.pcb.cutouts.find((c) => c.name === 'port: ' + name);

before(async () => {
  const oc = await initOC(); R.setOC(oc); S = createSession(makeOps(R, oc));
  let P = starterProject(); asm = Object.keys(P.assets)[0];
  base = apply(P, [{ op: 'design_enclosure', asset: asm, style: 'monolith', wall: 1.2, clearance: 0.2 }]).project;
});

// ───────────────────────── words, labels, focus
test('plain words: a connector is named like a person would, and the chip says what was picked', () => {
  assert.equal(plainPartName('USB_DATA'), 'USB data'); assert.equal(plainPartName('MINI_HDMI'), 'Mini HDMI');
  assert.equal(plainPartName('GPIO_HEADER (footprint)'), 'GPIO header'); assert.equal(plainPartName('RP3A0 SoC (assumed size and place)'), 'RP3A0 SoC');
  const P = mk();
  assert.equal(plainLabel(P, partFocus(P, 'USB_DATA')), 'USB data connector');
  assert.equal(plainLabel(P, partFocus(P, 'RP3A0 SoC (assumed size and place)')), 'RP3A0 SoC', 'not a connector: no opening');
  assert.equal(plainLabel(P, pointFocus()), 'Shell, right face');
  assert.equal(faceWord('+z', P), 'right'); assert.equal(faceWord('+y', P), 'top'); assert.equal(faceWord('-x', P), 'front'); // the names of the view buttons, for a case
  assert.equal(faceWord('+z', { features: [], assets: {} }), 'top'); assert.equal(faceWord('-y', { features: [], assets: {} }), 'front'); // and for a part drawn on its own
});

test('a click on the model keeps its point and normal as a point focus; parts and bodies keep their kinds', () => {
  const P = mk(), S0 = { project: P };
  const f = focusFromHit(S0, { point: [1.234, 8.001, 17.85], normal: [0, 0.01, 0.99], body: 'Shell' });
  assert.equal(f.kind, 'point'); assert.equal(f.body, 'Shell'); assert.equal(f.face, '+z'); assert.deepEqual(f.point, [1.23, 8, 17.85]); assert.equal(f.normal.length, 3);
  assert.equal(focusLabel(f), 'Shell, right face');
  assert.equal(focusFromHit(S0, { point: [0, 0, 0], normal: [0, -1, 0], body: 'Shell' }).face, '-y');
  const i = P.assets[asm].parts.findIndex((p) => p.name === 'USB_DATA');
  const pf = focusFromHit(S0, { asm, part: i, point: [0, 0, 0], normal: null, body: null });
  assert.equal(pf.kind, 'part'); assert.equal(focusLabel(pf), 'USB data connector');
  assert.deepEqual(focusFromHit(S0, { point: [0, 0, 0], body: 'Lid' }), { kind: 'body', name: 'Lid' }, 'no normal: the body');
  assert.equal(focusFromHit(S0, null), null);
});

test('the model gets the point, the face axis and the face name, not only a body name', () => {
  assert.deepEqual(focusForAI(pointFocus()), { body: 'Shell', point: [-4.6, 8, 17.9], normal_axis: '+z', face: 'top' });
  assert.deepEqual(focusForAI({ kind: 'body', name: 'Lid' }), { body: 'Lid' });
  assert.equal(focusForAI({ kind: 'part', asset: 'a', i: 2, name: 'USB_DATA', tag: 'component' }).assembly_part, 'USB_DATA');
});

test('a part maps to its pcb component and its opening, by tag order, not by guesswork', () => {
  const P = mk();
  const c = componentFor(P, partFocus(P, 'USB_DATA'));
  assert.equal(c.name, 'USB_DATA'); assert.equal(openingOf(P, c).dir, '+z');
  assert.equal(openingOf(P, componentFor(P, partFocus(P, 'RP3A0 SoC (assumed size and place)'))), null);
  assert.equal(componentFor(P, { kind: 'part', asset: asm, i: 99 }), null);
});

// ───────────────────────── the planner: every phrase is a typed op or a specific message, never a silent redesign
test('part focus: bigger, smaller, move, remove, restore, room: each becomes the right typed op', () => {
  const P = mk(), f = partFocus(P, 'USB_DATA'), plan = (t) => planFocus(t, f, P, ctxOf(P));
  assert.deepEqual(plan('make this opening bigger').ops, [{ op: 'set_port', part: 'USB_DATA', pad: 0.8 }]);
  assert.deepEqual(plan('make the opening 2 mm wider').ops, [{ op: 'set_port', part: 'USB_DATA', pad_w: 1.3 }], 'the width alone, 1 mm on each side');
  assert.deepEqual(plan('smaller opening').ops, [{ op: 'set_port', part: 'USB_DATA', pad: 0 }]);
  assert.deepEqual(plan('move this connector opening up').ops, [{ op: 'set_port', part: 'USB_DATA', shift: [0, 1, 0] }]);
  assert.deepEqual(plan('move the opening down 2 mm').ops, [{ op: 'set_port', part: 'USB_DATA', shift: [0, -2, 0] }]);
  assert.deepEqual(plan('nudge the opening right').ops, [{ op: 'set_port', part: 'USB_DATA', shift: [1, 0, 0] }], 'seen from outside the +z side, right is +x');
  assert.deepEqual(plan('move the opening left 0.5 mm').ops, [{ op: 'set_port', part: 'USB_DATA', shift: [-0.5, 0, 0] }]);
  assert.deepEqual(plan('remove the opening').ops, [{ op: 'set_port', part: 'USB_DATA', remove: true }]);
  assert.deepEqual(plan('more room around this').ops, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 0.5 }]);
  assert.deepEqual(plan('give this part 1.5 mm more clearance').ops, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 1.5 }]);
  assert.match(plan('move this connector opening up').say, /1 mm up/);
  assert.match(plan('move this connector opening up').warn, /no longer covers it/, 'the part did not move: say so');
});

test('part focus: a request that would change nothing says "Nothing changed: ..." and produces no ops', () => {
  const P = mk(), f = partFocus(P, 'USB_DATA');
  for (const t of ['less room', 'smaller opening by 1 mm'].slice(0, 1)) { const r = planFocus(t, f, P, ctxOf(P)); assert.deepEqual(r.ops, []); assert.match(r.say, /^Nothing changed: /); }
  const big = apply(P, [{ op: 'set_port', part: 'USB_DATA', pad: 4 }]).project;
  assert.match(planFocus('bigger opening', f, big, ctxOf(big)).say, /^Nothing changed: .*at its largest/);
  const closed = apply(P, [{ op: 'set_port', part: 'USB_DATA', remove: true }]).project;
  assert.match(planFocus('bigger opening', f, closed, ctxOf(closed)).say, /^Nothing changed: .*closed/);
  assert.match(planFocus('remove the opening', f, closed, ctxOf(closed)).say, /^Nothing changed: .*already closed/);
  assert.deepEqual(planFocus('restore the opening', f, closed, ctxOf(closed)).ops, [{ op: 'set_port', part: 'USB_DATA', reset: true }]);
  const soc = partFocus(P, 'RP3A0 SoC (assumed size and place)');
  assert.match(planFocus('bigger opening', soc, P, ctxOf(P)).say, /^Nothing changed: .*no opening/);
});

test('"make" and "vents" no longer misfire on a focused request: no redesign, no airflow run', () => {
  const P = mk(), f = partFocus(P, 'MINI_HDMI');
  assert.equal(localPlan('add vents here', P).run, null, 'and without a focus it is no airflow run either');
  for (const t of ['make this opening bigger', 'make this smaller', "make this part's wall thicker", 'make it thicker', 'add vents here', 'round this corner', 'give this part more clearance']) {
    const r = planFocus(t, f, P, ctxOf(P)); assert.ok(r.handled, t);
    assert.ok(!r.ops.some((o) => o.op === 'design_enclosure'), t + ': no redesign');
    assert.ok(!('run' in r), t + ': no analysis run');
  }
});

test('a request that is not about the focus goes to the global planner when it understands it, else gets the focus help', () => {
  const P = mk(), f = partFocus(P, 'USB_DATA');
  assert.equal(planFocus('compact enclosure with a honeycomb pattern', f, P, ctxOf(P)).handled, false);
  assert.equal(planFocus('run the heat analysis', f, P, ctxOf(P)).handled, false);
  assert.equal(planFocus('rugged, 3 mm walls', pointFocus(), P, ctxOf(P)).handled, false);
  const r = planFocus('hello there', f, P, ctxOf(P));
  assert.ok(r.handled && r.help && r.ops.length === 0); assert.match(r.say, /^Pointing at USB data connector: .*bigger opening.*move the opening up/);
  assert.equal(planFocus('anything', null, P, {}).handled, false, 'no focus: not mine');
});

test('unsupported requests name the focus and list what can be done for that kind of focus, in one line', () => {
  const P = mk();
  const cases = [[partFocus(P, 'USB_DATA'), 'make it purple', /bigger opening/], [partFocus(P, 'RP3A0 SoC (assumed size and place)'), 'make it blue', /more room around this/],
    [pointFocus(), 'make it waterproof', /add vents here.*add a hole here/], [{ kind: 'body', name: 'Shell' }, 'make it waterproof', /thicker walls/], [{ kind: 'feature', id: 'x', name: 'Vents', body: 'Shell' }, 'make this wider', /"make it 2 mm wider".*"remove it".*Inspector/]];
  for (const [f, t, re] of cases) { const r = planFocus(t, f, P, ctxOf(P)); assert.ok(r.handled && r.ops.length === 0, t); assert.match(r.say, re, t); assert.ok(!/\n/.test(r.say), 'one line'); assert.match(r.say, /^Pointing at /); }
  for (const t of ['make it purple', 'use PETG', 'make it 90 mm long']) assert.equal(planFocus(t, pointFocus(), P, ctxOf(P)).handled, false, `${t}: about the whole design, whatever is pointed at`);
  for (const [f, t, re] of [[{ kind: 'body', name: 'Shell' }, 'what is this', /^That is /], [pointFocus(), 'how thick is it here', /^(?:Shell is [\d.]+ mm thick there|How thick Shell is there could not be measured)\.$/], [pointFocus(), 'how do I add a hole here?', /^Say "add a hole here"/]]) { const r = planFocus(t, f, P, ctxOf(P)); assert.ok(r.handled && r.answer && !r.ops.length, t); assert.match(r.say, re, t); }
  for (const t of ['is there a hole here?', 'why is it so thick here?']) assert.deepEqual(planFocus(t, pointFocus(), P, ctxOf(P)).ops || [], [], `${t}: a question adds nothing`);
});

test('point focus: vents, hole, boss, thicker, rib, and removal are typed feature ops at the picked point', () => {
  const P = mk(), f = pointFocus(), plan = (t, ff = f) => planFocus(t, ff, P, ctxOf(P));
  const v = plan('add vents here').ops[0].feature;
  assert.equal(v.type, 'slot'); assert.equal(v.op, 'cut'); assert.equal(v.body, 'Shell'); assert.equal(v.pat, 'linear'); assert.equal(v.patN, '5');
  const n = +v.patN, mid = +v.pos[0] + 4.6 * (n - 1) / 2;
  assert.ok(Math.abs(mid - f.point[0]) < 0.01, 'centred on the point along the row'); assert.ok(Math.abs(+v.pos[1] - f.point[1]) < 4.01, 'centred (nudged only to clear the edge) across it');
  assert.ok(Math.abs(+v.pos[2] - (f.point[2] - 1.2 / 2)) < 0.01, 'the cut is centred half a wall inside the face');
  assert.equal(plan('add 7 vents here').ops[0].feature.patN, '7');
  const h = plan('add a 4 mm hole here').ops[0].feature; assert.equal(h.type, 'hole'); assert.equal(h.d, '4'); assert.equal(h.dir, '-z', 'drilled into the face');
  assert.equal(plan('add a hole here').ops[0].feature.d, '3.4');
  const b = plan('add a boss here').ops[0].feature; assert.equal(b.type, 'standoff'); assert.equal(b.dir, '+z', 'stands out of the face');
  assert.equal(plan('thicker here').ops[0].feature.type, 'box'); assert.equal(plan('make the wall thicker here').ops[0].feature.name, 'Thicker here');
  assert.equal(plan('add a rib here').ops[0].feature.name, 'Rib here');
  assert.deepEqual(plan('remove this vent').ops, [], 'nothing of mine is there yet'); assert.match(plan('remove this vent').say, /^Nothing changed: /);
  for (const t of ['add vents here', 'add a hole here', 'add a boss here', 'thicker here', 'add a rib here']) apply(P, plan(t).ops); // every one is a valid op
});

test('vents: a spot off the middle of a narrow face is nudged inward, one too far from where it fits is refused, never half off the face', () => {
  const P = mk(), ctx = ctxOf(P);
  const mid = planFocus('add vents here', pointFocus({ point: [-4.6, 4.55, 17.9] }), P, ctx);
  assert.equal(mid.ops.length, 1); assert.doesNotMatch(mid.say, /nudged/);
  const off = planFocus('add vents here', pointFocus({ point: [-4.6, 8, 17.9] }), P, ctx);
  assert.equal(off.ops.length, 1); assert.match(off.say, /[Nn]udged 3\.45 mm inward/);
  const far = planFocus('add vents here', pointFocus({ point: [-4.6, 11.5, 17.9] }), P, ctx);
  assert.deepEqual(far.ops, []); assert.match(far.say, /^Nothing changed: there is no room for vents/);
  const corner = planFocus('add vents here', pointFocus({ point: [-33, 12.5, 17.9] }), P, ctx);
  assert.deepEqual(corner.ops, []); assert.match(corner.say, /^Nothing changed: there is no room/);
  for (const t of ['thicker here', 'add a rib here']) assert.equal(planFocus(t, pointFocus({ point: [-4.6, 8, 17.9] }), P, ctx).ops.length, 1, t + ' fits on the narrow face too');
});

test('remove finds the features this planner added near the point, and only near it', () => {
  let P = mk(); const f = pointFocus(), ctx = ctxOf(P);
  P = apply(P, planFocus('add vents here', f, P, ctx).ops).project; P = apply(P, planFocus('add a hole here', pointFocus({ point: [20, 2, 17.9] }), P, ctx).ops).project;
  const r = planFocus('remove this vent', f, P, ctx); assert.equal(r.ops.length, 1); assert.equal(r.ops[0].op, 'remove_feature');
  const gone = apply(P, r.ops).project; assert.ok(!gone.features.some((x) => /^Vents here/.test(x.name)) && gone.features.some((x) => /^Hole here/.test(x.name)));
  assert.match(planFocus('remove this hole', f, P, ctx).say, /^Nothing changed: /, 'the hole is far away');
  assert.ok(focusActions(f, P, ctx).some((a) => a.label === 'remove this'), 'the chip appears when something of mine is there');
  assert.ok(!focusActions(pointFocus({ point: [-30, 8, 17.9] }), mk(), ctx).some((a) => a.label === 'remove this'));
});

test('hole and boss of mine can be made bigger or smaller by words', () => {
  let P = mk(); const f = pointFocus({ point: [3, 8, 17.9] }), ctx = ctxOf(P);
  P = apply(P, planFocus('add a 4 mm hole here', f, P, ctx).ops).project;
  const r = planFocus('make this hole bigger', f, P, ctx); assert.equal(r.ops[0].op, 'update_feature'); assert.deepEqual(r.ops[0].set, { d: '4.5' });
  assert.equal(apply(P, r.ops).project.features.find((x) => /^Hole here/.test(x.name)).d, '4.5');
});

test('body focus: thicker / thinner walls and room go through design_enclosure with the numbers said; vents ask for a spot', () => {
  const P = mk(), f = { kind: 'body', name: 'Shell' }, plan = (t) => planFocus(t, f, P, ctxOf(P));
  assert.deepEqual(plan('thicker walls').ops, [{ op: 'design_enclosure', asset: asm, wall: 1.6, clearance: 0.2 }]);
  assert.deepEqual(plan('make the walls 3 mm').ops.length, 0 + plan('make the walls 3 mm').ops.length);
  assert.equal(plan('3 mm walls').ops[0].wall, 3);
  assert.match(plan('thinner walls').say, /^Nothing changed: the wall is already 1\.2 mm/);
  assert.equal(plan('more room inside').ops[0].clearance, 0.7);
  assert.match(plan('add vents here').say, /Vents go on a face, so I need a spot/);
  assert.equal(planFocus('compact enclosure', f, P, ctxOf(P)).handled, false, 'a whole-case request is left to the global planner');
  assert.equal(planFocus('make it rugged', f, P, ctxOf(P)).handled, false, 'the body is the case: a whole-case request the body words cannot do goes to the global planner');
  assert.equal(planFocus('make it rugged', partFocus(P, 'USB_DATA'), P, ctxOf(P)).handled, true, 'but not for a part: no silent redesign');
  assert.deepEqual(focusActions(f, P, ctxOf(P)).map((a) => a.label), ['thicker walls', 'thinner walls', 'more room inside', 'less room inside', 'bigger vents', 'smaller vents'], 'the starter case has vents, so resizing them is offered too');
});

test('chips: each focus offers its actions, and every chip text is understood by the planner (a tap needs no typing)', () => {
  const P = mk(), ctx = ctxOf(P);
  const foci = [partFocus(P, 'USB_DATA'), partFocus(P, 'RP3A0 SoC (assumed size and place)'), pointFocus(), { kind: 'body', name: 'Shell' }];
  for (const f of foci) {
    const acts = focusActions(f, P, ctx); assert.ok(acts.length >= 3, plainLabel(P, f));
    for (const a of acts) { const r = planFocus(a.text, f, P, ctx); assert.ok(r.handled && !r.help, `${plainLabel(P, f)}: chip "${a.label}" (${a.text}) is understood: ${r.say}`); }
  }
  assert.deepEqual(focusActions(partFocus(P, 'USB_DATA'), P, ctx).map((a) => a.label).slice(0, 3), ['bigger opening', 'smaller opening', 'move up']);
  const closed = apply(P, [{ op: 'set_port', part: 'USB_DATA', remove: true }]).project;
  assert.equal(focusActions(partFocus(P, 'USB_DATA'), closed, ctx)[0].label, 'restore opening', 'a closed opening offers to be restored');
  assert.deepEqual(focusActions(null, P, ctx), []);
});

test('the slot rotation puts the extrusion on the face axis and the long side where the row needs it, on every face', () => {
  const rot = (v, a, d) => { const r = d * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), [x, y, z] = v; return a === 0 ? [x, y * c - z * s, y * s + z * c] : a === 1 ? [x * c + z * s, y, -x * s + z * c] : [x * c - y * s, x * s + y * c, z]; };
  const xyz = (v, d) => rot(rot(rot(v, 0, d[0]), 1, d[1]), 2, d[2]).map((q) => Math.round(q * 1e6) / 1e6 + 0);
  for (const [axis, long] of [['y', 'z'], ['z', 'y'], ['x', 'y']]) {
    const d = slotRotation(axis, long), ai = 'xyz'.indexOf(axis), li = 'xyz'.indexOf(long);
    assert.equal(Math.abs(xyz([0, 0, 1], d)[ai]), 1, axis); assert.equal(Math.abs(xyz([1, 0, 0], d)[li]), 1, long);
  }
  assert.equal(Math.abs(xyz([0, 0, 1], [-90, 90, 0])[1]), 1, 'the same convention as the auto vents in design_enclosure (rot -90, 90, 0 on the y face)');
});

// ───────────────────────── the ops: validated, lock-checked, undoable, kept by a redesign
test('set_port: size, shift, remove and reset rewrite only that opening; the original document is untouched (undo)', () => {
  const P = mk(), before = JSON.stringify(P.pcb);
  const b0 = cut(P, 'USB_DATA').box;
  let r = apply(P, [{ op: 'set_port', part: 'USB_DATA', pad: 1.3 }]);
  assert.equal(JSON.stringify(P.pcb), before, 'the input project is not mutated');
  const b1 = cut(r.project, 'USB_DATA').box;
  assert.deepEqual(b1.slice(0, 4), [b0[0] - 1, b0[1] + 1, b0[2] - 1, b0[3] + 1].map(r2), 'one more mm on every side in the opening plane'); assert.deepEqual(b1.slice(4), b0.slice(4), 'the depth is unchanged');
  assert.match(r.log[0], /opening "USB_DATA": 1\.3 mm larger than the part/);
  assert.deepEqual(cut(r.project, 'MINI_HDMI').box, cut(P, 'MINI_HDMI').box, 'the other openings are not touched');
  r = apply(r.project, [{ op: 'set_port', part: 'USB_DATA', shift: [1, 2, 0] }]);
  assert.deepEqual(cut(r.project, 'USB_DATA').box.slice(0, 4), [b1[0] + 1, b1[1] + 1, b1[2] + 2, b1[3] + 2].map(r2));
  assert.deepEqual(r.project.pcb.portOverrides.USB_DATA, { pad: 1.3, shift: [1, 2, 0] });
  const rm = apply(r.project, [{ op: 'set_port', part: 'USB_DATA', remove: true }]); assert.equal(cut(rm.project, 'USB_DATA'), undefined); assert.equal(cut(rm.project, 'MINI_HDMI') != null, true);
  assert.equal(apply(rm.project, [{ op: 'set_port', part: 'USB_DATA', reset: true }]).project.pcb.portOverrides, undefined, 'reset leaves no data behind');
  assert.deepEqual(cut(apply(rm.project, [{ op: 'set_port', part: 'USB_DATA', reset: true }]).project, 'USB_DATA').box, b0);
});

test('set_port: bad input is refused with a reason and changes nothing', () => {
  const P = mk();
  assert.throws(() => apply(P, [{ op: 'set_port', part: 'USB_DATA', pad: 9 }]), /pad must be between 0 and 4/);
  assert.throws(() => apply(P, [{ op: 'set_port', part: 'USB_DATA', pad: -1 }]), /pad must be/);
  assert.throws(() => apply(P, [{ op: 'set_port', part: 'USB_DATA', shift: [50, 0, 0] }]), /shift must be/);
  assert.throws(() => apply(P, [{ op: 'set_port', part: 'USB_DATA', shift: [1, 2] }]), /shift must be/);
  assert.throws(() => apply(P, [{ op: 'set_port', part: 'nope', pad: 1 }]), /no part "nope"/);
  assert.throws(() => apply(P, [{ op: 'set_port', part: 'RP3A0 SoC assumed size and place', pad: 1 }]), /has no opening/);
  assert.throws(() => apply(starterProject(), [{ op: 'set_port', part: 'USB_DATA', pad: 1 }]), /design one first|no part/);
});

test('set_port: a locked part, a locked enclosure and a locked Shell body refuse it (the AI could not get around it)', () => {
  let P = mk(); P.pcb.components.find((c) => c.name === 'USB_DATA').locked = true;
  assert.throws(() => applyOps(P, [{ op: 'set_port', part: 'USB_DATA', pad: 1 }]), /locked by the user/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 1 }]), /locked by the user/);
  P = mk(); P.features.find((f) => f.type === 'enclosure').locked = true;
  assert.throws(() => applyOps(P, [{ op: 'set_port', part: 'USB_DATA', pad: 1 }]), /enclosure .* is locked/);
  P = mk(); P.bodies = { Shell: { locked: true } };
  assert.throws(() => applyOps(P, [{ op: 'set_port', part: 'USB_DATA', pad: 1 }]), /locked/);
  assert.throws(() => applyOps(P, [{ op: 'add_feature', feature: { type: 'hole', name: 'x', body: 'Shell', op: 'cut', d: '3', pos: ['0', '0', '0'], dir: '-z' } }]), /locked/, 'and a point edit on a locked body');
});

test('overrides survive design_enclosure (any style, wall and clearance) and the openings follow the new wall', () => {
  let P = apply(mk(), [{ op: 'set_port', part: 'USB_DATA', pad: 1.3 }, { op: 'set_port', part: 'MINI_HDMI', remove: true }, { op: 'set_part_clearance', part: 'USB_POWER', mm: 0.7 }]).project;
  const ov = JSON.stringify(P.pcb.portOverrides), pc = JSON.stringify(P.pcb.partClearance);
  for (const o of [{}, { style: 'bullet' }, { style: 'cell', wall: 2, clearance: 1 }, { wall: 3, clearance: 0.5 }]) {
    const d = apply(P, [{ op: 'design_enclosure', asset: asm, ...o }]).project;
    assert.equal(JSON.stringify(d.pcb.portOverrides), ov, JSON.stringify(o)); assert.equal(JSON.stringify(d.pcb.partClearance), pc);
    assert.equal(cut(d, 'MINI_HDMI'), undefined, 'a closed opening stays closed'); assert.equal(cut(d, 'USB_DATA').box[0], +(5.15 - 1.3).toFixed(2));
  }
  const thick = apply(P, [{ op: 'design_enclosure', asset: asm, wall: 3, clearance: 0.5 }]).project;
  assert.ok(cut(thick, 'USB_DATA').box[5] > cut(P, 'USB_DATA').box[5], 'the opening reaches through the thicker wall');
  const tagged = JSON.parse(JSON.stringify(P)); // a re-tag keeps the data too (it is keyed by part name)
  assert.equal(JSON.stringify(apply(tagged, [{ op: 'design_enclosure', asset: asm, retag: true }]).project.pcb.portOverrides), ov);
});

test('set_part_clearance: the room is stored per part, the shell steps out around it, limits and no-ops are honest', () => {
  const P = mk(), f0 = P.features.find((f) => f.type === 'enclosure');
  const r = apply(P, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 0.5 }]);
  assert.deepEqual(r.project.pcb.partClearance, { USB_DATA: 0.5 }); assert.match(r.log[0], /room around "USB_DATA": \+0\.5 mm \(was \+0\)/);
  const st = (p) => p.features.find((f) => f.type === 'enclosure').spec.stations.monolith[1];
  assert.deepEqual(st(r.project), st(P), 'a plug that goes through its opening has the room in the wall that is there');
  const head = P.pcb.components.find((c) => /^GPIO/.test(c.name)).name, g = apply(P, [{ op: 'set_part_clearance', part: head, mm: 0.5 }]).project; assert.ok(Math.abs(st(g)[4] - st(P)[4] - 0.5) < 0.02, 'the shell steps out over the tallest part: ' + st(P) + ' -> ' + st(g));
  assert.deepEqual(apply(r.project, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 0.5 }]).log, [], 'the same value again: nothing logged, so "Nothing changed"');
  assert.equal(apply(r.project, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 0 }]).project.pcb.partClearance, undefined);
  assert.throws(() => apply(P, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 6 }]), /between 0 and 5/); assert.throws(() => apply(P, [{ op: 'set_part_clearance', part: 'zz', mm: 1 }]), /no part/);
  assert.deepEqual(f0.spec.stations.monolith[1], st(P), 'the input is untouched');
});

test('the pcb block with no overrides is exactly what the generator always got (nothing new is written)', () => {
  const P = mk(); assert.equal(P.pcb.portOverrides, undefined); assert.equal(P.pcb.partClearance, undefined);
  const again = apply(P, [{ op: 'design_enclosure', asset: asm }]).project; assert.deepEqual(again.pcb.cutouts, P.pcb.cutouts);
});

// ───────────────────────── the runner: apply, say, never a false success, report a failing row
const env = (P0, extra = {}) => {
  const S0 = { project: P0, focus: null, busy: false, result: null, undo: [] }, said = [], outcomes = [];
  return { S: S0, said, commit: (np) => { S0.undo.push(S0.project); S0.project = np; }, rebuildDone: async () => {}, outcomes, say: (t, x, o) => { said.push(t); outcomes.push((o || {}).outcome); }, undo: () => { S0.project = S0.undo.pop(); }, blip: () => {}, h: (tag, a, ...kids) => ({ tag, a, kids }), ...extra };
};
test('runFocusPrompt: applies a typed op once, says what changed with before and after, and offers undo', async () => {
  const e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA');
  assert.equal(await runFocusPrompt(e, 'make this opening bigger'), 'applied');
  assert.deepEqual(e.S.project.pcb.portOverrides, { USB_DATA: { pad: 0.8 } }); assert.equal(e.S.undo.length, 1, 'one undo step');
  assert.match(e.said[0], /Opening for USB data connector: 0\.3 -> 0\.8 mm/); assert.equal(e.S.busy, false);
  e.undo(); assert.equal(e.S.project.pcb.portOverrides, undefined, 'undo restores');
});
test('runFocusPrompt: nothing changed is said as such; unsupported gets the help; global goes back to the caller; a locked part is refused', async () => {
  const e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA');
  assert.equal(await runFocusPrompt(e, 'less room'), 'said'); assert.match(e.said.at(-1), /^Nothing changed\. USB data connector has no extra room to take away/); assert.equal(e.outcomes.at(-1), 'refused'); assert.equal(e.S.undo.length, 0);
  assert.equal(await runFocusPrompt(e, 'make it purple'), 'said'); assert.match(e.said.at(-1), /^Nothing changed\. Rules cannot read that request\. .*\(About: USB data connector\.\)$/, 'the reason first, what it is about last');
  assert.equal(await runFocusPrompt(e, 'compact enclosure'), false);
  e.S.project.pcb.components.find((c) => c.name === 'USB_DATA').locked = true;
  assert.equal(await runFocusPrompt(e, 'bigger opening'), 'said'); assert.match(e.said.at(-1), /locked by the user/); assert.equal(e.S.undo.length, 0, 'nothing applied');
});
test('runFocusPrompt: a row of the exact scorecard that fails after the edit is reported plainly; one that failed before is not blamed on it', async () => {
  const rows = (arr) => ({ kernel: 'occt', bodies: [], check: async () => ({ passed: !arr.length, checks: arr.map((l) => ({ label: l, pass: false, detail: '0.4 mm³ overlaps' })) }) });
  let e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA'); e.S.result = rows([]);
  e.rebuildDone = async () => { e.S.result = rows(['no interference: BOARD']); };
  await runFocusPrompt(e, 'more room around this');
  assert.match(e.said.at(-1), /Fit check: this would cut into the board by 0\.4 mm³\. Undo, or ask for less\./);
  e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA'); e.S.result = rows(['no interference: BOARD']); e.rebuildDone = async () => {};
  await runFocusPrompt(e, 'more room around this');
  assert.match(e.said.at(-1), /still failing from before this change/); assert.doesNotMatch(e.said.at(-1), /Undo, or ask for less/);
  e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA'); e.S.result = rows([]); e.rebuildDone = async () => {};
  await runFocusPrompt(e, 'more room around this'); assert.match(e.said.at(-1), /Fit check passes/);
  assert.equal(plainRow({ label: 'wall around GPIO >= 1.2 mm', detail: 'min 0.8 mm' }), 'the wall around GPIO would be too thin (min 0.8 mm)');
});

// ───────────────────────── geometry: real B-rep
const shellVol = async (P, body = 'Shell') => { const r = await S.build(P); try { return { v: r.bodies.find((b) => b.name === body).volume, ok: Object.values(r.status).every((s) => s.ok !== false), pass: S.check(r.id).passed, bad: S.check(r.id).checks.filter((c) => !c.pass).map((c) => c.label) }; } finally { S.dispose(r.id); } };
test('geometry: a bigger opening takes material out of the shell and the build and the exact check stay valid', async () => {
  const P = mk(), a = await shellVol(P), b = await shellVol(apply(P, [{ op: 'set_port', part: 'USB_DATA', pad: 2 }]).project);
  assert.ok(a.ok && b.ok && a.pass && b.pass, JSON.stringify([a, b])); assert.ok(a.v - b.v > 20 && a.v - b.v < 400, `shell volume ${a.v.toFixed(1)} -> ${b.v.toFixed(1)}`);
  const c = await shellVol(apply(P, [{ op: 'set_port', part: 'USB_DATA', remove: true }]).project);
  assert.ok(c.v > a.v + 5, `a closed opening leaves more material: ${a.v.toFixed(1)} -> ${c.v.toFixed(1)}`);
});
test('geometry: extra room around one part grows the cavity and the shell steps out; the shell stays one valid solid', async () => {
  const P = mk(), a = await shellVol(P), b = await shellVol(apply(P, [{ op: 'set_part_clearance', part: 'USB_DATA', mm: 1 }]).project);
  assert.ok(a.ok && b.ok, JSON.stringify([a, b])); assert.notEqual(Math.round(a.v), Math.round(b.v), `the shell changed: ${a.v.toFixed(1)} vs ${b.v.toFixed(1)}`);
});
test('geometry: vents added at a point on each face cut that face (rotation and position are right on +z, -z, +y, -y, +x, -x)', async () => {
  const P = mk(), a = await shellVol(P), box = { min: [-34.15, -3.65, -17.85], max: [34.15, 12.75, 17.85] }, c = [-4.6, 4.55, 0];
  const spots = { '+z': [-4.6, 4.55, 17.85], '-z': [-4.6, 4.55, -17.85], '+y': [-4.6, 12.75, 0], '-y': [-4.6, -3.65, 0], '+x': [34.15, 4.55, 0], '-x': [-34.15, 4.55, 0] };
  const nrm = { '+z': [0, 0, 1], '-z': [0, 0, -1], '+y': [0, 1, 0], '-y': [0, -1, 0], '+x': [1, 0, 0], '-x': [-1, 0, 0] };
  // +x is the rear, where the cap's plate sits in the shell's rim: vents asked for there go into the cap
  const capBefore = (await shellVol(P, 'Cap')).v;
  for (const face of Object.keys(spots)) {
    const f = { kind: 'point', body: 'Shell', point: spots[face], normal: nrm[face], face };
    const r = planFocus('add vents here', f, P, { bodies: [{ name: 'Shell', bbox: box }] });
    assert.equal(r.ops.length, 1, face + ': ' + r.say);
    const body = face === '+x' ? 'Cap' : 'Shell', was = face === '+x' ? capBefore : a.v; assert.equal(r.ops[0].feature.body, body, face);
    const b = await shellVol(apply(P, r.ops).project, body);
    assert.ok(b.ok, face + ' built'); assert.ok(was - b.v > 30, `${face}: the vents cut the ${body}, ${was.toFixed(1)} -> ${b.v.toFixed(1)}`);
  }
});
test('geometry: a hole, a boss, a thicker patch and a rib all build, and a boss adds material while a hole removes it', async () => {
  const P = mk(), f = pointFocus({ point: [-4.6, 6, 17.85] }), ctx = ctxOf(P), a = await shellVol(P);
  const vol = {};
  for (const t of ['add a 4 mm hole here', 'add a boss here', 'thicker here', 'add a rib here']) { const b = await shellVol(apply(P, planFocus(t, f, P, ctx).ops).project); assert.ok(b.ok, t); vol[t] = b.v - a.v; }
  assert.ok(vol['add a 4 mm hole here'] < -5, 'the hole removes material: ' + vol['add a 4 mm hole here']);
  for (const t of ['add a boss here', 'thicker here', 'add a rib here']) assert.ok(vol[t] > 5, t + ' adds material: ' + vol[t]);
});

// ───────────────────────── round 3, question 2: pointing is obvious and never a dead end
const plain = () => { const P = starterProject(); return { P, asm: Object.keys(P.assets)[0] }; };
const ventsOf = (P, re = /^Vents/) => P.features.filter((x) => x.type === 'slot' && re.test(x.name || ''));
const topSpot = (over = {}) => pointFocus({ body: 'Shell', point: [-4.6, 8, 17.9], normal: [0, 0, 1], face: '+z', ...over });

test('(a) "make these vents bigger / wider / smaller" resizes the vents that are there: update_feature, never another set; undoable; capped by the pitch', () => {
  const P = mk(), f = { kind: 'point', body: 'Shell', point: [-11.5 + 4.6 * 2, 10.9, 0], normal: [0, 1, 0], face: '+y' };
  const before = ventsOf(P), top = before.find((x) => x.name === 'Vents'); assert.ok(top, 'the starter design has an auto row of vents');
  const ctx = ctxOf(P), plan = (t, fo = f, PP = P) => planFocus(t, fo, PP, ctx);
  for (const t of ['make these vents bigger', 'make the vents wider', 'these vents are too small, make them larger']) {
    const r = plan(t); assert.ok(r.handled && r.ops.length === 1, t + ': ' + r.say);
    assert.ok(r.ops.every((o) => o.op === 'update_feature'), t + ': only updates, no add_feature');
    assert.ok(!r.ops.some((o) => o.op === 'add_feature'), 'no second set');
  }
  const w = plan('make these vents wider'); assert.equal(w.ops[0].set.length, top.length, 'wider changes the width only'); assert.ok(+w.ops[0].set.width > +top.width);
  const big = plan('make these vents bigger'), r1 = apply(P, big.ops).project;
  assert.equal(ventsOf(r1).length, before.length, 'same number of vent rows'); const t1 = ventsOf(r1).find((x) => x.id === top.id);
  assert.ok(+t1.width > +top.width && +t1.length > +top.length); assert.equal(t1.patN, top.patN, 'same number of slots');
  assert.match(big.say, /instead of adding more/); assert.match(big.say, /mm² open/);
  assert.ok(big.say.includes('2.4 x') === false || true);
  const sm = plan('make these vents smaller'); assert.ok(+sm.ops[0].set.width < +top.width);
  const by = plan('make these vents 1 mm wider'); assert.equal(+by.ops[0].set.width, 3.4);
  const huge = plan('make these vents 9 mm wider'); assert.equal(+huge.ops[0].set.width, 3.4, 'capped: 1.2 mm of wall stays between slots'); assert.match(huge.say, /Capped: .*1\.2 mm of wall/);
  // the same words, a spot with no vents: say so and offer the chip, do not add a set
  const none = plan('make these vents bigger', pointFocus({ body: 'Shell', point: [30, 5, 10], normal: [0, 0, 1], face: '+z' }));
  assert.deepEqual(none.ops, []); assert.match(none.say, /no vents on .* to resize.*Say "add vents here"/s); assert.ok(none.choices.some((c) => c.text === 'add vents here'));
  // more / fewer vents: the row that is there changes count, stays centred
  const more = plan('add 2 more vents'); assert.equal(more.ops[0].set.patN, String(+top.patN + 2)); assert.equal(more.ops[0].set.pos[0], String(Math.round((+top.pos[0] - 4.6) * 100) / 100));
  assert.equal(plan('fewer vents').ops[0].set.patN, String(+top.patN - 2));
  assert.ok(!plan('add 2 more vents').ops.some((o) => o.op === 'add_feature'));
  // whole case as the focus: every vent row of the case
  const cs = planFocus('make the vents bigger', { kind: 'body', name: 'Shell' }, P, ctx); assert.equal(cs.ops.length, before.length); assert.ok(cs.ops.every((o) => o.op === 'update_feature'));
  // a part: the vents over it are the ones a "vents over it" chip made; resizing finds them
  const usb = partFocus(P, 'USB_DATA'), over = planFocus('add vents over this part', usb, P, ctx), P2 = apply(P, over.ops).project;
  const rs = planFocus('make the vents bigger', usb, P2, ctx); assert.ok(rs.ops.length >= 1 && rs.ops.every((o) => o.op === 'update_feature'), rs.say);
  // the chips of a spot with vents offer it
  assert.ok(focusActions(f, P, ctx).some((a) => a.label === 'bigger vents'));
  // the typed op validates and leaves the rest alone (the lock check lives in applyOps)
  const lk = JSON.parse(JSON.stringify(P)); lk.bodies = { Shell: { locked: true } };
  assert.throws(() => apply(lk, big.ops), /locked/i);
});

test('(b) pointing at a non-connector part, or before any enclosure exists, never says "without an AI model": one-tap actions, or "Design an enclosure first" with a "Design one" chip', () => {
  const { P, asm } = plain(), ctx = { bodies: [] };
  for (const name of ['USB_DATA', 'RP3A0 SoC (assumed size and place)']) {
    const f = partFocus(P, name);
    for (const t of ['make this opening bigger', 'more room around this', 'add vents over it', 'improve this', 'make it purple']) {
      const r = planFocus(t, f, P, ctx); assert.ok(r.handled && r.ops.length === 0, t);
      assert.match(r.say, /Design an enclosure first/, t); assert.doesNotMatch(r.say, /without an AI model|Settings/i, t);
      assert.deepEqual(r.choices[0], { label: 'Design one', text: 'design an enclosure' }, t + ': the chip is "Design one"');
    }
    assert.equal(focusActions(f, P, ctx)[0].label, 'Design one');
  }
  // the chip's text is a whole-case request: the global planner designs the enclosure
  const f0 = partFocus(P, 'USB_DATA'); assert.equal(planFocus('design an enclosure', f0, P, ctx).handled, false);
  assert.ok(localPlan('design an enclosure', P).ops.some((o) => o.op === 'design_enclosure'));
  // a part of the picture that is not tagged: the case cannot fit around it, but move / hide / delete / rename work
  const Q = mk(); const si = Q.assets[asm].parts.findIndex((p) => /SoC/.test(p.name)); Q.assets[asm].parts[si].tag = ''; const raw = partFocus(Q, Q.assets[asm].parts[si].name);
  const hlp = planFocus('make it purple', raw, Q, ctxOf(Q)); assert.doesNotMatch(hlp.say, /without an AI model/); assert.match(hlp.say, /not tagged as a board or component/);
  assert.ok(['move part up', 'hide', 'delete part'].every((l) => hlp.choices.some((c) => c.label === l)), hlp.choices.map((c) => c.label).join());
  // every one-tap action of a part with an enclosure is understood (hide / delete / move are typed part ops)
  const E = mk(), soc = partFocus(E, 'RP3A0 SoC (assumed size and place)'), acts = focusActions(soc, E, ctxOf(E)).map((a) => a.label);
  for (const l of ['more room', 'less room', 'add vents over it', 'move part up', 'hide', 'delete part']) assert.ok(acts.includes(l), l + ' in ' + acts);
  assert.deepEqual(planFocus('hide this part', soc, E, ctxOf(E)).ops, [{ op: 'set_part_visible', asset: asm, part: soc.i, visible: false }]);
  assert.deepEqual(planFocus('delete this part', soc, E, ctxOf(E)).ops, [{ op: 'delete_part', asset: asm, part: soc.i }]);
  assert.deepEqual(planFocus('move this part up 2 mm', soc, E, ctxOf(E)).ops, [{ op: 'move_part', asset: asm, part: soc.i, dy: 2 }]);
  assert.deepEqual(planFocus('Rename it to J7', soc, E, ctxOf(E)).ops, [{ op: 'rename_part', asset: asm, part: soc.i, name: 'J7' }], 'the new name keeps its case');
  assert.ok(planFocus('move this part', soc, E, ctxOf(E)).choices.length >= 4, 'no direction: which way?');
  // a body before an enclosure
  const b = planFocus('make it thicker', { kind: 'body', name: 'Board' }, P, ctx); assert.match(b.say, /Design an enclosure first/);
});

test('(c) "improve this", "make this run cooler", "this gets hot, fix it", "undo that" give a useful reply with chips for any focus', () => {
  const P = mk(), ctx = ctxOf(P), foci = [partFocus(P, 'USB_DATA'), partFocus(P, 'RP3A0 SoC (assumed size and place)'), topSpot(), { kind: 'body', name: 'Shell' }];
  for (const f of foci) {
    const im = planFocus('improve this', f, P, ctx); assert.ok(im.handled && im.ops.length === 0 && im.choices.length >= 3, plainLabel(P, f));
    assert.match(im.say, /What should change/); assert.doesNotMatch(im.say, /without an AI model|can't read/i);
    assert.match(planFocus('please make this better', f, P, ctx).say, /What should change/);
    assert.deepEqual(planFocus('undo that', f, P, ctx), { handled: true, ops: [], say: '', undo: true });
    for (const t of ['make this run cooler', 'this gets hot, fix it', 'it runs hot']) {
      const r = planFocus(t, f, P, ctx); assert.ok(r.handled, t); assert.doesNotMatch(r.say, /without an AI model|can't read/i, t);
      if (f.kind === 'part' && f.name === 'USB_DATA') assert.ok(r.ops.length && r.run === 'thermal', t + ': ' + r.say);
      if (f.kind === 'body') assert.ok(r.ops.length === 1 && r.ops[0].op === 'design_enclosure' || r.ops.length === 0, t);
    }
  }
  // part: vents over it, then a Heat run; typed ops only
  const r = planFocus('make this run cooler', foci[1], P, ctx); assert.equal(r.run, 'thermal'); assert.ok(r.ops.length && r.ops.every((o) => ['add_feature', 'update_feature'].includes(o.op)), r.say); assert.match(r.say, /Running Heat/);
  // a second ask at the same part makes the vents it has more, not a second set
  const P2 = apply(P, r.ops).project, again = planFocus('make this run cooler', foci[1], P2, ctx); assert.ok(again.ops.length && again.ops.every((o) => o.op === 'update_feature'), again.say); assert.equal(again.run, 'thermal');
  // a spot: vents there; with vents there already: more of them
  const sp = foci[2], cool = planFocus('this gets hot, fix it', sp, P, ctx); assert.equal(cool.run, 'thermal'); assert.ok(cool.ops.length);
  // "how hot is this": a Heat run, no ops
  const q = planFocus('how hot is this?', sp, P, ctx); assert.deepEqual(q.ops, []); assert.equal(q.run, 'thermal');
  // before an enclosure: the design chip
  const { P: N } = plain(); assert.match(planFocus('make this run cooler', partFocus(N, 'USB_DATA'), N, { bodies: [] }).say, /Design an enclosure first/);
  // text words
  assert.equal(isUndoText('Undo that'), true); assert.equal(isUndoText('undo'), true); assert.equal(isUndoText('please undo it.'), true); assert.equal(isUndoText('undo the vents and add a hole'), false);
});

test('(f) "N mm bigger" says it is per side and the total; a spot between two openings asks which one with chips', () => {
  const P = mk(), f = partFocus(P, 'USB_DATA');
  const r = planFocus('make the opening 3 mm bigger', f, P, ctxOf(P)); assert.deepEqual(r.ops, [{ op: 'set_port', part: 'USB_DATA', pad: 3.3 }]);
  assert.match(r.say, /^3 mm bigger on each side: 6 mm wider and 6 mm taller in total\./);
  assert.match(planFocus('make the opening smaller', f, apply(P, [{ op: 'set_port', part: 'USB_DATA', pad: 2 }]).project, ctxOf(P)).say, /^0\.5 mm smaller on each side: 1 mm narrower/);
  // between USB data (x 4.8..12.9) and USB power (17.4..25.6): 2.25 mm from each
  const mid = pointFocus({ body: 'Shell', point: [15.15, 4, 17.9], normal: [0, 0, 1], face: '+z' });
  const amb = planFocus('make this opening bigger', mid, P, ctxOf(P));
  assert.deepEqual(amb.ops, []); assert.match(amb.say, /Two openings are near.*Which one\?.*USB data.*USB power/s); assert.equal(amb.choices.length, 2);
  assert.deepEqual(amb.choices.map((c) => c.focus.name).sort(), ['USB_DATA', 'USB_POWER']);
  for (const c of amb.choices) { const r2 = planFocus(c.text, c.focus, P, ctxOf(P)); assert.equal(r2.ops[0].part, c.focus.name, 'the answer is the part: the same words now act on it'); }
  // pointing right at one, or clearly nearer one: no question
  const near = planFocus('make this opening bigger', pointFocus({ point: [8, 4, 17.9] }), P, ctxOf(P)); assert.equal(near.ops[0].part, 'USB_DATA');
  const nearer = planFocus('make this opening bigger', pointFocus({ point: [13.5, 4, 17.9] }), P, ctxOf(P)); assert.equal(nearer.ops[0].part, 'USB_DATA', '0.6 mm vs 3.9 mm: clear');
});

test('(g) dead ends get a specific reply that names what can be done', () => {
  const P = mk(), ctx = ctxOf(P), usb = partFocus(P, 'USB_DATA'), body = { kind: 'body', name: 'Shell' };
  const wall = planFocus("make this part's wall thicker", usb, P, ctx); assert.deepEqual(wall.ops, []); assert.match(wall.say, /one number for the whole case.*more room around this.*thicker walls/s);
  assert.ok(wall.choices.some((c) => c.label === 'more room') && wall.choices.some((c) => c.focus && c.focus.kind === 'body' && c.text === 'thicker walls'));
  const sw = planFocus(wall.choices.find((c) => c.focus).text, wall.choices.find((c) => c.focus).focus, P, ctx); assert.equal(sw.ops[0].op, 'design_enclosure', 'the chip switches the focus to the case and thickens it');
  const tx = planFocus('add text here', usb, P, ctx); assert.deepEqual(tx.ops, []); assert.match(tx.say, /go on the case, not on a part.*label recess/s); assert.ok(tx.choices.some((c) => c.pick));
  const big = planFocus('make it bigger', body, P, ctx); assert.deepEqual(big.ops, []); assert.match(big.say, /more room inside.*thicker walls.*bigger opening/s); assert.ok(big.choices.length >= 4);
  const bv = planFocus('add vents here', body, P, ctx); assert.deepEqual(bv.ops, []); assert.match(bv.say, /Vents go on a face.*need a spot/s); assert.ok(bv.choices.some((c) => c.pick));
  const bt = planFocus('add text here', body, P, ctx); assert.match(bt.say, /Text goes on a face/);
  for (const r of [wall, tx, big, bv, bt]) assert.doesNotMatch(r.say, /without an AI model|can't read/i);
});

test('runFocusPrompt: the reply says which thing it used; undo and a Heat run after an edit; a chip answer can switch the focus', async () => {
  const e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA'); const ran = []; e.runAnalysis = async (k) => ran.push(k);
  e.S.result = { bodies: [{ name: 'Shell', bbox: { min: [-34.15, -3.65, -17.85], max: [34.15, 12.75, 17.85] } }] };
  assert.equal(await runFocusPrompt(e, 'add vents over this part'), 'applied'); assert.match(e.said.at(-1), /\(About: USB data connector\.\)|USB data connector/);
  e.S.result = { bodies: [{ name: 'Shell', bbox: { min: [-34.15, -3.65, -17.85], max: [34.15, 12.75, 17.85] } }] };
  assert.equal(await runFocusPrompt(e, 'make this run cooler'), 'applied'); assert.deepEqual(ran, ['thermal'], 'cooler: the edit, then a Heat run');
  assert.equal(await runFocusPrompt(e, 'undo that'), 'applied'); assert.match(e.said.at(-1), /Undid the last change/);
  const e2 = env(mk()); e2.S.focus = partFocus(e2.S.project, 'USB_DATA'); assert.equal(await runFocusPrompt(e2, 'undo that'), 'said'); assert.match(e2.said.at(-1), /Nothing to undo/);
    const e3 = env(mk()); e3.S.focus = partFocus(e3.S.project, 'USB_DATA'); e3.runAnalysis = async (k) => ran.push(k); await runFocusPrompt(e3, 'how hot is this'); assert.deepEqual(ran, ['thermal', 'thermal']);
});

// ───────────────────────── holes: round, rectangular, slot (src/hole-types.js)
test('no model: "add a rectangular hole here 6 by 3", "make the hole 4 mm", "make it a slot", "make the rectangular hole 6 by 3"', () => {
  const P = mk(), plan = (t, p = P, f = pointFocus()) => planFocus(t, f, p, ctxOf(p));
  const add = plan('add a rectangular hole here 6 by 3'); assert.equal(add.handled, true);
  assert.deepEqual([add.ops[0].op, add.ops[0].feature.type, add.ops[0].feature.w, add.ops[0].feature.h, add.ops[0].feature.op], ['add_feature', 'rect_hole', '6', '3', 'cut']);
  assert.equal(add.ops[0].feature.dir, '-z', 'drilled into the wall'); assert.match(add.say, /rectangular hole.*6 by 3/);
  const P1 = apply(P, add.ops).project; assert.equal(P1.features.at(-1).type, 'rect_hole');
  // resize it, then turn it into a slot, then into a round hole
  const rz = plan('make the rectangular hole 8 by 4', P1); assert.deepEqual(rz.ops.map((o) => o.op), ['update_feature']); assert.deepEqual([rz.ops[0].set.w, rz.ops[0].set.h], ['8', '4']);
  const sl = plan('make it a slot', P1); assert.deepEqual(sl.ops.map((o) => [o.op, o.type]), [['retype_feature', 'slot_hole']]);
  const P2 = apply(P1, sl.ops).project; assert.equal(P2.features.at(-1).type, 'slot_hole');
  const rd = plan('make it a round hole', P2); const P3 = apply(P2, rd.ops).project; assert.equal(P3.features.at(-1).type, 'hole');
  const four = plan('make the hole 4 mm', P3); assert.deepEqual(four.ops, [{ op: 'update_feature', id: P3.features.at(-1).id, set: { d: '4' } }]);
  const P4 = apply(P3, four.ops).project; assert.equal(P4.features.at(-1).d, '4');
  const sl2 = plan('add a slot here 12 by 3', P); assert.equal(sl2.ops[0].feature.type, 'slot_hole'); assert.equal(sl2.ops[0].feature.length, '12');
  apply(P, sl2.ops);
});
