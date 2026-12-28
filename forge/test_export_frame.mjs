// A case that leaves Forge lands round its board in the other CAD program (headless): STEP, STL and OBJ files stand in the frame of the board file, whatever way Forge turned
// the board to design on it; the menu and the report say so; a design with no board is written as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { exportFrame, inFrame, frameText } from '../packages/core/src/export-frame.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { buildReportHtml } from './src/report-html.js';
import { STEP_BOARDS, IDF_BOARDS, stepProject, idfProject } from './tools/varied-boards.mjs';
import { standIn, standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup();
const S = standInSession(), user = { actor: 'user' };
const boxOf = (pos) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < pos.length; i++) { mn[i % 3] = Math.min(mn[i % 3], pos[i]); mx[i % 3] = Math.max(mx[i % 3], pos[i]); } return { mn, mx }; };
/** The board (its box in the file) lies inside the case, with less than 30 mm of case past it on any side, so nothing is turned or mirrored. */
const round = (bodies, min, max, what, past = 30) => { const bs = bodies.map((b) => boxOf(b.mesh.pos)); for (let k = 0; k < 3; k++) { const lo = Math.min(...bs.map((b) => b.mn[k])), hi = Math.max(...bs.map((b) => b.mx[k])); assert.ok(lo < min[k] - 0.5 && hi > max[k] + 0.5 && min[k] - lo < past && hi - max[k] < past, `${what}, ${'xyz'[k]}: case ${lo.toFixed(1)}..${hi.toFixed(1)}, board ${min[k]}..${max[k]}`); } };

test('STEP boards, turned or away from the origin: the case stands round the board as the file has it', async () => {
  for (const n of Object.keys(STEP_BOARDS)) {
    const P = applyOps(stepProject(wasm, n), [{ op: 'design_enclosure', architecture: 'clamshell' }], user).project, b = await S.build(P), bodies = inFrame(b.bodies, exportFrame(P)), pcb = P.assets.a1.parts.find((p) => p.name === 'PCB').bbox;
    round(bodies, pcb.min, pcb.max, n); assert.match(frameText(P), /stand where the board file ".*" has the board/);
    for (const p of P.assets.a1.parts) if (!P.pcb.components.find((c) => c.name === p.name)?.opening) round(bodies, p.bbox.min, p.bbox.max, `${n}, ${p.name}`, 1e9);
    S.dispose(b.id);
  }
});

test('an IDF board: x and y as the outline has them, z up from its underside', async () => {
  for (const n of Object.keys(IDF_BOARDS)) {
    const P = applyOps(await idfProject(wasm, n), [{ op: 'design_enclosure' }], user).project, b = await S.build(P), [w, d] = IDF_BOARDS[n].size;
    round(inFrame(b.bodies, exportFrame(P)), [0, 0, 0], [w, d, 1.6], n);
    const old = structuredClone(P); delete old.assets.a1.axes; assert.deepEqual(exportFrame(old).m, exportFrame(P).m, 'one read before the axes were kept'); S.dispose(b.id);
  }
});

test('the exact STEP is written with the same turn, and the design itself is not moved', async () => {
  const wrote = [], s = createSession({ ...standIn, stepBlob: (list) => { wrote.push(list.map((x) => standIn.bounds(x.shape))); return { arrayBuffer: async () => new ArrayBuffer(4) }; } });
  const P = applyOps(stepProject(wasm, 'stands on its long edge, away from the origin'), [{ op: 'design_enclosure' }], user).project, b = await s.build(P), f = exportFrame(P);
  const before = JSON.stringify(b.bodies.map((x) => x.bbox)); await s.stepBytes(b.id, undefined, f.m); await s.stepBytes(b.id);
  const want = inFrame(b.bodies, f).map((x) => boxOf(x.mesh.pos)); wrote[0].forEach((q, i) => q.min.forEach((v, k) => assert.ok(Math.abs(v - want[i].mn[k]) < 1e-3))); wrote[1].forEach((q, i) => q.min.forEach((v, k) => assert.ok(Math.abs(v - b.bodies[i].bbox.min[k]) < 1e-3)));
  assert.equal(JSON.stringify(b.bodies.map((x) => x.bbox)), before);
});

test('no board, no turn; the report says where the files stand', () => {
  assert.equal(exportFrame(emptyProject()), null); assert.equal(frameText(emptyProject()), ''); const same = [{ mesh: { pos: new Float32Array(3) } }]; assert.equal(inFrame(same, null), same);
  const say = frameText(stepProject(wasm, Object.keys(STEP_BOARDS)[0])), html = buildReportHtml({ name: 'x', when: 0, kernel: 'occt', images: [], card: null, size: {}, heat: [], analyses: [], warnings: [], frame: say });
  assert.match(html, /id="r-frame">STEP, STL and OBJ files stand where the board file/);
});
