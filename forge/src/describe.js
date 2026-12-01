// A short name for what changed between two project snapshots, for "Undo Move Lid" tooltips (pure).
const nameOf = (f) => f.name || f.type;
export function describeChange(a, b) {
  if (!a || !b) return 'change';
  const fa = a.features || [], fb = b.features || [];
  const ida = new Map(fa.map((f) => [f.id, f])), idb = new Map(fb.map((f) => [f.id, f]));
  const added = fb.filter((f) => !ida.has(f.id)), removed = fa.filter((f) => !idb.has(f.id));
  if (added.length === 1 && !removed.length) return `Add ${nameOf(added[0])}`;
  if (removed.length === 1 && !added.length) return `Delete ${nameOf(removed[0])}`;
  if (added.length > 1 || removed.length > 1) return added.length ? `Add ${added.length} steps` : `Delete ${removed.length} steps`;
  const changed = fb.filter((f) => ida.has(f.id) && JSON.stringify(ida.get(f.id)) !== JSON.stringify(f));
  if (changed.length === 1) {
    const o = ida.get(changed[0].id), n = changed[0];
    if (!o.locked !== !n.locked) return `${n.locked ? 'Lock' : 'Unlock'} ${nameOf(n)}`;
    if (!o.suppressed !== !n.suppressed) return `${n.suppressed ? 'Hide' : 'Show'} ${nameOf(n)}`;
    return `Edit ${nameOf(n)}`;
  }
  if (changed.length > 1) return `Edit ${changed.length} steps`;
  if (fa.length === fb.length && fa.some((f, i) => f.id !== fb[i].id)) { const i = fa.findIndex((f, k) => f.id !== fb[k].id); return `Reorder ${nameOf(fb[i] && idb.get(fa[i].id) ? fa[i] : fb[i])}`; }
  const pa = JSON.stringify(a.params), pb = JSON.stringify(b.params);
  if (pa !== pb) { const n = (b.params || []).find((p) => JSON.stringify((a.params || []).find((q) => q.name === p.name)) !== JSON.stringify(p)); return n ? `Edit parameter ${n.name}` : 'Edit parameters'; }
  const ba = a.bodies || {}, bb = b.bodies || {};
  for (const k of new Set([...Object.keys(ba), ...Object.keys(bb)])) {
    const x = ba[k] || {}, y = bb[k] || {};
    if (!x.locked !== !y.locked) return `${y.locked ? 'Lock' : 'Unlock'} body ${k}`;
    if (!x.hidden !== !y.hidden) return `${y.hidden ? 'Hide' : 'Show'} body ${k}`;
    if (JSON.stringify(x) !== JSON.stringify(y)) return `Edit body ${k}`;
  }
  if (JSON.stringify(a.settings) !== JSON.stringify(b.settings)) return 'Change settings';
  if (a.name !== b.name) return 'Rename project';
  return 'change';
}
