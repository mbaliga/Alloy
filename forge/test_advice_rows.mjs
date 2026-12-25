// Rows that only advise (samples on the part meshes, estimates of a package) are shown and never counted as a failing check: the exact rows decide, everywhere a scorecard is read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { cardRows, cardVerdict } from '../packages/core/src/labels.js';
import { starterProject, ensureStarterPreview } from './src/starter.js';
import { sampledForBuild } from './src/export-ui.js';
import { sampleParts, sampledRows } from './src/sampled-checks.js';
import { buildReportHtml } from './src/report-html.js';
import { failingRows } from './src/focus-run.js';
import { stepProject, STEP_BOARDS } from './tools/varied-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';
import Module from 'manifold-3d';

const S = standInSession(), wasm = await Module(); wasm.setup();
const starter = () => { const P = starterProject(); ensureStarterPreview && ensureStarterPreview(P); return P; };
async function card(P) { const b = await S.build(P), exact = S.check(b.id, {}), rows = sampledForBuild(P, b); S.dispose(b.id); return { exact, rows, checks: [...exact.checks, ...rows] }; }

test('a board that rests on its supports passes the sampled rows too, in every kind of case, on several boards', async () => {
  const boards = { starter, ...Object.fromEntries(Object.keys(STEP_BOARDS).slice(0, 3).map((n) => [n, () => stepProject(wasm, n)])) };
  for (const [name, make] of Object.entries(boards)) { const B = make(); for (const architecture of ['sleeve', 'clamshell', 'snap', 'slide']) {
    const c = await card(applyOps(B, [{ op: 'design_enclosure', architecture }], { actor: 'user' }).project), at = `${name}, ${architecture}`; if (!c.exact.passed) continue;
    assert.equal(c.rows.length, 2, at); assert.deepEqual(c.rows.filter((r) => !r.pass).map((r) => r.detail), [], at); assert.equal(cardVerdict(c.checks.filter((r) => r.label !== 'connectors that sit deep in this kind of case')), 'all checks pass', at); // that one is about the board's own connectors: test_connector_depth.mjs
  } }
});
const cube = (a, b) => { const [x0, y0, z0] = a, [x1, y1, z1] = b; return { pos: Float64Array.from([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]), idx: Uint32Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]) }; };
test('touching is no interference, going in is', () => {
  const floor = cube([0, 0, 0], [40, 30, 2]), at = (z) => sampleParts([floor], [{ name: 'PCB', ...cube([5, 5, z], [35, 25, z + 1.6]) }])[0];
  assert.equal(at(2).inside, 0); assert.ok(at(2).touching > 0); assert.equal(at(1.98).inside, 0); assert.ok(at(1.7).inside > 0); assert.ok(Math.abs(at(2.5).minGap - 0.5) < 1e-6);
  assert.ok(sampledRows([at(2)]).every((r) => r.pass)); assert.match(sampledRows([at(2)])[1].detail, /PCB touches the case, as a board does on its supports/);
  assert.deepEqual(sampledRows([at(1.7)]).map((r) => r.pass), [false, false]);
});
const row = (pass, severity, label = 'A row', detail = 'why') => ({ id: label, label, pass, detail, severity });
test('an advisory row that does not pass is something to look at: no failing count, no red pill, no failing row for a reply', async () => {
  const checks = [row(true, 'hard', 'exact one'), row(false, 'advisory', 'sampled one')];
  assert.deepEqual([cardRows(checks).fails.length, cardRows(checks).look.length], [0, 1]); assert.equal(cardVerdict(checks), 'all checks pass, 1 to look at');
  assert.equal(cardVerdict([...checks, row(false, 'hard')]), '1 failing, 1 to look at'); assert.equal(cardVerdict([row(false, 'hard', 'x', 'Not run yet')]), 'incomplete: 1 not run yet');
  const html = buildReportHtml({ name: 'T', kernel: 'occt', card: { checks }, images: [], bodies: [], analyses: [] });
  assert.match(html, /all checks pass/); assert.doesNotMatch(html, /checks? failing/i); assert.doesNotMatch(html, />FAIL</); assert.match(html, />LOOK</); assert.match(html, /1 to look at/); assert.match(html, /Worth a look: sampled one/);
  assert.match(buildReportHtml({ name: 'T', kernel: 'occt', card: { checks: [row(false, 'hard', 'exact one')] }, images: [], bodies: [], analyses: [] }), /1 check failing/);
  assert.deepEqual(await failingRows({ S: { result: { kernel: 'occt', check: async () => ({ checks }) } } }), []);
});
