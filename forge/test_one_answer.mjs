// What the reply row shows, and what a key press does: the reason for a refusal stands in the row, a good result is no problem because of a word in its notes, one Escape does one
// thing, Delete stays on the page of the model, a press on a row works from the keyboard, and the words on a button are the words that name it.
//   node --test test_one_answer.mjs
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { splitReply } from './src/reply-card.js'; import { outcomeOf } from './src/ask.js'; import { pressKeys, inQuotes } from './src/row-keys.js'; import { isOpen, keepOpen } from './src/fold.js'; import { cutRange } from './src/section-link.js';
import { uploadKind, START_COPY } from './src/start-card.js'; import { describePersist } from '../packages/pwa/src/offline-words.js'; import { importFile, parseOBJ } from '../packages/core/src/io.js';
const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8'), RULES = ' (Read by rules: no AI model was used.)';

test('a refusal leads with its reason, not with "Nothing changed."', () => {
  for (const [t, re] of [[`Nothing changed. A hole goes where you point: tap the face, then say "add a 5 mm hole here".${RULES}`, /^A hole goes where you point/], [`Nothing changed. "make the lid thicker" was not done. Say "3 mm walls" for both.${RULES}`, /was not done\. Say "3 mm walls"/]]) { const r = splitReply(t, 260, 'refused'); assert.match(r.summary, re); assert.doesNotMatch(r.summary, /^Nothing changed/); assert.equal(r.refused, true); }
});
test('what was left out of a request that was done stands under it', () => {
  const r = splitReply(`Done: Base and Lid red. Not done: A hole goes where you point: tap the face, then say "add a 10 mm hole here".${RULES}`, 260, 'done'); assert.equal(r.summary, 'Done: Base and Lid red.'); assert.match(r.unused, /^Not done: A hole goes where you point/); assert.equal(r.problem, false);
  assert.match(splitReply(`Designed a fitted enclosure. Not used: "belt", "clip".${RULES}`, 260, 'done').unused, /"belt", "clip"/);
  assert.match(splitReply('Done: x. Not done: How far should it move up? Say it like "move up 1 mm".', 260, 'done').unused, /How far should it move up\? Say it like/, 'the question stays whole');
});
test('a result is a problem when it is one, not because a note holds the word "cannot" or "fails"', () => {
  const t = 'Designed a fitted enclosure (two-part clamshell, screwed together). One screw alone cannot locate the board. The check fails if any opening is closed.'; assert.equal(splitReply(t, 260, 'done').problem, false); assert.equal(splitReply(t, 260, 'failed').problem, true);
  assert.equal(outcomeOf({ ops: [{ op: 'design_enclosure' }], say: t, understood: true }, 'two part case'), 'done'); assert.equal(outcomeOf({ ops: [], say: 'Nothing changed. x', understood: true, refused: true }, 'add a hole'), 'refused');
});
test('Enter and Space press a row, and leave the buttons inside it alone', () => {
  let n = 0; const row = {}, press = pressKeys(() => n++), e = (key, target = row) => ({ key, target, currentTarget: row, held: 0, preventDefault() { this.held = 1; } });
  const a = e('Enter'); assert.equal(press(a), true); assert.equal(a.held, 1); assert.equal(press(e(' ')), true); assert.equal(press(e('a')), false); assert.equal(press(e('Enter', {})), false); assert.equal(n, 2); assert.equal(inQuotes('a"b\\'), 'a\\"b\\\\');
  const layers = src('./src/layers-panel.js'), parts = src('./src/parts-panel.js'); assert.match(layers, /aria-expanded/); assert.match(layers, /pressKeys\(/); assert.match(parts, /onkeydown: \(e\) => \{ if \(pressKeys\(pick\)/);
});
test('Delete goes through the one map of keys, and takes a part away only on the page of the model', () => {
  assert.doesNotMatch(src('./src/parts-panel.js'), /addEventListener\('keydown'[^;]*Delete/, 'no second listener that works behind a dialog or on another page');
  const main = src('./src/main.js'); assert.match(main, /del: act\('del', \(\) => delPart\(\)\)/); assert.match(main, /function delPart\(\) \{\s*const a = pageOf\(S\.pane\) === 'design' \|\| [^\n]* \? partActions/); assert.match(main, /dialog\[open\]'\)\]\.some\(\(d\) => d\.matches\(':modal'\)\)\) return;/);
});
test('one Escape, one thing: what lay open closes, the selection and the measurement stay', () => {
  const main = src('./src/main.js'), chrome = src('./src/chrome.js'); assert.match(main, /e\.key === 'Escape' && popIsOpen\(\)\) shut\.add\(e\); \}, true\)/, 'looked at in the capture phase, before any menu closes'); assert.match(main, /id === 'deselect' && shut\.has\(e\)/);
  for (const q of ['#sbview.open', '#sbitems.open', '#hsec.open', '#expm:not([hidden])', '#ctxmenu:not([hidden])']) assert.ok(chrome.includes(q), q);
  assert.match(chrome, /e\.target\.closest\('#hsec button'\)\) \{ \$\('#hsec'\)\.classList\.remove\('open'\)/, 'the header menu closes once something in it is chosen');
});
test('a fold that was closed stays closed when nothing can be stored', () => {
  const full = { getItem: () => '1', setItem() { throw new Error('full'); } }; assert.equal(isOpen('t1', false, full), true); keepOpen('t1', false, full); assert.equal(isOpen('t1', true, full), false); keepOpen('t1', true, full); assert.equal(isOpen('t1', false, full), true);
  const kept = new Map(), ok = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }; keepOpen('t1', false, ok); assert.equal(isOpen('t1', true, ok), false);
});
test('the section runs over the shape that is there, and its plane stays where it still meets it', () => {
  assert.equal(cutRange(0, 20, { min: 0, max: 20, at: 7 }), null); assert.deepEqual(cutRange(-10.2, 40.1, { min: 0, max: 20, at: 7 }), { min: -11, max: 41, at: 7 }); assert.deepEqual(cutRange(30, 50, { min: 0, max: 20, at: 7 }), { min: 30, max: 50, at: 40 }); assert.equal(cutRange(5, 5), null);
  assert.match(src('./src/main.js'), /view\.setResult\(S\.result, meta\(\)\);[\s\S]{0,400}?chrome\.applySec\('model'\)/, 'asked at every build');
});
test('the filter of the parts list is shown as what it is, with a way out', () => assert.match(src('./src/parts-panel.js'), /on\.textContent = `Filter: \$\{q\} ×`/));
test('a project file is taken with capitals in its ending', () => { for (const n of ['case.alloy.JSON', 'case.json', 'CASE.Json']) assert.equal(uploadKind(n), 'project', n); assert.match(src('./src/main.js'), /if \(uploadKind\(file\.name\) === 'project'\) \{/); });
test('the words name the button that is there', () => {
  for (const installed of [false, true]) { assert.match(describePersist({ persisted: false, phase: 'ready' }, { installed }), /Save again/); assert.doesNotMatch(describePersist({ persisted: false, phase: 'ready' }, { installed }), /Try again/); assert.match(describePersist({ persisted: false, phase: 'incomplete' }, { installed }), /Try again/); }
  assert.match(src('./src/offline.js'), /s\.phase === 'ready' \? 'Save again' : 'Try again'/); assert.match(START_COPY.placeholder, /^Describe your case/);
});
test('no words of the program on the surface', async () => {
  for (const f of ['./src/main.js', './src/pcb-ui.js', './src/export-ui.js']) for (const m of src(f).replaceAll('/^OCCT kernel:', '').matchAll(/\b(?:say|host\.say)\((?:'|`)([^\n]*)/g)) assert.doesNotMatch(m[1], /\b(?:B-rep|OCCT|kernel)\b/, `${f}: ${m[1].slice(0, 90)}`);
  await assert.rejects(importFile({ name: 'case.dwg', arrayBuffer: async () => new ArrayBuffer(0) }), /^Error: Forge can't read this kind of file\. Use STEP, STL or OBJ$/); assert.throws(() => parseOBJ('v 0 0 0\n'), /no faces, so there is no solid to read/);
  assert.match(src('./src/export-ui.js'), /class: 'lb' \}, 'Print side'\)/); assert.match(src('./src/main.js'), /The design could not be built\. \$\{friendly\(/);
});
