// The Select tool: tap to pick, drag to move, pull a handle, type a size where it stands, frame several with a mouse. In plan any part can
// be dragged straight away. In 3D one finger turns the view, so a part is tapped first. Ctrl or Cmd while dragging lets go of every catch,
// Alt leaves the original where it is and moves a copy.
import { snap } from './snap.js';
import { sub, add, dot, dist, bounds, along } from './geom.js';
import { TYPES } from './doc.js';
import { clearOf } from './grips.js';
import { wallLine, openingLine, boxLine } from './lineup.js';

const KIND = { drawing: 'on the drawing', end: 'corner', middle: 'middle', wall: 'on the wall', 'lined up': 'in line', square: 'square', grid: '' };
/** app as in tools.js, with say, tag(state | null) for the words at the pointer, and part(o) for the element an item stands for. */
export function createPicker(app) {
  const V = app.view; let down = null, d = null, frameBox = null, pull = null; const G = () => app.grid(), L = app.len, g = (v, by = G()) => Math.round(v / by) * by, z = () => app.level().elev, at3 = (p, h = z()) => [p[0], p[1], h + 5], px = (n, p) => n * V.mmPerPx(p);
  const lines = (gd) => (gd || []).map(([a, b]) => ({ k: 'line', dash: true, pts: [at3(a), at3(b)] })), tag = (e, label, text, word) => app.tag({ x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', label, text, word }), quiet = () => { V.overlay([]); app.tag(null); };
  const movable = (id) => { const x = app.kept().byId.get(id); return x && !x.auto && !x.around && x.type !== 'repeat'; }, boxOf = (o) => (o.type === 'wall' ? bounds(o.poly) : o.type === 'column' ? { min: [o.at[0] - o.w / 2, o.at[1] - o.d / 2], max: [o.at[0] + o.w / 2, o.at[1] + o.d / 2] } : bounds(o.foot || o.pts || [o.at])), others = (ids) => app.kept().items.filter((o) => !ids.includes(o.id) && !o.of && (o.lv?.id || o.level) === app.level().id && ['wall', 'column', 'volume', 'stair'].includes(o.type) && !o.empty).map((o) => ({ id: o.id, ...boxOf(o) }));

  function press(e) {
    const h = app.pickAt(e.clientX, e.clientY), it = h && app.model().byId.get(h.id), o = it && (app.kept().byId.get(it.of) || it), held = app.space(), on = o && app.selection().includes(o.id), drag = !!o && !o.locked && !held && app.editing() && (on || (V.plan && !e.shiftKey)), sweep = !drag && !held && V.plan && app.editing() && e.pointerType === 'mouse' && !h;
    down = { x: e.clientX, y: e.clientY, h, o: drag ? o : null, on, sweep, touch: e.pointerType !== 'mouse' }; if (drag || sweep) V.controls.enabled = false; app.hover(null);
  }
  function move(e) {
    if (!down) return rest(e); if (d) return dragTo(e); const far = Math.hypot(e.clientX - down.x, e.clientY - down.y) > (down.touch ? 8 : 4); if (!far) return; if (down.o) return begin(e); if (down.sweep) return sweep(e); down.gone = true; app.moving();
  }
  /** Nothing pressed: with a mouse, what could be done to the wall under it. */
  function rest(e) { if (e.pointerType !== 'mouse') return; if (!app.editing()) { V.el.style.cursor = ''; return app.hover(null); } const h = app.pickAt(e.clientX, e.clientY), o = h && app.model().byId.get(h.id); V.el.style.cursor = o ? (V.plan && !o.locked ? 'move' : 'pointer') : ''; app.hover(o && !o.of ? { o, e, p: h.point.slice(0, 2) } : null); }
  function release(e) {
    const was = down; down = null; V.controls.enabled = true; if (!was) return; if (d) return end(e); if (frameBox) { const ids = frameBox.ids; frameBox = null; app.sweep(null); if (ids) app.select(e.shiftKey ? [...new Set([...app.selection(), ...ids])] : ids); return; }
    if (Math.hypot(e.clientX - was.x, e.clientY - was.y) > (was.touch ? 9 : 5)) { app.moved(); return; } if (!app.onModel()) return; const r = app.roomAt(e, was.h); app.tapped(was.h && !(r && was.h.role === 'slab') ? was.h.id : null, e.shiftKey || app.many(), r || null, V.onPlane(e.clientX, e.clientY, z())); app.blip(was.h || r ? 660 : 420);
  }
  function sweep(e) { // left to right takes what is wholly inside, right to left also what it touches
    const p = V.onPlane(down.x, down.y, z()), q = V.onPlane(e.clientX, e.clientY, z()); if (!p || !q) return; const b = bounds([p, q]), touch = e.clientX < down.x, ids = app.kept().items.filter((o) => !o.of && (o.lv?.id || o.level) === app.level().id && ['wall', 'column', 'volume', 'stair', 'railing', 'door', 'window'].includes(o.type) && !o.empty).filter((o) => { const x = o.host ? bounds([along(o.c, o.u, o.w / 2), along(o.c, o.u, -o.w / 2)]) : boxOf(o); return touch ? x.min[0] < b.max[0] && x.max[0] > b.min[0] && x.min[1] < b.max[1] && x.max[1] > b.min[1] : x.min[0] >= b.min[0] && x.max[0] <= b.max[0] && x.min[1] >= b.min[1] && x.max[1] <= b.max[1]; }).map((o) => o.id);
    frameBox = { ids: ids.filter((i) => { const o = app.kept().byId.get(i); return !o.host || !ids.includes(o.host.id); }) }; app.sweep({ x0: down.x, y0: down.y, x1: e.clientX, y1: e.clientY, touch }); V.select(frameBox.ids);
  }

  // ── moving parts
  function begin(e) {
    const o = down.o; if (!down.on) app.tapped(o.id, false, null); const sel = app.selection().length ? app.selection() : [o.id], p = V.onPlane(down.x, down.y, down.h.point[2]); if (!p) { down.o = null; return; }
    if (o.around) { app.say('This railing follows its stair'); down.o = null; return; } if (o.auto) { app.say(`This ${TYPES[o.type].label.toLowerCase()} follows the walls`); down.o = null; return; }
    d = { o: app.kept().byId.get(o.id) || o, p0: p, pz: down.h.point[2], sel, ids: sel.filter(movable) }; app.dragging(true); dragTo(e);
  }
  function dragTo(e) {
    const { o } = d, q = V.onPlane(e.clientX, e.clientY, d.pz); if (!q) return; const loose = e.ctrlKey || e.metaKey, copy = e.altKey, v = sub(q, d.p0), tol = px(9, [...q, d.pz]), step = loose ? 1 : G(); let ops = [], label = 'Moved', text = '', word = '', guides = [];
    if (d.ids.length > 1 || (copy && !o.host)) { let by = [g(v[0], step), g(v[1], step)]; const l = !loose && boxLine(boxesOf(d.ids), v, others(d.ids), tol); if (l) { by = [Math.abs(l.by[0] - v[0]) > 1e-6 ? l.by[0] : by[0], Math.abs(l.by[1] - v[1]) > 1e-6 ? l.by[1] : by[1]]; word = l.word; guides = l.guides; } if (Math.hypot(...by) > 1) ops = [copy ? { op: 'copy', ids: d.ids, by } : { op: 'move', ids: d.ids, by }]; d.by = by; label = copy ? 'Copy' : 'Moved'; text = `${L(by[0])}, ${L(by[1])}`; }
    else if (o.type === 'wall' && o.path.arc) { const k = o.path.near(d.p0), by = g(dot(v, k.n), step); if (by) ops = [{ op: 'push', id: o.id, face: 'left', by, stack: app.stack() }]; label = 'Bends by'; text = L(by); }
    else if (o.type === 'wall') { let by = g(dot(v, o.n), step); const l = !loose && wallLine(o, dot(v, o.n), [...o.lv.walls, ...app.below()], tol); if (l) { by = l.by; word = l.word; guides = l.guides; } if (by) ops = [{ op: 'push', id: o.id, face: 'left', by, stack: app.stack() }]; text = L(Math.abs(by)); }
    else if (o.host) ({ ops, label, text, word, guides } = slide(o, v, q, e, loose, copy, tol));
    else { let by = [g(v[0], step), g(v[1], step)]; const l = !loose && boxLine(boxOf(o), v, others([o.id]), tol); if (l) { by = [Math.abs(l.by[0] - v[0]) > 1e-6 ? l.by[0] : by[0], Math.abs(l.by[1] - v[1]) > 1e-6 ? l.by[1] : by[1]]; word = l.word; guides = l.guides; } if (e.shiftKey || Math.min(...by.map(Math.abs)) < Math.max(...by.map(Math.abs)) * 0.05) by = Math.abs(by[0]) > Math.abs(by[1]) ? [by[0], 0] : [0, by[1]]; if (by[0] || by[1]) ops = [{ op: 'move', ids: [o.id], by }]; d.by = by; text = `${L(by[0])}, ${L(by[1])}`; }
    show(e, ops, label, text, word, guides);
  }
  /** An opening goes along its wall, or on to another wall the pointer is over. */
  function slide(o, v, q, e, loose, copy, tol) {
    const step = loose ? 1 : G(), from = o.at + dot(v, o.u), over = V.plan || copy ? app.kept().level(app.level().id).walls.map((w) => ({ w, k: w.path.near(q) })).filter((x) => x.k.d < x.w.t / 2 + tol && !x.w.of).sort((a, b) => a.k.d - b.k.d)[0] : null, w = over && over.w !== o.host && dist(q, o.host.path.near(q).p) > o.host.t ? over.w : o.host, moved = w !== o.host, o2 = moved ? { ...o, host: w, at: over.k.s, id: copy ? '' : o.id } : o; if (moved && w.len < o.w + 100) return { ops: [], label: TYPES[o.type].label, text: 'Does not fit here', word: '', guides: [] };
    const [lo, hi] = clearOf(copy ? { ...o2, id: '' } : o2), want = moved ? over.k.s : from; let at = g(want - o.w / 2 - lo, step) + lo + o.w / 2, word = '', guides = []; const l = !loose && openingLine(o2, want, [lo, hi], app.kept().items.filter((x) => x.host && !x.of && x.type === o.type), tol); if (l) { at = l.at; word = l.word; guides = l.guides; } at = Math.round(Math.max(lo + o.w / 2, Math.min(hi - o.w / 2, at)) * 10) / 10; if (hi - lo < o.w) return { ops: [], label: TYPES[o.type].label, text: 'Does not fit here', word: '', guides: [] };
    const { id, locked, name, group, mark, ...spec } = o.src, ops = copy ? [{ op: 'add', ...spec, wall: w.id, at }] : moved ? [{ op: 'remove', ids: [o.id] }, { op: 'add', ...spec, id: o.id, wall: w.id, at }] : at !== o.at ? [{ op: 'set', id: o.id, set: { at } }] : []; return { ops, label: 'To the corners', text: `${L(at - o.w / 2 - lo)}  /  ${L(hi - at - o.w / 2)}`, word, guides };
  }
  const boxesOf = (ids) => bounds(ids.map((i) => app.kept().byId.get(i)).filter((o) => o && !o.host).map(boxOf).flatMap((b) => [b.min, b.max]));
  function show(e, ops, label, text, word, guides) { const k = JSON.stringify(ops), it = d || pull; tag(e, label, text, word); V.overlay(lines(guides)); if (k === it.k) return; if (it.word !== word && word) app.blip(990, 0.012); it.word = word; it.k = k; it.ops = ops; it.ok = ops.length ? app.preview(ops) : (app.preview(null), false); app.live(); }
  function end() { const { ops, ok, sel, by } = d; d = null; app.dragging(false); quiet(); app.preview(null); if (!ok || !ops?.length) { app.live(); return; } const ids = app.commit(ops), copied = ops[0].op === 'copy' || (ops.length === 1 && ops[0].op === 'add'); if (ids) { app.select(copied ? ids.filter((i) => !app.model().byId.get(i)?.host || !ids.includes(app.model().byId.get(i).host.id)) : sel); app.movedBy(by, copied); } else app.live(); }

  // ── handles
  function grip(it, phase, e) {
    if (phase === 'start') { pull = { it, z: it.at[2] }; const p = it.free ? V.onPlane(e.clientX, e.clientY, it.at[2]) : null; pull.off = it.free ? (p ? sub(it.at.slice(0, 2), p) : [0, 0]) : V.alongLine(e.clientX, e.clientY, it.at, it.dir) || 0; app.dragging(true); app.hover(null); return; }
    if (!pull) return; const { it: h } = pull; if (phase === 'tap' || phase === 'cancel') { pull = null; app.dragging(false); quiet(); app.preview(null); app.live(); if (phase === 'tap' && h.id === 'turn') app.act('turn'); return; }
    if (phase === 'end') { const { ops, ok } = pull; pull = null; app.dragging(false); quiet(); app.preview(null); if (ok && ops?.length) { const sel = app.selection(), r = app.commit(ops); if (r && sel.length) app.select(sel); } app.live(); return; }
    const loose = e.ctrlKey || e.metaKey; let ops = [], text = '', word = '', guides = [];
    if (h.free) { const q0 = V.onPlane(e.clientX, e.clientY, pull.z); if (!q0) return; const q = add(q0, pull.off), sn = h.raw || loose ? { p: q.map(Math.round), kind: '', guides: [] } : snap(q, { ...app.snapTo(q, h), from: h.from || null }); ops = dist(sn.p, h.at.slice(0, 2)) > 1 || h.raw ? h.to(sn.p) : []; word = KIND[sn.kind] || ''; guides = sn.guides; text = h.from ? L(dist(h.from, sn.p)) : ''; }
    else { const s = V.alongLine(e.clientX, e.clientY, h.at, h.dir); if (s == null) return; const raw = s - pull.off, f = h.twice ? 2 : 1, step = loose || h.fine ? 1 : G(); let by = h.whole != null ? (g(h.whole + raw * f, step) - h.whole) / f : g(raw, step); if (h.wall && !h.wall.path.arc && !loose) { const sg = h.sign || 1, l = wallLine(h.wall, raw * sg, [...h.wall.lv.walls, ...app.below()], px(9, h.at)); if (l) { by = l.by * sg; word = l.word; guides = l.guides; } } if (Math.abs(by) > 0.5) ops = h.by(Math.round(by * 100) / 100); text = h.whole != null ? L(h.whole + by * f) : `${by < 0 ? '-' : '+'}${L(Math.abs(by))}`; pull.by = by; }
    show(e, ops, h.label.replace(/^Drag (the |this |to )?/, '').replace(/^\w/, (c) => c.toUpperCase()), text, word, guides); const o = h.says && app.model().byId.get(app.selection()[0]); if (o) tag(e, h.id === 'turn' ? 'Turned to' : 'Slope', h.says(o), word);
  }
  function abandon() { if (d || pull) { d = null; pull = null; app.dragging(false); quiet(); app.preview(null); app.live(); } if (frameBox) { frameBox = null; app.sweep(null); app.select(app.selection()); } down = null; V.controls.enabled = true; }
  return { press, move, release, grip, abandon, busy: () => !!(d || pull || frameBox), pressing: () => !!down && !d && !frameBox && !down.gone };
}
