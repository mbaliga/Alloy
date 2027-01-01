// Rules of the feature tree, on the mesh kernel (node --test): a size that makes no solid is refused in words, a step that fails leaves every body as it was, a new body
// needs a name of its own, a sketch is drawn and is no part, and sweeps, turns and tapers come out as drawn. The B-rep kernel shares the checks (sizes.js, body-ops.js, profile.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { emptyProject, defaultFeature, wizardProject, applyOps, migrate } from '../packages/core/src/model.js';
import { runChecks } from '../packages/core/src/checks.js';
import { toSTEP, stepText } from '../packages/core/src/io.js';
import { notBuilt } from './src/not-built.js';

const wasm = await Module(); wasm.setup();
const mk = (...fs) => ({ ...emptyProject(), features: fs.map(([t, o]) => defaultFeature(t, Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) && k !== 'pts' ? v.map(String) : typeof v === 'number' ? String(v) : v])))) });
const run = (P) => { const b = build(P, wasm), errors = Object.values(b.status).filter((s) => !s.ok).map((s) => s.error), c = runChecks(P, b), out = { names: b.bodies.map((x) => x.name), vol: Object.fromEntries(b.bodies.map((x) => [x.name, x.volume])), box: Object.fromEntries(b.bodies.map((x) => [x.name, x.bbox])), errors, passed: c.passed, row: (id) => c.checks.find((x) => x.id === id), missing: notBuilt(P, b), mesh: b.bodies.map((x) => x.mesh.pos) }; b.dispose(); return out; };
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m || ''} ${a} against ${b}`);
const BLOCK = ['box', { size: [30, 30, 5], body: 'A' }];

test('a size of 0 or less fails its own step, says which size, and leaves the body whole', () => {
  for (const [t, o, re] of [['hole', { d: 0 }, /diameter comes to 0 mm/], ['hole', { d: 3, cboreD: 6, cboreDepth: -1 }, /counterbore depth comes to -1/], ['standoff', { h: 0 }, /height comes to 0/], ['sphere', { d: 0 }, /diameter/], ['slot', { h: 0 }, /height/], ['rect_hole', { w: 0 }, /width comes to 0/], ['cylinder', { h: -4 }, /height comes to -4/], ['box', { size: [10, 0, 10] }, /Y size comes to 0/], ['import', { scale: 0 }, /scale comes to 0/]]) {
    const r = run(mk(BLOCK, [t, { body: 'A', ...o }])); assert.deepEqual(r.names, ['A'], t); near(r.vol.A, 4500, 1e-3, t); assert.equal(r.errors.length, 1, t); assert.match(r.errors[0], re); assert.equal(r.passed, false); assert.ok(r.missing.length, 'an export asks first');
  }
  const set = (name, expr) => { const P = wizardProject(); P.params.find((p) => p.name === name).expr = expr; return run(P); };
  for (const [n, v, keeps] of [['lidT', '0', 'Base'], ['lipTol', '30', 'Lid'], ['standoffH', '-1', 'Base']]) { const r = set(n, v); assert.ok(r.names.includes(keeps), `${n}: ${r.names}`); assert.ok(r.errors.length); assert.equal(r.passed, false, n); }
});
test('a cut that leaves nothing of a body is not applied, and says so', () => { const r = run(mk(BLOCK, ['box', { size: [50, 50, 50], body: 'A', op: 'cut' }])); assert.deepEqual(r.names, ['A']); assert.match(r.errors[0], /leaves nothing of A/); });
test('split, mirror and combine never take the place of a body that is there', () => {
  const two = [BLOCK, ['box', { size: [4, 4, 4], pos: [30, 0, 0], body: 'Lid' }]];
  for (const [t, o] of [['split', { body: 'A', axis: 'z', offset: 0, other: 'Lid' }], ['mirror_body', { body: 'A', plane: 'x', offset: 40, into: 'Lid' }]]) { const r = run(mk(...two, [t, o])); assert.match(r.errors[0], /a body called "Lid" already/); near(r.vol.Lid, 64, 1e-3); near(r.vol.A, 4500, 1e-3); }
  const c = run(mk(...two, ['box', { size: [4, 4, 40], body: 'T' }], ['combine', { body: 'A', tool: 'T', mode: 'subtract', result: 'Lid' }])); assert.match(c.errors[0], /already/); assert.equal(c.names.length, 3);
  const same = run(mk(BLOCK, ['box', { size: [4, 4, 40], body: 'T' }], ['combine', { body: 'A', tool: 'T', mode: 'subtract', result: 'T' }])); assert.deepEqual(same.names, ['T']); near(same.vol.T, 4500 - 80, 1e-3); assert.equal(same.errors.length, 0);
});
test('a sketch is drawn, and nothing runs into it', () => {
  const r = run(mk(['sketch', { name: 'S', w: 40, h: 20 }], ['extrude', { profile: 'S', dist: 10, body: 'B' }])); assert.equal(r.row('interference').pass, true, r.row('interference').detail); assert.match(r.row('interference').detail, /0 reference parts/); assert.equal(r.passed, true);
  const p = run(mk(BLOCK, ['box', { size: [4, 4, 4], op: 'ref', body: 'PCB', name: 'PCB' }])); assert.equal(p.row('interference').pass, false, 'a real reference part still counts');
});
test('a sweep keeps its width round a corner', () => {
  const L = (w) => run(mk(['sketch', { name: 'P', plane: 'xz', shape: 'points', closed: 'open', pts: [['0', '0'], ['0', '20'], ['20', '20']] }], ['sketch', { name: 'S', ...w }], ['sweep', { profile: 'S', path: 'P' }]));
  const bar = L({ shape: 'rect', w: 4, h: 4 }); near(bar.vol.Body, 16 * 40, 1e-2, 'a mitred square bar holds its section times the length of its middle line'); near(bar.box.Body.max[2], 22, 1e-4); near(bar.box.Body.min[0], -2, 1e-4);
  const rod = L({ shape: 'circle', w: 4 }); near(rod.vol.Body, Math.PI * 4 * 40, 4, 'rod');
});
test('part of a turn starts where the sketch is, on either side of the axis', () => {
  const T = (cx) => run(mk(['sketch', { name: 'S', w: 10, h: 4, cx }], ['revolve', { profile: 'S', angle: 90 }])).box.Body; const l = T(-20), r = T(20);
  near(l.min[0], -25, 1e-3); near(l.max[0], 0, 1e-3); near(r.max[0], 25, 1e-3); near(r.min[0], 0, 1e-3); near(l.max[2], -r.min[2], 1e-3); near(l.min[2], -r.max[2], 1e-3);
});
test('a taper leans every side of a circle, a rectangle, a triangle and a regular polygon by the angle that was typed', () => {
  const lean = (P) => { const b = build(P, wasm), m = { p: b.bodies[0].mesh.pos, i: b.bodies[0].mesh.idx }, out = []; b.dispose(); for (let t = 0; t < m.i.length; t += 3) { const p = [0, 1, 2].map((q) => [0, 1, 2].map((c) => m.p[m.i[t + q] * 3 + c])), u = p[1].map((v, i) => v - p[0][i]), w = p[2].map((v, i) => v - p[0][i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n), a = (Math.asin(n[2] / l) * 180) / Math.PI; if (l > 1e-6 && Math.abs(a) < 89) out.push(a); } return out; };
  const shapes = [['circle', { w: 20 }], ['rect', { w: 20, h: 10 }], ...[3, 4, 5, 6, 7, 8, 12].map((n) => ['polygon', { w: 20, n }]), ['polygon', { w: 20, n: 5, cx: 7, cy: -4 }], ['points', { pts: [['0', '0'], ['30', '0'], ['0', '20']] }], ['points', { pts: [['0', '0'], ['0', '20'], ['30', '0']] }]];
  for (const [shape, o] of shapes) for (const taper of [10, 3, -10]) for (const mode of ['blind', 'symmetric']) { const a = lean(mk(['sketch', { name: 'S', shape, ...o }], ['extrude', { profile: 'S', dist: 6, taper, mode }])); assert.ok(a.length >= 6, shape); for (const v of a) assert.ok(Math.abs(v - taper) < (shape === 'circle' ? 0.05 : 0.01), `${shape} ${JSON.stringify(o)} ${mode}: a side leans ${v.toFixed(2)}°, not ${taper}°`); }
});
test('a taper narrows the far end, also when the extrusion goes the other way', () => {
  const at = (dist) => { const r = run(mk(['sketch', { name: 'S', w: 20, h: 20 }], ['extrude', { profile: 'S', dist, taper: 10 }])), p = r.mesh[0], w = (z) => { let m = 0; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 2] - z) < 1e-3) m = Math.max(m, Math.abs(p[i])); return 2 * m; }; return [w(0), w(dist)]; };
  for (const d of [10, -10]) { const [a, b] = at(d); near(a, 20, 1e-3); near(b, 20 - 2 * 10 * Math.tan(Math.PI / 18), 1e-3); }
});
test('an outline that crosses itself is refused in words; one that only touches itself is not', () => {
  const S = (pts, shape = 'points') => run(mk(['sketch', { name: 'S', shape, pts }], ['extrude', { profile: 'S' }])), p = (...l) => l.map((q) => q.map(String));
  assert.match(S(p([0, 0], [10, 10], [10, 0], [0, 10])).errors[0], /"S" crosses itself/); assert.equal(S(p([0, 0], [20, 0], [20, 10], [10, 5], [0, 10])).errors.length, 0); assert.equal(S(p([0, 0], [10, 0], [10, 10], [0, 10]), 'spline').errors.length, 0);
});
test('sketches have names of their own, what is built from one follows its new name, and an older file with two alike opens as it was', () => {
  const user = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project; let P = user(emptyProject(), { op: 'add_feature', feature: { type: 'sketch', w: 20, h: 10 } }, { op: 'add_feature', feature: { type: 'sketch', w: 8, h: 4, offset: 30 } });
  assert.deepEqual(P.features.map((f) => f.name), ['Sketch', 'Sketch 2']); assert.throws(() => user(P, { op: 'add_feature', feature: { type: 'sketch', name: 'Sketch' } }), /a sketch called "Sketch" already/);
  P = user(P, { op: 'add_feature', feature: { type: 'loft', profiles: 'Sketch|Sketch 2' } }, { op: 'add_feature', feature: { type: 'extrude', profile: 'Sketch', dist: 5, body: 'E' } }, { op: 'update_feature', id: P.features[0].id, set: { name: 'Base outline' } });
  assert.equal(P.features[2].profiles, 'Base outline|Sketch 2'); assert.equal(P.features[3].profile, 'Base outline'); assert.equal(run(P).errors.length, 0); assert.throws(() => user(P, { op: 'update_feature', id: P.features[1].id, set: { name: 'Base outline' } }), /already/);
  const old = migrate(mk(['sketch', { name: 'Sketch', w: 20, h: 10 }], ['sketch', { name: 'Sketch', w: 8, h: 4 }], ['extrude', { profile: 'Sketch', dist: 1 }])); assert.deepEqual(old.features.slice(0, 2).map((f) => f.name), ['Sketch', 'Sketch 2']); near(run(old).vol.Body, 200, 1e-3);
});
test('a parameter cannot take a name the app reads as a number or a function', () => { for (const name of ['pi', 'tau', 'max']) assert.throws(() => applyOps(emptyProject(), [{ op: 'set_param', name, expr: '5' }]), /give the parameter another name/); });
test('names go into a STEP file as the standard writes them', async () => {
  assert.equal(stepText("Gehäuse \\ 外壳's"), "Geh\\X2\\00E4\\X0\\use \\\\ \\X2\\591658F3\\X0\\''s"); assert.equal(stepText('a😀'), 'a\\X4\\0001F600\\X0\\');
  const b = build(mk(['box', { body: 'Gehäuse' }]), wasm), t = await toSTEP(b.bodies, 'Gehäuse').text(); b.dispose(); assert.doesNotMatch(t, /ä/); assert.match(t, /Geh\\X2\\00E4\\X0\\use/);
});
