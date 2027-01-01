// The vents of a case open onto the board: between a slot and the board or the part behind it there is air, in every style, size and way of closing. Over and under the board a cradle is a
// rail along each edge, not a plate. Where plastic does stand behind a slot (a cradle laid out by hand), the vent area used by heat and airflow leaves that slot out and the scorecard says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { applyOps } from '../packages/core/src/model.js';
import { ventsFromFeatures } from '../packages/core/src/vents.js';
import { starterProject } from './src/starter.js';
import { sampledForBuild } from './src/export-ui.js';
import { boardProject, projectFromParts, BOARDS } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const { Manifold, Mesh } = wasm;
const S = standInSession();
const solid = (m) => { const q = new Mesh({ numProp: 3, vertProperties: new Float32Array(m.pos), triVerts: new Uint32Array(m.idx) }); q.merge(); return Manifold.ofMesh(q); };
const box = (b) => Manifold.cube([b[1] - b[0], b[3] - b[2], b[5] - b[4]]).translate([b[0], b[2], b[4]]);
const design = (P, o = {}) => applyOps(P, [{ op: 'design_enclosure', vents: true, ...o }], { actor: 'user' }).project;
const WAYS = [{}, { compact: 1 }, { compact: 2 }, { style: 'cell' }, { style: 'organic' }, { style: 'bullet' }, { style: 'monolith' }, { architecture: 'clamshell' }, { architecture: 'snap' }, { architecture: 'slide' }];
const boardBox = (P) => P.pcb.components.find((c) => c.role === 'board').box;

/** The share of the thin columns under the slots, from the outside to the board or part behind, that meet plastic. */
function blocked(P, b) {
  const bd = boardBox(P), shapes = b.bodies.map((x) => solid(x.mesh)); let n = 0, hit = 0;
  for (const f of P.features.filter((q) => q.type === 'slot' && /^Vents/.test(q.name))) for (let i = 0; i < +f.patN; i++) for (let q = 0; q < 9; q++) {
    const x = +f.pos[0] + i * +f.patD[0], z = +f.pos[2] + (q / 8 - 0.5) * +f.length * 0.9; if (x < bd[0] || x > bd[1] || z < bd[4] || z > bd[5]) continue;
    const near = P.pcb.components.filter((c) => c.box && x > c.box[0] && x < c.box[1] && z > c.box[4] && z < c.box[5]), top = +f.pos[1] > 0;
    const y = top ? [Math.max(...near.map((c) => c.box[3])) + 0.05, 60] : [-60, Math.min(...near.map((c) => c.box[2])) - 0.05], ray = box([x - 0.05, x + 0.05, ...y, z - 0.05, z + 0.05]);
    n++; if (shapes.some((s) => s.intersect(ray).volume() > 1e-4)) hit++;
  }
  assert.ok(n > 20, `${n} columns looked at`); return hit / n;
}
/** How much of each long edge of the board a rail holds, above and below: the four shares. */
function rails(P, b) {
  const bd = boardBox(P), c = P.features.find((f) => f.type === 'enclosure'), g = (parseFloat(c.clearance) || 0.3) + 0.02, shell = b.bodies.map((x) => solid(x.mesh)), mid = (bd[4] + bd[5]) / 2, out = [];
  for (const y of [[bd[3] + g, bd[3] + g + 0.3], [bd[2] - g - 0.3, bd[2] - g]]) for (const z of [[bd[4], mid], [mid, bd[5]]]) { const q = box([bd[0], bd[1], ...y, ...z]); out.push(shell.reduce((s, x) => s + x.intersect(q).volume(), 0) / (0.3 * 1.5 * (bd[1] - bd[0]))); }
  return out;
}

test('from every vent slot there is a clear way to the board or the part behind it, and the board still has its rails: every style, size and way of closing', async () => {
  for (const o of WAYS) { const P = design(starterProject(), o), b = await S.build(P), c = S.check(b.id), at = JSON.stringify(o);
    assert.ok(blocked(P, b) < 0.1, `${at}: ${blocked(P, b)} of the ways in are closed`); assert.equal(c.passed, true, at);
    if (o.style !== 'organic' && !o.architecture) { // a sleeve; the others hold the board between their two halves
      const r = rails(P, b); assert.ok(Math.min(r[0], r[1]) > 0.15 && Math.min(r[2], r[3]) > 0.5, `${at}: rails ${r.map((v) => v.toFixed(2))}`); }
    const v = ventsFromFeatures(P, b, { final: true }); assert.deepEqual([v.closed, v.skipped], [[], []], at); assert.equal(sampledForBuild(P, b).some((r) => r.id === 'vents-reach'), false, at); S.dispose(b.id); }
});
test('and on every board', async () => {
  for (const n of Object.keys(BOARDS)) { const P = design(boardProject(n)), b = await S.build(P); if (P.features.some((f) => /^Vents/.test(f.name))) assert.ok(blocked(P, b) < 0.1, `${n}: ${blocked(P, b)}`); assert.equal(S.check(b.id).passed, true, n); S.dispose(b.id); }
});
test('slots that open onto closed plastic do not count as vent area, and the scorecard says so without failing', async () => {
  const P = design(starterProject()), open = await S.build(P), area = ventsFromFeatures(P, open, { final: true }).total_mm2; S.dispose(open.id);
  const Q = structuredClone(P); for (const c of Q.pcb.components) if (c.cradle) c.cradle = { ...c.cradle, zExtra: 1e-6 }; // laid out by hand: a closed sleeve
  const b = await S.build(Q), v = ventsFromFeatures(Q, b, { final: true }), row = sampledForBuild(Q, b).find((r) => r.id === 'vents-reach');
  assert.ok(v.total_mm2 < 0.8 * area, `${v.total_mm2} of ${area} mm²`); assert.ok(v.closed.length > 0); assert.match(v.skipped.join(' '), /lead to closed plastic inside, so no air gets to the board/);
  assert.equal(row.pass, false); assert.equal(row.severity, 'advisory'); assert.match(row.detail, /of "Vents[^"]*" lead to closed plastic inside/); assert.equal(S.check(b.id).passed, true); S.dispose(b.id);
});
// two boards whose parts overlap in plan and reach past the edge: the way in of one part used to leave a sheet of a third of a millimetre of the cradle of another
const EDGE = [
  [['BOARD', [-64.4, 64.4, -20.45, 20.45, 0, 1.6]], ['MICRO_SD_0', [-63.9, -48.9, 3.2, 17.2, 1.6, 3.4]], ['MICRO_SD_1', [-65.9, -50.9, -14.2, -0.2, 1.6, 3.4]], ['BARREL_JACK_2', [13.6, 22.6, 6.45, 20.45, 1.6, 12.6]], ['C1', [-6.2, 3.5, -0.8, 5.4, 1.6, 7.4]]],
  [['BOARD', [-59.4, 59.4, -14.35, 14.35, 0, 0.8]], ['MICRO_USB_0', [-55.05, -47.55, -15.85, -10.25, 0.8, 3.5]], ['U1', [-1.2, 9.1, -7.2, -4.3, 0.8, 15.2]], ['L3', [-57.4, -44.5, -0.7, 8.5, 0.8, 2.3]], ['C4', [49.3, 55.7, -12.5, -8.8, 0.8, 3.6]], ['C9', [30.4, 39.1, 1.4, 9.6, 0.8, 18]]],
];
test('no sliver of a cradle is left standing round the board', async () => {
  for (const [n, make] of [['starter', starterProject], ...EDGE.map((p, i) => [`edge board ${i + 1}`, () => projectFromParts(p, 'B')]), ...Object.keys(BOARDS).map((k) => [k, () => boardProject(k)])]) {
    const P = applyOps(make(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, b = await S.build(P), bd = boardBox(P), tall = Math.max(...P.pcb.components.filter((c) => c.box).map((c) => c.box[3]));
    const inside = box([bd[0] + 2, bd[1] - 2, bd[2] - 2, tall, bd[4] + 2, bd[5] - 2]), sh = solid(b.bodies.find((x) => x.name === 'Shell').mesh).intersect(inside); let worst = 0;
    for (let x = bd[0] + 3.3; x < bd[1] - 3; x += 2.1) { const cut = sh.rotate([0, -90, 0]).slice(-x), thin = cut.subtract(cut.offset(-0.3, 'Round', 2, 24).offset(0.33, 'Round', 2, 24)); for (const p of thin.decompose()) { const q = p.bounds(); if (Math.max(q.max[0] - q.min[0], q.max[1] - q.min[1]) > 1.5) worst = Math.max(worst, p.area()); } }
    assert.ok(worst < 0.3, `${n}: a sliver of ${worst.toFixed(2)} mm² in a slice`); S.dispose(b.id); }
});
