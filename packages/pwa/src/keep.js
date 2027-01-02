// The person's work, kept on this device. localStorage holds about 5 MB in all and a write that does not fit is lost without a word, so a
// project with an imported board did not survive a reload whole. This keeps the project in IndexedDB, which has room, and tells the app
// when a write failed. Text in, text out: the caller owns the format. Nothing leaves the device.
//
//   const keep = createKeep({ name: 'alloy-forge' });
//   const got = await keep.load();          { text, at } or null
//   keep.save(text)                         queued; the newest text wins; resolves true when it is on disk
//   keep.save(text, { mine: true })         the same, but never over what another window wrote since this one last read or wrote: resolves 'other'
//   await keep.flush()                      before a reload
//   keep.shelf                              list(), put({ name, info }, text), text(id), drop(id): projects that made room for another one
//   keep.state                              { at, bytes, error, fileAt, changed, unread }   error: null | 'quota' | 'blocked'; unread: the last load failed, which is not the same as nothing saved

const STORE = 'work', KEY = 'project', ASIDE = 'aside', SHELF = 'shelf';

export function createKeep({ name, idb = globalThis.indexedDB, now = () => Date.now() } = {}) {
  const st = { at: 0, bytes: 0, error: null, fileAt: 0, changed: false, unread: false }, subs = new Set();
  let dbp = null, next = null, running = null, last = null, seen = null; // last: the newest text given or loaded; seen: the mark of the record this window read or wrote last
  const markOf = (r) => (r ? r.mark ?? r.at : null), newMark = () => Math.random().toString(36).slice(2, 12);
  const emit = () => { for (const f of subs) { try { f(st); } catch (_) { /* a view must not break the state */ } } };
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    if (!idb) return rej(new Error('no IndexedDB'));
    const r = idb.open(name + '-work', 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); dbp = null; }; db.onclose = () => { dbp = null; }; res(db); };
    r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked'));
  }).catch((e) => { dbp = null; throw e; }));
  async function tx(mode, run) {
    const attempt = async () => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode), q = run(t.objectStore(STORE)); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('aborted')); }); };
    try { return await attempt(); } catch (e) { if (e && e.name === 'QuotaExceededError') throw e; dbp = null; return attempt(); } // iOS drops the connection while the app sleeps: open it again once
  }
  /** Write over the record this window knows, in one transaction, so that no other window can come between the look and the write. */
  const putMine = (rec) => { let other = false, why = null; return tx('readwrite', (s) => { const g = s.get(KEY); g.onsuccess = () => { other = !!g.result && markOf(g.result) !== seen; if (!other) { try { s.put(rec, KEY); } catch (e) { why = e; } } }; return g; }).then(() => { if (why) throw why; return !other; }); }; // why: thrown inside the look, where the transaction would not pass it on
  async function drain() {
    while (next) {
      const job = next; next = null; let ok = false; job.rec.mark = newMark();
      try { if (job.mine && !(await putMine(job.rec))) { last = null; for (const f of job.done) f('other'); continue; } if (!job.mine) await tx('readwrite', (s) => s.put(job.rec, KEY)); seen = job.rec.mark; st.at = job.rec.at; st.bytes = job.rec.text.length; st.error = null; ok = true; }
      catch (e) { st.error = e && e.name === 'QuotaExceededError' ? 'quota' : 'blocked'; }
      for (const f of job.done) f(ok);
      emit();
    }
    running = null;
  }
  return {
    state: st,
    subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
    /** The saved work, or null. Never rejects: a browser that blocks storage has nothing saved. wait: give up after this many ms (iOS has had versions where the store never answers). */
    async load({ wait = 10000 } = {}) {
      st.unread = false;
      try { const r = await Promise.race([tx('readonly', (s) => s.get(KEY)), new Promise((_, rej) => setTimeout(() => rej(new Error('no answer')), wait))]); if (r && typeof r.text === 'string') { st.at = r.at; st.bytes = r.text.length; st.fileAt = r.fileAt || 0; st.changed = r.changed !== false; last = r.text; seen = markOf(r); return { text: r.text, at: r.at }; } seen = null; }
      catch (_) { st.unread = true; }
      return null;
    },
    save(text, { mine = false } = {}) {
      if (text === last && !st.error) return this.flush(); // the same work built again is not a change
      st.changed = true; last = text;
      return new Promise((res) => {
        next = { rec: { text, at: now(), fileAt: st.fileAt, changed: true }, mine, done: [...(next ? next.done : []), res] };
        if (!running) running = drain();
      });
    },
    /** The person saved this text to a file of their own: remember when, so the app can say whether there are newer changes. Resolves as save() does. */
    async exported(text, { mine = false } = {}) {
      let done = false; st.fileAt = now(); st.changed = false; last = text;
      next = { rec: { text, at: now(), fileAt: st.fileAt, changed: false }, mine, done: [...(next ? next.done : []), (ok) => { done = ok; }] };
      if (!running) running = drain();
      await running; return done;
    },
    /** Put text aside (a project that kept the app from starting) so that later saves cannot replace it; aside() reads it, dropAside() lets it go. */
    async setAside(text) { try { await tx('readwrite', (s) => s.put({ text, at: now() }, ASIDE)); return true; } catch (_) { return false; } },
    async aside() { try { const r = await tx('readonly', (s) => s.get(ASIDE)); return r && typeof r.text === 'string' ? r.text : null; } catch (_) { return null; } },
    async dropAside() { try { await tx('readwrite', (s) => s.delete(ASIDE)); } catch (_) { /* it stays until the next time */ } },
    async flush() { while (running) await running; return !st.error; },
    /**
     * The shelf: projects that made room for another one, newest first, until the person removes them. The list holds { id, name, info, at, bytes };
     * the text stays apart, so showing the list never reads a large project. put() resolves the entry, or null when there is no room.
     */
    shelf: {
      async list() { try { const r = await tx('readonly', (s) => s.get(SHELF)); return Array.isArray(r) ? r : []; } catch (_) { return []; } },
      async put({ name, info = '' }, text) {
        const at = now(), one = { id: at.toString(36) + Math.random().toString(36).slice(2, 7), name, info, at, bytes: text.length };
        try {
          const was = await tx('readonly', (s) => s.get(SHELF)), list = Array.isArray(was) ? was : [];
          for (const e of list) if (e.bytes === text.length && (await tx('readonly', (s) => s.get(SHELF + e.id))) === text) return e; // the very same project is there already
          await tx('readwrite', (s) => s.put(text, SHELF + one.id)); await tx('readwrite', (s) => s.put([one, ...list], SHELF)); return one;
        } catch (_) { return null; }
      },
      async text(id) { try { const t = await tx('readonly', (s) => s.get(SHELF + id)); return typeof t === 'string' ? t : null; } catch (_) { return null; } },
      async drop(id) { try { const list = await this.list(); await tx('readwrite', (s) => s.put(list.filter((e) => e.id !== id), SHELF)); await tx('readwrite', (s) => s.delete(SHELF + id)); } catch (_) { /* it stays until the next time */ } },
    },
  };
}

/**
 * A phone closes a page that runs out of memory. If the saved project is what does it, every start would end the same way and, in an
 * installed app, there would be no way to reach the file. The guard counts starts that never finished: after two in a row, start without the
 * project and offer it as a file. store: { get(k), set(k, v) } (localStorage, so the count is written before the page can die).
 */
export function createStartGuard(store, key = 'starts', limit = 2) {
  const n = () => { const v = parseInt(store.get(key), 10); return Number.isFinite(v) ? v : 0; };
  return { begin() { const tries = n(); store.set(key, String(tries + 1)); return tries >= limit; }, done() { store.set(key, '0'); } };
}
