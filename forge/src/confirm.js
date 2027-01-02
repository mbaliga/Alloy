// Confirmation dialog (never window.confirm). It names exactly what will be lost; its button carries an icon and a word for what it does,
// and is red only where something is gone for good or a step is deleted. It puts focus on Cancel, and closes on Esc or a click outside.
// "Don't ask again this session" is offered for deletes only (undo exists) and is forgotten on reload.
import { icon } from './icons.js';

const skipped = new Set();
/** What a question looks like. kind: 'delete' (the default), 'replace' (one project for another), 'lose' (going on loses something that is not kept), 'reset', 'leave', 'save'. */
const KINDS = { delete: ['triangle-alert', 'trash-2', true], lose: ['triangle-alert', 'triangle-alert', true], replace: ['arrow-right-left', 'arrow-right-left', false], reset: ['undo-2', 'undo-2', false], leave: ['circle-help', 'check', false], save: ['circle-help', 'hard-drive-download', false] };
export function confirmLook(kind = 'delete') { const [head, button, danger] = KINDS[kind] || KINDS.delete; return { head, button, danger }; }
export const confirmState = { skipped, open: 0 };
/**
 * @param {{title:string, lose:(string|string[]), head?:string, confirmLabel?:string, dontAsk?:string, note?:string, kind?:string}} o
 *   head: the line above the list, when nothing is lost by it.
 *   lose: the things that go away, one line each. dontAsk: a category key ('delete'); omit it for New, Clear and Replace, which always ask.
 * @returns {Promise<boolean>}
 */
export function confirmDialog(o) {
  if (o.dontAsk && skipped.has(o.dontAsk)) return Promise.resolve(true);
  const look = confirmLook(o.kind);
  return new Promise((resolve) => {
    const d = document.createElement('dialog'); d.className = 'sheet confirm' + (look.danger ? '' : ' soft'); d.setAttribute('role', 'alertdialog');
    const id = 'cf' + Math.random().toString(36).slice(2, 7); d.setAttribute('aria-labelledby', id + 't'); d.setAttribute('aria-describedby', id + 'd');
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const head = el('h2'); head.id = id + 't'; head.prepend(icon(look.head, 16)); head.append(' ' + o.title);
    const body = el('div', 'cfbody'); body.id = id + 'd';
    body.append(el('div', 'cfk', o.head || 'This will remove'));
    const ul = el('ul'); for (const l of [].concat(o.lose)) ul.append(el('li', '', l)); body.append(ul);
    if (o.note) body.append(el('p', 'note', o.note));
    let ask = null;
    if (o.dontAsk) { const lab = el('label', 'cfask'); ask = el('input'); ask.type = 'checkbox'; ask.id = id + 'a'; lab.append(ask, el('span', '', "Don't ask again this session")); body.append(lab); }
    const cancel = el('button', 'btn ghost', 'Cancel'); cancel.type = 'button'; cancel.dataset.act = 'cancel';
    const ok = el('button', look.danger ? 'btn danger' : 'btn', o.confirmLabel || 'Delete'); ok.type = 'button'; ok.dataset.act = 'confirm'; ok.prepend(icon(look.button, 15));
    const act = el('div', 'dact'); act.append(cancel, ok); d.append(head, body, act);
    let result = false;
    ok.onclick = () => { result = true; if (ask && ask.checked) skipped.add(o.dontAsk); d.close(); };
    cancel.onclick = () => d.close();
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => { confirmState.open--; d.remove(); resolve(result); });
    document.body.append(d); confirmState.open++; d.showModal(); cancel.focus();
  });
}
