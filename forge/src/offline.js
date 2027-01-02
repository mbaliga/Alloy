// Offline use, Forge's part: shows the state of packages/pwa/src/offline.js in three places that read from one source: an icon in the header
// menu (tap for the words), a row in Settings, and a small non-blocking notice when an update is ready. The worker, the saved files and the
// state machine are shared by every Alloy web app and live in packages/pwa.
import { createOffline } from '../../packages/pwa/src/offline.js';
import { describeOffline, describePersist, describeCheck } from '../../packages/pwa/src/offline-words.js';
export { createOffline };

const SIZE = 'about 32 MB';
/**
 * Why Forge should not save itself for offline use without being asked: 'saver' (the person asked the browser to use less data), 'mobile' (a phone or tablet on mobile data), or ''.
 * Nothing is asked where it is saved already: an update fetches only what changed.
 */
export function holdReason({ connection = null, saved = false, touch = false } = {}) {
  if (saved || !connection) return ''; if (connection.saveData) return 'saver';
  return touch && connection.type === 'cellular' ? 'mobile' : '';
}
/** The words while it waits to be asked. */
export const heldWords = (why) => ({ icon: 'hard-drive-download', line: 'Not saved for offline use', detail: `Saving Forge on this device takes ${SIZE}${why === 'mobile' ? ', and you are on mobile data' : why === 'saver' ? ', and your browser is set to save data' : ''}. Everything works while you are connected.`, tone: 'off', save: false, check: false });

/**
 * Mount the views. env: { $, h, setIcon, setTip, togglePop, blip, tip, native }. The header button is #offl (index.src.html), the Settings
 * row is #s-offline. install: { installed(), offer() -> { label, go } or null } (src/app-ui.js); beforeReload: saves the project before an update
 * reloads the page. Returns the same object as createOffline plus a describe() of the current state.
 */
export function mountOffline(env) {
  const { $, h, setIcon, setTip, togglePop, blip, tip, native, install = null, beforeReload = null } = env;
  const off = createOffline({ native, beforeReload });
  const installed = !!(install && install.installed());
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
    const pw = describePersist(s, { installed }); if (pw) bits.push(pw);
    const ck = describeCheck(s.check); if (ck && (s.phase === 'ready' || s.phase === 'incomplete' || s.check.silent)) bits.push(ck);
    return bits;
  };
  const saveBtn = (cls, s) => h('button', { type: 'button', class: cls, 'data-act': 'save', onclick: (e) => { e.stopPropagation(); blip(740); off.saveAgain(); } }, s && s.phase === 'ready' ? 'Save again' : 'Try again');
  const checkBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'check', onclick: (e) => { e.stopPropagation(); blip(620); off.checkNow(); } }, 'Check offline');
  const updBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'update', onclick: async (e) => { e.stopPropagation(); if (await off.applyUpdate() === false) { blip(200, 0.08); toast.replaceChildren(h('span', {}, 'Not updated: your project could not be saved here. Export it first.')); toast.hidden = false; } } }, 'Update ready, reload');
  const bar = (s) => (s.phase === 'saving' && s.total ? h('div', { class: 'offbar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': s.total, 'aria-valuenow': s.done }, h('i', { style: `width:${Math.round(100 * s.done / s.total)}%` })) : null);

  // First run on this device: one note that says the first visit must be online and what "ready" means. Shown once; "OK" keeps it away.
  let seen = false; try { seen = localStorage.getItem('alloy.offline.seen') === '1'; } catch (_) {}
  let frTimer = 0;
  const frDone = () => { seen = true; try { localStorage.setItem('alloy.offline.seen', '1'); } catch (_) {} toast.hidden = true; toast.dataset.mode = ''; delete toast.dataset.open; };
  // r18 dry1: a tap elsewhere (the no-key line, the model, the example) no longer puts the note away: it fades by itself after about 15 s, or on OK
  function firstRun(s, d) {
    if (seen || s.update || s.replaced || !(s.phase === 'saving' || s.phase === 'ready' || s.phase === 'unsupported')) { if (!s.update && !s.replaced && toast.dataset.mode === 'first' && seen) toast.hidden = true; return; }
    const msg = s.phase === 'ready' ? `${d.line}. The first visit has to be online, and a browser may clear stored data (Safari after about 7 days unused).` : s.phase === 'saving' ? `${d.line}. The first visit has to be online. ${s.done} of ${s.total || '…'} files saved.` : `No offline copy: ${d.detail[0].toLowerCase()}${d.detail.slice(1)}`;
    // on a phone the note is its first words ("Ready offline"); a tap on them opens the whole sentence (wrapped, still above the middle of the view) and a second tap shortens it again: there is no hover there
    const shortFirst = (t) => { const i = t.indexOf(': '); return i < 0 ? [t] : [t.slice(0, i), h('span', { class: 'rest' }, t.slice(i))]; };
    const offer = install && install.offer({ mobile: true }); // a phone or tablet that can install Forge: that button takes the place of Check offline, which stays in the menu and in Settings
    const wasOpen = toast.dataset.open === '1';
    const words = h('span', { class: 'ot-t', title: msg, role: 'button', tabindex: '0', 'aria-expanded': wasOpen ? 'true' : 'false', onclick: (e) => { e.stopPropagation(); const o = toast.dataset.open !== '1'; if (o) toast.dataset.open = '1'; else delete toast.dataset.open; words.setAttribute('aria-expanded', o ? 'true' : 'false'); clearTimeout(frTimer); frTimer = setTimeout(() => { if (toast.dataset.mode === 'first') frDone(); }, 16000); } }, ...shortFirst(msg));
    toast.replaceChildren(...spaced([words, s.phase === 'ready' ? (offer ? h('button', { type: 'button', class: 'chip', 'data-act': 'install', onclick: (e) => { e.stopPropagation(); frDone(); offer.go(); } }, offer.label) : checkBtn('chip')) : null, h('button', { type: 'button', class: 'chip', onclick: frDone }, 'OK')])); // a null child would be written as the text "null"
    toast.dataset.mode = 'first'; toast.hidden = false;
    clearTimeout(frTimer); frTimer = setTimeout(() => { if (toast.dataset.mode === 'first') frDone(); }, 16000);
  }
  const nav = typeof navigator === 'undefined' ? {} : navigator, LATER = 'alloy.offline.later';
  let held = native ? '' : holdReason({ connection: nav.connection, saved: !!(nav.serviceWorker && nav.serviceWorker.controller), touch: matchMedia('(pointer:coarse)').matches });
  const saveNow = () => { held = ''; try { localStorage.removeItem(LATER); } catch (_) { /* asked again next time */ } toast.hidden = true; toast.dataset.mode = ''; off.start(); render(off.state); };
  const askBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'save-offline', onclick: (e) => { e.stopPropagation(); blip(740); saveNow(); } }, `Save it, ${SIZE}`);
  function render(s) {
    const d = held ? heldWords(held) : describeOffline(s, { installed });
    document.body.dataset.offline = s.phase;
    if (btn) {
      setIcon(btn, d.icon, 18); btn.dataset.st = d.tone; btn.classList.toggle('upd', !!(s.update || s.replaced));
      setTip(btn, d.line + (s.update || s.replaced ? '. Update ready.' : ''));
      const lb = btn.querySelector('.lb'); if (lb) lb.textContent = s.phase === 'ready' || s.phase === 'native' ? 'Offline: ready' : s.phase === 'saving' ? 'Offline: not ready' : 'Offline';
    }
    const body = (kids) => spaced(kids);
    pop.replaceChildren(...body([
      h('div', { class: 'mh' }, 'Works offline'),
      h('div', { class: 'offline-line' }, d.line), bar(s),
      h('div', { class: 'offline-detail' }, ...spaced([d.detail, ...extra(s).map((t) => h('div', {}, t))])),
      held ? askBtn('mi') : null, s.update || s.replaced ? updBtn('mi') : null, d.check ? checkBtn('mi') : null, d.save ? saveBtn('mi', s) : null,
    ]));
    if (row) {
      const [ib, it] = tip ? tip('Everything is stored on this device: the 3D kernel, the STEP reader and all analyses. Nothing is sent anywhere and no account is needed.') : [null, null];
      row.replaceChildren(...body([
        h('span', { class: 'l' }, 'Offline use', ib), it,
        h('div', { class: 'offline-line', 'data-offline-line': s.phase }, d.line), bar(s),
        h('div', { class: 'offline-detail' }, ...spaced([d.detail, ...extra(s).map((t) => h('div', {}, t))])),
        h('div', { class: 'offline-acts' }, ...spaced([held ? askBtn('chip') : null, s.update || s.replaced ? updBtn('chip') : null, d.check ? checkBtn('chip') : null, d.save ? saveBtn('chip', s) : null])),
      ]));
    }
    if (held) return;
    firstRun(s, d);
    if ((s.update || s.replaced) && !toastShown) {
      toastShown = true;
      toast.replaceChildren(...spaced([h('span', {}, s.replaced ? 'Forge was updated in another window.' : 'A new version of Forge is saved on this device.'), updBtn('chip'), h('button', { type: 'button', class: 'chip', onclick: () => { toast.hidden = true; } }, 'Later')]));
      toast.hidden = false;
      toast.dataset.mode = 'update';
    } else if (!s.update && !s.replaced && toast.dataset.mode !== 'first') toast.hidden = true;
  }
  off.subscribe(render); render(off.state);
  if (btn) btn.addEventListener('click', (e) => { // on a phone the button sits in the "..." menu: close that and point at the "..." button
    e.stopPropagation(); const phone = matchMedia('(max-width:899px)').matches; if (phone) $('#hsec').classList.remove('open');
    togglePop(pop, phone ? $('#hmore') : btn, 'below'); blip(520, 0.03);
  });
  // wait for the app to settle before the worker starts saving ~30 MB, so the first screen is never slowed by it
  const go = () => {
    if (!held) return off.start();
    let later = false; try { later = localStorage.getItem(LATER) === '1'; } catch (_) { /* asked once per visit then */ } if (later) return; // said no before: the Settings row and the header icon still offer it
    toast.replaceChildren(h('span', {}, `Forge can work with no connection. Saving it takes ${SIZE}.`), ' ', askBtn('chip'), ' ', h('button', { type: 'button', class: 'chip', 'data-act': 'offline-later', onclick: () => { try { localStorage.setItem(LATER, '1'); } catch (_) { /* asked again next time */ } toast.hidden = true; } }, 'Not now'));
    toast.dataset.mode = 'ask'; toast.hidden = false;
  };
  if (document.readyState === 'complete') setTimeout(go, 600); else addEventListener('load', () => setTimeout(go, 600), { once: true });
  // r19 dry0/dry1: Settings has its own offline row; once it was opened and closed the first-run note has been read there and goes, as OK does
  off.dismissFirst = () => { if (held) return; clearTimeout(frTimer); if (toast.dataset.mode === 'update') { seen = true; try { localStorage.setItem('alloy.offline.seen', '1'); } catch (_) {} } else frDone(); }; // an update note stays
  return off;
}
