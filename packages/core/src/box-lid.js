// The plain box and lid of the wizard, checked the way it is used: shut. The lid is drawn above the box so both can be seen (the parameter lidGap), so nothing in the
// model itself says whether it closes. This file knows the closed position: which sizes cannot work, where the lid's lip needs a notch for a port, and the check rows
// that move the lid onto the box and look again. Pure: the kernels pass their own shapes in.
import { makeScope } from './expr.js';

const r2 = (v) => Math.round(v * 100) / 100, r1up = (v) => Math.ceil(v * 10 - 1e-6) / 10;
export const PORT_DEPTH = 16; // mm: how far behind the wall a connector reaches (a USB-A socket), where the lip must leave room
export const MIN_WALL = 1.2; // mm: the thinnest plastic the scorecard passes (checks.js), so nothing the wizard advises is thinner
const MIN_POST = MIN_WALL, MIN_BRIDGE = MIN_WALL; // the ring of plastic round a screw pilot; the strip of wall over a port
const SIDE = { '-y': 'front', '+y': 'back', '-x': 'left', '+x': 'right' };

/** The lowest room over the floor that holds the board on its posts, with the lid's lip over it. `boardH`: the board with its parts on, where somebody said it; else only the plate is known. */
export const boardNeeds = (w) => w.standoffH + Math.max(w.pcbT, +w.boardH || 0) + w.lipH;
/** Where a port's top and bottom are, from the floor's underside, with the lip's lower edge and the box's rim: everything in mm. */
function heights(w) {
  const board = w.floor + w.standoffH + w.pcbT, rim = w.floor + w.innerH;
  return { board, rim, lip: rim - w.lipH, port: (p) => ({ lo: board + (+p.z || 0), hi: board + (+p.z || 0) + +p.h }) };
}
/** The outside of the closed box, in mm: { length, width, height }. */
export const outsideOf = (w) => ({ length: r2(w.pcbL + 2 * w.clr + 2 * w.wall + (+w.roomL || 0)), width: r2(w.pcbW + 2 * w.clr + 2 * w.wall + (+w.roomW || 0)), height: r2(w.floor + w.innerH + w.lidT) });
/** The sizes that give the box one outside size: what stands inside follows, and the mount holes stay on the board (`inset`: the inset asked for). */
export function fromOutside(w, axis, mm, inset = w.holeInset) {
  const n = { ...w, ...(axis === 'height' ? { innerH: r2(mm - w.floor - w.lidT) } : { [axis === 'length' ? 'pcbL' : 'pcbW']: r2(mm - 2 * w.clr - 2 * w.wall) }) };
  return { ...n, holeInset: Math.min(n.pcbL, n.pcbW) > 1 ? Math.min(inset, r2(Math.min(n.pcbL, n.pcbW) / 2 - 0.5)) : inset };
}
/** What the lid's lip takes of the room inside, in words: it stands along the walls, so a thing as large as the inside has to end under it. '' for a flat lid. */
export const lipWords = (w, len = (v) => `${r2(v)} mm`) => (w.lipH > 0 ? `The lid's lip takes ${len(w.lipTol + w.lipW)} along each wall in the top ${len(w.lipH)}.` : '');
/** Does the closed lid's lip reach down past the top of this port? */
export const needsNotch = (w, p) => w.lipH > 0 && heights(w).port(p).hi > heights(w).lip + 1e-6;

/**
 * The sizes that cannot make a box that closes, with the reason: [{ key, text }]. `len(mm)` writes a length (the picked unit). Empty when it can be made.
 */
export function wizardProblems(w, len = (v) => `${r2(v)} mm`) {
  const out = [], bad = (key, text) => out.push({ key, text }), H = heights(w);
  const NAMES = { pcbL: 'Length', pcbW: 'Width', pcbT: 'Board thickness', wall: 'Wall', floor: 'Floor', lidT: 'Lid', innerH: 'Height', standoffD: 'Standoff Ø' };
  for (const [k, n] of Object.entries(NAMES)) if (!(w[k] > 0)) bad(k, w[k] <= 0 && (k === 'innerH' || /^pcb[LW]$/.test(k)) ? `That leaves no room inside. Make the box more than ${len(r2(k === 'innerH' ? w.floor + w.lidT : 2 * w.clr + 2 * w.wall))} ${{ pcbL: 'long', pcbW: 'wide', innerH: 'high' }[k]}.` : `${n} needs a size above 0.`);
  for (const [k, n] of [['clr', 'Room round the board'], ['cornerR', 'Corner radius'], ['standoffH', 'Standoff height'], ['screwD', 'Screw pilot Ø'], ['holeInset', 'Mount hole inset'], ['lipH', 'Lid lip'], ['lipTol', 'Lip tolerance']]) if (!(w[k] >= 0)) bad(k, `${n} needs a number, 0 or more.`);
  if (out.length) return out;
  for (const [k, n] of [['wall', 'Walls of'], ['floor', 'A floor of'], ['lidT', 'A lid of']]) if (w[k] < MIN_WALL - 1e-6) bad(k, `${n} ${len(w[k])} ${k === 'wall' ? 'are' : 'is'} too thin. The thinnest that prints well is ${len(MIN_WALL)}.`);
  const roomL = +w.roomL || 0, roomW = +w.roomW || 0; // room beyond the clearance, both ends together: the box is larger than its board needs
  if (roomL < -1e-6 || roomW < -1e-6) bad('room', `The board is ${len(w.pcbL)} × ${len(w.pcbW)}, so the box needs ${len(r2(w.pcbL + 2 * w.clr + 2 * w.wall))} × ${len(r2(w.pcbW + 2 * w.clr + 2 * w.wall))} or more outside. For another board, say its size: "board 50 x 30 mm".`);
  const high = (inner) => len(r1up(inner + w.floor + w.lidT)); // heights are said of the closed box, as everywhere else
  const loose = w.board === 'none', inL = w.pcbL + 2 * w.clr + Math.max(0, roomL), inW = w.pcbW + 2 * w.clr + Math.max(0, roomW), need = loose ? w.lipH : boardNeeds(w), ri = Math.max(w.cornerR - w.wall, 0);
  if (w.innerH < need - 1e-6) bad('innerH', `The lid cannot close: its lip would press on the ${loose ? 'floor' : +w.boardH > w.pcbT ? 'parts of the board' : 'board'}. Make the box ${high(need)} high or more, or the lip shorter.`);
  if (w.standoffH > 0 && w.screwD > 0 && (w.standoffD - w.screwD) / 2 < MIN_POST - 1e-6) bad('screwD', w.screwD >= w.standoffD ? `The screw pilot is as wide as the standoff, so no standoff is left. Make the standoff ${len(r1up(w.screwD + 2 * MIN_POST))} or more.` : `The standoff wall is too thin round the screw. Make the standoff ${len(r1up(w.screwD + 2 * MIN_POST))} or more.`);
  if (w.cornerR > Math.min(inL, inW) / 2 + w.wall) bad('cornerR', `The corner radius is more than half the box. Use ${len(Math.floor((Math.min(inL, inW) / 2 + w.wall) * 10) / 10)} or less.`);
  else {
    const gl = w.clr + Math.max(0, roomL) / 2, gw = w.clr + Math.max(0, roomW) / 2, hits = (r) => r > gl && r > gw && Math.hypot(r - gl, r - gw) > r + 1e-6; // the board's corner against the inner corner's arc
    if (!loose && hits(ri)) { let r = Math.floor(ri * 10) / 10; while (r > 0 && hits(r)) r = r2(r - 0.1); bad('cornerR', `The board's corners would hit the rounded corners. Use a corner radius of ${len(Math.floor((w.wall + r) * 10 + 1e-6) / 10)} or less, or more clearance.`); }
  }
  if (loose) { /* no board, no mount holes */ } else if (w.holeInset >= Math.min(w.pcbL, w.pcbW) / 2) bad('holeInset', `The mount holes cross the middle of the board. Use an inset under ${len(Math.min(w.pcbL, w.pcbW) / 2)}.`);
  else if (w.screwD > 0 && w.holeInset < w.screwD / 2) bad('holeInset', `The mount holes run off the board's edge. Use an inset of ${len(r1up(w.screwD / 2))} or more.`);
  if (w.lipH > 0 && 2 * w.lipTol >= Math.min(inL, inW) - 2) bad('lipTol', 'The lip tolerance leaves no lip.');
  (w.ports || []).forEach((p, i) => {
    const key = `port${i}`, name = p.name || `Port ${i + 1}`, horiz = /x$/.test(p.side || '-y'), half = (horiz ? inW : inL) / 2, q = H.port(p);
    if (!(+p.w > 0 && +p.h > 0) || !Number.isFinite(+p.along) || !Number.isFinite(+p.z)) return bad(key, `${name}: give the opening a width and a height.`);
    if (Math.abs(+p.along) + p.w / 2 > half + 1e-6) bad(key, `${name} runs past the end of the ${SIDE[p.side || '-y']} wall. The wall is ${len(2 * half)} long inside.`);
    else if (ri > 0 && Math.abs(+p.along) + p.w / 2 > half - ri + 1e-6) { // an opening that ends inside a rounded corner leaves a thin upright edge there
      const over = Math.ceil((Math.abs(+p.along) + p.w / 2 - half + ri) * 10 - 1e-6) / 10, r = Math.floor((w.wall + half - Math.abs(+p.along) - p.w / 2) * 10 + 1e-6) / 10;
      bad(key, `${name} runs into the rounded corner of the ${SIDE[p.side || '-y']} wall, which would leave a thin strip there. Move it ${len(over)} towards the middle, or use a corner radius of ${len(r)} or less.`);
    }
    if (q.lo < w.floor - 1e-6) bad(key, `${name} cuts into the floor. Lift it by ${len(r1up(w.floor - q.lo))}.`);
    if (q.hi > H.rim + 1e-6) bad(key, `${name} is taller than the box. Make the box ${high(q.hi - w.floor)} high or more.`);
    else if (H.rim - q.hi > 1e-6 && H.rim - q.hi < MIN_BRIDGE - 1e-6) bad(key, `${name} leaves only ${len(H.rim - q.hi)} of wall above it. Make the box ${high(q.hi - w.floor + MIN_BRIDGE)} high or more.`);
    (w.ports || []).slice(0, i).forEach((o, k) => { // two openings side by side, or one over the other: the strip between them
      if ((o.side || '-y') !== (p.side || '-y')) return; const e = H.port(o), across = Math.abs(p.along - o.along) - (+p.w + +o.w) / 2, up = Math.max(q.lo, e.lo) - Math.min(q.hi, e.hi), gap = up < 0 ? across : across < 0 ? up : 0;
      if (gap > 1e-6 && gap < MIN_BRIDGE - 1e-6) bad(key, `${name} leaves only ${len(gap)} of wall between it and ${o.name || `Port ${k + 1}`}. Move them ${len(r1up(MIN_BRIDGE - gap))} further apart, or let them meet.`);
    });
  });
  return out;
}

/** The cut that takes a port's connector through the lip: fields of a box feature on the lid, in the exploded position, following the parameters. */
export function notchFields(p, z) {
  const side = p.side || '-y', horiz = /x$/.test(side), sign = side[0] === '-' ? '-' : '', inside = horiz ? 'inL' : 'inW', D = `min(${PORT_DEPTH}, ${inside}/2)`, across = `${p.w} + 2*lipTol`, at = `${sign}(${inside}/2 + 0.5 - ${D}/2)`, along = String(p.along ?? 0);
  return { name: `${p.name || 'Port'} lip notch`, body: 'Lid', op: 'cut', anchor: 'bottom', size: [...(horiz ? [D, across] : [across, D]), `min(${z} + ${p.h ?? 3}/2 + lipTol, baseH) - baseH + lipH + 0.5`], pos: [...(horiz ? [at, along] : [along, at]), 'baseH + lidGap - lipH - 0.5'] };
}

/**
 * The ops that keep the lid's lip clear of every port after a size changed: a notch where the closed lid would cover one now, none where it no longer does. The same notch as the wizard makes.
 */
export function notchOps(P) {
  const F = (P && P.features) || [], lip = F.find((f) => f.name === 'Lid lip' && f.type === 'shell_box'), ops = []; if (!lip || lip.locked || F.some((f) => f.type === 'enclosure')) return ops;
  let sc; try { sc = makeScope(P.params); const H = sc.ev('baseH'), under = H - (lip.suppressed ? 0 : sc.ev('lipH'));
    for (const f of F) {
      if (f.type !== 'box' || f.op !== 'cut' || f.body !== '*' || f.suppressed || (f.anchor || 'center') !== 'center') continue; const inX = /\bwall\b/.test(String(f.size[0])), inY = /\bwall\b/.test(String(f.size[1])); if (inX === inY) continue;
      const z = sc.ev(f.pos[2]), h = sc.ev(f.size[2]), need = z + h / 2 > under + 1e-6 && z - h / 2 < H, k = inX ? 0 : 1, name = `${f.name || 'Port'} lip notch`, had = F.find((x) => x.name === name && x.body === lip.body);
      if (had ? need === !had.suppressed : !need) continue;
      if (had) ops.push({ op: 'update_feature', id: had.id, set: { suppressed: !need } }); else ops.push({ op: 'add_feature', feature: { type: 'box', ...notchFields({ name: f.name, side: `${sc.ev(f.pos[k]) < 0 ? '-' : '+'}${'xy'[k]}`, along: f.pos[1 - k], w: f.size[1 - k], h: f.size[2] }, f.pos[2]), body: lip.body } });
    }
  } catch (_) { return []; }
  return ops;
}

/**
 * The ops that make the box larger or smaller round the same board. The board's own sizes (pcbL, pcbW), its posts and the openings beside it stay: the room between the board and the
 * walls is a parameter of its own, roomL and roomW, which the inside sizes follow. A project made without them gets them here. room: { roomL?, roomW? } in mm.
 */
export function roomOps(P, room) {
  const ops = [], has = (n) => (P.params || []).find((p) => p.name === n), t = (v) => String(Math.round(v * 1000) / 1000 || 0);
  for (const [name, inside] of [['roomL', 'inL'], ['roomW', 'inW']]) {
    if (room[name] === undefined) continue;
    ops.push({ op: 'set_param', name, expr: t(room[name]) });
    const e = has(inside); if (e && !new RegExp(`\\b${name}\\b`).test(e.expr)) ops.push({ op: 'set_param', name: inside, expr: `${/^[\w\s+*]+$/.test(e.expr) ? e.expr : `(${e.expr})`} + ${name}` });
    const old = `min(${PORT_DEPTH}, ${inside}/2)`, now = `min(${PORT_DEPTH} + ${name}/2, ${inside}/2)`; // the way of a connector through the lid's lip: it stays at the board, so it reaches in deeper
    for (const f of P.features || []) { const set = {}; for (const k of ['size', 'pos']) if (Array.isArray(f[k]) && f.op === 'cut' && f[k].some((x) => String(x).includes(old))) set[k] = f[k].map((x) => String(x).split(old).join(now)); if (Object.keys(set).length) ops.push({ op: 'update_feature', id: f.id, set }); }
  }
  return ops;
}

const DERIVED = { outL: /^inL\+2\*wall$/, outW: /^inW\+2\*wall$/, inL: /^\(?pcbL\+2\*clr\)?$|\broomL\b/, inW: /^\(?pcbW\+2\*clr\)?$|\broomW\b/, baseH: /^(?:floorT\+innerH|innerH\+floorT)$/ };
/**
 * A size of the plain box that follows from others (outside and inside length and width, base height), given a value: the ops that set the room inside instead, so the walls, the lid and its lip
 * all follow. null when the name is no such size, or the expression is the one it follows from. Throws, with the reason, when the box cannot be that size.
 */
export function boxSizeOps(P, name, expr) {
  const own = DERIVED[name], par = (n) => ((P && P.params) || []).find((p) => p.name === n), t = (v) => String(Math.round(v * 1000) / 1000 || 0); if (!own || own.test(String(expr).replace(/\s+/g, ''))) return null;
  if (!['pcbL', 'pcbW', 'clr', 'wall', 'inL', 'inW', 'outL', 'outW', 'baseH', 'floorT', 'innerH'].every(par) || !P.features.some((f) => f.type === 'shell_box' && f.op === 'add' && !f.suppressed && Array.isArray(f.size) && f.size[0] === 'outL' && f.size[1] === 'outW')) return null;
  const sc = makeScope(P.params.map((p) => ({ ...p }))), now = (n) => sc.ev(n), v = sc.ev(String(expr)), link = (n, to) => (DERIVED[n].test(par(n).expr.replace(/\s+/g, '')) ? [] : [{ op: 'set_param', name: n, expr: to }]); if (!Number.isFinite(v)) return null;
  const none = (least, how) => new Error(`That leaves no room inside. Make the box more than ${r2(least)} mm ${how}.`);
  if (name === 'baseH') { const h = v - now('floorT'); if (!(h > 0)) throw none(now('floorT'), 'high'); return [{ op: 'set_param', name: 'innerH', expr: t(h) }, ...link('baseH', 'floorT + innerH')]; }
  const X = name.slice(-1), pcb = `pcb${X}`, room = `room${X}`, inside = name[0] === 'o' ? v - 2 * now('wall') : v, left = inside - 2 * now('clr'), had = par(room) ? now(room) : 0, how = X === 'L' ? 'long' : 'wide';
  const board = P.features.find((f) => f.op === 'ref' && Array.isArray(f.size) && f.size[0] === 'pcbL'), given = board && !board.suppressed && !par(pcb).follows, ops = [], size = now(pcb);
  if (given) { if (left < size - 1e-6) throw new Error(`The board is ${r2(size)} mm ${how}, so the box has to be ${r2(size + 2 * now('clr') + 2 * now('wall'))} mm ${how} or more outside.`); ops.push(...roomOps(P, { [room]: left - size })); }
  else {
    const to = left - had; if (!(to > 0)) throw none(had + 2 * now('clr') + 2 * now('wall'), how); ops.push({ op: 'set_param', name: pcb, expr: t(to), ...(par(pcb).follows ? { follows: par(pcb).follows } : {}) });
    const inset = Math.round((Math.min(to, now(X === 'L' ? 'pcbW' : 'pcbL')) / 2 - 0.5) * 100) / 100; if (par('holeInset') && inset > 0 && now('holeInset') > inset) ops.push({ op: 'set_param', name: 'holeInset', expr: t(inset) }); // the posts stay on the board
  }
  if (!ops.some((o) => o.name === `in${X}`)) ops.push(...link(`in${X}`, `pcb${X} + 2*clr${par(room) ? ` + ${room}` : ''}`));
  return [...ops, ...link(`out${X}`, `in${X} + 2*wall`)];
}
/** The ops that tie the sizes of a box back together where one was once set to a plain number: the outside it has stays. */
export function boxLinkOps(P) {
  return ['outL', 'outW', 'inL', 'inW', 'baseH'].flatMap((n) => { const p = ((P && P.params) || []).find((q) => q.name === n); if (!p || p.locked || DERIVED[n].test(String(p.expr).replace(/\s+/g, '')) || n[0] === 'i' && P.params.some((q) => q.name === n.replace('in', 'out') && !DERIVED[q.name].test(q.expr.replace(/\s+/g, '')))) return []; try { return boxSizeOps(P, n, p.expr) || []; } catch (_) { return []; } });
}

/** How far each body moves to be where it is used: Map body -> [dx, dy, dz]. Only for a lid drawn above its box (lidGap, or the 8 mm of older projects) that nothing moved since. */
export function closedMoves(P) {
  const out = new Map(), sc = makeScope((P && P.params) || []), GAP = /\blidGap\b/, OLD = /^\s*baseH \+ 8\b/;
  for (const f of (P && P.features) || []) {
    if (f.suppressed || f.op !== 'add' || !Array.isArray(f.pos) || out.has(f.body)) continue; const z = String(f.pos[2]), old = !GAP.test(z) && OLD.test(z); if (!old && !GAP.test(z)) continue;
    let gap; try { gap = old ? 8 : sc.ev('lidGap'); } catch (_) { continue; }
    if (gap > 0 && !P.features.some((g) => !g.suppressed && (g.body === f.body || g.body === '*') && ['transform', 'align', 'warp', 'mirror_body', 'pattern_body'].includes(g.type))) out.set(f.body, [0, 0, -gap]);
  }
  return out;
}
/**
 * The build the way it is used: the bodies of closedMoves moved to where they sit, the rest untouched. This is the one place that decides it. The analyses
 * (analysis/setup.js) and the outside size in the report read the design shut; the view, the section, the print plate and every exported file keep it as drawn.
 * Returns the build itself when nothing is drawn open.
 */
export function asUsed(P, build) {
  const moves = closedMoves(P), shut = ((build && build.bodies) || []).filter((b) => moves.has(b.name)).map((b) => b.name); if (!shut.length) return build;
  const by = (pos, m) => { const out = Float32Array.from(pos); for (let i = 0; i < out.length; i++) out[i] += m[i % 3]; return out; };
  return { ...build, shut, bodies: build.bodies.map((b) => {
    const m = moves.get(b.name); if (!m) return b;
    const g = b.mesh || b.view, mesh = g && { ...g, pos: by(g.pos, m) };
    return { ...b, ...(mesh ? { mesh, view: mesh } : {}), ...(b.bbox ? { bbox: { min: b.bbox.min.map((v, k) => v + m[k]), max: b.bbox.max.map((v, k) => v + m[k]) } } : {}) };
  }) };
}
/** What a condition or a joint says about a place on a body that is drawn open, moved with that body: a mount's box, a joint's point. Changes `conditions` and `joints` in place. */
export function placesAsUsed(P, build, conditions, joints = []) {
  const moves = closedMoves(P), box = (n) => ((build && build.bodies) || []).find((b) => b.name === n && b.bbox)?.bbox, has = (bb, p) => bb && [0, 1, 2].every((k) => p[k] >= bb.min[k] - 0.01 && p[k] <= bb.max[k] + 0.01);
  if (!moves.size) return;
  for (const m of (conditions && conditions.mounts) || []) { const mv = moves.get(m.body); if (mv && Array.isArray(m.box)) m.box = m.box.map((v, i) => v + mv[i >> 1]); }
  for (const j of joints) for (const [n, mv] of moves) if (Array.isArray(j.where) && has(box(n), j.where) && !build.bodies.some((b) => !moves.has(b.name) && has(b.bbox, j.where))) { j.where = j.where.map((v, k) => v + mv[k]); break; }
}
/** One plain sentence for a result or a report, or '' when nothing is drawn open. */
export const shutText = (P, build) => { const l = (asUsed(P, build) || {}).shut || []; return l.length ? `Worked out with the ${l.map((n) => (n === 'Lid' ? 'lid' : n)).join(' and ')} on.` : ''; };

/** The wall openings of the design as boxes [x0,x1,y0,y1,z0,z1], each reaching 2 mm further in than the wall: what must stay free when the lid is on. */
/** The slots of a row that go through a side wall, each as the largest box that fits in it. */
function slotBoxes(f, ev) {
  const [a, b, c] = (f.rot || [0, 0, 0]).map((v) => ev(v) * Math.PI / 180), turn = ([x, y, z]) => { [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)]; [x, z] = [x * Math.cos(b) + z * Math.sin(b), z * Math.cos(b) - x * Math.sin(b)]; return [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z]; };
  const W = ev(f.width), h = [[ev(f.length) - 0.3 * W, 0, 0], [0, 0.7 * W, 0], [0, 0, ev(f.h)]].map(turn), half = [0, 1, 2].map((k) => h.reduce((s, v) => s + Math.abs(v[k]), 0) / 2); if (Math.abs(h[2][2]) > 0.05 || (f.anchor || 'center') !== 'center') return [];
  const at = f.pos.map(ev), step = (f.patD || [0, 0, 0]).map(ev), n = f.pat === 'linear' ? Math.max(1, Math.round(ev(f.patN))) : 1; return Array.from({ length: n }, (_, i) => ({ name: f.name, box: [0, 1, 2].flatMap((k) => [at[k] + step[k] * i - half[k], at[k] + step[k] * i + half[k]]) }));
}
function portBoxes(P, bb, body) {
  const sc = makeScope(P.params || []), out = [], DRILLED = { hole: ['d', 'd'], rect_hole: ['w', 'h'], slot_hole: ['width', 'width'] };
  for (const f of P.features || []) {
    if (f.op !== 'cut' || f.suppressed || !(f.type === 'box' && f.body === '*' || DRILLED[f.type] && f.body === body && /^[+-][xy]$/.test(f.dir || '') || f.type === 'slot' && f.body === body)) continue;
    try {
      if (f.type === 'slot') { out.push(...slotBoxes(f, sc.ev)); continue; }
      const c = f.pos.map(sc.ev); let b;
      if (f.type === 'box') { const s = f.size.map(sc.ev); b = [0, 1, 2].flatMap((k) => (f.anchor === 'min' ? [c[k], c[k] + s[k]] : k === 2 && f.anchor === 'bottom' ? [c[k], c[k] + s[k]] : [c[k] - s[k] / 2, c[k] + s[k] / 2])); }
      else { // a hole drilled through a side wall: a square that fits in it
        const r = Math.min(...DRILLED[f.type].map((k) => sc.ev(f[k]))) / 2 * (f.type === 'hole' ? 0.7 : 0.95), a = f.dir[1] === 'x' ? 0 : 1, n = f.dir[0] === '+' ? 1 : -1, d = sc.ev(f.depth), to = c[a] + n * d; if (!(d > 0) || Math.abs(c[a]) < Math.abs(to)) continue;
        b = [0, 1, 2].flatMap((k) => (k === a ? [Math.min(c[a], to), Math.max(c[a], to)] : [c[k] - r, c[k] + r]));
      }
      for (const k of [0, 1]) { if (b[2 * k] <= bb.min[k] + 0.01 && b[2 * k + 1] < bb.max[k]) b[2 * k + 1] += 2; else if (b[2 * k + 1] >= bb.max[k] - 0.01 && b[2 * k] > bb.min[k]) b[2 * k] -= 2; }
      out.push({ name: f.name, box: b });
    } catch (_) { /* a size that cannot be read fails its own step */ }
  }
  return out;
}
/**
 * Why the lid does not hold on its box, or '': the lip that goes into it has more play than it was made with, or the plate is smaller than the opening. The lid is pushed along each way by its
 * tolerance and 0.15 mm more: a lip that fits meets the wall there.
 */
function looseLid(P, h, lid, box, mv, tol) {
  const val = (n, d) => { try { const v = makeScope(P.params || []).ev(n); return Number.isFinite(v) ? v : d; } catch (_) { return d; } }, low = lid.bbox && lid.bbox.min[2] + mv[2], rim = box.bbox && box.bbox.max[2], words = ['lengthwise', 'sideways'];
  const plate = P.features.find((f) => f.body === lid.name && f.op === 'add' && !f.suppressed && f.type === 'box' && Array.isArray(f.size)), shell = P.features.find((f) => f.body === box.name && f.op === 'add' && !f.suppressed && f.type === 'shell_box' && Array.isArray(f.size));
  if (plate && shell) for (const k of [0, 1]) { const a = val(plate.size[k], NaN), b = val(shell.size[k], NaN) - 2 * val(shell.wall, NaN); if (a < b + 0.5) return `${lid.name} is ${r2(a)} mm ${k ? 'wide' : 'long'} and the opening of ${box.name} ${r2(b)} mm, so it falls in`; }
  if (!(low < rim - 0.3)) return ''; // a flat lid has no lip to hold it
  const push = val('lipTol', 0.25) + 0.15, free = [0, 1].filter((k) => [1, -1].every((n) => h.overlap(lid.shape, box.shape, mv.map((v, i) => (i === k ? v + n * push : v))) <= tol));
  return free.length ? `${lid.name} slides about ${free.map((k) => words[k]).join(' and ')}: its lip does not reach the walls of ${box.name}` : '';
}
/**
 * The check row for the closed position, or null when the design has no lid drawn open. h: { bodies: [{ name, shape, bbox }], refs: [{ name, shape }],
 * overlap(a, b, move) -> mm3 of a moved by `move` inside b, inBox(a, box, move) -> mm3 of it inside a box }.
 */
export function closedRow(P, h, tol = 0.05) {
  const moves = closedMoves(P), hits = []; let lids = 0;
  for (const lid of h.bodies) {
    const mv = moves.get(lid.name); if (!mv) continue; lids++;
    for (const o of [...h.bodies.filter((b) => !moves.has(b.name)), ...h.refs]) { const v = h.overlap(lid.shape, o.shape, mv); if (v > tol) hits.push({ a: lid.name, b: o.name, volume_mm3: r2(v), text: `${lid.name} runs into ${o.name} by ${r2(v)} mm³` }); }
    const box = h.bodies.find((b) => !moves.has(b.name)), slack = box && !hits.some((x) => x.a === lid.name && x.b === box.name) ? looseLid(P, h, lid, box, mv, tol) : ''; if (slack) hits.push({ a: lid.name, b: box.name, text: slack });
    for (const p of box ? portBoxes(P, box.bbox, box.name) : []) { if (hits.some((x) => x.a === lid.name && x.b === p.name)) continue; const v = h.inBox(lid.shape, p.box, mv); if (v > tol) hits.push({ a: lid.name, b: p.name, volume_mm3: r2(v), text: `${lid.name} covers part of ${p.name}` }); }
  }
  return lids ? { id: 'closed', label: 'The lid closes', pass: !hits.length, detail: hits.length ? `with the lid on: ${hits.map((x) => x.text).join('; ')}` : 'with the lid on, it clears the box, the board and every opening', items: hits } : null;
}
