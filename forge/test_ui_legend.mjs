// The result legend stays out of the middle of the view (Playwright). After a Heat and a Heat 3D result, at 1440x900, 1280x800, 1024x768 and on a
// 390x844 phone, on the Analysis page and on the Model page: the #legend box is entirely outside the central box (25 % to 75 % of the width and height); on a
// desktop it starts at or right of 76 % of the width, and the sample point at (75 %, 75 %) is not the legend. r18: after Heat 3D the section bar is never over
// the prompt or the dock, the legend never over the part-size readout, the opened reply card never over the legend. test_ui_analyses.mjs checks the same for the slow analyses.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_legend.mjs   (LEGEND_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_legend: Playwright is not available.'); process.exit(0); }
if (!process.env.LEGEND_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.alloyext': 'application/zip', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, r));
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const legendBox = (page) => page.evaluate(() => { const e = document.querySelector('#legend'); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); const px = innerWidth * 0.75, py = innerHeight * 0.75, hit = document.elementFromPoint(px, py); return { x: b.left, y: b.top, r: b.right, b: b.bottom, W: innerWidth, H: innerHeight, hitsSample: !!(hit && hit.closest('#legend')), w: b.width }; });
const secOverlap = (page) => page.evaluate(() => {
  const g = (e) => { if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return b.width && b.height ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
  const lg = g(document.querySelector('#legend')), sec = g(document.querySelector('#secctl')), slice = g(document.querySelector('#legend .lgslice'));
  const lap = !!(lg && sec && lg.l < sec.r - 0.5 && sec.l < lg.r - 0.5 && lg.t < sec.b - 0.5 && sec.t < lg.b - 0.5);
  return { lg, sec, slice, lap };
});
export function outsideCentre(b, desktop) {
  const out = b.r <= b.W * 0.25 + 0.5 || b.x >= b.W * 0.75 - 0.5 || b.b <= b.H * 0.25 + 0.5 || b.y >= b.H * 0.75 - 0.5;
  return out && (!desktop || b.x >= b.W * 0.76 - 1.5 || b.y >= b.H * 0.76 - 1.5);
}
for (const [w, h, touch] of [[1440, 900, 0], [1280, 800, 0], [1024, 768, 0], [390, 844, 1]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch });
  await ctx.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 60000 });
  for (const kind of ['thermal', 'thermal3d']) {
    await page.evaluate((k) => window.__af.openAnalysis(k, { run: true }), kind);
    await page.waitForFunction(() => !!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error'), null, { timeout: 300000, polling: 250 });
    assert.equal(await page.locator('#an-error').count(), 0, `${w}x${h} ${kind}: no error`);
    for (const pg of ['analysis', 'design']) {
      if (pg === 'design') { await page.evaluate(() => document.querySelector('#pt-design').click()); await page.waitForFunction(() => document.body.dataset.page === 'design'); await page.waitForTimeout(700); }
      const T = `${w}x${h} ${kind} on ${pg}`, b = await legendBox(page);
      assert.ok(b, T + ': the legend is shown');
      assert.ok(outsideCentre(b, w >= 900), T + ': the legend is outside the central 25-75 % box ' + JSON.stringify(b));
      assert.equal(b.hitsSample, false, T + ': the (75 %, 75 %) sample is not the legend');
      assert.ok(b.r <= b.W + 0.5 && b.x >= -0.5 && b.b <= b.H + 0.5 && b.y >= -0.5, T + ': on screen');
      if (kind === 'thermal3d' && pg === 'design') { // r18 dry0: after a Heat 3D run the section bar sits under the header, never over the prompt or the dock row;
        // the legend never covers the part-size readout, and the opened reply card never covers the legend
        const q = await page.evaluate(() => {
          const g = (e) => { if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return b.width && b.height ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
          const lap = (a, b) => !!(a && b && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5);
          const ask = document.querySelector('#ask'), a = ask.getBoundingClientRect(), hits = [0.05, 0.1, 0.3, 0.5, 0.7, 0.9, 0.95].map((f) => { const e = document.elementFromPoint(a.left + a.width * f, a.top + a.height / 2); return e === ask ? 'ask' : e ? (e.id || e.className || e.tagName) : 'none'; });
          const sec = g(document.querySelector('#secctl')), lg = g(document.querySelector('#legend')), st = g(document.querySelector('#stats'));
          return { hits, sec, secAsk: lap(sec, g(document.querySelector('#promptbar'))), secDock: lap(sec, g(document.querySelector('#dock'))), secBottomRow: lap(sec, g(document.querySelector('#bottom'))), lgStats: lap(lg, st), lg, st, H: innerHeight };
        });
        assert.ok(q.hits.every((x) => x === 'ask'), T + ': the prompt is the element across its width ' + JSON.stringify(q));
        assert.ok(!q.secAsk && !q.secDock && !q.secBottomRow, T + ': the section bar is clear of the prompt, the dock and the bottom row ' + JSON.stringify(q));
        if (q.sec) assert.ok(q.sec.b <= q.H * 0.25 + 0.5, T + ': the section bar sits under the header, above the central region ' + JSON.stringify(q));
        assert.equal(q.lgStats, false, T + ': the legend does not cover the part-size readout ' + JSON.stringify(q));
        await page.locator('#ask').click({ timeout: 5000 }); assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'ask', T + ': a click on the prompt focuses it');
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.evaluate(() => window.__af.replyCard.show('A reply with notes. These notes are long enough to open the card tall: one, two, three, four, five, six, seven, eight, nine, ten, eleven, twelve, thirteen, fourteen, fifteen, sixteen, seventeen, eighteen, nineteen, twenty.', (() => { const d = document.createElement('div'); d.className = 'log'; for (let i = 0; i < 6; i++) { const c = document.createElement('code'); c.textContent = 'note line ' + i; d.append(c); } return d; })()));
        await page.waitForTimeout(300); await page.click('#reply .rc-det'); await page.waitForTimeout(700);
        const r2 = await page.evaluate(() => { const g = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; }; const rp = document.querySelector('#reply'), lg = document.querySelector('#legend'); const a = g(rp), b = g(lg); return { open: rp.dataset.sheet === '1', rp: a, lg: b, lap: a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5 }; });
        assert.ok(r2.open, T + ': DETAILS opened the card'); assert.equal(r2.lap, false, T + ': the opened reply card does not cover the legend ' + JSON.stringify(r2));
        await page.click('#reply .rc-x'); await page.waitForTimeout(300);
      }
      if (kind === 'thermal3d') { // a Heat 3D result switches the section on: its bar and the legend never overlap (r15: on a phone both sat under the header)
        const o = await secOverlap(page);
        assert.equal(o.lap, false, T + ': the legend and the section bar do not overlap ' + JSON.stringify(o));
        if (touch) { // a phone: the legend's slice row is the section control, in view without scrolling the legend
          assert.equal(o.sec, null, T + ': the separate section bar steps aside for the legend slice row');
          assert.ok(o.slice && o.slice.t >= o.lg.t - 0.5 && o.slice.b <= o.lg.b + 0.5, T + ': the slice row is inside the legend box ' + JSON.stringify(o));
          if (pg === 'design') { // r16 Q8: with the section off the slice row stays the legend's first line, in view and tappable (no scrolling inside the legend), and the title row stays one row
            await page.evaluate(() => document.querySelector('#sec-btn').click()); await page.waitForFunction(() => !window.__af.S.sec.on); await page.waitForTimeout(700);
            const q = await page.evaluate(() => {
              const lg = document.querySelector('#legend'), sl = lg.querySelector('.lgslice'), L = lg.getBoundingClientRect(), R = sl.getBoundingClientRect();
              const hit = (e) => { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!x && (x === e || e.contains(x)); };
              const mids = [...lg.querySelector('.lgh').children].filter((c) => c.offsetParent).map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; });
              return { inside: R.top >= L.top - 0.5 && R.bottom <= L.bottom + 0.5, scrolled: lg.scrollTop, ctl: [...sl.querySelectorAll('input,select')].map(hit), spread: Math.max(...mids) - Math.min(...mids), L: [L.top, L.bottom], S: [R.top, R.bottom] };
            });
            assert.ok(q.inside && q.scrolled === 0, T + ': section off: the slice row is inside the legend box without scrolling ' + JSON.stringify(q));
            assert.ok(q.ctl.length >= 2 && q.ctl.every(Boolean), T + ': section off: the axis menu and the layer slider are under the finger ' + JSON.stringify(q));
            assert.ok(q.spread <= 12, T + ': section off: the legend title row is one row (CLOSE does not wrap) ' + JSON.stringify(q));
            assert.ok(q.L[1] <= h * 0.25 + 0.5, T + ': section off: the legend still ends above the central region ' + JSON.stringify(q));
            await page.evaluate(() => document.querySelector('#sec-btn').click()); await page.waitForFunction(() => window.__af.S.sec.on); await page.waitForTimeout(500);
          }
          // a legend without a slice row (another overlay) starts below the bar instead (checked last, on the Model page)
          if (pg !== 'design') continue;
          await page.evaluate(() => document.querySelectorAll('#legend .lgslice').forEach((e) => e.remove())); await page.waitForTimeout(300);
          const o2 = await secOverlap(page);
          assert.ok(o2.sec, T + ': the section bar is back once the legend has no slice row');
          assert.equal(o2.lap, false, T + ': a legend without a slice row starts below the section bar ' + JSON.stringify(o2));
          assert.ok(o2.lg.b <= h * 0.25 + 0.5, T + ': and still ends above the central region ' + JSON.stringify(o2));
        }
      }
    }
    await page.evaluate(() => document.querySelector('#t-an').click()); await page.waitForFunction(() => document.body.dataset.page === 'analysis'); await page.waitForTimeout(400);
  }
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('test_ui_legend: ok');
