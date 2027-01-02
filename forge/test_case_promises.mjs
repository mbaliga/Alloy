// What a case or a box promises and has to keep after a change: the board goes with its parts, a roomy case still holds the board, "start over" starts over, a plain box still closes, letters stand on a whole wall.
//   node --test test_case_promises.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js'; import { partsInBoard, onBoard } from '../packages/core/src/part-ops.js'; import { wrapHeadline } from '../packages/core/src/device.js'; import { inCapitals } from '../packages/core/src/labels.js';
import { caseSize } from '../packages/core/src/enclosure-stations.js'; import { caseScrews, CLAM } from '../packages/core/src/clamshell-design.js'; import { wizardProblems } from '../packages/core/src/box-lid.js'; import { starterProject } from './src/starter.js';
import { wordPage, wasm } from './tools/word-page.mjs'; import { idfProject, IDF_BOARDS } from './tools/varied-boards.mjs'; import { boardProject } from './tools/synth-boards.mjs';

const apply = (P, ...ops) => applyOps(P, ops, { actor: 'user' }), design = (P = starterProject(), o = {}) => apply(P, { op: 'design_enclosure', asset: Object.keys(P.assets)[0], ...o }).project, caseOf = (P) => P.features.find((f) => f.type === 'enclosure');
const partNamed = (P, re) => { const id = Object.keys(P.assets)[0], i = P.assets[id].parts.findIndex((x) => re.test(x.name)); return { asset: id, part: i }; }, yOf = (P) => Object.fromEntries(P.pcb.components.filter((c) => c.box).map((c) => [c.name, c.box[2]]));

test('the board takes the parts on it along, so the real board still goes in', () => {
  const P = design(), b = partNamed(P, /^BOARD|PCB/i), a = P.assets[b.asset], on = onBoard(a, b.part); assert.ok(on.length >= 5, 'the parts that sit on the board');
  const Q = apply(P, { op: 'move_part', ...b, dy: 2 }).project, y0 = yOf(P), y1 = yOf(Q); for (const n of Object.keys(y0)) assert.ok(Math.abs(y1[n] - y0[n] - 2) < 0.02, `${n} went along`); assert.deepEqual(partsInBoard(Q), []);
  assert.throws(() => apply(P, { op: 'rotate_part', ...b, axis: 'y', deg: 90 }), /parts sit on the board/i);
});
test('a part that is pushed into the board is a failing row, with its name', async () => {
  const P = design(), c = partNamed(P, /MINI_HDMI/), Q = apply(P, { op: 'move_part', ...c, dy: -1.2 }).project; assert.match(partsInBoard(Q).map((x) => x.name || x).join(), /MINI_HDMI/);
  const p = await wordPage(Q); assert.ok(p.fails().some((l) => /stands in the board/.test(l)), p.fails().join('; '));
});
test('a part that is only turned is not pushed into the board, whatever its box says; the solids have the last word on one that moved', () => {
  const P = design(), c = partNamed(P, /MINI_HDMI/); for (const axis of ['x', 'y', 'z']) { const Q = apply(P, { op: 'rotate_part', ...c, axis, deg: 30 }).project; assert.deepEqual(partsInBoard(Q), [], `turned about ${axis}`); }
  const turned = apply(P, { op: 'rotate_part', ...c, axis: 'y', deg: 30 }, { op: 'move_part', ...c, dy: -1.2 }).project, asked = []; assert.match(partsInBoard(turned).map((x) => x.name).join(), /MINI_HDMI/, 'turned and then pushed down');
  assert.deepEqual(partsInBoard(turned, (id, part, board) => { asked.push([id, part]); return false; }), [], 'the solids do not meet'); assert.deepEqual(asked, [[c.asset, c.part]]); assert.equal(partsInBoard(turned, () => true).length, 1); assert.equal(partsInBoard(turned, () => null).length, 1);
});
test('a closed opening: the wall goes round the connector behind it, and the headline says which port is closed', async () => {
  const P = design(), shutAll = P.pcb.components.filter((c) => c.opening).map((c) => c.name); assert.ok(shutAll.length >= 5); const wide = (Q) => Q.pcb.components.find((c) => c.name === 'BOARD') && caseOf(Q).spec.stations.monolith.map((s) => s[1] + s[2]).reduce((a, b) => Math.max(a, b));
  for (const name of shutAll) {
    const Q = apply(P, { op: 'set_port', part: name, remove: true }, { op: 'design_enclosure', asset: Object.keys(P.assets)[0] }).project, p = await wordPage(Q); assert.deepEqual(p.fails(), [], name); assert.ok(Q.pcb.portOverrides[name].remove); assert.ok(wide(Q) >= wide(P) - 1e-6, name); assert.equal(Q.pcb.components.length, P.pcb.components.length, `${name} stays on the board`);
    const say = wrapHeadline(Q); assert.match(say, / is closed\. Every other port opens\.$/, say); assert.doesNotMatch(say, /_/, say);
  }
  const all = apply(P, ...shutAll.map((part) => ({ op: 'set_port', part, remove: true })), { op: 'design_enclosure', asset: Object.keys(P.assets)[0] }).project; assert.match(wrapHeadline(all), /5 ports are closed\.$/);
  const over = design(boardProject('connectors hanging over the edges')), size = (Q) => { const c = caseSize(Q); return { length: c.length, width: c.width }; }, was = size(over); // these reach past the board: open, the wall stands round them; closed, it stands in front of them
  for (const [name, k] of [['USB_OVER_FRONT', 'length'], ['SD_OVER_REAR', 'length'], ['JACK_OVER_SIDE', 'width']]) { const Q = apply(over, { op: 'set_port', part: name, remove: true }, { op: 'design_enclosure', asset: Object.keys(over.assets)[0] }).project; assert.ok(size(Q)[k] > was[k] + 1, `${name}: ${k} ${was[k]} > ${size(Q)[k]}`); assert.deepEqual((await wordPage(Q)).fails(), [], name); }
});
test('a roomy case still holds the board by its corners, in every two-part kind', async () => {
  assert.ok(CLAM.grip > 0 && CLAM.grip < 1); const boards = [starterProject(), await idfProject(wasm, Object.keys(IDF_BOARDS)[0]), boardProject('thin board, no tall parts (30 x 18)')];
  for (const P of boards) for (const architecture of ['clamshell', 'snap', 'slide']) { const p = await wordPage(design(P, { architecture, clearance: 2.5 })); assert.deepEqual(p.fails(), [], `${Object.values(P.assets)[0].name}, ${architecture}`); }
});
test('"start over" takes back what was set on the openings, the space and the screws, and says so', async () => {
  const p = await wordPage(design(starterProject(), { architecture: 'clamshell', fastener: 'M3' })); await p.hand({ op: 'set_port', part: 'MINI_HDMI', pad: 2 }); await p.hand({ op: 'set_part_clearance', part: 'USB_DATA', mm: 1 });
  const c = await p.say('start over'), P = p.S.project; assert.deepEqual(P.pcb.portOverrides || {}, {}); assert.deepEqual(P.pcb.partClearance || {}, {}); assert.ok(caseScrews(P).every((s) => s.size !== 'M3')); assert.match(c.text, /the opening for MINI_HDMI and the room round USB_DATA are as Forge makes them/);
});
test('a lower box gets its opening to the rim, a box that cannot close is refused, and walls have a least thickness', async () => {
  const p = await wordPage(); await p.say('box 100 x 60 x 30 mm with a usb-c opening'); for (const t of ['make it 20 mm high', 'make it 15 mm high', 'make it 40 mm high']) { const c = await p.say(t); assert.deepEqual(p.fails(), [], `${t}: ${c.all}`); }
  const w = await p.say('0.4 mm walls'); assert.match(w.all, /thinnest that prints well is 1\.2 mm/); const q = await wordPage(), n = await q.say('box 100 x 60 x 30 mm with 0.4 mm walls'); assert.match(n.all, /1\.2 mm/); assert.ok(!q.S.project.params.some((x) => x.name === 'wall' && +x.expr < 1.2));
  assert.ok(wizardProblems({ pcbL: 60, pcbW: 40, pcbT: 1.6, clr: 0.5, wall: 0.4, floor: 2, lidT: 2, cornerR: 3, innerH: 20, standoffH: 4, standoffD: 6, screwD: 2.5, holeInset: 4, lipH: 2.5, lipTol: 0.2, lipW: 1.6, ports: [] }).some((x) => /thinnest that prints/.test(x.text)));
});
test('a hole that the lid covers, and a cut that reaches nothing, are failing rows', async () => {
  const p = await wordPage(); await p.say('box 100 x 60 x 30 mm'); p.tap('Base', '-y', { x: 20, z: 24 }); const c = await p.say('add a 6 mm hole here'); assert.match(c.unused, /the lid covers part of/); assert.ok(p.fails().includes('The lid closes'));
  const v = await wordPage(); await v.say('box 100 x 60 x 30 mm'); v.tap('Base', '-y', { z: 18 }); assert.equal((await v.say('add vents here')).unused, ''); v.tap(); const low = await v.say('make it 27 mm high'); assert.match(low.unused, /the lid covers part of Vents here/, 'vents are slots, and count too');
  const q = await wordPage(); await q.say('box 100 x 60 x 30 mm'); await q.hand({ op: 'add_feature', feature: { type: 'hole', name: 'Lost', body: 'Base', op: 'cut', d: '4', depth: '3', dir: '+x', pos: ['200', '0', '10'] } }); assert.ok(q.fails().some((l) => /Every cut reaches its part/.test(l)), q.fails().join());
});
test('letters stand clear of the joint of a two-part case: written there, or taken along from one piece', async () => {
  for (const kind of ['two halves', 'snap-fit', 'sliding lid']) { const p = await wordPage(design()); await p.say('write "AB" on the front'); await p.say('write "MADHAV" on the left'); await p.say(kind); assert.deepEqual(p.fails().filter((l) => /^text/.test(l)), [], kind); await p.say('write "HI" on the right'); assert.deepEqual(p.fails().filter((l) => /^text/.test(l)), [], `${kind}, written after`); }
});
test('the card names the parts as the board does, and a name from a library reads as words', async () => {
  const P = design(await idfProject(wasm, Object.keys(IDF_BOARDS)[0])), t = wrapHeadline(P); assert.match(t, /^Wrapped \d+ parts\./); assert.doesNotMatch(t, /receptacle|smd|sw tact/i); assert.ok(caseOf(P)); assert.ok(t.length < 120, t);
  assert.deepEqual(['mini hdmi', 'usb b th', 'sw tact', 'barrel jack 2 1mm', 'led 0805'].map(inCapitals), ['mini HDMI', 'USB B', 'tact switch', 'barrel jack', 'LED 0805']);
});
