// A case is made round the parts, so its wall, the space round the parts and the way it closes are not numbers to swap in place: its outside was worked out from them. Typed in the
// Inspector they go through the same op as everywhere else (design_enclosure), so the case, the vents and what sits on its faces follow. An expression stays in the field.
import { applyOps } from '../../packages/core/src/model.js';
import { makeScope } from '../../packages/core/src/expr.js';
import { boxFaces } from '../../packages/core/src/box-faces.js';

export const FITTED = new Set(['wall', 'clearance', 'architecture', 'style', 'fastener', 'cap']);
const NUMBER = new Set(['wall', 'clearance']);
/** What a refit has to tell the person, out of the log of its ops: what was replaced, what is built another way than was asked, and the steps that moved with the case. */
export const refitNotes = (log) => log.filter((l) => /^~ (?:check "|moved|replaced: |wall raised|the screws stay|no screws: )/.test(l)).map((l) => l.replace(/^~ (?:replaced: )?/, '')).map((l) => l[0].toUpperCase() + l.slice(1)).filter((l, i, a) => a.indexOf(l) === i);
/** The shell and the lid of the plain box are made from the same sizes: one of them typed in either is that size, so the other part follows and the lid still closes. */
function setBoxField(P, f, key, value, i) {
  if (!/^(?:shell_box|box)$/.test(f.type) || f.op !== 'add') return null; const now = String(i == null ? f[key] : (f[key] || [])[i]).trim(), text = String(value).trim(), par = (P.params || []).find((p) => p.name === now);
  if (!par || text === now || !/^(?:size|wall|floor|radius)$/.test(key) || !boxFaces(P) || !boxFaces(P).bodies.includes(f.body)) return null;
  const r = applyOps(P, [{ op: 'set_param', name: now, expr: text }], { actor: 'user' }); return { project: r.project, notes: refitNotes(r.log) };
}
/** setCaseField(project, featureId, key, value, i) -> { project, notes: [...] } | null when the field is an ordinary one (or the case was not made round an imported board). i: which of the three numbers of a size. Throws like applyOps. */
export function setCaseField(P, id, key, value, i) {
  const f = (P.features || []).find((x) => x.id === id), box = f && setBoxField(P, f, key, value, i); if (box) return box; if (!f || f.type !== 'enclosure' || !FITTED.has(key)) return null;
  const asset = Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly').pop(); if (!asset || !((P.pcb && P.pcb.components) || []).length) return null;
  const text = String(value).trim(), v = NUMBER.has(key) ? +(+makeScope(P.params).ev(text)).toFixed(4) : value;
  if (key === 'cap' && v === f.cap) return { project: P, notes: [] };
  const r = applyOps(P, [{ op: 'design_enclosure', asset, [key]: v }], { actor: 'user' }), g = r.project.features.find((x) => x.type === 'enclosure');
  if (NUMBER.has(key) && Number(text) !== v && Math.abs(Number(g[key]) - v) < 1e-9) g[key] = text; // "skin * 2" keeps its link to the parameter, unless the case had to be built another way
  const same = !(key === 'wall') && Number(g.wall) === Number(f.wall); return { project: r.project, notes: refitNotes(r.log).filter((l) => !(same && /^Wall raised/.test(l))) }; // said when it is raised, not at every change after it
}
