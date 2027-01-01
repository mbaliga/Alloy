// Where the drawings a building is traced from are kept in this browser: a small one beside the building in the page's own storage, a large one in the
// browser's database, which holds far more. What neither takes is only in a saved copy, and the page says so.
const BIG = 200000, DRAWINGS = 'drawings';

/** store: { get(k, d), set(k, v) true when kept }. idb: the browser's database, or nothing. */
export function createShelf(store, idb = globalThis.indexedDB) {
  let db = null; const large = new Set();
  const open = () => (db ||= new Promise((ok) => { if (!idb) return ok(null); try { const q = idb.open('alloy-build', 1); q.onupgradeneeded = () => q.result.createObjectStore(DRAWINGS); q.onsuccess = () => { q.result.onversionchange = () => q.result.close(); ok(q.result); }; q.onerror = q.onblocked = () => ok(null); } catch (_) { ok(null); } })); // a private window may refuse
  const run = async (mode, f) => { const d = await open(); if (!d) throw new Error('no database'); return new Promise((ok, no) => { const t = d.transaction(DRAWINGS, mode), q = f(t.objectStore(DRAWINGS)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
  return {
    /** Keeps a drawing. False when there is no room for it anywhere. */
    async put(id, a) { const small = JSON.stringify(a).length < BIG; if (small && store.set('asset.' + id, a)) return true; try { await run('readwrite', (s) => s.put(a, id)); large.add(id); return true; } catch (_) { return !small && store.set('asset.' + id, a); } },
    async get(id) { const a = store.get('asset.' + id, null); if (a) return a; try { const b = await run('readonly', (s) => s.get(id)); if (b) large.add(id); return b || null; } catch (_) { return null; } },
    /** Those of a page's drawings that the database does not hold: what has to go along when a building is set aside. */
    loose: (all) => new Map([...all].filter(([id]) => !large.has(id))),
    /** Lets go of the large ones nothing uses. */
    async tidy(used) { try { const ids = await run('readonly', (s) => s.getAllKeys()), old = ids.filter((id) => !used.has(id)); if (old.length) await run('readwrite', (s) => { old.forEach((id) => { s.delete(id); large.delete(id); }); }); } catch (_) { /* nothing kept there */ } },
  };
}
