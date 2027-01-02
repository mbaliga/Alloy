// Builds dist/: index.html (the app in one file, with its worker and the sample district), cities.txt, and what makes it an app to install
// that opens without a connection (packages/pwa): the icons, the manifest and the service worker. No network at run time
// beyond the map servers and the AI provider the user picks. cities.txt is the city list, fetched when the first page opens.
// `--pack folder` adds a city pack (tools/make-city.mjs); with `--only` the page asks no map server at all, for places where it may not.
// `node build.mjs --area file.json "Name" "About"` adds a private area to the start list.
import { build } from 'esbuild';
import fs from 'node:fs';
import { withTokens, manifestWithTokens } from '../packages/core/src/tokens.js';
import { writeServiceWorker } from '../packages/pwa/tools/service-worker.mjs';
const out = process.env.OUT || 'dist', A = process.argv.slice(2); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const nodeStub = { name: 'stub', setup(b) { b.onResolve({ filter: /^(node:|d3-delaunay$)/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const createRequire=()=>()=>{};export const Delaunay=null;export default {};', loader: 'js' })); } }; // the Forge enclosure template in packages/core names d3-delaunay; Plan never reaches it
const js = async (entry) => (await build({ entryPoints: [entry], bundle: true, format: 'iife', minify: true, write: false, target: 'es2022', platform: 'browser', plugins: [nodeStub], nodePaths: ['node_modules'], loader: { '.png': 'dataurl' }, legalComments: 'none', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const [app, worker] = await Promise.all([js('src/ui/main.js'), js('src/worker.js')]);
const b64 = (f, t) => `data:${t};base64,${fs.readFileSync(f).toString('base64')}`, safe = (s) => s.replace(/</g, '\\u003c');
const samples = [{ name: 'Sample district', about: 'An invented neighbourhood with a lake, a market and a metro stop', invented: true, data: JSON.parse(fs.readFileSync('samples/sample-district.json', 'utf8')) }];
for (let i; (i = A.indexOf('--area')) >= 0; A.splice(i, 4)) samples[process.env.FIRST ? 'unshift' : 'push']({ name: A[i + 2], about: A[i + 3], data: JSON.parse(fs.readFileSync(A[i + 1], 'utf8')) });
const lic = ['leaflet', 'three'].map((n) => `${n}\n\n${fs.readFileSync(`node_modules/${n}/LICENSE`, 'utf8')}`).join('\n\n'); // both licences ask for their text in every copy
const pack = A.includes('--pack') ? A[A.indexOf('--pack') + 1] : null;
const fill = { '/*@leaflet*/': fs.readFileSync('node_modules/leaflet/dist/leaflet.css', 'utf8').replace(/url\([^)]*\)/g, 'none'), '<!--@logo-->': b64('../forge/brand/alloy-logo.png', 'image/png'), '<!--@head-->': `${pack ? `<meta name="alloy-city-pack" content="city"${A.includes('--only') ? ' data-only' : ''}>` : ''}<link rel="icon" href="${b64('../forge/brand/favicon-32.png', 'image/png')}">`, '<!--@app-->': `<script type="application/json" id="samples">${safe(JSON.stringify(samples))}</script>\n<script type="text/plain" id="worker-src">${worker}</script>\n<script type="text/plain" id="licences">${safe(lic)}</script>\n<script>/* Alloy Plan, Copyright 2026 Madhav Baliga. Includes Leaflet (BSD-2-Clause) and three.js (MIT); their licences are in #licences above */\n${app}</script>` };
let html = withTokens(fs.readFileSync('index.src.html', 'utf8')); for (const [k, v] of Object.entries(fill)) { if (!html.includes(k)) throw new Error('marker missing: ' + k); html = html.replace(k, () => v); }
fs.writeFileSync(`${out}/index.html`, html); console.log(`${out}/index.html ${(html.length / 1048576).toFixed(2)} MB (app ${(app.length / 1024).toFixed(0)} KB, worker ${(worker.length / 1024).toFixed(0)} KB)`);
fs.copyFileSync('data/cities.txt', `${out}/cities.txt`); const only = A.includes('--only'), city = () => pack && fs.cpSync(pack, `${out}/city`, { recursive: true });
// The manifest's id and the name given to the service worker never change: each would make a second app on every device. The worker lists every
// file that is there when it is written, and keeps those: a city pack only where the page may ask nobody else for its map.
for (const f of ['favicon-32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) fs.copyFileSync('../forge/brand/' + f, `${out}/${f}`);
fs.writeFileSync(`${out}/manifest.webmanifest`, JSON.stringify(manifestWithTokens(JSON.parse(fs.readFileSync('brand/manifest.webmanifest', 'utf8'))), null, 2) + '\n');
if (only) city(); const sw = writeServiceWorker(out, { app: 'alloy-plan' }); console.log(`${out}/sw.js: ${sw.files.length} files, ${(sw.bytes / 1048576).toFixed(2)} MB, version ${sw.version}`); if (!only) city();
