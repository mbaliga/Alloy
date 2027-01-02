// The look of the page as rules that can be checked without a browser: the type scale, the corners, contrast over a lit model, one chevron on every drop-down, less motion on request,
// and tabs the keyboard can move through. Headless. node --test test_look.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { themeCss, VIEWPORT, pal } from '../packages/core/src/tokens.js';
import { nextTab, oneStop } from './src/tab-strip.js';
import { spokenName } from './src/spoken.js';

const html = fs.readFileSync('index.src.html', 'utf8'), page = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const files = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) files.push(p); } })('src');
// drawn inside a graph that is zoomed: its numbers are units of the drawing, not pixels of the page. The report file is a page of its own, printed on paper
const DRAWN = /\.(?:lgraph|lc-node|lc-wl|ls-g)\b/, css = [['index.src.html', page], ...files.filter((f) => !/report-html|render-svg/.test(f)).map((f) => [f, fs.readFileSync(f, 'utf8')])];
const rules = css.flatMap(([f, t]) => [...t.matchAll(/([^{}\n]*)\{([^{}]*)\}/g)].filter((m) => !DRAWN.test(m[1])).map((m) => ({ f, sel: m[1].trim(), body: m[2] })));

test('text comes in seven sizes, none under 10 px, each from the scale', () => {
  const scale = [...page.matchAll(/--t-(\d):(\d+)px/g)].map((m) => +m[2]); assert.deepEqual(scale, [10, 11, 12, 13, 14, 18, 24]);
  const off = rules.flatMap(({ f, sel, body }) => [...body.matchAll(/(?:font-size:\s*|font:(?:[\w ]+ )?)(\d+(?:\.\d+)?)px/g)].filter((m) => m[1] !== '16').map((m) => `${f} ${sel}: ${m[0]}`)); assert.deepEqual(off, [], 'sizes of their own');
});
test('corners: a bar, a tab, an item, a mark or a pill', () => {
  const off = rules.flatMap(({ f, sel, body }) => [...body.matchAll(/border-radius:\s*([^;}]+)/g)].filter((m) => !/^(?:(?:var\(--(?:bar-r|tab-r|item-r|r-sm)(?:,\d+px)?\)|999px|50%|[012]px|0|inherit|18%)(?:\s+|$))+(?:!important)?$/.test(m[1].trim())).map((m) => `${f} ${sel}: ${m[1]}`)); assert.deepEqual(off, []);
});
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), lum = (c) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }, over = (a, b, t) => a.map((v, i) => v * t + b[i] * (1 - t));
test('every text colour keeps 4.5:1 on the glass with a lit model behind it, and on a row in that glass', () => {
  const tokens = themeCss(), block = { dark: /:root\{([^}]*)\}/.exec(tokens)[1], light: /body\.light\{([^}]*)\}/.exec(tokens)[1] }, hex = (b, n) => new RegExp(`--${n}:(#[0-9a-f]{6})`).exec(b)[1];
  const glass = (re) => +re.exec(page)[1], dark = glass(/--panel:rgba\(var\(--pal-glass-base-rgb\),([\d.]+)\)/), light = glass(/body\.light\{--panel:rgba\(var\(--pal-pop-light-rgb\),([\d.]+)\)/), mix = +/--quiet:color-mix\(in srgb,var\(--dim\) (\d+)%,var\(--pal-steel\)\)/.exec(page)[1] / 100;
  for (const body of VIEWPORT.body_palette) for (const [theme, base, a, row, lit] of [['dark', pal('glass-base'), dark, [255, 255, 255], body], ['light', pal('pop-light'), light, [0, 0, 0], body]]) {
    const ground = over(rgb(base), rgb(lit), a), item = over(row, ground, 0.05), T = { ...Object.fromEntries(['ink', 'dim', 'acc', 'warn', 'bad'].map((n) => [n, rgb(hex(block[theme], n))])), quiet: theme === 'dark' ? over(rgb(hex(block.dark, 'dim')), rgb(pal('steel')), mix) : rgb(hex(block.light, 'faint')) };
    for (const [n, c] of Object.entries(T)) for (const g of [ground, item]) assert.ok(ratio(c, g) >= 4.5, `${theme} ${n} over ${body}: ${ratio(c, g).toFixed(2)}`);
  }
  for (const [f, t] of css) assert.doesNotMatch(t, /var\(--(?:faint|glass)\)(?!\})/, `${f}: --quiet and --panel are the ones that are readable over the model`);
  assert.match(page, /#rcol #stats\{background:var\(--panel\)/);
});
test('a drop-down has one chevron, drawn in one place', () => {
  assert.match(page, /select:not\(\[multiple\]\):not\(#_\)\{background-image:linear-gradient\(45deg[^}]*linear-gradient\(135deg[^}]*padding-right:24px!important/);
  const own = rules.filter((r) => /(?:^|[\s,])select\b/.test(r.sel) && /background-image/.test(r.body)); assert.equal(own.length, 1, own.map((r) => r.sel).join('\n'));
});
test('less motion on request: nothing keeps pulsing', () => { assert.match(page, /@media\(prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{animation-duration:\.01ms!important;animation-iteration-count:1!important/); });
test('panel tabs: arrows, Home and End, one stop for the Tab key', () => {
  assert.deepEqual(['ArrowRight', 'ArrowLeft', 'Home', 'End', 'a'].map((k) => nextTab(k, 3, 4)), [0, 2, 0, 3, -1]); assert.equal(nextTab('ArrowLeft', 0, 4), 3); assert.equal(nextTab('End', 0, 0), -1);
  const tab = (on) => ({ tabIndex: null, getAttribute: () => String(on) }), some = [tab(false), tab(true), tab(false)], none = [tab(false), tab(false)]; oneStop(some); oneStop(none); assert.deepEqual(some.map((t) => t.tabIndex), [-1, 0, -1]); assert.deepEqual(none.map((t) => t.tabIndex), [0, -1]);
  const strips = [...html.matchAll(/<div class="ptabs[^>]*>(.*?)<\/div>/g)]; assert.equal(strips.length, 2); for (const [, s] of strips) for (const [, name] of s.matchAll(/data-pane="(\w+)"/g)) assert.ok(html.includes(`id="p-${name}"`), name);
  assert.equal(spokenName('button', { title: 'Close' }, ['✕']), 'Close');
});
test('keys on the selection bar follow the computer and a changed shortcut', () => { const s = fs.readFileSync('src/selbar.js', 'utf8') + fs.readFileSync('src/parts-panel.js', 'utf8'); assert.doesNotMatch(s, /[⌘⌫⇧⌥]/); assert.match(s, /key: keyLabel\('dup'\)/); });
const look = fs.readFileSync('src/look.js', 'utf8'), main = fs.readFileSync('src/main.js', 'utf8'), every = css.map(([, t]) => t).join('\n');
test('a passed check is the theme\'s success ink, readable on the glass in both themes', () => {
  const t = themeCss(), of = (re) => /--v-ok:(#[0-9a-f]{6})/.exec(re.exec(t)[1]); const dark = of(/:root\{([^}]*)\}/), light = of(/body\.light\{([^}]*)\}/);
  assert.ok(ratio(rgb(dark[1]), rgb(pal('glass-base'))) >= 4.5); assert.ok(ratio(rgb(light[1]), rgb(pal('pop-light'))) >= 4.5, light[1]);
  assert.match(page, /\.okv\{color:var\(--v-ok\)\}\.crow\.pass>\.ico\{color:var\(--v-ok\)\}/); assert.doesNotMatch(fs.readFileSync('src/pcb-ui.js', 'utf8'), /style: `color:/);
});
test('a chip that is hidden stays hidden under a finger, and the tip of a menu row stands in its circle', () => { // "Filter: ×" stood above the parts with nothing filtered
  const shown = rules.filter(({ sel, body }) => /\.chip:not\(#_\)/.test(sel) && /display:(?!none)/.test(body)); assert.ok(shown.length); for (const r of shown) for (const s of r.sel.split(',')) if (/\.(?:chip|lnk):not\(#_\)/.test(s)) assert.match(s, /:not\(\[hidden\]\)/, `${r.f} ${s}`);
  const tip = rules.find((r) => r.sel === '.toolpop .mtip::before'), own = rules.find((r) => r.sel === '.toolpop .mtip'); assert.match(tip.body, /border:1px solid/); assert.match(tip.body, /border-radius:50%/); assert.match(own.body, /font-size:0/);
});
test('a switch is a disc whose dot grows into a pill, 44 px to touch', () => {
  assert.match(page, /\.dtog\{width:44px;min-width:44px;height:var\(--field-h\)/); assert.match(page, /@media\(pointer:coarse\)\{:root\{--field-h:44px\}\}/); assert.match(page, /\.dtog \.disc\{width:28px;height:28px;border-radius:50%;background:var\(--off-grey\)/); assert.match(page, /\.dtog\.on \.disc\{background:var\(--acc\)\}/); assert.match(page, /\.dtog\.on \.pill\{width:16px/);
});
test('actions are sentences: capitals belong to labels, never to a button', () => {
  const caps = rules.filter((r) => /text-transform:\s*uppercase/.test(r.body) && r.sel.split(',').some((s) => /(?:^|[\s.>])(?:button|summary|\.(?:btn|chip|sb|lnk|pact|mi|pbtn|rc-det|rc-more-btn|ls-run))(?:[:.[][^\s]*)?$/.test(s.trim()))); assert.deepEqual(caps.map((r) => `${r.f} ${r.sel}`), []);
});
test('one folding row, one header row for a sheet, and they are mounted last', () => {
  assert.match(look, /html body summary:not\(#_\)\{display:flex/); assert.match(look, /\.shead\{display:flex/); assert.match(main, /mountAlign\(\); mountLook\(\);/);
  for (const f of ['analysis/ui', 'reports-page', 'render/ui']) assert.match(fs.readFileSync(`src/${f}.js`, 'utf8'), /class: 'shead' \}, h\('h2', \{\}, '(?:Analysis|Report|Render)'\)/, f);
  assert.equal([...every.matchAll(/sheet-close:not\(#_\)/g)].length > 0, true);
});
test('a folding row remembers a press, and only a press', async () => {
  const { isOpen, keepOpen, fold } = await import('./src/fold.js'), kept = {}, store = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  assert.equal(isOpen('board', false, store), false); assert.equal(isOpen('board', true, store), true); keepOpen('board', true, store); assert.equal(isOpen('board', false, store), true); keepOpen('board', false, store); assert.equal(isOpen('board', true, store), false); assert.equal(isOpen('x', true, null), true);
  const h = (tag, at, ...kids) => ({ tag, at, kids: kids.flat() }), d = fold(h, 'never-pressed', 'Board', ['a', null, 'b'], { id: 'asm-board', cls: 'asmdet' }); assert.equal(d.tag, 'details'); assert.equal(d.at.id, 'asm-board'); assert.equal('open' in d.at, false); assert.deepEqual(d.kids.slice(1), ['a', 'b']); assert.equal(d.kids[0].kids[0], 'Board');
});
test('with no storage a folding row still opens and shuts for the visit', async () => { const { isOpen, keepOpen } = await import('./src/fold.js'), full = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } }; assert.equal(isOpen('visit', false, full), false); keepOpen('visit', true, full); assert.equal(isOpen('visit', false, full), true); keepOpen('visit', false, full); assert.equal(isOpen('visit', true, full), false); });
test('nothing lies on anything else: the card of a body on a phone, the View sheet on its side, the frame of a render', () => {
  const look = fs.readFileSync('src/look.js', 'utf8'), head = /#inspsec\.sec\.show \.ihead\{([^}]*)\}/.exec(look)[1]; assert.match(head, /position:sticky/); assert.match(head, /min-height:44px/); assert.ok(+/padding:0 (\d+)px/.exec(head)[1] >= 48, 'the buttons end before the close cross (44 px, 8 px from the edge less the padding)');
  const side = /@media\(max-height:520px\)[^{]*\{html body #sbitems\.open:not\(#_\)\{([^}]*)\}/.exec(look)[1]; assert.match(side, /repeat\(3,1fr\)/, 'ten switches in four rows of 44 px end under the header of a 393 px tall screen');
  const z = (sel, t) => +new RegExp(`${sel}\\{[^}]*z-index:(\\d+)`).exec(t)[1]; assert.ok(z('#rframe', fs.readFileSync('src/render/ui.js', 'utf8')) < z('\\.sec', page), 'the shade round the frame stays under the panels');
});
test('a menu item has no box of its own, and a line of the weights is never cut in half', () => { const look = fs.readFileSync('src/look.js', 'utf8'); assert.match(look, /\.toolpop \.mrow\{background:none\}/); assert.match(look, /#stats \.stb\{[^}]*mask-image:linear-gradient/); });
test('an opened reply has Undo and the next steps in one row that wraps', () => {
  const css = fs.readFileSync('src/look.js', 'utf8'), acts = /#reply\[data-sheet="1"\]:not\(#_\) \.rc-acts\{([^}]*)\}/.exec(css)[1]; assert.match(acts, /display:flex/); assert.match(acts, /flex-wrap:wrap/); assert.match(css, /\.rc-acts :is\(\.nextstrip,\.chips\)\{display:contents\}/);
});
