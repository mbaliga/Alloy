// Parts management (headless): what each kind of STEP gives as parts, and the typed ops on them (hide, delete, move, rename, lock,
// split) with undo, locks, and follow-through (keep-outs, openings, heat sources, the analysis input, the B-rep build).
// Synthetic assemblies only, built here with replicad; never a real or owner-supplied model.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { emptyProject, applyOps, projectForAI, clone } from '../packages/core/src/model.js';
import { readAssembly, assemblyFromMeshes, previewCache, mergeMeshes, boxOf, orientBox } from '../packages/core/src/assembly.js';
import { guessOrient, guessTags } from '../packages/core/src/assembly-design.js';
import { pcbFromTags } from '../packages/core/src/pcb-tags.js';
import { effAsset, previewState, applySplits, componentsOf, splitCheck, resolvePart } from '../packages/core/src/part-ops.js';
import { resolveSetup } from '../packages/core/src/analysis/setup.js';
import { planParts } from './src/part-words.js';

let k, occt;
const mute = async (f) => { const w = process.stdout.write; process.stdout.write = () => true; try { return await f(); } finally { process.stdout.write = w; } };
const stepOf = (shapes) => mute(async () => new Uint8Array(await R.exportSTEP(shapes).arrayBuffer()));
const bx = (a, b, c, x = 0, y = 0, z = 0) => R.makeBaseBox(a, b, c).translate(x, y, z);
before(async () => { const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); occt = await occtimportjs(); });
const near = (a, b, tol = 1e-3) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

// a board with a connector hanging over its -x edge, a SoC and two nuts (z up, as ECAD exports are)
const boardSteps = () => [
  { shape: bx(40, 24, 1.6), name: 'BOARD' },
  { shape: bx(10, 10, 2.2, -5, -5, 1.6), name: 'SOC_U1' },
  { shape: bx(8, 9, 3.2, -22, -4.5, 1.6), name: 'USB_C' },
  { shape: bx(5.5, 5.5, 2.4, 14, 6, 1.6), name: 'M3_NUT_1' },
  { shape: bx(5.5, 5.5, 2.4, 14, -6, 1.6), name: 'M3_NUT_2' },
];
const load = async () => {
  const bytes = await stepOf(boardSteps()), { asset } = readAssembly(occt, bytes, 'synthetic');
  const P = emptyProject(); P.assets.asm1 = asset; return P;
};
const designed = async () => applyOps(await load(), [{ op: 'design_enclosure', style: 'monolith', clearance: 1, wall: 1.6, power_W: 2 }], { actor: 'user' }).project;
const part = (P, name) => P.assets.asm1.parts.findIndex((p) => p.name === name);
const comp = (P, name) => P.pcb.components.find((c) => c.part === part(P, name));

// ───────────────────────────────────────────────────────────── what each STEP structure gives
test('structures: many solids, a compound, solids fused without touching, repeated instances, one fused solid', async () => {
  const rd = async (shapes) => readAssembly(occt, await stepOf(shapes), 't').asset.parts;
  const many = await rd([{ shape: bx(10, 10, 2), name: 'A' }, { shape: bx(3, 3, 3, 20), name: 'B' }]);
  assert.deepEqual(many.map((p) => p.name), ['A', 'B'], 'many solids: one part each, names kept');
  const comp2 = await rd([{ shape: R.makeCompound([bx(10, 10, 2), bx(3, 3, 3, 20)]), name: 'COMP' }]);
  assert.equal(comp2.length, 2, 'a compound of solids: one part per solid (the compound name is lost: "part N")');
  assert.deepEqual(comp2.map((p) => p.name), ['part 1', 'part 2']);
  const disjoint = await rd([{ shape: bx(10, 10, 2).fuse(bx(3, 3, 3, 20)), name: 'FUSED' }]);
  assert.equal(disjoint.length, 2, 'two solids fused without touching are still two solids in the file');
  const rep = await rd([0, 10, 20].map((x) => ({ shape: bx(3, 3, 3, x), name: 'NUT' })));
  assert.equal(rep.length, 3, 'repeated instances: one part each, same name (the list groups them: x3)');
  const fused = await rd([{ shape: bx(10, 10, 2).fuse(bx(3, 3, 3, 2, 2, 0)), name: 'ONE' }]);
  assert.equal(fused.length, 1, 'one fused solid: one part');
});

// ───────────────────────────────────────────────────────────── ops
test('hide, rename: stored on the part, undo is the old project, the preview state follows', async () => {
  const P0 = await load(), id = 'asm1';
  const r = applyOps(P0, [{ op: 'set_part_visible', part: 'M3_NUT_1', visible: false }, { op: 'rename_part', part: 'usb', name: 'USB connector' }], { actor: 'user' });
  const a = r.project.assets[id];
  assert.equal(a.parts[3].hidden, true); assert.equal(a.parts[2].name, 'USB connector');
  assert.deepEqual(previewState(a).hid, [false, false, false, true, false]);
  assert.equal(P0.assets[id].parts[3].hidden, undefined, 'the old project is untouched: undo is just the old document');
  const s = applyOps(r.project, [{ op: 'set_part_visible', all: true }]).project;
  assert.ok(s.assets[id].parts.every((p) => !p.hidden));
  assert.throws(() => applyOps(P0, [{ op: 'rename_part', part: 'BOARD', name: '  ' }]), /needs a name/);
  assert.throws(() => applyOps(P0, [{ op: 'set_part_visible', part: 'M3_NUT', visible: false }]), /matches 2 parts/);
  assert.throws(() => applyOps(P0, [{ op: 'set_part_visible', part: 'nothing here' }]), /no part named/);
  assert.throws(() => applyOps(P0, [{ op: 'set_part_visible', part: 99 }]), /no part number/);
});

test('move: an offset in the oriented frame, shown in the boxes, reset puts it back; bad numbers refused', async () => {
  const P0 = await load();
  const r = applyOps(P0, [{ op: 'move_part', part: 'SOC_U1', dy: 2, x: 1 }], { actor: 'user' }).project, a = r.assets.asm1;
  assert.deepEqual(a.parts[1].offset, [1, 2, 0]);
  const e = effAsset(a), M = a.orient || undefined;
  assert.ok(near(e.parts[1].bbox.min, a.parts[1].bbox.min.map((v, i) => v + [1, 2, 0][i])), 'with no orientation the offset is added to the box');
  const again = applyOps(r, [{ op: 'move_part', part: 1, dx: 1 }]).project; assert.deepEqual(again.assets.asm1.parts[1].offset, [2, 2, 0]);
  const back = applyOps(again, [{ op: 'move_part', part: 1, reset: true }]).project; assert.equal(back.assets.asm1.parts[1].offset, undefined);
  assert.throws(() => applyOps(P0, [{ op: 'move_part', part: 1, x: 'abc' }]), /number of millimetres/);
  assert.throws(() => applyOps(P0, [{ op: 'move_part', part: 1, dx: 5000 }]), /between -1000/);
  // with a turned assembly the offset is in the turned frame: a 2 mm "up" is 2 mm along the file's own axis that is up
  const T = applyOps(P0, [{ op: 'move_part', part: 1, dy: 2 }]).project; T.assets.asm1.orient = [1, 0, 0, 0, 0, -1, 0, 1, 0]; // z of the file becomes y (up)
  const eo = effAsset(T.assets.asm1); const ob = orientBox(eo.parts[1].bbox, T.assets.asm1.orient), ob0 = orientBox(T.assets.asm1.parts[1].bbox, T.assets.asm1.orient);
  assert.ok(near(ob.min, ob0.min.map((v, i) => v + [0, 2, 0][i])), 'up in the turned frame: ' + ob.min + ' vs ' + ob0.min);
});

test('delete: not drawn, not tagged, not fitted; undo restores; the last part cannot go', async () => {
  const P0 = await load();
  const r = applyOps(P0, [{ op: 'delete_part', part: 'M3_NUT_2' }], { actor: 'user' }).project, a = r.assets.asm1;
  assert.equal(a.parts[4].deleted, true);
  const ps = previewState(a); assert.equal(ps.hid[4], true); assert.equal(ps.tags[4], '');
  assert.equal(projectForAI(r).assets.asm1.solids, 4); assert.ok(!JSON.stringify(projectForAI(r).assets.asm1).includes('M3_NUT_2'));
  const t = clone(r); t.assets.asm1.parts[4].tag = 'component'; t.assets.asm1.orient = guessOrient(t.assets.asm1);
  assert.ok(!pcbFromTags(t, 'asm1').project.pcb.components.some((c) => c.part === 4));
  assert.ok(guessTags(t.assets.asm1).tags[4] === '', 'a deleted solid is never guessed as a part that matters');
  const rs = applyOps(r, [{ op: 'restore_part', part: 4 }]).project; assert.equal(rs.assets.asm1.parts[4].deleted, undefined);
  assert.throws(() => applyOps(r, [{ op: 'delete_part', part: 4 }]), /was deleted/);
  let q = P0; for (const n of ['USB_C', 'SOC_U1', 'M3_NUT_1', 'M3_NUT_2']) q = applyOps(q, [{ op: 'delete_part', part: n }]).project;
  assert.throws(() => applyOps(q, [{ op: 'delete_part', part: 'BOARD' }]), /last part/);
});

test('locks: a locked part cannot be moved or deleted; only the user locks; the AI is refused; a locked enclosure refuses moving what it was designed around', async () => {
  const P0 = await load();
  assert.throws(() => applyOps(P0, [{ op: 'set_part_locked', part: 1 }], { actor: 'ai' }), /only the user/);
  const L = applyOps(P0, [{ op: 'set_part_locked', part: 'SOC_U1' }], { actor: 'user' }).project;
  assert.throws(() => applyOps(L, [{ op: 'move_part', part: 'SOC_U1', dx: 1 }]), /locked by the user/);
  assert.throws(() => applyOps(L, [{ op: 'delete_part', part: 'SOC_U1' }]), /locked by the user/);
  assert.doesNotThrow(() => applyOps(L, [{ op: 'rename_part', part: 'SOC_U1', name: 'SoC' }]));
  const U = applyOps(L, [{ op: 'set_part_locked', part: 'SOC_U1', locked: false }], { actor: 'user' }).project;
  assert.doesNotThrow(() => applyOps(U, [{ op: 'move_part', part: 'SOC_U1', dx: 1 }]));
  const D = await designed();
  const kc = clone(D); comp(kc, 'SOC_U1').locked = true;
  assert.throws(() => applyOps(kc, [{ op: 'move_part', part: 'SOC_U1', dx: 1 }]), /keep-out made from .* is locked/);
  const ke = clone(D); ke.features.find((f) => f.type === 'enclosure').locked = true;
  assert.throws(() => applyOps(ke, [{ op: 'delete_part', part: 'SOC_U1' }]), /enclosure is locked/);
});

// ───────────────────────────────────────────────────────────── follow-through
test('follow: moving the connector by 2 mm moves its keep-out and its opening; the design is flagged out of date; redesign clears it and builds', async () => {
  const D = await designed();
  const c0 = comp(D, 'USB_C'), cut0 = D.pcb.cutouts.find((x) => x.name === 'port: ' + c0.name);
  assert.ok(cut0, 'the connector at the board edge has an opening: ' + D.pcb.cutouts.map((x) => x.name));
  assert.equal(D.pcb.stale, undefined);
  const M = D.assets.asm1.orient || [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const r = applyOps(D, [{ op: 'move_part', part: 'USB_C', dy: 2 }], { actor: 'user' });
  const P = r.project, c1 = comp(P, 'USB_C'), cut1 = P.pcb.cutouts.find((x) => x.name === 'port: ' + c1.name);
  assert.ok(near(c1.box, c0.box.map((v, i) => v + (i >> 1 === 1 ? 2 : 0))), `keep-out moved 2 mm in y: ${c0.box} -> ${c1.box}`);
  assert.ok(near(cut1.box, cut0.box.map((v, i) => v + (i >> 1 === 1 ? 2 : 0))), 'the opening moved with the part');
  assert.deepEqual(P.pcb.stale, { parts: ['USB_C'], why: 'moved', board: false });
  assert.ok(r.log.some((l) => /keep-out .* moved with the part/.test(l)));
  // the other keep-outs did not move
  assert.deepEqual(comp(P, 'SOC_U1').box, comp(D, 'SOC_U1').box);
  // redesign (the one tap): same result from the tags and offsets as the in-place move, flag gone
  const re = applyOps(P, [{ op: 'design_enclosure', orient: 'keep', wall: 1.6, clearance: 1 }], { actor: 'user' }).project;
  assert.equal(re.pcb.stale, undefined);
  const c2 = comp(re, 'USB_C'); assert.ok(near(c2.box, c1.box), `a redesign from the parts gives the same box: ${c2.box} vs ${c1.box}`);
  assert.ok(re.pcb.cutouts.some((x) => x.name === 'port: ' + c2.name));
  // the exact build follows: the keep-out reference body of the connector sits where it was moved to
  const s0 = createSession(k), b0 = await s0.build(D), s1 = createSession(k), b1 = await s1.build(re);
  try {
    const enc0 = D.features.find((f) => f.type === 'enclosure'), enc1 = re.features.find((f) => f.type === 'enclosure');
    assert.equal(b0.status[enc0.id].ok, true, JSON.stringify(b0.status[enc0.id])); assert.equal(b1.status[enc1.id].ok, true, JSON.stringify(b1.status[enc1.id]));
    const ref = (b, P) => (b.refs || []).find((x) => x.name === comp(P, 'USB_C').name);
    const r0 = ref(b0, D), r1 = ref(b1, re);
    if (r0 && r1) { const y = (r) => r.bbox.min[1] ?? r.bbox.min[1]; assert.ok(Math.abs(r1.bbox.min[1] - r0.bbox.min[1] - 2) < 0.05, `the built keep-out moved 2 mm up: ${r0.bbox.min} -> ${r1.bbox.min}`); }
    else assert.fail('the keep-out reference body is in the build');
  } finally { s0.dispose(b0.id); s1.dispose(b1.id); }
});

test('follow: deleting the SoC removes its keep-out, its heat source and changes the analysis input; deleting the board says so', async () => {
  let D = await designed();
  D = applyOps(D, [{ op: 'set_condition', list: 'heat', item: { id: 'soc', target: { pcb: comp(D, 'SOC_U1').name }, power_W: 1.5 } }]).project;
  const before = resolveSetup(D, null), nComp = D.pcb.components.length;
  assert.equal(before.totalHeat_W, 2 + 1.5); assert.ok(before.pcb.components.some((c) => c.part === part(D, 'SOC_U1')));
  const r = applyOps(D, [{ op: 'delete_part', part: 'SOC_U1' }], { actor: 'user' }), P = r.project, after = resolveSetup(P, null);
  assert.equal(P.pcb.components.length, nComp - 1);
  assert.equal(after.totalHeat_W, 2, 'the heat of the SoC is gone from the analysis input');
  assert.ok(!after.pcb.components.some((c) => /SOC/.test(c.name)));
  assert.equal(after.warnings.filter((w) => /does not exist/.test(w)).length, 0, 'no heat source is left pointing at a part that is gone');
  assert.ok(r.log.some((l) => /heat source on .* gone/.test(l)));
  assert.deepEqual(P.pcb.stale, { parts: ['SOC_U1'], why: 'deleted', board: false });
  const rb = applyOps(D, [{ op: 'delete_part', part: 'BOARD' }]);
  assert.equal(rb.project.pcb.stale.board, true); assert.ok(rb.log.some((l) => /the board was deleted/.test(l)));
  // a rebuilt fit from the remaining parts has no SoC box either
  const re = applyOps(P, [{ op: 'design_enclosure', orient: 'keep', clearance: 1, wall: 1.6 }]).project;
  assert.ok(!re.pcb.components.some((c) => /SOC/.test(c.name)));
});

test('follow: a moved connector moves the kept region too (keep original), and rename keeps heat and openings attached', async () => {
  let D = await designed();
  const i = part(D, 'USB_C'); D.assets.asm1.parts[i].tag = 'keep'; D.assets.asm1.parts[part(D, 'M3_NUT_1')].tag = '';
  D = pcbFromTags(D, 'asm1').project;
  const kp = D.pcb.keep.find((x) => x.pi === i); assert.ok(kp, 'the kept region knows its part');
  const m = applyOps(D, [{ op: 'move_part', part: i, dy: 3 }]).project, kp2 = m.pcb.keep.find((x) => x.pi === i);
  assert.deepEqual(kp2.offset, [0, 3, 0]); assert.ok(near(kp2.boxes[0], kp.boxes[0].map((v, n) => v + (n >> 1 === 1 ? 3 : 0))));
  const n = applyOps(await designed(), [{ op: 'rename_part', part: 'SOC_U1', name: 'SoC' }]).project;
  assert.ok(n.pcb.components.some((c) => c.name === 'SoC' && c.part === part(n, 'SoC')));
});

// ───────────────────────────────────────────────────────────── split
test('split: one part holding unconnected pieces becomes separate solids, undoable, and comes back from the saved file', async () => {
  const bytes = await stepOf([{ shape: bx(10, 10, 2), name: 'BODY' }, { shape: bx(3, 3, 3, 20), name: 'X' }]);
  const rd = readAssembly(occt, bytes, 'two'); // two meshes: merge them into ONE part, the way a single-solid file with two lumps reads
  const pv = rd.preview, one = pv.parts.map((p, i) => ({ attributes: { position: { array: pv.pos.subarray(p.v0 * 3, (p.v0 + p.vn) * 3) } }, index: { array: Uint32Array.from({ length: p.tn * 3 }, (_, q) => pv.idx[p.t0 * 3 + q] - p.v0) } }));
  const pos = new Float32Array([...one[0].attributes.position.array, ...one[1].attributes.position.array]), n0 = one[0].attributes.position.array.length / 3;
  const idx = new Uint32Array([...one[0].index.array, ...Array.from(one[1].index.array, (v) => v + n0)]);
  const { asset, preview } = assemblyFromMeshes([{ name: 'BODY', attributes: { position: { array: pos } }, index: { array: idx } }], null, 'fused');
  assert.equal(asset.parts.length, 1);
  const P = emptyProject(); P.assets.f = asset; previewCache.put('f', asset, preview);
  assert.equal(splitCheck('f', asset, 0), null);
  const r = applyOps(P, [{ op: 'split_part', asset: 'f', part: 0 }], { actor: 'user' }), a = r.project.assets.f;
  assert.deepEqual(a.parts.map((p) => p.name), ['BODY 1', 'BODY 2']);
  assert.deepEqual(a.parts.map((p) => p.i), [0, 1]);
  assert.ok(near(a.parts[0].bbox.max, [5, 5, 2]) && near(a.parts[1].bbox.min, [18.5, -1.5, 0]), JSON.stringify(a.parts.map((p) => p.bbox)));
  assert.equal(a.parts[0].tris + a.parts[1].tris, asset.tris);
  const pv2 = previewCache.get('f', a); assert.equal(pv2.parts.length, 2, 'the new preview is in memory at once');
  assert.equal(previewCache.get('f', P.assets.f).parts.length, 1, 'and undo finds the old preview without reading the file again');
  // rebuilt from the file the way a saved project opens: same pieces
  const again = applySplits(preview, a); assert.equal(again.parts.length, 2); assert.ok(near(again.parts[1].box.min, [18.5, -1.5, 0]));
  assert.throws(() => applyOps(r.project, [{ op: 'split_part', asset: 'f', part: 0 }]), /already one of the pieces/);
  // the pieces carry the tag and the offset of the part
  const t = clone(P); t.assets.f.parts[0].tag = 'component'; t.assets.f.parts[0].offset = [1, 0, 0];
  const s2 = applyOps(t, [{ op: 'split_part', asset: 'f', part: 0 }]).project.assets.f; assert.ok(s2.parts.every((p) => p.tag === 'component' && p.offset[0] === 1));
  assert.equal(componentsOf(preview.pos, preview.idx).length, 2);
});
test('split: one connected solid cannot be split, and says why in plain words', async () => {
  const bytes = await stepOf([{ shape: bx(10, 10, 2).fuse(bx(3, 3, 3, 2, 2, 0)), name: 'ONE' }]);
  const rd = readAssembly(occt, bytes, 'one'), P = emptyProject(); P.assets.o = rd.asset; previewCache.put('o', rd.asset, rd.preview);
  assert.match(splitCheck('o', rd.asset, 0), /one connected solid.*no seam/);
  assert.throws(() => applyOps(P, [{ op: 'split_part', asset: 'o', part: 0 }]), /one connected solid/);
  previewCache.clear();
  assert.match(splitCheck('o', rd.asset, 0), /preview is not loaded/);
});

// ───────────────────────────────────────────────────────────── words
test('words: "delete the capacitor", "move this part 2 mm up", "hide the header" become typed ops', async () => {
  const P = await load(); const a = P.assets.asm1; a.parts.push({ ...a.parts[3], i: 5, name: 'C12_CAPACITOR' }, { ...a.parts[3], i: 6, name: 'J1_HEADER' });
  const w = (t, sel) => planParts(t, P, sel);
  assert.deepEqual(w('delete the capacitor').ops, [{ op: 'delete_part', asset: 'asm1', part: 5 }]);
  assert.deepEqual(w('hide the header').ops, [{ op: 'set_part_visible', asset: 'asm1', part: 6, visible: false }]);
  assert.deepEqual(w('move this part 2 mm up', { id: 'asm1', i: 2 }).ops, [{ op: 'move_part', asset: 'asm1', part: 2, dy: 2 }]);
  assert.deepEqual(w('move the usb 1.5 mm left').ops, [{ op: 'move_part', asset: 'asm1', part: 2, dz: -1.5 }]);
  assert.deepEqual(w('rename the header to J1').ops, [{ op: 'rename_part', asset: 'asm1', part: 6, name: 'J1' }]);
  assert.deepEqual(w('show all parts').ops, [{ op: 'set_part_visible', asset: 'asm1', part: 0, all: true }]);
  assert.equal(w('make it compact'), null, 'other requests are not parts');
  assert.match(w('delete the nut').say, /2 parts/, 'an ambiguous name asks instead of guessing');
  assert.equal(w('delete the nut').ops.length, 0);
  assert.match(w('move this part 2 mm up').say, /select a part first/i);
  // every one of them goes through applyOps
  const r = applyOps(P, w('delete the capacitor').ops, { actor: 'ai' }); assert.equal(r.project.assets.asm1.parts[5].deleted, true);
});
