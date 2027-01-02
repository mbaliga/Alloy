// Each element as Alloy modelling steps (the feature types of packages/core), so the shared kernel builds it, today with Manifold and
// later with the exact B-rep kernel. A part is { key, id, el, mat, role, features }: one body, rebuilt only when its features change.
import { meet, bounds, area, ccw, offset, isConvex, maxRects, rot, sub, unit, left, mid, dist, along, mul, add, dot, cross, inside, reaches } from './geom.js';
import { ringOf } from './resolve.js';
import { paneOf } from './doc.js';
import { across } from './path.js';
import { bytesToB64 } from '../../packages/core/src/b64.js';

const S = (v) => String(Math.round(v * 1000) / 1000), V = (a) => a.map(S);
const FAR = 60000;
let n = 0; const fid = () => 'k' + (n++);
const prism = (body, pts, z0, z1, op = 'add') => { const id = fid(); return [
  { id, type: 'sketch', name: id, body: 'Sketches', plane: 'xy', offset: S(z0), shape: 'points', pts: pts.map((p) => V([p[0], p[1]])), closed: 'closed', show: 'off' },
  { id: fid(), type: 'extrude', name: id + 'x', profile: id, body, op, mode: 'blind', dist: S(z1 - z0), taper: '0' }]; };
/** The same for loops, as grown() in resolve.js gives them: what lies in a clockwise one is left open. */
const plates = (body, loops, z0, z1) => [...loops].sort((a, b) => Math.abs(area(b)) - Math.abs(area(a))).flatMap((l) => (area(l) > 0 ? prism(body, l, z0, z1) : prism(body, ccw(l), z0 - 1, z1 + 1, 'cut')));
/** A box of size [x, y, z] turned by deg about Z, its base centre at p. */
const block = (body, size, p, deg = 0, op = 'add', tilt = 0) => ({ id: fid(), type: 'box', name: 'b', body, op, size: V(size), radius: '0', edges: 'vertical', anchor: 'bottom', pos: V(p), rot: V([tilt, 0, deg]) });
const join = (body, tool, mode = 'union') => ({ id: fid(), type: 'combine', name: 'j', body, tool, mode, result: '', keepTool: 'no' });
/** Cut away everything above the plane that rises at `pitch` from the line through p (at height z), going inward (azimuth of the line = deg, inward on its left). */
const above = (body, p, z, deg, pitch) => ({ id: fid(), type: 'box', name: 'a', body, op: 'cut', size: V([FAR * 2, FAR * 2, FAR]), radius: '0', edges: 'vertical', anchor: 'bottom', pos: V([p[0], p[1], z]), rot: V([pitch, 0, deg]) });
const angle = (u) => Math.atan2(u[1], u[0]) * 180 / Math.PI;
const tan = (d) => Math.tan(d * Math.PI / 180), cos = (d) => Math.cos(d * Math.PI / 180);

/**
 * The solid under a pitched roof, as steps on `body`. lift raises the planes (0 = underside, the roof's own thickness = top side).
 * `pad` (mm) runs the shape past the open ends of a gable or shed, so that taking the underside from the top side leaves them open.
 */
function underRoof(r, body, lift, zBase, pad = 0, tag = '') {
  const k = tan(r.pitch), zEave = r.z0 - r.overhang * k + lift, out = [], M = maxRects(r.pts);
  const top = (span) => zEave + span * k + 10;
  if (r.kind === 'shed') {
    const u = unit([Math.cos(r.dir * Math.PI / 180), Math.sin(r.dir * Math.PI / 180)]), D = r.eaves(r.pts).flat().map((p) => dot(p, u)), low = Math.max(...D), span = low - Math.min(...D);
    out.push(...plates(body, r.eaves(r.pts, r.overhang + pad), zBase, top(span) + pad * k)); out.push(above(body, mul(u, low), zEave, angle(u) + 90, r.pitch)); return out;
  }
  if (M) {
    const wings = r.kind === 'gable' ? gableWings(M, r) : M.rects.map((q) => ({ q, clip: [0, 0, 0, 0] })), c = wings.map(({ q: [x0, y0, x1, y1], clip, alongX: ax }, i) => {
      const b = i ? `${tag}${i}` : body, o = r.overhang, X0 = x0 - (clip[0] ? 0 : o), Y0 = y0 - (clip[1] ? 0 : o), X1 = x1 + (clip[2] ? 0 : o), Y1 = y1 + (clip[3] ? 0 : o), w = X1 - X0, d = Y1 - Y0, at = (x, y) => rot([x, y], M.ang), f = [];
      const alongX = ax ?? w >= d;
      const px = r.kind === 'gable' && alongX ? pad : 0, py = r.kind === 'gable' && !alongX ? pad : 0, cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2, h = top(Math.min(r.kind === 'hip' ? Math.min(w, d) : alongX ? d : w) / 2);
      f.push(block(b, [w + 2 * px, d + 2 * py, h - zBase], [...at(cx, cy), zBase], M.ang));
      if (r.kind === 'hip' || alongX) { f.push(above(b, at(cx, Y0), zEave, M.ang, r.pitch), above(b, at(cx, Y1), zEave, M.ang + 180, r.pitch)); }
      if (r.kind === 'hip' || !alongX) { f.push(above(b, at(X0, cy), zEave, M.ang - 90, r.pitch), above(b, at(X1, cy), zEave, M.ang + 90, r.pitch)); }
      return [b, f];
    });
    for (const [b, f] of c) { out.push(...f); if (b !== body) out.push(join(body, b)); }
    return out;
  }
  if (r.kind === 'hip' && isConvex(r.pts)) {
    const P = offset(r.pts, r.overhang), b = bounds(P); out.push(...prism(body, P, zBase, top(Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]) / 2)));
    P.forEach((p, i) => { const q = P[(i + 1) % P.length]; out.push(above(body, mid(p, q), zEave, angle(sub(q, p)), r.pitch)); }); return out;
  }
  throw new Error(r.kind === 'hip' ? 'A hip roof needs an outline that is square-cornered or has no inward corners. Use a flat or shed roof here' : 'A gable roof needs a square-cornered outline. Use a hip, shed or flat roof here');
}
/**
 * The wings of a gable roof on a right-angled outline: the widest wing has the highest ridge and runs right through; a wing that crosses it
 * and stops at its far side ends at that ridge, so an L gets one valley and not two gables on a corner.
 */
function gableWings(M, r) {
  const W = M.rects.map((q) => { const w = q[2] - q[0], d = q[3] - q[1]; let alongX = w >= d; if (r.dir != null) { const t = (((r.dir - M.ang) % 180) + 180) % 180; alongX = t < 45 || t > 135; } return { q: [...q], clip: [0, 0, 0, 0], alongX, span: alongX ? d : w, size: w * d }; }).sort((a, b) => b.span - a.span || b.size - a.size);
  W.forEach((s, i) => { for (const m of W.slice(0, i)) { if (m.alongX === s.alongX) continue; const k = s.alongX ? 0 : 1, j = 1 - k, c = (m.q[k] + m.q[k + 2]) / 2; if (m.q[j] > s.q[j] + 1 || m.q[j + 2] < s.q[j + 2] - 1) continue; // only a wing whose whole width runs into the other
    if (Math.abs(s.q[k] - m.q[k]) < 2 && s.q[k + 2] > m.q[k + 2] + 2) { s.q[k] = c; s.clip[k] = 1; } else if (Math.abs(s.q[k + 2] - m.q[k + 2]) < 2 && s.q[k] < m.q[k] - 2) { s.q[k + 2] = c; s.clip[k + 2] = 1; } } });
  return W;
}
/** The roof piece over a point, for a roof on more than one block. */
export const pieceOf = (r, p) => { const q = r.all?.length > 1 && (r.all.find((o) => reaches(p, o, 5)) || r.all.find((o) => reaches(p, o, r.overhang))); return q ? { ...r, pts: q } : r; };
export const falls = (r) => (r.dir != null ? r : { ...r, dir: r.kind === 'shed' ? shedDir(r) : undefined });
/** The sloping planes of a pitched roof, wing by wing: [{ has(p), planes: [{ p, in, z }] }], z = the height at p, rising along `in` by tan(pitch). */
export function roofPlanes(r0, lift = 0) {
  const r = falls(r0), k = tan(r.pitch), z = r.z0 - r.overhang * k + lift, M = maxRects(r.pts), o = r.overhang;
  if (r.kind === 'shed') { const u = [Math.cos(r.dir * Math.PI / 180), Math.sin(r.dir * Math.PI / 180)], L = r.eaves(r.pts), low = Math.max(...L.flat().map((p) => dot(p, u))); return [{ has: (p) => L.reduce((n, l) => n !== inside(p, l), false), planes: [{ p: mul(u, low), in: mul(u, -1), z }] }]; }
  if (M) return (r.kind === 'gable' ? gableWings(M, r) : M.rects.map((q) => ({ q, clip: [0, 0, 0, 0] }))).map(({ q: [x0, y0, x1, y1], clip, alongX }) => {
    const X0 = x0 - (clip[0] ? 0 : o), Y0 = y0 - (clip[1] ? 0 : o), X1 = x1 + (clip[2] ? 0 : o), Y1 = y1 + (clip[3] ? 0 : o), at = (x, y) => rot([x, y], M.ang), cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2, planes = [], P = (p, i) => planes.push({ p: at(...p), in: at(...i), z });
    if (r.kind === 'hip' || alongX) { P([cx, Y0], [0, 1]); P([cx, Y1], [0, -1]); } if (r.kind === 'hip' || !alongX) { P([X0, cy], [1, 0]); P([X1, cy], [-1, 0]); } return { has: (p) => { const [x, y] = rot(p, -M.ang); return x >= X0 && x <= X1 && y >= Y0 && y <= Y1; }, planes };
  });
  const P = offset(r.pts, o); return [{ has: (p) => inside(p, P), planes: P.map((p, i) => ({ p, in: left(unit(sub(P[(i + 1) % P.length], p))), z })) }];
}
/** Height of a pitched roof over a plan point and the plane it lies on: { z, in } or null outside the roof. */
export function roofAt(planes, p, pitch) { const k = tan(pitch); let best = null; for (const w of planes) if (w.has(p)) { let lo = null; for (const q of w.planes) { const z = q.z + k * dot(sub(p, q.p), q.in); if (!lo || z < lo.z) lo = { z, in: q.in }; } if (lo && (!best || lo.z > best.z)) best = lo; } return best; }

/** Solids of a wall that leans, or of the ring between two heights: exact, from its corners. */
let hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
function lofted(body, low, high, z0, z1) {
  const n = low.length, pos = new Float32Array([...low.flatMap((p) => [p[0], p[1], z0]), ...high.flatMap((p) => [p[0], p[1], z1])]), tri = clipEars(low), idx = []; for (const [a, b, c] of tri) idx.push(c, b, a, a + n, b + n, c + n); for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, j + n, i, j + n, i + n); }
  const asset = { pos: bytesToB64(new Uint8Array(pos.buffer)), idx: bytesToB64(new Uint8Array(new Uint32Array(idx).buffer)) }, id = 'loft' + hash(asset.pos); return { f: [{ id: fid(), type: 'import', name: id, body, op: 'add', asset: id, scale: '1', pos: ['0', '0', '0'], rot: ['0', '0', '0'] }], assets: { [id]: asset } };
}
function clipEars(p) { // triangles of a small counter-clockwise outline
  const ix = p.map((_, i) => i), out = []; let guard = 0;
  while (ix.length > 3 && guard++ < 500) { let done = false; for (let i = 0; i < ix.length; i++) { const a = ix[(i + ix.length - 1) % ix.length], b = ix[i], c = ix[(i + 1) % ix.length], k = cross(sub(p[b], p[a]), sub(p[c], p[b])); if (k <= 1e-6) continue; if (ix.some((q) => q !== a && q !== b && q !== c && inTri(p[q], p[a], p[b], p[c]))) continue; out.push([a, b, c]); ix.splice(i, 1); done = true; break; } if (!done) { out.push([ix[0], ix[1], ix[2]]); ix.splice(1, 1); } }
  out.push([...ix]); return out;
}
/** Whether an outline that turns into another on its way up stays an outline: no side of it runs the other way at the top. */
const upright = (P, Q) => area(P) > 100 && area(Q) > 100 && P.every((p, i) => { const j = (i + 1) % P.length, a = sub(P[j], p), b = sub(Q[j], Q[i]); return Math.hypot(...a) < 1 || Math.hypot(...b) < 1 || dot(a, b) > 0; });
const inTri = (q, a, b, c) => cross(sub(b, a), sub(q, a)) > 1e-6 && cross(sub(c, b), sub(q, b)) > 1e-6 && cross(sub(a, c), sub(q, c)) > 1e-6;

/** A box on a wall: size along the wall, through it and up; its middle x along, y across, and its foot at height z. Leans with the wall. */
function onWall(body, w, q, [sx, sy, sz], x, y, z, op = 'add') {
  const l = w.lean || 0, sh = l ? tan(l) * (z - w.z0) : 0; return block(body, [sx, sy, sz / cos(l)], [...along(along(q.c || q.p, q.u, x), q.n, y + sh), z], angle(q.u), op, -l);
}
/** An upright plate between two points, from lo to hi above the line that joins them. Its ends are vertical. */
function plate(body, a, b, lo, hi, t) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), dz = b[2] - a[2], id = fid(), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0], ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, h = L / 2;
  return [{ id, type: 'sketch', name: id, body: 'Sketches', plane: 'xz', offset: '0', shape: 'points', pts: [[-h, a[2] + lo], [h, a[2] + dz + lo], [h, a[2] + dz + hi], [-h, a[2] + hi]].map(V), closed: 'closed', show: 'off' }, { id: fid(), type: 'extrude', name: id, profile: id, body, op: 'add', mode: 'symmetric', dist: S(t), taper: '0' }, { id: fid(), type: 'transform', name: 'r', body, mode: 'rotate', angles: V([0, 0, ang]), center: ['0', '0', '0'] }, { id: fid(), type: 'transform', name: 'm', body, mode: 'move', offset: V(c) }];
}
/** Railings along 3D lines (the height each point stands at included): frame features and, for glass, the panes. */
function railing(lines, h, kind) {
  const f = [], g = []; let n2 = 0; const put = (list, main, a, b, lo, hi, t) => { const id = list.length ? main + (++n2) : main; list.push(...plate(id, a, b, lo, hi, t)); if (id !== main) list.push(join(main, id)); };
  const total = lines.reduce((s, l) => s + l.reduce((t, p, i) => t + (i ? Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0), 0), step = Math.max(110, total / 500);
  for (const l of lines) for (let i = 0; i + 1 < l.length; i++) {
    const a = l[i], b = l[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 30) continue; const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], dz = (b[2] - a[2]) / L, at = (s, z = 0) => [a[0] + u[0] * s, a[1] + u[1] * s, a[2] + dz * s + z], deg = angle(u), many = (size, s0, d, n, z) => ({ ...block('G', size, at(s0, z), deg), pat: 'linear', patN: String(n), patD: V([u[0] * d, u[1] * d, dz * d]) });
    put(f, 'G', at(-20), at(L + 20), h - 40, h, 50); const N = Math.max(1, Math.round(L / 1200)); f.push(many([40, 40, h - 20], 0, L / N, N + 1, 0));
    if (kind === 'bars') { put(f, 'G', at(0), at(L), 80, 110, 30); const m = Math.max(1, Math.round(L / step)); if (m > 1) f.push(many([14, 14, h - 120], L / m, L / m, m - 1, 90)); }
    if (kind === 'cable') for (let z = 120; z < h - 60; z += 110) put(f, 'G', at(0), at(L), z, z + 10, 10);
    if (kind === 'glass') for (let j = 0; j < N; j++) put(g, 'P', at(L / N * j + 35), at(L / N * (j + 1) - 35), 80, h - 60, 12);
  }
  return { f, g };
}
/** A long body with a house-shaped or flat-topped end, w wide, its middle at c, running len along direction `deg`. zs = height at the sides, rise = extra at the middle. */
function gabled(body, c, deg, w, len, z0, zs, rise) {
  const id = fid(), h = w / 2, p = [[-h, z0], [h, z0], [h, zs], ...(rise > 1 ? [[0, zs + rise]] : []), [-h, zs]];
  return [{ id, type: 'sketch', name: id, body: 'Sketches', plane: 'xz', offset: '0', shape: 'points', pts: p.map(V), closed: 'closed', show: 'off' }, { id: fid(), type: 'extrude', name: id, profile: id, body, op: 'add', mode: 'symmetric', dist: S(len), taper: '0' }, { id: fid(), type: 'transform', name: 'r', body, mode: 'rotate', angles: V([0, 0, deg]), center: ['0', '0', '0'] }, { id: fid(), type: 'transform', name: 'm', body, mode: 'move', offset: V([c[0], c[1], 0]) }];
}
/** Where a dormer sits: worked out from the roof it is on. Throws in plain words when it does not fit. */
export function dormerFit(o) {
  const r = o.onRoof && pieceOf(o.onRoof, o.at); if (!r || r.empty) throw new Error('A dormer needs a roof with walls under it'); if (r.kind === 'flat') throw new Error('A dormer needs a pitched roof'); const lift = r.t / cos(r.pitch), P = roofPlanes(r, lift), q = roofAt(P, o.at, r.pitch); if (!q) throw new Error('This dormer is off its roof');
  const k = tan(r.pitch), rise = o.kind === 'gable' ? o.w / 2 * tan(o.pitch) : 0, inn = q.in, deep = (o.h + rise + 150) / k, back = roofAt(P, along(o.at, inn, deep), r.pitch); if (!back || Math.abs(back.z - (q.z + deep * k)) > 60) throw new Error('This dormer reaches past the ridge. Make it lower, or move it down the slope');
  const v = left(mul(inn, -1)); for (const s of [-1, 1]) { const e = roofAt(P, along(o.at, v, s * o.w / 2), r.pitch); if (!e || Math.abs(e.z - q.z) > 60) throw new Error('This dormer runs off the side of its slope. Move it or make it narrower'); }
  return { z: q.z, in: inn, out: mul(inn, -1), v, k, rise, deep, lift, zs: q.z + o.h, under: q.z - lift - 50 };
}
const TW = 100; // thickness of a dormer's walls and roof
/** The window in the front of a dormer: { w, h, z0, z1, c, u, n (outward) }, or null when it has none or is not there. */
export function dormerPane(o) { const p = o.win === 'yes' && paneOf(o.w, o.h); if (!p) return null; try { const d = dormerFit(o); return { ...p, z0: d.z + p.sill, z1: d.z + p.sill + p.h, c: along(o.at, d.in, TW / 2), u: d.v, n: d.out }; } catch (_) { return null; } }
function dormerInside(o, d, body) { const len = d.deep + 200 - TW, c = along(o.at, d.in, TW + len / 2); return gabled(body, c, angle(d.in) - 90, o.w - 2 * TW, len, d.z - d.lift - 1500, d.zs - (d.rise ? 0 : TW / 2), d.rise ? Math.max(0, d.rise - TW * tan(o.pitch)) : 0); }

/** The pitched roof a wall rises to, or null: { ...roof, pts: the piece over it, more: the other pieces it runs under }. */
export function roofOver(w) {
  const R = w.lv.roof; if (!R || R.empty || R.kind === 'flat' || w.src.h || w.h2 != null || w.h < 1800) return null; const by = Math.max(R.overhang, w.t);
  if (!R.part) { const m = w.path.at(w.len / 2).p, r = pieceOf(R, m); return reaches(m, r.pts, by) ? r : null; }
  const P = [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95].map((k) => w.path.at(w.len * k).p).filter((p) => !R.part.some((q) => inside(p, q))), on = R.all.filter((q) => P.some((p) => reaches(p, q, by))); return on.length ? { ...R, pts: on[0], more: on.slice(1) } : null;
}
/** The top of a wall at s along it, in building heights: level, sloping, or up to the underside of its roof. */
export function topAt(w, s) {
  if (w.h2 != null) return w.z0 + w.h + (w.h2 - w.h) * s / w.len; const r = roofOver(w); if (!r) return w.z1; const p = w.path.at(s).p; if (r.part?.some((q) => inside(p, q))) return w.z1;
  const z = [r.pts, ...(r.more || [])].map((pts) => roofAt(roofPlanes({ ...r, pts }), p, r.pitch)?.z).filter((v) => v != null); return z.length ? Math.max(w.z1, ...z) : w.z1;
}
const roofRise = (r) => { const P = offset(r.pts, r.overhang), b = bounds(P); return Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1]) * tan(r.pitch); };
export function shedDir(r) { // the fall of a shed roof with no direction of its own: across the shorter side
  const M = maxRects(r.pts), b = M && M.rects.length ? M.rects[0] : null; if (!b) return 270; return M.ang + (b[2] - b[0] >= b[3] - b[1] ? 270 : 0);
}

/** Cut volumes that touch a box, as steps on a body. */
function carve(model, body, bb, self) {
  const out = [];
  for (const v of model.items) if (v.type === 'volume' && v.mode === 'cut' && v.id !== self) { const b = bounds(v.pts); if (b.min[0] < bb.max[0] && b.max[0] > bb.min[0] && b.min[1] < bb.max[1] && b.max[1] > bb.min[1] && v.z0 < bb.max[2] && v.z1 > bb.min[2]) out.push(...prism(body, v.pts, v.z0, v.z1, 'cut')); }
  return out;
}
const box3 = (pts, z0, z1) => { const b = bounds(pts); return { min: [...b.min, z0], max: [...b.max, z1] }; };

/** The solids of an element. The outside walls of a raised lowest floor, and columns out in the open, also stand on the ground (`down`). */
export function partsOf(model, o) {
  const list = wholeParts(model, o), bb = model.items.some((v) => v.type === 'volume' && v.mode === 'cut') && reachOf(o); if (!bb) return list;
  return list.map((p) => (p.error ? p : { ...p, features: [...p.features, ...carve(model, p.features.find((f) => f.body !== 'Sketches').body, bb, o.id)] })); // a cut-out goes through these too; walls, floors, roofs and volumes are carved where they are made
}
/** The space a part takes, roomily, for the kinds that are carved once they are whole. */
function reachOf(o) {
  const wide = (P, m, z0, z1) => { const b = box3(P, z0, z1); for (const k of [0, 1]) { b.min[k] -= m; b.max[k] += m; } return b; };
  switch (o.type) { case 'column': return wide([o.at], Math.hypot(o.w, o.d), o.z0 - (o.down || 0), o.z1); case 'stair': return o.foot && wide(o.foot, 300, o.z0 - 300, o.z1 + 1200); case 'railing': return o.lines?.length ? wide(o.lines.flat(), 200, o.z0 - 100, o.z0 + o.h + 100) : null;
    case 'window': case 'door': return wide([o.c], o.w + o.host.t + o.h, o.z0 - 10, o.z1 + 10); case 'dormer': return wide([o.at], 2e4, -1e6, 1e6); } return null;
}
/** A glass wall with a sloping top: its panes follow the slope, also above its lower end. */
function slopedGlass(o, frame, glass, PA) {
  const F = 50, H = Math.max(o.h, o.h2), n = Math.max(1, Math.round(o.len / o.bay)), nr = o.row ? Math.max(1, Math.round(H / o.row)) : 1, rh = H / nr, k = (o.h2 - o.h) / o.len, e = F * Math.hypot(1, k), top = (s) => o.h + k * s - e, lean = o.lean || 0, wide = o.t * 3 + 400, panes = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < nr; j++) {
    const s0 = o.len * i / n + F / 2, s1 = o.len * (i + 1) / n - F / 2, z0 = j * rh + (j ? F / 2 : F), z1 = (j + 1) * rh - (j === nr - 1 ? F : F / 2); let p = [[s0, z0], [s1, z0], [s1, z1], [s0, z1]];
    p = p.flatMap((a, q) => { const b = p[(q + 1) % 4], u = top(a[0]) - a[1], v = top(b[0]) - b[1], cut = (u > 0) !== (v > 0) ? [[a[0] + (b[0] - a[0]) * u / (u - v), a[1] + (b[1] - a[1]) * u / (u - v)]] : []; return u > 0 ? [a, ...cut] : cut; }); if (p.length > 2 && area(p) > 5e3 && s1 - s0 > 30) panes.push(p);
  }
  const mid_ = mid(o.a, o.b), pane = (b, p) => { const id = fid(); return [{ id, type: 'sketch', name: id, body: 'Sketches', plane: 'xz', offset: '0', shape: 'points', pts: p.map(([s, z]) => V([s - o.len / 2, z / cos(lean)])), closed: 'closed', show: 'off' }, { id: fid(), type: 'extrude', name: id, profile: id, body: b, op: 'add', mode: 'symmetric', dist: S(wide), taper: '0' }]; };
  const all = (b) => [...panes.flatMap((p) => pane(b, p)), { id: fid(), type: 'transform', name: 'r', body: b, mode: 'rotate', angles: V([-lean, 0, angle(o.u)]), center: ['0', '0', '0'] }, { id: fid(), type: 'transform', name: 'm', body: b, mode: 'move', offset: V([mid_[0], mid_[1], o.z0]) }];
  if (!panes.length) return [PA('wall', frame)]; frame.push(...all('Q'), join('W', 'Q', 'subtract')); glass.push(...all('Z'), join('Y', 'Z', 'intersect')); return [PA('wall', frame), PA('glass', glass, 'glass', o.id + '/glass')];
}
function wholeParts(model, o) {
  const list = shapesOf(model, o); if (!o.down) return list; const z = o.z0 - o.down;
  if (o.type === 'column') return shapesOf(model, { ...o, z0: z, h: o.h + o.down }).map((p) => ({ ...p, el: o }));
  return [...list, { key: o.id + '/plinth', id: o.id, el: o, mat: o.kind === 'curtain' ? 'concrete' : o.mat, role: 'plinth', features: [...prism('K', o.poly, z, o.z0), ...carve(model, 'K', box3(o.poly, z, o.z0), o.id)] }];
}
function shapesOf(model, o) {
  if (o.empty) return [];
  const P = (role, features, mat = o.mat, key = o.id) => ({ key, id: o.id, el: o, mat, role, features });
  if (o.all?.length > 1) return o.all.flatMap((pts, i) => { const key = (k) => (i ? k + '/' + (i + 1) : k); try { return shapesOf(model, { ...o, pts, all: null, dormers: o.dormers?.filter((d) => pieceOf(o, d.at).pts === pts) }).map((p) => ({ ...p, el: o, key: key(p.key) })); } catch (e) { return [{ key: key(o.id), id: o.id, error: String(e.message || e) }]; } }); // one body over each block; one that cannot be made does not take the others along
  switch (o.type) {
    case 'wall': {
      const r = roofOver(o), pitched = !!r, h = o.t / 2, assets = {}, top = pitched ? Math.max(o.z1, r.z0) + roofRise(falls(r)) : o.z1; let under = null;
      if (pitched) try {
        under = !r.part ? () => underRoof(falls(r), 'U', 0, o.z0 - 1, 20, 'U') : () => { // the roof covers only a part of the level: the rest of the wall keeps its own height, and nothing rises into the level above
          const b = bounds(o.poly), box = [[b.min[0] - 500, b.min[1] - 500], [b.max[0] + 500, b.min[1] - 500], [b.max[0] + 500, b.max[1] + 500], [b.min[0] - 500, b.max[1] + 500]];
          return [r.pts, ...r.more].flatMap((pts, i) => [...underRoof(falls({ ...r, pts }), i ? 'U_' + i : 'U', 0, o.z0 - 1, 20, i ? 'U_' + i : 'U'), ...(i ? [join('U', 'U_' + i)] : [])]).concat(prism('U', box, o.z0 - 1, o.z1), r.part.flatMap((q) => prism('U', q, o.z1, top + 5e4, 'cut')));
        }; under(); } catch (_) { under = null; /* the roof says so itself */ }
      const z1 = under ? top : o.z1, bb = box3(o.poly, o.z0, z1 + 1e4), tl = o.lean ? tan(Math.abs(o.lean)) * (z1 - o.z0) : 0; if (tl) for (const k of [0, 1]) { bb.min[k] -= tl; bb.max[k] += tl; }
      const deep = (W) => Math.max(o.t * 3 + 200, 2 * across(o.path, o.t, W) + 20); // right through, on a tight curve too
      const solid = (b, d0, d1) => { // between two offsets across the wall, joined, cut to its roof or sloping top, with its openings
        const f = [], low = ringOf(o, d0, d1), up = o.endsUp && !o.path.arc ? ringOf(o, d0, d1, o.endsUp) : null;
        if (up && up.length === low.length && up.some((p, i) => dist(p, low[i]) > 0.5)) {
          const up1 = (P, Q) => P.map((p, i) => along(p, sub(Q[i], p), (z1 - o.z0) / 1000)), sw = tan(o.lean || 0) * (z1 - o.z0), end = (s0, d) => along(along(o.a, o.u, s0), o.n, d), sq = [end(0, d0), end(o.len, d0), end(o.len, d1), end(0, d1)]; let P = low, Q = up1(low, up); if (!upright(P, Q)) { P = o.lean ? sq : low; Q = P.map((p) => along(p, o.n, sw)); } // a joint that would turn the wall inside out on its way up is left out: its end is cut square
          const L = lofted(b, P, Q, o.z0, z1); f.push(...L.f); Object.assign(assets, L.assets); } else if (o.bands) { // its ends differ with the height: beside a lower wall it is joined to it, above it is cut square
          let z = o.z0; const put = (E, to) => { if (to > z + 0.5) { f.push(...prism(b, E ? ccw(ringOf(o, d0, d1, E)) : d0 === -h && d1 === h ? o.poly : ccw(low), z, to)); z = to; } }; for (const s of o.bands) { put(null, Math.min(s.lo, z1)); put(s.ends, Math.min(s.hi, z1)); } put(null, z1);
        } else f.push(...prism(b, d0 === -h && d1 === h ? o.poly : ccw(low), o.z0, z1));
        if (under) f.push(...under(), join(b, 'U', 'intersect'));
        if (o.h2 != null && Math.abs(o.h2 - o.h) > 1) { const g = Math.atan2(o.h2 - o.h, o.len) * 180 / Math.PI; f.push(g > 0 ? above(b, o.a, o.z0 + o.h, angle(o.u) - 90, g) : above(b, o.b, o.z0 + o.h2, angle(o.u) + 90, -g)); }
        for (const w of o.openings) f.push(onWall(b, o, w, [w.w, deep(w.w), w.h + (w.sill ? 0 : 1)], 0, 0, w.z0 - (w.sill ? 0 : 1), 'cut'));
        for (const s of overs) for (const q of s.all) f.push(...prism(b, q, s.z0, s.z1 ?? s.z0 + s.t, 'cut')); // a floor that reaches into it
        f.push(...carve(model, b, bb, o.id)); return f;
      }, overs = (o.cut || []).map((i) => model.byId.get(i)).filter((s) => s && !s.empty && (s.type === 'slab' || s.kind === 'flat')), PA = (...a) => ({ ...P(...a), assets });
      if (o.kind === 'curtain') {
        if (o.h2 != null && Math.abs(o.h2 - o.h) > 1) return slopedGlass(o, solid('W', -h, h), solid('Y', -6, 6), PA);
        const F = 50, n = Math.max(1, Math.round(o.len / o.bay)), nr = o.row ? Math.max(1, Math.round(o.h / o.row)) : 1, rh = o.h / nr, frame = solid('W', -h, h), glass = solid('Y', -6, 6), cells = [];
        for (let i = 0; i < n; i++) { const p = o.path.at(o.len * i / n).p, q = o.path.at(o.len * (i + 1) / n).p, u = unit(sub(q, p)), c = { c: mid(p, q), u, n: left(u) }, w = dist(p, q) - F; for (let k = 0; k < nr; k++) { const last = k === nr - 1, z = o.z0 + k * rh + (k ? F / 2 : F), tall = last && under ? z1 - z : rh - (k ? F / 2 : F) - (last ? F : F / 2); if (w > 30 && tall > 30) cells.push([c, w, tall, z]); } }
        for (const [c, w, tall, z] of cells) frame.push(onWall('W', o, c, [w, Math.max(o.t * 3, deep(w)), tall], 0, 0, z, 'cut'));
        const wide = o.t * 3 + 400, panes = cells.map(([c, w, tall, z]) => onWall('Z', o, c, [w, o.path.arc ? 12 : wide, tall], 0, 0, z)); if (o.path.arc) { glass.length = 0; glass.push(...panes.map((x) => ({ ...x, body: 'Y' }))); for (const w of o.openings) glass.push(onWall('Y', o, w, [w.w, Math.max(wide, deep(w.w)), w.h + 1], 0, 0, w.z0 - 1, 'cut')); glass.push(...carve(model, 'Y', bb, o.id)); if (under) glass.push(...under(), join('Y', 'U', 'intersect')); } else if (panes.length) glass.push(...panes, join('Y', 'Z', 'intersect'));
        return [PA('wall', frame), ...(cells.length ? [PA('glass', glass, 'glass', o.id + '/glass')] : [])];
      }
      if (o.layers) { // one body for each layer, the first one outside
        const outside = o.out ? (o.out === 'left' ? 1 : -1) : o.outer.length === 1 ? o.outer[0] : -1, s = outside * (o.flip === 'yes' ? -1 : 1), out = []; let d = h;
        o.layers.forEach((l, i) => { const a = d, b = d - l.t; d = b; if (l.mat === 'air') return; const [x, y] = s > 0 ? [b, a] : [-a, -b]; out.push(PA('wall', solid('W', x, y), l.mat, out.length ? `${o.id}/l${i}` : o.id)); }); return out;
      }
      return [PA('wall', solid('W', -h, h))];
    }
    case 'window': {
      const w = o.host, F = 50, D = Math.min(70, w.t * 0.6), G = Math.max(1, Math.round(o.w / 900)), B = (b, size, x, z, op) => onWall(b, w, o, size, x, 0, z, op), f = [B('F', [o.w, D, o.h], 0, o.z0)], iw = (o.w - F * (G + 1)) / G, gl = [];
      for (let i = 0; i < G; i++) { const x = -o.w / 2 + F + iw / 2 + i * (iw + F); f.push(B('F', [iw, D * 2, o.h - 2 * F], x, o.z0 + F, 'cut')); gl.push(B('G', [iw, 12, o.h - 2 * F], x, o.z0 + F)); }
      return iw > 20 && o.h > 2 * F + 20 ? [P('window', f), P('glass', gl, 'glass', o.id + '/glass')] : [P('window', f.slice(0, 1))];
    }
    case 'door': {
      if (o.kind === 'opening') return [];
      const w = o.host, F = 45, D = Math.min(100, w.t), B = (b, size, x, y, z, op) => onWall(b, w, o, size, x, y, z, op), f = [B('F', [o.w, D, o.h], 0, 0, o.z0), B('F', [o.w - 2 * F, D * 2, o.h - F + 1], 0, 0, o.z0 - 1, 'cut')];
      const iw = o.w - 2 * F, two = o.kind !== 'swing', s = o.side === 'left' ? 1 : -1, lw = two ? iw / 2 : iw, leaf = [];
      for (let i = 0; i < (two ? 2 : 1); i++) leaf.push(B('L', [lw - 4 + (o.kind === 'sliding' ? 40 : 0), 38, o.h - F - 8], two ? (i - 0.5) * lw : 0, o.kind === 'sliding' ? (i - 0.5) * 45 : s * (D / 2 - 20), o.z0 + 5));
      return [P('door', f), P('leaf', leaf, o.kind === 'sliding' ? 'glass' : o.mat, o.id + '/leaf')];
    }
    case 'slab': {
      const f = prism('S', o.pts, o.z0, o.z1);
      for (const t of model.items) if (t.type === 'stair' && t.to === o.lv.id) f.push(...prism('S', t.foot, o.z0 - 1, o.z1 + 1, 'cut'));
      f.push(...carve(model, 'S', box3(o.pts, o.z0, o.z1), o.id)); return [P('slab', f)];
    }
    case 'roof': {
      if (o.kind === 'flat') {
        const edge = o.eaves(o.pts), f = plates('R', edge, o.z0, o.z0 + o.t), out = [P('roof', f)], rim = o.rim?.get(o.pts) || [];
        if (rim.length) out.push(P('parapet', plates('Q', rim, o.z0 + o.t, o.z0 + o.t + o.parapet), 'plaster', o.id + '/parapet'));
        for (const s of model.items) if (s.type === 'stair' && s.lv === o.lv) f.push(...prism('R', s.foot, o.z0 - 1, o.z0 + o.t + 1, 'cut')); // a stair on this level comes up through it
        if (o.part) f.push(...[...o.part, ...(o.stop || [])].flatMap((q) => prism('R', q, o.z0 - 1, o.z0 + 5e3, 'cut')));
        for (const p of out) p.features.push(...carve(model, p.role === 'roof' ? 'R' : 'Q', box3(edge.flat(), o.z0, o.z1 ?? o.z0 + 5e3), o.id)); return out;
      }
      const r = falls(o), t = o.t / cos(o.pitch), zb = o.z0 - o.overhang * tan(o.pitch), holes = (o.dormers || []).flatMap((d, i) => { try { return [...dormerInside(d, dormerFit(d), 'N' + i), join('R', 'N' + i, 'subtract')]; } catch (_) { return []; /* the dormer says so itself */ } });
      return [P('roof', [...underRoof(r, 'R', t, zb, 0, 'R'), ...underRoof(r, 'V', 0, zb - 500, 20, 'V'), join('R', 'V', 'subtract'), ...[...(o.part || []), ...(o.stop || [])].flatMap((q) => prism('R', q, zb - 600, zb + 5e4, 'cut')), ...holes, ...carve(model, 'R', box3(offset(o.pts, o.overhang), zb, zb + 2e4), o.id)])];
    }
    case 'stair': {
      const T = o.tread, r = o.r, wv = 150 / Math.cos(Math.atan2(r, T)), W = o.w / 2 - 30, f = [], rails = [];
      const flight = (body, k, more) => { // saw-tooth profile on the XZ plane, pushed across the width, then turned into place
        const cnt = k.n, lap = k.from ? -1 : 0, p = [[lap, 0]]; /* laps the landings by 1 mm */ for (let i = 0; i < cnt; i++) { p.push([i * T, (i + 1) * r]); if (i < cnt - 1) p.push([(i + 1) * T, (i + 1) * r]); }
        const xe = (cnt - 1) * T, foot = k.from > 0 ? -wv : 0; const e1 = xe + (more ? 1 : 0.01); p.push([e1, cnt * r], [e1, Math.max(xe * r / T - wv, foot)]);
        if (k.from > 0) p.push([lap, -wv]); else p.push([Math.min(wv * T / r, xe), 0]);
        const id = fid(), q = p.filter((v, i) => !i || dist(v, p[i - 1]) > 0.5);
        return [{ id, type: 'sketch', name: id, body: 'Sketches', plane: 'xz', offset: '0', shape: 'points', pts: q.map((v) => V(v)), closed: 'closed', show: 'off' },
          { id: fid(), type: 'extrude', name: id, profile: id, body, op: 'add', mode: 'symmetric', dist: S(o.w), taper: '0' },
          { id: fid(), type: 'transform', name: 'r', body, mode: 'rotate', angles: V([0, 0, k.deg]), center: ['0', '0', '0'] },
          { id: fid(), type: 'transform', name: 'm', body, mode: 'move', offset: V([...k.p, o.z0 + k.from * r]) }];
      };
      o.runs.forEach((k, i) => { if (!i) f.push(...flight('T', k, o.runs.length > 1)); else if (k.n > 1) f.push(...flight('T' + i, k, i < o.runs.length - 1), join('T', 'T' + i)); }); for (const l of o.lands) f.push(...prism('T', l.pts, o.z0 + l.z * r - 150, o.z0 + l.z * r));
      for (const s of o.rail === 'both' ? ['left', 'right'] : o.rail === 'none' ? [] : [o.rail]) { // up the nosings, and round the landings from one flight to the next
        const off = (p, u) => along(p, left(u), s === 'left' ? W : -W), at = (p, z) => [...p, o.z0 + z * r];
        o.runs.forEach((k, i) => {
          if (k.n > 1) rails.push([at(off(k.p, k.u), k.from + 1), at(off(k.end, k.u), k.from + k.n)]); const x = o.runs[i + 1]; if (!x) return; const a = off(k.end, k.u), b = off(x.p, x.u), z = x.from, c = meet(a, k.u, b, x.u), out = o.kind === 'dogleg' && s !== o.turn ? o.w - 30 : 30;
          rails.push((c ? [a, c, b] : [a, along(a, k.u, out), along(b, k.u, out), b]).filter((p, j, l) => !j || dist(p, l[j - 1]) > 1).map((p) => at(p, z)));
        });
      }
      return [P('stair', f), ...(rails.length ? [P('railing', railing(rails, 900, 'bars').f, 'metal', o.id + '/rail')] : [])];
    }
    case 'railing': { const { f, g } = railing(o.lines.map((l) => l.map((p) => [...p, o.z0])), o.h, o.kind); return f.length ? [P('railing', f), ...(g.length ? [P('glass', g, 'glass', o.id + '/glass')] : [])] : []; }
    case 'dormer': {
      const d = dormerFit(o), r = falls(pieceOf(o.onRoof, o.at)), deg = angle(d.in) - 90, len = d.deep + 200, c = along(o.at, d.in, len / 2), low = d.z - d.lift - 1400, zEave = r.z0 - r.overhang * tan(r.pitch), solid = (b) => underRoof(r, b, d.lift, Math.min(zEave, low) - 2000, 0, b), f = gabled('D', c, deg, o.w, len, low, d.zs, d.rise), out = [];
      f.push(...dormerInside(o, d, 'I'), join('D', 'I', 'subtract')); const F = 45, ww = o.w - 2 * TW - 160, z = d.z + 180, wh = o.h - 330, q = { c: along(o.at, d.in, TW / 2), u: d.v, n: d.out }, flat = { z0: 0 }, box = (b, size, x, zz, op) => onWall(b, flat, q, size, x, 0, zz, op), win = o.win === 'yes' && ww > 200 && wh > 200; if (win) f.push(box('D', [ww, TW * 3, wh], 0, z, 'cut'));
      f.push(...solid('A'), join('D', 'A', 'subtract')); out.push(P('dormer', f));
      const ov = 200, k = d.rise ? tan(o.pitch) : 0, th = TW / (d.rise ? cos(o.pitch) : 1), rw = o.w + 2 * ov, rl = len + ov, rc = along(o.at, d.in, rl / 2 - ov), rise = rw / 2 * k, e = d.zs - ov * k; out.push(P('dormer-roof', [...gabled('E', rc, deg, rw, rl, e, e + th, rise), ...(d.rise ? [...gabled('H', rc, deg, rw * 2, rl + 100, e - 3000, e - rw / 2 * k, rw * k), join('E', 'H', 'subtract')] : []), ...solid('A'), join('E', 'A', 'subtract')], r.mat, o.id + '/roof'));
      if (win) { const n = Math.max(1, Math.round(ww / 900)), iw = (ww - F * (n + 1)) / n, w = [box('F', [ww, 60, wh], 0, z)], g = []; for (let i = 0; i < n; i++) { const x = -ww / 2 + F + iw / 2 + i * (iw + F); w.push(box('F', [iw, 200, wh - 2 * F], x, z + F, 'cut')); g.push(box('G', [iw, 12, wh - 2 * F], x, z + F)); } out.push(P('window', w, 'metal', o.id + '/win'), P('glass', g, 'glass', o.id + '/glass')); }
      return out;
    }
    case 'column': return [P('column', [o.shape === 'round' ? { id: fid(), type: 'cylinder', name: 'c', body: 'C', op: 'add', d: S(o.w), d2: '', h: S(o.h), anchor: 'bottom', pos: V([...o.at, o.z0]), rot: V([0, 0, 0]) } : block('C', [o.w, o.d, o.h], [...o.at, o.z0], o.dir)])];
    case 'volume': return o.mode === 'cut' ? [] : [P('volume', [...prism('M', o.pts, o.z0, o.z1), ...carve(model, 'M', box3(o.pts, o.z0, o.z1), o.id)])];
  }
  return [];
}
