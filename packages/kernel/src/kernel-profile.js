// F8 modelling tools on the Manifold mesh kernel: sketch ghosts, extrude (with taper), revolve, sweep, loft and the shared body ops.
// Called from kernel.js through two one-line hooks. Fillet, chamfer, hollow and offset need the B-rep kernel and are refused here.
import { ShapeUtils, Vector2 } from 'three';
import { PROFILE_SOLIDS, BODY_OPS } from '../../core/src/modelling-types.js';
import { runBodyOp } from './body-ops.js';
import { sketchPlane, sketchSegs, samplePoly, ccw, toWorld, taperScale, checkProfile, resampleRing, alignRing, cross3, dot3, unit3 } from './profile.js';

const AXV = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const frame = (o, ex, ey, ez) => [ex[0], ex[1], ex[2], 0, ey[0], ey[1], ey[2], 0, ez[0], ez[1], ez[2], 0, o[0], o[1], o[2], 1];

/** The sketch a feature refers to, by name or id, evaluated: { f, plane, segs, closed }. */
export function getSketch(project, ref, num, bounds, want) {
  const f = (project.features || []).find((x) => x.type === 'sketch' && (x.name === ref || x.id === ref));
  if (!f) throw new Error(`no sketch called "${ref}": add a sketch first (Add, Sketch)`);
  const plane = sketchPlane(f, num, bounds), { segs, closed, spline } = sketchSegs(f, num); checkProfile(f, segs, closed);
  if (want === 'closed' && !closed) throw new Error(`sketch "${f.name}" is open: close it (or use it as a sweep path)`);
  if (want === 'open' && closed) throw new Error(`sketch "${f.name}" is closed: set it to open to use it as a path`);
  return { f, plane, segs, closed, spline };
}

/** Mesh from rings of equal point counts, with capped ends. Throws a plain message when the result is not a valid solid. */
export function ringsToManifold(wasm, rings) {
  const K = rings.length, N = rings[0].length;
  const verts = new Float32Array(K * N * 3);
  rings.forEach((r, i) => r.forEach((p, j) => { const o = (i * N + j) * 3; verts[o] = p[0]; verts[o + 1] = p[1]; verts[o + 2] = p[2]; }));
  const cen = (r) => r.reduce((a, p) => [a[0] + p[0] / N, a[1] + p[1] / N, a[2] + p[2] / N], [0, 0, 0]);
  const newell = (r) => { const n = [0, 0, 0]; for (let i = 0; i < N; i++) { const p = r[i], q = r[(i + 1) % N]; n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]); } return n; };
  const T0 = sub3(cen(rings[1]), cen(rings[0])), s = dot3(newell(rings[0]), T0) >= 0 ? 1 : -1;
  const tri = [];
  for (let i = 0; i < K - 1; i++) for (let j = 0; j < N; j++) {
    const a = i * N + j, b = i * N + ((j + 1) % N), c = (i + 1) * N + ((j + 1) % N), d = (i + 1) * N + j;
    if (s > 0) tri.push(a, b, c, a, c, d); else tri.push(a, c, b, a, d, c);
  }
  const cap = (ri, want) => {
    const r = rings[ri], nn = unit3(newell(r)); if (!(Math.hypot(...nn) > 0)) throw new Error('a profile is flat (zero area)');
    const ax = Math.abs(nn[0]) > Math.abs(nn[1]) && Math.abs(nn[0]) > Math.abs(nn[2]) ? [0, 1, 0] : [1, 0, 0];
    const e1 = unit3(cross3(nn, ax)), e2 = cross3(nn, e1);
    const c0 = r[0], pts = r.map((p) => new Vector2(dot3(sub3(p, c0), e1), dot3(sub3(p, c0), e2)));
    for (const t of ShapeUtils.triangulateShape(pts, [])) {
      const [a, b, c] = t, n = cross3(sub3(r[b], r[a]), sub3(r[c], r[a]));
      const o = ri * N;
      if (dot3(n, want) >= 0) tri.push(o + a, o + b, o + c); else tri.push(o + a, o + c, o + b);
    }
  };
  const T1 = sub3(cen(rings[K - 1]), cen(rings[K - 2]));
  cap(0, T0.map((v) => -v)); cap(K - 1, T1);
  const mesh = new wasm.Mesh({ numProp: 3, vertProperties: verts, triVerts: new Uint32Array(tri) });
  mesh.merge();
  const m = new wasm.Manifold(mesh);
  if (m.status() !== 'NoError') throw new Error(`the swept or lofted shape is not a valid solid (${m.status()}). The profile may fold over itself, or the path bends too tightly`);
  if (m.volume() < 0) { m.delete(); throw new Error('the swept or lofted shape came out inside out: check the profile order'); }
  return m;
}

function crossSection(wasm, poly) { return new wasm.CrossSection([ccw(poly).map((p) => [p[0], p[1]])], 'Positive'); }

/** Extrude, revolve, sweep or loft feature -> a Manifold solid in world coordinates. */
export function profileSolid(f, c) {
  const { wasm, A, num, seg } = c;
  const sk = (ref, want) => getSketch(c.project, ref, num, c.bounds, want);
  if (f.type === 'extrude') {
    const s = sk(f.profile, 'closed'), { plane: pl, segs } = s;
    let d = f.mode === 'through' ? 2000 : num(f.dist);
    if (!Number.isFinite(d) || Math.abs(d) < 1e-6) throw new Error('extrude distance must not be 0');
    const h = Math.abs(d), tp = num(f.taper || '0');
    const ts = tp ? taperScale(segs, h, tp) : { sx: 1, sy: 1, c: [0, 0] };
    const poly = samplePoly(segs, true, seg).map((p) => [p[0] - ts.c[0], p[1] - ts.c[1]]);
    let m = A(crossSection(wasm, poly).extrude(h, 0, 0, tp ? [ts.sx, ts.sy] : [1, 1]));
    const both = f.mode === 'symmetric' || f.mode === 'through';
    if (tp && d < 0 && !both) m = A(m.mirror([0, 0, 1])); // the far end is the one that narrows, on whichever side it is
    m = A(m.translate([ts.c[0], ts.c[1], both ? -h / 2 : d < 0 && !tp ? -h : 0]));
    return A(m.transform(frame(pl.o, pl.u, pl.v, pl.n)));
  }
  if (f.type === 'revolve') {
    const s = sk(f.profile, 'closed'), { plane: pl, segs } = s;
    const off = num(f.axisOffset || '0'), ang = num(f.angle || '360');
    if (!(ang > 0 && ang <= 360)) throw new Error('revolve angle must be above 0 and at most 360');
    const alongV = (f.axis || 'v') === 'v';
    let pts = samplePoly(segs, true, seg).map((p) => (alongV ? [p[0] - off, p[1]] : [p[1] - off, p[0]]));
    const xs = pts.map((p) => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
    if (lo < -1e-6 && hi > 1e-6) throw new Error('the sketch crosses the revolve axis. Keep it on one side (move the axis or the sketch)');
    const left = hi <= 1e-6; if (left) pts = pts.map((p) => [-p[0], p[1]]);
    let m = A(crossSection(wasm, pts).revolve(seg, ang)); if (left) m = A(m.rotate([0, 0, 180])); // a turn that starts where the sketch is
    const ex = alongV ? pl.u : pl.v, ey = alongV ? pl.n.map((v) => -v) : pl.n, ez = alongV ? pl.v : pl.u;
    const o = [0, 1, 2].map((i) => pl.o[i] + off * (alongV ? pl.u[i] : pl.v[i]));
    return A(m.transform(frame(o, ex, ey, ez)));
  }
  if (f.type === 'sweep') {
    const pr = sk(f.profile, 'closed'), pa = sk(f.path, 'open');
    const path = samplePoly(pa.segs, false, seg).map((p) => toWorld(pa.plane, p)).filter((p, i, a) => !i || Math.hypot(...sub3(p, a[i - 1])) > 1e-6);
    if (path.length < 2) throw new Error('the path needs at least two points');
    const prof = ccw(samplePoly(pr.segs, true, seg)).map((p) => toWorld(pr.plane, p));
    const tan = path.slice(1).map((p, i) => unit3(sub3(p, path[i]))); // the direction of each piece of the path
    const rings = [], rot = (v, ax, a) => { const cs = Math.cos(a), sn = Math.sin(a), k = cross3(ax, v), d = dot3(ax, v); return [0, 1, 2].map((i) => v[i] * cs + k[i] * sn + ax[i] * d * (1 - cs)); };
    // parallel transport: the profile is carried square to each piece and turned by the smallest turn at each corner. The ring at a corner lies on the
    // plane halfway between the two pieces, so both keep the profile's full width there (a mitre).
    let Rm = (v) => v;
    for (let i = 0; i < path.length; i++) {
      const t = tan[Math.max(0, i - 1)], q = prof.map((p) => Rm(sub3(p, path[0]))), next = i && tan[i];
      let cut = (v) => v;
      if (next) {
        const mid = unit3([0, 1, 2].map((c2) => t[c2] + next[c2])), along = dot3(t, mid); if (!(along > 0.1)) throw new Error('the path turns back on itself: open the corner up');
        cut = (v) => { const k = dot3(v, mid) / along; return [0, 1, 2].map((c2) => v[c2] - t[c2] * k); };
      }
      rings.push(q.map((v) => { const w = cut(v); return [0, 1, 2].map((k2) => path[i][k2] + w[k2]); }));
      if (next) { const ax = cross3(t, next), l = Math.hypot(...ax); if (l > 1e-9) { const a = unit3(ax), an = Math.atan2(l, dot3(t, next)), prevR = Rm; Rm = (v) => rot(prevR(v), a, an); } }
    }
    return A(ringsToManifold(wasm, rings));
  }
  if (f.type === 'loft') {
    const names = String(f.profiles || '').split('|').map((s) => s.trim()).filter(Boolean);
    if (names.length < 2) throw new Error('a loft needs two or more sketches (names separated by |)');
    const polys = names.map((n) => { const s = sk(n, 'closed'); return ccw(samplePoly(s.segs, true, seg)).map((p) => toWorld(s.plane, p)); });
    const N = Math.max(24, Math.min(160, seg));
    let rings = polys.map((p) => resampleRing(p, N));
    for (let i = 1; i < rings.length; i++) rings[i] = alignRing(rings[i - 1], rings[i]);
    if (f.style === 'smooth' && rings.length >= 3) {
      const sub = 8, out = [], K = rings.length, g = (i) => rings[Math.max(0, Math.min(K - 1, i))];
      for (let i = 0; i < K - 1; i++) for (let k = 0; k < sub; k++) {
        const t = k / sub, t2 = t * t, t3 = t2 * t, p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
        out.push(p1.map((_, j) => [0, 1, 2].map((c2) => 0.5 * (2 * p1[j][c2] + (-p0[j][c2] + p2[j][c2]) * t + (2 * p0[j][c2] - 5 * p1[j][c2] + 4 * p2[j][c2] - p3[j][c2]) * t2 + (-p0[j][c2] + 3 * p1[j][c2] - 3 * p2[j][c2] + p3[j][c2]) * t3))));
      }
      out.push(rings[K - 1]); rings = out;
    }
    return A(ringsToManifold(wasm, rings));
  }
  throw new Error('cannot build ' + f.type);
}

/** The adapter body-ops.js uses, over Manifold solids. */
export function manifoldAdapter(A) {
  const shift = (s, n, k) => A(s.translate(n.map((v) => v * k)));
  return {
    bounds: (s) => { const b = s.boundingBox(); return { min: [...b.min], max: [...b.max] }; },
    move: (s, d) => A(s.translate(d)),
    mirror: (s, ax, off) => { const n = AXV[ax]; return shift(A(A(shift(s, n, -off)).mirror(n)), n, off); },
    rotate: (s, ax, deg, c) => { const r = ax === 'x' ? [deg, 0, 0] : ax === 'y' ? [0, deg, 0] : [0, 0, deg]; return A(A(A(s.translate(c.map((v) => -v))).rotate(r)).translate(c)); },
    union: (a, b) => A(a.add(b)), subtract: (a, b) => A(a.subtract(b)), intersect: (a, b) => A(a.intersect(b)),
    isEmpty: (s) => s.isEmpty(),
  };
}

/**
 * One modelling step on the mesh kernel. Returns true when the feature was handled here (sketch ghost, body ops); false to let
 * kernel.js build it as a solid (extrude, revolve, sweep, loft go through profileSolid).
 */
export function modellingStep(f, c) {
  if (f.type === 'sketch') {
    if (f.show === 'off') return true;
    const s = getSketch(c.project, f.id, c.num, c.bounds), { wasm, A, seg } = c;
    if (!s.closed) { return true; } // an open path has no plate to draw
    const m = A(crossSection(wasm, samplePoly(s.segs, true, seg)).extrude(0.2));
    c.refs.push({ id: f.id, name: f.name, sketch: true, manifold: A(A(m.translate([0, 0, -0.1])).transform(frame(s.plane.o, s.plane.u, s.plane.v, s.plane.n))) });
    return true;
  }
  if (['fillet', 'hollow', 'offset_body'].includes(f.type)) throw new Error(`${f.type === 'fillet' ? 'fillet and chamfer need' : f.type === 'hollow' ? 'hollow needs' : 'offset needs'} the OCCT kernel (exact B-rep): switch the kernel to B-rep in the header. The mesh kernel cannot round or thicken existing edges honestly.`);
  if (BODY_OPS.has(f.type)) { runBodyOp(f, c.bodies, manifoldAdapter(c.A), c.num, c.vec); return true; }
  return false;
}
export { PROFILE_SOLIDS };
