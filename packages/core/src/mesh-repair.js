// An imported surface that is no solid: the corners that should meet are joined, and each hole is closed with a flat patch from edge to edge. Nothing of the model itself is moved by
// more than the distance below which two points count as one. Pure: what comes out is for the person to look at, and the kernel has the last word on whether it is a solid.
import { trianglesOf } from './polygon.js';
import { openEdges, weld } from './shells.js';

/** { pos, idx, holes, closed }: the mended mesh, how many holes got a patch, and whether every edge now has a face on both sides. */
export function closeGaps(pos, idx) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const w = weld(pos, idx, Math.max(1e-4, Math.hypot(...hi.map((v, k) => v - lo[k])) * 1e-5)), V = w.pos.length / 3, seen = new Set(), tri = [];
  for (let t = 0; t < w.idx.length; t += 3) { const c = [...w.idx.subarray(t, t + 3)], key = [...c].sort((a, b) => a - b).join(); if (!seen.has(key)) { seen.add(key); tri.push(...c); } } // a face that is there twice
  const edge = new Set(); for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) edge.add(tri[t + k] * V + tri[t + (k + 1) % 3]);
  const next = new Map(); for (const key of edge) { const a = Math.floor(key / V), b = key % V; if (!edge.has(b * V + a)) (next.get(b) || next.set(b, []).get(b)).push(a); } // round a hole the other way, as its patch goes
  let holes = 0;
  for (const from of [...next.keys()]) while ((next.get(from) || []).length) {
    const loop = [from]; let at = next.get(from).pop(); while (at !== undefined && at !== from) { loop.push(at); at = (next.get(at) || []).pop(); }
    if (at === undefined || loop.length < 3) continue; tri.push(...trianglesOf(loop, w.pos)); holes++;
  }
  const out = { pos: Float32Array.from(w.pos), idx: Uint32Array.from(tri), holes }; return { ...out, closed: openEdges(out.pos, out.idx) === 0 };
}
