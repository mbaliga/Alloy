// What a screen reader is told about the controls: the name of a button that shows only a sign, and whether a tab or a switch is on.
import { oneStop } from './tab-strip.js';

/** The name for a button whose own text is only a sign (✕, ●, □): its tip. Null when its text already says what it is, or it has a name. */
export function spokenName(tag, attrs, kids) {
  const a = attrs || {};
  if (tag !== 'button' || a['aria-label'] || a['aria-labelledby'] || !a.title) return null;
  const say = kids.flat(Infinity).filter((k) => k != null && k !== false);
  if (say.some((k) => k.nodeType)) return null; // holds its own elements: whoever builds them names the button
  return /[\p{L}\p{N}]/u.test(say.join('')) ? null : String(a.title);
}
/** Shows a tab or a switch as on or off, and says so: a tab is selected, any other button is pressed. */
export function markOn(el, on) {
  el.classList.toggle('on', !!on);
  el.setAttribute(el.getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-pressed', String(!!on));
  const strip = el.closest && el.closest('.ptabs'); if (strip) oneStop([...strip.querySelectorAll('[role=tab]')]);
}
