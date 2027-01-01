// The look, read from the page's own styles: one short scale of type and corners, words that can be read, one chevron, and nothing that zooms or is missed by a finger.
// What the boxes measure on a screen is in test/ui.mjs.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { THEME } from '../../packages/core/src/tokens.js'; import { checkApp } from '../../packages/pwa/tools/check-app.mjs'; import { appFiles } from '../tools/app-files.mjs';
const html = fs.readFileSync(new URL('../index.src.html', import.meta.url), 'utf8'), css = /<style>([^]*?)<\/style>/.exec(html)[1].replace(/\/\*[^]*?\*\//g, ''), src = fs.readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((f) => String(f).endsWith('.js')).map((f) => fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');

test('type keeps to one short scale and corners to three sizes', () => {
  const sizes = new Set([...css.matchAll(/font-size:([\d.]+)px/g), ...css.matchAll(/font:[^;}]*?([\d.]+)px/g)].map((m) => Number(m[1]))); assert.deepEqual([...sizes].sort((a, b) => a - b), [11, 13, 14, 16, 18, 28]);
  const corners = new Set([...css.matchAll(/border-radius:([^;}]+)/g)].map((m) => m[1])); assert.deepEqual([...corners].sort(), ['50%', 'var(--bar-r)', 'var(--r2)', 'var(--r3)', 'var(--round)']); assert.equal([...src.matchAll(/style: [^,}]*(font-size|border-radius|color:var)/g)].length, 0, 'none is set on an element by hand');
});
test('every name used in the styles is one that is there', () => {
  const made = new Set([...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1])), given = new Set([...Object.keys(THEME.ui.dark).flatMap((k) => ['--' + k, `--${k}-rgb`]), ...Object.keys(THEME.palette).map((k) => '--pal-' + k), '--turn']); for (const [, v] of css.matchAll(/var\((--[\w-]+)/g)) assert.ok(made.has(v) || given.has(v), v);
  let depth = 0; for (const c of css) { depth += c === '{' ? 1 : c === '}' ? -1 : 0; assert.ok(depth >= 0); } assert.equal(depth, 0, 'every bracket is closed'); assert.doesNotMatch(/:root\{([^}]*)\}/.exec(css)[1], /-rgb\)/, 'a tint made on the root would keep the dark accent in the light look');
});
test('words read at 4.5 to 1 or better on the glass, in light and dark', () => {
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), L = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]), ratio = (a, b) => (Math.max(L(a), L(b)) + 0.05) / (Math.min(L(a), L(b)) + 0.05), mix = (f, a, b) => f.map((v, i) => v * a + b[i] * (1 - a)), read = (v) => { if (v[0] === '#') return [hex(v), 1]; const m = v.match(/[\d.]+/g).map(Number); return [m.slice(0, 3), m[3] ?? 1]; };
  for (const t of ['light', 'dark']) {
    const own = (k) => new RegExp(`body\\.${t}\\{[^}]*--${k}:([^;]+);`).exec(css)?.[1], u = { ...THEME.ui[t], ...Object.fromEntries(['glass', 'glass2', 'faint'].map((k) => [k, own(k) || THEME.ui[t][k]])) }, ground = hex(u.ground), [g, ga] = read(u.glass), glass = mix(g, ga, ground), [f, fa] = read(u.glass2), field = mix(f, fa, glass), solid = hex((t === 'light' ? /body\.light\{--solid:(#\w+)/ : /;--solid:(#\w+)/).exec(css)[1]);
    for (const k of ['ink', 'dim', 'faint', 'acc', 'warn', 'bad']) for (const [n, b] of [['ground', ground], ['glass', glass], ['field', field], ['solid', solid]]) assert.ok(ratio(hex(u[k]), b) >= 4.5, `${t}: ${k} on ${n} is ${ratio(hex(u[k]), b).toFixed(2)}`);
    if (t === 'dark') assert.ok(L(glass) > L(ground) * 2.2 && L(solid) > L(ground) * 2, 'bars and cards stand off the ground by their tone'); assert.ok(ratio(hex(u.acc), mix(hex(u.acc), 0.13, glass)) >= 4.5, `${t}: what is chosen`); assert.ok(ratio(ground, hex(u.acc)) >= 4.5, `${t}: the main button`); assert.ok(ratio(t === 'light' ? [255, 255, 255] : ground, t === 'light' ? hex('#0b7a58') : hex(u.acc)) >= 4.5, `${t}: a size on the thing`); assert.ok(ratio(hex('#7b8c95'), glass) >= 3, `${t}: the chevron`);
  }
  assert.match(css, /\.sw\[aria-checked=true\] i\{background:var\(--acc\)\}/); assert.doesNotMatch(css, /--on-green/, 'one green'); assert.doesNotMatch(css, /\.size\.fixed[^}]*opacity/, 'a size that cannot be typed is not faded');
});
test('a drop-down has the one chevron, fields are 16 px under a finger, and a phone on its side has a layout of its own', () => {
  assert.match(css, /select\{appearance:none;-webkit-appearance:none;[^}]*var\(--chev\)/); assert.match(css, /summary::after\{[^}]*var\(--chev\)/); for (const [, s, b] of css.matchAll(/(?:^|[}\n{])([^{}@]*select[^{}]*)\{([^}]*)\}/g)) if (!/^\s*select$/.test(s)) assert.doesNotMatch(b, /(?:^|;)background:/, `${s.trim()} would take the chevron away`);
  assert.match(css, /@media\(pointer:coarse\)\{:root\{--ctl:44px;--fld:44px\}\}/); assert.match(css, /input,select,textarea,#pname,#ask input\{font-size:16px\}/); assert.match(css, /@media\(max-height:520px\) and \(orientation:landscape\)\{/); assert.equal((css.match(/env\(safe-area-inset-/g) || []).length, 4); assert.match(css, /prefers-reduced-motion:reduce/);
});
test('the built page can be installed and works offline: page, manifest, icons and a service worker that lists every file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alloy-build-')); fs.writeFileSync(path.join(dir, 'app.js'), '/* the app */'); const sw = appFiles(dir); assert.deepEqual(checkApp(dir, { app: 'alloy-build' }), []); assert.ok(sw.files.some((f) => f.path === 'app.js')); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.webmanifest'), 'utf8')).name, 'Alloy Build'); assert.match(fs.readFileSync(new URL('../build.mjs', import.meta.url), 'utf8'), /appFiles\('dist'\)/, 'and the build makes it so');
});
