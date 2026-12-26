// A case in two halves is closed by putting the lid straight down on the base. The lip that stands up from the base keeps out of the lid's way where the walls lean (the underside of a tapered nose), and the
// scorecard lifts the lid off and looks, so a lip that is in the way is said. Runs on tools/standin/kernel.mjs, a mesh stand-in for the B-rep kernel.
import test from 'node:test'; import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { closesDown } from '../packages/kernel/src/occt/checks.js';
import { advises } from '../packages/core/src/labels.js';
import { starterProject } from './src/starter.js'; import { boardProject } from './tools/synth-boards.mjs'; import { standInSession, standIn as k } from './tools/standin/kernel.mjs';

const S = standInSession(), vol = (s) => (s.solids.length ? k.volume(s) : 0);
async function made(P, set) {
  const Q = applyOps(P, [{ op: 'design_enclosure', ...set }], { actor: 'user' }).project, r = await S.build(Q), g = S.builds.get(r.id).extra.enclosure.gen;
  const row = S.check(r.id, {}).checks.find((c) => /goes in from above/.test(c.label)); return { g, row, r, bad: S.check(r.id, {}).checks.filter((c) => !c.pass && !advises(c)).map((c) => `${c.label}: ${c.detail}`) };
}
/** mm³ of the lid that meets the base when it stands `h` mm over its place, the snap hooks left out: they bend. */
function meets(g, h) { let base = g.shell; for (const s of g.plan.snaps || []) base = base.cut(k.box(s.x0 - 0.5, s.x1 + 0.5, g.plan.yp - 1, g.plan.yp + 20, s.fz[0] - 0.5, s.fz[1] + 0.5)); return vol(g.cap.clone().translate(0, h, 0).intersect(base)); }

for (const [name, P] of [['the starter board', starterProject()], ['a large board', boardProject('large board (100 x 60) with a tall capacitor')]]) for (const architecture of ['clamshell', 'snap']) for (const style of ['bullet', 'monolith'])
  test(`the lid of a ${style} ${architecture} round ${name} comes straight down over the lip`, async () => {
    const { g, row, bad, r } = await made(P, { architecture, style }), lip = g.plan.lip.h; for (const q of [0.1, 0.25, 0.5, 0.75, 0.95]) { const v = meets(g, q * lip); assert.ok(v < 0.05, `${(q * lip).toFixed(2)} mm up: ${v.toFixed(2)} mm³`); }
    assert.equal(row.pass, true, row.detail); assert.deepEqual(bad, []); assert.equal(closesDown(k, g), ''); assert.ok(vol(g.shell.intersect(k.box(-500, 500, g.plan.yp + 0.2, g.plan.yp + lip - 0.2, -500, 500))) > 50, 'the lip is still there on the sides'); S.dispose(r.id);
  });
test('a lip that leans under the lid is said, with what to do about it', () => {
  const box = (...b) => k.box(...b), lip = { h: 2 }, plan = { yp: 0, lip }, lid = box(0, 40, 0, 10, 0, 20).cut(box(2, 38, -1, 8, 2, 18)), base = (lean) => box(0, 40, -10, 0, 0, 20).fuse(box(2.2, 37.8, -0.5, 1, 2.2, 17.8).cut(box(3.2, 36.8, -1, 3, 3.2, 16.8))).fuse(box(lean ? 1 : 2.2, 3.2, 1, 1.9, 4, 16));
  assert.equal(closesDown(k, { shell: base(false), cap: lid, plan }), ''); const notched = lid.cut(box(0.9, 2.1, 0.5, 2.05, 3, 17)); // the lid is hollowed out where the lip leans, so nothing touches when it is shut
  assert.equal(vol(notched.intersect(base(true))), 0); for (const leans of [true, false]) assert.match(closesDown(k, { shell: base(true), cap: notched, plan, leans }), /can't come straight down.*Design the case again, or take a plain body/);
  assert.equal(closesDown(k, { shell: base(false), cap: lid, plan: { yp: 0 } }), '', 'a case without a lip');
});
