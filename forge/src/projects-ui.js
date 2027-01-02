// Recent projects: Forge has one project open, and every other one that was open here waits on a shelf on this device (packages/pwa keep.shelf).
// A project goes there when something else takes its place, and leaves it when it is opened again or removed by the person.
import { iconSvg } from './icons.js';

/** "3 steps, 412 KB" and when it was put away, in the person's own locale. */
export function shelfLine(e, now = Date.now(), locale) {
  const size = e.bytes >= 1e6 ? `${(e.bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(e.bytes / 1000))} KB`, d = new Date(e.at), today = new Date(now).toDateString() === d.toDateString();
  return [e.info, size, today ? d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(', ');
}

/** env: { h, shelf, ask (src/confirm.js), open(project text) -> true when it is open and saved as the open project, so that the shelf can let go of it, say, blip }. Returns { show(), count() }. */
export function mountProjects({ h, shelf, ask, open, say, blip = () => {} }) {
  async function show() {
    document.querySelector('#projdlg')?.remove();
    const box = h('div', { class: 'opts' }), d = h('dialog', { id: 'projdlg', class: 'sheet', 'aria-labelledby': 'proj-t' }, h('h2', { id: 'proj-t' }, 'Recent projects'), box, h('div', { class: 'dact' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Close')));
    const draw = async () => {
      const list = await shelf.list(); box.textContent = '';
      if (!list.length) box.append(h('p', { class: 'note' }, 'A project comes here when another one takes its place.'));
      for (const e of list) {
        const x = h('button', { type: 'button', class: 'ib', 'aria-label': `Remove ${e.name}`, title: 'Remove', onclick: async () => { if (await ask({ title: 'Remove project', lose: [`${e.name}: ${shelfLine(e)}`], confirmLabel: 'Remove', note: 'This cannot be undone.' })) { await shelf.drop(e.id); blip(360); await draw(); } } });
        x.innerHTML = iconSvg('trash-2', 18);
        box.append(h('div', { class: 'projrow' }, h('button', { type: 'button', class: 'opt', 'data-id': e.id, onclick: async () => {
          const text = await shelf.text(e.id); if (text == null) { say(`${e.name} could not be read from this device.`); return; }
          d.close(); if (await open(text)) { await shelf.drop(e.id); blip(880); }
        } }, h('span', {}, e.name, h('small', {}, shelfLine(e)))), x));
      }
    };
    d.addEventListener('close', () => d.remove()); d.addEventListener('click', (ev) => { if (ev.target === d) d.close(); });
    document.body.append(d); await draw(); if (d.isConnected) d.showModal(); // pressed twice: the second one took its place
  }
  return { show, count: async () => (await shelf.list()).length };
}
