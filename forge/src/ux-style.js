// Styles for the "easy to reach, simple to understand" pass (docs/STYLE.md "Reach and clarity"): the compact reply card, honest NEXT chips,
// the 44 px touch rule on any coarse pointer (not only narrow screens), the phone first screen, labels under the panel tabs on touch, and
// the long-press tip bubble. Injected after the page's own styles so these rules win where they overlap; kept in its own file so the
// base stylesheet in index.src.html stays small and the two can be merged without touching each other.
export const UX_CSS = `
/* ───── reply card: compact, capped, collapsible; never over the part the person is picking ───── */
#reply.rc{padding:8px 8px 8px 14px;border-radius:var(--bar-r);max-height:min(24vh,230px);overflow:hidden;display:flex;flex-direction:column;gap:6px}
#reply.rc[hidden]{display:none}
#reply .rc-top{display:flex;align-items:flex-start;gap:4px}
#reply .txt{flex:1;min-width:0;display:flex;align-items:center;min-height:36px;cursor:pointer;font-size:var(--t-4);line-height:1.35}
#reply .txt>span{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
#reply.mini .txt>span{-webkit-line-clamp:1}
#reply.full .txt>span{-webkit-line-clamp:unset;display:block}
#reply.rc.full{overflow:auto}
#reply .rc-more-btn{flex:none;min-height:44px;min-width:44px;padding:0 10px;border-radius:999px;font-family:var(--mono);font-size:var(--t-1);text-transform:uppercase;letter-spacing:.08em;color:var(--acc);background:none;border:0}
#reply .rc-det{flex:none;display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 10px;border-radius:999px;font-family:var(--mono);font-size:var(--t-1);text-transform:uppercase;letter-spacing:.08em;color:var(--dim)}
#reply .rc-det:hover,#reply .rc-det[aria-expanded=true]{color:var(--acc)}
#reply .rc-n{background:var(--glass2);border-radius:999px;padding:1px 6px;font-size:var(--t-1)}
#reply .rc-x{flex:none;width:32px;height:32px;border-radius:50%;color:var(--dim);font-size:var(--t-6);line-height:1}
#reply .rc-x:hover{color:var(--ink);background:var(--glass2)}
#reply .rc-acts{display:flex;flex-wrap:nowrap;align-items:center;gap:8px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;flex:none;padding-bottom:1px}
#reply .rc-acts::-webkit-scrollbar{display:none}
#reply .rc-acts>*{flex:none}
#reply .rc-cut{opacity:0} /* a chip cut by the edge of its scrolling slot is hidden at rest (src/reply-card.js): only whole chips show; a tap there brings it in whole first */
#reply .rc-acts>.nextstrip{flex:1 1 auto}
#reply .rc-acts .chips.starter{flex-wrap:wrap;flex:1 1 auto;min-width:0;gap:6px}
#reply .rc-acts .nextstrip{margin-top:0;flex:1 1 auto;min-width:0;flex-wrap:wrap;row-gap:4px;align-items:center}
#reply .rc-acts .nextstrip .tag{white-space:nowrap}
#reply .rc-more,#reply .nsmore{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:6px}
#reply .ns-note{flex-basis:100%;font-size:var(--t-2);opacity:.75;line-height:1.3}
#reply .rc-acts .lnk{margin-left:0;min-height:32px}
#reply .rc-acts .chip{white-space:nowrap}
#reply .rc-body{overflow:auto;min-height:0;flex:0 1 auto;border-top:1px solid var(--glass2);padding-top:6px}
#reply .rc-body[hidden]{display:none}
#reply .rc-rest,#reply .rc-note{margin:0 0 6px;font-size:var(--t-3);color:var(--dim)}
#reply .rc-note{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.04em}
#reply .rc-codes{display:flex;flex-wrap:wrap;gap:6px}
#reply .rc-codes code{white-space:normal}
.chip.queued{color:var(--acc);outline:1px dashed var(--acc);outline-offset:1px}
.nsb{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.06em;color:var(--warn);white-space:nowrap;display:inline-flex;align-items:center;gap:6px}
.nsb::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--warn);animation:pulse .9s infinite alternate}
body.focuspick #reply{display:none}
/* the prompt dock is invisible on the Analysis and Loops pages; its children must not still catch taps meant for the panel above them */
body[data-page=analysis] #bottom>*,body[data-page=reports] #bottom>*,body[data-page=loops] #bottom>*{pointer-events:none}
@media(max-width:899px){
 #reply.rc{max-height:calc(var(--vh) * .22)}
 #bottom:has(#barrow.askopen) #reply .rc-body{display:none}
 #bottom:has(#barrow.askopen) #reply .txt>span{-webkit-line-clamp:1}
 /* the prompt panel, when open, stays under a third of the screen; picking hides it altogether so the whole model can be tapped */
 #promptbar.open #ask{min-height:52px;max-height:72px}
 #bottom:has(#barrow.askopen) #reply .rc-acts,#bottom:has(#barrow.askopen) #reply .rc-det{display:none} /* while typing, the card is one line */
 #legend .lgh .tag + .tag{display:none}
 #legend .lgh b{font-size:var(--t-1);letter-spacing:.06em}
 #promptbar.open{padding:6px 8px}
 .pfocus{padding:0 2px 6px}
 .pfocus .ptitle{display:none}
 .pfocus .sp{display:none}
 .pfocus #pclose{margin-left:auto}
 body.focuspick #promptbar.open .ask-row,body.focuspick #dock{display:none}
 body.focuspick .sec.show{display:none}
}
@media(max-height:520px){#reply.rc{max-height:max(84px,26vh)}}
/* the colour legend sits just above the bottom bar on a phone, small, and never over the middle of the model */
@media(max-width:899px){
 #legend{bottom:calc(var(--vh) - var(--bot-top) + 8px);left:8px;width:min(250px,calc(100vw - 76px));padding:6px 10px;gap:4px;max-height:calc(var(--vh) * .2);overflow:auto}
 #legend .lg>.tag{display:none}
 #legend .lg>.lgbrief{display:block;font-size:var(--t-2);line-height:1.3;margin:2px 0}
 .sec.show .ptabs{margin-right:50px}
 .sec.show .sheet-close{top:14px}
}
/* ───── phone first screen ───── */
#ask::placeholder{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pname{font-family:inherit;line-height:1.2;resize:none;overflow:hidden;white-space:nowrap;height:26px;display:block}
@media(max-width:899px){
 .hgrp.hl #pname{height:44px;min-height:0;white-space:normal;line-height:14px;font-size:var(--t-4);padding:8px 0 7px;margin:-8px 0;overflow:hidden;word-break:break-word;align-self:center;box-sizing:border-box;-webkit-mask:linear-gradient(#000,#000) content-box;mask:linear-gradient(#000,#000) content-box} /* two lines show; a third is masked whole, never half drawn in the padding (round 16 Q9; the mask paints only, the 44 px stays tappable) */
 .hgrp.hl .brand{align-self:end}
 #reply .rc-acts .chip{min-height:38px;padding:0 10px;font-size:var(--t-1);letter-spacing:.03em}
 #reply .rc-acts{gap:6px}
 .hgrp.hl{height:48px}
 #reply .nextstrip .tag{display:none}
 #reply .nsb{flex:1 0 100%;order:-1}
}
.fchip{max-width:100%}
.pfocus{min-width:0}
@media(max-width:899px){
 /* the focus row stays one row at 390 px: the chip gives way, the close button stays beside it */
 .pfocus{flex-wrap:nowrap}
 .pfocus .fchip{flex:0 1 auto;min-width:0;max-width:none}
 .pfocus #pclose,.pfocus #pf-ai,.pfocus .ib{flex:none}
 .pfocus .fhint{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 #pf-ai{font-size:var(--t-1)}
}
/* ───── touch: the 44 px rule is about the pointer, not the width of the screen ───── */
@media(pointer:coarse){
 :root{--hit:44px;--field-h:44px}
 /* :not(#_) lifts these above the narrow-screen rules that set 40 px (an id counts more than any class) */
 .chip:not(#_),.lnk:not(#_){min-height:44px;display:inline-flex;align-items:center;justify-content:center}
 .ptabs button{min-width:48px;min-height:44px;justify-content:center;padding:6px 8px}
 #rail .rbtn{min-height:44px;height:44px}
 .fchip{height:44px;padding-left:12px}.fchip button{width:44px;height:44px}
 .pfocus .ib{min-width:44px;height:44px}
 #reply .rc-det,#reply .rc-x,#reply .rc-acts .lnk{min-height:44px}#reply .rc-x{width:44px;height:44px}
 #reply .rc-acts .chip:not(#_){min-height:44px}
 .ra:not(#_),.g:not(#_),.grip:not(#_){min-width:44px;min-height:44px}
 .chip.turn:not(#_){min-width:44px}
 /* the "i" tip: the glyph stays 15 px, the hit area is 44 px (negative margins keep the layout of the line it sits in) */
 button.i{position:relative;width:44px;height:44px;margin:-14.5px -14px -14.5px -8px;border:0;background:none;color:inherit;font:inherit;vertical-align:middle}
 button.i::before{content:"i";position:absolute;left:14.5px;top:14.5px;width:15px;height:15px;box-sizing:border-box;border-radius:50%;border:1px solid var(--quiet);color:var(--quiet);font:italic var(--t-1)/13px serif;text-align:center}
 button.i:hover::before{color:var(--acc);border-color:var(--acc)}
 button.i{font-size:0}
 #pname{height:44px;padding:12px 4px;line-height:20px;box-sizing:border-box}
 select:not(#_),input:not([type=checkbox]):not([type=range]):not([type=file]):not(#_),textarea:not(#_){min-height:44px}
 summary{min-height:44px;display:flex;align-items:center}
 .row{min-height:44px}
 .btn:not(#_){min-height:44px}
 .ib,.lv-tabs .ib{flex-shrink:0;min-width:44px}
 .ask-row #spark{min-width:44px;height:44px}
 #send{width:44px;height:44px}
 #reply .txt{min-height:44px}
}
/* Layers: the long tag words wrap inside their own space and never push the names out; a touch tablet gets a wider panel for its 44 px row buttons */
#p-layers .row.grp .tag.ref{white-space:normal;max-width:84px;text-align:right;line-height:1.15;font-size:var(--t-1)}
#p-layers .row:not(.grp):not(.feat) .tag.ref{white-space:normal;text-align:right;line-height:1.2;flex:1 1 0;min-width:0;overflow-wrap:anywhere}
#p-layers .row:not(.grp):not(.feat) .nm{flex:0 0 auto;max-width:88px;overflow:hidden;text-overflow:ellipsis}
#legend .lgbrief{display:none}
#legend .lgbtn{min-height:44px;min-width:44px;font-family:var(--mono);font-size:var(--t-1);letter-spacing:.06em;text-transform:uppercase;padding:0 8px}
@media(min-width:900px){#legend,#stats{bottom:max(150px,calc(var(--vh) - var(--bot-top) + 8px))}} /* the part-size readout rides above the reply card, never under it */
@media(min-width:900px){#stats:not(#_){top:auto}} /* on desktop the readout is bottom-anchored (above the reply card); a top offset would stretch it under the Inspector */
@media(pointer:coarse) and (min-width:900px){#left{width:372px}}
/* a phone sheet's close button */
.sheet-close{display:none}
@media(max-width:899px){.sec.show .sheet-close{display:grid;place-items:center;position:absolute;right:6px;top:14px;width:44px;height:44px;border-radius:50%;color:var(--dim);font-size:var(--t-7);line-height:1;z-index:3}.sec.show .sheet-close:hover{color:var(--ink);background:var(--glass2)}
 body[data-page=analysis] #left.show #p-analyze,body[data-page=reports] #left.show #p-reports{margin-top:48px} /* the close button has a row of its own: a result's heading and timing scroll below it, never under it */
}
/* labels under the panel tabs wherever tips cannot be hovered (touch) or the person asked for labels */
.ptabs button::after{content:attr(data-name);display:none;font-size:var(--t-1);letter-spacing:.04em;line-height:1}
@media(pointer:coarse){.ptabs button{flex-direction:column;gap:2px}.ptabs button::after{display:block}}
body.labels .ptabs button{flex-direction:column;gap:2px}body.labels .ptabs button::after{display:block}
/* long-press tip bubble for icon buttons on touch (a title tooltip never shows there) */
#lptip{position:fixed;z-index:60;max-width:240px;padding:7px 11px;border-radius:var(--item-r);background:var(--panel);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);font-family:var(--mono);font-size:var(--t-2);letter-spacing:.04em;color:var(--ink);pointer-events:none;box-shadow:0 4px 18px rgba(0,0,0,.35)}
#lptip[hidden]{display:none}
/* focus ring on the project name; placeholders that read at 4.5:1 in both themes (the browser default grey does not) */
#pname:focus-visible{outline:2px solid var(--acc);outline-offset:2px;border-radius:var(--r-sm);border-bottom-color:transparent}
input::placeholder,textarea::placeholder{color:var(--quiet);opacity:1}
#pf-ai{cursor:pointer;min-height:24px}@media(pointer:coarse){#pf-ai{min-height:44px;padding:0 8px}}
/* first run: one calm line above the examples */
#reply .starterline{font-size:var(--t-4)}
`;

/** Inject the styles once, after the page's own. Idempotent. */
export function injectUxStyle(doc = document) {
  if (doc.getElementById('ux-style')) return;
  const s = doc.createElement('style'); s.id = 'ux-style'; s.textContent = UX_CSS; doc.head.append(s);
}
