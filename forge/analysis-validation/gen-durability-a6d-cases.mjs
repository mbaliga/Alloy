// Writes cases/durability-a6d.json (A6d: shock, the shock response spectrum and mode superposition). The reference numbers are computed HERE, by code that does NOT
// import the package (examples/ext/shock/main.js), by two independent routes:
//   (a) the CLOSED FORM of the single-degree-of-freedom response to a half-sine (and a terminal-peak sawtooth) base acceleration pulse: the particular solution plus the
//       homogeneous solution fitted to rest initial conditions, evaluated as a function of time on a very fine grid (400 000 points over the pulse and 400 000 over the free
//       decay), with the maximum of that analytic function found by a parabola through the three samples at the extremum. No time stepping of the equation takes place here.
//   (b) DIRECT NEWMARK-BETA INTEGRATION (average acceleration, beta 1/4, gamma 1/2, unconditionally stable) of a physical two-degree-of-freedom chain, base - k1 - m1 - k2 - m2,
//       with modal (Rayleigh-type) damping built from its own two modes, written out here: it is the "measurement" for the two-mode case. Time step 2 microseconds (1/1000 of the
//       2 ms pulse; the highest mode, 560 Hz, has 890 steps per period: the period error of the method is about (w dt)^2 / 12 = 1e-6), 40 ms of response.
// BOTH ARE SELF-CONSISTENCY REFERENCES (the same governing equation solved by a different route), NOT published figures and NOT measurements of a real structure.
//
// The tolerances are fixed here, BEFORE the package is ever run against the file, and the harness never changes them:
//   2 % relative on every SRS value (the spec figure): the maximax pseudo-acceleration, the residual pseudo-acceleration and the maximax absolute acceleration of the half-sine,
//     and the maximax and residual pseudo-acceleration of the sawtooth, on the grid fT = f x T = 0.15, 0.3, 0.6, 0.9, 1.2, 1.8, 2.2, 3.3, 5.1, 8.7 (pulse T = 2 ms, so f = 75 Hz to
//     4.35 kHz) at Q = 10 (zeta 0.05) and, for the half sine, undamped (zeta 0). The grid avoids fT = 0.5 (resonance with the pulse, where the closed form is a 0/0 limit) and
//     the odd multiples of 1.5 (fT = 1.5, 2.5, ... where the undamped residual vanishes and a relative error has no meaning).
//   5 % relative on the two-mode peak of the SRSS and NRL combinations against Newmark (the spec figure; SRSS and NRL are approximations, so this is where a miss would show),
//   1 % relative on the exact time-history modal superposition against Newmark (it is the same linear system, so it should agree to the integration error).
//   node analysis-validation/gen-durability-a6d-cases.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOCK = 'xyz.mdhv.shock/shock';
const TOL_SRS = { rel: 0.02 }, TOL_COMB = { rel: 0.05 }, TOL_HIST = { rel: 0.01 };
const T = 2e-3, FT = [0.15, 0.3, 0.6, 0.9, 1.2, 1.8, 2.2, 3.3, 5.1, 8.7], Q = 10, ZETAS = [0.05, 0];

// ───────── (a) closed form of the single-degree-of-freedom response ─────────
/** Parabolic refinement of the maximum of |y| sampled at k = 0..n. */
function maxAbs(ys) {
  let best = 0;
  for (let k = 0; k < ys.length; k++) {
    const a = Math.abs(ys[k]); if (a > best) best = a;
    if (k > 0 && k < ys.length - 1) { const l = Math.abs(ys[k - 1]), r = Math.abs(ys[k + 1]); if (a >= l && a >= r && l - 2 * a + r < 0) { const p = a - 0.125 * (r - l) * (r - l) / (l - 2 * a + r); if (p > best) best = p; } }
  }
  return best;
}
/** Closed form of z'' + 2 zeta w z' + w^2 z = -a(t) with a = sin(Omega t) (half sine, 0 <= t <= T) or t / T (sawtooth) and rest initial conditions: returns z(t), z'(t) for t in [0, T]. */
function primaryClosedForm(shape, w, zeta, T) {
  const zw = zeta * w, wd = w * Math.sqrt(1 - zeta * zeta);
  let zp, dzp, zp0, dzp0;
  if (shape === 'half_sine') {
    const Om = Math.PI / T, D = (w * w - Om * Om) ** 2 + (2 * zeta * w * Om) ** 2, P = -(w * w - Om * Om) / D, R = 2 * zeta * w * Om / D;
    zp = (t) => P * Math.sin(Om * t) + R * Math.cos(Om * t); dzp = (t) => Om * (P * Math.cos(Om * t) - R * Math.sin(Om * t));
  } else { // terminal-peak sawtooth: forcing -t / T, particular z_p = -(t - 2 zeta / w) / (w^2 T)
    zp = (t) => -(t - 2 * zeta / w) / (w * w * T); dzp = () => -1 / (w * w * T);
  }
  zp0 = zp(0); dzp0 = dzp(0);
  const C = -zp0, E = (-dzp0 + zw * C) / wd;
  const z = (t) => zp(t) + Math.exp(-zw * t) * (C * Math.cos(wd * t) + E * Math.sin(wd * t));
  const dz = (t) => dzp(t) + Math.exp(-zw * t) * ((-zw * C + wd * E) * Math.cos(wd * t) + (-zw * E - wd * C) * Math.sin(wd * t));
  return { z, dz };
}
/** The SRS values of one frequency from the closed form: pseudo-acceleration maximax and residual, and the maximax absolute acceleration. */
function srsClosedForm(shape, f, zeta) {
  const w = 2 * Math.PI * f, zw = zeta * w, wd = w * Math.sqrt(1 - zeta * zeta), { z, dz } = primaryClosedForm(shape, w, zeta, T), N = 400000;
  const zs = new Float64Array(N + 1), as = new Float64Array(N + 1);
  for (let k = 0; k <= N; k++) { const t = T * k / N, zk = z(t); zs[k] = zk; as[k] = -(2 * zeta * w * dz(t) + w * w * zk); }
  const zT = z(T), vT = dz(T), C2 = zT, E2 = (vT + zw * zT) / wd, span = 3 * 2 * Math.PI / wd, zr = new Float64Array(N + 1), ar = new Float64Array(N + 1);
  for (let k = 0; k <= N; k++) {
    const tau = span * k / N, e = Math.exp(-zw * tau), c = Math.cos(wd * tau), s = Math.sin(wd * tau), zz = e * (C2 * c + E2 * s), vv = e * ((-zw * C2 + wd * E2) * c + (-zw * E2 - wd * C2) * s);
    zr[k] = zz; ar[k] = -(2 * zeta * w * vv + w * w * zz);
  }
  const zPrim = maxAbs(zs), zRes = maxAbs(zr);
  return { pseudo: w * w * Math.max(zPrim, zRes), residual: w * w * zRes, primary: w * w * zPrim, abs: Math.max(maxAbs(as), maxAbs(ar)) };
}
/** The undamped half-sine residual from the classical formula, as a check of the closed form above (printed, not asserted): |z| = 2 r cos(pi / (2 r)) / (1 - r^2) / w^2 with r = Omega / w. */
const classicalResidual = (f) => { const w = 2 * Math.PI * f, r = (Math.PI / T) / w; return Math.abs(2 * r * Math.cos(Math.PI / (2 * r)) / (1 - r * r)); };

const cases = [], f0 = (ft) => ft / T;
const srsRows = (shape, zeta, kinds) => FT.flatMap((ft) => {
  const f = f0(ft), c = srsClosedForm(shape, f, zeta), tag = `${shape === 'half_sine' ? 'half sine' : 'sawtooth'}, zeta ${zeta}, f x T = ${ft} (${f} Hz)`;
  return kinds.map(([k, label]) => ({ fn: `srsOf.${k === 'pseudo' ? 'pseudo' : k === 'residual' ? 'residual' : 'abs'}`, metric: `${label}, ${tag}`, unit: 'g/g', args: [shape, T, f, zeta], value: c[k], tol: TOL_SRS }));
});
const halfSineRef = 'The shock response spectrum (SRS) of a single-degree-of-freedom oscillator z\'\' + 2 zeta w z\' + w^2 z = -a(t) to a half-sine base acceleration a = sin(pi t / T), T = 2 ms (unit amplitude): the maximax pseudo-acceleration w^2 max|z| over the pulse and the free decay after it (the quantity the stress follows), the residual part alone (after the pulse), and the maximax absolute acceleration -(2 zeta w z\' + w^2 z). Reference: the CLOSED-FORM solution written out in analysis-validation/gen-durability-a6d-cases.mjs (particular solution P sin + R cos with P = -(w^2 - Om^2) / D, R = 2 zeta w Om / D, D = (w^2 - Om^2)^2 + (2 zeta w Om)^2, plus the homogeneous solution fitted to rest initial conditions, then the free decay from the state at T), evaluated as a function of time on 400 000 points per phase with the maximum found by a parabola through the extremum: a self-consistency reference (the same equation solved by a different route), NOT a published table and NOT a measurement. The generator does not import the package. Grid f x T = ' + FT.join(', ') + ' (75 Hz to 4.35 kHz), Q = 10 and undamped; fT = 0.5 and the odd multiples of 1.5 are excluded (a 0/0 limit and a vanishing residual). The package steps the pulse exactly for its linear interpolation (at most 0.05 rad of the oscillator per step and 1/256 of the pulse; the sampling error of the interpolated sine is about (pi dt / T)^2 / 8 = 2e-5 at the coarsest) and takes the residual in closed form, so no finer grid than the default was needed.';
cases.push({ id: 'srs-half-sine-damped', kind: 'function', title: 'Half-sine SRS of a single-degree-of-freedom oscillator at Q = 10 against the closed form: maximax and residual pseudo-acceleration, maximax absolute acceleration',
  reference: halfSineRef, calls: srsRows('half_sine', 0.05, [['pseudo', 'maximax pseudo-acceleration'], ['residual', 'residual pseudo-acceleration'], ['abs', 'maximax absolute acceleration']]) });
cases.push({ id: 'srs-half-sine-undamped', kind: 'function', title: 'Half-sine SRS of an undamped oscillator against the closed form (maximax and residual pseudo-acceleration)',
  reference: halfSineRef + ' Undamped: the residual is also the classical |2 r cos(pi / (2 r)) / (1 - r^2)| with r = Om / w (cross-checked inside the generator, printed on the console).', calls: srsRows('half_sine', 0, [['pseudo', 'maximax pseudo-acceleration'], ['residual', 'residual pseudo-acceleration']]) });
cases.push({ id: 'srs-sawtooth-damped', kind: 'function', title: 'Terminal-peak sawtooth SRS at Q = 10 against the closed form (maximax and residual pseudo-acceleration)',
  reference: 'The same oscillator with the terminal-peak sawtooth base acceleration a = t / T for 0 <= t <= T and zero after (a jump at T, which does not change z or z\'). Closed form: the particular solution z_p = -(t - 2 zeta / w) / (w^2 T) plus the homogeneous solution fitted to rest initial conditions, evaluated on 400 000 points per phase (a self-consistency reference, not a published table, not a measurement); generator independent of the package; same grid and tolerance as the half sine.', calls: srsRows('sawtooth', 0.05, [['pseudo', 'maximax pseudo-acceleration'], ['residual', 'residual pseudo-acceleration']]) });

// ───────── (b) two modes against direct Newmark-beta integration ─────────
const m1 = 0.5, m2 = 0.1, k1 = 1.0e6, k2 = 1.0e6;               // kg, N/m: base - k1 - m1 - k2 - m2
const lam = (() => { const a = (k1 + k2) / m1, b = -k2 / m1, c = -k2 / m2, d = k2 / m2, tr = a + d, det = a * d - b * c, disc = Math.sqrt(tr * tr / 4 - det); return [tr / 2 - disc, tr / 2 + disc]; })();
const wn = lam.map(Math.sqrt), fn = wn.map((w) => w / (2 * Math.PI));
// mass-normalised mode shapes of K phi = lambda M phi: from the first row (k1 + k2 - lam m1) phi1 = k2 phi2
const phi = lam.map((l) => { const p1 = k2, p2 = k1 + k2 - l * m1, norm = Math.sqrt(m1 * p1 * p1 + m2 * p2 * p2); return [p1 / norm, p2 / norm]; });
const gam = phi.map((p) => m1 * p[0] + m2 * p[1]);               // Gamma = phi^T M r, r = (1, 1)
const zeta = 1 / (2 * Q);
function newmark(shape) {
  // relative coordinates u = x - x_base: M u'' + C u' + K u = -M r a(t); modal damping C = sum_i 2 zeta w_i (M phi_i)(M phi_i)^T
  const M = [m1, m2], K = [[k1 + k2, -k2], [-k2, k2]], C = [[0, 0], [0, 0]];
  for (let i = 0; i < 2; i++) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) C[a][b] += 2 * zeta * wn[i] * (M[a] * phi[i][a]) * (M[b] * phi[i][b]);
  const dt = T / 1000, n = Math.round(0.04 / dt), beta = 0.25, gamma = 0.5, fun = shape === 'half_sine' ? (t) => (t <= T ? Math.sin(Math.PI * t / T) : 0) : (t) => (t <= T ? t / T : 0);
  let u = [0, 0], v = [0, 0], acc = [-fun(0), -fun(0)];
  const keff = [[K[0][0] + gamma / (beta * dt) * C[0][0] + M[0] / (beta * dt * dt), K[0][1] + gamma / (beta * dt) * C[0][1]], [K[1][0] + gamma / (beta * dt) * C[1][0], K[1][1] + gamma / (beta * dt) * C[1][1] + M[1] / (beta * dt * dt)]];
  const det = keff[0][0] * keff[1][1] - keff[0][1] * keff[1][0], solve = (r) => [(r[0] * keff[1][1] - keff[0][1] * r[1]) / det, (keff[0][0] * r[1] - keff[1][0] * r[0]) / det];
  const U = [[], []], ABS = [[], []];
  for (let s = 1; s <= n; s++) {
    const t = s * dt, a = fun(t), p = [-M[0] * a, -M[1] * a], rhs = [0, 0];
    for (let i = 0; i < 2; i++) {
      let t1 = M[i] * (u[i] / (beta * dt * dt) + v[i] / (beta * dt) + (1 / (2 * beta) - 1) * acc[i]), t2 = 0;
      for (let j = 0; j < 2; j++) t2 += C[i][j] * (gamma / (beta * dt) * u[j] + (gamma / beta - 1) * v[j] + dt * (gamma / (2 * beta) - 1) * acc[j]);
      rhs[i] = p[i] + t1 + t2;
    }
    const un = solve(rhs), vn = [0, 0], an = [0, 0];
    for (let i = 0; i < 2; i++) { an[i] = (un[i] - u[i]) / (beta * dt * dt) - v[i] / (beta * dt) - (1 / (2 * beta) - 1) * acc[i]; vn[i] = v[i] + dt * ((1 - gamma) * acc[i] + gamma * an[i]); }
    u = un; v = vn; acc = an;
    for (let i = 0; i < 2; i++) { U[i].push(u[i]); ABS[i].push(acc[i] + a); }
  }
  return { u1: maxAbs(U[0]), u2: maxAbs(U[1]), a2: maxAbs(ABS[1]), a1: maxAbs(ABS[0]), dt, n };
}
const nm = newmark('half_sine');
const terms = (j) => [0, 1].map((i) => ({ f: fn[i], c: phi[i][j] * gam[i] }));
const sumC = [0, 1].map((j) => phi[0][j] * gam[0] + phi[1][j] * gam[1]);  // = 1 for each dof (completeness): printed
const twoRef = `A two-degree-of-freedom chain written out in the generator: base - k1 - m1 - k2 - m2 with m1 = ${m1} kg, m2 = ${m2} kg, k1 = k2 = ${k1} N/m: natural frequencies ${fn.map((f) => f.toFixed(2)).join(' and ')} Hz (ratio ${(fn[1] / fn[0]).toFixed(2)}: the modes are separated, as SRSS assumes; f x T = ${(fn[0] * T).toFixed(2)} and ${(fn[1] * T).toFixed(2)}, both in the range where a half sine amplifies), modal damping at Q = ${Q} in both modes (C = sum 2 zeta w_i (M phi_i)(M phi_i)^T), a 2 ms half-sine base acceleration of unit amplitude. The "measurement" is DIRECT NEWMARK-BETA integration (average acceleration, beta 1/4, gamma 1/2) of the coupled physical equations M u'' + C u' + K u = -M r a(t) in relative coordinates, time step ${(nm.dt * 1e6).toFixed(1)} microseconds (1/1000 of the pulse; 890 steps per period of the 560 Hz mode, period error about 1e-6), ${nm.n} steps (40 ms), peaks sampled and refined by a parabola: peak relative displacement of m1 = ${nm.u1.toExponential(5)} m, of m2 = ${nm.u2.toExponential(5)} m (per unit input acceleration, so in s^2 x m/s^2), peak absolute acceleration of m2 = ${nm.a2.toFixed(5)} g/g. The package side is handed the modal data only (frequencies and the modal factors c_i = Gamma_i phi_ij, sums to ${sumC.map((x) => x.toFixed(6)).join(', ')} over modes for the two dofs: completeness), and combines the modal SRS values by SRSS and NRL and also sums the modal time histories exactly. SELF-CONSISTENCY REFERENCE: it checks the mode superposition and the combination rules, not the eigen solver (that is A6c) and not a real structure. The generator does not import the package. The time-history sum is the same linear system as Newmark's, so it carries a 1 % tolerance; SRSS and NRL are approximations (they ignore the phase between the modes), so they carry the spec's 5 %: this is the case where a miss would show.`;
cases.push({ id: 'two-mode-vs-newmark', kind: 'function', title: 'Two-mode chain under a 2 ms half sine (Q 10): SRSS, NRL and the time-history modal sum against direct Newmark-beta integration',
  reference: twoRef, calls: [
    { fn: 'modalPeak.srss', metric: 'peak relative displacement of m2, SRSS of the modal maximax values', unit: 's^2', args: [terms(1), 'half_sine', T, Q], value: nm.u2, tol: TOL_COMB },
    { fn: 'modalPeak.nrl', metric: 'peak relative displacement of m2, NRL (largest mode plus SRSS of the rest)', unit: 's^2', args: [terms(1), 'half_sine', T, Q], value: nm.u2, tol: TOL_COMB },
    { fn: 'modalPeak.history', metric: 'peak relative displacement of m2, exact modal time-history sum', unit: 's^2', args: [terms(1), 'half_sine', T, Q], value: nm.u2, tol: TOL_HIST },
    { fn: 'modalPeak.srss', metric: 'peak relative displacement of m1, SRSS of the modal maximax values', unit: 's^2', args: [terms(0), 'half_sine', T, Q], value: nm.u1, tol: TOL_COMB },
    { fn: 'modalPeak.history', metric: 'peak relative displacement of m1, exact modal time-history sum', unit: 's^2', args: [terms(0), 'half_sine', T, Q], value: nm.u1, tol: TOL_HIST },
    { fn: 'modalAbsPeak.history', metric: 'peak absolute acceleration of m2, exact modal time-history sum', unit: 'g/g', args: [terms(1), 'half_sine', T, Q], value: nm.a2, tol: TOL_HIST },
  ] });

fs.writeFileSync(path.join(HERE, 'cases', 'durability-a6d.json'), JSON.stringify({ analysis: SHOCK, package: 'examples/ext/shock', cases }, null, 1) + '\n');
console.log('wrote cases/durability-a6d.json:', cases.map((c) => `${c.id} ${c.calls.length}`).join(', '));
console.log('two-mode chain: f', fn.map((x) => x.toFixed(2)).join(' '), 'Hz; completeness', sumC.map((x) => x.toFixed(6)).join(' '), '; Newmark u1 u2 a2', nm.u1.toExponential(4), nm.u2.toExponential(4), nm.a2.toFixed(4), 'dt', nm.dt);
console.log('undamped residual: closed form vs classical formula (relative difference)', FT.map((ft) => { const c = srsClosedForm('half_sine', f0(ft), 0).residual, k = classicalResidual(f0(ft)); return `${ft}: ${(Math.abs(c - k) / k).toExponential(1)}`; }).join('  '));
