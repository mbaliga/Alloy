// "Easy to reach, simple to understand" (Playwright): the first screen at three viewports, the compact reply card, honest NEXT chips while the
// model builds, plain words in the result and layer panels, the 44 px rule on a wide touch screen, labels on touch.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_ux.mjs   (UX_NO_BUILD=1 skips the build; SHOTS=<dir> saves screenshots)
// Skips without Playwright. Chromium with each device's screen size and touch; not WebKit.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_ux: Playwright is not available.'); process.exit(0); }
if (!process.env.UX_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const openPane = async (page, pane) => { for (let i = 0; i < 2 && !(await page.$('#left.show')); i++) await page.tap('#pt-design'); await page.tap(`#left .ptabs [data-pane=${pane}]`); }; // the phone's panels live under the Design tab now
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const VPS = [['desktop', { width: 1440, height: 900 }, false], ['ipad', { width: 1024, height: 768 }, true], ['phone', { width: 390, height: 844 }, true]];

async function visit(vp, touch, query = 'index.html?start=pizero') {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch && vp.width < 900, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + query); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await page.waitForTimeout(600);
  return { ctx, page };
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png') }); };
// every visible interactive element, its box, and which are under 44 px in either direction
const smallTargets = (page) => page.evaluate(() => {
  const sel = 'button,a[href],input:not([type=hidden]):not([type=checkbox]):not([type=range]):not([type=file]),select,textarea,summary,[role=button],[role=tab],[role=switch],[tabindex="0"]';
  const out = [];
  for (const e of document.querySelectorAll(sel)) {
    let p = e, hid = false; while (p) { const cs = getComputedStyle(p); if (p.hidden || cs.display === 'none' || cs.visibility === 'hidden') { hid = true; break; } p = p.parentElement; } if (hid) continue;
    const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    if (r.width < 43.5 || r.height < 43.5) out.push(`${e.tagName.toLowerCase()}#${e.id}.${String(e.className).slice(0, 24)} ${Math.round(r.width)}x${Math.round(r.height)} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24)}"`);
  }
  return out;
});

// ───────────────────────── 1. the first screen, three viewports ─────────────────────────
for (const [name, vp, touch] of VPS) {
  const { ctx, page } = await visit(vp, touch);
  const T = `${name} ${vp.width}x${vp.height}`, H = vp.height, W = vp.width;
  await shot(page, 'ux-1-first-' + name);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, T + ': no sideways scroll');
  // one calm line, then the three examples (short names; the full sentence is in the tip and is what is sent)
  assert.match(await page.textContent('#reply .txt'), /^Describe the enclosure you want, or tap one$/, T + ': one calm line says what to do');
  const chips = await page.$$eval('#reply .chips.starter .chip', (cs) => cs.map((c) => ({ t: c.textContent, full: c.dataset.prompt, vis: !!c.offsetParent })));
  assert.equal(chips.length, 3, T + ': three examples'); assert.ok(chips.every((c) => c.t.length <= 26 && c.full.length > c.t.length && c.vis), T + ': short names, full text kept ' + JSON.stringify(chips.map((c) => c.t)));
  // the card is capped and never over the middle of the model
  const R = await page.evaluate(() => { const r = document.querySelector('#reply').getBoundingClientRect(), b = document.querySelector('#bottom').getBoundingClientRect(), hd = document.querySelector('header').getBoundingClientRect(); return { h: r.height, top: r.top, bottomTop: b.top, headerBottom: hd.bottom }; });
  assert.ok(R.h <= H * (W < 900 ? 0.22 : 0.26) + 1, `${T}: the reply card is ${Math.round(R.h)} px, within its cap`);
  assert.ok(R.bottomTop - R.headerBottom >= H * 0.45, `${T}: the model keeps at least 45% of the height (${Math.round(R.bottomTop - R.headerBottom)} of ${H})`);
  const over = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#reply,#bottom,#left'), [W / 2 + (W > 900 ? 120 : 0), H * 0.4]);
  assert.equal(over, false, T + ': nothing covers the middle of the model');
  // the project name shows in full, the prompt placeholder is not cut mid-word
  const nm = await page.evaluate(() => { const e = document.querySelector('#pname'); return { v: e.value, clipped: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1 }; });
  assert.equal(nm.v, 'Pi Zero enclosure'); assert.equal(nm.clipped, false, T + ': the project name is not clipped');
  const ph = await page.evaluate(() => { const a = document.querySelector('#ask'), cs = getComputedStyle(a), c = document.createElement('canvas').getContext('2d'); c.font = `${cs.fontSize} ${cs.fontFamily}`; return { text: a.placeholder, w: c.measureText(a.placeholder).width, avail: a.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), full: a.dataset.full }; });
  assert.ok(ph.w <= ph.avail + 1, `${T}: the placeholder fits its line (${Math.round(ph.w)} <= ${Math.round(ph.avail)}) "${ph.text}"`);
  assert.ok(/enclosure/i.test(ph.full || ph.text), T + ': and still says what to do (the whole line, shortened at a word on a phone: the tools button takes room beside the prompt)');
  if (W < 900) { // a long file name: one line that ends in an ellipsis, the field stays 44 px to tap and says the whole name
    const long = 'a-very-long-board-assembly-export-name_with_a_long_tail';
    await page.evaluate((v) => { const A = window.__af; const P = JSON.parse(JSON.stringify(A.S.project)); P.name = v; A.commit(P); }, long);
    await page.waitForTimeout(200);
    const g = await page.evaluate(() => { const e = document.querySelector('#pname'), cs = getComputedStyle(e), r = e.getBoundingClientRect(); return { v: e.value, title: e.title, h: r.height, tag: e.tagName, over: cs.textOverflow, wider: e.scrollWidth > e.clientWidth, hit: document.elementFromPoint(r.left + 10, r.bottom - 4) === e, top: document.elementFromPoint(r.left + 10, r.top + 3) === e }; });
    assert.equal(g.v, long); assert.equal(g.title, long, T + ': the whole name is in the tip');
    assert.ok(g.tag === 'INPUT' && g.over === 'ellipsis' && g.wider, T + ': one line that ends in an ellipsis ' + JSON.stringify(g));
    assert.ok(g.h >= 43.5 && g.hit && g.top, T + ': the field is still 44 px to tap, padding included');
  }
  // Pick is reachable and asks to tap on touch
  if (touch) assert.equal(await page.textContent('#pf-hint'), 'Tap a part in the view…');
  await ctx.close();
}

// ───────────────────────── 2. the 44 px rule on any touch screen ─────────────────────────
for (const [name, vp] of VPS.filter((v) => v[2])) {
  const { ctx, page } = await visit(vp, true);
  const T = `${name} touch`;
  let small = await smallTargets(page);
  assert.deepEqual(small, [], T + ': every visible control is at least 44 px: ' + small.join(' | '));
  // each panel tab, then the prompt panel with its focus row
  for (const pane of ['layers', 'params', 'check', 'loop', 'analyze']) {
    if (vp.width >= 900) await page.tap(`[data-pane=${pane}]`);
    else if (pane === 'analyze') await page.tap('#t-an'); else if (pane === 'loop') await page.tap('#pt-loops'); else await openPane(page, pane);
    await page.waitForTimeout(150);
    small = await smallTargets(page); assert.deepEqual(small, [], `${T}, ${pane} pane: ${small.join(' | ')}`);
  }
  if (vp.width < 900) { assert.equal(await page.isVisible('#left .sheet-close'), true); await page.tap('#left .sheet-close'); }
  await page.tap('#spark'); await page.waitForSelector('#promptbar.open');
  small = await smallTargets(page); assert.deepEqual(small, [], `${T}, prompt panel open: ${small.join(' | ')}`);
  // the "i" tip: a 44 px hit area around a glyph that stays small
  await ctx.close();
}
{ // wide touch: the panel tabs carry a visible word, and a long press names an icon (a title tooltip never shows on touch)
  const { ctx, page } = await visit({ width: 1024, height: 768 }, true);
  const labels = await page.$$eval('.ptabs button[data-pane]', (bs) => bs.filter((b) => b.offsetParent && getComputedStyle(b, '::after').display !== 'none').map((b) => getComputedStyle(b, '::after').content.replace(/"/g, '')));
  assert.deepEqual(labels, ['Layers', 'Params', 'Check'], 'iPad: the three panel tabs show their names (Analysis and Loops are the page tabs, which are words already)');
  await page.evaluate(() => { const e = document.querySelector('#exp'), r = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 5, clientY: r.top + 5 })); });
  await page.waitForSelector('#lptip:not([hidden])', { timeout: 3000 });
  assert.match(await page.textContent('#lptip'), /Export/, 'iPad: a long press on the Export icon says what it is');
  await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' })));
  // the kernel cards carry one plain sentence
  await page.tap('#kchip'); await page.waitForSelector('#kerneldlg[open]');
  const kone = await page.$$eval('#kerneldlg .kcard .kone', (e) => e.map((x) => x.textContent));
  assert.deepEqual(kone, ['Fast, faceted', 'Exact curves (slower to start)'], 'each kernel card has one plain sentence');
  await ctx.close();
}

// ───────────────────────── 3. the first design, on a phone: card size, honest chips, plain words, pick ─────────────────────────
{
  const { ctx, page } = await visit({ width: 390, height: 844 }, true);
  const H = 844, T = 'phone';
  await page.evaluate(() => window.__af.replyCard.setDelays(1200, 2400));
  await page.tap('#reply .chips.starter .chip'); // the first example, no typing
  await page.waitForSelector('#reply .nextstrip [data-an=thermal]', { timeout: 15000 });
  // the model is still building: the chips say so
  assert.equal(await page.evaluate(() => window.__af.buildGate.isBuilding()), true, T + ': the model is still building when the next steps appear');
  assert.match(await page.textContent('#reply .nsb'), /^Building/, T + ': the strip says it is building');
  assert.equal(await page.evaluate(() => !!document.querySelector('#reply .nextstrip.waiting')), true);
  await shot(page, 'ux-3a-building');
  // exactly three next steps, in plain words; the others wait behind the details
  const strip = await page.$$eval('#reply .nextstrip .chip', (cs) => cs.map((c) => c.textContent));
  assert.deepEqual(strip, ['Heat', 'Make smaller', 'Point', 'More analyses'], T + ': three plain next steps and the more-analyses chip');
  const card = await page.evaluate(() => { const r = document.querySelector('#reply').getBoundingClientRect(); return { h: r.height, top: r.top }; });
  assert.ok(card.h <= H * 0.22 + 1, `${T}: the reply card is ${Math.round(card.h)} px of ${H} (at most 22%)`);
  assert.equal(await page.isVisible('#reply [data-an=airflow]'), false, T + ': the other steps are not on the surface');
  // tap Heat while it builds: queued, never silently nothing
  await page.tap('#reply [data-an=thermal]');
  assert.equal(await page.evaluate(() => document.querySelector('#reply [data-an=thermal]').classList.contains('queued')), true, T + ': the tap is queued');
  assert.match(await page.textContent('#reply [data-an=thermal]'), /waiting for the build/);
  assert.equal(await page.evaluate(() => !!document.querySelector('#p-analyze #an-result')), false, T + ': nothing ran on the old board');
  // the build lands, and the queued heat run starts by itself
  await page.waitForFunction(() => !window.__af.buildGate.isBuilding(), null, { timeout: 150000 });
  await page.waitForFunction(() => window.__af.analyze.state.running || document.querySelector('#p-analyze #an-result'), null, { timeout: 30000 });
  await page.waitForSelector('#p-analyze #an-result', { state: 'attached', timeout: 150000 });
  assert.equal(await page.evaluate(() => window.__af.replyCard.queue.key), null, T + ': the queue is empty again');
  assert.equal(await page.evaluate(() => document.body.dataset.page), 'analysis', T + ': a run from a next-step chip opens the ANALYSIS tab (owner decision: Analysis has its own page; the viewport is one tap away on the MODEL tab)');
  await page.tap('#t-an'); await page.waitForSelector('#left.show #an-result'); // the person opens it when they want the numbers
  await shot(page, 'ux-3b-result');
  // plain words on the result
  const txt = await page.evaluate(() => document.querySelector('#p-analyze').innerText);
  const rawIds = (txt.match(/\S*\w_\w\S*/g) || []).filter((t) => t !== t.toUpperCase()) /* a part's own name such as USB_DATA is the person's data, not an id */; assert.deepEqual(rawIds, [], T + ': no raw ids (snake_case) in the result panel'); assert.ok(!/SURFACE_TEMPERATURE/i.test(txt));
  assert.ok(!/Thermal estimate\s*·\s*Thermal estimate/i.test(txt), T + ': one title');
  assert.match(txt, /Hottest part within limit/i); assert.match(txt, /\d+\.\d\s*°C/); assert.ok(!/\d\.\d{3,}\s*°C/.test(txt), T + ': temperatures at one decimal');
  assert.ok(!/\bcached\b/i.test(txt) || /same as last run/i.test(txt), T + ': cached says what it means');
  const lg = await page.evaluate(() => document.querySelector('#legend').innerText);
  assert.ok(!/SURFACE_TEMPERATURE/.test(lg) && /Surface temperature \(/i.test(lg), T + ': the legend names the field in words: ' + lg.slice(0, 120));
  // the analysis sheet covers the card and the prompt on a phone: its close button gives them back
  await page.tap('#left .sheet-close'); assert.equal(await page.isVisible('#left.show'), false, T + ': the sheet closes');
  // the prompt stack belongs to MODEL: go back there (its sheet opens, close it) before the card checks
  await page.tap('#pt-design'); await page.waitForFunction(() => document.body.dataset.page === 'design'); await page.waitForTimeout(400); if (await page.isVisible('#left.show')) await page.tap('#left .sheet-close');
  // the card collapsed by itself (nothing wrong), tapping brings it back
  await page.evaluate(() => window.__af.replyCard.show('Heat result is ready.', null));
  await page.waitForFunction(() => document.querySelector('#reply').classList.contains('mini'), null, { timeout: 5000 });
  await page.evaluate(() => window.__af.replyCard.show('✕ Something failed', null)); await page.waitForTimeout(1800);
  assert.equal(await page.evaluate(() => document.querySelector('#reply').classList.contains('mini')), false, T + ': a problem never collapses by itself');
  await page.evaluate(() => window.__af.replyCard.show('Heat result is ready.', null)); await page.waitForFunction(() => document.querySelector('#reply').classList.contains('mini'), null, { timeout: 5000 });
  await page.tap('#reply .txt'); assert.equal(await page.evaluate(() => document.querySelector('#reply').classList.contains('mini')), false, T + ': a tap brings it back');
  // layers in plain words
  await openPane(page, 'layers'); await page.waitForTimeout(300);
  const ly = await page.evaluate(() => document.querySelector('#p-layers').innerText);
  assert.ok(!/IN:REAR|\bREF\b/.test(ly), T + ': no IN:REAR or bare REF in Layers: ' + ly.slice(0, 300));
  assert.match(ly, /Not printed/i); assert.match(ly, /Board parts \(room around each\)/i); assert.match(ly, /fits in from the rear/i);
  await shot(page, 'ux-3c-layers');
  assert.equal(await page.isVisible('#left .sheet-close'), true, T + ': the open sheet has a close button');
  await page.tap('#left .sheet-close'); assert.equal(await page.isVisible('#left.show'), false, T + ': and it closes the sheet');
  // pick for real: the sparkle, Pick, then a tap on the model itself sets the focus
  await page.tap('#spark'); await page.tap('#pf-pick');
  assert.equal(await page.evaluate(() => document.body.classList.contains('focuspick')), true);
  await page.waitForTimeout(1500); // the camera may still be settling after the sheet closed
  const pt = await page.evaluate(() => { const A = window.__af, b = A.S.result.bodies.find((x) => x.name === 'Shell') || A.S.result.bodies[0]; return A.view.toScreen(b.bbox.min.map((v, i) => (v + b.bbox.max[i]) / 2)); });
  const under = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return { vp: !!e?.closest('#vp'), what: e ? `${e.tagName}#${e.id}.${e.className}` : null }; }, pt);
  assert.equal(under.vp, true, T + ': the model is what is under the finger, not ' + under.what);
  await page.touchscreen.tap(pt[0], pt[1]); await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => !!window.__af.S.focus), T + ': a tap on the model while picking sets the focus (' + JSON.stringify(await page.evaluate(() => window.__af.S.focus)) + ')');
  await shot(page, 'ux-3d-picked');
  await ctx.close();
}

// ───────────────────────── 4. pick steps the card aside; the prompt panel stays small ─────────────────────────
{
  const { ctx, page } = await visit({ width: 390, height: 844 }, true);
  const H = 844;
  // a stand-in strip with the real chip wiring: ask for the same strip the app builds after a design
  await page.evaluate(() => { const l = document.createElement('div'); l.className = 'log'; const s = document.createElement('div'); s.className = 'nextstrip'; s.innerHTML = '<span class="tag">next</span><button class="chip" data-an="thermal">heat</button><button class="chip" data-an="airflow">airflow</button>'; l.append(s); window.__af.replyCard.show('Enclosure designed.', l); });
  assert.deepEqual(await page.$$eval('#reply .nextstrip .chip', (cs) => cs.map((c) => c.textContent)), ['Heat', 'Make smaller', 'Point', 'More analyses']);
  // the details: the notes and the other next steps are one tap away, Undo is on the surface
  await page.evaluate(() => { const l = document.createElement('div'); l.className = 'log'; l.innerHTML = '<code>~ one</code><code>~ two</code><button class="lnk">Undo</button>'; const s = document.createElement('div'); s.className = 'nextstrip'; s.innerHTML = '<span class="tag">next</span><button class="chip" data-an="thermal">heat</button><button class="chip" data-an="airflow">airflow</button>'; l.append(s); window.__af.replyCard.show('Enclosure designed (cell pattern, wall 1.2 mm, 0.2 mm around the parts). (Read by rules: no AI model was used.)', l); });
  assert.equal(await page.isVisible('#reply .lnk'), true, 'Undo is on the surface'); assert.equal(await page.isVisible('#reply .rc-body'), false);
  assert.match(await page.textContent('#reply .rc-det'), /^Details/);
  await page.tap('#reply .rc-det'); assert.equal(await page.isVisible('#reply .rc-body'), true, 'details open');
  assert.ok(await page.evaluate(() => { const on = (e) => e && e.getBoundingClientRect().width > 0, u = document.querySelector('#reply .rc-acts .lnk'), c = [...document.querySelectorAll('#reply .rc-acts .chip')].find(on); if (!on(u) || !c) return true; const a = u.getBoundingClientRect(), b = c.getBoundingClientRect(); return Math.abs(a.top + a.bottom - b.top - b.bottom) < 8; }), 'Undo stands on the row of the next steps, not on a line alone');
  assert.ok((await page.innerText('#reply .rc-body')).includes('~ one') && /Cell pattern, wall 1\.2 mm/.test(await page.innerText('#reply .rc-body')) && /no AI model was used/.test(await page.innerText('#reply .rc-body')));
  assert.equal(await page.isVisible('#reply [data-an=airflow]'), true, 'the other next steps are in the details');
  const dh = await page.evaluate(() => document.querySelector('#reply').getBoundingClientRect().height); assert.ok(dh <= 844 * 0.4 + 1, 'open on demand the reply is a bottom sheet of at most 40% (it was a 22% inline card; the resting card is now one slim line): ' + dh); // changed on purpose: details open as a bottom sheet, src/reply-card.js
  await page.tap('#reply .rc-x'); assert.equal(await page.isVisible('#reply'), false, 'the card can be dismissed');
  await page.evaluate(() => { const l = document.createElement('div'); l.className = 'log'; const s = document.createElement('div'); s.className = 'nextstrip'; s.innerHTML = '<span class="tag">next</span><button class="chip" data-an="thermal">heat</button><button class="chip" data-an="airflow">airflow</button>'; l.append(s); window.__af.replyCard.show('Enclosure designed.', l); });
  await page.tap('#reply [data-act=point]');
  assert.equal(await page.evaluate(() => document.body.classList.contains('focuspick')), true, 'Point at a part starts picking');
  assert.equal(await page.isVisible('#reply'), false, 'the card steps aside while picking');
  const pp = await page.evaluate(() => { const r = document.querySelector('#promptbar').getBoundingClientRect(); return { h: r.height }; });
  assert.ok(pp.h <= H / 3, `the prompt panel in pick mode is ${Math.round(pp.h)} px (at most a third of ${H})`);
  assert.equal(await page.evaluate(() => !!document.elementFromPoint(195, 400)?.closest('#bottom,#left,#reply')), false, 'the middle of the view can be tapped');
  await page.tap('#pclose'); assert.equal(await page.evaluate(() => document.body.classList.contains('focuspick')), false);
  // the open prompt panel (no pick) is at most a third of the screen, with the card minimised under it
  await page.tap('#spark'); await page.waitForSelector('#promptbar.open');
  await page.evaluate(() => { const l = document.createElement('div'); l.className = 'log'; l.innerHTML = '<code>~ one</code>'; window.__af.replyCard.show('Enclosure designed. A second sentence.', l); });
  const open = await page.evaluate(() => { const r = document.querySelector('#reply'), pb = document.querySelector('#promptbar').getBoundingClientRect(); return { prompt: pb.height, withCard: pb.bottom - (r.hidden ? pb.top : r.getBoundingClientRect().top) }; });
  assert.ok(open.withCard <= 844 / 3, `the open prompt panel with the card above it is ${Math.round(open.withCard)} px (at most a third of 844)`);
  await shot(page, 'ux-4-prompt-open');
  await ctx.close();
}

// ───────────────────────── 5. round two: next steps, one panel at a time, 44 px, plain Layers, Analyze first, export feedback, desktop words ─────────────────────────
const R2 = [['iPhone SE', { width: 375, height: 667 }, true], ['iPhone 15 Pro', { width: 393, height: 852 }, true], ['iPad', { width: 1024, height: 768 }, true], ['desktop', { width: 1440, height: 900 }, false]];
const overlap = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
for (const [name, vp, touch] of R2) {
  const { ctx, page } = await visit(vp, touch);
  const T = `${name} ${vp.width}x${vp.height}`, click = (sel) => (touch ? page.tap(sel) : page.click(sel));
  await page.evaluate(() => window.__af.replyCard.setDelays(60000, 60000));
  await click('#reply .chips.starter .chip');
  await page.waitForSelector('#reply .nextstrip [data-an=thermal]', { timeout: 30000 });
  await page.waitForFunction(() => !window.__af.buildGate.isBuilding(), null, { timeout: 150000 });
  // (1) Heat: the card keeps Undo, offers honest next steps, and carries no note of an earlier reply
  await click('#reply .nextstrip [data-an=thermal]');
  await page.waitForFunction(() => window.__af.analyze.state.result, null, { timeout: 150000 });
  await page.waitForFunction(() => /: done/.test(document.querySelector('#reply').textContent), null, { timeout: 60000 }); await page.waitForTimeout(500); // the analysis result is set a moment before its reply replaces the design reply: read the Heat reply, not the design one still showing
  const card = await page.evaluate(() => { const b = document.querySelector('#reply'); return { chips: [...b.querySelectorAll('.nextstrip .chip')].map((c) => c.textContent.replace(/ · waiting.*/, '')), undo: !!b.querySelector('.lnk'), notes: [...b.querySelectorAll('[data-note]')].map((n) => n.textContent), text: b.textContent }; });
  assert.ok(card.undo, T + ': the heat reply still has Undo');
  assert.ok(card.chips.includes('Make smaller') && card.chips.includes('Point'), T + ': next steps after heat: ' + card.chips);
  assert.ok(card.chips.includes('Make cooler') ? card.chips.includes('Add vents') : (card.chips.includes('Airflow') || card.chips.includes('More analyses')), T + ': the improving actions follow the result: ' + card.chips);
  assert.deepEqual(card.notes.filter((n) => /Envelope|next: heat|run the heat/i.test(n)), [], T + ': no stale note from the design reply');
  // the notes of a reply live on that reply only: a note made for a replaced reply is dropped
  const dropped = await page.evaluate(() => { const rc = window.__af.replyCard, id = rc.id(); rc.show('Something else.', null); return rc.note('late note', null, id); });
  assert.equal(dropped, false, T + ': a late note for a replaced reply is dropped');
  await page.evaluate(() => { const A = window.__af; A.replyCard.show('Heat done.', null); }); // (a reply with nothing of its own keeps Undo for the last edit)
  assert.equal(await page.evaluate(() => !!document.querySelector('#reply .lnk')), true, T + ': Undo stays until something else changes the document');
  // (2) panels: the sheet did not open by itself; one panel at a time; nothing on top of the model's middle
  await page.evaluate(() => document.querySelector('#pt-design').click()); // a chip run opens the ANALYSIS tab (its own page); MODEL brings the viewport back
  const sheetOpen = await page.evaluate(() => { const l = document.querySelector('#left'); return innerWidth < 900 && l.classList.contains('show'); });
  assert.equal(sheetOpen, false, T + ': on the MODEL tab no Analyze sheet covers the model');
  await click('#spark'); await page.waitForSelector('#promptbar.open');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))); // the stack is measured again after the panel opens (ResizeObserver, then a frame): an idle page gets here within those frames
  const boxes = await page.evaluate(() => Object.fromEntries(['#reply', '#promptbar', '#legend', '#left', '#stats'].map((s) => { const e = document.querySelector(s); const r = e && e.getBoundingClientRect(); const vis = e && !e.hidden && getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0; return [s, vis ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null]; })));
  const vis = Object.entries(boxes).filter(([, v]) => v);
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) assert.equal(overlap(vis[i][1], vis[j][1]), false, `${T}: ${vis[i][0]} and ${vis[j][0]} overlap while the prompt panel is open`);
  assert.equal(boxes['#legend'], null, T + ': the legend steps aside while the prompt panel is open');
  if (vp.width < 900) { const mid = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#reply,#promptbar,#legend,#left,#bottom'), [vp.width / 2, vp.height * 0.4]); assert.equal(mid, false, T + ': the middle of the model is free'); }
  // (3) 44 px with a part picked, the prompt panel, the chips and the tip button (touch)
  await click('#pf-pick');
  const pt = await page.evaluate(() => { const A = window.__af, b = A.S.result.bodies.find((x) => x.name === 'Shell') || A.S.result.bodies[0]; return A.view.toScreen(b.bbox.min.map((v, i) => (v + b.bbox.max[i]) / 2)); });
  if (touch) await page.touchscreen.tap(pt[0], pt[1]); else await page.mouse.click(pt[0], pt[1]);
  await page.waitForFunction(() => !!window.__af.S.focus, null, { timeout: 8000 });
  await page.waitForTimeout(400);
  await shot(page, 'ux-5-picked-' + name.replace(/\W+/g, ''));
  if (touch) {
    const small = await smallTargets(page); assert.deepEqual(small, [], `${T}: with a part picked every control is at least 44 px: ${small.join(' | ')}`);
    assert.ok(await page.evaluate(() => !!document.querySelector('.pact') && !!document.querySelector('#pf-clear')), T + ': the quick-change chips and clear-focus are on screen');
  }
  await page.evaluate(() => document.querySelector('#pclose').click());
  // (4) Layers in plain words, names whole
  if (vp.width >= 900) await click('.ptabs [data-pane=layers]'); else { await openPane(page, 'layers'); }
  await page.waitForTimeout(300); await page.evaluate(() => { document.querySelector('#asm-board').open = true; }); await page.waitForTimeout(100);
  const L = await page.evaluate(() => { const p = document.querySelector('#p-layers'); const nm = [...p.querySelectorAll('.nm')].filter((e) => e.offsetParent); return { text: p.innerText, clipped: nm.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent), notPrinted: [...p.querySelectorAll('.tag.ref')].filter((e) => /not printed|reference/i.test(e.textContent)).map((e) => e.textContent) }; });
  assert.doesNotMatch(L.text, /untagged only|kept clear|keep original|board heat, W|space around parts, mm|\borient\b|reference \(not printed\)/i, T + ': plain words in Layers: ' + L.text.replace(/\n/g, ' | ').slice(0, 400));
  assert.deepEqual(L.clipped, [], T + ': no part name is cut off');
  assert.ok(L.notPrinted.every((t) => t.trim() === 'Not printed'), T + ': the tag on a reference row is the short "Not printed" (the long words are in its tip): ' + L.notPrinted);
  assert.match(L.text, /Space around parts \(mm\)/i); assert.match(L.text, /Board heat \(W\)/i); assert.match(L.text, /Turn the board/i);
  if (vp.width < 900) await page.tap('#left .sheet-close');
  // (5) Analyze: the sentence and the improving action first, the settings behind a disclosure
  await click('#t-an');
  await page.waitForSelector('#p-analyze #an-result');
  const A = await page.evaluate(() => { const p = document.querySelector('#p-analyze'), pos = (s) => { const e = p.querySelector(s); return e ? e.getBoundingClientRect().top : null; }; return { verdict: pos('#an-verdict'), improve: pos('#an-improve'), more: pos('#an-more'), open: p.querySelector('#an-more').open, scroll: p.scrollHeight, view: p.clientHeight, summary: p.querySelector('#an-more > summary').textContent, tips: p.querySelector('.asec > .shead').querySelectorAll('.i').length }; });
  assert.ok(A.verdict !== null && A.improve !== null && A.verdict < A.improve && A.improve < A.more, T + ': sentence, then what to do, then Settings ' + JSON.stringify(A));
  assert.equal(A.open, false, T + ': Settings is closed to begin with'); assert.equal(A.summary, 'Settings');
  assert.ok(A.scroll <= 1500, `${T}: the Analyze pane is ${A.scroll} px, not a wall of settings`);
  assert.equal(A.tips, 1, T + ': one tip beside "Analysis", not two');
  if (touch) { const small = await smallTargets(page); assert.deepEqual(small, [], `${T}, Analyze: ${small.join(' | ')}`); }
  if (vp.width < 900) await page.tap('#left .sheet-close');
  // (6) Export: a file name in a toast, a menu that does not hold "Open project"
  if (vp.width < 900) await click('#hmore'); // on a phone the header actions sit behind the ellipsis
  await click('#exp');
  const mi = await page.$$eval('#expm .mi', (b) => b.map((x) => x.textContent));
  assert.ok(!mi.some((t) => /open project/i.test(t)), T + ': Open project is not under Export: ' + mi);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('#expm')).backgroundColor); const alpha = bg.startsWith('rgba') ? parseFloat(bg.split(',')[3]) : 1;
  assert.ok(alpha >= 0.9, T + ': the Export menu is opaque enough to read over the Inspector (' + bg + ')');
  const dl = page.waitForEvent('download', { timeout: 120000 });
  await page.evaluate(() => [...document.querySelectorAll('#expm .mi')].find((b) => b.textContent === 'Project (.json)').click());
  const d = await dl; assert.match(d.suggestedFilename(), /^Pi_Zero_enclosure.*\.alloy\.json$/, T + ': the file keeps its name');
  await page.waitForFunction(() => document.querySelector('#toast') && !document.querySelector('#toast').hidden && /^Saved /.test(document.querySelector('#toast').textContent), null, { timeout: 5000 });
  assert.match(await page.textContent('#toast'), /^Saved Pi_Zero_enclosure.*\.alloy\.json$/, T + ': a toast says what was saved');
  // (7) desktop: icons only by default (owner decision), words appear with Show labels, and every icon button has a name
  if (!touch) {
    const wordsNow = () => page.$$eval('header .ib .lb, #dock .ib .lb', (e) => e.filter((x) => x.offsetParent && getComputedStyle(x).display !== 'none' && getComputedStyle(x).visibility !== 'hidden' && x.getBoundingClientRect().width > 0).map((x) => x.textContent));
    assert.deepEqual(await wordsNow(), [], T + ': icons only by default');
    await page.evaluate(() => document.body.classList.add('labels'));
    const words = await wordsNow();
    for (const w of ['New', 'Template', 'Export', 'Import']) assert.ok(words.includes(w), `${T}: "${w}" is written beside its icon with labels on: ${words}`);
    assert.ok(words.some((w) => /select/i.test(w)) && words.some((w) => /measure/i.test(w)), T + ': the dock says what its tools are: ' + words);
    await page.evaluate(() => document.body.classList.remove('labels'));
  }
  const unnamed = await page.evaluate(() => [...document.querySelectorAll('button,[role=button]')].filter((b) => b.offsetParent && !(b.getAttribute('aria-label') || '').trim() && !(b.textContent || '').trim() && !(b.title || '').trim()).map((b) => `${b.id || b.className}`));
  assert.deepEqual(unnamed, [], T + ': every visible icon button has a name');
  await ctx.close();
}

assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('ux ok');
await browser.close(); srv.close();
