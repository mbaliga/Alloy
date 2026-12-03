// One plain sentence for the top of every analysis result, written from the numbers (never from a model). A person who does not read
// metric tables should still learn: is it fine, is it not, how sure is this, and what was assumed. Pure functions, Node-testable.
//
//   verdictFor({ ext, id, result, setup, settings, limits, other }) -> { text, level, headline, notes[], assumed }
//
// level: 'ok' | 'warn' | 'bad' | 'invalid' | 'info'. `text` is the sentence (plus the one-line notes that must travel with it);
// `assumed` is { kind: 'power', watts, heatId } when the board power is a guess (the UI offers "Assuming 1.0 W: change").
// `other` is the latest result of the sibling heat analysis on the same design, { id, result }, to say when the two disagree.

const BY_ID = { 'thermal-estimate': 'heat', 'thermal-3d': 'heat3d', airflow: 'airflow', structural: 'strength' };
export const analysisKind = (idOrExt) => { const s = String(idOrExt || ''); const k = s.split('/').pop().split('.').pop(); return BY_ID[s] || BY_ID[k] || BY_ID[s.split('/').pop()] || null; };

const rowOf = (r, m) => { const x = ((r && r.summary) || []).find((s) => s.metric === m); return x && Number.isFinite(x.value) ? x.value : null; };
const deg = (v) => `${Math.round(v)} °C`;
const sig = (v, n = 2) => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(+v.toPrecision(n)));
// Stated uncertainty of each heat model, in K: Heat is a lumped estimate, Heat 3D follows the real walls.
export const HEAT_UNCERTAINTY_K = 2, HEAT3D_UNCERTAINTY_K = 1.5;
const lim = (limits, id, d) => (limits && Number.isFinite(limits[id]) ? limits[id] : d);

/** The assumed board power, when the heat on the board was a guess (conditions.heat[].assumed). */
export function assumedPower(setup) {
  const heat = ((setup && setup.conditions && setup.conditions.heat) || []).filter((h) => h.assumed);
  if (!heat.length) return null;
  return { kind: 'power', watts: heat.reduce((t, h) => t + h.power_W, 0), heatId: heat[0].id };
}
const assumedText = (a) => (a ? ` Assuming ${a.watts.toFixed(1)} W of board heat (the file has no power information).` : '');

function heatVerdict(kind, { result: r, setup, limits, other }) {
  const est = kind === 'heat', total = rowOf(r, 'total_heat'), assumed = assumedPower(setup);
  const hotId = est ? 'max-component-temp' : 'max-temp', hotKey = est ? 'max_component_temp' : 'max_temp';
  const hot = rowOf(r, hotKey) ?? rowOf(r, 'max_component_temp'), out = rowOf(r, 'max_outer_surface_temp'), board = est ? rowOf(r, 'board_temp') : null;
  const hotLim = lim(limits, hotId, 85), outLim = lim(limits, 'max-outer-temp', 48);
  const notes = [];
  if (r.invalid || (total !== null && !(total > 0))) return { level: 'invalid', headline: 'No heat source: result is meaningless.', text: 'No heat source: result is meaningless. Every temperature just equals the room. Set the board power under Conditions.', notes, assumed: null };
  if (hot === null) return { level: 'info', headline: 'No temperature in this result.', text: 'This run gave no temperature.', notes, assumed };
  const subject = board !== null && Math.abs(board - hot) < 1.5 ? 'The board' : 'The hottest part';
  // The two heat analyses on one design give ONE verdict, the same on either one's page: each limit is read from the higher of the two
  // readings, so the answer is never the optimistic one of a pair that disagree; the note says which to trust for what.
  const pair = other && other.result ? (() => {
    const o3 = other.kind === 'heat3d', h2 = rowOf(other.result, o3 ? 'max_temp' : 'max_component_temp') ?? rowOf(other.result, 'max_component_temp'), u2 = rowOf(other.result, 'max_outer_surface_temp');
    return h2 === null || other.result.invalid ? null : { hot2: h2, out2: u2 };
  })() : null;
  const hotUse = pair ? Math.max(hot, pair.hot2) : hot, outUse = pair && pair.out2 !== null ? (out !== null ? Math.max(out, pair.out2) : pair.out2) : out;
  // The model's own stated uncertainty (K): a value inside it of a limit is never a pass and never a fail, it is "close to the limit".
  const unc = pair || !est ? HEAT3D_UNCERTAINTY_K : HEAT_UNCERTAINTY_K;
  const state = (v, L) => (v === null ? 'ok' : v > L + unc ? 'over' : v >= L - unc ? 'close' : 'ok');
  const hotS = state(hotUse, hotLim), outS = state(outUse, outLim), hotOver = hotS === 'over', outOver = outS === 'over';
  const num = (v) => String(+v.toFixed(2));
  const parts = [`${pair ? 'The hottest part' : subject} reaches about ${deg(hotUse)} (limit ${deg(hotLim)})`];
  if (outUse !== null) parts.push(`the outside about ${deg(outUse)} (touch limit ${deg(outLim)})`);
  let text, level;
  if (hotOver && outOver) { text = `${parts.join(' and ')}: too hot inside and too hot to touch. It needs bigger vents, a heat path out, or less power.`; level = 'bad'; }
  else if (hotOver) { text = `${parts.join(' and ')}: the part is too hot. It needs bigger vents, a heat path out, or less power.`; level = 'bad'; }
  else if (outOver) { text = `${parts.join(' and ')}: the outside is too hot to hold comfortably. It needs more surface, a heat path out, or less power.`; level = 'bad'; }
  else if (hotS === 'close' || outS === 'close') {
    const bits = [hotS === 'close' ? `the part ${num(hotUse)} of ${num(hotLim)} °C` : null, outS === 'close' ? `the outside ${num(outUse)} of ${num(outLim)} °C` : null].filter(Boolean).join(', ');
    text = `${parts.join(' and ')}: close to the limit (${bits}). That is inside the model's own margin of about ${unc} K, so it is not a clear pass; a little less power or a bit more venting would make it safe.`; level = 'warn';
  } else { text = `${parts.join(' and ')}: looks fine.`; level = 'ok'; }
  text += assumedText(assumed);
  if (pair) {
    const mine = [hot, out], theirs = [pair.hot2, pair.out2], [h1, o1, h3, o3] = est ? [hot, out, pair.hot2, pair.out2] : [pair.hot2, pair.out2, hot, out];
    const dHot = Math.abs(hot - pair.hot2), dOut = out !== null && pair.out2 !== null ? Math.abs(out - pair.out2) : 0, gap = Math.max(dHot, dOut);
    void mine; void theirs;
    if (gap <= 5) notes.push(`Heat and Heat 3D agree within ${Math.max(1, Math.round(gap))} K on this design, so this reading is firmer than either alone. Heat 3D is more detailed; Heat is a quick estimate.`);
    else {
      const both = (a, b) => (a !== null && b !== null ? `${deg(a)} against ${deg(b)}` : null);
      const what = [dHot > 5 ? `the hottest part ${both(h1, h3)}` : null, dOut > 5 ? `the outside ${both(o1, o3)}` : null].filter(Boolean).join(' and ');
      notes.push(`Heat and Heat 3D differ by ${Math.round(gap)} K on this design (Heat first: ${what}). One verdict is given and it uses the higher reading, so it is not too optimistic. Heat 3D is more detailed; Heat is a quick estimate. Trust Heat 3D for hot spots on the outside and next to parts (it follows the real walls, ports and air gaps); Heat is a quick lumped estimate that averages each face.`);
    }
  }
  return { level, headline: text, text: text + (notes.length ? ' ' + notes.join(' ') : ''), notes, assumed };
}

function airflowVerdict({ result: r, settings }) {
  const natural = (settings && settings.mode) === 'natural', conv = rowOf(r, 'converged'), notes = [];
  if (r.invalid) return { level: 'invalid', headline: r.invalid, text: r.invalid, notes, assumed: null };
  const q = rowOf(r, 'through_flow'), rise = rowOf(r, 'max_air_temperature_rise'), maxT = rowOf(r, 'max_temperature'), vents = rowOf(r, 'vents');
  const sure = conv === 0 ? ' Not converged: the numbers are a snapshot; run again with a longer time limit or the Fine resolution.' : '';
  if (natural) {
    const bits = [];
    if (rise !== null) bits.push(`the air inside rises about ${Math.round(rise)} K above the room`);
    if (maxT !== null) bits.push(`the hottest solid reaches about ${deg(maxT)}`);
    if (q !== null) bits.push(`about ${sig(q * 1000)} mL/s of air moves through ${vents != null ? vents : 'the'} vent${vents === 1 ? '' : 's'}`);
    const body = bits.length ? bits.join(', ') : 'the air moves slowly';
    return { level: conv === 0 ? 'warn' : 'info', headline: `Natural convection (experimental): ${body}.`, text: `Natural convection (experimental, informational): ${body}. A passive case has no pass or fail here.${sure}`, notes, assumed: null };
  }
  const dead = rowOf(r, 'dead_zone_fraction');
  const body = `${q !== null ? `${sig(q)} L/s of air goes through the vents` : 'the airflow is computed'}${dead !== null ? `, and ${Math.round(dead * 100)} % of the inside is still air` : ''}`;
  return { level: conv === 0 ? 'warn' : 'info', headline: `Airflow (estimate): ${body}.`, text: `Airflow (estimate): ${body}.${sure}`, notes, assumed: null };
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

function strengthVerdict({ result: r, setup, settings, limits, bbox }) {
  const vm = rowOf(r, 'max_von_mises'), sf = rowOf(r, 'min_safety_factor'), notes = [];
  if (r.invalid) return { level: 'invalid', headline: r.invalid, text: r.invalid, notes, assumed: null };
  if (vm === null) return { level: 'info', headline: 'Strength: no stress in this result.', text: 'Strength: no stress in this result.', notes, assumed: null };
  const preset = settings && settings.preset, dropM = +((settings && settings.drop_m) || 1);
  const event = preset === 'drop' ? `a ${dropM} m drop onto its flat side` : preset === 'recoil' ? 'the recoil load' : 'the loads you set';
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
  const peak = rowOf(r, 'peak_on_boundary') === 1 ? ' The peak sits on a voxel edge or corner, so it may be overstated.' : '';
  const flat = preset === 'drop' ? ' A flat landing is the gentlest case; a hit on a corner or an edge is harder on the snaps and posts and is not modelled.' : '';
  const tip = `Screening estimate, not a drop test: it treats the hit as a steady push (the drop is turned into a force from the height and an assumed stopping distance) and does not model impact. Peak stress ${sig(vm)} MPa${Y ? ` against ${sig(Y)} MPa ${((setup.bodies[0] || {}).material.props.yield_strength) ? 'yield' : 'strength'}` : ''}${sf !== null ? `, lowest safety factor ${sig(Math.min(sf, 99.9), 2)}${sf >= 99 ? ' or more' : ''}` : ''}.${peak}${flat} Use it to compare designs, not as a sign-off.`;
  return { level, headline: text, text, tip, notes, assumed: null };
}

/** The one sentence for a result. `id` is the analysis id ('thermal-estimate', 'thermal-3d', 'airflow', 'structural') or the package id. */
export function verdictFor(o) {
  const kind = analysisKind(o.id || o.ext);
  if (!o.result) return null;
  let v;
  if (kind === 'heat' || kind === 'heat3d') v = heatVerdict(kind, o);
  else if (kind === 'airflow') v = airflowVerdict(o);
  else if (kind === 'strength') v = strengthVerdict(o);
  else {
    const m = (o.result.summary || []).filter((s) => Number.isFinite(s.value)).slice(0, 3).map((s) => `${s.metric.replace(/_/g, ' ')} ${sig(s.value, 3)}${s.unit ? ' ' + s.unit : ''}`).join(', ');
    v = { level: 'info', headline: m ? `Result: ${m}.` : 'Result ready.', text: m ? `Result: ${m}.` : 'Result ready.', notes: [], assumed: null };
  }
  if (o.result.invalid && v.level !== 'invalid') v = { ...v, level: 'invalid', text: o.result.invalid, headline: o.result.invalid };
  return { kind, ...v };
}
