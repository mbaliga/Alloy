// Battery bay (a template). expand() and the checks share plan(): the fields and the enclosure frame (values.frame / input.frame, given by
// Forge) become a holder for round cells under the base. Forge builds it; this package never makes geometry itself.
//
// Frame: x = length, y = up, z = width. The bay hangs under the bottom face (y = frame.bottom.y). The cells lie along u, side by side along
// w, open downward. Each cell is held by two pairs of arms that reach past its middle and bend as it snaps in. An end wall at each end has a
// window and a groove for a contact plate, open downward so the plate slides in. Where the case has openings underneath, the bay stands on
// four posts so they still get air.
const CELLS = { // largest diameter and length (mm) and the volts of one cell: IEC 60086 and makers' data sheets, typical
  AAA: { d: 10.5, len: 44.5, volts: 1.5 }, AA: { d: 14.5, len: 50.5, volts: 1.5 }, CR123A: { d: 17, len: 34.5, volts: 3, lithium: true },
  '18650': { d: 18.6, len: 65.3, volts: 3.6, lithium: true }, '18650-protected': { d: 19, len: 70, volts: 3.6, lithium: true }, '21700': { d: 21.7, len: 70.9, volts: 3.6, lithium: true },
};
const PLATE = 2; // plate over the cells (mm)
const END = { lip: 0.8, groove: 0.9, back: 1.5 }; // end wall: lip in front of the contact plate, its groove, the wall behind it (mm)
const CLR = 0.4; // room round a cell (mm)
const BITE = 0.035; // each arm's lip reaches this share of the diameter under the cell
const GAP = 1.2; // free space between the arms of two cells (mm)
const BAND = 10; // length of an arm along the cell (mm)
const AIR = 3; // mm of air under the case's own openings
const POST = 6; // side of a post (mm)
const INTO = 0.3; // how far the bay reaches into the floor, so it fuses
const WIRE = 3.2; // wire hole (mm)
const MIN_JOIN = 150; // mm² of joint with the case, a rule of thumb
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const meets = (a, b) => [0, 1, 2].every((k) => Math.min(a.hi[k], b[2 * k + 1]) - Math.max(a.lo[k], b[2 * k]) > 0.01);

function plan(v, F) {
  if (!F) return { ok: false, reason: 'there is no enclosure to hang a battery bay on' };
  const cell = CELLS[v.cell] ? v.cell : 'AA', n = Math.round(num(v.count, 2));
  if (!(n >= 1 && n <= 4)) return { ok: false, reason: `${n} cells: the bay holds 1 to 4` };
  const arm = num(v.arm, 1.6), room = num(v.contactRoom, 4);
  const tries = (v.axis === 'x' || v.axis === 'z' ? [v.axis] : ['x', 'z']).map((axis) => place({ cell, n, arm, room, axis, series: v.wiring !== 'parallel' }, F));
  const good = tries.filter((t) => t.ok);
  if (!good.length) return tries[0];
  return good.sort((a, b) => a.blocked.length - b.blocked.length || a.over - b.over)[0];
}

function place(o, F) {
  const C = CELLS[o.cell], R = (C.d + CLR) / 2, delta = r2(C.d * BITE), open = C.d - 2 * delta, U = o.axis === 'x' ? 0 : 2, W = U === 0 ? 2 : 0;
  const inner = C.len + o.room, endT = END.lip + END.groove + END.back, len = inner + 2 * endT, pitch = 2 * (R + o.arm) + GAP, wide = o.n * pitch - GAP;
  const drop = Math.sqrt(Math.max(0, R * R - open * open / 4)); // from the cell's axis down to the lips
  const flat = [F.bottom.x, null, F.bottom.z], cu0 = (flat[U][0] + flat[U][1]) / 2, cw0 = (flat[W][0] + flat[W][1]) / 2;
  const lowOpen = (F.open || []).filter((q) => q.box[2] < F.bottom.y - 0.05);
  const at = (du, dw) => {
    const u0 = cu0 + du - len / 2, w0 = cw0 + dw - wide / 2, lo = [0, 0, 0], hi = [0, 0, 0]; lo[U] = u0; hi[U] = u0 + len; lo[W] = w0; hi[W] = w0 + wide;
    const over = (q) => Math.min(hi[0], q.box[1]) - Math.max(lo[0], q.box[0]) > 0.01 && Math.min(hi[2], q.box[5]) - Math.max(lo[2], q.box[4]) > 0.01;
    const under = lowOpen.filter(over), vents = under.filter((q) => q.kind !== 'screw'), gap = vents.length ? AIR : 0;
    const yTop = F.bottom.y - gap, yPlate = yTop - PLATE, yc = yPlate - R, yLip = yc - drop;
    const j = { lo: [Math.max(lo[0], F.bottom.x[0]), 0, Math.max(lo[2], F.bottom.z[0])], hi: [Math.min(hi[0], F.bottom.x[1]), 0, Math.min(hi[2], F.bottom.z[1])] }; // where the bay is under the flat part of the case
    const adds = [], cuts = [], blocked = [];
    const box = (list, name, a, b, y0, y1, c, d) => { const l = [0, y0, 0], h = [0, y1, 0]; l[U] = a; h[U] = b; l[W] = c; h[W] = d; const q = { type: 'box', name, lo: l.map(r2), hi: h.map(r2) }; list.push(q); return q; };
    box(adds, 'plate', u0, u0 + len, yPlate, yTop, w0, w0 + wide);
    const posts = []; let join = 0, covered = 0;
    const clear = (b) => !(F.open || []).some((q) => meets(b, q.box));
    if (!gap) { adds.push({ type: 'box', name: 'joint', lo: [r2(j.lo[0]), r2(yTop - 0.1), r2(j.lo[2])], hi: [r2(j.hi[0]), r2(yTop + INTO), r2(j.hi[2])] }); join = Math.max(0, j.hi[0] - j.lo[0]) * Math.max(0, j.hi[2] - j.lo[2]); }
    else for (const [sx, sz] of [[0, 0], [0, 1], [1, 0], [1, 1]]) { // a post in each corner of the shared area, moved inward until it is clear
      const x0 = sx ? j.hi[0] - POST : j.lo[0], z0 = sz ? j.hi[2] - POST : j.lo[2], mx = (j.hi[0] - j.lo[0]) / 2 - POST - 1, mz = (j.hi[2] - j.lo[2]) / 2 - POST - 1, cand = [];
      for (let a = 0; a <= Math.max(0, mx); a += 0.5) for (let b = 0; b <= Math.max(0, mz); b += 0.5) cand.push([a + 2 * b, x0 + (sx ? -a : a), z0 + (sz ? -b : b)]);
      cand.sort((p, q) => p[0] - q[0]);
      let hit = null;
      if (mx >= 0 && mz >= 0) for (const [far, x, z] of cand) {
        const b = { lo: [x, yTop, z], hi: [x + POST, F.bottom.y + INTO, z + POST] }, on = (F.open || []).filter((q) => meets(b, q.box)); if (on.some((q) => q.kind !== 'cut')) continue;
        const cover = on.reduce((a, q) => a + (Math.min(b.hi[0], q.box[1]) - Math.max(b.lo[0], q.box[0])) * (Math.min(b.hi[2], q.box[5]) - Math.max(b.lo[2], q.box[4])), 0);
        if (cover > POST * POST / 2) continue; // over half of it must stand on the floor
        const cost = far + 4 * cover; if (!hit || cost < hit[0]) hit = [cost, x, z, cover]; // rather a longer way than a covered vent
      }
      if (hit) { posts.push(hit); adds.push({ type: 'box', name: 'post', lo: [r2(hit[1]), r2(yTop - 0.2), r2(hit[2])], hi: [r2(hit[1] + POST), r2(F.bottom.y + INTO), r2(hit[2] + POST)] }); join += POST * POST - hit[3]; covered += hit[3]; }
    }
    // end walls, arms, then the cells and the contact slots out of them
    for (const e of [0, 1]) box(adds, 'end wall', e ? u0 + len - endT : u0, e ? u0 + len : u0 + endT, yLip, yPlate + 0.2, w0, w0 + wide);
    const band = Math.min(BAND, inner / 4), screwsLow = lowOpen.filter((q) => q.kind !== 'cut');
    const bands = [[0.24, 0.2, 0.28, 0.16, 0.32], [0.76, 0.8, 0.72, 0.84, 0.68]].map((list) => { // two bands of arms, moved along the cell when one would stand in front of a screw or a port
      const place = (f) => u0 + endT + f * inner - band / 2, hits = (f) => { const l = [0, yLip, 0], h = [0, yPlate, 0]; l[U] = place(f); h[U] = l[U] + band; l[W] = w0; h[W] = w0 + wide; return screwsLow.some((q) => meets({ lo: l, hi: h }, q.box)); };
      return place(list.find((f) => !hits(f)) ?? list[0]);
    });
    for (let i = 0; i < o.n; i++) {
      const wc = w0 + R + o.arm + i * pitch, plusFirst = o.series ? i % 2 === 0 : true;
      for (const b of bands) box(adds, 'arms', b, b + band, yLip, yPlate + 0.2, wc - R - o.arm, wc + R + o.arm);
      const pos = [0, r2(yc), 0]; pos[U] = r2(u0 + endT); pos[W] = r2(wc);
      cuts.push({ type: 'hole', name: `cell ${i + 1}`, d: r2(2 * R), depth: r2(inner), pos, dir: U === 0 ? '+x' : '+z' });
      const cw = Math.min(9, C.d * 0.6);
      for (const e of [0, 1]) {
        const f = e ? u0 + len - endT : u0 + endT, s = e ? 1 : -1, span = (a, b) => [Math.min(f + s * a, f + s * b), Math.max(f + s * a, f + s * b)];
        const [a0, a1] = span(-0.1, END.lip + 0.1), [g0, g1] = span(END.lip, END.lip + END.groove), [n0, n1] = span(END.lip, endT + 0.2);
        box(cuts, 'contact window', a0, a1, yLip - 0.2, yc + cw / 2, wc - cw / 2, wc + cw / 2);
        box(cuts, 'contact groove', g0, g1, yLip - 0.2, yc + cw / 2 + 1, wc - cw / 2 - 1, wc + cw / 2 + 1);
        box(cuts, 'tab slot', n0, n1, yc + cw / 2 - 1.6, yc + cw / 2 + 1, wc - 1.25, wc + 1.25);
        // the mark in the trough: + has a stroke along the cell and one across it, - only the one across
        const m = f - s * 6, plus = (e === 0) === plusFirst, y0 = yPlate - 0.3, y1 = yPlate + 0.6;
        box(cuts, plus ? 'plus' : 'minus', m - 0.5, m + 0.5, y0, y1, wc - 2, wc + 2);
        if (plus) box(cuts, 'plus', m - 2, m + 2, y0, y1, wc - 0.5, wc + 0.5);
      }
    }
    // a case screw driven from below gets a hole through the plate: take the cells out to reach it
    const screws = under.filter((q) => q.kind === 'screw');
    for (const q of screws) cuts.push({ type: 'box', name: `way to ${q.name}`, lo: [r2(q.box[0]), r2(yPlate - 0.2), r2(q.box[4])], hi: [r2(q.box[1]), r2(yTop + INTO + 0.01), r2(q.box[5])] });
    for (const q of F.open || []) { const hit = adds.find((a) => (['plate', 'joint', 'post'].includes(a.name) ? q.kind !== 'screw' && q.kind !== 'cut' : true) && meets(a, q.box)); if (hit) blocked.push(`the ${hit.name} ${hit.name === 'arms' ? 'are' : 'is'} in front of ${q.name.replace(/^port: /, '')}`); }
    if (gap && posts.length < 4) blocked.push(`only ${posts.length} of 4 posts find a place between the openings`);
    // the wires' way in: a hole through plate and floor, clear of the openings, the posts and the screws' ways
    let wire = null; const rw = WIRE / 2;
    for (let a = j.lo[U] + rw + 1.2; !wire && a <= j.hi[U] - rw - 1.2; a += 0.5) for (const c of [cw0, j.lo[W] + 4, j.hi[W] - 4]) {
      const l = [0, yPlate, 0], h = [0, F.bottom.y + F.wall + 0.2, 0]; l[U] = a - rw - 0.8; h[U] = a + rw + 0.8; l[W] = c - rw - 0.8; h[W] = c + rw + 0.8;
      if (c - rw < j.lo[W] || c + rw > j.hi[W] || !clear({ lo: l, hi: h }) || adds.some((q) => (q.name === 'post' || q.name === 'end wall') && [U, W].every((k) => Math.min(q.hi[k], h[k]) - Math.max(q.lo[k], l[k]) > 0))) continue;
      const pos = [0, r2(yPlate - 0.2), 0]; pos[U] = r2(a); pos[W] = r2(c); wire = pos; break;
    }
    if (wire) cuts.push({ type: 'hole', name: 'wire hole', d: WIRE, depth: r2(F.bottom.y + F.wall + 0.4 - yPlate + 0.2), pos: wire, dir: '+y' }); else blocked.push('there is no clear place for the wire hole');
    const spill = Math.max(0, F.outer.min[0] - lo[0]) + Math.max(0, hi[0] - F.outer.max[0]) + Math.max(0, F.outer.min[2] - lo[2]) + Math.max(0, hi[2] - F.outer.max[2]);
    return { adds, cuts, blocked, gap, join: r2(join), covered: r2(covered), over: r2(spill), yLip: r2(yLip), vents: vents.length, screws: screws.length, posts: posts.length };
  };
  const slideU = Math.max(0, (flat[U][1] - flat[U][0]) / 2 - 8), slideW = Math.max(0, (flat[W][1] - flat[W][0]) / 2 - 8), moves = [];
  for (let a = 0; a <= Math.min(12, slideU); a += 2) for (let b = 0; b <= Math.min(8, slideW); b += 2) for (const [p, q] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if ((a || p > 0) && (b || q > 0)) moves.push([a + b, a * p, b * q]);
  moves.sort((p, q) => p[0] - q[0]);
  let best = null; for (const [, a, b] of moves) { const t = at(a, b); if (!best || t.blocked.length < best.blocked.length) best = t; if (!t.blocked.length) break; }
  const L = R + drop, strain = 1.5 * o.arm * delta / (L * L);
  if (best.gap && best.posts < 3) return { ok: false, blocked: best.blocked, reason: `the openings under this case leave a place for only ${best.posts} of the bay's 4 posts: use fewer or smaller cells, or move the vents to the sides` };
  if (!best.join) return { ok: false, blocked: best.blocked, reason: 'the underside of this case is too small to join the bay to' };
  return { ok: true, ...best, cell: o.cell, C, n: o.n, axis: o.axis, series: o.series, arm: o.arm, room: o.room, delta, reach: r2(L), strain, size: [r2(len), r2(wide), r2(F.bottom.y - best.yLip)] };
}

const spec = (b, op) => (b.type === 'hole' ? { type: 'hole', name: b.name, d: b.d, depth: b.depth, pos: b.pos, dir: b.dir, op: 'cut' } : { type: 'box', name: b.name, size: [0, 1, 2].map((k) => r2(b.hi[k] - b.lo[k])), anchor: 'min', pos: b.lo, ...(op ? { op } : {}) });

forge.featureType.register('cell-bay', {
  expand(v) {
    const p = plan(v, v.frame); if (!p.ok) throw new Error(`battery bay: ${p.reason}`);
    return [...p.adds.map((b) => spec(b)), ...p.cuts.map((b) => spec(b, 'cut'))];
  },
});

// ─── checks: the bay in the design being checked (input.project), placed with input.frame
const TYPE = 'xyz.mdhv.battery-bay/cell-bay';
function baysIn(input) {
  const doc = input.project, params = Object.fromEntries((doc.params || []).map((p) => [p.name, p.expr]));
  const n = (e) => { const s = String(e ?? ''); const x = Number(s); if (s !== '' && Number.isFinite(x)) return x; const y = Number(params[s]); return s !== '' && Number.isFinite(y) ? y : undefined; };
  return (doc.features || []).filter((f) => f.type === TYPE && !f.suppressed).map((f) => ({ f, p: plan({ cell: f.cell, count: n(f.count), wiring: f.wiring, axis: f.axis, contactRoom: n(f.contactRoom), arm: n(f.arm) }, input.frame) }));
}
const none = { pass: true, validity: 'estimate', detail: 'no battery bay in this design', items: [] };
const row = (bad, good) => ({ pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : good });

forge.checks.register('bay-cells', (input) => {
  const list = baysIn(input); if (!list.length) return none;
  const bad = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (p.room < 2) bad.push(`${f.name}: ${p.room} mm leaves no room for a spring and a contact plate (at least 2 mm)`);
    if (p.room > 12) bad.push(`${f.name}: with ${p.room} mm to spare the cell can lose contact (at most 12 mm)`);
  }
  const p = list[0].p; if (!p.ok) return row(bad, '');
  const volts = r2(p.C.volts * (p.series ? p.n : 1));
  return row(bad, `${p.n} × ${p.cell}${p.n > 1 ? ` in ${p.series ? 'series' : 'parallel'}` : ''}, about ${volts} V; cells up to ${p.C.d} × ${p.C.len} mm and ${p.room} mm for the contacts; the bay is ${p.size.join(' × ')} mm${p.C.lithium ? '. Lithium cells need a protection circuit: the bay has no fuse' : ''}`);
});

forge.checks.register('bay-grip', (input) => {
  const list = baysIn(input); if (!list.length) return none;
  const m = input.frame && input.frame.material, allow = m && m.allowableStrain > 0 ? m.allowableStrain : 0.015, name = m ? m.name : 'PLA', pct = (x) => `${(100 * x).toFixed(2)}%`, bad = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: there is no bay yet`); continue; }
    if (p.strain > allow) bad.push(`${f.name}: the arms bend to ${pct(p.strain)} strain as a cell snaps in, more than ${pct(allow)} for ${name}: make them thinner`);
    if (p.arm < 0.8) bad.push(`${f.name}: ${p.arm} mm arms are under two printed lines (at least 0.8 mm)`);
  }
  const p = list[0].p;
  return row(bad, p.ok ? `each arm gives ${p.delta} mm over ${p.reach} mm: ${pct(p.strain)} strain (${name} allows ${pct(allow)})` : '');
});

forge.checks.register('bay-fused', (input) => {
  const list = baysIn(input); if (!list.length) return none;
  const F = input.frame, bad = [], body = F && (input.bodies || []).find((b) => b.name === F.body && !b.ref);
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: there is no bay yet`); continue; }
    if (p.blocked.length) bad.push(`${f.name}: ${p.blocked.join('; ')}`);
    if (p.join < (p.gap ? 80 : MIN_JOIN)) bad.push(`${f.name}: it meets the case over only ${Math.round(p.join)} mm²: use fewer or smaller cells`);
    if (!body) { bad.push(`${f.name}: the ${F.body} body was not built`); continue; }
    if (Number.isInteger(body.solids) && body.solids !== 1) bad.push(`${f.name}: the ${F.body} is ${body.solids} separate solids, so the bay is not joined to it`);
    if (body.bbox && body.bbox.min[1] > p.yLip + 0.05) bad.push(`${f.name}: the bay is not in the built ${F.body}`);
  }
  const p = list[0].p;
  return row(bad, p.ok ? `one solid with the ${F.body}, joined over ${Math.round(p.join)} mm²${p.gap ? `; it stands ${p.gap} mm off so the ${p.vents === 1 ? 'opening' : `${p.vents} openings`} underneath still get${p.vents === 1 ? 's' : ''} air${p.covered > 1 ? ` (its posts cover ${Math.round(p.covered)} mm² of them)` : ''}` : ''}${p.screws ? `; take the cells out to reach ${p.screws === 1 ? 'a case screw' : `${p.screws} case screws`}` : ''}${p.over > 0.5 ? `; it is ${p.over} mm longer or wider than the case` : ''}` : '');
});
