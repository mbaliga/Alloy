// The device a case is made around, as points in the model's frame: imported model bodies, reference bodies and the kept parts of an assembly, moved and turned
// as the view draws them. A sketch is a drawing and is left out. Used by "Every kept part is inside" (main.js).
import { previewCache } from '../../packages/core/src/assembly.js';
import { roleOf } from '../../packages/core/src/device.js';
import { assemblyPartMesh } from './space-report.js';
import { containment, containmentApplies } from './containment.js';
import { assemblyId } from './import-review.js';

const deviceBodies = (P) => new Set(P.features.filter((f) => f.type === 'import' && !f.suppressed && f.op !== 'ref').map((f) => f.body));
/** The reference bodies that stand for a real thing: what was only sketched is none. */
export const realRefs = (R) => ((R && R.refs) || []).filter((r) => !r.sketch);
function deviceRefs(P, R) {
  const imp = deviceBodies(P), refs = [];
  for (const b of R.bodies) if (imp.has(b.name) && b.mesh) refs.push({ name: b.name, pos: b.mesh.pos });
  for (const r of realRefs(R)) if (r.mesh) refs.push({ name: r.name, pos: r.mesh.pos });
  const id = assemblyId(P), a = id && P.assets[id], pv = a && previewCache.get(id, a);
  if (pv) a.parts.forEach((p, i) => { if (pv.parts[i] && !p.deleted && ['board', 'inside'].includes(roleOf(p))) refs.push({ name: p.name, pos: assemblyPartMesh(a, pv, i).pos }); });
  return refs;
}
/**
 * The containment guard for bodies made around a device where the exact enclosure check does not apply (no enclosure feature): the device is
 * every imported model body, every reference body and the kept parts of an assembly (not the ones that stick out); the outer bodies are the other
 * printed bodies. Null when there is no device or nothing is built around it. A row like the exact check's: "Every kept part is inside".
 */
export function containCheck(P, R) {
  if (!R || !R.bodies || P.features.some((f) => f.type === 'enclosure' && !f.suppressed)) return null;
  const imp = deviceBodies(P);
  const outers = R.bodies.filter((b) => !imp.has(b.name) && !b.ghost && b.mesh && b.mesh.idx && b.mesh.idx.length).map((b) => ({ name: b.name, pos: b.mesh.pos, idx: b.mesh.idx, bbox: b.bbox }));
  if (!outers.length) return null; // nothing printed yet: nothing to check
  const refs = deviceRefs(P, R);
  if (!refs.length) return null;
  const rb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const r of refs) for (let i = 0; i < r.pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = r.pos[i + k]; if (v < rb.min[k]) rb.min[k] = v; if (v > rb.max[k]) rb.max[k] = v; }
  if (!containmentApplies(rb, outers.map((o) => o.bbox))) return null;
  const c = containment(refs, outers);
  return { id: 'contain', label: 'Every kept part is inside', severity: 'hard', pass: c.pass, detail: c.detail, items: c.names.map((n) => ({ part: n })), result: c };
}
