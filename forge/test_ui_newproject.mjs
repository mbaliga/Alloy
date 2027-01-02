// New project flow (Playwright): the first visit is an EMPTY project (the grid and one card asking for a PCB), an upload starts the project
// without asking, the Pi Zero 2 W is the example on the card, the header New project asks before it throws content away and gives the
// empty start again, the plain box and lid is still reachable from the Template menu, and the empty start opens offline. Desktop 1440x900
// and a 390x844 touch phone; the card never overlaps the no-key line, the reply card, the compass or the first-run note.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_newproject.mjs   (NEWPROJECT_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_newproject: Playwright is not available.'); process.exit(0); }
if (!process.env.NEWPROJECT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticAssemblyStep } = await import('./tools/synth-assembly.mjs');
const step = Buffer.from(await syntheticAssemblyStep(R)); // a board and three parts, built in code
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`, origin = new URL(url).origin;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], foreign = [];
const DESK = { width: 1440, height: 900 }, PHONE = { width: 390, height: 844 };

async function open(vp, touch, q = '') {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: touch ? 2 : 1 });
  await ctx.addInitScript(() => { window.__ALLOY_START_EMPTY__ = true; }); // the empty start (src/start-card.js START_EMPTY, owner decision pending); the default is the Pi Zero starter
  ctx.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).origin !== origin) foreign.push(r.url()); });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + 'index.html' + q); await ready(page);
  return { ctx, page };
}
const ready = (page) => page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
const proj = (page) => page.evaluate(() => { const P = window.__af.S.project; return { name: P.name, f: P.features.length, a: Object.values(P.assets).map((a) => [a.name, a.parts.length]), types: P.features.map((f) => f.type) }; });
const cardShown = (page) => page.evaluate(() => { const c = document.querySelector('#startcard'); return !!c && !c.hidden && getComputedStyle(c).display !== 'none'; });
const rect = (page, sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return b.width && b.height ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; }, sel);
const hit = (a, b) => a && b && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
async function noOverlap(page, T, withs) {
  const card = await rect(page, '#startcard'); assert.ok(card, T + ': the card is on screen');
  const vp = page.viewportSize(); assert.ok(card.l >= 0 && card.r <= vp.width && card.t >= 0 && card.b <= vp.height, T + ': the card is inside the window ' + JSON.stringify(card));
  for (const sel of ['header', '#bottom', '#nokey', '#reply', '#rcol', '#offtoast', '#left', '#inspsec', '#tabs', '.ptabs', ...(withs || [])]) {
    if (sel === '#nokey' && await page.evaluate(() => !!document.querySelector('#startcard > #nokey'))) continue; // on a phone the no-key note is a line of the card itself (round 13: one card above the bar), not a second card
    const r = await rect(page, sel); if (r) assert.ok(!hit(card, r), `${T}: the card does not overlap ${sel} ${JSON.stringify(card)} ${JSON.stringify(r)}`);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), T + ': no sideways scroll');
}
// r18 Q7: the reply a person sees (not the DETAILS fold) names the solid count and the board, also once the rules review card has replaced the
// import reply and the card has shrunk at rest; the words read whole (no ellipsis, no clipped line) and the Design an enclosure chip is whole and on top
async function headSeen(page, T) {
  await page.waitForFunction(() => document.querySelector('#reply [data-review=rules]'), null, { timeout: 20000 }).catch(() => {});
  for (const wait of [1000, 4000, 4000]) {
    await page.waitForTimeout(wait);
    const g = await page.evaluate(() => { const b = document.querySelector('#reply'), sp = b.querySelector('.txt:not(.note)>span'), c = b.querySelector('[data-act=design-enclosure]'), r = sp.getBoundingClientRect(), cr = c && c.getBoundingClientRect(), at = cr && document.elementFromPoint((cr.left + cr.right) / 2, (cr.top + cr.bottom) / 2);
      return { text: sp.textContent, clipped: sp.scrollWidth > sp.clientWidth + 1 || sp.scrollHeight > sp.clientHeight + 1, shown: r.width > 0 && r.height > 0 && r.bottom <= innerHeight, chip: !!c && cr.width > 0 && !c.classList.contains('rc-cut') && cr.left >= 0 && cr.right <= innerWidth && c.contains(at), mini: b.classList.contains('mini'), top: b.getBoundingClientRect().top, h: innerHeight }; });
    assert.match(g.text, /^Read sensor-board-rev-b: 4 solids, board found, 3 parts to wrap\.$/, T + ': the visible headline names the solids and the board: ' + JSON.stringify(g));
    assert.ok(g.shown && !g.clipped, T + ': the headline reads whole: ' + JSON.stringify(g));
    assert.ok(g.chip, T + ': Design an enclosure is whole and on top: ' + JSON.stringify(g));
    assert.ok(g.top >= g.h * 0.75 - 0.5, T + ': the reply stays below the middle of the view: ' + JSON.stringify(g));
  }
}
const board = Object.freeze({ name: 'sensor-board-rev-b.step', mimeType: 'application/step', buffer: step });
const dropFile = (page, f) => page.evaluate(async ({ name, b64 }) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dt = new DataTransfer(); dt.items.add(new File([bytes], name));
  window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
  const lit = document.querySelector('#startcard').classList.contains('drop');
  document.body.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  return lit;
}, { name: f.name, b64: f.buffer.toString('base64') });

for (const [T, vp, touch] of [['desktop', DESK, false], ['phone', PHONE, true]]) {
  // ───── 1. the first visit: an empty project and one card
  let { ctx, page } = await open(vp, touch);
  assert.deepEqual(await proj(page), { name: 'Untitled', f: 0, a: [], types: [] }, T + ': first visit is an empty project');
  assert.ok(await cardShown(page), T + ': the card is there');
  assert.equal(await page.evaluate(() => !!window.__af.view.asmBox() && true), false, T + ': no model in the view');
  assert.equal(await page.evaluate(() => window.__af.S.result.bodies.length), 0, T + ': no body');
  assert.equal(await page.locator('#startcard').count(), 1, T + ': one card');
  const txt = await page.textContent('#startcard');
  assert.match(txt, /NEW PROJECT/i); assert.match(txt, /designed around your board/); assert.match(txt, /Upload a PCB/); assert.match(txt, /Try the Pi Zero 2 W example/);
  assert.match(await page.evaluate(() => document.querySelector('#ask').dataset.full || document.querySelector('#ask').placeholder), /Describe your case, or upload a PCB/, T + ': the prompt asks for the board first');
  assert.ok(!/Describe the enclosure/.test(await page.evaluate(() => (document.querySelector('#reply').hidden ? '' : document.querySelector('#reply').innerText))), T + ': no line that contradicts the card');
  assert.equal(await page.getAttribute('#new', 'aria-label'), 'New project…', T + ': the header button is New project');
  for (const sel of ['#sc-upload', '#sc-example']) { const b = await rect(page, sel); assert.ok(b.b - b.t >= 44 - 0.5, `${T}: ${sel} is at least 44 px high (${b.b - b.t})`); }
  await noOverlap(page, T + ' first screen');
  // round 14 Q1: ONE card above the bar on a desktop too: the no-key line is the start card's last line while the card shows, and its tap target is 44 px tall
  assert.ok(await page.evaluate(() => !!document.querySelector('#startcard > #nokey')), T + ': the no-key line is inside the start card');
  { const nk = await rect(page, '#startcard > #nokey .nk-t'), sc = await rect(page, '#startcard'); assert.ok(nk && nk.b - nk.t >= 44 - 0.5, `${T}: the no-key tap target is at least 44 px tall (${nk && nk.b - nk.t})`); assert.ok(nk.t >= sc.t && nk.b <= sc.b + 0.5, T + ': and inside the card'); }
  { const cards = await page.evaluate(() => ['#nokey', '#reply', '#selbar', '#pf-acts'].filter((q) => { const e = document.querySelector(q); if (!e || e.closest('#startcard')) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; })); assert.deepEqual(cards, [], T + ': no second card above the bar beside the start card: ' + cards); }
  // round 14 Q4: on a phone the tool tray opens above the start card (the card steps aside) and every tool is reachable by a real tap
  if (touch) {
    await page.tap('#dock-more'); await page.waitForTimeout(200);
    assert.equal(await cardShown(page), false, T + ': the start card steps aside while the tool tray is open');
    const tools = await page.evaluate(() => [...document.querySelectorAll('#dock .dfly [data-mode], #dock .dfly button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { id: b.id || b.dataset.mode, ok: !!e && b.contains(e), h: r.height }; }));
    assert.ok(tools.length >= 6, T + ': the six tools are in the tray: ' + JSON.stringify(tools));
    for (const t of tools) assert.ok(t.ok && t.h >= 44 - 0.5, T + ': tool ' + t.id + ' is the element under a tap and 44 px tall: ' + JSON.stringify(t));
    const draw = await page.evaluate(() => document.querySelector('#t-draw') ? '#t-draw' : null);
    if (draw) { await page.tap(draw); await page.waitForTimeout(250); assert.equal(await page.evaluate(() => [...document.querySelectorAll('dialog[open]')].map((d) => d.id).join(',')), '', T + ': a tap on Draw opens no dialog'); assert.equal(await page.getAttribute('#t-draw', 'aria-expanded'), 'true', T + ': a tap on Draw opens the Draw menu'); }
    await page.keyboard.press('Escape'); await page.tap('#vp', { position: { x: 5, y: 300 } }).catch(() => {}); await page.waitForTimeout(200);
    if (await page.evaluate(() => document.querySelector('#dock').classList.contains('tools-open'))) await page.tap('#dock-more');
    await page.waitForTimeout(200); assert.ok(await cardShown(page), T + ': the card is back once the tray closes');
  }
  // the reply card (and the no-key line under it) stay clear of the card when a reply is up
  await page.evaluate(() => window.__af.replyCard.show('A test reply that is long enough to wrap onto a second line on a narrow screen, so the stack is tall.'));
  await page.waitForTimeout(300); await noOverlap(page, T + ' with a reply');
  await page.evaluate(() => { document.querySelector('#reply').hidden = true; });
  // keyboard: the card is reachable and works with Enter
  await page.focus('#sc-upload'); assert.equal(await page.evaluate(() => document.activeElement.id), 'sc-upload'); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.id), 'sc-example', T + ': Tab reaches the example');
  // nothing was saved as 'the project': a reload is the empty start again
  assert.ok(!(await page.evaluate(() => localStorage.getItem('af.project'))), T + ': an untouched empty project is not saved');
  await page.reload(); await ready(page); assert.ok(await cardShown(page), T + ': a reload is the empty start again');

  // ───── 2. Upload a PCB: the same code as Import > Assembly, no confirm, names the project, invites the design
  let confirms = 0; page.on('dialog', () => confirms++);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#sc-upload')]);
  assert.match(await page.getAttribute('#file', 'accept'), /\.step/, T + ': the chooser takes STEP');
  await chooser.setFiles(board);
  await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1 && !!document.querySelector('#reply:not([hidden]) [data-act=design-enclosure]'), null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]')), false, T + ': no confirm dialog (nothing to lose)'); assert.equal(confirms, 0);
  const p1 = await proj(page); assert.equal(p1.name, 'sensor-board-rev-b', T + ': the project is named from the file'); assert.equal(p1.f, 0); assert.deepEqual(p1.a, [['sensor-board-rev-b', 4]]);
  const say = await page.textContent('#reply'); assert.match(say, /Read sensor-board-rev-b: 4 solids, board found, 3 parts to wrap\.[^]*4 solids: /, T + ': the reply names the solids and the board: ' + say);
  await headSeen(page, T + ' upload');
  assert.equal(await cardShown(page), false, T + ': the card is gone');
  assert.equal(await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].parts.some((p) => p.tag === 'board'), null), true, T + ': the board is tagged');
  assert.equal(await page.textContent('#reply [data-act=design-enclosure]'), 'Design an enclosure');
  assert.ok(!/Describe your case, or upload a PCB/.test(await page.getAttribute('#ask', 'placeholder')), T + ': the prompt moved on');
  // it never returns by itself, not even when the project goes back to empty by Undo
  await page.click('#undo'); await page.waitForTimeout(300); assert.equal(await cardShown(page), false, T + ': the card does not come back on its own');
  await page.click('#redo'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1);
  // an upload into a project WITH content asks first, as before
  if (touch) await page.click('#hmore');
  await page.click('#imp');
  const [ch3] = await Promise.all([page.waitForEvent('filechooser'), page.click('#impasm')]);
  await ch3.setFiles(board);
  await page.waitForSelector('dialog.confirm[open]', { timeout: 20000 }); await page.click('dialog.confirm [data-act=cancel]');
  await page.waitForFunction(() => !document.querySelector('dialog.confirm[open]'));
  assert.deepEqual((await proj(page)).a, [['sensor-board-rev-b', 4]], T + ': the project with content is not replaced without the confirm');
  await page.close(); await ctx.close();

  // ───── 3. drag and drop on the window: the same path
  ({ ctx, page } = await open(vp, touch));
  const lit = await dropFile(page, board); assert.equal(lit, true, T + ': the card lights while a file is over the window');
  await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1, null, { timeout: 60000 });
  assert.equal((await proj(page)).name, 'sensor-board-rev-b'); assert.equal(await cardShown(page), false); assert.match(await page.textContent('#reply'), /board found/);
  await page.waitForFunction(() => !!document.querySelector('#reply:not([hidden]) [data-act=design-enclosure]'), null, { timeout: 60000 }); await headSeen(page, T + ' drop');
  assert.equal(await page.evaluate(() => document.querySelector('#startcard').classList.contains('drop')), false, T + ': the highlight is gone after the drop');
  await page.close(); await ctx.close();

  // ───── 4. the Pi Zero example
  ({ ctx, page } = await open(vp, touch));
  await page.click('#sc-example'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1 && !!window.__af.view.asmBox(), null, { timeout: 30000 });
  const p4 = await proj(page); assert.deepEqual([p4.name, p4.f, p4.a], ['Pi Zero enclosure', 0, [['Raspberry Pi Zero 2 W', 6]]], T + ': the example is the Pi Zero 2 W starter');
  assert.equal(await cardShown(page), false); assert.match(await page.innerText('#reply'), /Describe the enclosure/); assert.equal(await page.locator('#reply .chip').count(), 3);
  assert.ok(await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].parts.some((p) => /assumed/.test(p.name))), T + ': assumed values stay labelled');
  if (touch) { // r17 dry1: "tap Model to see ... the line is then a short chip in the hint row" (it folded away on the Model tap), and it is there again after closing the sheet
    const chip = () => page.evaluate(() => { const e = document.querySelector('#nokey'), rp = document.querySelector('#reply'), t = e && e.querySelector('.nk-t'); if (!t || e.hidden) return null; e.scrollIntoView({ inline: 'nearest', block: 'nearest' }); /* the last chip of the sliding row, after the examples */ const r = t.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { inrow: e.classList.contains('inrow') && !rp.hidden && rp.dataset.passive === '1', hit: !!hit && !!hit.closest('#nokey') }; });
    assert.deepEqual(await chip(), { inrow: true, hit: true }, T + ': the no-key chip is in the hint row at load');
    await page.tap('#pt-design'); await page.waitForTimeout(500); assert.ok(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), T + ': Model opens the sheet');
    assert.match(await page.textContent('#p-layers'), /6 solids/i); assert.deepEqual(await chip(), { inrow: true, hit: true }, T + ': after tapping Model the line is still a short chip in the hint row');
    await page.tap('#pt-design'); await page.waitForTimeout(500); assert.deepEqual(await chip(), { inrow: true, hit: true }, T + ': and after closing the sheet');
  }
  await page.waitForTimeout(500); await page.reload(); await ready(page);
  assert.equal(await cardShown(page), false, T + ': a saved project with content opens as before'); assert.equal((await proj(page)).a.length, 1);

  // ───── 5. header New project: asks when there is content, then the empty start
  assert.equal(await page.getAttribute('#new', 'aria-label'), 'New project…');
  if (touch) await page.click('#hmore');
  await page.click('#new'); await page.waitForSelector('dialog.confirm[open]');
  assert.match(await page.innerText('dialog.confirm[open]'), /Project "Pi Zero enclosure": 6 solids in 1 assembly/, T + ': the confirmation counts the assembly (r17: it read "0 steps, 0 bodies, 0 parameters")'); assert.doesNotMatch(await page.innerText('dialog.confirm[open]'), /\b0 (steps|bodies|parameters)\b/);
  await page.click('dialog.confirm [data-act=cancel]'); await page.waitForFunction(() => !document.querySelector('dialog.confirm[open]'));
  assert.equal((await proj(page)).a.length, 1, T + ': cancel keeps the project'); assert.equal(await cardShown(page), false);
  if (touch) await page.click('#hmore');
  await page.click('#new'); await page.waitForSelector('dialog.confirm[open]'); await page.click('dialog.confirm [data-act=confirm]'); await page.waitForFunction(() => window.__af.S.project.name === 'Untitled' && !Object.keys(window.__af.S.project.assets).length);
  assert.ok(await cardShown(page), T + ': New project gives the empty start'); await page.waitForTimeout(400); await noOverlap(page, T + ' after New project');
  assert.match(await page.evaluate(() => document.querySelector('#ask').dataset.full || document.querySelector('#ask').placeholder), /Describe your case, or upload a PCB/);
  assert.ok(!(await page.evaluate(() => localStorage.getItem('af.project'))), T + ': the empty project replaced the saved one');
  // New on an empty project just shows the card, no confirm
  if (touch) await page.click('#hmore');
  await page.click('#new'); await page.waitForTimeout(300); assert.equal(await page.evaluate(() => !!document.querySelector('dialog.confirm[open]')), false, T + ': nothing to lose, nothing asked'); assert.ok(await cardShown(page));
  await page.click('#undo'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1); assert.equal(await cardShown(page), false, T + ': Undo brings the project back');

  // ───── 6. the plain box and lid is still there (Template menu), and ?start=box is unchanged
  if (touch) await page.click('#hmore');
  await page.click('#new'); await page.waitForSelector('dialog.confirm[open]'); await page.click('dialog.confirm [data-act=confirm]');
  await page.waitForFunction(() => !Object.keys(window.__af.S.project.assets).length && !document.querySelector('dialog.confirm[open]'));
  if (touch) await page.click('#hmore');
  await page.click('#tmpl'); await page.waitForSelector('#tmplm:not([hidden]) [data-tmpl="box"]');
  assert.match(await page.textContent('#tmplm'), /Blank box and lid/); assert.match(await page.textContent('#tmplm'), /Raspberry Pi Zero 2 W enclosure/); assert.ok(await page.$('#tmplm [data-tmpl="pcb-enclosure"]'));
  await page.click('#tmplm [data-tmpl="box"]'); await page.waitForSelector('#wizard[open]');
  const wz = await page.textContent('#wizard'); assert.match(wz, /Blank box and lid/); assert.match(wz, /not designed around a board/, T + ': the wizard says what it is'); assert.ok(!/New enclosure/.test(wz));
  // the outside size comes first, the result follows as it is typed, and the board, the walls and the lid are folded away
  assert.deepEqual(await page.locator('#wouter label span').allTextContents(), ['Length', 'Width', 'Height']); const size = page.locator('#wouter input'), was0 = await size.first().inputValue();
  assert.equal(await page.locator('#wizard details[open]').count(), 0, T + ': the rest is folded'); await size.first().fill('100'); assert.match(await page.textContent('#wresult'), /^100\D.* outside with the lid on, 96\D.* inside\.$/, T + ': the result is live');
  await size.first().fill(was0); for (const s of await page.locator('#wizard summary').all()) await s.click();
  assert.ok((await page.locator('#wizard .wgrid input').count()) >= 15, T + ': the wizard keeps its fields'); assert.ok(await page.locator('#wizard .port').count() >= 1, T + ': and its wall cutouts');
  // a size that cannot make a box is refused in the dialog, with the reason
  { const pilot = page.locator('#wizard .wgrid label', { hasText: 'Screw pilot' }).locator('input'), was = await pilot.inputValue();
    await pilot.fill('30'); assert.ok(await page.locator('#wizard [data-wizard-problem]').count() >= 1, T + ': the reason shows'); assert.equal(await page.isDisabled('#wgo'), true, T + ': Make box waits');
    await pilot.fill(was); assert.equal(await page.locator('#wizard [data-wizard-problem]').count(), 0); assert.equal(await page.isDisabled('#wgo'), false); }
  await page.click('#wgo'); await page.waitForFunction(() => window.__af.S.project.features.length > 0, null, { timeout: 30000 });
  if (!touch) {
    // the inspector: a new name reaches the loads on the body; every length field names its unit; the weight says its density is assumed
    await page.evaluate(() => { [...document.querySelectorAll('#p-layers .row.grp')].find((r) => /Lid/.test(r.textContent)).click(); });
    assert.match(await page.textContent('#insp'), /weight[^]*g\/cm³, assumed: no material is set/, T + ': the density is said'); assert.match(await page.textContent('#stats'), /Weights assume/);
    await page.evaluate(() => { window.__af.S.project.analysis.conditions.heat = [{ id: 'h1', target: { body: 'Lid' }, power_W: 1 }]; });
    const nm = page.locator('#insp .fld', { hasText: 'name' }).locator('input').first(); await nm.fill('Cover'); await nm.press('Enter');
    await page.waitForFunction(() => window.__af.S.result.bodies.some((x) => x.name === 'Cover')); assert.equal(await page.evaluate(() => window.__af.S.project.analysis.conditions.heat[0].target.body), 'Cover', T + ': the heat follows the name');
    await page.evaluate(() => { [...document.querySelectorAll('#p-layers .row:not(.grp)')][0].click(); });
    await page.waitForFunction(() => [...document.querySelectorAll('#insp .fld .un')].some((e) => /mm/.test(e.textContent)), null, { timeout: 5000 });
  }
  assert.equal(await page.evaluate(() => !!document.querySelector('dialog.confirm[open]')), false, T + ': an empty project is replaced without asking');
  assert.equal(await cardShown(page), false, T + ': the card is gone once there is a box');
  await page.close(); await ctx.close();
  ({ ctx, page } = await open(vp, touch, '?start=box'));
  assert.ok((await proj(page)).f > 0 && !(await cardShown(page)), T + ': ?start=box opens the box and lid as before'); await page.close(); await ctx.close();
}

// ───── 7. offline: the empty start opens from the device and the example works with no network
{
  const { ctx, page } = await open(DESK, false);
  await page.waitForFunction(() => window.__af.offline.state.phase === 'ready' && !!navigator.serviceWorker.controller, null, { timeout: 180000 });
  await page.waitForSelector('#offtoast[data-mode=first]:not([hidden])', { timeout: 5000 }).catch(() => {});
  await noOverlap(page, 'desktop with the first-run note');
  await ctx.setOffline(true); await page.reload(); await ready(page);
  assert.ok(await cardShown(page), 'offline: the empty start opens'); assert.equal(await page.evaluate(() => navigator.onLine), false);
  await page.click('#sc-example'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1 && !!window.__af.view.asmBox(), null, { timeout: 30000 });
  assert.equal(await cardShown(page), false); await page.close(); await ctx.close();
  const ph = await open(PHONE, true);
  await ph.page.waitForFunction(() => window.__af.offline.state.phase === 'ready' && !!navigator.serviceWorker.controller, null, { timeout: 180000 });
  await ph.page.waitForSelector('#offtoast[data-mode=first]:not([hidden])', { timeout: 5000 }).catch(() => {});
  await noOverlap(ph.page, 'phone with the first-run note'); await ph.page.close(); await ph.ctx.close();
}

await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors');
assert.deepEqual(foreign, [], 'no request beyond the app\'s own origin');
console.log('test_ui_newproject: ok');
