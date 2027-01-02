// The project on this device. A project that fits stays in localStorage, which is written at once, so a page the phone closes loses nothing.
// A larger one (an imported board keeps its STEP file) goes to IndexedDB, which has room; before, its board was dropped on reload.
// IndexedDB gets every version, so the Settings row can say when the last one was written. Rules in packages/pwa/src/keep.js. No DOM.

const FITS = 4e6; // characters: localStorage holds about 5 MB for the whole site, settings and licence included

/** What to say when a save did not keep everything. */
export const partWords = (kept) => (kept === 'none' ? 'Nothing can be saved on this device: its storage is full or switched off for this site. Save the project as a file (Export > Project) before you close the page.'
  : 'This device has no room for the whole project. The imported board would be gone after a reload, so save the project as a file (Export > Project).');

/**
 * createWork({ store, keep, reduce, tabs, onBehind }) -> { load(), save(project, empty), saveChanged(project, empty), exported(project), flush() }.
 * reduce(project): the text to fall back to when IndexedDB is blocked. tabs: packages/pwa/src/tabs.js; onBehind() when another tab has saved since:
 * nothing is written until takeOver(). A project that is there but could not be read (work.unread) is never saved over either.
 */
export function createWork({ store, keep, reduce, tabs = null, onBehind = () => {} }) {
  let pending = Promise.resolve(true), seq = 0, kept = 'whole', last = null, known = null, unread = false; // last: the project object the latest save wrote; known: the text on disk
  const parse = (t) => { try { const p = t ? JSON.parse(t) : null; return p && p.features ? p : null; } catch (_) { return null; } };
  const wrote = (text) => { known = text; if (tabs) tabs.wrote(); };
  const mayWrite = () => { if (unread) return false; if (!tabs || tabs.clear()) return true; onBehind(); return false; };
  function save(project, empty = false) {
    const text = empty ? '' : JSON.stringify(project);
    if (tabs && text === known && kept === 'whole') { last = project; return pending; } // built again, not changed: another tab need not hear of it
    if (!mayWrite()) return Promise.resolve(false);
    const mine = ++seq, disk = keep.save(text);
    last = project;
    if (text.length < FITS && store.set('project', text)) { store.set('projectIn', ''); kept = 'whole'; wrote(text); pending = Promise.resolve(true); return pending; }
    known = null;
    pending = disk.then((ok) => {
      if (mine !== seq) return pending; // a newer save has taken over
      if (ok) { kept = 'whole'; store.set('projectIn', 'idb'); store.set('project', ''); wrote(text); return true; }
      last = null; // not saved whole: the next saveChanged tries again
      store.set('projectIn', ''); const small = reduce(project); kept = store.set('project', small) ? (small.length < text.length ? 'part' : 'whole') : 'none'; if (tabs) tabs.wrote(); return kept === 'whole'; // something is better than nothing; the app says it was not saved whole
    });
    return pending;
  }
  async function load() {
    if (tabs) tabs.start();
    const small = store.get('project'), here = store.get('projectIn') !== 'idb' && small !== null; // '' : left empty on purpose
    const big = await keep.load(here ? { wait: 1500 } : {}); // also brings back when it was last saved to a file
    unread = !here && store.get('projectIn') === 'idb' && !big && !!(keep.state && keep.state.unread);
    known = here ? small : big && big.text;
    return here ? parse(small) : parse(big && big.text) || parse(small);
  }
  return {
    /** The saved project, or null. */
    load, save,
    /** Saves only a project that is not saved yet. For a page being hidden or reloaded: writing an unchanged one again would put it over newer work from another tab. */
    saveChanged: (project, empty = false) => (project === last ? pending : save(project, empty)),
    /** False when the last save is not on this device whole. */
    get whole() { return kept === 'whole'; },
    /** What the last save left here: 'whole', 'part' (all but the imported board), or 'none' (storage is full or switched off). */
    get kept() { return kept; },
    /** True when a large project is saved here and the browser would not hand it over: saves are off, so that it is still there next time. */
    get unread() { return unread; },
    /** What another tab saved, as text, and from then on this tab saves again. put(text): keeps it somewhere first; false stops. */
    async takeOver(put) {
      const p = await load(); if (unread || (p && !await put(p))) { known = null; return false; }
      known = null; last = null; return true;
    },
    exported: (project) => (mayWrite() ? keep.exported(JSON.stringify(project)) : Promise.resolve()),
    /** Resolves true when this very project is on this device whole. A save that was refused, as while another tab is ahead, never counts: what is only open here stays where it was put away. */
    async holds(project) { const ok = await pending; return ok !== false && project === last && kept === 'whole'; },
    /** Resolves true when the last save is on this device whole. */
    async flush() { return (await pending) !== false; },
  };
}
