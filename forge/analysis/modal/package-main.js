// Modes and random vibration (A6c): natural frequencies and mode shapes of the design on the voxel stiffness of Structural (A3), with the masses of the
// bodies and the lumped masses of the PCB parts (mass_g, A6 shared piece), clamped where the mounts hold it; then the random-vibration response of each
// mode (Miles' equation), the stress at 1, 2 and 3 sigma, and cycles counted by Steinberg's three bands that Fatigue (A6b) adds into its Palmgren-Miner sum.
// This file is concatenated after the voxel core (with the eigen solver, voxel-core/modal.js) and the model of the Structural package (everything above
// its end-of-model marker) by tools/bundle-ext.mjs into examples/ext/modal/main.js, so those names are in scope.
//
// Model. Units inside: mm, tonne, s, N, MPa (so the eigenvalue is 1/s^2: f = sqrt(lambda) / 2 pi). K is the matrix-free hexahedral stiffness of A3, M is
// diagonal: the voxel mass (rho times the voxel volume, split over the 8 nodes; the density is scaled per body so its mass equals mesh volume times rho, as in A3)
// plus the PCB parts. A part is either lumped rigidly on the nodes of the faces it bears on (stiffness class rigid, or no class: said, a data gap) or sits on a
// cradle: a mass of its own (3 translational dofs) tied to those nodes by springs of stiffness (class value) x (bearing area). The class values are placeholders.
//   Random response of mode i for a base acceleration PSD S(f) in direction d (Miles 1954; Steinberg, Vibration Analysis for Electronic Equipment):
//     Grms_i = sqrt(pi/2 f_i Q S(f_i))   (g, the single-degree-of-freedom response)    z_i = Grms_i g / omega_i^2   (mm, relative displacement)
//     modal coordinate  q_i = Gamma_i z_i,  Gamma_i = phi_i^T M r_d  (phi mass-normalised, r_d the rigid translation in d)
//     stress (1 sigma) = q_i x (stress of phi_i), combined over modes by the root of the sum of squares per tensor component, then von Mises.
//   Steinberg's three bands: 1 sigma for 68.3 % of the time, 2 sigma for 27.1 %, 3 sigma for 4.33 %, at the Rice rate f0 = sqrt(sum sigma_i^2 f_i^2 / sum sigma_i^2).
const MODAL_ID = 'xyz.mdhv.modal';
const G_MMS2 = 9806.65;                // 1 g in mm/s^2
const TWO_PI = 2 * Math.PI;
const DEFAULT_Q = 10;                  // the stated assumption of the spec: Q (amplification at resonance) is 10 unless the user gives a measured one
const STEINBERG = [[1, 0.683], [2, 0.271], [3, 0.0433]];
const CRADLE_KA = { compliant: 500, flexible: 5 }; // PLACEHOLDERS: contact stiffness per bearing area, N/mm per mm^2 (compliant: a few mm of printed plastic, 500 MPa/mm; flexible: a soft pad, 5 MPa/mm)
const MIN_EFF_MASS = 0.02;             // a mode is "driven by base motion" if it moves at least this share of the mass along some axis
/** Active-voxel budgets of the eigen solve on the CPU fallback: an eigen solve needs hundreds of matrix products (the demo board at 38 000 voxels took 7 minutes), so the CPU grid is coarser than the static one. */
const CPU_MODAL_BUDGET = { draft: 5000, normal: 10000, fine: 30000 };
const LOOSE_SHARE = 0.5;               // a mode belongs to a part's cradle when more than this share of its strain energy is stored in that part's cradle springs
const MAX_MODAL_FIELDS = 16;

const MODAL_DEFAULTS = { quality: 'normal', backend: 'auto', modes: 6, q_factor: DEFAULT_Q, q_source: 'assumed', vib_axis: 'worst', psd_share_limit: 0.05, band: 0.15, supports: 'clamped', voxelizer: 'conservative', h_mm: 0, smooth_voxels: 2, tol: 0 };

function parseModalSettings(raw) {
  const s = { ...MODAL_DEFAULTS }, warnings = [], r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const en = (k, opts) => { if (r[k] === undefined) return; if (opts.includes(r[k])) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} is not one of ${opts.join(', ')}; ${s[k]} is used.`); };
  const nu = (k, lo, hi, int) => { if (r[k] === undefined) return; if (typeof r[k] === 'number' && Number.isFinite(r[k]) && r[k] >= lo && r[k] <= hi && (!int || Number.isInteger(r[k]))) s[k] = r[k]; else warnings.push(`Setting ${k} = ${JSON.stringify(r[k])} must be ${int ? 'a whole number' : 'a number'} from ${lo} to ${hi}; ${s[k]} is used.`); };
  en('quality', QUALITIES_3D); en('backend', ['auto', 'gpu', 'cpu']); en('q_source', ['assumed', 'measured']); en('vib_axis', ['worst', 'x', 'y', 'z']); en('supports', ['clamped', 'free']); en('voxelizer', ['conservative', 'centre']);
  nu('modes', 1, 12, true); nu('q_factor', 1, 200); nu('psd_share_limit', 0.001, 1); nu('band', 0.01, 0.9); nu('h_mm', 0, 200); nu('smooth_voxels', 0, 4); nu('tol', 0, 1e-2);
  return { settings: s, warnings };
}
function modalSettingsOf(input, override) {
  const stored = input && input.project && input.project.ext && input.project.ext[MODAL_ID] && input.project.ext[MODAL_ID].settings;
  return parseModalSettings({ ...(stored || {}), ...(override || {}) });
}

// ───────────────────────── the PSD, Miles, the three bands ─────────────────────────
/** PSD (g^2/Hz) at f from [[Hz, g^2/Hz], ...]: log-log interpolation between points, 0 outside the table. */
function psdAt(psd, f) {
  if (!psd || psd.length < 1 || !(f > 0)) return 0;
  if (f < psd[0][0] || f > psd[psd.length - 1][0]) return 0;
  for (let i = 1; i < psd.length; i++) {
    const [f0, p0] = psd[i - 1], [f1, p1] = psd[i]; if (f > f1) continue;
    if (!(f1 > f0)) return p1;
    if (p0 > 0 && p1 > 0) return p0 * Math.pow(f / f0, Math.log(p1 / p0) / Math.log(f1 / f0));
    return p0 + (p1 - p0) * (f - f0) / (f1 - f0);
  }
  return psd[psd.length - 1][1];
}
/** Area under the PSD between two frequencies (g^2): trapezoid on a fine logarithmic grid of the interpolated PSD. */
function psdArea(psd, f1, f2) {
  if (!psd || !psd.length) return 0;
  const lo = Math.max(f1, psd[0][0]), hi = Math.min(f2, psd[psd.length - 1][0]); if (!(hi > lo)) return 0;
  const N = 400; let a = 0, fp = lo, pp = psdAt(psd, lo);
  for (let i = 1; i <= N; i++) { const f = lo * Math.pow(hi / lo, i / N), p = psdAt(psd, f); a += 0.5 * (p + pp) * (f - fp); fp = f; pp = p; }
  return a;
}
/** Miles' equation: the rms acceleration response (g) of a single-degree-of-freedom system of natural frequency f (Hz) and amplification Q to a base PSD S (g^2/Hz) that is flat near f. */
const milesGrms = (f, Q, S) => Math.sqrt(Math.PI / 2 * f * Q * S);
/** Steinberg's three-band count for a stress rms `sigma`, zero-crossing rate f0 (Hz) and an exposure in seconds: [{ k, sigma (k sigma), fraction, cycles }]. */
const threeBand = (sigma, f0, seconds) => STEINBERG.map(([k, fr]) => ({ k, sigma: k * sigma, fraction: fr, cycles: f0 * seconds * fr }));
/** The Rice rate of a response made of modes with rms stresses `s[i]` at frequencies `f[i]`. */
function riceRate(s, f) { let a = 0, b = 0; for (let i = 0; i < s.length; i++) { a += s[i] * s[i] * f[i] * f[i]; b += s[i] * s[i]; } return b > 0 ? Math.sqrt(a / b) : 0; }

// ───────────────────────── flags: the same rules as src/analysis/risk.js ─────────────────────────
const clampN = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const MARGIN_CAP = 1000;
const capMarginM = (m) => (Number.isFinite(m) ? clampN(m, -MARGIN_CAP, MARGIN_CAP) : MARGIN_CAP);
function severityOf(margin, sf = 3) { if (!(margin >= 1)) return 'high'; if (margin < sf) return 'medium'; if (margin < 10) return 'low'; return 'info'; }
const STRESS_RESIDUAL_LIMIT = 0.1; // mass-weighted residual above which the shape of a stress-driving mode is too poor to trust its stress
const LOW_QUALITIES_M = ['typical', 'estimate'];
function confidenceFor(validity, qualities) {
  let c = validity === 'validated' ? 'high' : validity === 'estimate' ? 'medium' : 'low';
  const qs = (qualities || []).filter((q) => q && q !== 'n/a');
  if (!qs.length) return 'low';
  if (qs.some((q) => LOW_QUALITIES_M.includes(q))) c = 'low';
  else if (c === 'high' && qs.some((q) => q === 'handbook' || q === 'datasheet')) c = 'medium';
  return c;
}
const namesList = (arr, n = 5) => (arr.length <= n ? arr.join(', ') : `${arr.slice(0, n).join(', ')} and ${arr.length - n} more`);
const stepDownConf = (c) => (c === 'high' ? 'medium' : 'low');
const cleanId = (s) => String(s).replace(/[^\w.:-]/g, '_').slice(0, 80);

// ───────────────────────── the model: masses and cradles ─────────────────────────
/**
 * Build everything the eigen solve needs from the A3 model: the mass vector (tonne), the preconditioner, the spring parts. Vectors have the node dofs (3 nn)
 * first, then 3 dofs per spring-mounted part.
 */
function assembleModal(model, input, settings) {
  const { ne, nn, nd, st, h, hM, own, owners, dens, held } = model, setup = input.setup, gap = [];
  const gdir = (setup.conditions && setup.conditions.ambient && setup.conditions.ambient.gravity) || '-z', gv = FACE_N[FACE_LIST.indexOf(gdir)] || [0, 0, -1];
  const nodeMass = new Float64Array(nn); // tonne per node
  let bodyMass = 0;
  for (let e = 0; e < ne; e++) {
    const o = owners[own[e]]; if (!(o.rho > 0)) continue;
    const m = o.rho * dens[o.id] * hM ** 3 * 1e-3 / 8; bodyMass += 8 * m; // kg -> tonne
    for (let a = 0; a < 8; a++) nodeMass[st.elemNodes[8 * e + a]] += m;
  }
  const comps = ((setup.pcb && setup.pcb.components) || []).filter((c) => (c.role || 'component') === 'component' || c.role === 'board');
  const springs = [], rigid = [], skipped = [];
  const noClass = [], noMass = comps.filter((c) => !(c.mass_g > 0)).map((c) => c.name);
  for (const c of model.massParts) {
    const bg = model.bearing(c, gv);
    if (!bg || !bg.pick.length) { skipped.push(c.name); continue; }
    const nodes = new Set(); for (const e of bg.pick) for (const q of model.faceNodes(e, bg.fb)) nodes.add(q);
    const cls = c.stiffness; if (!cls) noClass.push(c.name);
    const mT = c.mass_g * 1e-6; // gram -> tonne
    if (!cls || cls === 'rigid') { for (const q of nodes) nodeMass[q] += mT / nodes.size; rigid.push({ name: c.name, mass_g: c.mass_g, nodes: nodes.size, cls: cls || 'none (treated as rigid)', nodeIdx: Int32Array.from(nodes), comp: c }); }
    else {
      const area = bg.pick.length * h * h, kTot = CRADLE_KA[cls] * area;
      springs.push({ name: c.name, mass_t: mT, mass_g: c.mass_g, cls, nodes: Int32Array.from(nodes), ks: kTot / nodes.size, kTot, area, base: 0, body: owners[model.nodeOwner[nodes.values().next().value]].name, comp: c });
    }
  }
  const nw = springs.length, n = nd + 3 * nw, mass = new Float64Array(n), inv = new Float64Array(n);
  for (let q = 0; q < nn; q++) for (let c = 0; c < 3; c++) mass[3 * q + c] = held[3 * q + c] ? 1 : nodeMass[q];
  springs.forEach((s, i) => { s.base = nd + 3 * i; for (let c = 0; c < 3; c++) { mass[s.base + c] = s.mass_t; inv[s.base + c] = 1 / s.kTot; } });
  for (let i = 0; i < nd; i++) inv[i] = model.inv[i];
  let totalMass = bodyMass; for (const p of rigid) totalMass += p.mass_g * 1e-6; for (const s of springs) totalMass += s.mass_t;
  return { n, nw, mass, inv, springs, rigid, skipped, noClass, noMass, bodyMass, totalMass, gdir };
}

/** y = K x for the full vector (node dofs through `Ku`, a function returning K_nodes x_nodes; spring couplings added here). */
function applyWithSprings(asm, nd, x, yu) {
  const y = new Float64Array(asm.n); y.set(yu.length === nd ? yu : yu.subarray(0, nd));
  for (const s of asm.springs) {
    for (let c = 0; c < 3; c++) {
      const w = x[s.base + c]; let sumU = 0;
      for (let i = 0; i < s.nodes.length; i++) { const d = 3 * s.nodes[i] + c; if (asm.inv[d] === 0) continue; y[d] += s.ks * (x[d] - w); sumU += x[d]; }
      y[s.base + c] = s.kTot * w - s.ks * sumU;
    }
  }
  return y;
}

/** The CPU operator for the eigen solve: applyK(x) -> K x. */
function cpuModalOperator(model, asm) {
  const op = makeElasticOp(specOf(model)), nd = model.nd, yu = new Float64Array(nd);
  return (x) => { op.apply(x.subarray(0, nd), yu); return applyWithSprings(asm, nd, x, yu); };
}

/** Effective modal masses: fraction of the total mass that mode i moves along x, y, z (Gamma^2 / M_total), and the share of each spring part in the strain energy of the mode:
 *  the energy stored in its cradle springs over the whole (at an eigenmode the strain energy is lambda/2 for a mass-normalised shape). A part that rides along with the structure
 *  stores almost none; a part that rattles on its cradle stores most of it. */
function modalParticipation(model, asm, vectors, values) {
  const nd = model.nd, nn = model.nn, out = [];
  for (let vi = 0; vi < vectors.length; vi++) {
    const phi = vectors[vi];
    const gam = [0, 0, 0];
    for (let q = 0; q < nn; q++) for (let c = 0; c < 3; c++) { const d = 3 * q + c; if (asm.inv[d] === 0) continue; gam[c] += asm.mass[d] * phi[d]; }
    for (const s of asm.springs) for (let c = 0; c < 3; c++) gam[c] += s.mass_t * phi[s.base + c];
    const eff = gam.map((g) => g * g / asm.totalMass);
    let mm = 0; for (let i = 0; i < asm.n; i++) if (asm.inv[i] !== 0) mm += asm.mass[i] * phi[i] * phi[i];
    const lam = values && values[vi] > 0 ? values[vi] : 0;
    const share = asm.springs.map((s) => { if (!(lam > 0)) return 0; let pe = 0; for (let c = 0; c < 3; c++) { const w = phi[s.base + c]; for (let i = 0; i < s.nodes.length; i++) { const d = 3 * s.nodes[i] + c; if (asm.inv[d] === 0) continue; pe += s.ks * (phi[d] - w) ** 2; } } return Math.min(1, pe / (lam * mm)); });
    out.push({ gamma: gam, eff, share });
  }
  void nd; return out;
}

// ───────────────────────── the eigen solve ─────────────────────────
function eigenOptions(asm, nev, settings, extra = {}) {
  return { n: asm.n, mass: asm.mass, inv: asm.inv, nev, block: nev + Math.min(4, Math.max(2, nev >> 1)), tol: 1e-4, stall: settings.tol > 0 ? settings.tol : 1e-6, maxIter: 1500, ...extra };
}
const toHz = (lambda) => Math.sqrt(Math.max(0, lambda)) / TWO_PI;
const structSettingsAt = (s, h) => parseSettings({ quality: s.quality, voxelizer: s.voxelizer, h_mm: h > 0 ? h : s.h_mm, smooth_voxels: s.smooth_voxels }).settings;
const structSettingsFor = (s) => structSettingsAt(s, 0);

/** The element holding a point (or the nearest within 2 voxels) and the trilinear weights of its 8 nodes; null when there is none. */
function locateNode(model, x, y, z) {
  const { grid, st, h } = model, [nx, ny, nz] = grid.dims, p = [x, y, z], ix = [0, 1, 2].map((q) => Math.floor((p[q] - grid.origin[q]) / h));
  const at = (a, b, c) => (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz ? -1 : st.elemOf[a + nx * (b + ny * c)]);
  let e = at(ix[0], ix[1], ix[2]);
  if (e < 0) { let best = Infinity; for (let r = 1; r <= 2 && e < 0; r++) for (let dk = -r; dk <= r; dk++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const q = at(ix[0] + di, ix[1] + dj, ix[2] + dk); if (q < 0) continue; const d = di * di + dj * dj + dk * dk; if (d < best) { best = d; e = q; } } }
  if (e < 0) return null;
  const t = [model.ei[e], model.ej[e], model.ek[e]].map((c, q) => Math.min(1, Math.max(0, (p[q] - grid.origin[q]) / h - c))), w = new Float64Array(8);
  for (let a = 0; a < 8; a++) w[a] = ((a & 1) ? t[0] : 1 - t[0]) * (((a >> 1) & 1) ? t[1] : 1 - t[1]) * ((a >> 2) ? t[2] : 1 - t[2]);
  return { e, w };
}
/** Starting block for a finer model: the vectors of a coarser one (same design, bigger voxels) interpolated at the nodes of this one; zero at held dofs; a part on a cradle keeps its own displacement. */
function interpolateBlock(prev, model, asm) {
  const pm = prev.model, nn = model.nn, loc = new Array(nn);
  for (let q = 0; q < nn; q++) { const p = nodePosOf(model, q); loc[q] = locateNode(pm, p[0], p[1], p[2]); }
  return prev.all.map((v) => {
    const out = new Float64Array(asm.n);
    for (let q = 0; q < nn; q++) { const l = loc[q]; if (!l) continue; for (let a = 0; a < 8; a++) { const n3 = 3 * pm.st.elemNodes[8 * l.e + a], w = l.w[a]; for (let c = 0; c < 3; c++) out[3 * q + c] += w * v[n3 + c]; } }
    for (let d = 0; d < model.nd; d++) if (asm.inv[d] === 0) out[d] = 0;
    for (const s of asm.springs) {
      const ps = prev.asm.springs.find((x) => x.name === s.name);
      for (let c = 0; c < 3; c++) { if (ps) out[s.base + c] = v[ps.base + c]; else { let m = 0; for (const q of s.nodes) m += out[3 * q + c]; out[s.base + c] = m / s.nodes.length; } }
    }
    return out;
  });
}

/**
 * The eigen solve as one generator: a multilevel start (the same design on grids of 8, 4 and 2 times the voxel size, down to a few hundred elements, each
 * solved on the CPU from the interpolated modes of the one before; the Jacobi preconditioner alone needs more than a thousand iterations on a slender beam),
 * then the real grid, whose operator (CPU, or the GPU through the driver) is the one `applyK` of the driver. Yields { apply } and { progress } like lobpcgSteps.
 */
function* modalEigenSteps({ input, settings, model, asm, nev, opts, device, freeFree, levels = 3 }) {
  let prev = null; const hs = [];
  for (let l = 1; l <= levels; l++) { if (model.ne / Math.pow(8, l) < 250) break; hs.unshift(model.h * Math.pow(2, l)); }
  const coarse = [];
  for (const hc of hs) {
    let mL, aL;
    try { mL = buildModel(input, structSettingsAt(settings, hc), { backendKind: 'cpu', device, modal: true, freeFree }); aL = assembleModal(mL, input, settings); } catch (_) { continue; }
    if (aL.n < nev + 4 || mL.ne < 60) continue;
    const X0 = prev ? interpolateBlock(prev, mL, aL) : null;
    const r = yield* lobpcgSteps(eigenOptions(aL, nev, settings, { tol: 2e-2, stall: 1e-3, maxIter: 600, X0, applyLocal: cpuModalOperator(mL, aL) }));
    prev = { model: mL, asm: aL, all: r.all }; coarse.push({ h: hc, ne: mL.ne, iters: r.iters, f: Array.from(r.values, toHz) });
  }
  const X0 = prev ? interpolateBlock(prev, model, asm) : null;
  const r = yield* lobpcgSteps({ ...opts, X0 });
  return { ...r, coarse };
}

/** Synchronous CPU solve (tests and the validation harness). */
function modalSolveSync(input, override) {
  const key = JSON.stringify(override || {}); let cache = modalMemo.get(input); if (!cache) { cache = new Map(); modalMemo.set(input, cache); } if (cache.has(key)) return cache.get(key);
  const { settings } = modalSettingsOf(input, override), model = buildModel(input, structSettingsFor(settings), { backendKind: 'cpu', device: 'laptop', modal: true, freeFree: settings.supports === 'free', maxBudget: CPU_MODAL_BUDGET[settings.quality] });
  const asm = assembleModal(model, input, settings), t0 = Date.now();
  const r = runLobpcgSync(modalEigenSteps({ input, settings, model, asm, nev: settings.modes, opts: eigenOptions(asm, settings.modes, settings), device: 'laptop', freeFree: settings.supports === 'free' }), cpuModalOperator(model, asm));
  const freqs = Array.from(r.values, toHz), part = modalParticipation(model, asm, r.vectors, r.values);
  const out = { model, asm, settings, lambda: r.values, vectors: r.vectors, freqs, part, iters: r.iters, coarse: r.coarse, converged: r.converged, residuals: r.residuals, seconds: (Date.now() - t0) / 1000 };
  cache.set(key, out); return out;
}
const modalMemo = new WeakMap();

/** Numbers for the validation harness: frequencies, the rigid-body ratio, effective masses. */
function modalProbe(input, override) {
  const s = modalSolveSync(input, override), f = s.freqs, nRigid = f.filter((x) => x < 1e-3 * f[f.length - 1]).length;
  const firstElastic = f.find((x, i) => i >= nRigid && x >= 1e-3 * f[f.length - 1]) ?? f[f.length - 1];
  const effSum = [0, 1, 2].map((c) => s.part.slice(0, 6).reduce((a, p) => a + p.eff[c], 0));
  return { f, nRigid, firstElastic, rigidMaxOverElastic: Math.max(0, ...f.slice(0, 6)) / firstElastic, eff: s.part.map((p) => p.eff), effSumFirst6: effSum, iters: s.iters, coarse: s.coarse, converged: s.converged, ne: s.model.ne, h: s.model.h, seconds: s.seconds };
}

// ───────────────────────── the run (in the Worker) ─────────────────────────
const MODAL_ASSUMPTIONS = [
  'Linear elastic vibration about the unloaded shape: small displacements, no damping in the mode shapes (the damping enters only as the amplification Q), isotropic material, bodies that touch are bonded where their voxels touch, no preload stiffening.',
  'Mass: each solid voxel carries rho times its volume (the density is scaled per body so its mass equals mesh volume times rho), split over its 8 nodes (a lumped, diagonal mass matrix). PCB parts with a mass (mass_g) are lumped on the faces they bear on (the faces ahead in the direction of gravity); parts with no stiffness class are treated as rigidly lumped and flagged.',
  `Cradles: a part of class compliant or flexible is a mass of its own tied to those faces by springs of stiffness (class value x bearing area); the class values (compliant ${CRADLE_KA.compliant}, flexible ${CRADLE_KA.flexible} N/mm per mm^2) are placeholders, not measurements.`,
  'Random response: Miles\' equation per mode for a base acceleration PSD that is flat near the mode (the single-degree-of-freedom result, the spec formula), modal participation from the mass-normalised shape, modes combined by the root of the sum of squares (modes far apart, light damping); a base-driven excitation in one axis at a time. Q is an assumption (default 10) unless you state a measured value; the PSD presets are placeholders.',
  'Steinberg three bands: 1 sigma for 68.3 % of the time, 2 sigma for 27.1 %, 3 sigma for 4.33 %, at the Rice zero-crossing rate of the worst point; the stress is the von Mises stress of the rms stress state (unsigned: every mean is zero).',
  'Stress recovery as in Structural: element-centre tensors fitted over 2 voxels at the nodes; voxel stair-steps inflate stress at edges and corners, so peak stress is an edge artefact likely; at a clamped root the recovered stress can also read lower than the closed form (about 6 to 8 % low on a steel cantilever at 2 mm voxels, an independent check, not a validation case), so the Alloy Runner (A4) is for final numbers.',
];

function nodePosOf(model, q) { return [0, 1, 2].map((c) => model.grid.origin[c] + model.st.nodeIJK[3 * q + c] * model.h); }

/**
 * The mode solve of the design as one async function: GPU or CPU model, mass and cradles, the multilevel LOBPCG, with progress (0.02 to 0.82) and cancel. Used by the
 * modal run below and by Shock (A6d), which runs this solver itself in its own Worker (the modal result carries mode shapes as colour maps only, not the stress tensors
 * of each mode that the shock stress needs). Returns { noRho } (a body without a density: no mass, no solve) or the model, assembly and eigen pairs.
 */
async function solveModes(input, ctx, settings, warnings) {
  const t0 = Date.now();
  ctx.progress(0.02);
  let gpu = null, gpuNote = null;
  if (settings.backend !== 'cpu') { gpu = await gpuElasticBackend(); if (!gpu) gpuNote = `WebGPU is not available${gpuElasticBackend.lastError ? ` (${gpuElasticBackend.lastError})` : ''}; the CPU solver is used with a smaller grid.`; }
  const device = typeof navigator !== 'undefined' ? deviceClass(navigator) : 'laptop', ss = structSettingsFor(settings), freeFree = settings.supports === 'free';
  const build = (kind) => buildModel(input, ss, { backendKind: kind, device, modal: true, freeFree, maxBudget: kind === 'cpu' ? CPU_MODAL_BUDGET[settings.quality] : 0 });
  let model = build(gpu ? 'gpu' : 'cpu');
  if (gpu && settings.backend === 'auto' && model.ne < 20000) { gpu = null; model = build('cpu'); }
  if (gpu && model.nd > gpu.maxDofs) { warnings.push(`This grid has ${model.nd.toLocaleString('en')} dofs, more than this GPU's buffers hold (${gpu.maxDofs.toLocaleString('en')}); the CPU solver is used with a smaller grid.`); gpu = null; model = build('cpu'); }
  if (gpuNote) warnings.push(gpuNote);
  if (ctx.signal.aborted) throw new Error('cancelled');
  ctx.progress(0.08);
  const noRho = model.owners.slice(1).filter((o) => !(o.rho > 0));
  if (noRho.length) return { noRho, model };
  let asm = assembleModal(model, input, settings), applyK = null, gop = null, backendLabel = 'CPU (JS typed arrays)';
  if (gpu) {
    try { gop = await gpu.createOperator(specOf(model)); backendLabel = gpu.label; const nd = model.nd; applyK = async (x) => applyWithSprings(asm, nd, x, await gop.apply(x.subarray(0, nd))); }
    catch (e) { warnings.push(`WebGPU could not allocate this grid (${String((e && e.message) || e).slice(0, 120)}); the CPU solver is used with a smaller grid.`); gpu = null; gop = null; model = build('cpu'); asm = assembleModal(model, input, settings); }
  }
  if (!gpu) applyK = cpuModalOperator(model, asm);
  const nev = Math.min(settings.modes, Math.max(1, asm.n - 1)), tVox = (Date.now() - t0) / 1000, t1 = Date.now();
  let eig, lastP = 0.08;
  const opts = eigenOptions(asm, nev, settings), lt = Math.log10(1 / opts.tol);
  try {
    eig = await runLobpcgAsync(modalEigenSteps({ input, settings, model, asm, nev, opts, device, freeFree }), applyK, { signal: ctx.signal, onStep: (s) => { const v = Math.min(0.8, 0.08 + 0.72 * Math.max(0, Math.log10(1 / Math.max(s.residual, 1e-30))) / lt); if (v - lastP >= 0.01) { lastP = v; ctx.progress(v); } } });
  } finally { if (gop && gop.destroy) gop.destroy(); }
  const tSolve = (Date.now() - t1) / 1000; ctx.progress(0.82);
  const freqs = Array.from(eig.values, toHz), part = modalParticipation(model, asm, eig.vectors, eig.values);
  return { model, asm, eig, opts, gpu, backendLabel, tVox, tSolve, freqs, part, nm: freqs.length, device, freeFree };
}

/** The wall feature of a body (an enclosure or shell box) the proposals can thicken, or undefined. */
function wallFeatureOf(input, body) { return (input.project.features || []).find((f) => (f.type === 'enclosure' || f.type === 'shell_box') && (f.type === 'enclosure' ? (f.body || 'Shell') === body || (f.capBody || 'Cap') === body : f.body === body) && f.wall); }
/** Typed-op proposals that stiffen a body: a thicker wall (the enclosure feature, +0.8 mm) and a rib block at a point `at` (mm). */
function stiffenProposals(input, body, at, where = 'the point of largest modal stress') {
  const out = [], enc = wallFeatureOf(input, body);
  if (enc) { const w = Number(enc.wall), nw = Number.isFinite(w) ? String(+(w + 0.8).toFixed(2)) : `(${enc.wall}) + 0.8`; out.push({ id: 'wall', label: `Thicker wall: ${enc.wall} to ${nw} mm on "${enc.name || enc.type}" (more stiffness, so every mode moves up; the enclosure is regenerated)`, ops: [{ op: 'update_feature', id: enc.id, set: { wall: nw } }] }); }
  out.push({ id: 'rib', label: `Add a 10 x 6 x 1.6 mm rib block to "${body}" at ${where} (a union; check the fit and place it with Move)`, ops: [{ op: 'add_feature', feature: { type: 'box', body, name: 'Rib at mode peak', size: [10, 6, 1.6], anchor: 'center', pos: at.map((v) => +v.toFixed(2)) } }] });
  return out;
}
// @@A6C-END-OF-LIBRARY

async function runModal(input, ctx) {
  const { settings, warnings: sw } = modalSettingsOf(input), warnings = [...sw], flags = [], setup = input.setup, duty = (setup.conditions && setup.conditions.duty) || null;
  const sol = await solveModes(input, ctx, settings, warnings);
  if (sol.noRho) {
    // no density: no mass, so no modes. A data gap, not a failure; the solve is skipped.
    const { noRho, model } = sol, ctr = [0, 1, 2].map((c) => model.bb.lo[c] / 2 + model.bb.hi[c] / 2);
    const gapF = { id: 'gap:density', mechanism: 'data_gap', severity: 'high', body: noRho[0].name, where: ctr, metric: 'data', value: null, limit: null, margin: null, why: `${namesList(noRho.map((o) => o.name))} ${noRho.length === 1 ? 'has' : 'have'} no material density (rho), so there is no mass and no mode can be computed; nothing was solved.`.slice(0, 400), fix: { text: 'Set the material (with its density) on every body, then run this again.', proposals: [] }, confidence: 'low' };
    return { summary: [{ metric: 'voxel_size', value: model.h, unit: 'mm' }, { metric: 'active_voxels', value: model.ne, unit: '' }], fields: [], warnings: [...warnings, `Body without density: ${noRho.map((o) => o.name).join(', ')}. The eigen solve was skipped (a body with no density has no mass).`], flags: [gapF], modes: [], blocks: [], validity: 'estimate' };
  }
  const { model, asm, eig, opts, gpu, backendLabel, tVox, tSolve, freqs, part, nm, freeFree } = sol;
  const { grid, owners, h } = model, nd = model.nd;
  // location of the largest displacement of each mode
  const peakNode = eig.vectors.map((phi) => { let best = -1, bq = 0; for (let q = 0; q < model.nn; q++) { const m = Math.hypot(phi[3 * q], phi[3 * q + 1], phi[3 * q + 2]); if (m > best) { best = m; bq = q; } } return { q: bq, m: best }; });
  const cradleOf = (k) => { let bi = -1, bs = LOOSE_SHARE; part[k].share.forEach((s, i) => { if (s > bs) { bs = s; bi = i; } }); return bi; }; // the spring part that owns mode k (share of strain energy over half), or -1
  const owner = freqs.map((_, k) => cradleOf(k));
  const bodyOf = (q) => owners[model.nodeOwner[q]].name;
  // ── the duty profile and the random response
  const psdRaw = duty && duty.vibration && Array.isArray(duty.vibration.psd) && duty.vibration.psd.length ? duty.vibration.psd : null, psdOrdered = !psdRaw || psdRaw.every((p, i) => i === 0 || p[0] > psdRaw[i - 1][0]), psd = psdOrdered ? psdRaw : null, hours = duty && duty.vibration && duty.vibration.hours > 0 ? duty.vibration.hours : 0;
  const exc = duty && duty.vibration && Array.isArray(duty.vibration.excitation_hz) ? duty.vibration.excitation_hz.filter((v) => v > 0) : [];
  const sf = duty && duty.safety_factor > 0 ? duty.safety_factor : 3, Q = settings.q_factor, dutyPlaceholder = !duty || duty.placeholder !== false;
  const centre = [0, 1, 2].map((c) => model.bb.lo[c] / 2 + model.bb.hi[c] / 2);
  const gapFlag = (id, why, fix, level = 'medium', where = centre) => flags.push({ id: cleanId(`gap:${id}`), mechanism: 'data_gap', severity: level, body: '', where, metric: 'data', value: null, limit: null, margin: null, why, fix: { text: fix, proposals: [] }, confidence: 'low' });
  if (!duty) gapFlag('duty', 'There is no duty profile, so the vibration spectrum, the exposure time and the safety factor are unknown and no random response is computed.', 'Set the duty profile (Analyze > Duty profile) with a vibration spectrum and exposure hours; presets are labelled placeholders.');
  else if (!psdOrdered) gapFlag('psd-order', 'The vibration spectrum (PSD) is not in strictly ascending frequency order, so it cannot be read and no random response or resonance band is evaluated; the natural frequencies are still reported.', 'Sort the vibration spectrum points by frequency (Analyze > Duty profile) and run this again.');
  else if (!psd) gapFlag('psd', 'The duty profile has no vibration spectrum (PSD), so no random response and no resonance band are evaluated; the natural frequencies are still reported.', 'Choose a vibration preset or enter a measured PSD in the duty profile.');
  else if (!hours) gapFlag('vibration-hours', 'The duty profile has no vibration exposure time, so no cycles can be counted for the fatigue damage.', 'Enter the vibration exposure hours in the duty profile.', 'low');
  if (psd && !(psdArea(psd, psd[0][0], psd[psd.length - 1][0]) > 0)) gapFlag('psd-empty', 'The vibration spectrum has no energy (its integral is zero), so no random response or resonance band is evaluated.', 'Enter a vibration spectrum with a positive level, or choose a preset.');
  if (asm.noMass.length) gapFlag('component-mass', `PCB parts without a mass (mass_g): ${namesList(asm.noMass)}; their mass is missing from the modes, which are then too high.`, 'Set the mass in grams on the PCB parts (Objects > PCB parts), then run this again.', 'medium');
  if (asm.noClass.length) gapFlag('stiffness-class', `PCB parts without a stiffness class: ${namesList(asm.noClass)}; they are lumped rigidly on the faces they bear on, so no cradle mode (and no loose-part flag) exists for them.`, 'Set the stiffness class (rigid, compliant or flexible) on the PCB parts; the class values are placeholders until you measure the cradle.', 'low');
  { const asmd = owners.slice(1).filter((o) => o.assumed); if (asmd.length) gapFlag('material', `${namesList(asmd.map((o) => o.name))} ${asmd.length === 1 ? 'has' : 'have'} no material, so a stand-in stiffness and density are assumed and the frequencies are only as good as that guess.`, 'Assign a material (Objects > Material) to each body, then run this again.', 'medium'); }
  if (settings.q_source === 'assumed' && psd) warnings.push(`Q = ${Q} is an assumption (the default is ${DEFAULT_Q}); measure the amplification of your own part and state it (Q source: measured) to move the confidence off low.`);
  if (psd && dutyPlaceholder) warnings.push('The vibration spectrum is a placeholder preset (invented round numbers) or not marked as measured: replace it with measured data before reading anything here as more than a ranking.');
  const totalM = asm.totalMass, qualE = [], qualR = [];
  for (const o of owners.slice(1)) { const b = setup.bodies.find((x) => x.name === o.name); if (b) { qualE.push(b.material.quality.E, b.material.quality.rho); qualR.push(b.material.quality.yield_strength || b.material.quality.tensile_strength); } }
  const qualBase = [...qualE];
  if (settings.q_source === 'assumed') qualBase.push('estimate');
  if (dutyPlaceholder) qualBase.push('estimate');
  if (asm.springs.length) qualBase.push('estimate'); // placeholder cradle stiffness
  const conf = (extra = []) => confidenceFor('estimate', [...qualBase, ...extra]);
  // ── random response, stress, flags
  const strainMemo = new Map();
  /** The position of the node with the largest von Mises stress of mode k (the point of largest modal strain, not of largest displacement). */
  const strainPos = (k) => {
    if (strainMemo.has(k)) return strainMemo.get(k);
    const sg = modeSig.get(k) || recoverNodal(model, elementStresses(model, eig.vectors[k].subarray(0, nd)), settings.smooth_voxels), s6 = new Float64Array(6); let b = -1, bq = peakNode[k].q;
    for (let q = 0; q < model.nn; q++) { for (let t = 0; t < 6; t++) s6[t] = sg[6 * q + t]; const v = vonMises(s6); if (v > b) { b = v; bq = q; } }
    const out = nodePosOf(model, bq); strainMemo.set(k, out); return out;
  };
  const stiffen = (body, at) => stiffenProposals(input, body, at);
  const axes = ['x', 'y', 'z'], area = psd ? psdArea(psd, psd[0][0], psd[psd.length - 1][0]) : 0, gIn = Math.sqrt(area);
  const resp = []; // per mode and axis: { Grms, z, q }
  for (let k = 0; k < nm; k++) {
    const f = freqs[k], w = TWO_PI * f, S = psd ? psdAt(psd, f) : 0, gr = psd && S > 0 ? milesGrms(f, Q, S) : 0;
    resp.push(axes.map((_, d) => { const z = f > 0 ? gr * G_MMS2 / (w * w) : 0, qm = Math.abs(part[k].gamma[d]) * z; return { Grms: gr, z, q: qm }; }));
  }
  // stress of the modes that respond (one stress recovery per such mode), accumulated per axis as squared tensor components
  const needStress = [...Array(nm).keys()].filter((k) => resp[k].some((r) => r.q > 0));
  const acc = axes.map(() => (needStress.length ? new Float64Array(6 * model.nn) : null)), modeSig = new Map();
  let sIdx = 0;
  const resStress = needStress.length ? Math.max(...needStress.map((k) => eig.residuals[k])) : 0, poorShapes = resStress > STRESS_RESIDUAL_LIMIT;
  for (const k of needStress) {
    const sig = elementStresses(model, eig.vectors[k].subarray(0, nd)), sigN = recoverNodal(model, sig, settings.smooth_voxels); modeSig.set(k, sigN);
    for (let d = 0; d < 3; d++) { const q = resp[k][d].q; if (!(q > 0)) continue; const a = acc[d]; for (let i = 0; i < a.length; i++) { const v = q * sigN[i]; a[i] += v * v; } }
    sIdx++; if (ctx.signal.aborted) throw new Error('cancelled'); ctx.progress(0.82 + 0.1 * sIdx / needStress.length);
  }
  // von Mises of the rms stress state per node and axis; the worst axis
  const vmN = axes.map((_, d) => { const a = acc[d]; if (!a) return null; const v = new Float32Array(model.nn), s = new Float64Array(6); for (let q = 0; q < model.nn; q++) { for (let t = 0; t < 6; t++) s[t] = Math.sqrt(a[6 * q + t]); v[q] = vonMises(s); } return v; });
  const peakOf = (v) => { let b = 0, bq = -1; if (v) for (let q = 0; q < v.length; q++) if (v[q] > b) { b = v[q]; bq = q; } return { v: b, q: bq }; };
  const peaks = vmN.map(peakOf);
  let axis = settings.vib_axis === 'worst' ? peaks.reduce((bi, p, i) => (p.v > peaks[bi].v ? i : bi), 0) : 'xyz'.indexOf(settings.vib_axis);
  const vmAxis = vmN[axis], pk = peaks[axis], hasResp = !!vmAxis && pk.v > 0;
  const seconds = hours * 3600;
  let f0 = 0, blocks = [];
  if (hasResp) {
    // the Rice rate from the modal contributions to the rms stress at the worst node: sigma_k = |q_k sigma_vm(phi_k)| there
    const contrib = [], fk = [], sv = new Float64Array(6);
    for (const k of needStress) { const sg = modeSig.get(k), q = resp[k][axis].q; for (let t = 0; t < 6; t++) sv[t] = q * sg[6 * pk.q + t]; contrib.push(vonMises(sv)); fk.push(freqs[k]); }
    f0 = riceRate(contrib, fk);
    if (seconds > 0) blocks = threeBand(1, f0, seconds);
  }
  // ── flags: resonance in a band with PSD energy, near a stated excitation, loose parts, the 3 sigma stress
  const eff = (k) => Math.max(...part[k].eff), effAxis = (k) => 'xyz'[part[k].eff.indexOf(eff(k))];
  const wallPos = (k) => nodePosOf(model, peakNode[k].q);
  for (let k = 0; k < nm; k++) {
    if (owner[k] >= 0) continue; // a cradle mode of a part is judged by the loose-part flag
    if (eff(k) < MIN_EFF_MASS) continue;
    const f = freqs[k], bq = peakNode[k].q, body = bodyOf(bq), at = wallPos(k);
    if (psd && area > 0) {
      const share = psdArea(psd, f * (1 - 1 / (2 * Q)), f * (1 + 1 / (2 * Q))) / area, limit = settings.psd_share_limit, margin = capMarginM(share > 0 ? limit / share : MARGIN_CAP), sev = severityOf(margin, sf);
      if (margin < 10) flags.push({ id: cleanId(`resonance:mode${k + 1}:psd`), mechanism: 'resonance', severity: sev, body, where: at, metric: 'psd_band_share', value: +share.toPrecision(4), limit, margin: +margin.toPrecision(4),
        why: `Mode ${k + 1} at ${f.toFixed(0)} Hz moves ${(100 * eff(k)).toFixed(0)} % of the mass along ${effAxis(k)} and sits where ${(100 * share).toFixed(1)} % of the input vibration energy lies in its half-power band (limit ${(100 * limit).toFixed(0)} %).`,
        fix: { text: `Move the mode out of the band with energy: stiffen the structure to raise it (a thicker wall, a rib at the point of largest modal stress) or add mass to lower it, then run again. Q = ${Q} (${settings.q_source}) and the spectrum are the assumptions behind the number.`, proposals: stiffen(body, pk.q >= 0 ? nodePosOf(model, pk.q) : strainPos(k)) }, confidence: conf() });
    }
    for (const fe of exc) {
      const sep = Math.abs(f - fe) / fe, limit = settings.band, margin = capMarginM(sep / limit), sev = severityOf(margin, sf);
      if (margin < sf) flags.push({ id: cleanId(`resonance:mode${k + 1}:exc${fe}`), mechanism: 'resonance', severity: sev, body, where: at, metric: 'frequency_separation', value: +sep.toPrecision(4), limit, margin: +margin.toPrecision(4),
        why: `Mode ${k + 1} at ${f.toFixed(0)} Hz is ${(100 * sep).toFixed(0)} % from the stated excitation at ${fe} Hz (band of plus or minus ${(100 * limit).toFixed(0)} %).`,
        fix: { text: `Separate the mode from the excitation by stiffening (raise it) or adding mass (lower it); aim for more than the band either side. Q = ${Q} (${settings.q_source}) and the vibration spectrum${dutyPlaceholder ? ' (a placeholder preset or not marked as measured)' : ''} are assumptions behind the ranking.`, proposals: stiffen(body, strainPos(k)) }, confidence: conf() });
    }
  }
  // loose parts: a spring-mounted part whose cradle mode comes before the first mode of the structure
  if (asm.springs.length) {
    const firstShell = (() => { for (let k = 0; k < nm; k++) if (owner[k] < 0) return freqs[k]; return freqs[nm - 1]; })(), boundOnly = !owner.some((o) => o < 0);
    asm.springs.forEach((s, i) => {
      let kk = -1, best = 0; for (let k = 0; k < nm; k++) if (part[k].share[i] > best && owner[k] === i) { best = part[k].share[i]; kk = k; }
      if (kk < 0) { flags.push({ id: cleanId(`gap:cradle-mode:${s.name}`), mechanism: 'data_gap', severity: 'low', body: s.body, where: centre, metric: 'data', value: null, limit: null, margin: null, why: `${s.name}'s cradle mode is not among the ${nm} modes computed, or is shared between parts, so its loose-part check was not made.`, fix: { text: `Raise the number of modes (Analyze > Modal) and run this again; ${s.name} was not checked.`, proposals: [] }, confidence: 'low' }); warnings.push(`Loose-part check skipped for ${s.name}: no computed mode is owned by its cradle (over ${100 * LOOSE_SHARE} % of the strain energy); raise the mode count.`); return; }
      const fc = freqs[kk], margin = capMarginM(fc / firstShell), sev = severityOf(margin, sf);
      if (margin >= sf) return;
      const at = [0, 1, 2].map((c) => { const bx = s.comp.box || null; return bx ? (bx[2 * c] + bx[2 * c + 1]) / 2 : centre[c]; });
      const cr = s.comp.cradle, prop = cr ? [{ id: 'cradle', label: `Thicker cradle for "${s.name}": ${cr.t ?? 1.2} to ${+((cr.t ?? 1.2) + 0.8).toFixed(2)} mm (a stiffer contact; the enclosure is regenerated)`, ops: [{ op: 'set_pcb_component', component: { ...JSON.parse(JSON.stringify(s.comp)), cradle: { ...cr, t: +((cr.t ?? 1.2) + 0.8).toFixed(2) } } }] }] : [];
      flags.push({ id: cleanId(`loose-part:${s.name}`), mechanism: 'resonance', severity: sev, body: s.body, where: at, metric: 'cradle_frequency_ratio', value: +(fc / firstShell).toPrecision(4), limit: 1, margin: +margin.toPrecision(4),
        why: `${s.name} (${s.mass_g} g) rattles on its ${s.cls} cradle at ${fc.toFixed(0)} Hz, ${margin < 1 ? 'below' : 'only ' + margin.toFixed(1) + ' times'} the first mode of the structure (${boundOnly ? 'at least ' : ''}${firstShell.toFixed(0)} Hz): the part moves before the enclosure does.`,
        fix: { text: `Stiffen or pre-load the contact so the part's own mode rises above the structure's: a thicker cradle or an extra stop on the part. ${cr ? '' : 'This part has no cradle in the document. '}No operation adds a stop or a support block (pcb.supports can only be edited by hand), so only the cradle thickness is offered as a typed op. The cradle stiffness is a placeholder (${s.cls}: ${CRADLE_KA[s.cls]} N/mm per mm^2).`, proposals: prop }, confidence: conf() });
    });
  }
  // the 3 sigma stress against the strength
  if (hasResp) {
    const bq = pk.q, body = bodyOf(bq), o = owners[model.nodeOwner[bq]], s3 = 3 * pk.v, strength = o.strength * (setup.bodies.find((x) => x.name === o.name).material.props.interlayer_factor > 0 ? Math.min(1, setup.bodies.find((x) => x.name === o.name).material.props.interlayer_factor) : 1);
    if (o.strength > 0) {
      const margin = capMarginM(strength / s3), sev = severityOf(margin, sf), edge = model.onSurface[bq] === 1, at = nodePosOf(model, bq), bm = setup.bodies.find((x) => x.name === o.name).material;
      let c = conf([bm.quality.yield_strength || bm.quality.tensile_strength]); if (edge) c = stepDownConf(c); if (poorShapes) c = 'low';
      if (margin < 10) flags.push({ id: cleanId(`resonance:sigma3:${body}`), mechanism: 'resonance', severity: sev, body, where: at, metric: 'sigma3_stress_margin', value: +s3.toPrecision(4), limit: +strength.toPrecision(4), margin: +margin.toPrecision(4),
        why: `The 3-sigma random-vibration stress of ${s3.toFixed(1)} MPa on ${body} (${'xyz'[axis]} axis, Q ${Q}) is ${margin < 1 ? 'above' : (1 / margin * 100).toFixed(0) + ' % of'} the ${o.strengthKind} of ${strength.toFixed(0)} MPa (across the layers)${edge ? '; edge artefact likely: confirm with the Alloy Runner (A4)' : ''}.`,
        fix: { text: `Q = ${Q} (${settings.q_source}) and the spectrum are the assumptions behind this stress. Lower the response at the worst point: stiffen the part so its modes leave the band with energy, a larger radius there (no fillet operation exists, model it by hand), a thicker wall or a rib, or less vibration at the mount.`, proposals: stiffen(body, at) }, confidence: c });
    }
  }
  if (psd && !hasResp) warnings.push('No mode lies where the vibration spectrum has energy (or none moves the mass along an axis): no random response, no stress and no fatigue block are produced.');
  // ── fields
  const gridInfo = { origin: grid.origin, h, dims: grid.dims, active: model.ne, budget: model.budget }, fields = [], modes = [];
  const nB = model.bodies.length;
  if (hasResp) for (const bd of model.bodies) {
    const nv = bd.positions.length / 3, a = new Float32Array(nv);
    for (let i = 0; i < nv; i++) { const v = sampleNodal(model, vmAxis, 1, bd.positions[3 * i], bd.positions[3 * i + 1], bd.positions[3 * i + 2]); a[i] = v ? v[0] : 0; }
    fields.push({ name: `vibration_stress_1sigma:${bd.name}`, unit: 'MPa', kind: 'surface', body: bd.name, data: a, grid: gridInfo, label: `vibration stress, 1 sigma · ${'xyz'[axis]} axis · ${bd.name}`, note: `rms von Mises stress of the random response, ${'xyz'[axis]} axis, Q ${Q}; 3 sigma is three times this` });
  }
  const room = Math.max(0, MAX_MODAL_FIELDS - fields.length), shown = Math.min(nm, Math.floor(room / Math.max(1, nB)));
  if (shown < nm) warnings.push(`There are ${nB} bodies and ${nm} modes: only the first ${shown} mode shapes are returned as fields (the limit is ${MAX_MODAL_FIELDS} fields).`);
  for (let k = 0; k < nm; k++) {
    const entry = { index: k + 1, frequency_hz: +freqs[k].toPrecision(6), eff_mass: { x: +part[k].eff[0].toPrecision(4), y: +part[k].eff[1].toPrecision(4), z: +part[k].eff[2].toPrecision(4) }, part: owner[k] >= 0 ? asm.springs[owner[k]].name : null, peak_at: wallPos(k).map((v) => +v.toFixed(2)), field: k < shown ? `mode_shape_${k + 1}` : null };
    modes.push(entry);
    if (k >= shown) continue;
    const phi = eig.vectors[k], peak = peakNode[k].m || 1;
    for (const bd of model.bodies) {
      const nv = bd.positions.length / 3, a = new Float32Array(nv);
      for (let i = 0; i < nv; i++) { const d = sampleDisp(model, phi, bd.positions[3 * i], bd.positions[3 * i + 1], bd.positions[3 * i + 2]); a[i] = d ? Math.hypot(d[0], d[1], d[2]) / peak : 0; }
      fields.push({ name: `mode_shape_${k + 1}:${bd.name}`, unit: '', kind: 'surface', body: bd.name, data: a, group: `mode_shape_${k + 1}`, label: `mode ${k + 1} · ${freqs[k].toFixed(1)} Hz · ${bd.name}`, ...(entry.part ? { note: `${entry.part} on its cradle` } : {}) });
    }
  }
  const rows = [{ metric: 'lowest_frequency', value: +freqs[0].toPrecision(6), unit: 'Hz', where: wallPos(0) }];
  for (let k = 0; k < nm; k++) rows.push({ metric: `mode_${k + 1}_frequency`, value: +freqs[k].toPrecision(6), unit: 'Hz', where: wallPos(k) }, { metric: `mode_${k + 1}_eff_mass_x`, value: +part[k].eff[0].toPrecision(4), unit: '' }, { metric: `mode_${k + 1}_eff_mass_y`, value: +part[k].eff[1].toPrecision(4), unit: '' }, { metric: `mode_${k + 1}_eff_mass_z`, value: +part[k].eff[2].toPrecision(4), unit: '' });
  rows.push({ metric: 'modes_found', value: nm, unit: '' }, { metric: 'total_mass', value: +(asm.totalMass * 1e6).toPrecision(6), unit: 'g' }, { metric: 'lumped_part_mass', value: +([...asm.rigid, ...asm.springs].reduce((a, p) => a + p.mass_g, 0)).toPrecision(6), unit: 'g' });
  if (psd) rows.push({ metric: 'input_grms', value: +gIn.toPrecision(5), unit: 'g' }, { metric: 'q_factor', value: Q, unit: '' });
  if (hasResp) rows.push({ metric: 'sigma_vm_1_peak', value: +pk.v.toPrecision(5), unit: 'MPa', where: nodePosOf(model, pk.q) }, { metric: 'sigma_vm_3_peak', value: +(3 * pk.v).toPrecision(5), unit: 'MPa', where: nodePosOf(model, pk.q) }, { metric: 'rice_frequency', value: +f0.toPrecision(5), unit: 'Hz' }, { metric: 'vibration_hours', value: hours, unit: 'h' }, { metric: 'response_axis', value: axis, unit: '' });
  rows.push({ metric: 'voxel_size', value: h, unit: 'mm' }, { metric: 'active_voxels', value: model.ne, unit: '' }, { metric: 'dofs', value: asm.n, unit: '' }, { metric: 'solver_iterations', value: eig.iters, unit: '' }, { metric: 'solver_residual', value: Math.max(...eig.residuals), unit: '' }, { metric: 'solver_stalled', value: Math.max(...eig.residuals) > opts.tol ? 1 : 0, unit: '' }, { metric: 'solve_seconds', value: +tSolve.toFixed(3), unit: 's' });
  const resBlocks = hasResp && seconds > 0 ? blocks.map((b) => ({ id: `vibration-${b.k}sigma`, label: `random vibration ${b.k} sigma (${'xyz'[axis]} axis, ${(100 * b.fraction).toFixed(2)} % of the time)`, cycles: Math.round(b.cycles), scale: b.k, field: 'vibration_stress_1sigma' })) : [];
  // honest statements
  warnings.push(`Grid: ${grid.dims.join('×')} voxels of ${h.toFixed(3)} mm, ${model.ne.toLocaleString('en')} solid (budget ${model.budget.toLocaleString('en')} for ${settings.quality}), ${model.nn.toLocaleString('en')} nodes, ${asm.n.toLocaleString('en')} dofs (${asm.nw} spring-mounted part${asm.nw === 1 ? '' : 's'}).`);
  const resMax = Math.max(...eig.residuals), stalled = resMax > opts.tol;
  if (poorShapes) warnings.push(`The solver stalled with a mass-weighted residual of ${resStress.toExponential(1)} on a mode that drives the stress (limit ${STRESS_RESIDUAL_LIMIT}): the stress, the Rice rate and the fatigue blocks rest on a poor shape, and the stress flags are set to low confidence. Use a smaller voxel size or the fine quality.`);
  warnings.push(`Eigen solver: LOBPCG with a Jacobi preconditioner on ${backendLabel}, ${eig.iters} iterations; it stops when the Ritz values change by less than ${(opts.stall || 0).toExponential(0)} (relative) over 5 iterations${eig.converged ? '' : ' (not reached)'}${stalled ? '; it stalled above the residual target, so it is reported as stalled and not as converged' : ''}. The residual of the shapes in the mass-weighted norm is ${resMax.toExponential(1)} (target ${opts.tol.toExponential(0)}): the frequencies are second order in it, the shapes and stresses less so; voxelising ${tVox.toFixed(1)} s, solving ${tSolve.toFixed(1)} s.${gpu ? ' Single precision on the GPU: frequencies agree with the CPU to about 1e-3.' : ''}`);
  if (!eig.converged) warnings.push(`The eigen solve did not reach its tolerance in ${opts.maxIter} iterations (largest residual ${Math.max(...eig.residuals).toExponential(1)}); treat the frequencies as approximate.`);
  const ratio = model.volVox / Math.max(model.volMesh, 1e-9);
  warnings.push(`Voxelised solid volume is ${(100 * ratio).toFixed(0)} % of the mesh volume${ratio > 1.15 ? ' (thin walls are thickened by the conservative voxelizer: stiffness and mass are both overstated, frequencies less so; use fine or a smaller voxel size)' : ratio < 0.85 ? ' (the mesh is not closed or parts are thinner than a voxel)' : ''}.`);
  warnings.push(...model.warnings.filter((w) => !/PCB parts and heat sources are not structural/.test(w)));
  for (const o of owners.slice(1)) { const b = setup.bodies.find((x) => x.name === o.name); if (o.assumed) warnings.push(`Body "${o.name}" has no material: ${o.material} is assumed (E ${(o.E / 1000).toFixed(2)} GPa).`); if (!(o.rho > 0)) warnings.push(`Body "${o.name}": ${b.material.name} has no density, so it has no mass here and the modes are wrong.`); }
  if (asm.skipped.length) warnings.push(`PCB part${asm.skipped.length === 1 ? '' : 's'} ${asm.skipped.join(', ')} found no exposed face to bear on in the direction of gravity (${asm.gdir}); the mass is not applied.`);
  for (const p of asm.rigid) warnings.push(`Part ${p.name}: ${p.mass_g} g lumped rigidly on ${p.nodes} nodes (class ${p.cls}).`);
  for (const s of asm.springs) warnings.push(`Part ${s.name}: ${s.mass_g} g on a ${s.cls} cradle: ${s.kTot.toFixed(0)} N/mm over ${s.area.toFixed(1)} mm^2 (placeholder class value), uncoupled mode at ${(Math.sqrt(s.kTot / s.mass_t) / TWO_PI).toFixed(0)} Hz.`);
  if (freeFree) warnings.push('Free-free: no supports are applied (a study of the body on its own); the first six modes are rigid-body motions at about zero frequency.');
  else if (!(setup.conditions.mounts || []).some((m) => m.kind === 'fixed' || m.kind === 'slider')) warnings.push('No fixed mount: the clamped modes need one (Analyze > Conditions > Mounts).');
  if (hasResp && blocks.length) warnings.push(`Fatigue input: three blocks of ${(f0 * seconds).toExponential(2)} cycles in total at ${f0.toFixed(1)} Hz over ${hours} h (68.3 % at 1 sigma, 27.1 % at 2 sigma, 4.33 % at 3 sigma), for the ${'xyz'[axis]} axis${settings.vib_axis === 'worst' ? ' (the worst of the three)' : ''}; Fatigue (A6b) adds them into its Palmgren-Miner sum when it is run after this.`);
  warnings.push('Validity "estimate": the frequencies of a cantilever and a free-free bar and the Miles result agree with their closed forms (analysis-validation/cases/durability-a6c.json), but no frequency was compared with a measurement or with another solver, so nothing here is validated.');
  warnings.push(...MODAL_ASSUMPTIONS.map((a) => 'Assumption: ' + a));
  const cap = (arr, n) => arr.slice(0, n);
  for (const f of flags) f.why = String(f.why).slice(0, 400);
  return { summary: rows, fields: cap(fields, MAX_MODAL_FIELDS), warnings, flags, modes, blocks: resBlocks, validity: 'estimate', unused: model.unused };
}

async function loadModalSettings() { try { const v = await forge.storage.project.get('settings'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }

if (typeof forge !== 'undefined') {
  forge.analysis.register('modal', { run: (input, ctx) => runModal(input, ctx) });
  forge.agent.tool('set-modal', async (args) => {
    const cur = await loadModalSettings(), next = { ...cur, ...(args && typeof args === 'object' ? args : {}) };
    const { settings, warnings } = parseModalSettings(next);
    if (warnings.length) throw new Error(warnings.join(' '));
    await forge.storage.project.set('settings', next);
    return { saved: next, effective: settings };
  });
}
if (typeof __core !== 'undefined') Object.assign(__core, { parseModalSettings, psdAt, psdArea, milesGrms, threeBand, riceRate, severityOf, confidenceFor, assembleModal, modalSolveSync, modalProbe, runModal, modalParticipation, cpuModalOperator, lobpcgSteps, runLobpcgSync, runLobpcgAsync, denseSymEig, makeElasticOp, hexMatrices, buildModel, mulberry32, sampleNodal, solveModes, stiffenProposals, wallFeatureOf, CRADLE_KA, CPU_MODAL_BUDGET, STEINBERG, DEFAULT_Q, toHz });
