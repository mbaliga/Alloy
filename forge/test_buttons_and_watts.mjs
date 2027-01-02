// What a sentence says about the parts of a board: button caps over the switches that are named, all of them or the one that is pointed at; whose the watts are, with the sum; the room, the vents and the openings of one
// part; and the sizes of a case, in one order everywhere.   node --test test_buttons_and_watts.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { registerLibraries } from '../packages/core/src/part-types.js';
import { wrapSentence } from '../packages/core/src/device.js';
import { originalCase } from '../packages/core/src/assembly-design.js';
import { projectFromParts } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';
import { localPlan } from './src/local-prompt.js';
import { planFocus, plainLabel } from './src/local-focus.js';
import { plainRow, wayOut } from './src/focus-run.js';
import { sizeFacts } from './src/report-facts.js';

const MAN = JSON.parse(fs.readFileSync(new URL('./examples/ext/component-library/alloy-extension.json', import.meta.url), 'utf8')); registerLibraries(MAN.id, MAN.contributes.libraries);
const PARTS = [['BOARD', [-35, 35, -22, 22, 0, 1.6]], ['J1', [-14.47, -5.53, -22.5, -15.15, 1.6, 4.86]], ['SW1', [-27, -21, 8, 14, 1.6, 5.9]], ['SW2', [-12, -6, 8, 14, 1.6, 5.9]], ['T1', [12, 26, -6, 8, 1.6, 9]], ['K1', [-28, -20, -8, 0, 1.6, 7]], ['K2', [-14, -6, -8, 0, 1.6, 7]]];
const K = standInSession(), CASE = applyOps(projectFromParts(PARTS, 'two switches', 'a1'), [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project, { bodies } = await K.build(CASE);
const say = (t, P = CASE, on = null) => { const r = on ? planFocus(t, { kind: 'part', asset: 'a1', i: P.assets.a1.parts.findIndex((p) => p.name === on), name: on, tag: 'component', label: on }, P, { bodies }) : localPlan(t, P, { bodies }); return { r, say: r.say.replace(' (Read by rules: no AI model was used.)', ''), P: r.ops.length ? applyOps(P, r.ops, { actor: 'user' }).project : P }; };
const caps = (P) => P.features.filter((f) => f.type === 'button_cap').map((f) => f.part), watts = (P) => Object.fromEntries((P.analysis.conditions.heat || []).filter((h) => h.power_W > 0).map((h) => [h.target.pcb, h.power_W]));

test('a button goes over every switch that is named, all of them, or the one that is pointed at', () => {
  for (const t of ['add a button for SW1 and SW2', 'add buttons for SW1, SW2', 'add buttons', 'add buttons for all switches', 'add buttons for both switches', 'put button caps on the switches']) { const a = say(t); assert.deepEqual(caps(a.P).sort(), ['SW1', 'SW2'], `${t}: ${a.say}`); assert.match(a.say, /^Added button caps over SW1 and SW2\./, t); }
  for (const t of ['button for SW2', 'add a button over SW2', 'add a button cap on SW2']) assert.deepEqual(caps(say(t).P), ['SW2'], t);
  for (const t of ['add a button', 'button', 'add a button here', 'add a button cap', 'make it a button']) assert.deepEqual(caps(say(t, CASE, 'SW2').P), ['SW2'], `pointing at SW2: ${t}`);
  const which = say('add a button'); assert.deepEqual(which.r.ops, []); assert.match(which.say, /which switch\?/);
});
test('what could not be made is said by name, once, and the rest is made', () => {
  const one = say('button for SW1').P, two = say('add a button for SW1 and SW2', one); assert.deepEqual(caps(two.P), ['SW1', 'SW2']); assert.match(two.say, /^Added a button cap over SW2 .*Not done: "SW1" already has a button cap/);
  const again = say('add buttons for both switches', two.P); assert.deepEqual(again.r.ops, []); assert.match(again.say, /SW1 and SW2 have their button caps already\. Remove one to make it again\./);
  const lost = say('add a button for SW1 and SW9'); assert.deepEqual(caps(lost.P), ['SW1']); assert.match(lost.say, /Not done: No part is called "SW9"\./);
});
test('a colour said of the button colours the cap and not the case', () => {
  const P = say('add buttons').P, a = say('make the button red', P); assert.deepEqual(a.r.ops.map((o) => [o.op, o.body]).sort(), [['set_body_color', 'Button SW1'], ['set_body_color', 'Button SW2']], a.say);
  const b = say('add a red button for SW1'); assert.deepEqual(b.r.ops.map((o) => [o.op, o.part || o.body]), [['add_button', 'SW1'], ['set_body_color', 'Button SW1']]); assert.match(b.say, /It is red\./);
});

test('the watts of a part come off the whole, a power said of each is given to each, and the sum is said', () => {
  const list = [['the board uses 5 W, 3 W of that in T1', { BOARD: 2, T1: 3 }, /5 W in all: 2 W on the board, 3 W in T1/], ['5 W in total, of which 3 W in T1', { BOARD: 2, T1: 3 }, /5 W in all/], ['K1 and K2 use 0.5 W each and the board 1 W', { K1: 0.5, K2: 0.5, BOARD: 1 }, /2 W in all: 0\.5 W in K1, 0\.5 W in K2, 1 W on the board/],
    ['K1, K2 and T1 draw 1 W each', { K1: 1, K2: 1, T1: 1 }, /3 W in all/], ['T1 gets hot, 3 W', { T1: 3 }, /3 W of heat in T1/], ['the board uses 2 W', { BOARD: 2 }, /^(?!.*in all)/]];
  for (const [t, want, words] of list) { const a = say(t); assert.deepEqual(watts(a.P), want, `${t}: ${a.say}`); assert.match(a.say, words, t); }
  const over = say('3 W in total, 5 W of it in T1'); assert.deepEqual(over.r.ops, []); assert.match(over.say, /T1 would draw 5 W, which is more than the 3 W in all/);
});

test('vents said over a part go over that part, also beside another wish and where vents are already', () => {
  const t1 = CASE.pcb.components.find((c) => c.name === 'T1').box, a = say('add vents over T1'), f = a.P.features.filter((x) => /^Vents here/.test(x.name)); assert.equal(f.length, 1, a.say);
  const mid = +f[0].pos[0] + (+f[0].patN - 1) * +f[0].patD[0] / 2; assert.ok(Math.abs(mid - (t1[0] + t1[1]) / 2) < 3, `${mid} is over ${t1}`);
  const b = say('add vents over K1 and make it 2 mm taller'); assert.ok(b.P.features.some((x) => /^Vents here/.test(x.name)), b.say); assert.match(b.say, /2 mm|mm high/);
});
test('growing one side alone is refused in every wording, with what can be done; both sides is done', () => {
  for (const t of ['5 mm longer on the left', 'make it 5 mm longer on the left', 'extend the case 20 mm to the right', 'make it 20 mm wider towards the right']) { const a = say(t); assert.deepEqual(a.r.ops, [], t); assert.match(a.say, /grows the same on both sides.*Say "\d+ mm wider" for both sides/, t); }
  assert.ok(say('5 mm wider on both sides').r.ops.length);
});
test('"deeper" alone is asked about, on a case and on a box, and each answer does what it says', () => {
  const r = localPlan('box 120 x 80 x 40 mm', emptyProject(), { bodies: [] }), box = applyOps(r.start || emptyProject(), r.ops, { actor: 'user' }).project;
  for (const P of [CASE, box]) for (const t of ['10 mm deeper', 'make it deeper by 10 mm', 'make it 10 mm deeper']) { const a = localPlan(t, P, { bodies: [] }); assert.deepEqual(a.ops, [], t); assert.match(a.say, /Is that 10 mm in height, or front to back\?/, t); assert.equal(a.choices.length, 2); for (const c of a.choices) assert.ok(localPlan(c.text, P, { bodies: P === CASE ? bodies : [] }).ops.length, c.text); }
});
test('the room and the opening of a part that is pointed at', () => {
  const room = say('leave 2 mm more room around it', CASE, 'J1'); assert.deepEqual(room.r.ops.map((o) => [o.op, o.part, o.mm]), [['set_part_clearance', 'J1', 2]], room.say);
  const shut = say('close it', CASE, 'J1'), open = say('open it again', shut.P, 'J1'); assert.ok(open.r.ops.some((o) => o.op === 'set_port' && o.reset), open.say);
});
test('a question about what is near the wall is not answered with how thick the wall is', () => { for (const t of ['which parts are closest to the wall', 'what part is nearest to the wall?']) { const a = say(t); assert.deepEqual(a.r.ops, []); assert.match(a.say, /Check panel/, t); assert.doesNotMatch(a.say, /thick/, t); } });
test('inches with a fraction, as a ruler is read', () => {
  for (const [t, v] of [['box 4 1/2 x 3 x 2 inches', [114.3, 76.2, 50.8]], ['box 4 1/2" x 3" x 1 1/4"', [114.3, 76.2, 31.75]], ['box 4.5" x 3" x 2"', [114.3, 76.2, 50.8]]]) assert.match(localPlan(t, emptyProject(), { bodies: [] }).say, new RegExp(v.join(' × ').replace(/\./g, '\\.')), t);
});

test('a case is measured length, width, height in the reply, in the report and against the case it came in', () => {
  const P = projectFromParts([...PARTS, ['CASE', [-40, 40, -27, 27, -4, 14]]], 'in a case', 'a1'); for (const p of P.assets.a1.parts) p.tag = { CASE: 'case', BOARD: 'board' }[p.name] || 'component';
  const Q = applyOps(P, [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project, [l, h, w] = originalCase(Q.assets.a1).envelope_mm; assert.ok(h < w && w < l, `${l} ${h} ${w}: the lowest side is the height`);
  assert.match(wrapSentence(Q, [90, 20, 60]), new RegExp(`90\\.0 x 60\\.0 x 20\\.0 mm against the old case ${[l, w, h].map((v) => v.toFixed(1)).join(' x ').replace(/\./g, '\\.')}`));
  const f = sizeFacts({ project: Q, result: { bodies: [{ name: 'Shell', volume: 1000, bbox: { min: [0, 0, 0], max: [90, 20, 60] } }] } }, null); assert.deepEqual(f.envelope_mm, [90, 60, 20]); assert.deepEqual(f.bodies[0].size_mm, [90, 60, 20]); assert.deepEqual(f.original.envelope_mm, [l, w, h]);
});
test('only connectors are called connectors', () => {
  const P = projectFromParts([['BOARD', [-35, 35, -22, 22, 0, 1.6]], ['J1', [-14.47, -5.53, -22.5, -15.15, 1.6, 4.86]], ['SW1', [29, 35.6, 8, 14, 1.6, 5.9]]], 'edge', 'a1'), Q = applyOps(P, [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project;
  const label = (n) => plainLabel(Q, { kind: 'part', asset: 'a1', i: Q.assets.a1.parts.findIndex((p) => p.name === n), name: n }); assert.ok(Q.pcb.components.some((c) => c.name === 'SW1' && c.opening), 'the switch has an opening'); assert.equal(label('J1'), 'J1 connector'); assert.equal(label('SW1'), 'SW1');
});
test('steps that do not build are counted as such, and a part in the way of the board is not answered with more room', () => {
  const row = (n) => plainRow({ label: 'No failing features', detail: 'no', items: Array(n).fill('x'), pass: false }); assert.match(row(1), /^one step did not build: /); assert.match(row(2), /^2 steps did not build: /);
  assert.equal(wayOut(['the wall is thin'], ' Undo, or ask for more room around the board.'), ' Undo, or ask for more room around the board.'); assert.doesNotMatch(wayOut(['Light pipe D1 is in the way of K1 when the board slides in. A case in two halves closes over it: say "two halves with screws"'], ' Undo, or ask for more room around the board.'), /more room/);
});
