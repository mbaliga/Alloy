// The faces of the plain box and lid (Base and Lid, sized by parameters), and what a person puts on them. A hole, a row of vents, a boss or a rib belongs to the wall it is in: when a
// parameter moves that wall or makes it thicker, the step goes with it, keeps its place across the wall and still goes right through. The same promise as a case round a board (on-face.js).
import { makeScope } from './expr.js';
import { headDepth, headCone } from './hole-types.js';

const r2 = (v) => Math.round(v * 100) / 100 || 0, TOUCH = 0.6, REACH = 1.2, HOLE = /^(?:hole|rect_hole|slot_hole)$/, isNum = (e) => Number.isFinite(Number(e)) && String(e).trim() !== '';
export const placeKey = (f) => (f.type === 'text' ? 'at' : 'pos');

/** The box as it is: { base, lid, L, W, H, zl, walls: { [body]: [{ a, out, in, n, t }] }, ev } or null. a: the axis, n: the way out (-1 | 1), t: how thick. Read once, so it stays true after the design has changed. lid: null for a tray. */
export function boxFaces(P) {
  const F = (P && P.features) || []; if (F.some((f) => f.type === 'enclosure' && !f.suppressed)) return null;
  const made = (type, last) => F.find((f) => f.type === type && f.op === 'add' && !f.suppressed && Array.isArray(f.size) && f.size[0] === 'outL' && f.size[1] === 'outW' && f.size[2] === last), b = made('shell_box', 'baseH'), l = made('box', 'lidT') || null; if (!b) return null;
  try {
    const sc = makeScope((P.params || []).map((p) => ({ ...p }))), ev = (e) => sc.ev(String(e)), [L, W, H, t, ft, lt, r] = ['outL', 'outW', 'baseH', 'wall', 'floorT', 'lidT', 'cornerR'].map(ev), zl = l ? ev(l.pos[2]) : H;
    const side = (a, half, n, thick) => ({ a, n, out: n * half, in: n * (half - thick), t: thick }), round = (thick) => [side(0, L / 2, -1, thick), side(0, L / 2, 1, thick), side(1, W / 2, -1, thick), side(1, W / 2, 1, thick)];
    return { base: b.body, lid: l && l.body, bodies: l ? [b.body, l.body] : [b.body], L, W, H, zl, wall: t, r, ev, walls: { [b.body]: [...round(t), { a: 2, n: -1, out: 0, in: ft, t: ft }], ...(l ? { [l.body]: [...round(Math.min(L, W) / 2), { a: 2, n: 1, out: zl + lt, in: zl, t: lt }] } : {}) } };
  } catch (_) { return null; }
}
/** True when a face of the box is somewhere else than it was, or a wall is thicker. */
export const boxMoved = (was, now) => !!was && !!now && was.bodies.some((b, i) => was.walls[b].some((w, k) => { const q = now.walls[now.bodies[i]][k]; return Math.abs(w.out - q.out) > 0.005 || Math.abs(w.in - q.in) > 0.005; }));
/** The body a step on '*' is cut from, by its height; else its own. */
const bodyOf = (B, f, p) => (B.bodies.includes(f.body) ? f.body : f.body === '*' && f.op === 'cut' ? (!B.lid || p[2] < (B.H + B.zl) / 2 ? B.base : B.lid) : null);

/** The wall a step that goes along one axis is in: { w, k, from: 'out' | 'in' } with the face it starts at, or null. A hole that is drilled in starts at the face its tool meets; a boss at the one it stands on. */
function wallOf(list, f, p) {
  const m = /^([+-])([xyz])$/.exec(f.type === 'text' ? f.face || '' : f.dir || ''); if (!m) return null;
  const a = 'xyz'.indexOf(m[2]), way = (m[1] === '+' ? 1 : -1) * (f.op === 'cut' && f.type !== 'text' ? -1 : 1); // the way out of the plastic at that face
  let best = null; list.forEach((w, k) => { if (w.a !== a) return; const from = way === w.n ? 'out' : 'in', d = Math.abs(p[a] - w[from]); if (d <= REACH && (!best || d < best.d)) best = { w, k, from, d }; }); return best;
}
/** The axis a slot cuts along (its local z, turned). */
function slotAxis(f, ev) {
  const [x, y, z] = (f.rot || ['0', '0', '0']).map((v) => ev(v) * Math.PI / 180), v = [Math.cos(z) * Math.sin(y) * Math.cos(x) + Math.sin(z) * Math.sin(x), Math.sin(z) * Math.sin(y) * Math.cos(x) - Math.cos(z) * Math.sin(x), Math.cos(y) * Math.cos(x)]; return v.reduce((b, q, i) => (Math.abs(q) > Math.abs(v[b]) ? i : b), 0);
}
/** How far a step reaches from its place, each way, on each axis, over its whole row. */
function reachOf(f, ev) {
  const n = (k) => { const v = f[k] == null || f[k] === '' ? 0 : ev(f[k]); return Number.isFinite(v) ? v : 0; }, both = (v) => [[-v, v], [-v, v], [-v, v]];
  const e = f.type === 'rect_hole' ? both(Math.min(n('w'), n('h')) / 2) : f.type === 'slot_hole' || f.type === 'slot' ? both(n('width') / 2) : f.type === 'box' ? both(0) : both(n('d') / 2);
  if (f.pat === 'linear' && Array.isArray(f.patD)) { const c = Math.max(0, n('patN') - 1); f.patD.forEach((d, a) => { const s = ev(d) * c; if (s > 0) e[a][1] += s; else e[a][0] += s; }); } return e;
}

/**
 * Move every hand-made step of P with the wall of the plain box it is in, from the box `was` (boxFaces before) to the box P has now. Changes P. A place written with parameters follows by itself.
 * locked(f): it may not be touched. Returns { moved: [names], lost: [{ name, why }] }.
 */
export function followBox(P, was, locked = () => false) {
  const now = boxFaces(P), moved = [], lost = []; if (!boxMoved(was, now)) return { moved, lost };
  for (const f of P.features) {
    const key = placeKey(f), pos = f[key]; if (f.type === 'sketch' || f.type === 'shell_box' || f.auto || f.op === 'ref' || f.body !== '*' && !was.bodies.includes(f.body)) continue;
    const say = (why) => { if (!f.suppressed) lost.push({ name: f.name, why }); };
    if (!Array.isArray(pos) || pos.length !== 3) { if (['extrude', 'revolve', 'sweep', 'loft'].includes(f.type) || f.type === 'fillet' && f.edges === 'point') say('it is not on one face, so it stayed where it was'); continue; }
    let p; try { p = pos.map(was.ev); } catch (_) { continue; } const own = pos.map((v) => !isNum(v)), body = p.every(Number.isFinite) ? bodyOf(was, f, p) : null; if (!body || own.every(Boolean)) continue;
    const list = was.walls[body], next = now.walls[now.bodies[was.bodies.indexOf(body)]], d = [0, 0, body === was.lid ? now.zl - was.zl : 0], set = {}; let on = null, free = own.some(Boolean) || (Array.isArray(f.size) ? f.size : []).some((v) => !isNum(v));
    const num = (k) => { try { return was.ev(f[k]); } catch (_) { return NaN; } }, size = f.type === 'box' && Array.isArray(f.size) ? f.size.map((v) => { try { return was.ev(v); } catch (_) { return NaN; } }) : null;
    if (size && size.every(Number.isFinite)) { // a box stands on a wall, or reaches from one to the other
      if ((f.rot || []).some((v) => was.ev(v) % 360)) say('it is turned, so it stayed where it was');
      else for (const a of [0, 1, 2]) {
        const low = f.anchor === 'min' || f.anchor === 'bottom' && a === 2, lo = low ? p[a] : p[a] - size[a] / 2, hi = lo + size[a], e = [null, null];
        list.forEach((w, k) => {
          if (w.a !== a) return; const [x, y] = [Math.min(w.out, w.in), Math.max(w.out, w.in)]; if (lo > y + TOUCH || hi < x - TOUCH) return;
          const q = next[k], past = (v) => w.n * (v - w.out) > 0.01, within = (v) => w.n * (w.in - v) > 0.01, near = w.n > 0 ? 1 : 0, far = 1 - near, ends = [lo, hi]; on = on || { w, k };
          const o = past(ends[near]), i = within(ends[far]), dOut = q.out - w.out, dIn = q.in - w.in; e[near] = { d: o ? dOut : i ? dIn : (dOut + dIn) / 2 }; e[far] = e[far] || { d: o && !i ? dOut : i ? dIn : (dOut + dIn) / 2 };
        });
        if (!e[0] && !e[1]) continue; const d0 = (e[0] || e[1]).d, d1 = (e[1] || e[0]).d; d[a] = low ? d0 : (d0 + d1) / 2; if (Math.abs(d1 - d0) > 0.005 && isNum(f.size[a])) { set.size = set.size || [...f.size]; set.size[a] = String(r2(size[a] + d1 - d0)); }
      }
    } else if (f.type === 'slot') {
      const a = slotAxis(f, was.ev), k = list.findIndex((w) => w.a === a && (p[a] - Math.min(w.out, w.in) > -REACH) && (p[a] - Math.max(w.out, w.in) < REACH)), w = list[k], q = next[k];
      if (w) { const s = (p[a] - w.out) / (w.in - w.out), h = num('h'); on = { w, k }; d[a] = s >= 0 && s <= 1 ? q.out + s * (q.in - q.out) - p[a] : s < 0 ? q.out - w.out : q.in - w.in; if (h >= w.t - 0.05 && Math.abs(q.t - w.t) > 0.005 && isNum(f.h)) set.h = String(r2(h + 4 * (q.t - w.t))); }
    } else {
      const at = wallOf(list, f, p);
      if (at) {
        const { w, k, from } = at, q = next[k], gap = Math.abs(p[w.a] - w[from]), deep = HOLE.test(f.type) ? num('depth') : NaN, across = [was.L, was.W][w.a], over = across != null && body === was.base && deep >= across - w.t; on = at; d[w.a] = q[from] - w[from];
        if (isNum(f.depth) && deep >= w.t + gap - 0.25) { const more = over ? [now.L, now.W][w.a] - across : q.t - w.t; if (Math.abs(more) > 0.005) set.depth = String(r2(deep + more)); }
        if (f.type === 'hole' && q.t < w.t - 0.005 && set.depth) { const c = num('cboreD'), cd = num('cboreDepth'), s = num('cskD'), dia = num('d'); if (c > dia && cd > q.t - 0.3) set.cboreDepth = String(r2(headDepth(q.t, cd))); if (s > dia && (s - dia) / 2 > q.t - 0.3) set.cskD = String(r2(headCone(q.t, dia, s))); } // a screw head's recess keeps plastic under it in the thinner wall
      }
    }
    if (!on && !free && f.type !== 'transform') say('it is on no face of the box, so it stayed where it was');
    const step = d.map((v, a) => (own[a] || Math.abs(v) < 0.005 ? 0 : v)), touched = step.some(Boolean) || Object.keys(set).length > 0;
    if (touched && locked(f)) { if (!lost.some((l) => l.name === f.name)) say('it is locked, so it stayed where it was'); continue; }
    if (touched) { f[key] = pos.map((v, a) => (step[a] ? String(r2(Number(v) + step[a])) : v)); Object.assign(f, set); }
    if (on && !f.suppressed) {
      const e = reachOf(f, was.ev), out = (B, at) => [0, 1, 2].some((a) => { if (a === on.w.a) return false; const lo = at[a] + e[a][0], hi = at[a] + e[a][1], half = a === 0 ? B.L / 2 : a === 1 ? B.W / 2 : 0; return a < 2 ? Math.max(-lo, hi) > half + 0.01 : body === was.base ? lo < -0.01 || hi > B.H + 0.01 : false; });
      if (!out(was, p) && out(now, f[key].map(now.ev))) { lost.push({ name: f.name, why: 'it is past the edge of that side now' }); continue; }
    }
    if (touched && on) moved.push(f.name);
  }
  return { moved, lost };
}
/** Follows the box through a run of ops: before(P, op) is called in front of each, done(P) at the end, which gives the lines for the log. Sizes that are set one after the other are one change: the box is looked at when the last of them is in. */
export function boxFollower(locked) {
  let was = null; const moved = new Set(), lost = new Map();
  const land = (P) => { if (!was) return; const r = followBox(P, was, (f) => locked(P, f)); was = null; for (const n of r.moved) { moved.add(n); lost.delete(n); } for (const l of r.lost) { lost.set(l.name, l); moved.delete(l.name); } };
  return { before(P, op) { if (op.op === 'set_param') was = was || boxFaces(P); else land(P); }, done(P) { land(P); return { moved: [...moved], lost: [...lost.values()] }; } };
}
