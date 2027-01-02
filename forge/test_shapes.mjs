// E5 real part shapes (node --test, headless). Every model is made in code here; no third-party or owner-supplied file.
//   - outlines: the shadow outline holds every vertex, has at most 12 points, is convex and counter-clockwise; it is skipped when it buys nothing
//   - a prism that cannot be made falls back to the box with a warning that names the part
//   - binding: one solid per part, never two parts on one solid, on a file with identical solids; unbound parts are listed
//   - all-box plans are what they were before E5, number for number (fixtures/e5-box-plans.json, made from main by tools/e5-box-plans.mjs)
//   - the checks against shapes: on a board with a turned part, the part's box interferes with the real-mode shell and its solid does not, the wall
//     from the solid is the larger one, and the rows say they measured the shape
//   - a smaller envelope: a tall cylinder lying along x near an edge, and a tall turned part, at compact level 1: real is no larger on any axis,
//     lower, and its outer body has less volume
//   - an imported STEP body is B-rep on the OCCT kernel: it takes a fillet (volume down by (4 - pi) r^2 h); STL stays Manifold-only, in plain words
//   - the B-rep survives save and reopen (JSON round trip), and the signature tells two files of the same length apart
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../packages/kernel/src/occt/client.js';
import { skinDistance } from '../packages/kernel/src/occt/checks.js';
import { applyOps, emptyProject, defaultFeature } from '../packages/core/src/model.js';
import { readAssembly, previewCache, storable } from '../packages/core/src/assembly.js';
import { bytesToB64 } from '../packages/kernel/src/kernel.js';
import { hull2, reduceHull, outlineOfVerts, insidePoly, polyArea, offsetPoly, clipRect, bindParts, partKeys, sigOfString, assetSig, realOffer, sectionPoints } from '../packages/core/src/part-shapes.js';
import { generateEnclosure, outlinePrism } from '../packages/core/templates/pcb-enclosure/generate.js';
import { compactPlan } from '../packages/core/templates/pcb-enclosure/compact.js';
import { autoSpec } from '../packages/core/templates/pcb-enclosure/index.js';
import { out as plansNow } from './tools/e5-box-plans.mjs';
import { createToolRegistry, TOOL_SPECS } from './src/tools/registry.js';
import { systemPrompt } from '../packages/core/src/ai.js';

let k, S, client, occt;
before(async () => {
  const oc = await initOC(); R.setOC(oc);
  k = makeOps(R, oc); S = createSession(k); client = createLocalClient(S); occt = await occtimportjs();
});
const mute = async (f) => { const w = process.stdout.write; process.stdout.write = () => true; try { return await f(); } finally { process.stdout.write = w; } };
const stepOf = async (parts) => new Uint8Array(await mute(() => R.exportSTEP(parts).arrayBuffer()));
const ops = (P, o) => applyOps(P, o, { actor: 'user' });
const enc = (P) => P.features.find((f) => f.type === 'enclosure');
/** A project holding the assembly made from these replicad solids, with its preview in memory (as after an import). */
async function projectOf(parts, id = 'a1') {
  const bytes = await stepOf(parts), { asset, preview } = readAssembly(occt, bytes, 'synthetic');
  const P = emptyProject(); P.assets[id] = asset; previewCache.put(id, asset, preview);
  return { P, asset, bytes };
}
async function built(P) {
  const b = await client.build(P), sc = await b.check({}), rec = S.builds.get(b.id);
  return { b, sc, rec, gen: rec.extra.enclosure && rec.extra.enclosure.gen, bad: sc.checks.filter((c) => !c.pass).map((c) => `${c.label}: ${c.detail}`) };
}
const row = (sc, re) => sc.checks.find((c) => re.test(c.label));

// ---------------------------------------------------------------- outlines (pure)
function cylVerts(r, h, n, tilt = [0, 0, 0], at = [0, 0, 0]) { // a cylinder along y, as points, turned by tilt (radians about x then z)
  const out = [];
  for (const y of [0, h]) for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n; out.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  const [ax, , az] = tilt;
  return new Float64Array(out.flatMap(([x, y, z]) => {
    const y1 = y * Math.cos(ax) - z * Math.sin(ax), z1 = y * Math.sin(ax) + z * Math.cos(ax);
    const x2 = x * Math.cos(az) - y1 * Math.sin(az), y2 = x * Math.sin(az) + y1 * Math.cos(az);
    return [x2 + at[0], y2 + at[1], z1 + at[2]];
  }));
}
test('outline: holds every vertex, at most 12 points, convex and counter-clockwise, inside the box; skipped when it buys nothing', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const clouds = [cylVerts(3, 12, 64, [0.5, 0, 0.5]), cylVerts(4, 20, 96, [0, 0, Math.PI / 2], [5, 5.6, -11]), cylVerts(2.5, 8, 40, [0.3, 0, 1.1], [1, 2, 3])];
  for (let c = 0; c < 20; c++) { const v = []; for (let i = 0; i < 300; i++) { const a = rnd() * 2 * Math.PI, rr = 5 * Math.sqrt(rnd()); v.push(rnd() * 10, 3 + rr * Math.cos(a) * (1 + c / 10), rr * Math.sin(a)); } clouds.push(new Float64Array(v)); }
  let made = 0;
  for (const pos of clouds) {
    const { outline, box } = outlineOfVerts(pos);
    assert.ok(box, 'a box always');
    for (let i = 0; i < pos.length; i += 3) for (const [k3, lo, hi] of [[0, 0, 1], [1, 2, 3], [2, 4, 5]]) assert.ok(pos[i + k3] >= box[lo] - 1e-9 && pos[i + k3] <= box[hi] + 1e-9, 'the box holds every vertex');
    if (!outline) continue;
    made++;
    assert.ok(outline.length >= 3 && outline.length <= 12, `${outline.length} points`);
    assert.ok(polyArea(outline) > 0, 'counter-clockwise');
    for (let i = 0; i < outline.length; i++) { const a = outline[i], b = outline[(i + 1) % outline.length], c = outline[(i + 2) % outline.length]; assert.ok((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) >= -1e-6, 'convex'); }
    for (let i = 0; i < pos.length; i += 3) assert.ok(insidePoly(outline, [pos[i + 1], pos[i + 2]], 1e-3), 'holds every vertex (to 0.001 mm, the outline is kept to 3 decimals)');
    for (const [y, z] of outline) assert.ok(y >= box[2] - 1e-9 && y <= box[3] + 1e-9 && z >= box[4] - 1e-9 && z <= box[5] + 1e-9, 'inside the box');
    const hullA = polyArea(hull2([...Array(pos.length / 3).keys()].map((i) => [pos[i * 3 + 1], pos[i * 3 + 2]])));
    assert.ok(polyArea(outline) >= hullA - 1e-6, 'never smaller than the hull');
  }
  assert.ok(made >= 3, `outlines were made (${made})`);
  // a plain box part: the shadow fills its face, no outline
  const bx = []; for (let q = 0; q < 8; q++) bx.push(q & 1 ? 4 : 0, q & 2 ? 3 : 1, q & 4 ? 2 : -2);
  assert.equal(outlineOfVerts(new Float64Array(bx)).outline, null);
  // reduceHull only grows: a 64-gon cut to 12 holds the 64-gon
  const ring = [...Array(64).keys()].map((i) => [Math.cos(i * Math.PI / 32), Math.sin(i * Math.PI / 32)]), red = reduceHull(ring, 12);
  assert.equal(red.length, 12); for (const p of ring) assert.ok(insidePoly(red, p, 1e-9));
  // offset and clip
  const sq = [[0, 0], [1, 0], [1, 1], [0, 1]];
  assert.deepEqual(offsetPoly(sq, 0.5).map((p) => p.map((v) => Math.round(v * 1e9) / 1e9)), [[-0.5, -0.5], [1.5, -0.5], [1.5, 1.5], [-0.5, 1.5]]);
  assert.equal(Math.round(polyArea(clipRect(offsetPoly(sq, 0.5), 0, 1, 0, 1)) * 1e9) / 1e9, 1);
  // section points: the outline clipped to the box, or the box corners
  assert.equal(sectionPoints({ kind: 'box' }, [0, 1, 0, 2, 0, 3]).length, 4);
});

test('keys, signature and the size limit for offering real shapes', () => {
  assert.deepEqual(partKeys([{ name: 'M3_NUT_1' }, { name: 'R1' }, { name: 'M3_NUT_1' }, { name: '' }]), ['M3_NUT_1#0', 'R1#0', 'M3_NUT_1#1', '#0']);
  const a = 'A'.repeat(5000) + 'xyz' + 'B'.repeat(5000), b = 'A'.repeat(5000) + 'xYz' + 'B'.repeat(5000);
  assert.equal(a.length, b.length);
  assert.notEqual(sigOfString(a), sigOfString(b), 'a change in the middle of a file of the same length is a new signature (the old one read only the ends)');
  assert.equal(sigOfString(a), sigOfString(a.slice()));
  assert.equal(assetSig({ stepB64: a }), sigOfString(a));
  assert.equal(realOffer({ kind: 'assembly', stepB64: 'x'.repeat(12e6), parts: [] }).ok, false);
  assert.match(realOffer({ kind: 'assembly', stepB64: 'x', parts: new Array(401).fill({}) }).why, /401 solids/);
  assert.equal(realOffer({ kind: 'assembly', stepB64: 'x', parts: [{}] }).ok, true);
});

// ---------------------------------------------------------------- binding
test('binding: one solid per part on a file with identical solids; parts not matched are listed, never guessed', async () => {
  // pure: two parts nearest the same solid get two different solids
  const bx = (c, s = 1) => ({ min: c.map((v) => v - s), max: c.map((v) => v + s) });
  const r = bindParts([{ bbox: bx([0.05, 0, 0]), vol: 8 }, { bbox: bx([0.1, 0, 0]), vol: 8 }, { bbox: bx([50, 0, 0]), vol: 8 }], [{ box: bx([0, 0, 0]), vol: 8 }, { box: bx([0.4, 0, 0]), vol: 8 }]); // both parts are nearest solid 0
  assert.deepEqual(r.bind, [0, 1, -1]); assert.deepEqual(r.unbound, [2]);
  // a looser box (a curved solid) binds only when the volumes agree within 10 %
  assert.deepEqual(bindParts([{ bbox: bx([0, 0, 0], 1), vol: 8 }], [{ box: bx([0, 0, 0], 1.3), vol: 8.4 }]).bind, [0]);
  assert.deepEqual(bindParts([{ bbox: bx([0, 0, 0], 1), vol: 8 }], [{ box: bx([0, 0, 0], 1.3), vol: 17 }]).bind, [-1]);
  // a real file: four identical nuts, two of them in the same place (a duplicated solid), read by both readers
  const nut = (x, y) => R.makeBaseBox(5.5, 5.5, 2.4).translate(x, y, 1.6);
  const { asset } = await projectOf([{ shape: R.makeBaseBox(40, 24, 1.6), name: 'BOARD' }, { shape: nut(-14, 6), name: 'M3_NUT' }, { shape: nut(14, -6), name: 'M3_NUT' }, { shape: nut(14, -6), name: 'M3_NUT' }, { shape: nut(0, 6), name: 'M3_NUT' }]);
  assert.deepEqual(asset.parts.map((p) => p.key), ['BOARD#0', 'M3_NUT#0', 'M3_NUT#1', 'M3_NUT#2', 'M3_NUT#3']);
  assert.ok(asset.sig && asset.sig === sigOfString(asset.stepB64));
  const comp = await R.importSTEP(new Blob([Uint8Array.from(Buffer.from(asset.stepB64, 'base64'))]));
  const t0 = Date.now(), b = S.bindingOf(asset, comp);
  assert.equal(new Set(b.bind).size, b.bind.length, 'no solid bound twice: ' + b.bind);
  assert.ok(b.bind.every((j) => j >= 0), 'every part bound');
  assert.deepEqual(b.unbound, []);
  for (let i = 0; i < b.bind.length; i++) { const bb = k.bounds(b.solids[b.bind[i]]), pb = asset.parts[i].bbox; for (let q = 0; q < 3; q++) assert.ok(Math.abs(bb.min[q] - pb.min[q]) < 0.01 && Math.abs(bb.max[q] - pb.max[q]) < 0.01); }
  assert.ok(Date.now() - t0 < 5000);
});

// ---------------------------------------------------------------- the box plans did not move
test('all-box plans are what they were before E5, number for number (every synthetic board and the starter, levels 0-2, screws, both styles)', () => {
  const want = JSON.parse(readFileSync(new URL('./fixtures/e5-box-plans.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(plansNow).length, Object.keys(want).length);
  for (const key of Object.keys(want)) assert.deepEqual(plansNow[key], /\|0\|false\|/.test(key) ? { ...want[key], cap: { ...want[key].cap, screwPositions: [] } } : want[key], key); // a normal case asked for without screws has none
});

// ---------------------------------------------------------------- a prism the kernel cannot make
test('a failed outline prism falls back to the box, with a warning that names the part', () => {
  const warned = [];
  const bad = { name: 'BOWTIE', kind: 'box', box: [0, 10, 0, 5, -3, 3], outline: [[0, -3], [5, 3], [5, -3], [0, 3]] }; // crosses itself
  assert.equal(outlinePrism(k, bad, 0.2, 0, 10, (m) => warned.push(m)), null);
  assert.match(warned[0], /BOWTIE: its outline did not make a valid solid, so its box was used/);
  const pcb = { components: [{ name: 'BOARD', kind: 'box', role: 'board', box: [-20, 20, 0, 1.6, -10, 10], clearance: 'normal', insert: 'rear', wall: { extra: 1 } }, { ...bad, box: [-10, 0, 1.6, 6.6, -3, 3], outline: [[1.6, -3], [6.6, 3], [6.6, -3], [1.6, 3]], insert: 'rear', clearance: 'normal', wall: { extra: 1 } }], cutouts: [], supports: [], keep: [] };
  const spec = autoSpec(pcb, { wall: 1.6, clearance: 0.3 }), w = [];
  const g = generateEnclosure(k, pcb, { style: 'monolith', wall: 1.6, clearance: 0.3, yBottom: spec.yBottom, xFront: spec.xFront, stations: spec.stations, cap: spec.cap, texture: spec.texture, fastener: 'M2' }, { warn: (m) => w.push(m) });
  assert.ok(w.some((m) => /BOWTIE: its outline did not make a valid solid/.test(m)), w.join(' | '));
  assert.equal(k.isValid(g.shell), true);
  const kb = k.bounds(g.keepouts.BOWTIE); assert.deepEqual([kb.min[1], kb.max[1]].map((v) => Math.round(v * 1000) / 1000), [1.6, 6.6], 'the keep-out is the box');
});

// ---------------------------------------------------------------- checks against shapes
async function turnedBoard({ loose = false } = {}) {
  const { P } = await projectOf([{ shape: R.makeBaseBox(60, 30, 1.6), name: 'BOARD' }, { shape: R.makeBaseBox(10, 8, 2).translate(-15, 0, 1.6), name: 'CHIP' }, { shape: R.makeCylinder(3, 14, [10, 0, 1.6], [0, 0, 1]), name: 'POST' }]);
  let Q = ops(P, [{ op: 'design_enclosure', asset: 'a1', compact: 1 }]).project;
  Q = ops(Q, [{ op: 'rotate_part', part: 'POST', x: 30, z: 30 }, { op: 'design_enclosure', asset: 'a1' }]).project;
  if (!loose) return Q;
  // the post sits loose, so it keeps a sleeve of its own (a part that is soldered to the board has none), and the sleeve follows its shape: that is where its box and its solid differ
  return ops(Q, [{ op: 'set_pcb_component', component: { ...Q.pcb.components.find((c) => c.name === 'POST'), stiffness: 'compliant' } }, { op: 'design_enclosure', asset: 'a1' }]).project;
}
test('checks against shapes: on a board with a turned part, its box interferes with the real-mode shell and its solid does not; the wall from the solid is no smaller; the rows say shape', async () => {
  const Pb = await turnedBoard({ loose: true }), Pr = ops(Pb, [{ op: 'set_part_shapes', mode: 'real' }]);
  assert.ok(Pr.log.some((l) => /fitted again/.test(l)), Pr.log.join(' | '));
  const P = Pr.project, post = P.pcb.components.find((c) => c.name === 'POST');
  assert.equal(P.pcb.partShapes, 'real');
  assert.ok(post.outline && post.outline.length >= 3 && post.outline.length <= 12, 'the turned part has an outline');
  const x = await built(P);
  assert.equal(x.sc.passed, true, x.bad.join(' | '));
  const inter = row(x.sc, /^no interference: POST$/), wall = row(x.sc, /^wall around POST/);
  assert.equal(inter.measured, 'shape'); assert.equal(wall.measured, 'shape');
  assert.match(inter.detail, /^0 mm³ overlaps material \(measured on the part's shape\)$/);
  assert.match(wall.detail, /measured on the part's shape/);
  const { shell, cap, outer } = x.gen, box = k.box(...post.box);
  const over = (s) => { const q = box.intersect(s); return q.solids.length ? k.volume(q) : 0; };
  assert.ok(over(shell) + over(cap) > 1, `the box of the turned part reaches into the shell (${(over(shell) + over(cap)).toFixed(2)} mm³)`);
  const dSolid = +/min ([\d.]+) mm/.exec(wall.detail)[1], dBox = skinDistance(k, box, outer, post.box);
  assert.ok(dSolid >= dBox - 1e-3, `wall from the solid ${dSolid} >= from the box ${dBox.toFixed(2)}`);
  assert.equal(x.sc.metrics.part_shapes.shape, P.pcb.components.length);
  // the same project in box mode has no measured tags and its rows read as before
  const xb = await built(Pb);
  assert.equal(xb.sc.passed, true, xb.bad.join(' | '));
  assert.equal(row(xb.sc, /^no interference: POST$/).measured, undefined);
  assert.match(row(xb.sc, /^no interference: POST$/).detail, /of the keep-out overlaps material$/);
  x.b.dispose(); xb.b.dispose();
});

// ---------------------------------------------------------------- a smaller envelope
const dims = (sc) => sc.metrics.envelope_mm;
async function compare(P0, label) {
  const Pb = P0, Pr = ops(P0, [{ op: 'set_part_shapes', mode: 'real' }]).project;
  const xb = await built(Pb), xr = await built(Pr);
  assert.equal(xb.sc.passed, true, `${label} box: ${xb.bad.join(' | ')}`);
  assert.equal(xr.sc.passed, true, `${label} real: ${xr.bad.join(' | ')}`);
  const eb = dims(xb.sc), er = dims(xr.sc), vb = k.volume(xb.gen.outer), vr = k.volume(xr.gen.outer);
  for (let q = 0; q < 3; q++) assert.ok(er[q] <= eb[q] + 1e-9, `${label}: real is no larger on axis ${q}: ${er} vs ${eb}`);
  assert.ok(er[1] < eb[1], `${label}: real is lower: ${er[1]} vs ${eb[1]}`);
  assert.ok(vr < vb, `${label}: the outer body is smaller: ${vr.toFixed(0)} vs ${vb.toFixed(0)} mm³`);
  xb.b.dispose(); xr.b.dispose();
  return { eb, er, vb, vr, Pr };
}
test('a smaller envelope at compact level 1: a tall cylinder lying along x near an edge', async () => {
  const { P } = await projectOf([{ shape: R.makeBaseBox(60, 30, 1.6), name: 'BOARD' }, { shape: R.makeBaseBox(10, 8, 2).translate(-15, 0, 1.6), name: 'CHIP' }, { shape: R.makeCylinder(4, 20, [-5, 11, 5.6], [1, 0, 0]), name: 'ROLL' }]);
  const r = await compare(ops(P, [{ op: 'design_enclosure', asset: 'a1', compact: 1 }]).project, 'cylinder along x');
  assert.ok(r.eb[1] - r.er[1] >= 0.15, `about 0.2 mm lower (the note's estimate): ${r.eb[1]} -> ${r.er[1]}`);
  // in the real-mode shell the roll's box corner sits in the corner arc, nearer the skin than the wall allows; its solid keeps the wall
  const x = await built(r.Pr), roll = r.Pr.pcb.components.find((c) => c.name === 'ROLL'), wall = row(x.sc, /^wall around ROLL/);
  const dSolid = +/min ([\d.]+) mm/.exec(wall.detail)[1], dBox = skinDistance(k, k.box(...roll.box), x.gen.outer, roll.box), need = +/>= ([\d.]+) mm/.exec(wall.label)[1];
  assert.equal(wall.measured, 'shape'); assert.ok(wall.pass);
  assert.ok(dBox < need && dSolid > dBox + 0.1, `the box would fail the wall (${dBox.toFixed(2)} < ${need}) where the solid passes (${dSolid})`);
  x.b.dispose();
});
test('a smaller envelope at compact level 1: a tall part turned at an angle (rot 30, 0, 30)', async () => {
  const r = await compare(await turnedBoard(), 'turned post');
  assert.ok(r.eb[1] - r.er[1] >= 0.5, `the turned part's true box, not the box of its turned box: ${r.eb[1]} -> ${r.er[1]}`);
});

// ---------------------------------------------------------------- the op and its fallbacks
test('set_part_shapes: refuses a bad mode, toggles back to boxes, works through the tool registry as the ai actor; no preview mesh means boxes', async () => {
  const { P } = await projectOf([{ shape: R.makeBaseBox(60, 30, 1.6), name: 'BOARD' }, { shape: R.makeCylinder(4, 20, [-5, 11, 5.6], [1, 0, 0]), name: 'ROLL' }], 'a7');
  const P1 = ops(P, [{ op: 'design_enclosure', asset: 'a7', compact: 1 }]).project;
  assert.throws(() => ops(P1, [{ op: 'set_part_shapes', mode: 'mesh' }]), /mode must be "box" or "real"/);
  const P2 = ops(P1, [{ op: 'set_part_shapes', mode: 'real' }]).project, P3 = ops(P2, [{ op: 'set_part_shapes', mode: 'box' }]).project;
  assert.ok(P2.pcb.components.some((c) => c.outline));
  assert.equal(P3.pcb.partShapes, undefined); assert.ok(!P3.pcb.components.some((c) => c.outline));
  assert.deepEqual(enc(P3).spec.stations, enc(P1).spec.stations, 'back to boxes is the box plan again');
  const h = { P: P1 }; h.reg = createToolRegistry({ actor: 'ai', client, getProject: () => h.P, setProject: (n) => { h.P = n; }, now: () => 0 });
  const out = await h.reg.call('apply_ops', { ops: [{ op: 'set_part_shapes', mode: 'real' }] });
  assert.equal(out.ok, true, out.error); assert.equal(h.P.pcb.partShapes, 'real', 'the ai actor can switch it through the registry');
  assert.ok(systemPrompt().includes('"op":"set_part_shapes"'), 'named in the model prompt');
  assert.ok(TOOL_SPECS.find((t) => t.name === 'apply_ops').description.includes('set_part_shapes'), 'named in the apply_ops description');
  previewCache.delete('a7');
  const P4 = ops(P1, [{ op: 'set_part_shapes', mode: 'real' }]).project;
  assert.equal(P4.pcb.partShapes, 'real'); assert.ok(!P4.pcb.components.some((c) => c.outline), 'no mesh in memory: boxes');
  const x = await built(P4);
  assert.equal(x.sc.passed, true, x.bad.join(' | '));
  assert.equal(row(x.sc, /^no interference: ROLL$/).measured, 'shape', 'the checks still run on the solid');
  x.b.dispose();
});

test('save and reopen: the B-rep comes back from the STEP bytes in the project; bytes dropped from storage are said in the rows', async () => {
  const { P } = await projectOf([{ shape: R.makeBaseBox(60, 30, 1.6), name: 'BOARD' }, { shape: R.makeCylinder(4, 20, [-5, 11, 5.6], [1, 0, 0]), name: 'ROLL' }], 'a8');
  const P1 = ops(ops(P, [{ op: 'design_enclosure', asset: 'a8', compact: 1 }]).project, [{ op: 'set_part_shapes', mode: 'real' }]).project;
  const reopened = JSON.parse(JSON.stringify(P1));
  const S2 = createSession(k), c2 = createLocalClient(S2); // a fresh worker: nothing cached
  const b = await c2.build(reopened), sc = await b.check({});
  assert.equal(sc.passed, true, sc.checks.filter((c) => !c.pass).map((c) => c.detail).join(' | '));
  assert.equal(sc.checks.find((c) => c.label === 'no interference: ROLL').measured, 'shape');
  const lim = JSON.stringify({ ...P1, assets: { a8: { ...P1.assets.a8, stepB64: '', stepDropped: true } } }).length + 100;
  const dropped = JSON.parse(storable(P1, lim)); // a limit under the project with its bytes: the bytes are dropped as they are for a large file
  assert.equal(dropped.assets.a8.stepDropped, true);
  const b2 = await c2.build(dropped), sc2 = await b2.check({});
  const r2 = sc2.checks.find((c) => c.label === 'no interference: ROLL');
  assert.equal(r2.measured, 'outline'); assert.match(r2.detail, /not in this saved project: import it again/);
  b.dispose(); b2.dispose();
});

// ---------------------------------------------------------------- imported bodies
test('an imported STEP body is B-rep on the OCCT kernel: a fillet on its vertical edges removes (4 - pi) r^2 h; STL stays Manifold-only', async () => {
  const bytes = await stepOf([{ shape: R.makeBaseBox(20, 20, 10), name: 'BLOCK' }]);
  const P = emptyProject(); P.settings.kernel = 'occt';
  P.assets.m1 = { name: 'block', tris: 12, bbox: { min: [-10, -10, 0], max: [10, 10, 10] }, solids: 1, stepB64: bytesToB64(bytes) };
  P.features.push(defaultFeature('import', { asset: 'm1', name: 'block', body: 'A', op: 'add' }));
  const r0 = await client.build(P); assert.ok(Math.abs(r0.bodies[0].volume - 4000) < 0.01, 'the body is the solid: ' + r0.bodies[0].volume);
  for (const r of [1, 2.5]) {
    const Q = JSON.parse(JSON.stringify(P)); Q.features.push(defaultFeature('fillet', { body: 'A', radius: String(r), edges: 'vertical' }));
    const b = await client.build(Q), st = Object.values(b.status);
    assert.ok(st.every((s) => s.ok), JSON.stringify(b.status));
    const want = 4000 - (4 - Math.PI) * r * r * 10;
    assert.ok(Math.abs(b.bodies[0].volume - want) / (4000 - want) < 0.005, `r ${r}: ${b.bodies[0].volume} vs ${want}`);
    assert.equal(b.bodies[0].valid, true);
    b.dispose();
  }
  const Q = JSON.parse(JSON.stringify(P)); Q.features[0].scale = '2';
  const b2 = await client.build(Q); assert.ok(Math.abs(b2.bodies[0].volume - 32000) < 0.1, 'scale applies'); b2.dispose();
  const M = emptyProject(); M.settings.kernel = 'occt'; M.assets.s1 = { name: 'mesh', tris: 1, pos: '', idx: '', bbox: { min: [0, 0, 0], max: [1, 1, 1] } };
  M.features.push(defaultFeature('import', { asset: 's1', name: 'mesh', body: 'A', op: 'add' }));
  const b3 = await client.build(M), err = Object.values(b3.status).find((s) => !s.ok);
  assert.match(err.error, /is a mesh \(STL or OBJ\), which exact curves cannot use/);
  r0.dispose(); b3.dispose();
});
