// The rear cap sits in its own pocket and never overlaps the shell (headless, real replicad + Open CASCADE).   node --test test_cap_fit.mjs
// It used to be cut to the shell's OUTER outline, so it overlapped the shell's end rim (and any cradle block that ran to the rear face).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from './src/occt/ops.js';
import { createSession } from './src/occt/session.js';
import { emptyProject, applyOps } from './src/model.js';
import { readAssembly } from './src/assembly.js';
import { syntheticCaseWithHookStep } from './tools/synth-case.mjs';

let k, S, asset;
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); S = createSession(k);
  asset = readAssembly(await occtimportjs(), await syntheticCaseWithHookStep(R), 'synthetic case').asset;
});
const designed = (o) => { const P = emptyProject(); P.assets.asm1 = JSON.parse(JSON.stringify(asset)); return applyOps(P, [{ op: 'design_enclosure', ...o }]).project; };

for (const style of ['monolith', 'bullet', 'cell']) for (const o of [{}, { wall: 2.4, clearance: 0.5 }, { level: 'compact' }]) {
  test(`${style} ${JSON.stringify(o)}: the cap is one solid, flush at the rear, and does not overlap the shell`, async () => {
    const P = designed({ style, ...o }), r = await S.build(P), rec = S.builds.get(r.id);
    try {
      const shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap');
      assert.ok(shell && cap, 'both bodies are there');
      assert.equal(cap.solids.length, 1, 'the cap is a single piece');
      assert.ok(k.isValid(cap), 'valid');
      const x = shell.intersect(cap), overlap = x.solids.length ? k.volume(x) : 0;
      assert.ok(overlap < 0.01, `no overlap between Cap and Shell (${overlap.toFixed(3)} mm3)`);
      const bs = k.bounds(shell), bc = k.bounds(cap);
      assert.ok(Math.abs(bc.max[0] - bs.max[0]) < 0.05, 'the cap face is flush with the rear of the shell, the envelope does not grow');
      assert.ok(bc.min[1] >= bs.min[1] + 1.4 && bc.max[1] <= bs.max[1] - 1.4 && bc.min[2] >= bs.min[2] + 1.4 && bc.max[2] <= bs.max[2] - 1.4, 'the cap lies inside the wall ring');
      const f = P.features.find((z) => z.type === 'enclosure'); assert.equal(r.status[f.id].ok, true);
      assert.ok(!(r.warnings || []).some((w) => /cap: the shell reaches/.test(w)), 'no overlap warning');
    } finally { S.dispose(r.id); }
  });
}

test('the built-in Pi Zero starter, compact (thin walls, push-fit cap): no overlap, one piece', async () => {
  const { starterProject } = await import('./src/starter.js'), { localPlan } = await import('./src/local-prompt.js');
  for (const text of ['Design a fitted enclosure around this board: compact', 'compact, honeycomb pattern', 'rugged tapered case, 3.5 mm walls', 'design a fitted enclosure']) {
    const P0 = starterProject('a1'), lp = localPlan(text, P0), P = applyOps(P0, lp.ops, { actor: 'user' }).project;
    const r = await S.build(P), rec = S.builds.get(r.id);
    try {
      const shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap'); if (!cap) continue;
      const x = shell.intersect(cap), overlap = x.solids.length ? k.volume(x) : 0;
      assert.ok(overlap < 0.01, `${text}: Cap and Shell overlap by ${overlap.toFixed(3)} mm3`);
      assert.equal(cap.solids.length, 1, `${text}: the cap is a single piece`);
    } finally { S.dispose(r.id); }
  }
});
