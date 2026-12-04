// Interface chrome: icons, tooltips with shortcuts, the tool dock (views split button with cube, projection, section),
// popovers, the kernel chip, the import sheet, the shortcut sheet and the prompt box. Behaviour that edits the project stays in main.js.
import { iconSvg } from './icons.js';
import { keymap, keyLabel, tipText } from './shortcuts.js';
import { mountShortcuts } from './shortcuts-ui.js';
import { VIEWS, nextView, viewLabel } from './viewnav.js';
import { iconToggle, discToggle } from './toggles.js';

const $ = (s, r = document) => r.querySelector(s);

// Every [data-ic] gets its Lucide icon, every [data-lbl] a text label (shown beside the icon on wide screens or with "Show labels"),
// every [data-tip] a title and aria-label naming the action and its shortcut.
export function hydrate(root = document) {
  root.querySelectorAll('[data-ic]').forEach((el) => { if (!el.querySelector(':scope > svg.ic')) el.insertAdjacentHTML('afterbegin', iconSvg(el.dataset.ic, +el.dataset.icSize || 18)); });
  root.querySelectorAll('[data-lbl]').forEach((el) => { if (!el.querySelector(':scope > .lb')) { const sp = document.createElement('span'); sp.className = 'lb'; sp.textContent = el.dataset.lbl; el.append(sp); } });
  root.querySelectorAll('[data-tip]').forEach((el) => setTip(el, el.dataset.tip, el.dataset.key));
}
export function setTip(el, text, keyId) { const t = tipText(text, keyId); el.title = t; el.setAttribute('aria-label', t); if (keyId) { el.dataset.tipBase = text; el.dataset.tipKey = keyId; } }
// After a rebind: every tooltip that names a key, and every key cap beside a command, shows the current binding.
export function refreshTips(root = document) {
  root.querySelectorAll('[data-tip-key]').forEach((el) => setTip(el, el.dataset.tipBase, el.dataset.tipKey));
  root.querySelectorAll('[data-cmd-kbd]').forEach((el) => { el.textContent = keyLabel(el.dataset.cmdKbd); });
}
export function setIcon(el, name, size = 18) { const old = el.querySelector(':scope > svg.ic'); const t = document.createElement('template'); t.innerHTML = iconSvg(name, size); if (old) old.replaceWith(t.content.firstChild); else el.prepend(t.content.firstChild); }

// Placeholders become Hyle toggles: [data-itoggle] the disc under its icon (the view rail), [data-disctoggle] the disc beside a label (settings).
// Every data-* attribute is carried over (data-gz, data-mode...) so existing hooks keep working.
export function buildToggles(root = document) {
  const node = (name, size) => { const t = document.createElement('template'); t.innerHTML = iconSvg(name, size); return t.content.firstChild; };
  root.querySelectorAll('[data-itoggle]').forEach((ph) => {
    const d = ph.dataset, tip = tipText(d.tip || d.lbl || '', d.key);
    const b = iconToggle({ id: ph.id, icon: d.ic ? node(d.ic, +d.icSize || 20) : null, label: d.lbl, tip, checked: d.on === '1' });
    if (d.key) { b.dataset.tipBase = d.tip || d.lbl || ''; b.dataset.tipKey = d.key; }
    for (const [k, v] of Object.entries(d)) if (!['itoggle', 'ic', 'icSize', 'lbl', 'tip', 'key', 'on'].includes(k)) b.dataset[k] = v;
    ph.replaceWith(b);
  });
  root.querySelectorAll('[data-disctoggle]').forEach((ph) => {
    const d = ph.dataset, w = document.createElement('span'); w.className = 'dwrap';
    const b = discToggle({ id: ph.id, label: d.lbl, tip: d.tip, negative: d.negative === '1', checked: d.on === '1' });
    const l = document.createElement('span'); l.className = 'l'; l.textContent = d.lbl; w.append(b, l); ph.replaceWith(w);
  });
}
// Popover helper: opens above/below an anchor, closes on outside click and Escape.
const pops = new Set();
export function closePops(except) { for (const p of pops) if (p !== except && !p.hidden) { p.hidden = true; p._anchor?.setAttribute('aria-expanded', 'false'); } }
export function placePop(pop, anchor, where = 'above') {
  if (pop.parentElement !== document.body) document.body.append(pop); pop._anchor = anchor; pops.add(pop); pop.hidden = false; anchor.setAttribute?.('aria-expanded', 'true');
  const a = anchor.getBoundingClientRect(), r = pop.getBoundingClientRect();
  if (where === 'left') { // beside a vertical rail: to the left of the anchor, centred on it
    pop.style.left = Math.max(8, a.left - r.width - 10) + 'px'; pop.style.top = Math.max(8, Math.min(a.top + a.height / 2 - r.height / 2, innerHeight - r.height - 8)) + 'px';
    pop.style.right = 'auto'; pop.style.bottom = 'auto'; return;
  }
  pop.style.left = Math.max(8, Math.min(a.left + a.width / 2 - r.width / 2, innerWidth - r.width - 8)) + 'px';
  pop.style.top = (where === 'above' ? Math.max(8, a.top - r.height - 8) : Math.min(innerHeight - r.height - 8, a.bottom + 8)) + 'px';
  pop.style.right = 'auto'; pop.style.bottom = 'auto';
}
export const togglePop = (pop, anchor, where) => { if (!pop.hidden) { closePops(); return false; } closePops(pop); placePop(pop, anchor, where); return true; };

export function mountChrome(env) {
  const { S, view, h, blip, setMode, openKernel, store } = env;
  hydrate();
  addEventListener('click', (e) => { for (const p of pops) if (!p.hidden && !p.contains(e.target) && !p._anchor?.contains(e.target)) { p.hidden = true; p._anchor?.setAttribute?.('aria-expanded', 'false'); } if (!e.target.closest('#hsec,#hmore')) $('#hsec').classList.remove('open'); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePops(); $('#hsec').classList.remove('open'); } });

  // ── labels
  // words beside the icons: on by default on a wide desktop with a mouse (icons alone are guesses); the person's own choice in Settings wins
  const applyLabels = () => document.body.classList.toggle('labels', store.get('labels') === '1'); // icons only by default; Show labels (Settings or the More menu) adds the words
  applyLabels();

  // ── views: split button + popover with every standard view, Fit and a small view cube
  const face = $('#view-face'), pop = $('#viewpop');
  const ICON = Object.fromEntries(VIEWS.map((v) => [v.id, v.icon]));
  pop.append(h('div', { class: 'vrow' },
    h('div', { class: 'vgrid' }, VIEWS.map((v) => { const b = h('button', { class: 'vitem', 'data-view': v.id, onclick: () => env.setView(v.id) }, h('kbd', { 'data-cmd-kbd': 'v-' + v.id }, keyLabel('v-' + v.id))); setTip(b, `${v.label} view`, 'v-' + v.id); b.prepend(...[(() => { const t = document.createElement('template'); t.innerHTML = iconSvg(v.icon, 16); return t.content.firstChild; })(), v.label]); return b; })),
    ),
    h('div', { class: 'vfoot' }, (() => { const b = h('button', { class: 'vitem', id: 'v-fit', onclick: () => { view.fit(); blip(620); } }, 'Fit all', h('kbd', { 'data-cmd-kbd': 'fit' }, keyLabel('fit'))); setTip(b, 'Fit all', 'fit'); const t = document.createElement('template'); t.innerHTML = iconSvg('maximize', 16); b.prepend(t.content.firstChild); return b; })()));
  S.viewName = 'iso';
  env.onCamera = ({ name, az, el }) => {
    if (S.ortho == null) S.ortho = false;
    S.viewName = name;
    $('#vf-name').textContent = viewLabel(name);
    face.dataset.view = name;
    if (env.viewkit) env.viewkit.update({ name, az, el, ortho: S.ortho });
    pop.querySelectorAll('[data-view]').forEach((b) => { if (b.dataset.view === name) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  };
  face.onclick = (e) => { e.stopPropagation(); togglePop(pop, face, 'left'); blip(520, 0.03); }; // Look at: the view menu
  pop.addEventListener('click', (e) => { if (e.target.closest('.vitem')) closePops(); });
  // navigation tools: what a one-pointer drag does in the viewport
  const navBtns = [...document.querySelectorAll('#rail [data-nav]')];
  env.setNav = (m) => { view.setNav(m); navBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.nav === m))); };
  navBtns.forEach((b) => b.addEventListener('click', () => { env.setNav(b.dataset.nav); blip(620); }));

  // ── projection: one Hyle toggle (on = orthographic), and Fit all
  const projUi = (o) => { $('#ortho').dataset.sb = o ? 'ORTH' : 'PERSP'; const k = $('#vk-proj'); if (k) { k.dataset.sb = o ? 'ORTH' : 'PERSP'; k.setAttribute('aria-pressed', String(o)); } };
  const setProj = (ortho) => { view.setOrtho(ortho); $('#ortho').checked = ortho; S.ortho = ortho; projUi(ortho); blip(620); };
  $('#ortho').addEventListener('toggle', (e) => { view.setOrtho(e.detail.checked); S.ortho = e.detail.checked; projUi(e.detail.checked); blip(620); });
  env.setProj = setProj; env.projUi = projUi;
  $('#gridtog').addEventListener('toggle', (e) => { view.setGrid(e.detail.checked); blip(620); });
  env.toggleProj = () => setProj(!S.ortho);
  $('#fit-btn').onclick = () => { view.fit(); blip(620); };

  // ── section: on/off with an inline axis and offset
  S.sec = { on: false, axis: 'z' };
  const secBtn = $('#sec-btn'), secCtl = $('#secctl'), secPos = $('#sec-pos'), secVal = $('#sec-val');
  const applySec = (reset) => {
    secBtn.checked = S.sec.on; secCtl.hidden = !S.sec.on;
    if (!S.sec.on) { view.setSection(null); return; }
    const bb = view.getBounds(), i = 'xyz'.indexOf(S.sec.axis);
    if (reset) { secPos.min = Math.floor(bb.min[i]); secPos.max = Math.ceil(bb.max[i]); secPos.value = (+secPos.min + +secPos.max) / 2; }
    secVal.textContent = `${S.sec.axis.toUpperCase()} ${(+secPos.value).toFixed(1)}`;
    view.setSection(S.sec.axis, +secPos.value);
  };
  secBtn.addEventListener('click', () => { S.sec.on = secBtn.checked; applySec(true); blip(560); });
  secCtl.querySelectorAll('[data-axis]').forEach((b) => b.onclick = () => { S.sec.axis = b.dataset.axis; secCtl.querySelectorAll('[data-axis]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); applySec(true); blip(560); });
  secPos.oninput = () => applySec(false);
  env.toggleSection = () => secBtn.click();

  // ── header: phone overflow, template menu, kernel chip
  $('#hmore').onclick = (e) => { e.stopPropagation(); const o = $('#hsec'); o.classList.toggle('open'); $('#hmore').setAttribute('aria-expanded', String(o.classList.contains('open'))); blip(520, 0.03); };
  $('#hsec').addEventListener('click', (e) => { if ((e.target.closest('button.ib') && !e.target.closest('#tmpl,#exp')) || e.target.closest('#hsec .pop .mi')) $('#hsec').classList.remove('open'); });
  const tm = $('#tmplm'); tm.append(h('div', { class: 'mh' }, 'Templates'), h('button', { class: 'mi', 'data-tmpl': 'pi-zero-2w', onclick: () => { closePops(); env.template('pi-zero-2w'); } }, 'Raspberry Pi Zero 2 W enclosure'), h('button', { class: 'mi', 'data-tmpl': 'pcb-enclosure', onclick: () => { closePops(); env.template('pcb-enclosure'); } }, 'PCB enclosure'));
  $('#tmpl').onclick = (e) => { e.stopPropagation(); const phone = matchMedia('(max-width:899px)').matches; if (phone) $('#hsec').classList.remove('open'); togglePop(tm, phone ? $('#hmore') : $('#tmpl'), 'below'); }; // on a phone the "..." menu closes first and the list opens under its button: one popover at a time
  $('#kchip').onclick = () => openKernel();

  // ── import sheet
  $('#imp').onclick = () => $('#impdlg').showModal();
  $('#impclose').onclick = () => $('#impdlg').close();
  $('#imp-model').onclick = () => { $('#impdlg').close(); env.pickFile('model'); };
  $('#impasm').onclick = () => { $('#impdlg').close(); env.pickFile('assembly'); };
  $('#imp-proj').onclick = () => { $('#impdlg').close(); env.pickFile('project'); };

  // ── shortcuts space (src/shortcuts-ui.js); tooltips follow a rebind
  const sc = mountShortcuts({ $, h, keymap, blip });
  env.openShortcuts = () => { closePops(); sc.open(); };
  keymap.subscribe(() => refreshTips());

  // ── prompt: disabled until there is text; Enter sends, Shift+Enter a new line
  const ask = $('#ask'), send = $('#send'), bar = $('#promptbar'), spark = $('#spark');
  const sync = () => { send.disabled = !ask.value.trim(); ask.style.height = 'auto'; ask.style.height = Math.min(ask.scrollHeight, bar.classList.contains('open') ? 240 : 110) + 'px'; };
  ask.addEventListener('input', sync);
  ask.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (ask.value.trim()) env.send(); }
    else if (e.key === 'Escape' && bar.classList.contains('open')) { e.preventDefault(); setOpen(false); }
  });
  // The sparkle opens the prompt as a full panel above the tool bar: a roomy box, and Pick / Select to focus the request on one part.
  const setOpen = (on) => {
    bar.classList.toggle('open', on); $('#barrow').classList.toggle('askopen', on); $('#pfocus').hidden = !on; spark.setAttribute('aria-expanded', String(on)); ask.rows = on ? 4 : 1;
    setTip(spark, on ? 'Collapse the prompt' : 'Ask Forge: open the full panel');
    if (on) { env.askFocus && env.askFocus.onOpen(); ask.focus(); } else env.askFocus && env.askFocus.onClose();
    sync();
  };
  spark.onclick = () => { setOpen(!bar.classList.contains('open')); blip(740); };
  $('#pclose').onclick = () => { setOpen(false); blip(400); };
  env.openAsk = () => { if (!bar.classList.contains('open')) setOpen(true); else ask.focus(); };
  env.syncPrompt = sync; sync();

  // ── phone: More menu
  const more = $('#moremenu'), nm = $('#n-more');
  const mi = (btn, icon, text) => { btn.textContent = ''; btn.insertAdjacentHTML('afterbegin', iconSvg(icon, 18)); btn.append(text); };
  mi($('#n-ext'), 'blocks', 'Extensions'); mi($('#n-kernel'), 'cpu', 'Geometry kernel'); mi($('#n-labels'), 'eye', 'Show labels'); mi($('#n-keys'), 'keyboard', 'Shortcuts');
  nm.onclick = (e) => { e.stopPropagation(); togglePop(more, nm, 'above'); blip(740); };
  $('#n-kernel').onclick = () => { closePops(); openKernel(); };
  $('#n-keys').onclick = () => { closePops(); env.openShortcuts(); };
  $('#n-labels').onclick = () => { store.set('labels', document.body.classList.contains('labels') ? '0' : '1'); applyLabels(); closePops(); };
  more.addEventListener('click', (e) => { if (e.target.closest('[data-sec]')) closePops(); });
  return { applyLabels, applySec, hydrate };
}
