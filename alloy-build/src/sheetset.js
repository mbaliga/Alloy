// The set of sheets on the page: drawn a step at a time with a rest between, so a large building does not freeze the page, and kept for as long as the
// building, the paper and what stands in the corner are the same.
/** make(model, size) gives the steps (eachSheet in paper.js). wanted(): whether the set is being looked at; it stops when it is not and goes on later. onSheet(): one more is there, or it is done. */
export function createSheetSet({ make, wanted, onSheet, rest = () => new Promise((ok) => setTimeout(ok, 0)), slice = 30, clock = () => performance.now() }) {
  let set = null;
  /** Steps until a sheet is there, the set is done or the time is up. */
  function go(s) { const t = clock(), n = s.sheets.length; do { const r = s.steps.next(); if (r.done) s.done = true; else if (r.value) s.sheets.push(r.value); } while (!s.done && s.sheets.length === n && clock() - t < slice); return s.done || s.sheets.length > n; }
  async function work(s) { if (s.busy || s.done) return; s.busy = true; try { for (;;) { await rest(); if (s !== set || !(wanted() || s.asked)) return; if (go(s)) onSheet(); if (s.done) return; } } finally { s.busy = false; } }
  /** { sheets so far, done }. What can be drawn at once is there at once; the rest follows. */
  function get(model, size) { if (set?.model !== model || set.size !== size) { set = { model, size, steps: make(model, size), sheets: [], done: false, busy: false, asked: 0 }; go(set); } work(set); return set; }
  return {
    get, /** The set when it is all there. */ ready: (model, size) => (set?.model === model && set.size === size && set.done ? set.sheets : null),
    /** Waits for sheet n, or the last one. Null when the building changed meanwhile. */ async sheet(model, size, n) { const s = get(model, size); s.asked++; try { while (!s.sheets[n] && !s.done) { if (s !== set) return null; work(s); await rest(); } return s.sheets[Math.min(n, s.sheets.length - 1)]; } finally { s.asked--; } },
  };
}
