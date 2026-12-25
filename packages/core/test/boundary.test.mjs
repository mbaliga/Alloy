// CORE-3 (CC-11) and CORE-split: the boundaries between Forge and the shared packages, read from the source (a static import-graph check, no imports run).
//   node --test packages/core/test/boundary.test.mjs
// 1. packages/core imports only itself and packages/tokens: never Forge, never the kernel package, never three.js or another view library.
// 2. packages/kernel imports only itself, packages/core and packages/tokens, and of three.js only the math (no controls, no renderer).
// 3. Neither package builds UI: no DOM element is made or looked up, except in the files named in DOM_GLUE, each with its reason.
// 4. Forge does not grow a copy of a moved module back: no file under forge/src (or forge/templates, forge/analysis/shared) sits at the
//    path a package module came from, and no file there has the same text as a package module.
// 5. The model connection (packages/core/src/models.js) reaches no enclosure code: its import closure is a short named list, so Plan, Build
//    and Draft can use it without Forge's prompts, document or template. Plan and Build take it from there, not from ai.js.
// 6. packages/doc imports nothing outside itself (no other package, no Forge, no third-party or node: module in its source).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CORE = path.join(REPO, 'packages/core'), KERNEL = path.join(REPO, 'packages/kernel'), TOKENS = path.join(REPO, 'packages/tokens'), FORGE = path.join(REPO, 'forge');
const inside = (f, dir) => f === dir || f.startsWith(dir + path.sep);
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' || e.name === 'test' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
const code = (f) => walk(f).filter((x) => /\.m?js$/.test(x));
const rel = (f) => path.relative(REPO, f).split(path.sep).join('/');
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/** Every import of a file: static, re-export and dynamic with a literal specifier. */
export function importsOf(text) {
  const out = [], re = /(?:(?<![\w.$])(?:import|export)\s*(?:[\w*{}\s,$]+?\s*from\s*)?|(?<![\w.$])import\(\s*)(['"])([^'"\n]+)\1/g;
  for (const m of noComments(text).matchAll(re)) if (/^(\.{1,2}\/|node:|(@[\w.-]+\/)?[\w.-]+(\/[\w.\/-]+)?$)/.test(m[2])) out.push(m[2]); // a module path, not words in a string that happen to follow "from"
  return out;
}
/** [{ file, spec, target? }] for every import of every file under dir. target is the resolved path of a relative import. */
function edges(dir) {
  return code(dir).flatMap((f) => importsOf(fs.readFileSync(f, 'utf8')).map((spec) => (spec.startsWith('.') ? { file: f, spec, target: path.resolve(path.dirname(f), spec.replace(/[?#].*$/, '')) } : { file: f, spec })));
}

// Third-party packages each package may import (Forge installs them; see forge/tools/link-packages.mjs). Anything else, three.js's
// examples (controls, loaders, environments) included, is view code or a new dependency and stays out.
const CORE_BARE = new Set(['d3-delaunay']);
const KERNEL_BARE = new Set(['three', 'replicad']);
// Files that touch the page, and why each is not UI: nothing else in the packages may.
const DOM_GLUE = {
  'packages/core/src/io.js': 'loads the STEP reader (occt-import-js) on first use by adding its script tag; browser only, never on import',
  'packages/core/src/native.js': 'marks the page as running inside the Android or iOS shell; the window is passed in and the call is Forge main.js',
  'packages/core/src/models.js': 'asks for the host sample model (window.claude) when the page is hosted where one exists; guarded, returns null elsewhere',
};
const DOM = /(?<![\w.$])document\.|(?<![\w.$])window\.|\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML|querySelector|getElementById|createElement\(|appendChild\(|\.classList\b|\.style\.|getComputedStyle|requestAnimationFrame|customElements|\blocalStorage\b|\bsessionStorage\b/;

test('the import scanner sees every kind of import (the checks below rely on it)', () => {
  const s = "import a from './a.js';\nimport { b,\n c } from \"../b.js\";\nexport * from './c.js';\nexport { d } from './d.js';\nimport './e.js';\nconst f = await import('./f.js');\nimport g from 'three';\n// import h from './comment.js';\nimport j from './j.json' with { type: 'json' };";
  assert.deepEqual(importsOf(s), ['./a.js', '../b.js', './c.js', './d.js', './e.js', './f.js', 'three', './j.json']);
});

test('packages/core imports only itself and packages/tokens (no Forge, no kernel, no view code)', () => {
  const bad = [];
  for (const e of edges(CORE)) {
    if (e.target) { if (!(inside(e.target, CORE) || inside(e.target, TOKENS))) bad.push(`${rel(e.file)} imports ${e.spec} (${rel(e.target)})`); else if (!fs.existsSync(e.target)) bad.push(`${rel(e.file)} imports missing ${e.spec}`); }
    else if (!e.spec.startsWith('node:') && !CORE_BARE.has(e.spec)) bad.push(`${rel(e.file)} imports package ${e.spec}`);
  }
  assert.deepEqual(bad, []);
  assert.ok(code(CORE).length > 60, 'the scan read the package');
});

test('packages/kernel imports only itself, packages/core and packages/tokens, and of three.js only the math', () => {
  const bad = [];
  for (const e of edges(KERNEL)) {
    if (e.target) { if (!(inside(e.target, KERNEL) || inside(e.target, CORE) || inside(e.target, TOKENS))) bad.push(`${rel(e.file)} imports ${e.spec} (${rel(e.target)})`); else if (!fs.existsSync(e.target)) bad.push(`${rel(e.file)} imports missing ${e.spec}`); }
    else if (!e.spec.startsWith('node:') && !KERNEL_BARE.has(e.spec)) bad.push(`${rel(e.file)} imports package ${e.spec}`);
  }
  assert.deepEqual(bad, []);
  for (const f of code(KERNEL)) for (const m of noComments(fs.readFileSync(f, 'utf8')).matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]three['"]/g)) {
    const names = m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    for (const n of names) assert.ok(['ShapeUtils', 'Vector2', 'Vector3', 'Matrix4', 'Quaternion', 'Box3', 'MathUtils', 'Earcut'].includes(n), `${rel(f)} takes ${n} from three.js: only the math belongs in the kernel`);
  }
  assert.ok(!code(KERNEL).some((f) => /import\s+\*\s+as\s+\w+\s+from\s*['"]three['"]/.test(fs.readFileSync(f, 'utf8'))), 'no whole-three.js import in the kernel');
});

test('neither package builds UI: no DOM use outside the named glue files', () => {
  const bad = [];
  for (const f of [...code(CORE), ...code(KERNEL)]) {
    if (DOM_GLUE[rel(f)]) continue;
    noComments(fs.readFileSync(f, 'utf8')).split('\n').forEach((l, i) => { if (DOM.test(l.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""'))) bad.push(`${rel(f)}:${i + 1} ${l.trim().slice(0, 100)}`); });
  }
  assert.deepEqual(bad, [], 'UI code belongs in forge/src');
  for (const f of Object.keys(DOM_GLUE)) assert.ok(fs.existsSync(path.join(REPO, f)), `${f} is still there (drop it from DOM_GLUE if not)`);
  assert.ok(DOM.test('document.createElement("div")') && DOM.test('el.innerHTML = x') && DOM.test('b.classList.add(1)') && !DOM.test('const docs = 1; // a document') && !DOM.test('spec.texture.window = w'), 'the DOM pattern catches page use');
});

// Where each package folder came from in Forge (CC-11 kept the paths below these roots; src/occt/plain.js became core/src/plain.js).
const ORIGINS = [
  [path.join(CORE, 'src'), path.join(FORGE, 'src')],
  [path.join(CORE, 'templates'), path.join(FORGE, 'templates')],
  [path.join(CORE, 'analysis'), path.join(FORGE, 'analysis')],
  [path.join(KERNEL, 'src'), path.join(FORGE, 'src')],
];
test('Forge has not grown a copy of a moved module back (same path or same text)', () => {
  const back = [];
  for (const [pkg, forge] of ORIGINS) for (const f of walk(pkg)) { const old = path.join(forge, path.relative(pkg, f)); if (fs.existsSync(old)) back.push(`${rel(old)} (moved to ${rel(f)})`); }
  if (fs.existsSync(path.join(FORGE, 'src/occt/plain.js'))) back.push('forge/src/occt/plain.js (moved to packages/core/src/plain.js)');
  const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const pkgHashes = new Map([...walk(CORE), ...walk(KERNEL)].filter((f) => /\.(m?js|json)$/.test(f) && !/package\.json$/.test(f)).map((f) => [hash(f), f]));
  for (const f of [...walk(path.join(FORGE, 'src')), ...walk(path.join(FORGE, 'templates')), ...walk(path.join(FORGE, 'analysis/shared'))].filter((x) => /\.(m?js|json)$/.test(x))) {
    const twin = pkgHashes.get(hash(f)); if (twin) back.push(`${rel(f)} is a copy of ${rel(twin)}`);
  }
  assert.deepEqual(back, [], 'import the package module instead of keeping a copy in Forge');
  assert.ok(walk(path.join(CORE, 'src')).length > 40 && walk(path.join(KERNEL, 'src')).length > 10, 'the packages hold the moved modules');
});

test('Forge imports the packages by relative path, so it builds and tests from forge/ alone', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(FORGE, 'package.json'), 'utf8'));
  for (const k of ['dependencies', 'devDependencies']) for (const [n, v] of Object.entries(pkg[k] || {})) assert.ok(!/^(workspace:|file:|link:)/.test(String(v)) && !n.startsWith('@alloy/'), `${n}: Forge must not need a root install for the packages`);
  const root = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  assert.ok(!(root.workspaces || []).includes('forge'), 'forge is not a root workspace (npm would then install it from the root, which Vercel and CI do not do)');
  for (const s of ['postinstall', 'pretest', 'prebuild']) assert.match(pkg.scripts[s], /link-packages\.mjs/, `${s} makes packages/node_modules`);
  assert.match(fs.readFileSync(path.join(FORGE, 'build.mjs'), 'utf8'), /nodePaths/, 'the bundles resolve the packages\' third-party imports from forge/node_modules');
});

/** Every file reachable from `entry` by relative imports (bare and node: imports are listed apart). */
export function closureOf(entry) {
  const seen = new Set(), bare = new Set(), todo = [path.resolve(entry)];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    if (!/\.m?js$/.test(f) || !fs.existsSync(f)) continue;
    for (const spec of importsOf(fs.readFileSync(f, 'utf8'))) { if (spec.startsWith('.')) todo.push(path.resolve(path.dirname(f), spec.replace(/[?#].*$/, ''))); else bare.add(spec); }
  }
  return { files: [...seen].map(rel).sort(), bare: [...bare].sort() };
}
// The whole closure of the model connection. Adding a file here is a decision: it must be provider plumbing, never enclosure code.
const MODELS_CLOSURE = ['packages/core/src/device-model.js', 'packages/core/src/model-images.js', 'packages/core/src/models.js', 'packages/core/src/native.js'];
const ENCLOSURE = /packages\/core\/(src\/(model|ai|device|organic-ai|organic|meaning-types|part-[\w-]+|port-[\w-]+|vents|keep-region|enclosure-stations|assembly[\w-]*|clamshell-design|snap-design|slide-design|compact)\.js|src\/ext\/|src\/analysis\/|templates\/|analysis\/)/;
test('the model connection (models.js) reaches no enclosure code, so Plan, Build and Draft can use it without Forge', () => {
  const c = closureOf(path.join(CORE, 'src/models.js'));
  assert.deepEqual(c.files.filter((f) => ENCLOSURE.test(f)), [], 'models.js must not import the document, the prompts or the template');
  assert.deepEqual(c.files, MODELS_CLOSURE, 'the import closure of models.js is exactly the named provider plumbing');
  assert.deepEqual(c.bare, [], 'no third-party module');
  const forge = closureOf(path.join(CORE, 'src/ai.js'));
  assert.ok(forge.files.some((f) => ENCLOSURE.test(f)) && forge.files.includes('packages/core/src/models.js'), 'the check can see enclosure code (ai.js has it) and ai.js builds on models.js');
  for (const f of ['packages/core/src/model.js', 'packages/core/templates/pcb-enclosure/index.js', 'packages/core/src/organic-ai.js', 'packages/core/src/ext/templates.js', 'packages/core/src/meaning-types.js']) assert.ok(ENCLOSURE.test(f), `${f} counts as enclosure code`);
});

test('Plan and Build take the model connection from models.js, not from Forge\'s ai.js', () => {
  const bad = [];
  for (const app of ['plan', 'alloy-build']) for (const e of edges(path.join(REPO, app, 'src'))) if (e.target && rel(e.target) === 'packages/core/src/ai.js') bad.push(`${rel(e.file)} imports ${e.spec}`);
  assert.deepEqual(bad, []);
});

test('packages/doc imports nothing outside itself', () => {
  const DOC = path.join(REPO, 'packages/doc'), bad = [];
  for (const e of edges(DOC)) {
    if (e.target) { if (!inside(e.target, DOC)) bad.push(`${rel(e.file)} imports ${e.spec} (${rel(e.target)})`); else if (!fs.existsSync(e.target)) bad.push(`${rel(e.file)} imports missing ${e.spec}`); }
    else bad.push(`${rel(e.file)} imports package ${e.spec}`);
  }
  assert.deepEqual(bad, [], 'packages/doc is dependency-free: no other package, no Forge, no third-party or node: module');
  assert.ok(code(DOC).length >= 1, 'the scan read packages/doc');
  for (const f of code(DOC)) assert.ok(!DOM.test(noComments(fs.readFileSync(f, 'utf8'))), `${rel(f)} touches the page`);
});
