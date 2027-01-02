// Working on the thing itself: handles, sizes, the row beside a part, the menu at the cursor, offers, shortcuts and habits, wired to the
// page. app.js owns the document; everything here goes through its commit() and preview().
import { applyOps, OpError, TYPES, usualOf, defOf, ridingAlong } from './doc.js';
import { resolve } from './resolve.js';
import { snap } from './snap.js';
import { readSize, readAs, mostOf, RUN } from './size.js';
import { bounds, inside, dist, onSegment } from './geom.js';
import { gripsOf, ofRoom, clearOf } from './grips.js';
import { createOnThing } from './kit/onthing.js';
import { openKeypad, closeKeypad, keypadOpen } from './kit/keypad.js';
import { openMenu, closeMenu, menuOpen } from './kit/cursormenu.js';
import { createGestures } from './kit/gestures.js';
import { createHabits } from './kit/habits.js';
import { createActions } from './actions.js';
import { createBeside } from './beside.js';
import { createBar } from './bar.js';
import { offerAfter, planOf } from './nudge.js';
import { keyOf, showKey } from './keys.js';
import { TOOLS, onControl } from './tools.js';
import { sayLine, valuesOf } from './learned.js';
import { icon } from './icons.js';

const coarse = () => matchMedia('(pointer: coarse)').matches, small = () => innerWidth < 900;
/** ctx: { S, view, wasm, h, ib, blip, say, hint (a word on how to go on, not said over a question), commit, preview, select, undo, redo, level, len, middle, dialog, field, sizeInput, store, tools(), togglePlan, goLevel, toLevel(id): takes a level in hand, roofs, refresh, remove, extras, cfg, looking, clear(): the free part of the window over a card, named(): where the room names stand } */
export function createSurface(ctx) {
  const { S, view, h, blip, say, commit, select } = ctx, T = () => ctx.tools(), G = () => (S.doc.units === 'ft' ? 25.4 : 50), z = () => ctx.level().elev; let last = null, prev = null, space = 0, busy = false, moving = false, fresh = [], clip = null, dup = null, trying = null;
  const habits = createHabits({ get: () => ctx.store.get('habits', null), set: (v) => ctx.store.set('habits', v) }), did = (id) => { habits.did(id, prev); prev = id; };
  const layer = createOnThing($('#hands'), { project: (p) => view.toScreen(p), onGrip: (g, phase, e) => { closeMenu(); T().pick.grip(g, phase, e); }, onSize: typeSize, clear: () => { const r = ctx.clear(), k = r && $('#near:not([hidden])')?.offsetHeight; return r && { ...r, bottom: r.bottom - (k ? k + 8 : 0) }; }, avoid: () => (S.plan ? ctx.named() : []) }); function $(s) { return document.querySelector(s); }

  // ── what is worked on
  /** The picked thing as actions see it. With `at`, the plan point a menu was opened at. */
  function target(p = last?.p) {
    const list = S.sel.map((id) => S.model.byId.get(id)).filter(Boolean), base = { p, list, ids: list.map((o) => o.id), lv: ctx.level() }; if (list.length > 1) return { ...base, kind: 'parts' }; if (list.length) { const o = list[0], k = o.type === 'wall' && p ? o.path.near(p) : null; return { ...base, kind: 'part', o, lv: o.lv || o.host?.lv || base.lv, at: k && k.d < Math.max(o.t, 600) ? k.s : undefined }; }
    if (S.room) { const lv = S.model.level(S.room.level) || base.lv, room = lv.rooms.find((r) => inside(S.room.at, r.poly)) || S.room; return { ...base, kind: 'room', room, lv, p: p && inside(p, room.poly) ? p : null }; } return { ...base, kind: 'empty' };
  }
  const ready = () => S.page === 'model' && T() && !ctx.looking();
  function live() { // handles and sizes of what is picked, read from the building as it is on screen now
    if (!ready() || T().tool !== 'select') { layer.set({}); return; } const c = target(), opt = { plan: S.plan, stack: ctx.cfg.stack }; let g = { grips: [], sizes: [] }; if (c.kind === 'part') g = gripsOf(c.o, opt); else if (c.kind === 'room') g = ofRoom(c.room, c.lv, opt);
    layer.set({ grips: g.grips, sizes: g.sizes.map((s) => ({ ...s, text: ctx.len(s.value), fixed: !s.set })) });
  }
  function refresh() { if (!T()) return; if (S.page !== 'model') { beside.drop(); bar.close(); } live(); const c = ready() && T().tool === 'select' ? target() : null; beside.show(c && c.kind !== 'empty' && !busy && !T().mode.multi ? c : null); bar.mark(); }
  function boxOnScreen(c) {
    const pts = []; if (c.kind === 'room') pts.push(...c.room.poly.map((p) => [...p, c.lv.elev])); else for (const b of S.bodies) if (S.sel.includes(b.id)) for (const x of [0, 1]) for (const y of [0, 1]) for (const k of S.plan ? [0] : [0, 1]) pts.push([[b.bbox.min, b.bbox.max][x][0], [b.bbox.min, b.bbox.max][y][1], [b.bbox.min, b.bbox.max][k][2]]); if (!pts.length) return null; const q = pts.map((p) => view.toScreen(p)), X = q.map((p) => p[0]), Y = q.map((p) => p[1]);
    for (const id of layer.ids()) { const a = layer.at(id); if (a && !layer.el(id).hidden) { X.push(a[0]); Y.push(a[1]); } } return { x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y), gap: 24 };
  }

  // ── typing a size where it stands
  /** The most a size on a part can be: that of its field, where the size is one. */
  const sizeCap = (s) => { const o = S.sel.length === 1 && S.model.byId.get(S.sel[0]), k = { w: 'w', d: 'd', h: 'h', sill: 'sill' }[s.id]; return o && k ? mostOf(o.type, k) : RUN; };
  function typeSize(s, el) {
    const r = el.getBoundingClientRect(), touch = coarse(), most = sizeCap(s), read = (t) => { try { return readSize(t, S.doc, most).mm; } catch (_) { return NaN; } }, ops = (t, end) => { const v = read(t); if (!Number.isFinite(v) || (v <= 0 && s.id !== 'before' && s.id !== 'after')) return null; const o = s.set(v, end); return o && o.filter(Boolean); }, sel = [...S.sel], room = S.room;
    openKeypad({ x: r.left + r.width / 2, y: r.top + r.height / 2, value: ctx.len(s.value).replace(/ m$/, ''), label: s.label, touch, units: S.doc.units, ends: s.ends, blip, onTry: (t, end) => { const o = ops(t, end); return !!o && (Math.abs(read(t) - s.value) < 0.5 || ctx.preview(o, true)); }, onDone: (t, end) => { const o = ops(t, end); if (!o) return false; if (Math.abs(read(t) - s.value) < 0.5) return true; ctx.preview(null); const done = commit(o); if (done) { if (sel.length) select(sel); else if (room) roomAgain(room); const how = readAs(t, S.doc, S.doc.units, most); if (how) say(how); } return !!done; }, onClose: () => { ctx.preview(null); live(); } });
  }
  const roomAgain = (room) => { const l = S.model.level(room.level), r = l?.rooms.find((x) => inside(room.at, x.poly)); if (r) select([], r); }, selectRoomAt = (p) => { const r = ctx.level().rooms.find((x) => inside(p, x.poly)); if (r) select([], r); };

  // ── the menu at the cursor
  const FIXED = ['Cut and join', 'Add', 'Change', 'Edit', 'View', 'Help'];
  function menu(c, x, y, touch = false) {
    closeKeypad(); beside.closed(); const A = actions, item = (a) => ({ id: a.id, label: A.label(a, c), html: A.icon(a), key: touch ? '' : showKey(a.key), danger: a.danger, run: () => A.run(a, c) }), all = A.for(c), usual = c.kind === 'empty' ? [] : habits.rank(all, prev, (a) => a.id).filter((a) => habits.score(a.id, prev) > 0).slice(0, 3), left = all.filter((a) => !usual.includes(a)), looks = A.looks(c), groups = [...looks, ...(usual.length ? [{ label: 'Usual', items: usual.map(item) }] : [])];
    for (const g of FIXED) { const l = left.filter((a) => a.group === g); if (l.length) groups.push({ items: l.map(item) }); if (g === 'Change') { const m = left.filter((a) => a.group === 'Arrange'); if (m.length) groups.push({ items: [{ id: 'arrange', label: 'Arrange', html: icon('move'), more: () => [{ items: m.map(item) }] }] }); } }
    const title = c.kind === 'part' ? c.o.name || TYPES[c.o.type].label : c.kind === 'parts' ? `${c.list.length} parts` : c.kind === 'room' ? c.room.name : ''; openMenu({ x, y, title, groups, touch, blip, onClose: () => beside.place(), unpeek: () => { ctx.preview(null); live(); } }); beside.place();
  }
  /** What a tap at a screen point means. In plan an opening is picked by the gap it makes in its wall, not only by its leaf. */
  function pickAt(x, y) {
    if (S.plan) { const lv = ctx.level(), p = view.onPlane(x, y, lv.elev + 1200), tol = coarse() ? 12 : 5; if (p) { const near = tol * view.mmPerPx([...p, lv.elev]); let best = null; for (const w of lv.walls) for (const o of w.openings) { const k = w.path.near(p), s = Math.abs(k.s - o.at) - o.w / 2, d = k.d - w.t / 2; if (s < near / 2 && d < near && (!best || k.d < best.d)) best = { d: k.d, o }; } if (best) return { id: best.o.id, key: '', role: best.o.type, el: best.o, point: [...p, lv.elev + 1200], normal: [0, 0, 1], dist: 0 }; } }
    const h = view.pick(x, y, (b) => !S.plan || b.role !== 'slab'); return h && S.model.byId.has(h.id) ? h : null;
  }
  /** Opened on the canvas: what is under the point is picked first, as anywhere else. */
  function menuAt(e, touch) {
    if (S.page !== 'model' || ctx.looking()) return false; const t = T(); if (t.busy()) { t.cancel(); return true; } if (t.tool !== 'select') t.set('select'); const hit = pickAt(e.clientX, e.clientY), o = hit && S.model.byId.get(hit.id), r = roomAt(e, hit), p = hit && !S.plan && !r ? hit.point.slice(0, 2) : view.onPlane(e.clientX, e.clientY, z()); last = { x: e.clientX, y: e.clientY, p, touch };
    if (r) select([], r); else if (o) { const id = o.of || o.id; if (!S.sel.includes(id)) ctx.tapped(id, false, null); } else select([]); blip(600); menu(target(p), e.clientX, e.clientY, touch); return true;
  }
  function roomAt(e, hit) { const L = ctx.level(); if (S.plan) { if (hit) return null; const p = view.onPlane(e.clientX, e.clientY, L.elev); return (p && L.rooms.find((r) => inside(p, r.poly) && !r.holes.some((q) => inside(p, q)))) || null; } if (hit && (hit.role !== 'slab' || hit.normal[2] < 0.9)) return null; const lv = hit ? hit.el.lv : L, p = hit ? hit.point : view.onPlane(e.clientX, e.clientY, L.elev); return (p && lv?.rooms.find((r) => inside(p, r.poly))) || null; }

  // ── offers
  function picture(model, o) { // a small plan, north up
    const b = o.frame || o.box, w = Math.max(b.max[0] - b.min[0], 1), k = Math.max(b.max[1] - b.min[1], 1), s = Math.min(80 / w, 54 / k), X = (p) => ((p[0] - (b.min[0] + b.max[0]) / 2) * s + 48).toFixed(1), Y = (p) => (32 - (p[1] - (b.min[1] + b.max[1]) / 2) * s).toFixed(1), path = (l) => l.map((q) => 'M' + q.map((p) => X(p) + ' ' + Y(p)).join('L') + 'Z').join(''), d = planOf(model, o.level); return `<svg class="plan" viewBox="0 0 96 64" aria-hidden="true"><path class="r" d="${path(d.rooms)}"/><path class="w" d="${path(d.walls)}"/></svg>`;
  }
  function dressed(o, base) { const out = []; for (const c of o.choices) { try { const doc = c.ops.length ? applyOps(base, c.ops, { actor: 'user' }).doc : base; out.push({ ...c, picture: picture(resolve(doc, ctx.wasm), o) }); } catch (e) { if (!(e instanceof OpError)) throw e; } } const like = habits.likes(o.id), i = out.findIndex((c) => c.id === like); if (i > 0) out.unshift(...out.splice(i, 1)); return { ...o, base, choices: out, taken: null }; }
  function propose(o) { if (!o) return; const d = dressed(o, S.doc); if (d.choices.length > 1) beside.propose(d); }
  function take(o, c) { // each choice starts again from the building before the offer, so they can be tried one after another
    trying = o; if (o.taken) { ctx.undo(true); if (o.up) ctx.toLevel(o.level); } o.taken = o.up = null; if (c.ops.length) { const had = new Set(S.doc.levels.map((l) => l.id)); if (commit(c.ops)) { o.taken = c.id; o.up = S.doc.levels.find((l) => !had.has(l.id))?.id; if (o.up) ctx.toLevel(o.up); } } o.said = c.id; trying = null; const at = o.at; if (o.id === 'overlap') { const r = ctx.level().rooms.find((x) => inside(at, x.poly)); select([], r || null); } if (!c.ops.length) setAside(); else live();
  }
  function setAside() { const o = beside.offer; if (o?.said) { habits.chose(o.id, o.said); o.said = null; } beside.fold(); }
  /** The building changed by some other step: the person has carried on. */
  function stepped(back) { if (trying) return; const o = beside.offer; if (!o) return; if (back && o.taken) { o.taken = o.said = null; beside.again(); return; } if (o.said) habits.chose(o.id, o.said); if (o.taken || o.id !== 'overlap') beside.drop(); else { beside.fold(); const d = dressed(o, S.doc); if (d.choices.length > 1 && o.choices.length) Object.assign(o, { base: d.base, choices: d.choices, taken: null, said: null }); else beside.drop(); } }

  // ── what was just made, and what it settles to
  function settle() { for (const id of fresh) { const o = S.kept?.byId.get(id), v = o && valuesOf(o); if (v) habits.settled(o.type, v); } fresh = []; }
  function made(ids, more = {}) {
    if (fresh.length) settle(); const kinds = new Set(), one = ids.filter((i) => { const o = S.model.byId.get(i); if (!o || (o.type === 'wall' && kinds.has('wall' + o.outer.length))) return false; kinds.add(o.type === 'wall' ? 'wall' + o.outer.length : i); return true; }); fresh = one; if (more.keep) { offerFor(ids, more); return; }
    if (more.pts) { const c = more.pts.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]), r = ctx.level().rooms.find((x) => inside(c, x.poly)); select([], r || null); } else if (more.closed) { const q = S.model.byId.get(ids[0]), r = q && q.lv.rooms.find((x) => dist(x.at, q.mid) < 1e9 && ids.every((i) => { const w = S.model.byId.get(i); return w && x.poly.some((p) => onSegment(p, w.a, w.b).d < w.t); })); if (r) select([], r); else select(ids); } else select(ids.filter((i) => { const o = S.model.byId.get(i); return o && !(o.host && ids.includes(o.host.id)); })); offerFor(ids, more);
  }
  function offerFor(ids, more) { const o = offerAfter({ before: more.before, doc: S.doc, model: S.model, level: S.level, pts: more.pts, ids, redo: more.redo }); if (o) propose(o); }

  // ── copies
  const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  function duplicate(c) {
    const o = c.o; if (o?.host) { const w = o.host, tryAt = [o.at + o.w + 300, o.at - o.w - 300, o.at + o.w + 60, o.at - o.w - 60], free = tryAt.find((at) => { const [lo, hi] = clearOf({ ...o, id: '', at }); return at - o.w / 2 >= lo - 1 && at + o.w / 2 <= hi + 1; }); if (free == null) return say('There is no room for another in this wall', true); const { id, locked, name, group, mark, ...spec } = o.src, r = commit([{ op: 'add', ...spec, at: Math.round(free) }]); if (r) { fresh = []; select(r); } return r; }
    const again = dup && same(dup.ids, c.ids), step = G() * (S.doc.units === 'ft' ? 24 : 20), by = again ? dup.by : o?.type === 'wall' ? [o.n[0] * step, o.n[1] * step].map(Math.round) : [step, 0], r = commit([{ op: 'copy', ids: c.ids, by }]); if (!r) return null; const on = r.filter((i) => { const x = S.model.byId.get(i); return x && !(x.host && r.includes(x.host.id)); }); dup = { ids: on, by }; select(on); return r;
  }
  const movedBy = (by, copied) => { if (!by) return; if (copied) dup = { ids: [...S.sel], by }; else if (dup && same(dup.ids, S.sel)) dup.by = [dup.by[0] + by[0], dup.by[1] + by[1]]; };
  function take2(c, cut) { const src = c.list.map((o) => o.src), more = S.doc.elements.filter((e) => TYPES[e.type].host && src.some((w) => w.id === e.wall) && !src.includes(e)), parts = [...src, ...ridingAlong(S.doc, src), ...more], P = parts.flatMap((e) => [e.a, e.b, Array.isArray(e.at) ? e.at : null, ...(e.pts || [])].filter(Boolean)), b = P.length ? bounds(P) : null; clip = { parts: JSON.parse(JSON.stringify(parts)), builds: S.doc.builds.filter((x) => parts.some((e) => e.build === x.id)), rooms: S.model.levels.flatMap((l) => l.rooms).filter((q) => q.tag && q.walls.every((i) => parts.some((e) => e.id === i))).map((q) => ({ name: q.name, use: q.use, at: q.tag.at, walls: q.walls, level: q.level })), c: b && [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2], n: 0 }; if (cut) { if (commit([{ op: 'remove', ids: c.ids }])) say('Cut. Paste puts it where the pointer is', false, true); } else { blip(720); say('Copied. Paste puts it where the pointer is'); } }
  function paste(c) {
    if (!clip) return say('Nothing is copied yet', true); clip.n++; const p = last?.p || c?.p, g = (v) => Math.round(v / G()) * G(); if (!clip.c) { const o = clip.parts[0], hit = p && ctx.level().walls.map((w) => ({ w, k: w.path.near(p) })).filter((x) => x.k.d < Math.max(600, x.w.t)).sort((a, b) => a.k.d - b.k.d)[0], w = hit?.w || S.model.byId.get(o.wall); if (!w) return say('Point at a wall to paste it in', true); const W = S.model.byId.get(o.id)?.w || (typeof o.w === 'number' ? o.w : 900), want = hit ? hit.k.s : w.len / 2, [lo, hi] = clearOf({ id: '', host: w, at: want, w: W, z0: w.z0, z1: w.z0 + 2000 }), r = commit([{ op: 'paste', parts: clip.parts.slice(0, 1), builds: clip.builds, wall: w.src.id, at: Math.round(Math.max(lo + W / 2, Math.min(hi - W / 2, want))) }]); if (r) select(r); return r; }
    const by = p ? [g(p[0] - clip.c[0]), g(p[1] - clip.c[1])] : [G() * 10 * clip.n, -G() * 10 * clip.n], r = commit([{ op: 'paste', parts: clip.parts, builds: clip.builds, rooms: clip.rooms, by, level: S.level }]); if (r) select(r.filter((i) => { const x = S.model.byId.get(i); return x && !(x.host && r.includes(x.host.id)); })); return r;
  }
  function nudge(dx, dy, big) { const s = (S.doc.units === 'ft' ? 12.7 : 10) * (big ? 10 : 1), c = target(), v = [dx * s, dy * s]; if (c.kind === 'room' || c.kind === 'empty' || c.list.some((o) => o.locked)) return false; const o = c.o; let ops; if (o?.host) ops = [{ op: 'set', id: o.id, set: { at: Math.round((o.at + v[0] * o.u[0] + v[1] * o.u[1]) * 10) / 10 } }]; else if (o?.type === 'wall') { const by = v[0] * o.n[0] + v[1] * o.n[1]; if (Math.abs(by) < s / 2) return false; ops = [{ op: 'push', id: o.id, face: 'left', by, stack: ctx.cfg.stack }]; } else ops = [{ op: 'move', ids: c.ids, by: v }]; return !!commit(ops, { quiet: true }); }

  // ── going in and out
  let within = null; function goIn() { const c = target(); if (c.kind === 'parts' && c.list.every((o) => o.src.group && o.src.group === c.list[0].src.group)) { within = c.list[0].src.group; const p = last?.p, near = p && c.list.map((o) => [o, Math.min(...(o.poly || o.pts || [o.at || o.a]).filter(Boolean).map((q) => dist(p, q)))]).sort((a, b) => a[1] - b[1])[0][0]; select([(near || c.list[0]).id]); blip(780); return true; } if (c.kind === 'room') { const a = actions.get('floor'); if (actions.fits(a, c)) { a.run(c); blip(780); return true; } } if (c.kind === 'part') { ctx.details(true); return true; } return false; }
  function goOut() { if (within) { const g = S.doc.elements.filter((e) => e.group === within).map((e) => e.id); within = null; if (g.length) { select(g); blip(520); return true; } } return false; }

  const app = {
    defOf: (t, k) => defOf(t, k, S.doc.units), h, ib: ctx.ib, blip, dialog: ctx.dialog, el: $('#tools'), tools: T, target, menu, preview: ctx.preview, commit, live, did, rank: (l) => habits.rank(l, prev, (a) => a.id), boxOnScreen, toScreen: (p) => view.toScreen([p[0], p[1], z()]), take, setAside, extras: ctx.extras, tip: ctx.tip,
    offerBox: (o) => { const b = o.box, q = [[b.min[0], b.min[1]], [b.max[0], b.min[1]], [b.max[0], b.max[1]], [b.min[0], b.max[1]]].map((p) => view.toScreen([...p, z()])), X = q.map((p) => p[0]), Y = q.map((p) => p[1]); return { x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y) }; }, tryOn: (o, c) => { if (!c) { ctx.preview(null); live(); return; } ctx.preview(c.ops, true, o.base); live(); },
    say, hint: ctx.hint, select, clear: ctx.clear, model: () => S.model, middle: ctx.middle, grid: G, start: (t) => T().sizeOf(t), openingAt: (t, w, at, side) => T().opening(t, w, at, side), innerWall: () => habits.usual('wall', 'inner') || usualOf(S.doc.units).inner, outerWall: () => habits.usual('wall', 'outer') || defOf('wall', 't', S.doc.units), duplicate, clip: take2, hasClip: () => !!clip, paste, begin: (t, ids) => T().begin(t, ids), pickMore: () => { T().mode.multi = true; ctx.refresh(); say('Tap parts to add them or take them out'); }, remove: ctx.remove, parts: ctx.parts, details: ctx.details, nameRoom: ctx.nameRoom, selectRoomAt, offer: offerFor, wallType: ctx.wallType, startAt: (t, p) => { T().startAt(t, p); }, selectAll: () => { if (T().tool !== 'select' || T().busy()) T().set('select'); select(S.kept.items.filter((o) => !o.of && !o.auto && !o.host && !o.around && o.type !== 'repeat' && (o.lv?.id || o.level) === S.level && !o.empty).map((o) => o.id)); }, plan: () => S.plan, togglePlan: ctx.togglePlan, frame: (sel) => view.frame(sel && S.sel.length ? new Set(S.sel) : null), roofs: ctx.roofs, goLevel: ctx.goLevel, undo: () => ctx.undo(), redo: () => ctx.redo(), find: () => bar.find(coarse() ? undefined : $('#addb')), keys: () => bar.keys(),
  };
  const actions = (app.actions = createActions(app)), beside = createBeside(app), bar = createBar(app);

  // ── pointer, touch and keys
  createGestures(view.el, {
    hold(e) { const t = T(); if (S.page !== 'model') return false; if (t.tool === 'select' ? !t.pick.pressing() : t.busy()) return false; t.pick.abandon(); t.letGo(); return menuAt(e, true); }, fingers(n) { if (S.page !== 'model' || ctx.looking()) return; if (n === 2) ctx.undo(); else if (n === 3) ctx.redo(); }, twice() { if (S.page === 'model' && T().tool === 'select') goIn(); },
  }); let right = null;
  view.el.addEventListener('pointerdown', (e) => { closeKeypad(); if (e.button === 2) right = [e.clientX, e.clientY]; }); view.el.addEventListener('pointerup', (e) => { if (last) last.down = false; if (e.button === 2 && right && Math.hypot(e.clientX - right[0], e.clientY - right[1]) < 5) menuAt(e); right = null; }); view.el.addEventListener('contextmenu', (e) => { if (e.button === 0 && e.ctrlKey) { T().letGo(); menuAt(e); } });
  const pointer = (e) => { last = { down: !!e.buttons, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', p: view.onPlane(e.clientX, e.clientY, z()) }; }, ARROW = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };
  /** Returns true when the key was one of ours. */
  function key(e) {
    const t = T(), k = keyOf(e); if (S.page !== 'model') return false; if (menuOpen() || keypadOpen()) return true; if ((e.key === 'Enter' || e.key === ' ') && !t.typing && onControl(e.target)) return false; /* that press is the button's own */ if (e.key === ' ' && t.tool === 'select') { if (!space) space = 1; return true; } if (t.tool !== 'select' || t.busy()) { if (!e.ctrlKey && !e.metaKey && t.key(e)) return true; } else if (k === 'esc') { if (beside.offer) { setAside(); return true; } if (S.details) { ctx.details(false); return true; } if (goOut()) return true; if (S.sel.length || S.room || S.list) { select([]); return true; } return false; }
    if (t.tool === 'select' && t.key(e)) return true; if (k === 'enter') return goIn(); if (k === 'shift+enter') return goOut(); const a = ARROW[k.replace('shift+', '')]; if (a && (S.sel.length || S.room)) { nudge(...a, e.shiftKey); return true; } if (k === 'mod+y') { ctx.redo(); return true; }
    const c = target(), hit = actions.all.find((x) => x.key === k && (x.any || actions.fits(x, c))); if (hit && !(hit.tool && !S.sel.length)) { actions.run(hit, c); return true; } if (/^(mod|shift|alt)\+/.test(k)) return false; const tool = TOOLS.find((x) => x[2].toLowerCase() === k); if (tool) { t.set(tool[0]); did(tool[0]); return true; } if (k === 'z') { app.frame(); return true; } return false;
  }
  addEventListener('keyup', (e) => { if (e.key !== ' ' || !space) return; const tap = space === 1; space = 0; if (tap && T().tool === 'select' && S.page === 'model') { const a = actions.get('turn'), c = target(); if (actions.fits(a, c)) actions.run(a, c); } });

  // ── what it has learned
  function learned() {
    const names = (id) => { const t = TOOLS.find((x) => x[0] === id), a = actions.get(id); return t ? t[1] : a ? (typeof a.label === 'string' ? a.label : { look: 'Next shape', curve: 'Bend a wall', joinroom: 'Join rooms', lock: 'Lock' }[id] || id) : id.startsWith('look.') ? `Shape of a ${id.slice(5)}` : id; };
    ctx.dialog('What Build has learned', (d) => { const L = habits.lines().filter((l) => l.fixed || l.value !== TYPES[l.about]?.fields[l.field]?.def).map((l) => ({ ...sayLine(l, { name: names }), l })), again = () => learned(); return [ctx.field('Learn from how I work', h('button', { type: 'button', role: 'switch', className: 'sw only', 'aria-checked': habits.on, on: { click: () => { habits.on = !habits.on; again(); } } }, h('i')), 'New parts start with the sizes and shapes you settle on, and the menu puts your usual next steps first. It is counted in this browser only. It is not in your project, its history or its files'), ...(L.length ? L.map((x) => h('div', { className: 'lrn' }, h('span', { text: x.text }), x.edit ? ctx.sizeInput(x.l.value, (v) => { if (!(v > 0)) return false; habits.fix(x.id, v); again(); return true; }, { plain: true, most: mostOf(x.l.about, /^(inner|outer)$/.test(x.l.field) ? 't' : x.l.field) }) : h('span'), ctx.ib('close', 'Forget this', () => { habits.forget(x.id); blip(480); again(); }))) : [h('p', { className: 'dim', text: habits.on ? 'Nothing yet. It takes three of a kind before something counts as a habit' : 'It is off' })]), L.length > 0 && h('p', {}, h('button', { className: 'btn danger', text: 'Forget all of it', on: { click: () => { habits.clear(); again(); } } }))]; });
  }
  return {
    last: () => last, refresh, live, made, stepped, settle, did, habits, learned, actions, bar, beside, layer, target, menuAt, key, goOut, roomAt, propose, frame() { layer.place(); beside.place(); }, inside: () => within, leave: () => { within = null; }, picked(ids) { if (fresh.length && !fresh.some((i) => ids.includes(i))) settle(); if (within && !(ids.length && ids.every((i) => S.doc.elements.find((e) => e.id === i)?.group === within))) within = null; closeKeypad(); },
    hooks: { // what the drawing tools and the picker need
      grid: G, len: ctx.len, pickAt, space: () => { if (space) space = 2; return !!space; }, onModel: () => S.page === 'model', /** Whether parts may be worked on: not on the Sky page, which only turns the view, nor while another version is looked at. */ editing: () => S.page === 'model' && !ctx.looking(), looking: ctx.looking, live, act: (id) => { const a = actions.get(id), c = target(); if (actions.fits(a, c)) actions.run(a, c); }, tag: (t) => beside.tag(t), many: () => T().mode.multi, pointer, usual: (a, f) => habits.usual(a, f), made, trying: () => !!beside.offer || menuOpen(), movedBy,
      dragging(on) { busy = on; beside.hide(on); if (!on) refresh(); }, moving() { if (!moving) { moving = true; beside.hide(true); } }, moved() { moving = false; beside.hide(false); }, sweep: (s) => beside.sweep(s), hover(t) { if (!t || !ready() || t.o.type !== 'wall' || coarse() || small() || menuOpen() || S.sel.includes(t.o.id) || keypadOpen()) return beside.hover(null); beside.hover({ x: t.e.clientX, y: t.e.clientY, c: { kind: 'part', o: t.o, list: [t.o], ids: [t.o.id], lv: t.o.lv, p: t.p, at: t.o.path.near(t.p).s } }); },
      snapTo: (q, g) => { const l = S.kept.level(S.level) || S.kept.levels[0], keep = new Set(S.sel); return { walls: l.walls.filter((w) => !keep.has(w.id) || !g.id.startsWith('end')).filter((w) => !(g.id.startsWith('end') && (dist(w.a, g.at) < 2 || dist(w.b, g.at) < 2))), points: g.id.startsWith('end') ? l.walls.flatMap((w) => [w.a, w.b]).filter((p) => dist(p, g.at) > 5) : [], ghosts: [], grid: G(), tol: Math.min(400, 11 * view.mmPerPx([...q, z()])) }; }, below: () => { const l = S.kept.level(S.level), b = l && S.kept.levels[l.index - 1]; return b ? b.walls : []; }, crossed: (a, b) => { try { const n = applyOps(S.doc, [{ op: 'slice', level: S.level, a, b }], { actor: 'user' }).ids.length; return `${n} ${n > 1 ? 'parts' : 'part'}`; } catch (e) { return e instanceof OpError ? 'nothing yet' : ''; } },
    },
  };
}
