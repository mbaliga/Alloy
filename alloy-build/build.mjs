import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { withTokens } from '../packages/core/src/tokens.js';
process.chdir(path.dirname(new URL(import.meta.url).pathname));
const stub = { name: 'node-stub', setup(b) { b.onResolve({ filter: /^(node:.*|module|fs|path|url|worker_threads)$/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const createRequire=()=>()=>({});export default {};', loader: 'js' })); } };
fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist');
const r = await build({ entryPoints: ['src/app.js'], outfile: 'dist/app.js', bundle: true, format: 'iife', minify: true, metafile: true, target: 'es2022', platform: 'browser', loader: { '.wasm': 'binary' }, plugins: [stub], nodePaths: [path.resolve('node_modules')], define: { 'import.meta.url': '__iu', 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
  banner: { js: 'var __iu=location.href;/* Alloy Build. Copyright 2026 Madhav Baliga. three.js (MIT), Manifold (Apache-2.0), d3-delaunay (ISC), stars from d3-celestial, Copyright (c) 2015 Olaf Frohn (BSD-3-Clause). */' } });
fs.writeFileSync('dist/index.html', withTokens(fs.readFileSync('index.src.html', 'utf8')));
for (const f of ['alloy-logo.png', 'favicon-32.png']) fs.copyFileSync('brand/' + f, 'dist/' + f);
fs.copyFileSync('../packages/sky/THIRD_PARTY.md', 'dist/star-list-licence.txt'); // the star list asks for its whole notice to travel with it
for (const f of fs.readdirSync('dist')) console.log(f, Math.round(fs.statSync('dist/' + f).size / 1024) + ' KB');
if (process.argv.includes('--why')) console.log(Object.entries(Object.values(r.metafile.outputs)[0].inputs).sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput).slice(0, 14).map(([k, v]) => `${Math.round(v.bytesInOutput / 1024)} KB ${k}`).join('\n'));
