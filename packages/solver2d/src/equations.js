// Residual functions with hand-written gradients. Every residual is in millimetres.
//
// An equation reads its coordinates from slots: e.xs[i], e.ys[i] for its i-th point slot and
// e.rs[j] for its j-th circle-radius slot. It returns the residual and adds its gradient into
// e.gp[2i], e.gp[2i + 1] and e.gc[j], which the caller zeroes first. Only arithmetic and square
// roots of the unknowns are used; the sine and cosine of a given angle are constants.

export class Equation {
  constructor(kind, cIndex, id, refs) {
    this.kind = kind; // constraint type, or 'arc' for the built-in equal-radii rule
    this.cIndex = cIndex; // index in sketch.constraints, -1 for a built-in rule
    this.id = id; // constraint id, or null for a built-in rule
    this.refs = refs; // ids touched, for reports
    this.pts = []; // point indices, one per slot
    this.circs = []; // circle indices, one per slot
    this.lines = []; // [entityId, aSlot, bSlot]: must not have zero length
    this.rounds = []; // [entityId, radiusTerm]: must not have zero radius
    this.zeroValue = null; // entity id to report when the value makes the equation degenerate
    this.value = 0;
    this.fn = null;
  }
  pt(p) { this.pts.push(p); return this.pts.length - 1; }
  circ(c) { this.circs.push(c); return this.circs.length - 1; }
  finish() {
    this.xs = new Float64Array(this.pts.length);
    this.ys = new Float64Array(this.pts.length);
    this.rs = new Float64Array(this.circs.length);
    this.gp = new Float64Array(2 * this.pts.length);
    this.gc = new Float64Array(this.circs.length);
    return this;
  }
}

// ---- building blocks ---------------------------------------------------------------

// A radius term: a circle's own radius unknown, or an arc's |p1 - c|.
export function radiusTerm(e, ent, circleIndex, pointIndex) {
  if (ent.type === 'circle') return { circle: true, slot: e.circ(circleIndex) };
  return { circle: false, cs: e.pt(pointIndex(ent.c)), ps: e.pt(pointIndex(ent.p1)) };
}

export function radVal(e, R) {
  if (R.circle) return e.rs[R.slot];
  return Math.hypot(e.xs[R.ps] - e.xs[R.cs], e.ys[R.ps] - e.ys[R.cs]);
}

function radGrad(e, R, k) {
  if (R.circle) { e.gc[R.slot] += k; return; }
  distGrad(e, R.cs, R.ps, k);
}

// |b - a| and k times its gradient. A zero distance uses the x axis as its direction.
function distGrad(e, a, b, k) {
  const dx = e.xs[b] - e.xs[a];
  const dy = e.ys[b] - e.ys[a];
  const L = Math.hypot(dx, dy);
  let ux = 1;
  let uy = 0;
  if (L > 0) { ux = dx / L; uy = dy / L; }
  e.gp[2 * b] += k * ux; e.gp[2 * b + 1] += k * uy;
  e.gp[2 * a] -= k * ux; e.gp[2 * a + 1] -= k * uy;
  return L;
}

// Signed distance from point q to the line a->b (positive on the left), plus k times its gradient.
function sdistGrad(e, q, a, b, k, minLen) {
  const ax = e.xs[a]; const ay = e.ys[a];
  const dx = e.xs[b] - ax; const dy = e.ys[b] - ay;
  const qx = e.xs[q] - ax; const qy = e.ys[q] - ay;
  const L = Math.max(Math.hypot(dx, dy), minLen);
  const cr = dx * qy - dy * qx;
  const h = cr / L;
  // d cr: q (-dy, dx); a (by - qy, qx - bx) in absolute terms; b (qy - ay, -(qx - ax))
  const L2 = L * L;
  const kk = k / L;
  const gax = (dy - qy) * kk + (h * dx / L2) * k;
  const gay = (qx - dx) * kk + (h * dy / L2) * k;
  const gbx = qy * kk - (h * dx / L2) * k;
  const gby = -qx * kk - (h * dy / L2) * k;
  e.gp[2 * q] += -dy * kk; e.gp[2 * q + 1] += dx * kk;
  e.gp[2 * a] += gax; e.gp[2 * a + 1] += gay;
  e.gp[2 * b] += gbx; e.gp[2 * b + 1] += gby;
  return h;
}

// Two directions d1 = b1 - a1 and d2 = b2 - a2, normalised product f(d1, d2) / (L1 L2), with
// df/dd1 = (u1x, u1y) and df/dd2 = (u2x, u2y). Adds k times the gradient; returns the value.
function dirGrad(e, l1, l2, f, u1x, u1y, u2x, u2y, d, k) {
  const { d1x, d1y, d2x, d2y, L1, L2 } = d;
  const P = L1 * L2;
  const v = f / P;
  const g1x = (u1x / P - v * d1x / (L1 * L1)) * k;
  const g1y = (u1y / P - v * d1y / (L1 * L1)) * k;
  const g2x = (u2x / P - v * d2x / (L2 * L2)) * k;
  const g2y = (u2y / P - v * d2y / (L2 * L2)) * k;
  e.gp[2 * l1[1]] += g1x; e.gp[2 * l1[1] + 1] += g1y;
  e.gp[2 * l1[0]] -= g1x; e.gp[2 * l1[0] + 1] -= g1y;
  e.gp[2 * l2[1]] += g2x; e.gp[2 * l2[1] + 1] += g2y;
  e.gp[2 * l2[0]] -= g2x; e.gp[2 * l2[0] + 1] -= g2y;
  return v;
}

function dirs(e, l1, l2, minLen) {
  const d1x = e.xs[l1[1]] - e.xs[l1[0]]; const d1y = e.ys[l1[1]] - e.ys[l1[0]];
  const d2x = e.xs[l2[1]] - e.xs[l2[0]]; const d2y = e.ys[l2[1]] - e.ys[l2[0]];
  return {
    d1x, d1y, d2x, d2y,
    L1: Math.max(Math.hypot(d1x, d1y), minLen),
    L2: Math.max(Math.hypot(d2x, d2y), minLen),
  };
}

// cos and sin of an angle in degrees, exact at multiples of 90.
export function cosSin(deg) {
  const q = deg / 90;
  if (Number.isInteger(q)) {
    const m = ((q % 4) + 4) % 4;
    return [[1, 0], [0, 1], [-1, 0], [0, -1]][m];
  }
  const t = (deg * Math.PI) / 180;
  return [Math.cos(t), Math.sin(t)];
}

// ---- residuals ----------------------------------------------------------------------
// Each maker sets e.fn(e, ctx) where ctx = { S, minLen }.

export function makeDistancePP(e, a, b) {
  e.fn = (q) => distGrad(q, a, b, 1) - q.value;
}

export function makeAxisDistance(e, a, b, axis, sign) {
  const o = axis === 'x' ? 0 : 1;
  e.fn = (q) => {
    q.gp[2 * b + o] += sign; q.gp[2 * a + o] -= sign;
    const d = axis === 'x' ? q.xs[b] - q.xs[a] : q.ys[b] - q.ys[a];
    return sign * d - q.value;
  };
}

// Point to line: signed distance minus sign * value (value 0: the point lies on the line).
export function makePointLine(e, p, a, b, sign) {
  e.fn = (q, ctx) => sdistGrad(q, p, a, b, 1, ctx.minLen) - sign * q.value;
}

// Point on a circle or on an arc's circle.
export function makePointRound(e, p, c, R) {
  e.fn = (q) => {
    const d = distGrad(q, c, p, 1);
    radGrad(q, R, -1);
    return d - radVal(q, R);
  };
}

export function makeHV(e, a, b, horizontal) {
  const o = horizontal ? 1 : 0;
  e.fn = (q) => {
    q.gp[2 * b + o] += 1; q.gp[2 * a + o] -= 1;
    return horizontal ? q.ys[b] - q.ys[a] : q.xs[b] - q.xs[a];
  };
}

export function makeParallel(e, l1, l2) {
  e.fn = (q, ctx) => {
    const d = dirs(q, l1, l2, ctx.minLen);
    const cr = d.d1x * d.d2y - d.d1y * d.d2x;
    return ctx.S * dirGrad(q, l1, l2, cr, d.d2y, -d.d2x, -d.d1y, d.d1x, d, ctx.S);
  };
}

export function makePerpendicular(e, l1, l2) {
  e.fn = (q, ctx) => {
    const d = dirs(q, l1, l2, ctx.minLen);
    const dt = d.d1x * d.d2x + d.d1y * d.d2y;
    return ctx.S * dirGrad(q, l1, l2, dt, d.d2x, d.d2y, d.d1x, d.d1y, d, ctx.S);
  };
}

// Signed angle from l1 to l2, counter-clockwise. With delta the error angle, the residual is
// S * g(delta), g = sin(delta) while cos(delta) >= 0 and 2 - sin or -2 - sin beyond that: g rises
// monotonically over (-180, 180), so the solve cannot settle on the reversed direction.
export function makeAngle(e, l1, l2) {
  e.fn = (q, ctx) => {
    const [c, s] = q.cs;
    const d = dirs(q, l1, l2, ctx.minLen);
    const ex = c * d.d1x - s * d.d1y;
    const ey = s * d.d1x + c * d.d1y;
    const P = d.L1 * d.L2;
    const cosd = (ex * d.d2x + ey * d.d2y) / P;
    const m = cosd >= 0 ? 1 : -1;
    const cr = ex * d.d2y - ey * d.d2x;
    const sn = dirGrad(q, l1, l2, cr, c * d.d2y - s * d.d2x, -s * d.d2y - c * d.d2x, -ey, ex, d, ctx.S * m);
    let g = sn;
    if (cosd < 0) g = sn >= 0 ? 2 - sn : -2 - sn;
    return ctx.S * g;
  };
}

export function makeEqualLines(e, l1, l2) {
  e.fn = (q) => distGrad(q, l1[0], l1[1], 1) - distGrad(q, l2[0], l2[1], -1) * 1;
}

export function makeEqualRadii(e, R1, R2) {
  e.fn = (q) => {
    radGrad(q, R1, 1);
    radGrad(q, R2, -1);
    return radVal(q, R1) - radVal(q, R2);
  };
}

export function makeRadius(e, R, half) {
  e.fn = (q) => {
    radGrad(q, R, 1);
    return radVal(q, R) - (half ? q.value / 2 : q.value);
  };
}

// Line tangent to a circle or arc: the centre's signed distance from the line is sign * radius.
export function makeTangentLine(e, c, a, b, R, sign) {
  e.fn = (q, ctx) => {
    const h = sdistGrad(q, c, a, b, 1, ctx.minLen);
    radGrad(q, R, -sign);
    return h - sign * radVal(q, R);
  };
}

// Two circles or arcs: sign 1 outside (d = r1 + r2), sign -1 inside (d = |r1 - r2|).
export function makeTangentRounds(e, c1, c2, R1, R2, sign) {
  e.fn = (q) => {
    const d = distGrad(q, c1, c2, 1);
    const r1 = radVal(q, R1);
    const r2 = radVal(q, R2);
    if (sign > 0) {
      radGrad(q, R1, -1); radGrad(q, R2, -1);
      return d - (r1 + r2);
    }
    const s = r1 - r2 >= 0 ? 1 : -1;
    radGrad(q, R1, -s); radGrad(q, R2, s);
    return d - s * (r1 - r2);
  };
}

// Built-in rule of an arc: both ends at the same radius.
export function makeArcRule(e, c, p1, p2) {
  e.fn = (q) => distGrad(q, c, p2, 1) - distGrad(q, c, p1, -1);
}
