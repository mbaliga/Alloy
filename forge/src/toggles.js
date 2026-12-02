// Hyle toggles. The disc: a flat disc with a white pill. On is green and the pill is long; off is grey (or red when it is a negative
// outcome) and the pill is a dot. State is never colour alone: the pill changes shape. Two forms:
//   discToggle: the disc beside a field or a label (settings).
//   iconToggle: a raised key that is pressed in when on (no disc), for the view rail (Orthographic, Snap, Edges, Section). The icon is the label;
//               the name and shortcut are in the tooltip and the aria-label.
// Both are <button role="switch"> (Space and Enter work natively) with a `checked` property, a `toggle` event and opts.onChange.
const DISC = '<span class="disc"><span class="pill"></span></span>';

/** The field-level toggle: a flat disc with a white pill. */
export function discToggle(opts = {}) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'dtog ' + (opts.className || ''); if (opts.id) b.id = opts.id;
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', 'false'); if (opts.label) b.setAttribute('aria-label', opts.label); if (opts.tip) b.title = opts.tip;
  b.innerHTML = DISC;
  let on = false;
  const set = (v) => { on = !!v; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); };
  b.classList.toggle('neg', !!opts.negative);
  Object.defineProperty(b, 'checked', { get: () => on, set });
  b.addEventListener('click', () => { set(!on); b.dispatchEvent(new CustomEvent('toggle', { detail: { checked: on }, bubbles: true })); if (opts.onChange) opts.onChange(on); });
  if (opts.checked) set(true);
  return b;
}

/**
 * The icon toggle: a key that stands raised when off and sits pressed in when on. opts: { id, icon (svg node), label, tip, checked, className, onChange }.
 * `setChecked(v)` sets without firing; a click flips it and fires `toggle`.
 */
export function iconToggle(opts = {}) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'itog ' + (opts.className || ''); if (opts.id) b.id = opts.id;
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', 'false');
  const name = opts.tip || opts.label || ''; if (name) { b.title = name; b.setAttribute('aria-label', name); }
  if (opts.icon) b.append(opts.icon);
  let on = false;
  const set = (v) => { on = !!v; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); };
  Object.defineProperty(b, 'checked', { get: () => on, set });
  b.setChecked = set;
  b.addEventListener('click', () => { set(!on); b.dispatchEvent(new CustomEvent('toggle', { detail: { checked: on }, bubbles: true })); if (opts.onChange) opts.onChange(on); });
  if (opts.checked) set(true);
  return b;
}
