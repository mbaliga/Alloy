// Page-level tabs: DESIGN, ANALYSIS, LOOPS, as browser-style tabs docked to the bottom edge of the page. The page is the design (viewport, Layers/Params/Check, Inspector,
// prompt) or one of two work areas that get real room: a wide panel beside the viewport on a desktop, a full-screen sheet on a phone.
// Which tab is current is derived from the left panel's pane (S.pane), so every old way of opening Analyze or Loop (a chip, the header
// flask, the bottom bar) lands on the right tab. The choice is remembered in this browser only.
const KEY = 'forge.page';
export const PAGE_OF = { analyze: 'analysis', loop: 'loops' };
export const pageOf = (pane) => PAGE_OF[pane] || 'design';

export const PAGE_CSS = `
:root{--pth:0px;--pt-bar:rgba(7,11,13,.8);--pt-sel:rgba(36,48,55,.94);--pt-line:rgba(255,255,255,.14)}
body.light{--pt-bar:rgba(226,231,234,.86);--pt-sel:rgba(255,255,255,.97);--pt-line:rgba(0,0,0,.16)}
.phone-only{display:none!important}
/* the page's tab bar: docked to the bottom edge, each tab shaped like a browser tab (rounded top corners). The selected tab is raised
   and takes the colour of the surface above it; the others sit recessed in the bar with a thin separator between them. */
.pgtabs{position:fixed;z-index:11;left:0;right:0;bottom:0;top:auto;display:flex;align-items:flex-end;justify-content:center;gap:0;height:calc(50px + var(--sab));padding:6px calc(10px + var(--sar)) var(--sab) calc(10px + var(--sal));border-radius:0;background:var(--pt-bar);box-shadow:0 -1px 0 var(--pt-line);overflow:visible}
.pgtabs button{position:relative;flex:0 1 190px;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:0;height:44px;min-height:44px;padding:0 14px;border-radius:12px 12px 0 0;font-family:var(--mono);font-size:11px;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:var(--dim);white-space:nowrap;background:transparent}
.pgtabs button+button::before{content:"";position:absolute;left:-.5px;top:12px;bottom:12px;width:1px;background:var(--pt-line)}
.pgtabs button[aria-selected=true]::before,.pgtabs button[aria-selected=true]+button::before{display:none}
.pgtabs button:hover{color:var(--ink);background:var(--glass2)}
.pgtabs button[aria-selected=true]{height:50px;color:var(--acc);background:var(--pt-sel);box-shadow:inset 0 2px 0 var(--acc),inset 1px 0 0 var(--pt-line),inset -1px 0 0 var(--pt-line)}
.pgtabs button:focus-visible{outline:2px solid var(--acc);outline-offset:-3px}
.pgtabs .pt-l{overflow:hidden;text-overflow:ellipsis}
.pgtabs [data-ic]{display:inline-flex;flex:none}
.pt-chev{display:none!important;transition:transform .2s}
.pt-b{display:inline-flex;align-items:center;justify-content:center;min-width:16px;height:16px;padding:0 4px;border-radius:999px;background:var(--acc);color:var(--bg,#0b1215);font-size:10px;letter-spacing:0;line-height:1}
.pt-b[hidden]{display:none}
.pt-b[data-s=run]{background:none;color:var(--acc);animation:ptpulse 1.1s ease-in-out infinite}
@keyframes ptpulse{50%{opacity:.3}}
@media(prefers-reduced-motion:reduce){.pt-b[data-s=run]{animation:none}.pt-chev{transition:none}}
body.kbd .pgtabs{display:none}
@media(pointer:coarse){#p-analyze summary,#p-analyze button.g,#p-analyze .chip{min-height:44px}}
/* everything at the bottom stacks above the bar (--tabs-h is measured from it) */
#bottom{bottom:calc(var(--tabs-h) + 12px)}
body.kbd #bottom{bottom:calc(var(--kb) + 6px)}
@media(min-width:900px){
 #left{max-height:calc(100vh - 290px - var(--tabs-h) + 16px)}
 #inspsec{max-height:calc(100vh - 290px - var(--tabs-h) + 16px)}
 body[data-page=analysis] #left,body[data-page=loops] #left{width:clamp(320px,calc(100vw - 324px - 96px),700px);max-height:calc(100vh - 80px - var(--tabs-h) - var(--sat))}
 body[data-page=analysis] #bottom,body[data-page=loops] #bottom{opacity:.0;pointer-events:none}
}
@media(max-width:899px){
 header{z-index:12} /* the header's menu stays reachable over a full-screen sheet */
 .pgtabs{padding-left:calc(6px + var(--sal));padding-right:calc(6px + var(--sar))}
 .pgtabs button{flex:1 1 0;padding:0 6px;letter-spacing:.1em;gap:5px}
 .ptabs .phone-only,.ptabs.phone-only{display:flex!important}.ptabs button.phone-only{display:inline-flex!important}
 .ptabs.phone-only{display:flex!important}
 .pt-chev{display:inline-flex!important}
 #pt-design[aria-expanded=true] .pt-chev{transform:rotate(180deg)}
 #bottom{bottom:calc(var(--tabs-h) + 6px)}
 body.kbd #bottom{bottom:calc(var(--kb) + 6px)}
 #moremenu{bottom:calc(var(--tabs-h) + 6px)}
 #expm{bottom:calc(var(--tabs-h) + 12px)}
 body[data-page=analysis] #left.show,body[data-page=loops] #left.show{top:calc(60px + var(--sat));bottom:var(--tabs-h);max-height:none;border-radius:20px 20px 0 0;z-index:10}
 body[data-page=analysis] #left.show::before,body[data-page=loops] #left.show::before{display:none}
 body.kbd[data-page=analysis] #left.show,body.kbd[data-page=loops] #left.show{bottom:var(--kb)}
 #rail{max-height:max(120px,calc(var(--bot-top) - var(--sat) - 72px))}
}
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
