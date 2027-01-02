// Two branches of one building come together. Fields merge one by one, but walls meet each other: a corner is the end of two walls, a tee lies on a
// third, a window stands at a place in the building. So what one branch moved takes along what the other one built against it, and afterwards the
// spaces are compared with those of both, so that nothing opens without being named. Pure.
import { TYPES, scopeOf, val, wallT, wallPath, wallHeight, isOpen, sortedLevels } from './doc.js';
import { bare } from './opened.js';
import { pathOf } from './path.js';
import { ENCLOSES, sights, wallsRound, pinNames, followNames, wallMarks } from './names.js';
import { sub, add, mul, dot, cross, dist, unit, left, along, onSegment } from './geom.js';

const TOUCH = 2, ENDS = ['a', 'b'], far = (p, q) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])), round = (p) => p.map((v) => Math.round(v * 100) / 100 + 0), isWall = (e) => e?.type === 'wall';
const rigid = new WeakMap();
/** The one step that every wall of a level took from the base to a side, or none. */
function stepOf(base, side, level) {
  let m = rigid.get(side.elements); if (!m) rigid.set(side.elements, m = new Map()); if (m.has(level)) return m.get(level); let v = null;
  for (const [id, b] of base.elements) if (isWall(b) && b.level === level) { const s = side.elements.get(id); if (!isWall(s)) continue; for (const k of ENDS) { const d = sub(s[k], b[k]); if (!v) v = d; else if (far(v, d) > 1) { m.set(level, [0, 0]); return [0, 0]; } } } m.set(level, v || [0, 0]); return v || [0, 0];
}
/** What a side cut off a wall at its end j ('a' or 'b'): by, how far the corner there went on that side, beyond the step of its whole level. Null where the wall was not cut, but moved or left alone. */
function cutOff(base, side, id, j) {
  const k = j === 'a' ? 'b' : 'a', b = base.elements.get(id), x = side.elements.get(id); if (!isWall(b) || !isWall(x) || b.bow || x.bow) return null; const was = add(b[j], stepOf(base, side, b.level)), v = unit(sub(x[j], x[k])); if (dot(sub(x[j], was), unit(sub(b[j], b[k]))) > -TOUCH) return null; let end = null;
  for (const y of side.elements.values()) if (isWall(y) && !base.elements.has(y.id) && y.level === x.level && !y.bow && ENDS.every((e) => Math.abs(cross(sub(y[e], x[j]), v)) < TOUCH && dot(sub(y[e], x[j]), v) > -TOUCH)) { const q = dot(sub(y.b, y.a), v) > 0 ? y.b : y.a; if (!end || dist(q, was) < dist(end, was)) end = q; }
  return end && { by: sub(end, was) };
}
/**
 * An end of a wall that both sides moved. Two walls pushed on their own sides meet where both pushes lead: the end takes both steps. Only when both moved it
 * along one line, by different steps, is that a question, and it is one question for all the ends that took those two steps. An end where one side cut the wall is
 * where that side cut it, and goes only sideways with the other.
 */
export function mergeEnd({ base, ours, theirs, model, thing, ask }) {
  if (!base) return ask(); const lv = thing.level, G = [stepOf(model.base, model.ours, lv), stepOf(model.base, model.theirs, lv)], o = sub(ours, base), t = sub(theirs, base), a = sub(o, G[0]), b = sub(t, G[1]), w = model.base.elements.get(thing.id);
  if (isWall(w)) { const j = far(w.a, base) < far(w.b, base) ? 'a' : 'b', cut = [model.ours, model.theirs].map((m) => !!cutOff(model.base, m, w.id, j)), n = left(unit(sub(w.b, w.a))), aside = (v) => mul(n, dot(v, n)); if (cut[0] !== cut[1]) return round(add(base, cut[0] ? add(o, add(G[1], aside(b))) : add(t, add(G[0], aside(a))))); }
  if (Math.hypot(...a) < 1 || Math.hypot(...b) < 1 || Math.abs(cross(unit(a), unit(b))) > 0.05) return round(add(base, add(o, t))); if (dist(o, t) < 0.5) return ours;
  return ask({ key: `elements/ends/${lv}/${round(o)}/${round(t)}`, moved: [o, t] });
}
/** Where an opening stands on one side: along the direction its wall had in the base, less the step the wall took as a whole. */
function standing(o, w, w0, sc, d) { const u = unit(sub(w0.b, w0.a)), v = unit(sub(w.b, w.a)), s = [dot(sub(w.a, w0.a), u), dot(sub(w.b, w0.b), u)], ride = Math.abs(s[0] - s[1]) < 1 && Math.abs(s[0]) > 1 ? s[0] : 0; return { at: dot(along(w.a, v, val(d, o, 'at', sc)), u) - ride, ride }; }
/** The place of an opening both sides changed: by where it stands in the building, so that a wall that got longer at its start is no move of its window. */
export function mergeAt({ base, ours, theirs, id, model, thing, ask }) {
  if (!thing.wall || base === undefined) return ask(); const M = ['base', 'ours', 'theirs'].map((k) => model[k]), W = M.map((m) => m.elements.get(thing.wall)); if (!W.every(isWall) || W.some((w) => w.bow)) return ask();
  const [b, o, t] = M.map((m, i) => { const d = { params: [...m.params.values()] }; return standing(m.elements.get(id), W[i], W[0], scopeOf(d), d).at; }); return Math.abs(t - b) < 1 ? ours : Math.abs(o - b) < 1 ? theirs : Math.abs(o - t) < 1 ? ours : ask();
}

/** After the fields came together: d is the building so far, sides { base, ours, theirs } the three as models. Changes d and returns what to say. */
export function joinUp(d, { base, ours, theirs }, say = (e) => e.id) {
  /** What a side built, on a level that the other side moved as a whole, goes along. */
  const went = (m, e) => { const o = m === ours ? theirs : ours, lv = e.level; return lv ? stepOf(base, o, lv) : [0, 0]; }, carried = (e, g) => { const c = { ...e }; for (const k of ['a', 'b', 'at']) if (Array.isArray(c[k])) c[k] = round(add(c[k], g)); if (c.pts) c.pts = c.pts.map((p) => round(add(p, g))); return c; }, gone = (g) => Math.abs(g[0]) + Math.abs(g[1]) > 0.5;
  for (const [set, l] of [['elements', d.elements], ['rooms', d.rooms]]) l.forEach((e, i) => { if (base[set].has(e.id) || isWall(e)) return; const m = ours[set].has(e.id) ? ours : theirs, g = went(m, e); if (gone(g)) l[i] = carried(e, g); });
  const sc = scopeOf(d), M = new Map(d.elements.map((e) => [e.id, e])), sides = [ours, theirs].map((m) => ({ m, sc: scopeOf({ params: [...m.params.values()] }), doc: { params: [...m.params.values()], builds: [...m.builds.values()], levels: d.levels, elements: [...m.elements.values()].map((e) => { const g = went(m, e); return gone(g) ? carried(e, g) : e; }) } })).map((s) => ({ ...s, now: new Map(s.doc.elements.map((e) => [e.id, e])), walls: s.doc.elements.filter(isWall) })), notes = [], name = (id) => say(M.get(id) || sides.map((s) => s.m.elements.get(id)).find(Boolean) || base.elements.get(id));
  const own = (id) => { for (const [i, e] of d.elements.entries()) if (e.id === id) { const c = { ...e }; d.elements[i] = c; M.set(id, c); return c; } };
  /** What an end touches on a side: ends of other walls at the same point, and walls it stops at, with how far from their line. */
  const memo = new Map(), touching = (S, e, k) => { const key = `${sides.indexOf(S)}|${e.id}|${k}`; if (memo.has(key)) return memo.get(key); const w = S.now.get(e.id), p = w[k], r = { p, ends: [], on: [] };
    for (const x of S.walls) { if (x.id === w.id || x.level !== w.level) continue; const c = ENDS.filter((j) => dist(x[j], p) < TOUCH); if (c.length) { r.ends.push([x.id, c[0]]); continue; } const q = wallPath(S.doc, x, S.sc).near(p); if (q.d < wallT(S.doc, x, S.sc) / 2 + 1 && q.s > 1 && q.s < pathLen(S, x) - 1) r.on.push([x.id, q.d < 0.01 ? 0 : q.side]); } memo.set(key, r); return r; };
  const pathLen = (S, x) => wallPath(S.doc, x, S.sc).len, both = (id) => sides.every((s) => isWall(s.m.elements.get(id))), moved = (S, e, k) => { const b = base.elements.get(e.id), s = S.m.elements.get(e.id); return !isWall(b) || far(b[k], s[k]) > 0.5; };
  const walls = () => d.elements.filter(isWall), home = (e, k) => { const S = sides.filter((s) => isWall(s.m.elements.get(e.id))), on = S.filter((s) => moved(s, e, k)); return on.length === 1 ? on[0] : S.length === 1 ? S[0] : null; };
  const dirOf = (S, e) => { const w = S.now.get(e.id); return unit(sub(w.b, w.a)); };
  /**
   * Where the walls both sides have that met at a point of a side (`r`, from touching) meet now: where one of them still ends there, or where they went. A wall that the other side
   * cut did not go anywhere: its corner is at the far end of the piece that was cut off it. Null where no such wall ended there.
   */
  const corner = (S, r) => {
    const X = r.ends.filter(([i]) => both(i) && M.has(i)), O = sides.find((s) => s !== S); if (!X.length) return null;
    const at = X.map(([i, j]) => { const f = cutOff(base, O.m, i, j); return f ? { p: add(r.p, f.by), cut: true } : { p: M.get(i)[j] }; }); return (at.find((x) => dist(x.p, r.p) < TOUCH) || at.find((x) => !x.cut) || at[0]).p;
  };
  /** How far a wall that only one side has steps sideways: with the wall it runs on from, or with the corner it starts at. */
  const aside = (S, e) => {
    const u = dirOf(S, e), n = left(u), seen = new Set([e.id]), q = [e.id]; while (q.length) { const id = q.pop(), w = S.now.get(id); for (const k of ENDS) for (const [x] of touching(S, w, k).ends) { const y = S.now.get(x); if (seen.has(x) || y.bow || Math.abs(cross(dirOf(S, y), u)) > 0.002) continue; if (both(x) && M.has(x)) return dot(sub(M.get(x).a, y.a), n); seen.add(x); q.push(x); } }
    const at = ENDS.map((k) => { const r = touching(S, e, k), p = corner(S, r); return p ? dot(sub(p, r.p), n) : null; }), one = at.filter((v) => v != null); return one.length === 1 ? one[0] : 0;
  };
  const put = (e, k, p) => { p = round(p); if (far(M.get(e.id)[k], p) < 0.5) return false; own(e.id)[k] = p; return true; };
  for (let pass = 0, more = true; pass < 5 && more; pass++) { more = false;
    for (const { id } of walls()) for (const k of ENDS) {
      const e = M.get(id), S = home(e, k); if (!S || e.locked) continue; const r = touching(S, e, k), n = left(dirOf(S, e)), fresh = !both(id), off = fresh ? aside(S, e) : 0, w = S.now.get(id), from = fresh ? along(w.a, n, off) : e[k === 'a' ? 'b' : 'a'], u = dirOf(S, e);
      const x = corner(S, r); if (x) { if (put(e, k, x)) more = true; continue; } // the corner of a wall both have
      let p = null; for (const [h, side] of r.on) { const g = M.get(h); if (!isWall(g)) continue; const q = wallPath(d, g, sc).meet(from, u, side); if (q && dist(q, r.p) < 5e4) { p = q; break; } } // a tee: its own line up to that wall
      if (!p && fresh) { const lead = r.ends.map(([i]) => i).filter((i) => M.has(i)).sort()[0]; if (lead && lead < id) { const [i, j] = r.ends.find((y) => y[0] === lead); if (put(e, k, M.get(i)[j])) more = true; continue; } p = along(r.p, n, off); const y = r.ends.map(([i]) => M.get(i)).find((g) => g && !g.bow && Math.abs(cross(dirOf(S, g), u)) > 0.09); if (y) { const o = both(y.id) ? 0 : aside(S, y), z = S.now.get(y.id), v = dirOf(S, y), c = pathOf(from, add(from, u)).meet(along(z.a, left(v), o), v); if (c) p = c; } }
      if (p && put(e, k, p)) more = true;
    } }
  for (const { id } of walls()) { const e = M.get(id), w = sides.map((s) => s.now.get(id)).find(isWall); if (dist(e.a, e.b) < 50 || (!both(id) && dot(sub(e.b, e.a), sub(w.b, w.a)) < 0)) { const c = own(id); c.a = w.a; c.b = w.b; notes.push(`${name(id)} had no room left where the walls round it went, so it stays where it was drawn`); } }
  for (const { id } of walls()) for (const k of ENDS) { // what no longer meets what it met
    const e = M.get(id), S = home(e, k) || (both(id) ? sides.find((s) => far(s.m.elements.get(id)[k], e[k]) < 0.5) : null); if (!S) continue; const r = touching(S, e, k), met = [...r.ends, ...r.on].map(([i]) => i); if (!met.length || (both(id) && sides.some((s) => { const t = touching(s, e, k); return !t.ends.length && !t.on.length; }))) continue; // or it was let go on purpose
    const now = walls().some((x) => x.id !== id && x.level === e.level && (ENDS.some((j) => dist(x[j], e[k]) < TOUCH) || wallPath(d, x, sc).near(e[k]).d < wallT(d, x, sc) / 2 + 1)); if (!now) { const gone = met.filter((i) => !M.has(i)); notes.push(`${name(id)} no longer meets ${name(met[0])}${gone.includes(met[0]) ? ', which is gone' : ''}`); }
  }
  { // an open side where the other side has a wall is closed
    const W = walls().filter((w) => !isOpen(w) && (val(d, w, 'h', sc) ?? wallHeight(d, w, sc)) >= ENCLOSES).map((w) => ({ a: w.a, b: w.b, level: w.level, path: wallPath(d, w, sc) })), shut = new Set(walls().filter((e) => isOpen(e) && !bare(wallPath(d, e, sc), W.filter((w) => w.level === e.level)).length)); if (shut.size) { d.elements = d.elements.filter((e) => !shut.has(e)); for (const e of shut) M.delete(e.id); }
  }
  { // a wall that only one side has, and that came out longer or shorter than it was drawn
    const len = (w) => dist(w.a, w.b), L = walls().filter((w) => !both(w.id) && !base.elements.has(w.id)).map((w) => [w.id, len(sides.map((s) => s.now.get(w.id)).find(isWall)), len(w)]).filter(([, a, b]) => Math.abs(a - b) > 1), N = L.slice(0, 4).map(([id]) => name(id)); if (L.length > 4) N.push(`${L.length - 4} more`);
    if (L.length) notes.push(L.length > 1 ? `${N.join(', ').replace(/, ([^,]*)$/, ' and $1')} are not as long as they were drawn, because the walls they meet moved` : `${N[0]} is ${Math.round(L[0][2])} mm long now. It was drawn ${Math.round(L[0][1])} mm long, and the walls it meets moved`);
  }
  for (const o of [...d.elements]) if (TYPES[o.type].host) { // openings keep their place in the building
    const w = M.get(o.wall); if (!isWall(w) || w.bow) continue; const on = sides.filter((s) => s.m.elements.get(o.id)?.wall === o.wall && isWall(s.m.elements.get(o.wall))); if (!on.length) continue; const b = base.elements.get(o.wall) || on[0].now.get(o.wall), its = (s) => (base.elements.has(o.wall) ? s.m.elements : s.now).get(o.wall), old = base.elements.get(o.id), u = unit(sub(b.b, b.a));
    const S = on.map((s) => ({ ...standing(s.m.elements.get(o.id), its(s), b, s.sc, s.doc), raw: s.m.elements.get(o.id).at })), was = old && isWall(base.elements.get(o.wall)) ? standing(old, b, b, scopeOf({ params: [...base.params.values()] }), { params: [] }).at : null, news = S.filter((x) => was == null || Math.abs(x.at - was) > 1), at = news.length > 1 ? (news.find((x) => x.raw === o.at) || news[0]).at : news.length ? news[0].at : was;
    const ride = sides.reduce((t, s) => { const x = its(s); if (!isWall(x)) return t; const v = [dot(sub(x.a, b.a), u), dot(sub(x.b, b.b), u)]; return Math.abs(v[0] - v[1]) < 1 && Math.abs(v[0]) > 1 ? t + v[0] : t; }, 0), v = unit(sub(w.b, w.a)); if (dot(u, v) < 0.5) continue;
    const L = dist(w.a, w.b), W = val(d, o, 'w', sc), want = (at + ride - dot(w.a, u)) / dot(u, v), to = Math.max(W / 2, Math.min(L - W / 2, want)), put = (n) => { d.elements[d.elements.indexOf(o)] = { ...o, ...n }; };
    const g = Math.abs(to - want) > 1 && walls().find((x) => { const s = dot(sub(along(w.a, v, want), x.a), v); return !base.elements.has(x.id) && !isOpen(x) && x.level === w.level && !x.bow && dot(sub(x.b, x.a), v) > 0 && ENDS.every((k) => Math.abs(cross(sub(x[k], w.a), v)) < TOUCH) && s > W / 2 - 1 && s < dist(x.a, x.b) - W / 2 + 1; }); if (g) { put({ wall: g.id, at: Math.round(dot(sub(along(w.a, v, want), g.a), v) * 10) / 10 }); continue; } // it stands in the piece that the other side cut off
    if (W > L || Math.abs(to - val(d, o, 'at', sc)) < 0.5) continue; if (Math.abs(to - want) > 1) notes.push(`${name(o.id)} moved ${Math.round(Math.abs(to - want))} mm to stay in ${name(o.wall)}`); put({ at: Math.round(to * 10) / 10 });
  }
  return [...notes, ...spacesAfter(d, base, sides)];
}
/** How many closed spaces the walls of a level make: pieces of wall less the points they join, for each group of walls that hangs together. */
export function closedSpaces(d, lv, sc = scopeOf(d)) {
  const S = sights(d, lv, sc); if (S.length > 1500) return null; const P = [], at = (p) => { let i = P.findIndex((q) => far(q, p) < 3); if (i < 0) { P.push(p); i = P.length - 1; } return i; }, E = new Set(), top = (i) => { while (up[i] !== i) i = up[i]; return i; };
  for (const s of S) { const L = dist(s.p, s.q), u = unit(sub(s.q, s.p)), cut = [0, L]; for (const x of S) { if (x === s) continue; for (const p of [x.p, x.q]) { const k = onSegment(p, s.p, s.q); if (k.d < 3) cut.push(k.t * L); } const v = sub(x.q, x.p), k = cross(u, v); if (Math.abs(k) < 1e-6) continue; const w = sub(x.p, s.p), t = cross(w, v) / k, y = cross(w, u) / k; if (t > 0 && t < L && y > 0 && y < 1) cut.push(t); } cut.sort((a, b) => a - b); let i = at(s.p); for (const t of cut) { const j = at(along(s.p, u, t)); if (j !== i) E.add(i < j ? `${i},${j}` : `${j},${i}`); i = j; } }
  const up = P.map((_, i) => i); let parts = P.length; for (const e of E) { const [a, b] = e.split(',').map((i) => top(+i)); if (a !== b) { up[a] = b; parts--; } } return E.size - P.length + parts;
}
/** Names go where their rooms went, and what is open that was closed is said. */
function spacesAfter(d, base, sides) {
  const sc = scopeOf(d), notes = [], sight = new Map(), see = (D, key, lv, c) => { const k = `${key}|${lv}`; if (!sight.has(k)) sight.set(k, sights(D, lv, c)); return sight.get(k); }, docs = sides.map((s) => ({ ...s.doc, rooms: [...s.m.rooms.values()].map((r) => ({ ...r })) })); for (const D of docs) pinNames(D);
  for (const [i, D] of docs.entries()) { const mine = d.rooms.filter((t) => { const r = D.rooms.find((x) => x.id === t.id); if (!r) return false; const only = !docs[1 - i].rooms.some((x) => x.id === t.id); if (only || far(r.at, t.at) < 1) { t.walls = r.walls; return true; } return false; }).filter((t, k, l) => l.indexOf(t) === k && !t.done); followNames({ ...d, rooms: mine }, wallMarks(D)); for (const t of mine) t.done = true; } for (const t of d.rooms) delete t.done;
  const round_ = d.rooms.map((t) => wallsRound(d, t.level, t.at, sc, see(d, 'd', t.level, sc))), lvName = (id) => d.levels.find((l) => l.id === id)?.name || id, was = (D, i, t) => { const r = D.rooms.find((x) => x.id === t.id); return r && wallsRound(D, r.level, r.at, sides[i].sc, see(D, i, r.level, sides[i].sc))?.join(); };
  d.rooms.forEach((t, i) => { const old = docs.map((D, k) => was(D, k, t)); if (!round_[i]) { if (old.some(Boolean)) notes.push(`${t.name} on ${lvName(t.level)} is no longer closed all round`); return; } d.rooms.forEach((q, j) => { if (j <= i || q.level !== t.level || round_[j]?.join() !== round_[i].join()) return; const before = docs.map((D, k) => was(D, k, q)); if (docs.every((_, k) => !old[k] || old[k] !== before[k])) notes.push(`${t.name} and ${q.name} on ${lvName(t.level)} are one space now`); }); if (round_[i]) t.walls = round_[i]; });
  const B = { params: [...base.params.values()], builds: [...base.builds.values()], levels: d.levels, elements: [...base.elements.values()] }, has = (D, lv) => D.elements.some((e) => isWall(e) && e.level === lv);
  for (const l of sortedLevels(d)) { const D = [d, ...docs, B], n = D.map((x) => (has(x, l.id) ? closedSpaces(x, l.id) : 0)); if (n.includes(null)) continue; const want = n[1] + n[2] - n[3]; if (n[0] < want) notes.push(`${l.name} has ${n[0]} closed ${n[0] === 1 ? 'space' : 'spaces'} where the two together should have ${want}. Look for a wall that no longer reaches another`); }
  return notes;
}
