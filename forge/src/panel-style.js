// The left panel as one fixed card, the Layers / Params / Check rows on one grid, and the units popover.
// Injected last, with id-weighted selectors, so it settles the older per-feature rules scattered through the page CSS.
// Sizes: the card is one width per breakpoint and one top/bottom (it never grows or shrinks with its content; the pane scrolls inside),
// parts rows are 76 px (84 on touch) with the same columns on every row, and #unitpop is an opaque card that fits its controls.
const NOT_WIDE = ':not([data-page=loops])'; // Design and Analysis share the one fixed card; the Loops page has its own surface
export const PANEL_CSS = `
:root{--lp-w:340px;--lp-pad:12px;--row-h:76px;--lp-hit:32px}
@media(pointer:coarse){:root{--row-h:84px;--lp-hit:44px}}
@media(pointer:coarse){#offtoast .chip{min-width:44px}}
@media(max-width:899px){:root{--row-h:84px;--lp-hit:44px}}

/* ── one card: fixed width, fixed top and bottom, the tab strip first, the pane scrolls ── */
@media(min-width:900px){
 html body${NOT_WIDE} #left.sec{display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;overflow:clip;left:calc(16px + var(--sal,0px));top:calc(64px + var(--sat,0px));bottom:calc(var(--tabs-h,0px) + 12px);height:auto;max-height:none;width:var(--lp-w);padding:var(--lp-pad)}
}
@media(min-width:900px) and (pointer:coarse){:root{--lp-w:372px}}
html body${NOT_WIDE} #left.sec>.ptabs{flex:none;margin:0 0 10px}
html body[data-page=analysis] #left.sec>.ptabs,html body[data-page=reports] #left.sec>.ptabs{display:none} /* the Analysis page is one pane; the Layers / Params / Check strip belongs to Design */
html body #left.sec::before,html body #inspsec.sec::before{flex:none}
html body #left.sec>.pane{flex:1 1 0;min-height:0;overflow-y:auto;overflow-x:hidden;margin:0 calc(var(--lp-pad) * -1);padding:0 var(--lp-pad);scrollbar-gutter:stable;overscroll-behavior:contain}
html body #left.sec>.pane[hidden]{display:none}
@media(max-width:899px) and (min-height:521px){
 html body${NOT_WIDE} #left.sec.show,html body #inspsec.sec.show{display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;overflow:clip;height:min(calc(var(--vh,100vh) * .5),calc(var(--vh,100vh) - var(--tabs-h,0px) - 72px));max-height:none;padding:var(--lp-pad) var(--lp-pad) 8px}
 html body.kbd #left.sec.show,html body.kbd #inspsec.sec.show{height:min(calc(var(--vh,100vh) * .5),calc(var(--vh,100vh) - var(--kb,0px) - 80px))}
 html body[data-page=analysis] #left.sec.show,html body[data-page=reports] #left.sec.show{height:auto} /* Analysis is a full-height sheet (top bar to page bar, scrolling inside): its results are not cut at half the view; the prompt and dock are hidden behind it */
}
html body #inspsec.sec.show>.sbody{flex:1 1 0;min-height:0;overflow-y:auto;overscroll-behavior:contain}
html body #inspsec.sec.show>.ptabs{flex:none}
@media(max-width:899px) and (max-height:520px){html body #left.sec.show,html body #inspsec.sec.show{display:flex;flex-direction:column;overflow:hidden}}

/* ── Layers: header, chips, legend ── */
#left #p-layers{display:flex;flex-direction:column;gap:0}
#left #p-layers[hidden]{display:none}
#left .lhd{margin:0 0 4px;min-height:32px;gap:8px}
#left .sub{margin:14px 0 6px}
#left #p-layers .asmhd{display:flex;flex-wrap:nowrap;align-items:baseline;gap:8px;flex:1 1 0;min-width:0;margin:0 10px 0 0} /* the board's name, its solids and the fold of its tools are one row */
#left #p-layers .asmhd .asmname{flex:1 1 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#left #p-layers .asmhd .asmcount{flex:none;white-space:nowrap}
#left #p-layers .asmctl{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:0 0 8px;padding:0}
#left #p-layers .asmctl>.tag{flex:0 0 100%;margin:4px 0 0;white-space:nowrap}
#left #p-layers .asmctl .chip{min-height:var(--lp-hit);display:inline-flex;align-items:center;justify-content:center;padding:0 12px;white-space:nowrap;text-align:center}
@media(pointer:coarse){#left #p-layers .asmctl{gap:6px}#left #p-layers .asmctl .chip{padding:0 9px}}
#left #p-layers .asmctl .i,#left #p-layers .asmctl .ib{margin:0}
#left #p-layers .asmctl .chip[data-turn=reset]{order:8}#left #p-layers .asmctl .i,#left #p-layers .asmctl button.i{order:9}
#left #p-layers .legend.asmlegend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:2px 0 8px;padding:0}
#left #p-layers .legend.asmlegend>span{white-space:nowrap}
#left #p-layers .legend.asmlegend>.tag{margin-left:auto}
#left #p-layers .asmq{margin:0 0 8px}#p-layers #asm-board[open]~.asmq{display:none} /* the filter box itself is in view then */
#left #p-layers .asmfilter{width:100%;box-sizing:border-box;margin:0 0 8px;height:var(--lp-hit)}

/* ── parts rows: one grid for every row. line 1 swatch, name, size; line 2 role select (left), the x N chip, the cluster (right) ── */
#left #p-layers .asmlist{display:flex;flex-direction:column;gap:4px}
#left #p-layers .row.asmrow{display:grid;grid-template-columns:12px minmax(0,1fr) auto;grid-template-rows:24px var(--lp-hit);column-gap:8px;row-gap:4px;align-items:center;box-sizing:border-box;height:var(--row-h);min-height:var(--row-h);padding:8px 8px 8px 10px;margin:0;flex-wrap:nowrap}
@media(pointer:coarse),(max-width:899px){#left #p-layers .row.asmrow{padding-top:6px;padding-bottom:6px}}
#left #p-layers .row.asmrow .sw{grid-column:1;grid-row:1;justify-self:start}
#left #p-layers .row.asmrow .nm{grid-column:2;grid-row:1;display:flex;align-items:center;gap:6px;min-width:0;max-width:none;margin:0;flex:none;white-space:nowrap;overflow:hidden;font-size:var(--t-4);line-height:24px}
#left #p-layers .row.asmrow .nm .nt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#left #p-layers .row.asmrow .nm .tag{flex:none}
#left #p-layers .row.asmrow .dims{grid-column:3;grid-row:1;margin:0;text-align:right;white-space:nowrap;font-size:var(--t-1);letter-spacing:.02em;text-transform:none;font-variant-numeric:tabular-nums}
#left #p-layers .row.asmrow .arl2{grid-column:2 / 4;grid-row:2;display:flex;align-items:center;gap:6px;min-width:0}
#left #p-layers .row.asmrow select{flex:0 1 128px;width:128px;min-width:88px;height:var(--lp-hit);min-height:var(--lp-hit);box-sizing:border-box;margin:0;padding:0 8px;font-size:var(--t-3)}
#left #p-layers .row.asmrow .many{flex:none;min-width:var(--lp-hit);height:var(--lp-hit);min-height:var(--lp-hit);width:auto;box-sizing:border-box;padding:0 6px;border-radius:var(--item-r);display:inline-grid;place-items:center;font-size:var(--t-2);max-height:none}
#left #p-layers .row.asmrow .rcl{margin-left:auto;display:flex;gap:2px;flex:none}
#left #p-layers .row.asmrow .pbtn{width:var(--lp-hit);height:var(--lp-hit)}
#left #p-layers .row.asmrow.sel{background:rgba(var(--pal-mint-rgb),.12)}
body.light #left #p-layers .row.asmrow.sel{background:rgba(var(--pal-pine-rgb),.12)}
#left #p-layers .ptray{margin:2px 0 4px}

/* ── Layers: body and step rows on the same 8 px rhythm ── */
#left #p-layers .row.grp,#left #p-layers .row.feat{box-sizing:border-box;min-height:var(--lp-hit);padding-top:2px;padding-bottom:2px}
#left #p-layers .row.grp{margin-top:4px}

/* ── Params: label column, value field, actions on one grid ── */
#left #p-params .prow{display:grid;grid-template-columns:minmax(0,1fr) 96px auto auto auto;align-items:center;gap:6px;padding:0 8px;min-height:var(--lp-hit)}
@media(pointer:fine){#left #p-params .prow{grid-template-columns:minmax(0,1fr) 112px auto auto auto}}
#left #p-params .prow .pn{grid-column:1}
#left #p-params .prow .pe{grid-column:2;width:100%;flex:none;min-width:0;box-sizing:border-box;height:var(--lp-hit);min-height:var(--lp-hit)}
#left #p-params .prow .pv{grid-column:3}#left #p-params .prow .pv:empty{display:none}
/* a row with a computed value (an expression) gives the label room on a phone: a narrower field and a smaller value, so the label wraps to two lines at most and the row stays 44 px */
@media(pointer:coarse) and (max-width:600px){#left #p-params .prow:has(.pv:not(:empty)){grid-template-columns:minmax(0,1fr) 72px auto auto auto;gap:4px}#left #p-params .prow .pv{min-width:0;font-size:var(--t-1)}}
#left #p-params .prow.add{display:grid;grid-template-columns:96px minmax(0,1fr) auto;gap:6px}
#left #p-params .prow.add .pn-in{grid-column:1;width:100%;box-sizing:border-box;height:var(--lp-hit);flex:none}
#left #p-params .prow.add .pe{grid-column:2;min-width:0}

/* ── Check: same side padding, icon column, label column ── */
#left #p-check .sub{margin:4px 0 8px}
#left #p-check .chips{margin:0 0 8px}
#left #p-check .row.crow{display:grid;grid-template-columns:20px minmax(0,1fr);column-gap:8px;row-gap:2px;align-items:start;padding:6px 8px;min-height:var(--lp-hit)}
#left #p-check .row.crow .ico{width:20px;text-align:center}
#left #p-check .row.crow .nm{flex:none;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere}
#left #p-check .row.crow .tag,#left #p-check .row.crow .run-it{grid-column:2;margin-left:0;max-width:none;white-space:normal;overflow-wrap:anywhere;text-transform:none}
#left #p-check .row.crow .run-it{justify-self:start;margin-top:4px;min-height:var(--lp-hit)}
#left #p-check .facts{margin:8px 0}
#left #p-check .facts div{padding:0 8px}
#left .empty{padding:10px 8px}

/* ── Settings dialog: one rhythm between fields, toggles and notes ── */
#settings .sg{gap:12px}
#settings .sg>.note,#settings .sg>.orow,#settings .sg>.chk,#settings .sg>.fld{margin:0}
#settings .chk{min-height:var(--lp-hit);display:flex;align-items:center}

/* ── units popover: opaque, as wide as its controls (min 280), equal segments, one label column ── */
html body #unitpop.pop{--pop-bg:var(--pal-glass-base);background:var(--pal-glass-base)!important;backdrop-filter:none;-webkit-backdrop-filter:none;width:max-content;min-width:280px;max-width:calc(100vw - 16px);box-sizing:border-box;padding:12px;gap:0;align-items:stretch;border:1px solid var(--pt-line,rgba(255,255,255,.16));box-shadow:0 10px 30px rgba(0,0,0,.45)}
html body.light #unitpop.pop{--pop-bg:var(--pal-pop-light);background:var(--pal-pop-light)!important}
#unitpop .mh{padding:0 0 4px}
#unitpop .ufld{display:grid;grid-template-columns:76px minmax(0,1fr);align-items:center;column-gap:12px;margin:8px 0}
#unitpop .ul{white-space:nowrap}
#unitpop .seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;width:100%;box-sizing:border-box}
#unitpop .seg .ib{min-width:0;width:100%;padding:0}
#unitpop .step{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr);align-items:center;gap:2px;width:100%;box-sizing:border-box}
#unitpop .step .ib{width:100%;min-width:0}
#unitpop output{min-width:0;text-align:center}
#unitpop .lnk{justify-self:end;align-self:end;margin:2px 0 0;padding:6px 0}
@media(max-width:899px){html body #unitpop.pop{left:8px!important;right:8px!important;top:auto!important;bottom:calc(var(--tabs-h,0px) + 8px)!important;width:auto;max-width:none;border-radius:var(--bar-r) var(--bar-r) var(--bar-r) var(--bar-r)}}
/* loop library cards: one card per loop (rounded, padded, spaced), label left and value right on aligned rows, the actions as one wrapping row of equal pills */
html body .ltable tr{background:var(--glass2);border:0;border-radius:var(--bar-r);padding:12px var(--pad-x);margin:0 0 var(--gap)}
html body .ltable td{box-sizing:border-box}
html body .ltable tr.cur{background:rgba(var(--pal-mint-rgb),.09)}html body .ltable tr.cur td{background:none}
html body .ltable td.acts{margin:0;width:100%;display:flex;flex-wrap:wrap;gap:max(var(--gap),8px);justify-content:flex-start;padding:10px 0 0}
html body .ltable td.acts .chip,html body .ltable td.acts button{width:auto;height:var(--ctl);min-height:var(--ctl);min-width:var(--ctl);max-height:none;padding:0 14px;margin:0;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;line-height:1}
html body .ltable td.acts .chip:disabled{opacity:.45}
/* loop graph: edge labels on a pill so no wire runs through the letters */
.lgraph .llbg{fill:var(--ls-bg,var(--pal-night));stroke:var(--quiet);stroke-width:.4}
body.light .lgraph .llbg{fill:var(--ls-bg,var(--pal-paper))}
.lgraph .ll{fill:var(--dim);font-size:7.5px}
`;
export function mountPanelStyle() {
  if (typeof document === 'undefined' || document.getElementById('panel-style')) return;
  const s = document.createElement('style'); s.id = 'panel-style'; s.textContent = PANEL_CSS; document.head.append(s);
}
