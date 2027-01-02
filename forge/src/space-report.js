// Space and clearance report on triangle meshes (SAMPLED). Pure, environment-agnostic, no DOM: Node tests run it on generated geometry.
//
//   const rep = await spaceReport({ enclosure: [{ name, pos, idx }], parts: [{ name, tag, pos, idx }], density, printVolume }, { signal, onProgress })
//
// Every mesh is in one frame (the enclosure frame: x = length, y = up, z = width), millimetres.
// Method (all on one voxel grid of cell h, at most `maxCells` cells over the enclosure's box):
//   material   a cell centre inside the enclosure (parity of axis rays, 2 of 3 axes agree)
//   cavity     not material, and a ray from it hits the enclosure in at least 5 of the 6 axis directions (so a port or vent does not
//              let the inside "leak out"; outside points see at most a few walls). Air in line with two openings that face each other
//              (a vent over a vent) sees walls in the other 4 directions and counts where it joins such a cavity, and so does air that
//              no open way around the enclosure reaches (where the lines of three openings cross). Pockets cut off from the main cavity by a wall
//              (a texture recess on the outside) are dropped: only cavity regions of at least 2 % of the largest are kept.
//   parts      a cell centre inside a part mesh (parity along y)
//   clearance  per part: a distance field from the material cells ranks the part's surface samples, then the closest few are measured
//              to the enclosure's triangles exactly (point to triangle). A part with cells inside the material interferes.
//   wall       along x, y and z rays: the length of each material run that has the cavity on one side and the outside on the other.
//   openings   the cavity cells that touch the outside, grouped into connected patches.
// These are samples: a feature thinner than a cell can be missed. src/occt/space-exact.js replaces what it can measure exactly.
import { baseName, meshVolume, apply3, orientOf, eulerZYX, isIdentity } from '../../packages/core/src/assembly.js';
import { samplePoints } from './sampled-checks.js';
import { offOf, rotOf } from '../../packages/core/src/part-ops.js';
import { SIDE_AXES } from '../../packages/core/src/sides.js';
import { bedSize, DEFAULT_DENSITY } from '../../packages/core/src/tokens.js';

export const SIDES = Object.entries(SIDE_AXES.case).map(([w, d]) => [d, w]).sort((a, b) => a[0][1].localeCompare(b[0][1]) || (a[0] < b[0] ? 1 : -1));
export const sideLabel = (id) => { const s = SIDES.find((x) => x[0] === id); return s ? `${s[1]} ${id}` : id; };
const AX = [[1, 2], [0, 2], [0, 1]];
const NUDGE = [[2.1317e-4, 1.3171e-4], [1.7319e-4, 2.3713e-4], [1.1923e-4, 3.1291e-4]];
const r2 = (v) => Math.round(v * 100) / 100, r1 = (v) => Math.round(v * 10) / 10;
const CANCEL = () => Object.assign(new Error('Cancelled.'), { code: 'E_CANCELLED' });

/** A closed box mesh (12 triangles, outward normals) for [x0,x1,y0,y1,z0,z1]. */
export function boxMesh(b) {
  const [x0, x1, y0, y1, z0, z1] = b;
  const pos = new Float64Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
  const idx = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]);
  return { pos, idx };
}
/** Part i of an imported assembly as a mesh in the oriented frame, moved and turned as the view draws it (src/view.js asmMove). */
export function assemblyPartMesh(asset, pv, i) {
  const pp = pv.parts[i], M = orientOf(asset), part = asset.parts[i], off = offOf(part), rot = rotOf(part);
  const turned = rot.some((x) => x), R = turned ? eulerZYX(rot) : null;
  const c0 = [0, 1, 2].map((k) => (pp.box.min[k] + pp.box.max[k]) / 2), c = apply3(M, c0), id = isIdentity(M);
  const pos = new Float64Array(pp.vn * 3), idx = new Uint32Array(pp.tn * 3);
  for (let v = 0; v < pp.vn; v++) {
    const s = (pp.v0 + v) * 3, q0 = [pv.pos[s], pv.pos[s + 1], pv.pos[s + 2]], q = id ? q0 : apply3(M, q0);
    if (R) { const d = [q[0] - c[0], q[1] - c[1], q[2] - c[2]]; for (let k = 0; k < 3; k++) q[k] = c[k] + R[k * 3] * d[0] + R[k * 3 + 1] * d[1] + R[k * 3 + 2] * d[2]; }
    pos[v * 3] = q[0] + off[0]; pos[v * 3 + 1] = q[1] + off[1]; pos[v * 3 + 2] = q[2] + off[2];
  }
  for (let t = 0; t < idx.length; t++) idx[t] = pv.idx[pp.t0 * 3 + t] - pp.v0;
  return { pos, idx };
}
export function meshBox(meshes) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) for (let i = 0; i < m.pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = m.pos[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  return { min: lo, max: hi };
}
/** Volume and centroid of closed meshes (signed tetrahedra). */
export function meshMass(meshes) {
  let V = 0; const C = [0, 0, 0];
  for (const m of meshes) {
    const P = m.pos, I = m.idx;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const v = (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
      V += v; for (let k = 0; k < 3; k++) C[k] += v * (P[a + k] + P[b + k] + P[c + k]) / 4;
    }
  }
  return { volume: Math.abs(V), centroid: V ? C.map((x) => x / V) : null };
}
function closestPt(p, A, B, C) { // Ericson, Real-Time Collision Detection 5.1.5
  const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], ac = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], ap = [p[0] - A[0], p[1] - A[1], p[2] - A[2]];
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return A;
  const bp = [p[0] - B[0], p[1] - B[1], p[2] - B[2]], d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return B;
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [A[0] + v * ab[0], A[1] + v * ab[1], A[2] + v * ab[2]]; }
  const cp = [p[0] - C[0], p[1] - C[1], p[2] - C[2]], d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return C;
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [A[0] + w * ac[0], A[1] + w * ac[1], A[2] + w * ac[2]]; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [B[0] + w * (C[0] - B[0]), B[1] + w * (C[1] - B[1]), B[2] + w * (C[2] - B[2])]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; return [A[0] + ab[0] * v + ac[0] * w, A[1] + ab[1] * v + ac[1] * w, A[2] + ab[2] * v + ac[2] * w];
}
const tri = (m, t) => { const P = m.pos, a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3; return [[P[a], P[a + 1], P[a + 2]], [P[b], P[b + 1], P[b + 2]], [P[c], P[c + 1], P[c + 2]]]; };

/** Bucket grid of triangles for nearest-point queries. */
function bucketGrid(meshes, lo, hi, cell) {
  const n = [0, 1, 2].map((k) => Math.max(1, Math.ceil((hi[k] - lo[k]) / cell) + 1)), B = new Map();
  meshes.forEach((m, mi) => {
    const T = m.idx.length / 3;
    for (let t = 0; t < T; t++) {
      const [A, Bp, C] = tri(m, t), r = [0, 1, 2].map((k) => [Math.max(0, Math.floor((Math.min(A[k], Bp[k], C[k]) - lo[k]) / cell)), Math.min(n[k] - 1, Math.floor((Math.max(A[k], Bp[k], C[k]) - lo[k]) / cell))]);
      for (let i = r[0][0]; i <= r[0][1]; i++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let l = r[2][0]; l <= r[2][1]; l++) { const key = i + n[0] * (j + n[1] * l); let b = B.get(key); if (!b) B.set(key, (b = [])); b.push(mi, t); }
    }
  });
  let stamp = 0; const seen = meshes.map((m) => new Uint32Array(m.idx.length / 3));
  /** Nearest point on the triangles within maxR of p: { d, q } or null. */
  function nearest(p, maxR) {
    stamp++; let best = null;
    const r = [0, 1, 2].map((k) => [Math.max(0, Math.floor((p[k] - maxR - lo[k]) / cell)), Math.min(n[k] - 1, Math.floor((p[k] + maxR - lo[k]) / cell))]);
    for (let i = r[0][0]; i <= r[0][1]; i++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let l = r[2][0]; l <= r[2][1]; l++) {
      const b = B.get(i + n[0] * (j + n[1] * l)); if (!b) continue;
      for (let s = 0; s < b.length; s += 2) {
        const mi = b[s], t = b[s + 1]; if (seen[mi][t] === stamp) continue; seen[mi][t] = stamp;
        const [A, Bp, C] = tri(meshes[mi], t), q = closestPt(p, A, Bp, C), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        if (d <= maxR && (!best || d < best.d)) best = { d, q };
      }
    }
    return best;
  }
  return { nearest };
}

/** Crossings of axis-a rays through the column centres with the meshes' triangles: one sorted list per column (null when none). */
function crossCols(meshes, g, a, win = null) {
  const [u, v] = AX[a], h = g.h, i0w = win ? win[u][0] : 0, i1w = win ? win[u][1] : g.n[u] - 1, j0w = win ? win[v][0] : 0, j1w = win ? win[v][1] : g.n[v] - 1, nu = i1w - i0w + 1, nv = j1w - j0w + 1;
  const ou = g.o[u] + 0.5 * h + NUDGE[a][0], ov = g.o[v] + 0.5 * h + NUDGE[a][1], cols = new Array(nu * nv).fill(null);
  for (const m of meshes) {
    const P = m.pos, I = m.idx;
    for (let t = 0; t < I.length; t += 3) {
      const A = I[t] * 3, B = I[t + 1] * 3, C = I[t + 2] * 3, au = P[A + u], av = P[A + v], bu = P[B + u], bv = P[B + v], cu = P[C + u], cv = P[C + v];
      const d = (bu - au) * (cv - av) - (bv - av) * (cu - au); if (Math.abs(d) < 1e-14) continue;
      const i0 = Math.max(i0w, Math.ceil((Math.min(au, bu, cu) - ou) / h)), i1 = Math.min(i1w, Math.floor((Math.max(au, bu, cu) - ou) / h)); if (i1 < i0) continue;
      const j0 = Math.max(j0w, Math.ceil((Math.min(av, bv, cv) - ov) / h)), j1 = Math.min(j1w, Math.floor((Math.max(av, bv, cv) - ov) / h)); if (j1 < j0) continue;
      const aa = P[A + a], ba = P[B + a] - aa, ca = P[C + a] - aa;
      for (let i = i0; i <= i1; i++) {
        const pu = ou + i * h;
        for (let j = j0; j <= j1; j++) {
          const pv = ov + j * h, s = ((pu - au) * (cv - av) - (pv - av) * (cu - au)) / d, r = ((bu - au) * (pv - av) - (bv - av) * (pu - au)) / d;
          if (s < 0 || r < 0 || s + r > 1) continue;
          const k = (i - i0w) + nu * (j - j0w); (cols[k] || (cols[k] = [])).push(aa + s * ba + r * ca);
        }
      }
    }
  }
  for (const c of cols) if (c) c.sort((x, y) => x - y);
  return { cols, nu, i0: i0w, j0: j0w };
}

/** Squared Euclidean distance transform (Felzenszwalb and Huttenlocher), in cell units, of the cells where f = 0. In place. */
function edt3(f, n) {
  const N = Math.max(...n), d = new Float64Array(N), z = new Float64Array(N + 1), w = new Int32Array(N), line = new Float64Array(N);
  const st = [1, n[0], n[0] * n[1]], INF = 1e20;
  const pass = (a) => {
    const [u, v] = AX[a], L = n[a];
    for (let j = 0; j < n[v]; j++) for (let i = 0; i < n[u]; i++) {
      const base = i * st[u] + j * st[v];
      for (let q = 0; q < L; q++) line[q] = f[base + q * st[a]];
      let k = 0; w[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < L; q++) {
        let s; do { const p = w[k]; s = ((line[q] + q * q) - (line[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k]) k--; else break; } while (k >= 0);
        k++; w[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0; for (let q = 0; q < L; q++) { while (z[k + 1] < q) k++; const p = w[k]; d[q] = (q - p) * (q - p) + line[p]; }
      for (let q = 0; q < L; q++) f[base + q * st[a]] = d[q];
    }
  };
  pass(0); pass(1); pass(2);
}

/**
 * The report. input: { enclosure: [{ name, pos, idx }], parts: [{ name, tag?, pos, idx }], density (g/cm3), density_text? (what it comes from, in words), printVolume [x,y,z] mm }.
 * opts: { maxCells, pairCap, samplesPerPart, signal, onProgress(frac, text), tick }. Resolves to a plain object (see the bottom).
 */
export async function spaceReport(input, opts = {}) {
  const { maxCells = 1.6e6, pairCap = 60, signal = null, onProgress = null } = opts;
  const tick = opts.tick || (() => new Promise((r) => setTimeout(r, 0)));
  const step = async (f, t) => { if (signal && signal.aborted) throw CANCEL(); if (onProgress) onProgress(f, t); await tick(); };
  const enc = input.enclosure.filter((m) => m && m.idx && m.idx.length), parts = input.parts.filter((p) => p && p.idx && p.idx.length);
  if (!enc.length) throw new Error('no enclosure to measure');
  const caps = [], warnings = [];
  const eb = meshBox(enc), ext = [0, 1, 2].map((k) => eb.max[k] - eb.min[k]);
  // the grid: cells of h over the enclosure's box, one cell of margin
  let h = Math.max(0.2, Math.cbrt((ext[0] + 1) * (ext[1] + 1) * (ext[2] + 1) / maxCells));
  const n = [0, 1, 2].map((k) => Math.ceil(ext[k] / h) + 2), o = [0, 1, 2].map((k) => eb.min[k] - h);
  const g = { o, h, n }, N = n[0] * n[1] * n[2], st = [1, n[0], n[0] * n[1]];
  const lin = (c) => c[0] + n[0] * (c[1] + n[1] * c[2]), cellOf = (p) => [0, 1, 2].map((k) => Math.floor((p[k] - o[k]) / h)), inGrid = (c) => c.every((x, k) => x >= 0 && x < n[k]);
  const centre = (k, i) => o[k] + (i + 0.5) * h;
  await step(0.02, 'grid');

  // 1 the enclosure: material by parity, hits by direction
  const votes = new Uint8Array(N), hits = new Uint8Array(N), cols = [];
  for (let a = 0; a < 3; a++) {
    const [u, v] = AX[a], C = crossCols(enc, g, a); cols[a] = C;
    for (let j = 0; j < n[v]; j++) for (let i = 0; i < n[u]; i++) {
      const col = C.cols[i + C.nu * j], L = col ? col.length : 0; let p = 0;
      const base = i * st[u] + j * st[v];
      for (let k = 0; k < n[a]; k++) {
        const t = centre(a, k); while (p < L && col[p] < t) p++;
        const c = base + k * st[a]; if (p & 1) votes[c]++; if (p > 0) hits[c] |= 1 << 2 * a; if (p < L) hits[c] |= 2 << 2 * a;
      }
    }
    await step(0.05 + 0.1 * a, 'enclosure rays');
  }
  const MAT = 1, CAV = 2; const cls = new Uint8Array(N); // 0 outside
  const walls = Uint8Array.from({ length: 64 }, (_, m) => [0, 1, 2, 3, 4, 5].filter((q) => m >> q & 1).length), through = (m) => m === 15 || m === 51 || m === 60; // open at both ends of one axis, walls on the other four sides
  for (let c = 0; c < N; c++) cls[c] = votes[c] >= 2 ? MAT : walls[hits[c]] >= 5 || through(hits[c]) ? CAV : 0;
  { // what the air outside cannot reach without crossing the cavity is inside too
    const out = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0; const go = (m) => { if (cls[m] === 0 && !out[m]) { out[m] = 1; q[qt++] = m; } };
    go(0); while (qh < qt) { const c = q[qh++], x = c % n[0], y = ((c / n[0]) | 0) % n[1], z = (c / st[2]) | 0; if (x) go(c - 1); if (x < n[0] - 1) go(c + 1); if (y) go(c - st[1]); if (y < n[1] - 1) go(c + st[1]); if (z) go(c - st[2]); if (z < n[2] - 1) go(c + st[2]); }
    for (let c = 0; c < N; c++) if (cls[c] === 0 && !out[c]) cls[c] = CAV;
  }
  // keep the cavity regions that matter (6-connected, at least 2 % of the largest)
  {
    const lab = new Int32Array(N).fill(-1), sizes = [], q = new Int32Array(N);
    for (let s = 0; s < N; s++) {
      if (cls[s] !== CAV || lab[s] >= 0) continue;
      const id = sizes.length; let qh = 0, qt = 0; q[qt++] = s; lab[s] = id; let cnt = 0, closed = false;
      while (qh < qt) {
        const c = q[qh++]; cnt++; closed ||= !through(hits[c]);
        const x = c % n[0], y = ((c / n[0]) | 0) % n[1], z = (c / st[2]) | 0;
        const nb = [x > 0 ? c - 1 : -1, x < n[0] - 1 ? c + 1 : -1, y > 0 ? c - st[1] : -1, y < n[1] - 1 ? c + st[1] : -1, z > 0 ? c - st[2] : -1, z < n[2] - 1 ? c + st[2] : -1];
        for (const m of nb) if (m >= 0 && cls[m] === CAV && lab[m] < 0) { lab[m] = id; q[qt++] = m; }
      }
      sizes.push(closed ? cnt : 0); // a plain tunnel through the body is outside
    }
    const big = Math.max(0, ...sizes), keep = sizes.map((s) => s > 0 && s >= big * 0.02);
    let dropped = 0; for (let c = 0; c < N; c++) if (cls[c] === CAV && !keep[lab[c]]) { cls[c] = 0; dropped++; }
    if (!big) warnings.push('No closed inside space found: the enclosure is open or not a solid.');
    else if (dropped) caps.push(`${Math.round(dropped * h ** 3)} mm³ of outside recesses left out of the void`);
  }
  await step(0.35, 'cavity');

  // 2 the parts: parity along y over each part's own box; overlaps between parts are counted pairwise
  const owner = new Int32Array(N).fill(-1), pstat = parts.map(() => ({ cells: 0, inMat: 0, inCav: 0 })), pairOver = new Map(), pboxes = parts.map((p) => meshBox([p]));
  for (let pi = 0; pi < parts.length; pi++) {
    const pb = pboxes[pi], win = [0, 1, 2].map((k) => [Math.max(0, Math.floor((pb.min[k] - o[k]) / h - 0.5)), Math.min(n[k] - 1, Math.ceil((pb.max[k] - o[k]) / h - 0.5))]);
    if (win.some((w) => w[1] < w[0])) continue;
    const a = 1, [u, v] = AX[a], C = crossCols([parts[pi]], g, a, win);
    for (let j = win[v][0]; j <= win[v][1]; j++) for (let i = win[u][0]; i <= win[u][1]; i++) {
      const col = C.cols[(i - C.i0) + C.nu * (j - C.j0)]; if (!col) continue; let p = 0; const L = col.length;
      for (let k = win[a][0]; k <= win[a][1]; k++) {
        const t = centre(a, k); while (p < L && col[p] < t) p++;
        if (!(p & 1)) continue;
        const c = i * st[u] + j * st[v] + k * st[a], s = pstat[pi]; s.cells++;
        if (cls[c] === MAT) s.inMat++; else if (cls[c] === CAV) s.inCav++;
        if (owner[c] >= 0 && owner[c] !== pi) { const key = owner[c] + ':' + pi; pairOver.set(key, (pairOver.get(key) || 0) + 1); } else owner[c] = pi;
      }
    }
    if (pi % 8 === 7) await step(0.35 + 0.15 * pi / parts.length, `parts ${pi + 1}/${parts.length}`);
  }
  await step(0.5, 'volumes');

  // 3 volumes and where the free space is
  const vox = h ** 3; let nCav = 0, nUsed = 0; const cavLo = [Infinity, Infinity, Infinity], cavHi = [-Infinity, -Infinity, -Infinity], envLo = [Infinity, Infinity, Infinity], envHi = [-Infinity, -Infinity, -Infinity];
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
    const c = x + st[1] * y + st[2] * z; if (cls[c] !== CAV) continue; nCav++;
    const xyz = [x, y, z]; for (let k = 0; k < 3; k++) { if (xyz[k] < cavLo[k]) cavLo[k] = xyz[k]; if (xyz[k] > cavHi[k]) cavHi[k] = xyz[k]; }
    if (owner[c] >= 0) { nUsed++; for (let k = 0; k < 3; k++) { if (xyz[k] < envLo[k]) envLo[k] = xyz[k]; if (xyz[k] > envHi[k]) envHi[k] = xyz[k]; } }
  }
  const box = (lo, hi) => (Number.isFinite(lo[0]) ? { min: lo.map((v, k) => r2(o[k] + v * h)), max: hi.map((v, k) => r2(o[k] + (v + 1) * h)) } : null);
  const cavBox = box(cavLo, cavHi), envBox = box(envLo, envHi);
  const sideVol = { '-x': 0, '+x': 0, '-y': 0, '+y': 0, '-z': 0, '+z': 0, between: 0 };
  if (envBox) for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
    const c = x + st[1] * y + st[2] * z; if (cls[c] !== CAV || owner[c] >= 0) continue;
    const xyz = [x, y, z]; let best = 'between', bd = 0;
    for (let k = 0; k < 3; k++) { const lo = envLo[k] - xyz[k], hi = xyz[k] - envHi[k]; if (lo > bd) { bd = lo; best = '-' + 'xyz'[k]; } if (hi > bd) { bd = hi; best = '+' + 'xyz'[k]; } }
    sideVol[best]++;
  }
  const slack = envBox && cavBox ? Object.fromEntries([0, 1, 2].map((k) => ['xyz'[k], [r2(envBox.min[k] - cavBox.min[k]), r2(cavBox.max[k] - envBox.max[k])]])) : null;
  await step(0.6, 'clearances');

  // 4 clearances: distance field from the material, then exact point-to-triangle distances at the closest samples
  const edt = new Float64Array(N); for (let c = 0; c < N; c++) edt[c] = cls[c] === MAT ? 0 : 1e20;
  edt3(edt, n);
  const bcell = Math.max(2, Math.max(...ext) / 40), near = bucketGrid(enc, eb.min, eb.max, bcell);
  const per = Math.max(120, Math.min(opts.samplesPerPart || 1200, Math.floor(200000 / Math.max(1, parts.length))));
  if (parts.length > 1 && per < 1200) caps.push(`${per} surface samples per part (${parts.length} parts)`);
  const wallSide = (p, q) => {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d);
    if (L > 0.05) { let k = 0; for (let i = 1; i < 3; i++) if (Math.abs(d[i]) > Math.abs(d[k])) k = i; return (d[k] < 0 ? '-' : '+') + 'xyz'[k]; }
    return null;
  };
  /** Touching or overlapping: the side of the cavity the part's box reaches furthest towards. */
  const boxSide = (pb) => {
    if (!cavBox) return null; let best = null, bd = Infinity;
    for (let k = 0; k < 3; k++) { const lo = pb.min[k] - cavBox.min[k], hi = cavBox.max[k] - pb.max[k]; if (lo < bd) { bd = lo; best = '-' + 'xyz'[k]; } if (hi < bd) { bd = hi; best = '+' + 'xyz'[k]; } }
    return best;
  };
  const samples = [], clear = [];
  for (let pi = 0; pi < parts.length; pi++) {
    const P = parts[pi], pts = samplePoints(P.pos, P.idx, per); samples[pi] = pts;
    const scored = pts.map((p) => { const c = cellOf(p); return { p, d: inGrid(c) ? Math.sqrt(edt[lin(c)]) * h : Infinity }; }).sort((x, y) => x.d - y.d);
    let best = null;
    for (const s of scored.slice(0, 6)) {
      const r = near.nearest(s.p, Number.isFinite(s.d) ? s.d + 2 * h : Math.max(...ext));
      if (r && (!best || r.d < best.d)) best = { d: r.d, p: s.p, q: r.q };
    }
    const ps = pstat[pi], over = ps.inMat * vox, interferes = ps.inMat > 0;
    const status = interferes ? 'interferes' : best && best.d < 0.02 ? 'touching' : best ? 'clear' : 'far';
    clear.push({ i: pi, name: P.name, family: baseName(P.name), tag: P.tag || '', clearance_mm: best ? r2(interferes ? 0 : best.d) : null, side: best ? (status === 'clear' ? wallSide(best.p, best.q) : null) || boxSide(pboxes[pi]) : null, status, overlap_mm3: interferes ? r2(over) : 0, method: 'sampled', inside: ps.cells ? r2(ps.inCav / ps.cells) : 0 });
    if (pi % 8 === 7) await step(0.6 + 0.2 * pi / parts.length, `clearances ${pi + 1}/${parts.length}`);
  }

  // 5 part-to-part gaps: the closest pairs by box distance (the board is left out: parts sit on it), capped
  const boards = new Set(parts.map((p, i) => (p.tag === 'board' ? i : -1)).filter((i) => i >= 0)), boxGap = (a, b) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));
  const cand = [];
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (!boards.has(i) && !boards.has(j)) cand.push([i, j, boxGap(pboxes[i], pboxes[j])]);
  cand.sort((x, y) => x[2] - y[2]);
  const pick = cand.slice(0, pairCap); if (cand.length > pairCap) caps.push(`part-to-part gaps: the ${pairCap} closest of ${cand.length} pairs`);
  const pairs = [], gridOf = new Map(), gOf = (i) => { if (!gridOf.has(i)) gridOf.set(i, bucketGrid([parts[i]], pboxes[i].min, pboxes[i].max, Math.max(1, Math.max(...[0, 1, 2].map((k) => pboxes[i].max[k] - pboxes[i].min[k])) / 16))); return gridOf.get(i); };
  for (const [i, j, bg] of pick) {
    const ov = (pairOver.get(i + ':' + j) || 0) + (pairOver.get(j + ':' + i) || 0);
    let d = Infinity; const reach = bg + Math.max(...[0, 1, 2].map((k) => Math.max(pboxes[i].max[k] - pboxes[i].min[k], pboxes[j].max[k] - pboxes[j].min[k]))) + 1;
    const one = (A, B) => { const gB = gOf(B), pts = samples[A].length > 300 ? samples[A].filter((_, q) => q % Math.ceil(samples[A].length / 300) === 0) : samples[A]; for (const p of pts) { if (boxGap({ min: p, max: p }, pboxes[B]) >= d) continue; const r = gB.nearest(p, Math.min(d, reach)); if (r && r.d < d) d = r.d; } };
    one(i, j); one(j, i);
    pairs.push({ a: parts[i].name, b: parts[j].name, ia: i, ib: j, gap_mm: Number.isFinite(d) ? r2(ov ? 0 : d) : null, overlap_mm3: r2(ov * vox), method: 'sampled' });
  }
  pairs.sort((x, y) => (x.gap_mm ?? 1e9) - (y.gap_mm ?? 1e9));
  await step(0.85, 'walls');

  // 6 wall thickness along the axis rays, openings where the inside meets the outside
  const wall = [];
  const stateAt = (c) => (inGrid(c) ? cls[lin(c)] : 0);
  for (let a = 0; a < 3; a++) {
    const [u, v] = AX[a], C = cols[a];
    for (let j = 0; j < n[v]; j++) for (let i = 0; i < n[u]; i++) {
      const col = C.cols[i + C.nu * j]; if (!col) continue;
      for (let q = 0; q + 1 < col.length; q += 2) {
        const s = col[q], e = col[q + 1], kb = Math.ceil((s - o[a]) / h - 0.5) - 1, ka = Math.floor((e - o[a]) / h - 0.5) + 1;
        const cb = [0, 0, 0], ca = [0, 0, 0]; cb[u] = ca[u] = i; cb[v] = ca[v] = j; cb[a] = kb; ca[a] = ka;
        const sb = stateAt(cb), sa = stateAt(ca);
        if ((sb === CAV && sa === 0) || (sb === 0 && sa === CAV)) { const t = e - s; if (t > 0 && t < 0.5 * Math.min(...ext.filter((x) => x > 0))) wall.push(t); }
      }
    }
  }
  const openings = [];
  {
    const mouth = new Uint8Array(N), dirs = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]], dirId = ['-x', '+x', '-y', '+y', '-z', '+z'];
    for (let z = 1; z < n[2] - 1; z++) for (let y = 1; y < n[1] - 1; y++) for (let x = 1; x < n[0] - 1; x++) {
      const c = x + st[1] * y + st[2] * z; if (cls[c] !== CAV) continue;
      let m = 0; dirs.forEach((d, di) => { if (cls[c + d[0] + st[1] * d[1] + st[2] * d[2]] === 0) m |= 1 << di; }); if (m) mouth[c] = m;
    }
    const seen = new Uint8Array(N), q = [];
    for (let s = 0; s < N; s++) {
      if (!mouth[s] || seen[s]) continue;
      q.length = 0; q.push(s); seen[s] = 1; const cnt = [0, 0, 0, 0, 0, 0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; let cells = 0;
      while (q.length) {
        const c = q.pop(); cells++; const xyz = [c % n[0], ((c / n[0]) | 0) % n[1], (c / st[2]) | 0];
        for (let k = 0; k < 3; k++) { if (xyz[k] < lo[k]) lo[k] = xyz[k]; if (xyz[k] > hi[k]) hi[k] = xyz[k]; }
        for (let di = 0; di < 6; di++) if (mouth[c] & (1 << di)) cnt[di]++;
        for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = xyz[0] + dx, Y = xyz[1] + dy, Z = xyz[2] + dz; if (X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2]) continue;
          const m = X + st[1] * Y + st[2] * Z; if (mouth[m] && !seen[m]) { seen[m] = 1; q.push(m); }
        }
      }
      const di = cnt.indexOf(Math.max(...cnt)), ax = di >> 1, [u, v] = AX[ax], w = (hi[u] - lo[u] + 1) * h, hh = (hi[v] - lo[v] + 1) * h;
      if (cells < 3 || cnt[di] < 2) continue;
      openings.push({ side: dirId[di], size_mm: [r1(w), r1(hh)], axes: ['xyz'[u], 'xyz'[v]], area_mm2: r1(cnt[di] * h * h), centre: lo.map((x, k) => r1(o[k] + ((x + hi[k]) / 2 + 0.5) * h)) });
    }
    openings.sort((x, y) => y.area_mm2 - x.area_mm2);
    if (openings.length > 24) { caps.push(`openings: the 24 largest of ${openings.length}`); openings.length = 24; }
  }
  await step(0.95, 'mass');

  // 7 plastic, mass, centre of mass, print volume
  const mm = { volume: 0, centroid: null }; { let c = 0; const C = [0, 0, 0]; for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) if (cls[x + st[1] * y + st[2] * z] === MAT) { c++; C[0] += x; C[1] += y; C[2] += z; } mm.volume = c * vox; mm.centroid = c ? C.map((v, k) => o[k] + (v / c + 0.5) * h) : null; } // from the material cells: orientation of the triangles does not matter
  const dens = +input.density || DEFAULT_DENSITY, pv = input.printVolume || bedSize();
  const sz = ext.map(r2), fitsAsIs = sz.every((v, k) => v <= pv[k] + 1e-6), sorted = [...sz].sort((x, y) => x - y), bed = [...pv].sort((x, y) => x - y), fitsTurned = sorted.every((v, k) => v <= bed[k] + 1e-6);
  const partsVol = parts.reduce((s, p) => s + meshVolume(p.pos, p.idx), 0);
  const vals = clear.filter((c) => c.clearance_mm != null);
  const minC = vals.length ? vals.reduce((x, y) => (y.clearance_mm < x.clearance_mm ? y : x)) : null, maxC = vals.length ? vals.reduce((x, y) => (y.clearance_mm > x.clearance_mm ? y : x)) : null;
  const famMap = new Map(); for (const c of clear) { const f = famMap.get(c.family) || { family: c.family, count: 0, worst: null }; f.count++; if (c.clearance_mm != null && (!f.worst || c.clearance_mm < f.worst.clearance_mm)) f.worst = c; famMap.set(c.family, f); }
  const cavity_mm3 = nCav * vox, used_mm3 = nUsed * vox;
  wall.sort((x, y) => x - y);
  const out = {
    version: 1, grid: { h: r2(h), cells: N },
    enclosure: { names: enc.map((m) => m.name), bbox: { min: eb.min.map(r2), max: eb.max.map(r2) }, size_mm: sz,
      plastic_mm3: { value: r1(mm.volume), method: 'sampled' }, density: dens, ...(input.density_text ? { density_text: String(input.density_text) } : {}), mass_g: { value: r1(mm.volume / 1000 * dens), method: 'estimate' },
      com: { value: mm.centroid ? mm.centroid.map(r2) : null, method: 'sampled' }, print: { volume: pv, fitsAsIs, fitsTurned, method: 'exact' } },
    cavity: { volume_mm3: { value: r1(cavity_mm3), method: 'sampled' }, bbox: cavBox, note: 'cells that see the enclosure in 5 of 6 directions, or lie between two openings; openings count' },
    parts: { count: parts.length, volume_mm3: { value: r1(partsVol), method: 'sampled' }, inCavity_mm3: { value: r1(used_mm3), method: 'sampled' }, envelope: envBox },
    unused: { volume_mm3: { value: r1(cavity_mm3 - used_mm3), method: 'sampled' }, share: cavity_mm3 ? r2((cavity_mm3 - used_mm3) / cavity_mm3) : null },
    slack: slack ? { ...slack, method: 'sampled' } : null,
    sides: Object.entries(sideVol).map(([side, c]) => ({ side, volume_mm3: r1(c * vox) })),
    clearances: clear, clearanceStats: { min: minC, max: maxC, method: 'sampled' }, families: [...famMap.values()].sort((x, y) => (x.worst?.clearance_mm ?? 1e9) - (y.worst?.clearance_mm ?? 1e9)),
    pairs: pairs.slice(0, 12), pairsChecked: pick.length, pairsTotal: cand.length,
    wall: wall.length ? { min: r2(wall[Math.floor(wall.length * 0.02)]), mean: r2(wall.reduce((s, x) => s + x, 0) / wall.length), max: r2(wall[Math.min(wall.length - 1, Math.floor(wall.length * 0.98))]), thinnest: r2(wall[0]), samples: wall.length, method: 'sampled', note: '2nd and 98th percentiles of the ray samples' } : null,
    openings, caps, warnings,
  };
  const bad = clear.filter((c) => c.status === 'interferes');
  if (bad.length) warnings.push(overlapText(bad));
  const po = out.pairs.filter((p) => p.overlap_mm3 > 0); if (po.length) warnings.push(`${po.length} pair${po.length === 1 ? '' : 's'} of parts overlap each other (sampled).`);
  await step(1, 'done');
  return out;
}

/**
 * Exact values (src/occt/space-exact.js) over the sampled ones: each replaced number says "exact". Parts are matched by index.
 * The sampled numbers the exact pass could not reach stay, labelled sampled.
 */
export function mergeExact(rep, ex) {
  if (!ex) return rep;
  const R = JSON.parse(JSON.stringify(rep));
  if (ex.plastic_mm3 != null) { R.enclosure.plastic_mm3 = { value: r1(ex.plastic_mm3), method: 'exact' }; R.enclosure.mass_g = { value: r1(ex.plastic_mm3 / 1000 * R.enclosure.density), method: 'estimate' }; }
  if (ex.com) R.enclosure.com = { value: ex.com.map(r2), method: 'exact' };
  if (ex.cavity && ex.cavity.volume_mm3 != null) R.cavity.volume_mm3 = { value: r1(ex.cavity.volume_mm3), method: 'exact', how: ex.cavity.method };
  else if (ex.cavity && ex.cavity.error) R.cavity.exactNote = ex.cavity.error;
  if (ex.parts_mm3 != null) R.parts.volume_mm3 = { value: r1(ex.parts_mm3), method: 'exact' };
  if (ex.inCavity_mm3 != null && R.cavity.volume_mm3.method === 'exact') {
    R.parts.inCavity_mm3 = { value: r1(ex.inCavity_mm3), method: 'exact' };
    const u = R.cavity.volume_mm3.value - ex.inCavity_mm3; R.unused = { volume_mm3: { value: r1(u), method: 'exact' }, share: R.cavity.volume_mm3.value ? r2(u / R.cavity.volume_mm3.value) : null };
  }
  for (const e of ex.parts || []) {
    const c = R.clearances.find((x) => x.i === e.i); if (!c || e.clearance_mm == null) continue;
    c.clearance_mm = r2(e.clearance_mm); if (e.side) c.side = e.side; c.status = e.status; c.overlap_mm3 = r2(e.overlap_mm3 || 0); c.method = 'exact';
  }
  for (const e of ex.pairs || []) { const p = R.pairs.find((x) => (x.ia === e.ia && x.ib === e.ib) || (x.a === e.a && x.b === e.b)); if (p && e.gap_mm != null) { p.gap_mm = r2(e.gap_mm); p.overlap_mm3 = r2(e.overlap_mm3 || 0); p.method = 'exact'; } }
  R.pairs.sort((x, y) => (x.gap_mm ?? 1e9) - (y.gap_mm ?? 1e9));
  const vals = R.clearances.filter((c) => c.clearance_mm != null), m = (f) => (vals.length ? vals.reduce((x, y) => (f(y.clearance_mm, x.clearance_mm) ? y : x)) : null);
  const all = vals.length && vals.every((c) => c.method === 'exact');
  R.clearanceStats = { min: m((a, b) => a < b), max: m((a, b) => a > b), method: all ? 'exact' : vals.some((c) => c.method === 'exact') ? 'mixed' : 'sampled' };
  for (const f of R.families) { const mem = R.clearances.filter((c) => c.family === f.family && c.clearance_mm != null); f.worst = mem.length ? mem.reduce((x, y) => (y.clearance_mm < x.clearance_mm ? y : x)) : null; }
  R.families.sort((x, y) => (x.worst?.clearance_mm ?? 1e9) - (y.worst?.clearance_mm ?? 1e9));
  R.caps = [...R.caps, ...(ex.caps || [])]; R.warnings = [...R.warnings.filter((w) => !/the enclosure material/.test(w)), ...(ex.warnings || [])];
  const bad = R.clearances.filter((c) => c.status === 'interferes'); if (bad.length) R.warnings.unshift(overlapText(bad));
  R.exact = { seconds: ex.seconds, parts: (ex.parts || []).filter((e) => e.clearance_mm != null).length };
  return R;
}

const overlapText = (bad) => `${bad.length} part${bad.length === 1 ? ' overlaps' : 's overlap'} the enclosure material: ${bad.slice(0, 6).map((c) => c.name).join(', ')}${bad.length > 6 ? '…' : ''}`;
const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The clearance table as CSV: one row per part, mm. */
export function clearanceCsv(rep) {
  const head = ['part', 'family', 'tag', 'status', 'min_clearance_mm', 'nearest_wall', 'overlap_mm3', 'method'];
  const rows = rep.clearances.map((c) => [c.name, c.family, c.tag, c.status, c.clearance_mm, c.side ? sideLabel(c.side) : '', c.overlap_mm3, c.method]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
