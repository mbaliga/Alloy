// Builds parts with the shared kernel (packages/kernel) and remembers them: a change rebuilds only the parts whose steps changed.
import { build } from '../../packages/kernel/src/kernel.js';
import { partsOf } from './parts.js';

const strip = (f) => JSON.stringify(f, (k, v) => (k === 'id' || k === 'name' || k === 'profile' ? undefined : v));
export function createSolids(wasm) {
  const cache = new Map(); // key -> { sig, res, part }
  /** Returns { bodies: [{ key, id, el, mat, role, mesh, bbox, volume, manifold }], errors: [{ id, message }], built, kept } */
  function update(model) {
    const bodies = [], errors = [], live = new Set(); let built = 0, kept = 0;
    for (const o of model.items) {
      let parts; try { parts = partsOf(model, o); } catch (e) { errors.push({ id: o.id, message: String(e.message || e) }); continue; }
      for (const p of parts) {
        live.add(p.key); const sig = strip(p.features); let c = cache.get(p.key);
        if (!c || c.sig !== sig) {
          c?.res.dispose(); const res = build({ params: [], features: p.features, assets: p.assets || {}, bodies: {}, settings: { detail: 32 } }, wasm); built++;
          const bad = Object.values(res.status).find((s) => !s.ok); c = { sig, res, error: bad?.error }; cache.set(p.key, c);
        } else kept++;
        if (c.error) errors.push({ id: o.id, message: c.error });
        const b = c.res.bodies[0]; if (b) bodies.push({ ...p, features: undefined, mesh: b.mesh, bbox: b.bbox, volume: b.volume, manifold: b.manifold, sig });
      }
    }
    for (const [k, c] of cache) if (!live.has(k)) { c.res.dispose(); cache.delete(k); }
    return { bodies, errors, built, kept };
  }
  return { update, dispose() { for (const c of cache.values()) c.res.dispose(); cache.clear(); } };
}
