// A maker with no board file says its three sizes. The box that is made holds that board with the lid shut, the card says how high it may be, and a size that could be the box's or the
// board's is asked about. The board is put in as a block and nothing may touch it.   node --test test_stated_board.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d/manifold.js';
import { applyOps, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { fieldValue, makeScope } from '../packages/core/src/expr.js';
import { build } from '../packages/kernel/src/kernel.js';
import { runChecks } from '../packages/core/src/checks.js';
import { localPlan } from './src/local-prompt.js';
import { boxSizes } from './src/box-words.js';

const wasm = await Module(); wasm.setup(); const { Manifold, Mesh } = wasm;
const run = (P, ops) => (ops.length ? applyOps(P, ops, { actor: 'user' }).project : P), ask = (q, P = emptyProject()) => { const r = localPlan(q, P, { bodies: [] }); return { r, P: run(r.start || P, r.ops) }; }, v = (P, n) => +fieldValue(P, n, 0), posts = (P) => P.features.some((f) => f.type === 'standoff' && !f.suppressed);
/** How much of a block of l x w x h mm, standing on the posts, is in the plastic with the lid shut, in mm3; and the checks that fail. */
function put(P, [l, w, h]) {
  const R = build(P, wasm), fails = runChecks(P, R).checks.filter((c) => !c.pass).map((c) => c.label), solid = (n) => { const m = R.bodies.find((b) => b.name === n).mesh, q = new Mesh({ numProp: 3, vertProperties: new Float32Array(m.pos), triVerts: new Uint32Array(m.idx) }); q.merge(); return new Manifold(q); };
  const block = Manifold.cube([l, w, h - 0.02], true).translate([0, 0, v(P, 'floorT') + (posts(P) ? v(P, 'standoffH') : 0) + h / 2]), hit = solid('Base').intersect(block).volume() + solid('Lid').translate([0, 0, -v(P, 'lidGap')]).intersect(block).volume(); R.dispose(); return { hit, fails };
}

test('a board of three sizes goes into the box that is made for it, lid shut, and the card says how high it is', () => {
  for (const t of ['box for a 90 x 50 x 20 mm pcb', 'a box that fits a 90 x 50 x 20 mm board', 'case for a 90 x 50 x 20 mm board', 'my board is 90 x 50 x 20 mm, make a box', 'box with room for a 90 x 50 x 20 mm board', 'make a case for my pcb, it is 90 by 50 by 20 mm', 'a 90 x 50 x 20 mm board needs a box',
    'fit a 90 x 50 x 20 mm board in a box', 'i have a pcb. it is 90 x 50 x 20 mm. make a box for it', 'project box for a pcb that is 90 x 50 mm and 20 mm high', 'box for a board 90 mm long, 50 mm wide and 20 mm high', 'box for a board of 90 x 50 x 20 mm, 3 mm walls', 'a black lidded box for a 9 x 5 x 2 cm circuit board']) {
    const { r, P } = ask(t), q = put(P, [90, 50, 20]); assert.ok(r.start, `${t}: ${r.say}`); assert.ok(q.hit < 0.5, `${t}: ${q.hit.toFixed(0)} mm3 of it is in the plastic`); assert.deepEqual(q.fails, [], t); assert.match(r.say, /It holds a board of 90 × 50 mm, 20 mm high with its parts/, t); assert.doesNotMatch(r.say, /Not used/, t);
  }
  for (const [t, h] of [['box for a pcb 90 x 50 mm with 20 mm of components', 21.6], ['box for a 90 x 50 mm pcb with parts up to 12 mm high', 13.6], ['box for a 90 x 50 mm pcb', 11.5], ['box 30 mm high for a 90 x 50 mm board', 23.5], ['box for a 90 x 50 mm board, 25 mm inside height', 22.5], ['box for a 90 x 50 x 3 mm board', 11.5], ['box for a 90 x 50 mm pcb with posts', 7.5]]) { const { r, P } = ask(t); assert.ok(put(P, [90, 50, h]).hit < 0.5, t); assert.match(r.say, new RegExp(`${String(h).replace('.', '\\.')} mm high with its parts`), t); } // the height that is said is the height that fits
  assert.deepEqual(Object.values(boxSizes(ask('box 30 mm high for a 90 x 50 mm board').P)).map((x) => +x.toFixed(1)), [95.2, 55.2, 30]);
});
test('a size that may be the box or what goes in it is asked about, and either answer makes what it says', () => {
  for (const [t, one, two] of [['box for a 90 x 50 mm pcb, 20 mm tall, black', [95.2, 55.2, 20], [95.2, 55.2, 26.5]], ['box for 90 x 50 x 20 mm of electronics', [90, 50, 20], [96, 56, 28]], ['box around a 90 x 50 x 20 mm part', [90, 50, 20], [96, 56, 28]], ['box for a 90 x 50 x 20 mm battery', [90, 50, 20], [96, 56, 28]], ['a 90 x 50 x 20 mm battery needs a box', [90, 50, 20], [96, 56, 28]]]) {
    const { r } = ask(t); assert.match(r.say, /^Nothing was made\.|\?/, t); assert.equal(r.choices.length, 2, `${t}: ${r.say}`); const [a, b] = r.choices.map((c) => ask(c.text).P); assert.deepEqual([a, b].map((P) => Object.values(boxSizes(P)).map((x) => +x.toFixed(1))), [one, two], t); assert.ok(put(b, [90, 50, 20]).hit < 0.5, `${t}: what goes in it goes in`);
  }
  for (const [t, size] of [['box 100 x 60 x 30 mm for my pcb', [100, 60, 30]], ['i have a board and need a box 100 x 60 x 30 mm', [100, 60, 30]], ['box 100 x 60 x 30 mm for an esp32', [100, 60, 30]]]) assert.deepEqual(Object.values(boxSizes(ask(t).P)).map((x) => +x.toFixed(1)), size, `${t}: the size is said of the box`);
  const u = ask('box for an arduino that is 68 x 53 x 15 mm'); assert.ok(put(u.P, [68, 53, 15]).hit < 0.5); assert.match(u.r.say, /Forge has no file for that board, so the box has no openings for it\./);
  const both = ask('box 120 x 80 x 40 mm for a 90 x 50 x 20 mm board'); assert.deepEqual(Object.values(boxSizes(both.P)).map((x) => +x.toFixed(1)), [120, 80, 40]); assert.ok(put(both.P, [90, 50, 20]).hit < 0.5 && !posts(both.P), 'the box keeps its size and gets the board'); assert.equal(+boxSizes(ask('case for a 90 x 50 x 20 mm board, box 35 mm high').P).height.toFixed(1), 35);
});
test('a box that is there grows for a board with its height, is never made too low for it, and the check holds the lid against it', () => {
  for (const [start, t] of [[wizardProject({ name: 'Box' }), 'make the box fit a 90 x 50 x 20 mm board'], [ask('box 100 x 60 x 30 mm').P, 'board 90 x 50 x 20 mm'], [ask('box for a 90 x 50 mm pcb').P, 'the board is 20 mm high with its parts'], [ask('box 100 x 60 x 30 mm').P, 'it is for a board of 90 x 50 x 20 mm']]) {
    const { r, P } = ask(t, start); assert.match(r.say, /the board is 90 × 50 × 20 mm/, `${t}: ${r.say}`); const q = put(P, [90, 50, 20]); assert.ok(q.hit < 0.5, t); assert.deepEqual(q.fails, [], t); assert.equal(v(P, 'pcbT'), 1.6, 'the plate itself keeps its thickness');
    const low = ask('make it 20 mm high', P).r; assert.deepEqual(low.ops, [], t); assert.match(low.say, /its lip would press on the parts of the board\. Make the box (?:30\.5|26\.5) mm high or more/); assert.match(low.say, posts(P) ? /30\.5 mm/ : /26\.5 mm/, t);
    assert.ok(put(run(P, [{ op: 'set_param', name: 'innerH', expr: '16' }]), [90, 50, 20]).fails.includes('The lid closes'), 'made lower by hand');
  }
  const P = ask('box for a 90 x 50 x 20 mm pcb').P, flat = ask('board 80 x 40 mm', P).P; assert.equal(v(flat, 'boardH'), 20, 'another outline keeps the height that was said'); const same = ask('make the board 90 x 50 x 20 mm', P).r; assert.deepEqual(same.ops, []); assert.match(same.say, /the board is 90 × 50 × 20 mm already/);
  assert.deepEqual(ask('make it 26.5 mm high', P).r.ops, [], 'the size it has is no change'); assert.match(ask('make it 26.5 mm high', P).r.say, /^Nothing changed: the box is 95\.2 × 55\.2 × 26\.5 mm already/);
});
// the first sentence of a maker: every thing, every way to join its size to it
const JOINERS = ['', ',', '.', ':', ' (', ' -', ', size', ' with size', ' with dimensions', ' that is', ', it is', ', it measures', ' measuring', ', which is', ' of'], ROWS = ['90 x 50 x 20 mm', '90x50x20mm', '9 x 5 x 2 cm', '90 mm x 50 mm x 20 mm', '90 long 50 wide 20 high', 'length 90 width 50 height 20'];
test('a size said with a board is the board\'s, whatever stands between them; the size of any other thing is asked about; only the box\'s own size is the box\'s', () => {
  const near = (l, w, what) => l.forEach((v, i) => assert.ok(Math.abs(v - w[i]) < 0.06, `${what}: ${l}`)); let n = 0, k = 0;
  for (const head of ['box for my', 'case for a', 'make a box for the', 'i need a small enclosure for my', 'box to hold a']) for (const j of JOINERS) {
    const row = ROWS[k++ % ROWS.length], tail = j === ' (' ? ')' : '';
    for (const thing of ['pcb', 'board', 'circuit board', 'esp32 board', 'raspberry pi 4', 'arduino uno']) { const t = `${head} ${thing}${j} ${row}${tail}`, { r, P } = ask(t); assert.ok(r.start, `${t}: ${r.say}`); near([v(P, 'pcbL'), v(P, 'pcbW'), v(P, 'boardH')], [90, 50, 20], t); assert.match(r.say, /It holds a board of 90 × 50 mm, 20 mm high/, t); n++; }
    for (const thing of ['battery', 'relay module', 'power bank', 'tools', 'deck of cards']) { const t = `${head} ${thing}${j} ${row}${tail}`, { r } = ask(t); assert.ok(!r.start && r.choices.length === 2, `${t}: ${r.say}`); assert.match(r.say, /Is 90 × 50 × 20 mm the size of the box, or of what goes in it\?/, t); n++; }
  }
  for (const thing of ['pcb', 'battery', 'tools']) for (const t of [`box 90 x 50 x 20 mm for my ${thing}`, `a 90 x 50 x 20 mm box for my ${thing}`, `box of 90 x 50 x 20 mm for a ${thing}`, `box for my ${thing}, 90 x 50 x 20 mm outside`, `box for my ${thing}, outside size 90 x 50 x 20 mm`]) { const { r, P } = ask(t); assert.ok(r.start, `${t}: ${r.say}`); near(Object.values(boxSizes(P)), [90, 50, 20], t); n++; }
  assert.ok(n > 500, `${n} sentences`); const { P } = ask('box for my board, 90 x 50 x 20 mm'); assert.ok(put(P, [90, 50, 20]).hit < 0.5);
});
test('posts stand only where the holes are said, or where posts are asked for, and the card says which', () => {
  const at = (P) => [v(P, 'standoffH') > 0 && posts(P), v(P, 'holeInset')], made = (t, P) => { const a = ask(t, P); assert.ok(a.r.ops.length || a.r.start, `${t}: ${a.r.say}`); assert.doesNotMatch(a.r.say, /Not used/, t); return a; };
  const none = made('box for a 90 x 50 x 20 mm pcb'); assert.equal(posts(none.P), false); assert.match(none.r.say, /Say where its holes are and I add the posts\./);
  for (const [t, inset] of [['box for a 90 x 50 x 20 mm pcb with mounting holes 3.5 mm from the edges', 3.5], ['box for a 90 x 50 x 20 mm pcb, 4 holes 3 mm in from each corner', 3], ['box for a 90 x 50 x 20 mm pcb, holes at 84 x 44 mm', 3]]) { const a = made(t); assert.deepEqual(at(a.P), [true, inset], t); assert.match(a.r.say, /under its holes/, t); assert.ok(put(a.P, [90, 50, 20]).hit < 0.5, t); assert.deepEqual(put(a.P, [90, 50, 20]).fails, [], t); }
  for (const [t, inset] of [['the holes are 3 mm from the edges', 3], ['holes 4 mm from the edges', 4], ['4 m2.5 holes 3 mm in from each corner', 3], ['add posts', 3.5]]) { const a = made(t, none.P); assert.deepEqual(at(a.P), [true, inset], t); assert.match(a.r.say, t === 'add posts' ? /assumed.*Say where its holes are/ : /under its holes/, t); assert.deepEqual(put(a.P, [90, 50, 20]).fails, [], t); }
  const grid = made('the mounting holes are 80 x 42 mm apart', none.P).P, f = grid.features.find((x) => x.type === 'standoff'); assert.deepEqual(f.pos.slice(0, 2).map((e) => +fieldValue(grid, e, 0)), [40, 21]); assert.match(ask('where are the posts', grid).r.say, /5 mm in from the ends of the board and 4 mm in from its sides/); assert.deepEqual(made('holes 3 mm from the edges', grid).P.features.find((x) => x.type === 'standoff').pos[1], 'pcbW/2 - holeInset');
  for (const t of ['my board has no holes', 'no posts', 'remove the posts', 'without standoffs']) { const a = made(t, grid); assert.equal(posts(a.P), false, t); assert.match(a.r.say, /the posts are out/, t); }
  assert.match(ask('box for a 90 x 50 x 20 mm pcb, holes 95 x 40 mm apart').r.say, /do not fit on a board/); assert.match(ask('holes 1 mm from the edges', none.P).r.say, /run off the board/); assert.deepEqual(ask('add a hole 5 mm from the edge', none.P).r.ops, []);
});
test('an opening that is asked for is said, with its wall; words that stayed unused keep their numbers', () => {
  for (const [t, side, wall] of [['box for pcb 80 x 60 mm, usb-c on the left', '-1*outL/2', 'left'], ['box for a pcb 80 x 60 mm with usb on the right side', '1*outL/2', 'right'], ['box for a pcb 80 x 60 mm with a usb-c port at the back', '1*outW/2', 'back'], ['box for a pcb 80 x 60 mm with usb c', '-1*outW/2', 'front']]) { const { r, P } = ask(t), f = P.features.find((x) => x.name === 'USB-C'); assert.ok(f.pos.includes(side), `${t}: ${f.pos}`); assert.match(r.say, new RegExp(`An opening for a USB-C plug is in the ${wall} wall`), t); assert.doesNotMatch(r.say, /Not used/, t); }
  assert.match(ask('box 100 x 60 x 30 mm with a 3.5 mm jack').r.say, /Not used: "[^"]*3\.5/);
});
test('another board: the posts stay where they fit and are said, and go where they do not', () => {
  const start = (...t) => { let P = null, r = null; for (const x of t) { r = localPlan(x, P || emptyProject(), { bodies: [] }); if (r.start || r.ops.length) P = applyOps(r.start || P, r.ops, { actor: 'user' }).project; } const sc = makeScope(P.params), post = P.features.find((f) => f.type === 'standoff'); return { say: r.say, h: sc.ev('standoffH'), at: post.pos.slice(0, 2).map((x) => sc.ev(x)), on: !post.suppressed }; };
  const a = start('box for a 90 x 60 x 20 mm pcb', 'the holes are at 82 x 20 mm', 'the board is 90 x 50 mm'); assert.match(a.say, /four posts stand 4 mm in from its ends and 20 mm in from its sides, as before\. If its holes are elsewhere, say where/); assert.deepEqual(a.at, [41, 5]);
  const b = start('box for a 90 x 60 x 20 mm pcb', 'the holes are at 82 x 20 mm', 'the board is 90 x 30 mm'); assert.match(b.say, /The posts do not fit on this board, so they are out\. Say where its holes are/); assert.equal(b.on, false); assert.equal(b.h, 0); assert.equal(b.say.match(/Say where its holes/g).length, 1);
  const c = start('box for a 90 x 60 x 20 mm pcb', 'holes 20 mm from the edges', 'the board is 90 x 30 mm with holes 3 mm from the edges'); assert.match(c.say, /the board is 90 × 30 × 20 mm/); assert.deepEqual(c.at, [42, 12]); assert.equal(c.on, true);
});
