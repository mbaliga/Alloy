// The prompt stack and point-at-part, measured with getBoundingClientRect / elementFromPoint (Playwright), desktop 1440x900 and phone 390x844 (touch):
//  (1) phone: the tools and the prompt are ONE row (tools left, 10 px gutters, 44 px targets; the tools are one button that opens a flyout above the row);
//  (2) opening the prompt keeps the tools beside it and grows upward only, on both sizes;
//  (3) first load and after the PCB template: the middle 60 % x 60 % of the viewport holds only the canvas (the no-key note and the hint are one slim row above the bar);
//  (4) after a pick the panel folds to the compact bar with the chip, the one-tap actions are ONE scrolling row above it (<= 44 px), the no-key note is hidden and
//      the picked point is still the canvas.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_prompt.mjs        (SHOTS=<dir> saves screenshots; PROMPT_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_prompt: Playwright is not available.'); process.exit(0); }
if (!process.env.PROMPT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const base = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const VIEWS = [['desktop', { width: 1440, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]];
const R = (page, sel) => page.evaluate((q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height, vis: r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none' }; }, sel);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
/** Everything that is not the canvas inside the middle 60 % x 60 % of the viewport (sampled every 8 px), by the id of what is there. */
const centre = (page) => page.evaluate(() => {
  const W = innerWidth, H = innerHeight, out = {};
  for (let x = W * 0.2; x <= W * 0.8; x += 8) for (let y = H * 0.2; y <= H * 0.8; y += 8) {
    const e = document.elementFromPoint(x, y); if (!e || e.tagName === 'CANVAS') continue;
    const k = (e.closest('[id]') || e).id || e.tagName; out[k] = (out[k] || 0) + 1;
  }
  return out;
});
/** The 5x5 grid over the central 50 % x 50 % (25 %..75 % on both axes): ids of everything that is not the canvas. Desktop's docked left panel is allowed left of x = 25 %, which the grid never samples. */
const grid5 = (page) => page.evaluate(() => {
  const W = innerWidth, H = innerHeight, out = {};
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    const e = document.elementFromPoint(W * (0.25 + 0.5 * i / 4), H * (0.25 + 0.5 * j / 4)); if (!e || e.tagName === 'CANVAS') continue;
    const k = (e.closest('[id]') || e).id || e.tagName; out[k] = (out[k] || 0) + 1;
  }
  return out;
});
/** Floating result/view overlays (the compass, the colour legend, the probe) must lie entirely outside the central 50 % x 50 % when shown (rectangles, not just samples). */
const outsideCentral = async (page, label) => {
  const bad = await page.evaluate(() => { const W = innerWidth, H = innerHeight, out = []; for (const q of ['#viewkit', '#vk-cv', '#legend', '#probe', '#rail']) { const e = document.querySelector(q); if (!e) continue; const cs = getComputedStyle(e); if (e.hidden || cs.display === 'none' || cs.visibility === 'hidden') continue; const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; if (r.right > W * 0.25 + 0.5 && r.left < W * 0.75 - 0.5 && r.bottom > H * 0.25 + 0.5 && r.top < H * 0.75 - 0.5) out.push([q, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]); } return out; });
  assert.deepEqual(bad, [], label + ': the compass, rail, legend and probe lie outside the central region');
};
const DOCKED = new Set(['left', 'inspsec', 'p-layers', 'p-params', 'p-check', 'p-analyze', 'insp']); // the docked side panels of a desktop window (they are not floating cards); a phone has none open
const CARDS = ['#nokey', '#reply', '#selbar', '#pf-acts', '#promptbar', '#dock', '#botstrip'];
const cardsOutOfCentre = async (page, label) => {
  const { W, H } = await page.evaluate(() => ({ W: innerWidth, H: innerHeight }));
  for (const q of CARDS) { const r = await R(page, q); if (!r || !r.vis) continue; assert.ok(r.l >= W * 0.8 || r.r <= W * 0.2 || r.t >= H * 0.8 - 0.5 || r.b <= H * 0.2, `${label}: ${q} sits outside the middle 60 % x 60 %: ${JSON.stringify(r)}`); }
};
const rowChecks = async (page, name, closed) => {
  const d = await R(page, '#dock'), p = await R(page, '#promptbar'), W = await page.evaluate(() => innerWidth);
  assert.ok(d.vis && p.vis, name + ': both visible');
  assert.ok(d.r <= p.l + 1, `${name}: tools left of the prompt: ${JSON.stringify({ d, p })}`);
  near(d.b, p.b, 1, name + ': one row (bottoms line up)');
  if (closed) { near(d.t, p.t, 1, name + ': same height when closed'); near((d.t + d.b) / 2, (p.t + p.b) / 2, 1, name + ': same centre line'); }
  return { d, p, W };
};

for (const [name, vp, touch] of VIEWS) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }); const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}-${n}.png`) }); };
  const tap = (sel) => (touch ? page.tap(sel) : page.click(sel));
  await page.goto(base + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.__af.S.cfg.key), '', 'no model is configured');

  // ── (3) first load: nothing but the canvas in the middle; one slim row above the bar holds the hint and the no-key note
  let c = await centre(page);
  const floating = Object.keys(c).filter((k) => !DOCKED.has(k));
  assert.deepEqual(floating, [], `${name}: first load, only the canvas (and the docked side panels) in the middle: ${JSON.stringify(c)}`);
  if (name === 'phone') assert.deepEqual(c, {}, 'phone: the middle is the canvas and nothing else');
  await cardsOutOfCentre(page, name + ' first load');
  assert.deepEqual(await grid5(page), {}, name + ': first load, the 5x5 grid over the central 50 % x 50 % is all canvas');
  await outsideCentral(page, name + ' first load');
  { const { H } = await page.evaluate(() => ({ H: innerHeight })); for (const q of ['#reply', '#nokey']) { const r = await R(page, q); if (r.vis) { assert.ok(r.t >= H * 0.75, `${name}: ${q} starts below 75 % of the height: ${JSON.stringify(r)}`); assert.ok(r.h <= 44.5, `${q} is one slim line`); } } }
  const nk = await R(page, '#nokey'), rp = await R(page, '#reply'), bar = await R(page, '#barrow');
  assert.ok(nk.vis && rp.vis, 'the no-key note and the hint are on the first screen');
  assert.ok(await page.evaluate(() => !!document.querySelector('#reply #nokey')), 'the no-key note is a chip inside the hint row, not a second card');
  assert.ok(rp.h <= 44 && rp.b <= bar.t, `${name}: the hint row is one slim line just above the bar: ${JSON.stringify({ rp, bar })}`);
  assert.ok(bar.t - rp.b <= 16, name + ': anchored just above the bar');
  assert.equal(await page.evaluate(() => { const e = document.querySelector('#reply .txt>span'); return getComputedStyle(e).whiteSpace + '/' + getComputedStyle(e).textOverflow; }), 'nowrap/ellipsis', 'single line, ellipsis');
  await shot('first');

  // ── (1)(2) one row, closed and open
  const closed = await rowChecks(page, name + ' closed', true);
  if (name === 'phone') {
    near(closed.d.l, 10, 1, 'phone: 10 px left gutter'); near(closed.W - closed.p.r, 10, 1, 'phone: 10 px right gutter');
    assert.ok(closed.d.w < 60, 'the tools are one button wide, not six');
    const mb = await R(page, '#dock-more'); assert.ok(mb.vis && mb.w >= 44 && mb.h >= 44, 'one tools button, 44 px: ' + JSON.stringify(mb));
    for (const q of ['#spark', '#send']) { const r = await R(page, q); assert.ok(r.w >= 44 && r.h >= 44, `${q} stays 44 px: ${JSON.stringify(r)}`); }
    const ta = await R(page, '#ask'); assert.ok(ta.w >= 90, 'the prompt box is what shrinks, and still has room: ' + ta.w);
    near((closed.d.l + closed.p.r) / 2, closed.W / 2, 1, 'the row is centred');
    // the flyout: above the row, the seven tools at 44 px, the row itself unchanged
    await tap('#dock-more'); await page.waitForSelector('#dock.tools-open .dfly');
    const fly = await R(page, '#dock .dfly'), btns = await page.$$eval('#dock .dfly button', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return [r.width, r.height]; }));
    assert.ok(fly.b <= closed.d.t, 'the flyout sits above the row: ' + JSON.stringify(fly)); assert.ok(fly.l >= 8 && fly.r <= closed.W - 8, 'and inside the screen');
    assert.equal(btns.length, 7); assert.ok(btns.every(([w, h]) => w >= 43.5 && h >= 43.5), 'tools are 44 px: ' + JSON.stringify(btns));
    const after = await R(page, '#dock'); near(after.t, closed.d.t, 0.5, 'the flyout does not move the row'); near((await R(page, '#promptbar')).t, closed.p.t, 0.5, 'nor the prompt');
    await shot('flyout');
    await tap('#dock .dfly [data-mode=measure]'); assert.equal(await page.evaluate(() => document.querySelector('#dock').classList.contains('tools-open')), false, 'choosing a mode closes the flyout');
    await tap('#dock-more'); await tap('#dock .dfly [data-mode=orbit]'); // back to Select
  } else {
    near(closed.d.l, closed.W / 2 - 360, 2, 'desktop: the stack is centred');
    assert.ok((await page.$$eval('#dock .dfly button', (b) => b.filter((x) => x.getBoundingClientRect().width > 0).length)) === 7, 'desktop: the seven tools are visible beside the prompt');
  }
  await tap('#spark'); await page.waitForSelector('#promptbar.open');
  const open = await rowChecks(page, name + ' open', false);
  assert.ok(open.p.h > closed.p.h + 40, name + ': the opened prompt is taller'); near(open.p.b, closed.p.b, 1, name + ': it grows upward only (bottom edge fixed)'); near(open.d.b, closed.d.b, 1, name + ': the tools do not move');
  near(open.d.l, closed.d.l, 1, name + ': the tools keep their place'); assert.ok(open.d.h <= closed.d.h + 1, name + ': the tools do not stretch');
  assert.ok(open.p.t > 0 && open.p.t >= (await R(page, 'header')).b, name + ': and it stays under the header');
  await shot('open');

  await ctx.close();
}

// ── (4) point at a part (the box and lid project, no model)
for (const [name, vp, touch] of VIEWS) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }); const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}-${n}.png`) }); };
  const tap = (sel) => (touch ? page.tap(sel) : page.click(sel));
  await page.goto(base + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(1200);
  await cardsOutOfCentre(page, name + ' box start');
  await tap('#spark'); await page.waitForSelector('#promptbar.open');
  // ── (4) point at a part: the pick folds the panel; the actions are one row above the bar
  await tap('#pf-pick'); assert.equal(await page.evaluate(() => window.__af.S.focusPick), true);
  assert.equal((await R(page, '#nokey')).vis, false, 'the no-key note is hidden while a pick is in progress');
  { // while picking, the panel is the slim hint line only, docked just above the bar; the middle is all canvas
    const H = vp.height, pr = await R(page, '#promptbar'), pfr = await R(page, '#pfocus'), hint = await R(page, '#pf-hint'), cancel = await R(page, '#pclose');
    for (const [q, r] of [['#promptbar', pr], ['#pfocus', pfr]]) assert.ok(r.t >= H * 0.82, `${name}: ${q} stays below 82 % of the height while picking: ${JSON.stringify(r)}`);
    assert.ok(pr.h <= 48 && hint.vis && cancel.vis, `${name}: the panel is one slim line (hint + cancel): ${JSON.stringify({ pr, hint, cancel })}`);
    assert.equal((await R(page, '#ask')).vis, false, 'no prompt box while picking'); assert.equal((await R(page, '#pf-sel')).vis, false, 'no Selected button while picking');
    assert.ok((await R(page, '#pf-pick')).vis && (await R(page, '#pf-pick')).w <= 48, 'Point stays as a pressed icon (tap again to cancel) beside the close button');
    assert.deepEqual(await grid5(page), {}, `${name}: picking, the 5x5 grid over the central 50 % x 50 % is all canvas`);
    // the right-hand view toolkit (ISO corner, the axes triad) is not canvas: using it must not break the pick state
    await tap('#vk-iso'); await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.__af.S.focusPick), true, name + ': ISO in the toolkit leaves the pick on');
    { const tip = await page.evaluate(() => { const v = window.__vk.tips().find((t) => t.view === 'top'), r = document.querySelector('#vk-cv').getBoundingClientRect(), k = r.width / 176; return [r.left + v.x * k, r.top + v.y * k]; });
      if (touch) await page.touchscreen.tap(tip[0], tip[1]); else await page.mouse.click(tip[0], tip[1]); }
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__af.S.focusPick), true, name + ': a triad tip in the toolkit leaves the pick on');
    assert.equal(await page.evaluate(() => document.body.classList.contains('focuspick')), true, name + ': body.focuspick still on after the toolkit');
    await tap('#vk-iso'); await page.waitForTimeout(500); assert.equal(await page.evaluate(() => window.__af.S.focusPick), true, name + ': pick on after ISO again');
    assert.equal(await page.getAttribute('#pf-pick', 'aria-pressed'), 'true', name + ': Point still shows pressed');
    // a tap on empty canvas (30 % x 20 % of the viewport) cancels the pick
    { const pt = [vp.width * 0.3, vp.height * 0.2];
      assert.equal(await page.evaluate((a) => window.__af.view.pickAt(a[0], a[1]), pt), null, name + ': 30 % x 20 % is empty canvas');
      if (touch) await page.touchscreen.tap(pt[0], pt[1]); else await page.mouse.click(pt[0], pt[1]);
      await page.waitForFunction(() => !window.__af.S.focusPick, null, { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.body.classList.contains('focuspick')), false, name + ': a tap at 30 % x 20 % cancelled the pick');
      await page.waitForTimeout(300); await tap('#pf-pick'); assert.equal(await page.evaluate(() => window.__af.S.focusPick), true); }
    // an empty-canvas click or tap cancels the pick and leaves the focus alone
    const empty = await page.evaluate(() => { const v = window.__af.view; for (let y = 0.3; y < 0.75; y += 0.05) for (let x = 0.3; x < 0.75; x += 0.05) { const px = innerWidth * x, py = innerHeight * y; if (!v.pickAt(px, py)) return [px, py]; } return null; });
    assert.ok(empty, 'there is empty canvas to click');
    const prev = await page.evaluate(() => window.__af.S.focus);
    if (touch) await page.touchscreen.tap(empty[0], empty[1]); else await page.mouse.click(empty[0], empty[1]);
    await page.waitForFunction(() => !window.__af.S.focusPick, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => document.body.classList.contains('focuspick')), false, 'body.focuspick is off');
    assert.equal((await R(page, '#pf-hint')).vis, false, '#pf-hint is hidden'); assert.equal(await page.getAttribute('#pf-pick', 'aria-pressed'), 'false');
    assert.deepEqual(await page.evaluate(() => window.__af.S.focus), prev, 'the previous focus is unchanged');
    await page.waitForTimeout(300); await tap('#pf-pick'); assert.equal(await page.evaluate(() => window.__af.S.focusPick), true);
  }
  const at = await page.evaluate(() => { const b = window.__af.S.result.bodies.find((x) => x.name === 'Base'); const m = b.bbox.min.map((v, i) => (v + b.bbox.max[i]) / 2); return window.__af.view.toScreen([m[0], m[1] - 20, b.bbox.max[2]]); });
  const hit = await page.evaluate((a) => window.__af.view.pickAt(a[0], a[1]), at); assert.ok(hit && hit.body, 'the view picks a body at that spot');
  if (touch) await page.touchscreen.tap(at[0], at[1]); else await page.mouse.click(at[0], at[1]);
  await page.waitForFunction(() => !!window.__af.S.focus, null, { timeout: 10000 }); await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.querySelector('#promptbar').classList.contains('open')), false, name + ': the panel folded to the compact bar');
  assert.match(await page.textContent('#pf-name'), /^Base, \w+ face$/, 'the chip names the part');
  assert.ok((await R(page, '#pf-chip')).vis, 'the chip is visible on the folded bar');
  assert.equal((await R(page, '#nokey')).vis, false, 'the no-key note is hidden while a focus exists');
  const fb = await R(page, '#promptbar'), fd = await R(page, '#dock'), acts = await R(page, '#pf-acts');
  assert.ok(fd.r <= fb.l + 1 && Math.abs(fd.b - fb.b) <= 1, name + ': the tools are still beside the folded bar');
  assert.ok(acts.vis && acts.h <= 44.5 && acts.h >= 30, `${name}: one row of one-tap actions, at most 44 px tall: ${JSON.stringify(acts)}`);
  assert.ok(acts.b <= fb.t + 0.5, name + ': the actions sit above the bar');
  assert.ok(acts.t - (await R(page, '#reply')).b > -0.5 || !(await R(page, '#reply')).vis, 'the actions do not overlap the reply card');
  const rows = await page.$$eval('#pf-acts .pact', (b) => [...new Set(b.map((x) => Math.round(x.getBoundingClientRect().top)))].length); assert.equal(rows, 1, 'a single row of actions (scrolls sideways)');
  assert.ok(await page.evaluate(() => { const e = document.querySelector('#pf-acts'); return getComputedStyle(e).overflowX === 'auto' || getComputedStyle(e).overflowX === 'scroll'; }), 'scrolls horizontally');
  if (touch) { const pa = await page.$$eval('#pf-acts .pact', (b) => b.map((x) => x.getBoundingClientRect().height)); assert.ok(pa.every((h) => h >= 43.5), 'actions are 44 px on touch'); }
  const top = await page.evaluate((a) => { const e = document.elementFromPoint(a[0], a[1]); return e && e.tagName; }, at);
  assert.equal(top, 'CANVAS', `${name}: the picked point is still the canvas (got ${top})`);
  assert.deepEqual(await grid5(page), {}, `${name}: after a pick, the 5x5 grid over the central 50 % x 50 % is all canvas`);
  await shot('picked');
  // clearing the chip hides the row
  await tap('#pf-clear');
  await page.waitForFunction(() => !window.__af.S.focus); assert.equal((await R(page, '#pf-acts')).vis, false, 'no focus, no action row');
  await ctx.close();
}

// ── (3b) after loading the PCB enclosure template
for (const [name, vp, touch] of VIEWS) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }); const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  await page.goto(base + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(800);
  if (touch) { // a phone reaches Templates by touch: the header "..." first, then Template, then the item
    await page.tap('#hmore'); await page.waitForSelector('#hsec.open #tmpl', { state: 'visible' }); await page.tap('#tmpl');
    await page.waitForSelector('#tmplm:not([hidden]) [data-tmpl="pcb-enclosure"]', { state: 'visible' }); await page.tap('#tmplm [data-tmpl="pcb-enclosure"]');
  } else await page.evaluate(() => document.querySelector('#tmplm [data-tmpl="pcb-enclosure"]').click());
  await page.waitForSelector('dialog.confirm[open]'); await (touch ? page.tap('dialog.confirm [data-act=confirm]') : page.click('dialog.confirm [data-act=confirm]'));
  await page.waitForFunction(() => /PCB enclosure template/.test(document.querySelector('#reply').textContent), null, { timeout: 30000 }); await page.waitForTimeout(600);
  const c = await centre(page);
  assert.deepEqual(Object.keys(c).filter((k) => !DOCKED.has(k)), [], `${name}: after the template only the canvas (and docked panels) in the middle: ${JSON.stringify(c)}`);
  if (name === 'phone') assert.deepEqual(c, {}, 'phone: after the template the middle is the canvas');
  await cardsOutOfCentre(page, name + ' template');
  assert.deepEqual(await grid5(page), {}, name + ': after the template, the 5x5 grid over the central 50 % x 50 % is all canvas');
  await outsideCentral(page, name + ' template');
  for (const q of ['#reply', '#nokey']) { const r = await R(page, q); if (r.vis) assert.ok(r.t >= vp.height * 0.75 && r.h <= 44.5, `${name}: ${q} below 75 % and one slim line: ${JSON.stringify(r)}`); }
  const rp = await R(page, '#reply'), bar = await R(page, '#barrow'); assert.ok(rp.vis && rp.h <= 44 && rp.b <= bar.t, name + ': one slim row above the bar: ' + JSON.stringify(rp));
  const cards = await page.evaluate(() => ['#nokey', '#reply'].filter((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }).map((q) => q + (document.querySelector(q).parentElement.id || document.querySelector(q).parentElement.className)));
  assert.ok(cards.length <= 2 && !(await page.evaluate(() => { const a = document.querySelector('#nokey').getBoundingClientRect(), b = document.querySelector('#reply').getBoundingClientRect(); return !document.querySelector('#reply #nokey') && a.width > 0 && b.width > 0; })), name + ': never two stacked cards: ' + cards);
  // a press anywhere else collapses the hint; the no-key note stays as the same slim row, still one row, never over the middle
  await page.mouse.click(vp.width / 2, vp.height / 2); await page.waitForTimeout(300);
  assert.equal((await R(page, '#reply')).vis, false, name + ': the hint collapsed after an interaction: ' + await page.evaluate(() => document.querySelector('#reply').dataset.passive + '/' + document.querySelector('#reply').textContent.slice(0, 80)));
  const nk = await R(page, '#nokey'); assert.ok(nk.vis && nk.h <= 44 && nk.b <= (await R(page, '#barrow')).t, name + ': the no-key note is the one slim row: ' + JSON.stringify(nk));
  await cardsOutOfCentre(page, name + ' collapsed');
  await ctx.close();
}
// ── (4b) a reply longer than one line is the slim line; a tap on its words opens a bottom sheet over the model, only on demand
for (const [name, vp, touch] of VIEWS) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }); const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  const tap = (sel) => (touch ? page.tap(sel) : page.click(sel));
  await page.goto(base + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(1000);
  await page.fill('#ask', 'make the walls 3 mm thick'); await tap('#send');
  await page.waitForFunction(() => { const r = document.querySelector('#reply'); return !r.hidden && /\S/.test(r.textContent) && !/^(Thinking|Reading)/.test(r.textContent.trim()); }, null, { timeout: 30000 }); await page.waitForTimeout(500);
  await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.fill('#ask', ''); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.waitForTimeout(400); // a sentence left in the box would grow the bar
  const rp = await R(page, '#reply'), bar = await R(page, '#barrow');
  assert.ok(rp.vis && rp.h <= 44.5 && rp.b <= bar.t + 0.5 && rp.t >= vp.height * 0.75, `${name}: a reply is one slim line below 75 %: ${JSON.stringify({ rp, bar })}`);
  assert.deepEqual(await grid5(page), {}, `${name}: with a reply showing, the 5x5 grid is all canvas`);
  await tap('#reply .txt'); await page.waitForTimeout(300);
  assert.equal(await page.getAttribute('#reply', 'data-sheet'), '1', name + ': a tap on the words opens the sheet');
  const sh = await R(page, '#reply'); assert.ok(sh.vis && sh.b <= bar.t + 0.5 && sh.h > 44.5, `${name}: the sheet sits just above the bar and is taller than the line: ${JSON.stringify(sh)}`);
  await tap('#reply .txt'); await page.waitForTimeout(300);
  assert.equal(await page.getAttribute('#reply', 'data-sheet'), '', name + ': a second tap closes it'); assert.ok((await R(page, '#reply')).h <= 44.5, name + ': back to one line');
  await ctx.close();
}
// ── (4c) a pick on the top of Base, the top of Lid and the side of Base; a draft in the box; a focus together with a reply
for (const [name, vp, touch] of VIEWS) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }); const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  const tap = (sel) => (touch ? page.tap(sel) : page.click(sel));
  const H = vp.height, W = vp.width;
  await page.goto(base + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(1200);
  const pickOn = async (bn, view) => {
    await page.evaluate((v) => { window.__af.S.focus = null; window.__af.view.setView(v); }, view); await page.waitForTimeout(500);
    if (!(await page.evaluate(() => window.__af.S.focusPick))) { if (!(await R(page, '#pf-pick')).vis) await tap('#spark'); await page.waitForSelector('#promptbar.open'); await tap('#pf-pick'); }
    const pr = await R(page, '#promptbar'); assert.ok(pr.t >= H * 0.82, `${name}: the prompt panel while picking starts below 82 %: ${JSON.stringify(pr)}`);
    const at = await page.evaluate(([n, v]) => { const b = window.__af.S.result.bodies.find((x) => x.name === n), m = b.bbox.min.map((q, i) => (q + b.bbox.max[i]) / 2); return window.__af.view.toScreen(v === 'top' ? [m[0], m[1], b.bbox.max[2]] : [m[0], b.bbox.min[1], m[2]]); }, [bn, view]);
    assert.ok(await page.evaluate((a) => !!window.__af.view.pickAt(a[0], a[1]), at), `${bn} ${view}: the view picks a body there`);
    if (touch) await page.touchscreen.tap(at[0], at[1]); else await page.mouse.click(at[0], at[1]);
    await page.waitForFunction(() => !!window.__af.S.focus && !window.__af.S.focusPick, null, { timeout: 10000 }); await page.waitForTimeout(500);
    return at;
  };
  const checkRow = async (label, at) => {
    const acts = await R(page, '#pf-acts'), chip = await R(page, '#pf-chip');
    assert.ok(acts.vis && chip.vis, `${label}: the chip and the actions are visible`);
    assert.ok(acts.t >= H * 0.75 && chip.t >= H * 0.75, `${label}: the chip and the action row start below 75 %: ${JSON.stringify({ acts, chip })}`);
    assert.deepEqual(await grid5(page), {}, `${label}: the 5x5 grid over the central 50 % x 50 % is all canvas`);
    if (at) assert.equal(await page.evaluate((a) => document.elementFromPoint(a[0], a[1]).tagName, at), 'CANVAS', `${label}: the picked point is the canvas`);
    const bs = await page.$$eval('#pf-acts .pact', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return { l: r.left, r: r.right, h: r.height }; }));
    assert.ok(bs.slice(0, 2).every((r) => r.l >= 0 && r.r <= W), `${label}: the first two actions are fully on screen: ${JSON.stringify(bs.slice(0, 2))}`);
    if (touch) assert.ok(bs.every((r) => r.h >= 43.5), `${label}: actions are >= 44 px on touch`);
    assert.equal(await page.$$eval('#pf-acts .pact', (b) => new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size), 1, `${label}: one row`);
  };
  for (const [bn, view] of [['Base', 'top'], ['Lid', 'top'], ['Base', 'front']]) { const at = await pickOn(bn, view); await checkRow(`${name} ${bn} ${view}`, at); }
  // r16 Q2: "add vents here" on Base's front answers in the reply ("Added … vent slots", or "Nothing changed: there is no room for vents there." where they do
  // not fit, which has no Undo). On a phone any such reply takes the actions' row: it never starts above 75 % + 4 px, its words are not cut, and it hides by
  // itself after a few seconds so the actions come back (a reply without Undo used to sit above them, at 71 %). The no-Undo reply is checked below too.
  if (touch) {
    await tap('#pf-acts .pact:has-text("add vents here")');
    await page.waitForFunction(() => /vent/i.test(document.querySelector('#reply').textContent) && !document.querySelector('#reply').hidden, null, { timeout: 30000 }).catch(async (e) => { throw new Error(`no reply about the vents: ${await page.evaluate(() => [document.querySelector('#reply').hidden, document.querySelector('#reply').textContent, JSON.stringify(window.__af.S.focus)].join(' | '))}`); });
    for (const when of ['at once', 'after 3 s']) {
      if (when !== 'at once') await page.waitForTimeout(3000);
      const rp = await R(page, '#reply'); if (!rp.vis) break;
      assert.ok(rp.t >= H * 0.75 + 4 - 0.5, `${name} vents reply ${when}: top ${rp.t} is below 75 % + 4 px`);
      assert.deepEqual(await grid5(page), {}, `${name} vents reply ${when}: the 5x5 grid is all canvas`);
      const cut = await page.evaluate(() => { const s = document.querySelector('#reply .txt span'); return s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1; });
      assert.equal(cut, false, `${name} vents reply ${when}: the words are whole, not "Nothing chang…"`);
    }
    await page.waitForFunction(() => document.querySelector('#reply').hidden, null, { timeout: 15000 });
    assert.equal((await R(page, '#pf-acts')).vis, true, `${name}: the reply hid itself and the actions are back`);
    // the reply the testers saw (no op, so no Undo and no next steps), said the way the focus plan says it
    await page.evaluate(() => window.__af.replyCard.show('Nothing changed: there is no room for vents there.')); await page.waitForTimeout(400);
    const rp = await R(page, '#reply'), cut = await page.evaluate(() => { const s = document.querySelector('#reply .txt span'); return s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1; });
    assert.ok(rp.vis && rp.t >= H * 0.75 + 4 - 0.5, `${name} "Nothing changed": top ${rp.t} is below 75 % + 4 px`);
    assert.equal(cut, false, `${name} "Nothing changed": the words are whole`); assert.deepEqual(await grid5(page), {}, `${name} "Nothing changed": the grid is all canvas`);
    await page.waitForFunction(() => document.querySelector('#reply').hidden, null, { timeout: 15000 });
    assert.equal((await R(page, '#pf-acts')).vis, true, `${name}: the actions are back`);
    await tap('#undo').catch(() => {}); await page.waitForTimeout(800); // the vents go again: the rest of this scene starts from the box
  }
  // a draft left in the box: the folded bar stays one line (the box scrolls), the stack does not grow upward
  await page.fill('#ask', 'make the walls thicker and add vents on the lid and a bigger usb opening please, and then check the fit');
  await page.waitForTimeout(300);
  const ak = await R(page, '#ask'); assert.ok(ak.h <= 45, `${name}: a draft is clamped to one line: ${JSON.stringify(ak)}`);
  await checkRow(`${name} draft`, null);
  await page.fill('#ask', ''); await page.evaluate(() => document.activeElement && document.activeElement.blur());
  // a focus held with a reply: the reply shares the action row, the stack stays below 75 %
  await tap('#pf-acts .pact:has-text("thicker here")');
  await page.waitForFunction(() => /Thickened/.test(document.querySelector('#reply').textContent), null, { timeout: 30000 }); await page.waitForTimeout(600);
  { const rp = await R(page, '#reply'), acts = await R(page, '#pf-acts'), bt = await R(page, '#bottom');
    assert.ok(rp.vis && (acts.vis || touch), `${name}: the reply and the actions both show (a phone: the reply, the actions on its row)`);
    if (!touch) { // desktop: the reply and the actions share one row; the stack stays below 75 %
      assert.ok(bt.t >= H * 0.75 && rp.t >= H * 0.75 && acts.t >= H * 0.75, `${name}: reply + focus stack starts below 75 %: ${JSON.stringify({ bt, rp, acts })}`);
      assert.ok(rp.r <= acts.l + 1 && Math.abs(rp.b - acts.b) <= 1, `${name}: the reply and the actions are one row: ${JSON.stringify({ rp, acts })}`);
      assert.deepEqual(await grid5(page), {}, `${name}: reply + focus, the 5x5 grid is all canvas`);
    } else { // phone (changed on purpose, again): the reply takes the row of the actions while it shows, so its top is never above 76 % and the 5x5 grid is all canvas; the actions return when it is dismissed or settles
      assert.ok(rp.t >= H * 0.76 - 0.5, `${name}: the reply starts at or below 76 %: ${JSON.stringify({ rp })}`);
      assert.equal(acts.vis, false, `${name}: the actions give the row to the reply while it shows`);
      assert.deepEqual(await grid5(page), {}, `${name}: reply + focus, the 5x5 grid is all canvas`);
      await tap('#reply .rc-x'); await page.waitForTimeout(300);
      assert.equal((await R(page, '#pf-acts')).vis, true, `${name}: the actions are back when the reply is dismissed`);
      await page.evaluate(() => window.__af.replyCard.setDelays(400, 400));
    }
    await tap('#pf-acts .pact:has-text("add a rib here")'); await page.waitForTimeout(500);
    await page.waitForFunction(() => /rib/i.test(document.querySelector('#reply').textContent), null, { timeout: 30000 }); }
    if (touch) { await page.waitForFunction(() => document.querySelector('#reply').hidden, null, { timeout: 5000 }); assert.equal((await R(page, '#pf-acts')).vis, true, name + ': a reply that settled with a spot held gives the actions back'); } // an action past the reply is reachable by scrolling
  await ctx.close();
}
// ── (5) phone: an open prompt panel with a draft is tall only while the person types; blurred, it is one line below 75 %
{
  const vp = { width: 390, height: 844 }, ctx = await browser.newContext({ viewport: vp, hasTouch: true, isMobile: true }); const page = await ctx.newPage();
  page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  await page.goto(base + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(1000);
  await page.tap('#spark'); await page.waitForTimeout(300);
  await page.fill('#ask', 'make the walls thicker\nand add a rib\nand round the corners\nand a lid'); await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => document.querySelector('#promptbar').classList.contains('open')), 'the panel is open');
  const typing = await R(page, '#promptbar'); assert.ok(typing.h > 60, 'typing: the open panel is tall: ' + JSON.stringify(typing));
  await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.waitForTimeout(400);
  const idle = await R(page, '#promptbar');
  assert.ok(await page.evaluate(() => document.querySelector('#promptbar').classList.contains('open')), 'the panel stays open and the draft stays');
  assert.equal(await page.inputValue('#ask').then((v) => v.split('\n').length), 4, 'the draft is kept');
  assert.ok(idle.t >= vp.height * 0.75 && idle.h <= 60, 'not typing: one line below 75 %: ' + JSON.stringify(idle));
  await page.tap('#ask'); await page.waitForTimeout(300); assert.ok((await R(page, '#promptbar')).h > 60, 'focusing it again grows the panel');
  await ctx.close();
}
// (5) phone reply card: the words may be cut, the buttons are not. After "Designed a fitted enclosure." the slim row holds the words, Undo, the chips and the close button: Undo is whole
//     (its text fits its button, and the button lies inside the row of actions) from 390 down to 320 px wide.
for (const [w, hh] of [[390, 844], [360, 740], [320, 640]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: hh }, hasTouch: true, isMobile: true }), page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.fill('#ask', 'compact enclosure for this board, 1.5 W'); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send');
  await page.waitForFunction(() => window.__af.S.result?.bodies?.length >= 2 && window.__af.S.project.features.some((f) => f.type === 'enclosure') && document.querySelector('#reply .rc-acts .lnk'), null, { timeout: 120000 }); await page.waitForTimeout(600);
  const m = await page.evaluate(() => { const u = document.querySelector('#reply .rc-acts .lnk'), a = document.querySelector('#reply .rc-acts'), r = document.querySelector('#reply'), x = document.querySelector('#reply .rc-x'), ub = u.getBoundingClientRect(), ab = a.getBoundingClientRect(), xb = x.getBoundingClientRect(), t = document.querySelector('#reply .txt').getBoundingClientRect(), hit = document.elementFromPoint(ub.left + ub.width / 2, ub.top + ub.height / 2);
    return { text: u.textContent, sw: u.scrollWidth, cw: u.clientWidth, l: ub.left, r: ub.right, aL: ab.left, aR: ab.right, xL: xb.left, tR: t.right, aT: ab.top, tB: t.bottom, xB: xb.bottom, slim: r.dataset.slim, hit: hit === u || u.contains(hit) }; });
  assert.equal(m.slim, '1', `${w}: the reply is the slim row`); assert.equal(m.text, 'Undo', `${w}: the action reads Undo, whole`);
  assert.ok(m.sw <= m.cw, `${w}: the Undo button is not truncated ${JSON.stringify(m)}`);
  assert.ok(m.l >= m.aL - 0.5 && m.r <= m.aR + 0.5 && (m.r <= m.xL + 0.5 || m.aT >= m.xB - 0.5) && (m.l >= m.tR - 0.5 || m.aT >= m.tB - 0.5), `${w}: Undo lies fully inside the action row, clear of the words and the close button (beside them, or on the second row the chips share since the phone layout stacks them) ${JSON.stringify(m)}`);
  assert.ok(m.hit, `${w}: Undo is what a tap at its centre reaches`);
  await ctx.close();
}
// (6) the no-key line: shortened to its first words ("No AI key"), never cut, the whole text in the tooltip (hover, desktop); on a phone a tap on the words shows all of it (wrapped), a second tap shortens it again.
{
  const FULL = 'No AI key: working offline with simple rules. Add one in Settings.';
  for (const [vp, touch] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch }), page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(1200);
    const nk = () => page.evaluate(() => { const e = document.querySelector('#nokey'), t = e.querySelector('.nk-t'), b = e.getBoundingClientRect(); return { title: t.title, text: t.textContent, shown: t.innerText.trim(), sw: t.scrollWidth, cw: t.clientWidth, exp: t.getAttribute('aria-expanded'), r: b.right, l: b.left, b: b.bottom, W: innerWidth }; });
    const T = (touch ? 'phone' : 'desktop') + ' no-key line';
    let m = await nk(); assert.equal(m.title, FULL, T + ': the whole text is in the tooltip'); assert.ok(m.sw <= m.cw + 1 && m.shown === 'No AI key', T + ': its first words, whole ' + JSON.stringify(m));
    if (touch) {
      await page.tap('#nokey .nk-t'); await page.waitForTimeout(400); m = await nk();
      assert.equal(m.exp, 'true', T + ': a tap opens it'); assert.equal(m.shown, FULL); assert.ok(m.sw <= m.cw + 1, T + ': all of the text is shown ' + JSON.stringify(m)); assert.ok(m.l >= 0 && m.r <= m.W, T + ': inside the screen');
      assert.equal(await page.evaluate(() => { const r = document.querySelector('#nokey').getBoundingClientRect(), p = document.querySelector('#promptbar').getBoundingClientRect(); return r.bottom <= p.top + 0.5; }), true, T + ': above the prompt row');
      await page.tap('#nokey .nk-t'); await page.waitForTimeout(300); m = await nk(); assert.equal(m.exp, 'false', T + ': a second tap shortens it'); assert.equal(m.shown, 'No AI key');
    }
    await ctx.close();
  }
}
assert.deepEqual(errors, [], errors.join('\n'));
await browser.close(); srv.close();
console.log('ok test_ui_prompt');
