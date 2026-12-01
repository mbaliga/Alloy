// From an imported assembly to an enclosure in one step: guess the orientation, the board and the parts that matter, then
// generate the keep-outs and the enclosure feature. Pure functions over the document (Node-testable). Every guess is a normal
// edit of the document (orientation on the asset, tags on the parts, a pcb block, an enclosure feature), so it can be undone and
// corrected by hand; nothing here is hidden state. It is a heuristic and says what it decided.
import { clone, emptyAnalysis } from './model.js';
import { orientOf, orientBox, turn, IDENTITY } from './assembly.js';
import { pcbFromTags } from './pcb-tags.js';
import { autoSpec } from '../templates/pcb-enclosure/index.js';

const size = (b) => [0, 1, 2].map((k) => b.max[k] - b.min[k]);
const vol = (b) => size(b).reduce((a, v) => a * Math.max(v, 0.01), 1);

/** All 24 right-handed 90° orientations. */
function allOrients() {
  const seen = new Map(), q = [IDENTITY];
  while (q.length) { const m = q.pop(), k = m.join(); if (seen.has(k)) continue; seen.set(k, m); for (const a of ['x', 'y', 'z']) q.push(turn(m, a)); }
  return [...seen.values()];
}

const encloses = (a, b, tol = 0.5) => [0, 1, 2].every((k) => a.min[k] <= b.min[k] + tol && a.max[k] >= b.max[k] - tol);

/**
 * Parts that are the case the board came in: bigger than the board, covering its footprint, and either wrapping it or hollow
 * (mesh volume under 40 % of the box, so a half case or a lid counts, a solid block does not). Needs the board's index.
 */
export function findCase(parts, boardIdx) {
  if (boardIdx < 0) return [];
  const bb = parts[boardIdx].bbox, bs = size(bb), thin = bs.indexOf(Math.min(...bs)), bv = vol(bb), tol = 1;
  const covers = (p) => [0, 1, 2].filter((k) => k !== thin).every((k) => p.min[k] <= bb.min[k] + tol && p.max[k] >= bb.max[k] - tol);
  const out = [];
  parts.forEach((p, i) => {
    if (i === boardIdx || vol(p.bbox) <= bv * 2 || !covers(p.bbox)) return;
    const hollow = typeof p.vol === 'number' && p.vol > 0 && p.vol < 0.4 * vol(p.bbox);
    if (hollow || encloses(p.bbox, bb)) out.push(i);
  });
  return out;
}

/** The index of the board: the largest thin plate; else the largest part that does not wrap another. */
export function findBoard(parts) {
  let best = -1, score = 0;
  parts.forEach((p, i) => {
    const s = size(p.bbox).sort((a, b) => a - b), area = s[1] * s[2];
    const wraps = parts.some((q, j) => j !== i && vol(q.bbox) < vol(p.bbox) && encloses(p.bbox, q.bbox));
    if (s[0] / Math.max(s[2], 1e-6) < 0.1 && !wraps && area > score) { score = area; best = i; } // a PCB is a thin plate (under 1:10) and does not wrap other parts
  });
  if (best >= 0) return best;
  parts.forEach((p, i) => { const wraps = parts.some((q, j) => j !== i && vol(q.bbox) < vol(p.bbox) && encloses(p.bbox, q.bbox)); const v = vol(p.bbox); if (!wraps && v > score) { score = v; best = i; } });
  return best;
}

/**
 * The orientation that puts the board flat (thin axis = y, up), its long side along x, and the taller parts above it.
 * Returns the 9-integer matrix, or IDENTITY when there is no board to go by.
 */
export function guessOrient(asset) {
  const parts = asset.parts, bi = findBoard(parts);
  if (bi < 0) return IDENTITY;
  const caseIdx = new Set(findCase(parts, bi));
  const bb = parts[bi].bbox, others = parts.filter((_, i) => i !== bi && !caseIdx.has(i));
  const cands = [];
  for (const m of allOrients()) {
    const ob = orientBox(bb, m), s = size(ob);
    if (s[1] > s[0] + 1e-6 && s[1] > s[2] + 1e-6) continue; // thin axis must not be the longest
    if (!(s[1] <= s[0] + 1e-6 && s[1] <= s[2] + 1e-6)) continue; // y is the thin axis
    if (s[0] + 1e-6 < s[2]) continue; // x is the long side
    // components should stand above the board: volume-weighted centre of the other parts vs the board's middle
    let w = 0, cy = 0;
    for (const p of others) { const o = orientBox(p.bbox, m), v = vol(o); w += v; cy += v * ((o.min[1] + o.max[1]) / 2); }
    const above = w ? cy / w - (ob.min[1] + ob.max[1]) / 2 : 0;
    cands.push({ m, above });
  }
  if (!cands.length) return IDENTITY;
  cands.sort((a, b) => b.above - a.above);
  return cands[0].m;
}

/**
 * Tags: the board; every part that is big enough or tall enough and sits over (or reaches out of) the board footprint becomes a
 * component, so connectors that overhang an edge are kept; small passives and screws are left untagged (they fit inside the
 * clearance around the others). At most `max` components (the largest), so the enclosure still builds.
 * Works on the oriented boxes. Returns { tags: [tag per part], board, components, ignored }.
 */
export function guessTags(asset, { max = 40, minVol = 20, minHeight = 1.5, margin = 6 } = {}) {
  const M = orientOf(asset), parts = asset.parts.map((p) => ({ ...p, bbox: orientBox(p.bbox, M) }));
  const bi = findBoard(parts), tags = parts.map(() => '');
  if (bi < 0) return { tags, board: -1, components: 0, cases: 0, ignored: parts.length };
  tags[bi] = 'board';
  const caseIdx = findCase(parts, bi); for (const i of caseIdx) tags[i] = 'case';
  const bb = parts[bi].bbox, cand = [];
  parts.forEach((p, i) => {
    if (i === bi || tags[i] === 'case') return;
    const s = size(p.bbox), touches = p.bbox.max[0] > bb.min[0] - margin && p.bbox.min[0] < bb.max[0] + margin && p.bbox.max[2] > bb.min[2] - margin && p.bbox.min[2] < bb.max[2] + margin;
    if (touches && (vol(p.bbox) >= minVol || s[1] >= minHeight)) cand.push(i);
  });
  cand.sort((a, b) => vol(parts[b].bbox) - vol(parts[a].bbox));
  const used = cand.slice(0, max);
  for (const i of used) tags[i] = 'component';
  return { tags, board: bi, components: used.length, cases: caseIdx.length, ignored: parts.length - 1 - used.length - caseIdx.length };
}

const STYLES = ['monolith', 'bullet', 'cell'];

/** What the board came in: the envelope (in the enclosure frame) and the plastic of the parts tagged "original case". null when there is none. */
export function originalCase(asset) {
  const M = orientOf(asset), cs = asset.parts.filter((p) => p.tag === 'case');
  if (!cs.length) return null;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of cs) { const b = orientBox(p.bbox, M); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.min[k]); mx[k] = Math.max(mx[k], b.max[k]); } }
  return { parts: cs.length, envelope_mm: [0, 1, 2].map((k) => Math.round((mx[k] - mn[k]) * 10) / 10), min: mn, max: mx, plastic_mm3: cs.reduce((a, p) => a + (p.vol || 0), 0) };
}

/**
 * Design an enclosure around an assembly.
 * opts: { style, wall, clearance (the space around every part, mm), textureDensity, orient: 'auto'|'keep', retag: bool,
 *         fastener, cap, power_W (heat of the board, for the analyses) }.
 * Returns { project, log: [string], summary }.
 */
export function designEnclosure(project, assetId, opts = {}) {
  let P = clone(project);
  const ids = Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly');
  const id = assetId || ids[ids.length - 1];
  const a = id && P.assets[id];
  if (!a || a.kind !== 'assembly') throw new Error('there is no imported PCB assembly to design around (Import > PCB assembly first)');
  if (opts.style && !STYLES.includes(opts.style)) throw new Error(`style must be one of ${STYLES.join(', ')}`);
  const num = (v, d, lo, hi, name) => { if (v == null) return d; const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} must be between ${lo} and ${hi}`); return n; };
  const wall = num(opts.wall, undefined, 0.8, 6, 'wall'), clearance = num(opts.clearance, undefined, 0, 10, 'clearance');
  const log = [];
  // 1. orientation
  if (opts.orient !== 'keep' && (opts.orient === 'auto' || !Array.isArray(a.orient))) {
    const m = guessOrient(a);
    a.orient = m; log.push(m.join() === IDENTITY.join() ? 'orientation: kept as in the file' : 'orientation: board flat, long side along x, parts above it');
  }
  // 2. tags (only when none are set, or when asked)
  let g = null;
  if (opts.retag || !a.parts.some((p) => p.tag)) {
    g = guessTags(a);
    if (g.board < 0) throw new Error('could not find a board in the assembly; tag the solids by hand');
    a.parts.forEach((p, i) => { p.tag = g.tags[i]; });
    log.push(`tagged the board, ${g.components} component${g.components === 1 ? '' : 's'}${g.cases ? `, ${g.cases} part${g.cases === 1 ? '' : 's'} as the original case` : ''}; ${g.ignored} small part${g.ignored === 1 ? '' : 's'} left untagged (inside the clearance)`);
  }
  // 3. keep-outs and the enclosure feature
  const r = pcbFromTags(P, id, { addFeature: false });
  P = r.project;
  if (!r.components) throw new Error('nothing is tagged as a board or component');
  const spec = autoSpec(P.pcb, { wall: wall ?? 1.6, clearance: clearance ?? 0.3 });
  const oc = originalCase(a); if (oc && oc.plastic_mm3) { spec.referencePlasticMm3 = oc.plastic_mm3; log.push(`original case: ${oc.envelope_mm.join(' × ')} mm, ${(oc.plastic_mm3 / 1000).toFixed(1)} cm³ of plastic, kept as a ghost to compare against`); }
  let f = P.features.find((x) => x.type === 'enclosure');
  const set = { ...(opts.style ? { style: opts.style } : {}), ...(wall != null ? { wall: String(wall) } : {}), ...(clearance != null ? { clearance: String(clearance) } : {}),
    ...(opts.textureDensity != null ? { textureDensity: String(num(opts.textureDensity, 1, 0.3, 3, 'textureDensity')) } : {}), ...(opts.fastener ? { fastener: opts.fastener } : {}), ...(opts.cap ? { cap: opts.cap } : {}) };
  if (f) { Object.assign(f, set, { spec }); log.push(`updated the enclosure "${f.name}"`); }
  else { f = { id: 'f' + Date.now().toString(36), type: 'enclosure', name: 'PCB enclosure', body: 'Shell', capBody: 'Cap', op: 'add', style: 'monolith', wall: '1.6', clearance: '0.3', cap: 'plug-screws', fastener: 'M2', textureDensity: '1', textureDepth: '0.7', textureGap: '1.1', textureSeed: '11', ...set, spec }; P.features.push(f); log.push('added a PCB enclosure'); }
  P.settings.kernel = 'occt';
  // 4. heat for the analyses
  const board = (P.pcb.components || []).find((c) => c.role === 'board' && c.source === id);
  if (opts.power_W != null && board) {
    const w = num(opts.power_W, 0, 0, 500, 'power_W');
    P.analysis = P.analysis || emptyAnalysis();
    const c = P.analysis.conditions; c.heat = (c.heat || []).filter((x) => x.id !== 'board'); if (w > 0) c.heat.push({ id: 'board', target: { pcb: board.name }, power_W: w });
    log.push(w > 0 ? `heat: ${w} W on the board` : 'heat: none');
  }
  const summary = { original: oc, asset: id, style: f.style, wall: +f.wall, clearance: +f.clearance, components: r.components };
  return { project: P, log, summary };
}
