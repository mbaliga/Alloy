// Export > Report (.html) and Export > 3MF (print plate), in a browser (Playwright): a synthetic board in a case is imported, an enclosure is
// designed with the button (no model, no network), then both menu items download a file. The report is read back: self-contained, the three
// renders are real images, sections present, the original case compared, heat assumed. The 3MF is unzipped and parsed.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_exports.mjs   (EXPORTS_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_exports: Playwright is not available.'); process.exit(0); }
if (!process.env.EXPORTS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticWithCaseStep } = await import('./tools/synth-assembly.mjs');
const { unzipStore } = await import('./src/zip-store.js');
const { signedVolume } = await import('./src/export-3mf.js');
const step = Buffer.from(await syntheticWithCaseStep(R));
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.click('#imp'); await page.click('#impasm');
await page.setInputFiles('#file', { name: 'board-in-case.step', mimeType: 'application/step', buffer: step });
await page.waitForSelector('#design-enc', { timeout: 30000 });
await page.click('#design-enc');
await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && A.S.result.bodies.some((b) => b.name === 'Cap') && Object.values(A.S.result.status || {}).every((s) => s.ok !== false); }, null, { timeout: 240000 });
await page.waitForFunction(() => !window.__af.S.busy, null, { timeout: 240000 });

const exportItem = async (label) => {
  await page.click('#exp'); const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click(`#expm button:has-text("${label}")`)]);
  const p = await dl.path(); return { name: dl.suggestedFilename(), bytes: fs.readFileSync(p) };
};

// 3MF
const m = await exportItem('3MF (print plate)');
assert.match(m.name, /\.3mf$/);
const z = unzipStore(new Uint8Array(m.bytes)), xml = new TextDecoder().decode(z['3D/3dmodel.model']);
assert.ok(z['[Content_Types].xml'] && z['_rels/.rels']); assert.match(xml, /unit="millimeter"/);
const objs = [...xml.matchAll(/<object id="\d+" name="([^"]*)"[^>]*>(?:<metadatagroup><metadata name="alloy:PrintOrientation">([^<]*)<\/metadata><\/metadatagroup>)?<mesh><vertices>(.*?)<\/vertices><triangles>(.*?)<\/triangles>/g)].map((o) => {
  const pos = [...o[3].matchAll(/x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].flatMap((v) => [+v[1], +v[2], +v[3]]), idx = [...o[4].matchAll(/v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].flatMap((t) => [+t[1], +t[2], +t[3]]);
  const mx = [-1e9, -1e9, -1e9], mn = [1e9, 1e9, 1e9]; for (let i = 0; i < pos.length; i++) { mx[i % 3] = Math.max(mx[i % 3], pos[i]); mn[i % 3] = Math.min(mn[i % 3], pos[i]); }
  return { name: o[1], orient: o[2], vol: signedVolume(pos, idx), mn, mx };
});
assert.deepEqual(objs.map((o) => o.name).sort(), ['Cap', 'Shell']);
assert.ok(objs.every((o) => o.orient && /face down|as modelled/.test(o.orient)), 'each object carries its print orientation: ' + objs.map((o) => o.orient));
assert.equal(objs.find((o) => o.name === 'Shell').orient, 'rear face down');
for (const o of objs) { assert.ok(o.vol > 0, o.name + ' outward'); assert.ok(o.mn[0] >= 0 && o.mn[1] >= 0 && o.mx[0] <= 180 && o.mx[1] <= 180 && Math.abs(o.mn[2]) < 1e-3, o.name + ' on the plate'); }
const sv = await page.evaluate(() => window.__af.S.result.bodies.filter((b) => !b.ghost).map((b) => [b.name, b.volume]));
for (const [n, v] of sv) assert.ok(Math.abs(objs.find((o) => o.name === n).vol - v) < v * 0.03, `${n} volume ${v} vs 3MF`);
const reply = await page.textContent('#reply'); assert.match(reply, /3MF print plate saved: 2 objects, orientation under DETAILS\./); assert.match(await page.textContent('#reply .rc-top'), /2 objects, orientation under DETAILS/); assert.ok(!(await page.isVisible('#reply .rc-rest')), 'the orientation list is behind details'); assert.match(reply, /Shell: rear face down/); assert.match(reply, /plain 3MF \(no slicer settings\); orientation as listed/i);

// the per-body print orientation field is in the body inspector
await page.evaluate(() => { const A = window.__af; A.S.selBody = 'Cap'; A.S.sel = null; });
await page.click('#layers .row:has-text("Cap")').catch(() => {});

// a heat analysis result (the built-in estimate) goes into the report with its validity label and the assumed power
await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true }));
await page.waitForFunction(() => window.__af.analyze.state.result, null, { timeout: 180000 });
const ran = await page.evaluate(() => { const r = window.__af.analyze.state.result; return r ? { validity: r.validity, n: r.summary.length, invalid: r.invalid || null } : null; });
assert.ok(ran && !ran.invalid && ran.n > 0, 'the heat estimate ran: ' + JSON.stringify(ran));

// the design loop's pictures: iso, top, side and a mid section, JPEG about 512 px, the live view untouched afterwards
const li = await page.evaluate(async () => { const A = window.__af, before = A.S.result, im = await A.loopImages(A.S.result); return { n: im.length, labels: im.map((i) => i.label), jpeg: im.every((i) => i.src.startsWith('data:image/jpeg;base64,') && i.src.length > 3000), same: A.S.result === before }; });
if (process.env.SHOTS) { const im = await page.evaluate(async () => (await window.__af.loopImages(window.__af.S.result)).map((i) => i.src)); fs.mkdirSync(process.env.SHOTS, { recursive: true }); im.forEach((d, i) => fs.writeFileSync(path.join(process.env.SHOTS, `loop${i}.jpg`), Buffer.from(d.split(',')[1], 'base64'))); }
assert.deepEqual(li.labels, ['Iso', 'Top', 'Side', 'Mid section']); assert.ok(li.jpeg && li.same, JSON.stringify(li));

// Report
const r = await exportItem('Report (.html)');
assert.match(r.name, /_report\.html$/);
const html = r.bytes.toString('utf8');
assert.doesNotMatch(html, /<script|<link|@import/i); assert.doesNotMatch(html, /(src|href)\s*=\s*["']\s*(https?:)?\/\//i);
const imgs = [...html.matchAll(/<img [^>]*src="(data:image\/(?:jpeg|png);base64,[^"]+)"/g)];
assert.equal(imgs.length, 3, 'iso, top and side renders'); for (const i of imgs) assert.ok(i[1].length > 2000, 'a real image, not a stub (' + i[1].length + ' chars)');
for (const id of ['r-views', 'r-score', 'r-size', 'r-analyses', 'r-warnings']) assert.ok(html.includes(`id="${id}"`), id);
assert.match(html, /mark p">PASS/); assert.match(html, /\(sampled on the real part meshes\)[\s\S]*advisory/, 'sampled rows are labelled and advisory'); assert.match(html, /Original case/); assert.match(html, /original case the board came in/);
assert.match(html, /Heat sources:.*assumed/s, 'the guessed board power is labelled assumed');
assert.match(html, /data-analysis="xyz\.mdhv\.thermal-estimate\/thermal-estimate"/); assert.match(html, /<span class="tag">estimate<\/span>/); assert.match(html, /Hottest part/);
assert.match(html, /<span class="tag assumed">assumed<\/span> [^<]*of heat/, 'the heat assumption is labelled in the analysis');
assert.doesNotMatch(html, /analysis-validation|Elmer|\.json\)/, 'no file paths or solver names in the report');
const pill = (html.match(/<div class="dim sub">[^<]*(<span class="pill[^>]*>[^<]*<\/span>\s*)+/) || [''])[0], notRunRows = (html.match(/mark n">NOT RUN/g) || []).length;
if (notRunRows) assert.ok(/incomplete|failing/.test(pill) && !/all checks pass/.test(pill), 'rows not run: the header is never all pass: ' + pill);
assert.doesNotMatch(html, /mark f">FAIL<\/span><\/td><td>[^<]*(?:<[^>]+>[^<]*)*<\/td><td>not run yet/, 'a not-run row is not a red FAIL');
assert.deepEqual(nets, [], 'no network requests: ' + nets.join(', '));
// the live view is back to normal after the off-screen renders
const sane = await page.evaluate(() => { const c = document.querySelector('#vp canvas, canvas'); return !!c && c.clientWidth > 300; }); assert.ok(sane, 'the viewport canvas is still its normal size');
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOTS, 'report.html'), r.bytes); fs.writeFileSync(path.join(process.env.SHOTS, 'plate.3mf'), m.bytes); }
console.log('PASS test_ui_exports');
await browser.close(); srv.close();
