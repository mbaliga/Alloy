// Offline use, the part every Alloy web app shares: registers the service worker (dist/sw.js, written by packages/pwa/tools/service-worker.mjs)
// so the whole app stays on the device, keeps its state, and brings updates in when the person asks. Same-origin only; nothing is sent
// anywhere. Not registered inside a native shell (the app is bundled there) nor on a page that is neither https nor localhost. No DOM: the
// app draws the state (Forge does it in forge/src/offline.js), with the words of offline-words.js.

const SW_URL = 'sw.js';
const ask = (worker, msg, ms = 4000) => new Promise((res) => {
  if (!worker) return res(null);
  const ch = new MessageChannel(), done = (v) => { clearTimeout(t); ch.port1.close(); res(v); }, t = setTimeout(() => done(null), ms);
  ch.port1.onmessage = (e) => done(e.data);
  try { worker.postMessage(msg, [ch.port2]); } catch (_) { done(null); }
});

const LOOK_AGAIN = 60 * 60 * 1000; // an installed app can stay open for days: look for a new version when it comes back to the front, at most hourly

/**
 * The state machine, no DOM. env: { win, native, beforeReload, now }. Returns { state, subscribe(fn), start(), saveAgain(), applyUpdate(), checkNow() }.
 * state = { phase, done, total, bytes, error, secure, update, replaced, persisted, usage, quota }
 *   update    a new version is saved and waits for applyUpdate()
 *   replaced  another window switched to the new version: this one still runs the old code and should reload
 * beforeReload: an async function that puts the person's work on disk; the reload waits for it and does not happen if it returns false.
 */
export function createOffline({ win = globalThis.window, native = null, beforeReload = null, now = () => Date.now() } = {}) {
  const st = { phase: 'checking', done: 0, total: 0, bytes: 0, error: null, secure: true, update: false, replaced: false, persisted: null, usage: null, quota: null, protocol: '', check: null };
  const subs = new Set(); let reg = null, refilling = false, started = false, persistAsked = false, looked = 0, switching = false;
  const emit = () => { for (const f of subs) { try { f(st); } catch (_) { /* a view must not break the state */ } } };
  const nav = win && win.navigator;

  async function storage() {
    try { const e = nav.storage && nav.storage.estimate ? await nav.storage.estimate() : null; if (e) { st.usage = e.usage; st.quota = e.quota; } } catch (_) { /* optional */ }
  }
  async function refresh() {
    if (!reg) return;
    const w = reg.active || reg.installing || reg.waiting, s = await ask(w, { type: 'status' });
    if (s) { st.total = s.total; st.bytes = s.totalBytes; st.done = s.cached; }
    st.update = !!(reg.waiting && nav.serviceWorker.controller);
    if (reg.active && s && s.cached >= s.total) { st.phase = 'ready'; st.error = null; refilling = false; }
    else if (!reg.active && reg.installing) st.phase = 'saving';
    else if (reg.active && refilling) st.phase = 'saving';
    else if (reg.active && s) st.phase = 'incomplete';
    else if (!st.error && !(reg.installing || reg.waiting)) st.phase = 'checking';
    if (st.phase === 'ready') askPersist();
    await storage(); emit(); return !!s;
  }
  /** Ask the browser to keep the stored files, once, only after the whole cache is complete. */
  function askPersist() {
    if (persistAsked) return; persistAsked = true;
    try { if (nav.storage && nav.storage.persist) nav.storage.persist().then((ok) => { st.persisted = !!ok; emit(); }, () => {}); } catch (_) { /* optional */ }
  }
  /** "Check offline now": ask the worker to look at every file of the manifest in the cache, and say what it found. No downloading. */
  async function checkNow() {
    if (!reg) { st.check = { ok: false, total: st.total, done: st.done, at: Date.now() }; emit(); return st.check; }
    const prev = st.phase; st.phase = 'checking'; emit();
    const got = await refresh(); if (st.phase === 'checking') st.phase = prev;
    st.check = { ok: got && st.phase === 'ready', total: st.total, done: st.done, at: Date.now(), silent: !got }; emit(); return st.check;
  }
  function track(w) {
    if (!w) return;
    w.addEventListener('statechange', () => {
      if (w.state === 'redundant' && !(reg && reg.active)) { st.phase = 'error'; st.error = st.error || 'network'; emit(); }
      else refresh();
    });
  }
  function onMessage(ev) {
    const d = ev.data; if (!d || !d.alloyOffline) return;
    if (d.type === 'progress') { st.done = d.done; st.total = d.total; if (!(reg && reg.active && !refilling)) st.phase = 'saving'; emit(); }
    else if (d.type === 'error') { st.error = d.code; st.phase = 'error'; refilling = false; if (d.total) st.total = d.total; emit(); }
    else refresh(); // complete, active
  }

  async function start() {
    if (started) return st; started = true;
    if (native) { st.phase = 'native'; emit(); return st; }
    st.secure = !!(win && win.isSecureContext); st.protocol = (win && win.location && win.location.protocol) || '';
    if (!win || !st.secure || !nav || !('serviceWorker' in nav) || !('caches' in win)) { st.phase = 'unsupported'; emit(); return st; }
    nav.serviceWorker.addEventListener('message', onMessage);
    let had = !!nav.serviceWorker.controller; // the first worker taking charge of a first visit is not an update
    nav.serviceWorker.addEventListener('controllerchange', () => { if (had && !switching) { st.replaced = true; st.update = false; emit(); } had = true; });
    if (win.document && win.document.addEventListener) win.document.addEventListener('visibilitychange', () => { if (win.document.visibilityState === 'visible') lookForUpdate(); });
    try {
      reg = await nav.serviceWorker.register(SW_URL, { updateViaCache: 'none' });
      reg.addEventListener('updatefound', () => { track(reg.installing); refresh(); });
      track(reg.installing); track(reg.waiting); looked = now();
      await refresh();
      if (st.phase === 'incomplete' && nav.onLine !== false) saveAgain(); // an eviction or an earlier failure: mend it quietly
    } catch (e) { st.phase = 'unsupported'; st.error = null; st.secure = true; emit(); }
    return st;
  }
  /** Save again: ask the worker to fetch whatever is missing; with no worker yet (a failed first install), try the install again. */
  async function saveAgain() {
    if (!reg) return; st.error = null;
    if (reg.active) { refilling = true; st.phase = 'saving'; emit(); reg.active.postMessage({ type: 'refill' }); }
    else { st.phase = 'saving'; emit(); try { await reg.update(); } catch (_) { st.phase = 'error'; st.error = 'network'; emit(); } }
  }
  async function lookForUpdate() {
    if (!reg || nav.onLine === false || now() - looked < LOOK_AGAIN) return; looked = now();
    try { await reg.update(); } catch (_) { /* no connection: the next time it comes to the front */ }
  }
  /** Save the work, switch to the waiting version and reload once it is in charge. Called from a button: nothing reloads on its own. Resolves false if the work could not be saved. */
  async function applyUpdate() {
    const w = reg && reg.waiting; if (!w && !st.replaced) return true;
    if (beforeReload && (await beforeReload()) === false) return false;
    if (!w || st.replaced) { win.location.reload(); return true; }
    switching = true;
    w.addEventListener('statechange', () => { if (w.state === 'activated') win.location.reload(); });
    w.postMessage({ type: 'skip' }); return true;
  }
  return { state: st, subscribe: (f) => { subs.add(f); return () => subs.delete(f); }, start, saveAgain, applyUpdate, refresh, checkNow, lookForUpdate };
}
