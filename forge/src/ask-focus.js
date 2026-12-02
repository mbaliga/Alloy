// The prompt's focus: which body, step or imported part a request is about. The prompt panel (sparkle) offers two ways to set it:
// Select (what is selected now) and Pick (click a part in the view). The focus is sent to the model with the request and the model is
// told to change only that. It is guidance for the model, not a lock: every change is still a typed, validated, undoable op, and
// locks are still enforced in the ops layer.
//
//   S.focus = null | { kind: 'body', name } | { kind: 'feature', id, name, body } | { kind: 'part', asset, i, name, tag }

/** Describe a focus for a chip and for the model. */
export function focusLabel(f) {
  if (!f) return '';
  if (f.kind === 'body') return `body ${f.name}`;
  if (f.kind === 'feature') return `step ${f.name}`;
  if (f.kind === 'part') return `part ${f.name}`;
  return '';
}
/** What the model sees. Names and ids only, never geometry. */
export function focusForAI(f) {
  if (!f) return null;
  if (f.kind === 'body') return { body: f.name };
  if (f.kind === 'feature') return { feature: f.id, name: f.name, body: f.body };
  if (f.kind === 'part') return { assembly_part: f.name, index: f.i, tag: f.tag || undefined };
  return null;
}
/** The focus implied by the current selection, or null. */
export function focusFromSelection(S) {
  const P = S.project;
  if (S.asmSel) { const a = P.assets[S.asmSel.id], p = a && a.parts[S.asmSel.i]; if (p) return { kind: 'part', asset: S.asmSel.id, i: S.asmSel.i, name: p.name, tag: p.tag }; }
  if (S.sel) { const f = P.features.find((x) => x.id === S.sel); if (f) return { kind: 'feature', id: f.id, name: f.name || f.type, body: f.body }; }
  if (S.selBody) return { kind: 'body', name: S.selBody };
  return null;
}
/** The focus of a click in the view (a hit from view.pickAt / onPick). */
export function focusFromHit(S, hit) {
  if (!hit) return null;
  if (hit.asm) { const a = S.project.assets[hit.asm], p = a && a.parts[hit.part]; return p ? { kind: 'part', asset: hit.asm, i: hit.part, name: p.name, tag: p.tag } : null; }
  return hit.body ? { kind: 'body', name: hit.body } : null;
}

export function mountAskFocus({ S, $, say, blip }) {
  const chip = $('#pf-chip'), name = $('#pf-name'), hint = $('#pf-hint'), pick = $('#pf-pick');
  function render() {
    chip.hidden = !S.focus; name.textContent = focusLabel(S.focus); name.title = focusLabel(S.focus);
    hint.hidden = !S.focusPick; pick.setAttribute('aria-pressed', String(!!S.focusPick));
    document.body.classList.toggle('focuspick', !!S.focusPick);
    const ask = $('#ask'); if (ask) ask.placeholder = S.focus ? `Ask about ${focusLabel(S.focus)}…` : (ask.dataset.base || ask.placeholder);
  }
  const setFocus = (f) => { S.focus = f; S.focusPick = false; render(); };
  $('#pf-sel').onclick = () => { const f = focusFromSelection(S); if (!f) { say('Nothing is selected. Select a body or a step, or use Pick and click one.'); blip(200, 0.08); return; } setFocus(f); blip(740); };
  pick.onclick = () => { S.focusPick = !S.focusPick; if (S.focusPick) S.mode = 'orbit'; render(); blip(700); };
  $('#pf-clear').onclick = () => { setFocus(null); blip(400); };
  return {
    render,
    /** Opening the panel with something selected focuses on it, so "make this thicker" just works. */
    onOpen() { if (!S.focus) { const f = focusFromSelection(S); if (f) S.focus = f; } render(); },
    onClose() { S.focusPick = false; render(); },
    /** A click in the view while Pick is on sets the focus and is consumed. Returns true when it was consumed. */
    consume(hit) {
      if (!S.focusPick) return false;
      const f = focusFromHit(S, hit);
      if (f) { setFocus(f); blip(740); } else { S.focusPick = false; render(); } // a click on empty space cancels the pick
      return true;
    },
    /** A focus that no longer exists (body renamed or removed, step deleted) is dropped. */
    validate() {
      const f = S.focus; if (!f) return;
      const P = S.project, B = (S.result && S.result.bodies || []).map((b) => b.name);
      const gone = (f.kind === 'body' && !B.includes(f.name) && !(S.result && S.result.refs.some((r) => r.name === f.name)))
        || (f.kind === 'feature' && !P.features.some((x) => x.id === f.id))
        || (f.kind === 'part' && !(P.assets[f.asset] && P.assets[f.asset].parts[f.i]));
      if (gone) setFocus(null);
    },
  };
}
