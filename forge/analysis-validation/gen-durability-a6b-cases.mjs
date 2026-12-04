// Writes cases/durability-a6b.json (A6b: fatigue, thermal cycling, humidity). The reference numbers are computed HERE, from closed-form equations
// stated in each case, by code that does NOT import the package (examples/ext/fatigue/main.js). They are SELF-CONSISTENCY references: the
// Basquin S-N law, the Goodman and Gerber mean-stress lines, Palmgren-Miner and the constrained thermal stress, written out a second time (here in
// base-10 logarithms where the package uses natural ones) and evaluated by hand-style arithmetic. They are NOT published figures and NOT
// measurements: no published S-N data for an unnotched bar could be recalled reliably enough to quote, so the "known S-N curve" is an invented
// two-point curve whose life at a stated amplitude is the closed form.
//
// The tolerances are fixed here, BEFORE the package is ever run against the file, and the harness never changes them:
//   10 % on the unnotched-bar life (the figure in docs/EXTENSIONS_SPEC.md 4A, A6b), 1 % on the Goodman, Gerber, Miner, interpolation and thermal-stress
//   cases (analytic: the spec says "analytic" and gives no number; 1 % is this repository's choice).
//   The spec's fourth case, a bimetal strip (Timoshenko) curvature within 3 %, is NOT written: the package computes the constrained stress, not the
//   free curvature of a strip, so there is nothing of the package to compare with a curvature. It is reported as not met.
//   node analysis-validation/gen-durability-a6b-cases.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOL_BAR = { rel: 0.10 }, TOL = { rel: 0.01 };
const STR = 'xyz.mdhv.structural', FAT = 'xyz.mdhv.fatigue', UP = `${STR}/structural`;
const cases = [];

// ───────── independent closed forms (base-10 logarithms) ─────────
/** Cycles to failure at amplitude S for a curve through (N1, S1) and (N2, S2): log10 N = log10 N1 + (log10 S - log10 S1) / b10, b10 = log10(S2/S1) / log10(N2/N1). */
const life = (N1, S1, N2, S2, S) => Math.pow(10, Math.log10(N1) + (Math.log10(S) - Math.log10(S1)) / (Math.log10(S2 / S1) / Math.log10(N2 / N1)));
const goodman = (sa, sm, Su) => sa / (1 - sm / Su), gerber = (sa, sm, Su) => sa / (1 - (sm / Su) ** 2);

// ───────── a synthetic bar with plain arrays (the package reads .length and indices, so a JSON array stands for a Float32Array) ─────────
const SU = 400, CURVE = [[1e3, 60], [1e7, 20]];
const quality = { E: 'measured', nu: 'measured', yield_strength: 'measured', tensile_strength: 'measured', interlayer_factor: 'measured' };
/** The input of a one-body analysis: 8 vertices of a unit bar, a uniform A3 von Mises stress at the shot peak, no preload, no thermal result. */
function barInput({ sigPeak, Su = SU, points = CURVE, gDuty = 500, gA3 = 500, shots = 1e5, years = 5, extra = {}, fatigueSettings = {} }) {
  const verts = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  return {
    setup: {
      bodies: [{ name: 'Bar', assumed: false, material: { id: 't-alloy', name: 'Test alloy', cls: 'custom', props: { E: 70e9, nu: 0.33, yield_strength: 300e6, tensile_strength: Su * 1e6, rho: 2700, interlayer_factor: 1 }, quality,
        durability: { fatigue: { model: 'sn_points', R: -1, points, quality: 'measured', sources: ['case'] } } } }],
      joints: [], materialsById: {}, pcb: {}, warnings: [],
      conditions: { ambient: { temperature_K: 293.15 }, heat: [], mounts: [], loads: [], limits: {},
        duty: { preset: 'case', placeholder: false, life: { years, hours_per_day: 1, target_years: years }, shots: { per_day: 100, total: shots, peak_g: gDuty, pulse_ms: 2 }, vibration: { psd: [], hours: 0 },
          temperature: { min_C: 20, max_C: 20, cycles_per_day: 0 }, humidity: 'dry', safety_factor: 3 } },
    },
    bodies: [{ name: 'Bar', positions: verts.flat(), indices: [], bbox: { min: [0, 0, 0], max: [1, 1, 1] }, volume_mm3: 1 }],
    project: { features: [], ext: { [STR]: { settings: { preset: 'recoil' } }, [FAT]: { settings: fatigueSettings } } },
    upstream: { [UP]: { validity: 'estimate', hash: 'case', probes: [],
      summary: [{ metric: 'preset_acceleration_g', value: gA3, unit: 'g' }, { metric: 'peak_on_boundary', value: 0, unit: '' }, { metric: 'max_von_mises', value: sigPeak, unit: 'MPa' }],
      fields: [{ name: 'von_mises:Bar', unit: 'MPa', body: 'Bar', data: new Array(8).fill(sigPeak) }, { name: 'sigma_print:Bar', unit: 'MPa', body: 'Bar', data: new Array(8).fill(0) }], ...extra } },
  };
}

// ───────── 1. an unnotched bar with a known S-N curve: life within 10 % ─────────
{
  // curve through (1e3 cycles, 60 MPa) and (1e7 cycles, 20 MPa), fully reversed; the bar sees a unidirectional shot cycle 0 to 50 MPa: amplitude 25, mean 25;
  // with the tensile strength set absurdly high (1e9 MPa) the Goodman correction is 25 / 1e9 and the life is the S-N life at 25 MPa
  const sigA = 25, shots = 1e5, years = 5, N = life(1e3, 60, 1e7, 20, sigA), D = shots / N;
  cases.push({ id: 'unnotched-bar-sn-life', kind: 'function', title: 'Unnotched bar, a known S-N curve, a constant-amplitude shot cycle: life in shots and in years',
    reference: `Closed-form self-consistency reference (Basquin power law through two invented points, NOT a published curve and NOT a measurement): the curve passes (1e3 cycles, 60 MPa) and (1e7 cycles, 20 MPa) at R = -1, so b = log10(20/60) / log10(1e4) = ${(Math.log10(20 / 60) / 4).toFixed(5)} and the life at an amplitude of ${sigA} MPa is N = ${N.toPrecision(6)} cycles. The bar sees ${shots} shots over ${years} years, each a pulse from 0 to ${2 * sigA} MPa (amplitude ${sigA}, mean ${sigA}); the tensile strength is set to 1e9 MPa so the mean-stress correction vanishes. Life in shots = N, life in years = years N / shots = ${(years * N / shots).toPrecision(6)}. Tolerance 10 % (the figure in the spec).`,
    calls: [
      { fn: 'snLife', metric: 'cycles to failure at 25 MPa (S-N law)', unit: 'cycles', args: [CURVE, sigA], value: N, tol: TOL_BAR },
      { fn: 'summaryMap.life_shots_min', metric: 'life in shots', unit: 'shots', args: [barInput({ sigPeak: 2 * sigA, Su: 1e9, shots, years })], value: N, tol: TOL_BAR },
      { fn: 'summaryMap.life_years_min', metric: 'life in years', unit: 'years', args: [barInput({ sigPeak: 2 * sigA, Su: 1e9, shots, years })], value: years * N / shots, tol: TOL_BAR },
      { fn: 'summaryMap.damage_peak', metric: 'Miner damage over the service life', unit: '', args: [barInput({ sigPeak: 2 * sigA, Su: 1e9, shots, years })], value: D, tol: TOL_BAR },
    ] });
}
// ───────── 2. Goodman and Gerber mean-stress correction, analytic ─────────
{
  const sa = 25, sm = 25, Su = SU, G = goodman(sa, sm, Su), Ge = gerber(sa, sm, Su), shots = 1e5;
  const Ng = life(1e3, 60, 1e7, 20, G), Nge = life(1e3, 60, 1e7, 20, Ge);
  cases.push({ id: 'goodman-gerber-mean-stress', kind: 'function', title: 'Mean-stress correction: Goodman and Gerber, on the amplitude and on the life of the bar',
    reference: `Closed form (Goodman 1899, Gerber 1874; self-consistency reference, the formulas written out a second time): for an amplitude ${sa} MPa about a tensile mean ${sm} MPa and a tensile strength ${Su} MPa, Goodman S_ar = S_a / (1 - S_m / S_u) = ${G.toFixed(5)} MPa and Gerber S_ar = S_a / (1 - (S_m / S_u)^2) = ${Ge.toFixed(5)} MPa. A compressive mean is not corrected (S_ar = S_a). Through the pipeline, the same bar (a 0 to ${2 * sa} MPa shot cycle, S-N curve as in the bar case) lives N = ${Ng.toPrecision(6)} shots with Goodman and ${Nge.toPrecision(6)} with Gerber (the S-N law at the corrected amplitude).`,
    calls: [
      { fn: 'equivalentAmplitude', metric: 'Goodman equivalent amplitude', unit: 'MPa', args: [sa, sm, Su, 'goodman'], value: G, tol: TOL },
      { fn: 'equivalentAmplitude', metric: 'Gerber equivalent amplitude', unit: 'MPa', args: [sa, sm, Su, 'gerber'], value: Ge, tol: TOL },
      { fn: 'equivalentAmplitude', metric: 'compressive mean, no correction', unit: 'MPa', args: [sa, -40, Su, 'goodman'], value: sa, tol: TOL },
      { fn: 'summaryMap.life_shots_min', metric: 'life in shots, Goodman', unit: 'shots', args: [barInput({ sigPeak: 2 * sa, Su, shots })], value: Ng, tol: TOL },
      { fn: 'summaryMap.life_shots_min', metric: 'life in shots, Gerber', unit: 'shots', args: [barInput({ sigPeak: 2 * sa, Su, shots, fatigueSettings: { mean_stress: 'gerber' } })], value: Nge, tol: TOL },
    ] });
}
// ───────── 3. Palmgren-Miner, two blocks, analytic ─────────
{
  // block 1: the recoil block (0 to 44 MPa: amplitude 22, mean 22) for n1 = 1e5 shots; block 2: an accepted block (vibration, amplitude 18 MPa, zero mean) for n2 = 4e6 cycles
  const sa1 = 22, n1 = 1e5, sa2 = 18, n2 = 4e6, Su = SU, years = 5;
  const S1 = goodman(sa1, sa1, Su), S2 = sa2, N1 = life(1e3, 60, 1e7, 20, S1), N2 = life(1e3, 60, 1e7, 20, S2), D1 = n1 / N1, D2 = n2 / N2, D = D1 + D2;
  const block = { id: 'case-vibration', label: 'Case vibration block', cycles: n2, amplitude: { Bar: new Array(8).fill(sa2) } };
  const input = barInput({ sigPeak: 2 * sa1, Su, shots: n1, years, extra: { blocks: [block] } });
  cases.push({ id: 'miner-two-blocks', kind: 'function', title: 'Palmgren-Miner damage summed over two blocks: the recoil block and an accepted vibration block',
    reference: `Closed form (Palmgren 1924, Miner 1945; self-consistency reference): D = n1 / N1 + n2 / N2. Block 1: ${n1} shots of amplitude ${sa1} about a mean ${sa1} MPa, Goodman S_ar = ${S1.toFixed(4)} MPa, N1 = ${N1.toPrecision(6)} cycles, D1 = ${D1.toPrecision(6)}. Block 2: ${n2} cycles of amplitude ${sa2} MPa, zero mean, N2 = ${N2.toPrecision(6)}, D2 = ${D2.toPrecision(6)}. Total D = ${D.toPrecision(6)}, life = ${years} years / D = ${(years / D).toPrecision(6)} years. S-N curve (1e3, 60 MPa) to (1e7, 20 MPa), tensile strength ${Su} MPa.`,
    calls: [
      { fn: 'minerDamage', metric: 'damage from the two blocks (function)', unit: '', args: [[{ n: n1, N: N1 }, { n: n2, N: N2 }]], value: D, tol: TOL },
      { fn: 'summaryMap.damage_peak', metric: 'damage through the pipeline', unit: '', args: [input], value: D, tol: TOL },
      { fn: 'summaryMap.life_years_min', metric: 'life in years through the pipeline', unit: 'years', args: [input], value: years / D, tol: TOL },
    ] });
}
// ───────── 4. the snappy pieces: S-N interpolation across three points, the thermal stress block ─────────
{
  const pts = [[1e3, 60], [1e5, 30], [1e7, 20]], S = 25, Nq = life(1e5, 30, 1e7, 20, S), Na = (N) => 30 * Math.pow(N / 1e5, Math.log10(20 / 30) / Math.log10(100));
  const E = 2000, dA = 48e-6, T0 = 20, Tmin = -20, Tmax = 55, s1 = -E * dA * (Tmin - T0), s2 = -E * dA * (Tmax - T0), a = Math.abs(s2 - s1) / 2, m = Math.max(0, (s1 + s2) / 2);
  cases.push({ id: 'sn-interpolation-and-thermal-block', kind: 'function', title: 'S-N law across three points (the second segment) and the constrained thermal stress block',
    reference: `Closed form (self-consistency reference). Three points (1e3, 60), (1e5, 30), (1e7, 20 MPa): at 25 MPa the second segment applies (30 to 20 MPa over two decades), N = 1e5 (25/30)^(1/b) with b = log10(20/30) / 2 = ${(Math.log10(20 / 30) / 2).toFixed(5)}, N = ${Nq.toPrecision(6)}; and the curve gives ${Na(3e5).toFixed(4)} MPa at 3e5 cycles. Thermal block, a part held rigidly on a rail: sigma(T) = -E dAlpha (T - T0) with E ${E} MPa, dAlpha ${dA}, T0 ${T0}, from ${Tmin} to ${Tmax} degC: ${s1.toFixed(3)} MPa at the cold end and ${s2.toFixed(3)} MPa at the hot end, amplitude ${a.toFixed(4)} MPa, tensile mean ${m.toFixed(4)} MPa.`,
    calls: [
      { fn: 'snLife', metric: 'cycles at 25 MPa on the second segment', unit: 'cycles', args: [pts, S], value: Nq, tol: TOL },
      { fn: 'snAmplitude', metric: 'amplitude at 3e5 cycles', unit: 'MPa', args: [pts, 3e5], value: Na(3e5), tol: TOL },
      { fn: 'thermalStressBlock.a', metric: 'thermal stress amplitude', unit: 'MPa', args: [{ E_Tmin: E, E_Tmax: E, dAlpha: dA, T0, Tmin, Tmax, restraint: 1 }], value: a, tol: TOL },
      { fn: 'thermalStressBlock.m', metric: 'thermal stress mean (tensile part)', unit: 'MPa', args: [{ E_Tmin: E, E_Tmax: E, dAlpha: dA, T0, Tmin, Tmax, restraint: 1 }], value: m, tol: TOL },
      { fn: 'thermalStressBlock.a', metric: 'thermal stress amplitude at half restraint', unit: 'MPa', args: [{ E_Tmin: E, E_Tmax: E, dAlpha: dA, T0, Tmin, Tmax, restraint: 0.5 }], value: a / 2, tol: TOL },
    ] });
}

const out = { analysis: `${FAT}/fatigue`, package: 'examples/ext/fatigue', cases };
fs.writeFileSync(path.join(HERE, 'cases', 'durability-a6b.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`wrote cases/durability-a6b.json: ${cases.length} cases`);
