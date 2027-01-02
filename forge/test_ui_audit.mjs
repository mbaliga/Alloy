// Browser smoke test for the UX audit work (Playwright): icon rows, Layers panel, views split button, projection, section, dock,
// top bar, prompt, shortcut sheet, focus rings, brand files; at 1440 px and at a 390 px phone.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_audit.mjs   (AUDIT_SHOTS=dir to save screenshots; AUDIT_NO_BUILD=1 to skip the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_audit: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.AUDIT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const shot = async (page, name) => { if (process.env.AUDIT_SHOTS) await page.screenshot({ path: path.join(process.env.AUDIT_SHOTS, name + '.png') }); };
const boot = async (vp, touch) => {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => window.__af?.S?.result?.bodies?.length >= 2, null, { timeout: 60000 });
  return { ctx, page };
};
const feats = (p) => p.evaluate(() => window.__af.S.project.features.map((f) => ({ id: f.id, name: f.name, body: f.body, locked: !!f.locked, sup: !!f.suppressed })));
const face = (p) => p.evaluate(() => window.__af.S.viewName); // the view name (the old Look-at menu is gone: the axes triad and the number keys set the view)

// ───────────── desktop 1440
{
  const { ctx, page } = await boot({ width: 1440, height: 900 });
  // brand files and manifest
  for (const f of ['alloy-logo.png', 'favicon-32.png', 'icon-192.png', 'apple-touch-icon.png', 'icon-512.png', 'manifest.webmanifest']) assert.equal((await page.request.get(url + f)).status(), 200, f);
  const links = await page.$$eval('link[rel]', (l) => l.map((x) => x.getAttribute('rel') + ' ' + x.getAttribute('href')));
  for (const l of ['icon icon-192.png', 'icon favicon-32.png', 'apple-touch-icon apple-touch-icon.png', 'manifest manifest.webmanifest']) assert.ok(links.includes(l), l);
  const man = await (await page.request.get(url + 'manifest.webmanifest')).json(); assert.equal(man.name, 'Alloy Forge'); assert.ok(man.icons.length >= 3 && man.theme_color === '#0e1215');

  // top bar: Add labelled, icons with tooltips, no PCB STEP button, kernel is a chip
  assert.deepEqual(await page.$$eval('#dock .d-add button', (b) => b.map((x) => x.textContent.trim())), ['Feature', 'Draw', 'Modify']); // three creation tools, each labelled
  assert.equal(await page.locator('text=PCB STEP').count(), 0); assert.equal(await page.locator('header >> text=MANIFOLD').count(), 0);
  for (const id of ['undo', 'redo', 'new', 'tmpl', 'imp', 'exp', 'theme', 'gear', 'kchip']) { const t = (await page.getAttribute('#' + id, 'title')) || (await page.getAttribute('#' + id, 'data-ltip')) /* status bar items show the shared hover / long-press bubble instead of a native title */, a = await page.getAttribute('#' + id, 'aria-label'); assert.ok(t && t === a, id + ' has a tooltip and aria-label'); }
  assert.match(await page.getAttribute('#undo', 'title'), /Nothing to undo|Undo/); assert.match(await page.getAttribute('#undo', 'title'), /Ctrl\+Z|⌘Z/);
  assert.equal(await page.isDisabled('#undo'), true);
  assert.equal((await page.textContent('#kname')).trim(), 'Fast'); assert.match(await page.getAttribute('#kchip', 'aria-label'), /fast/i);
  await page.click('#kchip'); await page.waitForSelector('#kerneldlg[open]');
  { const c = await page.$$eval('#kerneldlg .kcard', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, k: e.dataset.k, on: e.getAttribute('aria-pressed'), art: !!e.querySelector('svg') }; }));
    assert.equal(c.length, 2); assert.ok(c[0].art && c[1].art, 'each card is illustrated'); assert.ok(Math.abs(c[0].t - c[1].t) < 2 && c[1].l > c[0].l + c[0].w - 1, 'the cards sit side by side');
    assert.deepEqual(c.map((x) => x.on), ['true', 'false'], 'Mesh is in use'); }
  await page.click('#kclose');
  await page.click('#imp'); await page.waitForSelector('#impdlg[open]');
  assert.match(await page.textContent('#impdlg'), /STEP, STL or OBJ/); assert.ok(await page.isVisible('#impasm'), 'PCB assembly is an option inside the import sheet'); await page.click('#impclose');
  assert.equal(await page.$eval('#theme', (e) => e.getBoundingClientRect().height >= 32), true);
  assert.equal(await page.$eval('#undo', (e) => e.getBoundingClientRect().width >= 36), true);
  // the header group and the tool bar are icons only; Show labels (Settings) brings the words back
  const lbVisible = () => page.$eval('#exp .lb', (e) => getComputedStyle(e).display !== 'none');
  assert.equal(await lbVisible(), false, 'icons only by default');
  await page.evaluate(() => document.body.classList.add('labels')); assert.equal(await lbVisible(), true, 'labels with Show labels'); await page.evaluate(() => document.body.classList.remove('labels'));

  // Layers: one panel, bodies as groups, features nested, * steps in their own group, refs marked
  assert.equal(await page.locator('[data-pane=objects], [data-pane=tree]').count(), 0, 'the Objects and Features tabs are gone');
  const groups = await page.$$eval('#p-layers .row.grp', (r) => r.map((x) => x.textContent));
  assert.ok(groups.some((g) => /Base/.test(g)) && groups.some((g) => /Lid/.test(g)) && groups.some((g) => /All bodies/.test(g)), groups.join('|'));
  assert.ok(await page.$('#p-layers .row.grp .tag.ref'), 'a reference body is marked');
  assert.ok((await page.$$('#p-layers .row.feat')).length >= 6);
  // every row action has a tooltip with its shortcut; lock and eye are icons, not glyphs
  const acts = await page.$eval('#p-layers .row.feat', (r) => [...r.querySelectorAll('.ra')].map((x) => [x.title, x.getAttribute('aria-label'), !!x.querySelector('svg')]));
  assert.ok(acts.length === 3 && acts.every(([t, a, s]) => t && t === a && s), JSON.stringify(acts));
  assert.ok(acts.some(([t]) => /Hide \(H\)/.test(t)) && acts.some(([t]) => /Lock \(L\)/.test(t)));
  const fl = await feats(page), shell = fl.find((f) => f.name === 'Base shell');
  const rowOf = (name) => `#p-layers .row.feat:has(.nm:text-is("${name}"))`;
  // hover-revealed, persistent when on
  await page.mouse.move(700, 700);
  assert.equal(await page.$eval(rowOf('Base shell') + ' .ra', (e) => getComputedStyle(e).opacity), '0', 'icons rest hidden');
  await page.hover(rowOf('Base shell')); assert.equal(await page.$eval(rowOf('Base shell') + ' .ra', (e) => getComputedStyle(e).opacity), '1', 'icons show on hover');
  await page.click(rowOf('Base shell') + ' .ra[aria-label^="Lock"]');
  assert.equal((await feats(page)).find((f) => f.id === shell.id).locked, true);
  await page.mouse.move(700, 700);
  assert.equal(await page.$eval(rowOf('Base shell') + ' .ra.on.lk', (e) => getComputedStyle(e).opacity), '1', 'a locked row keeps its lock lit');
  assert.match(await page.getAttribute(rowOf('Base shell') + ' .ra.on.lk', 'aria-label'), /^Unlock/);
  assert.match(await page.getAttribute('#undo', 'title'), /^Undo Lock Base shell/, 'undo names the last action');
  await page.keyboard.press('Control+z');
  assert.equal((await feats(page)).find((f) => f.id === shell.id).locked, false);
  await page.click(rowOf('Lid lip') + ' .ra[aria-label^="Hide"]');
  assert.equal((await feats(page)).find((f) => f.name === 'Lid lip').sup, true);
  await page.waitForSelector(rowOf('Lid lip') + ' .ra.on.hid', { timeout: 10000 }); // the row is drawn again when the build lands (an idle page gets here first)
  assert.equal(await page.$eval(rowOf('Lid lip') + ' .ra.on.hid', (e) => getComputedStyle(e).opacity), '1', 'a hidden row keeps its eye lit'); await page.keyboard.press('Control+z');

  // drag to reorder, through the typed op: refused where it would break the build, with a reason
  const before = (await feats(page)).map((f) => f.name);
  const drag = async (from, to, where = 'top') => {
    await page.hover(rowOf(from)); const g = await page.locator(rowOf(from) + ' .grip').boundingBox(), t = await page.locator(rowOf(to)).boundingBox();
    await page.mouse.move(g.x + 6, g.y + 12); await page.mouse.down(); await page.mouse.move(g.x + 8, g.y + 20, { steps: 3 });
    await page.mouse.move(t.x + 60, where === 'top' ? t.y + 3 : t.y + t.height - 3, { steps: 6 }); await page.mouse.up();
  };
  await drag('PCB standoffs', 'Base shell', 'top');
  await page.waitForFunction((n) => window.__af.S.project.features[0].name === 'PCB standoffs', null);
  assert.deepEqual((await feats(page)).map((f) => f.name).sort(), [...before].sort());
  assert.match(await page.getAttribute('#undo', 'title'), /^Undo Reorder/);
  await page.keyboard.press('Control+z'); assert.deepEqual((await feats(page)).map((f) => f.name), before, 'undo restores the order');
  await drag('Lid lip', 'Base shell', 'top');
  assert.match(await page.textContent('#reply'), /belongs to body Lid/, 'a refused drop says why'); assert.deepEqual((await feats(page)).map((f) => f.name), before);
  // lock check at the ops layer: a locked step does not move
  await page.evaluate(() => { const A = window.__af, np = JSON.parse(JSON.stringify(A.S.project)); np.features.find((f) => f.name === 'Lid lip').locked = true; A.commit(np); });
  await page.waitForTimeout(150); await drag('Lid lip', 'Lid plate', 'top'); await page.keyboard.press('Control+z');
  assert.deepEqual((await feats(page)).map((f) => f.name), before);
  // keyboard reorder: Alt+Down on a focused row
  await page.focus(rowOf('Base shell')); await page.keyboard.press('Alt+ArrowDown');
  await page.waitForFunction(() => window.__af.S.project.features[0].name !== 'Base shell'); await page.keyboard.press('Control+z');
  // rename on double-click
  await page.dblclick(rowOf('Lid plate') + ' .nm'); await page.fill('#p-layers input.rn', 'Lid top'); await page.keyboard.press('Enter');
  assert.ok((await feats(page)).some((f) => f.name === 'Lid top')); await page.keyboard.press('Control+z');
  assert.ok((await feats(page)).some((f) => f.name === 'Lid plate') && !(await feats(page)).some((f) => f.name === 'Lid top'), 'Ctrl+Z straight after Enter undoes the rename (focus leaves the rename box at once)');
  // multi-select: click then shift-click a range, cmd/ctrl-click adds
  await page.click(rowOf('Base shell') + ' .nm'); await page.click(rowOf('Lid plate') + ' .nm', { modifiers: ['Shift'] });
  assert.ok((await page.$$('#p-layers .row.multi')).length >= 3, 'shift selects a range'); assert.match(await page.textContent('#p-layers .lhd'), /selected/);
  await page.keyboard.press('Escape');
  // overflow menu = the selection bar's universal actions
  await page.click(rowOf('Lid plate') + ' .ra[aria-label^="More"]'); await page.waitForSelector('#ctxmenu:not([hidden])');
  const ids = await page.$$eval('#ctxmenu button', (b) => b.map((x) => x.dataset.act)); for (const a of ['move', 'dup', 'copy', 'hide', 'lock', 'del']) assert.ok(ids.includes(a), a);
  await page.keyboard.press('Escape'); await page.mouse.click(700, 300);

  // views: the axes triad (a view cube) in the right column and the number keys; the ISO corner is the default view; one Centre in the navigation bar
  assert.equal(await face(page), 'iso');
  assert.equal(await page.$$eval('#view-face,#view-chev,#viewpop,#v-fit,#vk-home', (e) => e.length), 0, 'the Look-at menu, its Fit and the toolkit Home are gone (duplicates)');
  await page.keyboard.press('2'); assert.equal(await face(page), 'top'); await page.click('#vk-iso'); assert.equal(await face(page), 'iso', 'the ISO corner is the default view');
  for (const [k, n] of [['1', 'iso'], ['2', 'top'], ['3', 'bottom'], ['4', 'front'], ['5', 'back'], ['6', 'left'], ['7', 'right']]) { await page.keyboard.press(k); assert.equal(await face(page), n, 'key ' + k); }
  await page.keyboard.press('f'); await page.click('#fit-btn'); // Centre and the F key do the same thing; they frame the selection, so the drag starts away from the gizmo at the middle
  await page.mouse.move(1000, 200); await page.mouse.down(); await page.mouse.move(1100, 260, { steps: 8 }); await page.mouse.up();
  await page.waitForFunction(() => window.__af.S.viewName === 'custom', null, { timeout: 3000 }).catch(() => {}); assert.equal(await face(page), 'custom', 'orbiting away reads custom');
  // projection: one Hyle toggle in the status bar (on = orthographic) that keeps the view framed; there is no second one
  assert.equal(await page.$$eval('#vk-proj,[id=ortho]', (e) => e.length), 1, 'exactly one projection toggle');
  assert.equal(await page.getAttribute('#ortho', 'aria-checked'), 'false');
  // what the view shows is one menu, View: two clicks reach any switch, and it stays open while switches are flipped
  assert.equal(await page.isVisible('#ortho'), false, 'the switches wait in the View menu'); await page.click('#sb-view'); assert.equal(await page.getAttribute('#sb-view', 'aria-expanded'), 'true');
  await page.click('#ortho'); assert.equal(await page.getAttribute('#ortho', 'aria-checked'), 'true');
  assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), true);
  await page.click('#ortho'); assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), false);
  await page.keyboard.press('p'); assert.equal(await page.evaluate(() => window.__af.view.isOrtho()), true); await page.keyboard.press('p');
  // section: an on-state, inline axis and offset
  assert.ok(await page.isHidden('#secctl')); await page.click('#sec-btn'); assert.ok(await page.isVisible('#secctl')); assert.equal(await page.getAttribute('#sec-btn', 'aria-checked'), 'true');
  await page.click('#secctl [data-axis=x]'); assert.match(await page.textContent('#sec-val'), /^X /);
  await page.fill('#sec-pos', '0').catch(() => {}); await page.click('#sec-btn'); assert.ok(await page.isHidden('#secctl'));
  // the tool bar (icons only: Select, Measure, Move, Rotate, Add) and the view rail on the right
  for (const g of ['Modes', 'Transform', 'Create']) assert.ok(await page.$(`#dock [aria-label="${g}"]`), g);
  // the toolbar is being reworked (the Probe button may come or go), so check what matters: Select, Measure, Move, Rotate and Add are all there and each is named; Probe is optional.
  { const tb = await page.$$eval('#dock [data-mode], #dock [data-gz]:not([data-gz=snap])', (b) => b.map((x) => (x.dataset.lbl || x.getAttribute('aria-label') || x.title || '').trim()));
    for (const n of ['Select', 'Measure', 'Move', 'Rotate']) assert.ok(tb.some((t) => t.startsWith(n)), n + ' is a named tool: ' + JSON.stringify(tb));
    assert.ok(tb.length === 4 || tb.length === 5, 'Select, Measure, Move, Rotate and an optional Probe: ' + JSON.stringify(tb)); }
  assert.ok(await page.isVisible('#t-feature') && await page.isVisible('#t-draw') && await page.isVisible('#t-modify'));
  const rail = await page.$eval('#rail', (e) => { const r = e.getBoundingClientRect(); return { right: innerWidth - r.right, w: r.width, hh: r.height }; });
  assert.ok(rail.right < 24 && rail.w < 70 && rail.hh > rail.w * 3, 'the navigation bar is a vertical strip at the right edge: ' + JSON.stringify(rail));
  assert.deepEqual(await page.$$eval('#rail > button', (b) => b.map((x) => x.id)), ['nav-orbit', 'nav-pan', 'nav-zoom', 'fit-btn'], 'the navigation bar: Orbit, Pan, Zoom, Centre');
  for (const id of ['ortho', 'edges', 'sec-btn', 'layers-btn', 'kchip']) assert.equal(await page.$eval('#' + id, (e) => !!e.closest('#statusbar')), true, id + ' is in the status bar');
  assert.equal(await page.$eval('[data-gz=snap]', (e) => !!e.closest('#statusbar')), true, 'Snap is in the status bar');
  for (const id of ['exp', 'imp']) assert.equal(await page.$eval('#' + id, (e) => !!e.closest('#topbar')), true, id + ' is in the header group');
  assert.equal(await page.$eval('#gear', (e) => !!e.closest('#statusbar')), true, 'Settings moved to the status bar with the chrome pass');
  const order = await page.$$eval('#analyze, #exp, #imp', (b) => b.map((x) => x.id)); assert.deepEqual(order, ['exp', 'imp'], 'Export, Import; Analysis is reached from its page tab only');

  // toggles: the Hyle disc under its icon, role=switch, Space and Enter; the pill changes shape, not only the colour
  assert.equal(await page.getAttribute('#edges', 'role'), 'switch'); assert.equal(await page.getAttribute('#edges', 'aria-checked'), 'true');
  assert.ok(await page.$eval('#edges', (e) => e.classList.contains('itog') && !!e.querySelector('svg.ic') && !e.querySelector('.disc')), 'icon on a key, no disc');
  // design moved on purpose (flat status bar): the pressed state is a tinted pill with accent text, not a raised / sunk key
  const look = () => page.$eval('#edges', (e) => { const cs = getComputedStyle(e); return cs.backgroundColor + '|' + cs.color; });
  const w1 = await look(); await page.click('#edges'); await page.waitForTimeout(260);
  assert.equal(await page.getAttribute('#edges', 'aria-checked'), 'false'); assert.notEqual(await look(), w1, 'on and off look different without a label'); assert.equal(await page.evaluate(() => document.querySelector('#edges').checked), false);
  await page.focus('#edges'); await page.keyboard.press('Space'); await page.waitForTimeout(260); assert.equal(await page.getAttribute('#edges', 'aria-checked'), 'true'); await page.$eval('#edges', (e) => e.blur()); await page.mouse.move(5, 5); await page.waitForTimeout(260); assert.equal(await look(), w1, 'pressed again'); await page.focus('#edges');
  await page.keyboard.press('Enter'); await page.waitForTimeout(260); assert.equal(await page.getAttribute('#edges', 'aria-checked'), 'false'); await page.keyboard.press('Enter'); await page.waitForTimeout(260);
  assert.equal(await page.getAttribute('[data-gz=snap]', 'aria-checked'), 'true', 'Snap is a Hyle toggle that starts on');
  await page.click('[data-gz=snap]'); assert.equal(await page.evaluate(() => window.__af.S.snap), false); await page.click('[data-gz=snap]');
  await page.click('#sec-btn'); assert.equal(await page.getAttribute('#sec-btn', 'aria-checked'), 'true'); await page.click('#sec-btn'); await page.waitForTimeout(260);
  assert.ok(await page.isVisible('#edges'), 'the View menu stays open while switches are flipped'); await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#edges'), false, 'Escape closes it');
  await page.click('#gear'); await page.waitForSelector('#settings[open]');
  assert.ok(await page.$eval('#s-sound', (e) => e.classList.contains('dtog') && e.getAttribute('role') === 'switch'), 'menu sounds is a switch with its label');
  await page.selectOption('#s-provider', 'anthropic'); // the key field and its remember switch only show for a provider that takes a key (Settings opens on the provider the app is really running)
  assert.equal(await page.getAttribute('#s-remember', 'role'), 'switch'); assert.ok(await page.$eval('#s-remember', (e) => e.classList.contains('dtog')), 'a switch beside the key field');
  await page.click('#s-remember'); assert.equal(await page.$eval('#s-remember', (e) => e.checked), true); await page.click('#s-remember');
  await page.click('#s-labels'); await page.waitForTimeout(250); assert.ok(await page.$eval('body', (b) => b.classList.contains('labels')) === false, 'labels apply on Done'); await page.click('#s-labels');
  await page.click('#sclose');
  // confirmation dialog: names what is lost, focus on Cancel, Esc closes, danger confirm, the Delete key asks the same way
  await page.click(rowOf('Lid lip') + ' .nm'); await page.keyboard.press('Delete');
  await page.waitForSelector('dialog.confirm[open]');
  assert.match(await page.textContent('dialog.confirm'), /"Lid lip"/); assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'cancel');
  assert.ok(await page.$('dialog.confirm .btn.danger [class~=ic], dialog.confirm .btn.danger svg'), 'the confirm button carries an icon, not only a colour');
  assert.ok(await page.$('dialog.confirm .cfask'), "deletes offer Don't ask again");
  await page.keyboard.press('Escape'); await page.waitForSelector('dialog.confirm', { state: 'detached' });
  assert.ok((await feats(page)).some((f) => f.name === 'Lid lip'), 'Esc keeps it');
  await page.keyboard.press('Delete'); await page.waitForSelector('dialog.confirm[open]'); await page.keyboard.press('Enter'); // Enter on Cancel cancels
  await page.waitForSelector('dialog.confirm', { state: 'detached' }); assert.ok((await feats(page)).some((f) => f.name === 'Lid lip'));
  await page.keyboard.press('Delete'); await page.waitForSelector('dialog.confirm[open]'); await shot(page, 'desktop_confirm'); await page.click('dialog.confirm [data-act=confirm]');
  await page.waitForFunction(() => !window.__af.S.project.features.some((f) => f.name === 'Lid lip')); await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.name === 'Lid lip'));
  // Don't ask again: this session only, deletes only
  await page.click(rowOf('Lid lip') + ' .nm'); await page.keyboard.press('Delete'); await page.waitForSelector('dialog.confirm[open]');
  await page.check('dialog.confirm .cfask input'); await page.click('dialog.confirm [data-act=confirm]');
  await page.waitForFunction(() => !window.__af.S.project.features.some((f) => f.name === 'Lid lip')); await page.keyboard.press('Control+z');
  await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.name === 'Lid lip'));
  await page.click(rowOf('Lid lip') + ' .nm'); await page.keyboard.press('Delete');
  await page.waitForFunction(() => !window.__af.S.project.features.some((f) => f.name === 'Lid lip')); assert.equal(await page.$('dialog.confirm'), null, 'no dialog once "don\'t ask again" is on'); await page.keyboard.press('Control+z');
  // New always asks, with no "don't ask again"; Cancel keeps the project
  await page.click('#new'); await page.waitForSelector('dialog.confirm[open]'); assert.match(await page.textContent('dialog.confirm'), /Project "Enclosure"/); assert.equal(await page.$('dialog.confirm .cfask'), null, 'New project never offers "don\'t ask again"'); await page.click('dialog.confirm [data-act=cancel]'); await page.waitForSelector('dialog.confirm', { state: 'detached' }); // the header New is New project: it asks first
  await page.click('#tmpl'); await page.click('#tmplm [data-tmpl="box"]'); await page.waitForSelector('#wizard[open]'); await page.click('#wgo'); await page.waitForSelector('dialog.confirm[open]'); // the box and lid wizard is in the Template menu now
  assert.match(await page.textContent('dialog.confirm'), /Project "Enclosure"/); assert.equal(await page.$('dialog.confirm .cfask'), null, 'New never offers "don\'t ask again"');
  await page.click('dialog.confirm [data-act=cancel]'); await page.waitForSelector('dialog.confirm', { state: 'detached' }); await page.click('#wclose');
  assert.equal(await page.evaluate(() => window.__af.S.project.name), 'Enclosure');
  await page.mouse.click(700, 300);
  // prompt bar: disabled until there is text; Enter sends; Shift+Enter is a new line
  assert.equal(await page.isDisabled('#send'), true);
  await page.click('#ask'); await page.keyboard.type('make it taller'); assert.equal(await page.isDisabled('#send'), false);
  await page.keyboard.press('Shift+Enter'); await page.keyboard.type('x'); assert.equal(await page.inputValue('#ask'), 'make it taller\nx');
  await page.fill('#ask', ''); assert.equal(await page.isDisabled('#send'), true);
  await page.fill('#ask', 'hello'); await page.keyboard.press('Enter'); await page.waitForFunction(() => /(simple|read by) rules/.test(document.querySelector('#reply').innerText), null, { timeout: 10000 }); // no key: Enter sends, and the words are read by rules. (Design changed: with a body pointed at, the local reader answers in local-focus.js, "...not one of the requests I can read by rules"; the generic "simple rules" line only shows with nothing pointed at. Either wording proves the offline rules reader answered.)
  // shortcut sheet
  await page.click('#vp canvas', { position: { x: 600, y: 300 } }); await page.keyboard.press('?'); await page.waitForSelector('#kbdlg[open]');
  const kb = await page.textContent('#kbbody'); for (const w of ['Undo', 'Iso', 'Perspective / orthographic', 'Section on / off', 'Rename']) assert.ok(kb.includes(w), w);
  await page.click('#kbclose');
  // focus rings: keyboard focus is visible
  await page.focus('#gear'); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return [s.outlineStyle, parseFloat(s.outlineWidth)]; }); assert.deepEqual(ring, ['solid', 2]);
  // empty inspector collapses to a slim hint
  await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Escape');
  assert.ok(await page.$eval('#inspsec', (e) => e.classList.contains('slim')));
  await page.mouse.click(700, 300);
  await shot(page, 'desktop_final'); await ctx.close();
}
// ───────────── phone 390
{
  const { ctx, page } = await boot({ width: 390, height: 844 }, true);
  const W = 390;
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'no sideways scroll');
  const inView = async (sel) => (await page.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, h: r.height, clipped: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' && !getComputedStyle(e).textOverflow.includes('ellipsis'), id: e.id || e.className }; })));
  for (const sel of ['header button, header select', '#dock button', '#ptabs button']) for (const b of await inView(sel)) { assert.ok(b.l >= -0.5 && b.r <= W + 0.5, `${sel} ${b.id} inside the screen (${b.l}..${b.r})`); }
  // 44 px touch targets
  for (const sel of ['#undo', '#redo', '#gear', '#hmore', '#fit-btn', '#vk-iso', '#ortho', '#sec-btn', '#edges', '#layers-btn', '#dock-more', '#dock [data-mode]', '#dock [data-gz]:not([data-gz=snap])', '#t-feature', '#t-draw', '#t-modify', '#ptabs button']) for (const b of await inView(sel)) assert.ok(b.w >= 43.5 && b.h >= 43.5, `${sel} is ${b.w}x${b.h}`);
  const tabs = await page.$$eval('#ptabs button', (b) => b.filter((x) => x.offsetParent).map((x) => x.textContent.replace(/[✓●]/g, '').trim())); assert.deepEqual(tabs, ['Model', 'Loops', 'Analysis', 'Render', 'Reports']); // five pages on purpose: REPORTS and RENDER were added; final order decided by the orchestrator: Render next to Analysis
  assert.equal((await inView('#ptabs button')).every((b) => !b.clipped), true, 'tab labels are not clipped');
  assert.equal(await page.$eval('#ptabs', (e) => e.scrollWidth <= e.clientWidth + 1), true);
  // the tools button and the prompt are ONE row (tools left), above the tabs (was: the dock above the prompt, two rows)
  const rects = await page.evaluate(() => ['#dock', '#promptbar', '#ptabs'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right }; }));
  assert.ok(Math.abs(rects[0].b - rects[1].b) <= 1 && rects[0].r <= rects[1].l + 1 && rects[1].b < rects[2].t, 'tools and prompt on one row, above the tabs');
  await shot(page, 'phone_final');
  // Layers is a bottom sheet with no clipped rows
  await page.tap('#pt-design'); await page.waitForSelector('#left.show');
  const sheet = await page.$eval('#left', (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom }; }); assert.ok(sheet.l <= 10 + 1 && sheet.r >= W - 10 - 1, 'a full-width sheet (edge to edge, inset by --edge)');
  const rows = await page.$$eval('#left .row', (rs) => rs.map((r) => { const b = r.getBoundingClientRect(); return { r: b.right, w: b.width, ra: [...r.querySelectorAll('.ra')].map((x) => { const q = x.getBoundingClientRect(); return [q.width, q.height, q.right]; }) }; }));
  assert.ok(rows.length >= 8); for (const r of rows) { assert.ok(r.r <= W + 0.5, 'row inside the sheet'); for (const [w, h, right] of r.ra) assert.ok(w >= 43.5 && h >= 43.5 && right <= W + 0.5, `row action ${w}x${h}`); }
  assert.ok(await page.$eval('#p-layers .row.feat .ra', (e) => getComputedStyle(e).opacity === '1'), 'on touch the row icons are always shown');
  await shot(page, 'phone_layers');
  await page.tap('#pt-design');
  // header overflow and More
  await page.tap('#hmore'); await page.waitForSelector('#hsec.open'); for (const id of ['new', 'tmpl', 'imp', 'exp']) assert.ok(await page.isVisible('#' + id), id);
  await shot(page, 'phone_more_header'); await page.tap('#hmore');
  // Design changed: More no longer lives in a bottom bar; it is in the Model tab's strip (test_ui_tabs.mjs: 'Inspect and More moved into the Design strip'), so open the Model sheet first.
  await page.tap('#sb-more'); await page.waitForSelector('#sbitems', { state: 'visible' }); assert.ok(await page.isVisible('#kchip')); await page.tap('#kchip'); await page.waitForSelector('#kerneldlg[open]'); await page.tap('#kclose');
  // views: the split button works by touch
  await page.tap('#vk-iso'); assert.equal(await face(page), 'iso'); for (const id of ['fit-btn', 'vk-iso']) assert.ok(await page.isVisible('#' + id), id + ' is visible on the phone'); await page.tap('#sb-more'); await page.waitForSelector('#sbitems.open'); for (const id of ['theme', 'kchip', 'ortho']) assert.ok(await page.isVisible('#' + id), id + ' is in the status sheet'); await page.tap('#sb-more'); await shot(page, 'phone_chrome');
  await page.tap('#vp canvas', { position: { x: 30, y: 600 } });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'still no sideways scroll');
  await ctx.close();
}
// the copy audit's static scan is clean (label, tooltip, i-tip and prose limits hold; tighten the wording, never the limits)
assert.doesNotThrow(() => execSync('node tools/copy-audit.mjs', { stdio: 'pipe' }), 'tools/copy-audit.mjs reports copy over its limits');
assert.deepEqual(errors, []);
console.log('ui audit smoke ok');
await browser.close(); srv.close();
