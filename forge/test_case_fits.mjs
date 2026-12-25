// Cases that have to pass the exact check whatever was asked of them: much space round the parts, a tapered or patterned body in two halves, extra room round one part after the design
// (exact checks on the mesh stand-in).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advises } from '../packages/core/src/labels.js';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { generateClamshell } from '../packages/core/templates/pcb-enclosure/clamshell.js';
import { standInSession, standIn as k } from './tools/standin/kernel.mjs';

const S = standInSession(), run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, B = starterProject(), design = (o) => run(B, { op: 'design_enclosure', ...o });
async function judged(P) { const b = await S.build(P), c = S.check(b.id, {}); S.dispose(b.id); return { b, checks: c.checks, bad: [...Object.values(b.status).filter((s) => s.ok === false).map((s) => s.error), ...c.checks.filter((x) => !x.pass && !advises(x)).map((x) => `${x.label}: ${x.detail}`)] }; }
const spec = (P) => P.features.find((f) => f.type === 'enclosure').spec;

test('a sliding lid holds the board down however much space is asked for round the parts', async () => {
  for (const clearance of [0.3, 1, 2, 3, 4]) assert.deepEqual((await judged(design({ architecture: 'slide', clearance }))).bad, [], `${clearance} mm`);
  const r = localPlan('a roomy case with a sliding lid', B), d = applyOps(B, r.ops, { actor: 'user' }); assert.deepEqual((await judged(d.project)).bad, []); assert.ok(d.log.some((l) => /2 mm over the tallest part, not 3/.test(l)), d.log.join('|'));
});
test('two halves pass in every style, and the pattern never cuts through the lid beside the lip', async () => {
  for (const architecture of ['clamshell', 'snap']) for (const style of ['monolith', 'bullet', 'cell']) assert.deepEqual((await judged(design({ architecture, style }))).bad, [], `${architecture} ${style}`);
  // the skin of the lid over the groove: as much of it with the pattern as without
  const skin = (style) => { const P = design({ architecture: 'clamshell', style }), f = P.features.find((x) => x.type === 'enclosure'), g = generateClamshell(k, P.pcb, { ...f.spec, wall: +f.wall, clearance: +f.clearance, style, fastener: f.fastener }), hw = f.spec.stations.monolith[1][1]; return k.volume(g.cap.intersect(k.box(-15, 15, 1.8, 3.2, -hw - 1, -hw + 0.65))); };
  assert.ok(Math.abs(skin('cell') - skin('monolith')) < 1e-6 && skin('cell') > 20, 'the lid is whole over the groove');
});
test('extra room round one part fits the case again as it was designed: screws, snaps, rails and size level included', async () => {
  for (const o of [{}, { compact: 2 }, { architecture: 'clamshell' }, { architecture: 'snap' }, { architecture: 'slide' }]) for (const mm of [0.5, 2]) {
    const D = design(o), Q = run(D, { op: 'set_part_clearance', part: 'MINI_HDMI', mm }); assert.deepEqual((await judged(Q)).bad, [], `${JSON.stringify(o)} ${mm} mm`); assert.equal(spec(Q).compact.level, spec(D).compact.level);
  }
});
test('an opening past the rim of the plate leaves no crumb of it behind', async () => {
  const { projectFromParts } = await import('./tools/synth-boards.mjs');
  const P = run(projectFromParts([['BOARD', [-38.58, 38.58, -16.98, 16.98, 0, 1.6]], ['USB_A', [35.69, 43.05, -15.95, -3.88, 1.6, 15.34]], ['CHIP', [-14, -7.5, -15.5, -5.5, 1.6, 15.7]]], 'tall plug at the rear corner'), { op: 'design_enclosure', compact: 1 }), r = await judged(P);
  assert.deepEqual(r.bad, []);
});
