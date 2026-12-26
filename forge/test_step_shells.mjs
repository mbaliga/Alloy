// The faceted STEP file: a hollow body is one solid with a void, a body in pieces is one solid per piece, and every shell is closed and faces the right way.
// The file is read back entity by entity: each shell's edges are used once in each direction, and its signed volume comes from its own loops.
//   node --test test_step_shells.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { toSTEP } from '../packages/core/src/io.js';

let M;
before(async () => { const w = await Module(); w.setup(); M = w.Manifold; });
const mesh = (m) => { const g = m.getMesh(), n = g.numProp, pos = new Float32Array(g.numVert * 3); for (let v = 0; v < g.numVert; v++) for (let k = 0; k < 3; k++) pos[v * 3 + k] = g.vertProperties[v * n + k]; return { pos, idx: Uint32Array.from(g.triVerts) }; };
const cube = (s, at = [0, 0, 0]) => M.cube([s, s, s], true).translate(at);

/** The solids of a STEP text: [{ kind, name, outer: volume, voids: [volume] }]; throws when a shell is not closed or a face's plane points against its loop. */
async function read(blob) {
  const text = await blob.text(), at = new Map([...text.matchAll(/^#(\d+)=(\w*)\((.*)\);$/gm)].map((m) => [m[1], { type: m[2], args: m[3] }])), refs = (s) => [...s.matchAll(/#(\d+)/g)].map((m) => m[1]);
  const get = (id, type) => { const e = at.get(id); assert.ok(e, `#${id} is there`); if (type) assert.equal(e.type, type); return e; }, nums = (id) => get(id).args.match(/\((.*)\)/)[1].split(',').map(Number);
  const seen = new Set();
  const shell = (id) => {
    const use = new Map(); let vol = 0;
    for (const fid of refs(get(id, 'CLOSED_SHELL').args)) {
      assert.ok(!seen.has(fid), 'a face belongs to one shell'); seen.add(fid);
      const fr = refs(get(fid, 'ADVANCED_FACE').args), plane = fr.pop(), n = nums(refs(get(refs(get(plane, 'PLANE').args)[0]).args)[1]), area = [0, 0, 0];
      for (const bid of fr) {
        const pts = refs(get(refs(get(bid).args)[0], 'EDGE_LOOP').args).map((oe) => {
          const o = get(oe, 'ORIENTED_EDGE'), ec = refs(o.args)[0], fwd = /\.T\.$/.test(o.args), [va, vb] = refs(get(ec, 'EDGE_CURVE').args);
          const u = use.get(ec) || []; u.push(fwd); use.set(ec, u); return nums(refs(get(fwd ? va : vb, 'VERTEX_POINT').args)[0]);
        });
        for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], x = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; for (let k = 0; k < 3; k++) area[k] += x[k] / 2; }
        const p = pts[0]; fr.p = fr.p || p;
      }
      assert.ok(area[0] * n[0] + area[1] * n[1] + area[2] * n[2] > 0, 'the plane faces the way the loop runs'); vol += (area[0] * fr.p[0] + area[1] * fr.p[1] + area[2] * fr.p[2]) / 3;
    }
    for (const u of use.values()) assert.deepEqual([...u].sort(), [false, true], 'closed: each edge once in each direction');
    return Math.round(vol * 10) / 10;
  };
  const listed = refs(text.match(/ADVANCED_BREP_SHAPE_REPRESENTATION\((.*)\);/)[1]).slice(1, -1);
  return listed.map((id) => { const e = at.get(id), r = refs(e.args); return { kind: e.type, name: e.args.match(/^'([^']*)'/)[1], outer: shell(r[0]), voids: r.slice(1).map((v) => { const o = get(v, 'ORIENTED_CLOSED_SHELL'); assert.match(o.args, /^'',\*,#\d+,\.T\.$/); return shell(refs(o.args)[0]); }) }; });
}

test('a solid block is one plain solid, named as the body', async () => {
  assert.deepEqual(await read(toSTEP([{ name: 'Block', mesh: mesh(cube(10)) }])), [{ kind: 'MANIFOLD_SOLID_BREP', name: 'Block', outer: 1000, voids: [] }]);
});
test('a closed hollow box is one solid with a void that faces into the hollow', async () => {
  assert.deepEqual(await read(toSTEP([{ name: 'Box', mesh: mesh(cube(10).subtract(cube(6))) }])), [{ kind: 'BREP_WITH_VOIDS', name: 'Box', outer: 1000, voids: [-216] }]);
  const two = await read(toSTEP([{ name: 'Box', mesh: mesh(cube(20).subtract(cube(4, [-5, 0, 0])).subtract(cube(6, [5, 0, 0]))) }])); assert.equal(two.length, 1); assert.deepEqual([...two[0].voids].sort((a, b) => a - b), [-216, -64]);
});
test('a body in pieces is one solid per piece; a loose piece inside a hollow is its own solid; each void goes to its own piece', async () => {
  const r = await read(toSTEP([{ name: 'Feet', mesh: mesh(cube(4).add(cube(2, [10, 0, 0]))) }, { name: 'One', mesh: mesh(cube(3)) }]));
  assert.deepEqual(r.map((q) => [q.kind, q.name, q.outer]).sort((a, b) => a[2] - b[2]), [['MANIFOLD_SOLID_BREP', r.find((q) => q.outer === 8).name, 8], ['MANIFOLD_SOLID_BREP', 'One', 27], ['MANIFOLD_SOLID_BREP', r.find((q) => q.outer === 64).name, 64]]);
  assert.deepEqual(r.filter((q) => q.name !== 'One').map((q) => q.name), ['Feet 1', 'Feet 2']);
  const rattle = await read(toSTEP([{ name: 'Rattle', mesh: mesh(cube(10).subtract(cube(6)).add(cube(2))) }])); assert.deepEqual(rattle.map((q) => [q.kind, q.outer, q.voids]).sort((a, b) => a[1] - b[1]), [['MANIFOLD_SOLID_BREP', 8, []], ['BREP_WITH_VOIDS', 1000, [-216]]]);
  const nest = await read(toSTEP([{ name: 'Nest', mesh: mesh(cube(20).subtract(cube(16)).add(cube(10).subtract(cube(6)))) }])); assert.deepEqual(nest.map((q) => [q.outer, q.voids]).sort((a, b) => a[0] - b[0]), [[1000, [-216]], [8000, [-4096]]]);
});
test('a mesh with its own corners on every face, one that is inside out, and two blocks that share an edge', async () => {
  const m = mesh(cube(10).subtract(cube(6))), loose = { pos: new Float32Array([...m.idx].flatMap((v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]])), idx: Uint32Array.from(m.idx, (_, i) => i) };
  assert.deepEqual((await read(toSTEP([{ name: 'L', mesh: loose }]))).map((q) => [q.kind, q.outer, q.voids]), [['BREP_WITH_VOIDS', 1000, [-216]]]);
  const c = mesh(cube(10)), out = Uint32Array.from(c.idx); for (let i = 0; i < out.length; i += 3) [out[i], out[i + 1]] = [out[i + 1], out[i]];
  assert.deepEqual((await read(toSTEP([{ name: 'I', mesh: { pos: c.pos, idx: out } }]))).map((q) => [q.kind, q.outer]), [['MANIFOLD_SOLID_BREP', 1000]]);
  const a = mesh(cube(10, [-5, -5, 0])), b = mesh(cube(10, [5, 5, 0])), pos = [...a.pos], to = [];
  for (let v = 0; v < b.pos.length / 3; v++) { const p = [...b.pos.slice(v * 3, v * 3 + 3)]; let i = -1; for (let q = 0; q < a.pos.length / 3; q++) if (p.every((x, k) => x === a.pos[q * 3 + k])) i = q; if (i < 0) { i = pos.length / 3; pos.push(...p); } to.push(i); }
  const s = toSTEP([{ name: 'E', mesh: { pos: Float32Array.from(pos), idx: Uint32Array.from([...a.idx, ...[...b.idx].map((v) => to[v])]) } }]), text = await s.text();
  assert.equal((text.match(/=MANIFOLD_SOLID_BREP/g) || []).length, 2, 'they touch along one edge: two solids');
});
