// Render tab gallery: the pictures made in THIS browser (IndexedDB 'af-render'), never in the project file. Every call is wrapped: private mode, blocked storage
// or a thumbnail capture fall back to memory for this visit. Entries: { id, at, mode, provider, prompt, w, h, plain: Blob (the render), image: Blob (the result) }.
const DB = 'af-render', OS = 'shots';
export function memoryGallery() {
  const m = new Map();
  return { kind: 'memory', async list() { return [...m.values()].sort((a, b) => b.at - a.at); }, async put(e) { m.set(e.id, e); return e; }, async remove(id) { m.delete(id); }, async get(id) { return m.get(id) || null; } };
}
export function idbGallery(idb = globalThis.indexedDB) {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => { try { const r = idb.open(DB, 1); r.onupgradeneeded = () => { r.result.createObjectStore(OS, { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(OS, mode), s = t.objectStore(OS); const r = fn(s); t.oncomplete = () => res(r && 'result' in r ? r.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return {
    kind: 'idb',
    async list() { const all = await tx('readonly', (s) => s.getAll()); return (all || []).sort((a, b) => b.at - a.at); },
    async put(e) { await tx('readwrite', (s) => s.put(e)); return e; },
    async remove(id) { await tx('readwrite', (s) => s.delete(id)); },
    async get(id) { return (await tx('readonly', (s) => s.get(id))) || null; },
  };
}
/** The gallery to use: IndexedDB when it opens, memory otherwise (said once on the tab). */
export async function openGallery() {
  try { if (typeof indexedDB === 'undefined') return memoryGallery(); const g = idbGallery(); await g.list(); return g; } catch (_) { return memoryGallery(); }
}
