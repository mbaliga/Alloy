// The project on this device. A project that fits stays in localStorage, which is written at once, so a page the phone closes loses nothing.
// A larger one (an imported board keeps its STEP file) goes to IndexedDB, which has room; before, its board was dropped on reload.
// IndexedDB gets every version, so the Settings row can say when the last one was written. Rules in packages/pwa/src/keep.js. No DOM.

const FITS = 4e6; // characters: localStorage holds about 5 MB for the whole site, settings and licence included

/** createWork({ store, keep, reduce }) -> { load(), save(project, empty), exported(project), flush() }. reduce(project): the text to fall back to when IndexedDB is blocked. */
export function createWork({ store, keep, reduce }) {
  let pending = Promise.resolve(true), seq = 0, whole = true;
  const parse = (t) => { try { const p = t ? JSON.parse(t) : null; return p && p.features ? p : null; } catch (_) { return null; } };
  return {
    /** The saved project, or null. */
    async load() {
      const small = store.get('project'), here = store.get('projectIn') !== 'idb' && small !== null; // '' : left empty on purpose
      const big = await keep.load(here ? { wait: 1500 } : {}); // also brings back when it was last saved to a file
      return here ? parse(small) : parse(big && big.text) || parse(small);
    },
    save(project, empty = false) {
      const text = empty ? '' : JSON.stringify(project), mine = ++seq;
      const disk = keep.save(text);
      if (text.length < FITS && store.set('project', text)) { store.set('projectIn', ''); whole = true; pending = Promise.resolve(true); return pending; }
      pending = disk.then((ok) => {
        if (mine !== seq) return pending; // a newer save has taken over
        whole = ok;
        if (ok) { store.set('projectIn', 'idb'); store.set('project', ''); return true; }
        store.set('projectIn', ''); store.set('project', reduce(project)); return false; // something is better than nothing; the Settings row says it was not saved whole
      });
      return pending;
    },
    /** False when the last save is not on this device whole: the Settings row says so. */
    get whole() { return whole; },
    exported: (project) => keep.exported(JSON.stringify(project)),
    /** Resolves true when the last save is on this device whole. */
    async flush() { return (await pending) !== false; },
  };
}
