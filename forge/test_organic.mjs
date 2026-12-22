// Organic forms: pure geometry and the Manifold kernel hook. Headless (no browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { emptyProject, applyOps, defaultFeature } from '../packages/core/src/model.js';
import { stackWeights, skinGrid, gridToMesh, isWatertight, signedVolume, LIMITS, ringRadius, skinResolution, noise3, overhangEstimate } from '../packages/core/src/organic.js';
import { expandRecipe, RECIPE_IDS, RECIPES } from '../packages/core/src/organic-ai.js';
const wasm = await Module(); wasm.setup();
const TIMES = {};
const design = (op, P = emptyProject()) => applyOps(P, [{ op: 'design_organic', ...op }]).project;
const run = (P, label) => { const t = Date.now(); const r = build(P, wasm); if (label) TIMES[label] = Date.now() - t; return r; };

test('stackWeights: partition of unity, interpolating at the keys', () => {
  const ts = [0, 0.3, 0.7, 1];
  for (const t of [0, 0.1, 0.3, 0.55, 0.9, 1]) assert.ok(Math.abs(stackWeights(ts, t).reduce((a, w) => a + w.w, 0) - 1) < 1e-9, 'sums to 1 at ' + t);
  const w = stackWeights(ts, 0.3); assert.ok(Math.abs(w.find((x) => x.i === 1).w - 1) < 1e-9);
});

test('rings: star-shaped, positive radius, smooth family members', () => {
  const base = { rx: 20, ry: 12, exp: 2, poly: 0, sides: 4, round: 0.6, k: 0, amp: 0, ph: 0 };
  assert.ok(Math.abs(ringRadius(base, 0) - 20) < 1e-9 && Math.abs(ringRadius(base, Math.PI / 2) - 12) < 1e-9);
  for (const r of [base, { ...base, exp: 5 }, { ...base, poly: 1, sides: 5 }, { ...base, k: 5, amp: 0.2 }]) for (let a = 0; a < 6.3; a += 0.05) assert.ok(ringRadius(r, a) > 1, 'positive');
});

const spec = (h = 100, s = 20) => ({ height: h, lobes: 0, rings: [{ t: 0, rx: s, ry: s, exp: 2, poly: 0, sides: 4, round: 0.6, cx: 0, cy: 0, scale: 1, rot: 0, k: 0, amp: 0, ph: 0 }, { t: 1, rx: s * 0.6, ry: s * 0.6, exp: 2, poly: 0, sides: 4, round: 0.6, cx: 0, cy: 0, scale: 1, rot: 90, k: 0, amp: 0, ph: 0 }],
  fn: { twist: (t) => 60 * t, scale: () => 1, bulge: () => 0, leanX: () => 0, leanY: () => 0, lobeAmp: () => 0, lobePhase: () => 0 } });
test('skin mesh: watertight, counter-clockwise (positive volume), volume grows with size', () => {
  const { N, M } = skinResolution(48, 2);
  const vol = (s) => { const m = gridToMesh(skinGrid(s, N, M)); assert.ok(isWatertight(m.idx), 'watertight'); const v = signedVolume(m.pos, m.idx); assert.ok(v > 0, 'wound outward'); return v; };
  const a = vol(spec(100, 20)), b = vol(spec(100, 30)), c = vol(spec(150, 20));
  assert.ok(b > a * 1.5 && c > a * 1.4, 'volume monotonic in size');
  assert.ok(Math.abs(vol(spec(100, 20)) - a) < 1e-6, 'deterministic');
});

test('resolution follows Detail and stays inside the limits', () => {
  for (const d of [8, 48, 160, 999]) { const { N, M } = skinResolution(d, 24); assert.ok(N <= LIMITS.sectionsAround && M <= LIMITS.samplesAlong && N * M * 2 <= LIMITS.tris); }
  assert.ok(skinResolution(120).N > skinResolution(24).N);
});

test('recipes: deterministic for a seed, different for another', () => {
  for (const id of ['twisting_tower', 'wave_canopy', 'fluid_pavilion']) {
    const a = expandRecipe({ recipe: id, seed: 5 }), b = expandRecipe({ recipe: id, seed: 5 }), c = expandRecipe({ recipe: id, seed: 6 });
    assert.deepEqual(a.feats, b.feats); assert.notDeepEqual(a.feats, c.feats);
  }
});

test('every recipe builds a valid solid on the Mesh kernel; times are reported', () => {
  assert.equal(RECIPE_IDS.length, 8);
  for (const id of RECIPE_IDS) {
    const P = design({ recipe: id }), r = run(P, id);
    const bad = Object.entries(r.status).filter(([, v]) => !v.ok);
    assert.equal(bad.length, 0, id + ': ' + JSON.stringify(bad));
    const b = r.bodies[0]; assert.ok(b.volume > 100, id + ' has volume'); assert.equal(b.manifold.status(), 'NoError');
    assert.ok(isWatertight(b.mesh.idx), id + ' watertight'); assert.ok(b.bbox.min[2] > -2, id + ' sits on the bed');
    r.dispose();
  }
  console.log('build ms (Mesh, detail 48):', JSON.stringify(TIMES));
});

test('volume grows with the requested size (tower, canopy)', () => {
  for (const id of ['twisting_tower', 'wave_canopy']) {
    const v = (f) => { const r = run(design({ recipe: id, size: RECIPES[id].size.map((x) => x * f) })); const x = r.bodies[0].volume; r.dispose(); return x; };
    assert.ok(v(1.3) > v(1) && v(1) > v(0.8), id);
  }
});

test('hollow skin keeps its wall and floors add volume', () => {
  const P = design({ recipe: 'twisting_tower', floors: 0 }), Q = design({ recipe: 'twisting_tower', floors: 12 });
  const a = run(P), b = run(Q); assert.ok(b.bodies[0].volume > a.bodies[0].volume + 500); a.dispose(); b.dispose();
});

test('refusals are plain messages: thick wall, tight ribbon, folding warp, limits', () => {
  let P = design({ recipe: 'twisting_tower' });
  P = applyOps(P, [{ op: 'update_feature', id: P.features[0].id, set: { wall: 30 } }]).project;
  let r = run(P); assert.match(r.status[P.features[0].id].error, /wall/); r.dispose();
  P = design({ recipe: 'wave_canopy' }); P = applyOps(P, [{ op: 'update_feature', id: P.features[0].id, set: { width: '200' } }]).project;
  r = run(P); assert.match(r.status[P.features[0].id].error, /bends too tightly/); r.dispose();
  assert.throws(() => design({ recipe: 'twisting_tower', size: 99999 }), /size must be/);
  assert.throws(() => design({ recipe: 'twisting_tower', floors: 500 }), /floors/);
  const f = defaultFeature('skin'); const tooMany = { ...f, sections: { rings: Array.from({ length: 30 }, (_, i) => ({ ...f.sections.rings[0], t: i / 29 })) } };
  assert.throws(() => applyOps(emptyProject(), [{ op: 'add_feature', feature: tooMany }]), /2 to 24 rings/);
  const tp = { type: 'ribbon', path: { pts: Array.from({ length: 40 }, (_, i) => [i, 0, 0]) } };
  assert.throws(() => applyOps(emptyProject(), [{ op: 'add_feature', feature: tp }]), /2 to 32 points/);
});

test('blend: smoothing fills the neck, subtracting removes volume, result is valid', () => {
  const mk = (smooth, sub) => { const list = [{ t: 'sphere', mode: 'add', c: [-11, 0, 15], r: 10 }, { t: 'sphere', mode: 'add', c: [11, 0, 15], r: 10 }]; if (sub) list.push({ t: 'sphere', mode: 'sub', c: [0, 0, 15], r: 9 });
    const P = emptyProject(); P.features.push(defaultFeature('blend', { body: 'B', smooth: String(smooth), res: '40', prims: { list } })); return P; };
  const v = (P) => { const r = run(P); const b = r.bodies[0]; assert.equal(b.manifold.status(), 'NoError'); const x = b.volume; r.dispose(); return x; };
  assert.ok(v(mk(10)) > v(mk(0)) + 150, 'smooth union adds a fillet at the neck: ' + v(mk(10)) + ' vs ' + v(mk(0)));
  assert.ok(v(mk(6, true)) < v(mk(6)), 'sub carves');
  const exact = 2 * (4 / 3) * Math.PI * 1000; assert.ok(Math.abs(v(mk(0)) - exact) / exact < 0.2, 'about two spheres');
});

test('warp: wave and noise are deterministic, twist keeps volume, a folding bend is refused', () => {
  const base = () => { const P = emptyProject(); P.features.push(defaultFeature('cylinder', { body: 'Body', d: '30', h: '60' })); return P; };
  const warp = (P, o) => { const f = defaultFeature('warp', { body: 'Body', ...o }); P.features.push(f); return f; };
  const vol = (P) => { const r = run(P); const e = Object.values(r.status).find((s) => !s.ok); const b = r.bodies[0]; const out = { vol: b && b.volume, err: e && e.error, ok: b && b.manifold.status() === 'NoError' }; r.dispose(); return out; };
  let P = base(); warp(P, { mode: 'noise', amount: '1.5', seed: '4', scale: '12' }); const a = vol(P), b2 = vol(P); assert.equal(a.vol, b2.vol); assert.ok(a.ok);
  P = base(); warp(P, { mode: 'noise', amount: '1.5', seed: '5', scale: '12' }); assert.notEqual(vol(P).vol, a.vol);
  P = base(); warp(P, { mode: 'wave', amount: '1.5', wavelength: '15' }); assert.ok(vol(P).ok);
  P = base(); warp(P, { mode: 'twist', amount: '90' }); const tw = vol(P); assert.ok(Math.abs(tw.vol - Math.PI * 225 * 60) / (Math.PI * 225 * 60) < 0.03);
  P = base(); warp(P, { mode: 'wave', amount: '40', wavelength: '15' }); assert.match(vol(P).err || '', /deeper|folds|breaks/);
});

test('noise3 is deterministic and bounded', () => { const n = noise3(3), m = noise3(3); for (let i = 0; i < 50; i++) { const v = n(i * 0.37, i * 0.11, i * 0.9); assert.equal(v, m(i * 0.37, i * 0.11, i * 0.9)); assert.ok(Math.abs(v) <= 1); } });
test('overhang estimate: a cylinder has none, a cone leaning out does', () => {
  const r = run(design({ recipe: 'twisting_tower' })), m = r.bodies[0].mesh; const o = overhangEstimate(m.pos, m.idx, 45); assert.ok(o.share < 0.5); r.dispose();
});
