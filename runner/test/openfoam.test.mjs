// The OpenFOAM adapter's plumbing WITHOUT OpenFOAM: the flow job schema, the case files as text, the reader of the mesh and the face
// flux (lib/foamread.mjs) on meshes written here with a known flux, and the adapter against stub programs that stand in for blockMesh,
// snappyHexMesh and simpleFoam and leave what OpenFOAM would (a polyMesh and a phi). The adapter against a REAL OpenFOAM is
// test/openfoam-real.test.mjs (CI). No reference file may be made from this test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateJob } from '../src/protocol.mjs';
import { openfoam, planeCut, projectDir } from '../src/adapters/openfoam.mjs';
import { foamFiles, flowBox, metreStl } from '../src/lib/foamcase.mjs';
import { readCase, cutFlux, patchFluxes, readFaces, readBoundary } from '../src/lib/foamread.mjs';
import { parseStl, meshStats } from '../src/lib/stl.js';
import { describeAdapters, pickAdapter } from '../src/adapters/index.mjs';
import { boxStl, b64, testConfig, tmpDir } from './helpers.mjs';

const flowJob = (over = {}) => ({
  protocol: 1, kind: 'flow', adapter: 'auto', label: 'duct',
  bodies: [{ name: 'Case', format: 'stl', data_b64: b64(boxStl(60, 40, 30)) }],
  flow: { speed_ms: 2, dir: '+x', planes: [{ id: 'p1', point_mm: [30, 20, 15], normal: [1, 0, 0], bounds_mm: [30, 30, 0, 40, 0, 30] }] },
  options: { mesh_size_mm: 3 }, ...over,
});
const balanced = (t) => (t.match(/\{/g) || []).length === (t.match(/\}/g) || []).length && (t.match(/\(/g) || []).length === (t.match(/\)/g) || []).length;

test('flow jobs: the schema accepts a valid job and names the wrong field; materials are not needed; the CX-10 options have defaults and limits', () => {
  const cfg = testConfig(), job = validateJob(flowJob(), cfg); assert.equal(job.kind, 'flow'); assert.equal(job.flow.nu_m2s, 1.55e-5); assert.equal(job.flow.planes.length, 1); assert.match(job.warnings.join(' '), /closed walls in a box of air/);
  assert.deepEqual([job.flow.downstream_mm, job.flow.sides, job.flow.turbulence, job.flow.iterations], [0, 'slip', 'kOmegaSST', 2000], 'left out, a job is as before A5 wrote it');
  const bad = (mut, re) => { const j = flowJob(); mut(j); assert.throws(() => validateJob(j, cfg), re); };
  bad((j) => { j.flow = undefined; }, /needs a flow object/); bad((j) => { j.flow.speed_ms = 0; }, /speed_ms/); bad((j) => { j.flow.dir = 'up'; }, /flow\.dir/); bad((j) => { j.flow.planes[0].normal = [0, 0, 0]; }, /non-zero normal/);
  bad((j) => { j.flow.planes[0].bounds_mm = [1, 2]; }, /bounds_mm/); bad((j) => { j.flow.planes.push({ ...j.flow.planes[0] }); }, /unique/); bad((j) => { j.adapter = 'elmer'; }, /needs adapter auto or openfoam/);
  bad((j) => { j.flow.sides = 'wall'; }, /flow\.sides/); bad((j) => { j.flow.turbulence = 'kEpsilon'; }, /flow\.turbulence/); bad((j) => { j.flow.iterations = 5; }, /flow\.iterations/); bad((j) => { j.flow.downstream_mm = -1; }, /downstream_mm/);
  assert.throws(() => validateJob({ ...flowJob(), kind: 'structural' }, cfg), /material needs E_Pa/);
});

test('case files: well formed, in metres, both turbulence dictionaries, no function objects, the inlet upstream, the box and the side condition as asked', () => {
  const cfg = testConfig(), job = validateJob(flowJob(), cfg), { files, info } = foamFiles(job, job.bodies);
  for (const f of ['system/blockMeshDict', 'system/snappyHexMeshDict', 'system/controlDict', 'system/fvSchemes', 'system/fvSolution', 'constant/transportProperties', 'constant/momentumTransport', 'constant/turbulenceProperties', '0/U', '0/p', '0/k', '0/omega', '0/nut']) { assert.ok(files[f], f); assert.ok(balanced(files[f]), `${f}: braces and parentheses balance`); assert.match(files[f], /FoamFile/); }
  assert.match(files['system/controlDict'], /application simpleFoam;/); assert.match(files['system/controlDict'], /functions\n\{\n\}/, 'no function object: they do not start in the pinned OpenFOAM'); assert.match(files['system/controlDict'], /writeFormat ascii;/); assert.match(files['system/controlDict'], /writeCompression off;/);
  assert.match(files['constant/turbulenceProperties'], /RASModel kOmegaSST;/, 'ESI OpenFOAM reads RASModel'); assert.match(files['constant/momentumTransport'], /model kOmegaSST;/, 'the Foundation reads model');
  assert.match(files['0/U'], /inlet \{ type fixedValue; value uniform \(2 0 0\);/); assert.match(files['0/U'], /\.\*body_\.\*/); assert.match(files['0/U'], /sides \{ type slip; \}/); assert.match(files['constant/transportProperties'], /nu 0\.0000155;/);
  assert.match(files['system/snappyHexMeshDict'], /file "body_0\.stl"/); assert.match(files['system/snappyHexMeshDict'], /locationInMesh \(/); assert.match(files['system/snappyHexMeshDict'], /around \{ mode inside; levels \(\(1e15 2\)\); \}/);
  const bm = files['system/blockMeshDict']; assert.match(bm, /convertToMeters 0\.001;/); assert.match(bm, /inlet\s*\{\s*type patch;\s*faces\s*\(\s*\(0 4 7 3\)/); assert.match(bm, /outlet\s*\{\s*type patch;\s*faces\s*\(\s*\(1 2 6 5\)/);
  assert.equal(info.cell_mm, 3); assert.equal(info.background_mm, 12, 'the background is 4 h, refined twice at the bodies');
  const down = validateJob(flowJob({ flow: { speed_ms: 1, dir: '-y', planes: [] } }), cfg), f2 = foamFiles(down, down.bodies).files; assert.match(f2['system/blockMeshDict'], /inlet\s*\{\s*type patch;\s*faces\s*\(\s*\(3 7 6 2\)/, 'flow along -y enters on the +y face'); assert.match(f2['0/U'], /uniform \(0 -1 0\)/);
  const b = flowBox(job.bodies, job.flow); assert.ok(b.lo[0] < 0 && Math.abs(b.hi[0] - (60 + 2 * b.margin)) < 1e-9, 'downstream margin is twice the side margin by default'); assert.ok(info.cells_background.every((n) => n >= 4));
  // CX-10: a box and side condition like the Airflow package's, and a laminar option
  const like = validateJob(flowJob({ flow: { speed_ms: 2, dir: '+x', margin_mm: 28, downstream_mm: 70, sides: 'velocity', turbulence: 'laminar', planes: [] } }), cfg), f3 = foamFiles(like, like.bodies);
  const b3 = flowBox(like.bodies, like.flow); assert.deepEqual([b3.lo[0], b3.hi[0], b3.lo[1], b3.hi[1]], [-28, 130, -28, 68]);
  assert.match(f3.files['0/U'], /sides \{ type fixedValue; value uniform \(2 0 0\); \}/); assert.match(f3.files['constant/turbulenceProperties'], /simulationType laminar;/); assert.ok(!f3.files['0/k'] && !f3.files['0/omega'], 'laminar: no turbulence fields');
});

test('the STL goes into the case in metres (A5 wrote millimetres into a case in metres: the body was a thousand times too large)', () => {
  const m = parseStl(metreStl(boxStl(60, 40, 30))), s = meshStats(m.positions, m.indices);
  assert.ok(Math.abs(s.max[0] - 0.06) < 1e-7 && Math.abs(s.max[1] - 0.04) < 1e-7 && Math.abs(s.max[2] - 0.03) < 1e-7, JSON.stringify(s.max));
});

// ───────── a structured mesh written here in OpenFOAM's format, with a flux field we choose
function writeMesh(dir, { nx, ny, nz, L = [0.03, 0.02, 0.01] }, fluxOf, series = [['150', 1]]) {
  const pm = path.join(dir, 'constant', 'polyMesh'); fs.mkdirSync(pm, { recursive: true });
  const P = (i, j, k) => i + (nx + 1) * (j + (ny + 1) * k), C = (i, j, k) => i + nx * (j + ny * k), pts = [];
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) pts.push([i * L[0] / nx, j * L[1] / ny, k * L[2] / nz]);
  const faces = [], owner = [], neigh = [], phi = [], bfaces = { inlet: [], outlet: [], sides: [] };
  const xFace = (i, j, k) => [P(i, j, k), P(i, j + 1, k), P(i, j + 1, k + 1), P(i, j, k + 1)], yFace = (i, j, k) => [P(i, j, k), P(i, j, k + 1), P(i + 1, j, k + 1), P(i + 1, j, k)], zFace = (i, j, k) => [P(i, j, k), P(i + 1, j, k), P(i + 1, j + 1, k), P(i, j + 1, k)];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) { faces.push(xFace(i, j, k)); owner.push(C(i - 1, j, k)); neigh.push(C(i, j, k)); phi.push(fluxOf('x', i, j, k)); }
  for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) { faces.push(yFace(i, j, k)); owner.push(C(i, j - 1, k)); neigh.push(C(i, j, k)); phi.push(fluxOf('y', i, j, k)); }
  for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { faces.push(zFace(i, j, k)); owner.push(C(i, j, k - 1)); neigh.push(C(i, j, k)); phi.push(fluxOf('z', i, j, k)); }
  const nInt = faces.length, bphi = { inlet: [], outlet: [], sides: [] };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { bfaces.inlet.push([xFace(0, j, k), C(0, j, k)]); bphi.inlet.push(-fluxOf('x', 0, j, k)); }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { bfaces.outlet.push([xFace(nx, j, k), C(nx - 1, j, k)]); bphi.outlet.push(fluxOf('x', nx, j, k)); }
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { bfaces.sides.push([yFace(i, 0, k), C(i, 0, k)], [yFace(i, ny, k), C(i, ny - 1, k)]); bphi.sides.push(0, 0); }
  const bnd = []; for (const name of ['inlet', 'outlet', 'sides']) { bnd.push({ name, start: faces.length, n: bfaces[name].length }); for (const [f, c] of bfaces[name]) { faces.push(f); owner.push(c); } }
  const head = (cls, obj) => `/* written by the test */\nFoamFile\n{\n    version 2.0;\n    format ascii;\n    class ${cls};\n    object ${obj};\n}\n// comment\n\n`;
  fs.writeFileSync(path.join(pm, 'points'), `${head('vectorField', 'points')}${pts.length}\n(\n${pts.map((p) => `(${p.join(' ')})`).join('\n')}\n)\n`);
  fs.writeFileSync(path.join(pm, 'faces'), `${head('faceList', 'faces')}${faces.length}\n(\n${faces.map((f) => `${f.length}(${f.join(' ')})`).join('\n')}\n)\n`);
  fs.writeFileSync(path.join(pm, 'owner'), `${head('labelList', 'owner')}${owner.length}\n(\n${owner.join('\n')}\n)\n`);
  fs.writeFileSync(path.join(pm, 'neighbour'), `${head('labelList', 'neighbour')}${neigh.length}\n(\n${neigh.join('\n')}\n)\n`);
  fs.writeFileSync(path.join(pm, 'boundary'), `${head('polyBoundaryMesh', 'boundary')}${bnd.length}\n(\n${bnd.map((b) => `    ${b.name}\n    {\n        type patch;\n        nFaces ${b.n};\n        startFace ${b.start};\n    }`).join('\n')}\n)\n`);
  fs.mkdirSync(path.join(dir, '0'), { recursive: true });
  const list = (a) => (a.length ? `nonuniform List<scalar> ${a.length}\n(\n${a.join('\n')}\n)` : 'uniform 0');
  for (const [t, f] of series) {
    fs.mkdirSync(path.join(dir, t), { recursive: true }); const sc = (a) => a.map((v) => v * f);
    fs.writeFileSync(path.join(dir, t, 'phi'), `${head('surfaceScalarField', 'phi')}dimensions [0 3 -1 0 0 0 0];\n\ninternalField ${list(sc(phi))};\n\nboundaryField\n{\n    inlet\n    {\n        type calculated;\n        value ${list(sc(bphi.inlet))};\n    }\n    outlet\n    {\n        type calculated;\n        value ${list(sc(bphi.outlet))};\n    }\n    sides\n    {\n        type slip;\n        value ${list(bphi.sides)};\n    }\n}\n`);
  }
  return { nInt, cells: nx * ny * nz };
}

test('reader: a uniform stream through a structured mesh; every cut across it carries the whole flow, a cut limited to part of the section carries its share, patches balance', () => {
  const dir = tmpDir(), A = 0.02 * 0.01, q = 2 * A / (4 * 2); // 2 m/s over a 4 x 2 face section
  const m = writeMesh(dir, { nx: 6, ny: 4, nz: 2 }, (ax) => (ax === 'x' ? q : 0));
  const C = readCase(dir); assert.equal(C.time, '150'); assert.equal(C.nCells, m.cells); assert.equal(C.neighbour.length, m.nInt);
  for (const x of [0.0051, 0.012, 0.0249]) { const r = cutFlux(C, { point: [x, 0, 0], normal: [1, 0, 0], bounds: [-1, 1, -1, 1, -1, 1] }); assert.ok(Math.abs(r.net - 2 * A) < 1e-15, `cut at ${x}: ${r.net}`); assert.equal(r.backward, 0); assert.equal(r.faces, 8); }
  const half = cutFlux(C, planeCut({ point_mm: [15, 0, 0], normal: [1, 0, 0], bounds_mm: [0, 0, 0, 10, 0, 10] })); assert.ok(Math.abs(half.net - A) < 1e-15, 'cells with centres in y 0..10 mm: half the section'); assert.equal(half.faces, 4);
  const rev = cutFlux(C, { point: [0.015, 0, 0], normal: [-2, 0, 0], bounds: [-1, 1, -1, 1, -1, 1] }); assert.ok(Math.abs(rev.net + 2 * A) < 1e-15 && Math.abs(rev.backward - 2 * A) < 1e-15, 'a normal against the stream counts it backward');
  const pf = patchFluxes(dir, C); assert.ok(Math.abs(pf.inlet + 2 * A) < 1e-15 && Math.abs(pf.outlet - 2 * A) < 1e-15 && pf.sides === 0, JSON.stringify(pf));
  assert.equal(readBoundary(path.join(dir, 'constant/polyMesh/boundary')).length, 3); assert.equal(readFaces(path.join(dir, 'constant/polyMesh/faces')).offsets.length - 1, C.owner.length);
});

test('reader: a cut that the air crosses both ways keeps the two directions apart, and their difference is the net flow', () => {
  const dir = tmpDir(), A = 0.02 * 0.01 / 8;
  writeMesh(dir, { nx: 4, ny: 4, nz: 2 }, (ax, i, j) => (ax === 'x' ? (j < 3 ? 1.5 * A : -0.5 * A) : 0)); // three rows forward, one back
  const r = cutFlux(readCase(dir), { point: [0.0151, 0, 0], normal: [1, 0, 0], bounds: [-1, 1, -1, 1, -1, 1] });
  assert.ok(Math.abs(r.forward - 6 * 1.5 * A) < 1e-15 && Math.abs(r.backward - 2 * 0.5 * A) < 1e-15 && Math.abs(r.net - (9 - 1) * A) < 1e-15, JSON.stringify(r));
  assert.throws(() => readCase(tmpDir()), /ENOENT|no such file/);
});

/** Stub programs: blockMesh and snappyHexMesh check their inputs, snappy leaves a polyMesh, simpleFoam prints iterations and leaves a time folder with phi. */
function stubs({ fail = null, converge = true, series } = {}) {
  const dir = tmpDir(), w = (name, body) => { fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(dir, name), 0o755); };
  const meshDir = tmpDir(), A = 0.02 * 0.01; writeMesh(meshDir, { nx: 6, ny: 4, nz: 2 }, (ax) => (ax === 'x' ? 2 * A / 8 : 0), series);
  w('blockMesh', `test -f system/blockMeshDict || { echo "FOAM FATAL IO ERROR: no blockMeshDict"; exit 1; }\ntest -n "$WM_PROJECT_DIR" || { echo "FOAM FATAL ERROR: Could not find mandatory etc entry"; exit 1; }\n${fail === 'blockMesh' ? 'echo "--> FOAM FATAL ERROR: bad block"; exit 1' : 'echo blockMesh ok'}`);
  w('snappyHexMesh', `test "$1" = "-overwrite" && test -f constant/triSurface/body_0.stl || exit 2\n${fail === 'snappy' ? 'echo "--> FOAM FATAL ERROR: cannot find a location"; exit 1' : `cp -r ${meshDir}/constant/polyMesh constant/\necho "Finished meshing without any errors"`}`);
  w('simpleFoam', `test -f 0/U && test -f system/fvSolution && test -f constant/turbulenceProperties || exit 3\nfor i in 1 2 3 4; do echo "Time = $i"; done\n${converge ? 'echo "SIMPLE solution converged in 4 iterations"' : ''}\nfor t in ${meshDir}/[1-9]*; do cp -r "$t" .; done\necho "End"`);
  return dir;
}
const ctxOf = (cfg, dir) => { const seen = { stages: [], progress: [], log: [] }; return { seen, dir, config: cfg, signal: new AbortController().signal, log: (m) => seen.log.push(m), stage: (s) => seen.stages.push(s), progress: (f) => seen.progress.push(f) }; };
const stubCfg = (o) => testConfig({ openfoamBin: stubs(o), openfoamDir: '/nonexistent-openfoam-project' });

test('adapter against stub programs: runs the three programs in order with the project folder set, reports progress, measures the planes in litres per second', async () => {
  const cfg = stubCfg(), job = validateJob(flowJob({ flow: { speed_ms: 2, dir: '+x', planes: [{ id: 'p1', point_mm: [15.1, 0, 0], normal: [1, 0, 0], bounds_mm: [0, 30, 0, 20, 0, 10] }] } }), cfg), ctx = ctxOf(cfg, tmpDir());
  const st = await openfoam.available(cfg); assert.equal(st.ok, true); assert.equal(st.project_dir, '/nonexistent-openfoam-project');
  const out = await openfoam.run(job, ctx);
  assert.deepEqual(ctx.seen.stages.map((s) => s.replace(/ \(.*\)$/, '')), ['writing the OpenFOAM case', 'blockMesh', 'snappyHexMesh', 'simpleFoam', 'measuring the planes']);
  assert.ok(ctx.seen.progress.every((v, i) => i === 0 || v >= ctx.seen.progress[i - 1]) && ctx.seen.progress.at(-1) >= 0.9, `progress ${ctx.seen.progress}`);
  const g = (m) => out.summary.find((s) => s.metric === m).value;
  assert.equal(out.vtu, null); assert.ok(Math.abs(g('plane_p1_flow') - 0.4) < 1e-9, '2 m/s over 20 x 10 mm is 0.4 L/s'); assert.equal(g('plane_p1_backward'), 0); assert.equal(g('inlet_speed'), 2);
  assert.ok(Math.abs(g('inlet_flow') - 0.4) < 1e-9 && g('continuity_error') < 1e-12); assert.equal(g('converged'), 1); assert.equal(g('iterations'), 150); assert.equal(out.study, null);
  assert.ok(!out.warnings.some((w) => /without ever running OpenFOAM/.test(w)), 'the A5 disclaimer is gone: the path is commissioned (openfoam-real.test.mjs)');
});

test('adapter: a mesh study solves twice and compares every plane; an unconverged solve says so; a plane that crosses no air reports no faces', async () => {
  const cfg = stubCfg({ converge: false }), ctx = ctxOf(cfg, tmpDir());
  const job = validateJob(flowJob({ options: { mesh_size_mm: 3, mesh_study: true }, flow: { speed_ms: 2, dir: '+x', planes: [{ id: 'p1', point_mm: [15.1, 0, 0], normal: [1, 0, 0], bounds_mm: [0, 30, 0, 20, 0, 10] }, { id: 'none', point_mm: [15.1, 0, 0], normal: [1, 0, 0], bounds_mm: [0, 30, 50, 60, 0, 10] }] } }), cfg);
  const out = await openfoam.run(job, ctx);
  assert.deepEqual(out.study.sizes_mm, [3, 2]); assert.equal(out.study.converged, true, 'the stub leaves the same flow on both meshes'); assert.deepEqual(out.study.converged_solvers, [false, false], 'but neither solve reached its residual targets');
  assert.equal(out.summary.find((m) => m.metric === 'plane_none_faces').value, 0); assert.ok(out.study.second.some((m) => m.metric === 'plane_p1_flow'));
  assert.equal(out.study.metrics.find((m) => m.metric === 'plane_p1_flow').change, 0);
  assert.match(out.warnings.join(' '), /did not reach its residual targets/); assert.match(out.warnings.join(' '), /Plane "none": no cell face/);
  assert.ok(fs.existsSync(path.join(ctx.dir, 'case-a')) && fs.existsSync(path.join(ctx.dir, 'case-b')));
});

test('adapter: a solve that misses its residual targets is steady only if every plane settled within 0.5 % over the last 5 samples; their mean is reported', async () => {
  const run = async (factors) => { const cfg = stubCfg({ converge: false, series: factors.map((f, i) => [String(1600 + 100 * i), f]) }); return openfoam.run(validateJob(flowJob({ flow: { speed_ms: 2, dir: '+x', planes: [{ id: 'p1', point_mm: [15.1, 0, 0], normal: [1, 0, 0], bounds_mm: [0, 30, 0, 20, 0, 10] }] } }), cfg), ctxOf(cfg, tmpDir())); };
  const g = (out, m) => out.summary.find((s) => s.metric === m).value;
  const calm = await run([0.9, 1.0, 1.002, 0.999, 1.001, 0.998]); // the first sample is older than the last five and is not read
  assert.equal(g(calm, 'settled'), 1); assert.equal(g(calm, 'steady'), 1); assert.equal(g(calm, 'converged'), 0); assert.equal(g(calm, 'samples'), 5);
  assert.ok(Math.abs(g(calm, 'plane_p1_flow') - 0.4) < 1e-9, 'the mean of the last five samples'); assert.ok(Math.abs(g(calm, 'plane_p1_spread') - 0.004) < 1e-9);
  assert.match(calm.warnings.join(' '), /stayed within 0\.40 %/);
  const rough = await run([1.0, 1.01, 0.99, 1.0, 1.0]);
  assert.equal(g(rough, 'settled'), 0); assert.equal(g(rough, 'steady'), 0); assert.match(rough.warnings.join(' '), /NOT STEADY/);
  const few = await run([1.0, 1.0]); assert.equal(g(few, 'steady'), 0, 'fewer than five samples cannot show that the flow settled');
});

test('adapter: a failing program says which and why; a missing program or project folder makes it unavailable; auto picks it for flow only', async () => {
  for (const fail of ['blockMesh', 'snappy']) { const cfg = stubCfg({ fail }); await assert.rejects(openfoam.run(validateJob(flowJob(), cfg), ctxOf(cfg, tmpDir())), new RegExp(`${fail === 'snappy' ? 'snappyHexMesh' : 'blockMesh'} failed.*FOAM FATAL ERROR`)); }
  const none = testConfig({ openfoamBin: tmpDir() }), st = await openfoam.available(none); assert.equal(st.ok, false); assert.match(st.reason, /not found: blockMesh, snappyHexMesh, simpleFoam/);
  assert.equal((await describeAdapters(none)).openfoam.ok, false);
  assert.equal(projectDir({ openfoamDir: '' }, { WM_PROJECT_DIR: '/x/of' }), '/x/of'); assert.equal(projectDir({ openfoamDir: '/y' }, { WM_PROJECT_DIR: '/x/of' }), '/y');
  const ok = stubCfg(); assert.equal((await pickAdapter(validateJob(flowJob(), ok), ok)).id, 'openfoam');
  await assert.rejects(pickAdapter(validateJob(flowJob(), none), none), /no solver is available.*openfoam: not found/);
});

test('cancel: aborting stops the running program and the adapter reports it as cancelled', async () => {
  const dir = stubs(); fs.writeFileSync(path.join(dir, 'simpleFoam'), '#!/bin/sh\nexec sleep 30\n'); fs.chmodSync(path.join(dir, 'simpleFoam'), 0o755);
  const cfg = testConfig({ openfoamBin: dir, openfoamDir: '/x' }), ac = new AbortController(), ctx = { ...ctxOf(cfg, tmpDir()), signal: ac.signal }, t0 = Date.now();
  setTimeout(() => ac.abort(), 600); await assert.rejects(openfoam.run(validateJob(flowJob(), cfg), ctx), /cancel/i); assert.ok(Date.now() - t0 < 10000);
});
