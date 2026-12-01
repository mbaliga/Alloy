const { chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs');
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const dist = path.resolve('dist'); const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const run = async (name, opts, steps) => {
  const ctx = await b.newContext(opts); const page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(name + ': ' + e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(name + ' console: ' + m.text()); });
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready')); await page.waitForTimeout(700);
  await steps(page, name); await ctx.close();
};
const shot = (page, n) => page.screenshot({ path: `/tmp/claude-0/audit/${n}.png` });
await run('desk', { viewport: { width: 1440, height: 900 } }, async (page) => {
  await shot(page, 'ask-desk-closed');
  await page.click('#left [data-pane=params]'); await page.waitForTimeout(200);
  await page.evaluate(() => { const row = [...document.querySelectorAll('#p-layers .row.grp')][1]; });
  await page.click('[data-pane=layers]');
  await page.evaluate(() => { [...document.querySelectorAll('#p-layers .row.grp')].find((r) => /Lid/.test(r.textContent)).click(); });
  await page.click('#spark'); await page.waitForTimeout(400);
  await shot(page, 'ask-desk-open');
  console.log('focus chip:', await page.textContent('#pf-name'));
});
await run('ipad', { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, async (page) => {
  await page.tap('[data-pane=params]'); await page.waitForTimeout(400); await shot(page, 'ask-ipad-params');
  const w = await page.$$eval('#p-params .prow .pe', (e) => e.slice(0, 3).map((x) => Math.round(x.getBoundingClientRect().width))); console.log('param input widths', w);
});
await run('ipad-portrait', { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, async (page) => {
  await page.tap('#tabs [data-sec=params]'); await page.waitForTimeout(500); await shot(page, 'ask-ipadp-params');
  const w = await page.$$eval('#p-params .prow .pe', (e) => e.slice(0, 3).map((x) => Math.round(x.getBoundingClientRect().width))); console.log('param input widths', w);
});
await run('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, async (page) => {
  await shot(page, 'ask-phone-closed'); await page.tap('#spark'); await page.waitForTimeout(400); await shot(page, 'ask-phone-open');
});
console.log('errors', errs); await b.close(); srv.close();
