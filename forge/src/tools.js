// The three creation tools of the dock, each its own button, menu and shortcut:
//   Feature  (plus)   things you add ONTO a surface: hole, rect hole, slot, counterbore, countersink, boss, rib, vent row, label recess.
//   Draw     (shapes) new bodies: box, cylinder, cone, sphere, slot solid, shell box, sketch, organic shapes.
//   Modify   (wrench) operations on the selection: extrude, revolve, sweep, loft, fillet, hollow, offset, mirror, pattern, combine, align, move, rotate, scale.
// Feature and Draw are placement tools: the cursor becomes a plus, the face under it tints, a translucent ghost of what would be added follows
// the pointer, a click places one typed add_feature op (undoable). Hovering never touches the project. Esc cancels, Shift-click keeps placing.
// On touch the first tap shows the ghost, a second tap on it (or Place) commits. Modify opens a menu of what applies to the selection.
import { iconSvg } from './icons.js';
import { closePops, placePop } from './chrome.js';
import { sideOf, frameOfProject } from '../../packages/core/src/sides.js';
import { coveredText } from '../../packages/core/src/vents.js';
import { headDepth, headCone } from '../../packages/core/src/hole-types.js';
import { toolGap } from '../../packages/core/src/kernel-tools.js';
import { TYPES, extTypes } from '../../packages/core/src/model.js';
import { ORGANIC_ADD } from './organic-ui.js';
import { enabledIn } from '../../packages/core/src/ext/registry.js';
import { num as hexNum, pal } from '../../packages/core/src/tokens.js';

const DIR_ROT = { '+z': [0, 0, 0], '-z': [180, 0, 0], '+x': [0, 90, 0], '-x': [0, -90, 0], '+y': [-90, 0, 0], '-y': [90, 0, 0] };
const AXI = { x: 0, y: 1, z: 2 };
const r2 = (v) => +(+v).toFixed(2);
const S2 = (v) => String(r2(v));
const num = (v, d = 0) => { const x = parseFloat(v); return Number.isFinite(x) ? x : d; };
export const axisOf = (n) => { const a = n.map(Math.abs), i = a.indexOf(Math.max(...a)); return (n[i] >= 0 ? '+' : '-') + 'xyz'[i]; };
const flip = (d) => (d[0] === '+' ? '-' : '+') + d[1];
const sgn = (d) => (d[0] === '+' ? 1 : -1);

/** The kernel's X, Y, Z degrees rotation applied to a vector (X first, then Y, then Z, about the world axes). */
export function rotVec(v, e) {
  const D = Math.PI / 180; let [x, y, z] = v;
  { const c = Math.cos(e[0] * D), s = Math.sin(e[0] * D); [y, z] = [y * c - z * s, y * s + z * c]; }
  { const c = Math.cos(e[1] * D), s = Math.sin(e[1] * D); [x, z] = [x * c + z * s, -x * s + z * c]; }
  { const c = Math.cos(e[2] * D), s = Math.sin(e[2] * D); [x, y] = [x * c - y * s, x * s + y * c]; }
  return [x, y, z];
}

/** The inverse of rotVec: a world vector in the frame of a feature turned by e. */
export function rotInv(v, e) { return rotVec(rotVec(rotVec(v, [0, 0, -e[2]]), [0, -e[1], 0]), [-e[0], 0, 0]); }

// ── what each tool offers. make(hit) returns the feature a click would add, hit = { point, axis ('+z'...), body }.
const at = (hit, along, k = 1) => { const p = [...hit.point], i = AXI[hit.axis[1]]; p[i] += sgn(hit.axis) * along * k; return p; };
const tang = (axis) => { const o = [0, 1, 2].filter((i) => i !== AXI[axis[1]]); return { ai: AXI[axis[1]], li: o[0], ri: o[1], s: sgn(axis) }; };
/**
 * The wall under a spot on a body: { wall, gap } in mm, how thick the plastic is straight in from it and how far the next plastic is behind that (Infinity when there is none).
 * null when the spot is not on the mesh. A slit thinner than 0.6 mm counts as plastic.
 */
export function wallUnder(mesh, point, axis) {
  if (!mesh || !mesh.idx || !mesh.idx.length) return null;
  const a = AXI[axis[1]], [u, v] = [0, 1, 2].filter((i) => i !== a), s = -sgn(axis), M = mesh;
  const cast = (du, dv) => {
    const o = point.slice(); o[u] += du; o[v] += dv; const hits = [];
    for (let t = 0; t < M.idx.length; t += 3) {
      const [i, j, k] = [M.idx[t] * 3, M.idx[t + 1] * 3, M.idx[t + 2] * 3], P = M.pos;
      const e1u = P[j + u] - P[i + u], e1v = P[j + v] - P[i + v], e2u = P[k + u] - P[i + u], e2v = P[k + v] - P[i + v], n = e1u * e2v - e1v * e2u; if (Math.abs(n) < 1e-9) continue;
      const x = o[u] - P[i + u], y = o[v] - P[i + v], b = (x * e2v - y * e2u) / n, c = (e1u * y - e1v * x) / n; if (b < -1e-7 || c < -1e-7 || b + c > 1 + 1e-7) continue;
      hits.push({ t: (P[i + a] + b * (P[j + a] - P[i + a]) + c * (P[k + a] - P[i + a]) - o[a]) * s, out: n * s * (a === 1 ? -1 : 1) > 0 }); // out: the face looks the way the ray goes, so the ray leaves the plastic there
    }
    hits.sort((p, q) => p.t - q.t); let depth = null, next = Infinity;
    for (const h of hits) { if (h.t < 0.02) continue; if (depth == null || !(next < Infinity)) { if (h.out) depth = h.t; else if (depth != null) { if (h.t - depth < 0.6) continue; next = h.t; break; } } }
    return depth == null ? null : { wall: depth, gap: next - depth };
  };
  const c = cast(0.013, 0.017); if (!c) return null;
  for (const [x, y] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) { const q = cast(x + 0.013, y + 0.017); if (q && q.wall > c.wall && q.wall < c.wall + Math.min(3, c.gap / 2)) c.wall = q.wall; } // a sloped or stepped inside
  c.thin = c.wall; for (const [x, y] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const q = cast(x + 0.013, y + 0.017); if (q && q.wall < c.thin) c.thin = q.wall; } // the thinnest plastic a screw head's recess would stand in
  return c;
}
/** What a head's recess had to give up in a thin wall, or ''. */
export function headText(f, under) {
  if (!f || f.type !== 'hole' || !under) return ''; const w = r2(under.thin);
  if (num(f.cboreD) > num(f.d) && num(f.cboreDepth) < 2.99) return `The head sits ${f.cboreDepth} mm deep. The wall there is ${w} mm.`;
  if (num(f.cskD) > num(f.d) && num(f.cskD) < 6.49) return `The countersink is ${f.cskD} mm wide. A wider one would go through the ${w} mm wall.`;
  return '';
}
/** How deep a new hole goes: through the wall under it, and never on into the wall on the other side. '0' (through everything) when nothing is behind the wall. */
const holeDepth = (hit) => (hit.under && Number.isFinite(hit.under.gap) ? S2(hit.under.wall + Math.min(3, hit.under.gap / 2)) : '0');
/** The hit with the wall under it, for the tools that cut. */
export const withWall = (hit, bodies) => { const b = (bodies || []).find((x) => x.name === hit.body), under = b && b.mesh && wallUnder(b.mesh, hit.point, hit.axis); return under ? { ...hit, under } : hit; };
const into = (hit, f) => ({ pos: hit.point.map(S2), dir: flip(hit.axis), body: hit.body, op: 'cut', ...f });
const BOXMAKE = (hit, name, size, along, op, extra = {}) => { // an axis-aligned box standing on / sunk into the face; along = the distance of its centre from the face along the normal
  const { ai, s } = tang(hit.axis), c = [...hit.point]; c[ai] += s * along;
  return { type: 'box', name, body: hit.body, op, size: size.map(S2), anchor: 'center', pos: c.map(S2), ...extra };
};
export const FEATURE_ITEMS = [
  { id: 'hole', label: 'Hole', icon: 'hole', tip: 'Round hole. Diameter and depth after placing.', make: (h) => ({ type: 'hole', name: 'Hole', ...into(h, { d: '3', depth: holeDepth(h) }) }) },
  { id: 'rect_hole', label: 'Rect hole', icon: 'rect-hole', tip: 'Rectangular hole: width and height, optional corner radius.', make: (h) => ({ type: 'rect_hole', name: 'Rect hole', ...into(h, { w: '6', h: '3', depth: holeDepth(h) }) }) },
  { id: 'slot_hole', label: 'Slot', icon: 'slot-hole', tip: 'Obround cut: length and width, with round ends.', make: (h) => ({ type: 'slot_hole', name: 'Slot', ...into(h, { length: '10', width: '3', depth: holeDepth(h) }) }) },
  { id: 'cbore', label: 'Counterbore', icon: 'cbore-hole', tip: 'Round hole with a flat-bottom recess for a screw head.', make: (h) => ({ type: 'hole', name: 'Counterbore', ...into(h, { d: '3.4', depth: holeDepth(h), cboreD: '6.5', cboreDepth: S2(headDepth(h.under && h.under.thin)) }) }) },
  { id: 'csk', label: 'Countersink', icon: 'csk-hole', tip: 'Round hole with a 90 degree countersink at the surface.', make: (h) => ({ type: 'hole', name: 'Countersink', ...into(h, { d: '3.4', depth: holeDepth(h), cskD: S2(headCone(h.under && h.under.thin, 3.4, 6.5)) }) }) },
  { id: 'standoff', label: 'Boss', icon: 'cone', tip: 'Cylindrical boss standing on the face, with a pilot hole.', make: (h) => ({ type: 'standoff', name: 'Boss', body: h.body, op: 'add', d: '6', h: '4.4', holeD: '2.5', holeDepth: '4', dir: h.axis, pos: at(h, 0.4, -1).map(S2) }) },
  { id: 'rib', label: 'Rib', icon: 'rib', tip: 'A thin wall standing on the face.', make: (h) => { const { li, ri } = tang(h.axis), sz = [0, 0, 0]; sz[tang(h.axis).ai] = 4.4; sz[li] = 16; sz[ri] = 1.6; return BOXMAKE(h, 'Rib', sz, 1.8, 'add'); } },
  { id: 'vents', label: 'Vent row', icon: 'vents', tip: 'A row of slots cut through the face.', make: (h) => {
    const rot = DIR_ROT[h.axis], step = rotVec([0, 4.4, 0], rot).map((v) => S2(v)), deep = h.under && Number.isFinite(h.under.gap) ? +holeDepth(h) : 3, p = at(h, (deep - 1) / 2, -1); // from 1 mm outside the face to past the wall under it
    return { type: 'slot', name: 'Vents', body: h.body, op: 'cut', length: '12', width: '2.4', h: S2(deep + 1), anchor: 'center', pos: p.map(S2), rot: rot.map(String), pat: 'linear', patN: '4', patD: step };
  } },
  { id: 'label', label: 'Label recess', icon: 'label', tip: 'A shallow flat pocket for a sticker.', make: (h) => { const { li, ri } = tang(h.axis), sz = [0, 0, 0]; const deep = Math.min(0.6, h.under ? r2(h.under.wall / 2) : 0.6); sz[tang(h.axis).ai] = deep + 0.4; sz[li] = 20; sz[ri] = 8; return BOXMAKE(h, 'Label recess', sz, 0.2 - deep / 2, 'cut'); } },
];
const DRAW_BASE = (type, name, icon, tip, fields, half) => ({ id: type + (name === 'Cone' ? ':cone' : ''), label: name, icon, tip, drawType: type,
  make: (h) => { // sits on the face (or the ground): the centre is half the size away along the normal
    const i = AXI[h.axis[1]], c = [...h.point]; c[i] += sgn(h.axis) * half(fields)[i];
    return { type, name, body: h.body, op: 'add', ...fields, anchor: 'center', pos: c.map(S2) };
  } });
export const DRAW_ITEMS = [
  DRAW_BASE('box', 'Box', 'cuboid', 'A rectangular block.', { size: ['20', '20', '20'] }, (f) => f.size.map((v) => num(v) / 2)),
  DRAW_BASE('cylinder', 'Cylinder', 'cylinder', 'A cylinder along Z.', { d: '16', h: '20' }, (f) => [num(f.d) / 2, num(f.d) / 2, num(f.h) / 2]),
  DRAW_BASE('cylinder', 'Cone', 'cone', 'A cylinder that tapers to a small top.', { d: '20', d2: '2', h: '20' }, (f) => [num(f.d) / 2, num(f.d) / 2, num(f.h) / 2]),
  DRAW_BASE('sphere', 'Sphere', 'sphere', 'A sphere.', { d: '20' }, (f) => [num(f.d) / 2, num(f.d) / 2, num(f.d) / 2]),
  DRAW_BASE('slot', 'Slot solid', 'rectangle-horizontal', 'A stadium-shaped solid, long axis along X.', { length: '24', width: '8', h: '10' }, (f) => [num(f.length) / 2, num(f.width) / 2, num(f.h) / 2]),
  DRAW_BASE('shell_box', 'Shell box', 'package', 'A hollow rounded box, one enclosure half.', { size: ['60', '40', '20'] }, (f) => [0, 0, 0]),
  { id: 'sketch', label: 'Sketch', icon: 'pencil', tip: 'A 2D rectangle on the plane at that height. Extrude it from Modify.', drawType: 'sketch',
    make: (h) => ({ type: 'sketch', plane: 'xy', offset: S2(h.point[2]), cx: S2(h.point[0]), cy: S2(h.point[1]), shape: 'rect', w: '20', h: '10' }) },
];

/** Which Modify operations exist and what they need. need(ctx) returns '' when applicable, else the reason. */
const needBody = (c) => (c.body ? '' : 'Select a body first');
const needTwo = (c) => (c.bodies.length >= 2 ? '' : 'Needs two bodies');
const needSketch = (c) => (c.closed.length ? '' : 'Needs a sketch: add one in Draw');
export const MODIFY_ITEMS = [
  { id: 'extrude', label: 'Extrude', icon: 'extrude', tip: 'Push a sketch into a solid, or cut with it.', need: needSketch },
  { id: 'revolve', label: 'Revolve', icon: 'repeat', tip: 'Spin a sketch round an axis.', need: needSketch },
  { id: 'sweep', label: 'Sweep', icon: 'spline', tip: 'Drag a sketch along an open path sketch.', need: (c) => (c.closed.length && c.open.length ? '' : 'Needs a profile and an open path sketch') },
  { id: 'loft', label: 'Loft', icon: 'layers-2', tip: 'Blend between two or more sketches.', need: (c) => (c.closed.length >= 2 ? '' : 'Needs two sketches') },
  { id: 'fillet', label: 'Fillet / chamfer', icon: 'fillet', tip: 'Round or bevel edges. Needs exact curves.', need: needBody },
  { id: 'hollow', label: 'Hollow', icon: 'package', tip: 'Shell a body to a wall thickness. Needs exact curves.', need: needBody },
  { id: 'offset_body', label: 'Offset', icon: 'maximize', tip: 'Grow or shrink a body by a distance. Needs exact curves.', need: needBody },
  { id: 'mirror_body', label: 'Mirror', icon: 'arrow-right-left', tip: 'A mirrored copy across a plane.', need: needBody },
  { id: 'pattern_body', label: 'Pattern', icon: 'copy', tip: 'Repeat a body in a line, a grid or round an axis.', need: needBody },
  { id: 'combine', label: 'Combine', icon: 'blocks', tip: 'Union, cut or intersect two bodies.', need: needTwo },
  { id: 'align', label: 'Align', icon: 'magnet', tip: 'Snap a body to another along an axis.', need: needTwo },
  { id: 'move', label: 'Move', icon: 'move', tip: 'Drag the selection with the gizmo.', need: (c) => (c.any ? '' : 'Select something first'), act: (e) => e.setGizmo('translate') },
  { id: 'rotate', label: 'Rotate', icon: 'rotate-3d', tip: 'Turn the selection with the gizmo.', need: (c) => (c.any ? '' : 'Select something first'), act: (e) => e.setGizmo('rotate') },
  { id: 'scale', label: 'Scale', icon: 'scaling', tip: 'Scale a body. Set the factor in the Inspector.', need: needBody, type: 'transform', over: { mode: 'scale', name: 'Scale', factor: ['1.2', '1.2', '1.2'] } },
  { id: 'split', label: 'Split', icon: 'slice', tip: 'Cut a body in two along a plane.', need: needBody },
  { id: 'org:warp', label: 'Warp', icon: 'tornado', tip: 'Twist, bend or taper a body.', need: needBody },
];

/** The type and mode of the step a menu entry adds, or null when it adds none (Move, Rotate). An organic entry by its own type; a ready-made form is a skin. */
export function stepOf(it) {
  if (it.act) return null; const o = ORGANIC_ADD.find((e) => e.id === it.id); if (o) return { type: o.type || 'skin' };
  if (it.make && !it.drawType) return { type: it.make({ point: [0, 0, 0], axis: '+z', body: 'Body' }).type };
  return { type: it.type || it.drawType || it.id, mode: (it.over || {}).mode };
}
/** Why the design's engine cannot run a menu entry, or ''. */
export const engineWhy = (P, it) => { const s = stepOf(it), g = s && toolGap(P, s.type, s.mode); return (g && g.why) || ''; };

const CURSOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M14 4V24M4 14H24" stroke="${pal('mint-ink')}" stroke-width="6" stroke-linecap="round"/><path d="M14 4V24M4 14H24" stroke="${pal('mint')}" stroke-width="2.6" stroke-linecap="round"/></svg>`;
export const PLUS_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(CURSOR_SVG)}") 14 14, crosshair`;

/** Preview parts of a feature draft, in the frame the kernel builds it in. Returns { at, euler, spin, parts }. Never used for geometry, only for the ghost. */
export function ghostOf(f) {
  const p = (f.pos || ['0', '0', '0']).map((v) => num(v)), EXT = 8;
  const dirb = TYPES[f.type] && TYPES[f.type].dirBased, euler = dirb ? DIR_ROT[f.dir || '+z'] : (f.rot || [0, 0, 0]).map((v) => num(v));
  const dep = num(f.depth) > 0 ? num(f.depth) : EXT, parts = [];
  switch (f.type) {
    case 'hole': parts.push({ shape: 'cyl', d: num(f.d, 3), z0: 0, z1: dep }); if (num(f.cboreD) > num(f.d)) parts.push({ shape: 'cyl', d: num(f.cboreD), z0: 0, z1: num(f.cboreDepth, 2) }); if (num(f.cskD) > num(f.d)) parts.push({ shape: 'cyl', d: num(f.d, 3), d2: num(f.cskD), z0: 0, z1: (num(f.cskD) - num(f.d)) / 2 }); break;
    case 'rect_hole': parts.push({ shape: 'box', w: num(f.w, 6), h: num(f.h, 3), rr: num(f.rr), z0: 0, z1: dep }); break;
    case 'slot_hole': parts.push({ shape: 'obround', L: num(f.length, 10), W: num(f.width, 3), z0: 0, z1: dep }); break;
    case 'standoff': parts.push({ shape: 'cyl', d: num(f.d, 6), z0: 0, z1: num(f.h, 4) }); break;
    case 'box': { const [x, y, z] = (f.size || []).map((v) => num(v, 10)); parts.push({ shape: 'box', w: x, h: y, z0: -z / 2, z1: z / 2 }); break; }
    case 'cylinder': { const h = num(f.h, 10), z0 = f.anchor === 'center' ? -h / 2 : 0; parts.push({ shape: 'cyl', d: num(f.d, 10), d2: f.d2 === '' || f.d2 == null ? undefined : num(f.d2), z0, z1: z0 + h }); break; }
    case 'sphere': parts.push({ shape: 'sphere', d: num(f.d, 10) }); break;
    case 'slot': { const h = num(f.h, 10), z0 = f.anchor === 'center' ? -h / 2 : 0, step = (f.patD || []).map((v) => num(v)); const n = f.pat === 'linear' ? Math.max(1, num(f.patN, 1)) : 1;
      for (let i = 0; i < n; i++) parts.push({ shape: 'obround', L: num(f.length, 12), W: num(f.width, 3), z0, z1: z0 + h, off: rotInv(step.map((v) => v * i), euler) }); break; }
    case 'shell_box': { const [x, y, z] = (f.size || []).map((v) => num(v, 10)); parts.push({ shape: 'box', w: x, h: y, z0: 0, z1: z }); break; }
    case 'sketch': parts.push({ shape: 'box', w: num(f.w, 20), h: num(f.h, 10), z0: -0.15, z1: 0.15 }); return { at: [num(f.cx), num(f.cy), num(f.offset)], euler: [0, 0, 0], spin: 0, parts };
  }
  return { at: p, euler, spin: num(f.spin), parts };
}
const ghostRadius = (g) => Math.max(2, ...g.parts.map((q) => Math.max(q.d || 0, q.w || 0, q.h && q.shape === 'box' ? q.h : 0, q.L || 0)) .map((v) => v / 2));

/**
 * Where a tool puts its step without a pointer: { point, axis, body } or null when there is no body to add to. A picked point comes first, then the middle of
 * the selected (or first free) body, on the surface seen from above (up is +y for a case, `frame`); a drawn shape with nothing selected stands on the bed at the origin.
 */
export function centreHit(kind, { pick = null, body = null, bodies = [], free = () => true, frame = 'part' }) {
  const b = bodies.find((x) => x.name === body && (kind === 'draw' || free(x.name))) || (kind === 'draw' || body ? null : bodies.find((x) => free(x.name)));
  if (pick && (kind === 'draw' || free(pick.body))) return { point: pick.point.slice(), axis: axisOf(pick.normal), body: pick.body };
  if (!b) return kind === 'draw' ? { point: [0, 0, 0], axis: '+z', body: null } : null;
  const { min, max } = b.bbox, up = sideOf('top', frame), k = AXI[up[1]], [i0, i1] = k === 1 ? [2, 0] : [0, 1], c = [0, 1, 2].map((i) => (i === k ? max[i] : (min[i] + max[i]) / 2)), M = b.mesh; if (!M || !M.idx) return { point: c, axis: up, body: b.name };
  let under = null, near = null, best = Infinity;
  for (let t = 0; t < M.idx.length; t += 3) {
    const [p, q, r] = [0, 1, 2].map((n) => [0, 1, 2].map((i) => M.pos[M.idx[t + n] * 3 + i])), u = q.map((v, i) => v - p[i]), w = r.map((v, i) => v - p[i]);
    const nz = u[i0] * w[i1] - u[i1] * w[i0], len = Math.hypot(u[i1] * w[k] - u[k] * w[i1], u[k] * w[i0] - u[i0] * w[k], nz); if (!(nz > 0.9 * len)) continue; // faces that look up
    const x = c[i0] - p[i0], y = c[i1] - p[i1], s = (x * w[i1] - y * w[i0]) / nz, v = (u[i0] * y - u[i1] * x) / nz, z = p[k] + s * u[k] + v * w[k];
    if (s >= -1e-9 && v >= -1e-9 && s + v <= 1 + 1e-9) { if (!under || z > under[k]) under = c.map((q0, i) => (i === k ? z : q0)); continue; }
    const m = [0, 1, 2].map((i) => (p[i] + q[i] + r[i]) / 3), d = Math.hypot(m[i0] - c[i0], m[i1] - c[i1]); if (d < best) { best = d; near = m; }
  }
  return { point: under || near || c, axis: up, body: b.name };
}

export function mountTools(env) {
  const { S, view, h, blip, say, $ } = env;
  const btn = { feature: $('#t-feature'), draw: $('#t-draw'), modify: $('#t-modify') };
  const pops = {};
  let armed = null, ghost = null, ptr = null;
  const bar = h('div', { id: 'toolbar', class: 'glass', role: 'status', hidden: true });
  const why = h('div', { id: 'toolwhy', class: 'glass', role: 'status', hidden: true });
  $('#bottom').insertBefore(bar, $('#barrow')); document.body.append(why);

  const ic = (name, cls) => { const e = document.createElement('span'); e.className = cls; e.innerHTML = iconSvg(name, 18); return e; };
  const touch = () => env.noHover();
  const bodiesNow = () => (S.result ? S.result.bodies.map((b) => b.name) : []);
  const ctx = () => {
    const sk = S.project.features.filter((f) => f.type === 'sketch'), open = sk.filter((s) => ['points', 'spline'].includes(s.shape) && s.closed === 'open'), closed = sk.filter((s) => !open.includes(s));
    const f = S.sel && S.project.features.find((x) => x.id === S.sel), bodies = bodiesNow();
    const body = S.selBody || (f && f.body && f.body !== '*' && bodies.includes(f.body) ? f.body : null);
    return { body, bodies, open, closed, any: !!(body || f || S.asmSel) };
  };
  const items = (kind) => (kind === 'feature' ? FEATURE_ITEMS : kind === 'draw' ? DRAW_ITEMS : MODIFY_ITEMS);
  const keyOf = (id) => ({ hole: 'tool-hole', rect_hole: 'tool-rect-hole', slot_hole: 'tool-slot', standoff: 'tool-boss', box: 'tool-box', sphere: 'tool-sphere' })[id];

  // ── menus: rebuilt on every open, so disabled states and package types are current
  const heading = (t) => h('div', { class: 'mh' }, t);
  function row(kind, it, off) {
    const d = h('div', { class: 'mdesc', hidden: true }, it.tip);
    const b = h('button', { class: 'mi', type: 'button', role: 'menuitem', 'data-tool-item': it.id, 'data-tool': kind, disabled: !!off, title: off || it.tip, 'aria-label': off ? `${it.label}: ${off}` : it.label,
      onclick: (e) => choose(kind, it, e.detail === 0) }, ic(it.icon || 'puzzle', 'mic'), h('span', { class: 'mtx' }, it.label), off ? h('span', { class: 'mwhy' }, off) : null);
    const i = h('button', { class: 'mtip', type: 'button', 'aria-label': `About ${it.label}`, 'aria-expanded': 'false', onclick: (e) => { e.stopPropagation(); d.hidden = !d.hidden; i.setAttribute('aria-expanded', String(!d.hidden)); } }, 'i');
    return h('div', { class: 'mrow' + (off ? ' off' : '') }, b, i, d);
  }
  function build(kind) {
    const pop = pops[kind] || (pops[kind] = h('div', { id: 'pop-' + kind, class: 'pop glass toolpop', role: 'menu', 'aria-label': { feature: 'Add a feature', draw: 'Draw a shape', modify: 'Modify' }[kind], hidden: true }));
    pop.textContent = '';
    if (kind === 'feature') {
      pop.append(heading('Add to a surface'), ...FEATURE_ITEMS.map((it) => row(kind, it)));
      const ext = Object.entries(extTypes()).filter(([, T]) => enabledIn(S.project, T.ext));
      if (ext.length) pop.append(heading('Packages'), ...ext.map(([k, T]) => row(kind, { id: k, label: T.label, icon: 'puzzle', tip: T.desc || T.label, ext: true })));
    } else if (kind === 'draw') {
      pop.append(heading('Draw a shape'), ...DRAW_ITEMS.map((it) => row(kind, it)));
      const org = ORGANIC_ADD.filter((e) => e.id !== 'org:warp');
      pop.append(heading('Organic'), ...org.filter((e) => e.group === 'Organic').map((e) => row(kind, { id: e.id, label: e.label.replace(/^\S+\s/, ''), icon: e.chooser ? 'sparkles' : 'spline', tip: e.chooser ? 'Ready-made organic forms.' : (TYPES[e.type] || {}).desc || e.label, organic: true }, engineWhy(S.project, e))));
      pop.append(heading('Recipes'), ...org.filter((e) => e.group === 'Recipes').map((e) => row(kind, { id: e.id, label: e.label, icon: 'sparkles', tip: `${e.label}: a ready-made organic form.`, organic: true }, engineWhy(S.project, e))));
    } else {
      const c = ctx();
      pop.append(heading(c.body ? `Modify ${c.body}` : 'Modify the selection'), ...MODIFY_ITEMS.map((it) => row(kind, it, it.need(c) || engineWhy(S.project, it))));
    }
    return pop;
  }
  function toggle(kind) {
    if (armed) cancel();
    const pop = build(kind), was = pop.hidden;
    if (!was) { closePops(); return; }
    closePops(pop); placePop(pop, btn[kind], 'above');
    pop.style.maxHeight = Math.max(160, btn[kind].getBoundingClientRect().top - 16) + 'px'; // fits above the dock; long lists scroll
    placePop(pop, btn[kind], 'above');
    blip(740, 0.03);
  }
  function choose(kind, it, keys) {
    closePops();
    if (kind === 'modify') { if (it.act) it.act(env); else env.addType(it.type || it.id, it.over); blip(900); return; }
    if (it.organic) { env.addType(it.id); return; }
    if (it.ext) { env.addType(it.id); return; }
    arm(kind, it); if (keys) $('#tool-centre').focus(); // chosen with the keyboard: Enter again places it
  }

  // ── placement
  function arm(kind, it) {
    cancel(true);
    armed = { kind, it }; ghost = null;
    view.setCursor(PLUS_CURSOR); document.body.classList.add('placing');
    for (const [k, b] of Object.entries(btn)) b.setAttribute('aria-pressed', String(k === kind));
    paintBar(); bar.hidden = false; blip(700);
  }
  function cancel(quiet) {
    const was = !!armed; armed = null; ghost = null;
    view.setGhost(null); view.setHighlight(null); view.setCursor(''); why.hidden = true; bar.hidden = true; document.body.classList.remove('placing');
    for (const b of Object.values(btn)) b.setAttribute('aria-pressed', 'false');
    if (was && !quiet) blip(420);
    return was;
  }
  function paintBar() {
    const it = armed.it, tch = touch();
    bar.textContent = '';
    bar.append(ic(it.icon, 'tb-i'), h('b', { class: 'tb-n' }, it.label),
      h('span', { class: 'tb-h' }, tch ? (ghost ? 'Place, or tap it' : armed.kind === 'draw' ? 'Tap a spot' : 'Tap a surface') : (armed.kind === 'draw' ? 'Click a spot, or press Enter for the centre. Shift keeps placing. Esc cancels.' : 'Click a surface, or press Enter for the centre. Shift keeps placing. Esc cancels.')));
    if (tch) bar.append(h('button', { class: 'chip', id: 'tool-place', type: 'button', disabled: !ghost, onclick: () => placeGhost(false) }, 'Place'));
    if (!tch || !ghost) bar.append(h('button', { class: 'chip', id: 'tool-centre', type: 'button', title: 'Place without pointing', onclick: () => placeCentre() }, 'Centre'));
    bar.append(h('button', { class: 'chip', id: 'tool-cancel', type: 'button', onclick: () => { cancel(); } }, 'Cancel'));
  }
  const showWhy = (text, x, y) => { if (!text) { why.hidden = true; return; } why.textContent = text; why.hidden = false; why.style.left = Math.min(innerWidth - why.offsetWidth - 8, x + 16) + 'px'; why.style.top = Math.min(innerHeight - why.offsetHeight - 8, y + 18) + 'px'; };

  /** What the pointer is over, for the armed tool: { ok, why, hit } */
  function target(e, x, y) {
    const draw = armed.kind === 'draw';
    if (e && e.asm) return { ok: false, why: 'Reference part: not a solid you can edit' };
    if (e && e.opening && !e.body) return { ok: false, why: 'A connector opening: aim at the wall' };
    if (e && e.body) {
      if (!draw) {
        if (env.bodyLocked(S.project, e.body)) return { ok: false, why: `${e.body} is locked` };
        if (S.project.bodies && S.project.bodies[e.body] && S.project.bodies[e.body].ghost) return { ok: false, why: `${e.body} is a reference body` };
      }
      const n = e.normal || [0, 0, 1];
      return { ok: true, hit: { point: e.point, axis: axisOf(n), body: draw ? newBody(armed.it.label) : e.body, on: e.body } };
    }
    if (draw) { const g = view.groundAt(x, y); if (g) return { ok: true, hit: { point: g, axis: '+z', body: newBody(armed.it.label), on: null } }; return { ok: false, why: 'Aim at the ground or a surface' }; }
    return { ok: false, why: '' }; // nothing under the pointer: no ghost, no message
  }
  function newBody(base) {
    const used = new Set([...Object.keys(S.project.bodies || {}), ...S.project.features.map((f) => f.body), ...bodiesNow()]);
    let n = base; for (let i = 2; used.has(n); i++) n = `${base} ${i}`; return n;
  }
  function hover(e, x, y) {
    if (!armed) return false;
    if (!e && !x && !y) { view.setGhost(null); view.setHighlight(null); ghost = null; showWhy('', 0, 0); return true; } // the pointer left the view
    ptr = [x, y];
    const t = target(e, x, y);
    if (!t.ok) { view.setGhost(null); view.setHighlight(null); ghost = null; showWhy(t.why, x, y); return true; }
    showWhy('', 0, 0); setGhostAt(t, e);
    return true;
  }
  function setGhostAt(t, e) {
    const hit = armed.kind === 'feature' ? withWall(t.hit, S.result && S.result.bodies) : t.hit, draft = armed.it.make(hit), g = ghostOf(draft);
    ghost = { draft, g, at: g.at, hit: t.hit, under: hit.under };
    view.setGhost({ ...g, tone: armed.kind === 'feature' && draft.op === 'cut' ? 'cut' : 'add' });
    if (armed.kind === 'feature' && e) { const info = env.infoFor(e); view.setHighlight(info && info.hl && info.hl.tris ? { tris: info.hl.tris, color: hexNum(pal('mint')), opacity: 0.22 } : null); } else view.setHighlight(null);
    const pl = $('#tool-place'); if (pl) pl.disabled = false;
    if (touch()) paintBar();
  }
  function pick(e, extra) {
    if (!armed) return false;
    const x = extra && extra.x, y = extra && extra.y, t = target(e, x, y);
    if (!t.ok) { if (t.why) showWhy(t.why, x || 0, y || 0); return true; }
    if (touch()) {
      const near = ghost && Math.hypot(...ghost.hit.point.map((v, i) => v - t.hit.point[i])) < ghostRadius(ghost.g) + 1;
      if (!near) { setGhostAt(t, e); return true; }
    } else setGhostAt(t, e);
    placeGhost(!!(extra && extra.shift));
    return true;
  }
  /** Places the armed tool with no pointer: the ghost where it is, or the middle of the selected body. */
  function placeCentre() {
    if (!armed) return;
    if (!ghost) {
      const c = ctx(), hit = centreHit(armed.kind, { pick: S.pick, body: c.body, bodies: (S.result ? S.result.bodies : []).filter((b) => !b.ghost), free: (n) => !env.bodyLocked(S.project, n), frame: frameOfProject(S.project) });
      if (!hit) { say(c.body ? `${c.body} is locked. Unlock it or select another body.` : 'There is no body to add to. Draw a shape first.'); blip(150, 0.1); return; }
      setGhostAt({ hit: armed.kind === 'draw' ? { ...hit, body: newBody(armed.it.label), on: hit.body } : hit });
    }
    placeGhost(false);
  }
  function placeGhost(keep) {
    if (!armed || !ghost) return;
    const { draft, under } = ghost, kind = armed.kind;
    try {
      const r = env.applyOps(S.project, [{ op: 'add_feature', feature: draft }], { actor: 'user' });
      const nf = r.project.features[r.project.features.length - 1];
      S.sel = nf.id; S.selBody = null; const over = nf.op === 'add' ? coveredText(S.project, r.project) : headText(nf, under); env.commit(r.project); blip(900); env.showSheet('insp'); if (over) say(over);
    } catch (err) { say(String(err.message || err)); return; }
    view.setGhost(null); view.setHighlight(null); ghost = null;
    if (keep) { paintBar(); return; }
    cancel(true); void kind;
  }

  // ── buttons
  for (const k of Object.keys(btn)) btn[k].addEventListener('click', (e) => { e.stopPropagation(); if (armed && armed.kind === k) { cancel(); return; } toggle(k); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && armed) { e.stopImmediatePropagation(); cancel(); } else if (e.key === 'Enter' && armed && !(e.target.closest && e.target.closest('button, input, textarea, select, [contenteditable], [role="menuitem"]'))) { e.preventDefault(); e.stopImmediatePropagation(); placeCentre(); } }, true);

  const api = {
    get armed() { return armed ? { kind: armed.kind, id: armed.it.id } : null; },
    get ghost() { return ghost ? { draft: ghost.draft, at: ghost.at } : null; },
    arm: (id) => { const it = FEATURE_ITEMS.find((x) => x.id === id), kind = it ? 'feature' : 'draw'; const t = it || DRAW_ITEMS.find((x) => x.id === id); if (t) arm(kind, t); return !!t; },
    cancel: () => cancel(), hover, pick, place: (keep) => placeGhost(keep), centre: placeCentre, openMenu: toggle, refresh: () => { for (const k of Object.keys(pops)) if (!pops[k].hidden) build(k); },
    keyOf,
  };
  return api;
}
