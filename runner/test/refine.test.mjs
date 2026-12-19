// A2-ref: two opt-in refinements for thermal jobs, for thin anisotropic PCB parts on tetrahedra (docs/status/A2-ref.md).
//   options.element_order 2: Elmer solves with second-order (p:2) elements on the same tetrahedra.
//   options.part_layers N:   every PCB part gets at least N elements across its thinnest side (a gmsh Box size field per part).
// Left out, a job is validated, meshed and written exactly as before; these tests check that too. The study's second mesh refines the
// part sizes by the same factor as the global size, so the two-mesh study stays a real refinement study.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateJob } from '../src/protocol.mjs';
import { buildCase, thinPartSizes } from '../src/lib/casebuild.mjs';
import { assemblyGeo } from '../src/lib/assembly.mjs';
import { thermalSif } from '../src/lib/sif.mjs';
import { withStudy, STUDY_FACTOR } from '../src/adapters/common.mjs';
import { elmer } from '../src/adapters/elmer.mjs';
import { writeStlBinary } from '../src/lib/stl.js';
import { boxMesh, b64, barJob, thermalJob, testConfig, tmpDir, hasGmsh } from './helpers.mjs';

const CFG = testConfig();
const g = { skip: hasGmsh ? false : 'gmsh is not installed' };
function hollowBox(X, Y, Z, t) {
  const o = boxMesh(X, Y, Z), i = boxMesh(X - 2 * t, Y - 2 * t, Z - 2 * t, [t, t, t]);
  const inner = Uint32Array.from(i.indices, (q, k) => (k % 3 === 1 ? i.indices[k + 1] : k % 3 === 2 ? i.indices[k - 1] : q) + 8);
  return { positions: Float32Array.from([...o.positions, ...i.positions]), indices: Uint32Array.from([...o.indices, ...inner]) };
}
const BOARD = [5, 55, 4, 36, 6, 7.6], MCU = [26, 34, 16, 24, 7.6, 9.6];
const enclosureJob = (options = { mesh_size_mm: 3 }) => {
  const m = hollowBox(60, 40, 25, 2);
  return {
    protocol: 1, kind: 'thermal', adapter: 'auto', label: 'enclosure',
    bodies: [{ name: 'Case', format: 'stl', data_b64: b64(writeStlBinary(m.positions, m.indices)), material: { k: 0.17, rho: 1040, cp: 1400 } }],
    pcb: [{ name: 'board', role: 'board', box: BOARD, material: { k_xyz: [20, 20, 0.29], rho: 1850, cp: 1100 } }, { name: 'mcu', role: 'component', box: MCU, material: { k: 5, rho: 2300, cp: 800 } }],
    conditions: { ambient_K: 298.15, h_conv_W_m2K: 10, heat: [{ id: 'h1', pcb: 'mcu', power_W: 1 }], enclosed_air: { material: { k_table: [[250, 0.0223], [400, 0.0332]] } } },
    options,
  };
};

test('protocol: element_order and part_layers are opt-in, checked, thermal only; left out, the options are exactly as before', () => {
  assert.deepEqual(validateJob(enclosureJob(), CFG).options, { mesh_size_mm: 3, mesh_study: false, keep: false });
  assert.deepEqual(validateJob(enclosureJob({ mesh_size_mm: 3, element_order: 1, part_layers: 0 }), CFG).options, { mesh_size_mm: 3, mesh_study: false, keep: false }, 'the defaults written out change nothing');
  assert.deepEqual(validateJob(enclosureJob({ mesh_size_mm: 3, element_order: 2, part_layers: 4 }), CFG).options, { mesh_size_mm: 3, mesh_study: false, keep: false, element_order: 2, part_layers: 4 });
  const bad = (options, re, job = enclosureJob(options)) => assert.throws(() => validateJob(job, CFG), re);
  bad({ element_order: 3 }, /element_order must be 1 \(linear\) or 2/); bad({ element_order: '2' }, /element_order must be 1/);
  bad({ part_layers: 2.5 }, /part_layers must be a whole number/); bad({ part_layers: 17 }, /part_layers must be a whole number/); bad({ part_layers: -1 }, /part_layers must be/);
  bad(null, /element_order 2 is accepted in a thermal job only/, barJob({ options: { mesh_size_mm: 4, element_order: 2 } }));
  bad(null, /part_layers is accepted in a thermal job only/, barJob({ options: { mesh_size_mm: 4, part_layers: 3 } }));
  const noParts = validateJob(thermalJob({ options: { mesh_size_mm: 4, part_layers: 3 } }), CFG);
  assert.ok(noParts.warnings.some((w) => /part_layers has no effect: the job has no PCB parts/.test(w)));
});

test('the thermal .sif asks for p:2 elements only when told to; order 1 writes the file exactly as before', () => {
  const args = { bodies: [{ name: 'Case', k: 0.17, rho: 1040, cp: 1400 }, { name: 'air', k_table: [[250, 0.0223], [400, 0.0332]], rho: 1.16, cp: 1007, source_W_per_kg: 3 }], bcs: [{ id: 1, name: 'air Case', h: 10, T_ext: 298.15 }], T0: 298.15 };
  const t1 = thermalSif(args), t2 = thermalSif({ ...args, order: 2 });
  assert.equal(thermalSif({ ...args, order: 1 }), t1); assert.ok(!/Element\s*=/.test(t1), 'no Element keyword at order 1');
  assert.match(t2, /Solver 1\n {2}Equation = "Heat Equation"\n {2}Procedure = "HeatSolve" "HeatSolver"\n {2}Variable = Temperature\n {2}Exec Solver = Always\n {2}Element = "p:2"\n/);
  assert.equal(t2.replace('\n  Element = "p:2"', ''), t1, 'p:2 is the only difference');
  assert.equal((t2.match(/Element = "p:2"/g) || []).length, 1, 'the heat solver only, not the output solver');
});

test('thin-part sizes: t / N inside each part whose thinnest side is under N elements at h; the study factor refines them too', () => {
  const parts = [{ name: 'board', box: BOARD }, { name: 'mcu', box: MCU }, { name: 'big', box: [0, 40, 0, 40, 0, 30] }];
  assert.deepEqual(thinPartSizes(parts, 2, 0), []); assert.deepEqual(thinPartSizes(parts, 2, undefined), []);
  assert.deepEqual(thinPartSizes(parts, 2, 4).map((f) => [f.name, f.size]), [['board', 0.4], ['mcu', 0.5]], 'big is 30 mm thick: 7.5 mm per layer is not finer than h');
  assert.deepEqual(thinPartSizes(parts, 2, 4, STUDY_FACTOR).map((f) => [f.name, f.size]), [['board', 0.267], ['mcu', 0.333]]);
  assert.deepEqual(thinPartSizes(parts, 0.45, 4).map((f) => f.name), ['board'], 'a part already resolved at h (the mcu: 0.5 mm per layer) gets no field');
});

test('the assembly .geo: no size field unless asked (unchanged text); with local sizes one Box field per part and their minimum as the background', () => {
  const base = { solids: [], boxes: [BOARD, MCU], bbox: { min: [0, 0, 0], max: [60, 40, 25] }, h: 2, msh: 'a.msh' };
  const plain = assemblyGeo(base);
  assert.equal(assemblyGeo({ ...base, local: [] }), plain); assert.ok(!/Field\[/.test(plain)); assert.match(plain, /Mesh.MeshSizeMax = 2;\nMesh.MeshSizeMin = 0.5;/);
  const geo = assemblyGeo({ ...base, local: [{ name: 'board', box: BOARD, size: 0.4 }, { name: 'mcu', box: MCU, size: 0.5 }, { name: 'x', box: MCU, size: 3 }] });
  assert.match(geo, /Field\[1\] = Box;\nField\[1\].VIn = 0.4;\nField\[1\].VOut = 2;\nField\[1\].XMin = 5;\nField\[1\].XMax = 55;\nField\[1\].YMin = 4;\nField\[1\].YMax = 36;\nField\[1\].ZMin = 6;\nField\[1\].ZMax = 7.6;\nField\[1\].Thickness = 2;/);
  assert.match(geo, /Field\[2\].VIn = 0.5;/); assert.ok(!/Field\[3\] = Box/.test(geo), 'a size not finer than h adds no field');
  assert.match(geo, /Field\[3\] = Min;\nField\[3\].FieldsList = \{1, 2\};\nBackground Field = 3;/); assert.match(geo, /Mesh.MeshSizeMin = 0.4;/);
});

test('the mesh study passes the refinement factor to its second solve only', async () => {
  const seen = [], ctx = { config: CFG, log: () => {}, progress: () => {} }, job = validateJob(thermalJob({ options: { mesh_size_mm: 3, mesh_study: true } }), CFG);
  await withStudy(job, ctx, async (h, sub) => { seen.push([h, sub.refine || 1]); return { summary: [{ metric: 'max_temp', value: 50 }], h }; });
  assert.deepEqual(seen, [[3, 1], [2, STUDY_FACTOR]]);
});

test('assembly mesh (real gmsh): part_layers puts 3 elements across the board and the part, volumes stay exact, the study refines them', g, async () => {
  const cfg = testConfig({ maxTets: 2000000 });
  const run = async (options, refine = 1) => buildCase(validateJob(enclosureJob(options), cfg), +(3 / refine).toPrecision(3), { dir: path.join(tmpDir(), 'm'), config: cfg, log: () => {}, progress: () => {}, refine });
  const plain = await run({ mesh_size_mm: 3 }), fine = await run({ mesh_size_mm: 3, part_layers: 3 }), fine2 = await run({ mesh_size_mm: 3, part_layers: 3 }, STUDY_FACTOR);
  const by = (C) => Object.fromEntries(C.bodies.map((b) => [b.name, b]));
  assert.deepEqual(plain.local, []); assert.deepEqual(fine.local, [{ name: 'board', size: 0.533 }, { name: 'mcu', size: 0.667 }]); assert.deepEqual(fine2.local, [{ name: 'board', size: 0.356 }, { name: 'mcu', size: 0.444 }]);
  for (const C of [plain, fine, fine2]) { const v = by(C); assert.ok(Math.abs(v.board.volume - 2560) < 1e-3 && Math.abs(v.mcu.volume - 128) < 1e-3 && Math.abs(v.Case.volume - 17664) < 1e-3, 'volumes exact'); }
  // the board's tetrahedra: the mean edge falls from about h to about the local size, so their number grows by an order of magnitude or more
  const n = (C, name) => by(C)[name].tets.length / 4;
  assert.ok(n(fine, 'board') > 10 * n(plain, 'board'), `board tets ${n(plain, 'board')} -> ${n(fine, 'board')}`);
  assert.ok(n(fine2, 'board') > 2 * n(fine, 'board') && n(fine2, 'mcu') > 2 * n(fine, 'mcu'), `study mesh: board ${n(fine, 'board')} -> ${n(fine2, 'board')}, mcu ${n(fine, 'mcu')} -> ${n(fine2, 'mcu')}`);
  // through the board: every board tet is at most about the local size tall (a few layers, not one element of 1.6 mm)
  const zSpan = (C) => { const b = by(C).board, z = C.nodes; let worst = 0; for (let e = 0; e < b.tets.length; e += 4) { let lo = Infinity, hi = -Infinity; for (let k = 0; k < 4; k++) { const v = z[3 * b.tets[e + k] + 2]; lo = Math.min(lo, v); hi = Math.max(hi, v); } worst = Math.max(worst, hi - lo); } return worst; };
  assert.ok(zSpan(plain) > 1.5 && zSpan(fine) < 1.1, `the tallest board tet spans ${zSpan(plain)} mm of its 1.6 mm without layers, ${zSpan(fine)} mm with`);
});

// A stub ElmerSolver for the thermal plumbing (NOT a solver): a VTU with 310 K at every mesh node.
const STUB = `#!/usr/bin/env node
const fs = require('fs');
const nodes = fs.readFileSync('mesh/mesh.nodes', 'utf8').trim().split('\\n').map((l) => l.trim().split(/\\s+/).map(Number));
const els = fs.readFileSync('mesh/mesh.elements', 'utf8').trim().split('\\n').map((l) => l.trim().split(/\\s+/).map(Number));
const f = (a) => a.join(' ');
fs.writeFileSync('result_t0001.vtu', '<?xml version="1.0"?><VTKFile type="UnstructuredGrid"><UnstructuredGrid><Piece NumberOfPoints="' + nodes.length + '" NumberOfCells="' + els.length + '"><Points><DataArray type="Float64" Name="Points" NumberOfComponents="3" format="ascii">' + f(nodes.flatMap((n) => [n[2], n[3], n[4]])) + '</DataArray></Points><Cells><DataArray type="Int32" Name="connectivity" format="ascii">' + f(els.flatMap((e) => e.slice(3).map((v) => v - 1))) + '</DataArray><DataArray type="Int32" Name="offsets" format="ascii">' + f(els.map((e, i) => 4 * (i + 1))) + '</DataArray><DataArray type="UInt8" Name="types" format="ascii">' + f(els.map(() => 10)) + '</DataArray></Cells><PointData><DataArray type="Float64" Name="temperature" format="ascii">' + f(nodes.map(() => 310)) + '</DataArray></PointData></Piece></UnstructuredGrid></VTKFile>');
`;
test('elmer adapter (stub solver): element_order 2 and part_layers reach the .sif, the mesh and the result info, in both solves of the study', g, async () => {
  const d = tmpDir(), bin = path.join(d, 'ElmerSolver'); fs.writeFileSync(bin, STUB, { mode: 0o755 });
  const cfg = testConfig({ elmerBin: bin, maxTets: 2000000 }), dir = tmpDir();
  const out = await elmer.run(validateJob(enclosureJob({ mesh_size_mm: 4, mesh_study: true, element_order: 2, part_layers: 3 }), cfg), { dir, config: cfg, signal: new AbortController().signal, log: () => {}, stage: () => {}, progress: () => {} });
  for (const s of ['solve-a', 'solve-b']) assert.match(fs.readFileSync(path.join(dir, s, 'case.sif'), 'utf8'), /Element = "p:2"/, s);
  assert.equal(out.info.element_order, 2); assert.deepEqual(out.info.part_sizes_mm, { board: 0.533, mcu: 0.667 }, 'the delivered (first) solve');
  assert.match(fs.readFileSync(path.join(dir, 'solve-b', 'mesh-assembly', 'assembly.geo'), 'utf8'), /Field\[1\].VIn = 0.356;/, 'the study mesh refines the board too (1.6 / 3 / 1.5)');
  assert.deepEqual(out.study.sizes_mm, [4, 2.67]);
  const plain = await elmer.run(validateJob(enclosureJob({ mesh_size_mm: 4 }), cfg), { dir: tmpDir(), config: cfg, signal: new AbortController().signal, log: () => {}, stage: () => {}, progress: () => {} });
  assert.equal(plain.info.element_order, undefined); assert.equal(plain.info.part_sizes_mm, undefined);
});
