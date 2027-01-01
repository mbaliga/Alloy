// The Loops page (body[data-page=loops]): the loop graph is the page's main surface on a dot grid, the loop controls are a compact card over it,
// the model sits in a window (the MODEL tab popped out, src/popout.js: the one WebGL viewport is re-seated into it and put back on pop-in), and the loops have
// a Canvas | List switch. The same surface is the LOOPS tab when it is popped out over the Model page (class in-win: it fills the window body). The List is the chronological loop activity (src/loop-activity.js). Bloom is a body class (af.bloom, default on).
// Pure helpers are exported for headless tests; everything that needs the DOM is inside mountLoopsPage().
import { advises } from '../../packages/core/src/labels.js';
import { buildRows, sortRows, whenLabel, whenExact, costLabel, resultLine, bloomOn } from './loop-activity.js';
import { loopGraph } from './loop-pane.js';
import { nameOf } from './loop-library.js';

export { bloomOn };
export { WIN_MIN, clampRect, defaultRect, parseWin } from './popout.js'; // the window geometry helpers live with the window manager now
/** The outcome choices for one run: the current model first, then what the run produced (a model is kept for results and variants, not for rounds). */
export function outcomeOptions(list = []) { return [{ key: 'current', label: 'Current model', project: null }, ...list]; }
/** The List view's rows in order (the pure core of the table). */
export const listModel = (act, hist, dir, nm) => sortRows(buildRows(act, hist, nm), dir);

export const LOOPS_PAGE_CSS = `
/* LOOPS PAGE: the surface fills the area between the header and the bottom bar; the dot grid is the stage's own background (it pans with the graph) */
#loopsurf{display:none;position:fixed;left:0;right:0;top:var(--hdr-b,56px);bottom:var(--tabs-h,0px);z-index:3;overflow:hidden;--ls-bg:var(--pal-night);--ls-dot:rgba(var(--pal-haze-rgb),.2);--ls-dot2:rgba(var(--pal-mint-rgb),.7);--ls-gap:24px;--ls-glow:var(--pal-mint-rgb);background:var(--ls-bg);color:var(--ink)}
body.light #loopsurf{--ls-bg:var(--pal-paper);--ls-dot:rgba(var(--pal-ink-light-rgb),.2);--ls-dot2:rgba(var(--pal-acc-light-rgb),.55);--ls-glow:var(--pal-acc-light-rgb)}
body[data-page=loops] #loopsurf{display:block}
body[data-page=loops] #left{display:none!important}
body[data-page=loops] #bottom,body[data-page=loops] #bottom *{opacity:0;pointer-events:none!important;visibility:hidden}
@media(max-width:899px){body[data-page=loops] #rcol,body[data-page=loops] #bottom{display:none}}
body[data-page=loops] #rcol #stats,body[data-page=loops] #inspsec{display:none}
#loopsurf .ls-stage{position:absolute;inset:0;overflow:hidden;cursor:grab;touch-action:none;--px:0px;--py:0px;background-image:radial-gradient(circle,var(--ls-dot) 1px,transparent 1.6px);background-size:var(--ls-gap) var(--ls-gap);background-position:var(--px) var(--py)}
#loopsurf .ls-stage.panning{cursor:grabbing}
#loopsurf .ls-haze{position:absolute;inset:0;pointer-events:none;opacity:0;background-image:radial-gradient(circle,var(--ls-dot2) 1.1px,transparent 1.8px);background-size:var(--ls-gap) var(--ls-gap);background-position:var(--px) var(--py);-webkit-mask-image:radial-gradient(circle 150px at var(--hx,50%) var(--hy,50%),#000,transparent);mask-image:radial-gradient(circle 150px at var(--hx,50%) var(--hy,50%),#000,transparent)}
#loopsurf .ls-pan{position:absolute;left:0;top:0;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:14px;padding:calc(var(--ls-bar-h,52px) + 16px) 16px 16px 16px;box-sizing:border-box;transform:translate(var(--px),var(--py));pointer-events:none}
#loopsurf .ls-pan>*{pointer-events:auto}
#loopsurf.ctl-open .ls-pan{padding-left:calc(var(--ls-card-w,0px) + 24px)}
#loopsurf .ls-g{width:min(100%,880px);max-height:min(38%,300px);height:auto;color:var(--quiet);overflow:visible;background:none;border-radius:0}
#loopsurf .ls-g .ln rect{fill:var(--panel);stroke:var(--quiet);stroke-width:1.1}
#loopsurf .ls-g .ln text{font-size:8.5px}
#loopsurf .ls-g .ln.pass rect{stroke-dasharray:3 3}
#loopsurf .ls-runs{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:min(100%,880px)}
#loopsurf .ls-runs .lbl{font:600 var(--t-1) var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--quiet)}
#loopsurf .ls-run{display:inline-flex;align-items:center;gap:8px;min-height:32px;padding:4px 12px;border-radius:999px;border:0;background:var(--panel);color:var(--ink);font-size:var(--t-4);cursor:pointer}
#loopsurf .ls-run[aria-selected=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 16%,var(--panel))}
#loopsurf .ls-run[data-st=running]::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--acc)}
#loopsurf .ls-run:focus-visible,#loopsurf .ls-bar button:focus-visible,#loopsurf .ls-list tr:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
#loopsurf .ls-empty{font-size:var(--t-5);line-height:1.45;color:var(--dim)}
/* controls strip */
#loopsurf .ls-bar{position:absolute;left:var(--gap,8px);right:var(--gap,8px);top:var(--gap,8px);z-index:7;display:flex;gap:8px;align-items:center;flex-wrap:nowrap;pointer-events:none}
#loopsurf .ls-bar .seg{flex:none}
#loopsurf .ls-bar>*{pointer-events:auto}
/* which view it is: two halves of one track, one of them filled. What is open beside it: words that take the accent and a dot. What just happens once (Centre): a word */
#loopsurf .ls-bar .seg{display:inline-flex;gap:2px;padding:2px;border-radius:var(--tab-r);background:var(--panel);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
#loopsurf .ls-bar button{min-width:44px;min-height:32px;padding:0 12px;white-space:nowrap;border:0;border-radius:var(--item-r);background:transparent;color:var(--ink);font-size:var(--t-4);cursor:pointer}
#loopsurf .ls-bar .ls-modes button[aria-pressed=true]{background:var(--acc);color:var(--pal-mint-ink)}body.light #loopsurf .ls-bar .ls-modes button[aria-pressed=true]{color:#fff}
#loopsurf .ls-bar .ls-tog{gap:4px;padding:0;background:none;backdrop-filter:none;-webkit-backdrop-filter:none}
#loopsurf .ls-bar .ls-tog button[aria-pressed=true]{color:var(--acc)}#loopsurf .ls-bar .ls-tog button[aria-pressed=true]::before{content:"";display:inline-block;width:6px;height:6px;margin:0 7px 2px 0;border-radius:50%;background:currentColor}
#loopsurf .ls-bar .sp{flex:1}
@media(pointer:coarse){#loopsurf .ls-bar button,#loopsurf .ls-run{min-height:44px;min-width:44px}}
/* controls card: the existing loop pane, over the grid */
#loopsurf .ls-card{position:absolute;z-index:5;left:var(--gap,8px);top:var(--ls-bar-h,52px);bottom:var(--gap,8px);width:min(380px,calc(100% - 2 * var(--gap,8px)));overflow:auto;padding:12px;box-sizing:border-box;border-radius:var(--bar-r);background:var(--panel);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 8px 28px rgba(0,0,0,.28)}
#loopsurf:not(.ctl-open) .ls-card{display:none}
/* the designer: its stage takes the surface right of the card (the model window steps aside while designing) */
#loopsurf .ls-dstage{position:absolute;z-index:4;left:var(--gap,8px);right:calc(var(--edge,16px) + var(--rcol-w,56px) + var(--gap,8px) * 2);top:var(--ls-bar-h,52px);bottom:var(--gap,8px);display:none}
#loopsurf.designing .ls-dstage{display:block}#loopsurf.designing.ctl-open .ls-dstage{left:calc(var(--ls-card-w,0px) + 2 * var(--gap,8px))}
#loopsurf .ls-dstage .lc-stage{position:absolute;inset:0;height:auto;border-radius:var(--bar-r);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--quiet) 28%,transparent)}
#loopsurf .ls-dstage .lc-dock{display:flex;position:absolute;z-index:2;left:8px;right:8px;bottom:8px;gap:8px;align-items:center;flex-wrap:wrap;pointer-events:none}#loopsurf .ls-dstage .lc-dock>*{position:static;pointer-events:auto;max-width:100%}
#loopsurf.designing .ls-pan,#loopsurf.designing .ls-haze{display:none}
#loopsurf .ls-card .lgraph{display:none}
#loopsurf .ls-card [hidden]{display:none!important}
/* list */
#loopsurf .ls-list{position:absolute;z-index:4;left:var(--gap,8px);right:calc(var(--edge,16px) + var(--rcol-w,56px) + var(--gap,8px) * 2);top:var(--ls-bar-h,52px);bottom:var(--ls-bot,8px);overflow:auto;padding:6px 10px 10px;border-radius:var(--bar-r);background:var(--panel);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
#loopsurf.ctl-open .ls-list{left:calc(var(--ls-card-w,0px) + 2 * var(--gap,8px))}
#loopsurf .ls-list table{width:100%;border-collapse:collapse;font-size:var(--t-3)}
#loopsurf .ls-list th{position:sticky;top:0;background:var(--panel);text-align:left;font:600 var(--t-1) var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--quiet);padding:8px 6px}
#loopsurf .ls-list td{padding:9px 6px;border-top:1px solid color-mix(in srgb,var(--quiet) 22%,transparent);vertical-align:top}
#loopsurf .ls-list tr[role=row]{cursor:pointer}
#loopsurf .ls-list tr[aria-selected=true] td{background:color-mix(in srgb,var(--acc) 12%,transparent)}
#loopsurf .ls-list .st{font:600 var(--t-1) var(--mono);letter-spacing:.08em;text-transform:uppercase}
#loopsurf .ls-list .st[data-st=done],#loopsurf .ls-list .st[data-st=applied]{color:var(--acc)}
#loopsurf .ls-list .st[data-st=failed]{color:var(--bad)}#loopsurf .ls-list .st[data-st=stopped]{color:var(--warn)}
#loopsurf .ls-list small{display:block;color:var(--quiet);font-size:var(--t-2)}
#loopsurf .ls-list .num{font-variant-numeric:tabular-nums;white-space:nowrap}
#loopsurf.view-canvas .ls-list,#loopsurf.view-list .ls-pan,#loopsurf.view-list .ls-haze{display:none}
#loopsurf.view-canvas .ls-list{display:none}
@media(max-width:899px){
 #loopsurf .ls-bar{gap:4px}#loopsurf .ls-bar button{padding:0 9px}#loopsurf .ls-bar .sp{display:none}#loopsurf .ls-bar .seg:last-child{margin-left:auto}
 #loopsurf .ls-list{left:var(--gap,8px)!important;right:var(--gap,8px)}
 #loopsurf .ls-list thead{display:none}#loopsurf .ls-list table,#loopsurf .ls-list tbody,#loopsurf .ls-list tr,#loopsurf .ls-list td{display:block;width:100%}
 #loopsurf .ls-list tr[role=row]{padding:8px 4px;border-top:1px solid color-mix(in srgb,var(--quiet) 22%,transparent)}#loopsurf .ls-list td{border:0;padding:2px 4px}
 #loopsurf .ls-list td[data-l]::before{content:attr(data-l) " ";font:600 var(--t-1) var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--quiet)}
 #loopsurf .ls-card{left:var(--gap,8px);right:var(--gap,8px);width:auto;z-index:9}
 #loopsurf .ls-pan{padding:calc(var(--ls-bar-h,52px) + 12px) 10px 10px!important;align-items:flex-start}
 #loopsurf .ls-g{min-width:640px;max-height:none;margin:0 auto 0 0}
 #loopsurf .ls-runs{justify-content:flex-start}
 #loopsurf .ls-dstage{right:var(--gap,8px)}
}
@media(min-width:700px) and (max-width:899px){#loopsurf .ls-card{right:auto;width:min(340px,calc(100% - 2 * var(--gap,8px)))}}
/* the Model window's extras on the Loops page: the outcome choice in its title bar, the summary under the viewport */
.pw[data-page=design] .lw-sum{padding:6px 12px 8px;font-size:var(--t-3);color:var(--dim);display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center}
.pw[data-page=design] .lw-sum b{color:var(--ink);font-weight:600}
.pw[data-page=design] .lw-sum button{min-height:28px;padding:0 10px;border-radius:var(--item-r);border:0;background:var(--glass2);color:var(--acc);font-size:var(--t-4);cursor:pointer}
.pw[data-page=design] .lw-sum button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
@media(pointer:coarse){.pw[data-page=design] .lw-sum button{min-height:44px}}
/* the surface as the LOOPS tab popped out: it fills the window body (the Model page stays the main surface) */
#loopsurf.in-win{display:block;position:absolute;inset:0;z-index:auto}
#loopsurf.in-win #ls-win{display:none}
#loopsurf.in-win .ls-bar{left:var(--gap,8px);right:var(--gap,8px)}
#loopsurf.in-win .ls-list,#loopsurf.in-win .ls-dstage{right:var(--gap,8px)}
body[data-page]:not([data-page=loops]) #loopsurf.in-win{display:block}
/* BLOOM: a soft glow on what is live. All of it hangs on body.bloom, so with Bloom off there is none. Static glow; the pulse is dropped under reduced motion. */
body.bloom #loopsurf .ls-g .ln.active rect,body.bloom #loopsurf .ls-g .ln.sel rect{stroke:var(--acc);fill:color-mix(in srgb,var(--acc) 14%,var(--panel));filter:drop-shadow(0 0 4px rgba(var(--ls-glow),.75)) drop-shadow(0 0 14px rgba(var(--ls-glow),.45))}
body.bloom #loopsurf .ls-g .ln.active text,body.bloom #loopsurf .ls-g .ln.sel text{fill:var(--acc)}
body.bloom #loopsurf .ls-g .le.live{stroke:var(--acc);stroke-width:1.8;filter:drop-shadow(0 0 3px rgba(var(--ls-glow),.8))}
body.bloom #loopsurf .ls-run[aria-selected=true],body.bloom #loopsurf .ls-run[data-st=running]{box-shadow:0 0 0 1px rgba(var(--ls-glow),.5),0 0 16px rgba(var(--ls-glow),.38)}
body.bloom #loopsurf .ls-haze.on{opacity:.85;transition:opacity .4s}
body.bloom #loopsurf .ls-stage::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(circle 200px at var(--hx,50%) var(--hy,50%),rgba(var(--ls-glow),.1),transparent 70%);transition:opacity .4s}
body.bloom #loopsurf .ls-stage.hot::after{opacity:1}
body.bloom[data-page=loops] .pw[data-page=design]{box-shadow:0 10px 34px rgba(0,0,0,.36),0 0 22px rgba(var(--ls-glow,var(--pal-mint-rgb)),.18)}
body.bloom #loopsurf .ls-g .ln.active rect{animation:lsPulse 1.8s ease-in-out infinite}
@keyframes lsPulse{50%{filter:drop-shadow(0 0 2px rgba(var(--ls-glow),.5)) drop-shadow(0 0 8px rgba(var(--ls-glow),.25))}}
@media(prefers-reduced-motion:reduce){body.bloom #loopsurf .ls-g .ln.active rect{animation:none}body.bloom #loopsurf .ls-haze.on,body.bloom #loopsurf .ls-stage::after{transition:none}}
`;

export function mountLoopsPage({ S, $, h, store, pane, act, preview, hist, say, blip, pop }) {
  if (!document.getElementById('loopsurf-style')) { const st = document.createElement('style'); st.id = 'loopsurf-style'; st.textContent = LOOPS_PAGE_CSS; document.head.append(st); }
  const vp = $('#vp'), p = $('#p-loop'); if (!vp || !p || !act || !pop) return { sync() {}, host() {}, destroy() {} };
  const mobile = () => matchMedia('(max-width:899px)').matches, phone = () => pop.sheet(), split = () => matchMedia('(min-width:700px)').matches; // split: card and designer side by side (desktop and a phone on its side)
  const nm = (id) => { const d = pane.library && pane.library.get(id); return d ? nameOf(d) : id; };
  const rows = () => buildRows(act.list(), hist(), nm);
  const ui = { sel: null, outcome: 'current', dir: store.get('loopdir') === 'oldest' ? 'oldest' : 'newest', mode: store.get('loopview') === 'list' ? 'list' : 'canvas', ctl: !mobile(), pan: { x: 0, y: 0 }, on: false, inWin: false };
  let graph = null, graphId = null;

  // ---- DOM
  const haze = h('div', { class: 'ls-haze', 'aria-hidden': 'true' });
  const pan = h('div', { class: 'ls-pan' });
  const runsEl = h('div', { class: 'ls-runs', role: 'listbox', 'aria-label': 'Runs, oldest to newest' });
  const stage = h('div', { class: 'ls-stage', 'aria-label': 'Loop graph. Drag to pan.' }, haze, pan);
  pan.append(runsEl);
  const card = h('div', { class: 'ls-card', id: 'ls-card' });
  const list = h('div', { class: 'ls-list', id: 'ls-list' });
  const seg = (name, items) => h('div', { class: 'seg', role: 'group', 'aria-label': name }, items.map(([k, label, fn]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': 'false', onclick: fn }, label)));
  const modeSeg = seg('Loop view', [['canvas', 'Canvas', () => setMode('canvas')], ['list', 'List', () => setMode('list')]]); modeSeg.classList.add('ls-modes');
  const ctlBtn = h('button', { type: 'button', id: 'ls-ctl', 'aria-controls': 'ls-card', 'aria-pressed': 'false', onclick: () => setCtl(!ui.ctl) }, 'Controls');
  const dirBtn = h('button', { type: 'button', id: 'ls-dir', 'aria-pressed': 'false', title: 'Newest or oldest first', onclick: () => { ui.dir = ui.dir === 'newest' ? 'oldest' : 'newest'; store.set('loopdir', ui.dir); renderList(); syncBar(); } });
  const winBtn = h('button', { type: 'button', id: 'ls-win', 'aria-controls': 'pw-design', 'aria-pressed': 'true', title: 'Pop Model out or in', onclick: () => { if (winShown()) { ui.designWin = false; if (phone()) pop.setMin('design', true); else pop.popIn('design'); relayout(); } else { ui.designWin = designing(); if (!pop.isOut('design')) pop.popOut('design'); else { pop.setMin('design', false); pop.setHidden('design', false); if (phone() && ui.ctl) ui.ctl = false; } relayout(); } } }, 'Model');
  const centreBtn = h('button', { type: 'button', id: 'ls-centre', title: 'Centre the graph', onclick: () => { if (designing() && pane.canvas) pane.canvas.fit(); else setPan(0, 0); } }, 'Centre');
  const bar = h('div', { class: 'ls-bar', role: 'toolbar', 'aria-label': 'Loops page' }, modeSeg, h('div', { class: 'seg ls-tog' }, ctlBtn, winBtn), h('span', { class: 'sp' }), h('div', { class: 'seg ls-tog' }, dirBtn, centreBtn));
  // the Model window is the MODEL tab popped out (src/popout.js); on this page it carries the outcome choice and the summary
  const wSel = h('select', { 'aria-label': 'Outcome to show', onchange: (e) => showOutcome(e.target.value) });
  const wSum = h('div', { class: 'lw-sum', role: 'status' });
  const parts = pop.parts('design'); parts.extra.append(wSel); parts.foot.append(wSum);
  const dstage = h('div', { class: 'ls-dstage' });
  const surf = h('section', { id: 'loopsurf', 'aria-label': 'Loops' }, stage, list, dstage, card, bar);
  document.body.append(surf);
  card.append(p);

  // ---- view mode and controls
  const designing = () => ui.on && ui.mode === 'canvas' && pane.view() === 'canvas' && !!pane.canvas;
  const winShown = () => pop.isOut('design') && !pop.isMin('design') && (!designing() || !!ui.designWin) && !(phone() && ui.ctl && onPage());
  const onPage = () => document.body.dataset.page === 'loops';
  function dock() { const d = designing(), desk = d && split(); surf.classList.toggle('designing', desk); if (pane.canvas) pane.canvas.dock(desk ? dstage : null); }
  function setMode(m) { ui.mode = m; store.set('loopview', m); syncBar(); renderList(); renderStage(); relayout(); }
  function setCtl(on) { ui.ctl = !!on; syncBar(); relayout(); } // on a phone the open controls tuck the window away (relayout)
  function syncBar() {
    dock(); surf.classList.toggle('view-list', ui.mode === 'list'); surf.classList.toggle('view-canvas', ui.mode === 'canvas'); surf.classList.toggle('ctl-open', ui.ctl);
    for (const b of modeSeg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.k === ui.mode));
    ctlBtn.setAttribute('aria-pressed', String(ui.ctl)); winBtn.setAttribute('aria-pressed', String(winShown()));
    dirBtn.hidden = ui.mode !== 'list'; dirBtn.textContent = ui.dir === 'newest' ? 'Newest first' : 'Oldest first'; dirBtn.setAttribute('aria-pressed', String(ui.dir === 'oldest'));
    centreBtn.hidden = ui.mode !== 'canvas';
    { const { H } = area(), r = onPage() && winShown() ? pop.rect('design') : null, tucked = phone() && onPage() && pop.isOut('design') && pop.isMin('design') && !ui.ctl; surf.style.setProperty('--ls-bot', tucked ? pop.win('design').el.offsetHeight + 16 + 'px' : r ? (phone() ? Math.round(H * 0.5) + 8 : r.y > H * 0.4 ? H - r.y + 8 : 8) + 'px' : '8px'); }
    surf.style.setProperty('--ls-bar-h', (bar.offsetHeight ? bar.offsetHeight + 2 * 8 : 52) + 'px');
    surf.style.setProperty('--ls-card-w', ui.ctl && split() ? Math.min(mobile() ? 340 : 380, innerWidth - 16) + 'px' : '0px');
    card.dataset.view = pane.view();
  }

  // ---- pan: the grid and the graph move together
  function setPan(x, y) { ui.pan = { x, y }; stage.style.setProperty('--px', x + 'px'); stage.style.setProperty('--py', y + 'px'); placeHaze(); }
  let drag = null;
  stage.addEventListener('pointerdown', (e) => { if (e.target.closest('button,select,input,textarea,a,.ln')) return; drag = { x: e.clientX, y: e.clientY, px: ui.pan.x, py: ui.pan.y }; stage.classList.add('panning'); try { stage.setPointerCapture(e.pointerId); } catch (_) { /* pan still works while the pointer stays over the grid */ } });
  stage.addEventListener('pointermove', (e) => { if (drag) setPan(drag.px + e.clientX - drag.x, drag.py + e.clientY - drag.y); });
  const endPan = () => { drag = null; stage.classList.remove('panning'); };
  stage.addEventListener('pointerup', endPan); stage.addEventListener('pointercancel', endPan);

  // ---- the stage: the big graph and the run nodes
  function placeHaze() {
    const live = graph && graph.el.querySelector('.ln.active, .ln.sel'), r = live && live.getBoundingClientRect(), s = stage.getBoundingClientRect();
    const on = !!r && r.width > 0;
    if (on) { stage.style.setProperty('--hx', Math.round(r.left + r.width / 2 - s.left) + 'px'); stage.style.setProperty('--hy', Math.round(r.top + r.height / 2 - s.top) + 'px'); }
    haze.classList.toggle('on', on); stage.classList.toggle('hot', on);
  }
  function renderStage() {
    const def = pane.def();
    if (!graph || graphId !== def.loopId) { const g = loopGraph(def, { sfx: '-ls' }); g.el.classList.add('ls-g'); if (graph) graph.el.replaceWith(g.el); else pan.prepend(g.el); graph = g; graphId = def.loopId; }
    graph.setActive(pane.activeNode());
    const all = rows().filter((r) => r.kind === 'run');
    const recent = sortRows(all, 'oldest').slice(-8);
    runsEl.textContent = '';
    if (!recent.length) { runsEl.append(h('span', { class: 'ls-empty' }, 'No runs yet. Open Controls and say what to improve.')); }
    else {
      runsEl.append(h('span', { class: 'lbl' }, 'Runs'));
      for (const r of recent) runsEl.append(h('button', { type: 'button', role: 'option', class: 'ls-run', 'data-run': r.id, 'data-st': r.status, 'aria-selected': String(ui.sel === r.id), title: whenExact(r.t) + '\n' + (r.goal || ''), onclick: () => setSel(r.id) }, `${r.status} · ${whenLabel(r.t)}`));
    }
    requestAnimationFrame(placeHaze);
  }

  // ---- the list: chronological, newest first by default
  function renderList() {
    list.textContent = '';
    const model = listModel(act.list(), hist(), ui.dir, nm);
    if (!model.length) { list.append(h('p', { class: 'ls-empty' }, 'Nothing here yet. Runs and saved loops are listed here, newest first.')); return; }
    const th = ['When', 'Loop', 'Status', 'Rounds', 'Outcomes', 'Cost', 'Result'];
    const body = h('tbody', {});
    const trs = model.map((r) => {
      const tr = h('tr', { role: 'row', tabindex: r.id === (ui.sel || model[0].id) ? 0 : -1, 'data-run': r.id, 'aria-selected': String(ui.sel === r.id), onclick: () => setSel(r.id) },
        h('td', { role: 'gridcell', 'data-l': 'When', class: 'num' }, h('time', { datetime: r.t != null ? new Date(r.t).toISOString() : undefined, title: whenExact(r.t) }, whenLabel(r.t))),
        h('td', { role: 'gridcell', 'data-l': 'Loop' }, r.name, r.goal ? h('small', {}, r.goal) : null),
        h('td', { role: 'gridcell', 'data-l': 'Status' }, h('span', { class: 'st', 'data-st': r.status }, r.status)),
        h('td', { role: 'gridcell', 'data-l': 'Rounds', class: 'num' }, r.rounds != null ? String(r.rounds) : '—'),
        h('td', { role: 'gridcell', 'data-l': 'Outcomes', class: 'num' }, r.outcomes != null ? String(r.outcomes) : '—'),
        h('td', { role: 'gridcell', 'data-l': 'Cost', class: 'num', title: r.cost != null ? 'Estimate: counted tokens, your prices' : 'No price entered' }, r.cost != null ? costLabel(r.cost) : '—'),
        h('td', { role: 'gridcell', 'data-l': 'Result' }, resultLine(r)));
      return tr;
    });
    body.append(...trs);
    const tbl = h('table', { role: 'grid', 'aria-label': 'Loop activity, ' + (ui.dir === 'newest' ? 'newest first' : 'oldest first'), 'aria-rowcount': String(model.length + 1) },
      h('thead', {}, h('tr', { role: 'row' }, th.map((t) => h('th', { role: 'columnheader', scope: 'col' }, t)))), body);
    tbl.addEventListener('keydown', (e) => {
      const cur = document.activeElement && document.activeElement.closest('tr[data-run]'); if (!cur) return;
      const i = trs.indexOf(cur); let n = -1;
      if (e.key === 'ArrowDown') n = Math.min(trs.length - 1, i + 1); else if (e.key === 'ArrowUp') n = Math.max(0, i - 1); else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = trs.length - 1;
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(cur.dataset.run, { focus: true }); return; } else return;
      e.preventDefault(); trs.forEach((t, k) => { t.tabIndex = k === n ? 0 : -1; }); trs[n].focus();
    });
    list.append(tbl);
  }

  // ---- selection: a run (row, run node) -> the window
  const selRow = () => rows().find((r) => r.id === ui.sel) || null;
  function setSel(id, { focus = false } = {}) {
    ui.sel = id; ui.outcome = 'current';
    const o = pane.outcomes(id); if (o.length && o[0].project) ui.outcome = o[0].key; // a run that produced a model opens on it
    renderStage(); markRows(focus); fillWindow(); showOutcome(ui.outcome, { quiet: true }); blip && blip(560, 0.04);
  }
  function markRows(focus) {
    for (const tr of list.querySelectorAll('tr[data-run]')) { const on = tr.dataset.run === ui.sel; tr.setAttribute('aria-selected', String(on)); tr.tabIndex = on ? 0 : -1; if (on && focus) tr.focus(); }
    for (const b of runsEl.querySelectorAll('[data-run]')) b.setAttribute('aria-selected', String(b.dataset.run === ui.sel));
  }

  // ---- the model window
  let curSummary = null;
  const wopts = () => outcomeOptions(ui.sel ? pane.outcomes(ui.sel) : []);
  function fillWindow() {
    const r = selRow(); wSel.textContent = '';
    for (const o of wopts()) wSel.append(h('option', { value: o.key, selected: o.key === ui.outcome }, o.label + (o.key !== 'current' && !o.project ? ' (summary)' : '')));
    wSel.value = ui.outcome; wSel.disabled = wopts().length < 2;
    pop.setTitle('design', onPage() ? 'Model · ' + (S.project.name || 'Project') + (r ? ' · ' + r.name : '') : null);
  }
  function showOutcome(key, { quiet = false } = {}) {
    ui.outcome = key; wSel.value = key; wSum.textContent = '';
    const o = wopts().find((x) => x.key === key) || wopts()[0];
    const fact = (k, v) => h('span', {}, k + ' ', h('b', {}, v));
    let sum = null, note = '';
    if (!o.project) {
      if (preview) preview.restore();
      if (key === 'current') sum = preview && preview.summarize(S.project);
      else { // a round: the loop keeps its checks and score, not a model
        const ck = (o.checks || []).filter((c) => !advises(c)); wSum.append(fact('Round', o.label.replace('Round ', '')), fact('Checks', ck.length ? `${ck.filter((c) => c.pass).length}/${ck.length} pass` : 'n/a'), fact('Score', o.score != null ? String(o.score) : 'n/a'));
        wSum.append(h('span', {}, 'No model is kept for a round, so the window shows the current model.')); return;
      }
    } else {
      const r = preview && preview.show(o.project); sum = r && r.summary; if (r && r.unsupported) note = r.unsupported;
    }
    if (sum) wSum.append(fact('Size', sum.size), fact('Mass', sum.mass + ' (estimate)'), fact('Checks', sum.checks));
    if (note) wSum.append(h('span', {}, note));
    if (o.project) wSum.append(h('button', { type: 'button', title: 'Apply as one undoable step', onclick: async () => { if (preview) preview.restore(); if (await pane.applyOutcome(o.project, o.label.toLowerCase())) { ui.outcome = 'current'; fillWindow(); showOutcome('current'); } else showOutcome(key); } }, 'Apply'));
    if (!quiet) blip && blip(520, 0.04);
  }

  // ---- the surface and the Model window: the window manager owns the geometry; this page only keeps its title bar clear and the list clear of the window
  const area = () => ({ W: surf.clientWidth || innerWidth, H: surf.clientHeight || innerHeight });
  function relayout() {
    if (!ui.on) return;
    syncBar();
    if (!designing()) ui.designWin = false;
    if (onPage()) pop.setHidden('design', (designing() && !ui.designWin) || (phone() && ui.ctl));
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (ui.on) { relayout(); placeHaze(); } }).observe(surf);
  addEventListener('resize', () => { if (ui.on) relayout(); });

  // ---- live updates from the loop pane and the activity log
  const refreshAll = () => { if (!ui.on) return; renderStage(); renderList(); fillWindow(); syncBar(); };
  ui.lastRun = pane.state.runId || null;
  pane.subscribe(() => { if (!ui.on) return; renderStage(); syncBar(); relayout(); const rid = pane.state.runId; if (rid && rid !== ui.lastRun && !pane.state.running) { ui.lastRun = rid; setSel(rid); } });
  act.subscribe(() => { if (ui.on) { renderStage(); renderList(); markRows(false); } });

  // ---- page changes (page-tabs calls sync() whenever the page is derived; the window manager calls it when the LOOPS tab is popped out or in)
  function sync() {
    const page = document.body.dataset.page, win = pop.isOut('loops'), on = page === 'loops' || win;
    surf.classList.toggle('in-win', win && page !== 'loops');
    parts.extra.hidden = parts.foot.hidden = page !== 'loops'; if (page !== 'loops') { if (ui.wasOn) { pop.setTitle('design', null); if (preview) preview.restore(); } }
    ui.wasOn = page === 'loops';
    if (win && page !== 'loops' && !ui.wasWin) ui.ctl = false; // a window is small: the controls open on request there
    else if (page === 'loops' && ui.wasWin && !phone()) ui.ctl = true;
    ui.wasWin = win && page !== 'loops';
    if (on === ui.on) { if (on) relayout(); return; }
    ui.on = on;
    if (on) {
      if (phone() && page === 'loops') ui.ctl = false;
      requestAnimationFrame(() => { refreshAll(); relayout(); if (!ui.sel) { const first = sortRows(rows().filter((r) => r.kind === 'run'), 'newest')[0]; if (first) setSel(first.id); else showOutcome('current', { quiet: true }); } else showOutcome(ui.outcome, { quiet: true }); relayout(); });
    } else if (preview) preview.restore();
  }
  /** The LOOPS tab popped out: the surface moves into the window body (null: back on <body>, where the Loops page keeps it). */
  function host(body) { if (body) body.append(surf); else document.body.append(surf); sync(); }
  pop.setPadTop(() => (onPage() && bar.offsetHeight ? bar.offsetHeight + 16 : 8));
  return { sync, host, setSel, setMode, state: ui, relayout, destroy() { surf.remove(); } };
}
