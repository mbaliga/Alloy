// Renders the organic recipes in the real app and saves one PNG each. Not part of the test chain.
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node tools/organic-gallery.mjs <outdir> [recipe ...]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { emptyProject, applyOps } from '../../packages/core/src/model.js';
import { RECIPE_IDS } from '../../packages/core/src/organic-ai.js';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const out = path.resolve(process.argv[2] || '/tmp/claude-0/wt16/organic-shots'); fs.mkdirSync(out, { recursive: true });
const ids = process.argv.slice(3).length ? process.argv.slice(3) : RECIPE_IDS;
const dist = path.resolve('dist'), types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 900, height: 900 } })).newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${srv.address().port}/index.html?start=box`); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
for (const id of ids) {
  const { project } = applyOps(emptyProject(), [{ op: 'design_organic', recipe: id }]);
  await page.evaluate((p) => { window.__af.S.fitted = false; window.__af.commit(p); }, project);
  await page.evaluate(() => new Promise((r) => { const t = setInterval(() => { if (!document.body.classList.contains('kbusy') && window.__af.S.result && window.__af.S.result.bodies.length) { clearInterval(t); setTimeout(r, 400); } }, 100); }));
  await page.evaluate(() => { const cs = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height); document.body.style.visibility = 'hidden'; cs[0].style.visibility = 'visible'; window.__af.view.setInset && window.__af.view.setInset(0); window.__af.view.fit(); });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, id + '.png') });
  console.log('shot', id);
}
console.log('errors', errs);
await browser.close(); srv.close();
