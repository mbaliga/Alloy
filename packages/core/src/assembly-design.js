// From an imported assembly to an enclosure in one step: guess the orientation, the board and the parts that matter, then
// generate the keep-outs and the enclosure feature. Pure functions over the document (Node-testable). Every guess is a normal
// edit of the document (orientation on the asset, tags on the parts, a pcb block, an enclosure feature), so it can be undone and
// corrected by hand; nothing here is hidden state. It is a heuristic and says what it decided.
import { sideWord, lengthWidthHeight as lwh } from './sides.js';
import { clone, emptyAnalysis, defaultFeature, featureLocked, newId } from './model.js';
import { orientOf, orientBox, turn, IDENTITY } from './assembly.js';
import { pcbFromTags } from './pcb-tags.js';
import { autoSpec } from '../templates/pcb-enclosure/index.js';
import { frameOf, stationsFor } from '../templates/pcb-enclosure/generate.js';
import { levelOf, compactState, maxLevel, TWO_PART_WALL, TIGHT_FIT, compactMeta, levelLabel, LEVEL_DEFAULTS, limitsText } from './compact.js';
import { portOverride, withPartClearance, PORT_PAD } from './part-overrides.js';
import { effAsset, live } from './part-ops.js';
import { partLabel } from './labels.js';
import { ASSUMED_POWER_W, seedOps, applySeed, boardPart } from './analysis/defaults.js';
import { kindOfPart, autoRoleOf, isBoardLayer, looksLikeCase, looksLikeBoard, looksLikeLayer, openingCutouts, openingDirs, bodyPcb, organicStations, envelopeBox, familyKey, familiesOf, the } from './device.js';
import { staysInside } from './port-edges.js';
import { partTypeOf, growOpening, withTypeRoom } from './part-types.js'; // E7: parts with meaning
import { syncVents, TE_ID } from './vents.js';
import { autoRows, recordRows, keepRows } from './vent-rows.js';
import { fieldValue, isLinked } from './expr.js';
import { caseFaces, followFaces, followLines } from './on-face.js';
import { ARCHITECTURES, sizeClamshell, fitClamshellVents, CLAM } from './clamshell-design.js'; // E3: the two-part case
import { sizeSnap } from './snap-design.js'; // E4: snap-fit halves
import { sizeSlide } from './slide-design.js'; // E4: sliding lid
import { SLIDE } from '../templates/pcb-enclosure/slide.js';
import { applyAsked, caseSize } from './enclosure-stations.js';
import { forgetShapes, carryAssembly, renumber } from './yours.js'; // the fields of a made thing that are the person's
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
const hollow = (p) => typeof p.vol === 'number' && p.vol > 0 && p.vol < 0.4 * vol(p.bbox);
const filled = (p) => typeof p.vol === 'number' && p.vol >= 0.6 * vol(p.bbox); // a solid plate: what lies inside its box is in its material, as the copper of a board is
const overlapShare = (a, b) => { let v = 1; for (let k = 0; k < 3; k++) { const o = Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]); if (o <= 0) return 0; v *= o; } return v / Math.max(Math.min(vol(a), vol(b)), 1e-9); };
const union = (list) => ({ min: [0, 1, 2].map((k) => Math.min(...list.map((b) => b.min[k]))), max: [0, 1, 2].map((k) => Math.max(...list.map((b) => b.max[k]))) });

const near = (a, b) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] + 0.3 && b.min[k] <= a.max[k] + 0.3);

/**
 * Parts that are the case the board came in. With a board: bigger than the board, covering its footprint, and either wrapping it or hollow
 * (mesh volume under 40 % of the box, so a half case or a lid counts, a solid block does not). Without one (a device): a big hollow part.
 * Either way a part whose name says case, casing, housing, shell, cover or lid counts when it is more than a speck.
 */
export function findCase(parts, boardIdx) {
  const out = new Set(), all = parts.length ? union(parts.map((p) => p.bbox)) : null, tv = all ? vol(all) : 0;
  let block = () => false; // a solid slab over the board's footprint is a part to wrap whatever it is called: the geometry wins over the name
  if (boardIdx >= 0) {
    const bb = parts[boardIdx].bbox, bs = size(bb), thin = bs.indexOf(Math.min(...bs)), bv = vol(bb), tol = 1;
    const covers = (p) => [0, 1, 2].filter((k) => k !== thin).every((k) => p.min[k] <= bb.min[k] + tol && p.max[k] >= bb.max[k] - tol);
    parts.forEach((p, i) => { if (i === boardIdx || vol(p.bbox) <= bv * 2 || !covers(p.bbox)) return; if (hollow(p) || encloses(p.bbox, bb)) out.add(i); });
    block = (p) => covers(p.bbox) && !hollow(p) && !encloses(p.bbox, bb);
  }
  parts.forEach((p, i) => {
    if (i === boardIdx || boardIdx >= 0 && looksLikeLayer(p.name)) return;
    if (looksLikeCase(p.name) && vol(p.bbox) >= 50 && !block(p)) out.add(i);
    else if (hollow(p) && vol(p.bbox) >= 0.15 * tv) out.add(i);
  });
  return [...out].sort((x, y) => x - y);
}

/**
 * Which solid is the board, and how sure that is: { index, device, why }. A board is a thin plate (under 1:10), solid (not a hollow lid), that
 * wraps no part that is a real share of it (a plate wraps a tiny part sitting in its thickness without being a case), long enough to matter next to
 * the whole assembly, and clearly the biggest plate (several plates of about the same size, side by side, are a device with no single board).
 * Names that say PCB, BOARD, FLEX, FPC or PWB win over area. `device` true means there is no convincing plate: the assembly is wrapped as a device.
 */
export function boardInfo(parts) {
  const all = parts.length ? union(parts.map((p) => p.bbox)) : null, ext = all ? Math.max(...size(all)) : 0;
  let cands = [];
  parts.forEach((p, i) => {
    const s = size(p.bbox).sort((a, b) => a - b);
    if (s[0] / Math.max(s[2], 1e-6) >= 0.1 || hollow(p) && vol(p.bbox) > 50 || looksLikeCase(p.name)) return; // a plate, solid, not named as a case
    const wraps = !filled(p) && parts.some((q, j) => j !== i && vol(q.bbox) < vol(p.bbox) && vol(q.bbox) >= 0.25 * vol(p.bbox) && encloses(p.bbox, q.bbox));
    if (wraps) return;
    cands.push({ i, area: s[1] * s[2], long: s[2], named: looksLikeBoard(p.name) });
  });
  if (cands.some((c) => c.long >= 5)) cands = cands.filter((c) => c.long >= 5); // never a speck when a real plate exists
  // a sheet of copper or solder mask covers as much as the board and is no board when something thicker lies under it
  const thin = (i) => Math.min(...size(parts[i].bbox)); cands = cands.filter((c) => thin(c.i) >= 0.15 || !cands.some((d) => d !== c && thin(d.i) >= 3 * thin(c.i) && d.area >= 0.7 * c.area && near(parts[d.i].bbox, parts[c.i].bbox)));
  if (cands.some((c) => !looksLikeLayer(parts[c.i].name))) cands = cands.filter((c) => !looksLikeLayer(parts[c.i].name)); // copper of both faces with its plated holes is as thick as the board
  if (!cands.length) return { index: -1, device: true, why: 'no thin plate that could be a board' };
  const named = cands.filter((c) => c.named), pool = named.length ? named : cands;
  pool.sort((x, y) => y.area - x.area);
  const best = pool[0];
  if (!named.length) {
    if (best.long < 0.25 * ext) return { index: -1, device: true, why: 'the biggest plate is small next to the whole assembly' };
    const rival = pool.slice(1).find((c) => c.area >= 0.7 * best.area && overlapShare(parts[c.i].bbox, parts[best.i].bbox) < 0.2);
    if (rival) return { index: -1, device: true, why: 'several plates of about the same size, none clearly the board' };
  }
  return { index: best.i, device: false, why: named.length ? 'named as a board' : 'the biggest thin plate' };
}
/** The index of the board, or -1 when the assembly is a device with no convincing plate. */
export const findBoard = (parts) => boardInfo(parts).index;

/**
 * The orientation that puts the board flat (thin axis = y, up), its long side along x, and the taller parts above it. With no board (a device),
 * the principal extents of everything that is not the old case: longest along x, thinnest along y, the heavier parts above.
 * Returns the 9-integer matrix, or IDENTITY when there is nothing to go by.
 */
export function guessOrient(asset0) {
  const asset = { ...effAsset(asset0), parts: effAsset(asset0).parts.filter(live) }, parts = asset.parts, bi = findBoard(parts); // deleted solids do not count, moved ones are where they were moved to
  const caseIdx = new Set(findCase(parts, bi));
  const others = parts.filter((_, i) => i !== bi && !caseIdx.has(i));
  if (!others.length && bi < 0) return IDENTITY;
  const ref = bi >= 0 ? parts[bi].bbox : union((others.length ? others : parts).map((p) => p.bbox));
  const cands = [];
  for (const m of allOrients()) {
    const ob = orientBox(ref, m), s = size(ob);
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
 * Tags and roles, wrap-everything: the board (when there is a convincing one), the old case, and EVERY other solid as a component to wrap
 * (named pins, switches, connectors, buttons and LEDs get the role "sticks out", the rest "inside"). Nothing is dropped for being small:
 * the enclosure keeps up to 40 keep-outs one by one and merges the rest into cluster boxes (pcb-tags.js). Works on the oriented boxes.
 * Returns { tags, roles, board, components, cases, ignored, device, why }; `device` is true when no solid is convincingly the board.
 */
export function guessTags(asset) {
  const M = orientOf(asset), all = effAsset(asset).parts, map = all.map((_, k) => k).filter((k) => live(all[k])); // deleted solids are not looked at; indexes are mapped back at the end
  const parts = map.map((k) => ({ ...all[k], bbox: orientBox(all[k].bbox, M) }));
  const bi0 = boardInfo(parts), bi = bi0.index, tags = parts.map(() => ''), roles = parts.map(() => '');
  const back = (r) => ({ ...r, tags: all.map((_, k) => (map.indexOf(k) >= 0 ? r.tags[map.indexOf(k)] : '')), roles: all.map((_, k) => (map.indexOf(k) >= 0 ? r.roles[map.indexOf(k)] : '')), board: r.board >= 0 ? map[r.board] : -1 });
  if (!parts.length) return back({ tags, roles, board: -1, components: 0, cases: 0, ignored: 0, device: true, why: 'no parts' });
  if (bi >= 0) { tags[bi] = 'board'; roles[bi] = 'board'; }
  const layer = (p) => bi >= 0 && isBoardLayer(p, parts[bi].bbox); // the copper, mask and print of a board file belong to the board
  const caseIdx = findCase(parts, bi).filter((i) => !layer(parts[i])); for (const i of caseIdx) { tags[i] = 'case'; roles[i] = 'case'; }
  let n = 0;
  parts.forEach((p, i) => { if (tags[i]) return; if (layer(p)) { roles[i] = 'layer'; return; } tags[i] = 'component'; roles[i] = autoRoleOf(p, bi >= 0 ? parts[bi].bbox : null); n++; });
  return back({ tags, roles, board: bi, components: n, cases: caseIdx.length, ignored: 0, device: bi < 0, why: bi0.why });
}
/** Write a guess onto the assembly's parts (tags, roles) and say what it decided in `asset.guess`. */
export function applyGuess(asset, g) {
  asset.parts.forEach((p, i) => { p.tag = g.tags[i] || ''; if (['sticks', 'inside', 'layer'].includes(g.roles[i])) p.role = g.roles[i]; else delete p.role; delete p.roleSet; });
  asset.guess = { board: g.board >= 0, device: !!g.device, components: g.components, cases: g.cases, why: g.why };
  return asset;
}

/**
 * A board whose file is read again under the id it has (its preview was dropped, or the file has a newer version): what was set on it and on its solids goes over to `fresh`.
 * With other solids in the file, the ones it shares with the old one keep everything and the new ones are guessed. Returns { project, said }.
 */
export function readAgain(project, id, fresh) {
  const P = clone(project), c = carryAssembly(P.assets[id], fresh), n = (k, one, more) => `${k} ${k === 1 ? one : more}`;
  if (!c.kept) { fresh = clone(fresh); fresh.orient = guessOrient(fresh); applyGuess(fresh, guessTags(fresh)); c.asset = fresh; }
  P.assets[id] = c.asset;
  // a STEP in the place of an IDF pair, or the other way round: each has its own axes, so the turn is worked out again; the drill table and the placements of an IDF board go with its file
  const other = !!project.assets[id].axes !== !!fresh.axes;
  if (other) { c.asset.orient = fresh.axes ? fresh.orient : guessOrient(c.asset); forgetShapes(P, id); } if (!fresh.axes && P.pcb && P.pcb.board && P.pcb.board.placements) delete P.pcb.board;
  const old = new Set(c.map.values()), before = project.assets[id].parts, off = (p, q) => ['min', 'max'].some((k) => p.bbox[k].some((v, i) => Math.abs(v - q.bbox[k][i]) > 0.05));
  const moved = [...c.map].filter(([i, n2]) => off(before[i], c.asset.parts[n2])).map(([, n2]) => c.asset.parts[n2].name);
  if (c.same && !moved.length && !other) return { project: P, said: `Read ${c.asset.name} again. What you set on it is as it was.` };
  if (c.kept && !c.same) { const g = guessTags(c.asset), hasBoard = c.asset.parts.some((p, i) => old.has(i) && p.tag === 'board' && !p.deleted); c.asset.parts.forEach((p, i) => { if (old.has(i)) return; p.tag = g.tags[i] === 'board' && hasBoard ? 'component' : g.tags[i] || ''; if (['sticks', 'inside', 'layer'].includes(g.roles[i])) p.role = g.roles[i]; }); }
  const pcb = P.pcb || {}, used = (pcb.components || []).some((x) => x.source === id), cased = used && P.features.some((f) => f.type === 'enclosure'); renumber(pcb, id, c.map);
  const Q = used ? pcbFromTags(P, id, { addFeature: false }).project : P, names = [...c.gone, ...c.added, ...moved]; if (cased) Q.pcb.stale = { parts: names.slice(0, 12), why: 'changed', board: false };
  const what = [c.gone.length && n(c.gone.length, 'solid is gone', 'solids are gone'), c.added.length && n(c.added.length, 'is new', 'are new'), moved.length && n(moved.length, 'has another place or size', 'have another place or size')].filter(Boolean).join(', ');
  return { project: Q, said: c.kept ? `This file differs from the one read before: ${what}. What you set on the solids they share is kept.${cased ? ' Press redesign to fit the case to it.' : ''}` : 'This is another board. It shares no solid with the one before. The tags start over.' };
}

const STYLES = ['monolith', 'bullet', 'cell', 'organic'];
const SKIN = 0.8; // mm: a wall left thinner than this beside a part's way in does not print, so it is left open
const FLUSH_KINDS = new Set(['pin']), SEEN_KINDS = new Set(['usb', 'connector', 'led']); // contacts must reach the surface; receptacles and LEDs are reached or seen through their opening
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
 * Hole cut-outs for the parts that must be reachable from outside (src/device.js openingCutouts): a part that sticks out, or any other part that is not small and reaches an
 * envelope face, gets a box through the wall on that side (its own cross-section plus the pad, from `deep` mm inside its end to `out` mm beyond the outside of the wall; through
 * the cap on the rear). The per-part overrides (set_port) apply. Returns { cutouts, names, removed, dirs } (dirs: the side each opening faces, '+z' ...).
 */
export function portCutouts(pcb, wall, clearance, opts = {}) {
  // E7: a connector that stays inside gets no opening; a tagged connector's opening passes its plug with clearance
  const grow = (p, comp, dir, box) => { const pt = partTypeOf(p, comp.name); return pt ? growOpening(p, comp, pt, dir, box) : box; };
  return openingCutouts(pcb, wall, clearance, { over: portOverride, pad: PORT_PAD, skip: staysInside, grow, ...opts });
}
const r2 = (v) => Math.round(v * 100) / 100;

/**
 * How far each Sticks-out part's tip sits inside the outer face the station table gives on the side its opening faces (mm; negative = proud of it).
 * The face is the flat extent of the sections over the part's span along x (yb / yt, zc -+ the half width, the front station); a rounded corner only
 * moves it further in. Returns { dir: largest recess on that side }, with `per`: { part name: its own recess } (not enumerable).
 */
function tipRecess(spec, style, bp, sides, c, w) {
  const ref = frameOf(bp, { clearance: c, wall: w, xRear: spec.xRear, xFront: spec.xFront });
  const st = stationsFor({ stations: spec.stations }, ref, style === 'organic' ? 'organic' : style === 'bullet' ? 'bullet' : 'monolith').slice().sort((p, q) => p.x - q.x);
  const at = (x, f) => { if (x <= st[0].x) return f(st[0]); for (let i = 1; i < st.length; i++) if (x <= st[i].x) { const t = (x - st[i - 1].x) / Math.max(st[i].x - st[i - 1].x, 1e-9); return f(st[i - 1]) + t * (f(st[i]) - f(st[i - 1])); } return f(st[st.length - 1]); };
  const out = {}, per = {}; Object.defineProperty(out, 'per', { value: per, enumerable: false });
  for (const [d, list] of Object.entries(sides)) {
    const a = 'xyz'.indexOf(d[1]), hi = d[0] === '+';
    for (const comp of list) {
      const b = comp.box, tip = b[2 * a + (hi ? 1 : 0)], xs = [0, 0.25, 0.5, 0.75, 1].map((f) => b[0] + f * (b[1] - b[0]));
      let face;
      if (a === 0) face = hi ? ref.xRear : style === 'bullet' ? spec.xFront : st[0].x;
      else if (a === 1) face = hi ? Math.max(...xs.map((x) => at(x, (s) => s.yt))) : Math.min(...xs.map((x) => at(x, (s) => s.yb)));
      else face = hi ? Math.max(...xs.map((x) => at(x, (s) => s.zc + Math.max(s.hb, s.ht)))) : Math.min(...xs.map((x) => at(x, (s) => s.zc - Math.max(s.hb, s.ht))));
      const r = hi ? face - tip : tip - face;
      out[d] = out[d] == null ? r : Math.max(out[d], r); per[comp.name] = r;
    }
  }
  return out;
}

/**
 * Design an enclosure around an assembly.
 * opts: { style, wall, clearance (the space around every part, mm), textureDensity, orient: 'auto'|'keep', retag: bool,
 *         fastener, cap, power_W (heat of the board, for the analyses),
 *         compact: 0 | 1 | 2 | 'normal' | 'compact' | 'tightest' (how tight the shell hugs the parts, src/compact.js; omitted = what the enclosure has),
 *         step: +1 | -1 (one level tighter or looser than the enclosure now; looser never takes back a wall, a clearance or a size that is larger than the next level's own), screws: bool (keep the cap screws at the compact levels),
 *         natural: 'size' (the outer size that was set goes) | 'all' (from the start again: the corners, the floor and the vents as they come, too),
 *         limit: { level, why } (set by the exact-check guard when a level failed: the board cannot go that tight) }.
 * Returns { project, log: [string], summary }.
 */
export function designEnclosure(project, assetId, opts = {}, was = null) {
  let P = clone(project);
  const ids = Object.keys(P.assets || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly');
  const id = assetId || ids[ids.length - 1];
  const a = id && P.assets[id];
  if (!a || a.kind !== 'assembly') throw new Error('there is no imported PCB assembly to design around (Import > PCB assembly first)');
  if (opts.style && !STYLES.includes(opts.style)) throw new Error(`style must be one of ${STYLES.join(', ')}`);
  if (opts.fit != null && !['tight', 'normal'].includes(opts.fit)) throw new Error('fit must be "tight" or "normal"');
  if (opts.fit && opts.compact == null && opts.step == null) opts = { ...opts, compact: opts.fit === 'tight' ? 1 : 0 }; // tight = the compact level (1.2 mm walls, 0.2 mm clearance, margins from the parts); normal = the stock one
  const num = (v, d, lo, hi, name) => { if (v == null) return d; const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} must be between ${lo} and ${hi}`); return n; };
  let wall = num(opts.wall, undefined, 0.8, 6, 'wall'); const clearance = num(opts.clearance, undefined, 0, 10, 'clearance');
  const log = [], raised = [], tell = (l) => { raised.push(l); log.push(l); }; // raised: what was asked and is built another way
  const facesBefore = was || caseFaces(project); // was: the faces before a parameter of the wall changed
  // 1. orientation
  if (opts.orient !== 'keep' && (opts.orient === 'auto' || !Array.isArray(a.orient))) {
    const m = guessOrient(a); if (orientOf(a).join() !== m.join()) forgetShapes(P, id);
    a.orient = m; log.push(m.join() === IDENTITY.join() ? 'orientation: kept as in the file' : 'orientation: board flat, long side along x, parts above it');
  }
  // 2. tags (only when none are set, or when asked): the board, the old case and every other solid as something to wrap
  let g = null;
  if (opts.retag || !a.parts.some((p) => p.tag)) {
    g = guessTags(a); const said = opts.retag ? a.parts.map((p, i) => ({ p: { ...p }, i })).filter(({ p, i }) => p.roleSet || p.face || p.locked || ((P.pcb || {}).components || []).some((x) => x.source === id && x.part === i && x.locked)) : [];
    applyGuess(a, g);
    for (const { p, i } of said) { for (const k of ['tag', 'role', 'roleSet', 'face']) if (p[k] === undefined) delete a.parts[i][k]; else a.parts[i][k] = p[k]; } // a role a person gave, and what is locked, is not guessed again
    if (said.some(({ p }) => p.tag === 'board')) a.parts.forEach((p, i) => { if (p.tag === 'board' && !said.some((s) => s.i === i)) { p.tag = 'component'; p.role = 'inside'; } });
    log.push(g.device ? `no single board found (${g.why}): wrapping the assembly as a device` : `board found (${g.why})`);
    log.push(`tagged ${g.board >= 0 ? 'the board, ' : ''}${g.components} part${g.components === 1 ? '' : 's'} to wrap${g.cases ? `, ${g.cases} part${g.cases === 1 ? '' : 's'} as the original case` : ''}`);
  }
  // from the start again: the openings that were moved, sized or closed, the room round one part and the screws go back to what Forge makes
  const afresh = opts.natural === 'all', had = afresh ? P.pcb || {} : {}, undone = [...Object.keys(had.portOverrides || {}).map((n) => `the opening for ${partLabel(n.replace(/\s*\(.*$/, '')).text}`), ...Object.keys(had.partClearance || {}).map((n) => `the room round ${partLabel(n.replace(/\s*\(.*$/, '')).text}`)];
  if (afresh && P.pcb) { delete P.pcb.portOverrides; delete P.pcb.partClearance; }
  // 3. keep-outs and the enclosure feature
  const r = pcbFromTags(P, id, { addFeature: false });
  P = r.project; delete P.pcb.stale; // a fresh fit from the parts as they are now: nothing is out of date any more
  if (!r.components) throw new Error('nothing is wrapped: every solid is the old case or left out');
  // E7 with the device roles (CR-1 merge): a part under a button cap or a light pipe is reached through that feature, so it stays inside under a
  // closed wall whatever its automatic role (an LED sticks out by default), and the cap or pipe has a wall to go through
  const covered = new Set(P.features.filter((x) => (x.type === 'button_cap' || x.type === 'light_pipe') && x.part).map((x) => x.part));
  for (const cp of P.pcb.components) if (covered.has(cp.name) && (cp.stick || !cp.noOpen)) { delete cp.stick; delete cp.openDir; delete cp.stickAuto; cp.noOpen = true; }
  // compaction level: asked (compact), stepped (step) from what the enclosure has, or what it has already. A level other than 0 brings its own
  // wall and clearance (1.2 / 0.2 mm) unless they were asked for.
  const f0 = P.features.find((x) => x.type === 'enclosure'), has0 = (k) => (f0 ? fieldValue(P, f0[k]) : NaN); // the wall and clearance may be a parameter: its value counts, and the link stays
  const kept = [], dropped = [...r.replaced];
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
  // A two-part case is built at the normal level. Asked to be tighter it takes the closer fit round the parts, which is all there is to take, and lets go of a size that was set.
  const e4 = Object.hasOwn(ARCH_E4, arch) ? ARCH_E4[arch] : null, two = TWO_PART_WALL[arch] != null, closer = two && level != null && (level > 0 || opts.step > 0);
  if (closer) { atFloor = !!st0 && st0.arch === arch && st0.step >= st0.top; log.push(`${e4 ? e4.label : 'clamshell'}: no thinner walls for it, ${e4 ? e4.why : 'its lip and screw bosses need'} ${TWO_PART_WALL[arch]} mm; ${atFloor && !st0.sized ? 'it is as tight as it gets' : 'a tighter fit round the parts'}`); level = 0; }
  else if (two && level == null && st0 && st0.level > 0) level = 0;
  const explicitLevel = level != null, looser = opts.step < 0 && !!f0, more = (k, v) => (looser && has0(k) > v ? has0(k) : v);
  if (level == null) level = st0 ? st0.level : 0;
  const D = LEVEL_DEFAULTS[level];
  // wall and clearance: what was asked, else the level's (when a level was asked), else what the enclosure already has, else the defaults.
  // The wall floor is 1.2 mm, the thinnest that prints reliably; the exact check itself only needs clearance + 1.0 mm around a part.
  if (wall != null && wall < 1.2) { wall = 1.2; if (arch === 'sleeve') tell('wall raised to 1.2 mm: the thinnest wall that prints reliably'); }
  // a wall that the last way of closing the case raised (a slide lid needs 2 mm) goes back to what it was before, unless a person changed it since
  const held0 = ((f0 && f0.spec) || {}).wallHeld, heldBack = wall == null && !explicitLevel && held0 && Math.abs(has0('wall') - held0.now) < 1e-9 ? held0.was : null, before = heldBack == null ? NaN : fieldValue(P, heldBack, NaN);
  let w = wall ?? (explicitLevel ? more('wall', D.wall) : Number.isFinite(before) ? before : Number.isFinite(has0('wall')) ? has0('wall') : D.wall); const w0 = w;
  if (arch === 'clamshell' && w < CLAM.minWall) { tell(`wall raised to ${CLAM.minWall} mm: the clamshell's lip and groove each take half of it`); w = CLAM.minWall; }
  if (e4 && w < e4.minWall) { tell(`wall raised to ${e4.minWall} mm: ${e4.wallWhy}`); w = e4.minWall; }
  const c = clearance ?? (closer ? Math.min(TIGHT_FIT, Number.isFinite(has0('clearance')) ? has0('clearance') : TIGHT_FIT) : explicitLevel ? more('clearance', D.clearance) : Number.isFinite(has0('clearance')) ? has0('clearance') : D.clearance);
  // the value a design leaves alone keeps its link; one it replaces is said when a person had chosen it (a parameter, or not the last level's own)
  const wallHeld = w > w0 + 1e-9 ? { was: wall != null ? String(wall) : heldBack ?? (explicitLevel || !f0 ? String(w0) : String(f0.wall)), now: w } : null;
  const linked = (k, v) => {
    if (k === 'wall' && heldBack != null && !wallHeld && Math.abs(before - v) < 1e-9) { if (Math.abs(has0('wall') - v) > 1e-9) log.push(`wall back to ${v} mm, as it was before`); return String(heldBack); }
    if (!f0 || !Number.isFinite(has0(k))) return String(v);
    if (Math.abs(has0(k) - v) < 1e-9) return String(f0[k]);
    const asked = (k === 'wall' ? wall : clearance) != null, mine = isLinked(f0[k]) || Math.abs(has0(k) - LEVEL_DEFAULTS[st0 ? st0.level : 0][k]) > 1e-9 && !(st0 && st0.two && k === 'clearance' && Math.abs(has0(k) - TIGHT_FIT) < 1e-9);
    if (isLinked(f0[k])) dropped.push(`the ${k} is now ${v} mm and no longer follows "${f0[k]}"`); else if (mine && !asked) dropped.push(`the ${k} goes from your ${has0(k)} mm to ${v} mm`);
    return String(v);
  };
  const style = opts.style || (f0 && f0.style) || 'monolith';
  if (arch !== 'sleeve' && style === 'organic') throw new Error(`${arch}: an organic body is one shell with a push-fit cap. Use a plain body, a tapered body or a cell pattern for a two-part case`);
  const fastener = opts.fastener || (f0 && !afresh && (f0.fastener || (f0.spec && f0.spec.fastener))) || 'M2';
  // screws in the cap: what is asked now, else what was chosen before (spec.screws, or a push-fit cap set in the Inspector); with no choice at all a normal case has them and a compact one
  // has none. A two-part case closes its own way, so there the choice waits until the case is a sleeve again.
  const sp0 = (f0 && f0.spec) || {}, own0 = afresh ? {} : sp0, asksScrews = opts.cap === 'push-fit' ? false : opts.cap === 'plug-screws' ? true : opts.screws != null ? !!opts.screws : opts.fastener ? true : null;
  if (opts.cap != null && !['plug-screws', 'push-fit', 'none'].includes(opts.cap)) throw new Error('cap must be plug-screws, push-fit or none');
  const choice = arch === 'sleeve' && asksScrews != null ? asksScrews : own0.screws != null ? own0.screws : f0 && !afresh && f0.cap === 'push-fit' && arch === 'sleeve' && f0.style !== 'organic' && !(st0 && st0.level > 0) ? false : own0.compact && own0.compact.screws ? true : null, screws = choice === true;
  if (arch === 'clamshell' && asksScrews === false) tell('the screws stay: they are what holds the two halves of a clamshell together. A snap-fit, a sliding lid or a one-piece sleeve closes without them');
  if ((arch === 'snap' || arch === 'slide') && asksScrews === true) tell(`no screws: ${arch === 'snap' ? 'the halves of a snap-fit clip together' : 'a sliding lid is held by its rails'}. A clamshell or a one-piece sleeve closes with screws`);
  // (E7: room for an internal connector's plug and a pouch's swelling, withTypeRoom.)
  // Sticks-out parts protrude through their openings: the body is sized from the Inside parts, and on the side a Sticks-out part faces the outer face
  // is put at its tip (flush), never past it because of the part's own length (round 15 Q9: pogo pins sat 10 mm inside a body a switch had stretched).
  // The table is made, the tips measured against it, and the Sticks-out boxes clipped further or less until the tips are flush; a side an Inside part
  // holds out beyond the tips stays where that part needs it, and the reply says so (the channel is kept).
  // A sliding lid is the top (+y) and slides out along x: a part through it would jam it (S04 on the slide benchmark: the jack went out the top
  // and stood 55 mm³ in the lid's way). A part that chose the top by itself opens on its next nearest face; with none it stays inside, and the
  // log says which. A side that was said (set_part_role face) is kept, and the slide check then says what is in the way.
  if (arch === 'slide') {
    const auto0 = openingDirs(P.pcb), alt = openingDirs(P.pcb, { avoid: ['+y'] });
    for (const cp of P.pcb.components) {
      if (!cp.stick || cp.openDir || auto0[cp.name] !== '+y') continue;
      if (alt[cp.name]) { cp.openDir = alt[cp.name]; log.push(`slide lid: ${cp.name} opens at the ${sideWord(alt[cp.name], 'case')}, not through the top: the lid slides over it`); }
      else { delete cp.stick; delete cp.stickAuto; cp.noOpen = true; log.push(`slide lid: ${cp.name} stays inside: the lid slides over the top and no other face is near it`); }
    }
  }
  const dirs0 = openingDirs(P.pcb);
  if (style === 'bullet') for (const n of Object.keys(dirs0)) if (dirs0[n] === '-x') delete dirs0[n]; // the snout is in front of the straight body, so what reaches out in front is wrapped whole: a tip inside the taper has too little wall round it
  for (const n of Object.keys(dirs0)) if ((portOverride(P.pcb, n) || {}).remove) delete dirs0[n]; // an opening somebody closed: the wall goes round the whole part, with its room
  // a contact (a pogo or spring pin) works only at the surface, and so does any part the person set to Sticks out by hand that is not a receptacle or
  // an LED: its tip must be flush or proud (the scorecard row "Sticks-out tips flush or proud", the chip Make them flush). A receptacle (USB, jack,
  // connector) or an LED is reached or seen through its opening, and a switch or button found by its name may sit behind its hole (pressed through it):
  // the card says how deep for those, the row does not fail them.
  const mustFlush = (cp) => { const p = cp.stick && typeof cp.part === 'number' && cp.source === id ? a.parts[cp.part] : null; if (!p) return false; const kd = kindOfPart(p); return FLUSH_KINDS.has(kd) || !!(p.roleSet && !SEEN_KINDS.has(kd)); };
  // The board goes into a one-piece sleeve from the rear, and into a slide box from above. A tip in the plane of a wall it has to pass could not get there, so on
  // those sides the wall goes round the whole part and the part is reached through its opening. A side with a contact on it keeps its face at the tips.
  const passes = arch === 'sleeve' ? /[yz]$/ : arch === 'slide' ? /[xz]$/ : null;
  const past = new Set(passes ? Object.values(dirs0).filter((d) => passes.test(d) && !P.pcb.components.some((cp) => dirs0[cp.name] === d && mustFlush(cp))) : []);
  const sides = bodyPcb(P.pcb, dirs0).parts;
  const orgOf = (pcb) => organicStations(pcb, { wall: w, clearance: c, kappa: level > 0 ? 0.65 : 0.85, eMax: level > 0 ? 0.9 : 1.5 });
  const tableFor = (inset) => {
    const bp = bodyPcb(P.pcb, dirs0, inset, past), sp = autoSpec(withTypeRoom(withPartClearance(bp.pcb)), { wall: w, clearance: c, level, screws, fastener });
    let o = null;
    if (style === 'organic') { o = orgOf(bp.pcb); sp.stations = { ...sp.stations, organic: o.rows }; sp.xFront = o.xFront; sp.xRear = o.xRear; sp.yBottom = o.yBottom; }
    else if (bp.tips['+x'] != null && !past.has('+x')) sp.xRear = Math.ceil(frameOf(withPartClearance(bp.pcb), { clearance: c, wall: w }).xRear * 100 - 1e-6) / 100; // rounded outwards: the cap stands right behind the board; the rear face (and the cap in it) at the tips of what sticks out of the rear
    const rec = Object.keys(sides).length ? tipRecess(sp, style, bp.pcb, sides, c, w) : {};
    for (const d of past) rec[d] = style === 'organic' ? 0 : Math.max(0, Math.min(...sides[d].map((x) => rec.per[x.name])) - c - w); // no deeper behind the wall than the way in needs: the room a cradle takes there goes
    return { bp, spec: sp, org: o, rec };
  };
  const inset = {}; for (const d of Object.keys(sides)) inset[d] = past.has(d) ? 0 : c + w;
  let T = tableFor(inset);
  for (let it = 0, live = new Set(Object.keys(inset)); it < 4 && live.size; it++) {
    const was = { ...inset }, prev = T;
    for (const d of live) if (Math.abs(T.rec[d]) > 0.05) inset[d] = Math.max(0, inset[d] + T.rec[d]); else live.delete(d);
    if (!live.size) break;
    const N = tableFor(inset);
    let back = false;
    for (const d of [...live]) if (!(Math.abs(N.rec[d]) < Math.abs(prev.rec[d]) - 0.02)) { inset[d] = was[d]; live.delete(d); back = true; } // the face did not follow: an Inside part holds it
    T = back ? tableFor(inset) : N;
  }
  const bp = T.bp, spec = T.spec;
  const meta = compactMeta(bp.pcb, { level, wall: w, clearance: c, style, screws, fastener });
  if (opts.limit && Number.isFinite(+opts.limit.level)) meta.limit = { level: +opts.limit.level, why: String(opts.limit.why || '').slice(0, 300) };
  spec.compact = meta;
  // tips an Inside part keeps inside the outer face: said, with the part that sets the face on that side
  for (const cp of P.pcb.components) { delete cp.tipRecess; delete cp.recessBy; delete cp.recessGap; delete cp.recessN; delete cp.recessParts; delete cp.recessBoard; delete cp.recessPast; delete cp.slot; delete cp.flushTip; if (mustFlush(cp)) cp.flushTip = true; }
  const fams = familiesOf(a), famOf = (i) => (a.parts[i] ? fams.find((f) => f.key === familyKey(a.parts[i])) : null);
  for (const [d, all] of Object.entries(sides)) {
    const list = all.filter((x) => T.rec.per[x.name] > 0.5); if (!list.length) continue; // a tip proud of the face (a long part) is what sticking out means
    const r = Math.max(...list.map((x) => T.rec.per[x.name]));
    const ax = 'xyz'.indexOf(d[1]), hi = d[0] === '+', stickNames = new Set(all.map((x) => x.name));
    const holders = bp.pcb.components.filter((x) => Array.isArray(x.box) && !stickNames.has(x.name));
    const edgeOf = (x) => x.box[2 * ax + (hi ? 1 : 0)];
    const by = holders.sort((p, q) => (hi ? edgeOf(q) - edgeOf(p) : edgeOf(p) - edgeOf(q)))[0];
    // every part that reaches as far as the one that sets the face (two magnets side by side): named together, "the magnets reach as far"
    const group = by ? holders.filter((x) => Math.abs(edgeOf(x) - edgeOf(by)) <= 0.05) : [];
    const partsOf = (x) => (Array.isArray(x.members) ? x.members : typeof x.part === 'number' ? [x.part] : []);
    const named = new Map(); for (const x of group) { const f = typeof x.part === 'number' ? famOf(x.part) : null, key = f ? f.key : x.name, g = named.get(key) || { label: f ? f.label : partLabel(String(x.name).replace(/\s*\(.*$/, '')).text, n: 0 }; g.n += Array.isArray(x.members) ? x.members.length : 1; named.set(key, g); }
    const words = [...named.values()].map((g) => (g.n > 1 ? `the ${/s$/.test(g.label) ? g.label : g.label + 's'}` : the(g.label)));
    const nm = words.length ? (words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1] : words[0]) : 'a part inside';
    const many = group.reduce((t, x) => t + (Array.isArray(x.members) ? x.members.length : 1), 0) > 1, isBoard = group.some((x) => x.role === 'board');
    // does the holder itself reach the tips' plane, or only its space and the wall past its edge (a connector that overhangs the board edge: the board
    // ends short of the tip, but its edge needs the space and the wall behind the face; round 16 dry run 0)
    const tipAt = (x) => x.box[2 * ax + (hi ? 1 : 0)], tip0 = hi ? Math.min(...list.map(tipAt)) : Math.max(...list.map(tipAt));
    const face = hi ? tip0 + r : tip0 - r, edge = by ? by.box[2 * ax + (hi ? 1 : 0)] : null;
    const gap = edge == null ? null : r2(hi ? face - edge : edge - face), reaches = edge == null || (hi ? edge >= tip0 - 0.05 : edge <= tip0 + 0.05);
    const slid = past.has(d) && (edge == null || all.some((x) => (hi ? tipAt(x) >= edge - 0.02 : tipAt(x) <= edge + 0.02))); // the parts themselves set this face: the wall they go in past
    const holdParts = [...new Set(group.filter((x) => x.role !== 'board').flatMap(partsOf))];
    for (const x of list) { const cp = P.pcb.components.find((q) => q.name === x.name); if (cp && slid) { cp.tipRecess = r2(T.rec.per[x.name]); cp.recessPast = arch === 'slide' ? 'drops in' : 'slides in'; } else if (cp) { cp.tipRecess = r2(T.rec.per[x.name]); cp.recessBy = nm; cp.recessN = many ? 2 : 1; cp.recessParts = holdParts; if (isBoard) cp.recessBoard = true; if (!reaches) cp.recessGap = gap; } }
    const why = slid ? `the board ${arch === 'slide' ? 'drops in from above' : 'slides in from the rear'} and the part has to pass behind the wall${arch === 'sleeve' ? ' (a two-part case, say "make it a clamshell", has it at the face)' : ''}` : reaches ? `${nm} (inside) ${many ? 'reach' : 'reaches'} that far` : `${nm} (inside) ${many ? 'end' : 'ends'} ${gap} mm short of the outer face: ${many ? 'their' : 'its'} space and the wall`;
    log.push(`${list.length === 1 ? partLabel(list[0].name).text : list.length + ' parts that stick out'} at the ${sideWord(d, 'case')}: the tip${list.length === 1 ? ' sits' : 's sit'} ${r2(r)} mm inside the outer face, because ${why}; the opening${list.length === 1 ? ' stays' : 's stay'} open`);
  }
  // A contact on a side wall of a sleeve ends in the plane of that wall, so it can only slide in along a slot in it, open from the contact to the rear. Every part keeps its way in
  // from the rear (the board's own cradle would stand in it); one that ends in a wall has no cradle of its own, and the cap no plug for it.
  const inWall = new Set(), slots = new Set();
  for (const [d, all] of Object.entries(sides)) if (d !== '+x') for (const x of all) if (!(T.rec.per[x.name] >= w + c - 0.02)) { const cp = P.pcb.components.find((q) => q.name === x.name); if (cp) { delete cp.cradle; if (d !== '-x') { inWall.add(cp.name); if (arch === 'sleeve' && T.rec.per[x.name] < c + SKIN) { slots.add(cp.name); cp.slot = true; } } } }
  if (slots.size) log.push(`${slots.size === 1 ? partLabel([...slots][0]).text + ' ends' : slots.size + ' parts end'} in the wall, so the wall is open from there to the rear for ${slots.size === 1 ? 'it' : 'them'} to slide in; a two-part case (say "make it a clamshell") keeps the wall closed`);
  if (spec.cap && spec.cap.plugComponents) spec.cap.plugComponents = spec.cap.plugComponents.filter((n) => (P.pcb.components.find((q) => q.name === n) || {}).insert === 'rear' && !inWall.has(n));
  const org = T.org;
  if (style === 'organic') {
    // a smooth body that follows the parts: its own station table (made above), no cradles, a push-fit cap. It never narrows behind a part, because every part goes in from the rear
    spec.cap = { ...spec.cap, screwPositions: [], plugComponents: [] };
    for (const cp of P.pcb.components) delete cp.cradle;
    if (asksScrews === true) tell('no screws: the cap of an organic body is a push fit'); meta.screws = false; meta.predicted_mm = org.envelope_mm; meta.predicted_cm3 = Math.round(org.envelope_mm[0] * org.envelope_mm[1] * org.envelope_mm[2] / 100) / 10; meta.organic = { stations: org.stations };
    log.push(`organic body: smooth outside, ${org.stations} stations that follow the parts, ${w} mm walls, ${c} mm around the parts; ${lwh(org.envelope_mm).join(' x ')} mm; the cap is a push fit`);
  }
  if (level > 0 && style !== 'organic') {
    log.push(`${levelLabel(level)}: ${w} mm walls${level >= 2 ? ` (${meta.minWall} mm where a wall hugs a part)` : ''}, ${c} mm around the parts; expected ${lwh(meta.predicted_mm).join(' x ')} mm (${meta.predicted_cm3} cm3), the smallest under Forge's rules is about ${meta.floor_cm3} cm3`);
    if (!meta.screws) log.push('cap: push fit, no screw bosses at this size (a wall this thin cannot hold a screw); add glue or tape, or ask for "with screws"');
    if (style === 'bullet') log.push(`tapered body: the snout adds ${meta.nose_mm} mm of length in front of the board (shortened from 12 mm at this level); a straight body is the compact one`);
  }
  else if (choice === false && arch === 'sleeve') { spec.cap = { ...spec.cap, screwPositions: [] }; log.push('cap: push fit, no screws; add glue or tape to hold it'); }
  if (two) meta.two = true;
  if (atFloor && !two) log.push(`already at the smallest under Forge's rules (${levelLabel(level)}): ${limitsText(meta, P.pcb)}`);
  // openings for the connectors: a part that reaches the board's edge gets a hole through the wall on that side, a little larger than the part
  const ports = portCutouts(P.pcb, w, c); for (const cp of P.pcb.components) { if (ports.dirs[cp.name]) cp.opening = ports.dirs[cp.name]; else delete cp.opening; } P.pcb.cutouts = [...(P.pcb.cutouts || []).filter((x) => !/^port:/.test(x.name || '')), ...ports.cutouts];
  if (ports.removed.length) log.push(`ports closed on request: ${ports.removed.join(', ')}`);
  if (ports.cutouts.length) log.push(`ports: ${ports.cutouts.length} opening${ports.cutouts.length === 1 ? '' : 's'} (${ports.names.map((n) => { const l = partLabel(n.replace(/\s*\(.*$/, '')).text; return ports.dirs[n] === '+x' ? l + ' on the rear, through the cap' : l; }).join(', ')})`);
  let clam = null;
  if (arch === 'clamshell') { clam = sizeClamshell(P, id, spec, P.pcb, { wall: w, clearance: c, fastener, style }); log.push(...clam.log); }
  if (arch === 'snap') { clam = sizeSnap(P, spec, P.pcb, { wall: w, clearance: c, style, body: (f0 && f0.body) || 'Shell' }); log.push(...clam.log); }
  if (arch === 'slide') { clam = sizeSlide(P, spec, P.pcb, { wall: w, clearance: c, style }); log.push(...clam.log); }
  const oc = originalCase(a); if (oc && oc.plastic_mm3) { spec.referencePlasticMm3 = oc.plastic_mm3; log.push(`original case: ${lwh(oc.envelope_mm).join(' × ')} mm, ${(oc.plastic_mm3 / 1000).toFixed(1)} cm³ of plastic, kept as a ghost to compare against`); }
  if (sp0.stationsEdited) dropped.push('the cross-section you edited is made again from the parts');
  if (choice != null) spec.screws = choice;
  if (wallHeld) spec.wallHeld = wallHeld; // what the walls go back to when the case is closed another way
  const ventRec0 = opts.natural === 'all' ? undefined : f0 && f0.spec && f0.spec.vents;
  let f = P.features.find((x) => x.type === 'enclosure');
  const set = { ...(opts.style ? { style: opts.style } : {}), wall: linked('wall', w), clearance: linked('clearance', c),
    ...(opts.textureDensity != null ? { textureDensity: String(num(opts.textureDensity, 1, 0.3, 3, 'textureDensity')) } : {}), ...(opts.fastener ? { fastener: opts.fastener } : {}), ...(opts.cap === 'none' ? { cap: 'none' } : opts.cap || !f || f.cap !== 'none' ? { cap: arch === 'sleeve' && (style === 'organic' || level > 0 && !meta.screws || choice === false) ? 'push-fit' : 'plug-screws' } : {}), ...(opts.fit ? { fit: opts.fit } : {}) }; // the feature says what is built: no screw bosses, no screws
  // the cell pattern is a recess in the wall: at the compact levels it is made shallower so 0.6 mm of wall is left under it. The depth that was set is remembered for later.
  const cm0 = sp0.compact || {}, prevDepth = cm0.textureDepth, ownDepth = !f || f.textureDepth == null ? '0.7' : prevDepth != null && String(f.textureDepth) === String(prevDepth) ? cm0.textureOwn ?? '0.7' : f.textureDepth, deep = fieldValue(P, ownDepth, 0.7);
  if (level > 0) { const d = Math.min(deep, Math.max(0.2, Math.min(0.7, Math.floor((meta.minWall - 0.6) * 20) / 20))); if (d < deep || prevDepth) { meta.textureDepth = d; if (String(ownDepth) !== '0.7') meta.textureOwn = ownDepth; set.textureDepth = d < deep ? String(d) : ownDepth; } if (style === 'cell' && d < deep) log.push(`cell pattern ${d} mm deep, so 0.6 mm of wall is left under it`); }
  else if (prevDepth) set.textureDepth = ownDepth;
  if (opts.architecture != null || (f && f.architecture)) set.architecture = arch; // written only when asked or already there: a sleeve made before E3 stays as it was
  if (f) { Object.assign(f, set, { spec }); log.push(`updated the enclosure "${f.name}"`); const sp = reapplyStyle(f); if (sp) log.push(sp); }
  else { f = { id: newId(), type: 'enclosure', name: 'PCB enclosure', body: 'Shell', capBody: 'Cap', op: 'add', style: 'monolith', wall: '1.6', clearance: '0.3', cap: 'plug-screws', fastener: 'M2', textureDensity: '1', textureDepth: '0.7', textureGap: '1.1', textureSeed: '11', ...set, spec }; P.features.push(f); log.push('added a PCB enclosure'); }
  // the feature says what is built: a push-fit cap has no screws, so it carries no fastener size (it comes back when screws do)
  if (f.cap === 'push-fit') { delete f.fastener; if (fastener !== 'M2') spec.fastener = fastener; } else if (f.cap !== 'none' && (!f.fastener || afresh)) f.fastener = fastener;
  if (undone.length) dropped.push(`${undone.join(', ').replace(/, ([^,]+)$/, ' and $1')} ${undone.length > 1 ? 'are' : 'is'} as Forge makes ${undone.length > 1 ? 'them' : 'it'}`);
  if (afresh) { const own = P.features.filter((x) => x !== f && !x.auto && !x.row && x.op !== 'ref' && !x.suppressed).map((x) => `"${x.name}"`); if (own.length) kept.push(`${own.slice(0, 3).join(', ')}${own.length > 3 ? ` and ${own.length - 3} more` : ''}, which you added`); }
  P.settings.kernel = 'occt';
  // 4. heat for the analyses
  const board = (P.pcb.components || []).find((c) => c.role === 'board' && c.source === id) || boardPart(P); // a device with no board puts its heat on the biggest part
  if (opts.power_W != null && board) {
    const w = num(opts.power_W, 0, 0, 500, 'power_W');
    P.analysis = P.analysis || emptyAnalysis();
    const c = P.analysis.conditions; c.heat = (c.heat || []).filter((x) => x.id !== 'board'); c.heat.push({ id: 'board', target: { pcb: board.name }, power_W: w }); // 0 W is an answer too: kept, so the next design does not guess again
    log.push(w > 0 ? `heat: ${w} W on the board` : 'heat: none');
  }
  // 5. analysis defaults, so the heat, airflow and strength analyses work the moment the enclosure exists (a person can change all of it under Analyze).
  P.analysis = P.analysis || emptyAnalysis(); P.ext = P.ext || {};
  const cond = P.analysis.conditions;
  for (const h of cond.heat || []) if (board && h.id === 'board' && h.target && h.target.pcb != null && !P.pcb.components.some((c) => c.name === h.target.pcb)) h.target = { pcb: board.name }; // the board's watts go with the board, also when they were given before another solid was made the board
  // A guess is only made when no heat source is set at all: one a person put on a chip, or set to 0 W, is their answer, and the board does not get heat again beside it.
  const guess = opts.power_W == null && board && !(cond.heat || []).length;
  if (guess && a.power_W > 0) { cond.heat = [{ id: 'board', target: { pcb: board.name }, power_W: a.power_W, assumed: true, basis: 'board' }]; log.push(`heat: ${a.power_W} W on the board, ASSUMED (a typical figure for it); change it under Analyze > Conditions or tell me the real watts`); }
  // no power information at all (a STEP carries none): do not leave 0 W, which would show a clean 25 °C pass. Assume 1 W on the board, flagged "assumed" everywhere it shows.
  if (guess && !(a.power_W > 0)) { cond.heat = [{ id: 'board', target: { pcb: board.name }, power_W: ASSUMED_POWER_W, assumed: true, basis: 'file' }]; log.push(`heat: ${ASSUMED_POWER_W.toFixed(1)} W on the board, ASSUMED (the file has no power information); change it under Analyze > Conditions or tell me the real watts`); }
  // gravity, airflow mode, the fixed base, the drop preset and the duty preset: the shared labelled defaults (analysis/defaults.js), only where nothing is set
  const seed = seedOps(P, null); if (seed.ops.some((o) => o.op === 'set_ambient')) log.push('gravity: the board lies flat (down is -y in the enclosure frame)');
  const keep = seed.ops.filter((o) => !(o.op === 'set_condition' && o.list === 'heat')); applySeed(P, keep); for (const n of seed.notes) if (n.kind !== 'heat') log.push(`${n.kind === 'airflow' ? 'airflow' : n.kind === 'duty' ? 'fatigue' : 'strength'}: ${n.text}, ASSUMED`);
  // 6. vents: a row of slots through the top, over the board, sized from the board heat (the heat analysis then has an opening to report)
  const rec0 = ventRec0, old = autoRows(P), keptOff = opts.vents == null && opts.vents_on == null && !!(rec0 && rec0.off), fresh = opts.vents != null; // asked for vents, or none: the rows are made as asked
  P.features = P.features.filter((x) => featureLocked(P, x) || !old.some((o) => o.f === x)); // a locked row is not touched
  const watts = (cond.heat || []).reduce((t, x) => t + (x.power_W || 0), 0);
  // a count that was asked for is remembered (spec.vents.asked) and holds at every later step; "vents" with no number, or none, lets go of it
  const ventsAsked = typeof opts.vents !== 'boolean' && Number.isFinite(+opts.vents) && +opts.vents > 0 ? Math.max(1, Math.min(12, Math.round(+opts.vents))) : opts.vents == null && rec0 && rec0.asked > 0 ? Math.min(12, Math.round(+rec0.asked) || 1) : 0;
  const wantVents = opts.vents === false || keptOff ? 0 : opts.vents === true ? Math.max(5, Math.min(12, Math.round(watts * 4) || 6)) : ventsAsked || (opts.vents == null && watts > 0 ? Math.max(5, Math.min(12, Math.round(watts * 4))) : opts.vents_on != null ? 6 : 0);
  const side = { top: 'top', bottom: 'low' }[opts.vents_on] || null, half = { top: 'top', low: 'bottom' }; if (opts.vents_on != null && !side) throw new Error('vents_on is "top" or "bottom"');
  let made = [], gone = {};
  const putRows = (all) => { const rows = side ? all.filter((r) => r.key === side) : all, out = side ? all.filter((r) => r.key !== side && !old.some((o) => o.key === r.key && featureLocked(P, o.f))) : []; if (side && !rows.length) throw new Error(`there is no room for vents in the ${opts.vents_on}: parts sit against that wall`); // one side only: the other row stays out at every later design, like one a person deleted
    if (side && rec0 && rec0.rows && !old.some((o) => o.key === side)) delete rec0.rows[side]; putThese(rows); if (out.length) Object.assign(gone, recordRows(out.map((r) => ({ ...r, gen: r.f }))).rows); };
  const putThese = (rows) => { const k = fresh ? { rows: rows.filter((r) => !old.some((o) => o.key === r.key && featureLocked(P, o.f))).map((r) => ({ ...r, gen: r.f })), said: [] } : keepRows(P, rows, old, rec0, (x) => featureLocked(P, x)); made = k.rows; gone = k.gone; for (const r of made) r.f.row = r.key; P.features.push(...made.map((r) => r.f).filter((x) => !P.features.includes(x))); kept.push(...k.said); };
  if (P.ext && P.ext[TE_ID]) { delete P.ext[TE_ID].vents; delete P.ext[TE_ID].vents_source; } // a new design resets the list; it is then measured from the features (src/vents.js)
  if (wantVents) {
    // the rows sit on the body that wraps the parts (not on the old case that may be in the same file): the envelope of the wrapped parts, or for the organic body the
    // outer surface of its stations where the rows are
    const eb = envelopeBox(bp.pcb), ob = eb ? { min: [eb[0], eb[2], eb[4]], max: [eb[1], eb[3], eb[5]] } : orientBox(effAsset(a).bbox, orientOf(a)), shellWall = w || 1.6, clr2 = c || 0.3;
    let topY = ob.max[1] + clr2 + shellWall, botY = ob.min[1] - clr2 - shellWall, cz = (ob.min[2] + ob.max[2]) / 2;
    const cx = (ob.min[0] + ob.max[0]) / 2, pitch = 4.6;
    let deeper = 0; // the walls stand where the sections say (room for pins under the board, a level, a floor the parts need), not a wall's thickness from the parts
    if (!org) {
      const num = (x) => fieldValue(P, x, NaN), table = stationsFor(spec, frameOf(P.pcb, { wall: shellWall, clearance: clr2, xRear: spec.xRear, xFront: spec.xFront }), f.style).filter((q) => [q.x, q.yb, q.yt].every((x) => Number.isFinite(num(x)))).sort((p, q) => p.x - q.x);
      const at = (x, k) => { const j = table.findIndex((q) => q.x >= x); if (j < 0) return table[table.length - 1][k]; if (!j) return table[0][k]; const p = table[j - 1], q = table[j]; return p[k] + (q[k] - p[k]) * (x - p.x) / Math.max(1e-9, q.x - p.x); };
      if (table.length) {
        const lo = cx - pitch * (wantVents - 1) / 2 - 1.2, hi = cx + pitch * (wantVents - 1) / 2 + 1.2, xs = [lo, hi, ...table.map((q) => q.x).filter((x) => x > lo && x < hi)], T = xs.map((x) => at(x, 'yt')), B = xs.map((x) => at(x, 'yb'));
        topY = Math.max(...T); botY = Math.min(...B); deeper = Math.max(topY - Math.min(...T), Math.max(...B) - botY); // a row on a sloping face reaches in as far as the lowest part of it
      }
    }
    if (org) {
      const num = org.rows.filter((r) => typeof r[0] === 'number'), lo = cx - pitch * (wantVents - 1) / 2 - 1, hi = cx + pitch * (wantVents - 1) / 2 + 1, near = num.filter((r) => r[0] >= lo && r[0] <= hi), use = near.length ? near : num;
      topY = Math.min(...use.map((r) => r[4])); botY = Math.max(...use.map((r) => r[3])); cz = use.reduce((t, r) => t + r[7], 0) / use.length;
    }
    const len = Math.max(8, Math.min(24, (ob.max[2] - ob.min[2]) * 0.55));
    const v = defaultFeature('slot', { name: 'Vents', body: f.body || 'Shell', op: 'cut', length: String(+len.toFixed(1)), width: '2.4', h: String(+(shellWall * 4 + 2 * deeper).toFixed(1)), anchor: 'center',
      pos: [String(+(cx - pitch * (wantVents - 1) / 2).toFixed(2)), String(+(topY - shellWall / 2).toFixed(2)), String(+cz.toFixed(2))], rot: ['-90', '90', '0'], pat: 'linear', patN: String(wantVents), patD: [String(pitch), '0', '0'] });
    v.auto = true;
    if (clam) { // the clamshell: the top row cuts the lid, and no slot may touch a screw or a clamp (E4: nor a snap beam and its catch)
      const { id: _id, ...rest } = v; const vl = defaultFeature('slot', { ...rest, name: 'Vents low', pos: [v.pos[0], String(+(botY + shellWall / 2).toFixed(2)), v.pos[2]] }); vl.auto = true;
      const yT = Math.max(...spec.stations.monolith.map((r) => r[4]), ...(spec.stations.bullet || []).map((r) => r[4]));
      const vp = arch === 'clamshell' ? clam.plan : { bolts: clam.plan.bolts || [], clamps: [...(clam.plan.clamps || []), ...(clam.plan.snaps || []).map((x) => ({ fx: x.fx, fz: x.fz }))] };
      const fit = fitClamshellVents(v, vl, vp, { capBody: f.capBody || 'Cap', yTop: yT, yBottom: spec.yBottom, wall: shellWall });
      if (fit === null) log.push(arch === 'clamshell' ? 'vents: none, the screws leave no room for a row of slots' : 'vents: none, the clamps and snaps leave no room for a row of slots');
      else {
        putRows([{ key: 'top', f: v }, { key: 'low', f: vl }]); if (fit) log.push(fit);
        const sv = syncVents(P, null), rowMm2 = Math.round(sv.total_mm2 / 2);
        log.push(side ? `vents: ${+v.patN} slots through the ${half[side]} only, ${pitch} mm apart; the heat analysis uses them` : `vents: ${+v.patN} slots through the top and ${+v.patN} through the bottom, ${pitch} mm apart (${rowMm2} mm² each row); the heat analysis uses them`);
      }
    } else {
      const rows = [{ key: 'top', f: v }];
      // the low row never opens under a part that sits on the bottom wall (round 15 Q9: magnets were open from below): the row moves along x by half
      // pitches, or gets fewer slots, until no slot lies under one; with no room at all there is no low row
      const brd = (P.pcb.components || []).find((q) => q.role === 'board' && Array.isArray(q.box)); // a part standing on the board is shielded by it
      const onFloor = (P.pcb.components || []).filter((q) => Array.isArray(q.box) && q.role !== 'board' && !(q.stick && q.opening) && q.box[2] <= ob.min[1] + 2.0 && !(brd && q.box[2] >= brd.box[3] - 0.01));
      const clearRow = (n, off) => Array.from({ length: n }, (_, i) => cx + off + pitch * (i - (n - 1) / 2)).every((x) => x - 1.2 >= ob.min[0] - 1 && x + 1.2 <= ob.max[0] + 1
        && !onFloor.some((q) => q.box[0] < x + 1.7 && q.box[1] > x - 1.7 && q.box[4] < cz + len / 2 + 0.5 && q.box[5] > cz - len / 2 - 0.5));
      let low = null;
      for (let n = wantVents; n >= 3 && !low; n--) for (const off of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, 3, -3]) if (clearRow(n, off * pitch)) { low = { n, off: off * pitch }; break; }
      if (low) { const { id: _id, ...rest } = v; const vl = defaultFeature('slot', { ...rest, name: 'Vents low', patN: String(low.n), pos: [String(+(cx + low.off - pitch * (low.n - 1) / 2).toFixed(2)), String(+(botY + shellWall / 2).toFixed(2)), v.pos[2]] }); vl.auto = true; rows.push({ key: 'low', f: vl }); }
      putRows(rows);
      const sv = syncVents(P, null), rowMm2 = Math.round(sv.total_mm2 * wantVents / (wantVents + (low ? low.n : 0)));
      log.push(side ? `vents: ${side === 'low' ? low.n : wantVents} slots through the ${half[side]} only, ${pitch} mm apart; the heat analysis uses them` : low ? `vents: ${wantVents} slots through the top and ${low.n} through the bottom, ${pitch} mm apart (${rowMm2} mm² ${low.n === wantVents ? 'each' : 'top'} row); the heat analysis uses them` : `vents: ${wantVents} slots through the top, ${pitch} mm apart (${rowMm2} mm²), none through the bottom: parts sit on the bottom wall there; the heat analysis uses them`);
    }
  }
  f.spec.vents = recordRows(made, !wantVents && (opts.vents === false || keptOff), gone);
  if (ventsAsked) f.spec.vents.asked = ventsAsked;
  // a count this step worked out anew is said: nobody asked for it here
  const topWas = !fresh && rec0 && rec0.rows && rec0.rows.top, topNow = made.find((r) => r.key === 'top');
  if (topWas && topNow && String(topNow.gen.patN) !== topWas.patN && String(topNow.f.patN) === String(topNow.gen.patN)) dropped.push(`the vents go from ${topWas.patN} to ${topNow.gen.patN} slots in the top row${+topNow.gen.patN < wantVents ? ', as many as there is room for' : ventsAsked ? ', the count you asked for' : `, for ${+watts.toFixed(2)} W`}`);
  // the outer size and the corners that were asked for go back on the new table; a level of its own is another size
  const own = looser ? caseSize(P) : null, larger = own && sp0.asked ? Object.fromEntries(['length', 'width', 'height'].filter((k) => sp0.asked[k] > own[k] + 0.05).map((k) => [k, sp0.asked[k]])) : {}; // a looser step keeps a size that is larger than its own
  if (sp0.asked) {
    const { length, width, height, floor, unmet, ...round } = sp0.asked, other = !!opts.natural || closer || opts.step > 0 || (opts.step != null || opts.compact != null) && level !== (st0 ? st0.level : 0);
    if (other && ['length', 'width', 'height'].some((k) => sp0.asked[k] != null && larger[k] == null)) dropped.push(`the size you set goes: the case is as large as ${closer ? 'its parts need' : `${levelLabel(level)} makes it`}`);
    const back = applyAsked(P, opts.natural === 'all' ? {} : other ? { ...round, ...larger, ...(looser && (larger.height || height == null) && floor != null ? { floor } : {}) } : sp0.asked, (x) => featureLocked(P, x)); kept.push(...back.kept); dropped.push(...back.dropped);
  }
  if (looser && clearance == null && c < 10) { // nothing got larger: the room round the parts does it
    const a0 = caseSize(project), b0 = caseSize(P), keys = ['length', 'width', 'height']; if (a0 && b0 && !(keys.every((k) => b0[k] > a0[k] - 0.05) && keys.some((k) => b0[k] > a0[k] + 0.05))) return designEnclosure(project, assetId, { ...opts, clearance: Math.min(10, Math.round((c + 0.5) * 100) / 100) }, was);
  }
  // what a person put on the case goes with the face it is on
  const follow = followFaces(P, facesBefore, (x) => featureLocked(P, x)); log.push(...followLines(follow));
  if (keptOff) kept.push('no vents, as before');
  for (const l of kept) log.push(`kept: ${l}`); for (const l of dropped) log.push(`replaced: ${l}`);
  syncVents(P, null); // the list the heat analysis reads always equals what the vent features say (also when there are none)
  const summary = { original: oc, asset: id, style: f.style, architecture: arch, wall: w, clearance: c, raised, kept, dropped, moved: follow.moved, lost: follow.lost, components: r.components, compact: meta, atFloor, device: !(P.pcb.components || []).some((c) => c.role === 'board'), openings: ports.names, closed: ports.removed, envelope_mm: meta.predicted_mm };
  return { project: P, log, summary };
}
