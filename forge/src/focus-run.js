// Runs a request about the focus (src/local-focus.js) end to end: plan, apply the typed ops (validated, lock-checked, undoable), rebuild,
// then run the exact scorecard and say plainly if the edit broke a row. Never a false success: an edit that changes nothing says so.
import { stepMark, undoLink } from './undo-link.js';
import { applyOps } from '../../packages/core/src/model.js';
import { advises, partsInWords } from '../../packages/core/src/labels.js';
import { sayInUnit } from './wish-words.js';
import { planFocus, plainLabel, plainPartName } from './local-focus.js';
import { frameOfProject } from './read-words.js';
import { runChecks } from '../../packages/core/src/checks.js';
import { takeStock, gateText } from './change-gate.js';
import { raisedText } from '../../packages/core/src/print-orient.js';
import { kernelNote } from '../../packages/core/src/offline-msg.js';

/** The bodies that are in more than one piece, on fast curves, as rows: an edit that saws a part in two is said. */
const inPieces = (R) => (R.bodies || []).flatMap((b) => { if (!b.manifold || b.ghost) return []; const l = b.manifold.decompose(), n = l.filter((q) => q.volume() > 1e-3).length; for (const q of l) q.delete(); return n > 1 ? [{ key: `${b.name} in ${n} pieces`, text: `${b.name} is now in ${n} separate pieces` }] : []; });
/** A failing row that an edit answers for. A cut that reaches nothing is named by the gate (change-gate.js), by its step. */
const counts = (c) => !c.pass && !advises(c) && c.id !== 'cuts';
/** The failing rows of the scorecard, exact or (on fast curves) estimated, or null when it cannot run. */
export async function failingRows(env, rebuild) {
  const units = (((env.S || {}).project || {}).settings || {}).units, said = (c) => sayInUnit(plainRow(c), units); // in the unit that is picked
  try {
    if (rebuild) await env.rebuildDone(); const R = env.S.result; // before the edit the build in hand is the current one: no rebuild for it
    if (R && R.kernel !== 'occt' && (R.bodies || []).some((b) => b.manifold)) return runChecks(env.S.project, R).checks.filter(counts).map((c) => ({ key: c.label, text: said(c) })).concat(inPieces(R));
    if (!R || R.kernel !== 'occt' || typeof R.check !== 'function') return null;
    const res = await R.check({});
    return res.checks.filter(counts).map((c) => ({ key: c.label, text: said(c) }));
  } catch (_) { return null; }
}
/**
 * The change to commit after a wait. `made` = applyOps(base, ops) from before it; when the project was edited meanwhile, the same ops go onto the project as it is now, so
 * the edit stays. Throws in plain words when they no longer apply.
 */
export function landed(now, base, made, ops, actor = 'user') {
  if (now === base) return made;
  try { return applyOps(now, ops, { actor }); } catch (e) { throw new Error(`The design was changed while this was being checked, and it no longer fits: ${String(e.message || e)}`); }
}
/** What did not build before an edit, to hold against what does not build after it (notBuilt), and what was open and held then (change-gate.js). */
export const stepState = (S) => ({ ...builtState(S), stock: takeStock(S.project, S.result), raised: liesBadly(S.project, S.result) });
/** What keeps a body from lying flat on the printer, worked out only when an edit puts something on a face. */
const liesBadly = (P, R) => () => ((R || {}).bodies || []).filter((b) => !b.ghost).map((b) => raisedText(P, b)).filter(Boolean);
const lifted = (was, S, ops) => { if (!(ops || []).some((o) => /^(?:add_text|add_feature|update_feature|apply_template)$/.test(o.op))) return ''; const now = liesBadly(S.project, S.result)(); return now.length ? now.filter((t) => !was.raised().includes(t)).join(' ') : ''; };
const builtState = (S) => ({ steps: new Map(((S.project || {}).features || []).map((f) => [f.id, JSON.stringify(f)])), failed: new Set(Object.entries((S.result || {}).status || {}).filter(([, v]) => v && v.ok === false).map(([id]) => id)) });
/** The steps an edit made or changed that did not build, or broke, in one sentence, or ''. Read from the build, so it holds on either kernel and without a case. */
export function notBuilt(was, S, ops = []) {
  const now = builtState(S), all = (S.project || {}).features || [], bad = all.filter((f) => now.failed.has(f.id) && (!was.failed.has(f.id) || was.steps.get(f.id) !== now.steps.get(f.id))); if (!bad.length) return '';
  const each = bad.map((f) => `"${f.name || f.type}": ${String(S.result.status[f.id].error || 'no reason given').replace(/\.$/, '')}`);
  return `${bad.length === 1 ? 'This step did not build' : `${bad.length} steps did not build`}. ${each.join('; ')}. ${ops.length > bad.length ? 'The rest was done. ' : ''}Undo, or change ${bad.length === 1 ? 'that step' : 'those steps'}.`;
}
/** What a new or changed step says for itself, as sentences: it cut nothing, or a size had to be less. A step that is only moved along is named by the gate. */
function ownNotes(was, S) {
  const now = builtState(S), status = (S.result || {}).status || {}, notes = ((S.project || {}).features || []).filter((f) => status[f.id] && status[f.id].warning && was.steps.get(f.id) !== now.steps.get(f.id) && !(was.steps.has(f.id) && /^This cuts nothing/.test(status[f.id].warning))).map((f) => status[f.id].warning);
  return [...new Set(notes)].map((x) => `${String(x).replace(/\.$/, '')}.`);
}
/**
 * The verdict on an edit that no design guard follows, once its build has landed: '' when there is nothing to say, else { failed: true, text } for a step or a build that failed, or { text, moved } for
 * what it broke or took away (text) and what went along with the case or the box (moved). `was` = stepState before it, `rows` = failingRows before it (null: the fit is not compared); log: of its ops; said: the reply so far.
 */
export async function afterEdit(env, { was, rows = null, ops = [], log = [], said = '', ai = false }) {
  await env.rebuildDone(); const dead = kernelNote(env.S), un = dead || notBuilt(was, env.S, ops); if (un) return { failed: true, text: un };
  const now = rows && await failingRows(env), broke = rows && brokenBy(rows, now), still = broke || (env.S.result || {}).kernel !== 'occt' ? '' : stillFailing(now), g = gateText(was.stock, env.S, { ops, log, said, ai });
  const text = [...ownNotes(was, env.S), g.lost, g.stale, lifted(was, env.S, ops), broke].filter(Boolean).join(' '); return text || g.moved || still ? { text, moved: g.moved, still } : '';
}
/** The rows that failed before an edit and fail after it, in one sentence, or ''. */
const stillFailing = (rows) => (rows && rows.length ? `Fit check: still failing from before this change: ${rows.map((x) => x.text).join('; ')}.` : '');
/** The rows an edit broke, in one sentence, or '' when it broke none (rows that failed before it are not its doing). */
export function brokenBy(before, after) {
  const was = new Set((before || []).map((x) => x.key)), fresh = (after || []).filter((x) => !was.has(x.key));
  const more = fresh.length - 2, say = fresh.slice(0, more > 1 ? 2 : 3).map((x) => x.text).join('; '); // the rest is on the Check panel
  return fresh.length ? `Fit check: ${say}${more > 1 ? `; and ${more} more under Check` : ''}.${wayOut(fresh.map((x) => x.text), ' Undo, or ask for less.')}` : '';
}
/** The ops that change the shape of a case, a box or a body without designing it again: no design guard runs after them, so the fit is checked and a broken row is said. */
const RESHAPES = new Set(['set_enclosure_stations', 'add_feature', 'update_feature', 'retype_feature', 'apply_template', 'keep_from', 'set_port', 'set_part_clearance', 'set_part_type', 'add_button', 'add_light_pipe', 'add_text', 'set_param', 'set_body_material', 'move_part', 'rotate_part', 'delete_part', 'remove_feature', 'move_feature']);
export const reshapes = (P, ops) => ((P && P.features) || []).some((f) => !f.suppressed && f.op !== 'ref' && f.type !== 'sketch') && !(ops || []).some((o) => o.op === 'design_enclosure') && (ops || []).some((o) => RESHAPES.has(o.op));
/** Would a request be done if the right thing were pointed at? Tried on the middle of each body's top and on the parts that have an opening. */
export function pointedWould(text, P, bodies = []) {
  if (!/\b(?:this|these|that|those|here|it)\b/i.test(text)) return false;
  const up = frameOfProject(P) === 'case' ? 1 : 2, normal = [0, 1, 2].map((k) => (k === up ? 1 : 0)), asset = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'), open = ((P.pcb || {}).components || []).find((c) => c.opening && c.source === asset);
  const at = bodies.filter((b) => b.bbox && !b.ghost).slice(0, 3).map((b) => ({ kind: 'point', body: b.name, face: `+${'xyz'[up]}`, normal, point: [0, 1, 2].map((k) => (k === up ? b.bbox.max[k] : (b.bbox.min[k] + b.bbox.max[k]) / 2)) })), on = [...at, ...(open ? [{ kind: 'part', asset, i: open.part, name: open.name }] : [])];
  return on.some((f) => { try { const r = planFocus(text, f, P, { bodies }); return r.handled && r.ops.length > 0; } catch (_) { return false; } });
}
/** "Pointing at Base, front face: Nothing changed. Rules ..." -> the reason first, and what it is about at the end: the card shows as much as it holds. */
export function reasonFirst(text, who) {
  const t = String(text || ''), m = /^(?:Pointing at (?:(?!: ).)+: )?(?:[Nn]othing changed(?: yet)?|[Nn]othing was changed)[.:]\s*(?=\S)/.exec(t); if (!m) return t;
  const why = t.slice(m[0].length); return `Nothing changed. ${why[0].toUpperCase()}${why.slice(1)}${who && !why.includes(who) ? ` (About: ${who}.)` : ''}`;
}
/** A cap or a light pipe that stands in the way of the board as it slides in: room does not help, another way to close does. */
const TWO_HALVES = 'A case in two halves closes over it: say "two halves with screws"';
/** What to do about failing rows, after they were said. */
export const wayOut = (texts, else0) => (texts.length && texts.every((t) => t.includes(TWO_HALVES)) ? ' Undo takes it back.' : else0);
/** One failing row in plain words. */
export function plainRow(c) {
  const steps = /^No failing features$/.test(c.label || ''), n0 = steps && (c.items || []).length || 1; if (steps) return `${n0 > 1 ? `${n0} steps` : 'one step'} did not build: ${String(c.detail || '').replace(/\.$/, '')}`;
  const slid = [...String(c.detail || '').matchAll(/(?:^|; )(.+?) meets (.+?) (?:\([\d.]+ mm³\)|as the lid slides in)/g)]; if (/^the (?:board slides in under|lid slides in with) /.test(c.label || '') && slid.length) { const lid = /^the lid/.test(c.label), own = [...new Set(slid.map((q) => q[lid ? 1 : 2]))], met = [...new Set(slid.map((q) => q[lid ? 2 : 1]))].map(plainPartName); return `${own.join(' and ')} ${own.length > 1 ? 'are' : 'is'} in the way of ${met.length > 1 ? `${met.slice(0, -1).join(', ')} and ${met.at(-1)}` : met[0]} when the ${lid ? 'lid' : 'board'} slides in. ${TWO_HALVES}`; }
  const m = /^no interference: (.+)$/.exec(c.label || '');
  if (m) return `this would cut into ${/^(?:board|pcb)$/i.test(m[1]) ? 'the board' : plainPartName(m[1])}${/([\d.]+) mm³/.test(c.detail) ? ` by ${/([\d.]+) mm³/.exec(c.detail)[1]} mm³` : ''}`;
  const w = /^wall around (.+?) >= /.exec(c.label || '');
  if (w) return `the wall around ${plainPartName(w[1])} would be too thin (${c.detail})`;
  if (/^text "/.test(c.label || '') && /under the label (?:are off the face|varies)|off the face/.test(c.detail || '')) return `the letters ${(/^text ("[^"]*")/.exec(c.label) || ['', ''])[1]} do not lie flat there: move them, or make them smaller`;
  const d = String(c.detail || ''), l = c.label || '', names = (list) => { const n = list.map(plainPartName); return n.length > 3 ? `${n.slice(0, 2).join(', ')} and ${n.length - 2} more` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]; };
  if (/^every part that sticks out has an opening/.test(l)) { const back = [...(/behind another part: ([^;]*)/.exec(d) || ['', ''])[1].matchAll(/(.+?) [+-][xyz] behind (.+?)(?:, |$)/g)]; if (back.length) return back.map((q) => `${plainPartName(q[2])} stands in front of ${plainPartName(q[1])}`).join('; '); const shut = [...(/closed: (.*?)(?:; inside the outer face|; rear|$)/.exec(d) || ['', ''])[1].matchAll(/([^;(]+?) \([^)]*\)/g)].map((q) => q[1].trim()); if (shut.length) return `plastic closes the opening for ${names(shut)}`; }
  if (/^connectors close enough to the outside/.test(l)) { const q = [...d.matchAll(/(?:^|; |, and |\. )([\w .()-]+?) is ([\d.]+) mm inside the outer face/g)]; if (q.length) return q.map((x) => `${plainPartName(x[1])} sits ${x[2]} mm inside the case, too deep to plug in`).join('; '); }
  if (/^rear insertion path/.test(l)) return 'the board no longer goes in from the rear';
  if (/^every kept part is inside/i.test(l)) return 'part of the board is outside the case';
  if (/^every body is one solid/i.test(l)) return 'a loose piece of plastic is left over';
  if (/^snap strain/.test(l)) return `the snaps bend further than the plastic takes (${d.replace(/,? ?\(?(?:an estimate)?[^()]*1\.5·t·y\/L²\)?/, '').split(/[;(]/)[0].trim()})`;
  if (c.id === 'closed' || /^The lid closes/.test(l)) return d.replace(/^with the lid on: (.)/, (m, a) => `with the lid on, ${a === 'L' ? 'the l' : a}`);
  if (c.id === 'cuts' || /^Every cut reaches its part/.test(l)) return d; if (/^no part stands in the board/.test(l)) return d;
  const thin = /^Minimum wall thickness/.test(l) && /([\d.]+) mm in (.+?) near/.exec(d); if (thin) return `${thin[2]} is only ${thin[1]} mm thick at one place, by estimate`;
  return partsInWords(`${c.label}: ${c.detail}`);
}

/**
 * env = { S, commit, rebuildDone, say, undo, blip, h, send }.
 * Returns false when the request is not about the focus (the caller goes on to the global planner), 'applied' when the project changed,
 * or 'said' when the answer was only words (help, or "Nothing changed: ...").
 */
export async function runFocusPrompt(env, prompt) {
  const { S, commit, say, undo, blip, h } = env;
  const read = () => planFocus(prompt, S.focus, S.project, { bodies: ((S.result && S.result.bodies) || []).map((b) => ({ name: b.name, bbox: b.bbox, mesh: b.mesh || b.view })) }); // the triangles say how thick it is under the spot
  let plan = read();
  if (!plan.handled) return false;
  const who = plainLabel(S.project, S.focus), used = (txt) => (txt && who && !txt.includes(who) ? `${txt} (About: ${who}.)` : txt); // the reply always says which thing it used
  if (plan.undo) { // "undo that": the same undo as the button
    if (!S.undo || !S.undo.length) { say('Nothing to undo yet: no change has been made in this session.'); blip(200, 0.08); return 'said'; }
    undo(); say('Undid the last change.'); return 'applied';
  }
  if (!plan.ops.length) { // words only; a question with a few answers (which way? which opening?) gets one chip per answer
    const chips = plan.choices && plan.choices.length && h('div', { class: 'chips' }, plan.choices.map((c) => h('button', { class: 'chip', type: 'button', onclick: () => {
      if (c.pick) { env.pick && env.pick(); return; }
      if (c.focus && env.setFocus) env.setFocus(c.focus); // "which one?": the answer is the new focus
      env.send(c.text);
    } }, c.label)));
    const asked = !!plan.answer, bare = asked ? plan.say : reasonFirst(plan.say, who); say(asked ? used(plan.say) : bare, chips || undefined, { outcome: asked || plan.run ? 'answer' : 'refused', own: !!chips }); blip(200, 0.08);
    if (chips && env.collapse) env.collapse(); // the reply card hides its chips while the prompt panel is open: fold the panel so the answers can be tapped
    if (plan.run && env.runAnalysis) await env.runAnalysis(plan.run);
    return 'said';
  }
  S.busy = true;
  try {
    const seen = S.project, before = await failingRows(env), was = stepState(S);
    if (S.project !== seen) { const again = read(); if (!again.handled || !again.ops.length) { say(used(again.say || 'The design was changed while this was being checked. Point at it and ask again.')); blip(200, 0.08); return 'said'; } plan = again; } // edited during the wait: read against the design as it is now
    let r;
    try { r = applyOps(S.project, plan.ops, { actor: 'user' }); } catch (e) { say('✕ ' + String(e.message || e)); blip(150, 0.15); return 'said'; }
    if (!r.log.length) { say('Nothing changed: ' + 'what you asked for is already how it is.'); return 'said'; }
    commit(r.project); blip(980); const step = stepMark(S); if (env.landed) env.landed(plan.ops);
    const note = (extra, wrong = '') => say(used(plan.say) + (plan.warn ? ' ' + plan.warn : '') + (extra ? ' ' + extra : ''), h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink({ h, S, undo, say }, step)), ...(wrong ? [{ outcome: 'done', wrong }] : []));
    note('Checking the fit…');
    const after = await failingRows(env, true), un = kernelNote(S) || notBuilt(was, S, plan.ops), g = un ? null : gateText(was.stock, S, { ops: plan.ops, log: r.log, said: plan.say }), more = un ? '' : [...ownNotes(was, S), g.lost, g.stale, lifted(was, S, plan.ops)].filter(Boolean).join(' '), all = (t) => [g.moved, more, t].filter(Boolean).join(' ');
    if (un) { say('✕ ' + used(un), h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink({ h, S, undo, say }, step))); blip(150, 0.15); return 'applied'; }
    const quick = (S.result || {}).kernel !== 'occt';
    if (after == null) note(all(''), more);
    else {
      const broke = brokenBy(before, after);
      if (broke || more) { const bad = [more, broke].filter(Boolean).join(' '); note([g.moved, bad].filter(Boolean).join(' '), bad); }
      else if (after.length && !quick) note(all(stillFailing(after)));
      else note(all(quick ? (after.length ? '' : 'The checks pass, by estimate.') : 'Fit check passes.'));
    }
    if (plan.run && env.runAnalysis) { S.busy = false; await env.runAnalysis(plan.run); } // "make it cooler": the Heat run that shows the difference
    return 'applied';
  } finally { S.busy = false; }
}
