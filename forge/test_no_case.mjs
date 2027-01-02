// A design with a body and no case round a board (the plain box and lid, one drawn box, an imported STL): the size of another thing never lands on it, a hole goes through what is really there,
// and every request is answered with a way that works on that body.   node --test test_no_case.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d/manifold.js';
import { applyOps, defaultFeature, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { materialUnder } from '../packages/core/src/material-under.js';
import { importFile, toSTL } from '../packages/core/src/io.js';
import { build } from '../packages/kernel/src/kernel.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';

const wasm = await Module(); wasm.setup(); const op = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, bodiesOf = (P) => build(P, wasm).bodies, vol = (P, n) => bodiesOf(P).find((b) => b.name === n).volume;
const block = (size = ['60', '40', '20'], body = 'Body') => { const P = emptyProject(); P.features.push(defaultFeature('box', { body, size })); return P; }, box = (o = {}) => wizardProject({ name: 'Box', ...o });
const stl = await importFile(new File([await toSTL(bodiesOf(block())).arrayBuffer()], 'bracket.stl'), ''), imported = () => { const P = emptyProject(); P.assets.a = stl; P.features.push(defaultFeature('import', { asset: 'a', name: stl.name, body: 'bracket', op: 'add' })); return P; };
const plan = (t, P) => localPlan(t, P, { bodies: bodiesOf(P) }), ANOTHER = ['add a box 10 x 10 x 10', 'add a box 10 x 10 x 10 on top', 'put a 20 x 20 x 5 mm block on top', 'cut a 10 x 10 x 5 mm pocket in the top', 'add a battery 50 x 30 x 8 mm', 'leave room for a 50 x 30 x 8 mm battery', 'the display is 50 x 30 x 3 mm', 'add a 40 x 20 mm window', 'my printer is 250 x 210 x 220 mm', 'add a second box 30 x 30 x 30', 'make another box 30 x 30 x 30 mm', 'add a tab 10 mm long', 'a logo 20 mm wide', 'it must fit a 80 x 50 x 30 mm drawer'];

test('the size of another thing changes nothing on a plain box, the wizard box or an imported model', () => {
  for (const [n, make] of [['one box', block], ['box and lid', box], ['STL', imported]]) for (const t of [...ANOTHER, ...(n === 'box and lid' ? [] : ['the board is 65 x 30 mm'])]) { const r = plan(t, make()); assert.deepEqual(r.ops, [], `${n}: ${t}: ${r.say}`); assert.doesNotMatch(r.say, /^Done/, `${n}: ${t}`); assert.doesNotMatch(r.say, /Import a board first/, `${n}: ${t}`); }
});
test('a size said of the box itself is still set: it, this, the box, its name, or a size alone', () => {
  for (const t of ['make it 80 x 50 x 30 mm', 'this should be 80 x 50 x 30 mm', 'make the box 80 x 50 x 30 mm', 'Body 80 x 50 x 30 mm', '80 x 50 x 30 mm', 'box 80 x 50 x 30 mm']) assert.deepEqual(plan(t, block()).ops.map((o) => o.set.size), [['80', '50', '30']], t);
  for (const [t, v] of [['make it 80 mm long', '80,40,20'], ['keep it 25 mm high', '60,40,25'], ['10 mm taller', '60,40,30'], ['make it twice as big', '120,80,40'], ['scale it to 50%', '30,20,10'], ['half as tall', '60,40,10']]) assert.equal(String(plan(t, block()).ops[0].set.size), v, t);
  const P = op(box(), plan('make the box 100 x 70 x 30 mm', box()).ops), b = bodiesOf(P).find((x) => x.name === 'Base').bbox; assert.deepEqual([b.max[0] - b.min[0], b.max[1] - b.min[1]].map(Math.round), [100, 70]);
});
const at = (P, name, face) => { const b = bodiesOf(P).find((x) => x.name === name).bbox, a = 'xyz'.indexOf(face[1]), point = [20, 0, 8]; point[a] = face[0] === '+' ? b.max[a] : b.min[a]; if (face === '-y') point[0] = 20; if (face[1] === 'z') { point[0] = 0; point[1] = 0; } return { kind: 'point', body: name, face, point, normal: [0, 1, 2].map((k) => (k === a ? (face[0] === '+' ? 1 : -1) : 0)) }; };
test('"add a 6 mm hole here" goes right through what is there, and says how thick it is', () => {
  const ring = (d, t) => Math.PI * (d / 2) ** 2 * t, near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.02 * b + 0.3, `${what}: ${a.toFixed(1)} of ${b.toFixed(1)} mm³`);
  for (const wall of [1.6, 2, 3, 4]) { const P = box({ wall }), f = at(P, 'Base', '-y'), r = planFocus('add a 6 mm hole here', f, P, { bodies: bodiesOf(P) }); near(vol(P, 'Base') - vol(op(P, r.ops), 'Base'), ring(6, wall), `${wall} mm wall`); assert.match(r.say, new RegExp(`through the front wall of Base\\. The wall there is ${wall} mm`)); }
  for (const make of [() => block(['40', '40', '20'], 'bracket'), imported]) { const P = make(), r = planFocus('add a 6 mm hole here', at(P, 'bracket', '+z'), P, { bodies: bodiesOf(P) }); near(vol(P, 'bracket') - vol(op(P, r.ops), 'bracket'), ring(6, 20), 'a 20 mm block'); assert.match(r.say, /bracket is 20 mm thick there/); }
  const P = block(), blind = planFocus('add a 6 mm hole here 5 mm deep', at(P, 'Body', '+z'), P, { bodies: bodiesOf(P) }); near(vol(P, 'Body') - vol(op(P, blind.ops), 'Body'), ring(6, 5), '5 mm deep'); assert.match(blind.say, /5 mm deep into/);
  const Q = box({ wall: 4 }), w = planFocus('cut a 12 by 6 mm window here', at(Q, 'Base', '-y'), Q, { bodies: bodiesOf(Q) }); near(vol(Q, 'Base') - vol(op(Q, w.ops), 'Base'), 12 * 6 * 4, 'a window in a 4 mm wall');
  const v = planFocus('add vents here', at(Q, 'Base', '-y'), Q, { bodies: bodiesOf(Q) }), area = +/about (\d+) mm²/.exec(v.say)[1]; near(vol(Q, 'Base') - vol(op(Q, v.ops), 'Base'), area * 4, 'vents in a 4 mm wall');
});
test('when nobody can say how thick it is, the hole goes through everything, and says so', () => {
  const P = block(), r = planFocus('add a 6 mm hole here', at(P, 'Body', '+z'), P, { bodies: [] }); assert.equal(r.ops[0].feature.depth, '0'); assert.match(r.say, /could not be measured, so it goes through everything/); assert.ok(Math.abs(vol(P, 'Body') - vol(op(P, r.ops), 'Body') - Math.PI * 9 * 20) < 5);
  assert.deepEqual(planFocus('make it 3 mm thick here', at(P, 'Body', '+z'), P, { bodies: [] }).ops, []);
});
test('what is under a spot: the plastic there, more on a curved wall, never the wall that runs along the cut', () => {
  const P = emptyProject(); P.features.push(defaultFeature('cylinder', { body: 'C', d: '40', h: '30' })); const c = bodiesOf(P)[0], y = c.bbox.min[1], m = materialUnder(c, [0, y, 5], '-y', { w: 10 }); assert.ok(Math.abs(m.thick - 40) < 0.2 && m.through >= m.thick);
  const W = bodiesOf(box({ wall: 2 })).find((b) => b.name === 'Base'), edge = materialUnder(W, [W.bbox.min[0] + 4, W.bbox.min[1], 8], '-y', { w: 6 }); assert.ok(Math.abs(edge.thick - 2) < 0.3 && edge.through < 5, JSON.stringify(edge));
  assert.equal(materialUnder(W, [500, 0, 0], '-y'), null); assert.equal(materialUnder(null, [0, 0, 0], '-y'), null);
});
test('a hole goes where a person points, on any body, and the sentence offered does it', () => {
  for (const [n, make, name] of [['one box', block, 'Body'], ['box and lid', box, 'Base'], ['STL', imported, 'bracket']]) for (const [t, kind] of [['add a 10 mm hole on the front', 'hole'], ['add a hole for a button on the lid', 'hole'], ['make a 20 x 10 mm window in the top', 'rect_hole'], ['add a slot', 'slot_hole'], ['add feet', 'standoff'], ['add four screw bosses', 'standoff'], ['add a rib', 'box'], ['add vents on the lid', 'slot']]) {
    const P = make(), r = plan(t, P); assert.deepEqual(r.ops, [], t); assert.match(r.say, /where you point: tap the/, `${n}: ${t}: ${r.say}`); assert.doesNotMatch(r.say, /no part is called|Import a board/); assert.equal(r.refused, true);
    const say = /say "([^"]+)"/.exec(r.say)[1], f = at(P, name, '-y'); f.point[2] = name === 'Base' ? 8 : (bodiesOf(P)[0].bbox.min[2] + bodiesOf(P)[0].bbox.max[2]) / 2; f.point[0] = 0; const g = planFocus(say, f, P, { bodies: bodiesOf(P) }); assert.equal(g.ops.length, 1, `${n}: ${say}: ${g.say}`); assert.equal(g.ops[0].feature.type, kind, `${t} -> ${say}`); op(P, g.ops);
  }
  assert.match(plan('add a 10 mm hole on the front', box()).say, /"add a 10 mm hole here"/);
});
test('everyday wishes on a body without a case get their own answer', () => {
  const says = (P, l) => { for (const [t, re] of l) { const r = plan(t, P()); assert.match(r.say, re, `${t}: ${r.say}`); assert.doesNotMatch(r.say, /Import a board first|no part (?:is )?called/, t); } };
  says(box, [['make the lid thicker', /the lid is 3 mm thick \(was 2 mm\)/], ['make the lid 4 mm thick', /the lid is 4 mm thick/], ['make the floor thicker', /the floor is 3 mm thick/], ['split it into two halves', /in two parts already/], ['move the lid up 20 mm', /To move the lid, select it and choose Move/], ['delete it', /Delete which one\?/], ['design an enclosure', /a case already/], ['add a handle', /Choose a shape in the Draw menu/]]);
  says(imported, [['split it in half', /choose Split in the Modify menu/], ['rotate it 90 degrees', /choose Rotate/], ['make it 100 mm long', /imported model.*choose Scale/], ['hollow it with 2 mm walls', /An imported STL can't be hollowed\. Import it as STEP\./], ['round the edges 2 mm', /An imported STL can't be .*Import it as STEP/], ['design an enclosure around it', /Forge designs a case round a board/]]);
  { const I = imported(); assert.deepEqual(bodiesOf(op(I, plan('delete it', I).ops)), [], 'the one body there is'); } assert.equal(plan('make 3 copies', block()).ops[0].feature.type, 'pattern_body');
  const P = op(box(), plan('make the lid thicker', box()).ops); assert.ok(vol(P, 'Lid') > vol(box(), 'Lid') * 1.1);
  const two = plan('add a 10 mm hole and make it red', box()); assert.equal(two.ops.length, 2); assert.match(two.say, /Not done: A hole goes where you point/); assert.doesNotMatch(two.say, /^Nothing changed/);
});
test('a step that cannot be built with exact curves is named', () => {
  const P = block(); P.features.push(defaultFeature('transform', { body: 'Body', mode: 'twist', name: 'Twist', amount: '20' })); assert.match(plan('hollow it with 2 mm walls', P).say, /can't be hollowed while "Twist" is in the design/);
});
