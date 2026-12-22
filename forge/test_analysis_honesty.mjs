// Track C (analysis honesty): a contact mount attaches to ANY exposed face inside its box (a rail channel), mounts / fixed faces / loads
// that match nothing warn, and the Thermal 3D result carries per-part mean and peak temperatures (rows part_mean.* / part_peak.*) that
// the Analyze pane shows as a table. All geometry is generated here.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { emptyProject, applyOps, migrate } from '../packages/core/src/model.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { partTempRows } from './src/analysis/part-temps.js';

let wasm; before(async () => { wasm = await Module(); wasm.setup(); });
const T3 = 'xyz.mdhv.thermal-3d', ST = 'xyz.mdhv.structural';
const th = {}; new Function('__core', fs.readFileSync('examples/ext/thermal-3d/main.js', 'utf8'))(th);
const st = {}; new Function('__core', fs.readFileSync('examples/ext/structural/main.js', 'utf8'))(st);
const inputOf = (P) => { const B = build(P, wasm); try { return prepareInput(P, B); } finally { B.dispose(); } };
const cond = (list, item) => ({ op: 'set_condition', list, item });
const feat = (feature) => ({ op: 'add_feature', feature });
/** A 40 x 30 x 20 mm ABS block with a 12 mm wide, 10 mm deep U channel cut along y from the top: the channel floor faces +z at z = 10. */
function channel({ mounts = [], ext = {}, ops = [] } = {}) {
  let P = applyOps(migrate(emptyProject()), [feat({ type: 'box', body: 'Rail', size: [40, 30, 20], anchor: 'bottom', pos: [0, 0, 0] }), feat({ type: 'box', body: 'Rail', op: 'cut', size: [12, 34, 12], anchor: 'bottom', pos: [0, 0, 10] }),
    { op: 'set_body_material', body: 'Rail', material: 'abs' }, { op: 'set_ambient', ambient: { temperature_K: 298.15 } }, cond('heat', { id: 'h', target: { body: 'Rail' }, power_W: 2 }), ...mounts.map((m) => cond('mounts', m)), ...ops]).project;
  P.ext = { [T3]: { settings: { quality: 'draft', backend: 'cpu', ...ext } } };
  return P;
}
const IN = { id: 'rail', kind: 'contact', body: 'Rail', face: '+z', box: [-6, 6, -15, 15, 9.5, 10.5], conductance_W_m2K: 800 };

test('thermal-3d: a contact mount boxed on a rail channel floor (not at the bounding-box extreme) carries heat', () => {
  const none = th.simulateSync(inputOf(channel()));
  assert.ok(Math.abs(none.q.contact) < 1e-12, 'no mount, no contact heat');
  const r = th.simulateSync(inputOf(channel({ mounts: [IN] })));
  assert.ok(r.q.contact > 0.3, `contact heat ${r.q.contact} W is non-zero`);
  assert.ok(!r.model.warnings.some((w) => /matches no exposed face/.test(w)), 'a matched mount does not warn');
  assert.ok(r.maxTK < none.maxTK, 'the sunk channel runs cooler');
  // the same mount without a box still means the outermost +z face (the top), not the channel floor
  const top = th.simulateSync(inputOf(channel({ mounts: [{ ...IN, box: undefined }] })));
  assert.ok(top.q.contact > 0 && Math.abs(top.q.contact - r.q.contact) > 1e-6);
});

test('thermal-3d: a mount or a fixed-temperature face that matches no exposed face warns; a matching one does not', () => {
  const ghost = th.simulateSync(inputOf(channel({ mounts: [{ ...IN, id: 'ghost', box: [100, 110, 0, 1, 0, 1] }] })));
  assert.ok(ghost.model.warnings.some((w) => /Mount "ghost".*matches no exposed face/.test(w)));
  assert.ok(Math.abs(ghost.q.contact) < 1e-12);
  const nobox = th.simulateSync(inputOf(channel({ mounts: [{ id: 'bare', kind: 'contact', body: 'Rail', face: '+z', conductance_W_m2K: 800 }] })));
  assert.ok(!nobox.model.warnings.some((w) => /Mount "bare"/.test(w)));
  const fx = th.simulateSync(inputOf(channel({ mounts: [IN], ext: { fixed: [{ face: '-x', T_C: 20, box: [50, 60, 0, 1, 0, 1] }] } })));
  assert.ok(fx.model.warnings.some((w) => /Fixed-temperature face \(-x, 20 °C, box\) matches no exposed face/.test(w)));
  const fx2 = th.simulateSync(inputOf(channel({ ext: { fixed: [{ face: '-x', T_C: 20 }] } })));
  assert.ok(!fx2.model.warnings.some((w) => /Fixed-temperature face/.test(w)));
  // a heat target that matches nothing already warned: keep it so
  const P0 = channel(); P0.pcb = { ...P0.pcb, components: [{ name: 'far', kind: 'box', role: 'component', box: [200, 210, 200, 210, 200, 205] }] };
  const h0 = th.simulateSync(inputOf(applyOps(P0, [cond('heat', { id: 'lost', target: { pcb: 'far' }, power_W: 1 })]).project));
  assert.ok(h0.model.warnings.some((w) => /Heat source "lost".*no voxels/.test(w)));
});

test('structural: a support or load that matches no exposed face warns (on a channel too); a boxed support inside the channel holds', () => {
  const base = (mounts, loads) => { const P = channel({ mounts: [], ops: [] }); const Q = applyOps(P, [...mounts.map((m) => cond('mounts', m)), ...loads.map((l) => cond('loads', l))]).project; Q.ext = { [ST]: { settings: { backend: 'cpu', h_mm: 2 } } }; return Q; };
  const opts = st.parseSettings({ h_mm: 2 }).settings, mk = (P) => st.buildModel(inputOf(P), opts, { backendKind: 'cpu', device: 'laptop' });
  const ok = mk(base([{ id: 'jaw', kind: 'fixed', body: 'Rail', face: '+z', box: [-6, 6, -15, 15, 9.5, 10.5] }], [{ id: 'f', kind: 'force', body: 'Rail', face: '-z', vector_N: [0, 0, -5] }]));
  assert.equal(ok.supports.length, 1); assert.ok(ok.supports[0].faces > 0 && !ok.warnings.some((w) => /matches no exposed/.test(w)));
  const bad = mk(base([{ id: 'wall', kind: 'fixed', body: 'Rail', face: '-x' }, { id: 'ghost', kind: 'fixed', body: 'Rail', face: '+z', box: [100, 110, 0, 1, 0, 1] }], [{ id: 'lost', kind: 'force', body: 'Rail', face: '+x', box: [100, 110, 0, 1, 0, 1], vector_N: [1, 0, 0] }]));
  assert.ok(bad.warnings.some((w) => /Mount "ghost".*matches no exposed faces/.test(w)) && bad.warnings.some((w) => /Load "lost".*matches no exposed faces/.test(w)));
});

test('thermal-3d: per-part mean and peak temperatures from the keep-out cells, hot part hottest, assumed power marked', () => {
  let P = applyOps(migrate(emptyProject()), [feat({ type: 'box', body: 'Case', size: [60, 40, 25], anchor: 'bottom', pos: [0, 0, 0] }), feat({ type: 'box', body: 'Case', op: 'cut', size: [56, 36, 21], anchor: 'bottom', pos: [0, 0, 2] }),
    { op: 'set_body_material', body: 'Case', material: 'abs' }, { op: 'set_ambient', ambient: { temperature_K: 298.15 } }]).project;
  P.pcb = { ...P.pcb, components: [{ name: 'board', kind: 'box', role: 'board', box: [-25, 25, -16, 16, 6, 7.6] }, { name: 'laser', kind: 'box', role: 'component', box: [-12, -4, -4, 4, 7.6, 12], limit_C: 70 }, { name: 'battery', kind: 'box', role: 'component', box: [6, 22, -8, 8, 7.6, 14] }] };
  P = applyOps(P, [cond('heat', { id: 'hl', target: { pcb: 'laser' }, power_W: 3 }), cond('heat', { id: 'hb', target: { pcb: 'battery' }, power_W: 0.2, assumed: true })]).project;
  P.ext = { [T3]: { settings: { quality: 'draft', backend: 'cpu' } } };
  const r = th.simulateSync(inputOf(P)), rows = r.parts;
  const table = partTempRows({ summary: rows });
  assert.deepEqual(table.map((x) => x.name).sort(), ['battery', 'board', 'laser']);
  assert.equal(table[0].name, 'laser', 'the 3 W part is hottest');
  const get = (n) => table.find((x) => x.name === n);
  for (const x of table) { assert.ok(x.peak >= x.mean - 1e-9 && x.mean > 24.9, `${x.name}: peak >= mean > ambient`); }
  assert.ok(get('laser').mean > get('battery').mean + 1, 'the laser is clearly hotter than the battery');
  assert.equal(get('laser').limit, 70); assert.equal(get('battery').limit, null);
  assert.equal(get('battery').assumed, true); assert.equal(get('laser').assumed, false); assert.equal(get('laser').power_W, 3);
  assert.ok(Math.abs(get('laser').peak - (r.maxCK - 273.15)) < 1e-6, 'the hottest part peak is the max component temperature');
  assert.ok(rows.every((x) => /^[\w.-]{1,60}$/.test(x.metric)), 'row names pass result validation');
});
