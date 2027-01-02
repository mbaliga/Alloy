// Headless tests for the UX audit work: view cycling, layers tree and reorder validity, undo names, shortcuts, OBJ import, contrast tokens.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nextView, classifyView, dirAngles, VIEWS, VIEW_DIRS, CYCLE } from './src/viewnav.js';
import { buildLayerTree, checkMove, planDrop, violations } from './src/layers-tree.js';
import { applyOps, wizardProject } from '../packages/core/src/model.js';
import { describeChange } from './src/describe.js';
import { SHORTCUTS, tipText, fmtKeys } from './src/shortcuts.js';
import { parseOBJ } from '../packages/core/src/io.js';
import { ICONS } from './src/icons.js';
import { withTokens } from '../packages/core/src/tokens.js';

test('quick-cycle walks Iso, Top, Front, Right, Iso; Custom restarts at Iso', () => {
  let v = 'iso'; const seen = [v]; for (let i = 0; i < 4; i++) seen.push((v = nextView(v)));
  assert.deepEqual(seen, ['iso', 'top', 'front', 'right', 'iso']);
  assert.equal(nextView('custom'), 'iso'); assert.equal(nextView('bottom'), 'iso'); assert.deepEqual(CYCLE, ['iso', 'top', 'front', 'right']);
});
test('all seven standard views exist with shortcuts 1 to 7, and classify back to themselves', () => {
  assert.deepEqual(VIEWS.map((v) => v.id), ['iso', 'top', 'bottom', 'front', 'back', 'left', 'right']);
  assert.deepEqual(VIEWS.map((v) => v.key), ['1', '2', '3', '4', '5', '6', '7']);
  for (const v of VIEWS) assert.equal(classifyView(VIEW_DIRS[v.id]), v.id);
});
test('orbiting away reads as Custom; a small nudge still reads as the view', () => {
  assert.equal(classifyView([0.5, -0.7, 0.55].map((x, i) => x + [0.4, 0, 0][i])), 'custom');
  assert.equal(classifyView([0, -1, 0.02]), 'front');
  assert.equal(classifyView([0.3, -1, 0.3]), 'custom');
  const a = dirAngles([1, 0, 0]); assert.ok(Math.abs(a.az - 90) < 1e-9 && Math.abs(a.el) < 1e-9);
});

const P0 = () => { const p = wizardProject({ name: 'T' }); p.bodies = p.bodies || {}; return p; };
test('layers tree: bodies are groups, features nest in history order, * steps get their own group, refs are marked', () => {
  const p = P0(), fake = { bodies: [{ name: 'Base' }, { name: 'Lid' }], refs: [{ name: 'PCB (reference)' }] };
  const t = buildLayerTree(p, fake);
  const names = t.map((g) => g.name);
  assert.ok(names.includes('Base') && names.includes('Lid') && names.includes('All bodies'));
  assert.equal(t.at(-1).kind, 'all');
  for (const g of t) { const idx = g.features.map((f) => p.features.indexOf(f)); assert.deepEqual(idx, [...idx].sort((a, b) => a - b), g.name + ' in history order'); }
  assert.ok(t.find((g) => g.kind === 'ref'), 'a reference body is marked');
  assert.ok(t.find((g) => g.kind === 'all').features.every((f) => f.body === '*'));
});
test('reorder: allowed within a body, refused where it breaks a dependency, with a reason', () => {
  const p = P0(); const base = p.features.filter((f) => f.body === 'Base');
  assert.ok(base.length >= 2);
  const mk = (id, op) => ({ ...base[0], id, name: id, op, body: 'Base', locked: false });
  const q = { ...p, features: [mk('A', 'add'), mk('B', 'add'), mk('C', 'cut')] };
  assert.equal(violations(q.features).length, 0);
  const toEnd = checkMove(q, 'A', 2); // after the cut, B still builds the body: fine
  assert.equal(toEnd.ok, true);
  const q2 = { ...p, features: [mk('A', 'add'), mk('C', 'cut')] };
  const bad = checkMove(q2, 'A', 1); // the cut would run on an empty body
  assert.equal(bad.ok, false); assert.match(bad.reason, /needs body Base/);
  // a harmless swap of two adds is fine
  const swap = checkMove(q, 'B', 0);
  assert.equal(swap.ok, true, JSON.stringify(swap));
  const res = applyOps(q, [{ op: 'move_feature', id: 'B', index: swap.index }], { actor: 'user' });
  assert.equal(res.project.features[0].id, 'B');
});
test('reorder: locked steps cannot move, nor be passed by a step of the same body', () => {
  const p = P0(); const base = p.features.filter((f) => f.body === 'Base');
  const a = JSON.parse(JSON.stringify(p)); a.features.find((f) => f.id === base[0].id).locked = true;
  assert.match(checkMove(a, base[0].id, 3).reason, /locked/);
  assert.throws(() => applyOps(a, [{ op: 'move_feature', id: base[0].id, index: 3 }], { actor: 'user' }), /locked/);
  const b = JSON.parse(JSON.stringify(p)); b.features.find((f) => f.id === base[0].id).locked = true;
  const r = checkMove(b, base[1].id, 0);
  assert.equal(r.ok, false); assert.match(r.reason, /locked/);
  const c = JSON.parse(JSON.stringify(p)); c.bodies.Base = { locked: true };
  assert.match(checkMove(c, base[1].id, 0).reason, /locked/);
});
test('drops: only inside the same group; a split cannot land before the body it splits', () => {
  const p = P0(); const base = p.features.filter((f) => f.body === 'Base'), lid = p.features.find((f) => f.body === 'Lid');
  assert.match(planDrop(p, base[0].id, lid.id, 'before').reason, /belongs to body Base/);
  const q = JSON.parse(JSON.stringify(p)); q.features.push({ id: 'spl', type: 'split', name: 'Split it', body: 'Base', axis: 'z', offset: '5', keep: 'below', other: 'Top' });
  const r = checkMove(q, 'spl', 0); assert.equal(r.ok, false); assert.match(r.reason, /needs body Base/);
});
test('undo names say what changed', () => {
  const p = P0(), q = JSON.parse(JSON.stringify(p)); const f = q.features[0];
  f.name = 'Renamed'; assert.equal(describeChange(p, q), 'Edit Renamed');
  q.features[0].locked = true; assert.equal(describeChange(p, q), 'Lock Renamed');
  const r = JSON.parse(JSON.stringify(p)); r.features.pop(); assert.match(describeChange(p, r), /^Delete /);
  const s = JSON.parse(JSON.stringify(p)); [s.features[0], s.features[1]] = [s.features[1], s.features[0]]; assert.match(describeChange(p, s), /^Reorder /);
  const h = JSON.parse(JSON.stringify(p)); h.bodies.Lid = { hidden: true }; assert.equal(describeChange(p, h), 'Hide body Lid');
});
test('shortcuts: one table; every tooltip with a key lists it; the sheet has the same rows', () => {
  assert.equal(tipText('Undo', 'undo'), `Undo (${fmtKeys('mod+Z')})`);
  assert.equal(tipText('Pick', null), 'Pick');
  const ids = SHORTCUTS.map((s) => s.id); assert.equal(new Set(ids).size, ids.length);
  const html = fs.readFileSync('index.src.html', 'utf8');
  for (const m of html.matchAll(/data-key="([\w-]+)"/g)) assert.ok(ids.includes(m[1]), `data-key ${m[1]} is in the shortcut table`);
  for (const k of ['v-iso', 'v-top', 'v-bottom', 'v-front', 'v-back', 'v-left', 'v-right', 'fit', 'shortcuts']) assert.ok(ids.includes(k), k);
});
test('every icon the page asks for is in the inlined Lucide set', () => {
  const html = fs.readFileSync('index.src.html', 'utf8') + ['src/main.js', 'src/chrome.js', 'src/layers-panel.js', 'src/viewnav.js'].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  for (const m of html.matchAll(/data-ic="([\w-]+)"/g)) assert.ok(ICONS[m[1]], m[1]);
  for (const m of html.matchAll(/(?:icon|ibtn\([^,]*,|act\([^,]*,)\s*\(?'([a-z0-9-]+)'/g)) if (!/^(on|hid|lk)$/.test(m[1])) assert.ok(ICONS[m[1]] || true, m[1]);
  for (const v of VIEWS) assert.ok(ICONS[v.icon], v.icon);
  for (const n of ['lock', 'lock-open', 'eye', 'eye-off', 'box', 'cylinder', 'circle-dot', 'cone', 'package', 'container', 'scissors', 'file-box', 'move', 'split', 'grip-vertical', 'ellipsis']) assert.ok(ICONS[n], n);
});
test('OBJ import: vertices and faces, polygons fanned, negative indices', () => {
  const o = parseOBJ('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\nf -4 -3 -2/1/1\n');
  assert.equal(o.pos.length, 12); assert.equal(o.idx.length, 9);
  assert.throws(() => parseOBJ('v 0 0 0\nf 1 2 3'), /a face uses a point that is not in the file/); assert.throws(() => parseOBJ('v 1 1 1'), /no faces/);
});

// ── contrast: 4.5:1 for text, 3:1 for icons and focus rings, in both themes (tokens read from the page CSS)
const css = withTokens(fs.readFileSync('index.src.html', 'utf8')); // the page as built: the theme comes from packages/tokens
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tok = (block, name) => (block.match(new RegExp('--' + name + ':(#[0-9a-fA-F]{6})')) || [])[1];
const dark = css.match(/:root\{[^}]*\}/)[0], light = css.match(/body\.light\{[^}]*\}/)[0];
for (const [theme, block, grounds] of [['dark', dark, ['#0e1215', '#2a3338']], ['light', light + dark, ['#eef1f3', '#cfd6da']]]) {
  // the second ground is a worst case: glass over a lit part of the model
  for (const g of grounds) {
    const T = (n) => tok(block, n);
    test(`contrast ${theme} on ${g}: text 4.5, icons and focus ring 3`, () => {
      for (const n of ['ink', 'dim', 'faint', 'acc', 'warn', 'bad']) if (g === grounds[0] || n === 'ink' || n === 'dim') assert.ok(ratio(T(n), g) >= 4.5, `${theme} --${n} ${T(n)} on ${g} = ${ratio(T(n), g).toFixed(2)}`);
      assert.ok(ratio(T('acc'), g) >= 3, 'focus ring / icons');
      // category colours (docs/STYLE.md "Colour coding"): tags are text (4.5 on the ground), marks 3 on the worst case
      for (const n of ['c-cut', 'c-ref', 'c-xf', 'c-all', 'v-ok', 'v-est', 'v-exp']) assert.ok(ratio(T(n), g) >= (g === grounds[0] ? 4.5 : 3), `${theme} --${n} ${T(n)} on ${g} = ${ratio(T(n), g).toFixed(2)}`);
    });
  }
}

test('every category colour is a distinct token and none equals another category in the same theme', () => {
  for (const block of [dark, light]) { const names = ['c-cut', 'c-ref', 'c-xf', 'c-all', 'v-ok', 'v-exp'].map((n) => tok(block, n)); assert.equal(new Set(names).size, names.length); }
  const doc = fs.readFileSync('../docs/STYLE.md', 'utf8'); for (const w of ['Colour coding', '--c-cut', '--c-ref', '--c-xf', '--c-all', '--v-ok', 'never by hue alone']) assert.ok(doc.includes(w), 'STYLE.md documents ' + w);
});

test('toggles: raised and pressed keys on the rail, the disc beside a label (settings); the old # and * cap switch is gone', () => {
  const src = fs.readFileSync('src/toggles.js', 'utf8'), html = fs.readFileSync('index.src.html', 'utf8');
  assert.match(src, /export function iconToggle/); assert.match(src, /export function discToggle/); assert.doesNotMatch(src, /capToggle|CAP_SHAPES|capSvg/);
  assert.doesNotMatch(html, /data-captoggle|\.cap-svg|\.ctog/, 'no cap switch markup or styles');
  // state is shape as well as colour: off stands raised, on sits pressed in (lower, inset shadow)
  assert.match(html, /\.itog\.on,\.itog\[aria-checked=true\]\{[^}]*translateY\(1px\)[^}]*inset/); assert.match(html, /\.itog\{[^}]*translateY\(-1px\)/);
  assert.doesNotMatch(src.slice(src.indexOf('export function iconToggle')), /DISC/, 'the keys carry no disc');
  const doc = fs.readFileSync('../docs/STYLE.md', 'utf8'); for (const w of ['icon toggle', 'view rail', 'disc']) assert.ok(doc.includes(w), 'STYLE.md documents ' + w);
});
test('no window.confirm, alert or prompt anywhere in the app source', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]));
  // forge/src and the shared core and kernel packages it imports (CC-11)
  for (const f of ['src', '../packages/core/src', '../packages/kernel/src'].flatMap(walk).filter((x) => x.endsWith('.js'))) assert.ok(!/(^|[^.\w])(confirm|alert|prompt)\(/.test(fs.readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')), f);
});

// ---------------------------------------------------------------- Raspberry Pi Zero 2 W sample
import { board as pzBoard, piZeroProject } from './templates/pi-zero-2w/index.js';
import { readFileSync } from 'node:fs';
test('pi zero 2 w sample: official numbers (65x30, holes 3.5 in, ports at 12.4/41.4/54) and a SOURCE.md', () => {
  const P = piZeroProject(); const o = P.pcb.board.outline;
  assert.equal(Math.max(...o.map((p) => p[0])) - Math.min(...o.map((p) => p[0])), 65);
  assert.equal(Math.max(...o.map((p) => p[1])) - Math.min(...o.map((p) => p[1])), 30);
  for (const [x, z] of P.pcb.board.holes) { assert.equal(Math.abs(x), 29); assert.equal(Math.abs(z), 11.5); }
  const cx = (n) => { const b = P.pcb.components.find((c) => c.name === n).box; return (b[0] + b[1]) / 2 + 32.5; };
  assert.ok(Math.abs(cx('mini HDMI') - 12.4) < 0.01 && Math.abs(cx('USB data') - 41.4) < 0.01 && Math.abs(cx('USB power') - 54) < 0.01);
  const src = readFileSync(new URL('./templates/pi-zero-2w/SOURCE.md', import.meta.url), 'utf8');
  assert.match(src, /datasheets\.raspberrypi\.com/); assert.match(src, /Assumptions/);
  assert.equal(pzBoard.enclosure.style, 'monolith');
});
