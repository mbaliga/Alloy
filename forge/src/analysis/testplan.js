// The test-plan export (docs/EXTENSIONS_SPEC.md section 4A, "A6 shared pieces" and A6e): from the risk flags and the duty profile, a markdown plan
// of tests to ask a QUALIFIED LAB about. It is a list of suggestions, never a certification, a pass or a fail, and it carries no level, duration or
// text from MIL-STD-810H: only the method names and numbers are cited, the levels come from the lab and the programme's requirement. Every number
// that comes from a placeholder duty profile (or an invented drop table) is labelled as such in the text.
import { dropPulse, DROP_SURFACES } from '../../../packages/core/src/analysis/durability.js';
import { buildRegister, registerContext, mdEsc } from './register.js';

/** The environmental methods this plan can name (names and numbers only). */
export const METHODS = [
  { id: '514.8', name: 'Vibration', short: 'vibration' },
  { id: '516.8', name: 'Shock', short: 'shock' },
  { id: '501.7', name: 'High temperature', short: 'high temperature' },
  { id: '502.7', name: 'Low temperature', short: 'low temperature' },
  { id: '503.7', name: 'Temperature shock', short: 'temperature shock' },
  { id: '507.6', name: 'Humidity', short: 'humidity' },
];
/** Thresholds of OUR selection rules (not the standard's): above HOT_C the high-temperature method is suggested, below COLD_C the low-temperature one, a swing of at least SHOCK_SPAN_K at one cycle a day or more the temperature-shock one. */
export const THRESHOLDS = { HOT_C: 35, COLD_C: 5, SHOCK_SPAN_K: 40 };
/** Fractions of the total shot count at which a torque audit is suggested (and a baseline audit at zero shots; the last audit is at the full count). */
export const AUDIT_FRACTIONS = [0.01, 0.05, 0.1, 0.25, 0.5];
export const SELECTION_RULES = [
  `514.8 vibration: the duty profile has vibration exposure hours above zero, or any flag is a resonance or a fatigue flag.`,
  `516.8 shock: the duty profile has a recoil pulse (peak g and shots above zero) or a drop, or any flag is a shock flag.`,
  `501.7 high temperature: the duty maximum temperature is above ${THRESHOLDS.HOT_C} C, or any flag is a thermal-cycling or creep flag.`,
  `A flag selects a method only when its severity is above info (a margin of 10 or more does not by itself call for a test).`,
  `502.7 low temperature: the duty minimum temperature is below ${THRESHOLDS.COLD_C} C.`,
  `503.7 temperature shock: any thermal-cycling flag that is not info, or at least one temperature cycle a day over a span of ${THRESHOLDS.SHOCK_SPAN_K} K or more.`,
  `507.6 humidity: the duty humidity is conditioned or wet, or any flag is a moisture flag.`,
  `With no duty profile and no flags nothing is selected: the plan says so instead of guessing.`,
  `The thresholds above are this tool's own, written for a first selection; they are not taken from the standard.`,
];

/** Which methods the duty profile and the flags select, each with the reasons. Returns [{ ...METHOD, selected, because: [] }]. */
export function selectMethods(duty, flags) {
  const has = (...m) => flags.filter((f) => m.includes(f.mechanism) && f.severity !== 'info'); // an info flag (margin above 10) does not by itself call for a test
  const out = METHODS.map((m) => ({ ...m, selected: false, because: [] }));
  const get = (id) => out.find((m) => m.id === id), add = (id, why) => { const m = get(id); m.selected = true; m.because.push(why); };
  const d = duty;
  if (d && d.vibration && d.vibration.hours > 0) add('514.8', `duty profile: ${d.vibration.hours} h of vibration (${d.vibration.preset})`);
  for (const f of has('resonance', 'fatigue')) add('514.8', `flag ${f.id} (${f.mechanism}, ${f.severity})`);
  if (d && d.shots && d.shots.peak_g > 0 && d.shots.total > 0) add('516.8', `duty profile: ${d.shots.total} shots of ${d.shots.peak_g} g, ${d.shots.pulse_ms} ms`);
  if (d && d.drop) add('516.8', `duty profile: a drop of ${d.drop.height_m} m onto ${(DROP_SURFACES[d.drop.surface] || {}).label || d.drop.surface}`);
  for (const f of has('shock')) add('516.8', `flag ${f.id} (shock, ${f.severity})`);
  if (d && d.temperature && d.temperature.max_C > THRESHOLDS.HOT_C) add('501.7', `duty profile: maximum ${d.temperature.max_C} C (above ${THRESHOLDS.HOT_C} C)`);
  for (const f of has('thermal_cycling', 'creep')) add('501.7', `flag ${f.id} (${f.mechanism}, ${f.severity})`);
  if (d && d.temperature && d.temperature.min_C < THRESHOLDS.COLD_C) add('502.7', `duty profile: minimum ${d.temperature.min_C} C (below ${THRESHOLDS.COLD_C} C)`);
  for (const f of has('thermal_cycling')) add('503.7', `flag ${f.id} (thermal cycling, ${f.severity})`);
  if (d && d.temperature && d.temperature.cycles_per_day >= 1 && d.temperature.max_C - d.temperature.min_C >= THRESHOLDS.SHOCK_SPAN_K) add('503.7', `duty profile: ${d.temperature.cycles_per_day} cycle(s) a day over ${d.temperature.max_C - d.temperature.min_C} K`);
  if (d && d.humidity && d.humidity !== 'dry') add('507.6', `duty profile: humidity ${d.humidity}`);
  for (const f of has('moisture')) add('507.6', `flag ${f.id} (moisture, ${f.severity})`);
  for (const m of out) if (!m.selected) m.because.push(d || flags.length ? 'no rule selected it' : 'no duty profile and no flags');
  return out;
}

const sig = (x, n = 2) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : String(+Number(x).toPrecision(n)));
/** Torque-audit checkpoints (shots fired) from the duty's total shot count: a baseline, AUDIT_FRACTIONS of the total rounded to 2 significant figures, and the total itself, no duplicates. */
export function auditSchedule(total) {
  if (!(total > 0)) return [];
  const pts = [0, ...AUDIT_FRACTIONS.map((f) => Math.max(1, Math.round(Number(String(+(total * f).toPrecision(2)))))), total];
  return [...new Set(pts)].sort((a, b) => a - b);
}

const INSTALLED = 'installed_preload_min_N', EOL = 'preload_end_of_life_min_N';
/**
 * The acceptance wording for one joint, from ITS flags, each labelled by its own metric. Installed-preload flag first (value = installed minimum clamp, limit =
 * required clamp); the end-of-life flag only when there is no installed one, and then worded as the end-of-life clamp, never as a share of the installed value.
 * When the model's value is below the required one (margin below 1) no percentage is printed: a joint cannot be tightened to more than it is installed at, so the
 * model says the design must change first. Never a certification or a pass criterion.
 */
export function jointCriterion(flags, jointId, tag = '') {
  const ok = (m) => flags.find((f) => jointOfFlag(f) === jointId && f.metric === m && Number.isFinite(f.value) && f.value > 0 && Number.isFinite(f.limit) && f.limit > 0);
  const inst = ok(INSTALLED), eol = ok(EOL), jf = inst || eol;
  if (!jf) return 'no preload flag for this joint in the register: criterion from your programme';
  const short = jf.value < jf.limit, ref = `flag ${jf.id}, margin ${sig(jf.margin, 3)}${tag}`;
  if (inst) {
    if (short) return `NO CRITERION YET: the model finds the clamp the joint needs (${sig(inst.limit, 3)} N) above the installed minimum (${sig(inst.value, 3)} N) (${ref}). Change the design first (see the fix of the flag); then measure the clamp or breakaway torque against the corrected requirement`;
    return `measured clamp or breakaway torque at least ${sig(100 * inst.limit / inst.value, 2)} % of the installed value, at most 100 % (model: required ${sig(inst.limit, 3)} N, installed minimum ${sig(inst.value, 3)} N, ${ref})`;
  }
  if (short) return `NO CRITERION YET: the model finds the end-of-life clamp (${sig(eol.value, 3)} N) below the required ${sig(eol.limit, 3)} N (${ref}). Change the design first; the criterion is the clamp kept after the life test, against the corrected requirement`;
  return `clamp kept after the life test (end-of-life value) at least the required ${sig(eol.limit, 3)} N; the model's end-of-life estimate is ${sig(eol.value, 3)} N (${ref}); no installed-value percentage is given because this flag does not carry it`;
}
const jointOfFlag = (f) => { const m = /^joint:([^:]+):/.exec(f.id); return m ? m[1] : null; };
/** The measurement behind each mechanism, in plain words. */
const MEASURE = {
  preload_loss: 'Clamp load of the joint: breakaway torque against the installed torque (torque audit), or a load cell on a sample joint.',
  self_loosening: 'Loosening or slip of the joint under vibration and shots: witness marks, then a torque audit.',
  creep: 'Clamp load kept after the hot soak and after the life test: torque audit; bearing marks under the head.',
  fatigue: 'Cracks at the location: visual and dye-penetrant inspection at checkpoints; strain at the location if a gauge fits.',
  resonance: 'First natural frequency and amplification from a sine sweep with an accelerometer at the location, against the modelled frequency.',
  shock: 'Acceleration of the part and strain at the location during a recoil or drop pulse; cracks and loosening afterwards.',
  thermal_cycling: 'Clamp load and dimensions after the temperature cycles; look for cracks at the joint.',
  moisture: 'Mass gain after conditioning and a repeat of the mechanical test on a conditioned sample.',
  data_gap: 'Collect the missing input first (a datasheet value, a measurement or a decision), then run the analysis again.',
};

/**
 * Build the plan. `P` is the project, `entries` the flag entries of the register (see register.js), `reg` an optional prebuilt register.
 * Returns { md, json }.
 */
export function buildTestPlan({ project, entries, reg = null, when = null }) {
  const P = project || {}, d = P.analysis && P.analysis.conditions && P.analysis.conditions.duty, flags = (entries || []).flatMap((e) => e.flags || []);
  const R = reg || buildRegister(entries || [], P.risk || null), ctx = registerContext(P, entries || []);
  const ph = !!(d && d.placeholder), tag = ph ? ' [placeholder duty]' : '';
  const methods = selectMethods(d, flags);
  const L = [`# Test plan (suggestions for a qualified lab): ${mdEsc(P.name || 'Untitled')}`, ''];
  L.push('> **These are suggestions to discuss with a qualified test laboratory. They are not a certification, not a qualification, not a pass or a fail, and not a MIL-STD-810H test report.** The method names and numbers below are cited only so the lab knows which methods to look at; the standard\'s text, levels and durations are not reproduced and none is stated here. Test levels, durations, tolerances and pass criteria come from the lab and from your programme\'s requirement.');
  if (ph) L.push('>', '> **The duty profile is a placeholder** (invented round numbers). Every number below that comes from it is marked [placeholder duty]. Replace it with measured duty before using the plan.');
  if (when) L.push('', `Generated ${when}.`);
  L.push('', '## How the methods were selected', '', ...SELECTION_RULES.map((r) => `- ${r}`), '');
  L.push('## Suggested environmental tests', '', '| Method | Suggested | Because | Inputs from your duty profile (not the standard\'s levels) |', '| --- | --- | --- | --- |');
  const inputOf = (m) => {
    if (!d) return 'no duty profile';
    if (m.id === '514.8') return `exposure ${d.vibration.hours} h; spectrum "${d.vibration.preset}", ${d.vibration.psd.length} PSD points${tag}`;
    if (m.id === '516.8') { const p = d.drop ? dropPulse(d.drop) : null; return `recoil ${d.shots.peak_g} g, ${d.shots.pulse_ms} ms ${d.shots.shape || 'half_sine'}, ${d.shots.total} shots${tag}${p ? `; drop ${d.drop.height_m} m, ${sig(p.pulse_ms)} ms, ${sig(p.peak_g, 3)} g${p.placeholder ? ' [placeholder pulse from an invented surface table]' : ''}` : ''}`; }
    if (m.id === '501.7') return `maximum ${d.temperature.max_C} C${tag}`;
    if (m.id === '502.7') return `minimum ${d.temperature.min_C} C${tag}`;
    if (m.id === '503.7') return `${d.temperature.min_C} to ${d.temperature.max_C} C, ${d.temperature.cycles_per_day} cycle(s)/day, about ${Math.round(d.temperature.cycles_per_day * 365 * d.life.target_years)} over the target life${tag}`;
    return `humidity ${d.humidity}${tag}`;
  };
  const mdc = mdEsc;
  for (const m of methods) L.push(`| MIL-STD-810H method ${m.id} (${m.name}) | ${m.selected ? 'yes' : 'no'} | ${mdc([...new Set(m.because)].slice(0, 6).join('; '))} | ${m.selected ? mdc(inputOf(m)) : ''} |`);
  L.push('');
  // rounds fired
  const total = d && d.shots ? d.shots.total : 0, sched = auditSchedule(total);
  L.push('## Rounds-fired endurance test with a torque audit', '');
  if (!d || !(total > 0)) L.push('There is no shot count in the duty profile, so no rounds-fired schedule can be derived. Set shots under Duty profile (this is a data gap).', '');
  else {
    L.push(`Total shots from the duty profile: **${total}**${tag} (${d.shots.per_day}/day). Suggested torque audits at these round counts${tag}: ${sched.map((n) => String(n)).join(', ')}. The first is a baseline before any round; the last is the end of the endurance test. A shorter or longer test is the lab's and the programme's decision.`, '');
    const joints = P.joints || [];
    if (!joints.length) L.push('The project has no joints: nothing to audit. Add the bolted joints under Joints.', '');
    else {
      L.push('| Joint | Bolt | Installed | Audit | Acceptance (model estimate) |', '| --- | --- | --- | --- | --- |');
      for (const j of joints) {
        const t = j.tightening, inst = t.mode === 'preload' ? `${t.preload_N} N preload` : `${t.torque_Nm} N·m`;
        const crit = jointCriterion(flags, j.id, tag);
        L.push(`| ${mdc(j.name)} (${j.id}) | ${j.bolt.size} ${j.bolt.grade}, ${j.insert}${j.thread_locker ? ', thread locker' : ''} | ${inst} | at each checkpoint: breakaway or retorque, mark and photograph, note any movement | ${mdc(crit)} |`);
      }
      L.push('');
    }
  }
  // acceptance criteria per flag
  const show = R.items.filter((x) => x.flag.severity !== 'info' || x.group === 'data_gap');
  L.push('## Acceptance criteria tied to each flag', '', 'The model values below are estimates (confidence per flag); the criteria are what to measure and the limit the analysis used, not a requirement. Replace the limit with your programme\'s.', '');
  if (!show.length) L.push('No flags above info: nothing to tie criteria to. Run the durability analyses first (Analyze).', '');
  else {
    L.push('| Flag | Source | Mechanism | Severity | Confidence | What to measure | Where (mm) | Model value | Model limit | Margin |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const x of show) {
      const f = x.flag, gap = f.mechanism === 'data_gap';
      L.push(`| ${mdc(f.id)} | ${mdc(x.source)} | ${f.mechanism}${gap ? ' (DATA GAP)' : ''} | ${f.severity} | ${f.confidence} | ${mdc(MEASURE[f.mechanism] + (gap ? ' ' + f.why : ''))} | ${f.where.map((v) => Math.round(v)).join(', ')} | ${gap ? 'n/a' : `${sig(f.value, 3)} (${mdc(f.metric)})${tag}`} | ${gap ? 'n/a' : sig(f.limit, 3)} | ${gap ? 'n/a' : sig(f.margin, 3)} |`);
    }
    L.push('');
  }
  L.push('## Assumptions and placeholders in force', '', ...(ctx.assumptions.length ? ctx.assumptions.map((a) => `- ${a}`) : ['- none recorded']), '', '---', 'Generated by Alloy Forge from the risk register. Suggestions only: a qualified laboratory defines and runs the tests.', '');
  const json = {
    disclaimer: 'Suggestions for a qualified lab. Not a certification, not a pass or fail.', placeholder_duty: ph, selection_rules: SELECTION_RULES, thresholds: THRESHOLDS,
    methods: methods.map((m) => ({ id: m.id, name: m.name, selected: m.selected, because: [...new Set(m.because)] })),
    rounds_fired: { total_shots: total || null, audit_at: sched, joints: (P.joints || []).map((j) => j.id) },
    acceptance: show.map((x) => ({ flag: x.flag.id, mechanism: x.flag.mechanism, severity: x.flag.severity, measure: MEASURE[x.flag.mechanism], value: x.flag.value, limit: x.flag.limit, margin: x.flag.margin })),
  };
  return { md: L.join('\n'), json };
}
