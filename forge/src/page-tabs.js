// Page-level tabs: DESIGN, ANALYSIS, LOOPS, directly under the header. The page is the design (viewport, Layers/Params/Check, Inspector,
// prompt) or one of two work areas that get real room: a wide panel beside the viewport on a desktop, a full-screen sheet on a phone.
// Which tab is current is derived from the left panel's pane (S.pane), so every old way of opening Analyze or Loop (a chip, the header
// flask, the bottom bar) lands on the right tab. The choice is remembered in this browser only.
const KEY = 'forge.page';
export const PAGE_OF = { analyze: 'analysis', loop: 'loops' };
export const pageOf = (pane) => PAGE_OF[pane] || 'design';

export const PAGE_CSS = `
:root{--pth:52px}
.pgtabs{position:fixed;z-index:11;left:calc(16px + var(--sal));top:calc(64px + var(--sat));display:flex;gap:2px;padding:3px;border-radius:16px;max-width:calc(100vw - 32px - var(--sal) - var(--sar));overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior:contain}
.pgtabs::-webkit-scrollbar{display:none}
.pgtabs button{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:38px;min-width:96px;padding:0 16px;border-radius:13px;font-family:var(--mono);font-size:11px;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);white-space:nowrap}
.pgtabs button:hover{color:var(--ink)}
.pgtabs button[aria-selected=true]{color:var(--acc);background:var(--glass2);box-shadow:inset 0 -2px 0 var(--acc)}
.pgtabs button:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}
.pt-b{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:var(--acc);color:var(--bg,#0b1215);font-size:10px;letter-spacing:0;line-height:1}
.pt-b[hidden]{display:none}
.pt-b[data-s=run]{background:none;color:var(--acc);animation:ptpulse 1.1s ease-in-out infinite}
@keyframes ptpulse{50%{opacity:.3}}
@media(prefers-reduced-motion:reduce){.pt-b[data-s=run]{animation:none}}
@media(pointer:coarse){.pgtabs button{min-height:44px}.pgtabs{padding:2px}#p-analyze summary,#p-analyze button.g,#p-analyze .chip{min-height:44px}}
/* everything that sat 64 px from the top now starts below the strip */
@media(min-width:900px){
 #left{top:calc(64px + var(--pth) + var(--sat));max-height:calc(100vh - 290px - var(--pth))}
 #inspsec{top:calc(64px + var(--pth) + var(--sat));max-height:calc(100vh - 290px - var(--pth))}
 #pickbar{top:calc(54px + var(--pth) + var(--sat))}
 #stats{top:calc(64px + var(--pth) + var(--sat))}
 body[data-page=analysis] #left,body[data-page=loops] #left{width:clamp(320px,calc(100vw - 324px - 96px),700px);max-height:calc(100vh - 150px - var(--pth) - var(--sat))}
 body[data-page=analysis] #bottom,body[data-page=loops] #bottom{opacity:.0;pointer-events:none}
}
@media(max-width:899px){
 header{z-index:12} /* the header's menu stays reachable over a full-screen sheet */
 #rail{top:calc(var(--sat) + 64px + var(--pth));max-height:max(120px,calc(var(--bot-top) - var(--sat) - 72px - var(--pth)))}
 #stats{top:calc(64px + var(--pth) + var(--sat))}#pickbar{top:calc(64px + var(--pth) + var(--sat))}#probe{top:calc(100px + var(--pth) + var(--sat))}
 .pgtabs{left:calc(8px + var(--sal));right:calc(8px + var(--sar));max-width:none;justify-content:stretch;top:calc(60px + var(--sat))}
 .pgtabs button{flex:1 1 0;min-width:0;padding:0 8px;letter-spacing:.1em}
 .pgtabs button .pt-l{overflow:hidden;text-overflow:ellipsis}
 body[data-page=analysis] #left.show,body[data-page=loops] #left.show{top:calc(60px + var(--pth) + var(--sat));bottom:var(--tabs-h);max-height:none;border-radius:20px 20px 0 0;z-index:10}
 body[data-page=analysis] #left.show::before,body[data-page=loops] #left.show::before{display:none}
 body.kbd[data-page=analysis] #left.show,body.kbd[data-page=loops] #left.show{bottom:var(--kb)}
}
@media(max-width:899px) and (max-height:520px){
 body[data-page=analysis] #left.show,body[data-page=loops] #left.show{left:calc(64px + var(--sal));right:calc(8px + var(--sar));width:auto;top:calc(60px + var(--pth) + var(--sat));bottom:calc(8px + var(--sab))}
 .pgtabs{right:auto;width:min(420px,calc(100vw - 80px))}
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
    t.addEventListener('click', () => { if (t.dataset.page === 'design') { go('design'); blip(700); } });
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
