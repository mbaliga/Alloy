// The scorecard against a case that was moved after it was made, a bed of one's own, a part shadow that follows its part, and plugs that go through a compact wall (exact checks on the mesh stand-in).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { applyOps, clone, emptyProject } from '../packages/core/src/model.js';
import { assemblyFromMeshes, previewCache } from '../packages/core/src/assembly.js';
import { throughWallPart } from '../packages/kernel/src/occt/checks.js';
import { starterProject } from './src/starter.js';
import { BOARDS, boardProject } from './tools/synth-boards.mjs';
import { standInSession, standIn } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup();
const S = standInSession(), run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
async function judged(P) { const b = await S.build(P), c = S.check(b.id, {}); S.dispose(b.id); return { ...c, bad: c.checks.filter((x) => !x.pass && x.severity !== 'advisory').map((x) => `${x.label}: ${x.detail}`) }; }
const move = (body, offset) => ({ op: 'add_feature', feature: { type: 'transform', body, mode: 'move', offset: offset.map(String) } });
const ROW = /the case stands round the board/;

test('a half of the case that was moved or turned away from the board fails a row of its own', async () => {
  for (const architecture of ['sleeve', 'clamshell']) {
    const D = run(starterProject(), { op: 'design_enclosure', architecture }), was = await judged(D); assert.deepEqual(was.bad, []); assert.ok(!was.checks.some((c) => ROW.test(c.label)), 'a case where it was made has no such row');
    for (const [body, off, mm] of [['Shell', [0, 40, 0], 40], ['Cap', [30, 0, 0], 30], ['Cap', [0, 5, 0], 5]]) { const r = await judged(run(D, move(body, off))); assert.equal(r.passed, false); assert.ok(r.bad.some((l) => ROW.test(l) && l.includes(`${body} was moved`) && l.includes(`${mm} mm`)), `${architecture} ${body}: ${r.bad.join(' | ')}`); }
    const back = await judged(run(D, move('Cap', [0, 30, 0]), move('Cap', [0, -30, 0]))); assert.ok(!back.checks.some((c) => ROW.test(c.label)), 'there and back again is where it was');
  }
  const D = run(starterProject(), { op: 'design_enclosure' }), t = await judged(run(D, { op: 'add_feature', feature: { type: 'transform', body: 'Cap', mode: 'rotate', angles: ['0', '0', '90'] } })); assert.ok(t.bad.some((l) => /Cap was turned/.test(l)), t.bad.join(' | '));
});

test('the build volume row names the default printer only for its own bed', async () => {
  const D = run(starterProject(), { op: 'design_enclosure' }), row = async (pv) => { const P = clone(D); if (pv) P.settings.printVolume = pv; return (await judged(P)).checks.find((c) => /build volume/.test(c.label)); };
  assert.equal((await row()).label, 'fits A1 mini build volume (180³)');
  const own = await row([256, 256, 256]); assert.equal(own.label, "fits your printer's build volume (256³)"); assert.equal(own.pass, true); assert.equal((await row([60, 60, 60])).pass, false);
});

test('with real part shapes on, the outline of a keep-out goes with its part', () => {
  const { Manifold } = wasm, mesh = (m, name) => { const r = m.getMesh(); return { name, attributes: { position: { array: r.vertProperties } }, index: { array: r.triVerts } }; };
  const { asset, preview } = assemblyFromMeshes([mesh(Manifold.cube([80, 50, 1.6], true), 'PCB'), mesh(Manifold.cylinder(14, 5, 5, 48).rotate([0, 90, 0]).translate([-7, 0, 6.5]), 'CAN')], null, 'b'); previewCache.put('a1', asset, preview);
  let P = emptyProject(); P.assets.a1 = asset; P = run(P, { op: 'design_enclosure' }, { op: 'set_part_shapes', mode: 'real' });
  const span = (Q) => { const c = Q.pcb.components.find((x) => x.name === 'CAN'), z = c.outline.map((p) => p[1]), y = c.outline.map((p) => p[0]); return [[Math.min(...y), Math.max(...y), Math.min(...z), Math.max(...z)], c.box.slice(2)]; };
  for (const Q of [P, run(P, { op: 'move_part', part: 'CAN', dz: 4 }), run(P, { op: 'move_part', part: 'CAN', dy: 2 })]) { const [o, b] = span(Q); o.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 0.05, `${o} against ${b}`)); }
});

test('a plug that stands out more than a millimetre is measured in the wall, not from its outer end', () => {
  const part = standIn.box(0, 30, 2, 6, -3, 3), outer = standIn.box(-20, 20, 0, 12, -10, 10), rest = standIn.bounds(throughWallPart(standIn, part, '+x', outer, 1.2));
  assert.ok(Math.abs(rest.max[0] - 18.8) < 1e-3, `ends at the aperture, not at ${rest.max[0]}`);
});

test('six seeded boards with plugs over every edge pass the exact check at every size, in every one-piece style', async () => {
  let seed = 5; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296, U = (a, b) => a + (b - a) * rnd();
  for (let i = 0; i < 6; i++) {
    const L = U(25, 90), W = U(15, 55), parts = [['BOARD', [-L / 2, L / 2, -W / 2, W / 2, 0, 1.6]]];
    for (let j = 0, n = 1 + Math.floor(rnd() * 5); j < n; j++) { const w = U(2, 14), d = U(2, 14), h = U(0.8, 18), cx = U(-L / 2 - 3, L / 2 + 3), cy = U(-W / 2 - 3, W / 2 + 3); parts.push([`USB_${j}`, [cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2, 1.6, 1.6 + h]]); }
    const name = 'plugs ' + i; BOARDS[name] = parts;
    try { for (const compact of [0, 1, 2]) for (const style of ['monolith', 'bullet']) { const r = await judged(run(boardProject(name), { op: 'design_enclosure', asset: 'a1', compact, style })); assert.deepEqual(r.bad, [], `${name} level ${compact} ${style}`); } }
    finally { delete BOARDS[name]; }
  }
});
