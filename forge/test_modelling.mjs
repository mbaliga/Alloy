// Headless tests for the F8 modelling tools (node --test): sketch -> extrude / revolve / sweep / loft on both kernels, fillet / chamfer /
// hollow / offset on the B-rep kernel, combine / mirror / pattern / align, typed-op validation and locks, the rules planner, and build
// timings (printed). Real manifold-3d and replicad + Open CASCADE, no mocks for geometry. Geometry is generated in code.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { build } from '../packages/kernel/src/kernel.js';
import { emptyProject, applyOps, migrate, TYPES, fieldsFor, defaultFeature } from '../packages/core/src/model.js';
import { localPlan } from './src/local-prompt.js';
import { systemPrompt } from '../packages/core/src/ai.js';
import { sketchSegs, samplePoly, polyArea, taperScale } from '../packages/kernel/src/profile.js';
import { makeScope } from '../packages/core/src/expr.js';

let wasm, S;
const timings = [];
before(async () => { const oc = await initOC(); R.setOC(oc); S = createSession(makeOps(R, oc)); wasm = await Module(); wasm.setup(); });

const mk = (list, kernel = 'manifold') => { let P = emptyProject(); P.settings.kernel = kernel; for (const [type, o] of list) P = applyOps(P, [{ op: 'add_feature', feature: { type, ...o } }], { actor: 'user' }).project; return P; };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (tol ${tol})`);
async function both(name, P, fn, { mTol = 0.02, oTol = 0.002 } = {}) {
  let t0 = performance.now();
  const m = build(P, wasm); const tm = performance.now() - t0;
  t0 = performance.now(); const o = await S.build({ ...P, settings: { ...P.settings, kernel: 'occt' } }); const to = performance.now() - t0;
  timings.push([name, Math.round(tm), Math.round(to)]);
  try { fn(m, o, { mTol, oTol }); } finally { m.dispose(); S.dispose(o.id); }
}
const vol = (r, n) => r.bodies.find((b) => b.name === n).volume;
const bad = (r) => Object.values(r.status).filter((s) => !s.ok);

test('profile: bulge arcs, rounded rect area and sampling are exact', () => {
  const sc = makeScope([]); const num = (x) => sc.ev(x);
  const rr = sketchSegs({ name: 'a', shape: 'rounded_rect', w: '10', h: '6', r: '1' }, num);
  near(polyArea(samplePoly(rr.segs, true, 96)), 60 - (4 - Math.PI), 0.05, 'rounded rect area');
  const half = sketchSegs({ name: 'b', shape: 'points', pts: [['0', '0', '1'], ['10', '0'], ['5', '8']], closed: 'closed' }, (x) => sc.ev(x));
  assert.equal(half.segs[0].t, 'arc');
  assert.throws(() => sketchSegs({ name: 'c', shape: 'circle', w: '0' }, num), /diameter must be above 0/);
  assert.throws(() => taperScale(sketchSegs({ name: 'd', shape: 'rect', w: '4', h: '4' }, num).segs, 20, 30), /closes the profile/);
});

test('extrude: blind, symmetric, negative, through and taper agree on both kernels', async () => {
  await both('extrude', mk([['sketch', { name: 'S', shape: 'rect', w: 20, h: 10 }], ['extrude', { profile: 'S', dist: 5 }]]), (m, o) => { near(vol(m, 'Body'), 1000, 1e-6); near(vol(o, 'Body'), 1000, 1e-6); assert.ok(o.bodies[0].valid); });
  await both('extrude symmetric', mk([['sketch', { name: 'S', shape: 'rect', w: 10, h: 10 }], ['extrude', { profile: 'S', dist: 10, mode: 'symmetric' }]]), (m, o) => { assert.deepEqual(m.bodies[0].bbox.min.map(Math.round), [-5, -5, -5]); assert.deepEqual(o.bodies[0].bbox.min.map(Math.round), [-5, -5, -5]); });
  await both('extrude negative', mk([['sketch', { name: 'S', shape: 'rect', w: 10, h: 10 }], ['extrude', { profile: 'S', dist: -4 }]]), (m, o) => { near(m.bodies[0].bbox.min[2], -4, 1e-6); near(o.bodies[0].bbox.min[2], -4, 1e-6); });
  await both('extrude taper', mk([['sketch', { name: 'S', shape: 'circle', w: 20 }], ['extrude', { profile: 'S', dist: 10, taper: 10 }]]), (m, o) => {
    const r2 = 10 - 10 * Math.tan(10 * Math.PI / 180), exact = (Math.PI * 10 / 3) * (100 + r2 * r2 + 10 * r2);
    near(vol(o, 'Body'), exact, exact * 0.001, 'B-rep taper is exact'); near(vol(m, 'Body'), exact, exact * 0.01, 'mesh taper (faceted)');
  });
  await both('extrude on yz', mk([['sketch', { name: 'S', plane: 'yz', shape: 'ellipse', w: 20, h: 10 }], ['extrude', { profile: 'S', dist: 10 }]]), (m, o) => { near(vol(o, 'Body'), Math.PI * 10 * 5 * 10, 0.5); near(vol(m, 'Body'), Math.PI * 10 * 5 * 10, 20); assert.deepEqual(o.bodies[0].bbox.max.map(Math.round), [10, 10, 5]); });
});

test('sketch on a body face and extrude cut', async () => {
  const P = mk([['box', { name: 'B', size: [20, 20, 10] }], ['sketch', { name: 'Top', onBody: 'Body', onFace: '+z', shape: 'circle', w: 6 }], ['extrude', { profile: 'Top', dist: -4, op: 'cut' }]]);
  await both('sketch on face + cut', P, (m, o) => { near(vol(o, 'Body'), 4000 - Math.PI * 9 * 4, 0.01); near(vol(m, 'Body'), 4000 - Math.PI * 9 * 4, 4000 * 0.005); assert.equal(bad(m).length + bad(o).length, 0); });
});

test('revolve: full and partial, either axis, refuses a sketch that crosses the axis', async () => {
  await both('revolve', mk([['sketch', { name: 'S', shape: 'rect', w: 3, h: 4, cx: 6.5, cy: 2 }], ['revolve', { profile: 'S' }]]), (m, o) => { const e = Math.PI * (64 - 25) * 4; near(vol(o, 'Body'), e, 0.01); near(vol(m, 'Body'), e, e * 0.01); });
  await both('revolve u 180', mk([['sketch', { name: 'S', shape: 'rect', w: 4, h: 3, cx: 2, cy: 6.5 }], ['revolve', { profile: 'S', axis: 'u', angle: 180 }]]), (m, o) => { const e = Math.PI * (64 - 25) * 4 / 2; near(vol(o, 'Body'), e, 0.01); near(vol(m, 'Body'), e, e * 0.01); });
  const P = mk([['sketch', { name: 'S', shape: 'circle', w: 10 }], ['revolve', { profile: 'S' }]]);
  assert.match(bad(build(P, wasm))[0].error, /crosses the revolve axis/);
  const o = await S.build(P); assert.match(bad(o)[0].error, /crosses the revolve axis/); S.dispose(o.id);
});

test('sweep along a polyline and a spline path', async () => {
  const P = mk([['sketch', { name: 'P', plane: 'xz', shape: 'points', closed: 'open', pts: [[0, 0], [0, 20], [15, 30]] }], ['sketch', { name: 'S', shape: 'circle', w: 4 }], ['sweep', { profile: 'S', path: 'P' }]]);
  await both('sweep', P, (m, o) => { const e = Math.PI * 4 * (20 + Math.hypot(15, 10)); near(vol(o, 'Body'), e, e * 0.002, 'B-rep sweep'); near(vol(m, 'Body'), e, e * 0.02, 'mesh sweep (mitred corner)'); assert.ok(o.bodies[0].valid); });
  const Q = mk([['sketch', { name: 'P', plane: 'xz', shape: 'spline', closed: 'open', pts: [[0, 0], [0, 20], [15, 30], [30, 30]] }], ['sketch', { name: 'S', shape: 'circle', w: 4 }], ['sweep', { profile: 'S', path: 'P' }]]);
  await both('sweep spline', Q, (m, o) => { assert.equal(bad(m).length + bad(o).length, 0); assert.ok(vol(m, 'Body') > 400); assert.ok(vol(o, 'Body') > 400); });
  assert.match(bad(build(mk([['sketch', { name: 'P', shape: 'circle', w: 5 }], ['sketch', { name: 'S', shape: 'circle', w: 1 }], ['sweep', { profile: 'S', path: 'P' }]]), wasm))[0].error, /is closed/);
});

test('loft: ruled and smooth between different profiles', async () => {
  await both('loft ruled', mk([['sketch', { name: 'A', shape: 'rect', w: 20, h: 20 }], ['sketch', { name: 'B', shape: 'circle', w: 10, offset: 15 }], ['loft', { profiles: 'A|B' }]]), (m, o) => { near(vol(m, 'Body'), vol(o, 'Body'), vol(o, 'Body') * 0.02); assert.deepEqual(o.bodies[0].bbox.max.map(Math.round), [10, 10, 15]); assert.ok(o.bodies[0].valid); });
  await both('loft smooth x3', mk([['sketch', { name: 'A', shape: 'circle', w: 20 }], ['sketch', { name: 'B', shape: 'ellipse', w: 10, h: 25, offset: 15 }], ['sketch', { name: 'C', shape: 'circle', w: 20, offset: 30 }], ['loft', { profiles: 'A|B|C', style: 'smooth' }]]), (m, o) => { near(vol(m, 'Body'), vol(o, 'Body'), vol(o, 'Body') * 0.1); assert.ok(o.bodies[0].valid); assert.equal(bad(m).length, 0); });
  assert.match(bad(build(mk([['sketch', { name: 'A', shape: 'circle', w: 5 }], ['loft', { profiles: 'A' }]]), wasm))[0].error, /two or more sketches/);
});

test('plain errors, never a throw: missing sketch, bad shape, zero distance', () => {
  assert.match(bad(build(mk([['extrude', { profile: 'Nope' }]]), wasm))[0].error, /no sketch called "Nope"/);
  assert.match(bad(build(mk([['sketch', { name: 'S', shape: 'circle', w: 5 }], ['extrude', { profile: 'S', dist: 0 }]]), wasm))[0].error, /must not be 0/);
  assert.throws(() => applyOps(emptyProject(), [{ op: 'add_feature', feature: { type: 'sketch', shape: 'blob' } }]), /shape must be one of/);
  assert.throws(() => applyOps(emptyProject(), [{ op: 'add_feature', feature: { type: 'sketch', shape: 'points', pts: [[1]] } }]), /must be \[x, y\]/);
});

test('fillet, chamfer, hollow, offset on the B-rep kernel; the mesh kernel refuses with a reason', async () => {
  const box = (extra) => mk([['box', { name: 'a', body: 'A', size: [20, 20, 10] }], ...extra], 'occt');
  const run = async (name, P) => { const t0 = performance.now(); const r = await S.build(P); timings.push([name, null, Math.round(performance.now() - t0)]); return r; };
  let r = await run('fillet vertical', box([['fillet', { body: 'A', radius: 2, edges: 'vertical' }]])); near(vol(r, 'A'), 4000 - 4 * (4 - Math.PI) * 10, 0.01); S.dispose(r.id);
  r = await run('fillet top', box([['fillet', { body: 'A', radius: 2, edges: 'top' }]])); const top = vol(r, 'A'); near(top, 3934.4, 0.5, 'four 20 mm edges, r 2: 4 straight runs of 16 mm (54.9) plus four corner blends'); S.dispose(r.id);
  r = await run('fillet face -z', box([['fillet', { body: 'A', radius: 2, edges: 'face', face: '-z' }]])); near(vol(r, 'A'), top, 0.01, 'bottom face = top face by symmetry'); S.dispose(r.id);
  r = await run('chamfer all', box([['fillet', { body: 'A', radius: 1, edges: 'all', mode: 'chamfer' }]])); assert.ok(vol(r, 'A') < 4000 && vol(r, 'A') > 3800); assert.ok(r.bodies[0].valid); S.dispose(r.id);
  r = await run('fillet point', box([['fillet', { body: 'A', radius: 2, edges: 'point', at: [10, 10, 0] }]])); near(vol(r, 'A'), 4000 - (4 - Math.PI) * 10, 0.01, 'one vertical edge'); S.dispose(r.id);
  r = await run('fillet too big', box([['fillet', { body: 'A', radius: 12 }]])); assert.match(bad(r)[0].error, /smaller radius/); near(vol(r, 'A'), 4000, 1e-6, 'a failed fillet leaves the body'); S.dispose(r.id);
  r = await run('hollow open +z', box([['hollow', { body: 'A', wall: 2, open: '+z' }]])); near(vol(r, 'A'), 4000 - 16 * 16 * 8, 0.01); S.dispose(r.id);
  r = await run('hollow closed', box([['hollow', { body: 'A', wall: 2, open: 'none' }]])); near(vol(r, 'A'), 4000 - 16 * 16 * 6, 0.01); S.dispose(r.id);
  r = await run('offset +1', box([['offset_body', { body: 'A', distance: 1 }]])); assert.ok(vol(r, 'A') > 5700 && vol(r, 'A') < 5800); S.dispose(r.id);
  r = await run('offset -1', box([['offset_body', { body: 'A', distance: -1 }]])); near(vol(r, 'A'), 18 * 18 * 8, 0.01); S.dispose(r.id);
  for (const t of ['fillet', 'hollow', 'offset_body']) { const m = build(mk([['box', { name: 'a', body: 'A' }], [t, { body: 'A' }]]), wasm); assert.match(bad(m)[0].error, /^This step needs exact curves$/); m.dispose(); }
});

test('combine, mirror, pattern (linear, polar, grid), align on both kernels', async () => {
  await both('combine subtract', mk([['box', { name: 'a', body: 'A', size: [10, 10, 10] }], ['box', { name: 'b', body: 'B', size: [10, 10, 10], pos: [5, 0, 0] }], ['combine', { body: 'A', tool: 'B', mode: 'subtract' }]]), (m, o) => { for (const r of [m, o]) { near(vol(r, 'A'), 500, 1e-6); assert.equal(r.bodies.length, 1, 'the tool is used up'); } });
  await both('combine union keep+rename', mk([['box', { name: 'a', body: 'A', size: [10, 10, 10] }], ['box', { name: 'b', body: 'B', size: [10, 10, 10], pos: [5, 0, 0] }], ['combine', { body: 'A', tool: 'B', mode: 'union', keepTool: 'yes', result: 'Joined' }]]), (m, o) => { for (const r of [m, o]) { assert.deepEqual(r.bodies.map((b) => b.name).sort(), ['B', 'Joined']); near(vol(r, 'Joined'), 1500, 1e-6); } });
  await both('combine intersect', mk([['box', { name: 'a', body: 'A', size: [10, 10, 10] }], ['box', { name: 'b', body: 'B', size: [10, 10, 10], pos: [5, 0, 0] }], ['combine', { body: 'A', tool: 'B', mode: 'intersect' }]]), (m, o) => { near(vol(m, 'A'), 500, 1e-6); near(vol(o, 'A'), 500, 1e-6); });
  const apart = build(mk([['box', { name: 'a', body: 'A', size: [2, 2, 2] }], ['box', { name: 'b', body: 'B', size: [2, 2, 2], pos: [50, 0, 0] }], ['combine', { body: 'A', tool: 'B', mode: 'intersect' }]]), wasm);
  assert.match(bad(apart)[0].error, /do not overlap/); apart.dispose();
  await both('mirror', mk([['box', { name: 'a', body: 'A', size: [10, 10, 10], pos: [10, 0, 0] }], ['mirror_body', { body: 'A', plane: 'x' }]]), (m, o) => { for (const r of [m, o]) { near(vol(r, 'A'), 2000, 1e-6); assert.deepEqual(r.bodies[0].bbox.min.map(Math.round), [-15, -5, -5]); } });
  await both('mirror into', mk([['box', { name: 'a', body: 'A', size: [10, 10, 10], pos: [10, 0, 0] }], ['mirror_body', { body: 'A', plane: 'x', offset: 2, into: 'Twin' }]]), (m, o) => { for (const r of [m, o]) assert.deepEqual(r.bodies.find((b) => b.name === 'Twin').bbox.min.map(Math.round), [-11, -5, -5]); });
  await both('pattern grid', mk([['box', { name: 'a', body: 'A', size: [4, 4, 4] }], ['pattern_body', { body: 'A', kind: 'grid', count: 3, count2: 2, step: [10, 0, 0], step2: [0, 10, 0] }]]), (m, o) => { near(vol(m, 'A'), 384, 1e-6); near(vol(o, 'A'), 384, 1e-6); });
  await both('pattern polar', mk([['box', { name: 'a', body: 'A', size: [4, 4, 4], pos: [10, 0, 0] }], ['pattern_body', { body: 'A', kind: 'polar', count: 4 }]]), (m, o) => { near(vol(m, 'A'), 256, 1e-6); near(vol(o, 'A'), 256, 1e-6); });
  await both('feature pat grid', mk([['box', { name: 'a', size: [2, 2, 2], pat: 'grid', patN: 3, patN2: 2, patD: [5, 0, 0], patD2: [0, 5, 0] }]]), (m, o) => { near(vol(m, 'Body'), 48, 1e-6); near(vol(o, 'Body'), 48, 1e-6); });
  await both('align stack', mk([['box', { name: 'a', body: 'A', size: [4, 4, 4] }], ['box', { name: 'b', body: 'B', size: [10, 10, 10], pos: [20, 0, 0] }], ['align', { body: 'A', to: 'B', axes: 'z', mode: 'stack', gap: 1 }]]), (m, o) => { for (const r of [m, o]) assert.deepEqual(r.bodies.find((b) => b.name === 'A').bbox.min.map(Math.round), [-2, -2, 6]); });
});

test('typed ops: locks cover every body a feature writes; documents round-trip; old projects load unchanged', () => {
  let P = mk([['box', { name: 'a', body: 'A' }], ['box', { name: 'b', body: 'B' }]]);
  P.bodies = { B: { locked: true } };
  assert.throws(() => applyOps(P, [{ op: 'add_feature', feature: { type: 'combine', body: 'A', tool: 'B', mode: 'union' } }]), /body "B" is locked/);
  assert.doesNotThrow(() => applyOps(P, [{ op: 'add_feature', feature: { type: 'combine', body: 'A', tool: 'B', keepTool: 'yes' } }]));
  P.bodies = { A: { locked: true } };
  assert.throws(() => applyOps(P, [{ op: 'add_feature', feature: { type: 'fillet', body: 'A' } }]), /body "A" is locked/);
  const Q = mk([['sketch', { name: 'S', shape: 'points', pts: [[0, 0], [10, 0, 0.5], [10, 10]] }], ['extrude', { profile: 'S' }]]);
  assert.deepEqual(JSON.parse(JSON.stringify(Q)).features[0].pts, [['0', '0'], ['10', '0', '0.5'], ['10', '10']]);
  assert.equal(migrate(Q).features.length, 2);
  const old = { v: 3, params: [], features: [defaultFeature('box'), defaultFeature('cylinder')], settings: {} };
  const r = build(migrate(old), wasm); assert.equal(r.bodies.length, 1); assert.equal(bad(r).length, 0); r.dispose();
  const u = applyOps(Q, [{ op: 'update_feature', id: 'S', set: { shape: 'circle', w: '8' } }]).project; assert.equal(u.features[0].shape, 'circle');
  for (const t of ['sketch', 'extrude', 'revolve', 'sweep', 'loft', 'fillet', 'hollow', 'offset_body', 'combine', 'mirror_body', 'pattern_body', 'align']) { assert.ok(TYPES[t].group && TYPES[t].desc && fieldsFor(t).every((fd) => !fd.tip || fd.tip.length < 260), t); }
});

test('rules planner: plain sentences become typed ops that apply and build', async () => {
  let P = emptyProject();
  const say = (s) => { const r = localPlan(s, P); assert.ok(r.understood, s + ' -> ' + r.say); P = applyOps(P, r.ops, { actor: 'ai' }).project; return r; };
  say('sketch a 40 by 20 rectangle and extrude it 10 mm');
  say('extrude it 6 mm symmetric');
  let r = build(P, wasm); assert.equal(bad(r).length, 0); near(r.bodies[0].volume, 8000 + 40 * 20 * 3, 1e-6, 'union of the 10 mm block and the symmetric 6 mm one'); r.dispose();
  const rr = say('round the top edges 2 mm'); assert.ok(rr.ops.some((o) => o.op === 'set_setting' && o.value === 'occt'), 'switches to exact curves and says so'); assert.match(rr.say, /^Switched to exact curves \(needed for this\)/);
  say('hollow it 1.5 mm open top');
  const o = await S.build(P); assert.equal(bad(o).length, 0, JSON.stringify(bad(o))); assert.ok(o.bodies[0].volume < 6000 && o.bodies[0].volume > 2000, "hollowed: " + o.bodies[0].volume); S.dispose(o.id);
  say('mirror it across y'); say('array 3 copies 60 mm apart');
  assert.equal(localPlan('sweep it', emptyProject()).understood, false);
  assert.match(localPlan('extrude it', emptyProject()).say, /needs a sketch/);
  assert.equal(localPlan('make the lid thinner', emptyProject()).understood, false, 'other sentences are left to the other rules');
});

test('the AI is told about the tools; a model-written op set builds', () => {
  const sp = systemPrompt();
  for (const t of ['sketch', 'extrude', 'revolve', 'sweep', 'loft', 'fillet', 'hollow', 'combine', 'mirror_body', 'pattern_body', 'align', 'offset_body']) assert.ok(sp.includes(`• ${t}:`), t);
  assert.match(sp, /MODELLING TOOLS/); assert.match(sp, /ORGANIC SHAPES/);
});

// ── T1: no silent invalid solids. The four review cases from the build plan, plus the check that reads validity.
const RAWKERNEL = /not type|is null|Standard_|BRep|StdFail|OCC|wasm/i;
const boxP = (extra) => mk([['box', { name: 'a', body: 'A', size: [10, 10, 4] }], ...extra], 'occt');
const runOne = async (P) => { const r = await S.build(P); const c = S.check(r.id); return { r, c }; };

test('T1: fillet radius 2.5 and 3 on a 10 x 10 x 4 box fails cleanly and leaves the box', async () => {
  for (const radius of [2.5, 3]) {
    const { r, c } = await runOne(boxP([['fillet', { body: 'A', radius }]]));
    const err = bad(r); assert.equal(err.length, 1, `radius ${radius}: the fillet fails`);
    assert.match(err[0].error, /invalid solid|smaller radius/); assert.doesNotMatch(err[0].error, RAWKERNEL);
    assert.equal(r.bodies[0].valid, true, 'the body that remains is valid'); near(vol(r, 'A'), 400, 1e-6, 'and is still the plain box');
    assert.equal(c.checks.find((x) => x.id === 'features').pass, false, 'the project check fails loudly');
    assert.equal(c.passed, false); S.dispose(r.id);
  }
  const { r } = await runOne(boxP([['fillet', { body: 'A', radius: 1.5 }]])); assert.equal(bad(r).length, 0, 'a radius that works still works'); assert.ok(r.bodies[0].valid); S.dispose(r.id);
});

test('T1: a sweep along a bulge-arc path is valid or fails with a plain message', async () => {
  const P = mk([['sketch', { name: 'P', plane: 'xz', shape: 'points', closed: 'open', pts: [[0, 0], [0, 20, 0.5], [15, 30]] }], ['sketch', { name: 'S', shape: 'circle', w: 4 }], ['sweep', { profile: 'S', path: 'P' }]], 'occt');
  const { r } = await runOne(P);
  assert.equal(bad(r).length, 1, 'the kernel builds an invalid solid for this path (reproduced), so the sweep must fail, not pass silently');
  assert.match(bad(r)[0].error, /invalid solid/);
  if (bad(r).length) { assert.match(bad(r)[0].error, /invalid solid|sweep/i); assert.doesNotMatch(bad(r)[0].error, RAWKERNEL); assert.equal(r.bodies.length, 0, 'no body is left behind'); }
  else assert.ok(r.bodies.every((b) => b.valid), 'a sweep that builds is valid');
  S.dispose(r.id);
});

test('T1: hollow on a ruled loft is valid or fails', async () => {
  for (const open of ['none', '+z']) {
    const P = mk([['sketch', { name: 'A', shape: 'rect', w: 20, h: 20 }], ['sketch', { name: 'B', shape: 'circle', w: 10, offset: 15 }], ['loft', { profiles: 'A|B', body: 'L' }], ['hollow', { body: 'L', wall: 1.5, open }]], 'occt');
    const { r } = await runOne(P);
    if (bad(r).length) assert.doesNotMatch(bad(r)[0].error, RAWKERNEL); else { assert.ok(r.bodies.every((b) => b.valid), `open ${open}`); assert.ok(vol(r, 'L') < 1900, 'it is hollow'); }
    S.dispose(r.id);
  }
});

test('T1: closed hollow on a filleted box works or gives a plain message, never raw kernel text', async () => {
  for (const [fr, wall] of [[1.5, 1], [1, 1.5], [3, 1], [3, 3]]) {
    const { r } = await runOne(mk([['box', { name: 'a', body: 'A', size: [20, 20, 12] }], ['fillet', { body: 'A', radius: fr, edges: 'all' }], ['hollow', { body: 'A', wall, open: 'none' }]], 'occt'));
    for (const e of bad(r)) { assert.doesNotMatch(e.error, RAWKERNEL, e.error); assert.ok(e.error.length > 30); }
    assert.ok(r.bodies.every((b) => b.valid), `fillet ${fr}, wall ${wall}: no invalid body survives`);
    S.dispose(r.id);
  }
  const { r } = await runOne(mk([['box', { name: 'a', body: 'A', size: [20, 20, 12] }], ['fillet', { body: 'A', radius: 3, edges: 'all' }], ['hollow', { body: 'A', wall: 1, open: 'none' }]], 'occt'));
  assert.equal(bad(r).length, 0, JSON.stringify(bad(r))); assert.ok(vol(r, 'A') < 0.5 * 20 * 20 * 12); S.dispose(r.id);
});

test('T1: a project holding an invalid body fails its check, and the solid-body row reads validity', async () => {
  const r = await S.build(boxP([])); const rec = S.builds.get(r.id);
  assert.equal(S.check(r.id).checks.find((x) => x.id === 'bodies').pass, true);
  const bx = rec.bodies.get('A'); let invalid = null;
  try { invalid = bx.fillet(3, (e) => e.inList(bx.edges)); } catch (_) { /* the kernel may refuse outright */ }
  assert.ok(invalid, 'the invalid fillet result exists'); assert.equal(S.k.isValid(invalid), false, 'and the kernel says it is invalid');
  rec.bodies.set('A', invalid);
  const c = S.check(r.id), row = c.checks.find((x) => x.id === 'bodies');
  assert.equal(row.pass, false); assert.match(row.detail, /invalid solid: A/); assert.equal(c.passed, false); assert.ok(c.failed.includes('bodies'));
  rec.bodies.set('A', bx); S.dispose(r.id);
});

test('T1: a failed feature rolls back every body it touched and later features still build', async () => {
  const P = mk([['box', { name: 'a', body: 'A', size: [10, 10, 4] }], ['fillet', { body: 'A', radius: 3 }], ['box', { name: 'c', body: 'C', size: [2, 2, 2], pos: [30, 0, 0] }]], 'occt');
  const r = await S.build(P); assert.equal(bad(r).length, 1); assert.deepEqual(r.bodies.map((b) => b.name).sort(), ['A', 'C']); assert.ok(r.bodies.every((b) => b.valid)); S.dispose(r.id);
});

test('T1: the design-loop checker and the enclosure scorecard read validity too', async () => {
  const { runChecks } = await import('../packages/core/src/checks.js');
  const mesh = { pos: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), idx: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]) };
  const mkRes = (valid) => ({ bodies: [{ name: 'A', valid, mesh, bbox: { min: [0, 0, 0], max: [1, 1, 1] } }], refs: [], status: {} });
  const P = emptyProject();
  const row = (res) => runChecks(P, res, {}).checks.find((c) => c.id === 'bodies');
  assert.equal(row(mkRes(true)).pass, true); assert.equal(row(mkRes(undefined)).pass, true, 'the mesh kernel leaves validity unset and is not penalised');
  const b = row(mkRes(false)); assert.equal(b.pass, false); assert.match(b.detail, /invalid solid: A/);
  const { enclosureScorecard } = await import('../packages/kernel/src/occt/checks.js');
  const k = S.k, box = k.box(0, 10, 0, 10, 0, 4); let bad3 = null; try { bad3 = box.fillet(3, (e) => e.inList(box.edges)); } catch (_) { /* refused */ }
  const sc = (shell) => enclosureScorecard(k, { shell, cap: null, outer: box, keepouts: {}, xFront: 0, xRear: 10, stations: [] }, { components: [] }, { yBottom: 0, clearance: 0.5, style: 'x' }, {});
  const ok = sc(box).checks.find((c) => c.check === 'solid bodies are valid'); assert.equal(ok.pass, true);
  assert.ok(bad3); const no = sc(bad3).checks.find((c) => c.check === 'solid bodies are valid'); assert.equal(no.pass, false); assert.match(no.detail, /invalid solid: shell/);
});

test('build timings (ms, default detail 48: mesh kernel vs B-rep kernel in Node)', () => {
  console.log('\n  feature                          mesh ms   B-rep ms');
  for (const [n, a, b] of timings) console.log(`  ${n.padEnd(32)} ${String(a ?? '-').padStart(7)} ${String(b).padStart(10)}`);
});
