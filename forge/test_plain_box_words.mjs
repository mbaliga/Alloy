// The plain box and lid of the wizard in words: both bodies take a colour and a material, a size, a wall and a corner radius go to the parameters so the lid still closes, a refusal is said once, and
// neither half is changed alone unless it is named. Then the names of openings and ports beside other words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { makeScope } from '../packages/core/src/expr.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { standInSession } from './tools/standin/kernel.mjs';

const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, box = () => wizardProject({ name: 'Box' }), ask = (q, P) => { const r = localPlan(q, P, { bodies: [] }); return { r, Q: r.ops.length ? run(P, r.ops) : P }; }, val = (P, n) => makeScope(P.params).ev(n);

test('a material and a colour go on both, or on the one that is named', () => {
  const a = ask('use PETG', box()).Q; assert.deepEqual([a.bodies.Base.material, a.bodies.Lid.material], ['petg', 'petg']);
  const b = ask('make it black with a white lid', box()).Q; assert.deepEqual([b.bodies.Base.color, b.bodies.Lid.color], ['#1d1f21', '#f2f2f0']);
  const two = run(emptyProject(), ['One', 'Two'].map((body) => ({ op: 'add_feature', feature: { type: 'box', body, size: ['9', '9', '9'] } }))), c = ask('use PETG', two).r; assert.match(c.say, /Which body should be PETG\? Name one of One, Two\./);
});
test('a size is the outside of the closed box, and a size that cannot close is refused once, with the reason', async () => {
  const { r, Q } = ask('make a 100 by 60 by 30 box', box()); assert.match(r.say, /100 × 60 × 30 mm outside with its lid on/); const S = standInSession(), b = await S.build(Q), base = b.bodies.find((x) => x.name === 'Base').bbox, lid = b.bodies.find((x) => x.name === 'Lid').bbox; S.dispose(b.id);
  assert.deepEqual([0, 1].map((k) => +(base.max[k] - base.min[k]).toFixed(2)), [100, 60]); assert.deepEqual([0, 1].map((k) => +(lid.max[k] - lid.min[k]).toFixed(2)), [100, 60]); assert.equal(+(base.max[2] - base.min[2] + val(Q, 'lidT')).toFixed(2), 30);
  const no = ask('make a 70 by 50 by 10 box', box()).r; assert.equal(no.ops.length, 0); assert.match(no.say, /lid cannot close/); for (const s of no.say.split('. ')) assert.equal(no.say.split(s).length, 2, `said twice: ${s}`);
  assert.equal(val(ask('5 mm wider', box()).Q, 'outW'), val(box(), 'outW') + 5); assert.equal(val(ask('3 mm walls', box()).Q, 'wall'), 3);
  const linked = box(); linked.params.find((p) => p.name === 'wall').expr = 'lidT'; assert.match(ask('3 mm walls', linked).r.say, /follows "lidT"/);
});
test('a size said of the box never touches the circuit board in it: its size, its holes, the posts under them and the opening in line with it', async () => {
  const BOARD = ['pcbL', 'pcbW', 'pcbT', 'holeInset', 'standoffD', 'screwD', 'standoffH', 'clr'], all = (P) => BOARD.map((k) => val(P, k));
  const posts = (P) => { const f = P.features.find((x) => x.name === 'PCB standoffs'); return f.pos.slice(0, 2).map((e) => val(P, e)); }, ref = (P) => P.features.find((x) => x.name === 'PCB (reference)').size.map((e) => val(P, e));
  for (const q of ['make the box 80 x 60 x 30 mm', '10 mm longer', '5 mm wider', '10 mm longer and 5 mm wider', 'make it 100 mm long', 'width 70 mm', '5 mm taller', '3 mm walls', 'round corners 4 mm', 'make it 90 x 70 mm and red']) {
    const { r, Q } = ask(q, box()); assert.ok(r.ops.length, q); assert.deepEqual([all(Q), posts(Q), ref(Q)], [all(box()), [26.5, 16.5], [60, 40, 1.6]], `${q}: the board stays`);
    if (/x|long|wid/.test(q) && !/walls/.test(q)) { assert.match(r.say, /the board stays 60 × 40 mm/, q); assert.ok(val(Q, 'inL') > val(box(), 'inL') || val(Q, 'inW') > val(box(), 'inW'), q); }
  }
  const { r, Q } = ask('make the box 80 x 60 x 30 mm', box()); assert.deepEqual([val(Q, 'outL'), val(Q, 'outW'), val(Q, 'baseH') + val(Q, 'lidT')], [80, 60, 30]); assert.match(r.say, /USB-C at the front: the board is now 8 mm from that wall/);
  const S = standInSession(), b = await S.build(Q), size = (n) => { const x = b.bodies.find((y) => y.name === n).bbox; return [0, 1].map((k) => +(x.max[k] - x.min[k]).toFixed(2)); }; S.dispose(b.id); assert.deepEqual([size('Base'), size('Lid')], [[80, 60], [80, 60]]);
  const again = ask('5 mm narrower', Q).Q; assert.deepEqual([val(again, 'outW'), val(again, 'pcbW')], [55, 40]); assert.equal(again.params.filter((p) => p.name === 'roomW').length, 1);
  const small = ask('make the box 50 x 40 x 30 mm', box()).r; assert.equal(small.ops.length, 0); assert.match(small.say, /The board is 60 mm × 40 mm, so the box needs 65\.2 mm × 45\.2 mm or more outside/);
  // the board changes when the board is what is named, and the box follows
  for (const [q, l, w] of [['make the board 80 x 50 mm', 80, 50], ['the pcb is 100 mm long', 100, 40], ['make the box fit a 70 x 50 mm board', 70, 50], ['make room for a 70 x 50 board', 70, 50]]) { const a = ask(q, box()); assert.deepEqual([val(a.Q, 'pcbL'), val(a.Q, 'pcbW'), +val(a.Q, 'outL').toFixed(2)], [l, w, l + 5.2], q); assert.match(a.r.say, /the box follows/, q); assert.doesNotMatch(a.r.say, /Not used/, q); }
  // several things in one sentence: each size goes to what its own words name
  const both = ask('make the box 100 mm long and the board 80 mm long', box()).Q; assert.deepEqual([val(both, 'outL'), val(both, 'pcbL')], [100, 80]); const lid = ask('make the box 80 x 60 x 30 mm, black with a white lid', box()); assert.deepEqual([val(lid.Q, 'outL'), val(lid.Q, 'pcbL'), lid.Q.bodies.Lid.color], [80, 60, '#f2f2f0']); assert.doesNotMatch(ask('80 x 60 x 30 mm outside', box()).r.say, /Not used/);
  const red = ask('make the board 50 x 30 mm and the box red', box()).Q; assert.deepEqual([val(red, 'pcbL'), red.bodies.Base.color === undefined], [50, false]); assert.deepEqual(ask('make the posts 5 mm taller', box()).r.ops, []);
  // corners beside a board with room round it can be rounder; a tall port's way through the lip reaches the board where it stays
  assert.equal(val(ask('round corners 8 mm', Q).Q, 'cornerR'), 8); assert.equal(ask('round corners 8 mm', box()).r.ops.length, 0);
  const tall = wizardProject({ innerH: 12, ports: [{ name: 'Tall', side: '-y', along: 0, z: 0, w: 9, h: 5 }] }), notch = (P) => { const f = P.features.find((x) => /lip notch/.test(x.name)); return val(P, f.size[1]); }; assert.equal(notch(tall), 16); assert.equal(notch(ask('20 mm wider', tall).Q), 26);
});
test('a board nobody gave follows the box, smaller too, and a stated outside stays when the walls or the plates change', () => {
  const start = (q) => localPlan(q, emptyProject(), { bodies: [] }).start, out = (P) => ['outL', 'outW'].map((n) => +val(P, n).toFixed(2)).concat(+(val(P, 'baseH') + val(P, 'lidT')).toFixed(2)), room = (P) => [val(P, 'inL'), val(P, 'inW'), val(P, 'innerH')].map((v) => +v.toFixed(2));
  let P = start('box 100 x 60 x 30 mm'); for (const [q, want] of [['make it 80 mm long', [80, 60, 30]], ['change the width to 50', [80, 50, 30]], ['make it 30 mm shorter', [50, 50, 30]], ['make it 5cm x 5cm x 5cm', [50, 50, 50]], ['make it 10 mm narrower', [50, 40, 50]], ['make the walls 3 mm', [50, 40, 50]], ['make the lid 3 mm thick', [50, 40, 50]], ['box 100 x 60 x 30 mm, 2 mm walls', [100, 60, 30]], ['make it 20 mm narrower', [100, 40, 30]]]) { const a = ask(q, P); assert.deepEqual(out(a.Q), want, `${q}: ${a.r.say}`); assert.doesNotMatch(a.r.say, /board|Not used/, q); P = a.Q; }
  const wall = ask('make the walls 3 mm', start('box 100 x 60 x 30 mm')); assert.match(wall.r.say, /walls 3 mm \(was 2 mm\), the box stays 100 × 60 × 30 mm outside, with 94 × 54 × 26 mm inside/); assert.match(ask('3 mm walls', box()).r.say, /the box is now 67\.2 × 47\.2 × 18 mm outside/, 'a board somebody gave keeps its room, and the new outside is said');
  const inside = ask('make the walls 3 mm', start('box with inside 100 x 60 x 30 mm')); assert.deepEqual([room(inside.Q), out(inside.Q)], [[100, 60, 30], [106, 66, 34]], 'a stated inside stays'); assert.deepEqual(room(ask('make the inside 80 x 50 x 20 mm', inside.Q).Q), [80, 50, 20]);
  const plates = ask('make the base 2 mm thick and the lid 3 mm', P); assert.match(plates.r.say, /the floor is 2 mm thick already, the lid is 3 mm thick|the lid is 3 mm thick already/); assert.match(ask('3 mm walls', wall.Q).r.say, /^Nothing changed: the walls are 3 mm already\./);
  // a board that is said lies in the box and stays from then on, on posts when its holes are said or posts are asked for; taken out again, the box is free
  const flat = ask('board 50 x 30 mm', start('box 100 x 60 x 30 mm')), b = ask('board 50 x 30 mm with holes 3 mm from the edges', start('box 100 x 60 x 30 mm')).Q, off = (P) => P.features.filter((f) => f.suppressed).length; assert.match(flat.r.say, /Say where its holes are and I add the posts\./);
  assert.deepEqual([out(flat.Q), val(flat.Q, 'pcbL'), val(flat.Q, 'standoffH'), off(flat.Q)], [[100, 60, 30], 50, 0, 1]); assert.deepEqual([out(b), val(b, 'pcbL'), val(b, 'standoffH'), val(b, 'holeInset'), off(b)], [[100, 60, 30], 50, 4, 3, 0]); assert.match(ask('remove the board', flat.Q).r.say, /the board is out, the box stays 100 × 60 × 30 mm/); assert.match(ask('make it 40 mm long', b).r.say, /The board is 50 mm × 30 mm, so the box needs/); assert.deepEqual(out(ask('board 120 x 50 mm', start('box 100 x 60 x 30 mm')).Q).slice(0, 2), [125.2, 55.2], 'a board too large for it makes the box follow');
  for (const q of ['remove the board', 'there is no board', 'take out the pcb and the standoffs']) { const f = ask(q, b); assert.match(f.r.say, /the board and its posts are out, the box stays 100 × 60 × 30 mm/, q); assert.deepEqual(out(ask('make it 40 mm long', f.Q).Q), [40, 60, 30], q); }
  assert.match(ask('what screws do I need', start('box 100 x 60 x 30 mm')).r.say, /There are no screws in this box/); const sharp = ask('make the corners sharp', start('box 100 x 60 x 30 mm')); assert.equal(val(sharp.Q, 'cornerR'), 0); assert.match(ask('make the corners sharp', sharp.Q).r.say, /^Nothing changed: the corners are sharp already/);
});
test('corners are one radius for the box and its lid; one that would hit the board is refused; edges ask which part', () => {
  for (const q of ['round corners 4 mm', 'round the vertical edges 4 mm', 'corner radius 4 mm', 'rounded corners 4 mm', 'round the corners of the lid 4 mm']) { const { r, Q } = ask(q, box()); assert.deepEqual(r.ops, [{ op: 'set_param', name: 'cornerR', expr: '4' }], `${q}: ${r.say}`); assert.equal(Q.settings.kernel, box().settings.kernel); assert.doesNotMatch(r.say, /Not used/); }
  const no = ask('round corners 5 mm', box()).r; assert.equal(no.ops.length, 0); assert.match(no.say, /corners would hit the rounded corners\. Use a corner radius of 4 mm or less/);
  assert.match(ask('chamfer the edges 1 mm', box()).r.say, /Which part, the base or the lid\?/); assert.deepEqual(ask('round the edges of the lid 0.5 mm', box()).r.ops.filter((o) => o.feature).map((o) => o.feature.body), ['Lid']); assert.deepEqual(ask('chamfer the bottom edges 1 mm', box()).r.ops.filter((o) => o.feature).map((o) => o.feature.body), ['Base']);
  assert.deepEqual(ask('mirror it across x', box()).r.ops.map((o) => o.feature.body), ['Base', 'Lid']);
});
test('an opening is found among the other words, and a port by its name before its label', () => {
  const P = run(starterProject(), [{ op: 'design_enclosure' }]), pads = (Q) => Object.keys((Q.pcb.portOverrides) || {});
  const a = ask('sliding lid and make the HDMI opening bigger', P); assert.equal(a.Q.features.find((f) => f.type === 'enclosure').architecture, 'slide'); assert.deepEqual(pads(a.Q), ['MINI_HDMI']);
  const b = ask('make the usb and hdmi openings bigger, 2 mm walls', P); assert.deepEqual(pads(b.Q).sort(), ['MINI_HDMI', 'USB_DATA', 'USB_POWER']); assert.doesNotMatch(b.r.say, /Not used/); assert.equal(+b.Q.features.find((f) => f.type === 'enclosure').wall, 2);
  const c = ask('label the usb port POWER', P).r; assert.equal(c.ops.length, 0); assert.match(c.say, /"usb" fits USB data, USB power\. Say "label the USB data port POWER"/); assert.deepEqual(ask('label the hdmi port VIDEO', P).r.ops, [{ op: 'add_text', text: 'VIDEO', port: 'MINI_HDMI' }]);
});
test('a colour said of the vents is refused; beside them it goes on the case; room for one part keeps the words next to it', () => {
  const P = run(starterProject(), [{ op: 'design_enclosure' }]), a = ask('make the vents black', P).r; assert.deepEqual([a.ops, a.run], [[], null]); assert.match(a.say, /nothing was made black for "vents"/);
  const b = ask('more room around the SoC and make it blue', P); assert.equal(b.Q.bodies.Shell.color, '#2f6fd0'); assert.ok(b.r.ops.some((o) => o.op === 'set_part_clearance' && /SoC/.test(o.part)));
  const c = ask('without vents in red', starterProject()); assert.equal(c.Q.bodies.Shell.color, '#c0392b'); assert.ok(!c.Q.features.some((f) => f.type === 'slot')); assert.doesNotMatch(c.r.say, /ignored/);
});
test('what a tapered case cannot be is said with the names on the screen, and the rest is done', () => {
  const P = run(starterProject(), [{ op: 'design_enclosure', style: 'bullet' }]), a = ask('sliding lid', P).r; assert.equal(a.ops.length, 0); assert.match(a.say, /tapered .* cannot take a lid that slides\. Use a plain body or a cell pattern/); assert.doesNotMatch(a.say, /monolith|style /);
  const b = ask('sliding lid and 2 mm walls', P); assert.equal(+b.Q.features.find((f) => f.type === 'enclosure').wall, 2); assert.match(b.r.say, /got no sliding lid/);
});
test('a corner size that is said is set, rounder or sharper than it is; a size it has already is no change and no step', () => {
  for (const [q, r] of [['round the corners 2 mm', 2], ['round the corners 5 mm', 5]]) { const a = ask(q, localPlan('box 100 x 60 x 30 mm', emptyProject(), { bodies: [] }).start); assert.equal(val(a.Q, 'cornerR'), r, `${q}: ${a.r.say}`); }
  const inch = box(); inch.settings.units = { len: 'in' }; assert.ok(Math.abs(val(ask('round the corners 0.1', inch).Q, 'cornerR') - 2.54) < 0.01, 'a bare number is in the unit picked'); const P = run(starterProject(), [{ op: 'design_enclosure' }]), c = ask('round the corners 2 mm', P).r; assert.equal(c.ops[0].op, 'set_enclosure_stations'); assert.match(c.say, /corners rounded to 2 mm/);
  for (const q of ['make it 30 mm high', 'make it 100 x 60 x 30 mm', 'round the corners 3 mm']) { const a = ask(q, localPlan('box 100 x 60 x 30 mm', emptyProject(), { bodies: [] }).start).r; assert.deepEqual(a.ops, [], q); assert.match(a.say, /already/, q); }
});
test('several openings at once: each with its size, and the one that stays is named', () => {
  const P = run(starterProject(), [{ op: 'design_enclosure' }]), a = ask('make all openings 4 mm bigger', ask('make the hdmi opening 4 mm bigger', P).Q).r; assert.match(a.say, /changed the openings for USB data \([\d.]+ × [\d.]+ mm\)/); assert.match(a.say, /Mini HDMI stays as it is: no further that way\./); assert.match(a.say, /at the limit of an opening, short of what was asked/);
});
test('the names of the ports are not letters to write: the reply says how to label one, in plain names', () => {
  const P = run(starterProject(), [{ op: 'design_enclosure' }]); for (const q of ['write the port names on the case', 'engrave the names of the ports on the top', 'label the usb ports', 'label the ports']) { const { r } = ask(q, P); assert.deepEqual(r.ops, [], q); assert.match(r.say, /Say which port and its words, like "label the Mini HDMI port HDMI"/, q); }
  assert.equal(ask('label the Mini HDMI port HDMI', P).r.ops[0].port, 'MINI_HDMI', 'the example works'); assert.match(ask('write PORTS on the top', P).r.say, /"PORTS"/); assert.match(ask('the lid is too loose', box()).r.say, /"Lip tolerance" under Params/);
  const gone = run(P, [{ op: 'delete_part', part: 'BOARD' }]), two = ask('two halves with screws', gone).r; assert.match(two.say, /made round the board, and there is none among the parts/); assert.doesNotMatch(two.say, /role "board"|pcb/);
});
test('raised letters on the top: the height that is said names them, and letters cut in do not', () => {
  const on = (mode) => run(box(), [{ op: 'add_feature', feature: { type: 'text', name: 'TOOLS', text: 'TOOLS', body: 'Lid', face: '+z', mode, size: '8', depth: '0.5', pos: ['0', '0', '30'] } }]), a = ask('make it 40 mm high', on('emboss')).r; assert.match(a.say, /The raised letters stand 0\.5 mm above that\./); assert.doesNotMatch(ask('make it 40 mm high', on('engrave')).r.say, /raised letters/);
});
