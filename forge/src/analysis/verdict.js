// One plain sentence for the top of every analysis result, written from the numbers (never from a model). A person who does not read
// metric tables should still learn: is it fine, is it not, how sure is this, and what was assumed. Pure functions, Node-testable.
//
//   verdictFor({ ext, id, result, setup, settings, limits, other }) -> { text, level, headline, notes[], assumed }
//
// level: 'ok' | 'warn' | 'bad' | 'invalid' | 'info'. `text` is the sentence (plus the one-line notes that must travel with it);
// `assumed` is { kind: 'power', watts, heatId } when the board power is a guess (the UI offers "Assuming 1.0 W: change").
// `other` is the latest result of the sibling heat analysis on the same design, { id, result }, to say when the two disagree.

import { fromModel, sideWord } from '../../../packages/core/src/sides.js';
import { unusedText } from './result.js';
import { rowLabel, fmtWatts } from '../../../packages/core/src/labels.js';

const BY_ID = { 'thermal-estimate': 'heat', 'thermal-3d': 'heat3d', airflow: 'airflow', structural: 'strength', fatigue: 'fatigue', modal: 'modes', shock: 'shock', 'joint-creep': 'joints', 'print-cost': 'cost' };
export const analysisKind = (idOrExt) => { const s = String(idOrExt || ''); const k = s.split('/').pop().split('.').pop(); return BY_ID[s] || BY_ID[k] || BY_ID[s.split('/').pop()] || null; };

const rowOf = (r, m) => { const x = ((r && r.summary) || []).find((s) => s.metric === m); return x && Number.isFinite(x.value) ? x.value : null; };
const midText = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s); // a label inside a sentence
const deg = (v) => `${Math.round(v)} °C`;
const durText = (s) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${+(s / 60).toFixed(s < 600 ? 1 : 0)} min` : s < 2 * 86400 ? `${+(s / 3600).toFixed(1)} h` : `${+(s / 86400).toFixed(1)} days`);
const sig = (v, n = 2) => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(+v.toPrecision(n)));
// Stated uncertainty of each heat model, in K: Heat is a lumped estimate, Heat 3D follows the real walls.
export const HEAT_UNCERTAINTY_K = 2, HEAT3D_UNCERTAINTY_K = 1.5;
// Heat gives one temperature per wall. On the comparison cases (analysis-validation/cases, enclosures 1 to 3) the warmest spot Heat 3D finds outside is up to
// 2.1 times as far above the room as Heat's warmest wall, so Heat alone passes the outside only when that spot would pass too.
export const HEAT_SPOT = 2.2;
const lim = (limits, id, d) => (limits && Number.isFinite(limits[id]) ? limits[id] : d);

// A set load, mount, heat source or joint that took no part in the run (result.unused): the numbers answer another question than the one that was set. Whatever they
// say, the sentence is then "cannot say", except that a design which already fails without it still fails.
const CANNOT = { heat: 'Cannot say whether it stays cool enough.', strength: 'Strength: cannot say whether it holds.', fatigue: 'Cannot say how long it lasts.', airflow: 'Cannot judge the air inside.', other: 'Cannot judge this design.' };
function leftOut(what, v, r) {
  const out = unusedText(r); if (!out || v.level === 'invalid') return v;
  const n = r.unused.length, fix = `Set ${n === 1 ? 'it' : 'them'} again under Analyze > Conditions${r.unused.some((u) => u.kind === 'joint') ? ' or Joints' : ''}, then run it again.`;
  if (v.level === 'bad') return { ...v, text: `${v.text} This run left out ${out}.` };
  return { ...v, level: 'warn', headline: CANNOT[what], text: `${CANNOT[what]} This run left out ${out}. ${fix}` };
}

/** The assumed board power, when the heat on the board was a guess (conditions.heat[].assumed). */
export function assumedPower(setup) {
  const heat = ((setup && setup.conditions && setup.conditions.heat) || []).filter((h) => h.assumed);
  if (!heat.length) return null;
  return { kind: 'power', watts: heat.reduce((t, h) => t + h.power_W, 0), heatId: heat[0].id, ...(heat[0].basis ? { basis: heat[0].basis } : {}) };
}
/** Why the board power is a guess, from the heat item's basis: an imported file carries none; a template's demo board has none of its own. */
export const powerWhy = (basis) => (basis === 'file' ? 'the imported file has no power information' : basis === 'board' ? 'a typical figure for this board' : basis === 'template' ? "the template's board power is assumed" : 'nothing sets the board power');
const assumedText = (a) => (a ? ` Assuming ${fmtWatts(a.watts)} W of board heat (${powerWhy(a.basis)}).` : '');

const HEAT_LABEL = { heat: 'Heat (estimate)', heat3d: 'Heat 3D' };
/** One heat analysis read on its own numbers: its own hottest part, its own outside, its own model margin. */
function heatOwn(kind, o) { return leftOut('heat', heatRead(kind, o), o.result); }
function heatRead(kind, { result: r, setup, limits }) {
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
    text = `${parts.join(' and ')}: close to the limit (${bits}). That is inside the model's own margin of about ${unc} K, so it is not a clear pass; a little less power or a bit more venting would bring it clear of the limit.`; level = 'warn';
  } else {
    const room = setup && setup.conditions && setup.conditions.ambient && setup.conditions.ambient.temperature_K, amb = (Number.isFinite(room) ? room : 298.15) - 273.15, spot = est && out !== null ? amb + HEAT_SPOT * (out - amb) : null;
    if (spot !== null && spot > outLim - unc) { text = `${parts.join(' and ')}: fine inside. The outside is not settled: this estimate has one temperature per wall, and a warm spot can reach about ${deg(spot)}. Run Heat 3D before you call it safe to touch.`; level = 'info'; }
    else { text = `${parts.join(' and ')}: looks fine.`; level = 'ok'; }
  }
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
function placeWords(where0, bb0, frame = 'part') {
  if (!where0 || !bb0 || !bb0.min || !bb0.max) return '';
  const where = fromModel(where0, frame), bb = { min: fromModel(bb0.min, frame), max: fromModel(bb0.max, frame) }; // a case stands with y up (sides.js)
  const names = [['left', 'right'], ['front', 'back'], ['bottom', 'top']];
  const t = [0, 1, 2].map((k) => { const size = bb.max[k] - bb.min[k]; return size > 0 ? (where[k] - bb.min[k]) / size - 0.5 : 0; });
  const k = t.reduce((m, v, i) => (Math.abs(v) > Math.abs(t[m]) ? i : m), 0);
  if (Math.abs(t[k]) < 0.28) return 'in the middle'; // inside the middle 56 % of every axis
  return k === 2 ? `at the ${names[2][t[k] > 0 ? 1 : 0]}` : `at the ${names[k][t[k] > 0 ? 1 : 0]} end`;
}

function strengthVerdict({ result: r, setup, settings, limits, bbox, frame }) {
  const vm = rowOf(r, 'max_von_mises'), sf = rowOf(r, 'min_safety_factor'), notes = [];
  if (r.invalid) return { level: 'invalid', headline: r.invalid, text: r.invalid, notes, assumed: null };
  if (vm === null) return { level: 'info', headline: 'Strength: no stress in this result.', text: 'Strength: no stress in this result.', notes, assumed: null };
  const preset = settings && settings.preset, dropM = +((settings && settings.drop_m) || 1);
  const lands = sideWord((settings && settings.preset_dir) || '-z', frame), event = preset === 'drop' ? `a ${dropM} m drop onto its ${lands}${/top|bottom/.test(lands) ? '' : ' side'}` : preset === 'recoil' ? 'the recoil load' : 'the loads you set';
  const yields = ((setup && setup.bodies) || []).map((b) => b.material && b.material.props && (b.material.props.yield_strength || b.material.props.tensile_strength)).filter((v) => v > 0);
  const Y = yields.length ? Math.min(...yields) / 1e6 : null, sfLim = lim(limits, 'min-safety-factor', 2);
  const peakAt = r.summary && ((r.summary.find((s) => s.metric === 'min_safety_factor') || {}).where || (r.summary.find((s) => s.metric === 'max_von_mises') || {}).where);
  const place = placeWords(peakAt, bbox, frame);
  let level = 'ok', text;
  if (sf === null) {
    const who = r.noStrength && r.noStrength.length ? r.noStrength.join(', ') : 'a body';
    return { level: 'warn', label: 'Strength', headline: 'Strength: cannot say whether it holds.', text: `Strength: cannot say whether it holds. The material of ${who} has no strength. Add its yield or tensile strength under Materials and run it again.`, tip: `Peak stress ${sig(vm)} MPa. Compare it with the strength in the material's data sheet.`, notes, assumed: null };
  }
  if (sf < 1) { level = 'bad'; text = `Strength: at risk. It would likely break in ${event}${place ? `, ${place}` : ''} (safety factor ${sig(sf, 2)}, needs at least ${sfLim}).`; }
  else if (sf < sfLim) { level = 'warn'; text = `Strength: at risk${place ? ` ${place}` : ''}. It may crack or deform in ${event}: the margin is thin (safety factor ${sig(sf, 2)}, wanted at least ${sfLim}).`; }
  else {
    const wide = sf >= 5 * sfLim, margin = wide ? 'a wide margin' : sf >= 2.5 * sfLim ? 'a good margin' : 'a small margin';
    // a drop is a steady push here: a wide margin compares designs, and says nothing about a real landing
    if (preset === 'drop') { level = 'info'; text = `Strength: the plastic takes ${sf >= 99 ? 'over 99' : sig(sf, 2)} times the stress worked out for ${event}. That is a steady push on the whole side, so it does not show that it survives a real drop.`; }
    else text = `Strength: it holds under ${event} with ${margin}${wide ? '' : ` (safety factor ${sig(sf, 2)})`}, by this estimate.`;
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
    else { level = 'ok'; head = `Likely to last the target life${target !== null ? ` of ${sig(target)} years` : ''} (smallest margin ${w.margin >= 1000 ? 'over 1000' : sig(w.margin, 2)}, ${what}), by this estimate.`; }
  }
  return { level, label: 'Fatigue', headline: head, text: `${head}${conf}${tail ? ' ' + tail + '.' : ''}`, notes, assumed: null };
}

const worstFlag = (r, ok = () => true) => (r.flags || []).filter((f) => f.mechanism !== 'data_gap' && Number.isFinite(f.margin) && ok(f)).sort((a, b) => a.margin - b.margin)[0] || null, gapOf = (r) => (r.flags || []).find((f) => f.mechanism === 'data_gap' && f.why) || null;
const sentence = (t) => `${String(t).trim().replace(/\.$/, '')}.`, riskLevel = (f) => (f.severity === 'high' ? 'bad' : f.severity === 'medium' ? 'warn' : null), times = (m) => (m >= 1000 ? 'over 1000' : sig(m, 2));

// A stress made of the shapes that were found holds nothing of the rest: when those move less than 80 % of the case, a large margin says nothing.
const MOVED = 0.8, movesLittle = (x) => `The shapes found move only ${x < 0.01 ? 'under 1' : Math.round(x * 100)} % of the case, so the real stress is higher than the one shown.`;
/** Vibration modes: where the case rings, and whether the vibration that was set can build up in it. */
function modesVerdict({ result: r }) {
  const f0 = rowOf(r, 'lowest_frequency'), g = gapOf(r), w = worstFlag(r), lv = w && riskLevel(w);
  if (f0 === null) return { level: 'warn', headline: 'Vibration: no result.', text: sentence(`Vibration: no result. ${g ? g.why : 'The case has nothing that can ring'}`) };
  const ring = `The case shakes most easily at ${sig(f0, 3)} Hz.`, on = w && w.body ? ` in ${w.body}` : '';
  if (lv) {
    const head = w.metric === 'sigma3_stress_margin' ? (w.margin < 1 ? `Vibration could break ${w.body || 'the case'}.` : `Vibration strains ${w.body || 'the case'} close to its limit (margin ${times(w.margin)}).`) : w.metric === 'cradle_frequency_ratio' ? 'A part inside can rattle before the case moves.' : `The vibration it is used in can build up${on} (margin ${times(w.margin)}).`;
    return { level: lv, headline: head, text: `${head} ${ring}` };
  }
  const set = rowOf(r, 'sigma_vm_3_peak') !== null, moved = Math.max(...['x', 'y', 'z'].map((a) => { const l = (r.summary || []).filter((x) => new RegExp(`^mode_\\d+_eff_mass_${a}$`).test(x.metric)); return l.length ? l.reduce((t, x) => t + x.value, 0) : 1; }));
  if (set && moved < MOVED) { const h = 'Vibration: cannot say that it holds.'; return { level: 'warn', headline: h, text: `${h} ${movesLittle(moved)} ${ring}` }; }
  const head = set ? `It should hold in the vibration that is set, by this estimate. ${ring}` : ring;
  return { level: set ? 'ok' : 'info', headline: head, text: head };
}
/** Shock: does the case survive the drop and the recoil that were set. */
function shockVerdict({ result: r }) {
  const n = rowOf(r, 'pulses_evaluated'), g = gapOf(r), sf = (r.summary || []).map((x) => ({ id: (/^shock_(.+)_safety_factor$/.exec(x.metric) || [])[1], v: x.value })).filter((x) => x.id && Number.isFinite(x.v)).sort((a, b) => a.v - b.v)[0] || null;
  if (n === 0) return { level: 'info', headline: 'No shock is set, so there is nothing to check yet.', text: 'No shock is set, so there is nothing to check yet. Set a drop or a recoil under Analyze > Duty profile.' };
  const word = (id) => (id === 'drop' || id === 'recoil' ? id : 'shock'), stress = worstFlag(r, (f) => f.metric === 'shock_stress_margin'), part = worstFlag(r, (f) => f.metric === 'part_acceleration_margin'), amp = worstFlag(r, (f) => f.metric === 'dynamic_amplification'), also = part && riskLevel(part) ? ` A part on the board feels ${part.margin < 1 ? 'more than' : 'close to'} its rated shock (${sig(part.value)} of ${sig(part.limit)} g).` : '';
  const say = (level, head) => ({ level: also && part.margin < 1 ? 'bad' : also && level === 'ok' ? 'warn' : level, headline: head, text: `${head}${also}${amp && riskLevel(amp) ? ' The case makes the shock stronger as it passes through.' : ''}` });
  if (!sf) return say('warn', `Shock: cannot say whether it holds${g ? `. ${sentence(g.why)}` : '.'}`);
  const lv = stress && riskLevel(stress), in_ = `the ${word(sf.id)}`;
  if (sf.v < 1) return say('bad', `It could break in ${in_} (safety factor ${sig(sf.v)}).`);
  const least = Math.min(...(r.summary || []).filter((x) => /^shock_.+_mass_capture$/.test(x.metric) && Number.isFinite(x.value)).map((x) => x.value));
  if (least < MOVED) return say('warn', `Shock: cannot say that it holds in ${in_}. ${movesLittle(least)} Run Strength for the drop.`);
  if (lv) return say('warn', `It holds in ${in_} with little to spare (safety factor ${sig(sf.v)}).`);
  return say('ok', `It should survive the ${n === 1 ? word(sf.id) : 'shocks'} that ${n === 1 ? 'is' : 'are'} set (smallest safety factor ${times(sf.v)}), by this estimate.`);
}
/** Joint creep: does every screwed joint keep its grip. */
function jointsVerdict({ result: r, setup }) {
  const flags = r.flags || [], none = flags.some((f) => f.id === 'joints:none'), w = worstFlag(r, (f) => f.severity === 'high') || worstFlag(r), g = gapOf(r), nameOf = (f) => { const id = (/^joint:([^:]+):/.exec(f.id || '') || [])[1], j = ((setup && setup.joints) || []).find((x) => x.id === id); return j && j.name ? `"${j.name}"` : id || 'A joint'; };
  if (none) return { level: 'info', headline: 'There are no joints to check yet.', text: 'There are no joints to check yet. Add one under Analyze > Joints.' };
  if (!w) return { level: 'warn', headline: 'Joints: cannot say whether they hold.', text: `Joints: cannot say whether they hold. ${g ? sentence(g.why) : ''}`.trim() };
  const crush = /:bearing/.test(w.id || ''); // the head, not the grip
  const does = crush ? 'presses too hard on the plastic under its head' : { preload_loss: 'loses the grip it needs', self_loosening: 'can work loose', creep: 'loses its grip as the plastic gives way over time', thermal_cycling: 'strains its screw when hot' }[w.mechanism] || 'is at risk', lv = riskLevel(w);
  const head = lv === 'bad' ? `${nameOf(w)} ${does} (margin ${times(w.margin)}, below 1 is a failure).` : lv === 'warn' ? (w.margin < 1 ? `${nameOf(w)} may not hold (margin ${times(w.margin)}, below 1 is a failure).` : `${nameOf(w)} holds with little to spare (margin ${times(w.margin)}).`) : flags.some((f) => f.id === 'duty:missing') ? 'Every joint grips when it is new. How it ages is not known: set a duty profile.' : `Every joint keeps its grip for the life that is set (smallest margin ${times(w.margin)}), by this estimate.`;
  const low = flags.filter((f) => f.mechanism !== 'data_gap').every((f) => f.confidence === 'low');
  return { level: lv || (/not known/.test(head) ? 'info' : 'ok'), headline: head, text: `${head}${low ? ' Low confidence: typical or assumed data.' : ''}` };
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
  else if (kind === 'airflow') v = leftOut('airflow', airflowVerdict(o), o.result);
  else if (kind === 'strength') v = leftOut('strength', strengthVerdict(o), o.result);
  else if (kind === 'fatigue') v = leftOut('fatigue', fatigueVerdict(o), o.result);
  else if (kind === 'cost') v = costVerdict(o);
  else if (kind === 'modes' || kind === 'shock' || kind === 'joints') v = leftOut('other', { notes: [], assumed: null, ...(kind === 'modes' ? modesVerdict : kind === 'shock' ? shockVerdict : jointsVerdict)(o) }, o.result);
  else {
    const m = (o.result.summary || []).filter((s) => Number.isFinite(s.value)).slice(0, 3).map((s) => `${midText(rowLabel(o.id, s.metric, !!o.result.use))} ${sig(s.value, 3)}${s.unit ? ' ' + s.unit : ''}`).join(', ');
    v = { level: 'info', headline: m ? `Result: ${m}.` : 'Result ready.', text: m ? `Result: ${m}.` : 'Result ready.', notes: [], assumed: null };
    v = leftOut('other', v, o.result);
  }
  if (o.result.invalid && v.level !== 'invalid') v = { ...v, level: 'invalid', text: o.result.invalid, headline: o.result.invalid };
  if (o.setup && o.setup.shut && v.text) v = { ...v, text: `${v.text} ${o.setup.shut}` }; // the lid is drawn open and was analysed shut
  return { kind, ...v };
}
