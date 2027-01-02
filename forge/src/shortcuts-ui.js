// The Shortcuts space: a dialog (#kbdlg) with a searchable table of every command, grouped by area, key caps for the current binding and a
// Change action per row. Change listens for one combination (Esc cancels), asks before taking a key another command holds, refuses browser-
// reserved combos with a plain message. Reset one row or all; export / import the changes as JSON. Bindings live in src/shortcuts.js.
import { saveFile } from '../../packages/pwa/src/save-file.js';
import { confirmDialog } from './confirm.js';
import { GROUPS, comboParts, eventCombo, comboText } from './shortcuts.js';

export function mountShortcuts({ $, h, keymap, blip = () => {}, say = () => {} }) {
  const dlg = $('#kbdlg'), body = $('#kbbody'), q = $('#kb-q'), note = $('#kb-note'), file = $('#kb-file');
  if (!dlg || !body) return { open() {} };
  const coarse = () => { try { return matchMedia('(pointer:coarse)').matches; } catch (_) { return false; } };
  let cap = null; // { id, stage: 'press' | 'conflict', combo, err }
  const setNote = (t, bad) => { note.textContent = t; note.classList.toggle('bad', !!bad); };
  const caps = (parts) => { const s = h('span', { class: 'kcaps' }); parts.forEach((p) => s.append(h('kbd', {}, p))); return s; };
  const keysCell = (c) => {
    if (c.fixed) return h('td', { class: 'kc' }, h('span', { class: 'kfixed' }, keymap.label(c.id)));
    if (cap && cap.id === c.id && cap.stage === 'press') return h('td', { class: 'kc' }, h('span', { class: 'kpress', id: 'kb-press', tabindex: '-1', role: 'status' }, 'Press keys...'));
    const b = keymap.parts(c.id);
    if (!b.length) return h('td', { class: 'kc' }, h('span', { class: 'knone' }, 'None'));
    const td = h('td', { class: 'kc' });
    b.forEach((p, i) => { if (i) td.append(h('span', { class: 'kor' }, 'or')); td.append(caps(p)); });
    return td;
  };
  const actions = (c) => {
    const td = h('td', { class: 'ka' });
    if (c.fixed) return td.append(h('span', { class: 'knone' }, 'Fixed')), td;
    const active = cap && cap.id === c.id;
    if (active) { td.append(h('button', { type: 'button', class: 'chip', 'data-act': 'none', onclick: () => { keymap.set(c.id, null); done(`${c.label}: no key.`); } }, 'None'), h('button', { type: 'button', class: 'chip', 'data-act': 'cancel', onclick: () => { cap = null; render(c.id); } }, 'Cancel')); return td; }
    if (!coarse()) td.append(h('button', { type: 'button', class: 'chip', 'data-act': 'change', 'aria-label': `Change ${c.label}`, onclick: () => start(c.id) }, 'Change'));
    if (!keymap.isDefault(c.id)) td.append(h('button', { type: 'button', class: 'chip', 'data-act': 'reset', 'aria-label': `Reset ${c.label}`, onclick: () => { keymap.reset(c.id); setNote(`${c.label} reset.`); render(); } }, 'Reset'));
    return td;
  };
  const msgRow = (c) => {
    if (!cap || cap.id !== c.id || (cap.stage === 'press' && !cap.err)) return null;
    const td = h('td', { colspan: '3' });
    if (cap.stage === 'press') td.append(h('span', { class: 'kmsg bad', role: 'alert' }, cap.err));
    else {
      const other = keymap.get(keymap.lookup(cap.combo));
      td.append(h('span', { class: 'kmsg', role: 'alert' }, `Already used by ${other ? other.label : 'another command'}. `),
        h('button', { type: 'button', class: 'chip', 'data-act': 'replace', onclick: () => { keymap.set(c.id, cap.combo, { replace: true }); done(`${c.label}: ${comboText(cap.combo)}. ${other ? other.label + ' has no key now.' : ''}`); } }, 'Replace'),
        h('button', { type: 'button', class: 'chip', 'data-act': 'cancel', onclick: () => { cap = null; render(c.id); } }, 'Cancel'));
    }
    return h('tr', { class: 'kmrow' }, td);
  };
  const done = (t) => { cap = null; keymap.capturing = false; setNote(t); render(); blip(640, 0.03); };
  const matches = (c, term) => !term || [c.label, c.group, keymap.label(c.id), c.id].join(' ').toLowerCase().includes(term);

  function render(focusId) {
    const term = q.value.trim().toLowerCase(), t = h('table', { class: 'ktable' }), rows = h('tbody');
    t.append(h('caption', { class: 'sr' }, 'Keyboard shortcuts'), h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Command'), h('th', { scope: 'col' }, 'Keys'), h('th', { scope: 'col' }, h('span', { class: 'sr' }, 'Actions')))), rows);
    let n = 0;
    for (const g of GROUPS) {
      const list = keymap.commands.filter((c) => c.group === g && matches(c, term)); if (!list.length) continue;
      rows.append(h('tr', { class: 'kgrp' }, h('th', { scope: 'colgroup', colspan: '3' }, g)));
      for (const c of list) {
        n++;
        rows.append(h('tr', { class: 'krow' + (cap && cap.id === c.id ? ' cap' : ''), 'data-cmd': c.id }, h('th', { scope: 'row' }, c.label), keysCell(c), actions(c)));
        const m = msgRow(c); if (m) rows.append(m);
      }
    }
    if (!n) rows.append(h('tr', {}, h('td', { colspan: '3', class: 'knone kempty' }, 'No match')));
    body.replaceChildren(t);
    const fid = focusId || (cap && cap.id);
    if (fid) { const r = body.querySelector(`[data-cmd="${fid}"]`); const f = cap && cap.id === fid && cap.stage === 'press' ? r && r.querySelector('#kb-press') : r && (r.querySelector('[data-act="change"]') || r.querySelector('button')); if (f) f.focus({ preventScroll: false }); }
    $('#kb-reset-all').disabled = !keymap.anyChanged();
    $('#kb-hw').hidden = !coarse();
  }
  function start(id) { cap = { id, stage: 'press' }; keymap.capturing = true; setNote(''); render(id); }
  function stop() { cap = null; keymap.capturing = false; }

  // While a row listens, every key press belongs to it: nothing reaches the app's shortcuts.
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !(cap && cap.stage === 'press')) { // keep Tab inside the dialog
      const f = [...dlg.querySelectorAll('button:not([disabled]),input:not([hidden]),[tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (f.length) { const first = f[0], last = f[f.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
      return;
    }
    if (!cap || cap.stage !== 'press') return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;
    if (e.key === 'Escape') { const id = cap.id; cap = null; keymap.capturing = false; render(id); return; }
    const combo = eventCombo(e); if (!combo) return; // a bare modifier: wait for the key
    const c = keymap.get(cap.id), r = keymap.check(cap.id, combo);
    if (r.ok) { keymap.set(cap.id, combo); done(`${c.label}: ${comboText(combo)}.`); }
    else if (r.conflict) { cap = { id: cap.id, stage: 'conflict', combo: r.combo }; keymap.capturing = false; render(c.id); const b = body.querySelector('[data-act="replace"]'); if (b) b.focus(); }
    else { cap = { id: cap.id, stage: 'press', err: r.error }; render(c.id); } // stay listening, with the reason shown
  }, true);
  dlg.addEventListener('cancel', (e) => { if (cap) { e.preventDefault(); const id = cap.id; stop(); render(id); } }); // Esc while listening only cancels the row
  dlg.addEventListener('close', () => { stop(); q.value = ''; setNote(''); });
  q.addEventListener('input', () => render());
  $('#kbclose').onclick = () => dlg.close();
  $('#kb-reset-all').onclick = async () => { if (!await confirmDialog({ title: 'Reset all keys', kind: 'reset', confirmLabel: 'Reset', lose: ['Every key you changed'], note: 'There is no undo. Export your keys first to keep them.' })) return; keymap.resetAll(); stop(); setNote('All keys reset.'); render(); };
  $('#kb-export').onclick = async () => {
    try { if (await saveFile(new Blob([keymap.exportJSON()], { type: 'application/json' }), 'forge-keys.json') !== 'cancelled') setNote('Saved forge-keys.json.'); } catch (e) { setNote('Could not save: ' + e.message); }
  };
  $('#kb-import').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files && file.files[0]; file.value = ''; if (!f) return;
    if (f.size > 100000) return setNote('That file is too large.', true);
    const r = keymap.importJSON(await f.text()); stop();
    if (r.error) setNote(r.error, true); else setNote(r.count ? `Loaded ${r.count} changed ${r.count === 1 ? 'key' : 'keys'}.` : 'Loaded: all keys at default.');
    render();
  };
  keymap.subscribe(() => { if (dlg.open && !cap) render(); });
  return { open() { if (dlg.open) return; stop(); q.value = ''; setNote(''); render(); dlg.showModal(); q.blur(); }, render };
}
