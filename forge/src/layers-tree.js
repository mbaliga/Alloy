// Layers panel model (pure): bodies as groups with their features in history order, all-bodies ("*") steps in their own group,
// and the checks that decide whether a drag-reorder is allowed. Reordering is committed as a typed `move_feature` op.
import { featureLocked } from '../../packages/core/src/model.js';

export const ALL = '*';
// groups: [{ key, name, kind: 'body'|'ref'|'all', features: [feature], result: bodyResult|null }]
export function buildLayerTree(project, result) {
  const res = new Map(); for (const b of [...(result?.bodies || []), ...(result?.refs || [])]) res.set(b.name, b);
  // a ref feature's ghost is named after the feature, not its body: it lives in the group of the body the feature names
  const refFeat = new Map(project.features.filter((f) => f.op === 'ref' && f.type !== 'transform' && f.type !== 'split').map((f) => [f.name, f]));
  const loose = (result?.refs || []).filter((b) => !refFeat.has(b.name));
  const refNames = new Set(loose.map((b) => b.name));
  const order = [];
  const see = (n) => { if (n && n !== ALL && !order.includes(n)) order.push(n); };
  (result?.bodies || []).forEach((b) => see(b.name)); loose.forEach((b) => see(b.name));
  project.features.forEach((f) => { see(f.body); if (f.type === 'split' && f.other) see(f.other); });
  Object.keys(project.bodies || {}).forEach(see);
  const groups = order.map((name) => ({
    key: name, name, features: project.features.filter((f) => f.body === name), result: res.get(name) || null,
  })).map((g) => ({ ...g, kind: (refNames.has(g.name) && !(result?.bodies || []).some((b) => b.name === g.name)) || (g.features.length && g.features.every((f) => f.op === 'ref') && !(result?.bodies || []).some((b) => b.name === g.name)) ? 'ref' : 'body' }));
  const all = project.features.filter((f) => f.body === ALL);
  if (all.length) groups.push({ key: ALL, name: 'All bodies', kind: 'all', features: all, result: null });
  return groups.filter((g) => g.features.length || g.result);
}

// What a feature needs in order to build, in this order. Mirrors src/kernel.js: a cut / intersect needs its body to have
// something in it, a transform or split needs its body(ies), a split replaces the body it hands off to.
export function violations(features) {
  const exists = new Set(), out = [];
  for (const f of features) {
    if (f.suppressed) continue;
    const name = f.name || f.type;
    if (f.type === 'transform') { if (f.body !== ALL && !exists.has(f.body)) out.push({ id: f.id, kind: 'needs', text: `"${name}" needs body ${f.body}, which has nothing in it yet` }); continue; }
    if (f.type === 'split') {
      if (!exists.has(f.body)) out.push({ id: f.id, kind: 'needs', text: `"${name}" needs body ${f.body}, which has nothing in it yet` });
      if (f.other && exists.has(f.other) && f.other !== f.body) out.push({ id: f.id, kind: 'overwrite', text: `"${name}" would overwrite body ${f.other}, which is already built before it` });
      exists.add(f.body); if (f.other) exists.add(f.other); continue;
    }
    if (f.op === 'ref' || f.body === ALL) continue;
    if (f.op === 'add') exists.add(f.body);
    else if (!exists.has(f.body)) out.push({ id: f.id, kind: 'needs', text: `"${name}" (${f.op}) needs body ${f.body}, which has nothing in it yet` });
  }
  return out;
}

const affects = (a, b) => a.body === ALL || b.body === ALL || a.body === b.body || (a.type === 'split' && a.other === b.body) || (b.type === 'split' && b.other === a.body);
// Can feature `id` move to `index` (its position among the other features, as the move_feature op takes it)?
// Returns { ok: true, index } or { ok: false, reason }. Locks, dependencies and locked neighbours are all checked here;
// the op layer checks the lock again when it is applied.
export function checkMove(project, id, index) {
  const feats = project.features, i = feats.findIndex((f) => f.id === id);
  if (i < 0) return { ok: false, reason: 'That step no longer exists.' };
  const f = feats[i];
  if (featureLocked(project, f)) return { ok: false, reason: `"${f.name}" is locked (${f.locked ? 'feature' : 'body ' + f.body} lock). Unlock it to reorder.` };
  const rest = feats.filter((x) => x.id !== id), at = Math.max(0, Math.min(rest.length, index | 0));
  if (at === i) return { ok: false, reason: '', noop: true };
  const next = [...rest.slice(0, at), f, ...rest.slice(at)];
  const crossed = at > i ? feats.slice(i + 1, at + 1) : feats.slice(at, i);
  const locked = crossed.find((g) => featureLocked(project, g) && affects(f, g));
  if (locked) return { ok: false, reason: `"${locked.name}" is locked and builds on the same body. Unlock it before moving "${f.name}" past it.` };
  const before = new Set(violations(feats).map((v) => v.id + v.kind));
  const bad = violations(next).find((v) => !before.has(v.id + v.kind));
  if (bad) return { ok: false, reason: `Can't move there: ${bad.text}.` };
  return { ok: true, index: at };
}
// Dropping on another row: before or after `targetId`. Only inside the same group (moving to another body is an edit of the
// feature's body field, not a reorder). Returns the checkMove result.
export function planDrop(project, id, targetId, where) {
  const f = project.features.find((x) => x.id === id), t = project.features.find((x) => x.id === targetId);
  if (!f || !t) return { ok: false, reason: 'Nothing to drop on.' };
  if (f.id === t.id) return { ok: false, reason: '', noop: true };
  if (f.body !== t.body) return { ok: false, reason: `"${f.name}" belongs to ${f.body === ALL ? 'all bodies' : 'body ' + f.body}. Drag it within its own group to reorder; change its body in the inspector.` };
  const rest = project.features.filter((x) => x.id !== id);
  const ti = rest.findIndex((x) => x.id === targetId);
  return checkMove(project, id, where === 'after' ? ti + 1 : ti);
}
