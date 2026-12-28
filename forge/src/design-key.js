// One rule for "is this result for this design": a result, a report or a verdict belongs to the design it was worked out on, and to no other. Two ways to ask:
//   exact     the runner's inputs hash (analysis/runner.js current()): the stored result of these very inputs, or null. Reports, exports and scorecard rows use it.
//   at once   designKey(): a quick name for the design as it is on screen (every finished body's mesh, the board, materials, loads, settings of the packages). A pane keeps
//             the key beside what it shows; another key means it is not shown as current. It can only be too careful: a change that does not matter to an
//             analysis gives another key too, and the pane then asks the runner for the stored result.
import { docHash } from '../../packages/core/src/analysis/risk-history.js';
import { TE_ID, ventsAreManual } from '../../packages/core/src/vents.js';
import { withDefaults } from '../../packages/core/src/analysis/defaults.js';

const seen = new WeakMap(); // mesh positions -> fingerprint (a build's arrays never change)
const mix = (h, a) => { const w = a.buffer && a.byteOffset % 4 === 0 && a.BYTES_PER_ELEMENT >= 4 ? new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2) : null; if (w) for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w[i], 16777619); else for (const v of a) for (const c of String(v)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h; };
/** A fingerprint of the finished bodies: names, and every vertex and triangle. A hole that moves changes it though the volume stays. */
export function buildKey(build) {
  return ((build && build.bodies) || []).map((b) => {
    const m = b.mesh || b.view; if (!m || !m.pos) return `${b.name}:${b.volume || 0}`;
    let k = seen.get(m.pos); if (k === undefined) { k = `${(mix(2166136261, m.pos) >>> 0).toString(36)}.${m.idx ? (mix(16777619, m.idx) >>> 0).toString(36) : ''}.${m.pos.length}`; seen.set(m.pos, k); }
    return `${b.name}:${k}${b.ghost ? ':ghost' : ''}`;
  }).join('|');
}
const LOOKS = ['color', 'hidden', 'locked']; // how a body is drawn, and what may be edited: no part of any answer
/**
 * The design as it is now, in one short string. Left out: names of steps, locks, colours, units, the limits the checks compare with, and which packages are switched on (what
 * one of them does to the shape is in the meshes). What nothing was set for counts as the assumed default a run uses, so writing that default down changes nothing.
 */
export function designKey(P, build) {
  const { units, ...settings } = P.settings || {}, strip = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));
  const bodies = Object.fromEntries(Object.entries(P.bodies || {}).map(([n, b]) => [n, strip(b, LOOKS)]).filter(([, b]) => Object.keys(b).length));
  const assets = Object.fromEntries(Object.entries(P.assets || {}).map(([n, a]) => [n, a && { name: a.name, kind: a.kind, tris: a.tris, bbox: a.bbox, parts: a.parts }])); // without the file itself
  const ext = { ...(P.ext || {}) }, te = ext[TE_ID]; if (te && te.vents_source !== 'manual' && !ventsAreManual(te)) ext[TE_ID] = strip(te, ['vents', 'vents_source', 'vents_skipped']); // read off the steps and the bodies, which are both here
  let Q = { ...P, ext, settings, bodies, assets, features: (P.features || []).map((f) => strip(f, ['name', 'locked'])), extensions: [] };
  try { Q = withDefaults(Q, build).project; } catch (_) { /* no conditions to fill */ }
  return `${docHash(Q)}#${buildKey(build)}`;
}
