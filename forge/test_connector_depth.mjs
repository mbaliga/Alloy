// A connector is only useful if its plug reaches it. Whatever makes the case bigger, the reply and the scorecard say how far behind the outside each one sits, and against what.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { plainPartName } from '../packages/core/src/labels.js';
import { CARD_LENGTH, CONNECTOR_DEPTH, connectorDepths, depthText, reachLimit } from '../packages/core/src/connector-depth.js';
import { registerLibraries } from '../packages/core/src/part-types.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { standInSession } from './tools/standin/kernel.mjs';
import fs from 'node:fs';
import Module from 'manifold-3d';
import { STEP_BOARDS, stepProject } from './tools/varied-boards.mjs';
import { stationsForAI } from '../packages/core/src/enclosure-stations.js';

const wasm = await Module(); wasm.setup();
const S = standInSession(), user = { actor: 'user' }, run = (P, ops) => applyOps(P, ops, user).project, design = (o = {}) => run(starterProject(), [{ op: 'design_enclosure', ...o }]);
const OPEN = 'every part that sticks out has an opening through the wall', ROW = 'connectors close enough to the outside to plug in', row = async (P) => { const b = await S.build(P), c = S.check(b.id, {}); S.dispose(b.id); const r = c.checks.find((x) => x.label === ROW), open = c.checks.find((x) => x.label === OPEN); return { ...(r || { pass: true, detail: open.detail }), passed: c.passed }; };

test('every design Forge makes by itself keeps its connectors in reach, and says how far in they are', async () => {
  for (const o of [{}, { style: 'bullet' }, { style: 'cell' }, { style: 'organic' }, { architecture: 'clamshell' }, { architecture: 'snap' }, { architecture: 'slide' }, { wall: 3 }, { fit: 'tight' }]) {
    const P = design(o), r = await row(P), d = connectorDepths(P); assert.equal(r.pass, true, `${JSON.stringify(o)}: ${r.detail}`);
    assert.ok(d.length >= 5 && d.every((c) => !c.deep), JSON.stringify(d)); for (const c of d) { const m = new RegExp(`${c.name} ([\\d.]+)`).exec(r.detail); assert.ok(m && Math.abs(+m[1] - c.depth) < 0.35, `${JSON.stringify(o)} ${c.name}: ${c.depth} by the document, ${r.detail}`); }
  }
});
test('a case made wider or longer than its connectors reach is said in the reply and fails the check, with the depth and the limit', async () => {
  const P = design();
  for (const [ask, names, mm, limit] of [['make the case 10 mm wider', ['MINI_HDMI', 'USB_DATA', 'USB_POWER'], 8.1, CONNECTOR_DEPTH], ['make the case 100 mm wide', ['MINI_HDMI', 'USB_DATA', 'USB_POWER'], 35, CONNECTOR_DEPTH], ['make the case 100 mm long', ['MICRO_SD_SOCKET'], 33.1, CARD_LENGTH]]) {
    const r = localPlan(ask, P), Q = run(P, r.ops), c = await row(Q);
    for (const t of [r.say, c.detail]) { for (const n of names) assert.ok(t.includes(t === c.detail ? n : plainPartName(n)), `${ask}: ${t}`); assert.match(t, new RegExp(`${mm} mm inside`), t); assert.match(t, new RegExp(`\\b${limit} mm`), t); }
    assert.equal(c.pass, false); assert.equal(c.passed, false, 'the scorecard does not pass'); assert.match(r.say, /too deep to plug in/);
  }
  for (const ask of ['make it 5 mm taller', 'make the case 1 mm wider', 'make the walls 2 mm']) assert.doesNotMatch(localPlan(ask, P).say, /too deep/, ask);
  const W = run(P, localPlan('make the case 10 mm wider', P).ops); assert.doesNotMatch(localPlan('make it 5 mm taller', W).say, /too deep/, 'said once, not again for a change that has nothing to do with it');
  assert.equal(depthText(W, P), '');
});
test('the limit is what the part data says, else a setting anybody can change', async () => {
  const lib = JSON.parse(fs.readFileSync('examples/ext/component-library/alloy-extension.json', 'utf8')); registerLibraries(lib.id, lib.contributes.libraries);
  const T = run(design(), [{ op: 'set_part_type', part: 'USB_DATA', type: 'micro-usb' }]), usb = T.pcb.components.find((c) => c.name === 'USB_DATA'); assert.equal(reachLimit(T, usb).limit, T.pcb.partTypes.USB_DATA.req.path);
  const W = run(design(), localPlan('make the case 10 mm wider', design()).ops), wide = run(W, [{ op: 'set_setting', key: 'connectorDepth', value: 9 }]); assert.equal((await row(wide)).pass, true); assert.equal((await row(W)).pass, false);
  for (const value of [0, -1, 'x', 500]) assert.throws(() => run(W, [{ op: 'set_setting', key: 'connectorDepth', value }]));
  const shut = run(W, ['MINI_HDMI', 'USB_DATA', 'USB_POWER'].map((part) => ({ op: 'set_port', part, remove: true }))); assert.equal((await row(shut)).pass, true, 'an opening closed on request is not judged');
});
test('a connector the board itself holds back is something to look at, not a failed check, until the case is made larger', async () => {
  const setBack = Object.keys(STEP_BOARDS).find((n) => /set back from the edge/.test(n)), P = run(stepProject(wasm, setBack), [{ op: 'design_enclosure' }]), judge = async (Q) => { const b = await S.build(Q), c = S.check(b.id, {}); S.dispose(b.id); return c; };
  const c = await judge(P), look = c.checks.filter((x) => x.severity === 'advisory' && !x.pass); assert.equal(c.passed, true, JSON.stringify(c.checks.filter((x) => !x.pass).map((x) => x.detail)));
  assert.equal(look.length, 1); assert.match(look[0].label, /sit deep/); assert.match(look[0].detail, /mm inside the outer face.*check that your plug reaches/); assert.equal(c.checks.indexOf(look[0]), c.checks.length - 1, 'the other rows keep their numbers');
  const say = localPlan('design a case', stepProject(wasm, setBack)).say; assert.match(say, /check that your plug reaches/); assert.doesNotMatch(say, /too deep/);
  const st = stationsForAI(P), wide = run(P, [{ op: 'set_enclosure_stations', stations: st.stations.map((q) => ({ i: q.i, half_width_bottom_mm: q.half_width_bottom_mm + 12, half_width_top_mm: q.half_width_top_mm + 12 })) }]), w = await judge(wide);
  assert.equal(w.passed, false); assert.match(w.checks.find((x) => x.label === ROW).detail, /mm inside/);
});
