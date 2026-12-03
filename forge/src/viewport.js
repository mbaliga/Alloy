// Phone and tablet viewport behaviour (iPhone first, then Android; also iPad and landscape).
//
// CSS can't know three things, so this measures them and publishes them as custom properties on <html>:
//   --bot-top   the top edge of the bottom bar (tool bar, prompt, reply), so the view rail never runs under it
//   --tabs-h    the height of the bottom tab bar (it grows by the home-indicator inset on iPhone); 0 when the tabs are a side strip
//   --kb        how much of the screen the on-screen keyboard covers (iOS Safari resizes only the visual viewport, so the prompt
//               would sit behind the keyboard); body.kbd is set while it is open
// It also places the flyouts that belong to the rail (the section controls, the "more" panel) beside their button, because the rail
// scrolls on a short screen and a flyout inside it would be clipped.
export function mountViewport({ $ }) {
  const root = document.documentElement;
  const set = (k, v) => root.style.setProperty(k, v);
  const bottom = $('#bottom'), tabs = $('#ptabs'), rail = $('#rail'), more = $('#rail-more'), railx = $('#railx'), sec = $('#secctl'), sbtn = $('#sec-btn');
  const px = (n) => Math.round(n) + 'px';
  let kbForce = null; // tests (and nothing else) can pin the keyboard height: Chromium has no on-screen keyboard
  const sat = () => parseFloat(getComputedStyle(root).getPropertyValue('--sat')) || 0;

  // On a small screen the rail scrolls and is the containing block of its own children (it is glass), so a flyout inside it would be
  // clipped. While a flyout is open it lives on <body>; when it closes (or the screen grows) it goes back where it was.
  const compact = () => matchMedia('(max-width:899px),(max-height:520px)').matches;
  function lift(el) { if (el.parentNode !== document.body) { el._home = { parent: el.parentNode, next: el.nextSibling }; document.body.append(el); } el.classList.add('flyout'); }
  function drop(el) { if (el._home) { el._home.parent.insertBefore(el, el._home.next); el._home = null; } el.classList.remove('flyout'); for (const k of ['position', 'left', 'right', 'top', 'bottom', 'transform']) el.style[k] = ''; }
  function fly(el, anchor) {
    if (!el || !anchor) return;
    if (!compact() || el.hidden) { if (el._home) drop(el); if (!compact() || el.hidden) return; }
    lift(el);
    const cs = getComputedStyle(el); if (cs.display === 'contents') return;
    const a = anchor.getBoundingClientRect();
    // a glass ancestor (backdrop-filter) becomes the containing block of position:fixed, so find where "0,0" really is and offset from it
    el.style.position = 'fixed'; el.style.right = 'auto'; el.style.bottom = 'auto'; el.style.transform = 'none'; el.style.left = '0px'; el.style.top = '0px';
    const o = el.getBoundingClientRect(), w = o.width, h = o.height;
    const left = Math.max(4, a.left - 10 - w), top = Math.max(sat() + 8, Math.min(a.top + a.height / 2 - h / 2, innerHeight - h - 8));
    el.style.left = px(left - o.left); el.style.top = px(top - o.top);
  }
  function place() { fly(sec, sbtn); if (rail && rail.classList.contains('more')) fly(railx, more); else if (railx && railx._home) drop(railx); }

  function measure() {
    if (bottom) set('--bot-top', px(bottom.getBoundingClientRect().top));
    let th = 0;
    if (tabs) { const cs = getComputedStyle(tabs); if (cs.display !== 'none') { const r = tabs.getBoundingClientRect(); if (r.top > innerHeight / 2) th = r.height; } }
    set('--tabs-h', px(th));
    const vv = window.visualViewport, kb = kbForce != null ? kbForce : vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    set('--kb', px(kb)); document.body.classList.toggle('kbd', kb > 80);
    place();
  }
  let raf = 0; const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };

  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(soon); for (const e of [bottom, tabs, $('#reply'), $('#promptbar')]) if (e) ro.observe(e); }
  addEventListener('resize', soon); addEventListener('orientationchange', () => setTimeout(soon, 250));
  if (window.visualViewport) { visualViewport.addEventListener('resize', soon); visualViewport.addEventListener('scroll', soon); }
  if (typeof MutationObserver === 'function') { const mo = new MutationObserver(soon); if (sec) mo.observe(sec, { attributes: true, attributeFilter: ['hidden'] }); if (rail) mo.observe(rail, { attributes: true, attributeFilter: ['class'] }); }
  if (rail) rail.addEventListener('scroll', place, { passive: true });

  // the "more" panel (small screens): view list, fit, theme, kernel
  if (more) more.addEventListener('click', (e) => { e.stopPropagation(); const on = !rail.classList.contains('more'); rail.classList.toggle('more', on); more.setAttribute('aria-expanded', String(on)); soon(); });
  addEventListener('click', (e) => { if (rail && rail.classList.contains('more') && !e.target.closest('#rail,#viewpop')) { rail.classList.remove('more'); more.setAttribute('aria-expanded', 'false'); } });

  // iOS Safari scrolls the page when an input takes focus under the keyboard: keep the app pinned
  addEventListener('focusin', () => setTimeout(() => { scrollTo(0, 0); soon(); }, 60));
  soon();
  return { measure, place, setKeyboard(px) { kbForce = px; soon(); } };
}
