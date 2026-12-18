// Phone and desktop fit checks (Playwright), one browser pass:
//   - the reply card's chips (Heat, Make smaller, Point, More analyses) are each fully tappable (elementFromPoint at the centre hits the chip, never the dismiss x),
//     the chip row scrolls sideways inside its own slot and the x has a slot of its own, at 390x844, 360x740, 320x568 and on a desktop;
//   - the phone Feature menu rows are one line each (the i sits at the row end, not on a second line), so the nine rows fit or scroll cleanly;
//   - the phone Analysis sheet is a full-height sheet (top bar to page bar), not half the view;
//   - desktop: Escape closes the Export list and the next click on Export opens it.
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_replyfit.mjs   (FIT_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_replyfit: Playwright is not available.'); process.exit(0); }
if (!process.env.FIT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
async function visit(w, h, touch) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(600);
  return { ctx, page };
}

// 1. reply chips
for (const [w, h, touch] of [[390, 844, true], [360, 740, true], [320, 568, true], [1440, 900, false]]) {
  const T = `${w}x${h}`, { ctx, page } = await visit(w, h, touch);
  await page.evaluate(() => window.__af.replyCard.setDelays(60000, 60000));
  await (touch ? page.tap('#reply .chips.starter .chip') : page.click('#reply .chips.starter .chip'));
  await page.waitForSelector('#reply .nextstrip [data-an=thermal]', { timeout: 20000 });
  await page.waitForTimeout(400);
  // r17 dry1: at rest no chip shows cut off against the DETAILS slot or the x ("Sli" of Slimmer, "Design an er"): what shows in the row is whole
  const rest = async (what) => { await page.waitForTimeout(250); return page.evaluate(() => { const a = document.querySelector('#reply .rc-acts'), ar = a.getBoundingClientRect(); return [...a.querySelectorAll('.chip, #nokey, .lnk')].filter((c) => { const r = c.getBoundingClientRect(), cs = getComputedStyle(c); return r.width > 0 && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && (r.left < ar.left - 1 || r.right > ar.right + 1); }).map((c) => c.textContent.trim().slice(0, 24)); }).then((cut) => assert.deepEqual(cut, [], `${T}: ${what}: a chip shows cut off at rest: ${cut}`)); };
  await rest('after the reply');
  await page.evaluate(() => { const a = document.querySelector('#reply .rc-acts'); a.scrollLeft = 37; }); await rest('after a part swipe');
  await page.evaluate(() => { const a = document.querySelector('#reply .rc-acts'); a.scrollLeft = 0; }); await page.waitForTimeout(250);
  const r = await page.evaluate(() => {
    const acts = document.querySelector('#reply .rc-acts'), x = document.querySelector('#reply .rc-x'), out = [];
    const lap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    for (const c of document.querySelectorAll('#reply .nextstrip .chip')) {
      c.scrollIntoView({ inline: 'nearest', block: 'nearest' }); // the row scrolls sideways: each chip is reachable
      const b = c.getBoundingClientRect(), el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2), a = acts.getBoundingClientRect();
      out.push({ t: c.textContent.replace(/ · .*/, ''), h: Math.round(b.height), hit: !!el && (el === c || c.contains(el)), inSlot: b.left >= a.left - 1.5 && b.right <= a.right + 1.5, dbg: [b.left, b.right, a.left, a.right].map(Math.round).join(','), underX: lap(b, x.getBoundingClientRect()) });
    }
    return { out, xOverActs: lap(x.getBoundingClientRect(), acts.getBoundingClientRect()), xh: x.getBoundingClientRect().height, wide: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  assert.deepEqual(r.out.map((c) => c.t), ['Heat', 'Make smaller', 'Point', 'More analyses'], T);
  for (const c of r.out) { assert.ok(c.hit, `${T}: a tap on ${c.t} hits the chip`); assert.ok(c.inSlot, `${T}: ${c.t} sits wholly inside the chip row ${c.dbg}`); assert.equal(c.underX, false, `${T}: ${c.t} is not under the x`); assert.ok(c.h >= (touch ? 44 : 40), `${T}: ${c.t} is ${c.h} px tall`); }
  assert.equal(r.xOverActs, false, `${T}: the x has its own slot`); assert.ok(r.xh >= (touch ? 44 : 40), `${T}: the x is ${r.xh} px`); assert.equal(r.wide, false, `${T}: no sideways page scroll`);
  if (touch && w === 390) {
    // r17 integration: the "building… N s" badge is a status, never hidden as a cut chip (a phone showed no build cue at all while it was marked cut)
    const seen = await page.evaluate(async () => { window.__af.rebuild(); const out = []; for (let i = 0; i < 100 && window.__af.buildGate.isBuilding(); i++) { const b = document.querySelector('#reply .nsb'); if (b) { const r = b.getBoundingClientRect(), at = (x) => { const e = document.elementFromPoint(x, r.top + r.height / 2); return !!e && b.contains(e); }, d = document.querySelector('#reply .rc-det'), dr = d && d.getBoundingClientRect(); out.push({ cut: b.classList.contains('rc-cut'), op: +getComputedStyle(b).opacity, whole: r.width > 0 && at(r.left + 2) && at(r.left + r.width / 2) && at(r.right - 2) && b.scrollWidth <= b.clientWidth + 1 && r.left >= 0 && r.right <= innerWidth, underDet: !!dr && r.left < dr.right && dr.left < r.right && r.top < dr.bottom && dr.top < r.bottom, text: b.textContent }); } await new Promise((r) => setTimeout(r, 100)); } return out; });
    assert.ok(seen.length, `${T}: the rebuild showed the building badge`);
    for (const s of seen) assert.ok(!s.cut && s.op > 0, `${T}: the building badge shows while the model builds ${JSON.stringify(s)}`);
    for (const s of seen) assert.ok(s.whole && !s.underDet && /^building… \d+ s$/.test(s.text), `${T}: r18 dry1: the building badge reads whole at rest in its own slot, never behind DETAILS ${JSON.stringify(s)}`);
    await page.waitForFunction(() => !window.__af.buildGate.isBuilding(), null, { timeout: 60000 }); await page.waitForTimeout(300);
    // r17 integration: a queued tap replayed when the build lands (a programmatic click) reaches its chip even if the chip is cut by then; it used to be
    // swallowed by the cut-chip guard (the label shrinks from "… · waiting for the build…" and moves the chip), so the queued Heat never opened
    const reached = await page.evaluate(() => {
      const a = document.querySelector('#reply .rc-acts'); a.scrollLeft = 0; const ar = a.getBoundingClientRect();
      const c = [...a.querySelectorAll('.nextstrip .chip[data-label]')].find((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < ar.left - 0.5 || r.right > ar.right + 0.5); }); // a chip outside the slot, as the replayed one was
      if (!c) return 'no chip lies outside the slot';
      let hit = false; c.addEventListener('click', (e) => { hit = true; e.stopImmediatePropagation(); e.preventDefault(); }, { capture: true, once: true }); /* the chip itself does not act */ c.classList.add('rc-cut'); c.click(); return hit ? true : c.dataset.label + ' ' + c.className;
    });
    assert.equal(reached, true, `${T}: a programmatic click on a cut chip still reaches it`);
  }
  // a real tap on Heat runs Heat (not the x): the card is still there
  await page.evaluate(() => document.querySelector('#reply [data-an=thermal]').scrollIntoView({ inline: 'nearest' }));
  const box = await page.locator('#reply [data-an=thermal]').boundingBox();
  if (touch) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => !document.querySelector('#reply').hidden), true, `${T}: the tap on Heat did not dismiss the card`);
  await ctx.close();
}

// 2. the phone Feature menu
for (const [w, h] of [[390, 844], [360, 740], [320, 568]]) {
  const T = `${w}x${h}`, { ctx, page } = await visit(w, h, true);
  await page.tap('#dock-more'); await page.tap('#t-feature'); await page.waitForTimeout(300);
  const m = await page.evaluate(() => {
    const p = document.querySelector('#pop-feature'), pr = p.getBoundingClientRect();
    return { rows: [...p.querySelectorAll('.mrow')].map((r) => { const b = r.getBoundingClientRect(), i = r.querySelector('.mtip').getBoundingClientRect(), mi = r.querySelector('.mi').getBoundingClientRect(); return { n: r.querySelector('.mtx').textContent, h: b.height, inline: Math.abs((i.top + i.height / 2) - (mi.top + mi.height / 2)) < 2 && i.left >= mi.right - 1 }; }), scrolls: p.scrollHeight > p.clientHeight + 1, top: pr.top, bottom: pr.bottom };
  });
  assert.equal(m.rows.length, 9, T + ': nine rows'); assert.ok(m.rows.every((r) => r.inline), `${T}: the i is inline at the row end`); assert.ok(m.rows.every((r) => r.h <= 52), `${T}: rows are one line (${m.rows.map((r) => Math.round(r.h))})`);
  assert.ok(m.top >= 0 && m.bottom <= h, `${T}: the menu is on screen`);
  if (!m.scrolls) { /* everything shows */ } else { await page.evaluate(() => { const p = document.querySelector('#pop-feature'); p.scrollTop = p.scrollHeight; }); }
  const last = await page.evaluate(() => { const p = document.querySelector('#pop-feature'), pr = p.getBoundingClientRect(), b = [...p.querySelectorAll('.mrow')].pop().getBoundingClientRect(); return b.bottom <= pr.bottom + 1; });
  assert.ok(last, `${T}: Label recess is reachable (visible, or after scrolling inside the menu)`);
  await ctx.close();
}

// 3. the phone Analysis sheet is full height
for (const [w, h] of [[390, 844], [360, 740]]) {
  const T = `${w}x${h}`, { ctx, page } = await visit(w, h, true);
  await page.tap('#ptabs [data-page=analysis]'); await page.waitForTimeout(500);
  const s = await page.evaluate(() => { const l = document.querySelector('#left').getBoundingClientRect(), t = document.querySelector('#botstrip').getBoundingClientRect(), hd = document.querySelector('header').getBoundingClientRect(); return { top: l.top, bottom: l.bottom, h: l.height, strip: t.top, header: hd.bottom, vh: innerHeight }; });
  assert.ok(s.h >= s.vh * 0.75, `${T}: the Analysis sheet is ${Math.round(s.h)} of ${s.vh} px`);
  assert.ok(s.bottom <= s.strip + 0.5 && s.strip - s.bottom <= 16, `${T}: it ends just above the page bar (${Math.round(s.bottom)} vs ${Math.round(s.strip)})`);
  assert.ok(s.top >= s.header - 20, `${T}: it starts under the header`);
  await ctx.close();
}

// 4. desktop: Escape closes Export, the next click opens it
{
  const { ctx, page } = await visit(1440, 900, false);
  const open = () => page.evaluate(() => { const m = document.querySelector('#expm'); return !m.hidden && !!m.querySelector('button')?.offsetParent; });
  await page.click('#exp'); assert.equal(await open(), true, 'Export opens');
  await page.keyboard.press('Escape'); assert.equal(await open(), false, 'Escape closes it');
  await page.click('#exp'); assert.equal(await open(), true, 'the next click opens it (the STEP item shows)');
  assert.equal(await page.isVisible('#expm button:has-text("STEP")'), true);
  await page.click('#exp'); assert.equal(await open(), false, 'a click on Export while open closes it');
  await ctx.close();
}
assert.deepEqual(errors, [], errors.join('\n'));
// 5. desktop (Q4): the chips of a design reply do not move when the measured headline and the late levers (Slimmer, Organic, Roomier) arrive seconds later,
//    so a pointer resting on More analyses still hits it, and the click opens the Analysis page
{
  const { ctx, page } = await visit(1440, 900, false);
  await page.click('#reply .chips.starter .chip');
  await page.waitForSelector('#reply .nextstrip [data-act=more]', { timeout: 20000 });
  const rect = () => page.evaluate(() => { const b = document.querySelector('#reply [data-act=more]').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width) }; });
  await page.waitForTimeout(200); const r0 = await rect();
  await page.mouse.move(r0.x + r0.w / 2, r0.y + 10);
  await page.waitForSelector('#reply [data-act=slimmer]', { timeout: 90000 }); await page.waitForTimeout(600);
  const r1 = await rect(), hit = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && !!e.closest('[data-act=more]'); }, [r0.x + r0.w / 2, r0.y + 10]);
  assert.deepEqual(r1, r0, 'More analyses keeps its place when the late levers and the headline arrive');
  assert.ok(hit, 'the resting pointer is still on More analyses');
  const order = await page.evaluate(() => [...document.querySelectorAll('#reply .nextstrip .chip')].map((c) => c.dataset.label));
  assert.deepEqual(order.slice(0, 4), ['Heat', 'Make smaller', 'Point', 'More analyses'], 'the chips shown first keep their order: ' + order.join(', '));
  assert.deepEqual(order.slice(4, 7), ['Slimmer', 'Organic', 'Roomier'], 'the levers follow, in the phone order: ' + order.join(', '));
  await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'analysis', 'the click on the resting pointer opens Analysis');
  await ctx.close();
}

await browser.close(); srv.close();
console.log('test_ui_replyfit: ok');
