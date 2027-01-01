// Undo and redo for one open document: whole snapshots (documents are copied by applyOps, so a snapshot is never changed afterwards),
// with a cap so a long session does not grow without end. This is the in-memory list behind the Undo button; versions and branches that
// outlive the page are the version history's job, built on the steps applyOps returns.

/**
 * createHistory({ cap, most }) gives (`most`: how much the steps may weigh together, in whatever `size` counts; without it only the cap holds):
 *   record(before, label, { merge, size })  keep `before` (the document as it was) so it can be gone back to; clears redo.
 *                                     With `merge`, a record with the same merge key straight after the last one is folded into it
 *                                     (typing a name letter by letter is one undo). `size` is what keeping `before` costs:
 *                                     when the steps weigh more than `most`, the oldest go, and the last one always stays.
 *   undo(current) / redo(current)     { doc, label } to show instead of `current`, or null when there is nothing to go back or forward to.
 *   canUndo(), canRedo(), size(), clear(), labels() (oldest first, for an undo list)
 */
export function createHistory({ cap = 120, most = Infinity } = {}) {
  if (!(Number.isInteger(cap) && cap > 0)) throw new Error('The undo cap is a whole number above 0.');
  let past = [], future = [], lastMerge = null;
  const trim = () => { let n = Math.max(0, past.length - cap), all = past.slice(n).reduce((a, e) => a + e.size, 0); while (all > most && n < past.length - 1) all -= past[n++].size; if (n) past = past.slice(n); };
  return {
    record(before, label = '', { merge = null, size = 0 } = {}) {
      if (merge != null && merge === lastMerge && past.length && !future.length) return;
      past.push({ doc: before, label: String(label), size }); trim();
      future = []; lastMerge = merge;
    },
    undo(current) {
      const e = past.pop(); if (!e) return null;
      future.push({ doc: current, label: e.label, size: e.size }); lastMerge = null;
      return { doc: e.doc, label: e.label };
    },
    redo(current) {
      const e = future.pop(); if (!e) return null;
      past.push({ doc: current, label: e.label, size: e.size }); lastMerge = null;
      return { doc: e.doc, label: e.label };
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    size: () => past.length,
    labels: () => past.map((e) => e.label),
    clear() { past = []; future = []; lastMerge = null; },
  };
}
