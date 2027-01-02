// Browser test for the left panel card, the parts rows and the units popover (Playwright). It needs a browser:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_panel.mjs   (LAYERS_NO_BUILD=1 skips the build)
// Without Playwright it says so and skips (exit 0). The assembly is a synthetic STEP built here (never a real model).
// Checks, on desktop 1440, iPad 1024 and a 390 phone, with and without an assembly: the card has the same box on Layers, Params and Check
// (and the phone Inspector sheet matches it); every parts row has the same height and the same x for swatch, name, size, select and cluster
// whatever its name or "x N" chip; the header and the legend do not wrap into orphans; the units popover is opaque, holds all its
// children and stays inside the window, aligned to the status bar item on a pointer device. SHOTS=<dir> saves screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_panel: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticAssemblyStep } = await import('./tools/synth-assembly.mjs');
const step = Buffer.from(await syntheticAssemblyStep(R));
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const VP = [['desktop', 1440, 900, false], ['ipad', 1024, 768, true], ['phone', 390, 844, true]];
const settle = (page) => page.waitForTimeout(450);
const box = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

for (const [vn, w, h, touch] of VP) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: touch, isMobile: vn === 'phone' });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  if (vn === 'phone') { await page.click('#pt-design'); await page.waitForSelector('#left.show'); }
  const tab = async (pane) => { await page.evaluate((p) => { document.querySelector(`#left .ptabs [data-pane="${p}"]`).click(); }, pane); await settle(page); };
  const sizes = async (label) => {
    const got = {};
    for (const pane of ['layers', 'params', 'check']) { await tab(pane); got[pane] = await box(page, '#left'); got[pane].tabY = (await box(page, '#left .ptabs')).y; if (shots) await page.screenshot({ path: path.join(shots, `panel-${vn}-${label}-${pane}.png`) }); }
    const a = got.layers; a.gap = await page.evaluate((y) => document.querySelector('#bottom').getBoundingClientRect().top - y, a.y + a.h); // the card ends one --gap above the bottom stack (one column, test_ui_align)
    for (const pane of ['params', 'check']) {
      const b = got[pane];
      assert.ok(near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h), `${vn} ${label}: the card is the same box on layers and ${pane}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
      assert.ok(near(a.tabY, b.tabY), `${vn} ${label}: the tab strip does not move (${a.tabY} vs ${b.tabY})`);
    }
    return a;
  };
  const noAsm = await sizes('noasm');
  assert.ok(noAsm.w > 0 && noAsm.h > 0, `${vn}: the panel is open for the measurements`);
  if (vn !== 'phone') assert.ok(near(noAsm.w, vn === 'desktop' ? 340 : 372), `${vn}: one fixed width (${noAsm.w})`);
  await page.evaluate(() => { window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'pcb-assembly-with-a-rather-long-file-name-rev-C.step', mimeType: 'application/step', buffer: step });
  await page.waitForFunction(() => document.querySelectorAll('#p-layers .asmrow').length === 4, null, { timeout: 30000 });
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); const a = Object.values(P.assets).find((x) => x.kind === 'assembly'); a.parts[0].name = 'A_VERY_LONG_PART_NAME_THAT_MUST_BE_CUT_WITH_AN_ELLIPSIS_NOT_WRAPPED'; A.commit(P); });
  await settle(page);
  const asm = await sizes('asm');
  assert.ok(near(asm.w, noAsm.w) && (vn === 'phone' ? near(asm.h, noAsm.h) : near(asm.gap, noAsm.gap)), `${vn}: the card does not change size when an assembly is loaded (on a wide screen it ends one gap above the bottom stack, which can grow with a reply) (${JSON.stringify(noAsm)} vs ${JSON.stringify(asm)})`);
  if (vn !== 'phone') assert.ok(asm.y + asm.h <= h && asm.y >= 50, `${vn}: the card sits between the header and the bottom bar`);

  // parts rows: identical box and the same columns on every row
  await tab('layers');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#p-layers .asmrow')].map((r) => {
    const q = (s) => { const e = r.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x * 10) / 10, y: Math.round((b.y - r.getBoundingClientRect().y) * 10) / 10, r: Math.round(b.right * 10) / 10, h: b.height }; };
    const rb = r.getBoundingClientRect();
    return { h: rb.height, w: rb.width, x: rb.x, sw: q('.sw'), nm: q('.nm'), dims: q('.dims'), sel: q('select'), cl: q('.rcl'), many: !!r.querySelector('.many'), wide: r.scrollWidth > r.clientWidth + 1, nmText: r.querySelector('.nt').textContent, nmCut: (() => { const e = r.querySelector('.nt'); return e.scrollWidth > e.clientWidth; })() };
  }));
  assert.equal(rows.length, 4);
  const want = touch || vn === 'phone' ? 84 : 76;
  for (const r of rows) {
    assert.ok(near(r.h, want), `${vn}: parts row height ${r.h} is the constant ${want}`);
    assert.ok(!r.wide, `${vn}: no row overflows sideways`);
    for (const k of ['sw', 'nm', 'sel']) assert.ok(near(r[k].x, rows[0][k].x, 0.6), `${vn}: ${k} starts at the same x on every row`);
    assert.ok(near(r.cl.r, rows[0].cl.r, 0.6) && near(r.dims.r, rows[0].dims.r, 0.6), `${vn}: size and cluster end at the same right edge on every row`);
    assert.ok(near(r.sw.y, rows[0].sw.y, 1) && near(r.dims.y, rows[0].dims.y, 1) && near(r.sel.y, rows[0].sel.y, 1) && near(r.cl.y, rows[0].cl.y, 1), `${vn}: the two lines sit at the same heights on every row`);
    assert.ok(r.sel.y > r.nm.y + r.nm.h - 1 && r.cl.y > r.dims.y + r.dims.h - 1, `${vn}: line 2 (select, cluster) is below line 1 (name, size)`);
    assert.ok(r.cl.x > r.sel.r, `${vn}: the cluster is right of the select`);
  }
  assert.ok(rows.some((r) => r.many) && rows.some((r) => !r.many), `${vn}: the set has rows with and without the x N chip`);
  assert.ok(rows[0].nmCut, `${vn}: a very long name is cut with an ellipsis, not wrapped`);
  const txt = await page.evaluate(() => [...document.querySelectorAll('#p-layers .asmrow .dims')].map((e) => e.textContent));
  assert.ok(txt.every((t) => /^\d+(\.\d+)? x \d+(\.\d+)? x \d+(\.\d+)? mm$/.test(t)), `${vn}: sizes read 'W x H x D mm': ${txt.join(' | ')}`);
  const hd = await page.evaluate(() => { const e = document.querySelector('#p-layers .asmhd'), n = e.querySelector('.asmname'), c = e.querySelector('.asmcount'); const b = e.getBoundingClientRect(); return { h: b.height, nameH: n.getBoundingClientRect().height, same: Math.abs(n.getBoundingClientRect().y - c.getBoundingClientRect().y) < 8, title: n.title }; });
  assert.ok(hd.h < 30 && hd.same && /rev-C/.test(hd.title), `${vn}: the assembly header is one line (${JSON.stringify(hd)})`);
  assert.equal(await page.isVisible('#p-layers .asmctl'), false, `${vn}: the board tools are one folded row`); await page.click('#asm-board>summary'); await page.waitForSelector('#p-layers .asmctl', { state: 'visible' });
  const left = await page.evaluate(() => [...document.querySelectorAll('#p-layers .asmctl, #p-layers .asmctl>:first-child, #p-layers .asmlegend, #p-layers .asmfilter, #p-layers .asmhd')].map((e) => Math.round(e.getBoundingClientRect().x)));
  assert.ok(Math.max(...left) - Math.min(...left) <= 12, `${vn}: chips, legend, filter and header share a left edge (${left.join(',')})`);
  if (touch) assert.ok(await page.evaluate(() => [...document.querySelectorAll('#p-layers .asmrow select, #p-layers .asmrow .pbtn')].every((e) => e.getBoundingClientRect().height >= 43.5)), `${vn}: 44 px targets on touch`);
  if (shots) await page.screenshot({ path: path.join(shots, `panel-${vn}-rows.png`) });

  // phone: the Inspector sheet has the same box as the panel sheet
  if (vn === 'phone') {
    await page.evaluate(() => window.__af && document.querySelector('#left .ptabs [data-sec=insp], #inspsec [data-sec=insp]')?.click()); await settle(page);
    const insp = await box(page, '#inspsec');
    assert.ok(near(insp.h, asm.h) && near(insp.w, asm.w) && near(insp.y, asm.y), `phone: the Inspector sheet matches the panel sheet (${JSON.stringify(insp)} vs ${JSON.stringify(asm)})`);
    await page.evaluate(() => document.querySelector('#inspsec [data-pane="layers"]').click()); await settle(page);
    await page.evaluate(() => document.querySelector('#sb-more').click()); await settle(page);
  }

  // the units popover
  await page.evaluate(() => document.querySelector('#sb-units').click()); await settle(page);
  const up = await page.evaluate(() => {
    const p = document.querySelector('#unitpop'), b = p.getBoundingClientRect(), m = getComputedStyle(p).backgroundColor.match(/[\d.]+/g).map(Number);
    const out = [...p.querySelectorAll('*')].filter((k) => { const r = k.getBoundingClientRect(); return r.width && (r.right > b.right + 0.5 || r.left < b.left - 0.5 || r.bottom > b.bottom + 0.5 || r.top < b.top - 0.5); }).map((k) => k.tagName + '.' + k.className);
    const segs = [...p.querySelectorAll('.seg')].map((s) => [...s.children].map((c) => Math.round(c.getBoundingClientRect().width)));
    const a = document.querySelector('#sb-units').getBoundingClientRect();
    return { hidden: p.hidden, x: b.x, y: b.y, r: b.right, bt: b.bottom, w: b.width, alpha: m.length > 3 ? m[3] : 1, out, segs, ar: a.right, lbl: [...p.querySelectorAll('.ul')].map((e) => Math.round(e.getBoundingClientRect().x)), lnk: p.querySelector('.lnk').getBoundingClientRect().right, innerW: innerWidth, innerH: innerHeight };
  });
  assert.ok(!up.hidden, `${vn}: the units popover opens`);
  assert.ok(up.alpha >= 0.95, `${vn}: the popover background is opaque (alpha ${up.alpha})`);
  assert.deepEqual(up.out, [], `${vn}: every child sits inside the popover`);
  assert.ok(up.w >= 279.5, `${vn}: at least 280 px wide (${up.w})`);
  assert.ok(up.x >= 0 && up.r <= up.innerW && up.y >= 0 && up.bt <= up.innerH, `${vn}: inside the window`);
  assert.ok(up.segs.every((s) => Math.max(...s) - Math.min(...s) <= 1), `${vn}: equal segments (${JSON.stringify(up.segs)})`);
  assert.ok(new Set(up.lbl).size === 1, `${vn}: one label column (${up.lbl})`);
  assert.ok(near(up.lnk, up.r - 12, 2), `${vn}: Reset is aligned to the right edge`);
  if (vn !== 'phone') assert.ok(near(up.r, up.ar, 3) || up.r <= up.ar + 3, `${vn}: aligned to the status bar item's right edge (${up.r} vs ${up.ar})`);
  if (shots) await page.screenshot({ path: path.join(shots, `panel-${vn}-unitpop.png`) });
  await ctx.close();
}
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join('; '));
console.log('ok test_ui_panel: fixed card, identical rows, opaque units popover');
