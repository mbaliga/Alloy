import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';
// Third-party imports of the shared packages (packages/core, packages/kernel: three, d3-delaunay, replicad) resolve from Forge's own install,
// so Forge builds from forge/ alone (Vercel's Root Directory, CI) without an install at the repository root. See tools/link-packages.mjs.
const nodePaths = [path.resolve('node_modules')];
fs.rmSync('dist', { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); fs.mkdirSync('dist', { recursive: true }); // recursive: no error if dist came back between the two (a watcher, an editor or a parallel build)
const stub={name:'node-stub',setup(b){b.onResolve({filter:/^node:/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const createRequire=()=>()=>{};export default {};',loader:'js'}));}};
await build({plugins:[stub], nodePaths,
  entryPoints: ['src/main.js'], bundle: true, format: 'iife', outfile: 'dist/app.js', minify: true,
  loader: { '.wasm': 'binary' }, target: 'es2020', platform: 'browser',
  define: { 'import.meta.url': '__iu', 'process.env.NODE_ENV': '"production"' }, logLevel: 'info',
  banner: { js: 'var __iu=location.href;/* Alloy Forge — Copyright 2026 Madhav Baliga, Alloy Paid Commercial Licence. three.js (MIT), Manifold (Apache-2.0), occt-import-js (LGPL-2.1), replicad (MIT, worker only). The OCCT B-rep kernel is a separate worker (occt-worker.js) + occt/*.wasm, loaded only on first use. */' },
});
// OCCT B-rep kernel worker. replicad (MIT) is bundled into the worker; the Open CASCADE build (LGPL-2.1) stays a separate,
// replaceable glue .js + .wasm pair under dist/occt/, loaded by the worker at runtime and only when a document uses the kernel.
await build({ entryPoints: ['../packages/kernel/src/occt/worker.js'], nodePaths, bundle: true, format: 'iife', outfile: 'dist/occt-worker.js', minify: true, target: 'es2020', platform: 'browser', logLevel: 'info',
  banner: { js: '/* Alloy Forge OCCT worker — Alloy Paid Commercial Licence. replicad (MIT), d3-delaunay (ISC). Open CASCADE loads from occt/ at runtime (LGPL-2.1). */' } });
fs.mkdirSync('dist/occt', { recursive: true });
for (const f of ['replicad_single.js', 'replicad_single.wasm']) fs.copyFileSync('node_modules/replicad-opencascadejs/dist/' + f, 'dist/occt/' + f);
fs.copyFileSync('node_modules/replicad-opencascadejs/LICENSE', 'dist/occt/LICENSE.replicad-opencascadejs.txt');
// the shared tokens (packages/tokens, MIT): theme CSS and the theme-color meta go into the page, the ground colour into the manifest
const { withTokens, manifestWithTokens } = await import('../packages/core/src/tokens.js');
fs.writeFileSync('dist/index.html', withTokens(fs.readFileSync('index.src.html', 'utf8')));
// E9 one-tap timing page (tools/timing): dist/timing.html + timing.js, the same kernel worker and thermal-3d package the app runs; sends nothing
await build({ entryPoints: ['tools/timing/page.js'], nodePaths, bundle: true, format: 'iife', outfile: 'dist/timing.js', minify: true, target: 'es2020', platform: 'browser', logLevel: 'info' });
fs.writeFileSync('dist/timing.html', withTokens(fs.readFileSync('tools/timing/index.html', 'utf8')));
// brand files (the Alloy wordmark, 32 px favicon, 192 and 512 px icons, 180 px apple-touch icon on the Forge ground) and the web app manifest
for (const f of ['alloy-logo.png', 'favicon-32.png', 'icon-192.png', 'apple-touch-icon.png', 'icon-512.png', 'icon-maskable-512.png']) fs.copyFileSync('brand/' + f, 'dist/' + f);
fs.writeFileSync('dist/manifest.webmanifest', JSON.stringify(manifestWithTokens(JSON.parse(fs.readFileSync('brand/manifest.webmanifest', 'utf8'))), null, 2) + '\n');
// sample extension packages (own work, Alloy Paid Commercial Licence) so Settings > Extensions can install them same-origin
const { packDir } = await import('./tools/pack-ext.mjs');
fs.mkdirSync('dist/ext-samples', { recursive: true });
{ const { bundle: bundleExt, TARGETS: EXT_TARGETS } = await import('./tools/bundle-ext.mjs'); // examples/ext/thermal-3d/main.js is generated from analysis/voxel-core and analysis/thermal-3d
  for (const n of Object.keys(EXT_TARGETS)) fs.writeFileSync(EXT_TARGETS[n].out, bundleExt(n)); }
for (const d of ['sample-rib', 'sample-probe', 'sample-mass', 'thermal-estimate', 'joint-creep', 'fatigue', 'modal', 'shock', 'thermal-3d', 'structural', 'airflow', 'runner', 'component-library', 'din-rail', 'wall-mount', 'desk-stand', 'style-workshop']) fs.writeFileSync(`dist/ext-samples/${d}.alloyext`, await packDir(`examples/ext/${d}`));
fs.copyFileSync('src/step-worker.js', 'dist/step-worker.js'); // reads STEP files off the main thread
for (const f of ['occt-import-js.js', 'occt-import-js.wasm']) fs.copyFileSync('node_modules/occt-import-js/dist/' + f, 'dist/' + f);
fs.copyFileSync('node_modules/occt-import-js/dist/license.occt-import-js.txt', 'dist/LICENSE.occt-import-js.txt');
// the service worker: every file above (and so everything the app loads lazily) is listed from dist/ itself, with a version hash
{ const { writeServiceWorker } = await import('../packages/pwa/tools/service-worker.mjs'); const m = writeServiceWorker('dist', { app: 'alloy-forge' }); console.log(`sw.js: ${m.files.length} files, ${(m.bytes / 1048576).toFixed(1)} MB, version ${m.version}`); }
// Cloudflare Workers static assets read _headers from the asset directory. It is copied last so the service worker's file list above does not include it.
fs.copyFileSync('cloudflare/_headers', 'dist/_headers');
const walk = (d) => fs.readdirSync(d).flatMap((f) => (fs.statSync(d + '/' + f).isDirectory() ? walk(d + '/' + f) : [d + '/' + f]));
console.log(walk('dist').map((f) => f.slice(5) + ' ' + (fs.statSync(f).size / 1024).toFixed(0) + 'KB').join('\n'));
