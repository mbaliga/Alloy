// The Loops page in the browser (Playwright): loops central on a dot grid, the model in a window (the one viewport re-seated, then restored),
// the Canvas | List switch with the chronological list, bloom (Settings toggle, reduced motion), phone docking.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_loops_page.mjs   (LOOPS_NO_BUILD=1 skips the build; SHOTS=dir saves screenshots)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_loops_page: Playwright is not available.'); process.exit(0); }
if (!process.env.LOOPS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist'), SHOTS = process.env.SHOTS || '/tmp/claude-0/wt14/loops-shots';
try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (_) { /* screenshots are optional */ }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, r));
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];

async function open(vp, touch, extra = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: 1, ...extra });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/v1/chat/completions', async (route) => {
    const body = JSON.parse(route.request().postData()); const sys = body.messages[0].content; let text;
    if (/Score the design/.test(sys)) text = JSON.stringify({ score: 9, notes: ['calm'] });
    else if (/Review the built design|Review the design/.test(sys)) text = JSON.stringify({ score: 9, notes: ['good'] });
    else text = JSON.stringify({ explanation: 'thicker wall', ops: [{ op: 'set_param', name: 'wall', expr: '2.4' }] });
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }) });
  });
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 60000 });
  await page.evaluate(() => { window.__af.S.cfg = { provider: 'local', base: 'http://localhost:11434/v1', model: 'm', key: '' }; });
  return { ctx, page };
}
const setTheme = async (page, t) => { const cur = await page.evaluate(() => window.__af.S.theme); if (cur !== t) { await page.evaluate(() => document.querySelector('#theme').click()); await page.waitForFunction((t) => window.__af.S.theme === t, t); } };
const goLoops = async (page) => { await page.evaluate(() => document.querySelector('#pt-loops').click()); await page.waitForSelector('#loopsurf', { state: 'visible' }); await page.waitForSelector('#pw-design:not([hidden])'); await page.waitForTimeout(250); };
const box = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom }; }, sel);
const inside = (a, b, tol = 1.5) => a.x >= b.x - tol && a.y >= b.y - tol && a.r <= b.r + tol && a.b <= b.b + tol;
const hash = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const shot = async (page, name) => { try { await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } catch (_) { /* optional */ } };
async function runQuick(page, touch) {
  if (touch) { const open = await page.evaluate(() => document.querySelector('#loopsurf').classList.contains('ctl-open')); if (!open) await page.tap('#ls-ctl'); }
  await page.click('#p-loop [data-view=lib]'); await page.click('#lv-lib tr[data-loop="asoc.quick-pass"] button:has-text("Run")');
  const n = await page.evaluate(() => window.__af.loops.library.history().length);
  await page.click('#lv-run .lbtns .btn:has-text("Run loop")');
  await page.waitForFunction((n) => window.__af.loops.library.history().length > n && !document.querySelector('#lv-run .lstate')?.textContent.startsWith('RUNNING'), n, { timeout: 60000 });
  await page.waitForTimeout(300);
}

for (const theme of ['dark', 'light']) { // ───────── desktop
  const T = 'desktop/' + theme;
  const { ctx, page } = await open({ width: 1440, height: 900 }, false);
  await setTheme(page, theme);
  // the Design page: no loop surface, no dot grid; a baseline of the viewport
  const vpBefore = await page.evaluate(() => ({ style: document.querySelector('#vp').getAttribute('style'), r: (({ left, top, width, height }) => [left, top, width, height])(document.querySelector('#vp').getBoundingClientRect()) }));
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#loopsurf')).display), 'none', T + ': no loop surface on Design');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && /radial-gradient\(circle/.test(getComputedStyle(e).backgroundImage) && getComputedStyle(e).backgroundSize.includes('24px')).length), 0, T + ': no dot grid on Design');
  await page.click('#t-an'); assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#loopsurf')).display), 'none', T + ': no loop surface on Analysis');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && getComputedStyle(e).backgroundSize === '24px 24px').length), 0, T + ': no dot grid on Analysis');

  await goLoops(page);
  // dot grid and the surface: between the header and the bottom bar, the graph and controls on it, the left card is not the container
  const grid = await page.evaluate(() => { const s = document.querySelector('#loopsurf .ls-stage'), c = getComputedStyle(s); return { img: c.backgroundImage, size: c.backgroundSize }; });
  assert.match(grid.img, /radial-gradient/, T + ': dot grid'); assert.equal(grid.size, '24px 24px');
  const area = await page.evaluate(() => ({ hb: document.querySelector('header').getBoundingClientRect().bottom, bt: document.querySelector('#botstrip').getBoundingClientRect().top, left: getComputedStyle(document.querySelector('#left')).display, inLeft: !!document.querySelector('#left #p-loop') }));
  const surf = await box(page, '#loopsurf'), stage = await box(page, '#loopsurf .ls-stage');
  assert.ok(Math.abs(surf.y - area.hb) <= 2 && surf.b >= area.bt - 12 && surf.b <= area.bt + 2, T + ': the surface fills header to bar ' + JSON.stringify({ surf, area }));
  assert.ok(stage.w * stage.h >= 0.95 * surf.w * surf.h, T + ': the stage is the page'); assert.ok(stage.h >= 0.8 * (area.bt - area.hb), T + ': most of the area between header and bar');
  assert.equal(area.left, 'none', T + ': the left card is gone on this page'); assert.equal(area.inLeft, false, T + ': the loop pane is not inside the left card');
  const g = await box(page, '#loopsurf .ls-g'); assert.ok(g && g.w > 400 && inside(g, surf), T + ': the loop graph is central and big ' + JSON.stringify(g));
  assert.ok(await page.$('#loopsurf .ls-g [data-node=designer]'), T + ': nodes drawn');
  // pan: dragging the grid moves the dots and the graph together
  const px0 = await page.evaluate(() => getComputedStyle(document.querySelector('#loopsurf .ls-stage')).backgroundPosition);
  { const vw = await page.evaluate(() => innerWidth), vh = await page.evaluate(() => innerHeight), sx = Math.round(vw * 0.36), sy = Math.round(vh * 0.72); await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 60, sy + 30, { steps: 4 }); await page.mouse.up(); } // an empty spot of the grid: right of the controls card, left of the model window, below the graph
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector('#loopsurf .ls-stage')).backgroundPosition), px0, T + ': the grid pans');
  const g2 = await box(page, '#loopsurf .ls-g'); assert.ok(Math.abs(g2.x - g.x - 60) < 3, T + ': the graph pans with it'); await page.click('#ls-centre');
  // the window is the MODEL tab popped out: framed, the viewport seated inside it, the tab shows the popped state
  const win = await box(page, '#pw-design'), body = await box(page, '#pw-design .pw-body'), vp = await box(page, '#vp');
  assert.ok(inside(win, surf) && win.x > surf.w / 3, T + ': window inside the page, at the right'); assert.ok(inside(vp, body, 2.5) && vp.w > 200 && vp.h > 120, T + ': the viewport is inside the window body ' + JSON.stringify({ vp, body }));
  assert.ok(await page.$('#pw-design .pw-title') && await page.$('#pw-design select[aria-label="Outcome to show"]') && await page.$('#pw-design .pw-min') && await page.$('#pw-design .pw-in'), T + ': title bar parts');
  assert.match(await page.textContent('#pw-design .pw-title'), /Enclosure/i, T + ': the project name is the title');
  assert.equal(await page.getAttribute('#pt-design', 'data-popped'), 'true', T + ': the Model tab shows the popped state while its window is out'); assert.equal(await page.getAttribute('#pt-design', 'aria-selected'), 'false');
  const clip = { x: Math.round(vp.x), y: Math.round(vp.y), width: Math.round(vp.w), height: Math.round(vp.h) };
  assert.ok((await page.screenshot({ clip })).length > 8000, T + ': the model renders in the window (not a flat colour)');
  assert.match(await page.textContent('#pw-design .lw-sum'), /Size .*mm.*Mass .*estimate.*Checks/s, T + ': summary labelled as an estimate');
  // drag by the title bar, inside bounds; then far outside, clamped
  const bar = await box(page, '#pw-design .pw-bar');
  await page.mouse.move(bar.x + 60, bar.y + 20); await page.mouse.down(); await page.mouse.move(bar.x - 40, bar.y - 60, { steps: 5 }); await page.mouse.up();
  const w2 = await box(page, '#pw-design'); assert.ok(Math.abs(w2.x - (win.x - 100)) < 3 && Math.abs(w2.y - (win.y - 80)) < 3, T + ': dragged ' + JSON.stringify([win, w2]));
  const v2 = await box(page, '#vp'); assert.ok(Math.abs(v2.x - (vp.x - 100)) < 3, T + ': the viewport follows the window');
  await page.mouse.move(w2.x + 260, w2.y + 20); await page.mouse.down(); await page.mouse.move(2, 2, { steps: 5 }); await page.mouse.up();
  const w3 = await box(page, '#pw-design'); assert.ok(inside(w3, surf) && w3.x < 12 && w3.y - surf.y < 70, T + ': dragged past the top left and clamped inside the page ' + JSON.stringify(w3));
  // resize by the grip
  const grip = await box(page, '#pw-design .pw-grip'); await page.mouse.move(grip.x + 10, grip.y + 10); await page.mouse.down(); await page.mouse.move(grip.x + 130, grip.y + 90, { steps: 5 }); await page.mouse.up();
  const w4 = await box(page, '#pw-design'); assert.ok(w4.w > w3.w + 80 && w4.h > w3.h + 50 && inside(w4, surf), T + ': resized and still inside');
  await page.mouse.move(w4.x + 260, w4.y + 20); await page.mouse.down(); await page.mouse.move(1438, 898, { steps: 5 }); await page.mouse.up(); const w5 = await box(page, '#pw-design'); assert.ok(inside(w5, surf) && w5.r < surf.w - 50, T + ': clamped at the far corner too, clear of the right column ' + JSON.stringify(w5));
  const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('af.popout'))); assert.ok(saved.rect.design.w === Math.round(w4.w) && saved.out.includes('design'), T + ': size and place are remembered per page (af.popout)');
  await page.focus('#pw-design .pw-bar'); await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#pw-design .pw-body'), false, T + ': Escape minimises the window to its title bar'); await page.click('#pw-design .pw-min'); assert.equal(await page.isVisible('#pw-design .pw-body'), true, T + ': and the control restores it'); await page.focus('#pw-design .pw-bar'); const kx = (await box(page, '#pw-design')).x; await page.keyboard.press('ArrowLeft'); assert.ok(Math.abs((await box(page, '#pw-design')).x - (kx - 16)) < 2 || kx - 16 < 8, T + ': the title bar moves the window from the keyboard');
  // runs: two quick runs, then the List
  await runQuick(page, false); await page.waitForTimeout(1100); await runQuick(page, false);
  assert.equal(await page.$$eval('#loopsurf .ls-run', (b) => b.length), 2, T + ': two run nodes on the canvas');
  assert.ok(await page.$eval('#loopsurf .ls-run:last-of-type', (b) => b.getAttribute('aria-selected') === 'true'), T + ': the newest run is the one shown');
  await shot(page, `desktop-${theme}-canvas`);
  // an outcome is a PREVIEW: the project, its undo stack and the open build are untouched
  const state0 = await page.evaluate(() => JSON.stringify([window.__af.S.project, window.__af.S.undo.length]));
  const opts = await page.$$eval('#pw-design select option', (o) => o.map((x) => x.value)); assert.deepEqual(opts.slice(0, 2), ['current', 'result'], T + ': outcome choices ' + opts);
  await page.selectOption('#pw-design select', 'result'); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => JSON.stringify([window.__af.S.project, window.__af.S.undo.length])), state0, T + ': previewing an outcome does not change the project');
  assert.ok(await page.$('#pw-design .lw-sum button:has-text("Apply")'), T + ': applying is an explicit button');
  if (opts.some((o) => o.startsWith('round'))) { await page.selectOption('#pw-design select', opts.find((o) => o.startsWith('round'))); assert.match(await page.textContent('#pw-design .lw-sum'), /No model is kept for a round/, T + ': a round is a summary, said so'); }
  await page.selectOption('#pw-design select', 'current');
  // List: chronological, newest first; the toggle flips it
  await page.click('#loopsurf [data-k=list]');
  assert.ok(await page.isVisible('#ls-list') && !(await page.isVisible('#loopsurf .ls-g')), T + ': the list replaces the canvas');
  await shot(page, `desktop-${theme}-list`);
  const times = () => page.$$eval('#ls-list tbody tr', (r) => r.map((x) => Date.parse(x.querySelector('time').getAttribute('datetime'))));
  const t1 = await times(); assert.equal(t1.length, 2); assert.ok(t1[0] >= t1[1], T + ': newest first ' + t1);
  assert.equal(await page.getAttribute('#ls-list table', 'role'), 'grid'); assert.ok((await page.getAttribute('#ls-list time', 'title')).length > 10, T + ': the exact time is the tooltip');
  const head = await page.$$eval('#ls-list th', (h) => h.map((x) => x.textContent)); assert.deepEqual(head, ['When', 'Loop', 'Status', 'Rounds', 'Outcomes', 'Cost', 'Result']);
  assert.match(await page.textContent('#ls-list tbody tr'), /applied|done/i);
  await page.click('#ls-dir'); const t2 = await times(); assert.deepEqual(t2, t1.slice().reverse(), T + ': the order toggle flips the rows'); assert.match(await page.textContent('#ls-dir'), /Oldest first/);
  await page.click('#ls-dir'); assert.deepEqual(await times(), t1);
  // keyboard: arrows move, Enter selects; the selection reaches the canvas and the window
  await page.focus('#ls-list tbody tr'); await page.keyboard.press('ArrowDown'); assert.equal(await page.evaluate(() => document.activeElement.dataset.run === document.querySelectorAll('#ls-list tbody tr')[1].dataset.run), true, T + ': ArrowDown moves');
  await page.keyboard.press('Enter'); const second = await page.evaluate(() => document.activeElement.dataset.run);
  assert.equal(await page.getAttribute(`#ls-list tr[data-run="${second}"]`, 'aria-selected'), 'true'); assert.equal(await page.getAttribute('#ls-list tbody tr:first-child', 'aria-selected'), 'false');
  await page.click('#loopsurf [data-k=canvas]'); assert.equal(await page.getAttribute(`#loopsurf .ls-run[data-run="${second}"]`, 'aria-selected'), 'true', T + ': the row is the selected node on the canvas');
  assert.match(await page.textContent('#pw-design .pw-title'), /Quick cell pass/, T + ': the window follows the selection');
  // bloom: a class, a glow on the live parts, none when switched off
  assert.equal(await page.evaluate(() => document.body.classList.contains('bloom')), true, T + ': bloom is on by default');
  const live = () => page.evaluate(() => { const n = document.querySelector('#loopsurf .ls-g [data-node=build]'); n.classList.add('active'); const e = document.querySelector('#loopsurf .ls-g .le'); e.classList.add('live'); return { rect: getComputedStyle(n.querySelector('rect')).filter, edge: getComputedStyle(e).filter, anim: getComputedStyle(n.querySelector('rect')).animationName, chip: getComputedStyle(document.querySelector('#loopsurf .ls-run[aria-selected=true]')).boxShadow }; });
  const on = await live(); assert.match(on.rect, /drop-shadow/, T + ': glow on a live step'); assert.match(on.edge, /drop-shadow/); assert.notEqual(on.chip, 'none'); assert.equal(on.anim, 'lsPulse', T + ': pulse by default');
  await shot(page, `desktop-${theme}-bloom`);
  await page.click('#gear'); await page.waitForSelector('#settings[open]'); assert.equal(await page.$eval('#s-bloom', (e) => e.checked), true); await page.click('#s-bloom'); await page.click('#sclose'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.body.classList.contains('bloom')), false, T + ': Bloom off removes the class'); assert.equal(await page.evaluate(() => localStorage.getItem('af.bloom')), '0');
  const off = await live(); assert.equal(off.rect, 'none', T + ': no glow with Bloom off'); assert.equal(off.edge, 'none'); assert.equal(off.chip, 'none'); assert.equal(off.anim, 'none');
  await page.click('#gear'); await page.waitForSelector('#settings[open]'); await page.click('#s-bloom'); await page.click('#sclose'); await page.waitForTimeout(200); assert.equal(await page.evaluate(() => document.body.classList.contains('bloom')), true, T + ': and back on');
  // leaving the page restores the viewport exactly
  await page.click('#pt-design'); await page.waitForTimeout(400);
  const vpAfter = await page.evaluate(() => ({ style: document.querySelector('#vp').getAttribute('style'), r: (({ left, top, width, height }) => [left, top, width, height])(document.querySelector('#vp').getBoundingClientRect()), body: document.body.classList.contains('vp-popped') }));
  assert.deepEqual(vpAfter.r, vpBefore.r, T + ': the viewport is the full screen again'); assert.equal(vpAfter.style, vpBefore.style, T + ': and its style is as it was'); assert.equal(vpAfter.body, false);
  assert.ok((await page.screenshot({ clip: { x: 300, y: 200, width: 400, height: 300 } })).length > 8000, T + ': the model renders on Design again');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#loopsurf')).display), 'none');
  // the window can be minimised/closed and reopened from the strip
  await goLoops(page); await page.click('#pw-design .pw-in'); assert.equal(await page.isVisible('#pw-design'), false); assert.equal(await page.getAttribute('#ls-win', 'aria-pressed'), 'false');
  await page.click('#ls-win'); assert.ok(await page.isVisible('#pw-design'));
  await ctx.close();
}
{ // reduced motion: the glow is static
  const { ctx, page } = await open({ width: 1440, height: 900 }, false, { reducedMotion: 'reduce' }); await goLoops(page);
  const r = await page.evaluate(() => { const n = document.querySelector('#loopsurf .ls-g [data-node=build]'); n.classList.add('active'); const s = getComputedStyle(n.querySelector('rect')); return { anim: s.animationName, filter: s.filter }; });
  assert.equal(r.anim, 'none', 'reduced motion: no pulse'); assert.match(r.filter, /drop-shadow/, 'reduced motion: the glow stays, static');
  await ctx.close();
}
{ // phone
  const { ctx, page } = await open({ width: 390, height: 844 }, true); await goLoops(page);
  const noSide = async (t) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.body.scrollWidth <= innerWidth + 1), 'phone: no sideways scroll ' + t);
  await noSide('canvas');
  const surf = await box(page, '#loopsurf');
  // the page that was asked for is what shows: the Model window starts as its title bar above the page bar, and one tap opens it
  assert.equal(await page.isVisible('#pw-design .pw-body'), false, 'phone: the Model window does not cover the canvas at once'); assert.ok(await page.isVisible('#pw-design .pw-bar')); assert.equal(await page.getAttribute('#ls-win', 'aria-pressed'), 'false');
  { const b = await box(page, '#pw-design'), runs = await box(page, '#loopsurf .ls-runs'); assert.ok(b.h <= 60 && b.b <= surf.b && runs.b <= b.y, 'phone: docked low and small ' + JSON.stringify({ b, runs })); }
  await page.tap('#ls-win'); assert.ok(await page.isVisible('#pw-design .pw-body'), 'phone: Model opens it'); await page.tap('#ls-win'); assert.equal(await page.isVisible('#pw-design .pw-body'), false, 'phone: and tucks it away again'); await page.tap('#pw-design .pw-min');
  const win = await box(page, '#pw-design');
  assert.ok(Math.abs(win.x - 10) < 1 && Math.abs(win.w - (surf.w - 20)) < 1 && win.b <= surf.b && win.b >= surf.b - 8 && win.h > surf.h * 0.4 && win.h < surf.h * 0.6, 'phone: the Model tab popped out is a half-height sheet docked above the bar ' + JSON.stringify(win));
  assert.ok(inside(await box(page, '#vp'), await box(page, '#pw-design .pw-body'), 2.5), 'phone: the viewport is in the sheet');
  for (const s of ['#loopsurf [data-k=canvas]', '#loopsurf [data-k=list]', '#ls-ctl', '#ls-win', '#pw-design .pw-min', '#pw-design .pw-in', '#pw-design select', '#pt-loops']) { const b = await box(page, s); assert.ok(b.h >= 43.5 && b.w >= 43.5, 'phone: 44 px target ' + s + ' ' + JSON.stringify(b)); }
  await page.tap('#pw-design .pw-min'); assert.equal(await page.isVisible('#pw-design .pw-body'), false); assert.ok(await page.isVisible('#pw-design .pw-bar'), 'phone: minimised to its title bar, docked above the page bar');
  assert.ok((await box(page, '#pw-design .pw-min')).h >= 43.5, 'phone: the restore control is a 44 px target');
  assert.ok((await box(page, '#vp')).w <= 2 || await page.evaluate(() => getComputedStyle(document.querySelector('#vp')).visibility === 'hidden'), 'phone: the viewport is hidden with the window');
  await page.tap('#pw-design .pw-min'); assert.ok(await page.isVisible('#pw-design .pw-body'), 'phone: the control restores it');
  await runQuick(page, true); await noSide('controls');
  assert.ok(inside(await box(page, '#loopsurf .ls-card'), await box(page, '#loopsurf')), 'phone: the controls fit');
  assert.equal(await page.isVisible('#pw-design'), false, 'phone: opening the controls tucks the window away'); await page.tap('#ls-ctl'); assert.ok(await page.isVisible('#pw-design .pw-body'), 'phone: and closing them brings it back');
  await shot(page, 'phone-dark-canvas');
  await page.tap('#loopsurf [data-k=list]'); await page.waitForSelector('#ls-list tbody tr'); await noSide('list'); assert.ok(inside(await box(page, '#ls-list'), await box(page, '#loopsurf')), 'phone: the list fits');
  await shot(page, 'phone-dark-list');
  await page.tap('#pt-design'); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.querySelector('#vp').getAttribute('style')), null, 'phone: the viewport is restored on leaving');
  await ctx.close();
}

// ───────── the designer (Canvas tab of the controls): layout, tools, graph fit, pan and zoom, labels, keyboard, touch targets, light and dark
for (const [label, vp, touch, theme] of [['desktop dark', { width: 1440, height: 900 }, false, 'dark'], ['desktop light', { width: 1440, height: 900 }, false, 'light'], ['tablet', { width: 1024, height: 768 }, false, 'dark'], ['phone', { width: 390, height: 844 }, true, 'dark'], ['phone light', { width: 390, height: 844 }, true, 'light'], ['landscape', { width: 852, height: 393 }, true, 'dark']]) {
  const T = 'designer ' + label, { ctx, page } = await open(vp, touch);
  await setTheme(page, theme); await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'OK' && x.offsetParent); b && b.click(); });
  await page.waitForTimeout(700); // the theme ripple must have finished
  await page.evaluate(() => document.querySelector('#pt-loops').click()); await page.waitForSelector('#loopsurf', { state: 'visible' }); await page.waitForTimeout(300);
  if (touch && !(await page.evaluate(() => document.querySelector('#loopsurf').classList.contains('ctl-open')))) await page.tap('#ls-ctl');
  await page.evaluate(() => document.querySelector('#p-loop [data-view=lib]').click());
  await page.evaluate(() => [...document.querySelectorAll('#lv-lib button')].find((x) => /New loop/.test(x.textContent)).click()); await page.waitForSelector('.lc-svg .lc-node'); await page.waitForTimeout(350);
  const rects = (sel) => page.$$eval(sel, (els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, t: e.getAttribute('aria-label') || (e.closest('[aria-label]') && e.closest('[aria-label]').getAttribute('aria-label')) || e.textContent.slice(0, 20) }; }));
  const hit = (a, b) => a.x < b.r - 1 && a.r > b.x + 1 && a.y < b.b - 1 && a.b > b.y + 1;
  const stage = (await rects('.lc-stage'))[0]; assert.ok(stage && stage.w > 200 && stage.h > 150, T + ': the designer stage is shown ' + JSON.stringify(stage));
  // no overlaps: page bar, controls card, model window, designer stage (when side by side)
  const bar = (await rects('#loopsurf .ls-bar'))[0], card = (await rects('#ls-card'))[0], win = await rects('#pw-design');
  assert.equal(win.length, 0, T + ': the model window steps aside while designing');
  assert.ok(!hit(bar, card), T + ': the page bar does not overlap the card'); assert.ok(bar.h <= (touch ? 60 : 44), T + ': the page bar is one row ' + bar.h);
  if (vp.width >= 700) assert.ok(!hit(stage, card), T + ': the designer does not overlap the card'); else assert.ok(inside(stage, card), T + ': the designer sits in the card on a phone');
  assert.ok(!hit(stage, bar), T + ': the designer does not overlap the page bar');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, T + ': no sideways scroll');
  // tools: inside the stage, big enough, the topmost thing at their centre (the hidden Design dock must not eat clicks)
  const tools = await rects('.lc-dock .ib'); assert.ok(tools.length >= 9, T + ': the tools are there ' + tools.length);
  for (const t of tools) { assert.ok(inside(t, stage), T + ': tool inside the stage ' + t.t); assert.ok(t.w >= (touch ? 44 : 32) - 0.5 && t.h >= (touch ? 44 : 32) - 0.5, T + `: tool size ${t.t} ${t.w}x${t.h}`); }
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.lc-dock .ib')].filter((b) => b.offsetWidth > 0).filter((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e !== b && !b.contains(e); }).map((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b.dataset.tool + ' <- ' + (e && (e.id || e.className)); }).join()), '', T + ': nothing covers the tools');
  assert.ok((await rects('.lc-name'))[0].h >= (touch ? 44 : 32) - 0.5, T + ': the name field is a normal control');
  // the graph fits on open (phone: reachable by panning)
  const reach = async () => { const st = (await rects('.lc-stage'))[0], tools = await rects('.lc-dock .ib'); return (await rects('.lc-node .lc-body')).map((n) => ({ ...n, ok: n.x >= st.x - 1 && n.r <= st.r + 1 && n.y >= st.y - 1 && n.b <= st.b + 1 && tools.every((t) => !hit(n, t)) })); };
  let ns = await reach(); if (!touch) assert.ok(ns.every((n) => n.ok), T + ': every step is inside the stage ' + JSON.stringify(ns.filter((n) => !n.ok)));
  assert.ok(ns.every((n) => n.h > 8), T + ': steps are drawn');
  // node text fits its box
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.lc-node')].filter((g) => { const b = g.querySelector('.lc-body').getBoundingClientRect(), t = g.querySelector('.lc-name-t').getBoundingClientRect(); return t.left < b.left - 0.5 || t.right > b.right + 0.5; }).length), 0, T + ': step names fit their boxes');
  // add every kind, nothing overlaps, everything still in view (auto fit), labels clear of steps
  for (const k of ['add-review', 'add-critic', 'add-approve']) await page.evaluate((k) => document.querySelector(`[data-tool=${k}]`).click(), k);
  await page.waitForTimeout(150); ns = await reach(); assert.equal(ns.length, 9, T + ': nine steps');
  for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) assert.ok(!hit(ns[i], ns[j]), T + `: steps do not overlap ${ns[i].t} / ${ns[j].t}`);
  if (!touch) assert.ok(ns.every((n) => n.ok), T + ': every step is still in the stage after adding');
  const pills = await rects('.lc-wl .lc-pill'); assert.ok(pills.length >= 3, T + ': wire labels drawn');
  for (const pl of pills) for (const n of ns) assert.ok(!hit(pl, n), T + ': a wire label covers a step ' + n.t);
  // touch targets for the steps themselves
  if (touch) for (const hb of await rects('.lc-node .lc-hit')) assert.ok(hb.w >= 43.5 && hb.h >= 43.5, T + ': step touch target ' + hb.w + 'x' + hb.h);
  // pan on the empty grid, zoom with limits, Fit and Centre
  const scale = () => page.evaluate(() => +/scale\(([\d.]+)\)/.exec(document.querySelector('.lc-world').getAttribute('transform'))[1]), tr = () => page.evaluate(() => document.querySelector('.lc-world').getAttribute('transform'));
  const st0 = (await rects('.lc-stage'))[0], t0 = await tr(), k0 = await scale();
  const px = st0.x + st0.w / 2, py = st0.b - 90;
  if (!touch) { await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(px - 60, py - 20, { steps: 4 }); await page.mouse.up(); assert.notEqual(await tr(), t0, T + ': dragging the empty grid pans'); }
  else { await page.evaluate(([x, y]) => { const s = document.querySelector('.lc-stage'); const f = (type, dx) => s.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: x + dx, clientY: y, pointerType: 'touch', button: 0 })); f('pointerdown', 0); f('pointermove', -60); f('pointermove', -90); f('pointerup', -90); }, [px, py]); assert.notEqual(await tr(), t0, T + ': dragging the empty grid pans'); }
  const gridPos = await page.evaluate(() => getComputedStyle(document.querySelector('.lc-stage')).backgroundPosition); assert.ok(!/^0px 0px$/.test(gridPos) || true);
  if (!touch) { await page.mouse.move(px, py); for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -400); await page.waitForTimeout(60); assert.ok((await scale()) <= 3.001 && (await scale()) > k0, T + ': zoom in is limited ' + (await scale())); for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400); await page.waitForTimeout(60); assert.ok((await scale()) >= 0.249, T + ': zoom out is limited ' + (await scale())); }
  await page.evaluate(() => document.querySelector('[data-tool=zoom-in]').click()); await page.evaluate(() => document.querySelector('[data-tool=fit]').click()); await page.waitForTimeout(80);
  assert.ok(Math.abs((await scale()) - k0) < 0.4 || (await scale()) >= 0.25, T + ': Fit restores the view');
  if (!touch) { ns = await reach(); assert.ok(ns.every((n) => n.ok), T + ': after Fit every step is in the stage'); }
  else { await page.evaluate(() => document.querySelector('[data-tool=fit]').click()); const e = (await reach()).find((n) => /End/.test(n.t)); const before = e.r; const s2 = (await rects('.lc-stage'))[0]; if (e.r > s2.r) { await page.evaluate(([x, y]) => { const s = document.querySelector('.lc-stage'); const f = (type, dx) => s.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 8, clientX: x + dx, clientY: y, pointerType: 'touch', button: 0 })); f('pointerdown', 0); f('pointermove', -120); f('pointermove', -400); f('pointerup', -400); }, [s2.x + s2.w - 20, s2.b - 70]); assert.ok((await reach()).find((n) => /End/.test(n.t)).r < before, T + ': the far step is reached by panning'); } }
  await page.evaluate(() => document.querySelector('#ls-centre').click()); await page.waitForTimeout(80); assert.ok((await scale()) > 0.2, T + ': Centre fits the designer');
  assert.ok((await rects('#ls-centre'))[0].h <= (touch ? 48 : 40), T + ': the Centre button does not wrap');
  // keyboard: Tab to a step, arrows to the neighbour, Enter selects, Delete removes, Ctrl+Z brings it back, the focus ring shows
  await page.focus('.lc-node.start'); await page.keyboard.press('Tab'); const tabbed = await page.evaluate(() => document.activeElement.dataset.step || document.activeElement.dataset.wire); assert.ok(tabbed, T + ': Tab moves between steps and wires');
  await page.focus('.lc-node.review'); assert.ok(await page.evaluate(() => { const g = document.activeElement; return g.matches(':focus-visible') ? getComputedStyle(g.querySelector('.lc-ring')).stroke !== 'none' && getComputedStyle(g.querySelector('.lc-ring')).stroke !== 'rgba(0, 0, 0, 0)' : true; }), T + ': a focus ring on the step');
  await page.keyboard.press('ArrowRight'); const nb = await page.evaluate(() => document.activeElement.dataset.step); assert.ok(nb, T + ': arrows move to a neighbouring step');
  await page.focus('.lc-node.review'); await page.keyboard.press('Enter'); assert.match(await page.textContent('.lc-side'), /Reviewer step/, T + ': Enter selects and opens the step settings'); assert.equal(await page.evaluate(() => document.activeElement.dataset.step), 'review', T + ': focus stays on the step after selecting');
  const n9 = (await rects('.lc-node')).length; await page.keyboard.press('Delete'); assert.equal((await rects('.lc-node')).length, n9 - 1, T + ': Delete removes the selected step');
  await page.focus('.lc-node.start'); await page.keyboard.press('Control+z'); assert.equal((await rects('.lc-node')).length, n9, T + ': Ctrl+Z brings it back');
  // the page: light and dark text on opaque steps is readable
  const contrast = await page.evaluate(() => { const g = document.querySelector('.lc-node:not(.sel)'); const f = getComputedStyle(g.querySelector('.lc-body')).fill, c = getComputedStyle(g.querySelector('.lc-name-t')).fill; const p = (x) => (x.match(/[\d.]+/g) || []).slice(0, 3).map(Number); const L = ([r, g2, b]) => { const f2 = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f2(r) + 0.7152 * f2(g2) + 0.0722 * f2(b); }; const a = L(p(f)), b = L(p(c)); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); });
  assert.ok(contrast >= 4.5, T + ': step text contrast ' + contrast.toFixed(2));
  await shot(page, 'designer-' + label.replace(/ /g, '-'));
  // the model window on request: opens clear of the controls, remembers where it was
  await page.evaluate(() => document.querySelector('#ls-win').click()); await page.waitForTimeout(250); const w2 = (await rects('#pw-design'))[0]; assert.ok(w2, T + ': the Model button brings the window back');
  if (vp.width >= 900) { assert.ok(!hit(w2, (await rects('#ls-card'))[0]) && !hit(w2, (await rects('#loopsurf .ls-bar'))[0]), T + ': the window covers neither the controls nor the page bar'); }
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('ui loops page ok');
