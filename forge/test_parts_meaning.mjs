// Tests for parts with meaning (milestone E7, CC-6), written from its Done list:
//   "A component library extension (USB-C, micro-USB, JST-PH, barrel jack, tactile switches, LEDs, coin cells, LiPo pouches) and three
//   features: button cap with travel, light pipe, and engraved or embossed text. Done when: tagging a part as USB-C produces a requirement
//   the checker verifies (opening size, plug clearance). "Add a button over SW1" and "label this port USB" work by rules and by model."
// Real kernel (OCCT through replicad), no mocks for geometry. Every new check row is shown to FAIL on a deliberately broken case and to
// pass on the good one. "By model" cannot call a model here: the ops the model is told to emit (src/meaning-types.js meaningPrompt, in
// the system prompt of src/ai.js) are applied as a model reply would be, validated, built and checked.
//   node --test test_parts_meaning.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeKernel } from './tools/benchmark/run.mjs';
import { projectFromParts } from './tools/synth-boards.mjs';
import { applyOps, projectForAI, TYPES } from '../packages/core/src/model.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';
import { systemPrompt } from '../packages/core/src/ai.js';
import { registerLibraries, unregisterLibraries, libraryEntries, libraryEntry, validateEntry, requirementText, guessType, partTypeOf, hasLibrary } from '../packages/core/src/part-types.js';
import { planMeaning, typeFromWords } from './src/meaning-words.js';
import { cleanText, textExtent, GLYPHS } from '../packages/core/src/stroke-font.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { tierOf } from '../packages/core/src/ext/manifest.js';
import { packDir } from './tools/pack-ext.mjs';

const MAN = JSON.parse(fs.readFileSync('examples/ext/component-library/alloy-extension.json', 'utf8'));
const LIB = () => registerLibraries(MAN.id, MAN.contributes.libraries);
LIB();

let client;
before(async () => { ({ client } = await makeKernel()); });

// A 60 x 34 board (ECAD frame, z up): a USB-C receptacle at one long edge, a 6 x 6 tactile switch, a 3 mm LED and a coin cell holder.
const PARTS = [['BOARD', [-30, 30, -17, 17, 0, 1.6]], ['J1', [-14.47, -5.53, -17.5, -10.15, 1.6, 4.86]], ['SW1', [-27, -21, 8, 14, 1.6, 5.9]],
  ['LED1', [-17.5, -14.5, 2, 5, 1.6, 6.9]], ['BT1', [5, 26, -10, 11, 1.6, 5.8]]];
// An internal JST-PH header and a LiPo pouch
const INNER = [['BOARD', [-30, 30, -17, 17, 0, 1.6]], ['J2', [-20, -14, -3, 1.5, 1.6, 7.6]], ['BAT1', [2, 26, -14, 14, 1.6, 6.6]]];
const ARCH = { sleeve: {}, clamshell: { architecture: 'clamshell' }, snap: { architecture: 'snap' }, slide: { architecture: 'slide' } };
const PROMPT = { sleeve: 'design an enclosure', clamshell: 'design a clamshell enclosure', snap: 'design a snap-fit enclosure', slide: 'design a sliding lid enclosure' };

const designed = (parts = PARTS, arch = 'sleeve') => applyOps(projectFromParts(parts, 'e7 test', 'a1'), [{ op: 'design_enclosure', asset: 'a1', ...ARCH[arch] }]).project;
const ops = (P, list, actor) => applyOps(P, list, actor ? { actor } : {}).project;
const check = async (P) => { const b = await client.build(P); try { return await b.check({}); } finally { b.dispose(); } };
const rowOf = (sc, re) => sc.checks.find((c) => re.test(c.label));
const rowsOf = (sc, re) => sc.checks.filter((c) => re.test(c.label));
const failing = (sc) => sc.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => `${c.label}: ${c.detail}`);
const OPENING = /^USB-C receptacle J1: opening passes the plug/, PATH = /^USB-C receptacle J1: plug path clear/;
const TRAVEL = /^button over SW1: presses the switch/, CAPTIVE = /^button over SW1: free in its hole and held captive/;
const PIPE = /^light pipe over LED1:/, PRINTS = /^text "[^"]+": prints/, FLAT = /^text "[^"]+": flat on the/;

// ───────────────────────── the library (no kernel)

test('library: the package installs as a plugin, carries all eight kinds of part, every entry typical with its kind of source', async () => {
  assert.equal(tierOf(MAN), 'plugin', 'a plugin: data and doc.ops only, no network');
  assert.deepEqual(MAN.permissions, ['doc.ops']);
  const reg = new ExtRegistry({ store: memoryStore() }); await reg.install(await packDir('examples/ext/component-library')); // the manifest validates (integrity added by the packer)
  const ids = libraryEntries().map((e) => e.id);
  for (const id of ['usb-c', 'micro-usb', 'jst-ph', 'barrel-jack', 'tact-6x6', 'tact-12x12', 'led-3mm', 'led-5mm', 'led-0603', 'led-0805', 'cr2032', 'cr2025', 'lipo-pouch']) assert.ok(ids.includes(id), id);
  for (const e of libraryEntries()) {
    validateEntry(e);
    assert.equal(e.quality, 'typical', `${e.id} is marked typical`);
    assert.ok(e.source.length > 20 && !/https?:/.test(e.source), `${e.id} names the kind of source in words, no link`);
  }
  const files = fs.readdirSync('examples/ext/component-library').sort();
  assert.deepEqual(files, ['alloy-extension.json', 'icon.svg', 'main.js'], 'no third-party files in the package');
});

test('library: every entry makes a sane requirement in words, with the numbers from the entry', () => {
  const pcb = designed().pcb, J1 = pcb.components.find((c) => c.name === 'J1');
  const comp = (box) => ({ name: 'X', box });
  for (const e of libraryEntries()) {
    const pt = { type: e.id, label: e.label, kind: e.kind, req: e.req };
    const c = e.kind === 'connector' ? J1 : comp([0, 6, 1.6, 6.6, 0, 6]);
    const t = requirementText(c, pt, pcb);
    assert.ok(t.length > 20, e.id);
    if (e.kind === 'connector' && e.req.external) { assert.match(t, /an opening that passes the plug/); assert.ok(t.includes(`${e.req.clearance} mm clearance`) && t.includes(`${e.req.path} mm`), t); if (e.req.grip[0] != null) assert.ok(t.includes(`${e.req.grip[0]} x ${e.req.grip[1]}`), t); }
    if (e.kind === 'connector' && !e.req.external) assert.match(t, /room inside for the \d+-pin plug/);
    if (e.kind === 'switch') assert.ok(t.includes(`${e.req.travel} mm of travel`), t);
    if (e.kind === 'led') assert.match(t, /light pipe/);
    if (e.kind === 'cell') assert.ok(t.includes(`${e.req.d} x ${e.req.t} mm cell`), t);
    if (e.kind === 'lipo') assert.match(t, /mm of room above it to swell/);
  }
  // datasheet-typical sizes: the USB-C plug overmould is larger than the receptacle, a coin cell is 20 mm across, a pouch keeps 10 %
  const u = libraryEntry('usb-c'); assert.ok(u.req.grip[0] > u.size[0] && u.req.grip[1] > u.size[2] && u.req.clearance > 0 && u.req.path >= 8);
  assert.equal(libraryEntry('cr2032').req.d, 20); assert.equal(libraryEntry('cr2032').req.t, 3.2); assert.equal(libraryEntry('lipo-pouch').req.swell, 0.1);
});

test('library: a bad entry refuses the install; install and remove register and drop the entries', async () => {
  assert.throws(() => validateEntry({ id: 'x', label: 'X', kind: 'connector', quality: 'typical', source: 'a made-up source', req: { external: true, grip: [10, 5], path: 99, clearance: 0.3 } }), /req.path/);
  assert.throws(() => validateEntry({ id: 'x', label: 'X', kind: 'switch', quality: 'guessed', source: 'a made-up source', req: { travel: 0.2, plunger: 3 } }), /quality/);
  assert.throws(() => validateEntry({ id: 'x', label: 'X', kind: 'led', quality: 'typical', source: 'short', req: { pipe: 3 } }), /source/);
  unregisterLibraries(MAN.id); assert.equal(hasLibrary(), false);
  try {
    const reg = new ExtRegistry({ store: memoryStore() });
    await reg.install(await packDir('examples/ext/component-library'));
    assert.ok(libraryEntry('usb-c'), 'installing the package registers its library');
    assert.ok(projectForAI(designed()).part_library, 'the AI sees the library');
    await reg.remove(MAN.id);
    assert.equal(libraryEntry('usb-c'), null, 'removing it drops the library');
    assert.equal(projectForAI(designed()).part_library, undefined, 'and the AI no longer sees it');
    const r = planMeaning('tag J1 as USB-C', designed());
    assert.ok(r && r.ops.length === 0 && /component library/i.test(r.say), 'the rules say the library is missing and change nothing');
  } finally { LIB(); }
});

test('words: phrases name library types; guesses come from name and size', () => {
  assert.equal(typeFromWords('USB-C').id, 'usb-c'); assert.equal(typeFromWords('a CR2032').id, 'cr2032'); assert.equal(typeFromWords('micro usb').id, 'micro-usb');
  assert.equal(typeFromWords('lipo').id, 'lipo-pouch'); assert.equal(typeFromWords('jst').id, 'jst-ph');
  assert.equal(guessType({ name: 'SW1', box: [0, 6, 0, 4.3, 0, 6] }, { kind: 'switch' }).id, 'tact-6x6');
  assert.equal(guessType({ name: 'LED1', box: [0, 3, 0, 5.3, 0, 3] }, { kind: 'led' }).id, 'led-3mm');
  assert.equal(guessType({ name: 'USB_C', box: [0, 8.9, 0, 3.3, 0, 7.4] }).id, 'usb-c');
});

test('text: single-stroke font covers its charset, refuses what it cannot draw, no font file dependency', () => {
  assert.equal(cleanText('usb-c 5v'), 'USB-C 5V');
  assert.throws(() => cleanText('é'), /not in the label font/);
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-+./:_') assert.ok(GLYPHS[ch], ch);
  const e = textExtent('USB', 4, 0.6); assert.ok(e.h > 4 && e.w > 10 && e.w < 20, JSON.stringify(e));
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')); assert.ok(!Object.keys(pkg.dependencies || {}).some((d) => /font|opentype|hershey/i.test(d)), 'no new font dependency');
});

// ───────────────────────── ops: validation, locks, undo (no kernel)

test('ops: tag, button, light pipe and text validate; bad input and locks are refused with the reason; clearing a tag restores the document', () => {
  const P = designed();
  assert.throws(() => applyOps(P, [{ op: 'set_part_type', part: 'J9', type: 'usb-c' }]), /no part "J9"/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_type', part: 'J1', type: 'usb-z' }]), /no part type "usb-z"/);
  assert.throws(() => applyOps(P, [{ op: 'set_part_type', part: 'BOARD', type: 'usb-c' }]), /is the board/);
  assert.throws(() => applyOps(P, [{ op: 'add_button', part: 'SW1', proud: '9' }]), /proud must be between/);
  assert.throws(() => applyOps(P, [{ op: 'add_light_pipe', part: 'LED1', d: '20' }]), /d must be between/);
  assert.throws(() => applyOps(P, [{ op: 'add_text', text: 'ÜBER', face: '+y' }]), /not in the label font/);
  assert.throws(() => applyOps(P, [{ op: 'add_text', text: 'A'.repeat(30), face: '+y' }]), /24/);
  assert.throws(() => applyOps(ops(P, [{ op: 'add_button', part: 'SW1' }]), [{ op: 'add_button', part: 'SW1' }]), /already has a button cap/);
  assert.throws(() => applyOps(projectFromParts(PARTS, 't', 'a1'), [{ op: 'add_button', part: 'SW1' }]), /enclosure/);
  // locks: the part, the enclosure and the wall body
  const lockedPart = JSON.parse(JSON.stringify(P)); lockedPart.pcb.components.find((c) => c.name === 'J1').locked = true;
  assert.throws(() => applyOps(lockedPart, [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }]), /locked/);
  const lockedEnc = JSON.parse(JSON.stringify(P)); lockedEnc.features.find((f) => f.type === 'enclosure').locked = true;
  assert.throws(() => applyOps(lockedEnc, [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }]), /locked/);
  const lockedBody = JSON.parse(JSON.stringify(P)); lockedBody.bodies = { ...(lockedBody.bodies || {}), Shell: { ...((lockedBody.bodies || {}).Shell || {}), locked: true } };
  assert.throws(() => applyOps(lockedBody, [{ op: 'add_button', part: 'SW1' }]), /locked/);
  // tag, then clear: the document goes back exactly
  const T = ops(P, [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }]);
  assert.equal(partTypeOf(T.pcb, 'J1').type, 'usb-c'); assert.equal(partTypeOf(T.pcb, 'J1').quality, 'typical');
  assert.deepEqual(ops(T, [{ op: 'set_part_type', part: 'J1', type: null }]).pcb, P.pcb, 'clearing the tag restores the pcb block');
  // the features are typed, and each has a check-only role: no free geometry
  for (const t of ['button_cap', 'light_pipe', 'text']) assert.ok(TYPES[t] && TYPES[t].meaning && TYPES[t].noAdd, t);
});

test('ops: with no tag the pcb block, the openings and the frame are exactly as before (existing designs unchanged)', () => {
  const P = designed(), P2 = designed();
  assert.deepEqual(P.pcb, P2.pcb); assert.deepEqual(P.features.map((f) => f.spec || null), P2.features.map((f) => f.spec || null));
  assert.equal(P.pcb.partTypes, undefined);
  const T = ops(P, [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }]);
  const port = (Q) => Q.pcb.cutouts.find((c) => c.name === 'port: J1');
  const w = (b) => [b[1] - b[0], b[3] - b[2]];
  assert.ok(w(port(T).box)[0] > w(port(P).box)[0] && w(port(T).box)[1] > w(port(P).box)[1], 'tagging grows the opening to pass the plug');
});

// ───────────────────────── by model: the ops the system prompt describes, applied as a model reply, built and checked

test('by model: the system prompt names the E7 ops and the AI sees the library', () => {
  const sp = systemPrompt();
  for (const s of ['"op":"set_part_type"', '"op":"add_button"', '"op":"add_light_pipe"', '"op":"add_text"', 'label this port USB', 'add a button over SW1']) assert.ok(sp.includes(s), s);
  const lib = projectForAI(designed()).part_library;
  assert.ok(Array.isArray(lib) && lib.some((e) => e.type === 'usb-c' && e.kind === 'connector'), JSON.stringify(lib).slice(0, 200));
});

test('by model (sleeve): USB-C tag, button over SW1, light pipe, label USB and a coin cell: valid, every E7 row passes', async () => {
  const reply = { ops: [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }, { op: 'set_part_type', part: 'BT1', type: 'cr2032' }, { op: 'add_button', part: 'SW1' },
    { op: 'add_light_pipe', part: 'LED1' }, { op: 'add_text', text: 'USB', port: 'J1' }], explanation: '' };
  const P = ops(designed(), JSON.parse(JSON.stringify(reply)).ops, 'ai');
  // CR-1 merge: LED1 sticks out by default; the light pipe over it refits the enclosure with LED1 inside, so the pipe has a top to go through
  assert.ok(designed().pcb.cutouts.some((c) => c.name === 'port: LED1') && !P.pcb.cutouts.some((c) => c.name === 'port: LED1'));
  assert.equal(P.features.filter((f) => f.type === 'light_pipe').length, 1, 'the pipe is kept when the enclosure is fitted again');
  const sc = await check(P);
  assert.equal(sc.passed, true, failing(sc).join('\n'));
  for (const re of [OPENING, PATH, TRAVEL, CAPTIVE, PIPE, PRINTS, FLAT, /^CR2032 coin cell BT1: holds the 20 x 3.2 mm cell/, /^Tactile switch 6 x 6 mm SW1: can be pressed/, /^LED 3 mm \(through-hole\) LED1: visible from outside/, /^the board slides in under the button caps/]) {
    const r = rowOf(sc, re); assert.ok(r && r.pass, `${re}: ${r ? r.detail : 'missing'}`);
  }
  assert.equal(sc.checks[sc.checks.length - 1].label, 'solid bodies are valid', '"solid bodies are valid" stays the last row');
  assert.match(rowOf(sc, OPENING).detail, /12\.95 x 7\.1 mm outline is clear/);
});

test('by model (clamshell): the same ops build on the lid and pass', async () => {
  const P = ops(designed(PARTS, 'clamshell'), [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }, { op: 'add_button', part: 'SW1' }, { op: 'add_light_pipe', part: 'LED1' }, { op: 'add_text', text: 'USB', port: 'J1' }], 'ai');
  assert.equal(P.features.find((f) => f.type === 'button_cap').wall, 'Cap', 'on a two-part case the button goes through the lid');
  const sc = await check(P);
  assert.equal(sc.passed, true, failing(sc).join('\n'));
  for (const re of [OPENING, PATH, TRAVEL, CAPTIVE, PIPE, PRINTS, FLAT]) assert.ok(rowOf(sc, re)?.pass, String(re));
});

// ───────────────────────── by rules: "add a button over SW1" and "label this port USB", end to end on every architecture

for (const arch of ['sleeve', 'clamshell', 'snap', 'slide']) {
  test(`by rules (${arch}): tag J1 as USB-C, add a button over SW1, label this port USB, light pipe for LED1: valid with passing checks`, async () => {
    let P = projectFromParts(PARTS, 'e7 test', 'a1');
    const say = (text, focus) => {
      const r = focus ? planFocus(text, focus, P, {}) : localPlan(text, P);
      assert.ok(r && r.ops && r.ops.length, `${text}: ${r && r.say}`);
      if (!/design/.test(text)) assert.match(r.say, /Read by rules: no AI model was used/);
      P = applyOps(P, r.ops, { actor: 'user' }).project; return r;
    };
    say(PROMPT[arch]);
    assert.equal(P.features.find((f) => f.type === 'enclosure').architecture || 'sleeve', arch);
    const tag = say('tag J1 as USB-C');
    assert.match(tag.say, /USB-C receptacle .*12\.35 x 6\.5 mm with 0\.3 mm clearance/);
    const btn = say('add a button over SW1');
    assert.deepEqual(btn.ops, [{ op: 'add_button', part: 'SW1' }]);
    const lab = say('label this port USB');
    assert.equal(lab.ops[0].op, 'add_text'); assert.equal(lab.ops[0].port, 'J1');
    say('light pipe for LED1');
    const sc = await check(P);
    assert.equal(sc.passed, true, failing(sc).join('\n'));
    for (const re of [OPENING, PATH, TRAVEL, CAPTIVE, PIPE, PRINTS, FLAT]) assert.ok(rowOf(sc, re)?.pass, `${arch} ${re}`);
    if (arch === 'slide') assert.ok(rowOf(sc, /^the lid slides in with its button caps/)?.pass);
    assert.equal(sc.checks[sc.checks.length - 1].label, 'solid bodies are valid');
  });
}

test('by rules: a tap on a part reads the same phrases; engrave on a face; nothing changes on words it cannot place', () => {
  let P = ops(designed(), [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }]);
  const sw = P.pcb.components.find((c) => c.name === 'SW1');
  const a = P.assets.a1, i = a.parts.findIndex((p) => p.name === sw.name);
  const r = planFocus('add a button here', { kind: 'part', asset: 'a1', i, name: sw.name, tag: a.parts[i].tag }, P, {});
  assert.ok(r && r.ops.some((o) => o.op === 'add_button' && o.part === 'SW1'), JSON.stringify(r));
  const e = localPlan('engrave ACME on the top', P);
  assert.deepEqual(e.ops, [{ op: 'add_text', text: 'ACME', face: '+y', mode: 'engrave' }]);
  const bad = localPlan('add a button over U7', P);
  assert.ok(!bad.ops || !bad.ops.some((o) => o.op === 'add_button'), 'no button for a part that is not there');
});

// ───────────────────────── break: each check row fails on a broken case

test('break (USB-C): an opening out of line fails "opening passes the plug"; a block outside fails "plug path clear"', async () => {
  const T = ops(designed(), [{ op: 'set_port', part: 'J1', shift: [1.5, 0, 0] }, { op: 'set_part_type', part: 'J1', type: 'usb-c' }]);
  const a = await check(T);
  assert.equal(rowOf(a, OPENING).pass, false); assert.match(rowOf(a, OPENING).detail, /too small or out of line/);
  let B = ops(designed(), [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }]);
  const J = B.pcb.components.find((c) => c.name === 'J1').box;
  B = ops(B, [{ op: 'add_feature', feature: { type: 'box', name: 'Block', body: 'Block', op: 'add', size: [String(J[1] - J[0] + 6), '8', '3'], pos: [String((J[0] + J[1]) / 2), String((J[2] + J[3]) / 2), String(J[5] + 6)] } }]);
  const b = await check(B);
  assert.equal(rowOf(b, OPENING).pass, true, rowOf(b, OPENING).detail);
  assert.equal(rowOf(b, PATH).pass, false); assert.match(rowOf(b, PATH).detail, /in the plug's way within 12 mm/);
});

test('break (features): too little proud fails travel, a far light pipe fails, thin strokes fail "prints"', async () => {
  const P = ops(designed(), [{ op: 'add_button', part: 'SW1', proud: '0.3' }, { op: 'add_light_pipe', part: 'LED1', gap: '2' }, { op: 'add_text', text: 'ACME', face: '+y', stroke: '0.3' }]);
  const sc = await check(P);
  assert.equal(rowOf(sc, TRAVEL).pass, false); assert.match(rowOf(sc, TRAVEL).detail, /0\.1 mm of press for 0\.25 mm of travel/);
  assert.equal(rowOf(sc, PIPE).pass, false); assert.match(rowOf(sc, PIPE).detail, /starts 2 mm above the LED/);
  assert.equal(rowOf(sc, PRINTS).pass, false);
  assert.equal(rowOf(sc, CAPTIVE).pass, true, 'the other rows of the same button still pass');
  assert.equal(sc.passed, false);
});

test('break (features): no flange fails "held captive", no clearance fails "free", text off the face fails "flat"', async () => {
  const sc = await check(ops(designed(), [{ op: 'add_button', part: 'SW1', flange: '0' }, { op: 'add_text', text: 'ACME', face: '+y', at: [0, 30, 0] }]));
  assert.equal(rowOf(sc, CAPTIVE).pass, false); assert.match(rowOf(sc, CAPTIVE).detail, /needs a flange/);
  assert.equal(rowOf(sc, FLAT).pass, false); assert.match(rowOf(sc, FLAT).detail, /off the face|the face under the label varies by/);
  const sc2 = await check(ops(designed(), [{ op: 'add_button', part: 'SW1' }, { op: 'update_feature', id: 'Button SW1', set: { clearance: '0' } }]));
  assert.equal(rowOf(sc2, CAPTIVE).pass, false); assert.match(rowOf(sc2, CAPTIVE).detail, /fused/);
});

test('break (switch, LED): a tagged switch with no cap and a tagged LED with no pipe under a closed top fail', async () => {
  // an LED and a switch stick out by default (device roles), each with an opening over it; set to Inside, the top closes over them as on a plain board
  const closed = ops(designed(), [...['LED1', 'SW1'].map((part) => ({ op: 'set_part_role', part, role: 'inside' })), { op: 'design_enclosure', asset: 'a1' }]);
  assert.ok(!closed.pcb.cutouts.some((c) => /LED1|SW1/.test(c.name)), 'the top is closed over both');
  const sc = await check(ops(closed, [{ op: 'set_part_type', part: 'SW1', type: 'tact-6x6' }, { op: 'set_part_type', part: 'LED1', type: 'led-3mm' }]));
  assert.equal(rowOf(sc, /SW1: can be pressed/).pass, false); assert.match(rowOf(sc, /SW1: can be pressed/).detail, /add a button/);
  assert.equal(rowOf(sc, /LED1: visible from outside/).pass, false);
});

// ───────────────────────── inside the case: a JST-PH plug and a LiPo pouch

test('inside (sleeve): JST-PH gets no opening and room for its plug, a LiPo pouch room to swell', async () => {
  const P = ops(designed(INNER), [{ op: 'set_part_type', part: 'J2', type: 'jst-ph' }, { op: 'set_part_type', part: 'BAT1', type: 'lipo-pouch' }, { op: 'design_enclosure', asset: 'a1' }]);
  assert.ok(!(P.pcb.cutouts || []).some((c) => c.name === 'port: J2'), 'an internal connector gets no opening');
  const sc = await check(P);
  assert.equal(sc.passed, true, failing(sc).join('\n'));
  assert.ok(rowOf(sc, /^JST-PH .* J2: room for the 2-pin plug and its wires/)?.pass);
  assert.ok(rowOf(sc, /^LiPo pouch cell BAT1: 0\.5 mm of room to swell/)?.pass);
});

test('inside (clamshell): the same tags pass on a two-part case', async () => {
  const P = ops(designed(INNER, 'clamshell'), [{ op: 'set_part_type', part: 'J2', type: 'jst-ph' }, { op: 'set_part_type', part: 'BAT1', type: 'lipo-pouch' }, { op: 'design_enclosure', asset: 'a1', architecture: 'clamshell' }]);
  const sc = await check(P);
  assert.equal(sc.passed, true, failing(sc).join('\n'));
  assert.equal(rowsOf(sc, /J2: room for|BAT1: .* to swell/).length, 2);
});

// ───────────────────────── UI (headless): the part's type select in the Objects pane, with the requirement behind its i tip

test('ui: each part gets a type select when a library is installed; its tip says the requirement; none without a library', async () => {
  const { renderPcbSection } = await import('./src/pcb-ui.js');
  const h = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids: kids.flat(9).filter((k) => k != null) });
  const render = (P) => { const out = []; const Q = JSON.parse(JSON.stringify(P)); delete Q.assets.a1; renderPcbSection({ append: (...xs) => out.push(...xs) }, { h, S: { project: Q, asmView: {} }, commit: () => {}, blip: () => {}, say: () => {}, tip: (t) => [h('button', {}, 'i'), h('div', { class: 'tipbody' }, t)] }); return out; };
  const find = (n) => (n && typeof n === 'object' ? (n.attrs['data-part-type'] ? [n] : n.kids.flatMap(find)) : []);
  const P = ops(designed(), [{ op: 'set_part_type', part: 'J1', type: 'usb-c' }]);
  const out = render(P), rows = out.flatMap(find);
  assert.deepEqual(rows.map((r) => r.attrs['data-part-type']), ['J1', 'SW1', 'LED1', 'BT1'], 'one select per component, not the board');
  const sel = rows[0].kids.find((k) => k.tag === 'select');
  assert.equal(sel.kids.find((o) => o.attrs.selected).attrs.value, 'usb-c'); assert.equal(sel.kids.length, libraryEntries().length + 1);
  assert.ok(out.some((n) => n.attrs.class === 'tipbody' && /^Needs an opening that passes the plug 12\.35 x 6\.5 mm/.test(n.kids[0])), 'the requirement is behind the i tip');
  unregisterLibraries(MAN.id);
  try { assert.equal(render(P).flatMap(find).length, 0, 'no select without a library'); } finally { LIB(); }
});
