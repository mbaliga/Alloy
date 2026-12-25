// E8 (roadmap F6): templates and style packs shipped as extensions.
//
// A TEMPLATE is a mount for the enclosure (a DIN rail clip, wall ears, desk feet ...). Its package contributes, in the manifest:
//   featureTypes[]  the recipe, declared with "frame": "enclosure": expand(values) receives values.frame (below) and returns built-in
//                   feature specs (box, cylinder, hole, slot ...). The kernel builds those; the package never makes geometry itself.
//   checks[]        its scorecard rows. A check receives input.frame too.
//   templates[]     { id, label, kind: "mount", featureType, checks?, words[], options?[], ai, architectures?[], quality, source }
// A STYLE PACK is data only (manifest `stylePacks[]`): which body style and texture the enclosure takes, a corner radius scale, a colour
// and a rubric for the critic. Applying one writes those values into the enclosure feature, and records the pack (with a copy of its
// values and of what it replaced) on that feature, so a saved project builds the same when the package is gone (EXTENSIONS_SPEC 2.4).
//
// The ops (typed, validated, lock-checked, undoable like any other):
//   { op: "apply_template", template: "din-rail" | "<ext>/<id>", set?: { field: value } }   adds (or updates) the mount feature on the base body
//   { op: "remove_template", template }                                                     removes it
//   { op: "apply_style", pack: "workshop" | "<ext>/<id>" }                                   writes the pack into the enclosure
//   { op: "remove_style" }                                                                  puts back what the pack replaced
// The rules reader reads the words the packages declare (planTemplates); the AI is told the ops and the installed entries (templatesPrompt).
// Forge itself ships no template or style pack: with none installed nothing here changes a design, a prompt or a rules reply.
import { makeScope } from '../expr.js';
import { caseFrame } from '../meaning-types.js';
import { stationsFor, coord, frameOf } from '../../templates/pcb-enclosure/generate.js';
import { clamshellPlan } from '../../templates/pcb-enclosure/clamshell.js';
import { cutBoxes } from '../vents.js';
import { partTypeOf } from '../part-types.js';
import { snapStrainOf } from '../analysis/materials.js';

export const ARCHS = ['sleeve', 'clamshell', 'snap', 'slide'];
export const STYLE_FIELDS = {
  style: { kind: 'enum', opts: ['monolith', 'bullet', 'cell'] },
  textureDensity: { kind: 'num', min: 0.3, max: 3 },
  textureDepth: { kind: 'num', min: 0.2, max: 1.2 },
  textureGap: { kind: 'num', min: 0.6, max: 3 },
  textureSeed: { kind: 'num', min: 0, max: 9999 },
};
const TEMPLATES = new Map(); // ext id -> [template]
const PACKS = new Map(); // ext id -> [style pack]
const r2 = (v) => Math.round(v * 100) / 100;
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const WORD = /^[a-z0-9][a-z0-9 '+-]{2,39}$/;
const words = (list, at) => {
  if (!Array.isArray(list) || !list.length || list.length > 16) throw new Error(`${at}: words must be a list of 1 to 16 phrases`);
  for (const w of list) if (typeof w !== 'string' || !WORD.test(w)) throw new Error(`${at}: "${String(w).slice(0, 40)}" is not a phrase of 3 to 40 lower-case letters, digits, spaces, ' + and -`);
};

// ───────────────────────── validation and the registry (filled by src/ext/registry.js at install)

/** Check one template entry against its own manifest. Throws with the field that is wrong. */
export function validateTemplate(t, manifest) {
  const at = `template "${(t && t.id) || '?'}"`, c = (manifest && manifest.contributes) || {};
  if (!t || typeof t !== 'object') throw new Error('a template must be an object');
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(t.id || '')) throw new Error(`${at}: id must be lower case letters, digits and dashes`);
  if (typeof t.label !== 'string' || !t.label || t.label.length > 80) throw new Error(`${at}: needs a label`);
  if (t.kind !== 'mount') throw new Error(`${at}: kind must be "mount" (the only kind of template this Forge applies)`);
  const ft = (c.featureTypes || []).find((x) => x.id === t.featureType);
  if (!ft) throw new Error(`${at}: featureType "${t.featureType}" is not declared in contributes.featureTypes`);
  if (ft.frame !== 'enclosure') throw new Error(`${at}: its feature type "${ft.id}" must declare "frame": "enclosure" (a mount is placed on the enclosure)`);
  for (const id of t.checks || []) if (!(c.checks || []).some((x) => x.id === id)) throw new Error(`${at}: check "${id}" is not declared in contributes.checks`);
  words(t.words, at);
  if (typeof t.ai !== 'string' || t.ai.length < 20 || t.ai.length > 600) throw new Error(`${at}: ai must say in 20 to 600 characters what the template does and its fields`);
  if (t.architectures != null && !(Array.isArray(t.architectures) && t.architectures.length && t.architectures.every((a) => ARCHS.includes(a)))) throw new Error(`${at}: architectures must be a list from ${ARCHS.join(', ')}`);
  if (!['typical', 'datasheet', 'measured'].includes(t.quality)) throw new Error(`${at}: quality must be typical, datasheet or measured`);
  if (typeof t.source !== 'string' || t.source.length < 8 || /https?:/.test(t.source)) throw new Error(`${at}: needs a source in words (the kind of document the numbers come from), no link`);
  const fields = new Map(ft.fields.map((f) => [f.k, f]));
  for (const o of t.options || []) {
    if (!o || typeof o !== 'object') throw new Error(`${at}: an option must be an object`);
    if (o.words != null) words(o.words, `${at} option`);
    if (o.number != null && !['mm', 'degrees'].includes(o.number)) throw new Error(`${at}: an option's number must be "mm" or "degrees"`);
    if (!o.words && !o.number) throw new Error(`${at}: an option needs words or a number`);
    if (o.number && (typeof o.field !== 'string' || !fields.has(o.field) || fields.get(o.field).kind !== 'num')) throw new Error(`${at}: a number option needs a num field of "${ft.id}"`);
    for (const [k, v] of Object.entries(o.set || {})) {
      const fd = fields.get(k); if (!fd) throw new Error(`${at}: option sets "${k}", which is not a field of "${ft.id}"`);
      if (fd.kind === 'enum' && !fd.opts.includes(v)) throw new Error(`${at}: option sets ${k} to "${v}", not one of ${fd.opts.join(', ')}`);
      if (fd.kind === 'num' && !fin(v)) throw new Error(`${at}: option sets ${k} to a value that is not a number`);
    }
  }
  return t;
}

/** Check one style pack entry. Throws with the field that is wrong. */
export function validateStylePack(p) {
  const at = `style pack "${(p && p.id) || '?'}"`;
  if (!p || typeof p !== 'object') throw new Error('a style pack must be an object');
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(p.id || '')) throw new Error(`${at}: id must be lower case letters, digits and dashes`);
  if (typeof p.label !== 'string' || !p.label || p.label.length > 80) throw new Error(`${at}: needs a label`);
  words(p.words, at);
  if (typeof p.ai !== 'string' || p.ai.length < 20 || p.ai.length > 400) throw new Error(`${at}: ai must say in 20 to 400 characters what the pack does`);
  const set = p.set || {};
  if (typeof set !== 'object' || Array.isArray(set)) throw new Error(`${at}: set must be an object`);
  for (const [k, v] of Object.entries(set)) {
    const s = STYLE_FIELDS[k]; if (!s) throw new Error(`${at}: set.${k} is not a style field (${Object.keys(STYLE_FIELDS).join(', ')})`);
    if (s.kind === 'enum' && !s.opts.includes(v)) throw new Error(`${at}: set.${k} must be one of ${s.opts.join(', ')}`);
    if (s.kind === 'num' && !(fin(v) && v >= s.min && v <= s.max)) throw new Error(`${at}: set.${k} must be a number from ${s.min} to ${s.max}`);
  }
  if (p.radiusScale != null && !(fin(p.radiusScale) && p.radiusScale >= 0.3 && p.radiusScale <= 2)) throw new Error(`${at}: radiusScale must be from 0.3 to 2`);
  if (p.color != null && !/^#[0-9a-f]{6}$/i.test(p.color)) throw new Error(`${at}: color must be #rrggbb`);
  if (p.rubric != null && !(typeof p.rubric === 'string' && p.rubric.length <= 600)) throw new Error(`${at}: rubric must be text of at most 600 characters`);
  if (!Object.keys(set).length && p.radiusScale == null && p.color == null) throw new Error(`${at}: a style pack must change something (set, radiusScale or color)`);
  return p;
}

/** Validate everything a manifest contributes here. Called before a package is stored, so a bad entry refuses the install. */
export function validateContributions(manifest) {
  const c = (manifest && manifest.contributes) || {};
  for (const t of c.templates || []) validateTemplate(t, manifest);
  for (const p of c.stylePacks || []) validateStylePack(p);
}
export function registerTemplates(manifest) {
  unregisterTemplates(manifest.id);
  validateContributions(manifest);
  const c = manifest.contributes || {}, copy = (x) => JSON.parse(JSON.stringify(x));
  if ((c.templates || []).length) TEMPLATES.set(manifest.id, c.templates.map((t) => ({ ...copy(t), ext: manifest.id, extName: manifest.name, extVersion: manifest.version, extChecks: (c.checks || []).map((x) => x.id) })));
  if ((c.stylePacks || []).length) PACKS.set(manifest.id, c.stylePacks.map((p) => ({ ...copy(p), ext: manifest.id, extName: manifest.name, extVersion: manifest.version })));
}
export function unregisterTemplates(extId) { TEMPLATES.delete(extId); PACKS.delete(extId); }
export const templateList = () => [...TEMPLATES.values()].flat();
export const stylePackList = () => [...PACKS.values()].flat();
export const hasTemplates = () => TEMPLATES.size > 0 || PACKS.size > 0;

function find(list, ref, what) {
  const s = String(ref || '');
  const hit = s.includes('/') ? list.filter((x) => `${x.ext}/${x.id}` === s) : list.filter((x) => x.id === s);
  if (hit.length === 1) return hit[0];
  if (hit.length > 1) throw new Error(`"${s}" names ${hit.length} ${what}s (${hit.map((x) => `${x.ext}/${x.id}`).join(', ')}): give the full id`);
  const have = list.map((x) => x.id);
  throw new Error(have.length ? `no ${what} "${s}" is installed (installed: ${have.join(', ')})` : `no ${what} "${s}": no extension with ${what}s is installed`);
}
export const findTemplate = (ref) => find(templateList(), ref, 'template');
export const findStylePack = (ref) => find(stylePackList(), ref, 'style pack');

// ───────────────────────── the frame a mount is placed in (enclosure frame: x length, y up, z width)

const enclosureOf = (P) => (P.features || []).find((f) => f.type === 'enclosure' && !f.suppressed) || null;
const archOf = (f) => (ARCHS.includes(f.architecture) ? f.architecture : 'sleeve');
const PLUG_PATH = 12; // mm kept free in front of a connector opening when its part has no type (a typical plug and a finger)
const SCREWDRIVER = 12; // mm kept free under a case screw's counterbore, for the screwdriver

/**
 * The numbers a mount needs, from the document alone (no build): the outer box, the flat part of the bottom face, the straight band of
 * the side walls, the base body, and every opening with the room in front of it that a mount must leave clear. null without an enclosure.
 */
export function enclosureFrame(P) {
  const f = enclosureOf(P); if (!f) return null;
  const F = caseFrame(P, f); if (!F) return null;
  const sc = makeScope(P.params || []);
  const ev = (x, d) => { try { const v = sc.ev(String(x)); return Number.isFinite(v) ? v : d; } catch (_) { return d; } };
  const wall = ev(f.wall, 1.6), clearance = ev(f.clearance, 0.3), arch = archOf(f);
  const st = stationsFor({ stations: f.spec.stations, style: f.style }, { xFront: F.x0, xRear: F.x1 }, f.style);
  const hbMax = Math.max(...st.map((s) => s.hb)), ybMin = Math.min(...st.map((s) => s.yb)), ytMax = Math.max(...st.map((s) => s.yt));
  const full = st.filter((s) => Math.abs(s.hb - hbMax) < 1e-6 && Math.abs(s.yb - ybMin) < 1e-6);
  const rows = full.length ? full : st;
  const xa = Math.min(...rows.map((s) => s.x)), xb = Math.max(...rows.map((s) => s.x));
  const rb = Math.max(...rows.map((s) => s.rb)), rt = Math.max(...rows.map((s) => s.rt)), zc = F.zc;
  const xFront = Math.min(...st.map((s) => s.x), Number.isFinite(+f.spec.xFront) ? +f.spec.xFront : Infinity), xRear = Math.max(F.x1, ...st.map((s) => s.x));
  const board = ((P.pcb && P.pcb.components) || []).find((c) => c.role === 'board' && c.box);
  const baseTop = arch === 'clamshell' || arch === 'snap' ? (board ? board.box[3] : ytMax) : arch === 'slide' ? ytMax - 2 * wall : ytMax; // the two halves part at the board's top face; a slide lid is about two walls thick
  const outer = { min: [xFront, ybMin, zc - hbMax], max: [xRear, ytMax, zc + hbMax] };
  const open = [];
  const grow = (box, d) => { // reach out of the case along every axis the opening crosses
    const b = box.slice();
    for (let k = 0; k < 3; k++) {
      if (b[2 * k + 1] > outer.max[k] - wall - 0.5) b[2 * k + 1] = Math.max(b[2 * k + 1], outer.max[k]) + d;
      if (b[2 * k] < outer.min[k] + wall + 0.5) b[2 * k] = Math.min(b[2 * k], outer.min[k]) - d;
    }
    return b.map(r2);
  };
  const ref = { xFront: F.x0, xRear: F.x1 };
  for (const c of (P.pcb && P.pcb.cutouts) || []) {
    if (!c.box || c.shape === 'cylinder') continue;
    let box; try { box = c.box.map((v) => coord(v, ref)); } catch (_) { continue; }
    const part = String(c.name || '').replace(/^port:\s*/, ''), pt = partTypeOf(P.pcb, part);
    const path = pt && pt.req && fin(pt.req.path) ? pt.req.path : PLUG_PATH;
    open.push({ name: c.name || 'opening', kind: /^port:/.test(c.name || '') ? 'port' : 'cutout', ...(pt && pt.kind ? { part: pt.kind } : {}), box: grow(box, path) });
  }
  const body = f.body || 'Shell';
  for (const g of cutBoxes(P)) {
    if (g.body !== body && g.body !== '*') continue;
    for (const b of g.boxes) open.push({ name: g.name, kind: 'cut', box: grow([b.lo[0], b.hi[0], b.lo[1], b.hi[1], b.lo[2], b.hi[2]], 1) });
  }
  // a clamshell is screwed together from below: each screw's counterbore and the room for a screwdriver under it stay open
  if (arch === 'clamshell' && f.spec.clamshell) {
    try {
      const e = { wall, clearance, fastener: f.fastener || 'M2', style: f.style, stations: f.spec.stations, xFront: f.spec.xFront, xRear: f.spec.xRear ?? null, yBottom: f.spec.yBottom, clamshell: f.spec.clamshell };
      const ref2 = frameOf(P.pcb, e), plan = clamshellPlan(P.pcb, e, stationsFor(e, ref2, f.style), ref2);
      for (const b of plan.bolts || []) if (fin(b.x) && fin(b.z) && fin(b.headR)) {
        const r = b.headR + 0.5;
        open.push({ name: `case screw ${b.name || ''}`.trim(), kind: 'screw', box: [b.x - r, b.x + r, ybMin - SCREWDRIVER, fin(b.yHS) ? b.yHS : ybMin + 2, b.z - r, b.z + r].map(r2) });
      }
    } catch (_) { /* no plan: nothing more to keep open */ }
  }
  // what is in the case, as boxes: a mount that lets something in through a wall (a cable) must miss them
  const inside = ((P.pcb && P.pcb.components) || []).filter((c) => Array.isArray(c.box) && c.box.length === 6 && c.box.every(fin)).map((c) => ({ name: c.name || 'part', kind: c.role === 'board' ? 'board' : 'part', box: c.box.map(r2) }));
  let material = null;
  try { const m = snapStrainOf(P, body); material = { name: m.material.name, allowableStrain: m.value, quality: m.quality, assumed: !!m.assumed }; } catch (_) { material = null; }
  return {
    architecture: arch, body, lid: f.capBody || 'Cap', wall: r2(wall), clearance: r2(clearance),
    outer: { min: outer.min.map(r2), max: outer.max.map(r2) }, zc: r2(zc), hb: r2(hbMax), rb: r2(rb), rt: r2(rt), baseTop: r2(baseTop),
    bottom: { y: r2(ybMin), x: [r2(xa), r2(xb)], z: [r2(zc - (hbMax - rb)), r2(zc + (hbMax - rb))] },
    side: { y: [r2(ybMin + rb), r2(Math.min(ytMax - rt, baseTop))], x: [r2(xa), r2(xb)] },
    open, inside, material,
  };
}

// ───────────────────────── the ops

const needEnclosure = (P) => {
  const f = enclosureOf(P);
  if (!f) throw new Error('there is no enclosure yet: run design_enclosure first, then apply the template');
  return f;
};
/** Make sure the package is recorded in the project, so a saved file says what it needs; refused when the person switched it off here. */
function recordExtension(P, x, log) {
  P.extensions = Array.isArray(P.extensions) ? P.extensions : [];
  const e = P.extensions.find((y) => y.id === x.ext);
  if (e && e.enabled === false) throw new Error(`"${x.extName}" is switched off in this project; switch it on in Settings > Extensions first`);
  if (!e) { P.extensions.push({ id: x.ext, enabled: true, name: x.extName, version: x.extVersion, checks: x.extChecks || [] }); log.push(`+ extension ${x.ext} recorded in the project (it is installed; the file now says it needs "${x.extName}")`); }
  else { const want = x.extChecks || []; if (want.some((c) => !(e.checks || []).includes(c))) e.checks = [...new Set([...(e.checks || []), ...want])]; }
}
const mountsOf = (P, t) => (P.features || []).filter((f) => f.template === `${t.ext}/${t.id}` || (f.ext === t.ext && f.type === `${t.ext}/${t.featureType}`));

/** apply_template / remove_template / apply_style / remove_style. h = { defaultFeature, normalizeFeatureFields, featureLocked, guardBody, typeDef }. */
export function templateOp(P, op, h) {
  if (op.op === 'apply_template') {
    const t = findTemplate(op.template), f = needEnclosure(P), arch = archOf(f), log = [];
    if (t.architectures && !t.architectures.includes(arch)) throw new Error(`"${t.label}" works with ${t.architectures.join(', ')}, not with a ${arch}`);
    const type = `${t.ext}/${t.featureType}`, T = h.typeDef(type);
    if (!T) throw new Error(`"${t.label}" needs its feature type "${type}", which is not registered`);
    const set = op.set == null ? {} : op.set;
    if (typeof set !== 'object' || Array.isArray(set)) throw new Error('apply_template: set must be an object of field values');
    const allowed = new Set(T.fields.map((x) => x.k));
    const bad = Object.keys(set).filter((k) => !allowed.has(k));
    if (bad.length) throw new Error(`"${t.label}" has no field(s) ${bad.join(', ')} (its fields: ${[...allowed].join(', ')})`);
    const body = f.body || 'Shell';
    h.guardBody(P, body, 'add');
    recordExtension(P, t, log);
    const have = mountsOf(P, t);
    if (have.length) {
      const m = have[0];
      if (h.featureLocked(P, m)) throw new Error(`"${m.name}" is locked by the user — cannot change it`);
      const merged = h.normalizeFeatureFields({ ...m, ...set, type: m.type });
      for (const k of Object.keys(set)) m[k] = merged[k];
      m.body = body; m.suppressed = false;
      log.push(`~ ${t.label} "${m.name}"${Object.keys(set).length ? ': ' + Object.keys(set).map((k) => `${k} ${JSON.stringify(m[k])}`).join(', ') : ' (already there)'}`);
      return log;
    }
    const feat = h.defaultFeature(type, h.normalizeFeatureFields({ type, ...set }));
    Object.assign(feat, { name: t.label, body, op: 'add', template: `${t.ext}/${t.id}` });
    P.features.push(feat);
    log.push(`+ ${t.label} on the ${body} (${arch}), from "${t.extName}"`);
    return log;
  }
  if (op.op === 'remove_template') {
    const t = findTemplate(op.template), have = mountsOf(P, t);
    if (!have.length) throw new Error(`there is no "${t.label}" in this design`);
    for (const m of have) if (h.featureLocked(P, m)) throw new Error(`"${m.name}" is locked by the user — cannot remove it`);
    P.features = P.features.filter((x) => !have.includes(x));
    return have.map((m) => `− ${m.type} "${m.name}"`);
  }
  if (op.op === 'apply_style') {
    const p = findStylePack(op.pack), f = needEnclosure(P), log = [];
    if (h.featureLocked(P, f)) throw new Error(`"${f.name}" is locked by the user — cannot change its style`);
    const body = f.body || 'Shell';
    if (p.color) h.guardBody(P, body, 'add');
    let lid = f.capBody || 'Cap'; try { h.guardBody(P, lid, 'add'); } catch (_) { lid = null; } // a lid the person locked keeps its colour
    if (f.stylePack) restoreStyle(P, f); // a second pack replaces the first: start from what was there before any pack
    const before = { fields: Object.fromEntries(Object.keys(STYLE_FIELDS).map((k) => [k, f[k] ?? null])), radii: radiiOf(f), color: (P.bodies && P.bodies[body] && P.bodies[body].color) || null, ...(p.color && lid ? { lid: { name: lid, color: (P.bodies && P.bodies[lid] && P.bodies[lid].color) || null } } : {}) };
    const values = { set: { ...(p.set || {}) }, radiusScale: p.radiusScale ?? null, color: p.color || null };
    const depthCap = f.spec && f.spec.compact && f.spec.compact.level > 0 && fin(f.spec.compact.textureDepth) ? f.spec.compact.textureDepth : null;
    for (const [k, v] of Object.entries(values.set)) {
      let val = v;
      if (k === 'textureDepth' && depthCap != null && v > depthCap) { val = depthCap; log.push(`texture ${v} mm deep was cut to ${depthCap} mm, so 0.6 mm of this compact wall is left under it`); }
      f[k] = STYLE_FIELDS[k].kind === 'num' ? String(val) : val;
    }
    if (values.radiusScale != null) scaleRadii(f, values.radiusScale);
    if (values.radiusScale > 1 && archOf(f) === 'snap') log.push('the corners stay as they were: fuller ones would touch the snap hooks');
    if (values.radiusScale > 1 && archOf(f) === 'slide') log.push('the top corners stay as they were: the rails of the lid need them; the bottom ones are fuller');
    if (values.color) { P.bodies = P.bodies || {}; for (const n of [body, lid]) if (n) P.bodies[n] = { ...(P.bodies[n] || {}), color: values.color }; }
    f.stylePack = { ext: p.ext, id: p.id, label: p.label, name: p.extName, version: p.extVersion, values, ...(p.rubric ? { rubric: p.rubric } : {}), before };
    log.unshift(`~ style pack "${p.label}" on "${f.name}": ${describeStyle(values)}`);
    return log;
  }
  if (op.op === 'remove_style') {
    const f = needEnclosure(P);
    if (!f.stylePack) throw new Error(`"${f.name}" has no style pack`);
    if (h.featureLocked(P, f)) throw new Error(`"${f.name}" is locked by the user — cannot change its style`);
    const label = f.stylePack.label; restoreStyle(P, f);
    return [`~ style pack "${label}" taken off "${f.name}": its style, texture, corners and colour are as they were before it`];
  }
  throw new Error(`unknown op "${op.op}"`);
}

export const describeStyle = (v) => [
  v.set.style && `${v.set.style} body`, v.set.textureDensity != null && `texture density ${v.set.textureDensity}`, v.set.textureDepth != null && `${v.set.textureDepth} mm deep`,
  v.set.textureGap != null && `${v.set.textureGap} mm land`, v.radiusScale != null && `corner radii x${v.radiusScale}`, v.color && `colour ${v.color}`,
].filter(Boolean).join(', ');

/** The corner radii (columns 5 and 6) of both station tables, to put back later. */
function radiiOf(f) {
  const out = {};
  for (const k of ['monolith', 'bullet']) if (Array.isArray(f.spec && f.spec.stations && f.spec.stations[k])) out[k] = f.spec.stations[k].map((r) => [r[5], r[6]]);
  return out;
}
/**
 * Scale the corner radii, never below 0.4 mm nor past what the section can take. A fuller corner would run into the rails of a sliding lid
 * (they need the top corners at 1 mm or less) or the hooks of a snap-fit, so there the corners that hold them grow no further than they are.
 */
function scaleRadii(f, s) {
  const arch = archOf(f), sb = arch === 'snap' ? Math.min(s, 1) : s, st = arch === 'snap' || arch === 'slide' ? Math.min(s, 1) : s;
  for (const k of ['monolith', 'bullet']) {
    const tab = f.spec && f.spec.stations && f.spec.stations[k]; if (!Array.isArray(tab)) continue;
    for (const r of tab) {
      const lim = Math.max(0.4, Math.min(+r[1], +r[2], (+r[4] - +r[3]) / 2) - 0.2);
      r[5] = r2(Math.max(0.4, Math.min(lim, +r[5] * sb))); r[6] = r2(Math.max(0.4, Math.min(lim, +r[6] * st)));
    }
  }
}
function restoreStyle(P, f) {
  const sp = f.stylePack; if (!sp) return;
  const b = sp.before || {};
  for (const [k, v] of Object.entries(b.fields || {})) { if (v == null) delete f[k]; else f[k] = v; }
  for (const [k, list] of Object.entries(b.radii || {})) {
    const tab = f.spec && f.spec.stations && f.spec.stations[k];
    if (Array.isArray(tab) && tab.length === list.length) tab.forEach((r, i) => { r[5] = list[i][0]; r[6] = list[i][1]; });
  }
  const body = f.body || 'Shell';
  for (const [n, c] of [[body, b.color], ...(b.lid ? [[b.lid.name, b.lid.color]] : [])]) if (P.bodies && P.bodies[n]) { if (c) P.bodies[n].color = c; else delete P.bodies[n].color; }
  delete f.stylePack;
}

/**
 * design_enclosure writes a new station table; a style pack on the feature keeps its corners. Called by src/assembly-design.js after it
 * replaces the spec. Uses the copy of the values in the document, so it works with the package gone. No pack: nothing happens.
 */
export function reapplyStyle(f) {
  const sp = f && f.stylePack; if (!sp || !sp.values) return null;
  sp.before = { ...(sp.before || {}), radii: radiiOf(f) };
  if (sp.values.radiusScale != null) scaleRadii(f, sp.values.radiusScale);
  return `style pack "${sp.label}": corner radii x${sp.values.radiusScale ?? 1} kept on the new body`;
}

// ───────────────────────── what the AI is told and shown

/** The installed templates and packs, and what the design uses, for projectForAI. undefined when nothing is installed or used. */
export function templatesForAI(P) {
  const t = templateList(), s = stylePackList();
  const enc = enclosureOf(P || {}), used = enc && enc.stylePack;
  const mounts = ((P && P.features) || []).filter((f) => f.template).map((f) => ({ id: f.id, template: f.template, installed: templateList().some((x) => `${x.ext}/${x.id}` === f.template) }));
  if (!t.length && !s.length && !used && !mounts.length) return undefined;
  return {
    templates: t.map((x) => ({ id: x.id, ext: x.ext, label: x.label, works_with: x.architectures || ARCHS })),
    style_packs: s.map((x) => ({ id: x.id, ext: x.ext, label: x.label })),
    ...(mounts.length ? { mounts } : {}),
    ...(used ? { style_pack: { id: used.id, ext: used.ext, label: used.label, installed: s.some((x) => x.ext === used.ext && x.id === used.id), ...(used.rubric ? { rubric: used.rubric } : {}) } } : {}),
  };
}

/** System prompt lines. Empty when no template or style pack is installed, so the prompt is unchanged without them. */
export function templatesPrompt() {
  const t = templateList(), s = stylePackList();
  if (!t.length && !s.length) return '';
  return /* copy-audit:keep model prompt */ `TEMPLATES AND STYLE PACKS (E8, from installed extensions; listed in project.templates):
 {"op":"apply_template","template":"<id>","set":{...}}   (adds a mount to the enclosure's base body (sleeve: the Shell; clamshell, snap, slide: the base half, also "Shell"), or changes the one there. Needs an enclosure: run design_enclosure first. set = only the template's own fields. The template's checks join the scorecard. Locks are respected.)
 {"op":"remove_template","template":"<id>"}
 {"op":"apply_style","pack":"<id>"}   (writes the pack's body style, texture, corner radii and colour into the enclosure; a second pack replaces the first)
 {"op":"remove_style"}   (puts back what the pack replaced)
${t.map((x) => ` template "${x.id}" (${x.label}): ${x.ai}`).join('\n')}${t.length && s.length ? '\n' : ''}${s.map((x) => ` style pack "${x.id}" (${x.label}): ${x.ai}`).join('\n')}
Never build a mount from boxes yourself: use apply_template. If a mount or style the person asks for is not listed, say which extension it needs.`;
}

// ───────────────────────── the rules reader (no model)

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phrase = (w) => new RegExp(`(?:^|[^a-z0-9])${esc(w).replace(/[ -]/g, '[ -]?')}(?=$|[^a-z0-9])`);
const NUMRE = { mm: /(\d+(?:\.\d+)?)\s*mm\b/, degrees: /(\d+(?:\.\d+)?)\s*(?:°|deg(?:rees?)?\b)/ };

/**
 * Words of the installed templates and style packs in a request. Returns null when there are none, else
 * { ops, said, rest } where rest is the text with those words taken out (so the rest of the rules reader reads the rest).
 */
export function planTemplates(text, project) {
  const t = ` ${String(text || '').toLowerCase()} `;
  const ops = [], said = []; let rest = t;
  if (/\b(?:remove|take off|drop|delete|no|without)\b/.test(t)) {
    for (const x of templateList()) {
      const w = x.words.find((v) => new RegExp(`\\b(?:remove|take off|drop|delete|no|without)\\s+(?:the\\s+|a\\s+|any\\s+)?${esc(v).replace(/[ -]/g, '[ -]?')}`).test(t));
      if (w && mountsOf(project || { features: [] }, x).length) { ops.push({ op: 'remove_template', template: `${x.ext}/${x.id}` }); said.push(`no ${x.label}`); rest = rest.replace(phrase(w), ' '); }
    }
    const enc = project && enclosureOf(project);
    if (enc && enc.stylePack && /\b(?:remove|take off|drop|without|no)\s+(?:the\s+)?(?:style(?: pack)?|look)\b/.test(t)) { ops.push({ op: 'remove_style' }); said.push('the style pack taken off'); }
    if (ops.length) return { ops, said, rest };
  }
  for (const x of templateList()) {
    const w = x.words.find((v) => phrase(v).test(t)); if (!w) continue;
    rest = rest.replace(phrase(w), ' ');
    const set = {}, how = [];
    for (const o of x.options || []) {
      const ow = (o.words || []).find((v) => phrase(v).test(t));
      if (o.words && !ow) continue;
      if (o.number) { const m = t.match(NUMRE[o.number]); if (!m) continue; Object.assign(set, o.set || {}); set[o.field] = +m[1]; how.push(`${o.field} ${m[1]}${o.number === 'mm' ? ' mm' : '°'}`); rest = rest.replace(m[0], ' '); }
      if (ow) { Object.assign(set, o.set || {}); how.push(ow); rest = rest.replace(phrase(ow), ' '); }
    }
    ops.push({ op: 'apply_template', template: `${x.ext}/${x.id}`, ...(Object.keys(set).length ? { set } : {}) });
    said.push(x.label + (how.length ? ` (${how.join(', ')})` : ''));
  }
  for (const x of stylePackList()) {
    const w = x.words.find((v) => phrase(v).test(t)); if (!w) continue;
    rest = rest.replace(phrase(w), ' ');
    ops.push({ op: 'apply_style', pack: `${x.ext}/${x.id}` }); said.push(`the ${x.label} style pack`);
  }
  return ops.length ? { ops, said, rest } : null;
}
