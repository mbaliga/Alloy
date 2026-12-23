// API, drag, determinism, branch stability and performance tests for @alloy/solver2d.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSolver, validateSketch, captureSigns } from '../src/index.js';
import { worst } from './check.mjs';

const corpusDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'corpus');
const fixture = (slug) => {
  const file = fs.readdirSync(corpusDir).find((f) => f.slice(3) === `${slug}.json`);
  return JSON.parse(fs.readFileSync(path.join(corpusDir, file), 'utf8'));
};
const TOL = 1e-6;

// A small seeded generator, used by the tests only (the solver has no randomness).
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const signedArea = (pts, ids) => {
  let a = 0;
  for (let i = 0; i < ids.length; i++) {
    const [x1, y1] = pts[ids[i]]; const [x2, y2] = pts[ids[(i + 1) % ids.length]];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
};

// ---- validation ----

test('validateSketch reports bad input by id and never throws', () => {
  for (const bad of [null, 3, 'x', [], {}, { v: 2, points: {} }]) assert.equal(validateSketch(bad).ok, false);
  const sk = {
    v: 1,
    points: { a: { x: 0, y: 0 }, b: { x: 1, y: Number.NaN } },
    entities: { l: { type: 'line', p1: 'a', p2: 'zz' }, s: { type: 'spline' } },
    constraints: [
      { id: 'k1', type: 'symmetric', refs: ['a', 'a', 'l'] },
      { id: 'k2', type: 'distance', refs: ['a', 'nope'], value: 3 },
      { id: 'k3', type: 'distance', refs: ['a', 'a'], value: -1 },
      { id: 'k3', type: 'horizontal', refs: ['a'] },
      { id: 'k4', type: 'tangent', refs: ['l', 'l'] },
      { id: 'k5', type: 'angle', refs: ['l', 'l'] },
    ],
  };
  const { ok, errors } = validateSketch(sk);
  assert.equal(ok, false);
  const ids = errors.map((e) => e.id);
  for (const id of ['b', 'l', 's', 'k1', 'k2', 'k3', 'k4', 'k5']) assert.ok(ids.includes(id), `no error for ${id}`);
  assert.match(errors.find((e) => e.id === 'k1').message, /unknown constraint type symmetric/);
  assert.throws(() => createSolver(sk), (e) => Array.isArray(e.errors) && /invalid sketch/.test(e.message));
});

test('an unknown constraint type is an error, never ignored', () => {
  const sk = { v: 1, points: { a: { x: 0, y: 0 } }, entities: {}, constraints: [{ id: 'm', type: 'midpoint', refs: ['a'] }] };
  assert.throws(() => createSolver(sk), /m: unknown constraint type midpoint/);
});

// ---- API ----

test('the input sketch is never changed; apply returns a new sketch', () => {
  const f = fixture('rectangle');
  const before = JSON.stringify(f.sketch);
  const s = createSolver(f.sketch);
  s.solve();
  const out = s.apply(f.sketch);
  assert.equal(JSON.stringify(f.sketch), before);
  assert.notEqual(out, f.sketch);
  assert.deepEqual([out.points.c.x, out.points.c.y], [40, 20]);
});

test('analyse reports without moving anything; solve then moves', () => {
  const f = fixture('rectangle');
  const s = createSolver(f.sketch);
  const before = JSON.stringify(s.positions());
  const a = s.analyse();
  assert.equal(a.ok, true);
  assert.equal(a.dof, 0);
  assert.equal(JSON.stringify(s.positions()), before);
  const r = s.solve();
  assert.deepEqual({ ...r, iterations: 0 }, { ...a, iterations: 0 });
  assert.notEqual(JSON.stringify(s.positions()), before);
});

test('the report has the documented shape', () => {
  const r = createSolver(fixture('rectangle-under').sketch).solve();
  assert.deepEqual(Object.keys(r), ['ok', 'dof', 'free', 'redundant', 'conflicts', 'degenerate', 'iterations', 'residual']);
});

test('setValue changes a dimension; apply carries it; bad values are refused', () => {
  const f = fixture('rectangle');
  const s = createSolver(f.sketch);
  s.setValue('w', 55);
  assert.equal(s.solve().ok, true);
  assert.deepEqual(s.positions().points.b, [55, 0]);
  assert.equal(s.apply(f.sketch).constraints.find((c) => c.id === 'w').value, 55);
  assert.throws(() => s.setValue('w', -1), /0 or more/);
  assert.throws(() => s.setValue('w', Number.NaN), /finite/);
  assert.throws(() => s.setValue('h1', 3), /has no value/);
  assert.throws(() => s.setValue('nope', 3), /no constraint nope/);
});

test('captureSigns fills missing signs from the drawing and keeps given ones', () => {
  const sk = {
    v: 1,
    points: { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, c: { x: 3, y: -4 }, q: { x: 2, y: 5 } },
    entities: { l: { type: 'line', p1: 'a', p2: 'b' }, ci: { type: 'circle', c: 'c', r: 2 } },
    constraints: [
      { id: 't', type: 'tangent', refs: ['l', 'ci'] },
      { id: 'd', type: 'distance', refs: ['q', 'l'], value: 5 },
      { id: 'x', type: 'distance', refs: ['b', 'a'], value: 10, axis: 'x' },
      { id: 'kept', type: 'distance', refs: ['a', 'b'], value: 10, axis: 'x', sign: -1 },
      { id: 'plain', type: 'distance', refs: ['a', 'b'], value: 10 },
    ],
  };
  const out = captureSigns(sk);
  assert.deepEqual(out.constraints.map((c) => c.sign), [-1, 1, -1, -1, undefined]);
  assert.equal(sk.constraints[0].sign, undefined, 'input untouched');
});

test('a tangent keeps the side it was drawn on through a large change', () => {
  const sk = {
    v: 1,
    points: { a: { x: 0, y: 0, fixed: true }, b: { x: 20, y: 0, fixed: true }, c: { x: 8, y: -3 } },
    entities: { l: { type: 'line', p1: 'a', p2: 'b' }, ci: { type: 'circle', c: 'c', r: 2 } },
    constraints: [{ id: 't', type: 'tangent', refs: ['l', 'ci'] }, { id: 'r', type: 'radius', refs: ['ci'], value: 2 }],
  };
  const s = createSolver(sk);
  assert.equal(s.solve().ok, true);
  for (const r of [10, 50, 0.5, 80]) {
    s.setValue('r', r);
    assert.equal(s.solve().ok, true);
    const cy = s.positions().points.c[1];
    assert.ok(Math.abs(cy + r) < TOL, `radius ${r}: centre y ${cy}`);
  }
});

// ---- drag ----

function dragAndCheck(f, point, pathPts) {
  const s = createSolver(f.sketch);
  assert.equal(s.solve().ok, true);
  s.dragStart(point);
  const frames = [];
  for (const cursor of pathPts) {
    const before = s.positions().points[point];
    const r = s.drag(cursor);
    const after = s.positions().points[point];
    assert.equal(r.ok, true, `frame at ${cursor}`);
    const w = worst(s.apply(f.sketch), f.sketch);
    assert.ok(w.error < TOL, `frame at ${cursor}: ${w.id} off by ${w.error}`);
    const dBefore = Math.hypot(before[0] - cursor[0], before[1] - cursor[1]);
    const dAfter = Math.hypot(after[0] - cursor[0], after[1] - cursor[1]);
    assert.ok(dAfter <= dBefore + 1e-9, `frame at ${cursor}: moved away from the cursor`);
    frames.push({ r, after, sketch: s.apply(f.sketch) });
  }
  s.dragEnd();
  return { s, frames };
}

test('drag: an under-constrained corner follows the cursor where it may, constraints hold', () => {
  const f = fixture('rectangle-under');
  const pathPts = [[40, 22], [41, 25], [38, 30], [45, 35], [40, 12], [39, 5]];
  const { frames } = dragAndCheck(f, 'c', pathPts);
  frames.forEach(({ after }, i) => {
    assert.ok(Math.abs(after[0] - 40) < TOL, 'c stays on x = 40');
    assert.ok(Math.abs(after[1] - pathPts[i][1]) < 1e-3, `c reaches y ${pathPts[i][1]}: ${after[1]}`);
  });
});

test('drag: a point on a fixed circle slides round it toward the cursor', () => {
  const f = fixture('coincident-point-circle');
  const pathPts = [[6, 3], [3, 6], [-2, 7], [-8, 0], [0, -9]];
  const { frames } = dragAndCheck(f, 'q', pathPts);
  frames.forEach(({ after }, i) => {
    const [cx, cy] = pathPts[i];
    const k = 5 / Math.hypot(cx, cy);
    assert.ok(Math.hypot(after[0] - cx * k, after[1] - cy * k) < 1e-3, `frame ${i}: ${after}`);
  });
});

test('drag: a rounded rectangle stretched by a corner keeps tangency, sides and handedness', () => {
  const f = fixture('rounded-rectangle');
  const sk = structuredClone(f.sketch);
  sk.constraints = sk.constraints.filter((c) => c.id !== 'width' && c.id !== 'height');
  const g = { ...f, sketch: sk };
  const pathPts = [[52, 8], [58, 10], [70, 12], [90, 14], [120, 10]];
  const { frames } = dragAndCheck(g, 'P3', pathPts);
  const order = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
  for (const { sketch } of frames) {
    const pts = Object.fromEntries(Object.entries(sketch.points).map(([id, p]) => [id, [p.x, p.y]]));
    assert.ok(signedArea(pts, order) > 0, 'still counter-clockwise');
  }
  assert.ok(frames.at(-1).after[0] > 115, 'stretched toward the cursor');
});

test('drag: a fully constrained point stays put; a fixed point is refused', () => {
  const f = fixture('rectangle');
  const s = createSolver(f.sketch);
  s.solve();
  const before = s.positions();
  s.dragStart('c');
  const r = s.drag([60, 70]);
  assert.equal(r.ok, true);
  for (const [id, [x, y]] of Object.entries(s.positions().points)) {
    assert.ok(Math.hypot(x - before.points[id][0], y - before.points[id][1]) < 1e-9, `${id} moved`);
  }
  s.dragEnd();
  assert.throws(() => s.dragStart('a'), (e) => e.code === 'fixed');
  assert.throws(() => s.dragStart('bot'), /only a point/);
  const t = createSolver(f.sketch);
  assert.throws(() => t.drag([0, 0]), /before dragStart/);
});

test('drag: a frame that cannot be met returns the previous frame with ok false', () => {
  const f = fixture('conflict-width');
  const s = createSolver(f.sketch);
  const before = s.positions();
  s.dragStart('c');
  const r = s.drag([45, 25]);
  assert.equal(r.ok, false);
  assert.equal(r.conflicts[0].constraint, 'w2');
  assert.deepEqual(s.positions(), before);
});

// ---- determinism and branch stability ----

test('determinism: the same input gives the same output, to the last bit', () => {
  for (const file of fs.readdirSync(corpusDir).sort()) {
    const sk = JSON.parse(fs.readFileSync(path.join(corpusDir, file), 'utf8')).sketch;
    const a = createSolver(sk); const b = createSolver(structuredClone(sk));
    assert.equal(JSON.stringify([a.solve(), a.positions()]), JSON.stringify([b.solve(), b.positions()]), file);
  }
});

test('perturbed by up to 5 %, solved sketches return to a valid solution on the same branch', () => {
  const rand = rng(20261217);
  for (const slug of ['rounded-rectangle', 'bracket', 'slot', 'bolt-circle', 'chain-zigzag', 's-curve', 'triangle-3-4-5']) {
    const f = fixture(slug);
    const s0 = createSolver(f.sketch);
    assert.equal(s0.solve().ok, true, slug);
    const solved = s0.apply(f.sketch);
    const xs = Object.values(solved.points).map((p) => p.x); const ys = Object.values(solved.points).map((p) => p.y);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    for (let trial = 0; trial < 5; trial++) {
      const p = structuredClone(solved);
      for (const pt of Object.values(p.points)) {
        if (pt.fixed) continue;
        pt.x += (rand() * 2 - 1) * 0.05 * size;
        pt.y += (rand() * 2 - 1) * 0.05 * size;
      }
      const s = createSolver(p); // stored signs come from the solved sketch, not the perturbation
      const r = s.solve();
      assert.equal(r.ok, true, `${slug} trial ${trial}`);
      const out = s.apply(p);
      const w = worst(out, p);
      assert.ok(w.error < TOL, `${slug} trial ${trial}: ${w.id} off by ${w.error}`);
      // Same branch: every point lands back where the unperturbed solve put it.
      for (const [id, pt] of Object.entries(out.points)) {
        assert.ok(Math.hypot(pt.x - solved.points[id].x, pt.y - solved.points[id].y) < 1e-6, `${slug} trial ${trial}: ${id} moved branch`);
      }
    }
  }
});

// ---- performance ----

function chain(nLines) {
  const points = {}; const entities = {}; const constraints = [];
  let x = 0; let y = 0;
  for (let i = 0; i <= nLines; i++) {
    points[`p${i}`] = { x: x + Math.sin(i) * 0.3, y: y + Math.cos(i) * 0.3 };
    if (i % 2) y += 10; else x += 10;
  }
  points.p0.fixed = true;
  for (let i = 0; i < nLines; i++) {
    entities[`l${i}`] = { type: 'line', p1: `p${i}`, p2: `p${i + 1}` };
    constraints.push({ id: `o${i}`, type: i % 2 ? 'vertical' : 'horizontal', refs: [`l${i}`] });
    constraints.push({ id: `d${i}`, type: 'distance', refs: [`p${i}`, `p${i + 1}`], value: 10 });
  }
  return { v: 1, points, entities, constraints };
}

test('performance: a 200-entity sketch solves well under a second; drag frames fit a frame', () => {
  const sk = chain(100); // 100 lines + 101 points, 200 equations in one component
  let t = performance.now();
  const s = createSolver(sk);
  const r = s.solve();
  const solveMs = performance.now() - t;
  assert.equal(r.ok, true);
  assert.equal(r.dof, 0);
  assert.ok(solveMs < 1000, `solve took ${solveMs} ms`);

  const free = structuredClone(sk);
  free.constraints = free.constraints.filter((c) => c.id !== 'd50');
  const d = createSolver(free);
  d.solve();
  d.dragStart('p60');
  const times = [];
  for (let k = 0; k < 30; k++) {
    t = performance.now();
    const fr = d.drag([300 + k * 0.2, 300]);
    times.push(performance.now() - t);
    assert.equal(fr.ok, true);
  }
  times.sort((a, b) => a - b);
  const median = times[15];
  assert.ok(median < 16, `drag frame median ${median} ms`);

  // 2,000 equations spread over 20 components.
  const many = { v: 1, points: {}, entities: {}, constraints: [] };
  for (let c = 0; c < 20; c++) {
    const part = chain(50);
    for (const [id, p] of Object.entries(part.points)) many.points[`${c}_${id}`] = { ...p, x: p.x + c * 1000 };
    for (const [id, e] of Object.entries(part.entities)) many.entities[`${c}_${id}`] = { type: 'line', p1: `${c}_${e.p1}`, p2: `${c}_${e.p2}` };
    for (const k of part.constraints) many.constraints.push({ ...k, id: `${c}_${k.id}`, refs: k.refs.map((x) => `${c}_${x}`) });
  }
  t = performance.now();
  const rm = createSolver(many).solve();
  const manyMs = performance.now() - t;
  assert.equal(rm.ok, true);
  assert.ok(manyMs < 1000, `2,000 equations took ${manyMs} ms`);
  console.log(`# timings: 200-eq solve ${solveMs.toFixed(1)} ms, 200-eq drag frame median ${median.toFixed(2)} ms, 2,000-eq solve ${manyMs.toFixed(1)} ms`);
});

test('source stays under 60 KB and imports nothing outside the package', () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
  let total = 0;
  for (const f of fs.readdirSync(src)) {
    const text = fs.readFileSync(path.join(src, f), 'utf8');
    total += Buffer.byteLength(text);
    for (const m of text.matchAll(/from '([^']+)'/g)) assert.ok(m[1].startsWith('./'), `${f} imports ${m[1]}`);
  }
  assert.ok(total < 60 * 1024, `${total} bytes`);
});
