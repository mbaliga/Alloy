// F8 modelling tools on the OCCT B-rep kernel: exact extrude (with taper), revolve, sweep and loft from sketches, plus fillet, chamfer,
// hollow, offset and the shared body ops. Environment-agnostic like ops.js: `makeModify(k)` takes the ops from makeOps().
//   const mod = makeModify(k);  mod.profileSolid(f, ctx)   mod.step(f, ctx) -> true when handled
// ctx = { project, num, vec, bodies: Map(name -> shape), refs: [], warnings: [], bounds(name) }
import { PROFILE_SOLIDS, BODY_OPS } from '../../../core/src/modelling-types.js';
import { runBodyOp } from '../body-ops.js';
import { sketchPlane, sketchSegs, samplePoly, ccw, toWorld, taperScale, scaleSegs, checkProfile, resampleRing, alignRing, segsBBox } from '../profile.js';

const AXV = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const AXI = { x: 0, y: 1, z: 2 };

export function makeModify(k) {
  const { R } = k;
  const getSketch = (c, ref, want) => {
    const f = (c.project.features || []).find((x) => x.type === 'sketch' && (x.name === ref || x.id === ref));
    if (!f) throw new Error(`no sketch called "${ref}": add a sketch first (Add, Sketch)`);
    const plane = sketchPlane(f, c.num, c.bounds), { segs, closed, spline } = sketchSegs(f, c.num); checkProfile(f, segs, closed);
    if (want === 'closed' && !closed) throw new Error(`sketch "${f.name}" is open: close it (or use it as a sweep path)`);
    if (want === 'open' && closed) throw new Error(`sketch "${f.name}" is closed: set it to open to use it as a path`);
    return { f, plane, segs, closed, spline };
  };
  /** Exact wire of the segments, lifted `dw` along the plane normal. */
  function wireOf(pl, segs, dw = 0) {
    const W = (p) => toWorld(pl, p, dw);
    return R.assembleWire(segs.map((s) => {
      if (s.t === 'line') return R.makeLine(W(s.a), W(s.b));
      if (s.t === 'arc') return R.makeThreePointArc(W(s.a), W(s.m), W(s.b));
      if (s.t === 'circle') return R.makeCircle(s.r, W(s.c), pl.n);
      return s.rx >= s.ry ? R.makeEllipse(s.rx, s.ry, W(s.c), pl.n, pl.u) : R.makeEllipse(s.ry, s.rx, W(s.c), pl.n, pl.v);
    }));
  }
  const polyWire = (pts) => R.assembleWire(pts.map((p, i) => R.makeLine(p, pts[(i + 1) % pts.length])));

  function profileSolid(f, c) {
    const { num } = c;
    if (f.type === 'extrude') {
      const { plane: pl, segs } = getSketch(c, f.profile, 'closed');
      const d = f.mode === 'through' ? 2000 : num(f.dist);
      if (!Number.isFinite(d) || Math.abs(d) < 1e-6) throw new Error('extrude distance must not be 0');
      const h = Math.abs(d), tp = num(f.taper || '0'), both = f.mode === 'symmetric' || f.mode === 'through', start = both ? -h / 2 : d < 0 ? -h : 0;
      if (tp) {
        const ts = taperScale(segs, h, tp);
        const [near, far] = d < 0 && !both ? [0, -h] : [start, start + h]; // the far end is the one that narrows, on whichever side it is
        return R.loft([wireOf(pl, segs, near), wireOf(pl, scaleSegs(segs, ts.sx, ts.sy, ts.c), far)], { ruled: true });
      }
      return R.basicFaceExtrusion(R.makeFace(wireOf(pl, segs, start)), new R.Vector(pl.n.map((v) => v * h)));
    }
    if (f.type === 'revolve') {
      const { plane: pl, segs } = getSketch(c, f.profile, 'closed');
      const off = num(f.axisOffset || '0'), ang = num(f.angle || '360');
      if (!(ang > 0 && ang <= 360)) throw new Error('revolve angle must be above 0 and at most 360');
      const alongV = (f.axis || 'v') === 'v', pts = samplePoly(segs, true, 48).map((p) => (alongV ? p[0] - off : p[1] - off));
      if (Math.min(...pts) < -1e-6 && Math.max(...pts) > 1e-6) throw new Error('the sketch crosses the revolve axis. Keep it on one side (move the axis or the sketch)');
      const origin = [0, 1, 2].map((i) => pl.o[i] + off * (alongV ? pl.u[i] : pl.v[i])), dir = alongV ? pl.v : pl.u;
      return R.revolution(R.makeFace(wireOf(pl, segs)), origin, dir, ang);
    }
    if (f.type === 'sweep') {
      const pr = getSketch(c, f.profile, 'closed'), pa = getSketch(c, f.path, 'open');
      let spine;
      if (pa.spline) { const pts = pa.spline.map((p) => toWorld(pa.plane, p)); try { spine = R.assembleWire([R.makeBSplineApproximation(pts)]); } catch (_) { spine = null; } }
      if (!spine) spine = wireOf(pa.plane, pa.segs);
      return R.genericSweep(wireOf(pr.plane, pr.segs), spine, {});
    }
    if (f.type === 'loft') {
      const names = String(f.profiles || '').split('|').map((s) => s.trim()).filter(Boolean);
      if (names.length < 2) throw new Error('a loft needs two or more sketches (names separated by |)');
      const sks = names.map((n) => getSketch(c, n, 'closed')), ruled = f.style !== 'smooth';
      try { return R.loft(sks.map((s) => wireOf(s.plane, s.segs)), { ruled }); } catch (e1) {
        // profiles with different edge structure: loft through resampled polygons instead (faceted, said so)
        c.warnings.push(`${f.name}: the profiles have different edge structures, so the loft runs through resampled polygons`);
        let rings = sks.map((s) => resampleRing(ccw(samplePoly(s.segs, true, 48)).map((p) => toWorld(s.plane, p)), 48));
        for (let i = 1; i < rings.length; i++) rings[i] = alignRing(rings[i - 1], rings[i]);
        return R.loft(rings.map(polyWire), { ruled });
      }
    }
    throw new Error('cannot build ' + f.type);
  }

  // ── edge and face selection
  const samples = (e) => [0.05, 0.3, 0.5, 0.7, 0.95].map((t) => { const p = e.pointAt(t); return [p.x, p.y, p.z]; });
  function pickEdges(shape, f, c) {
    const bb = k.bounds(shape), eps = 1e-4 * Math.max(1, ...[0, 1, 2].map((i) => bb.max[i] - bb.min[i])) + 1e-6;
    const all = shape.edges, near = (v, w) => Math.abs(v - w) < Math.max(eps, 1e-3);
    const onFace = (e, ax, hi) => samples(e).every((p) => near(p[ax], hi ? bb.max[ax] : bb.min[ax]));
    const up = AXI[f.up] ?? 2; // a case made round a board stands with y up; everything else with z
    switch (f.edges) {
      case 'all': return all;
      case 'vertical': return all.filter((e) => { const s = samples(e); return s.every((p) => [0, 1, 2].every((i) => i === up || near(p[i], s[0][i]))) && !near(s[0][up], s[4][up]); });
      case 'top': return all.filter((e) => onFace(e, up, true));
      case 'bottom': return all.filter((e) => onFace(e, up, false));
      case 'face': { const d = f.face || '+z'; return all.filter((e) => onFace(e, AXI[d[1]], d[0] === '+')); }
      case 'point': {
        const p0 = c.vec(f.at), dist = (e) => Math.min(...samples(e).concat([[e.startPoint.x, e.startPoint.y, e.startPoint.z]]).map((p) => Math.hypot(p[0] - p0[0], p[1] - p0[1], p[2] - p0[2])));
        const ds = all.map(dist), m = Math.min(...ds);
        return all.filter((_, i) => ds[i] < m + 1e-6);
      }
    }
    throw new Error('edges must be all, vertical, top, bottom, face or point');
  }
  function facePick(shape, dir) {
    const bb = k.bounds(shape), ai = AXI[dir[1]], hi = dir[0] === '+', want = hi ? bb.max[ai] : bb.min[ai];
    const faces = shape.faces.filter((fc) => { const ctr = fc.center, n = fc.normalAt(), v = [ctr.x, ctr.y, ctr.z], nv = [n.x, n.y, n.z]; return Math.abs(v[ai] - want) < 1e-3 && Math.abs(nv[ai] * (hi ? 1 : -1) - 1) < 1e-3; });
    return faces;
  }

  function treat(f, c) {
    const shape = c.bodies.get(f.body); if (!shape) throw new Error(`body "${f.body}" has nothing built yet: add something to it before "${f.name}"`);
    const r = c.num(f.radius); if (!(r > 0)) throw new Error('radius must be above 0');
    const edges = pickEdges(shape, f, c);
    if (!edges.length) throw new Error(`no ${f.edges === 'point' ? 'edge near that point' : f.edges + ' edges'} on "${f.body}"`);
    try {
      const out = f.mode === 'chamfer' ? shape.chamfer(r, (e) => e.inList(edges)) : shape.fillet(r, (e) => e.inList(edges));
      c.bodies.set(f.body, out);
    } catch (e) { throw new Error(`${f.mode || 'fillet'} of ${r} mm failed on ${edges.length} edge${edges.length > 1 ? 's' : ''}: the radius is too large for the faces next to them, or the corner cannot be rounded. Try a smaller radius.`); }
  }
  /** An inward offset of a rounded body comes back as a bare shell; close it into a solid so it can be cut or fused. */
  const asSolid = (sh) => (sh.solids && sh.solids.length ? sh : R.makeSolid([sh]));
  function hollow(f, c) {
    const shape = c.bodies.get(f.body); if (!shape) throw new Error(`body "${f.body}" has nothing built yet: add something to it before "${f.name}"`);
    const t = c.num(f.wall); if (!(t > 0)) throw new Error('wall must be above 0');
    if (!f.open || f.open === 'none') {
      try { c.bodies.set(f.body, shape.cut(asSolid(R.makeOffset(shape.clone(), -t)))); } catch (e) { throw new Error(`closed hollow with a ${t} mm wall failed: the inner offset of "${f.body}" collapsed (rounded corners smaller than the wall cannot be offset inward). Use a thinner wall, a larger rounding radius, or open one side.`); }
      return;
    }
    const faces = facePick(shape, f.open);
    if (!faces.length) throw new Error(`no flat face on the ${f.open} side of "${f.body}" to open: pick another side or none`);
    const v0 = k.volume(shape);
    try {
      const sh = shape.clone().shell({ filter: new R.FaceFinder().inList(faces), thickness: t });
      if (k.volume(sh) < v0 - 1e-6 * v0 && k.isValid(sh) !== false) { c.bodies.set(f.body, sh); return; } // an invalid native shell falls through to the offset method
    } catch (_) { /* fall through to the offset method */ }
    // the native shell leaves rounded bodies unchanged: grow an inner offset body through the open face and cut it
    try {
      const inner = asSolid(R.makeOffset(shape.clone(), -t)), fc = facePick(inner, f.open)[0];
      if (!fc) throw new Error('no open face on the offset body');
      const bb = k.bounds(shape), span = Math.max(...[0, 1, 2].map((i) => bb.max[i] - bb.min[i])) + 10, n = AXV[['x', 'y', 'z'][AXI[f.open[1]]]].map((v) => v * (f.open[0] === '+' ? 1 : -1) * span);
      c.bodies.set(f.body, shape.cut(inner.fuse(R.basicFaceExtrusion(fc, new R.Vector(n)))));
    } catch (e) { throw new Error(`hollow with a ${t} mm wall failed: the wall is too thick for this body (a wall as thick as a rounding radius collapses the rounding: use a thinner wall or a larger radius)`); }
  }
  function offsetBody(f, c) {
    const shape = c.bodies.get(f.body); if (!shape) throw new Error(`body "${f.body}" has nothing built yet: add something to it before "${f.name}"`);
    const d = c.num(f.distance); if (!Number.isFinite(d) || d === 0) throw new Error('distance must not be 0');
    try { c.bodies.set(f.body, R.makeOffset(shape.clone(), d)); } catch (e) { throw new Error(`offset of ${d} mm failed: a negative offset larger than the thinnest part removes it`); }
  }

  const adapter = {
    bounds: (s) => k.bounds(s),
    move: (s, d) => s.clone().translate(d[0], d[1], d[2]),
    mirror: (s, ax, off) => { const n = AXV[ax]; return s.clone().translate(...n.map((v) => -v * off)).mirror(n, [0, 0, 0]).translate(...n.map((v) => v * off)); },
    rotate: (s, ax, deg, ctr) => s.clone().rotate(deg, ctr, AXV[ax]),
    union: (a, b) => a.fuse(b), subtract: (a, b) => a.cut(b),
    intersect: (a, b) => { try { return a.intersect(b); } catch (_) { return null; } },
    isEmpty: (s) => !s || !s.solids.length,
  };

  /** Returns true when the feature was handled here (sketch ghost, body ops, edge treatments). */
  function step(f, c) {
    if (f.type === 'sketch') {
      if (f.show === 'off') return true;
      const s = getSketch(c, f.id);
      if (!s.closed) return true;
      const wire = wireOf({ ...s.plane }, s.segs, -0.1);
      c.refs.push({ id: f.id, name: f.name, sketch: true, shape: R.basicFaceExtrusion(R.makeFace(wire), new R.Vector(s.plane.n.map((v) => v * 0.2))) });
      return true;
    }
    if (f.type === 'fillet') { treat(f, c); return true; }
    if (f.type === 'hollow') { hollow(f, c); return true; }
    if (f.type === 'offset_body') { offsetBody(f, c); return true; }
    if (BODY_OPS.has(f.type)) { runBodyOp(f, c.bodies, adapter, c.num, c.vec); return true; }
    return false;
  }
  return { profileSolid, step, adapter, PROFILE_SOLIDS, segsBBox };
}
