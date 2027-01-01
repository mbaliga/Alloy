/* A 3MF and an OBJ file name an edge by the numbers of its two vertices, so the triangles on both sides have to use the same ones. The B-rep kernel gives every face its own vertices, which left
   every edge between two faces open in the file. Here every kind of body is meshed that way, by hand (the B-rep kernel is not installed where this runs), and written. */
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { emptyProject, applyOps, wizardProject } from '../packages/core/src/model.js';
import { sharedMesh, openEdges, weld } from '../packages/core/src/shells.js';
import { toOBJ, parseOBJ } from '../packages/core/src/io.js';
import { build } from '../packages/kernel/src/kernel.js';
import { export3MF, planPlate, signedVolume } from './src/export-3mf.js';
import { unzipStore } from './src/zip-store.js';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const { Manifold } = wasm;
/** The mesh with one set of vertices for each flat face, a rounding step apart from its neighbour's, the way a B-rep kernel meshes. */
function byFace({ pos, idx }) {
  const at = new Map(), out = [], tri = [];
  for (let t = 0; t < idx.length; t += 3) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((q) => pos[idx[t + k] * 3 + q])), u = p[1].map((v, i) => v - p[0][i]), w = p[2].map((v, i) => v - p[0][i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1, m = n.map((v) => v / l);
    const face = `${m.map((v) => v.toFixed(3))}|${(m[0] * p[0][0] + m[1] * p[0][1] + m[2] * p[0][2]).toFixed(2)}`, slip = ((face.length * 7 + face.charCodeAt(1)) % 5 - 2) * 4e-6;
    for (const q of p) { const key = `${face}/${q}`; if (!at.has(key)) { at.set(key, out.length / 3); out.push(...q.map((v) => v + slip)); } tri.push(at.get(key)); }
  }
  return { pos: new Float32Array(out), idx: new Uint32Array(tri) };
}
const objects = (bytes) => { const x = new TextDecoder().decode(unzipStore(bytes)['3D/3dmodel.model']); return [...x.matchAll(/<object [^>]*name="([^"]*)".*?<\/object>/gs)].map(([o, name]) => ({ name, pos: [...o.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].flatMap((m) => m.slice(1).map(Number)), idx: [...o.matchAll(/v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].flatMap((m) => m.slice(1).map(Number)) })); };

test('every kind of body: each edge in the file is shared by two triangles, and nothing moves', async () => {
  const S = standInSession(), P0 = starterProject(), cases = [{}, { style: 'organic' }, { style: 'bullet' }, { style: 'cell' }, { architecture: 'clamshell' }, { architecture: 'snap' }, { architecture: 'slide' }].map((o) => [JSON.stringify(o), applyOps(P0, [{ op: 'design_enclosure', ...o }], { actor: 'user' }).project]);
  for (const [what, P] of [...cases, ['wizard', wizardProject()]]) {
    const b = what === 'wizard' ? build(P, wasm) : await S.build(P), bodies = b.bodies.filter((x) => !x.ghost && x.mesh.idx.length).map((x) => ({ name: x.name, mesh: { pos: x.mesh.pos, idx: x.mesh.idx } })), split = bodies.map((x) => ({ name: x.name, mesh: byFace(x.mesh) }));
    assert.ok(split.every((x) => openEdges(x.mesh.pos, x.mesh.idx) > 0), what);
    const plan = planPlate(split, P), files = objects(export3MF(split, P).bytes); assert.deepEqual(files.map((o) => o.name), bodies.map((x) => x.name));
    files.forEach((o, i) => {
      const m = bodies[i].mesh, v = Math.abs(signedVolume(m.pos, m.idx)); assert.ok(openEdges(o.pos, o.idx) <= openEdges(m.pos, m.idx), `${what} ${o.name}: ${openEdges(o.pos, o.idx)} open edges`);
      assert.ok(Math.abs(signedVolume(o.pos, o.idx) - v) < 1e-3 * v + 0.01, `${what} ${o.name}: the volume stays`); assert.ok(o.idx.every((q) => q < o.pos.length / 3)); assert.equal(plan.objects[i].at.length, 2);
    });
    const obj = parseOBJ(await toOBJ(split.slice(0, 1)).text()); assert.ok(openEdges(obj.pos, obj.idx) <= openEdges(bodies[0].mesh.pos, bodies[0].mesh.idx), `${what}: OBJ`);
  }
});

test('welding keeps small things and touching pieces', () => {
  const mesh = (m) => { const g = m.getMesh(); return { pos: Float32Array.from(g.vertProperties), idx: Uint32Array.from(g.triVerts) }; };
  // a 0.01 mm step is a step
  const step = byFace(mesh(Manifold.cube([10, 10, 5]).add(Manifold.cube([5, 10, 5.01])))), s = sharedMesh(step.pos, step.idx); assert.equal(openEdges(s.pos, s.idx), 0); assert.ok(new Set(Array.from({ length: s.pos.length / 3 }, (_, i) => s.pos[i * 3 + 2].toFixed(3))).size >= 3);
  // two cubes that meet along one edge stay two pieces, whether the mesh came whole or by face
  const two = mesh(Manifold.compose([Manifold.cube([5, 5, 5]), Manifold.cube([5, 5, 5]).translate([5, 5, 0])])); assert.equal(sharedMesh(two.pos, two.idx).pos, two.pos, 'a mesh that is right already is not touched');
  const parts = byFace(two), t = sharedMesh(parts.pos, parts.idx); assert.equal(openEdges(t.pos, t.idx), 0); assert.equal(t.idx.length, two.idx.length);
  // a triangle that welding folds flat is left out, and with it the crack it stood for
  const w = weld([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0.00001], [0, 1, 2, 1, 3, 2]); assert.equal(w.idx.length, 3);
});
