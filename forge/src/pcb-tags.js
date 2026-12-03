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
import { orientOf, orientBox, turn, IDENTITY } from './assembly.js';
import { effAsset, live, offOf } from './part-ops.js';

export const TAGS = [['', 'Tag…'], ['board', 'board'], ['component', 'component'], ['keepout', 'keep-out'], ['keep', 'keep original'], ['case', 'original case']];
const r3 = (v) => Math.round(v * 1000) / 1000;
const boxOf = (bb) => [r3(bb.min[0]), r3(bb.max[0]), r3(bb.min[1]), r3(bb.max[1]), r3(bb.min[2]), r3(bb.max[2])];
const safe = (s, i) => (String(s || '').replace(/[^\w -]+/g, '').trim().slice(0, 28) || `part ${i}`);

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
  a.orient = axis ? turn(orientOf(a), axis, dir) : [...IDENTITY];
  return P;
}

/** Rebuild pcb.components / pcb.keep from the tagged parts of one assembly asset. Components not tagged are left out. */
export function pcbFromTags(project, assetId, { addFeature = true } = {}) {
  const P = clone(project);
  const a = P.assets[assetId];
  if (!a || a.kind !== 'assembly') throw new Error('not an imported assembly');
  const pcb = Object.assign(emptyPcb(), P.pcb || {});
  const keepOld = (pcb.components || []).filter((c) => c.source !== assetId);
  const used = new Set(keepOld.map((c) => c.name));
  const uniq = (n) => { let k = n, i = 2; while (used.has(k)) k = `${n} ${i++}`; used.add(k); return k; };
  const comps = [], keeps = (pcb.keep || []).filter((k) => k.source !== assetId);
  const M = orientOf(a);
  const ea = effAsset(a); // deleted solids are left out; moved ones are where they were moved to
  for (const [idx, p0] of a.parts.entries()) {
    if (!live(p0)) continue;
    const p = { ...p0, bbox: orientBox(ea.parts[idx].bbox, M) }; // the enclosure frame
    const name = uniq(safe(p.name, p.i));
    if (p.tag === 'board') comps.push({ name, kind: 'box', role: 'board', box: boxOf(p.bbox), source: assetId, part: idx, clearance: 'normal', insert: 'rear', cradle: { t: 1.2, rear: true }, wall: { extra: 1.0 } });
    else if (p.tag === 'component') comps.push({ name, kind: 'box', role: 'component', box: boxOf(p.bbox), source: assetId, part: idx, clearance: 'normal', insert: 'rear', cradle: { t: 1.2, rear: true }, wall: { extra: 1.0 } });
    else if (p.tag === 'keepout') comps.push({ name, kind: 'box', role: 'keepout', box: boxOf(p.bbox), source: assetId, part: idx, clearance: 'normal' });
    else if (p.tag === 'keep') keeps.push({ name, source: assetId, pi: idx, ...(offOf(p0).some((v) => v) ? { offset: offOf(p0).slice() } : {}), part: { bbox: { min: p0.bbox.min, max: p0.bbox.max } }, boxes: [boxOf(p.bbox)] }); // part.bbox stays in the STEP frame: the kernel finds the solid by it, then turns it
  }
  pcb.components = [...keepOld, ...comps];
  pcb.keep = keeps;
  P.pcb = pcb;
  let added = false;
  if (comps.length && P.features.some((f) => f.type === 'enclosure')) P.settings.kernel = 'occt'; // the enclosure feature is B-rep only
  if (addFeature && comps.length && !P.features.some((f) => f.type === 'enclosure')) {
    P.settings.kernel = 'occt';
    P.features.push(defaultFeature('enclosure', { name: 'PCB enclosure', spec: autoSpec(pcb) }));
    added = true;
  }
  return { project: P, components: comps.length, keeps: keeps.length, addedFeature: added };
}
