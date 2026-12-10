// A redraw must not take the field the person is typing in away from them (r19: test_ui_fatigue line 55). Every commit rebuilds the model and the
// landed build redraws the left panes (main.js renderPanes), often a second after the commit that started it: a number typed into a part's mass in
// that second went to the field the redraw threw away, and the Tab that followed left a fresh, empty field. Same rule as the Analysis pane
// (src/ext/analyze-ui.js): the focused number or text field keeps its focus and what is being typed; its change is sent on blur as the browser would.
/** Run `draw` (which replaces the contents of `root`) keeping the focused field in `root`, found again by its id, data-setting or aria-label. */
export function keepEditing(root, draw) {
  const ae = typeof document !== 'undefined' ? document.activeElement : null;
  const sel = (el) => (el.id ? '#' + CSS.escape(el.id) : el.dataset.setting ? `[data-setting="${CSS.escape(el.dataset.setting)}"]` : el.getAttribute('aria-label') ? `input[aria-label="${CSS.escape(el.getAttribute('aria-label'))}"]` : null);
  const own = typeof window !== 'undefined' && window.event && window.event.type === 'change' && window.event.target === ae; // the field's own change (Tab, Enter): focus goes where the person sent it
  const keep = !own && root && ae && root.contains(ae) && ae.tagName === 'INPUT' && /^(number|text)$/.test(ae.type) && sel(ae) ? { sel: sel(ae), value: ae.value, dirty: ae.value !== ae.defaultValue } : null;
  if (keep && keep.dirty) ae.value = ae.defaultValue; // so taking the old field out never sends its change with a half-typed number
  draw();
  if (!keep) return;
  const el = root.querySelector(keep.sel); if (!el || el.tagName !== 'INPUT' || el === ae) { if (el === ae && keep.dirty) ae.value = keep.value; return; }
  const shown = el.value; el.focus({ preventScroll: true });
  if (!keep.dirty || el.value === keep.value) { el.select(); return; } // nothing typed yet: as if tabbed into, so typing replaces the number
  el.value = keep.value;
  let sent = false; el.addEventListener('change', () => { sent = true; }, { once: true });
  el.addEventListener('blur', () => { if (!sent && el.value !== shown) el.dispatchEvent(new Event('change', { bubbles: true })); }, { once: true });
}
