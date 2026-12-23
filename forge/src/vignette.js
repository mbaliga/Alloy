// Vignette edges: the viewport fades to the page colour at its borders and the controls on the periphery (layout bar, navigation bar,
// the offline note) sit straight on that fade, without boxes. Content cards (left panel, Inspector, reply, prompt, legend, dialogs) keep their glass.
// On by default; Settings > "Vignette edges" switches back to the boxes. Stored on the device as af.edge = vignette | boxes.
export const VIGNETTE_CSS = `
body{--vg:var(--vignette-rgb);--vg-sh:0,0,0}
body.light{--vg:var(--vignette-rgb);--vg-sh:255,255,255}
body.vignette #vig{background:
 linear-gradient(to bottom,rgba(var(--vg),.88) 0,rgba(var(--vg),.62) 64px,rgba(var(--vg),.24) 140px,transparent 220px),
 linear-gradient(to top,rgba(var(--vg),.92) 0,rgba(var(--vg),.7) 90px,rgba(var(--vg),.3) 190px,transparent 290px),
 linear-gradient(to left,rgba(var(--vg),.9) 0,rgba(var(--vg),.66) 70px,rgba(var(--vg),.28) 160px,transparent 250px),
 linear-gradient(to right,rgba(var(--vg),.7) 0,rgba(var(--vg),.4) 50px,transparent 150px),
 radial-gradient(ellipse at 50% 46%,transparent 40%,rgba(var(--vg),.62) 100%)}
body.vignette #rail .rbtn,body.vignette #botstrip .sbi,body.vignette header .ib{color:var(--ink)}
body.vignette #stats,body.vignette #viewkit{color:var(--ink)}
body.vignette #botstrip,body.vignette #rcol #rail,body.vignette #offtoast,body.vignette header .hgrp{background:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;box-shadow:none!important;border-color:transparent!important}
body.vignette #offtoast{text-shadow:0 1px 6px rgba(var(--vg-sh),.7)}
body.vignette #botstrip .sbi,body.vignette #rail .rbtn,body.vignette header .ib,body.vignette #viewkit,body.vignette #stats{filter:drop-shadow(0 1px 3px rgba(var(--vg-sh),.55))}
body.vignette #botstrip #ptabs button:not([aria-selected=true]){box-shadow:none}
body.vignette #lptip{backdrop-filter:blur(16px)}

body.notriad #viewkit{display:none!important}
/* Placement (all modes): the navigation bar (orbit / pan / zoom / centre) sits on the right edge, vertically centred; the axes triad stays at the bottom with the stats */
html body #rcol #rail{position:fixed;top:50%;right:calc(var(--edge) + var(--sar));bottom:auto;transform:translateY(-50%);z-index:5}
html body:not(.vignette) #rcol #rail{box-shadow:0 6px 24px rgba(0,0,0,.18)}
/* the first-run offline note is centred under the header, clear of the Inspector */
html body #offtoast{top:calc(var(--top,64px) + var(--sat,0px));right:auto;left:50%;transform:translateX(-50%);max-width:min(460px,calc(100vw - 2 * var(--edge,16px)))}
@media(max-width:899px){html body #offtoast{top:calc(var(--hdr-b,60px) + 8px);left:var(--edge,10px);right:calc(var(--edge,10px) + var(--rcol-w,60px) + 8px);transform:none;max-width:none}html body #rcol #rail{top:calc(var(--hdr-b,60px) + 16px);transform:none}} /* a phone's free band is short: the bar starts under the header, the triad stays above the prompt */
@media(max-height:520px){html body #rcol #rail{top:50%;transform:translateY(-50%)}}
@media(max-width:899px){body.vignette #vig{background:
 linear-gradient(to bottom,rgba(var(--vg),.88) 0,rgba(var(--vg),.6) 56px,rgba(var(--vg),.22) 120px,transparent 190px),
 linear-gradient(to top,rgba(var(--vg),.92) 0,rgba(var(--vg),.68) 80px,rgba(var(--vg),.28) 170px,transparent 250px),
 linear-gradient(to left,rgba(var(--vg),.9) 0,rgba(var(--vg),.62) 64px,rgba(var(--vg),.24) 130px,transparent 200px),
 linear-gradient(to right,rgba(var(--vg),.55) 0,rgba(var(--vg),.28) 40px,transparent 110px),
 radial-gradient(ellipse at 50% 46%,transparent 45%,rgba(var(--vg),.55) 100%)}}
`;
export function mountVignette() {
  if (typeof document === 'undefined' || document.getElementById('vignette-style')) return;
  const s = document.createElement('style'); s.id = 'vignette-style'; s.textContent = VIGNETTE_CSS; document.head.append(s);
}
