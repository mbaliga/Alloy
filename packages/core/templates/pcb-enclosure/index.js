// "PCB enclosure" template: a generic, parametric enclosure with an invented demo board. Replace the pcb block with your
// own board (tag solids of an imported STEP assembly in the Objects pane) and the enclosure follows.
import demo from './demo.json' with { type: 'json' };
import { defaultFeature, emptyProject, clone } from '../../src/model.js';
import { frameOf } from './generate.js';
import { compactPlan, envelopeOf, stockChamfers } from './compact.js';
import { seedOps, applySeed } from '../../src/analysis/defaults.js';
import { BED_NAME } from '../../src/tokens.js';

export const TEMPLATE = { id: 'pcb-enclosure', label: 'PCB enclosure', desc: 'Parametric enclosure on the OCCT kernel: monolith, bullet or cell style, rear cap with fasteners, B-rep checks. Ships with an invented demo board.' };
export { demo };

/**
 * The joints the template marks automatically (docs/EXTENSIONS_SPEC.md 4A): the rear cap's screws, which the generator really builds
 * (self-tapping into the shell's screw pilots), and, when the spec describes a mounting clamp (`spec.clamp.crossBolt`: { where:[x,y,z],
 * axis, size, grade, length_mm, torque_Nm, thickness_mm, rail:{ name, material, thickness_mm } }), the clamp's cross-bolt through the
 * shell onto the rail. The invented demo board has no clamp, so it gets the cap screws only. The numbers are typical starting
 * values shown in the Joints editor, not a design.
 */
export function templateJoints(enc, spec, pcb) {
  const out = [], num = (v) => (typeof v === 'number' ? v : parseFloat(v));
  const cap = (spec && spec.cap) || {}, fastener = String(enc.fastener || 'M2'), size = fastener.replace('M2.5', 'M2.5');
  const { xRear } = frameOf(pcb, { clearance: num(enc.clearance), wall: num(enc.wall), xRear: spec && spec.xRear });
  (cap.screwPositions || [[-2, -7], [-2, 7]]).forEach(([y, z], i) => out.push({
    id: `CAP${i + 1}`, name: `Cap screw ${i + 1}`, where: [+xRear.toFixed(2), y, z], axis: '-x', bolt: { size, grade: 'A2-70', length_mm: 8 },
    tightening: { mode: 'torque', method: 'nut_factor', torque_Nm: 0.2, nut_factor: 0.2 }, mu_clamp: 0.3, thread_locker: false,
    clamps: [{ body: enc.capBody || 'Cap', thickness_mm: cap.thickness || 1.8 }], insert: 'none', thread_in: 'plastic', anchor: { body: enc.body || 'Shell', length_mm: 6 },
  }));
  const cb = spec && spec.clamp && spec.clamp.crossBolt;
  if (cb) out.push({
    id: 'CLAMP1', name: 'Clamp cross-bolt', where: cb.where, axis: cb.axis || '+z', bolt: { size: cb.size || 'M3', grade: cb.grade || '8.8', length_mm: cb.length_mm || 16 },
    tightening: { mode: 'torque', method: 'nut_factor', torque_Nm: cb.torque_Nm || 0.9, nut_factor: 0.2 }, mu_clamp: 0.2, thread_locker: false,
    clamps: [{ body: enc.body || 'Shell', thickness_mm: cb.thickness_mm || 6 }, { external: (cb.rail && cb.rail.name) || 'rail', material: (cb.rail && cb.rail.material) || 'steel-carbon', thickness_mm: (cb.rail && cb.rail.thickness_mm) || 3 }], insert: 'none', thread_in: 'metal',
  });
  return out;
}

export function pcbEnclosureProject(over = {}) {
  const P = emptyProject();
  P.name = over.name || demo.name;
  P.settings.kernel = 'occt';
  P.pcb = clone(demo.pcb);
  P.features = [defaultFeature('enclosure', { ...clone(demo.enclosure), spec: clone(demo.spec), ...(over.enclosure || {}) })];
  const f = P.features[0];
  P.joints = templateJoints(f, f.spec, P.pcb);
  applySeed(P, seedOps(P, null).ops);
  for (const h of (P.analysis && P.analysis.conditions && P.analysis.conditions.heat) || []) if (h.assumed) h.basis = 'template'; // the words say the template's board power is assumed, not that a file lacks it
  // 1 W on the board, natural convection, a fixed base, the 1 m drop and the default duty: all marked ASSUMED, all editable under Analyze, so every analysis runs on a fresh template
  return P;
}
export { generateEnclosure } from './generate.js';

/**
 * A starter enclosure spec for any pcb block (used when a STEP assembly was tagged and there is no spec yet): a straight
 * body sized from the component extents, a chamfer band at the front and rear, and screw positions for the rear cap.
 * It is only a starting point; edit the station table in the enclosure feature.
 * `level` is the compaction level (templates/pcb-enclosure/compact.js): 0 keeps the stock reserves, 1 and 2 take the margins from the parts
 * and the exact check's rule. `screws: true` keeps the cap's screw pilots at levels 1 and 2 (they need a thicker floor); otherwise the cap
 * is a push-fit plug there, because a 1 to 1.2 mm wall cannot hold an M2 pilot.
 */
export function autoSpec(pcb, { wall = 1.6, clearance = 0.3, level = 0, screws = false, fastener = 'M2' } = {}) {
  const boxes = (pcb.components || []).map((c) => (c.kind === 'cylinder'
    ? (c.cyl.axis === 'y' ? [c.cyl.c[0] - c.cyl.r, c.cyl.c[0] + c.cyl.r, c.cyl.a0, c.cyl.a1, c.cyl.c[1] - c.cyl.r, c.cyl.c[1] + c.cyl.r]
      : c.cyl.axis === 'z' ? [c.cyl.c[0] - c.cyl.r, c.cyl.c[0] + c.cyl.r, c.cyl.c[1] - c.cyl.r, c.cyl.c[1] + c.cyl.r, c.cyl.a0, c.cyl.a1]
        : [c.cyl.a0, c.cyl.a1, c.cyl.c[0] - c.cyl.r, c.cyl.c[0] + c.cyl.r, c.cyl.c[1] - c.cyl.r, c.cyl.c[1] + c.cyl.r])
    : c.box));
  if (!boxes.length) throw new Error('the pcb block has no components');
  const mn = (i) => Math.min(...boxes.map((b) => b[i])), mx = (i) => Math.max(...boxes.map((b) => b[i]));
  const inner = (pcb.components || []).filter((c) => c.insert !== 'bottom').map((c, i) => boxes[(pcb.components || []).indexOf(c)]);
  const body = inner.length ? inner : boxes;
  const pad = clearance + wall, cr = 1.2;
  const plan = level > 0 ? compactPlan(pcb, { wall, clearance, level, screws, fastener }) : null;
  const yB = plan ? plan.yB : Math.min(...body.map((b) => b[2])) - pad - cr - 0.8;
  const yT = plan ? plan.yT : Math.max(...body.map((b) => b[3])) + pad + 1.0;
  const zc = (mn(4) + mx(5)) / 2; // the sections are symmetric about their own centre line; a board not centred on z = 0 moves it
  const hw = plan ? plan.hw : (mx(5) - mn(4)) / 2 + pad + cr;
  const xF = mn(0) - clearance - wall;
  const r = (v) => Math.round(v * 100) / 100;
  const rb = plan ? plan.rb : 2.6, rt = plan ? plan.rt : 2.6, fl = plan ? plan.fl : 1.5;
  const rears = (pcb.components || []).filter((c) => c.insert === 'rear').map((c) => boxes[pcb.components.indexOf(c)][1]);
  const { fi, ri } = plan || stockChamfers(pcb, { clearance }, { hw, yB, yT, rb, rt, fl, xF, xR: (rears.length ? Math.max(...rears) : mx(1)) + pad, zc });
  const zt = Math.abs(zc) > 1e-6 ? [r(zc)] : []; // the 8th column of a row: the centre line in z, left out when it is 0
  const station = (x, d, rr, r2 = rr) => [x, r(hw - d), r(hw - d), r(yB + d), r(yT - d), rr, r2, ...zt];
  const small = (v, d = 1) => (d > 0 ? Math.max(0.4, r(v - 0.4)) : v); // the inset end stations are 0.4 mm tighter in radius
  const mono = [[xF, ...station(0, fi, small(rb, fi), small(rt, fi)).slice(1)], [r(xF + fl), ...station(0, 0, rb, rt).slice(1)], ['rear-1.2', ...station(0, 0, rb, rt).slice(1)], ['rear', ...station(0, ri, small(rb, ri), small(rt, ri)).slice(1)]];
  // The tapered style: the snout is an addition IN FRONT of the straight body, so the taper never reaches the parts (a taper that starts at
  // the front wall cuts across the board corners). The body is full size from xF back, as in the straight style; the nose adds NOSE mm.
  const NOSE = plan ? plan.nose : 12, xN = r(xF - NOSE);
  const bullet = [[xN, r(hw * 0.45), r(hw * 0.45), r(yT - (yT - yB) * 0.55), r(yT - 1.0), 3, 3, ...zt], [r(xN + Math.min(4, NOSE / 3)), r(hw * 0.75), r(hw * 0.75), r(yB + (yT - yB) * 0.25), r(yT), 3, 2.4, ...zt], [xF, ...station(0, 0, rb, rt).slice(1)], ['rear-1.2', ...station(0, 0, rb, rt).slice(1)], ['rear', ...station(0, ri, small(rb, ri), small(rt, ri)).slice(1)]];
  // the cap sits behind the board: it must be no thicker than the wall plus the clearance, or it cuts into the board's rear edge (found by the exact check)
  const zs = r(Math.min(hw * 0.55, 8));
  const thick = Math.max(0.8, Math.min(1.8, Math.floor((wall + clearance) * 100 + 1e-6) / 100)); // never past the board's end: wall + clearance behind it
  const plugDepth = Math.max(0.8, Math.min(1.6, r(thick - 0.2))); // the plug reaches no deeper than the plate, so it never reaches into the board
  const screwPositions = !plan ? [[r(yB + 2.5), r(zc - zs)], [r(yB + 2.5), r(zc + zs)]] : plan.screws ? [[plan.pilotY, r(zc - zs)], [plan.pilotY, r(zc + zs)]] : [];
  return {
    yBottom: r(yB), xFront: r(xF),
    stations: { monolith: mono, bullet },
    cap: { thickness: thick, plugDepth, plugShrink: 0.2, plugComponents: (pcb.components || []).filter((c) => c.insert === 'rear' && c.kind !== 'cylinder').map((c) => c.name), edgeFillet: 0.8, screwPositions, pilotLen: 9 },
    texture: { window: [r(xF + 3.6), r(mx(1) - 4), r(yB + 2.4), r(yT - 2.4)], nx: 8, ny: 3, keepClearHalfWidth: r(hw - 3) },
    print: { up: [-1, 0, 0] }, bedName: BED_NAME, // the default machine, packages/tokens/machines.json
  };
}
