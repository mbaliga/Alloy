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

export const EMPTY = Object.freeze({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export const union = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const isEmpty = (b) => !(b.x1 >= b.x0 && b.y1 >= b.y0);
/** A node's box { x0, y0, x1, y1 }: its own for a frame, its children's for a group (empty for an empty group). */
export function boxOf(n) {
  if (n.type === 'group') return (n.children || []).reduce((b, c) => union(b, boxOf(c)), EMPTY);
  if (n.type === 'frame') return { x0: n.x, y0: n.y, x1: n.x + n.w, y1: n.y + n.h };
  return shapeBox(n);
}
export const boxesOf = (nodes) => nodes.reduce((b, n) => union(b, boxOf(n)), EMPTY);
export const contains = (b, [x, y]) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
export const overlaps = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
export const inside = (a, b) => a.x0 >= b.x0 && a.x1 <= b.x1 && a.y0 >= b.y0 && a.y1 <= b.y1;

/** The list the person is working in: the page, or the children of the group or frame they went into. */
export function scopeList(page, scope) { if (!scope) return page.nodes; const f = find(page, scope); return f ? f.node.children || [] : page.nodes; }

/**
 * What a tap at `pt` picks: the topmost visible thing in the working list under the point, or the frame whose name label was hit.
 * Locked things are skipped unless `locked` is true (the layers panel can still pick them). `tol` is in millimetres.
 */
export function hitTest(page, pt, { scope = null, tol = 0, locked = false, labels = [] } = {}) {
  for (const l of labels) if (contains(l.box, pt)) { const f = find(page, l.id); if (f && !isHidden(page, l.id) && (locked || !isLocked(page, l.id))) return f.node; }
  const hits = (n) => {
    if (n.type === 'group') return (n.children || []).some((c) => !c.hidden && hits(c));
    if (n.type === 'frame') { const b = boxOf(n); return contains({ x0: b.x0 - tol, y0: b.y0 - tol, x1: b.x1 + tol, y1: b.y1 + tol }, pt); }
    return hitShape(n, pt, tol);
  };
  const pick = (list, through) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const n = list[i]; if (n.hidden || (!locked && n.locked)) continue;
      if (n.type !== 'group' && isEmpty(boxOf(n))) continue;
      if (!hits(n)) continue;
      if (through && n.type === 'frame') { const inside = pick((n.children || []).filter((c) => contains(boxOf(n), pt) || c.type === 'group'), false); return inside || n; } // a page-level frame lets a tap reach what is in it, as in Figma
      return n;
    }
    return null;
  };
  return pick(scopeList(page, scope), !scope);
}

/** The things in the working list that a marquee touches (a frame inside the marquee or crossed by it), skipping hidden and locked ones. */
export const marquee = (page, box, scope = null) => scopeList(page, scope).filter((n) => !n.hidden && !n.locked && !isEmpty(boxOf(n)) && overlaps(boxOf(n), box));

/** The deepest frame that holds a point, for dropping a new frame into it. */
export function frameAt(page, pt, skip = new Set()) {
  let best = null;
  for (const { node } of walk(page.nodes)) if (node.type === 'frame' && !node.hidden && !skip.has(node.id) && contains(boxOf(node), pt)) best = node;
  return best;
}
