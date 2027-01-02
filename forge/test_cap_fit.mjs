// The rear cap sits in its own pocket and never overlaps the shell (headless, real replicad + Open CASCADE).   node --test test_cap_fit.mjs
// It used to be cut to the shell's OUTER outline, so it overlapped the shell's end rim (and any cradle block that ran to the rear face).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { emptyProject, applyOps } from '../packages/core/src/model.js';
import { fieldValue } from '../packages/core/src/expr.js';
import { readAssembly } from '../packages/core/src/assembly.js';
import { syntheticCaseWithHookStep } from './tools/synth-case.mjs';
import { seamOf, intervals } from './tools/seam-probe.mjs';
import { FASTENERS } from '../packages/core/templates/pcb-enclosure/generate.js';
import { wrapSentence, recessText } from '../packages/core/src/device.js';
import { canFlush, flushPlan } from './src/flush-tips.js';

let k, S, asset;
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); S = createSession(k);
  asset = readAssembly(await occtimportjs(), await syntheticCaseWithHookStep(R), 'synthetic case').asset;
});
const designed = (o) => { const P = emptyProject(); P.assets.asm1 = JSON.parse(JSON.stringify(asset)); return applyOps(P, [{ op: 'design_enclosure', ...o }]).project; };

// The seam, measured exactly (B-rep rods through the built Shell and Cap) on all four sides at a plane inside the plate, behind its edge fillet: an even
// 0.2 mm fit gap. It used to be 1.0 mm on three sides: the rear station is chamfered 0.8 mm inward and the void ran out past it, so the opening over
// the plate's depth was the wider station before the chamfer. A rod along x just outside the gap must run through shell material over the plate's whole
// depth: no slot open into the enclosure beside the cap.
function assertSeam(shell, cap, label, P) {
  const bc = k.bounds(cap), xr = bc.max[0], t = bc.max[0] - bc.min[0], x = xr - Math.min(t - 0.05, Math.max(0.9, t / 2));
  const f = P.features.find((z) => z.type === 'enclosure'), spec = (f && f.spec) || {}, screws = (spec.cap && spec.cap.screwPositions) || [];
  const hr = (FASTENERS[(f && f.fastener) || spec.fastener] || FASTENERS.M2).headR + 0.2;
  // probe lines keep clear of the openings through the cap (ports) and of the screw holes: those are holes, not the seam
  const avoid = [...((P.pcb && P.pcb.cutouts) || []).filter((c) => Array.isArray(c.box) && c.box.every(Number.isFinite)).map((c) => c.box), ...screws.map(([y, z]) => [-1e3, 1e3, y - hr, y + hr, z - hr, z + hr])];
  const { sides } = seamOf(k, shell, cap, x, avoid);
  for (const [d, v] of Object.entries(sides)) {
    assert.ok(v.cap != null, `${label}: on ${d} every probed point of the cap edge lies in an opening`);
    assert.ok(v.gap != null, `${label}: on ${d} no shell material beyond the cap edge (an open slot)`);
    assert.ok(Math.abs(v.gap - 0.2) <= 0.05, `${label}: the seam on ${d} is ${v.gap.toFixed(3)} mm at x=${x.toFixed(2)}, not 0.2 +- 0.05`);
    const a = 'xyz'.indexOf(d[1]), sgn = d[0] === '+' ? 1 : -1, p = [0, 0, 0];
    p[a] = v.cap + sgn * 0.3; p[3 - a] = v.at;
    const xs = intervals(k, shell, 0, p, xr - t, xr - 0.9), run = xs.reduce((m, q) => m + (q[1] - q[0]), 0);
    assert.ok(run >= t - 0.9 - 0.02, `${label}: 0.3 mm past the cap edge on ${d} the shell is open over ${(t - 0.9 - run).toFixed(2)} mm of the plate depth`);
  }
}

for (const style of ['monolith', 'bullet', 'cell', 'organic']) for (const o of [{}, { wall: 2.4, clearance: 0.5 }, { compact: 'compact' }]) {
  test(`${style} ${JSON.stringify(o)}: the cap is one solid, flush at the rear, does not overlap the shell and fits with an even 0.2 mm seam`, async () => {
    const P = designed({ style, ...o }), r = await S.build(P), rec = S.builds.get(r.id);
    try {
      const shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap');
      assert.ok(shell && cap, 'both bodies are there');
      assert.equal(cap.solids.length, 1, 'the cap is a single piece');
      assert.ok(k.isValid(cap), 'valid');
      const x = shell.intersect(cap), overlap = x.solids.length ? k.volume(x) : 0;
      assert.ok(overlap < 0.01, `no overlap between Cap and Shell (${overlap.toFixed(3)} mm3)`);
      const f = P.features.find((z) => z.type === 'enclosure'), wall = fieldValue(P, f.wall), ring = Math.min(1.4, wall + 0.15); // the plate starts one fit gap, 0.2 mm, inside the wall: 1.4 mm in with the 1.2 mm walls of a compact case, which has the same seam
      if (o.compact) assert.equal(wall, 1.2, 'the compact level brings its own walls');
      const bs = k.bounds(shell), bc = k.bounds(cap);
      assert.ok(Math.abs(bc.max[0] - bs.max[0]) < 0.05, 'the cap face is flush with the rear of the shell, the envelope does not grow');
      assert.ok(bc.min[1] >= bs.min[1] + ring && bc.max[1] <= bs.max[1] - ring && bc.min[2] >= bs.min[2] + ring && bc.max[2] <= bs.max[2] - ring, 'the cap lies inside the wall ring');
      assert.equal(r.status[f.id].ok, true);
      assert.ok(!(r.warnings || []).some((w) => /cap: the shell reaches/.test(w)), 'no overlap warning');
      assertSeam(shell, cap, `${style} ${JSON.stringify(o)}`, P);
    } finally { S.dispose(r.id); }
  });
}

test('the built-in Pi Zero starter, compact (thin walls, push-fit cap): no overlap, one piece, an even 0.2 mm seam', async () => {
  const { starterProject } = await import('./src/starter.js'), { localPlan } = await import('./src/local-prompt.js');
  for (const text of ['Design a fitted enclosure around this board: compact', 'compact, honeycomb pattern', 'rugged tapered case, 3.5 mm walls', 'design a fitted enclosure']) {
    const P0 = starterProject('a1'), lp = localPlan(text, P0), P = applyOps(P0, lp.ops, { actor: 'user' }).project;
    const r = await S.build(P), rec = S.builds.get(r.id);
    try {
      const shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap'); if (!cap) continue;
      const x = shell.intersect(cap), overlap = x.solids.length ? k.volume(x) : 0;
      assert.ok(overlap < 0.01, `${text}: Cap and Shell overlap by ${overlap.toFixed(3)} mm3`);
      assert.equal(cap.solids.length, 1, `${text}: the cap is a single piece`);
      assertSeam(shell, cap, text, P);
    } finally { S.dispose(r.id); }
  }
});

// Round 16 dry run 0: the generated file's USB connector overhangs the board edge by 0.7 mm and sat 1.9 mm inside the rear face "because the board
// reaches as far". The board does not reach that far; its edge needs Space around parts plus the Wall before the face, so a flush connector would put
// the board edge into the cap. The face stays where the board needs it, and the reply says why, under DETAILS (the card line is the one sentence).
test('a connector that overhangs the board edge: the face is where the board edge needs it, and DETAILS says the board ends short of it', async () => {
  const P = designed({ clearance: 1 }), usb = P.pcb.components.find((c) => /USB/.test(c.name)), board = P.pcb.components.find((c) => c.name === 'BOARD');
  assert.equal(usb.opening, '+x'); assert.ok(usb.box[1] > board.box[1] + 0.5, 'the connector overhangs the board edge');
  assert.equal(usb.tipRecess, 1.9); assert.equal(usb.recessGap, 2.6); assert.equal(usb.recessBy, 'the board');
  assert.equal(recessText(P), 'Inside the outer face: the USB C receptacle with a very long manufacturer part name 1.9 mm in (the board ends 2.6 mm short of the face: its space and the wall); the opening stays open.');
  assert.doesNotMatch(wrapSentence(P, [1, 1, 1]), /Inside the outer face|reaches as far/);
  // round 19 Q9: a tip 1.9 mm in does not stick out; the card says it is reachable, how deep and why. A receptacle the board holds: no Make them flush
  assert.match(wrapSentence(P, [1, 1, 1]), /^Wrapped 4 parts, the USB C receptacle with a very long manufacturer part name reachable through an opening, 1\.9 mm below the surface \(the board ends 2\.6 mm short of the face\); /);
  assert.doesNotMatch(wrapSentence(P, [1, 1, 1]), /sticks out/);
  assert.equal(canFlush(P), false); assert.equal(flushPlan(P), null);
  const r = await S.build(P), rec = S.builds.get(r.id);
  try {
    const cap = rec.bodies.get('Cap'), face = k.bounds(cap).max[0];
    assert.ok(Math.abs(face - (board.box[1] + 2.6)) < 0.05, `the rear face (${face.toFixed(2)}) is the board edge plus space and wall`);
    assert.ok(Math.abs(face - usb.box[1] - 1.9) < 0.05, 'the connector tip is 1.9 mm inside it, as said');
    const c = S.check(r.id, {}); for (const re of [/^no interference: BOARD/, /has an opening through the wall/]) { const row = c.checks.find((q) => re.test(q.check || q.label)); assert.ok(row && row.pass, `${row && (row.check || row.label)}: ${row && row.detail}`); }
    // a receptacle is reached by a plug through its opening: the flush row is for contacts and controls (pins, switches), so the generated file has none
    assert.equal(c.checks.find((q) => q.label === 'Sticks-out tips flush or proud'), undefined, 'no tip row for a receptacle');
  } finally { S.dispose(r.id); }
});
