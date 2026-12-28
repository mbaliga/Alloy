/* Replies are in words for a person: no names of the program's own steps, no codes of part types or templates, no words written for the assistant. Headless. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { applyOps, wizardProject, emptyProject, TYPES } from '../packages/core/src/model.js';
import { registerLibraries, libraryEntries } from '../packages/core/src/part-types.js';
import { systemPrompt } from '../packages/core/src/ai.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { planFocus } from './src/local-focus.js';
import { plainReply, STEP_WORDS } from './src/plain-reply.js';

const HERE = path.dirname(new URL(import.meta.url).pathname), CORE = path.join(HERE, '../packages/core/src'), KERNEL = path.join(HERE, '../packages/kernel/src');
const MAN = JSON.parse(fs.readFileSync(path.join(HERE, 'examples/ext/component-library/alloy-extension.json'), 'utf8')); registerLibraries(MAN.id, MAN.contributes.libraries);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
const files = [...walk(CORE), ...walk(KERNEL), ...walk(path.join(HERE, 'src'))].map((f) => ({ f: path.relative(HERE, f), s: fs.readFileSync(f, 'utf8') }));
const steps = new Set(files.flatMap(({ s }) => [...s.matchAll(/\bop(?:: | === )'([a-z]+(?:_[a-z]+)+)'/g)].map((m) => m[1])));
const CODES = libraryEntries().map((e) => e.id).filter((id) => /-/.test(id) && !libraryEntries().some((e) => e.label.toLowerCase().includes(id)));
const op = (P, ...ops) => applyOps(P, ops, { actor: 'user' }).project;
const board = starterProject(), cased = op(board, { op: 'design_enclosure' }), box = wizardProject();
const lockedCase = structuredClone(cased); lockedCase.features.find((f) => f.type === 'enclosure').locked = true;
/** The first word of a reply that is a name or code of the program's own, or null. The names in the design are the person's. */
const inside = (say, P) => {
  const own = JSON.stringify([P.features.map((f) => f.name), P.params.map((p) => p.name), (P.pcb && P.pcb.components || []).map((c) => c.name), Object.values(P.assets || {}).flatMap((a) => [a.name, ...(a.parts || []).map((p) => p.name)])]).toLowerCase();
  const t = say.replace(/"[^"]*"/g, (q) => (own.includes(q.slice(1, -1).toLowerCase()) ? '' : q));
  return (/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/.exec(t) || /\b[Tt]ell the user\b|\bby the user\b/.exec(t) || CODES.map((c) => new RegExp(`\\b${c}\\b`).exec(t)).find(Boolean) || [null])[0];
};

const SAID = ['add a button above the run pads', 'add a light pipe over the soc', 'the run pads are a tactile switch', 'the run pads are an led', 'tag the soc as a widget', 'usb power is a usb-c', 'engrave ACME on the lid', 'label the top HELLO', 'label the usb power PWR',
  'engrave a very long line of words that never fits on the lid', 'make a snap fit case', 'clamshell with vents', 'walls 0.2 mm', '3 mm walls', 'make it 5 mm taller', 'make it 20 mm long', 'add wall mount ears', 'mount it on a din rail', 'workshop style', 'remove the vents', 'remove the lid',
  'remove the button', 'round the edges 2 mm', 'round the edges 40 mm', 'make the usb opening bigger', 'close the usb opening', 'more room round the soc', 'keep the clamp from the original', 'keep the lid', 'add a hole on the front', 'add a boss', 'add a 5 mm hole in the middle of the lid',
  'move the lid up 10 mm', 'rename Base to Bottom', 'hollow the lid', 'split the box in two', 'make it red', 'use petg', 'run the heat analysis', 'will it survive a 1 m drop', 'airflow with a fan', 'is it strong enough', 'lock the case', 'make a vase', 'design a tower', 'undo', 'what can you do'];

test('no reply names a step of the program, a part type code or a template code', () => {
  let n = 0;
  for (const [name, P] of [['empty', emptyProject()], ['box', box], ['board', board], ['case', cased], ['locked case', lockedCase]]) for (const t of SAID) {
    const r = localPlan(t, P, { bodies: [] }); n++;
    assert.equal(inside(r.say, P), null, `${name}: "${t}" -> ${r.say}`);
  }
  const f = cased.features.find((x) => x.type === 'enclosure');
  for (const P of [cased, lockedCase]) for (const t of SAID) { const r = planFocus(t, { kind: 'feature', id: f.id, name: f.name }, P, { bodies: [] }); if (r && r.say) { n++; assert.equal(inside(r.say, P), null, `on the case: "${t}" -> ${r.say}`); } }
  assert.ok(n > 230, `${n} replies`);
});

test('a part with no type: the reply says what to say and where to tap, and that works', () => {
  const no = localPlan('add a button above the run pads', cased, { bodies: [] }); assert.deepEqual(no.ops, []);
  assert.match(no.say, /under the part in Layers/); assert.match(no.say, /Tactile switch 6 x 6 mm, Tactile switch 12 x 12 mm/);
  const say = /say "([^"]+)"/.exec(no.say)[1], tagged = localPlan(say, cased, { bodies: [] });
  assert.deepEqual(tagged.ops.map((o) => [o.op, o.type]), [['set_part_type', 'tact-6x6']], say);
  assert.deepEqual(localPlan('the run pads are a tactile switch', cased, { bodies: [] }).ops, []); assert.match(localPlan('the run pads are a tactile switch', cased, { bodies: [] }).say, /6 x 6 mm and Tactile switch 12 x 12 mm\. Say which, like "/);
  assert.equal(localPlan('the run pads are a 12x12 tactile switch', cased, { bodies: [] }).ops[0].type, 'tact-12x12');
  assert.deepEqual(localPlan('add a button above the run pads', op(cased, ...tagged.ops), { bodies: [] }).ops.map((o) => o.op), ['add_button']);
  assert.ok(!localPlan('the usb power is not a usb-c', cased, { bodies: [] }).ops.length);
  assert.match(localPlan('engrave ACME on the lid', box, { bodies: [] }).say, /import a board and design one round it first/);
});

test('messages from the design model turn into plain words on the way to the screen', () => {
  for (const s of steps) assert.ok(STEP_WORDS[s], `no plain words for ${s}`);
  assert.equal(plainReply('✕ part "SOC" is locked by the user — cannot move it. Tell the user it needs unlocking.'), '✕ part "SOC" is locked: unlock it first.');
  assert.equal(plainReply('"Lid" is locked by the user (body Lid lock) — cannot change it. Tell the user it needs unlocking.'), '"Lid" is locked: unlock it first.');
  assert.equal(plainReply('keep_from: box needs x0<x1, y0<y1, z0<z1'), 'box needs x0<x1, y0<y1, z0<z1');
  assert.equal(plainReply('design one first (design_enclosure).'), 'design one first.');
  assert.equal(plainReply('set_joint needs an id'), 'Setting the joint needs an id');
  assert.equal(plainReply('Renamed the part "add_button".'), 'Renamed the part "add_button".', 'a name the person gave stays');
  for (const f of ['main.js']) { const s = fs.readFileSync(path.join(HERE, 'src', f), 'utf8'); assert.match(s, /function say\([^\n]*plainReply\(text\)/); assert.match(s, /function addNote\([^\n]*plainReply\(text\)/); }
});

test('what a person reads about a step, and what a check says, names no step of the program', () => {
  for (const [t, T] of Object.entries(TYPES)) for (const x of [T.desc, ...(T.fields || []).map((f) => f.tip)]) for (const s of steps) assert.ok(!String(x || '').includes(s), `${t}: ${x}`);
  const p = systemPrompt(); for (const s of ['Add it with add_button.', 'Add it with the keep_from op.', 'Change it with design_enclosure']) assert.ok(p.includes(s), `the assistant is still told: ${s}`);
  // an aside like "(design_enclosure)" in a message or a check row
  for (const { f, s } of files) if (!/core\/src\/ext\/|\/(ai|organic-ai|meaning-types|templates)\.js$|tools\/|plain-reply/.test(f)) for (const m of s.matchAll(/(['`])((?:\\.|(?!\1)[^\n\\])*)\1/g)) for (const a of m[2].matchAll(/\(([a-z]+(?:_[a-z]+)+)\b[^()]*\)/g)) if (/\s/.test(m[2])) assert.ok(!steps.has(a[1]), `${f}: ${m[2].slice(0, 160)}`);
});
