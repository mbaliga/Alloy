// The sides of a design, said the same way everywhere: the names of the views, the words of a move, the faces of a case, the way it stands on the print bed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { SIDE_AXES, frameOfProject, toModel, fromModel, sideOf, sideWord, faceWordIn, moveIn } from '../packages/core/src/sides.js';
import { caseOrient } from '../packages/core/src/print-orient.js';
import { starterProject } from './src/starter.js';
import { VIEW_DIRS, viewDirIn, axisViews, shiftInto } from './src/viewnav.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';

const apply = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, CASE = apply(starterProject(), [{ op: 'design_enclosure' }]);

test('the top of a case is the side its lid of vents is on, and the view called Top looks at it; a plain part keeps z up', () => {
  assert.equal(frameOfProject(CASE), 'case'); assert.equal(frameOfProject({ features: [{ type: 'box' }] }), 'part');
  for (const frame of ['case', 'part']) for (const [word, dir] of Object.entries(SIDE_AXES[frame])) {
    assert.equal(sideOf(word, frame), dir); assert.equal(sideWord(dir, frame), word);
    const from = viewDirIn(word, frame), k = 'xyz'.indexOf(dir[1]); assert.ok(VIEW_DIRS[word], word);
    assert.equal(from.findIndex((v) => Math.abs(v) === Math.max(...from.map(Math.abs))), k, `${frame}: the ${word} view looks along ${dir[1]}`); assert.equal(Math.sign(from[k]), dir[0] === '+' ? 1 : -1, `${frame}: ${word} is seen from its own side`);
    const v = axisViews(dir[1], frame); assert.equal(dir[0] === '+' ? v.pos : v.neg, word, 'the arrows of the axis triad go to the same view');
  }
  assert.deepEqual([faceWordIn('+y', CASE), faceWordIn('+x', CASE), faceWordIn('+z', CASE)], ['top', 'back', 'right']);
  assert.deepEqual(fromModel(toModel([1, 2, 3], 'case'), 'case'), [1, 2, 3]);
});

test('up, left and back move along the sides with those names, for a part, a tapped part and an opening', () => {
  for (const [say, word] of [['up', 'top'], ['down', 'bottom'], ['left', 'left'], ['right', 'right'], ['back', 'back'], ['forward', 'front']]) {
    const m = moveIn(`move it ${say}`, 'case'), dir = SIDE_AXES.case[word]; assert.equal((m.sign > 0 ? '+' : '-') + m.key.slice(-1), dir, say);
    const o = localPlan(`move the hdmi connector ${say} 2 mm`, CASE).ops.find((x) => x.op === 'move_part'); assert.equal(o['d' + dir[1]], dir[0] === '+' ? 2 : -2, `${say}: ${JSON.stringify(o)}`);
    const i = CASE.assets['asm-starter'].parts.findIndex((p) => p.name === 'MINI_HDMI'), p = planFocus(`move this part ${say} 2 mm`, { kind: 'part', asset: 'asm-starter', i, name: 'MINI_HDMI', tag: 'component' }, CASE, {}).ops[0]; assert.equal(p['d' + dir[1]], dir[0] === '+' ? 2 : -2, `tapped, ${say}`);
  }
});

test('a drop direction, an edge and the print bed use the same names', () => {
  const drop = (t) => localPlan(t, CASE).ops.find((o) => o.op === 'ext_set').value.preset_dir;
  assert.equal(drop('drop it 1 m onto its top'), '+y'); assert.equal(drop('drop it 1 m onto its left side'), '-z'); assert.equal(drop('drop it 1 m'), '-y');
  const f = localPlan('round the top edges of the lid 1 mm', CASE).ops.find((o) => o.op === 'add_feature').feature; assert.equal(f.edges, 'top'); assert.equal(f.up, 'y', 'the top edges of a case are at +y');
  assert.equal(localPlan('round the top edges 1 mm', apply({ ...CASE, features: [], assets: {} }, [{ op: 'add_feature', feature: { type: 'box', name: 'Block', body: 'Body', size: ['20', '20', '20'], pos: ['0', '0', '0'] } }])).ops.find((o) => o.op === 'add_feature').feature.up, undefined, 'of a plain part at +z');
  assert.equal(caseOrient(CASE, 'Shell').label, 'rear face down'); assert.equal(caseOrient(apply(CASE, [{ op: 'design_enclosure', architecture: 'clamshell' }]), 'Shell').label, 'bottom face down');
});
test('a part picked behind a sheet slides into the free band, no further than it has to', () => {
  const band = { left: 40, right: 350, top: 80, bottom: 400 };
  assert.deepEqual(shiftInto({ x: 200, y: 200 }, band), [0, 0]); assert.deepEqual(shiftInto({ x: 200, y: 600 }, band), [0, -360]); assert.deepEqual(shiftInto({ x: 10, y: 240 }, band), [30, 0]); assert.deepEqual(shiftInto({ x: 400, y: 20 }, band), [-50, 220]);
});
