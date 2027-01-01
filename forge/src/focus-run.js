// Runs a request about the focus (src/local-focus.js) end to end: plan, apply the typed ops (validated, lock-checked, undoable), rebuild,
// then run the exact scorecard and say plainly if the edit broke a row. Never a false success: an edit that changes nothing says so.
import { stepMark, undoLink } from './undo-link.js';
import { applyOps } from '../../packages/core/src/model.js';
import { advises } from '../../packages/core/src/labels.js';
import { planFocus, plainLabel } from './local-focus.js';
import { kernelNote } from '../../packages/core/src/offline-msg.js';

/** The failing rows of the exact scorecard, or null when it cannot run (mesh kernel, or the check threw). */
export async function failingRows(env, rebuild) {
  try {
    if (rebuild) await env.rebuildDone(); const R = env.S.result; // before the edit the build in hand is the current one: no rebuild for it
    if (!R || R.kernel !== 'occt' || typeof R.check !== 'function') return null;
    const res = await R.check({});
    return res.checks.filter((c) => !c.pass && !advises(c)).map((c) => ({ key: c.label, text: plainRow(c) }));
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
  return fresh.length ? `Fit check: ${fresh.map((x) => x.text).join('; ')}. Undo, or ask for less.` : '';
}
/** The ops that change the shape of a case without designing it again: no design guard runs after them, so the fit is checked and a broken row is said. */
const RESHAPES = new Set(['set_enclosure_stations', 'add_feature', 'update_feature', 'retype_feature', 'apply_template', 'keep_from', 'set_port', 'set_part_clearance', 'set_part_type', 'add_button', 'add_light_pipe', 'add_text', 'set_param']);
export const reshapes = (P, ops) => ((P && P.features) || []).some((f) => f.type === 'enclosure' && !f.suppressed) && !(ops || []).some((o) => o.op === 'design_enclosure') && (ops || []).some((o) => RESHAPES.has(o.op));
/** One failing row in plain words. */
export function plainRow(c) {
  const m = /^no interference: (.+)$/.exec(c.label || '');
  if (m) return `this would cut into ${m[1]} (${c.detail})`;
  const w = /^wall around (.+?) >= /.exec(c.label || '');
  if (w) return `the wall around ${w[1]} would be too thin (${c.detail})`;
  return `${c.label}: ${c.detail}`;
}

/**
 * env = { S, commit, rebuildDone, say, undo, blip, h }.
 * Returns false when the request is not about the focus (the caller goes on to the global planner), 'applied' when the project changed,
 * or 'said' when the answer was only words (help, or "Nothing changed: ...").
 */
export async function runFocusPrompt(env, prompt) {
  const { S, commit, say, undo, blip, h } = env;
  const read = () => planFocus(prompt, S.focus, S.project, { bodies: ((S.result && S.result.bodies) || []).map((b) => ({ name: b.name, bbox: b.bbox })) });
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
      S.focusChip = true; const a = document.querySelector('#ask'); a.value = c.text; a.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#send').click();
    } }, c.label)));
    say(used(plan.say), chips || undefined); blip(200, 0.08);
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
    const note = (extra) => say(used(plan.say) + (plan.warn ? ' ' + plan.warn : '') + (extra ? ' ' + extra : ''), h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink({ h, S, undo, say }, step)));
    note('Checking the fit…');
    const after = await failingRows(env, true), un = kernelNote(S) || notBuilt(was, S, plan.ops);
    if (un) { say('✕ ' + used(un), h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink({ h, S, undo, say }, step))); blip(150, 0.15); return 'applied'; }
    if (after == null) note('(The exact fit check needs exact curves.)');
    else {
      const broke = brokenBy(before, after);
      if (broke) note(broke);
      else if (after.length) note(`Fit check: still failing from before this change: ${after.map((x) => x.text).join('; ')}.`);
      else note('Fit check passes.');
    }
    if (plan.run && env.runAnalysis) { S.busy = false; await env.runAnalysis(plan.run); } // "make it cooler": the Heat run that shows the difference
    return 'applied';
  } finally { S.busy = false; }
}
