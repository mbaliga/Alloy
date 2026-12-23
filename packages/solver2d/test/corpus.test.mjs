// Runs every sketch in ../corpus: the report matches what the file expects, and every solved
// sketch passes the independent check in check.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSolver } from '../src/index.js';
import { worst } from './check.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'corpus');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
const TOL = 1e-6; // mm and degrees, for the independent check
const POS = 1e-6; // mm, for expected positions

function compare(report, expect, solver, label) {
  for (const key of ['ok', 'dof', 'free', 'redundant', 'conflicts', 'degenerate']) {
    if (key in expect) assert.deepEqual(report[key], expect[key], `${label}: ${key}`);
  }
  const { points, radii } = solver.positions();
  for (const [id, [x, y]] of Object.entries(expect.positions || {})) {
    assert.ok(Math.abs(points[id][0] - x) < POS && Math.abs(points[id][1] - y) < POS,
      `${label}: ${id} at ${points[id]} not [${x}, ${y}]`);
  }
  for (const [id, r] of Object.entries(expect.radii || {})) {
    assert.ok(Math.abs(radii[id] - r) < POS, `${label}: radius of ${id} is ${radii[id]} not ${r}`);
  }
}

test('the corpus holds at least 40 sketches', () => {
  assert.ok(files.length >= 40, `${files.length} sketches`);
});

for (const file of files) {
  const fixture = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  test(`corpus ${file}: ${fixture.name}`, () => {
    const solver = createSolver(fixture.sketch);
    const before = JSON.stringify(solver.positions());
    const steps = [{ solve: fixture.expect }, ...(fixture.then || [])];
    for (const [i, step] of steps.entries()) {
      const label = `${file} step ${i}`;
      if (step.setValue) { solver.setValue(...step.setValue); continue; }
      const report = solver.solve();
      compare(report, step.solve, solver, label);
      const solved = solver.apply(fixture.sketch);
      if (report.ok) {
        const w = worst(solved, fixture.sketch);
        assert.ok(w.error < TOL, `${label}: ${w.id} off by ${w.error}`);
        assert.ok(report.residual < 1e-7 * 1000, `${label}: residual ${report.residual}`);
      } else if (i === 0) {
        assert.equal(JSON.stringify(solver.positions()), before, `${label}: a failed solve moved geometry`);
      }
      for (const [id, s] of Object.entries(step.solve.signs || {})) {
        assert.equal(solved.constraints.find((c) => c.id === id).sign, s, `${label}: sign of ${id}`);
      }
    }
  });
}
