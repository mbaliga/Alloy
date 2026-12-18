// The first visit, as the demo script walks it (Playwright), on a desktop at 1440, 1280 and 1024 px and on a 390 px phone (r19 dry0, dry1):
// - closing Settings (Done) takes away the first-run offline banner as well as the no-key line, and the "Saved on this device" toast
//   shows in the band under the header, never over the start card, the tool row or the prompt;
// - "Try the Pi Zero 2 W example" on a desktop shows its three example prompts whole and clickable at rest (one slim row: one short line of words, the short no-key chip, no x; none is
//   hidden as cut while there is room);
// - on a desktop the opened reply card ends above the Shell / Cap readout, never over it.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_firstrun.mjs   (FIRSTRUN_NO_BUILD=1 skips the build)
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { serveDist } from './tools/demo-drive.mjs';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_firstrun: Playwright is not available.'); process.exit(0); }
if (!process.env.FIRSTRUN_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const { srv, url } = serveDist();
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const overlap = (a, b) => !!a && !!b && a.width > 0 && b.width > 0 && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
async function visit(vp, phone, empty = true) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1 });
  if (empty) await ctx.addInitScript(() => { window.__ALLOY_START_EMPTY__ = true; }); // the empty start (src/start-card.js START_EMPTY, owner decision pending); the default is the Pi Zero starter
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  return { ctx, page, T: `${vp.width}x${vp.height}` };
}
const shown = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; }, sel);
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }, sel);

try {
  // ── Settings opened and closed: the banner and the no-key line are both gone, the toast is under the header
  for (const [vp, phone] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
    const { ctx, page, T } = await visit(vp, phone);
    try {
      await page.waitForFunction(() => { const t = document.querySelector('#offtoast'); return t && !t.hidden && t.dataset.mode === 'first'; }, null, { timeout: 60000 });
      assert.ok(await shown(page, '#nokey'), T + ': the no-key line shows on a fresh visit');
      if (phone) { await page.click('#sb-more'); await page.waitForSelector('#gear', { state: 'visible' }); }
      await page.click('#gear'); await page.waitForSelector('#settings[open]');
      await page.click('#sclose'); await page.waitForSelector('#settings:not([open])', { state: 'attached' });
      if (phone) await page.evaluate(() => { const b = document.querySelector('#sb-more'); if (b && b.getAttribute('aria-expanded') === 'true') b.click(); });
      await page.waitForTimeout(300);
      assert.equal(await shown(page, '#offtoast'), false, T + ': the first-run offline banner is gone once Settings was closed');
      assert.equal(await shown(page, '#nokey'), false, T + ': the no-key line is gone too');
      await page.waitForTimeout(2000);
      assert.equal(await shown(page, '#offtoast'), false, T + ': and it does not come back while the files are saved');
      // the "Saved on this device" toast: under the header, clear of the start card, the tool row and the prompt
      const toast = await rect(page, '#toast'); assert.ok(toast, T + ': Done says what was saved');
      assert.match(await page.textContent('#toast'), /^Saved on this device\. Using No AI/);
      const hdr = await rect(page, 'header');
      assert.ok(toast.top >= hdr.bottom - 1, `${T}: the toast starts under the header (${toast.top} vs ${hdr.bottom})`);
      for (const s of ['#startcard', '#bottom', '#tools', '#barrow']) { const r = await rect(page, s); assert.ok(!overlap(toast, r), `${T}: the toast lies over ${s}: ${JSON.stringify([toast, r])}`); }
    } finally { await ctx.close(); }
  }
  // ── the Pi Zero example on a desktop: its three prompts whole and clickable at rest
  for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1024, height: 768 }]) {
    const { ctx, page, T } = await visit(vp, false);
    try {
      await page.click('#sc-example');
      await page.waitForSelector('#reply .chips.starter .chip'); await page.waitForTimeout(600);
      assert.match(await page.textContent('#reply'), /Describe the enclosure you want, or tap one/);
      const chips = await page.evaluate(() => { const box = document.querySelector('#reply').getBoundingClientRect(); return [...document.querySelectorAll('#reply .chips.starter .chip')].map((c) => { const r = c.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2, hit = document.elementFromPoint(x, y); return { t: c.textContent, op: +getComputedStyle(c).opacity, cut: c.classList.contains('rc-cut'), inBox: r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5, inView: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, hit: !!hit && (hit === c || c.contains(hit)) }; }); });
      assert.deepEqual(chips.map((c) => c.t), ['Compact, honeycomb', 'Rugged, cell pattern', 'Thin, ports open'], T);
      for (const c of chips) assert.deepEqual([c.op, c.cut, c.inBox, c.inView, c.hit], [1, false, true, true, true], `${T}: "${c.t}" is whole, shown and on top at rest: ${JSON.stringify(c)}`);
      { const r = await rect(page, '#reply'), H = vp.height; assert.ok(r.height <= 44.5 && r.top >= H * 0.75, `${T}: and the hint stays ONE slim row, below 75 % of the height (test_ui_prompt): ${JSON.stringify(r)}`); }
      assert.ok(await page.evaluate(() => { const t = document.querySelector('#reply #nokey .nk-t'); return !!t && t.getBoundingClientRect().width > 0 && t.title.startsWith('No AI key'); }), T + ': the no-key chip is in the row, its whole text on hover');
      for (const t of chips.map((c) => c.t)) await page.click(`#reply .chips.starter .chip:text-is("${t}")`, { trial: true, timeout: 3000 }); // actionable: visible, stable, receives the click
    } finally { await ctx.close(); }
  }
  // ── a desktop: the opened reply card ends above the Shell / Cap readout
  {
    const { ctx, page, T } = await visit({ width: 1440, height: 900 }, false);
    try {
      await page.click('#sc-example'); await page.waitForSelector('#reply .chips.starter .chip');
      await page.evaluate(() => window.__af.ask('design an enclosure'));
      await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && /^Wrapped|fitted enclosure/.test(document.querySelector('#reply .txt span')?.textContent || ''); }, null, { timeout: 240000 });
      await page.waitForFunction(() => { const s = document.querySelector('#stats'); return s && s.textContent.trim() && getComputedStyle(s).display !== 'none'; }, null, { timeout: 60000 });
      await page.click('#reply .rc-det'); await page.waitForSelector('#reply[data-sheet="1"], #reply.open'); await page.waitForTimeout(500);
      const card = await rect(page, '#reply'), stats = await rect(page, '#stats');
      assert.ok(card && stats, T + ': the card is open and the readout shows');
      assert.ok(!overlap(card, stats), `${T}: the opened card lies over the Shell / Cap readout: card ${JSON.stringify(card)}, readout ${JSON.stringify(stats)}`);
    } finally { await ctx.close(); }
  }
  // the DEFAULT (START_EMPTY = false): a fresh visit opens the Pi Zero 2 W starter, as before the empty start; no start card, the starter's chips show
  for (const [vp, phone] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
    const { ctx, page, T } = await visit(vp, phone, false);
    try {
      const st = await page.evaluate(() => { const A = window.__af, P = A.S.project; return { start: !!A.S.start, starter: Object.values(P.assets || {}).some((a) => a && a.starter), card: !!document.querySelector('#startcard') && !document.querySelector('#startcard').hidden, empty: document.body.classList.contains('emptystart') }; });
      assert.deepEqual(st, { start: false, starter: true, card: false, empty: false }, T + ': the default fresh visit is the Pi Zero starter, no start card: ' + JSON.stringify(st));
      await page.waitForSelector('#reply .chips.starter .chip', { timeout: 30000 });
    } finally { await ctx.close(); }
  }
  assert.deepEqual(errors, [], 'no page errors');
  console.log('ok test_ui_firstrun');
} finally { await browser.close(); srv.close(); }
