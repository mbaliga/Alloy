// Round two of "easy to reach, simple to understand": the parts of it that are about how panels share the screen and how big a target is.
//  - one panel at a time: the prompt panel, the phone sheet, the reply card and the colour legend never pile on the model or on each other;
//  - the 44 px rule for the chips, the clear-focus button, Run and the tip button (the glyph stays small, the hit area grows);
//  - a toast ("Saved <name>") for work that otherwise says nothing, and an opaque menu so the Export list is readable over the Inspector;
//  - the Layers panel's assembly rows in plain words with full names (the words are in labels.js);
//  - every icon button has a name for a screen reader.
// Styles live here so index.src.html and ux-style.js stay small; main.js calls mountUx2() once at boot.
export const UX2_CSS = `
/* ───── one panel at a time: the legend and the card give way while the prompt panel is open or a part is being picked ───── */
body.pbopen #legend,body.focuspick #legend,body.pbopen #stats{display:none!important}
body.pbopen #reply.rc .rc-acts,body.pbopen #reply.rc .rc-det,body.pbopen #reply.rc .rc-body{display:none}
body.pbopen #reply.rc{max-height:56px}
body.pbopen #reply.rc .txt>span{-webkit-line-clamp:1}
@media(max-width:899px){body.pbopen #stats{display:none}}
/* a tablet keeps the left panel open: the bottom stack (card, prompt, tools) sits in the space to its right, never over it */
@media(pointer:coarse) and (min-width:900px){#bottom:not(#_){left:388px;right:calc(var(--edge,16px) + var(--rcol-reserve,144px) + var(--sar,0px));transform:none;width:auto}}
/* ───── the 44 px rule (touch): the glyph of a tip stays 15 px, its hit area does not ───── */
@media(pointer:coarse){
 .pact:not(#_){min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center}
 #pf-clear:not(#_){min-width:44px;min-height:44px}
 #an-run:not(#_),#an-cancel:not(#_){min-width:64px;min-height:44px}
 button.i:not(#_){width:44px;min-width:44px;height:44px;min-height:44px;flex:none}
 .an-more>summary,.an-numbers>summary{min-height:44px}
 .lnk:not(#_){min-width:44px;padding:0 6px}
}
/* ───── menus: opaque enough to read over the inspector ───── */
.pop{background:var(--pop-bg,rgba(var(--pal-glass-base-rgb),.96))!important;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);z-index:40}
body.light .pop{--pop-bg:rgba(var(--pal-pop-light-rgb),.97)}
/* ───── toast: in the band under the header, never over the tool row, the prompt or the start card (r19 dry1) ───── */
#toast{position:fixed;z-index:50;left:50%;transform:translateX(-50%);top:calc(var(--top,64px) + var(--sat,0px));bottom:auto;max-width:min(440px,calc(100vw - 32px));padding:10px 16px;border-radius:var(--bar-r);font-size:var(--t-4);color:var(--ink);background:var(--pop-bg,rgba(var(--pal-glass-base-rgb),.96));box-shadow:0 4px 18px rgba(0,0,0,.35);pointer-events:none;overflow-wrap:anywhere}
body.light #toast{--pop-bg:rgba(var(--pal-pop-light-rgb),.97)}
#toast[hidden]{display:none}
/* ───── Analyze: the sentence and what to do about it first, the settings behind one disclosure ───── */
.an-more{margin-top:12px}
.an-more>summary{cursor:pointer;font-family:var(--mono);font-size:var(--t-2);letter-spacing:.1em;text-transform:uppercase;color:var(--dim);display:flex;align-items:center;min-height:36px}
.an-more[open]>summary{color:var(--acc)}
#an-improve{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0 10px}
#an-improve .tag{display:none}
/* ───── Layers: assembly rows in plain words, names in full, nothing cut off ───── */
#p-layers .row.grp .nm:not(#_){white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;line-height:1.2}
#p-layers .row.grp{height:auto;min-height:36px;padding-top:4px;padding-bottom:4px}
#p-layers .asmhd{flex-wrap:wrap}
#p-layers .asmname{white-space:normal;overflow-wrap:anywhere;flex:1 1 60%;min-width:0;overflow:visible;text-overflow:clip}
#p-layers .row{flex-shrink:0} /* rows sit in a flex column: a wrapped row (long part name, flags) must keep its height, not shrink onto the next row */
#p-layers .row.asmrow{flex-wrap:wrap;row-gap:2px}
#p-layers .row.asmrow .nm:not(#_){flex:1 1 calc(100% - 30px);max-width:none;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere}
#p-layers .row.asmrow select{flex:1 1 130px;min-width:0;max-width:100%}
#p-layers .row.asmrow .dims{margin-left:26px}
#p-layers .row:not(.grp):not(.feat):not(.asmrow){flex-wrap:wrap;row-gap:2px}
#p-layers .row:not(.grp):not(.feat):not(.asmrow) .nm:not(#_){flex:1 1 40%;max-width:none;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere}
#p-layers .row:not(.grp):not(.feat):not(.asmrow) .tag.ref:not(#_){order:10;flex:1 1 100%;text-align:left;padding-left:26px;font-size:var(--t-1);white-space:normal}
#p-layers .dgrid label{white-space:normal;line-height:1.25}
#p-layers .asmctl .chip{white-space:normal;text-align:center}
#p-layers .legend.asmlegend{flex-wrap:wrap;row-gap:4px}
`;

export function mountUx2({ S, $, h, store, closeSheet }) {
  if (!document.getElementById('ux2-style')) { const s = document.createElement('style'); s.id = 'ux2-style'; s.textContent = UX2_CSS; document.head.append(s); }
  const mobile = () => matchMedia('(max-width:899px)').matches;

  // one panel at a time
  const pb = $('#promptbar'), left = $('#left');
  const syncPb = () => {
    const open = !!(pb && pb.classList.contains('open')); document.body.classList.toggle('pbopen', open);
    if (open && mobile() && left && left.classList.contains('show')) closeSheet && closeSheet(); // the prompt panel is the person's choice: the sheet steps aside
  };
  if (pb) new MutationObserver(syncPb).observe(pb, { attributes: true, attributeFilter: ['class'] });
  if (left) new MutationObserver(() => { if (mobile() && left.classList.contains('show') && pb && pb.classList.contains('open')) { const c = $('#pclose'); if (c) c.click(); } }).observe(left, { attributes: true, attributeFilter: ['class'] });
  syncPb();

  // toast
  const el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite', hidden: true }); document.body.append(el);
  let tt = 0;
  function toast(text, ms = 4200) { el.textContent = text; el.hidden = false; clearTimeout(tt); tt = setTimeout(() => { el.hidden = true; }, ms); }

  // every icon-only button has a name
  const nameOf = (b) => b.getAttribute('aria-label') || b.title || b.dataset.tip || b.dataset.lbl || '';
  function nameIcons() {
    for (const b of document.querySelectorAll('button:not([aria-label]),[role=button]:not([aria-label])')) {
      if ((b.textContent || '').trim()) continue;
      const n = nameOf(b) || (b.id ? b.id.replace(/[-_]+/g, ' ') : ''); if (n) b.setAttribute('aria-label', n.replace(/\s*\([^)]*\)\s*$/, ''));
    }
  }
  let nt = 0; const later = () => { clearTimeout(nt); nt = setTimeout(nameIcons, 400); };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true }); later();
  return { toast, syncPb, nameIcons };
}
