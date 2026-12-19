// The licence in the app (milestone L-2): the Settings row (#s-licence) that loads a licence file and shows the edition, the name and the
// expiry, the trial days left, and the gate every download goes through. The rules themselves are in src/licence.js (pure, tested headless);
// this file holds the state and draws it. Nothing here touches the network: the file is read from the person's own disk and checked here.
import { verifyLicence, trialState, licenceState, stateLine, prepareExport, editionMark, todayLocal, dayNumber, LICENCE_KEY, MSG } from './licence.js';

/**
 * Pure part, no DOM: the state machine. env: { store: { get, set }, today? (YYYY-MM-DD or a function returning one), publicKey?, subtle? }.
 * Returns { state, ready (promise of the first state), load(text) -> result, remove(), prepare(project, blob, name), edition(), subscribe(fn) }.
 */
export function createLicence({ store, today, publicKey, subtle } = {}) {
  const now = () => (typeof today === 'function' ? today() : today || todayLocal()); // today: a date, or a function of none (tests move the clock)
  const opts = () => ({ today: now(), ...(publicKey !== undefined ? { publicKey } : {}), ...(subtle ? { subtle } : {}) });
  const subs = new Set();
  const me = { state: null, note: '' };
  const emit = () => { for (const f of subs) { try { f(me.state, me.note); } catch (_) { /* a view must not break the state */ } } };
  const trial = () => trialState(store, { today: now() });
  async function check(text) { return text ? verifyLicence(text, opts()) : null; }
  let saved = null; try { saved = store.get(LICENCE_KEY); } catch (_) { saved = null; }
  me.state = licenceState(null, trial()); // until the saved file is checked: the trial (an export waits for ready, below)
  me.ready = check(saved).then((r) => { me.state = licenceState(r, trial()); emit(); return me.state; }, () => me.state);

  /** Load a licence file's text. A file that does not check leaves the licence already loaded in place. Returns the check's result. */
  me.load = async (text) => {
    await me.ready;
    const r = await check(text);
    if (r && r.ok) { try { store.set(LICENCE_KEY, text); } catch (_) { /* private mode: kept for this visit only */ } me.state = licenceState(r, trial()); me.note = ''; }
    else { me.note = r ? r.message : MSG.notLicence; if (me.state.mode !== 'licensed') me.state = { ...me.state, problem: null }; }
    emit(); return r;
  };
  me.remove = async () => { await me.ready; try { store.set(LICENCE_KEY, ''); } catch (_) { /* nothing kept */ } me.state = licenceState(null, trial()); me.note = ''; emit(); };
  /** The gate: { ok, blob } or { ok: false, message }. The trial day is read again, so a session left open past the last day stops too. */
  me.prepare = async (project, blob, name) => {
    await me.ready;
    const L = me.state.licence;
    if (me.state.mode === 'licensed' && L.expires && dayNumber(now()) > dayNumber(L.expires)) { me.state = licenceState({ ok: false, code: 'expired', message: MSG.expired(L.expires), licence: L }, trial()); emit(); } // Forge left open past the last day
    if (me.state.mode !== 'licensed') { const was = me.state.mode; me.state = { ...me.state, trial: trial(), mode: trial().over ? 'sample-only' : 'trial' }; if (was !== me.state.mode) emit(); }
    return prepareExport(me.state, project, blob, name);
  };
  me.edition = () => editionMark(me.state);
  me.line = () => stateLine(me.state);
  me.subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
  return me;
}

/**
 * Mount the Settings row. env: { $, h, tip, blip, store, confirmDialog (src/confirm.js) }. Returns the object of createLicence.
 * The row: LICENCE label with an `i` tip, one line (edition, name and expiry, or the trial days left), a Load licence chip, a Remove chip
 * when one is loaded, and a status line for a file that did not check.
 */
export function mountLicence(env) {
  const { $, h, tip, blip = () => {}, store, confirmDialog: askFirst } = env;
  const lic = createLicence({ store });
  const row = $('#s-licence');
  const input = h('input', { type: 'file', id: 's-lic-file', accept: '.alloylicence,.json,application/json', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0]; input.value = ''; if (!f) return;
    let text = ''; try { text = await f.text(); } catch (_) { text = ''; }
    const r = await lic.load(text); blip(r && r.ok ? 880 : 200, r && r.ok ? 0.05 : 0.08);
  });
  const TIP = 'Checked on this device: no account, nothing sent. Clearing site data restarts the trial; after it, sample boards still export.';
  function render(st, note) {
    if (!row) return;
    const [ib, it] = tip ? tip(TIP) : [null, null];
    const L = st.licence, licensed = st.mode === 'licensed';
    const detail = licensed ? `Issued ${L.issued}${st.mark ? ' · exports say ' + st.label + ' edition' : ''}` // one short line each; the reasons are in the i tip
      : st.mode === 'trial' ? 'Everything works until the trial ends.' : 'Sample boards export; your own projects need a licence to export.';
    const msg = note || st.problem || ''; // a file that did not check, or why a saved licence no longer counts (expired)
    row.replaceChildren(
      h('span', { class: 'l' }, 'Licence', ib), it,
      h('div', { class: 'offline-line', id: 's-lic-line', 'data-mode': st.mode }, stateLine(st)),
      h('div', { class: 'offline-detail', id: 's-lic-detail' }, detail),
      h('div', { class: 'offline-detail', id: 's-lic-msg', role: 'status', 'aria-live': 'polite', 'data-tone': msg ? 'bad' : '' }, msg),
      h('div', { class: 'offline-acts' },
        h('button', { type: 'button', class: 'chip', id: 's-lic-load', onclick: (e) => { e.preventDefault(); blip(740); input.click(); } }, licensed ? 'Load another licence' : 'Load licence'),
        licensed ? h('button', { type: 'button', class: 'chip', id: 's-lic-remove', onclick: async (e) => {
          e.preventDefault();
          const ok = askFirst ? await askFirst({ title: 'Remove licence', confirmLabel: 'Remove', lose: [`The ${st.label} licence for ${L.name} on this device`], note: 'Load the same file again to bring it back.' }) : true;
          if (ok) { await lic.remove(); blip(300, 0.06); }
        } }, 'Remove') : null,
        input));
  }
  lic.subscribe(render); render(lic.state, '');
  return lic;
}
