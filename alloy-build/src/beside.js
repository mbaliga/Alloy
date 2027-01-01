// What stands beside the thing on the canvas: the row of a picked part (its shapes, then what can be done with it), an offer after a step,
// the short row over a wall under the mouse, and the words at the pointer. Each keeps clear of the part, its handles and the bars.
import { icon } from './icons.js';
import { showKey } from './keys.js';
import { menuOpen } from './kit/cursormenu.js';

export function createBeside(app) {
  const { h, blip } = app, near = h('div', { id: 'near', className: 'glass', role: 'toolbar', 'aria-label': 'For what is picked', hidden: true }), over = h('div', { id: 'over', className: 'glass', hidden: true }), offer = h('div', { id: 'offer', className: 'glass', role: 'group', hidden: true }), tag = h('div', { id: 'tag', hidden: true }), mark = h('button', { id: 'mark', type: 'button', hidden: true, title: 'What can be done with this overlap', 'aria-label': 'Show the choices again', html: icon('join') }), sweep = h('div', { id: 'sweep', hidden: true }), root = document.body;
  root.append(sweep, mark, near, over, offer, tag); let C = null, O = null, box = null, timer = 0, hovered = null, peeking = false;
  const room = () => { const top = (document.querySelector('header')?.getBoundingClientRect().bottom || 60) + 8, bot = document.querySelector('#stack')?.getBoundingClientRect().top || innerHeight, side = document.querySelector('#side'), right = side && !side.hidden && innerWidth >= 900 ? side.getBoundingClientRect().left - 8 : innerWidth - 8; const strip = document.querySelector('#pages')?.getBoundingClientRect(), left = strip && strip.width < 100 && strip.height > strip.width ? strip.right + 8 : 8; /* a phone on its side has the pages there */ return { top, bot: Math.min(bot, innerHeight) - 8, left, right }; };
  /** Above the box, or below it, or at the edge that is free: never over it when there is room anywhere else. */
  function sit(el, b, gap = 30) { const w = el.offsetWidth, k = el.offsetHeight, R = room(), x = Math.max(R.left, Math.min(R.right - w, (b.x0 + b.x1) / 2 - w / 2)); let y = b.y0 - k - gap; if (y < R.top) y = b.y1 + gap; if (y + k > R.bot) y = b.y0 - R.top > R.bot - b.y1 ? R.top : R.bot - k; el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(Math.max(R.top, Math.min(R.bot - k, y))) + 'px'; }
  const calm = () => { if (peeking) { peeking = false; app.preview(null); app.live(); } }, B = (html, label, fn, more = {}) => h('button', { type: 'button', html, title: label, 'aria-label': label, on: { click: fn }, ...more });
  /** One shape to choose. With a mouse it is tried on the part while the pointer is over it. It has to move there: a row that comes up under a resting pointer tries nothing. */
  function look(it) { const b = B(it.html, it.label, () => { peeking = false; blip(760); it.run(); }, { className: 'lk' + (it.on ? ' on' : ''), 'aria-pressed': !!it.on, 'data-look': it.id }); b.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !it.on && !peeking) { peeking = true; it.peek(); app.live(); } }); b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') calm(); }); return b; }
  function show(c) {
    C = c; if (!c) { near.hidden = true; calm(); return; } const A = app.actions, looks = A.looks(c), row = A.row(c), first = innerWidth < 600 ? 3 : 6, kids = []; for (const g of looks) kids.push(...g.looks.map(look), h('i', { className: 'gap' }));
    const cut = looks.length ? Math.max(2, first - 2) : first, fit = row.length > cut ? [...row.filter((a) => a.id !== 'delete' && a.id !== 'dup' && a.id !== 'roomcopy').slice(0, cut - 1), ...row.filter((a) => a.id === 'dup' || a.id === 'roomcopy' || a.id === 'delete')] : row; for (const a of [...new Set(fit)]) kids.push(B(A.icon(a), A.label(a, c) + (a.key ? `  ${showKey(a.key)}` : ''), () => { blip(700); A.run(a, app.target()); }, { 'data-do': a.id, className: a.danger ? 'danger' : '' }));
    kids.push(B(icon('dots'), 'Everything for this', (e) => { const r = e.currentTarget.getBoundingClientRect(); app.menu(app.target(), r.left, r.bottom + 4); }, { 'data-do': 'menu', 'aria-haspopup': 'menu' })); near.replaceChildren(...kids); near.hidden = false; place();
  }
  /** After a step: what could be done about it, with a small plan of each. It waits, and goes by itself when the person carries on. */
  function propose(o) {
    O = o; mark.hidden = true; if (!o) { offer.hidden = true; return; } const pick = (c) => { peeking = false; blip(c.ops.length ? 760 : 520); app.take(o, c); draw(); };
    const draw = () => { offer.setAttribute('aria-label', o.text); offer.replaceChildren(h('div', { className: 'offer-top' }, h('b', { text: o.text }), B(icon('close'), 'Leave it as it is', () => app.setAside(), { className: 'x' })), h('div', { className: 'offer-row' }, ...o.choices.map((c) => { const b = h('button', { type: 'button', className: o.taken === c.id ? 'on' : '', 'aria-pressed': o.taken === c.id, 'data-choice': c.id, html: c.picture || '', on: { click: () => pick(c) } }, h('span', { text: c.label })); b.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && o.taken !== c.id && !peeking) { peeking = true; app.tryOn(o, c); } }); b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && peeking) { peeking = false; app.tryOn(o, null); } }); return b; }))); }; draw(); offer.hidden = false; place();
  }
  mark.addEventListener('click', () => { if (O) { mark.hidden = true; propose(O); blip(620); } });
  function place() {
    box = C && app.boxOnScreen(C); near.classList.toggle('wait', (!!O && !offer.hidden) || menuOpen()); if (C && !near.hidden && box && !peeking) sit(near, box, box.gap); // the row stays where it is while a shape is tried, or it would slip from under the pointer
     if (O && !offer.hidden) { const b = app.offerBox(O); if (b) { if (innerWidth < 600) { const R = room(); offer.style.left = '8px'; offer.style.top = R.bot - offer.offsetHeight + 'px'; } else sit(offer, b, 26); } } if (O && !mark.hidden) { const p = app.toScreen(O.at); mark.style.transform = `translate(${p[0]}px,${p[1]}px) translate(-50%,-50%)`; }
  }
  // over a wall with the mouse at rest: the few things people do to a wall right there
  function hover(t) {
    clearTimeout(timer); if (!t) { if (!over.matches(':hover')) { over.hidden = true; hovered = null; } else timer = setTimeout(() => hover(null), 400); return; } if (!over.hidden && hovered === t.c.o.id && Math.hypot(t.x - over._x, t.y - over._y) < 70) return; if (!over.hidden) over.hidden = true; const list = app.actions.hover(t.c); if (!list.length) return;
    timer = setTimeout(() => { hovered = t.c.o.id; over.replaceChildren(...app.rank(list).map((a) => B(app.actions.icon(a), app.actions.label(a, t.c), () => { over.hidden = true; app.preview(null); app.actions.run(a, t.c); }, { 'data-do': a.id }))); over.hidden = false; over._x = t.x; over._y = t.y; const R = room(); over.style.left = Math.max(8, Math.min(R.right - over.offsetWidth, t.x + 14)) + 'px'; over.style.top = Math.max(R.top, t.y - over.offsetHeight - 14) + 'px'; }, 420);
  }
  over.addEventListener('pointerleave', () => { over.hidden = true; hovered = null; });
  return {
    show, place, hover, propose, get offer() { return O; }, get target() { return C; }, /** Fold an offer away, leaving a mark on the plan that opens it again. */ again() { if (O) propose(O); }, fold() { if (O && !offer.hidden) { offer.hidden = true; mark.hidden = O.id !== 'overlap' || O.taken; if (mark.hidden) O = null; place(); } }, drop() { O = null; offer.hidden = true; mark.hidden = true; near.classList.remove('wait'); },
    hide(on) { near.classList.toggle('away', on); offer.classList.toggle('away', on); }, closed: () => { over.hidden = true; clearTimeout(timer); },
    tag(t) { tag.hidden = !t; if (!t) return; tag.replaceChildren(h('b', { text: t.text }), t.word ? h('span', { text: t.word }) : ''); const w = tag.offsetWidth, k = tag.offsetHeight; tag.style.left = Math.max(8, Math.min(innerWidth - w - 8, t.touch ? t.x - w / 2 : t.x + 18)) + 'px'; tag.style.top = Math.max(8, t.touch ? t.y - k - 52 : t.y + 18) + 'px'; },
    sweep(s) { sweep.hidden = !s; if (!s) return; Object.assign(sweep.style, { left: Math.min(s.x0, s.x1) + 'px', top: Math.min(s.y0, s.y1) + 'px', width: Math.abs(s.x1 - s.x0) + 'px', height: Math.abs(s.y1 - s.y0) + 'px' }); sweep.className = s.touch ? 'touch' : ''; },
  };
}
