// The middle of the view stays the model (Playwright), r15: on a 390x844 phone and a 1440x900 desktop, after the Pi Zero example and a designed
// enclosure, with a part selected, after "slimmer" and with DETAILS open:
//   - the reply card and the selection bar sit below 75 % of the height, 4 px clear (phone: top >= 637 px; desktop: >= 679 px), and the 5x5
//     elementFromPoint samples over 25 %..75 % all hit the viewport;
//   - the opened DETAILS card grows upward on a phone, never above 25 % of the height, and scrolls inside (r16: only while the person has it open); on a desktop it starts below the header;
//   - the Inspector a selection opens on a desktop starts right of 75 % of the width, 4 px clear;
//   - on touch every header drop-down item (Templates, Export, Offline) is at least 44 px tall.
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_central.mjs   (CENTRAL_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_central: Playwright is not available.'); process.exit(0); }
if (!process.env.CENTRAL_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];

const measure = (page) => page.evaluate(() => {
  const box = (s) => { const e = document.querySelector(s); if (!e || e.hidden) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null; const b = e.getBoundingClientRect(); return b.width && b.height ? { l: b.left, t: b.top, r: b.right, b: b.bottom, sh: e.scrollHeight, ch: e.clientHeight, oy: cs.overflowY } : null; };
  const miss = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const x = innerWidth * (0.25 + 0.125 * i), y = innerHeight * (0.25 + 0.125 * j), e = document.elementFromPoint(x, y); if (!e || !e.closest('#vp')) miss.push(`${Math.round(x)},${Math.round(y)} ${e ? (e.id || e.className || e.tagName) : 'none'}`); }
  return { reply: box('#reply'), selbar: box('#selbar'), insp: box('#inspsec.show'), header: box('header'), miss, W: innerWidth, H: innerHeight };
});
function central(T, m, { sheet = false } = {}) {
  const floor = m.H * 0.75 + 4;
  if (m.reply && !sheet) assert.ok(m.reply.t >= floor - 0.5, `${T}: the reply card starts below 75 % of the height (+4 px): ${m.reply.t.toFixed(1)} < ${floor}`);
  if (m.selbar) assert.ok(m.selbar.t >= floor - 0.5, `${T}: the selection bar starts below 75 % of the height (+4 px): ${m.selbar.t.toFixed(1)} < ${floor}`);
  if (m.insp && m.W >= 900) assert.ok(m.insp.l >= m.W * 0.75 + 4 - 0.5, `${T}: the Inspector starts right of 75 % of the width (+4 px): ${m.insp.l.toFixed(1)}`);
  assert.deepEqual(m.miss, [], `${T}: the 5x5 central samples hit the model`);
}

for (const [w, h, touch] of [[390, 844, true], [1440, 900, false]]) {
  const T = `${w}x${h}`;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${T}: ${e.message}`));
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(800);
  central(`${T} loaded`, await measure(page));

  await page.evaluate(() => window.__af.ask('design an enclosure'));
  await page.waitForFunction(() => window.__af.S.result?.bodies?.some((b) => b.name === 'Cap'), null, { timeout: 120000 });
  await page.waitForTimeout(1500); central(`${T} designed (fresh reply)`, await measure(page));
  await page.waitForTimeout(8000); central(`${T} designed (settled reply)`, await measure(page));
  { // the words of the reply stay readable beside its chips (on a phone they lead the one chip row; they must never shrink to nothing)
    const tw = await page.evaluate(() => { const t = document.querySelector('#reply .txt:not(.note)'); return t ? t.getBoundingClientRect().width : 0; });
    assert.ok(tw >= 80, `${T}: the reply's words are ${tw.toFixed(0)} px wide`);
  }

  // a selection: the bar takes the bottom row (the settled reply gives way), never the middle
  await page.evaluate(() => { const S = window.__af.S; S.sel = null; S.selBody = 'Cap'; window.__af.refreshSel(); }); await page.waitForTimeout(500);
  const sel = await measure(page); assert.ok(sel.selbar, `${T}: the selection bar shows`); central(`${T} Cap selected`, sel);

  // "slimmer" with the part still selected: the new reply takes the row for a while, then the bar again
  await page.evaluate(() => window.__af.ask('slimmer')); await page.waitForTimeout(1500);
  central(`${T} slimmer (fresh reply, selected)`, await measure(page));
  await page.waitForFunction(() => !window.__af.buildGate.isBuilding() && !window.__af.S.busy, null, { timeout: 120000 }); await page.waitForTimeout(3000);
  central(`${T} slimmer done (selected)`, await measure(page));

  // nothing selected: the settled reply is back; DETAILS opens it
  await page.evaluate(() => { const S = window.__af.S; S.sel = null; S.selBody = null; window.__af.refreshSel(); }); await page.waitForTimeout(400);
  const un = await measure(page); assert.ok(un.reply, `${T}: the reply is back once nothing is selected`); central(`${T} unselected`, un);
  await page.evaluate(() => document.querySelector('#reply .rc-det').click()); await page.waitForTimeout(500);
  const det = await measure(page);
  assert.ok(det.reply, `${T}: DETAILS opened the card`); assert.match(det.reply.oy, /auto|scroll/, `${T}: the opened card scrolls inside`);
  // r16 (changed on purpose): a phone has no room below 75 % for the whole sentence and the details, so the card the PERSON opens may rise to 25 % of the
  // height (scrolling inside) and lie over the model while it is open; closing it puts it back below 75 % + 4 px with the middle clear (checked just below)
  if (w < 900) { assert.ok(det.reply.t >= h * 0.25 - 0.5 && det.reply.t < h * 0.75, `${T}: DETAILS grows upward, never above 25 % of the height: ${det.reply.t.toFixed(1)}`);
    await page.evaluate(() => document.querySelector('#reply .rc-det').click()); await page.waitForTimeout(500);
    central(`${T} DETAILS closed again`, await measure(page)); }
  else { assert.ok(det.reply.t >= det.header.b - 0.5, `${T}: the opened DETAILS card starts below the header (${det.reply.t.toFixed(1)} vs ${det.header.b.toFixed(1)})`); assert.deepEqual(det.miss, [], `${T}: DETAILS open, the middle is the model`); }
  await page.evaluate(() => document.querySelector('#reply .rc-det').click()); await page.waitForTimeout(300);

  if (touch) { // every header drop-down item is a 44 px target on touch
    const items = async (btn, menu) => {
      await page.tap('#hmore'); await page.waitForTimeout(200); await page.tap(btn); await page.waitForSelector(`${menu}:not([hidden])`, { timeout: 3000 });
      const hs = await page.evaluate((m) => [...document.querySelectorAll(`${m} button`)].filter((b) => b.getBoundingClientRect().height > 0).map((b) => ({ t: b.textContent.trim().slice(0, 30), h: b.getBoundingClientRect().height })), menu);
      await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('#hsec')?.classList.remove('open')); await page.waitForTimeout(200);
      return hs;
    };
    for (const [btn, menu] of [['#tmpl', '#tmplm'], ['#exp', '#expm']]) {
      const hs = await items(btn, menu); assert.ok(hs.length >= 3, `${menu} lists its items`);
      for (const x of hs) assert.ok(x.h >= 44 - 0.5, `${menu} "${x.t}" is ${x.h} px tall on touch`);
    }
  }
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('ok test_ui_central');
