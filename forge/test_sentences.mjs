// Plain sentences read without a model, on a sleeve round a board, on the wizard's box and lid, and with no case yet: each row says what the sentence must change, and nothing else may change.
// Limits (at most, no thicker than, must fit in), which thing a clause is about, sizes in every spelling, power and questions. Pure reading: nothing is built.
import test from 'node:test'; import assert from 'node:assert/strict';
import { applyOps, emptyProject, wizardProject } from '../packages/core/src/model.js';
import { makeScope, fieldValue } from '../packages/core/src/expr.js';
import { caseSize, stationsForAI } from '../packages/core/src/enclosure-stations.js';
import { compactState } from '../packages/core/src/compact.js';
import { autoRows } from '../packages/core/src/vent-rows.js';
import { starterProject } from './src/starter.js'; import { localPlan } from './src/local-prompt.js'; import { planFocus } from './src/local-focus.js';

const r1 = (v) => Math.round(v * 10) / 10, apply = (P, ops) => applyOps(P, ops, { actor: 'user' }).project;
/** The modelling steps, each in a few words: where a sketch lies, which body a solid joins or cuts, how copies stand. */
const STEP = {
  sketch: (f) => `${f.shape} ${f.w}${f.h && !/circle|polygon/.test(f.shape) ? ` x ${f.h}` : ''} on ${f.onBody ? `${f.onBody} ${f.onFace}` : f.plane}`, extrude: (f) => `${f.op} ${f.mode === 'through' ? 'through' : f.dist} ${f.body}${f.mode === 'symmetric' ? ' both ways' : ''}`, revolve: (f) => `turn ${f.angle} round ${f.axis} ${f.body}`,
  pattern_body: (f) => `${f.kind} ${f.count}${f.kind === 'grid' ? ` x ${f.count2}` : ''} ${f.kind === 'polar' ? `round ${f.axis} at ${f.center.join(' ')}${f.angle === '360' ? '' : ` over ${f.angle}`}` : `by ${f.step.join(' ')}${f.kind === 'grid' ? ` and ${f.step2.join(' ')}` : ''}`} ${f.body}`, mirror_body: (f) => `mirror ${f.plane} ${f.body}${f.into ? ` into ${f.into}` : ''}`,
  fillet: (f) => `${f.mode} ${f.radius} ${f.edges === 'face' ? f.face : f.edges} ${f.body}`, hollow: (f) => `hollow ${f.wall} open ${f.open} ${f.body}`,
};
/** Everything a sentence here could change, as flat values. */
function state(P) {
  const s = {}, enc = P.features.find((f) => f.type === 'enclosure' && !f.suppressed), cs = compactState(P), v = makeScope(P.params);
  s.case = !!enc; for (const [n, b] of Object.entries(P.bodies || {})) { if (b.color) s[`colour ${n}`] = b.color; if (b.material) s[`material ${n}`] = b.material; }
  s.parts = Object.values(P.assets || {}).flatMap((a) => a.parts || []).filter((p) => !p.deleted && !p.removed).length;
  for (const h of ((P.analysis || {}).conditions || {}).heat || []) s[`heat ${h.target.pcb || h.target.body}`] = h.power_W;
  for (const [n, o] of Object.entries((P.pcb || {}).portOverrides || {})) if (o.shift) s[`${n} at`] = o.shift.join(' ');
  for (const a of Object.values(P.assets || {})) for (const p of a.parts || []) if ((p.offset || []).some((x) => x)) s[`moved ${p.name}`] = p.offset.map(r1).join(' ');
  const steps = P.features.filter((f) => STEP[f.type]).map((f) => STEP[f.type](f)).join('; '); if (steps) s.steps = steps;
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
  ['make it smaller but keep the walls', { level: 1, gap: 0.2 }], ['bigger but keep the vents', { gap: 0.8 }], ['make it 5 mm longer but keep the width', { long: 73.8 }], ['make it red and keep the vents', { 'colour Shell': '#c0392b', 'colour Cap': '#c0392b' }], ['make the vents smaller but keep the count', { vents: on(6, 14.5, 1.8) }], ['keep the vents, 2 mm walls', { wall: 2 }],
  ['make the sd slot bigger', { MICRO_SD_SOCKET: '13.1 x 3' }], ['make the card slot 2 mm wider', { MICRO_SD_SOCKET: '14.1 x 2' }], ['make the micro sd slot wider', { MICRO_SD_SOCKET: '13.1 x 2' }], ['make the memory card slot wider', { MICRO_SD_SOCKET: '13.1 x 2' }], ['widen the slot of the sd card', { MICRO_SD_SOCKET: '13.1 x 2' }],
  ['make the camera slot wider', { CAMERA_CONNECTOR: '18.6 x 1.8' }], ['make the slot for the camera wider', { CAMERA_CONNECTOR: '18.6 x 1.8' }], ['make the hole for the camera wider', { CAMERA_CONNECTOR: '18.6 x 1.8' }], ['wider usb power slot', { USB_POWER: '9.1 x 3.6' }], ['bigger slot for hdmi', { MINI_HDMI: '12.8 x 4.8' }], ['cover the sd card slot', { MICRO_SD_SOCKET: 'closed' }],
  ['make the lego slot wider', {}, /No part with an opening is called "lego"/], ['add a slot for the ribbon cable', {}, /tap the face/], ['wider slots', { vents: on(6, 16.5, 3) }], ['make the vent slots 2 mm wide', { vents: on(6, 16.5, 2) }], ['make the vents bigger', { vents: on(6, 18.5, 3) }],
  ['remove the power', {}, /Do you mean the part USB_POWER\?/], ['delete the data', {}, /Do you mean the part USB_DATA\?/], ['without power', {}, /USB_POWER/], ['leave out the power', {}, /USB_POWER/], ['delete usb power', { parts: starterParts() - 1, USB_POWER: undefined }], ['remove the vents', { vents: '' }],
]));
test('"smaller but keep the screws" keeps them, though a tighter case alone lets them go', () => {
  const caps = ['smaller', 'smaller but keep the screws'].map((q) => state(apply(SLEEVE, localPlan(q, SLEEVE, {}).ops)).cap); assert.doesNotMatch(caps[0], /screw/); assert.match(caps[1], /screw/);
});

const MOVED = (name, at) => ({ [`${name} at`]: at }), SHUT = (...l) => Object.fromEntries(l.map((n) => [n, 'closed'])), NOT_COPIED = /belongs to its part, so it is not copied/;
test('every word for a hole in the wall is the hole, whatever is done to it, and never the part behind it', () => run(SLEEVE, [
  ['move the hdmi hole left 2 mm', MOVED('MINI_HDMI', '-2 0 0')], ['move the hdmi cutout left 2 mm', MOVED('MINI_HDMI', '-2 0 0')], ['move the hdmi opening 2 mm to the left', MOVED('MINI_HDMI', '-2 0 0')], ['move the hdmi window up 1 mm', MOVED('MINI_HDMI', '0 1 0')], ['shift the camera slot down 0.5 mm', MOVED('CAMERA_CONNECTOR', '0 -0.5 0')], ['nudge the hdmi hole 1 mm to the right', MOVED('MINI_HDMI', '1 0 0')],
  ['raise the hdmi hole 1 mm', MOVED('MINI_HDMI', '0 1 0')], ['lower the hdmi hole by 0.5 mm', MOVED('MINI_HDMI', '0 -0.5 0')], ['push the usb power hole up 1 mm', MOVED('USB_POWER', '0 1 0')], ['bring the hdmi hole down 1 mm', MOVED('MINI_HDMI', '0 -1 0')], ['drop the hdmi hole 1 mm', MOVED('MINI_HDMI', '0 -1 0')], ['slide the sd slot 1 mm to the left', MOVED('MICRO_SD_SOCKET', '0 0 -1')], ['move the hole for the sd card 1 mm right', MOVED('MICRO_SD_SOCKET', '0 0 1')],
  ['the hdmi hole should be 2 mm further left', MOVED('MINI_HDMI', '-2 0 0')], ['the hdmi hole is 1 mm too low', MOVED('MINI_HDMI', '0 1 0')], ['the hdmi hole is too low', {}, /How far should it move up/], ['the hdmi hole needs to go up 1 mm', MOVED('MINI_HDMI', '0 1 0')], ['i want the hdmi hole 1 mm higher up', MOVED('MINI_HDMI', '0 1 0')], ['the hdmi hole is 1 mm too narrow', { MINI_HDMI: '12.8 x 3.8' }], ['the hdmi hole is too small', { MINI_HDMI: '12.8 x 4.8' }],
  ['move the hdmi hole up 1 mm and 2 mm left', MOVED('MINI_HDMI', '-2 1 0')], ['make the hdmi hole 2 mm wider and move it up 1 mm', { MINI_HDMI: '13.8 x 3.8', ...MOVED('MINI_HDMI', '0 1 0') }], ['make the hdmi hole 2 mm wider and the hdmi hole 1 mm taller', { MINI_HDMI: '13.8 x 4.8' }], ['move the hdmi and usb data openings up 1 mm', { ...MOVED('MINI_HDMI', '0 1 0'), ...MOVED('USB_DATA', '0 1 0') }],
  ['delete the hdmi hole', SHUT('MINI_HDMI')], ['remove the camera slot', SHUT('CAMERA_CONNECTOR')], ['get rid of the hdmi cutout', SHUT('MINI_HDMI')], ['take the hdmi hole away', SHUT('MINI_HDMI')], ['fill the hdmi hole', SHUT('MINI_HDMI')], ['delete the hdmi hole and the camera slot', SHUT('MINI_HDMI', 'CAMERA_CONNECTOR')], ['delete the hdmi and usb data holes', SHUT('MINI_HDMI', 'USB_DATA')],
  ['round the hdmi hole', {}, /cut with square corners/], ['round the corners of the hdmi hole 1 mm', {}, /cut with square corners/], ['copy the hdmi hole', {}, NOT_COPIED], ['duplicate the hdmi opening 20 mm to the left', {}, NOT_COPIED], ['rotate the hdmi hole 90 degrees', {}, /it is not turned/], ['hide the hdmi hole', {}, /nothing to hide/], ['rename the hdmi hole to video', {}, /goes by its part/],
  ['move the lego hole left 2 mm', {}, /No part with an opening is called "lego"/], ['move the holes up 1 mm', {}, /Which hole\?/], ['delete the air holes', { vents: '' }], ['move the hdmi port in the wall left 2 mm', MOVED('MINI_HDMI', '-2 0 0')], ['delete the hdmi port in the case', SHUT('MINI_HDMI')], ['delete the hdmi port', {}, /opening or the part\?/],
]));
test('a port that is moved is the part on the board; the reply says so and how to move the hole alone', () => { for (const q of ['move the hdmi port left 2 mm', 'move the hdmi connector left 2 mm', 'move the hdmi left 2 mm']) run(SLEEVE, [[q, { 'moved MINI_HDMI': '0 0 -2' }, /Moving "MINI_HDMI" 2 mm left\. That is the part on the board, and its opening goes with it\. For the hole in the wall alone, say "move the mini hdmi opening 2 mm left"/]]); });
test('"closed" is as good as "close", in a design and on the case that is there', () => { run(SLEEVE, [
  ['a slim case, the usb ports closed', { level: 1, wall: 1.2, gap: 0.2, ...SHUT('USB_DATA', 'USB_POWER') }], ['the usb ports closed', SHUT('USB_DATA', 'USB_POWER')], ['make the usb ports closed', SHUT('USB_DATA', 'USB_POWER')], ['keep it as it is but with the hdmi opening closed', SHUT('MINI_HDMI')], ['close the usb ports', SHUT('USB_DATA', 'USB_POWER')],
]); });

const BLOCK = apply(emptyProject(), localPlan('sketch a 40 by 20 rectangle and extrude it 10 mm', emptyProject()).ops), PLATE = 'rect 40 x 20 on xy; add 10 Body', and = (...l) => ({ steps: [PLATE, ...l].join('; ') }), CUBE = [{ name: 'Body', bbox: { min: [-20, -10, 0], max: [20, 10, 10] } }];
test('a sketch goes on the face it is said to be on, and every word of a tool is used or asked about', () => run(BLOCK, [
  ['sketch a 8 mm circle on top and extrude it 5 mm', and('circle 8 on Body +z', 'add 5 Body')], ['sketch a 8 mm circle on the top face and extrude it 5 mm', and('circle 8 on Body +z', 'add 5 Body')], ['draw a 20 x 10 rectangle on the front and extrude it as a cut 2 mm', and('rect 20 x 10 on Body -y', 'cut -2 Body')], ['sketch a 8 mm circle on the left side and cut it 3 mm deep', and('circle 8 on Body -x', 'cut -3 Body')], ['sketch a 5 mm circle on the right side and cut it through', and('circle 5 on Body +x', 'cut through Body')],
  ['draw a 20 x 10 rectangle on the back and extrude it 2 mm', and('rect 10 x 20 on Body +y', 'add 2 Body')], ['sketch a 8 mm circle on the side and extrude it 5 mm', {}, /Which side/], ['sketch a 8 mm circle on the lid and extrude it 5 mm', {}, /no body called "lid"/], ['sketch a 8 mm circle above the block and extrude it 5 mm', {}, /"above"/], ['sketch a 8 mm circle on the xz plane and extrude it 5 mm', and('circle 8 on xz', 'add 5 Body')], ['sketch a 8 mm circle near the edge and extrude it 5 mm', {}, /"near" and "edge"/],
  ['sketch a 10 mm circle and extrude it 20 mm as a new body', and('circle 10 on xy', 'add 20 Body 2'), /as the new body Body 2/], ['sketch a 10 mm circle and extrude it 20 mm', and('circle 10 on xy', 'add 20 Body'), /through the origin.*say "on top"/], ['extrude it 5 mm as a separate part', and('add 5 Body 2')], ['revolve it as a new body', and('turn 360 round v Body 2')], ['mirror it as a new body', and('mirror x Body into Body 2')],
  ['extrude it 10 mm more', { steps: 'rect 40 x 20 on xy; add 20 Body' }, /now 20 mm \(was 10 mm\)/], ['extrude it 4 mm less', { steps: 'rect 40 x 20 on xy; add 6 Body' }], ['extrude it to 30 mm', { steps: 'rect 40 x 20 on xy; add 30 Body' }], ['extrude it 5 mm', {}, /10 mm already.*"extrude it to 5 mm", or "extrude it 5 mm more"/], ['extrude it 12 mm less', {}, /cannot be made 12 mm shorter/], ['extrude it down 5 mm', and('add -5 Body')], ['extrude it 6 mm symmetric', and('add 6 Body both ways')],
  ['array it 4 times in a circle', {}, /How big is the circle\?/], ['array it 4 times in a circle of 30 mm radius', and('polar 4 round z at -30 0 0 Body')], ['array it 6 times in a 60 mm circle', and('polar 6 round z at -30 0 0 Body')], ['array it 4 times around the z axis', and('polar 4 round z at 0 0 0 Body')], ['array it 4 times around z over 180 degrees', and('polar 4 round z at 0 0 0 over 180 Body')],
  ['array it 4 times 50 mm apart', and('linear 4 by 50 0 0 Body')], ['array it 3 times 50 mm apart along y', and('linear 3 by 0 50 0 Body')], ['array it 4 times to the left 50 mm apart', and('linear 4 by -50 0 0 Body')], ['array it in a 3 x 2 grid 50 mm apart', and('grid 3 x 2 by 50 0 0 and 0 50 0 Body')], ['array it 4 times diagonally', {}, /"diagonally"/], ['array it 500 times', {}, /2 to 200/],
  ['mirror it across the yz plane', and('mirror x Body')], ['mirror it to the left', {}, /"left"/], ['revolve it around z', {}, /can turn round x or y, not z/], ['revolve it 180 degrees around y', and('turn 180 round v Body')], ['round the inner edges 1 mm', {}, /"inner"/], ['round the front edges 1 mm', and('fillet 1 -y Body')], ['chamfer the upper edges 1 mm', and('chamfer 1 top Body')], ['hollow it 2 mm open front', and('hollow 2 open -y Body')], ['hollow it 2 mm outwards', {}, /"outwards"/],
]));
test('on a case, a sketch goes on the lid or the side that is said, and stays part of it', () => {
  run(SLEEVE, [['sketch a 10 mm circle on the lid and extrude it 3 mm', { steps: 'circle 10 on Cap +x; add 3 Cap' }, /on the back of Cap/], ['sketch a 10 mm circle on top and extrude it 3 mm', { steps: 'circle 10 on Shell +y; add 3 Shell' }], ['draw a 20 x 10 rectangle on the front and extrude it as a cut 2 mm', { steps: 'rect 10 x 20 on Shell -x; cut -2 Shell' }], ['sketch a 12 mm circle on the left side and extrude it through', { steps: 'circle 12 on Shell -z; cut through Shell' }, /the far wall too/],
    ['sketch a 10 mm circle and extrude it 3 mm', { steps: 'circle 10 on xy; add 3 Body' }, /inside the case\. For a face of the case, say "on the lid"/], ['sketch a 10 mm circle on the hinge and extrude it 3 mm', {}, /no body called "hinge": there is Shell, Cap/], ['mirror the case', { steps: 'mirror x Shell; mirror x Cap' }], ['hollow it', {}, /hollow already/]]);
  run(apply(starter, [{ op: 'design_enclosure', architecture: 'clamshell' }]), [['sketch a 10 mm circle on the lid and extrude it 3 mm', { steps: 'circle 10 on Cap +y; add 3 Cap' }], ['sketch a 10 mm circle on the bottom and extrude it 3 mm', { steps: 'circle 10 on Shell -y; add 3 Shell' }]]);
  run(BOX, [['sketch a 10 mm circle on the lid and extrude it 3 mm', { steps: 'circle 10 on Lid +z; add 3 Lid' }], ['sketch a 10 mm circle on the left side and cut it 2 mm deep', { steps: 'circle 10 on Base -x; cut -2 Base' }], ['sketch a 10 mm circle in the middle of the lid and extrude it 3 mm', { steps: 'circle 10 on Lid +z; add 3 Lid' }], ['sketch a 10 mm circle on the lid\'s top and extrude it 3 mm', { steps: 'circle 10 on Lid +z; add 3 Lid' }], ['sketch a 10 mm circle and extrude it 3 mm for the lid', {}, /"lid"/]]);
});
test('a sketch lies in the middle of its face, and copies clear each other', () => {
  const at = (q, P = BLOCK, bodies = CUBE) => localPlan(q, P, { bodies }).ops.map((o) => o.feature).filter(Boolean), off = [{ name: 'Body', bbox: { min: [10, 0, 0], max: [50, 20, 10] } }];
  assert.deepEqual(at('sketch a 8 mm circle on top', BLOCK, off).map((f) => [f.cx, f.cy]), [['30', '10']]); assert.deepEqual(at('sketch a 8 mm circle on the front', BLOCK, off).map((f) => [f.cx, f.cy]), [['30', '5']]); assert.deepEqual(at('array it 3 times')[0].step, ['45', '0', '0']); assert.deepEqual(at('array it 4 times in a circle', BLOCK, off)[0].center, ['0', '0', '0']);
});
test('vents and questions about screws and walls are answered about the thing that was asked', () => {
  const TAP = /tap that side and say "add vents here"/, THIN = /The walls are 1\.6 mm, so they cannot get 2 mm thinner.*"1\.2 mm walls".*"2 mm lower"/;
  run(SLEEVE, [['add vents on the left and right sides', {}, TAP], ['add vents on the left side', {}, TAP], ['put vents on the sides', {}, TAP], ['add vents to the back', {}, TAP], ['add vents', {}, /"more vents" or "wider vents"/], ['more vents', { vents: on(8, 16.5, 2.4) }], ['what size screws?', {}, /held by 2 M2 screws/], ['how many screws are there', {}, /2 M2 screws/], ['how long are the screws', {}, /not worked out/],
    ['make it 2 mm thinner', {}, THIN], ['walls 2 mm thinner', {}, THIN], ['make it 1 mm thinner', {}, /cannot get 1 mm thinner/], ['make it 0.2 mm thinner', { wall: 1.4 }], ['make the walls 0.3 mm thinner', { wall: 1.3 }], ['how big is the case', {}, /68\.8 mm long/]]);
  run(apply(starter, [{ op: 'design_enclosure', architecture: 'clamshell' }]), [['what size screws do i need?', {}, /4 M2 screws, 8 mm long/]]); run(apply(starter, [{ op: 'design_enclosure', architecture: 'snap' }]), [['what size screws?', {}, /no screws of its own/]]); run(BOX, [['what size screws?', {}, /2\.5 mm holes/], ['make it 2 mm thinner', {}, /cannot get 2 mm thinner/]]); run(starter, [['what size screws?', {}, /There is no case yet/]]);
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
  ['a case with walls no thicker than 2 mm', {}], ['a case with walls at least 2 mm', { wall: 2 }], ['a case no longer than 100 mm', {}, WITHIN], ['a case that fits in 100 x 60 x 30 mm', {}, WITHIN], ['design a 100x60x30 case for this board', { long: 100, wide: 60, high: 30 }], ['design a case for this board that is 90 mm long, 50 mm wide', { long: 90, wide: 50 }], ['design a case 5 mm longer than the board', { long: 70 }], ['case with at most 8 vents', {}], ['case with 5 vents', { vents: on(5, 16.5, 2.4) }],
  ['a snap-fit case at most 30 mm high', { how: 'snap' }], ['design a case with one and a half mm walls', { wall: 1.5 }], ['smaller but keep the vents', { level: 1 }], ['a 5 W charger', {}], ['remove the power', {}, /USB_POWER\?/], ['how big is the hdmi opening', {}, /no case yet/],
], FIRST));

test('the same words said of a thing that is pointed at', () => {
  const at = { body: { kind: 'body', name: 'Shell' }, hdmi: { kind: 'part', asset, i: starter.assets[asset].parts.findIndex((p) => /HDMI/.test(p.name)), name: 'MINI_HDMI' } };
  for (const [f, q, want, says] of [['body', 'walls no thicker than 2 mm', {}, WITHIN], ['body', 'clearance at most 1 mm', {}, WITHIN], ['body', 'one and a half mm walls', { wall: 1.5 }], ['hdmi', 'opening no wider than 14 mm', {}, WITHIN], ['hdmi', 'make the opening 14 mm wide', { MINI_HDMI: '14 x 3.8' }], ['hdmi', 'clearance at least 0.1 mm', {}, WITHIN]]) {
    const r = planFocus(q, at[f], SLEEVE, { bodies: [] }); assert.ok(r.handled, q); same(want, diff(state(SLEEVE), state(r.ops.length ? apply(SLEEVE, r.ops) : SLEEVE)), q); if (says) assert.match(r.say, says, q);
  }
  assert.equal(planFocus('smaller but keep the vents', at.body, SLEEVE, { bodies: [] }).handled, false, 'the whole request goes to the reader of the case');
});
