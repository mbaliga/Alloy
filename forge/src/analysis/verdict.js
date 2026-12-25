// One plain sentence for the top of every analysis result, written from the numbers (never from a model). A person who does not read
// metric tables should still learn: is it fine, is it not, how sure is this, and what was assumed. Pure functions, Node-testable.
//
//   verdictFor({ ext, id, result, setup, settings, limits, other }) -> { text, level, headline, notes[], assumed }
//
// level: 'ok' | 'warn' | 'bad' | 'invalid' | 'info'. `text` is the sentence (plus the one-line notes that must travel with it);
// `assumed` is { kind: 'power', watts, heatId } when the board power is a guess (the UI offers "Assuming 1.0 W: change").
// `other` is the latest result of the sibling heat analysis on the same design, { id, result }, to say when the two disagree.

const BY_ID = { 'thermal-estimate': 'heat', 'thermal-3d': 'heat3d', airflow: 'airflow', structural: 'strength', fatigue: 'fatigue', 'print-cost': 'cost', 'joint-creep': 'joints', modal: 'modes', shock: 'shock' };
export const analysisKind = (idOrExt) => { const s = String(idOrExt || ''); const k = s.split('/').pop().split('.').pop(); return BY_ID[s] || BY_ID[k] || BY_ID[s.split('/').pop()] || null; };

const rowOf = (r, m) => { const x = ((r && r.summary) || []).find((s) => s.metric === m); return x && Number.isFinite(x.value) ? x.value : null; };
const deg = (v) => `${Math.round(v)} °C`;
const durText = (s) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${+(s / 60).toFixed(s < 600 ? 1 : 0)} min` : s < 2 * 86400 ? `${+(s / 3600).toFixed(1)} h` : `${+(s / 86400).toFixed(1)} days`);
const sig = (v, n = 2) => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(+v.toPrecision(n)));
// Stated uncertainty of each heat model, in K: Heat is a lumped estimate, Heat 3D follows the real walls.
export const HEAT_UNCERTAINTY_K = 2, HEAT3D_UNCERTAINTY_K = 1.5;
const lim = (limits, id, d) => (limits && Number.isFinite(limits[id]) ? limits[id] : d);

/** The assumed board power, when the heat on the board was a guess (conditions.heat[].assumed). */
export function assumedPower(setup) {
  const heat = ((setup && setup.conditions && setup.conditions.heat) || []).filter((h) => h.assumed);
  if (!heat.length) return null;
  return { kind: 'power', watts: heat.reduce((t, h) => t + h.power_W, 0), heatId: heat[0].id, ...(heat[0].basis ? { basis: heat[0].basis } : {}) };
}
/** Why the board power is a guess, from the heat item's basis: an imported file carries none; a template's demo board has none of its own. */
export const powerWhy = (basis) => (basis === 'file' ? 'the imported file has no power information' : basis === 'template' ? "the template's board power is assumed" : 'nothing sets the board power');
const assumedText = (a) => (a ? ` Assuming ${a.watts.toFixed(1)} W of board heat (${powerWhy(a.basis)}).` : '');

const HEAT_LABEL = { heat: 'Heat (estimate)', heat3d: 'Heat 3D' };
/** One heat analysis read on its own numbers: its own hottest part, its own outside, its own model margin. */
function heatOwn(kind, { result: r, setup, limits }) {
  const est = kind === 'heat', total = rowOf(r, 'total_heat'), assumed = assumedPower(setup);
  const hotId = est ? 'max-component-temp' : 'max-temp', hotKey = est ? 'max_component_temp' : 'max_temp';
  const hot = rowOf(r, hotKey) ?? rowOf(r, 'max_component_temp'), out = rowOf(r, 'max_outer_surface_temp'), board = est ? rowOf(r, 'board_temp') : null;
  const hotLim = lim(limits, hotId, 85), outLim = lim(limits, 'max-outer-temp', 48);
  if (r.invalid || (total !== null && !(total > 0))) return { level: 'invalid', headline: 'No heat source: result is meaningless.', text: 'No heat source: result is meaningless. Set the board power under Conditions.', assumed: null, hot, out };
  if (hot === null) return { level: 'info', headline: 'No temperature in this result.', text: 'This run gave no temperature.', assumed, hot, out };
  // the sentence names the quantity of the row it quotes: Heat's max_component_temp is 'Hottest part (board included)'; Heat 3D's max_temp is 'Hottest point (board included)'
  const subject = board !== null && Math.abs(board - hot) < 1.5 ? 'The board' : est ? 'The hottest part' : 'The hottest point';
  // The model's own stated uncertainty (K): a value inside it of a limit is never a pass and never a fail, it is "close to the limit".
  const unc = est ? HEAT_UNCERTAINTY_K : HEAT3D_UNCERTAINTY_K;
  const state = (v, L) => (v === null ? 'ok' : v > L + unc ? 'over' : v >= L - unc ? 'close' : 'ok');
  const hotS = state(hot, hotLim), outS = state(out, outLim), hotOver = hotS === 'over', outOver = outS === 'over';
  const num = (v) => String(+v.toFixed(2));
  // a use profile (analysis/shared/use-profile.js): the rows are the PEAK during use; the average and the left-running figure come from their own rows and stay in the sentence
  const use = r.use && r.use.text ? r.use : null, pick = (k) => rowOf(r, `${k}_${hotKey}`) ?? rowOf(r, `${k}_max_component_temp`), avgHot = use ? pick('avg') : null, contHot = use ? pick('continuous') : null;
  const avgOut = use ? rowOf(r, 'avg_max_outer_surface_temp') : null, contOut = use ? rowOf(r, 'continuous_max_outer_surface_temp') : null, once = use && use.kind === 'once';
  const parts = use
    ? [`${subject.toLowerCase()} peaks at about ${deg(hot)}${once ? ' by the end of the run' : ''} (${avgHot !== null ? `${once ? 'average during the run' : 'average'} ${deg(avgHot)}, ` : ''}limit ${deg(hotLim)})`]
    : [`${subject} reaches about ${deg(hot)} (limit ${deg(hotLim)})`];
  if (out !== null) parts.push(use ? `the outside peaks at about ${deg(out)}${avgOut !== null ? ` (average ${deg(avgOut)}, touch limit ${deg(outLim)})` : ` (touch limit ${deg(outLim)})`}` : `the outside about ${deg(out)} (touch limit ${deg(outLim)})`);
  let text, level;
  if (hotOver && outOver) { text = `${parts.join(' and ')}: too hot inside and too hot to touch. It needs bigger vents, a heat path out, or less power.`; level = 'bad'; }
  else if (hotOver) { text = `${parts.join(' and ')}: the part is too hot. It needs bigger vents, a heat path out, or less power.`; level = 'bad'; }
  else if (outOver) { text = `${parts.join(' and ')}: the outside is too hot to hold comfortably. It needs more surface, a heat path out, or less power.`; level = 'bad'; }
  else if (hotS === 'close' || outS === 'close') {
    const bits = [hotS === 'close' ? `the part ${num(hot)} of ${num(hotLim)} °C` : null, outS === 'close' ? `the outside ${num(out)} of ${num(outLim)} °C` : null].filter(Boolean).join(', ');
    text = `${parts.join(' and ')}: close to the limit (${bits}). That is inside the model's own margin of about ${unc} K, so it is not a clear pass; a little less power or a bit more venting would make it safe.`; level = 'warn';
  } else { text = `${parts.join(' and ')}: looks fine.`; level = 'ok'; }
  if (use) {
    const bound = contHot !== null ? ` Left running it would reach ${deg(contHot)}${contOut !== null ? ` inside and ${deg(contOut)} outside` : ''}.` : '';
    const cool = once && Number.isFinite(use.cool_s) ? ` It is within 2 K of the room again after ${durText(use.cool_s)}.` : use.kind === 'periodic' && use.settled && Number.isFinite(use.settle_s) ? ` It settles into this after about ${durText(use.settle_s)}.` : use.kind === 'periodic' && use.settled === false ? ' It had not settled in the time simulated, so the peak may still rise.' : '';
    text = `Assuming ${use.text}: ${text}${bound}${cool}${use.assumed ? ' The use is ASSUMED, a preset you did not choose.' : ''}`;
    return { level, headline: text, text: text + assumedText(assumed), assumed, hot, out };
  }
  return { level, headline: text, text: text + assumedText(assumed), assumed, hot, out };
}


/** The latest results of the other temperature analyses on this design: { heat, heat3d, airflow } (any may be missing). `other` (one heat result) is still accepted. */
function siblingResults(o) {
  const out = { ...(o.siblings || {}) };
  if (o.other && o.other.result && o.other.kind && !out[o.other.kind]) out[o.other.kind] = o.other.result;
  return out;
}
/** Hottest-solid temperature of a sibling, read the way its own card reads it; null when it has none (or its result is invalid). */
function siblingHot(kind, o, res) {
  if (!res || res.invalid) return null;
  if (kind === 'airflow') return rowOf(res, 'max_temperature');
  const v = heatOwn(kind, { ...o, result: res });
  return v.level === 'invalid' ? null : v.hot;
}
const SIB_NAME = { heat: 'Heat', heat3d: 'Heat 3D', airflow: 'Airflow' };
/** One terse note per sibling that has a temperature, for the kinds the caller has not already covered: "Airflow's hottest solid is 36 °C; it and Heat differ by 28 K." */
function gapNotes(kind, own, o, skip = []) {
  const sib = siblingResults(o), notes = [];
  if (own === null) return notes;
  for (const k of ['heat', 'heat3d', 'airflow']) {
    if (k === kind || skip.includes(k)) continue;
    const t = siblingHot(k, o, sib[k]); if (t === null) continue;
    const gap = Math.abs(own - t);
    notes.push(`${SIB_NAME[k]} gives ${deg(t)} for the hottest ${k === 'airflow' ? 'solid' : 'point'}; ${SIB_NAME[kind]} and ${SIB_NAME[k]} ${gap <= 5 ? `agree within ${Math.max(1, Math.round(gap))} K` : `differ by ${Math.round(gap)} K`}.`);
  }
  return notes;
}

/**
 * The sentence of a heat analysis. A result card is ONE analysis, named, with its own verdict: the rows under it are that analysis's own checks,
 * so the sentence never borrows the other analysis's reading. When the other heat analysis has a result for this design it comes back as `also`
 * (its own label and verdict), and `notes` says whether the two agree.
 */
function heatVerdict(kind, o) {
  const sib = siblingResults(o), other = sib.heat3d && kind === 'heat' ? { kind: 'heat3d', result: sib.heat3d } : sib.heat && kind === 'heat3d' ? { kind: 'heat', result: sib.heat } : null, own = heatOwn(kind, o), notes = [], label = HEAT_LABEL[kind];
  let also = null;
  if (other && other.result && !other.result.invalid && other.kind !== kind) {
    const ov = heatOwn(other.kind, { ...o, result: other.result });
    if (ov.hot !== null && ov.level !== 'invalid') {
      also = { kind: other.kind, label: HEAT_LABEL[other.kind], level: ov.level, text: ov.headline };
      const dHot = own.hot !== null && ov.hot !== null ? Math.abs(own.hot - ov.hot) : 0, dOut = own.out !== null && ov.out !== null ? Math.abs(own.out - ov.out) : 0, gap = Math.max(dHot, dOut);
      if (own.level === 'invalid') also = null;
      else if (gap <= 5) notes.push(`Heat and Heat 3D agree within ${Math.max(1, Math.round(gap))} K, so this reading is firmer. Heat 3D is more detailed.`);
      else notes.push(`Heat and Heat 3D differ by ${Math.round(gap)} K ${dOut >= dHot ? `on the outside (the hottest point by ${Math.round(dHot)} K)` : `on the hottest point (the outside by ${Math.round(dOut)} K)`} on this design. Each is shown with its own verdict. Heat 3D is more detailed; Heat is a quick estimate. Trust Heat 3D for hot spots on the outside and next to parts (it follows the real walls, ports and air gaps); Heat is a quick lumped estimate that averages each face.`);
    }
  }
  if (own.level !== 'invalid') notes.push(...gapNotes(kind, own.hot, o, ['heat', 'heat3d']));
  return { level: own.level, label, headline: own.headline, text: own.text + (notes.length ? ' ' + notes.join(' ') : ''), notes, assumed: own.assumed, also };
}

function airflowVerdict(o) {
  const { result: r, settings } = o;
  const natural = (settings && settings.mode) === 'natural' || rowOf(r, 'max_air_temperature_rise') !== null, conv = rowOf(r, 'converged'), notes = [];
  if (r.invalid) return { level: 'invalid', headline: r.invalid, text: r.invalid, notes, assumed: null };
  const q = rowOf(r, 'through_flow'), rise = rowOf(r, 'max_air_temperature_rise'), maxT = rowOf(r, 'max_temperature'), vents = rowOf(r, 'vents');
  const sure = conv === 0 ? ' Not converged: the numbers are a snapshot. Run again with a longer time limit or the Fine resolution.' : '';
  if (natural) {
    const bits = [];
    if (rise !== null) bits.push(`the air inside rises about ${Math.round(rise)} K above the room`);
    if (maxT !== null) bits.push(`the hottest solid reaches about ${deg(maxT)} (not conduction-resolved: trust Heat 3D for part temperatures)`);
    if (q !== null) bits.push(`about ${sig(q * 1000)} mL/s of air moves through the openings`); // their count and area are the rows and the one Openings note, not repeated here
    const body = bits.length ? bits.join(', ') : 'the air moves slowly';
    notes.push(...gapNotes('airflow', maxT, o));
    return { level: conv === 0 ? 'warn' : 'info', label: 'Airflow', headline: `${conv === 0 ? 'NOT CONVERGED. ' : ''}Natural convection (experimental): ${body}.`, text: `${conv === 0 ? 'NOT CONVERGED. ' : ''}Natural convection (experimental, informational): ${body}. A passive case has no pass or fail here.${sure}${notes.length ? ' ' + notes.join(' ') : ''}`, notes, assumed: null };
  }
  const dead = conv === 0 ? null : rowOf(r, 'dead_zone_fraction'); // not settled: no share of dead air is quoted
  const body = `${q !== null ? `${sig(q)} L/s of air goes through the vents` : 'the airflow is computed'}${dead !== null ? `, and ${Math.round(dead * 100)} % of the inside is still air` : ''}`;
  return { level: conv === 0 ? 'warn' : 'info', label: 'Airflow', headline: `${conv === 0 ? 'NOT CONVERGED. ' : ''}Airflow (estimate): ${body}.`, text: `${conv === 0 ? 'NOT CONVERGED. ' : ''}Airflow (estimate): ${body}.${sure}`, notes, assumed: null };
}

/** Where a point is on a body, in words a person would use: "at the top", "at the right end". `bb` is { min:[x,y,z], max:[x,y,z] } of the design. */
function placeWords(where, bb) {
  if (!where || !bb || !bb.min || !bb.max) return '';
  const names = [['left', 'right'], ['front', 'back'], ['bottom', 'top']];
  const t = [0, 1, 2].map((k) => { const size = bb.max[k] - bb.min[k]; return size > 0 ? (where[k] - bb.min[k]) / size - 0.5 : 0; });
  const k = t.reduce((m, v, i) => (Math.abs(v) > Math.abs(t[m]) ? i : m), 0);
  if (Math.abs(t[k]) < 0.28) return 'in the middle'; // inside the middle 56 % of every axis
  return k === 2 ? `at the ${names[2][t[k] > 0 ? 1 : 0]}` : `at the ${names[k][t[k] > 0 ? 1 : 0]} end`;
}

/** What the case lands on when it falls along `dir` ("-z"): its flat side (the shortest way through it), a long edge or its end. '' when the size is not known; without a direction, the flat side (the preset's own default). */
function landsOn(dir, bb) {
  const k = dir ? 'xyz'.indexOf(String(dir).slice(-1)) : -1; if (k < 0) return ' onto its flat side'; if (!bb || !bb.min || !bb.max) return '';
  const size = [0, 1, 2].map((i) => bb.max[i] - bb.min[i]), thinner = size.filter((v) => v < size[k] * 0.95).length;
  return thinner === 0 ? ' onto its flat side' : thinner === 1 ? ' onto a long edge' : ' onto its end';
}

function strengthVerdict({ result: r, setup, settings, limits, bbox }) {
  const vm = rowOf(r, 'max_von_mises'), sf = rowOf(r, 'min_safety_factor'), notes = [];
  if (r.invalid) return { level: 'invalid', headline: r.invalid, text: r.invalid, notes, assumed: null };
  if (vm === null) return { level: 'info', headline: 'Strength: no stress in this result.', text: 'Strength: no stress in this result.', notes, assumed: null };
  const preset = settings && settings.preset, dropM = +((settings && settings.drop_m) || 1);
  const event = preset === 'drop' ? `a ${dropM} m drop${landsOn(settings.preset_dir, bbox)}` : preset === 'recoil' ? 'the recoil load' : 'the loads you set';
  const yields = ((setup && setup.bodies) || []).map((b) => b.material && b.material.props && (b.material.props.yield_strength || b.material.props.tensile_strength)).filter((v) => v > 0);
  const Y = yields.length ? Math.min(...yields) / 1e6 : null, sfLim = lim(limits, 'min-safety-factor', 2);
  const peakAt = r.summary && ((r.summary.find((s) => s.metric === 'min_safety_factor') || {}).where || (r.summary.find((s) => s.metric === 'max_von_mises') || {}).where);
  const place = placeWords(peakAt, bbox);
  let level = 'ok', text;
  if (sf !== null && sf < 1) { level = 'bad'; text = `Strength: at risk. It would likely break in ${event}${place ? `, ${place}` : ''} (safety factor ${sig(sf, 2)}, needs at least ${sfLim}).`; }
  else if (sf !== null && sf < sfLim) { level = 'warn'; text = `Strength: at risk${place ? ` ${place}` : ''}. It may crack or deform in ${event}: the margin is thin (safety factor ${sig(sf, 2)}, wanted at least ${sfLim}).`; }
  else {
    const wide = sf === null || sf >= 5 * sfLim, margin = wide ? 'a wide margin' : sf >= 2.5 * sfLim ? 'a good margin' : 'a small margin';
    text = `Strength: it survives ${event} with ${margin}${wide ? '' : ` (safety factor ${sig(sf, 2)})`}.`;
    if (!wide && sf < 2.5 * sfLim) level = 'ok';
  }
  const peak = rowOf(r, 'peak_on_boundary') === 1 ? ' The peak sits on a voxel edge, so it may be overstated.' : '';
  const flat = preset === 'drop' ? ' A flat landing is the gentlest case. Corner and edge hits are harder and not modelled.' : '';
  const tip = `Screening estimate, not a drop test. The hit is a steady push; impact is not modelled. Peak stress ${sig(vm)} MPa${Y ? ` against ${sig(Y)} MPa ${((setup.bodies[0] || {}).material.props.yield_strength) ? 'yield' : 'strength'}` : ''}${sf !== null ? `, lowest safety factor ${sig(Math.min(sf, 99.9), 2)}${sf >= 99 ? ' or more' : ''}` : ''}.${peak}${flat} Compare designs; not a sign-off.`;
  return { level, label: 'Strength', headline: text, text, tip, notes, assumed: null };
}


/** Fatigue: a verdict sentence first (is it likely to last, or what is at risk), then the targets. Written from the risk flags, never from a model. */
function fatigueVerdict({ result: r }) {
  const flags = r.flags || [], notes = [];
  if (r.invalid) return { level: 'invalid', label: 'Fatigue', headline: r.invalid, text: r.invalid, notes, assumed: null };
  const target = rowOf(r, 'target_life'), service = rowOf(r, 'service_life'), perDay = rowOf(r, 'shots_per_day');
  const tail = [target !== null ? `Target life ${sig(target)} years` : null, service !== null ? `service life ${sig(service)} years` : null, perDay !== null ? `${sig(perDay)} shots per day` : null].filter(Boolean).join(', ');
  const risks = flags.filter((f) => f.mechanism !== 'data_gap' && Number.isFinite(f.margin)).sort((a, b) => a.margin - b.margin), gaps = flags.filter((f) => f.mechanism === 'data_gap');
  const low = risks.length > 0 && risks.every((f) => f.confidence === 'low'), conf = low ? ' Low confidence: typical or assumed data.' : '';
  let level, head;
  if (!risks.length) { level = 'warn'; head = `Not enough data to say how long it lasts${gaps.length ? ` (${gaps[0].why.replace(/\.$/, '')})` : ''}.`; }
  else {
    const w = risks[0], what = `${w.mechanism.replace(/_/g, ' ')}${w.body ? ' in ' + w.body : ''}`;
    if (w.severity === 'high') { level = 'bad'; head = `At risk: ${what}, margin ${sig(w.margin, 2)} (below 1 is a failure).`; }
    else if (w.severity === 'medium') { level = 'warn'; head = `At risk: ${what}, a thin margin of ${sig(w.margin, 2)}.`; }
    else { level = 'ok'; head = `Likely to last the target life${target !== null ? ` of ${sig(target)} years` : ''} (smallest margin ${w.margin >= 1000 ? 'over 1000' : sig(w.margin, 2)}, ${what}).`; }
  }
  return { level, label: 'Fatigue', headline: head, text: `${head}${conf}${tail ? ' ' + tail + '.' : ''}`, notes, assumed: null };
}

const RANK = { high: 3, medium: 2, low: 1, info: 0 };
/** The flags that say something about the design, worst first, and the ones that say data is missing. */
function risksAndGaps(r) {
  const flags = r.flags || [];
  return { risks: flags.filter((f) => f.mechanism !== 'data_gap').sort((a, b) => (RANK[b.severity] || 0) - (RANK[a.severity] || 0) || (a.margin ?? Infinity) - (b.margin ?? Infinity)), gaps: flags.filter((f) => f.mechanism === 'data_gap') };
}
const said = (label, level, text) => ({ level, label, headline: text, text, notes: [], assumed: null });

/** Do the screws still hold at the end of the product's life, and is anything else about them at risk. */
function jointsVerdict({ result: r }) {
  const { risks, gaps } = risksAndGaps(r), end = '.preload_end_of_life_min';
  const joints = (r.summary || []).filter((x) => x.metric.endsWith(end) && Number.isFinite(x.value)).map((x) => { const id = x.metric.slice(0, -end.length); return { id, left: x.value, need: rowOf(r, `${id}.required_clamp`) }; });
  if (!joints.length) return said('Joints', 'warn', /^joints:none/.test((gaps[0] || {}).id || '') ? 'No screws to check yet. Add a joint below, then run this again.' : 'Not enough data to say whether the screws hold.');
  const short = joints.filter((j) => j.need !== null && j.left < j.need).sort((a, b) => a.left / a.need - b.left / b.need);
  if (short.length) { const w = short[0], more = short.length - 1; return said('Joints', 'bad', `At risk: ${w.id} ${w.left > 0 ? `keeps about ${sig(w.left)} N of its grip` : 'loses all its grip'} by the end of its life and needs ${sig(w.need)} N${more ? `, and ${more} more joint${more > 1 ? 's fall' : ' falls'} short` : ''}.`); }
  const keeps = joints.length === 1 ? 'The joint keeps the grip it needs' : `${joints.length === 2 ? 'Both' : `All ${joints.length}`} joints keep the grip they need`, w = risks.find((f) => f.severity === 'high' || f.severity === 'medium');
  if (w) return said('Joints', w.severity === 'high' ? 'bad' : 'warn', `${keeps}, but look at this: ${w.why}`);
  return said('Joints', gaps.some((f) => f.severity === 'medium' || f.severity === 'high') ? 'info' : 'ok', `${keeps} to the end of its life.`);
}

/** The lowest frequency the case rings at, and whether anything it meets comes near it. */
function modesVerdict({ result: r }) {
  const f = rowOf(r, 'lowest_frequency') ?? rowOf(r, 'mode_1_frequency'); if (f === null) return said('Modes', 'warn', 'No frequency came back.');
  const { risks, gaps } = risksAndGaps(r), w = risks.find((x) => x.severity === 'high' || x.severity === 'medium');
  const head = `It rings lowest at about ${Math.round(f)} Hz.`, light = gaps.some((x) => /component-mass/.test(x.id || '')) ? ' Some parts have no weight yet, so the real one is lower.' : '';
  return said('Modes', w ? (w.severity === 'high' ? 'bad' : 'warn') : 'info', `${head}${w ? ` At risk: ${w.why}` : ''}${light}`);
}

/** What the worst knock does: a part past its rating first, then the case itself. */
function shockVerdict({ result: r, limits }) {
  const { risks, gaps } = risksAndGaps(r), over = risks.filter((f) => f.metric === 'part_acceleration_margin' && f.margin < 1).sort((a, b) => a.margin - b.margin)[0];
  const factors = ['drop', 'recoil'].map((k) => ({ k, sf: rowOf(r, `shock_${k}_safety_factor`) })).filter((x) => x.sf !== null).sort((a, b) => a.sf - b.sf), worst = factors[0];
  const guess = gaps.some((x) => /gap:material/.test(x.id || '')) ? ' No material is set, so this is a rough guess.' : gaps.some((x) => /component-mass/.test(x.id || '')) ? ' Some parts have no weight yet, so their knock is not worked out.' : '';
  const named = (id) => String(id || '').split(':').pop(), event = (k) => (k === 'recoil' ? 'the everyday knock' : 'the drop');
  if (over) return said('Shock', 'bad', `At risk: ${named(over.id)} takes about ${Math.round(over.value)} g in ${event(String(over.id).split(':')[2])} and is rated for ${Math.round(over.limit)} g.${guess}`);
  if (!worst) return said('Shock', 'warn', 'Not enough data to say what a knock does.');
  const need = lim(limits, 'min-safety-factor', 2);
  if (worst.sf < need) return said('Shock', worst.sf < 1 ? 'bad' : 'warn', `At risk: the case may crack or deform in ${event(worst.k)} (safety factor ${sig(worst.sf)}).${guess}`);
  const w = risks.find((f) => f.severity === 'high' || f.severity === 'medium');
  return said('Shock', w ? 'warn' : guess ? 'info' : 'ok', `The case survives ${event(worst.k)} with ${worst.sf >= need * 4 ? 'a wide' : worst.sf >= need * 2 ? 'a good' : 'a small'} margin (safety factor ${sig(worst.sf)}).${w ? ` Look at this: ${w.why}` : ''}${guess}`);
}

/** "About 0.62 EUR and 2.4 h to print: 21 g of filament, 4 g of it supports." Good or bad only when the person set a limit; a price is nobody's failure. */
function costVerdict(o) {
  const r = o.result, cost = rowOf(r, 'print_cost'), h = rowOf(r, 'print_time'), g = rowOf(r, 'filament_g'), sup = rowOf(r, 'support_g');
  if (cost === null || h === null || g === null) return { level: 'warn', label: 'Print cost', headline: 'No print cost came back.', text: 'No print cost came back.', notes: [], assumed: null };
  const cur = ((r.summary || []).find((x) => x.metric === 'print_cost') || {}).unit || '', time = h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${+h.toFixed(1)} h`;
  const maxC = lim(o.limits, 'print-cost', null), maxH = lim(o.limits, 'print-time', null), over = [];
  if (maxC !== null && cost > maxC) over.push(`over your limit of ${sig(maxC)} ${cur}`);
  if (maxH !== null && h > maxH) over.push(`longer than your limit of ${sig(maxH)} h`);
  const head = `About ${cost < 100 ? cost.toFixed(2) : Math.round(cost)} ${cur} and ${time} to print`;
  const text = `${head}${over.length ? `, ${over.join(' and ')}` : ''}: ${sig(g, 3)} g of filament${sup > 0.05 ? `, ${sig(sup)} g of it supports` : ', no supports'}.`;
  return { level: over.length ? 'bad' : 'info', label: 'Print cost', headline: `${head}.`, text, notes: [], assumed: null };
}

/** The one sentence for a result. `id` is the analysis id ('thermal-estimate', 'thermal-3d', 'airflow', 'structural') or the package id. */
export function verdictFor(o) {
  const kind = analysisKind(o.id || o.ext);
  if (!o.result) return null;
  let v;
  if (kind === 'heat' || kind === 'heat3d') v = heatVerdict(kind, o);
  else if (kind === 'airflow') v = airflowVerdict(o);
  else if (kind === 'strength') v = strengthVerdict(o);
  else if (kind === 'fatigue') v = fatigueVerdict(o);
  else if (kind === 'cost') v = costVerdict(o);
  else if (kind === 'joints') v = jointsVerdict(o);
  else if (kind === 'modes') v = modesVerdict(o);
  else if (kind === 'shock') v = shockVerdict(o);
  else {
    const m = (o.result.summary || []).filter((s) => Number.isFinite(s.value)).slice(0, 3).map((s) => `${s.metric.replace(/_/g, ' ')} ${sig(s.value, 3)}${s.unit ? ' ' + s.unit : ''}`).join(', ');
    v = { level: 'info', headline: m ? `Result: ${m}.` : 'Result ready.', text: m ? `Result: ${m}.` : 'Result ready.', notes: [], assumed: null };
  }
  if (o.result.invalid && v.level !== 'invalid') v = { ...v, level: 'invalid', text: o.result.invalid, headline: o.result.invalid };
  return { kind, ...v };
}
