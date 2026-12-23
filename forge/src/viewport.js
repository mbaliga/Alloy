// Phone and tablet viewport behaviour (iPhone first, then Android; also iPad and landscape).
//
// CSS can't know three things, so this measures them and publishes them as custom properties on <html>:
//   --bot-top   the top edge of the bottom bar (tool bar, prompt, reply), so the view rail never runs under it
//   --tabs-h    the height of the bottom tab bar (it grows by the home-indicator inset on iPhone); 0 when the tabs are a side strip
//   --kb        how much of the screen the on-screen keyboard covers (iOS Safari resizes only the visual viewport, so the prompt
//               would sit behind the keyboard); body.kbd is set while it is open
// It also places the section control under the header (never over the prompt row), on <body> so no scrolling or glass parent clips it.
export function mountViewport({ $ }) {
  const root = document.documentElement;
  const last = {};
  const set = (k, v) => { if (last[k] !== v) { last[k] = v; root.style.setProperty(k, v); } };
  const bottom = $('#bottom'), tabs = $('#botstrip'), rail = $('#rail'), sec = $('#secctl');
  const px = (n) => Math.round(n) + 'px';
  let kbForce = null; // tests (and nothing else) can pin the keyboard height: Chromium has no on-screen keyboard
  const sat = () => parseFloat(getComputedStyle(root).getPropertyValue('--sat')) || 0;

  // On a small screen the rail scrolls and is the containing block of its own children (it is glass), so a flyout inside it would be
  // clipped. While a flyout is open it lives on <body>; when it closes (or the screen grows) it goes back where it was.
  const compact = () => matchMedia('(max-width:899px),(max-height:520px)').matches;
  function lift(el) { if (el.parentNode !== document.body) { el._home = { parent: el.parentNode, next: el.nextSibling }; document.body.append(el); } el.classList.add('flyout'); }
  function drop(el) { if (el._home) { el._home.parent.insertBefore(el, el._home.next); el._home = null; } el.classList.remove('flyout'); for (const k of ['position', 'left', 'right', 'top', 'bottom', 'transform']) el.style[k] = ''; }
  // The section bar is placed by itself on every screen (r18 dry0: above its status-bar button it lay over the prompt and the dock row after a Heat 3D
  // run): centred just under the header, below the first-run note when that shows there, never over the bottom row. It lives on <body> while it shows.
  function fly(el) {
    if (!el) return;
    if (el.hidden) { if (el._home) drop(el); return; }
    lift(el);
    const cs = getComputedStyle(el); if (cs.display === 'contents' || cs.display === 'none') return;
    // a glass ancestor (backdrop-filter) becomes the containing block of position:fixed, so find where "0,0" really is and offset from it
    el.style.position = 'fixed'; el.style.right = 'auto'; el.style.bottom = 'auto'; el.style.transform = 'none'; el.style.left = '0px'; el.style.top = '0px';
    const o = el.getBoundingClientRect(), w = o.width;
    let top = (document.querySelector('header') || { getBoundingClientRect: () => ({ bottom: sat() }) }).getBoundingClientRect().bottom + 6, left = Math.max(4, (innerWidth - w) / 2);
    const t = $('#offtoast'); if (t && !t.hidden && getComputedStyle(t).display !== 'none') { // an offline note holds that band (the first-run note gives way instead, src/page-tabs.js): beside it when there is room, else under it
      const r = t.getBoundingClientRect();
      if (r.width && r.left < left + w && left < r.right && r.top < top + o.height && top < r.bottom) {
        if (r.right + 8 + w <= innerWidth - 4) left = r.right + 8; else if (r.left - 8 - w >= 4) left = r.left - 8 - w; else top = r.bottom + 6;
      }
    }
    el.style.left = px(left - o.left); el.style.top = px(top - o.top);
  }
  // A phone: the section control and a result legend both sit just under the header. A legend with its own slice row (axis and position: the same section,
  // src/ext/ui.js) IS the section control there, so the separate bar steps aside and that row comes first in the legend; any other legend starts below the bar.
  function place() {
    const lg = $('#legend'), lgOn = !!lg && !lg.hidden && getComputedStyle(lg).display !== 'none';
    const sliced = compact() && lgOn && !!lg.querySelector('.lgslice'), merged = sliced && !!sec && !sec.hidden;
    document.body.classList.toggle('sec-in-legend', merged);
    document.body.classList.toggle('lg-slice', sliced); // the legend's slice row leads it whether the section is on or off
    fly(sec);
    let lgTop = '';
    if (compact() && lgOn && !merged && sec && !sec.hidden) {
      const a = sec.getBoundingClientRect(), b = lg.getBoundingClientRect();
      if (a.width && a.left < b.right && b.left < a.right && a.top < innerHeight / 2) lgTop = px(a.bottom + 6);
    }
    if (root.style.getPropertyValue('--lg-top') !== lgTop) { if (lgTop) root.style.setProperty('--lg-top', lgTop); else root.style.removeProperty('--lg-top'); }
  }

  function measure() {
    if (bottom) { const br = bottom.getBoundingClientRect(); set('--bot-top', px(br.top)); set('--bot-left', px(br.left)); } // --bot-left: where #bottom starts, because a fixed child of it is placed from there (its own transform makes it the containing block)
    let th = 0; // --tabs-h is taken from the window edge, because the bar floats inside it
    if (tabs) { const cs = getComputedStyle(tabs); if (cs.display !== 'none') { const r = tabs.getBoundingClientRect(); if (r.top > innerHeight / 2) th = innerHeight - r.top; } }
    set('--tabs-h', px(th));
    const hd = document.querySelector('header'), rc = $('#rcol');
    if (hd) set('--hdr-b', px(hd.getBoundingClientRect().bottom)); // the first row under the header: panels and the Inspector start here, so they can never overlap it
    if (rc) set('--rcol-h', px(rc.getBoundingClientRect().height));
    // a wide screen stacks the result legend above the part-size readout and above the opened reply card (both share the right column with it): r18 dry0
    const shown = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
    const st = $('#stats'), lg = $('#legend'), rp = $('#reply');
    set('--stats-b', shown(st) ? px(innerHeight - st.getBoundingClientRect().top) : '0px');
    set('--lg-h', shown(lg) ? px(lg.getBoundingClientRect().height) : '0px');
    set('--rcard-h', shown(rp) && rp.dataset.sheet === '1' ? px(rp.getBoundingClientRect().height) : '0px'); // the right column's height: the Inspector stops above it
    const vv = window.visualViewport, kb = kbForce != null ? kbForce : vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    set('--kb', px(kb)); document.body.classList.toggle('kbd', kb > 80);
    place();
  }
  let raf = 0; const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };

  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(soon); for (const e of [bottom, tabs, $('#reply'), $('#promptbar'), document.querySelector('header'), $('#rcol'), $('#stats'), $('#legend')]) if (e) ro.observe(e); }
  // the bar floats at --edge + the home-indicator inset, so its size does not change when the inset does: watch the root's own style (the insets are set there in tests) too
  if (typeof MutationObserver === 'function') new MutationObserver(soon).observe(root, { attributes: true, attributeFilter: ['style'] });
  addEventListener('resize', soon); addEventListener('orientationchange', () => setTimeout(soon, 250));
  if (window.visualViewport) { visualViewport.addEventListener('resize', soon); visualViewport.addEventListener('scroll', soon); }
  if (typeof MutationObserver === 'function') { const mo = new MutationObserver(soon); if (sec) mo.observe(sec, { attributes: true, attributeFilter: ['hidden'] }); const rp = $('#reply'); if (rp) mo.observe(rp, { attributes: true, attributeFilter: ['hidden', 'data-sheet'] }); const lg = $('#legend'); if (lg) mo.observe(lg, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true }); }

  // iOS Safari scrolls the page when an input takes focus under the keyboard: keep the app pinned
  addEventListener('focusin', () => setTimeout(() => { scrollTo(0, 0); soon(); }, 60));
  soon();
  return { measure, place, setKeyboard(px) { kbForce = px; soon(); } };
}
