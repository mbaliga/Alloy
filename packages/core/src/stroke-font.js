// A single-stroke font for engraved and embossed labels (E7). Hand-drawn for Forge on a 4 x 6 grid (x right, y up, the baseline at 0):
// each glyph is a list of polylines that a round-ended stroke of a set width follows. No font file and no dependency: a label is a handful
// of straight strokes, which prints cleanly at 3 to 10 mm and is exact B-rep (each stroke is a prism). Capitals, digits and a few marks;
// lower case is drawn as capitals.
const O = [[1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1], [3, 0], [1, 0]];
const P_ = [[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]];
export const GLYPHS = {
  A: [[[0, 0], [0, 4], [2, 6], [4, 4], [4, 0]], [[0, 3], [4, 3]]],
  B: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]], [[3, 3], [4, 2], [4, 1], [3, 0], [0, 0]]],
  C: [[[4, 6], [1, 6], [0, 5], [0, 1], [1, 0], [4, 0]]],
  D: [[[0, 0], [0, 6], [2, 6], [4, 4], [4, 2], [2, 0], [0, 0]]],
  E: [[[4, 6], [0, 6], [0, 0], [4, 0]], [[0, 3], [3, 3]]],
  F: [[[4, 6], [0, 6], [0, 0]], [[0, 3], [3, 3]]],
  G: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 3], [2, 3]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[1, 6], [3, 6]], [[2, 6], [2, 0]], [[1, 0], [3, 0]]],
  J: [[[4, 6], [4, 1], [3, 0], [1, 0], [0, 1]]],
  K: [[[0, 0], [0, 6]], [[4, 6], [0, 2]], [[1, 3], [4, 0]]],
  L: [[[0, 6], [0, 0], [4, 0]]],
  M: [[[0, 0], [0, 6], [2, 3], [4, 6], [4, 0]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
  O: [O],
  P: [P_],
  Q: [O, [[2, 2], [4, 0]]],
  R: [P_, [[2, 3], [4, 0]]],
  S: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
  T: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]],
  U: [[[0, 6], [0, 1], [1, 0], [3, 0], [4, 1], [4, 6]]],
  V: [[[0, 6], [2, 0], [4, 6]]],
  W: [[[0, 6], [1, 0], [2, 3], [3, 0], [4, 6]]],
  X: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]],
  Y: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]],
  Z: [[[0, 6], [4, 6], [0, 0], [4, 0]]],
  0: [O, [[1, 1], [3, 5]]],
  1: [[[1, 5], [2, 6], [2, 0]], [[1, 0], [3, 0]]],
  2: [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [0, 0], [4, 0]]],
  3: [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]], [[1, 3], [3, 3]]],
  4: [[[3, 0], [3, 6], [0, 2], [4, 2]]],
  5: [[[4, 6], [0, 6], [0, 3], [3, 3], [4, 2], [4, 1], [3, 0], [0, 0]]],
  6: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]]],
  7: [[[0, 6], [4, 6], [1, 0]]],
  8: [[[1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3]]],
  9: [[[4, 3], [1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1], [3, 0], [1, 0], [0, 1]]],
  '-': [[[1, 3], [3, 3]]],
  '+': [[[0, 3], [4, 3]], [[2, 1], [2, 5]]],
  '.': [[[1.6, 0.4], [2.4, 0.4]]],
  '/': [[[0, 0], [4, 6]]],
  ':': [[[1.6, 1.2], [2.4, 1.2]], [[1.6, 4.8], [2.4, 4.8]]],
  '_': [[[0, 0], [4, 0]]],
  "'": [[[2, 6], [2, 4.4]]],
  ' ': [],
};
export const GRID_H = 6, GRID_W = 4, ADVANCE = 5.5; // a glyph is 4 x 6 units; the next starts 5.5 units on
export const TEXT_MAX = 24;

/** The characters a label may hold, as a readable list. */
export const CHARSET = 'A to Z, 0 to 9, space and - + . / : _ \'';

/** Check a label: returns the upper-cased text, or throws naming the first character the font does not have. */
export function cleanText(s) {
  const t = String(s ?? '').replace(/[‘’ʼ]/g, "'").toUpperCase();
  if (!t.trim()) throw new Error('the text is empty');
  if (t.length > TEXT_MAX) throw new Error(`a label holds ${TEXT_MAX} characters at most`);
  for (const ch of t) if (!(ch in GLYPHS)) throw new Error(`"${ch}" is not in the label font (it has ${CHARSET})`);
  return t;
}

/** Width and height (mm) of a label of cap height `size` with strokes `stroke` wide (the stroke's ends included). */
export function textExtent(text, size, stroke) {
  const s = size / GRID_H, n = String(text).length;
  return { w: ((n - 1) * ADVANCE + GRID_W) * s + stroke, h: size + stroke };
}

/**
 * The strokes of a label as segments [[u0, v0], [u1, v1]] in mm, centred on (0, 0): u reads left to right, v is up. The cap height is `size`
 * (the stroke's ends add half the stroke width round the outside). Zero-length segments are dropped.
 */
export function textSegments(text, size) {
  const t = cleanText(text), s = size / GRID_H, n = t.length;
  const W = ((n - 1) * ADVANCE + GRID_W) * s, out = [];
  [...t].forEach((ch, i) => {
    for (const line of GLYPHS[ch]) for (let j = 0; j + 1 < line.length; j++) {
      const a = line[j], b = line[j + 1];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      const map = (p) => [(i * ADVANCE + p[0]) * s - W / 2, p[1] * s - size / 2];
      out.push([map(a), map(b)]);
    }
  });
  return out;
}

/** One stroke as a closed quadrilateral (square ends, each reaching w/2 past its point) in the (u, v) plane. */
export function strokeQuad([[u0, v0], [u1, v1]], w) {
  const L = Math.hypot(u1 - u0, v1 - v0), du = (u1 - u0) / L, dv = (v1 - v0) / L, h = w / 2;
  const a = [u0 - du * h, v0 - dv * h], b = [u1 + du * h, v1 + dv * h], nu = -dv * h, nv = du * h;
  return [[a[0] + nu, a[1] + nv], [b[0] + nu, b[1] + nv], [b[0] - nu, b[1] - nv], [a[0] - nu, a[1] - nv]];
}

/** Text axes on a face, as seen from outside: u reads left to right, v is up. Turn rotates the label anticlockwise. */
export const FACE_AXES = {
  '+y': { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, '-y': { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  '+z': { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, '-z': { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  '+x': { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, '-x': { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
};
export function textAxes(face, turn = 0) {
  const A = FACE_AXES[face], t = ((+turn % 360) + 360) % 360 * Math.PI / 180, c = Math.round(Math.cos(t)), s = Math.round(Math.sin(t));
  return { n: A.n, u: A.u.map((x, i) => c * x + s * A.v[i]), v: A.v.map((x, i) => -s * A.u[i] + c * x) };
}
