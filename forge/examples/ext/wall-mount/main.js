// Wall mount ears (a template, E8). expand() and the checks share plan(): the fields and the enclosure frame (values.frame /
// input.frame, given by Forge) become boxes and holes. Forge builds them; this package never makes geometry itself.
//
// Frame: x = length, y = up, z = width. The case is screwed to the wall by its bottom face (y = frame.bottom.y): two ears stand out of
// each side wall (±z), flush with that face, with a thicker strip of wall above each ear to carry it. Each ear is placed where neither
// it nor its strip sits in front of an opening.
//
// A keyhole, seen from the wall into the room: the ear's own skin (`lip`) with a wide entry and a narrow slot in it, and over the skin a
// pocket as wide as the screw head, open to the room. The head goes in through the entry; slid along the slot it stands in the pocket, in
// front of the skin, so the case cannot be pulled off the wall.
const SCREW = { // ISO 273 medium clearance hole; ISO 7045 / ISO 14583 pan head: diameter and height. Typical values.
  M3: { d: 3, hole: 3.4, head: 5.6, k: 2.4 },
  M4: { d: 4, hole: 4.5, head: 8.0, k: 3.1 },
  M5: { d: 5, hole: 5.5, head: 9.5, k: 3.8 },
};
const INTO = 1.0; // how far an ear reaches into the side wall, so it fuses (never more than the wall less 0.6 mm)
const STRIP = 1.2; // the strip of extra wall above an ear (mm out of the wall)
const OFF = 1.6; // STRIP and 0.4 mm: the room between a screw head and the case, so the head clears the strip too
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function plan(v, F) {
  if (!F) return { ok: false, reason: 'there is no enclosure to put the ears on' };
  const s = SCREW[v.screw] || SCREW.M4, key = v.hole === 'keyhole';
  const travel = r2(s.head / 2 + 2.5); // keyhole: from the entry to the end of the slot
  const pocket = r2(s.head + 0.6), slot = r2(s.hole), entry = r2(s.head + 0.6), pocketDepth = r2(s.k + 0.5);
  const te = key ? Math.max(num(v.thickness, 3), pocketDepth + 1.6) : num(v.thickness, 3), lip = r2(te - pocketDepth); // lip: the skin behind the head, against the wall
  const auto = key ? travel + pocket + 3 : s.head + 4;
  const Le = num(v.earLength, 0) > 0 ? v.earLength : auto;
  const yB = F.bottom.y, top = Math.min(F.side.y[1] - 0.5, yB + te + 4);
  const into = Math.max(0.3, Math.min(INTO, F.wall - 0.6));
  const zFace = (sd) => F.zc + sd * F.hb;
  const zh = (sd) => F.zc + sd * (F.hb + s.head / 2 + OFF); // hole centre: the head stays OFF mm off the side wall
  const zOut = (sd) => F.zc + sd * (F.hb + s.head + OFF + 1.5);
  const span = (a, b) => [Math.min(a, b), Math.max(a, b)];
  // the part of an ear inside the side wall stays under the parting face of a two-part case (a keyhole ear can be taller than that)
  const rootTop = Math.min(yB + te, F.baseTop - 0.3);
  const earBox = (sd, xc) => ({ lo: [xc - Le / 2, yB, span(zFace(sd) + sd * 0.3, zOut(sd))[0]], hi: [xc + Le / 2, yB + te, span(zFace(sd) + sd * 0.3, zOut(sd))[1]] });
  const rootBox = (sd, xc) => ({ lo: [xc - Le / 2, yB, span(zFace(sd) - sd * into, zFace(sd) + sd * 0.4)[0]], hi: [xc + Le / 2, rootTop, span(zFace(sd) - sd * into, zFace(sd) + sd * 0.4)[1]] });
  const stripBox = (sd, xc) => ({ lo: [xc - Le / 2, yB, span(zFace(sd) - sd * into, zFace(sd) + sd * STRIP)[0]], hi: [xc + Le / 2, Math.max(yB + te, top), span(zFace(sd) - sd * into, zFace(sd) + sd * STRIP)[1]] });
  // an ear goes where it is clear of every opening; its strip of extra wall only where that is clear too (a port just above the ear)
  const meets = (a, b) => [0, 1, 2].every((k) => Math.min(a.hi[k], b[2 * k + 1]) - Math.max(a.lo[k], b[2 * k]) > 0.01);
  const free = (sd, xc) => !(F.open || []).some((o) => meets(earBox(sd, xc), o.box) || meets(rootBox(sd, xc), o.box));
  const stripFree = (sd, xc) => top > yB + te && !(F.open || []).some((o) => meets(stripBox(sd, xc), o.box));
  const x0 = F.bottom.x[0] + Le / 2 + 1, x1 = F.bottom.x[1] - Le / 2 - 1;
  const ears = [], missing = [];
  for (const sd of [-1, 1]) {
    const xs = []; for (let x = x0; x <= x1 + 1e-9; x += 0.5) xs.push(x);
    const front = xs.find((x) => free(sd, x)), rear = [...xs].reverse().find((x) => free(sd, x));
    const got = front == null ? [] : rear - front >= Le + 2 ? [front, rear] : [front];
    for (const xc of got) ears.push({ side: sd, x: r2(xc), strip: stripFree(sd, xc) });
    if (got.length < 2) missing.push(`${2 - got.length} ear(s) on the ${sd > 0 ? '+z' : '-z'} side: ${x1 < x0 ? 'the case is shorter than two ears' : 'every place along it is in front of an opening'}`);
  }
  const adds = [], cuts = [];
  for (const e of ears) {
    const n = `${e.side > 0 ? '+z' : '-z'} ear at x ${e.x}`, z = zh(e.side);
    const a = earBox(e.side, e.x), b = stripBox(e.side, e.x);
    const rb = rootBox(e.side, e.x);
    adds.push({ type: 'box', name: n, lo: a.lo, hi: a.hi }, { type: 'box', name: `${n}, root`, lo: rb.lo, hi: rb.hi });
    if (e.strip) adds.push({ type: 'box', name: `${n}, wall strip`, lo: b.lo, hi: b.hi });
    if (!key) cuts.push({ type: 'hole', name: `${n}, hole`, d: s.hole, depth: r2(te + 0.4), at: [e.x, yB + te + 0.2, z], dir: '-y' });
    else {
      const xa = e.x - travel / 2, xb = e.x + travel / 2;
      cuts.push({ type: 'hole', name: `${n}, keyhole entry`, d: entry, depth: r2(te + 0.4), at: [xa, yB + te + 0.2, z], dir: '-y' });
      cuts.push({ type: 'box', name: `${n}, keyhole slot`, lo: [xa, yB - 0.2, z - slot / 2], hi: [xb, yB + te + 0.2, z + slot / 2] });
      cuts.push({ type: 'hole', name: `${n}, keyhole slot end`, d: slot, depth: r2(te + 0.4), at: [xb, yB + te + 0.2, z], dir: '-y' });
      cuts.push({ type: 'box', name: `${n}, head pocket`, lo: [xa, yB + lip, z - pocket / 2], hi: [xb, yB + te + 0.2, z + pocket / 2] });
      cuts.push({ type: 'hole', name: `${n}, head pocket end`, d: pocket, depth: r2(pocketDepth + 0.2), at: [xb, yB + te + 0.2, z], dir: '-y' });
    }
  }
  return {
    ok: true, key, screw: v.screw in SCREW ? v.screw : 'M4', s, te: r2(te), Le: r2(Le), auto: r2(auto), travel, pocket, pocketDepth, lip, stand: r2(lip + 0.3), slot, entry,
    ears, missing, adds, cuts, headGap: OFF, out: r2(F.hb + s.head + OFF + 1.5), zc: F.zc,
  };
}

const spec = (c) => c.type === 'hole'
  ? { type: 'hole', name: c.name, d: c.d, depth: c.depth, dir: c.dir, pos: c.at.map(r2), op: 'cut' }
  : { type: 'box', name: c.name, size: [0, 1, 2].map((k) => r2(c.hi[k] - c.lo[k])), anchor: 'min', pos: c.lo.map(r2), ...(c.op ? { op: c.op } : {}) };

forge.featureType.register('wall-ears', {
  expand(v) {
    const p = plan(v, v.frame);
    if (!p.ok) return [];
    return [...p.adds.map(spec), ...p.cuts.map((c) => ({ ...spec(c), op: 'cut' }))];
  },
});

// ─── checks: the ears in the design being checked (input.project), placed with input.frame
const TYPE = 'xyz.mdhv.wall-mount/wall-ears';
function earsIn(input) {
  const doc = input.project, values = input.values || {}; // the numbers the case was built with
  return (doc.features || []).filter((f) => f.type === TYPE && !f.suppressed).map((f) => ({ f, p: values[f.id] ? plan(values[f.id], input.frame) : { ok: false, reason: 'one of its numbers cannot be worked out, so it is not checked' } }));
}
const none = { pass: true, validity: 'estimate', detail: 'no wall mount ears in this design', items: [] };

forge.checks.register('wall-screw', (input) => {
  const list = earsIn(input); if (!list.length) return none;
  const bad = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    const s = p.s;
    if (p.s.hole < s.d + 0.3) bad.push(`${f.name}: a ${s.hole} mm hole is too tight for an ${p.screw} screw`);
    if (!p.key) {
      if (p.Le < s.head + 2) bad.push(`${f.name}: a ${p.Le} mm ear is shorter than the ${s.head} mm ${p.screw} head and 1 mm round it (at least ${r2(s.head + 2)} mm)`);
      if (p.te < 2.5) bad.push(`${f.name}: a ${p.te} mm ear is too thin to clamp under a screw head (at least 2.5 mm)`);
    } else {
      if (p.entry < s.head + 0.3) bad.push(`${f.name}: the ${p.entry} mm keyhole entry does not pass a ${s.head} mm head`);
      if (s.head - p.slot < 2) bad.push(`${f.name}: the ${p.slot} mm slot is too wide to hold a ${s.head} mm head`);
      if (p.lip < 1.2) bad.push(`${f.name}: only ${p.lip} mm of ear behind the screw head (at least 1.2 mm)`);
      if (p.Le < p.travel + p.pocket + 2) bad.push(`${f.name}: a ${p.Le} mm ear is too short for the keyhole: the entry and the ${p.travel} mm slot need ${r2(p.travel + p.pocket + 2)} mm`);
    }
  }
  const p0 = list[0].p;
  return {
    pass: !bad.length, validity: 'estimate', items: bad,
    detail: bad.length ? bad.join('; ') : p0.key
      ? `${p0.screw} keyholes: ${p0.entry} mm entry passes the ${p0.s.head} mm head, ${p0.slot} mm slot holds it after ${p0.travel} mm (hang it with the rear up), ${p0.lip} mm of ear behind the head and a ${p0.pocketDepth} mm pocket for it; leave the head ${p0.stand} mm off the wall; typical sizes`
      : `${p0.screw}: ${p0.s.hole} mm clearance holes, the ${p0.s.head} mm head seats on a ${p0.Le} x ${p0.te} mm ear, ${p0.headGap} mm off the case; typical sizes`,
  };
});

forge.checks.register('wall-fused', (input) => {
  const list = earsIn(input); if (!list.length) return none;
  const F = input.frame, bad = [];
  const body = F && (input.bodies || []).find((b) => b.name === F.body && !b.ref);
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (p.missing.length) bad.push(`${f.name}: no room for ${p.missing.join('; ')}`);
    if (!body) { bad.push(`${f.name}: the ${F.body} body was not built`); continue; }
    if (Number.isInteger(body.solids) && body.solids !== 1) bad.push(`${f.name}: the ${F.body} is ${body.solids} separate solids, so an ear is not joined to it`);
    const reach = body.bbox ? Math.max(body.bbox.max[2] - p.zc, p.zc - body.bbox.min[2]) : 0;
    if (p.ears.length && !(reach >= p.out - 0.05)) bad.push(`${f.name}: the ears are not in the built ${F.body} (it reaches ${r2(reach)} mm from the middle, the ears ${p.out} mm)`);
  }
  const p0 = list[0].p;
  return { pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : `${p0.ears.length} ears (${p0.ears.filter((e) => e.strip).length} with a strip of extra wall above), one solid with the ${F.body}, none in front of an opening` };
});
