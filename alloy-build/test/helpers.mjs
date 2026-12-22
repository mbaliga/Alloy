import Module from 'manifold-3d/manifold.js';
import { resolve } from '../src/resolve.js';
import { createSolids } from '../src/solids.js';
export const wasm = await Module(); wasm.setup();
/** Resolve and build a document. */
export function make(doc) { const model = resolve(doc, wasm), solids = createSolids(wasm), r = solids.update(model); return { model, solids, ...r, body: (k) => r.bodies.find((b) => b.key === k) }; }
export const near = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
