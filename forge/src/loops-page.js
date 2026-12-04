// The Loops page (body[data-page=loops]): the loop graph is the page's main surface on a dot grid, the loop controls are a compact card over it,
// the model sits in a framed window (the one WebGL viewport, re-seated into the window's rect and put back on leaving), and the loops have
// a Canvas | List switch. The List is the chronological loop activity (src/loop-activity.js). Bloom is a body class (af.bloom, default on).
// Pure helpers are exported for headless tests; everything that needs the DOM is inside mountLoopsPage().
import { buildRows, sortRows, whenLabel, whenExact, costLabel, resultLine, bloomOn } from './loop-activity.js';
import { loopGraph } from './loop-pane.js';
import { nameOf } from './loop-library.js';

export { bloomOn };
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
/** What the stored rect was, or null. */
export function parseWin(text) { try { const v = JSON.parse(text); if (v && ['x', 'y', 'w', 'h'].every((k) => typeof v[k] === 'number' && isFinite(v[k]))) return { x: v.x, y: v.y, w: v.w, h: v.h, state: v.state === 'min' || v.state === 'closed' ? v.state : 'open' }; } catch (_) { /* none stored */ } return null; }
/** The outcome choices for one run: the current model first, then what the run produced (a model is kept for results and variants, not for rounds). */
export function outcomeOptions(list = []) { return [{ key: 'current', label: 'Current model', project: null }, ...list]; }
/** The List view's rows in order (the pure core of the table). */
export const listModel = (act, hist, dir, nm) => sortRows(buildRows(act, hist, nm), dir);

export const LOOPS_PAGE_CSS = `
/* LOOPS PAGE: the surface fills the area between the header and the bottom bar; the dot grid is the stage's own background (it pans with the graph) */
#loopsurf{display:none;position:fixed;left:0;right:0;top:var(--hdr-b,56px);bottom:var(--tabs-h,0px);z-index:3;overflow:hidden;--ls-bg:#0e1215;--ls-dot:rgba(190,215,225,.2);--ls-dot2:rgba(143,240,196,.7);--ls-gap:24px;--ls-glow:143,240,196;background:var(--ls-bg);color:var(--ink)}
body.light #loopsurf{--ls-bg:#eef1f3;--ls-dot:rgba(22,32,38,.2);--ls-dot2:rgba(9,105,75,.55);--ls-glow:9,105,75}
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
#loopsurf .ls-g{width:min(100%,880px);max-height:min(38%,300px);height:auto;color:var(--faint);overflow:visible;background:none;border-radius:0}
#loopsurf .ls-g .ln rect{fill:var(--glass);stroke:var(--faint);stroke-width:1.1}
#loopsurf .ls-g .ln text{font-size:8.5px}
#loopsurf .ls-g .ln.pass rect{stroke-dasharray:3 3}
#loopsurf .ls-runs{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center;max-width:min(100%,880px)}
#loopsurf .ls-runs .lbl{font:600 10px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--faint)}
#loopsurf .ls-run{display:inline-flex;align-items:center;gap:8px;min-height:32px;padding:4px 12px;border-radius:999px;border:1px solid color-mix(in srgb,var(--faint) 55%,transparent);background:var(--glass);color:var(--dim);font:600 10.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
#loopsurf .ls-run[aria-selected=true]{color:var(--acc);border-color:var(--acc)}
#loopsurf .ls-run[data-st=running]::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--acc)}
#loopsurf .ls-run:focus-visible,#loopsurf .ls-bar button:focus-visible,#lwin button:focus-visible,#lwin select:focus-visible,#loopsurf .ls-list tr:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
#loopsurf .ls-empty{font:11px var(--mono);letter-spacing:.06em;color:var(--faint);text-transform:uppercase}
/* controls strip */
#loopsurf .ls-bar{position:absolute;left:var(--gap,8px);right:var(--gap,8px);top:var(--gap,8px);z-index:7;display:flex;gap:8px;align-items:center;flex-wrap:nowrap;pointer-events:none}
#loopsurf .ls-bar .seg{flex:none}
#loopsurf .ls-bar>*{pointer-events:auto}
#loopsurf .ls-bar .seg{display:inline-flex;gap:2px;padding:2px;border-radius:12px;background:var(--glass);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
#loopsurf .ls-bar button{min-width:44px;min-height:32px;padding:0 12px;white-space:nowrap;border:0;border-radius:10px;background:transparent;color:var(--dim);font:600 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;cursor:pointer}
#loopsurf .ls-bar button[aria-pressed=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 16%,transparent)}
#loopsurf .ls-bar .sp{flex:1}
@media(pointer:coarse){#loopsurf .ls-bar button,#loopsurf .ls-run,#lwin button,#lwin .lw-bar button,#lwin select,#lwchip{min-height:44px;min-width:44px}#lwin .lw-bar{min-height:48px}}
/* controls card: the existing loop pane, over the grid */
#loopsurf .ls-card{position:absolute;z-index:5;left:var(--gap,8px);top:var(--ls-bar-h,52px);bottom:var(--gap,8px);width:min(380px,calc(100% - 2 * var(--gap,8px)));overflow:auto;padding:12px;box-sizing:border-box;border-radius:16px;background:var(--glass);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 8px 28px rgba(0,0,0,.28)}
#loopsurf:not(.ctl-open) .ls-card{display:none}
/* the designer: its stage takes the surface right of the card (the model window steps aside while designing) */
#loopsurf .ls-dstage{position:absolute;z-index:4;left:var(--gap,8px);right:calc(var(--edge,16px) + var(--rcol-w,56px) + var(--gap,8px) * 2);top:var(--ls-bar-h,52px);bottom:var(--gap,8px);display:none}
#loopsurf.designing .ls-dstage{display:block}#loopsurf.designing.ctl-open .ls-dstage{left:calc(var(--ls-card-w,0px) + 2 * var(--gap,8px))}
#loopsurf .ls-dstage .lc-stage{position:absolute;inset:0;height:auto;border-radius:16px;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--faint) 28%,transparent)}
#loopsurf .ls-dstage .lc-dock{display:flex;position:absolute;z-index:2;left:8px;right:8px;bottom:8px;gap:8px;align-items:center;flex-wrap:wrap;pointer-events:none}#loopsurf .ls-dstage .lc-dock>*{position:static;pointer-events:auto;max-width:100%}
#loopsurf.designing .ls-pan,#loopsurf.designing .ls-haze{display:none}
#loopsurf .ls-card .lgraph{display:none}
#loopsurf .ls-card [hidden]{display:none!important}
/* list */
#loopsurf .ls-list{position:absolute;z-index:4;left:var(--gap,8px);right:calc(var(--edge,16px) + var(--rcol-w,56px) + var(--gap,8px) * 2);top:var(--ls-bar-h,52px);bottom:var(--ls-bot,8px);overflow:auto;padding:6px 10px 10px;border-radius:16px;background:var(--glass);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}
#loopsurf.ctl-open .ls-list{left:calc(var(--ls-card-w,0px) + 2 * var(--gap,8px))}
#loopsurf .ls-list table{width:100%;border-collapse:collapse;font-size:12px}
#loopsurf .ls-list th{position:sticky;top:0;background:var(--glass);text-align:left;font:600 9.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--faint);padding:8px 6px}
#loopsurf .ls-list td{padding:9px 6px;border-top:1px solid color-mix(in srgb,var(--faint) 22%,transparent);vertical-align:top}
#loopsurf .ls-list tr[role=row]{cursor:pointer}
#loopsurf .ls-list tr[aria-selected=true] td{background:color-mix(in srgb,var(--acc) 12%,transparent)}
#loopsurf .ls-list .st{font:600 10px var(--mono);letter-spacing:.08em;text-transform:uppercase}
#loopsurf .ls-list .st[data-st=done],#loopsurf .ls-list .st[data-st=applied]{color:var(--acc)}
#loopsurf .ls-list .st[data-st=failed]{color:var(--bad)}#loopsurf .ls-list .st[data-st=stopped]{color:var(--warn)}
#loopsurf .ls-list small{display:block;color:var(--faint);font-size:11px}
#loopsurf .ls-list .num{font-variant-numeric:tabular-nums;white-space:nowrap}
#loopsurf.view-canvas .ls-list,#loopsurf.view-list .ls-pan,#loopsurf.view-list .ls-haze{display:none}
#loopsurf.view-canvas .ls-list{display:none}
@media(max-width:899px){
 #loopsurf .ls-bar{gap:4px}#loopsurf .ls-bar button{padding:0 8px;letter-spacing:.06em}#loopsurf .ls-bar .sp{display:none}#loopsurf .ls-bar .seg:last-child{margin-left:auto}
 #loopsurf .ls-list{left:var(--gap,8px)!important;right:var(--gap,8px)}
 #loopsurf .ls-list thead{display:none}#loopsurf .ls-list table,#loopsurf .ls-list tbody,#loopsurf .ls-list tr,#loopsurf .ls-list td{display:block;width:100%}
 #loopsurf .ls-list tr[role=row]{padding:8px 4px;border-top:1px solid color-mix(in srgb,var(--faint) 22%,transparent)}#loopsurf .ls-list td{border:0;padding:2px 4px}
 #loopsurf .ls-list td[data-l]::before{content:attr(data-l) " ";font:600 9px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--faint)}
 #loopsurf .ls-card{left:var(--gap,8px);right:var(--gap,8px);width:auto;z-index:9}
 #loopsurf .ls-pan{padding:calc(var(--ls-bar-h,52px) + 12px) 10px 10px!important;align-items:flex-start}
 #loopsurf .ls-g{min-width:640px;max-height:none;margin:0 auto 0 0}
 #loopsurf .ls-runs{justify-content:flex-start}
 #loopsurf .ls-dstage{right:var(--gap,8px)}
}
@media(min-width:700px) and (max-width:899px){#loopsurf .ls-card{right:auto;width:min(340px,calc(100% - 2 * var(--gap,8px)))}}
/* the model window: a frame; the viewport (#vp) is seated inside its body */
#lwin{position:absolute;z-index:6;display:flex;flex-direction:column;box-sizing:border-box;border-radius:16px;background:var(--glass);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid color-mix(in srgb,var(--faint) 40%,transparent);box-shadow:0 10px 34px rgba(0,0,0,.36);overflow:hidden}
#lwin[hidden]{display:none}
#lwin .lw-bar{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 12px;min-height:40px;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
#lwin .lw-bar:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
#lwin .lw-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--dim)}
#lwin select{max-width:42%;min-height:30px;border-radius:9px;border:1px solid color-mix(in srgb,var(--faint) 45%,transparent);background:var(--glass2);color:var(--ink);font:11px var(--mono);padding:0 6px}
#lwin .lw-bar button{min-width:32px;min-height:32px;border:0;border-radius:9px;background:transparent;color:var(--dim);font:700 14px var(--mono);cursor:pointer}
#lwin .lw-bar button:hover{color:var(--ink);background:var(--glass2)}
#lwin .lw-body{position:relative;flex:1;min-height:80px;background:transparent}
#lwin .lw-sum{padding:6px 12px 8px;font:11px var(--mono);color:var(--dim);display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;border-top:1px solid color-mix(in srgb,var(--faint) 25%,transparent)}
#lwin .lw-sum b{color:var(--ink);font-weight:600}
#lwin .lw-sum button{min-height:28px;padding:0 10px;border-radius:9px;border:1px solid var(--acc);background:transparent;color:var(--acc);font:600 10px var(--mono);letter-spacing:.08em;text-transform:uppercase;cursor:pointer}
#lwin .lw-grip{position:absolute;right:0;bottom:0;width:22px;height:22px;cursor:nwse-resize;touch-action:none;z-index:2;background:linear-gradient(135deg,transparent 55%,color-mix(in srgb,var(--faint) 80%,transparent) 55% 62%,transparent 62% 72%,color-mix(in srgb,var(--faint) 80%,transparent) 72% 79%,transparent 79%)}
#lwchip{position:absolute;z-index:6;right:var(--gap,8px);bottom:var(--gap,8px);min-height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--acc);background:var(--glass);color:var(--acc);font:700 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;cursor:pointer}
#lwchip[hidden]{display:none}
#vp.in-loopwin{border-radius:0 0 0 0}
@media(max-width:899px){#lwin{left:0!important;right:0!important;bottom:0!important;top:auto!important;width:auto!important;border-radius:18px 18px 0 0;height:50%!important}#lwin .lw-bar{cursor:default}#lwin .lw-grip{display:none}}
@media(pointer:coarse){#lwin .lw-bar button,#lwin select,#lwchip{min-width:44px;min-height:44px}#lwin .lw-sum button{min-height:44px}}
/* BLOOM: a soft glow on what is live. All of it hangs on body.bloom, so with Bloom off there is none. Static glow; the pulse is dropped under reduced motion. */
body.bloom #loopsurf .ls-g .ln.active rect,body.bloom #loopsurf .ls-g .ln.sel rect{stroke:var(--acc);fill:color-mix(in srgb,var(--acc) 14%,var(--glass));filter:drop-shadow(0 0 4px rgba(var(--ls-glow),.75)) drop-shadow(0 0 14px rgba(var(--ls-glow),.45))}
body.bloom #loopsurf .ls-g .ln.active text,body.bloom #loopsurf .ls-g .ln.sel text{fill:var(--acc)}
body.bloom #loopsurf .ls-g .le.live{stroke:var(--acc);stroke-width:1.8;filter:drop-shadow(0 0 3px rgba(var(--ls-glow),.8))}
body.bloom #loopsurf .ls-run[aria-selected=true],body.bloom #loopsurf .ls-run[data-st=running]{box-shadow:0 0 0 1px rgba(var(--ls-glow),.5),0 0 16px rgba(var(--ls-glow),.38)}
body.bloom #loopsurf .ls-haze.on{opacity:.85;transition:opacity .4s}
body.bloom #loopsurf .ls-stage::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(circle 200px at var(--hx,50%) var(--hy,50%),rgba(var(--ls-glow),.1),transparent 70%);transition:opacity .4s}
body.bloom #loopsurf .ls-stage.hot::after{opacity:1}
body.bloom #lwin{box-shadow:0 10px 34px rgba(0,0,0,.36),0 0 22px rgba(var(--ls-glow),.18)}
body.bloom #loopsurf .ls-g .ln.active rect{animation:lsPulse 1.8s ease-in-out infinite}
@keyframes lsPulse{50%{filter:drop-shadow(0 0 2px rgba(var(--ls-glow),.5)) drop-shadow(0 0 8px rgba(var(--ls-glow),.25))}}
@media(prefers-reduced-motion:reduce){body.bloom #loopsurf .ls-g .ln.active rect{animation:none}body.bloom #loopsurf .ls-haze.on,body.bloom #loopsurf .ls-stage::after{transition:none}}
`;

export function mountLoopsPage({ S, $, h, store, view, pane, act, preview, hist, say, blip }) {
  if (!document.getElementById('loopsurf-style')) { const st = document.createElement('style'); st.id = 'loopsurf-style'; st.textContent = LOOPS_PAGE_CSS; document.head.append(st); }
  const vp = $('#vp'), p = $('#p-loop'); if (!vp || !p || !act) return { sync() {}, destroy() {} };
  const mobile = () => matchMedia('(max-width:899px)').matches, split = () => matchMedia('(min-width:700px)').matches; // split: card and designer side by side (desktop and a phone on its side)
  const nm = (id) => { const d = pane.library && pane.library.get(id); return d ? nameOf(d) : id; };
  const rows = () => buildRows(act.list(), hist(), nm);
  const ui = { sel: null, outcome: 'current', dir: store.get('loopdir') === 'oldest' ? 'oldest' : 'newest', mode: store.get('loopview') === 'list' ? 'list' : 'canvas', ctl: !mobile(), pan: { x: 0, y: 0 }, win: parseWin(store.get('loopwin')) || null, on: false, seated: false };
  if (ui.win && ui.win.state === 'min' && !mobile()) ui.win.state = 'open'; // a minimised desktop window is not remembered as hidden
  let vpStyle = null, graph = null, graphId = null;

  // ---- DOM
  const haze = h('div', { class: 'ls-haze', 'aria-hidden': 'true' });
  const pan = h('div', { class: 'ls-pan' });
  const runsEl = h('div', { class: 'ls-runs', role: 'listbox', 'aria-label': 'Runs, oldest to newest' });
  const stage = h('div', { class: 'ls-stage', 'aria-label': 'Loop graph. Drag to pan.' }, haze, pan);
  pan.append(runsEl);
  const card = h('div', { class: 'ls-card', id: 'ls-card' });
  const list = h('div', { class: 'ls-list', id: 'ls-list' });
  const seg = (name, items) => h('div', { class: 'seg', role: 'group', 'aria-label': name }, items.map(([k, label, fn]) => h('button', { type: 'button', 'data-k': k, 'aria-pressed': 'false', onclick: fn }, label)));
  const modeSeg = seg('Loop view', [['canvas', 'Canvas', () => setMode('canvas')], ['list', 'List', () => setMode('list')]]);
  const ctlBtn = h('button', { type: 'button', id: 'ls-ctl', 'aria-controls': 'ls-card', 'aria-pressed': 'false', onclick: () => setCtl(!ui.ctl) }, 'Controls');
  const dirBtn = h('button', { type: 'button', id: 'ls-dir', 'aria-pressed': 'false', title: 'Newest or oldest first', onclick: () => { ui.dir = ui.dir === 'newest' ? 'oldest' : 'newest'; store.set('loopdir', ui.dir); renderList(); syncBar(); } });
  const winBtn = h('button', { type: 'button', id: 'ls-win', 'aria-controls': 'lwin', 'aria-pressed': 'true', onclick: () => { if (winShown()) { ui.designWin = false; setWin('closed'); } else { ui.designWin = designing(); if (ui.win.state !== 'open') setWin('open'); else { if (mobile() && ui.ctl) ui.ctl = false; relayout(); } } } }, 'Model');
  const centreBtn = h('button', { type: 'button', id: 'ls-centre', title: 'Centre the graph', onclick: () => { if (designing() && pane.canvas) pane.canvas.fit(); else setPan(0, 0); } }, 'Centre');
  const bar = h('div', { class: 'ls-bar', role: 'toolbar', 'aria-label': 'Loops page' }, modeSeg, h('div', { class: 'seg' }, ctlBtn, winBtn), h('span', { class: 'sp' }), h('div', { class: 'seg' }, dirBtn, centreBtn));
  // the window
  const wTitle = h('span', { class: 'lw-title' });
  const wSel = h('select', { 'aria-label': 'Outcome to show', onchange: (e) => showOutcome(e.target.value) });
  const wMin = h('button', { type: 'button', 'aria-label': 'Minimise the model window', title: 'Minimise', onclick: () => setWin('min') }, '–');
  const wClose = h('button', { type: 'button', 'aria-label': 'Close the model window', title: 'Close', onclick: () => setWin('closed') }, '×');
  const wBar = h('div', { class: 'lw-bar', tabindex: 0, role: 'group', 'aria-label': 'Model window. Arrows move it.' }, wTitle, wSel, wMin, wClose);
  const wBody = h('div', { class: 'lw-body', 'aria-hidden': 'true' });
  const wSum = h('div', { class: 'lw-sum', role: 'status' });
  const wGrip = h('div', { class: 'lw-grip', 'aria-hidden': 'true' });
  const win = h('div', { id: 'lwin', role: 'dialog', 'aria-label': 'Model', 'aria-modal': 'false' }, wBar, wBody, wSum, wGrip);
  const chip = h('button', { type: 'button', id: 'lwchip', hidden: true, onclick: () => setWin('open') }, 'Model');
  const dstage = h('div', { class: 'ls-dstage' });
  const surf = h('section', { id: 'loopsurf', 'aria-label': 'Loops' }, stage, list, dstage, card, bar, win, chip);
  document.body.append(surf);
  card.append(p);

  // ---- view mode and controls
  const designing = () => ui.on && ui.mode === 'canvas' && pane.view() === 'canvas' && !!pane.canvas;
  const winShown = () => ui.win.state === 'open' && (!designing() || ui.designWin);
  function dock() { const d = designing(), desk = d && split(); surf.classList.toggle('designing', desk); if (pane.canvas) pane.canvas.dock(desk ? dstage : null); }
  function setMode(m) { ui.mode = m; store.set('loopview', m); syncBar(); renderList(); renderStage(); relayout(); }
  function setCtl(on) { ui.ctl = !!on; if (mobile()) { if (on && ui.win.state === 'open') { ui.autoMin = true; ui.win.state = 'min'; } else if (!on && ui.autoMin) { ui.autoMin = false; ui.win.state = 'open'; } } syncBar(); relayout(); }
  function syncBar() {
    dock(); surf.classList.toggle('view-list', ui.mode === 'list'); surf.classList.toggle('view-canvas', ui.mode === 'canvas'); surf.classList.toggle('ctl-open', ui.ctl);
    for (const b of modeSeg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.k === ui.mode));
    ctlBtn.setAttribute('aria-pressed', String(ui.ctl)); winBtn.setAttribute('aria-pressed', String(winShown()));
    dirBtn.hidden = ui.mode !== 'list'; dirBtn.textContent = ui.dir === 'newest' ? 'Newest first' : 'Oldest first'; dirBtn.setAttribute('aria-pressed', String(ui.dir === 'oldest'));
    centreBtn.hidden = ui.mode !== 'canvas';
    { const { H } = area(); surf.style.setProperty('--ls-bot', winShown() ? (mobile() ? Math.round(H * 0.5) + 8 : ui.win.y > H * 0.4 ? H - ui.win.y + 8 : 8) + 'px' : '8px'); }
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
    if (!recent.length) { runsEl.append(h('span', { class: 'ls-empty' }, 'No runs yet. Set a goal in the controls and run the loop.')); }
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
    if (!model.length) { list.append(h('p', { class: 'ls-empty' }, 'No loop activity yet. Runs and saved loops are listed here with the time they happened.')); return; }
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
    wTitle.textContent = (S.project.name || 'Project') + (r ? ' · ' + r.name : '') ;
    wTitle.title = wTitle.textContent;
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
        const ck = o.checks || []; wSum.append(fact('Round', o.label.replace('Round ', '')), fact('Checks', ck.length ? `${ck.filter((c) => c.pass).length}/${ck.length} pass` : 'n/a'), fact('Score', o.score != null ? String(o.score) : 'n/a'));
        wSum.append(h('span', {}, 'No model is kept for a round, so the window shows the current model.')); return;
      }
    } else {
      const r = preview && preview.show(o.project); sum = r && r.summary; if (r && r.unsupported) note = r.unsupported;
    }
    if (sum) wSum.append(fact('Size', sum.size), fact('Mass', sum.mass + ' (estimate)'), fact('Checks', sum.checks));
    if (note) wSum.append(h('span', {}, note));
    if (o.project) wSum.append(h('button', { type: 'button', title: 'Apply as one undoable step', onclick: () => { if (preview) preview.restore(); if (pane.applyOutcome(o.project, o.label.toLowerCase())) { ui.outcome = 'current'; fillWindow(); showOutcome('current'); } else showOutcome(key); } }, 'Apply'));
    if (!quiet) blip && blip(520, 0.04);
  }

  // ---- window geometry: kept in surface coordinates, clamped inside the page
  const area = () => ({ W: surf.clientWidth || innerWidth, H: surf.clientHeight || innerHeight });
  const reserve = () => { if (mobile()) return 0; const rc = $('#rcol'), e = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--edge')) || 16; return (rc ? rc.offsetWidth : 60) + e + 8; };
  function geom() {
    const { W, H } = area();
    const padTop = mobile() ? 8 : (bar.offsetHeight || 36) + 16; // the title bar always stays clear of the strip
    if (!ui.win) ui.win = { ...defaultRect(W, H, { reserveR: reserve(), padTop }), state: 'open' };
    ui.win = { ...ui.win, ...clampRect(ui.win, W, H, { reserveR: reserve(), padTop }) };
  }
  const saveWin = () => store.set('loopwin', JSON.stringify(ui.win));
  function setWin(state) {
    ui.autoMin = false; ui.win.state = state; saveWin(); if (state === 'open' && mobile() && ui.ctl) { ui.ctl = false; syncBar(); }
    relayout(); blip && blip(state === 'open' ? 700 : 400, 0.04);
  }
  function relayout() {
    if (!ui.on) return;
    geom(); syncBar();
    if (!designing()) ui.designWin = false;
    const open = winShown(), phone = mobile();
    win.hidden = !open; chip.hidden = !(ui.win.state === 'min' && phone && !designing()); winBtn.setAttribute('aria-pressed', String(open));
    if (!phone) { win.style.left = ui.win.x + 'px'; win.style.top = ui.win.y + 'px'; win.style.width = ui.win.w + 'px'; win.style.height = ui.win.h + 'px'; }
    else { for (const k of ['left', 'top', 'width', 'height']) win.style[k] = ''; }
    seat();
  }
  // the one viewport: #vp keeps its renderer; it is placed over the window's body while the page is up, and given back exactly as it was
  function seat() {
    if (!ui.on) return;
    const open = winShown();
    if (!ui.seated) { vpStyle = vp.getAttribute('style'); ui.seated = true; document.body.classList.add('loops-vp'); }
    const r = wBody.getBoundingClientRect();
    Object.assign(vp.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: Math.max(1, r.width) + 'px', height: Math.max(1, r.height) + 'px', right: 'auto', bottom: 'auto', zIndex: '4', visibility: open ? '' : 'hidden', borderRadius: '0' });
    if (view && view.setInset) { view.setInset(0); view.setSideInset && view.setSideInset(0); }
  }
  function unseat() {
    if (!ui.seated) return; ui.seated = false; document.body.classList.remove('loops-vp');
    if (vpStyle == null) vp.removeAttribute('style'); else vp.setAttribute('style', vpStyle);
    if (preview) preview.restore();
    dispatchEvent(new Event('resize')); // the Design page works out its own insets again
  }
  // drag by the title bar, resize by the grip, or from the keyboard
  let wd = null;
  wBar.addEventListener('pointerdown', (e) => { if (mobile() || e.target.closest('button,select')) return; wd = { x: e.clientX, y: e.clientY, r: { ...ui.win }, kind: 'move' }; wBar.setPointerCapture(e.pointerId); });
  wGrip.addEventListener('pointerdown', (e) => { if (mobile()) return; e.stopPropagation(); wd = { x: e.clientX, y: e.clientY, r: { ...ui.win }, kind: 'size' }; wGrip.setPointerCapture(e.pointerId); });
  const mv = (e) => { if (!wd) return; const dx = e.clientX - wd.x, dy = e.clientY - wd.y; ui.win = { ...ui.win, ...(wd.kind === 'move' ? { x: wd.r.x + dx, y: wd.r.y + dy } : { w: wd.r.w + dx, h: wd.r.h + dy }) }; relayout(); };
  const up = () => { if (wd) { wd = null; saveWin(); } };
  for (const el of [wBar, wGrip]) { el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); }
  wBar.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; if (!d || mobile()) return; e.preventDefault();
    ui.win = e.shiftKey ? { ...ui.win, w: ui.win.w + d[0], h: ui.win.h + d[1] } : { ...ui.win, x: ui.win.x + d[0], y: ui.win.y + d[1] }; relayout(); saveWin();
  });
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (ui.on) { relayout(); placeHaze(); } }).observe(surf);
  addEventListener('resize', () => { if (ui.on) relayout(); });

  // ---- live updates from the loop pane and the activity log
  const refreshAll = () => { if (!ui.on) return; renderStage(); renderList(); fillWindow(); syncBar(); };
  ui.lastRun = pane.state.runId || null;
  pane.subscribe(() => { if (!ui.on) return; renderStage(); syncBar(); relayout(); const rid = pane.state.runId; if (rid && rid !== ui.lastRun && !pane.state.running) { ui.lastRun = rid; setSel(rid); } });
  act.subscribe(() => { if (ui.on) { renderStage(); renderList(); markRows(false); } });

  // ---- page changes (page-tabs calls sync() whenever the page is derived)
  function sync() {
    const on = document.body.dataset.page === 'loops';
    if (on === ui.on) { if (on) relayout(); return; }
    ui.on = on;
    if (on) {
      if (mobile()) { ui.ctl = false; if (ui.win && ui.win.state === 'open') ui.win.state = 'open'; }
      requestAnimationFrame(() => { geom(); refreshAll(); relayout(); if (!ui.sel) { const first = sortRows(rows().filter((r) => r.kind === 'run'), 'newest')[0]; if (first) setSel(first.id); else showOutcome('current', { quiet: true }); } else showOutcome(ui.outcome, { quiet: true }); relayout(); });
    } else unseat();
  }
  geom();
  return { sync, setSel, setMode, state: ui, relayout, destroy() { unseat(); surf.remove(); } };
}
