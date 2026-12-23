// Thermal assemblies (RN-2, CX-9): the bodies, the PCB parts (boxes) and the air they enclose, meshed TOGETHER with gmsh's
// OpenCASCADE kernel so that touching regions share nodes and conduct heat across their interfaces (the per-body path in casebuild.mjs
// meshes every body on its own and bonds nothing). Used for a thermal job that carries `pcb` parts or `conditions.enclosed_air`.
//
// How: every body's STL becomes a faceted OpenCASCADE solid (one planar face per triangle), every part a Box, plus a Box that is the
// bounding box of everything. BooleanFragments of all of them gives the cells: each body, each part, every piece of space between
// them. Each cell is then classified by a point inside it (the centroid of its largest tetrahedron): inside a part box (parts win
// over bodies), else inside a body's closed surface (ray parity), else air. An air cell that touches the bounding box is outside air
// and is dropped (the outer film coefficient stands for it); an air cell that does not is ENCLOSED air, kept as a conducting region
// when the job asks for it (A2's "enclosed air" is found the same way, by a flood fill from the grid boundary).
import fs from 'node:fs';
import path from 'node:path';
import { parseStl, meshStats } from './stl.js';
import { run } from './gmsh.mjs';
import { compactMesh, orientTets, tetVolume } from './tetmesh.mjs';

const fmt = (v) => Number(v.toPrecision(12)).toString();

/**
 * The .geo text: faceted OCC solids from STL triangles, boxes for parts and the bounding box, all fragmented, meshed at size h.
 * `local` (A2-ref, optional): [{ box: [x0,x1,y0,y1,z0,z1], size }], a smaller element size inside each box. Each becomes a gmsh Box
 * size field (size inside, h outside, growing back to h over a distance h around the box); the smallest field wins. Without `local`
 * the script is exactly what it was before (one global size h), so existing jobs mesh the same.
 */
export function assemblyGeo({ solids, boxes, bbox, h, msh, local = [] }) {
  // Points and lines carry explicit tags; curve loops, surfaces and volumes take the next free tag (OpenCASCADE keeps wires in its own
  // numbering, so explicit curve-loop tags can collide with the wires of earlier surfaces).
  const L = ['SetFactory("OpenCASCADE");', 'V[] = {};'];
  let pt = 0, ln = 0;
  for (const s of solids) {
    const pBase = pt, edges = new Map();
    for (let i = 0; i < s.positions.length / 3; i++) L.push(`Point(${++pt}) = {${fmt(s.positions[3 * i])}, ${fmt(s.positions[3 * i + 1])}, ${fmt(s.positions[3 * i + 2])}};`);
    const edge = (a, b) => {
      const k = a < b ? `${a},${b}` : `${b},${a}`; let id = edges.get(k);
      if (id === undefined) { id = ++ln; edges.set(k, id); L.push(`Line(${id}) = {${pBase + 1 + Math.min(a, b)}, ${pBase + 1 + Math.max(a, b)}};`); }
      return a < b ? id : -id;
    };
    // one surface loop per connected shell; an outward shell (positive volume) is a solid, an inward one (negative) a hole in the
    // smallest solid whose box holds it (a hollow case is an outer shell and an inner, inward-wound one)
    const shells = shellsOf(s.positions, s.indices).map((tris) => ({ tris, ...shellMeasure(s.positions, s.indices, tris) }));
    const solidsOf = shells.filter((x) => x.volume > 0).sort((a, b) => a.volume - b.volume), holes = shells.filter((x) => x.volume <= 0);
    shells.forEach((sh, i) => {
      L.push(`S[] = {};`);
      for (const t of sh.tris) {
        const a = s.indices[3 * t], b = s.indices[3 * t + 1], c = s.indices[3 * t + 2];
        L.push(`c = newcl; Curve Loop(c) = {${[edge(a, b), edge(b, c), edge(c, a)].join(', ')}}; s = news; Plane Surface(s) = {c}; S[] += s;`);
      }
      L.push(`l = newsl; Surface Loop(l) = {S[]}; SL${i} = l;`);
    });
    for (const sh of solidsOf) {
      const own = holes.filter((x) => !x.taken && [0, 1, 2].every((k) => x.min[k] >= sh.min[k] && x.max[k] <= sh.max[k])); own.forEach((x) => { x.taken = true; });
      L.push(`v = newv; Volume(v) = {${[sh, ...own].map((x) => `SL${shells.indexOf(x)}`).join(', ')}}; V[] += v;`);
    }
  }
  for (const b of boxes) L.push(`v = newv; Box(v) = {${fmt(b[0])}, ${fmt(b[2])}, ${fmt(b[4])}, ${fmt(b[1] - b[0])}, ${fmt(b[3] - b[2])}, ${fmt(b[5] - b[4])}}; V[] += v;`);
  L.push(`bb = newv; Box(bb) = {${fmt(bbox.min[0])}, ${fmt(bbox.min[1])}, ${fmt(bbox.min[2])}, ${fmt(bbox.max[0] - bbox.min[0])}, ${fmt(bbox.max[1] - bbox.min[1])}, ${fmt(bbox.max[2] - bbox.min[2])}};`);
  L.push('BooleanFragments{ Volume{bb}; Delete; }{ Volume{V[]}; Delete; }');
  const fine = local.filter((f) => f.size < h);
  fine.forEach((f, i) => {
    const b = f.box, n = i + 1;
    L.push(`Field[${n}] = Box;`, `Field[${n}].VIn = ${fmt(f.size)};`, `Field[${n}].VOut = ${h};`, `Field[${n}].XMin = ${fmt(Math.min(b[0], b[1]))};`, `Field[${n}].XMax = ${fmt(Math.max(b[0], b[1]))};`, `Field[${n}].YMin = ${fmt(Math.min(b[2], b[3]))};`, `Field[${n}].YMax = ${fmt(Math.max(b[2], b[3]))};`, `Field[${n}].ZMin = ${fmt(Math.min(b[4], b[5]))};`, `Field[${n}].ZMax = ${fmt(Math.max(b[4], b[5]))};`, `Field[${n}].Thickness = ${h};`);
  });
  if (fine.length) L.push(`Field[${fine.length + 1}] = Min;`, `Field[${fine.length + 1}].FieldsList = {${fine.map((_, i) => i + 1).join(', ')}};`, `Background Field = ${fine.length + 1};`);
  const hMin = Math.min(h / 4, ...fine.map((f) => f.size));
  L.push(`Mesh.MeshSizeMax = ${h};`, `Mesh.MeshSizeMin = ${fine.length ? fmt(hMin) : h / 4};`, 'Mesh.MeshSizeFromPoints = 0;', 'Mesh.MeshSizeExtendFromBoundary = 0;', 'Mesh.MshFileVersion = 2.2;', 'Mesh.Algorithm3D = 1;', `Save "${msh}";`, '');
  return L.join('\n');
}

/** Triangles grouped into connected shells (sharing a vertex): an array of triangle-index arrays. */
export function shellsOf(positions, indices) {
  const n = positions.length / 3, parent = Int32Array.from({ length: n }, (_, i) => i), find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < indices.length; t += 3) { const a = find(indices[t]); parent[find(indices[t + 1])] = a; parent[find(indices[t + 2])] = a; }
  const groups = new Map(); for (let t = 0; t < indices.length / 3; t++) { const r = find(indices[3 * t]); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(t); }
  return [...groups.values()];
}
/** Signed volume (positive when wound outward) and box of one shell. */
export function shellMeasure(positions, indices, tris) {
  let v = 0; const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) {
    const [a, b, c] = [0, 1, 2].map((j) => 3 * indices[3 * t + j]);
    v += (positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1]) - positions[a + 1] * (positions[b] * positions[c + 2] - positions[b + 2] * positions[c]) + positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c])) / 6;
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], positions[q + k]); max[k] = Math.max(max[k], positions[q + k]); }
  }
  return { volume: v, min, max };
}

/** Read gmsh ASCII MSH 2.2 tetrahedra WITH their elementary entity tag: { nodes, tets, entity: Int32Array (one per tet) }. */
export function readMsh2Entities(text) {
  const lines = text.split(/\r?\n/);
  let i = lines.findIndex((l) => l.startsWith('$Nodes')); if (i < 0) throw new Error('gmsh output: no $Nodes');
  const nn = parseInt(lines[i + 1], 10), ids = new Map(), nodes = new Float64Array(3 * nn);
  for (let k = 0; k < nn; k++) { const p = lines[i + 2 + k].trim().split(/\s+/); ids.set(+p[0], k); nodes[3 * k] = +p[1]; nodes[3 * k + 1] = +p[2]; nodes[3 * k + 2] = +p[3]; }
  i = lines.findIndex((l) => l.startsWith('$Elements')); if (i < 0) throw new Error('gmsh output: no $Elements');
  const ne = parseInt(lines[i + 1], 10), tets = [], ent = [];
  for (let k = 0; k < ne; k++) {
    const p = lines[i + 2 + k].trim().split(/\s+/).map(Number);
    if (p[1] !== 4) continue;
    const nt = p[2], base = 3 + nt; tets.push(ids.get(p[base]), ids.get(p[base + 1]), ids.get(p[base + 2]), ids.get(p[base + 3])); ent.push(nt >= 2 ? p[4] : p[3]);
  }
  if (!tets.length) throw new Error('gmsh produced no tetrahedra for the assembly');
  return { nodes, tets: Int32Array.from(tets), entity: Int32Array.from(ent) };
}

/** Is point p inside the closed triangle surface (positions, indices)? Ray parity along a skewed direction. */
export function insideSurface(p, positions, indices) {
  const d = [0.5773, 0.5779, 0.5767]; let hits = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = 3 * indices[t], b = 3 * indices[t + 1], c = 3 * indices[t + 2];
    const e1 = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]], e2 = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
    const pv = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * pv[0] + e1[1] * pv[1] + e1[2] * pv[2];
    if (Math.abs(det) < 1e-14) continue;
    const s = [p[0] - positions[a], p[1] - positions[a + 1], p[2] - positions[a + 2]], u = (s[0] * pv[0] + s[1] * pv[1] + s[2] * pv[2]) / det; if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < 0 || u + v > 1) continue;
    if ((e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det > 0) hits++;
  }
  return hits % 2 === 1;
}

const inBox = (p, b, tol) => p[0] > Math.min(b[0], b[1]) + tol && p[0] < Math.max(b[0], b[1]) - tol && p[1] > Math.min(b[2], b[3]) + tol && p[1] < Math.max(b[2], b[3]) - tol && p[2] > Math.min(b[4], b[5]) + tol && p[2] < Math.max(b[4], b[5]) - tol;

/**
 * Mesh bodies + parts + enclosed air as one conforming tetrahedral mesh. bodies: [{ name, bytes (STL) }]; parts: [{ name, box }].
 * Returns { nodes, regions: [{ kind: 'body'|'part'|'air', name, tets (global node ids), volume }], warnings, cells }.
 */
export async function meshAssembly({ bodies, parts, keepAir, h, local = [], dir, bin = 'gmsh', signal, onLine }) {
  dir = path.resolve(dir); fs.mkdirSync(dir, { recursive: true });
  const solids = bodies.map((b) => { const m = parseStl(b.bytes); return { name: b.name, positions: m.positions, indices: m.indices, stats: meshStats(m.positions, m.indices) }; });
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const s of solids) for (let i = 0; i < s.positions.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], s.positions[i]); hi[k] = Math.max(hi[k], s.positions[i]); }
  for (const p of parts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.box[2 * k], p.box[2 * k + 1]); hi[k] = Math.max(hi[k], p.box[2 * k], p.box[2 * k + 1]); }
  const bbox = { min: lo, max: hi }, diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), tol = 1e-6 * diag;
  const geo = path.join(dir, 'assembly.geo'), msh = path.join(dir, 'assembly.msh');
  fs.writeFileSync(geo, assemblyGeo({ solids, boxes: parts.map((p) => p.box), bbox, h, msh: 'assembly.msh', local }));
  let r;
  try { r = await run(bin, [geo, '-3', '-format', 'msh2', '-o', msh, '-v', '2'], { cwd: dir, signal, onLine }); }
  catch (e) { if (e.code === 'ENOENT') throw Object.assign(new Error(`gmsh was not found ("${bin}"); install it or run the container image`), { code: 'NO_SOLVER' }); throw e; }
  if (r.code !== 0 || !fs.existsSync(msh)) throw new Error(`gmsh could not mesh the assembly (bodies, PCB parts and the air between them): exit ${r.code}: ${r.out.trim().split('\n').filter((l) => /Error/.test(l)).slice(-3).join(' | ') || r.out.trim().split('\n').slice(-3).join(' | ')}`);
  const raw = readMsh2Entities(fs.readFileSync(msh, 'utf8'));
  // one region per OCC cell, classified by a point inside it
  const byEnt = new Map();
  for (let e = 0; e < raw.entity.length; e++) { const id = raw.entity[e]; if (!byEnt.has(id)) byEnt.set(id, []); byEnt.get(id).push(e); }
  const cells = [], warnings = [];
  for (const [ent, list] of byEnt) {
    let best = list[0], bv = -1, volume = 0, touchesBox = false;
    for (const e of list) {
      const v = Math.abs(tetVolume(raw.nodes, raw.tets[4 * e], raw.tets[4 * e + 1], raw.tets[4 * e + 2], raw.tets[4 * e + 3])); volume += v; if (v > bv) { bv = v; best = e; }
      for (let j = 0; j < 4 && !touchesBox; j++) { const q = raw.tets[4 * e + j]; for (let k = 0; k < 3; k++) if (Math.abs(raw.nodes[3 * q + k] - lo[k]) <= tol || Math.abs(raw.nodes[3 * q + k] - hi[k]) <= tol) touchesBox = true; }
    }
    const c = [0, 1, 2].map((k) => (raw.nodes[3 * raw.tets[4 * best] + k] + raw.nodes[3 * raw.tets[4 * best + 1] + k] + raw.nodes[3 * raw.tets[4 * best + 2] + k] + raw.nodes[3 * raw.tets[4 * best + 3] + k]) / 4);
    const pi = parts.findIndex((p) => inBox(c, p.box, 0)), bi = pi >= 0 ? -1 : solids.findIndex((s) => insideSurface(c, s.positions, s.indices));
    const kind = pi >= 0 ? 'part' : bi >= 0 ? 'body' : touchesBox ? 'outside' : 'air';
    if (pi >= 0 && solids.some((s) => insideSurface(c, s.positions, s.indices))) warnings.push(`PCB part "${parts[pi].name}" overlaps a body; inside the overlap the part's material is used.`);
    cells.push({ entity: ent, kind, name: pi >= 0 ? parts[pi].name : bi >= 0 ? solids[bi].name : kind === 'air' ? 'enclosed air' : 'outside air', tets: list, volume });
  }
  // regions in a fixed order: bodies (job order), parts (job order), enclosed air
  const regions = [];
  for (const s of solids) regions.push({ kind: 'body', name: s.name, cells: cells.filter((c) => c.kind === 'body' && c.name === s.name), stlVolume: s.stats.volume });
  for (const p of parts) regions.push({ kind: 'part', name: p.name, cells: cells.filter((c) => c.kind === 'part' && c.name === p.name), stlVolume: Math.abs((p.box[1] - p.box[0]) * (p.box[3] - p.box[2]) * (p.box[5] - p.box[4])) });
  const air = cells.filter((c) => c.kind === 'air');
  if (air.length && keepAir) regions.push({ kind: 'air', name: 'enclosed air', cells: air, stlVolume: null });
  else if (air.length) warnings.push(`${air.length} enclosed space(s) (${air.reduce((a, c) => a + c.volume, 0).toFixed(0)} mm3) are left empty: no enclosed air was asked for, so they conduct no heat.`);
  for (const rg of regions) if (!rg.cells.length) throw new Error(`the assembly mesh has no cell for ${rg.kind} "${rg.name}" (it may lie outside every other region or be thinner than the mesh can resolve)`);
  const keep = regions.flatMap((rg) => rg.cells.flatMap((c) => c.tets));
  const flat = new Int32Array(4 * keep.length); keep.forEach((e, i) => flat.set(raw.tets.subarray(4 * e, 4 * e + 4), 4 * i));
  const { nodes, tets } = compactMesh(raw.nodes, flat); orientTets(nodes, tets);
  let o = 0;
  for (const rg of regions) {
    const n = rg.cells.reduce((a, c) => a + c.tets.length, 0); rg.tets = tets.slice(4 * o, 4 * (o + n)); o += n;
    rg.volume = rg.cells.reduce((a, c) => a + c.volume, 0); delete rg.cells;
    if (rg.stlVolume > 0 && Math.abs(rg.volume - rg.stlVolume) / rg.stlVolume > 0.05) throw new Error(`the assembly mesh gives ${rg.kind} "${rg.name}" ${rg.volume.toFixed(1)} mm3 but its surface encloses ${rg.stlVolume.toFixed(1)} mm3 (more than 5 % apart)`);
  }
  return { nodes, regions, warnings, bbox, cells: cells.map((c) => ({ entity: c.entity, kind: c.kind, name: c.name, tets: c.tets.length, volume: +c.volume.toFixed(3) })) };
}
