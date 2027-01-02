// Which operations each of the two engines can do. A tool that the design's engine cannot run is switched off with the reason (or, where nothing in the design stands
// in the way, the design changes to exact curves for it), so nobody presses a button that can only fail. The kernels refuse the same list (test_kernel_tools.mjs).
import { TYPES } from './model.js';

/** Done on triangles only: these bend or reshape a whole body, which exact curves cannot follow. */
const MESH_ONLY = new Set(['skin', 'ribbon', 'blend', 'warp']), MESH_MODES = new Set(['scale', 'shear', 'twist', 'taper', 'bend']);
/** Done on exact curves only: they need the true edges and faces of a body. */
const EXACT_ONLY = new Set(['fillet', 'hollow', 'offset_body']);

/** True when `kernel` ('occt' or 'manifold') cannot build this step. mode: a transform's. */
export function lacks(kernel, type, mode = '') {
  if (kernel === 'occt') return MESH_ONLY.has(type) || (type === 'transform' && MESH_MODES.has(mode));
  return EXACT_ONLY.has(type) || !!(TYPES[type] && TYPES[type].occt);
}
/** The steps of a design that `kernel` cannot make: the reason the other engine is switched off, by name. */
export const heldTo = (P, kernel) => ((P && P.features) || []).filter((f) => !f.suppressed && (lacks(kernel, f.type, f.mode) || (kernel === 'occt' && f.type === 'import' && !((P.assets || {})[f.asset] || {}).stepB64)));
/**
 * What stands between a design and a tool: null when it just works; { fix: 'occt' } when the design can change to exact curves for it; { why } in a few words when it cannot
 * be done in this design at all.
 */
export function toolGap(P, type, mode = '') {
  const kernel = P && P.settings && P.settings.kernel === 'occt' ? 'occt' : 'manifold'; if (!lacks(kernel, type, mode)) return null;
  if (kernel === 'occt') return { why: 'Not with exact curves' };
  return heldTo(P, 'occt').length ? { why: 'Needs exact curves' } : { fix: 'occt' };
}
