// The two client demos, end to end in a browser, with the model mocked at the network layer (no key, no cost). Synthetic STEP files only.
//   A. a board with no enclosure: import > prompt for an enclosure > heat analysis through a prompt
//   B. a board that came in a case: import > the case is recognised > prompt for a more compact one (compared with the original)
//      > refine in a loop against the thermal limits > heat with parameters set by a prompt
// Needs Playwright (skips without it):  PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_demo.mjs
// SHOTS=<dir> saves screenshots. The B-rep kernel loads on first build, so this takes a few minutes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_demo: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticAssemblyStep, syntheticWithCaseStep } = await import('./tools/synth-assembly.mjs');
const stepA = Buffer.from(await syntheticAssemblyStep(R)), stepB = Buffer.from(await syntheticWithCaseStep(R));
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
let queue = [], asked = [];
async function fresh(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob|https:\/\/api\.anthropic\.com)/.test(r.url())) nets.push(r.url()); });
  await page.route('https://api.anthropic.com/**', (route) => {
    asked.push(route.request().postDataJSON());
    const r = queue.length > 1 ? queue.shift() : queue[0] || { explanation: 'nothing to do', ops: [] };
    route.fulfill({ json: { content: [{ type: 'text', text: JSON.stringify(r) }], usage: { input_tokens: 900, output_tokens: 80 } } });
  });
  await page.addInitScript(() => { localStorage.setItem('af.cfg', JSON.stringify({ provider: 'anthropic', base: '', model: 'm', key: 'test-key' })); localStorage.setItem('af.reviewAI', '0'); }); // the replies below are queued for the prompts; the import review (one call per import) is driven in test_ui_review.mjs
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  return page;
}
// screenshots are evidence, not checks: software GL can be slow while an overlay is drawn, so a slow one is skipped, never fatal
const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png'), timeout: 90000 }).catch((e) => console.log('screenshot skipped:', n, String(e.message).split('\n')[0])); };
const importAsm = async (page, name, buf) => {
  await page.click('#imp'); await page.click('#impasm');
  await page.setInputFiles('#file', { name, mimeType: 'application/step', buffer: buf });
  await page.waitForSelector('#design-enc', { timeout: 30000 });
};
const ask = async (page, text, replies) => { queue = replies; await page.waitForFunction(() => !window.__af.S.busy, null, { timeout: 240000 }); /* a send while the last request (and its exact check) is still running is refused, with a message */ await page.fill('#ask', text); await page.click('#send'); };
const hasShell = (page) => page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.some((b) => b.name === 'Shell') && window.__af.S.result.status && Object.values(window.__af.S.result.status).every((s) => s.ok !== false), null, { timeout: 240000 });
const desk = { width: 1440, height: 900 };

// ───── A. no enclosure
let page = await fresh(desk);
assert.equal(await page.evaluate(() => window.__af.S.project.features.length > 0), true, 'the starter design is there before the import');
await importAsm(page, 'sensor-board-rev-b.step', stepA);
let st = await page.evaluate(() => { const P = window.__af.S.project, a = Object.values(P.assets)[0]; return { features: P.features.length, tags: a.parts.map((p) => p.tag), name: P.name, orient: a.orient }; });
assert.equal(st.features, 0, 'the board starts its own design: the starter box is gone');
assert.deepEqual(st.tags, ['board', 'component', 'component', 'component']); assert.equal(st.name, 'sensor-board-rev-b');
assert.match(await page.getAttribute('#ask', 'placeholder'), /Design around this board/);
assert.match(await page.textContent('#reply'), /Read sensor-board-rev-b: 4 solids, board found, 3 parts to wrap\./); // r18 Q7: the headline names the solids and the board
assert.ok(await page.isVisible('#design-enc'), 'the design controls are on top, not below a long list');
await shot(page, 'demo-A1-imported');
await ask(page, 'design a compact enclosure around this board, 1.5 mm space, cell pattern, the board dissipates 3 W', [{ explanation: 'Fitted enclosure, 1.5 mm space, cell pattern.', ops: [{ op: 'design_enclosure', style: 'cell', clearance: 1.5, power_W: 3 }] }]);
await hasShell(page);
assert.match(JSON.stringify(asked[0]), /design_enclosure/, 'the model is told about the op');
assert.match(JSON.stringify(asked[0]), /M3_NUT_1/, 'and sees the solids of the board');
await shot(page, 'demo-A2-designed');
// a prompt that asks for the analysis runs it and reports numbers; the model's claim alone does nothing
await ask(page, 'run the thermal analysis', [{ explanation: 'Running the heat estimate.', ops: [], run: 'thermal' }]);
await page.waitForFunction(() => window.__af.analyze.state.result, null, { timeout: 120000 });
await page.waitForFunction(() => /An estimate, not a validated result/.test(document.querySelector('#reply').textContent), null, { timeout: 30000 });
assert.ok(await page.isVisible('#an-result [data-verdict]'), 'a verdict against the limits, in words');
await shot(page, 'demo-A3-thermal');
await ask(page, 'what do you think', [{ explanation: 'Looks fine.', ops: [] }]);
await page.waitForFunction(() => /Looks fine/.test(document.querySelector('#reply').textContent));
assert.equal(await page.evaluate(() => window.__af.analyze.state.running), false, 'no "run" field: nothing runs');
await page.close();

// ───── B. a board in a case
page = await fresh(desk);
await importAsm(page, 'sensor-in-case.step', stepB);
st = await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].parts.map((p) => [p.name.slice(0, 9), p.tag]));
assert.deepEqual(st.map((x) => x[1]), ['board', 'component', 'component', 'component', 'case', 'case'], JSON.stringify(st));
assert.match(await page.textContent('#reply'), /board found, 3 parts to wrap, old case 2\./); // r18 Q7: the old case is named in the headline
assert.ok(await page.$('#p-layers .asmrow .sw.t-case'), 'the case is tagged and marked');
await shot(page, 'demo-B1-imported');
await ask(page, 'make it a lot more compact with a cell pattern, the board is 4 W', [{ explanation: 'Much tighter.', ops: [{ op: 'design_enclosure', style: 'cell', clearance: 0.6, wall: 1.2, power_W: 4 }] }]);
await hasShell(page);
assert.match(JSON.stringify(asked.at(-1)), /original_case/, 'the model is told what the board came in');
await page.waitForSelector('#asm-compare');
const cmp = await page.textContent('#asm-compare');
assert.match(cmp, /70 × 26 × 46/); assert.match(cmp, /-\d+% volume/); assert.match(cmp, /plastic/);
const pc = +cmp.match(/plastic.*?(-\d+)%/s)[1]; assert.ok(pc < -20, 'clearly less plastic than the original case: ' + pc + '%');
await shot(page, 'demo-B2-compact');
// refine in a loop: round 1 is too hot (a hard check), round 2 fixes it; approve
await page.click('#reply .rc-det'); await page.click('#reply [data-act=refine]'); // the other next steps sit behind the card's details
await page.waitForSelector('#p-loop textarea');
assert.match(await page.inputValue('#p-loop textarea'), /more compact/);
queue = [{ explanation: 'Even tighter.', ops: [{ op: 'design_enclosure', clearance: 0.4, wall: 1.2 }] }, { explanation: 'Back to 0.6 mm space (the connector overlapped the wall at 0.4) and less power on the board.', ops: [{ op: 'design_enclosure', clearance: 0.6 }, { op: 'set_condition', list: 'heat', item: { id: 'board', target: { pcb: 'BOARD' }, power_W: 0.4 } }] }];
await page.click('#p-loop .btn:has-text("Run loop")');
await page.waitForSelector('#p-loop .approval:not([hidden])', { timeout: 420000 });
const rounds = await page.$$eval('#p-loop .trace .round', (r) => r.map((x) => x.textContent));
assert.ok(rounds.length >= 2, 'the loop iterated: ' + rounds.length);
assert.match(rounds[0], /checks fail/); assert.match(rounds[0], /Hottest part/); assert.match(rounds[0], /overlaps material/, 'round 1: too hot, and the connector pokes through at 0.4 mm'); assert.match(rounds.at(-1), /checks pass/);
await shot(page, 'demo-B3-loop');
await page.click('#p-loop .approval .btn:has-text("Approve")');
await page.waitForSelector('#p-loop .afterline:not([hidden])');
// thermal with parameters defined by a prompt
await page.evaluate(() => document.querySelector('#pt-design').click()); await page.waitForFunction(() => document.body.dataset.page === 'design'); if (await page.isVisible('#left.show')) await page.click('#left .sheet-close'); // the prompt belongs to the Model page; the Loops page hides it
await ask(page, 'run thermal at 40 C ambient with 0.4 W on the board', [{ explanation: 'Ambient 40 C, run.', ops: [{ op: 'set_ambient', ambient: { temperature_K: 313.15 } }], run: 'thermal' }]);
await page.waitForFunction(() => window.__af.S.project.analysis.conditions.ambient.temperature_K === 313.15, null, { timeout: 60000 });
await page.waitForSelector('#an-result [data-verdict]', { state: 'visible', timeout: 120000 }); // the pane switches to Analyze and shows the verdict
await page.waitForFunction(() => /An estimate, not a validated result/.test(document.querySelector('#reply').textContent), null, { timeout: 60000 });
await shot(page, 'demo-B4-thermal');
await page.close();

// ───── phone: the button path works and the result is not hidden behind the sheet
page = await fresh({ width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await page.tap('#hmore'); await page.tap('#imp'); await page.tap('#impasm');
await page.setInputFiles('#file', { name: 'sensor-in-case.step', mimeType: 'application/step', buffer: stepB });
await page.waitForSelector('#design-enc', { state: 'attached', timeout: 30000 });
// on a phone the import leaves the sheet closed (the model fills the view; round 15 Q7/Q10): the reply card's Parts chip opens it
assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), false, 'the import leaves the sheet closed on a phone');
await page.waitForSelector('#reply [data-act="parts"]', { timeout: 30000 }); await page.tap('#reply [data-act="parts"]');
await page.waitForSelector('#design-enc', { timeout: 5000 });
await shot(page, 'demo-P1-imported');
await page.fill('#d-clr', '0.6'); await page.tap('#design-enc');
await hasShell(page);
assert.equal(await page.evaluate(() => document.querySelector('#left').classList.contains('show')), false, 'the sheet gives way so the result and the next steps show');
assert.ok(await page.isVisible('#reply [data-an=thermal]'));
await shot(page, 'demo-P2-designed');
await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors'); assert.deepEqual(nets, [], 'no requests beyond the app origin and the model endpoint');
console.log('ok test_ui_demo: both demos, the loop, thermal by prompt, phone');
