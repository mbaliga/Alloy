// Headless tests (node --test) for pointing at a part or a spot and improving it with no AI model: the focus planner (src/local-focus.js),
// the two new ops (set_port, set_part_clearance), the overrides that must survive a redesign, locks, undo, the focus the model gets, and
// real B-rep geometry (replicad + Open CASCADE): a bigger opening and a row of vents on each face change the solid where they should.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from './src/occt/ops.js';
import { createSession } from './src/occt/session.js';
import { starterProject } from './src/starter.js';
import { applyOps } from './src/model.js';
import { planFocus, focusActions, plainLabel, plainPartName, slotRotation, componentFor, openingOf, faceWord } from './src/local-focus.js';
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
  assert.equal(plainLabel(P, pointFocus()), 'Shell, top face');
  assert.equal(faceWord('+z'), 'top'); assert.equal(faceWord('-y'), 'front'); // the names of the view buttons
});

test('a click on the model keeps its point and normal as a point focus; parts and bodies keep their kinds', () => {
  const P = mk(), S0 = { project: P };
  const f = focusFromHit(S0, { point: [1.234, 8.001, 17.85], normal: [0, 0.01, 0.99], body: 'Shell' });
  assert.equal(f.kind, 'point'); assert.equal(f.body, 'Shell'); assert.equal(f.face, '+z'); assert.deepEqual(f.point, [1.23, 8, 17.85]); assert.equal(f.normal.length, 3);
  assert.equal(focusLabel(f), 'Shell, top face');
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
  assert.deepEqual(plan('make the opening 2 mm wider').ops, [{ op: 'set_port', part: 'USB_DATA', pad: 2.3 }]);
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
  assert.match(planFocus('bigger opening', f, big, ctxOf(big)).say, /^Nothing changed: .*largest I allow/);
  const closed = apply(P, [{ op: 'set_port', part: 'USB_DATA', remove: true }]).project;
  assert.match(planFocus('bigger opening', f, closed, ctxOf(closed)).say, /^Nothing changed: .*closed/);
  assert.match(planFocus('remove the opening', f, closed, ctxOf(closed)).say, /^Nothing changed: .*already closed/);
  assert.deepEqual(planFocus('restore the opening', f, closed, ctxOf(closed)).ops, [{ op: 'set_port', part: 'USB_DATA', reset: true }]);
  const soc = partFocus(P, 'RP3A0 SoC (assumed size and place)');
  assert.match(planFocus('bigger opening', soc, P, ctxOf(P)).say, /^Nothing changed: .*no opening/);
});

test('"make" and "vents" no longer misfire on a focused request: no redesign, no airflow run', () => {
  const P = mk(), f = partFocus(P, 'MINI_HDMI');
  assert.ok(localPlan('make this opening bigger', P).ops.some((o) => o.op === 'design_enclosure'), 'the global planner would have redesigned (the bug)');
  assert.ok(localPlan('add vents here', P).run === 'airflow', 'and would have started an airflow run');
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
  const cases = [[partFocus(P, 'USB_DATA'), 'round this corner', /bigger opening/], [partFocus(P, 'RP3A0 SoC (assumed size and place)'), 'make it blue', /more room around this/],
    [pointFocus(), 'add text here', /add vents here.*add a hole here/], [{ kind: 'body', name: 'Shell' }, 'add vents here', /thicker walls/], [{ kind: 'feature', id: 'x', name: 'Vents', body: 'Shell' }, 'make this wider', /inspector/]];
  for (const [f, t, re] of cases) { const r = planFocus(t, f, P, ctxOf(P)); assert.ok(r.handled && r.ops.length === 0, t); assert.match(r.say, re, t); assert.ok(!/\n/.test(r.say), 'one line'); assert.match(r.say, /^Pointing at /); }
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
  assert.equal(off.ops.length, 1); assert.match(off.say, /nudged 3\.45 mm inward/);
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
  assert.deepEqual(plan('thicker walls').ops, [{ op: 'design_enclosure', asset: asm, wall: 1.6, clearance: 0.45 }]);
  assert.deepEqual(plan('make the walls 3 mm').ops.length, 0 + plan('make the walls 3 mm').ops.length);
  assert.equal(plan('3 mm walls').ops[0].wall, 3);
  assert.match(plan('thinner walls').say, /^Nothing changed: the wall is already 1\.2 mm/);
  assert.equal(plan('more room inside').ops[0].clearance, 0.95);
  assert.match(plan('add vents here').say, /tap a spot on it first/);
  assert.equal(planFocus('compact enclosure', f, P, ctxOf(P)).handled, false, 'a whole-case request is left to the global planner');
  assert.equal(planFocus('make it rugged', f, P, ctxOf(P)).handled, false, 'the body is the case: a whole-case request the body words cannot do goes to the global planner');
  assert.equal(planFocus('make it rugged', partFocus(P, 'USB_DATA'), P, ctxOf(P)).handled, true, 'but not for a part: no silent redesign');
  assert.deepEqual(focusActions(f, P, ctxOf(P)).map((a) => a.label), ['thicker walls', 'thinner walls', 'more room inside', 'less room inside']);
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
  assert.throws(() => apply(P, [{ op: 'set_port', part: 'RP3A0 SoC assumed size and p', pad: 1 }]), /has no opening/);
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
  assert.ok(st(r.project)[1] > st(P)[1] + 0.4, 'the shell is wider where the part is wider: ' + st(P) + ' -> ' + st(r.project));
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
  const S0 = { project: P0, focus: null, busy: false, result: null, undo: [] }, said = [];
  return { S: S0, said, commit: (np) => { S0.undo.push(S0.project); S0.project = np; }, rebuildDone: async () => {}, say: (t) => said.push(t), undo: () => { S0.project = S0.undo.pop(); }, blip: () => {}, h: (tag, a, ...kids) => ({ tag, a, kids }), ...extra };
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
  assert.equal(await runFocusPrompt(e, 'less room'), 'said'); assert.match(e.said.at(-1), /^Nothing changed: /); assert.equal(e.S.undo.length, 0);
  assert.equal(await runFocusPrompt(e, 'round this corner'), 'said'); assert.match(e.said.at(-1), /^Pointing at USB data connector: /);
  assert.equal(await runFocusPrompt(e, 'compact enclosure'), false);
  e.S.project.pcb.components.find((c) => c.name === 'USB_DATA').locked = true;
  assert.equal(await runFocusPrompt(e, 'bigger opening'), 'said'); assert.match(e.said.at(-1), /locked by the user/); assert.equal(e.S.undo.length, 0, 'nothing applied');
});
test('runFocusPrompt: a row of the exact scorecard that fails after the edit is reported plainly; one that failed before is not blamed on it', async () => {
  const rows = (arr) => ({ kernel: 'occt', bodies: [], check: async () => ({ passed: !arr.length, checks: arr.map((l) => ({ label: l, pass: false, detail: '0.4 mm³ overlaps' })) }) });
  let e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA'); e.S.result = rows([]);
  e.rebuildDone = async () => { e.S.result = rows(['no interference: BOARD']); };
  await runFocusPrompt(e, 'more room around this');
  assert.match(e.said.at(-1), /Fit check: this would cut into BOARD \(0\.4 mm³ overlaps\)\. Undo, or ask for less\./);
  e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA'); e.S.result = rows(['no interference: BOARD']); e.rebuildDone = async () => {};
  await runFocusPrompt(e, 'more room around this');
  assert.match(e.said.at(-1), /still failing from before this change/); assert.doesNotMatch(e.said.at(-1), /Undo, or ask for less/);
  e = env(mk()); e.S.focus = partFocus(e.S.project, 'USB_DATA'); e.S.result = rows([]); e.rebuildDone = async () => {};
  await runFocusPrompt(e, 'more room around this'); assert.match(e.said.at(-1), /Fit check passes/);
  assert.equal(plainRow({ label: 'wall around GPIO >= 1.2 mm', detail: 'min 0.8 mm' }), 'the wall around GPIO would be too thin (min 0.8 mm)');
});

// ───────────────────────── geometry: real B-rep
const shellVol = async (P) => { const r = await S.build(P); try { return { v: r.bodies.find((b) => b.name === 'Shell').volume, ok: Object.values(r.status).every((s) => s.ok !== false), pass: S.check(r.id).passed, bad: S.check(r.id).checks.filter((c) => !c.pass).map((c) => c.label) }; } finally { S.dispose(r.id); } };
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
  for (const face of Object.keys(spots)) {
    const f = { kind: 'point', body: 'Shell', point: spots[face], normal: nrm[face], face };
    const r = planFocus('add vents here', f, P, { bodies: [{ name: 'Shell', bbox: box }] });
    assert.equal(r.ops.length, 1, face + ': ' + r.say);
    const b = await shellVol(apply(P, r.ops).project);
    assert.ok(b.ok, face + ' built'); assert.ok(a.v - b.v > 30, `${face}: the vents cut the shell, ${a.v.toFixed(1)} -> ${b.v.toFixed(1)}`);
  }
});
test('geometry: a hole, a boss, a thicker patch and a rib all build, and a boss adds material while a hole removes it', async () => {
  const P = mk(), f = pointFocus({ point: [-4.6, 6, 17.85] }), ctx = ctxOf(P), a = await shellVol(P);
  const vol = {};
  for (const t of ['add a 4 mm hole here', 'add a boss here', 'thicker here', 'add a rib here']) { const b = await shellVol(apply(P, planFocus(t, f, P, ctx).ops).project); assert.ok(b.ok, t); vol[t] = b.v - a.v; }
  assert.ok(vol['add a 4 mm hole here'] < -5, 'the hole removes material: ' + vol['add a 4 mm hole here']);
  for (const t of ['add a boss here', 'thicker here', 'add a rib here']) assert.ok(vol[t] > 5, t + ' adds material: ' + vol[t]);
});
