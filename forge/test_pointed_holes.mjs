// Holes at the spot that was pointed at: they go through that wall and no other, however many are asked for at one place, and a pattern said in distances is a pattern of holes, never one window of that size.
// node --test test_pointed_holes.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d/manifold.js';
import { applyOps, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { build } from '../packages/kernel/src/kernel.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';

const wasm = await Module(); wasm.setup(); const { Manifold, Mesh } = wasm, bodiesOf = (P) => build(P, wasm).bodies, body = (P, n) => bodiesOf(P).find((b) => b.name === n);
const solid = (b) => { const q = new Mesh({ numProp: 3, vertProperties: new Float32Array(b.mesh.pos), triVerts: new Uint32Array(b.mesh.idx) }); q.merge(); return new Manifold(q); };
const box = localPlan('box 160 x 100 x 60 mm', emptyProject(), { bodies: [] }), BOX = applyOps(box.start || emptyProject(), box.ops, { actor: 'user' }).project;
const spot = (P, name, face, o = {}) => { const b = body(P, name).bbox, a = 'xyz'.indexOf(face[1]), point = [0, 1, 2].map((k) => o['xyz'[k]] ?? (b.min[k] + b.max[k]) / 2); point[a] = face[0] === '+' ? b.max[a] : b.min[a]; return { kind: 'point', body: name, face, point, normal: [0, 1, 2].map((k) => (k === a ? (face[0] === '+' ? 1 : -1) : 0)) }; };
const say = (t, P, f) => { const r = planFocus(t, f, P, { bodies: bodiesOf(P) }); return { r, P: r.ops.length ? applyOps(P, r.ops, { actor: 'user' }).project : P }; };
const mine = (P) => P.features.filter((f) => /^(?:hole|rect_hole|slot|slot_hole)$/.test(f.type)), near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.03 * b + 0.3, `${what}: ${a.toFixed(1)}, expected ${b.toFixed(1)} mm³`);

test('a second hole, a window or vents where a hole is already never cut the wall behind', () => {
  const miss = (P, y) => { const s = Manifold.cube([60, 2, 40], true).translate([0, y, 30]), r = 60 * 2 * 40 - solid(body(P, 'Base')).intersect(s).volume(); s.delete(); return r; };
  for (const face of ['-y', '+y']) for (const first of ['add a 5 mm hole here', 'add a 20 mm hole here', 'cut a 14 by 7 mm hole here']) for (const second of ['add an 8 mm hole here', 'add vents here', 'cut a 30 x 20 mm hole here', 'add a slot here', 'add 4 holes of 4 mm, 30 x 20 mm apart here']) {
    const at = spot(BOX, 'Base', face, { z: 30 }), a = say(first, BOX, at), b = say(second, a.P, at), what = `${face}: ${first}, then ${second}`, there = face === '-y' ? -49 : 49;
    assert.ok(b.r.ops.length, `${what}: ${b.r.say}`); assert.ok(miss(b.P, there) > 20, `${what}: the wall in front is cut`); assert.ok(miss(b.P, -there) < 0.5, `${what}: ${miss(b.P, -there).toFixed(0)} mm³ gone from the wall behind`);
  }
  const all = say('add a 6 mm hole here, right through everything', BOX, spot(BOX, 'Base', '-y', { z: 30 })); assert.ok(miss(all.P, 49) > 50, 'asked for, it goes on through the wall behind'); assert.match(all.r.say, /goes on through everything behind it/);
});
test('where there is no wall at the spot, nothing is cut, and it says why', () => {
  const at = { ...spot(BOX, 'Base', '-y', { z: 30 }), point: [0, -90, 30] }; for (const t of ['add a 5 mm hole here', 'cut a 14 by 7 mm hole here']) { const { r } = say(t, BOX, at); assert.deepEqual(r.ops, [], t); assert.match(r.say, /there is no wall where you pointed/, t); }
});

const PATTERNS = [ // what is said, pointing at the middle of the bottom: how many, how wide, how far apart
  ['add a VESA 75 x 75 hole pattern here', 4, 4.5, [75, 75]], ['vesa 75', 4, 4.5, [75, 75]], ['add mounting holes for a 92 x 72 mm pattern', 4, 3.4, [92, 72]], ['add 4 4 mm holes in a 80 x 60 pattern here', 4, 4, [80, 60]], ['add 4 holes of 5 mm, 80 x 60 mm apart here', 4, 5, [80, 60]],
  ['add 4 mounting holes 100 x 60 mm', 4, 3.4, [100, 60]], ['4 holes M4 on a 100 x 60 grid', 4, 4.5, [100, 60]], ['add a 3 x 3 grid of 4 mm holes here', 9, 4, [10, 10]], ['add four 3.4 mm holes in the corners', 4, 3.4, null], ['add a hole in each corner', 4, 3.4, null], ['add 4 screw holes 5 mm from the corners', 4, 3.4, [150, 90]],
];
test('a pattern said in distances is that many round holes, that far apart, never one window of that size', () => {
  const at = spot(BOX, 'Base', '-z'), v0 = body(BOX, 'Base').volume;
  for (const [t, n, d, gap] of PATTERNS) {
    const { r, P } = say(t, BOX, at), f = mine(P); assert.equal(f.length, 1, `${t}: ${r.say}`); assert.equal(f[0].type, 'hole', t); assert.equal(+f[0].d, d, t); assert.equal(f[0].patN * f[0].patN2, n, t);
    if (gap) assert.deepEqual([+f[0].patD[0], +f[0].patD2[1]], gap, t); near(v0 - body(P, 'Base').volume, n * Math.PI * (d / 2) ** 2 * 2, t); assert.match(r.say, new RegExp(`Added ${n} holes of ${d} mm`), t);
  }
});
test('a pattern stays on its face: turned or moved when that fits, refused when it cannot', () => {
  const mid = spot(BOX, 'Base', '-z'), turned = say('add a 60 x 140 mm pattern of 4 mm holes', BOX, mid); assert.match(turned.r.say, /turned a quarter/); assert.deepEqual([+mine(turned.P)[0].patD[0], +mine(turned.P)[0].patD2[1]], [140, 60]);
  const off = say('add 4 mounting holes 100 x 60 mm', BOX, spot(BOX, 'Base', '-z', { x: 50, y: 20 })); assert.match(off.r.say, /25 mm from your spot/); near(body(BOX, 'Base').volume - body(off.P, 'Base').volume, 4 * Math.PI * 1.7 ** 2 * 2, 'all four are on the face');
  const big = say('add a 300 x 200 mm hole pattern', BOX, mid); assert.deepEqual(big.r.ops, []); assert.match(big.r.say, /do not fit/);
  const bare = say('add mounting holes here', BOX, mid); assert.deepEqual(bare.r.ops, []); assert.match(bare.r.say, /how far apart are they\?/);
});
test('a row on an upright wall lies level; a pattern asked for again replaces the one there', () => {
  for (const [face, k] of [['-y', 0], ['+x', 1]]) { const f = mine(say('add two 3.5 mm holes 40 mm apart here', BOX, spot(BOX, 'Base', face, { z: 30 })).P)[0]; assert.equal(f.patN, '2'); assert.equal(Math.abs(+f.patD[k]), 40, `${face}: ${f.patD}`); assert.equal(+f.patD[2], 0, `${face}: level`); }
  const at = spot(BOX, 'Base', '-z'), a = say('add 4 holes of 4 mm, 80 x 60 mm apart here', BOX, at), b = say('add 4 holes of 5 mm, 80 x 60 mm apart here', a.P, at); assert.equal(mine(b.P).length, 1, b.r.say); assert.equal(+mine(b.P)[0].d, 5);
});
test('with nothing pointed at, each pattern asks for the spot, in words that then do it', () => {
  const at = spot(BOX, 'Base', '-z');
  for (const [t, n, d] of PATTERNS.filter(([x]) => /hole/.test(x))) {
    const r = localPlan(t.replace(/ here$/, ''), BOX, { bodies: bodiesOf(BOX) }); assert.deepEqual(r.ops, [], t); const next = /then say "([^"]+)"/.exec(r.say); assert.ok(next, `${t}: ${r.say}`);
    const f = mine(say(next[1], BOX, at).P); assert.equal(f.length, 1, next[1]); assert.deepEqual([f[0].patN * f[0].patN2, +f[0].d], [n, d], `${t} -> ${next[1]}`);
  }
});
test('a hole or an opening for a thing whose size is not known is asked for, never guessed', () => {
  const at = spot(BOX, 'Base', '-y', { z: 30 });
  for (const t of ['add a hole for a PG9 cable gland here', 'add a hole for a barrel jack here', 'add a knob hole here', 'add an opening here']) { const { r } = say(t, BOX, at); assert.deepEqual(r.ops, [], t); assert.match(r.say, /[Hh]ow large should /, t); assert.match(r.say, /Say the size, like "/, t); }
  for (const [t, w, h] of [['add an opening 9 x 3.5 mm here', 9, 3.5], ['add a usb-c opening here', 9.5, 3.4], ['add a 40 x 30 mm window for a display', 40, 30]]) { const f = mine(say(t, BOX, at).P); assert.deepEqual(f.map((x) => [x.type, +x.w, +x.h]), [['rect_hole', w, h]], t); }
  for (const t of ['add a red hole here', 'add a small round hole here', 'add another hole here']) assert.equal(mine(say(t, BOX, at).P).length, 1, `${t}: only how it looks is said, so it is a hole`);
  assert.deepEqual(mine(say('add a hole for an M4 screw here', BOX, at).P).map((f) => +f.d), [4.5]);
});
test('a thin box of its own walls: a hole in the floor of a wizard box stops at the floor', () => {
  for (const wall of [1.6, 3]) { const P = wizardProject({ name: 'Box', wall }), at = spot(P, 'Base', '-z', { x: 5, y: 5 }), a = say('add a 4 mm hole here', P, at), b = say('add a 7 mm hole here', a.P, at); near(body(P, 'Lid').volume - body(b.P, 'Lid').volume + 1, 1, 'the lid is whole'); assert.equal(mine(b.P).length, mine(P).length + 1); }
});
