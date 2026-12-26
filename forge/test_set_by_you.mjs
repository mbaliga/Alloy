/* A default stands in only while nothing is set: every value a person gives an analysis is the one it runs with, whatever the default would have been. Headless. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, migrate } from '../packages/core/src/model.js';
import { seedOps, withDefaults, assumedOf, ASSUMED_FOR } from '../packages/core/src/analysis/defaults.js';
import { prepareInput } from '../packages/core/src/analysis/setup.js';
import { designKey } from './src/design-key.js';
import { starterProject } from './src/starter.js';

const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, P0 = apply(starterProject(), { op: 'design_enclosure' }), KINDS = Object.keys(ASSUMED_FOR);
const ST = 'xyz.mdhv.structural', AF = 'xyz.mdhv.airflow', runWith = (P, k) => prepareInput(P, null, { analysis: k }).project, FACES = ['+x', '-x', '+y', '-y', '+z', '-z'];
/** What Run writes into the project first (the Analyze pane's materialize), for every analysis in turn. */
const ranAll = (P) => KINDS.reduce((Q, k) => { const o = seedOps(Q, null, ASSUMED_FOR[k]).ops; return o.length ? apply(Q, ...o) : Q; }, P);

test('the direction somebody picks for down is the one every analysis runs with, "-z" too', () => {
  for (const start of [P0, ranAll(P0)]) for (const g of FACES) {
    const P = apply(start, { op: 'set_ambient', ambient: { gravity: g } }); assert.equal(ranAll(P).analysis.conditions.ambient.gravity, g, `${g} after a run`);
    for (const k of KINDS) assert.equal(runWith(P, k).analysis.conditions.ambient.gravity, g, `${g} in ${k}`);
    assert.equal(runWith(P, 'structural').ext[ST].settings.preset_dir, g, 'the assumed drop falls that way'); assert.equal(apply(P, { op: 'design_enclosure', wall: 2 }).analysis.conditions.ambient.gravity, g, 'and a new design keeps it');
  }
});
test('a project nobody set a direction in still lies flat, an older one that holds the untouched "-z" too', () => {
  const old = JSON.parse(JSON.stringify(P0)); old.analysis.conditions.ambient = { temperature_K: 298.15, airspeed_ms: 0, gravity: '-z' }; const P = migrate(old);
  assert.equal(P.analysis.conditions.ambient.gravity_set, undefined); for (const k of KINDS) assert.equal(runWith(P, k).analysis.conditions.ambient.gravity, '-y', k);
  const ran = ranAll(P); assert.equal(ran.analysis.conditions.ambient.gravity, '-y'); assert.equal(ran.analysis.conditions.ambient.gravity_set, undefined, 'the default is not somebody\'s choice'); assert.equal(designKey(ran, null), designKey(P, null), 'writing it down is not another design');
  assert.equal(apply(P, { op: 'set_ambient', ambient: { temperature_K: 310 } }).analysis.conditions.ambient.gravity_set, undefined);
});
test('an air speed takes the place of the assumed still air', () => {
  const P = apply(ranAll(P0), { op: 'set_ambient', ambient: { airspeed_ms: 2 } }), s = runWith(P, 'airflow').ext[AF].settings; assert.notEqual(s.mode, 'natural'); assert.ok(!s.assumed_mode && s.max_seconds === undefined); assert.ok(!assumedOf(P).some((a) => a.kind === 'airflow'));
  assert.equal(ranAll(apply(P, { op: 'set_ambient', ambient: { airspeed_ms: 0 } })).ext[AF].settings.mode, 'natural', 'no air speed again: still air stands in again');
  const own = apply(P0, { op: 'ext_set', id: AF, key: 'settings', value: { mode: 'natural', max_seconds: 40 } }, { op: 'set_ambient', ambient: { airspeed_ms: 2 } }); assert.deepEqual(own.ext[AF].settings, { mode: 'natural', max_seconds: 40 }, 'still air that was picked stays');
});
test('a load takes the place of the assumed drop, a hold that of the assumed base; the order of run and edit does not matter', () => {
  const load = { op: 'set_condition', list: 'loads', item: { id: 'l1', kind: 'force', body: 'Shell', face: '+y', vector_N: [0, -20, 0] } }, hold = { op: 'set_condition', list: 'mounts', item: { id: 'm1', kind: 'fixed', body: 'Cap', face: '+x' } };
  const bare = structuredClone(P0); bare.analysis.conditions.mounts = []; delete bare.ext[ST].settings;
  const of = (P) => { const Q = withDefaults(P, null, ASSUMED_FOR.structural).project; return JSON.stringify([Q.analysis.conditions.mounts, Q.analysis.conditions.loads, (Q.ext[ST] || {}).settings || {}]); };
  assert.equal(of(apply(ranAll(P0), load, hold)), of(apply(bare, load, hold))); assert.deepEqual(JSON.parse(of(apply(ranAll(P0), load, hold)))[0].map((m) => m.id), ['m1']); assert.equal(JSON.parse(of(apply(P0, load)))[2].preset, undefined);
  const own = apply(P0, { op: 'ext_set', id: ST, key: 'settings', value: { preset: 'recoil', preset_g: 500 } }, load); assert.equal(own.ext[ST].settings.preset, 'recoil', 'a preset that was picked stays beside the load');
  assert.equal(apply(P0, { op: 'set_condition', list: 'mounts', item: { id: 'c1', kind: 'contact', body: 'Shell', face: '-y', conductance_W_m2K: 100 } }).analysis.conditions.mounts.length, 2, 'a heat contact holds nothing');
});
test('heat, the duty and the room that were set are left alone by every default', () => {
  const P = apply(P0, { op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: P0.pcb.components.find((c) => c.role === 'board').name }, power_W: 0 } }, { op: 'set_ambient', ambient: { temperature_K: 310 } }, { op: 'set_duty', duty: { ...P0.analysis.conditions.duty, assumed: undefined, life: { ...P0.analysis.conditions.duty.life, years: 9 } } });
  for (const k of KINDS) { const c = runWith(P, k).analysis.conditions; assert.deepEqual([c.heat.length, c.heat[0].power_W, c.ambient.temperature_K, c.duty.life.years], [1, 0, 310, 9], k); }
});
