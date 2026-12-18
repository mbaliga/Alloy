// Dense Cholesky of A = J W^-1 J^T, taking rows in the order given.
// A row whose pivot is at most PIVOT_REL times the largest diagonal entry depends on the rows
// accepted before it: it is skipped, and the vector l = L^-1 a is kept so the caller can find
// which earlier rows it leans on.

export const PIVOT_REL = 1e-10;

// rows: [{ cols: Int32Array (local unknowns), vals: Float64Array }], n local unknowns,
// winv: Float64Array(n) inverse weights. Returns a factorisation object.
export function factorInOrder(rows, n, winv) {
  const m = rows.length;
  const A = new Float64Array(m * m);
  // Column lists: for each unknown, the rows that touch it.
  const colRow = [];
  const colVal = [];
  for (let u = 0; u < n; u++) { colRow.push([]); colVal.push([]); }
  for (let i = 0; i < m; i++) {
    const { cols, vals } = rows[i];
    for (let t = 0; t < cols.length; t++) {
      if (vals[t] !== 0) { colRow[cols[t]].push(i); colVal[cols[t]].push(vals[t]); }
    }
  }
  for (let u = 0; u < n; u++) {
    const R = colRow[u];
    const V = colVal[u];
    const w = winv[u];
    for (let p = 0; p < R.length; p++) {
      const wv = w * V[p];
      const base = R[p] * m;
      for (let q = 0; q < R.length; q++) A[base + R[q]] += wv * V[q];
    }
  }
  let maxDiag = 0;
  for (let i = 0; i < m; i++) maxDiag = Math.max(maxDiag, A[i * m + i]);
  const tol = PIVOT_REL * maxDiag;

  const acc = []; // accepted row indices, in order
  const L = new Float64Array(m * m); // row k of L (k = accepted position), stride m
  const env = []; // env[k]: first nonzero column of L's row k (its envelope)
  const dependents = []; // { row, l: Float64Array over the accepted rows before it }
  const work = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const k = acc.length;
    // Envelope: entries of l before the first accepted row that shares an unknown are zero.
    let first = k;
    for (let p = 0; p < k; p++) if (A[i * m + acc[p]] !== 0) { first = p; break; }
    let ss = 0;
    for (let p = 0; p < first; p++) work[p] = 0;
    for (let p = first; p < k; p++) {
      let s = A[i * m + acc[p]];
      const Lp = p * m;
      for (let q = Math.max(first, env[p]); q < p; q++) s -= L[Lp + q] * work[q];
      const v = s / L[Lp + p];
      work[p] = v;
      ss += v * v;
    }
    const d = A[i * m + i] - ss;
    if (!(d > tol) || maxDiag === 0) {
      dependents.push({ row: i, l: work.slice(0, k) });
    } else {
      const base = k * m;
      for (let q = first; q < k; q++) L[base + q] = work[q];
      L[base + k] = Math.sqrt(d);
      env.push(Math.min(first, k));
      acc.push(i);
    }
  }
  return { m, n, rows, acc, L, env, dependents, winv };
}

// Solves (L L^T) y = b over the accepted rows; b indexed by accepted position.
export function solveFactored(F, b) {
  const k = F.acc.length;
  const { L, m } = F;
  const z = new Float64Array(k);
  const { env } = F;
  for (let p = 0; p < k; p++) {
    let s = b[p];
    for (let q = env[p]; q < p; q++) s -= L[p * m + q] * z[q];
    z[p] = s / L[p * m + p];
  }
  // Back substitution by columns, so the envelope of each row bounds the work.
  for (let p = k - 1; p >= 0; p--) {
    z[p] /= L[p * m + p];
    const zp = z[p];
    for (let q = env[p]; q < p; q++) z[q] -= L[p * m + q] * zp;
  }
  return z;
}

// Coefficients c over the first k accepted rows with L_k^T c = l: the dependent row is
// approximately the sum of c[p] times accepted row p (in the W^-1 metric).
export function backCoefficients(F, l) {
  const k = l.length;
  const { L, m } = F;
  const { env } = F;
  const c = Float64Array.from(l);
  for (let p = k - 1; p >= 0; p--) {
    c[p] /= L[p * m + p];
    const cp = c[p];
    for (let q = env[p]; q < p; q++) c[q] -= L[p * m + q] * cp;
  }
  return c;
}

// L^-1 v for a vector v over the accepted rows, starting at the first nonzero.
export function forward(F, v) {
  const k = F.acc.length;
  const { L, m } = F;
  const z = new Float64Array(k);
  let start = 0;
  while (start < k && v[start] === 0) start++;
  for (let p = start; p < k; p++) {
    let s = v[p];
    for (let q = Math.max(start, F.env[p]); q < p; q++) s -= L[p * m + q] * z[q];
    z[p] = s / L[p * m + p];
  }
  return z;
}
