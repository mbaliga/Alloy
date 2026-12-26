// PCB tagging: turn the solids of an imported STEP assembly into the pcb block. Pure functions over the document.
//
//   asset = { kind:'assembly', name, stepB64, parts:[{ i, name, bbox:{min,max}, tris, tag }], orient? }
//   bbox is in the STEP's own frame; orient (assembly.js: 90° turns, an integer matrix) takes it to the enclosure frame
//   (x = length, y = up, z = width). Keep-outs and kept regions are built from the oriented boxes, the same transform the
//   viewport preview and the B-rep kernel (occt/session.js) apply.
//   tag   = '' | 'board' | 'component' | 'keepout' | 'keep'
//     board      the PCB: slides in from the rear, edge-supported
//     component  a part inside the enclosure (battery, sensor, ...): cavity + cradle + wall check
//     keepout    cavity only, no cradle (a cable swing, a clearance volume)
//     case       the case the board came in: drawn as a ghost, compared against (envelope, plastic), never a keep-out
//     keep       "keep from original": the solid's volume stays in the shell (a clamp region of the original casing)
import { clone, emptyPcb, defaultFeature } from './model.js';
import { autoSpec } from '../templates/pcb-enclosure/index.js';
import { orientOf, orientBox, turn, IDENTITY, previewCache } from './assembly.js';
import { shapesMode, outlineOfVerts, partVerts } from './part-shapes.js'; // E5: keep-outs that follow the part's shadow
import { effAsset, live, offOf } from './part-ops.js';
import { putSetup, stashSetup, setupOf, forgetShapes } from './yours.js'; // what a person set on a part goes over to the keep-out made in its place
import { isBoardLayer, isLayer, MAX_COMPONENTS, clusterBoxes, kindOfPart, reachOf, NO_AUTO_OPENING } from './device.js';

export const TAGS = [['', 'Tag…'], ['board', 'board'], ['component', 'component'], ['keepout', 'keep-out'], ['keep', 'keep original'], ['case', 'original case']];
const r3 = (v) => Math.round(v * 1000) / 1000;
const boxOf = (bb) => [r3(bb.min[0]), r3(bb.max[0]), r3(bb.min[1]), r3(bb.max[1]), r3(bb.min[2]), r3(bb.max[2])];
const safe = (s, i) => (String(s || '').replace(/[^\w -]+/g, '').trim().slice(0, 64) || `part ${i}`);

export function setTag(project, assetId, partIndex, tag) {
  const P = clone(project);
  const a = P.assets[assetId];
  if (!a || !a.parts || !a.parts[partIndex]) throw new Error('no such part');
  a.parts[partIndex].tag = tag;
  return P;
}

/** Give several parts the same tag ("tag all like this"). */
export function setTagMany(project, assetId, indices, tag) {
  const P = clone(project);
  const a = P.assets[assetId];
  if (!a || !a.parts) throw new Error('no such assembly');
  for (const i of indices) { if (!a.parts[i]) throw new Error('no such part'); a.parts[i].tag = tag; }
  return P;
}

/** Turn an assembly 90° about a world axis (dir -1 turns back), or reset it with axis = null. */
export function setOrient(project, assetId, axis, dir = 1) {
  const P = clone(project);
  const a = P.assets[assetId];
  if (!a || a.kind !== 'assembly') throw new Error('not an imported assembly');
  a.orient = axis ? turn(orientOf(a), axis, dir) : [...IDENTITY]; forgetShapes(P, assetId);
  return P;
}

/**
 * Rebuild pcb.components / pcb.keep from the tagged parts of one assembly asset. Components not tagged are left out.
 * Wrap-everything: more kept parts than the enclosure builds one by one (MAX_COMPONENTS keep-outs, the board included) are not dropped: the
 * biggest and every "sticks out" part stay single, a small part that lies inside another keep-out is covered by it, and the rest are merged into
 * cluster boxes of neighbouring small parts (comp.members lists their indexes). pcb.kept lists every wrapped solid ({ source, part }) for the exact check.
 */
export function pcbFromTags(project, assetId, { addFeature = true } = {}) {
  const P = clone(project);
  const a = P.assets[assetId];
  if (!a || a.kind !== 'assembly') throw new Error('not an imported assembly');
  const pcb = Object.assign(emptyPcb(), P.pcb || {});
  const keepOld = (pcb.components || []).filter((c) => c.source !== assetId);
  // the same solid keeps the name its keep-out had: heat, openings, extra room and types go by it
  const was = (pcb.components || []).filter((c) => c.source === assetId), wasPart = new Map(was.filter((c) => typeof c.part === 'number').map((c) => [c.part, c])), wasGroup = new Map(was.filter((c) => Array.isArray(c.members)).map((c) => [c.members.join(), c]));
  const setup = (i) => (wasPart.has(i) ? setupOf(wasPart.get(i)) : a.parts[i].setup || null), mark = new Set();
  const used = new Set(keepOld.map((c) => c.name));
  const wraps = (p) => live(p) && ['board', 'component', 'keepout'].includes(p.tag); for (const [i, c] of wasPart) if (a.parts[i] && wraps(a.parts[i])) used.add(c.name);
  const uniq = (n, old) => { if (old) return old.name; let k = n, i = 2; while (used.has(k)) k = `${n} ${i++}`; used.add(k); return k; };
  const comps = [], keeps = (pcb.keep || []).filter((k) => k.source !== assetId), kept = [];
  const M = orientOf(a);
  const ea = effAsset(a); // deleted solids are left out; moved ones are where they were moved to
  const bi = a.parts.findIndex((p) => live(p) && p.tag === 'board'), bb = bi >= 0 ? orientBox(ea.parts[bi].bbox, M) : null, mouthOf = (p) => { const m = reachOf(p, bb).mouth; return m ? { mouth: m } : {}; };
  // the copper, mask and print of the board are the board: a layer guessed to be a part before is one no more, and one that someone tagged as a part stays that
  a.parts.forEach((p, i) => { if (!live(p) || p.tag !== 'component' || p.roleSet) return; if (p.role === 'layer') { p.role = 'inside'; p.roleSet = true; } else if (!p.locked && !p.setup && bb && !setupOf(wasPart.get(i)) && isBoardLayer({ ...p, bbox: orientBox(ea.parts[i].bbox, M) }, bb)) { p.tag = ''; p.role = 'layer'; } });
  // a role nobody chose follows what the name and the place say now, so a part tagged by hand and a design from before a connector was known get their opening too
  a.parts.forEach((p, i) => { if (live(p) && p.tag === 'component' && !p.roleSet && p.role !== 'sticks') p.role = reachOf({ ...p, bbox: orientBox(ea.parts[i].bbox, M) }, bb).sticks ? 'sticks' : 'inside'; });
  const flags = (p) => ({ ...(p.what ? { what: p.what } : {}), ...mouthOf(p), ...(p.role === 'sticks' ? { stick: true, ...(p.roleSet ? {} : { stickAuto: true }), ...(p.face ? { openDir: p.face } : {}) } : {}), ...((p.role === 'inside' && p.roleSet) || (p.role !== 'sticks' && NO_AUTO_OPENING.has(kindOfPart(p))) ? { noOpen: true } : {}) });
  const flat = bi >= 0 ? a.parts.map((p, i) => (live(p) && isLayer(p) ? orientBox(ea.parts[i].bbox, M) : null)).filter(Boolean) : []; // the board is as thick as its layers make it
  const withLayers = bb && { min: [bb.min[0], Math.min(bb.min[1], ...flat.map((b) => b.min[1])), bb.min[2]], max: [bb.max[0], Math.max(bb.max[1], ...flat.map((b) => b.max[1])), bb.max[2]] };
  const wrapped = []; // components made from tag "component": the ones that may be merged
  // E5: with real part shapes (pcb.partShapes 'real') and the preview mesh in memory, a part's box is the true box of its vertices as drawn
  // (a turned part no longer gets the box of its turned box) and it gets an outline: its y-z shadow. No mesh: boxes, as before.
  const real = shapesMode(pcb) === 'real', pv = real ? previewCache.get(assetId, a) : null, shapeOf = new Map();
  const shaped = (idx) => {
    if (!pv || !pv.parts[idx]) return null;
    if (!shapeOf.has(idx)) { let r = null; try { r = outlineOfVerts(partVerts(a, pv, idx)); } catch (_) { r = null; } shapeOf.set(idx, r && r.box ? r : null); }
    return shapeOf.get(idx);
  };
  const realBox = (idx, box) => { const r = shaped(idx); return r ? r.box : box; };
  const withOutline = (idx) => { const r = shaped(idx); return r && r.outline ? { outline: r.outline } : {}; };
  for (const [idx, p0] of a.parts.entries()) {
    if (!live(p0)) continue;
    const p = { ...p0, bbox: orientBox(ea.parts[idx].bbox, M) }; // the enclosure frame
    if (p.tag === 'board' || p.tag === 'component' || p.tag === 'keepout' || p.tag === 'keep') kept.push({ source: assetId, part: idx });
    if (p.tag === 'board') comps.push({ _o: idx, name: uniq(safe(p.name, p.i), wasPart.get(idx)), kind: 'box', role: 'board', box: idx === bi ? boxOf(withLayers) : boxOf(p.bbox), source: assetId, part: idx, clearance: 'normal', insert: 'rear', cradle: { t: 1.2, rear: true }, wall: { extra: 1.0 } });
    else if (p.tag === 'component') wrapped.push({ idx, p, box: real ? realBox(idx, boxOf(p.bbox)) : boxOf(p.bbox) });
    else if (p.tag === 'keepout') comps.push({ _o: idx, name: uniq(safe(p.name, p.i), wasPart.get(idx)), kind: 'box', role: 'keepout', box: real ? realBox(idx, boxOf(p.bbox)) : boxOf(p.bbox), ...(real ? withOutline(idx) : {}), source: assetId, part: idx, clearance: 'normal' });
    else if (p.tag === 'keep') keeps.push({ name: uniq(safe(p.name, p.i)), source: assetId, pi: idx, ...(offOf(p0).some((v) => v) ? { offset: offOf(p0).slice() } : {}), part: { bbox: { min: p0.bbox.min, max: p0.bbox.max } }, boxes: [boxOf(p.bbox)] }); // part.bbox stays in the STEP frame: the kernel finds the solid by it, then turns it
  }
  // which wrapped parts get a keep-out of their own
  const slots = Math.max(1, MAX_COMPONENTS - comps.length);
  let single = wrapped, merge = [];
  if (wrapped.length > slots) {
    const mine = (w) => !!setup(w.idx), small = (w) => w.p.role !== 'sticks' && !mine(w) && boxVol(w.box) < SMALL_VOL; // a part with a mass, a limit or a lock of its own is never merged away
    const big = wrapped.filter((w) => !small(w)).sort((x, y) => mine(y) - mine(x) || boxVol(y.box) - boxVol(x.box)), sm = wrapped.filter(small);
    const keepSingle = Math.max(1, slots - CLUSTER_SLOTS);
    single = big.slice(0, keepSingle); merge = [...big.slice(keepSingle), ...sm];
    // a small part inside another keep-out (grown by 0.2 mm) needs none of its own
    const cover = [...comps.map((c) => c.box), ...single.map((w) => w.box)];
    merge = merge.filter((w) => !cover.some((b) => inside(w.box, b, 0.2)));
  }
  for (const w of single) comps.push({ _o: w.idx, name: uniq(safe(w.p.name, w.p.i), wasPart.get(w.idx)), kind: 'box', role: 'component', box: w.box, ...(real ? withOutline(w.idx) : {}), source: assetId, part: w.idx, clearance: 'normal', insert: 'rear', cradle: { t: 1.2, rear: true }, wall: { extra: 1.0 }, ...flags(w.p) });
  if (merge.length) {
    const cl = clusterBoxes(merge.map((w) => ({ i: w.idx, box: w.box })), Math.max(1, MAX_COMPONENTS - comps.length));
    for (const c of cl) { const o = wasGroup.get(c.members.join()); if (o) used.add(o.name); }
    cl.forEach((c, k) => comps.push({ _o: Math.min(...c.members), name: uniq(`Small parts ${k + 1} x${c.members.length}`, wasGroup.get(c.members.join())), kind: 'box', role: 'component', box: c.box, source: assetId, members: c.members, clearance: 'normal', insert: 'rear', wall: { extra: 1.0 } }));
  }
  comps.sort((x, y) => x._o - y._o); for (const c of comps) delete c._o; // the keep-outs follow the order of the solids in the file
  if (comps.length > 12) for (const c of comps) if (c.role !== 'board') delete c.cradle; // with this many keep-outs a sleeve around each would fill the body: only the board keeps its cradle
  const replaced = [];
  for (const c of comps) { putSetup(c, c.members ? setupOf(wasGroup.get(c.members.join())) : setup(c.part)); if (typeof c.part === 'number') { mark.add(c.part); delete a.parts[c.part].setup; } }
  for (const c of was) { // a part that is left out now, or a group with other parts in it: what was set is kept on the part, or said
    if (typeof c.part === 'number') { if (!mark.has(c.part)) stashSetup(a, c); } else if (Array.isArray(c.members) && !comps.some((x) => x.members && x.members.join() === c.members.join()) && setupOf(c)) replaced.push(`what was set on "${c.name}" went with it: its parts are grouped another way now`);
  }
  pcb.components = [...keepOld, ...comps];
  pcb.keep = keeps;
  pcb.kept = [...(pcb.kept || []).filter((k) => k.source !== assetId), ...kept];
  P.pcb = pcb;
  let added = false;
  if (comps.length && P.features.some((f) => f.type === 'enclosure')) P.settings.kernel = 'occt'; // the enclosure feature is B-rep only
  if (addFeature && comps.length && !P.features.some((f) => f.type === 'enclosure')) {
    P.settings.kernel = 'occt';
    P.features.push(defaultFeature('enclosure', { name: 'PCB enclosure', spec: autoSpec(pcb) }));
    added = true;
  }
  return { project: P, components: comps.length, keeps: keeps.length, addedFeature: added, wrapped: kept.length, merged: merge.length, replaced };
}
const SMALL_VOL = 20, CLUSTER_SLOTS = 8;
const boxVol = (b) => Math.max(b[1] - b[0], 0.01) * Math.max(b[3] - b[2], 0.01) * Math.max(b[5] - b[4], 0.01);
const inside = (a, b, m) => [0, 1, 2].every((k) => a[2 * k] >= b[2 * k] - m && a[2 * k + 1] <= b[2 * k + 1] + m);
