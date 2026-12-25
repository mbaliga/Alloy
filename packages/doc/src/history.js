// Undo and redo for one open document: whole snapshots (documents are copied by applyOps, so a snapshot is never changed afterwards),
// with a cap so a long session does not grow without end. This is the in-memory list behind the Undo button; versions and branches that
// outlive the page are the version history's job, built on the steps applyOps returns.

/**
 * createHistory({ cap }) gives:
 *   record(before, label, { merge })  keep `before` (the document as it was) so it can be gone back to; clears redo.
 *                                     With `merge`, a record with the same merge key straight after the last one is folded into it
 *                                     (typing a name letter by letter is one undo).
 *   undo(current) / redo(current)     { doc, label } to show instead of `current`, or null when there is nothing to go back or forward to.
 *   canUndo(), canRedo(), size(), clear(), labels() (oldest first, for an undo list)
 */
export function createHistory({ cap = 120 } = {}) {
  if (!(Number.isInteger(cap) && cap > 0)) throw new Error('The undo cap is a whole number above 0.');
  let past = [], future = [], lastMerge = null;
  return {
    record(before, label = '', { merge = null } = {}) {
      if (merge != null && merge === lastMerge && past.length && !future.length) return;
      past.push({ doc: before, label: String(label) });
      if (past.length > cap) past = past.slice(past.length - cap);
      future = []; lastMerge = merge;
    },
    undo(current) {
      const e = past.pop(); if (!e) return null;
      future.push({ doc: current, label: e.label }); lastMerge = null;
      return e;
    },
    redo(current) {
      const e = future.pop(); if (!e) return null;
      past.push({ doc: current, label: e.label }); lastMerge = null;
      return e;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    size: () => past.length,
    labels: () => past.map((e) => e.label),
    clear() { past = []; future = []; lastMerge = null; },
  };
}
