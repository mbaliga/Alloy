// 3MF print plate export (headless): synthetic meshes for the orientation maths, and a real B-rep enclosure built from a synthetic
// board in a case. The file is parsed back with our own reader: core-spec parts, unit, outward winding by signed volume,
// per-body volumes equal to the STL export, every object inside the plate, no two overlapping.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../packages/kernel/src/occt/ops.js';
import { createSession } from '../packages/kernel/src/occt/session.js';
import { emptyProject, applyOps } from '../packages/core/src/model.js';
import { readAssembly } from '../packages/core/src/assembly.js';
import { guessOrient, guessTags } from '../packages/core/src/assembly-design.js';
import { toSTL } from '../packages/core/src/io.js';
import { unzipStore, zipStore } from './src/zip-store.js';
import { export3MF, planPlate, rotateDown, signedVolume, largestFlatFace, layoutPlate, orientMesh } from './src/export-3mf.js';
import { syntheticWithCaseStep } from './tools/synth-assembly.mjs';

const box = (x0, y0, z0, x1, y1, z1) => {
  const pos = new Float32Array([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
  const idx = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { pos, idx };
};
const parse = (bytes) => {
  const z = unzipStore(bytes), xml = new TextDecoder().decode(z['3D/3dmodel.model']);
  const objs = [...xml.matchAll(/<object id="(\d+)" name="([^"]*)"[^>]*>(?:<metadatagroup><metadata name="alloy:PrintOrientation">[^<]*<\/metadata><\/metadatagroup>)?<mesh><vertices>(.*?)<\/vertices><triangles>(.*?)<\/triangles>/g)].map((m) => {
    const pos = [...m[3].matchAll(/x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].flatMap((v) => [+v[1], +v[2], +v[3]]);
    const idx = [...m[4].matchAll(/v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].flatMap((t) => [+t[1], +t[2], +t[3]]);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) { mn[i % 3] = Math.min(mn[i % 3], pos[i]); mx[i % 3] = Math.max(mx[i % 3], pos[i]); }
    return { id: +m[1], name: m[2], pos, idx, min: mn, max: mx, volume: signedVolume(pos, idx) };
  });
  return { z, xml, objs };
};
const stlVolume = async (bodies) => {
  const dv = new DataView(await toSTL(bodies).arrayBuffer()), n = dv.getUint32(80, true); let s = 0;
  for (let t = 0; t < n; t++) { const o = 84 + t * 50 + 12, v = []; for (let k = 0; k < 9; k++) v.push(dv.getFloat32(o + k * 4, true)); s += (v[0] * (v[4] * v[8] - v[5] * v[7]) - v[1] * (v[3] * v[8] - v[5] * v[6]) + v[2] * (v[3] * v[7] - v[4] * v[6])) / 6; }
  return s;
};
const overlap = (a, b) => a.min[0] < b.max[0] - 1e-6 && b.min[0] < a.max[0] - 1e-6 && a.min[1] < b.max[1] - 1e-6 && b.min[1] < a.max[1] - 1e-6;

test('zip: stored zip round-trips and rejects a flipped byte', () => {
  const z = zipStore([{ name: 'a/b.txt', data: 'hello' }, { name: 'c', data: new Uint8Array([1, 2, 3]) }]);
  const o = unzipStore(z); assert.equal(new TextDecoder().decode(o['a/b.txt']), 'hello'); assert.deepEqual([...o.c], [1, 2, 3]);
  const bad = Uint8Array.from(z); bad[40] ^= 1; assert.throws(() => unzipStore(bad), /crc/);
});

test('orientation: rotateDown sends the chosen direction to -z; the largest flat face goes down; winding stays outward', () => {
  for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.3, -0.5, 0.8]]) {
    const n = Math.hypot(...d), u = d.map((v) => v / n), M = rotateDown(d), w = [0, 1, 2].map((r) => M[r * 3] * u[0] + M[r * 3 + 1] * u[1] + M[r * 3 + 2] * u[2]);
    assert.ok(Math.abs(w[0]) < 1e-9 && Math.abs(w[1]) < 1e-9 && Math.abs(w[2] + 1) < 1e-9, `${d} -> ${w}`);
  }
  const slab = box(0, 0, 0, 2, 30, 40); // standing on its thin edge as modelled: the big face is the x = 2 / x = 0 side
  const f = largestFlatFace(slab.pos, slab.idx); assert.ok(Math.abs(Math.abs(f.n[0]) - 1) < 1e-6 && Math.abs(f.area - 1200) < 1e-6, JSON.stringify(f));
  const m = orientMesh(slab, f.n);
  assert.ok(Math.abs(m.size[2] - 2) < 1e-6, 'the 2 mm side is the height now: ' + m.size);
  assert.ok(Math.abs(signedVolume(m.pos, m.idx) - 2400) < 1e-6, 'outward winding, volume kept');
  assert.equal(largestFlatFace(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), new Uint32Array([0, 1, 2, 0, 1, 3, 0, 2, 3, 1, 2, 3])) !== null, true);
});

test('plate: many bodies pack without overlap inside 180 x 180; an oversize body is reported, not hidden', () => {
  const bodies = [box(0, 0, 0, 90, 70, 20), box(0, 0, 0, 80, 60, 10), box(0, 0, 0, 40, 40, 40), box(0, 0, 0, 30, 20, 5), box(0, 0, 0, 25, 25, 25)].map((m, i) => ({ name: 'B' + i, mesh: m, volume: 0 }));
  const plan = planPlate(bodies, emptyProject());
  assert.equal(plan.objects.length, 5); assert.deepEqual(plan.warnings, []);
  for (const o of plan.objects) { assert.ok(o.fits); }
  const lay = layoutPlate([{ name: 'big', size: [200, 50, 10] }]); assert.deepEqual(lay.over, ['big']);
  const bad = planPlate([{ name: 'big', mesh: box(0, 0, 0, 200, 190, 10) }], emptyProject());
  assert.equal(bad.objects[0].fits, false); assert.match(bad.warnings[0], /does not fit/);
});

let k, occt;
before(async () => { const oc = await initOC(); R.setOC(oc); k = makeOps(R, oc); occt = await occtimportjs(); });

test('real enclosure: shell stands on its rear face by default; 3MF round-trips; volumes equal the STL; inside the plate, no overlaps; per-body setting wins', async () => {
  const a = readAssembly(occt, await syntheticWithCaseStep(R), 'in-case').asset, o = guessOrient(a), g = guessTags({ ...a, orient: o });
  const P0 = emptyProject(); P0.assets.asm1 = { ...a, orient: o, parts: a.parts.map((p, i) => ({ ...p, tag: g.tags[i] })) };
  const P = applyOps(P0, [{ op: 'design_enclosure', style: 'monolith', clearance: 0.6 }]).project;
  const sess = createSession(k), b = await sess.build(P);
  try {
    const bodies = b.bodies.filter((x) => !x.ghost);
    assert.ok(bodies.find((x) => x.name === 'Shell') && bodies.find((x) => x.name === 'Cap'));
    const { plan, bytes } = export3MF(bodies, P); if (process.env.DBG) console.log(plan.objects.map((o) => [o.name, o.size.map((v) => +v.toFixed(1)), o.at, o.orient, o.volume.toFixed(0), bytes.length]));
    const { z, xml, objs } = parse(bytes);
    assert.deepEqual(Object.keys(z).sort(), ['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels']);
    assert.match(xml, /unit="millimeter"/); assert.match(new TextDecoder().decode(z['_rels/.rels']), /\/3D\/3dmodel\.model/);
    assert.equal(objs.length, bodies.length); assert.equal((xml.match(/<item /g) || []).length, bodies.length);
    for (const o of plan.objects) assert.ok(xml.includes(`name="${o.name}" type="model"><metadatagroup><metadata name="alloy:PrintOrientation">${o.label}</metadata>`), `${o.name}: orientation in the metadata`);
    for (const body of bodies) {
      const ob = objs.find((x) => x.name === body.name), stl = await stlVolume([body]);
      assert.ok(ob.volume > 0, body.name + ' winding is outward (positive signed volume)');
      assert.ok(Math.abs(ob.volume - stl) < Math.max(1e-3, Math.abs(stl) * 1e-5), `${body.name}: 3MF ${ob.volume} vs STL ${stl}`);
      assert.ok(Math.abs(ob.volume - body.volume) < body.volume * 0.02, `${body.name}: close to the kernel volume`);
      assert.ok(ob.min[2] > -1e-4 && ob.min[2] < 1e-4, body.name + ' sits on the bed');
      assert.ok(ob.min[0] >= -1e-6 && ob.min[1] >= -1e-6 && ob.max[0] <= 180 + 1e-6 && ob.max[1] <= 180 + 1e-6 && ob.max[2] <= 180, body.name + ' inside the plate');
    }
    for (let i = 0; i < objs.length; i++) for (let j = i + 1; j < objs.length; j++) assert.ok(!overlap(objs[i], objs[j]), `${objs[i].name} overlaps ${objs[j].name}`);
    // the shell stands on its rear (+x) face: its height on the plate is its length along x
    const sh = bodies.find((x) => x.name === 'Shell'), so = plan.objects.find((x) => x.name === 'Shell');
    assert.equal(so.source, 'enclosure'); assert.equal(so.orient, 'rear');
    assert.ok(Math.abs(so.size[2] - (sh.bbox.max[0] - sh.bbox.min[0])) < 1e-3, `shell height ${so.size[2]} = its x extent`);
    assert.equal(plan.objects.find((x) => x.name === 'Cap').source, 'default');
    // a per-body setting overrides the default
    const P2 = JSON.parse(JSON.stringify(P)); P2.bodies.Shell = { print: { orient: 'bottom' } };
    const p2 = planPlate(bodies, P2).objects.find((x) => x.name === 'Shell');
    assert.equal(p2.source, 'setting'); assert.ok(Math.abs(p2.size[2] - (sh.bbox.max[1] - sh.bbox.min[1])) < 1e-3, 'on its bottom: a case stands with y up');
  } finally { sess.dispose(b.id); }
});
