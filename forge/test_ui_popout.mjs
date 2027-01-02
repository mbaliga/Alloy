// Pop-out windows in the browser (Playwright): the page tabs are MODEL | LOOPS | ANALYSIS; an unselected tab dragged out of the bar becomes a window holding that page
// (the tab shows a popped state), Pop in docks it back; the selected page is always the main surface. Headless helpers (geometry, stored state) are checked first.
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_popout.mjs   (POPOUT_NO_BUILD=1 skips the build; SHOTS=dir saves screenshots)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { clampRect, firstRect, parseState, PAGES, NAME } from './src/popout.js';

// ───────── headless: geometry and stored state
assert.deepEqual(PAGES, ['design', 'loops', 'analysis', 'render', 'reports']); assert.deepEqual(PAGES.map((p) => NAME[p]), ['Model', 'Loops', 'Analysis', 'Render', 'Reports']); // five pages; final order decided by the orchestrator: Render next to Analysis
{
  const r = clampRect({ x: -50, y: -50, w: 900, h: 900 }, 1000, 700, { padTop: 60 });
  assert.ok(r.x >= 8 && r.y >= 60 && r.x + r.w <= 992 && r.y + r.h <= 692, 'clamped inside the page ' + JSON.stringify(r));
  const f = ['design', 'loops', 'analysis'].map((p) => firstRect(p, 1440, 800, { reserveR: 70 }));
  for (const w of f) assert.ok(w.x >= 8 && w.x + w.w <= 1440 - 8 - 70, 'first rect inside ' + JSON.stringify(w));
  assert.notDeepEqual(f[0], f[1]); assert.notDeepEqual(f[0], f[2]);
  assert.deepEqual(parseState('nonsense'), { out: [], rect: {}, min: {}, dflt: false, noModel: false, auto: false });
  const st = parseState(JSON.stringify({ out: ['analysis', 'analysis', 'bogus', 'loops', 'design'], rect: { analysis: { x: 1, y: 2, w: 3, h: 4 }, loops: { x: 'a' } }, min: { loops: true } }));
  assert.deepEqual(st.out, ['analysis', 'loops'], 'at most two windows, no duplicates, only known pages'); assert.deepEqual(st.rect.analysis, { x: 1, y: 2, w: 3, h: 4 }); assert.equal(st.rect.loops, undefined); assert.equal(st.min.loops, true);
  const old = parseState(null, JSON.stringify({ x: 10, y: 20, w: 300, h: 250, state: 'open' })); assert.deepEqual(old.out, ['design']); assert.deepEqual(old.rect.design, { x: 10, y: 20, w: 300, h: 250 }); // the old af.loopwin is the Model window
}

let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_popout (browser part): Playwright is not available.'); console.log('test_ui_popout: headless ok'); process.exit(0); }
if (!process.env.POPOUT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist'), SHOTS = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, r));
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];

async function open(vp, touch) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: 1 });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 60000 });
  return { ctx, page };
}
const setTheme = async (page, t) => { const cur = await page.evaluate(() => window.__af.S.theme); if (cur !== t) { await page.evaluate(() => document.querySelector('#theme').click()); await page.waitForFunction((t) => window.__af.S.theme === t, t); await page.waitForFunction(() => { const r = document.querySelector('#pt-design').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('#ptabs')); }, null, { timeout: 20000 }); } }; // the theme change runs a view transition for a moment: pointer events reach the page only after it
const box = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom }; }, sel);
const inside = (a, b, tol = 1.5) => a.x >= b.x - tol && a.y >= b.y - tol && a.r <= b.r + tol && a.b <= b.b + tol;
const shot = async (page, name) => { if (SHOTS) { try { await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } catch (_) { /* optional */ } } };
const pageOf = (page) => page.evaluate(() => document.body.dataset.page);
const out = (page) => page.evaluate(() => window.__af.popout.out());
const canvases = (page) => page.evaluate(() => document.querySelectorAll('canvas').length);
const popped = (page, id) => page.getAttribute('#' + id, 'data-popped');
const TAB = { design: 'pt-design', loops: 'pt-loops', analysis: 't-an' };
/** Drag an unselected tab up out of the bar with the mouse (a ghost follows; letting go above the bar pops it out where it was dropped). */
async function dragOut(page, p, to) {
  const b = await box(page, '#' + TAB[p]); await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.w / 2 + 6, b.y + b.h / 2 - 30, { steps: 3 });
  assert.ok(await page.$('.pt-ghost'), 'a drag ghost follows the pointer');
  await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up();
  assert.equal(await page.$('.pt-ghost'), null, 'the ghost is gone on drop');
}
/** The same on touch: pointer events with pointerType touch (what a finger sends). */
const touchDrag = (page, p, to) => page.evaluate(([id, to]) => {
  const t = document.getElementById(id), r = t.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const f = (type, cx, cy) => t.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: cy, button: 0 }));
  f('pointerdown', x, y); f('pointermove', x, y - 20); f('pointermove', x + 4, y - 80); f('pointermove', to.x, to.y); f('pointerup', to.x, to.y);
}, [TAB[p], to]);
const area = (page) => page.evaluate(() => ({ top: document.querySelector('header').getBoundingClientRect().bottom, bar: document.querySelector('#botstrip').getBoundingClientRect().top }));

for (const theme of ['dark', 'light']) { // ───────── desktop
  const T = 'desktop/' + theme, { ctx, page } = await open({ width: 1440, height: 900 }, false);
  await setTheme(page, theme);
  // tabs: order, names, nothing popped
  assert.deepEqual(await page.$$eval('#ptabs [role=tab]', (b) => b.map((x) => x.textContent.replace(/[✓●]/g, '').trim().toUpperCase())), ['MODEL', 'LOOPS', 'ANALYSIS', 'RENDER', 'REPORTS'], T + ': tab order and names'); // final order decided by the orchestrator: Render next to Analysis
  assert.deepEqual(await page.$$eval('#ptabs [role=tab]', (b) => b.map((x) => x.dataset.popped)), ['false', 'false', 'false', 'false', 'false']); // five tabs since REPORTS and RENDER
  assert.deepEqual(await out(page), []); assert.equal(await page.$$eval('.pw:not([hidden])', (e) => e.length), 0, T + ': no window yet');
  const vp0 = await page.evaluate(() => ({ style: document.querySelector('#vp').getAttribute('style'), r: (({ left, top, width, height }) => [left, top, width, height])(document.querySelector('#vp').getBoundingClientRect()) }));
  const nCanvas = await canvases(page), ar = await area(page);
  // drag the selected tab: nothing happens (only unselected tabs come out)
  { const b = await box(page, '#pt-design'); await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y - 200, { steps: 6 }); await page.mouse.up(); assert.deepEqual(await out(page), [], T + ': the selected tab does not pop out'); }

  // Escape (and a lost window) during a tab drag-out cancels it: nothing pops out, the ghost goes, the tab is normal
  for (const p of ['loops', 'analysis']) {
    for (const how of ['escape', 'blur']) {
      const b = await box(page, '#' + TAB[p]); await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2); await page.mouse.down();
      await page.mouse.move(b.x + b.w / 2 + 6, b.y + b.h / 2 - 30, { steps: 3 }); assert.ok(await page.$('.pt-ghost'), T + ': ghost for ' + p);
      await page.mouse.move(800, 300, { steps: 6 });
      if (how === 'escape') await page.keyboard.press('Escape'); else await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      assert.equal(await page.$('.pt-ghost'), null, T + ': ' + how + ' removes the ghost'); assert.equal(await page.evaluate(() => document.body.classList.contains('pt-dragging')), false);
      await page.mouse.move(820, 310, { steps: 3 }); assert.equal(await page.$('.pt-ghost'), null, T + ': the ghost does not come back'); await page.mouse.up();
      assert.deepEqual(await out(page), [], T + ': ' + how + ' on ' + p + ' pops nothing out'); assert.equal(await popped(page, TAB[p]), 'false'); assert.equal(await pageOf(page), 'design');
    }
  }
  // ANALYSIS dragged out: a window with the analysis pane inside, the tab popped, the page unchanged
  await dragOut(page, 'analysis', { x: 900, y: 300 });
  await page.waitForSelector('#pw-analysis:not([hidden])'); assert.deepEqual(await out(page), ['analysis']);
  assert.equal(await pageOf(page), 'design', T + ': the Model page is still the main surface');
  assert.equal(await popped(page, 't-an'), 'true', T + ': the Analysis tab shows the popped state'); assert.equal(await page.getAttribute('#t-an', 'aria-selected'), 'false'); assert.match(await page.getAttribute('#t-an', 'aria-label'), /popped out/);
  assert.equal(await page.evaluate(() => !!document.querySelector('#pw-analysis .pw-body #p-analyze') && !document.querySelector('#p-analyze').hidden), true, T + ': the analysis pane is inside the window');
  assert.ok(await page.isVisible('#pw-analysis #an-builtin [data-an=thermal]') || await page.isVisible('#pw-analysis .pw-body'), T + ': its content shows');
  { const w = await box(page, '#pw-analysis'), ar2 = await area(page); assert.ok(w.y >= ar2.top - 1 && w.b <= ar2.bar - 4, T + ': the window is clear of the header and the page bar ' + JSON.stringify([w, ar2])); assert.ok(Math.abs(w.x + w.w / 2 - 900) < 8, T + ': it opens where it was dropped ' + w.x); }
  assert.equal(await page.getAttribute('#pw-analysis', 'role'), 'dialog'); assert.equal(await page.getAttribute('#pw-analysis', 'aria-label'), 'Analysis');
  await shot(page, `popout-${theme}-analysis-window`);

  // the second window: LOOPS (the loops surface is the window content); two at once
  await dragOut(page, 'loops', { x: 500, y: 500 });
  await page.waitForSelector('#pw-loops:not([hidden])'); assert.deepEqual((await out(page)).sort(), ['analysis', 'loops'], T + ': two windows at once');
  assert.equal(await page.evaluate(() => !!document.querySelector('#pw-loops .pw-body #loopsurf.in-win')), true, T + ': the loops surface is inside its window');
  await page.waitForFunction(() => { const g = document.querySelector('#pw-loops .ls-g'); return g && g.getBoundingClientRect().width > 100; }, null, { timeout: 5000 });
  assert.equal(await pageOf(page), 'design'); assert.deepEqual(await page.$$eval('#ptabs [role=tab]', (b) => b.map((x) => x.dataset.popped)), ['false', 'true', 'true', 'false', 'false']); // REPORTS and RENDER stay docked
  { const a = await box(page, '#pw-analysis'), l = await box(page, '#pw-loops'), ar2 = await area(page); assert.ok(l.b <= ar2.bar - 4 && l.y >= ar2.top - 1 && inside(l, { x: 0, y: 0, r: 1440, b: 900 }), T + ': the loops window is clamped clear of the bar ' + JSON.stringify(l)); }
  await shot(page, `popout-${theme}-two-windows`);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#loopsurf')).display), 'block');
  // pop LOOPS in with its button: the tab is a normal tab again and the surface is back on <body>
  await page.click('#pw-loops .pw-in'); await page.waitForSelector('#pw-loops', { state: 'hidden' });
  assert.equal(await popped(page, 'pt-loops'), 'false', T + ': pop in makes it a normal tab'); assert.equal(await page.evaluate(() => document.querySelector('#loopsurf').parentNode === document.body), true); assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#loopsurf')).display), 'none');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'pt-loops', T + ': focus returns to the tab');
  // DRAG BACK IN: dragging a window's bar over its tab highlights the tab as a drop target; letting go there docks it; Escape cancels; elsewhere it just moves
  { const grab = async () => { const b = await box(page, '#pw-analysis .pw-bar'); await page.mouse.move(b.x + 40, b.y + 18); await page.mouse.down(); return b; };
    const tb = await box(page, '#t-an'), tx = tb.x + tb.w / 2, ty = tb.y + tb.h / 2, r0 = await box(page, '#pw-analysis');
    await grab(); await page.mouse.move(700, 400, { steps: 4 }); assert.equal(await page.getAttribute('#t-an', 'data-drop'), null, T + ': no drop target away from the bar');
    await page.mouse.move(tx, ty, { steps: 8 }); assert.equal(await page.getAttribute('#t-an', 'data-drop'), 'true', T + ': the matching tab highlights over the bar');
    await page.keyboard.press('Escape'); await page.mouse.up(); assert.equal(await page.getAttribute('#t-an', 'data-drop'), null); assert.deepEqual(await out(page), ['analysis'], T + ': Escape cancels the drag');
    { const r1 = await box(page, '#pw-analysis'); assert.ok(Math.abs(r1.x - r0.x) < 2 && Math.abs(r1.y - r0.y) < 2, T + ': Escape returns the window to where the drag began ' + JSON.stringify([r0, r1])); assert.equal(await popped(page, 't-an'), 'true'); }
    // release elsewhere: moves only
    await grab(); await page.mouse.move(600, 300, { steps: 5 }); await page.mouse.up(); assert.deepEqual(await out(page), ['analysis']); assert.equal(await popped(page, 't-an'), 'true');
    // overlapping a second window, then dock the lower one by drag
    await dragOut(page, 'loops', { x: 600, y: 330 }); await page.waitForSelector('#pw-loops:not([hidden])'); assert.deepEqual((await out(page)).sort(), ['analysis', 'loops']);
    { const a = await box(page, '#pw-analysis'), l = await box(page, '#pw-loops'); assert.ok(a.x < l.r && l.x < a.r && a.y < l.b && l.y < a.b, T + ': the windows overlap'); }
    { const b = await box(page, '#pw-analysis .pw-bar'), l = await box(page, '#pt-loops'); await page.evaluate(() => window.__af.popout.raise('analysis'));
      const bb = await box(page, '#pw-analysis .pw-bar'); await page.mouse.move(bb.x + 40, bb.y + 18); await page.mouse.down(); await page.mouse.move(tx, ty, { steps: 8 }); await page.mouse.up(); void b; void l; }
    assert.deepEqual(await out(page), ['loops'], T + ': dragging the Analysis window onto its tab docks it, over an overlapping window'); assert.equal(await popped(page, 't-an'), 'false'); assert.equal(await pageOf(page), 'design', T + ': the page is unchanged');
    assert.equal(await page.evaluate(() => !!document.querySelector('#left #p-analyze')), true, T + ': the pane is back in its panel'); assert.equal(await page.$('.pw-docking'), null);
    await page.click('#pw-loops .pw-in'); assert.deepEqual(await out(page), []);
    // the selected tab can still not be dragged out; analysis out again for the rest
    await dragOut(page, 'analysis', { x: 900, y: 400 }); await page.waitForSelector('#pw-analysis:not([hidden])'); assert.deepEqual(await out(page), ['analysis']); }
  // move and resize: dragging far outside stays clamped; size and place are remembered
  { const bar = await box(page, '#pw-analysis .pw-bar'), a0 = await box(page, '#pw-analysis');
    await page.mouse.move(bar.x + 40, bar.y + 18); await page.mouse.down(); await page.mouse.move(-300, -300, { steps: 6 }); await page.mouse.up();
    const a1 = await box(page, '#pw-analysis'), ar2 = await area(page); assert.ok(a1.x >= 7 && a1.y >= ar2.top && a1.y < ar2.top + 70, T + ': dragged out of the page and clamped ' + JSON.stringify(a1));
    const g = await box(page, '#pw-analysis .pw-grip'); await page.mouse.move(g.x + 10, g.y + 10); await page.mouse.down(); await page.mouse.move(2000, 2000, { steps: 6 }); await page.mouse.up();
    const a2 = await box(page, '#pw-analysis'); assert.ok(a2.w > a1.w && a2.b <= ar2.bar - 4 && a2.r <= 1440 - 8, T + ': resized and still inside, clear of the bar ' + JSON.stringify(a2));
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('af.popout'))); assert.equal(saved.rect.analysis.w, Math.round(a2.w)); assert.deepEqual(saved.out, ['analysis'], T + ': remembered per page'); }
  // persistence across a reload: the window is still out, with its content
  const a3 = await box(page, '#pw-analysis');
  await page.reload(); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(400);
  assert.deepEqual(await out(page), ['analysis'], T + ': the popped tab survives a reload'); assert.equal(await popped(page, 't-an'), 'true');
  { const a4 = await box(page, '#pw-analysis'); assert.ok(a4 && Math.abs(a4.x - a3.x) < 2 && Math.abs(a4.w - a3.w) < 2, T + ': at the same place and size ' + JSON.stringify([a3, a4])); }
  assert.equal(await page.evaluate(() => !!document.querySelector('#pw-analysis #p-analyze')), true);
  // Escape in a window minimises it (the tab stays popped); the control restores it
  await page.focus('#pw-analysis .pw-bar'); await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#pw-analysis .pw-body'), false, T + ': Escape minimises'); assert.equal(await popped(page, 't-an'), 'true');
  await page.click('#pw-analysis .pw-min'); assert.equal(await page.isVisible('#pw-analysis .pw-body'), true);

  // keyboard path: Shift+Enter on an unselected tab pops it out (focus goes to the window); the context-menu key flips it back
  await page.focus('#pt-loops'); await page.keyboard.press('Shift+Enter'); await page.waitForSelector('#pw-loops:not([hidden])');
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains('pw-bar') && document.activeElement.closest('#pw-loops') !== null), true, T + ': focus moves into the window'); assert.equal(await popped(page, 'pt-loops'), 'true');
  await page.focus('#pt-loops'); await page.keyboard.press('ContextMenu'); await page.waitForSelector('#pw-loops', { state: 'hidden' }); assert.equal(await popped(page, 'pt-loops'), 'false', T + ': the context-menu key pops it back in');
  await page.focus('#pt-design'); await page.keyboard.press('Shift+Enter'); assert.deepEqual(await out(page), ['analysis'], T + ': the selected tab is not popped out from the keyboard');

  // MODEL: select LOOPS (the Model tab is selected now, so LOOPS is a plain tab): the Model window is the Model tab popped out
  await page.click('#t-an'); // selecting the popped Analysis tab pops it in and makes it the main surface
  assert.equal(await pageOf(page), 'analysis', T + ': selecting a popped tab makes it the main surface'); assert.deepEqual(await out(page), [], T + ': and pops it in'); assert.equal(await popped(page, 't-an'), 'false');
  assert.equal(await page.evaluate(() => !!document.querySelector('#left #p-analyze')), true, T + ': the pane is back in the left panel');
  await page.click('#pt-loops'); await page.waitForSelector('#pw-design:not([hidden])'); await page.waitForTimeout(300);
  assert.equal(await pageOf(page), 'loops'); assert.deepEqual(await out(page), ['design'], T + ': on Loops the Model window is the Model tab popped out'); assert.equal(await popped(page, 'pt-design'), 'true'); assert.equal(await popped(page, 'pt-loops'), 'false');
  assert.equal(await canvases(page), nCanvas, T + ': one viewport only: no new canvas, no second WebGL context'); assert.equal(await page.$$eval('#vp canvas', (c) => c.length), 1);
  { const w = await box(page, '#pw-design .pw-body'), v = await box(page, '#vp'); assert.ok(inside(v, w, 2.5) && v.w > 200 && v.h > 120, T + ': the viewport is in the window body ' + JSON.stringify({ v, w }));
    assert.ok((await page.screenshot({ clip: { x: Math.round(v.x), y: Math.round(v.y), width: Math.round(v.w), height: Math.round(v.h) } })).length > 8000, T + ': the model renders in the window (not blank)'); }
  await shot(page, `popout-${theme}-model-window`);
  // Model window dragged and resized: the viewport follows
  { const bar = await box(page, '#pw-design .pw-bar'), v0 = await box(page, '#vp'); await page.mouse.move(bar.x + 60, bar.y + 18); await page.mouse.down(); await page.mouse.move(bar.x - 20, bar.y - 40, { steps: 5 }); await page.mouse.up(); const v1 = await box(page, '#vp'); assert.ok(Math.abs(v1.x - (v0.x - 80)) < 3, T + ': the viewport follows the window'); }
  // the Loops page's own Model window belongs to that page: leaving for Analysis takes it along (a window the user dragged out stays; see below), coming back brings it out again
  await page.click('#t-an'); assert.equal(await pageOf(page), 'analysis'); assert.deepEqual(await out(page), [], T + ': leaving Loops pops its default Model window in'); await page.click('#pt-loops'); await page.waitForSelector('#pw-design:not([hidden])'); assert.deepEqual(await out(page), ['design']);
  // select MODEL: roles swap, the viewport is exactly as it was, Loops is a normal tab
  await page.click('#pt-design'); await page.waitForTimeout(400);
  assert.equal(await pageOf(page), 'design'); assert.deepEqual(await out(page), [], T + ': selecting the popped Model tab pops it in'); assert.equal(await popped(page, 'pt-design'), 'false'); assert.equal(await popped(page, 'pt-loops'), 'false');
  { const v = await page.evaluate(() => ({ style: document.querySelector('#vp').getAttribute('style'), r: (({ left, top, width, height }) => [left, top, width, height])(document.querySelector('#vp').getBoundingClientRect()) })); assert.deepEqual(v.r, vp0.r, T + ': the main viewport rect is exactly as before'); assert.equal(v.style || '', vp0.style || '', T + ': and so is its style (no inline style left behind)'); }
  assert.equal(await canvases(page), nCanvas); assert.ok((await page.screenshot({ clip: { x: 360, y: 200, width: 400, height: 300 } })).length > 8000, T + ': the model renders on the Model page again');
  // pop the Model window in with its own button, on the Loops page: it stays in the bar there
  await page.click('#pt-loops'); await page.waitForSelector('#pw-design:not([hidden])'); await page.click('#pw-design .pw-in'); await page.waitForSelector('#pw-design', { state: 'hidden' });
  assert.deepEqual(await out(page), []); assert.equal(await popped(page, 'pt-design'), 'false'); assert.equal(await page.evaluate(() => document.querySelector('#vp').getAttribute('style') || ''), vp0.style || '', T + ': pop in gives the viewport back');
  // dragging the Model tab out of the bar (from the Analysis page): it is a window over that page
  await page.click('#t-an'); await dragOut(page, 'design', { x: 1000, y: 420 }); await page.waitForSelector('#pw-design:not([hidden])');
  assert.equal(await pageOf(page), 'analysis'); assert.deepEqual(await out(page), ['design']); assert.equal(await canvases(page), nCanvas);
  { const w = await box(page, '#pw-design .pw-body'), v = await box(page, '#vp'); assert.ok(inside(v, w, 2.5), T + ': the viewport is in the dragged-out Model window'); }
  await shot(page, `popout-${theme}-model-over-analysis`);
  await page.click('#pt-design'); assert.deepEqual(await out(page), []);
  await ctx.close();
}

{ // ───────── phone: a popped tab is a docked half-height sheet above the bar, not a free window
  const { ctx, page } = await open({ width: 390, height: 844 }, true);
  const noSide = async (t) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.body.scrollWidth <= innerWidth + 1), 'phone: no sideways scroll ' + t);
  assert.deepEqual(await page.$$eval('#ptabs [role=tab]', (b) => b.map((x) => x.getAttribute('aria-label'))), ['Model', 'Loops', 'Analysis', 'Render', 'Reports']); // final order decided by the orchestrator: Render next to Analysis
  const nCanvas = await canvases(page);
  await touchDrag(page, 'analysis', { x: 195, y: 400 }); await page.waitForSelector('#pw-analysis:not([hidden])');
  { const w = await box(page, '#pw-analysis'), bar = await box(page, '#botstrip'), hb = await area(page);
    assert.ok(await page.evaluate(() => document.querySelector('#pw-analysis').classList.contains('sheet')), 'phone: a sheet, not a free window');
    assert.ok(Math.abs(w.x - 10) < 1 && Math.abs(w.r - 380) < 1, 'phone: full width inside the margins ' + JSON.stringify(w)); const row = await box(page, '#bottom'); /* updated on purpose: on the Model page the popped sheet now ends above the prompt and dock row (as the docked Model sheet does) instead of just above the page bar, so the prompt and dock stay tappable */ assert.ok(w.b <= row.y && w.b >= row.y - 12 && row.b <= bar.y, 'phone: docked just above the prompt and dock row ' + JSON.stringify([w, row, bar]));
    { const hit = await page.evaluate(() => ['#dock-more', '#ask', '#send'].map((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [q, t === e || e.contains(t) || (t && t.closest(q) !== null)]; })); assert.deepEqual(hit.filter((h) => !h[1]), [], 'phone: the popped sheet leaves the dock and prompt tappable ' + JSON.stringify(hit)); } assert.ok(w.h > 844 * 0.3 && w.h < 844 * 0.55, 'phone: half height ' + w.h); assert.ok(w.y >= hb.top, 'phone: clear of the header'); }
  assert.equal(await popped(page, 't-an'), 'true'); assert.equal(await page.evaluate(() => !!document.querySelector('#pw-analysis #p-analyze')), true);
  for (const s of ['#pw-analysis .pw-min', '#pw-analysis .pw-in', '#pt-loops', '#t-an']) { const b = await box(page, s); assert.ok(b.h >= 43.5 && b.w >= 43.5, 'phone: 44 px target ' + s + ' ' + JSON.stringify(b)); }
  await noSide('analysis sheet'); await shot(page, 'popout-phone-analysis-sheet');
  await page.tap('#pw-analysis .pw-min'); assert.equal(await page.isVisible('#pw-analysis .pw-body'), false, 'phone: minimise leaves the title bar'); assert.equal(await popped(page, 't-an'), 'true'); await page.tap('#pw-analysis .pw-min'); assert.equal(await page.isVisible('#pw-analysis .pw-body'), true);
  // one sheet at a time: popping Loops out brings Analysis back into the bar
  await touchDrag(page, 'loops', { x: 195, y: 420 }); await page.waitForSelector('#pw-loops:not([hidden])');
  assert.deepEqual(await out(page), ['loops'], 'phone: one sheet at a time'); assert.equal(await popped(page, 't-an'), 'false'); { const w = await box(page, '#pw-loops'), row = await box(page, '#bottom'); assert.ok(w.b <= row.y + 0.5, 'phone: the Loops sheet ends above the prompt row ' + JSON.stringify([w, row])); const hit = await page.evaluate(() => ['#dock-more', '#ask', '#send'].map((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [q, !!t && (t === e || e.contains(t) || t.closest(q) !== null)]; })); assert.deepEqual(hit.filter((h) => !h[1]), [], 'phone: the Loops sheet leaves the dock and prompt tappable ' + JSON.stringify(hit)); }
  await noSide('loops sheet'); await shot(page, 'popout-phone-loops-sheet');
  // DRAG BACK IN (touch): the sheet bar drags down; a short drag springs back, 48 px or more docks it, as does dropping it on the page bar
  { const cdp = await ctx.newCDPSession(page);
    const fing = async (from, to, steps = 6) => { const pt = (x, y) => [{ x, y, id: 1 }]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) }); for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps) }); await page.waitForTimeout(150); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(80); }; // the finger rests before it lifts, as a deliberate drop does: lifting straight off the last move reads as a fling, and Chrome swallows the next tap (it only stops the fling)
    const barPt = async () => { const b = await box(page, '#pw-loops .pw-title'); return { x: b.x + b.w / 2, y: b.y + b.h / 2 }; };
    let s0 = await box(page, '#pw-loops'), c = await barPt(); await fing(c, { x: c.x, y: c.y + 20 });
    assert.deepEqual(await out(page), ['loops'], 'phone: a 20 px drag does not dock'); { const s1 = await box(page, '#pw-loops'); assert.ok(Math.abs(s1.y - s0.y) < 2, 'phone: the sheet springs back ' + JSON.stringify([s0, s1])); }
    await fing(c, { x: c.x, y: c.y - 80 }); assert.deepEqual(await out(page), ['loops'], 'phone: dragging up does nothing');
    await fing(c, { x: c.x, y: c.y + 70 }); assert.deepEqual(await out(page), [], 'phone: dragging down 70 px docks the sheet'); assert.equal(await popped(page, 'pt-loops'), 'false'); assert.equal(await page.$eval('#pw-loops', (e) => e.hidden), true);
    // onto the page bar
    await touchDrag(page, 'loops', { x: 195, y: 420 }); await page.waitForSelector('#pw-loops:not([hidden])'); c = await barPt(); const tb = await box(page, '#pt-loops');
    await fing(c, { x: tb.x + tb.w / 2, y: tb.y + tb.h / 2 }, 8); assert.deepEqual(await out(page), [], 'phone: dropping the sheet on the page bar docks it'); assert.equal(await popped(page, 'pt-loops'), 'false');
    // the Model sheet drags down too, with the viewport inside it
    await touchDrag(page, 'loops', { x: 195, y: 420 }); await page.waitForSelector('#pw-loops:not([hidden])'); }
  await page.waitForTimeout(300); await page.tap('#pw-loops .pw-in'); assert.deepEqual(await out(page), []); assert.equal(await popped(page, 'pt-loops'), 'false');
  // the Model tab as a sheet over Loops: the viewport is in the sheet
  await page.tap('#pt-loops'); await page.waitForSelector('#pw-design.min:not([hidden])'); await page.tap('#pw-design .pw-min'); await page.waitForTimeout(300); // it starts as its title bar: the loop canvas is what was asked for
  { const w = await box(page, '#pw-design .pw-body'), v = await box(page, '#vp'); assert.ok(inside(v, w, 2.5) && v.h > 100, 'phone: the viewport is in the Model sheet ' + JSON.stringify({ v, w })); assert.ok(await page.evaluate(() => document.querySelector('#pw-design').classList.contains('sheet'))); }
  assert.equal(await canvases(page), nCanvas, 'phone: no second WebGL context');
  await page.tap('#pt-design'); await page.waitForTimeout(300); assert.deepEqual(await out(page), []); assert.equal(await page.evaluate(() => document.querySelector('#vp').getAttribute('style') || ''), '', 'phone: the viewport is as it was');
  await ctx.close();
}
{ // ───────── phone: every path to a popped sheet ends it above the prompt and dock row (last round's claim, now checked on each path, incl. rotate and reload)
  const { ctx, page } = await open({ width: 390, height: 844 }, true);
  const reach = (P) => page.evaluate(() => ['#dock-more', '#ask', '#send'].map((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(); if (!r.width) return [q, window.innerWidth > 700]; /* not drawn in a landscape phone */ const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [q, !!t && (t === e || e.contains(t) || t.closest(q) !== null)]; }));
  const clear = async (id, P) => { const w = await box(page, '#' + id), row = await box(page, '#bottom'); assert.ok(w && w.h > 80, P + ': the sheet is up'); assert.ok(w.b <= row.y + 0.5, P + ': ends above the prompt row ' + JSON.stringify([w, row])); assert.deepEqual((await reach(P)).filter((h) => !h[1]), [], P + ': dock and prompt reachable'); };
  const modelPage = async () => { await page.tap('#pt-design'); await page.waitForFunction(() => document.body.dataset.page === 'design'); await page.waitForTimeout(250); };
  for (const p of ['analysis', 'loops']) {
    const id = 'pw-' + p, P = 'phone/' + p;
    await touchDrag(page, p, { x: 195, y: 400 }); await page.waitForSelector('#' + id + ':not([hidden])'); await clear(id, P + ' dragged out');
    await page.evaluate(() => window.__af.popout.popIn(window.__af.popout.out()[0])); await page.waitForFunction(() => !window.__af.popout.out().length);
    await page.evaluate((p) => window.__af.popout.popOut(p), p); await clear(id, P + ' popOut() call');
    await page.tap('#' + id + ' .pw-min'); await page.tap('#' + id + ' .pw-min'); await clear(id, P + ' minimise and restore');
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(400); { const w = await box(page, '#' + id), row = await box(page, '#bottom'); assert.ok(w.b <= row.y + 0.5 && w.y >= 40, P + ': landscape, ends above the prompt row ' + JSON.stringify([w, row])); assert.deepEqual((await reach(P)).filter((h) => !h[1]), [], P + ': landscape, dock and prompt reachable'); }
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400); await clear(id, P + ' back in portrait');
    await page.reload(); await page.waitForFunction(() => document.body.classList.contains('ready')); await page.waitForTimeout(600); await clear(id, P + ' after a reload');
    // through the other pages and back: the sheet moves with the page, never over the row
    const other = p === 'analysis' ? 'pt-loops' : 't-an';
    await page.tap('#' + other); await page.waitForTimeout(500); { const w = await box(page, '#' + id); if (w && w.h > 0) { const m = await page.evaluate(() => { const t = document.querySelector('#botstrip').getBoundingClientRect().top; return t; }); assert.ok(w.b <= m + 0.5, P + ': on another page it still clears the page bar'); } }
    await modelPage(); if (await page.evaluate((id) => !document.getElementById(id).hidden, id)) await clear(id, P + ' back on the Model page');
    await page.evaluate(() => { for (const q of window.__af.popout.out()) window.__af.popout.popIn(q); });
    if (p === 'analysis') { // popped while the Analysis page is selected (the Loops tab): the sheet is placed as on the Model page and stays clear when the Model page returns
    await page.tap('#t-an'); await page.waitForFunction(() => document.body.dataset.page === 'analysis'); await page.waitForTimeout(250);
    await touchDrag(page, 'loops', { x: 195, y: 400 }); await page.waitForTimeout(300);
    { const w = await box(page, '#pw-loops'); assert.ok(w && w.b <= (await box(page, '#botstrip')).y + 0.5, P + ': popped from the Analysis page, it ends above the page bar ' + JSON.stringify(w)); }
    await modelPage(); await clear('pw-loops', P + ' popped on the Analysis page, then Model');
    await page.evaluate(() => { for (const q of window.__af.popout.out()) window.__af.popout.popIn(q); }); }
  }
  await ctx.close();
}
{ // ───────── phone, the verifier's exact gesture: a REAL touch drag (CDP touch events, like a finger) of the Analysis / Loops tab off the bar, at three phone sizes, then the mouse and popOut() routes;
  // the sheet must end above #bottom and the prompt, send and dock-more must be what a tap hits, now and 2.5 s later
  for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 740 }, { width: 320, height: 568 }]) {
    const { ctx, page } = await open(vp, true); const cdp = await ctx.newCDPSession(page);
    const hits = (P) => page.evaluate(() => { const row = document.querySelector('#bottom').getBoundingClientRect(); const o = []; for (const q of ['#dock-more', '#ask', '#send']) { const e = document.querySelector(q), r = e.getBoundingClientRect(); if (!r.width) continue; const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); o.push([q, !!t && (t === e || e.contains(t))]); } const w = [...document.querySelectorAll('.pw')].find((x) => !x.hidden); return { o, wb: w ? w.getBoundingClientRect().bottom : null, rowTop: row.top }; });
    const ok = async (P) => { for (const wait of [0, 2500]) { if (wait) await page.waitForTimeout(wait); const h = await hits(P); assert.ok(h.wb != null && h.wb <= h.rowTop + 0.5, P + ': sheet ends above #bottom ' + JSON.stringify(h)); assert.deepEqual(h.o.filter((x) => !x[1]), [], P + ': prompt, send and dock reachable ' + JSON.stringify(h)); } };
    const pin = () => page.evaluate(() => { for (const q of window.__af.popout.out()) window.__af.popout.popIn(q); });
    for (const p of ['analysis', 'loops']) {
      const P = vp.width + '/' + p, b = await box(page, '#' + TAB[p]), x0 = b.x + b.w / 2, y0 = b.y + b.h / 2, x1 = vp.width / 2, y1 = Math.round(vp.height * 0.4);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
      for (let i = 1; i <= 14; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 14, y: y0 + (y1 - y0) * i / 14, id: 1 }] }); await page.waitForTimeout(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForSelector('#pw-' + p + ':not([hidden])'); await ok(P + ' real touch drag'); await pin();
      await dragOut(page, p, { x: x1, y: y1 }); await page.waitForSelector('#pw-' + p + ':not([hidden])'); await ok(P + ' mouse drag'); await pin();
      await page.evaluate((p) => window.__af.popout.popOut(p), p); await ok(P + ' popOut()'); await pin();
      await page.focus('#' + TAB[p]); await page.keyboard.press('Shift+Enter'); await page.waitForSelector('#pw-' + p + ':not([hidden])'); await ok(P + ' keyboard'); await pin();
    }
    await ctx.close();
  }
}
await browser.close(); srv.close();
assert.deepEqual(nets, [], 'no requests leave the origin'); assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('test_ui_popout: ok');
