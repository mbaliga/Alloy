// CORE-1 (shared tokens, packages/tokens): Forge reads its machine, material and theme values from the tokens and keeps no copy.
//   node --test test_tokens.mjs
// Part 1 checks that the values Forge uses equal the JSON (read here with fs, independently of packages/core/src/tokens.js). Part 2 is a grep:
// no literal bed size, material density or theme colour may come back into Forge's source. Pure black and white (and their alpha
// shades, rgba(0,0,0,a) and rgba(255,255,255,a)) are neutrals, not theme colours, and are allowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyProject, migrate } from '../packages/core/src/model.js';
import { MATERIALS } from '../packages/kernel/src/occt/checks.js';
import { TAG_TINT } from '../packages/core/src/assembly.js';
import { layoutPlate } from './src/export-3mf.js';
import { withTokens, themeCss, manifestWithTokens, bedSize, plateSize, DEFAULT_DENSITY, DENSITY, BED_NAME, num, rgbOf } from '../packages/core/src/tokens.js';

const FORGE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(FORGE, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(REPO, p), 'utf8'));
const MACHINES = readJson('packages/tokens/machines.json'), THEME = readJson('packages/tokens/theme.json');
const M0 = MACHINES.machines.find((m) => m.id === MACHINES.default_machine);
const BED = [M0.bed_x_mm, M0.bed_y_mm, M0.build_z_mm];
const MAT = Object.fromEntries(MACHINES.materials.map((m) => [m.id, m.density_g_cm3]));

// ── part 1: Forge's values are the tokens

test('the default machine and material come from machines.json', () => {
  assert.ok(M0, 'machines.json names a default machine that it lists');
  assert.deepEqual(bedSize(), BED); assert.deepEqual(plateSize(), BED.slice(0, 2)); assert.equal(BED_NAME, M0.short_name);
  const a = bedSize(); a[0] = 1; assert.deepEqual(bedSize(), BED, 'each call gives a fresh array, so a caller cannot change the default');
  assert.equal(DEFAULT_DENSITY, MAT[MACHINES.default_material]); assert.deepEqual({ ...DENSITY }, MAT);
});

test('a new project and an old project without settings get the token bed and density', () => {
  const p = emptyProject();
  assert.deepEqual(p.settings.printVolume, BED); assert.equal(p.settings.density, MAT.pla);
  const old = migrate({ v: 2, name: 'old', params: [], features: [], assets: {}, bodies: {} });
  assert.deepEqual(old.settings.printVolume, BED); assert.equal(old.settings.density, MAT.pla);
  const own = migrate({ v: 2, name: 'own', params: [], features: [], assets: {}, bodies: {}, settings: { printVolume: [256, 256, 256], density: 1.25 } });
  assert.deepEqual(own.settings.printVolume, [256, 256, 256], 'a project that names its own bed keeps it'); assert.equal(own.settings.density, 1.25);
});

test('the B-rep mass metrics, the 3MF plate and the tag tints read the tokens', () => {
  assert.deepEqual({ ...MATERIALS }, { pla: MAT.pla, petg: MAT.petg });
  const lay = layoutPlate([{ name: 'wide', size: [BED[0] + 10, 10, 10] }, { name: 'small', size: [10, 10, 10] }]); // the default plate is the token bed
  assert.deepEqual(lay.over, ['wide']); assert.ok(lay.at.small);
  assert.deepEqual(layoutPlate([{ name: 'edge', size: [BED[0] - 6, 10, 10] }]).over, [], 'a body as wide as the token plate less both margins fits');
  const roles = { '': 'dim', board: 'c-all', component: 'c-xf', keepout: 'c-cut', keep: 'c-ref', case: 'c-case', hover: 'acc' };
  for (const theme of ['dark', 'light']) for (const [tag, role] of Object.entries(roles)) assert.equal(TAG_TINT[theme][tag], THEME.ui[theme][role], `${theme} ${tag || 'untagged'}`);
});

test('the built page declares every UI role and palette colour from theme.json, in both themes', () => {
  const html = withTokens(fs.readFileSync(path.join(FORGE, 'index.src.html'), 'utf8'));
  const root = html.match(/:root\{([^}]*)\}/)[1], light = html.match(/body\.light\{([^}]*)\}/)[1];
  const tok = (block, name) => (block.match(new RegExp(`(?:^|;)--${name}:([^;]+);`)) || [])[1];
  for (const [k, v] of Object.entries(THEME.ui.dark)) assert.equal(tok(root, k), v, `dark --${k}`);
  for (const [k, v] of Object.entries(THEME.ui.light)) assert.equal(tok(light, k), v, `light --${k}`);
  for (const [k, v] of Object.entries(THEME.palette)) { assert.equal(tok(root, 'pal-' + k), v, `--pal-${k}`); assert.equal(tok(root, `pal-${k}-rgb`), rgbOf(v)); }
  assert.deepEqual(Object.keys(THEME.ui.dark).sort(), Object.keys(THEME.ui.light).sort(), 'both themes have the same roles');
  assert.ok(html.includes(`<meta name="theme-color" content="${THEME.ui.dark.ground}" media="(prefers-color-scheme: dark)">`));
  assert.ok(html.includes(`<meta name="theme-color" content="${THEME.ui.light.ground}" media="(prefers-color-scheme: light)">`));
  assert.ok(!html.includes('@alloy-tokens') && !html.includes('@alloy-theme-meta'), 'both markers replaced');
  const timing = withTokens(fs.readFileSync(path.join(FORGE, 'tools/timing/index.html'), 'utf8'));
  assert.ok(timing.includes(themeCss()), 'the timing page gets the same tokens');
  assert.throws(() => withTokens('<html></html>'), /markers missing/, 'a page without the markers is an error, not a page with no theme');
});

test('every pal-* and role variable the CSS uses exists in theme.json (a typo would silently draw nothing)', () => {
  const names = new Set([...Object.keys(THEME.ui.dark).flatMap((k) => [k, k + '-rgb']), ...Object.keys(THEME.palette).flatMap((k) => ['pal-' + k, `pal-${k}-rgb`])]);
  for (const f of sourceFiles()) {
    const s = fs.readFileSync(path.join(FORGE, f), 'utf8');
    for (const m of s.matchAll(/var\(--(pal-[\w-]+)/g)) assert.ok(names.has(m[1]), `${f}: --${m[1]} is not in theme.json`);
    for (const m of s.matchAll(/var\(--([\w-]+-rgb)\b/g)) assert.ok(names.has(m[1]), `${f}: --${m[1]} is not in theme.json`);
    for (const m of s.matchAll(/\bpal\('([\w-]+)'\)/g)) assert.ok(THEME.palette[m[1]], `${f}: pal('${m[1]}') is not in theme.json`);
    for (const m of s.matchAll(/\bVC\.(\w+)/g)) assert.ok(THEME.viewport.fixed[m[1]], `${f}: viewport colour ${m[1]} is not in theme.json`);
  }
});

test('files that cannot import JSON hold the token values: the manifest, the Capacitor shell and the density tip', () => {
  const man = manifestWithTokens(JSON.parse(fs.readFileSync(path.join(FORGE, 'brand/manifest.webmanifest'), 'utf8')));
  assert.equal(man.theme_color, THEME.ui.dark.ground); assert.equal(man.background_color, THEME.ui.dark.ground);
  const cap = JSON.parse(fs.readFileSync(path.join(FORGE, 'capacitor.config.json'), 'utf8'));
  const caps = [cap.ios.backgroundColor, cap.android.backgroundColor, cap.plugins.SplashScreen.backgroundColor, cap.plugins.StatusBar.backgroundColor];
  for (const c of caps) assert.equal(c, THEME.ui.dark.ground, 'capacitor.config.json is read by the Capacitor CLI as plain JSON, so it is checked here');
  const tip = fs.readFileSync(path.join(FORGE, 'index.src.html'), 'utf8').match(/title="Used for bodies with no material set\. PLA about ([\d.]+), PETG about ([\d.]+)\."/);
  assert.ok(tip, 'the density tip is there'); assert.equal(+tip[1], MAT.pla); assert.equal(+tip[2], MAT.petg);
});

test('the token densities are the Slicer profile values they cite (the source of truth)', () => {
  for (const m of MACHINES.materials) {
    const prof = readJson(m.source.profile), v = m.source.field.split('.').reduce((o, k) => o && o[k], prof);
    assert.equal(+v, m.density_g_cm3, `${m.id}: ${m.source.profile} ${m.source.field}`);
  }
});

// ── part 2: no literal copies in Forge's source

// Files that keep colour literals of their own, and why. Nothing else in the scan may hold one.
const EXEMPT = {
  'src/report-html.js': 'the downloadable report is its own printed document with a fixed light paper palette, not the app theme',
  'src/render/prompt.js': 'colour words sent to the image model as finish suggestions; content, not theme',
  '../packages/core/src/ext/api-spec.js': 'an example value in the extension API reference',
};
function sourceFiles() {
  const out = ['index.src.html', 'tools/timing/index.html', 'build.mjs', 'brand/manifest.webmanifest'];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(FORGE, d), { withFileTypes: true })) { const p = d + '/' + e.name; if (e.isDirectory()) walk(p); else if (/\.(m?js|html|css|json)$/.test(e.name)) out.push(p); } };
  walk('src'); walk('templates'); walk('cli');
  walk('../packages/core/src'); walk('../packages/core/templates'); walk('../packages/kernel/src'); // the shared core and kernel that Forge's sources moved into (CC-11)
  return out.filter((f) => !/^(templates|cli|\.\.\/packages\/core\/templates)\/.*\.json$/.test(f) && !/\.test\.mjs$/.test(f)); // template data (demo.json) is a saved design document, not code
}
const NEUTRAL = new Set(['0,0,0', '255,255,255']);
const hex6 = (h) => { h = h.toLowerCase(); return h.length === 3 ? [...h].map((c) => c + c).join('') : h; };
const tripOf = (h) => { const n = parseInt(hex6(h), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };
const BEDS = MACHINES.machines.flatMap((m) => [[m.bed_x_mm, m.bed_y_mm, m.build_z_mm], [m.bed_x_mm, m.bed_y_mm]]);
const DENS = MACHINES.materials.map((m) => m.density_g_cm3);

/** Every literal in one file's text that should come from the tokens: [{ kind, text, line }]. */
export function literalsIn(text) {
  const found = [], line = (i) => text.slice(0, i).split('\n').length;
  const add = (kind, m) => found.push({ kind, text: m[0], line: line(m.index) });
  for (const m of text.matchAll(/(?<![\w.&$])#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w(-])/g)) if (!NEUTRAL.has(tripOf(m[1]))) add('colour', m); // #rgb / #rrggbb (not this.#field or &#123;)
  for (const m of text.matchAll(/\b0x([0-9a-fA-F]{6})\b/g)) if (!NEUTRAL.has(tripOf(m[1]))) add('colour', m); // three.js 0xrrggbb
  for (const m of text.matchAll(/rgba?\(\s*(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})/g)) if (!NEUTRAL.has(`${+m[1]},${+m[2]},${+m[3]}`)) add('colour', m); // rgb(r,g,b) and rgb(r g b)
  for (const m of text.matchAll(/\bhsla?\(/g)) add('colour', m);
  for (const m of text.matchAll(/(?:\bfill\(|\b(?:bed|plate|printVol\w*|build_?z\w*)\s*[:=]\s*)(\d{2,3})\b/gi)) if (BEDS.flat().includes(+m[1])) add('bed', m); // bed = 180, fill(180)
  for (const m of text.matchAll(/(?:--[\w-]+:\s*|var\(--[\w-]+,\s*)(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*[;})]/g)) if (!NEUTRAL.has(`${+m[1]},${+m[2]},${+m[3]}`)) add('colour', m); // --x:r,g,b for rgba(var(--x),a)
  for (const b of BEDS) for (const m of text.matchAll(new RegExp(`\\[\\s*${b.map((v) => String(+v).replace('.', '\\.') + '(?:\\.0+)?').join('\\s*,\\s*')}\\s*\\]`, 'g'))) add('bed', m);
  for (const m of text.matchAll(/\b(?:density|dens)\b\)*\s*(?:[:=]|\|\||\?\?)\s*(?:[^\n;,]{0,60}?(?:\|\||\?\?)\s*)?(\d+\.\d+)\b/g)) add('density', m); // density: 1.24, dens = x || 1.24, ...density) || 1.24
  for (const m of text.matchAll(/\b(?:pla|petg)\s*:\s*(\d+\.\d+)\b/gi)) if (DENS.includes(+m[1]) || (+m[1] > 0.9 && +m[1] < 1.6)) add('density', m);
  for (const n of MACHINES.machines.flatMap((m) => [m.name, m.short_name])) for (const m of text.matchAll(new RegExp(`(['"\`])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`, 'g'))) add('machine name', m);
  const roles = Object.keys(THEME.ui.dark).map((k) => k.replace(/[-]/g, '\\-')).join('|');
  for (const m of text.matchAll(new RegExp(`(?<![\\w-])--(?:${roles}|pal-[\\w-]+):`, 'g'))) add('token declaration', m); // only tokens.js declares them
  return found;
}

test('the literal finder catches every kind of copy (it is what the next test relies on)', () => {
  const bad = ["printVolume: [180, 180, 180]", "plate = [180, 180]", "[256,256,250]", "density: 1.24", "dens = p.density || 1.26", "settings.density) || 1.24",
    "export const MATERIALS = { pla: 1.24, petg: 1.27 }", "color:#8ff0c4;", "background:#10161a}", "color:#111;", "rgba(143,240,196,.2)", "rgb(13, 18, 21)", "rgb(143 240 196 / .2)", "rgba(143, 240,196,.1)", "hsl(150 70% 75%)", "const bed = 180", "Array(3).fill(180)", "new THREE.Color(0x8ff0c4)",
    "'#e5484d'", "--ls-glow:143,240,196;", "var(--ls-glow,143,240,196)", "bedName || 'A1 mini'", ":root{--acc:#123456}", "body.light{--ink:red}", "--pal-mint:#8ff0c4;"];
  for (const s of bad) assert.ok(literalsIn(s).length, `should be caught: ${s}`);
  const fine = ['color:#fff', 'background:#000', 'rgba(0,0,0,.3)', 'rgba(255,255,255,.05)', 'rgb(0 0 0 / .4)', 'sizes="180x180"', 'this.#add(pkg)', '&#123;', '#selbar{display:flex}', 'var(--pal-mint)', 'rgba(var(--pal-mint-rgb),.2)',
    'const DIR = [180, 0, 0]', 'rotate(180deg)', '0xffffff', 'color: var(--acc)', '--hit:32px', 'opacity: 1.25', 'x.lineWidth = 1.24', 'o.textureDensity = 1.6'];
  for (const s of fine) assert.deepEqual(literalsIn(s), [], `should not be caught: ${s}`);
});

test('Forge keeps no literal bed size, density or theme colour outside packages/tokens', () => {
  const hits = [];
  for (const f of sourceFiles()) {
    if (EXEMPT[f]) continue;
    for (const h of literalsIn(fs.readFileSync(path.join(FORGE, f), 'utf8'))) hits.push(`${f}:${h.line} ${h.kind} ${h.text}`);
  }
  assert.deepEqual(hits, [], 'read these from packages/core/src/tokens.js (packages/tokens) instead:\n' + hits.join('\n'));
  for (const f of Object.keys(EXEMPT)) assert.ok(fs.existsSync(path.join(FORGE, f)), `exempt file ${f} still exists (drop it from EXEMPT if not)`);
});

test('three.js and canvas helpers convert the tokens exactly', () => {
  assert.equal(num('#8ff0c4'), 0x8ff0c4); assert.equal(rgbOf('#0e1215'), '14,18,21'); assert.throws(() => num('#fff'), /#rrggbb/);
  for (const v of [...Object.values(THEME.palette), ...Object.values(THEME.viewport.fixed), ...Object.values(THEME.viewport.axes), ...THEME.viewport.body_palette]) assert.match(v, /^#[0-9a-f]{6}$/, v);
});
