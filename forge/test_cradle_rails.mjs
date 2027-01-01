// What follows from the board sitting on rails: the space report counts the air between two facing vents, a label whose middle is over a vent is still built and judged, vents asked for at the
// rear go into the cap's plate, and a part that sits loose keeps a sleeve of its own while one on the board has none.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { cradled } from '../packages/core/templates/pcb-enclosure/generate.js';
import { starterProject } from './src/starter.js';
import { boardProject, BOARDS } from './tools/synth-boards.mjs';
import { spaceReport } from './src/space-report.js';
import { gatherSubject } from './src/report-subject.js';
import { planFocus } from './src/local-focus.js';
import { standInSession, standIn as k } from './tools/standin/kernel.mjs';

const S = standInSession(), user = { actor: 'user' }, tick = () => Promise.resolve();
const design = (P, o = {}) => applyOps(P, [{ op: 'design_enclosure', vents: true, ...o }], user).project;

test('the sampled inside of a case is its outer envelope less the walls and the cap, with vents and without: within 3 %', async () => {
  for (const [name, P] of [['starter', design(starterProject())], ['starter, no vents', design(starterProject(), { vents: false })], ['small board', design(boardProject('small sensor board (40 x 24, low parts)'))], ['large board', design(boardProject('large board (100 x 60) with a tall capacitor'))]]) {
    const b = await S.build(P), res = { ...b, bodies: b.bodies.map((x) => ({ ...x, mesh: x.view || x.mesh })) }, sub = gatherSubject(P, res, 'shell', null);
    const real = b.bodies.reduce((v, x) => v - x.volume, k.volume(S.builds.get(b.id).extra.enclosure.gen.outer)), got = (await spaceReport({ enclosure: sub.enclosure, parts: sub.parts }, { tick })).cavity.volume_mm3.value;
    assert.ok(Math.abs(got - real) < 0.03 * real, `${name}: sampled ${got}, really ${real.toFixed(1)}`); S.dispose(b.id); }
});
test('air between two openings that face each other is inside; a plain tunnel through a block is not', async () => {
  const meshOf = (s) => ({ name: 'Box', ...k.meshOf(s) }), holed = k.cutMany(k.box(0, 40, 0, 20, 0, 30), [k.box(2, 38, 2, 18, 2, 28), k.box(10, 30, -1, 21, 8, 22)]);
  const sp = await spaceReport({ enclosure: [meshOf(holed)], parts: [] }, { tick }), want = 36 * 16 * 26 + 2 * 20 * 2 * 14; assert.ok(Math.abs(sp.cavity.volume_mm3.value - want) < 0.03 * want, `${sp.cavity.volume_mm3.value} of ${want}`);
  const tunnel = k.cutMany(k.box(0, 40, 0, 20, 0, 30), [k.box(10, 30, -1, 21, 8, 22)]), t = await spaceReport({ enclosure: [meshOf(tunnel)], parts: [] }, { tick }); assert.equal(t.cavity.volume_mm3.value, 0);
});
test('a label put over a vent by hand is built, and the scorecard says it does not lie flat', async () => {
  const P0 = design(starterProject()), vent = P0.features.find((f) => f.name === 'Vents'), x = +vent.pos[0] + 2 * +vent.patD[0], P = applyOps(P0, [{ op: 'add_text', text: 'ACME', face: '+y', at: [x, 30, +vent.pos[2]] }], user).project;
  const b = await S.build(P), text = P.features.find((f) => f.type === 'text'); assert.equal(b.status[text.id].ok, true, b.status[text.id].error);
  const row = S.check(b.id).checks.find((c) => /^text "ACME": flat/.test(c.label)); assert.equal(row.pass, false); assert.match(row.detail, /off the face|the face under the label varies by/); S.dispose(b.id);
});
test('vents and holes asked for at the rear of a sleeve go into the cap, and cut it; at its thin rim a hole stays in the shell', async () => {
  const P = design(starterProject(), { vents: false }), b0 = await S.build(P), shell = b0.bodies.find((x) => x.name === 'Shell'), cap0 = b0.bodies.find((x) => x.name === 'Cap').volume, bb = { min: shell.bbox.min, max: shell.bbox.max }, mid = [bb.max[0], (bb.min[1] + bb.max[1]) / 2, 0], at = (point) => ({ kind: 'point', body: 'Shell', point, normal: [1, 0, 0], face: '+x' }), ctx = { bodies: [{ name: 'Shell', bbox: bb }] };
  for (const say of ['add vents here', 'add a 4 mm hole here']) { const r = planFocus(say, at(mid), P, ctx); assert.equal(r.ops[0].feature.body, 'Cap', say); assert.match(r.say, /of Cap/); const Q = applyOps(P, r.ops, user).project, b = await S.build(Q); assert.ok(cap0 - b.bodies.find((x) => x.name === 'Cap').volume > 10, say); S.dispose(b.id); }
  assert.equal(planFocus('add a 1 mm hole here', at([bb.max[0], bb.max[1] - 0.6, 0]), P, ctx).ops[0].feature.body, 'Shell'); S.dispose(b0.id);
});
test('a part on the board has no sleeve of its own; one that sits loose has', () => {
  const P = design(boardProject(Object.keys(BOARDS)[0])), soc = P.pcb.components.find((c) => c.name === 'SOC'), names = (Q) => cradled(Q.pcb).map((c) => c.name); assert.deepEqual(names(P), ['BOARD']);
  const Q = design(applyOps(P, [{ op: 'set_pcb_component', component: { ...soc, stiffness: 'compliant' } }], user).project); assert.deepEqual(names(Q), ['BOARD', 'SOC']);
});
