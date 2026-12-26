// What the Reports page measures: the enclosure and the parts inside it, as meshes for the sampled pass (src/space-report.js) and as a
// recipe for the exact pass in the OCCT worker (src/occt/session.js space). Pure: the project, the build result and the assembly preview cache.
//
//   subjectsOf(P, result)                 -> { shell: bool, case: bool, asset: id|null, caseParts: n }
//   gatherSubject(P, result, kind, pv)    -> { label, enclosure: [{ name, pos, idx }], parts: [{ name, tag, pos, idx }], exact: {...} }
//     kind 'shell': the designed Shell and Cap; the parts are the imported assembly's parts (all but the case) or the pcb block's components
//     kind 'case' : the parts tagged "original case" (and "keep original") of the imported assembly; the parts are all the others
import { boxMesh, assemblyPartMesh } from './space-report.js';
import { isLayer } from '../../packages/core/src/device.js';

const encFeature = (P) => (P.features || []).find((f) => f.type === 'enclosure' && !f.suppressed);
export const assetOf = (P) => Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly') || null;
const CASE = new Set(['case', 'keep']);

export function subjectsOf(P, result) {
  const f = encFeature(P), names = f ? [f.body || 'Shell', f.capBody].filter(Boolean) : [];
  const shell = !!(f && result && (result.bodies || []).some((b) => names.includes(b.name) && b.mesh));
  const id = assetOf(P), a = id ? P.assets[id] : null, caseParts = a ? a.parts.filter((p) => !p.deleted && CASE.has(p.tag)).length : 0;
  return { shell, case: caseParts > 0, asset: id, caseParts };
}

/** A cylinder along `axis` (x, y or z) of radius r from a0 to a1, centred at (c1, c2) on the other two axes, as a closed mesh. */
export function cylMesh(axis, r, a0, a1, c1 = 0, c2 = 0, seg = 40) {
  const pos = [], idx = [], at = (a, u, v) => (axis === 'x' ? [a, u, v] : axis === 'y' ? [u, a, v] : [u, v, a]);
  for (const a of [a0, a1]) for (let s = 0; s < seg; s++) { const t = (s / seg) * 2 * Math.PI; pos.push(...at(a, c1 + r * Math.cos(t), c2 + r * Math.sin(t))); }
  pos.push(...at(a0, c1, c2), ...at(a1, c1, c2)); const m0 = 2 * seg, m1 = 2 * seg + 1;
  for (let s = 0; s < seg; s++) { const n = (s + 1) % seg; idx.push(s, n, seg + n, s, seg + n, seg + s, m0, n, s, m1, seg + s, seg + n); }
  return { pos: Float64Array.from(pos), idx: Uint32Array.from(idx) };
}

export function gatherSubject(P, result, kind, pv) {
  const s = subjectsOf(P, result), id = s.asset, a = id ? P.assets[id] : null;
  const live = a ? a.parts.map((p, i) => ({ p, i })).filter(({ p }) => !p.deleted) : [];
  const parts = [], exact = { kind, asset: id, parts: [] };
  const addAsm = (list) => { for (const { p, i } of list) { if (!pv || !pv.parts[i]) continue; const m = assemblyPartMesh(a, pv, i); exact.parts.push({ i: parts.length, name: p.name, part: i }); parts.push({ name: p.name, tag: isLayer(p) ? 'board' : p.tag || '', ...m }); } };
  if (kind === 'case') {
    if (!s.case) throw new Error('no part is tagged as the original case');
    if (!pv) throw new Error('the imported model is not loaded yet');
    const encl = live.filter(({ p }) => CASE.has(p.tag));
    exact.enclosure = encl.map(({ i }) => i);
    addAsm(live.filter(({ p }) => !CASE.has(p.tag)));
    return { label: `Original case (${encl.length} part${encl.length === 1 ? '' : 's'})`, enclosure: encl.map(({ p, i }) => ({ name: p.name, ...assemblyPartMesh(a, pv, i) })), parts, exact };
  }
  if (!s.shell) throw new Error('there is no designed enclosure built yet');
  const f = encFeature(P), names = [f.body || 'Shell', f.capBody].filter(Boolean);
  const enclosure = result.bodies.filter((b) => names.includes(b.name) && b.mesh).map((b) => ({ name: b.name, pos: b.mesh.pos, idx: b.mesh.idx }));
  exact.bodies = enclosure.map((b) => b.name); exact.asset = null;
  if (a && pv) { exact.asset = id; addAsm(live.filter(({ p }) => !CASE.has(p.tag))); }
  else for (const c of (P.pcb && P.pcb.components) || []) {
    if (c.kind === 'cylinder' && c.cyl) { const y = c.cyl; parts.push({ name: c.name, tag: c.role === 'board' ? 'board' : 'component', ...cylMesh(y.axis || 'x', y.r, y.a0, y.a1, y.c[0], y.c[1]) }); exact.parts.push({ i: parts.length - 1, name: c.name, cyl: { axis: y.axis || 'x', r: y.r, a0: y.a0, a1: y.a1, c: y.c } }); }
    else if (Array.isArray(c.box)) { parts.push({ name: c.name, tag: c.role === 'board' ? 'board' : 'component', ...boxMesh(c.box) }); exact.parts.push({ i: parts.length - 1, name: c.name, box: c.box }); }
  }
  return { label: `New shell (${names.join(' + ')})`, enclosure, parts, exact };
}
