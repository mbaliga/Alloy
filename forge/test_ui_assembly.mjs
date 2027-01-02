// Browser smoke test for Import > PCB assembly (Playwright), part of `npm test`. It needs a browser:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_assembly.mjs
// Without Playwright it says so and skips (exit 0). The STEP is a synthetic assembly built here with replicad (never a real model).
// Desktop: import, the assembly is drawn (pixels change where it sits when it is shown vs hidden), one fill + one line draw call,
// the header does not collide, selects have an accessible name and a "No role" placeholder, hovering a row lights that solid,
// clicking a solid selects and scrolls to its row, tags tint the solid, "×N" tags all like this, the filter, "untagged only",
// orientation turns the preview live and is saved, the preview comes back from the saved STEP bytes after a reload, and
// "re-import to preview" shows when the bytes were dropped. Phone (390 px): rows fit with no sideways scroll, 40 px targets.
// SHOTS=<dir> saves desktop and phone screenshots. No page errors, no requests beyond the app's own origin.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_assembly: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });

const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticAssemblyStep } = await import('./tools/synth-assembly.mjs');
const step = Buffer.from(await syntheticAssemblyStep(R));
const FILE = 'pcb-assembly-with-a-rather-long-file-name-rev-C.step';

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
const errors = [], nets = [];
const open = async (ctx) => {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 }); return page;
};
const importAsm = async (page) => {
  await page.evaluate(() => { window.__af.S.asmPending = true; });
  await page.setInputFiles('#file', { name: FILE, mimeType: 'application/step', buffer: step });
  await page.waitForFunction(() => document.querySelectorAll('#p-layers .asmrow').length === 4 && window.__af.view.asmInfo().length === 1, null, { timeout: 30000 });
  // Import now guesses the orientation and the tags (see test_ui_demo); these tests start from the raw file: untagged, as exported
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); for (const a of Object.values(P.assets)) { delete a.orient; a.parts.forEach((p) => { p.tag = ''; }); } A.commit(P); });
  await page.waitForFunction(() => [...document.querySelectorAll('#p-layers .asmrow select')].every((s) => s.options[s.selectedIndex].text === 'No role'), null, { timeout: 10000 });
};
const info = (page) => page.evaluate(() => window.__af.view.asmInfo()[0]);
const asmId = (page) => page.evaluate(() => Object.keys(window.__af.S.project.assets).find((k) => window.__af.S.project.assets[k].kind === 'assembly'));
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
// pixels of the rendered canvas around a screen point (rendered on demand, so preserveDrawingBuffer is not needed)
const pixels = (page, cx, cy, half = 40) => page.evaluate(async ([cx, cy, half]) => {
  const url = window.__af.view.snapshot(), img = new Image(); img.src = url; await img.decode();
  const cv = document.querySelector('#vp canvas'), r = cv.getBoundingClientRect(), sx = img.width / r.width, sy = img.height / r.height;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const x0 = Math.max(0, Math.round((cx - r.left - half) * sx)), y0 = Math.max(0, Math.round((cy - r.top - half) * sy));
  return Array.from(g.getImageData(x0, y0, Math.round(2 * half * sx), Math.round(2 * half * sy)).data);
}, [cx, cy, half]);
const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++; return n / (a.length / 4); };
// vertex colours are stored in three.js's linear working space so they render as the sRGB hex of the token
const lin = (v) => { v /= 255; return Math.round((v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * 255); };
const hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));
const same = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1);

// ───── desktop
const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
let page = await open(desk);
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); }); // an empty design: only the assembly in view
await importAsm(page);
const id = await asmId(page);
let I = await info(page);
assert.equal(I.parts, 4); assert.equal(I.drawCalls, 2, 'one fill and one line set for the whole assembly'); assert.equal(I.visible, true);
assert.ok(I.lineVerts > 0, 'edges drawn');
assert.equal((await page.evaluate(() => window.__af.S.result.bodies.length)), 0, 'the assembly is not a body: no booleans, checks, analysis or export');
assert.equal((await page.evaluate(() => window.__af.S.result.refs.length)), 0, 'and not a build reference either');
assert.ok(!(await page.evaluate(() => localStorage.getItem('af.project'))).includes('"pos"'), 'no meshes in the saved project');

// the camera was fitted to the assembly, and it is drawn there
await settle(page);
const centre = await page.evaluate(() => { const b = window.__af.view.asmBox(); return window.__af.view.toScreen(b.min.map((m, i) => (m + b.max[i]) / 2)); });
const vp = await page.evaluate(() => { const r = document.querySelector('#vp').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
assert.ok(centre[0] > vp[0] && centre[0] < vp[0] + vp[2] && centre[1] > vp[1] && centre[1] < vp[1] + vp[3], 'assembly centre is on screen: ' + centre);
const shown = await pixels(page, ...centre);
// the parts come first: what is done with the board as a whole is one folded row, which stays open once it was opened
assert.equal(await page.isVisible('#p-layers [data-act=show]'), false, 'the board tools are folded'); assert.ok(await page.isVisible('#p-layers .asmrow'), 'the parts show');
await page.click('#asm-board>summary'); await page.waitForSelector('#p-layers [data-act=show]', { state: 'visible' });
await page.click('#p-layers [data-act=show]'); await settle(page);
assert.equal((await info(page)).visible, false, 'visibility toggle hides the whole assembly');
const hidden = await pixels(page, ...centre);
const d0 = diff(shown, hidden);
assert.ok(d0 > 0.05, `the canvas is not blank where the assembly sits (${(d0 * 100).toFixed(1)}% of pixels change when it is hidden)`);
await page.click('#p-layers [data-act=show]'); await settle(page);
assert.equal((await info(page)).visible, true);

// panel layout: the long name truncates with a tooltip and never runs into the count
const hd = await page.evaluate(() => { const n = document.querySelector('#p-layers .asmhd .asmname'), c = document.querySelector('#p-layers .asmhd .asmcount'); return { nr: n.getBoundingClientRect().right, cl: c.getBoundingClientRect().left, title: n.title, over: n.scrollWidth > n.clientWidth, count: c.textContent }; });
assert.ok(hd.nr <= hd.cl, `name (${hd.nr}) and count (${hd.cl}) do not collide`); assert.equal(hd.count, '4 solids');
assert.match(hd.title, /pcb-assembly-with-a-rather-long-file-name-rev-C/);
const sel0 = await page.evaluate(() => { const s = document.querySelector('#p-layers .asmrow[data-part="3"] select'); return { label: s.getAttribute('aria-label'), text: s.options[s.selectedIndex].text }; });
assert.equal(sel0.label, 'Tag for USB_C_RECEPTACLE_WITH_A_VERY_LONG_MANUFACTURER_PART_NAME'); assert.equal(sel0.text, 'No role');
assert.match(await page.getAttribute('#p-layers .asmrow[data-part="3"] .nm', 'title'), /VERY_LONG_MANUFACTURER_PART_NAME/, 'the full part name on hover');

// hover a row: that solid lights up in the accent, in the view
const partCentre = (i) => page.evaluate((i) => { const p = window.__af.S.project.assets[Object.keys(window.__af.S.project.assets).find((k) => window.__af.S.project.assets[k].kind === 'assembly')].parts[i]; return window.__af.view.toScreen(p.bbox.min.map((m, k) => (m + p.bbox.max[k]) / 2).map((v, k) => (k === 2 ? p.bbox.max[2] : v))); }, i);
const usbAt = await partCentre(3);
const before = await pixels(page, ...usbAt, 12);
await page.hover('#p-layers .asmrow[data-part="3"]'); await settle(page);
I = await info(page);
assert.deepEqual(I.hover, { id, i: 3 }, 'hovering the row highlights its part');
const mint = hex('#8ff0c4');
assert.ok(same(I.colors[3].slice(0, 3), mint), 'highlight tint is the accent'); assert.ok(I.colors[3][3] > I.colors[0][3] * 2, 'and brighter than the others (luminance, not hue alone)');
const after = await pixels(page, ...usbAt, 12);
assert.ok(diff(before, after) > 0.05, 'the highlight shows in the canvas where that part is');
if (shots) await page.screenshot({ path: path.join(shots, 'assembly-desktop-hover.png') });
await page.mouse.move(vp[0] + vp[2] - 5, vp[1] + vp[3] / 2); await settle(page);
assert.equal((await info(page)).hover, null, 'leaving the row clears the highlight');

// click a solid in the view: its row is selected and scrolled into view
const hit = await page.evaluate(([x, y]) => window.__af.view.pickAt(x, y), usbAt);
assert.equal(hit && hit.part, 3, 'the view picks the USB part at its centre: ' + JSON.stringify(hit));
await page.mouse.click(...usbAt);
await page.waitForSelector('#p-layers .asmrow.sel[data-part="3"]');
assert.ok(await page.evaluate(() => { const r = document.querySelector('#p-layers .asmrow.sel').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'selected row is visible');
assert.ok(same((await info(page)).colors[3].slice(0, 3), mint), 'the selected solid stays lit');

// tags tint the solid (with the word in the select and the swatch class)
await page.selectOption('#p-layers .asmrow[data-part="0"] select', 'board'); await settle(page);
I = await info(page);
assert.ok(same(I.colors[0].slice(0, 3), hex('#cfe46a')), 'board tint');
assert.ok(await page.$('#p-layers .asmrow[data-part="0"] .sw.t-board'));
// "×2" on a nut: tag all like this
await page.selectOption('#p-layers .asmrow[data-part="1"] select', 'keepout');
await page.click('#p-layers .asmrow[data-part="1"] [data-many]');
assert.deepEqual(await page.evaluate((id) => window.__af.S.project.assets[id].parts.map((p) => p.tag), id), ['board', 'keepout', 'keepout', '']);
await settle(page); assert.ok(same((await info(page)).colors[2].slice(0, 3), hex('#f08ac0')), 'keep-out tint on the second nut too');
// filter
await page.fill('#p-layers .asmfilter', 'nut');
assert.equal(await page.locator('#p-layers .asmrow').count(), 2);
assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('asmfilter')), true, 'typing keeps focus');
await page.fill('#p-layers .asmfilter', '');
// untagged only: the list and the view
await page.click('#p-layers [data-act=onlyUntagged]'); await settle(page);
assert.equal(await page.locator('#p-layers .asmrow').count(), 1);
I = await info(page);
assert.equal(I.colors[0][3], 0, 'tagged parts are not drawn'); assert.ok(I.colors[3][3] > 0, 'untagged part is drawn');
if (shots) await page.screenshot({ path: path.join(shots, 'assembly-desktop-untagged.png') });
await page.click('#p-layers [data-act=onlyUntagged]');

// orientation: turn back about x (z up -> y up), live in the view and saved on the asset; undo restores it
const box0 = (await info(page)).box;
await page.click('#p-layers [data-turn=x]'); await settle(page);
const box1 = (await info(page)).box;
assert.deepEqual(box1.min.map((v) => +v.toFixed(2)), [box0.min[0], -box0.max[2], box0.min[1]].map((v) => +v.toFixed(2)), 'y and z swap as the turn says');
assert.deepEqual(await page.evaluate((id) => window.__af.S.project.assets[id].orient, id), [1, 0, 0, 0, 0, -1, 0, 1, 0]);
await page.click('#p-layers [data-turn=reset]'); await settle(page);
assert.deepEqual((await info(page)).box, box0);
await page.click('#p-layers [data-turn=x]'); await settle(page); // the turn is committed before the reload below
if (shots) { await page.click('#p-layers .asmrow[data-part="3"]'); await page.evaluate(() => window.__af.view.fit()); await settle(page); await page.screenshot({ path: path.join(shots, 'assembly-desktop.png') }); }

// reload: the preview is rebuilt from the saved STEP bytes, tags and orientation intact
await page.reload(); await page.waitForFunction(() => window.__af && window.__af.view.asmInfo().length === 1, null, { timeout: 30000 });
await settle(page); await page.waitForTimeout(600); I = await info(page);
assert.equal(I.parts, 4); assert.ok(same(I.colors[0].slice(0, 3), hex('#cfe46a'))); assert.deepEqual(I.matrix.slice(0, 11), [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0]);
// STEP dropped for size: a hint, not an empty view
await page.evaluate((id) => { const p = JSON.parse(localStorage.getItem('af.project')); p.assets[id].stepB64 = ''; p.assets[id].stepDropped = true; localStorage.setItem('af.project', JSON.stringify(p)); }, id);
await page.reload(); await page.waitForSelector('#asm-reimport', { timeout: 30000 });
assert.match(await page.textContent('#p-layers .asmmiss'), /No preview/);
assert.equal(await page.locator('#p-layers .asmrow').count(), 4, 'tags survive');
// right after a reload undo is empty: importing over the design still asks, and Cancel leaves it as it was. Reading the same board again for its preview does not ask
{
  const saved = () => page.evaluate(() => JSON.stringify(window.__af.S.project)), before = await saved(); assert.equal(await page.evaluate(() => window.__af.S.undo.length), 0);
  await page.evaluate(() => { window.__af.S.asmPending = true; }); await page.setInputFiles('#file', { name: 'other-board.step', mimeType: 'application/step', buffer: step });
  await page.waitForSelector('dialog.confirm[open]', { timeout: 10000 }); assert.match(await page.textContent('dialog.confirm'), /other-board\.step/);
  await page.click('dialog.confirm [data-act=cancel]'); await page.waitForTimeout(300); assert.equal(await saved(), before, 'Cancel keeps the design');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#asm-reimport')]); await chooser.setFiles({ name: FILE, mimeType: 'application/step', buffer: step });
  await page.waitForFunction(() => window.__af.view.asmInfo().length === 1, null, { timeout: 30000 }); assert.equal(await page.locator('dialog.confirm').count(), 0, 'the same board again: nothing is replaced, nothing is asked');
  assert.deepEqual(await page.evaluate(() => Object.keys(window.__af.S.project.assets)), [id], 'the design keeps its board');
}

// performance: 200 parts, ~500k triangles (generated here: grid blocks). One fill and one line draw call, and hover / tag / pick are
// writes into a vertex range or a box test, not a rebuild. Bounds are generous (software GL on CI); the numbers are printed.
const perf = await page.evaluate(() => {
  const N = 200, G = 35, parts = [], tvs = (G + 1) * (G + 1), per = 2 * G * G; // a (G+1)^2-vertex sheet = 2*G*G triangles ≈ 2450
  const pos = new Float32Array(N * tvs * 3), idx = new Uint32Array(N * per * 3);
  for (let n = 0; n < N; n++) {
    const ox = (n % 20) * 6, oy = Math.floor(n / 20) * 6, v0 = n * tvs, t0 = n * per;
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) pos.set([ox + (i / G) * 5, oy + (j / G) * 5, Math.sin(i * 0.4 + n) * Math.cos(j * 0.4) * 0.6], (v0 + j * (G + 1) + i) * 3);
    let t = t0 * 3;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = v0 + j * (G + 1) + i, b = a + 1, c = a + G + 1, d = c + 1; idx.set([a, b, d, a, d, c], t); t += 6; }
    let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let v = 0; v < tvs; v++) for (let k = 0; k < 3; k++) { const x = pos[(v0 + v) * 3 + k]; if (x < mn[k]) mn[k] = x; if (x > mx[k]) mx[k] = x; }
    parts.push({ t0, tn: per, v0, vn: tvs, box: { min: mn, max: mx } });
  }
  const preview = { pos, idx, parts, tris: N * per, verts: N * tvs }, v = window.__af.view, T = (f) => { const t0 = performance.now(); f(); return performance.now() - t0; };
  const tags = Array.from({ length: N }, (_, i) => ['', 'board', 'component', 'keepout'][i % 4]);
  const first = T(() => v.setAssemblies([{ id: 'perf', preview, orient: null, tags, hidden: false, onlyUntagged: false, sel: null }]));
  const hover = T(() => { for (let i = 0; i < 50; i++) v.hoverPart('perf', i); });
  const retag = T(() => v.setAssemblies([{ id: 'perf', preview, orient: null, tags: tags.map(() => 'component'), hidden: false, onlyUntagged: false, sel: null }]));
  v.fit(); const c = v.toScreen([50, 10, 0]);
  const pick = T(() => { for (let i = 0; i < 5; i++) v.pickAt(c[0], c[1]); }) / 5;
  const frames = new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { if (++n === 20) res((performance.now() - t0) / 20); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
  return frames.then((frame) => { const i = v.asmInfo().find((x) => x.id === 'perf'); v.setAssemblies([]); return { tris: i.tris, parts: i.parts, drawCalls: i.drawCalls, first, hoverEach: hover / 50, retag, pick, frame }; });
});
console.log('perf 200 parts:', JSON.stringify(Object.fromEntries(Object.entries(perf).map(([k, x]) => [k, typeof x === 'number' ? +x.toFixed(1) : x]))));
assert.ok(perf.tris >= 490000 && perf.parts === 200 && perf.drawCalls === 2, 'about 500k triangles, 200 parts, two draw calls');
assert.ok(perf.first < 8000 && perf.hoverEach < 20 && perf.retag < 3000 && perf.pick < 400, 'building, hover, retagging and picking stay interactive: ' + JSON.stringify(perf));
await page.close();

// ───── phone
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
page = await open(phone); // a new browser context: nothing is stored yet, and clearing the store would take this tab's own mark on its project with it (packages/pwa/src/tabs.js)
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await importAsm(page);
// round 15 Q7/Q10: on a phone the import does not open the Layers sheet (the model fills the view); the reply card's Parts chip opens it
const openParts = async (page) => {
  await page.waitForSelector('#reply [data-act="parts"]', { timeout: 30000 });
  const cov = await page.evaluate(() => { const W = innerWidth, H = innerHeight, bad = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const e = document.elementFromPoint(W * (0.25 + 0.5 * i / 4), H * (0.25 + 0.5 * j / 4)); if (e && e.closest('#left')) bad.push([i, j]); } return { show: document.querySelector('#left').classList.contains('show'), bad }; });
  assert.deepEqual(cov, { show: false, bad: [] }, 'the import leaves the Layers sheet closed on a phone');
  await page.tap('#reply [data-act="parts"]'); await page.waitForSelector('#left.show', { timeout: 5000 });
};
await openParts(page);
await page.tap('#asm-board>summary'); await page.waitForSelector('#p-layers .asmctl', { state: 'visible' });
const lay = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#p-layers .asmrow')], pane = document.querySelector('#p-layers');
  return { sideways: pane.scrollWidth > pane.clientWidth + 1, rows: rows.map((r) => { const b = r.getBoundingClientRect(), d = r.querySelector('.dims').getBoundingClientRect(), s = r.querySelector('select').getBoundingClientRect(), n = r.querySelector('.nm');
    return { h: b.height, inside: d.left >= b.left && d.right <= b.right && s.right <= b.right + 0.5, dimsW: d.width, dimsFull: r.querySelector('.dims').scrollWidth <= r.querySelector('.dims').clientWidth + 1, selH: s.height, nmW: n.getBoundingClientRect().width }; }),
    chips: [...document.querySelectorAll('#p-layers .asmctl .chip')].map((c) => c.getBoundingClientRect().height) };
});
assert.equal(lay.sideways, false, 'no sideways scroll');
for (const r of lay.rows) { assert.ok(r.h >= 40 && r.selH >= 40, 'tap targets ≥ 40 px'); assert.ok(r.inside && r.dimsFull, 'dimensions readable, not clipped: ' + JSON.stringify(r)); assert.ok(r.nmW > 40, 'room for the name'); }
for (const hgt of lay.chips) assert.ok(hgt >= 40, 'control chips ≥ 40 px');
await page.tap('#p-layers .asmrow[data-part="3"] .nm');
assert.ok(same((await info(page)).colors[3].slice(0, 3), hex('#8ff0c4')), 'a tap lights the solid on a phone');
// the Layers sheet opened from the Parts chip never blocks the prompt: import, open it, type, send, without touching the sheet
{
  await page.close(); page = await open(phone);
  await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {}, assets: {} }); }); // nothing to lose, so the import does not ask
  await importAsm(page); await openParts(page);
  const probe = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { rect: [r.left, r.top, r.right, r.bottom].map(Math.round), hit: e ? (e.id || e.className || e.tagName) + ' in ' + (e.closest('#left') ? 'left' : '-') : null, ok: !!(e && (e === document.querySelector(s) || document.querySelector(s).contains(e))) }; }, sel);
  for (const sel of ['#ask', '#send']) assert.ok((await probe(sel)).ok, sel + ' is not covered by the open sheet: ' + JSON.stringify(await probe(sel)));
  await page.tap('#ask'); await page.fill('#ask', 'make the walls 2 mm');
  await page.tap('#send'); // not intercepted: the sheet was never touched
  await page.waitForFunction(() => !document.querySelector('#left.show') && document.querySelector('#ask').value === '', null, { timeout: 10000 });
}
if (shots) await page.screenshot({ path: path.join(shots, 'assembly-phone.png') });
await page.close();

// a file always holds the shape on the page: an export pressed right after a change waits for that change to be built
{
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }), pg = await open(c); await pg.waitForFunction(() => window.__af.S.result?.bodies.length > 1);
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 60000 }), pg.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.params.find((x) => x.name === 'pcbL').expr = '90'; A.commit(P); document.querySelector('#exp').click(); [...document.querySelectorAll('#expm .mi')].find((b) => /^STL \(all/.test(b.textContent)).click(); })]);
  const stl = fs.readFileSync(await dl.path()); let lo = 1e9, hi = -1e9; for (let t = 0; t < stl.readUInt32LE(80); t++) for (let v = 0; v < 3; v++) { const x = stl.readFloatLE(84 + t * 50 + 12 + v * 12); lo = Math.min(lo, x); hi = Math.max(hi, x); }
  assert.ok(hi - lo > 94, `the new length is in the file: ${hi - lo}`);
  // a project that makes room for another is under Recent projects, also after a reload, and comes back in exchange for the one open then
  await pg.evaluate(() => { const A = window.__af; A.commit({ ...A.S.project, name: 'Lamp' }); }); await pg.waitForTimeout(400); await pg.click('#new'); await pg.waitForSelector('dialog.confirm[open]'); assert.match(await pg.textContent('dialog.confirm'), /put away.*Lamp.*Recent projects/s); await pg.click('dialog.confirm [data-act=confirm]');
  await pg.waitForFunction(() => !window.__af.S.project.features.length); await pg.waitForSelector('#sc-recent:not([hidden])'); await pg.reload(); await pg.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await pg.click('#imp'); await pg.click('#imp-recent'); await pg.waitForSelector('#projdlg .opt'); if (shots) await pg.screenshot({ path: path.join(shots, 'recent-projects.png') }); assert.match(await pg.textContent('#projdlg .opt'), /Lamp.*step/s); await pg.click('#projdlg .opt');
  await pg.waitForFunction(() => window.__af.S.project.name === 'Lamp' && window.__af.S.project.features.length > 0); await pg.waitForFunction(async () => { document.querySelector('#imp-recent').click(); await new Promise((r) => setTimeout(r, 200)); return /comes here when/.test(document.querySelector('#projdlg')?.textContent || ''); }, null, { timeout: 10000, polling: 500 });
  await pg.click('#projdlg .dact .btn'); await pg.waitForSelector('#projdlg', { state: 'detached' });
  // a second tab: opening it says nothing; the tab that is behind asks before it saves, and both copies are kept
  const two = await open(c); await two.waitForFunction(() => window.__af.S.project.name === 'Lamp'); await two.waitForTimeout(500); assert.equal(await pg.$('[data-act=tab-newer]'), null, 'opening a second tab is not a change');
  await two.evaluate(() => { const A = window.__af; A.commit({ ...A.S.project, name: 'Lamp, second tab' }); }); await pg.waitForSelector('[data-act=tab-keep]', { timeout: 20000 });
  if (shots) await pg.screenshot({ path: path.join(shots, 'two-tabs.png') });
  await pg.click('[data-act=tab-keep]'); await pg.waitForFunction(() => JSON.parse(localStorage.getItem('af.project')).name === 'Lamp');
  await two.waitForSelector('[data-act=tab-newer]', { timeout: 20000 }); await Promise.all([two.waitForNavigation(), two.click('[data-act=tab-newer]')]); await two.waitForFunction(() => document.body.classList.contains('ready') && window.__af.S.project.name === 'Lamp');
  await two.click('#imp'); await two.click('#imp-recent'); await two.waitForSelector('#projdlg .opt'); assert.match(await two.textContent('#projdlg'), /Lamp, second tab/); await two.close();
  // a key stays with its provider, and a reply is announced
  await pg.click('#gear'); await pg.waitForSelector('#settings[open]'); await pg.selectOption('#s-provider', 'anthropic'); await pg.fill('#s-key', 'k-one'); await pg.selectOption('#s-provider', 'openai'); assert.equal(await pg.inputValue('#s-key'), '');
  await pg.selectOption('#s-provider', 'anthropic'); assert.equal(await pg.inputValue('#s-key'), 'k-one'); await pg.fill('#s-key', ''); await pg.selectOption('#s-provider', 'rules'); await pg.click('#sclose');
  await pg.fill('#ask', 'how big is the case?'); await pg.press('#ask', 'Enter'); await pg.waitForSelector('#reply:not([hidden])');
  assert.equal(await pg.evaluate(() => { const l = document.querySelector('#reply-live'); return !!l && l.getAttribute('aria-live') === 'polite' && l.textContent.length > 0; }), true, 'a screen reader hears the reply');
  await c.close();
}

await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors');
assert.deepEqual(nets, [], 'no requests beyond the app origin');
console.log('ok test_ui_assembly: drawn, linked, tagged, oriented, reloaded, phone layout');
