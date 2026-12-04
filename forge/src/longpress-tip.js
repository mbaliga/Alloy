// Name bubble for icon-only controls. A tooltip never shows on touch, so a long press (about 450 ms) shows the control's name in a small glass
// bubble above it; with a cursor the same bubble shows on hover. The bubble goes away on release, on the next tap, on scroll and on Escape.
// The click that ends a long press is swallowed (it was not a tap on the button).
//   createTipController: pure state machine (injected timers and callbacks), tested headless in test_longpress_tip.mjs.
//   mountLongPressTip: the DOM wiring (one #lptip element, delegated listeners on the document).
export const HOLD_MS = 450, HOVER_MS = 350, MOVE_PX = 10, SWALLOW_MS = 700;

/** Pure controller. `show(target, text)` and `hide()` are supplied by the caller; `now` and the timers can be faked. */
export function createTipController({ show, hide, textOf, hoverOk = () => true, setT = setTimeout, clearT = clearTimeout, now = Date.now, holdMs = HOLD_MS, hoverMs = HOVER_MS }) {
  let timer = 0, pressing = false, target = null, xy = [0, 0], swallowUntil = 0, swallowEl = null, shown = null;
  const stop = () => { if (timer) clearT(timer); timer = 0; pressing = false; };
  const close = () => { stop(); if (shown) { shown = null; hide(); } };
  const open = (el, viaPress) => { timer = 0; pressing = false; const t = textOf(el); if (!t) return; shown = el; show(el, t); if (viaPress) { swallowUntil = now() + SWALLOW_MS; swallowEl = el; } };
  return {
    /** touch or pen goes down on `el` (null when it is not a target) */
    down(el, type, x = 0, y = 0) {
      close();
      if (type === 'mouse' || !el || !textOf(el)) return;
      target = el; xy = [x, y]; pressing = true; timer = setT(() => open(el, true), holdMs);
    },
    move(x, y) { if (timer && pressing && Math.hypot(x - xy[0], y - xy[1]) > MOVE_PX) stop(); },
    /** release or cancel: a pending press is dropped, a shown bubble goes away */
    up() { stop(); if (shown) close(); },
    /** the cursor enters or leaves a target */
    hover(el) { if (!el) return close(); if (el === shown || !hoverOk(el) || !textOf(el)) return; close(); timer = setT(() => open(el, false), hoverMs); },
    leave() { close(); },
    dismiss: close,
    /** true when this click is the end of a long press and must not reach the button */
    swallowClick(el) { if (swallowEl && now() < swallowUntil && (el === swallowEl || (swallowEl.contains && swallowEl.contains(el)))) { swallowUntil = 0; swallowEl = null; return true; } return false; },
    state: () => ({ pending: !!timer, shown: !!shown, target }),
  };
}

/** The accessible name without its shortcut, e.g. "Undo (Ctrl+Z)" -> "Undo". */
export const tipName = (el) => (el.getAttribute('aria-label') || el.dataset.ltip || el.title || '').replace(/\s*\([^)]*\)\s*$/, '');

/**
 * `selector`: every control that gets the long press. `hoverSelector`: the ones that also get the bubble on cursor hover; their native
 * `title` is moved to `data-ltip` so there is one tooltip, not two (aria-label stays).
 */
export function mountLongPressTip({ selector, hoverSelector = '' }) {
  if (typeof document === 'undefined') return null;
  let tip = document.getElementById('lptip');
  if (!tip) { tip = document.createElement('div'); tip.id = 'lptip'; tip.hidden = true; tip.setAttribute('role', 'status'); document.body.append(tip); }
  const near = (e, sel) => (e.target && e.target.closest ? e.target.closest(sel) : null);
  const place = (el, text) => {
    tip.textContent = text; tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, hh = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = (r.top > hh + 16 ? r.top - hh - 8 : r.bottom + 8) + 'px';
  };
  const c = createTipController({ show: place, hide: () => { tip.hidden = true; }, textOf: tipName, hoverOk: (el) => !!(hoverSelector && el.matches(hoverSelector)) && matchMedia('(hover:hover)').matches });
  const strip = (root) => { if (!hoverSelector) return; root.querySelectorAll?.(hoverSelector).forEach((el) => { if (el.title) { el.dataset.ltip = el.title; if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.title); el.removeAttribute('title'); } }); };
  strip(document);
  if (hoverSelector && window.MutationObserver) new MutationObserver((ms) => { for (const m of ms) { const el = m.target; if (el.nodeType === 1 && el.matches(hoverSelector) && el.title) strip(el.parentNode || document); } }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['title'] });
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { c.dismiss(); return; } c.down(near(e, selector), e.pointerType, e.clientX, e.clientY); }, true);
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => c.up(), true);
  addEventListener('scroll', () => c.dismiss(), true);
  addEventListener('pointermove', (e) => c.move(e.clientX, e.clientY), true);
  addEventListener('pointerover', (e) => { if (e.pointerType && e.pointerType !== 'mouse') return; const el = hoverSelector && near(e, hoverSelector); if (el) c.hover(el); }, true);
  addEventListener('pointerout', (e) => { if (e.pointerType && e.pointerType !== 'mouse') return; if (hoverSelector && near(e, hoverSelector) && !(e.relatedTarget && near({ target: e.relatedTarget }, hoverSelector) === near(e, hoverSelector))) c.leave(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') c.dismiss(); }, true);
  addEventListener('click', (e) => { if (c.swallowClick(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  addEventListener('contextmenu', (e) => { if (near(e, selector) && c.state().shown) e.preventDefault(); }, true);
  return c;
}
