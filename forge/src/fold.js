// A folding row that remembers on this device whether it was open: the Layers panel's Board, the readout, the words behind a verdict.
// A press is remembered; a default is not, so a screen can open what matters there until someone decides otherwise.
const KEY = (k) => 'af.fold.' + k, box = () => (typeof localStorage === 'undefined' ? null : localStorage), visit = new Map(); // what was pressed in this visit and could not be stored: it wins over what is stored
/** Whether the row `key` is open: what was last chosen, or `def` when nobody has pressed it. */
export function isOpen(key, def = false, store = box()) { if (visit.has(key)) return visit.get(key); try { const v = store.getItem(KEY(key)); return v === '1' ? true : v === '0' ? false : !!def; } catch (_) { return !!def; } }
export function keepOpen(key, on, store = box()) { try { store.setItem(KEY(key), on ? '1' : '0'); visit.delete(key); } catch (_) { visit.set(key, !!on); } }
/** The row with what it folds: a <details>, so the keyboard and a screen reader know it. */
export function fold(h, key, title, kids, { id, cls = '', def = false } = {}) {
  const open = isOpen(key, def), sum = h('summary', {}, title), d = h('details', { class: ('fold ' + cls).trim(), ...(id ? { id } : {}), ...(open ? { open: '' } : {}), ontoggle: (e) => { if (e.target === d && d.isConnected && d.open !== isOpen(key, def)) keepOpen(key, d.open); } }, sum, ...[kids].flat().filter(Boolean));
  return d;
}
