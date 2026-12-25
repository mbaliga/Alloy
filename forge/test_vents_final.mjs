// Vents are what is open in the finished case: a patch goes under the slots it lies over, a boss that fills some is said and taken off, a skin left over a slot is no opening, and
// every heat analysis gets the openings measured on the built bodies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { ventsFromFeatures, coveredText, TE_ID } from '../packages/core/src/vents.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { frameOfProject, sideOf } from '../packages/core/src/sides.js';
import { starterProject } from './src/starter.js';
import { planFocus } from './src/local-focus.js';
import { FEATURE_ITEMS, withWall } from './src/tools.js';
import { standInSession } from './tools/standin/kernel.mjs';

const S = standInSession(), run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, design = (o = {}) => run(starterProject(), [{ op: 'design_enclosure', ...o }]);
const sum = (P, b) => ventsFromFeatures(P, b, { final: !!b });
const topBody = (P, b) => { const e = P.features.find((f) => f.type === 'enclosure'), two = e.architecture && e.architecture !== 'sleeve'; return b.bodies.find((x) => x.name === (two ? e.capBody || 'Cap' : e.body || 'Shell')); };

test('what the steps say and what the built case has are the same area, in every kind of case, style and wall', async () => {
  for (const [architecture, styles] of [['sleeve', ['monolith', 'bullet', 'cell', 'organic']], ['clamshell', ['monolith', 'bullet', 'cell']], ['snap', ['monolith', 'cell']], ['slide', ['monolith']]]) for (const style of styles) for (const wall of [1.6, 3.2]) {
    const P = design({ architecture, style, wall }), b = await S.build(P), a = sum(P), m = sum(P, b); S.dispose(b.id);
    assert.ok(a.count >= 10, `${architecture} ${style}`); assert.deepEqual([m.count, m.total_mm2], [a.count, a.total_mm2], `${architecture} ${style} ${wall}`);
  }
});
test('"thicker here" over the vents keeps them open; a boss over them says how many it covers, and the heat analyses get what is left', async () => {
  for (const architecture of ['sleeve', 'clamshell', 'slide']) {
    const P = design({ architecture }), b0 = await S.build(P), body = topBody(P, b0), row = P.features.find((f) => f.type === 'slot'), y = body.bbox.max[1], at = [+row.pos[0] + 2.5 * +row.patD[0], y, +row.pos[2]], bodies = b0.bodies.map((x) => ({ name: x.name, bbox: x.bbox })); S.dispose(b0.id);
    const f = { kind: 'point', point: at, face: '+y', normal: [0, 1, 0], body: body.name, name: body.name }, full = sum(P).total_mm2;
    const t = planFocus('thicker here', f, P, { bodies }); assert.equal(t.ops[0].op, 'add_feature', t.say); const T = run(P, t.ops), bT = await S.build(T), mT = sum(T, bT); S.dispose(bT.id);
    assert.ok(Math.abs(mT.total_mm2 - full) < 1 && Math.abs(sum(T).total_mm2 - full) < 1, `${architecture}: open ${mT.total_mm2} of ${full}`); assert.doesNotMatch(t.say, /covers/);
    const s = planFocus('add a boss here', f, P, { bodies }); assert.match(s.say, /It covers \d of the \d+ openings of "Vents/, s.say); const B = run(P, s.ops), bB = await S.build(B), mB = sum(B, bB);
    assert.ok(mB.total_mm2 < full - 10, `${architecture}: ${mB.total_mm2} of ${full}`); assert.ok(Math.abs(mB.total_mm2 - sum(B).total_mm2) < 8, `the steps say ${sum(B).total_mm2}, the case has ${mB.total_mm2}`); assert.match(mB.skipped.join('|'), /filled or covered/);
    B.ext = { ...(B.ext || {}), [TE_ID]: { vents: sum(P).vents, vents_source: 'auto' } }; // a list from before the boss
    for (const analysis of ['enclosure', 'thermal-3d', 'airflow']) { const v = prepareInput(B, bB, { analysis }).project.ext[TE_ID].vents; assert.ok(Math.abs(v.reduce((q, x) => q + x.area_mm2, 0) - mB.total_mm2) < 0.5, analysis); }
    assert.equal(B.ext[TE_ID].vents.length, sum(P).vents.length, 'the document itself is not touched by an analysis'); S.dispose(bB.id);
  }
});
test('a shape Forge does not read as a box or a column is seen in the finished case', async () => {
  const P = design(), row = P.features.find((f) => f.type === 'slot'), b0 = await S.build(P), y = b0.bodies[0].bbox.max[1]; S.dispose(b0.id);
  const Q = run(P, [{ op: 'add_feature', feature: { type: 'sphere', name: 'Knob', body: 'Shell', op: 'add', d: '14', pos: [String(+row.pos[0] + 2 * +row.patD[0]), String(y), row.pos[2]] } }]), b = await S.build(Q), m = sum(Q, b); S.dispose(b.id);
  assert.ok(m.total_mm2 < sum(P).total_mm2 - 15, String(m.total_mm2));
});
test('Feature, Vent row goes through the wall under it, however thick, and only through that one', async () => {
  for (const wall of [1.6, 3.2, 4, 6]) {
    const P = design({ vents: false, wall }), b = await S.build(P), sh = b.bodies.find((x) => x.name === 'Shell'), item = FEATURE_ITEMS.find((x) => x.id === 'vents'), face = sideOf('top', frameOfProject(P)), a = 'xyz'.indexOf(face[1]), p = sh.bbox.max.map((v, i) => (v + sh.bbox.min[i]) / 2); p[a] = face[0] === '+' ? sh.bbox.max[a] : sh.bbox.min[a]; item.make({ point: p, axis: face, body: 'Shell' }).patD.forEach((v, k) => { p[k] -= 1.5 * +v; }); // the row runs on from its first slot: started so that its middle is on the middle of the face
   
    const f = item.make(withWall({ point: p, axis: face, body: 'Shell' }, b.bodies)); S.dispose(b.id);
    const Q = run(P, [{ op: 'add_feature', feature: f }]), q = await S.build(Q), m = sum(Q, q); S.dispose(q.id); assert.equal(m.count, 4, `${wall} mm: ${JSON.stringify(m.skipped)}`); assert.ok(m.vents.every((v) => v.face === face)); assert.equal(sum(Q).count, 4);
  }
});
test('nothing is said where nothing is covered', () => { const P = design(); assert.equal(coveredText(P, run(P, [{ op: 'add_feature', feature: { type: 'box', body: 'Shell', op: 'add', size: ['4', '4', '4'], pos: ['0', '-6', '0'] } }])), ''); });
test('both rows a design makes are open right through, for any wall, room, look and level', async () => {
  for (const o of [{}, { wall: 1.2, clearance: 0.45 }, { wall: 1 }, { wall: 3 }, { style: 'bullet' }, { style: 'cell' }, { style: 'organic' }, { compact: 2 }, { compact: 1, wall: 1.2 }, { clearance: 1.5 }]) {
    const P = applyOps(starterProject('a1'), [{ op: 'design_enclosure', asset: 'a1', power_W: 1.5, ...o }], { actor: 'user' }).project, S = standInSession(), b = await S.build(P), v = ventsFromFeatures(P, b, { final: true });
    assert.equal(v.count, 12, `${JSON.stringify(o)}: ${v.skipped}`); assert.deepEqual(v.skipped, []); S.dispose(b.id);
  }
});
