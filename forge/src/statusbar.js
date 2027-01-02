// Status bar: overlays, View, the units, the kernel, theme and Settings in one strip at the bottom right. What the view shows and how it behaves
// (projection, grid, snap, section, edges, sounds) are switches with their names in the View menu. Most items are existing controls (their ids and
// handlers are in chrome.js and main.js); this module adds the View menu, the units popover, the readout, the sound switch and the phone's "..."
// sheet, which shows every one of them with its name.
import { ICONS } from './icons.js';
import { getUnits, setUnits, resetUnits, onUnits, LEN_IDS } from './units.js';
import { closePops, placePop, togglePop } from './chrome.js';

export function mountStatusBar({ $, h, blip, S, store, onUnitsChange, setSound, soundOn }) {
  const pop = $('#unitpop'), btn = $('#sb-units'), read = $('#sb-read');
  const seg = (name, opts, cur, set) => h('div', { class: 'seg', role: 'group', 'aria-label': name }, opts.map((o) => h('button', { type: 'button', class: 'ib', 'data-v': o, 'aria-pressed': String(o === cur), onclick: () => { set(o); blip(620); } }, h('span', { class: 'lb' }, o))));
  function render() {
    const u = getUnits(); pop.textContent = '';
    pop.append(
      h('div', { class: 'mh' }, 'Units'),
      h('div', { class: 'ufld' }, h('span', { class: 'ul' }, 'Length'), seg('Length unit', LEN_IDS, u.len, (v) => setUnits({ len: v }))),
      h('div', { class: 'ufld' }, h('span', { class: 'ul' }, 'Decimals'), h('span', { class: 'step' },
        h('button', { type: 'button', class: 'ib', id: 'u-dec-minus', 'aria-label': 'Fewer decimals', onclick: () => setUnits({ dec: u.dec - 1 }) }, '−'),
        h('output', { id: 'u-dec', 'aria-live': 'polite' }, String(u.dec)),
        h('button', { type: 'button', class: 'ib', id: 'u-dec-plus', 'aria-label': 'More decimals', onclick: () => setUnits({ dec: u.dec + 1 }) }, '+'))),
      h('div', { class: 'ufld' }, h('span', { class: 'ul' }, 'Angle'), seg('Angle unit', ['deg', 'rad'], u.ang, (v) => setUnits({ ang: v }))),
      h('button', { type: 'button', class: 'lnk', id: 'u-reset', onclick: () => resetUnits() }, 'Reset'));
  }
  const sync = (u) => {
    read.textContent = `${u.len} · ${u.dec ? '0.' + '0'.repeat(u.dec - 1) + '1' : '1'}`; // the unit and the smallest step it shows: mm · 0.01
    const says = `Units: ${read.textContent.replace(' · ', ', step ')}, ${u.ang}`; btn.setAttribute('aria-label', says); btn.title = says;
    if (!pop.hidden) { render(); alignPop(); }
    if (S.project && S.project.settings) S.project.settings.units = u; // exports and reports follow the project's units
    onUnitsChange && onUnitsChange(u);
  };
  pop.addEventListener('click', (e) => e.stopPropagation()); // the popover re-renders on every change; a click inside must not count as outside
  onUnits(sync); sync(getUnits());
  // aligned to the right edge of the status bar item, above it, and kept inside the window (a sheet on a phone: see panel-style.js)
  const alignPop = () => { if (pop.hidden) return; const a = btn.getBoundingClientRect(), r = pop.getBoundingClientRect(); pop.style.left = Math.max(8, Math.min(a.right - r.width, innerWidth - r.width - 8)) + 'px'; pop.style.top = Math.max(8, a.top - r.height - 8) + 'px'; pop.style.right = 'auto'; pop.style.bottom = 'auto'; };
  btn.onclick = (e) => { e.stopPropagation(); render(); const on = togglePop(pop, btn, 'above'); if (on) { render(); alignPop(); } blip(520, 0.03); };

  // sound
  const sbtn = $('#sb-sound');
  const paintSound = (on) => { sbtn.setAttribute('aria-pressed', String(on)); sbtn.querySelector('svg.ic')?.remove(); sbtn.insertAdjacentHTML('afterbegin', `<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${ICONS[on ? 'volume' : 'volume-off']}</svg>`); sbtn.dataset.on = on ? '1' : '0'; };
  sbtn.addEventListener('click', () => { const on = sbtn.getAttribute('aria-pressed') !== 'true'; setSound(on); paintSound(on); if (on) blip(620); });
  paintSound(soundOn());

  // the View menu: it stays open while switches are flipped, and goes on a press anywhere else or Escape
  const vb = $('#sb-view'), vm = $('#sbview');
  const setView = (on) => { vm.classList.toggle('open', on); vb.setAttribute('aria-expanded', String(on)); };
  vb.addEventListener('click', (e) => { e.stopPropagation(); closePops(); setView(!vm.classList.contains('open')); blip(520, 0.03); });
  document.addEventListener('pointerdown', (e) => { if (vm.classList.contains('open') && !e.target.closest('.vwrap,#secctl')) setView(false); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && vm.classList.contains('open')) { setView(false); if (vm.contains(document.activeElement)) vb.focus(); } });

  // phone: the items sit behind "..."
  const more = $('#sb-more'), items = $('#sbitems');
  const setItems = (on) => { items.classList.toggle('open', on); more.setAttribute('aria-expanded', String(on)); document.body.classList.toggle('sbopen', on); };
  more.onclick = (e) => { e.stopPropagation(); const on = !items.classList.contains('open'); if (on) { const d = document.querySelector('#dock.tools-open'); if (d) { d.classList.remove('tools-open'); document.body.classList.remove('toolsopen'); $('#dock-more')?.setAttribute('aria-expanded', 'false'); } } setItems(on); blip(520, 0.03); };
  // any press outside the status bar closes the panel before that control acts (Tools, the prompt, a dock button, the canvas): a control that stops its click from bubbling cannot leave the panel over the tool tray
  document.addEventListener('pointerdown', (e) => { if (items.classList.contains('open') && !e.target.closest('#statusbar,#unitpop,#secctl')) setItems(false); }, true);
  addEventListener('click', (e) => { if (items.classList.contains('open') && !e.target.closest('#statusbar,#unitpop,#secctl')) setItems(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && items.classList.contains('open')) setItems(false); });
  return { paintSound, render, sync };
}
