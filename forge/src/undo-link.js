// The Undo beside a sentence takes back the step that sentence is about, and nothing newer. It remembers which step was the last one when the change was made; when another
// change came after it, pressing it says so and leaves the design alone.
export const LATER = 'You changed something after this. Undo that first.';
/** The step a link made now belongs to: how many steps there are and the design before the last of them. */
export const stepMark = (S) => ({ n: S.undo.length, top: S.undo[S.undo.length - 1] });
export const isLast = (S, m) => !!m && m.n > 0 && S.undo.length === m.n && S.undo[S.undo.length - 1] === m.top;
/** The button. env: { h, S, undo, say }; mark: the step it is for (take it right after the commit when the link is made later); done(): instead of the reply "Undone.". */
export function undoLink({ h, S, undo, say }, mark = stepMark(S), done = null) {
  const b = h('button', { class: 'lnk', type: 'button', onclick: () => { if (!isLast(S, mark)) { say(LATER); return; } undo(); if (done) done(); else say('Undone.'); } }, 'Undo');
  b.mark = mark; return b;
}
