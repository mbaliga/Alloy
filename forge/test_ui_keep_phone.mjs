// Browser test (Playwright), phone 390x844 touch, the demo's steps 3-4 on the generated old case:
//   - pressing "design enclosure" closes the Layers sheet at once (within half a second of the press), not when the work is done;
//   - "Keep just the clamp end" with the sheet open hides the model; tapping Model closes the sheet and Keep mode survives;
//   - then the cyan box sits on the hook: both projected to the screen, the hook's outline lies inside the box's outline, both on screen and not under a panel,
//     and the pixels the box paints (a render with and without it) cover exactly the projected box;
//   - reopening the sheet and tapping "Keep it" keeps the region and the Shell carries the hook.
//   PLAYWRIGHT=... node test_ui_keep_phone.mjs   (KEEPP_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_keep_phone: Playwright is not available.'); process.exit(0); }
if (!process.env.KEEPP_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticCaseWithHookStep, synthLayout } = await import('./tools/synth-case.mjs');
const { orientBox } = await import('../packages/core/src/assembly.js');
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => { const u = q.url.split('?')[0], f = path.join(dist, u === '/' ? 'index.html' : u); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); }); page.on('dialog', (d) => d.accept());
await page.goto(url + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.evaluate(() => { const A = window.__af; A.commit({ ...A.S.project, features: [], bodies: {} }); A.S.asmPending = true; });
await page.setInputFiles('#file', { name: 'board-in-case.step', mimeType: 'application/step', buffer: Buffer.from(await syntheticCaseWithHookStep(R)) });
await page.waitForSelector('#design-enc', { state: 'attached', timeout: 60000 }); // the sheet is closed: the button is drawn, not shown
// round 15 Q7/Q10: the import leaves the sheet closed on a phone; the reply card's Parts chip opens it
assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), false, 'the import leaves the Layers sheet closed');
await page.waitForSelector('#reply [data-act="parts"]', { timeout: 30000 }); await page.tap('#reply [data-act="parts"]');
await page.waitForFunction(() => document.querySelector('#left').classList.contains('show'), null, { timeout: 5000 });
// design: the sheet closes at the press
await page.evaluate(() => {
  window.__T = {}; const left = document.querySelector('#left'), b = document.querySelector('#design-enc');
  b.addEventListener('click', () => { window.__T.click = performance.now(); }, true);
  new MutationObserver(() => { if (!left.classList.contains('show') && window.__T.click && !window.__T.closed) window.__T.closed = performance.now(); }).observe(left, { attributes: true });
});
await page.tap('#design-enc');
await page.waitForFunction(() => window.__T.closed, null, { timeout: 15000 });
const dt = await page.evaluate(() => window.__T.closed - window.__T.click);
assert.ok(dt < 500, `the sheet closed ${Math.round(dt)} ms after the press`);
await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell') && !window.__af.S.busy, null, { timeout: 240000 });
await page.waitForFunction(() => /ports open/.test(document.querySelector('#reply').textContent), null, { timeout: 120000 }).catch(() => {});
// step 4 on the phone: reopen the sheet (Model), select the lid, Keep a region, the clamp chip
await page.tap('#pt-design'); await page.waitForSelector('#left.show');
await page.tap('#left [data-pane=layers]');
const lid = await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].parts.findIndex((p) => p.name === 'CASE_TOP'));
await page.evaluate((i) => { const r = document.querySelector(`#p-layers .asmrow[data-part="${i}"]`); r.scrollIntoView({ block: 'center' }); }, lid);
if (!(await page.evaluate((i) => document.querySelector(`#p-layers .asmrow[data-part="${i}"]`).classList.contains('sel'), lid))) await page.tap(`#p-layers .asmrow[data-part="${lid}"] .nm`);
await page.waitForSelector('[data-act=keep-region]:not([disabled])', { timeout: 10000 });
await page.evaluate(() => document.querySelector('[data-act=keep-region]').scrollIntoView({ block: 'center' }));
await page.tap('[data-act=keep-region]'); await page.waitForSelector('[data-act=keep-end]');
await page.tap('[data-act=keep-end]');
const box = await page.evaluate(() => window.__af.S.keepDraft.box.slice());
// with the sheet open the model is hidden behind it
assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), true);
// tap Model: the sheet closes, Keep mode stays
await page.tap('#pt-design'); await page.waitForFunction(() => !document.querySelector('#left').classList.contains('show'));
await page.waitForTimeout(1200);
assert.ok(await page.evaluate(() => !!window.__af.S.keepDraft), 'Keep mode survives closing the sheet');
if (shots) await page.screenshot({ path: path.join(shots, 'keep-phone-box.png') });
// geometry: the hook and the box, projected to the screen
const M = await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].orient);
const L = synthLayout({}).hook, hs = [L.stem[0], L.stem[1], Math.min(L.stem[2], L.lip[2]), L.stem[3], L.stem[4], L.stem[5]];
const o = orientBox({ min: [hs[0], hs[2], hs[4]], max: [hs[1], hs[3], hs[5]] }, M), hk = [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]];
const proj = await page.evaluate(({ box, hk }) => {
  const V = window.__af.view, corners = (b) => { const c = []; for (const x of [b[0], b[1]]) for (const y of [b[2], b[3]]) for (const z of [b[4], b[5]]) c.push(V.toScreen([x, y, z])); return c; };
  const bb = (c) => ({ l: Math.min(...c.map((p) => p[0])), r: Math.max(...c.map((p) => p[0])), t: Math.min(...c.map((p) => p[1])), b: Math.max(...c.map((p) => p[1])) });
  const cv = document.querySelector('#vp canvas').getBoundingClientRect(), B = bb(corners(box)), H = bb(corners(hk));
  const cx = (B.l + B.r) / 2, cy = (B.t + B.b) / 2, under = document.elementFromPoint(cx, cy);
  // the box's own pixels: a render with it and one without
  const img = (u) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = u; });
  return (async () => {
    const a = await img(V.snapshot()); V.setKeepBoxes([]); const b2 = await img(V.snapshot());
    const dpr = a.width / cv.width, ca = document.createElement('canvas'); ca.width = a.width; ca.height = a.height; const x = ca.getContext('2d', { willReadFrequently: true });
    x.drawImage(a, 0, 0); const da = x.getImageData(0, 0, a.width, a.height).data; x.clearRect(0, 0, a.width, a.height); x.drawImage(b2, 0, 0); const db = x.getImageData(0, 0, a.width, a.height).data;
    let n = 0, l = 1e9, r = -1, t = 1e9, bt = -1;
    for (let p = 0; p < da.length; p += 4) { if (Math.abs(da[p] - db[p]) + Math.abs(da[p + 1] - db[p + 1]) + Math.abs(da[p + 2] - db[p + 2]) > 30) { const px = (p / 4) % a.width, py = Math.floor(p / 4 / a.width); n++; l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); bt = Math.max(bt, py); } }
    return { B, H, W: innerWidth, Hh: innerHeight, cv: [cv.left, cv.top, cv.width, cv.height], under: under && under.tagName, left: document.querySelector('#left').classList.contains('show'), diff: { n, l: l / dpr, r: r / dpr, t: t / dpr, b: bt / dpr } };
  })();
}, { box, hk });
const { B, H: HK, W, Hh } = proj;
assert.equal(proj.left, false, 'the sheet is closed');
assert.equal(proj.under, 'CANVAS', 'the centre of the box is on the canvas, not under a panel: ' + proj.under);
for (const [n, r] of [['box', B], ['hook', HK]]) assert.ok(r.l >= 0 && r.r <= W && r.t >= 0 && r.b <= Hh, `the ${n} is on screen: ${JSON.stringify(r)}`);
assert.ok(HK.l >= B.l - 0.5 && HK.r <= B.r + 0.5 && HK.t >= B.t - 0.5 && HK.b <= B.b + 0.5, `the hook's outline ${JSON.stringify(HK)} lies inside the box's ${JSON.stringify(B)}`);
assert.ok(B.r - B.l >= 12 && B.b - B.t >= 12, 'the box is big enough to see: ' + JSON.stringify(B));
assert.ok(proj.diff.n > 100, 'the box paints pixels: ' + proj.diff.n);
const tol = 3;
assert.ok(proj.diff.l >= B.l - tol && proj.diff.r <= B.r + tol && proj.diff.t >= B.t - tol && proj.diff.b <= B.b + tol, `the painted box ${JSON.stringify(proj.diff)} matches the projected box ${JSON.stringify(B)}`);
assert.ok(proj.diff.r - proj.diff.l >= (B.r - B.l) - 2 * tol && proj.diff.b - proj.diff.t >= (B.b - B.t) - 2 * tol, 'and it is painted all the way out to its corners');
// reopen the sheet (the box is still the draft) and keep it
await page.tap('#pt-design'); await page.waitForSelector('#left.show');
await page.evaluate(() => document.querySelector('[data-act=keep-apply]').scrollIntoView({ block: 'center' }));
await page.tap('[data-act=keep-apply]');
// the moment it is kept the draft's controls are gone (not ~1.5 s later, while the reply already says kept)
assert.deepEqual(await page.evaluate(() => ({ sliders: document.querySelectorAll('[data-keep-slider]').length, apply: document.querySelectorAll('[data-act=keep-apply]').length, cancel: document.querySelectorAll('[data-act=keep-cancel]').length })), { sliders: 0, apply: 0, cancel: 0 }, 'sliders, Keep it and cancel are hidden as soon as it is kept');
await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'keep_from'), null, { timeout: 10000 });
await page.waitForFunction((h) => { const b = window.__af.S.result && window.__af.S.result.bodies.find((x) => x.name === 'Shell'); return b && [0, 1, 2].every((q) => b.bbox.min[q] <= h[2 * q] + 0.05 && b.bbox.max[q] >= h[2 * q + 1] - 0.05); }, hk, { timeout: 150000 });
assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), true, 'the sheet does not close after Keep it');
// DETAILS with the Layers sheet open: the card grows upward, and what it says is what a tap at its text reaches (the sheet does not cover it)
await page.waitForFunction(() => /Kept the region/.test(document.querySelector('#reply').textContent) && document.querySelector('#reply .rc-det'), null, { timeout: 20000 });
await page.tap('#reply .rc-det'); await page.waitForTimeout(500);
{ const m = await page.evaluate(() => { const r = document.querySelector('#reply'), t = r.querySelector('.rc-rest') || r.querySelector('.rc-body'), b = t.getBoundingClientRect(), hit = document.elementFromPoint(b.left + Math.min(40, b.width / 2), b.top + b.height / 2); const L = document.querySelector('#left').getBoundingClientRect(); return { sheet: r.dataset.sheet, hit: !!hit && r.contains(hit), body: [b.top, b.bottom], left: [L.top, L.bottom], sheetOpen: document.querySelector('#left').classList.contains('show') }; });
  assert.equal(m.sheet, '1', 'DETAILS opens the card'); assert.ok(m.sheetOpen, 'the Layers sheet is open'); assert.ok(m.hit, 'the DETAILS text is what a tap reaches, above the open Layers sheet: ' + JSON.stringify(m)); }
assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
await browser.close(); srv.close();
console.log('ok test_ui_keep_phone: the sheet closes at the press; Model closes it with Keep mode on; the box sits on the hook (projected and painted); Keep it works');
