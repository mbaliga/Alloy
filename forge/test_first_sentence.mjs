// The first sentence a person types, from both first screens: the empty project, and the Pi Zero 2 W example a first visit opens with. What names another board, a box or a new project is read the same on both and never
// wraps the example; what fits the example changes the example.   node --test test_first_sentence.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject, migrate } from '../packages/core/src/model.js';
import { starterProject, isExample } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { boxSizes } from './src/box-words.js';

const ask = (q, P) => { const r = localPlan(q, P, { bodies: [] }), at = r.start || P; return { r, P: r.ops.length ? applyOps(at, r.ops, { actor: 'user' }).project : at }; };
const ASIDE = / The Pi Zero 2 W example was put aside: Undo brings it back\./, shape = (P) => P.features.map((f) => { const { id, ...x } = f; void id; return x; });
const JOIN = ['', ',', ':', ' (', ', size', ' that is', ', it is', ', it measures', ' of'], HEADS = ['box for my', 'case for a', 'make a case for the', 'i need a small enclosure for my', 'design a case for my'], THINGS = ['pcb', 'board', 'circuit board', 'esp32 board', 'raspberry pi 4', 'arduino uno', 'battery', 'relay module', 'tools'];

test('a sentence about something else gives the same from the example as from an empty project, and puts the example aside', () => {
  const list = ['case for a 90 x 50 mm pcb', 'box for my pcb, 90 x 50 x 20 mm', 'my pcb is 90 x 50 mm, make a case', 'I need a box for a 90 x 50 mm circuit board', 'box for my sensor board, 40 x 30 mm', 'design a case for a 90x50mm board with 4 mounting holes', 'my board is 90 x 50 mm', 'i have a pcb of 90 x 50 mm and want a box for it',
    'box for a pcb 90 x 50 mm, usb-c on the left', 'box 100 x 60 x 30 mm', 'plain box and lid 100 x 60 x 30 mm', 'just a box 100 x 60 x 30 mm, no board', 'empty box 100 x 60 x 30 mm', 'enclosure 80 x 50 x 20', 'design a 100x60x30 case', 'make a case 3 x 2 x 1 inch', 'box 100 60 30', 'make a box, it should be 100 x 60 x 30 mm', 'box with inside 100 x 60 x 30 mm', 'a red box 100 x 60 x 30 mm, 3 mm walls',
    'box 100 x 60 x 30 mm no holes', 'simple box with lid 120 x 80 x 40 mm, 3 mm walls', 'box 120 x 80 x 40 mm for a 90 x 50 x 20 mm board', 'case for a battery 90 x 50 x 20', 'box for screws 100 x 60 x 30 mm', 'case for arduino uno', 'case for my esp32', 'box for a 90 x 50 mm pcb, 20 mm tall, black', 'box 6 x 6 x 6 mm', 'case for a battery', 'a power bank case', 'i need an enclosure for a power supply, 160 x 100 x 60 mm',
    ...HEADS.flatMap((h, i) => JOIN.flatMap((j) => THINGS.map((x) => `${h} ${x}${j} ${i % 2 ? '90 x 50 mm' : '90x50x20mm'}${j === ' (' ? ')' : ''}`)))];
  for (const t of list) {
    const a = ask(t, emptyProject()), b = ask(t, starterProject()), cut = (r) => String(r.say).replace(ASIDE, '').replace(/^Nothing changed\. /, '');
    assert.equal(!!b.r.start, !!a.r.start, t); assert.equal(cut(b.r), cut(a.r), t); if (a.r.start) { assert.match(b.r.say, ASIDE, t); assert.deepEqual(shape(b.P), shape(a.P), t); assert.deepEqual(b.P.assets, {}, t); } else assert.deepEqual(b.r.ops, [], `${t}: a question changes nothing`);
    assert.ok(!b.r.ops.some((o) => o.op === 'design_enclosure'), `${t}: never the example's case`); assert.doesNotMatch(b.r.say, /your file/, t);
  }
  const { P } = ask('box for my pcb, 90 x 50 x 20 mm', starterProject()); assert.deepEqual(Object.values(boxSizes(P)).map((v) => +v.toFixed(1)), [95.2, 55.2, 26.5]);
});
test('every answer to a question about the size is read as its words say, from the example too', () => {
  for (const t of ['case for a battery 90 x 50 x 20', 'box for a 90 x 50 mm pcb, 20 mm tall', 'box around a 90 x 50 x 20 mm part']) { const { r } = ask(t, starterProject()); assert.equal(r.choices.length, 2, t); for (const c of r.choices) { const b = ask(c.text, starterProject()); assert.ok(b.r.start, c.text); assert.deepEqual(shape(b.P), shape(ask(c.text, emptyProject()).P), c.text); } }
});
test('"new project", "start over" and "my own board" open an empty project from the example, and ask first where there is work', () => {
  for (const t of ['new project', 'New project please', 'start over', 'start again', 'start from scratch', 'start a new project', 'i want to start a new design', 'clear everything', 'i have my own board', 'this is not my board', "I don't have a Pi Zero", 'case for my own board', 'a different board']) {
    const { r } = ask(t, starterProject()); assert.ok(r.start && r.blank, `${t}: ${r.say}`); assert.deepEqual([r.start.features, r.start.assets, r.ops], [[], {}, []], t); assert.match(r.say, /^Started a new project\. Upload your board, or say a size/, t);
  }
  const C = ask('design a case', starterProject()).P, box = ask('box 100 x 60 x 30 mm', emptyProject()).P;
  for (const P of [C, box]) { const { r } = ask('new project', P); assert.ok(!r.start && !r.ops.length); assert.deepEqual(r.choices, [{ act: 'new', label: 'New project' }]); }
  assert.ok(ask('start over', C).r.ops.some((o) => o.op === 'design_enclosure'), 'with a case there it is designed again'); assert.match(ask('new project', emptyProject()).r.say, /^This is a new project\./);
});
test('what fits the example changes the example', () => {
  for (const t of ['design a case', 'make a case for it', 'make it compact', 'add vents', 'a rugged case with thick walls', 'make it 90 x 50 x 20 mm', 'make the case 80 x 50 x 20 mm', 'enclosure 80 x 50 x 20 for this board', 'design a honeycomb case 80 x 45 x 20 mm', 'a case that fits in 100 x 60 x 30 mm', 'design a case 5 mm longer than the board', 'case 80 mm long', 'pi zero case 80 x 50 x 20 mm', '3 mm walls']) {
    const { r } = ask(t, starterProject()); assert.ok(!r.start || Object.keys(r.start.assets).length, `${t}: ${r.say}`); assert.ok(r.ops.some((o) => o.op === 'design_enclosure'), `${t}: ${r.say}`); assert.doesNotMatch(r.say, ASIDE, t);
  }
  assert.match(ask('design a case for my board', starterProject()).r.say, /This is the case of the Pi Zero 2 W example\. For your own board, upload it or say its size/); assert.doesNotMatch(ask('design a case for this board', starterProject()).r.say, /your own board/);
  assert.match(ask('enclosure for this board, 80 x 50 x 20 mm', starterProject()).r.say, /The board in this project is 65 × 30 mm, so 80 x 50 x 20 mm was not used/);
});
test('the example is untouched after saving, opening and Undo, and no longer once something in it was changed', () => {
  const P = starterProject(), part = applyOps(P, [{ op: 'delete_part', asset: Object.keys(P.assets)[0], part: 2 }], { actor: 'user' }).project; assert.ok(isExample(P)); assert.ok(isExample(migrate(JSON.parse(JSON.stringify(P)))), 'opened the next day'); assert.ok(!isExample(part)); assert.ok(!isExample(ask('design a case', P).P)); assert.ok(!isExample(emptyProject()));
  assert.ok(!ask('box 100 x 60 x 30 mm', part).r.start, 'work on the board is never put aside by a sentence');
});
