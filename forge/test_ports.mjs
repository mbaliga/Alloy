// Ports (headless, node --test): a connector at any edge of the board, the rear (+x, the cap) included, gets an opening through the wall,
// and the exact scorecard has a row that fails when one is closed. Planner honesty: "ports open", "rugged" against "smallest", walls below
// 1.2 mm, and the "already at the smallest" reply naming the levers.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { readAssembly } from '../packages/core/src/assembly.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { floorText } from '../packages/core/src/compact.js';
import { syntheticAssemblyStep } from './tools/synth-assembly.mjs';

let client, occt;
before(async () => { const oc = await initOC(); R.setOC(oc); client = createLocalClient(createSession(makeOps(R, oc))); occt = await occtimportjs(); });
const design = (P, o) => applyOps(P, [{ op: 'design_enclosure', asset: 'a1', ...o }], { actor: 'user' });
const row = (sc) => (sc.checks || []).find((c) => /(every connector at the board edge|every part that sticks out) has an opening/.test(c.label));
const synth = async () => { const { asset } = readAssembly(occt, await syntheticAssemblyStep(R), 'synthetic'); const P = emptyProject(); P.assets.a1 = asset; return P; };

for (const style of ['monolith', 'bullet', 'cell']) for (const level of [0, 1, 2]) {
  test(`rear USB-C (+x): an opening through the cap and the rear, the exact scorecard passes with the new row (${style}, level ${level})`, async () => {
    const r = design(await synth(), { compact: level, style }), cut = r.project.pcb.cutouts.filter((c) => /^port:/.test(c.name));
    assert.equal(cut.length, 1); assert.equal(cut[0].cap, true); assert.ok(r.log.some((l) => /through the cap/.test(l)));
    const b = await client.build(r.project), sc = await b.check({});
    assert.equal(sc.passed, true, sc.checks.filter((c) => !c.pass).map((c) => c.label + ': ' + c.detail).join(' | '));
    assert.match(row(sc).detail, /1 of 1 open \(.* \+x\)/); assert.equal(row(sc).pass, true);
    // the cap really has the hole: its volume is below the same cap without the opening
    const open = sc.metrics.cap_cm3, shut = design(r.project, {}).project; shut.pcb.cutouts = []; const sc2 = await (await client.build(shut)).check({});
    assert.ok(sc2.metrics.cap_cm3 > open + 1e-4, `cap with a hole ${open} cm3 < solid cap ${sc2.metrics.cap_cm3} cm3`);
  });
}

test('a sealed connector can never pass: with the opening removed the new row fails and says which part', async () => {
  for (const P of [await synth(), starterProject('a1')]) {
    const r = design(P, { compact: 1 }); r.project.pcb.cutouts = [];
    const sc = await (await client.build(r.project)).check({});
    assert.equal(sc.passed, false); const w = row(sc); assert.equal(w.pass, false); assert.match(w.detail, /^closed: /);
  }
});

test('a port closed on request (set_port remove) is reported as closed on request, not as a fault', async () => {
  const r = design(starterProject('a1'), { compact: 1 }), name = 'MINI_HDMI';
  const r2 = applyOps(r.project, [{ op: 'set_port', part: name, remove: true }], { actor: 'user' });
  const sc = await (await client.build(r2.project)).check({});
  assert.equal(row(sc).pass, true); assert.match(row(sc).detail, /closed on request: MINI_HDMI/); assert.match(row(sc).detail, /4 of 5 open/);
});

test('the starter keeps its five openings (three on the long side, the microSD and the camera connector at the ends) and the row reads 5 of 5 open', async () => {
  const r = design(starterProject('a1'), { compact: 2 }), sc = await (await client.build(r.project)).check({});
  assert.equal(sc.passed, true); assert.match(row(sc).detail, /^5 of 5 open/);
});

test('planner: "ports open" is satisfied by default and the reply names the openings; "smallest rugged" says rugged was ignored; walls under 1.2 mm say they were raised', () => {
  const P = starterProject('a1');
  let lp = localPlan('smallest enclosure with the ports open', P); assert.equal(lp.ops[0].compact, 2);
  assert.match(lp.say, /Ports open is the default/); for (const n of ['MINI_HDMI', 'USB_DATA', 'USB_POWER']) assert.match(lp.say, new RegExp(n));
  lp = localPlan('smallest rugged enclosure', P); assert.equal(lp.ops[0].wall, 1.2); assert.ok(!/\brugged\b[,)]/.test(lp.say.split('.')[0]), 'rugged is not listed as applied');
  assert.match(lp.say, /I ignored "rugged"/);
  lp = localPlan('rugged enclosure', P); assert.equal(lp.ops[0].wall, 3); assert.doesNotMatch(lp.say, /ignored/);
  lp = localPlan('super compact with 1.0 mm walls', P); assert.equal(lp.ops[0].wall, 1.2); assert.match(lp.say, /[Rr]aised the wall from 1 mm to 1\.2 mm/);
  lp = localPlan('compact enclosure', P); assert.doesNotMatch(lp.say, /Ports open|ignored|raised/);
});

test('"even smaller" at the floor names the levers by number: clearance 0.2 and wall 1.2, how to go past, and that it is Forge\'s rules', () => {
  let P = design(starterProject('a1'), { compact: 2 }).project;
  const t = floorText(P);
  assert.match(t, /^Already at the smallest under Forge's rules: 27\.8 cm3, 67\.8 x 12\.6 x 32\.5 mm/);
  assert.match(t, /0\.2 mm clearance/); assert.match(t, /1\.2 mm walls/); assert.match(t, /not a physical minimum/);
  assert.match(t, /"0 mm clearance": about [\d.]+ x [\d.]+ x [\d.]+ mm \([\d.]+ cm3\)/); assert.match(t, /no room for print tolerance/); assert.doesNotMatch(t, /"0\.1 mm clearance" gives/, 'only the one measured lower figure is offered'); assert.match(t, /minimum under Forge's rules, not a physical minimum/);
  assert.match(t, /below 1\.2 mm (is|are) raised to 1\.2 mm/);
  const lp = localPlan('even smaller', P); assert.match(lp.say, /"0 mm clearance"/);
});

test('the number the reply offers works: 0 mm clearance on the starter is smaller and still passes the exact check; 0.1 mm too', async () => {
  const a = await (await client.build(design(starterProject('a1'), { compact: 2 }).project)).check({});
  const r = design(starterProject('a1'), { compact: 2, wall: 1.2, clearance: 0.1 }), b = await (await client.build(r.project)).check({});
  assert.equal(b.passed, true, b.checks.filter((c) => !c.pass).map((c) => c.label + ': ' + c.detail).join(' | '));
  assert.ok(b.metrics.envelope_mm[0] < a.metrics.envelope_mm[0] && b.metrics.envelope_mm[2] < a.metrics.envelope_mm[2]);
  const z = await (await client.build(design(starterProject('a1'), { compact: 2, wall: 1.2, clearance: 0 }).project)).check({});
  assert.equal(z.passed, true, z.checks.filter((c) => !c.pass).map((c) => c.label + ': ' + c.detail).join(' | '));
  const cm = (e) => e[0] * e[1] * e[2], f = floorText(design(starterProject('a1'), { compact: 2 }).project);
  assert.ok(Math.abs(cm(z.metrics.envelope_mm) / 1000 - +f.match(/"0 mm clearance": about [\d.x ]+ mm \(([\d.]+) cm3\)/)[1]) < 0.15, 'the 0 mm figure the reply quotes is the one that gets built');
});

test('parts hanging over an edge and the tapered snout: the opening reaches the part, not just the board outline (found by the new row)', async () => {
  const { BOARDS, boardProject } = await import('./tools/synth-boards.mjs');
  for (const style of ['monolith', 'bullet']) for (const level of [0, 2]) {
    const r = design(boardProject('connectors hanging over the edges'), { compact: level, style }), sc = await (await client.build(r.project)).check({});
    assert.equal(row(sc).pass, true, `${style} ${level}: ${row(sc).detail}`); assert.equal(sc.passed, true, `${style} ${level}`);
  }
  assert.ok(BOARDS['connectors hanging over the edges']);
});
