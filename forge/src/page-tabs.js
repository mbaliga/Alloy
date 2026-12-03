// Page-level tabs: DESIGN, ANALYSIS, LOOPS, as browser-style tabs docked to the bottom edge of the page. The page is the design (viewport, Layers/Params/Check, Inspector,
// prompt) or one of two work areas that get real room: a wide panel beside the viewport on a desktop, a full-screen sheet on a phone.
// Which tab is current is derived from the left panel's pane (S.pane), so every old way of opening Analyze or Loop (a chip, the header
// flask, the bottom bar) lands on the right tab. The choice is remembered in this browser only.
const KEY = 'forge.page';
export const PAGE_OF = { analyze: 'analysis', loop: 'loops' };
export const pageOf = (pane) => PAGE_OF[pane] || 'design';

export const PAGE_CSS = `
:root{--pth:0px;--strip:#0e1316;--pt-line:rgba(255,255,255,.16);--pt-sel:#2a363d;--pt-off:#192126;--sbh:28px}
body.light{--strip:#aeb6bb;--pt-line:rgba(0,0,0,.28);--pt-sel:#ffffff;--pt-off:#cdd3d7}
@media(pointer:coarse){:root{--sbh:44px}}
.phone-only{display:none!important}
/* one recessed strip along the bottom: layout tabs at the left, status bar at the right (the AutoCAD arrangement) */
#botstrip{position:fixed;z-index:11;left:0;right:0;bottom:0;display:flex;align-items:stretch;height:calc(var(--sbh) + var(--sab));padding:0 var(--sar) var(--sab) var(--sal);background:var(--strip);box-shadow:0 -1px 0 var(--pt-line)}
.pgtabs{display:flex;align-items:flex-start;flex:none;height:var(--sbh);padding-left:10px}
.pgtabs button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:0;height:calc(var(--sbh) - 2px);margin:0 -4px;padding:0 24px;font-family:var(--mono);font-size:11px;font-weight:500;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);white-space:nowrap;background:none;border-radius:0;isolation:isolate}
/* the tab body is a trapezoid (slanted sides, wide at the top where it hangs from the view); the divider is a slanted hairline */
.pgtabs button::before{content:"";position:absolute;inset:0;z-index:-1;background:var(--pt-off);clip-path:polygon(0 0,100% 0,calc(100% - 11px) 100%,11px 100%)}
.pgtabs button::after{content:"";position:absolute;top:0;bottom:0;right:2px;width:1px;background:var(--pt-line);transform:skewX(-22deg);transform-origin:50% 50%}
.pgtabs button:first-child{margin-left:0}
.pgtabs button:first-child::before{content:"";}
.pgtabs button:hover{color:var(--ink)}
.pgtabs button:hover::before{filter:brightness(1.18)}
.pgtabs button[aria-selected=true]{z-index:1;color:var(--ink);font-weight:800}
.pgtabs button[aria-selected=true]::before{background:var(--pt-sel);height:calc(100% + 1px)}
.pgtabs button:focus-visible{outline:2px solid var(--acc);outline-offset:-3px}
.pgtabs .pt-l{overflow:hidden;text-overflow:ellipsis}
.pt-b{display:inline-flex;align-items:center;justify-content:center;min-width:14px;height:14px;padding:0 3px;border-radius:999px;background:var(--acc);color:var(--bg,#0b1215);font-size:9px;letter-spacing:0;line-height:1}
.pt-b[hidden]{display:none}
.pt-b[data-s=run]{background:none;color:var(--acc);animation:ptpulse 1.1s ease-in-out infinite}
@keyframes ptpulse{50%{opacity:.3}}
@media(prefers-reduced-motion:reduce){.pt-b[data-s=run]{animation:none}}
body.kbd #botstrip{display:none}
@media(pointer:coarse){.pgtabs button{height:var(--sbh);font-size:12px;padding:0 22px}body #statusbar .sbi,body #statusbar .itog{min-width:44px;justify-content:center}}
/* status bar: universal controls, icon + short label, pressed = accent */
#statusbar{margin-left:auto;display:flex;align-items:center;min-width:0;height:var(--sbh)}
#sbitems{display:flex;align-items:center;height:100%;padding-right:6px}
#statusbar .sbi,#statusbar .itog{margin:0;position:relative;display:inline-flex;flex-direction:row;align-items:center;gap:5px;width:auto;min-width:0;height:100%;padding:0 8px;border:0;border-radius:0;background:none;box-shadow:none;transform:none;color:var(--dim);font-family:var(--mono);font-size:10px;font-weight:600;letter-spacing:.08em;line-height:1;cursor:pointer}
#statusbar .sbi[data-sb]::after,#statusbar .itog[data-sb]::after{content:attr(data-sb)}
#statusbar .sbi:hover,#statusbar .itog:hover{color:var(--ink);background:var(--glass2)}
#statusbar .itog.on,#statusbar .itog[aria-checked=true],#statusbar .sbi[aria-pressed=true]{color:var(--acc);background:color-mix(in srgb,var(--acc) 14%,transparent);box-shadow:inset 0 -2px 0 var(--acc)}
#statusbar .sbi:focus-visible,#statusbar .itog:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
#statusbar .sbi .cnt{font-size:9px}
#statusbar .kchip{gap:5px}#statusbar #kname{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:inherit}
.sbsep{width:1px;height:14px;margin:0 4px;background:var(--pt-line)}
.sbread{padding:0 6px;font-family:var(--mono);font-size:10px;letter-spacing:.06em;color:var(--ink);text-transform:uppercase;white-space:nowrap}
#statusbar #sb-more{display:none}
#statusbar .rwrap{position:relative;display:inline-flex;align-self:stretch;align-items:stretch}
#statusbar .secctl{position:absolute;right:0;left:auto;top:auto;bottom:calc(100% + 8px);transform:none;z-index:12}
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
@media(pointer:coarse){#unitpop .seg .ib,#unitpop .step .ib{min-height:44px;min-width:44px}}
/* navigation bar: navigation tools only, right edge, centred */
#rail{right:calc(12px + var(--sar));top:50%;transform:translateY(-50%);width:52px;padding:6px;gap:2px;border-radius:16px;max-height:none;overflow:visible}
#rail .rbtn{width:40px;min-width:40px;height:40px;min-height:40px;padding:0;border-radius:10px;flex-direction:row;color:var(--dim)}
#rail .rbtn[aria-pressed=true]{color:var(--acc);background:var(--glass2);box-shadow:0 0 0 1px color-mix(in srgb,var(--acc) 40%,transparent)}
@media(pointer:coarse){#rail .rbtn{width:44px;min-width:44px;height:44px;min-height:44px}#rail{width:56px}}
#kstate{right:calc(74px + var(--sar))}
/* view toolkit: where the UCS icon would be */
#viewkit{position:fixed;z-index:5;left:calc(16px + var(--sal));bottom:calc(var(--tabs-h) + 10px);display:flex;flex-direction:column;align-items:flex-start;gap:2px;pointer-events:none}
#viewkit>*{pointer-events:auto}
#vk-cv{width:92px;height:92px;touch-action:manipulation}
.vk-row{display:flex;gap:4px}
.vk-row .sbi{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 8px;border-radius:13px;background:var(--glass);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);font-family:var(--mono);font-size:10px;font-weight:600;letter-spacing:.08em;color:var(--dim)}
.vk-row .sbi[data-sb]::after{content:attr(data-sb)}
.vk-row .sbi:hover{color:var(--ink)}
.vk-row .sbi[aria-pressed=true]{color:var(--acc)}
@media(pointer:coarse){.vk-row .sbi{height:44px;min-width:44px;border-radius:22px}}
/* everything at the bottom stacks above the strip (--tabs-h is measured from it) */
#bottom{bottom:calc(var(--tabs-h) + 12px)}
body.kbd #bottom{bottom:calc(var(--kb) + 6px)}
@media(min-width:900px){
 #left{max-height:calc(100vh - 290px - var(--tabs-h) + 16px)}
 #inspsec{max-height:calc(100vh - 290px - var(--tabs-h) + 16px)}
 body[data-page=analysis] #left,body[data-page=loops] #left{width:clamp(320px,calc(100vw - 324px - 96px),700px);max-height:calc(100vh - 80px - var(--tabs-h) - var(--sat))}
 body[data-page=analysis] #bottom,body[data-page=loops] #bottom{opacity:.0;pointer-events:none}
 body[data-page=analysis] #viewkit,body[data-page=loops] #viewkit{display:none}
}
@media(max-width:899px){
 header{z-index:12}
 #botstrip{--sbh:44px}
 .pgtabs{flex:1 1 auto;min-width:0;padding-left:0}
 .pgtabs button{flex:1 1 0;padding:0 4px;margin:0;font-size:11px;letter-spacing:.06em}
 #statusbar{flex:none;margin-left:0}
 #statusbar #sb-more,#statusbar #layers-btn{display:inline-flex;width:48px;justify-content:center;padding:0}
 #statusbar #layers-btn::after{display:none}
 #statusbar #layers-btn{order:-1}
 #sbitems{display:none}
 #sbitems.open{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;position:fixed;right:calc(8px + var(--sar));bottom:calc(var(--tabs-h) + 8px);width:min(340px,calc(100vw - 16px));height:auto;padding:8px;border-radius:18px;background:var(--glass);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 8px 30px rgba(0,0,0,.4);z-index:13}
 #sbitems.open .sbi,#sbitems.open .itog{flex-direction:column;justify-content:center;gap:4px;height:56px;min-height:44px;padding:4px 2px;border-radius:12px;background:var(--glass2)}
 #sbitems.open .sbsep{display:none}
 #sbitems.open .sbread{grid-column:span 1;align-self:center;text-align:center}
 #sbitems.open .rwrap{display:contents}
 #bottom{bottom:calc(var(--tabs-h) + 6px)}
 #moremenu{bottom:calc(var(--tabs-h) + 6px)}
 #expm{bottom:calc(var(--tabs-h) + 12px)}
 #rail{top:calc(var(--sat) + 72px);transform:none;width:52px;padding:4px;right:calc(6px + var(--sar))}
 #viewkit{bottom:calc(var(--vh) - var(--bot-top) + 6px)}
 #vk-cv{width:72px;height:72px}
 body[data-page=analysis] #left.show,body[data-page=loops] #left.show{top:calc(60px + var(--sat));bottom:var(--tabs-h);max-height:none;border-radius:20px 20px 0 0;z-index:10}
 body[data-page=analysis] #left.show::before,body[data-page=loops] #left.show::before{display:none}
 body.kbd[data-page=analysis] #left.show,body.kbd[data-page=loops] #left.show{bottom:var(--kb)}
 body:has(#left.show) #viewkit,body:has(#inspsec.show) #viewkit{display:none}
}
@media(max-width:899px),(max-height:520px){#rail{max-height:max(120px,calc(var(--bot-top) - var(--sat) - 72px));overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}#rail::-webkit-scrollbar{display:none}}
@media(pointer:coarse){#p-analyze summary,#p-analyze button.g,#p-analyze .chip{min-height:44px}}
@media(max-width:899px) and (max-height:520px){
 .sec.show{left:calc(8px + var(--sal));width:min(420px,60vw);bottom:var(--tabs-h);top:calc(60px + var(--sat))}
 body[data-page=analysis] #left.show,body[data-page=loops] #left.show{left:calc(8px + var(--sal));right:calc(8px + var(--sar));width:auto;top:calc(60px + var(--sat));bottom:var(--tabs-h)}
 #bottom{left:calc(8px + var(--sal));right:calc(62px + var(--sar));bottom:calc(var(--tabs-h) + 6px)}
 #moremenu{left:calc(8px + var(--sal));right:auto;bottom:calc(var(--tabs-h) + 6px)}
}
`;

export function mountPageTabs({ S, $, blip, showSheet, getAnalyze }) {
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
