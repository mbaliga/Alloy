// Vents, measured from the document instead of remembered. The openings of an enclosure are the slot, hole and box CUT features that go
// through the shell wall (the generated "Vents" rows, a person's own, and ones the point-and-improve step adds). ventsFromFeatures()
// reads them as they are now and returns, for each opening, its open area and its height along the gravity axis: exactly what the
// thermal estimate needs. syncVents() keeps the list the estimate reads (project.ext["xyz.mdhv.thermal-estimate"].vents) equal to what
// the features say, on every commit, unless a person entered that list by hand (vents_source "manual"). Pure functions over the
// document, no DOM, Node-testable. A cut that is tilted, or does not reach through the wall, is not counted, and the reason is returned.
// What is added after a cut fills it: a patch or a boss over a slot is taken off its area. With the build of this very document at hand ({ final: true }, how every analysis
// asks) the area is measured on the finished bodies instead, so whatever filled an opening, or left a skin over it, counts, and an opening onto a
// closed plate inside, which lets no air to the parts, is none.
import { makeScope } from './expr.js';
import { caseFaces } from './on-face.js';
import { frameOf, stationsFor } from '../templates/pcb-enclosure/generate.js';
import { roomsAlong } from './vent-reach.js';

export const TE_ID = 'xyz.mdhv.thermal-estimate';
const DIR_ROT = { '+z': [0, 0, 0], '-z': [180, 0, 0], '+x': [0, 90, 0], '-x': [0, -90, 0], '+y': [-90, 0, 0], '-y': [90, 0, 0] };
const D2R = Math.PI / 180;
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const AX = { x: 0, y: 1, z: 2 };

/** 3x3 rotation of the kernel's rot field: about x, then y, then z (degrees). Row-major. */
function rotMat([a, b, c]) {
  const [sa, ca, sb, cb, sc, cc] = [Math.sin(a * D2R), Math.cos(a * D2R), Math.sin(b * D2R), Math.cos(b * D2R), Math.sin(c * D2R), Math.cos(c * D2R)];
  const Rx = [[1, 0, 0], [0, ca, -sa], [0, sa, ca]], Ry = [[cb, 0, sb], [0, 1, 0], [-sb, 0, cb]], Rz = [[cc, -sc, 0], [sc, cc, 0], [0, 0, 1]];
  return matMul(Rz, matMul(Ry, Rx));
}
function matMul(A, B) { return A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j])); }
/** The cut features whose opening is worked out here; every other one is listed as skipped. */
const READ = new Set(['slot', 'hole', 'rect_hole', 'slot_hole', 'cylinder', 'box']);
const TYPE_WORDS = { sphere: 'a sphere', shell_box: 'a hollow box', extrude: 'an extruded sketch', revolve: 'a revolved sketch', sweep: 'a sweep', loft: 'a loft', import: 'an imported shape', skin: 'a skin', ribbon: 'a ribbon', blend: 'a blend', combine: 'a subtracted body' };
const cuts = (f) => !f.suppressed && (f.op === 'cut' || (f.type === 'combine' && f.mode === 'subtract'));
const apply = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);

/** The outer box of the shell: what the enclosure feature's spec says (always current), else the built body of a hand-made shell. null when neither is known. */
export function shellBox(project, build, bodyName) {
  const enc = (project.features || []).find((f) => f.type === 'enclosure' && !f.suppressed);
  const body = bodyName || (enc && enc.body) || 'Shell';
  if (enc && enc.spec && enc.spec.stations) {
    const sc = makeScope(project.params), wall = safe(() => sc.ev(enc.wall), 1.6), clearance = safe(() => sc.ev(enc.clearance), 0.3), ref = frameOf(project.pcb, { wall, clearance, xRear: enc.spec.xRear, xFront: enc.spec.xFront });
    let st = []; try { st = stationsFor(enc.spec, ref, enc.style).filter((s) => [s.x, s.hb, s.ht, s.yb, s.yt, s.zc].every(Number.isFinite)); } catch (_) { /* no table for this look */ }
    if (st.length) { // each section stands about its own centre line: a board file with its origin at a corner, or at page coordinates, puts the case far from z = 0
      const half = (s) => Math.max(s.hb, s.ht), of = (pick, fn) => pick(...st.map(fn));
      return { lo: [Math.min(ref.xFront, of(Math.min, (s) => s.x)), of(Math.min, (s) => s.yb), of(Math.min, (s) => s.zc - half(s))], hi: [Math.max(ref.xRear, of(Math.max, (s) => s.x)), of(Math.max, (s) => s.yt), of(Math.max, (s) => s.zc + half(s))], body, source: 'spec' };
    }
  }
  const b = build && (build.bodies || []).find((x) => x.name === body); // no enclosure feature: the built body is the shell (the last build; it can lag a commit behind)
  if (b && b.bbox && b.bbox.min && b.bbox.max) return { lo: b.bbox.min.slice(), hi: b.bbox.max.slice(), body, source: 'build' };
  return null;
}
function safe(fn, d) { try { const v = fn(); return Number.isFinite(v) ? v : d; } catch (_) { return d; } }

/** One feature's world boxes: one per copy (mirror and pattern), each { lo, hi } in mm, with the area factor of its cross-section. */
function instances(f, sc) {
  const num = (x) => sc.ev(x), vec = (v) => (v || ['0', '0', '0']).map(num);
  let half, axisLocal = 2, width, area;
  if (f.type === 'slot') {
    const L = num(f.length), W = num(f.width), h = num(f.h), c = f.anchor === 'bottom' ? 0 : -h / 2;
    half = [[-L / 2, L / 2], [-W / 2, W / 2], [c, c + h]]; width = Math.min(L, W); area = (Math.max(L - W, 0)) * W + Math.PI * (Math.min(L, W) / 2) ** 2;
  } else if (f.type === 'slot_hole' || f.type === 'rect_hole') { // drilled along dir like a hole, turned about the drill axis by `spin`
    const slot = f.type === 'slot_hole', L = num(slot ? f.length : f.w), W = num(slot ? f.width : f.h), D = Math.max(L, W); let depth = num(f.depth || '0'); if (depth <= 0) depth = 500;
    const rr = slot ? 0 : Math.max(0, Math.min(num(f.rr || '0'), Math.min(L, W) / 2)), x = slot ? D : L; // a slot shorter than it is wide is a round hole
    half = [[-x / 2, x / 2], [-W / 2, W / 2], [0, depth]]; width = Math.min(x, W); area = slot ? (D - W) * W + Math.PI * W * W / 4 : L * W - (4 - Math.PI) * rr * rr;
  } else if (f.type === 'cylinder') {
    const d = num(f.d), h = num(f.h), z = f.anchor === 'center' ? -h / 2 : 0; if (f.d2 !== '' && f.d2 != null && Math.abs(num(f.d2) - d) > 1e-9) return { skip: 'a cone, its opening is not measured' };
    half = [[-d / 2, d / 2], [-d / 2, d / 2], [z, z + h]]; width = d; area = Math.PI * d * d / 4;
  } else if (f.type === 'hole') {
    const d = num(f.d); let depth = num(f.depth); if (depth <= 0) depth = 500;
    half = [[-d / 2, d / 2], [-d / 2, d / 2], [0, depth]]; width = d; area = Math.PI * d * d / 4;
  } else if (f.type === 'box') {
    const [x, y, z] = vec(f.size);
    half = f.anchor === 'min' ? [[0, x], [0, y], [0, z]] : [[-x / 2, x / 2], [-y / 2, y / 2], f.anchor === 'bottom' ? [0, z] : [-z / 2, z / 2]]; width = null; area = null; axisLocal = -1;
  } else return { skip: `${TYPE_WORDS[f.type] || 'this kind of cut'}, its opening is not measured` };
  const drilled = /^(hole|rect_hole|slot_hole)$/.test(f.type), M0 = drilled ? rotMat(DIR_ROT[f.dir || '-z'] || [0, 0, 0]) : rotMat(vec(f.rot).slice(0, 3)), sp = drilled && f.spin ? num(f.spin) : 0, M = sp ? matMul(M0, rotMat([0, 0, sp])) : M0;
  const corners = []; for (const x of half[0]) for (const y of half[1]) for (const z of half[2]) corners.push(apply(M, [x, y, z]));
  const aabb = (cs) => ({ lo: [0, 1, 2].map((k) => Math.min(...cs.map((c) => c[k]))), hi: [0, 1, 2].map((k) => Math.max(...cs.map((c) => c[k]))) });
  let boxes = [aabb(corners)];
  // an oblique rotation is not a vent through a flat wall
  const axisOf = axisLocal >= 0 ? apply(M, [0, 0, 1]) : null;
  let a = null;
  if (axisOf) { const k = axisOf.map(Math.abs).indexOf(Math.max(...axisOf.map(Math.abs))); if (Math.abs(axisOf[k]) < 0.999) return { skip: 'tilted, not read as a vent' }; a = k; }
  const p = vec(f.pos);
  boxes = boxes.map((b) => ({ lo: b.lo.map((v, k) => v + p[k]), hi: b.hi.map((v, k) => v + p[k]) }));
  for (const ch of f.mirror || '') { const k = AX[ch]; if (k === undefined) continue; boxes = boxes.concat(boxes.map((b) => { const lo = b.lo.slice(), hi = b.hi.slice(); lo[k] = -b.hi[k]; hi[k] = -b.lo[k]; return { lo, hi }; })); }
  if (f.pat === 'linear') {
    const n = Math.max(1, Math.round(num(f.patN))), d = vec(f.patD), out = [];
    for (const b of boxes) for (let i = 0; i < n; i++) out.push({ lo: b.lo.map((v, k) => v + d[k] * i), hi: b.hi.map((v, k) => v + d[k] * i) });
    boxes = out;
  } else if (f.pat === 'grid') {
    const n = Math.max(1, Math.round(num(f.patN))), n2 = Math.max(1, Math.round(num(f.patN2 || '1'))), d = vec(f.patD), d2 = vec(f.patD2 || ['0', '10', '0']), out = [];
    if (n * n2 > 400) return { skip: 'a grid holds 400 instances at most' };
    for (const b of boxes) for (let j = 0; j < n2; j++) for (let i = 0; i < n; i++) { const t = [0, 1, 2].map((k) => d[k] * i + d2[k] * j); out.push({ lo: b.lo.map((v, k) => v + t[k]), hi: b.hi.map((v, k) => v + t[k]) }); }
    boxes = out;
  } else if (f.pat === 'polar') {
    const n = Math.max(1, Math.round(num(f.patN))), ang = num(f.patAngle), c = vec(f.patCenter), step = Math.abs(ang) >= 360 ? ang / n : n > 1 ? ang / (n - 1) : 0, ax = AX[f.patAxis] ?? 2, out = [];
    for (const b of boxes) for (let i = 0; i < n; i++) {
      const R = rotMat([0, 1, 2].map((k) => (k === ax ? step * i : 0))), ctr = apply(R, [0, 1, 2].map((k) => (b.lo[k] + b.hi[k]) / 2 - c[k])).map((v, k) => v + c[k]);
      const quarter = Math.abs(Math.round((step * i) / 90) * 90 - step * i) < 1e-6 && Math.round(Math.abs(step * i) / 90) % 2 === 1, sz = [0, 1, 2].map((k) => b.hi[k] - b.lo[k]);
      if (quarter) { const o = [0, 1, 2].filter((k) => k !== ax); [sz[o[0]], sz[o[1]]] = [sz[o[1]], sz[o[0]]]; }
      out.push({ lo: ctr.map((v, k) => v - sz[k] / 2), hi: ctr.map((v, k) => v + sz[k] / 2) });
    }
    boxes = out;
  }
  return { boxes, axis: a, width, area };
}

/** Points spread over an opening, seen along the axis it goes through: [[u, v]] inside a round, obround or rectangular outline. */
function spots(b, u, round) {
  const L = u.map((k) => b.hi[k] - b.lo[k]), c = u.map((k) => (b.lo[k] + b.hi[k]) / 2), n = L.map((l) => Math.max(3, Math.min(9, Math.round(l / 1.2)))), r = Math.min(...L) / 2, out = [];
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) {
    const x = ((i + 0.5) / n[0] - 0.5) * L[0], y = ((j + 0.5) / n[1] - 0.5) * L[1];
    if (round && Math.hypot(Math.max(0, Math.abs(x) - (L[0] / 2 - r)), Math.max(0, Math.abs(y) - (L[1] / 2 - r))) > r * 0.98) continue;
    out.push([c[0] + x + 1.3e-4, c[1] + y + 1.7e-4]); // off the edges of the mesh
  }
  return out;
}
/** What later steps add, as boxes and round columns: [{ at: the place in the list, body, boxes, round: the axis of a cylinder or a boss }]. Other shapes are only seen in the finished body. */
function solidsOf(features, sc) {
  const out = [];
  features.forEach((f, at) => {
    if (f.suppressed || f.op !== 'add' || !['box', 'cylinder', 'slot', 'standoff'].includes(f.type)) return;
    let r; try { r = instances(f.type === 'standoff' ? { ...f, type: 'hole', depth: f.h } : f, sc); } catch (_) { return; }
    if (r.boxes) out.push({ at, body: f.body || 'Body', name: f.name || f.type, boxes: r.boxes, round: f.type === 'cylinder' || f.type === 'standoff' ? r.axis : null });
  });
  return out;
}
const inSolid = (s, p) => s.boxes.some((b) => [0, 1, 2].every((k) => p[k] >= b.lo[k] && p[k] <= b.hi[k]) && (s.round == null || Math.hypot(...[0, 1, 2].filter((k) => k !== s.round).map((k) => (p[k] - (b.lo[k] + b.hi[k]) / 2) / ((b.hi[k] - b.lo[k]) / 2))) <= 1));
/**
 * Is the way out from p along +-axis a closed? tris: the triangles that lie over the opening; face: where the wall ends; free: how far off the wall something must stand for the air to pass
 * beside it. Plastic the line starts in, or meets before the wall ends or closer than `free` behind it, closes the opening; a plate further off does not.
 */
const blocked = (tris, a, u, p, from, s, face = 0, free = Infinity) => {
  let first = Infinity, leaves = false;
  for (const T of tris) {
    const x = p[0] - T[0][u[0]], y = p[1] - T[0][u[1]], e1 = u.map((k) => T[1][k] - T[0][k]), e2 = u.map((k) => T[2][k] - T[0][k]), n = e1[0] * e2[1] - e1[1] * e2[0]; if (Math.abs(n) < 1e-9) continue;
    const b = (x * e2[1] - y * e2[0]) / n, c = (e1[0] * y - e1[1] * x) / n; if (b < 0 || c < 0 || b + c > 1) continue;
    const at = (T[0][a] + b * (T[1][a] - T[0][a]) + c * (T[2][a] - T[0][a]) - from) * s; if (at > 1e-4 && at < first) { first = at; leaves = (a === 1 ? -n : n) * s > 0; }
  }
  return first < Infinity && (leaves || first < (face - from) * s + free);
};
/** The triangles of the built bodies over a box, seen along axis a. */
function over(bodies, u, b) {
  const out = [];
  for (const { mesh: m } of bodies) if (m && m.idx) for (let t = 0; t < m.idx.length; t += 3) {
    const q = [0, 1, 2].map((k) => m.idx[t + k] * 3);
    if (u.some((k) => Math.max(...q.map((i) => m.pos[i + k])) < b.lo[k] || Math.min(...q.map((i) => m.pos[i + k])) > b.hi[k])) continue;
    out.push(q.map((i) => [m.pos[i], m.pos[i + 1], m.pos[i + 2]]));
  }
  return out;
}

/** E8: the world boxes of every built-in cut feature (slot, holes, cylinder, box) that is not suppressed: [{ name, body, boxes: [{ lo, hi }] }]. A mount keeps clear of them. A tilted cut is left out (its box is not computed). */
export function cutBoxes(project) {
  const sc = makeScope(project.params || []), out = [];
  for (const f of project.features || []) {
    if (!READ.has(f.type) || !cuts(f)) continue;
    let inst; try { inst = instances(f, sc); } catch (_) { continue; }
    if (inst.boxes) out.push({ name: f.name || f.type, body: f.body || 'Body', boxes: inst.boxes });
  }
  return out;
}

/**
 * The openings of the shell, measured from the cut features that go through its wall.
 * project: the document; build: optional result of a build (the shell's real box; without it the enclosure feature's spec is used). final: the build is of this very
 * document, so each opening is measured on its bodies.
 * Returns { vents: [{ area_mm2, z_mm, width_mm, n, face, feature, note }], total_mm2, count, min_width_mm, shell, skipped: [string], filled: [{ feature, of, shut, by }], closed: [{ feature, of, closed }] }.
 */
export function ventsFromFeatures(project, build, { final = false } = {}) {
  if (!final || !build) return measure(project, build, false);
  // measured on the finished bodies: every analysis asks for the same document and build in turn, so the last answer is kept with the build
  const key = JSON.stringify([project.features, project.params, project.pcb, (((project.analysis || {}).conditions || {}).ambient || {}).gravity]), had = measured.get(build);
  if (!had || had.key !== key) measured.set(build, { key, out: JSON.stringify(measure(project, build, true)) });
  return JSON.parse(measured.get(build).out);
}
const measured = new WeakMap();
function measure(project, build, final) {
  const out = { vents: [], total_mm2: 0, count: 0, min_width_mm: null, shell: null, skipped: [], filled: [], closed: [] };
  const feats = (project.features || []).filter(cuts);
  if (!feats.length) return out;
  const sc = makeScope(project.params), enc = (project.features || []).find((f) => f.type === 'enclosure' && !f.suppressed);
  const grav = (((project.analysis || {}).conditions || {}).ambient || {}).gravity || '-z', g = 'xyz'.indexOf(grav[1]);
  // a two-part case is closed by its lid, so the lid is half of the wall the air goes through; the rear cap of a sleeve is a plug and is not
  const two = !!enc && !!enc.architecture && enc.architecture !== 'sleeve', shellName = (enc && enc.body) || 'Shell', walls = two ? [shellName, enc.capBody || 'Cap'] : [shellName], faces = two ? caseFaces(project) : null;
  const all = project.features || [], solids = solidsOf(all, sc), built = final && build ? (build.bodies || []).filter((b) => b.mesh && !b.ghost) : [];
  const groups = new Map(), rooms = new Map(); let minW = Infinity, count = 0;
  const insideOf = (a, shell, wall) => { if (!enc || !built.length) return null; if (!rooms.has(a)) { let r = null; try { r = roomsAlong(a, { shell, bodies: built, parts: (project.pcb || {}).components || [], wall }); } catch (_) { /* not looked at: the opening counts as it is */ } rooms.set(a, r); } return rooms.get(a); };
  for (const f of feats) {
    const body = f.body && f.body !== '*' ? f.body : (enc && enc.body) || 'Shell';
    if (enc && !walls.includes(body)) continue; // with an enclosure feature the shell is its body (and its lid); cuts in other bodies are not its vents
    if (f.type === 'box' && !/vent|grille|louver|slot|air/i.test(f.name || '')) { out.skipped.push(`${f.name}: a box cut is read as a window or a port; put "vent" in its name to count it`); continue; }
    const shell = shellBox(project, build, body); if (!shell) { out.skipped.push(`${f.name}: the shell's size is not known yet`); continue; }
    out.shell = out.shell || shell;
    const wall = enc ? safe(() => sc.ev(enc.wall), 1.6) : 1.2;
    let inst; try { inst = instances(f, sc); } catch (e) { out.skipped.push(`${f.name}: ${String(e.message || e).slice(0, 80)}`); continue; }
    if (inst.skip) { out.skipped.push(`${f.name}: ${inst.skip}`); continue; }
    const tol = 0.3, SKIN = 0.05, n0 = count, later = solids.filter((s) => s.at > all.indexOf(f) && (f.body === '*' || s.body === body)); let seen = 0, shut = 0, closed = 0; const by = new Set();
    for (const b of inst.boxes) {
      for (const a of inst.axis != null ? [inst.axis] : [0, 1, 2]) {
        const u = [0, 1, 2].filter((k) => k !== a);
        // the cut must lie over the shell's face along u, v (at least half of it)
        const lat = u.map((k) => Math.max(0, Math.min(b.hi[k], shell.hi[k]) - Math.max(b.lo[k], shell.lo[k])) / Math.max(b.hi[k] - b.lo[k], 1e-9));
        if (lat[0] < 0.5 || lat[1] < 0.5) continue;
        for (const side of ['hi', 'lo']) {
          const reaches = side === 'hi' ? b.hi[a] >= shell.hi[a] - tol : b.lo[a] <= shell.lo[a] + tol, inside = side === 'hi' ? b.lo[a] <= shell.hi[a] - wall + SKIN : b.hi[a] >= shell.lo[a] + wall - SKIN; // a skin left over the inside is no opening
          if (!reaches || !inside) continue;
          if (faces && f.body !== '*' && faces.bodyOf((side === 'hi' ? '+' : '-') + 'xyz'[a], [0, 1, 2].map((k) => (k === a ? (side === 'hi' ? shell.hi[k] : shell.lo[k]) : (b.lo[k] + b.hi[k]) / 2))) !== body) continue; // that part of the wall belongs to the other half
          seen++; const s = side === 'hi' ? 1 : -1, face1 = side === 'hi' ? shell.hi[a] : shell.lo[a]; let share = 1;
          if (built.length || later.length) {
            const pts = spots(b, u, inst.axis != null && f.type !== 'rect_hole'), mid = face1 - s * wall / 2, from = Math.max((side === 'hi' ? b.lo[a] : b.hi[a]) * s, (shell.lo[a] + shell.hi[a]) / 2 * s) * s, tris = built.length ? over(built, u, b) : null, over1 = pts.map((p) => { const q = []; q[a] = mid; q[u[0]] = p[0]; q[u[1]] = p[1]; return q; });
            const open = pts.filter((p, i) => (tris ? !blocked(tris, a, u, p, from, s, face1, Math.max(0.5, (inst.width != null ? inst.width : Math.min(...u.map((k) => b.hi[k] - b.lo[k]))) / 2)) : !later.some((x) => { const hit = inSolid(x, over1[i]) || inSolid(x, over1[i].map((v, k) => (k === a ? face1 + s * 0.05 : v))); if (hit) by.add(x.name); return hit; }))).length;
            share = pts.length ? open / pts.length : 1; if (share < 0.98) shut++; if (share < 0.05) continue;
          }
          const gets = insideOf(a, shell, wall); if (gets && !gets(b, side, (inst.area ?? 0) * share || 1)) { closed++; continue; }
          const ext = u.map((k) => b.hi[k] - b.lo[k]);
          const area = (inst.area != null ? inst.area * lat[0] * lat[1] : ext[0] * ext[1] * lat[0] * lat[1]) * share;
          const width = inst.width != null ? inst.width : Math.min(ext[0], ext[1]);
          let z;
          if (a === g) z = side === 'hi' ? shell.hi[g] - wall / 2 : shell.lo[g] + wall / 2;
          else z = (Math.max(b.lo[g], shell.lo[g]) + Math.min(b.hi[g], shell.hi[g])) / 2;
          const face = (side === 'hi' ? '+' : '-') + 'xyz'[a], key = `${f.id}|${face}|${Math.round(z * 2) / 2}`;
          const e = groups.get(key) || { area_mm2: 0, z_mm: z, width_mm: width, n: 0, face, feature: f.name || f.type };
          e.area_mm2 += area; e.n++; groups.set(key, e); minW = Math.min(minW, width); count++;
        }
      }
    }
    if (shut) { out.filled.push({ feature: f.name || f.type, of: seen, shut, by: [...by] }); out.skipped.push(`${f.name}: ${shut} of ${seen} ${seen === 1 ? 'opening is' : 'openings are'} filled or covered${by.size ? ` by ${[...by].join(', ')}` : ''}`); }
    if (closed) { out.closed.push({ feature: f.name || f.type, of: seen, closed }); out.skipped.push(`${f.name}: ${closed} of ${seen} ${seen === 1 ? 'opening leads' : 'openings lead'} to closed plastic inside, so no air gets to the board`); }
    else if (!shut && count === n0) out.skipped.push(`${f.name}: does not go through an outer wall`);
  }
  for (const e of groups.values()) out.vents.push({ area_mm2: r1(e.area_mm2), z_mm: r2(e.z_mm), width_mm: r2(e.width_mm), n: e.n, face: e.face, feature: e.feature, note: `${e.feature}: ${e.n} opening${e.n === 1 ? '' : 's'} on ${e.face}` });
  out.vents.sort((p, q) => p.z_mm - q.z_mm);
  out.total_mm2 = r1(out.vents.reduce((t, v) => t + v.area_mm2, 0)); out.count = count; out.min_width_mm = Number.isFinite(minW) ? r2(minW) : null;
  return out;
}

/** The scorecard row for vents of the built case that open onto closed plastic: [] when all of them reach the board. */
export function ventRows(project, build) {
  let v; try { v = ventsFromFeatures(project, build, { final: true }); } catch (_) { return []; }
  return v.closed.length ? [{ id: 'vents-reach', label: 'vents open to the board', pass: false, severity: 'advisory', detail: `${v.closed.map((x) => `${x.closed} of ${x.of} openings of "${x.feature}"`).join(', ')} lead to closed plastic inside, so no air gets to the board: heat and airflow do not count them. Design the case again, or open what stands behind them` }] : [];
}

/** True when a stored list was written by hand (the set-vents tool, or older documents with notes that are not the generated ones). */
export function ventsAreManual(data) {
  if (!data || !Array.isArray(data.vents) || !data.vents.length) return false;
  if (data.vents.some((v) => v.by === 'hand')) return true;
  if (data.vents_source) return data.vents_source === 'manual';
  return !data.vents.every((v) => /^(intake|exhaust) row|^(Vents|[^:]+): \d+ openings?/.test(v.note || ''));
}

/**
 * Bring project.ext[TE].vents in line with the features (mutates `project`, which the caller owns: a fresh clone in a commit).
 * A list entered by hand is left alone. final: `build` is the build of this very document, so the openings are measured on it. Returns { changed, mode: 'auto' | 'manual' | 'none', total_mm2, count }.
 */
export function syncVents(project, build, { final = false } = {}) {
  const ext = project.ext || (project.ext = {}), data = ext[TE_ID];
  if (ventsAreManual(data)) return { changed: false, mode: 'manual', total_mm2: data.vents.reduce((t, v) => t + (v.area_mm2 || 0), 0), count: data.vents.length };
  const hasEnc = (project.features || []).some((f) => f.type === 'enclosure' && f.spec);
  const on = (project.extensions || []).some((e) => e.id === TE_ID && e.enabled !== false);
  if (!hasEnc && !data && !on) return { changed: false, mode: 'none', total_mm2: 0, count: 0 }; // nothing here is about heat: leave the document alone
  const m = ventsFromFeatures(project, build, { final }), before = JSON.stringify(data ? [data.vents || null, data.vents_source || null, data.vents_skipped || null] : null);
  const skip = m.skipped.slice(0, 12);
  if (m.vents.length || (skip.length && (hasEnc || on))) { const { vents, vents_skipped, vents_source, ...rest } = data || {}; ext[TE_ID] = { ...rest, ...(m.vents.length ? { vents: m.vents, vents_source: 'auto' } : {}), ...(skip.length ? { vents_skipped: skip } : {}) }; } // what was not counted travels along: the heat result names it
  else if (data && (data.vents || data.vents_source || data.vents_skipped)) { const { vents, vents_source, vents_skipped, ...rest } = data; ext[TE_ID] = rest; if (!Object.keys(rest).length) delete ext[TE_ID]; }
  const now = JSON.stringify(ext[TE_ID] ? [ext[TE_ID].vents || null, ext[TE_ID].vents_source || null, ext[TE_ID].vents_skipped || null] : null);
  return { changed: before !== now && !(before === 'null' && now === 'null'), mode: m.vents.length ? 'auto' : 'none', total_mm2: m.total_mm2, count: m.count };
}

/** What a change does to vents that were open: one sentence, or ''. "It covers 2 of the 6 openings of "Vents (top)", so less air goes through." */
export function coveredText(before, after) {
  try {
    const was = new Map(ventsFromFeatures(before, null).filled.map((x) => [x.feature, x.shut])), now = ventsFromFeatures(after, null).filled.filter((x) => x.shut > (was.get(x.feature) || 0));
    return now.length ? `It covers ${now.map((x) => `${x.shut === x.of ? (x.of === 1 ? 'the opening' : `all ${x.of} openings`) : `${x.shut} of the ${x.of} openings`} of "${x.feature}"`).join(' and ')}, so less air goes through.` : '';
  } catch (_) { return ''; }
}
/** Where in the list a patch over a face goes: before the first later cut of its body that it lies over, so the openings go through it too. null when it lies over none. */
export function beforeCuts(project, patch) {
  const all = project.features || [], sc = makeScope(project.params || []); let p; try { p = instances(patch, sc).boxes[0]; } catch (_) { return null; }
  const i = all.findIndex((f) => cuts(f) && READ.has(f.type) && (f.body || 'Body') === patch.body && (() => { try { return (instances(f, sc).boxes || []).some((b) => [0, 1, 2].every((k) => b.lo[k] < p.hi[k] && b.hi[k] > p.lo[k])); } catch (_) { return false; } })());
  return i < 0 ? null : i;
}
