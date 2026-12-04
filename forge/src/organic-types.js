// Feature types of the organic toolkit (skin, ribbon, blend, warp) and their validation. src/model.js adds these to TYPES in one
// delimited block; nothing here imports model.js, so the module can be read on its own. See src/organic.js for the geometry.
import { checkSyntax } from './expr.js';
import { LIMITS } from './organic.js';

const V3 = (a, b, c) => [String(a), String(b), String(c)];
export const SECTION_KEYS = ['t', 'rx', 'ry', 'exp', 'poly', 'sides', 'round', 'cx', 'cy', 'scale', 'rot', 'k', 'amp', 'ph'];
export const PRIM_KINDS = ['sphere', 'capsule', 'rbox'];
export const WARP_MODES = ['twist', 'taper', 'bend', 'wave', 'noise'];

/** A starter ring set: a rounded square at the foot, an ellipse at the top (a plain tower; recipes replace it). */
export const defaultRings = () => ({ rings: [
  { t: 0, rx: 22, ry: 22, exp: 4, poly: 0, sides: 4, round: 0.6, cx: 0, cy: 0, scale: 1, rot: 0, k: 0, amp: 0, ph: 0 },
  { t: 0.5, rx: 20, ry: 18, exp: 3, poly: 0, sides: 4, round: 0.6, cx: 0, cy: 0, scale: 1, rot: 0, k: 0, amp: 0, ph: 0 },
  { t: 1, rx: 16, ry: 12, exp: 2, poly: 0, sides: 4, round: 0.6, cx: 0, cy: 0, scale: 1, rot: 0, k: 0, amp: 0, ph: 0 },
] });
export const defaultPath = () => ({ pts: [[-60, 0, 10], [-20, 14, 24], [20, -14, 24], [60, 0, 10]] });
export const defaultPrims = () => ({ list: [
  { t: 'sphere', mode: 'add', c: [0, 0, 18], r: 18 },
  { t: 'capsule', mode: 'add', a: [-10, 0, 14], b: [34, 8, 10], r: 11 },
  { t: 'sphere', mode: 'add', c: [-26, -6, 12], r: 13 },
] });

export const ORGANIC_TYPES = {
  skin: {
    label: 'Skin', icon: '◍', place: true, noAdd: true, organic: true,
    desc: 'Lofted tower from a stack of rings. Twist, taper and lean follow t. Can be hollow. Mesh kernel.',
    fields: [
      { k: 'height', kind: 'num', def: '120', tip: 'Total height (mm)' },
      { k: 'twist', kind: 'text', def: '90*t', tip: 'Extra turn (degrees) at height t. 90*t is a quarter turn overall' },
      { k: 'taper', kind: 'text', def: '1-0.45*t', tip: 'Size multiplier at t. 1-0.45*t narrows to 55%' },
      { k: 'bulge', kind: 'text', def: '0.08*sin(180*t)', tip: 'Extra size (fraction) at t. 0.08*sin(180*t) swells the middle by 8%' },
      { k: 'leanX', kind: 'text', def: '0', tip: 'Sideways shift (mm) of the rings along x at t. 30*t^2 leans and cantilevers' },
      { k: 'leanY', kind: 'text', def: '0', tip: 'Sideways shift (mm) along y at t' },
      { k: 'lobes', kind: 'num', def: '0', tip: 'Number of ribs around the form (0 = none). They twist with the rings' },
      { k: 'lobeAmp', kind: 'text', def: '0.06', tip: 'Rib depth (fraction of radius) at t. 0.08*sin(180*t) puts the ribs in the middle' },
      { k: 'lobePhase', kind: 'text', def: '0', tip: 'Rib rotation (degrees) at t. 40*t spirals the ribs' },
      { k: 'wall', kind: 'num', def: '0', tip: '0 = solid. Above 0 the skin is hollow with this wall thickness (mm)' },
      { k: 'open', kind: 'enum', opts: ['none', 'top', 'bottom', 'both'], def: 'top', show: (f) => Number(f.wall) !== 0 && String(f.wall) !== '0', tip: 'Which ends of a hollow skin are left open' },
      { k: 'floors', kind: 'num', def: '0', show: (f) => String(f.wall) !== '0', tip: 'Floor plates between the ends of a hollow skin' },
      { k: 'floorT', kind: 'num', def: '1.6', show: (f) => String(f.wall) !== '0', tip: 'Floor plate thickness (mm)' },
      { k: 'sections', kind: 'json', def: defaultRings(), tip: 'Rings: {rings:[{t, rx, ry, exp, poly, sides, round, cx, cy, scale, rot, k, amp, ph}]}' },
    ],
  },
  ribbon: {
    label: 'Ribbon', icon: '〰', place: true, noAdd: true, organic: true,
    desc: 'Swept surface. A profile follows a spline through 3D points, with width, height and twist varying along s. For canopies, bridges and walls. Mesh kernel.',
    fields: [
      { k: 'spline', kind: 'enum', opts: ['catmull', 'bspline'], def: 'catmull', tip: 'catmull passes through every point. bspline only pulls toward them' },
      { k: 'width', kind: 'text', def: '16', tip: 'Profile width (mm) at s along the path. 16+6*sin(360*s) swells rhythmically' },
      { k: 'height', kind: 'text', def: '2.4', tip: 'Profile thickness (mm) at s' },
      { k: 'twist', kind: 'text', def: '0', tip: 'Roll about the path (degrees) at s. 30*sin(180*s) banks into the curve' },
      { k: 'offset', kind: 'text', def: '0', tip: 'Sideways shift of the profile (mm) at s' },
      { k: 'exp', kind: 'num', def: '4', tip: 'Profile shape: 2 ellipse, 4 soft rectangle, 8 near rectangle' },
      { k: 'path', kind: 'json', def: defaultPath(), tip: 'The path: {pts: [[x,y,z], ...]}, 2 to 32 points (mm)' },
    ],
  },
  blend: {
    label: 'Blend', icon: '◉', place: true, noAdd: true, organic: true,
    desc: 'Fluid mass. Spheres, capsules and rounded boxes fuse by smooth union, and some can carve openings. Mesh kernel.',
    fields: [
      { k: 'smooth', kind: 'num', def: '10', tip: 'Smoothing radius of the fusion (mm). 0 = plain union, larger = more liquid' },
      { k: 'res', kind: 'num', def: '0', tip: 'Cells along the longest side (0 = from the Detail setting, at most 72)' },
      { k: 'prims', kind: 'json', def: defaultPrims(), tip: 'Shapes {list:[{t: sphere|capsule|rbox, mode: add|sub, c, r | a, b, r | c, size, r, rotZ}]}' },
    ],
  },
  warp: {
    label: 'Warp', icon: '≋', place: false, noCommon: true, noAdd: true, organic: true,
    desc: 'Deform a body: twist, taper, bend, ripple or seeded noise. It is subdivided first. A deformation that folds it over is refused. Mesh kernel.',
    fields: [
      { k: 'name', kind: 'text', def: '' },
      { k: 'body', kind: 'text', def: 'Body', tip: 'Body to deform ("*" = all bodies)' },
      { k: 'mode', kind: 'enum', opts: WARP_MODES, def: 'wave' },
      { k: 'axis', kind: 'enum', opts: ['x', 'y', 'z'], def: 'z', tip: 'The long axis the deformation runs along' },
      { k: 'amount', kind: 'num', def: '3', tip: 'twist: degrees end to end. taper: size at the far end (0.5 = half). bend: arc degrees. wave and noise: depth in mm' },
      { k: 'wavelength', kind: 'num', def: '30', show: (f) => f.mode === 'wave', tip: 'Distance between ripples along the axis (mm)' },
      { k: 'lobes', kind: 'num', def: '0', show: (f) => f.mode === 'wave', tip: 'Ripples around the circumference (0 = a ring ripple all the way round)' },
      { k: 'phase', kind: 'num', def: '0', show: (f) => f.mode === 'wave', tip: 'Where the first ripple starts (degrees)' },
      { k: 'scale', kind: 'num', def: '25', show: (f) => f.mode === 'noise', tip: 'Size of the noise features (mm)' },
      { k: 'seed', kind: 'num', def: '1', show: (f) => f.mode === 'noise', tip: 'Random seed. The same seed always gives the same surface' },
      { k: 'bendAxis', kind: 'enum', opts: ['x', 'y', 'z'], def: 'x', show: (f) => f.mode === 'bend', tip: 'The body curls toward +this axis' },
      { k: 'refine', kind: 'num', def: '2', tip: 'Longest edge (mm) after subdividing: smaller = smoother and heavier' },
    ],
  },
};
const FN_FIELDS = { skin: ['twist', 'taper', 'bulge', 'leanX', 'leanY', 'lobeAmp', 'lobePhase'], ribbon: ['width', 'height', 'twist', 'offset'] };
export const isOrganic = (type) => !!ORGANIC_TYPES[type];

const isNumV = (v) => typeof v === 'number' && Number.isFinite(v);
function exprOk(v, what) {
  if (isNumV(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') { try { checkSyntax(v); return v; } catch (e) { throw new Error(`${what}: "${v}" is not a valid number or expression`); } }
  throw new Error(`${what} must be a number or an expression`);
}
const rangeNum = (v, lo, hi, what) => { if (!isNumV(v) || v < lo || v > hi) throw new Error(`${what} must be a number from ${lo} to ${hi}`); return v; };
const vec = (v, what) => { if (!Array.isArray(v) || v.length !== 3) throw new Error(`${what} must be [x, y, z]`); return v.map((x, i) => exprOk(x, `${what}[${i}]`)); };

/** Clean and validate one ring. Numbers or expressions for the continuous values; integers for sides and k. */
export function checkRing(r, i = 0) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error(`ring ${i} must be an object`);
  for (const k of Object.keys(r)) if (!SECTION_KEYS.includes(k)) throw new Error(`ring ${i} has no field "${k}" (fields: ${SECTION_KEYS.join(', ')})`);
  const o = {};
  o.t = rangeNum(r.t ?? 0, 0, 1, `ring ${i} t`);
  for (const k of ['rx', 'ry']) o[k] = r[k] === undefined ? 20 : exprOk(r[k], `ring ${i} ${k}`);
  o.exp = rangeNum(r.exp ?? 2, 1, 12, `ring ${i} exp`);
  o.poly = rangeNum(r.poly ?? 0, 0, 1, `ring ${i} poly`);
  o.sides = Math.round(rangeNum(r.sides ?? 4, 3, 12, `ring ${i} sides`));
  o.round = rangeNum(r.round ?? 0.6, 0, 1, `ring ${i} round`);
  for (const [k, d] of [['cx', 0], ['cy', 0], ['scale', 1], ['rot', 0]]) o[k] = r[k] === undefined ? d : exprOk(r[k], `ring ${i} ${k}`);
  o.k = Math.round(rangeNum(r.k ?? 0, 0, 24, `ring ${i} k`));
  o.amp = r.amp === undefined ? 0 : exprOk(r.amp, `ring ${i} amp`);
  o.ph = r.ph === undefined ? 0 : exprOk(r.ph, `ring ${i} ph`);
  return o;
}

/** Validate a feature's organic fields in place of the generic checks (called by model.js after the generic normalisation). Throws plain messages. */
export function validateOrganic(type, f) {
  const T = ORGANIC_TYPES[type]; if (!T) return;
  for (const k of FN_FIELDS[type] || []) {
    if (!(k in f)) continue;
    if (typeof f[k] !== 'string' || f[k].trim() === '') throw new Error(`${type}.${k} must be a number or an expression of ${type === 'skin' ? 't' : 's'}`);
    try { checkSyntax(f[k]); } catch (e) { throw new Error(`${type}.${k}: ${e.message}`); }
  }
  if (type === 'skin') {
    const s = f.sections;
    if (s && 'sections' in f) {
      if (!Array.isArray(s.rings)) throw new Error('skin.sections must be {rings: [...]}');
      if (s.rings.length < 2 || s.rings.length > LIMITS.rings) throw new Error(`a skin needs 2 to ${LIMITS.rings} rings (got ${s.rings.length})`);
      const rings = s.rings.map(checkRing);
      for (let i = 1; i < rings.length; i++) if (!(rings[i].t > rings[i - 1].t + 1e-6)) throw new Error('ring heights t must increase from one ring to the next');
      if (Math.abs(rings[0].t) > 1e-6 || Math.abs(rings[rings.length - 1].t - 1) > 1e-6) throw new Error('the first ring must have t = 0 and the last t = 1');
      f.sections = { rings };
    }
    if ('floors' in f && !(Number(f.floors) >= 0 && Number(f.floors) <= LIMITS.floors || /[A-Za-z]/.test(String(f.floors)))) throw new Error(`floors must be 0 to ${LIMITS.floors}`);
  }
  if (type === 'ribbon' && 'path' in f) {
    const p = f.path;
    if (!p || !Array.isArray(p.pts)) throw new Error('ribbon.path must be {pts: [[x,y,z], ...]}');
    if (p.pts.length < 2 || p.pts.length > LIMITS.pathPts) throw new Error(`a path needs 2 to ${LIMITS.pathPts} points (got ${p.pts.length})`);
    f.path = { pts: p.pts.map((q, i) => vec(q, `path point ${i}`)) };
  }
  if (type === 'blend' && 'prims' in f) {
    const p = f.prims;
    if (!p || !Array.isArray(p.list)) throw new Error('blend.prims must be {list: [...]}');
    if (p.list.length < 1 || p.list.length > LIMITS.prims) throw new Error(`a blend needs 1 to ${LIMITS.prims} primitives (got ${p.list.length})`);
    f.prims = { list: p.list.map((q, i) => checkPrim(q, i)) };
    if (!f.prims.list.some((q) => q.mode !== 'sub')) throw new Error('a blend needs at least one primitive that adds');
  }
}

export function checkPrim(q, i = 0) {
  if (!q || typeof q !== 'object' || !PRIM_KINDS.includes(q.t)) throw new Error(`primitive ${i}: t must be one of ${PRIM_KINDS.join(', ')}`);
  const mode = q.mode === 'sub' ? 'sub' : 'add';
  if (q.mode !== undefined && !['add', 'sub'].includes(q.mode)) throw new Error(`primitive ${i}: mode must be add or sub`);
  if (q.t === 'sphere') return { t: 'sphere', mode, c: vec(q.c, `primitive ${i} c`), r: exprOk(q.r, `primitive ${i} r`) };
  if (q.t === 'capsule') return { t: 'capsule', mode, a: vec(q.a, `primitive ${i} a`), b: vec(q.b, `primitive ${i} b`), r: exprOk(q.r, `primitive ${i} r`) };
  return { t: 'rbox', mode, c: vec(q.c, `primitive ${i} c`), size: vec(q.size, `primitive ${i} size`), r: exprOk(q.r ?? 0, `primitive ${i} r`), rotZ: exprOk(q.rotZ ?? 0, `primitive ${i} rotZ`) };
}
