// Runs a request about the focus (src/local-focus.js) end to end: plan, apply the typed ops (validated, lock-checked, undoable), rebuild,
// then run the exact scorecard and say plainly if the edit broke a row. Never a false success: an edit that changes nothing says so.
import { stepMark, undoLink } from './undo-link.js';
import { applyOps } from '../../packages/core/src/model.js';
import { advises, partsInWords } from '../../packages/core/src/labels.js';
import { sayInUnit } from './wish-words.js';
import { planFocus, plainLabel, plainPartName } from './local-focus.js';
import { frameOfProject } from './read-words.js';
import { runChecks } from '../../packages/core/src/checks.js';
import { kernelNote } from '../../packages/core/src/offline-msg.js';

/** The bodies that are in more than one piece, on fast curves, as rows: an edit that saws a part in two is said. */
const inPieces = (R) => (R.bodies || []).flatMap((b) => { if (!b.manifold || b.ghost) return []; const l = b.manifold.decompose(), n = l.filter((q) => q.volume() > 1e-3).length; for (const q of l) q.delete(); return n > 1 ? [{ key: `${b.name} in ${n} pieces`, text: `${b.name} is now in ${n} separate pieces` }] : []; });
/** The failing rows of the scorecard, exact or (on fast curves) estimated, or null when it cannot run. */
export async function failingRows(env, rebuild) {
  const units = (((env.S || {}).project || {}).settings || {}).units, said = (c) => sayInUnit(plainRow(c), units); // in the unit that is picked
  try {
    if (rebuild) await env.rebuildDone(); const R = env.S.result; // before the edit the build in hand is the current one: no rebuild for it
    if (R && R.kernel !== 'occt' && (R.bodies || []).some((b) => b.manifold)) return runChecks(env.S.project, R).checks.filter((c) => !c.pass && !advises(c)).map((c) => ({ key: c.label, text: said(c) })).concat(inPieces(R));
    if (!R || R.kernel !== 'occt' || typeof R.check !== 'function') return null;
    const res = await R.check({});
    return res.checks.filter((c) => !c.pass && !advises(c)).map((c) => ({ key: c.label, text: said(c) }));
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
/** What did not build before an edit, to hold against what does not build after it (notBuilt). */
export const stepState = (S) => ({ steps: new Map(((S.project || {}).features || []).map((f) => [f.id, JSON.stringify(f)])), failed: new Set(Object.entries((S.result || {}).status || {}).filter(([, v]) => v && v.ok === false).map(([id]) => id)) });
/** The steps an edit made or changed that did not build, or broke, in one sentence, or ''. Read from the build, so it holds on either kernel and without a case. */
export function notBuilt(was, S, ops = []) {
  const now = stepState(S), all = (S.project || {}).features || [], bad = all.filter((f) => now.failed.has(f.id) && (!was.failed.has(f.id) || was.steps.get(f.id) !== now.steps.get(f.id))); if (!bad.length) return '';
  const each = bad.map((f) => `"${f.name || f.type}": ${String(S.result.status[f.id].error || 'no reason given').replace(/\.$/, '')}`);
  return `${bad.length === 1 ? 'This step did not build' : `${bad.length} steps did not build`}. ${each.join('; ')}. ${ops.length > bad.length ? 'The rest was done. ' : ''}Undo, or change ${bad.length === 1 ? 'that step' : 'those steps'}.`;
}
/**
 * The verdict on an edit that no design guard follows, once its build has landed: '' when it holds, else { failed: true, text } for a step or a build that failed, or { text } for the fit rows it broke.
 * `was` = stepState before it, `rows` = failingRows before it (null: the fit is not compared).
 */
export async function afterEdit(env, { was, rows = null, ops = [] }) {
  await env.rebuildDone(); const dead = kernelNote(env.S), un = dead || notBuilt(was, env.S, ops); if (un) return { failed: true, text: un };
  const now = stepState(env.S), status = (env.S.result || {}).status || {}, said = ((env.S.project || {}).features || []).filter((f) => status[f.id] && status[f.id].warning && was.steps.get(f.id) !== now.steps.get(f.id)).map((f) => status[f.id].warning); // what a new or changed step says for itself: it cut nothing, or a size had to be less
  const broke = rows && brokenBy(rows, await failingRows(env)), text = [...new Set(said)].map((x) => `${x}.`).concat(broke || []).join(' '); return text ? { text } : '';
}
/** The rows an edit broke, in one sentence, or '' when it broke none (rows that failed before it are not its doing). */
export function brokenBy(before, after) {
  const was = new Set((before || []).map((x) => x.key)), fresh = (after || []).filter((x) => !was.has(x.key));
  const more = fresh.length - 2, say = fresh.slice(0, more > 1 ? 2 : 3).map((x) => x.text).join('; '); // the rest is on the Check panel
  return fresh.length ? `Fit check: ${say}${more > 1 ? `; and ${more} more under Check` : ''}. Undo, or ask for less.` : '';
}
/** The ops that change the shape of a case without designing it again: no design guard runs after them, so the fit is checked and a broken row is said. */
const RESHAPES = new Set(['set_enclosure_stations', 'add_feature', 'update_feature', 'retype_feature', 'apply_template', 'keep_from', 'set_port', 'set_part_clearance', 'set_part_type', 'add_button', 'add_light_pipe', 'add_text', 'set_param', 'set_body_material']);
export const reshapes = (P, ops) => ((P && P.features) || []).some((f) => f.type === 'enclosure' && !f.suppressed) && !(ops || []).some((o) => o.op === 'design_enclosure') && (ops || []).some((o) => RESHAPES.has(o.op));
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
/** One failing row in plain words. */
export function plainRow(c) {
  const m = /^no interference: (.+)$/.exec(c.label || '');
  if (m) return `this would cut into ${/^(?:board|pcb)$/i.test(m[1]) ? 'the board' : plainPartName(m[1])}${/([\d.]+) mm³/.test(c.detail) ? ` by ${/([\d.]+) mm³/.exec(c.detail)[1]} mm³` : ''}`;
  const w = /^wall around (.+?) >= /.exec(c.label || '');
  if (w) return `the wall around ${plainPartName(w[1])} would be too thin (${c.detail})`;
  const d = String(c.detail || ''), l = c.label || '', names = (list) => { const n = list.map(plainPartName); return n.length > 3 ? `${n.slice(0, 2).join(', ')} and ${n.length - 2} more` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]; };
  if (/^every part that sticks out has an opening/.test(l)) { const back = [...(/behind another part: ([^;]*)/.exec(d) || ['', ''])[1].matchAll(/(.+?) [+-][xyz] behind (.+?)(?:, |$)/g)]; if (back.length) return back.map((q) => `${plainPartName(q[2])} stands in front of ${plainPartName(q[1])}`).join('; '); const shut = [...(/closed: (.*?)(?:; inside the outer face|; rear|$)/.exec(d) || ['', ''])[1].matchAll(/([^;(]+?) \([^)]*\)/g)].map((q) => q[1].trim()); if (shut.length) return `plastic closes the opening for ${names(shut)}`; }
  if (/^connectors close enough to the outside/.test(l)) { const q = [...d.matchAll(/(?:^|; |, and |\. )([\w .()-]+?) is ([\d.]+) mm inside the outer face/g)]; if (q.length) return q.map((x) => `${plainPartName(x[1])} sits ${x[2]} mm inside the case, too deep to plug in`).join('; '); }
  if (/^rear insertion path/.test(l)) return 'the board no longer goes in from the rear';
  if (/^every kept part is inside/i.test(l)) return 'part of the board is outside the case';
  if (/^every body is one solid/i.test(l)) return 'a loose piece of plastic is left over';
  if (/^snap strain/.test(l)) return `the snaps bend further than the plastic takes (${d.replace(/,? ?\(?(?:an estimate)?[^()]*1\.5·t·y\/L²\)?/, '').split(/[;(]/)[0].trim()})`;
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
    commit(r.project); blip(980); const step = stepMark(S);
    const note = (extra, wrong = '') => say(used(plan.say) + (plan.warn ? ' ' + plan.warn : '') + (extra ? ' ' + extra : ''), h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink({ h, S, undo, say }, step)), ...(wrong ? [{ outcome: 'done', wrong }] : []));
    note('Checking the fit…');
    const after = await failingRows(env, true), un = kernelNote(S) || notBuilt(was, S, plan.ops);
    if (un) { say('✕ ' + used(un), h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink({ h, S, undo, say }, step))); blip(150, 0.15); return 'applied'; }
    const quick = (S.result || {}).kernel !== 'occt';
    if (after == null) note('');
    else {
      const broke = brokenBy(before, after);
      if (broke) note(broke, broke);
      else if (after.length && !quick) note(`Fit check: still failing from before this change: ${after.map((x) => x.text).join('; ')}.`);
      else note(quick ? (after.length ? '' : 'The checks pass, by estimate.') : 'Fit check passes.');
    }
    if (plan.run && env.runAnalysis) { S.busy = false; await env.runAnalysis(plan.run); } // "make it cooler": the Heat run that shows the difference
    return 'applied';
  } finally { S.busy = false; }
}
