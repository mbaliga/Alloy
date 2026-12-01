const { chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs');
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const dist = path.resolve('dist'); const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const [name, opts] of [['desk', { viewport: { width: 1440, height: 900 } }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }]]) {
  const page = await (await b.newContext(opts)).newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready')); await page.waitForTimeout(600);
  await page.evaluate(() => { const A = window.__af; A.S.selBody = 'Lid'; A.S.sel = null; document.querySelector('[data-pane=layers]'); });
  await page.evaluate(() => { const row = [...document.querySelectorAll('#p-layers .row.grp')].find((r) => /Lid/.test(r.textContent)); row.click(); });
  await page.waitForTimeout(500);
  console.log(name, await page.$$eval('#insp .ichip', (b) => b.map((x) => x.getAttribute('aria-label'))), errs);
  await page.screenshot({ path: `/tmp/claude-0/audit/insp-${name}.png` });
}
await b.close(); srv.close();
