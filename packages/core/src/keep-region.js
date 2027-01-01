// Keep a region of the original case: pure helpers (no kernel, no DOM). The feature "keep_from" intersects named solids of an
// imported assembly with a box (in the case axes, after the asset's orientation) and unions the result into a body, so a
// mounting clamp, boss or rail interface of the old case survives in the new shell. The kernel part is in src/occt/session.js.
//   feature: { type:'keep_from', asset, part:'CASE_TOP|3', min:[e,e,e], max:[e,e,e], body:'Shell', op:'add', locked:true }
//   op:      { op:'keep_from', asset?, part:'name' | index | [names/indices], box:[x0,x1,y0,y1,z0,z1], body?, name? }
import { baseName } from './assembly.js';

export const KEEP_DEFAULT_BODY = 'Shell';
const SEP = '|';

/** The `part` field as a list of tokens. Accepts a string ('a|b'), a number, or an array of names / indices. */
export function partTokens(part) {
  const arr = Array.isArray(part) ? part : [part];
  return arr.flatMap((t) => (typeof t === 'number' ? [String(t)] : String(t ?? '').split(SEP))).map((s) => s.trim()).filter(Boolean);
}

/** Indices of the asset's parts named by `part` (exact name, then a bare integer as index, then base name). Throws when nothing matches. */
export function resolveParts(asset, part) {
  const parts = (asset && asset.parts) || [], out = new Set();
  const toks = partTokens(part);
  if (!toks.length) throw new Error('keep_from needs part: the name (or index) of the solid of the original case to keep a region of');
  for (const t of toks) {
    let hit = parts.map((p, i) => (p.name === t ? i : -1)).filter((i) => i >= 0);
    if (!hit.length && /^\d+$/.test(t) && +t < parts.length) hit = [+t];
    if (!hit.length) hit = parts.map((p, i) => (baseName(p.name) === baseName(t) ? i : -1)).filter((i) => i >= 0);
    if (!hit.length) throw new Error(`keep_from: no part "${t}" in the assembly (use a name or index from project.assets.*.largest)`);
    hit.forEach((i) => out.add(i));
  }
  return [...out].sort((a, b) => a - b);
}

/** Validate a box [x0,x1,y0,y1,z0,z1] of finite numbers with min < max. Returns it as numbers. */
export function checkBox(box) {
  if (!Array.isArray(box) || box.length !== 6 || !box.every((v) => v !== '' && v !== null && Number.isFinite(+v))) throw new Error('keep_from: box must be [x0,x1,y0,y1,z0,z1] in mm (x length, y up, z width of the case)');
  const b = box.map(Number);
  for (let k = 0; k < 3; k++) if (!(b[2 * k + 1] - b[2 * k] > 0.05)) throw new Error('keep_from: box needs x0<x1, y0<y1, z0<z1');
  return b;
}
export const boxToMinMax = (b) => ({ min: [b[0], b[2], b[4]].map(String), max: [b[1], b[3], b[5]].map(String) });
export const featureBox = (f, num) => [num(f.min[0]), num(f.max[0]), num(f.min[1]), num(f.max[1]), num(f.min[2]), num(f.max[2])];

/** The assembly asset a keep_from names (the last imported one when `asset` is omitted). */
export function pickAsset(P, id) {
  const ids = Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly');
  const aid = id || ids[ids.length - 1];
  if (!aid || !P.assets[aid]) throw new Error('keep_from: there is no imported assembly to keep a region of (Import > PCB assembly first)');
  return aid;
}

/** Feature fields for an op. Throws on a bad part or box. The feature is locked by default (the AI cannot remove or move it). */
export function keepFeatureFields(P, op) {
  const asset = pickAsset(P, op.asset), a = P.assets[asset];
  const idx = resolveParts(a, op.part), box = checkBox(op.box), names = idx.map((i) => a.parts[i].name);
  return { asset, part: names.join(SEP), ...boxToMinMax(box), body: String(op.body || ((P.features || []).find((f) => f.type === 'enclosure') || {}).body || KEEP_DEFAULT_BODY), op: 'add', locked: op.locked !== false,
    name: String(op.name || `Kept from ${names.length === 1 ? names[0] : names.length + ' case parts'}`) };
}
