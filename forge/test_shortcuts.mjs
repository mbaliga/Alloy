// Keyboard shortcuts registry (headless): defaults, matching, conflicts, reserved combos, rebinding, persistence, export / import, display.
//   node test_shortcuts.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMANDS, GROUPS, createKeymap, eventCombo, normalize, parseCombo, reservedReason, comboText, comboParts, isMac } from './src/shortcuts.js';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m }; };
const ev = (key, o = {}) => ({ key, code: o.code || '', ctrlKey: !!o.ctrl, metaKey: !!o.meta, shiftKey: !!o.shift, altKey: !!o.alt });

test('registry: ids unique, groups known, defaults do not collide', () => {
  const ids = COMMANDS.map((c) => c.id); assert.equal(new Set(ids).size, ids.length);
  for (const c of COMMANDS) { assert.ok(GROUPS.includes(c.group), c.id + ' group'); assert.ok(c.label && c.label.length < 40); }
  const km = createKeymap({ storage: mem() }); const seen = new Map();
  for (const c of km.commands) for (const b of km.bindings(c.id)) { assert.ok(!seen.has(b), `${b} on ${seen.get(b)} and ${c.id}`); seen.set(b, c.id); }
  for (const g of ['View', 'Selection', 'Tools', 'Edit', 'Analysis', 'Export', 'App']) assert.ok(COMMANDS.some((c) => c.group === g), g + ' has rows');
});

test('every old default still maps to its command', () => {
  const km = createKeymap({ storage: mem() });
  const want = { 'Mod+Z': 'undo', 'Mod+Shift+Z': 'redo', 'Mod+Y': 'redo', 'Mod+D': 'dup', 'Mod+C': 'copy', 'Mod+V': 'paste', Delete: 'del', Backspace: 'del', G: 'move', W: 'move', R: 'rotate', E: 'rotate', V: 'm-orbit', M: 'm-measure', H: 'hide', L: 'lock', I: 'solo', Escape: 'deselect', 1: 'v-iso', 2: 'v-top', 3: 'v-bottom', 4: 'v-front', 5: 'v-back', 6: 'v-left', 7: 'v-right', F: 'frame', 'Shift+F': 'fit', P: 'proj', S: 'section', O: 'overlays', '?': 'shortcuts' };
  for (const [k, id] of Object.entries(want)) assert.equal(km.lookup(k), id, k);
  assert.equal(km.match(ev('z', { ctrl: true })), 'undo'); assert.equal(km.match(ev('z', { meta: true, shift: true })), 'redo');
  assert.equal(km.match(ev('?', { shift: true })), 'shortcuts', 'Shift is implied by the ? character');
  assert.equal(km.match(ev('f')), 'frame'); assert.equal(km.match(ev('F', { shift: true })), 'fit');
  assert.equal(km.match(ev('Shift', { shift: true })), null, 'a bare modifier matches nothing');
  assert.equal(km.match(ev('q')), null);
});

test('combos normalise', () => {
  assert.equal(normalize('ctrl+shift+z'), 'Mod+Shift+Z'); assert.equal(normalize('cmd+Z'), 'Mod+Z'); assert.equal(normalize('shift+alt+g'), 'Alt+Shift+G');
  assert.equal(normalize('esc'), 'Escape'); assert.equal(normalize('Shift+?'), '?'); assert.equal(normalize('f5'), 'F5');
  assert.equal(normalize('Mod++'), 'Mod++'); assert.equal(normalize('banana'), null); assert.equal(normalize(''), null); assert.equal(parseCombo(7), null);
  assert.equal(eventCombo(ev('å', { alt: true, code: 'KeyA' })), 'Alt+A', 'Option on a Mac uses the physical key');
  assert.equal(eventCombo(ev(' ')), 'Space');
});

test('reserved combos are refused with a plain message', () => {
  for (const c of ['Ctrl+W', 'Mod+T', 'Mod+R', 'F5', 'Mod+Shift+T', 'Alt+F4', 'Mod+3', 'Tab', 'Enter', 'Space', 'F12', 'Esc']) assert.ok(reservedReason(c), c);
  for (const c of ['G', 'Mod+G', 'Alt+G', 'Shift+F', 'F2', 'F4', 'Mod+Alt+K', '8']) assert.equal(reservedReason(c), '', c);
  const km = createKeymap({ storage: mem() }); const r = km.set('m-measure', 'Ctrl+W');
  assert.ok(r.error && /browser/.test(r.error)); assert.deepEqual(km.bindings('m-measure'), ['M'], 'unchanged after a refusal');
  assert.ok(km.set('m-measure', 'nonsense').error);
});

test('rebinding: the new key works, the old does not; conflicts need a choice', () => {
  const km = createKeymap({ storage: mem() });
  assert.deepEqual(km.set('m-measure', 'K'), { ok: true, combo: 'K', replaced: null });
  assert.equal(km.match(ev('k')), 'm-measure'); assert.equal(km.match(ev('m')), null); assert.equal(km.label('m-measure', false), 'K');
  const c = km.set('m-measure', 'P'); assert.equal(c.conflict.id, 'proj'); assert.equal(c.conflict.label, 'Perspective / orthographic');
  assert.deepEqual(km.bindings('m-measure'), ['K'], 'a conflict changes nothing until replaced');
  const r = km.set('m-measure', 'P', { replace: true }); assert.equal(r.replaced, 'proj');
  assert.equal(km.match(ev('p')), 'm-measure'); assert.deepEqual(km.bindings('proj'), [], 'the other command loses it');
  assert.equal(km.check('m-measure', 'P').ok, true, 'a command is not in conflict with itself');
  assert.equal(km.set('del', null).ok, true); assert.equal(km.match(ev('Delete')), null); assert.equal(km.label('del', false), '');
  // chords
  assert.equal(km.set('snap', 'Mod+Alt+Shift+X').ok, true); assert.equal(km.match(ev('x', { ctrl: true, alt: true, shift: true, code: 'KeyX' })), 'snap');
  assert.equal(km.match(ev('x', { ctrl: true, alt: true, code: 'KeyX' })), null, 'a missing modifier does not match');
  // fixed rows cannot change
  assert.ok(km.set('rename', 'K').error); assert.deepEqual(km.bindings('rename'), []);
});

test('reset one / reset all', () => {
  const km = createKeymap({ storage: mem() });
  km.set('m-measure', 'P', { replace: true }); km.set('section', 'K');
  km.reset('m-measure'); assert.equal(km.match(ev('m')), 'm-measure'); assert.equal(km.match(ev('p')), null, 'Perspective had lost P and stays off: no two commands share a key');
  assert.ok(km.anyChanged()); km.resetAll(); assert.equal(km.anyChanged(), false); assert.equal(km.match(ev('p')), 'proj'); assert.equal(km.match(ev('s')), 'section');
});

test('persistence round trip (forge.keys)', () => {
  const st = mem(); const a = createKeymap({ storage: st });
  a.set('m-measure', 'K'); a.set('hide', null);
  assert.ok(st.raw.has('forge.keys')); const saved = JSON.parse(st.raw.get('forge.keys')); assert.deepEqual(saved, { 'm-measure': ['K'], hide: [] });
  const b = createKeymap({ storage: st }); assert.equal(b.match(ev('k')), 'm-measure'); assert.equal(b.match(ev('m')), null); assert.equal(b.match(ev('h')), null);
  // hand-edited or stale storage cannot break it
  st.setItem('forge.keys', '{not json'); assert.equal(createKeymap({ storage: st }).match(ev('m')), 'm-measure');
  st.setItem('forge.keys', JSON.stringify({ nope: ['K'], 'm-measure': ['Ctrl+W'], hide: ['G'], undo: 'x' }));
  const c = createKeymap({ storage: st }); assert.equal(c.match(ev('m')), null, 'a reserved stored combo is dropped, leaving the command unbound');
  assert.equal(c.match(ev('g')), 'move', 'a duplicate in storage: the earlier command in the registry keeps the key');
  // storage that throws
  const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } }; const d = createKeymap({ storage: bad }); assert.equal(d.set('m-measure', 'K').ok, true); assert.equal(d.match(ev('k')), 'm-measure');
  assert.equal(createKeymap({ storage: null }).match(ev('m')), 'm-measure');
});

test('export / import', () => {
  const a = createKeymap({ storage: mem() }); a.set('m-measure', 'K'); a.set('proj', 'Mod+Alt+P'); a.set('hide', null);
  const text = a.exportJSON(); const o = JSON.parse(text);
  assert.equal(o.format, 'alloy-forge-keys'); assert.deepEqual(o.keys, { 'm-measure': ['K'], proj: ['Mod+Alt+P'], hide: [] }, 'only the changes are written'); assert.ok(text.length < 400);
  const b = createKeymap({ storage: mem() }); assert.deepEqual(b.importJSON(text), { ok: true, count: 3 });
  for (const id of ['m-measure', 'proj', 'hide']) assert.deepEqual(b.bindings(id), a.bindings(id));
  assert.equal(b.exportJSON(), text);
  // refusals change nothing
  const before = b.exportJSON();
  for (const bad of ['nope', '{}', JSON.stringify({ format: 'alloy-forge-keys', keys: { ghost: ['K'] } }), JSON.stringify({ format: 'alloy-forge-keys', keys: { hide: ['Ctrl+W'] } }), JSON.stringify({ format: 'alloy-forge-keys', keys: { hide: ['G'] } }), JSON.stringify({ format: 'alloy-forge-keys', keys: { rename: ['K'] } }), JSON.stringify({ format: 'alloy-forge-keys', keys: { hide: 'K' } })]) {
    const r = b.importJSON(bad); assert.ok(r.error, bad); assert.equal(b.exportJSON(), before);
  }
  assert.deepEqual(createKeymap({ storage: mem() }).importJSON(createKeymap({ storage: mem() }).exportJSON()), { ok: true, count: 0 });
});

test('display strings per platform', () => {
  assert.equal(comboText('Mod+Shift+Z', false), 'Ctrl+Shift+Z'); assert.equal(comboText('Mod+Shift+Z', true), '⌘⇧Z');
  assert.equal(comboText('Alt+G', true), '⌥G'); assert.equal(comboText('Alt+G', false), 'Alt+G');
  assert.equal(comboText('Escape', false), 'Esc'); assert.equal(comboText('?', false), '?'); assert.deepEqual(comboParts('Mod+Y', false), ['Ctrl', 'Y']); assert.equal(comboText('Mod+Alt+ArrowUp', false), 'Ctrl+Alt+↑');
  const km = createKeymap({ storage: mem() }); assert.equal(km.label('undo', true), '⌘Z'); assert.equal(km.label('undo', false), 'Ctrl+Z'); assert.equal(km.label('multi', false), 'Ctrl+click / Shift+click'); assert.equal(km.label('snap', false), '');
  assert.deepEqual(km.parts('move', false), [['G'], ['W']]);
  assert.equal(isMac({ platform: 'MacIntel' }), true); assert.equal(isMac({ platform: 'Win32' }), false); assert.equal(isMac({ userAgentData: { platform: 'macOS' }, platform: '' }), true); assert.equal(isMac(null), false);
});

test('subscribers hear changes (tooltips follow a rebind) and a bad listener cannot break the map', () => {
  const km = createKeymap({ storage: mem() }); let n = 0; km.subscribe(() => { n++; }); km.subscribe(() => { throw new Error('x'); });
  km.set('m-measure', 'K'); km.reset('m-measure'); km.resetAll(); assert.equal(n, 3);
});

test('handlers by id; a handler that did nothing returns false', () => {
  const km = createKeymap({ storage: mem() }); let hit = 0; km.handle({ undo: () => { hit++; }, del: () => false });
  assert.equal(km.run('undo'), true); assert.equal(hit, 1); assert.equal(km.run('del'), false); assert.equal(km.run('nothing'), false);
  km.capturing = true; assert.equal(km.capturing, true);
});
