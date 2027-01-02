// OCCT build session: turns a Forge document (v3) into B-rep shapes, meshes, STEP and check results. Environment-agnostic
// (Worker, Node tests, parity runs): construct it with the ops from makeOps(). It owns the shapes; callers hold build ids.
//
//   const S = createSession(k);
//   const r = S.build(project)        -> { id, bodies, refs, status, params, warnings, fatal? }   (meshes are plain arrays)
//   S.check(r.id, opts)               -> { passed, failed, checks, metrics, scorecard? }
//   S.stepBytes(r.id, names?, turn?, moves?)         -> Uint8Array  (true B-rep STEP)
//   S.dispose(r.id)
import { copiesOf, cutNote, radiusNote, cutsRow } from '../../../core/src/step-notes.js';
import { makeScope } from '../../../core/src/expr.js';
import { TYPES } from '../../../core/src/model.js';
import { holeOcct } from '../../../core/src/hole-types.js'; // HOLES
import { makeModify } from './modify.js'; // F8 modelling tools
import { freeBody } from '../body-ops.js';
import { checkSizes } from '../../../core/src/sizes.js';
import { PROFILE_SOLIDS, isModelling } from '../../../core/src/modelling-types.js';
import { generateEnclosure, throughBox } from '../../../core/templates/pcb-enclosure/generate.js';
import { withTypeRoom } from '../../../core/src/part-types.js'; // E7
import { generateClamshell } from '../../../core/templates/pcb-enclosure/clamshell.js'; // E3: the two-part case
import { generateSnap } from '../../../core/templates/pcb-enclosure/snapfit.js'; // E4: snap-fit halves
import { generateSlide } from '../../../core/templates/pcb-enclosure/slide.js'; // E4: sliding lid
import { snapStrainOf } from '../../../core/src/analysis/materials.js';
import { enclosureScorecard, scorecardToChecks } from './checks.js';
import { bedRows } from '../../../core/src/bed.js';
import { advises } from '../../../core/src/labels.js';
import { reachLimit, ownDepths, heldBack } from '../../../core/src/connector-depth.js';
import { closedRow } from '../../../core/src/box-lid.js';
import { orientOf, orientBox, isIdentity, axisAngle, eulerZYX, apply3, mul3 } from '../../../core/src/assembly.js';
import { exactSpace } from './space-exact.js';
import { resolveParts, featureBox, KEEP_DEFAULT_BODY } from '../../../core/src/keep-region.js';
import { effAsset, offOf, rotOf, partsInBoard } from '../../../core/src/part-ops.js';
import { assetSig, bindParts, shapesMode, MAX_FACES } from '../../../core/src/part-shapes.js'; // E5: one binding of parts to B-rep solids per file; real part shapes in the checks
import { outlineOf } from '../../../core/templates/pcb-enclosure/generate.js';
import { RAW, plainMsg, shownRow } from '../../../core/src/plain.js';
import { meaningStep, meaningRows } from './meaning-build.js'; // E7: button cap, light pipe, label; and what tagged parts need
import { VIEWPORT, bedSize } from '../../../core/src/tokens.js';

const PALETTE = VIEWPORT.body_palette; // packages/tokens/theme.json
const DIR_ROT = { '+z': [0, 0, 0], '-z': [180, 0, 0], '+x': [0, 90, 0], '-x': [0, -90, 0], '+y': [-90, 0, 0], '-y': [90, 0, 0] };
const EPS = 0.02;
/** Do two boxes touch or overlap? a is { min, max } from k.bounds, b is [x0,x1,y0,y1,z0,z1]. */
const boxesMeet = (a, b) => [0, 1, 2].every((q) => a.min[q] <= b[2 * q + 1] + 1e-6 && a.max[q] >= b[2 * q] - 1e-6);
const flat6 = (bb) => [0, 1, 2].flatMap((q) => [bb.min[q], bb.max[q]]);
const r2 = (v) => Math.round(v * 100) / 100;
const b64ToBytes = (b64) => (typeof atob === 'function' ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(b64, 'base64')));

/** Turn a solid read from an assembly's STEP into the enclosure frame with the asset's orientation (the one the keep-out boxes and the preview use). */
export function orientShape(shape, asset) {
  const m = orientOf(asset);
  return isIdentity(m) ? shape : turnShape(shape, m);
}
function turnShape(shape, m) {
  const { angle, axis } = axisAngle(m);
  return shape.clone().rotate(angle, [0, 0, 0], axis);
}

/** The two-part architectures and their generators (E3, E4); anything else is the sleeve. */
const TWO_PART = Object.assign(Object.create(null), { clamshell: generateClamshell, snap: generateSnap, slide: generateSlide }); // no prototype: a stray name is the sleeve

/**
 * CR-1 (11a): the stray-solid row. Each named body must be one connected solid; a body in several pieces fails with the pieces' volumes, so
 * the loose ones can be found (a wall so thick the inner cut splits the shell, a cut that severs a tab). Bodies that are absent are left out.
 */
export function strayRow(k, bodies) {
  const cm3 = (v) => (v >= 50 ? `${(Math.round(v / 100) / 10).toFixed(1)} cm³` : `${Math.round(v * 10) / 10} mm³`); // a small loose piece in mm³, so it never reads 0.0
  const have = bodies.filter(([, sh]) => sh && sh.solids && sh.solids.length), many = [];
  for (const [name, sh] of have) {
    if (sh.solids.length < 2) continue;
    const vols = sh.solids.map((s) => { try { return k.volume(s); } catch (_) { return 0; } }).sort((a, b) => b - a);
    many.push(`${name} is ${sh.solids.length} separate solids (${cm3(vols[0])} and ${vols.slice(1).map(cm3).join(', ')} loose)`);
  }
  const names = have.map(([n]) => n);
  return { check: 'every body is one solid (no stray pieces)', pass: many.length === 0, detail: many.length ? many.join('; ') : `${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || 'no body'} ${names.length > 1 ? 'are one solid each' : 'is one solid'}` };
}

export function createSession(k, { log = () => {} } = {}) {
  const { R } = k;
  const builds = new Map();
  const mod = makeModify(k);
  const sources = new Map(); // asset id -> { sig, shape }
  let nextId = 1;

  async function loadSource(id, asset) {
    const sig = assetSig(asset) + ':' + id; // E5: a hash of the whole file, so a re-import of the same length is read again
    const c = sources.get(id);
    if (c && c.sig === sig) return c.shape;
    const bytes = b64ToBytes(asset.stepB64);
    const shape = await R.importSTEP(new Blob([bytes]));
    sources.set(id, { sig, shape });
    return shape;
  }

  /**
   * E5: parts bound to the B-rep solids of their file, once per file (signature) and list of parts: unique, greedy by box difference (part-shapes.js
   * bindParts). Split pieces are not bound. -> { bind: [solid index | -1], unbound: [part index], solids: [Shape], ms }
   */
  const bindings = new Map();
  function bindingOf(a, comp) {
    const key = assetSig(a) + '|' + a.parts.length + '|' + a.parts.map((p) => (p.raw != null ? 's' : '')).join('');
    let b = bindings.get(key);
    if (b && b.comp === comp) return b;
    const t0 = Date.now(), sol = boundsOf(comp);
    const r = bindParts(a.parts.map((p) => ({ bbox: p.bbox, vol: p.vol, skip: p.raw != null })), sol.map((x) => ({ box: x.b })), (j) => k.volume(sol[j].s));
    b = { ...r, solids: sol.map((x) => x.s), comp, ms: Date.now() - t0 };
    bindings.set(key, b); if (bindings.size > 8) bindings.delete(bindings.keys().next().value);
    return b;
  }
  const boundSolid = (a, comp, i) => { if (!a || !comp || !a.parts[i]) return null; const b = bindingOf(a, comp); return b.bind[i] >= 0 ? b.solids[b.bind[i]] : null; };
  /** A bound solid in the enclosure frame as the preview draws its part: the file's orientation, then rot about the middle of its box, then offset. A new shape. */
  function placedSolid(sol, a, p) {
    let s = orientShape(sol, a); if (s === sol) s = s.clone();
    const rot = rotOf(p), off = offOf(p);
    if (rot.some((v) => v)) { const { angle, axis } = axisAngle(eulerZYX(rot)), c = apply3(orientOf(a), [0, 1, 2].map((q) => (p.bbox.min[q] + p.bbox.max[q]) / 2)); s = s.rotate(angle, c, axis); }
    if (off.some((v) => v)) s = s.translate(off[0], off[1], off[2]);
    return s;
  }

  /** Pick the solid of an imported compound that matches a part's bounding box (names do not survive the B-rep reader). The boxes are measured once per compound. */
  const boundsCache = new WeakMap();
  const boundsOf = (compound) => { let l = boundsCache.get(compound); if (!l) { l = (compound.solids || [compound]).map((s) => ({ s, b: k.bounds(s) })); boundsCache.set(compound, l); } return l; };
  function pickPart(compound, part, tolMax = 0.5) {
    const sol = boundsOf(compound);
    if (!part || !part.bbox) return compound;
    const c0 = [0, 1, 2].map((i) => (part.bbox.min[i] + part.bbox.max[i]) / 2), s0 = [0, 1, 2].map((i) => part.bbox.max[i] - part.bbox.min[i]);
    let best = null, bd = Infinity;
    for (const { s, b } of sol) {
      const d = [0, 1, 2].reduce((a, i) => a + Math.abs((b.min[i] + b.max[i]) / 2 - c0[i]) + Math.abs(b.max[i] - b.min[i] - s0[i]), 0);
      if (d < bd) { bd = d; best = s; }
    }
    return bd < tolMax ? best : null;
  }
  /**
   * E5 (real part shapes): what the interference and wall rows measure for each component. A component made from one part whose solid is bound gets
   * that solid as drawn ('shape'); one whose solid has over MAX_FACES faces, or is not bound, its outline prism ('outline', the keep-out) or its box
   * ('box'), with the reason. -> { shapes: { name: { shape?, how, why? } }, made: [Shape], summary: { shape, outline, box, unbound: [names] } }
   */
  function realShapes(project, pcb, src) {
    const shapes = {}, made = [], summary = { shape: 0, outline: 0, box: 0, unbound: [] };
    for (const c of pcb.components || []) {
      const fallback = outlineOf(c) ? 'outline' : 'box';
      const a = c.source && project.assets && project.assets[c.source], comp = a && src[c.source];
      if (a && a.kind === 'assembly' && !comp && Number.isInteger(c.part)) { // the bytes were left out of the saved project (over the storage limit) or could not be read
        shapes[c.name] = { how: fallback, why: a.stepDropped ? 'the STEP file is not in this saved project: import it again to check its solids' : !a.stepB64 ? 'no STEP file behind this assembly' : 'the STEP file could not be read as solids' }; summary[fallback]++; summary.unbound.push(c.name); continue;
      }
      if (!a || !comp || !Number.isInteger(c.part) || Array.isArray(c.members)) { shapes[c.name] = { how: fallback, ...(Array.isArray(c.members) ? { why: 'several small parts in one box' } : {}) }; summary[fallback]++; continue; }
      const p = a.parts[c.part], sol = boundSolid(a, comp, c.part);
      if (!sol) { shapes[c.name] = { how: fallback, why: 'no solid in the file matches this part' }; summary[fallback]++; summary.unbound.push(c.name); continue; }
      let nf = 0; try { nf = sol.faces.length; } catch (_) { nf = 0; }
      if (nf > MAX_FACES) { shapes[c.name] = { how: fallback, why: `its solid has ${nf} faces (over ${MAX_FACES})` }; summary[fallback]++; continue; }
      const sh = placedSolid(sol, a, p); made.push(sh);
      shapes[c.name] = { shape: sh, how: 'shape' }; summary.shape++;
    }
    return { shapes, made, summary };
  }
  /** The solids of every wrapped part, in the enclosure frame and moved by their offsets, for the exact "kept part is inside" check. */
  function keptSolids(project, src) {
    const out = [], eff = {};
    for (const kp of (project.pcb && project.pcb.kept) || []) {
      const a = project.assets && project.assets[kp.source], p = a && a.parts && a.parts[kp.part]; if (!p || p.deleted) continue;
      const e = eff[kp.source] || (eff[kp.source] = effAsset(a)), ob = orientBox(e.parts[kp.part].bbox, orientOf(a)), box = [ob.min[0], ob.max[0], ob.min[1], ob.max[1], ob.min[2], ob.max[2]];
      const comp = src[kp.source];
      let shape = null;
      if (comp) { const sol = boundSolid(a, comp, kp.part); if (sol) shape = placedSolid(sol, a, p); } // E5: the bound solid, turned and moved as drawn
      const stick = p.role === 'sticks' && p.tag !== 'case' ? { stick: true } : {}; // a Sticks-out part always gets the exact interference test (its tip is in an opening)
      if (!shape) { out.push({ name: p.name, shape: k.box(...box), byBox: true, box, ...stick }); continue; }
      out.push({ name: p.name, shape, box, ...stick });
    }
    return out;
  }

  // ── primitive features (a practical subset of the Manifold feature set, on exact B-rep)
  function localSolid(f, num, vec) {
    const sphereOrCyl = (d, d2, h) => (d2 == null || Math.abs(d2 - d) < 1e-9 ? R.makeCylinder(d / 2, h, [0, 0, 0], [0, 0, 1]) : k.cone('z', d / 2, d2 / 2, 0, h));
    switch (f.type) {
      case 'box': {
        const [x, y, z] = vec(f.size); const r = num(f.radius || '0');
        let s = k.box(-x / 2, x / 2, -y / 2, y / 2, -z / 2, z / 2);
        if (r > 1e-3) s = f.edges === 'all' ? s.fillet(Math.min(r, Math.min(x, y, z) / 2 - 1e-3)) : s.fillet(Math.min(r, Math.min(x, y) / 2 - 1e-3), (e) => e.inDirection('Z'));
        if (f.anchor === 'bottom') return s.translate(0, 0, z / 2);
        if (f.anchor === 'min') return s.translate(x / 2, y / 2, z / 2);
        return s;
      }
      case 'cylinder': {
        const d = num(f.d), h = num(f.h), d2 = f.d2 === '' || f.d2 == null ? null : num(f.d2);
        const s = sphereOrCyl(d, d2, h);
        return f.anchor === 'center' ? s.translate(0, 0, -h / 2) : s;
      }
      case 'sphere': return k.sphere(num(f.d) / 2);
      case 'slot': {
        const L = num(f.length), W = num(f.width), h = num(f.h), r = W / 2, c = Math.max(L / 2 - r, 0);
        let s = k.box(-c, c, -r, r, 0, h).fuse(R.makeCylinder(r, h, [-c, 0, 0], [0, 0, 1])).fuse(R.makeCylinder(r, h, [c, 0, 0], [0, 0, 1]));
        if (f.anchor === 'center') s = s.translate(0, 0, -h / 2);
        return s;
      }
      case 'hole': {
        const d = num(f.d); let depth = num(f.depth); if (depth <= 0) depth = 500;
        let s = R.makeCylinder(d / 2, depth + EPS, [0, 0, -EPS], [0, 0, 1]);
        const cb = num(f.cboreD || '0'); if (cb > d) s = s.fuse(R.makeCylinder(cb / 2, num(f.cboreDepth || '0') + EPS, [0, 0, -EPS], [0, 0, 1]));
        const cs = num(f.cskD || '0'); if (cs > d) s = s.fuse(k.cone('z', cs / 2 + EPS, d / 2, -EPS, (cs - d) / 2));
        return s;
      }
      case 'rect_hole': case 'slot_hole': return holeOcct(f, { k, R, EPS, num }); // HOLES
      case 'standoff': {
        const d = num(f.d), h = num(f.h), hd = num(f.holeD || '0');
        if (hd > 0 && hd >= d - 1e-6) throw new Error(`the pilot hole (${hd} mm) is as wide as the standoff (${d} mm)`);
        let s = R.makeCylinder(d / 2, h, [0, 0, 0], [0, 0, 1]);
        if (hd > 0) { const dep = Math.min(num(f.holeDepth || '0') || h, h); s = s.cut(R.makeCylinder(hd / 2, dep + EPS, [0, 0, h - dep], [0, 0, 1])); }
        return s;
      }
      case 'shell_box': {
        const [X, Y, Z] = vec(f.size); const w = num(f.wall), fl = num(f.floor), r = num(f.radius);
        const rr = (x, y, h, q) => { let s = k.box(-x / 2, x / 2, -y / 2, y / 2, 0, h); q = Math.min(q, Math.min(x, y) / 2 - 1e-3); return q > 1e-3 ? s.fillet(q, (e) => e.inDirection('Z')) : s; };
        const open = f.top === 'open';
        const lo = fl > 0 ? fl : -1, ih = Z - lo - (open ? 0 : w) + (open ? 1 : 0); // no floor: a rim, open below
        if (ih <= 0 || X - 2 * w <= 0 || Y - 2 * w <= 0) throw new Error('The wall or the floor is too thick for this size');
        return rr(X, Y, Z, r).cut(rr(X - 2 * w, Y - 2 * w, ih, Math.max(r - w, 0)).translate(0, 0, lo));
      }
    }
    throw new Error(`${(TYPES[f.type] || {}).label || f.type} does not work with exact curves, only in a fast design`);
  }
  const rotXYZ = (s, a) => { let q = s; if (a[0]) q = q.rotate(a[0], [0, 0, 0], [1, 0, 0]); if (a[1]) q = q.rotate(a[1], [0, 0, 0], [0, 1, 0]); if (a[2]) q = q.rotate(a[2], [0, 0, 0], [0, 0, 1]); return q; };
  function placed(f, num, vec, pre) {
    let s = pre || localSolid(f, num, vec);
    const T = TYPES[f.type];
    if (T.dirBased) s = rotXYZ(s, DIR_ROT[f.dir || '+z']);
    else if (f.rot) { const r = vec(f.rot); if (r.some((v) => v)) s = rotXYZ(s, r); }
    const p = vec(f.pos || ['0', '0', '0']);
    s = s.translate(p[0], p[1], p[2]);
    let set = [s];
    // replicad transforms consume their operand, so every reuse below copies first
    for (const ch of f.mirror || '') { const n = ch === 'x' ? [1, 0, 0] : ch === 'y' ? [0, 1, 0] : [0, 0, 1]; set = set.concat(set.map((q) => q.clone().mirror(n, [0, 0, 0]))); }
    if (f.pat === 'linear') {
      const [n] = copiesOf(f, num), d = vec(f.patD), out = [];
      for (const q of set) for (let i = 0; i < n; i++) out.push(i ? q.clone().translate(d[0] * i, d[1] * i, d[2] * i) : q);
      set = out;
    } else if (f.pat === 'grid') {
      const [n, n2] = copiesOf(f, num), d = vec(f.patD), d2 = vec(f.patD2 || ['0', '10', '0']), out = [];
      for (const q of set) for (let j = 0; j < n2; j++) for (let i = 0; i < n; i++) out.push(i || j ? q.clone().translate(d[0] * i + d2[0] * j, d[1] * i + d2[1] * j, d[2] * i + d2[2] * j) : q);
      set = out;
    } else if (f.pat === 'polar') {
      const [n] = copiesOf(f, num), ang = num(f.patAngle), c = vec(f.patCenter), out = [];
      const step = Math.abs(ang) >= 360 ? ang / n : n > 1 ? ang / (n - 1) : 0;
      const axis = f.patAxis === 'x' ? [1, 0, 0] : f.patAxis === 'y' ? [0, 1, 0] : [0, 0, 1];
      for (const q of set) for (let i = 0; i < n; i++) out.push(i ? q.clone().rotate(step * i, c, axis) : q);
      set = out;
    }
    return set.length === 1 ? set[0] : set.reduce((a, q) => a.fuse(q));
  }

  function encParams(project, f, num) {
    const sp = f.spec || {};
    return {
      style: f.style, wall: num(f.wall), clearance: num(f.clearance),
      architecture: TWO_PART[f.architecture] ? f.architecture : 'sleeve', clamshell: sp.clamshell, // E3: sleeve (the default) or clamshell; E4: snap, slide
      ...(f.architecture === 'snap' ? { snap: sp.snap, snapStrain: snapStrainOf(project, f.body || 'Shell') } : {}), ...(f.architecture === 'slide' ? { slide: sp.slide } : {}), // E4: the snaps are checked against the base body's material as it is now
      yBottom: sp.yBottom ?? 0, xFront: sp.xFront ?? null, xRear: sp.xRear ?? null,
      stations: sp.stations, print: sp.print, bedName: sp.bedName, referencePlasticMm3: sp.referencePlasticMm3,
      bed: project.settings?.printVolume || bedSize(), fastener: f.fastener,
      cap: { ...(sp.cap || {}), type: f.cap === 'none' ? 'none' : 'plug-screws', ...(f.cap === 'push-fit' ? { screwPositions: [] } : {}) }, // a push-fit cap is the same plate with no screws through it
      texture: { ...(sp.texture || {}), density: num(f.textureDensity || '1'), depth: num(f.textureDepth || '0.7'), gap: num(f.textureGap || '1.1'), seed: num(f.textureSeed || '11') },
    };
  }

  /** keep_from: the named solids of the original case, cut to the box, minus the parts' keep-outs and the connector openings, unioned into the body. */
  function applyKeep(f, project, src, bodies, extra, num, warnings, status) {
    const a = project.assets && project.assets[f.asset];
    if (!a || !src[f.asset]) throw new Error('The original case could not be read: import its file again');
    const idx = resolveParts(a, f.part), b = featureBox(f, num);
    let region = null;
    for (const i of idx) {
      const solid = boundSolid(a, src[f.asset], i); // E5: the part's bound solid (one solid per part, never guessed)
      if (!solid) { warnings.push(`${f.name}: part "${a.parts[i].name}" was not found among the solids of the file`); continue; }
      let piece;
      const os = orientShape(solid, a);
      if (!boxesMeet(k.bounds(os), b)) continue; // disjoint: nothing of this part is in the box. A kernel failure past this point is not swallowed, it fails the feature.
      piece = os.intersect(k.box(b[0], b[1], b[2], b[3], b[4], b[5]));
      if (!piece.solids.length) continue;
      region = region ? region.fuse(piece) : piece;
    }
    if (!region || !region.solids.length) throw new Error(`the box holds no material of ${idx.map((i) => '"' + a.parts[i].name + '"').join(', ')}: move or grow it over the part you want to keep`);
    const enc = extra.enclosure;
    if (enc) { // cavities still subtract inside the region, only where a part sits (and a connector opening stays open)
      for (const ko of Object.values(enc.gen.keepouts || {})) { if (!ko) continue; if (boxesMeet(k.bounds(region), flat6(k.bounds(ko)))) region = region.cut(ko.clone()); } // a keep-out that really overlaps and fails to cut fails the feature, it is not skipped
      let bound = null; try { const rb = k.bounds(region), gb = enc.gen.bound; bound = [0, 1, 2].flatMap((q) => [Math.min(rb.min[q], gb ? gb[2 * q] : Infinity), Math.max(rb.max[q], gb ? gb[2 * q + 1] : -Infinity)]); } catch (_) { bound = null; }
      for (const c of enc.pcb.cutouts || []) if (/^port:/.test(c.name || '') && c.box) { const tb = throughBox(c, enc.pcb, bound); if (boxesMeet(k.bounds(region), tb)) region = region.cut(k.box(...tb)); } // an opening is a channel through the kept region too
    }
    if (!region.solids.length) throw new Error('nothing is left of the region after the parts\' keep-outs are subtracted');
    const tn = f.body || KEEP_DEFAULT_BODY, cur = bodies.get(tn);
    const merged = cur ? cur.fuse(region) : region;
    if (cur && merged.solids.length > cur.solids.length) warnings.push(`${f.name}: the kept region does not touch the ${tn} body, so it is a separate piece; grow the box until it overlaps the wall by about 1 mm`);
    bodies.set(tn, merged);
    status[f.id].kept_mm3 = r2(k.volume(region));
  }

  /**
   * E5: an imported STEP model as a B-rep solid (so fillet, hollow and the rest work on it): its solids fused one at a time, scaled, then placed like
   * any primitive. STL and OBJ stay on the Manifold kernel.
   */
  function importSolid(f, project, src, num) {
    const a = project.assets && project.assets[f.asset];
    if (!a) throw new Error('The file of this model is not in the project: import it again');
    if (!a.stepB64) throw new Error(`"${f.name || 'Import'}" is a mesh (STL or OBJ), which exact curves cannot use. Import the part as a STEP file, or change the design to fast curves`);
    const comp = src[f.asset]; if (!comp) throw new Error(`"${f.name || 'Import'}": the STEP file could not be read: import it again`);
    const sol = comp.solids && comp.solids.length ? comp.solids : [comp];
    if (sol.length > 20) throw new Error(`"${f.name || 'Import'}" has ${sol.length} solids: a model import is joined into one body of at most 20 solids. Import it as a PCB assembly instead`);
    let s = sol[0].clone();
    for (const x of sol.slice(1)) s = s.fuse(x);
    if (!s.solids || !s.solids.length || k.isValid(s) === false) throw new Error(`"${f.name || 'Import'}": the solids of this STEP file do not join into a valid body`);
    const sc = num(f.scale || '1');
    if (!(sc > 0)) throw new Error('The scale has to be above 0');
    return Math.abs(sc - 1) > 1e-12 ? s.scale(sc, [0, 0, 0]) : s;
  }

  /** Build a document. Async only because STEP sources load through the B-rep reader. */
  /** Kernel exceptions are C++ or wasm text. Anything that looks like it gets a plain sentence; our own messages pass through. */
  function plainError(f, e) {
    const m = String((e && e.message) || e);
    if (!RAW.test(m)) return m;
    return `"${f.name || f.type}" (${f.type}) could not be built: the kernel could not make a clean solid from it. The shape is probably too thin or too tightly curved for these numbers. Try a smaller radius, a thicker wall or a simpler path.`;
  }
  const HINT = { fillet: 'try a smaller radius or fewer edges', hollow: 'try a thinner wall or another open side', offset_body: 'try a smaller distance', sweep: 'try a gentler path or a smaller profile', loft: 'try profiles with the same number of edges', revolve: 'try a simpler profile', enclosure: 'try a thicker wall, a different clearance or another style', keep_from: 'try a smaller box or a box that does not end on a thin edge of the old case', extrude: 'try a simpler profile or a smaller taper' };
  /** After a B-rep feature, every body it wrote must be a valid solid. An invalid result fails the feature (the caller restores the bodies). */
  function guardValid(f, before, bodies) {
    for (const [name, shape] of bodies) {
      if (before.get(name) === shape) continue;
      if (!shape) throw new Error(`"${f.name || f.type}" left no usable shape in body "${name}", so it was not applied and the body is left as it was: ${HINT[f.type] || 'try different numbers'}.`); // a null kernel result is a failure, never a body
      if (!shape.solids || !shape.solids.length) { // an empty result: a body that existed (or an enclosure's own shell and cap) must not vanish and leave the build looking fine
        const had = before.get(name), hadSolid = !!(had && had.solids && had.solids.length);
        if (hadSolid || f.type === 'enclosure') throw new Error(`"${f.name || f.type}" left nothing of ${name}, so it was not applied and the body is left as it was: ${HINT[f.type] || 'try different numbers'}.`);
        continue; // a new body that comes out empty (the far side of a split) is simply not made
      }
      if (k.isValid(shape) === false) throw new Error(`"${f.name || f.type}" made an invalid solid in body "${name}", so it was not applied and the body is left as it was: ${HINT[f.type] || 'try different numbers'}.`);
    }
  }

  /**
   * Where a feature after the enclosure may have put material into the case (extra.enclosure.grown, boxes): the scorecard may only settle a kept part from
   * the generated wall table where nothing was added since. A cut adds nothing; a feature that does not say where it added counts as everywhere.
   */
  function noteGrown(f, before, bodies, extra, added) {
    const enc = extra.enclosure; if (!enc || enc.feature === f || ['hollow', 'split', 'button_cap', 'light_pipe'].includes(f.type) || (f.type === 'text' && f.mode !== 'emboss') || (added && !added.length)) return;
    if (![enc.feature.body || 'Shell', enc.feature.capBody || 'Cap'].some((n) => bodies.get(n) && bodies.get(n) !== before.get(n))) return;
    const box = added || [-Infinity, Infinity, -Infinity, Infinity, -Infinity, Infinity], t = f.type === 'text' && extra.meaning && extra.meaning.get(f.id);
    if (t && Number.isFinite(t.S0)) { const a = 'xyz'.indexOf(t.face[1]), out = t.face[0] === '+' ? 1 : -1, ends = [t.S0 - out * 0.3, t.S0 + out * t.depth]; box[2 * a] = Math.min(...ends); box[2 * a + 1] = Math.max(...ends); } // raised letters stand on their face
    (enc.grown = enc.grown || []).push(box);
  }

  /**
   * Where a move, a turn or an align has put a half of the case since it was made round the board (extra.enclosure.pose: { body: { R, t } }). The rows of the scorecard are measured
   * on the bodies as they stand, but the sleeve's compare with the walls as they were made, so a half that was moved is a row of its own.
   */
  function notePose(f, before, bodies, extra, vec) {
    const enc = extra.enclosure; if (!enc || !['transform', 'align'].includes(f.type)) return;
    for (const n of [enc.feature.body || 'Shell', enc.feature.capBody || 'Cap']) {
      const was = before.get(n), now = bodies.get(n); if (!was || !now || was === now) continue;
      const p = (enc.pose ||= {})[n] ||= { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
      if (f.type === 'transform' && f.mode === 'rotate') { const c = vec(f.center || ['0', '0', '0']), R = eulerZYX(vec(f.angles)); p.R = mul3(R, p.R); p.t = apply3(R, p.t.map((v, i) => v - c[i])).map((v, i) => v + c[i]); }
      else { const a = k.bounds(was), b = k.bounds(now); p.t = p.t.map((v, i) => v + (b.min[i] + b.max[i] - a.min[i] - a.max[i]) / 2); }
    }
  }
  /** The halves that do not stand where they were made: [{ body, mm, turned }], mm = the furthest any corner went. */
  function displaced(enc) {
    return Object.entries((enc && enc.pose) || {}).map(([body, p]) => {
      const made = body === (enc.feature.capBody || 'Cap') ? enc.gen.cap : enc.gen.shell; if (!made) return null;
      const b = k.bounds(made); let mm = 0; for (let i = 0; i < 8; i++) { const q = [0, 1, 2].map((j) => (i >> j & 1 ? b.max[j] : b.min[j])); mm = Math.max(mm, Math.hypot(...apply3(p.R, q).map((v, j) => v + p.t[j] - q[j]))); }
      return mm > 0.05 ? { body, mm, turned: Math.abs(p.R[0] + p.R[4] + p.R[8] - 3) > 1e-6 } : null;
    }).filter(Boolean);
  }

  async function build(project, { tol = 0.03, ang = 0.2 } = {}) {
    const id = nextId++;
    const sc = makeScope(project.params);
    const num = (x) => sc.ev(x), vec = (v) => v.map(num);
    const bodies = new Map(), refs = [], status = {}, warnings = [], extra = {};
    let fatal = null;
    const src = {};
    const imported = new Set(project.features.filter((f) => f.type === 'import' && !f.suppressed).map((f) => f.asset)); // E5: a STEP model in an import feature is read as B-rep too
    for (const [aid, a] of Object.entries(project.assets || {})) if (a && a.stepB64 && (a.kind === 'assembly' || imported.has(aid))) {
      try { const comp = await loadSource(aid, a); src[aid] = comp; } catch (e) { warnings.push(`asset "${aid}" could not be read as solids: ${plainMsg(e, 'the file is not a readable solid model')}`); }
    }
    const mctx = { project, num, vec, bodies, refs, warnings, bounds: (n) => (bodies.get(n) ? k.bounds(bodies.get(n)) : null) };
    const keeps = []; // keep_from features run after everything else so no cut (vents, ports, later edits) removes a kept region
    for (const f of project.features) {
      status[f.id] = { ok: true };
      if (f.suppressed) { status[f.id] = { ok: true, suppressed: true }; continue; }
      if (f.type === 'keep_from') { keeps.push(f); continue; }
      const before = new Map(bodies); let added = null; // the box of what this feature adds, when it says so
      try {
       (() => {
        if (f.type === 'enclosure') {
          const pcb = project.pcb || {};
          const enc = encParams(project, f, num);
          if (!enc.stations) throw new Error('enclosure.spec.stations is missing');
          const sourcesById = {};
          for (const kp of pcb.keep || []) if (src[kp.source]) { const o = orientShape((Number.isInteger(kp.pi) ? boundSolid(project.assets[kp.source], src[kp.source], kp.pi) : pickPart(src[kp.source], kp.part)) || src[kp.source], project.assets[kp.source]), t = Array.isArray(kp.offset) ? kp.offset : null; sourcesById[kp.source] = t && t.some((v) => v) ? o.translate(t[0], t[1], t[2]) : o; } // a moved part keeps its offset (part-ops.js)
          const gen = (TWO_PART[enc.architecture] || generateEnclosure)(k, withTypeRoom(pcb), enc, /* E7: the cavity makes room for an internal plug and a pouch's swell; the same pcb when no part is tagged */ { sources: sourcesById, warn: (m) => warnings.push(`${f.name}: ${m}`) });
          bodies.set(f.body || 'Shell', gen.shell);
          if (gen.cap && (f.capBody || TWO_PART[enc.architecture])) bodies.set(f.capBody || 'Cap', gen.cap); // the lid of a two-part case is always a body
          for (const c of pcb.components || []) if (gen.keepouts[c.name]) refs.push({ id: f.id + ':' + c.name, name: c.name, shape: gen.keepouts[c.name] });
          extra.enclosure = { feature: f, enc, gen, pcb }; extra.src = src;
          status[f.id].timings = gen.timings;
          return;
        }
        if (f.type === 'transform') {
          const names = f.body === '*' ? [...bodies.keys()] : [f.body];
          for (const nm of names) {
            const s = bodies.get(nm); if (!s) throw new Error(`There is no body "${nm}" here to change`);
            const c = vec(f.center || ['0', '0', '0']);
            if (f.mode === 'move') { const o = vec(f.offset); bodies.set(nm, s.translate(o[0], o[1], o[2])); }
            else if (f.mode === 'rotate') { const a = vec(f.angles); let q = s.translate(-c[0], -c[1], -c[2]); q = rotXYZ(q, a); bodies.set(nm, q.translate(c[0], c[1], c[2])); }
            else throw new Error(`"${f.mode}" does not work with exact curves: only move and rotate do`);
          }
          return;
        }
        if (f.type === 'split') {
          const s = bodies.get(f.body); if (!s) throw new Error(`There is no body "${f.body}" here to split`);
          if (f.other) freeBody(bodies, f.other, mod.adapter.isEmpty);
          const { above, below } = k.splitAxis(s, f.axis, num(f.offset));
          const keepA = f.keep === 'above';
          bodies.set(f.body, keepA ? above : below);
          if (f.other) bodies.set(f.other, keepA ? below : above);
          return;
        }
        if (TYPES[f.type] && TYPES[f.type].meaning) { meaningStep(f, { k, project, num, bodies, extra }); return; } // E7
        if (isModelling(f.type) && mod.step(f, mctx)) return;
        checkSizes(f, num);
        const m = placed(f, num, vec, f.type === 'import' ? importSolid(f, project, src, num) : PROFILE_SOLIDS.has(f.type) ? mod.profileSolid(f, mctx) : null);
        if (f.op === 'ref') { refs.push({ id: f.id, name: f.name, shape: m }); return; }
        const targets = f.body === '*' ? [...bodies.keys()] : [f.body || 'Body'];
        added = f.op === 'add' ? flat6(k.bounds(m)) : [];
        for (const t of targets) {
          const cur = bodies.get(t);
          if (f.op === 'add') bodies.set(t, cur ? cur.fuse(m) : m);
          else if (!cur) { if (f.body !== '*') throw new Error(`There is nothing in ${t} yet to ${f.op === 'cut' ? 'cut' : 'overlap'}`); }
          else bodies.set(t, f.op === 'cut' ? cur.cut(m) : cur.intersect(m));
        }
       })();
       noteGrown(f, before, bodies, extra, added); notePose(f, before, bodies, extra, vec);
       guardValid(f, before, bodies); // the enclosure's shell and cap too: a generated body is held to the same rule as a modelled one
       if (TYPES[f.type] && !TYPES[f.type].noCommon) { const names = f.op === 'cut' ? (f.body === '*' ? [...bodies.keys()] : [f.body || 'Body']) : [], vol = (m) => names.map((n) => k.volume(m.get(n))), note = radiusNote(f, num) || (names.length ? cutNote(names, vol(before), vol(bodies)) : ''); if (note) status[f.id].warning = note; }
      } catch (e) {
        bodies.clear(); for (const [n, sh] of before) bodies.set(n, sh); // a failed feature leaves every body as it was
        if (f.type === 'enclosure') { for (let i = refs.length - 1; i >= 0; i--) if (String(refs[i].id).startsWith(f.id + ':')) refs.splice(i, 1); delete extra.enclosure; } // and no half-built enclosure is left for the checks or keep_from to read
        status[f.id] = { ok: false, error: plainError(f, e) };
      }
    }
    const encFailed = project.features.some((g) => g.type === 'enclosure' && !g.suppressed && status[g.id] && status[g.id].ok === false);
    for (const f of keeps) {
      const before = new Map(bodies);
      if (encFailed && !extra.enclosure) { status[f.id] = { ok: false, error: `"${f.name || f.type}" was not applied: the enclosure it is kept into did not build, so there is no shell to join the old case's region to. Fix the enclosure first.` }; continue; }
      try { applyKeep(f, project, src, bodies, extra, num, warnings, status); noteGrown(f, before, bodies, extra, null); guardValid(f, before, bodies); } catch (e) {
        bodies.clear(); for (const [n, sh] of before) bodies.set(n, sh);
        status[f.id] = { ok: false, error: plainError(f, e) };
      }
    }
    const out = { id, kernel: 'occt', bodies: [], refs: [], status, params: sc.values(), warnings, fatal };
    const rec = { project, status, bodies: new Map(), refs: new Map(), sketches: new Map(), extra }; // a sketch's thin plate is drawn, and is no part of anything
    let ci = 0;
    const encBodies = new Set(); if (extra.enclosure) { encBodies.add(extra.enclosure.feature.body || 'Shell'); if (extra.enclosure.feature.capBody) encBodies.add(extra.enclosure.feature.capBody); }
    const pack = (name, shape, ghost) => {
      const m = k.meshOf(shape, tol, ang), bb = k.bounds(shape);
      return {
        name, ghost, color: (!ghost && project.bodies?.[name]?.color) || PALETTE[ci++ % PALETTE.length],
        view: { pos: m.pos, idx: m.idx }, mesh: { pos: m.pos, idx: m.idx }, volume: ghost ? 0 : k.volume(shape), tris: m.idx.length / 3,
        bbox: bb, valid: ghost ? true : k.isValid(shape), solids: ghost ? 1 : shape.solids.length, noPlate: encBodies.has(name), // enclosure bodies are in the template frame; the scorecard checks the bed with the print orientation
      };
    };
    for (const [name, s] of bodies) { if (!s.solids.length) continue; out.bodies.push(pack(name, s, false)); rec.bodies.set(name, s); }
    for (const r of refs) { out.refs.push({ ...pack(r.name, r.shape, true), ...(r.sketch ? { sketch: true } : {}) }); (r.sketch ? rec.sketches : rec.refs).set(r.name, r.shape); }
    builds.set(id, rec);
    return out;
  }

  function check(id, opts = {}) {
    const rec = builds.get(id); if (!rec) throw new Error('build was disposed');
    const P = rec.project, checks = [], metrics = {};
    const add = (c) => checks.push(shownRow({ severity: 'hard', ...c }));
    const nameOf = (fid) => P.features.find((x) => x.id === fid)?.name || fid;
    const failing = Object.entries(rec.status || {}).filter(([, v]) => v.ok === false).map(([fid, v]) => ({ feature: nameOf(fid), id: fid, type: P.features.find((x) => x.id === fid)?.type, error: v.error }));
    add({ id: 'features', label: 'No failing features', pass: failing.length === 0, detail: failing.length ? failing.map((f) => `"${f.feature}": ${f.error}`).join('; ') : `${P.features.length} features built`, items: failing });
    const idle = cutsRow(P, rec.status); if (idle) add(idle);
    const invalid = [...rec.bodies].filter(([, sh]) => k.isValid(sh) === false).map(([n]) => n);
    add({ id: 'bodies', label: 'Produces a valid solid body', pass: rec.bodies.size > 0 && invalid.length === 0, detail: invalid.length ? `invalid solid${invalid.length > 1 ? 's' : ''}: ${invalid.join(', ')}` : rec.bodies.size ? [...rec.bodies.keys()].join(', ') + ' (valid)' : 'the build produced no solid bodies', items: invalid.map((body) => ({ body })) });
    const enc = rec.extra.enclosure;
    let scorecard = null;
    if (enc && failing.length === 0) {
      // Every architecture is judged as it is printed: the shell and the cap after every later feature, so a boss through the board, a block on top or a vent
      // cut out counts. Only the wall rule still measures to the generated outer skin (gen.outer), which no hole or added block moves.
      const two = !!TWO_PART[enc.enc.architecture], fb = enc.feature.body || 'Shell', fc = enc.feature.capBody || 'Cap', capIsBody = two || !!enc.feature.capBody;
      const lost = [[fb, 'base'], ...(enc.gen.cap && capIsBody ? [[fc, 'lid']] : [])].filter(([n]) => !rec.bodies.get(n)); // a body a later feature emptied or renamed: its rows are measured on the generated one, and the row below fails
      const gen = { ...enc.gen, shell: rec.bodies.get(fb) || enc.gen.shell, cap: (capIsBody && rec.bodies.get(fc)) || enc.gen.cap, ...(two ? { emptied: lost.map(([, h]) => h) } : {}) };
      const mine = new Set([fb, fc, ...[...(rec.extra.meaning || new Map()).values()].filter((r) => r.kind !== 'text').map((r) => r.body)]); // a button cap and a light pipe stand over their part by design and have rows of their own
      const others = [...rec.bodies].filter(([n]) => !mine.has(n)).map(([name, shape]) => ({ name, shape }));
      const real = shapesMode(enc.pcb) === 'real' ? realShapes(P, enc.pcb, rec.extra.src || {}) : null; // E5: the parts' own solids for the interference and wall rows
      try {
        scorecard = enclosureScorecard(k, gen, enc.pcb, enc.enc, { variant: enc.enc.style, bed: P.settings?.printVolume, minWallSamples: opts.minWallSamples || 0, kept: opts.noKept ? [] : keptSolids(P, rec.extra.src || {}), reach: (c, d) => { const l = reachLimit({ settings: P.settings, pcb: enc.pcb }, c); return d > l.limit + 0.05 ? { ...l, deep: true, own: heldBack(ownDepths(P), c.name, d) } : l; }, keptBudgetMs: opts.keptBudgetMs, keptExact: opts.keptExact, grown: enc.grown || [], others, ...(real ? { shapes: real.shapes } : {}) });
      } finally { if (real) k.dispose(...real.made); }
      if (real) scorecard.metrics.part_shapes = real.summary;
      const advice = scorecard.checks.filter(advises); scorecard.checks = scorecard.checks.filter((c) => !advises(c)); // back at the end when the other rows are in
      const e7 = meaningRows(k, rec); // E7: what the tagged parts need and what the button caps, light pipes and labels must do; before the last row, so it stays last
      if (e7.length) { scorecard.checks.splice(scorecard.checks.length - 1, 0, ...e7); scorecard.pass = scorecard.checks.every((c) => c.pass); }
      const away = displaced(enc);
      if (away.length) { scorecard.checks.splice(scorecard.checks.length - 1, 0, { check: 'the case stands round the board', pass: false, detail: away.map((m) => `${m.body} was ${m.turned ? 'turned' : 'moved'} after it was made round the board: up to ${Math.round(m.mm * 10) / 10} mm away from where it fits`).join('; ') }); scorecard.pass = false; }
      const into = (id, i, board) => { // the solids as they stand, and as they stood before they were moved
        const a = P.assets[id], comp = (rec.extra.src || {})[id], [s, b] = [i, board].map((q) => boundSolid(a, comp, q)); if (!s || !b) return null;
        const shared = (moved) => { const [x, y] = [[s, i], [b, board]].map(([sol, q]) => placedSolid(sol, a, moved ? a.parts[q] : { ...a.parts[q], offset: undefined })); try { const r = x.intersect(y); try { return r.solids.length ? k.volume(r) : 0; } finally { k.dispose(r); } } finally { k.dispose(x, y); } };
        try { return shared(true) - shared(false) > 0.05; } catch (_) { return null; }
      };
      const sunk = partsInBoard(P, into);
      if (sunk.length) { scorecard.checks.splice(scorecard.checks.length - 1, 0, { check: 'no part stands in the board', pass: false, detail: sunk.map((q) => `${q.name} was moved ${q.mm} mm into the board`).join('; ') }); scorecard.pass = false; }
      // CR-1 (11a): a body printed as one part must be one solid. A thick wall or a later cut can leave a loose piece inside or beside it that
      // every other row passes; checked on the bodies as built (after every feature), before "solid bodies are valid" so that row keeps its place.
      const stray = strayRow(k, [[fb, gen.shell], [fc, gen.cap]]);
      if (lost.length) { stray.pass = false; stray.detail = `${lost.map(([n]) => n).join(' and ')}: nothing is left of it after the later features`; }
      const at = scorecard.checks.findIndex((c) => c.check === 'solid bodies are valid');
      scorecard.checks.splice(at < 0 ? scorecard.checks.length : at, 0, stray); scorecard.pass = scorecard.checks.every((c) => c.pass);
      scorecard.checks.push(...advice); const t = scorecardToChecks(scorecard);
      for (const c of t.checks) add(c);
      Object.assign(metrics, t.metrics);
    } else if (!enc) {
      // generic B-rep checks: body vs reference interference, and the print volume
      const hits = [];
      for (const [bn, bs] of rec.bodies) for (const [rn, rs] of rec.refs) {
        try { const x = bs.intersect(rs); const v = x.solids.length ? k.volume(x) : 0; if (v > (opts.interferenceTol ?? 0.05)) hits.push({ a: bn, b: rn, volume_mm3: r2(v) }); } catch (_) { /* disjoint */ }
      }
      add({ id: 'interference', label: 'No interference with reference parts', pass: hits.length === 0, detail: hits.length ? hits.map((h) => `${h.a} overlaps ${h.b} by ${h.volume_mm3} mm³`).join('; ') : `${rec.refs.size} reference parts clear`, items: hits });
      const vol = (a, mv, b) => { const m = a.clone().translate(mv[0], mv[1], mv[2]), x = m.intersect(b); try { return x.solids.length ? k.volume(x) : 0; } finally { k.dispose(x, m); } }, list = (m) => [...m].map(([name, shape]) => ({ name, shape, bbox: k.bounds(shape) }));
      const shut = closedRow(P, { bodies: list(rec.bodies), refs: list(rec.refs), overlap: (a, b, mv) => vol(a, mv, b), inBox: (a, q, mv) => { const c = k.box(...q); try { return vol(a, mv, c); } finally { k.dispose(c); } } }, opts.interferenceTol ?? 0.05); // a lid drawn above its box, shut
      if (shut) add(shut);
      const pv = P.settings?.printVolume || bedSize();
      for (const row of bedRows([...rec.bodies].map(([name, shape]) => ({ name, bbox: k.bounds(shape) })), pv)) add(row); // too big, or under or beside the plate (src/bed.js)
      metrics.kernel = 'occt';
      meaningRows(k, rec).forEach((c, i) => add({ id: 'meaning_' + (i + 1), label: c.check, pass: c.pass, detail: c.detail })); // E7: labels on a body with no enclosure
    }
    const failed = checks.filter((c) => !c.pass && !advises(c)).map((c) => c.id);
    return { passed: failed.length === 0, checks, failed, metrics, scorecard };
  }

  /** `turn`: 9 integers, the turn the file is written with; `moves`: { body: [dx, dy, dz] }, a lid put on its box (packages/core/src/export-frame.js). */
  function stepBytes(id, names, turn = null, moves = null) {
    const placed = (s, name) => { const m = moves && moves[name], on = m ? s.clone().translate(m[0], m[1], m[2]) : s; return turn ? turnShape(on, turn) : on; };
    const rec = builds.get(id); if (!rec) throw new Error('build was disposed');
    const list = [...rec.bodies].filter(([n]) => !names || names.includes(n)).map(([name, shape]) => ({ shape: placed(shape, name), name, own: !!(turn || moves && moves[name]) }));
    if (!list.length) throw new Error('nothing to export');
    return k.stepBlob(list).arrayBuffer().then((b) => new Uint8Array(b)).finally(() => k.dispose(...list.filter((x) => x.own).map((x) => x.shape)));
  }
  function dispose(id) {
    const rec = builds.get(id); if (!rec) return;
    for (const s of rec.bodies.values()) k.dispose(s);
    for (const s of [...rec.refs.values(), ...rec.sketches.values()]) k.dispose(s);
    builds.delete(id);
  }
  /**
   * The exact half of the space report (src/occt/space-exact.js). subject: { kind: 'shell'|'case', bodies: [names] (shell), asset, enclosure: [asset part indices] (case),
   * parts: [{ i, name, part?: asset part index, box?: [x0,x1,y0,y1,z0,z1], cyl?: { axis, r, a0, a1, c } }], pairs: [[i, j]], budgetMs }. Shell bodies come from the build `id`.
   */
  async function space(id, project, subject) {
    const made = [], encl = [];
    let outer = null;
    try {
      if (subject.kind === 'shell') {
        const rec = builds.get(id); if (!rec) throw new Error('build was disposed');
        for (const n of subject.bodies || []) { const s = rec.bodies.get(n); if (s) encl.push({ name: n, shape: s }); }
        const g = rec.extra.enclosure && rec.extra.enclosure.gen; if (g && g.outer && !(subject.bodies || []).some((n) => !rec.bodies.has(n))) outer = g.outer;
      }
      const a = subject.asset ? project.assets && project.assets[subject.asset] : null;
      let sol = null, bnd = null;
      if (a) {
        const comp = await loadSource(subject.asset, a); sol = comp.solids || [comp]; bnd = sol.map((x) => k.bounds(x));
      }
      const placed = (i) => { // asset part i in the oriented frame, moved and turned as drawn
        const p = a.parts[i]; if (!p || p.raw != null) return null;
        const c0 = [0, 1, 2].map((q) => (p.bbox.min[q] + p.bbox.max[q]) / 2), s0 = [0, 1, 2].map((q) => p.bbox.max[q] - p.bbox.min[q]);
        let bi = -1, bd = Infinity; bnd.forEach((b, j) => { const d = [0, 1, 2].reduce((acc, q) => acc + Math.abs((b.min[q] + b.max[q]) / 2 - c0[q]) + Math.abs(b.max[q] - b.min[q] - s0[q]), 0); if (d < bd) { bd = d; bi = j; } });
        if (bi < 0 || bd > 3) return null;
        let s = orientShape(sol[bi], a); if (s === sol[bi]) s = s.clone(); made.push(s);
        const rot = Array.isArray(p.rot) ? p.rot : [0, 0, 0], off = Array.isArray(p.offset) ? p.offset : [0, 0, 0];
        if (rot.some((x) => x)) { const { angle, axis } = axisAngle(eulerZYX(rot)), c = apply3(orientOf(a), c0); s = s.rotate(angle, c, axis); made.push(s); }
        if (off.some((x) => x)) { s = s.translate(off[0], off[1], off[2]); made.push(s); }
        return s;
      };
      if (subject.kind === 'case') for (const i of subject.enclosure || []) { const s = placed(i); if (s) encl.push({ name: a.parts[i].name, shape: s }); }
      if (!encl.length) throw new Error('no enclosure solid to measure');
      const parts = [];
      for (const p of subject.parts || []) {
        const s = p.box ? k.box(...p.box) : p.cyl ? k.cyl(p.cyl.axis || 'x', p.cyl.r, p.cyl.a0, p.cyl.a1, p.cyl.c[0], p.cyl.c[1]) : a && p.part != null ? placed(p.part) : null;
        if ((p.box || p.cyl) && s) made.push(s);
        if (s) parts.push({ i: p.i, name: p.name, shape: s });
      }
      const res = exactSpace(k, { enclosure: encl, outer, parts, pairs: subject.pairs || [] }, { budgetMs: subject.budgetMs || 20000 });
      const missing = (subject.parts || []).length - parts.length; if (missing > 0) res.caps.push(`${missing} part${missing === 1 ? '' : 's'} not found as one solid in the file; sampled only`);
      return res;
    } finally { k.dispose(...made); }
  }
  /** Check helper for the loop: fills in the build status (the loop passes it because status lives in the build result). */
  return { build, check, stepBytes, dispose, space, builds, k, bindingOf };
}
