// What a refit does to a case as a whole (packages/core/src/assembly-design.js, enclosure-stations.js): the outer size and the corners that were asked for come back on the new table or are
// said, screws or none is a choice that is kept, a wall no case can have is said, and the fixes the durability analyses offer fit the case again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOps } from '../packages/core/src/model.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js';
import { templateJoints } from '../packages/core/templates/pcb-enclosure/index.js';
import { setCaseField, refitNotes } from './src/case-fields.js';
import { localPlan } from './src/local-prompt.js';
import { importedBody } from './src/selbar.js';
import { starterProject } from './src/starter.js';
import { standInSession } from './tools/standin/kernel.mjs';

const run = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project, design = (o = {}) => run(starterProject(), { op: 'design_enclosure', ...o }), say = (P, t) => run(P, ...localPlan(t, P, {}).ops);
const enc = (P) => P.features.find((f) => f.type === 'enclosure'), size = (P) => { const c = caseSize(P); return [c.length, c.width, c.height]; }, set = (P, k, v) => setCaseField(P, enc(P).id, k, v);
const tops = (P) => Math.max(...caseSize(P).stations.map((s) => s.radius_top_mm)), screws = (P) => enc(P).spec.cap.screwPositions.length;

test('a size said for the case holds when its wall, room, closing, style, screws or part shapes change', () => {
  const P = say(design(), 'case 80 mm long 45 wide 25 high'); assert.deepEqual(size(P), [80, 45, 25]);
  for (const [k, v] of [['wall', '2'], ['clearance', '0.6'], ['style', 'cell'], ['fastener', 'M3'], ['cap', 'push-fit'], ['architecture', 'slide']]) { const r = set(P, k, v); assert.deepEqual(size(r.project), [80, 45, 25], k); assert.deepEqual(r.notes.filter((n) => /you set/.test(n)), [], k); }
  assert.deepEqual(size(run(P, { op: 'set_part_shapes', mode: 'real' })), [80, 45, 25]); assert.deepEqual(size(say(P, 'make the walls 2 mm')), [80, 45, 25]);
  const L = run(P, { op: 'set_param', name: 'skin', expr: '1.6' }, { op: 'update_feature', id: enc(P).id, set: { wall: 'skin' } }, { op: 'set_param', name: 'skin', expr: '2.4' }); assert.deepEqual(size(L), [80, 45, 25]); assert.equal(enc(L).wall, 'skin');
  const again = run(set(P, 'wall', '2').project, { op: 'design_enclosure' }); assert.deepEqual(enc(again).spec, enc(set(P, 'wall', '2').project).spec, 'twice is the same as once');
  assert.deepEqual(size(set(P, 'style', 'organic').project).map(Math.round), [80, 45, 25]);
});

test('a size the case cannot have is said once and comes back with a case that can', () => {
  const P = say(design(), 'case 80 mm long'), r = set(P, 'architecture', 'clamshell'); assert.ok(size(r.project)[0] > 80); assert.match(r.notes.join(), /not the 80 mm you set/);
  assert.deepEqual(set(r.project, 'wall', '2').notes.filter((n) => /you set/.test(n)), []); assert.equal(size(set(r.project, 'architecture', 'sleeve').project)[0], 80);
  const c = applyOps(P, [{ op: 'design_enclosure', compact: 2 }], { actor: 'user' }); assert.ok(size(c.project)[0] < 80); assert.ok(c.log.some((l) => /replaced: the size you set goes/.test(l)));
  assert.equal(size(say(set(P, 'wall', '3').project, '2 mm longer'))[0], 82);
});

test('rounded corners hold through a refit, and a sliding lid says why it cannot have them', () => {
  const P = say(design(), 'round the corners 4 mm'); assert.equal(tops(set(P, 'wall', '2').project), 4);
  const S = design({ architecture: 'slide' }), at = caseSize(S).stations, edit = (k) => ({ op: 'set_enclosure_stations', stations: at.map((s) => ({ i: s.i, [k]: 5 })) });
  assert.throws(() => run(S, edit('radius_top_mm')), /rails of a sliding lid leave the top corners 1 mm at most/); assert.ok(run(S, edit('radius_bottom_mm')));
  const r = localPlan('round the corners 6 mm', S, {}); assert.deepEqual(r.ops, []); assert.match(r.say, /rails/);
  const m = set(P, 'architecture', 'slide'); assert.match(m.notes.join(), /top corners are not 4 mm round now/); assert.ok(tops(m.project) <= 1); assert.equal(tops(set(m.project, 'architecture', 'sleeve').project), 4);
});

test('a taller case with a sliding lid gets its room under the board, so the lid still holds the board down', async () => {
  const S = standInSession(), P = design({ architecture: 'slide' }), r = localPlan('make it 5 mm taller', P, {}); assert.match(r.say, /the floor moved/);
  for (const Q of [run(P, ...r.ops), set(say(design(), 'case 90 mm long 50 wide 30 high'), 'architecture', 'slide').project, set(say(design({ architecture: 'slide' }), 'case 25 high'), 'wall', '2.2').project]) {
    const c = S.check((await S.build(Q)).id, {}); assert.deepEqual(c.checks.filter((x) => !x.pass && x.label !== 'connectors close enough to the outside to plug in').map((x) => `${x.label}: ${x.detail}`), [], String(size(Q))); // a case this much larger does leave the connectors deep: test_connector_depth.mjs
  }
  const T = run(P, ...r.ops); assert.equal(size(say(T, 'make it 3 mm lower'))[2], size(T)[2] - 3); assert.equal(caseSize(T).stations[2].y_top_mm, caseSize(P).stations[2].y_top_mm);
});

test('a cross-section that is no size of the whole case is made again, and every way there says so', () => {
  const P = run(design(), { op: 'set_enclosure_stations', stations: [{ i: 1, y_top_mm: caseSize(design()).stations[1].y_top_mm + 1 }] });
  assert.match(set(P, 'wall', '2').notes.join(), /The cross-section you edited is made again from the parts/);
  const L = applyOps(run(P, { op: 'set_param', name: 'skin', expr: '1.6' }, { op: 'update_feature', id: enc(P).id, set: { wall: 'skin' } }), [{ op: 'set_param', name: 'skin', expr: '2' }], { actor: 'user' }); assert.match(refitNotes(L.log).join(), /cross-section/);
  const s = applyOps(P, [{ op: 'set_part_shapes', mode: 'real' }], { actor: 'user' }).log; assert.ok(s.some((l) => /cross-section you edited/.test(l))); assert.ok(!s.some((l) => /same settings/.test(l)));
  assert.match(fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), /notes = refitNotes\(r\.log\)/, 'the parameters pane says it too');
});

test('no screws means no screw holes, in the design, in words and in the Inspector, until screws are asked for', () => {
  const P = design(); assert.equal(screws(P), 2);
  for (const Q of [design({ screws: false }), say(P, 'no screws'), set(P, 'cap', 'push-fit').project, run(P, { op: 'update_feature', id: enc(P).id, set: { cap: 'push-fit' } })]) {
    assert.deepEqual([screws(Q), enc(Q).cap, enc(Q).fastener], [0, 'push-fit', undefined]); assert.equal(templateJoints(enc(Q), enc(Q).spec, Q.pcb).length, 0);
    for (const R of [set(Q, 'wall', '2').project, run(Q, { op: 'design_enclosure', compact: 1 }, { op: 'design_enclosure', compact: 0 }), run(Q, { op: 'design_enclosure', architecture: 'snap' }, { op: 'design_enclosure', architecture: 'sleeve' })]) assert.deepEqual([screws(R), enc(R).cap], [0, 'push-fit']);
    for (const R of [set(Q, 'cap', 'plug-screws').project, say(Q, 'with screws')]) assert.deepEqual([screws(R), enc(R).cap], [2, 'plug-screws']);
  }
  assert.equal(screws(run(design({ compact: 1 }), { op: 'design_enclosure' })), 0); assert.equal(screws(run(design({ compact: 1, screws: true }), { op: 'design_enclosure', wall: 1.4 })), 2);
  assert.equal(enc(run(set(P, 'cap', 'none').project, { op: 'design_enclosure', wall: 2 })).cap, 'none');
  const K = design({ architecture: 'clamshell' }), c = set(K, 'cap', 'push-fit'); assert.match(c.notes.join(), /The screws stay/); assert.equal(enc(c.project).cap, 'plug-screws');
  assert.match(set(design({ architecture: 'snap' }), 'fastener', 'M3').notes.join(), /No screws: the halves of a snap-fit clip together/);
  assert.match(fs.readFileSync(new URL('../packages/kernel/src/occt/session.js', import.meta.url), 'utf8'), /f\.cap === 'push-fit' \? \{ screwPositions: \[\] \}/, 'and a case from an older file is built the same way');
});

test('a wall the case cannot have is said where it was typed', () => {
  for (const [architecture, wall] of [['clamshell', 1.6], ['snap', 1.6], ['slide', 2]]) {
    const P = design({ architecture }), r = set(P, 'wall', '1.2'); assert.equal(+enc(r.project).wall, wall); assert.match(r.notes.join(), new RegExp(`Wall raised to ${wall} mm`));
    const L = run(P, { op: 'set_param', name: 'skin', expr: '1.2' }); assert.equal(enc(set(L, 'wall', 'skin').project).wall, String(wall), 'a parameter that says something else is not left in the field');
  }
});

test('an imported file never lands in a body that is there', () => {
  const P = design(); P.features.push({ id: 'a', type: 'import', body: 'Крышка', op: 'add' });
  assert.equal(importedBody(P, null, 'Крышка'), 'Крышка_2'); assert.equal(importedBody(P, null, 'Корпус'), 'Корпус'); assert.equal(importedBody(P, { bodies: [{ name: 'gear' }] }, 'gear'), 'gear_2'); assert.equal(importedBody(P, null, 'Shell'), 'Shell_2'); assert.equal(importedBody(P, null, 'Cap'), 'Cap_2');
  const a = 'motor bracket for the left side v1', b = 'motor bracket for the left side v2'; assert.notEqual(importedBody(P, null, a), importedBody(P, null, b)); assert.equal(importedBody(P, null, '***'), 'Import'); assert.ok(importedBody(P, null, 'x'.repeat(300)).length <= 60);
  assert.match(fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), /body: importedBody\(S\.project, S\.result, a\.name\)/);
});

test('the cutouts of the box and lid dialog have names a screen reader can say, and sides in words', () => {
  const s = fs.readFileSync(new URL('./src/main.js', import.meta.url), 'utf8'), d = s.slice(s.indexOf('const drawPorts = '), s.indexOf('drawPorts();\n'));
  for (const c of d.match(/h\('(?:input|select|button)', \{[^}]*/g)) assert.match(c, /aria-label/, c); assert.match(d, /sideWord\(s\)\)/);
});
