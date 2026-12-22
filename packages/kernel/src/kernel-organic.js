// Manifold hook for the organic feature types: turns a skin / ribbon / blend feature into a solid, and applies a warp to a body.
// The pure geometry lives in src/organic.js; this file evaluates the feature's expressions, builds the mesh, checks it and wraps it.
import { makeScope } from '../../core/src/expr.js';
import { isOrganic } from '../../core/src/organic-types.js';
import { LIMITS, skinResolution, skinGrid, ribbonGrid, gridToMesh, offsetGrid, isWatertight, blendSdf, blendBounds, warpFn, signedVolume } from '../../core/src/organic.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export { isOrganic };

/** A function of one variable (`t` or `s`) from an expression string; constants are folded. Params stay available. */
function fnOf(params, expr, v) {
  const src = String(expr ?? '0');
  const base = (params || []).filter((p) => p.name !== v);
  if (/^\s*-?\d+(\.\d+)?\s*$/.test(src)) { const c = parseFloat(src); return () => c; }
  const cache = new Map();
  return (x) => {
    const key = Math.round(x * 1e9);
    if (cache.has(key)) return cache.get(key);
    const y = makeScope([...base, { name: v, expr: String(x) }]).ev(src);
    cache.set(key, y); return y;
  };
}

function toManifold(wasm, pos, idx, what) {
  if (idx.length / 3 > LIMITS.tris) throw new Error(`${what} is too fine (${Math.round(idx.length / 3)} triangles): lower the Detail setting`);
  const mesh = new wasm.Mesh({ numProp: 3, vertProperties: pos, triVerts: idx });
  const m = new wasm.Manifold(mesh);
  if (m.status() !== 'NoError') { const st = m.status(); m.delete(); throw new Error(`${what} is not a valid solid (${st}): the form folds over itself. Make the twist, lean or size changes gentler`); }
  return m;
}

/** Numeric rings from the feature's `sections` (expressions evaluated). */
function evalRings(f, num) {
  return f.sections.rings.map((r) => {
    const o = { ...r };
    for (const k of ['rx', 'ry', 'cx', 'cy', 'scale', 'rot', 'amp', 'ph']) o[k] = num(r[k]);
    if (!(o.rx > 0.05 && o.ry > 0.05)) throw new Error('every ring needs rx and ry above 0.05 mm');
    if (!(o.scale > 0)) throw new Error('every ring needs scale above 0');
    return o;
  });
}

export function skinSpec(f, ctx) {
  const { num, params } = ctx;
  const height = num(f.height);
  if (!(height > 0.1 && height <= LIMITS.height)) throw new Error(`skin height must be between 0.1 and ${LIMITS.height} mm`);
  return {
    height, rings: evalRings(f, num), lobes: Math.round(num(f.lobes || '0')),
    fn: { twist: fnOf(params, f.twist, 't'), scale: fnOf(params, f.taper, 't'), bulge: fnOf(params, f.bulge, 't'), leanX: fnOf(params, f.leanX, 't'), leanY: fnOf(params, f.leanY, 't'), lobeAmp: fnOf(params, f.lobeAmp, 't'), lobePhase: fnOf(params, f.lobePhase, 't') },
  };
}
export function ribbonSpec(f, ctx) {
  const { num, params } = ctx;
  const pts = f.path.pts.map((p) => p.map(num));
  return { pts, kind: f.spline === 'bspline' ? 'bspline' : 'catmull', exp: num(f.exp || '4'), fn: { width: fnOf(params, f.width, 's'), height: fnOf(params, f.height, 's'), twist: fnOf(params, f.twist, 's'), offset: fnOf(params, f.offset, 's') } };
}
export function blendSpec(f, ctx) {
  const { num } = ctx;
  const prims = f.prims.list.map((p) => {
    const q = { t: p.t, mode: p.mode };
    if (p.t === 'sphere') { q.c = p.c.map(num); q.r = num(p.r); }
    else if (p.t === 'capsule') { q.a = p.a.map(num); q.b = p.b.map(num); q.r = num(p.r); }
    else { q.c = p.c.map(num); q.size = p.size.map(num); q.r = num(p.r); q.rotZ = num(p.rotZ); }
    if (!(q.r >= 0) || (q.t !== 'rbox' && q.r <= 0)) throw new Error('every primitive needs a radius above 0');
    if (q.size && q.size.some((v) => !(v > 0))) throw new Error('every box size must be above 0');
    return q;
  });
  return { prims, smooth: Math.max(0, num(f.smooth)), res: Math.round(num(f.res || '0')) };
}

/** Skin grid -> Manifold (solid, or hollow with floors). */
function buildSkin(f, ctx) {
  const { wasm, A, num } = ctx;
  const spec = skinSpec(f, ctx);
  const { N, M } = skinResolution(ctx.detail, spec.rings.length);
  if (N * M * 2 > LIMITS.tris) throw new Error('skin is too fine: lower the Detail setting');
  const g = skinGrid(spec, N, M);
  const { pos, idx } = gridToMesh(g);
  let m = A(toManifold(wasm, pos, idx, 'skin'));
  const solid = m;
  const w = num(f.wall || '0');
  if (w > 0) {
    if (w < 0.4) throw new Error('wall must be at least 0.4 mm (or 0 for a solid)');
    if (w * 2 >= spec.height) throw new Error('wall is too thick for this height');
    const eg = skinGrid(spec, N, M, w + 2, w + 2);
    const inner = offsetGrid(eg, w);
    const im = gridToMesh(inner);
    let I = A(toManifold(wasm, im.pos, im.idx, 'the inside of the skin'));
    const open = f.open || 'none';
    const zlo = open === 'bottom' || open === 'both' ? -1 : w, zhi = open === 'top' || open === 'both' ? spec.height + 1 : spec.height - w;
    const big = 4000;
    const slab = A(wasm.Manifold.cube([big, big, zhi - zlo]).translate([-big / 2, -big / 2, zlo]));
    I = A(I.intersect(slab));
    if (I.isEmpty()) throw new Error('wall is too thick for this shape');
    const Ii = A(I.intersect(A(wasm.Manifold.cube([big, big, spec.height]).translate([-big / 2, -big / 2, 0]))));
    const outside = A(Ii.subtract(m));
    if (outside.volume() > 0.002 * m.volume() + 1) throw new Error('wall is too thick for this shape: the inside folds out through the surface. Lower wall or ease the taper');
    m = A(m.subtract(I));
    const nf = Math.round(num(f.floors || '0')), ft = num(f.floorT || '1.6');
    if (nf > LIMITS.floors) throw new Error(`at most ${LIMITS.floors} floors`);
    if (nf > 0) {
      if (ft <= 0) throw new Error('floorT must be above 0');
      const plates = [];
      for (let k = 1; k <= nf; k++) {
        const z0 = (spec.height * k) / (nf + 1) - ft / 2;
        const sl = A(wasm.Manifold.cube([big, big, ft]).translate([-big / 2, -big / 2, z0]));
        plates.push(A(solid.intersect(sl)));
      }
      m = A(wasm.Manifold.union([m, ...plates]));
    }
  }
  return m;
}

function buildRibbon(f, ctx) {
  const { wasm, A } = ctx;
  const spec = ribbonSpec(f, ctx);
  const d = clamp(Math.round(ctx.detail || 48), 8, 160);
  const N = clamp(Math.round(d * 0.75 / 4) * 4, 24, 96), M = clamp(Math.round(d * 2.5 + spec.pts.length * 4), 40, LIMITS.samplesAlong);
  const r = ribbonGrid(spec, N, M);
  if (r.fold > 0.92) throw new Error(`the path bends too tightly for this width (${Math.round(r.minRadius)} mm bend at ${Math.round(r.foldAt * 100)}%). Space the points out`);
  const { pos, idx } = gridToMesh(r.grid);
  return A(toManifold(wasm, pos, idx, 'ribbon'));
}

/** Pull each vertex toward the neighbours' mean then back onto the zero set of the SDF: smooth, and still on the surface. */
function relax(mesh, sdf, iters, h) {
  const { pos, idx } = mesh, n = pos.length / 3;
  const nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { nb[idx[t + k]].add(idx[t + (k + 1) % 3]); nb[idx[t + k]].add(idx[t + (k + 2) % 3]); }
  const p = Float64Array.from(pos), q = new Float64Array(p.length);
  const e = h * 0.25;
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0, z = 0, c = 0; for (const j of nb[i]) { x += p[j * 3]; y += p[j * 3 + 1]; z += p[j * 3 + 2]; c++; }
      q[i * 3] = p[i * 3] * 0.4 + 0.6 * x / c; q[i * 3 + 1] = p[i * 3 + 1] * 0.4 + 0.6 * y / c; q[i * 3 + 2] = p[i * 3 + 2] * 0.4 + 0.6 * z / c;
    }
    for (let i = 0; i < n; i++) { // project back: two Newton steps along the field gradient
      let x = q[i * 3], y = q[i * 3 + 1], z = q[i * 3 + 2];
      for (let s = 0; s < 2; s++) {
        const d = sdf(x, y, z);
        const gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e);
        const gl = Math.hypot(gx, gy, gz) / (2 * e) || 1, g2 = gl * gl * 2 * e;
        x -= d * gx / g2 * 1; y -= d * gy / g2 * 1; z -= d * gz / g2 * 1;
      }
      p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    }
  }
  return { pos: Float32Array.from(p), idx };
}

function buildBlend(f, ctx) {
  const { wasm, A } = ctx;
  const spec = blendSpec(f, ctx);
  const sdf = blendSdf(spec.prims, spec.smooth);
  const b = blendBounds(spec.prims, spec.smooth);
  const size = [0, 1, 2].map((i) => b.max[i] - b.min[i]), longest = Math.max(...size);
  const res = spec.res > 0 ? clamp(spec.res, 12, LIMITS.blendRes) : clamp(Math.round((ctx.detail || 48) * 1.1), 24, LIMITS.blendRes);
  const edge = longest / res;
  const evals = (size[0] / edge) * (size[1] / edge) * (size[2] / edge) * 2;
  if (evals > LIMITS.blendEvals) throw new Error('blend is too large or too fine: lower res or the Detail setting');
  const m0 = A(wasm.Manifold.levelSet((p) => -sdf(p[0], p[1], p[2]), b, edge));
  if (m0.isEmpty()) throw new Error('blend produced no surface: check the primitive sizes and positions');
  const raw = m0.getMesh();
  const pos0 = new Float32Array(raw.vertProperties.length / raw.numProp * 3);
  for (let i = 0, n = pos0.length / 3; i < n; i++) for (let k = 0; k < 3; k++) pos0[i * 3 + k] = raw.vertProperties[i * raw.numProp + k];
  const sm = relax({ pos: pos0, idx: new Uint32Array(raw.triVerts) }, (x, y, z) => sdf(x, y, z), 3, edge);
  try { return A(toManifold(wasm, sm.pos, sm.idx, 'blend')); } catch (_) { return m0; }
}

/** Build the solid of a skin / ribbon / blend feature in its own frame (placement is applied by the kernel). ctx: { wasm, A, num, params, detail }. */
export function organicSolid(f, ctx) {
  if (f.type === 'skin') return buildSkin(f, ctx);
  if (f.type === 'ribbon') return buildRibbon(f, ctx);
  if (f.type === 'blend') return buildBlend(f, ctx);
  return null;
}

/** A warp step: deform every target body. Returns the new Manifold, or throws a plain message. */
export function organicWarp(src, f, ctx) {
  const { A, num } = ctx;
  const AX = { x: 0, y: 1, z: 2 };
  const a = AX[f.axis], bb = src.boundingBox();
  const lo = bb.min[a], hi = bb.max[a];
  if (hi - lo <= 1e-6) throw new Error('the body has no extent along ' + f.axis);
  const c = [0, 1, 2].map((i) => (bb.min[i] + bb.max[i]) / 2);
  let r = Math.max(0.3, num(f.refine || '2'));
  const sz = Math.max(...[0, 1, 2].map((i) => bb.max[i] - bb.min[i]));
  if (f.mode === 'wave') r = Math.min(r, Math.max(0.3, num(f.wavelength) / 6));
  if (f.mode === 'noise') r = Math.min(r, Math.max(0.3, num(f.scale) / 3));
  const dx = [0, 1, 2].map((i) => bb.max[i] - bb.min[i]), area = 1.6 * (dx[0] * dx[1] + dx[1] * dx[2] + dx[0] * dx[2]);
  const est = Math.max(src.numTri(), 2.3 * area / (r * r)); // triangles after splitting every edge longer than r (a surface of about this area)
  if (est > LIMITS.warpTris) throw new Error('refine is too fine for this body: raise it (or the body is very large)');
  const amount = num(f.amount);
  const p = { mode: f.mode, axis: a, amount, wavelength: f.wavelength ? num(f.wavelength) : 30, lobes: Math.round(num(f.lobes || '0')), phase: num(f.phase || '0'), scale: f.scale ? num(f.scale) : 25, seed: Math.round(num(f.seed || '1')), bendAxis: AX[f.bendAxis || 'x'], lo, hi, c };
  if (f.mode === 'taper' && !(amount > 0)) throw new Error('taper amount must be above 0');
  if (f.mode === 'bend' && p.bendAxis === a) throw new Error('bendAxis must differ from axis');
  if (f.mode === 'wave' && !(p.wavelength > 0.5)) throw new Error('wavelength must be above 0.5 mm');
  const v0 = src.volume();
  const fine = A(src.refineToLength(r));
  const out = A(fine.warp(warpFn(p)));
  if (out.status() !== 'NoError' || out.isEmpty()) throw new Error('that deformation breaks the body: lower the amount');
  const v1 = out.volume();
  if (!(v1 > 0.2 * v0)) throw new Error('that deformation folds the body over: lower the amount');
  if (f.mode === 'wave' || f.mode === 'noise') {
    const minThick = Math.min(sz / 2, 1e9);
    if (Math.abs(amount) > minThick) throw new Error('the ripple is deeper than the body: lower the amount');
  }
  return out;
}

export const _test = { fnOf, relax, signedVolume, isWatertight };
