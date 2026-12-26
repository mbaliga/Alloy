/* What names a wall of the case goes with it when the case is closed another way: button caps, light pipes, mounts, loads and held temperatures; and a step that fails for a reason of its own does not
   cost the case its look. Headless, on the mesh stand-in for the B-rep kernel. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps, migrate } from '../packages/core/src/model.js';
import { registerLibraries } from '../packages/core/src/part-types.js';
import { settle, stepsOnly, compactState } from '../packages/core/src/compact.js';
import { advises } from '../packages/core/src/labels.js';
import { projectFromParts } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';

const MAN = JSON.parse(fs.readFileSync(new URL('./examples/ext/component-library/alloy-extension.json', import.meta.url), 'utf8')); registerLibraries(MAN.id, MAN.contributes.libraries);
const S = standInSession(), run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }), apply = (P, ...ops) => run(P, ...ops).project;
const judge = async (P) => { const b = await S.build(P); try { return S.check(b.id, {}); } finally { S.dispose(b.id); } };
const PARTS = [['BOARD', [-30, 30, -17, 17, 0, 1.6]], ['SW1', [-27, -21, 8, 14, 1.6, 5.9]], ['LED1', [-17.5, -14.5, 2, 5, 1.6, 6.9]]];
const KINDS = [['sleeve', { compact: 0 }], ['sleeve', { compact: 1 }], ['sleeve', { compact: 2 }], ['clamshell', {}], ['snap', {}], ['slide', {}]], topOf = (a) => (a === 'sleeve' ? 'Shell' : 'Cap');
const made = (architecture, o = {}) => apply(projectFromParts(PARTS, 'top', 'a1'), { op: 'design_enclosure', asset: 'a1', architecture, ...o }, { op: 'add_button', part: 'SW1', type: 'tact-6x6' }, { op: 'add_light_pipe', part: 'LED1' });
const of = (P, type) => P.features.find((f) => f.type === type);

test('a button and a light pipe go through the top of the case, whichever way it is closed next', async () => {
  for (const [from, o] of KINDS) {
    const P = made(from, o);
    for (const to of ['sleeve', 'clamshell', 'snap', 'slide']) {
      if (to === from) continue;
      const r = run(P, { op: 'design_enclosure', architecture: to }), why = `${from} ${JSON.stringify(o)} to ${to}`;
      assert.deepEqual([of(r.project, 'button_cap').wall, of(r.project, 'light_pipe').wall], [topOf(to), topOf(to)], why);
      if (topOf(to) !== topOf(from)) assert.match(r.log.join('\n'), /moved with the case: "Button SW1", "Light pipe LED1"/, why);
      const sc = await judge(r.project), built = sc.checks.find((c) => c.id === 'features'); assert.ok(built.pass, `${why}: ${built.detail}`);
      if (to !== 'sleeve') assert.deepEqual(sc.checks.filter((c) => !c.pass && !advises(c)).map((c) => `${c.label}: ${c.detail}`), [], why);
    }
  }
});

test('a locked button is left alone and named; one of a project saved with the wrong wall is put right by the next design', () => {
  const P = made('sleeve'); of(P, 'button_cap').locked = true; const r = run(P, { op: 'design_enclosure', architecture: 'clamshell' });
  assert.equal(of(r.project, 'button_cap').wall, 'Shell'); assert.match(r.log.join('\n'), /check "Button SW1": it is locked/); assert.equal(of(r.project, 'light_pipe').wall, 'Cap');
  const old = JSON.parse(JSON.stringify(made('clamshell'))); of(old, 'button_cap').wall = 'Shell'; assert.equal(of(apply(migrate(old), { op: 'design_enclosure', clearance: 0.5 }), 'button_cap').wall, 'Cap');
});

test('loads, mounts and held temperatures stay on the side they were put on', () => {
  const on = (P) => { const c = P.analysis.conditions; return [...c.mounts, ...c.loads, ...P.ext['xyz.mdhv.thermal-3d'].settings.fixed].map((x) => `${x.id} ${x.body} ${x.face}`); };
  const P = apply(made('sleeve'), { op: 'set_condition', list: 'loads', item: { id: 'press', kind: 'force', body: 'Shell', face: '+y', vector_N: [0, -10, 0] } }, { op: 'set_condition', list: 'loads', item: { id: 'side', kind: 'pressure', body: 'Shell', face: '+z', pressure_Pa: 100 } },
    { op: 'set_condition', list: 'mounts', item: { id: 'held', kind: 'fixed', body: 'Shell', face: '-y' } }, { op: 'ext_set', id: 'xyz.mdhv.thermal-3d', key: 'settings', value: { fixed: [{ id: 'cold', body: 'Shell', face: '+y', temperature_K: 290 }] } });
  const r = run(P, { op: 'design_enclosure', architecture: 'clamshell' }); assert.deepEqual(on(r.project).filter((x) => !/^base/.test(x)), ['held Shell -y', 'press Cap +y', 'side Shell +z', 'cold Cap +y']);
  assert.match(r.log.join('\n'), /moved with the case: .*"load press".*"fixed temperature cold"/);
  assert.deepEqual(on(apply(r.project, { op: 'design_enclosure', architecture: 'sleeve' })), on(P), 'and back');
  const end = apply(P, { op: 'set_condition', list: 'loads', item: { id: 'end', kind: 'pressure', body: 'Cap', face: '+x', pressure_Pa: 100 } }); assert.match(run(end, { op: 'design_enclosure', cap: 'none' }).log.join('\n'), /check "load end": it was on the lid, which is left out now/);
  assert.deepEqual(on(apply(P, { op: 'design_enclosure', wall: 2.4 })), on(P), 'thicker walls move nothing to another body');
});

test('a step that fails for a reason of its own does not cost the case its look, and a case no rung can help stays as it was asked for', async () => {
  const guard = async (P0, extra = []) => {
    let P = P0; const first = P0, tried = [];
    const check = async () => { const x = await judge(P); x.checks.push(...extra); return { ...x, passed: x.checks.every((c) => c.pass || advises(c)) }; }, read = () => { const s = compactState(P); return { level: s.level, style: s.style }; };
    const out = await settle({ check, read, redesign: async (o) => { tried.push(o); P = apply(P, { op: 'design_enclosure', ...o }); }, restore: async () => { P = first; return true; } }); return { out, P, tried };
  };
  const honey = made('clamshell', { style: 'cell', compact: 1 }), broken = structuredClone(honey); of(broken, 'button_cap').wall = 'Nowhere';
  const a = await guard(broken); assert.equal(a.out.passed, false); assert.deepEqual(a.tried, []); assert.ok(stepsOnly(a.out.res)); assert.equal(compactState(a.P).style, 'cell');
  assert.deepEqual([compactState(honey).style, compactState(honey).level], ['cell', 0]); const b = await guard(honey, [{ label: 'the board goes in from above', pass: false, detail: 'blocked at every size' }]);
  assert.equal(b.out.passed, false); assert.ok(b.tried.length > 0); assert.deepEqual(b.out.steps, []); assert.deepEqual([compactState(b.P).style, compactState(b.P).level], ['cell', 0]); assert.ok(!stepsOnly(b.out.res));
  assert.equal(stepsOnly({ checks: [{ id: 'features', pass: false, items: [{ type: 'enclosure' }] }] }), false); assert.equal(stepsOnly({ checks: [{ id: 'features', pass: false, items: [{ feature: '(build)' }] }] }), false);
  assert.match(fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), /settle\(\{ check, read, redesign, restore \}\)/);
});
