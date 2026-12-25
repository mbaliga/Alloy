// Strain relief (a template). expand() and the checks share plan(): the fields and the enclosure frame (values.frame / input.frame, given by
// Forge) become a tongue that stands out of the case with a saddle for the cable and two slots for a cable tie. Forge builds it; this
// package never makes geometry itself.
//
// Frame: x = length, y = up, z = width. The tongue points outward along n (one of -x, +x, -z, +z); t runs along that wall. The cable lies
// along n on the saddle, the tie goes down one slot, under the tongue through a recess, up the other, and pulls the cable onto three ribs.
// Two ways out:
//   hole   the cable goes through a round hole in the side wall, placed where neither an opening nor a part inside is in its way
//   port   the cable is plugged into a connector; the tongue stands under that opening and holds the cable behind the plug
const T = 3.6; // tongue thickness (mm)
const TIE = { slot: 2.0, room: 0.8, recess: 1.4 }; // slot across the tie's thickness, extra room along its width, depth of the recess under the tongue
const INTO = 1.0; // how far the tongue reaches into the wall, so it fuses (never more than the wall less 0.6 mm)
const RIB = 0.5; // how far the ribs stand into the cable (mm)
const PLUG = 24; // mm from the wall to the middle of the tie behind a plug: a typical moulded plug and its boot
const PULL = 60; // N: the cord pull test for appliances of 1 to 4 kg (IEC 60335-1), a typical value
const SAFE_MPA = 8; // MPa across the layers of a printed part, a cautious rule of thumb
const NOT_A_CABLE = /(^|[^a-z])(led|btn|button|key|sw\d*|switch|reset|boot|sd|tf|sim|card|mic|sensor|cam|camera|lens|ir|cap|chip|pad|antenna|ant)([^a-z]|$)/i; // openings nobody plugs a cable into, by the part's name
const DIRS = { left: [2, -1], right: [2, 1], front: [0, -1], rear: [0, 1] };
const FACE = { left: 'left (-z)', right: 'right (+z)', front: 'front (-x)', rear: 'rear (+x)' };
const an = (v) => (/^(8|11(\D|$)|18(\D|$))/.test(String(v)) ? 'an' : 'a'); // an 8 mm cable
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const meets = (a, b) => [0, 1, 2].every((k) => Math.min(a.hi[k], b[2 * k + 1]) - Math.max(a.lo[k], b[2 * k]) > 0.01);

/** The wall an opening comes out through, as a key of DIRS, or null (the top and bottom faces). */
function wallOf(o, F) {
  for (const k of ['left', 'right', 'rear', 'front']) { const [a, s] = DIRS[k]; if (s > 0 ? o.box[2 * a + 1] > F.outer.max[a] + 3 : o.box[2 * a] < F.outer.min[a] - 3) return k; }
  return null;
}

function plan(v, F) {
  if (!F) return { ok: false, reason: 'there is no enclosure to fix a cable to' };
  const cable = num(v.cable, 5), tie = num(v.tie, 2.5);
  if (!(cable >= 1.5 && cable <= 14)) return { ok: false, reason: `${an(cable)} ${cable} mm cable is outside the 1.5 to 14 mm this is made for` };
  const side = DIRS[v.side] ? v.side : null;
  const hole = () => holePlan(v, F, cable, tie, side), port = () => portPlan(v, F, cable, tie, side);
  if (v.exit === 'hole') return hole();
  if (v.exit === 'port') return port();
  const h = hole(); if (h.ok) return { ...h, auto: 'exit auto: a hole in the wall' };
  const p = port(); if (p.ok) return { ...p, auto: `exit auto: holds the cable plugged into ${p.port}, because ${h.reason}` };
  return { ok: false, reason: `${h.reason}; and ${p.reason}` };
}

/** The tongue as boxes and holes. at = { face: key of DIRS, c: place along the wall, yTop: underside of the cable, y0: underside of the tongue, reach } */
function tongue(F, cable, tie, at) {
  const [A, s] = DIRS[at.face], B = A === 0 ? 2 : 0, wallAt = s > 0 ? F.outer.max[A] : F.outer.min[A];
  const into = Math.max(0.3, Math.min(INTO, F.wall - 0.6)), slotAt = cable / 2 + 0.6 + TIE.slot / 2, W = 2 * (slotAt + TIE.slot / 2 + 2.4), tw = tie + TIE.room, L = at.reach + tw / 2 + 3;
  const yt = at.y0 + T, adds = [], cuts = [];
  const box = (list, name, n0, n1, y0, y1, t0, t1) => { const lo = [0, y0, 0], hi = [0, y1, 0]; const a = wallAt + s * n0, b = wallAt + s * n1; lo[A] = Math.min(a, b); hi[A] = Math.max(a, b); lo[B] = at.c + t0; hi[B] = at.c + t1; list.push({ type: 'box', name, lo: lo.map(r2), hi: hi.map(r2) }); };
  box(adds, 'tongue', -into, L, at.y0, yt, -W / 2, W / 2);
  const sadW = cable + 0.8, top = Math.max(at.yTop, yt);
  if (top > yt + 0.05) box(adds, 'saddle', at.reach - tw / 2 - 3, L, yt - 0.2, top, -W / 2, W / 2);
  for (const d of [-tw / 2 - 1.6, 0, tw / 2 + 1.6]) box(adds, 'rib', at.reach + d - 0.5, at.reach + d + 0.5, top - 0.2, top + RIB, -sadW / 2, sadW / 2);
  for (const q of [-1, 1]) box(cuts, 'tie slot', at.reach - tw / 2, at.reach + tw / 2, at.y0 - 0.2, top + 0.2, q * slotAt - TIE.slot / 2, q * slotAt + TIE.slot / 2);
  box(cuts, 'tie recess', at.reach - tw / 2, at.reach + tw / 2, at.y0 - 0.2, at.y0 + TIE.recess, -slotAt - TIE.slot / 2, slotAt + TIE.slot / 2);
  return { adds, cuts, W: r2(W), L: r2(L), A, B, s, wallAt, into, net: r2((W - 2 * TIE.slot) * (top - at.y0 - TIE.recess)), root: r2(W * T) };
}

function holePlan(v, F, cable, tie, side) {
  const d = r2(cable + 0.6), r = d / 2, reach = num(v.reach, 0) > 0 ? v.reach : 10, yLo = F.bottom.y + T, yHi = F.side.y[1] - r - 0.8;
  if (yHi - r < yLo) {
    const most = Math.floor((F.side.y[1] - F.bottom.y - T - 1.4) * 2) / 2;
    return { ok: false, reason: `the wall of this ${F.architecture} base is ${r2(F.side.y[1] - F.bottom.y)} mm high, too low for ${an(cable)} ${cable} mm cable${most >= 1.5 ? ` (up to ${most} mm fits)` : ''}` };
  }
  const faces = side ? [side] : ['right', 'left'];
  if (faces.some((f) => DIRS[f][0] === 0)) return { ok: false, reason: 'a cable hole goes in the left or right wall; the front and rear walls are for a plugged cable' };
  const place = num(v.position, NaN), room = Math.max(5, 1.2 * cable); // mm of free run inside, so the cable can turn
  let first = null;
  for (const face of faces) {
    const s = DIRS[face][1], wallAt = s > 0 ? F.outer.max[2] : F.outer.min[2], inner = wallAt - s * F.wall;
    const half = cable / 2 + 7, x0 = F.side.x[0] + half, x1 = F.side.x[1] - half, mid = (x0 + x1) / 2;
    if (x1 < x0) return { ok: false, reason: `the case is too short for ${an(cable)} ${cable} mm cable and its tie` };
    const xs = []; for (let k = 0; k <= (x1 - x0) / 2 + 1e-9; k += 0.5) xs.push(mid + k, mid - k);
    for (const x of Number.isFinite(place) ? [place] : xs) for (let y = yLo + r; y <= yHi + 1e-9; y += 0.25) {
      const path = { lo: [x - r, y - r, Math.min(inner, inner - s * room)], hi: [x + r, y + r, Math.max(wallAt, inner)] }, zi = [Math.min(wallAt, inner - s * room), Math.max(wallAt, inner - s * room)];
      path.lo[2] = zi[0]; path.hi[2] = zi[1];
      const part = (F.inside || []).find((o) => meets(path, o.box)); if (part) { first = first || `${part.name} is right behind the wall`; continue; }
      const at = { face, c: x, y0: Math.max(F.bottom.y, y - r - T), yTop: y - cable / 2, reach }, g = tongue(F, cable, tie, at);
      const o = (F.open || []).find((q) => g.adds.concat(path).some((a) => meets(a, q.box))); if (o) { first = first || `${o.name} is in the way`; continue; }
      const pos = [r2(x), r2(y), r2(wallAt + s * 0.2)];
      return { ok: true, mode: 'hole', face, cable, tie, ...g, hole: { d, depth: r2(F.wall + 1.2), pos, dir: s > 0 ? '-z' : '+z' }, at };
    }
  }
  return { ok: false, reason: `no place on the ${faces.join(' or ')} wall lets ${an(cable)} ${cable} mm cable in${first ? ` (${first})` : ''}` };
}

function portPlan(v, F, cable, tie, side) {
  const want = String(v.port || '').trim().toLowerCase(), list = (F.open || []).filter((o) => o.kind === 'port').map((o) => ({ o, name: o.name.replace(/^port:\s*/, ''), face: wallOf(o, F), cable: o.part ? o.part === 'connector' : !NOT_A_CABLE.test(o.name.replace(/_/g, ' ')) }));
  const usable = list.filter((p) => p.face && (!side || p.face === side) && (want ? p.name.toLowerCase() === want : p.cable));
  if (want && !list.some((p) => p.name.toLowerCase() === want)) return { ok: false, reason: `there is no opening named "${v.port}" (${list.map((p) => p.name).join(', ') || 'this case has none'})` };
  if (!usable.length) return { ok: false, reason: `${want ? `"${v.port}" does not open` : 'no connector opens'} through ${side ? `the ${side} wall` : 'a side, front or rear wall'}` };
  let first = null; const reach = num(v.reach, 0) > 0 ? v.reach : PLUG;
  for (const p of usable) {
    if (F.architecture === 'sleeve' && p.face === 'rear') { first = first || `${p.name} opens through the end cap, which comes off with the cable`; continue; }
    const B = DIRS[p.face][0] === 0 ? 2 : 0, c = (p.o.box[2 * B] + p.o.box[2 * B + 1]) / 2, cy = (p.o.box[2] + p.o.box[3]) / 2; // the saddle stays under the opening's own outline, so nothing stands in front of it
    const at = { face: p.face, c: r2(c), y0: F.bottom.y, yTop: Math.min(cy - cable / 2, p.o.box[2] - 0.1 - RIB), reach }, g = tongue(F, cable, tie, at);
    if (F.bottom.y + T > F.baseTop) { first = first || 'the base is too low to carry a tongue'; continue; }
    if (g.adds[0].hi[1] > p.o.box[2] + 0.01) { first = first || `${p.name} sits too low: the tongue would be in the way of its plug`; continue; }
    const o = (F.open || []).find((q) => g.adds.some((a) => meets(a, q.box))); if (o) { first = first || `${o.name} is in the way of the tongue under ${p.name}`; continue; }
    return { ok: true, mode: 'port', port: p.name, face: p.face, cable, tie, ...g, at };
  }
  return { ok: false, reason: first };
}

const spec = (b, op) => ({ type: 'box', name: b.name, size: [0, 1, 2].map((k) => r2(b.hi[k] - b.lo[k])), anchor: 'min', pos: b.lo, ...(op ? { op } : {}) });

forge.featureType.register('cable-tongue', {
  expand(v) {
    const p = plan(v, v.frame); if (!p.ok) throw new Error(`strain relief: ${p.reason}`);
    const out = [...p.adds.map((b) => spec(b)), ...p.cuts.map((b) => spec(b, 'cut'))];
    if (p.hole) out.push({ type: 'hole', name: 'cable hole', d: p.hole.d, depth: p.hole.depth, cskD: r2(p.hole.d + 1.6), pos: p.hole.pos, dir: p.hole.dir, op: 'cut' });
    return out;
  },
});

// ─── checks: the tongue in the design being checked (input.project), placed with input.frame
const TYPE = 'xyz.mdhv.strain-relief/cable-tongue';
function tonguesIn(input) {
  const doc = input.project, params = Object.fromEntries((doc.params || []).map((p) => [p.name, p.expr]));
  const n = (e) => { const s = String(e ?? ''); const x = Number(s); if (s !== '' && Number.isFinite(x)) return x; const y = Number(params[s]); return s !== '' && Number.isFinite(y) ? y : undefined; };
  return (doc.features || []).filter((f) => f.type === TYPE && !f.suppressed).map((f) => ({ f, p: plan({ exit: f.exit, side: f.side, port: f.port, cable: n(f.cable), tie: n(f.tie), reach: n(f.reach), position: n(f.position) }, input.frame) }));
}
const none = { pass: true, validity: 'estimate', detail: 'no strain relief in this design', items: [] };
const row = (bad, good) => ({ pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : good });

forge.checks.register('relief-grip', (input) => {
  const list = tonguesIn(input); if (!list.length) return none;
  const bad = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (p.tie < 1.8 || p.tie > 5) bad.push(`${f.name}: ${p.tie} mm is not a common cable tie width (2.5, 3.6 or 4.8 mm)`);
    if (p.mode === 'port' && p.at.reach < 18) bad.push(`${f.name}: a tie ${p.at.reach} mm from the wall lands on the plug, not on the cable (at least 18 mm)`);
  }
  const p = list[0].p;
  return row(bad, p.ok ? `${p.auto ? p.auto + '; ' : ''}a ${p.tie} mm tie holds the ${p.cable} mm cable on three ribs, ${p.at.reach} mm from the ${FACE[p.face]} wall` : '');
});

forge.checks.register('relief-pull', (input) => {
  const list = tonguesIn(input); if (!list.length) return none;
  const bad = []; let worst = 0;
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: there is no tongue yet`); continue; }
    const mpa = PULL / Math.min(p.net, p.root); worst = Math.max(worst, mpa);
    if (mpa > SAFE_MPA) bad.push(`${f.name}: a ${PULL} N pull puts ${r2(mpa)} MPa on the tongue (at most ${SAFE_MPA} MPa across printed layers)`);
  }
  return row(bad, `a ${PULL} N pull puts ${r2(worst)} MPa on the tongue, under ${SAFE_MPA} MPa across printed layers. The grip of the tie is not calculated: tug the cable before you rely on it`);
});

forge.checks.register('relief-fused', (input) => {
  const list = tonguesIn(input); if (!list.length) return none;
  const F = input.frame, bad = [], body = F && (input.bodies || []).find((b) => b.name === F.body && !b.ref);
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: there is no tongue yet`); continue; }
    if (!body) { bad.push(`${f.name}: the ${F.body} body was not built`); continue; }
    if (Number.isInteger(body.solids) && body.solids !== 1) bad.push(`${f.name}: the ${F.body} is ${body.solids} separate solids, so the tongue is not joined to it`);
    const tip = p.wallAt + p.s * p.L, edge = body.bbox && (p.s > 0 ? body.bbox.max[p.A] : body.bbox.min[p.A]);
    if (body.bbox && (p.s > 0 ? edge < tip - 0.05 : edge > tip + 0.05)) bad.push(`${f.name}: the tongue is not in the built ${F.body}`);
  }
  const p = list[0].p;
  return row(bad, p.ok ? `one solid with the ${F.body}; ${p.mode === 'hole' ? `the ${p.hole.d} mm hole is clear of the parts inside` : `the plug of ${p.port} has its room`}` : '');
});
