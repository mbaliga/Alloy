// The one line that says, once and in plain sight, that no AI key is set: the app then reads words with simple rules on this device.
// It sits above the reply card (never only in "details"), has a button to Settings, and goes away when a key is set or when dismissed.
const TEXT = 'No AI key: working offline with simple rules. Add one in Settings.';

export function mountNoKeyLine({ S, $, h, noModel, openSettings }) {
  const bottom = $('#bottom'); if (!bottom) return { refresh() {}, dismiss() {} };
  let dismissed = false;
  const el = h('div', { id: 'nokey', class: 'glass', role: 'note', hidden: true },
    h('span', { class: 'nk-i', 'aria-hidden': 'true' }, 'i'), h('span', { class: 'nk-t', title: TEXT }, TEXT),
    h('button', { type: 'button', class: 'nk-b', id: 'nokey-set', onclick: () => openSettings() }, 'Settings'),
    h('button', { type: 'button', class: 'nk-x', id: 'nokey-x', 'aria-label': 'Dismiss this note', onclick: () => { dismissed = true; refresh(); } }, '×'));
  const reply = $('#reply'); if (reply) reply.after(el); else bottom.append(el); // below the reply in the DOM: a visible reply hides it (one row at a time), src/hint-row.js
  const st = document.createElement('style'); st.textContent = `
#nokey{background:var(--pop-bg,rgba(13,18,21,.94))!important;display:flex;align-items:center;gap:var(--gap,8px);padding:var(--bar-pad,4px);box-sizing:border-box;min-height:var(--bar-h,48px);border-radius:var(--bar-r,20px);font-size:12px;line-height:1.35;color:var(--dim)}
#nokey .nk-i{flex:none;display:grid;place-items:center;width:var(--ctl,40px);height:var(--ctl,40px);font:600 13px/1 var(--mono);color:var(--acc)}
body.light #nokey{--pop-bg:rgba(250,252,253,.97)}
#nokey[hidden]{display:none}
#reply:not([hidden])~#nokey,body.focuspick #nokey,body.hasfocus #nokey,body.pbopen #nokey,body.focuspick #selbar,#bottom:has(#selbar:not([hidden])) #nokey{display:none}
/* one slim row above the bar: a single line, the words end in an ellipsis */
html body #bottom>#nokey{min-height:0;height:var(--hint-h,40px);padding:0 var(--bar-pad,4px);gap:6px}
html body #nokey .nk-i{width:var(--hint-h,40px);height:var(--hint-h,40px)}
#nokey.inrow .nk-i{display:none}
#nokey .nk-t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#nokey .nk-x{flex:none}
#nokey .nk-b{flex:none}
/* inside the hint row it is a chip: no box of its own, the words capped, and it scrolls with the starter chips */
#nokey.inrow{background:none!important;box-shadow:none!important;border:0;padding:0;height:var(--hint-h,40px);min-height:0;flex:none;gap:2px;border-radius:999px}
#nokey.inrow .nk-t{flex:none;max-width:min(24vw,150px)}#nokey.inrow .nk-x{display:none}
#nokey.inrow button{min-height:var(--hint-h,40px);min-width:var(--hint-h,40px);padding:0 10px}
#nokey button{min-height:var(--hint-h,40px);min-width:var(--hint-h,40px);font-family:var(--mono);font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--acc);border-radius:999px;padding:0 12px}
#nokey .nk-x{color:var(--faint);font-size:18px;padding:0}
`; document.head.append(st);
  function refresh() { el.hidden = dismissed || !noModel(); }
  refresh();
  return { refresh, dismiss() { dismissed = true; refresh(); }, el };
}
