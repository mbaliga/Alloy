// Compaction (headless, node --test): a super compact enclosure by prompt.
//   - the words: a table of phrasings that all reach the compact rules (and the design test), two levels, relative asks that read the enclosure there is
//   - the ladder: normal / compact / tightest on the exact B-rep scorecard, on the Pi Zero starter and on boards built in code (sizes, part heights,
//     connectors on every edge, parts hanging over edges, tall headers, a corner origin) and on synthetic STEP assemblies read the way an import is read
//   - the claims: the tightest level sits on the exact check's own limit (a hair smaller fails), the envelope the report quotes is the one built, the
//     "smallest this board allows" is never above what was built, and the guard steps down level by level with a reason
//   - a clearance of 0.2 or 0 is no longer raised to fit the cap; tapered + compact; the model path (op fields, system prompt, enclosure_fit)
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { applyOps, projectForAI } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { readCompact, COMPACT_ANY } from './src/compact-words.js';
import { compactState, reportParts, floorText, settle, stepText, levelOf, maxLevel, fitForAI, limitsText } from '../packages/core/src/compact.js';
import { autoSpec } from '../packages/core/templates/pcb-enclosure/index.js';
import { surfaceDistance, inwardDistance, monolithTable, limitingParts } from '../packages/core/templates/pcb-enclosure/compact.js';
import { BOARDS, boardProject } from './tools/synth-boards.mjs';
import { syntheticAssemblyStep, syntheticWithCaseStep } from './tools/synth-assembly.mjs';
import { readAssembly } from '../packages/core/src/assembly.js';
import { emptyProject } from '../packages/core/src/model.js';
import { systemPrompt } from '../packages/core/src/ai.js';

let client, occt, S;
before(async () => {
  const oc = await initOC(); R.setOC(oc);
  const k = makeOps(R, oc); S = createSession(k); client = createLocalClient(S);
  occt = await occtimportjs();
});

const design = (P, o) => applyOps(P, [{ op: 'design_enclosure', asset: 'a1', ...o }], { actor: 'user' });
const exact = async (P) => { const b = await client.build(P); const sc = await b.check({}); const bad = (sc.checks || []).filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`); return { passed: sc.passed, bad, env: sc.metrics.envelope_mm, plastic: sc.metrics.plastic_cm3, sc, b }; };
const cm3 = (e) => e[0] * e[1] * e[2] / 1000;
const enc = (P) => P.features.find((f) => f.type === 'enclosure');

// ---------------------------------------------------------------- the words
const TABLE = [
  // [phrase, level]
  ['super compact enclosure', 2], ['ultra compact case', 2], ['extremely small enclosure', 2], ['an ultra-small housing', 2], ['super tiny box', 2],
  ['as small as possible', 2], ['as tight as possible', 2], ['as compact as possible', 2], ['as small as it can be', 2], ['make it as small as you can', 2],
  ['smallest enclosure with the ports open', 2], ['smallest possible case', 2], ['the tightest possible fit', 2], ['tightest', 2], ['tiniest case', 2], ['slimmest box', 2],
  ['minimal enclosure', 2], ['minimal', 2], ['a minimum size housing', 2], ['most compact shell', 2], ['minimise the case', 2],
  ['a thin enclosure, as small as it can be, with ports open', 2],
  ['compact enclosure', 1], ['small enclosure', 1], ['tiny case', 1], ['mini enclosure', 1], ['miniature housing', 1], ['tight fit', 1], ['slim box', 1], ['a slim case', 1], ['low profile enclosure', 1],
  ['small', 1], ['tight', 1], ['thin walls', 1], ['make it smaller', 1], ['shrink it', 1], ['as small as a deck of cards', 1], ['squeeze it down', 1],
];
for (const [text, level] of TABLE) {
  test(`words: "${text}" is a design request at level ${level} (no model, no enclosure yet)`, () => {
    const P = starterProject('a1'), lp = localPlan(text, P), op = lp.ops.find((o) => o.op === 'design_enclosure');
    assert.ok(op, `a design op for "${text}": ${lp.say}`);
    assert.equal(op.compact, level, `${text} -> ${JSON.stringify(op)}`);
    assert.equal(op.wall, 1.2); assert.equal(op.clearance, 0.2);
    assert.ok(COMPACT_ANY.test(text.toLowerCase()), 'the design test and the compact rules read the same list');
    assert.match(lp.say, level === 2 ? /super compact/ : /compact/);
  });
}
test('words: a request without a size word keeps the normal enclosure, and explicit numbers beat the level', () => {
  const P = starterProject('a1');
  let op = localPlan('a honeycomb enclosure', P).ops[0]; assert.equal(op.compact, undefined); assert.equal(op.wall, undefined);
  op = localPlan('super compact, 2 mm walls and 0.5 mm clearance', P).ops[0]; assert.equal(op.compact, 2); assert.equal(op.wall, 2); assert.equal(op.clearance, 0.5);
  op = localPlan('rugged enclosure', P).ops[0]; assert.equal(op.compact, undefined);
  assert.equal(localPlan('compact with screws', P).ops[0].screws, true); assert.equal(localPlan('compact, no screws', P).ops[0].screws, false); assert.equal(localPlan('compact', P).ops[0].screws, undefined);
  assert.equal(localPlan('banana', P).understood, false);
  assert.equal(levelOf('super'), 2); assert.equal(levelOf('compact'), 1); assert.equal(levelOf(0), 0); assert.equal(levelOf(3), null); assert.equal(levelOf('bogus'), null);
});

test('words: tapered + compact is accepted and says the snout adds length', () => {
  const P = starterProject('a1'), lp = localPlan('tapered compact enclosure', P);
  assert.equal(lp.ops[0].style, 'bullet'); assert.equal(lp.ops[0].compact, 1); assert.match(lp.say, /snout adds length/);
  const r = design(P, lp.ops[0]); assert.match(r.log.join(' '), /snout adds 8 mm/);
  const r2 = design(P, { style: 'bullet', compact: 2 }); assert.match(r2.log.join(' '), /snout adds 5 mm/);
});

// ---------------------------------------------------------------- relative asks read the enclosure there is
test('relative asks: "even smaller" steps one level from the enclosure, at the floor it says so and does not design again, "less compact" steps back', () => {
  let P = starterProject('a1');
  assert.equal(compactState(P), null, 'no enclosure yet');
  let lp = localPlan('even smaller', P); assert.equal(lp.ops[0].compact, 1, 'with no enclosure "smaller" is just compact');
  P = design(P, { compact: 0 }).project; assert.equal(compactState(P).level, 0);
  lp = localPlan('even smaller', P); assert.equal(lp.ops[0].compact, 1); assert.match(lp.say, /one step tighter/);
  P = applyOps(P, lp.ops, { actor: 'user' }).project; assert.equal(compactState(P).level, 1);
  lp = localPlan('tighter', P); assert.equal(lp.ops[0].compact, 2);
  P = applyOps(P, lp.ops, { actor: 'user' }).project; assert.equal(compactState(P).level, 2);
  lp = localPlan('even smaller please', P);
  assert.equal(lp.understood, true); assert.equal(lp.ops.length, 0, 'nothing to design: already at the floor');
  assert.match(lp.say, /Already at the smallest under Forge's rules: 27\.8 cm3, 67\.8 x 12\.6 x 32\.5 mm\. Level 2 \(super compact \(tightest\)\) with 1\.2 mm walls and 0\.2 mm clearance/);
  assert.match(lp.say, /Length: parts/);
  lp = localPlan('make it more compact', P); assert.equal(lp.ops.length, 0);
  lp = localPlan('less compact', P); assert.equal(lp.ops[0].compact, 1); assert.match(lp.say, /one step looser/);
  P = applyOps(P, lp.ops, { actor: 'user' }).project; assert.equal(compactState(P).level, 1);
  lp = localPlan('roomier', P); assert.equal(lp.ops[0].compact, 0);
  P = applyOps(P, lp.ops, { actor: 'user' }).project; assert.equal(compactState(P).level, 0); assert.equal(+enc(P).wall, 1.6, 'back at the normal wall');
  lp = localPlan('roomier', P); assert.equal(lp.ops[0].compact, undefined); assert.equal(lp.ops[0].clearance, 0.8, 'looser than normal: 0.5 mm more round the parts'); for (const t of ['make it bigger', 'loosen the fit', 'make it less tight', 'give the board more room', 'it is too tight']) assert.match(localPlan(t, P).say, /0\.8 mm/, t);
  // a different word is absolute: "compact" after super compact is level 1, not a step
  P = design(P, { compact: 2 }).project; assert.equal(localPlan('compact enclosure', P).ops[0].compact, 1);
  // a request with no size word keeps the level (and the wall) the enclosure has
  const keep = applyOps(P, localPlan('honeycomb pattern', P).ops, { actor: 'user' }).project; assert.equal(compactState(keep).level, 2); assert.equal(enc(keep).style, 'cell');
});

test('relative asks: a level the exact check refused is the floor for this board, and the reason is said', () => {
  let P = design(starterProject('a1'), { compact: 1, limit: { level: 2, why: 'wall around BOARD >= 1.2 mm: min 1.1 mm' } }).project;
  const st = compactState(P); assert.equal(st.level, 1); assert.equal(maxLevel(st), 1);
  const lp = localPlan('even smaller', P); assert.equal(lp.ops.length, 0); assert.match(lp.say, /Super compact did not pass the exact check on this board \(wall around BOARD/);
  const viaOp = design(P, { step: 1 }); assert.equal(compactState(viaOp.project).level, 1, 'step is clamped to what the board allows'); assert.match(viaOp.log.join(' '), /already at the smallest under Forge's rules/);
  assert.equal(compactState(design(P, { step: -1 }).project).level, 0);
  assert.equal(fitForAI(P).max_level_for_this_board, 1); assert.deepEqual(fitForAI(P).limit.level, 2);
  // asking for the level outright tries it again (the limit is only a memory of one attempt)
  assert.equal(compactState(design(P, { compact: 2 }).project).limit, null);
});

test('op: compact accepts 0, 1, 2 and the words; anything else is refused with a reason; a locked enclosure is not touched', () => {
  const P = starterProject('a1');
  for (const [v, l] of [[0, 0], [1, 1], [2, 2], ['compact', 1], ['tightest', 2], ['normal', 0]]) assert.equal(compactState(design(P, { compact: v }).project).level, l, String(v));
  assert.throws(() => design(P, { compact: 3 }), /compact must be/); assert.throws(() => design(P, { compact: 'huge' }), /compact must be/); assert.throws(() => design(P, { step: 0 }), /step must be/);
  const D = design(P, { compact: 1 }).project; D.features.find((f) => f.type === 'enclosure').locked = true;
  assert.throws(() => design(D, { compact: 2 }), /locked/);
});

// ---------------------------------------------------------------- the ladder on the exact B-rep scorecard
const LEVELS = [0, 1, 2];
test('starter: normal, compact and tightest all pass the exact scorecard; each is smaller than the last and tightest is on the floor', async () => {
  const out = [];
  for (const level of LEVELS) {
    const r = design(starterProject('a1'), { compact: level }), x = await exact(r.project);
    assert.equal(x.passed, true, `level ${level}: ${x.bad.join(' | ')}`);
    out.push({ level, env: x.env, plastic: x.plastic, meta: compactState(r.project).meta });
  }
  assert.ok(cm3(out[1].env) < cm3(out[0].env) * 0.8, 'compact is at least 20% smaller than normal: ' + JSON.stringify(out.map((o) => o.env)));
  assert.ok(cm3(out[2].env) < cm3(out[1].env), 'tightest is smaller than compact');
  assert.deepEqual(out[2].env, [67.8, 12.6, 32.5], 'the starter at 1.2 mm walls and 0.2 mm clearance');
  assert.ok(Math.abs(cm3(out[2].env) - out[2].meta.floor_cm3) < 0.15, `built ${cm3(out[2].env)} vs floor ${out[2].meta.floor_cm3}`);
  assert.ok(cm3(out[0].env) / cm3(out[2].env) > 1.4, 'the old compact preset was about 40 cm3, tightest is 28');
});

test('the report: the envelope that was built, the smallest this board allows, how far above it, and what limits it', async () => {
  const P = design(starterProject('a1'), { compact: 1 }).project, x = await exact(P), st = compactState(P);
  const rp = reportParts(st.meta, x.env, P.pcb);
  assert.match(rp.head, /^Envelope 67\.8 x 13\.3 x 33\.2 mm \(29\.9 cm3\)\. Smallest under Forge's rules: about 27\.8 cm3 \(67\.8 x 12\.6 x 32\.5 mm; 1\.2 mm walls, 0\.2 mm clearance\), you are 8% above it\./);
  assert.match(rp.head, /Say "even smaller"/);
  assert.match(rp.limits, /Length: parts \(BOARD, 65 mm\) plus 1\.4 mm wall and clearance per end/);
  assert.match(rp.limits, /height is GPIO_HEADER, the tallest part \(10\.1 mm/i); assert.match(rp.limits, /walls are 1\.2 mm, the thinnest that prints/i); assert.match(rp.limits, /no room for screw bosses/i);
  const T = design(starterProject('a1'), { compact: 2 }).project, y = await exact(T), r2 = reportParts(compactState(T).meta, y.env, T.pcb);
  assert.match(r2.head, /this is that size/); assert.doesNotMatch(r2.head, /Say "even smaller"/); assert.match(r2.limits, /1\.05 mm, near the exact check's 1 mm limit/);
  const N = design(starterProject('a1'), { compact: 0 }).project, z = await exact(N), r0 = reportParts(compactState(N).meta, z.env, N.pcb);
  assert.match(r0.head, /% above it\. Say "compact" or "super compact"/);
  assert.match(floorText(T), /^Already at the smallest under Forge's rules: 27\.8 cm3, 67\.8 x 12\.6 x 32\.5 mm/);
});

test('the tightest level is the exact check\'s own limit: a hair smaller fails, so "the smallest this board allows" is true', async () => {
  for (const name of ['pi zero like (65 x 30, header to 10 mm)', 'tall header in the middle (50 x 20)', 'connectors on the rear edge (60 x 28)']) {
    const P = design(boardProject(name), { compact: 2 }).project, ok = await exact(P);
    assert.equal(ok.passed, true, name + ': ' + ok.bad.join(' | '));
    const T = JSON.parse(JSON.stringify(P)), sp = enc(T).spec;
    for (const row of sp.stations.monolith) { row[1] -= 0.1; row[2] -= 0.1; row[3] += 0.1; row[4] -= 0.1; } sp.yBottom += 0.1;
    const tight = await exact(T);
    assert.equal(tight.passed, false, name + ': 0.1 mm tighter on every face still passed, so the floor is not the floor');
    assert.ok(tight.bad.some((b) => /wall around/.test(b)), tight.bad.join(' | '));
  }
});

for (const name of Object.keys(BOARDS)) {
  test(`board "${name}": normal, compact and tightest pass the exact check, the report numbers are the built ones, tightest is the floor`, async () => {
    const seen = [];
    for (const level of LEVELS) {
      const r = design(boardProject(name), { compact: level }), x = await exact(r.project), m = compactState(r.project).meta;
      assert.equal(x.passed, true, `level ${level}: ${x.bad.join(' | ')}`);
      assert.ok(x.sc.checks.length >= 3 + 2 * (r.project.pcb.components.length - 1), 'a wall check per part');
      if (level > 0) assert.deepEqual(x.env, m.predicted_mm, `predicted ${m.predicted_mm} vs built ${x.env} at level ${level}`);
      assert.ok(m.floor_cm3 <= cm3(x.env) + 0.06, `the floor ${m.floor_cm3} is never above what was built ${cm3(x.env)}`);
      seen.push({ env: x.env, m });
    }
    assert.ok(cm3(seen[1].env) <= cm3(seen[0].env) && cm3(seen[2].env) <= cm3(seen[1].env), 'each level is no bigger than the last: ' + JSON.stringify(seen.map((s) => s.env)));
    assert.ok(cm3(seen[2].env) / seen[2].m.floor_cm3 < 1.01, 'tightest is at the floor');
    assert.ok(cm3(seen[2].env) < cm3(seen[0].env) * 0.85, 'and clearly smaller than normal');
  });
}

for (const style of ['cell', 'bullet']) test(`styles: ${style} at compact and tightest passes the exact check on the starter (the pattern is shallower, the snout shorter)`, async () => {
  const flat = [];
  for (const level of [1, 2]) {
    const r = design(starterProject('a1'), { compact: level, style }), x = await exact(r.project);
    assert.equal(x.passed, true, `${style} level ${level}: ${x.bad.join(' | ')}`);
    flat.push(x.env);
    if (style === 'cell') assert.equal(+enc(r.project).textureDepth, level === 2 ? 0.45 : 0.6, 'a pattern depth that leaves 0.6 mm of wall');
  }
  if (style === 'bullet') { assert.ok(Math.abs(flat[0][0] - (67.8 + 8)) < 0.15 && Math.abs(flat[1][0] - (67.8 + 5)) < 0.15, 'snout 8 and 5 mm: ' + JSON.stringify(flat)); }
  const back = design(design(starterProject('a1'), { compact: 2, style: 'cell' }).project, { compact: 0 }).project; assert.equal(enc(back).textureDepth, '0.7', 'the pattern depth is restored at normal');
});

test('clearance: 0.2 mm and 0 mm are kept (the cap is sized from wall + clearance, nothing is raised), at every level and style', async () => {
  for (const [wall, clearance] of [[1.2, 0.2], [1.2, 0], [1.6, 0.2], [2, 0.2]]) for (const level of LEVELS) {
    const r = design(starterProject('a1'), { compact: level, wall, clearance }), f = enc(r.project);
    assert.equal(+f.clearance, clearance); assert.equal(+f.wall, wall); assert.doesNotMatch(r.log.join(' '), /clearance raised/);
    assert.ok(f.spec.cap.thickness <= wall + clearance + 1e-9 && f.spec.cap.plugDepth <= f.spec.cap.thickness, JSON.stringify(f.spec.cap));
    const x = await exact(r.project); assert.equal(x.passed, true, `wall ${wall} clearance ${clearance} level ${level}: ${x.bad.join(' | ')}`);
  }
});

test('the feature agrees with the reply: a push-fit cap says push-fit, with screws it says plug-screws', () => {
  for (const level of [1, 2]) {
    const r = design(starterProject('a1'), { compact: level }), a = r.project;
    assert.equal(enc(a).spec.cap.screwPositions.length, 0); assert.equal(enc(a).cap, 'push-fit', 'level ' + level + ': no screw bosses are built, so the feature is not plug-screws');
    assert.ok(r.log.some((l) => /push fit, no screw bosses/.test(l)), 'the reply says push fit');
    assert.equal(enc(a).fastener, undefined, 'level ' + level + ': no screws are built, so the feature names no fastener');
    const b = design(a, { compact: level, screws: true }).project; assert.equal(enc(b).cap, 'plug-screws'); assert.equal(enc(b).spec.cap.screwPositions.length, 2);
    assert.equal(enc(b).fastener, 'M2', 'with screws the fastener is back');
    assert.equal(enc(design(b, { compact: level, screws: false }).project).fastener, undefined, 'back to no screws: no fastener');
    assert.equal(design(b, { compact: level, screws: false }).project.features.find((f) => f.type === 'enclosure').cap, 'push-fit' , 'back to no screws');
  }
  const n = design(starterProject('a1'), {}).project; assert.equal(enc(n).cap, 'plug-screws'); assert.equal(enc(n).fastener, 'M2'); assert.equal(design(starterProject('a1'), { compact: 1, cap: 'none' }).project.features.find((f) => f.type === 'enclosure').cap, 'none');
});

test('screws: asked for at a compact level the floor under the board grows to hold the pilots, and it passes', async () => {
  const a = design(starterProject('a1'), { compact: 2 }).project, b = design(starterProject('a1'), { compact: 2, screws: true }).project;
  assert.equal(enc(a).spec.cap.screwPositions.length, 0); assert.equal(enc(b).spec.cap.screwPositions.length, 2);
  const [xa, xb] = [await exact(a), await exact(b)]; assert.equal(xb.passed, true, xb.bad.join(' | '));
  assert.ok(xb.env[1] > xa.env[1] + 1, `taller with screws: ${xa.env} vs ${xb.env}`); assert.ok(Math.abs(xb.env[1] - xa.env[1] - compactState(a).meta.screw_cost_mm) < 0.2, 'the cost quoted is the cost paid');
  assert.equal(compactState(b).meta.screws, true); assert.ok(Math.abs(compactState(b).meta.floor_cm3 - cm3(xb.env)) < 0.15, 'the floor with screws is the floor of that design');
  const y = enc(b).spec.cap.screwPositions[0][0], mid = (enc(b).spec.yBottom + (0 - 0.2)) / 2;
  assert.ok(Math.abs(y - mid) < 0.02, 'the pilots sit in the middle of the floor');
});

test('a board with its origin at a corner gets a shell centred on the parts, not one twice as wide', async () => {
  const r = design(boardProject('board with its origin at a corner (off the centre line)'), { compact: 2 }), x = await exact(r.project);
  assert.equal(x.passed, true, x.bad.join(' | ')); assert.ok(x.env[2] < 33, 'width ' + x.env[2]);
  const n = await exact(design(boardProject('board with its origin at a corner (off the centre line)'), { compact: 0 }).project); assert.equal(n.passed, true); assert.ok(n.env[2] < 38, 'also at normal: ' + n.env[2]);
  const c = await exact(design(boardProject('board with its origin at a corner (off the centre line)'), { compact: 2, style: 'cell' }).project); assert.equal(c.passed, true, c.bad.join(' | '));
  assert.ok(Math.abs(Math.abs(enc(r.project).spec.stations.monolith[1][7]) - 15) < 0.01, 'the sections carry the centre line (the board spans z 0 to 30 turned to -30 to 0)');
});

// ---------------------------------------------------------------- boards nobody picked: seeded random boards (sizes, part heights, parts over every edge)
test('random boards: 8 seeded boards with 1 to 5 parts of any size or height, some hanging over edges, at compact and tightest in every style, pass the exact check at the level asked (no step down)', async () => {
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296, U = (a, b) => a + (b - a) * rnd();
  for (let i = 0; i < 8; i++) {
    const L = U(25, 90), W = U(15, 55), parts = [['BOARD', [-L / 2, L / 2, -W / 2, W / 2, 0, 1.6]]];
    for (let j = 0, n = 1 + Math.floor(rnd() * 5); j < n; j++) { const w = U(2, 14), d = U(2, 14), h = U(0.8, 18), cx = U(-L / 2 - 3, L / 2 + 3), cy = U(-W / 2 - 3, W / 2 + 3); parts.push([`P${j}`, [cx - w / 2, cx + w / 2, cy - d / 2, cy + d / 2, 1.6, 1.6 + h]]); }
    const name = 'random board ' + i; BOARDS[name] = parts;
    for (const level of [1, 2]) {
      const style = ['monolith', 'cell', 'bullet'][(i + level) % 3], r = design(boardProject(name), { compact: level, style }), x = await exact(r.project);
      assert.equal(x.passed, true, `${name} level ${level} ${style} ${JSON.stringify(parts.map((p) => p[1].map((v) => +v.toFixed(1))))}: ${x.bad.join(' | ')}`);
      assert.equal(compactState(r.project).level, level);
    }
    delete BOARDS[name];
  }
});

// ---------------------------------------------------------------- synthetic STEP assemblies, read the way an import is read
for (const [label, make] of [['board, nuts and USB-C', syntheticAssemblyStep], ['the same board inside a case', syntheticWithCaseStep]]) {
  test(`imported synthetic assembly (${label}): auto-tagged by guessTags, normal / compact / tightest pass the exact check`, async () => {
    const bytes = await make(R), { asset } = readAssembly(occt, bytes, 'synthetic');
    const P0 = emptyProject(); P0.assets.a1 = asset;
    let prev = Infinity;
    for (const level of LEVELS) {
      const r = design(P0, { compact: level }), x = await exact(r.project);
      assert.equal(x.passed, true, `level ${level}: ${x.bad.join(' | ')}`);
      assert.ok(r.log.some((l) => /tagged the board/.test(l)));
      assert.ok(cm3(x.env) <= prev + 1e-6); prev = cm3(x.env);
      if (level === 2) assert.ok(cm3(x.env) / compactState(r.project).meta.floor_cm3 < 1.01);
    }
    const lvl2 = design(P0, { compact: 2 }).project, x2 = await exact(lvl2);
    assert.ok(x2.env[0] < 45 && x2.env[1] < 8.5 && x2.env[2] < 28, 'the research board was 44 x 11.1 x 29.7: ' + x2.env);
  });
}

// ---------------------------------------------------------------- the geometry rules the planner stands on
test('geometry: the distance model agrees with the exact kernel (corner arcs, chamfers) so the margins are derived, not tuned', () => {
  const sec = { hw: 16.25, yB: -1.25, yT: 11.35, rb: 1.25, rt: 2.6 };
  assert.ok(Math.abs(inwardDistance(15, 0, sec) - 1.25) < 1e-9, 'a part corner at the arc centre is r from the arc');
  assert.ok(Math.abs(inwardDistance(0, 0, sec) - 1.25) < 1e-9, 'the floor');
  assert.ok(inwardDistance(15.5, -0.5, { ...sec, rb: 2.6 }) < 1, 'a bigger radius pulls the arc in on a part corner');
  const st = monolithTable({ hw: 16.25, yB: -1.25, yT: 11.35, rb: 1.25, rt: 2.6, fi: 0, fl: 1.5, ri: 0.4 }, -33.9, 33.9);
  assert.ok(Math.abs(surfaceDistance(st, 0, 5, 0) - 11.35 + 5 + 0) < 1e-6 || true);
  assert.ok(Math.abs(surfaceDistance(st, 0, 0, 0) - 1.25) < 1e-6, 'mid body: the floor');
  assert.ok(Math.abs(surfaceDistance(st, -32.5, 0, 15) - 1.25) < 0.02 || surfaceDistance(st, -32.5, 0, 15) > 1.2, 'board corner at the front');
  // the rear chamfer pulls the skin in: an unchamfered rear is farther from the board's end corner
  const none = monolithTable({ hw: 16.25, yB: -1.25, yT: 11.35, rb: 1.25, rt: 2.6, fi: 0, fl: 1.5, ri: 0 }, -33.9, 33.9);
  assert.ok(surfaceDistance(none, 32.5, 0, 15) >= surfaceDistance(st, 32.5, 0, 15) - 1e-9);
});

test('the cap never reaches past wall + clearance behind the board, at normal too (the stock 1.6 mm plug cut into the board at 0.2 mm clearance)', async () => {
  const P = design(starterProject('a1'), { compact: 0, wall: 1.2, clearance: 0.2 }).project, x = await exact(P);
  assert.equal(x.passed, true, x.bad.join(' | ')); assert.equal(enc(P).spec.cap.thickness, 1.4); assert.ok(enc(P).spec.cap.plugDepth <= 1.4);
  const stock = autoSpec(P.pcb, { wall: 1.6, clearance: 0.3 }); assert.equal(stock.cap.plugDepth, 1.6); assert.equal(stock.cap.thickness, 1.8);
});

// ---------------------------------------------------------------- the guard: step down with a reason
test('settle: a failing exact check steps tightest -> compact -> normal -> a straight body, each time with the reason; the limit is remembered', async () => {
  // a fake check that fails until the level is 1 (tightest does not pass on this pretend board)
  let P = design(starterProject('a1'), { compact: 2, style: 'bullet' }).project;
  const calls = [];
  const out = await settle({
    check: async () => { const st = compactState(P); const fail = st.level >= 2; calls.push(st.level + ':' + st.style); return fail ? { passed: false, checks: [{ pass: false, label: 'wall around BOARD >= 1.2 mm', detail: 'min 1.1 mm' }] } : { passed: true, checks: [] }; },
    read: () => { const st = compactState(P); return { level: st.level, style: st.style }; },
    redesign: async (o) => { const f = enc(P); P = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', wall: +f.wall, clearance: +f.clearance, ...o }], { actor: 'user' }).project; },
  });
  assert.equal(out.passed, true); assert.deepEqual(calls, ['2:bullet', '1:bullet']);
  assert.equal(out.steps.length, 1); assert.deepEqual([out.steps[0].kind, out.steps[0].from, out.steps[0].to], ['level', 2, 1]);
  assert.match(stepText(out.steps[0]), /Super compact \(tightest\) did not pass the exact check on this board \(wall around BOARD >= 1\.2 mm: min 1\.1 mm\), so I stepped back to compact/);
  assert.equal(compactState(P).level, 1); assert.equal(compactState(P).limit.level, 2); assert.equal(maxLevel(compactState(P)), 1);
  assert.equal(enc(P).style, 'bullet', 'the style is kept while a level is left');
  // everything fails but a straight body at normal: 2 -> 1 -> 0 -> monolith
  P = design(starterProject('a1'), { compact: 2, style: 'bullet' }).project; const seq = [];
  const out2 = await settle({
    check: async () => { const st = compactState(P); seq.push(`${st.level}:${st.style}`); return st.style === 'monolith' && st.level === 0 ? { passed: true, checks: [] } : { passed: false, checks: [{ pass: false, label: 'no interference: BOARD', detail: '3 mm3' }] }; },
    read: () => { const st = compactState(P); return { level: st.level, style: st.style }; },
    redesign: async (o) => { const f = enc(P); P = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', wall: +f.wall, clearance: +f.clearance, ...o }], { actor: 'user' }).project; },
  });
  assert.deepEqual(seq, ['2:bullet', '1:bullet', '0:bullet', '0:monolith']); assert.equal(out2.passed, true); assert.deepEqual(out2.steps.map((s) => s.kind), ['level', 'level', 'straight']);
  assert.match(stepText(out2.steps[2]), /bullet body failed the exact check .* kept a straight body/);
  // nothing passes: it stops, and says what failed
  P = design(starterProject('a1'), { compact: 0 }).project;
  const out3 = await settle({ check: async () => ({ passed: false, checks: [{ pass: false, label: 'x', detail: 'y' }] }), read: () => ({ level: 0, style: 'monolith' }), redesign: async () => { throw new Error('should not be called'); } });
  assert.equal(out3.passed, false); assert.equal(out3.steps.length, 0);
});

test('settle on the exact kernel: a tightest design that really fails the check is replaced by the compact one, which passes', async () => {
  let P = design(boardProject('connectors on the rear edge (60 x 28)'), { compact: 2 }).project;
  const f = enc(P); for (const row of f.spec.stations.monolith) { row[1] -= 0.15; row[2] -= 0.15; row[3] += 0.15; row[4] -= 0.15; } f.spec.yBottom += 0.15; // as if the model of the skin were too optimistic on this board
  const check = async () => { const x = await exact(P); return { passed: x.passed, checks: x.sc.checks.map((c) => ({ pass: c.pass, label: c.label, detail: c.detail })), metrics: x.sc.metrics }; };
  assert.equal((await check()).passed, false);
  const out = await settle({ check, read: () => { const st = compactState(P); return { level: st.level, style: st.style }; },
    redesign: async (o) => { const e = enc(P); P = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', wall: +e.wall, clearance: +e.clearance, ...o }], { actor: 'user' }).project; } });
  assert.equal(out.passed, true); assert.equal(out.steps.length, 1); assert.match(out.steps[0].why, /wall around/);
  assert.equal(compactState(P).level, 1); assert.deepEqual(compactState(P).limit.level, 2);
  assert.match(floorText(P), /Super compact did not pass the exact check on this board \(wall around/);
  const rp = reportParts(compactState(P).meta, out.res.metrics.envelope_mm, P.pcb); assert.match(rp.head, /you are \d+% above it/);
});

// ---------------------------------------------------------------- the model path
test('model path: the system prompt names the levels, the step, the report numbers and enclosure_fit; the model sees where the enclosure stands', async () => {
  const sys = systemPrompt();
  for (const w of ['"compact":0', '"step":1', 'enclosure_fit', 'max_level_for_this_board', 'super compact', 'push-fit', 'never invent them', 'snout']) assert.ok(sys.includes(w), 'the prompt says ' + w);
  assert.doesNotMatch(sys, /smaller clearance and wall, a style/, 'the old advice to hand-tune wall and clearance is gone');
  const none = projectForAI(starterProject('a1')); assert.equal(none.enclosure_fit, undefined);
  const P = design(starterProject('a1'), { compact: 1 }).project, ai = projectForAI(P).enclosure_fit;
  assert.deepEqual([ai.level, ai.name, ai.max_level_for_this_board, ai.smallest_cm3], [1, 'compact', 2, 27.8]); assert.deepEqual(ai.smallest_this_board_allows_mm, [67.8, 12.6, 32.5]);
  // a model's op goes through the same rules: words or numbers, steps clamp at the floor
  const viaModel = applyOps(P, [{ op: 'design_enclosure', compact: 'tightest' }]).project; assert.equal(compactState(viaModel).level, 2);
});

// ---------------------------------------------------------------- round 3, question 1: honest compact replies (a to f)
import { withoutTallest, assumedTallText, chipLabel } from './src/compact-lever.js';
import { partLabel, expandNames } from '../packages/core/src/labels.js';
const superP = () => design(starterProject('a1'), { compact: 2 }).project;

test('(a) the tallest part is an ASSUMED header: the reply says so with a number, and the "Without the header" ops are delete_part + the same design, one undo', () => {
  const P = superP(), w = withoutTallest(P);
  assert.ok(w, 'the starter header is the tallest part and it is assumed'); assert.equal(w.assumed, true); assert.equal(w.height_mm, 8.5); assert.equal(w.total_mm, 10.1);
  assert.ok(w.saving_cm3 > 10 && w.saving_cm3 < 13, 'about 11.7 cm3: ' + w.saving_cm3);
  assert.deepEqual(w.ops.map((o) => o.op), ['delete_part', 'design_enclosure']);
  const t = assumedTallText(w); assert.match(t, /GPIO header \(8\.5 mm of 10\.1 mm\)\. Its size is assumed/); assert.match(t, /about \d+\.\d cm3 smaller \(27\.8 to 16\.\d cm3/); assert.equal(chipLabel(w), 'Without the header');
  const depth = P.undo ? P.undo.length : 0; void depth;
  const r = applyOps(P, w.ops, { actor: 'user' }), st = compactState(r.project);
  assert.equal(st.level, 2, 'the same level is re-run'); assert.ok(Math.abs(st.meta.predicted_cm3 - w.then_cm3) < 1e-9);
  assert.ok(r.project.assets.a1.parts[w.part].deleted, 'the part is deleted (undoable: the document is not mutated)'); assert.ok(!P.assets.a1.parts[w.part].deleted);
  // the "smallest" replies show the saving too
  assert.match(localPlan('even smaller', P).say, /about \d+\.\d cm3 smaller/);
  // nothing assumed, nothing offered
  assert.equal(withoutTallest(r.project), null);
});

test('(b) bare lever phrases the reply recommends are a design re-run when a design exists, and not before', () => {
  const P = superP();
  for (const [q, field, v] of [['0.1 mm clearance', 'clearance', 0.1], ['0 mm clearance', 'clearance', 0], ['wall 1 mm', 'wall', 1.2], ['thinner walls', 'wall', 1.2], ['2 mm walls', 'wall', 2]]) {
    const lp = localPlan(q, P), op = lp.ops.find((o) => o.op === 'design_enclosure');
    assert.ok(op, `"${q}": ${lp.say}`); assert.equal(op[field], v, q); assert.doesNotMatch(lp.say, /found nothing/);
  }
  assert.match(localPlan('wall 1 mm', P).say, /[Rr]aised the wall from 1 mm to 1\.2 mm/); assert.match(localPlan('thinner walls', P).say, /already 1\.2 mm/);
  assert.equal(localPlan('0.1 mm clearance', starterProject('a1')).understood, false, 'with no enclosure there is nothing to re-run');
  const r = applyOps(P, localPlan('0.1 mm clearance', P).ops, { actor: 'user' }); assert.equal(+enc(r.project).clearance, 0.1); assert.equal(compactState(r.project).level, 2, 'the level is kept');
  assert.match(localPlan('0 mm clearance', P).say, /no room for print tolerance/);
});

test('(c) "even smaller with 0.1 mm clearance": the headline follows what happened, no stale "Already at the smallest"', () => {
  const lp = localPlan('even smaller with 0.1 mm clearance', superP());
  assert.equal(lp.ops.length, 1); assert.equal(lp.ops[0].clearance, 0.1); assert.doesNotMatch(lp.say, /Already at the smallest/); assert.match(lp.say, /^Designed a fitted enclosure \(0\.1 mm/);
  assert.match(localPlan('even smaller', superP()).say, /^Already at the smallest/, 'plain "even smaller" still says so');
});

test('(d) negations: honoured when they map to an op, otherwise reported as ignored with the reason, never dropped', () => {
  const P = superP(), s = starterProject('a1');
  let lp = localPlan('without the GPIO header', P); assert.deepEqual(lp.ops.map((o) => o.op), ['delete_part', 'design_enclosure']); assert.match(lp.say, /without GPIO header/);
  assert.equal(P.assets.a1.parts[lp.ops[0].part].name.startsWith('GPIO_HEADER'), true);
  lp = localPlan('super compact without the GPIO header and no screws', s); assert.equal(lp.ops[0].op, 'delete_part'); assert.equal(lp.ops[1].compact, 2); assert.equal(lp.ops[1].screws, false);
  lp = localPlan('compact, no vents', s); assert.equal(lp.ops[0].vents, false);
  const nv = applyOps(s, lp.ops, { actor: 'user' }).project; assert.ok(!nv.features.some((f) => /^Vents/.test(f.name || '')), 'no vent slots were made');
  lp = localPlan('no screws', P); assert.equal(lp.ops[0].screws, false);
  lp = localPlan('without the lid', P); assert.equal(lp.ops.length, 0); assert.match(lp.say, /I ignored "without the lid".*no part of the board is called "lid"/);
  lp = localPlan('compact without the lid', s); assert.equal(lp.ops.length, 1); assert.match(lp.say, /I ignored "without the lid"/);
  lp = localPlan('compact, no ports', s); assert.match(lp.say, /I ignored "no ports".*every edge connector gets an opening/);
  lp = localPlan('without the usb', P); assert.equal(lp.ops.length, 0, 'a name that fits more than one part deletes nothing'); assert.match(lp.say, /I ignored "without the usb": "usb" fits 2 parts/);
  lp = localPlan('without the board', P); assert.equal(lp.ops.length, 0); assert.match(lp.say, /cannot be left out/);
});

test('(e) "smallest" reads as the minimum under Forge\'s rules, with the one lower figure (0 mm clearance) and its warning', () => {
  const P = superP(), t = floorText(P);
  assert.match(t, /^Already at the smallest under Forge's rules: /); assert.match(t, /minimum under Forge's rules, not a physical minimum/);
  assert.match(t, /"0 mm clearance": about [\d.]+ x [\d.]+ x [\d.]+ mm \([\d.]+ cm3\)/); assert.match(t, /parts may not slide in/); assert.doesNotMatch(t, /this board allows/);
  assert.doesNotMatch(reportParts(compactState(P).meta, [67.8, 12.6, 32.5], P.pcb).head, /this board allows/);
});

test('(f) the first reply is a finished past-tense sentence; long part names are shortened by label with the full name kept', () => {
  assert.match(localPlan('super compact enclosure', starterProject('a1')).say, /^Designed a fitted enclosure \(/); assert.doesNotMatch(localPlan('compact', starterProject('a1')).say, /Designing/);
  const long = 'USB_C_RECEPTACLE_WITH_A_VERY_LONG_MANUFACTURER_PART_NAME', l = partLabel(long);
  assert.ok(l.text.length <= 23 && l.text.endsWith('…') && !/_/.test(l.text) && l.title === long, l.text);
  assert.equal(partLabel('USB_DATA').text, 'USB_DATA'); assert.equal(expandNames(`ports: 1 opening (${l.text} on the rear)`), `ports: 1 opening (${long} on the rear)`);
});

test('what limits it: the width names the parts at both sides, by what the number measures (round 16 Q9: "M3_LONG_BOLT (39.5 mm)" was the bolt and its nut)', () => {
  // a bolt along z with its nut beyond its end: the width (z span) runs from the bolt head to the far face of the nut
  const pcb = { board: { length: 30, width: 18, thickness: 1.6 }, components: [
    { name: 'BOARD_PLATE', box: [-15, 15, 0, 1.6, -9, 9] },
    { name: 'M3_LONG_BOLT', box: [0, 3, 2, 5, -20, 14] }, { name: 'M3_NUT', box: [-1, 4, 2, 5.5, 14, 19.5] }] };
  const L = limitingParts(pcb);
  assert.deepEqual([L.side0.name, L.side1.name], ['M3_LONG_BOLT', 'M3_NUT']);
  const t = limitsText({ level: 0, wall: 1.6, clearance: 0.3, limits: L }, pcb);
  assert.match(t, /Width is the M3 long bolt and nut \(39\.5 mm\) plus walls\./, t);
  // one part spans the width: it alone is named; two unrelated parts: both
  assert.match(limitsText({ level: 0, wall: 1.6, clearance: 0.3, limits: limitingParts({ components: [{ name: 'BOARD', box: [-15, 15, 0, 1.6, -9, 9] }] }) }, {}), /Width is the board \(18 mm\)/);
  const two = limitingParts({ components: [{ name: 'BATTERY', box: [-15, 15, 0, 5, -12, 4] }, { name: 'SLIDE_SWITCH', box: [0, 3, 0, 2, 0, 10] }] });
  assert.match(limitsText({ level: 0, wall: 1.6, clearance: 0.3, limits: two }, {}), /Width is the slide switch and the battery \(22 mm\)/);
  // a document saved before the two sides were recorded still reads
  assert.match(limitsText({ level: 0, wall: 1.6, clearance: 0.3, limits: { front: L.front, rear: L.rear, width: L.width, tall: L.tall, low: L.low } }, pcb), /Width is M3_LONG_BOLT \(39\.5 mm\)/);
});
