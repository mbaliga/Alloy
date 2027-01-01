// What the number in each feature field is: a length ('mm'), an angle ('deg') or a plain number (''). Lengths are stored in millimetres and shown and typed in the unit a
// person picked; angles are always degrees; a plain number (a count, a factor, a fraction) is neither. markUnits() writes it on the schema as `unit`, so nothing has to
// guess it from the words of a tip. test_field_units.mjs fails for a field that is not listed here.
const L = (...ks) => ks.map((k) => [k, 'mm']), A = (...ks) => ks.map((k) => [k, 'deg']), N = (...ks) => ks.map((k) => [k, '']), U = (...ls) => Object.fromEntries(ls.flat());
const byMode = (m) => (f) => m[f && f.mode] || '';

const PLACED = U(L('pos'), A('rot'));
const PATTERN = U(N('patN', 'patN2'), L('patD', 'patD2', 'patCenter'), A('patAngle'));
export const FIELD_UNITS = {
  box: U(L('size', 'radius')), cylinder: U(L('d', 'd2', 'h')), sphere: U(L('d')), slot: U(L('length', 'width', 'h')), hole: U(L('d', 'depth', 'cboreD', 'cboreDepth', 'cskD')),
  rect_hole: U(L('w', 'h', 'depth', 'rr'), A('spin')), slot_hole: U(L('length', 'width', 'depth'), A('spin')), standoff: U(L('d', 'h', 'holeD', 'holeDepth')), shell_box: U(L('size', 'wall', 'floor', 'radius')),
  enclosure: U(L('wall', 'clearance', 'textureDepth', 'textureGap'), N('textureDensity', 'textureSeed')), keep_from: U(L('min', 'max')), import: U(N('scale')),
  transform: { ...U(L('offset', 'center', 'refine'), A('angles'), N('factor')), amount: byMode({ twist: 'deg', bend: 'deg' }) }, split: U(L('offset')),
  sketch: U(L('offset', 'w', 'h', 'r', 'cx', 'cy', 'pts'), N('n')), extrude: U(L('dist'), A('taper')), revolve: U(L('axisOffset'), A('angle')), sweep: {}, loft: {}, fillet: U(L('at', 'radius')), hollow: U(L('wall')), offset_body: U(L('distance')), combine: {},
  mirror_body: U(L('offset')), pattern_body: U(N('count', 'count2'), L('step', 'step2', 'center'), A('angle')), align: U(L('gap')),
  // the text fields here are expressions of the height (t) or the place along the path (s): a bare number in one is a length or an angle like any other
  skin: U(L('height', 'leanX', 'leanY', 'wall', 'floorT'), A('twist', 'lobePhase'), N('taper', 'bulge', 'lobes', 'lobeAmp', 'floors')), ribbon: U(L('width', 'height', 'offset'), A('twist'), N('exp')), blend: U(L('smooth'), N('res')),
  warp: { ...U(L('wavelength', 'scale', 'refine'), A('phase'), N('lobes', 'seed')), amount: byMode({ twist: 'deg', bend: 'deg', wave: 'mm', noise: 'mm' }) },
  button_cap: U(L('d', 'clearance', 'gap', 'proud', 'flange', 'flangeT')), light_pipe: U(L('d', 'fit', 'gap', 'collar', 'collarW')), text: U(L('at', 'size', 'stroke', 'depth')),
};
/** The columns of the organic tables: a ring of a skin, a point of a path, a primitive of a blend. */
export const TABLE_UNITS = { ring: U(L('rx', 'ry', 'cx', 'cy'), A('rot', 'ph'), N('t', 'exp', 'poly', 'sides', 'round', 'scale', 'k', 'amp')), path: 'mm', prim: U(L('c', 'a', 'b', 'r', 'size'), A('rotZ')) };
const numeric = (fd) => ['num', 'vec3', 'pts'].includes(fd.kind);

/** Writes `unit` on the fields of the built-in types and on the shared placement and pattern fields. */
export function markUnits(types, shared = []) {
  for (const [t, T] of Object.entries(types)) for (const fd of T.fields) { const u = (FIELD_UNITS[t] || {})[fd.k]; if (u !== undefined) fd.unit = u; }
  for (const fd of shared) { const u = PLACED[fd.k] ?? PATTERN[fd.k]; if (u !== undefined) fd.unit = u; }
}
/** The unit of a field of a package's own type: its tip says "(mm)" or "degrees" (docs of the extension API); a placement vector is always mm. */
export const unitFromTip = (fd) => (!numeric(fd) ? '' : /\bdegrees?\b|°/i.test(fd.tip || '') ? 'deg' : /\bmm\b/.test(fd.tip || '') || fd.k === 'pos' ? 'mm' : '');
/** 'mm' | 'deg' | '' of a field, for the feature it is on (a transform's amount is degrees when it twists). */
export const unitOf = (fd, f) => (!fd ? '' : typeof fd.unit === 'function' ? fd.unit(f) : fd.unit !== undefined ? fd.unit : '');

/**
 * The unit of a parameter, from where it is used: 'mm' when it is a term of a length field (alone, or times a number, or in a sum), '' when it is used as anything else too or
 * not at all. Other parameters are followed: `outL = inL + 2*wall` makes inL and wall lengths when outL is one.
 */
export function paramUnitIn(P, name, fieldsFor) {
  const exprs = [], val = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(val) : []);
  for (const f of (P && P.features) || []) for (const fd of fieldsFor(f.type)) if (fd.k in f && (numeric(fd) || fd.unit)) { const u = unitOf(fd, f); if (fd.kind === 'pts') for (const p of f[fd.k] || []) p.forEach((e, i) => exprs.push([e, i < 2 ? u : ''])); else for (const e of val(f[fd.k])) exprs.push([e, u]); }
  const seen = new Map(), unit = (n) => {
    if (seen.has(n)) return seen.get(n); seen.set(n, '');
    const got = new Set(); for (const [e, u] of exprs) if (isTerm(e, n)) got.add(u);
    for (const p of (P && P.params) || []) if (p.name !== n && isTerm(p.expr, n)) { const u = unit(p.name); if (u) got.add(u); }
    const u = got.size === 1 ? [...got][0] : ''; seen.set(n, u); return u;
  };
  return unit(name);
}
/** Is `name` a term of this expression by itself (times or over plain numbers at most), not a factor of another name or the argument of sin() and the like? */
export function isTerm(expr, name) {
  const e = String(expr), re = new RegExp(`(^|[^\\w.])${name}(?![\\w])`, 'g'), num = '(?:\\d+\\.?\\d*|\\.\\d+)', times = new RegExp(`(?:${num}\\s*\\*\\s*)+$`), over = new RegExp(`^(?:\\s*[*/]\\s*${num})+`);
  const sum = (a, b) => { // e[a..b) stands alone in a sum, and so does every bracket round it
    const head = e.slice(0, a).replace(times, '').trimEnd(), tail = e.slice(b).replace(over, '').trimStart();
    if (!(head === '' || /[+\-,(]$/.test(head)) || !(tail === '' || /^[+\-,)]/.test(tail))) return false;
    let d = 0, o = a - 1; for (; o >= 0; o--) { if (e[o] === ')') d++; else if (e[o] === '(' && d-- === 0) break; } if (o < 0) return true;
    d = 0; let c = b; for (; c < e.length; c++) { if (e[c] === '(') d++; else if (e[c] === ')' && d-- === 0) break; }
    const fn = (/[A-Za-z_]\w*$/.exec(e.slice(0, o)) || [''])[0];
    return (!fn || /^(?:min|max|abs|round|floor|ceil|hypot)$/.test(fn)) && sum(o - fn.length, c + 1);
  };
  for (let m; (m = re.exec(e));) { const i = m.index + m[1].length; if (sum(i, i + name.length)) return true; }
  return false;
}
