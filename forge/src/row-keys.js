// A row or a mark that is pressed like a button but holds buttons of its own: Enter and Space do what a click does, and a press meant for a button inside is left to it.
export const pressKeys = (fn) => (e) => { if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return false; e.preventDefault(); fn(e); return true; };
/** A name inside the quotes of an attribute selector. */
export const inQuotes = (s) => String(s).replace(/["\\]/g, '\\$&');
/** The keyboard stays where it was when the press draws the list again. */
export const keepFocus = (sel) => { const back = () => { const el = document.querySelector(sel); if (el && (!document.activeElement || document.activeElement === document.body)) el.focus({ preventScroll: true }); }; back(); requestAnimationFrame(back); };
