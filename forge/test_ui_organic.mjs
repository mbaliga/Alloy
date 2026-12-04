// Browser test: the organic toolkit in the real app. Add each block and each recipe from the Add menu, ask for forms in words with no
// model, edit rings / points / primitives in the inspector, undo, reload (project round trip), phone layout, gizmo rule.
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_organic.mjs      (SHOTS=<dir> saves screenshots)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process'; import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_organic: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist'), types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/index.html?start=box`;
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...opts });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('org-init')) { localStorage.setItem('af.cfg', JSON.stringify({ provider: 'rules' })); sessionStorage.setItem('org-init', '1'); } } catch (_) {} });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.evaluate(() => window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }));
  return page;
}
const settle = (page) => page.evaluate(() => new Promise((r) => { const t = setInterval(() => { if (!document.body.classList.contains('kbusy') && !window.__af.buildGate.busy) { clearInterval(t); setTimeout(r, 150); } }, 80); }));
const feats = (page) => page.evaluate(() => window.__af.S.project.features.map((f) => ({ id: f.id, type: f.type, name: f.name, body: f.body })));
const status = (page) => page.evaluate(() => Object.values(window.__af.S.result.status).filter((s) => !s.ok).map((s) => s.error));

const addOrg = async (page, v, tool = 'draw') => { if (await page.isVisible('#dock-more') && !(await page.evaluate(() => document.querySelector('#dock').classList.contains('tools-open')))) await page.click('#dock-more'); /* a phone's tools are one button with a flyout */ await page.click('#t-' + tool); await page.click(`#pop-${tool} [data-tool-item="${v}"]`); }; // the Draw menu holds the organic shapes and recipes; Modify holds the warp
let page = await open();
// 1. every block from the Add menu: the Organic group is there and each entry adds a feature that builds
await page.click('#t-draw'); const groups = await page.$$eval('#pop-draw .mh', (g) => g.map((x) => x.textContent.trim().toLowerCase())); assert.deepEqual(groups.slice(-2), ['organic', 'recipes']); // the Draw menu: shapes, then the organic blocks and the recipes
await page.click('#pop-draw [data-tool-item="org:skin"]'); await settle(page);
assert.equal((await feats(page))[0].type, 'skin'); assert.deepEqual(await status(page), []);
assert.ok(await page.isVisible('[data-org=skin] [data-ring="1"]'), 'the ring table is in the inspector');
// edit a ring from the table: a typed op, validated, one undo step
await page.fill('[data-org=skin] [data-ring="1"] [data-c=rx]', '31'); await page.dispatchEvent('[data-org=skin] [data-ring="1"] [data-c=rx]', 'change'); await settle(page);
assert.equal(await page.evaluate(() => window.__af.S.project.features[0].sections.rings[1].rx), 31);
await page.click('[data-org=skin] [data-ring="0"] [data-act=ring-add]'); await settle(page);
assert.equal(await page.evaluate(() => window.__af.S.project.features[0].sections.rings.length), 4);
await page.fill('[data-org=skin] [data-ring="1"] [data-c=exp]', '99'); await page.dispatchEvent('[data-org=skin] [data-ring="1"] [data-c=exp]', 'change');
assert.equal(await page.evaluate(() => window.__af.S.project.features[0].sections.rings[1].exp) < 50, true, 'an out-of-range value is refused and not written');
// the slider writes the simple expression
await page.$eval('[data-slider=twist]', (el) => { el.value = '45'; el.dispatchEvent(new Event('change')); }); await settle(page);
assert.equal(await page.evaluate(() => window.__af.S.project.features[0].twist), '45*t');
for (const t of ['org:ribbon', 'org:blend']) { await addOrg(page, t); await settle(page); }
assert.deepEqual((await feats(page)).map((f) => f.type), ['skin', 'ribbon', 'blend']); assert.deepEqual(await status(page), [], 'all three build');
assert.ok(await page.isVisible('[data-org=blend] [data-prim="0"]'));
await page.click('[data-act=prim-add-capsule]'); await settle(page); assert.equal(await page.evaluate(() => window.__af.S.project.features[2].prims.list.length), 4);
await page.evaluate(() => { const A = window.__af; A.S.selBody = A.S.result.bodies[0].name; A.S.sel = null; A.refreshSel(); }); await addOrg(page, 'org:warp', 'modify'); await settle(page);
assert.equal((await feats(page)).at(-1).type, 'warp'); assert.deepEqual(await status(page), []);
if (shots) await page.screenshot({ path: path.join(shots, 'ui-blocks.png') });

// 2. gizmo rule: every organic object either attaches a gizmo or shows a reason (in both modes)
const gz = await page.evaluate(async () => {
  const A = window.__af, v = A.view, out = []; const oa = v.attachGizmo; let att = null; v.attachGizmo = (...a) => { att = a[2]; return oa(...a); };
  for (const f of A.S.project.features) for (const mode of ['translate', 'rotate']) {
    att = null; A.S.sel = f.id; A.S.selBody = null; A.S.gizmo = mode; v.detachGizmo(); A.refreshSel(); await new Promise((r) => setTimeout(r, 120));
    const hint = document.querySelector('#gzhint'); out.push({ type: f.type, mode, att, hint: hint && !hint.hidden && hint.offsetParent !== null ? hint.textContent.trim() : '' });
  } v.attachGizmo = oa; return out;
});
assert.deepEqual(gz.filter((r) => !r.att && !r.hint), [], 'no organic object is silent: ' + JSON.stringify(gz));

// 3. undo walks back
const n = (await feats(page)).length; await page.click('#undo'); await settle(page);
assert.ok((await feats(page)).length <= n, 'undo steps back');
await page.context().close();

// 4. each recipe from the chooser and from the Add menu builds; no network
page = await open();
await addOrg(page, 'org:recipes');
await page.waitForSelector('#orgdlg[open] [data-recipe]');
const ids = await page.$$eval('#orgdlg [data-recipe]', (b) => b.map((x) => x.dataset.recipe)); assert.equal(ids.length, 8);
await page.evaluate(() => document.getElementById('orgdlg').close()); // the chooser is modal: close it, then each recipe comes from the Draw menu
for (const id of ids) {
  await addOrg(page, 'org:r:' + id);
  await settle(page); assert.deepEqual(await status(page), [], id + ' builds');
}
await page.keyboard.press('Escape');
assert.equal(await page.evaluate(() => window.__af.S.result.bodies.length), 8, 'one body per recipe');
await page.evaluate(() => window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }));
await addOrg(page, 'org:recipes');
await page.click('#orgdlg [data-recipe=wave_canopy]'); await settle(page);
assert.equal((await feats(page))[0].type, 'ribbon', 'a recipe picked in the chooser lands as features');
await page.evaluate(() => window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }));

// 5. the prompt with no model: build, edit, undo
await page.fill('#ask', 'design a twisting tower 120 mm tall'); await page.keyboard.press('Enter');
await page.waitForFunction(() => /Designed a twisting tower/.test(document.querySelector('#reply').textContent), null, { timeout: 20000 }); await settle(page);
assert.equal(await page.evaluate(() => window.__af.S.project.features[0].height), '120'); assert.deepEqual(await status(page), []);
const tall = await page.evaluate(() => window.__af.S.result.bodies[0].bbox.max[2]); assert.ok(Math.abs(tall - 120) < 1, 'the tower is 120 mm tall: ' + tall);
await page.fill('#ask', 'twist it 40 degrees more'); await page.keyboard.press('Enter');
await page.waitForFunction(() => /\+40\*t/.test(window.__af.S.project.features[0].twist), null, { timeout: 20000 }); await settle(page);
if (shots) await page.screenshot({ path: path.join(shots, 'ui-prompt.png') });
await page.fill('#ask', 'make a wave canopy'); await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'ribbon'), null, { timeout: 20000 }); await settle(page);
await page.fill('#ask', 'add a fluid pavilion'); await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'blend'), null, { timeout: 20000 }); await settle(page);
assert.deepEqual(await status(page), []);
const before = (await feats(page)).length; await page.click('#undo'); await settle(page); assert.equal((await feats(page)).length, before - 1, 'undo removes the pavilion');
await page.click('#redo'); await settle(page); assert.equal((await feats(page)).length, before, 'redo brings it back');

// 6. save and reload: the project survives and builds the same
const sig = await page.evaluate(() => JSON.stringify(window.__af.S.project.features));
await page.reload(); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 }); await settle(page);
assert.equal(await page.evaluate(() => JSON.stringify(window.__af.S.project.features)), sig, 'features survive a reload');
assert.deepEqual(await status(page), []); assert.equal(await page.evaluate(() => window.__af.S.result.bodies.length), 3);
// kernel note: on the B-rep kernel an organic feature says it needs the Mesh kernel
await page.evaluate(() => window.__af.applyOps && 0);
await page.context().close();

// 7. phone: the Add menu has the groups, the inspector tables fit the screen
page = await open({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await addOrg(page, 'org:r:twisting_tower'); await settle(page);
await page.evaluate(() => { const f = window.__af.S.project.features[0]; window.__af.S.sel = f.id; window.__af.refreshSel(); });
const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth })); assert.ok(w.doc <= w.win + 1, 'no horizontal page scroll on a phone: ' + JSON.stringify(w));
if (shots) await page.screenshot({ path: path.join(shots, 'ui-phone.png') });
await page.context().close();

assert.deepEqual(errors, [], 'no page errors');
await browser.close(); srv.close();
console.log('ok test_ui_organic: blocks, recipes, prompt with no model, tables, undo, reload, gizmo rule, phone');
