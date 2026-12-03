// Small pieces of the "easy to reach, simple to understand" pass that are about the page itself rather than one panel:
// the styles (ux-style.js), a visible label under each panel tab on touch, a long-press tip bubble for icon buttons (a title tooltip never
// shows on a touch screen), a prompt placeholder that always fits its line, the project name that may take two lines, one plain sentence
// on each kernel card, a "no AI" badge in the prompt panel (once, instead of on every reply) and the touch-first hint for Pick.
// main.js calls mountUx() once at boot and refresh() when the project or settings change.
import { injectUxStyle } from './ux-style.js';
import { kernelBlurb } from './labels.js';

const PANE_NAMES = { layers: 'Layers', params: 'Params', check: 'Check', loop: 'Loop', analyze: 'Analyze', ext: 'Add-ons' };

/** Cut a placeholder at a word boundary so it fits `maxPx` (measured with `measure`), ending in an ellipsis. Pure given `measure`; tested headless. */
export function fitText(text, maxPx, measure) {
  const t = String(text || '');
  if (!t || measure(t) <= maxPx) return t;
  const base = t.replace(/[….]+$/, '');
  const words = base.split(/\s+/);
  while (words.length > 1) { words.pop(); const c = words.join(' ').replace(/[,:;]+$/, '') + '…'; if (measure(c) <= maxPx) return c; }
  let w = words[0] || ''; while (w.length > 1 && measure(w + '…') > maxPx) w = w.slice(0, -1); return w + '…';
}

export function mountUx({ S, $, h, noModel, view, closeSheet, openSettings, aiLabel }) {
  injectUxStyle();
  const coarse = () => matchMedia('(pointer:coarse)').matches;

  // ── a visible label under each panel tab (shown on touch, or with Show labels)
  document.querySelectorAll('.ptabs button[data-pane]').forEach((b) => { b.dataset.name = PANE_NAMES[b.dataset.pane] || b.dataset.pane; }); // drawn by CSS (::after), so the button's own text stays empty: icons only until labels are wanted

  // ── a phone sheet has a visible close button (the grip alone is not an affordance), so the prompt and the model come back
  for (const id of ['#left', '#inspsec']) {
    const el = $(id); if (!el || el.querySelector(':scope > .sheet-close')) continue;
    const b = h('button', { class: 'sheet-close', type: 'button', 'aria-label': 'Close panel', title: 'Close panel' }, '×');
    b.addEventListener('click', () => closeSheet && closeSheet()); el.prepend(b);
  }

  // ── project name: Enter commits (it is a field that may wrap on a phone, so it is a textarea)
  const pn = $('#pname');
  if (pn) { pn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pn.blur(); } }); pn.title = pn.value || 'Project name'; }

  // ── placeholder always fits its line (never clipped mid-word)
  const ask = $('#ask'); let ctx = null, setting = false;
  const measure = (s) => { try { if (!ctx) ctx = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(ask); ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return ctx.measureText(s).width; } catch (_) { return s.length * 8; } };
  function fitPlaceholder() {
    if (!ask || setting) return;
    const full = ask.dataset.full && ask.placeholder === ask.dataset.shown ? ask.dataset.full : ask.placeholder;
    const cs = getComputedStyle(ask), avail = ask.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0) - 2;
    if (!(avail > 40)) return;
    const shown = fitText(full, avail, measure);
    ask.dataset.full = full; ask.dataset.shown = shown;
    if (shown !== ask.placeholder) { setting = true; ask.placeholder = shown; setting = false; }
    ask.title = full === shown ? '' : full;
  }
  if (ask) { new MutationObserver(fitPlaceholder).observe(ask, { attributes: true, attributeFilter: ['placeholder'] }); addEventListener('resize', fitPlaceholder); setTimeout(fitPlaceholder, 0); }

  // ── one plain sentence on each kernel card
  document.querySelectorAll('#kerneldlg .kcard').forEach((c) => {
    if (c.querySelector('.kone')) return;
    const k = kernelBlurb(c.dataset.k === 'occt' ? 'occt' : 'manifold'), kt = c.querySelector('.kt'); if (kt) kt.after(h('span', { class: 'kone', style: 'font-size:12.5px;color:var(--ink);margin:-2px 0 2px' }, k.blurb));
  });

  // ── "Pick" says tap on a touch screen
  const hint = $('#pf-hint'); if (hint) hint.textContent = coarse() ? 'Tap a part in the view…' : 'Click a part in the view…';

  // ── "no AI model": said once in the prompt panel, not on every reply
  const title = document.querySelector('.pfocus .ptitle'); let badge = null;
  if (title) { badge = h('button', { type: 'button', class: 'tag', id: 'pf-ai', style: 'margin-right:4px', onclick: () => openSettings && openSettings() }, 'No AI'); title.after(badge); }

  // ── long-press tip: hold an icon button to read its name (touch has no hover)
  const tip = h('div', { id: 'lptip', hidden: true, role: 'status' }); document.body.append(tip);
  let lp = 0, lpHide = 0, lpTarget = null, swallow = 0, lpXY = [0, 0];
  const textOf = (el) => (el.getAttribute('aria-label') || el.title || '').replace(/\s*\([^)]*\)\s*$/, '');
  const cancelLp = () => { clearTimeout(lp); lp = 0; };
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const el = e.target.closest && e.target.closest('.ib,.rbtn,.itog,.ptabs button,#ptabs button,[data-tip]'); if (!el || !textOf(el)) return;
    lpTarget = el; lpXY = [e.clientX, e.clientY]; cancelLp();
    lp = setTimeout(() => {
      lp = 0; const r = el.getBoundingClientRect(); tip.textContent = textOf(el); tip.hidden = false;
      const w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
      tip.style.top = (r.top > 70 ? r.top - tip.offsetHeight - 8 : r.bottom + 8) + 'px';
      swallow = Date.now() + 700; clearTimeout(lpHide); lpHide = setTimeout(() => { tip.hidden = true; }, 2600);
    }, 480);
  }, true);
  for (const t of ['pointerup', 'pointercancel', 'scroll']) addEventListener(t, cancelLp, true);
  addEventListener('pointermove', (e) => { if (lp && Math.hypot(e.clientX - lpXY[0], e.clientY - lpXY[1]) > 10) cancelLp(); }, true);
  // the click that ends a long press is not a tap on the button
  addEventListener('click', (e) => { if (Date.now() < swallow && lpTarget && lpTarget.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); swallow = 0; } }, true);

  // ── tablet: the left panel stays open, so the model is centred in the part of the view it leaves free
  function sideInset() {
    if (!view || !view.setSideInset) return;
    const lf = $('#left'), on = matchMedia('(pointer:coarse)').matches && matchMedia('(min-width:900px)').matches && lf && getComputedStyle(lf).display !== 'none';
    view.setSideInset(on ? Math.max(0, lf.getBoundingClientRect().right - 8) : 0);
  }
  addEventListener('resize', sideInset); setTimeout(sideInset, 0);

  function refresh() {
    if (badge) {
      const off = noModel(S.cfg), name = aiLabel ? aiLabel() : (off ? 'No AI' : S.cfg.provider);
      badge.textContent = off ? 'No AI · rules' : name; badge.dataset.ai = off ? 'rules' : S.cfg.provider;
      badge.title = (off ? 'No AI key is set, so your words are read by simple rules on this device. ' : `Requests are read by ${name}. `) + 'Tap to open Settings.'; badge.setAttribute('aria-label', badge.title);
    }
    if (pn && document.activeElement !== pn) pn.title = pn.value || 'Project name';
    fitPlaceholder(); sideInset();
  }
  refresh();
  return { refresh, fitPlaceholder };
}
