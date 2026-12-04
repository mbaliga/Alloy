// The light/dark switch as a ripple: the new theme spreads outward from the button as a circle until it covers the screen.
// It uses the browser's View Transitions (the page is snapshotted, the theme is switched, and the new picture is revealed through a
// growing circle). Where that is missing, or the person asked for less motion, the theme simply switches. Nothing here changes what the
// theme does; `apply` is called exactly once either way.

/** The radius that reaches the farthest corner from (x, y). Pure. */
export function reachRadius(x, y, w, h) { return Math.hypot(Math.max(x, w - x), Math.max(y, h - y)); }

/** The centre of an element, or the middle of the screen when there is none. Pure given the rect. */
export function originOf(el, w, h) {
  const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
  return r && (r.width || r.height) ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: w / 2, y: h / 2 };
}

/**
 * Switch the theme with a ripple. `apply` changes the theme (synchronously). Returns a promise that settles when the effect is done.
 * env is injectable for tests: { doc, win, reduced }.
 */
export function rippleTheme(apply, origin, env = {}) {
  const doc = env.doc || document, win = env.win || window;
  const reduced = env.reduced != null ? env.reduced : !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (reduced || typeof doc.startViewTransition !== 'function') { apply(); return Promise.resolve('instant'); }
  const w = win.innerWidth, h = win.innerHeight, { x, y } = origin || { x: w / 2, y: h / 2 }, r = reachRadius(x, y, w, h);
  let vt;
  try { vt = doc.startViewTransition(() => { apply(); }); } catch (_) { apply(); return Promise.resolve('instant'); }
  const MS = Math.round(Math.min(900, Math.max(520, r * 0.9)));
  return vt.ready.then(() => {
    const root = doc.documentElement;
    root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: MS, easing: 'cubic-bezier(.22,.7,.2,1)', pseudoElement: '::view-transition-new(root)' });
    ring(doc, win, x, y, r, MS);
    return vt.finished.then(() => 'ripple');
  }, () => 'instant');
}

/** A thin bright ring that travels with the edge of the reveal, so the ripple can be seen as well as felt. */
function ring(doc, win, x, y, r, ms) {
  try {
    const el = doc.createElement('div'); el.className = 'theme-ring'; el.setAttribute('aria-hidden', 'true');
    el.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${r * 2}px;height:${r * 2}px;margin:${-r}px 0 0 ${-r}px;border-radius:50%;pointer-events:none;z-index:2147483000;border:2px solid var(--acc);opacity:.55;transform:scale(0);will-change:transform,opacity`;
    doc.body.append(el);
    const a = el.animate([{ transform: 'scale(0)', opacity: .6 }, { transform: 'scale(1)', opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.22,.7,.2,1)', fill: 'forwards' });
    a.onfinish = a.oncancel = () => el.remove();
  } catch (_) { /* decoration only */ }
}
