// A super compact enclosure by prompt (Playwright), no model: "super compact enclosure" on the Pi Zero starter gives an enclosure within 5 % of the
// smallest this board allows, the exact B-rep check passes, the reply shows the envelope against that floor and what limits it (behind an `i`),
// "even smaller" at the floor says so instead of designing again, "less compact" steps back, "as small as possible" (a wording that used to find
// nothing to do) works, and a tapered body asked with compact says the snout adds length. Desktop and a 390 px phone.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_compact.mjs   (COMPACT_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_compact: Playwright is not available.'); process.exit(0); }
if (!process.env.COMPACT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve(process.env.COMPACT_DIST || 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];

const state = (page) => page.evaluate(async () => {
  const A = window.__af, P = A.S.project, f = P.features.find((x) => x.type === 'enclosure');
  const bodies = (A.S.result?.bodies || []).filter((b) => b.name === 'Shell' || b.name === 'Cap');
  const mn = [0, 1, 2].map((i) => Math.min(...bodies.map((b) => b.bbox.min[i]))), mx = [0, 1, 2].map((i) => Math.max(...bodies.map((b) => b.bbox.max[i])));
  const chk = A.S.result && typeof A.S.result.check === 'function' ? await A.S.result.check({}) : null;
  return { level: f && f.spec && f.spec.compact ? f.spec.compact.level : null, floor: f && f.spec && f.spec.compact ? f.spec.compact.floor_cm3 : null, env: mx.map((v, i) => v - mn[i]), passed: chk && chk.passed, ctrl: chk && (chk.checks || []).filter((c) => !c.pass).map((c) => c.label), style: f && f.style, wall: f && +f.wall, clearance: f && +f.clearance, reply: document.querySelector('#reply')?.textContent || '', words: document.querySelector('#reply .txt:not(.note)')?.textContent || '', notes: [...document.querySelectorAll('#reply [data-note=compact]')].map((n) => n.innerText), undo: A.S.undo.length };
});
const cm3 = (e) => e[0] * e[1] * e[2] / 1000;
async function ask(page, text, want) {
  await page.fill('#ask', text); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true })));
  await page.click('#send');
  await page.waitForFunction(want, null, { timeout: 90000 });
}

async function visit(vp, touch) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  const T = `${vp.width}x${vp.height}`;
  // 1. "super compact enclosure"
  await ask(page, 'super compact enclosure', () => document.querySelector('#reply [data-note=compact]') && window.__af.S.result?.bodies?.length >= 2);
  let s = await state(page);
  assert.equal(s.level, 2, T + ': level 2'); assert.equal(s.passed, true, T + ': the exact check passes ' + JSON.stringify(s.ctrl));
  assert.ok(cm3(s.env) <= s.floor * 1.05, `${T}: envelope ${s.env.map((v) => v.toFixed(1))} = ${cm3(s.env).toFixed(1)} cm3 vs the floor ${s.floor}`);
  assert.ok(cm3(s.env) < 30, T + ': the old compact preset was 40 cm3, this is ' + cm3(s.env).toFixed(1));
  assert.equal(s.clearance, 0.2, T + ': the 0.2 mm clearance is not raised'); assert.equal(s.wall, 1.2);
  assert.match(s.words, /^Wrapped \d+ parts?\.( .+ sticks? out\.)? Every port is reachable\.$/, T + ': the card says what was made in short sentences'); assert.match(s.reply, /Wrapped \d+ parts?(, .+ (sticks? out|reachable through (an opening|openings)(, \d+\.\d mm below the surface \([^)]+\))?))?; \d+(\.\d+)? x \d+(\.\d+)? x \d+(\.\d+)? mm; say .+ to change\./, T + ': and its details hold the whole of it: what was wrapped, what sticks out or is reached through an opening (with its depth when it sits below the surface, r19 Q9), the measured size (it used to say "Designed a fitted enclosure: ... ports open")'); assert.doesNotMatch(s.reply, /Designing a fitted|clearance raised/);
  assert.equal(await page.evaluate(() => /…$/.test(document.querySelector('#reply .txt').textContent)), false, T + ': the first line is not cut mid-phrase');
  assert.match(s.notes[0], /^Envelope \d+(\.\d+)? x \d+(\.\d+)? x \d+(\.\d+)? mm \(\d+\.\d cm3\)\. Smallest under Forge's rules: about \d+\.\d cm3/); assert.match(s.notes[0], /this is that size|% above it/);
  // what limits it is behind an `i`, not on the surface
  const tipHidden = await page.evaluate(() => { const t = document.querySelector('#reply [data-note=compact] .tip'); return t ? t.hidden : null; }); assert.equal(tipHidden, true, T + ': the limits are behind an i tip');
  if (!(await page.isVisible('#reply [data-note=compact]'))) await page.click('#reply .rc-det'); // the note sits behind the card's details
  await page.click('#reply [data-note=compact] button.i'); assert.match(await page.innerText('#reply [data-note=compact] .tip'), /Length: parts .*Walls are 1\.2 mm/);
  assert.ok(await page.isVisible('#reply .nextstrip'), T + ': Undo and the next steps are still there'); assert.ok(await page.isVisible('#reply button.lnk'));
  // no horizontal scroll, the reply stays in the view
  const sc = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, c: document.documentElement.clientWidth, r: document.querySelector('#reply').getBoundingClientRect().right })); assert.ok(sc.w <= sc.c + 1 && sc.r <= sc.c + 1, T + ': no horizontal scroll ' + JSON.stringify(sc));
  // 2. "even smaller" at the floor: no new design, the numbers
  const undo0 = s.undo;
  await ask(page, 'even smaller', () => /Already at the smallest under Forge's rules/.test(document.querySelector('#reply')?.textContent || ''));
  s = await state(page); assert.equal(s.undo, undo0, T + ': nothing was designed'); assert.equal(s.level, 2); assert.match(s.reply, /Already at the smallest under Forge's rules: \d+\.\d cm3, [\d.]+ x [\d.]+ x [\d.]+ mm\./);
  assert.match(s.reply, /GPIO header/); assert.match(s.reply, /about \d+\.\d cm3 smaller/, T + ': the saving is a number'); assert.match(s.reply, /"0 mm clearance"/);
  // 2b. the stale-headline fix: "even smaller with 0.1 mm clearance" designs again and the headline says so
  await ask(page, 'even smaller with 0.1 mm clearance', () => window.__af.S.project.features.find((x) => x.type === 'enclosure')?.clearance === '0.1' && document.querySelector('#reply [data-note=compact]'));
  s = await state(page); assert.equal(s.clearance, 0.1); assert.equal(s.passed, true, T + ': ' + JSON.stringify(s.ctrl)); assert.doesNotMatch(await page.innerText('#reply .txt'), /Already at the smallest/, T + ': the headline follows what happened');
  // 2c. "Without the header": one tap, undoable, the case gets smaller by a measured number
  const before = cm3(s.env), undoN = s.undo;
  assert.ok(await page.isVisible('#reply .nextstrip [data-act=no-header]'), T + ': the chip sits on the next-step row');
  assert.match(await page.textContent('#reply'), /GPIO header[\s\S]*assumed/); await page.click('#reply [data-act=no-header]');
  await page.waitForFunction((u) => window.__af.S.undo.length === u + 1 && window.__af.S.result?.bodies?.length >= 2 && /smaller than before/.test(document.querySelector('#reply')?.textContent || ''), undoN, { timeout: 90000 });
  s = await state(page); assert.equal(s.passed, true, T + ': ' + JSON.stringify(s.ctrl)); assert.equal(s.level, 2); assert.ok(cm3(s.env) < before - 8, `${T}: ${cm3(s.env).toFixed(1)} vs ${before.toFixed(1)} cm3`);
  assert.match(s.reply, /Wrapped \d+ parts?.*; [\d.]+ x [\d.]+ x [\d.]+ mm/); assert.match(s.reply, /cm3 smaller than before/); assert.equal(await page.isVisible('#reply [data-act=no-header]'), false, T + ': nothing assumed is left to drop');
  await page.click('#reply button.lnk'); await page.waitForFunction(() => { const A = window.__af, b = (A.S.result?.bodies || []).find((x) => x.name === 'Shell'); return !Object.values(A.S.project.assets).some((a) => a.parts.some((p) => p.deleted)) && b && b.bbox.max[1] - b.bbox.min[1] > 11; }, null, { timeout: 90000 });
  s = await state(page); assert.equal(s.undo, undoN, T + ': one Undo brings the header back'); assert.ok(cm3(s.env) > before - 1);
  // 2d. bare levers and negations through the box
  await ask(page, '0 mm clearance', () => window.__af.S.project.features.find((x) => x.type === 'enclosure')?.clearance === '0' && document.querySelector('#reply [data-note=compact]'));
  assert.doesNotMatch(await page.innerText('#reply .txt'), /found nothing/);
  await ask(page, 'without the lid', () => /I ignored "without the lid"/.test(document.querySelector('#reply')?.textContent || ''));
  // 3. one step back, then the same level by another wording that used to find nothing to do
  await ask(page, 'less compact', () => window.__af.S.project.features.find((x) => x.type === 'enclosure')?.spec?.compact?.level === 1 && document.querySelector('#reply [data-note=compact]'));
  s = await state(page); assert.equal(s.level, 1); assert.equal(s.passed, true, T + ': ' + JSON.stringify(s.ctrl)); assert.match(s.notes[0], /you are \d+% above it\. Say "even smaller"/);
  const compactCm3 = cm3(s.env);
  await ask(page, 'as small as possible', () => window.__af.S.project.features.find((x) => x.type === 'enclosure')?.spec?.compact?.level === 2 && document.querySelector('#reply [data-note=compact]'));
  s = await state(page); assert.equal(s.level, 2); assert.equal(s.passed, true); assert.ok(cm3(s.env) < compactCm3, T + ': tightest is smaller than compact');
  // 4. tapered + compact: works, says the snout adds length
  await ask(page, 'tapered compact enclosure', () => window.__af.S.project.features.find((x) => x.type === 'enclosure')?.style === 'bullet' && document.querySelector('#reply [data-note=compact]'));
  s = await state(page); assert.equal(s.passed, true, T + ': ' + JSON.stringify(s.ctrl)); assert.match(s.reply, /snout adds/);
  // 5. undo takes the design back in one step (the guard replaces, it does not stack)
  await page.click('#reply button.lnk'); s = await state(page); assert.equal(s.style, 'monolith', T + ': one Undo is one request');
  await ctx.close();
}
await visit({ width: 1280, height: 800 }, false);
await visit({ width: 390, height: 844 }, true);
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('PASS test_ui_compact');
await browser.close(); srv.close();
