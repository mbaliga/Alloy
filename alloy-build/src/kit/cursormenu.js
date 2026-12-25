// A menu where the pointer is: right-click, press and hold, or a button. Rows of pictures for choosing a look, then actions with their keys.
// It shows only what it is given. Arrow keys, Enter and Esc work in it. Imports nothing.
//
//   openMenu({ x, y, title, groups: [{ label, looks: [{ id, label, html, on, run, peek }] } | { label, items: [{ id, label, html, key, note, off, danger, on, run, more }] }], unpeek })
//   peek() shows a look on the thing before it is chosen, unpeek() takes that back. `more` is a list of groups that opens in place.
let open = null;
export const closeMenu = (why) => open?.close(why);
export const menuOpen = () => !!open;

export function openMenu({ x, y, title, groups, unpeek, blip = () => {}, onClose, root = document.body, touch = false }) {
  closeMenu(); const before = document.activeElement, el = Object.assign(document.createElement('div'), { className: 'cmenu glass' }), mk = (t, c, text) => { const e = document.createElement(t); if (c) e.className = c; if (text) e.textContent = text; return e; }; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', title || 'Actions'); let peeking = false; const calm = () => { if (peeking) { peeking = false; unpeek?.(); } };
  const close = (why) => { if (open !== me) return; open = null; removeEventListener('pointerdown', away, true); el.remove(); if (why !== 'ran') calm(); if (before?.isConnected && before !== document.body) before.focus({ preventScroll: true }); onClose?.(); }, run = (it) => { peeking = false; close('ran'); blip(700); it.run(); };
  function draw(list, back) {
    el.replaceChildren(); if (back) { const b = mk('button', 'back', back.label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.addEventListener('click', () => { blip(480); back.go(); }); el.append(b); } else if (title) el.append(mk('div', 'cmenu-title', title));
    for (const g of list.filter((q) => (q.looks || q.items).length)) {
      const s = mk('div', 'cmenu-group'); if (g.label) s.append(mk('div', 'mono', g.label)); el.append(s);
      if (g.looks) { const r = mk('div', 'looks'); for (const it of g.looks) { const b = mk('button', it.on ? 'on' : ''); b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', !!it.on); b.innerHTML = it.html; b.append(mk('span', '', it.label)); b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && it.peek) { peeking = true; it.peek(); } }); b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') calm(); }); b.addEventListener('focus', () => { if (el.contains(before) || el.dataset.keys) { peeking = true; it.peek?.(); } }); b.addEventListener('click', () => run(it)); r.append(b); } s.append(r); }
      else for (const it of g.items) { const b = mk('button', it.danger ? 'danger' : ''); b.type = 'button'; b.setAttribute('role', it.on == null ? 'menuitem' : 'menuitemcheckbox'); if (it.on != null) b.setAttribute('aria-checked', !!it.on); b.disabled = !!it.off; b.dataset.do = it.id || ''; b.innerHTML = it.html || '<i></i>'; b.append(mk('span', 'cmenu-l', it.label)); if (it.note) b.append(mk('span', 'cmenu-n', it.note)); if (it.key) b.append(mk('kbd', '', it.key)); if (it.on != null) b.append(mk('span', 'tick', it.on ? 'on' : 'off')); if (it.more) b.append(mk('span', 'cmenu-n', '›')); b.addEventListener('click', () => { if (it.more) { blip(620); draw(it.more(), { label: it.label, go: () => draw(list, back) }); } else run(it); }); s.append(b); }
    } sit();
  }
  const sit = () => { const w = el.offsetWidth || 240, h = el.offsetHeight || 300, gap = touch ? 26 : 2; el.style.left = Math.max(8, x + gap + w > innerWidth - 8 ? Math.max(8, x - w - gap) : x + gap) + 'px'; el.style.top = Math.max(8, Math.min(y - (touch ? 40 : 4), innerHeight - h - 8)) + 'px'; };
  const away = (e) => { if (!el.contains(e.target)) { close(); e.stopPropagation(); e.preventDefault(); } }; addEventListener('pointerdown', away, true); el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('keydown', (e) => { e.stopPropagation(); el.dataset.keys = '1'; const l = [...el.querySelectorAll('button:not(:disabled)')], i = l.indexOf(document.activeElement); if (e.key === 'Escape') { e.preventDefault(); close(); } if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); const d = /Down|Right/.test(e.key) ? 1 : -1; l[(i + d + l.length) % l.length]?.focus(); } });
  const me = (open = { close, el }); root.append(el); draw(groups); el.tabIndex = -1; el.focus({ preventScroll: true }); return me;
}
