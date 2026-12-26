// A device, not just a board (headless, node --test): a synthetic look-alike (tools/synth-device.mjs: a flex-like plate whose box wraps tiny parts, a speck,
// a battery, a switch, pins, magnets, hardware, tiny parts with generic names, a five-solid old case, in a turned frame) is built with replicad/OCCT, read with
// occt-import-js and checked for: the board is the plate and never the speck, wrap-everything tags, families and one role per family, openings for what sticks
// out, the organic and tight bodies containing every kept part (an independent exact test on the B-rep of each solid), the honest scorecard row that names a
// part outside, the local prompt "slimmer organic body", what the assistant sees, and the time a 226-solid design takes.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession, orientShape } from '../packages/kernel/src/occt/session.js';
import { emptyProject, applyOps, projectForAI } from '../packages/core/src/model.js';
import { readAssembly } from '../packages/core/src/assembly.js';
import { findBoard, boardInfo, guessOrient, guessTags, applyGuess, findCase } from '../packages/core/src/assembly-design.js';
import { familiesOf, summaryOf, roleOf, wrapInfo, wrapSentence, recessText, the, sizeHint, organicStations } from '../packages/core/src/device.js';
import { localPlan } from './src/local-prompt.js';
import { canFlush, flushPlan } from './src/flush-tips.js';
import { orientBox, orientOf } from '../packages/core/src/assembly.js';
import { syntheticDeviceStep } from './tools/synth-device.mjs';

let k, occt, bytes, asset0;
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); occt = await occtimportjs();
  bytes = await syntheticDeviceStep(R, { smalls: 40 });
  asset0 = readAssembly(occt, bytes, 'device').asset;
});
const fresh = () => { const a = JSON.parse(JSON.stringify(asset0)); a.orient = guessOrient(a); applyGuess(a, guessTags(a)); return a; };
const projectOf = (a) => { const P = emptyProject(); P.assets.asm1 = a; return P; };
const idx = (a, name) => a.parts.findIndex((p) => p.name === name);
const size = (b) => [0, 1, 2].map((q) => b.max[q] - b.min[q]);

test('board: the plate wins, not the speck it used to lose to; a plate wraps a tiny part sitting in its thickness without being a case', () => {
  const parts = asset0.parts, bi = boardInfo(parts);
  assert.equal(bi.device, false); assert.equal(parts[bi.index].name, 'OPEN_CASCADE_STEP_TRANSLATOR-1');
  assert.notEqual(parts[bi.index].name, 'THERMAL_TAB');
  assert.equal(findBoard(parts), bi.index);
  // the speck alone (and nothing else thin) is no board: the assembly is a device
  const speck = parts.filter((p) => p.name === 'THERMAL_TAB' || /^BATTERY|^SWITCH|^PIN/.test(p.name));
  assert.equal(boardInfo(speck).index, -1); assert.equal(boardInfo(speck).device, true);
});
test('board: a name that says board or flex wins over area; two plates of the same size side by side leave no convincing board', () => {
  const plate = (name, x0, x1) => ({ i: 0, name, bbox: { min: [x0, 0, 0], max: [x1, 20, 1.6] }, vol: (x1 - x0) * 20 * 1.6, tris: 12, tag: '' });
  const blk = { i: 2, name: 'BATTERY', bbox: { min: [0, 0, 2], max: [50, 20, 12] }, vol: 50 * 20 * 10, tris: 12, tag: '' };
  const two = [plate('A', 0, 20), plate('B', 30, 50), blk];
  assert.equal(boardInfo(two).device, true, boardInfo(two).why);
  const named = [plate('A', 0, 20), plate('MAIN_FLEX_PCB', 30, 44), blk];
  assert.equal(boardInfo(named).index, 1, 'named as a board');
});
test('orientation: the plate is flat, long side along x, the taller parts above it; with no board the principal extents decide', () => {
  const a = JSON.parse(JSON.stringify(asset0)), M = guessOrient(a), ob = orientBox(a.parts[0].bbox, M), s = size(ob);
  assert.ok(s[1] < s[0] && s[1] < s[2] && s[0] >= s[2], 'plate flat in y, long along x: ' + s.map((v) => v.toFixed(1)));
  const bat = orientBox(a.parts[idx(a, 'BATTERY')].bbox, M); assert.ok((bat.min[1] + bat.max[1]) / 2 > (ob.min[1] + ob.max[1]) / 2, 'the battery is above the plate');
  // a device: a long block with a thin side and a short tall bump, no plate at all
  const dev = { kind: 'assembly', name: 'd', parts: [{ i: 0, name: 'BODY-1', bbox: { min: [0, 0, 0], max: [8, 40, 20] }, vol: 6400, tag: '' }, { i: 1, name: 'BODY-2', bbox: { min: [0, 40, 5], max: [8, 46, 15] }, vol: 480, tag: '' }] };
  assert.equal(boardInfo(dev.parts).index, -1);
  const m2 = guessOrient(dev), e = size(orientBox({ min: [0, 0, 0], max: [8, 46, 20] }, m2));
  assert.ok(e[0] >= e[2] && e[2] >= e[1], 'longest along x, thinnest along y: ' + e);
});
test('tags: every part that is not the old case is wrapped, the old case is found, named pins and the switch stick out, nothing is dropped for being small', () => {
  const a = fresh(), g = a.guess;
  assert.equal(g.device, false); assert.equal(g.cases, 5); assert.equal(g.components, a.parts.length - 1 - 5);
  assert.equal(a.parts[0].tag, 'board');
  for (const n of ['OLD_CASING', 'OLD_CASING_B', 'OLD_CASE_CLAMP', 'CASE', 'CASE_BOSS']) assert.equal(a.parts[idx(a, n)].tag, 'case', n);
  assert.ok(a.parts.filter((p) => p.tag === 'component').length === a.parts.length - 6, 'all the rest are wrapped');
  for (const n of ['PIN', 'PIN1', 'PIN2', 'PIN3', 'SWITCH']) assert.equal(roleOf(a.parts[idx(a, n)]), 'sticks', n);
  for (const n of ['BATTERY', 'MAGNET1', 'M3_NUT', 'M3_ALLEN_BOLT']) assert.equal(roleOf(a.parts[idx(a, n)]), 'inside', n);
  assert.ok(findCase(asset0.parts, 0).length === 5);
});
test('families: pins, magnets, small parts group; one role per family in one op; the board and locked parts keep theirs; the summary says it in one line', () => {
  const a = fresh(), fams = familiesOf(a), by = (l) => fams.find((f) => f.label === l);
  assert.equal(by('pin').count, 4); assert.equal(by('magnet').count, 2); assert.ok(by('small part').count >= 30);
  assert.equal(by('board').count, 1); assert.equal(by('pin').role, 'sticks'); assert.equal(by('magnet').role, 'inside');
  const sum = summaryOf(a); assert.match(sum, /^\d+ solids: board, battery/); assert.match(sum, /4 pins/); assert.match(sum, /2 magnets/); assert.match(sum, /old case 5/);
  { const big = [...fams].sort((x, y) => y.count - x.count)[0]; assert.match(sum, new RegExp(`\\b${big.count} ${big.label}s?\\b`), 'the summary names the biggest family by count (round 14 Q9.1): ' + sum); }
  let P = projectOf(a);
  P = applyOps(P, [{ op: 'set_part_role', family: 'pin', role: 'out' }], { actor: 'user' }).project;
  assert.deepEqual(P.assets.asm1.parts.filter((p) => /^PIN/.test(p.name)).map((p) => [p.tag, p.role]), [['', 'out'], ['', 'out'], ['', 'out'], ['', 'out']]);
  assert.match(summaryOf(P.assets.asm1), /4 left out/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_role', part: 0, role: 'out' }], { actor: 'user' }), /the board/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_role', family: 'nonsense', role: 'inside' }]), /no family/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_role', family: 'magnet', role: 'huge' }]), /role must be one of/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_role', part: [], role: 'out' }], { actor: 'user' }), (e) => !(e instanceof TypeError) && /part is an empty list/.test(e.message), 'an empty part list is a plain validation error, not a TypeError');
  P.assets.asm1.parts[idx(P.assets.asm1, 'MAGNET1')].locked = true;
  const r = applyOps(P, [{ op: 'set_part_role', family: 'magnet', role: 'sticks' }]);
  assert.equal(r.project.assets.asm1.parts[idx(r.project.assets.asm1, 'MAGNET1')].role, 'inside', 'a locked part is left as it was'); assert.equal(roleOf(r.project.assets.asm1.parts[idx(r.project.assets.asm1, 'MAGNET2')]), 'sticks');
  assert.throws(() => applyOps(r.project, [{ op: 'set_part_role', part: 'MAGNET1', role: 'out' }]), /locked/);
});
test('prompt: "slimmer organic body" reads, with no key, as an organic style at the compact level; the words before it do not take it for a tower', () => {
  const P = projectOf(fresh()), lp = localPlan('slimmer organic body', P);
  assert.equal(lp.understood, true); const op = lp.ops.find((o) => o.op === 'design_enclosure');
  assert.equal(op.style, 'organic'); assert.equal(op.compact, 1);
  for (const w of ['organic', 'smooth', 'flowing', 'rounded', 'blobby']) assert.equal(localPlan('make it ' + w, P).ops[0].style, 'organic', w);
  for (const w of ['slimmer', 'slim', 'thin', 'smaller', 'tight']) assert.ok(localPlan('make it ' + w, P).ops[0].compact >= 1, w);
  assert.equal(localPlan('honeycomb pattern', P).ops[0].style, 'cell');
});
test('assistant: projectForAI exposes the families, roles, counts and the envelopes of what is kept and of the old case', () => {
  const ai = projectForAI(projectOf(fresh())).assets.asm1;
  assert.equal(ai.device, false); assert.equal(ai.board.startsWith('OPEN_CASCADE'), true);
  assert.equal(ai.old_case_parts, 5); assert.equal(ai.left_out, 0); assert.ok(ai.wrapped > 40 && ai.sticks_out === 5);
  assert.equal(ai.families.find((f) => f.label === 'pin').role, 'sticks'); assert.ok(ai.families.every((f) => f.key && f.count > 0));
  assert.equal(ai.kept_envelope_mm.length, 3); assert.equal(ai.old_case_mm.length, 3); assert.ok(ai.kept_envelope_mm.reduce((x, y) => x * y) < ai.old_case_mm.reduce((x, y) => x * y), 'the old case is bigger than what is kept');
  assert.match(ai.summary, /solids: board/);
});

/** Every kept solid against the built shell and cap: an exact interference, independent of the scorecard's own path. */
async function outsideParts(P, buildId, sess) {
  const a = P.assets.asm1, comp = await R.importSTEP(new Blob([bytes])), rec = sess.builds.get(buildId);
  const shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap'), bad = [];
  const bnd = comp.solids.map((s) => ({ s, b: k.bounds(s) }));
  a.parts.forEach((p, i) => {
    if (p.deleted || !['board', 'component'].includes(p.tag)) return;
    let best = null, bd = Infinity; const c0 = [0, 1, 2].map((q) => (p.bbox.min[q] + p.bbox.max[q]) / 2), s0 = size(p.bbox);
    for (const { s, b } of bnd) { const d = [0, 1, 2].reduce((t, q) => t + Math.abs((b.min[q] + b.max[q]) / 2 - c0[q]) + Math.abs(b.max[q] - b.min[q] - s0[q]), 0); if (d < bd) { bd = d; best = s; } }
    const sol = orientShape(best, a), vol = (o) => { try { const x = sol.intersect(o); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };
    if (vol(shell) + (cap ? vol(cap) : 0) > 0.01) bad.push(p.name);
  });
  return bad;
}
const rowOf = (c, re) => c.checks.find((x) => re.test(x.label));

for (const [name, opts] of [['normal fit, straight body', {}], ['tight fit', { fit: 'tight' }], ['organic body', { style: 'organic' }], ['tight organic body', { style: 'organic', fit: 'tight' }]]) {
  test(`wrap everything: ${name} contains every kept part (independent exact test), the scorecard says so, the pins have openings, and it is smaller than the old case`, async () => {
    const P0 = projectOf(fresh()), r = applyOps(P0, [{ op: 'design_enclosure', asset: 'asm1', ...opts }]), P = r.project, sess = createSession(k);
    const b = await sess.build(P);
    try {
      assert.ok(Object.values(b.status).every((s) => s.ok), JSON.stringify(b.status));
      const c = sess.check(b.id, { keptExact: true });
      const row = rowOf(c, /^Every kept part is inside/); assert.ok(row && row.pass, row && row.detail);
      assert.match(row.detail, /kept parts checked/);
      assert.deepEqual(await outsideParts(P, b.id, sess), [], 'no kept solid meets the wall');
      const open = rowOf(c, /has an opening through the wall/); assert.ok(open && open.pass, open && open.detail);
      assert.match(open.detail, /PIN/); assert.match(open.detail, /SWITCH/);
      assert.ok(c.passed, c.checks.filter((x) => !x.pass).map((x) => x.label + ': ' + x.detail).join('; '));
      const env = c.metrics.envelope_mm, old = wrapInfo(P.assets.asm1).old_case_mm;
      assert.ok(env[0] * env[1] * env[2] < 0.8 * old[0] * old[1] * old[2], `${env} against the old case ${old}`);
      const ws = wrapSentence(P, env); assert.match(ws, /^Wrapped \d+ parts, 4 pin tips stick out; the switch reachable through an opening, [\d.]+ mm below the surface \(the board slides in behind the wall\); [\d.]+ x [\d.]+ x [\d.]+ mm against the old case/);
      if (opts.style === 'organic') assert.equal(P.features.find((f) => f.type === 'enclosure').spec.stations.organic.length >= 11, true);
    } finally { sess.dispose(b.id); }
  });
}
// round 14 Q9.2/3: an opening is a CHANNEL from the part's tip straight out through every bit of body material, however deep the body is there
const tipProbe = (c, far) => { const a = 'xyz'.indexOf(c.opening[1]), hi = c.opening[0] === '+', m = [0, 1, 2].map((q) => (c.box[2 * q] + c.box[2 * q + 1]) / 2), b = [m[0] - 0.1, m[0] + 0.1, m[1] - 0.1, m[1] + 0.1, m[2] - 0.1, m[2] + 0.1]; const tip = c.box[2 * a + (hi ? 1 : 0)]; b[2 * a] = hi ? tip : far.min[a] - 5; b[2 * a + 1] = hi ? far.max[a] + 5 : tip; return b; };
for (const [name, opts] of [['tight', { fit: 'tight' }], ['organic', { style: 'organic', fit: 'tight' }]]) {
  test(`openings (${name}): every Sticks-out tip reaches the outside even where the body is deeper than the planned cut; the row probes to the outside; Sticks-out parts get exact interference`, async () => {
    const P = applyOps(projectOf(fresh()), [{ op: 'design_enclosure', asset: 'asm1', ...opts }]).project, sess = createSession(k);
    // the planned cut-outs stop 0.5 mm INSIDE the body (as when a deeper part, a kept region or the organic body reaches past the old plan): the channel must still exit
    const b0 = await sess.build(P), far0 = (() => { const r = sess.builds.get(b0.id), bs = [...r.bodies.values()].map((x) => k.bounds(x)); return { min: [0, 1, 2].map((q) => Math.min(...bs.map((x) => x.min[q]))), max: [0, 1, 2].map((q) => Math.max(...bs.map((x) => x.max[q]))) }; })(); sess.dispose(b0.id);
    const Q = JSON.parse(JSON.stringify(P));
    for (const cu of Q.pcb.cutouts.filter((x) => /^port:/.test(x.name))) { const c = Q.pcb.components.find((x) => 'port: ' + x.name === cu.name), a = 'xyz'.indexOf(c.opening[1]); if (c.opening[0] === '+') cu.box[2 * a + 1] = far0.max[a] - 0.5; else cu.box[2 * a] = far0.min[a] + 0.5; }
    const b = await sess.build(Q);
    try {
      const rec = sess.builds.get(b.id), shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap');
      const vol = (s, bx) => { try { const x = s.intersect(k.box(...bx)); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };
      const sticks = Q.pcb.components.filter((c) => c.stick && c.opening); assert.ok(sticks.length >= 5, 'the pins and the switch have openings');
      for (const c of sticks) { const pb = tipProbe(c, far0), v = vol(shell, pb) + (cap ? vol(cap, pb) : 0); assert.ok(v < 1e-6, `${c.name} ${c.opening}: a ray from its tip to the outside meets ${v} mm3 of body`); }
      const c = sess.check(b.id, {});
      const open = rowOf(c, /has an opening through the wall/); assert.ok(open && open.pass, open && open.detail);
      const kept = rowOf(c, /^Every kept part is inside/); assert.ok(kept && kept.pass, kept && kept.detail);
      assert.ok(+(/(\d+) exact/.exec(kept.detail) || [])[1] >= sticks.length, 'every Sticks-out part is checked by exact B-rep interference: ' + kept.detail);
      // the row measures that the channel EXITS: material placed on a pin's axis beyond the old 12 mm probe (a deeper body) fails it honestly
      const pin = sticks.find((x) => /^PIN/.test(x.name)), a = 'xyz'.indexOf(pin.opening[1]), hi = pin.opening[0] === '+', tip = pin.box[2 * a + (hi ? 1 : 0)];
      const lump = pin.box.slice(); lump[2 * a] = hi ? tip + 14 : tip - 18; lump[2 * a + 1] = hi ? tip + 18 : tip - 14;
      rec.bodies.set('Shell', shell.fuse(k.box(...lump))); // the rows read the case as it is finally built
      const c2 = sess.check(b.id, { noKept: true }), shut = rowOf(c2, /has an opening through the wall/);
      assert.equal(shut.pass, false, 'a body in front of the tip, past 12 mm, is caught'); assert.match(shut.detail, new RegExp(`closed: .*${pin.name} \\(${pin.opening.replace('+', '\\+')}, [\\d.]+ mm³ of body between its tip and the outside\\)`));
    } finally { sess.dispose(b.id); }
  });
}
// round 15 Q9: a Sticks-out part protrudes through its opening; it never stretches the body. The look-alike gets pogo pins pointing down under the
// board, magnets beside them and a slide switch that reaches 7 mm past their tips: the body is sized from the Inside parts, the face on the pins' side
// sits at the tips (flush or proud, never more than 0.5 mm in), the channels exit, and the magnets stay enclosed. An Inside part that holds the face out
// beyond the tips is said in the reply.
test('Sticks-out parts protrude: a long switch beside the pogo pins does not stretch the body, the pin tips are flush, the magnets stay enclosed; an Inside part that holds the face out is said', { timeout: 300000 }, async () => {
  const aB = readAssembly(occt, await syntheticDeviceStep(R, { smalls: 40, deepStick: true }), 'device').asset;
  const fr = () => { const a = JSON.parse(JSON.stringify(aB)); a.orient = guessOrient(a); applyGuess(a, guessTags(a)); return a; };
  const vol = (s, bx) => { if (!s) return 0; try { const x = s.intersect(k.box(...bx)); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };
  const geo = (c) => { const a = 'xyz'.indexOf(c.opening[1]), hi = c.opening[0] === '+'; return { a, hi, tip: c.box[2 * a + (hi ? 1 : 0)] }; };
  for (const opts of [{ fit: 'tight' }, { style: 'organic', fit: 'tight' }]) {
    const res = applyOps(projectOf(fr()), [{ op: 'design_enclosure', asset: 'asm1', ...opts }]), P = res.project, lab = JSON.stringify(opts);
    const pins = P.pcb.components.filter((c) => /^POGO_PIN/.test(c.name)), sw = P.pcb.components.find((c) => c.name === 'SLIDE_SWITCH');
    assert.equal(pins.length, 4); assert.ok(sw && sw.opening && pins.every((c) => c.opening === sw.opening), `${lab}: the long switch and the pins open on the same side: ${sw && sw.opening}`);
    assert.ok(pins.every((c) => !c.tipRecess), `${lab}: no tip is said to be inside the face`);
    const sess = createSession(k), b = await sess.build(P);
    try {
      assert.ok(Object.values(b.status).every((x) => x.ok), JSON.stringify(b.status));
      const rec = sess.builds.get(b.id), shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap'), bs = [shell, cap].filter(Boolean).map((x) => k.bounds(x));
      const far = { min: [0, 1, 2].map((q) => Math.min(...bs.map((x) => x.min[q])) - 5), max: [0, 1, 2].map((q) => Math.max(...bs.map((x) => x.max[q])) + 5) };
      const { a, hi } = geo(pins[0]), sTip = geo(sw).tip;
      for (const pin of pins) {
        const { tip } = geo(pin);
        // the outer face beside the pin: the body material within 2.5 mm of its cross-section, its extreme along the pin's axis
        const nb = pin.box.slice(); for (const q of [0, 1, 2]) if (q !== a) { nb[2 * q] -= 2.5; nb[2 * q + 1] += 2.5; } nb[2 * a] = far.min[a]; nb[2 * a + 1] = far.max[a];
        const x = shell.intersect(k.box(...nb)), fb = k.bounds(x), face = hi ? fb.max[a] : fb.min[a], recess = hi ? face - tip : tip - face;
        assert.ok(recess <= 0.5, `${lab}: ${pin.name} tip ${tip.toFixed(2)} sits ${recess.toFixed(2)} mm inside the outer face (${face.toFixed(2)})`);
        const pb = tipProbe(pin, far); assert.ok(vol(shell, pb) + vol(cap, pb) < 1e-6, `${lab}: the channel from ${pin.name}'s tip exits`);
      }
      // the body did not grow for the long switch: the face on that side is at the pin tips, and the switch sticks out past it
      const pinTip = geo(pins[0]).tip, ext = hi ? Math.max(...bs.map((x) => x.max[a])) : Math.min(...bs.map((x) => x.min[a]));
      assert.ok(hi ? ext <= pinTip + 0.5 : ext >= pinTip - 0.5, `${lab}: the body reaches ${ext.toFixed(2)} on ${sw.opening}, past the pin tips (${pinTip.toFixed(2)}): the long switch stretched it`);
      assert.ok(Math.abs(sTip - ext) > 5, `${lab}: the long switch protrudes (tip ${sTip.toFixed(2)}, face ${ext.toFixed(2)})`);
      // the magnets (Inside, near the pins) stay enclosed: a rod from each one's centre meets body material in all six directions
      const A = P.assets.asm1, mags = A.parts.filter((p) => /MAGNET/.test(p.name)).map((p) => ({ name: p.name, b: orientBox(p.bbox, orientOf(A)) })); assert.equal(mags.length, 4);
      // the switch reaches past the wall it sits in, so in a one-piece body it slides in along a slot from there to the rear: a magnet over that slot is open on that side alone, and the reply says the wall is
      const way = P.pcb.components.filter((q) => q.opening === sw.opening), under = (m, d) => d === sw.opening && way.some((q) => q.box[0] < m.b.max[0] && q.box[4] - 0.5 < m.b.max[2] && q.box[5] + 0.5 > m.b.min[2]);
      assert.ok(res.log.some((l) => /the wall is open from there to the rear for (it|them) to slide in; a two-part case/.test(l)), res.log.join('\n'));
      const way2 = rowOf(sess.check(b.id, { noKept: true }), /^rear insertion path clear/); assert.ok(way2 && way2.pass && pins.every((q) => way2.label.includes(q.name)), `${lab}: ${way2 && way2.detail}`);
      for (const m of mags) {
        const ce = [0, 1, 2].map((q) => (m.b.min[q] + m.b.max[q]) / 2);
        for (const q of [0, 1, 2]) for (const up of [false, true]) {
          const rod = [0, 1, 2].flatMap((t) => (t === q ? (up ? [ce[t], far.max[t]] : [far.min[t], ce[t]]) : [ce[t] - 0.1, ce[t] + 0.1]));
          if (!under(m, `${up ? '+' : '-'}${'xyz'[q]}`)) assert.ok(vol(shell, rod) + vol(cap, rod) > 1e-4, `${lab}: ${m.name} is open toward ${up ? '+' : '-'}${'xyz'[q]}`);
        }
      }
      const c = sess.check(b.id, { keptExact: true });
      for (const re of [/has an opening through the wall/, /^Every kept part is inside/]) { const row = rowOf(c, re); assert.ok(row && row.pass, `${lab}: ${row && row.label}: ${row && row.detail}`); }
      assert.ok(c.passed, `${lab}: ` + c.checks.filter((q) => !q.pass).map((q) => q.label + ': ' + q.detail).join('; '));
      assert.doesNotMatch(wrapSentence(P, c.metrics.envelope_mm), /Inside the outer face/, lab); assert.doesNotMatch(recessText(P), /pogo|slide switch/, lab + ': every tip on that side flush, nothing to say of them under DETAILS');
    } finally { sess.dispose(b.id); }
  }
  // the long switch made Inside: it holds the face out past the pin tips, so the tips sit inside it; the reply says so and the channels still exit
  const Q0 = applyOps(projectOf(fr()), [{ op: 'set_part_role', asset: 'asm1', part: 'SLIDE_SWITCH', role: 'inside' }], { actor: 'user' }).project;
  const r = applyOps(Q0, [{ op: 'design_enclosure', asset: 'asm1', fit: 'tight' }]), Q = r.project, pins = Q.pcb.components.filter((c) => /^POGO_PIN/.test(c.name));
  assert.ok(pins.every((c) => c.tipRecess > 5 && /switch/.test(c.recessBy)), JSON.stringify(pins.map((c) => [c.name, c.tipRecess, c.recessBy])));
  assert.ok(r.log.some((l) => /tips sit [\d.]+ mm inside the outer face, because the slide switch \(inside\) reaches that far; the openings stay open/.test(l)), r.log.join('\n'));
  // the recess sentence moved from the card line to DETAILS (round 16 dry run 0: the card is the one sentence the demo script quotes)
  assert.match(wrapSentence(Q, [1, 1, 1]), /say organic or less tight to change$/);
  assert.match(recessText(Q), /^Inside the outer face: the switch [\d.]+ mm in \(the board slides in behind the wall\); the pogo pin tips [\d.]+ mm in \(the slide switch reaches as far\); the openings stay open\.$/);
  const sess = createSession(k), b = await sess.build(Q);
  try {
    const rec = sess.builds.get(b.id), shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap'), bs = [shell, cap].filter(Boolean).map((x) => k.bounds(x));
    const far = { min: [0, 1, 2].map((q) => Math.min(...bs.map((x) => x.min[q])) - 5), max: [0, 1, 2].map((q) => Math.max(...bs.map((x) => x.max[q])) + 5) };
    for (const pin of pins) { const pb = tipProbe(pin, far); assert.ok(vol(shell, pb) + vol(cap, pb) < 1e-6, `${pin.name}: the channel exits though the face is held out`); }
  } finally { sess.dispose(b.id); }
});
// round 19 Q9: four pogo pin tips behind a wall that two Inside magnets hold out (the magnets reach the tips' plane). The app never says such a tip
// sticks out: the card says how deep and why, the scorecard row "Sticks-out tips flush or proud" fails with the depth and the parts that hold the face
// out, the opening starts at the tip plane, and "Make them flush" (src/flush-tips.js: one set_part_role with the face, then design_enclosure) brings
// the tips to the surface, after which the row passes. Locked magnets are never changed.
test('Sticks-out tips held below the surface by Inside parts: said exactly, a failing scorecard row, the opening starts at the tip, Make them flush fixes it, locks respected', { timeout: 400000 }, async () => {
  const aB = readAssembly(occt, await syntheticDeviceStep(R, { smalls: 40, deepStick: true, magnetsFlush: true }), 'device').asset;
  const fr = () => { const a = JSON.parse(JSON.stringify(aB)); a.orient = guessOrient(a); applyGuess(a, guessTags(a)); return a; };
  const vol = (s, bx) => { if (!s) return 0; try { const x = s.intersect(k.box(...bx)); return x.solids.length ? k.volume(x) : 0; } catch (_) { return 0; } };
  const geo = (c) => { const a = 'xyz'.indexOf(c.opening[1]), hi = c.opening[0] === '+'; return { a, hi, tip: c.box[2 * a + (hi ? 1 : 0)] }; };
  const outerFace = (shell, c, far) => { const { a, hi } = geo(c), nb = c.box.slice(); for (const q of [0, 1, 2]) if (q !== a) { nb[2 * q] -= 2.5; nb[2 * q + 1] += 2.5; } nb[2 * a] = far.min[a]; nb[2 * a + 1] = far.max[a]; const fb = k.bounds(shell.intersect(k.box(...nb))); return hi ? fb.max[a] : fb.min[a]; };
  const farOf = (rec) => { const bs = [...rec.bodies.values()].map((x) => k.bounds(x)); return { min: [0, 1, 2].map((q) => Math.min(...bs.map((x) => x.min[q])) - 5), max: [0, 1, 2].map((q) => Math.max(...bs.map((x) => x.max[q])) + 5) }; };
  for (const opts of [{ fit: 'tight' }, { style: 'organic', fit: 'tight' }]) {
    const lab = JSON.stringify(opts), P = applyOps(projectOf(fr()), [{ op: 'design_enclosure', asset: 'asm1', ...opts }]).project;
    const pins = P.pcb.components.filter((c) => /^POGO_PIN/.test(c.name)); assert.equal(pins.length, 4);
    assert.ok(pins.every((c) => c.tipRecess > 0.5 && c.recessBy === 'the base magnets' && c.recessN === 2), `${lab}: ` + JSON.stringify(pins.map((c) => [c.tipRecess, c.recessBy])));
    const depth = Math.max(...pins.map((c) => c.tipRecess)).toFixed(1);
    // (a) the card: never "stick out" for the pogo pins; the depth and the magnets instead
    const ws = wrapSentence(P, [1, 1, 1]);
    assert.ok(ws.includes(`4 pogo pin tips reachable through openings, ${depth} mm below the surface (the base magnets reach as far)`), `${lab}: ${ws}`);
    assert.doesNotMatch(ws.replace(/;.*$/, ''), /pogo pin tips?[^;]* stick/, `${lab}: the pogo pin tips are never said to stick out: ${ws}`);
    assert.ok(canFlush(P), lab);
    const sess = createSession(k), b = await sess.build(P);
    try {
      const rec = sess.builds.get(b.id), shell = rec.bodies.get('Shell'), cap = rec.bodies.get('Cap'), far = farOf(rec);
      for (const pin of pins) {
        const { a, hi, tip } = geo(pin), face = outerFace(shell, pin, far), r = hi ? face - tip : tip - face;
        assert.ok(Math.abs(r - pin.tipRecess) <= 0.15, `${lab}: ${pin.name} measured ${r.toFixed(2)} mm below the surface, the card says ${pin.tipRecess}`);
        // (c) the opening starts at the tip plane: the pin's full cross-section, from 0.05 mm behind its tip to past the body, meets no material
        const pb = pin.box.slice(); pb[2 * a] = hi ? tip - 0.05 : far.min[a]; pb[2 * a + 1] = hi ? far.max[a] : tip + 0.05;
        assert.ok(vol(shell, pb) + vol(cap, pb) < 1e-6, `${lab}: material between ${pin.name}'s tip and its opening`);
      }
      const c = sess.check(b.id, {});
      const open = rowOf(c, /has an opening through the wall/); assert.ok(open && open.pass, `${lab}: ${open && open.detail}`);
      const row = rowOf(c, /^Sticks-out tips flush or proud$/); assert.ok(row, `${lab}: the row exists: ` + c.checks.map((x) => x.label).join(' | '));
      assert.equal(row.pass, false, `${lab}: ${row.detail}`);
      assert.ok(row.detail.includes(`POGO_PIN1, POGO_PIN2, POGO_PIN3, POGO_PIN4 ${depth} mm below the outer surface on ${pins[0].opening} (the base magnets reach as far)`), `${lab}: ${row.detail}`);
      assert.equal(c.checks.indexOf(row), c.checks.indexOf(open) + 1, 'the row follows the openings row');
    } finally { sess.dispose(b.id); }
    // (b) Make them flush: one set_part_role (the magnets, Sticks out, opening on the pins' side) and design_enclosure, applied as one step
    const fp = flushPlan(P); assert.ok(fp && fp.flush, `${lab}: ${JSON.stringify(fp)}`);
    assert.deepEqual(fp.parts, ['BASE_MAGNET1', 'BASE_MAGNET2']);
    assert.deepEqual(fp.ops.map((o) => o.op), ['set_part_role', 'design_enclosure']);
    assert.equal(fp.ops[0].role, 'sticks'); assert.equal(fp.ops[0].face, pins[0].opening);
    const Q = applyOps(P, fp.ops, { actor: 'user' }).project;
    assert.ok(Q.pcb.components.filter((x) => x.flushTip && x.opening).every((x) => !(x.tipRecess > 0.5)), `${lab}: every contact flush in the plan`);
    assert.doesNotMatch(wrapSentence(Q, [1, 1, 1]), /pogo pin tips reachable/, lab);
    const s2 = createSession(k), b2 = await s2.build(Q);
    try {
      const rec = s2.builds.get(b2.id), shell = rec.bodies.get('Shell'), far = farOf(rec);
      for (const pin of Q.pcb.components.filter((x) => /^POGO_PIN/.test(x.name))) { const { hi, tip } = geo(pin), face = outerFace(shell, pin, far), r = hi ? face - tip : tip - face; assert.ok(r <= 0.5, `${lab}: ${pin.name} ${r.toFixed(2)} mm below the surface after Make them flush`); }
      const c = s2.check(b2.id, {}), row = rowOf(c, /^Sticks-out tips flush or proud$/); assert.ok(row && row.pass, `${lab}: ${row && row.detail}`);
      const kept = rowOf(c, /^Every kept part is inside/); assert.ok(kept && kept.pass, `${lab}: ${kept && kept.detail}`);
    } finally { s2.dispose(b2.id); }
  }
  // locks: a locked magnet is never changed; both locked, no chip and no plan
  const P = applyOps(projectOf(fr()), [{ op: 'design_enclosure', asset: 'asm1', fit: 'tight' }]).project, A = P.assets.asm1, mi = (n) => A.parts.findIndex((p) => p.name === n);
  const L1 = applyOps(P, [{ op: 'set_part_locked', asset: 'asm1', part: mi('BASE_MAGNET1'), locked: true }], { actor: 'user' }).project;
  const f1 = flushPlan(L1); assert.ok(f1 && !f1.parts.includes('BASE_MAGNET1') && f1.ops[0].part.every((i) => i !== mi('BASE_MAGNET1')), JSON.stringify(f1));
  assert.equal(f1.flush, false, 'the locked magnet still holds the face out, and the plan says so'); assert.match(f1.why, /locked/);
  const Q1 = applyOps(L1, f1.ops, { actor: 'user' }).project; assert.equal(Q1.assets.asm1.parts[mi('BASE_MAGNET1')].role, 'inside');
  const L2 = applyOps(L1, [{ op: 'set_part_locked', asset: 'asm1', part: mi('BASE_MAGNET2'), locked: true }], { actor: 'user' }).project;
  assert.equal(canFlush(L2), false); assert.equal(flushPlan(L2), null);
  // the face goes with the role and is checked
  assert.throws(() => applyOps(P, [{ op: 'set_part_role', asset: 'asm1', part: mi('BASE_MAGNET2'), role: 'sticks', face: 'up' }], { actor: 'user' }), /face must be one of/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_role', asset: 'asm1', part: mi('BASE_MAGNET2'), role: 'inside', face: '-y' }], { actor: 'user' }), /face goes with role "sticks"/);
  const back = applyOps(Q1, [{ op: 'set_part_role', asset: 'asm1', part: mi('BASE_MAGNET2'), role: 'inside' }], { actor: 'user' }).project; assert.equal(back.assets.asm1.parts[mi('BASE_MAGNET2')].face, undefined);
});
test('organic is smaller than the straight body for the same fit, and tight is smaller than normal', async () => {
  const env = async (opts) => { const P = applyOps(projectOf(fresh()), [{ op: 'design_enclosure', asset: 'asm1', ...opts }]).project, sess = createSession(k), b = await sess.build(P); try { return sess.check(b.id, { noKept: true }).metrics.envelope_mm; } finally { sess.dispose(b.id); } };
  const [n, t] = [await env({}), await env({ fit: 'tight' })], vol = (e) => e[0] * e[1] * e[2];
  assert.ok(vol(t) < vol(n), `tight ${t} against normal ${n}`);
});
test('openings: a part marked "inside" never gets one, "sticks out" forces one, a locked enclosure refuses; the cap carries the rear ones', () => {
  let P = projectOf(fresh());
  const dirs = (Q) => Object.fromEntries(Q.pcb.components.filter((c) => c.opening).map((c) => [c.name, c.opening]));
  const base = applyOps(P, [{ op: 'design_enclosure', asset: 'asm1' }]).project; assert.ok(dirs(base).SWITCH && dirs(base).PIN, JSON.stringify(dirs(base)));
  assert.ok(base.pcb.cutouts.some((c) => c.name === 'port: PIN' && c.cap), 'the rear opening goes through the cap');
  P = applyOps(P, [{ op: 'set_part_role', part: 'SWITCH', role: 'inside' }], { actor: 'user' }).project;
  assert.equal(dirs(applyOps(P, [{ op: 'design_enclosure', asset: 'asm1' }]).project).SWITCH, undefined, 'inside: no opening');
  P = applyOps(P, [{ op: 'set_part_role', part: 'MAGNET1', role: 'sticks' }], { actor: 'user' }).project;
  assert.ok(dirs(applyOps(P, [{ op: 'design_enclosure', asset: 'asm1' }]).project).MAGNET1, 'sticks out: an opening on the nearest face');
});
test('the scorecard row fails honestly and names the part that is outside', async () => {
  const P0 = applyOps(projectOf(fresh()), [{ op: 'design_enclosure', asset: 'asm1' }]).project, sess = createSession(k), b = await sess.build(P0);
  try {
    // the battery is moved out of the body after the design: the shell is the old one, so the part is outside it
    const P1 = JSON.parse(JSON.stringify(P0)); P1.assets.asm1.parts[idx(P1.assets.asm1, 'BATTERY')].offset = [0, 40, 0];
    sess.builds.get(b.id).project = P1;
    const c = sess.check(b.id, { keptExact: true }), row = rowOf(c, /^Every kept part is inside/);
    assert.equal(row.pass, false); assert.match(row.detail, /BATTERY/); assert.equal(c.passed, false);
  } finally { sess.dispose(b.id); }
});
test('organic stations: every part box is inside the ruled loft between the stations (the construction, not the build)', () => {
  const P = applyOps(projectOf(fresh()), [{ op: 'design_enclosure', asset: 'asm1', style: 'organic' }]).project, o = organicStations(P.pcb, { wall: 1.6, clearance: 0.3 });
  assert.ok(o.stations >= 9 && o.rows.length === o.stations + 3);
  assert.ok(o.envelope_mm[0] > 0 && o.rows.every((r) => r.length === 8));
});
test('device with no plate: wrapped as a device (no board), oriented by its extents, heat put on the biggest part, builds, and every part is inside', async () => {
  const a = JSON.parse(JSON.stringify(asset0)); for (const n of ['OPEN_CASCADE_STEP_TRANSLATOR-1', 'FLEXPART_2', 'THERMAL_TAB']) a.parts[idx(a, n)].deleted = true;
  a.orient = guessOrient(a); const g = guessTags(a); applyGuess(a, g);
  assert.equal(g.device, true); assert.equal(g.board, -1); assert.match(a.guess.why, /plate/); assert.equal(a.parts.filter((p) => p.tag === 'board').length, 0);
  const e = size(orientBox({ min: [0, 1, 2].map((q) => Math.min(...a.parts.filter((p) => !p.deleted && p.tag === 'component').map((p) => orientBox(p.bbox, a.orient).min[q]))), max: [0, 1, 2].map((q) => Math.max(...a.parts.filter((p) => !p.deleted && p.tag === 'component').map((p) => orientBox(p.bbox, a.orient).max[q]))) }, [1, 0, 0, 0, 1, 0, 0, 0, 1]));
  assert.ok(e[0] >= e[2] && e[2] >= e[1] - 1e-6, 'longest along x, thinnest along y: ' + e.map((v) => v.toFixed(1)));
  const P = applyOps(projectOf(a), [{ op: 'design_enclosure', asset: 'asm1' }]).project;
  assert.equal(P.pcb.components.some((c) => c.role === 'board'), false); assert.ok(P.analysis.conditions.heat.length === 1 && P.analysis.conditions.heat[0].target.pcb, 'the heat is on a part, not on a board');
  assert.equal(wrapInfo(P.assets.asm1).device, true);
  const sess = createSession(k), b = await sess.build(P);
  try { const c = sess.check(b.id, { keptExact: true }); const row = rowOf(c, /^Every kept part is inside/); assert.ok(row && row.pass, row && row.detail); assert.ok(c.passed, c.checks.filter((x) => !x.pass).map((x) => x.label + ': ' + x.detail).join('; ')); } finally { sess.dispose(b.id); }
});
test('roles by words: "leave out the magnets", "the pins stick out", "keep the nut inside", "the clamp is part of the old case"; ambiguity says so; with an enclosure the body is redone', () => {
  const P = projectOf(fresh());
  const one = (t) => localPlan(t, P);
  assert.deepEqual(one('leave out the magnets').ops, [{ op: 'set_part_role', asset: 'asm1', family: 'n:magnet', role: 'out' }]);
  assert.equal(one('the pins stick out').ops[0].role, 'sticks'); assert.equal(one('keep the nut inside').ops[0].role, 'inside'); assert.equal(one('m3 nut is part of the old case').ops[0].role, 'case');
  assert.match(one('leave out the m3').say, /fits more than one family/); assert.equal(one('leave out the m3').ops.length, 0);
  const D = applyOps(P, [{ op: 'design_enclosure', asset: 'asm1' }]).project;
  assert.deepEqual(localPlan('ignore the bolt', D).ops.map((o) => o.op), ['set_part_role', 'design_enclosure']);
});
test('a design out of date after a role change: "slimmer body" at the tightest level redesigns, never "Already at the smallest" (round 14 Q9.4)', () => {
  let P = applyOps(projectOf(fresh()), [{ op: 'design_enclosure', asset: 'asm1', compact: 2 }]).project;
  assert.match(localPlan('slimmer body', P).say, /^Already at the smallest/, 'up to date and at the floor: the floor reply');
  P = applyOps(P, [{ op: 'set_part_role', asset: 'asm1', family: 'pin', role: 'inside' }], { actor: 'user' }).project; assert.ok(P.pcb.stale, 'the role change marks the design out of date');
  const lp = localPlan('slimmer body', P);
  assert.deepEqual(lp.ops.map((o) => [o.op, o.compact]), [['design_enclosure', 2]]); assert.doesNotMatch(lp.say, /Already at the smallest/);
  const Q = applyOps(P, lp.ops, { actor: 'user' }).project; assert.equal(Q.pcb.stale, undefined, 'the redesign is up to date');
});
test('size hint: when the body is no smaller than the old case, the family that stretches it is named with the words to go smaller', () => {
  const part = (i, name, mn, mx, tag, vol) => ({ i, name, tris: 12, bbox: { min: mn, max: mx }, tag, vol });
  const a = { kind: 'assembly', name: 'x', orient: [1, 0, 0, 0, 1, 0, 0, 0, 1], parts: [
    part(0, 'PLATE', [0, 0, 0], [30, 1.6, 18], 'board', 864), part(1, 'BATTERY', [0, 2, 2], [28, 9, 16], 'component', 2500), part(2, 'LONG_BOLT', [5, 2, -12], [11, 8, 30], 'component', 900),
    part(3, 'CASING', [-4, -3, -14], [34, 14, 32], 'case', 3000)] };
  a.parts[3].vol = 3000;
  const P = projectOf(a), env = [38, 17, 46];
  assert.match(sizeHint(P, env), /^The long bolt sets the size\. Say "leave out the long bolt" to go about \d+ % smaller/);
  assert.equal(sizeHint(P, [20, 8, 20]), '', 'well inside the old case: nothing to say');
});
test('names in replies: a generic family label takes no article ("part 2 and the switch", round 16 Q9), a named one does', () => {
  assert.equal(the('switch'), 'the switch'); assert.equal(the('part 2'), 'part 2'); assert.equal(the('part 30 mm'), 'part 30 mm'); assert.equal(the('m3 long bolt'), 'the m3 long bolt');
  const part = (i, name, mn, mx, tag) => ({ i, name, tris: 12, bbox: { min: mn, max: mx }, tag });
  const a = { kind: 'assembly', name: 'x', orient: [1, 0, 0, 0, 1, 0, 0, 0, 1], parts: [part(0, 'OPEN_CASCADE_STEP_TRANSLATOR-7', [0, 0, -20], [8, 6, 40], 'component'), part(1, 'BATTERY', [0, 0, 0], [28, 9, 16], 'component'), part(2, 'SWITCH', [10, 0, 0], [14, 4, 6], 'component'), part(3, 'CASING', [-4, -3, -4], [34, 14, 34], 'case')] };
  a.parts[3].vol = 3000;
  const P = emptyProject(); P.assets.asm1 = a; P.pcb = { components: [{ name: 'A', opening: '-x', source: 'asm1', part: 0, stick: true }, { name: 'B', opening: '-y', source: 'asm1', part: 2, stick: true }] };
  assert.ok(familiesOf(a).some((f) => f.label === 'part 60 mm'));
  assert.match(wrapSentence(P, [40, 20, 60]), /^Wrapped 3 parts, part 60 mm and the switch stick out; /);
  // r19 Q9: a part kept Inside that got an opening (it reaches the face) sits behind the wall: reachable, never "sticks out"
  delete P.pcb.components[0].stick;
  assert.match(wrapSentence(P, [40, 20, 60]), /^Wrapped 3 parts, the switch sticks out; part 60 mm reachable through an opening; /);
  assert.match(sizeHint(P, [40, 20, 60]), /^Part 60 mm sets the size\. Say "leave out part 60 mm" to go about \d+ % smaller/);
});
test('performance: a 226-solid look-alike reads, designs, builds and checks in bounded time', { timeout: 300000 }, async () => {
  const big = await syntheticDeviceStep(R, { smalls: 207 });
  let t = Date.now(); const { asset } = readAssembly(occt, big, 'big'); const tRead = Date.now() - t;
  assert.equal(asset.parts.length, 226);
  asset.orient = guessOrient(asset); applyGuess(asset, guessTags(asset));
  assert.equal(boardInfo(asset.parts.map((p) => ({ ...p, bbox: orientBox(p.bbox, asset.orient) }))).device, false);
  const P0 = projectOf(asset);
  t = Date.now(); const r = applyOps(P0, [{ op: 'design_enclosure', asset: 'asm1', style: 'organic', fit: 'tight' }]); const tDesign = Date.now() - t;
  assert.ok(r.project.pcb.components.length <= 40, 'at most 40 keep-outs: ' + r.project.pcb.components.length);
  assert.equal(r.project.pcb.kept.length, asset.parts.length - asset.guess.cases, 'every wrapped solid is listed for the exact check');
  const sess = createSession(k); t = Date.now(); const b = await sess.build(r.project); const tBuild = Date.now() - t;
  try {
    t = Date.now(); const c = sess.check(b.id); const tCheck = Date.now() - t;
    const row = rowOf(c, /^Every kept part is inside/); assert.ok(row.pass, row.detail);
    for (const [n, v] of [['read', tRead], ['design', tDesign], ['build', tBuild], ['check', tCheck]]) assert.ok(v < 60000, `${n} took ${v} ms`);
    console.log(`226-solid look-alike: read ${tRead} ms, design ${tDesign} ms, build ${tBuild} ms, check ${tCheck} ms`);
  } finally { sess.dispose(b.id); }
});
