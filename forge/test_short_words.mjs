// The commonest short sentences are read, and the card says what was done in the person's own words and units: corners, floor, lid, letters, counts, inches, what a box is for, what an imported model cannot have.
//   node --test test_short_words.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { applyOps, emptyProject, defaultFeature } from '../packages/core/src/model.js'; import { build } from '../packages/kernel/src/kernel.js'; import { importFile, toSTL } from '../packages/core/src/io.js'; import { caseScrews } from '../packages/core/src/clamshell-design.js';
import { localPlan } from './src/local-prompt.js'; import { plainRow } from './src/focus-run.js'; import { stationsForAI } from '../packages/core/src/enclosure-stations.js'; import { starterProject } from './src/starter.js'; import { inPickedUnit, sayInUnit } from './src/wish-words.js'; import { letterSize } from './src/meaning-words.js'; import { splitReply } from './src/reply-card.js'; import { wordPage, wasm } from './tools/word-page.mjs';

const CASE = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, box = async (t = 'box 100 x 60 x 30 mm') => { const p = await wordPage(); p.made = await p.say(t); return p; };
const param = (p, n) => +p.S.project.params.find((x) => x.name === n).expr, radius = (p) => Math.max(...stationsForAI(p.S.project).stations.map((s) => s.radius_top_mm)), last = (p) => p.S.project.features.at(-1);

test('corners: "make the corners 4 mm", "5 mm corners", "bigger corners", "smaller corners", on a box and on a case', async () => {
  const p = await box(); for (const [t, r] of [['make the corners 4 mm', 4], ['5 mm corners', 5], ['bigger corners', 6], ['make the corners smaller', 3], ['2 mm walls and 4 mm corners', 4]]) { await p.say(t); assert.equal(param(p, 'cornerR'), r, t); }
  const q = await wordPage(CASE); for (const [t, r] of [['make the corners 4 mm', 4], ['5 mm corners', 5]]) { await q.say(t); assert.equal(radius(q), r, t); } const r0 = radius(q); await q.say('bigger corners'); assert.ok(radius(q) > r0); await q.say('smaller corners'); assert.ok(radius(q) < r0);
  assert.match((await p.say('5 mm holes in the corners')).text, /where you point/, 'holes in the corners are no corners');
});
test('floor, lid and walls of a box: set in the short form, lighter and thinner by a step, and how thick they are is answered', async () => {
  const p = await box(); await p.say('make the floor 3 mm'); assert.equal(param(p, 'floorT'), 3); await p.say('set the lid to 2.5 mm'); assert.equal(param(p, 'lidT'), 2.5);
  for (const [t, re] of [['how thick are the walls', /^The walls are 2 mm thick\.$/], ['how thick is the lid', /^The lid is 2\.5 mm thick\.$/], ['how thick is the floor', /^The floor is 3 mm thick\.$/]]) assert.match((await p.say(t)).summary, re, t);
  await p.say('make it lighter'); assert.equal(param(p, 'wall'), 1.6); await p.say('thinner walls'); assert.equal(param(p, 'wall'), 1.2); assert.match((await p.say('thinner walls')).text, /thinnest that prints well is 1\.2 mm/); assert.equal(param(p, 'wall'), 1.2); assert.match((await p.say('raise the lid 5 mm')).text, /choose Move/); assert.equal(param(p, 'lidT'), 2.5);
});
test('letters: "my name" asks for the words, the height is never part of them, and "the side" asks which one', async () => {
  const p = await box(); assert.match((await p.say('put my name on it')).text, /say the words to put there, like engrave "ACME" on the top/); p.tap('Lid', '+z'); for (const t of ['put my name on it', 'put my name here', 'write this 8 mm high']) assert.match((await p.say(t)).text, /[Ss]ay the words to put here, like engrave "ACME" here/, t);
  await p.say('engrave HI here, 1/2 inch tall'); assert.deepEqual([last(p).type, last(p).text, +last(p).size], ['text', 'HI', 12.7]); assert.deepEqual(letterSize('write V1.2 here 6 mm high'), { size: 6, rest: 'write V1.2 here' });
  const q = await wordPage(CASE), c = await q.say('write "MADE" on the side'); assert.match(c.summary, /^Which side\? There is room for "MADE" on the left, right/); assert.equal(q.S.undo.length, 0); await q.say('engrave "MADE" on the left'); assert.equal(last(q).text, 'MADE');
});
test('counts and sizes are said as they were asked: four holes, a boss 10 mm high', async () => {
  const p = await box(); p.tap('Lid', '+z'); assert.match((await p.say('add 4 m3 holes here')).summary, /^Added 4 holes of 3\.4 mm through the top wall of Lid\.$/); p.tap('Lid', '+z', { x: 30 }); await p.say('add a 20 x 8 mm slot here'); p.tap('Base', '-y', { x: 10, z: 14 }); await p.say('add a boss here');
  const f = last(p); assert.match((await p.say('make this boss 10 mm tall')).summary, /^Resized: height 10 mm\.$/); assert.equal(+p.S.project.features.find((x) => x.id === f.id).h, 10.4);
});
test('inches: a bare size after a tap is in the picked unit, and an eighth keeps its size in the reply', () => {
  for (const [t, want] of [['add a 0.5 hole here', 'add a 12.7 mm hole here'], ['add 0.25 holes here', 'add 6.35 mm holes here'], ['add 4 holes here', 'add 4 holes here'], ['add 4 m2.5 holes here', 'add 4 m2.5 holes here'], ['a 3 hole row', 'a 3 hole row'], ['add a 5 mm hole here', 'add a 5 mm hole here']]) assert.equal(inPickedUnit(t, 'in'), want, t);
  assert.equal(sayInUnit('walls 3.175 mm, 101.6 mm long, 50.8 mm', { len: 'in' }), 'walls 0.125 in, 4.00 in long, 2.00 in'); assert.equal(sayInUnit('1.6 mm', { len: 'in' }), '0.063 in');
});
test('screws: "4 m3 screws" gives four M3, another number is said, and "no holes at all" gets a true answer', async () => {
  const p = await wordPage(CASE), c = await p.say('two halves with 4 m3 screws'); assert.equal(c.unused, '', c.text); assert.ok(caseScrews(p.S.project).every((s) => s.size === 'M3')); assert.match((await p.say('two halves with 6 screws')).unused, /^It has \d screws?, not 6:/);
  const q = await wordPage(CASE); for (const t of ['no holes at all', 'no holes']) { const n = await q.say(t); assert.match(n.summary, /^I ignored "no holes/, t); assert.match(n.text, /Say "no vents"/); assert.doesNotMatch(n.text, /is called|Kept/); } assert.equal(q.S.undo.length, 0); await q.say('no vents at all'); assert.equal(q.S.project.features.filter((f) => /^Vents/.test(f.name) && !f.suppressed).length, 0);
});
test('"redesign" says what the case is, not "default settings", once something was set', async () => {
  const p = await wordPage(CASE); await p.say('2 mm walls'); await p.say('make it petg'); assert.match((await p.say('redesign')).text, /^Designed a fitted enclosure \((?:with what you set|2 mm walls, PETG)\)/);
  assert.match((await (await wordPage(starterProject())).say('make a case')).text, /\(default settings\)/);
});
test('an imported model: "lighter" and "a box around it" are answered about the model, and after it is deleted nothing sends to a board', async () => {
  const block = emptyProject(); block.features.push(defaultFeature('box', { body: 'Body', size: ['60', '40', '20'] })); const stl = await importFile(new File([await toSTL(build(block, wasm).bodies).arrayBuffer()], 'bracket.stl'), ''), P = emptyProject(); P.assets.a = stl; P.features.push(defaultFeature('import', { asset: 'a', name: stl.name, body: 'bracket', op: 'add' }));
  const p = await wordPage(P); assert.match((await p.say('make it lighter')).text, /^Nothing changed\. An imported model keeps its shape/); for (const t of ['make a box around it', 'put it in a case']) assert.match((await p.say(t)).text, /not round a model\. .*say "box 62 x 42 x 22 mm inside"/, t);
  await p.say('delete it'); for (const t of ['make a box around it', 'box 100 x 60 x 30 mm']) { const c = await p.say(t); assert.match(c.text, /Nothing is left in this project\. Undo brings back what was deleted/, t); assert.doesNotMatch(c.text, /Import a board/); }
});
test('the first sentence of a box may say what it is for, and a size of the thing that goes in it is asked about', async () => {
  const p = await box('box 120 x 80 x 40 mm for my drill bits'); assert.match(p.made.text, /^Made a box and lid, 120 × 80 × 40 mm outside/); assert.equal(p.made.unused, ''); const q = await box('box 100x60x30mm with 4 m3 screw holes in the corners'); assert.doesNotMatch(q.made.text, /4000|mm3/); assert.match(q.made.text, /4 m3 screw holes/);
  const r = await box('a red box for a drill 120 x 80 x 40 mm'); if (!r.S.project.features.length) { assert.match(r.made.text, /size of the box, or of what goes in it\?/); assert.deepEqual(r.made.chips, ['The box', 'What goes in it']); }
});
test('what a change replaced stands on the card, not only in the details', () => {
  assert.match(splitReply('Designed a fitted enclosure (compact). Replaced: the wall goes from your 2 mm to 1.2 mm. More words here. (Read by rules: no AI model was used.)', 260, 'done').unused, /^Replaced: the wall goes/); assert.match(splitReply('Added a 5 mm hole. It replaces the earlier "Hole here" at this spot, so nothing is stacked.', 260, 'done').unused, /replaces the earlier/);
});
test('a question is answered with what it asks, and help gives sentences that work', async () => {
  for (const p of [await box('box 120 x 80 x 40 mm'), await wordPage(CASE)]) {
    const before = JSON.stringify(p.S.project.params), plain = p.S.project.params.some((x) => x.name === 'lidT');
    for (const t of ['what layer height', 'what layer height should I use']) { const r = localPlan(t, p.S.project, { bodies: [] }); assert.deepEqual(r.ops, []); assert.match(r.say, /slicer sets that.*0\.2 mm/); }
    const high = localPlan('how high can the parts be', p.S.project, { bodies: [] }).say; assert.match(high, plain ? /33\.5 mm high at the walls.*36 mm in the middle/ : /made round the parts/);
    for (const t of ['help', 'what can you do', 'hello', 'help me', 'hi']) { const r = localPlan(t, p.S.project, { bodies: [] }); assert.deepEqual(r.ops, [], t); assert.match(r.say, /These work now/, t); assert.ok(r.choices.length >= 3 && r.choices.length <= 4, t); for (const c of r.choices) { const q = localPlan(c.text, p.S.project, { bodies: [] }); assert.doesNotMatch(q.say, /Nothing changed|nothing to do with|Not used/, `${c.text}: ${q.say}`); } }
    assert.equal(JSON.stringify(p.S.project.params), before);
  }
  const deep = localPlan('why is the sd card so deep', CASE, { bodies: [] }).say; assert.match(deep, /Micro SD socket sits [\d.]+ mm behind the outside/);
});
test('a box: its way back to a lid, letters at a tapped place, the whole thing, and a colour next to a material', async () => {
  const p = await box('box 120 x 80 x 40 mm'); assert.match(localPlan('put GARAGE on the lid, 10 mm tall', p.S.project, { bodies: [] }).say, /tap the face, then say engrave "GARAGE" here, 10 mm high/);
  { const r = localPlan('make the whole thing black', p.S.project, { bodies: [] }); assert.match(r.say, /Base and Lid black/); assert.ok(r.ops.length); }
  const gone = applyOps(p.S.project, localPlan('delete the lid', p.S.project, { bodies: [] }).ops, { actor: 'user' }).project; for (const t of ['add a lid', 'make a new lid', 'put the lid back']) { const r = localPlan(t, gone, { bodies: [] }); assert.deepEqual(r.ops, [], t); assert.match(r.say, /Undo brings back/, t); }
  for (const t of ['box 80 x 50 x 25 mm, blue, petg', 'box 80 x 50 x 25 mm, blue PETG', 'box 80 x 50 x 25 mm in blue petg']) assert.match(localPlan(t, emptyProject(), { bodies: [] }).say, /Base and Lid blue, Base and Lid in PETG/, t);
  const raised = applyOps(p.S.project, [{ op: 'add_feature', feature: { type: 'text', body: 'Lid', face: '+z', mode: 'emboss', text: 'A', size: 8, depth: 0.5, center: [0, 0, 0] } }], { actor: 'user' }).project; for (const t of ['make it 50 mm high', '5 mm longer']) assert.match(localPlan(t, raised, { bodies: [] }).say, /The raised letters stand 0\.5 mm above that/, t);
});
test('letters that hang off a face are told in plain words', () => assert.equal(plainRow({ label: 'text "UNO": flat on the Cap +y face with 0.6 mm of wall behind it', detail: '10 of 16 points under the label are off the face' }), 'the letters "UNO" do not lie flat there: move them, or make them smaller'));
