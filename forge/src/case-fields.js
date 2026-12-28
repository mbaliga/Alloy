// A case is made round the parts, so its wall, the space round the parts and the way it closes are not numbers to swap in place: its outside was worked out from them. Typed in the
// Inspector they go through the same op as everywhere else (design_enclosure), so the case, the vents and what sits on its faces follow. An expression stays in the field.
import { applyOps } from '../../packages/core/src/model.js';
import { makeScope } from '../../packages/core/src/expr.js';

export const FITTED = new Set(['wall', 'clearance', 'architecture', 'style', 'fastener', 'cap']);
const NUMBER = new Set(['wall', 'clearance']);
/** What a refit has to tell the person, out of the log of its ops: what was replaced, what is built another way than was asked, and the steps that moved with the case. */
export const refitNotes = (log) => log.filter((l) => /^~ (?:check "|moved|replaced: |wall raised|the screws stay|no screws: )/.test(l)).map((l) => l.replace(/^~ (?:replaced: )?/, '')).map((l) => l[0].toUpperCase() + l.slice(1)).filter((l, i, a) => a.indexOf(l) === i);
/** setCaseField(project, featureId, key, value) -> { project, notes: [...] } | null when the field is an ordinary one (or the case was not made round an imported board). Throws like applyOps. */
export function setCaseField(P, id, key, value) {
  const f = (P.features || []).find((x) => x.id === id); if (!f || f.type !== 'enclosure' || !FITTED.has(key)) return null;
  const asset = Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly').pop(); if (!asset || !((P.pcb && P.pcb.components) || []).length) return null;
  const text = String(value).trim(), v = NUMBER.has(key) ? +(+makeScope(P.params).ev(text)).toFixed(4) : value;
  if (key === 'cap' && v === f.cap) return { project: P, notes: [] };
  const r = applyOps(P, [{ op: 'design_enclosure', asset, [key]: v }], { actor: 'user' }), g = r.project.features.find((x) => x.type === 'enclosure');
  if (NUMBER.has(key) && Number(text) !== v && Math.abs(Number(g[key]) - v) < 1e-9) g[key] = text; // "skin * 2" keeps its link to the parameter, unless the case had to be built another way
  return { project: r.project, notes: refitNotes(r.log) };
}
