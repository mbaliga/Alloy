// Fatigue, thermal cycling and humidity (A6b): a plugin on the results of Structural (A3) and Thermal 3D (A2). Plain arithmetic, validity "estimate"
// and never more. This file is concatenated after the joint model of the A6a package (examples/ext/joint-creep/main.js, up to its end-of-library marker)
// by tools/bundle-ext.mjs into examples/ext/fatigue/main.js, so the names of that file (matData, jointModel, proposals, confidenceOf, severityFromMargin, ...) are in scope.
//
//   S-N curve         log-log linear between stress-amplitude points [cycles, MPa] for fully reversed loading (R = -1), continued with the last slope beyond 1e7
//                     (the 1e7 point is the last tabulated point, not an endurance limit; a life is capped at N_CAP only to stay finite): N(S) = N1 (S / S1)^(1 / b),  b = ln(S2 / S1) / ln(N2 / N1)           (Basquin, 1910)
//   mean stress       Goodman  S_ar = S_a / (1 - S_m / S_u)   or Gerber  S_ar = S_a / (1 - (S_m / S_u)^2)  for S_m > 0; S_ar = S_a for S_m <= 0; S_m >= S_u: failure
//   cumulative damage Palmgren-Miner  D = sum n_i / N_i  over the load blocks; failure at D = 1                          (Miner, 1945)
//   recoil block      the A3 stress at the shot peak (its recoil preset) scaled linearly to the duty profile's recoil g; the cycle runs between the rest state of the
//                     assembly (bolt preloads alone, from the A3 rest fields; zero without preloads) and that peak: amplitude |peak - rest| / 2, mean rest + (peak - rest) / 2
//   thermal block     the stress of a part held on a rail with another expansion: sigma(T) = -E(T) (alpha_part - alpha_rail) (T - T_assembly) x restraint, over the duty
//                     temperature range, on the part's vertices within three head diameters of the joint
//   vibration block   from A6c (Modes and vibration) when it ran first: input.upstream[...].blocks, three Steinberg bands
//   strength          fatigue strength and the tensile strength scale with temperature (the yield_T factor) and with humidity (the wet strength factor); stress across
//                     the printed layers is divided by the fatigue inter-layer factor, with the same rule as Structural (the tension along the print axis)
// SI inside the formulas for the joints (the A6a functions); stresses here are MPa and lengths mm, the unit is in every name.
const FAT_ID = 'xyz.mdhv.fatigue';
const FAT_STR = 'xyz.mdhv.structural/structural', FAT_T3D = 'xyz.mdhv.thermal-3d/thermal-3d', FAT_STR_EXT = 'xyz.mdhv.structural', FAT_SHOCK = 'xyz.mdhv.shock/shock';
const N_CAP = 1e12;           // cycles: a life beyond this is run-out
const D_CAP = 1e6;            // damage: a vertex that fails at once
const LIFE_CAP_YEARS = 1e5;   // years: what a life number is capped at, so it stays a finite number
const EDGE_FRACTION = 0.85;   // a vertex within this fraction of the Structural peak is "the peak" for the edge-artefact rule
const THERMAL_REGION_HEADS = 3; // the thermal mismatch stress is applied to the vertices of the part within this many head diameters of the joint

// ───────────────────────── S-N curve, mean stress, damage ─────────────────────────
/** Amplitude (MPa, R = -1 reference) the curve gives at N cycles. Log-log linear between points; the end segments are continued. */
function snAmplitude(points, N) {
  let k = 0; while (k < points.length - 2 && N > points[k + 1][0]) k++;
  const [N1, S1] = points[k], [N2, S2] = points[k + 1];
  return S1 * Math.pow(N / N1, Math.log(S2 / S1) / Math.log(N2 / N1));
}
/** Cycles to failure at a fully reversed amplitude S (MPa); Infinity for S <= 0; capped at N_CAP. */
function snLife(points, S) {
  if (!(S > 0)) return Infinity;
  if (!finite(S)) return 0;
  let k = 0; while (k < points.length - 2 && S < points[k + 1][1]) k++;
  const [N1, S1] = points[k], [N2, S2] = points[k + 1], b = Math.log(S2 / S1) / Math.log(N2 / N1);
  return Math.min(N_CAP, N1 * Math.pow(S / S1, 1 / b));
}
/** Fully reversed amplitude equivalent to amplitude sa about the mean sm (MPa), for the ultimate strength Su: Goodman or Gerber; Infinity when the mean reaches Su. */
function equivalentAmplitude(sa, sm, Su, method = 'goodman') {
  if (!(sa > 0)) return 0;
  if (!(sm > 0)) return sa;
  if (!(Su > 0)) return Infinity;
  const r = sm / Su; if (r >= 1) return Infinity;
  return method === 'gerber' ? sa / (1 - r * r) : sa / (1 - r);
}
/** Palmgren-Miner: blocks [{ n (cycles applied), N (cycles to failure at that amplitude) }] -> damage; 1 is failure. */
function minerDamage(blocks) { let D = 0; for (const b of blocks) { if (!(b.n > 0)) continue; D += b.N > 0 ? b.n / b.N : D_CAP; } return Math.min(D, D_CAP); }
/** Damage of one block at one point: the amplitude and mean (MPa) in the layer plane (a_vm, m_vm) and across the layers (a_tn, m_tn), the fatigue inter-layer factor ff. */
function blockDamage({ n, a_vm, m_vm, a_tn, m_tn }, { points, Su, kTW, ff, method }) {
  const a = Math.max(a_vm, ff < 1 ? a_tn / ff : 0), m = Math.max(m_vm, ff < 1 ? m_tn / ff : 0), Sar = equivalentAmplitude(a, m, Su, method);
  const N = snLife(points, Sar / kTW);
  return { D: N === Infinity ? 0 : (N > 0 ? n / N : D_CAP), N, Sar, a, m };
}
/** The thermal block of a part held on something with another expansion: { a, m } in MPa for the stress sigma(T) = -E(T) dAlpha (T - T0) r at Tmin and Tmax. */
function thermalStressBlock({ E_Tmin, E_Tmax, dAlpha, T0, Tmin, Tmax, restraint = 1, Ycap = Infinity }) {
  const lim = (x) => Math.max(-Ycap, Math.min(Ycap, x));
  const s1 = lim(-E_Tmin * dAlpha * (Tmin - T0) * restraint), s2 = lim(-E_Tmax * dAlpha * (Tmax - T0) * restraint);
  return { a: Math.abs(s2 - s1) / 2, m: Math.max(0, (s1 + s2) / 2), s1, s2 };
}

// ───────────────────────── the analysis ─────────────────────────
const fmtS = (x) => (finite(x) ? (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toPrecision(3)) : 'n/a');
const fmtBig = (v) => { if (v >= 1e6) { const [m, e] = v.toExponential(2).split('e'); return `${+m}e${+e}`; } return Math.round(v).toLocaleString('en').replace(/,/g, ' '); }; // 100 000, 3.65e9, 1e12
const fmtY = (y) => (y >= 100 ? y.toFixed(0) : y >= 10 ? y.toFixed(1) : y.toPrecision(3));
const safeName = (s) => String(s).replace(/[^\w.-]/g, '_').slice(0, 24);

function fatigueSettings(input) {
  const st = ((input.project && input.project.ext && input.project.ext[FAT_ID] && input.project.ext[FAT_ID].settings) || {});
  return { mean_stress: st.mean_stress === 'gerber' ? 'gerber' : 'goodman', thermal_restraint: finite(st.thermal_restraint) ? clamp(st.thermal_restraint, 0, 1) : 1, thermal_interlayer: st.thermal_interlayer === 'off' ? 'off' : 'on' };
}

function evaluateFatigue(input) {
  const setup = input.setup, conditions = setup.conditions, duty = conditions.duty || null, up = input.upstream || {}, joints = setup.joints || [];
  const cfg = fatigueSettings(input), validity = 'estimate';
  const flags = [], rows = [], warnings = [], fields = [];
  const bodyMaterial = {}; for (const b of setup.bodies) bodyMaterial[b.name] = { ...b.material, assumed: b.assumed };
  const w0 = joints.length ? joints[0].where : [0, 0, 0];
  const flag = (f, quals) => flags.push({ ...f, confidence: confidenceOf(validity, quals) });
  const gap = (id, body, where, why, fix, level = 'medium') => flag({ id: `gap:${id}`.replace(/[^\w.:-]/g, '_').slice(0, 80), mechanism: 'data_gap', severity: level, body, where, metric: 'data', value: null, limit: null, margin: null, why, fix: { text: fix, proposals: [] } }, []);

  if (!duty) {
    gap('duty', '', w0, 'No duty profile is set, so the shots, the service life and the temperature swing are unknown and no fatigue life was calculated.', 'Pick a duty preset or enter the real duty in Analyze > Duty profile; the presets are placeholders.');
    warnings.push('No duty profile: nothing was evaluated.');
    return { summary: rows, flags, fields, warnings, validity };
  }
  if (duty.placeholder) warnings.push('The duty profile is a placeholder preset (invented round numbers). Replace it with measured duty before reading any result as more than a ranking.');
  const years = duty.life.years, target = duty.life.target_years != null ? duty.life.target_years : years, sf = duty.safety_factor, hum = duty.humidity;
  const shotsTotal = duty.shots.total, perDay = duty.shots.per_day;
  const Tuse0 = duty.temperature.max_C, nTh = duty.temperature.cycles_per_day * 365 * years;
  const useCap = LIFE_CAP_YEARS;

  // ── the Structural result: recoil stress, the rest state, the edge-artefact marker
  const sU = up[FAT_STR] || null, tU = up[FAT_T3D] || null, sRow = (m) => { const r = sU && sU.summary.find((x) => x.metric === m); return r ? r.value : null; };
  const strSet = (input.project && input.project.ext && input.project.ext[FAT_STR_EXT] && input.project.ext[FAT_STR_EXT].settings) || {};
  let gA3 = null, recoilOk = false;
  if (!sU) gap('structural-missing', '', w0, 'Structural (A3) has not been run on this design, so there is no shot stress to take fatigue from; only the thermal cycling was evaluated.', 'Run Analyze > Strength with the load preset "recoil" and a fixed mount, then run this analysis again.');
  else if (!['recoil', 'drop'].includes(strSet.preset || 'none')) gap('structural-preset', '', w0, `The Structural result was not run with a shot load preset ("recoil" or "drop"; it is "${strSet.preset || 'none'}"), so its stress is not the stress of a shot; the recoil block was skipped.`, 'Set the load preset to "recoil" (or "drop") in the Strength settings, run it, then run this analysis again.');
  else { gA3 = sRow('preset_acceleration_g'); if (!(gA3 > 0)) gap('structural-g', '', w0, 'The Structural result carries no recoil acceleration, so the stress cannot be scaled to the duty profile; the recoil block was skipped.', 'Run Strength again with the recoil preset and a non-zero g.'); else recoilOk = true; }
  // Structural puts every non-preload load in one solve: the stress difference peak - rest is only the shot when the recoil preset is the only load
  const extraLoads = recoilOk ? [...(conditions.loads || []).map((l) => `${l.kind} load "${l.id}"`), ...(strSet.self_weight === 'on' ? ['self weight'] : [])] : [];
  if (extraLoads.length) gap('structural-extra-loads', '', w0, `The Structural result has loads besides the recoil preset (${extraLoads.join(', ')}), and the peak minus rest stress contains them all, so scaling it by the recoil g gives a wrong shot stress; the recoil damage is shown with the confidence capped at low.`, 'Run Strength with only the recoil preset (and bolt preloads), no other loads and self weight off, then run this analysis again.', 'low');
  // A6d: when Shock (the shock response spectrum of the recoil pulse on the modes of this design) has run, its dynamic amplification factor replaces the quasi-static (constant-g) assumption below
  const shU = up[FAT_SHOCK] || null, shRow = (m) => { const r = shU && shU.summary.find((x) => x.metric === m); return r ? r.value : null; }, dafRaw = recoilOk && shRow('dynamic_amplification_recoil') > 0 ? shRow('dynamic_amplification_recoil') : null, dafShot = dafRaw !== null ? Math.max(1, dafRaw) : null;
  const kStatic = recoilOk ? duty.shots.peak_g / gA3 : 0, kShot = kStatic * (dafShot || 1);
  if (recoilOk) {
    if (dafRaw !== null && dafRaw < 1) gap('shock-daf-below-one', '', w0, `Shock (A6d) found a dynamic amplification of ${dafRaw.toFixed(3)} for the recoil pulse (mass capture ${shRow('shock_recoil_mass_capture') !== null ? (100 * shRow('shock_recoil_mass_capture')).toFixed(0) + ' %' : 'unknown'}, eigen solve ${shRow('shock_recoil_converged') === 0 ? 'not converged' : 'converged'}). A ratio below 1 comes from the modes not kept, which a short pulse excites, so it is not used to lower the shot stress: the constant-g stress is kept (factor 1).`, 'Raise the number of modes in Analyze > Shock, or keep the quasi-static stress; a lower shot stress needs a measured pulse.', 'low');
    if (dafShot) {
      warnings.push(`Recoil: the Structural stress was computed at ${gA3.toFixed(0)} g (its ${strSet.preset} preset${strSet.preset === 'drop' ? ', taken as the shot' : ''}); linear elasticity scales it to the duty profile's ${duty.shots.peak_g} g (factor ${kStatic.toFixed(3)}), and the dynamic amplification found by Shock (A6d) for the ${duty.shots.pulse_ms} ms pulse, ${dafShot.toFixed(3)} (the stress of the pulse over the quasi-static stress of the same modes; a ratio below 1 is not used, the factor is at least 1), multiplies it: total factor ${kShot.toFixed(3)}. This replaces the constant-g assumption for the shot; it is a single factor for the whole part and applies to the axis Shock found worst (${shRow('shock_recoil_axis') !== null ? 'xyz'[shRow('shock_recoil_axis')] : 'unknown'}), not to the direction of Structural's preset.`);
      rows.push({ metric: 'shock_amplification', value: +dafShot.toPrecision(5), unit: '' });
    } else warnings.push(`Recoil: the Structural stress was computed at ${gA3.toFixed(0)} g (its ${strSet.preset} preset${strSet.preset === 'drop' ? ', taken as the shot' : ''}); linear elasticity scales it to the duty profile's ${duty.shots.peak_g} g (factor ${kShot.toFixed(3)}). Quasi-static: the dynamic amplification of the half-sine pulse (${duty.shots.pulse_ms} ms) is not modelled, which can make the real stress higher (run Shock, A6d, first to include it).`);
    rows.push({ metric: 'shot_scale_factor', value: +kShot.toPrecision(6), unit: '' });
  }
  const peakBoundary = sRow('peak_on_boundary') === 1, a3Max = sRow('max_von_mises');
  const pcbParts = ((setup.pcb && setup.pcb.components) || []).filter((c) => (c.role || 'component') === 'component' || c.role === 'board');
  if (recoilOk && pcbParts.length && !pcbParts.some((c) => c.mass_g > 0)) gap('component-mass', '', w0, 'No part on the board has a mass (mass_g), so the inertia of the electronics is not in the Structural stress and the recoil damage is underestimated.', 'Set the mass in grams on the PCB parts (Objects > PCB parts), run Strength again, then this analysis.', 'low');
  else if (recoilOk && pcbParts.some((c) => !(c.mass_g > 0))) warnings.push(`PCB parts without a mass (mass_g): ${pcbParts.filter((c) => !(c.mass_g > 0)).map((c) => c.name).join(', ')}; their inertia is not in the Structural stress.`);

  // ── blocks accepted from other packages (A6c vibration): { id, label, cycles, amplitude:{[body]: Float32Array MPa}, mean?:{[body]: Float32Array} }
  const extBlocks = []; for (const u of Object.values(up)) for (const b of (u.blocks || [])) if (b && b.cycles > 0 && b.amplitude) extBlocks.push(b);
  if (!extBlocks.length) warnings.push('No vibration block: there is no Modes and vibration result (A6c) to take one from (run it before this); vibration fatigue is not evaluated.');

  const massKgAll = input.bodies.reduce((a, b) => { const bm = bodyMaterial[b.name]; return a + (bm && bm.props.rho ? b.volume_mm3 * 1e-9 * bm.props.rho : 0); }, 0);
  const worstOf = { life: Infinity, shots: Infinity, D: 0, where: null, body: '' };
  const perJointThermal = new Map(); // joint id -> { body, block, E, ... } for the joint flags

  for (const b of input.bodies) {
    const mat = bodyMaterial[b.name], nv = b.positions.length / 3, bodyWhere = [(b.bbox.min[0] + b.bbox.max[0]) / 2, (b.bbox.min[1] + b.bbox.max[1]) / 2, (b.bbox.min[2] + b.bbox.max[2]) / 2];
    if (!mat) continue;
    // an assumed default material (the body has none): its typical data is used so the life is a number, the flag says it is an estimate on an assumed material
    if (mat.assumed) gap(`material:${b.name}`, b.name, bodyWhere, `Body "${b.name}" has no material assigned: ${mat.name} is ASSUMED, so its life uses that material's typical fatigue data and is an estimate.`, 'Assign the real material in Analyze > Materials.', 'low');
    const du = mat.durability || {}, fat = du.fatigue;
    if (!fat) { gap(`fatigue:${b.name}`, b.name, bodyWhere, `${mat.name} (${b.name}) has no fatigue data (S-N points), so its life was not calculated.`, `Add a durability.fatigue block (S-N amplitude points at R = -1, quality and sources) to the material through set_material, or choose a material that has one.`); continue; }
    const Su0 = mat.props.tensile_strength != null ? mat.props.tensile_strength / 1e6 : null;
    if (!(Su0 > 0)) { gap(`tensile:${b.name}`, b.name, bodyWhere, `${mat.name} (${b.name}) has no tensile strength, which the mean-stress correction needs, so its life was not calculated.`, 'Enter the tensile strength of the material in Analyze > Materials.'); continue; }
    const plastic = isPlasticMat(mat), quals = [fat.quality, mat.quality.tensile_strength]; if (mat.assumed) quals.push('estimate');
    let fl = fat.interlayer ? fat.interlayer.value : null;
    const fdm = mat.cls === 'fdm-polymer' || (mat.props.interlayer_factor != null && mat.props.interlayer_factor < 1);
    if (fl == null && fdm) { gap(`interlayer:${b.name}`, b.name, bodyWhere, `${mat.name} (${b.name}) has no fatigue inter-layer factor, so stress across the printed layers is not knocked down in the life; the result is optimistic for loads across the layers.`, 'Add durability.fatigue.interlayer (a factor on the fatigue strength across the layers) to the material.', 'low'); quals.push('estimate'); }
    if (fl != null) quals.push(fat.interlayer.quality); else fl = 1;
    // temperature and humidity factors on the strength (the S-N curve and the tensile strength scale together)
    if (!du.yield_T && plastic) { gap(`yieldT:${b.name}`, b.name, bodyWhere, `${mat.name} (${b.name}) has no strength against temperature, so the fatigue strength is not corrected for the local temperature.`, 'Add durability.yield_T (factors on the strength at a few temperatures).', 'low'); quals.push('estimate'); }
    else if (du.yield_T && plastic) quals.push(du.yield_T.quality);
    let wetF = 1;
    if (hum !== 'dry' && plastic) {
      if (du.wet && du.wet[hum]) { wetF = du.wet[hum].strength; quals.push(du.wet.quality); }
      else { gap(`wet:${b.name}`, b.name, bodyWhere, `${mat.name} (${b.name}) has no wet/dry factors, so the duty humidity (${hum}) is not applied to its fatigue strength.`, 'Add durability.wet (conditioned and wet factors on E and strength) to the material.', 'low'); quals.push('estimate'); }
    }
    const kT = (T) => (du.yield_T && plastic ? interp(du.yield_T.points, T) : 1), points = fat.points;

    // ── per-vertex arrays from the upstream results
    const fld = (u, name) => { const f = u && (u.fields || []).find((x) => x.name === `${name}:${b.name}` && x.data && x.data.length === nv); return f ? f.data : null; };
    const vmP = recoilOk ? fld(sU, 'von_mises') : null, spP = recoilOk ? fld(sU, 'sigma_print') : null, vmR = recoilOk ? fld(sU, 'von_mises_rest') : null, spR = recoilOk ? fld(sU, 'sigma_print_rest') : null;
    const useRecoil = recoilOk && vmP && spP;
    if (recoilOk && !useRecoil) gap(`fields:${b.name}`, b.name, bodyWhere, `The Structural result has no stress field for "${b.name}" (it returns at most 16 fields, or the body has no vertices in it), so the recoil block was skipped for this body.`, 'Run Strength again (fewer bodies, or check the supports).');
    const Tf = fld(tU, 'surface_temperature');
    const tempSource = Tf ? `the Thermal 3D surface temperature (${tU.validity})` : `${Tuse0} °C, the duty profile maximum`;
    const Dtot = new Float64Array(nv), Drec = new Float64Array(nv), Dth = new Float64Array(nv), Dvib = new Float64Array(nv);
    const worstSar = new Float32Array(nv), worstM = new Float32Array(nv);
    const Su = (T) => Su0 * kT(T) * wetF;

    // recoil block, per vertex
    if (useRecoil && shotsTotal > 0) {
      for (let i = 0; i < nv; i++) {
        const T = Tf ? Tf[i] : Tuse0, vp = vmP[i], vr = vmR ? vmR[i] : 0, tp = Math.max(0, spP[i]), tr = spR ? Math.max(0, spR[i]) : 0;
        const dvm = (vp - vr) * kShot, dtn = (tp - tr) * kShot;
        const r = blockDamage({ n: shotsTotal, a_vm: Math.abs(dvm) / 2, m_vm: Math.max(0, vr + dvm / 2), a_tn: Math.abs(dtn) / 2, m_tn: Math.max(0, tr + dtn / 2) }, { points, Su: Su(T), kTW: kT(T) * wetF, ff: fl, method: cfg.mean_stress });
        Drec[i] = r.D; worstSar[i] = Number.isFinite(r.Sar) ? r.Sar : 1e9; worstM[i] = r.m;
      }
    }
    // thermal block, on the vertices near a joint on this body whose other clamped part expands differently
    const thermalJoints = [], thermalBlocks = [];
    const thermalDamage = (bk, T, wf) => blockDamage({ n: nTh, a_vm: bk.a, m_vm: bk.m, a_tn: cfg.thermal_interlayer === 'on' ? bk.a : 0, m_tn: cfg.thermal_interlayer === 'on' ? bk.m : 0 }, { points, Su: Su0 * kT(T) * wf, kTW: kT(T) * wf, ff: fl, method: cfg.mean_stress });
    for (const j of joints) {
      const mine = j.clamps.some((c) => c.body === b.name) || (j.anchor && j.anchor.body === b.name);
      const ext = j.clamps.find((c) => c.external && c.material && setup.materialsById && setup.materialsById[c.material]);
      if (mine && nTh > 0 && !ext) {
        const xc = j.clamps.find((c) => c.external);
        if (xc) gap(`thermal-rail:${j.id}:${b.name}`, b.name, j.where, `Joint ${j.name}: the external part it is held on (${xc.material ? `material "${xc.material}" is not in the material table` : 'no material'}) has no expansion data, so the thermal mismatch stress of ${b.name} was not calculated.`, 'Assign a material to the external part in Analyze > Joints.', 'low');
      }
      if (!mine || !ext || nTh <= 0) continue;
      const assemblyKnown = j.tightening.assembly_C != null, T0 = assemblyKnown ? j.tightening.assembly_C : 20;
      if (!assemblyKnown) { gap(`thermal-assembly:${j.id}:${b.name}`, b.name, j.where, `Joint ${j.name}: no assembly temperature is set, so 20 °C was assumed as the stress-free temperature of the thermal mismatch.`, 'Enter the assembly temperature in Analyze > Joints.', 'low'); quals.push('estimate'); }
      const em = setup.materialsById[ext.material], Tmin = duty.temperature.min_C, Tmax = duty.temperature.max_C;
      const dA = matData(mat, T0, 'dry'), dE1 = matData(mat, Tmin, hum), dE2 = matData(mat, Tmax, hum), dX = matData(em, T0, 'dry');
      if (dA.alpha == null || dX.alpha == null || dE1.E == null || dE2.E == null) { gap(`thermal-data:${j.id}:${b.name}`, b.name, j.where, `Joint ${j.name}: the expansion or modulus of ${dA.alpha == null || dE1.E == null ? mat.name : em.name} is missing, so the thermal mismatch stress was not calculated.`, 'Add durability.cte and E to the material.', 'medium'); continue; }
      const mkBlk = (hh) => { const e1 = hh === hum ? dE1 : matData(mat, Tmin, hh), e2 = hh === hum ? dE2 : matData(mat, Tmax, hh), Yh = matData(mat, Tmax, hh).Y; return e1.E == null || e2.E == null ? null : thermalStressBlock({ E_Tmin: e1.E / 1e6, E_Tmax: e2.E / 1e6, dAlpha: dA.alpha - dX.alpha, T0, Tmin, Tmax, restraint: cfg.thermal_restraint, Ycap: Yh != null ? Yh / 1e6 : Infinity }); };
      const blk = mkBlk(hum), blkDry = mkBlk('dry'), Y = matData(mat, Tmax, hum).Y;
      const capped = Y != null && (Math.abs(blk.s1) >= Y / 1e6 - 1e-9 || Math.abs(blk.s2) >= Y / 1e6 - 1e-9);
      const tq = [dA.qualities, dE1.qualities, dX.qualities].flat(); quals.push(...tq.filter((q) => q));
      const R = THERMAL_REGION_HEADS * (BOLTS[sizeKey(j.bolt.size)] || BOLTS.M3).dk, near = [];
      let best = Infinity, bi = -1;
      for (let i = 0; i < nv; i++) { const d = Math.hypot(b.positions[3 * i] - j.where[0], b.positions[3 * i + 1] - j.where[1], b.positions[3 * i + 2] - j.where[2]); if (d <= R) near.push(i); if (d < best) { best = d; bi = i; } }
      if (!near.length && bi >= 0) near.push(bi);
      let Dj = 0, Sj = 0;
      for (const i of near) {
        const T = Tf ? Tf[i] : Tuse0, r = thermalDamage(blk, T, wetF);
        // one temperature history per vertex: where two joints overlap the larger block counts, they are not added
        Dth[i] = Math.max(Dth[i], r.D); if (r.D >= Dj) { Dj = r.D; Sj = r.Sar; }
        if (!worstSar[i]) { worstSar[i] = Number.isFinite(r.Sar) ? r.Sar : 1e9; worstM[i] = r.m; }
      }
      thermalJoints.push(j.id); thermalBlocks.push({ near: new Set(near), blkDry });
      perJointThermal.set(j.id, { body: b.name, D: Dj, Sar: Sj, blk, capped, region: near.length, dAlpha: dA.alpha - dX.alpha, ext: em.name, q: [...quals], R, T0 });
      if (capped) warnings.push(`Joint ${j.name}: the elastic thermal stress (${fmtS(Math.max(Math.abs(blk.s1), Math.abs(blk.s2)))} MPa at full restraint) reaches the yield strength of ${mat.name}; it was limited to yield (the part would yield or slip on the rail). Lower the restraint in the settings if the joint slides.`);
    }
    // blocks from other packages
    const vibDamage = (eb, am, mm_, i, wf) => { const T = Tf ? Tf[i] : Tuse0; return blockDamage({ n: eb.cycles, a_vm: am[i], m_vm: mm_ ? Math.max(0, mm_[i]) : 0, a_tn: 0, m_tn: 0 }, { points, Su: Su0 * kT(T) * wf, kTW: kT(T) * wf, ff: fl, method: cfg.mean_stress }).D; };
    for (const eb of extBlocks) {
      const am = eb.amplitude[b.name]; if (!am || am.length !== nv) continue; const mm_ = eb.mean && eb.mean[b.name];
      for (let i = 0; i < nv; i++) Dvib[i] += vibDamage(eb, am, mm_, i, wetF);
    }
    for (let i = 0; i < nv; i++) Dtot[i] = Drec[i] + Dth[i] + Dvib[i];
    if (!useRecoil && !thermalJoints.length && !extBlocks.length) continue;

    // worst vertex
    let iw = 0; for (let i = 1; i < nv; i++) if (Dtot[i] > Dtot[iw]) iw = i;
    const Dw = Dtot[iw], lifeY = Dw > 0 ? Math.min(useCap, years / Dw) : useCap, wh = [b.positions[3 * iw], b.positions[3 * iw + 1], b.positions[3 * iw + 2]];
    // shots: capped where the years are, so the two never disagree (100 000 years at 36 500 shots a year is 3.65e9 shots, not the 1e12 run-out of the curve)
    const capY = lifeY >= useCap, shotCap = Math.min(N_CAP, years > 0 ? (shotsTotal / years) * useCap : Infinity), rawShots = Dw > 0 ? shotsTotal / Dw : Infinity;
    const lifeShots = shotsTotal > 0 ? (capY || rawShots >= shotCap ? shotCap : rawShots) : Infinity, capS = shotsTotal > 0 && (capY || rawShots >= shotCap);
    const margin = capMargin(lifeY / target), sev = severityFromMargin(margin, sf);
    // the life field: years, capped so one colour scale shows the structure of the damage rather than run-out
    const capDraw = Math.max(10 * target, 1), life = new Float32Array(nv);
    for (let i = 0; i < nv; i++) life[i] = Dtot[i] > 0 ? Math.min(capDraw, years / Dtot[i]) : capDraw;
    fields.push({ name: `fatigue_life_years:${b.name}`, unit: 'years', kind: 'surface', body: b.name, data: life, range: [0, capDraw], note: `colours drawn up to ${fmtBig(capDraw)} years (10 x the target life); a longer life shows as the top colour`, brief: `drawn up to ${fmtBig(capDraw)} years (capped)` });
    const shares = [['recoil', Drec[iw]], ['thermal cycling', Dth[iw]], ['vibration', Dvib[iw]]].filter((x) => x[1] > 0).sort((a, c) => c[1] - a[1]);
    const dom = shares.length ? `${shares[0][0]} ${(100 * shares[0][1] / Dw).toFixed(0)} %` : 'no block';
    // edge artefact: the worst vertex is within EDGE_FRACTION of the Structural peak, and Structural put that peak on a boundary voxel
    const edge = useRecoil && Drec[iw] > 0 && peakBoundary && a3Max > 0 && vmP[iw] >= EDGE_FRACTION * a3Max;
    let conf = confidenceOf(validity, quals); if (extraLoads.length && Drec[iw] > 0) conf = 'low'; if (edge) conf = conf === 'high' ? 'medium' : 'low';
    const humNote = hum !== 'dry' && plastic && wetF !== 1 ? `; humidity ${hum} x${wetF}` : '';
    const why = `${mat.name}: at the worst point the damage over ${years} years is ${Dw >= 100 ? '>100' : Dw.toPrecision(3)} (${dom}), a life of ${capY ? `over ${fmtBig(lifeY)} years (capped)` : `${fmtY(lifeY)} years`} (${Number.isFinite(lifeShots) ? `${capS ? 'over ' : ''}${fmtBig(lifeShots)} shots${capS ? ', capped' : ''}` : 'no shots'}) against the ${target} years targeted; equivalent amplitude ${fmtS(worstSar[iw])} MPa after the ${cfg.mean_stress} correction${humNote}, at ${Tf ? Tf[iw].toFixed(0) + ' °C (' + tempSource + ')' : tempSource}.${edge ? ' The peak is an edge artefact likely: confirm with the Alloy Runner (A4).' : ''}`.slice(0, 400);
    // fixes: typed ops
    const proposalsF = [], enc = (input.project.features || []).find((f) => (f.type === 'enclosure' || f.type === 'shell_box') && (f.type === 'enclosure' ? (f.body || 'Shell') === b.name || (f.capBody || 'Cap') === b.name : f.body === b.name) && f.wall);
    if (enc) { const w = Number(enc.wall), nw = Number.isFinite(w) ? String(+(w + 0.8).toFixed(2)) : `(${enc.wall}) + 0.8`; proposalsF.push({ id: 'wall', label: `Thicker wall: ${enc.wall} to ${nw} mm on "${enc.name || enc.type}" (more section, lower stress everywhere; the enclosure is regenerated)`, ops: [{ op: 'update_feature', id: enc.id, set: { wall: nw } }] }); }
    proposalsF.push({ id: 'rib', label: `Add a 10 x 6 x 1.6 mm rib block to "${b.name}" at the worst point (a union; check the fit and place it with Move)`, ops: [{ op: 'add_feature', feature: { type: 'box', body: b.name, name: `Rib at fatigue peak`, size: [10, 6, 1.6], anchor: 'center', pos: wh.map((v) => +v.toFixed(2)) } }] });
    flag({ id: `fatigue:${b.name}`.replace(/[^\w.:-]/g, '_').slice(0, 80), mechanism: 'fatigue', severity: sev, body: b.name, where: wh, metric: 'fatigue_life_years', value: lifeY, limit: target, margin, why,
      fix: { text: `Lower the peak stress where the damage is highest: a larger fillet or radius there (no fillet operation exists yet, model it by hand), a thicker wall, a rib, or a material with a better S-N curve${hum !== 'dry' ? ' and less moisture sensitivity' : ''}. Replace the typical fatigue data with your own S-N test to move the confidence off low.`, proposals: proposalsF } }, quals);
    flags[flags.length - 1].confidence = conf;
    // humidity: only when it moves the severity
    if (hum !== 'dry' && plastic && wetF !== 1) {
      const Dd = (() => { // the same stresses, every block at the worst vertex recomputed with the dry strength and the dry modulus
        const T = Tf ? Tf[iw] : Tuse0; let d = 0;
        if (useRecoil) { const vp = vmP[iw], vr = vmR ? vmR[iw] : 0, tp = Math.max(0, spP[iw]), tr = spR ? Math.max(0, spR[iw]) : 0, dvm = (vp - vr) * kShot, dtn = (tp - tr) * kShot;
          d += blockDamage({ n: shotsTotal, a_vm: Math.abs(dvm) / 2, m_vm: Math.max(0, vr + dvm / 2), a_tn: Math.abs(dtn) / 2, m_tn: Math.max(0, tr + dtn / 2) }, { points, Su: Su0 * kT(T), kTW: kT(T), ff: fl, method: cfg.mean_stress }).D; }
        let dth = 0; for (const tb of thermalBlocks) if (tb.near.has(iw) && tb.blkDry) dth = Math.max(dth, thermalDamage(tb.blkDry, T, 1).D);
        d += dth;
        for (const eb of extBlocks) { const am = eb.amplitude[b.name]; if (am && am.length === nv) d += vibDamage(eb, am, eb.mean && eb.mean[b.name], iw, 1); }
        return d; })();
      const marginDry = Dd > 0 ? capMargin((years / Dd) / target) : CAP, sevDry2 = severityFromMargin(marginDry, sf);
      if (SEVRANK[sev] < SEVRANK[sevDry2]) flag({ id: `moisture:${b.name}`.replace(/[^\w.:-]/g, '_').slice(0, 80), mechanism: 'moisture', severity: sev, body: b.name, where: wh, metric: 'fatigue_life_ratio_duty_humidity_over_dry', value: Dd > 0 && Dw > 0 ? Math.min(1, Dd / Dw) : 1, limit: 1, margin,
        why: `${mat.name} at ${hum === 'wet' ? 'saturation' : '50 % RH'} loses ${((1 - wetF) * 100).toFixed(0)} % of its strength (typical data), which moves the fatigue flag from ${sevDry2} (dry) to ${sev}; the life is ${(Dd / Dw * 100).toFixed(0)} % of the dry life (value: wet life over dry life, 1 means no loss; the margin is the wet-case life margin).`,
        fix: { text: 'Keep the part dry (seal it, a coating), or choose a material that absorbs less water.', proposals: [{ id: 'pc', label: 'Use PC (absorbs little water; check its fatigue data in your material table)', ops: [{ op: 'set_body_material', body: b.name, material: 'pc' }] }] } }, quals);
    }
    // rows
    const R = (metric, value, unit, where, capped) => rows.push({ metric, value: +Number(value).toPrecision(6), unit, ...(where ? { where } : {}), ...(capped ? { capped: true } : {}) }); // capped: the true value is above this one (the UI says "over … (capped)")
    const key = safeName(b.name);
    R(`life_years.${key}`, lifeY, 'years', wh, capY); R(`damage.${key}`, Math.min(Dw, D_CAP), '', wh);
    if (Number.isFinite(lifeShots)) R(`life_shots.${key}`, lifeShots, 'shots', wh, capS);
    R(`damage_recoil.${key}`, Drec[iw], ''); R(`damage_thermal.${key}`, Dth[iw], ''); R(`damage_vibration.${key}`, Dvib[iw], '');
    R(`amplitude_equivalent.${key}`, Math.min(worstSar[iw], 1e6), 'MPa'); R(`mean_stress.${key}`, worstM[iw], 'MPa');
    if (lifeY < worstOf.life || (lifeY === worstOf.life && !worstOf.where)) { worstOf.life = lifeY; worstOf.shots = lifeShots; worstOf.D = Dw; worstOf.where = wh; worstOf.body = b.name; worstOf.capY = capY; worstOf.capS = capS; }
    if (Tf) warnings.push(`Body "${b.name}": the local temperature of each surface vertex comes from ${tempSource}.`); else warnings.push(`Body "${b.name}": no Thermal 3D result on this design, so the duty profile maximum (${Tuse0} °C) is used everywhere; run Heat 3D to use the local temperature.`);
    if (edge) warnings.push(`Body "${b.name}": the worst point is the Structural stress peak, which Structural reports on a boundary voxel (edge artefact likely); confidence lowered one step. Confirm with the Alloy Runner (A4).`);
  }
  if (worstOf.where) { rows.unshift({ metric: 'life_years_min', value: +worstOf.life.toPrecision(6), unit: 'years', where: worstOf.where, ...(worstOf.capY ? { capped: true } : {}) }); if (Number.isFinite(worstOf.shots)) rows.push({ metric: 'life_shots_min', value: +worstOf.shots.toPrecision(6), unit: 'shots', ...(worstOf.capS ? { capped: true } : {}) }); rows.push({ metric: 'damage_peak', value: Math.min(worstOf.D, D_CAP), unit: '' }); }
  if (recoilOk) rows.push({ metric: 'structural_acceleration_g', value: gA3, unit: 'g' });
  rows.push({ metric: 'target_life', value: target, unit: 'years' }, { metric: 'service_life', value: years, unit: 'years' }, { metric: 'shots_per_day', value: perDay, unit: '' });

  // ── joints: thermal cycling (fatigue of the part on the rail, preload change, clamp gap), the A6a joint model
  for (const j of joints) {
    const where = j.where, id = j.id, at = (s) => `joint:${id}:${s}`.replace(/[^\w.:-]/g, '_').slice(0, 80);
    const massKg = j.carried_mass_g != null ? j.carried_mass_g / 1000 : massKgAll;
    const upT = (() => { for (const [uid, u] of Object.entries(up)) { const p = (u.probes || []).find((q) => q.joint === j.id && /temperature/i.test(q.field) && q.unit === '°C'); if (p) return { T: p.value, src: `the ${uid} temperature at the joint (${u.validity})` }; } return null; })();
    const m = jointModel(j, { materials: setup.materialsById || {}, bodyMaterial, duty, ambientC: conditions.ambient.temperature_K - 273.15, massKg, useC: upT ? upT.T : null, useSource: upT ? upT.src : null });
    const tj = perJointThermal.get(id), body = bodyOfJoint(j);
    if (tj) {
      const lifeY = tj.D > 0 ? Math.min(useCap, years / tj.D) : useCap, margin = capMargin(lifeY / target);
      flag({ id: at('thermal-fatigue'), mechanism: 'thermal_cycling', severity: severityFromMargin(margin, sf), body: tj.body, where, metric: 'thermal_fatigue_life_years', value: lifeY, limit: target, margin,
        why: `${tj.body} is held on ${tj.ext} (expansion difference ${(tj.dAlpha * 1e6).toFixed(0)} ppm/K); ${duty.temperature.min_C} to ${duty.temperature.max_C} °C, ${duty.temperature.cycles_per_day}/day, swings its stress by ${fmtS(2 * tj.blk.a)} MPa (restraint ${cfg.thermal_restraint}${cfg.thermal_interlayer === 'on' ? '; the stress is divided by the inter-layer factor because its direction is unknown, the setting thermal_interlayer turns this off' : '; no inter-layer knock-down'}), a thermal-cycling life of ${fmtY(lifeY)} years.`.slice(0, 400),
        fix: { text: 'Let the part slide on the rail (a slotted hole, a compliant washer), pick a part material whose expansion is closer to the rail, or lower the temperature swing. No typed operation does this today.', proposals: [] } }, tj.q);
    }
    if (!m.ok) { gap(`joint:${id}`, body, where, `Joint ${j.name}: the preload change with temperature was not calculated (${m.reason}).`, 'Complete the joint and its materials (Analyze > Joints), then run again.'); continue; }
    if (!(m.alphaOk)) { gap(`joint-cte:${id}`, body, where, `Joint ${j.name}: a clamped layer or the bolt has no thermal expansion, so the preload change with temperature was not calculated.`, 'Add durability.cte to the materials.'); continue; }
    const q = m.qual, Tmin = m.Tmin, Tmax = m.Tmax;
    const Fnom0 = m.force(m.FM, m.T0), Fnom = [Tmin, Tmax].map((T) => m.force(m.FM, T));
    const lossFrac = Fnom0 > 0 ? Math.max(0, (Fnom0 - Math.min(...Fnom)) / Fnom0) : 1, allowed = 1 - MIN_KEEP_FRACTION;
    const m1 = lossFrac > 0 ? capMargin(allowed / lossFrac) : CAP;
    flag({ id: at('preload-change'), mechanism: 'thermal_cycling', severity: severityFromMargin(m1, sf), body, where, metric: 'preload_loss_fraction_over_temperature', value: lossFrac, limit: allowed, margin: m1,
      why: `Between ${Tmin.toFixed(0)} and ${Tmax.toFixed(0)} °C the expansion of the clamped parts against the bolt changes the nominal preload by up to ${(lossFrac * 100).toFixed(0)} % (${fmtN(Fnom0)} N at assembly); a joint with under ${(MIN_KEEP_FRACTION * 100).toFixed(0)} % left is treated as no longer clamping (a placeholder floor).`,
      fix: { text: 'A metal compression sleeve (steel parts expand with the bolt), a stiffer clamp or a larger bolt keeps the preload steadier over the temperature range.', proposals: proposals(j, ['sleeve', 'size', 'grade'], m) } }, q);
    // clamp gap: the thermal drop of the minimum-scatter preload against what is left after embedding and creep
    const Fref = m.force(m.FMmin, m.T0), raw = [Tmin, Tmax].map((T) => m.forceRaw(m.FMmin, T)), drop = Math.max(0, Fref - Math.min(...raw)), Fres = duty && m.creepKnown ? Math.min(Fref, m.cMin.force(m.Trest)) : Fref;
    if (duty && !m.creepKnown) gap(`joint-creep:${id}`, body, where, `Joint ${j.name}: creep data is missing for a clamped layer, so the preload left for the clamp-gap check is after embedding only.`, 'Add durability.creep to the clamped materials.', 'low');
    const m2 = drop > 0 ? capMargin(Fres / drop) : CAP;
    flag({ id: at('clamp-gap'), mechanism: 'thermal_cycling', severity: severityFromMargin(m2, sf), body, where, metric: 'preload_left_over_thermal_drop', value: Fres, limit: drop, margin: m2,
      why: `The clamp keeps ${fmtN(Fres)} N at the worst scatter (${m.creepKnown && duty ? 'after embedding and creep' : 'after embedding; creep data is missing'}) against a thermal preload drop of ${fmtN(drop)} N over ${Tmin.toFixed(0)} to ${Tmax.toFixed(0)} °C${m2 < 1 ? ': the joint opens (a gap) at the extreme' : ''}.`.slice(0, 400),
      fix: { text: 'Take the plastic out of the bolt load path with a metal compression sleeve, or tighten to a higher preload with a larger bolt; a thread locker does not help the gap.', proposals: proposals(j, ['sleeve', 'size', 'grade'], m) } }, q);
    R_(rows, `${safeName(id)}.preload_loss_fraction`, lossFrac, '', where); R_(rows, `${safeName(id)}.thermal_drop_N`, drop, 'N', where);
  }
  warnings.push(...FATIGUE_ASSUMPTIONS.map((a) => 'Assumption: ' + a));
  if (rows.length > 190) { warnings.push(`Only the first 190 of ${rows.length} summary rows are returned; the flags are complete.`); rows.length = 190; }
  return { summary: rows, flags, fields, warnings, validity };
}
/** The summary as a nested object, life_years.Shell -> out.life_years.Shell (for the validation harness, which reads one number per call). */
function summaryMap(input) {
  const out = {};
  for (const r of evaluateFatigue(input).summary) { const i = r.metric.indexOf('.'); if (i < 0) out[r.metric] = r.value; else (out[r.metric.slice(0, i)] = out[r.metric.slice(0, i)] || {})[r.metric.slice(i + 1)] = r.value; }
  Object.defineProperty(out, 'validity', { value: 'estimate', enumerable: false });
  return out;
}
const R_ = (rows, metric, value, unit, where) => rows.push({ metric, value: +Number(value).toPrecision(6), unit, ...(where ? { where } : {}) });
const SEVRANK = { high: 0, medium: 1, low: 2, info: 3 };

const FATIGUE_ASSUMPTIONS = [
  'S-N data are typical values for the material class (quality "typical": not from a datasheet and not measured), R = -1, unnotched, log-log linear between the points and continued past 1e7 cycles with the last slope (no endurance limit). Plastic fatigue data is scarce and grade, print and process specific; use the life to rank designs and find the weakest place.',
  'Recoil: the Structural stress is quasi-static and linear in the load; it is scaled from the g of its recoil preset to the g of the duty profile. The cycle runs from the rest state of the assembly (the bolt preloads alone, when Structural had any) to the shot peak; the pulse shape and dynamic amplification are not modelled unless Shock (A6d) ran first, whose amplification factor then multiplies the scaled stress.',
  'Stress is the von Mises stress recovered over 2 voxels by Structural at the surface vertex; stair-steps inflate it at curved edges (an edge artefact likely at the peak lowers the confidence one step and says to confirm with the Alloy Runner). Von Mises is unsigned, so every mean stress is treated as tensile (conservative).',
  'Mean stress: Goodman (or Gerber, a setting) against the tensile strength at the local temperature and humidity; a compressive or zero mean is not corrected. Damage: Palmgren-Miner, linear, no sequence effects; failure at D = 1. Life in shots and in years assume the loading continues at the duty rate.',
  'Temperature: the local surface temperature from Thermal 3D when it has been run on this design, otherwise the duty profile maximum everywhere (hot plastic is weaker, so this is conservative). Humidity: the duty condition scales the fatigue strength with the wet factor of the material when it has one, otherwise a data gap says so.',
  'FDM: stress along the print axis (tension) is divided by the fatigue inter-layer factor of the material, the same rule Structural uses for the static safety factor with its own factor; the thermal mismatch stress has no known direction and is divided by it too (the setting thermal_interlayer turns this off).',
  'Thermal cycling: the part is treated as held rigidly on the rail (restraint 1, a setting) over the duty temperature range from the assembly temperature; the stress is limited to the yield strength. It is applied to the vertices within three head diameters of the joint. A joint that slides, a rail that flexes or a gradient across the part are not modelled. Preload change and clamp gap reuse the A6a joint model (simplified VDI 2230).',
  'Not modelled: vibration unless Modes and vibration (A6c) was run first, shock beyond the amplification factor of the recoil pulse (A6d, when it ran first; drops are not in the damage sum), notch and surface-finish effects beyond what the Structural smoothing keeps, multiaxial non-proportional loading, creep-fatigue interaction, moisture uptake over time, crack growth.',
];

if (typeof forge !== 'undefined') {
  forge.analysis.register('fatigue', {
    async run(input, ctx) {
      ctx.progress(0.1);
      const r = evaluateFatigue(input);
      if (ctx.signal.aborted) throw new Error('cancelled');
      ctx.progress(1);
      return r;
    },
  });
}
if (typeof __core !== 'undefined') Object.assign(__core, { snAmplitude, snLife, equivalentAmplitude, minerDamage, blockDamage, thermalStressBlock, evaluateFatigue, summaryMap, fatigueSettings, jointModel, matData, interp, severityFromMargin, stepDown, confidenceOf, BOLTS, MIN_KEEP_FRACTION, N_CAP, D_CAP });
