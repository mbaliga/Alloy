// Defaults that let every analysis give a number with nothing set by the user. Each one is a typed op (the same ops the Analyze pane
// writes), carries an `assumed` mark that stays on the item until a person edits it, and is listed in the result as ASSUMED.
//
//   seedOps(P, build?, kinds?) -> { ops: [...], notes: [{ kind, text }] }      what is missing (only the kinds asked for), as ops; nothing set by a person is touched; only for a design with a PCB block
//   applySeed(P, ops)  -> P                                            applies those ops to a plain project object (in place)
//   withDefaults(P, build?, kinds?) -> { project, ops, notes }                 a copy of P with the defaults applied (not saved)
//   assumedOf(P) -> [{ kind, text }]                                   the assumptions in force in a project, read from its `assumed` marks
//
// Kept free of model.js on purpose (model.js imports assembly-design.js, which uses this file).
import { makeDuty } from './durability.js';
import { useWords } from '../../analysis/shared/use-profile.js';

export const ASSUMED_POWER_W = 1.0;
export const DEFAULT_DUTY = 'handheld-light';
/** The time limit seeded for the assumed natural-convection run: the grid is sized to it and the run stops at it (a lattice-update budget, not the clock), so on the PCB enclosure template
 *  the run ends on its budget in about 16 s here (the Pi Zero starter with 6 mm vents settles in 14 s), stops on the same step with the same numbers on a loaded machine, and the wall-clock guard (2.9 x, 52 s) stays well above it: under a minute. */
export const AIRFLOW_SECONDS = 18;
const AF = 'xyz.mdhv.airflow', ST = 'xyz.mdhv.structural';
const clone = (v) => JSON.parse(JSON.stringify(v));
const vol = (b) => { const s = [0, 1, 2].map((k) => Math.max(0, b[2 * k + 1] - b[2 * k])); return s[0] * s[1] * s[2]; };

/** The part the board heat is put on: the board itself (largest if several), else the biggest part. null when the design has no PCB block. */
export function boardPart(P) {
  const cs = ((P && P.pcb && P.pcb.components) || []).filter((c) => c && c.name), size = (c) => (c.kind === 'cylinder' && c.cyl ? Math.PI * c.cyl.r * c.cyl.r * Math.abs(c.cyl.a1 - c.cyl.a0) : c.box ? vol(c.box) : 0);
  const pick = (l) => l.sort((a, b) => size(b) - size(a))[0] || null;
  return pick(cs.filter((c) => c.role === 'board')) || pick(cs.slice());
}

/** The body that holds the board and the face it rests on. The enclosure's own shell and its -y floor (the board lies flat in that frame); else the biggest body and the gravity side. */
export function holdingBody(P, build) {
  const enc = ((P && P.features) || []).find((f) => f.type === 'enclosure' && !f.suppressed), names = ((build && build.bodies) || []).map((b) => b.name);
  if (enc) { const n = enc.body || 'Shell'; if (!names.length || names.includes(n)) return { body: n, face: '-y', enclosure: true }; }
  if (names.length) { const big = [...build.bodies].filter((b) => !b.ghost).sort((a, b) => (b.volume || 0) - (a.volume || 0))[0]; return { body: (big || build.bodies[0]).name, face: ((P.analysis && P.analysis.conditions && P.analysis.conditions.ambient) || {}).gravity || '-z', enclosure: false }; }
  const f = ((P && P.features) || []).find((x) => x.body && x.body !== '*' && x.op !== 'ref'); return f ? { body: f.body, face: '-z', enclosure: false } : null;
}

export function seedOps(P, build, kinds = null) {
  const items = [], cond = (P.analysis && P.analysis.conditions) || { ambient: { airspeed_ms: 0, gravity: '-z' }, heat: [], mounts: [], loads: [], duty: null };
  const hold = holdingBody(P, build), part = boardPart(P), want = (k) => !kinds || kinds.includes(k);
  if (!part) return { ops: [], notes: [] }; // the defaults are for a board in an enclosure (the template, a design from an imported board); other designs are analysed exactly as set
  const add = (kind, op, text) => items.push({ kind, op, text });
  // 1 heat: a board with no power would show a clean ambient pass; assume 1 W on the board part and say so
  if (!(cond.heat || []).length) { // a heat source a person set to 0 W is theirs (the heat analyses then say there is no heat); only an empty list is "nothing set"
    const target = { pcb: part.name };
    add('heat', { op: 'set_condition', list: 'heat', item: { id: 'board', target, power_W: ASSUMED_POWER_W, assumed: true } }, `${ASSUMED_POWER_W.toFixed(1)} W of heat in the board part ${part.name}: nothing was set (change it under Analyze > Conditions > Heat sources)`);
  }
  // 2 gravity: an enclosure's board lies flat with down along -y
  const grav = (cond.ambient && cond.ambient.gravity) || '-z', own = !!(cond.ambient && cond.ambient.gravity_set) || grav !== '-z', down = hold && hold.enclosure && !own ? '-y' : grav; // '-z' is also what an untouched project holds: only one somebody set is theirs
  if (hold && hold.enclosure && !own) add('gravity', { op: 'set_ambient', ambient: { gravity: '-y' }, assumed: true }, 'gravity: the board lies flat (down is -y in the enclosure frame)');
  // 3 airflow: nothing blows on it, so natural convection
  const afSet = ((P.ext || {})[AF] || {}).settings, afFans = afSet && Array.isArray(afSet.fans) ? afSet.fans.length : 0;
  const driven = (cond.ambient && cond.ambient.airspeed_ms > 0) || (afSet && afSet.speed_ms > 0) || afFans > 0;
  if (!driven && !(afSet && afSet.mode !== undefined)) add('airflow', { op: 'ext_set', id: AF, key: 'settings', value: { ...(afSet || {}), mode: 'natural', quality: (afSet && afSet.quality) || 'auto', max_seconds: (afSet && afSet.max_seconds) || AIRFLOW_SECONDS, assumed_mode: true } }, 'natural convection: no air speed or fan is set (change the mode under Analyze > Settings)');
  // 4 strength: fixed on the body that holds the board, the 1 m drop preset
  if (hold && !(cond.mounts || []).some((m) => m.kind === 'fixed' || m.kind === 'slider')) {
    const used = new Set((cond.mounts || []).map((m) => m.id)); let id = 'base'; for (let n = 2; used.has(id); n++) id = `base${n}`;
    add('mount', { op: 'set_condition', list: 'mounts', item: { id, kind: 'fixed', body: hold.body, face: hold.face, assumed: true } }, `fixed mount on ${hold.body} ${hold.face}: the board base is held (edit under Conditions > Mounts)`);
  }
  const stSet = ((P.ext || {})[ST] || {}).settings;
  if (!(cond.loads || []).length && !(stSet && stSet.preset !== undefined)) add('preset', { op: 'ext_set', id: ST, key: 'settings', value: { ...(stSet || {}), preset: 'drop', drop_m: (stSet && stSet.drop_m) || 1, preset_dir: down, assumed_preset: true } }, `1 m drop onto the ${down} face (quasi-static; change the preset under Analyze > Settings)`);
  // 5 fatigue: the default duty preset
  if (cond.duty == null) add('duty', { op: 'set_duty', duty: { ...makeDuty(DEFAULT_DUTY), assumed: true } }, `duty profile "${makeDuty(DEFAULT_DUTY).label}": a placeholder preset (set your own under Analyze > Duty profile)`);
  // the gravity of the board follows whichever of the kinds that depend on "down" were asked for
  const down_kinds = ['heat', 'airflow', 'mount', 'preset'], keep = items.filter((i) => (i.kind === 'gravity' ? !kinds || kinds.some((k) => down_kinds.includes(k)) : want(i.kind)));
  return { ops: keep.map((i) => i.op), notes: keep.filter((i) => i.kind !== 'gravity').map((i) => ({ kind: i.kind, text: i.text })) };
}

/** The ops of "Hold it from below", for a strength run that nothing holds: every body fixed by its underside, and the 1 m drop where no load was set. A person asked for them, so they are not marked assumed. */
export function holdBelow(P, build) {
  const cond = (P.analysis && P.analysis.conditions) || {}, face = (cond.ambient && cond.ambient.gravity) || '-z', used = new Set((cond.mounts || []).map((m) => m.id)), id = (n) => { let q = `hold${n}`; while (used.has(q)) q += 'b'; used.add(q); return q; }, set = ((P.ext || {})[ST] || {}).settings;
  return [...((build && build.bodies) || []).filter((b) => !b.ghost).map((b, i) => ({ op: 'set_condition', list: 'mounts', item: { id: id(i + 1), kind: 'fixed', body: b.name, face } })), ...(!(cond.loads || []).length && !(set && set.preset !== undefined) ? [{ op: 'ext_set', id: ST, key: 'settings', value: { ...(set || {}), preset: 'drop', drop_m: 1, preset_dir: face } }] : [])];
}

/** The ops of seedOps on a plain project object, in place (set_condition, set_ambient, ext_set, set_duty only). */
export function applySeed(P, ops) {
  const A = (P.analysis = P.analysis || { materials: [], conditions: {} }), c = (A.conditions = A.conditions || {});
  c.ambient = c.ambient || { temperature_K: 298.15, airspeed_ms: 0, gravity: '-z' }; c.heat = c.heat || []; c.mounts = c.mounts || []; c.loads = c.loads || []; c.limits = c.limits || {};
  for (const o of ops) {
    if (o.op === 'set_ambient') c.ambient = { ...c.ambient, ...o.ambient };
    else if (o.op === 'set_condition') { const l = (c[o.list] = c[o.list] || []), i = l.findIndex((x) => x.id === o.item.id); if (i >= 0) l[i] = clone(o.item); else l.push(clone(o.item)); }
    else if (o.op === 'ext_set') { P.ext = P.ext || {}; P.ext[o.id] = P.ext[o.id] || {}; P.ext[o.id][o.key] = clone(o.value); }
    else if (o.op === 'set_duty') c.duty = o.duty == null ? null : clone(o.duty);
  }
  return P;
}

/**
 * What a person sets takes the place of the guess that stood in for it (changes P, a clone): their own hold replaces the assumed base, their load the assumed drop, an air speed the
 * assumed still air, and the assumed drop falls the way they say is down. Nothing a person set is touched. Returns the log lines. `what`: 'mounts' | 'loads' | 'airspeed' | 'gravity'.
 */
export function giveWay(P, what) {
  const c = P.analysis.conditions, log = [], settingsOf = (id) => ((P.ext || {})[id] || {}).settings, drop = (id, keys) => { const s = { ...settingsOf(id) }; for (const k of keys) delete s[k]; P.ext = { ...P.ext, [id]: { ...P.ext[id], settings: s } }; };
  const st = settingsOf(ST), af = settingsOf(AF);
  if (what === 'mounts') for (const m of c.mounts.filter((x) => x.assumed)) { c.mounts.splice(c.mounts.indexOf(m), 1); log.push(`− mounts ${m.id} (an assumed hold: it stood in while nothing was set)`); }
  if (what === 'loads' && st && st.assumed_preset) { drop(ST, ['preset', 'drop_m', 'preset_dir', 'assumed_preset']); log.push('− the assumed drop (it stood in while no load was set)'); }
  if (what === 'airspeed' && af && af.assumed_mode) { drop(AF, ['mode', 'assumed_mode', ...(af.max_seconds === AIRFLOW_SECONDS ? ['max_seconds'] : [])]); log.push('− the assumed still air (it stood in while no air speed was set)'); }
  if (what === 'gravity' && st && st.assumed_preset && st.preset_dir !== c.ambient.gravity) { P.ext = { ...P.ext, [ST]: { ...P.ext[ST], settings: { ...st, preset_dir: c.ambient.gravity } } }; log.push(`~ the assumed drop is onto the ${c.ambient.gravity} face now`); }
  return log;
}

export function withDefaults(P, build, kinds = null) {
  const { ops, notes } = seedOps(P, build, kinds), project = clone(P);
  return { project: applySeed(project, ops), ops, notes };
}

/** The assumptions in force in a project (not only the missing ones): read from the `assumed` marks the seed leaves and a person's edit removes. */
export function assumedOf(P) {
  const out = [], c = (P && P.analysis && P.analysis.conditions) || {}, ext = (P && P.ext) || {};
  for (const h of c.heat || []) if (h.assumed) out.push({ kind: 'heat', text: `${h.power_W} W of heat in ${h.target && h.target.pcb != null ? 'the board part ' + h.target.pcb : 'body ' + (h.target && h.target.body)}: nothing was set (change it under Analyze > Conditions > Heat sources)` });
  for (const m of c.mounts || []) if (m.assumed) out.push({ kind: 'mount', text: `fixed mount on ${m.body} ${m.face}: the board base is held (edit under Conditions > Mounts)` });
  // the use profile: only one the user did not choose is an assumption (an empty use is "continuous", which is what Heat always did, and is said in the control)
  if (c.use && c.use.assumed) out.push({ kind: 'use', text: `use: ${useWords(c.use)}: a preset you did not choose (change it under Analyze > Conditions > Use)` });
  for (const h of c.heat || []) if (h.use && h.use.assumed) out.push({ kind: 'use', text: `use of ${h.target && h.target.pcb != null ? h.target.pcb : 'body ' + (h.target && h.target.body)}: ${useWords(h.use)}: a preset you did not choose (change it under Analyze > Conditions > Use)` });
  const st = (ext[ST] || {}).settings; if (st && st.assumed_preset && st.preset === 'drop') out.push({ kind: 'preset', text: `${st.drop_m || 1} m drop onto the ${st.preset_dir || '-z'} face (quasi-static; change the preset under Analyze > Settings)` });
  const af = (ext[AF] || {}).settings; if (af && af.assumed_mode && af.mode === 'natural') out.push({ kind: 'airflow', text: 'natural convection: no air speed or fan is set (change the mode under Analyze > Settings)' });
  // the room: 25 °C (the default) until a set_ambient with a temperature marks it as set (src/model.js)
  const amb = c.ambient || {}; if (!amb.temperature_set) out.push({ kind: 'ambient', text: `ambient ${+((amb.temperature_K != null ? amb.temperature_K : 298.15) - 273.15).toFixed(1)} °C: room temperature, nothing was set (change it under Analyze > Conditions)` });
  if (c.duty && c.duty.assumed) out.push({ kind: 'duty', text: `duty profile "${c.duty.label || c.duty.preset}": a placeholder preset (set your own under Analyze > Duty profile)` });
  return out;
}

/** Which kinds of assumption each analysis uses (a result lists only its own). Unknown analyses list them all. */
export const ASSUMED_FOR = { 'thermal-estimate': ['heat', 'use', 'ambient'], 'thermal-3d': ['heat', 'use', 'ambient'], airflow: ['heat', 'airflow', 'ambient'], structural: ['mount', 'preset', 'ambient'], fatigue: ['mount', 'preset', 'duty', 'ambient'], modal: ['mount', 'duty', 'ambient'], shock: ['mount', 'preset', 'duty', 'ambient'] };
// (a body with no material is ASSUMED too: the setup and each package say it per body, "Body ... has no material; PLA is assumed", and the card tags that note ASSUMED, src/analysis/ui.js)
export const assumedFor = (analysisId, list) => (list || []).filter((a) => !ASSUMED_FOR[analysisId] || ASSUMED_FOR[analysisId].includes(a.kind));
