// Does a new body contain the device? A guard for bodies made around an imported model or a reference (by the assistant or by hand), where the
// exact enclosure check does not apply. Pure (Node-testable): meshes in, a verdict out.
//
//   containment(refs, outers, opts) -> { pass, checked, outside, names, overhang, detail }
//     refs    [{ name, pos }]           the device: vertex positions (Float32Array or array, xyz...), in the same frame as the bodies
//     outers  [{ name, pos, idx }]      the new printed bodies (triangle meshes)
//   A sample point of the device counts as enclosed when a ray along each of the six axis directions meets one of the outer bodies: a shell with a
//   cavity encloses what is in it, an open box or a too-short body does not. Points are pulled `tol` mm toward the device's centre first, so a
//   surface that touches the skin is not called outside. Sticking-out parts are left out of `refs` by the caller (they go through openings).
const r1 = (v) => Math.round(v * 10) / 10;

function grid(outers, a, n) {
  const u = (a + 1) % 3, v = (a + 2) % 3;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const o of outers) for (let i = 0; i < o.pos.length; i += 3) { const pu = o.pos[i + u], pv = o.pos[i + v]; if (pu < u0) u0 = pu; if (pu > u1) u1 = pu; if (pv < v0) v0 = pv; if (pv > v1) v1 = pv; }
  const du = Math.max((u1 - u0) / n, 1e-6), dv = Math.max((v1 - v0) / n, 1e-6), cells = Array.from({ length: n * n }, () => []);
  for (const o of outers) {
    const P = o.pos, I = o.idx;
    for (let t = 0; t < I.length; t += 3) {
      const A = I[t] * 3, B = I[t + 1] * 3, C = I[t + 2] * 3;
      const tri = [P[A], P[A + 1], P[A + 2], P[B], P[B + 1], P[B + 2], P[C], P[C + 1], P[C + 2]];
      const us = [tri[u], tri[3 + u], tri[6 + u]], vs = [tri[v], tri[3 + v], tri[6 + v]];
      const i0 = Math.max(0, Math.floor((Math.min(...us) - u0) / du)), i1 = Math.min(n - 1, Math.floor((Math.max(...us) - u0) / du));
      const j0 = Math.max(0, Math.floor((Math.min(...vs) - v0) / dv)), j1 = Math.min(n - 1, Math.floor((Math.max(...vs) - v0) / dv));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) cells[i * n + j].push(tri);
    }
  }
  return { u, v, u0, v0, du, dv, n, cells, hi: [u1, v1] };
}
/** Hits of the axis line through p (along axis a) with the triangles of its cell: [below, above] (booleans). */
function hits(g, a, p) {
  const { u, v, u0, v0, du, dv, n, cells } = g, pu = p[u], pv = p[v];
  const i = Math.floor((pu - u0) / du), j = Math.floor((pv - v0) / dv);
  if (i < 0 || j < 0 || i >= n || j >= n) return [false, false];
  let lo = false, hi = false;
  for (const t of cells[i * n + j]) {
    const au = t[u], av = t[v], bu = t[3 + u], bv = t[3 + v], cu = t[6 + u], cv = t[6 + v];
    const d = (bv - cv) * (au - cu) + (cu - bu) * (av - cv); if (Math.abs(d) < 1e-12) continue;
    const l1 = ((bv - cv) * (pu - cu) + (cu - bu) * (pv - cv)) / d, l2 = ((cv - av) * (pu - cu) + (au - cu) * (pv - cv)) / d, l3 = 1 - l1 - l2;
    if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
    const h = l1 * t[a] + l2 * t[3 + a] + l3 * t[6 + a];
    if (h >= p[a]) hi = true; else lo = true;
    if (lo && hi) break;
  }
  return [lo, hi];
}

export function containment(refs, outers, { tol = 0.2, maxPoints = 4000, cells = 48 } = {}) {
  const pts = [], owner = [];
  let total = 0; for (const r of refs) total += r.pos.length / 3;
  if (!total || !outers.length) return { pass: !total, checked: 0, outside: 0, names: [], overhang: {}, detail: !outers.length ? 'no new body to check' : 'nothing to contain' };
  const stride = Math.max(1, Math.ceil(total / maxPoints));
  const c = [0, 0, 0]; let m = 0;
  for (const r of refs) for (let i = 0; i < r.pos.length; i += 3) { c[0] += r.pos[i]; c[1] += r.pos[i + 1]; c[2] += r.pos[i + 2]; m++; }
  c[0] /= m; c[1] /= m; c[2] /= m;
  let k = 0;
  refs.forEach((r, ri) => { for (let i = 0; i < r.pos.length; i += 3, k++) { if (k % stride) continue; const p = [r.pos[i], r.pos[i + 1], r.pos[i + 2]], d = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) || 1, s = Math.min(tol, d) / d; pts.push(p.map((x, q) => x + (c[q] - x) * s)); owner.push(ri); } });
  const gs = [0, 1, 2].map((a) => grid(outers, a, cells));
  const bad = new Set(), names = new Set(), open = { '-x': 0, '+x': 0, '-y': 0, '+y': 0, '-z': 0, '+z': 0 };
  pts.forEach((p, i) => {
    for (const a of [0, 1, 2]) {
      const [lo, hi] = hits(gs[a], a, p);
      if (!lo) open['-' + 'xyz'[a]]++; if (!hi) open['+' + 'xyz'[a]]++;
      if (!lo || !hi) { bad.add(i); names.add(refs[owner[i]].name); }
    }
  });
  // how far the device reaches past the new bodies, per side (box against box): the number the reply gives
  const box = (list) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (const o of list) for (let i = 0; i < o.pos.length; i += 3) for (let q = 0; q < 3; q++) { const v = o.pos[i + q]; if (v < mn[q]) mn[q] = v; if (v > mx[q]) mx[q] = v; } return { mn, mx }; };
  const R = box(refs), O = box(outers), overhang = {};
  for (let q = 0; q < 3; q++) { const lo = O.mn[q] - R.mn[q], hi = R.mx[q] - O.mx[q]; if (lo > tol) overhang['-' + 'xyz'[q]] = r1(lo); if (hi > tol) overhang['+' + 'xyz'[q]] = r1(hi); }
  const pass = bad.size === 0;
  const sides = Object.entries(overhang).map(([f, v]) => `${v} mm past ${f}`);
  const openSides = Object.entries(open).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]).map(([f]) => f).slice(0, 2);
  const detail = pass ? `all ${pts.length} sampled points of the device are inside` : `${bad.size} of ${pts.length} sampled points of ${[...names].slice(0, 3).join(', ')} are outside${sides.length ? ` (it reaches ${sides.join(', ')})` : openSides.length ? ` (open toward ${openSides.join(', ')})` : ''}`;
  return { pass, checked: pts.length, outside: bad.size, names: [...names], overhang, detail };
}

/**
 * Is the guard about this project? There is a device (an import or a reference body, or an assembly's kept parts) and a new printed body whose
 * box meets the device's box. Only a body entirely beside the device (boxes disjoint) is not about it: a shell smaller than the device sits inside
 * the device's box and must be checked (and fail), so there is no overlap share to clear.
 */
export function containmentApplies(refBox, outerBoxes) {
  if (!refBox || !outerBoxes.length) return false;
  return outerBoxes.some((b) => [0, 1, 2].every((k) => Math.min(b.max[k], refBox.max[k]) - Math.max(b.min[k], refBox.min[k]) > 0));
}
