// The shared pieces every screen is made of, in one place (docs/STYLE.md): the folding row, the header row of a sheet, the quiet words that explain, the page tabs,
// the View menu and the status sheet, the header of a phone, the readout, the opened reply. Mounted last, so a screen's own rules only say what is special about it.
// Actions and names are sentences in the plain face; capitals in the mono face are for labels only.
export const LOOK_CSS = `
:root{--menu:rgba(var(--pal-glass-base-rgb),.97);--menu-sh:0 14px 40px rgba(0,0,0,.28)}
body.light{--menu:rgba(var(--pal-pop-light-rgb),.98);--menu-sh:0 14px 40px rgba(var(--pal-shadow-slate-rgb),.24)}

/* ── a folding row: the words, then one chevron at the right edge ── */
html body summary:not(#_){display:flex;align-items:center;gap:8px;min-height:36px;margin:0;padding:0;list-style:none;cursor:pointer;font:500 var(--t-4)/1.3 var(--sans);letter-spacing:0;text-transform:none;color:var(--ink);border-radius:var(--item-r)}
html body summary:not(#_)::-webkit-details-marker{display:none}
html body summary:not(#_)::after,.sthead::after,.vmore::after{content:"";flex:none;width:6px;height:6px;margin:-4px 6px 0 auto;border:solid var(--dim);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);transition:transform .15s}
html body details[open]>summary:not(#_)::after,.sthead[aria-expanded=true]::after,.vmore[aria-expanded=true]::after{margin-top:3px;transform:rotate(225deg)}
html body summary:not(#_):hover{color:var(--acc)}
html body summary .ic{display:none}
html body summary .lb,html body #inspsec summary .lb{font:inherit!important;letter-spacing:0!important;text-transform:none!important;color:inherit}
html body summary .un{margin-left:auto}html body summary:not(#_):has(.un)::after{margin-left:6px}
html body details>summary+*{margin-top:4px}
@media(pointer:coarse){html body summary:not(#_),.vmore{min-height:44px}}

/* ── the header row of a sheet: its name, its tip, and room at the right for the cross ── */
.shead{display:flex;align-items:center;gap:4px;min-height:36px;margin:0 0 4px}
.shead h2{margin:0;font-size:var(--t-6);line-height:1.25;font-weight:600;color:var(--ink)}
.shead .chip{margin-left:auto}
html body .sec .sheet-close:not(#_){top:calc(var(--lp-pad) + 3px);right:8px}
html body .sec.show::before{display:none!important}
@media(max-width:899px){
 .shead{min-height:44px}
 html body .sec.show>.ptabs:not(#_){margin:0 50px 10px 0}
 html body #left.sec.show:not(#_):has(>.pane:not([hidden]) .shead)>.ptabs{display:none}
 html body .sec.show:not(#_){background:var(--menu)}
 html body .sec.show .sheet-close:not(#_){top:var(--lp-pad)}
 html body .sec.show:has(>.ptabs) .sheet-close:not(#_){top:calc(var(--lp-pad) + 3px)}
 html body[data-page=analysis] #left.sec.show .sheet-close:not(#_),html body[data-page=reports] #left.sec.show .sheet-close:not(#_),html body[data-page=render] #left.sec.show .sheet-close:not(#_){top:var(--lp-pad)}
 /* the name stands still beside the cross, and what scrolls starts under both */
 html body .sec.show:not(#_)>.pane:not([hidden],.peek):has(.shead){margin-top:44px}
 html body .sec.show:not(#_)>.pane .shead{position:absolute;top:var(--lp-pad);left:var(--lp-pad);right:56px;margin:0}
}
.pw .shead h2{display:none} /* a window of its own has the name in its bar */

/* ── words that explain: plain, no box ── */
html body .tip,html body .tipbox{background:none;padding:2px 0 8px;margin:0;font-size:var(--t-4);line-height:1.45;color:var(--dim)}
.hint,.rnote,.note,.empty{font-size:var(--t-4);line-height:1.45}
.averdict .vhd{display:flex;gap:10px;align-items:baseline;margin:0 0 4px}.averdict .vhd+.vl~.vmore,.averdict .vhd~.assume{margin-left:0!important}html body .vbadge:not(#_){border-width:1px;padding:3px 8px;font-weight:500}
.averdict .vl{display:flex;gap:10px;align-items:baseline}.averdict .vt{flex:1;min-width:0}.averdict .vt b{font-weight:600;color:var(--ink)}
html body .averdict:not(#_){display:block;background:none;padding:0;margin:8px 0 12px;font-size:var(--t-5);line-height:1.45;font-weight:400;color:var(--ink)}
.vrest{color:var(--dim)}.vrest[hidden]{display:none}.averdict .ico{width:12px;flex:none}.averdict .assume{margin:8px 0 0 22px}
.vmore{display:inline-flex;align-items:center;gap:8px;min-width:48px;min-height:32px;margin-left:22px;font-size:var(--t-4);color:var(--dim)}.vmore:hover{color:var(--acc)}
.averdict-wrap{margin:0 0 8px}
html body .errbox.warn:not(#_){background:none;padding:0;margin:8px 0;color:var(--dim);font-size:var(--t-4)}
html body .errbox.warn:not(#_)::before{content:"!";margin-right:8px;font-weight:700;color:var(--warn)}

html body .sbsep:not(#_){background:none}

/* ── status bar: words in the plain face; what the view shows is one menu ── */
html body #statusbar .sbi.word,html body #statusbar .kchip,html body #statusbar #kname,html body #statusbar .sbread{font-family:var(--sans);font-size:var(--t-3);font-weight:500;letter-spacing:0;text-transform:none}
html body #statusbar .sbi.word,html body #statusbar .kchip{padding:0 10px;color:var(--ink)}
html body #statusbar .sbread{padding:0;color:inherit}
.only-sheet{display:none}
.vwrap{position:relative;display:inline-flex}
#sbview{display:none;position:absolute;left:0;bottom:calc(100% + 14px);z-index:12;width:256px;box-sizing:border-box;padding:6px;flex-direction:column;border-radius:var(--bar-r);background:var(--menu);box-shadow:var(--menu-sh)}
#sbview.open{display:flex}
html body #sbview .rwrap{display:flex}
html body #statusbar #sbview :is(.itog,.sbi){display:flex;flex-direction:row;justify-content:flex-start;gap:12px;width:100%;min-width:0;height:var(--ctl);margin:0;padding:0 10px;transform:none;box-shadow:none;background:none;filter:none;color:var(--ink);font-family:var(--sans);font-size:var(--t-4);font-weight:400;letter-spacing:0;text-transform:none}
html body #statusbar #sbview :is(.itog,.sbi):hover{background:var(--glass2)}
html body #statusbar #sbview :is(.itog.on,.sbi[aria-pressed=true]){color:var(--acc);background:none}
#sbview kbd{margin-left:auto;font-family:var(--mono);font-size:var(--t-1);color:var(--quiet)}
#sbview :is(.itog,.sbi)::after{content:"";flex:none;width:5px;height:10px;margin:-3px 4px 0 auto;border:solid transparent;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
#sbview :is(.itog,.sbi):has(kbd)::after{margin-left:2px}
#sbview :is(.itog.on,.sbi[aria-pressed=true])::after{border-color:currentColor}
@media(max-width:899px),(pointer:coarse) and (min-width:900px) and (max-width:979px){
 html body #sbitems.open:not(#_){grid-template-columns:1fr 1fr;gap:0 4px;padding:6px;background:var(--menu);box-shadow:var(--menu-sh)}
 html body #sbitems.open :is(.vwrap,#sbview,.rwrap){display:contents}
 html body #sbitems.open #sb-view{display:none}
 html body #sbitems.open .only-sheet{display:inline}
 html body #statusbar #sbitems.open :is(.sbi,.itog):not(#_){justify-content:flex-start;gap:12px;width:100%;min-width:0;height:44px;padding:0 10px;background:none;filter:none;color:var(--ink);font-family:var(--sans);font-size:var(--t-4);font-weight:400;letter-spacing:0;text-transform:none;white-space:nowrap}
 html body #statusbar #sbitems.open :is(.itog.on,.sbi[aria-pressed=true]):not(#_){color:var(--acc)}
 html body #sbitems.open kbd{display:none}
 html body #sbitems.open .sbread{margin-left:auto;color:var(--dim)}
 html body #sbitems.open #kchip .kdot{margin:0 5px}
 html body #sbitems.open #kstate:not(:empty){order:9;grid-column:1 / -1;padding:6px 10px;text-align:left;max-width:none}
 html body #sbitems.open #kstate[data-at=ready]{display:none} /* the green dot beside Exact says it */
}
@media(max-width:520px){html body #sbitems.open:not(#_){width:auto;left:calc(var(--edge) + var(--sal))}} /* edge to edge, as the bar under it: nothing of the reply peeks out beside it */
@media(max-height:520px) and (max-width:899px),(pointer:coarse) and (max-height:520px) and (max-width:979px){html body #sbitems.open:not(#_){grid-template-columns:repeat(3,1fr);width:min(540px,calc(100vw - 2 * var(--edge) - var(--sal) - var(--sar)))}} /* a phone on its side: three columns, so the top row ends below the header */

/* ── a phone's header: the mark and FORGE small on the first line, the project on the line under it ── */
@media(max-width:899px){
 html body header .hgrp.hl:not(#_){display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:20px 24px;align-content:center;align-items:center;gap:0 6px;padding:0 var(--bar-pad) 0 8px}
 html body header .hgrp.hl .logo{grid-area:1 / 1;width:41px;height:24px;margin:-4px 0 0 -3px}
 html body header .hgrp.hl .brand{grid-area:1 / 2;font-size:var(--t-1);line-height:1}
 html body header .hgrp.hl #pname:not(#_){grid-area:1 / 1 / 3 / 3;width:100%;height:44px;min-height:44px;margin:0;padding:20px 0 0;line-height:24px;font-weight:600;border:0}
}
#pname{text-overflow:ellipsis}

/* ── the readout: the weight, and under it each part with its size; folded it is one line ── */
html body #rcol #stats:not(#_){align-items:stretch;gap:0;background:var(--panel);max-height:180px;max-width:240px;padding:0 12px;border-radius:var(--tab-r);font-family:var(--sans);font-size:var(--t-3);text-align:left;color:var(--ink);filter:none}
.sthead{display:flex;flex:none;align-items:center;gap:8px;min-height:36px;padding:0;pointer-events:auto;font:500 var(--t-3)/1.2 var(--sans);color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.sthead .stn{color:var(--dim);font-weight:400}.sthead:hover{color:var(--acc)}
#stats .stb{display:grid;grid-template-columns:8px minmax(0,1fr) auto;gap:0 10px;min-height:0;overflow:hidden auto;padding-bottom:10px;pointer-events:auto;-webkit-mask-image:linear-gradient(#000 calc(100% - 14px),transparent);mask-image:linear-gradient(#000 calc(100% - 14px),transparent)} /* more below: the last line fades, it is never cut in half */
#stats .stat{display:grid;grid-template-columns:subgrid;grid-column:1 / -1;align-items:center;gap:1px 10px;max-width:none;padding-bottom:8px}
#stats .stat b{grid-column:2;max-width:none;font-weight:500}#stats .stat.cur b{color:var(--acc)}
#stats .stat>span{white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--dim)}
#stats .stat>[data-size]{grid-area:2 / 2 / auto / -1}#stats .stat>[data-weight]{grid-area:1 / 3;color:var(--ink);text-align:right}
#stats .stat>.warn{grid-area:3 / 2 / auto / -1;white-space:normal;color:var(--warn)}#stats .stat>.chip{grid-area:4 / 2 / auto / -1;justify-self:start;margin-top:4px}
#stats .stnote,#stats .stb>.warn{grid-column:1 / -1;padding-bottom:8px;color:var(--dim);white-space:normal;line-height:1.35}#stats .stb>.warn{color:var(--warn)}
#stats.folded :is(.stat.fine,.stnote,[data-size],[data-weight]){display:none}#stats.folded .stat>.warn{grid-area:2 / 2}#stats.folded .stat>.chip{grid-area:1 / 3 / span 2;margin:0}#stats.folded .stb:not(:has(.stat:not(.fine),.warn)){display:none}
@media(pointer:coarse){.sthead{min-height:44px}}
@media(min-width:1200px){html body #rcol #stats:not(#_){max-width:min(240px,calc(50vw - var(--stack-w) / 2 - var(--edge) - 2 * var(--gap)))}}
/* no height under the navigation bar: with its rows showing the readout stands beside that bar, not under it */
@media(min-width:600px) and (max-width:1199px),(min-width:600px) and (max-height:859px){html body #rcol #stats.tall:not(#_){margin-right:calc(var(--rcol-w) + var(--gap))}}
@media(min-width:1200px) and (max-height:859px){html body #rcol #stats.tall:not(#_){max-width:min(240px,calc(50vw - var(--stack-w) / 2 - var(--edge) - var(--rcol-w) - 3 * var(--gap)))}}
@media(max-width:599px){html body #rcol #stats:not(#_){right:auto;max-width:calc(100vw - 2 * var(--edge) - var(--rcol-w) - var(--gap));max-height:max(44px,calc(var(--vh,100vh) * .25 - var(--top) - 6px))}
 html body #rcol #stats:not(.folded,#_){max-height:calc(var(--vh,100vh) * .38 - var(--top))} /* opened by hand: two parts and the note under them fit whole */
 html body:has(#offtoast[data-mode=first]:not([hidden])) #rcol #stats:not(#_){max-height:max(44px,calc(var(--vh,100vh) * .25 - var(--top) - var(--bar-h) - var(--gap) - 6px))}}

/* ── a reply, opened: the sentence on a line of its own, what can be done about it under it, then what was changed, line by line ── */
html body #bottom>#reply[data-sheet="1"]:not(#_){display:grid;grid-template-columns:minmax(0,1fr) auto;grid-auto-rows:max-content;align-items:center;gap:8px;padding:12px 12px 14px 18px;background:var(--menu);box-shadow:var(--menu-sh)}
html body #bottom>#reply[data-sheet="1"][hidden]:not(#_){display:none}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-top{display:contents}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-more-btn{display:none}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-top::before{display:none}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-top>.txt{grid-area:1 / 1;min-height:0;font-size:var(--t-5);font-weight:600;line-height:1.4}
html body #bottom>#reply[data-sheet="1"]:not(#_) .txt>span{display:block;-webkit-line-clamp:unset}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-x{grid-area:1 / 2;align-self:start}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-acts{grid-column:1 / -1;display:flex;flex-wrap:wrap;gap:8px;padding:0;overflow:visible}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-acts :is(.nextstrip,.chips){display:contents} /* Undo and the next steps are one row that wraps, so Undo never stands on a line alone */
html body #bottom>#reply[data-sheet="1"]:not(#_) .nextstrip .tag{display:none}
html body #bottom>#reply[data-sheet="1"]:not(#_) :is(.rc-det,.nsb){grid-column:1 / -1}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-det{order:1;justify-content:flex-start;padding:0;font-size:var(--t-4);color:var(--ink)}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-det::after{content:"";width:6px;height:6px;margin:3px 6px 0 auto;border:solid var(--dim);border-width:0 1.5px 1.5px 0;transform:rotate(225deg)}
html body #bottom>#reply[data-sheet="1"]:not(#_) .rc-body{order:2;grid-column:1 / -1;border:0;padding:0;font-size:var(--t-4);line-height:1.45;color:var(--dim)}
html body #bottom>#reply .rc-body .txt.note{display:block;min-height:0;cursor:auto;font-size:var(--t-4);line-height:1.45}
#reply .rc-body>*{margin:0 0 12px}#reply .rc-body>:last-child{margin-bottom:0}
html body #reply .rc-codes{display:flex;flex-direction:column;flex-wrap:nowrap;gap:8px}
html body #reply .rc-codes code{padding:0;border-radius:0;background:none;font-family:var(--sans);font-size:var(--t-4);line-height:1.45;color:var(--ink);overflow-wrap:anywhere}
html body #reply .rc-note,html body #reply .rc-rest{font-family:var(--sans);font-size:var(--t-4);letter-spacing:0;color:var(--dim)}

/* ── Inspector: fields have room for their focus ring, and nothing is drawn while nothing is picked ── */
#inspsec>.sbody{margin:0 calc(-1 * var(--lp-pad));padding:0 var(--lp-pad)}
@media(max-width:899px){ /* a phone: one header row: the name, the buttons, the close cross */
 html body #inspsec.sec.show .ihead{position:sticky;top:0;z-index:2;flex-wrap:wrap;min-height:44px;gap:0 8px;margin:0 calc(-1 * var(--lp-pad)) 4px;padding:0 48px 0 var(--lp-pad);background:var(--panel)} /* it stays while the card scrolls, so nothing runs under the cross */
 html body #inspsec.sec.show:has(>.ptabs) .sheet-close:not(#_){top:var(--lp-pad);right:8px}
 html body #inspsec.sec.show .ihead .acts{flex-wrap:nowrap;gap:0}
}
html body #legend .lgbtn{width:auto;padding:0 8px;font-family:var(--sans);font-size:var(--t-3);color:var(--dim)}html body #legend .lgbtn:hover{color:var(--acc)}html body #legend .lgh>.tag{margin-right:auto}html body #legend .lg>.tag{font-family:var(--sans);font-size:var(--t-3);letter-spacing:0;text-transform:none}
.toolpop .mrow{background:none}.toolpop .mrow>.mi:hover{background:var(--glass2)} /* menu items are parted by space alone: no box of their own */
.crow .nm::first-letter{text-transform:uppercase}
html body #bottom>#reply[data-slim="1"] .ns-note{display:none} /* a sentence has no room in the one-line row; the opened card has it */
html body #bottom>#reply[data-sheet="1"] .rc-acts>.lnk,html body #bottom>#reply[data-sheet="1"] .log>.lnk{margin:0 4px 0 -4px}
input[type=checkbox]{color-scheme:dark;accent-color:var(--acc)}body.light input[type=checkbox]{color-scheme:light}
#insp .ihead b{font-family:var(--sans);font-size:var(--t-5);letter-spacing:0;text-transform:none}
#inspsec .sbody>h3{display:none}
#inspsec.slim .sbody>h3{display:block}
@media(min-width:900px){html body #inspsec.sec.slim:not(.show):not(#_){display:none}}

/* ── Settings: the name at the left, the control at the right, one under the other on one edge ── */
#settings .sg>label.fld:not([hidden]){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,min(52%,250px));align-items:center;gap:4px 16px}
#settings .sg .fld small{grid-column:1 / -1}
html body #settings .sg .l,html body .wgrid span{font-family:var(--sans);font-size:var(--t-4);letter-spacing:0;text-transform:none;color:var(--ink)}
#settings .chk{gap:4px}#settings .chk>.dwrap{display:contents}#settings .chk .l{order:0;width:auto}#settings .chk>.i{order:1}#settings .chk .dtog{order:2;margin-left:auto}
#settings .sgh{margin:20px 0 0}#settings .sg>.sgh:first-child{margin-top:0}
.dact.stick{border-top:0}

/* ── Export: what stands next to the files, quietly ── */
#expm .exnote{display:flex;flex-wrap:wrap;align-items:center;gap:2px;padding:8px 10px 2px;font-size:var(--t-3);line-height:1.4;color:var(--dim);max-width:260px}
#expm .exnote .tip{flex-basis:100%}
html body #expm #exp-lic{font-family:var(--sans);font-size:var(--t-3);letter-spacing:0;text-transform:none;color:var(--quiet);padding:8px 10px 4px}
@media(prefers-reduced-motion:reduce){summary::after,.sthead::after{transition:none}}
`;
export function mountLook() {
  if (typeof document === 'undefined' || document.getElementById('look-style')) return;
  const s = document.createElement('style'); s.id = 'look-style'; s.textContent = LOOK_CSS; document.head.append(s);
}
