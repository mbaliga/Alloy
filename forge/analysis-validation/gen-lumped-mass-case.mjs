// Writes cases/structural-lumped-mass.json: the A6 shared piece "component masses" in Structural (A3). A PCB part with mass_g is applied as a lumped mass:
// its inertial force m a, spread over the exposed faces it bears on. The reference is the superposition of two textbook cantilever cases
// (Gere and Goodno: uniform load and a point load), written here independently of the package. Tolerances are fixed here before any run:
//   3 % on the tip deflection (the figure A3 uses for its cantilever cases), 1e-9 relative on the applied force and the lumped mass (exact arithmetic).
//   node analysis-validation/gen-lumped-mass-case.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const G = 9.80665, L = 80, w = 10, t = 10, E = 200000, I = w * t ** 3 / 12, rho = 7800, a = 100 * G, mPart = 20, xc = 40;
const mat = { id: 't-steel', name: 'Test steel', class: 'custom', notes: 'Validation test material.', properties: Object.fromEntries(Object.entries({ k: 1, rho, cp: 500, emissivity: 0.9, E: 2e11, nu: 0.3, yield_strength: 2.5e8, tensile_strength: 4e8, interlayer_factor: 1 }).map(([k, v]) => [k, { value: v, quality: 'measured', sources: ['user'] }])) };
const wLoad = rho * (w * t * 1e-6) * a * 1e-3, P = mPart * 1e-3 * a, dUniform = wLoad * L ** 4 / (8 * E * I), dPoint = P * xc ** 2 * (3 * L - xc) / (6 * E * I), dTot = dUniform + dPoint;
const Ftot = wLoad * L + P;
const out = { analysis: 'xyz.mdhv.structural/structural', package: 'examples/ext/structural', cases: [{
  id: 'cantilever-lumped-mass', title: 'Cantilever under 100 g toward -z with a 20 g PCB part resting on it at mid-span (mass_g, a lumped mass on the faces it bears on)',
  reference: `Superposition of two textbook cantilever cases (Gere and Goodno, table of beam deflections; closed form, self-consistency reference): the body force alone gives delta = w L^4 / (8 E I) = ${dUniform.toFixed(6)} mm (w = rho A a = ${wLoad.toFixed(5)} N/mm, as in cantilever-acceleration-load), and the part's inertial force P = m a = 0.020 kg x ${a.toFixed(3)} m/s2 = ${P.toFixed(4)} N at x = ${xc} mm gives delta = P a^2 (3 L - a) / (6 E I) = ${dPoint.toFixed(6)} mm. Total ${dTot.toFixed(6)} mm within 3 %; the applied force is ${Ftot.toFixed(4)} N (exact) and the lumped mass 20 g.`,
  setup: { features: [{ type: 'box', body: 'Beam', size: [L, w, t], anchor: 'min', pos: [0, 0, 0] }], customMaterials: [mat], customAssign: { Beam: 't-steel' },
    pcb: { components: [{ name: 'part', kind: 'box', role: 'component', box: [xc - 1, xc + 1, 4, 6, t, t + 2], mass_g: mPart }] },
    conditions: { mounts: [{ id: 'wall', kind: 'fixed', body: 'Beam', face: '-x' }], loads: [{ id: 'a', kind: 'acceleration', accel_ms2: a, direction: '-z' }] },
    ext: { 'xyz.mdhv.structural': { settings: { backend: 'cpu', h_mm: 1.25 } } } },
  expect: [{ metric: 'max_displacement', unit: 'mm', value: dTot, tol: { rel: 0.03 } }, { metric: 'applied_force', unit: 'N', value: Ftot, tol: { rel: 1e-9 } }, { metric: 'lumped_mass', unit: 'g', value: mPart, tol: { rel: 1e-9 } }] }] };
fs.writeFileSync(path.join(HERE, 'cases', 'structural-lumped-mass.json'), JSON.stringify(out, null, 1) + '\n');
console.log('wrote cases/structural-lumped-mass.json', dTot.toFixed(6), Ftot.toFixed(4));
