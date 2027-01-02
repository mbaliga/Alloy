// Browser test for the AutoCAD-style chrome: layout tabs (bottom left, rounded glass pills) and status bar (bottom right, icons only) on one inset glass bar,
// and the right column (readout, view toolkit that replaces the UCS icon, navigation bar) sharing one right edge with the header cluster and the Inspector;
// plus the units configurator and de-duplication (one projection toggle, one Centre, one default view). Needs a browser:
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_chrome.mjs     (SHOTS=<dir> saves full-window screenshots)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_chrome: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const SIZES = [['1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, 'desktop'], ['1024', { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true }, 'tablet'], ['390', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, 'phone']];
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; }, sel);
const hit = (a, b) => a && b && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
const click = (page, sel, touch) => (touch ? page.tap(sel) : page.click(sel));

for (const [size, opts, kind] of SIZES.filter((z) => !process.env.ONLY || z[0] === process.env.ONLY)) for (const theme of ['dark', 'light']) {
  const T = `${size}/${theme}`, touch = kind !== 'desktop', phone = kind === 'phone';
  const ctx = await browser.newContext(opts), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  if ((await page.evaluate(() => window.__af.S.theme)) !== theme) { await page.evaluate(() => document.querySelector('#theme').click()); await page.waitForFunction((t) => window.__af.S.theme === t, theme); await page.waitForTimeout(900); }
  await page.waitForTimeout(500);
  const W = opts.viewport.width, H = opts.viewport.height;

  // layout tabs: bottom left, rounded pills on ONE glass bar that is inset from the window by --edge (not an edge-to-edge strip)
  const strip = await rect(page, '#botstrip'), tabs = await rect(page, '#ptabs');
  const edge = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--edge')));
  assert.ok(edge >= 8, T + ': --edge token ' + edge);
  assert.ok(Math.abs(strip.l - edge) <= 1 && Math.abs(W - strip.r - edge) <= 1 && strip.b < H - 4 && strip.b >= H - 40, T + ': the bar is inset by --edge ' + JSON.stringify(strip));
  assert.ok(strip.h >= (touch ? 50 : 40) && strip.h <= (touch ? 64 : 48), T + ': bar height ' + strip.h);
  assert.ok(tabs.l < edge + 16 && tabs.b <= strip.b, T + ': tabs at the bottom left');
  if (!phone) assert.ok(tabs.r < W / 2, T + ': tabs do not span the width');
  assert.equal(await page.evaluate(() => document.body.classList.contains('vignette') ? getComputedStyle(document.querySelector('#botstrip')).backgroundColor === 'rgba(0, 0, 0, 0)' : getComputedStyle(document.querySelector('#botstrip')).backdropFilter !== 'none'), true, T + ': the bar is glass, or bare on the vignette');
  const tb = await page.evaluate(() => [...document.querySelectorAll('#ptabs [role=tab]')].map((b) => { const r = b.getBoundingClientRect(), cs = getComputedStyle(b); return { l: r.left, r: r.right, rad: cs.borderTopLeftRadius + '/' + cs.borderBottomRightRadius, bg: cs.backgroundColor, fw: +cs.fontWeight, clip: getComputedStyle(b, '::before').clipPath }; }));
  assert.ok(tb.every((t) => t.rad === tb[0].rad && parseFloat(t.rad) >= 12 && parseFloat(t.rad) <= 14.5), T + ': equal radii of 12-14 px ' + JSON.stringify(tb.map((t) => t.rad)));
  for (let i = 1; i < tb.length; i++) assert.ok(tb[i].l - tb[i - 1].r >= 8 - 0.5, T + ': gap between tabs >= 8 px ' + (tb[i].l - tb[i - 1].r));
  assert.ok(tb.every((t) => !/polygon/.test(t.clip)), T + ': not slanted');
  assert.ok(tb[0].fw > tb[2].fw, T + ': the active tab is bold'); assert.notEqual(tb[0].bg, tb[2].bg, T + ': the active tab is a filled pill'); assert.equal(tb[2].bg, 'rgba(0, 0, 0, 0)', T + ': inactive tabs are transparent');

  // status bar: items present (behind "..." on a phone)
  const ids = ['ortho', 'gridtog', 'sec-btn', 'edges', 'sb-units', 'theme', 'gear', 'sb-sound', 'kchip', 'sb-read'];
  if (phone) { assert.equal(await page.isVisible('#ortho'), false, T + ': items wait behind ...'); await page.tap('#sb-more'); await page.waitForSelector('#sbitems.open'); }
  else { assert.equal(await page.isVisible('#ortho'), false, T + ': the view switches are one menu'); await click(page, '#sb-view', touch); await page.waitForSelector('#sbview.open'); }
  for (const id of ids) assert.ok(await rect(page, '#' + id), `${T}: status item #${id} is visible`);
  assert.ok(await page.evaluate(() => !!document.querySelector('#statusbar [data-gz=snap]')), T + ': snap');
  // every item has an accessible name and an icon; the switches show their name too, the bar itself shows words only where a picture says too little (View, the units, the curves)
  const WORDS = { '#ortho': 'Orthographic', '#gridtog': 'Grid', '[data-gz=snap]': 'Snap to grid', '#sec-btn': 'Section', '#edges': 'Edges', '#sb-sound': 'Menu sounds', ...(phone ? { '#sb-units': 'Units', '#theme': 'Light or dark', '#gear': 'Settings' } : { '#sb-units': 'mm' }) };
  const lab = await page.evaluate(() => ['#layers-btn', '#ortho', '#gridtog', '[data-gz=snap]', '#sec-btn', '#edges', '#sb-units', '#theme', '#sb-sound', '#gear'].map((sel) => { const e = document.querySelector('#statusbar ' + sel); const cs = getComputedStyle(e, '::after'); const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(''); return { sel, name: e.getAttribute('aria-label'), after: cs.content, own, text: e.innerText.trim(), ic: !!e.querySelector('svg') }; }));
  for (const l of lab) { assert.ok(l.name && l.name.length > 1, `${T}: ${l.sel} has an accessible name`); assert.ok(l.after === 'none' || l.after === 'normal' || l.after === '""', `${T}: ${l.sel} has no label text (${l.after})`); assert.equal(l.own, '', `${T}: ${l.sel} no own text`); if (WORDS[l.sel]) assert.ok(l.text.startsWith(WORDS[l.sel]), `${T}: ${l.sel} reads "${l.text}"`); else assert.ok(l.text === '' || /^\d+$/.test(l.text), `${T}: ${l.sel} shows no word ("${l.text}")`); assert.ok(l.ic, `${T}: ${l.sel} has an icon`); }
  const sbr = await rect(page, '#statusbar'); if (!phone) assert.ok(sbr.r >= W - edge - 12 && sbr.l > W / 5, T + ': status bar at the bottom right ' + JSON.stringify(sbr));

  // perspective toggles the camera
  assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), false);
  await click(page, '#ortho', touch); await page.waitForFunction(() => window.__af.view.isOrtho());
  assert.match(await page.getAttribute('#ortho', 'aria-label'), /Orthographic/, T + ': the name follows the state');
  assert.equal(await page.getAttribute('#ortho', 'aria-checked'), 'true', T + ': pressed state');
  await click(page, '#ortho', touch); await page.waitForFunction(() => !window.__af.view.isOrtho());
  // grid, snap, section
  await click(page, '#gridtog', touch); assert.equal(await page.evaluate(() => window.__af.view.gridOn()), false, T + ': grid off'); await click(page, '#gridtog', touch); assert.equal(await page.evaluate(() => window.__af.view.gridOn()), true);
  const snap0 = await page.evaluate(() => window.__af.S.snap); await click(page, '#statusbar [data-gz=snap]', touch); assert.equal(await page.evaluate(() => window.__af.S.snap), !snap0, T + ': snap toggles'); await click(page, '#statusbar [data-gz=snap]', touch);
  await click(page, '#sec-btn', touch); await page.waitForSelector('#secctl:not([hidden])'); assert.equal(await page.evaluate(() => window.__af.S.sec.on), true, T + ': section on'); await click(page, '#sec-btn', touch); await page.waitForSelector('#secctl', { state: 'hidden' });

  // units: popover changes a displayed value from mm to in, and back
  await page.evaluate(() => { const b = window.__af.S.project.features.find((f) => f.type); window.__af.S.sel = b ? b.id : null; });
  const stat0 = await page.evaluate(() => document.querySelector('#stats').textContent);
  await click(page, '#sb-units', touch); await page.waitForSelector('#unitpop:not([hidden])');
  const pr = await rect(page, '#unitpop'); assert.ok(pr.l >= 0 && pr.r <= W && pr.t >= 0 && pr.b <= H, T + ': popover on screen');
  await click(page, '#unitpop [data-v=in]', touch); await page.waitForTimeout(250);
  const stat1 = await page.evaluate(() => document.querySelector('#stats').textContent);
  assert.match(stat0, /\d mm/, T + ': stats in mm first: ' + JSON.stringify(stat0)); assert.match(stat1, /\d in(?![a-z])/, T + ': stats in inches'); assert.doesNotMatch(stat1, /\d mm/);
  assert.equal(await page.evaluate(() => document.querySelector('#sb-read').textContent.trim().startsWith('in')), true, T + ': readout');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('forge.units')).len), 'in', T + ': saved on the device');
  assert.equal(await page.evaluate(() => window.__af.S.project.settings.units.len), 'in', T + ': saved in the project');
  await click(page, '#u-dec-plus', touch); assert.equal(await page.textContent('#u-dec'), '3');
  await click(page, '#u-reset', touch); await page.waitForTimeout(200);
  assert.match(await page.evaluate(() => document.querySelector('#stats').textContent), /\d mm/, T + ': reset returns to mm');
  await page.keyboard.press('Escape'); await page.mouse.click(W / 2, 60); if (phone) await page.evaluate(() => document.querySelector('#sbitems').classList.remove('open'));

  // right column: readout, view toolkit, navigation bar: ONE right edge, shared with the header cluster and the Inspector card
  const nav = await rect(page, '#rail'); assert.ok(Math.abs(W - nav.r - edge) <= 1, T + ': navigation bar ends at --edge ' + JSON.stringify(nav));
  const hc = await rect(page, '#topbar'); assert.ok(Math.abs(hc.r - nav.r) <= 1, T + ': header cluster and navigation bar share a right edge ' + hc.r + ' vs ' + nav.r);
  const vkb = await rect(page, '#viewkit'); assert.ok(Math.abs(vkb.r - nav.r) <= 1, T + ': view toolkit shares the right edge ' + vkb.r + ' vs ' + nav.r);
  assert.ok(vkb.t >= nav.b - 1 && vkb.b <= strip.t, T + ': the orientation toolkit sits at the bottom, below the navigation bar ' + JSON.stringify([vkb, nav]));
  // the compass is not floating: on a wide window the triad's bottom is one --gap above the page bar (flush with the corner), and it has no backdrop disc
  if (!phone && W >= 1200 && H >= 600) { const cvr = await rect(page, '#vk-cv'), gp = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap'))); assert.ok(Math.abs(strip.t - gp - cvr.b) <= 1.5, T + ': the triad sits one --gap above the page bar ' + JSON.stringify([strip.t, gp, cvr.b])); assert.ok(Math.abs(W - edge - cvr.r) <= 40, T + ': and in the bottom right corner'); }
  // centred on the right edge, unless the bottom stack (note, prompt row, bar) is tall enough that the triad and readout need the room: then the bar rests one --gap above them (no overlaps: test_ui_align)
  const stt = await rect(page, '#stats'), colTop = stt ? stt.t : vkb.t;
  if (!phone && H > 520) assert.ok(Math.abs((nav.t + nav.b) / 2 - H / 2) <= 4 || Math.abs(nav.b + 8 - colTop) <= 2, T + ': the navigation bar is centred on the right edge, or rests above the triad ' + JSON.stringify([nav, stt, vkb]));
  assert.ok(nav.b <= strip.t - 1, T + ': navigation bar clears the bar');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#rail > button')].map((b) => b.id)), ['nav-orbit', 'nav-pan', 'nav-zoom', 'fit-btn'], T + ': Orbit, Pan, Zoom and one Centre');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#view-face,#viewpop,#vk-home,#vk-proj,#v-fit').length), 0, T + ': the duplicate controls are gone');
  assert.equal(await page.evaluate(() => document.querySelectorAll('[id=ortho],[id=vk-proj],[data-tip*=rojection]').length), 1, T + ': exactly one projection toggle');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#fit-btn').length * 10 + document.querySelectorAll('#vk-iso').length), 11, T + ': one Centre, one default view');
  await click(page, '#nav-pan', touch); assert.equal(await page.evaluate(() => window.__af.view.getNav()), 'pan'); await click(page, '#nav-orbit', touch);
  assert.match(await page.getAttribute('#fit-btn', 'aria-label'), /^Centre/, T + ': Centre is named');
  await page.evaluate(() => window.__af.view.setView('top')); await page.waitForFunction(() => window.__af.S.viewName === 'top');
  await click(page, '#fit-btn', touch); // frames everything when nothing is selected

  // view toolkit (the UCS icon's replacement), in the right column: clicking a tip changes the camera, the ISO corner is the default view
  await click(page, '#vk-iso', touch); await page.waitForFunction(() => window.__af.S.viewName === 'iso');
  const pos = await page.evaluate(() => { const cv = document.querySelector('#vk-cv'), r = cv.getBoundingClientRect(); return { l: r.left, t: r.top, k: r.width / cv.width }; });
  const tips = await page.evaluate(() => window.__vk && window.__vk.tips());
  assert.ok(tips && tips.length === 6, T + ': six axis tips');
  const top = tips.find((t) => t.view === 'top'); await page.mouse.click(pos.l + top.x * pos.k, pos.t + top.y * pos.k);
  await page.waitForFunction(() => window.__af.S.viewName === 'top', null, { timeout: 4000 }); assert.equal(await page.evaluate(() => window.__af.S.viewName), 'top', T + ': the tip that points up looks from the top');
  await click(page, '#vk-iso', touch); await page.waitForFunction(() => window.__af.S.viewName === 'iso');

  // nothing overlaps
  const boxes = {}; for (const s of ['#viewkit', '#rail', '#stats', '#botstrip', 'header', '#topbar', '#left.show', '#inspsec.show']) boxes[s] = await rect(page, s);
  assert.ok(!hit(boxes['#viewkit'], boxes['#rail']) && !hit(boxes['#viewkit'], boxes['#botstrip']) && !hit(boxes['#rail'], boxes['#botstrip']), T + ': toolkit, nav bar and bar do not overlap');
  assert.ok(!hit(boxes['#stats'], boxes['#viewkit']) && !hit(boxes['#stats'], boxes['#rail']), T + ': readout clear of the toolkit and the navigation bar');
  assert.ok(!hit(boxes['#viewkit'], boxes['#left.show']), T + ': toolkit clear of the left panel');
  assert.ok(!hit(boxes['#topbar'], boxes['#inspsec.show']) && !hit(boxes['#topbar'], boxes['#left.show']), T + ': header cluster clear of the panels');
  if (boxes['#inspsec.show']) { assert.ok(Math.abs(boxes['#inspsec.show'].r - nav.r) <= 1, T + ': the Inspector shares the right edge'); assert.ok(!hit(boxes['#inspsec.show'], boxes['#viewkit']) && !hit(boxes['#inspsec.show'], boxes['#rail']), T + ': Inspector clear of the right column'); }
  assert.equal(await page.evaluate(() => { const k = document.querySelector('#kstate'); const r = k.getBoundingClientRect(); return k.closest('#statusbar') ? 'bar' : (r.width ? 'floating' : 'hidden'); }), 'bar', T + ': the kernel state lives in the status bar');
  const kids = await page.evaluate(() => [...document.querySelectorAll('#bottom > *')].map((e) => { const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; }).filter(Boolean));
  for (const k of kids) assert.ok(!hit(boxes['#viewkit'], k), T + ': toolkit clear of the prompt area ' + JSON.stringify([boxes['#viewkit'], k]));
  // names: a cursor shows the bubble on hover; touch shows it on a long press (about 450 ms), which disappears on release and does not press the button
  const shown = () => page.evaluate(() => { const t = document.querySelector('#lptip'); return t && !t.hidden ? t.textContent : null; });
  const ev = (sel, type) => page.evaluate(({ sel, type }) => { const e = document.querySelector(sel), r = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); }, { sel, type });
  if (!touch) {
    assert.equal(await page.evaluate(() => document.querySelector('#theme').hasAttribute('title')), false, T + ': one tooltip, not a native title as well');
    await page.hover('#theme'); await page.waitForFunction(() => { const t = document.querySelector('#lptip'); return t && !t.hidden; }, null, { timeout: 3000 });
    assert.match(await shown(), /^Light or dark/, T + ': hover names the item'); const tb2 = await rect(page, '#lptip'), gb = await rect(page, '#theme'); assert.ok(tb2.b <= gb.t, T + ': the bubble sits above the item');
    await page.mouse.move(W / 2, 120); await page.waitForFunction(() => document.querySelector('#lptip').hidden); await page.hover('#rail #nav-pan'); await page.waitForFunction(() => { const t = document.querySelector('#lptip'); return t && !t.hidden; }); assert.match(await shown(), /^Pan/); await page.mouse.move(W / 2, 120);
  } else {
    for (const [sel, name] of [['#layers-btn', /Overlays/], ['#rail #nav-pan', /^Pan/], ['#vk-iso', /Default view/], ['#rail #fit-btn', /^Centre/]]) {
      const g0 = await page.evaluate(() => window.__af.view.gridOn());
      await ev(sel, 'pointerdown'); await page.waitForTimeout(250); assert.equal(await shown(), null, T + ': not yet at 250 ms ' + sel);
      await page.waitForFunction(() => { const t = document.querySelector('#lptip'); return t && !t.hidden; }, null, { timeout: 2500 }).catch(() => {}); assert.match(await shown() || '', name, T + ': a held press names ' + sel);
      await ev(sel, 'pointerup'); assert.equal(await shown(), null, T + ': the bubble goes away on release ' + sel);
      assert.equal(await page.evaluate(() => window.__af.view.gridOn()), g0);
    }
    // the click that ends a long press is not a tap on the button
    await page.evaluate(() => window.__af.view.setView('top'));
    await ev('#vk-iso', 'pointerdown'); await page.waitForFunction(() => { const t = document.querySelector('#lptip'); return t && !t.hidden; }, null, { timeout: 2500 }); await ev('#vk-iso', 'pointerup'); await page.evaluate(() => document.querySelector('#vk-iso').click()); await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.__af.S.viewName), 'top', T + ': the long press did not trigger the button');
    await page.evaluate(() => window.__af.view.setView('iso'));
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), T + ': no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, `chrome-${size}-${theme}.png`) });
  await ctx.close();
}
assert.deepEqual(errors, [], 'no page errors');
console.log('test_ui_chrome: ok');
await browser.close(); srv.close();
