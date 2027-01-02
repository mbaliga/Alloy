// The tree of things on a page: frames (artboards), groups and shapes (src/shapes.js); frames and groups have children. Coordinates are absolute millimetres on the
// page, so moving a frame moves its children with it in the ops. A group has no box of its own: its box is its children's.
// Pure functions over a page, no DOM.
import { shapeBox, hitShape } from './shapes.js';

export const walk = function* (list, parent = null, depth = 0) { for (const n of list || []) { yield { node: n, parent, depth }; yield* walk(n.children, n, depth + 1); } };
/** { node, parent (node or null), list (the array holding it), index } or null. */
export function find(page, id) {
  const go = (list, parent) => { for (let i = 0; i < list.length; i++) { const n = list[i]; if (n.id === id) return { node: n, parent, list, index: i }; const r = go(n.children || [], n); if (r) return r; } return null; };
  return go(page.nodes || [], null);
}
export const ancestors = (page, id) => { const out = []; let f = find(page, id); while (f && f.parent) { out.push(f.parent); f = find(page, f.parent.id); } return out; };
export const isLocked = (page, id) => { const f = find(page, id); return !!f && (!!f.node.locked || ancestors(page, id).some((a) => a.locked)); };
export const isHidden = (page, id) => { const f = find(page, id); return !!f && (!!f.node.hidden || ancestors(page, id).some((a) => a.hidden)); };

/**
 * Every layer of a page by id, found in one pass: { node, parent, list, index, depth, locked, hidden }, where locked and hidden count what
 * holds it. For work over many layers, where find() for each would read the page again and again. It is true until the page changes.
 */
export function indexOf(page) {
  const all = new Map(), go = (list, parent, depth, locked, hidden) => list.forEach((node, index) => { const e = { node, parent, list, index, depth, locked: locked || !!node.locked, hidden: hidden || !!node.hidden }; if (!all.has(node.id)) all.set(node.id, e); if (node.children) go(node.children, node, depth + 1, e.locked, e.hidden); });
  go(page.nodes || [], null, 0, false, false); return all;
}

export const EMPTY = Object.freeze({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export const union = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const isEmpty = (b) => !(b.x1 >= b.x0 && b.y1 >= b.y0);
/** A node's box { x0, y0, x1, y1 }: its own for a frame, its children's for a group (empty for an empty group). */
export function boxOf(n) {
  if (n.type === 'group') return (n.children || []).reduce((b, c) => union(b, boxOf(c)), EMPTY);
  if (n.type === 'frame') return { x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h };
  return shapeBox(n);
}
/** The box of layers as a file brings them (add_shape inputs: `kind`, not `type`). */
export const inputsBox = (nodes) => nodes.reduce((b, n) => { const q = n.kind === 'group' ? inputsBox(n.children || []) : boxOf({ ...n, type: n.kind }); return isEmpty(q) ? b : union(b, q); }, EMPTY);
/** Whether any two of them lie over each other, which shows when what holds them is see-through. */
export function lapping(nodes) { const b = nodes.map((n) => inputsBox([n])).filter((q) => !isEmpty(q)).sort((p, q) => p.x0 - q.x0), d = 1e-6; return b.some((p, i) => { for (let k = i + 1; k < b.length && b[k].x0 < p.x1 - d; k++) if (b[k].y0 < p.y1 - d && b[k].y1 > p.y0 + d) return true; return false; }); }
export const boxesOf = (nodes) => nodes.reduce((b, n) => union(b, boxOf(n)), EMPTY);
export const contains = (b, [x, y]) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
export const overlaps = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
export const inside = (a, b) => a.x0 >= b.x0 && a.x1 <= b.x1 && a.y0 >= b.y0 && a.y1 <= b.y1;

/** The list the person is working in: the page, or the children of the group or frame they went into. */
export function scopeList(page, scope) { if (!scope) return page.nodes; const f = find(page, scope); return f ? f.node.children || [] : page.nodes; }

/**
 * What a tap at `pt` picks: the topmost visible thing in the working list under the point, or the frame whose name label was hit.
 * Locked things are skipped unless `locked` is true (the layers panel can still pick them). `tol` is in millimetres. With `within`, a place
 * inside a closed outline without a fill counts as well, the smallest one round it, when no line or fill is hit there.
 */
export function hitTest(page, pt, { scope = null, tol = 0, locked = false, labels = [], box = boxOf, within = false } = {}) {
  for (const l of labels) if (contains(l.box, pt)) { const f = find(page, l.id); if (f && !isHidden(page, l.id) && (locked || !isLocked(page, l.id))) return f.node; }
  const near = (n, d) => { const b = box(n); return pt[0] >= b.x0 - d && pt[0] <= b.x1 + d && pt[1] >= b.y0 - d && pt[1] <= b.y1 + d; }; // the line itself is looked at only when the point is by its box
  const hits = (n) => (n.type === 'group' ? (n.children || []).some((c) => !c.hidden && hits(c)) : near(n, tol + (n.stroke ? n.stroke.width / 2 : 0)) && (n.type === 'frame' || hitShape(n, pt, tol)));
  const size = (n) => { const b = box(n); return (b.x1 - b.x0) * (b.y1 - b.y0); }, round = (n) => (n.type === 'group' ? (n.children || []).some((c) => !c.hidden && round(c)) : !n.fill && (n.type === 'rect' || n.type === 'ellipse' || (n.type === 'path' && n.closed)) && near(n, 0) && hitShape({ ...n, fill: true }, pt, 0));
  let soft = null; const around = (n) => { if (!soft || size(n) < size(soft)) soft = n; };
  const pick = (list, through) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i]; if (n.hidden || (!locked && n.locked)) continue;
      if (n.type !== 'group' && isEmpty(box(n))) continue;
      if (!hits(n)) { if (within && n.type !== 'frame' && round(n)) around(n); continue; }
      if (through && n.type === 'frame') { const inside = pick((n.children || []).filter((c) => contains(boxOf(n), pt) || c.type === 'group'), false); return inside || soft || n; } // a page-level frame lets a tap reach what is in it, as in Figma
      return n.type === 'frame' && soft ? soft : n;
    }
    return soft;
  };
  return pick(scopeList(page, scope), !scope);
}

/** The things in the working list that a marquee touches (a frame inside the marquee or crossed by it), skipping hidden and locked ones. */
export const marquee = (page, area, scope = null, box = boxOf) => scopeList(page, scope).filter((n) => { if (n.hidden || n.locked) return false; const b = box(n); return !isEmpty(b) && overlaps(b, area); });

/** What "Show only this" leaves out for one layer: every layer but it, what is in it and what holds it. */
export function leftOut(page, id) {
  const holds = new Set(ancestors(page, id).map((n) => n.id)), out = new Set(), go = (list) => { for (const n of list) { if (n.id === id) continue; if (holds.has(n.id)) go(n.children); else for (const { node } of walk([n])) out.add(node.id); } };
  go(page.nodes || []); return out;
}
/**
 * The page as it can be worked on while the layers in `out` are out of sight: without them, and with what is in sight of a group or a frame that
 * holds some of them in its place, so that no step takes along what cannot be seen.
 */
export function inSightOf(page, out) {
  const part = (n) => (n.children || []).some((c) => out.has(c.id) || part(c)), go = (list) => list.flatMap((n) => (out.has(n.id) ? [] : part(n) ? go(n.children) : [n])); return { ...page, nodes: go(page.nodes || []) };
}

/** The deepest frame that holds a point, for dropping a new frame into it. */
export function frameAt(page, pt, skip = new Set()) {
  let best = null;
  for (const { node } of walk(page.nodes)) if (node.type === 'frame' && !node.hidden && !skip.has(node.id) && contains(boxOf(node), pt)) best = node;
  return best;
}

/**
 * Where layers belong after a move by dx, dy, as reorder_node steps. With a point (where they were dropped) each goes into the frame under
 * it, or onto the page; without one (typed, nudged) a layer changes its frame only when it has left it altogether, as it would no longer be
 * seen there. A layer in a group stays in its group, a frame goes only into a larger one, and a locked or hidden frame, or one in `skip`, takes nothing in.
 */
export function settleInto(page, ids, { dx = 0, dy = 0, pt = null, box = boxOf, skip = new Set() } = {}) {
  const all = indexOf(page), frames = [...all.values()].filter((e) => e.node.type === 'frame' && !e.locked && !e.hidden && !skip.has(e.node.id)), ops = [], added = new Map(), own = new Set(ids);
  const moved = (f) => { for (let p = f; p; p = p.parent && all.get(p.parent.id)) if (own.has(p.node.id)) return true; return false; };
  for (const e of ids.map((id) => all.get(id))) {
    if (!e || (e.parent ? e.parent.type !== 'frame' : !frames.length)) continue; const b0 = box(e.node); if (isEmpty(b0)) continue;
    const b = { x0: b0.x0 + dx, y0: b0.y0 + dy, x1: b0.x1 + dx, y1: b0.y1 + dy }; if (!pt && !(e.parent && !overlaps(b, box(e.parent)))) continue;
    const at = pt || [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    let to = null; for (const f of frames) if (!(e.node.type === 'frame' && (f.node.w <= e.node.w || f.node.h <= e.node.h)) && contains(box(f.node), at) && !moved(f)) to = f.node;
    const parent = to ? to.id : null; if (parent === (e.parent ? e.parent.id : null)) continue;
    const n = added.get(parent) || 0; added.set(parent, n + 1); ops.push({ op: 'reorder_node', id: e.node.id, parent, index: (to ? to.children : page.nodes).length + n });
  }
  return ops;
}
