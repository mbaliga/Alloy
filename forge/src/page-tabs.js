// Page-level tabs: MODEL, LOOPS, ANALYSIS, RENDER, REPORTS (the Model page's internal id is 'design'), as rounded glass pills at the left of the bottom bar (the status items sit at its right). The page is the design (viewport, Layers/Params/Check, Inspector,
// prompt) or one of four work areas that get real room: a wide panel beside the viewport on a desktop, a full-screen sheet on a phone.
// Any unselected tab can be dragged out of the bar (or popped out from the keyboard): it becomes a window over the current page (src/popout.js) and the tab shows a popped state.
// Which tab is current is derived from the left panel's pane (S.pane), so every old way of opening Analyze or Loop (a chip, the header
// flask, the bottom bar) lands on the right tab. The choice is remembered in this browser only.
import { renderEnabled } from './render/flag.js';
const KEY = 'forge.page';
export const PAGE_OF = { analyze: 'analysis', loop: 'loops', reports: 'reports', render: 'render' };
export const pageOf = (pane) => PAGE_OF[pane] || 'design';

export const PAGE_CSS = `
/* LAYOUT TOKENS. One grid for the whole periphery (docs/STYLE.md "Chrome"): --edge is the margin from the window edge on ALL four sides (header, panels, Inspector, right column,
   bottom stack and bar all use it), --gap the space between neighbours, --top the first row under the header (measured, so nothing can overlap the header cluster),
   --ctl the control size (40 mouse / 44 touch), --bar-pad the padding of every bar, --bar-h = --ctl + 2 * --bar-pad the height of every bar row, --bar-r the one corner radius,
   --pad-x the inset of text in cards (it puts text under the glyph of the first icon above it), --rw the width of the header cluster and the Inspector card (one width), --lp-w (panel-style.js) the width of the logo group and the left panel,
   --rcol-w the right column. The right column (#rcol: readout, view toolkit, navigation bar) is bottom-anchored above the bar and right-aligned to --edge,
   exactly where the header cluster and the Inspector card end. */
:root{--pth:0px;--edge:16px;--gap:8px;--hdr-b:56px;--top:calc(var(--hdr-b) + var(--gap));--ctl:40px;--bar-pad:4px;--bar-h:calc(var(--ctl) + 2 * var(--bar-pad));--pad-x:calc(var(--bar-pad) + 8px);--bar-r:20px;--rw:364px;--rcol-w:var(--bar-h);--rcol-h:0px;--bar-bottom:var(--edge);--tab-r:14px;--item-r:12px;--tab-h:var(--ctl);--sbh:var(--bar-h);--pt-fill:rgba(255,255,255,.1);--pt-hover:rgba(255,255,255,.06);--pt-shadow:0 2px 10px rgba(0,0,0,.32);--vk:88px;--rcol-reserve:calc(var(--vk) + 4px + 44px + var(--gap))}
body.light{--pt-fill:rgba(255,255,255,.92);--pt-hover:rgba(0,0,0,.05);--pt-shadow:0 2px 8px rgba(var(--pal-shadow-slate-rgb),.18)}
@media(pointer:coarse){:root{--ctl:44px;--rw:400px}} /* 44 px targets on touch, 40 px with a mouse: every bar is --ctl + 2 * --bar-pad high */
/* with a mouse the Inspector (and the header cluster, one width) stays right of 75 % of the width, 4 px clear, so a selection never puts it over the middle of the model */
@media(min-width:900px) and (pointer:fine){:root{--rw:clamp(300px,calc(25vw - var(--edge) - var(--sar,0px) - 4px),364px)}}
@media(max-width:899px){:root{--edge:10px;--gap:6px;--vk:72px}}
.phone-only{display:none!important}
/* ONE continuous rounded glass bar along the bottom: layout tabs at the left, status items at the right, inset from the window by --edge */
#botstrip{position:fixed;z-index:11;left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar));bottom:calc(var(--bar-bottom) + var(--sab));display:flex;align-items:center;gap:var(--gap);height:var(--sbh);padding:var(--bar-pad);border-radius:var(--bar-r);box-shadow:0 6px 24px rgba(0,0,0,.22)}
.pgtabs{display:flex;align-items:center;flex:none;gap:var(--gap);height:var(--tab-h)}
.pgtabs button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:0;height:var(--tab-h);margin:0;padding:8px 16px;box-sizing:border-box;font-size:var(--t-4);font-weight:500;line-height:1;color:var(--dim);white-space:nowrap;background:transparent;border:0;border-radius:var(--tab-r);box-shadow:none;transition:background .15s,color .15s,box-shadow .15s}
.pgtabs button:hover{color:var(--ink);background:var(--pt-hover)}
.pgtabs button[aria-selected=true]{color:var(--acc);font-weight:600;background:var(--pt-fill);box-shadow:var(--pt-shadow)}
.pgtabs button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.pgtabs .pt-l{overflow:hidden;text-overflow:ellipsis}
.pt-b{position:absolute;top:3px;right:3px;display:inline-flex;align-items:center;justify-content:center;min-width:12px;height:12px;padding:0 2px;border-radius:999px;background:var(--acc);color:var(--bg,var(--pal-tab-dark));font-size:var(--t-1);letter-spacing:0;line-height:1}
.pt-b[hidden]{display:none}
.pt-b[data-s=run]{background:none;color:var(--acc);animation:ptpulse 1.1s ease-in-out infinite}
@keyframes ptpulse{50%{opacity:.3}}
@media(prefers-reduced-motion:reduce){.pt-b[data-s=run]{animation:none}}
body.kbd #botstrip{display:none}
/* status bar: icons only (the name is the tooltip on hover and the long-press bubble on touch; aria-label is always set); pressed = accent text on a tinted pill */
#statusbar{margin-left:auto;display:flex;align-items:center;min-width:0;height:var(--tab-h)}
#sbitems{display:flex;align-items:center;gap:2px;height:100%}
#statusbar .sbi,#statusbar .itog{margin:0;position:relative;display:inline-flex;flex-direction:row;align-items:center;justify-content:center;gap:5px;width:auto;min-width:36px;height:var(--tab-h);padding:0 8px;border:0;border-radius:var(--item-r);background:none;box-shadow:none;transform:none;color:var(--dim);font-family:var(--mono);font-size:var(--t-1);font-weight:600;letter-spacing:.08em;line-height:1;cursor:pointer;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
#statusbar .sbi:hover,#statusbar .itog:hover{color:var(--ink);background:var(--pt-hover)}
#statusbar .itog.on,#statusbar .itog[aria-checked=true],#statusbar .sbi[aria-pressed=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 16%,transparent);box-shadow:none}
#statusbar .sbi:focus-visible,#statusbar .itog:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
#statusbar .sbi .cnt{font-size:var(--t-1)}
#statusbar .sbi .cnt:empty{display:none}
#statusbar .kchip{gap:6px;background:none}#statusbar #kname{font-size:var(--t-1);letter-spacing:.08em;text-transform:uppercase;color:inherit}
#statusbar #kstate{position:static;flex:none;max-width:150px;padding:0 6px 0 0;font-size:var(--t-1);line-height:var(--tab-h);background:none;backdrop-filter:none;-webkit-backdrop-filter:none;color:var(--dim)}
#statusbar #kstate:empty{display:none}
.sbsep{width:1px;height:14px;margin:0 4px;background:color-mix(in srgb,var(--quiet) 40%,transparent)}
.sbread{padding:0 6px;font-family:var(--mono);font-size:var(--t-1);letter-spacing:.06em;color:var(--ink);text-transform:uppercase;white-space:nowrap}
#statusbar #sb-more{display:none}
#statusbar .rwrap{position:relative;display:inline-flex;align-self:stretch;align-items:stretch}
#statusbar .secctl{position:absolute;right:0;left:auto;top:auto;bottom:calc(100% + 14px);transform:none;z-index:12}
body>#secctl.flyout{z-index:12;margin:0;flex-basis:auto} /* placed under the header by src/viewport.js on every screen: never over the prompt or the dock row */
#unitpop{width:244px;padding:10px;z-index:20}
#unitpop .ufld{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0}
#unitpop .ul{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.1em;text-transform:uppercase;color:var(--quiet)}
#unitpop .seg{display:inline-flex;gap:2px;padding:2px;border-radius:var(--item-r);background:var(--glass2)}
#unitpop .seg .ib{min-width:34px;height:28px;padding:0 6px;border-radius:var(--item-r);font-family:var(--mono);font-size:var(--t-2)}
#unitpop .seg .ib[aria-pressed=true]{background:var(--panel);color:var(--acc);box-shadow:0 0 0 1px color-mix(in srgb,var(--acc) 40%,transparent)}
#unitpop .step{display:inline-flex;align-items:center;gap:6px;font-family:var(--mono)}
#unitpop .step .ib{width:30px;height:28px;border-radius:var(--item-r);background:var(--glass2);font-size:var(--t-5)}
#unitpop output{min-width:16px;text-align:center}
#unitpop .lnk{margin-top:2px}
@media(pointer:coarse){#unitpop .seg .ib,#unitpop .step .ib{min-height:44px;min-width:44px}body #statusbar .sbi,body #statusbar .itog{min-width:44px;height:44px}}
/* RIGHT COLUMN: legend (wide screens), readout, view toolkit, navigation bar. Bottom-anchored above the bar, right edge = --edge (the header cluster's and the Inspector's right edge). */
#rcol{position:fixed;z-index:5;right:calc(var(--edge) + var(--sar));bottom:calc(var(--tabs-h) + var(--gap) + var(--gap));display:flex;flex-direction:column;align-items:flex-end;gap:var(--gap);pointer-events:none}
#rcol>*{pointer-events:auto}
#rcol #stats{position:static;right:auto;bottom:auto;top:auto;max-width:min(260px,calc(100vw - 2 * var(--edge)));max-height:108px;overflow:hidden;align-items:flex-end;pointer-events:none}
#rcol #stats:empty{display:none}
#stats [data-act=drop-to-bed]{pointer-events:auto;cursor:pointer} /* the readout lets clicks through to the model; its one button does not */
@media(pointer:coarse){#stats [data-act=drop-to-bed]{min-height:44px;min-width:44px}#rcol #stats:has([data-act=drop-to-bed]){max-height:none}}
#rcol #viewkit{position:relative;left:auto;bottom:auto;display:flex;flex-direction:row;align-items:flex-start;gap:4px;pointer-events:none}
#rcol #viewkit>*{pointer-events:auto}
#vk-cv{width:var(--vk);height:var(--vk);touch-action:manipulation;-webkit-touch-callout:none}
#vk-iso{display:inline-flex;align-items:center;justify-content:center;min-width:32px;height:32px;padding:0 6px;border-radius:var(--item-r);background:none;font-family:var(--mono);font-size:var(--t-1);font-weight:700;letter-spacing:.1em;color:var(--dim);-webkit-touch-callout:none;user-select:none}
#vk-iso:hover{color:var(--acc);background:var(--glass2)}
@media(pointer:coarse){#vk-iso{min-width:44px;height:44px}}
#rcol #rail{position:static;top:auto;right:auto;transform:none;width:var(--rcol-w);padding:var(--bar-pad);gap:2px;border-radius:var(--bar-r);max-height:none;overflow:visible;align-items:center}
#rcol #rail .rbtn{width:calc(var(--rcol-w) - 2 * var(--bar-pad));min-width:0;height:calc(var(--rcol-w) - 2 * var(--bar-pad));min-height:0;padding:0;border-radius:var(--item-r);flex-direction:row;color:var(--dim);-webkit-touch-callout:none}
@media(pointer:coarse){#rcol #rail .rbtn{min-width:44px;min-height:44px}}
#rcol #rail .rbtn:hover{color:var(--ink)}
#rcol #rail .rbtn[aria-pressed=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 16%,transparent);box-shadow:none}
/* everything at the bottom stacks above the bar (--tabs-h is measured from it) */
#bottom{bottom:calc(var(--tabs-h) + 6px)}
body.kbd #bottom{bottom:calc(var(--kb) + 6px)}
/* header, panels and Inspector share the edge token and the --top row */
header{left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar))}
@media(min-width:900px){
 #left{left:calc(var(--edge) + var(--sal));top:var(--top)}
 #inspsec{top:var(--top)}
 #bottom{width:calc(100vw - 2 * (var(--edge) + var(--rcol-reserve) + max(var(--sal), var(--sar))))}
 #left{max-height:calc(var(--vh) - var(--top) - var(--tabs-h) - var(--gap) - var(--gap))}
 #inspsec{right:calc(var(--edge) + var(--sar));max-height:max(120px,calc(var(--vh) - var(--top) - var(--tabs-h) - 3 * var(--gap) - var(--rcol-h)))}
 #rcol #legend{position:static;left:auto;right:auto;bottom:auto;width:min(280px,calc(100vw - 2 * var(--edge)))}
 #layersdlg{right:calc(var(--edge) + var(--sar) + var(--rcol-w) + var(--gap))}
 body[data-page=analysis] #left,body[data-page=reports] #left,body[data-page=loops] #left{width:clamp(320px,calc(100vw - 324px - 96px),700px);max-height:calc(var(--vh) - var(--top) - var(--tabs-h) - 2 * var(--gap))}
 body[data-page=analysis] #bottom,body[data-page=reports] #bottom,body[data-page=loops] #bottom{opacity:.0;pointer-events:none}
}
@media(max-width:899px){
 header{z-index:12;top:calc(var(--sat) + var(--edge) * .8)}
 #botstrip{--tab-h:44px}
 .pgtabs{flex:1 1 auto;min-width:0}
 .pgtabs button{flex:1 1 0;padding:0 6px}
 #statusbar{flex:none;margin-left:0}
 #statusbar #sb-more,#statusbar #layers-btn{display:inline-flex;width:44px;justify-content:center;padding:0}
 #statusbar #layers-btn{order:-1}
 #sbitems{display:none}
 #sbitems.open{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;position:fixed;right:calc(var(--edge) + var(--sar));bottom:calc(var(--tabs-h) + var(--gap));width:min(340px,calc(100vw - 2 * var(--edge)));height:auto;padding:8px;border-radius:var(--bar-r);background:var(--panel);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 8px 30px rgba(0,0,0,.4);z-index:13}
 #sbitems.open .sbsep{display:none}
 #bottom{bottom:calc(var(--tabs-h) + var(--gap))}
 #moremenu{bottom:calc(var(--tabs-h) + var(--gap))}
 #expm{bottom:calc(var(--tabs-h) + var(--gap) + 6px)}
 #rcol{bottom:calc(var(--vh) - var(--bot-top) + var(--gap))}
 body:has(#left.show) #rcol,body:has(#inspsec.show) #rcol{display:none}
 body[data-page=analysis] #bottom,body[data-page=reports] #bottom{display:none} /* the Analysis sheet owns the screen: no prompt or dock behind it (as Loops) */
 body[data-page=analysis] #left.show,body[data-page=reports] #left.show,body[data-page=loops] #left.show{top:var(--top);bottom:var(--tabs-h);max-height:none;border-radius:var(--bar-r) var(--bar-r) 0 0;z-index:10}
  body[data-page=analysis] #layersdlg,body[data-page=reports] #layersdlg,body[data-page=loops] #layersdlg{z-index:11} /* the Layers sheet opens over the full-height analysis sheet, not under it */
 body[data-page=analysis] #left.show::before,body[data-page=reports] #left.show::before,body[data-page=loops] #left.show::before{display:none}
 body.kbd[data-page=analysis] #left.show,body.kbd[data-page=reports] #left.show,body.kbd[data-page=loops] #left.show{bottom:var(--kb)}
}
@media(pointer:coarse){#p-analyze summary,#p-analyze button.g,#p-analyze .chip{min-height:44px}}
@media(max-width:899px) and (max-height:520px){
 .sec.show{left:calc(8px + var(--sal));width:min(420px,60vw);bottom:var(--tabs-h);top:var(--top)}
 body[data-page=analysis] #left.show,body[data-page=reports] #left.show,body[data-page=loops] #left.show{left:calc(8px + var(--sal));right:calc(8px + var(--sar));width:auto;top:var(--top);bottom:var(--tabs-h)}
 #bottom{left:calc(8px + var(--sal));right:calc(var(--edge) + var(--rcol-reserve) + var(--sar));bottom:calc(var(--tabs-h) + var(--gap))}
 #moremenu{left:calc(8px + var(--sal));right:auto;bottom:calc(var(--tabs-h) + var(--gap))}
 #vk-cv{width:56px;height:56px}
}
@media(max-height:520px){:root{--rcol-reserve:calc(var(--gap) + 2 * (var(--rcol-w) - 2 * var(--bar-pad)) + 2px + 2 * var(--bar-pad) + 4px)}#rcol #rail{display:grid;grid-template-columns:repeat(2,auto);width:auto}#vk-cv{width:48px;height:48px}#rcol{bottom:calc(var(--tabs-h) + 2 * var(--gap))}} /* a short screen: the navigation bar is 2 x 2 so the column stays low */
`;


// The alignment pass: every periphery element obeys the tokens above. Written with id-doubled selectors so it settles the older per-feature rules scattered through the page CSS.
// Columns: the bottom stack (note, reply, selection bar, prompt + tools row, page bar) is ONE column from --edge to --edge; the logo group and the left panel share a width (--lp-w), the header cluster and the
// Inspector card share a width (--rw); the right column (readout, triad, navigation bar) ends at the right margin; the navigation bar sits at mid height unless the triad needs the room.
export const ALIGN_CSS = `
:root{--lp-pad:var(--pad-x);--rail-h:calc(4 * var(--ctl) + 6px + 2 * var(--bar-pad));--rail-top:max(var(--top),min(calc(var(--vh) / 2 - var(--rail-h) / 2),calc(var(--bot-top) - var(--rcol-h) - 2 * var(--gap) - var(--rail-h))))}
@media(max-width:899px){:root{--rail-top:var(--top)}}
@media(max-height:520px){:root{--rail-top:var(--top)}}
@media(max-height:760px){:root{--vk:72px}} /* a short window gives the triad less room so the Inspector, the navigation bar and the triad all fit in the right column */
/* header: two groups on one row, both --bar-h high */
html body header{top:calc(var(--sat) + var(--edge));left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar));gap:var(--gap)}
html body header .hgrp,html body header .hgrp.hl{height:var(--bar-h);box-sizing:border-box;padding:0 var(--bar-pad);border-radius:var(--bar-r);gap:2px}
html body header .hgrp .ib{min-width:var(--ctl);height:var(--ctl);padding:0}
@media(min-width:900px){html body header .logo{height:var(--ctl);width:calc(var(--ctl) * 76 / 44);margin:0}}
html body header .hgrp.hl{gap:var(--gap)}
html body header #pname{flex:1 1 0;width:auto;min-width:0}
@media(min-width:900px){
 html body header .hgrp.hl{flex:none;width:var(--lp-w)}
 html body header #topbar{flex:none;width:var(--rw);justify-content:space-between}
 html body header #topbar .gapx{display:none}
 html body header #hsec{display:contents}
 html body #left.sec{left:calc(var(--edge) + var(--sal))}
 html body:not([data-page=analysis]):not([data-page=loops]):not([data-page=reports]) #left.sec{bottom:calc(var(--vh) - var(--bot-top) + var(--gap));top:var(--top)}
 html body #left.sec,html body #inspsec.sec{border-radius:var(--bar-r)}
 html body #inspsec.sec{right:calc(var(--edge) + var(--sar));top:var(--top);width:var(--rw);box-sizing:border-box;padding-left:var(--pad-x);padding-right:var(--pad-x);max-height:max(96px,calc(var(--rail-top) - var(--gap) - var(--top)))}
 html body #left.sec{padding-left:var(--pad-x);padding-right:var(--pad-x)}
}
@media(max-width:899px){
 html body header .hgrp.hl{flex:1 1 0}
 html body header #topbar{flex:none}
 html body #left.sec.show,html body #inspsec.sec.show{left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar));width:auto;bottom:calc(var(--tabs-h) + var(--gap));border-radius:var(--bar-r)}
 html body:not([data-page=analysis]):not([data-page=loops]):not([data-page=reports]) #left.sec.show,html body:not([data-page=analysis]):not([data-page=loops]):not([data-page=reports]) #inspsec.sec.show{bottom:calc(var(--vh) - var(--bot-top) + var(--gap))} /* the Model sheet ends above the prompt row: it never covers the prompt or send */
 html body:not([data-page=analysis]):not([data-page=loops]):not([data-page=reports]) #layersdlg{bottom:calc(var(--vh) - var(--bot-top) + var(--gap));max-height:min(56vh,calc(var(--bot-top) - var(--hdr-b) - 2 * var(--gap)));padding-bottom:14px;border-radius:var(--bar-r)} /* the Layers (overlays) sheet always ends above the prompt row, whatever opened it or what it holds */
}
/* the bottom stack: one column, edge to edge; every row is as wide as the page bar below it */
html body #bottom:not(#_){left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar));width:auto;transform:none;align-items:stretch;gap:var(--gap);bottom:calc(var(--tabs-h) + var(--gap))}
html body #bottom>*{width:auto;box-sizing:border-box}
html body #bottom>#barrow{width:auto;flex-wrap:nowrap;flex-direction:row;align-items:flex-end;justify-content:flex-start;gap:var(--gap)} /* ONE row always: tools left, prompt right; the opened prompt grows upward only */
html body.kbd #bottom:not(#_){bottom:calc(var(--kb) + var(--gap))}
html body #barrow #promptbar{order:0;flex:1 1 0;min-width:0;max-width:none;box-sizing:border-box;padding:var(--bar-pad);border-radius:var(--bar-r);min-height:var(--bar-h);justify-content:center}
html body #barrow #promptbar.open{flex:1 1 0;order:0;max-width:none;border-radius:var(--bar-r)}
html body #barrow #dock{order:-1;align-self:flex-end;flex:none;width:auto;max-width:none;box-sizing:border-box;height:var(--bar-h);padding:0 var(--bar-pad);border-radius:var(--bar-r);gap:2px;justify-content:flex-start;flex-wrap:nowrap}
html body #dock .ib{min-width:var(--ctl);height:var(--ctl);padding:0}
html body #dock .btn-add{width:var(--ctl);height:var(--ctl);min-height:var(--ctl)}
html body #barrow .ask-row{gap:var(--gap)}
html body #barrow .ask-row .ib,html body #barrow .ask-row #send,html body #barrow .ask-row #spark{flex:none;min-width:var(--ctl);width:var(--ctl);height:var(--ctl)}
html body #barrow .ask-row #ask{padding:0;min-height:var(--ctl);line-height:var(--ctl)}
html body #barrow #promptbar.open .ask-row #ask{padding:10px 12px;line-height:1.4}
html body #bottom>#reply{padding:var(--bar-pad);border-radius:var(--bar-r);min-height:var(--bar-h)}
html body #bottom>#reply .rc-top{gap:var(--gap);align-items:center}
html body #bottom>#reply .rc-top::before{content:"\\2726";flex:none;display:grid;place-items:center;width:var(--ctl);height:var(--ctl);color:var(--acc);font-size:var(--t-5)}
html body #bottom>#reply .rc-acts{padding-left:calc(var(--ctl) + var(--gap))}
html body #bottom>#reply .txt{min-height:var(--ctl)}
html body #bottom>#reply .rc-x,html body #bottom>#reply .rc-more-btn{min-width:var(--ctl);min-height:var(--ctl);width:var(--ctl);height:var(--ctl);padding:0;display:inline-flex;align-items:center;justify-content:center}
html body #bottom>#reply .rc-more-btn{width:auto;padding:0 10px}
html body #bottom>#selbar{align-self:stretch;max-width:none;width:auto;padding:var(--bar-pad);min-height:var(--bar-h);border-radius:var(--bar-r);gap:2px;justify-content:flex-start}
html body #bottom>#selbar .sb{min-height:var(--ctl);padding:0 var(--bar-pad) 0 var(--bar-pad);min-width:var(--ctl)}
html body #bottom>#selbar .sb.x{margin-left:auto}
html body #bottom>#selbar .slabel{margin:0 var(--gap) 0 calc(var(--pad-x) - var(--bar-pad))}
html body #dock .dfly{display:contents}
html body #dock #dock-more{display:none}
/* a phone: the tools cannot share the row with the prompt at 44 px each, so they are ONE button (44 px) beside it and open as a flyout above the row; the prompt box takes the rest */
@media(max-width:599px){
 html body #barrow #dock{position:relative;justify-content:center;padding:0 var(--bar-pad)}
 html body #dock #dock-more{display:inline-flex;align-items:center;justify-content:center}
 html body #dock #dock-more[aria-expanded=true]{color:var(--acc);background:var(--glass2)}
 html body #dock .dfly{display:none}
 html body.toolsopen #sbitems.open{display:none!important} /* the tool tray is always on top: the status panel never stays open under it */
 html body #dock.tools-open .dfly{display:flex;align-items:center;position:absolute;left:0;bottom:calc(100% + var(--gap));z-index:41;padding:var(--bar-pad);gap:2px;border-radius:var(--bar-r);box-sizing:border-box;max-width:calc(100vw - 2 * var(--edge));background:var(--pop-bg,rgba(var(--pal-glass-base-rgb),.96));backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid var(--pt-line,rgba(255,255,255,.16));box-shadow:0 10px 30px rgba(0,0,0,.35)}
 html body.light #dock.tools-open .dfly{--pop-bg:rgba(var(--pal-pop-light-rgb),.97)}
 html body #dock .dg+.dg{margin-left:4px}
 html body #barrow #dock .dg{flex:none}
}
/* the selection bar is ONE row in the bottom band, below 75 % of the height, on every window: on a narrow one its buttons scroll sideways, never wrap to a second row */
html body #bottom>#selbar{flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch}
html body #bottom>#selbar::-webkit-scrollbar{display:none}
html body #bottom>#selbar>*{flex:none;white-space:nowrap}
html body #bottom>#selbar .sb.x{position:sticky;right:0;background:var(--sb-x-bg,rgba(var(--pal-glass-base-rgb),.92));border-radius:999px}
html body.light #bottom>#selbar .sb.x{--sb-x-bg:rgba(var(--pal-pop-light-rgb),.94)}
/* the selection bar and the reply share that ONE row: whichever came last holds it. A reply holds it (the bar steps aside) until a NEWER selection, which makes the reply
   yield (src/main.js refreshBar, reply-card.js settle); a new reply or its measured sentence takes the row back. A passive hint always gives way */
html body #bottom:has(>#selbar:not([hidden]))>#reply:is([data-yield="1"],[data-passive="1"]):not([data-sheet="1"]){display:none!important}
html body #bottom:has(>#reply:not([hidden]):not([data-yield="1"]):not([data-passive="1"]))>#selbar{display:none!important}
/* the page bar: tabs and status items share one centre line, evenly spaced; the separators are one height */
html body #botstrip{left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar));bottom:calc(var(--bar-bottom) + var(--sab));height:var(--bar-h);padding:var(--bar-pad);border-radius:var(--bar-r);box-sizing:border-box}
html body .pgtabs{gap:8px}
html body #sbitems{gap:2px}
html body .sbsep{height:16px;margin:0 var(--gap)}
html body #statusbar .sbread{padding:0 var(--gap)}
/* the right column ends at the right margin; the navigation bar is --ctl buttons in a --bar-h wide bar */
html body #rcol{right:calc(var(--edge) + var(--sar));bottom:calc(var(--vh) - var(--bot-top) + var(--gap))}
html body #rcol #rail{top:var(--rail-top);right:calc(var(--edge) + var(--sar));transform:none;width:var(--rcol-w);border-radius:var(--bar-r);box-sizing:border-box;padding:var(--bar-pad)}
html body #rcol #rail .rbtn{width:var(--ctl);height:var(--ctl);min-width:var(--ctl);min-height:var(--ctl)}
/* the compass is part of the viewport corner, not a floating widget: with no backdrop, and on a window wide enough for the right column and the centred stack never to meet
   the column (readout above, triad below) sits one --gap above the page bar. Narrower windows keep the column lifted above the prompt stack. */
@media(min-width:1200px) and (min-height:600px){
 :root{--rail-top:max(var(--top),min(calc(var(--vh) / 2 - var(--rail-h) / 2),calc(var(--vh) - var(--tabs-h) - var(--gap) - var(--rcol-h) - var(--gap) - var(--rail-h))))}
 html body #rcol{bottom:calc(var(--tabs-h) + var(--gap))}
 html body #rcol #viewkit{align-items:flex-end}
 html body #rcol #legend{width:min(280px,calc(50vw - var(--stack-w) / 2 - var(--edge) - var(--gap)))}
}
html body #vk-cv{filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))}
html body.light #vk-cv{filter:drop-shadow(0 1px 2px rgba(var(--pal-shadow-slate-rgb),.35))}
/* the first-run note sits in the free band between the two columns (left panel .. Inspector), on the --top row; on a phone between the left margin and the navigation bar */
/* a short landscape window has no height for the triad and the readout next to a vertical bar: the navigation bar lies flat under the header, the readout lives in the Layers panel and the Inspector */
@media(max-height:520px){
 html body #viewkit,html body #stats{display:none!important}
 html body #rcol #rail{flex-direction:row;width:auto;height:var(--bar-h)}
}
html body #offtoast{border-radius:var(--bar-r);box-sizing:border-box;transform:none;top:var(--top);left:var(--edge);right:calc(var(--edge) + var(--rcol-w) + var(--gap));max-width:none;padding:var(--bar-pad) var(--pad-x)}
@media(min-width:900px){html body #offtoast{left:calc(var(--edge) + var(--lp-w) + var(--gap));right:calc(var(--edge) + var(--rw) + var(--gap))}}
@media(max-height:520px){html body #offtoast:not(#_){right:calc(var(--edge) + 4 * var(--ctl) + 6px + 2 * var(--bar-pad) + var(--gap))}}
/* the prompt stack stays COMPACT: one centred column (note, reply, selection bar, tools + prompt) of one width, the tools pill left of the prompt; the page bar below is the full-width bar */
:root{--stack-w:720px}
@media(min-width:760px){
 html body #bottom:not(#_){left:50%;right:auto;transform:translateX(-50%);width:min(var(--stack-w),calc(100vw - 2 * var(--edge) - var(--sal) - var(--sar)))}
 html body #barrow #dock{order:-1}
}
/* the first-run offline note is one line on a phone (the whole sentence is its title): its box ends above the middle of the view */
@media(max-width:899px){
 html body #offtoast[data-mode=first]{display:flex;flex-wrap:nowrap;align-items:center;gap:6px;height:var(--bar-h);padding:0 var(--bar-pad) 0 var(--pad-x)}
 html body #offtoast[data-mode=first] .chip{flex:none}
 html body #offtoast[data-mode=first] .ot-t{flex:1 1 0;min-width:0;pointer-events:auto;cursor:pointer;align-self:stretch;display:block;line-height:var(--bar-h);white-space:nowrap;overflow:hidden;text-overflow:ellipsis} /* a block: text-overflow draws its ellipsis only on one */
 html body #offtoast[data-mode=first]:not([data-open="1"]) .rest{display:none}
 html body #offtoast[data-mode=first][data-open="1"]{height:auto;min-height:var(--bar-h);max-height:max(var(--bar-h),calc(var(--vh,100vh) * .25 - var(--top) - 4px));overflow-y:auto;padding-top:6px;padding-bottom:6px}
 html body #offtoast[data-mode=first][data-open="1"] .ot-t{white-space:normal;overflow:visible;text-overflow:clip;align-self:auto;font-size:var(--t-3);line-height:1.35}
 html body #offtoast[data-mode=first][data-open="1"] .chip:not(:last-child){display:none} /* the sentence has the room; Check offline is in the menu and in Settings */
}
/* the opened first-run note (a tap on its words, phone) is the whole sentence: the readout under it gives way while it is open */
@media(max-width:899px){html body:has(#offtoast[data-mode=first][data-open="1"]:not([hidden])) #rcol #stats{display:none}}
/* a phone's band under the header is short: while a result legend or the section bar holds it, the first-run note (now tappable) gives way so the legend's slice row stays under the finger */
@media(max-width:899px){html body:has(#legend:not([hidden])) #offtoast[data-mode=first]{display:none}}
html body:has(#secctl:not([hidden])) #offtoast[data-mode=first],html body:has(#hsec.open) #offtoast[data-mode=first],html body:has(>.pop:not([hidden])) #offtoast[data-mode=first]{display:none} /* any width: the section bar takes the band under the header (src/viewport.js) and an open menu stays on top; the note's own 15 s still runs */
/* the hint row (src/hint-row.js): the first-screen / template hint and the no-key note are ONE slim line above the bar, never over the middle of the model */
:root{--hint-h:40px}
@media(pointer:coarse){:root{--hint-h:44px}html body #bottom>#reply[data-passive="1"],html body #bottom>#nokey{margin-bottom:-2px}} /* 44 px targets; the row rests 4 px above the bar so it ends above the middle 60 % of a phone */
html body #bottom>#reply[hidden]{display:none!important}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]){display:flex;flex-direction:row;align-items:center;gap:var(--gap);height:var(--hint-h);min-height:0;max-height:var(--hint-h);padding:0 var(--bar-pad) 0 var(--pad-x);overflow:hidden}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-top{display:contents}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-top::before,html body #bottom>#reply[data-passive="1"] .rc-det,html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-more-btn,html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-body{display:none}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .txt{align-self:stretch;display:flex;align-items:center;flex:0 1 auto;min-width:0;min-height:0;max-width:46%;order:1}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .txt>span{display:block;-webkit-line-clamp:unset;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* a hint reads on two short lines beside its chips, never as a cut sentence */
html body #bottom>#reply[data-passive="1"]:not(#_) .txt>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;font-size:var(--t-3);line-height:1.3}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts .chips{display:flex;flex-wrap:nowrap;gap:8px;margin:0}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts>*{flex:none}
@media(max-width:599px){html body #bottom>#reply[data-slim="1"] .txt{max-width:30%}html body #bottom>#reply[data-passive="1"]:not(#_) .txt{max-width:148px}html body #nokey.inrow .nk-t{max-width:none}
 html body #bottom>#reply[data-passive="1"]:not(#_) .rc-acts .chip{padding:0 10px;font-size:var(--t-3)}html body #bottom>#reply[data-passive="1"] #nokey.inrow{order:9}html body #bottom>#reply[data-passive="1"] .rc-acts .chips.starter{flex:none}} /* a phone: an example is whole beside the words; the no-key chip comes after the examples in the same sliding row */
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts{flex:1 1 0;min-width:0;padding:0;order:2;align-items:center}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts .chip{min-height:var(--hint-h);white-space:nowrap}
/* the words give way, the buttons do not: Undo comes first in the row and keeps its whole width; the chips after it scroll sideways */
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts{min-width:calc(var(--ctl) + 4px)}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts .lnk{order:-1;flex:none;white-space:nowrap;overflow:visible}
/* the chips scroll sideways inside their own slot (never wrap and clip, never run under the close button): the close button is the last item of the row and keeps its own 44 px */
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts{display:flex;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch;align-self:stretch}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts::-webkit-scrollbar{display:none}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts .nextstrip{flex:none;flex-wrap:nowrap;align-items:center;gap:6px;margin:0}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts .nextstrip .chip{flex:none;white-space:nowrap}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-acts .nextstrip .nsb{flex:none}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"])>.rc-top>.nsb{flex:none;order:2;align-self:center;white-space:normal;max-width:76px;line-height:1.2;gap:5px}
@media(max-width:599px){html body #bottom>#reply[data-slim="1"]:has(>.rc-top>.nsb) .rc-det{display:none}} /* while it builds the badge takes the DETAILS slot (a few seconds): the words and Undo keep their room; DETAILS is back when the build lands */ /* a phone: the building badge has its own slot before DETAILS (src/reply-card.js paintStrip) */
/* a phone has room for ONE 44 px row between the middle of the view (75 % of the height) and the prompt row: a reply with next steps is that one row, the words first in the
   sideways-scrolling chip row (src/reply-card.js moves them there), then Undo and the next steps; DETAILS and the x keep their own slots at the end, so no chip is under the x */
@media(max-width:599px){
 html body #bottom>#reply[data-slim="1"].one .rc-acts{order:1;flex:1 1 0;min-width:0;margin-left:0;padding-right:0}
 html body #bottom>#reply[data-slim="1"].one .rc-acts>.txt{order:-2;flex:0 0 auto;max-width:max(64px,calc(100% - 56px));min-width:0;align-self:stretch} /* never shrinks to nothing: the chips after it scroll; Undo (44 px and a gap) stays whole beside it */
 html body #bottom>#reply[data-slim="1"].one .rc-det{order:2}
 html body #bottom>#reply[data-slim="1"].one .rc-x{order:3}
 /* the words read whole on up to two lines inside the 44 px row (a short reply is never cut to "Nothing chang…"); with chips they take at most 60 % of the row and the chips scroll in after them */
 html body #bottom>#reply[data-slim="1"].one .rc-acts>.txt{max-width:min(60%,200px)}
 html body #bottom>#reply[data-slim="1"]:not(.one) .txt{max-width:none;flex:1 1 0}
 html body #bottom>#reply[data-slim="1"]:not(#_) .txt>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow:hidden;line-height:1.3;font-size:var(--t-4)}
 html body #bottom>#reply[data-slim="1"] .rc-det{padding:0 6px;gap:4px}
 /* a review's status and Cancel lead the row while it runs: both whole and tappable at rest, the words follow (src/review-ui.js) */
 html body #bottom>#reply[data-slim="1"].one .rc-acts>#review-wait{order:-3;display:flex;flex-wrap:nowrap;align-items:center;gap:6px}
 html body #bottom>#reply[data-slim="1"].one #review-wait>*{flex:none;white-space:nowrap}
}
html body #bottom>#reply[data-slim="1"].wrap2:not(.hx){flex-wrap:wrap;height:auto;max-height:none;padding-top:0;padding-bottom:0;row-gap:0;align-content:flex-start} /* the chips did not fit beside the words (reply-card.js): a second line of their own */
html body #bottom>#reply[data-slim="1"].wrap2 .txt{flex:1 1 0;max-width:none;order:1}
html body #bottom>#reply[data-slim="1"].wrap2 .rc-det{order:2}
html body #bottom>#reply[data-slim="1"].wrap2 .rc-acts{order:4;flex:1 1 100%;min-width:100%;margin-left:0;padding-right:var(--hint-h)}
@media(min-width:600px){ /* a passive hint (reply-card.js) stays one slim row and shows its prompts whole at rest (r19 dry0): the words are two short lines (a tap on them opens the card), the
   no-key note is its short chip "No AI key: ..." (hover for the whole text, a tap opens it on its own row with Settings), and there is no x */
 html body #bottom>#reply[data-passive="1"]:not(#_) .txt{max-width:136px}
 html body #bottom>#reply[data-passive="1"]:not(#_) .rc-acts .chip{padding:0 10px;font-size:var(--t-3)}
 html body #bottom>#reply[data-passive="1"] #nokey.inrow .nk-t{max-width:none}
 html body #bottom>#reply[data-passive="1"] #nokey.inrow .nk-b{display:none}
 html body #bottom>#reply[data-passive="1"] .rc-x{display:none} /* the hint folds away by itself on the first press elsewhere or after 15 s (src/hint-row.js): its room goes to the prompts */
}
@media(min-width:1200px){html body #bottom>#reply[data-passive="1"]:not(#_) .txt{max-width:164px}} /* the whole sentence on its two lines, in any system font */
/* an import's headline (r18 Q7: the solid count and the board) is read whole: on a phone it takes the first line across the card, two lines at most, and the chips,
   DETAILS and the x share the 44 px line under it, so the card still ends below the middle of the view */
@media(max-width:599px){
 html body #bottom>#reply[data-slim="1"][data-head="1"].wrap2:not(#_) .txt{order:1;flex:1 1 100%;max-width:none;height:36px;align-self:auto}
 html body #bottom>#reply[data-slim="1"][data-head="1"].wrap2:not(#_) .rc-acts{order:2;flex:1 1 0;min-width:0;padding-right:0}
 html body #bottom>#reply[data-slim="1"][data-head="1"].wrap2:not(#_) .rc-det{order:3}
 html body #bottom>#reply[data-slim="1"][data-head="1"].wrap2:not(#_) .rc-x{order:4}
}
html body #bottom>#reply:is([data-passive="1"],[data-slim="1"]) .rc-x{order:3;flex:none;width:var(--hint-h);height:var(--hint-h);min-width:var(--hint-h);min-height:var(--hint-h)}
/* what could not be done is said whole, with the way to do it: the words wrap over the card's width and the chips stand under them. It stays until it is closed or answered */
html body #bottom>#reply[data-slim="1"][data-tell="1"]:not(#_){flex-wrap:wrap;height:auto;max-height:min(30vh,240px);align-items:center;gap:0 var(--gap);padding-block:0;overflow-y:auto}
html body #bottom>#reply[data-slim="1"][data-tell="1"]:not(#_) .txt{order:1;flex:1 1 0;min-width:0;max-width:none;align-self:center;padding-block:10px;min-height:var(--hint-h);box-sizing:border-box}
html body #bottom>#reply[data-slim="1"][data-tell="1"]:not(#_) .txt>span{display:block;-webkit-line-clamp:unset;white-space:normal;overflow:visible;font-size:var(--t-4);line-height:1.4}
html body #bottom>#reply[data-slim="1"][data-tell="1"]:not(#_) .rc-det{order:2;align-self:start}
html body #bottom>#reply[data-slim="1"][data-tell="1"]:not(#_) .rc-x{order:3;align-self:start}
html body #bottom>#reply[data-slim="1"][data-tell="1"]:not(#_) .rc-acts{order:4;flex:1 1 100%;min-width:0;margin:-4px 0 4px;padding:0}
/* the words of a request that were not used, on a quiet line of their own under what was done */
#reply .rc-miss{font-size:var(--t-3);line-height:1.35;color:var(--dim)}#reply.mini .rc-miss{display:none}
#reply[data-problem="1"]:not([data-tell="1"]) .rc-miss{color:var(--warn)}
html body #bottom>#reply[data-slim="1"]:has(>.rc-miss):not(.mini,#_){flex-wrap:wrap;height:auto;max-height:none}
html body #bottom>#reply[data-slim="1"]>.rc-miss{order:5;flex:1 1 100%;padding:0 var(--ctl) 8px 0;overflow-wrap:anywhere}
html body #bottom>#reply[data-sheet="1"]>.rc-miss{grid-column:1 / -1}
@media(max-width:899px){html body.hasfocus:not(.pbopen) #reply .rc-miss,html body #bottom:has(#barrow.askopen) #reply .rc-miss{display:none}} /* one row while a spot is held or the prompt is open: the words are under Details then */
/* point at a part: after a pick the panel folds to the compact bar (the chip stays) and the one-tap actions run along ONE row above it, never taller than 44 px */
html body #bottom>#pf-acts{display:none;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;max-height:44px;gap:6px;padding:0;scrollbar-width:none;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch}
html body #bottom>#pf-acts::-webkit-scrollbar{display:none}
html body.hasfocus:not(.focuspick) #bottom>#pf-acts:not([hidden]){display:flex}
html body #bottom>#pf-acts .pact{flex:none;white-space:nowrap;max-height:44px}
html body.hasfocus:not(.pbopen) #bottom>#reply.rc:not([data-passive="1"],[data-slim="1"]){max-height:min(112px,16vh)} /* a line and its chips, no more */
html body.hasfocus:not(.pbopen) #bottom>#reply.rc .rc-body,html body.hasfocus:not(.pbopen) #bottom>#reply.rc .rc-det{display:none}
html body.hasfocus:not(.pbopen) #bottom>#reply.rc .txt>span{-webkit-line-clamp:1}
/* picking: the prompt panel is reduced to the slim hint line (the words and Cancel), docked just above the bar row, so the whole view can be tapped */
html body.focuspick #barrow #promptbar.open{flex:1 1 0;min-height:var(--hint-h);height:var(--hint-h);padding:0 var(--bar-pad);border-radius:var(--bar-r);justify-content:center}
html body.focuspick #promptbar>:not(#pfocus),html body.focuspick #dock,html body.focuspick #pf-acts,html body.focuspick #promptbar #pfocus>:not(#pf-hint):not(#pf-pick):not(#pclose){display:none!important}
html body.focuspick #promptbar #pfocus{display:flex!important;flex-wrap:nowrap!important;align-items:center;gap:6px;padding:0;min-width:0;height:var(--hint-h)}
html body.focuspick #pfocus #pf-hint{display:block!important;flex:1 1 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;order:0;padding-left:12px}
html body.focuspick #pfocus #pf-pick{order:1;flex:none;height:var(--hint-h);min-width:var(--hint-h);padding:0}
html body.focuspick #pfocus #pf-pick .pfl{display:none}
html body.focuspick #pfocus #pclose{order:2;flex:none;height:var(--hint-h);min-width:var(--hint-h);margin:0}
/* a folded bar with a chip is tight: the chip row and the prompt row, no slack, so the action row above it stays below the middle of a phone's view */
html body #barrow #promptbar.hasfocus:not(.open){padding-top:2px}
html body #promptbar.hasfocus:not(.open) .pfocus{padding:0}
@media(pointer:coarse){html body #bottom>#pf-acts{margin-bottom:-6px}
 html body #barrow #promptbar.hasfocus:not(.open){padding-bottom:2px}
 html body #promptbar.hasfocus:not(.open) #pfocus{height:40px;min-height:0}
 html body #promptbar.hasfocus:not(.open) #pf-clear{margin:-2px 0;align-self:center}} /* the chip row is 40 px, its close stays a 44 px target (it overlaps the prompt row by 2 px): the action row above ends up clear of the middle of a phone's view */
/* a phone: an open panel left alone with a draft folds to one line (the draft scrolls inside); it grows again when the box is focused */
@media(max-width:899px){
 html body:not(.focuspick) #barrow #promptbar.open.idle>:not(.ask-row){display:none!important}
 html body:not(.focuspick) #barrow #promptbar.open.idle .ask-row #ask{height:var(--ctl)!important;max-height:var(--ctl)!important;min-height:var(--ctl);padding:0 12px;line-height:var(--ctl);overflow-y:auto;resize:none}
}
/* a folded bar is ONE line, whatever draft is left in the box (it scrolls inside); only the open panel grows the box */
html body #barrow #promptbar:not(.open) .ask-row #ask{height:var(--ctl)!important;max-height:var(--ctl)!important;overflow-y:auto;resize:none}
/* a focus held together with a reply: the slim reply and the one-tap actions share ONE row (the reply first, the actions scroll beside it) where there is room; on a phone a reply that reports a change (it has Undo) takes the row of the actions while it shows, so the stack stays below 76 % and no action is pushed past the screen edge (a new pick drops a stale reply, src/ask-focus.js) */
html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"])){display:grid;grid-template-columns:fit-content(55%) minmax(0,1fr);column-gap:var(--gap);row-gap:var(--gap);align-items:end}
html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"]))>*{grid-column:1 / -1}
html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"]))>#reply{grid-column:1;grid-row:1;max-height:none;height:var(--hint-h);min-height:0;overflow:hidden}
html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"]))>#pf-acts{grid-column:2;grid-row:1}
@media(max-width:899px){html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"]))>#reply{grid-column:1 / -1;justify-self:start;max-width:100%;box-sizing:border-box}
 html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"]))>#pf-acts{grid-column:1 / -1;grid-row:2}
 html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"]):not([data-yield="1"]))>#pf-acts{display:none}} /* phone: any reply takes the actions' row while it shows (they return when it is dismissed, settles or hides itself), so the stack never starts above 76 % and the central grid stays clear */
@media(pointer:coarse){html body.hasfocus:not(.focuspick):not(.pbopen) #bottom:has(>#reply:not([hidden]):not([data-sheet="1"]))>#reply{margin-bottom:-6px}}
/* a reply is ONE slim line above the bar (words, chips that scroll sideways, close); a tap on its words opens it as a bottom sheet over the model, only on demand */
html body #bottom>#reply[data-sheet="1"]{position:fixed;left:50%;transform:translateX(-50%);width:min(640px,calc(100vw - 16px));bottom:calc(var(--vh,100vh) - var(--bot-top,0px) + 8px);max-height:min(40vh,420px);overflow:auto;z-index:40;display:flex;flex-direction:column}
html body #bottom>#reply[data-slim="1"] .rc-det{flex:none;order:2;min-height:var(--hint-h)}
html body.focuspick #bottom>#reply{display:none!important}
html body #bottom>#reply[data-sheet="1"] .rc-body:not([hidden]){display:block}
/* desktop: the opened card (details, the whole sentence) is a column at the right edge, entirely right of 75% of the width, so it never lies over the middle of the model; it scrolls inside */
/* from 760 px the stack is centred with a transform, which makes it the box a fixed child is placed in: the sheet's bottom is the stack's top, less a gap (it was
   placed from the window's bottom and so ran up under the header) */
@media(min-width:760px){html body #bottom>#reply[data-sheet="1"]{bottom:calc(100% + var(--gap))}}
/* under 900 px the sheet lies over the model: it grows upward only to 75 % of the height (4 px clear of it) and scrolls inside */
/* only the person opens it (a tap on the words or DETAILS; the app never opens it by itself here, src/reply-card.js openDetails): it may then rise to 25 % of the height, with the whole sentence, the chips and the details, scrolling inside */
@media(max-width:899px){html body #bottom>#reply[data-sheet="1"]{max-height:max(var(--hint-h),calc(var(--bot-top) - max(8px,var(--gap)) - var(--vh,100vh) * .25));overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}
 html body #bottom>#reply[data-sheet="1"]>*{flex:none}
 html body #bottom>#reply[data-sheet="1"] .txt>span{-webkit-line-clamp:unset;display:block}
 html body #bottom>#reply[data-sheet="1"] .rc-acts{flex-wrap:wrap;overflow:visible;row-gap:6px}
 html body #bottom>#reply[data-sheet="1"] .rc-acts .nextstrip{flex-wrap:wrap;row-gap:6px}
 html body #bottom>#reply[data-sheet="1"] .rc-body{overflow:visible}}
@media(min-width:900px){html body #bottom>#reply[data-sheet="1"]{--rc-w:clamp(220px,calc(25vw - var(--edge) - var(--sar) - var(--rcol-w) - 2 * var(--gap)),420px);right:auto;transform:none;width:var(--rc-w);left:calc(100vw - var(--edge) - var(--sar) - var(--rcol-w) - var(--gap) - var(--rc-w) - var(--bot-left,0px));max-height:calc(var(--bot-top) - var(--hdr-b) - 2 * var(--gap))}
 /* the Shell / Cap readout (#stats) sits at the foot of the right column: the opened card ends above it, never over it (r19) */
 html body #bottom>#reply[data-sheet="1"]:not(#_){--rc-lift:max(0px,calc(var(--stats-b,0px) - (var(--vh,100vh) - var(--bot-top,0px))));bottom:calc(100% + var(--gap) + var(--rc-lift));max-height:calc(var(--bot-top) - var(--hdr-b) - 2 * var(--gap) - var(--rc-lift))}}
/* an expanded reply (details, the whole sentence) is read above any open sheet (Layers, Analysis, a popped window): the row that holds it rises over them */
html body #bottom:has(>#reply[data-sheet="1"]:not([hidden])){z-index:70}
/* page tabs: an icon and the word; on a phone the icon alone (the aria-label keeps the name) */
html body .pgtabs>button{display:inline-flex;align-items:center;gap:8px}
html body .pgtabs .pt-i{display:inline-flex;flex:none}
html body .pgtabs .pt-i svg{width:18px;height:18px}
@media(max-width:599px){html body .pgtabs .pt-l{display:none}html body .pgtabs>button{padding-left:14px;padding-right:14px;min-width:var(--ctl);justify-content:center}}
@media(max-width:599px){html body .pgtabs>button{min-width:44px;padding-left:0;padding-right:0}} /* five icon tabs: 44 px each, the icon centred */
@media(max-width:389px){html body .pgtabs{gap:4px}} /* a 360 px phone: five 44 px tabs and the two status buttons fit with a 4 px gap */
@media(min-width:600px) and (max-width:1199px){html body .pgtabs>button{padding-left:12px;padding-right:12px;gap:6px}}
@media(min-width:600px) and (max-width:1199px){html body .pgtabs>button:not([aria-selected=true]) .pt-l{display:none}html body .pgtabs>button{min-width:44px}} /* five tabs and the status items share a tablet-width bar: the selected tab keeps its word, the others are icons (aria-label and title keep the names) */
@media(pointer:coarse) and (min-width:1200px) and (max-width:1279px){html body .pgtabs>button:not([aria-selected=true]) .pt-l{display:none}html body .pgtabs>button{min-width:44px}} /* a touch screen up to 1279 px: the 44 px status items need the room the words would take */
/* a touch screen 900 to 979 px wide: the 44 px status items (about 630 px) and five icon tabs do not share one bar, so the items sit behind "..." as on a phone */
@media(pointer:coarse) and (min-width:900px) and (max-width:979px){
 html body #statusbar{flex:none;margin-left:auto}
 html body #statusbar #sb-more,html body #statusbar #layers-btn{display:inline-flex;width:44px;justify-content:center;padding:0}
 html body #statusbar #layers-btn{order:-1}
 html body #sbitems{display:none}
 html body #sbitems.open{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;position:fixed;right:calc(var(--edge) + var(--sar));bottom:calc(var(--tabs-h) + var(--gap));width:min(340px,calc(100vw - 2 * var(--edge)));height:auto;padding:8px;border-radius:var(--bar-r);background:var(--panel);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 8px 30px rgba(0,0,0,.4);z-index:13}
 html body #sbitems.open .sbsep{display:none}
}
/* phone: the compass stacks over its ISO button at the right edge, so none of it reaches the central region (25 %..75 % of the width) and its bottom stays clear of the prompt row */
@media(max-width:899px) and (min-height:521px){html body #rcol #viewkit{flex-direction:column;align-items:flex-end;gap:0}}
/* result legend: always outside the central 50 % x 50 %. Desktop: right of 76 % of the width (narrower on a narrower window); a wide phone: left of 25 %; a narrow phone: a slim card under the header, above 25 % of the height */
/* a wide screen: the legend rides above the part-size readout (never over the Shell/Cap sizes) and, while the reply card is open in the right column, above
   that card, which then stops short of the legend (src/viewport.js measures --stats-b, --lg-h and --rcard-h) */
@media(min-width:900px){
 html body #legend:not(#_){bottom:max(150px,calc(var(--vh) - var(--bot-top) + 8px),calc(var(--stats-b,0px) + 8px))}
 html body:has(#bottom>#reply[data-sheet="1"]:not([hidden])) #legend:not(#_){bottom:max(150px,calc(var(--vh) - var(--bot-top) + 8px),calc(var(--stats-b,0px) + 8px),calc(var(--vh) - var(--bot-top) + var(--rcard-h,0px) + 2 * var(--gap)),calc(var(--stats-b,0px) + var(--rcard-h,0px) + 2 * var(--gap)))} /* the card sits above the readout when it is taller than the bar (r19): the legend above both */
 html body:has(#legend:not([hidden])) #bottom>#reply[data-sheet="1"]:not(#_){max-height:max(var(--hint-h),calc(var(--bot-top) - var(--hdr-b) - 3 * var(--gap) - var(--lg-h,0px) - var(--rc-lift,0px)))}
}
@media(min-width:900px){html body #legend{right:calc(84px + var(--sar,0px));left:auto;width:clamp(132px,calc(24vw - 86px - var(--sar,0px)),280px);box-sizing:border-box}} /* its left edge is at or past 76 % of the width: clear of the 25-75 % centre with a margin, at any desktop width */
@media(max-width:899px) and (min-width:600px){html body #legend{width:min(250px,calc(25vw - 16px));box-sizing:border-box}}
@media(max-width:599px){html body #legend{top:var(--lg-top,calc(var(--top) + 4px));bottom:auto;left:8px;width:min(250px,calc(100vw - 76px));max-height:max(56px,calc(var(--vh) * .25 - var(--lg-top,calc(var(--top) + 4px)) - 8px))}}
/* a phone: the part-size readout (and its Drop to bed chip) lives in the band under the header, left of the navigation bar, never over the middle of the model.
   It sits under the one-line first-run note and gives way to anything else that band holds (a result legend, a longer offline note, the section bar); a body that needs Drop to bed comes first */
@media(max-width:599px){
 html body #rcol #stats:not(#_){position:fixed;top:calc(var(--top) + 2px);left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar) + var(--rcol-w) + var(--gap));bottom:auto;width:auto;max-width:none;align-items:flex-start;text-align:left;max-height:max(0px,calc(var(--vh,100vh) * .25 - var(--top) - 6px));overflow:hidden}
 html body #rcol #stats .stat{justify-content:flex-start}
 html body #rcol #stats .stat:has([data-act=drop-to-bed]){order:-1}
 html body:has(#offtoast[data-mode=first]:not([hidden])) #rcol #stats:not(#_){top:calc(var(--top) + var(--bar-h) + var(--gap));max-height:max(0px,calc(var(--vh,100vh) * .25 - var(--top) - var(--bar-h) - var(--gap) - 6px))} /* the one-line first-run note is above it */
 html body:has(#legend:not([hidden])) #rcol #stats,html body:has(#offtoast:not([hidden]):not([data-mode=first])) #rcol #stats,html body:has(#secctl:not([hidden])) #rcol #stats{display:none}
}
/* a phone: a legend with its own slice row is the section control (src/viewport.js place): the separate bar steps aside and the slice row is the legend's first line, where the bar was.
   With the section off the slice row stays that first line (body.lg-slice), so the axis and layer stay in view and tappable without scrolling inside the legend */
html body.sec-in-legend #secctl{display:none!important}
html body.lg-slice #legend .lg{display:flex;flex-direction:column}
html body.lg-slice #legend .lg:has(.lgslice){order:-1}
html body.lg-slice #legend .lgslice{order:-1;margin:0 0 4px}
/* that legend holds three lines in the band above the middle (slice row, title row, the one-line brief): it takes the full width left of the rail and its title row
   stays ONE row (the title gives way with an ellipsis), so the brief under the title is still inside its box without scrolling */
html body.lg-slice #legend{width:calc(100vw - 76px)}
html body.lg-slice #legend .lgh{flex-wrap:nowrap}
html body.lg-slice #legend .lgh b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html body.lg-slice #legend .lgh>*:not(b){flex:none}
`;
export function mountAlign() { if (typeof document === 'undefined' || document.getElementById('align-style')) return; const s = document.createElement('style'); s.id = 'align-style'; s.textContent = ALIGN_CSS; document.head.append(s); }

export function mountPageTabs({ S, $, blip, showSheet, getAnalyze, onPage, pop }) {
  if (!document.getElementById('page-style')) { const st = document.createElement('style'); st.id = 'page-style'; st.textContent = PAGE_CSS; document.head.append(st); }
  const strip = $('#ptabs'); if (!strip) return { sync() {}, restore() {} };
  const tabs = [...strip.querySelectorAll('[role=tab]')];
  let ready = false;
  const mobile = () => matchMedia('(max-width:899px)').matches;
  const saved = () => { try { const v = localStorage.getItem(KEY); return v === 'analysis' || v === 'loops' || v === 'reports' || (v === 'render' && renderEnabled()) ? v : 'design'; } catch (_) { return 'design'; } };
  const save = (p) => { try { localStorage.setItem(KEY, p); } catch (_) { /* private mode: the tab just is not remembered */ } };

  function badge() {
    const b = $('#pt-badge'), an = getAnalyze && getAnalyze(); if (!b) return;
    const st = an && an.state, run = !!(st && st.running), res = !!(st && st.result && !st.running);
    b.hidden = !(run || res); b.dataset.s = run ? 'run' : res ? 'done' : ''; b.textContent = run ? '●' : res ? '✓' : '';
    const t = $('#t-an'); if (t) { t.dataset.state = run ? 'running' : res ? 'result' : ''; t.setAttribute('aria-label', 'Analysis' + (pop && pop.isOut('analysis') ? ', popped out' : '') + (run ? ', running' : res ? ', result ready' : '')); }
  }
  function sync() {
    const p = pageOf(S.pane);
    if (p === 'design' && S.pane !== 'ext') S.lastDesign = S.pane;
    document.body.dataset.page = p;
    if (pop) pop.onPage(p); // the selected page is the main surface: a popped-out tab that is selected is popped back in
    for (const t of tabs) { const on = t.dataset.page === p; t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1; }
    const ds = $('#pt-design'); if (ds) { const open = mobile() && p === 'design' && !!document.querySelector('#left.show,#inspsec.show'); ds.setAttribute('aria-expanded', String(open)); ds.title = mobile() && p === 'design' ? (open ? 'Model: close the panels' : 'Model: open Layers, Params, Check') : ''; }
    badge(); paint();
    if (onPage) onPage(p);
    if (ready) save(p);
  }
  function go(p) {
    if (p === 'design') {
      if (pageOf(S.pane) !== 'design') { const back = S.lastDesign || 'layers'; showSheet(back); if (mobile()) showSheet('none'); }
      else if (mobile()) showSheet('none');
      else showSheet(S.pane);
      // showSheet('none') leaves the pane alone, so the page is derived again from the restored pane
      sync(); return;
    }
    showSheet(p === 'analysis' ? 'analyze' : p === 'reports' ? 'reports' : p === 'render' ? 'render' : 'loop');
  }
  for (const t of tabs) {
    t.addEventListener('click', () => {
      if (t.dataset.page !== 'design') return;
      // on a phone the selected Design tab is also the handle of its panels: tap to open Layers/Params/Check/Inspect, tap again to close
      if (mobile() && pageOf(S.pane) === 'design') { const open = !!document.querySelector('#left.show,#inspsec.show'); showSheet(open ? 'none' : (S.lastDesign || 'layers')); sync(); blip(700); return; }
      go('design'); blip(700);
    });
    t.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(t); let n = -1;
      if (e.key === 'ArrowRight') n = (i + 1) % tabs.length; else if (e.key === 'ArrowLeft') n = (i + tabs.length - 1) % tabs.length;
      else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = tabs.length - 1; else return;
      e.preventDefault(); tabs[n].focus(); tabs[n].click();
    });
  }
  const NM = { design: 'Model', loops: 'Loops', analysis: 'Analysis', reports: 'Reports', render: 'Render' };
  /** The popped state of each tab: a ring and a dot (CSS), and the name says so for screen readers. */
  function paint() {
    for (const t of tabs) {
      const out = !!(pop && pop.isOut(t.dataset.page)); t.dataset.popped = out ? 'true' : 'false';
      if (t.id !== 't-an') t.setAttribute('aria-label', NM[t.dataset.page] + (out ? ', popped out' : ''));
      else badge();
      if (out) t.setAttribute('aria-description', 'Popped out as a window. Select it to dock it back as the page.'); else t.removeAttribute('aria-description');
    }
  }
  // drag an unselected tab up out of the bar: a ghost follows the pointer, and letting go outside the bar pops it out where it was dropped (a sheet on a phone)
  if (pop) {
    let st = null, ghost = null, swallow = false;
    const drop = () => { if (ghost) ghost.remove(); ghost = null; document.body.classList.remove('pt-dragging'); };
    const abort = () => { if (st) { st.dead = true; drop(); } }; // Escape, a lost window: the drag is over, nothing pops out
    const clear = () => { if (ghost) ghost.remove(); ghost = null; st = null; document.body.classList.remove('pt-dragging'); };
    strip.addEventListener('pointerdown', (e) => {
      const t = e.target.closest && e.target.closest('[role=tab]'); if (!t || (e.pointerType === 'mouse' && e.button !== 0) || t.getAttribute('aria-selected') === 'true') return;
      st = { t, id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    strip.addEventListener('pointermove', (e) => {
      if (!st || st.dead || e.pointerId !== st.id) return;
      if (!ghost) {
        if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 10) return;
        ghost = document.createElement('div'); ghost.className = 'pt-ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.textContent = NM[st.t.dataset.page]; document.body.append(ghost); document.body.classList.add('pt-dragging');
        try { st.t.setPointerCapture(e.pointerId); } catch (_) { /* the ghost still follows over the bar */ }
      }
      ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
    });
    const end = (e, cancel) => {
      if (!st || e.pointerId !== st.id) return;
      const was = ghost || (st.dead ? st : null), page = st.t.dataset.page, bar = $('#botstrip').getBoundingClientRect(), out = !cancel && !st.dead && e.clientY < bar.top - 8;
      clear();
      if (was) { swallow = true; setTimeout(() => { swallow = false; }, 0); if (out && pop.popOut(page, { at: { x: e.clientX, y: e.clientY } })) { const w = pop.win(page); if (w) w.bar.focus({ preventScroll: true }); } }
    };
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st && ghost) { abort(); e.stopPropagation(); } }, true); window.addEventListener('blur', abort);
    strip.addEventListener('pointerup', (e) => end(e, false)); strip.addEventListener('pointercancel', (e) => end(e, true));
    strip.addEventListener('click', (e) => { if (swallow) { e.stopPropagation(); e.preventDefault(); } }, true); // the click that ends a drag is not a selection
    // keyboard: Shift+Enter, the context-menu key or Shift+F10 pops an unselected tab out (and a popped one back in); a mouse right-click does the same
    const flip = (t) => { const p = t.dataset.page; if (t.getAttribute('aria-selected') === 'true') return false; if (pop.isOut(p)) { pop.popIn(p); t.focus(); } else pop.popOut(p, { focus: true }); return true; };
    strip.addEventListener('keydown', (e) => {
      const t = e.target.closest && e.target.closest('[role=tab]'); if (!t) return;
      if ((e.key === 'Enter' && e.shiftKey) || e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { if (flip(t)) { e.preventDefault(); e.stopPropagation(); } }
    }, true);
    strip.addEventListener('contextmenu', (e) => { const t = e.target.closest && e.target.closest('[role=tab]'); if (!t || matchMedia('(pointer:coarse)').matches) return; if (flip(t)) e.preventDefault(); });
  }
  const pane = $('#p-analyze'); if (pane && window.MutationObserver) new MutationObserver(badge).observe(pane, { childList: true, subtree: true });
  return {
    sync, badge, paint,
    /** After boot: go to the remembered tab. From here on every change is remembered. */
    restore() { const p = saved(); ready = true; if (pop) pop.restore(p); if (p !== 'design') go(p); else sync(); },
  };
}
