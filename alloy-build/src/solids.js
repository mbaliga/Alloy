// Builds parts with the shared kernel (packages/kernel) and remembers them: a change rebuilds only the parts whose steps changed.
import { build } from '../../packages/kernel/src/kernel.js';
import { partsOf } from './parts.js';
import { TYPES, partName, inLine } from './doc.js';

const LABEL = (o, part) => (part ? `Part of ${inLine(o)}` : partName(o));
/** Parts that are in the building but have no shape: [{ id, label, why }]. Every file that leaves Build names them (missing in resolve.js). */
function unbuilt(model, bodies, errors) {
  const out = new Map(); for (const e of errors) if (!out.has(e.id)) { const o = model.byId.get(e.id); out.set(e.id, { id: e.id, label: LABEL(o, bodies.some((b) => b.id === e.id)), why: e.message }); }
  for (const o of model.items) if (o.empty && !out.has(o.id)) out.set(o.id, { id: o.id, label: LABEL(o), why: o.type === 'railing' ? 'Its stair has no level above' : 'It has no walls to follow yet' }); return [...out.values()];
}
/** Said where the kernel refuses a shape. Its own words speak of sketches and bodies, which nobody here has seen. */
const refused = (o) => `This ${TYPES[o.type].label.toLowerCase()} cannot be made with these sizes. Change one of them, or undo the last step`;
const strip = (f) => JSON.stringify(f, (k, v) => (k === 'id' || k === 'name' || k === 'profile' ? undefined : v));
export function createSolids(wasm) {
  const cache = new Map(); // key -> { sig, res, part }
  /** Returns { bodies: [{ key, id, el, mat, role, mesh, bbox, volume, manifold }], errors: [{ id, message }], built, kept } */
  function update(model) {
    const bodies = [], errors = [], live = new Set(); let built = 0, kept = 0;
    for (const o of model.items) {
      let parts; try { parts = partsOf(model, o); } catch (e) { errors.push({ id: o.id, message: String(e.message || e) }); continue; }
      for (const p of parts) {
        if (p.error) { errors.push({ id: o.id, message: p.error }); continue; }
        live.add(p.key); const sig = strip(p.features); let c = cache.get(p.key);
        if (!c || c.sig !== sig) {
          c?.res.dispose(); const res = build({ params: [], features: p.features, assets: p.assets || {}, bodies: {}, settings: { detail: 32 } }, wasm); built++;
          const main = p.features.find((f) => f.body !== 'Sketches')?.body, bad = Object.values(res.status).filter((s) => !s.ok), gone = bad.some((s) => /leaves nothing of (\w+)/.exec(String(s.error))?.[1] === main); // cut away whole: that is no fault, the part is just not there
          c = { sig, res, gone, error: bad.find((s) => !gone || !String(s.error).includes('leaves nothing of'))?.error }; cache.set(p.key, c);
        } else kept++;
        if (c.error) errors.push({ id: o.id, message: refused(o) });
        const b = c.gone ? null : c.res.bodies[0]; if (b) bodies.push({ ...p, features: undefined, mesh: b.mesh, bbox: b.bbox, volume: b.volume, manifold: b.manifold, sig });
      }
    }
    for (const [k, c] of cache) if (!live.has(k)) { c.res.dispose(); cache.delete(k); }
    model.unbuilt = unbuilt(model, bodies, errors); model.solid = { bodies, wasm }; return { bodies, errors, built, kept };
  }
  return { update, dispose() { for (const c of cache.values()) c.res.dispose(); cache.clear(); } };
}
