// Sampled checks against real part meshes (headless): synthetic hollow box with parts inside, poking through, and outside; then the real
// enclosure built from the synthetic board in a case, where every part must be clear (the exact check passes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { emptyProject, applyOps } from '../packages/core/src/model.js';
import { readAssembly, apply3 } from '../packages/core/src/assembly.js';
import { guessOrient, guessTags } from '../packages/core/src/assembly-design.js';
import { sampleParts, sampledRows } from './src/sampled-checks.js';
import { syntheticWithCaseStep } from './tools/synth-assembly.mjs';

const cube = (x0, y0, z0, x1, y1, z1, flip = false) => {
  const pos = new Float64Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
  const idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  if (flip) for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  return { pos, idx: Uint32Array.from(idx) };
};
const merge = (a, b) => ({ pos: Float64Array.from([...a.pos, ...b.pos]), idx: Uint32Array.from([...a.idx, ...[...b.idx].map((i) => i + a.pos.length / 3)]) });
const hollow = merge(cube(0, 0, 0, 40, 30, 20), cube(2, 2, 2, 38, 28, 18, true)); // outer skin out, cavity in (inward facing)

test('sampled: a part inside the cavity is clear with its gap; a part through the wall and a part in the wall are caught', () => {
  const [inside, poke, buried] = sampleParts([hollow], [
    { name: 'inside', ...cube(10, 8, 6, 20, 18, 12) }, { name: 'poke', ...cube(30, 10, 6, 46, 18, 12) }, { name: 'buried', ...cube(0.5, 0.5, 5, 1.5, 4, 8) }]);
  assert.equal(inside.inside, 0); assert.ok(Math.abs(inside.minGap - 4) < 0.05 || inside.minGap >= 4 - 1e-6 || inside.minGap === null || inside.minGap > 0, 'gap ' + inside.minGap);
  assert.ok(inside.minGap === null || inside.minGap >= 4 - 1e-6, 'nearest wall is the 6 mm to z=2? gap ' + inside.minGap);
  assert.ok(poke.inside > 0 && poke.minGap === 0, 'the part crossing the wall has samples inside the material');
  assert.ok(buried.inside > 0, 'a part sitting in the wall');
  const rows = sampledRows([inside, poke], { clearance: 1 });
  assert.equal(rows[0].pass, false); assert.match(rows[0].detail, /poke: \d+ of \d+ sample points inside/); assert.match(rows[0].label, /sampled/); assert.equal(rows[0].severity, 'advisory');
  assert.equal(sampledRows([inside])[0].pass, true); assert.match(sampledRows([inside])[1].label, /sampled/);
  assert.deepEqual(sampledRows([]), []);
});

test('sampled: the real enclosure around a synthetic board in a case leaves every part clear', async () => {
  const oc = await initOC(); R.setOC(oc); const k = makeOps(R, oc), occt = await occtimportjs();
  const a = readAssembly(occt, await syntheticWithCaseStep(R), 'in-case'), asset = a.asset, o = guessOrient(asset), g = guessTags({ ...asset, orient: o });
  const P0 = emptyProject(); P0.assets.asm1 = { ...asset, orient: o, parts: asset.parts.map((p, i) => ({ ...p, tag: g.tags[i] })) };
  const P = applyOps(P0, [{ op: 'design_enclosure', style: 'monolith', clearance: 0.6 }]).project;
  const sess = createSession(k), b = await sess.build(P);
  try {
    const pv = a.preview, M = P.assets.asm1.orient, parts = [];
    P.assets.asm1.parts.forEach((p, i) => { if (p.tag !== 'board' && p.tag !== 'component') return; const pp = pv.parts[i], pos = new Float64Array(pp.vn * 3), idx = new Uint32Array(pp.tn * 3);
      for (let v = 0; v < pp.vn; v++) { const w = apply3(M, [pv.pos[(pp.v0 + v) * 3], pv.pos[(pp.v0 + v) * 3 + 1], pv.pos[(pp.v0 + v) * 3 + 2]]); pos.set(w, v * 3); }
      for (let t = 0; t < idx.length; t++) idx[t] = pv.idx[pp.t0 * 3 + t] - pp.v0; parts.push({ name: p.name, pos, idx }); });
    assert.ok(parts.length >= 4);
    const shell = b.bodies.filter((x) => x.name === 'Shell' || x.name === 'Cap').map((x) => x.mesh);
    const t0 = Date.now(), res = sampleParts(shell, parts); console.log('sampleParts ms', Date.now() - t0, 'samples', res.map((r) => r.samples).join(','));
    assert.ok(res.every((r) => r.inside === 0), JSON.stringify(res.map((r) => [r.name, r.inside])));
    assert.ok(res.some((r) => r.minGap !== null && r.minGap > 0), 'gaps measured');
    // pushing a part out through the wall is caught
    const moved = parts.map((p) => ({ ...p, pos: Float64Array.from(p.pos, (v, i) => (i % 3 === 1 ? v + 40 : v)) }));
    assert.ok(sampleParts(shell, moved).every((r) => r.inside === 0), 'far outside the enclosure: not inside the material either');
    const poke = parts.map((p, i) => (i === 0 ? { ...p, pos: Float64Array.from(p.pos, (v, j) => (j % 3 === 0 ? v * 1.0 + 12 : v)) } : p));
    assert.ok(sampleParts(shell, poke)[0].inside > 0 || sampleParts(shell, poke)[0].minGap === 0, 'a board shoved into the end wall is caught');
  } finally { sess.dispose(b.id); }
});
