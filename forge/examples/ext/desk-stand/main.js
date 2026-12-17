// Desk feet (a template, E8). expand() and the checks share plan(): the fields and the enclosure frame (values.frame / input.frame,
// given by Forge) become four round feet. Forge builds them; this package never makes geometry itself.
//
// Frame: x = length (front at -x), y = up, z = width. The feet stand down from the base's bottom face (y = frame.bottom.y) near the
// corners of its flat part, each moved inward along x until it is clear of every opening. Tilt: the rear feet are taller, so the case
// leans toward the person in front of it.
const INTO = 0.3; // how far a foot reaches into the floor, so it fuses
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const AIR = 3; // mm of air a bottom opening needs under it (rule of thumb)

function plan(v, F) {
  if (!F) return { ok: false, reason: 'there is no enclosure to stand on feet' };
  const d = num(v.diameter, 8), hF = num(v.height, 4), tiltDeg = v.stand === 'tilt' ? num(v.tilt, 15) : 0;
  const yB = F.bottom.y, m = d / 2 + 0.5;
  const za = F.bottom.z[0] + m, zb = F.bottom.z[1] - m;
  const xa = F.bottom.x[0] + m, xb = F.bottom.x[1] - m, mid = (xa + xb) / 2;
  const footBox = (x, z, h) => ({ lo: [x - d / 2, yB - h, z - d / 2], hi: [x + d / 2, yB + INTO, z + d / 2] });
  const meets = (a, b) => [0, 1, 2].every((k) => Math.min(a.hi[k], b[2 * k + 1]) - Math.max(a.lo[k], b[2 * k]) > 0.01);
  const clear = (x, z, h) => !(F.open || []).some((o) => meets(footBox(x, z, h), o.box));
  // each foot starts at its corner and moves inward (along x first, then across) until it is clear of every opening, never past a third
  // of the way to the middle across, nor past the middle along
  const zMid = (za + zb) / 2;
  const place = (sx, sz, h) => {
    const x0 = sx < 0 ? xa : xb, z0 = sz < 0 ? za : zb, nx = Math.max(0, Math.floor(Math.abs(mid - x0) / 0.5)), nz = Math.max(0, Math.floor(Math.abs(zMid - z0) / 3 / 0.5));
    const cand = [];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) cand.push([i + 2 * j, x0 - sx * i * 0.5, z0 - sz * j * 0.5]);
    cand.sort((p, q) => p[0] - q[0]);
    const hit = cand.find(([, x, z]) => clear(x, z, h));
    return hit ? { x: r2(hit[1]), z: r2(hit[2]) } : null;
  };
  const corners = { fl: place(-1, -1, hF), fr: place(-1, 1, hF), rl: place(1, -1, hF), rr: place(1, 1, hF) };
  const missing = [];
  const hint = `the bottom openings leave no room for a ${d} mm foot there; try a smaller diameter`;
  if (!corners.fl || !corners.fr) missing.push(`no clear place for the front feet (${hint})`);
  if (!corners.rl || !corners.rr) missing.push(`no clear place for the rear feet (${hint})`);
  const front = !missing.length ? Math.max(corners.fl.x, corners.fr.x) : null, rear = !missing.length ? Math.min(corners.rl.x, corners.rr.x) : null;
  if (front != null && rear != null && rear - front < d + 2) missing.push('the front and rear feet would touch');
  const x0 = !missing.length ? Math.min(corners.fl.x, corners.fr.x) : 0, tan = Math.tan(tiltDeg * Math.PI / 180);
  const hAt = (x) => r2(hF + Math.max(0, x - x0) * tan); // every foot tip on one plane, tilted about the front feet
  const feet = [];
  if (!missing.length) for (const c of [corners.fl, corners.fr, corners.rl, corners.rr]) feet.push({ x: c.x, z: c.z, h: hAt(c.x), clear: clear(c.x, c.z, hAt(c.x)) });
  for (const f of feet) if (!f.clear) missing.push(`the foot at x ${f.x}, z ${f.z} is in front of an opening`);
  const hR = feet.length ? Math.max(...feet.map((f) => f.h)) : hF;
  // stability: the outer box's centre, dropped along gravity onto the plane of the foot tips, must land between the feet with a margin
  let margin = null, marginZ = null;
  if (feet.length) {
    const ax = front, ay = yB - hAt(front), bx = rear, by = yB - hAt(rear), cx = (F.outer.min[0] + F.outer.max[0]) / 2, cy = (F.outer.min[1] + F.outer.max[1]) / 2;
    const L = Math.hypot(bx - ax, by - ay), s = ((cx - ax) * (bx - ax) + (cy - ay) * (by - ay)) / L;
    margin = r2(Math.min(s, L - s) / L);
    const cz = (F.outer.min[2] + F.outer.max[2]) / 2, zl = Math.max(corners.fl.z, corners.rl.z), zr = Math.min(corners.fr.z, corners.rr.z);
    marginZ = r2(Math.min(cz - zl, zr - cz) / (zr - zl));
  }
  const bottomOpen = (F.open || []).filter((o) => o.kind !== 'screw' && o.box[2] < yB - 0.05).map((o) => o.name);
  return { ok: true, d, hF: r2(hF), hR, tilt: tiltDeg, feet, missing, margin, marginZ, bottomOpen: [...new Set(bottomOpen)], yTip: r2(yB - Math.max(hF, hR)) };
}

forge.featureType.register('desk-feet', {
  expand(v) {
    const p = plan(v, v.frame);
    if (!p.ok) return [];
    const yB = v.frame.bottom.y;
    return p.feet.map((f, i) => ({ type: 'standoff', name: `foot ${i + 1}`, d: p.d, h: r2(f.h + INTO), holeD: 0, dir: '-y', pos: [f.x, r2(yB + INTO), f.z] }));
  },
});

// ─── checks: the feet in the design being checked (input.project), placed with input.frame
const TYPE = 'xyz.mdhv.desk-stand/desk-feet';
function feetIn(input) {
  const doc = input.project, params = Object.fromEntries((doc.params || []).map((p) => [p.name, p.expr]));
  const n = (e) => { const s = String(e ?? ''); const x = Number(s); if (s !== '' && Number.isFinite(x)) return x; const y = Number(params[s]); return Number.isFinite(y) ? y : undefined; };
  return (doc.features || []).filter((f) => f.type === TYPE && !f.suppressed).map((f) => ({ f, p: plan({ stand: f.stand, height: n(f.height), diameter: n(f.diameter), tilt: n(f.tilt) }, input.frame) }));
}
const none = { pass: true, validity: 'estimate', detail: 'no desk feet in this design', items: [] };
const MARGIN = 0.15; // the centre must stand at least 15% of the foot spacing inside the feet

forge.checks.register('desk-stable', (input) => {
  const list = feetIn(input); if (!list.length) return none;
  const bad = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (!p.feet.length) { bad.push(`${f.name}: ${p.missing.join('; ')}`); continue; }
    if (p.margin < MARGIN) bad.push(`${f.name}: tilted ${p.tilt}°, the case's centre stands ${Math.round(p.margin * 100)}% of the foot spacing inside the front feet (needs ${MARGIN * 100}%): it can tip forward; tilt it less or move the feet`);
    if (p.marginZ < MARGIN) bad.push(`${f.name}: the feet are too close together across the case`);
    if (p.d < 4) bad.push(`${f.name}: ${p.d} mm feet are too thin to stand on (at least 4 mm)`);
  }
  const p0 = list[0].p;
  return { pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : `${p0.tilt ? `tilted ${p0.tilt}°, ` : 'level, '}the centre stands ${Math.round(p0.margin * 100)}% of the spacing inside the nearest feet (outer box centre, a rule of thumb)` };
});

forge.checks.register('desk-vents', (input) => {
  const list = feetIn(input); if (!list.length) return none;
  const bad = [];
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (p.bottomOpen.length && Math.min(p.hF, p.hR) < AIR) bad.push(`${f.name}: ${p.bottomOpen.join(', ')} in the bottom face get only ${Math.min(p.hF, p.hR)} mm of air on a desk (at least ${AIR} mm)`);
  }
  const p0 = list[0].p;
  return { pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : p0.bottomOpen.length ? `${p0.bottomOpen.join(', ')} stand ${Math.min(p0.hF, p0.hR)} mm off the desk` : 'no openings in the bottom face' };
});

forge.checks.register('desk-fused', (input) => {
  const list = feetIn(input); if (!list.length) return none;
  const F = input.frame, bad = [];
  const body = F && (input.bodies || []).find((b) => b.name === F.body && !b.ref);
  for (const { f, p } of list) {
    if (!p.ok) { bad.push(`${f.name}: ${p.reason}`); continue; }
    if (p.missing.length) bad.push(`${f.name}: ${p.missing.join('; ')}`);
    if (!body) { bad.push(`${f.name}: the ${F.body} body was not built`); continue; }
    if (Number.isInteger(body.solids) && body.solids !== 1) bad.push(`${f.name}: the ${F.body} is ${body.solids} separate solids, so a foot is not joined to it`);
    if (p.feet.length && !(body.bbox && body.bbox.min[1] <= p.yTip + 0.05)) bad.push(`${f.name}: the feet are not in the built ${F.body}`);
  }
  const p0 = list[0].p;
  return { pass: !bad.length, validity: 'estimate', items: bad, detail: bad.length ? bad.join('; ') : `${p0.feet.length} feet, one solid with the ${F.body}, none in front of an opening` };
});
