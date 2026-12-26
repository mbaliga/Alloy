// The three mounts that ship, tried as they are used: the screw, the rail and the desk are solids too, moved the way a hand would move them. What a mount says of itself (its rows, its
// tips) is measured on the built case. Runs on the stand-in kernel. Run: node --test test_mounts_hold.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import Module from 'manifold-3d';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createResolver } from '../packages/core/src/ext/resolve.js';
import { enclosureFrame } from '../packages/core/src/ext/templates.js';
import { packDir } from './tools/pack-ext.mjs';
import { starterProject } from './src/starter.js';
import { projectFromParts } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';

const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
const reg = new ExtRegistry({ store: memoryStore() }), host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => emptyProject(), userStore: { get: () => null, set() {} } }) }), res = createResolver({ registry: reg, host }), S = standInSession();
for (const d of ['wall-mount', 'din-rail', 'desk-stand']) await reg.install(await packDir(`examples/ext/${d}`));
after(() => host.stopAll());
const wasm = await Module(); wasm.setup(); const { Manifold, Mesh } = wasm;
const run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
const boards = { starter: () => starterProject(), 'large board': () => projectFromParts([['BOARD', [0, 110, 0, 80, 0, 1.6]], ['USB_C', [-1, 6.5, 35, 45, 1.6, 4.8]], ['RELAY', [60, 80, 20, 35, 1.6, 17]]], 'b', 'a1', [[4, 4, 3.2], [106, 4, 3.2], [4, 76, 3.2], [106, 76, 3.2]]) };
/** The case with the mount on it: the solid, the frame it was placed in, the rows of the package. at(word): where the holes with this word in their name were asked for, so the screws know where to go. */
async function mounted(P0, architecture, template, set) {
  const P = run(P0, { op: 'design_enclosure', architecture }, { op: 'apply_template', template, set }), prep = await res.prepare(P), b = await S.build(prep.project), rows = await res.checkRows(P, { build: b });
  const g = b.bodies.find((x) => x.name === 'Shell').mesh, mesh = new Mesh({ numProp: 3, vertProperties: Float32Array.from(g.pos), triVerts: Uint32Array.from(g.idx) }); mesh.merge(); S.dispose(b.id);
  return { body: new Manifold(mesh), F: enclosureFrame(P), row: (id) => rows.find((r) => r.id.endsWith(`:${id}`)), rows, at: (word) => prep.project.features.filter((f) => f.name && f.name.endsWith(word)).map((f) => f.pos.map(Number)) };
}
const box = (lo, hi) => Manifold.cube([0, 1, 2].map((k) => hi[k] - lo[k])).translate(lo), rod = (d, h, at) => Manifold.cylinder(h, d / 2, d / 2, 48).rotate([-90, 0, 0]).translate(at); // along +y from `at`
const HIT = 0.02, hits = (a, b, d = [0, 0, 0]) => { const t = b.translate(d), x = a.intersect(t), v = x.volume(); t.delete(); x.delete(); return v; }; // freed at once: thousands of them fill the kernel's memory
const SIZE = { M3: { d: 3, head: 5.6, k: 2.4 }, M4: { d: 4, head: 8, k: 3.1 }, M5: { d: 5, head: 9.5, k: 3.8 } };

test('wall mount, keyholes: the head goes in from the wall, slides along, and then the case cannot be pulled off; every number of the row is on the case', async () => {
  let tried = 0;
  for (const [name, make] of Object.entries(boards)) for (const architecture of ['sleeve', 'clamshell', 'slide']) for (const screw of ['M3', 'M4', 'M5']) for (const thickness of screw === 'M4' ? ['3', '7'] : ['3']) {
    const m = await mounted(make(), architecture, 'wall-mount', { hole: 'keyhole', screw, thickness }), what = `${name} ${architecture} ${screw} ${thickness}`, s = SIZE[screw]; if (!m.row('wall-fused').pass) continue; tried++; // no room for the ears: said, and another test's business
    const said = /([\d.]+) mm entry passes the ([\d.]+) mm head, ([\d.]+) mm slot holds it after ([\d.]+) mm .* ([\d.]+) mm of ear behind the head and a ([\d.]+) mm pocket for it; leave the head ([\d.]+) mm off the wall/.exec(m.row('wall-screw').detail); assert.ok(said, what); const [, entry, , slot, travel, lip, pocket, stand] = said.map(Number);
    const y = m.F.bottom.y, wall = box([-500, y - 20, -500], [500, y, 500]); assert.ok(hits(m.body, wall) < HIT, `${what}: flat on the wall`);
    const at = (x, z) => rod(s.d, stand + 0.1, [x, y, z]).add(rod(s.head, s.k, [x, y + stand, z])), places = m.at('keyhole entry'); assert.equal(places.length, 4, what); // the screw standing out of the wall, its head `stand` off it
    for (const [x, , z] of places) {
      const t = at(x, z); for (let up = -(stand + s.k + 1); up <= 0; up += 0.25) assert.ok(hits(m.body, t, [0, up, 0]) < HIT, `${what}: the case goes over the screw`); // from in front of the wall onto it
      for (let k = 0; k <= travel + 1e-6; k += 0.25) assert.ok(hits(m.body, t, [k, 0, 0]) < HIT, `${what}: slid ${k} mm`);
      for (const pull of [stand - lip + 0.3, 1, lip, stand]) { const v = hits(m.body, t, [travel, -pull, 0]); assert.ok(v > 1, `${what}: pulled ${pull} mm off the wall, the head meets ${v.toFixed(2)} mm³ of ear`); } // the wall and its screw move away from the case
      assert.ok(hits(m.body, t, [travel + 1, 0, 0]) > HIT, `${what}: the slot ends after ${travel} mm`); for (const d of [-1, 1]) assert.ok(hits(m.body, t, [travel, 0, d]) > HIT, `${what}: no play across`);
      assert.ok(slot >= s.d + 0.3 && entry > s.head && pocket > s.k && lip >= 1.2);
    }
  }
  assert.ok(tried >= 8, `${tried} cases tried`);
});
test('wall mount, round holes: the screw goes through, its head seats on the ear, clear of the case', async () => {
  for (const make of Object.values(boards)) for (const screw of ['M3', 'M4', 'M5']) {
    const m = await mounted(make(), 'sleeve', 'wall-mount', { screw }), s = SIZE[screw], y = m.F.bottom.y, te = 3, places = m.at(', hole'); if (!m.row('wall-fused').pass) continue; assert.equal(places.length, 4);
    for (const [x, , z] of places) { const head = rod(s.head, s.k, [x, y + te + 0.05, z]); assert.ok(hits(m.body, rod(s.d, 40, [x, y - 10, z])) < HIT, `${screw}: the shank goes through`); assert.ok(hits(m.body, head) < HIT, `${screw}: the head has room beside the case`); assert.ok(hits(m.body, head, [0, -0.5, 0]) > 5, `${screw}: the ear stops the head`); }
  }
});
test('rail clip: the rail lies between the hooks, slides in from its end, and does not come off by pulling; the reach that is said is there', async () => {
  let tried = 0;
  for (const [name, make] of Object.entries(boards)) for (const architecture of ['sleeve', 'clamshell']) for (const latch of ['auto', 'snap', 'slide']) for (const set of [{}, { clearance: '0.6', lip: '2' }]) {
    const m = await mounted(make(), architecture, 'din-rail', { latch, ...set }), what = `${name} ${architecture} ${latch} ${JSON.stringify(set)}`; if (!m.rows.every((r) => r.pass)) continue; tried++;
    const said = m.row('din-fit').detail, reach = +/lips reach ([\d.]+) mm behind/.exec(said)[1], along = /rail along (.)/.exec(said)[1], clr = +(set.clearance || 0.3), y = m.F.bottom.y - 2.5, long = m.F.bottom.x[1] - m.F.bottom.x[0];
    const cu = along === 'z' ? (m.F.bottom.x[0] + m.F.bottom.x[1]) / 2 : (m.F.bottom.z[0] + m.F.bottom.z[1]) / 2, put = (u, yy) => { const lo = [0, yy[0], 0], hi = [0, yy[1], 0], U = along === 'z' ? 0 : 2, V = 2 - U; lo[U] = cu + u[0]; hi[U] = cu + u[1]; lo[V] = -300; hi[V] = 300; return box(lo, hi); }; assert.ok(long > 0);
    const rail = Manifold.union([put([-17.5, 17.5], [y - 1, y]), put([-14.5, -13.5], [y - 7.5, y]), put([13.5, 14.5], [y - 7.5, y]), put([-14.5, 14.5], [y - 7.5, y - 6.5])]); // it runs 600 mm, so in place is slid in from its end
    assert.ok(hits(m.body, rail) < HIT, `${what}: ${hits(m.body, rail).toFixed(3)} mm³ in the way of the rail`);
    for (const pull of [clr + 0.2, 1, 1.5]) assert.ok(hits(m.body, rail, [0, -pull, 0]) > 2, `${what}: pulled ${pull} mm`); // off the case, away from it
    const U = along === 'z' ? 0 : 2, by = (d, p) => { const t = [0, -p, 0]; t[U] = d; return t; }; for (const d of [-clr, clr]) assert.ok(hits(m.body, rail, by(d * 0.9, 1)) > 2, `${what}: pushed to one side it still holds`);
    assert.ok(hits(m.body, rail, by(clr + 0.3, 0)) > HIT && hits(m.body, rail, by(-clr - 0.3, 0)) > HIT, `${what}: no more play than ${clr} mm`);
    // the reach behind the flange, on the fixed hook: a strip this wide under the flange's edge meets the lip, and inside it nothing does
    const strip = (a, b, sd) => put(sd < 0 ? [-17.5 + a, -17.5 + b] : [17.5 - b, 17.5 - a], [y - 1 - clr - 1, y - 1 - clr - 0.1]); const both = (a, b) => [-1, 1].map((sd) => hits(m.body, strip(a, b, sd))); assert.ok(both(reach - 0.1, reach - 0.01).every((v) => v > 0.1), `${what}: the lips reach ${reach} mm`); assert.ok(both(reach + 0.02, reach + 0.5).every((v) => v < HIT), `${what}: and no further`);
  }
  assert.ok(tried >= 8, `${tried} clips tried`); const m = await mounted(boards.starter(), 'sleeve', 'din-rail', { latch: 'slide', clearance: '0.8', lip: '1' }); assert.equal(m.row('din-fit').pass, false); assert.match(m.row('din-fit').detail, /reaches only 0\.2 mm behind the flange/);
});
test('desk feet: all four stand on the desk, at the angle that is said, with the air that is said under the case', async () => {
  let tried = 0;
  for (const [name, make] of Object.entries(boards)) for (const architecture of ['sleeve', 'clamshell']) for (const set of [{}, { height: '7' }, { stand: 'tilt', tilt: '10' }, { stand: 'tilt', tilt: '20', height: '5' }]) {
    const m = await mounted(make(), architecture, 'desk-stand', set), what = `${name} ${architecture} ${JSON.stringify(set)}`; if (!m.rows.every((r) => r.pass)) continue; tried++;
    const tilt = set.stand ? +set.tilt : 0, high = +(set.height || 4), y = m.F.bottom.y, low = m.body.boundingBox().min[1];
    // where the feet are, at the case's floor, and how far each reaches down
    const feet = m.body.intersect(box([-500, low - 1, -500], [500, y - 0.05, 500])).decompose().filter((p) => p.volume() > 1).map((p) => { const b = p.boundingBox(); return { x: (b.min[0] + b.max[0]) / 2, z: (b.min[2] + b.max[2]) / 2, h: y - b.min[1] }; }); assert.equal(feet.length, 4, what);
    const front = Math.min(...feet.map((f) => f.x)); for (const f of feet) assert.ok(Math.abs(f.h - (high + (f.x - front) * Math.tan((tilt * Math.PI) / 180))) < 0.03, `${what}: a foot at x ${f.x} is ${f.h} long`);
    const c = [(m.F.outer.min[0] + m.F.outer.max[0]) / 2, (m.F.outer.min[2] + m.F.outer.max[2]) / 2]; assert.ok(Math.min(...feet.map((f) => f.z)) < c[1] && Math.max(...feet.map((f) => f.z)) > c[1]);
    for (const o of m.F.open || []) for (const f of feet) if (o.box[2] < y - 0.05) assert.ok(!(f.x > o.box[0] && f.x < o.box[1] && f.z > o.box[4] && f.z < o.box[5]), `${what}: a foot over ${o.name}`);
  }
  assert.ok(tried >= 8, `${tried} stands tried`);
});
