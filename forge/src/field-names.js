// The name a screen reader says for a field of the Inspector: what the row is called, which axis the box is, and its unit ("pos x, mm"). The rows are built as a label beside its
// control, not around it, so the name is put on the control here, after a panel is drawn. DOM only through querySelector, so it is tested with plain objects.
const AXES = ['x', 'y', 'z'];
const text = (el) => String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();

/** "pos", "x", "mm" -> "pos x, mm". */
export const fieldName = (label, axis = '', unit = '') => [[label, axis].filter(Boolean).join(' '), unit].filter(Boolean).join(', ');

/** Give every control in a `.fld` row that has no name of its own one. Returns how many were named. */
export function nameFields(root) {
  let n = 0; const has = (el) => el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.labels && el.labels.length);
  const put = (el, name) => { if (el && name && !has(el)) { el.setAttribute('aria-label', name); n++; } };
  for (const row of root ? root.querySelectorAll('.fld') : []) {
    const label = text(row.querySelector('.lb')) || text(row.querySelector('label')), unit = text(row.querySelector('.un'));
    const points = [...row.querySelectorAll('.ptrow')];
    points.forEach((r, i) => { for (const el of r.querySelectorAll('input')) put(el, `point ${i + 1} ${el.getAttribute('title') || ''}`.trim()); });
    const vec = row.querySelector('.vec'), boxes = vec ? [...vec.querySelectorAll('input')] : [];
    boxes.forEach((el, i) => put(el, fieldName(label, boxes.length === 3 ? AXES[i] : String(i + 1), unit)));
    if (!points.length && !boxes.length) for (const el of row.querySelectorAll('input, select, textarea')) put(el, fieldName(label, '', unit));
  }
  return n;
}
