// Offline use: registers the service worker (dist/sw.js, written by build.mjs from src/sw.js) so the whole app stays on the device, and
// shows the state in three places that read from one source: an icon in the header menu (tap for the words), a row in Settings, and a
// small non-blocking notice when an update is ready. Same-origin only; nothing is sent anywhere. Not registered inside the native
// shells (the app is bundled there) nor on a page that is neither https nor localhost.
import { describeOffline, describePersist, describeCheck } from '../../packages/core/src/offline-msg.js';

const SW_URL = 'sw.js';
const ask = (worker, msg, ms = 4000) => new Promise((res) => {
  if (!worker) return res(null);
  const ch = new MessageChannel(), done = (v) => { clearTimeout(t); ch.port1.close(); res(v); }, t = setTimeout(() => done(null), ms);
  ch.port1.onmessage = (e) => done(e.data);
  try { worker.postMessage(msg, [ch.port2]); } catch (_) { done(null); }
});

/**
 * The state machine, no DOM. env: { win, native }. Returns { state, subscribe(fn), start(), saveAgain(), applyUpdate() }.
 * state = { phase, done, total, bytes, error, secure, update, persisted, usage, quota }
 */
export function createOffline({ win = globalThis.window, native = null } = {}) {
  const st = { phase: 'checking', done: 0, total: 0, bytes: 0, error: null, secure: true, update: false, persisted: null, usage: null, quota: null, protocol: '', check: null };
  const subs = new Set(); let reg = null, refilling = false, started = false, persistAsked = false;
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
    try {
      reg = await nav.serviceWorker.register(SW_URL, { updateViaCache: 'none' });
      reg.addEventListener('updatefound', () => { track(reg.installing); refresh(); });
      track(reg.installing); track(reg.waiting);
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
  /** Switch to the waiting version and reload once it is in charge. Called from a button: nothing reloads on its own. */
  function applyUpdate() {
    const w = reg && reg.waiting; if (!w) return;
    w.addEventListener('statechange', () => { if (w.state === 'activated') win.location.reload(); });
    w.postMessage({ type: 'skip' });
  }
  return { state: st, subscribe: (f) => { subs.add(f); return () => subs.delete(f); }, start, saveAgain, applyUpdate, refresh, checkNow };
}

/**
 * Mount the views. env: { $, h, setIcon, setTip, togglePop, blip, tip, native }. The header button is #offl (index.src.html), the Settings
 * row is #s-offline. Returns the same object as createOffline plus a describe() of the current state.
 */
export function mountOffline(env) {
  const { $, h, setIcon, setTip, togglePop, blip, tip, native } = env;
  const off = createOffline({ native });
  const btn = $('#offl'), row = $('#s-offline');
  const pop = h('div', { id: 'offpop', class: 'pop glass', role: 'status', hidden: true });
  const toast = h('div', { id: 'offtoast', class: 'glass', role: 'status', hidden: true });
  document.body.append(pop, toast);
  let toastShown = false;
  // one space between sibling blocks, so the panel read as plain text (a screen reader, a copy, textContent) never runs words together ("finishesSaved"); an absent child (null) is dropped, never written as "null"
  const spaced = (kids) => kids.filter((k) => k != null && k !== false && k !== '').flatMap((k, i) => (i ? [' ', k] : [k]));
  const mbOf = (n) => (n >= 1 << 30 ? (n / (1 << 30)).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB');
  const extra = (s) => {
    const bits = [];
    if (s.usage != null && s.quota) bits.push(`Storage in use by this site: ${mbOf(s.usage)} of ${mbOf(s.quota)} available.`);
    const pw = describePersist(s); if (pw) bits.push(pw);
    const ck = describeCheck(s.check); if (ck && (s.phase === 'ready' || s.phase === 'incomplete' || s.check.silent)) bits.push(ck);
    return bits;
  };
  const saveBtn = (cls, s) => h('button', { type: 'button', class: cls, 'data-act': 'save', onclick: (e) => { e.stopPropagation(); blip(740); off.saveAgain(); } }, s && s.phase === 'ready' ? 'Save again' : 'Try again');
  const checkBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'check', onclick: (e) => { e.stopPropagation(); blip(620); off.checkNow(); } }, 'Check offline');
  const updBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'update', onclick: (e) => { e.stopPropagation(); off.applyUpdate(); } }, 'Update ready, reload');
  const bar = (s) => (s.phase === 'saving' && s.total ? h('div', { class: 'offbar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': s.total, 'aria-valuenow': s.done }, h('i', { style: `width:${Math.round(100 * s.done / s.total)}%` })) : null);

  // First run on this device: one note that says the first visit must be online and what "ready" means. Shown once; "OK" keeps it away.
  let seen = false; try { seen = localStorage.getItem('alloy.offline.seen') === '1'; } catch (_) {}
  let frTimer = 0;
  const frDone = () => { seen = true; try { localStorage.setItem('alloy.offline.seen', '1'); } catch (_) {} toast.hidden = true; toast.dataset.mode = ''; delete toast.dataset.open; };
  // r18 dry1: a tap elsewhere (the no-key line, the model, the example) no longer puts the note away: it fades by itself after about 15 s, or on OK
  function firstRun(s, d) {
    if (seen || s.update || !(s.phase === 'saving' || s.phase === 'ready' || s.phase === 'unsupported')) { if (!s.update && toast.dataset.mode === 'first' && seen) toast.hidden = true; return; }
    const msg = s.phase === 'ready' ? `${d.line}. The first visit has to be online, and a browser may clear stored data (Safari after about 7 days unused).` : s.phase === 'saving' ? `${d.line}. The first visit has to be online. ${s.done} of ${s.total || '…'} files saved.` : d.detail;
    // on a phone the note is one line with an ellipsis; a tap on the words opens it to the whole sentence (wrapped, still above the middle of the view) and a second tap shortens it again (r16 dry1 #3: there is no hover there)
    const wasOpen = toast.dataset.open === '1';
    const words = h('span', { class: 'ot-t', title: msg, role: 'button', tabindex: '0', 'aria-expanded': wasOpen ? 'true' : 'false', onclick: (e) => { e.stopPropagation(); const o = toast.dataset.open !== '1'; if (o) toast.dataset.open = '1'; else delete toast.dataset.open; words.setAttribute('aria-expanded', o ? 'true' : 'false'); clearTimeout(frTimer); frTimer = setTimeout(() => { if (toast.dataset.mode === 'first') frDone(); }, 16000); } }, msg);
    toast.replaceChildren(...spaced([words, s.phase === 'ready' ? checkBtn('chip') : null, h('button', { type: 'button', class: 'chip', onclick: frDone }, 'OK')])); // a null child would be written as the text "null"
    toast.dataset.mode = 'first'; toast.hidden = false;
    clearTimeout(frTimer); frTimer = setTimeout(() => { if (toast.dataset.mode === 'first') frDone(); }, 16000);
  }
  function render(s) {
    const d = describeOffline(s);
    document.body.dataset.offline = s.phase;
    if (btn) {
      setIcon(btn, d.icon, 18); btn.dataset.st = d.tone; btn.classList.toggle('upd', !!s.update);
      setTip(btn, d.line + (s.update ? '. Update ready.' : ''));
      const lb = btn.querySelector('.lb'); if (lb) lb.textContent = s.phase === 'ready' || s.phase === 'native' ? 'Offline: ready' : s.phase === 'saving' ? 'Offline: not ready' : 'Offline';
    }
    const body = (kids) => spaced(kids);
    pop.replaceChildren(...body([
      h('div', { class: 'mh' }, 'Works offline'),
      h('div', { class: 'offline-line' }, d.line), bar(s),
      h('div', { class: 'offline-detail' }, ...spaced([d.detail, ...extra(s).map((t) => h('div', {}, t))])),
      s.update ? updBtn('mi') : null, d.check ? checkBtn('mi') : null, d.save ? saveBtn('mi', s) : null,
    ]));
    if (row) {
      const [ib, it] = tip ? tip('Everything is stored on this device: the 3D kernel, the STEP reader and all analyses. Nothing is sent anywhere and no account is needed.') : [null, null];
      row.replaceChildren(...body([
        h('span', { class: 'l' }, 'Offline use', ib), it,
        h('div', { class: 'offline-line', 'data-offline-line': s.phase }, d.line), bar(s),
        h('div', { class: 'offline-detail' }, ...spaced([d.detail, ...extra(s).map((t) => h('div', {}, t))])),
        h('div', { class: 'offline-acts' }, ...spaced([s.update ? updBtn('chip') : null, d.check ? checkBtn('chip') : null, d.save ? saveBtn('chip', s) : null])),
      ]));
    }
    firstRun(s, d);
    if (s.update && !toastShown) {
      toastShown = true;
      toast.replaceChildren(...spaced([h('span', {}, 'A new version of Forge is saved on this device.'), updBtn('chip'), h('button', { type: 'button', class: 'chip', onclick: () => { toast.hidden = true; } }, 'Later')]));
      toast.hidden = false;
      toast.dataset.mode = 'update';
    } else if (!s.update && toast.dataset.mode !== 'first') toast.hidden = true;
  }
  off.subscribe(render); render(off.state);
  if (btn) btn.addEventListener('click', (e) => { // on a phone the button sits in the "..." menu: close that and point at the "..." button
    e.stopPropagation(); const phone = matchMedia('(max-width:899px)').matches; if (phone) $('#hsec').classList.remove('open');
    togglePop(pop, phone ? $('#hmore') : btn, 'below'); blip(520, 0.03);
  });
  // wait for the app to settle before the worker starts saving ~30 MB, so the first screen is never slowed by it
  const go = () => off.start();
  if (document.readyState === 'complete') setTimeout(go, 600); else addEventListener('load', () => setTimeout(go, 600), { once: true });
  // r19 dry0/dry1: Settings has its own offline row; once it was opened and closed the first-run note has been read there and goes, as OK does
  off.dismissFirst = () => { clearTimeout(frTimer); if (toast.dataset.mode === 'update') { seen = true; try { localStorage.setItem('alloy.offline.seen', '1'); } catch (_) {} } else frDone(); }; // an update note stays
  return off;
}
