// Undo steps. A slider that is moved again and again is one step, but only for the same thing in the same option.
export const LIMIT = 120;
/** Keeps the plan as it was before a change. H: { undo, redo, merge }. merge names what is being moved, null for a change of its own. */
export function remember(H, was, merge = null) { const k = merge && `${was.active}|${merge}`; if (!(k && H.merge === k)) { H.undo.push(was); if (H.undo.length > LIMIT) H.undo.shift(); } H.merge = k; H.redo = []; }
/** Looking at another option ends a run of small moves. */
export const pause = (H) => { H.merge = null; };
