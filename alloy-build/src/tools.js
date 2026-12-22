// The drawing tools: pointer and typing in, ops out. Every tool previews with the same ops it will commit, so what you see is what you get.
import { snap, parseLen, parsePair, faceOf } from './snap.js';
import { fmtLen } from './drawings.js';
import { sub, add, mul, dot, unit, left, along, dist, onSegment, bounds } from './geom.js';
import { TYPES } from './doc.js';

export const TOOLS = [
  ['select', 'Select', 'V', 'Tap a part. Drag it to move it'], ['push', 'Push / pull', 'P', 'Point at a face, drag it, or type a size'],
  ['wall', 'Wall', 'W', 'Tap from corner to corner. Enter ends'], ['room', 'Room', 'R', 'Two opposite corners, or type 4 x 3'],
  ['door', 'Door', 'D', 'Tap a wall'], ['window', 'Window', 'N', 'Tap a wall'], ['stair', 'Stair', 'T', 'Tap where it starts. Space turns it'], ['column', 'Column', 'C', 'Tap to place'],
  ['volume', 'Volume', 'B', 'Two corners, then its height'], ['slab', 'Floor', 'F', 'Follows the walls of this level'], ['roof', 'Roof', 'O', 'Sits on the walls of this level'], ['tape', 'Measure', 'M', 'Two points'],
];

/**
 * app: { view, model(), level() (resolved), commit(ops, more) -> ids | null, preview(ops | null), say(msg, bad), select(ids), selection(), hud(state | null), units(), blip(), locked state }
 */
export function createTools(app) {
  const V = app.view; let tool = 'select', st = {}, hover = null, down = null, lastPush = null, typed = '', penAt = -1e9; const fingers = new Set();
  const z = () => app.level().elev, L = (mm) => fmtLen(mm, app.units()), at3 = (p, h = z()) => [p[0], p[1], h + 5];
  const ctx = (p, more = {}) => ({ walls: app.level().walls, points: belowEnds(), tol: Math.min(400, 11 * V.mmPerPx([...p, z()])), ...more });
  const belowEnds = () => { const m = app.model(), l = app.level(), b = m.levels[l.index - 1]; return b ? b.walls.flatMap((w) => [w.a, w.b]) : []; };
  const pt = (e, more) => { const q = V.onPlane(e.clientX, e.clientY, st.z ?? z()); return q && snap(q, ctx(q, { free: e.altKey, ...more })); };
  const marks = (s) => { const r = 5 * V.mmPerPx([...s.p, z()]), h = st.z ?? z(), sq = [[-r, -r], [r, -r], [r, r], [-r, r]].map((d) => at3(add(s.p, d), h)); return [{ k: 'line', pts: sq, closed: true }, ...(s.guides || []).map(([a, b]) => ({ k: 'line', pts: [at3(a, h), at3(b, h)], dash: true }))]; };
  const KIND = { end: 'corner', middle: 'middle', wall: 'on the wall', 'lined up': 'lined up', square: 'square', grid: '' };
  const hud = (label, text, s) => app.hud({ label, text, kind: s ? KIND[s.kind] : '', typed });

  function reset(keep) { st = keep || {}; typed = ''; app.preview(null); V.overlay([]); V.showFace(null); app.hud(null); }
  function set(t) {
    if (t === 'slab' || t === 'roof') { reset(); tool = 'select'; V.nav(false); const l = app.level(), have = app.model().items.find((o) => o.type === t && o.level === l.id); if (have) { app.select([have.id]); app.say(`This level has a ${t === 'slab' ? 'floor' : 'roof'} already. It is selected`); } else { const ids = app.commit([{ op: 'add', type: t, level: l.id }]); if (ids) app.select(ids); } return app.toolChanged(tool); }
    reset(); tool = t; lastPush = null; if (t !== 'select' && t !== 'push') app.select([]); V.el.style.cursor = t === 'select' ? '' : 'crosshair'; V.nav(t !== 'select'); app.toolChanged(t);
  }

  // ── openings slide along the wall under the pointer
  function onWall(e) {
    const h = V.pick(e.clientX, e.clientY, (b) => b.role === 'wall' && b.el.level === app.level().id), q = V.onPlane(e.clientX, e.clientY, z()); let w = h && app.model().byId.get(h.id), p = h ? h.point : q; if (!p) return null;
    if (!w && q) { const tol = 14 * V.mmPerPx([...q, z()]); w = app.level().walls.map((x) => [x, onSegment(q, x.a, x.b).d - x.t / 2]).filter((x) => x[1] < tol).sort((a, b) => a[1] - b[1])[0]?.[0]; } if (!w) return null;
    return { w, s: dot(sub(p, w.a), w.u), side: dot(sub(p, w.a), w.n) >= 0 ? 'left' : 'right' };
  }
  function openingOp(e, type) {
    const k = onWall(e); if (!k) return null; const W = st.w ?? TYPES[type].fields.w.def, { w } = k; let at = Math.round(k.s / 50) * 50; const tol = 10 * V.mmPerPx([...w.a, z()]); if (Math.abs(k.s - w.len / 2) < tol) at = Math.round(w.len / 2 * 10) / 10; at = Math.max(W / 2, Math.min(w.len - W / 2, at));
    const op = { op: 'add', type, wall: w.id, at }; if (st.w) op.w = st.w; if (type === 'door') { op.side = w.outer.length === 1 ? (w.outer[0] > 0 ? 'right' : 'left') : k.side; op.hinge = at > w.len / 2 ? 'end' : 'start'; } return { op, w, at, W };
  }

  // ── push and pull
  function target(e) { // the face under the pointer and the op it stands for
    const h = V.pick(e.clientX, e.clientY, (b) => b.role !== 'glass'); if (!h) return null; let o = app.model().byId.get(h.id), n = h.normal, face = faceOf(o, n, h.point), s = 1;
    if (o.type === 'wall' && (face === 'start' || face === 'end' || face === 'top' || face === 'bottom')) { const w = o.openings.find((x) => Math.abs(dot(sub(h.point, x.c), o.u)) <= x.w / 2 + 3 && h.point[2] >= x.z0 - 3 && h.point[2] <= x.z1 + 3); if (w) { const d = dot(sub(h.point, w.c), o.u); o = w; s = -1; face = face === 'top' ? 'bottom' : face === 'bottom' ? 'top' : d < 0 ? 'start' : 'end'; } }
    if ((o.type === 'door' || o.type === 'window') && !face) { o = o.host; face = faceOf(o, n, h.point); }
    if (o.type === 'roof' && face === 'eave') { const l = Math.hypot(n[0], n[1]); if (l < 0.5) return { h, o, face: null }; n = [n[0] / l, n[1] / l, 0]; }
    if ((o.type === 'slab' || o.type === 'roof') && o.auto && face?.startsWith('edge')) { // the floor follows the walls: push the wall that made this edge
      const w = o.lv.walls.find((x) => x.outer.length && Math.abs(dot(sub(h.point, x.a), x.n)) < x.t / 2 + 20 && Math.abs(dot(x.n, n)) > 0.7 && onSegment(h.point, x.a, x.b).d < x.t); if (w) { face = dot(w.n, n) > 0 ? 'left' : 'right'; o = w; } }
    return { h, o, face, n: mul3(n, s), p: h.point };
  }
  const mul3 = (n, k) => n.map((v) => v * k);
  const measureOf = (o, face, by) => { const q = { wall: { top: o.h, start: o.len, end: o.len }, door: { top: o.h, start: o.w, end: o.w }, window: { top: o.h, bottom: o.h, start: o.w, end: o.w }, column: { top: o.h, x: o.w, y: o.d }, volume: { top: o.h, bottom: o.h }, slab: { top: o.t, bottom: o.t }, roof: { top: o.t, eave: o.overhang }, stair: { left: o.w, right: o.w } }[o.type]?.[face]; return q == null ? null : q + by * (o.type === 'column' && face !== 'top' || o.type === 'stair' ? 2 : 1); };
  function pushMove(e) {
    const { t } = st, d = V.alongLine(e.clientX, e.clientY, t.p, t.n); if (d == null) return; const g = e.altKey ? 1 : 50, whole = measureOf(t.o, t.face, 0); let by = whole != null ? Math.round((whole + d) / g) * g - whole : Math.round(d / g) * g;
    if (t.o.type === 'wall' && /left|right/.test(t.face)) { const tol = 10 * V.mmPerPx(t.p); for (const w of [...app.level().walls, ...belowWalls()]) if (w.id !== t.o.id && Math.abs(dot(w.u, t.o.n)) < 0.01) { const f = dot(sub(w.a, t.o.a), t.n); if (Math.abs(f - d) < tol) by = Math.round(f * 100) / 100; } } // line up with a parallel wall
    if (by === st.by) return; st.by = by; if (by) app.blip(520 + Math.max(-300, Math.min(500, by / 12)), 0.012);
    st.ok = by === 0 ? (app.preview(null), false) : app.preview([{ op: 'push', id: t.o.id, face: t.face, by, stack: app.stack() }]); showPush();
  }
  const belowWalls = () => { const b = app.model().levels[app.level().index - 1]; return b ? b.walls : []; };
  function showPush() { const { t, by } = st, m = measureOf(t.o, t.face, by || 0); hud(m == null ? 'By' : 'Size', m == null ? L(by || 0) : `${L(m)}  (${by >= 0 ? '+' : ''}${L(by || 0)})`); }
  function pushEnd() { const { t, by } = st; app.preview(null); V.showFace(null); if (by) { const op = { op: 'push', id: t.o.id, face: t.face, by, stack: app.stack() }; if (app.commit([op])) { lastPush = { op, o: t.o }; app.select([t.o.id]); hud('Size', 'Type to correct it'); } } st = {}; typed = ''; if (!by) app.hud(null); V.controls.enabled = true; }

  // ── pointer
  function move(e) {
    if (e.pointerType === 'mouse' || down || tool !== 'select') hover = e;
    if (down && !st.drag && tool === 'select' && down.o && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) beginDrag(e);
    if (st.drag) return drag(e); if (st.pushing) return pushMove(e);
    if (down && down.pan) return;
    switch (tool) {
      case 'push': { const t = target(e); if (t?.o && t.face && !t.o.locked) { V.showFace(t.h); hud(t.o.name || `${TYPES[t.o.type].label} ${t.o.id}`, faceWord(t.face)); } else { V.showFace(null); if (!lastPush) app.hud(null); } st.t = t?.face ? t : null; break; }
      case 'wall': { const s = pt(e, { from: st.from }); if (!s) return; st.s = s; V.overlay([...marks(s), ...(st.from ? [{ k: 'line', pts: [at3(st.from), at3(s.p)] }] : [])]); if (st.from) { const ok = dist(st.from, s.p) > 50; app.preview(ok ? [{ op: 'add_walls', level: app.level().id, pts: [st.from, s.p], t: st.t ?? wallT() }] : null); hud('Length', L(dist(st.from, s.p)), s); } else hud('Start', KIND[s.kind], null); break; }
      case 'room': case 'volume': {
        if (st.high) { const d = V.alongLine(e.clientX, e.clientY, [...st.b, st.z ?? z()], [0, 0, 1]); if (d == null) break; st.h = Math.round(d / 50) * 50; if (Math.abs(st.h) >= 50) app.preview([volumeOp()]); hud('Height', L(st.h)); break; }
        if (!st.a && tool === 'volume') { const h = V.pick(e.clientX, e.clientY); st.z = h && h.normal[2] > 0.95 ? h.point[2] : undefined; }
        const s = pt(e); if (!s) return; st.s = s; if (!st.a) { V.overlay(marks(s)); hud('Corner', KIND[s.kind], null); break; }
        const r = rect(st.a, s.p); V.overlay([...marks(s), { k: 'line', pts: r.map((p) => at3(p, st.z ?? z())), closed: true }, { k: 'area', pts: r.map((p) => at3(p, st.z ?? z())) }]); const w = Math.abs(s.p[0] - st.a[0]), h = Math.abs(s.p[1] - st.a[1]); hud('Size', `${L(w)} × ${L(h)}`, s); break; }
      case 'door': case 'window': { const o = openingOp(e, tool); if (!o) { app.preview(null); app.hud({ label: TYPES[tool].label, text: 'Point at a wall', kind: '', typed }); st.op = null; return; } const k = o.w.id + o.at; if (st.k !== k) { st.k = k; st.op = app.preview([o.op]) ? o.op : null; } hud('From the corner', `${L(o.at - o.W / 2)}  /  ${L(o.w.len - o.at - o.W / 2)}`); break; }
      case 'column': { const s = pt(e); if (!s) return; st.op = { op: 'add', type: 'column', level: app.level().id, at: s.p }; V.overlay(marks(s)); app.preview([st.op]); hud('Column', KIND[s.kind], null); break; }
      case 'stair': { const s = pt(e); if (!s) return; st.op = { op: 'add', type: 'stair', level: app.level().id, at: s.p, dir: st.dir || 0, kind: st.kind || 'straight' }; V.overlay(marks(s)); app.preview([st.op]); hud('Stair', 'Space turns it', s); break; }
      case 'tape': { const s = pt(e); if (!s) return; st.s = s; V.overlay([...marks(s), ...(st.a ? [{ k: 'line', pts: [at3(st.a), at3(s.p)] }] : [])]); hud('Distance', st.a ? `${L(dist(st.a, s.p))}   ${L(Math.abs(s.p[0] - st.a[0]))} × ${L(Math.abs(s.p[1] - st.a[1]))}` : KIND[s.kind], null); break; }
    }
  }
  const faceWord = (f) => ({ left: 'side: moves the wall', right: 'side: moves the wall', top: 'top', bottom: 'bottom', start: 'end', end: 'end', eave: 'overhang', x: 'side', y: 'side' }[f] || 'edge');
  const wallT = () => (app.level().outline ? 115 : 230), rect = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
  const volumeOp = () => { const h = st.h, base = (st.z ?? z()) - z(), cut = h < 0; return { op: 'add', type: 'volume', level: app.level().id, pts: rect(st.a, st.b), z: Math.round(base + Math.min(0, h)), h: Math.abs(h) + (cut ? 2 : 0), ...(cut ? { mode: 'cut' } : {}) }; };

  function press(e) {
    if (e.pointerType === 'pen') { penAt = e.timeStamp; V.nav(tool !== 'select', true); } // with a pen in hand, fingers move the view
    if (e.pointerType === 'touch') { fingers.add(e.pointerId); if (fingers.size > 1) { abandon(); return; } if (tool !== 'select' && e.timeStamp - penAt < 60000) return; V.nav(tool !== 'select', false); }
    if (e.button) return; hover = e; const touch = e.pointerType !== 'mouse';
    if (tool === 'select') { const h = V.pick(e.clientX, e.clientY, (b) => !V.plan || b.role !== 'slab'), o = h && app.model().byId.get(h.id); down = { x: e.clientX, y: e.clientY, h, o: o && app.selection().includes(o.id) && !o.locked ? o : null }; if (down.o) V.controls.enabled = false; return; }
    down = { x: e.clientX, y: e.clientY, touch };
    if (tool === 'push') { move(e); const t = st.t; if (t?.face) { if (t.o.locked) return app.say(`${t.o.id} is locked`, true); V.controls.enabled = false; st = { t, pushing: true, by: 0 }; typed = ''; lastPush = null; showPush(); try { V.el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } } }
    else { move(e); if (st.s && !st.high && ['wall', 'room', 'volume', 'tape'].includes(tool)) { const k = tool === 'wall' ? 'from' : 'a'; if (!st[k]) { st[k] = st.s.p; if (k === 'from') st.first = st.s.p; down.began = true; app.blip(700); } } }
  }
  /** A second finger means the person wants to move the view: drop what the first one began. */
  function abandon() { if (st.pushing || st.drag) { app.preview(null); st = {}; app.hud(null); V.showFace(null); } else if (down?.began) { const { from, a, first, ...rest } = st; st = rest; V.overlay([]); app.preview(null); } down = null; V.controls.enabled = true; }
  function release(e) {
    fingers.delete(e.pointerId);
    const d = down; down = null; if (!d) return; const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y) > (d.touch ? 9 : 5);
    if (st.drag) return dragEnd(); if (st.pushing) { if (!moved && !st.by) { st.sticky = true; if (st.armed) return pushEnd(); st.armed = true; return; } return pushEnd(); } // a tap arms it: move, then tap again
    V.controls.enabled = true; if (tool === 'select') { if (!moved) { const r = !d.h && app.roomAt(e); app.select(d.h ? (e.shiftKey ? [...new Set([...app.selection(), d.h.id])] : [d.h.id]) : [], r || null); if (d.h) app.blip(660); } return; }
    if (tool !== 'push' && !(d.began && !moved)) { tap(e); if (d.touch && !st.from && !st.a) app.hud(null); } // a tap starts, a drag draws in one go
  }
  function tap(e) {
    move(e);
    switch (tool) {
      case 'wall': if (st.s) wallTo(st.s.p); break;
      case 'room': case 'volume': if (st.high) { finishVolume(); break; } if (st.s && st.a) corner(st.s.p); break;
      case 'door': case 'window': if (st.op) { const ids = app.commit([st.op]); if (ids) { st = { w: st.w }; app.select(ids); } } break;
      case 'column': if (st.op) app.commit([st.op]); st = {}; break;
      case 'stair': if (st.op) { const ids = app.commit([st.op]); if (ids) { set('select'); app.select(ids); } } break;
      case 'tape': if (st.s && st.a) { const a = st.a, p = st.s.p; st = {}; app.say(`${L(dist(a, p))}  /  ${L(Math.abs(p[0] - a[0]))} × ${L(Math.abs(p[1] - a[1]))}`); app.hud(null); } break;
    }
  }
  function wallTo(p) {
    if (!st.from) { st = { ...st, from: p, first: p }; app.blip(700); return; } if (dist(st.from, p) < 50) return; const ids = app.commit([{ op: 'add_walls', level: app.level().id, pts: [st.from, p], t: st.t ?? wallT() }]); if (!ids) return; typed = '';
    if (dist(p, st.first) < 2) reset({ t: undefined }); else st = { ...st, t: st.t ?? app.model().byId.get(ids[0])?.t, from: p }; if (hover && st.from) move(hover);
  }
  function corner(p) {
    if (Math.abs(p[0] - st.a[0]) < 100 || Math.abs(p[1] - st.a[1]) < 100) return; if (tool === 'room') { app.commit([{ op: 'add_walls', closed: true, level: app.level().id, pts: rect(st.a, p), t: wallT() }]); reset(); return; } st.b = p; st.high = true; st.h = 0; typed = ''; V.overlay([]); app.blip(700);
  }
  function finishVolume() { V.controls.enabled = true; if (Math.abs(st.h) < 50) { reset(); return; } const ids = app.commit([volumeOp()]); reset(); if (ids) app.select(ids); }

  // ── dragging a selected part
  function beginDrag(e) { const o = down.o, p = V.onPlane(down.x, down.y, down.h.point[2]); if (!p) return; st = { drag: o, p0: p, pz: down.h.point[2], sel: app.selection() }; drag(e); }
  function drag(e) {
    const o = st.drag, q = V.onPlane(e.clientX, e.clientY, st.pz); if (!q) return; let d = sub(q, st.p0), ops; const g = (v) => Math.round(v / 50) * 50;
    if (o.type === 'wall') { const by = g(dot(d, o.n)); ops = by ? [{ op: 'push', id: o.id, face: 'left', by, stack: app.stack() }] : []; hud('Moved', L(by)); }
    else if (o.host) { const at = Math.max(o.w / 2, Math.min(o.host.len - o.w / 2, g(o.at + dot(d, o.host.u)))); ops = at !== o.at ? [{ op: 'set', id: o.id, set: { at } }] : []; hud('From the corner', `${L(at - o.w / 2)}  /  ${L(o.host.len - at - o.w / 2)}`); }
    else { d = [g(d[0]), g(d[1])]; if (Math.abs(d[0]) < Math.abs(d[1]) * 0.08) d[0] = 0; if (Math.abs(d[1]) < Math.abs(d[0]) * 0.08) d[1] = 0; if (o.auto) { app.say(`This ${TYPES[o.type].label.toLowerCase()} follows the walls`); return; } ops = d[0] || d[1] ? [{ op: 'move', ids: [o.id], by: d }] : []; hud('Moved', `${L(d[0])}, ${L(d[1])}`); }
    const k = JSON.stringify(ops); if (k === st.k) return; st.k = k; st.ok = ops.length ? app.preview(ops) : (app.preview(null), false); st.ops = ops;
  }
  function dragEnd() { const { ops, ok, sel } = st; app.preview(null); V.controls.enabled = true; st = {}; app.hud(null); if (ok && ops?.length) { app.commit(ops); app.select(sel); } }

  // ── typing: digits go to the size box from anywhere
  function type(text) {
    typed = text; const u = app.units();
    if (st.pushing || lastPush) { showTyped(); return; } if (hover) move(hover); showTyped();
  }
  const showTyped = () => app.hud({ label: st.high ? 'Height' : st.pushing || lastPush ? 'Size' : tool === 'room' || (tool === 'volume' && st.a) ? 'Size' : tool === 'door' || tool === 'window' ? 'Width' : 'Length', text: '', typed, kind: '' });
  function enter() {
    const u = app.units(), v = parseLen(typed, u), pair = parsePair(typed, u), had = typed; typed = '';
    if (!had) { if (tool === 'wall') reset(); else if (st.high) finishVolume(); else if (st.pushing) pushEnd(); return; }
    const bad = () => { app.say(`"${had}" is not a size here`, true); };
    const signed = /^\s*[+-]/.test(had);
    if (st.pushing || lastPush) { if (!Number.isFinite(v)) return bad(); const o = st.pushing ? st.t.o : lastPush.o, face = st.pushing ? st.t.face : lastPush.op.face, m = measureOf(o, face, 0), k = o.type === 'column' && face !== 'top' || o.type === 'stair' ? 2 : 1, dir = Math.sign((st.pushing ? st.by : lastPush.op.by) || 1), by = m != null && !signed ? (v - m) / k : signed ? v : v * dir, op = { op: 'push', id: o.id, face, by, stack: app.stack() }; app.preview(null); if (lastPush && !st.pushing) app.undo(); st = {}; V.controls.enabled = true; if (by === 0 || app.commit([op])) lastPush = { op, o }; V.showFace(null); app.hud(null); return; }
    if (tool === 'wall' && st.from) { if (!(v > 0) || !st.s) return bad(); const d = sub(st.s.p, st.from); wallTo(along(st.from, unit(Math.hypot(...d) > 1 ? d : [1, 0]), v)); return; }
    if (st.high) { if (!Number.isFinite(v) || !v) return bad(); st.h = v * (signed ? 1 : Math.sign(st.h) || 1); finishVolume(); return; }
    if ((tool === 'room' || tool === 'volume') && pair) { const a = st.a || [0, 0], s = st.a && st.s ? [Math.sign(st.s.p[0] - a[0]) || 1, Math.sign(st.s.p[1] - a[1]) || 1] : [1, 1]; st.a = a; corner([a[0] + s[0] * pair[0], a[1] + s[1] * pair[1]]); return; }
    if ((tool === 'door' || tool === 'window') && v > 0) { st.w = v; st.k = null; if (hover) move(hover); return; }
    bad();
  }
  function key(e) {
    if (e.key === 'Escape') { if (st.from || st.a || st.pushing || st.high || st.drag) { V.controls.enabled = true; reset(); } else if (tool !== 'select') set('select'); else app.select([]); typed = ''; lastPush = null; app.hud(null); return true; }
    if (e.key === 'Enter') { enter(); return true; } if (e.key === ' ' && tool === 'stair') { st.dir = ((st.dir || 0) + 90) % 360; if (hover) move(hover); return true; }
    if (e.key === 'Backspace' && typed) { type(typed.slice(0, -1)); return true; }
    const busy = st.from || st.a || st.pushing || st.high || lastPush || ['room', 'volume', 'door', 'window'].includes(tool); if (busy && (/^[\d.,'"+*/()-]$/.test(e.key) || (typed && /^[a-z ×]$/i.test(e.key)))) { type(typed + e.key); return true; }
    return false;
  }
  const el = V.el; el.addEventListener('pointerdown', press); el.addEventListener('pointermove', (e) => { if (fingers.size > 1 || (e.pointerType === 'touch' && !down)) return; move(e); }); el.addEventListener('contextmenu', (e) => e.preventDefault()); el.addEventListener('pointerup', release); el.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); down = null; V.controls.enabled = true; reset(); }); el.addEventListener('pointerleave', () => { if (!down && !st.from && !st.a && !st.pushing) { V.showFace(null); app.preview(null); } });
  el.addEventListener('dblclick', () => { if (tool === 'wall') reset(); });
  return { set, key, type, enter, get tool() { return tool; }, get typing() { return typed; }, busy: () => !!(st.from || st.a || st.pushing || st.high || st.drag), cancel: () => { V.controls.enabled = true; reset(); lastPush = null; } };
}
