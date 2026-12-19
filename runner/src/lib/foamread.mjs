// Reads what an OpenFOAM run left on disk (ASCII, uncompressed: the case writer asks for that) and measures the flow through cuts
// (CX-10). Function objects are NOT used for this: the OpenFOAM build in Ubuntu 24.04's archive (ESI v1912, the one the CI pins) fails
// to start ANY function object ("error in IOstream "sha1""), and the dictionaries of function objects differ between OpenFOAM lines.
// Instead the mesh (constant/polyMesh) and the face flux `phi` of the last iteration are read here, and a cut is measured exactly
// in the finite-volume sense: the cells whose centre lies in the cut's box are split by the plane into an upstream and a downstream
// set, and the flux is the sum of `phi` over the internal faces between the two sets. Because simpleFoam conserves mass on every cell,
// the net flux through such a cut is the same wherever the cut is drawn across a passage (to the solver's continuity error), and the
// faces that carry air one way and the other way are summed separately ("in" and "out" along the cut's normal).
import fs from 'node:fs';
import path from 'node:path';

/** The text after the FoamFile header (comments removed). */
function body(text) {
  const t = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const h = t.indexOf('FoamFile'); if (h < 0) return t;
  let i = t.indexOf('{', h), depth = 0;
  for (; i < t.length; i++) { if (t[i] === '{') depth++; else if (t[i] === '}' && --depth === 0) return t.slice(i + 1); }
  throw new Error('unterminated FoamFile header');
}

/** The first list "N ( ... )" in a text from position `from`: { n, start, end } (start after "(", end at its ")"). */
function listAt(t, from = 0) {
  const re = /(\d+)\s*\(/g; re.lastIndex = from; const m = re.exec(t); if (!m) throw new Error('no list found');
  const n = +m[1], start = re.lastIndex; let depth = 1, i = start;
  for (; i < t.length && depth > 0; i++) { if (t[i] === '(') depth++; else if (t[i] === ')') depth--; }
  if (depth) throw new Error('unterminated list'); return { n, start, end: i - 1 };
}
const nums = (s) => { const out = s.trim() ? s.trim().split(/[\s()]+/).filter(Boolean).map(Number) : []; return out; };

/** A labelList or scalarList file (owner, neighbour). */
export function readLabels(file) { const t = body(fs.readFileSync(file, 'utf8')), l = listAt(t), v = nums(t.slice(l.start, l.end)); if (v.length !== l.n) throw new Error(`${path.basename(file)}: ${v.length} values, ${l.n} declared`); return Int32Array.from(v); }
/** A vectorField file (points): Float64Array of 3 per point, in the case's units (metres). */
export function readPoints(file) { const t = body(fs.readFileSync(file, 'utf8')), l = listAt(t), v = nums(t.slice(l.start, l.end)); if (v.length !== 3 * l.n) throw new Error(`points: ${v.length / 3} points, ${l.n} declared`); return Float64Array.from(v); }
/** A faceList (faces): { offsets, verts } with face f = verts[offsets[f] .. offsets[f + 1]). */
export function readFaces(file) {
  const t = body(fs.readFileSync(file, 'utf8')), l = listAt(t), s = t.slice(l.start, l.end), re = /(\d+)\s*\(([^)]*)\)/g, offsets = [0], verts = [];
  let m; while ((m = re.exec(s))) { const v = nums(m[2]); if (v.length !== +m[1]) throw new Error('faces: a face lists a wrong number of points'); verts.push(...v); offsets.push(verts.length); }
  if (offsets.length - 1 !== l.n) throw new Error(`faces: ${offsets.length - 1} faces, ${l.n} declared`);
  return { offsets: Int32Array.from(offsets), verts: Int32Array.from(verts) };
}
/** The boundary file: [{ name, type, nFaces, startFace }]. */
export function readBoundary(file) {
  const t = body(fs.readFileSync(file, 'utf8')), l = listAt(t), s = t.slice(l.start, l.end), out = [], re = /([A-Za-z0-9_.:-]+)\s*\{([^}]*)\}/g;
  let m; while ((m = re.exec(s))) { const g = (k) => { const x = new RegExp(`\\b${k}\\s+([^;]+);`).exec(m[2]); return x ? x[1].trim() : null; }; out.push({ name: m[1], type: g('type'), nFaces: +g('nFaces'), startFace: +g('startFace') }); }
  if (out.length !== l.n) throw new Error(`boundary: ${out.length} patches, ${l.n} declared`); return out;
}
/** The internal field of a surfaceScalarField or volScalarField file (phi): a Float64Array, or a uniform value repeated n times. */
export function readInternalScalar(file, n) {
  const t = body(fs.readFileSync(file, 'utf8')), i = t.indexOf('internalField'); if (i < 0) throw new Error(`${path.basename(file)}: no internalField`);
  const u = /^internalField\s+uniform\s+([-+0-9.eE]+)\s*;/.exec(t.slice(i)); if (u) return new Float64Array(n).fill(+u[1]);
  const l = listAt(t, i), v = nums(t.slice(l.start, l.end)); if (v.length !== l.n || l.n !== n) throw new Error(`${path.basename(file)}: internalField has ${v.length} values, ${n} expected`);
  return Float64Array.from(v);
}

/** The numeric time folders of a case, sorted. */
export function timeDirs(dir) { return fs.readdirSync(dir).filter((d) => /^[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$/.test(d) && fs.statSync(path.join(dir, d)).isDirectory()).sort((a, b) => parseFloat(a) - parseFloat(b)); }

/** The face flux of another time folder of a case read by readCase (the same mesh). */
export function phiAt(dir, C, time) { return { ...C, time, phi: readInternalScalar(path.join(dir, time, 'phi'), C.neighbour.length) }; }

/** Mesh and phi of the latest time (not 0). Cell centres are the mean of the cell's face centres (enough to sort cells to a side of a cut). */
export function readCase(dir) {
  const pm = path.join(dir, 'constant', 'polyMesh'), points = readPoints(path.join(pm, 'points')), faces = readFaces(path.join(pm, 'faces'));
  const owner = readLabels(path.join(pm, 'owner')), neighbour = readLabels(path.join(pm, 'neighbour')), boundary = readBoundary(path.join(pm, 'boundary'));
  const times = timeDirs(dir).filter((d) => parseFloat(d) > 0); if (!times.length) throw new Error('OpenFOAM wrote no time folder after 0 (the solver stopped before its first write)');
  const time = times[times.length - 1], nInt = neighbour.length, phi = readInternalScalar(path.join(dir, time, 'phi'), nInt);
  let nCells = 0; for (let f = 0; f < owner.length; f++) if (owner[f] + 1 > nCells) nCells = owner[f] + 1; for (let f = 0; f < nInt; f++) if (neighbour[f] + 1 > nCells) nCells = neighbour[f] + 1;
  const nf = faces.offsets.length - 1, fc = new Float64Array(3 * nf), cc = new Float64Array(3 * nCells), cnt = new Float64Array(nCells);
  for (let f = 0; f < nf; f++) { const a = faces.offsets[f], b = faces.offsets[f + 1]; for (let k = a; k < b; k++) for (let c = 0; c < 3; c++) fc[3 * f + c] += points[3 * faces.verts[k] + c] / (b - a); }
  const add = (cell, f) => { for (let c = 0; c < 3; c++) cc[3 * cell + c] += fc[3 * f + c]; cnt[cell]++; };
  for (let f = 0; f < nf; f++) { add(owner[f], f); if (f < nInt) add(neighbour[f], f); }
  for (let i = 0; i < nCells; i++) for (let c = 0; c < 3; c++) cc[3 * i + c] /= cnt[i];
  return { time, points, faces, owner, neighbour, boundary, phi, nCells, cellCentres: cc, faceCentres: fc };
}

/**
 * The flow through a cut (units of phi, m3/s). `cut` = { point [m], normal (any length), bounds [x0,x1,y0,y1,z0,z1] in m }: the cells
 * whose centre lies inside `bounds` are split by the plane; every internal face between a cell behind the plane and one in front of it
 * counts, with its flux taken along the normal. Returns { net, forward, backward, faces } (forward and backward both >= 0).
 */
export function cutFlux(C, cut) {
  const n = cut.normal, len = Math.hypot(n[0], n[1], n[2]), u = n.map((v) => v / len), b = cut.bounds, cc = C.cellCentres;
  const side = (cell) => { const x = cc[3 * cell], y = cc[3 * cell + 1], z = cc[3 * cell + 2]; if (x < b[0] || x > b[1] || y < b[2] || y > b[3] || z < b[4] || z > b[5]) return 0; return (x - cut.point[0]) * u[0] + (y - cut.point[1]) * u[1] + (z - cut.point[2]) * u[2] >= 0 ? 1 : -1; };
  let fwd = 0, bwd = 0, faces = 0;
  for (let f = 0; f < C.neighbour.length; f++) {
    const so = side(C.owner[f]); if (!so) continue; const sn = side(C.neighbour[f]); if (!sn || so === sn) continue;
    const q = so < 0 ? C.phi[f] : -C.phi[f]; // phi is positive from owner to neighbour; count it from behind the plane to the front
    if (q >= 0) fwd += q; else bwd -= q; faces++;
  }
  return { net: fwd - bwd, forward: fwd, backward: bwd, faces };
}

/** Net flux through each boundary patch (outward positive), from the boundary values of phi in the latest time folder. */
export function patchFluxes(dir, C) {
  const t = body(fs.readFileSync(path.join(dir, C.time, 'phi'), 'utf8')), bi = t.indexOf('boundaryField'), out = {};
  for (const p of C.boundary) {
    const re = new RegExp(`(^|\\s)${p.name.replace(/[.]/g, '\\.')}\\s*\\{`, 'g'); re.lastIndex = bi; const mm = re.exec(t), at = mm ? mm.index : -1;
    if (at < 0 || !p.nFaces) { out[p.name] = 0; continue; }
    const blk = t.slice(at, t.indexOf('}', at)), u = /value\s+uniform\s+([-+0-9.eE]+)/.exec(blk);
    if (u) { out[p.name] = +u[1] * p.nFaces; continue; }
    if (!/value\s+nonuniform/.test(blk)) { out[p.name] = 0; continue; }
    const l = listAt(t, at + blk.indexOf('nonuniform')), v = nums(t.slice(l.start, l.end)); out[p.name] = v.reduce((a, x) => a + x, 0);
  }
  return out;
}
