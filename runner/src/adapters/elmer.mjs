// Elmer (thermal and structural), gmsh meshing, both run as separate processes (GPL; never linked). Pipeline per solve:
//   gmsh (STL -> tetrahedra) -> Elmer mesh files + .sif -> ElmerSolver -> VTU (SI) -> converted to mm / MPa / degrees C -> summary.
// Written without an ElmerSolver to test against (docs/EXTENSIONS_SPEC.md, A4 done); first run against the real Elmer 9.0 in CI in RN-1
// (docs/status/CX-8.md, test/elmer-real.test.mjs: a bar in tension, a heated slab, a convectively cooled block, each with a hand answer).
// The unit tests still check the files as text and the plumbing against a stub. Check a new Elmer install with test/elmer-real.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { buildCase } from '../lib/casebuild.mjs';
import { gmshVersion, run } from '../lib/gmsh.mjs';
import { writeElmerMesh } from '../lib/tetmesh.mjs';
import { structuralSif, thermalSif } from '../lib/sif.mjs';
import { parseVtu } from '../lib/vtu.js';
import { postStructural, postThermal, resultVtu, vonMises6 } from '../lib/post.mjs';
import { findOnPath, withStudy } from './common.mjs';

/** Find a point field of a parsed VTU by a list of lower-case candidate names. */
export function pickField(vtu, names, ncomp) {
  const have = Object.keys(vtu.pointData);
  for (const n of names) { const k = have.find((x) => x.toLowerCase() === n); if (k && vtu.pointData[k].ncomp === ncomp) return vtu.pointData[k].data; }
  return null;
}
/** Read Elmer's VTU of a structural solve (SI) as mm and MPa. */
export function readStructural(vtu, nodeCount) {
  if (vtu.points.length !== 3 * nodeCount) throw new Error(`Elmer's result has ${vtu.points.length / 3} nodes; the mesh has ${nodeCount} (did Elmer renumber or partition the mesh?)`);
  let u = pickField(vtu, ['displacement'], 3);
  if (!u) { const c = [1, 2, 3].map((i) => pickField(vtu, [`displacement ${i}`, `displacement_${i}`, `displacement${i}`], 1)); if (c.every(Boolean)) { u = new Float64Array(3 * nodeCount); for (let q = 0; q < nodeCount; q++) for (let k = 0; k < 3; k++) u[3 * q + k] = c[k][q]; } }
  if (!u) throw new Error(`Elmer's result has no displacement field (fields: ${Object.keys(vtu.pointData).join(', ') || 'none'})`);
  let vm = pickField(vtu, ['vonmises', 'von mises', 'von_mises', 'von mises stress'], 1);
  if (!vm) { const s = pickField(vtu, ['stress'], 6); if (s) { vm = new Float64Array(nodeCount); for (let q = 0; q < nodeCount; q++) vm[q] = vonMises6(s.subarray(6 * q, 6 * q + 6)); } }
  if (!vm) throw new Error(`Elmer's result has no von Mises or stress field (fields: ${Object.keys(vtu.pointData).join(', ')})`);
  return { u: Float64Array.from(u, (v) => v * 1e3), vm: Float64Array.from(vm, (v) => v / 1e6) };
}
/**
 * Put Elmer's result in the mesh's node order. The readers map fields to nodes by index, and Elmer's VTU writer does not keep the
 * order of mesh.nodes (seen in the first real run: the points come out permuted). Elmer writes points in metres; `nodes` are in mm.
 * `tets` are the mesh's tetrahedra (global node indices, in the order of mesh.elements). Tried in turn, each checked against the
 * coordinates: the same order; a GeometryIds point field (mesh node numbers), if Elmer wrote one (asking for it with Save Geometry Ids gave none in Elmer 9.0);
 * the tetrahedra in element order (cell i of type tetra is element i); the coordinates alone. The coordinates must be undeformed:
 * the structural .sif sets Displace Mesh = False, because by default StressSolve writes the moved mesh. A point must lie within 1e-4 of the model size of its node
 * (room for ASCII rounding; nodes are a good part of an element apart). Returns the parsed VTU with points and pointData in mesh order
 * and `order` naming the way that matched, or throws.
 */
export function alignToMesh(vtu, nodes, tets) {
  const n = nodes.length / 3;
  if (vtu.points.length !== nodes.length) throw new Error(`Elmer's result has ${vtu.points.length / 3} nodes; the mesh has ${n} (did Elmer renumber or partition the mesh?)`);
  let lo = Infinity, hi = -Infinity; for (const v of nodes) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const tol = 1e-4 * Math.max(hi - lo, 1e-9), P = (i, k) => vtu.points[3 * i + k] * 1e3;
  const near = (i, q) => Math.abs(P(i, 0) - nodes[3 * q]) <= tol && Math.abs(P(i, 1) - nodes[3 * q + 1]) <= tol && Math.abs(P(i, 2) - nodes[3 * q + 2]) <= tol;
  const valid = (perm) => { if (!perm) return false; const seen = new Uint8Array(n); for (let i = 0; i < n; i++) { const q = perm[i]; if (!(q >= 0 && q < n) || seen[q] || !near(i, q)) return false; seen[q] = 1; } return true; };
  const identity = () => Int32Array.from({ length: n }, (_, i) => i);
  const geometryIds = () => { const g = pickField(vtu, ['geometryids', 'geometry ids'], 1); return g ? Int32Array.from(g, (v) => Math.round(v) - 1) : null; };
  const byElements = () => {
    const c = vtu.cells; if (!c || !c.types) return null;
    const perm = new Int32Array(n).fill(-1); let e = 0;
    for (let k = 0; k < c.types.length && e < tets.length / 4; k++) {
      if (c.types[k] !== 10) continue; const end = c.offsets[k];
      for (let j = 0; j < 4; j++) { const vi = c.connectivity[end - 4 + j], q = tets[4 * e + j]; if (perm[vi] >= 0 && perm[vi] !== q) return null; perm[vi] = q; }
      e++;
    }
    return e === tets.length / 4 ? perm : null;
  };
  const byCoordinates = () => {
    const cell = 4 * tol, key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`, grid = new Map();
    for (let q = 0; q < n; q++) { const k = key(nodes[3 * q], nodes[3 * q + 1], nodes[3 * q + 2]); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(q); }
    const perm = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(P(i, 0) / cell), cy = Math.floor(P(i, 1) / cell), cz = Math.floor(P(i, 2) / cell); let hit = -1, count = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) for (const q of grid.get(`${cx + a},${cy + b},${cz + d}`) || []) if (near(i, q)) { hit = q; count++; }
      if (count !== 1) return null; perm[i] = hit;
    }
    return perm;
  };
  const ways = [['same', identity], ['geometry ids', geometryIds], ['element order', byElements], ['position', byCoordinates]];
  for (const [order, make] of ways) {
    const perm = make(); if (!valid(perm)) continue;
    if (make === identity) return { ...vtu, order };
    const points = new Float64Array(3 * n), pointData = {};
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) points[3 * perm[i] + k] = vtu.points[3 * i + k];
    for (const [name, f] of Object.entries(vtu.pointData)) { const d = new Float64Array(f.data.length); for (let i = 0; i < n; i++) for (let c = 0; c < f.ncomp; c++) d[f.ncomp * perm[i] + c] = f.data[f.ncomp * i + c]; pointData[name] = { ncomp: f.ncomp, data: d }; }
    return { ...vtu, points, pointData, order };
  }
  // say why, so the next real run can be diagnosed from the job's error alone
  const g = geometryIds(), types = {}; if (vtu.cells && vtu.cells.types) for (const t of vtu.cells.types) types[t] = (types[t] || 0) + 1;
  let one = 0, none = 0, many = 0; { const cnt = (i) => { let c = 0; for (let q = 0; q < n; q++) if (near(i, q)) c++; return c; }; for (let i = 0; i < Math.min(n, 200); i++) { const c = cnt(i); if (c === 1) one++; else if (c === 0) none++; else many++; } }
  throw new Error(`Elmer's result lists its points in an order that could not be matched to the mesh (not by GeometryIds, element order or position); its fields cannot be mapped. Diagnosis: ${n} points, ${tets.length / 4} mesh tets, VTU cell types ${JSON.stringify(types)}, GeometryIds ${g ? 'present' : 'absent'}${g ? ` (min ${Math.min(...g)}, max ${Math.max(...g)})` : ''}; of the first ${Math.min(n, 200)} points ${one} match one node, ${many} several, ${none} none; first point ${[0, 1, 2].map((k) => P(0, k).toPrecision(6)).join(',')} mm, first node ${[0, 1, 2].map((k) => nodes[k].toPrecision(6)).join(',')} mm`);
}
export function readThermal(vtu, nodeCount) {
  if (vtu.points.length !== 3 * nodeCount) throw new Error(`Elmer's result has ${vtu.points.length / 3} nodes; the mesh has ${nodeCount}`);
  const T = pickField(vtu, ['temperature'], 1); if (!T) throw new Error(`Elmer's result has no temperature field (fields: ${Object.keys(vtu.pointData).join(', ')})`);
  return Float64Array.from(T, (v) => v - 273.15);
}

export const elmer = {
  id: 'elmer', label: 'Elmer FEM (with gmsh)', kinds: ['structural', 'thermal'], real: true,
  async available(config) {
    const gmsh = await gmshVersion(config.gmshBin), solver = config.elmerBin.includes('/') ? (fs.existsSync(config.elmerBin) ? config.elmerBin : null) : findOnPath(config.elmerBin);
    if (!gmsh) return { ok: false, reason: `gmsh not found ("${config.gmshBin}")`, gmsh: null, elmerSolver: !!solver };
    if (!solver) return { ok: false, reason: `ElmerSolver not found ("${config.elmerBin}")`, gmsh, elmerSolver: false };
    return { ok: true, gmsh, elmerSolver: true, version: `gmsh ${gmsh}; ${solver}` };
  },
  async run(job, ctx) {
    const cfg = ctx.config;
    return withStudy(job, ctx, async (h, sub) => {
      const dir = path.join(ctx.dir, `solve-${sub.tag}`); fs.mkdirSync(dir, { recursive: true });
      ctx.stage('meshing'); const C = await buildCase(job, h, { ...ctx, dir, refine: sub.refine || 1, progress: (f) => sub.progress(0.4 * f) });
      ctx.stage('writing the Elmer case');
      const mesh = writeElmerMesh(path.join(dir, 'mesh'), C.nodes, C.bodies.map((b) => ({ tets: b.tets, boundary: C.groups[b.index] })));
      const m = (b) => b.material;
      const sif = job.kind === 'structural'
        ? structuralSif({ bodies: C.bodies.map((b) => ({ name: b.name, E_Pa: m(b).E_Pa, nu: m(b).nu, rho: m(b).rho || 0, accel: b.accel })), bcs: C.bcs })
        : thermalSif({ bodies: C.bodies.map((b) => ({ name: b.name, k: m(b).k, k_xyz: m(b).k_xyz || null, k_table: m(b).k_table || null, rho: m(b).rho || 1, cp: m(b).cp || 1, source_W_per_kg: b.source_W_per_kg })), bcs: C.bcs.map((x) => ({ id: x.id, name: x.name, h: x.h, T_ext: x.T_ext })), T0: (job.conditions && job.conditions.ambient_K) || null, order: job.options.element_order === 2 ? 2 : 1 });
      fs.writeFileSync(path.join(dir, 'case.sif'), sif); fs.writeFileSync(path.join(dir, 'ELMERSOLVER_STARTINFO'), 'case.sif\n');
      sub.progress(0.45); ctx.log(`ElmerSolver: ${mesh.elements} elements, ${mesh.nodes} nodes`);
      ctx.stage('solving');
      let r;
      try { r = await run(cfg.elmerBin, ['case.sif'], { cwd: dir, signal: ctx.signal, onLine: (l) => { if (/^\s*(ComputeChange|Linear system|ERROR|WARNING)/i.test(l) || /iter/i.test(l)) ctx.log('elmer: ' + l.trim().slice(0, 160)); } }); }
      catch (e) { if (e.code === 'ENOENT') throw Object.assign(new Error(`ElmerSolver was not found ("${cfg.elmerBin}")`), { code: 'NO_SOLVER' }); throw e; }
      if (r.code !== 0 || /\bERROR\b/.test(r.out)) throw new Error(`ElmerSolver failed (exit ${r.code}): ${r.out.trim().split('\n').filter((l) => /ERROR|STOP/.test(l)).slice(-3).join(' | ') || r.out.trim().split('\n').slice(-3).join(' | ')}`);
      sub.progress(0.9);
      // Elmer may resolve the results directory against the mesh directory, so look in both (the case folder first).
      const vtus = [dir, path.join(dir, 'mesh')].flatMap((d) => fs.readdirSync(d).filter((f) => /\.vtu$/.test(f)).sort().map((f) => path.join(d, f)));
      if (!vtus.length) throw new Error(`ElmerSolver finished but wrote no .vtu file; its last lines: ${r.out.trim().split('\n').slice(-6).map((l) => l.trim()).join(' | ').slice(0, 1200)}`);
      const vtu = alignToMesh(parseVtu(fs.readFileSync(vtus[0])), C.nodes, Int32Array.from(C.bodies.flatMap((b) => Array.from(b.tets))));
      ctx.stage('post-processing');
      const post = job.kind === 'structural' ? (({ u, vm }) => postStructural(C, u, vm))(readStructural(vtu, C.nodeCount)) : postThermal(C, readThermal(vtu, C.nodeCount));
      return { summary: post.summary, vtu: resultVtu(C, post.fields), warnings: [...C.warnings, ...post.warnings], h, info: { nodes: C.nodeCount, elements: C.tets, bodies: C.bodies.map((b) => b.name), ...(C.assembly ? { assembly: { regions: C.bodies.map((b) => ({ name: b.name, kind: b.kind, tets: b.tets.length / 4, volume_mm3: +b.volume.toFixed(3), power_W: b.power_W || 0 })), cells: C.cells } } : {}), ...(job.options.element_order === 2 ? { element_order: 2 } : {}), ...(C.local && C.local.length ? { part_sizes_mm: Object.fromEntries(C.local.map((f) => [f.name, f.size])) } : {}), sif_bytes: sif.length, elmer_fields: Object.keys(vtu.pointData), elmer_point_order: vtu.order } };
    });
  },
};
