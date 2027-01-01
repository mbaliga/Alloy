// A small menu under a button: opened by a press, worked by pointer or keyboard, closed by Escape, by Tab or by a press beside it. The focus goes back to
// where it came from, so nobody is left at the top of the page.
/** ui: { h, page: the element menus go in, size(): [width, height] of the window, edge(): how far it keeps from the sides }. Returns { open(at, items, from), close(back), shown }. items: [[text, small text, run]], with null for a space between groups and a word for a group with a name; from: the control it belongs to, or a function that finds it again. */
export function createMenu({ h, page, size, edge = () => 8 }) {
  let box = null, from = null; const back = () => { const e = typeof from === 'function' ? from() : from; e?.focus?.(); };
  function close(home = true) { if (!box) return false; const b = box; box = null; b.remove(); if (home) back(); return true; }
  function open(at, items, owner = at) {
    close(false); from = owner; const all = [], row = ([text, small, run]) => { const b = h('button', { type: 'button', role: 'menuitem', on: { click: () => { close(); run(); } } }, text, small ? h('span', { text: small }) : null); all.push(b); return b; }, kids = items.filter((x) => x !== false).map((x) => (typeof x === 'string' ? h('div', { className: 'mono', role: 'presentation', text: x }) : x ? row(x) : h('div', { className: 'gap', role: 'separator' })));
    box = h('div', { className: 'glass menu', role: 'menu', on: { keydown: (e) => {
      const i = all.indexOf(e.target), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key]; if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); } else if (to != null) { e.preventDefault(); all.at(to % all.length).focus(); } else if (e.key !== 'Enter' && e.key !== ' ') return; e.stopPropagation();
    } } }, ...kids); page.append(box);
    const r = at.getBoundingClientRect(), [W, H] = size(), e = edge(); box.style.left = Math.max(e, Math.min(r.left, W - box.offsetWidth - e)) + 'px'; box.style.top = Math.max(8, Math.min(r.bottom + 6, H - box.offsetHeight - 8)) + 'px'; all[0]?.focus();
  }
  return { open, close, get shown() { return !!box; }, outside: (t) => { if (box && !box.contains(t)) close(false); } };
}
