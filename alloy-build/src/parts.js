// Each element as Alloy modelling steps (the feature types of packages/core), so the shared kernel builds it, today with Manifold and
// later with the exact B-rep kernel. A part is { key, id, el, mat, role, features }: one body, rebuilt only when its features change.
import { bounds, area, ccw, offset, isConvex, maxRects, rot, sub, unit, left, mid, dist, along, mul, add, dot } from './geom.js';

const S = (v) => String(Math.round(v * 1000) / 1000), V = (a) => a.map(S);
const FAR = 60000;
let n = 0; const fid = () => 'k' + (n++);
const prism = (body, pts, z0, z1, op = 'add') => { const id = fid(); return [
  { id, type: 'sketch', name: id, body: 'Sketches', plane: 'xy', offset: S(z0), shape: 'points', pts: pts.map((p) => V([p[0], p[1]])), closed: 'closed', show: 'off' },
  { id: fid(), type: 'extrude', name: id + 'x', profile: id, body, op, mode: 'blind', dist: S(z1 - z0), taper: '0' }]; };
/** A box of size [x, y, z] turned by deg about Z, its base centre at p. */
const block = (body, size, p, deg = 0, op = 'add') => ({ id: fid(), type: 'box', name: 'b', body, op, size: V(size), radius: '0', edges: 'vertical', anchor: 'bottom', pos: V(p), rot: V([0, 0, deg]) });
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
    const u = unit([Math.cos(r.dir * Math.PI / 180), Math.sin(r.dir * Math.PI / 180)]), P = offset(r.pts, r.overhang), low = Math.max(...P.map((p) => dot(p, u))), span = low - Math.min(...P.map((p) => dot(p, u)));
    out.push(...prism(body, pad ? offset(P, pad) : P, zBase, top(span) + pad * k)); out.push(above(body, mul(u, low), zEave, angle(u) + 90, r.pitch)); return out;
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

export function partsOf(model, o) {
  if (o.empty) return [];
  const P = (role, features, mat = o.mat, key = o.id) => ({ key, id: o.id, el: o, mat, role, features });
  switch (o.type) {
    case 'wall': {
      const f = [], r = o.lv.roof, b = 'W', pitched = r && !r.empty && r.kind !== 'flat' && !o.src.h && o.h >= 1800;
      if (pitched) { // up to the underside of the roof: gable ends close by themselves
        const rr = { ...r, dir: r.dir ?? (r.kind === 'shed' ? shedDir(r) : undefined) }; let u = null; try { u = underRoof(rr, 'U', 0, o.z0 - 1, 20, 'U'); } catch (_) { /* the roof says so itself */ }
        if (u) { f.push(...prism(b, o.poly, o.z0, Math.max(o.z1, r.z0) + roofRise(rr)), ...u, join(b, 'U', 'intersect')); }
      }
      if (!f.length) f.push(...prism(b, o.poly, o.z0, o.z1));
      for (const w of o.openings) f.push(block(b, [w.w, o.t * 3 + 200, w.h + (w.sill ? 0 : 1)], [...w.c, w.z0 - (w.sill ? 0 : 1)], angle(o.u), 'cut'));
      f.push(...carve(model, b, box3(o.poly, o.z0, o.z1 + 1e4), o.id));
      return [P('wall', f)];
    }
    case 'window': {
      const w = o.host, a = angle(w.u), F = 50, D = Math.min(70, w.t * 0.6), G = Math.max(1, Math.round(o.w / 900)), f = [block('F', [o.w, D, o.h], [...o.c, o.z0], a)], iw = (o.w - F * (G + 1)) / G, gl = [];
      for (let i = 0; i < G; i++) { const c = along(o.c, w.u, -o.w / 2 + F + iw / 2 + i * (iw + F)); f.push(block('F', [iw, D * 2, o.h - 2 * F], [...c, o.z0 + F], a, 'cut')); gl.push(block('G', [iw, 12, o.h - 2 * F], [...c, o.z0 + F], a)); }
      return iw > 20 && o.h > 2 * F + 20 ? [P('window', f), P('glass', gl, 'glass', o.id + '/glass')] : [P('window', f.slice(0, 1))];
    }
    case 'door': {
      if (o.kind === 'opening') return [];
      const w = o.host, a = angle(w.u), F = 45, D = Math.min(100, w.t), f = [block('F', [o.w, D, o.h], [...o.c, o.z0], a), block('F', [o.w - 2 * F, D * 2, o.h - F + 1], [...o.c, o.z0 - 1], a, 'cut')];
      const iw = o.w - 2 * F, two = o.kind !== 'swing', s = o.side === 'left' ? 1 : -1, lw = two ? iw / 2 : iw, leaf = [];
      for (let i = 0; i < (two ? 2 : 1); i++) { const c = along(along(o.c, w.u, two ? (i - 0.5) * lw : 0), w.n, o.kind === 'sliding' ? (i - 0.5) * 45 : s * (D / 2 - 20)); leaf.push(block('L', [lw - 4 + (o.kind === 'sliding' ? 40 : 0), 38, o.h - F - 8], [...c, o.z0 + 5], a)); }
      return [P('door', f), P('leaf', leaf, o.kind === 'sliding' ? 'glass' : o.mat, o.id + '/leaf')];
    }
    case 'slab': {
      const f = prism('S', o.pts, o.z0, o.z1);
      for (const t of model.items) if (t.type === 'stair' && t.to === o.lv.id) f.push(...prism('S', t.foot, o.z0 - 1, o.z1 + 1, 'cut'));
      f.push(...carve(model, 'S', box3(o.pts, o.z0, o.z1), o.id)); return [P('slab', f)];
    }
    case 'roof': {
      if (o.kind === 'flat') {
        const pts = o.overhang ? offset(o.pts, o.overhang) : o.pts, f = prism('R', pts, o.z0, o.z0 + o.t), out = [P('roof', f)];
        if (o.parapet > 0) { const pw = 115; out.push(P('parapet', [...prism('Q', pts, o.z0 + o.t, o.z0 + o.t + o.parapet), ...prism('Q', offset(pts, -pw), o.z0 + o.t - 1, o.z0 + o.t + o.parapet + 1, 'cut')], 'plaster', o.id + '/parapet')); }
        for (const p of out) p.features.push(...carve(model, p.role === 'roof' ? 'R' : 'Q', box3(pts, o.z0, o.z1 ?? o.z0 + 5e3), o.id)); return out;
      }
      const r = { ...o, dir: o.dir ?? (o.kind === 'shed' ? shedDir(o) : undefined) }, t = o.t / cos(o.pitch), zb = o.z0 - o.overhang * tan(o.pitch);
      return [P('roof', [...underRoof(r, 'R', t, zb, 0, 'R'), ...underRoof(r, 'V', 0, zb - 500, 20, 'V'), join('R', 'V', 'subtract'), ...carve(model, 'R', box3(offset(o.pts, o.overhang), zb, zb + 2e4), o.id)])];
    }
    case 'stair': {
      const T = o.tread, r = o.r, wv = 150 / Math.cos(Math.atan2(r, T)), a = o.dir;
      const flight = (body, cnt, rise0, x0, dirSign, y, last) => { // saw-tooth profile on the XZ plane, pushed across the width, then turned into place
        const p = [[0, 0]]; for (let i = 0; i < cnt; i++) { p.push([i * T, (i + 1) * r]); if (i < cnt - 1) p.push([(i + 1) * T, (i + 1) * r]); }
        const xe = (cnt - 1) * T, foot = rise0 > 0 ? -wv : 0; p.push([xe + 0.01, cnt * r], [xe + 0.01, Math.max(xe * r / T - wv, foot)]);
        if (rise0 > 0) p.push([0, -wv]); else p.push([Math.min(wv * T / r, xe), 0]);
        const id = fid(), q = p.filter((v, i) => !i || dist(v, p[i - 1]) > 0.5);
        return [{ id, type: 'sketch', name: id, body: 'Sketches', plane: 'xz', offset: '0', shape: 'points', pts: q.map((v) => V(v)), closed: 'closed', show: 'off' },
          { id: fid(), type: 'extrude', name: id, profile: id, body, op: 'add', mode: 'symmetric', dist: S(o.w), taper: '0' },
          { id: fid(), type: 'transform', name: 'r', body, mode: 'rotate', angles: V([0, 0, dirSign > 0 ? a : a + 180]), center: ['0', '0', '0'] },
          { id: fid(), type: 'transform', name: 'm', body, mode: 'move', offset: V([...add(o.at, add(mul(o.u, x0), mul(o.v, y))), o.z0 + rise0]) }];
      };
      const f = flight('T', o.n1, 0, 0, 1, 0);
      if (o.kind === 'dogleg') {
        const W = o.w, z = o.n1 * r, c = add(o.at, add(mul(o.u, o.run + W / 2), mul(o.v, (W + o.gap) / 2)));
        f.push(block('T', [W, 2 * W + o.gap, 150], [...c, o.z0 + z - 150], a)); const cnt = o.n - o.n1; if (cnt > 1) f.push(...flight('T2', cnt, z, o.run, -1, W + o.gap), join('T', 'T2'));
      }
      return [P('stair', f)];
    }
    case 'column': return [P('column', [o.shape === 'round' ? { id: fid(), type: 'cylinder', name: 'c', body: 'C', op: 'add', d: S(o.w), d2: '', h: S(o.h), anchor: 'bottom', pos: V([...o.at, o.z0]), rot: V([0, 0, 0]) } : block('C', [o.w, o.d, o.h], [...o.at, o.z0], o.dir)])];
    case 'volume': return o.mode === 'cut' ? [] : [P('volume', [...prism('M', o.pts, o.z0, o.z1), ...carve(model, 'M', box3(o.pts, o.z0, o.z1), o.id)])];
  }
  return [];
}
