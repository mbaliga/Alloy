// The F8 modelling tools in the browser (Playwright), part of `npm test`:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_modelling.mjs
// The Add menu is grouped Sketch / Solids / Modify / Combine / Pattern; a sketch edits as a point table; extrude / revolve / loft pick their sketch from a
// list; Combine picks two bodies; the prompt (no model) turns plain sentences into typed ops; fillet and hollow switch to and build on the B-rep kernel;
// every new feature type either attaches a gizmo or says why. SHOTS=<dir> saves screenshots (organic loft, point table, B-rep fillet).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_modelling: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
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
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const built = () => page.waitForFunction(() => !window.__af.S.busy && window.__af.S.result && !window.__af.buildGate.isBuilding(), null, { timeout: 120000 });
const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };

// ── the three creation menus: Draw holds the sketch and primitives, Modify the operations on a selection, Feature the things added to a surface
const menu = async (tool) => { await page.click('#t-' + tool); const r = await page.$$eval(`#pop-${tool} [data-tool-item]`, (b) => b.map((x) => x.dataset.toolItem)); await page.keyboard.press('Escape'); return r; };
const draw = await menu('draw'), modify = await menu('modify');
assert.ok(draw.includes('sketch') && ['box', 'sphere', 'cylinder'].every((t) => draw.includes(t)), 'Draw: ' + draw);
assert.ok(['extrude', 'revolve', 'sweep', 'loft', 'fillet', 'hollow', 'offset_body', 'align', 'combine', 'mirror_body', 'pattern_body', 'move', 'rotate', 'scale'].every((t) => modify.includes(t)), 'Modify: ' + modify);
const addVia = async (tool, v) => { await page.click('#t-' + tool); await page.click(`#pop-${tool} [data-tool-item="${v}"]`); };
const drawSketch = async () => { await addVia('draw', 'sketch'); const [gx, gy] = await page.evaluate(() => window.__af.view.toScreen([0, 0, 0])); await page.mouse.move(gx - 4, gy); await page.mouse.move(gx, gy); await page.waitForFunction(() => window.__af.view.ghostCount() > 0); await page.mouse.click(gx, gy); }; // a sketch is placed on the ground plane

// ── sketch -> point table -> extrude
await drawSketch(); await settle();
assert.equal(await page.locator('#insp .ihead b').textContent(), 'Sketch');
await page.selectOption('#insp [data-f=shape]', 'points'); await built(); await settle(); // the inspector redraws when the build of the change lands, not at once
assert.equal(await page.locator('#insp .ptrow').count(), 4, 'the point table has the four default points');
await page.fill('#insp [data-pt="1.0"]', '30'); await page.locator('#insp [data-pt="1.0"]').dispatchEvent('change'); await built(); await settle();
assert.equal((await page.evaluate(() => window.__af.S.project.features[0].pts[1][0])), '30');
await page.click('#insp [data-pt-add]'); await built(); await settle();
assert.equal(await page.locator('#insp .ptrow').count(), 5, 'Add point adds a row');
await page.click('#insp [data-pt-del="4"]'); await built(); await settle();
assert.equal(await page.locator('#insp .ptrow').count(), 4);
await shot('01-point-table');
await addVia('modify', 'extrude'); await settle(); await built();
let st = await page.evaluate(() => { const A = window.__af, f = A.S.project.features; return { profile: f[1].profile, n: A.S.result.bodies.length, vol: A.S.result.bodies[0]?.volume, ok: Object.values(A.S.result.status).every((s) => s.ok), refs: A.S.result.refs.length }; });
assert.equal(st.profile, 'Sketch'); assert.ok(st.ok, 'extrude builds'); assert.ok(st.vol > 1000); assert.equal(st.refs, 1, 'the sketch draws a ghost plate');
assert.equal(await page.locator('#insp select[data-f=profile]').count(), 1, 'the sketch is picked from a list');

// ── Combine with a body picker
await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.features.push(A.applyOps(A.S.project, [{ op: 'add_feature', feature: { type: 'box', name: 'Block', body: 'Block', size: ['10', '10', '10'], pos: ['5', '5', '5'] } }], { actor: 'user' }).project.features.pop()); A.commit(P); });
await built();
await page.evaluate(() => { window.__af.S.selBody = 'Body'; });
await addVia('modify', 'combine'); await settle(); await built();
assert.equal(await page.locator('#insp select[data-f=tool]').count(), 1, 'the tool body is picked from a list');
assert.equal(await page.inputValue('#insp select[data-f=tool]'), 'Block');
await page.selectOption('#insp select[data-f=mode]', 'subtract'); await settle(); await built();
st = await page.evaluate(() => { const R = window.__af.S.result; return { bodies: R.bodies.map((b) => b.name), ok: Object.values(R.status).every((s) => s.ok) }; });
assert.deepEqual(st.bodies, ['Body'], 'the tool body is used up'); assert.ok(st.ok);

// ── the prompt with no model: plain sentences become typed ops
await page.evaluate(() => { window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }); });
await page.fill('#ask', 'sketch a 40 by 20 rectangle and extrude it 10 mm'); await page.press('#ask', 'Enter'); await built();
st = await page.evaluate(() => ({ types: window.__af.S.project.features.map((f) => f.type), vol: window.__af.S.result.bodies[0]?.volume }));
assert.deepEqual(st.types, ['sketch', 'extrude']); assert.ok(Math.abs(st.vol - 8000) < 1);
await page.fill('#ask', 'round the top edges 2 mm'); await page.press('#ask', 'Enter');
await page.waitForFunction(() => window.__af.S.project.settings.kernel === 'occt' && window.__af.S.result && window.__af.S.result.kernel === 'occt' && !window.__af.buildGate.isBuilding(), null, { timeout: 180000 });
st = await page.evaluate(() => { const R = window.__af.S.result; return { v: R.bodies[0].volume, ok: Object.values(R.status).every((s) => s.ok), types: window.__af.S.project.features.map((f) => f.type) }; });
assert.deepEqual(st.types, ['sketch', 'extrude', 'fillet']); assert.ok(st.ok, 'the fillet builds on the B-rep kernel'); assert.ok(st.v < 8000 && st.v > 7800, 'rounded: ' + st.v);
await settle(); await shot('02-brep-fillet');
await page.fill('#ask', 'hollow it 1.5 mm open top'); await page.press('#ask', 'Enter');
await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'hollow') && !window.__af.buildGate.isBuilding() && window.__af.S.result.bodies[0].volume < 6000, null, { timeout: 120000 });
// undo removes it
await page.evaluate(() => document.querySelector('#undo')?.click()); await settle();

// ── an organic form: smooth loft through rotating, growing ellipses, then the B-rep kernel keeps it exact
await page.evaluate(() => {
  const A = window.__af, ops = [{ op: 'set_setting', key: 'kernel', value: 'manifold' }];
  const sk = (n, i) => ({ op: 'add_feature', feature: { type: 'sketch', name: n, shape: 'ellipse', w: String([30, 22, 34, 18, 26][i]), h: String([18, 28, 16, 24, 12][i]), cx: String([0, 3, -2, 4, 0][i]), cy: String([0, -2, 3, 0, 1][i]), offset: String(i * 14), body: 'Sketches' } });
  for (let i = 0; i < 5; i++) ops.push(sk('Ring ' + (i + 1), i));
  ops.push({ op: 'add_feature', feature: { type: 'loft', name: 'Form', profiles: 'Ring 1|Ring 2|Ring 3|Ring 4|Ring 5', style: 'smooth', body: 'Form' } });
  A.S.fitted = false; A.commit(A.applyOps({ ...A.S.project, features: [], bodies: {} }, ops, { actor: 'user' }).project);
});
await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.kernel !== 'occt' && !window.__af.buildGate.isBuilding() && window.__af.S.result.bodies.length === 1, null, { timeout: 60000 });
st = await page.evaluate(() => ({ ok: Object.values(window.__af.S.result.status).every((s) => s.ok), tris: window.__af.S.result.bodies[0].tris, vol: window.__af.S.result.bodies[0].volume }));
assert.ok(st.ok && st.vol > 10000, JSON.stringify(st)); await settle(); await shot('03-organic-loft');

// ── gizmo rule: every selectable new feature attaches a gizmo or says why
await page.evaluate(() => {
  const A = window.__af, ops = [];
  ops.push({ op: 'add_feature', feature: { type: 'box', name: 'B1', body: 'B1', size: ['10', '10', '10'] } });
  for (const [type, o] of [['fillet', { body: 'B1' }], ['hollow', { body: 'B1' }], ['offset_body', { body: 'B1' }], ['mirror_body', { body: 'B1' }], ['pattern_body', { body: 'B1' }], ['align', { body: 'B1' }], ['combine', { body: 'B1', tool: 'Form' }]]) ops.push({ op: 'add_feature', feature: { type, ...o } });
  A.commit(A.applyOps(A.S.project, ops, { actor: 'user' }).project);
});
await built();
const audit = await page.evaluate(async () => {
  const A = window.__af, S = A.S, v = A.view, out = [];
  let att = null; const oa = v.attachGizmo, od = v.detachGizmo; v.attachGizmo = (...a) => { att = a[2]; return oa(...a); }; v.detachGizmo = (...a) => { att = null; return od(...a); };
  const tick = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const f of S.project.features) for (const mode of ['translate', 'rotate']) {
    S.sel = f.id; S.selBody = null; S.gizmo = mode; att = null; v.detachGizmo(); A.refreshSel(); await tick();
    const hint = document.querySelector('#gzhint'), vis = hint && !hint.hidden && hint.offsetParent !== null;
    out.push({ type: f.type, name: f.name, mode, att, hint: vis ? hint.querySelector('span').textContent.trim() : '' });
  }
  v.attachGizmo = oa; v.detachGizmo = od; return out;
});
const silent = audit.filter((r) => !r.att && !r.hint);
assert.deepEqual(silent, [], 'silent selections: ' + JSON.stringify(silent));
assert.ok(audit.some((r) => r.type === 'sketch' && /Sketch:/.test(r.hint)), 'a sketch says why');
console.log('gizmo audit:', audit.map((r) => `${r.type}/${r.mode}=${r.att || '"' + r.hint + '"'}`).join('; '));

// ── phone width: the Add menu and the inspector still fit
await page.setViewportSize({ width: 390, height: 780 }); await settle();
const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
assert.ok(over <= 1, 'no horizontal scroll on a phone: ' + over);
assert.deepEqual(errors, [], 'page errors: ' + errors.join(' | '));
await browser.close(); srv.close();
console.log('test_ui_modelling: ok');
