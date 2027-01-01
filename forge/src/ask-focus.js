// The prompt's focus: which body, step or imported part a request is about. The prompt panel (sparkle) offers two ways to set it:
// Select (what is selected now) and Pick (click a part in the view). The focus is sent to the model with the request and the model is
// told to change only that. It is guidance for the model, not a lock: every change is still a typed, validated, undoable op, and
// locks are still enforced in the ops layer.
//
//   S.focus = null | { kind: 'body', name } | { kind: 'feature', id, name, body } | { kind: 'part', asset, i, name, tag, label }
//                  | { kind: 'point', body, point: [x,y,z], normal: [nx,ny,nz], face: '+y', label }   a spot on a body (document coordinates)
// Without a model the focus is read by src/local-focus.js (one-tap chips under the focus chip run its actions); with a model it is sent along.
import { plainLabel, focusActions, faceWord, componentFor, partFocusOfComp } from './local-focus.js';
import { openingsOf, nearestOpening, openingFacts } from './focus-open.js';

/** Describe a focus for a chip and for the model. */
export function focusLabel(f) {
  if (!f) return '';
  if (f.label) return f.label; // a part or a point: in plain words ("USB data connector", "Shell, top face")
  if (f.kind === 'body') return `body ${f.name}`;
  if (f.kind === 'feature') return `step ${f.name}`;
  if (f.kind === 'part') return `part ${f.name}`;
  return '';
}
/**
 * What the model sees: names, ids and numbers, never a mesh. With the project, a part also carries its opening (direction, box, pad, shift,
 * closed or not, extra room) and a spot on the case carries the nearest opening and how far it is, so the model need not find them itself.
 */
export function focusForAI(f, project) {
  if (!f) return null;
  if (f.kind === 'body') return { body: f.name };
  if (f.kind === 'feature') return { feature: f.id, name: f.name, body: f.body };
  if (f.kind === 'part') {
    const out = { assembly_part: f.name, index: f.i, tag: f.tag || undefined }, c = project && componentFor(project, f);
    if (c) {
      const o = openingsOf(project).find((x) => x.name === c.name);
      if (o) out.opening = openingFacts(o);
      const extra = Number((project.pcb.partClearance || {})[c.name]) || 0; if (extra) out.extra_clearance_mm = extra;
    }
    return out;
  }
  if (f.kind === 'point') {
    const out = { body: f.body, point: f.point, normal_axis: f.face, face: faceWord(f.face, project) }, o = project && nearestOpening(project, f.point, f.face, 15);
    if (o) out.nearest_opening = { ...openingFacts(o), distance_mm: o.dist };
    return out;
  }
  return null;
}
/** A key for what is selected now (a part, a step or a body), or '' when nothing is: to tell a selection made since the focus was set from one already used. */
export function selectionKey(S) {
  if (S.asmSel) return `part:${S.asmSel.id}:${S.asmSel.i}`;
  if (S.sel) return `step:${S.sel}`;
  if (S.selBody) return `body:${S.selBody}`;
  return '';
}
/** The focus implied by the current selection, or null. */
export function focusFromSelection(S) {
  const P = S.project;
  if (S.asmSel) { const a = P.assets[S.asmSel.id], p = a && a.parts[S.asmSel.i]; if (p) return partFocus(P, S.asmSel.id, S.asmSel.i, p); }
  if (S.sel) { const f = P.features.find((x) => x.id === S.sel); if (f) return { kind: 'feature', id: f.id, name: f.name || f.type, body: f.body }; }
  if (S.selBody) return { kind: 'body', name: S.selBody };
  return null;
}
/** The focus of a click in the view (a hit from view.pickAt / onPick). */
export function focusFromHit(S, hit) {
  if (!hit) return null;
  if (hit.opening) { // a click on (or through) a connector opening of the case: the connector behind it
    const comp = ((S.project.pcb && S.project.pcb.components) || []).find((c) => c.name === hit.opening), pf = comp && partFocusOfComp(S.project, comp);
    if (pf) return pf;
  }
  if (hit.asm) { const a = S.project.assets[hit.asm], p = a && a.parts[hit.part]; return p ? partFocus(S.project, hit.asm, hit.part, p) : null; }
  if (!hit.body) return null;
  if (!Array.isArray(hit.point) || !Array.isArray(hit.normal)) return { kind: 'body', name: hit.body };
  const n = hit.normal.map(Math.abs), k = n.indexOf(Math.max(...n)), face = (hit.normal[k] >= 0 ? '+' : '-') + 'xyz'[k];
  const f = { kind: 'point', body: hit.body, point: hit.point.map((v) => Math.round(v * 100) / 100), normal: hit.normal.map((v) => Math.round(v * 1000) / 1000), face };
  f.label = plainLabel(S.project, f); return f;
}
function partFocus(P, asset, i, p) { const f = { kind: 'part', asset, i, name: p.name, tag: p.tag }; f.label = plainLabel(P, f); return f; }

export function mountAskFocus({ S, $, say, blip, run, mark, fold }) {
  const chip = $('#pf-chip'), name = $('#pf-name'), hint = $('#pf-hint'), pick = $('#pf-pick');
  function render() {
    const bar = $('#promptbar'); if (bar) bar.classList.toggle('hasfocus', !!S.focus); // a focus stays visible (chip and x) when the panel is folded, so a leftover one is never invisible
    chip.hidden = !S.focus; name.textContent = focusLabel(S.focus); name.title = focusLabel(S.focus);
    hint.hidden = !S.focusPick; const how = $('#pf-how'); if (how) how.hidden = !!S.focus || !!S.focusPick; pick.setAttribute('aria-pressed', String(!!S.focusPick));
    document.body.classList.toggle('focuspick', !!S.focusPick); document.body.classList.toggle('hasfocus', !!S.focus); // no-key note and the card step aside; the one-tap row shows above the bar
    const ask = $('#ask'); if (ask) ask.placeholder = S.focus ? `Ask about ${focusLabel(S.focus)}…` : (ask.dataset.base || ask.placeholder);
    renderActs();
  }
  const acts = $('#pf-acts');
  /** The one-tap actions for the focus, under the chip: tapping one runs it as if typed (no model needed). */
  function renderActs() {
    if (!acts) return;
    const list = focusActions(S.focus, S.project, { bodies: (S.result && S.result.bodies) || [] });
    acts.textContent = ''; acts.hidden = !list.length;
    for (const a of list) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pact'; b.textContent = a.label.charAt(0).toUpperCase() + a.label.slice(1); b.dataset.say = a.text; b.title = `Sends: "${a.text}"`;
      b.onclick = () => run && run(a.text); acts.append(b);
    }
  }
  // a tap that picks reveals the focus chip under the finger; the click that follows the tap must not press it (it would clear what was just picked)
  let pickedAt = -1e9;
  // only the browser's own click can be that follow-on click (isTrusted); a click sent by code (a chip that sends its words, a test) is never swallowed
  document.addEventListener('click', (e) => { if (e.isTrusted && performance.now() - pickedAt < 450 && !e.target.closest('#vp')) { e.stopPropagation(); e.preventDefault(); } }, true);
  const dropReply = () => { const r = $('#reply'); if (r && !r.hidden && r.dataset.passive !== '1') { r.hidden = true; r.dispatchEvent(new CustomEvent('replyshown')); } }; // a new pick or focus: the answer to the last one is stale
  const setFocus = (f) => { if (f) dropReply(); S.focus = f; S.focusSelKey = selectionKey(S); S.focusPick = false; render(); if (mark) mark(f && f.point ? [f.point] : []); };
  $('#pf-sel').onclick = () => { const f = focusFromSelection(S); if (!f) { say('Nothing is selected. Select a part, a body or a step (a row in Layers, or a tap in the view), or use "Point at a part" and tap one.'); blip(200, 0.08); return; } setFocus(f); blip(740); };
  pick.onclick = () => { S.focusPick = !S.focusPick; if (S.focusPick) S.mode = 'orbit'; render(); blip(700); };
  $('#pf-clear').onclick = () => { setFocus(null); blip(400); };
  return {
    render,
    /** Focus on something (the context menu's "Improve this…"). */
    set(f) { setFocus(f); },
    /** Opening the panel with something selected focuses on it, so "make this thicker" just works. */
    onOpen() { if (!S.focus) { const f = focusFromSelection(S); if (f) { S.focus = f; S.focusSelKey = selectionKey(S); } } render(); },
    onClose() { S.focusPick = false; render(); },
    /** A click in the view while Pick is on sets the focus and is consumed. Returns true when it was consumed. */
    consume(hit) {
      if (!S.focusPick) return false;
      const f = focusFromHit(S, hit);
      if (f) { setFocus(f); pickedAt = performance.now(); blip(740); if (fold) fold(); } // a pick folds the panel to the compact bar: the chip stays, the actions run along one row above it
      else { S.focusPick = false; render(); } // a click on empty space cancels the pick
      return true;
    },
    /** A focus that no longer exists (body renamed or removed, step deleted) is dropped. */
    validate() {
      const f = S.focus; if (!f) return;
      const P = S.project, B = (S.result && S.result.bodies || []).map((b) => b.name);
      const gone = (f.kind === 'body' && !B.includes(f.name) && !(S.result && S.result.refs.some((r) => r.name === f.name)))
        || (f.kind === 'feature' && !P.features.some((x) => x.id === f.id))
        || (f.kind === 'part' && !(P.assets[f.asset] && P.assets[f.asset].parts[f.i]))
        || (f.kind === 'point' && !B.includes(f.body) && !(S.result && S.result.refs.some((r) => r.name === f.body)));
      if (gone) setFocus(null); else renderActs(); // the actions follow the document (an opening that was closed offers "restore")
    },
  };
}
