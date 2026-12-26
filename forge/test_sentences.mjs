// Plain sentences read without a model, on a sleeve round a board, on the wizard's box and lid, and with no case yet: each row says what the sentence must change, and nothing else may change.
// Limits (at most, no thicker than, must fit in), which thing a clause is about, sizes in every spelling, power and questions. Pure reading: nothing is built.
import test from 'node:test'; import assert from 'node:assert/strict';
import { applyOps, wizardProject } from '../packages/core/src/model.js';
import { makeScope, fieldValue } from '../packages/core/src/expr.js';
import { caseSize, stationsForAI } from '../packages/core/src/enclosure-stations.js';
import { compactState } from '../packages/core/src/compact.js';
import { autoRows } from '../packages/core/src/vent-rows.js';
import { starterProject } from './src/starter.js'; import { localPlan } from './src/local-prompt.js'; import { planFocus } from './src/local-focus.js';

const r1 = (v) => Math.round(v * 10) / 10, apply = (P, ops) => applyOps(P, ops, { actor: 'user' }).project;
/** Everything a sentence here could change, as flat values. */
function state(P) {
  const s = {}, enc = P.features.find((f) => f.type === 'enclosure' && !f.suppressed), cs = compactState(P), v = makeScope(P.params);
  s.case = !!enc; for (const [n, b] of Object.entries(P.bodies || {})) { if (b.color) s[`colour ${n}`] = b.color; if (b.material) s[`material ${n}`] = b.material; }
  s.parts = Object.values(P.assets || {}).flatMap((a) => a.parts || []).filter((p) => !p.deleted && !p.removed).length;
  for (const h of ((P.analysis || {}).conditions || {}).heat || []) s[`heat ${h.target.pcb || h.target.body}`] = h.power_W;
  if (P.params.some((p) => p.name === 'outL')) { s.long = r1(v.ev('outL')); s.wide = r1(v.ev('outW')); s.high = r1(v.ev('floorT') + v.ev('innerH') + v.ev('lidT')); s.wall = r1(v.ev('wall')); s.corner = v.ev('cornerR'); s.board = `${v.ev('pcbL')} x ${v.ev('pcbW')}`; }
  if (!enc) return s;
  const c = caseSize(P), rows = autoRows(P).map((x) => x.f); s.long = r1(c.length); s.wide = r1(c.width); s.high = r1(c.height); s.wall = cs.wall; s.gap = cs.clearance; s.level = cs.level; s.how = enc.architecture || 'sleeve'; s.style = enc.style || ''; s.screws = enc.screws !== false; s.cap = enc.cap || '';
  s.corner = r1(Math.max(...stationsForAI(P).stations.map((q) => q.radius_top_mm))); s.vents = rows.map((f) => `${Math.round(fieldValue(P, f.patN, 1))} of ${r1(fieldValue(P, f.length))} x ${r1(fieldValue(P, f.width))}`).join(', ');
  for (const o of P.pcb.components.filter((q) => q.opening)) { const cut = (P.pcb.cutouts || []).find((x) => x.name === `port: ${o.name}`), b = cut && cut.box; s[o.name] = b ? `${r1(o.opening[1] === 'x' ? b[5] - b[4] : b[1] - b[0])} x ${r1(b[3] - b[2])}` : 'closed'; }
  for (const [k, n] of Object.entries(P.pcb.partClearance || {})) s[`room ${k}`] = n; return s;
}
const diff = (a, b) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => [k, b[k]]));
const starter = starterProject(), asset = Object.keys(starter.assets)[0], SLEEVE = apply(starter, [{ op: 'design_enclosure', architecture: 'sleeve' }]), FIRST = apply(starter, [{ op: 'design_enclosure', asset }]), BOX = wizardProject({ name: 'Box' });
const WITHIN = /within the|at least the/, SOC = 'heat RP3A0 SoC assumed size and place', V = '6 of 16.5 x 2.4, 6 of 16.5 x 2.4', on = (n, l, w) => `${n} of ${l} x ${w}, ${n} of ${l} x ${w}`;
/** A wall, a space or a level changes the outside with it, so the sizes need not be listed then. */
function same(want, got, q) { const g = { ...got }; if (['wall', 'gap', 'level', 'how'].some((k) => k in want)) for (const k of ['long', 'wide', 'high', 'corner', 'wall', 'gap', ...('level' in want ? ['cap'] : [])]) if (!(k in want)) delete g[k]; assert.deepEqual(g, want, q); }
/** The words a reply says it did not use are words of the sentence. */
function honest(q, say) { for (const m of say.matchAll(/(?:Not used: |nothing to do with |what to do with )((?:"[^"]*"(?:, )?)+)/g)) for (const w of m[1].matchAll(/"([^"]*)"/g)) assert.ok(q.toLowerCase().includes(w[1].toLowerCase()), `"${q}" is told of "${w[1]}", which was never typed: ${say}`); }
function run(P, rows, from = P) {
  const bad = []; for (const [q, want, says] of rows) try {
    const r = localPlan(q, P, {}); honest(q, r.say); const N = r.ops.length ? apply(P, r.ops) : P, a = state(N.features.some((f) => f.type === 'enclosure') ? from : P);
    same(want, diff(a, state(N)), q); if (says) assert.match(r.say, says, q); assert.equal(!Object.keys(want).length && r.ops.length > 0 && P !== starter, false, `${q}: ops that change nothing: ${JSON.stringify(r.ops).slice(0, 200)}`);
  } catch (e) { bad.push(`${q}\n   ${String(e.message).replace(/\s+/g, ' ').slice(0, 420)}`); } assert.equal(bad.length, 0, `${bad.length} of ${rows.length}:\n${bad.join('\n')}`);
}

test('a limit that holds already changes nothing and says so; one that does not is met', () => run(SLEEVE, [
  ['walls no thicker than 2 mm', {}, WITHIN], ['the walls must be no thicker than 2 mm', {}, WITHIN], ['no thicker than 2 mm walls', {}, WITHIN], ['walls not thicker than 2 mm', {}, WITHIN], ['max wall 2 mm', {}, WITHIN], ['2 mm walls max', {}, WITHIN], ['maximum wall thickness 2 mm', {}, WITHIN],
  ['walls up to 2 mm', {}, WITHIN], ['walls under 2 mm', {}, WITHIN], ['keep the walls under 2 mm', {}, WITHIN], ['walls 2 mm or less', {}, WITHIN], ['limit the wall thickness to 2 mm', {}, WITHIN], ['walls no thicker than 1.4 mm', { wall: 1.4 }],
  ['walls at least 1.5 mm', {}, WITHIN], ['walls at least 2 mm', { wall: 2 }], ['walls no thinner than 2 mm', { wall: 2 }], ['walls not less than 2 mm', { wall: 2 }], ['minimum 2 mm walls', { wall: 2 }], ['walls 2 mm or more', { wall: 2 }],
  ['clearance at most 1 mm', {}, WITHIN], ['no more than 1 mm clearance', {}, WITHIN], ['clearance at least 0.2 mm', {}, WITHIN], ['clearance no less than 1 mm', { gap: 1 }], ['clearance max 0.2 mm', { gap: 0.2 }],
  ['corner radius at most 5 mm', {}, WITHIN], ['corner radius no more than 2 mm', { corner: 2 }],
  ['it must fit in 100 x 60 x 30 mm', {}, WITHIN], ['must fit inside a 100 x 60 x 30 mm box', {}, WITHIN], ['fits in a 100 x 60 mm space', {}, WITHIN], ['make it fit in a 100 x 60 x 30 mm space', {}, WITHIN], ['max 100 x 60 x 30 mm', {}, WITHIN], ['max. 100x60x30', {}, WITHIN], ['maximum size 100 x 60 x 30 mm', {}, WITHIN],
  ['smaller than 100 x 60 x 30 mm', {}, WITHIN], ['at most 100 mm long, 60 mm wide and 30 mm high', {}, WITHIN], ['within 10 x 6 x 3 cm', {}, WITHIN], ['must fit in 30 x 100 x 60 mm', {}, WITHIN], ['no bigger than 100 x 60 x 30 mm', {}, WITHIN],
  ['no longer than 90 mm', {}, WITHIN], ['at most 90 mm long', {}, WITHIN], ['no wider than 40 mm', {}, WITHIN], ['the case must not be wider than 40 mm', {}, WITHIN], ['it can\'t be taller than 2 cm', {}, WITHIN], ['shorter than 100 mm', {}, WITHIN], ['20 mm high or less', {}, WITHIN], ['should not exceed 90 mm', {}, WITHIN],
  ['at most 50 mm', {}, /Which size/], ['at least 90 mm long', { long: 90 }], ['at least 40 mm wide', { wide: 40 }], ['no narrower than 40 mm', { wide: 40 }], ['no narrower than 30 mm', {}, WITHIN],
  ['no more than 12 vents', {}, WITHIN], ['at most 4 vents', { vents: on(4, 16.5, 2.4) }], ['at least 8 vents', { vents: on(8, 16.5, 2.4) }], ['vents at most 3 mm wide', {}, WITHIN], ['vents no wider than 2 mm', { vents: on(6, 16.5, 2) }],
  ['make the hdmi opening at most 12 mm wide', {}, WITHIN], ['make the hdmi opening at least 14 mm wide', { MINI_HDMI: '14 x 3.8' }], ['clearance around the soc at least 1 mm', { 'room RP3A0 SoC assumed size and place': 0.7 }],
  ['walls no thicker than 1.4 mm and no longer than 100 mm', { wall: 1.4 }], ['walls 2mm max, no wider than 45 mm, keep the vents', {}, WITHIN],
]));

test('a clause is about the thing it names, and "keep" is never about its neighbour', () => run(SLEEVE, [
  ['smaller but keep the vents', { level: 1 }], ['smaller, keep the vents', { level: 1 }], ['make it smaller and keep the vents', { level: 1 }], ['tighter, vents stay', { level: 1 }], ['make it more compact with the same vents', { level: 1 }], ['make the box smaller but keep the holes for air', { level: 1 }], ['smaller but keep the lid', { level: 1 }],
  ['make it smaller but keep the walls', { level: 1, gap: 0.2 }], ['bigger but keep the vents', {}], ['make it 5 mm longer but keep the width', { long: 73.8 }], ['make it red and keep the vents', { 'colour Shell': '#c0392b', 'colour Cap': '#c0392b' }], ['make the vents smaller but keep the count', { vents: on(6, 14.5, 1.8) }], ['keep the vents, 2 mm walls', { wall: 2 }],
  ['make the sd slot bigger', { MICRO_SD_SOCKET: '13.1 x 3' }], ['make the card slot 2 mm wider', { MICRO_SD_SOCKET: '14.1 x 2' }], ['make the micro sd slot wider', { MICRO_SD_SOCKET: '13.1 x 2' }], ['make the memory card slot wider', { MICRO_SD_SOCKET: '13.1 x 2' }], ['widen the slot of the sd card', { MICRO_SD_SOCKET: '13.1 x 2' }],
  ['make the camera slot wider', { CAMERA_CONNECTOR: '18.6 x 1.8' }], ['make the slot for the camera wider', { CAMERA_CONNECTOR: '18.6 x 1.8' }], ['make the hole for the camera wider', { CAMERA_CONNECTOR: '18.6 x 1.8' }], ['wider usb power slot', { USB_POWER: '9.1 x 3.6' }], ['bigger slot for hdmi', { MINI_HDMI: '12.8 x 4.8' }], ['cover the sd card slot', { MICRO_SD_SOCKET: 'closed' }],
  ['make the lego slot wider', {}, /No part with an opening is called "lego"/], ['add a slot for the ribbon cable', {}, /tap the face/], ['wider slots', { vents: on(6, 16.5, 3) }], ['make the vent slots 2 mm wide', { vents: on(6, 16.5, 2) }], ['make the vents bigger', { vents: on(6, 18.5, 3) }],
  ['remove the power', {}, /Do you mean the part USB_POWER\?/], ['delete the data', {}, /Do you mean the part USB_DATA\?/], ['without power', {}, /USB_POWER/], ['leave out the power', {}, /USB_POWER/], ['delete usb power', { parts: starterParts() - 1, USB_POWER: undefined }], ['remove the vents', { vents: '' }],
]));
test('"smaller but keep the screws" keeps them, though a tighter case alone lets them go', () => {
  const caps = ['smaller', 'smaller but keep the screws'].map((q) => state(apply(SLEEVE, localPlan(q, SLEEVE, {}).ops)).cap); assert.doesNotMatch(caps[0], /screw/); assert.match(caps[1], /screw/);
});
function starterParts() { return state(SLEEVE).parts; }

test('sizes in every spelling, on each side, and against the board', () => run(SLEEVE, [
  ['make it 10cm x 6cm x 3cm', { long: 100, wide: 60, high: 30 }], ['make it 10 cm x 6 cm x 3 cm', { long: 100, wide: 60, high: 30 }], ['make it 100x60x30', { long: 100, wide: 60, high: 30 }], ['100mm x 60mm x 30mm', { long: 100, wide: 60, high: 30 }], ['make it 100*60*30 mm', { long: 100, wide: 60, high: 30 }], ['make it 10 x 6 x 3 cm', { long: 100, wide: 60, high: 30 }], ['make it 100 by 60 mm', { long: 100, wide: 60 }], ['make it 4" x 2" x 1"', { long: 101.6, wide: 50.8, high: 25.4 }],
  ['one and a half mm walls', { wall: 1.5 }], ['walls one and a half millimetres', { wall: 1.5 }], ['wall two millimetres', { wall: 2 }], ['two and a half mm walls', { wall: 2.5 }], ['one point five mm walls', { wall: 1.5 }], ['1,5 mm walls', { wall: 1.5 }], ['make it five mm wider', { wide: 41.2 }],
  ['5 mm wider', { wide: 41.2 }], ['5 mm wider on each side', { wide: 46.2 }], ['5 mm wider on both sides', { wide: 46.2 }], ['2 mm longer at each end', { long: 72.8 }], ['make the hdmi opening 1 mm wider on each side', { MINI_HDMI: '13.8 x 3.8' }],
  ['make the case 5 mm longer than the board', { long: 70 }], ['10 mm wider than the board', { wide: 40 }], ['3 mm longer than the pcb on each side', { long: 71 }], ['2 mm wider than it is now', { wide: 38.2 }], ['5 mm taller than the board', {}, /flat/], ['5 mm longer than the camera', {}, /size of the case and of the board/],
  ['design a case for this board that is 90 mm long, 50 mm wide', { long: 90, wide: 50 }],
]));

test('power goes to the thing it is said of, and to nothing that is not there', () => { const at = (k, w) => ({ [k]: w, 'heat BOARD': undefined }); run(SLEEVE, [
  ['SoC 2 W', at(SOC, 2)], ['soc: 2 W', at(SOC, 2)], ['2 W soc', at(SOC, 2)], ['the soc draws 2 W', at(SOC, 2)], ['2 W in the soc', at(SOC, 2)], ['hdmi 0.5 W', at('heat MINI_HDMI', 0.5)], ['SoC 2 W, hdmi 0.5 W', { ...at(SOC, 2), 'heat MINI_HDMI': 0.5 }], ['SoC 2 W and the board 1 W', { [SOC]: 2, 'heat BOARD': 1 }],
  ['the board draws 2.5 W', { 'heat BOARD': 2.5 }], ['2.5 W', { 'heat BOARD': 2.5 }], ['it draws at most 3 W', { 'heat BOARD': 3 }], ['max 2 W', { 'heat BOARD': 2 }], ['a 5 W charger', {}, /"charger" is not a part of this board/], ['5 W laser', {}, /"laser"/], ['10 watt-hour battery', {}, /what a battery holds/], ['10 Wh battery', {}, /what a battery holds/], ['the power supply is 15 W', {}],
]); });

test('a question changes nothing and is answered about the thing it names', () => run(SLEEVE, [
  ['how big is the hdmi opening', {}, /MINI_HDMI is 11\.8 mm wide and 3\.8 mm high/], ['how wide is the camera slot?', {}, /CAMERA_CONNECTOR is 17\.6 mm wide/], ['how long is the board', {}, /board is 65 mm long and 30 mm wide/], ['how many vents are there?', {}, /6 slots/], ['how big are the vents', {}, /16\.5 mm long and 2\.4 mm wide/], ['how big is the case', {}, /68\.8 mm long/], ['how big is the lego opening', {}, /no opening called "lego"/],
  ['how thick are the walls?', {}, /1\.6 mm thick/], ['is it wider than 40 mm?', {}], ['should the walls be thicker than 2 mm?', {}], ['can it be smaller than 60 mm?', {}],
]));

test('the wizard\'s box and lid', () => run(BOX, [
  ['walls no thicker than 2 mm', {}, WITHIN], ['walls no thinner than 2.5 mm', { wall: 2.5, long: 66.2, wide: 46.2 }], ['corner radius at most 5 mm', {}, WITHIN], ['corner radius at most 2 mm', { corner: 2 }], ['it must fit in 100 x 60 x 30 mm', {}, WITHIN], ['smaller than 60 x 100 x 30 mm', {}, WITHIN], ['no taller than 20 mm', {}, WITHIN], ['no higher than 15 mm', { high: 15 }], ['no longer than 90 mm', {}, WITHIN], ['at most 90 mm', {}, WITHIN], ['at least 80 mm long', { long: 80 }],
  ['make it 10cm x 6cm x 3cm', { long: 100, wide: 60, high: 30 }], ['make it 100x60x30', { long: 100, wide: 60, high: 30 }], ['one and a half mm walls', { wall: 1.5, long: 64.2, wide: 44.2 }], ['5 mm wider on each side', { wide: 55.2 }], ['15 mm longer than the board', { long: 75 }], ['add 5 mm to the length', { long: 70.2 }],
  ['add a cylinder 10 mm diameter 20 mm tall', {}], ['make a cylinder 10 mm diameter 20 mm tall', {}], ['a box for a board 80 x 50 mm', { board: '80 x 50', long: 85.2, wide: 55.2 }], ['keep the walls but make it 5 mm longer', { long: 70.2 }], ['a 5 W charger', {}], ['how big is the usb opening', {}, /USB-C is 9\.5 mm wide/], ['how big is the hdmi opening', {}, /no opening called "hdmi"/], ['make the sd slot bigger', {}],
].map(([q, w, s]) => [q, Object.keys(w).some((k) => k === 'wall') ? w : w, s])));

test('no case yet: the first one is designed with the limits and sizes that were said', () => run(starter, [
  ['a case with walls no thicker than 2 mm', {}], ['a case with walls at least 2 mm', { wall: 2 }], ['a case no longer than 100 mm', {}, WITHIN], ['a case that fits in 100 x 60 x 30 mm', {}, WITHIN], ['design a 100x60x30 case', { long: 100, wide: 60, high: 30 }], ['design a case for this board that is 90 mm long, 50 mm wide', { long: 90, wide: 50 }], ['design a case 5 mm longer than the board', { long: 70 }], ['case with at most 8 vents', {}], ['case with 5 vents', { vents: on(5, 16.5, 2.4) }],
  ['a snap-fit case at most 30 mm high', { how: 'snap' }], ['design a case with one and a half mm walls', { wall: 1.5 }], ['smaller but keep the vents', { level: 1 }], ['a 5 W charger', {}], ['remove the power', {}, /USB_POWER\?/], ['how big is the hdmi opening', {}, /no case yet/],
], FIRST));

test('the same words said of a thing that is pointed at', () => {
  const at = { body: { kind: 'body', name: 'Shell' }, hdmi: { kind: 'part', asset, i: starter.assets[asset].parts.findIndex((p) => /HDMI/.test(p.name)), name: 'MINI_HDMI' } };
  for (const [f, q, want, says] of [['body', 'walls no thicker than 2 mm', {}, WITHIN], ['body', 'clearance at most 1 mm', {}, WITHIN], ['body', 'one and a half mm walls', { wall: 1.5 }], ['hdmi', 'opening no wider than 14 mm', {}, WITHIN], ['hdmi', 'make the opening 14 mm wide', { MINI_HDMI: '14 x 3.8' }], ['hdmi', 'clearance at least 0.1 mm', {}, WITHIN]]) {
    const r = planFocus(q, at[f], SLEEVE, { bodies: [] }); assert.ok(r.handled, q); same(want, diff(state(SLEEVE), state(r.ops.length ? apply(SLEEVE, r.ops) : SLEEVE)), q); if (says) assert.match(r.say, says, q);
  }
  assert.equal(planFocus('smaller but keep the vents', at.body, SLEEVE, { bodies: [] }).handled, false, 'the whole request goes to the reader of the case');
});
