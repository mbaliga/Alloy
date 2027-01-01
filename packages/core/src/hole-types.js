// Hole family: Hole (round), Rect hole (rectangular) and Slot (obround cut). One block, hooked into model.js TYPES and both kernels in one line each.
// All three are drilled along `dir` from `pos` (into the material), cut by default, 0 depth = through. The older solid 'slot' type is unchanged (a stadium prism, used for vents).
const V3 = (a, b, c) => [String(a), String(b), String(c)];
const DIRS = ['+z', '-z', '+x', '-x', '+y', '-y'];
const DIR = { k: 'dir', kind: 'enum', opts: DIRS, def: '-z', tip: 'Drill direction (into the material)' };
const DEPTH = { k: 'depth', kind: 'num', def: '0', tip: '0 = through everything' };
const SPIN = { k: 'spin', kind: 'num', def: '0', tip: 'Turn about the drill axis (degrees)' };

export const HOLE_TYPES = {
  rect_hole: {
    label: 'Rect hole', icon: '▯', place: false, dirBased: true, defOp: 'cut', group: 'Feature', holeKind: 'rect',
    desc: 'Rectangular hole from pos along dir. Width is X, height is Y. Optional corner radius.',
    fields: [
      { k: 'w', kind: 'num', def: '6', tip: 'Width (X of the hole)' },
      { k: 'h', kind: 'num', def: '3', tip: 'Height (Y of the hole)' },
      DEPTH, { k: 'rr', kind: 'num', def: '0', tip: 'Corner radius' }, SPIN, DIR,
    ],
  },
  slot_hole: {
    label: 'Slot', icon: '⬭', place: false, dirBased: true, defOp: 'cut', group: 'Feature', holeKind: 'slot',
    desc: 'Obround cut from pos along dir: a long hole with round ends. Length runs along X.',
    fields: [
      { k: 'length', kind: 'num', def: '10', tip: 'Overall length including the round ends' },
      { k: 'width', kind: 'num', def: '3' },
      DEPTH, SPIN, DIR,
    ],
  },
};
/** The three hole kinds in menu order: type, name in the Feature menu. */
export const HOLE_FAMILY = ['hole', 'rect_hole', 'slot_hole'];
export const isHoleType = (t) => HOLE_FAMILY.includes(t);

const THROUGH = 500;
/** Manifold: the cutter in local space (axis +Z from z=0; EPS back so it clears the face). c = { Manifold, CrossSection, A, seg, EPS, num }. */
export function holeManifold(f, c) {
  const { Manifold, CrossSection, A, seg, EPS, num } = c;
  let depth = num(f.depth || '0'); if (depth <= 0) depth = THROUGH;
  let cs;
  if (f.type === 'rect_hole') {
    const w = Math.max(num(f.w), 0.01), h = Math.max(num(f.h), 0.01), r = Math.max(0, Math.min(num(f.rr || '0'), Math.min(w, h) / 2 - 1e-3));
    cs = r < 1e-3 ? CrossSection.square([w, h], true) : CrossSection.square([w - 2 * r, h - 2 * r], true).offset(r, 'Round', 2, seg);
  } else {
    const L = num(f.length), W = Math.max(num(f.width), 0.01), r = W / 2, k = Math.max(L / 2 - r, 0);
    cs = CrossSection.hull([CrossSection.circle(r, seg).translate([-k, 0]), CrossSection.circle(r, seg).translate([k, 0])]);
  }
  let m = A(A(cs.extrude(depth + EPS)).translate([0, 0, -EPS]));
  const sp = num(f.spin || '0'); if (sp) m = A(m.rotate([0, 0, sp]));
  return m;
}
/** OCCT: same cutter as a B-rep. c = { k, R, EPS, num }. */
export function holeOcct(f, c) {
  const { k, R, EPS, num } = c;
  let depth = num(f.depth || '0'); if (depth <= 0) depth = THROUGH;
  let s;
  if (f.type === 'rect_hole') {
    const w = Math.max(num(f.w), 0.01), h = Math.max(num(f.h), 0.01), r = Math.min(num(f.rr || '0'), Math.min(w, h) / 2 - 1e-3);
    s = k.box(-w / 2, w / 2, -h / 2, h / 2, -EPS, depth);
    if (r > 1e-3) s = s.fillet(r, (e) => e.inDirection('Z'));
  } else {
    const L = num(f.length), W = Math.max(num(f.width), 0.01), r = W / 2, q = Math.max(L / 2 - r, 0);
    s = k.box(-q, q, -r, r, -EPS, depth).fuse(R.makeCylinder(r, depth + EPS, [-q, 0, -EPS], [0, 0, 1])).fuse(R.makeCylinder(r, depth + EPS, [q, 0, -EPS], [0, 0, 1]));
  }
  const sp = num(f.spin || '0'); if (sp) s = s.rotate(sp, [0, 0, 0], [0, 0, 1]);
  return s;
}

// ── Change what a hole is: "make it a slot", "make the rectangular hole 6 by 3". Keeps id, place, depth, body and lock.
const S = (x) => String(+x.toFixed(3)), plain = (e) => /^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(String(e));
// a size worked out from another one: a number when that is a number, else an expression of it, so a hole sized by a parameter still follows it
const times = (e, k, d) => (e === '' || e == null ? S(d * k) : plain(e) ? S(+e * k) : `(${e}) * ${k}`);
const smaller = (a, b) => (plain(a) && plain(b) ? S(Math.min(+a, +b)) : `min(${a}, ${b})`);
const NAMES = { hole: /^hole\b/i, rect_hole: /^rect(angular)? hole\b/i, slot_hole: /^slot\b/i };
export const HOLE_LABEL = { hole: 'Round', rect_hole: 'Rect', slot_hole: 'Slot' }; // the kind switch in the Inspector
const LABEL = { hole: 'Hole', rect_hole: 'Rect hole', slot_hole: 'Slot' };
/** Fields of the new kind from the old one. `from` is the feature, `to` the type. */
export function retypeFields(from, to) {
  const keep = { depth: from.depth ?? '0', dir: from.dir ?? '-z', spin: from.spin ?? '0' };
  const d = from.type === 'hole' ? from.d : from.type === 'rect_hole' ? from.w : from.length;
  if (from.type === 'hole') {
    if (to === 'rect_hole') return { ...keep, w: from.d, h: from.d, rr: '0' };
    if (to === 'slot_hole') return { ...keep, length: times(from.d, 2.5, 3), width: from.d };
  } else if (from.type === 'rect_hole') {
    if (to === 'hole') return { ...keep, d: smaller(from.w, from.h) };
    if (to === 'slot_hole') return { ...keep, length: from.w, width: from.h };
  } else if (from.type === 'slot_hole') {
    if (to === 'hole') return { ...keep, d: from.width };
    if (to === 'rect_hole') return { ...keep, w: from.length, h: from.width, rr: plain(from.length) && plain(from.width) && +from.width > +from.length ? '0' : times(from.width, 0.5, 3) };
  }
  void d; return keep;
}
/** Apply { op:'retype_feature', id, type, set? } to a project clone. Returns the log line. `find`, `guard` come from model.js. */
export function retypeHole(P, op, { findFeature, guard, normalizeFeatureFields, defaultFeature, isFamily = isHoleType }) {
  const f = findFeature(P, op.id);
  if (!f) throw new Error(`no feature "${op.id}"`);
  if (!isFamily(f.type) || !isFamily(op.type)) throw new Error('only holes, rect holes and slots change into each other');
  guard(P, f, 'edit');
  if (f.type === op.type && !op.set) return `"${f.name}" is already a ${LABEL[f.type].toLowerCase()}`;
  const fresh = defaultFeature(op.type);
  const next = { ...retypeFields(f, op.type), ...(op.set || {}) };
  const merged = normalizeFeatureFields({ ...fresh, ...f, ...next, type: op.type });
  const oldType = f.type;
  for (const k of Object.keys(f)) if (!['id', 'type', 'name', 'body', 'op', 'suppressed', 'locked', 'pos', 'mirror', 'pat', 'patN', 'patD', 'patN2', 'patD2', 'patAxis', 'patAngle', 'patCenter'].includes(k)) delete f[k];
  Object.assign(f, merged, { type: op.type });
  if (NAMES[oldType].test(f.name || '')) f.name = f.name.replace(NAMES[oldType], LABEL[op.type]);
  return `~ "${f.name}": ${LABEL[oldType]} → ${LABEL[op.type]}`;
}

/** A screw head's recess leaves plastic for the head to bear on: at most half the wall for a flat bottom, all but 0.3 mm of it for a cone. `wall` in mm; nothing known: as deep as asked. */
export const headDepth = (wall, want = 3) => (wall > 0 && Number.isFinite(wall) ? Math.min(want, Math.max(0.3, wall / 2)) : want);
export const headCone = (wall, d, want) => (wall > 0 && Number.isFinite(wall) ? Math.min(want, d + 2 * Math.max(0.1, wall - 0.3)) : want);
