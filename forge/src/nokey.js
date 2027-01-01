// The one line that says, once and in plain sight, that no AI key is set: the app then reads words with simple rules on this device.
// It sits above the reply card (never only in "details"), has a button to Settings, and goes away when a key is set or when dismissed.
// A narrow row shows the first words whole ("No AI key"), never a cut sentence; a tap shows the rest.
const LEAD = 'No AI key', REST = ': working offline with simple rules.', HOW = ' Add one in Settings.', TEXT = LEAD + REST + HOW;

export function mountNoKeyLine({ S, $, h, noModel, openSettings }) {
  const bottom = $('#bottom'); if (!bottom) return { refresh() {}, dismiss() {} };
  let dismissed = false;
  const el = h('div', { id: 'nokey', class: 'glass', role: 'note', hidden: true },
    h('span', { class: 'nk-i', 'aria-hidden': 'true' }, 'i'), h('span', { class: 'nk-t', title: TEXT, role: 'button', tabindex: '0', 'aria-expanded': 'false', 'aria-label': TEXT, onclick: () => expand(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); expand(); } } }, LEAD, h('span', { class: 'rest' }, REST, h('span', { class: 'how' }, HOW))),
    h('button', { type: 'button', class: 'nk-b', id: 'nokey-set', onclick: () => openSettings() }, 'Settings'),
    h('button', { type: 'button', class: 'nk-x', id: 'nokey-x', 'aria-label': 'Dismiss this note', onclick: () => { dismissed = true; refresh(); } }, '×'));
  // a tap on the words shows the whole line (a hover tooltip is no use on a phone): it wraps over as many lines as it needs (the hint row, if it holds the line, folds away first)
  function expand(on) { const t = el.querySelector('.nk-t'), o = on == null ? !el.classList.contains('xp') : !!on; if (o) document.dispatchEvent(new CustomEvent('nokey-expand')); el.classList.toggle('xp', o); t.setAttribute('aria-expanded', String(o)); }
  const reply = $('#reply'); if (reply) reply.after(el); else bottom.append(el); // below the reply in the DOM: a visible reply hides it (one row at a time), src/hint-row.js
  const st = document.createElement('style'); st.textContent = `
#nokey{background:var(--pop-bg,rgba(var(--pal-glass-base-rgb),.94))!important;display:flex;align-items:center;gap:var(--gap,8px);padding:var(--bar-pad,4px);box-sizing:border-box;min-height:var(--bar-h,48px);border-radius:var(--bar-r,20px);font-size:var(--t-3);line-height:1.35;color:var(--dim)}
#nokey .nk-i{flex:none;display:grid;place-items:center;width:var(--ctl,40px);height:var(--ctl,40px);font:600 var(--t-4)/1 var(--mono);color:var(--acc)}
body.light #nokey{--pop-bg:rgba(var(--pal-pop-light-rgb),.97)}
#nokey[hidden]{display:none}
#reply:not([hidden])~#nokey,body.focuspick #nokey,body.hasfocus #nokey,body.pbopen #nokey,body.focuspick #selbar,#bottom:has(#selbar:not([hidden])) #nokey{display:none}
/* one slim row above the bar: a single line, the words end in an ellipsis */
html body #bottom>#nokey{min-height:0;height:var(--hint-h,40px);padding:0 var(--bar-pad,4px);gap:6px}
html body #nokey .nk-i{width:var(--hint-h,40px);height:var(--hint-h,40px)}
#nokey.inrow .nk-i{display:none}
#nokey .nk-t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;padding-block:14px;margin-block:-14px} /* a 44 px touch target without a taller row */
#nokey.inrow:not(.xp) .rest{display:none}@media(max-width:899px){#nokey:not(.xp) .rest{display:none}}
#startcard #nokey:not(.xp) .how{display:none} /* the Settings button beside it says it */
#nokey.xp .nk-t{white-space:normal;overflow:visible;text-overflow:clip}
html body #bottom>#nokey.xp:not(.inrow){height:auto;min-height:var(--hint-h,40px);padding-top:4px;padding-bottom:4px}
#nokey .nk-x{flex:none}
#nokey .nk-b{flex:none}
/* inside the hint row it is a chip: no box of its own, the words capped, and it scrolls with the starter chips */
#nokey.inrow{background:none!important;box-shadow:none!important;border:0;padding:0;height:var(--hint-h,40px);min-height:0;flex:none;gap:2px;border-radius:999px}
#nokey.inrow .nk-t{flex:none;max-width:min(24vw,150px)}#nokey.inrow .nk-x{display:none}
#nokey.inrow button{min-height:var(--hint-h,40px);min-width:var(--hint-h,40px);padding:0 10px}
#nokey button{min-height:var(--hint-h,40px);min-width:var(--hint-h,40px);font-size:var(--t-3);color:var(--acc);border-radius:999px;padding:0 12px}
#nokey .nk-x{color:var(--quiet);font-size:var(--t-6);padding:0}
`; document.head.append(st);
  function refresh() { el.hidden = dismissed || !noModel(); }
  refresh();
  return { refresh, dismiss() { dismissed = true; refresh(); }, el };
}
