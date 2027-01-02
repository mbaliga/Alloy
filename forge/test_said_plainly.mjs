// What is asked in other words gets the same answer, what was not done is said on the card, and every part is named in words: heat, looser and tighter, back to the natural size, inches, a box for a board
// that is not known, sharp corners, lettering, the Pi Zero asked for in a project without a board, notes and hints. Headless, with the stand-in kernel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps, defaultFeature, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { compactState } from '../packages/core/src/compact.js';
import { checkLabel, detailLabel, partsInWords } from '../packages/core/src/labels.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { asNote, splitReply } from './src/reply-card.js';
import { plainRow } from './src/focus-run.js';
import { hintText } from './src/ux.js';
import { standInSession } from './tools/standin/kernel.mjs';

const K = standInSession(), run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, ask = (P, q) => { const r = localPlan(q, P, { bodies: [] }); return { r, Q: r.ops.length ? run(P, r.ops) : P }; };
const size = async (P) => { const b = await K.build(P); try { return [0, 1, 2].map((k) => +(Math.max(...b.bodies.map((x) => x.bbox.max[k])) - Math.min(...b.bodies.map((x) => x.bbox.min[k]))).toFixed(1)); } finally { K.dispose(b.id); } };
const CASE = ask(starterProject(), 'design a case').Q;

test('the heat has one answer, however it is asked, on a case and on a plain box', () => {
  for (const P of [CASE, wizardProject({ name: 'Box' })]) { const hot = localPlan('it is too hot', P).say; assert.match(hot, /run the heat analysis/); for (const q of ['make it cooler', 'cool it down', 'keep the board cooler', 'make the case a bit cooler']) assert.equal(localPlan(q, P).say, hot, q); }
});
test('an opening that cannot be as large as asked says so among what was not done', () => {
  for (const line of ['HDMI opening: 19.2 mm wide is the most I allow for this plug, not 50 mm.', 'No screw fits here.']) { const s = splitReply(`Changed the opening. ${line} (Read by rules: no AI model was used.)`, 260, 'done'); assert.match(s.unused, new RegExp(line.slice(0, 20).replace(/[.]/g, '\\.'))); }
  const { r } = ask(CASE, 'make the HDMI opening 50 mm wide'); assert.match(splitReply(r.say, 260, 'done').unused || '', /is the most I allow/);
});
test('"redesign" keeps what was set and says so; "start again" and "normal size" let it go', async () => {
  const was = await size(CASE); let P = CASE; for (const q of ['make it 90 mm long', 'make it 50 mm high']) P = ask(P, q).Q; assert.notDeepEqual(await size(P), was);
P = ask(P, 'no vents').Q; const re = ask(P, 'redesign'); assert.match(re.r.say, /\(with what you set\)\. Kept: the case 90 mm long and 50 mm high/); assert.deepEqual(await size(re.Q), await size(P));
  const again = ask(P, 'start again'); assert.match(again.r.say, /from the start, its size, openings and screws as they come/); assert.deepEqual(await size(again.Q), was); assert.equal(compactState(again.Q).level, 0);
  for (const q of ['normal size', 'back to the natural size']) { const n = ask(P, q); assert.ok(n.r.ops.length, q); assert.deepEqual(await size(n.Q), was, q); }
});
test('looser and tighter are heard in every wording, and mean the same step', () => {
  const room = (q, P = CASE) => compactState(ask(P, q).Q).clearance, one = room('it is too tight'); assert.ok(one > compactState(CASE).clearance); for (const q of ['make it bigger', 'loosen the fit', 'make it less tight', 'give the board more room', 'looser']) assert.equal(room(q), one, q);
});
test('with inches picked, the size before a change and the check have their unit', () => {
  const P = structuredClone(CASE); P.settings.units = { len: 'in', dec: 2 }; const r = ask(P, 'make it 4 long').r; assert.match(r.say, /the case is 4\.00 in long \(was 2\.71 in\)\. Micro SD socket is now 1\.37 in inside/); assert.doesNotMatch(r.say, / mm\b/); assert.match(ask(CASE, 'make it 90 mm long').r.say, /\(was [\d.]+ mm\)/);
});
test('a box for a board that is not known is made at its size, and the card says what it lacks', async () => {
  for (const [q, want] of [['ESP32 box 60 x 40 x 20 mm', [60, 40, 20]], ['box 100 x 60 x 30 mm for arduino uno', [100, 60, 30]], ['box 0.1 m x 0.06 m x 0.03 m', [100, 60, 30]], ['case 86mm x 54mm x 12mm', [86, 54, 12]]]) {
    const r = localPlan(q, emptyProject()), P = r.start; assert.ok(P, q); assert.deepEqual((await size(run(P, [{ op: 'set_param', name: 'lidGap', expr: '0' }]))).sort((a, b) => b - a), [...want].sort((a, b) => b - a), q); if (/esp32|uno/i.test(q)) assert.match(r.say, /Forge has no file for that board, so the box has no openings or posts for it/, q); }
});
test('"design a pi zero enclosure" on a project without a board offers a new project with it', () => {
  const box = wizardProject({ name: 'Box' }), stl = emptyProject(); stl.features.push(defaultFeature('box', { body: 'Part', size: ['30', '20', '10'] }));
  for (const P of [box, stl]) { const r = localPlan('design a pi zero enclosure', P); assert.deepEqual(r.ops, []); assert.deepEqual(r.choices.map((c) => [c.act, c.label]), [['newpi', 'New project with the Pi Zero']]); }
  const main = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'); assert.match(main, /\bnewpi: async \(\) => \{ await newProject\(\); if \(isEmptyProject\(S\.project\)\) asker\.send\('design a pi zero enclosure'\)/, 'the page has that way');
});
test('sharp corners stay sharp, and lettering is changed as lettering', () => {
  const box = wizardProject({ name: 'Box', cornerR: 0 }); const corner = (P) => +P.params.find((p) => p.name === 'cornerR').expr; for (const P of [box, wizardProject({ name: 'Box' })]) assert.equal(corner(ask(P, 'make the corners sharp').Q), 0);
  for (const base of [wizardProject({ name: 'Box' }), CASE]) {
    const none = localPlan('make the text say BOX', base); assert.deepEqual(none.ops, []); assert.match(none.say, /There is no text on it yet/);
    const P = structuredClone(base); P.features.push(defaultFeature('text', { body: 'Lid', text: 'ON', size: '5' })); const t = ask(P, 'make the text say BOX'), text = (Q) => Q.features.find((f) => f.type === 'text'); assert.equal(text(t.Q).text, 'BOX'); assert.match(t.r.say, /The text says "BOX" now \(was "ON"\)/);
    assert.equal(Number(text(ask(P, 'make the text bigger').Q).size) > 5, true); assert.equal(text(ask(P, 'make the letters 8 mm high').Q).size, '8');
  }
});
test('advice says the size that was asked for, and of two sizes none is lost', () => {
  assert.match(ask(CASE, 'make the standoffs 8 mm tall').r.say, /"add a boss here, 8 mm tall"/); const box = wizardProject({ name: 'Box' });
  const both = ask(box, 'make the base 2 mm thick and the lid 3 mm'); assert.match(both.r.say, /the floor is 2 mm thick already, the lid is 3 mm thick \(was 2 mm\)/); assert.equal(both.Q.params.find((p) => p.name === 'lidT').expr, '3');
});
test('parts are named in words wherever a person reads, and a note ends with a full stop', () => {
  assert.equal(asNote('MICRO_SD_SOCKET sits 2 mm inside the case'), 'Micro SD socket sits 2 mm inside the case.'); assert.equal(asNote('Is it on?'), 'Is it on?'); assert.equal(partsInWords('BOARD: covered by CAMERA_CONNECTOR'), 'board: covered by Camera connector'); assert.equal(partsInWords('say "open MINI_HDMI on the left"'), 'say "open MINI_HDMI on the left"', 'what is there to be typed stays');
  assert.equal(checkLabel('no interference: MICRO_SD_SOCKET'), 'no interference: Micro SD socket'); assert.match(detailLabel('blocked by J_5_PLUG'), /^blocked by J 5 plug/i); assert.doesNotMatch(plainRow({ label: 'every part that sticks out of the case has an opening', detail: 'behind another part: POWER_LED -z behind PIN_HEADER', pass: false }), /[A-Z]_[A-Z]/);
  const ui = fs.readFileSync(new URL('./src/export-ui.js', import.meta.url), 'utf8'); assert.match(ui, /plan\.warnings\.join\('\. '\)\.replace\(\/\\\.\$\/, ''\)\}\.`/, 'the warnings of the print plate end before the next sentence');
});
test('a hint for the Ask line that does not fit gives way to a short one, never to half of one', () => {
  const m = (t) => t.length * 8, full = 'Tap a part, or say what to change, for example "make it smaller"'; assert.equal(hintText(full, 'Say a change…', 900, m), full); assert.equal(hintText(full, 'Say a change…', 150, m), 'Say a change…'); assert.match(hintText(full, '', 150, m), /^Tap a part/); assert.ok(m(hintText(full, 'Say a change…', 60, m)) <= 60);
  const src = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'); assert.deepEqual([...src.matchAll(/'((?:Say|Design) a [a-z]+…)'/g)].map((x) => x[1]), ['Design a case…', 'Say a change…']);
});
