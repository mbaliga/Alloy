// Forge as an app on a phone, tablet or computer: two rows in Settings (where the work is kept, installing), the install steps, the button a
// long export needs on an iPhone, and the offer to open or save a project that kept Forge from starting. The rules are in packages/pwa.
import { createInstall } from '../../packages/pwa/src/install.js';
import { describeWork } from '../../packages/pwa/src/offline-words.js';

/** A small sheet: title, content, actions. Resolves with the value of the button pressed, or null. acts: [{ label, value, ghost, run }] (run is called inside the tap). */
export function sheet({ h, title, body = [], acts }) {
  return new Promise((resolve) => {
    let out = null; const d = h('dialog', { class: 'sheet', 'aria-label': title }, h('h2', {}, title), ...body);
    d.append(h('div', { class: 'dact' }, ...acts.map((a) => h('button', { type: 'button', class: a.ghost ? 'btn ghost' : 'btn', 'data-act': a.act || null, onclick: () => { out = a.run ? a.run() : a.value ?? null; d.close(); } }, a.label))));
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { d.remove(); resolve(out); });
    document.body.append(d); d.showModal();
  });
}

/** For saveFile (packages/pwa/src/save-file.js): the share sheet only opens from a tap, so ask for one. */
export const askTapWith = (h) => (name, go) => sheet({ h, title: 'File ready', body: [h('p', { class: 'note' }, name)], acts: [{ label: 'Cancel', ghost: true }, { label: 'Save', act: 'save-file', run: go }] });

/** env: { $, h, tip, blip, keep, whole(), native, saveProject(), hasProject(), hasLicence() }. Returns { install, installed(), offer(), refresh(), showSteps() }. */
export function mountApp({ $, h, tip, blip, keep, whole = () => true, native, saveProject, hasProject, hasLicence }) {
  const install = createInstall({ app: 'Forge', native }), { platform } = install.state;
  const workRow = $('#s-work'), appRow = $('#s-app');
  const fileBtn = (cls) => h('button', { type: 'button', class: cls, 'data-act': 'save-project', onclick: (e) => { e.preventDefault(); blip(740); saveProject(); } }, 'Save file');

  async function go() {
    blip(740);
    if (install.state.how === 'prompt') { await install.prompt(); return; }
    // an iPhone or iPad app has its own storage: what this browser saved does not go with it
    const moves = platform.apple ? [hasProject() ? h('p', { class: 'note' }, 'The app starts empty. Bring this project as a file.') : null, hasLicence() ? h('p', { class: 'note' }, 'Load your licence file there again.') : null, hasProject() ? h('div', { class: 'offline-acts' }, fileBtn('chip')) : null] : [];
    await sheet({ h, title: 'Install Forge', body: [h('ol', { class: 'steps' }, ...install.steps().map((s) => h('li', {}, s))), ...moves], acts: [{ label: 'Done' }] });
  }
  function render() {
    if (workRow && !native) {
      const d = describeWork(whole() ? { ...keep.state, error: null } : keep.state, { platform, installed: install.state.installed }), [ib, it] = tip('Kept only on this device; nothing is uploaded. A file copy is the one nothing can delete.');
      workRow.replaceChildren(h('span', { class: 'l' }, 'Your project', ib), it, h('div', { class: 'offline-line', 'data-tone': d.tone, id: 's-work-line' }, d.line), h('div', { class: 'offline-detail' }, h('div', {}, d.detail), h('div', { id: 's-work-file' }, d.file)), h('div', { class: 'offline-acts' }, fileBtn('chip')));
    }
    if (appRow) {
      const can = install.state.how !== 'none', apart = platform.inApp && !install.state.installed; appRow.hidden = !(can || apart);
      if (!appRow.hidden) {
        const [ib, it] = tip('Full screen, with its own icon. No store and no account.');
        appRow.replaceChildren(h('span', { class: 'l' }, 'Install', ib), it, h('div', { class: 'offline-line' }, can ? 'Forge can be an app here' : `Open this page in ${platform.apple ? 'Safari' : 'Chrome'} to install`), can ? h('div', { class: 'offline-acts' }, h('button', { type: 'button', class: 'chip', id: 's-install', onclick: (e) => { e.preventDefault(); go(); } }, 'Install')) : null);
      }
    }
  }
  install.subscribe(render); keep.subscribe(render); render();
  return {
    install, refresh: render, showSteps: go, installed: () => install.state.installed,
    offer: ({ mobile = false } = {}) => (install.state.how !== 'none' && (!mobile || platform.mobile) ? { label: 'Install', go } : null),
  };
}
