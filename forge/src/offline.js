// Offline use: registers the service worker (dist/sw.js, written by build.mjs from src/sw.js) so the whole app stays on the device, and
// shows the state in three places that read from one source: an icon in the header menu (tap for the words), a row in Settings, and a
// small non-blocking notice when an update is ready. Same-origin only; nothing is sent anywhere. Not registered inside the native
// shells (the app is bundled there) nor on a page that is neither https nor localhost.
import { describeOffline } from './offline-msg.js';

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
  const st = { phase: 'checking', done: 0, total: 0, bytes: 0, error: null, secure: true, update: false, persisted: null, usage: null, quota: null };
  const subs = new Set(); let reg = null, refilling = false, started = false;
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
    await storage(); emit();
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
    st.secure = !!(win && win.isSecureContext);
    if (!win || !st.secure || !nav || !('serviceWorker' in nav) || !('caches' in win)) { st.phase = 'unsupported'; emit(); return st; }
    try { if (nav.storage && nav.storage.persist) nav.storage.persist().then((ok) => { st.persisted = !!ok; emit(); }, () => {}); } catch (_) { /* optional */ }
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
  return { state: st, subscribe: (f) => { subs.add(f); return () => subs.delete(f); }, start, saveAgain, applyUpdate, refresh };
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
  const mbOf = (n) => (n >= 1 << 30 ? (n / (1 << 30)).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1048576)) + ' MB');
  const extra = (s) => {
    const bits = [];
    if (s.usage != null && s.quota) bits.push(`Storage in use by this site: ${mbOf(s.usage)} of ${mbOf(s.quota)} available.`);
    if (s.persisted === true) bits.push('Marked to be kept: the browser will not clear it when space runs low.');
    else if (s.persisted === false && (s.phase === 'ready' || s.phase === 'incomplete')) bits.push('The browser may clear it when space runs low; Save again puts it back.');
    return bits;
  };
  const saveBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'save', onclick: (e) => { e.stopPropagation(); blip(740); off.saveAgain(); } }, 'Save again');
  const updBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'update', onclick: (e) => { e.stopPropagation(); off.applyUpdate(); } }, 'Update ready, reload');
  const bar = (s) => (s.phase === 'saving' && s.total ? h('div', { class: 'offbar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': s.total, 'aria-valuenow': s.done }, h('i', { style: `width:${Math.round(100 * s.done / s.total)}%` })) : null);

  function render(s) {
    const d = describeOffline(s);
    document.body.dataset.offline = s.phase;
    if (btn) {
      setIcon(btn, d.icon, 18); btn.dataset.st = d.tone; btn.classList.toggle('upd', !!s.update);
      setTip(btn, d.line + (s.update ? '. Update ready.' : ''));
      const lb = btn.querySelector('.lb'); if (lb) lb.textContent = s.phase === 'ready' || s.phase === 'native' ? 'Offline: ready' : s.phase === 'saving' ? 'Offline: saving' : 'Offline';
    }
    const body = (kids) => kids.filter(Boolean);
    pop.replaceChildren(...body([
      h('div', { class: 'mh' }, 'Works offline'),
      h('div', { class: 'offline-line' }, d.line), bar(s),
      h('div', { class: 'offline-detail' }, d.detail, ...extra(s).map((t) => h('div', {}, t))),
      s.update ? updBtn('mi') : null, d.save ? saveBtn('mi') : null,
    ]));
    if (row) {
      const [ib, it] = tip ? tip('Everything is stored on this device: the 3D kernel, the STEP reader and all analyses. Nothing is sent anywhere and no account is needed.') : [null, null];
      row.replaceChildren(...body([
        h('span', { class: 'l' }, 'Offline use', ib), it,
        h('div', { class: 'offline-line', 'data-offline-line': s.phase }, d.line), bar(s),
        h('div', { class: 'offline-detail' }, d.detail, ...extra(s).map((t) => h('div', {}, t))),
        h('div', { class: 'offline-acts' }, s.update ? updBtn('chip') : null, d.save ? saveBtn('chip') : null),
      ]));
    }
    if (s.update && !toastShown) {
      toastShown = true;
      toast.replaceChildren(h('span', {}, 'A new version of Forge is saved on this device.'), updBtn('chip'), h('button', { type: 'button', class: 'chip', onclick: () => { toast.hidden = true; } }, 'Later'));
      toast.hidden = false;
    } else if (!s.update) toast.hidden = true;
  }
  off.subscribe(render); render(off.state);
  if (btn) btn.addEventListener('click', (e) => { // on a phone the button sits in the "..." menu: close that and point at the "..." button
    e.stopPropagation(); const phone = matchMedia('(max-width:899px)').matches; if (phone) $('#hsec').classList.remove('open');
    togglePop(pop, phone ? $('#hmore') : btn, 'below'); blip(520, 0.03);
  });
  // wait for the app to settle before the worker starts saving ~30 MB, so the first screen is never slowed by it
  const go = () => off.start();
  if (document.readyState === 'complete') setTimeout(go, 600); else addEventListener('load', () => setTimeout(go, 600), { once: true });
  return off;
}
