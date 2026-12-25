// Builds dist/index.html: Alloy Draft in one file, with its logo and the shared theme tokens. No network at run time: the drawing
// stays on the device (IndexedDB), and nothing is fetched or sent.
import { build } from 'esbuild';
import fs from 'node:fs';
import { withTokens } from '../packages/core/src/tokens.js';

const out = process.env.OUT || 'dist';
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const app = (await build({ entryPoints: ['src/ui/main.js'], bundle: true, format: 'iife', minify: true, write: false, target: 'es2022', platform: 'browser', legalComments: 'none', logLevel: 'warning' }))
  .outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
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
