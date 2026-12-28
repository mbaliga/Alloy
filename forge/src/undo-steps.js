// The undo list. A design change is one step, and it ends the redo list, because the steps ahead no longer follow from it. A set-up step the app takes by itself (switching
// an analysis on, writing the assumed defaults a run needs) is quiet: it adds no step, and the steps ahead stay. So a person can go back three steps, run an analysis there
// to compare, and still go forward again.
export const MAX_STEPS = 100;
/** S: { undo, undoL, redo, redoL }. snapshot(): the design before the change. label(): what the change is called. trim(...lists): lets go of what no list needs. */
export function takeStep(S, { snapshot, label, trim, quiet = false }) {
  if (quiet) return;
  S.undo.push(snapshot()); S.undoL.push(label());
  if (S.undo.length > MAX_STEPS) { S.undo.shift(); S.undoL.shift(); }
  S.redo = []; S.redoL = []; trim(S.undo);
}
