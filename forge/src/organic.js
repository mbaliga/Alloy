// Organic forms: the pure geometry (no wasm, no DOM). Everything here takes already-evaluated numbers and returns plain arrays,
// so it runs in Node tests and in the browser alike. src/kernel-organic.js turns these grids into Manifold solids.
//
//   skin    a lofted stack of closed rings, smoothly interpolated along the height (towers, vessels, columns)
//   ribbon  a profile swept along a spline whose width, height and twist change along the path (canopies, bridges, walls)
//   blend   a smooth union of spheres, capsules and rounded boxes (metaball-like fluid masses), as a signed-distance function
//   warp    a deformer applied to the vertices of a built body (twist, taper, bend, ripple, seeded noise)
//
// All limits are in LIMITS: a request over a limit is refused with a plain message so it can never hang the browser.

export const LIMITS = {
  rings: 24, pathPts: 32, prims: 24, floors: 80, sectionsAround: 128, samplesAlong: 240, tris: 160000,
  blendRes: 72, blendEvals: 1.6e6, warpTris: 600000, height: 5000,
};

const TAU = Math.PI * 2, D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sgnpow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

// ───────────────────────── resolution ─────────────────────────

/** Around/along sample counts from project.settings.detail (8..160, default 48). */
export function skinResolution(detail, nRings = 2) {
  const d = clamp(Math.round(detail || 48), 8, 160);
  const N = clamp(Math.round(d * 1.5 / 4) * 4, 24, LIMITS.sectionsAround);
  const M = clamp(Math.round(d * 2.5 + nRings * 2), 24, LIMITS.samplesAlong);
  return { N, M };
}

// ───────────────────────── cubic interpolation along a stack ─────────────────────────

/**
 * Hermite weights over a stack of keys at positions ts (ascending). For a sample at t returns
 * [{i, w}, ...] so that value(t) = sum w * value[i]. Tangents are finite differences of the neighbours (Catmull-Rom for
 * non-uniform keys), so the result is C1 along the stack and linear in the key values.
 */
export function stackWeights(ts, t) {
  const n = ts.length;
  if (n === 1) return [{ i: 0, w: 1 }];
  if (t <= ts[0]) return [{ i: 0, w: 1 }];
  if (t >= ts[n - 1]) return [{ i: n - 1, w: 1 }];
  let k = 0; while (k < n - 2 && t > ts[k + 1]) k++;
  const t0 = ts[k], t1 = ts[k + 1], h = t1 - t0, s = (t - t0) / h;
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const out = new Map();
  const add = (i, w) => out.set(i, (out.get(i) || 0) + w);
  add(k, h00); add(k + 1, h01);
  // tangent at k: (v[k+1]-v[k-1])/(t[k+1]-t[k-1]) (one sided at the ends), scaled by h
  const tan = (j, wgt) => {
    const a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1), dt = ts[b] - ts[a];
    if (dt <= 0) return;
    add(b, wgt * h / dt); add(a, -wgt * h / dt);
  };
  tan(k, h10); tan(k + 1, h11);
  return [...out].map(([i, w]) => ({ i, w }));
}

// ───────────────────────── skin ─────────────────────────

/** Default numeric ring. */
export const RING_DEFAULT = { t: 0, rx: 20, ry: 20, exp: 2, poly: 0, sides: 4, round: 0.6, cx: 0, cy: 0, scale: 1, rot: 0, k: 0, amp: 0, ph: 0 };

/** Polar radius of one ring in its own frame, direction theta (radians). */
export function ringRadius(r, th) {
  const c = Math.cos(th), s = Math.sin(th);
  const e = Math.max(1, r.exp);
  let rad = Math.pow(Math.pow(Math.abs(c) / r.rx, e) + Math.pow(Math.abs(s) / r.ry, e), -1 / e);
  const poly = clamp(r.poly || 0, 0, 1);
  if (poly > 1e-4) {
    const n = Math.max(3, Math.round(r.sides));
    const q = 4 + 80 * Math.pow(1 - clamp(r.round, 0, 1), 2);
    let sum = 0;
    for (let k = 0; k < n; k++) { const cs = Math.cos(th - (TAU * k) / n); if (cs > 0) sum += Math.pow(cs, q); }
    const Rm = (r.rx + r.ry) / 2, apothem = Rm * Math.cos(Math.PI / n); // corner radius ~ the mean of rx, ry
    rad = lerp(rad, apothem / Math.pow(Math.max(sum, 1e-9), 1 / q), poly);
  }
  if (r.amp) rad *= 1 + r.amp * Math.cos((r.k || 0) * th + (r.ph || 0) * D2R);
  return rad;
}
/**
 * Ring points of a skin at sample t in [0,1]. `spec`: { height, rings: numeric rings sorted by t, fn: { twist(t) deg, scale(t), bulge(t),
 * leanX(t), leanY(t), lobeAmp(t), lobePhase(t) }, lobes }. Returns { pts: [[x,y,z] x N], z }.
 */
export function skinRing(spec, t, N) {
  const R = spec.rings, ts = R.map((r) => r.t);
  const W = stackWeights(ts, t);
  const chan = (k) => W.reduce((a, { i, w }) => a + w * R[i][k], 0);
  const cx = chan('cx'), cy = chan('cy'), sc = chan('scale'), rot = chan('rot') * D2R;
  const f = spec.fn;
  const twist = (f.twist(t) || 0) * D2R;
  const gs = f.scale(t) * (1 + f.bulge(t));
  const lobeA = f.lobeAmp(t), lobeP = (f.lobePhase(t) || 0) * D2R, lobes = spec.lobes || 0;
  const lx = f.leanX(t), ly = f.leanY(t);
  const out = new Array(N);
  const z = t * spec.height;
  for (let j = 0; j < N; j++) {
    const th = (TAU * j) / N, tl = th - rot - twist;
    let r = 0;
    for (const { i, w } of W) if (Math.abs(w) > 1e-9) r += w * ringRadius(R[i], tl);
    if (lobeA && lobes) r *= 1 + lobeA * Math.cos(lobes * tl + lobeP);
    r = Math.max(0.05, r * sc * gs);
    out[j] = [cx + lx + r * Math.cos(th), cy + ly + r * Math.sin(th), z];
  }
  return { pts: out, z };
}

/** The (M+1) x N grid of ring points for a skin. `ext0`/`ext1`: extra rings below/above held at the end shape (for hollowing). */
export function skinGrid(spec, N, M, ext0 = 0, ext1 = 0) {
  const g = [];
  const dz = spec.height / M;
  const eN0 = ext0 > 0 ? Math.max(1, Math.ceil(ext0 / dz)) : 0, eN1 = ext1 > 0 ? Math.max(1, Math.ceil(ext1 / dz)) : 0;
  for (let k = eN0; k >= 1; k--) { const r = skinRing(spec, 0, N); const z = -ext0 * (k / eN0); g.push(r.pts.map((p) => [p[0], p[1], z])); }
  for (let i = 0; i <= M; i++) g.push(skinRing(spec, i / M, N).pts);
  for (let k = 1; k <= eN1; k++) { const r = skinRing(spec, 1, N); const z = spec.height + ext1 * (k / eN1); g.push(r.pts.map((p) => [p[0], p[1], z])); }
  return g;
}

// ───────────────────────── grid -> mesh ─────────────────────────

/** Signed volume of an indexed triangle mesh (positive when triangles wind counter-clockwise seen from outside). */
export function signedVolume(pos, idx) {
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    v += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  return v / 6;
}

/**
 * A closed ring grid (rows of N points, rows ordered along the sweep) to a watertight mesh with flat fan caps at both ends.
 * Returns { pos: Float32Array, idx: Uint32Array }, wound counter-clockwise from outside (flipped if the first guess was inside out).
 * `caps`: [bottom, top] booleans (an open end is left out, only for meshes that will be closed by another operation).
 */
export function gridToMesh(grid, caps = [true, true]) {
  const R = grid.length, N = grid[0].length;
  const nv = R * N + (caps[0] ? 1 : 0) + (caps[1] ? 1 : 0);
  const pos = new Float32Array(nv * 3);
  let p = 0;
  for (const row of grid) for (const q of row) { pos[p++] = q[0]; pos[p++] = q[1]; pos[p++] = q[2]; }
  const tris = [];
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < N; j++) {
    const j1 = (j + 1) % N, a = i * N + j, b = i * N + j1, c = (i + 1) * N + j1, d = (i + 1) * N + j;
    tris.push(a, b, c, a, c, d);
  }
  let vi = R * N;
  const centre = (row) => { const c = [0, 0, 0]; for (const q of row) { c[0] += q[0]; c[1] += q[1]; c[2] += q[2]; } return c.map((v) => v / row.length); };
  if (caps[0]) { const c = centre(grid[0]); pos[vi * 3] = c[0]; pos[vi * 3 + 1] = c[1]; pos[vi * 3 + 2] = c[2]; for (let j = 0; j < N; j++) tris.push(vi, (j + 1) % N, j); vi++; }
  if (caps[1]) { const c = centre(grid[R - 1]); pos[vi * 3] = c[0]; pos[vi * 3 + 1] = c[1]; pos[vi * 3 + 2] = c[2]; const o = (R - 1) * N; for (let j = 0; j < N; j++) tris.push(vi, o + j, o + ((j + 1) % N)); vi++; }
  let idx = Uint32Array.from(tris);
  if (signedVolume(pos, idx) < 0) { for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x; } }
  return { pos, idx };
}

/** True when every edge is shared by exactly two triangles in opposite directions (a closed, consistently wound surface). */
export function isWatertight(idx) {
  const m = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + (k + 1) % 3];
    const key = a < b ? a * 4294967296 + b : b * 4294967296 + a, dir = a < b ? 1 : -1;
    const e = m.get(key) || (m.set(key, { n: 0, s: 0 }), m.get(key));
    e.n++; e.s += dir;
  }
  for (const e of m.values()) if (e.n !== 2 || e.s !== 0) return false;
  return true;
}

/** Offset every grid vertex by `w` along its inward normal (grid rows are closed rings). Used for hollowing. */
export function offsetGrid(grid, w) {
  const R = grid.length, N = grid[0].length;
  const out = grid.map((row) => row.map((q) => q.slice()));
  for (let i = 0; i < R; i++) {
    const a = grid[Math.max(0, i - 1)], b = grid[Math.min(R - 1, i + 1)], row = grid[i];
    let cx = 0, cy = 0; for (const q of row) { cx += q[0]; cy += q[1]; } cx /= N; cy /= N;
    for (let j = 0; j < N; j++) {
      const jp = (j + N - 1) % N, jn = (j + 1) % N;
      const u = [b[j][0] - a[j][0], b[j][1] - a[j][1], b[j][2] - a[j][2]];
      const v = [row[jn][0] - row[jp][0], row[jn][1] - row[jp][1], row[jn][2] - row[jp][2]];
      let n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
      const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
      if (n[0] * (row[j][0] - cx) + n[1] * (row[j][1] - cy) < 0) n = n.map((x) => -x); // outward
      out[i][j] = [row[j][0] - n[0] * w, row[j][1] - n[1] * w, row[j][2] - n[2] * w];
    }
  }
  return out;
}

// ───────────────────────── ribbon ─────────────────────────

/** Points of a spline through the control points (Catmull-Rom through them, or a clamped uniform cubic B-spline), `n` samples. */
export function samplePath(pts, kind, n) {
  const P = pts;
  const out = [];
  if (P.length < 2) throw new Error('a path needs at least 2 points');
  const get = (i) => P[clamp(i, 0, P.length - 1)];
  const segs = P.length - 1;
  for (let s = 0; s <= n; s++) {
    const u = (s / n) * segs, k = Math.min(segs - 1, Math.floor(u)), f = u - k;
    const f2 = f * f, f3 = f2 * f;
    let q;
    if (kind === 'bspline') {
      const p0 = get(k - 1), p1 = get(k), p2 = get(k + 1), p3 = get(k + 2);
      // uniform cubic B-spline over a clamped (end tripled) control polygon
      const w0 = (1 - 3 * f + 3 * f2 - f3) / 6, w1 = (4 - 6 * f2 + 3 * f3) / 6, w2 = (1 + 3 * f + 3 * f2 - 3 * f3) / 6, w3 = f3 / 6;
      q = [0, 1, 2].map((a) => w0 * p0[a] + w1 * p1[a] + w2 * p2[a] + w3 * p3[a]);
    } else {
      const p0 = get(k - 1), p1 = get(k), p2 = get(k + 1), p3 = get(k + 2);
      q = [0, 1, 2].map((a) => 0.5 * ((2 * p1[a]) + (-p0[a] + p2[a]) * f + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * f2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * f3));
    }
    out.push(q);
  }
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const addv = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

/** Rotation-minimising frames (double reflection) along a polyline: [{p, T, N, B, s}] with s the arc-length fraction. */
export function pathFrames(P) {
  const n = P.length;
  const T = P.map((p, i) => norm(sub(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)])));
  let up = [0, 0, 1]; if (Math.abs(dot(T[0], up)) > 0.95) up = [1, 0, 0];
  let N0 = norm(sub(up, scl(T[0], dot(up, T[0]))));
  const F = [{ p: P[0], T: T[0], N: N0, B: cross(T[0], N0) }];
  const len = [0];
  for (let i = 1; i < n; i++) {
    const v1 = sub(P[i], P[i - 1]), c1 = dot(v1, v1) || 1e-12;
    len.push(len[i - 1] + Math.sqrt(c1));
    const rL = sub(F[i - 1].N, scl(v1, 2 / c1 * dot(v1, F[i - 1].N)));
    const tL = sub(F[i - 1].T, scl(v1, 2 / c1 * dot(v1, F[i - 1].T)));
    const v2 = sub(T[i], tL), c2 = dot(v2, v2) || 1e-12;
    const Ni = norm(sub(rL, scl(v2, 2 / c2 * dot(v2, rL))));
    F.push({ p: P[i], T: T[i], N: Ni, B: cross(T[i], Ni) });
  }
  const total = len[n - 1] || 1;
  F.forEach((f, i) => { f.s = len[i] / total; f.len = len[i]; });
  F.total = total;
  return F;
}

/** Smallest radius of curvature of a polyline (mm), Infinity for a straight one. */
export function minCurvatureRadius(P) {
  let min = Infinity;
  for (let i = 1; i < P.length - 1; i++) {
    const a = sub(P[i], P[i - 1]), b = sub(P[i + 1], P[i]);
    const la = Math.hypot(...a), lb = Math.hypot(...b); if (la < 1e-9 || lb < 1e-9) continue;
    const cs = clamp(dot(a, b) / (la * lb), -1, 1), ang = Math.acos(cs);
    if (ang < 1e-6) continue;
    const r = ((la + lb) / 2) / ang; if (r < min) min = r;
  }
  return min;
}

/**
 * Ribbon grid: rows of N profile points swept along the path. spec: { pts, kind, fn: { width(s), height(s), twist(s), offset(s) },
 * exp (profile superellipse exponent), taperEnds (0..1 fraction of the length over which the ends round off) }.
 */
export function ribbonGrid(spec, N, M) {
  const dense = samplePath(spec.pts, spec.kind, Math.max(M * 3, 90));
  // resample to uniform arc length
  const cum = [0]; for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(...sub(dense[i], dense[i - 1])));
  const L = cum[cum.length - 1]; if (L < 1e-6) throw new Error('the path has no length');
  const P = []; let k = 0;
  for (let i = 0; i <= M; i++) {
    const d = (i / M) * L; while (k < cum.length - 2 && cum[k + 1] < d) k++;
    const f = (d - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]); P.push(addv(dense[k], sub(dense[k + 1], dense[k]), f));
  }
  const F = pathFrames(P);
  const e = Math.max(1, spec.exp || 2), g = spec.fn;
  const grid = [], pw = 2 / e;
  let wMax = 0, fold = 0, foldAt = 0;
  for (let i = 0; i <= M; i++) {
    const fr = F[i], s = fr.s;
    const w = Math.max(0.2, g.width(s)), h = Math.max(0.2, g.height(s)), tw = (g.twist(s) || 0) * D2R, off = g.offset(s) || 0;
    wMax = Math.max(wMax, w);
    const ct = Math.cos(tw), st = Math.sin(tw);
    const Bt = addv(scl(fr.B, ct), fr.N, st), Nt = addv(scl(fr.N, ct), fr.B, -st);
    if (i > 0 && i < M) { // a profile folds over itself where the path bends more tightly than the half-width in the bend direction
      const dl = F[i + 1].len - F[i - 1].len, kap = scl(sub(F[i + 1].T, F[i - 1].T), 1 / Math.max(dl, 1e-9));
      const risk = Math.max(Math.abs(dot(kap, Bt)) * (w / 2 + Math.abs(off)), Math.abs(dot(kap, Nt)) * (h / 2));
      if (risk > fold) { fold = risk; foldAt = s; }
    }
    const row = [];
    for (let j = 0; j < N; j++) {
      const a = (TAU * j) / N, u = (w / 2) * sgnpow(Math.cos(a), pw) + off, v = (h / 2) * sgnpow(Math.sin(a), pw);
      row.push(addv(addv(fr.p, Bt, u), Nt, v));
    }
    grid.push(row);
  }
  return { grid, length: L, minRadius: minCurvatureRadius(P), wMax, fold, foldAt, frames: F };
}

// ───────────────────────── blend (signed distance) ─────────────────────────

const smin = (a, b, k) => { if (k <= 1e-9) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * h * k / 6; };
const smax = (a, b, k) => -smin(-a, -b, k);

/** Signed distance of one primitive (negative inside), world point p. */
export function primSdf(pr, x, y, z) {
  if (pr.t === 'sphere') return Math.hypot(x - pr.c[0], y - pr.c[1], z - pr.c[2]) - pr.r;
  if (pr.t === 'capsule') {
    const ax = pr.a[0], ay = pr.a[1], az = pr.a[2], bx = pr.b[0] - ax, by = pr.b[1] - ay, bz = pr.b[2] - az;
    const px = x - ax, py = y - ay, pz = z - az, bb = bx * bx + by * by + bz * bz;
    const h = bb > 1e-12 ? clamp((px * bx + py * by + pz * bz) / bb, 0, 1) : 0;
    return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - pr.r;
  }
  // rounded box, optional rotation about Z
  let px = x - pr.c[0], py = y - pr.c[1];
  const pz = z - pr.c[2];
  if (pr.rotZ) { const a = -pr.rotZ * D2R, c = Math.cos(a), s = Math.sin(a); const nx = px * c - py * s; py = px * s + py * c; px = nx; }
  const r = Math.min(pr.r || 0, Math.min(...pr.size) / 2 - 1e-6);
  const qx = Math.abs(px) - pr.size[0] / 2 + r, qy = Math.abs(py) - pr.size[1] / 2 + r, qz = Math.abs(pz) - pr.size[2] / 2 + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/** The scene SDF: smooth union of the 'add' primitives with radius k, then smooth subtraction of the 'sub' ones. */
export function blendSdf(prims, k) {
  const add = prims.filter((p) => p.mode !== 'sub'), cut = prims.filter((p) => p.mode === 'sub');
  return (x, y, z) => {
    let d = Infinity;
    for (const p of add) d = smin(d, primSdf(p, x, y, z), k);
    for (const p of cut) d = smax(d, -primSdf(p, x, y, z), k * 0.5);
    return d;
  };
}

export function primBounds(pr) {
  if (pr.t === 'sphere') return { min: pr.c.map((v) => v - pr.r), max: pr.c.map((v) => v + pr.r) };
  if (pr.t === 'capsule') return { min: [0, 1, 2].map((i) => Math.min(pr.a[i], pr.b[i]) - pr.r), max: [0, 1, 2].map((i) => Math.max(pr.a[i], pr.b[i]) + pr.r) };
  const d = Math.hypot(pr.size[0], pr.size[1]) / 2;
  return { min: [pr.c[0] - d, pr.c[1] - d, pr.c[2] - pr.size[2] / 2], max: [pr.c[0] + d, pr.c[1] + d, pr.c[2] + pr.size[2] / 2] };
}
export function blendBounds(prims, k) {
  const add = prims.filter((p) => p.mode !== 'sub');
  if (!add.length) throw new Error('a blend needs at least one added primitive');
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of add) { const b = primBounds(p); for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], b.min[i]); mx[i] = Math.max(mx[i], b.max[i]); } }
  const m = k * 0.2 + 1;
  return { min: mn.map((v) => v - m), max: mx.map((v) => v + m) };
}

// ───────────────────────── warp ─────────────────────────

/** Seeded, deterministic value noise in [-1, 1] (smooth, 3D). */
export function noise3(seed) {
  const h = (ix, iy, iz) => {
    let n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177); n ^= n >>> 16;
    return ((n >>> 0) / 4294967295) * 2 - 1;
  };
  const sm = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = sm(x - ix), fy = sm(y - iy), fz = sm(z - iz);
    let v = 0;
    for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++)
      v += h(ix + dx, iy + dy, iz + dz) * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
    return v;
  };
}
export function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * A vertex deformer for Manifold.warp. p: { mode, axis:0|1|2, amount, wavelength, lobes, phase, scale, seed, lo, hi, c:[x,y,z] }.
 * twist: total degrees end to end; taper: scale at the far end; bend: total arc degrees toward the +bendAxis; wave: radial ripple of
 * amplitude `amount` mm along the axis (period `wavelength`, `lobes` ripples around); noise: seeded displacement of `amount` mm, feature size `scale` mm.
 */
export function warpFn(p) {
  const a = p.axis, [u, v] = [0, 1, 2].filter((i) => i !== a), L = Math.max(1e-6, p.hi - p.lo), c = p.c;
  if (p.mode === 'twist') return (q) => {
    const t = (q[a] - p.lo) / L, ang = p.amount * t * D2R, cs = Math.cos(ang), sn = Math.sin(ang), x = q[u] - c[u], y = q[v] - c[v];
    q[u] = c[u] + x * cs - y * sn; q[v] = c[v] + x * sn + y * cs;
  };
  if (p.mode === 'taper') return (q) => { const s = 1 + (p.amount - 1) * ((q[a] - p.lo) / L); q[u] = c[u] + (q[u] - c[u]) * s; q[v] = c[v] + (q[v] - c[v]) * s; };
  if (p.mode === 'bend') {
    const b = p.bendAxis, th0 = p.amount * D2R;
    if (Math.abs(th0) < 1e-6) return () => {};
    const Rr = L / th0;
    return (q) => { const s = q[a] - p.lo, w = q[b] - c[b], th = s / Rr; q[a] = p.lo + (Rr - w) * Math.sin(th); q[b] = c[b] + Rr - (Rr - w) * Math.cos(th); };
  }
  if (p.mode === 'wave') return (q) => {
    const x = q[u] - c[u], y = q[v] - c[v], r = Math.hypot(x, y); if (r < 1e-9) return;
    const ang = Math.atan2(y, x), ph = (p.phase || 0) * D2R;
    const d = p.amount * Math.sin(TAU * (q[a] - p.lo) / Math.max(1e-6, p.wavelength) + ph) * (p.lobes > 0 ? Math.cos(p.lobes * ang) : 1);
    q[u] = c[u] + x * (1 + d / r); q[v] = c[v] + y * (1 + d / r);
  };
  if (p.mode === 'noise') {
    const nz = noise3(p.seed | 0), s = Math.max(0.5, p.scale || 10);
    return (q) => {
      const x = q[u] - c[u], y = q[v] - c[v], r = Math.hypot(x, y); if (r < 1e-9) return;
      const d = p.amount * nz(q[0] / s, q[1] / s, q[2] / s);
      q[u] = c[u] + x * (1 + d / r); q[v] = c[v] + y * (1 + d / r);
    };
  }
  throw new Error('unknown warp mode ' + p.mode);
}

// ───────────────────────── printability estimates ─────────────────────────

/** Overhang estimate of a mesh printed with +Z up: the share of surface area leaning out more than `limitDeg` from vertical, and the worst angle. */
export function overhangEstimate(pos, idx, limitDeg = 45) {
  let total = 0, bad = 0, worst = 0; const zmin = minZ(pos);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const n = cross(e1, e2), area = Math.hypot(...n) / 2; if (area < 1e-12) continue;
    const nz = n[2] / (2 * area);
    if (nz >= 0) { total += area; continue; }
    const zc = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    total += area;
    if (zc - zmin < 0.05 && nz < -0.99) continue; // the flat bottom that sits on the bed is not an overhang
    const ang = Math.acos(clamp(-nz, 0, 1)) / D2R; // 0 = facing straight down; angle from vertical wall = 90 - ang
    const fromVertical = 90 - ang;
    if (fromVertical > worst) worst = fromVertical;
    if (fromVertical > limitDeg) bad += area;
  }
  return { share: total ? bad / total : 0, worst_deg: worst, area_mm2: total };
}
function minZ(pos) { let m = Infinity; for (let i = 2; i < pos.length; i += 3) if (pos[i] < m) m = pos[i]; return m; }
