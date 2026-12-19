// DIN rail clip (a template, E8). expand() and the checks share plan(): one place that turns the fields and the enclosure frame
// (values.frame / input.frame, given by Forge) into boxes. Forge builds the boxes; this package never makes geometry itself.
//
// Frame: x = length, y = up, z = width. The clip hangs under the base's bottom face (y = frame.bottom.y). The rail runs along `v`;
// the clip spans it along `u`. Rail: EN 60715 TH35-7.5, typical values: 35 mm across the flanges, flanges 1 mm thick, the hat
// 27 mm across, a hat wall about 1 mm thick.
const RAIL = { width: 35, flange: 1, hat: 27, hatWall: 1, depth: 7.5 };
const HOOK = 2.5; // hook wall thickness (mm)
const LIP_T = 1.5; // lip thickness (mm)
const ARM_W = 1.6; // snap arm width, the way it flexes (mm)
const GAP = 0.6; // free gap between the snap arm and the plate (mm)
const ROOT = 3; // length of the block that joins the arm to the plate (mm)
const OVERLAP = 0.3; // how far the plate reaches into the floor, so it fuses
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

// latch: 'snap' and 'slide' are the person's choice and are kept, even when they collide (the "fused" row then fails and names the fix).
// 'auto' (the default, and any value that is not snap or slide) takes a snap latch where one is clear of every opening, and slide-on
// where no snap position is clear and slide-on is; plan().auto says which and why, and the latch row prints it every time.
function plan(v, F) {
  if (!F) return { ok: false, reason: 'there is no enclosure to put the clip on' };
  if (v.latch === 'snap' || v.latch === 'slide') return layout(v, F, v.latch);
  const snap = layout(v, F, 'snap');
  if (snap.arm.clear) return { ...snap, auto: { chose: 'snap' } };
  const slide = layout(v, F, 'slide');
  if (!slide.blocked.length) return { ...slide, auto: { chose: 'slide', why: snap.blocked[0] || 'the snap latch is in front of an opening' } };
  return { ...snap, auto: { chose: 'snap', slideBlocked: slide.blocked[0] } };
}

function layout(v, F, latch) {
  const clr = num(v.clearance, 0.3), lip = num(v.lip, 1.5), tp = num(v.plate, 2.5), L = num(v.latchLength, 20);
  const bx = F.bottom.x, bz = F.bottom.z, yB = F.bottom.y;
  const spanX = bx[1] - bx[0], spanZ = bz[1] - bz[0];
  // the rail runs along v; auto: the clip spans the longer side, so the rail runs across the case
  const railAxis = v.axis === 'x' || v.axis === 'z' ? v.axis : spanX >= spanZ ? 'z' : 'x';
  const U = railAxis === 'z' ? 0 : 2, V = railAxis === 'z' ? 2 : 0;
  const uSpan = U === 0 ? bx : bz, vSpan = V === 0 ? bx : bz;
  const cu = (uSpan[0] + uSpan[1]) / 2, cv = (vSpan[0] + vSpan[1]) / 2;
  const half = RAIL.width / 2;
  const uIn0 = cu - half - clr, uIn1 = cu + half + clr; // the hooks' inner faces
  const vLen = Math.max(10, Math.min(40, vSpan[1] - vSpan[0]));
  const v0 = cv - vLen / 2, v1 = cv + vLen / 2;
  const yP = yB - tp; // the plate's lower face: the rail's flanges rest on it
  const yLipTop = yP - RAIL.flange - clr, yLow = yLipTop - LIP_T;
  const adds = [], cuts = [];
  const box = (list, name, u, y, vv) => { const lo = [0, 0, 0], hi = [0, 0, 0]; lo[U] = u[0]; hi[U] = u[1]; lo[1] = y[0]; hi[1] = y[1]; lo[V] = vv[0]; hi[V] = vv[1]; list.push({ name, lo: lo.map(r2), hi: hi.map(r2) }); };
  box(adds, 'plate', [uIn0 - HOOK, uIn1 + HOOK], [yP, yB + OVERLAP], [v0, v1]);
  const meets = (a, b) => [0, 1, 2].every((k) => Math.min(a.hi[k], b[2 * k + 1]) - Math.max(a.lo[k], b[2 * k]) > 0.01);
  // a hook on side sd (-1 or +1): a wall down past the flange, and a lip that reaches behind it
  const hook = (list, sd, name) => {
    const face = sd < 0 ? uIn0 : uIn1;
    box(list, `${name} wall`, sd < 0 ? [face - HOOK, face] : [face, face + HOOK], [yLow, yP + 0.5], [v0, v1]);
    box(list, `${name} lip`, sd < 0 ? [face - 0.5, face + lip] : [face - lip, face + 0.5], [yLow, yLipTop], [v0, v1]);
  };
  // the snap latch on side sd, its root at one end of the plate: an arm along v, joined to the plate only at its root, free to bend
  // outward as the flange passes the lip. Tried on both sides and from both ends; the first that is clear of every opening is used
  // (a clamshell's case screws are driven from below).
  const latchParts = (sd, end) => {
    const list = [], face = sd < 0 ? uIn0 : uIn1, uu = sd < 0 ? [face - ARM_W, face] : [face, face + ARM_W];
    const a0 = end === 0 ? v0 : v1, dir = end === 0 ? 1 : -1, a1 = a0 + dir * (ROOT + L), r1 = a0 + dir * ROOT;
    box(list, 'latch root', uu, [yP - GAP - 0.5, yP + 0.5], [Math.min(a0, r1), Math.max(a0, r1)]);
    box(list, 'latch arm', uu, [yLow, yP - GAP], [Math.min(a0, a1), Math.max(a0, a1)]);
    box(list, 'latch lip', sd < 0 ? [face - 0.5, face + lip] : [face - lip, face + 0.5], [yLow, yLipTop], [Math.min(a1, a1 - dir * 5), Math.max(a1, a1 - dir * 5)]);
    return list;
  };
  let arm = null, side = -1;
  if (latch === 'slide') { hook(adds, -1, 'hook'); hook(adds, 1, 'second hook'); }
  else {
    const tries = [[1, 0], [1, 1], [-1, 0], [-1, 1]].map(([sd, end]) => ({ sd, end, parts: latchParts(sd, end) }));
    const clearOne = tries.find((t) => !(F.open || []).some((o) => t.parts.some((a) => meets(a, o.box))));
    const pick = clearOne || tries[0];
    side = -pick.sd; hook(adds, side, 'hook'); adds.push(...pick.parts);
    const delta = lip + clr; // the arm moves this far as the flange's edge passes the lip
    arm = { length: L, width: ARM_W, deflection: r2(delta), strain: 1.5 * ARM_W * delta / (L * L), side: pick.sd, end: pick.end, clear: !!clearOne };
  }
  // windows: an opening that comes out through the bottom face keeps a way out through the plate (between the hooks); a case screw
  // driven from below gets a hole through the whole clip, hooks included, so the screwdriver reaches it
  const plateLo = adds[0].lo, plateHi = adds[0].hi;
  const windowed = [], underRoot = [];
  const latchNames = ['latch root', 'latch arm', 'latch lip'];
  const root = adds.find((a) => a.name === 'latch root');
  for (const o of F.open || []) {
    const b = o.box; // [x0, x1, y0, y1, z0, z1]
    if (!(b[2] < yB - 0.05)) continue;
    const screw = o.kind === 'screw';
    const lo = [Math.max(b[0], plateLo[0]), 0, Math.max(b[4], plateLo[2])], hi = [Math.min(b[1], plateHi[0]), 0, Math.min(b[5], plateHi[2])];
    if (!screw) { lo[U] = Math.max(lo[U], uIn0 + 0.01); hi[U] = Math.min(hi[U], uIn1 - 0.01); } // never through a hook wall for a vent
    if (hi[0] - lo[0] < 0.2 || hi[2] - lo[2] < 0.2) continue;
    // the latch hangs from the plate by its root alone: a window under the root would leave the latch a loose piece (S09 as a clamshell,
    // CC-9). The plate is left whole there, so the latch stays joined; the screw is then blocked, and "fused" says so.
    if (root && [0, 2].every((k) => Math.min(root.hi[k], hi[k]) - Math.max(root.lo[k], lo[k]) > 0.01)) { underRoot.push(o.name); continue; }
    cuts.push({ name: `window: ${o.name}`, lo: [r2(lo[0]), r2((screw ? yLow : yP) - 0.5), r2(lo[2])], hi: [r2(hi[0]), r2(yB + OVERLAP + 0.01), r2(hi[2])], op: 'cut' });
    windowed.push(o.name);
  }
  // anything else of the clip in an opening's way
  const blocked = [];
  for (const o of F.open || []) {
    if (underRoot.includes(o.name)) { blocked.push(`latch root in front of ${o.name} (the clip is left whole over it, so the latch stays joined; no side or end of the clip keeps the latch clear of it: use latch slide or auto, which gets a hole through for it)`); continue; }
    const isWin = windowed.includes(o.name), through = isWin && o.kind === 'screw';
    for (const a of adds) {
      const cutAway = through ? !latchNames.includes(a.name) : a.name === 'plate' && isWin;
      if (!cutAway && meets(a, o.box)) { blocked.push(`${a.name} in front of ${o.name}${latchNames.includes(a.name) ? ' (no side or end of the clip keeps the latch clear of it: use latch slide or auto, which gets a hole through for it)' : ''}`); break; }
    }
  }
  return {
    ok: true, latch, railAxis, u: U === 0 ? 'x' : 'z', clr, lip, tp, adds, cuts, arm, blocked, windows: windowed.length,
    inner: r2(uIn1 - uIn0), lipReach: r2(lip), lipInner: r2(half + clr - lip), hatEdge: RAIL.hat / 2 + RAIL.hatWall, flangeGap: r2(RAIL.flange + clr),
    yTip: r2(yLow), yB, mid: { u: r2(cu), v: r2(cv) },
  };
}

const spec = (b) => ({ type: 'box', name: b.name, size: [0, 1, 2].map((k) => r2(b.hi[k] - b.lo[k])), anchor: 'min', pos: b.lo, ...(b.op ? { op: b.op } : {}) });

forge.featureType.register('din-rail-clip', {
  expand(v) {
    const p = plan(v, v.frame);
    if (!p.ok) return [];
    // the latch goes in after the windows, so a window never cuts it off its root (a blocked latch is reported, not cut)
    const isLatch = (a) => /^latch /.test(a.name);
    return [...p.adds.filter((a) => !isLatch(a)).map(spec), ...p.cuts.map(spec), ...p.adds.filter(isLatch).map(spec)];
  },
});

// ─── checks: the clip in the design being checked (input.project), placed with input.frame, judged against the rail's typical sizes
const TYPE = 'xyz.mdhv.din-rail/din-rail-clip';
function clipsIn(input) {
  const doc = input.project, params = Object.fromEntries((doc.params || []).map((p) => [p.name, p.expr]));
  const n = (e) => { const s = String(e ?? ''); const x = Number(s); if (s !== '' && Number.isFinite(x)) return x; const y = Number(params[s]); return Number.isFinite(y) ? y : undefined; };
  return (doc.features || []).filter((f) => f.type === TYPE && !f.suppressed).map((f) => ({ f, p: plan({ latch: f.latch, axis: f.axis, clearance: n(f.clearance), lip: n(f.lip), plate: n(f.plate), latchLength: n(f.latchLength) }, input.frame) }));
}
const none = { pass: true, validity: 'estimate', detail: 'no DIN rail clip in this design', items: [] };
// what latch auto chose and why, said in the latch row on every build (never silently)
const autoWhy = (p) => !p.auto ? ''
  : p.auto.chose === 'slide' ? `; latch auto chose slide-on (two hooks, slid on from the rail's end): a snap latch would be in front of an opening on every side and end (first try: ${p.auto.why.replace(/ \(.*$/, '')})`
  : p.auto.slideBlocked ? `; latch auto kept a snap latch: no snap position is clear, and slide-on is blocked too (${p.auto.slideBlocked.replace(/ \(.*$/, '')})`
  : '; latch auto chose a snap latch (clear of every opening)';

forge.checks.register('din-fit', (input) => {
  const list = clipsIn(input); if (!list.length) return none;
  const bad = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (p.clr < 0.1) bad.push(`${f.name}: ${p.clr} mm clearance is too tight to press onto a 35 mm rail (at least 0.1 mm)`);
    if (p.clr > 0.8) bad.push(`${f.name}: ${p.clr} mm clearance lets it rattle on the rail (at most 0.8 mm)`);
    if (p.lip < 1) bad.push(`${f.name}: a ${p.lip} mm lip barely reaches behind the flange (at least 1 mm)`);
    if (p.lipInner < p.hatEdge + 0.3) bad.push(`${f.name}: a ${p.lip} mm lip runs into the rail's hat (at most ${Math.max(0, Math.round((p.lipInner + p.lip - p.hatEdge - 0.3) * 10) / 10)} mm keeps it clear)`);
    if (p.tp < 1.5) bad.push(`${f.name}: a ${p.tp} mm plate is too thin to carry the hooks (at least 1.5 mm)`);
  }
  const p0 = list[0].p;
  return { pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : `${p0.inner} mm between the hooks for a 35 mm rail, lips reach ${p0.lipReach} mm behind the 1 mm flange (${p0.flangeGap} mm gap), rail along ${p0.u === 'x' ? 'z' : 'x'}; EN 60715 typical sizes` };
});

forge.checks.register('din-latch', (input) => {
  const list = clipsIn(input); if (!list.length) return none;
  const allow = input.frame && input.frame.material && Number.isFinite(input.frame.material.allowableStrain) ? input.frame.material.allowableStrain : 0.015;
  const mat = input.frame && input.frame.material ? input.frame.material.name : 'PLA (assumed)';
  const bad = [], said = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    const why = autoWhy(p);
    if (!p.arm) { said.push(`${f.name}: slide-on, no latch to flex${why}`); continue; }
    const pct = Math.round(p.arm.strain * 1000) / 10;
    if (p.arm.strain > allow) bad.push(`${f.name}: the ${p.arm.length} mm latch arm strains ${pct}% as it passes the flange, more than ${Math.round(allow * 1000) / 10}% for ${mat}: make it longer${why}`);
    else said.push(`${f.name}: ${pct}% strain on a ${p.arm.length} mm arm (${mat} allows ${Math.round(allow * 1000) / 10}%)${why}`);
  }
  return { pass: !bad.length, validity: 'estimate', items: bad, detail: (bad.length ? bad : said).join('; ') };
});

forge.checks.register('din-fused', (input) => {
  const list = clipsIn(input); if (!list.length) return none;
  const F = input.frame, bad = [];
  const body = F && (input.bodies || []).find((b) => b.name === F.body && !b.ref);
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (p.blocked.length) bad.push(`${f.name}: ${p.blocked.join(', ')}`);
    if (!body) { bad.push(`${f.name}: the ${F.body} body was not built`); continue; }
    if (Number.isInteger(body.solids) && body.solids !== 1) bad.push(`${f.name}: the ${F.body} is ${body.solids} separate solids, so the clip is not joined to it`);
    if (!(body.bbox && body.bbox.min[1] <= p.yTip + 0.05)) bad.push(`${f.name}: the clip is not in the built ${F.body} (it reaches y ${body.bbox ? Math.round(body.bbox.min[1] * 100) / 100 : '?'}, the hooks need ${p.yTip})`);
  }
  const p0 = list[0].p;
  return { pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : `one solid with the ${F.body}; ${p0.windows} window(s) over bottom openings; nothing in front of an opening` };
});
