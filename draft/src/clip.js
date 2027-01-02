// polygon-clipping (MIT), fetched once from the same bundle when the drawing code starts. Only combining shapes and offsetting closed ones
// need it, so everything else (drawing, files, constraints, the tools for agents) works without waiting for it.
let pc = null;
/** Resolves true once shapes can be combined, false when the library is not there. */
export const clipReady = import('polygon-clipping').then((m) => { pc = m.default || m; return true; }).catch(() => false);
export const clip = () => { if (!pc) throw new Error('Combining shapes is not ready yet. Try again in a moment.'); return pc; };
