// Interface chrome: icons, tooltips with shortcuts, the tool dock (views split button with cube, projection, section),
// popovers, the kernel chip, the import sheet, the shortcut sheet and the prompt box. Behaviour that edits the project stays in main.js.
import { cutRange, secLink } from './section-link.js';
import { bloomOn } from './loop-activity.js';
import { iconSvg } from './icons.js';
import { keymap, keyLabel, tipText } from './shortcuts.js';
import { mountShortcuts } from './shortcuts-ui.js';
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

// Placeholders become toggles: [data-itoggle] a key with its icon and name (the View menu), [data-disctoggle] the switch beside a label (settings).
// Every data-* attribute is carried over (data-gz, data-mode...) so existing hooks keep working.
export function buildToggles(root = document) {
  const node = (name, size) => { const t = document.createElement('template'); t.innerHTML = iconSvg(name, size); return t.content.firstChild; };
  root.querySelectorAll('[data-itoggle]').forEach((ph) => {
    const d = ph.dataset, tip = tipText(d.tip || d.lbl || '', d.key);
    const b = iconToggle({ id: ph.id, icon: d.ic ? node(d.ic, +d.icSize || 20) : null, label: d.lbl, tip, checked: d.on === '1' });
    if (d.key) { b.dataset.tipBase = d.tip || d.lbl || ''; b.dataset.tipKey = d.key; if (d.lbl) { const k = document.createElement('kbd'); k.dataset.cmdKbd = d.key; k.textContent = keyLabel(d.key); b.append(k); } }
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
/** Something lies open over the page that Escape closes: a menu, the phone's sheets of icons, the tool tray. */
export const popIsOpen = () => [...pops].some((p) => !p.hidden) || !!document.querySelector('#hsec.open,#sbview.open,#sbitems.open,#dock.tools-open,#expm:not([hidden]),#ctxmenu:not([hidden])');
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
  addEventListener('click', (e) => { for (const p of pops) if (!p.hidden && !p.contains(e.target) && !p._anchor?.contains(e.target)) { p.hidden = true; p._anchor?.setAttribute?.('aria-expanded', 'false'); } if (!e.target.closest('#hsec,#hmore') || e.target.closest('#hsec button')) { $('#hsec').classList.remove('open'); $('#hmore').setAttribute('aria-expanded', 'false'); } }); // also once something in it was chosen: a dialog that is cancelled does not come back to an open menu
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePops(); $('#hsec').classList.remove('open'); } });

  // ── labels
  // words beside the icons: on by default on a wide desktop with a mouse (icons alone are guesses); the person's own choice in Settings wins
  const applyLabels = () => document.body.classList.toggle('labels', store.get('labels') === '1'); // icons only by default; Show labels (Settings or the More menu) adds the words
  applyLabels();
  const applyEdge = () => document.body.classList.toggle('vignette', store.get('edge') !== 'boxes'); // vignette edges by default; Settings can go back to boxes
  applyEdge();
  const applyTriad = () => document.body.classList.toggle('notriad', store.get('triad') === '0'); // the axes triad can be switched off in Settings
  applyTriad();
  const applyBloom = () => document.body.classList.toggle('bloom', bloomOn(store.get('bloom'))); // the soft glow on the Loops page: on by default, Settings can switch it off
  applyBloom();

  // ── views: the axes triad (viewkit.js) looks along an axis, its ISO corner is the default view; Centre (navigation bar) frames the selection or everything
  S.viewName = 'iso';
  env.onCamera = ({ name, az, el, frame }) => {
    if (S.ortho == null) S.ortho = false;
    S.viewName = name;
    if (env.viewkit) env.viewkit.update({ name, az, el, frame, ortho: S.ortho });
  };
  // navigation tools: what a one-pointer drag does in the viewport
  const navBtns = [...document.querySelectorAll('#rail [data-nav]')];
  env.setNav = (m) => { view.setNav(m); navBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.nav === m))); };
  navBtns.forEach((b) => b.addEventListener('click', () => { env.setNav(b.dataset.nav); blip(620); }));

  // ── projection: one Hyle toggle (on = orthographic), and Fit all
  const projUi = (o) => { const t = $('#ortho'); if (t) setTip(t, o ? 'Orthographic' : 'Perspective', 'proj'); };
  const setProj = (ortho) => { view.setOrtho(ortho); $('#ortho').checked = ortho; S.ortho = ortho; projUi(ortho); blip(620); };
  $('#ortho').addEventListener('toggle', (e) => { view.setOrtho(e.detail.checked); S.ortho = e.detail.checked; projUi(e.detail.checked); blip(620); });
  env.setProj = setProj; env.projUi = projUi;
  $('#gridtog').addEventListener('toggle', (e) => { view.setGrid(e.detail.checked); blip(620); });
  env.toggleProj = () => setProj(!S.ortho);
  $('#fit-btn').onclick = () => { env.centre ? env.centre() : view.fit(); blip(620); }; // Centre: the selection, or everything when nothing is selected

  // ── section: on/off with an inline axis and offset
  S.sec = { on: false, axis: 'z' };
  const secBtn = $('#sec-btn'), secCtl = $('#secctl'), secPos = $('#sec-pos'), secVal = $('#sec-val');
  const applySec = (reset) => {
    secBtn.checked = S.sec.on; secCtl.hidden = !S.sec.on;
    if (!S.sec.on) { view.setSection(null); secLink.current = null; secLink.notify(null); return; }
    const bb = view.getBounds(), i = 'xyz'.indexOf(S.sec.axis);
    if (reset === 'model') { // another shape is on the screen: the slider runs over what is there now, and the plane stays where it was while it still meets it
      const r = cutRange(bb.min[i], bb.max[i], { min: +secPos.min, max: +secPos.max, at: +secPos.value }); if (!r) return; secPos.min = r.min; secPos.max = r.max; secPos.value = r.at;
    } else if (reset) { secPos.min = Math.floor(bb.min[i]); secPos.max = Math.ceil(bb.max[i]); secPos.value = (+secPos.min + +secPos.max) / 2; }
    secVal.textContent = `${S.sec.axis.toUpperCase()} ${(+secPos.value).toFixed(1)}`;
    view.setSection(S.sec.axis, +secPos.value);
    secLink.current = { axis: S.sec.axis, at: +secPos.value }; secLink.notify(secLink.current); // a Heat 3D slice follows the plane
  };
  // the other way: a slice (analysis/ui.js) puts the section plane where its colours are drawn, so the two are one plane
  secLink.set = (axis, at) => {
    const bb = view.getBounds(), i = 'xyz'.indexOf(axis), lo = Math.floor(Math.min(bb.min[i], at)), hi = Math.ceil(Math.max(bb.max[i], at));
    S.sec.on = true; S.sec.axis = axis;
    secCtl.querySelectorAll('[data-axis]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.axis === axis)));
    secPos.min = lo; secPos.max = hi; secPos.value = at;
    applySec(false);
  };
  secBtn.addEventListener('click', () => { S.sec.on = secBtn.checked; applySec(true); blip(560); });
  secCtl.querySelectorAll('[data-axis]').forEach((b) => b.onclick = () => { S.sec.axis = b.dataset.axis; secCtl.querySelectorAll('[data-axis]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); applySec(true); blip(560); });
  secPos.oninput = () => applySec(false);
  env.toggleSection = () => secBtn.click();

  // ── header: phone overflow, template menu, kernel chip
  $('#hmore').onclick = (e) => { e.stopPropagation(); closePops(); const o = $('#hsec'); o.classList.toggle('open'); $('#hmore').setAttribute('aria-expanded', String(o.classList.contains('open'))); blip(520, 0.03); };
  $('#hsec').addEventListener('click', (e) => { if ((e.target.closest('button.ib') && !e.target.closest('#tmpl,#exp')) || e.target.closest('#hsec .pop .mi')) $('#hsec').classList.remove('open'); });
  const tm = $('#tmplm'); tm.append(h('div', { class: 'mh' }, 'Templates'), h('button', { class: 'mi', 'data-tmpl': 'pi-zero-2w', onclick: () => { closePops(); env.template('pi-zero-2w'); } }, 'Raspberry Pi Zero 2 W enclosure'), h('button', { class: 'mi', 'data-tmpl': 'pcb-enclosure', onclick: () => { closePops(); env.template('pcb-enclosure'); } }, 'PCB enclosure'), h('button', { class: 'mi', 'data-tmpl': 'box', onclick: () => { closePops(); env.template('box'); } }, 'Blank box and lid…'));
  $('#tmpl').onclick = (e) => { e.stopPropagation(); const phone = matchMedia('(max-width:899px)').matches; if (phone) $('#hsec').classList.remove('open'); togglePop(tm, phone ? $('#hmore') : $('#tmpl'), 'below'); }; // on a phone the "..." menu closes first and the list opens under its button: one popover at a time
  $('#kchip').onclick = () => openKernel();

  // ── import sheet
  $('#imp').onclick = () => $('#impdlg').showModal();
  $('#impclose').onclick = () => $('#impdlg').close();
  $('#imp-model').onclick = () => { $('#impdlg').close(); env.pickFile('model'); };
  $('#impasm').onclick = () => { $('#impdlg').close(); env.pickFile('assembly'); };
  $('#imp-proj').onclick = () => { $('#impdlg').close(); env.pickFile('project'); };
  $('#imp-recent').onclick = () => { $('#impdlg').close(); env.recent(); };

  // ── shortcuts space (src/shortcuts-ui.js); tooltips follow a rebind
  const sc = mountShortcuts({ $, h, keymap, blip });
  env.openShortcuts = () => { closePops(); sc.open(); };
  keymap.subscribe(() => refreshTips());

  // ── prompt: disabled until there is text; Enter sends, Shift+Enter a new line
  const ask = $('#ask'), send = $('#send'), bar = $('#promptbar'), spark = $('#spark');
  const sync = () => { send.disabled = !S.asking && !ask.value.trim(); // while the model is working the button is Stop
    ask.style.height = 'auto'; ask.style.height = Math.min(ask.scrollHeight, bar.classList.contains('open') && !bar.classList.contains('idle') ? 240 : 110) + 'px'; };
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
  // a phone: an open panel is tall only while the person types. Left alone (nothing focused for a moment) it folds to one line below 75 % of the view; the draft stays
  { let idleT = 0; const phone = matchMedia('(max-width:899px)');
    const wake = () => { clearTimeout(idleT); if (bar.classList.contains('idle')) bar.classList.remove('idle'); };
    const rest = () => { clearTimeout(idleT); idleT = setTimeout(() => { if (phone.matches && bar.classList.contains('open') && !bar.contains(document.activeElement) && !bar.matches(':active') && ask.value.trim()) { bar.classList.add('idle'); sync(); } }, 300); };
    bar.addEventListener('focusin', () => { const was = bar.classList.contains('idle'); wake(); if (was) sync(); });
    bar.addEventListener('focusout', rest); bar.addEventListener('pointerdown', () => clearTimeout(idleT), true);
    new MutationObserver(() => { if (!bar.classList.contains('open')) wake(); }).observe(bar, { attributes: true, attributeFilter: ['class'] });
    ask.addEventListener('input', wake); }
  spark.onclick = () => { setOpen(!bar.classList.contains('open')); blip(740); };
  $('#pclose').onclick = () => { setOpen(false); blip(400); };
  env.foldAsk = () => { if (bar.classList.contains('open')) setOpen(false); };
  env.openAsk = () => { if (!bar.classList.contains('open')) setOpen(true); else ask.focus(); };
  env.syncPrompt = sync; sync();

  // ── phone: the six tools are one button beside the prompt; it opens a compact flyout above the row (so the row stays one row)
  const dock = $('#dock'), dmore = $('#dock-more');
  if (dock && dmore) {
    const flyOpen = (on) => { dock.classList.toggle('tools-open', on); document.body.classList.toggle('toolsopen', on); dmore.setAttribute('aria-expanded', String(on)); }; // body.toolsopen: the empty start card steps aside (src/start-card.js)
    dmore.onclick = (e) => { e.stopPropagation(); closePops(); flyOpen(!dock.classList.contains('tools-open')); blip(740); };
    dock.addEventListener('click', (e) => { if (e.target.closest('[data-mode],[data-gz]')) flyOpen(false); });
    document.addEventListener('pointerdown', (e) => { if (dock.classList.contains('tools-open') && !e.target.closest('#dock,.pop')) flyOpen(false); }, true);
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && dock.classList.contains('tools-open')) flyOpen(false); });
    matchMedia('(max-width:599px)').addEventListener('change', () => flyOpen(false));
  }

  // ── phone: More menu
  const more = $('#moremenu'), nm = $('#n-more');
  const mi = (btn, icon, text) => { btn.textContent = ''; btn.insertAdjacentHTML('afterbegin', iconSvg(icon, 18)); btn.append(text); };
  mi($('#n-ext'), 'blocks', 'Extensions'); mi($('#n-kernel'), 'cpu', 'Geometry kernel'); mi($('#n-labels'), 'eye', 'Show labels'); mi($('#n-keys'), 'keyboard', 'Shortcuts');
  nm.onclick = (e) => { e.stopPropagation(); togglePop(more, nm, 'above'); blip(740); };
  $('#n-kernel').onclick = () => { closePops(); openKernel(); };
  $('#n-keys').onclick = () => { closePops(); env.openShortcuts(); };
  $('#n-labels').onclick = () => { store.set('labels', document.body.classList.contains('labels') ? '0' : '1'); applyLabels(); closePops(); };
  more.addEventListener('click', (e) => { if (e.target.closest('[data-sec]')) closePops(); });
  return { applyLabels, applyEdge, applyTriad, applyBloom, applySec, hydrate };
}
