// Shock (A6d): the shock response spectrum (SRS) of the recoil and drop pulses applied to the natural modes of the design (A6c) by mode superposition.
// This file is concatenated after the voxel core (with the eigen solver, voxel-core/modal.js), the model of the Structural package (everything above its
// end-of-model marker) and the library part of the Modes and vibration package (everything above its end-of-library marker: the mass and cradle assembly, the
// multilevel LOBPCG, `solveModes`) by tools/bundle-ext.mjs into examples/ext/shock/main.js, so those names are in scope. Shock runs the A6c modal solver itself, in its
// own Worker (the modal RESULT carries mode shapes as colour maps only, not the stress tensor of each mode that the shock stress needs).
//
// Method. For a base acceleration pulse a(t) = A f(t/T) (f a half sine or a terminal-peak sawtooth, A the peak, T the duration) in direction d:
//   mode i (mass-normalised shape phi_i, participation Gamma_i = phi_i^T M r_d) is a single-degree-of-freedom oscillator of frequency f_i and damping zeta = 1 / (2 Q):
//     z'' + 2 zeta w z' + w^2 z = -a(t),  q_i = Gamma_i z_i,   SRS_i = w_i^2 max|z_i|  (the pseudo-acceleration, in g per g of input: 1 is "rides along")
//   the stress of mode i at a node is q_i sigma_i; the peak stress is the combination over modes, per stress component, by the root of the sum of squares (SRSS) or by
//   the NRL rule (the largest mode plus the SRSS of the rest); then the von Mises stress of that state. The quasi-static reference is the same combination of the same modes
//   with every SRS_i = 1, so the dynamic amplification factor (DAF) is the ratio of the two peaks: 1 when the pulse is long against the modes, above 1 near resonance.
//   The peak absolute acceleration at a part is the exact peak of the modal time-history sum (a_p(t) = a(t) r_p + sum phi_ip Gamma_i x_i(t), r_p the rigid remainder of the
//   truncated modes), because an SRSS of same-sign modal accelerations is below the true peak. The same time history at the critical node is the check of the SRSS stress.
// Units inside: mm, tonne, s, N, MPa, as in Structural and Modes and vibration.
const SHOCK_ID = 'xyz.mdhv.shock';
const SHOCK_DEFAULTS = { quality: 'normal', backend: 'auto', modes: 8, q_factor: DEFAULT_Q, q_source: 'assumed', axis: 'worst', combine: 'srss', daf_limit: 1.5, supports: 'clamped', voxelizer: 'conservative', h_mm: 0, smooth_voxels: 2, tol: 0 };
const DAF_EMIT_MARGIN = 1.25;            // the amplification flag is emitted when the DAF is within 25 % of its limit (margin = limit / DAF below 1.25)
const MASS_CAPTURE_MIN = 0.8;            // the usual rule of thumb for mode superposition: the modes kept should hold at least 80 % of the mass along the axis
const HISTORY_SAMPLES_MAX = 120000;

function parseShockSettings(raw) {
  const s = { ...SHOCK_DEFAULTS }, warnings = [], r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const en = (k, opts) => { if (r[k] === undefined) return; if (opts.includes(r[k])) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} is not one of ${opts.join(', ')}; ${s[k]} is used.`); };
  const nu = (k, lo, hi, int) => { if (r[k] === undefined) return; if (typeof r[k] === 'number' && Number.isFinite(r[k]) && r[k] >= lo && r[k] <= hi && (!int || Number.isInteger(r[k]))) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} must be ${int ? 'a whole number' : 'a number'} from ${lo} to ${hi}; ${s[k]} is used.`); };
  en('quality', QUALITIES_3D); en('backend', ['auto', 'gpu', 'cpu']); en('q_source', ['assumed', 'measured']); en('axis', ['worst', 'x', 'y', 'z']); en('combine', ['srss', 'nrl']); en('voxelizer', ['conservative', 'centre']);
  nu('modes', 1, 12, true); nu('q_factor', 1, 200); nu('daf_limit', 1.05, 10); nu('h_mm', 0, 200); nu('smooth_voxels', 0, 4); nu('tol', 0, 1e-2);
  return { settings: s, warnings };
}
function shockSettingsOf(input, override) {
  const stored = input && input.project && input.project.ext && input.project.ext[SHOCK_ID] && input.project.ext[SHOCK_ID].settings;
  return parseShockSettings({ ...(stored || {}), ...(override || {}) });
}

// ───────────────────────── pulses ─────────────────────────
const PULSE_FN = { half_sine: (x) => Math.sin(Math.PI * x), sawtooth: (x) => x };
const PULSE_WORD = { half_sine: 'half sine', sawtooth: 'terminal-peak sawtooth' };
const G_STD_S = 9.80665;
/** PLACEHOLDERS (the same invented table as src/analysis/durability.js, a test checks they agree): pulse length and rebound by what the product lands on. */
const DROP_SURFACES_S = { concrete: { pulse_ms: 1, restitution: 0.3 }, hardwood: { pulse_ms: 2, restitution: 0.3 }, carpet: { pulse_ms: 5, restitution: 0.1 }, padded: { pulse_ms: 10, restitution: 0.05 }, custom: { pulse_ms: null, restitution: 0.3 } };
/** The pulse a drop makes: v = sqrt(2 g H), velocity change (1 + e) v over the pulse time T, peak from the area of the shape (half sine pi dV / (2 T), sawtooth 2 dV / T). */
function dropPulseS(drop) {
  if (!drop) return null;
  const sf = DROP_SURFACES_S[drop.surface] || null, T = drop.pulse_ms > 0 ? drop.pulse_ms : sf && sf.pulse_ms ? sf.pulse_ms : 0, e = drop.restitution != null ? drop.restitution : sf ? sf.restitution : 0.3, shape = drop.shape || 'half_sine';
  if (!(T > 0) || !(drop.height_m > 0)) return null;
  const v = Math.sqrt(2 * G_STD_S * drop.height_m), dv = (1 + e) * v, a = (shape === 'sawtooth' ? 2 : Math.PI / 2) * dv / (T * 1e-3);
  return { peak_g: a / G_STD_S, pulse_ms: T, shape, v_ms: v, dv_ms: dv, restitution: e, placeholder: !(drop.pulse_ms > 0) };
}

// ───────────────────────── the shock response spectrum of a single-degree-of-freedom oscillator ─────────────────────────
/** Exact transition of (z, v) over a step dt for z'' + 2 zeta w z' + w^2 z = -(a0 + b tau) with the input linear in the step (a ramp-invariant recursion, Smallwood 1981). */
function oscStepper(w, zeta, dt) {
  const zw = zeta * w, wd = w * Math.sqrt(1 - zeta * zeta), e = Math.exp(-zw * dt), c = Math.cos(wd * dt), s = Math.sin(wd * dt), w2 = w * w, w3 = w2 * w;
  const a11 = e * (c + zw / wd * s), a12 = e * s / wd, a21 = -e * w2 / wd * s, a22 = e * (c - zw / wd * s);
  return (st, a0, a1) => {
    const b = (a1 - a0) / dt, zp0 = -a0 / w2 + 2 * zeta * b / w3, zp1 = -a1 / w2 + 2 * zeta * b / w3, vp = -b / w2, dz = st[0] - zp0, dv = st[1] - vp;
    st[0] = zp1 + a11 * dz + a12 * dv; st[1] = vp + a21 * dz + a22 * dv;
  };
}
/** The largest |alpha z + beta v| of the free decay that starts at (z0, v0): the damped sinusoid's extrema in closed form (tan(wd tau) = -P / Q), the first three and tau = 0. */
function freeMax(z0, v0, w, zeta, alpha, beta) {
  const zw = zeta * w, wd = w * Math.sqrt(1 - zeta * zeta), C = z0, D = (v0 + zw * z0) / wd, Cv = D * wd - zw * C, Dv = -C * wd - zw * D, Cy = alpha * C + beta * Cv, Dy = alpha * D + beta * Dv;
  const P = wd * Dy - zw * Cy, Q = -zw * Dy - wd * Cy, th0 = Math.atan2(-P, Q), val = (th) => Math.abs(Math.exp(-zw * th / wd) * (Cy * Math.cos(th) + Dy * Math.sin(th)));
  let best = Math.abs(Cy), th = th0; while (th < 0) th += Math.PI;
  for (let k = 0; k < 3; k++) best = Math.max(best, val(th + k * Math.PI));
  return best;
}
/** Peak of a sampled signal with a parabola through the three samples around each local extremum (the error is fourth order in the step). */
function peakOf(y, from = 0, to = y.length - 1) {
  let best = 0;
  for (let k = from; k <= to; k++) {
    const a = Math.abs(y[k]); if (a > best) best = a;
    if (k > from && k < to) { const l = Math.abs(y[k - 1]), r = Math.abs(y[k + 1]); if (a >= l && a >= r) { const den = l - 2 * a + r; if (den < 0) { const p = a - 0.125 * (r - l) * (r - l) / den; if (p > best) best = p; } } }
  }
  return best;
}
/**
 * The SRS of one frequency for a pulse of shape `shape` and duration T (s), unit amplitude, damping ratio zeta: the maximax relative displacement z (s^2 per unit input), its
 * pseudo-acceleration w^2 z (g per g, dimensionless), the maximax absolute acceleration (g per g), and the primary (during the pulse) and residual (after it) peaks of z. The
 * primary phase is stepped exactly for the pulse sampled linearly (steps of at most 0.05 rad of the oscillator and 1/256 of the pulse), the residual is the free decay in closed form.
 */
function srsOf(shape, T, f, zeta) {
  const w = 2 * Math.PI * f, w2 = w * w, fn = PULSE_FN[shape] || PULSE_FN.half_sine, n = Math.min(40000, Math.max(256, Math.ceil(T * w / 0.05))), dt = T / n, step = oscStepper(w, zeta, dt);
  const st = [0, 0], zs = new Float64Array(n + 1), as = new Float64Array(n + 1); let a0 = 0;
  for (let k = 1; k <= n; k++) { const a1 = fn(k / n); step(st, a0, a1); a0 = a1; zs[k] = st[0]; as[k] = -(2 * zeta * w * st[1] + w2 * st[0]); }
  const zPrim = peakOf(zs), aPrim = peakOf(as), zRes = freeMax(st[0], st[1], w, zeta, 1, 0), aRes = freeMax(st[0], st[1], w, zeta, -w2, -2 * zeta * w);
  const z = Math.max(zPrim, zRes);
  return { z, pseudo: w2 * z, abs: Math.max(aPrim, aRes), primary: w2 * zPrim, residual: w2 * zRes, f };
}
/** A time grid shared by the modes of one pulse: steps that divide the pulse, fine enough for the highest mode, long enough for the lowest one to ring through. */
function historyGrid(T, fMin, fMax) {
  let m = Math.ceil(T / Math.min(T / 200, 1 / (40 * fMax))), tEnd = T + 2 / Math.max(fMin, 1e-3);
  m = Math.max(m, 32); let n = m + Math.ceil((tEnd - T) / (T / m));
  if (n > HISTORY_SAMPLES_MAX) { const scale = HISTORY_SAMPLES_MAX / n; m = Math.max(32, Math.floor(m * scale)); n = m + Math.ceil((tEnd - T) / (T / m)); }
  return { m, n: Math.min(n, HISTORY_SAMPLES_MAX), dt: T / m, T };
}
/** The relative displacement z(t) (s^2 per unit input) and the absolute acceleration x(t) = -(2 zeta w z' + w^2 z) (g per g) of a mode on a grid from historyGrid. */
function modalHistory(shape, f, zeta, grid, withAbs = false) {
  const w = 2 * Math.PI * f, fn = PULSE_FN[shape] || PULSE_FN.half_sine, step = oscStepper(w, zeta, grid.dt), st = [0, 0], z = new Float64Array(grid.n + 1), x = withAbs ? new Float64Array(grid.n + 1) : null; let a0 = 0;
  for (let k = 1; k <= grid.n; k++) { const a1 = k <= grid.m ? fn(k / grid.m) : 0; step(st, a0, a1); a0 = a1; z[k] = st[0]; if (x) x[k] = -(2 * zeta * w * st[1] + w * w * st[0]); }
  return { z, x };
}
const pulseSamples = (shape, grid) => { const fn = PULSE_FN[shape] || PULSE_FN.half_sine, a = new Float64Array(grid.n + 1); for (let k = 0; k <= grid.m; k++) a[k] = fn(k / grid.m); return a; };
/** The peak absolute acceleration (g per g of input) at a point from its modal factors cs[k] = phi_k(point) x Gamma_k: a(t) x (1 - sum cs) (the rigid remainder of the truncated modes) plus sum cs[k] x_k(t). hists[k] from modalHistory(..., true) or null. */
function absSum(cs, hists, aIn, grid) {
  const rem = 1 - cs.reduce((a, b) => a + b, 0), sum = new Float64Array(grid.n + 1);
  for (let t = 0; t <= grid.n; t++) sum[t] = rem * aIn[t];
  for (let k = 0; k < cs.length; k++) { const hk = hists[k]; if (!hk || !cs[k]) continue; for (let t = 0; t <= grid.n; t++) sum[t] += cs[k] * hk.x[t]; }
  return { peak: peakOf(sum), rem };
}
/** The same for a list of terms [{ f, c }] (T in seconds, Q the amplification): { history: the exact peak, srss: the SRSS of the modal absolute-acceleration maxima and the remainder, remainder }. */
function modalAbsPeak(terms, shape, T, Q) {
  const zeta = 1 / (2 * Q), fs = terms.map((t) => t.f), grid = historyGrid(T, Math.min(...fs), Math.max(...fs)), hists = terms.map((t) => modalHistory(shape, t.f, zeta, grid, true)), cs = terms.map((t) => t.c), ab = absSum(cs, hists, pulseSamples(shape, grid), grid);
  return { history: ab.peak, srss: combineValues([...terms.map((t) => Math.abs(t.c) * srsOf(shape, T, t.f, zeta).abs), ab.rem], 'srss'), remainder: ab.rem };
}
/** Combine magnitudes of modal contributions: SRSS (root of the sum of squares) or NRL (the largest plus the SRSS of the others). */
function combineValues(vals, method) {
  let m = 0, ss = 0; for (const v of vals) { const a = Math.abs(v); ss += a * a; if (a > m) m = a; }
  return method === 'nrl' ? m + Math.sqrt(Math.max(0, ss - m * m)) : Math.sqrt(ss);
}
/**
 * The peak of a response R(t) = sum_i c_i z_i(t) made of modes (terms [{ f, c }], c = the modal factor Gamma_i x shape value, in the units of z): the SRSS and NRL of the modal
 * maximax values, the sum of their absolute values (the upper bound), and the exact peak of the time-history sum. T in seconds, Q the amplification (zeta = 1 / 2Q).
 */
function modalPeak(terms, shape, T, Q, method = 'srss') {
  const zeta = 1 / (2 * Q), mx = terms.map((t) => Math.abs(t.c) * srsOf(shape, T, t.f, zeta).z), fs = terms.map((t) => t.f), grid = historyGrid(T, Math.min(...fs), Math.max(...fs)), hist = terms.map((t) => modalHistory(shape, t.f, zeta, grid).z), sum = new Float64Array(grid.n + 1);
  hist.forEach((h, i) => { for (let k = 0; k <= grid.n; k++) sum[k] += terms[i].c * h[k]; });
  return { srss: combineValues(mx, 'srss'), nrl: combineValues(mx, 'nrl'), combined: combineValues(mx, method), abssum: mx.reduce((a, b) => a + b, 0), history: peakOf(sum), modal: mx, steps: grid.n, dt: grid.dt };
}

// ───────────────────────── flags: the same rules as src/analysis/risk.js (a test checks they agree) ─────────────────────────
const clampS = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const SHOCK_MARGIN_CAP = 1000;
const capMarginS = (m) => (Number.isFinite(m) ? clampS(m, -SHOCK_MARGIN_CAP, SHOCK_MARGIN_CAP) : SHOCK_MARGIN_CAP);
const listOf = (arr, n = 5) => (arr.length <= n ? arr.join(', ') : `${arr.slice(0, n).join(', ')} and ${arr.length - n} more`);
const cleanIdS = (s) => { const c = String(s).replace(/[^\w.:-]/g, '_'); if (c.length <= 80) return c; let h = 2166136261; for (let i = 0; i < c.length; i++) { h ^= c.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return c.slice(0, 71) + '_' + h.toString(36).slice(0, 8); }; // a long id keeps its head and gets a hash of the whole, so two long part names never collide
const DAF_CAPTURE_FLOOR = 1e-3;           // below this share of the mass along an axis nothing responds there: the stress and its ratio are numerical noise, so no amplification is stated
const fmtG = (g) => (g >= 100 ? g.toFixed(0) : g.toFixed(1));
const fmtMs = (ms) => (+ms.toPrecision(3)).toString();
const partCentre = (c) => { const bx = c.box ? c.box : c.cyl ? (() => { const y = c.cyl, [u, v] = y.c, r = y.r; return y.axis === 'y' ? [u - r, u + r, y.a0, y.a1, v - r, v + r] : y.axis === 'z' ? [u - r, u + r, v - r, v + r, y.a0, y.a1] : [y.a0, y.a1, u - r, u + r, v - r, v + r]; })() : null; return bx ? [0, 1, 2].map((q) => (bx[2 * q] + bx[2 * q + 1]) / 2) : null; };

// ───────────────────────── the run (in the Worker) ─────────────────────────
const SHOCK_ASSUMPTIONS = [
  'Linear elastic response about the unloaded shape on the voxel stiffness of Structural, the masses and cradles of Modes and vibration: small displacements, no preload stiffening, bonded contacts where bodies touch, isotropic material. Nothing yields, rebounds or buckles in the model: the stress is what a linear model would read.',
  'The input is a base acceleration pulse (a half sine, or a terminal-peak sawtooth, of the stated peak and duration) applied to the clamped faces in one axis at a time; the pulse shapes, durations, drop surfaces and the amplification Q are stated assumptions (placeholders when they come from a preset), not measurements. A drop pulse is a rigid-body momentum estimate: v = sqrt(2 g H), velocity change (1 + e) v spread over the stated pulse time.',
  'Each mode is a single-degree-of-freedom oscillator with damping ratio 1 / (2 Q); Q is one value for every mode and an assumption (default 10) until you state a measured one. The SRS is the exact maximax response (during and after the pulse) to the pulse sampled linearly; the primary-phase peaks are interpolated by a parabola, the residual in closed form.',
  'Stress by mode superposition, combined per stress component by SRSS (modes assumed uncorrelated) or by the NRL rule: SRSS is not an upper bound (same-sign modal contributions add algebraically, so SRSS of a rigidly responding structure is below the true static stress); the exact time-history sum at the critical node is reported next to it and the larger of the two sets the safety factor. The amplification factor compares the shock combination with the SAME combination of the same modes at SRS = 1, so it is 1 for a structure that rides along with the pulse; it is not a ratio to a separate static solve.',
  'Only the modes computed take part: the part of the mass they do not move (the capture is reported per axis; below 80 % is a data-gap flag) responds as a rigid remainder for accelerations and not at all for stresses, so the stress is an underestimate when the capture is low (more modes, or a finer grid).',
  'Peak acceleration at a part is the exact peak of the modal time-history sum at the part (a cradle spring-mounted part: its own degree of freedom; a rigidly lumped part: the mean over the nodes it bears on) including the rigid remainder of the truncated modes; it is the peak in the axis of the pulse, the worst of the three axes is reported with its axis. The shock rating of a part (shock_limit_g) is your datasheet value; no value is a data-gap flag, never a default.',
  'The dynamic amplification is the judged stress over the stress of the same truncated modes at SRS = 1 (SRSS), not over the full static solution, so it is a ratio against a reference that is about 0.8 times the true static stress for a long pulse and falls far below 1 for a pulse so short that the modes not kept carry the stress; Fatigue therefore never lowers the shot stress with it (a factor below 1 is replaced by 1), and a pulse with mass capture below 80 % is not trusted to lower anything. The time history ends the sawtooth with a ramp to zero over one time step, where the SRS drops instantly (a conservative bias of about 0.5 % of the peak).',
  'Stress recovery as in Structural: element-centre tensors fitted over 2 voxels at the nodes; voxel stair-steps inflate stress at edges and corners, so a peak on the surface is an edge artefact likely and the Alloy Runner (A4) is for final numbers. Material strength is the static yield (or tensile) strength: no strain-rate effect is taken into account (plastics are stronger and more brittle at shock rates).',
];

async function runShock(input, ctx) {
  const { settings, warnings: sw } = shockSettingsOf(input), warnings = [...sw], flags = [], setup = input.setup, duty = (setup.conditions && setup.conditions.duty) || null;
  const Q = settings.q_factor, zeta = 1 / (2 * Q), dutyPlaceholder = !duty || duty.placeholder !== false, sf = duty && duty.safety_factor > 0 ? duty.safety_factor : 3, nrl = settings.combine === 'nrl';
  const gapFlag = (id, why, fix, level = 'medium', where = [0, 0, 0], body = '') => flags.push({ id: cleanIdS(`gap:${id}`), mechanism: 'data_gap', severity: level, body, where, metric: 'data', value: null, limit: null, margin: null, why: String(why).slice(0, 400), fix: { text: fix, proposals: [] }, confidence: 'low' });
  // ── the pulses from the duty profile: the recoil pulse (shots) and the drop; a missing one is a data gap, never a default
  const pulses = [];
  if (!duty) gapFlag('duty', 'There is no duty profile, so there is no recoil pulse and no drop: nothing was evaluated.', 'Set the duty profile (Analyze > Duty profile): the recoil peak and pulse length, and a drop height and surface; presets are labelled placeholders.', 'high');
  else {
    if (duty.shots && duty.shots.peak_g > 0 && duty.shots.pulse_ms > 0) pulses.push({ id: 'recoil', label: `recoil ${fmtG(duty.shots.peak_g)} g, ${fmtMs(duty.shots.pulse_ms)} ms ${PULSE_WORD[duty.shots.shape || 'half_sine']}`, short: 'recoil', shape: duty.shots.shape || 'half_sine', peak_g: duty.shots.peak_g, T_ms: duty.shots.pulse_ms, placeholder: dutyPlaceholder, source: 'the duty profile (shots)' });
    else gapFlag('recoil-pulse', 'The duty profile has no recoil pulse (a peak of 0 g or no pulse length), so the shot shock was not evaluated.', 'Enter the recoil peak (g) and pulse length (ms) of one shot in the duty profile.', 'low');
    const dp = duty.drop ? dropPulseS(duty.drop) : null;
    if (dp) pulses.push({ id: 'drop', label: `drop ${duty.drop.height_m} m onto ${duty.drop.surface}: ${fmtG(dp.peak_g)} g, ${fmtMs(dp.pulse_ms)} ms ${PULSE_WORD[dp.shape]}`, short: 'drop', shape: dp.shape, peak_g: dp.peak_g, T_ms: dp.pulse_ms, placeholder: dutyPlaceholder || dp.placeholder, source: dp.placeholder ? 'a drop height and a surface table of invented pulse lengths (placeholders)' : 'a drop height and your pulse length', drop: dp });
    else if (duty.drop) gapFlag('drop-pulse', 'The drop in the duty profile has no usable pulse (a custom surface needs the pulse length, ms), so the drop shock was not evaluated.', 'Enter the pulse length (ms) of the drop, or choose a surface.', 'low');
    else gapFlag('drop', 'The duty profile has no drop (height and surface), so the drop shock was not evaluated; only the recoil pulse was.', 'Add a drop to the duty profile (Analyze > Duty profile > add a drop): a height and what it lands on; the surface table is a placeholder.', 'low');
  }
  if (!pulses.length) {
    const ctr = [0, 0, 0];
    return { summary: [{ metric: 'pulses_evaluated', value: 0, unit: '' }], fields: [], warnings: [...warnings, 'No pulse to evaluate: the modal solve was skipped.'], flags: flags.map((f) => ({ ...f, where: ctr })), pulses: [], series: [], validity: 'estimate' };
  }
  const sol = await solveModes(input, ctx, settings, warnings);
  if (sol.noRho) {
    const { noRho, model } = sol, ctr = [0, 1, 2].map((c) => model.bb.lo[c] / 2 + model.bb.hi[c] / 2);
    gapFlag('density', `${listOf(noRho.map((o) => o.name))} ${noRho.length === 1 ? 'has' : 'have'} no material density (rho), so there is no mass and no mode can be computed; nothing was solved.`, 'Set the material (with its density) on every body, then run this again.', 'high', ctr, noRho[0].name);
    return { summary: [{ metric: 'voxel_size', value: model.h, unit: 'mm' }, { metric: 'active_voxels', value: model.ne, unit: '' }], fields: [], warnings: [...warnings, `Body without density: ${noRho.map((o) => o.name).join(', ')}. The eigen solve was skipped.`], flags, pulses: [], series: [], validity: 'estimate' };
  }
  const { model, asm, eig, opts, gpu, backendLabel, tVox, tSolve, freqs, part, nm } = sol, { grid, owners, h } = model, nd = model.nd, nn = model.nn;
  const centre = [0, 1, 2].map((c) => model.bb.lo[c] / 2 + model.bb.hi[c] / 2), setupBodies = setup.bodies, T0 = Date.now();
  // data gaps of the model (the same ones Modes and vibration reports)
  if (asm.noMass.length) gapFlag('component-mass', `PCB parts without a mass (mass_g): ${listOf(asm.noMass)}; their mass is missing from the modes, so the frequencies are too high and their acceleration is not computed.`, 'Set the mass in grams on the PCB parts (Layers > PCB parts), then run this again.', 'medium', centre);
  if (asm.noClass.length) gapFlag('stiffness-class', `PCB parts without a stiffness class: ${listOf(asm.noClass)}; they are lumped rigidly on the faces they bear on, so they cannot rattle on a cradle and their acceleration is that of the shell there.`, 'Set the stiffness class (rigid, compliant or flexible) on the PCB parts; the class values are placeholders until you measure the cradle.', 'low', centre);
  { const asmd = owners.slice(1).filter((o) => o.assumed); if (asmd.length) gapFlag('material', `${listOf(asmd.map((o) => o.name))} ${asmd.length === 1 ? 'has' : 'have'} no material, so a stand-in stiffness and density are assumed and the response is only as good as that guess.`, 'Assign a material (Objects > Material) to each body, then run this again.', 'medium', centre); }
  const qualE = [], qualBase = [];
  for (const o of owners.slice(1)) { const b = setupBodies.find((x) => x.name === o.name); if (b) qualE.push(b.material.quality.E, b.material.quality.rho); }
  qualBase.push(...qualE); if (settings.q_source === 'assumed') qualBase.push('estimate'); if (asm.springs.length) qualBase.push('estimate'); // Q assumed, placeholder cradle stiffness
  const confOf = (p, extra = []) => confidenceFor('estimate', [...qualBase, ...(p && p.placeholder ? ['estimate'] : []), ...extra]);
  if (settings.q_source === 'assumed') warnings.push(`Q = ${Q} is an assumption (the default is ${DEFAULT_Q}); measure the amplification of your own part and state it (Q source: measured) to move the confidence off low.`);
  for (const p of pulses) if (p.placeholder) warnings.push(`Pulse "${p.short}" comes from ${p.source}${dutyPlaceholder ? '; the duty profile is a placeholder preset or not marked as measured' : ''}: replace it with a measured pulse before reading anything here as more than a ranking.`);
  // ── the SRS of every mode for every pulse
  const fs = freqs.filter((f) => f > 0), fMin = Math.min(...fs), fMax = Math.max(...fs);
  const srs = pulses.map((p) => freqs.map((f) => (f > 0 ? srsOf(p.shape, p.T_ms * 1e-3, f, zeta) : { z: 0, pseudo: 0, abs: 0, primary: 0, residual: 0, f })));
  ctx.progress(0.84);
  // ── the stress of each mode, combined per pulse and axis
  const AccT = nn > 60000 ? Float32Array : Float64Array, mk = () => ({ ss: new AccT(6 * nn), mx: nrl ? new AccT(6 * nn) : null });
  const accSh = pulses.map(() => [mk(), mk(), mk()]), accSt = pulses.map(() => [mk(), mk(), mk()]), modeSig = new Map();
  const add = (acc, i, v) => { const a = Math.abs(v); acc.ss[i] += a * a; if (acc.mx && a > acc.mx[i]) acc.mx[i] = a; };
  const read = (acc, i) => { const ss = acc.ss[i]; if (!nrl) return Math.sqrt(ss); const m = acc.mx[i]; return m + Math.sqrt(Math.max(0, ss - m * m)); };
  for (let k = 0; k < nm; k++) {
    const f = freqs[k]; if (!(f > 0)) continue;
    if (ctx.signal.aborted) throw new Error('cancelled');
    const w = TWO_PI * f, sig = elementStresses(model, eig.vectors[k].subarray(0, nd)), sigN = recoverNodal(model, sig, settings.smooth_voxels); modeSig.set(k, sigN);
    pulses.forEach((p, pi) => { for (let d = 0; d < 3; d++) {
      const gam = part[k].gamma[d]; if (!gam) continue;
      const base = gam * p.peak_g * G_MMS2 / (w * w), amp = srs[pi][k].pseudo, A1 = accSh[pi][d], A2 = accSt[pi][d];
      for (let i = 0; i < 6 * nn; i++) { const v = base * sigN[i]; if (v !== 0) { add(A2, i, v); add(A1, i, v * amp); } }
    } });
    ctx.progress(0.84 + 0.08 * (k + 1) / nm);
  }
  const vmOf = (acc) => { const v = new Float32Array(nn), s = new Float64Array(6); let best = 0, bq = -1; for (let q = 0; q < nn; q++) { for (let t = 0; t < 6; t++) s[t] = read(acc, 6 * q + t); v[q] = vonMises(s); if (v[q] > best) { best = v[q]; bq = q; } } return { v, peak: best, q: bq }; };
  const bodyOfNode = (q) => owners[model.nodeOwner[q]];
  const strengthOf = (o) => { const b = setupBodies.find((x) => x.name === o.name), il = b && b.material.props.interlayer_factor > 0 ? Math.min(1, b.material.props.interlayer_factor) : 1; return o.strength > 0 ? o.strength * il : 0; };
  // ── per pulse: the evaluated axis, the peak stress, the amplification, the time-history check at the critical node, the part accelerations
  const axisWord = 'xyz', results = [], fields = [], series = [], rows = [];
  const comps = ((setup.pcb && setup.pcb.components) || []).filter((c) => (c.role || 'component') === 'component' || c.role === 'board');
  const partsAt = [...asm.springs.map((s, i) => ({ name: s.name, kind: 'spring', idx: i, comp: s.comp, mass_g: s.mass_g, cls: s.cls })), ...asm.rigid.map((r) => ({ name: r.name, kind: 'rigid', nodeIdx: r.nodeIdx, comp: r.comp, mass_g: r.mass_g, cls: r.cls }))];
  const phiAt = (k, pt, d) => { const v = eig.vectors[k]; if (pt.kind === 'spring') return v[asm.springs[pt.idx].base + d]; let a = 0; for (const q of pt.nodeIdx) a += v[3 * q + d]; return a / pt.nodeIdx.length; };
  for (let pi = 0; pi < pulses.length; pi++) {
    const p = pulses[pi], T = p.T_ms * 1e-3, sh = [0, 1, 2].map((d) => vmOf(accSh[pi][d])), st = [0, 1, 2].map((d) => vmOf(accSt[pi][d]));
    const capture = [0, 1, 2].map((d) => part.reduce((a, x) => a + x.eff[d], 0));
    let axis = settings.axis === 'worst' ? sh.reduce((bi, s, i) => (s.peak > sh[bi].peak ? i : bi), 0) : 'xyz'.indexOf(settings.axis);
    const S = sh[axis], Sstat = st[axis], bq = S.q, o = bq >= 0 ? bodyOfNode(bq) : null, at = bq >= 0 ? nodePosOf(model, bq) : centre, responds = capture[axis] >= DAF_CAPTURE_FLOOR;
    // the time history at the critical node: sigma(t) = sum_k q_k(t) sigma_k, von Mises of that state
    const grid2 = historyGrid(T, fMin, fMax), zh = freqs.map((f) => (f > 0 ? modalHistory(p.shape, f, zeta, grid2, true) : null)), s6 = new Float64Array(6); let hist = 0;
    if (bq >= 0) { const vmh = new Float64Array(grid2.n + 1); for (let t = 0; t <= grid2.n; t++) { s6.fill(0); for (let k = 0; k < nm; k++) { if (!zh[k] || !part[k].gamma[axis]) continue; const qk = part[k].gamma[axis] * p.peak_g * G_MMS2 * zh[k].z[t], sg = modeSig.get(k); for (let c = 0; c < 6; c++) s6[c] += qk * sg[6 * bq + c]; } vmh[t] = vonMises(s6); } hist = peakOf(vmh); }
    ctx.progress(0.92 + 0.05 * (pi + 0.5) / pulses.length);
    // the contribution of each mode at the critical node: the dominant mode
    const contrib = freqs.map((f, k) => { if (!(f > 0) || bq < 0 || !part[k].gamma[axis]) return 0; const w = TWO_PI * f, base = part[k].gamma[axis] * p.peak_g * G_MMS2 / (w * w) * srs[pi][k].pseudo, sg = modeSig.get(k); for (let c = 0; c < 6; c++) s6[c] = base * sg[6 * bq + c]; return vonMises(s6); });
    const dom = contrib.reduce((bi, c, i) => (c > contrib[bi] ? i : bi), 0);
    const stressUsed = Math.max(S.peak, hist), strength = o ? strengthOf(o) : 0, margin = strength > 0 && stressUsed > 0 ? strength / stressUsed : null, edge = bq >= 0 && model.onSurface[bq] === 1, daf = responds && Sstat.peak > 0 ? S.peak / Sstat.peak : 0; // the SRSS (or NRL) combination over the SRS = 1 combination of the same modes: a pure dynamics ratio; the time history is reported next to it as shock_<id>_srss_over_history (the judged stress can be higher)
    // peak acceleration at each part, in every axis (the worst is reported): the exact time-history sum plus the rigid remainder, and the SRSS of the same terms for comparison
    const aIn = pulseSamples(p.shape, grid2), partRows = [];
    for (const pt of partsAt) {
      const per = [0, 1, 2].map((d) => {
        const cs = freqs.map((f, k) => (f > 0 ? phiAt(k, pt, d) * part[k].gamma[d] : 0)), ab = absSum(cs, zh, aIn, grid2), srssA = combineValues([...cs.map((c, k) => c * srs[pi][k].abs), ab.rem], 'srss');
        return { d, g: ab.peak * p.peak_g, srss_g: srssA * p.peak_g, remainder: ab.rem };
      });
      const w = per.reduce((a, b) => (b.g > a.g ? b : a), per[0]), lim = pt.comp.shock_limit_g > 0 ? pt.comp.shock_limit_g : null;
      partRows.push({ name: pt.name, accel_g: +w.g.toPrecision(5), srss_g: +w.srss_g.toPrecision(5), axis: axisWord[w.d], limit_g: lim, margin: lim ? +capMarginS(lim / Math.max(w.g, 1e-9)).toPrecision(4) : null, class: pt.cls, mass_g: pt.mass_g, where: partCentre(pt.comp) || centre });
    }
    // the SRS curve of this pulse with the modes marked
    const fLo = Math.max(1, Math.min(0.05 / T, fMin / 3)), fHi = Math.min(200000, Math.max(40 / T, 2 * fMax)), np = 72, xs = [], ys = [];
    for (let i = 0; i < np; i++) { const f = fLo * Math.pow(fHi / fLo, i / (np - 1)); xs.push(+f.toPrecision(5)); ys.push(+srsOf(p.shape, T, f, zeta).pseudo.toPrecision(5)); }
    series.push({ name: `SRS, ${p.short}: ${PULSE_WORD[p.shape]} ${fmtMs(p.T_ms)} ms, Q ${Q}`, x: 'frequency (Hz)', y: 'peak response over peak input (pseudo-acceleration, g per g)', xs, ys, scale: 'logx', marks: freqs.map((f, k) => ({ x: +f.toPrecision(5), label: String(k + 1) })).filter((m) => m.x >= fLo && m.x <= fHi).slice(0, 24) });
    // fields: the peak stress (one colour scale per field)
    const gridInfo = { origin: grid.origin, h, dims: grid.dims, active: model.ne, budget: model.budget };
    for (const bd of model.bodies) {
      const nv = bd.positions.length / 3, a = new Float32Array(nv);
      for (let i = 0; i < nv; i++) { const v = sampleNodal(model, S.v, 1, bd.positions[3 * i], bd.positions[3 * i + 1], bd.positions[3 * i + 2]); a[i] = v ? v[0] : 0; }
      fields.push({ name: `shock_stress_${p.id}:${bd.name}`, unit: 'MPa', kind: 'surface', body: bd.name, data: a, grid: gridInfo, label: `shock stress · ${p.short} · ${axisWord[axis]} axis · ${bd.name}`, note: `${nrl ? 'NRL' : 'SRSS'} combined von Mises stress of ${p.label}, ${axisWord[axis]} axis, Q ${Q}. The colour scale covers values interpolated to the mesh vertices; the peak in the flag and the pulse table is the voxel peak, which can be higher, so the two need not match.` });
    }
    const amps = freqs.map((f, k) => ({ index: k + 1, f_hz: +f.toPrecision(6), eff: +Math.max(...part[k].eff).toPrecision(4), amp: +srs[pi][k].pseudo.toPrecision(4), abs: +srs[pi][k].abs.toPrecision(4), part: null }));
    const R = (metric, value, unit = '', where) => rows.push({ metric, value: Number.isFinite(value) ? value : 0, unit, ...(where ? { where } : {}) });
    R(`shock_${p.id}_peak_g`, p.peak_g, 'g'); R(`shock_${p.id}_pulse_ms`, p.T_ms, 'ms'); R(`shock_${p.id}_axis`, axis, '');
    R(`shock_${p.id}_stress_peak`, +S.peak.toPrecision(5), 'MPa', at); R(`shock_${p.id}_stress_history`, +hist.toPrecision(5), 'MPa', at); R(`shock_${p.id}_stress_static`, +Sstat.peak.toPrecision(5), 'MPa'); if (responds) R(`dynamic_amplification_${p.id}`, +daf.toPrecision(5), ''); // withheld where the axis carries no mass: a ratio of two noise values is not an amplification
    if (margin !== null) R(`shock_${p.id}_safety_factor`, +capMarginS(margin).toPrecision(4), '', at);
    R(`shock_${p.id}_dominant_mode`, +freqs[dom].toPrecision(6), 'Hz'); R(`shock_${p.id}_srss_over_history`, hist > 0 ? +(S.peak / hist).toPrecision(4) : 0, ''); R(`shock_${p.id}_mass_capture`, +capture[axis].toPrecision(4), ''); R(`shock_${p.id}_converged`, Math.max(...eig.residuals.slice(0, nm)) <= STRESS_RESIDUAL_LIMIT ? 1 : 0, '');
    const slugs = new Set(); for (const r of partRows) R(`part_accel_${p.id}`.slice(0, 28) + `.${ownName(slugs, r.name, 30)}`, r.accel_g, 'g', r.where);
    results.push({ p, pi, axis, responds, S, Sstat, daf, hist, bq, o, at, strength, margin, stressUsed, edge, dom, capture, partRows, amps, fLo, fHi });
  }
  // ── the comparison with Structural's constant-g result, when it has been run with the recoil preset on this design
  const a3 = input.upstream && input.upstream['xyz.mdhv.structural/structural'];
  const a3Row = (m) => { const r = a3 && a3.summary && a3.summary.find((x) => x.metric === m); return r ? r.value : null; };
  const a3Preset = input.project && input.project.ext && input.project.ext['xyz.mdhv.structural'] && input.project.ext['xyz.mdhv.structural'].settings && input.project.ext['xyz.mdhv.structural'].settings.preset;
  let a3Info = null;
  if (a3 && a3Preset === 'recoil' && a3Row('preset_acceleration_g') > 0 && a3Row('max_von_mises') > 0) {
    const rr = results.find((r) => r.p.id === 'recoil');
    if (rr) { const stat = a3Row('max_von_mises') * rr.p.peak_g / a3Row('preset_acceleration_g'); a3Info = { static_mpa: stat, ratio: rr.S.peak / stat, g: a3Row('preset_acceleration_g') }; rows.push({ metric: 'shock_recoil_over_a3_static', value: +a3Info.ratio.toPrecision(4), unit: '' }, { metric: 'a3_static_stress_at_pulse_g', value: +stat.toPrecision(5), unit: 'MPa' }); }
  }
  // ── flags
  const stiffenAt = (body, at) => stiffenProposals(input, body, at, 'the point of largest shock stress');
  const limitless = partsAt.filter((pt) => !(pt.comp.shock_limit_g > 0)).map((pt) => pt.name);
  for (const r of results) {
    const { p } = r, axw = axisWord[r.axis], pre0 = `${p.short} (${fmtG(p.peak_g)} g, ${fmtMs(p.T_ms)} ms ${PULSE_WORD[p.shape]})`, pre = `${pre0}, along ${axw}`, body = r.o ? r.o.name : '', domMode = r.dom + 1, domF = freqs[r.dom], fT = domF * p.T_ms * 1e-3;
    if (!r.responds) gapFlag(`no-response:${p.id}`, `${p.short}: the modes computed carry almost no mass along ${axw} (${(100 * r.capture[r.axis]).toExponential(1)} of it), so nothing responds on that axis and no stress or amplification is stated for it.`, 'Choose the axis the pulse acts along (Analyze > Shock settings) or leave it on the worst of the three.', 'low', centre);
    if (r.responds && r.o && !(r.strength > 0)) gapFlag(`strength:${cleanIdS(r.o.name)}`, `Body "${r.o.name}" carries the peak shock stress but its material (${r.o.material}) has no yield or tensile strength, so no safety factor is computed for it.`, 'Pick a material with a yield or tensile strength for this body (Materials); a missing strength is never replaced by a default.', 'medium', r.at, r.o.name);
    // 1. the shock stress margin
    if (r.margin !== null && r.margin < 10) {
      const bm = setupBodies.find((x) => x.name === body), qStrength = bm && (bm.material.quality.yield_strength || bm.material.quality.tensile_strength);
      let c = confOf(p, [qStrength]); if (r.edge) c = stepDownConf(c);
      if (Math.max(...eig.residuals) > STRESS_RESIDUAL_LIMIT || r.capture[r.axis] < MASS_CAPTURE_MIN) c = 'low';
      const margin = capMarginS(r.margin), histNote = r.hist > r.S.peak * 1.05 ? ` The time-history sum at that point (${r.hist.toFixed(1)} MPa) is above the ${nrl ? 'NRL' : 'SRSS'} value (${r.S.peak.toFixed(1)} MPa) and is the one used.` : '';
      flags.push({ id: cleanIdS(`shock:stress:${p.id}`), mechanism: 'shock', severity: severityOf(margin, sf), body, where: r.at, metric: 'shock_stress_margin', value: +r.stressUsed.toPrecision(4), limit: +r.strength.toPrecision(4), margin: +margin.toPrecision(4),
        why: `${pre}: the peak shock stress of ${r.stressUsed.toFixed(1)} MPa on ${body} is ${margin < 1 ? 'above' : (100 / margin).toFixed(0) + ' % of'} the ${r.o.strengthKind} of ${r.strength.toFixed(0)} MPa (safety factor ${margin.toFixed(2)}, ${r.daf.toFixed(2)} times the quasi-static stress).`,
        fix: { text: `${r.edge ? 'An edge artefact is likely at this point: confirm with the Alloy Runner (A4). ' : ''}${histNote.trim()}${histNote || r.edge ? ' ' : ''}Lower the peak stress at the point shown: a thicker wall or a rib there, a larger radius (no fillet operation exists, model it by hand), or less shock at the mount. Q = ${Q} (${settings.q_source}), the pulse (${p.source}) and the static strength (no strain-rate effect) are the assumptions behind the number.${r.capture[r.axis] < MASS_CAPTURE_MIN ? ` The modes kept hold only ${(100 * r.capture[r.axis]).toFixed(0)} % of the mass along ${axw}, so the stress is probably low.` : ''}`, proposals: stiffenAt(body, r.at) }, confidence: c });
    }
    // 2. the dynamic amplification (a mode close to resonance with the pulse)
    const limit = settings.daf_limit, dmargin = r.daf > 0 ? capMarginS(limit / r.daf) : SHOCK_MARGIN_CAP;
    const capConf = (c, d = r.axis) => (Math.max(...eig.residuals) > STRESS_RESIDUAL_LIMIT || r.capture[d] < MASS_CAPTURE_MIN ? 'low' : c); // a stalled eigen solve or a truncated modal basis caps every flag of this pulse
    if (r.responds && r.daf > 0 && dmargin < DAF_EMIT_MARGIN) {
      const pkN = peakNodeOf(eig.vectors[r.dom], model), pkBody = bodyOfNode(pkN).name;
      const cDaf = capConf(confOf(p));
      flags.push({ id: cleanIdS(`shock:amplification:${p.id}`), mechanism: 'shock', severity: severityOf(dmargin, sf), body: pkBody, where: nodePosOf(model, pkN), metric: 'dynamic_amplification', value: +r.daf.toPrecision(4), limit, margin: +dmargin.toPrecision(4),
        why: `${pre}: the pulse is amplified ${r.daf.toFixed(2)} times over the quasi-static stress (limit ${limit}); mode ${domMode} at ${domF.toFixed(0)} Hz dominates with f x T = ${fT.toFixed(2)}, a mode close to resonance with the pulse${a3Info && p.id === 'recoil' ? `; the shock stress is ${a3Info.ratio.toFixed(2)} times Structural's constant-g stress at the same g` : ''}.`,
        fix: { text: `Move the dominant mode out of the amplifying range (f x T between about 0.3 and 2 for a half sine; here ${fT.toFixed(2)}): stiffen the structure to raise it above about ${(2 / (p.T_ms * 1e-3)).toFixed(0)} Hz, where it simply rides along (amplification near 1), or make it softer than about ${(0.3 / (p.T_ms * 1e-3)).toFixed(0)} Hz so it isolates (a softer mount, not a typed op here). Q = ${Q} (${settings.q_source}) and the pulse are assumptions.`, proposals: stiffenAt(body || pkBody, r.at) }, confidence: cDaf });
    }
    // 3. the acceleration at each part against its rating
    for (const pr of r.partRows) {
      if (pr.limit_g == null) continue;
      const margin = capMarginS(pr.margin); if (margin >= 10) continue; // the shared bands: emitted up to margin 10 (low), every part is in the table
      const comp = comps.find((c) => c.name === pr.name), cr = comp && comp.cradle, sp = asm.springs.find((s) => s.name === pr.name), fpart = sp ? Math.sqrt(sp.kTot / sp.mass_t) / TWO_PI : null, fTp = fpart ? fpart * p.T_ms * 1e-3 : null, amplified = pr.accel_g > 1.1 * p.peak_g;
      const prop = cr && amplified && (fTp === null || fTp >= 0.3) ? [{ id: 'cradle', label: `Thicker cradle for "${pr.name}": ${cr.t ?? 1.2} to ${+((cr.t ?? 1.2) + 0.8).toFixed(2)} mm (a stiffer contact raises the part's own mode, toward riding along; the enclosure is regenerated)`, ops: [{ op: 'set_pcb_component', component: { ...JSON.parse(JSON.stringify(comp)), cradle: { ...cr, t: +((cr.t ?? 1.2) + 0.8).toFixed(2) } } }] }] : [];
      flags.push({ id: cleanIdS(`shock:accel:${p.id}:${pr.name}`), mechanism: 'shock', severity: severityOf(margin, sf), body: sp ? sp.body : '', where: pr.where, metric: 'part_acceleration_margin', value: pr.accel_g, limit: pr.limit_g, margin: +margin.toPrecision(4),
        why: `${pre0}, along ${pr.axis}: ${String(pr.name).slice(0, 40)} (${pr.mass_g} g, ${pr.class}) sees ${fmtG(pr.accel_g)} g at its mount, against its rated ${fmtG(pr.limit_g)} g (${(100 / margin).toFixed(0)} % of the rating; the pulse is ${fmtG(p.peak_g)} g, so ${(pr.accel_g / p.peak_g).toFixed(2)} times it).`,
        fix: { text: `${amplified ? `The part's mount amplifies the pulse${fpart ? ` (its cradle mode is near ${fpart.toFixed(0)} Hz, f x T = ${fTp.toFixed(2)})` : ''}: raise its own frequency with a stiffer cradle, or lower it below about ${(0.3 / (p.T_ms * 1e-3)).toFixed(0)} Hz with a soft mount.` : 'The part rides along with the structure, so its acceleration cannot fall below the input without a softer mount (isolation) or a longer pulse (a softer landing surface); no operation adds an isolating mount.'} ${cr ? '' : 'This part has no cradle in the document, so no cradle thickness can be proposed. '}The rating is the datasheet value you entered; Q ${Q} (${settings.q_source}) and the pulse are assumptions.`, proposals: prop }, confidence: capConf(confOf(p), 'xyz'.indexOf(pr.axis)) });
    }
    // 4. the modes kept hold too little of the mass along this axis
    if (r.capture[r.axis] < MASS_CAPTURE_MIN) gapFlag(`mass-capture:${p.id}`, `The ${nm} modes computed hold only ${(100 * r.capture[r.axis]).toFixed(0)} % of the mass along ${axw} (the usual rule asks for 80 %); the stress of the modes not computed is missing, so the ${p.short} stress and amplification are probably low.`, 'Raise the number of modes (Analyze > Shock settings) or use a finer grid, then run this again.', 'low', centre);
  }
  if (limitless.length) gapFlag('part-limits', `Parts without a shock rating (shock_limit_g): ${listOf(limitless)}; their peak acceleration is reported but not compared with anything.`, 'Enter the rated shock (g) from the part datasheet on each PCB part (Layers > PCB parts > shock limit); a missing rating is never replaced by a default.', 'low', centre);
  if (!partsAt.length) gapFlag('no-parts', 'No PCB part with a mass was found, so no part acceleration is computed.', 'Give the PCB parts a mass (Layers > PCB parts); a part without one has no inertia in the model.', 'low', centre);
  // ── result rows, pulses, statements
  rows.unshift({ metric: 'pulses_evaluated', value: results.length, unit: '' }, { metric: 'lowest_frequency', value: +freqs[0].toPrecision(6), unit: 'Hz', where: nodePosOf(model, peakNodeOf(eig.vectors[0], model)) });
  rows.push({ metric: 'modes_found', value: nm, unit: '' }, { metric: 'q_factor', value: Q, unit: '' }, { metric: 'total_mass', value: +(asm.totalMass * 1e6).toPrecision(6), unit: 'g' });
  rows.push({ metric: 'voxel_size', value: h, unit: 'mm' }, { metric: 'active_voxels', value: model.ne, unit: '' }, { metric: 'dofs', value: asm.n, unit: '' }, { metric: 'solver_iterations', value: eig.iters, unit: '' }, { metric: 'solver_residual', value: Math.max(...eig.residuals.slice(0, nm)), unit: '' }, { metric: 'solve_seconds', value: +tSolve.toFixed(3), unit: 's' });
  const pulsesOut = results.map((r) => ({ id: r.p.id, label: r.p.label, shape: r.p.shape, peak_g: +r.p.peak_g.toPrecision(5), pulse_ms: r.p.T_ms, placeholder: !!r.p.placeholder, source: r.p.source, axis: axisWord[r.axis], stress_mpa: +r.S.peak.toPrecision(5), history_mpa: +r.hist.toPrecision(5), static_mpa: +r.Sstat.peak.toPrecision(5), safety_factor: r.margin !== null ? +capMarginS(r.margin).toPrecision(4) : null, daf: +r.daf.toPrecision(4), dominant_mode: r.dom + 1, dominant_hz: +freqs[r.dom].toPrecision(6), capture: +r.capture[r.axis].toPrecision(4), field: `shock_stress_${r.p.id}`, modes: r.amps, parts: r.partRows.map((x) => ({ name: x.name, accel_g: x.accel_g, srss_g: x.srss_g, axis: x.axis, limit_g: x.limit_g, margin: x.margin })) }));
  const resMax = Math.max(...eig.residuals), stalled = resMax > opts.tol;
  warnings.push(`Grid: ${grid.dims.join('×')} voxels of ${h.toFixed(3)} mm, ${model.ne.toLocaleString('en')} solid (budget ${model.budget.toLocaleString('en')} for ${settings.quality}), ${model.nn.toLocaleString('en')} nodes, ${asm.n.toLocaleString('en')} dofs (${asm.nw} spring-mounted part${asm.nw === 1 ? '' : 's'}).`);
  warnings.push(`Modes: the modal solver of Modes and vibration (LOBPCG, Jacobi preconditioner) ran on ${backendLabel}, ${eig.iters} iterations, residual ${resMax.toExponential(1)}${stalled ? ' (stalled above its target: the shapes and stresses are approximate)' : ''}; voxelising ${tVox.toFixed(1)} s, solving ${tSolve.toFixed(1)} s, shock superposition ${((Date.now() - T0) / 1000).toFixed(1)} s.${gpu ? ' Single precision on the GPU: frequencies agree with the CPU to about 1e-3.' : ' CPU fallback with a smaller grid than the GPU path.'}`);
  warnings.push(`First modes: ${freqs.slice(0, 6).map((f) => f.toFixed(0)).join(', ')} Hz; mass held by the ${nm} modes along x, y, z: ${[0, 1, 2].map((d) => (100 * part.reduce((a, x) => a + x.eff[d], 0)).toFixed(0) + ' %').join(', ')}.`);
  for (const r of results) warnings.push(`${r.p.short}: ${axisWord[r.axis]} axis${settings.axis === 'worst' ? ' (the worst of the three)' : ''}, peak ${r.S.peak.toFixed(2)} MPa by ${nrl ? 'NRL' : 'SRSS'} against ${r.Sstat.peak.toFixed(2)} MPa quasi-static (same modes at SRS = 1): dynamic amplification ${r.daf.toFixed(2)}; time-history sum at the critical node ${r.hist.toFixed(2)} MPa (${r.hist > 0 ? (r.S.peak / r.hist).toFixed(2) : 'n/a'} of it); dominant mode ${r.dom + 1} at ${freqs[r.dom].toFixed(0)} Hz (f x T = ${(freqs[r.dom] * r.p.T_ms * 1e-3).toFixed(2)}).`);
  if (a3Info) warnings.push(`Structural's constant-g result (recoil preset ${a3Info.g.toFixed(0)} g, peak ${a3Row('max_von_mises').toFixed(2)} MPa) scaled to the pulse peak is ${a3Info.static_mpa.toFixed(2)} MPa; the shock peak is ${a3Info.ratio.toFixed(2)} times it (different grid and smoothing, so a ratio of two models, not of one).`);
  else warnings.push('Structural (A3) has not been run with the recoil preset on this design, so there is no constant-g stress to compare the shock stress with; the amplification above is against the same modes at SRS = 1.');
  const ratio = model.volVox / Math.max(model.volMesh, 1e-9);
  warnings.push(`Voxelised solid volume is ${(100 * ratio).toFixed(0)} % of the mesh volume${ratio > 1.15 ? ' (thin walls are thickened by the conservative voxelizer: stiffness and mass are both overstated, frequencies less so; use fine or a smaller voxel size)' : ratio < 0.85 ? ' (the mesh is not closed or parts are thinner than a voxel)' : ''}.`);
  warnings.push(...model.warnings.filter((w) => !/PCB parts and heat sources are not structural/.test(w)));
  for (const o of owners.slice(1)) { const b = setupBodies.find((x) => x.name === o.name); if (o.assumed) warnings.push(`Body "${o.name}" has no material: ${o.material} is assumed (E ${(o.E / 1000).toFixed(2)} GPa).`); if (!(o.rho > 0)) warnings.push(`Body "${o.name}": ${b.material.name} has no density, so it has no mass here and the modes are wrong.`); }
  if (asm.skipped.length) warnings.push(`PCB part${asm.skipped.length === 1 ? '' : 's'} ${asm.skipped.join(', ')} found no exposed face to bear on in the direction of gravity (${asm.gdir}); the mass is not applied and no acceleration is computed for it.`);
  for (const s of asm.springs) warnings.push(`Part ${s.name}: ${s.mass_g} g on a ${s.cls} cradle: ${s.kTot.toFixed(0)} N/mm over ${s.area.toFixed(1)} mm^2 (placeholder class value), uncoupled mode at ${(Math.sqrt(s.kTot / s.mass_t) / TWO_PI).toFixed(0)} Hz.`);
  if (!(setup.conditions.mounts || []).some((m) => m.kind === 'fixed' || m.kind === 'slider')) warnings.push('No fixed mount: the clamped modes need one (Analyze > Conditions > Mounts).');
  warnings.push('Validity "estimate": the SRS of a single oscillator agrees with its closed form and a two-mode case with direct Newmark integration (analysis-validation/cases/durability-a6d.json), but no stress or acceleration was compared with a measurement, a drop test or another solver, so nothing here is validated.');
  warnings.push(...SHOCK_ASSUMPTIONS.map((a) => 'Assumption: ' + a));
  for (const f of flags) f.why = String(f.why).slice(0, 400);
  const outFields = fields.slice(0, 16); if (fields.length > 16) warnings.push(`There are more shock stress fields than the limit of 16: ${fields.length - 16} were left out.`);
  ctx.progress(1);
  return { summary: rows, fields: outFields, warnings, flags: ownFlagIds(flags), pulses: pulsesOut, series, validity: 'estimate', unused: model.unused };
}
/** The node of the largest displacement of a mode vector (the node dofs come first). */
function peakNodeOf(phi, model) { let best = -1, bq = 0; for (let q = 0; q < model.nn; q++) { const m = Math.hypot(phi[3 * q], phi[3 * q + 1], phi[3 * q + 2]); if (m > best) { best = m; bq = q; } } return bq; }

async function loadShockSettings() { try { const v = await forge.storage.project.get('settings'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }

if (typeof forge !== 'undefined') {
  forge.analysis.register('shock', { run: (input, ctx) => runShock(input, ctx) });
  forge.agent.tool('set-shock', async (args) => {
    const cur = await loadShockSettings(), next = { ...cur, ...(args && typeof args === 'object' ? args : {}) };
    const { settings, warnings } = parseShockSettings(next);
    if (warnings.length) throw new Error(warnings.join(' '));
    await forge.storage.project.set('settings', next);
    return { saved: next, effective: settings };
  });
}
if (typeof __core !== 'undefined') Object.assign(__core, { cleanIdS, parseShockSettings, srsOf, freeMax, oscStepper, historyGrid, modalHistory, peakOf, combineValues, modalPeak, modalAbsPeak, absSum, dropPulseS, DROP_SURFACES_S, runShock, severityOf, confidenceFor, solveModes, buildModel, runLobpcgSync, TWO_PI, SHOCK_DEFAULTS });
