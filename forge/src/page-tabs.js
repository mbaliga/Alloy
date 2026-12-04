// Page-level tabs: DESIGN, ANALYSIS, LOOPS, as rounded glass pills at the left of the bottom bar (the status items sit at its right). The page is the design (viewport, Layers/Params/Check, Inspector,
// prompt) or one of two work areas that get real room: a wide panel beside the viewport on a desktop, a full-screen sheet on a phone.
// Which tab is current is derived from the left panel's pane (S.pane), so every old way of opening Analyze or Loop (a chip, the header
// flask, the bottom bar) lands on the right tab. The choice is remembered in this browser only.
const KEY = 'forge.page';
export const PAGE_OF = { analyze: 'analysis', loop: 'loops' };
export const pageOf = (pane) => PAGE_OF[pane] || 'design';

export const PAGE_CSS = `
/* LAYOUT TOKENS. One grid for the whole periphery: --edge is the margin from the window edge (header, Inspector, right column, bottom bar all use it),
   --gap the space between neighbours, --top the first row under the header (measured, so nothing can overlap the header cluster),
   --rcol-w the right column. The right column (#rcol: readout, view toolkit, navigation bar) is bottom-anchored above the bar and right-aligned to --edge,
   exactly where the header cluster and the Inspector card end. */
:root{--pth:0px;--edge:16px;--gap:8px;--hdr-b:56px;--top:calc(var(--hdr-b) + var(--gap));--rcol-w:56px;--rcol-h:0px;--bar-pad:6px;--bar-bottom:8px;--bar-r:20px;--tab-r:14px;--item-r:12px;--tab-h:32px;--sbh:calc(var(--tab-h) + 2 * var(--bar-pad));--pt-fill:rgba(255,255,255,.1);--pt-hover:rgba(255,255,255,.06);--pt-shadow:0 2px 10px rgba(0,0,0,.32);--vk:88px;--rcol-reserve:calc(var(--vk) + 4px + 44px + var(--gap))}
body.light{--pt-fill:rgba(255,255,255,.92);--pt-hover:rgba(0,0,0,.05);--pt-shadow:0 2px 8px rgba(30,50,60,.18)}
@media(pointer:coarse){:root{--tab-h:44px;--rcol-w:60px;--bar-pad:4px}} /* 44 px targets: the group padding gives 2 px so the model keeps its height */
@media(max-width:899px){:root{--edge:10px;--vk:72px}}
.phone-only{display:none!important}
/* ONE continuous rounded glass bar along the bottom: layout tabs at the left, status items at the right, inset from the window by --edge */
#botstrip{position:fixed;z-index:11;left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar));bottom:calc(var(--bar-bottom) + var(--sab));display:flex;align-items:center;gap:var(--gap);height:var(--sbh);padding:var(--bar-pad);border-radius:var(--bar-r);box-shadow:0 6px 24px rgba(0,0,0,.22)}
.pgtabs{display:flex;align-items:center;flex:none;gap:var(--gap);height:var(--tab-h)}
.pgtabs button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:0;height:var(--tab-h);margin:0;padding:8px 16px;box-sizing:border-box;font-family:var(--mono);font-size:11px;font-weight:500;letter-spacing:.1em;text-transform:uppercase;line-height:1;color:var(--dim);white-space:nowrap;background:transparent;border:0;border-radius:var(--tab-r);box-shadow:none;transition:background .15s,color .15s,box-shadow .15s}
.pgtabs button:hover{color:var(--ink);background:var(--pt-hover)}
.pgtabs button[aria-selected=true]{color:var(--acc);font-weight:700;background:var(--pt-fill);box-shadow:var(--pt-shadow)}
.pgtabs button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
.pgtabs .pt-l{overflow:hidden;text-overflow:ellipsis}
.pt-b{position:absolute;top:3px;right:3px;display:inline-flex;align-items:center;justify-content:center;min-width:12px;height:12px;padding:0 2px;border-radius:999px;background:var(--acc);color:var(--bg,#0b1215);font-size:8px;letter-spacing:0;line-height:1}
.pt-b[hidden]{display:none}
.pt-b[data-s=run]{background:none;color:var(--acc);animation:ptpulse 1.1s ease-in-out infinite}
@keyframes ptpulse{50%{opacity:.3}}
@media(prefers-reduced-motion:reduce){.pt-b[data-s=run]{animation:none}}
body.kbd #botstrip{display:none}
@media(pointer:coarse){.pgtabs button{font-size:12px}}
/* status bar: icons only (the name is the tooltip on hover and the long-press bubble on touch; aria-label is always set); pressed = accent text on a tinted pill */
#statusbar{margin-left:auto;display:flex;align-items:center;min-width:0;height:var(--tab-h)}
#sbitems{display:flex;align-items:center;gap:2px;height:100%}
#statusbar .sbi,#statusbar .itog{margin:0;position:relative;display:inline-flex;flex-direction:row;align-items:center;justify-content:center;gap:5px;width:auto;min-width:36px;height:var(--tab-h);padding:0 8px;border:0;border-radius:var(--item-r);background:none;box-shadow:none;transform:none;color:var(--dim);font-family:var(--mono);font-size:10px;font-weight:600;letter-spacing:.08em;line-height:1;cursor:pointer;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
#statusbar .sbi:hover,#statusbar .itog:hover{color:var(--ink);background:var(--pt-hover)}
#statusbar .itog.on,#statusbar .itog[aria-checked=true],#statusbar .sbi[aria-pressed=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 16%,transparent);box-shadow:none}
#statusbar .sbi:focus-visible,#statusbar .itog:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
#statusbar .sbi .cnt{font-size:9px}
#statusbar .sbi .cnt:empty{display:none}
#statusbar .kchip{gap:6px;background:none}#statusbar #kname{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:inherit}
#statusbar #kstate{position:static;flex:none;max-width:150px;padding:0 6px 0 0;font-size:10px;line-height:var(--tab-h);background:none;backdrop-filter:none;-webkit-backdrop-filter:none;color:var(--dim)}
#statusbar #kstate:empty{display:none}
.sbsep{width:1px;height:14px;margin:0 4px;background:color-mix(in srgb,var(--faint) 40%,transparent)}
.sbread{padding:0 6px;font-family:var(--mono);font-size:10px;letter-spacing:.06em;color:var(--ink);text-transform:uppercase;white-space:nowrap}
#statusbar #sb-more{display:none}
#statusbar .rwrap{position:relative;display:inline-flex;align-self:stretch;align-items:stretch}
#statusbar .secctl{position:absolute;right:0;left:auto;top:auto;bottom:calc(100% + 14px);transform:none;z-index:12}
#unitpop{width:244px;padding:10px;z-index:20}
#unitpop .ufld{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0}
#unitpop .ul{font-family:var(--mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--faint)}
#unitpop .seg{display:inline-flex;gap:2px;padding:2px;border-radius:10px;background:var(--glass2)}
#unitpop .seg .ib{min-width:34px;height:28px;padding:0 6px;border-radius:8px;font-family:var(--mono);font-size:11px}
#unitpop .seg .ib[aria-pressed=true]{background:var(--glass);color:var(--acc);box-shadow:0 0 0 1px color-mix(in srgb,var(--acc) 40%,transparent)}
#unitpop .step{display:inline-flex;align-items:center;gap:6px;font-family:var(--mono)}
#unitpop .step .ib{width:30px;height:28px;border-radius:8px;background:var(--glass2);font-size:15px}
#unitpop output{min-width:16px;text-align:center}
#unitpop .lnk{margin-top:2px}
@media(pointer:coarse){#unitpop .seg .ib,#unitpop .step .ib{min-height:44px;min-width:44px}body #statusbar .sbi,body #statusbar .itog{min-width:44px;height:44px}}
/* RIGHT COLUMN: legend (wide screens), readout, view toolkit, navigation bar. Bottom-anchored above the bar, right edge = --edge (the header cluster's and the Inspector's right edge). */
#rcol{position:fixed;z-index:5;right:calc(var(--edge) + var(--sar));bottom:calc(var(--tabs-h) + var(--gap) + var(--gap));display:flex;flex-direction:column;align-items:flex-end;gap:var(--gap);pointer-events:none}
#rcol>*{pointer-events:auto}
#rcol #stats{position:static;right:auto;bottom:auto;top:auto;max-width:min(260px,calc(100vw - 2 * var(--edge)));max-height:96px;overflow:hidden;align-items:flex-end;pointer-events:none}
#rcol #stats:empty{display:none}
#rcol #viewkit{position:relative;left:auto;bottom:auto;display:flex;flex-direction:row;align-items:flex-start;gap:4px;pointer-events:none}
#rcol #viewkit>*{pointer-events:auto}
#vk-cv{width:var(--vk);height:var(--vk);touch-action:manipulation;-webkit-touch-callout:none}
#vk-iso{display:inline-flex;align-items:center;justify-content:center;min-width:32px;height:32px;padding:0 6px;border-radius:var(--item-r);background:none;font-family:var(--mono);font-size:10px;font-weight:700;letter-spacing:.1em;color:var(--dim);-webkit-touch-callout:none;user-select:none}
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
 body[data-page=analysis] #left,body[data-page=loops] #left{width:clamp(320px,calc(100vw - 324px - 96px),700px);max-height:calc(var(--vh) - var(--top) - var(--tabs-h) - 2 * var(--gap))}
 body[data-page=analysis] #bottom,body[data-page=loops] #bottom{opacity:.0;pointer-events:none}
}
@media(max-width:899px){
 header{z-index:12;top:calc(var(--sat) + var(--edge) * .8)}
 #botstrip{--tab-h:44px}
 .pgtabs{flex:1 1 auto;min-width:0}
 .pgtabs button{flex:1 1 0;padding:0 6px;font-size:11px;letter-spacing:.04em}
 #statusbar{flex:none;margin-left:0}
 #statusbar #sb-more,#statusbar #layers-btn{display:inline-flex;width:44px;justify-content:center;padding:0}
 #statusbar #layers-btn{order:-1}
 #sbitems{display:none}
 #sbitems.open{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;position:fixed;right:calc(var(--edge) + var(--sar));bottom:calc(var(--tabs-h) + var(--gap));width:min(340px,calc(100vw - 2 * var(--edge)));height:auto;padding:8px;border-radius:var(--bar-r);background:var(--glass);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 8px 30px rgba(0,0,0,.4);z-index:13}
 #sbitems.open .sbi,#sbitems.open .itog{justify-content:center;height:48px;min-height:44px;padding:4px 2px;border-radius:var(--item-r);background:var(--glass2)}
 #sbitems.open .sbi[aria-pressed=true],#sbitems.open .itog.on,#sbitems.open .itog[aria-checked=true]{background:color-mix(in srgb,var(--acc) 16%,transparent)}
 #sbitems.open .sbsep{display:none}
 #sbitems.open .sbread,#sbitems.open #kstate{align-self:center;text-align:center;line-height:1.2}
 #sbitems.open .rwrap{display:contents}
 #bottom{bottom:calc(var(--tabs-h) + var(--gap))}
 #moremenu{bottom:calc(var(--tabs-h) + var(--gap))}
 #expm{bottom:calc(var(--tabs-h) + var(--gap) + 6px)}
 #rcol{bottom:calc(var(--vh) - var(--bot-top) + var(--gap))}
 body:has(#left.show) #rcol,body:has(#inspsec.show) #rcol{display:none}
 body[data-page=analysis] #left.show,body[data-page=loops] #left.show{top:var(--top);bottom:var(--tabs-h);max-height:none;border-radius:20px 20px 0 0;z-index:10}
 body[data-page=analysis] #left.show::before,body[data-page=loops] #left.show::before{display:none}
 body.kbd[data-page=analysis] #left.show,body.kbd[data-page=loops] #left.show{bottom:var(--kb)}
}
@media(pointer:coarse){#p-analyze summary,#p-analyze button.g,#p-analyze .chip{min-height:44px}}
@media(max-width:899px) and (max-height:520px){
 .sec.show{left:calc(8px + var(--sal));width:min(420px,60vw);bottom:var(--tabs-h);top:var(--top)}
 body[data-page=analysis] #left.show,body[data-page=loops] #left.show{left:calc(8px + var(--sal));right:calc(8px + var(--sar));width:auto;top:var(--top);bottom:var(--tabs-h)}
 #bottom{left:calc(8px + var(--sal));right:calc(var(--edge) + var(--rcol-reserve) + var(--sar));bottom:calc(var(--tabs-h) + var(--gap))}
 #moremenu{left:calc(8px + var(--sal));right:auto;bottom:calc(var(--tabs-h) + var(--gap))}
 #vk-cv{width:56px;height:56px}
}
@media(max-height:520px){:root{--rcol-reserve:calc(var(--gap) + 2 * (var(--rcol-w) - 2 * var(--bar-pad)) + 2px + 2 * var(--bar-pad) + 4px)}#rcol #rail{display:grid;grid-template-columns:repeat(2,auto);width:auto}#vk-cv{width:48px;height:48px}#rcol{bottom:calc(var(--tabs-h) + 2 * var(--gap))}} /* a short screen: the navigation bar is 2 x 2 so the column stays low */
`;

export function mountPageTabs({ S, $, blip, showSheet, getAnalyze, onPage }) {
  if (!document.getElementById('page-style')) { const st = document.createElement('style'); st.id = 'page-style'; st.textContent = PAGE_CSS; document.head.append(st); }
  const strip = $('#ptabs'); if (!strip) return { sync() {}, restore() {} };
  const tabs = [...strip.querySelectorAll('[role=tab]')];
  let ready = false;
  const mobile = () => matchMedia('(max-width:899px)').matches;
  const saved = () => { try { const v = localStorage.getItem(KEY); return v === 'analysis' || v === 'loops' ? v : 'design'; } catch (_) { return 'design'; } };
  const save = (p) => { try { localStorage.setItem(KEY, p); } catch (_) { /* private mode: the tab just is not remembered */ } };

  function badge() {
    const b = $('#pt-badge'), an = getAnalyze && getAnalyze(); if (!b) return;
    const st = an && an.state, run = !!(st && st.running), res = !!(st && st.result && !st.running);
    b.hidden = !(run || res); b.dataset.s = run ? 'run' : res ? 'done' : ''; b.textContent = run ? '●' : res ? '✓' : '';
    const t = $('#t-an'); if (t) { t.dataset.state = run ? 'running' : res ? 'result' : ''; t.setAttribute('aria-label', 'Analysis' + (run ? ', running' : res ? ', result ready' : '')); }
  }
  function sync() {
    const p = pageOf(S.pane);
    if (p === 'design' && S.pane !== 'ext') S.lastDesign = S.pane;
    document.body.dataset.page = p;
    for (const t of tabs) { const on = t.dataset.page === p; t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1; }
    const ds = $('#pt-design'); if (ds) { const open = mobile() && p === 'design' && !!document.querySelector('#left.show,#inspsec.show'); ds.setAttribute('aria-expanded', String(open)); ds.title = mobile() && p === 'design' ? (open ? 'Design: close the panels' : 'Design: open Layers, Params, Check') : ''; }
    badge();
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
    showSheet(p === 'analysis' ? 'analyze' : 'loop');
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
  const pane = $('#p-analyze'); if (pane && window.MutationObserver) new MutationObserver(badge).observe(pane, { childList: true, subtree: true });
  return {
    sync, badge,
    /** After boot: go to the remembered tab. From here on every change is remembered. */
    restore() { const p = saved(); ready = true; if (p !== 'design') go(p); else sync(); },
  };
}
