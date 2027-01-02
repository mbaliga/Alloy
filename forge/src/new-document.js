// Another document takes the place of the one that was open (New, a template, the wizard, Open, a recent project, a board file). What was said, picked and pointed at was about
// the old one: the model behind the prompt is not told of it again, and no tool is left aimed at a body that is gone.
/** Lets go of it all. focus: the thing that is pointed at in the prompt (its set(null) also clears the picture of it). */
export function forget(S, focus = null) {
  Object.assign(S, { chat: [], convertNote: '', fitted: false, solo: null, sel: null, selBody: null, asmSel: null, pick: null, asmDesign: null, aside: false });
  if (S.focus && focus) focus.set(null);
}
/** What a design that is started from sizes is called: the name typed into an empty project, never the name of the design it takes the place of. */
export const newName = (P) => (P && P.name && P.name !== 'Untitled' && !(P.features || []).length && !Object.keys(P.assets || {}).length ? P.name : 'Enclosure');
/** True when two documents share no step and no file: Undo and Redo went back over a New or an Open. */
export function otherDocument(a, b) {
  const ids = (P) => new Set([...((P && P.features) || []).map((f) => f.id), ...Object.keys((P && P.assets) || {})]), x = ids(a), y = ids(b);
  return x.size > 0 && y.size > 0 ? ![...x].some((i) => y.has(i)) : x.size !== y.size;
}
