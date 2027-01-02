// The drawing tools: pointer and typing in, ops out. Every tool previews with the same ops it will commit, so what you see is what you get.
import { snap, faceOf } from './snap.js';
import { slideTo, fromCorners, openingOp as openAt, freeCorner } from './place.js';
import { fmtLen } from './drawings.js';
import { sub, add, mul, dot, unit, left, along, dist, onSegment, bounds, meet, mid, inside } from './geom.js';
import { TYPES, partName, defOf, usualOf } from './doc.js';
import { roomPts, roomSize, roomTo } from './room.js';
import { pathOf, bowThrough } from './path.js';
import { dormerFit } from './parts.js';
import { createPicker } from './picker.js';
import { mostOf, RUN, PLOT } from './size.js';
import { sizeWords } from './words.js';
import { openAir, stairWay, stairHits } from './resolve.js';

export const TOOLS = [
  ['select', 'Select', 'V', 'Tap a part, pull its handles, tap a size to type'], ['slice', 'Slice', 'S', 'Draw a line across what you want to cut'], ['push', 'Push / pull', 'P', 'Point at a face, drag it, or type a size'],
  ['wall', 'Wall', 'W', 'Tap from corner to corner, then Finish'], ['room', 'Room', 'R', 'Two opposite corners, or type its size, {}'],
  ['door', 'Door', 'D', 'Tap a wall'], ['window', 'Window', 'N', 'Tap a wall'], ['stair', 'Stair', 'T', 'Tap where it starts. Space turns it'], ['column', 'Column', 'C', 'Tap to place'], ['railing', 'Railing', 'G', 'Tap along its line, or tap a stair'],
  ['volume', 'Volume', 'B', 'Two corners, then its height'], ['slab', 'Floor', 'F', 'Follows the walls of this level'], ['roof', 'Roof', 'O', 'Sits on the walls of this level'], ['dormer', 'Dormer', 'Y', 'Tap a sloping roof'], ['tape', 'Measure', 'M', 'Two points'],
];

/** How the size of a room, a plot and an opening is typed, in the unit of the building. */
const LIKE = { room: { m: '4 x 3', mm: '4000 x 3000', ft: '12 x 10' }, plot: { m: '12 x 18', mm: '12000 x 18000', ft: '50 x 100' }, door: { m: '0.9 x 2.1', mm: '900 x 2100', ft: '36 x 80' }, window: { m: '1.5 x 1.2', mm: '1500 x 1200', ft: '5 x 4' } };
export const sizeLike = (t, units) => (LIKE[t] || LIKE.room)[units];

/**
 * app: { view, model(), level() (resolved), commit(ops, more) -> ids | null, preview(ops | null), say(msg, bad), select(ids), selection(), hud(state | null), units(), blip(), doc(), undo(), redo(), size(text) -> mm or throws, pair(text, most, star) -> [mm, mm] or null }
 */
/** Whether a key press belongs to a control on the page rather than to the tool in hand. */
export const onControl = (t) => !!t?.closest?.('button, a, summary, select, input, textarea, [role=button], [role=option], [role=tab], [role=menuitem]');
export function createTools(app) {
  const V = app.view; let tool = 'select', st = {}, hover = null, down = null, lastPush = null, typed = '', refused = '', penAt = -1e9; const fingers = new Set(), M = { shape: 'straight', build: '', face: 'centre', room: 'left', stair: 'straight', hand: 'left', t: 0, rail: 'bars', dormer: 'gable', n: 3, door: 'swing', size: { door: {}, window: {} }, multi: false, byHand: {}, keep: false }; // choices that stay with a tool
  const PK = createPicker(app); /** What one use of a tool made. The tool goes back to Select with it picked, unless it is being kept. */ const done = (ids, more = {}) => { const t = tool; if (!M.keep) set('select'); app.made(ids, { tool: t, keep: M.keep, ...more }); };
  const z = () => app.level().elev, L = (mm) => fmtLen(mm, app.units()), at3 = (p, h = z()) => [p[0], p[1], h + 5];
  const G = () => (app.units() === 'ft' ? 25.4 : 50); // sizes step by 50 mm, or by an inch
  const kept = () => app.kept().level(app.level().id) || app.level(), begun = () => [st.first, ...(st.pts || []).slice(0, -1)].filter(Boolean); // snapping looks at the building as it is kept, not at the preview under the pointer
  const ctx = (p, more = {}) => ({ walls: kept().walls, points: begun(), ghosts: belowEnds(), trace: app.trace(), grid: G(), tol: Math.min(400, 11 * V.mmPerPx([...p, z()])), ...more });
  const belowEnds = () => { const m = app.kept(), l = kept(), b = m.levels[l.index - 1]; return b ? b.walls.flatMap((w) => [w.a, w.b]) : []; };
  const pt = (e, more) => { const q = V.onPlane(e.clientX, e.clientY, st.z ?? z()); return q && snap(q, ctx(q, { free: e.altKey, ...more })); };
  const marks = (s) => { const r = 5 * V.mmPerPx([...s.p, z()]), h = st.z ?? z(), sq = [[-r, -r], [r, -r], [r, r], [-r, r]].map((d) => at3(add(s.p, d), h)); return [{ k: 'line', pts: sq, closed: true }, ...(s.guides || []).map(([a, b]) => ({ k: 'line', pts: [at3(a, h), at3(b, h)], dash: true }))]; };
  const KIND = { drawing: 'on the drawing', end: 'corner', middle: 'middle', wall: 'on the wall', 'lined up': 'lined up', square: 'square', grid: '' };
  const hud = (label, text, s) => app.hud({ label, text, kind: s ? KIND[s.kind] : '', typed });

  /** The push a typed size corrects: the last thing that happened to the building, or nothing. */
  const lately = () => (lastPush && lastPush.doc !== app.doc() ? (lastPush = null) : lastPush);
  function reset(keep) { st = keep || {}; typed = ''; app.preview(null); V.overlay([]); V.showFace(null); app.hud(null); app.opts(); }
  const HINT = { plot: 'Tap its corners, or type its size, {}', copy: 'Two points: from where to where', repeat: 'Two points: the step from one to the next', mirror: 'Tap where the mirror stands', scale: 'Tap both ends of a length you know, then type it', shift: 'Two points: from where to where' };
  /** Start a tool that works on something: the selection, or a drawing under the model. */
  function begin(t, on) { reset({ on }); tool = t; lastPush = null; V.el.style.cursor = 'crosshair'; V.nav(true); app.toolChanged(t, HINT[t]?.replace('{}', sizeLike(t, app.units()))); }
  /** The person's usual values become a tool's starting ones, unless they chose here by hand. */
  function usual(t) {
    const put = (k, about, f) => { const v = !M.byHand[k] && app.usual(about, f); if (v !== undefined && v !== false && v !== null) M[k] = v; }; if (t === 'wall' || t === 'room') { put('build', 'wall', 'build'); } if (t === 'door') put('door', 'door', 'kind'); if (t === 'stair') { put('stair', 'stair', 'kind'); put('hand', 'stair', 'turn'); } if (t === 'railing') put('rail', 'railing', 'kind'); if (t === 'dormer') put('dormer', 'dormer', 'kind');
    if (M.size[t]) for (const f of ['w', 'h', 'sill']) { const v = !M.byHand[t + f] && app.usual(t, f); if (typeof v === 'number') M.size[t][f] = v; }
  }
  const own = (t, fields) => Object.fromEntries(fields.map((f) => [f, app.usual(t, f)]).filter(([, v]) => v !== undefined));
  function set(t, keep = false) { M.keep = keep;
    if (t === 'slab' || t === 'roof') { reset(); tool = 'select'; V.nav(false); const l = app.level(), have = app.model().items.find((o) => o.type === t && o.level === l.id); if (have) { app.select([have.id]); app.say(`This level has a ${t === 'slab' ? 'floor' : 'roof'} already. It is selected`); } else cover(t, l); return app.toolChanged(tool); }
    ownHeight(); reset(); PK.abandon(); tool = t; lastPush = null; if (t !== 'select' && t !== 'push') app.select([]); usual(t); V.el.style.cursor = t === 'select' ? '' : 'crosshair'; V.nav(t !== 'select'); app.toolChanged(t);
  }
  /** A floor or a roof over what the walls of a level close in. Where the usual kind of roof cannot stand on them, the first that can. */
  function cover(t, l) {
    const what = t === 'slab' ? 'floor' : 'roof'; let on = l; while (t === 'slab' && on && !on.outline) on = app.model().levels[on.index - 1]; if (!on?.rooms.length) return app.say(`Draw a room first, or close the walls. The ${what} follows them`, true);
    const op = { op: 'add', type: t, level: l.id, ...own(t, t === 'roof' ? ['kind', 'pitch', 'overhang'] : ['t']) }, usual = op.kind || TYPES.roof.fields.kind.def; if (t === 'roof') op.kind = [usual, 'hip', 'flat'].find((kind) => app.preview([{ ...op, kind }], true)) || usual;
    const ids = app.commit([op]); if (!ids) return; app.made(ids, { tool: t }); if (t === 'roof' && op.kind !== usual) app.say(`A ${usual} roof does not fit this outline, so this one is ${op.kind === 'flat' ? 'flat' : `a ${op.kind} roof`}`);
  }
  /** The thickness of every new wall where it was chosen, by hand or with a wall type; else null. */
  const chosen = () => { const b = M.build && app.model().doc.builds.find((x) => x.id === M.build); return M.build === 'curtain' ? usualOf(app.units()).glass : M.build ? (b ? b.layers : app.builds[M.build].layers.map(([mat, t]) => ({ t }))).reduce((s, l) => s + l.t, 0) : M.t || null; };
  const usualT = (where) => { const v = app.usual('wall', where); return v > 0 ? v : where === 'inner' ? usualOf(app.units()).inner : defOf('wall', 't', app.units()); };
  /** Whether a line, or what is to one side of it (out), comes to stand in the open anywhere that no wall runs along it yet. */
  const inOpen = (path, out = [0, 0]) => { const l = kept(); for (let i = 0; i < 24; i++) { const p = path.at((i + 0.5) / 24 * path.len).p; if (!l.walls.some((w) => w.path.near(p).d < 2) && openAir(l, along(p, out, 300))) return true; } return false; };
  /** How thick a wall along a path is: as chosen, or as one outdoors or one between rooms is by where it comes to stand. */
  const lineT = (a, b, bow = 0) => chosen() || usualT(inOpen(pathOf(a, b, bow)) ? 'outer' : 'inner');
  /** The same for the sides of a room drawn from a to b: x0, x1, y0, y1. */
  const sidesT = (a, b) => { const t = chosen(), [x0, x1] = [a[0], b[0]].sort((p, q) => p - q), [y0, y1] = [a[1], b[1]].sort((p, q) => p - q); return [[[x0, y0], [x0, y1], [-1, 0]], [[x1, y0], [x1, y1], [1, 0]], [[x0, y0], [x1, y0], [0, -1]], [[x0, y1], [x1, y1], [0, 1]]].map(([p, q, out]) => t || usualT(inOpen(pathOf(p, q), out) ? 'outer' : 'inner')); };
  const wallLook = (t) => (M.build === 'curtain' ? { kind: 'curtain', t: usualOf(app.units()).glass } : M.build ? { build: M.build } : { t });
  /** The one thickness the tool draws with now, or 0 when it goes by where a wall stands. */
  const thick = () => chosen() || (kept().outline ? 0 : usualT('outer'));

  // ── openings slide along the wall under the pointer
  function onWall(e) {
    const h = V.pick(e.clientX, e.clientY, (b) => b.role === 'wall' && b.el.level === app.level().id), q = V.onPlane(e.clientX, e.clientY, z()); let w = h && app.model().byId.get(h.id), p = h ? h.point : q; if (!p) return null;
    if (!w && q) { const tol = 14 * V.mmPerPx([...q, z()]); w = app.level().walls.map((x) => [x, x.path.near(q).d - x.t / 2]).filter((x) => x[1] < tol).sort((a, b) => a[1] - b[1])[0]?.[0]; } if (!w) return null;
    const k = w.path.near(p), g = w.of && app.model().byId.get(w.of); return { w: g || w, s: k.s, side: k.side >= 0 ? 1 : -1 }; // on a repeated wall, its original gets the opening
  }
  function openingOp(e, type) {
    const k = onWall(e); if (!k) return null; const Z = M.size[type], W = Z.w ?? defOf(type, 'w', app.units()), { w, side } = k, at = slideTo(w, W, k.s, { step: G(), near: 10 * V.mmPerPx([...w.a, z()]), side });
    return { op: openAt(w, type, at, Z, { kind: M.door, side }), w, at, W, side };
  }

  /** A door or window as this tool would make it, at a place along a wall. */
  const sizeOf = (type) => { usual(type); return M.size[type] || {}; }, opening = (type, w, at, side) => { usual(type); return openAt(w, type, at, M.size[type], { kind: M.door, side }); };

  // ── push and pull
  function target(e) { // the face under the pointer and the op it stands for
    if (V.plan) { const t = sideInPlan(e); if (t) return t; }
    const h = V.pick(e.clientX, e.clientY, (b) => b.role !== 'glass'); if (!h) return null; let o = app.model().byId.get(h.id), n = h.normal, face = faceOf(o, n, h.point), s = 1; const src = (x) => (x.of && app.model().byId.get(x.of)) || x; if (o.type === 'stair' && h.role === 'railing') face = null;
    if (o.type === 'wall' && (face === 'start' || face === 'end' || face === 'top' || face === 'bottom')) { const w = o.openings.find((x) => Math.abs(dot(sub(h.point, x.c), x.u)) <= x.w / 2 + 3 && h.point[2] >= x.z0 - 3 && h.point[2] <= x.z1 + 3); if (w) { const d = dot(sub(h.point, w.c), w.u); o = w; s = -1; face = face === 'top' ? 'bottom' : face === 'bottom' ? 'top' : d < 0 ? 'start' : 'end'; } }
    if ((o.type === 'door' || o.type === 'window') && !face) { o = o.host; face = faceOf(o, n, h.point); }
    if (o.type === 'roof' && face === 'eave') { const l = Math.hypot(n[0], n[1]); if (l < 0.5) return { h, o, face: null }; n = [n[0] / l, n[1] / l, 0]; }
    if ((o.type === 'slab' || o.type === 'roof') && o.auto && face?.startsWith('edge')) { // the floor follows the walls: push the wall that made this edge
      const w = o.lv.walls.find((x) => x.outer.length && Math.abs(dot(sub(h.point, x.a), x.n)) < x.t / 2 + 20 && !x.path.arc && Math.abs(dot(x.n, n)) > 0.7 && onSegment(h.point, x.a, x.b).d < x.t); if (w) { face = dot(w.n, n) > 0 ? 'left' : 'right'; o = w; } }
    return { h, o: src(o), clone: !!o.of, face, n: mul3(n, s), p: h.point, clear: o.type === 'wall' && !o.path.arc && /left|right/.test(face) ? clearance(o, h.point, n) : null };
  }
  /** Looking straight down, a wall's side is an edge: the one the pointer is nearer to. */
  function sideInPlan(e) {
    const q = V.onPlane(e.clientX, e.clientY, z()); if (!q) return null; const tol = 8 * V.mmPerPx([...q, z()]), k = kept().walls.map((w) => ({ w, k: w.path.near(q) })).filter((x) => x.k.d < x.w.t / 2 + tol && x.k.s > 0 && x.k.s < x.w.len).sort((a, b) => a.k.d - a.w.t / 2 - b.k.d + b.w.t / 2)[0]; if (!k) return null;
    const { w } = k, l = dot(sub(q, k.k.p), k.k.n) >= 0, n2 = mul(k.k.n, l ? 1 : -1), p = along(k.k.p, n2, w.t / 2), o = (w.of && app.model().byId.get(w.of)) || w; return { h: { id: w.id, key: app.bodyKey(w.id, [...p, z() + 600], n2), el: w, point: [...p, z() + 600], normal: [...n2, 0] }, o, clone: !!w.of, face: l ? 'left' : 'right', n: [...n2, 0], p: [...p, z() + 600], clear: w.path.arc ? null : clearance(w, p, n2) };
  }
  /** From a point on a wall's side straight across to the next wall: the clear size of the room there. Null outdoors. */
  function clearance(o, p, n) { let best = null; for (const w of o.lv.walls) { if (w === o || w.path.arc || w.h < 1800) continue; const d = dot(n, w.n); if (Math.abs(d) < 0.999) continue; const q = along(p, n, dot(sub(w.a, p), w.n) / d), k = dot(sub(q, p), n) - w.t / 2, s = dot(sub(q, w.a), w.u); if (k > 50 && s > -1 && s < w.len + 1 && (best == null || k < best)) best = k; } return best; }
  const mul3 = (n, k) => n.map((v) => v * k);
  const measureOf = ({ o, face, clear }, by) => { if (o.type === 'wall' && /left|right/.test(face)) return clear == null ? null : clear - by; const q = { wall: { top: o.h, start: o.len, end: o.len }, door: { top: o.h, start: o.w, end: o.w }, window: { top: o.h, bottom: o.h, start: o.w, end: o.w }, column: { top: o.h, x: o.w, y: o.d }, volume: { top: o.h, bottom: o.h }, slab: { top: o.t, bottom: o.t }, roof: { top: o.t, eave: o.overhang }, stair: { left: o.w, right: o.w }, railing: { top: o.h } }[o.type]?.[face]; return q == null ? null : q + by * (o.type === 'column' && face !== 'top' || o.type === 'stair' ? 2 : 1); };
  function pushMove(e) {
    const { t } = st, d = V.alongLine(e.clientX, e.clientY, t.p, t.n); if (d == null) return; const g = e.altKey ? 1 : G(), whole = measureOf(t, 0), k = factor(t); let by = whole != null ? Math.round(((whole + d * k) / g)) * g / k - whole / k : Math.round(d / g) * g;
    if (t.o.type === 'wall' && !t.clone && !t.o.path.arc && /left|right/.test(t.face)) { const tol = 10 * V.mmPerPx(t.p); for (const w of [...kept().walls, ...belowWalls()]) if (w.id !== t.o.id && Math.abs(dot(w.u, t.o.n)) < 0.01) { const f = dot(sub(w.a, t.o.a), t.n); if (Math.abs(f - d) < tol) by = Math.round(f * 100) / 100; } } // line up with a parallel wall
    if (by === st.by) return; st.by = by; if (by) app.blip(520 + Math.max(-300, Math.min(500, by / 12)), 0.012);
    st.ok = by === 0 ? (app.preview(null), false) : app.preview([{ op: 'push', id: t.o.id, face: t.face, by, stack: app.stack() }]); showPush();
  }
  const belowWalls = () => { const b = app.kept().levels[kept().index - 1]; return b ? b.walls : []; };
  const factor = ({ o, face, clear }) => (o.type === 'column' && face !== 'top' || o.type === 'stair' ? 2 : clear != null ? -1 : 1);
  function showPush() { const { t, by } = st, m = measureOf(t, by || 0); hud(m == null ? 'By' : t.clear != null ? 'Room' : 'Size', m == null ? L(by || 0) : `${L(m)}  (${by >= 0 ? '+' : ''}${L(by || 0)})`); }
  function pushEnd() { const { t, by } = st; app.preview(null); V.showFace(null); if (by) { const op = { op: 'push', id: t.o.id, face: t.face, by, stack: app.stack() }; if (app.commit([op])) { lastPush = { op, t, doc: app.doc() }; app.select([t.o.id]); hud('Size', 'Type to correct it'); } } st = {}; typed = ''; if (!by) app.hud(null); V.controls.enabled = true; }

  // ── pointer
  function move(e, quiet = false) { // quiet: what does not fit there is not said while a size is typed, only when it is placed
    if (e.pointerType === 'mouse' || down || tool !== 'select') hover = e;
    app.pointer(e); if (tool === 'select') return PK.move(e); if (st.pushing) return pushMove(e);
    if (down && down.pan) return;
    switch (tool) {
      case 'push': { const t = target(e); if (t?.o && t.face && !t.o.locked) { V.showFace(t.h); hud(partName(t.o), faceWord(t.face)); } else { V.showFace(null); if (!lately()) app.hud(null); } st.t = t?.face ? t : null; break; }
      case 'wall': {
        if (st.to) { const q = V.onPlane(e.clientX, e.clientY, z()); if (!q) return; const b = Math.round(bowThrough(st.from, st.to, q) / G()) * G(); st.bow = b; V.overlay([{ k: 'line', pts: pathOf(st.from, st.to, b).pts().map((p) => at3(p)) }]); app.preview([curveOp()]); hud('Bows out', L(Math.abs(b)), null); break; }
        const s = pt(e, { from: st.from }); if (!s) return; st.s = s; V.overlay([...marks(s), ...(st.from ? [{ k: 'line', pts: [at3(st.from), at3(s.p)] }] : [])]); if (st.from) { const ok = dist(st.from, s.p) > 50; app.preview(ok ? wallOps(s.p) : null); hud('Length', L(dist(st.from, s.p)), s); } else hud('Start', KIND[s.kind], null); break; }
      case 'railing': {
        if (!st.pts) { const h = V.pick(e.clientX, e.clientY, (b) => b.el.type === 'stair'); st.stair = h ? h.el.of || h.el.id : null; if (st.stair) { V.overlay([]); hud('Railing', 'On this stair'); break; } }
        const s = pt(e, { from: st.pts?.at(-1) }); if (!s) return; st.s = s; V.overlay([...marks(s), ...(st.pts ? [{ k: 'line', pts: [...st.pts, s.p].map((p) => at3(p)) }] : [])]); if (st.pts && dist(st.pts.at(-1), s.p) > 50) { app.preview([railOp([...st.pts, s.p])]); hud('Length', L(dist(st.pts.at(-1), s.p)), s); } else hud('Start', KIND[s.kind], null); break; }
      case 'plot': { const s = pt(e, { from: st.pts?.at(-1) }); if (!s) return; st.s = s; V.overlay([...marks(s), ...(st.pts ? [{ k: 'line', pts: [...st.pts, s.p].map((p) => at3(p)) }] : [])]); hud(st.pts ? 'Length' : 'Corner', st.pts ? L(dist(st.pts.at(-1), s.p)) : KIND[s.kind], st.pts ? s : null); break; }
      case 'dormer': { const h = V.pick(e.clientX, e.clientY); if (h && st.op && !app.kept().byId.has(h.id)) break; const r = h && h.role === 'roof' && h.normal[2] > 0.1 && h.normal[2] < 0.995 ? h : null; if (!r) { app.preview(null); st.op = null; hud('Dormer', 'Point at a sloping roof'); return; } const at = r.point.slice(0, 2).map((v) => Math.round(v / 50) * 50), k = at.join(); if (k !== st.k) { st.k = k; st.op = { op: 'add', type: 'dormer', roof: r.id, at, kind: M.dormer }; st.fits = false; for (const h of [1500, 1200, 900, 700]) { st.op.h = h; if ((st.fits = app.preview([st.op], true))) break; } } hud('Dormer', st.fits ? 'Tap to place' : 'Does not fit here'); break; }
      case 'copy': case 'repeat': case 'shift': case 'scale': { const s = pt(e, { from: st.a, ...(tool === 'scale' || (tool === 'shift' && !st.a) ? { free: e.altKey, grid: 1, walls: [], points: st.on === 'ground' ? surveyed() : [], ghosts: [] } : tool === 'shift' ? { from: null, points: belowEnds() } : {}) }); if (!s) return; if (st.end) return; st.s = s; V.overlay([...marks(s), ...(st.a ? [{ k: 'line', pts: [at3(st.a), at3(s.p)] }] : [])]); if (!st.a) { hud('From', KIND[s.kind]); break; } const d = sub(s.p, st.a), on = Math.hypot(...d) > 20; if (tool !== 'scale') app.preview(on && st.on !== 'ground' ? [stepOp(d)] : null); hud(tool === 'scale' ? 'Now' : 'By', on ? `${L(dist(st.a, s.p))}   ${L(d[0])}, ${L(d[1])}` : '', s); break; }
      case 'mirror': { const s = pt(e); if (!s) return; st.s = s; const c = app.middle(st.on), d = sub(s.p, c), x = Math.abs(d[0]) >= Math.abs(d[1]); st.op = { op: 'copy', ids: st.on, mirror: x ? 'x' : 'y', about: s.p }; const far = 1e5; V.overlay([{ k: 'line', dash: true, pts: x ? [at3([s.p[0], c[1] - far]), at3([s.p[0], c[1] + far])] : [at3([c[0] - far, s.p[1]]), at3([c[0] + far, s.p[1]])] }]); app.preview([st.op]); hud('Mirror', KIND[s.kind], null); break; }
      case 'room': case 'volume': {
        if (st.high) { const d = V.alongLine(e.clientX, e.clientY, [...st.b, st.z ?? z()], [0, 0, 1]); if (d == null) break; st.h = Math.round(d / G()) * G(); if (Math.abs(st.h) >= 50) app.preview([volumeOp()]); hud('Height', L(st.h)); break; }
        if (!st.a && tool === 'volume') { const h = V.pick(e.clientX, e.clientY); st.z = h && h.normal[2] > 0.95 ? h.point[2] : undefined; }
        const s = pt(e); if (!s) return; st.s = s; if (!st.a) { V.overlay(marks(s)); hud('Corner', KIND[s.kind], null); break; }
        const r = rect(st.a, s.p); V.overlay([...marks(s), { k: 'line', pts: r.map((p) => at3(p, st.z ?? z())), closed: true }, { k: 'area', pts: r.map((p) => at3(p, st.z ?? z())) }]); const [w, h] = tool === 'room' ? roomSize(st.a, s.p, roomCtx(st.a, s.p)) : [0, 1].map((k) => Math.abs(s.p[k] - st.a[k])); hud(tool === 'room' && M.room === 'left' ? 'Inside' : 'Size', `${L(w)} × ${L(h)}`, s); break; }
      case 'door': case 'window': { const o = openingOp(e, tool); if (!o) { app.preview(null); app.hud({ label: TYPES[tool].label, text: 'Point at a wall', kind: '', typed }); st.op = null; return; } const k = o.w.id + o.at; if (st.k !== k) { st.k = k; st.op = app.preview([o.op], !!typed || quiet) ? o.op : null; } hud('From the corner', fromCorners(o.w, o.at, o.W, o.side).map(L).join('  /  ')); break; }
      case 'column': { const s = pt(e); if (!s) return; st.op = { op: 'add', type: 'column', level: app.level().id, at: s.p, ...own('column', ['w', 'd', 'shape']) }; V.overlay(marks(s)); app.preview([st.op]); hud('Column', KIND[s.kind], null); break; }
      case 'stair': { const s = pt(e); if (!s) return; st.op = { op: 'add', type: 'stair', level: app.level().id, at: s.p, dir: st.dir || 0, kind: M.stair, turn: M.hand, ...own('stair', ['w', 'tread']) }; V.overlay(marks(s)); app.preview([st.op]); hud('Stair', 'Space turns it', s); break; }
      case 'slice': { const s = pt(e, { from: st.a, grid: 10 }); if (!s) return; st.s = s; V.overlay([...marks(s), ...(st.a ? [{ k: 'line', pts: [at3(st.a), at3(s.p)] }] : [])]); hud(st.a ? 'Cuts' : 'From', st.a ? app.crossed(st.a, s.p) : 'One side of what you cut', s); break; }
      case 'tape': { if (st.kept) return showKept(); const s = pt(e); if (!s) return; st.s = s; V.overlay([...marks(s), ...(st.a ? [{ k: 'line', pts: [at3(st.a), at3(s.p)] }] : [])]); hud('Distance', st.a ? `${L(dist(st.a, s.p))}   ${L(Math.abs(s.p[0] - st.a[0]))} × ${L(Math.abs(s.p[1] - st.a[1]))}` : KIND[s.kind], null); break; }
    }
  }
  /** What was measured stays on the model, with its size, until the next press or Esc. */
  const showKept = () => { const [a, p] = st.kept; V.overlay([{ k: 'line', pts: [at3(a), at3(p)] }]); hud('Distance', `${L(dist(a, p))}   ${L(Math.abs(p[0] - a[0]))} × ${L(Math.abs(p[1] - a[1]))}`, null); };
  const faceWord = (f) => ({ left: 'side: moves the wall', right: 'side: moves the wall', top: 'top', bottom: 'bottom', start: 'end', end: 'end', eave: 'overhang', x: 'side', y: 'side' }[f] || 'edge');
  const rect = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
  /** The centre line of a wall drawn along a-b, when the drawn line is one of its faces. */
  const centre = (a, b, t) => { if (M.face === 'centre') return [a, b]; const n = left(unit(sub(b, a))), k = (M.face === 'left' ? -1 : 1) * t / 2; return [along(a, n, k), along(b, n, k)]; };
  function wallOps(p) { // one more stretch: when a face is drawn, the corner before it moves to where the centre lines meet
    const lv = app.level().id, ops = [], t = lineT(st.from, p); let [a, b] = centre(st.from, p, t); const X = (q, r) => meet(q[0], sub(q[1], q[0]), r[0], sub(r[1], r[0])), fix = (from, to) => { if (to && dist(from, to) > 1 && dist(from, to) < t * 6) ops.push({ op: 'move_corner', level: lv, from, to }); };
    if (st.last) { const m = X(st.last, [a, b]); if (m && dist(m, st.last[1]) < t * 6) { fix(st.last[1], m); a = m; } else a = M.face === 'centre' ? a : st.last[1]; } if (st.firstC && dist(p, st.first) < 2) { const m = X([a, b], st.firstC); if (m) { fix(st.firstC[0], m); b = m; } }
    st.next = [a, b]; ops.push({ op: 'add_walls', level: lv, pts: [a, b], ...wallLook(t) }); return ops;
  }
  const curveOp = () => ({ op: 'add', type: 'wall', level: app.level().id, a: st.from, b: st.to, bow: st.bow || 0, ...wallLook(lineT(st.from, st.to, st.bow || 0)) });
  const railOp = (pts) => ({ op: 'add', type: 'railing', level: app.level().id, pts, kind: M.rail });
  /** The points of the survey, to take hold of one. Not of a dense one: there any place will do. */
  const surveyed = () => { const p = app.model().land?.site.terrain[0]?.points || []; return p.length > 3000 ? [] : p.map(([x, y]) => [x * 1000, y * 1000]); };
  const stepOp = (d) => (tool === 'copy' ? { op: 'copy', ids: st.on, by: d } : tool === 'shift' ? (st.on === 'ground' ? { op: 'set_ground', by: [...d, 0] } : { op: 'set_underlay', id: st.on, at: add(app.underlay(st.on).at, d) }) : { op: 'add', type: 'repeat', ids: st.on, n: M.n, dx: d[0], dy: d[1] });
  function step(p) { // the second point of a copy, a repeat or a moved drawing
    const d = sub(p, st.a); if (Math.hypot(...d) < 20) return; const t = tool, earth = st.on === 'ground', ids = app.commit([stepOp(d)]); if (!ids) return; if (t === 'copy') { app.select(ids); const on = ids.filter((i) => !app.model().byId.get(i)?.host); reset({ on: on.length ? on : ids }); return; } set('select'); if (earth) app.say('The ground is moved'); if (t === 'repeat') { app.select(ids); if (!app.model().items.some((o) => o.id.includes(`~${ids[0]}.`))) app.say('No copy fits there', true, true); }
  }
  function rescale(mm) { const u = app.underlay(st.on), a = st.a, b = st.end || st.s.p, k = mm / dist(a, b); if (!(k > 1e-4 && k < 1e4)) { app.say('That size does not fit the drawing', true); return false; } const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, near = Math.round(ang / 90) * 90 - ang, turn = Math.abs(near) > 0.02 && Math.abs(near) < 3 ? near : 0, v = mul(sub(u.at, a), k), r = turn * Math.PI / 180, at = add(a, [v[0] * Math.cos(r) - v[1] * Math.sin(r), v[0] * Math.sin(r) + v[1] * Math.cos(r)]); app.commit([{ op: 'set_underlay', id: u.id, scale: u.scale * k, turn: (u.turn || 0) + turn, at }]); set('select'); app.say(turn ? 'Scaled and straightened' : 'Scaled'); V.frame(); }
  const roomCtx = (a, b) => ({ by: M.room, t: sidesT(a, b), walls: kept().walls, below: belowWalls() });
  const volumeOp = () => { const h = st.h, base = (st.z ?? z()) - z(), cut = h < 0; return { op: 'add', type: 'volume', level: app.level().id, pts: rect(st.a, st.b), z: Math.round(base + Math.min(0, h)), h: Math.abs(h) + (cut ? 2 : 0), ...(cut ? { mode: 'cut' } : {}) }; };

  function press(e) {
    if (e.pointerType === 'pen') { penAt = e.timeStamp; V.nav(tool !== 'select', true); } // with a pen in hand, fingers move the view
    if (e.pointerType === 'touch') { fingers.add(e.pointerId); if (fingers.size > 1) { PK.abandon(); abandon(); return; } if (tool !== 'select' && e.timeStamp - penAt < 60000) return; V.nav(tool !== 'select', false); }
    if (e.button) return; if (st.kept) { st = {}; V.overlay([]); } hover = e; const touch = e.pointerType !== 'mouse';
    if (typed && typed === refused) typed = ''; if (typed && tool !== 'select') { move(e); down = { x: e.clientX, y: e.clientY, touch, sized: true }; if (tool === 'room' && !st.a && st.s) { st.a = st.s.p; down.began = true; } if (tool === 'plot' && !st.pts && st.s) { st.pts = [st.s.p]; down.began = true; } return; } // a size waits in the box: this press gives its direction, or the place of a door or window that wide
    down = { x: e.clientX, y: e.clientY, touch }; if (tool === 'select') return PK.press(e);
    if (tool === 'push') { move(e); const t = st.t; if (t?.face) { if (t.o.locked) return app.say(`${partName(t.o)} is locked. Unlock it first`, true); V.controls.enabled = false; st = { t, pushing: true, by: 0 }; typed = ''; lastPush = null; showPush(); try { V.el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } } }
    else { move(e); if (st.s && !st.high && ['wall', 'room', 'volume', 'tape', 'slice', 'copy', 'repeat', 'shift', 'scale'].includes(tool)) { const k = tool === 'wall' ? 'from' : 'a'; if (!st[k]) { st[k] = st.s.p; if (k === 'from') st.first = st.s.p; down.began = true; app.blip(700); app.opts(); } } if ((tool === 'railing' || tool === 'plot') && st.s && !st.pts && !st.stair) { st.pts = [st.s.p]; down.began = true; app.blip(700); app.opts(); } }
  }
  /** A second finger means the person wants to move the view: drop what the first one began. */
  function abandon() { if (st.pushing) { app.preview(null); st = {}; app.hud(null); V.showFace(null); } else if (down?.began) { const { from, a, first, pts, ...rest } = st; st = rest; V.overlay([]); app.preview(null); } down = null; V.controls.enabled = true; }
  let ended = { x: -1e9, y: -1e9 }, apart = true; // where the last press ended: two quick taps on two places are two points, not a double tap
  function release(e) {
    fingers.delete(e.pointerId);
    const d = down; down = null; if (!d) return; apart = Math.hypot(e.clientX - ended.x, e.clientY - ended.y) > 12; ended = { x: e.clientX, y: e.clientY }; if (d.sized) { move(e); const ok = !typed || (typed !== refused && take()); if (ok && ['door', 'window'].includes(tool)) tap(e); return; } if (tool === 'select') return PK.release(e); const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > (d.touch ? 9 : 5);
    if (st.pushing) { if (!moved && !st.by) { st.sticky = true; if (st.armed) return pushEnd(); st.armed = true; return; } return pushEnd(); } // a tap arms it: move, then tap again
    V.controls.enabled = true;
    if (tool !== 'push' && !(d.began && !moved)) { tap(e); if (d.touch && !st.from && !st.a && !st.pts && !st.kept) app.hud(null); } // a tap starts, a drag draws in one go
    if (d.touch) lifted();
  }
  /** A finger that let go points at nothing, and the view may move under where it was, as when a keyboard comes up. What is typed next goes straight on from the last stretch, or to the right. */
  function lifted() {
    hover = null; const p = tool === 'wall' && !st.to ? st.from : ['railing', 'plot'].includes(tool) ? st.pts?.at(-1) : null; if (!p) return;
    const was = tool === 'wall' ? st.last : st.pts.length > 1 && st.pts.slice(-2); st.s = { p: along(p, was ? unit(sub(was[1], was[0])) : [1, 0], 1000), guides: [] };
  }
  function tap(e) {
    move(e);
    switch (tool) {
      case 'wall': if (st.s) wallTo(st.s.p); break;
      case 'room': case 'volume': if (st.high) { finishVolume(); break; } if (st.s && st.a) corner(st.s.p); break;
      case 'door': case 'window': if (st.op) { const ids = app.commit([st.op]); if (ids) { st = {}; ownHeight(); done(ids); app.opts(); } } else { const o = openingOp(e, tool); if (o) app.preview([o.op]); } break; // it says why not
      case 'column': if (st.op) { const ids = app.commit([st.op]); st = {}; if (ids) done(ids); } break;
      case 'railing': if (st.stair) { const m = app.model(), t = m.byId.get(st.stair), have = m.items.some((o) => o.type === 'railing' && o.around === t.id); if (app.commit([{ op: 'set', id: t.id, set: { rail: 'both' } }, ...((t.to || t.toRoof) && !have ? [{ op: 'add', type: 'railing', around: t.id, kind: M.rail }] : [])])) { set('select'); app.select([t.id]); } break; } if (!st.s || !st.pts) break; if (dist(st.pts.at(-1), st.s.p) < 60) { if (st.pts.length > 1) finish(); break; } st.pts = [...st.pts, st.s.p]; app.blip(700); typed = ''; app.opts(); break;
      case 'plot': if (!st.s || !st.pts) break; if (dist(st.pts[0], st.s.p) < 60 || dist(st.pts.at(-1), st.s.p) < 60) { if (st.pts.length > 2) finish(); break; } st.pts = [...st.pts, st.s.p]; app.blip(700); typed = ''; app.opts(); break;
      case 'dormer': if (st.op && st.fits) { const ids = app.commit([st.op]); if (ids) done(ids); } else if (st.op) app.say('Move it down the slope, or away from the edge', true); break;
      case 'copy': case 'repeat': case 'shift': if (st.s && st.a) step(st.s.p); break;
      case 'scale': if (st.end) app.focusSize(); else if (st.s && st.a && dist(st.a, st.s.p) > 20) { st.end = st.s.p; hud('It is really', 'Type its length'); app.focusSize(); } break;
      case 'mirror': if (st.op) { const ids = app.commit([st.op]); if (ids) { set('select'); app.select(ids); } } break;
      case 'stair': if (st.op) { const ids = app.commit([st.op]); if (ids) done(ids); } break;
      case 'slice': if (st.s && st.a && dist(st.a, st.s.p) > 20) { const ids = app.commit([{ op: 'slice', level: app.level().id, a: st.a, b: st.s.p }]); reset(); if (ids) done(ids); } break;
      case 'tape': if (st.s && st.a) { const a = st.a, p = st.s.p; if (dist(a, p) < 1) break; st = { kept: [a, p] }; showKept(); app.tell(`${L(dist(a, p))}, ${L(Math.abs(p[0] - a[0]))} by ${L(Math.abs(p[1] - a[1]))}`); } break;
    }
  }
  function wallTo(p) {
    if (st.to) { const ids = app.commit([curveOp()]); if (!ids) return; typed = ''; const { to, bow, last, firstC, ...rest } = st; st = { ...rest, from: to }; st.made = [...(st.made || []), ...ids]; if (dist(to, st.first) < 2) finish(); return app.opts(); }
    if (!st.from) { st = { ...st, from: p, first: p }; app.blip(700); app.opts(); return; } if (dist(st.from, p) < 50) return;
    if (M.shape === 'curved') { st = { ...st, to: p, bow: 0 }; typed = ''; app.preview(null); app.blip(700); hud('Bows out', 'Tap where its middle goes'); return app.opts(); }
    const ops = wallOps(p), ids = app.commit(ops); if (!ids) return; typed = ''; const seg = st.next;
    const made = [...(st.made || []), ...ids]; if (dist(p, st.first) < 2) { reset(); done(made, { closed: true }); return app.opts(); } st = { ...st, made, from: p, last: seg, firstC: st.firstC || seg }; app.opts(); if (!st.from) return;
    if (hover?.pointerType !== 'mouse') { lifted(); app.preview(null); V.overlay([]); hud('Length', 'Tap or type'); } else move(hover); // a finger is no longer where it was, and a keyboard never was anywhere: what is typed next goes straight on
  }
  /** Where a plot of a typed size starts with nobody pointing: round the building in the middle of it, or at the zero point. */
  const roundIt = (size) => { const P = app.kept().levels.flatMap((l) => l.outlines.flat()); if (!P.length) return [0, 0]; const b = bounds(P), m = mid(b.min, b.max); return m.map((v, k) => Math.round((v - size[k] / 2) / G()) * G()); };
  function plot(pts) { const ok = app.commit([{ op: 'set_plot', pts }]); reset(); if (ok) { set('select'); app.landed(); } }
  /** End what is being drawn, keeping it. */
  function finish() { if (typed && take() === false) return; if (tool === 'plot') { if (st.pts?.length > 2) plot(st.pts); else reset(); return; } if (tool === 'railing' && st.pts?.length > 1) { const ids = app.commit([railOp(st.pts)]); reset(); if (ids) done(ids); return; } const made = tool === 'wall' && st.made; reset(); if (made?.length) done(made); }
  function corner(p, unseen) { // unseen: nobody pointed at where it goes
    if (Math.abs(p[0] - st.a[0]) < 100 || Math.abs(p[1] - st.a[1]) < 100) return; if (tool !== 'room') { st.b = p; st.high = true; st.h = 0; typed = ''; V.overlay([]); app.blip(700); return; }
    const ctx = roomCtx(st.a, p), [x0, x1, y0, y1] = ctx.t, t = [y0, x1, y1, x0], pts = roomPts(st.a, p, ctx), before = app.kept(), more = app.level().walls.length, look = wallLook(t.every((v) => v === x0) ? x0 : t), ids = app.commit([{ op: 'add_walls', closed: true, level: app.level().id, pts, ...look }]); reset(); if (!ids) return;
    if (!ids.length) { app.say('There are walls there already, so nothing was added', true); return; } done(ids, { pts, before, redo: look }); if (unseen) { V.frame(); app.say(more ? 'The room is beside the others' : 'The room is in'); }
  }
  function finishVolume() { V.controls.enabled = true; if (Math.abs(st.h) < 50) { reset(); return; } const ids = app.commit([volumeOp()]); reset(); if (ids) done(ids); }

  // ── typing: digits go to the size box from anywhere
  function type(text) {
    typed = text;
    if (st.pushing || lately()) { showTyped(); return; } if (hover) move(hover); showTyped();
  }
  const showTyped = () => app.hud({ label: st.end ? 'It is really' : st.to ? 'Bows out' : st.high ? 'Height' : st.pushing || lately() ? 'Size' : tool === 'room' || tool === 'plot' || (tool === 'volume' && st.a) ? 'Size' : tool === 'door' || tool === 'window' ? 'Width' : 'Length', text: '', typed, kind: '' });
  /** The most a typed size can be for what is in hand, so that 900 for a door is read as the 900 mm it was meant as. */
  const most = () => { const t = st.pushing ? st.t : tool === 'push' || lately() ? lately()?.t : null, M1 = { wall: { top: 'h' }, door: { top: 'h', start: 'w', end: 'w' }, window: { top: 'h', bottom: 'h', start: 'w', end: 'w' }, column: { top: 'h', x: 'w', y: 'd' }, slab: { top: 't', bottom: 't' }, roof: { top: 't', eave: 'overhang' }, stair: { left: 'w', right: 'w' }, railing: { top: 'h' } }; if (t) { const k = M1[t.o.type]?.[t.face]; return k ? mostOf(t.o.type, k) : RUN; } return tool === 'plot' ? PLOT : tool === 'door' || tool === 'window' ? mostOf(tool, 'w') : st.high ? mostOf('volume', 'h') : RUN; };
  /** Why an opening this wide cannot be placed anywhere on this level, or ''. */
  const tooWide = (type, w) => { const L1 = Math.max(0, ...kept().walls.map((x) => x.len)); return L1 && w > L1 - 20 ? `No wall on this level is long enough for a ${type} ${sizeWords(w, app.units())} wide` : ''; };
  /** Whether two sizes are wanted, so that 6*4 is two of them and not a sum. A door or a window takes two as well, 0.9x2.1, but its width can be a sum: 0.45*2. */
  const twoWanted = () => tool === 'room' || (tool === 'volume' && !st.high) || (tool === 'plot' && !(st.pts?.length > 1));
  /** Takes what was typed, once. False when it was refused and can be put right: then it stays. What can be read in two ways says how it was read. */
  function take() {
    const had = typed, was = app.doc(), cap = most(), two = !st.pushing && !lately() && twoWanted(); typed = ''; if (!had.trim()) return true; const ok = size(had, cap, two); if (ok === false) { typed = refused = had; return false; } refused = '';
    if (ok !== null && (app.doc() !== was || ['door', 'window', 'railing', 'volume'].includes(tool))) { const how = app.readAs?.(had, cap, two) || (['door', 'window'].includes(tool) && /\*/.test(had) && !st.pushing && `Read as ${sizeWords(M.size[tool].w, app.units())} wide`); if (how) app.say(how); } return true;
  }
  /** What a tool places with nobody pointing: where its preview is, else at a spot that is free. Then its panel opens, where it goes to a typed place. False when the tool places nothing. */
  function place() {
    const l = kept(), W = l.walls, S = (p) => p.map((v) => Math.round(v / 50) * 50), room = l.rooms.filter((r) => !r.open).sort((a, b) => b.area - a.area)[0], spot = room ? S(room.at) : freeCorner(W, belowWalls()), put = (op, words) => { app.preview(null); const ids = op && app.commit([op]); if (ids) { done(ids); if (!M.keep) app.placed?.(); if (words) app.say(words); } return true; };
    if (['wall', 'railing'].includes(tool) && !st.from && !st.pts) { const p = hover && st.s ? st.s.p : tool === 'wall' ? freeCorner(W, belowWalls()) : spot; if (tool === 'wall') st = { ...st, from: p, first: p }; else st.pts = [p]; hover = null; head([1, 0]); app.opts(); if (!V.plan) V.frame(); return true; }
    if (hover && st.op && ['column', 'stair', 'dormer', 'door', 'window'].includes(tool)) { tap(hover); return true; }
    const taken = app.kept().items.filter((o) => o.type === tool && o.lv === l).map((o) => o.at), free = (p) => { let q = p; for (let i = 0; taken.some((t) => dist(t, q) < 600) && i < 50; i++) q = [q[0] + 1000, q[1]]; return q; }, go = 'It is in the middle of the largest room. Type its place under Place it by number';
    if (tool === 'column') return put({ op: 'add', type: 'column', level: l.id, at: free(spot), ...own('column', ['w', 'd', 'shape']) }, go);
    if (tool === 'stair') { // the way it points and the kind that were chosen where they fit, else the first that does
      const d0 = st.dir || 0, more = own('stair', ['w', 'tread']), up = app.kept().levels[l.index + 1], units = app.units(), W = more.w ?? defOf('stair', 'w', units), T = more.tread ?? defOf('stair', 'tread', units), H = up ? up.elev - l.elev : l.height, n = Math.max(2, Math.ceil(H / defOf('stair', 'riser', units) - 1e-9)), b = room && bounds(room.poly), old = app.kept().items.filter((o) => o.type === 'stair' && o.foot && (o.lv === l || o.to === l.id)).map((o) => o.foot);
      const lay = (kind, dir, at) => { const o = { kind, dir, at, w: W, tread: T, turn: M.hand, r: H / n, n, H, z0: l.elev }; return Object.assign(o, stairWay(o, n)); }, fits = (o) => { const h = stairHits(o, l.walls, up?.walls || []), c = bounds(o.foot); return !h.through.length && !h.over.length && o.foot.every((p) => inside(p, room.poly) && !room.holes.some((q) => inside(p, q))) && !old.some((f) => { const q = bounds(f); return c.min[0] < q.max[0] && c.max[0] > q.min[0] && c.min[1] < q.max[1] && c.max[1] > q.min[1]; }); };
      const find = () => { for (const kind of new Set([M.stair, 'straight', 'dogleg', 'corner', 'well'])) for (const turn of [0, 90, 180, 270]) { const dir = (d0 + turn) % 360, f = bounds(lay(kind, dir, [0, 0]).foot), size = [f.max[0] - f.min[0], f.max[1] - f.min[1]], m = mid(b.min, b.max), put1 = (lo) => S([lo[0] - f.min[0], lo[1] - f.min[1]]), far = [b.max[0] - size[0] - 50, b.max[1] - size[1] - 50], near = [b.min[0] + 50, b.min[1] + 50]; for (const lo of [sub(m, mul(size, 0.5)), near, [far[0], near[1]], [near[0], far[1]], far]) { const at = put1(lo); if (fits(lay(kind, dir, at))) return { kind, dir, at }; } } return null; };
      const got = room && find(), u = [Math.cos(d0 * Math.PI / 180), Math.sin(d0 * Math.PI / 180)], k = got || { kind: M.stair, dir: d0, at: free(S(along(spot, u, -1500))) }, by = 'Type its place under Place it by number', NAME = { straight: 'straight', dogleg: 'dog-leg', corner: 'L-shaped', well: 'U-shaped' };
      return put({ op: 'add', type: 'stair', level: l.id, turn: M.hand, ...k, ...more }, got ? `${got.kind !== M.stair ? `${M.stair === 'corner' ? 'An' : 'A'} ${NAME[M.stair]} stair does not fit, so this is ${got.kind === 'corner' ? 'an' : 'a'} ${NAME[got.kind]} one` : 'It is in the largest room'}. ${by}` : room ? `No stair fits in the largest room, so this one runs through a wall. ${by}` : go); }
    if (tool === 'dormer') { const roofs = app.kept().items.filter((o) => o.type === 'roof' && o.kind !== 'flat' && !o.empty), near = [...roofs.filter((o) => o.lv === l), ...roofs.filter((o) => o.lv !== l)];
      for (const r of near) { const b = bounds(r.pts), m = [0, 1].map((k) => (b.min[k] + b.max[k]) / 2), at = []; for (let x = b.min[0]; x <= b.max[0]; x += 500) for (let y = b.min[1]; y <= b.max[1]; y += 500) at.push(S([x, y])); at.sort((p, q) => Math.min(Math.abs(p[0] - m[0]), Math.abs(p[1] - m[1])) - Math.min(Math.abs(q[0] - m[0]), Math.abs(q[1] - m[1])) || dist(p, m) - dist(q, m)); for (const h of [1500, 1200, 900, 700]) for (const p of at) { const o = { ...TYPES.dormer.fields, h }, op = { op: 'add', type: 'dormer', roof: r.id, at: p, kind: M.dormer, h }; if (fitsRoof(r, op, o) && app.preview([op], true)) return put(op); } }
      app.say(near.length ? 'There is no room for a dormer on this roof' : 'A dormer needs a sloping roof', true); return true; }
    if (tool === 'door' || tool === 'window') { app.say(`Choose a wall in the list of parts (L), then Add a door or window`); return true; } return false;
  }
  const fitsRoof = (r, op, f) => { try { dormerFit({ ...Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x?.def ?? x])), ...op, w: f.w.def, onRoof: r }); return true; } catch (_) { return false; } };
  /** The way the next stretch goes when it is typed: the arrow keys turn it. */
  function head(u) { const a = tool === 'wall' ? st.from : st.pts.at(-1); st.s = { p: along(a, u, 1000), guides: [] }; const h = z(); app.preview(null); V.overlay([{ k: 'line', pts: [at3(a, h), at3(st.s.p, h)] }]); hud('Length', `Type it. The arrow keys turn it, now ${u[0] > 0 ? 'right' : u[0] < 0 ? 'left' : u[1] > 0 ? 'up the plan' : 'down the plan'}`); }
  /** Takes what was typed, or ends what is being drawn, or places a part. False when there was nothing to do. */
  function enter() {
    if (!typed.trim()) { typed = ''; if ((tool === 'wall' && st.from) || (['railing', 'plot'].includes(tool) && st.pts)) finish(); else if (st.high) finishVolume(); else if (st.pushing) pushEnd(); else return place(); return true; }
    take(); typed = ''; return true;
  }
  /** A height typed with a width is that of the one opening that comes next. Then the height of the box counts again. */
  function ownHeight() { const o = M.once; if (!o) return; M.once = null; if (o.h === undefined) delete M.size[o.t].h; else M.size[o.t].h = o.h; M.byHand[o.t + 'h'] = o.hand; }
  function size(had, cap, two) {
    let v = NaN, why = '', pair = null; try { pair = app.pair(had, cap, two); if (!pair) v = app.size(had, cap); } catch (e) { why = e.message; }
    const bad = () => { const no = why || `"${had}" is not a size here`; app.say((two || (['door', 'window'].includes(tool) && !st.pushing && !last)) && / is not a size\b/.test(no) ? `${no}. Type it like ${sizeLike(tool, app.units())}` : no, true); return false; }, signed = /^\s*[+−–-]/.test(had);
    const last = st.pushing ? null : lately();
    if (st.pushing || last) { if (!Number.isFinite(v)) return bad(); const t = st.pushing ? st.t : last.t, { o, face } = t, m = measureOf(t, 0), k = factor(t), dir = Math.sign((st.pushing ? st.by : last.op.by) || 1), by = m != null && !signed ? (v - m) / k : signed ? v : v * dir, op = { op: 'push', id: o.id, face, by, stack: app.stack() }; app.preview(null); const back = last && !last.none; if (back) app.undo(); st = {}; V.controls.enabled = true; // the size replaces the push; one that is refused leaves it as it was
      let ok = true; if (by === 0) lastPush = { op, t, none: true, doc: app.doc() }; else if (app.commit([op])) lastPush = { op, t, doc: app.doc() }; else { ok = back ? false : null; if (back) { app.redo(); lastPush = { ...last, doc: app.doc() }; } } V.showFace(null); if (ok !== false) app.hud(null); return ok; }
    if (tool === 'scale' && st.a) { if (!(v > 0)) return bad(); return rescale(v); }
    if (tool === 'wall' && st.to) { if (!Number.isFinite(v)) return bad(); st.bow = signed ? v : v * (Math.sign(st.bow) || 1); wallTo(); return; }
    if (['copy', 'repeat', 'shift'].includes(tool) && st.a && st.s) { if (!(v > 0)) return bad(); const d = sub(st.s.p, st.a); step(along(st.a, unit(Math.hypot(...d) > 1 ? d : [1, 0]), v)); return; }
    if (tool === 'plot' && pair) { if (Math.min(...pair) < 1000) { app.say(`That is too small for a plot. The least is ${L(1000)} each way`, true); return false; } const a = st.pts?.[0] || roundIt(pair); plot([a, [a[0] + pair[0], a[1]], [a[0] + pair[0], a[1] + pair[1]], [a[0], a[1] + pair[1]]]); return; }
    if (['railing', 'plot'].includes(tool) && st.pts && st.s) { if (!(v > 0)) return bad(); const a = st.pts.at(-1), d = sub(st.s.p, a); st.pts = [...st.pts, along(a, unit(Math.hypot(...d) > 1 ? d : [1, 0]), v)]; if (hover) move(hover); else lifted(); return; }
    if (tool === 'wall' && st.from) { if (!(v > 0) || !st.s) return bad(); const d = sub(st.s.p, st.from); wallTo(along(st.from, unit(Math.hypot(...d) > 1 ? d : [1, 0]), v)); return; }
    if (st.high) { if (!Number.isFinite(v) || !v) return bad(); st.h = v * (signed ? 1 : Math.sign(st.h) || 1); finishVolume(); return; }
    if ((tool === 'room' || tool === 'volume') && pair) { if (Math.min(...pair) < 100) { app.say(`That is too small. The least is ${L(100)} each way`, true); return false; } const unseen = !st.a, a = st.a || freeCorner(kept().walls, belowWalls()), s = st.a && st.s ? [Math.sign(st.s.p[0] - a[0]) || 1, Math.sign(st.s.p[1] - a[1]) || 1] : [1, 1]; st.a = a; corner(tool === 'room' ? roomTo(a, s, pair, roomCtx(a, [a[0] + s[0] * pair[0], a[1] + s[1] * pair[1]])) : [a[0] + s[0] * pair[0], a[1] + s[1] * pair[1]], unseen); return; }
    if ((tool === 'door' || tool === 'window') && (pair || v > 0)) { const [w, tall] = pair || [v]; why = tooWide(tool, w); if (why) return bad(); M.size[tool].w = w; M.byHand[tool + 'w'] = true; ownHeight(); if (tall) { M.once = { t: tool, h: M.size[tool].h, hand: M.byHand[tool + 'h'] }; M.size[tool].h = tall; M.byHand[tool + 'h'] = true; } st.k = null; app.opts(); if (hover) move(hover, true); return; }
    return bad();
  }
  function key(e) {
    if (e.key === 'Escape') { if (st.from || st.a || st.pts || st.pushing || st.high || st.kept || PK.busy()) { PK.abandon(); V.controls.enabled = true; reset(st.on ? { on: st.on } : undefined); } else if (tool !== 'select') set('select'); else app.select([]); typed = ''; lastPush = null; app.hud(null); return true; }
    if ((e.key === 'Enter' || e.key === ' ') && !typed && onControl(e.target)) return false; if (e.key === 'Enter') return enter(); if (e.key === ' ' && tool === 'stair') { st.dir = ((st.dir || 0) + 90) % 360; if (hover) move(hover); return true; }
    const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (way && ((tool === 'wall' && st.from && !st.to) || (['railing', 'plot'].includes(tool) && st.pts))) { hover = null; const t = typed; head(way); if (t) type(t); return true; }
    if (e.key === 'Backspace' && typed) { type(typed.slice(0, -1)); return true; }
    const busy = st.from || st.a || st.pts || st.pushing || st.high || lately() || ['room', 'volume', 'door', 'window', 'plot'].includes(tool), named = !typed && (st.from || st.a || st.pts || st.pushing || st.high) && app.doc().params.some((p) => p.name.startsWith(e.key)); /* with a stretch begun, a letter that starts a named size is the size, not a shortcut */ if (busy && (named || /^[\d.,'"’′”″½¼¾+*/()−-]$/.test(e.key) || (typed && /^[a-z_ ×]$/i.test(e.key)))) { type(typed + e.key); return true; }
    return false;
  }
  const el = V.el; el.addEventListener('pointerdown', press); el.addEventListener('pointermove', (e) => { if (fingers.size > 1 || (e.pointerType === 'touch' && !down)) return; move(e); }); el.addEventListener('contextmenu', (e) => e.preventDefault()); el.addEventListener('pointerup', release); el.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); down = null; PK.abandon(); V.controls.enabled = true; if (tool !== 'select') reset(); }); el.addEventListener('pointerleave', () => { app.hover(null); if (!down && !st.from && !st.a && !st.pts && !st.pushing) { V.showFace(null); if (!app.trying()) app.preview(null); } });
  el.addEventListener('dblclick', () => { if (apart) return; if (tool === 'wall') finish(); else if (tool === 'railing' && st.pts?.length > 1) finish(); });
  const again = () => { if (st.last && M.shape === 'curved') { delete st.last; delete st.firstC; } st.k = null; if (hover && tool !== 'select') move(hover); };
  /** The building changed: a push from before can no longer be corrected. */
  const changed = () => { if (lastPush && !lately()) { typed = ''; app.hud(null); } };
  return { opening, sizeOf, tooWide, changed, set, begin, place, finish, again, thick, key, type, enter, take, mode: M, turn: () => { st.dir = ((st.dir || 0) + 90) % 360; if (hover) move(hover); }, get tool() { return tool; }, get typing() { return typed; }, busy: () => !!(st.from || st.a || st.pts || st.pushing || st.high || PK.busy()), drawing: () => !!((tool === 'wall' && st.from && !st.to) || (tool === 'railing' && st.pts?.length > 1) || (tool === 'plot' && st.pts?.length > 2)), cancel: () => { V.controls.enabled = true; PK.abandon(); reset(); lastPush = null; }, pick: PK, /** A tool dragged out of the bar: the pointer stands in for one on the canvas. */ drop: (e, end) => { hover = e; if (end) tap(e); else move(e); }, /** Begin at a point, as if it had been tapped. */ startAt: (t, p) => { set(t); if (['stair', 'column'].includes(t)) { const q = V.toScreen([...p, z()]), e = { clientX: q[0], clientY: q[1], pointerType: 'mouse' }; hover = e; tap(e); } else { const k = t === 'wall' ? 'from' : 'a'; st[k] = p.map((v) => Math.round(v / G()) * G()); if (k === 'from') st.first = st[k]; st.s = { p: st[k], kind: '', guides: [] }; app.opts(); hud(t === 'wall' ? 'Length' : 'Inside', 'Tap the other corner'); } }, letGo: () => { down = null; } };
}
