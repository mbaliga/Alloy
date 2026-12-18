// TF-1: a speed check of the machine running a test, for the few headless tests that assert a wall-clock limit.
//
// The airflow analysis stops by a work budget, not by the clock: its time limit is converted to lattice-cell updates at the ASSUMED rate
// of the CPU solver (LBM_RATE.cpuNatural in analysis/airflow/package-main.js, 3.9e6 cell updates a second with the temperature lattice,
// measured once on the CPU). The wall-clock limits in the tests were written for a machine that runs at about that rate. A machine that
// runs the same lattice slower (a shared CI runner, a loaded laptop) takes proportionally longer for the same, deterministic, work: the
// same steps, the same numbers. So the honest limit on such a machine is the written limit times how much slower it is.
//
// The check: the same solver (createLbm + lbmAdvance from analysis/voxel-core/lbm.js, the unrolled kernels the product runs) on a fixed,
// deterministic natural-convection box (a 24^3 lattice with walls, two open faces, a heated block, the temperature lattice and the
// Smagorinsky closure the product uses), timed over a fixed number of steps, five times; the median rate is compared with the reference.
//   factor = REF_RATE / measured rate        (> 1: slower than the machine the limits were written for)
//   limit  = baseline * max(1, factor)       (never below the written limit, so nothing is loosened on a fast machine)
// The check runs once per test file, before its first timed run, and once more right after each timed run; the slower reading counts
// (speedAfterRun), because the load on a shared runner changes during a half-minute run. The work is fixed; only the clock reading varies.
// The factor and the effective limit are printed by each test that uses them. docs/status/TF-1.md has the measured factors.
import { createLbm, lbmAdvance, boundaryFlag, LBM_SOLID, LBM_PRES } from '../analysis/voxel-core/lbm.js';

/** The reference rate the limits were written for: the airflow package's assumed CPU rate for natural convection (LBM_RATE.cpuNatural). */
export const REF_RATE = 3.9e6;
const DIM = 24, STEPS = 80, REPEATS = 5; // about the size of the coarse lattices the timed airflow tests run (8,000 cells), so the cache behaves alike

function calibrationBox() {
  const nx = DIM, ny = DIM, nz = DIM, N = nx * ny * nz, flags = new Uint8Array(N), q = new Float32Array(N), alpha = new Float32Array(N).fill(0.02);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const c = x + nx * (y + ny * z);
    if (y === 0 || y === ny - 1 || z === 0 || z === nz - 1) flags[c] = LBM_SOLID;
    else if (x === 0) flags[c] = boundaryFlag(LBM_PRES, 0); else if (x === nx - 1) flags[c] = boundaryFlag(LBM_PRES, 1);
    else if (x >= 9 && x < 15 && y >= 4 && y < 10 && z >= 9 && z < 15) { flags[c] = LBM_SOLID; q[c] = 1e-5; alpha[c] = 0.5; }
  }
  return createLbm({ dims: [nx, ny, nz], flags, nu: 0.01, cs: 0.1, periodic: [false, false, false], uVel: [0, 0, 0], uWall: [0, 0, 0], u0: [0, 0, 0],
    thermal: { alpha, q, T0: 0, Tref: 0, Tamb: 0, gbeta: 1e-4, up: [0, 1, 0] } });
}

/**
 * Measure this machine: { rate, factor, ref, samples, seconds }. `rate` is cell updates per second (all cells, as the airflow work budget
 * counts them), `factor` is REF_RATE / rate. Takes about a second on the reference machine.
 */
export function measureSpeed() {
  const S = calibrationBox(); lbmAdvance(S, STEPS); // warm up the kernels (JIT) before timing
  const samples = [];
  for (let r = 0; r < REPEATS; r++) { const t0 = performance.now(); lbmAdvance(S, STEPS); samples.push((S.N * STEPS) / ((performance.now() - t0) / 1000)); }
  const sorted = [...samples].sort((a, b) => a - b), rate = sorted[REPEATS >> 1];
  if (!(rate > 0) || !Number.isFinite(S.ux[S.N >> 1])) throw new Error('the speed check did not run');
  return { rate, factor: REF_RATE / rate, ref: REF_RATE, samples };
}

let cached = null;
/** The speed of this machine, measured once per process (each test file is its own process under node --test). */
export function machineSpeed() { return (cached ||= measureSpeed()); }

/** A wall-clock limit (in the unit given) scaled for this machine: baseline * max(1, factor), never below the baseline. */
export function scaledLimit(baseline, speed = machineSpeed()) { return baseline * Math.max(1, speed.factor); }

/**
 * The speed to judge a timed run by, called right AFTER the run: the slower of the file's check (made before the first timed run) and a
 * fresh check now. The load on a shared machine changes while a run of half a minute goes on (other test files start and finish beside it),
 * so one reading before the run can be fast while the run itself was slowed; the slower reading of the two brackets the run better.
 */
export function speedAfterRun() {
  const before = machineSpeed(), now = measureSpeed();
  return now.factor > before.factor ? { ...now, before: before.factor, after: now.factor } : { ...before, before: before.factor, after: now.factor };
}

/** One line for the test log: the measured factor and the effective limit. */
export function describeLimit(label, baseline, speed = machineSpeed(), unit = 's') {
  const readings = speed.after !== undefined ? ` (readings before ${speed.before.toFixed(2)}, after ${speed.after.toFixed(2)}; the slower counts)` : '';
  return `[TF-1 speed check] ${label}: measured ${(speed.rate / 1e6).toFixed(2)}e6 cell updates/s vs reference ${(speed.ref / 1e6).toFixed(2)}e6, factor ${speed.factor.toFixed(2)}${readings}; limit ${baseline} ${unit} x max(1, ${speed.factor.toFixed(2)}) = ${scaledLimit(baseline, speed).toFixed(1)} ${unit}`;
}
