// Heat usage profile: how a device is used over time (docs/EXTENSIONS_SPEC.md, "Use profile"). One source of truth for the app (validation,
// words, ops) and the two heat packages (the lumped transient). Pure functions, no imports: tools/bundle-ext.mjs concatenates this file into the
// Heat and Heat 3D package bundles (it strips `export `), and src/analysis/conditions.js imports it.
//
//   use = null                                  continuous: today's behaviour, power_W all the time
//   use = { mode: 'continuous' }                the same, said out loud (a heat source can override a global cycle with it)
//   use = { mode: 'cycle', on_s, off_s }        on for on_s, then off for off_s, repeating; starts ON from cold (30 s every 30 min = on 30, off 1770)
//   use = { mode: 'once', on_s }                one burst of on_s from cold, then cooling
//   `assumed: true` marks a preset the user did not choose (shown ASSUMED until a person edits it). power_W stays the power WHILE ON.
//
// The transient is a lumped linear chain of up to three nodes, hottest first: the parts that carry the heat, the board (and the air inside), the shell:
//   C_k dT_k/dt = q_k(t) - G_k (T_k - T_k+1)  - G_k-1 (T_k - T_k-1)         (the last node loses G_last (T - Ta) to the room)
// calibrated from a steady solution: G_k = (heat that passes it) / (T_k - T_k+1) from the steady temperatures, C = sum(mass x cp). A constant input has the exact
// solution x(t) = xinf + exp(A t)(x0 - xinf) (A is similar to a symmetric matrix: real negative eigenvalues), so a piecewise-constant power (the square wave) is
// propagated EXACTLY segment by segment: no time-step error. The parts get their own node because a small hot part heats in seconds while the board takes minutes.

export const USE_LIMITS = { on_min_s: 0.1, on_max_s: 7 * 86400, period_max_s: 7 * 86400 };
export const USE_MODES = ['continuous', 'cycle', 'once'];
/** The presets of the Use control. `use: null` is "Always on". */
export const USE_PRESETS = [
  { id: 'always', label: 'Always on', use: null },
  { id: 'onoff', label: 'On and off (10 min on, 20 min off)', use: { mode: 'cycle', on_s: 600, off_s: 1200 } },
  { id: 'nowthen', label: 'Now and then (30 s every 30 min)', use: { mode: 'cycle', on_s: 30, off_s: 1770 } },
  { id: 'burst', label: 'One burst (10 min)', use: { mode: 'once', on_s: 600 } },
];

/** Throws a message that says what is wrong. `use` may be null/undefined (continuous). */
export function validateUse(u, what = 'use') {
  if (u == null) return u;
  if (typeof u !== 'object' || Array.isArray(u)) throw new Error(`${what} must be an object or null`);
  if (!USE_MODES.includes(u.mode)) throw new Error(`${what}: mode must be continuous, cycle or once`);
  const L = USE_LIMITS, n = (v, w, lo, hi) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`${what}: ${w} must be a number from ${lo} to ${hi} seconds`); };
  if (u.mode === 'cycle') {
    n(u.on_s, 'on_s (time on)', L.on_min_s, L.on_max_s);
    n(u.off_s, 'off_s (time off)', 0, L.period_max_s);
    if (u.on_s + u.off_s > L.period_max_s) throw new Error(`${what}: one on and off period must be at most 7 days`);
  } else if (u.mode === 'once') n(u.on_s, 'on_s (length of the run)', L.on_min_s, L.on_max_s);
  if (u.assumed !== undefined && typeof u.assumed !== 'boolean') throw new Error(`${what}: assumed must be true or false`);
  return u;
}

/** A use reduced to what the physics needs: null (continuous, also a cycle with no off time) or { mode, on_s, off_s }. */
export function normUse(u) {
  if (u == null || u.mode === 'continuous') return null;
  if (u.mode === 'cycle') return u.off_s > 0 ? { mode: 'cycle', on_s: u.on_s, off_s: u.off_s } : null;
  if (u.mode === 'once') return { mode: 'once', on_s: u.on_s };
  return null;
}
/** The use that applies to one heat source: its own when it has one, else the global one. */
export const useOfHeat = (cond, h) => (h && h.use != null ? h.use : cond && cond.use != null ? cond.use : null);
/** Does anything in the conditions run other than continuously? */
export const hasUse = (cond) => !!cond && ((cond.heat || []).some((h) => normUse(useOfHeat(cond, h)) !== null));

const useR1 = (v) => String(+v.toFixed(1));
/** 30 -> "30 s", 600 -> "10 min", 5400 -> "1.5 h", 172800 -> "2 days". */
export function fmtDur(s) {
  const a = Math.abs(s);
  if (a < 90 && a !== 60) return `${+s.toFixed(a < 10 ? 1 : 0)} s`;
  if (a < 5400) return `${useR1(s / 60)} min`;
  if (a < 2 * 86400) return `${useR1(s / 3600)} h`;
  return `${useR1(s / 86400)} days`;
}
/** The profile in words: "10 min on, 20 min off, repeating" / "30 s every 30 min" / "a single 10 min run" / "continuous". */
export function useWords(u) {
  const n = normUse(u);
  if (!n) return 'continuous';
  if (n.mode === 'once') return `a single ${fmtDur(n.on_s)} run`;
  if (n.on_s < n.off_s / 4) return `${fmtDur(n.on_s)} every ${fmtDur(n.on_s + n.off_s)}`; // a short burst now and then reads as "30 s every 30 min"
  return `${fmtDur(n.on_s)} on, ${fmtDur(n.off_s)} off, repeating`;
}
/** Fraction of the time a source is on in the long run: continuous 1, cycle on/(on+off), once 1 (no long-run average; the field is the bound). */
export const dutyOf = (u) => { const n = normUse(u); return n && n.mode === 'cycle' ? n.on_s / (n.on_s + n.off_s) : 1; };

// ───────── the lumped chain ─────────
const useSolveSmall = (A, b) => { // Gaussian elimination, n <= 3
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  const x = new Array(n); for (let r = n - 1; r >= 0; r--) { let v = M[r][n]; for (let k = r + 1; k < n; k++) v -= M[r][k] * x[k]; x[r] = v / M[r][r]; }
  return x;
};
const useJacobi = (S) => { // eigenvalues and eigenvectors (columns of V) of a small symmetric matrix
  const n = S.length, A = S.map((r) => r.slice()), V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
    if (off < 1e-30 * (A.reduce((a, r, i) => a + r[i] * r[i], 0) || 1)) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(A[p][q]) < 1e-300) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), sn = t * c;
      for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - sn * b; A[k][q] = sn * a + c * b; }
      for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - sn * b; A[q][k] = sn * a + c * b; }
      for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - sn * b; V[k][q] = sn * a + c * b; }
    }
  }
  return { lam: A.map((r, i) => r[i]), V };
};
/** The chain of a calibration: Laplacian, eigen-decomposition (A = -C^-1 L), time constants. par = { C: [..], G: [..] }, G[k] joins node k to k+1, the last G joins the last node to the room. */
function useChain(par) {
  const n = par.C.length, G = par.G, L = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let k = 0; k < n; k++) { L[k][k] += G[k]; if (k < n - 1) { L[k + 1][k + 1] += G[k]; L[k][k + 1] -= G[k]; L[k + 1][k] -= G[k]; } }
  const sc = par.C.map((c) => Math.sqrt(c)), S = L.map((r, i) => r.map((v, j) => v / (sc[i] * sc[j]))), { lam, V } = useJacobi(S);
  return { n, L, sc, lam, V, tauSlow: 1 / Math.min(...lam), tauFast: 1 / Math.max(...lam) };
}
/** Steady rise of every node (K) for the heat q[k] (W) put into each node. */
export const chainSteady = (par, q) => useSolveSmall(useChain(par).L, q);
// x(t) = xinf + exp(A t)(x0 - xinf) with exp(A t) = C^-1/2 V exp(-lam t) V^T C^1/2; every exponent is <= 0, so a stiff chain cannot overflow
const useStep = (E, x0, xinf, t) => {
  const { n, sc, lam, V } = E, w = x0.map((v, i) => (v - xinf[i]) * sc[i]), y = new Array(n).fill(0), out = new Array(n);
  for (let k = 0; k < n; k++) { let a = 0; for (let i = 0; i < n; i++) a += V[i][k] * w[i]; y[k] = a * Math.exp(-lam[k] * t); }
  for (let i = 0; i < n; i++) { let a = 0; for (let k = 0; k < n; k++) a += V[i][k] * y[k]; out[i] = xinf[i] + a / sc[i]; }
  return out;
};
const USE_EPS_T = 1e-7; // switch times are good to 100 ns
const useMmul = (a, b) => a.map((r) => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
const useMpow = (m, k) => { let r = m.map((row, i) => row.map((_, j) => (i === j ? 1 : 0))), b = m; while (k > 0) { if (k & 1) r = useMmul(r, b); b = useMmul(b, b); k = Math.floor(k / 2); } return r; };
// exp(A t) as a matrix: column j is the response to a unit deviation of node j
const usePhi = (E, t) => { const cols = E.L.map((_, j) => useStep(E, E.L.map((__, i) => (i === j ? 1 : 0)), E.L.map(() => 0), t)); return E.L.map((_, i) => cols.map((c) => c[i])); };

/**
 * Lumped transient of a periodic or one-off power profile.
 *   par:  { C: [J/K per node, hottest first], G: [W/K] }          srcs: [{ p_W, use, node? }]  (use as stored, null = continuous; node = where the source puts its heat, default 0)
 *   opts: { cap_s (default 30 days), segCap (default 400000), coolK (default 2), tol (fraction of the steady rise, default 1e-3) }
 * Returns rises above ambient in K per node: { steadyOn[], peak[], mean[], settled, settle_s, simulated_s, cool_s, kind, tauSlow, tauFast, Q, Qavg }.
 *   kind 'steady' (nothing to simulate), 'periodic' (any cycle source: peak and mean once settled), 'once' (peak of the run from cold, mean over the run, cool_s).
 * One repeating profile (the usual case) is solved EXACTLY: the map over one period is affine, its fixed point is the settled state, and the number of periods
 * to settle follows from powers of the period matrix. Mixed profiles are marched through exact segments to a horizon (said in `settled`).
 */
export function useResponse(par, srcs, opts = {}) {
  const cap = opts.cap_s || 30 * 86400, segCap = opts.segCap || 400000, coolK = opts.coolK == null ? 2 : opts.coolK, N = par.C.length;
  const S = srcs.map((s) => ({ p: s.p_W, u: normUse(s.use), node: Math.min(N - 1, Math.max(0, s.node | 0)) })).filter((s) => s.p > 0);
  const E = useChain(par), vec = (f) => { const q = new Array(N).fill(0); for (const s of S) q[s.node] += f(s); return q; };
  const Q = S.reduce((a, s) => a + s.p, 0), Qavg = S.reduce((a, s) => a + s.p * dutyOf(s.u), 0), zero = new Array(N).fill(0);
  const steadyOf = (q) => useSolveSmall(E.L, q), steadyOn = steadyOf(vec((s) => s.p)), top = Math.max(...steadyOn), tol = (opts.tol || 1e-3) * top;
  const base = { steadyOn, tauSlow: E.tauSlow, tauFast: E.tauFast, Q, Qavg };
  const cyc = S.filter((s) => s.u && s.u.mode === 'cycle'), once = S.filter((s) => s.u && s.u.mode === 'once');
  if (!S.length || (!cyc.length && !once.length)) return { ...base, kind: 'steady', peak: steadyOn.slice(), mean: steadyOn.slice(), settled: true, settle_s: 0, simulated_s: 0, cool_s: null };
  const meanN = steadyOf(vec((s) => (s.u && s.u.mode === 'once' ? 0 : s.p * dutyOf(s.u)))); // the long-run mean of a linear system is its steady state at the average power (energy balance)
  const next = (t) => { // the heat into each node at time t and the time of the next switch
    const q = new Array(N).fill(0); let nx = Infinity;
    for (const s of S) {
      if (!s.u) { q[s.node] += s.p; continue; }
      if (s.u.mode === 'once') { if (t < s.u.on_s - USE_EPS_T) { q[s.node] += s.p; nx = Math.min(nx, s.u.on_s); } continue; }
      const P = s.u.on_s + s.u.off_s, k = Math.floor((t + USE_EPS_T) / P), ph = t - k * P;
      if (ph < s.u.on_s - USE_EPS_T) { q[s.node] += s.p; nx = Math.min(nx, k * P + s.u.on_s); } else nx = Math.min(nx, (k + 1) * P);
    }
    return { q, nx };
  };
  let x = zero.slice(), t = 0, segs = 0, capped = false;
  const adv = (until, rec, from = 0) => { // march to `until` through exact constant-power segments; rec[k] gets the maximum of node k after `from`
    while (t < until - USE_EPS_T) {
      const { q, nx } = next(t), t1 = Math.min(until, nx);
      x = useStep(E, x, steadyOf(q), t1 - t); t = t1; if (++segs > segCap) { capped = true; return; }
      if (rec && t >= from - USE_EPS_T) for (let k = 0; k < N; k++) rec[k] = Math.max(rec[k], x[k]);
    }
  };
  const coolTime = (x0) => { // how long until the hottest node is within coolK of ambient with every source off
    if (x0[0] <= coolK) return 0;
    let lo = 0, hi = Math.max(E.tauSlow, 1), guard = 0;
    while (useStep(E, x0, zero, hi)[0] > coolK && hi < cap && guard++ < 80) { lo = hi; hi *= 1.5; }
    if (useStep(E, x0, zero, hi)[0] > coolK) return null;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (useStep(E, x0, zero, m)[0] > coolK) lo = m; else hi = m; }
    return hi;
  };
  if (!cyc.length) { // one-off bursts (and any continuous source): from cold, to the end of the last burst
    const T = Math.max(...once.map((s) => s.u.on_s)), rec = zero.slice(), M = 400, h = T / M, xs = [zero.slice()];
    for (let i = 1; i <= M; i++) { adv(i * h, rec); xs.push(x.slice()); }
    const mean = zero.map((_, k) => { let a = 0; for (let i = 0; i <= M; i++) a += (i === 0 || i === M ? 1 : i % 2 ? 4 : 2) * xs[i][k]; return a * h / 3 / T; }); // Simpson over exact states
    return { ...base, kind: 'once', peak: rec, mean, settled: true, settle_s: 0, simulated_s: T, cool_s: S.every((s) => s.u) ? coolTime(x.slice()) : null, runLength_s: T };
  }
  const key = (u) => `${u.on_s}/${u.off_s}`, groups = new Set(cyc.map((s) => key(s.u)));
  if (!once.length && groups.size === 1) { // ONE repeating profile: exact periodic state
    const u = cyc[0].u, P = u.on_s + u.off_s, xon = steadyOn, xoff = steadyOf(vec((s) => (s.u ? 0 : s.p)));
    const Fon = usePhi(E, u.on_s), Foff = usePhi(E, u.off_s), M = useMmul(Foff, Fon);
    const aff = (F, xi, y) => xi.map((v, i) => v + F[i].reduce((a, f, k) => a + f * (y[k] - xi[k]), 0));
    const c = aff(Foff, xoff, aff(Fon, xon, zero)); // the period map is x -> M x + c - M.0, with c the map of the cold start
    const xs = useSolveSmall(M.map((r, i) => r.map((v, j) => (i === j ? 1 : 0) - v)), c), xe = aff(Fon, xon, xs), peak = xs.map((v, k) => Math.max(v, xe[k]));
    const dev = (k) => { const m = useMpow(M, k); return Math.max(...m.map((r) => Math.abs(r.reduce((a, v, j) => a - v * xs[j], 0)))); };
    const nMax = Math.max(1, Math.floor(cap / P)); let n = 1;
    while (n < nMax && dev(n) > tol) n *= 2;
    const settled = dev(Math.min(n, nMax)) <= tol; let settle_s = null;
    if (settled) { let lo = 0, hi = Math.min(n, nMax); while (hi - lo > 1) { const m = Math.floor((lo + hi) / 2); if (dev(m) > tol) lo = m; else hi = m; } settle_s = hi * P; }
    return { ...base, kind: 'periodic', peak, mean: meanN, settled, settle_s, simulated_s: settled ? settle_s : nMax * P, cool_s: null, window_s: P };
  }
  // mixed profiles: march to a horizon of several slow time constants and read the peak over the last window of the longest period
  const W = Math.max(...cyc.map((s) => s.u.on_s + s.u.off_s)), H = Math.min(cap, Math.max(7 * E.tauSlow, 3 * W, ...once.map((s) => s.u.on_s * 2))), rec = zero.slice(), gmax = zero.slice();
  adv(H, rec, H - W);
  if (once.length) { x = zero.slice(); t = 0; segs = 0; capped = false; adv(Math.min(H, 2 * Math.max(...once.map((s) => s.u.on_s)) + W), gmax, 0); for (let k = 0; k < N; k++) rec[k] = Math.max(rec[k], gmax[k]); } // a one-off burst can be the highest point of all
  const ok = !capped && H >= 7 * E.tauSlow;
  return { ...base, kind: 'periodic', peak: rec, mean: meanN, settled: ok, settle_s: ok ? H : null, simulated_s: H, cool_s: null, window_s: W, mixed: true };
}

/**
 * The factors that turn the steady result the run was made at into the result for the profile, per node.
 *   T_peak = Ta + peak[k] x (T_solved - Ta),   T_avg = Ta + mean[k] x (T_solved - Ta),   T_left_running = Ta + cont[k] x (T_solved - Ta)
 * `solved` is the heat the steady solution was run at: Heat runs at the power while on (cont = 1); Heat 3D runs a cycle at its time average and a burst at the power while on.
 */
export function useFactors(par, resp, srcs) {
  const N = par.C.length, q = new Array(N).fill(0);
  for (const s of srcs) if (s.p_W > 0) q[Math.min(N - 1, Math.max(0, s.node | 0))] += s.p_W * dutyOf(s.use);
  const at = chainSteady(par, q), r = (v, k) => (at[k] > 0 ? v / at[k] : 1);
  return { solved: at, peak: resp.peak.map(r), mean: resp.mean.map(r), cont: resp.steadyOn.map(r) };
}

/**
 * A chain from a steady solution. nodes: hottest first, [{ T (K), C (J/K), q (W put into this node in that solution) }]; Ta the room (K).
 * G_k = (heat that has to pass) / (temperature step), with a floor on the step so a flat ladder cannot make an infinite conductance.
 */
export function calibrateChain(nodes, Ta) {
  const G = []; let flow = 0;
  nodes.forEach((nd, k) => { flow += nd.q; const next = k < nodes.length - 1 ? nodes[k + 1].T : Ta; G.push(Math.max(flow, 1e-9) / Math.max(nd.T - next, 0.01)); });
  return { C: nodes.map((n) => Math.max(n.C, 1e-3)), G };
}

/** The profile of the sources in words (one phrase when they agree, joined when they differ). */
export function useSummaryText(srcs) {
  const words = [...new Set(srcs.filter((s) => s.p_W > 0).map((s) => useWords(s.use)))];
  return words.length === 1 ? words[0] : words.join(' and ');
}
