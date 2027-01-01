// A number is read once and in one way, whoever wrote it: 2.5, 2,5, 1.234,5, 1,234.5, with a unit or a space after it, in a request, in a field, in a parameter. One that can be read two
// ways is asked about and nothing changes. Pure logic. Run: node --test test_decimal_comma.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, wizardProject } from '../packages/core/src/model.js';
import { makeScope, checkSyntax } from '../packages/core/src/expr.js';
import { oneNumber, sentenceNumbers, fieldNumbers } from '../packages/core/src/numbers.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';
import { readValue, numberTrouble, readMm } from './src/fields.js';
import { parseLen, parseAng } from './src/units.js';

const P = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, say = (q, D = P) => localPlan(q, D, { bodies: [] });
test('the same request with a comma and with a point does the same thing', () => {
  for (const [comma, point] of [['walls 2,5 mm', 'walls 2.5 mm'], ['2,5 mm walls', '2.5 mm walls'], ['2,5 mm wider', '2.5 mm wider'], ['make it 2,5 mm wider and 1,5 mm taller', 'make it 2.5 mm wider and 1.5 mm taller'], ['1,5 W', '1.5 W'], ['the board draws 1,5 w', 'the board draws 1.5 w'], ['100,5 mm long', '100.5 mm long'], ['make the case 100,5 x 60,5 x 30,5 mm', 'make the case 100.5 x 60.5 x 30.5 mm'], ['0,8 mm clearance', '0.8 mm clearance'], ['corner radius 2,5 mm', 'corner radius 2.5 mm'], ['1.234,5 mm long', '1234.5 mm long'], ['1,234.5 mm long', '1234.5 mm long'], ['10,05 cm long', '10.05 cm long'], ['4,25 in long', '4.25 in long'], ['walls 2,5mm, 100 mm long', 'walls 2.5mm, 100 mm long'], ['0,125 in wider', '0.125 in wider'], ['use M2,5 screws', 'use M2.5 screws']]) {
    const a = say(comma), b = say(point); assert.deepEqual([a.ops, a.say], [b.ops, b.say], comma); assert.ok(b.ops.length || /M2/.test(point), `${point}: ${b.say}`); assert.doesNotMatch(a.say, /Not used/, comma);
  }
  const box = wizardProject({}); assert.deepEqual(say('walls 2,5 mm', box).ops, say('walls 2.5 mm', box).ops); assert.deepEqual(say('make the box 80,5 x 60 x 30 mm', box).ops, say('make the box 80.5 x 60 x 30 mm', box).ops);
  const [asset, A] = Object.entries(P.assets)[0], i = A.parts.findIndex((p) => p.name === 'USB_DATA'), part = { kind: 'part', asset, i, name: 'USB_DATA', tag: A.parts[i].tag }; for (const q of ['opening 0,5 mm bigger', 'move it 1,5 mm up', '2,5 mm wider']) { const a = planFocus(q, part, P, { bodies: [] }), b = planFocus(q.replace(',', '.'), part, P, { bodies: [] }); assert.deepEqual([a.ops, a.say], [b.ops, b.say], q); }
});
test('a number that can be read two ways is asked about, and nothing changes', () => {
  for (const q of ['1,500 mm long', 'make it 2,500 mm wide', '1 500 mm long', 'make the case 100,50,30 mm']) { const r = say(q); assert.deepEqual([r.ops, r.run], [[], null], q); assert.match(r.say, /can be .*Write .*Nothing changed/, q); }
  assert.match(say('1,500 mm long').say, /"1,500" can be 1500 or 1\.5\./); const f = planFocus('1,500 mm wider', { kind: 'body', name: 'Shell' }, P, { bodies: [] }); assert.deepEqual(f.ops, []); assert.match(f.say, /1500 or 1\.5/);
  assert.match(numberTrouble('1,500'), /1500 or 1\.5/); assert.equal(numberTrouble('2,5'), ''); assert.ok(Number.isNaN(readMm('1,500')));
});
test('names, lists, quoted words and words to engrave keep their commas', () => {
  assert.equal(sentenceNumbers('10 000 mm long').text, '10000 mm long'); assert.equal(sentenceNumbers('80 100 120 mm').text, '80 100 120 mm'); assert.equal(sentenceNumbers('3 vents,2,5 mm walls').text, '3 vents,2.5 mm walls');
  for (const q of ['hide parts 1,2', 'hide J1,2', 'write "2,5 V" on the lid', 'engrave 2,5 A on the lid', 'rename U3 to 1,500', 'make it red, 2 mm walls', 'walls 2, corners 3']) assert.deepEqual(sentenceNumbers(q), { text: q }, q);
  assert.deepEqual(sentenceNumbers('engrave "1,5 A" 2,5 mm tall'), { text: 'engrave "1,5 A" 2.5 mm tall' }); assert.match(sentenceNumbers('add a hole at 10,20').ask, /or two numbers/);
});
test('fields and parameters: a comma, a space at the end, a unit behind it; a comma between the values of a function stays', () => {
  for (const [typed, unit, stored] of [['2,5', 'mm', '2.5'], ['2.5 ', 'mm', '2.5'], [' 2,5 ', 'mm', '2.5'], ['2.5\u00a0', 'mm', '2.5'], ['2,5 mm', 'mm', '2.5'], ['2,5', '', '2.5'], ['2,5', 'deg', '2.5'], ['2,5', undefined, '2.5'], ['wall + 1,5', 'mm', 'wall + 1.5'], ['max(2,5)', 'mm', 'max(2,5)'], ['max(wall, 1) + 0,5', 'mm', 'max(wall, 1) + 0.5'], ['(1,5 + wall)*2', 'mm', '(1.5 + wall)*2'], ['1.234,5', 'mm', '1234.5']]) assert.equal(readValue(typed, unit), stored, JSON.stringify(typed));
  assert.equal(parseLen('2,5'), 2.5); assert.equal(parseLen('1,5 + 2,25 mm'), 3.75); assert.equal(parseLen('0,5', 'in'), 12.7); assert.equal(parseAng('22,5'), 22.5); assert.equal(parseAng('22,5°'), 22.5);
  const ev = makeScope([{ name: 'wall', expr: '2 ' }]).ev; assert.equal(ev('2.5 '), 2.5); assert.equal(ev('wall + 1 '), 3); assert.equal(ev(' max(wall, 5) '), 5); checkSyntax('2.5 ');
  assert.throws(() => checkSyntax('2,5'), /with a point, 2\.5/); assert.throws(() => checkSyntax('1,500'), /1500 or 1\.5/); assert.throws(() => checkSyntax('2 5'), /"5" does not belong there/);
  for (const [t, v] of [['12', '12'], ['1,234,567', '1234567'], ['1.234.567', '1234567'], ['12\u00a0500', '12500'], ['12\u202f500,5', '12500.5'], ['0,005', '0.005'], ['1234,5', '1234.5']]) assert.deepEqual(oneNumber(t), { v }, t);
  for (const t of ['1.2.3', '1,2,3', '1,,2']) assert.equal(oneNumber(t), null, t); assert.equal(fieldNumbers('min(1,500)').text, 'min(1,500)');
});
