// Interference and gap checks SAMPLED against the real part meshes (not their keep-out boxes). Pure functions on indexed triangle meshes.
//   interference: a sample point on a part (its vertices and triangle centres) is inside the enclosure's material when a +x ray from it crosses the
//                 enclosure's triangles an odd number of times. A part with any sample inside fails.
//   gap:          the smallest distance from a part's samples to the enclosure's surface (searched out to `reach` mm).
// Resting on something is no fault: a board lies on its supports, so a point within TOUCH of a surface counts as touching, never as inside.
// These are SAMPLES: a thin spike between two samples can be missed, so the rows are labelled "sampled" and are advisory next to the exact B-rep rows.
const GRID = 2; // mm
const TOUCH = 0.05; // mm: print tolerance is far above this, and meshes of two touching solids differ by less

function triGrid(pos, idx, cell, dims3) {
  const g = new Map(), T = idx.length / 3;
  for (let t = 0; t < T; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3, lo = [], hi = [];
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(pos[a + k], pos[b + k], pos[c + k]); hi[k] = Math.max(pos[a + k], pos[b + k], pos[c + k]); }
    const ks = dims3 ? [0, 1, 2] : [1, 2];
    const r = ks.map((k) => [Math.floor(lo[k] / cell), Math.floor(hi[k] / cell)]);
    if (dims3) { for (let i = r[0][0]; i <= r[0][1]; i++) for (let j = r[1][0]; j <= r[1][1]; j++) for (let l = r[2][0]; l <= r[2][1]; l++) { const key = `${i},${j},${l}`; (g.get(key) || g.set(key, []).get(key)).push(t); } }
    else for (let j = r[0][0]; j <= r[0][1]; j++) for (let l = r[1][0]; l <= r[1][1]; l++) { const key = `${j},${l}`; (g.get(key) || g.set(key, []).get(key)).push(t); }
  }
  return g;
}

/** Number of +x ray crossings of the mesh from point p (the point is nudged off edges by a tiny irrational offset). */
function crossings(pos, idx, grid, p) {
  const y = p[1] + 1.2345e-5, z = p[2] + 2.3456e-5, list = grid.get(`${Math.floor(y / GRID)},${Math.floor(z / GRID)}`) || [];
  let n = 0;
  for (const t of list) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const y0 = pos[a + 1], z0 = pos[a + 2], y1 = pos[b + 1], z1 = pos[b + 2], y2 = pos[c + 1], z2 = pos[c + 2];
    const d = (y1 - y0) * (z2 - z0) - (y2 - y0) * (z1 - z0); if (Math.abs(d) < 1e-12) continue; // edge-on to the ray
    const u = ((y - y0) * (z2 - z0) - (y2 - y0) * (z - z0)) / d, v = ((y1 - y0) * (z - z0) - (y - y0) * (z1 - z0)) / d;
    if (u < 0 || v < 0 || u + v > 1) continue;
    if (pos[a] + u * (pos[b] - pos[a]) + v * (pos[c] - pos[a]) > p[0]) n++;
  }
  return n;
}

function distPointTri(p, A, B, C) { // Ericson, Real-Time Collision Detection
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const ab = sub(B, A), ac = sub(C, A), ap = sub(p, A), d1 = dot(ab, ap), d2 = dot(ac, ap);
  let q;
  if (d1 <= 0 && d2 <= 0) q = A;
  else {
    const bp = sub(p, B), d3 = dot(ab, bp), d4 = dot(ac, bp), vc = d1 * d4 - d3 * d2;
    if (d3 >= 0 && d4 <= d3) q = B;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); q = [A[0] + v * ab[0], A[1] + v * ab[1], A[2] + v * ab[2]]; }
    else {
      const cp = sub(p, C), d5 = dot(ab, cp), d6 = dot(ac, cp), vb = d5 * d2 - d1 * d6;
      if (d6 >= 0 && d5 <= d6) q = C;
      else if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); q = [A[0] + w * ac[0], A[1] + w * ac[1], A[2] + w * ac[2]]; }
      else {
        const va = d3 * d6 - d5 * d4;
        if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); q = [B[0] + w * (C[0] - B[0]), B[1] + w * (C[1] - B[1]), B[2] + w * (C[2] - B[2])]; }
        else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; q = [A[0] + ab[0] * v + ac[0] * w, A[1] + ab[1] * v + ac[1] * w, A[2] + ab[2] * v + ac[2] * w]; }
      }
    }
  }
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/**
 * Sample points of a mesh: its vertices plus the centres of its triangles after splitting any triangle with an edge longer than `h` mm,
 * so a big flat face is covered as densely as a small one. `h` grows until there are at most about `max` points.
 */
export function samplePoints(pos, idx, max = 4000) {
  const V = pos.length / 3, T = idx.length / 3;
  const count = (h) => { let n = 0; for (let t = 0; t < T; t++) { const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3; const e = Math.max(Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]), Math.hypot(pos[b] - pos[c], pos[b + 1] - pos[c + 1], pos[b + 2] - pos[c + 2]), Math.hypot(pos[a] - pos[c], pos[a + 1] - pos[c + 1], pos[a + 2] - pos[c + 2])); n += Math.pow(4, Math.max(0, Math.ceil(Math.log2(Math.max(e / h, 1))))); } return n; };
  let h = 1.5; while (count(h) + V > max && h < 1e4) h *= 1.4;
  const pts = [], step = Math.max(1, Math.ceil(V / Math.max(1, max / 4)));
  for (let i = 0; i < V; i += step) pts.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
  const split = (A, B, C, depth) => {
    const e = Math.max(Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), Math.hypot(B[0] - C[0], B[1] - C[1], B[2] - C[2]), Math.hypot(A[0] - C[0], A[1] - C[1], A[2] - C[2]));
    if (e <= h || depth > 8) { pts.push([(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3]); return; }
    const m = (P, Q) => [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, (P[2] + Q[2]) / 2], AB = m(A, B), BC = m(B, C), CA = m(C, A);
    split(A, AB, CA, depth + 1); split(AB, B, BC, depth + 1); split(CA, BC, C, depth + 1); split(AB, BC, CA, depth + 1);
  };
  for (let t = 0; t < T; t++) { const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3; split([pos[a], pos[a + 1], pos[a + 2]], [pos[b], pos[b + 1], pos[b + 2]], [pos[c], pos[c + 1], pos[c + 2]], 0); }
  return pts;
}

/**
 * shell: [{ pos, idx }] the enclosure's bodies (shell and cap). parts: [{ name, pos, idx }] part meshes already in the enclosure frame.
 * Returns [{ name, samples, inside, touching, insideShare, minGap }] (minGap null when nothing is within `reach` mm).
 */
export function sampleParts(shell, parts, { reach = 6, max = 4000 } = {}) {
  const rays = shell.map((m) => triGrid(m.pos, m.idx, GRID, false)), cell = Math.max(reach, 1), near = shell.map((m) => triGrid(m.pos, m.idx, cell, true));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of shell) for (let i = 0; i < m.pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.pos[i]); hi[i % 3] = Math.max(hi[i % 3], m.pos[i]); }
  /** The distance from p to the surface, at most r (null when nothing is that near). */
  const nearest = (p, r) => {
    let best = null; const ci = p.map((v) => Math.floor(v / cell)), seen = new Set();
    shell.forEach((m, mi) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) for (const t of near[mi].get(`${ci[0] + i},${ci[1] + j},${ci[2] + l}`) || []) {
        const key = mi * 1e9 + t; if (seen.has(key)) continue; seen.add(key);
        const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3;
        const d = distPointTri(p, [m.pos[a], m.pos[a + 1], m.pos[a + 2]], [m.pos[b], m.pos[b + 1], m.pos[b + 2]], [m.pos[c], m.pos[c + 1], m.pos[c + 2]]);
        if (d <= r && (best === null || d < best)) best = d;
      }
    });
    return best;
  };
  return parts.map((part) => {
    const pts = samplePoints(part.pos, part.idx, max); let inside = 0, touching = 0, minGap = null;
    for (const p of pts) {
      const out = p[0] < lo[0] || p[0] > hi[0] || p[1] < lo[1] || p[1] > hi[1] || p[2] < lo[2] || p[2] > hi[2], odd = !out && shell.reduce((n, m, i) => n + crossings(m.pos, m.idx, rays[i], p) % 2, 0) % 2 === 1, d = nearest(p, reach);
      if (d !== null && d <= TOUCH) { touching++; minGap = 0; } else if (odd) { inside++; minGap = 0; } else if (d !== null && (minGap === null || d < minGap)) minGap = d;
    }
    return { name: part.name, samples: pts.length, inside, touching, insideShare: pts.length ? inside / pts.length : 0, minGap };
  });
}

/** Scorecard rows (labelled "sampled", advisory: the exact B-rep rows decide the verdict). */
export function sampledRows(results, { clearance = null, tolInside = 0 } = {}) {
  if (!results.length) return [];
  const bad = results.filter((r) => r.inside > tolInside), gaps = results.filter((r) => r.minGap !== null);
  const tight = gaps.length ? gaps.reduce((a, b) => (b.minGap < a.minGap ? b : a)) : null;
  const rows = [{ id: 'sampled_interference', label: 'Parts clear of the enclosure (sampled on the real part meshes)', severity: 'advisory', validity: 'estimate', pass: !bad.length,
    detail: bad.length ? bad.map((r) => `${r.name}: ${r.inside} of ${r.samples} sample points inside the material`).join('; ') : `${results.reduce((a, r) => a + r.samples, 0).toLocaleString('en')} sample points on ${results.length} parts, none inside the material (a sample can miss a thin spike)` }];
  if (tight) rows.push({ id: 'sampled_gap', label: 'Gap from the real parts to the wall (sampled)', severity: 'advisory', validity: 'estimate', pass: tight.minGap > 0 || !tight.inside,
    detail: `${tight.minGap > 0 || tight.inside ? `smallest ${tight.minGap.toFixed(2)} mm at ${tight.name}` : `${gaps.filter((r) => !(r.minGap > 0)).map((r) => r.name).join(', ')} ${gaps.filter((r) => !(r.minGap > 0)).length > 1 ? 'touch' : 'touches'} the case, as a board does on its supports`}${clearance != null ? ` (clearance asked for: ${clearance} mm; connectors sit in their openings, so a smaller gap there is expected)` : ''}` });
  return rows;
}
