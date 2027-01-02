// Builds dist/index.html: Alloy Draft in one file, with its logo and the shared theme tokens, and offset.js, its one worker. No network at run time: the drawing
// stays on the device (IndexedDB), and nothing is fetched or sent.
import { build } from 'esbuild';
import fs from 'node:fs';
import { withTokens, manifestWithTokens } from '../packages/core/src/tokens.js';
import { writeServiceWorker } from '../packages/pwa/tools/service-worker.mjs';

const out = process.env.OUT || 'dist';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const js = (f) => build({ entryPoints: [f], bundle: true, format: 'iife', minify: true, write: false, target: 'es2022', platform: 'browser', legalComments: 'none', logLevel: 'warning' }), made = await js('src/ui/main.js');
fs.writeFileSync(`${out}/offset.js`, (await js('src/offset-worker.js')).outputFiles[0].text); // offsets of outlines of very many points, off the page's thread
const missing = ['polygon-clipping', 'fzstd'].filter((l) => made.outputFiles[0].text.includes(`import("${l}")`)); if (missing.length) throw new Error(`${missing.join(' and ')} could not be found, so parts of Draft would not work: run npm ci.`); // they are fetched lazily, so esbuild alone lets this pass
const app = made.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const b64 = (f, t) => `data:${t};base64,${fs.readFileSync(f).toString('base64')}`;
const fill = {
  '<!--@head-->': `<link rel="icon" href="${b64('../forge/brand/favicon-32.png', 'image/png')}">`,
  '<!--@logo-->': `<img id="logo" alt="Alloy" src="${b64('../forge/brand/alloy-logo.png', 'image/png')}">`,
  '<!--@app-->': `<script>/* Alloy Draft, Copyright 2026 Madhav Baliga */\n${app}</script>`,
};
let html = withTokens(fs.readFileSync('index.src.html', 'utf8'));
for (const [k, v] of Object.entries(fill)) { if (!html.includes(k)) throw new Error('marker missing: ' + k); html = html.replace(k, () => v); }
fs.writeFileSync(`${out}/index.html`, html);
console.log(`${out}/index.html ${(html.length / 1024).toFixed(0)} KB (app ${(app.length / 1024).toFixed(0)} KB)`);
// install as an app (packages/pwa): the icons are Forge's for now, the manifest is Draft's own (its id must never change), and the service
// worker lists every file above so Draft runs with no connection. It is written last.
for (const f of ['favicon-32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) fs.copyFileSync('../forge/brand/' + f, `${out}/${f}`);
fs.writeFileSync(`${out}/manifest.webmanifest`, JSON.stringify(manifestWithTokens(JSON.parse(fs.readFileSync('brand/manifest.webmanifest', 'utf8'))), null, 2) + '\n');
const sw = writeServiceWorker(out, { app: 'alloy-draft' }); console.log(`sw.js: ${sw.files.length} files, ${(sw.bytes / 1024).toFixed(0)} KB, version ${sw.version}`);
