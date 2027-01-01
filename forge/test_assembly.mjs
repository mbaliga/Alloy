// Imported PCB assemblies (headless): a synthetic multi-solid STEP is built here with replicad/OCCT, read with occt-import-js
// the way Import > PCB assembly reads it, and checked for: the part count, the merged preview buffer and its per-part ranges,
// the in-memory cache (rebuilt from the STEP bytes, "missing" when they were dropped), the tag -> tint mapping against the
// STYLE.md tokens in index.src.html, orientation (bounding boxes, keep-outs, the preview transform and the B-rep kernel's turned
// solid all agree), "tag all like this" grouping, and that the project JSON stays small (no meshes in it).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { orientShape } from '../packages/kernel/src/occt/session.js';
import { emptyProject } from '../packages/core/src/model.js';
import { readAssembly, previewCache, ensurePreview, storable, tintFor, TAG_TINT, turn, mul3, apply3, orientBox, axisAngle, IDENTITY, baseName, groupsOf, boxOf } from '../packages/core/src/assembly.js';
import { setTag, setTagMany, setOrient, pcbFromTags, TAGS } from '../packages/core/src/pcb-tags.js';
import { syntheticAssemblyStep, syntheticWithCaseStep } from './tools/synth-assembly.mjs';
import { withTokens } from '../packages/core/src/tokens.js';

let k, occt, bytes, read;
before(async () => {
  const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc);
  occt = await occtimportjs();
  bytes = await syntheticAssemblyStep(R);
  read = readAssembly(occt, bytes, 'synthetic');
});
const near = (a, b, tol = 1e-3) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const projectWith = (asset, id = 'asm1') => { const P = emptyProject(); P.assets[id] = asset; return P; };

test('import: one part per solid, names kept, one merged preview buffer with per-part ranges', () => {
  const { asset, preview } = read;
  assert.equal(asset.kind, 'assembly');
  assert.equal(asset.parts.length, 4);
  assert.deepEqual(asset.parts.map((p) => p.name), ['BOARD', 'M3_NUT_1', 'M3_NUT_2', 'USB_C_RECEPTACLE_WITH_A_VERY_LONG_MANUFACTURER_PART_NAME']);
  assert.ok(near(asset.parts[0].bbox.min, [-20, -12, 0]) && near(asset.parts[0].bbox.max, [20, 12, 1.6]), JSON.stringify(asset.parts[0].bbox));
  assert.equal(preview.parts.length, 4);
  assert.equal(preview.idx.length, preview.tris * 3);
  assert.equal(preview.pos.length, preview.verts * 3);
  assert.equal(asset.tris, preview.tris);
  let t = 0, v = 0;
  preview.parts.forEach((p, i) => {
    assert.equal(p.t0, t); assert.equal(p.v0, v); assert.equal(p.tn, asset.parts[i].tris); assert.ok(p.tn >= 12, 'a box is at least 12 triangles');
    for (let q = p.t0 * 3; q < (p.t0 + p.tn) * 3; q++) assert.ok(preview.idx[q] >= p.v0 && preview.idx[q] < p.v0 + p.vn, 'a part indexes only its own vertices');
    assert.deepEqual(p.box, asset.parts[i].bbox);
    t += p.tn; v += p.vn;
  });
  assert.equal(t, preview.tris);
});

test('cache: keyed by asset id, rebuilt from stepB64 when a saved project opens, "missing" without the STEP bytes', async () => {
  previewCache.clear();
  const saved = JSON.parse(JSON.stringify(read.asset)); // what a saved project holds
  assert.equal(previewCache.get('asm1', saved), null);
  let loads = 0;
  const r = await ensurePreview('asm1', saved, async () => { loads++; return occt; });
  assert.equal(r.state, 'ready'); assert.equal(loads, 1);
  assert.equal(r.preview.tris, read.preview.tris);
  assert.equal(previewCache.get('asm1', saved), r.preview, 'cached');
  const again = await ensurePreview('asm1', saved, async () => { loads++; return occt; });
  assert.equal(again.preview, r.preview); assert.equal(loads, 1, 'no second read');
  // different bytes under the same id are not served the old preview
  assert.equal(previewCache.get('asm1', { ...saved, stepB64: saved.stepB64.slice(0, -8) + 'AAAAAAAA' }), null);
  // STEP dropped for size, nothing cached: the UI shows "re-import to preview"
  previewCache.clear();
  const miss = await ensurePreview('asm1', { ...saved, stepB64: '', stepDropped: true }, async () => { throw new Error('must not load'); });
  assert.equal(miss.state, 'missing');
  const bad = await ensurePreview('asm2', { ...saved, stepB64: Buffer.from('not a step file').toString('base64') }, async () => occt);
  assert.equal(bad.state, 'error');
});

test('project JSON stays small: names, boxes, tags and the STEP bytes, never the meshes', () => {
  const P = projectWith(read.asset);
  const j = JSON.stringify(P);
  const meshBytes = read.preview.pos.byteLength + read.preview.idx.byteLength;
  assert.ok(j.length < read.asset.stepB64.length + 4000, `project ${j.length} B, STEP ${read.asset.stepB64.length} B`);
  assert.ok(!/"pos"|"idx"|"preview"/.test(j), 'no mesh arrays in the project');
  assert.ok(meshBytes > 0);
  // over the storage limit: the STEP bytes go first, tags and orientation stay
  const Q = setOrient(setTag(P, 'asm1', 0, 'board'), 'asm1', 'x', -1);
  const s = JSON.parse(storable(Q, 2000));
  assert.equal(s.assets.asm1.stepB64, ''); assert.equal(s.assets.asm1.stepDropped, true);
  assert.equal(s.assets.asm1.parts[0].tag, 'board'); assert.deepEqual(s.assets.asm1.orient, Q.assets.asm1.orient);
  assert.equal(storable(Q), JSON.stringify(Q), 'under the limit it is the project itself');
  assert.deepEqual(JSON.parse(storable(Q, 100)).assets, {}, 'still too big: no assets, as before');
});

test('tags: one tint per tag in both themes, from the STYLE.md tokens; untagged is neutral; the select has a placeholder', () => {
  const html = withTokens(fs.readFileSync('index.src.html', 'utf8')); // the theme comes from packages/tokens
  const root = html.match(/:root\{([^}]*)\}/)[1], light = html.match(/body\.light\{([^}]*)\}/)[1];
  const tok = (block, name) => block.match(new RegExp(`--${name}:(#[0-9a-f]{6})`, 'i'))[1].toLowerCase();
  const want = { board: 'c-all', component: 'c-xf', keepout: 'c-cut', keep: 'c-ref', case: 'c-case', '': 'dim', hover: 'acc' };
  for (const [tag, name] of Object.entries(want)) {
    assert.equal(tintFor(tag, 'dark'), tok(root, name), `dark ${tag || 'untagged'}`);
    assert.equal(tintFor(tag, 'light'), tok(light, name), `light ${tag || 'untagged'}`);
  }
  for (const [tag] of TAGS) assert.ok(TAG_TINT.dark[tag], 'every tag has a tint');
  assert.equal(new Set(TAGS.map(([t]) => tintFor(t))).size, TAGS.length, 'distinct per tag');
  assert.equal(tintFor('nonsense'), tintFor(''), 'unknown tags read as untagged');
  assert.equal(TAGS[0][0], ''); assert.equal(TAGS[0][1], 'Tag…');
});

test('orientation: 90° turns are exact, compose and undo; the axis-angle form matches the matrix', () => {
  for (const a of ['x', 'y', 'z']) {
    let m = IDENTITY; for (let i = 0; i < 4; i++) m = turn(m, a);
    assert.deepEqual(m, IDENTITY, `four turns about ${a}`);
    assert.deepEqual(turn(turn(IDENTITY, a), a, -1), IDENTITY);
  }
  assert.deepEqual(apply3(turn(IDENTITY, 'x', -1), [0, 0, 1]), [0, 1, 0], 'z-up file -> y-up frame with one turn back about x');
  // all 24 orientations reachable by turns; axis-angle (Rodrigues) reproduces each matrix
  const seen = new Map(); const q = [IDENTITY];
  while (q.length) { const m = q.pop(); const key = m.join(); if (seen.has(key)) continue; seen.set(key, m); for (const a of ['x', 'y', 'z']) q.push(turn(m, a)); }
  assert.equal(seen.size, 24);
  for (const m of seen.values()) {
    const { angle, axis: [x, y, z] } = axisAngle(m), t = (angle * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), C = 1 - c;
    const r = [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
    assert.ok(near(r, m, 1e-9), `${m} vs ${r.map((v) => v.toFixed(3))}`);
  }
  assert.deepEqual(mul3(IDENTITY, turn(IDENTITY, 'y')), turn(IDENTITY, 'y'));
});

test('orientation: preview vertices, bounding boxes, keep-outs and the B-rep solid move the same way', () => {
  const P0 = projectWith(read.asset);
  let P = setTag(P0, 'asm1', 0, 'board'); P = setTag(P, 'asm1', 3, 'component'); P = setTag(P, 'asm1', 1, 'keep');
  P = setOrient(P, 'asm1', 'x', -1); P = setOrient(P, 'asm1', 'y'); // z up -> y up, then a quarter turn about y
  const M = P.assets.asm1.orient;
  assert.notDeepEqual(M, IDENTITY);
  const pv = read.preview;
  const g = pcbFromTags(P, 'asm1', { addFeature: false });
  for (const [i, kind] of [[0, 'board'], [3, 'component']]) {
    // 1) the preview: the vertices of the part turned by M (what the view's group matrix does)
    const p = pv.parts[i], turned = new Float32Array(p.vn * 3);
    for (let v = 0; v < p.vn; v++) turned.set(apply3(M, [...pv.pos.subarray((p.v0 + v) * 3, (p.v0 + v) * 3 + 3)]), v * 3);
    const vb = boxOf(turned);
    // 2) the bounding box route
    const ob = orientBox(read.asset.parts[i].bbox, M);
    assert.ok(near(vb.min, ob.min) && near(vb.max, ob.max), `${kind}: preview ${JSON.stringify(vb)} vs box ${JSON.stringify(ob)}`);
    // 3) the keep-out written into pcb.components (x0,x1,y0,y1,z0,z1)
    const c = g.project.pcb.components.find((x) => x.role === kind);
    assert.ok(c, kind + ' keep-out');
    assert.ok(near(c.box, [ob.min[0], ob.max[0], ob.min[1], ob.max[1], ob.min[2], ob.max[2]]), `${kind}: keep-out ${c.box} vs ${JSON.stringify(ob)}`);
  }
  // the board is now y-up: thin in y
  const b = g.project.pcb.components.find((x) => x.role === 'board').box;
  assert.ok(Math.abs(b[3] - b[2] - 1.6) < 1e-3, 'board thickness along y after orienting: ' + b);
  // 4) "keep original": boxes in the oriented frame, the part's own box kept in the file frame for the kernel to find the solid
  const keep = g.project.pcb.keep[0];
  assert.deepEqual(keep.part.bbox, read.asset.parts[1].bbox);
  const okb = orientBox(read.asset.parts[1].bbox, M);
  assert.ok(near(keep.boxes[0], [okb.min[0], okb.max[0], okb.min[1], okb.max[1], okb.min[2], okb.max[2]]));
});

test('orientation: the B-rep kernel turns a kept solid exactly like the keep-out boxes', async () => {
  const comp = await R.importSTEP(new Blob([bytes]));
  const sol = comp.solids || [comp];
  assert.equal(sol.length, 4);
  const asset = setOrient(setOrient(projectWith(read.asset), 'asm1', 'x', -1), 'asm1', 'z').assets.asm1;
  for (const s of sol) {
    const raw = k.bounds(s), want = orientBox(raw, asset.orient), got = k.bounds(orientShape(s, asset));
    assert.ok(near(got.min, want.min, 1e-4) && near(got.max, want.max, 1e-4), `${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
  }
  assert.equal(orientShape(sol[0], read.asset), sol[0], 'no orientation: the solid is used as it is');
});

test('tag all like this: instance suffixes group, distinct names do not', () => {
  assert.equal(baseName('M3_NUT_1'), 'M3_NUT'); assert.equal(baseName('M3_NUT:2'), 'M3_NUT'); assert.equal(baseName('M3_NUT (3)'), 'M3_NUT');
  assert.equal(baseName('R12'), 'R12'); assert.equal(baseName('C 7'), 'C'); assert.equal(baseName('BOARD'), 'BOARD');
  const g = groupsOf(read.asset.parts);
  assert.deepEqual(g.get('M3_NUT'), [1, 2]); assert.deepEqual(g.get('BOARD'), [0]);
  const P = setTagMany(projectWith(read.asset), 'asm1', g.get('M3_NUT'), 'keepout');
  assert.deepEqual(P.assets.asm1.parts.map((p) => p.tag), ['', 'keepout', 'keepout', '']);
  assert.throws(() => setTagMany(P, 'asm1', [9], 'board'), /no such part/);
  assert.equal(pcbFromTags(P, 'asm1', { addFeature: false }).components, 2);
});

// ---------------------------------------------------------------- design an enclosure around the assembly
import { createSession } from '../packages/kernel/src/occt/session.js';
import { applyOps, projectForAI, usesOcct } from '../packages/core/src/model.js';
import { designEnclosure, guessOrient, guessTags, findBoard } from '../packages/core/src/assembly-design.js';

test('design: the board is found, the file is turned y-up, parts over the board become components, tiny parts are left out', () => {
  const a = read.asset;
  assert.equal(findBoard(a.parts), 0);
  const M = guessOrient(a);
  const ob = orientBox(a.parts[0].bbox, M);
  assert.ok(ob.max[1] - ob.min[1] < 2 && ob.max[0] - ob.min[0] >= ob.max[2] - ob.min[2], 'board flat in y, long along x');
  assert.ok(apply3(M, [0, 0, 1])[1] === 1 || apply3(M, [0, 0, 1])[1] === -1);
  const comps = a.parts.slice(1).map((p) => { const b = orientBox(p.bbox, M); return (b.min[1] + b.max[1]) / 2; });
  assert.ok(comps.every((y) => y > (ob.min[1] + ob.max[1]) / 2), 'the parts stand above the board');
  const withMat = { ...a, orient: M }, g = guessTags(withMat);
  assert.equal(g.tags[0], 'board'); assert.deepEqual(g.tags.slice(1), ['component', 'component', 'component']);
  // wrap-everything (deliberate change from "a 0.6 mm resistor-sized part is ignored"): a tiny part is wrapped too; the enclosure merges small ones into cluster boxes
  const small = { ...withMat, parts: [...a.parts, { i: 4, name: 'R1', tris: 12, bbox: { min: [0, 0, 1.6], max: [1.6, 0.8, 2.2] }, tag: '' }] };
  assert.equal(guessTags(small).tags[4], 'component'); assert.equal(guessTags(small).roles[4], 'inside');
});

test('design: one op turns an imported board into a fitted enclosure that builds, with space, pattern and heat', async () => {
  const P0 = projectWith(JSON.parse(JSON.stringify(read.asset)), 'asm1');
  const r = applyOps(P0, [{ op: 'design_enclosure', style: 'cell', clearance: 1.2, wall: 2, textureDensity: 1, power_W: 2.5 }]);
  const P = r.project;
  assert.ok(r.log.some((l) => /orientation/.test(l)) && r.log.some((l) => /tagged/.test(l)) && r.log.some((l) => /added a PCB enclosure/.test(l)), r.log.join('|'));
  const enc = P.features.find((f) => f.type === 'enclosure');
  assert.equal(enc.style, 'cell'); assert.equal(enc.clearance, '1.2'); assert.equal(enc.wall, '2'); assert.equal(P.settings.kernel, 'occt');
  assert.equal(usesOcct(P), true);
  assert.deepEqual(P.pcb.components.map((c) => c.role), ['board', 'component', 'component', 'component']);
  assert.deepEqual(P.analysis.conditions.heat.map((h) => [h.id, h.power_W, !!h.target.pcb]), [['board', 2.5, true]]);
  // the AI sees names, sizes and tags, never bytes
  const ai = JSON.stringify(projectForAI(P));
  assert.ok(ai.includes('M3_NUT_1') && !ai.includes(P.assets.asm1.stepB64.slice(0, 80)));
  // it builds on the B-rep kernel: a fitted shell and a cap, every part inside with the gap
  const sess = createSession(k);
  const b = await sess.build(P);
  try {
    assert.equal(b.status[enc.id].ok, true, JSON.stringify(b.status[enc.id]));
    const shell = b.bodies.find((x) => x.name === 'Shell');
    assert.ok(shell && shell.valid && b.bodies.find((x) => x.name === 'Cap'));
    const env = shell.bbox.max.map((v, i) => v - shell.bbox.min[i]);
    assert.ok(env[0] > 40 + 2 * 1.2 && env[0] < 70, 'longer than the board plus gaps: ' + env.map((v) => v.toFixed(1)));
    const c = sess.check(b.id);
    assert.ok(c.checks.length > 5);
  } finally { sess.dispose(b.id); }
  // bad input is refused with a reason, a locked enclosure is not touched
  assert.throws(() => applyOps(P0, [{ op: 'design_enclosure', style: 'cube' }]), /style must be/);
  assert.throws(() => applyOps(emptyProject(), [{ op: 'design_enclosure' }]), /no imported PCB assembly/);
  const L = JSON.parse(JSON.stringify(P)); L.features.find((f) => f.type === 'enclosure').locked = true;
  assert.throws(() => applyOps(L, [{ op: 'design_enclosure', wall: 3 }]), /locked/);
  // asking again updates the same enclosure (a different pattern and gap), not a second one
  const again = applyOps(P, [{ op: 'design_enclosure', style: 'monolith', clearance: 2 }]).project;
  assert.equal(again.features.filter((f) => f.type === 'enclosure').length, 1); assert.equal(again.features.find((f) => f.type === 'enclosure').clearance, '2');
});

// ---------------------------------------------------------------- a board that came in a case
import { originalCase } from '../packages/core/src/assembly-design.js';
test('case: a board inside a two-part case is recognised, not mistaken for the board or a component, and its plastic is measured', async () => {
  const cb = await syntheticWithCaseStep(R), a = readAssembly(occt, cb, 'in-case').asset;
  assert.equal(a.parts.length, 6);
  assert.ok(a.parts.every((p) => p.vol > 0), 'every part carries its mesh volume');
  assert.ok(Math.abs(a.parts[0].vol - 40 * 24 * 1.6) < 5, 'board volume ' + a.parts[0].vol);
  assert.equal(findBoard(a.parts), 0, 'the board is the thin plate, not a wide half case');
  const g = guessTags({ ...a, orient: guessOrient(a) });
  assert.deepEqual(g.tags, ['board', 'component', 'component', 'component', 'case', 'case']);
  assert.equal(g.cases, 2);
  const P = projectWith({ ...a, parts: a.parts.map((p, i) => ({ ...p, tag: g.tags[i] })), orient: guessOrient(a) });
  const oc = originalCase(P.assets.asm1);
  assert.equal(oc.parts, 2); assert.ok(oc.plastic_mm3 > 20000 && oc.plastic_mm3 < 25000, 'plastic of both halves ' + oc.plastic_mm3);
  assert.deepEqual(oc.envelope_mm.map(Math.round).sort((x, y) => x - y), [26, 46, 70]);
  // the case never becomes a keep-out, and the original plastic is handed to the enclosure for the comparison
  const r = applyOps(P, [{ op: 'design_enclosure', style: 'monolith', clearance: 0.6 }]);
  assert.deepEqual(r.project.pcb.components.map((c) => c.role), ['board', 'component', 'component', 'component']);
  assert.equal(r.project.features.find((f) => f.type === 'enclosure').spec.referencePlasticMm3, oc.plastic_mm3);
  assert.ok(r.log.some((l) => /original case: .* kept as a ghost/.test(l)));
  assert.equal(projectForAI(r.project).assets.asm1.original_case.envelope_mm.length, 3, 'the model sees the original envelope');
  // it builds, and the scorecard reports the plastic against the original
  const sess = createSession(k), b = await sess.build(r.project);
  try {
    assert.equal(b.status[r.project.features.find((f) => f.type === 'enclosure').id].ok, true);
    const c = sess.check(b.id);
    assert.ok(c.metrics.vs_original_plastic_pct < -20, 'far less plastic than the original: ' + c.metrics.vs_original_plastic_pct + '%');
  } finally { sess.dispose(b.id); }
  // a solid block above the board (covering its footprint, not hollow, not wrapping it) is a component, not a case
  const block = { ...a, orient: guessOrient(a), parts: [a.parts[0], { ...a.parts[5], vol: 70 * 46 * 13 }] };
  assert.deepEqual(guessTags(block).tags, ['board', 'component']);
});

test('design: a file with no power information gets an ASSUMED 1 W on the board (never 0 W, which would show a clean 25 °C pass); it is logged, flagged, gets vents, and a stated power replaces it', () => {
  const P0 = projectWith(JSON.parse(JSON.stringify(read.asset)), 'asm1');
  const r = applyOps(P0, [{ op: 'design_enclosure' }]), c = r.project.analysis.conditions;
  assert.deepEqual(c.heat.map((h) => [h.id, h.power_W, h.assumed === true]), [['board', 1, true]]);
  assert.ok(r.log.some((l) => /heat: 1\.0 W on the board, ASSUMED/.test(l)), r.log.join('|'));
  assert.equal(r.project.features.filter((f) => f.type === 'slot').length, 2, 'the assumed watts size the vents too');
  assert.equal(r.project.ext['xyz.mdhv.thermal-estimate'].vents_source, 'auto');
  const again = applyOps(r.project, [{ op: 'design_enclosure' }]).project; assert.equal(again.analysis.conditions.heat.length, 1, 'asking again does not stack the assumption');
  const told = applyOps(r.project, [{ op: 'design_enclosure', power_W: 2.5 }]).project.analysis.conditions.heat; assert.deepEqual(told.map((h) => [h.power_W, h.assumed]), [[2.5, undefined]]);
  const none = applyOps(P0, [{ op: 'design_enclosure', power_W: 0 }]).project.analysis.conditions.heat; assert.deepEqual(none, [{ id: 'board', target: { pcb: 'BOARD' }, power_W: 0 }], 'a person who says 0 W is not second-guessed');
});
