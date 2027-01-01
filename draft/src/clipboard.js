// Copied layers as data: what goes on the clipboard, and where a paste puts it. The layers travel as Draft's own text, next to an SVG for
// other programs; a paste is one typed step (paste_nodes in doc.js), which checks them like a file. No DOM.
import { walk, indexOf, boxesOf, isEmpty, overlaps } from './scene.js';
import { nodeOfRef } from './constraints.js';

export const CLIP_TYPE = 'application/x-alloy-draft-layers', CLIP_FORMAT = 'alloy-draft-layers';
/** The picked layers of a page (a layer inside another picked one goes with it), with the constraints that lie wholly among them. */
export function copyLayers(doc, page, ids) {
  const all = indexOf(page), set = new Set(ids), top = [...all.values()].filter((e) => { if (!set.has(e.node.id)) return false; for (let p = e.parent; p; p = (all.get(p.id) || {}).parent) if (set.has(p.id)) return false; return true; }).map((e) => e.node);
  if (!top.length) return null; const within = new Set([...walk(top)].map(({ node }) => node.id)), touch = (page.constraints || []).filter((c) => c.refs.some((r) => within.has(nodeOfRef(r))));
  const constraints = touch.filter((c) => c.refs.every((r) => within.has(nodeOfRef(r))));
  return JSON.parse(JSON.stringify({ format: CLIP_FORMAT, doc: doc.id, page: page.id, nodes: top, constraints, cut: touch.length - constraints.length }));
}
/** Copied layers from clipboard text, or null when it is something else. */
export function readClip(text) { try { const c = JSON.parse(text); return c && c.format === CLIP_FORMAT && Array.isArray(c.nodes) && c.nodes.length ? c : null; } catch (_) { return null; } }
/**
 * How far a paste moves the layers: a grid step for each time they were pasted beside themselves, none on another page, and to the middle
 * of the view when they would land out of sight. `view` is the world box on the screen.
 */
export function pasteShift(clip, { doc, page, view, step, times }) {
  const b = boxesOf(clip.nodes), same = clip.doc === doc && clip.page === page, d = same ? step * times : 0; if (isEmpty(b)) return { dx: d, dy: d };
  const at = { x0: b.x0 + d, y0: b.y0 + d, x1: b.x1 + d, y1: b.y1 + d }, mid = [(at.x0 + at.x1) / 2, (at.y0 + at.y1) / 2];
  if (overlaps(at, view) && mid[0] >= view.x0 && mid[0] <= view.x1 && mid[1] >= view.y0 && mid[1] <= view.y1) return { dx: d, dy: d };
  return { dx: (view.x0 + view.x1) / 2 - (b.x0 + b.x1) / 2, dy: (view.y0 + view.y1) / 2 - (b.y0 + b.y1) / 2 };
}
