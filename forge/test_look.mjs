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
