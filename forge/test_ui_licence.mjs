// Settings > Licence in the browser (Playwright smoke test for milestone L-2). The app is built as usual, then its app.js is built once more
// into a temporary copy with a throwaway public key in place of src/licence.js PUBLIC_KEY (the product has no way to swap the key at run
// time, and this test adds none). On a 390 px touch phone with the trial over: the row says so, loading a signed Student licence shows the
// edition, the name and the expiry, a changed file is refused with its plain message and leaves the licence in place, the licence survives a
// reload, the export gate follows it (a sample board always exports, a project of your own only with the licence), the controls are 44 px,
// and nothing goes to the network apart from the page's own files.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_licence.mjs   (LAYERS_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_licence: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
const { build } = await import('esbuild');
const { keygen, issue } = await import('./tools/licence/issue.mjs');
const { MSG, todayLocal, dayNumber } = await import('./src/licence.js');

if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
// a copy of dist with app.js rebuilt around a throwaway key (same options as build.mjs)
const key = await keygen(), work = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-licence-ui-')), dist = path.join(work, 'dist');
fs.cpSync('dist', dist, { recursive: true });
const stub = { name: 'node-stub', setup(b) { b.onResolve({ filter: /^node:/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const createRequire=()=>()=>{};export default {};', loader: 'js' })); } };
const testKey = { name: 'test-key', setup(b) { b.onLoad({ filter: /[\\/]src[\\/]licence\.js$/ }, (a) => { const src = fs.readFileSync(a.path, 'utf8'); const out = src.replace("export const PUBLIC_KEY = '';", `export const PUBLIC_KEY = '${key.publicKey}';`); if (out === src) throw new Error('PUBLIC_KEY line not found (or a key is already committed: then this swap is not needed, change the test)'); return { contents: out, loader: 'js' }; }); } };
await build({ plugins: [stub, testKey], entryPoints: ['src/main.js'], bundle: true, format: 'iife', outfile: path.join(dist, 'app.js'), minify: true, loader: { '.wasm': 'binary' }, target: 'es2020', platform: 'browser', define: { 'import.meta.url': '__iu', 'process.env.NODE_ENV': '"production"' }, banner: { js: 'var __iu=location.href;' }, logLevel: 'silent' });
const good = path.join(work, 'jo.alloylicence'), bad = path.join(work, 'changed.alloylicence');
fs.writeFileSync(good, await issue({ privateJwk: key.privateJwk, name: 'Jo Bloggs', edition: 'student', expires: '2099-08-31' }));
{ const d = JSON.parse(fs.readFileSync(good, 'utf8')); d.licence.edition = 'commercial'; fs.writeFileSync(bad, JSON.stringify(d)); }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const origin = `http://localhost:${srv.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], foreign = [];
const longAgo = new Date((dayNumber(todayLocal()) - 60) * 86400000).toISOString().slice(0, 10);
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
await ctx.addInitScript((d) => { if (!localStorage.getItem('af.trialStart')) localStorage.setItem('af.trialStart', d); }, longAgo); // the trial began 60 days ago
ctx.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).origin !== origin) foreign.push(r.url()); });
const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
const ready = () => page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 });
await page.goto(origin + '/index.html?start=pizero'); await ready();
const openSettings = async () => { await page.evaluate(() => document.querySelector('#gear').click()); await page.waitForSelector('#settings[open]'); await page.waitForSelector('#s-lic-line'); };

// ───── 1. the trial is over: the row says so, quietly, with its tip
await openSettings();
await page.waitForFunction(() => document.querySelector('#s-lic-line').dataset.mode === 'sample-only');
assert.equal((await page.textContent('#s-lic-line')).trim(), 'Trial ended · sample boards only');
assert.match(await page.getAttribute('#s-licence .i', 'title'), /Clearing site data restarts the trial/);
assert.match(await page.textContent('#s-licence .l'), /Licence/i);
// the gate: the starter is a sample board, a project of your own is not
const gate = (own) => page.evaluate(async (own) => { const P = own ? { assets: {}, features: [] } : window.__af.S.project; const r = await window.__af.licence.prepare(P, new Blob(['x']), 'part.stl'); return { ok: r.ok, message: r.message || '' }; }, own);
assert.equal((await gate(false)).ok, true, 'after the trial the sample board still exports');
assert.deepEqual(await gate(true), { ok: false, message: MSG.trialOver }, 'after the trial a project of your own does not');

// ───── 2. load a signed Student licence: edition, name and expiry show; 44 px targets on touch
await page.setInputFiles('#s-lic-file', good);
await page.waitForFunction(() => document.querySelector('#s-lic-line').dataset.mode === 'licensed');
assert.equal((await page.textContent('#s-lic-line')).trim(), 'Student edition · Jo Bloggs · until 2099-08-31');
assert.match(await page.textContent('#s-lic-detail'), /exports say Student edition/);
for (const id of ['#s-lic-load', '#s-lic-remove']) { const b = await page.$eval(id, (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }); assert.ok(b[0] >= 44 && b[1] >= 44, `${id} is a 44 px target: ${b}`); }
assert.equal((await gate(true)).ok, true, 'with the licence a project of your own exports');
assert.equal(await page.evaluate(() => window.__af.licence.edition()), 'Alloy Forge Student edition');

// ───── 3. a changed file is refused in plain words, and the good licence stays
await page.setInputFiles('#s-lic-file', bad);
await page.waitForFunction(() => document.querySelector('#s-lic-msg').textContent.length > 0);
assert.equal((await page.textContent('#s-lic-msg')).trim(), MSG.tampered);
assert.equal(await page.getAttribute('#s-lic-msg', 'data-tone'), 'bad');
assert.equal(await page.$eval('#s-lic-line', (e) => e.dataset.mode), 'licensed');

// ───── 4. it survives a reload (checked again on this device), and Remove asks first, then goes back to the trial terms
await page.reload(); await ready(); await openSettings();
await page.waitForFunction(() => document.querySelector('#s-lic-line').dataset.mode === 'licensed');
await page.click('#s-lic-remove');
await page.waitForSelector('dialog.confirm[open]');
assert.match(await page.textContent('dialog.confirm[open]'), /Student licence for Jo Bloggs/);
await page.click('dialog.confirm[open] [data-act=confirm]');
await page.waitForFunction(() => document.querySelector('#s-lic-line').dataset.mode === 'sample-only');
assert.equal((await gate(true)).ok, false);
// the Settings dialog does not scroll sideways with the row in it
assert.ok(await page.$eval('#settings', (d) => d.scrollWidth <= d.clientWidth + 1), 'Settings fits the phone width');

assert.deepEqual(foreign, [], 'no request left the page\'s own origin');
assert.deepEqual(errors, [], 'no page errors');
await browser.close(); srv.close(); fs.rmSync(work, { recursive: true, force: true });
console.log('test_ui_licence: ok');
