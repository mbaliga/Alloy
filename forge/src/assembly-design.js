// From an imported assembly to an enclosure in one step: guess the orientation, the board and the parts that matter, then
// generate the keep-outs and the enclosure feature. Pure functions over the document (Node-testable). Every guess is a normal
// edit of the document (orientation on the asset, tags on the parts, a pcb block, an enclosure feature), so it can be undone and
// corrected by hand; nothing here is hidden state. It is a heuristic and says what it decided.
import { clone, emptyAnalysis, defaultFeature } from './model.js';
import { orientOf, orientBox, turn, IDENTITY } from './assembly.js';
import { pcbFromTags } from './pcb-tags.js';
import { autoSpec } from '../templates/pcb-enclosure/index.js';
import { levelOf, compactState, maxLevel, compactMeta, levelLabel, LEVEL_DEFAULTS, limitsText } from './compact.js';
import { portOverride, withPartClearance, PORT_PAD } from './part-overrides.js';
import { edgeDir, boardOf, staysInside } from './port-edges.js';
import { partTypeOf, growOpening, withTypeRoom } from './part-types.js'; // E7: parts with meaning
import { syncVents, TE_ID } from './vents.js';
import { effAsset, live } from './part-ops.js';
import { partLabel } from './labels.js';
import { ASSUMED_POWER_W, seedOps, applySeed } from './analysis/defaults.js';
import { ARCHITECTURES, sizeClamshell, fitClamshellVents, CLAM } from './clamshell-design.js'; // E3: the two-part case
import { sizeSnap } from './snap-design.js'; // E4: snap-fit halves
import { sizeSlide } from './slide-design.js'; // E4: sliding lid
import { SLIDE } from '../templates/pcb-enclosure/slide.js';
import { reapplyStyle } from './ext/templates.js'; // E8: a style pack keeps its corners when the enclosure is redesigned

/** E4: the two other two-part cases; each is built at the normal size with walls of at least minWall (the clamshell's rule is below, as it was). */
const ARCH_E4 = { snap: { minWall: CLAM.minWall, label: 'snap-fit', why: 'its lip and snap hooks need', wallWhy: "the snap-fit's lip and groove each take half of it" },
  slide: { minWall: SLIDE.minWall, label: 'slide lid', why: 'its rails and grooves need', wallWhy: 'the slide lid\'s groove takes 1 mm of the side wall and the rail over it keeps 1 mm' } };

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
export function guessOrient(asset0) {
  const asset = { ...effAsset(asset0), parts: effAsset(asset0).parts.filter(live) }, parts = asset.parts, bi = findBoard(parts); // deleted solids do not count, moved ones are where they were moved to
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
  const M = orientOf(asset), all = effAsset(asset).parts, map = all.map((_, k) => k).filter((k) => live(all[k])); // deleted solids are not looked at; indexes are mapped back at the end
  const parts = map.map((k) => ({ ...all[k], bbox: orientBox(all[k].bbox, M) }));
  const bi = findBoard(parts), tags = parts.map(() => '');
  const back = (r) => ({ ...r, tags: all.map((_, k) => (map.indexOf(k) >= 0 ? r.tags[map.indexOf(k)] : '')), board: r.board >= 0 ? map[r.board] : -1 });
  if (bi < 0) return back({ tags, board: -1, components: 0, cases: 0, ignored: parts.length });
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
  return back({ tags, board: bi, components: used.length, cases: caseIdx.length, ignored: parts.length - 1 - used.length - caseIdx.length });
}

const STYLES = ['monolith', 'bullet', 'cell'];
/** Board heat assumed when an imported assembly says nothing about power (shown as "assumed" in the log, the Conditions and every result verdict). */
export { ASSUMED_POWER_W };

/** What the board came in: the envelope (in the enclosure frame) and the plastic of the parts tagged "original case". null when there is none. */
export function originalCase(asset) {
  const M = orientOf(asset), cs = effAsset(asset).parts.filter((p) => p.tag === 'case');
  if (!cs.length) return null;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of cs) { const b = orientBox(p.bbox, M); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.min[k]); mx[k] = Math.max(mx[k], b.max[k]); } }
  return { parts: cs.length, envelope_mm: [0, 1, 2].map((k) => Math.round((mx[k] - mn[k]) * 10) / 10), min: mn, max: mx, plastic_mm3: cs.reduce((a, p) => a + (p.vol || 0), 0) };
}

/**
 * Hole cut-outs for the connectors. A component whose box reaches within `edge` mm of the board's outline on a side gets a box through the
 * wall on that side: the part's own cross-section plus `pad`, from `deep` mm inside its end to `out` mm beyond the outside of the wall.
 * On the rear (+x) end the hole also goes through the cap (cutout flag cap: true). Returns { cutouts, names, removed, dirs } (dirs: the side each opening faces, '+z' ...).
 */
export function portCutouts(pcb, wall, clearance, { edge = 1.0, pad: pad0 = PORT_PAD, deep = 2.0, out = 3.0 } = {}) {
  const comps = pcb.components || [], board = boardOf(pcb);
  if (!board) return { cutouts: [], names: [], removed: [], dirs: {} };
  const [bx0, , , , bz0, bz1] = board.box, cutouts = [], names = [], removed = [], dirs = {}, reach = clearance + wall + out;
  const xRear = Math.max(...comps.filter((x) => x.insert === 'rear' && x.box).map((x) => x.box[1]), 0) + clearance + wall; // where the cap's outer face is (generate.js frameOf)
  for (const comp of comps) {
    if (comp === board || comp.role === 'board' || !comp.box) continue;
    const [x0, x1, y0, y1, z0, z1] = comp.box;
    const ov = portOverride(pcb, comp.name) || {}, pad = Number.isFinite(+ov.pad) ? +ov.pad : pad0, sh = Array.isArray(ov.shift) ? ov.shift.map(Number) : [0, 0, 0]; // per-part override (set_port): size and offset of this opening
    const dir = edgeDir(comp.box, board.box, edge); if (!dir || staysInside(pcb, comp)) continue; // E7: a connector that stays inside gets no opening
    let box, through = false;
    if (dir === '+z') box = [r2(x0 - pad), r2(x1 + pad), r2(y0 - pad), r2(y1 + pad), r2(z1 - deep), r2(Math.max(bz1, z1) + reach)];
    else if (dir === '-z') box = [r2(x0 - pad), r2(x1 + pad), r2(y0 - pad), r2(y1 + pad), r2(Math.min(bz0, z0) - reach), r2(z0 + deep)];
    else if (dir === '-x') box = [r2(Math.min(bx0, x0) - reach - 12), r2(x0 + deep), r2(y0 - pad), r2(y1 + pad), r2(z0 - pad), r2(z1 + pad)];
    else { box = [r2(x1 - deep), r2(Math.max(x1, xRear) + out + 1), r2(y0 - pad), r2(y1 + pad), r2(z0 - pad), r2(z1 + pad)]; through = true; } // '+x': the rear is the cap: the hole goes through the cap and its rim
    const pt = partTypeOf(pcb, comp.name); if (pt) box = growOpening(pcb, comp, pt, dir, box); // E7: a tagged connector's opening passes its plug with clearance
    dirs[comp.name] = dir;
    if (ov.remove) { removed.push(comp.name); continue; }
    if (sh.some((v) => v)) box = box.map((v, i) => r2(v + (sh[i >> 1] || 0)));
    cutouts.push({ name: 'port: ' + comp.name, shape: 'box', box, ...(through ? { cap: true } : {}) });
    names.push(comp.name);
  }
  return { cutouts, names, removed, dirs };
}
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * Design an enclosure around an assembly.
 * opts: { style, wall, clearance (the space around every part, mm), textureDensity, orient: 'auto'|'keep', retag: bool,
 *         fastener, cap, power_W (heat of the board, for the analyses),
 *         compact: 0 | 1 | 2 | 'normal' | 'compact' | 'tightest' (how tight the shell hugs the parts, src/compact.js; omitted = what the enclosure has),
 *         step: +1 | -1 (one level tighter or looser than the enclosure now), screws: bool (keep the cap screws at the compact levels),
 *         limit: { level, why } (set by the exact-check guard when a level failed: the board cannot go that tight) }.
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
  let wall = num(opts.wall, undefined, 0.8, 6, 'wall'); const clearance = num(opts.clearance, undefined, 0, 10, 'clearance');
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
    log.push(`tagged the board, ${g.components} component${g.components === 1 ? '' : 's'}${g.cases ? `, ${g.cases} part${g.cases === 1 ? '' : 's'} as the original case` : ''}; ${g.ignored} small part${g.ignored === 1 ? '' : 's'} left untagged`);
  }
  // 3. keep-outs and the enclosure feature
  const r = pcbFromTags(P, id, { addFeature: false });
  P = r.project; delete P.pcb.stale; // a fresh fit from the parts as they are now: nothing is out of date any more
  if (!r.components) throw new Error('nothing is tagged as a board or component');
  // compaction level: asked (compact), stepped (step) from what the enclosure has, or what it has already. A level other than 0 brings its own
  // wall and clearance (1.2 / 0.2 mm) unless they were asked for.
  const f0 = P.features.find((x) => x.type === 'enclosure');
  const st0 = compactState(P);
  let level = opts.compact != null ? levelOf(opts.compact) : null;
  if (opts.compact != null && level == null) throw new Error('compact must be 0 (normal), 1 (compact) or 2 (tightest)');
  let atFloor = false;
  if (opts.step != null) {
    const s = Number(opts.step); if (!Number.isFinite(s) || s === 0) throw new Error('step must be +1 (tighter) or -1 (looser)');
    const cur = level ?? (st0 ? st0.level : 0), top = maxLevel(st0), want = cur + (s > 0 ? 1 : -1);
    level = Math.max(0, Math.min(top, want)); atFloor = s > 0 && want > top;
  }
  // architecture: asked, else what the enclosure has, else the sleeve (the default). A clamshell is built at the normal level: its lip and
  // screw bosses need 1.6 mm walls, which the compact levels do not have.
  const arch = opts.architecture != null ? String(opts.architecture) : (f0 && f0.architecture) || 'sleeve';
  if (!ARCHITECTURES.includes(arch)) throw new Error(`architecture must be one of ${ARCHITECTURES.join(', ')}`);
  if (arch === 'clamshell' && level != null && level > 0) { log.push(`clamshell: built at the normal size, not ${levelLabel(level)}: its lip and screw bosses need ${CLAM.minWall} mm walls`); level = 0; atFloor = false; }
  if (arch === 'clamshell' && level == null && st0 && st0.level > 0) level = 0;
  const e4 = Object.hasOwn(ARCH_E4, arch) ? ARCH_E4[arch] : null;
  if (e4 && level != null && level > 0) { log.push(`${e4.label}: built at the normal size, not ${levelLabel(level)}: ${e4.why} ${e4.minWall} mm walls`); level = 0; atFloor = false; }
  if (e4 && level == null && st0 && st0.level > 0) level = 0;
  const explicitLevel = level != null;
  if (level == null) level = st0 ? st0.level : 0;
  const D = LEVEL_DEFAULTS[level];
  // wall and clearance: what was asked, else the level's (when a level was asked), else what the enclosure already has, else the defaults.
  // The wall floor is 1.2 mm, the thinnest that prints reliably; the exact check itself only needs clearance + 1.0 mm around a part.
  if (wall != null && wall < 1.2) { wall = 1.2; log.push('wall raised to 1.2 mm: the thinnest wall that prints reliably'); }
  let w = wall ?? (explicitLevel ? D.wall : f0 && Number.isFinite(+f0.wall) ? +f0.wall : D.wall);
  if (arch === 'clamshell' && w < CLAM.minWall) { log.push(`wall raised to ${CLAM.minWall} mm: the clamshell's lip and groove each take half of it`); w = CLAM.minWall; }
  if (e4 && w < e4.minWall) { log.push(`wall raised to ${e4.minWall} mm: ${e4.wallWhy}`); w = e4.minWall; }
  const c = clearance ?? (explicitLevel ? D.clearance : f0 && Number.isFinite(+f0.clearance) ? +f0.clearance : D.clearance);
  const style = opts.style || (f0 && f0.style) || 'monolith';
  const fastener = opts.fastener || (f0 && f0.fastener) || 'M2', screws = opts.screws != null ? !!opts.screws : !!(f0 && f0.spec && f0.spec.compact && f0.spec.compact.screws);
  const spec = autoSpec(withTypeRoom(withPartClearance(P.pcb)), { wall: w, clearance: c, level, screws, fastener }); // E7: room for an internal connector's plug and a pouch's swelling
  const meta = compactMeta(P.pcb, { level, wall: w, clearance: c, style, screws, fastener });
  if (opts.limit && Number.isFinite(+opts.limit.level)) meta.limit = { level: +opts.limit.level, why: String(opts.limit.why || '').slice(0, 300) };
  spec.compact = meta;
  if (level > 0) {
    log.push(`${levelLabel(level)}: ${w} mm walls${level >= 2 ? ` (${meta.minWall} mm where a wall hugs a part)` : ''}, ${c} mm around the parts; expected ${meta.predicted_mm.join(' x ')} mm (${meta.predicted_cm3} cm3), the smallest under Forge's rules is about ${meta.floor_cm3} cm3`);
    if (!meta.screws) log.push('cap: push fit, no screw bosses at this size (a wall this thin cannot hold a screw); add glue or tape, or ask for "with screws"');
    if (style === 'bullet') log.push(`tapered body: the snout adds ${meta.nose_mm} mm of length in front of the board (shortened from 12 mm at this level); a straight body is the compact one`);
  }
  if (atFloor) log.push(`already at the smallest under Forge's rules (${levelLabel(level)}): ${limitsText(meta, P.pcb)}`);
  // openings for the connectors: a part that reaches the board's edge gets a hole through the wall on that side, a little larger than the part
  const ports = portCutouts(P.pcb, w, c); P.pcb.cutouts = [...(P.pcb.cutouts || []).filter((x) => !/^port:/.test(x.name || '')), ...ports.cutouts];
  if (ports.removed.length) log.push(`ports closed on request: ${ports.removed.join(', ')}`);
  if (ports.cutouts.length) log.push(`ports: ${ports.cutouts.length} opening${ports.cutouts.length === 1 ? '' : 's'} (${ports.names.map((n) => { const l = partLabel(n.replace(/\s*\(.*$/, '')).text; return ports.dirs[n] === '+x' ? l + ' on the rear, through the cap' : l; }).join(', ')})`);
  let clam = null;
  if (arch === 'clamshell') { clam = sizeClamshell(P, id, spec, P.pcb, { wall: w, clearance: c, fastener, style }); log.push(...clam.log); }
  if (arch === 'snap') { clam = sizeSnap(P, spec, P.pcb, { wall: w, clearance: c, style, body: (f0 && f0.body) || 'Shell' }); log.push(...clam.log); }
  if (arch === 'slide') { clam = sizeSlide(P, spec, P.pcb, { wall: w, clearance: c, style }); log.push(...clam.log); }
  const oc = originalCase(a); if (oc && oc.plastic_mm3) { spec.referencePlasticMm3 = oc.plastic_mm3; log.push(`original case: ${oc.envelope_mm.join(' × ')} mm, ${(oc.plastic_mm3 / 1000).toFixed(1)} cm³ of plastic, kept as a ghost to compare against`); }
  let f = P.features.find((x) => x.type === 'enclosure');
  const set = { ...(opts.style ? { style: opts.style } : {}), wall: String(w), clearance: String(c),
    ...(opts.textureDensity != null ? { textureDensity: String(num(opts.textureDensity, 1, 0.3, 3, 'textureDensity')) } : {}), ...(opts.fastener ? { fastener: opts.fastener } : {}), ...(opts.cap ? { cap: opts.cap } : (!f || f.cap !== 'none') ? { cap: level > 0 && !meta.screws ? 'push-fit' : 'plug-screws' } : {}) }; // the feature says what is built: no screw bosses, no screws
  // the cell pattern is a recess in the wall: at the compact levels it is made shallower so 0.6 mm of wall is left under it
  const prevDepth = f && f.spec && f.spec.compact && f.spec.compact.textureDepth;
  if (level > 0) { const d = Math.max(0.2, Math.min(0.7, Math.floor((meta.minWall - 0.6) * 20) / 20)); meta.textureDepth = d; if (d < 0.7 || prevDepth) set.textureDepth = String(d); if (style === 'cell' && d < 0.7) log.push(`cell pattern ${d} mm deep, so 0.6 mm of wall is left under it`); }
  else if (prevDepth) set.textureDepth = '0.7';
  if (opts.architecture != null || (f && f.architecture)) set.architecture = arch; // written only when asked or already there: a sleeve made before E3 stays as it was
  if (f) { Object.assign(f, set, { spec }); log.push(`updated the enclosure "${f.name}"`); const sp = reapplyStyle(f); if (sp) log.push(sp); }
  else { f = { id: 'f' + Date.now().toString(36), type: 'enclosure', name: 'PCB enclosure', body: 'Shell', capBody: 'Cap', op: 'add', style: 'monolith', wall: '1.6', clearance: '0.3', cap: 'plug-screws', fastener: 'M2', textureDensity: '1', textureDepth: '0.7', textureGap: '1.1', textureSeed: '11', ...set, spec }; P.features.push(f); log.push('added a PCB enclosure'); }
  // the feature says what is built: a push-fit cap has no screws, so it carries no fastener size (it comes back when screws do)
  if (f.cap === 'push-fit') delete f.fastener; else if (f.cap !== 'none' && !f.fastener) f.fastener = fastener;
  P.settings.kernel = 'occt';
  // 4. heat for the analyses
  const board = (P.pcb.components || []).find((c) => c.role === 'board' && c.source === id);
  if (opts.power_W != null && board) {
    const w = num(opts.power_W, 0, 0, 500, 'power_W');
    P.analysis = P.analysis || emptyAnalysis();
    const c = P.analysis.conditions; c.heat = (c.heat || []).filter((x) => x.id !== 'board'); if (w > 0) c.heat.push({ id: 'board', target: { pcb: board.name }, power_W: w });
    log.push(w > 0 ? `heat: ${w} W on the board` : 'heat: none');
  }
  // 5. analysis defaults, so the heat, airflow and strength analyses work the moment the enclosure exists (a person can change all of it under Analyze).
  P.analysis = P.analysis || emptyAnalysis(); P.ext = P.ext || {};
  const cond = P.analysis.conditions;
  if (opts.power_W == null && board && a.power_W > 0 && !(cond.heat || []).some((x) => x.id === 'board')) { cond.heat = [...(cond.heat || []), { id: 'board', target: { pcb: board.name }, power_W: a.power_W }]; log.push(`heat: ${a.power_W} W on the board (assumed)`); }
  // no power information at all (a STEP carries none): do not leave 0 W, which would show a clean 25 °C pass. Assume 1 W on the board, flagged "assumed" everywhere it shows.
  if (board && opts.power_W == null && !(cond.heat || []).some((x) => x.power_W > 0)) { cond.heat = [...(cond.heat || []).filter((x) => x.id !== 'board'), { id: 'board', target: { pcb: board.name }, power_W: ASSUMED_POWER_W, assumed: true }]; log.push(`heat: ${ASSUMED_POWER_W.toFixed(1)} W on the board, ASSUMED (the file has no power information); change it under Analyze > Conditions or tell me the real watts`); }
  // gravity, airflow mode, the fixed base, the drop preset and the duty preset: the shared labelled defaults (analysis/defaults.js), only where nothing is set
  const seed = seedOps(P, null); if (seed.ops.some((o) => o.op === 'set_ambient')) log.push('gravity: the board lies flat (down is -y in the enclosure frame)');
  const keep = seed.ops.filter((o) => !(o.op === 'set_condition' && o.list === 'heat')); applySeed(P, keep); for (const n of seed.notes) if (n.kind !== 'heat') log.push(`${n.kind === 'airflow' ? 'airflow' : n.kind === 'duty' ? 'fatigue' : 'strength'}: ${n.text}, ASSUMED`);
  // 6. vents: a row of slots through the top, over the board, sized from the board heat (the heat analysis then has an opening to report)
  P.features = P.features.filter((x) => !(x.type === 'slot' && /^Vents/.test(x.name || '') && x.auto));
  const watts = (cond.heat || []).reduce((t, x) => t + (x.power_W || 0), 0);
  const wantVents = opts.vents === false ? 0 : opts.vents === true ? Math.max(5, Math.min(12, Math.round(watts * 4) || 6)) : Number.isFinite(+opts.vents) && +opts.vents > 0 ? Math.min(12, Math.round(+opts.vents)) : (opts.vents == null && watts > 0 ? Math.max(5, Math.min(12, Math.round(watts * 4))) : 0);
  if (P.ext && P.ext[TE_ID]) { delete P.ext[TE_ID].vents; delete P.ext[TE_ID].vents_source; } // a new design resets the list; it is then measured from the features (src/vents.js)
  if (wantVents) {
    const ob = orientBox(effAsset(a).bbox, orientOf(a)), shellWall = +f.wall || 1.6, clr2 = +f.clearance || 0.3;
    const top = ob.max[1] + clr2 + shellWall, cx = (ob.min[0] + ob.max[0]) / 2, cz = (ob.min[2] + ob.max[2]) / 2, pitch = 4.6;
    const len = Math.max(8, Math.min(24, (ob.max[2] - ob.min[2]) * 0.55));
    const v = defaultFeature('slot', { name: 'Vents', body: f.body || 'Shell', op: 'cut', length: String(+len.toFixed(1)), width: '2.4', h: String(+(shellWall * 4).toFixed(1)), anchor: 'center',
      pos: [String(+(cx - pitch * (wantVents - 1) / 2).toFixed(2)), String(+(top - shellWall / 2).toFixed(2)), String(+cz.toFixed(2))], rot: ['-90', '90', '0'], pat: 'linear', patN: String(wantVents), patD: [String(pitch), '0', '0'] });
    v.auto = true;
    const { id: _id, ...rest } = v; const vl = defaultFeature('slot', { ...rest, name: 'Vents low', pos: [v.pos[0], String(+(ob.min[1] - clr2 - shellWall / 2).toFixed(2)), v.pos[2]] }); vl.auto = true;
    let fit = '';
    if (clam) { // the clamshell: the top row cuts the lid, and no slot may touch a screw or a clamp (E4: nor a snap beam and its catch)
      const yT = Math.max(...spec.stations.monolith.map((r) => r[4]), ...(spec.stations.bullet || []).map((r) => r[4]));
      const vp = arch === 'clamshell' ? clam.plan : { bolts: clam.plan.bolts || [], clamps: [...(clam.plan.clamps || []), ...(clam.plan.snaps || []).map((x) => ({ fx: x.fx, fz: x.fz }))] };
      fit = fitClamshellVents(v, vl, vp, { capBody: f.capBody || 'Cap', yTop: yT, yBottom: spec.yBottom, wall: shellWall });
    }
    if (fit === null) log.push(arch === 'clamshell' ? 'vents: none, the screws leave no room for a row of slots' : 'vents: none, the clamps and snaps leave no room for a row of slots');
    else { P.features.push(v, vl); if (fit) log.push(fit); }
  }
  if (wantVents && P.features.some((x) => x.type === 'slot' && x.auto && /^Vents/.test(x.name || ''))) {
    const v = P.features.find((x) => x.type === 'slot' && x.auto && x.name === 'Vents'), pitch = +v.patD[0];
    const sv = syncVents(P, null), rowMm2 = Math.round(sv.total_mm2 / 2);
    log.push(`vents: ${+v.patN} slots through the top and ${+v.patN} through the bottom, ${pitch} mm apart (${rowMm2} mm² each row); the heat analysis uses them`);
  }
  syncVents(P, null); // the list the heat analysis reads always equals what the vent features say (also when there are none)
  const summary = { original: oc, asset: id, style: f.style, architecture: arch, wall: +f.wall, clearance: +f.clearance, components: r.components, compact: meta, atFloor };
  return { project: P, log, summary };
}
