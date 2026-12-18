// CX-9: thermal jobs with PCB parts and enclosed air. The protocol checks, and the assembly mesh (real gmsh, skipped without it):
// bodies, parts and air are one conforming mesh, the interfaces are inside it, only the outer surface carries the film coefficient.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { validateJob } from '../src/protocol.mjs';
import { buildCase } from '../src/lib/casebuild.mjs';
import { thermalSif, conductivityLines } from '../src/lib/sif.mjs';
import { shellsOf, shellMeasure, insideSurface } from '../src/lib/assembly.mjs';
import { writeStlBinary } from '../src/lib/stl.js';
import { boxMesh, b64, testConfig, tmpDir, hasGmsh } from './helpers.mjs';

/** A closed hollow box: outer [0,X]x[0,Y]x[0,Z] wound outward, inner (wall t) wound inward. */
function hollowBox(X, Y, Z, t) {
  const o = boxMesh(X, Y, Z), i = boxMesh(X - 2 * t, Y - 2 * t, Z - 2 * t, [t, t, t]);
  const inner = Uint32Array.from(i.indices, (q, k) => (k % 3 === 1 ? i.indices[k + 1] : k % 3 === 2 ? i.indices[k - 1] : q) + 8);
  return { positions: Float32Array.from([...o.positions, ...i.positions]), indices: Uint32Array.from([...o.indices, ...inner]) };
}
const CFG = testConfig();
const enclosureJob = (over = {}) => {
  const m = hollowBox(60, 40, 25, 2);
  return {
    protocol: 1, kind: 'thermal', adapter: 'auto', label: 'enclosure',
    bodies: [{ name: 'Case', format: 'stl', data_b64: b64(writeStlBinary(m.positions, m.indices)), material: { k: 0.17, rho: 1040, cp: 1400 } }],
    pcb: [{ name: 'board', role: 'board', box: [5, 55, 4, 36, 6, 7.6], material: { k_xyz: [20, 20, 0.29], rho: 1850, cp: 1100 } }, { name: 'mcu', role: 'component', box: [26, 34, 16, 24, 7.6, 9.6], material: { k: 5, rho: 2300, cp: 800 } }],
    conditions: { ambient_K: 298.15, h_conv_W_m2K: 10, heat: [{ id: 'h1', pcb: 'mcu', power_W: 1 }], enclosed_air: { material: { k_table: [[250, 0.0223], [400, 0.0332]] } } },
    options: { mesh_size_mm: 3 }, ...over,
  };
};

test('protocol: PCB parts, heat on a part and enclosed air are accepted in a thermal job and checked field by field', () => {
  const j = validateJob(enclosureJob(), CFG);
  assert.equal(j.pcb.length, 2); assert.deepEqual(j.pcb[0].material.k_xyz, [20, 20, 0.29]); assert.equal(j.pcb[0].material.k, 20);
  assert.deepEqual(j.conditions.heat[0], { id: 'h1', pcb: 'mcu', power_W: 1 }); assert.equal(j.conditions.enclosed_air.material.k_table.length, 2);
  const bad = (over, re) => assert.throws(() => validateJob({ ...enclosureJob(), ...over }, CFG), re);
  bad({ kind: 'structural', bodies: [{ ...enclosureJob().bodies[0], material: { E_Pa: 2e9, nu: 0.3 } }] }, /pcb parts are accepted in a thermal job only/);
  bad({ pcb: [{ name: 'p', role: 'chip', box: [0, 1, 0, 1, 0, 1], material: { k: 1 } }] }, /role must be board or component/);
  bad({ pcb: [{ name: 'p', role: 'board', box: [1, 0, 0, 1, 0, 1], material: { k: 1 } }] }, /box must be/);
  bad({ pcb: [{ name: 'Case', role: 'board', box: [0, 1, 0, 1, 0, 1], material: { k: 1 } }] }, /used twice/);
  bad({ pcb: [{ name: 'p', role: 'board', box: [0, 1, 0, 1, 0, 1], material: { k_xyz: [1, 1] } }] }, /k_xyz must be/);
  bad({ conditions: { ...enclosureJob().conditions, heat: [{ id: 'h', pcb: 'nope', power_W: 1 }] } }, /names the PCB part "nope"/);
  bad({ conditions: { ...enclosureJob().conditions, heat: [{ id: 'h', pcb: 'mcu', body: 'Case', power_W: 1 }] } }, /exactly one of body or pcb/);
  bad({ conditions: { ...enclosureJob().conditions, enclosed_air: { material: { k_table: [[300, 0.02], [290, 0.03]] } } } }, /T increasing/);
});

test('the .sif writes a scalar, a diagonal tensor or a table conductivity, and iterates only when k depends on T', () => {
  assert.match(conductivityLines({ k: 2 }), /Heat Conductivity = 2$/);
  assert.match(conductivityLines({ k_xyz: [20, 20, 0.29] }), /Heat Conductivity\(3,3\) = 20 0 0 {2}0 20 0 {2}0 0 0\.29/);
  assert.match(conductivityLines({ k_table: [[250, 0.0223], [400, 0.0332]] }), /Variable Temperature\n {4}Real\n {6}250 0\.0223\n {6}400 0\.0332\n {4}End/);
  assert.match(thermalSif({ bodies: [{ k: 1, rho: 1, cp: 1 }], bcs: [] }), /Nonlinear System Max Iterations = 1\n/);
  assert.match(thermalSif({ bodies: [{ k: 1, k_table: [[1, 1], [2, 2]], rho: 1, cp: 1 }], bcs: [] }), /Nonlinear System Max Iterations = 50/);
  // the start is the ambient (not Elmer's 0 K, where an extrapolated k(T) can be negative), and body forces are numbered 1, 2, ...
  const t = thermalSif({ bodies: [{ name: 'Case', k: 1, rho: 1, cp: 1 }, { name: 'board', k: 1, rho: 1, cp: 1, source_W_per_kg: 0 }, { name: 'mcu', k: 1, rho: 1, cp: 1, source_W_per_kg: 9 }], bcs: [], T0: 298.15 });
  assert.match(t, /Initial Condition 1\n  Temperature = 298\.15\nEnd/); assert.equal((t.match(/Initial Condition = 1/g) || []).length, 3);
  assert.match(t, /Body Force 1\n  Heat Source = 9\nEnd/); assert.ok(!/Body Force 3/.test(t)); assert.match(t, /Name = "mcu"\n  Equation = 1\n  Material = 3\n  Body Force = 1\n/);
  assert.ok(!/Initial Condition/.test(thermalSif({ bodies: [{ k: 1, rho: 1, cp: 1 }], bcs: [] })), 'no T0, no initial condition');
});

test('a hollow case is two shells: one outward (the solid) and one inward (its cavity); a point in the wall is inside, one in the cavity is not', () => {
  const m = hollowBox(60, 40, 25, 2), sh = shellsOf(m.positions, m.indices).map((t) => shellMeasure(m.positions, m.indices, t));
  assert.equal(sh.length, 2); assert.ok(Math.abs(sh.reduce((a, s) => a + s.volume, 0) - 17664) < 1e-6);
  assert.equal(insideSurface([1, 20, 12], m.positions, m.indices), true); assert.equal(insideSurface([30, 20, 12], m.positions, m.indices), false); assert.equal(insideSurface([-1, 20, 12], m.positions, m.indices), false);
});

test('assembly mesh (real gmsh): case, board, part and enclosed air share nodes; only the case\'s outer surface carries the film', { skip: hasGmsh ? false : 'gmsh is not installed' }, async () => {
  const job = validateJob(enclosureJob(), CFG), logs = [];
  const C = await buildCase(job, 3, { dir: path.join(tmpDir(), 'a'), config: CFG, log: (m) => logs.push(m), progress: () => {} });
  assert.equal(C.assembly, true);
  assert.deepEqual(C.bodies.map((b) => [b.kind, b.name]), [['body', 'Case'], ['part', 'board'], ['part', 'mcu'], ['air', 'enclosed air']]);
  const vol = Object.fromEntries(C.bodies.map((b) => [b.name, b.volume]));
  assert.ok(Math.abs(vol.Case - 17664) < 1e-3 && Math.abs(vol.board - 2560) < 1e-3 && Math.abs(vol.mcu - 128) < 1e-3, JSON.stringify(vol));
  assert.ok(Math.abs(vol['enclosed air'] - (56 * 36 * 21 - 2560 - 128)) < 1e-3, `air ${vol['enclosed air']}`);
  // bonded: the regions share nodes at their interfaces
  const nodesOf = (b) => new Set(b.tets), share = (a, b) => { const s = nodesOf(a); let n = 0; for (const q of nodesOf(b)) if (s.has(q)) n++; return n; };
  const [cs, bd, mc, air] = C.bodies;
  assert.ok(share(bd, mc) > 0 && share(bd, air) > 0 && share(mc, air) > 0 && share(cs, air) > 0, 'shared interface nodes');
  assert.equal(share(cs, bd), 0, 'the board does not touch the case');
  // one Robin group, on the case, with the outer area 2 (60x40 + 60x25 + 40x25) = 9800 mm2; parts and air have no outer faces
  assert.equal(C.bcs.length, 1); assert.equal(C.bcs[0].name, 'air Case'); assert.ok(Math.abs(C.bcs[0].area_mm2 - 9800) < 1e-6, `${C.bcs[0].area_mm2}`);
  assert.equal(C.groups[1].length + C.groups[2].length + C.groups[3].length, 0);
  assert.equal(mc.power_W, 1); assert.ok(Math.abs(mc.source_W_per_kg - 1 / (2300 * 128e-9)) < 1e-6);
  assert.ok(C.warnings.some((w) => /bonded where they touch/.test(w)) && C.warnings.some((w) => /conducts only/.test(w)));
});

test('assembly mesh (real gmsh): without enclosed air the cavity stays empty, and the parts\' free faces lose heat through the film', { skip: hasGmsh ? false : 'gmsh is not installed' }, async () => {
  const j0 = enclosureJob(); delete j0.conditions.enclosed_air;
  const C = await buildCase(validateJob(j0, CFG), 3, { dir: path.join(tmpDir(), 'b'), config: CFG, log: () => {}, progress: () => {} });
  assert.deepEqual(C.bodies.map((b) => b.kind), ['body', 'part', 'part']);
  assert.ok(C.warnings.some((w) => /left empty/.test(w)));
  assert.ok(C.bcs.some((b) => b.name === 'air board') && C.bcs.some((b) => b.name === 'air mcu'));
});
