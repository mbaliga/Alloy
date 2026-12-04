// Voxel core: the generalized symmetric eigenproblem K x = lambda M x for the modal analysis (A6c), by LOBPCG (Knyazev 2001: locally
// optimal block preconditioned conjugate gradient) with a Jacobi preconditioner, M a diagonal (lumped) mass. K is only ever applied, never
// assembled, so the operator is the matrix-free elastic operator of elastic.js on the CPU or the WebGPU `apply` of gpu-elastic.js.
//
// One algorithm, two drivers. `lobpcgSteps` is a generator: it yields { apply: x } when it needs K x (the driver answers with the vector through
// .next(y)) and { progress } between iterations. `runLobpcgSync` answers with a synchronous operator (tests, the validation harness);
// `runLobpcgAsync` awaits an asynchronous one (the GPU readback) and yields to the event loop so a Worker can see a cancel message.
// Pure typed arrays, no DOM and no imports, like the rest of the core. The units are the caller's (mm, tonne, N, MPa: lambda is 1/s^2).

/** Eigen decomposition of a symmetric n x n matrix (cyclic Jacobi). Returns { values ascending, vectors } with vectors[k] the k-th eigenvector (Float64Array n). */
export function denseSymEig(M, n) {
  const A = Float64Array.from(M), V = new Float64Array(n * n); for (let i = 0; i < n; i++) V[i * n + i] = 1;
  for (let sweep = 0; sweep < 80; sweep++) {
    let off = 0, dg = 0; for (let i = 0; i < n; i++) { dg += A[i * n + i] ** 2; for (let j = i + 1; j < n; j++) off += A[i * n + j] ** 2; }
    if (off <= 1e-30 * Math.max(dg, 1e-300) || off < 1e-300) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      const apq = A[p * n + q]; if (Math.abs(apq) < 1e-300) continue;
      const th = (A[q * n + q] - A[p * n + p]) / (2 * apq), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const kp = A[k * n + p], kq = A[k * n + q]; A[k * n + p] = c * kp - s * kq; A[k * n + q] = s * kp + c * kq; }
      for (let k = 0; k < n; k++) { const pk = A[p * n + k], qk = A[q * n + k]; A[p * n + k] = c * pk - s * qk; A[q * n + k] = s * pk + c * qk; }
      for (let k = 0; k < n; k++) { const kp = V[k * n + p], kq = V[k * n + q]; V[k * n + p] = c * kp - s * kq; V[k * n + q] = s * kp + c * kq; }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[a * n + a] - A[b * n + b]);
  return { values: Float64Array.from(order, (i) => A[i * n + i]), vectors: order.map((i) => { const v = new Float64Array(n); for (let k = 0; k < n; k++) v[k] = V[k * n + i]; return v; }) };
}

/** A small deterministic generator (mulberry32) in [0, 1). */
export function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const dotM = (a, b, m, n) => { let s = 0; for (let i = 0; i < n; i++) s += m[i] * a[i] * b[i]; return s; };

/**
 * LOBPCG for the lowest `nev` eigenpairs of K x = lambda M x.
 *   n       length of a vector
 *   mass    Float64Array of the diagonal of M (positive where inv > 0)
 *   inv     Float64Array, the Jacobi preconditioner 1 / diag(K); 0 marks a held dof (vectors stay exactly 0 there)
 *   nev     number of eigenpairs wanted; `block` (default nev + 2, at most) vectors are iterated, the extra ones only help convergence
 *   tol     relative residual: |K x - lambda M x|_{M^-1} / max(lambda, 1e-3 lambda_nev); a free-free model has rigid-body modes with lambda ~ 0, so the floor keeps
 *           them from needing an impossible relative accuracy; they are then zero to the same absolute level (reported by the caller against the first elastic mode)
 *   X0      optional starting vectors (array of Float64Array); the default is a seeded random block
 *   stall       optional: also stop when every wanted Ritz value changed by less than this (relative) over the last `window` iterations
 *   applyLocal  optional synchronous K x: when given the generator calls it itself instead of yielding { apply } (the coarse levels of a multilevel start)
 * Returns { values, vectors, all, iters, converged, residuals } (values ascending, vectors M-orthonormal: x^T M x = 1; `all` is the whole block, a starting block for a finer grid).
 */
export function* lobpcgSteps({ n, mass, inv, nev, block, tol = 1e-5, stall = 0, window = 5, maxIter = 600, X0 = null, seed = 12345, applyLocal = null }) {
  const m = Math.min(Math.max(nev, block || nev + 2), n);
  const rnd = mulberry32(seed), zero = () => new Float64Array(n);
  const held = (i) => inv[i] === 0;
  const orth = (cols, acols, upto) => {
    // M-orthonormalise the columns from `upto` on against the ones before them (the first `upto` are orthonormal already and are kept as they are) and
    // against each other (modified Gram-Schmidt, twice), carrying K s along; drops dependent columns. Returns the indices kept.
    const keep = []; for (let j = 0; j < upto && j < cols.length; j++) keep.push(j);
    for (let j = upto; j < cols.length; j++) {
      const s = cols[j], as = acols[j]; const nrm0 = Math.sqrt(dotM(s, s, mass, n)); if (!(nrm0 > 0)) continue;
      let nr = nrm0;
      for (let pass = 0; pass < 2; pass++) { // a second pass only when the first removed most of the vector ("twice is enough", Kahan and Parlett)
        for (const k of keep) { const c = dotM(cols[k], s, mass, n); if (c !== 0) for (let i = 0; i < n; i++) { s[i] -= c * cols[k][i]; as[i] -= c * acols[k][i]; } }
        const nn1 = Math.sqrt(dotM(s, s, mass, n)); if (nn1 > 0.7 * nr) { nr = nn1; break; } nr = nn1;
      }
      const nrm = Math.sqrt(dotM(s, s, mass, n)); if (!(nrm > 1e-8 * nrm0)) continue;
      const f = 1 / nrm; for (let i = 0; i < n; i++) { s[i] *= f; as[i] *= f; }
      keep.push(j);
    }
    return keep;
  };
  let X = [], AX = [];
  for (let j = 0; j < m; j++) {
    const x = zero(); if (X0 && X0[j]) x.set(X0[j]); else for (let i = 0; i < n; i++) x[i] = held(i) ? 0 : 2 * rnd() - 1;
    for (let i = 0; i < n; i++) if (held(i)) x[i] = 0;
    X.push(x);
  }
  for (let j = 0; j < m; j++) AX.push(Float64Array.from(applyLocal ? applyLocal(X[j]) : yield { apply: X[j] }));
  {
    const keep = orth(X, AX, 0); X = keep.map((j) => X[j]); AX = keep.map((j) => AX[j]);
    if (X.length < nev) throw new Error('the starting block lost rank: the model has fewer free dofs than modes asked for');
  }
  const rotate = (cols, C, k0, k1, mm) => { // new columns j = sum_i cols[i] C[j][i] for j < mm, over i in [k0, k1)
    const out = []; for (let j = 0; j < mm; j++) { const v = zero(), c = C[j]; for (let i = k0; i < k1; i++) { const w = c[i]; if (w === 0) continue; const s = cols[i]; for (let q = 0; q < n; q++) v[q] += w * s[q]; } out.push(v); }
    return out;
  };
  // Rayleigh-Ritz on the starting block
  const small = (S, AS) => { const k = S.length, G = new Float64Array(k * k); for (let a = 0; a < k; a++) for (let b = a; b < k; b++) { let s = 0; const x = S[a], y = AS[b]; for (let i = 0; i < n; i++) s += x[i] * y[i]; G[a * k + b] = s; G[b * k + a] = s; } for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) { const v = 0.5 * (G[a * k + b] + G[b * k + a]); G[a * k + b] = v; G[b * k + a] = v; } return denseSymEig(G, k); };
  let theta, P = [], AP = [];
  { const e = small(X, AX), mm = Math.min(m, X.length); const Xn = rotate(X, e.vectors, 0, X.length, mm), AXn = rotate(AX, e.vectors, 0, X.length, mm); X = Xn; AX = AXn; theta = Array.from(e.values.slice(0, mm)); }
  let converged = false, it = 0, residuals = []; const hist = [];
  while (it < maxIter) {
    // residuals R_j = A x_j - theta_j M x_j and the active set
    const mm = X.length, R = [], act = []; const lamRef = Math.max(theta[Math.min(nev, mm) - 1], 1e-300);
    for (let j = 0; j < mm; j++) {
      const r = zero(); let s = 0; for (let i = 0; i < n; i++) { if (held(i)) continue; const v = AX[j][i] - theta[j] * mass[i] * X[j][i]; r[i] = v; s += v * v / mass[i]; }
      residuals[j] = Math.sqrt(s) / Math.max(Math.abs(theta[j]), 1e-3 * lamRef); R.push(r);
      if (residuals[j] > tol) act.push(j);
    }
    if (residuals.slice(0, nev).every((v) => v <= tol)) { converged = true; break; }
    // the eigenvalues have stopped moving: the change over the last `window` iterations is below `stall` (relative, with a floor for a null space) for every wanted pair.
    // The Ritz values fall monotonically and the error of a Ritz value is second order in the error of its vector, so a steady creep of 1e-6 over 5 iterations leaves a
    // remaining error of about 1e-4 at the slowest rates met here; the smooth error that keeps the residual above `tol` for hundreds of iterations on a slender beam is ignored by it.
    hist.push(theta.slice(0, nev));
    if (stall > 0 && hist.length > window) { const old = hist[hist.length - 1 - window], fl = 1e-3 * Math.max(theta[nev - 1], 1e-300); if (old.every((o, j) => Math.abs(o - hist[hist.length - 1][j]) <= stall * Math.max(Math.abs(theta[j]), fl))) { converged = true; break; } }
    yield { progress: { iter: it, residual: Math.max(...residuals.slice(0, nev)), theta: theta.slice(0, nev) } };
    // preconditioned residuals of the active vectors, then Rayleigh-Ritz on [X, W, P]
    const W = [], AW = [];
    for (const j of act) { const w = zero(); for (let i = 0; i < n; i++) w[i] = R[j][i] * inv[i]; W.push(w); AW.push(Float64Array.from(applyLocal ? applyLocal(w) : yield { apply: w })); }
    const S = [...X, ...W, ...P], AS = [...AX, ...AW, ...AP];
    // orthonormalise (X is already M-orthonormal, so only W and P change; the same operations are applied to A s)
    const keep = orth(S, AS, mm), S2 = keep.map((j) => S[j]), AS2 = keep.map((j) => AS[j]);
    const kx = keep.filter((j) => j < mm).length, e = small(S2, AS2), mNew = Math.min(mm, S2.length);
    theta = Array.from(e.values.slice(0, mNew));
    const Xn = rotate(S2, e.vectors, 0, S2.length, mNew), AXn = rotate(AS2, e.vectors, 0, S2.length, mNew);
    // P: the part of the new vectors that came from W and P (the old X part removed)
    P = rotate(S2, e.vectors, kx, S2.length, mNew); AP = rotate(AS2, e.vectors, kx, S2.length, mNew);
    X = Xn; AX = AXn; it++;
    if (X.length < nev) throw new Error('LOBPCG lost rank before convergence');
  }
  const outN = Math.min(nev, X.length);
  return { values: Float64Array.from(theta.slice(0, outN)), vectors: X.slice(0, outN), all: X, iters: it, converged, residuals: residuals.slice(0, outN) };
}

/** Drive the generator with a synchronous operator applyK(x) -> y. `onStep` receives the progress objects. */
export function runLobpcgSync(gen, applyK, onStep) {
  let s = gen.next();
  while (!s.done) { if (s.value.apply) s = gen.next(applyK(s.value.apply)); else { if (onStep) onStep(s.value.progress); s = gen.next(); } }
  return s.value;
}

/** Drive the generator with an asynchronous operator; checks `signal` every iteration and lets the event loop run about every 40 ms (a Worker then sees cancel messages). */
export async function runLobpcgAsync(gen, applyK, { onStep, signal } = {}) {
  let s = gen.next(), t = Date.now();
  while (!s.done) {
    if (signal && signal.aborted) throw new Error('cancelled');
    if (s.value.apply) s = gen.next(await applyK(s.value.apply));
    else { if (onStep) onStep(s.value.progress); if (Date.now() - t > 40) { await new Promise((r) => setTimeout(r, 0)); t = Date.now(); } s = gen.next(); }
  }
  return s.value;
}
