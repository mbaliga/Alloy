// Writes cases/durability-a6c.json and slow/durability-a6c-fine.json (A6c: modes and random vibration). The reference numbers are computed HERE, by code that
// does NOT import the package (examples/ext/modal/main.js):
//   * the Euler-Bernoulli beam frequencies (closed form, the textbook roots of 1 + cos(bL) cosh(bL) = 0 for the cantilever and 1 - cos(bL) cosh(bL) = 0 for the
//     free-free beam: bL = 1.8751041, 4.6940911, 7.8547574 and 4.7300407; Blevins, Formulas for Natural Frequency and Mode Shape, table 8-1) and the cantilever
//     modal effective masses (0.6130 and 0.1884 of the beam mass for the first and second bending mode; Blevins / Clough and Penzien, the figures that follow
//     from the closed-form mode shapes). These are SELF-CONSISTENCY references (an idealised thin beam), NOT measurements and NOT a second finite-element solver.
//   * a time-domain Monte Carlo of a single-degree-of-freedom oscillator driven by band-limited white base acceleration (the "measurement" of the Miles case):
//     exact zero-order-hold discretisation of z'' + 2 zeta w z' + w^2 z = -u, absolute acceleration a = -(2 zeta w z' + w^2 z), seeded Box-Muller noise.
//
// The tolerances are fixed here, BEFORE the package is ever run against the file, and the harness never changes them:
//   3 % on the first three cantilever frequencies and on the free-free first elastic frequency (the figure in docs/EXTENSIONS_SPEC.md 4A, A6c, "at fine resolution"),
//   5 % on the cantilever effective masses (the closed form is a thin-beam idealisation; 5 % is this repository's choice),
//   abs 0.01 on the largest rigid-body frequency over the first elastic frequency (the spec: "near zero relative to the first elastic mode"; 1 % is this
//   repository's choice) and exactly 6 rigid-body modes, 1 % on the sum of the translational effective masses of the six rigid modes (it is 1 by construction),
//   10 % on Miles' equation against the time-domain Monte Carlo (the spec figure).
//   node analysis-validation/gen-durability-a6c-cases.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODAL = 'xyz.mdhv.modal/modal';
const TOL_F = { rel: 0.03 }, TOL_EFF = { rel: 0.05 }, TOL_MILES = { rel: 0.10 };

// ───────── Euler-Bernoulli ─────────
const E = 2e11, rho = 7800, L = 150, w = 12, t = 6;                       // steel bar, mm
const I = (w * 1e-3) * (t * 1e-3) ** 3 / 12, A = (w * 1e-3) * (t * 1e-3), Lm = L * 1e-3;
const fEB = (bl) => bl * bl / (2 * Math.PI * Lm * Lm) * Math.sqrt(E * I / (rho * A));
const BL_CANT = [1.8751041, 4.6940911, 7.8547574], BL_FREE = 4.7300407;
const fz1 = fEB(BL_CANT[0]), fz2 = fEB(BL_CANT[1]), fy1 = fz1 * w / t;      // the y bending mode (width 12 mm) is w/t = 2 times the z bending mode
const F = [fz1, fy1, fz2];                                                  // the first three modes in order (torsion is above 3 kHz, the second y mode above 2.7 kHz)
const fFree1 = fEB(BL_FREE);                                                // first elastic free-free mode (bending in the thin direction)

const mat = { id: 't-steel', name: 'Test steel', class: 'custom', notes: 'Validation test material.', properties: Object.fromEntries(Object.entries({ k: 1, rho, cp: 500, emissivity: 0.9, E, nu: 0.3, yield_strength: 2.5e8, tensile_strength: 4e8, interlayer_factor: 1 }).map(([k, v]) => [k, { value: v, quality: 'measured', sources: ['validation case'] }])) };
const setupFor = (settings) => ({ features: [{ type: 'box', body: 'Beam', size: [L, w, t], anchor: 'min', pos: [0, 0, 0] }], customMaterials: [mat], customAssign: { Beam: 't-steel' },
  conditions: { mounts: [], loads: [] }, ext: { 'xyz.mdhv.modal': { settings } } });
const withWall = (s) => ({ ...s, conditions: { mounts: [{ id: 'wall', kind: 'fixed', body: 'Beam', face: '-x' }], loads: [] } });

const cases = [], slow = [];
const cantCalls = (h, tag) => [
  ...[0, 1, 2].map((i) => ({ fn: `modalProbe.f.${i}`, metric: `natural frequency of mode ${i + 1} (${tag})`, unit: 'Hz', args: ['$input', {}], value: F[i], tol: TOL_F })),
  { fn: 'modalProbe.eff.0.2', metric: 'effective mass fraction, mode 1 (z)', unit: '', args: ['$input', {}], value: 0.6130, tol: TOL_EFF },
  { fn: 'modalProbe.eff.2.2', metric: 'effective mass fraction, mode 3 (z, second bending)', unit: '', args: ['$input', {}], value: 0.1884, tol: TOL_EFF },
];
const cantRef = (h, cost) => `Euler-Bernoulli cantilever (Blevins, Formulas for Natural Frequency and Mode Shape, table 8-1; closed form, a self-consistency reference for an idealised thin beam, NOT a measurement and NOT a second FE solver): f_n = (bL)^2 / (2 pi L^2) sqrt(E I / (rho A)) with bL = ${BL_CANT.join(', ')}, a steel bar ${L} x ${w} x ${t} mm (E 200 GPa, rho 7800 kg/m3, clamped at x = 0), bending in the thin direction z: f = ${fz1.toFixed(2)} Hz and ${fz2.toFixed(2)} Hz; bending in the wide direction y is w/t = 2 times the first: ${fy1.toFixed(2)} Hz; the modes are ordered ${F.map((x) => x.toFixed(1)).join(', ')} Hz (the first torsion mode, about 3.9 kHz by the thin-rectangle formula, and the second y bending mode, about 2.7 kHz, are above). Modal effective masses of the closed-form cantilever shapes: 0.6130 (first bending), 0.1884 (second). The voxel grid is h = ${h} mm (${(t / h).toFixed(0)} voxels through the thickness, conservative voxelizer, the grid aligned to the bar); ${cost}`;

cases.push({ id: 'cantilever-modes', kind: 'core', title: 'Steel cantilever: first three natural frequencies and the effective mass of the bending modes against Euler-Bernoulli',
  reference: cantRef(1.5, 'it solves in about ten seconds on the CPU. The 3 % figure of the spec is "at fine resolution"; whether this grid reaches it is what the case reports, and the fine grid (h = 1 mm) is the slow case analysis-validation/slow/durability-a6c-fine.json.'),
  setup: withWall(setupFor({ backend: 'cpu', h_mm: 1.5, modes: 4 })), calls: cantCalls(1.5, 'h 1.5 mm') });
slow.push({ id: 'cantilever-modes-fine', kind: 'core', title: 'Steel cantilever at the fine grid (h = 1 mm), run on demand',
  reference: cantRef(1, 'about 10 800 voxels (the cost is stated in docs/EXTENSIONS_SPEC.md, A6c done); it is not in the default run: npm run test:analysis:slow.'),
  setup: withWall(setupFor({ backend: 'cpu', h_mm: 1, modes: 4 })), calls: cantCalls(1, 'h 1 mm') });

// ───────── free-free block: six rigid-body modes ─────────
cases.push({ id: 'free-free-rigid-modes', kind: 'core', title: 'Free-free steel bar: six rigid-body modes near zero, the first elastic mode against Euler-Bernoulli',
  reference: `A body with no supports has six zero-frequency rigid-body modes (three translations, three rotations): a result that finds fewer, or finds them well above zero, has a wrong stiffness matrix or a wrong mass matrix. Closed form for the first elastic mode of a free-free Euler-Bernoulli beam (Blevins table 8-1, bL = ${BL_FREE}, self-consistency reference): f = ${fFree1.toFixed(2)} Hz for the same ${L} x ${w} x ${t} mm steel bar (bending in the thin direction). The rigid-mode tolerance is stated RELATIVE to the first elastic mode: the largest of the six lowest frequencies divided by the first elastic frequency must be below 0.01 (a 1 % choice of this repository; the numerical null space is not exactly zero because the solver stops at a finite tolerance). The translational effective masses of the six rigid modes sum to 1 per direction because the six modes span the rigid motions (exact up to the tolerance). Grid h = 3 mm (2 voxels through the thickness; 400 voxels, about ten seconds on the CPU), coarse on purpose: the 3 % on the elastic frequency is the same figure as the cantilever and is reported, not tuned.`,
  setup: setupFor({ backend: 'cpu', h_mm: 3, modes: 9, supports: 'free' }),
  calls: [
    { fn: 'modalProbe.nRigid', metric: 'number of rigid-body modes', unit: '', args: ['$input', {}], value: 6, tol: { abs: 0 } },
    { fn: 'modalProbe.rigidMaxOverElastic', metric: 'largest rigid-body frequency over the first elastic frequency', unit: '', args: ['$input', {}], value: 0, tol: { abs: 0.01 } },
    { fn: 'modalProbe.firstElastic', metric: 'first elastic frequency (free-free)', unit: 'Hz', args: ['$input', {}], value: fFree1, tol: TOL_F },
    ...[0, 1, 2].map((c) => ({ fn: `modalProbe.effSumFirst6.${c}`, metric: `sum of the effective mass fractions of the six rigid modes, direction ${'xyz'[c]}`, unit: '', args: ['$input', {}], value: 1, tol: { rel: 0.01 } })),
  ] });

// ───────── Miles' equation against a time-domain Monte Carlo ─────────
/** mulberry32 and Box-Muller: written out here again (the package has its own copy of the generator, not imported). */
function rng(seed) { let a = seed >>> 0; const u = () => { a = (a + 0x6D2B79F5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; let spare = null;
  return () => { if (spare !== null) { const s = spare; spare = null; return s; } const r = Math.sqrt(-2 * Math.log(1 - u())), th = 2 * Math.PI * u(); spare = r * Math.sin(th); return r * Math.cos(th); }; }
/** One run: the rms absolute acceleration (g) of a SDOF (f0 Hz, Q) driven by white base acceleration of one-sided PSD S (g2/Hz) over 0..fs/2, `n` samples at fs. */
function monteCarlo({ f0, Q, S, fs, n, seed }) {
  const zeta = 1 / (2 * Q), wn = 2 * Math.PI * f0, wd = wn * Math.sqrt(1 - zeta * zeta), dt = 1 / fs, e = Math.exp(-zeta * wn * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt);
  // z'' + 2 zeta wn z' + wn^2 z = -u, u held constant over a step: exact transition of the state (z, v) and the input response
  const a11 = e * (c + zeta * wn / wd * s), a12 = e * s / wd, a21 = -e * wn * wn / wd * s, a22 = e * (c - zeta * wn / wd * s);
  // particular solution for a constant input: z_p = -u / wn^2 (steady), so z_{k+1} = zp + A (z_k - zp) with v_p = 0
  const sigmaU = Math.sqrt(S * fs / 2), g = rng(seed); let z = 0, v = 0, ss = 0, burn = Math.round(10 * Q / (Math.PI * f0) * fs * 3);
  for (let k = 0; k < n + burn; k++) {
    const u = sigmaU * g(), zp = -u / (wn * wn), dz = z - zp;
    const zn = zp + a11 * dz + a12 * v, vn = a21 * dz + a22 * v; z = zn; v = vn;
    if (k >= burn) { const acc = -(2 * zeta * wn * v + wn * wn * z); ss += acc * acc; }
  }
  return Math.sqrt(ss / n);
}
const miles = (f, Q, S) => Math.sqrt(Math.PI / 2 * f * Q * S);
const MC = [{ f0: 100, Q: 10, S: 0.04, fs: 2000, n: 2000000 }, { f0: 400, Q: 20, S: 0.01, fs: 8000, n: 4000000 }];
const SEED0 = 20271204, RUNS = 10;
for (const m of MC) {
  const sub = Array.from({ length: RUNS }, (_, i) => monteCarlo({ ...m, seed: SEED0 + i * 7919 })), mean = sub.reduce((a, b) => a + b, 0) / RUNS;
  const sd = Math.sqrt(sub.reduce((a, b) => a + (b - mean) ** 2, 0) / (RUNS - 1)), main = monteCarlo({ ...m, seed: SEED0 });
  m.mc = main; m.mean = mean; m.sd = sd; m.miles = miles(m.f0, m.Q, m.S);
}
cases.push({ id: 'miles-sdof-monte-carlo', kind: 'function', title: "Miles' equation against a time-domain Monte Carlo of a single-degree-of-freedom oscillator",
  reference: `The "measurement" is a time-domain Monte Carlo written in this generator (it does not import the package): a SDOF oscillator z'' + 2 zeta w z' + w^2 z = -u driven by white base acceleration u of one-sided PSD S over 0 to fs/2 (Gaussian samples, variance S fs/2, mulberry32 seed ${SEED0} with Box-Muller), advanced by the exact zero-order-hold transition, absolute acceleration a = -(2 zeta w z' + w^2 z), rms over the run after a burn-in of three response times. Miles' equation (1954, the spec formula, for an input that is flat near the mode): rms = sqrt(pi/2 f Q S). Differences that are NOT sampling noise: the exact integral of |H|^2 for white input is (pi/2) f Q (1 + 4 zeta^2) (+0.5 % in rms at Q 10, +0.1 % at Q 20), the band is cut at fs/2 (a few tenths of a percent), and the discretisation is exact for a held input, not for a band-limited one (a few tenths of a percent). Run A: f ${MC[0].f0} Hz, Q ${MC[0].Q}, S ${MC[0].S} g2/Hz, fs ${MC[0].fs} Hz, ${MC[0].n.toLocaleString('en')} samples (${MC[0].n / MC[0].fs} s): Monte Carlo ${MC[0].mc.toFixed(4)} g rms at the fixed seed; across ${RUNS} further seeds (${SEED0} + 7919 i) the mean is ${MC[0].mean.toFixed(4)} g with a run-to-run standard deviation of ${MC[0].sd.toFixed(4)} g (${(100 * MC[0].sd / MC[0].mean).toFixed(2)} %), Miles ${MC[0].miles.toFixed(4)} g. Run B: f ${MC[1].f0} Hz, Q ${MC[1].Q}, S ${MC[1].S} g2/Hz, fs ${MC[1].fs} Hz, ${MC[1].n.toLocaleString('en')} samples (${MC[1].n / MC[1].fs} s): Monte Carlo ${MC[1].mc.toFixed(4)} g at the fixed seed, ${RUNS}-seed mean ${MC[1].mean.toFixed(4)} g, run-to-run standard deviation ${MC[1].sd.toFixed(4)} g (${(100 * MC[1].sd / MC[1].mean).toFixed(2)} %), Miles ${MC[1].miles.toFixed(4)} g. The tolerance (10 %) is the spec figure and is far above the scatter, so a miss is a real difference, not noise.`,
  calls: MC.map((m, i) => ({ fn: 'milesGrms', metric: `rms acceleration, run ${'AB'[i]} (f ${m.f0} Hz, Q ${m.Q}, S ${m.S} g2/Hz)`, unit: 'g', args: [m.f0, m.Q, m.S], value: m.mc, tol: TOL_MILES })) });

fs.writeFileSync(path.join(HERE, 'cases', 'durability-a6c.json'), JSON.stringify({ analysis: MODAL, package: 'examples/ext/modal', cases }, null, 1) + '\n');
fs.writeFileSync(path.join(HERE, 'slow', 'durability-a6c-fine.json'), JSON.stringify({ analysis: MODAL, package: 'examples/ext/modal', cases: slow }, null, 1) + '\n');
console.log('wrote cases/durability-a6c.json and slow/durability-a6c-fine.json');
console.log('EB cantilever', F.map((x) => x.toFixed(2)).join(' '), 'free-free', fFree1.toFixed(2));
for (const m of MC) console.log('MC', m.f0, m.mc.toFixed(4), 'mean', m.mean.toFixed(4), 'sd', m.sd.toFixed(4), 'miles', m.miles.toFixed(4), 'diff %', (100 * (m.miles - m.mc) / m.mc).toFixed(2));
