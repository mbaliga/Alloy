// E7 on the B-rep kernel: build the button cap, the light pipe and the label (src/meaning-types.js), and check what tagged parts need
// (src/part-types.js). Every check is exact B-rep: a probe solid built from the stored numbers is intersected with the bodies as they are
// printed, and shared volume over OVERLAP_TOL counts. The build keeps plain numbers per feature (extra.meaning), never shapes, so a check
// rebuilds its own probes.
//
//   meaningStep(f, ctx)   ctx = { k, project, num, bodies, extra }   builds one feature (throws a plain sentence when it cannot)
//   meaningRows(k, rec)   -> [{ check, pass, detail }]                the scorecard rows, in a fixed order, none when nothing is tagged or added
import { OVERLAP_TOL } from './checks.js';
import { partTypeOf, plugBox, gripOf, swellOf, plugDir } from '../../../core/src/part-types.js';
import { textSegments, strokeQuad, textExtent, textAxes } from '../../../core/src/stroke-font.js';

const r2 = (v) => Math.round(v * 100) / 100;
/** The least lip of a button cap under the wall (mm): past the gap round its stem there has to be enough of it to hold. */
export const MIN_LIP = 0.6;
/** The least wall left over a button's flange pocket or a light pipe's collar pocket (mm). */
export const MIN_SKIN = 0.8;
const AX = { x: 0, y: 1, z: 2 };

function partFor(project, name, kind) {
  const c = ((project.pcb && project.pcb.components) || []).find((x) => x.name === name);
  if (!c || !c.box) throw new Error(`no part "${name}" in the pcb block`);
  const pt = partTypeOf(project.pcb, c.name);
  if (!pt || pt.kind !== kind) throw new Error(`"${c.name}" has no type that says it is ${kind === 'switch' ? 'a switch' : 'an LED'}: pick its type under the part in Layers`);
  return { c, pt };
}

/** The material of `body` above y = yFrom on the vertical line through (x, z): the underside of its first piece (yIn) and the top of its
 *  last (yOut, the outer face). Between them there can be air (a hold-down shelf under the top wall). null when there is none. */
function wallAbove(k, body, x, z, yFrom) {
  const b = k.bounds(body); if (b.max[1] <= yFrom) return null;
  let col;
  try { col = body.intersect(k.box(x - 0.05, x + 0.05, yFrom + 0.01, b.max[1] + 1, z - 0.05, z + 0.05)); } catch (_) { return null; }
  const pieces = (col.solids || []).map((s) => k.bounds(s)).sort((p, q) => p.min[1] - q.min[1]);
  if (!pieces.length) return null;
  return { yIn: r2(pieces[0].min[1]), yOut: r2(pieces[pieces.length - 1].max[1]), first: r2(pieces[0].max[1]) };
}

/** The outermost piece of `body` along the line through `p` in direction `face`: { S (its outer surface), t (its thickness) } or null. */
function faceAt(k, body, face, p) {
  const a = AX[face[1]], s = face[0] === '+' ? 1 : -1, b = k.bounds(body), lo = [p[0] - 0.05, p[1] - 0.05, p[2] - 0.05], hi = [p[0] + 0.05, p[1] + 0.05, p[2] + 0.05];
  lo[a] = b.min[a] - 1; hi[a] = b.max[a] + 1;
  let col;
  try { col = body.intersect(k.box(lo[0], hi[0], lo[1], hi[1], lo[2], hi[2])); } catch (_) { return null; }
  const pieces = (col.solids || []).map((q) => k.bounds(q));
  if (!pieces.length) return null;
  pieces.sort((u, v) => (s > 0 ? v.max[a] - u.max[a] : u.min[a] - v.min[a]));
  const q = pieces[0];
  return { S: r2(s > 0 ? q.max[a] : q.min[a]), t: r2(q.max[a] - q.min[a]) };
}

/** The label as one solid: each stroke a prism along the face's direction from a0 to a1 (positions on that axis). */
function textSolid(k, text, face, turn, at, size, stroke, a0, a1) {
  const { u, v } = textAxes(face, turn), a = AX[face[1]];
  const others = [0, 1, 2].filter((i) => i !== a);
  const pieces = textSegments(text, size).map((seg) => {
    const quad = strokeQuad(seg, stroke).map(([pu, pv]) => { const w = [0, 1, 2].map((i) => at[i] + pu * u[i] + pv * v[i]); return [w[others[0]], w[others[1]]]; });
    return k.prism(face[1], quad, a0, a1);
  });
  return k.fuseAll(pieces);
}

export function meaningStep(f, ctx) {
  const { k, project, num, bodies, extra } = ctx;
  extra.meaning = extra.meaning || new Map();
  if (f.type === 'button_cap' || f.type === 'light_pipe') {
    const btn = f.type === 'button_cap', { c, pt } = partFor(project, f.part, btn ? 'switch' : 'led');
    const W = bodies.get(f.wall); if (!W) throw new Error(`there is no body "${f.wall}" to put the ${btn ? 'button' : 'light pipe'} through`);
    const cx = (c.box[0] + c.box[1]) / 2, cz = (c.box[4] + c.box[5]) / 2, yP = c.box[3];
    const w = wallAbove(k, W, cx, cz, yP); if (!w) throw new Error(`no wall of "${f.wall}" above ${c.name}: the ${btn ? 'button' : 'light pipe'} needs the case's top over the part`);
    const d = num(f.d); if (!(d > 0)) throw new Error('d must be above 0');
    const room = r2(w.yIn - yP);
    // Forge's case is solid round each part's cavity, so the wall over a part starts at its clearance: the flange and the collar sit in a
    // pocket cut up into the wall from the cavity, and at least MIN_SKIN of wall is left over the pocket.
    if (btn) {
      const clr = num(f.clearance), gap = num(f.gap), proud = num(f.proud), fl = num(f.flange), flT = num(f.flangeT), travel = pt.req.travel;
      const flanged = fl > 0 && flT > 0; let rF = d / 2 + fl;
      // the flange hangs under the wall where there is open room round the stem (a hollow lid); else it sits in a pocket cut up into the wall
      let hang = false;
      if (flanged && room >= gap + flT + 0.2 - 1e-9) { let v = 0; try { const x = W.intersect(k.cyl('y', rF + clr, yP + gap, w.yIn - 0.01, cx, cz)); v = x.solids.length ? k.volume(x) : 0; } catch (_) { v = 0; } hang = v <= 1e-6; }
      // near a corner of the board the full lip meets the side of the case and a thin wall has no room for a pocket: the widest lip that hangs free on its way down and up is taken
      const deep = gap + travel + 0.05 + flT + 0.2 + MIN_SKIN; let lip = fl;
      if (flanged && !hang && Math.max(w.first, w.yOut) - w.yIn < deep - 1e-9 && room >= gap + travel + 0.05 + flT + 0.2 - 1e-9) {
        const lo = w.yIn - 0.2 - flT - gap - travel - 0.05, hi = w.yIn - 0.01, least = Math.max(MIN_LIP, clr + 0.3), meets = (B, q) => { try { const x = B.intersect(k.cyl('y', d / 2 + q + clr, lo, hi, cx, cz)); return x.solids.length && k.volume(x) > 1e-4 ? x : null; } catch (_) { return null; } }, side = meets(W, fl);
        for (let q = fl; q >= least - 1e-9; q = r2(q - 0.05)) if (!side || !meets(side, q)) { hang = true; lip = q; rF = d / 2 + q; break; }
      }
      const yFb = hang ? w.yIn - 0.2 - flT : w.yIn + gap + travel + 0.05, yFt = yFb + flT, yK = yFt + 0.2; // in a pocket: it stays in it when the cap is pressed fully
      if (flanged && !hang && Math.max(w.first, w.yOut) - yK < MIN_SKIN - 1e-9) throw new Error(`the wall over ${c.name} is ${r2(w.yOut - w.yIn)} mm thick and the cap's flange pocket needs ${r2(yK - w.yIn + MIN_SKIN)} mm: say "make the walls ${Math.ceil(r2(yK - w.yIn + MIN_SKIN) * 10 - 1e-6) / 10} mm"`);
      let tool = k.cyl('y', d / 2 + clr, w.yIn - 0.05, w.yOut + 0.5, cx, cz);
      if (flanged && !hang) tool = tool.fuse(k.cyl('y', rF + clr, w.yIn - 0.05, yK, cx, cz));
      bodies.set(f.wall, W.cut(tool));
      let cap = k.cyl('y', d / 2, yP + gap, w.yOut + proud, cx, cz);
      if (flanged) cap = cap.fuse(k.cyl('y', rF, yFb, yFt, cx, cz));
      const cur = bodies.get(f.body); bodies.set(f.body, cur ? cur.fuse(cap) : cap);
      extra.meaning.set(f.id, { kind: 'button', name: f.name, part: c.name, body: f.body, wall: f.wall, cx, cz, yP, yIn: w.yIn, yOut: w.yOut, yFt: flanged ? yFt : null, rF: flanged ? rF : null, d, clr, gap, proud, travel, plunger: pt.req.plunger, lip: lip < fl - 1e-9 ? lip : null });
    } else {
      const fit = num(f.fit), gap = num(f.gap), collar = num(f.collar), cw = num(f.collarW);
      const yC = w.yIn + collar, withCollar = collar > 0 && cw > 0 && w.yOut - yC >= MIN_SKIN - 1e-9 && Math.max(yP + gap, w.yIn) < yC - 0.05; // no collar when the rod starts above its pocket
      let tool = k.cyl('y', d / 2 + fit, w.yIn - 0.05, w.yOut + 0.5, cx, cz);
      if (withCollar) tool = tool.fuse(k.cyl('y', d / 2 + cw + fit, w.yIn - 0.05, yC, cx, cz));
      bodies.set(f.wall, W.cut(tool));
      let rod = k.cyl('y', d / 2, yP + gap, w.yOut, cx, cz);
      if (withCollar) rod = rod.fuse(k.cyl('y', d / 2 + cw, Math.max(yP + gap, w.yIn), yC, cx, cz));
      const cur = bodies.get(f.body); bodies.set(f.body, cur ? cur.fuse(rod) : rod);
      extra.meaning.set(f.id, { kind: 'pipe', name: f.name, part: c.name, body: f.body, wall: f.wall, cx, cz, yP, yIn: w.yIn, yOut: w.yOut, d, fit, gap, collar: withCollar ? collar : 0, lw: [c.box[1] - c.box[0], c.box[5] - c.box[4]] });
    }
    return;
  }
  if (f.type === 'text') {
    const B = bodies.get(f.body); if (!B) throw new Error(`there is no body "${f.body}" to put the label on`);
    const at = f.at.map((x) => num(x)), size = num(f.size), stroke = num(f.stroke), depth = num(f.depth), turn = +f.turn || 0;
    if (!(size > 0 && stroke > 0 && depth > 0)) throw new Error('size, stroke and depth must be above 0');
    const e = textExtent(f.text, size, stroke), { u, v } = textAxes(f.face, turn), a = AX[f.face[1]], s = f.face[0] === '+' ? 1 : -1;
    // the face under the label, sampled on a grid before anything is cut (the check reads these numbers)
    const nu = Math.max(3, Math.min(6, Math.round(e.w / 3) + 1)), us = [...Array(nu)].map((_, i) => -e.w / 2 + stroke / 2 + (i * (e.w - stroke)) / (nu - 1)), vs = [-e.h / 2 + stroke / 2, 0, e.h / 2 - stroke / 2];
    const pts = [[0, 0], ...us.flatMap((pu) => vs.map((pv) => [pu, pv]))].map(([pu, pv]) => [0, 1, 2].map((i) => at[i] + pu * u[i] + pv * v[i]));
    const bb = k.bounds(B), lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i])) - 1), hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])) + 1);
    lo[a] = bb.min[a] - 1; hi[a] = bb.max[a] + 1;
    let local; try { local = B.intersect(k.box(lo[0], hi[0], lo[1], hi[1], lo[2], hi[2])); } catch (_) { local = null; }
    const probes = pts.map((p) => (local && local.solids && local.solids.length ? faceAt(k, local, f.face, p) : null));
    const met = probes.filter(Boolean).map((p) => p.S).sort((p, q) => p - q); if (!met.length) throw new Error(`the label "${f.text}" is not over a ${f.face} face of "${f.body}" at [${at.map(r2).join(', ')}]`);
    // the face is where most of the label lies: its middle can be over a vent or an opening, and then it sees nothing there, or the far wall
    const most = met[Math.floor(met.length / 2)], S0 = probes[0] && Math.abs(probes[0].S - most) <= 1 ? probes[0].S : most, a0 = f.mode === 'emboss' ? S0 - s * 0.3 : S0 - s * depth, a1 = f.mode === 'emboss' ? S0 + s * depth : S0 + s * 1.0;
    const tool = textSolid(k, f.text, f.face, turn, at, size, stroke, Math.min(a0, a1), Math.max(a0, a1));
    const v0 = k.volume(B), out = f.mode === 'emboss' ? B.fuse(tool) : B.cut(tool);
    bodies.set(f.body, out);
    extra.meaning.set(f.id, { kind: 'text', name: f.name, text: f.text, body: f.body, face: f.face, mode: f.mode, size, stroke, depth, S0, S: probes.map((p) => (p ? p.S : null)), T: probes.map((p) => (p ? p.t : null)), changed: r2(Math.abs(k.volume(out) - v0)) });
    return;
  }
  throw new Error(`${f.type} is not an E7 feature`);
}

// ───────────────────────── checks
const overlap = (k, a, b) => { if (!a || !b) return 0; try { const x = a.intersect(b); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };
const boxOverlap = (a, b) => [0, 1, 2].every((i) => a[2 * i] < b[2 * i + 1] - 1e-9 && b[2 * i] < a[2 * i + 1] - 1e-9);

/** Text rules: what prints (a 0.4 mm nozzle, 0.2 mm layers). */
export const TEXT_RULES = { minSize: 3, minStroke: { engrave: 0.5, emboss: 0.6 }, minDepth: 0.4, flat: 0.2, behind: 0.6 };
/** How far a light pipe may start above its LED before too little light gets in (mm). */
/** A printed cap needs this much radial room round its stem, or it fuses to the wall (a pipe, which may sit snug, a fifth of it). */
export const MIN_FREE = 0.1;
export const PIPE_MAX_GAP = 1.0;

export function meaningRows(k, rec) {
  const P = rec.project, pcb = P.pcb || {}, rows = [], M = rec.extra.meaning || new Map();
  const types = pcb.partTypes || {};
  const recs = [...M.values()];
  if (!Object.keys(types).length && !recs.length) return rows;
  const row = (check, pass, detail) => rows.push({ check, pass: !!pass, detail });
  const enc = rec.extra.enclosure, ef = enc && enc.feature;
  const caseNames = ef ? [ef.body || 'Shell', ef.capBody || 'Cap'] : [...rec.bodies.keys()].filter((n) => !recs.some((r) => r.body === n));
  const caseBodies = caseNames.map((n) => rec.bodies.get(n)).filter(Boolean);
  const allBodies = [...rec.bodies.values()];
  const hitCase = (probe) => caseBodies.reduce((t, b) => t + overlap(k, probe, b), 0);
  const hitAll = (probe) => allBodies.reduce((t, b) => t + overlap(k, probe, b), 0);
  const top = Math.max(...allBodies.map((b) => k.bounds(b).max[1]), 0) + 1;
  const comps = (pcb.components || []).filter((c) => c.box && types[c.name]);

  for (const c of comps) {
    const pt = types[c.name], q = pt.req, lab = `${pt.label} ${c.name}`;
    const [cx, cz] = [(c.box[0] + c.box[1]) / 2, (c.box[4] + c.box[5]) / 2];
    if (pt.kind === 'connector') {
      const dir = plugDir(pcb, c, pt), g = gripOf(c, pt, dir);
      if (q.external) {
        const cut = (pcb.cutouts || []).find((x) => x.name === 'port: ' + c.name && x.box);
        const ov = (pcb.portOverrides || {})[c.name] || {};
        if (!cut) row(`${lab}: opening passes the plug (${g.w} x ${g.h} mm + ${q.clearance} mm)`, false, ov.remove ? 'the opening is closed, as asked: the plug cannot reach it' : `${c.name} does not reach the board's edge, so it has no opening and the plug cannot reach it`);
        else {
          const ends = { '+z': cut.box[5], '-z': cut.box[4], '+x': cut.box[1], '-x': cut.box[0], '+y': cut.box[3] };
          const face = plugBox(pcb, c, pt).face, L = Math.max(0.5, Math.abs(ends[dir] - face) - 0.5);
          const b = plugBox(pcb, c, pt, { pad: q.clearance, len: L }).box, v = hitCase(k.box(...b));
          row(`${lab}: opening passes the plug (${g.w} x ${g.h} mm + ${q.clearance} mm)`, v <= OVERLAP_TOL, v <= OVERLAP_TOL ? `the plug's ${r2(g.w + 2 * q.clearance)} x ${r2(g.h + 2 * q.clearance)} mm outline is clear through the wall (${dir})` : `${r2(v)} mm³ of the case is inside the plug's outline plus ${q.clearance} mm: the opening is too small or out of line`);
        }
        const pb = plugBox(pcb, c, pt).box, v2 = hitAll(k.box(...pb));
        row(`${lab}: plug path clear for ${q.path} mm`, v2 <= OVERLAP_TOL, v2 <= OVERLAP_TOL ? `nothing in the ${q.path} mm the plug takes up from the receptacle's face (${dir})` : `${r2(v2)} mm³ of material in the plug's way within ${q.path} mm of the receptacle`);
      } else {
        const pb = plugBox(pcb, c, pt).box, v = hitAll(k.box(...pb));
        row(`${lab}: room for the ${g.pins ? g.pins + '-pin ' : ''}plug and its wires (${q.path} mm)`, v <= OVERLAP_TOL, v <= OVERLAP_TOL ? `${r2(g.w)} x ${g.h} mm clear for ${q.path} mm (${dir})` : `${r2(v)} mm³ of material where the plug and its wires go: design the enclosure again so it makes the room`);
      }
    } else if (pt.kind === 'switch') {
      const cap = recs.find((r) => r.kind === 'button' && r.part === c.name);
      if (cap) row(`${lab}: can be pressed (button cap or pin hole)`, true, `button cap "${cap.name}"`);
      else { const v = hitCase(k.box(cx - 0.75, cx + 0.75, c.box[3], top, cz - 0.75, cz + 0.75)); row(`${lab}: can be pressed (button cap or pin hole)`, v <= OVERLAP_TOL, v <= OVERLAP_TOL ? 'a 1.5 mm pin reaches the plunger from outside' : 'no button cap and no opening over it: add a button over it'); }
    } else if (pt.kind === 'led') {
      const pipe = recs.find((r) => r.kind === 'pipe' && r.part === c.name);
      if (pipe) row(`${lab}: visible from outside (light pipe or window)`, true, `light pipe "${pipe.name}"`);
      else { const v = hitCase(k.box(c.box[0] + 0.1, c.box[1] - 0.1, c.box[3], top, c.box[4] + 0.1, c.box[5] - 0.1)); row(`${lab}: visible from outside (light pipe or window)`, v <= OVERLAP_TOL, v <= OVERLAP_TOL ? 'a window straight above it' : 'the case covers it: add a light pipe over it'); }
    } else if (pt.kind === 'cell') {
      const fp = [c.box[1] - c.box[0], c.box[5] - c.box[4]].sort((a, b) => a - b), h = c.box[3] - c.box[2];
      row(`${lab}: holds the ${q.d} x ${q.t} mm cell`, fp[0] >= q.d - 1e-6 && h >= q.t - 1e-6, `the part is ${r2(fp[0])} x ${r2(fp[1])} x ${r2(h)} mm`);
    } else if (pt.kind === 'lipo') {
      const sw = swellOf(c, pt), v = hitAll(k.box(c.box[0], c.box[1], c.box[3], c.box[3] + sw, c.box[4], c.box[5]));
      row(`${lab}: ${sw} mm of room to swell`, v <= OVERLAP_TOL, v <= OVERLAP_TOL ? `clear ${sw} mm over the whole pouch` : `${r2(v)} mm³ of material within ${sw} mm of the pouch: design the enclosure again so it makes the room`);
    }
  }

  for (const r of recs) {
    const body = rec.bodies.get(r.body);
    if (r.kind === 'button') {
      if (!body) { row(`button over ${r.part}: presses the switch through its ${r.travel} mm travel`, false, `the body "${r.body}" is empty`); continue; }
      const b = k.bounds(body), proud = r2(b.max[1] - r.yOut), gap = r2(b.min[1] - r.yP), press = r2(proud - gap);
      const centred = Math.hypot((b.min[0] + b.max[0]) / 2 - r.cx, (b.min[2] + b.max[2]) / 2 - r.cz) <= r.plunger / 2 && r.d >= r.plunger - 1e-6;
      row(`button over ${r.part}: presses the switch through its ${r.travel} mm travel`, gap >= 0 && press >= r.travel - 1e-6 && centred,
        !centred ? `the stem (${r.d} mm) is not over the ${r.plunger} mm plunger` : `stands ${proud} mm proud and starts ${gap} mm above the plunger: ${press} mm of press for ${r.travel} mm of travel`);
      const wall = rec.bodies.get(r.wall), cs = (dy) => body.clone().translate(0, dy, 0);
      // captive: the path of the flange out through the top meets the wall (a sweep, so a flange that could pass the hole is caught)
      const v1 = overlap(k, body, wall), v2 = overlap(k, cs(-(Math.max(gap, 0) + r.travel)), wall), v3 = r.yFt == null ? 0 : overlap(k, k.cyl('y', r.rF - 0.01, r.yFt + 0.01, r.yOut + 1, r.cx, r.cz), wall);
      row(`button over ${r.part}: free in its hole and held captive`, r.clr >= MIN_FREE - 1e-9 && v1 <= OVERLAP_TOL && v2 <= OVERLAP_TOL && v3 > OVERLAP_TOL,
        r.clr < MIN_FREE - 1e-9 ? `${r2(r.clr)} mm round the stem: at least ${MIN_FREE} mm, or the cap prints fused to the ${r.wall}` : v1 > OVERLAP_TOL ? `${r2(v1)} mm³ of the cap is inside the ${r.wall}` : v2 > OVERLAP_TOL ? `pressed fully, ${r2(v2)} mm³ of the cap meets the ${r.wall}` : v3 <= OVERLAP_TOL ? 'nothing stops the cap coming out through its hole: it needs a flange under the wall' : `${r.clr} mm round the stem; ${r.lip ? `its flange is ${r.lip} mm here, as wide as there is room for, and` : 'the flange'} keeps it in`);
    } else if (r.kind === 'pipe') {
      if (!body) { row(`light pipe over ${r.part}: from the LED to the outer face, free in its hole`, false, `the body "${r.body}" is empty`); continue; }
      const b = k.bounds(body), gap = r2(b.min[1] - r.yP), topGap = r2(Math.abs(b.max[1] - r.yOut));
      const over = Math.abs((b.min[0] + b.max[0]) / 2 - r.cx) <= r.lw[0] / 2 + 1e-6 && Math.abs((b.min[2] + b.max[2]) / 2 - r.cz) <= r.lw[1] / 2 + 1e-6;
      const v = overlap(k, body, rec.bodies.get(r.wall));
      row(`light pipe over ${r.part}: from the LED to the outer face, free in its hole`, gap >= 0 && gap <= PIPE_MAX_GAP && topGap <= 0.05 && over && v <= OVERLAP_TOL && r.fit >= MIN_FREE / 5 - 1e-9,
        !over ? 'the pipe is not over the LED' : gap > PIPE_MAX_GAP || gap < 0 ? `it starts ${gap} mm above the LED (at most ${PIPE_MAX_GAP} mm, or too little light gets in)` : v > OVERLAP_TOL ? `${r2(v)} mm³ of the pipe is inside the ${r.wall}` : r.fit < MIN_FREE / 5 - 1e-9 ? `${r2(r.fit)} mm round the rod: at least ${MIN_FREE / 5} mm, or it prints fused to the ${r.wall}` : gap > PIPE_MAX_GAP || gap < 0 ? `it starts ${gap} mm above the LED (at most ${PIPE_MAX_GAP} mm, or too little light gets in)` : topGap > 0.05 ? `its top is ${topGap} mm from the outer face` : `starts ${gap} mm above the LED and ends flush with the outer face`);
    } else if (r.kind === 'text') {
      const minStroke = TEXT_RULES.minStroke[r.mode] ?? 0.5;
      row(`text "${r.text}": prints (${r.size} mm tall, ${r.stroke} mm strokes, ${r.depth} mm ${r.mode === 'emboss' ? 'high' : 'deep'})`, r.size >= TEXT_RULES.minSize && r.stroke >= minStroke && r.depth >= TEXT_RULES.minDepth && r.stroke <= r.size / 3,
        `${r.size >= TEXT_RULES.minSize && r.stroke >= minStroke && r.depth >= TEXT_RULES.minDepth && r.stroke <= r.size / 3 ? 'printable: it' : 'it'} needs letters at least ${TEXT_RULES.minSize} mm tall, strokes at least ${minStroke} mm wide (and at most a third of the height), at least ${TEXT_RULES.minDepth} mm ${r.mode === 'emboss' ? 'high' : 'deep'}`);
      const miss = r.S.filter((x) => x == null).length, dev = r2(Math.max(...r.S.filter((x) => x != null).map((x) => Math.abs(x - r.S0)))), thin = r2(Math.min(...r.T.filter((x) => x != null)));
      const behind = r.mode === 'emboss' ? thin : r2(thin - r.depth);
      const ok = miss === 0 && dev <= TEXT_RULES.flat && behind >= TEXT_RULES.behind && r.changed > 0;
      row(`text "${r.text}": flat on the ${r.body} ${r.face} face with ${TEXT_RULES.behind} mm of wall behind it`, ok,
        miss ? `${miss} of ${r.S.length} points under the label are off the face` : dev > TEXT_RULES.flat ? `the face under the label varies by ${dev} mm (at most ${TEXT_RULES.flat})` : behind < TEXT_RULES.behind ? `${behind} mm of wall behind the ${r.mode === 'emboss' ? 'letters' : 'engraving'}` : r.changed <= 0 ? 'the label changed nothing' : `${behind} mm of wall behind it; the face is flat within ${dev} mm`);
    }
  }

  // the case going together: a sleeve's board slides in from the rear under the caps and pipes; a sliding lid carries them over the parts
  const held = recs.filter((r) => (r.kind === 'button' || r.kind === 'pipe') && rec.bodies.get(r.body));
  const arch = enc ? (['clamshell', 'snap', 'slide'].includes(enc.enc.architecture) ? enc.enc.architecture : 'sleeve') : null;
  if (held.length && (arch === 'sleeve' || arch === 'slide')) {
    const xRear = enc.gen.xRear, blocked = [];
    if (arch === 'sleeve') {
      for (const c of (pcb.components || []).filter((x) => x.insert === 'rear' && x.box)) {
        const s = k.box(c.box[0], xRear - 0.05, c.box[2], c.box[3], c.box[4], c.box[5]);
        for (const r of held) { const v = overlap(k, s, rec.bodies.get(r.body)); if (v > OVERLAP_TOL) blocked.push(`${c.name} meets ${r.name} (${r2(v)} mm³)`); }
      }
    } else {
      for (const r of held) {
        const b = k.bounds(rec.bodies.get(r.body)), s = [b.min[0], xRear + 1, b.min[1], r.yIn, b.min[2], b.max[2]];
        for (const c of (pcb.components || []).filter((x) => x.box && x.role !== 'board')) if (boxOverlap(s, c.box)) blocked.push(`${r.name} meets ${c.name} as the lid slides in`);
      }
    }
    row(arch === 'sleeve' ? 'the board slides in under the button caps and light pipes' : 'the lid slides in with its button caps and light pipes clear of the parts', blocked.length === 0, blocked.length ? blocked.slice(0, 4).join('; ') : `${held.length} ${held.length === 1 ? 'cap or pipe' : 'caps and pipes'} clear of ${arch === 'sleeve' ? 'every part as the board slides in from the rear' : 'every part as the lid slides in'}`);
  }
  return rows;
}
