// Body names (packages/core/src/bodies.js): every field that holds one is known, rename_body reaches all of them, the lists of names are complete, and an analysis
// that could not use a condition that was set never says that the design holds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { build } from '../packages/kernel/src/kernel.js';
import { TYPES, fieldsFor, defaultFeature, emptyProject, applyOps, migrate } from '../packages/core/src/model.js';
import { BODY_FIELDS, bodyNames, madeBodies } from '../packages/core/src/bodies.js';
import { newJoint } from '../packages/core/src/analysis/durability.js';
import { resolveSetup, prepareInput } from '../packages/core/src/analysis/setup.js';
import { finalizeResult, validateResult, checkOutcome, summaryOf } from './src/analysis/result.js';
import { flagRows } from './src/analysis/risk.js';
import { fillNotRun } from './src/analysis/scorecard.js';
import { verdictFor } from './src/analysis/verdict.js';
import fs from 'node:fs';

const wasm = await Module(); wasm.setup();
const user = (P, ops) => applyOps(P, ops, { actor: 'user' }).project;
const feature = (type, o = {}) => ({ op: 'add_feature', feature: { type, ...o } });
// text fields that are not body names: labels, sketch names, assets, parts
const OTHER_TEXT = new Set(['name', 'body', 'profile', 'profiles', 'path', 'asset', 'part', 'text', 'twist', 'taper', 'bulge', 'leanX', 'leanY', 'lobeAmp', 'lobePhase', 'width', 'height', 'offset']);

test('every text field of every feature type is either a known body field or known not to be one', () => {
  for (const t of Object.keys(TYPES)) for (const fd of fieldsFor(t)) if (fd.kind === 'text' && !OTHER_TEXT.has(fd.k)) assert.ok((BODY_FIELDS[t] || []).includes(fd.k), `${t}.${fd.k} is a text field nobody classified: a body name goes into BODY_FIELDS`);
  for (const [t, ks] of Object.entries(BODY_FIELDS)) for (const k of ks) assert.ok(fieldsFor(t).some((f) => f.k === k && f.kind === 'text'), `${t}.${k}`);
});

/** A project that names the body "Old" everywhere a document can. */
function everywhere() {
  const P = emptyProject();
  for (const t of Object.keys(TYPES)) for (const k of ['body', ...(BODY_FIELDS[t] || [])]) P.features.push(defaultFeature(t, { name: `${t} ${k}`, body: 'Keep', ...(t === 'enclosure' ? { capBody: 'KeepCap' } : {}), [k]: 'Old' }));
  P.bodies = { Keep: {}, Old: { color: '#123456', material: 'petg', print: { orient: 'top' }, hidden: false }, Last: {} };
  P.analysis.conditions = { ...P.analysis.conditions, heat: [{ id: 'h', target: { body: 'Old' }, power_W: 1 }], mounts: [{ id: 'm', kind: 'fixed', body: 'Old', face: '-z' }, { id: 'k', kind: 'contact', body: 'Keep', face: '-z', conductance_W_m2K: 5 }], loads: [{ id: 'l', kind: 'force', body: 'Old', face: '+z', vector_N: [0, 0, -5] }] };
  P.joints = [newJoint({ clamps: [{ body: 'Old', thickness_mm: 3 }, { body: 'Keep', thickness_mm: 3 }], anchor: { body: 'Old', length_mm: 5 }, thread_in: 'plastic' })];
  P.ext = { 'xyz.mdhv.structural': { settings: { preloads: [{ axis: 'z', center: [0, 0, 0], radius_mm: 3, force_N: 100, body: 'Old' }] } }, 'xyz.mdhv.thermal-3d': { settings: { fixed: [{ face: '-z', T_C: 20, body: 'Old' }] } }, 'com.example.other': { body: 'Old' } };
  return P;
}

test('rename_body: no reference keeps the old name, other names and a package\'s own data stay, the row keeps its place', () => {
  const P = everywhere(), r = applyOps(P, [{ op: 'rename_body', body: 'Old', to: 'New' }]), Q = r.project;
  const text = (p) => JSON.stringify({ ...p, features: p.features.map((f) => ({ ...f, name: '' })), ext: { ...p.ext, 'com.example.other': null } });
  assert.ok(!text(Q).includes('"Old"')); assert.equal(text(Q), text(P).replaceAll('"Old"', '"New"'), 'and nothing else changed');
  assert.equal(Q.ext['com.example.other'].body, 'Old', 'a package owns its own storage'); assert.deepEqual(Object.keys(Q.bodies), ['Keep', 'New', 'Last']);
  assert.match(r.log[0], /Old → New: \d+ steps, 1 heat source, 1 mount, 1 load, 1 joint, 2 analysis settings/);
  assert.ok(JSON.stringify(P).includes('"Old"'), 'the input is not touched');
});

test('rename_body: the names a kernel uses for blank fields count; a taken name, a locked body, a missing one and a bad name are refused', () => {
  let P = emptyProject(); P.features = [defaultFeature('enclosure', { body: '', capBody: '', architecture: 'snap' }), defaultFeature('keep_from', { body: '' })];
  const Q = user(P, [{ op: 'rename_body', body: 'Shell', to: 'Base' }, { op: 'rename_body', body: 'Cap', to: 'Lid' }]);
  assert.deepEqual([Q.features[0].body, Q.features[0].capBody, Q.features[1].body], ['Base', 'Lid', 'Base']);
  P = user(emptyProject(), [feature('box', { body: 'A' }), feature('split', { body: 'A', other: 'B', offset: 0 }), feature('box', { body: 'PCB', op: 'ref' })]);
  const no = (to, re, body = 'A', p = P) => assert.throws(() => applyOps(p, [{ op: 'rename_body', body, to }]), re);
  no('B', /already exists/); no('PCB', /already exists/); no('', /1 to 60/); no('*', /1 to 60/); no('X|Y', /without/); no('Z', /no body "Q"/, 'Q');
  no('Z', /locked/, 'A', { ...P, bodies: { A: { locked: true } } });
  const s = { ...P, bodies: { A: { color: '#fff' }, Gone: { material: 'abs' } } };
  assert.deepEqual(user(s, [{ op: 'rename_body', body: 'A', to: 'Gone' }]).bodies, { Gone: { color: '#fff' } }, 'leftover settings of a body that is gone do not hold its name');
});

test('a split half and a cap are bodies: a material, a joint, a mount and a load can name them, with or without other bodies having settings', () => {
  let P = user(emptyProject(), [feature('box', { body: 'Case', size: [40, 30, 20] }), feature('split', { body: 'Case', other: 'Lid', offset: 0 }), feature('combine', { body: 'Case', tool: 'Lid', keepTool: 'yes', result: 'Both' }), feature('mirror_body', { body: 'Case', into: 'Twin' })]);
  assert.deepEqual([...madeBodies(P)].sort(), ['Both', 'Case', 'Lid', 'Twin']);
  for (const meta of [{}, { Case: { color: '#fff' } }]) for (const b of bodyNames(P)) {
    const Q = user({ ...P, bodies: meta }, [{ op: 'set_body_material', body: b, material: 'petg' }, { op: 'set_joint', joint: newJoint({ clamps: [{ body: b, thickness_mm: 2 }] }) },
      { op: 'set_condition', list: 'heat', item: { id: 'h', target: { body: b }, power_W: 1 } }, { op: 'set_condition', list: 'mounts', item: { id: 'm', kind: 'fixed', body: b, face: '-z' } }, { op: 'set_condition', list: 'loads', item: { id: 'l', kind: 'pressure', body: b, face: '+z', pressure_Pa: 10 } }]);
    assert.equal(Q.bodies[b].material, 'petg');
  }
  for (const item of [{ id: 'l', kind: 'pressure', body: 'Nope', face: '+z', pressure_Pa: 10 }]) assert.throws(() => user(P, [{ op: 'set_condition', list: 'loads', item }]), /no body "Nope"/);
  // an entry whose body has gone since does not stop the others from being edited
  P.analysis.conditions.loads = [{ id: 'old', kind: 'pressure', body: 'Gone', face: '+z', pressure_Pa: 10 }]; P.bodies = { Case: {} };
  P = user(P, [{ op: 'set_condition', list: 'mounts', item: { id: 'm', kind: 'fixed', body: 'Case', face: '-z' } }, { op: 'set_ambient', ambient: { temperature_K: 300 } }, { op: 'remove_condition', list: 'loads', id: 'old' }]);
  assert.equal(P.analysis.conditions.loads.length, 0);
  assert.throws(() => applyOps({ ...P, bodies: { Lid: { locked: true } } }, [{ op: 'add_feature', feature: { type: 'split', body: 'Case', other: 'Lid' } }]), /locked/, 'a split does not write into a locked body');
});

const core = {}; new Function('__core', fs.readFileSync('examples/ext/structural/main.js', 'utf8'))(core);
const beam = (load) => { const P = user(migrate(emptyProject()), [feature('box', { body: 'Block', size: [40, 10, 10], anchor: 'min' }), { op: 'set_condition', list: 'mounts', item: { id: 'w', kind: 'fixed', body: 'Block', face: '-x' } }, { op: 'set_condition', list: 'loads', item: { id: 'push', kind: 'force', body: 'Block', face: '+x', vector_N: [0, 0, -2000], ...load } }]);
  P.ext = { 'xyz.mdhv.structural': { settings: { backend: 'cpu', h_mm: 2.5 } } }; return P; };
async function strength(P) {
  const B = build(P, wasm);
  try {
    const input = prepareInput(P, B), raw = await core.runStructural(input, { signal: {}, progress() {} });
    const r = finalizeResult(raw, { id: 'xyz.mdhv.structural/structural', version: '0', inputsHash: 'x', unused: input.setup.unused || [] }); validateResult(r);
    return { r, v: verdictFor({ id: 'structural', result: r, setup: input.setup, settings: {} }) };
  } finally { B.dispose(); }
}

test('Strength after a rename still carries the load; a load that is left out is never "it survives"', async () => {
  const P = beam(), a = await strength(P); assert.equal(a.v.level, 'bad', a.v.text); assert.equal(a.r.unused, undefined);
  const b = await strength(user(P, [{ op: 'rename_body', body: 'Block', to: 'Arm' }])); assert.equal(b.v.text, a.v.text, 'the same answer under the new name');
  // what a rename that forgot the conditions left behind
  const Q = JSON.parse(JSON.stringify(P)); Q.features[0].body = 'Arm'; Q.analysis.conditions.mounts[0].body = 'Arm';
  const c = await strength(Q); assert.deepEqual(c.r.unused, [{ kind: 'load', id: 'push', why: 'there is no body "Block" in the design' }]);
  assert.equal(c.v.level, 'warn'); assert.match(c.v.text, /^Strength: cannot say whether it holds\. This run left out load "push" \(there is no body "Block"/); assert.doesNotMatch(c.v.text, /survives/);
  // a load the grid cannot place: only the package can know
  const d = await strength(beam({ box: [200, 210, 0, 10, 0, 10] })); assert.equal(d.r.unused[0].id, 'push'); assert.equal(d.v.level, 'warn');
});

test('the setup lists what cannot take part, per analysis; checks, flags and every verdict then do not pass', () => {
  const P = beam(); P.features[0].body = 'Arm'; P.analysis.conditions.heat = [{ id: 'u1', target: { pcb: 'U1' }, power_W: 2 }]; P.joints = [newJoint({ name: 'Post', clamps: [{ body: 'Block', thickness_mm: 2 }] })];
  const B = { bodies: [{ name: 'Arm' }] }, kinds = (analysis) => (resolveSetup(P, B, { analysis }).unused || []).map((u) => u.kind).sort();
  assert.deepEqual(kinds('structural'), ['load', 'mount']); assert.deepEqual(kinds('thermal-3d'), ['heat']); assert.deepEqual(kinds('fatigue'), ['joint', 'load', 'mount']); assert.deepEqual(kinds('joint-creep'), ['joint']); assert.deepEqual(kinds('mass-properties'), []); assert.equal(kinds(null).length, 4);
  const unused = [{ kind: 'load', id: 'push', why: 'gone' }], row = (metric, value, unit = '') => ({ metric, value, unit });
  const res = (summary, o = {}) => finalizeResult({ summary, validity: 'estimate', ...o }, { id: 'a/b', version: '1', inputsHash: 'h', unused });
  const flag = { id: 'fatigue:Arm', mechanism: 'fatigue', severity: 'info', body: 'Arm', where: [0, 0, 0], metric: 'life', value: 90, limit: 5, margin: 18, why: 'w', fix: { text: 'f', proposals: [] }, confidence: 'medium' };
  const cases = { 'thermal-estimate': res([row('total_heat', 2, 'W'), row('max_component_temp', 40, '°C'), row('max_outer_surface_temp', 30, '°C')]), 'thermal-3d': res([row('total_heat', 2, 'W'), row('max_temp', 40, '°C'), row('max_outer_surface_temp', 30, '°C')]),
    structural: res([row('max_von_mises', 1, 'MPa'), row('min_safety_factor', 30)]), fatigue: res([row('target_life', 5)], { flags: [flag] }), airflow: res([row('through_flow', 0.1)]), modal: res([row('first_mode', 100, 'Hz')], { flags: [] }), shock: res([], { flags: [] }), 'joint-creep': res([], { flags: [] }), 'runner-structural': res([row('min_safety_factor', 30)]) };
  for (const [id, result] of Object.entries(cases)) {
    const v = verdictFor({ id, result, setup: { bodies: [], conditions: { heat: [] } }, settings: {}, limits: {} });
    assert.equal(v.level, 'warn', id); assert.match(v.text, /^(Strength: c|C)annot (say|judge)[^.]*\. This run left out load "push"/, id); assert.doesNotMatch(v.text, /survives|looks fine|[Ll]ikely to last/, id);
  }
  const lo = { metric: 'm', op: '<=', unit: '' }, r = cases.structural;
  assert.equal(checkOutcome(lo, row('m', 1), 2, r).pass, false); assert.equal(checkOutcome(lo, row('m', 1), 2, r).severity, 'advisory'); assert.match(checkOutcome(lo, row('m', 1), 2, r).detail, /cannot judge/);
  assert.deepEqual([checkOutcome(lo, row('m', 3), 2, r).pass, checkOutcome(lo, row('m', 3), 2, r).severity], [false, 'hard'], 'a limit missed even so stays a fail'); assert.equal(checkOutcome(lo, row('m', 1), 2, { validity: 'estimate' }).pass, true);
  const fr = flagRows(cases.fatigue, { ext: 'e', analysis: 'fatigue', label: 'Fatigue' }); assert.ok(fr.every((x) => !x.pass)); assert.match(fr[0].label, /cannot judge/);
  const card = fillNotRun({ checks: [{ id: 'e:structural:sf', label: 'sf', pass: false, severity: 'advisory', detail: 'not run yet (Analyze > Run)' }], failed: [] }, { declared: [{ ext: 'e', item: { id: 'structural', checks: [{ id: 'sf', metric: 'min_safety_factor', op: '>=', limit: 2 }] } }], lastResult: () => r });
  assert.equal(card.checks[0].pass, false); assert.deepEqual(summaryOf(r).left_out, ['load push: gone']);
});
