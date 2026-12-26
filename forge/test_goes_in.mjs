/* Every case can be put together: over every test board, each way of closing a case and a few of its options, no part of the board meets the case on its way in, and the scorecard has a row that says so
   and names the part when one does. Runs on tools/standin/kernel.mjs, a mesh stand-in for the B-rep kernel. */
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { applyOps, clone } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { STEP_BOARDS, stepProject, IDF_BOARDS, idfProject } from './tools/varied-boards.mjs';
import { standIn, standInSession } from './tools/standin/kernel.mjs';

const wasm = await Module(); wasm.setup();
const S = standInSession(), T = 1.6;
const design = (P, o) => applyOps(P, [{ op: 'design_enclosure', ...o }], { actor: 'user' }).project;
const box = (b) => standIn.box(...b).m;
const archOf = (P) => P.features.find((f) => f.type === 'enclosure').architecture || 'sleeve';
const WAY = { sleeve: /^rear insertion path clear/, slide: /^the board goes in from above/, clamshell: /^the board goes in from above/, snap: /^the board goes in from above/ };
async function made(P) { const b = await S.build(P), card = S.check(b.id).checks; return { b, card, way: card.find((c) => WAY[archOf(P)].test(c.label)), fails: card.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`) }; }

/** The same question asked without the scorecard: each part's box swept out of the built bodies the way the board goes. The parts that meet the case, by name. */
function meets(P, b) {
  const by = Object.fromEntries([...S.builds.get(b.id).bodies].map(([n, x]) => [n, x.m])), arch = archOf(P), out = [], E = 0.02;
  for (const c of P.pcb.components) {
    if (/^Placement keep-out/.test(c.name)) continue; // room the board file asks for, not a part
    const way = c.box.map((v, i) => v + (i % 2 ? -E : E)), up = way.slice(); if (arch === 'sleeve') way[1] = 300; else way[3] = 300;
    let v = box(way).intersect(by.Shell).volume(); if (arch === 'clamshell' || arch === 'snap') { up[2] = -300; v += box(up).intersect(by.Cap).volume(); }
    if (v > 0.01) out.push(c.name);
  }
  return out;
}
const STYLES = { sleeve: {}, organic: { style: 'organic' }, slide: { architecture: 'slide' }, clamshell: { architecture: 'clamshell' }, snap: { architecture: 'snap' } };
const boards = [['starter', () => starterProject()], ...Object.keys(STEP_BOARDS).map((n) => [n, () => stepProject(wasm, n)]), ...Object.keys(IDF_BOARDS).map((n) => [`IDF ${n}`, () => idfProject(wasm, n)])];

boards.forEach(([name, project], i) => test(`${name}: every case can be put together`, async () => {
  const P0 = await project();
  // each way of closing it, as it comes; the options are dealt out over the boards, one for each board, and a clamshell and a snap-fit, which open the same way, take turns
  const MORE = [{ compact: 1 }, { compact: 2 }, { wall: 2.4 }, { clearance: 0.6 }], tries = Object.entries(STYLES).flatMap(([s, o], k) => [...(s === (i % 2 ? 'clamshell' : 'snap') && k !== i % 4 ? [] : [[s, o]]), ...(k < 4 && k === i % 4 ? [[s, { ...o, ...MORE[(i + (i >> 2)) % 4], ...(k ? {} : { style: 'bullet' }) }]] : [])]);
  for (const [s, o] of tries) {
    const P = design(P0, o), { b, way, fails } = await made(P), what = `${s} ${JSON.stringify(o)}`;
    assert.ok(way, `${what}: no row for the way in`); assert.ok(way.pass, `${what}: ${way.detail}`); assert.deepEqual(meets(P, b), [], what); assert.deepEqual(fails, [], what);
  }
}));

// ───────── and a case that can't be put together says which part is in the way
const PINS = { size: [-40, 40, -25, 25], holes: [[-36, 21, 3.2], [36, 21, 3.2], [-36, -21, 3.2], [36, -21, 3.2]], vias: [] };
const board = (parts, o = {}) => { STEP_BOARDS.t = { ...PINS, parts }; try { return design(stepProject(wasm, 't'), o); } finally { delete STEP_BOARDS.t; } };
const AERIALS = { SMA_Edge_1: [-5, 1.5, 23, 34, -2, 4.5], SMA_Edge_2: [-5, 1.5, -34, -23, -2, 4.5], ESP32: [-10, 8, -10, 10, T, 4.7] };
const PLUGS = { USB_C_1: [-30, -21, -26.5, -19, T, 4.8], USB_C_2: [21, 30, 19, 26.5, T, 4.8], ESP32: [-10, 8, -10, 10, T, 4.7] };

test('sockets on opposite sides: a sleeve, an organic body and a box take the board, and the reply offers one that keeps the wall whole', async () => {
  for (const parts of [AERIALS, PLUGS]) for (const s of ['sleeve', 'organic', 'slide']) {
    const P = board(parts, STYLES[s]), { b, way, fails } = await made(P); assert.ok(way.pass, `${s}: ${way.detail}`); assert.deepEqual(meets(P, b), [], s); assert.deepEqual(fails, [], s);
  }
  STEP_BOARDS.t = { ...PINS, parts: AERIALS }; try { const r = applyOps(stepProject(wasm, 't'), [{ op: 'design_enclosure' }], { actor: 'user' }); assert.match(r.log.join('\n'), /SMA_Edge_1.*has to pass behind the wall \(a two-part case, say "make it a clamshell"/); } finally { delete STEP_BOARDS.t; }
});
test('a part with no way in is named by the row, however the case is closed', async () => {
  // plastic where each part has to pass: behind the plug in a sleeve and an organic body, over it in a box, and on the lid over the chip
  const stop = (P, body, at) => applyOps(P, [{ op: 'add_feature', feature: { type: 'box', name: 'bar', body, op: 'add', size: at.slice(0, 3).map(String), pos: at.slice(3).map(String), anchor: 'center' } }], { actor: 'user' }).project;
  for (const [s, body, at, says] of [['sleeve', 'Shell', [2, 2.4, 8, -15, 3.4, 23], /USB_C_1 meets .* on its way in from the rear.*can't go in/], ['organic', 'Shell', [2, 2.4, 8, -15, 3.4, 23], /USB_C_1 meets .* on its way in from the rear/],
    ['slide', 'Shell', [6, 1, 12, -25, 6, 23], /USB_C_1 meets .* of the base on its way in/], ['clamshell', 'Shell', [6, 1, 12, -25, 6, 23], /USB_C_1 meets/], ['snap', 'Cap', [4, 12, 4, 0, 7, 0], /the lid meets (ESP32|PCB)/]]) {
    const P = board(PLUGS, STYLES[s]); assert.ok((await made(P)).way.pass, s); const Q = stop(P, body, at), { way } = await made(Q); assert.equal(way.pass, false, `${s}: ${way.detail}`); assert.match(way.detail, says, s);
  }
  // an organic body that narrows behind its widest part, with no channel cut for it
  const O = clone(board(PLUGS, STYLES.organic)), rows = O.features.find((f) => f.type === 'enclosure').spec.stations.organic; for (const r of rows.slice(-3)) { r[1] = 14; r[2] = 14; } for (const c of O.pcb.components) delete c.insert;
  const { way } = await made(O); assert.equal(way.pass, false, way.detail); assert.match(way.detail, /USB_C_[12] meets/);
});
