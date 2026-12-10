// The heat usage profile in the Analyze pane (Playwright, desktop 1280x860 and phone 390x844 touch, no AI model, nothing downloaded):
// the Use control under Heat sources (presets, custom numbers with units, an own use per heat source), Heat and Heat 3D with each preset say the profile in
// words with the peak, the average and the left-running figure, the checks judge the peak (peak <= left running), an assumed preset is labelled ASSUMED, the
// report lists the profile, and the legend still keeps out of the central region and the pane keeps its phone-sheet rules (44 px targets, no sideways scroll).
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_heat_use.mjs   (HEAT_USE_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_heat_use: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.HEAT_USE_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });

const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip', '.png': 'image/png', '.json': 'application/json' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
let browser;
const launch = async () => { browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); };
const errors = [], nets = [];

async function open(w, h, touch) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch, acceptDownloads: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} });
  const page = await ctx.newPage();
  page.on('crash', () => console.log('PAGE CRASHED')); page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  // a fresh PCB enclosure template (the board power is the labelled 1 W assumption until a person sets it)
  await page.evaluate(() => document.querySelector('#tmpl').click()); await page.evaluate(() => document.querySelector('#tmplm [data-tmpl="pcb-enclosure"]').click()); // clicked in the page: on a phone the button sits in a sheet
  await page.waitForSelector('dialog.confirm[open]', { timeout: 5000 }).then(() => page.click('dialog.confirm [data-act=confirm]')).catch(() => {});
  await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && A.S.result.bodies.some((b) => b.name === 'Cap') && Object.values(A.S.result.status || {}).every((s) => s.ok !== false); }, null, { timeout: 300000 });
  await page.waitForFunction(() => !window.__af.S.busy, null, { timeout: 300000 });
  return { ctx, page };
}
const rowsOf = (page) => page.evaluate(() => Object.fromEntries(window.__af.analyze.state.result.summary.map((s) => [s.metric, s.value])));
const useOf = (page) => page.evaluate(() => window.__af.S.project.analysis.conditions.use ?? null);
async function run(page, kind) {
  const item = kind === 'thermal3d' ? 'thermal-3d' : 'thermal-estimate', old = await page.evaluate(() => (window.__af.analyze.state.result || {}).inputsHash || '');
  await page.evaluate((k) => window.__af.openAnalysis(k, { run: true }), kind);
  await page.waitForFunction(([i, o]) => { const s = window.__af.analyze.state; return !s.running && s.result && String(s.result.id).includes(i) && s.result.inputsHash !== o; }, [item, old], { timeout: 20000 }).catch(() => {}); // an unchanged input is the cached result
  await page.waitForFunction(() => !window.__af.analyze.state.running && (!!document.querySelector('#an-result #an-verdict') || !!document.querySelector('#an-error')), null, { timeout: 600000, polling: 250 });
  assert.equal(await page.locator('#an-error').count(), 0, `${kind}: no error (${await page.locator('#an-error').textContent().catch(() => '')})`);
}
const verdict = (page) => page.locator('#an-verdict-text').textContent();
const outsideCentre = (b, desktop) => { const out = b.r <= b.W * 0.25 + 0.5 || b.x >= b.W * 0.75 - 0.5 || b.b <= b.H * 0.25 + 0.5 || b.y >= b.H * 0.75 - 0.5; return out && (!desktop || b.x >= b.W * 0.76 - 1.5 || b.y >= b.H * 0.76 - 1.5); };
const legendBox = (page) => page.evaluate(() => { const e = document.querySelector('#legend'); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom, W: innerWidth, H: innerHeight, text: e.textContent }; });
/** Every visible control of the Use block is at least 44 px on a touch screen, and the pane does not scroll sideways. */
async function useBlockFits(page, label, touch) {
  const r = await page.evaluate(() => {
    const blk = document.querySelector('#use-ctl'); if (!blk) return null; const small = [];
    for (const e of blk.querySelectorAll('select,input,button')) { const b = e.getBoundingClientRect(); if (b.width && b.height && (b.height < 43.5 || b.width < 43.5)) small.push({ id: e.getAttribute('aria-label') || e.textContent, w: Math.round(b.width), h: Math.round(b.height) }); }
    const own = [...document.querySelectorAll('[data-own-use] button, [data-own-use] select, [data-own-use] input')].filter((e) => e.getBoundingClientRect().width).map((e) => { const b = e.getBoundingClientRect(); return b.height < 43.5 || b.width < 43.5 ? { id: e.getAttribute('aria-label') || e.textContent, w: Math.round(b.width), h: Math.round(b.height) } : null; }).filter(Boolean);
    const left = document.querySelector('#left'), words = [...blk.querySelectorAll('.rv,.tag,.lb')].map((e) => e.textContent.trim().split(/\s+/).filter(Boolean).length);
    return { small: [...small, ...own], sideways: left ? left.scrollWidth > left.clientWidth + 1 : false, maxWords: Math.max(0, ...words) };
  });
  assert.ok(r, `${label}: the Use control is shown`);
  if (touch) assert.deepEqual(r.small, [], `${label}: 44 px targets in the Use block`);
  assert.equal(r.sideways, false, `${label}: no sideways scroll`); assert.ok(r.maxWords <= 12, `${label}: no visible line over 12 words (${r.maxWords})`);
}

async function viewport(w, hgt, touch) {
  const T = `${w}x${hgt}`, { ctx, page } = await open(w, hgt, touch);
  await page.evaluate(() => window.__af.openAnalysis('thermal', {})); await page.waitForSelector('#use-ctl', { timeout: 20000 });
  const sel = '#use-ctl [data-use="all"] select[aria-label="Use"]';

  // 1 the default: always on, said to be the default, nothing assumed
  assert.equal(await useOf(page), null); assert.equal(await page.locator(sel).inputValue(), 'always');
  assert.match(await page.locator('#use-note').textContent(), /always on\s*default/i);
  assert.equal(await page.locator('#use-ctl .tag.assumed').count(), 0, 'continuous by default is not an assumption');
  await useBlockFits(page, `${T} default`, touch);

  // 2 continuous: the same numbers as before, no profile words, no profile rows
  await run(page, 'thermal');
  const cont = await rowsOf(page); assert.ok(!('continuous_max_component_temp' in cont) && !('average_heat' in cont), `${T}: continuous has no profile rows`);
  assert.ok(!/Assuming .* on, /.test(await verdict(page)));
  const contHot = cont.max_component_temp, contOut = cont.max_outer_surface_temp;

  // 3 each preset sets the op, Heat says the profile in words and judges the peak
  const PRESETS = { onoff: [{ mode: 'cycle', on_s: 600, off_s: 1200 }, /10 min on, 20 min off, repeating/], nowthen: [{ mode: 'cycle', on_s: 30, off_s: 1770 }, /30 s every 30 min/], burst: [{ mode: 'once', on_s: 600 }, /a single 10 min run/] };
  for (const [id, [use, words]] of Object.entries(PRESETS)) {
    await page.selectOption(sel, id);
    assert.deepEqual(await useOf(page), use, `${T} ${id}: the op wrote the preset`);
    assert.equal(await page.locator('#use-ctl .tag.assumed').count(), 0, `${T} ${id}: a preset the person chose is not ASSUMED`);
    await run(page, 'thermal');
    const v = await verdict(page), rows = await rowsOf(page);
    assert.match(v, new RegExp(`^Assuming ${words.source}: `), `${T} ${id}: the sentence opens with the profile in words: ${v}`);
    assert.match(v, /peaks at about \d+ °C/); assert.match(v, /Left running it would reach \d+ °C/); assert.match(v, /average|average during the run/);
    assert.equal(rows.continuous_max_component_temp, contHot, `${T} ${id}: the left-running figure is the continuous result`);
    assert.equal(rows.continuous_max_outer_surface_temp, contOut);
    assert.ok(rows.max_component_temp <= contHot + 1e-9 && rows.max_outer_surface_temp <= contOut + 1e-9, `${T} ${id}: peak <= left running`);
    assert.ok(rows.avg_max_component_temp <= rows.max_component_temp + 1e-9, `${T} ${id}: average <= peak`);
    // the check rows judge the PEAK: the verdict row shows the peak value
    const shown = await page.evaluate(() => document.querySelector('#an-result [data-verdict="max-component-temp"] b')?.textContent || '');
    assert.ok(shown.startsWith(String(+rows.max_component_temp.toFixed(1)).replace(/\.0$/, '')), `${T} ${id}: the check shows the peak ${rows.max_component_temp} (${shown})`);
    if (id === 'burst') assert.ok(rows.use_cool_time > 0 && /within 2 K of the room again after/.test(v), `${T}: a burst says when it has cooled`);
    else assert.ok('use_settle_time' in rows || id === 'nowthen');
    const label = await page.locator('#an-numbers [data-metric="max_component_temp"] span').textContent(); assert.match(label, /peak/, `${T} ${id}: the row is labelled peak`);
    await useBlockFits(page, `${T} ${id}`, touch);
  }

  // 4 back to always on clears it (the op removes the key)
  await page.selectOption(sel, 'always'); assert.equal(await useOf(page), null);
  assert.equal(await page.evaluate(() => 'use' in window.__af.S.project.analysis.conditions), false, 'always on removes the key, so a design that never sets a use is unchanged');

  // 5 custom numbers with units: 2 min on, 3 min off; then the unit of the off time in hours
  await page.selectOption(sel, 'onoff');
  await page.fill('#use-ctl [aria-label="Time on"]', '2'); await page.selectOption('#use-ctl [aria-label="Time on unit"]', 'min');
  await page.fill('#use-ctl [aria-label="Time off"]', '3'); await page.selectOption('#use-ctl [aria-label="Time off unit"]', 'min');
  assert.deepEqual(await useOf(page), { mode: 'cycle', on_s: 120, off_s: 180 }, `${T}: custom minutes`);
  await page.fill('#use-ctl [aria-label="Time off"]', '1.5'); await page.selectOption('#use-ctl [aria-label="Time off unit"]', 'h');
  assert.deepEqual(await useOf(page), { mode: 'cycle', on_s: 120, off_s: 5400 }, `${T}: custom hours`);
  assert.equal(await page.locator('#use-ctl [aria-label="Time off unit"]').inputValue(), 'h'); assert.equal(await page.locator('#use-ctl [aria-label="Time off"]').inputValue(), '1.5');
  await page.fill('#use-ctl [aria-label="Time on"]', '45'); await page.selectOption('#use-ctl [aria-label="Time on unit"]', 's');
  assert.deepEqual(await useOf(page), { mode: 'cycle', on_s: 45, off_s: 5400 }, `${T}: custom seconds`);
  assert.match(await page.locator('#use-ctl select[aria-label="Use"] option:checked').textContent(), /^Custom/);
  await page.selectOption('#use-ctl [aria-label="Kind of use"]', 'once'); assert.deepEqual(await useOf(page), { mode: 'once', on_s: 45 }, `${T}: one burst keeps the on time`);
  await useBlockFits(page, `${T} custom`, touch);
  await page.fill('#use-ctl [aria-label="Run length"]', '0'); // a bad number is refused with a message, nothing changes
  assert.deepEqual(await useOf(page), { mode: 'once', on_s: 45 }, `${T}: zero seconds is refused`);

  // 6 an own use for one heat source: the radio bursts, the CPU runs steadily; the board starter has a heat source
  await page.selectOption(sel, 'onoff');
  const hid = await page.evaluate(() => window.__af.S.project.analysis.conditions.heat[0].id);
  await page.click(`[data-own-use="${hid}"] button.chip`);
  assert.deepEqual(await page.evaluate((id) => window.__af.S.project.analysis.conditions.heat.find((x) => x.id === id).use, hid), { mode: 'cycle', on_s: 600, off_s: 1200 }, `${T}: the own use starts from the global one`);
  await page.selectOption(`[data-use="${hid}"] select[aria-label="Own use"]`, 'always');
  assert.deepEqual(await page.evaluate((id) => window.__af.S.project.analysis.conditions.heat.find((x) => x.id === id).use, hid), { mode: 'continuous' }, `${T}: an own always on overrides the global cycle`);
  await run(page, 'thermal'); { const rows = await rowsOf(page); assert.equal(rows.max_component_temp, contHot, `${T}: the only heat source runs continuously, so the peak is the left-running figure`); }
  await page.selectOption(`[data-use="${hid}"] select[aria-label="Own use"]`, 'burst');
  await useBlockFits(page, `${T} own use`, touch);
  await page.click(`[data-own-use="${hid}"] button.chip`); assert.equal(await page.evaluate((id) => 'use' in window.__af.S.project.analysis.conditions.heat.find((x) => x.id === id), hid), false, `${T}: the toggle returns to the global use`);

  // 7 undo of a use change is one step back
  const before = await useOf(page); await page.selectOption(sel, 'nowthen'); await page.evaluate(() => document.querySelector('#undo').click());
  assert.deepEqual(await useOf(page), before, `${T}: undo restores the previous use`);

  // 8 an assumed preset (a vague phrase in the no-key prompt) is labelled ASSUMED, in the control, the result and the sentence
  await page.selectOption(sel, 'always');
  await page.evaluate(() => { const c = window.__af.S; void c; });
  if (!touch) { await page.fill('#ask', 'how hot does it get if it is used once in a while?'); await page.keyboard.press('Enter'); }
  else await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'set_use', use: { mode: 'cycle', on_s: 30, off_s: 1770, assumed: true } }], { actor: 'user' }).project); }); // the prompt is a sheet on a phone; its reading is tested headless
  await page.waitForFunction(() => window.__af.S.project.analysis.conditions.use && window.__af.S.project.analysis.conditions.use.assumed === true, null, { timeout: 30000 });
  await page.evaluate(() => window.__af.openAnalysis('thermal', {})); await page.waitForSelector('#use-ctl');
  assert.equal(await page.locator('#use-ctl .tag.assumed').count() >= 1, true, `${T}: the control says ASSUMED`);
  await run(page, 'thermal');
  assert.match(await verdict(page), /The use is ASSUMED, a preset you did not choose/, `${T}: the sentence says so`);
  assert.ok(await page.locator('#an-numbers [data-assumed]').filter({ hasText: /use: 30 s every 30 min/ }).count() >= 1, `${T}: an ASSUMED line lists the use`);
  await page.selectOption(sel, 'nowthen'); assert.equal((await useOf(page)).assumed, undefined, `${T}: a person's pick is not assumed`);

  // 9 Heat 3D: the same words, the field's legend note says what it is, the part table is over time, the legend stays out of the centre
  await page.selectOption(sel, 'onoff');
  await run(page, 'thermal3d');
  const v3 = await verdict(page), r3 = await rowsOf(page);
  assert.match(v3, /^Assuming 10 min on, 20 min off, repeating: /); assert.match(v3, /Left running it would reach/);
  assert.ok(r3.max_temp <= r3.continuous_max_temp && r3.avg_max_temp <= r3.max_temp, `${T}: Heat 3D peak <= left running, average <= peak ${JSON.stringify(Object.keys(r3))}`);
  const lg = await legendBox(page); assert.ok(lg, `${T}: the legend is shown`); assert.match(lg.text, /average power/, `${T}: the legend says the field is at the average power`);
  assert.ok(outsideCentre(lg, w >= 900), `${T}: the legend stays out of the central region ${JSON.stringify(lg)}`);
  { // Q6: what the field is and the peak are SEEN, not only in the DOM: on the phone as one short line under the title, inside the legend's visible box, without opening anything
    const seen = await page.evaluate(() => { const lgd = document.querySelector('#legend'), L = lgd.getBoundingClientRect(), vis = (e) => { const b = e.getBoundingClientRect(), cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && b.height > 0 && b.top >= L.top - 0.5 && b.bottom <= L.bottom + 0.5 && b.top >= 0 && b.bottom <= innerHeight; };
      return [...lgd.querySelectorAll('.lgbrief, .lg>.tag')].filter(vis).map((e) => e.innerText).join(' | '); });
    if (w < 900) assert.match(seen, new RegExp(`Average power field · peak ~${Math.round(r3.max_temp)} °C \\(estimate\\)`, 'i'), `${T}: the phone legend shows the average-power line with the peak: "${seen}"`);
    else assert.match(seen, new RegExp(`Steady state at the average power.*Peak during use about ${Math.round(r3.max_temp)} °C \\(estimate\\)`, 'i'), `${T}: the desktop legend shows the note: "${seen}"`);
  }
  assert.match(await page.locator('[data-part-temps] th').allTextContents().then((a) => a.join(' ')), /Avg °C/, `${T}: the part table is over time`);
  assert.equal(await page.evaluate(() => { const l = document.querySelector('#left'); return l ? l.scrollWidth <= l.clientWidth + 1 : true; }), true, `${T}: no sideways scroll in the pane`);

  // 10 the report lists the profile with the peak, average and left-running figures
  await page.evaluate(() => document.querySelector('#exp').click()); const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.evaluate(() => [...document.querySelectorAll('#expm button')].find((b) => /Report \(\.html\)/.test(b.textContent)).click())]);
  const html = fs.readFileSync(await dl.path(), 'utf8');
  assert.match(html, /Use: 10 min on, 20 min off, repeating/); assert.match(html, /while on/); assert.match(html, /Hottest point, left running/); assert.match(html, /Hottest point, average/); assert.match(html, /peaks at about/);
  await ctx.close();
}
// a browser the machine killed under load (other jobs share it) is retried; an assertion failure is not
for (const vp of [[1280, 860, 0], [390, 844, 1]]) for (let a = 1; ; a++) { try { await launch(); await viewport(...vp); await browser.close(); break; } catch (e) { if (a < 3 && /has been closed|crashed/.test(String(e.message))) { console.log(`retry ${vp[0]}x${vp[1]}: ${e.message.split('\n')[0]}`); continue; } throw e; } }
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | ')); assert.deepEqual(nets, [], 'nothing left the origin: ' + nets.join(' '));
srv.close();
console.log('test_ui_heat_use: ok');
