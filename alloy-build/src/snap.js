// Snapping and typed sizes. Pure: tested without a page.
import { cross, sub, add, dot, unit, left, along, dist, mid, onSegment, meet, len } from './geom.js';
import { plain } from './typed.js';

/**
 * Snap a plan point. ctx: { walls, points (extra corners), from (the last point, for angles), tol (mm, 10 px or so), grid (mm) }.
 * ghosts: corners of the level below, which catch the pointer less and never pull a wall out of square.
 * trace: { points(p, r), segments(p, r) } of a drawing under the model. Returns { p, kind, wall, guides: [[a, b]] }.
 * Kinds, strongest first: end, middle, drawing, wall, lined up, square, grid.
 */
export function snap(q, { walls = [], points = [], ghosts = [], from = null, tol = 100, grid = 50, free = false, trace = null } = {}) {
  if (free) return { p: q.map(Math.round), kind: '', guides: [] };
  let best = null; const near = (p, kind, k = 1, more) => { const d = dist(p, q) / k; if (d < tol && (!best || d < best.d)) best = { p, kind, d, guides: [], ...more }; };
  const askew = (m) => { if (!from) return false; const d = [Math.abs(m[0] - from[0]), Math.abs(m[1] - from[1])], off = Math.min(...d); return off > 1 && off < Math.max(tol, Math.max(...d) * 0.035); }; // a middle that would only just pull a straight wall out of square
  for (const w of walls) { near(w.a, 'end', 1.3); near(w.b, 'end', 1.3); const m = w.path ? w.path.at(w.path.len / 2).p : mid(w.a, w.b); if (!askew(m)) near(m, 'middle'); } for (const p of points) near(p, 'end', 1.3);
  if (trace) for (const p of trace.points(q, tol)) near(p, 'drawing', 1.15);
  if (!best) for (const p of ghosts) if (!askew(p)) near(p, 'end', 0.7);
  if (best) return best;
  const ends = [...walls.flatMap((w) => [w.a, w.b]), ...points, ...ghosts];
  for (const w of walls) if (w.path?.arc) { const s = w.path.near(q); if (s.d <= tol && (!best || s.d < best.d)) best = { p: s.p, kind: 'wall', d: s.d, wall: w.id, guides: [] }; }
  for (const w of walls) { if (w.path?.arc) continue; // on a wall, and square to the last point or lined up with a corner when that is close too
    const s = onSegment(q, w.a, w.b); if (s.d > tol) continue; const u = unit(sub(w.b, w.a)); let p = s.p, g = [];
    for (const c of from ? [from, ...ends] : ends) { const f = along(w.a, u, dot(sub(c, w.a), u)); if (dist(f, s.p) < tol && onSegment(f, w.a, w.b).d < 1) { p = f; if (dist(f, c) > 1) g = [[c, f]]; break; } }
    if (!g.length && p === s.p) { const t = Math.round(dot(sub(p, w.a), u) / grid) * grid, r = along(w.a, u, t); if (onSegment(r, w.a, w.b).d < 1) p = r; }
    if (!best || s.d < best.d) best = { p, kind: 'wall', d: s.d, wall: w.id, guides: g };
  }
  if (!best && trace) { // on a line of the drawing, square to the last point when that is close, or where two lines cross
    const S = trace.segments(q, tol).map(([a, b]) => ({ a, b, ...onSegment(q, a, b) })).filter((s) => s.d < tol).sort((x, y) => x.d - y.d).slice(0, 12); if (S.length) { const s = S[0], u = unit(sub(s.b, s.a)); let p = s.p; const x = S.slice(1).map((r) => Math.abs(cross(u, unit(sub(r.b, r.a)))) > 0.1 && meet(s.a, u, r.a, sub(r.b, r.a))).filter((v) => v && dist(v, q) < tol)[0]; if (x) p = x; else if (from) { const f = along(s.a, u, dot(sub(from, s.a), u)); if (dist(f, p) < tol) p = f; } best = { p, kind: 'drawing', d: s.d, guides: [] }; } }
  if (best) return best;
  const g = (v) => Math.round(v / grid) * grid; let p = [...q], kind = 'grid', guides = [];
  if (from) { // hold right angles and the directions of the walls nearby
    const dirs = [[1, 0], [0, 1], ...walls.flatMap((w) => { const u = unit(sub(w.b, w.a)); return [u, left(u)]; })], d = sub(q, from), L = len(d);
    for (const u of dirs) { const t = dot(d, u), off = Math.abs(dot(d, left(u))); if (L > 1 && off < Math.max(tol, L * 0.035)) { p = along(from, u, g(Math.abs(t)) * Math.sign(t)); kind = 'square'; guides = [[from, p]]; for (const c of ends) { const f = along(from, u, dot(sub(c, from), u)); if (dist(f, q) < tol * 1.3 && dist(f, c) > 1) { p = f; kind = 'lined up'; guides = [[from, p], [c, p]]; break; } } return { p, kind, guides, d: 0 }; } }
  }
  for (const k of [0, 1]) { const c = ends.filter((e) => Math.abs(e[k] - q[k]) < tol).sort((a, b) => Math.abs(a[k] - q[k]) - Math.abs(b[k] - q[k]))[0]; if (c) { p[k] = c[k]; kind = 'lined up'; guides.push([c, null]); } else p[k] = g(q[k]); }
  return { p, kind, guides: guides.map(([c]) => [c, p]), d: 0 };
}

export const UNIT = { mm: 1, cm: 10, m: 1000, ft: 304.8, "'": 304.8, in: 25.4, '"': 25.4 };
/** Typed size to mm. "3.2" is in the document's unit; 3200mm, 3.2m, 12'6", 12'-6 1/2", 5ft 3in, 10+2.5 all work. NaN when it is not a size. */
export function parseLen(s, units = 'm') {
  s = plain(s, units).s.toLowerCase(); if (!s || /,/.test(s)) return NaN;
  if (/^[-+\d.\s*/()]+$/.test(s)) { try { const v = calc(s); return v * (units === 'm' ? 1000 : units === 'ft' ? 304.8 : 1); } catch (_) { return NaN; } }
  const neg = s[0] === '-'; let t = 0, r = neg ? s.slice(1) : s; while (r) { const m = /^\s*(\d*\.?\d+)\s*(mm|cm|m|ft|in|'|")(?![a-z_])/.exec(r); if (!m) return NaN; t += Number(m[1]) * UNIT[m[2]]; r = r.slice(m[0].length).trim(); } return neg ? -t : t;
}
function calc(s) { let i = 0; const ws = () => { while (s[i] === ' ') i++; }, atom = () => { ws(); if (s[i] === '-') { i++; return -atom(); } if (s[i] === '+') { i++; return atom(); } if (s[i] === '(') { i++; const v = sum(); ws(); if (s[i++] !== ')') throw 0; return v; } const m = /^\d*\.?\d+/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; return Number(m[0]); }, prod = () => { let v = atom(); for (ws(); s[i] === '*' || s[i] === '/'; ws()) v = s[i++] === '*' ? v * atom() : v / atom(); return v; }, sum = () => { let v = prod(); for (ws(); s[i] === '+' || s[i] === '-'; ws()) v = s[i++] === '+' ? v + prod() : v - prod(); return v; }; const v = sum(); ws(); if (i < s.length) throw 0; return v; }
/** The two halves of "4 x 3", "4; 3", "4 3", 12'6" x 10' or "bay x 3", from plain text. An x inside a name is not a break, and "6 1/2" is not two sizes. star: where only two sizes make sense, 6*4 is two as well. */
export function splitPair(s, star = false) {
  s = String(s).trim(); const a = s.split(/\s*[×;]\s*|(?<=(?<![A-Za-z_]\w*)\d|[)'"]|\d\s?(?:mm|cm|m|ft|in))\s*x\s*|\s+x(?=[\s\d.(])\s*|(?<=\d)x(?=[\d(])|\s+by\s+/i); if (a.length > 1) return a; if (star && /^[^*]+\*[^*]+$/.test(s)) return s.split(/\s*\*\s*/);
  return /^[\s\d.,+*/()'"-]*(?:(?:mm|cm|m|ft|in)\b[\s\d.,+*/()'"-]*)*$/i.test(s) && !/\d\s+\d+\/\d/.test(s) ? s.split(/,?\s+(?=\d)/) : a;
}
/** Two sizes, for a rectangle. */
export function parsePair(s, units) { const p = splitPair(plain(s, units).s).map((v) => parseLen(v, units)); return p.length === 2 && p.every((v) => v > 0) ? p : null; }

/** Which semantic face of an element a surface normal is. Used by push and pull. */
export function faceOf(o, normal, point) {
  const [x, y, z] = normal, flat = Math.abs(z) > 0.7;
  const by = (u, plus, minus) => { const d = x * u[0] + y * u[1]; return Math.abs(d) > 0.7 ? (d > 0 ? plus : minus) : null; };
  switch (o.type) {
    case 'wall': { if (o.path.arc && !flat) { const q = o.path.near(point); return by(q.n, 'left', 'right'); } if (!flat && Math.abs(z) < 0.7) return by(o.n, 'left', 'right') || by(o.u, 'end', 'start') || (z > 0.3 ? 'top' : null); return z > 0 ? 'top' : 'bottom'; }
    case 'door': case 'window': return flat ? (z > 0 ? 'top' : 'bottom') : by(o.u, 'end', 'start');
    case 'railing': return z > 0.7 ? 'top' : null;
    case 'dormer': return null;
    case 'column': { const a = (o.dir || 0) * Math.PI / 180, u = [Math.cos(a), Math.sin(a)]; return flat ? (z > 0 ? 'top' : null) : o.shape === 'round' ? 'x' : Math.abs(x * u[0] + y * u[1]) > 0.7 ? 'x' : 'y'; }
    case 'stair': return flat ? null : by(o.v, 'left', 'right');
    case 'roof': return z > 0.1 ? 'top' : 'eave';
    case 'slab': case 'volume': { if (flat) return z > 0 ? 'top' : 'bottom'; let b = -1, bd = 60; for (const P of o.all?.length > 1 ? o.all : [o.pts]) P.forEach((p, i) => { const q = P[(i + 1) % P.length], n = left(unit(sub(q, p))), d = onSegment(point, p, q).d; if (-(n[0] * x + n[1] * y) > 0.7 && d < bd) { bd = d; b = i; } }); return b >= 0 ? 'edge:' + b : null; }
  }
  return null;
}
