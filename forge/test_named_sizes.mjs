// A size is a number beside a name ("90 long", "90 mm length", "width: 60", "30H") or its place in a row, in any order and with any joiner, on the first sentence, on the plain box and on a case. Every
// sentence here is made by rule and held against the sizes that come out. What cannot be told is asked about, and never called done.   node --test test_named_sizes.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js';
import { localPlan } from './src/local-prompt.js';
import { namedSizes, sizeAsk } from './src/size-grammar.js';
import { sizesIn } from './src/read-words.js';
import { boxSizes } from './src/box-words.js';
import { starterProject } from './src/starter.js';

const run = (P, ops) => (ops.length ? applyOps(P, ops, { actor: 'user' }).project : P), ask = (t, P = emptyProject()) => { const r = localPlan(t, P, { bodies: [] }); return { r, P: run(r.start || P, r.ops) }; };
const BOX = ask('box 120 x 80 x 40 mm').P, CASE = run(starterProject(), [{ op: 'design_enclosure' }]), out = (P) => Object.values(boxSizes(P)).map((v) => +v.toFixed(2)), cased = (P) => ['length', 'width', 'height'].map((k) => +caseSize(P)[k].toFixed(1));
const AXES = { length: ['long', 'length', 'in length'], width: ['wide', 'width', 'in width'], height: ['high', 'height', 'tall'] }, ORDERS = [['length', 'width', 'height'], ['width', 'length', 'height'], ['height', 'length', 'width'], ['length', 'height', 'width'], ['height', 'width', 'length']];
/** The ways to say three named sizes: number then name, name then number, letters, in an order, with a joiner and with or without a unit. */
function* said(size) {
  for (const o of ORDERS) for (const join of [' ', ', ', ' and ', ' x ', ' by ']) for (const mm of ['', ' mm']) {
    for (let w = 0; w < 3; w++) yield o.map((k) => `${size[k]}${mm || (w === 2 ? ' mm' : '')} ${AXES[k][w]}`).join(join);
    for (const is of [' ', ' is ', ': ', ' = ', ' of ']) yield o.map((k) => `${k}${is}${size[k]}${mm}`).join(join);
    if (/^(?: x |, | by )$/.test(join)) { yield o.map((k) => `${size[k]}${mm && `${mm} `}${k[0].toUpperCase()}`).join(join); yield o.map((k) => `${size[k]}${mm && mm}(${k[0].toUpperCase()})`).join(join); }
  }
}

test('three sizes with their names, in any order and with any joiner, come out as they were said', () => {
  const size = { length: 150, width: 90, height: 50 }; let n = 0, k = 0; const all = [...said(size)]; assert.ok(all.length >= 400, `${all.length}`);
  for (const s of all) { const l = sizesIn(s.toLowerCase()), at = (a) => l.filter((q) => q.axis === a); assert.equal(sizeAsk(l), null, `${s}: ${(sizeAsk(l) || {}).ask}`); for (const a in size) assert.deepEqual(at(a).map((q) => q.mm), [size[a]], s); n++; }
  for (const s of all) { // one in three each on an empty page, on the plain box and on a case
    const which = k++ % 3, t = which === 0 ? `box ${s}` : `make it ${s}`, { r, P } = ask(t, [undefined, BOX, CASE][which]); assert.ok(r.start || r.ops.length, `${t}: ${r.say}`); assert.deepEqual(which === 2 ? cased(P) : out(P), [150, 90, 50], `${t}: ${r.say}`); assert.doesNotMatch(r.say, /Not used/, t);
  }
});
test('a row gives length, width and height by place, and a name in it or beside it is heard', () => {
  for (const [t, want] of [['100 x 60 x 30 mm', [100, 60, 30]], ['100 by 60 by 30', [100, 60, 30]], ['100 x 60 and 30 high', [100, 60, 30]], ['100 x 60 mm, 30 mm high', [100, 60, 30]], ['30 high, 100 x 60', [100, 60, 30]], ['100 x 60 x 30 high', [100, 60, 30]], ['100 x 60 x 30 deep', [100, 60, 30]], ['100 x 60 mm and 30 deep', [100, 60, 30]], ['30 high x 100 x 60', [100, 60, 30]], ['L100 W60 H30', [100, 60, 30]], ['L=100 W=60 H=30', [100, 60, 30]], ['size 100 x 60 x 30 mm', [100, 60, 30]]])
    for (const [lead, P] of [['box ', undefined], ['make it ', BOX]]) { const a = ask(lead + t, P); assert.deepEqual(out(a.P), want, `${lead}${t}: ${a.r.say}`); }
});
test('width, depth and height: a box stands with its front along its length, so wide is from left to right and deep from front to back, and of a case round a board deep is the side that is left; alone it is asked about, and the answer does it', () => {
  for (const t of ['100 wide 60 deep 30 tall', '100 wide, 60 deep, 30 high', '30 high, 60 deep and 100 wide', 'width 100 depth 60 height 30', '100W x 60D x 30H']) { assert.deepEqual(out(ask(`box ${t}`).P), [100, 60, 30], t); assert.deepEqual(out(ask(`make it ${t}`, BOX).P), [100, 60, 30], t); }
  assert.deepEqual(out(ask('box 100 long 60 wide 30 deep').P), [100, 60, 30]); assert.deepEqual(out(ask('make it 100 wide and 60 deep', BOX).P), [100, 60, 40]); assert.deepEqual(cased(ask('make it 60 wide 90 deep 30 high', CASE).P), [90, 60, 30]);
  for (const [P, back] of [[BOX, [120, 60, 40]], [CASE, null]]) for (const t of ['make it 90 mm deep', 'depth 90', 'the depth should be 90 mm']) {
    const { r } = ask(t, P); assert.deepEqual(r.ops, [], t); assert.match(r.say, /Is 90 mm deep the height or front to back\?/, t); const [high, front] = r.choices.map((c) => ask(c.text, P)); assert.equal((back ? out(high.P) : cased(high.P))[2], 90, r.choices[0].text); assert.ok((back ? out(front.P)[1] : cased(front.P)[0]) === 90, `${r.choices[1].text}: ${front.r.say}`);
  }
  for (const t of ['60 deep and 30 high', '100 long 60 deep']) assert.ok(sizeAsk(namedSizes(t)).ask, t);
});
test('a number that no side took and two values for one side are asked about, and nothing is done', () => {
  for (const [t, re] of [['make it 90 mm long, 50', /What is the 50 for\?/], ['make it 120 x 30 high', /What is the 120 for\?/], ['make it 100, 60 wide', /What is the 100 for\?/], ['make it 100 length 60', /What is the \d+ for\?/], ['100 x 60 x 30 x 20 mm', /What is the 20 for\?/], ['make it 60 mm high, 30 mm high', /Two values were said for the height, 60 and 30 mm/], ['make it 90 long and 100 long', /Two values were said for the length/], ['make it 100 x 60 x 30 mm, 50 mm high', /Two values were said for the height/]])
    for (const P of [BOX, CASE]) { const { r } = ask(t, P); assert.deepEqual(r.ops, [], `${t}: ${r.say}`); assert.match(r.say, re, t); }
  for (const t of ['box 120 x 30 high', 'box 100 long 60 wide 30 high 20 high', 'box 100 x 60 mm, 30 mm high, 40']) { const { r } = ask(t); assert.ok(!r.start && !r.ops.length, `${t}: ${r.say}`); }
  for (const t of ['make it 90 mm long, 3 mm walls', 'walls 3 mm, 90 mm long', 'make it 90 mm long with 4 screws', '90 mm long, 5 W', 'make it 90 mm long and red']) assert.equal(sizeAsk(sizesIn(t.toLowerCase())), null, `${t}: the other number belongs to the next word`);
});
test('a space it has to fit in is a limit, never the gap round the parts; a gap above 10 mm is asked about', () => {
  const was = cased(CASE), wall = (P) => P.features.find((f) => f.type === 'enclosure').clearance; for (const d of ['100 x 80 x 40 mm', '70 x 40 x 20 mm', '120 x 100 x 60 mm']) for (const t of [`make it fit a ${d} space`, `it should fit a ${d} space`, `it must fit a ${d} drawer`, `it has to fit in a ${d} space`, `i have a ${d} space`, `i only have ${d} of space`, `there is ${d} of room for it`, `the space is ${d}`]) { const { r, P } = ask(t, CASE); assert.deepEqual(cased(P), was, `${t}: ${r.say}`); assert.equal(wall(P), wall(CASE), t); assert.match(r.say, /within the \d+ mm asked/, `${t}: ${r.say}`); }
  for (const t of ['i have 100 mm of space for it', 'i only have 100 mm of space', 'there is 90 mm of space in the rack']) { const { r } = ask(t, CASE); assert.deepEqual(r.ops, [], t); assert.match(r.say, /at its longest, within the/, `${t}: ${r.say}`); } assert.match(ask('i only have 50 mm of space', CASE).r.say, /Which size should be at most 50 mm\?/);
  assert.deepEqual(out(ask('make it fit a 100 x 60 x 30 mm drawer', BOX).P), [100, 60, 30]); for (const t of ['12 mm clearance', 'leave 100 mm of space round the parts']) { const { r } = ask(t, CASE); assert.deepEqual(r.ops, [], t); assert.match(r.say, /The most is 10 mm/, t); }
  for (const t of ['2 mm clearance', 'leave 2 mm of space around the parts']) assert.ok(ask(t, CASE).r.ops.some((o) => o.clearance === 2), t);
});
