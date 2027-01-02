// Browser test (Playwright): four last fit problems of the client demo, each pinned at the sizes it was seen at.
//   (1) phone: pick a spot, act ("Nothing changed" reply), pick again: the stale reply is dropped on the new pick, and while a reply and the one-tap actions
//       would coexist the reply takes the actions' row (r16: never above 75 % + 4 px) and the actions come back whole, >= 44 px and on screen (390x844 and 360x740);
//   (2) the transient pill #gzhint ("Locked: unlock to move") lies wholly outside the central 50 % x 50 % of the view on Layers, Params, Check and Analysis,
//       desktop and phone, and a 5x5 grid over the central region hits only the canvas (docked panels aside);
//   (3) the phone Analysis result: the sheet's close x has a row of its own, so the heading and the timing ("0.8 S") never sit under it, scrolled or not.
//   PLAYWRIGHT=... node test_ui_final.mjs   (FINAL_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_final: Playwright is not available.'); process.exit(0); }
if (!process.env.FINAL_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => { const u = q.url.split('?')[0], f = path.join(dist, u === '/' ? 'index.html' : u); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

async function visit(w, h, touch, q = 'index.html?start=pizero') {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); });
  await page.goto(url + q); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); await page.waitForTimeout(400);
  return { ctx, page };
}
async function design(page) { // the starter board, a fitted enclosure around it (typed op), built
  await page.evaluate(() => { const A = window.__af, id = Object.keys(A.S.project.assets)[0]; A.commit(A.applyOps(A.S.project, [{ op: 'design_enclosure', asset: id }], { actor: 'user' }).project); });
  await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && !A.S.busy && Object.values(A.S.result.status || {}).every((s) => s.ok !== false); }, null, { timeout: 240000 });
  await page.evaluate(() => window.__af.view.setView('right')); await page.waitForTimeout(500);
}

// ───── (1) pick, act, pick again
for (const [w, h] of [[390, 844], [360, 740]]) {
  const T = `${w}x${h}`, { ctx, page } = await visit(w, h, true);
  await design(page);
  await page.evaluate(() => window.__af.replyCard.setDelays(600000, 600000));
  // two spots on the case, far apart, each a clean tap on the canvas (not under the bar or the rail)
  const spots = await page.evaluate(() => {
    const A = window.__af, cv = document.querySelector('#vp canvas'), out = [];
    for (let y = 150; y < innerHeight * 0.62; y += 22) for (let x = 40; x < innerWidth - 60; x += 22) {
      if (document.elementFromPoint(x, y) !== cv) continue;
      const hit = A.view.pickAt(x, y); if (hit && hit.body && Array.isArray(hit.normal) && Math.abs(hit.normal[2]) > 0.9 && out.every((o) => Math.hypot(o[0] - x, o[1] - y) > 60)) out.push([x, y, hit.body]);
    }
    return out;
  });
  assert.ok(spots.length >= 2, T + ': two pickable spots: ' + JSON.stringify(spots));
  const pickAt = async ([x, y]) => {
    if (!(await page.isVisible('#pf-pick'))) await page.click('#spark');
    await page.click('#pf-pick'); await page.waitForFunction(() => window.__af.S.focusPick === true);
    const before = await page.evaluate(() => JSON.stringify(window.__af.S.focus && window.__af.S.focus.point));
    await page.touchscreen.tap(x, y);
    await page.waitForFunction((b) => window.__af.S.focus && window.__af.S.focus.kind === 'point' && JSON.stringify(window.__af.S.focus.point) !== b, before, { timeout: 8000 });
    await page.waitForTimeout(400);
  };
  const rowFit = () => page.evaluate(() => {
    const W = innerWidth, acts = [...document.querySelectorAll('#pf-acts .pact')].slice(0, 2).map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) }; });
    const rp = document.querySelector('#reply'), rr = rp.getBoundingClientRect(), ar = document.querySelector('#pf-acts').getBoundingClientRect();
    return { W, acts, wide: document.documentElement.scrollWidth > W + 1, reply: rp.hidden ? null : { t: Math.round(rr.top), b: Math.round(rr.bottom), l: Math.round(rr.left), r: Math.round(rr.right), h: Math.round(rr.height) }, actsTop: Math.round(ar.top) };
  });
  const whole = (r, what) => { assert.equal(r.acts.length, 2, `${T}: ${what}: the first two actions exist`); for (const a of r.acts) { assert.ok(a.l >= 0 && a.r <= r.W, `${T}: ${what}: "${a.t}" is whole on screen ${a.l}..${a.r} of ${r.W}`); assert.ok(a.h >= 44, `${T}: ${what}: "${a.t}" is ${a.h} px`); } assert.equal(r.wide, false, `${T}: ${what}: no sideways page scroll`); };
  await pickAt(spots[0]);
  whole(await rowFit(), 'first pick');
  // an action that changes nothing and says why: the reply and the actions coexist
  await page.evaluate(() => { const a = document.querySelector('#ask'); a.value = 'make these vents bigger'; a.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#send').click(); });
  await page.waitForFunction(() => !document.querySelector('#reply').hidden && /No vents on .* to resize yet/.test(document.querySelector('#reply').textContent), null, { timeout: 30000 }).catch(async () => { throw new Error(T + ': no reply about the vents: ' + (await page.evaluate(() => [document.querySelector('#reply').hidden, document.querySelector('#reply').textContent, JSON.stringify(window.__af.S.focus)].join(' | ')))); });
  await page.waitForTimeout(500);
  const both = await rowFit();
  assert.ok(both.reply, T + ': the reply is showing');
  // r16 Q2 (changed on purpose): a reply above the actions started at 71 % of the height, inside the middle of the view. Now any reply takes the actions'
  // row while it shows (never above 75 % + 4 px) and the actions return, whole, when it is dismissed or hides itself
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#pf-acts')).display), 'none', `${T}: the actions give their row to the reply while it shows`);
  assert.ok(both.reply.l >= 0 && both.reply.r <= both.W, `${T}: the reply is on screen`);
  await page.tap('#reply .rc-x'); await page.waitForTimeout(300);
  const back = await rowFit(); whole(back, 'reply dismissed, actions back');
  // on 390x844 that row is below 75 % + 4 px; a 360x740 phone has less room under the middle (chip row, prompt and page bar), so there the reply sits exactly on the actions' row, never above it
  assert.ok(both.reply.t >= Math.min(h * 0.75 + 4, back.actsTop) - 1, `${T}: the reply (top ${both.reply.t}) starts on the actions' row (${back.actsTop}) or below 75 % + 4 px`);
  if (h >= 844) assert.ok(both.reply.t >= h * 0.75 + 4 - 0.5, `${T}: the reply (top ${both.reply.t}) starts below 75 % + 4 px`);
  if (shots) await page.screenshot({ path: path.join(shots, `final-${T}-reply.png`) });
  // pick again: the stale reply is dropped; the chip and the actions are whole
  await pickAt(spots[1]);
  const again = await rowFit();
  assert.equal(again.reply, null, T + ': the old reply is gone after a new pick');
  whole(again, 'second pick');
  assert.equal(await page.evaluate(() => !!window.__af.S.focus), true, T + ': the focus chip is still there');
  if (shots) await page.screenshot({ path: path.join(shots, `final-${T}-pick2.png`) });
  await ctx.close();
}

// ───── (2) the transient lock pill stays out of the central region
const grid = (page) => page.evaluate(() => { const W = innerWidth, H = innerHeight, out = {}; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const e = document.elementFromPoint(W * (0.25 + 0.5 * i / 4), H * (0.25 + 0.5 * j / 4)); if (!e || e.tagName === 'CANVAS') continue; const k = e.closest('#left, #inspsec') ? 'left' : (e.closest('[id]') || e).id || e.tagName; out[k] = (out[k] || 0) + 1; } return out; });
const DOCKED = new Set(['left', 'inspsec', 'p-layers', 'p-params', 'p-check', 'p-analyze', 'insp']);
for (const [w, h, touch] of [[1440, 900, false], [390, 844, true], [360, 740, true]]) {
  const T = `${w}x${h}`, { ctx, page } = await visit(w, h, touch, '?start=box');
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.features[0].locked = true; P.features[0].id = 'fk1'; A.commit(P); A.S.sel = 'fk1'; A.refreshSel(); A.updateGizmo(); });
  await page.waitForTimeout(600);
  for (const tab of ['layers', 'params', 'check', 'analysis']) {
    if (tab === 'analysis') await page.evaluate(() => window.__af.openAnalysis('thermal')); else {
      if (touch && !(await page.evaluate(() => !!document.querySelector('#left.show')))) await page.tap('#pt-design');
      await (touch ? page.tap : page.click).call(page, `#left [data-pane=${tab}]`);
    }
    await page.evaluate(() => { const A = window.__af; if (A.S.sel !== 'fk1') { A.S.sel = 'fk1'; A.refreshSel(); } A.updateGizmo(); });
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => { const e = document.querySelector('#gzhint'); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(), H = innerHeight; return { text: e.textContent, top: b.top, bottom: b.bottom, left: b.left, right: b.right, H, W: innerWidth }; });
    if (tab === 'analysis') assert.equal(r, null, `${T}: the lock pill (a Model-page gizmo note) is not drawn over the Analysis page`);
    else {
      assert.ok(r && /Locked: unlock to move/.test(r.text), `${T} ${tab}: the pill is showing for the locked row: ${JSON.stringify(r)}`);
      assert.ok(r.bottom <= r.H * 0.25 + 0.5 || r.top >= r.H * 0.75 - 0.5, `${T} ${tab}: the pill (${Math.round(r.top)}..${Math.round(r.bottom)} of ${r.H}) lies outside the 25..75 % band`);
      assert.ok(r.left >= 0 && r.right <= r.W, `${T} ${tab}: the pill is on screen`);
      const hit = await page.evaluate(() => { const b = document.querySelector('#gzhint button').getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!e && !!e.closest('#gzhint'); });
      assert.ok(hit, `${T} ${tab}: a tap on Unlock lands on it`);
    }
    const g = await grid(page), sbTop = await page.evaluate(() => { const e = document.querySelector('#selbar'); return e && !e.hidden ? e.getBoundingClientRect().top / innerHeight : 1; }); // the selection bar is persistent, not a transient pill: on a phone it may start a hair above 75 % (it wraps to two rows), never above 65 %
    if (touch && g.selbar) assert.ok(sbTop >= 0.65, `${T} ${tab}: the selection bar starts at ${Math.round(sbTop * 100)} %`);
    for (const k of Object.keys(g)) assert.ok(DOCKED.has(k) || (touch && k === 'selbar'), `${T} ${tab}: the central 5x5 grid hits only the canvas and docked panels, not ${k}`);
    assert.ok(!('gzhint' in g), `${T} ${tab}: the pill is not in the central grid`);
  }
  if (shots) await page.screenshot({ path: path.join(shots, `final-${T}-gzhint.png`) });
  await ctx.close();
}

// ───── (3) phone Analysis result: the close x and the heading/timing do not overlap
for (const [w, h] of [[390, 844], [360, 740]]) {
  const T = `${w}x${h}`, { ctx, page } = await visit(w, h, true);
  await design(page);
  await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true }));
  await page.waitForSelector('#p-analyze #an-validity', { timeout: 120000 }); await page.waitForTimeout(600);
  const measure = () => page.evaluate(() => {
    const lap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const x = document.querySelector('#left .sheet-close'), pane = document.querySelector('#p-analyze'), xr = x.getBoundingClientRect(), pr = pane.getBoundingClientRect(), bad = [];
    const tag = [...pane.querySelectorAll('.sub .tag')].find((t) => /\bS\b/i.test(t.textContent)), tr = tag && tag.getBoundingClientRect();
    for (const e of pane.querySelectorAll('.sub, .sub *, .row, .rflag')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; const vis = r.bottom > pr.top && r.top < pr.bottom; if (vis && lap(r, xr) && r.bottom > pr.top + 0.5 && r.top >= pr.top - 0.5) bad.push(e.className + ':' + e.textContent.slice(0, 20)); }
    return { xr: [xr.left, xr.top, xr.right, xr.bottom].map(Math.round), paneTop: Math.round(pr.top), paneScrolls: pane.scrollHeight > pane.clientHeight, tagText: tag && tag.textContent, tagTop: tr && Math.round(tr.top), tagLap: !!(tr && lap(tr, xr) && tr.top >= pr.top), bad, clippedUnderX: pr.top < xr.bottom - 0.5 };
  });
  const m0 = await measure();
  assert.ok(m0.tagText, T + ': the timing tag is there: ' + JSON.stringify(m0));
  assert.equal(m0.tagLap, false, `${T}: the timing "${m0.tagText}" is not under the close x: ${JSON.stringify(m0)}`);
  assert.equal(m0.clippedUnderX, false, `${T}: the scrolling area starts below the close x: ${JSON.stringify(m0)}`);
  assert.deepEqual(m0.bad, [], T + ': nothing in the pane sits under the x');
  // scrolled so the RESULT row passes the top
  await page.evaluate(() => { const p = document.querySelector('#p-analyze'), s = p.querySelector('#an-validity'); p.scrollTop = Math.max(0, s.getBoundingClientRect().top - p.getBoundingClientRect().top - 4); });
  await page.waitForTimeout(300);
  const m1 = await measure();
  assert.equal(m1.tagLap, false, `${T}: scrolled: the timing is not under the close x: ${JSON.stringify(m1)}`); assert.deepEqual(m1.bad, [], T + ': scrolled: nothing sits under the x');
  if (shots) await page.screenshot({ path: path.join(shots, `final-${T}-result.png`) });
  await ctx.close();
}
assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
await browser.close(); srv.close();
console.log('ok test_ui_final: stale reply dropped and actions whole (390, 360); lock pill outside the central region on every tab; Analysis close x clear of the result heading');
