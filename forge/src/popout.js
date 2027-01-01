// Pop-out windows: the five pages (MODEL, LOOPS, ANALYSIS, REPORTS, RENDER) are tabs in the page bar; any UNSELECTED tab can be dragged out of the bar and becomes a WINDOW over the
// current page. The window IS the tab, popped out: Pop in docks it back into the bar. The selected page is always the main surface, so a popped page is never the
// selected one (selecting a popped tab pops it in). At most two windows are open on a desktop (two of the unselected pages); under 700 px a popped tab is a docked
// half-height sheet above the bar instead of a free window. The geometry of each window is remembered per page (af.popout; the old af.loopwin is read once).
// Content moves, it is never copied: MODEL re-seats the one viewport (#vp, one WebGL context) over the window body, ANALYSIS moves #p-analyze, REPORTS moves #p-reports, LOOPS moves #loopsurf.
// Pure helpers are exported for headless tests; everything that needs the DOM is inside mountPopout().
import { iconSvg } from './icons.js';
import { renderEnabled } from './render/flag.js';
export const PAGES = ['design', 'loops', 'analysis', ...(renderEnabled() ? ['render'] : []), 'reports']; // the page bar's order (final): Model, Loops, Analysis, Render, Reports (Render next to Analysis)
export const NAME = { design: 'Model', loops: 'Loops', analysis: 'Analysis', reports: 'Reports', render: 'Render' };
export const WIN_MIN = { w: 280, h: 220 };

/** Keep a window rect inside the surface (W x H). The window never leaves the page and never gets smaller than WIN_MIN (unless the page is). */
export function clampRect(r, W, H, { pad = 8, min = WIN_MIN, reserveR = 0, padTop = pad } = {}) {
  const maxW = Math.max(120, W - 2 * pad - reserveR), maxH = Math.max(120, H - padTop - pad);
  const w = Math.min(Math.max(r.w, Math.min(min.w, maxW)), maxW), h = Math.min(Math.max(r.h, Math.min(min.h, maxH)), maxH);
  const x = Math.min(Math.max(r.x, pad), Math.max(pad, W - pad - reserveR - w)), y = Math.min(Math.max(r.y, padTop), Math.max(padTop, H - pad - h));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}
/** The default window: bottom right, clear of the right column. */
export const defaultRect = (W, H, { reserveR = 0, pad = 8, padTop = pad } = {}) => clampRect({ x: W, y: H, w: Math.min(520, Math.round(W * 0.4)), h: Math.min(380, Math.round(H * 0.5)) }, W, H, { pad, reserveR, padTop });
/** Where each page's window opens the first time (the windows must not sit exactly on one another). */
export function firstRect(page, W, H, o = {}) {
  const base = defaultRect(W, H, o);
  if (page === 'analysis') return clampRect({ x: W, y: 0, w: Math.min(480, Math.round(W * 0.38)), h: Math.min(560, Math.round(H * 0.8)) }, W, H, o);
  if (page === 'reports') return clampRect({ x: Math.round(W * 0.3), y: 0, w: Math.min(520, Math.round(W * 0.42)), h: Math.min(600, Math.round(H * 0.85)) }, W, H, o);
  if (page === 'loops') return clampRect({ x: Math.round(W * 0.12), y: H, w: Math.min(560, Math.round(W * 0.46)), h: Math.min(400, Math.round(H * 0.55)) }, W, H, o);
  return base;
}
/** What the stored rect was, or null. */
export function parseWin(text) { try { const v = JSON.parse(text); if (v && ['x', 'y', 'w', 'h'].every((k) => typeof v[k] === 'number' && isFinite(v[k]))) return { x: v.x, y: v.y, w: v.w, h: v.h, state: v.state === 'min' || v.state === 'closed' ? v.state : 'open' }; } catch (_) { /* none stored */ } return null; }
/** The stored state of all windows: { out: [pages], rect: {page: rect}, min: {page: bool}, dflt: bool }. The old af.loopwin (the Loops page's model window) is the Model window's rect. */
export function parseState(text, legacy) {
  const st = { out: [], rect: {}, min: {}, dflt: false, noModel: false, auto: false };
  try {
    const v = JSON.parse(text);
    if (v && typeof v === 'object') {
      for (const p of PAGES) { const r = v.rect && v.rect[p]; if (r && ['x', 'y', 'w', 'h'].every((k) => typeof r[k] === 'number' && isFinite(r[k]))) st.rect[p] = { x: r.x, y: r.y, w: r.w, h: r.h }; if (v.min && v.min[p] === true) st.min[p] = true; }
      st.out = (Array.isArray(v.out) ? v.out : []).filter((p, i, a) => PAGES.includes(p) && a.indexOf(p) === i).slice(0, 2); st.dflt = v.dflt === true; st.noModel = v.noModel === true; st.auto = v.auto === true && st.out.includes('design');
      return st;
    }
  } catch (_) { /* nothing stored */ }
  const old = parseWin(legacy); // first run after the change: the Loops page's model window carries over
  if (old) { st.rect.design = { x: old.x, y: old.y, w: old.w, h: old.h }; if (old.state === 'open') st.out = ['design']; st.dflt = true; }
  return st;
}

export const POPOUT_CSS = `
/* POP-OUT WINDOWS (docs/STYLE.md "Pages and pop-out"): a glass frame; the title bar drags it, the corner grip resizes it, Pop in docks it back into the page bar. */
.pw{--pw-bg:rgba(var(--pal-glass-base-rgb),.95);position:fixed;z-index:8;display:flex;flex-direction:column;box-sizing:border-box;border-radius:var(--bar-r,16px);border:1px solid color-mix(in srgb,var(--quiet) 40%,transparent);box-shadow:0 10px 34px rgba(0,0,0,.36);overflow:hidden;color:var(--ink)}
.pw[hidden]{display:none}
.pw-bar{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 12px;min-height:40px;box-sizing:border-box;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;background:var(--pw-bg);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
.pw-bar:active{cursor:grabbing}
.pw-bar:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
.pw-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 var(--t-2) var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--dim)}
.pw-title b{color:var(--acc);font-weight:700}
.pw-x{display:contents}
.pw-x select{max-width:42%;min-height:30px;border-radius:var(--item-r);border:1px solid color-mix(in srgb,var(--quiet) 45%,transparent);background:var(--glass2);color:var(--ink);font:var(--t-2) var(--mono);padding:0 6px}
.pw-bar button{display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:32px;padding:0;border:0;border-radius:var(--item-r);background:transparent;color:var(--dim);font:700 var(--t-5) var(--mono);cursor:pointer}
.pw-bar button:hover{color:var(--ink);background:var(--glass2)}
.pw-bar button:focus-visible,.pw-x select:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.pw-body{position:relative;flex:1;min-height:80px;overflow:auto;background:var(--pw-bg);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
.pw[data-page=design] .pw-body{background:transparent;backdrop-filter:none;-webkit-backdrop-filter:none;overflow:hidden}
.pw[data-page=loops] .pw-body{overflow:hidden;padding:0}
.pw[data-page=analysis] .pw-body,.pw[data-page=reports] .pw-body,.pw[data-page=render] .pw-body{padding:12px var(--pad-x,12px)}
.pw-foot{background:var(--pw-bg);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
.pw-foot:empty,.pw-foot[hidden],.pw-x[hidden]{display:none}
.pw-grip{position:absolute;right:0;bottom:0;width:22px;height:22px;cursor:nwse-resize;touch-action:none;z-index:2;background:linear-gradient(135deg,transparent 55%,color-mix(in srgb,var(--quiet) 80%,transparent) 55% 62%,transparent 62% 72%,color-mix(in srgb,var(--quiet) 80%,transparent) 72% 79%,transparent 79%)}
.pw.min .pw-body,.pw.min .pw-foot,.pw.min .pw-grip{display:none}
/* on the Model page the sheet ends above the prompt and dock row, as the docked Model sheet does (--bot-top is that row's top edge), however it was opened */
body:not([data-page=analysis]):not([data-page=loops]):not([data-page=reports]) .pw.sheet{bottom:calc(var(--vh,100vh) - var(--bot-top,100vh) + var(--gap,6px));max-height:calc(var(--bot-top,100vh) - var(--hdr-b,56px) - 2 * var(--gap,6px))}
.pw.min{height:auto!important}
.pw.sheet{left:var(--edge,10px)!important;right:var(--edge,10px)!important;top:auto!important;width:auto!important;bottom:calc(var(--tabs-h,0px) + var(--gap,6px));max-height:calc(var(--vh,100vh) - var(--hdr-b,56px) - var(--tabs-h,0px) - 2 * var(--gap,6px));z-index:10;border-radius:var(--bar-r,18px)}
.pw.sheet .pw-bar{cursor:grab}.pw.sheet .pw-grip{display:none}
/* a window dragged over the page bar: its tab is the drop target */
.pgtabs button[data-drop=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 22%,transparent);box-shadow:inset 0 0 0 2px var(--acc)}
body.pw-docking #ptabs{outline:1px dashed color-mix(in srgb,var(--acc) 50%,transparent);outline-offset:3px;border-radius:var(--bar-r,20px)}
body.light .pw{--pw-bg:rgba(var(--pal-pop-light-rgb),.96)}
/* the page bar: a popped tab keeps its place, with a ring and a dot (the window is the tab, popped out) */
.pgtabs button[data-popped=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 10%,transparent);box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--acc) 55%,transparent)}
.pgtabs button[data-popped=true]::before{content:"";position:absolute;left:5px;top:5px;width:6px;height:6px;border-radius:50%;background:var(--acc)}
.pgtabs button:not([aria-selected=true]){touch-action:none}
.pt-ghost{position:fixed;z-index:30;pointer-events:none;display:inline-flex;align-items:center;gap:8px;height:var(--ctl,40px);padding:0 16px;border-radius:var(--tab-r,14px);background:var(--panel);border:1px solid var(--acc);box-shadow:0 10px 30px rgba(0,0,0,.4);color:var(--acc);font:700 var(--t-2) var(--mono);letter-spacing:.1em;text-transform:uppercase;transform:translate(-50%,-50%)}
body.pt-dragging #ptabs{outline:1px dashed color-mix(in srgb,var(--acc) 50%,transparent);outline-offset:3px;border-radius:var(--bar-r,20px)}
@media(pointer:coarse){.pw-bar button,.pw-x select{min-width:44px;min-height:44px}.pw-bar{min-height:48px}}
@media(prefers-reduced-motion:no-preference){.pw{animation:pwIn .16s ease-out}}
@keyframes pwIn{from{opacity:0}}
`;

export function mountPopout({ S, $, h, store, view, blip, adapters = {}, onChange }) {
  if (!document.getElementById('popout-style')) { const st = document.createElement('style'); st.id = 'popout-style'; st.textContent = POPOUT_CSS; document.head.append(st); }
  const st = parseState(store.get('popout'), store.get('loopwin'));
  const sheet = () => matchMedia('(max-width:699px)').matches || matchMedia('(pointer:coarse) and (max-height:520px)').matches; // a phone, held either way, gets the docked sheet
  const wide = () => matchMedia('(min-width:900px)').matches;
  const root = document.documentElement, cssPx = (n, d) => parseFloat(getComputedStyle(root).getPropertyValue(n)) || d;
  let padTopFn = () => 8, selected = () => 'design', zTop = 8, vpStyle = null, seated = false;
  const wins = {}, hidden = {}, auto = {};
  const vp = $('#vp');
  const save = () => store.set('popout', JSON.stringify({ out: st.out, rect: st.rect, min: st.min, dflt: st.dflt, noModel: st.noModel, auto: st.auto }));
  const ic = (name) => { const t = document.createElement('template'); t.innerHTML = iconSvg(name, 16); return t.content.firstChild; };

  // ---- the surface: the area between the header and the page bar (a window never covers either)
  const area = () => { const top = cssPx('--hdr-b', 56), tabs = cssPx('--tabs-h', 0); return { top, W: innerWidth, H: Math.max(160, innerHeight - top - tabs) }; };
  const reserve = () => { if (!wide()) return 0; const rc = $('#rcol'); return (rc && rc.offsetWidth ? rc.offsetWidth : 60) + cssPx('--edge', 16) + 8; };
  const opts = () => ({ reserveR: reserve(), padTop: padTopFn() });

  // ---- one window per page, built once, shown while the page is popped out
  function build(page) {
    const title = h('span', { class: 'pw-title' }), extra = h('span', { class: 'pw-x', hidden: true }), foot = h('div', { class: 'pw-foot', role: 'status' });
    const min = h('button', { type: 'button', class: 'pw-min', 'aria-label': `Minimise the ${NAME[page]} window`, title: 'Minimise (Esc)', onclick: () => setMin(page, !st.min[page]) }, '–');
    const pin = h('button', { type: 'button', class: 'pw-in', 'aria-label': `Pop ${NAME[page]} in`, title: 'Pop in', onclick: () => { popIn(page); const t = $('#' + tabId(page)); if (t) t.focus(); } });
    pin.append(ic('panel-bottom'));
    const bar = h('div', { class: 'pw-bar', tabindex: 0, role: 'group', 'aria-label': `${NAME[page]} window. Arrows move it, Shift and arrows resize it, Escape minimises it.` }, title, extra, min, pin);
    const body = h('div', { class: 'pw-body' }), grip = h('div', { class: 'pw-grip', 'aria-hidden': 'true' });
    const el = h('section', { class: 'pw', id: 'pw-' + page, 'data-page': page, role: 'dialog', 'aria-label': NAME[page], 'aria-modal': 'false', hidden: true }, bar, body, foot, grip);
    document.body.append(el);
    const w = { page, el, title, extra, foot, bar, body, grip, min, pin, custom: null };
    // drag by the title bar, resize by the grip, or from the keyboard
    let d = null;
    // Dragging the bar over the page tab strip makes the matching tab a drop target; letting go there docks the window (pop in). Phone: the sheet follows the finger downward;
    // 48 px down or over the strip docks it. Escape during a drag puts everything back.
    const strip = () => $('#ptabs'), tabEl = () => $('#' + tabId(page));
    const overStrip = (e) => { const s = strip(); if (!s) return false; const r = s.getBoundingClientRect(); return e.clientX >= r.left - 4 && e.clientX <= r.right + 4 && e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6; };
    const mark = (on) => { const t = tabEl(); if (t) { if (on) t.setAttribute('data-drop', 'true'); else t.removeAttribute('data-drop'); } document.body.classList.toggle('pw-docking', !!on); };
    const endDrag = () => { d = null; mark(false); document.removeEventListener('keydown', esc, true); el.style.transform = ''; };
    const esc = (e) => { if (e.key !== 'Escape' || !d) return; e.stopPropagation(); e.preventDefault(); if (d.kind === 'move') st.rect[page] = d.r; try { bar.releasePointerCapture(d.id); } catch (_) { /* gone */ } endDrag(); place(page); save(); };
    bar.addEventListener('pointerdown', (e) => {
      raise(page); if (e.target.closest('button,select') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      d = { x: e.clientX, y: e.clientY, r: { ...st.rect[page] }, kind: sheet() ? 'sheet' : 'move', id: e.pointerId, over: false, dy: 0 }; document.addEventListener('keydown', esc, true);
      try { bar.setPointerCapture(e.pointerId); } catch (_) { /* the drag still follows the pointer over the bar */ }
    });
    grip.addEventListener('pointerdown', (e) => { raise(page); if (sheet()) return; e.stopPropagation(); d = { x: e.clientX, y: e.clientY, r: { ...st.rect[page] }, kind: 'size', id: e.pointerId }; try { grip.setPointerCapture(e.pointerId); } catch (_) { /* as above */ } });
    const mv = (e) => {
      if (!d || e.pointerId !== d.id) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (d.kind === 'sheet') { d.dy = Math.max(0, dy); el.style.transform = d.dy ? `translateY(${d.dy}px)` : ''; d.over = overStrip(e); mark(d.over || d.dy >= 48); if (page === 'design') seat(); return; }
      st.rect[page] = { ...st.rect[page], ...(d.kind === 'move' ? { x: d.r.x + dx, y: d.r.y + dy } : { w: d.r.w + dx, h: d.r.h + dy }) }; place(page);
      if (d.kind === 'move') { d.over = overStrip(e); mark(d.over); }
    };
    const up = (e) => {
      if (!d || e.pointerId !== d.id) return;
      const dock = d.kind === 'sheet' ? (overStrip(e) || d.dy >= 48) : d.kind === 'move' && overStrip(e), cancelled = e.type === 'pointercancel';
      if (cancelled && d.kind === 'move') st.rect[page] = d.r;
      endDrag();
      if (dock && !cancelled) { popIn(page); const t = tabEl(); if (t) t.focus({ preventScroll: true }); return; }
      place(page); save();
    };
    for (const t of [bar, grip]) { t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up); }
    el.addEventListener('pointerdown', () => raise(page), true);
    bar.addEventListener('keydown', (e) => {
      const dd = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; if (!dd || sheet()) return; e.preventDefault();
      st.rect[page] = e.shiftKey ? { ...st.rect[page], w: st.rect[page].w + dd[0], h: st.rect[page].h + dd[1] } : { ...st.rect[page], x: st.rect[page].x + dd[0], y: st.rect[page].y + dd[1] }; place(page); save();
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest('select,input,textarea')) { e.stopPropagation(); setMin(page, true); const t = $('#' + tabId(page)); if (t) t.focus(); } });
    return w;
  }
  const tabId = (p) => ({ design: 'pt-design', loops: 'pt-loops', analysis: 't-an', reports: 'pt-reports', render: 'pt-render' }[p]);
  for (const p of PAGES) wins[p] = build(p);
  const isOut = (p) => st.out.includes(p);
  function titleOf(p) { return p === 'design' ? (S.project && S.project.name) || '' : ''; }
  function paintTitle(p) { const w = wins[p]; if (w.custom != null) { w.title.textContent = w.custom; w.title.title = w.custom; return; } w.title.textContent = ''; w.title.append(h('b', {}, NAME[p]), titleOf(p) ? ' · ' + titleOf(p) : ''); w.title.title = NAME[p] + (titleOf(p) ? ' · ' + titleOf(p) : ''); }

  function raise(p) { const w = wins[p]; if (!w || !isOut(p)) return; if (zTop > 60) { zTop = 8; for (const q of st.out) wins[q].el.style.zIndex = String(++zTop); } if (+w.el.style.zIndex === zTop) return; w.el.style.zIndex = String(++zTop); seat(); }
  const topOut = () => st.out.filter((p) => !hidden[p]).sort((a, b) => (+wins[b].el.style.zIndex || 0) - (+wins[a].el.style.zIndex || 0))[0] || null;

  // ---- geometry: kept in surface coordinates, clamped inside the page
  function fit(p) { const { W, H } = area(), o = opts(); st.rect[p] = clampRect(st.rect[p] || firstRect(p, W, H, o), W, H, o); }
  /** Distance from the window bottom to the sheet's bottom edge: above the prompt and dock row while that row is drawn (the Model page), else above the page bar (Analysis and Loops draw no row). */
  function sheetBottom(g) {
    const bt = $('#bottom'), tabs = cssPx('--tabs-h', 0); let lim = 0;
    if (bt && getComputedStyle(bt).display !== 'none' && bt.getClientRects().length) { const r = bt.getBoundingClientRect(); if (r.height > 0 && r.top > innerHeight * 0.3) lim = Math.round(innerHeight - r.top); }
    return Math.max(tabs, lim) + g;
  }
  function place(p) {
    const w = wins[p]; if (!isOut(p)) return;
    const ph = sheet(), a = area();
    w.el.classList.toggle('sheet', ph); w.el.classList.toggle('min', !!st.min[p]);
    w.el.hidden = !!hidden[p];
    if (ph) { // the sheet always ends above the prompt and dock row when that row is on screen (else above the page bar), whatever page is selected or how the sheet got here
      const g = cssPx('--gap', 6), lim = sheetBottom(g), maxH = Math.max(80, innerHeight - lim - cssPx('--hdr-b', 56) - g);
      w.el.style.left = w.el.style.top = w.el.style.width = ''; w.el.style.bottom = lim + 'px'; w.el.style.maxHeight = maxH + 'px';
      w.el.style.height = st.min[p] ? '' : Math.round(Math.min(a.H * 0.5, maxH)) + 'px';
    }
    else { w.el.style.bottom = w.el.style.maxHeight = ''; fit(p); const r = st.rect[p]; Object.assign(w.el.style, { left: r.x + 'px', top: a.top + r.y + 'px', width: r.w + 'px', height: st.min[p] ? '' : r.h + 'px' }); }
    w.min.setAttribute('aria-expanded', String(!st.min[p])); w.min.textContent = st.min[p] ? '+' : '–'; w.min.setAttribute('aria-label', `${st.min[p] ? 'Restore' : 'Minimise'} the ${NAME[p]} window`); w.min.title = st.min[p] ? 'Restore' : 'Minimise (Esc)';
    seat();
  }
  // the one viewport: #vp keeps its renderer; it is placed over the Model window's body while that window is up, and given back exactly as it was
  function seat() {
    const w = wins.design, on = isOut('design');
    if (!vp) return;
    if (!on) { if (seated) unseat(); return; }
    if (!seated) { vpStyle = vp.getAttribute('style') || null; seated = true; document.body.classList.add('vp-popped'); }
    const shown = !st.min.design && !hidden.design, r = w.body.getBoundingClientRect();
    Object.assign(vp.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: Math.max(1, r.width) + 'px', height: Math.max(1, r.height) + 'px', right: 'auto', bottom: 'auto', zIndex: w.el.style.zIndex || '8', visibility: shown ? '' : 'hidden', borderRadius: '0', pointerEvents: shown ? '' : 'none' });
    if (view && view.setInset) { view.setInset(0); view.setSideInset && view.setSideInset(0); }
  }
  function unseat() {
    if (!seated) return; seated = false; document.body.classList.remove('vp-popped');
    if (vpStyle == null) vp.removeAttribute('style'); else vp.setAttribute('style', vpStyle);
    if (adapters.design && adapters.design.leave) adapters.design.leave();
    dispatchEvent(new Event('resize')); // the Model page works out its own insets again
    // a layout pass after leaving can leave an empty style="" behind; the viewport is given back with no inline style at all, as it was
    if (vpStyle == null) { const clean = () => { if (!seated && vp.getAttribute('style') === '') vp.removeAttribute('style'); }; clean(); requestAnimationFrame(() => { clean(); requestAnimationFrame(clean); });
      // other code (the resize pass above, view insets) may write then clear a style property later; whenever that leaves style="" behind, drop it, for as long as the viewport is not seated and for a short grace period
      if (typeof MutationObserver === 'function') { const mo = new MutationObserver(() => { if (seated) mo.disconnect(); else clean(); }); mo.observe(vp, { attributes: true, attributeFilter: ['style'] }); setTimeout(() => mo.disconnect(), 1500); } }
  }

  // ---- pop out / in
  function enter(p) { const a = adapters[p]; if (a && a.enter) a.enter(wins[p].body, wins[p]); if (p === 'analysis') S.analysisOut = true; }
  function leave(p) { const a = adapters[p]; if (a && a.leave && p !== 'design') a.leave(); if (p === 'analysis') S.analysisOut = false; }
  /** Pop a page out into its window. Not the selected page. Under 700 px one sheet at a time. `at` = where the title bar should land (a drag from the tab). */
  function popOut(p, { at = null, focus = false, auto = false } = {}) {
    if (!PAGES.includes(p) || p === selected()) return false;
    if (isOut(p)) { hidden[p] = false; setMin(p, false); raise(p); return true; }
    if (p === 'design' && selected() === 'loops' && !auto) st.noModel = false;
    if (sheet()) for (const q of [...st.out]) popIn(q, { quiet: true, auto: true });
    while (st.out.length >= 2) popIn(st.out[0], { quiet: true, auto: true });
    const { W, H } = area();
    if (at && !sheet()) { const o = opts(), r0 = st.rect[p] || firstRect(p, W, H, o); st.rect[p] = clampRect({ ...r0, x: at.x - r0.w / 2, y: at.y - area().top - 20 }, W, H, o); }
    if (p === 'design') st.auto = !!auto; // the Loops page's own Model window belongs to that page; one the user popped out stays over every page
    if (!st.out.includes(p)) st.out.push(p); hidden[p] = false; st.min[p] = false; wins[p].el.style.zIndex = String(++zTop); wins[p].el.hidden = false; wins[p].el.classList.remove('min');
    paintTitle(p); enter(p); place(p); save(); changed(p, true);
    if (focus) wins[p].bar.focus();
    blip && blip(700, 0.04); return true;
  }
  function popIn(p, { quiet = false, auto = false } = {}) {
    if (!isOut(p)) return false;
    if (p === 'design' && selected() === 'loops' && !auto) st.noModel = true; // popped in on purpose on the Loops page: it stays in the bar there
    st.out = st.out.filter((q) => q !== p); delete hidden[p]; if (p === 'design') st.auto = false; wins[p].el.hidden = true; wins[p].el.classList.remove('sheet', 'min');
    if (p === 'design') seat(); // unseats (the viewport goes back where the Model page keeps it)
    leave(p); save(); changed(p, false);
    for (const q of st.out) place(q);
    if (!quiet && blip) blip(520, 0.04); return true;
  }
  function setMin(p, on) { if (!isOut(p)) return; st.min[p] = !!on; auto[p] = false; save(); place(p); changed(p, true); }
  /** Hide a window without popping it in (the Loops designer takes the room); the tab stays popped. */
  function setHidden(p, on) { if (!isOut(p) || !!hidden[p] === !!on) return; hidden[p] = !!on; place(p); }
  function changed(p, out) { if (onChange) onChange(p, out); }
  const toggle = (p, o) => (isOut(p) ? (popIn(p), false) : popOut(p, o));

  // ---- the selected page changes: it can never be a window; the first visit to Loops brings the Model window out, as the Loops page always did
  function onPage(p) {
    selected = () => p;
    if (isOut(p)) popIn(p, { quiet: true, auto: true });
    if (p !== 'loops' && st.auto && isOut('design')) popIn('design', { quiet: true, auto: true }); // leaving Loops takes its own Model window with it
    if (p === 'loops' && !st.noModel && !isOut('design')) popOut('design', { auto: true }); // the Loops page shows the model in a window, as it always did, unless it was popped in there on purpose
    for (const q of st.out) place(q);
  }
  const relayout = () => { for (const p of st.out) place(p); };
  if (typeof MutationObserver === 'function') new MutationObserver(() => { if (st.out.length && sheet()) requestAnimationFrame(relayout); }).observe(document.body, { attributes: true, attributeFilter: ['data-page'] }); // whichever way the page changes, a sheet is placed again
  addEventListener('resize', relayout); addEventListener('orientationchange', () => { relayout(); setTimeout(relayout, 250); });
  if (typeof ResizeObserver === 'function' && $('#bottom')) new ResizeObserver(() => { if (st.out.length && sheet()) relayout(); }).observe($('#bottom')); // the prompt row grows (a reply, a long prompt): the sheet keeps clear of it
  if (typeof ResizeObserver === 'function') for (const p of PAGES) new ResizeObserver(() => { if (isOut(p) && p === 'design') seat(); }).observe(wins[p].body);
  // the page keeps no window that is popped out of a page that was reset by a reload: restore what was stored
  function restore(page) {
    selected = () => page;
    for (const p of [...st.out]) { if (p === page) { st.out = st.out.filter((q) => q !== p); continue; } }
    for (const p of [...st.out]) { wins[p].el.hidden = false; wins[p].el.style.zIndex = String(++zTop); paintTitle(p); enter(p); place(p); changed(p, true); }
    save();
  }

  return {
    popOut, popIn, toggle, setMin, setHidden, raise, onPage, restore, relayout, isOut, topOut,
    out: () => [...st.out], isMin: (p) => !!st.min[p], rect: (p) => (isOut(p) && st.rect[p] ? { ...st.rect[p] } : null), win: (p) => wins[p], state: st,
    sheet, setPadTop(fn) { padTopFn = fn; }, setSelected(fn) { selected = fn; },
    setTitle(p, text) { wins[p].custom = text == null ? null : text; paintTitle(p); }, refreshTitle(p) { if (isOut(p)) paintTitle(p); },
    parts: (p) => ({ title: wins[p].title, extra: wins[p].extra, foot: wins[p].foot, body: wins[p].body }),
    reseat: seat,
  };
}
