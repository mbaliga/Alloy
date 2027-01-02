// What happens when a request is sent: by the box, a chip or a button. One way in (send), one place that empties the box, one that says how it went.
//   - The box is emptied only when it still holds the words that were sent, and only when something came of them: a request typed meanwhile, or one that was refused, stays to be changed.
//   - A chip sends its own words and never touches the box.
//   - A reply carries its outcome (done, answer, refused, failed), so the card never guesses it from the words.
//   - An empty project that is asked for the built-in board gets that board, with a model or without, with a connection or without.
// E is what the page gives: see main.js createAsk(). Every function of E is called late, so the page can make its parts in any order.
import { askModel, awayPlan, awayNote, AWAY_TAG } from './model-ask.js';
import { localPlan, takeMade } from './local-prompt.js';
import { nothingYet, namesStarter, leavesExample, asksNew, ASIDE } from './start-words.js';
import { starterProject, isExample } from './starter.js';
import { readSentence } from './direct-words.js';
import { isUndoText, isRedoText, aboutStep, componentFor, plainLabel, plateAsked, stepsNear, spotAsk } from './local-focus.js';
import { whichStep, stepLabel } from './named-step.js';
import { itOrWhole, whichOne } from './it-or-whole.js';
import { runFocusPrompt, pointedWould, failingRows, landed, stepState, afterEdit, reshapes } from './focus-run.js';
import { gateText } from './change-gate.js';
import { stepMark, isLast, undoLink } from './undo-link.js';
import { focusForAI, focusFromSelection, selectionKey } from './ask-focus.js';
import { asksEnclosure, stepModelImport, assemblyId } from './import-review.js';
import { applyOps, emptyProject, usesOcct, bodyLocked } from '../../packages/core/src/model.js';
import { plainReply } from './plain-reply.js';
import { printAnswer } from '../../packages/core/src/print-orient.js';
import { kernelNote } from '../../packages/core/src/offline-msg.js';
import { depthText } from '../../packages/core/src/connector-depth.js';
import { shutNote } from '../../packages/core/src/clamshell-design.js';

const r2 = (v) => String(+v.toFixed(2)), r3 = (v) => +(+v).toFixed(3);
const QUIET = / ?\(Read by rules: no AI model was used\.\)/;

/** How a plan came out: 'done' when it changes or runs something, 'answer' to a question or a request to leave things, else 'refused'. */
export function outcomeOf(lp, text = '') {
  if ((lp.ops || []).length || lp.run || lp.start) return 'done';
  if (lp.answer) return 'answer';
  if (lp.refused || lp.understood === false) return 'refused';
  return /^(?:Nothing to change\b|Nothing changed, as you asked)/.test(lp.say || '') || text && readSentence(text).question ? 'answer' : 'refused';
}

/** A request that wants words, not a change. */
const ASKS = /\?\s*$|^\s*(?:hi|hello|hey|thanks?|explain|describe|compare|list|show|suggest|summar\w+|why|review)\b/i;
const PLACED = /^(?:hole|rect_hole|slot_hole|slot|standoff|text|box)$/; // things that sit on a body. A mirror or a turn is done to the whole body, which stays "it"
const SHUT_OR_OPEN = /^\s*(?:please |now |then |and |no,? )*(?:(close|seal|cover|shut|block|fill)|re-?open|open|uncover|unblock|restore|bring back)(?: (?:it|this|that|the (?:opening|hole)))?(?: (?:up|again|back|off|in))*(?: please)?\s*[.!]*$/i; // said right after a change to one opening
/** What a change made or changed, when that is one thing: a step, or the opening of one part. "It" in the next request is that thing. null for the whole design. */
export function madeBy(was, now, ops) {
  const had = new Map(((was || {}).features || []).map((f) => [f.id, JSON.stringify(f)])), step = (f) => ({ kind: 'feature', id: f.id, name: f.name || f.type, body: f.body }), list = ops || [];
  if (!list.length || list.some((o) => !/^(?:add_feature|add_text|update_feature|retype_feature|set_port|remove_feature)$/.test(o.op)) || list.every((o) => o.op === 'remove_feature')) return null; // a hole that takes the place of the one before is a hole that was made
  const ports = [...new Set(list.filter((o) => o.op === 'set_port').map((o) => o.part))]; if (ports.length) {
    const c = ports.length === 1 && list.every((o) => o.op === 'set_port') && ((now.pcb || {}).components || []).find((x) => x.name === ports[0]); return c && c.source && typeof c.part === 'number' ? { kind: 'part', asset: c.source, i: c.part, name: now.assets[c.source].parts[c.part].name, opening: true } : null;
  }
  const touched = now.features.filter((f) => PLACED.test(f.type) && had.get(f.id) !== JSON.stringify(f) && (!had.has(f.id) || list.some((o) => o.id === f.id))); return touched.length === 1 && !(touched[0].auto || touched[0].row) ? step(touched[0]) : null;
}
const EXAMPLE = /\b(?:the|this) (?:example|pi)\b/i; // said while the talk is about a thing of one's own: the example after all
const ANOTHER = /^\s*(?:(?:please|now|then|and)\s+)*(?:(?:add|make|put|cut|drill|place)\s+)?(?:another|one more|a second|(?:two|three|four|\d+) more)\s+(holes?|slots?|boss(?:es)?|posts?)(?:\s+(?:here|there))?\s*[.!]*$/i;
export function createAsk(E) {
  const { S, $, h, say, UNDO } = E, frame = E.frame || (() => new Promise((go) => { const t = setTimeout(go, 120); requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); go(); }, 0)); })); // the timer: a page in the background draws no frames
  const tagAway = (away) => (away ? h('span', { class: 'tag', title: awayNote(away) }, AWAY_TAG) : null);
  /** The box is emptied when it still holds what was sent. */
  const emptied = (sent) => () => { const inp = $('#ask'); if (sent == null || inp.value.trim() !== sent) return; inp.value = ''; E.sync(); };
  /** Why a request failed, and whether it left anything behind. */
  const failed = (e, was) => { const t = plainReply(String(e.message || e)); return `✕ ${/^That did not work\.?$/.test(t) ? `That did not work. ${S.project === was ? 'Nothing was changed.' : 'Undo takes it back.'}` : t}`; };
  /** The ways to begin, as chips: each one does it. */
  const wayChips = (ways) => h('div', { class: 'chips' }, ways.map((w) => h('button', { class: 'chip', type: 'button', 'data-act': `start-${w.act}`, onclick: () => (w.text ? send(w.text) : E.ways[w.act]()) }, w.label)));

  /** Remembers what the last change made, while nothing else was changed or pointed at since. */
  const made = (was, ops) => { const it = madeBy(was, S.project, ops); S.it = it ? { ...it, mark: stepMark(S), at: S.focus } : null; };
  /**
   * What a request about one thing is about, as a focus and the words to read against it: the step it names, by its kind, shape, size, side or words (src/named-step.js), or what the last change made, when it says "it"
   * and names nothing else ("make it 15 mm wide", "remove it"). { whole } when the words are about things of the whole design, { ask } when several steps fit, { no } when none does; null when it is about neither.
   */
  function meant(prompt, on = '') {
    const P = S.project, it = S.it && isLast(S, S.it.mark) ? S.it : null, last = it && S.focus === it.at ? it : null, step = (ids, text) => { const l = ids.map((id) => P.features.find((f) => f.id === id)).filter(Boolean); return l.length ? { f: { kind: 'feature', id: l[0].id, name: l[0].name || l[0].type, body: l[0].body, ...(l.length > 1 ? { more: l.slice(1).map((f) => f.id), label: `${l.length} steps` } : {}) }, text, sure: true } : null; };
    const w = whichStep(prompt, P, { last: last && last.kind === 'feature' ? last.id : null, opening: !!(last && last.opening), near: stepsNear(P, S.focus), pointed: S.focus ? S.focus.kind : '', about: aboutStep }); if (w) return on && w.ask ? step([on], w.text) : w.ids ? step(w.ids, w.text) : w;
    if (!last) return null; const { mark, at, opening, ...f } = last, hole = opening && SHUT_OR_OPEN.exec(prompt);
    if (hole) return componentFor(P, f) ? { f, text: hole[1] ? 'close the opening' : 'restore the opening', sure: true } : null; if (!aboutStep(prompt)) return null;
    if (f.kind === 'feature') return P.features.some((x) => x.id === f.id) ? { f, text: prompt } : null;
    return componentFor(P, f) ? { f, text: /\b(?:it|this|that)\b/i.test(prompt) ? prompt.replace(/\b(?:it|this|that)\b/i, 'the opening') : `${prompt} the opening` } : null;
  }
  /** "Add another hole": one of the size of the last. At a new spot the words say that size; with nothing pointed at since, the next place is asked for. { text } | { no } | null. */
  function another(prompt) {
    const m = ANOTHER.exec(prompt), last = m && S.it && isLast(S, S.it.mark); if (!last) return null; const boss = /boss|post/i.test(m[1]), x = S.project.features.filter((f) => (boss ? f.type === 'standoff' && f.id === S.it.id : /^(?:hole|rect_hole|slot_hole)$/.test(f.type))).at(-1); if (!x) return null;
    return S.focus !== S.it.at && S.focus && S.focus.kind === 'point' ? { text: `add ${spotAsk(x)}` } : { no: `Tap the place for the next one, then say "add ${spotAsk(x)}".` };
  }

  /** Apply a plan the rules made (or a chip made) as typed ops, say what was done, check the design on the exact scorecard, then run the analysis it asked for. */
  async function runLocalPlan(lp, { before, away = '', text = '', done = () => {} } = {}) { // away: why the model did not answer, when the rules stood in for it
    const was = S.project, held = S.busy; S.busy = true; // from the reading to the change nothing else is sent
    try {
      const base = lp.start ? E.keepUnits(lp.start) : S.project, outcome = outcomeOf(lp, text);
      const env = { S, rebuildDone: E.rebuildDone }, check = reshapes(base, lp.ops), rows = lp.start ? (lp.ops.some((o) => o.op === 'design_enclosure') || !(base.features || []).length ? null : []) : check ? await failingRows(env) : null, steps = stepState(S); // a case made taller or wider, or given a hole: no design guard follows, so the fit is compared with what it was
      const r = lp.ops.length ? takeMade(base, lp.ops) || applyOps(base, lp.ops, { actor: 'user' }) : lp.start ? { project: base, log: [] } : null;
      if (lp.start) { E.forget(); S.start = !!lp.blank; } // blank: a new project, with the start card
      if (r) { S.fitted = false; S.solo = null; E.commit(r.project); E.blip(980); } S.busy = held; const step = stepMark(S); // the step the Undo of these replies is for
      if (r) made(base, lp.ops);
      if (outcome !== 'refused') done();
      const designed = lp.ops.some((o) => o.op === 'design_enclosure');
      const log = r ? r.log.filter((l) => !(designed && /^! the enclosure was designed with the old roles/.test(l))) : []; // a role changed and the design ran again in the same step: it is not out of date
      const reply = (words, how = outcome, wrong = '') => say(words, h('div', { class: 'log' }, log.map((l) => h('code', {}, l.replace(/^~ /, ''))), log.length || lp.start ? undoLink(UNDO, step) : null, tagAway(away), lp.choices ? wayChips(lp.choices) : null, designed && !lp.run ? E.nextStrip() : null), { outcome: how, own: !!lp.choices, wrong });
      const shut = designed && r ? shutNote(base, r.project) : ''; if (shut) lp = { ...lp, say: lp.say.replace(/( \(Read by rules: no AI model was used\.\))?$/, (m) => ` ${shut}${m}`) };
      reply(lp.say); if (away) E.addNote(awayNote(away)); const card = () => E.card(), mine = card() ? card().id() : 0;
      if (lp.note) E.addNote(lp.note);
      if (designed) { await E.designGuard({ before, lead: lp.lead }); missed(steps, lp.ops, r.log, lp.say, step); }
      else if (r) { // with or without a case, on either kernel: a step that did not build is never reported as done
        const v = await afterEdit(env, { was: steps, rows, ops: lp.ops, log: r.log, said: lp.say }), mended = v && /too deep to plug in/.test(v.text) ? lp.say.replace(/(^|[.!?]\s+)(?:(?![.!?]\s).)*, too deep to plug in\b(?:(?![.!?]\s).)*[.!?](?=\s|$)/, '$1') : lp.say;
        const mend = v && v.failed && !lp.choices && / needs [\d.]+ mm: say "([^"]+)"/.exec(v.text); if (mend) lp = { ...lp, choices: [{ act: 'mend', label: mend[1][0].toUpperCase() + mend[1].slice(1), text: mend[1] }] }; // the sentence that makes it build, on a button
        if (v && (!card() || card().id() === mine)) reply(v.failed ? '✕ ' + v.text : [mended, v.moved, v.text, v.still].filter(Boolean).join(' '), v.failed ? 'failed' : 'done', v.failed ? '' : v.text); if (v.failed) return;
      }
      const kf = designed ? kernelNote(S) : null; // designGuard has waited for the build: if the kernel failed, say so (the ops stay undoable)
      if (kf) { say('✕ ' + kf, h('div', { class: 'log' }, undoLink(UNDO, step))); return; }
      if (lp.run) { await E.rebuildDone(); await E.openAnalysis(lp.run, { run: true }); }
    } catch (e) { S.busy = held; say(failed(e, was)); }
  }

  /** After a design: what it took away that nobody asked to lose, and what went along with it, on the reply that stands, unless another change came since. */
  function missed(was, ops, log, said, step, ai = false) {
    if (!was.stock || S.undo.length !== step.n) return; const g = gateText(was.stock, S, { ops, log, said, ai }), c = E.card(); if (g.moved) E.addNote(g.moved);
    if (g.lost) { if (c && c.miss) c.miss(g.lost, c.id()); else E.addNote(g.lost); }
  }

  /** Reads a request with the rules. It can take a moment on a phone, so the card says so and the page draws it first; nothing else is sent meanwhile. */
  async function readByRules(prompt, away) {
    const was = S.busy; S.busy = true;
    try { say('Working…'); await frame(); return (away ? awayPlan : localPlan)(prompt, S.project, { bodies: E.usedBodies() }); } finally { S.busy = was; }
  }

  /**
   * A request read by rules (no model is set up, a chip of the pointer asked, or the model is away): about what is pointed at first (src/local-focus.js), then about the whole case
   * (src/local-prompt.js). The words become the same typed ops a model would give. True when it was answered. `chip`: only what is pointed at is tried, the rest is the model's.
   */
  async function rulesTurn(prompt, { convNote = '', chip = false, away = '', done = () => {}, as = '' } = {}) { // as: 'it', 'whole' or the id of a step, once the person has said which
    const more = another(prompt); if (more && more.text) prompt = more.text; let it = more && more.no ? more : meant(prompt, as); if (it && it.whole && S.focusChip) it = null; /* a chip of the pointer is about what is pointed at */ const one = it; if (it && !it.f) it = null;
    if (one && one.no) { say(`Nothing changed. ${one.no}`, tagAway(away) || undefined, { outcome: 'refused' }); return true; }
    if (one && one.ask) { // two of the same size on the same side have one name: those are tapped
      const names = one.steps.map((f) => stepLabel(S.project, f)), own = one.steps.filter((f, i) => names.filter((n) => n === names[i]).length === 1).slice(0, 6);
      say(`${one.ask} ${own.length ? 'Choose, or tap' : 'Tap'} the place and say it again.`, h('div', { class: 'chips' }, own.map((f) => h('button', { class: 'chip', type: 'button', 'data-act': 'which-step', onclick: () => rulesTurn(prompt, { convNote, away, done, as: f.id }) }, stepLabel(S.project, f))), tagAway(away)), { outcome: 'refused', own: true }); return true;
    }
    const r = it && !it.sure && itOrWhole(prompt, S.project, it.f, E.usedBodies()), means = one && one.whole ? 'whole' : r ? as || r.means : ''; if (means === 'whole') it = null;
    if (means === 'ask') { say(whichOne(r), h('div', { class: 'chips' }, [['it', r.thing], ['whole', r.whole]].map(([k, name]) => h('button', { class: 'chip', type: 'button', 'data-act': `size-${k}`, onclick: () => rulesTurn(prompt, { convNote, away, done, as: k }) }, name[0].toUpperCase() + name.slice(1))), tagAway(away)), { outcome: 'refused', own: true }); return true; }
    const how = printAnswer(prompt, S.project, (S.result || {}).bodies); if (how && !chip) { say(how, tagAway(away) || undefined, { outcome: 'answer' }); done(); return true; }
    const plate = !it && plateAsked(prompt, S.project, S.focus), before = S.focus, back = () => { if (it && S.focus === it.f) S.focus = before; }; if (it) S.focus = it.f; // "it" is what the last change made
    let pointed = S.focus ? plainLabel(S.project, S.focus) : '';
    if (S.focus && means !== 'whole' && !plate) { // typed ops, never a silent redesign
      S.focusChip = false; const was = S.project, told = (text, ...rest) => { say(text, ...rest); if (away) E.addNote(awayNote(away)); };
      const fr = await runFocusPrompt({ S, commit: E.commit, rebuildDone: E.rebuildDone, say: told, undo: E.undo, blip: E.blip, h, setFocus: (f) => E.focus().set(f), pick: E.startPick, send: (t) => { S.focusChip = true; send(t); }, collapse: () => { const c = $('#pclose'); if (c) c.click(); }, runAnalysis: async (k) => { await E.rebuildDone(); await E.openAnalysis(k, { run: true }); }, landed: (ops) => { back(); made(was, ops); } }, it ? it.text : prompt);
      back(); if (fr) { if (fr === 'applied') done(); return true; }
    }
    if (chip) return false; pointed = S.focus ? plainLabel(S.project, S.focus) : '';
    const lp = await readByRules(plate || prompt, away);
    if (convNote) { lp.say = convNote + ' ' + lp.say; lp.lead = convNote; }
    if (!lp.understood) {
      const point = !S.focus && pointedWould(prompt, S.project, E.usedBodies()); // it would be done at a spot or a part, and nothing is pointed at yet
      say(point ? `"${prompt}" is about one place. Tap it in the view first, then say it again.` : lp.say, h('div', { class: 'chips' }, tagAway(away), lp.choices && !point ? wayChips(lp.choices) : null, point ? h('button', { class: 'chip', type: 'button', 'data-act': 'point', onclick: E.startPick }, 'Point at a part') : null), { outcome: 'refused', own: point || !!lp.choices });
      if (away) E.addNote(awayNote(away)); return true;
    }
    if (S.focus && outcomeOf(lp, prompt) !== 'answer') { lp.say += ` (Read as a whole-case request, not about ${pointed}: the pointer was cleared.)`; E.focus().set(null); } // a leftover focus never reaches the next whole-case request
    await runLocalPlan(lp, { away, text: prompt, done });
    return true;
  }

  /** While a request is with the model, Send is Stop. */
  function thinking(ac) {
    S.busy = !!ac; S.asking = ac || null; document.body.classList.toggle('thinking', !!ac);
    const b = $('#send'); E.setIcon(b, ac ? 'stop' : 'arrow-up', 18); E.setTip(b, ac ? 'Stop' : 'Send'); E.sync();
  }

  /** Sends a request: `given` by a chip, else what is in the box. */
  async function send(given = null) {
    const typed = typeof given !== 'string', prompt = (typed ? $('#ask').value : given).trim(), done = emptied(typed ? prompt : null);
    if (!prompt) return;
    if (matchMedia('(max-width:899px)').matches && $('#left').classList.contains('show') && E.pageOf(S.pane) === 'design') E.showSheet('none'); // a phone: sending steps the sheet aside
    if (S.busy) { const kept = typed ? ' Your text is kept:' : ''; say(`Still working on your last request.${S.asking ? `${kept} press Stop to end that one, or wait.`.replace(/^ press/, ' Press') : `${kept} ${typed ? 'send it again' : 'Try again'} in a moment.`}`); return; } // never a silent nothing
    if (isRedoText(prompt)) { done(); if (!S.redo.length) say('Nothing to redo. To design the case again, say "redesign".'); else { E.redo(); say('Redid the change.'); } return; }
    if (isUndoText(prompt)) { done(); if (!S.undo.length) say('Nothing to undo yet: no change has been made in this session.'); else { E.undo(); say('Undid the last change.'); } return; }
    if (asksEnclosure(prompt) && stepModelImport(S.project) && !assemblyId(S.project)) { // a STEP model imported as a model: read it as an assembly first, then design around it
      S.busy = true; // set before the read starts: a second Send while the file is being read gets "Still working", not a second read
      try { if (E.focus()) E.focus().set(null); await E.modelAsAssembly(); S.focusSelKey = selectionKey(S); } catch (e) { say('✕ Could not read the model as an assembly: ' + String(e.message || e)); return; } finally { S.busy = false; }
    }
    // a part or body selected since the focus was last set is what "this" means: adopt it (a stale selection that was already used or cleared is not brought back)
    if (E.focus() && selectionKey(S) && selectionKey(S) !== S.focusSelKey) { const sf = focusFromSelection(S); if (sf) E.focus().set(sf); else S.focusSelKey = selectionKey(S); }
    const convNote = S.convertNote || ''; S.convertNote = '';
    if (E.noModel() || S.focus && S.focusChip) { const answered = await rulesTurn(prompt, { convNote, chip: !E.noModel(), done }); if (answered || E.noModel()) return; }
    if (nothingYet(S.project) && namesStarter(prompt)) { // the board that comes with Forge needs no model and no connection; a wish the rules do not know goes to the model with the board in place
      const lp = await readByRules(prompt, ''); if (lp.start && !/Not used:|Not done:/.test(lp.say)) { await runLocalPlan({ ...lp, say: lp.say.replace(QUIET, '') }, { text: prompt, done }); return; }
      E.forget(); S.start = false; E.commit(E.keepUnits(starterProject()));
    }
    if (asksNew(prompt)) { await rulesTurn(prompt, { done }); return; } // an empty page needs no model
    await modelTurn(prompt, { convNote, done, aside: leavesExample(prompt, S.project) || !!S.aside && isExample(S.project) && S.chat.length > 0 && !namesStarter(prompt) && !EXAMPLE.test(prompt) });
  }

  /** aside: the untouched example is open and the request is about something else, so the model starts from an empty project. It is one step with what the model makes, and the example comes back when it makes nothing. */
  async function modelTurn(prompt, { convNote, done, aside = false }) {
    if (aside) { S.busy = true; const talk = S.aside ? S.chat : []; E.forget(); S.chat = talk; S.start = false; E.commit(E.keepUnits(emptyProject())); await E.rebuildDone(); }
    const back = () => { if (aside) { aside = false; const talk = S.chat; E.undo(); S.chat = talk; S.aside = talk.length > 0; } }; // the example comes back, and what was said of the other thing stays: the model may have asked something
    const ac = new AbortController(); thinking(ac); say('Thinking…');
    const pre = Object.entries(S.result?.status || {}).filter(([, v]) => v.ok === false).map(([k]) => k), f = E.selFeature();
    const box = (b) => ({ name: b.name, size_mm: b.bbox.max.map((v, i) => r3(v - b.bbox.min[i])), min: b.bbox.min.map(r3), max: b.bbox.max.map(r3) });
    const summary = {
      bodies: (S.result?.bodies || []).map((b) => ({ ...box(b), volume_mm3: Math.round(b.volume), locked: bodyLocked(S.project, b.name) || undefined })),
      refs: E.realRefs(S.result).filter((b) => b.bbox).map(box), // reference bodies: what an enclosure must contain
      errors: Object.entries(S.result?.status || {}).filter(([, v]) => v.ok === false).map(([k, v]) => ({ feature: S.project.features.find((x) => x.id === k)?.name, error: v.error })),
      param_values: S.result?.params,
    };
    try {
      let base = S.project;
      const ans = await (E.askModel || askModel)({
        signal: ac.signal, cfg: S.cfg, history: S.chat, prompt, project: S.project, summary,
        selection: { focus: focusForAI(S.focus, S.project), selected_feature: f ? f.id : null, selected_body: S.selBody, picked: S.pick ? { point: S.pick.point.map(r2), normal_axis: E.axisOf(S.pick.normal), body: S.pick.body } : null },
        tools: E.agentTools(),
        afterApply: (r) => {
          base = S.project; // what these ops were applied to
          if (usesOcct(r.project)) return r; // the B-rep build is async in a worker; the result is checked after it is applied
          const res = E.buildNow(r.project), newBad = Object.entries(res.status).filter(([k, v]) => v.ok === false && !pre.includes(k)), msg = newBad.map(([k, v]) => `"${r.project.features.find((x) => x.id === k)?.name}": ${v.error}`).join('; ');
          res.dispose();
          if (newBad.length) throw new Error('Build errors after applying: ' + msg);
          return r;
        },
      });
      thinking(null);
      if (ans.stopped) { back(); say('Stopped. Nothing was changed.', null, { outcome: 'answer' }); return; }
      if (ans.away) { back(); S.busy = true; try { await rulesTurn(prompt, { convNote, away: ans.why, done }); } finally { S.busy = false; } return; }
      if (!ans.out) { back(); E.blip(150, 0.15); const lp = awayPlan(prompt, S.project, { bodies: E.usedBodies() }); say('✕ ' + ans.why, lp.understood && !lp.refused ? h('div', { class: 'chips' }, h('button', { class: 'chip', type: 'button', 'data-act': 'rules', title: 'Read it without the AI', onclick: () => rulesTurn(prompt, { convNote, away: ans.why, done }) }, 'Use rules instead')) : undefined); return; }
      const out = ans.out; S.busy = true;
      S.chat.push({ role: 'user', content: 'REQUEST: ' + prompt }, { role: 'assistant', content: out.assistantText });
      S.chat = S.chat.slice(-8);
      const env = { S, rebuildDone: E.rebuildDone }, check = out.res.log.length > 0 && reshapes(S.project, out.plan.ops), was = check ? await failingRows(env) : null, steps = stepState(S);
      if (out.res.log.length) { out.res = landed(S.project, base, out.res, out.plan.ops, 'ai'); E.commit(out.res.project, aside ? { quiet: true } : undefined); E.blip(980); if (aside) { aside = false; convNote = [convNote, ASIDE].filter(Boolean).join(' '); } } else back(); const step = stepMark(S);
      const undoBtn = out.res.log.length ? undoLink(UNDO, step) : null, log = () => out.res.log.map((l) => h('code', {}, l));
      const want = ['thermal', 'airflow', 'structural'].includes(out.plan.run) ? out.plan.run : null;
      const bad = out.res.log.length ? await E.containmentVerdict() : null; // bodies made around the device must contain it: say so instead of "Designed…"
      const guarded = out.res.log.some((l) => /enclosure/.test(l)) && Object.values(S.project.assets || {}).some((a) => a && a.kind === 'assembly'), v = !bad && !guarded && out.res.log.length ? await afterEdit(env, { was: steps, rows: was, ops: out.plan.ops, log: out.res.log, said: out.plan.explanation || '', ai: true }) : '';
      const depth = [out.res.log.length ? depthText(base, out.res.project) : '', guarded && !bad ? shutNote(base, out.res.project) : ''].filter(Boolean).join(' '), lead = convNote ? convNote + ' ' : '';
      if (bad) say(lead + bad, h('div', { class: 'log' }, log(), undoBtn));
      else if (v.failed) say(lead + '✕ ' + v.text, h('div', { class: 'log' }, log(), undoBtn));
      else say(lead + (out.plan.explanation || 'Done.') + (depth ? ' ' + depth : '') + (!out.res.log.length && !want && !ASKS.test(prompt) && !readSentence(prompt).question ? ' Nothing in the design was changed.' : '') + (want ? ` Running ${want === 'thermal' ? 'the heat' : want} analysis…` : ''), h('div', { class: 'log' }, log(), undoBtn, out.res.log.some((l) => /enclosure/.test(l)) ? E.nextStrip() : null), { outcome: out.res.log.length || want ? 'done' : 'answer' });
      done();
      if (bad || v.failed) return;
      if (guarded) { await E.designGuard({ lead: convNote }); missed(steps, out.plan.ops, out.res.log, out.plan.explanation || '', step, true); } else if (v) { const c = E.card(); if (v.moved) E.addNote(v.moved, null, c ? c.id() : 0); if (v.text) { if (c && c.miss) c.miss(v.text, c.id()); else E.addNote(v.text, null, 0); } }
      const kf = guarded ? kernelNote(S) : null; // the kernel could not build it: say so, the ops stay undoable
      if (kf) say('✕ ' + kf, h('div', { class: 'log' }, undoLink(UNDO, step)));
      else if (want) { await E.rebuildDone(); await E.openAnalysis(want, { run: true }); }
    } catch (e) { back(); say('✕ ' + String(e.message || e)); E.blip(150, 0.15); }
    finally { thinking(null); }
  }
  return { send, rulesTurn, runLocalPlan };
}
