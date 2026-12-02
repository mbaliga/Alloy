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
  const hotOver = hot > hotLim, outOver = out !== null && out > outLim;
  const parts = [`${subject} reaches about ${deg(hot)} (limit ${deg(hotLim)})`];
  if (out !== null) parts.push(`the outside about ${deg(out)} (touch limit ${deg(outLim)})`);
  let text, level;
  if (!hotOver && !outOver) { text = `${parts.join(' and ')}: looks fine.`; level = 'ok'; }
  else if (hotOver && outOver) { text = `${parts.join(' and ')}: too hot inside and too hot to touch. It needs bigger vents, a heat path out, or less power.`; level = 'bad'; }
  else if (hotOver) { text = `${parts.join(' and ')}: the part is too hot. It needs bigger vents, a heat path out, or less power.`; level = 'bad'; }
  else { text = `${parts.join(' and ')}: the outside is too hot to hold comfortably. It needs more surface, a heat path out, or less power.`; level = 'bad'; }
  text += assumedText(assumed);
  // the two heat analyses on one design: say so when they disagree
  if (other && other.result) {
    const ok2 = rowOf(other.result, other.kind === 'heat' ? 'max_component_temp' : 'max_temp') ?? rowOf(other.result, 'max_component_temp');
    if (ok2 !== null && Math.abs(ok2 - hot) > 10) {
      const [a, b] = est ? [['Heat', hot], ['Heat 3D', ok2]] : [['Heat 3D', hot], ['Heat', ok2]];
      notes.push(`Heat and Heat 3D differ by ${Math.round(Math.abs(ok2 - hot))} K on this design (${a[0]} ${deg(a[1])}, ${b[0]} ${deg(b[1])}): Heat 3D is the more detailed one (it follows the real walls and air gaps); Heat is a quick lumped estimate.`);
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

function strengthVerdict({ result: r, setup, settings, limits }) {
  const vm = rowOf(r, 'max_von_mises'), sf = rowOf(r, 'min_safety_factor'), notes = [];
  if (r.invalid) return { level: 'invalid', headline: r.invalid, text: r.invalid, notes, assumed: null };
  if (vm === null) return { level: 'info', headline: 'Strength: no stress in this result.', text: 'Strength: no stress in this result.', notes, assumed: null };
  const preset = settings && settings.preset, drop = preset === 'drop' ? `a ${+((settings && settings.drop_m) || 1)} m drop` : preset === 'recoil' ? 'the recoil load' : 'the loads you set';
  const yields = ((setup && setup.bodies) || []).map((b) => b.material && b.material.props && (b.material.props.yield_strength || b.material.props.tensile_strength)).filter((v) => v > 0);
  const Y = yields.length ? Math.min(...yields) / 1e6 : null, sfLim = lim(limits, 'min-safety-factor', 2);
  const against = Y ? ` against ${sig(Y)} MPa ${((setup.bodies[0] || {}).material.props.yield_strength) ? 'yield' : 'strength'}` : '';
  const stress = `a peak stress of ${sig(vm)} MPa${against}`;
  const sfText = sf !== null ? `: safety factor ${sig(Math.min(sf, 99.9), 2)}${sf >= 99 ? ' or more' : ''}` : '';
  let level = 'ok', tail = '';
  if (sf !== null && sf < 1) { level = 'bad'; tail = ' It would break.'; }
  else if (sf !== null && sf < sfLim) { level = 'warn'; tail = ` That is under the ${sfLim} limit: it may crack or deform.`; }
  const peak = rowOf(r, 'peak_on_boundary') === 1 ? ' The peak sits on a voxel edge or corner, so it may be overstated.' : '';
  const flat = preset === 'drop' ? ' A flat landing is the gentlest case; a hit on a corner or an edge is harder on the snaps and posts and is not modelled.' : '';
  const t = `Strength: ${drop} gives ${stress}${sfText} (screening estimate, not a drop test: it treats the hit as a steady push and does not model impact).${tail}${peak}${flat}`;
  return { level, headline: t, text: t, notes, assumed: null };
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
