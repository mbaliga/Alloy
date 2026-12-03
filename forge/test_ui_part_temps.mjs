// Browser smoke test for track C: the Analyze pane shows a per-part temperature table (name, mean, peak, limit, assumed power) for Thermal 3D,
// and a mount that matches no face is in the warnings list. Not part of `npm test`:
//   npm run build && PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_part_temps.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const dist = path.resolve('dist'), types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`, T3D = 'xyz.mdhv.thermal-3d';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } }), page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => setTimeout(() => raf(cb), 500); });
await page.goto(url + 'index.html?start=box'); await page.waitForSelector('#p-layers .row', { state: 'attached', timeout: 30000 });
await page.click('#gear'); await page.evaluate(() => document.querySelector('#s-ext').click()); await page.waitForSelector('#extdlg[open]');
await page.click('button[data-sample="thermal-3d.alloyext"]'); await page.waitForSelector('#extconsent[open]'); await page.click('#extc-ok');
await page.waitForSelector(`.xpkg[data-ext="${T3D}"].on`); await page.click('#extclose');
// a board and two parts inside the starter body, a 2 W laser (typed) and a 0.2 W battery (assumed), and a mount aimed nowhere
await page.evaluate(({ T3D }) => {
  const A = window.__af, bb = A.S.result.bodies[0].bbox, c = [0, 1, 2].map((k) => (bb.min[k] + bb.max[k]) / 2), body = A.S.result.bodies[0].name;
  const box = (cx, cy, cz, sx, sy, sz) => [cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2];
  const P = JSON.parse(JSON.stringify(A.S.project)); P.pcb = { ...(P.pcb || {}), components: [
    { name: 'board', kind: 'box', role: 'board', box: box(c[0], c[1], c[2], 8, 8, 1) }, { name: 'laser', kind: 'box', role: 'component', box: box(c[0] - 1.5, c[1], c[2] + 1.5, 3, 3, 2), limit_C: 80 }, { name: 'battery', kind: 'box', role: 'component', box: box(c[0] + 1.5, c[1], c[2] + 1.5, 3, 3, 2) }] };
  P.ext = { ...(P.ext || {}), [T3D]: { settings: { quality: 'draft', backend: 'cpu', h_mm: 1 } } };
  A.commit(P);
  A.commit(A.applyOps(A.S.project, [
    { op: 'set_condition', list: 'heat', item: { id: 'hl', target: { pcb: 'laser' }, power_W: 2 } },
    { op: 'set_condition', list: 'heat', item: { id: 'hb', target: { pcb: 'battery' }, power_W: 0.2, assumed: true } },
    { op: 'set_condition', list: 'mounts', item: { id: 'ghost', kind: 'contact', body, face: '+z', box: [900, 910, 900, 910, 900, 910], conductance_W_m2K: 500 } }], { actor: 'user' }).project);
}, { T3D });
await page.click('#t-an'); await page.waitForSelector('#an-run');
await page.selectOption('#p-analyze select[aria-label="Analysis"]', `${T3D}/thermal-3d`);
await page.click('#an-run'); await page.waitForSelector('#an-result', { timeout: 180000 }); assert.equal(await page.$('#an-error'), null);
await page.waitForSelector('[data-part-temps]');
const rows = await page.$$eval('[data-part-temps] tbody tr', (trs) => trs.map((t) => [...t.children].map((c) => c.textContent)));
console.log(JSON.stringify(rows));
assert.deepEqual(rows.map((r) => r[0].split(' ·')[0]).sort(), ['battery', 'board', 'laser']);
assert.match(rows.find((r) => /^laser/.test(r[0]))[0], /2 W/); assert.doesNotMatch(rows.find((r) => /^laser/.test(r[0]))[0], /assumed/);
assert.match(rows.find((r) => /^battery/.test(r[0]))[0], /assumed/);
assert.match(rows.find((r) => /^laser/.test(r[0]))[3], /^80/); const lz = rows.find((r) => /^laser/.test(r[0])); assert.equal(/over/.test(lz[3]), parseFloat(lz[2]) > 80, 'the over mark agrees with peak > limit'); assert.equal(rows.find((r) => /^battery/.test(r[0]))[3], '—');
for (const r of rows) assert.ok(parseFloat(r[2]) >= parseFloat(r[1]) - 0.05, 'peak >= mean');
assert.equal(await page.$('#an-result .facts [data-metric^="part_"]'), null, 'the part rows are in the table, not the facts list');
assert.match(await page.textContent('#an-result'), /Mount "ghost".*matches no exposed face/);
assert.deepEqual(errors, [], 'no page errors');
console.log('ok: part temperature table' + (false ? '' : ''));
await browser.close(); srv.close();
