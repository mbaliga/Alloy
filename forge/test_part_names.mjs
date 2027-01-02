// What a part is, from the names board files give it (KiCad, IDF libraries, STEP): a header, a socket strip, a socket for a chip and a "4-pin" crystal are inside; what a finger, a plug or a
// charging dock reaches gets an opening. A name never decides against the person: any opening can be closed in words. And a small thin part is a part, never a layer of the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { reachOf, isLayer } from '../packages/core/src/device.js';
import { assemblyFromMeshes } from '../packages/core/src/assembly.js';
import { guessOrient, guessTags, applyGuess } from '../packages/core/src/assembly-design.js';
import { localPlan } from './src/local-prompt.js';
import { projectFromParts } from './tools/synth-boards.mjs';
import { syntheticDeviceAsset } from './tools/synth-device.mjs';
import { standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup(); const S = standInSession();
const at = (x0, x1, y0, y1, z0, z1) => ({ min: [x0, y0, z0], max: [x1, y1, z1] }), BOARD = [-35, 35, 0, 1.6, -18, 18], EDGE = at(-12, 12, 1.6, 10, 15, 17.8), MIDDLE = at(-12, 12, 1.6, 10, -2, 0.5);
const INSIDE = ['PinHeader_1x10_P2.54mm_Vertical', 'Connector_PinHeader_2.54mm:PinHeader_1x10_P2.54mm_Vertical', 'PinSocket_1x10_P2.54mm_Vertical', 'Connector_PinSocket_2.54mm:PinSocket_2x05', 'Pin_Header_Straight_1x10', 'Pin_Header_Angled_1x04',
  'Header, 10-Pin', 'HEADER 2X5', 'Pin headers', 'pin strip', 'IDC-Header_2x05_P2.54mm_Vertical', 'Socket_Strip_Straight_1x08', 'SocketStrip', 'PINHD-1X4', 'HDR-1x4', 'CONN_HEADER', 'DIP-8_W7.62mm_Socket', 'DIP_Socket-14', 'SIP-4 socket', 'IC socket', 'Socket_ESP32',
  'Crystal_SMD_3225-4Pin_3.2x2.5mm', 'Crystal_HC49-4H_Vertical', '10-Pin', 'Pin_D1.0mm_L10.0mm', 'Relay 5 pin', 'Module_ESP32 38-pin'];
const OUT = ['PIN', 'PIN1', 'PINS', 'Pin 3', 'POGO_PIN1', 'Pogo pin header', 'Spring-loaded pin', 'spring contact', 'Contact pin', 'USB_C_Receptacle_16Pin', 'USB A socket', 'RJ45 socket 8 pin', 'SD card socket', 'Power socket', 'LED_RGB_4Pin', 'SW_4Pin_Tactile'];
const SIDE = ['JST_PH_B2B-PH-K_1x02_P2.00mm_Vertical', 'JST header 4 pin', 'Molex header', 'Barrel jack 3-pin', 'Screw_Terminal header', 'Conn_01x04_Pin']; // reached at the edge of the board, not in the middle
const sticks = (p, bbox) => reachOf({ ...p, bbox }, BOARD).sticks;

test('the names of parts: what is reached from outside gets an opening, headers, sockets for chips and "N-pin" parts do not', () => {
  for (const n of INSIDE) assert.deepEqual([sticks({ name: n }, EDGE), sticks({ name: n }, MIDDLE)], [false, false], n);
  for (const n of OUT) assert.deepEqual([sticks({ name: n }, EDGE), sticks({ name: n }, MIDDLE)], [true, true], n);
  for (const n of SIDE) assert.deepEqual([sticks({ name: n }, EDGE), sticks({ name: n }, MIDDLE)], [true, false], n);
});
test('the same when the board file calls the part J2 and its library says what it is', () => {
  for (const n of INSIDE) assert.deepEqual([sticks({ name: 'J2', what: n }, EDGE), sticks({ name: 'J2', what: n }, MIDDLE)], [false, false], n);
  for (const n of OUT) assert.equal(sticks({ name: 'J2', what: n }, MIDDLE), true, n);
  for (const n of SIDE) assert.deepEqual([sticks({ name: 'J2', what: n }, EDGE), sticks({ name: 'J2', what: n }, MIDDLE)], [true, false], n);
});
const board = (n, b) => projectFromParts([['BOARD', [-35, 35, -18, 18, 0, 1.6]], ['USB_C', [28.4, 35.8, -4.5, 4.5, 1.6, 4.8]], ['U1', [-20, -13, -12, -5, 1.6, 2.5]], ['C5', [10, 18, -14, -6, 1.6, 12.6]], [n, b]], 'B', 'a1', [[-32, -15, 3.2], [32, -15, 3.2], [-32, 15, 3.2], [32, 15, 3.2]]);
const design = (P) => applyOps(P, [{ op: 'design_enclosure' }], { actor: 'user' }).project;
test('a case round a board with a header, a chip socket or a crystal is closed over them and passes', async () => {
  for (const n of ['PinHeader_1x10_P2.54mm_Vertical', 'PinSocket_1x10_P2.54mm_Vertical', 'Header, 10-Pin', 'DIP-8_W7.62mm_Socket', 'Crystal_SMD_3225-4Pin_3.2x2.5mm']) for (const b of [[-12.7, 12.7, 13.8, 16.3, 1.6, 10.1], [-12.7, 12.7, -2, 0.5, 1.6, 10.1]]) {
    const P = design(board(n, b)), r = await S.build(P), c = S.check(r.id); assert.deepEqual(P.pcb.cutouts.map((q) => q.name), ['port: USB_C'], n); assert.equal(c.passed, true, `${n}: ${c.checks.filter((x) => !x.pass).map((x) => x.detail)}`); S.dispose(r.id); }
});
test('any opening is closed in words: by the name of the part, or by what it is', () => {
  for (const [n, b, word] of [['PinHeader_1x10_P2.54mm_Horizontal', [-12.7, 12.7, 13, 20, 1.6, 4.1], 'pin header'], ['LED_D3', [-12, -9, -2, 1, 1.6, 6], 'light'], ['SW_Push', [-12, -6, -2, 4, 1.6, 7], 'button'], ['SW_Push', [-12, -6, -2, 4, 1.6, 7], 'switch'], ['POGO_PIN1', [-12, -10, -2, 0, 1.6, 12], 'pogo pin']]) {
    const P = design(board(n, b)); assert.ok(P.pcb.cutouts.some((q) => q.name !== 'port: USB_C'), n);
    for (const t of [`close the ${word} opening`, `remove the opening for the ${word}`, `the ${word} needs no opening`, `no hole for the ${word}`]) { const r = localPlan(t, P, { bodies: [] }); assert.deepEqual(r.ops.map((o) => [o.op, o.remove]), [['set_port', true]], `${t}: ${r.say}`); assert.deepEqual(applyOps(P, r.ops, { actor: 'user' }).project.pcb.cutouts.map((q) => q.name), ['port: USB_C'], t); } }
  const P = design(board('LED_D3', [-12, -9, -2, 1, 1.6, 6])), r = localPlan('make it blue and the led needs no opening', P, { bodies: [] }); assert.ok(r.ops.some((o) => o.op === 'set_body_color') && r.ops.some((o) => o.op === 'set_port'), r.say); assert.doesNotMatch(r.say, /ignored/);
});
test('nothing is dropped for being small: a small part in or on the board is a part, whatever it is called; a sheet over the board is the board', () => {
  for (const [smalls, kept, listed] of [[40, 53, 54], [207, 220, 221]]) {
    const a = syntheticDeviceAsset(wasm, assemblyFromMeshes, { smalls }); a.orient = guessOrient(a); applyGuess(a, guessTags(a)); assert.equal(a.parts.filter((p) => p.tag === 'component').length, kept); assert.ok(!a.parts.some(isLayer));
    const P = emptyProject(); P.assets.asm1 = a; const Q = applyOps(P, [{ op: 'design_enclosure', asset: 'asm1', style: 'organic', fit: 'tight' }], { actor: 'user' }).project; assert.equal(Q.pcb.kept.length, listed, 'every wrapped solid is listed for the exact check'); }
  const of = (extra, vol) => { const P = projectFromParts([['proj_PCB', [0, 60, -40, 0, 0, 1.51]], ['J1_USB_C', [55, 61, -24, -15, 1.51, 4.8]], extra], 'B'), a = P.assets.a1; if (vol) a.parts[2].vol = vol; a.orient = guessOrient(a); applyGuess(a, guessTags(a)); assert.equal(a.parts[0].tag, 'board', extra[0]); return isLayer(a.parts[2]); };
  for (const x of [['Body 3', [10, 12, -12, -10, 1.51, 1.6]], ['Solid', [10, 14, -12, -10, 1.51, 1.56]], ['8500001', [10, 12, -12, -10, 0.4, 1.4]], ['U7', [10, 20, -20, -10, 1.51, 1.61]]]) assert.equal(of(x), false, x[0]);
  for (const x of [['Body 3', [0, 60, -40, 0, 1.51, 1.545]], ['F.Cu', [10, 14, -12, -10, 1.51, 1.545]], ['F.Paste', [10, 11, -12, -11, 1.51, 1.61]], ['Body 4', [1, 59, -39, -1, 0, 0.1]], ['Solid', [1, 59, -39, -1, -0.035, 1.545]], ['proj_copper', [1, 59, -39, -1, -0.035, 1.545]]]) assert.equal(of(x), true, x[0]);
  for (const n of ['proj_copper', 'Solid']) assert.equal(of([n, [1, 59, -39, -1, -0.035, 1.545]], 150), true, `${n}, tracks on both faces and little between them, is no hollow case`);
});
