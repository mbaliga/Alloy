// The two toggles. State is never colour alone: the disc's dot grows into a pill, the key gets a check mark.
//   discToggle: the disc beside a label (settings). Off is grey with a dot, on is green with a long pill; `negative` makes off red.
//   iconToggle: a key with an icon (Orthographic, Grid, Snap, Section, Edges). The name and shortcut are in the tooltip and the aria-label;
//               a `label` is the plain name shown beside the icon (the View menu).
// Both are <button role="switch"> (Space and Enter work natively) with a `checked` property, a `toggle` event and opts.onChange.
const DISC = '<span class="disc"><span class="pill"></span></span>';

/** The disc beside a label. */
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
 * The icon toggle: a key with an icon. opts: { id, icon (svg node), label, tip, checked, className, onChange }.
 * `setChecked(v)` sets without firing; a click flips it and fires `toggle`.
 */
export function iconToggle(opts = {}) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'itog ' + (opts.className || ''); if (opts.id) b.id = opts.id;
  b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', 'false');
  const name = opts.tip || opts.label || ''; if (name) { b.title = name; b.setAttribute('aria-label', name); }
  if (opts.icon) b.append(opts.icon);
  if (opts.label) { const w = document.createElement('span'); w.className = 'w'; w.textContent = opts.label; b.append(w); }
  let on = false;
  const set = (v) => { on = !!v; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); };
  Object.defineProperty(b, 'checked', { get: () => on, set });
  b.setChecked = set;
  b.addEventListener('click', () => { set(!on); b.dispatchEvent(new CustomEvent('toggle', { detail: { checked: on }, bubbles: true })); if (opts.onChange) opts.onChange(on); });
  if (opts.checked) set(true);
  return b;
}
