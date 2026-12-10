// The hint row: on the first screen and after a template loads, Forge says one thing ("Describe the enclosure you want", "PCB enclosure template: ...")
// and the no-key note says another. They are ONE slim row just above the bar (single line, ellipsis, chips scroll sideways), never two cards, and never
// over the model: the middle of the viewport holds nothing but the canvas.
//   - while a hint is showing, the no-key note is a chip inside that row;
//   - the row collapses after the first interaction (a press anywhere else but the Model tab and its sheet, a key) or after 15 s; the no-key note then sits alone as the same slim row;
//   - a tap on the hint's words turns it into the ordinary reply card (the notes behind "details").
export const HINT_MS = 15000;
export function mountHintRow({ $, nokey, ms = HINT_MS }) {
  const box = $('#reply'); if (!box || !nokey || !nokey.el) return { sync() {}, collapse() {} };
  const el = nokey.el; let timer = 0;
  const passive = () => box.dataset.passive === '1' && !box.hidden;
  function sync() {
    if (el.classList.contains('incard')) return; // the empty start card holds it (src/start-card.js)
    const acts = box.querySelector('.rc-acts');
    if (passive() && acts) { if (el.parentNode !== acts || acts.firstChild !== el) acts.prepend(el); el.classList.add('inrow'); }
    else { el.classList.remove('inrow'); if (el.previousElementSibling !== box || el.parentNode !== box.parentNode) box.after(el); }
  }
  function collapse() { clearTimeout(timer); if (passive()) { box.hidden = true; sync(); } }
  box.addEventListener('replyshown', () => { clearTimeout(timer); if (passive()) timer = setTimeout(collapse, ms); sync(); });
  new MutationObserver(sync).observe(box, { attributes: true, attributeFilter: ['hidden'] });
  // opening or closing the Model sheet (the Model tab, the sheet's own tabs and rows) is looking, not acting: the row stays, so "tap Model" still finds the
  // no-key chip in it, and it is there again when the sheet closes (r17 dry1); the 15 s clock starts over
  const looking = (t) => !!(t && t.closest && t.closest('#ptabs [data-page=design],#left,#inspsec'));
  const away = (e) => { if (!passive() || box.contains(e.target) || (e.target.closest && e.target.closest('#nokey'))) return; if (e.type === 'pointerdown' && looking(e.target)) { clearTimeout(timer); timer = setTimeout(collapse, ms); return; } collapse(); };
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', (e) => { if (e.key !== 'Tab' && e.key !== 'Shift') away(e); }, true);
  box.addEventListener('click', (e) => { if (passive() && e.target.closest('.txt')) { box.dataset.passive = ''; box.dataset.slim = '1'; clearTimeout(timer); sync(); } }, true);
  document.addEventListener('nokey-expand', collapse); // the no-key words were opened: the hint row folds away and the line has the room
  sync();
  return { sync, collapse };
}
