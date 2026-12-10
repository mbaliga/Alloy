// Browser test for the import review (Playwright), part of `npm test`. It needs a browser:
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_review.mjs
// Without Playwright it says so and skips (exit 0). The device is the synthetic look-alike (tools/synth-device.mjs, built here; never a real model).
// The model is MOCKED: a fake Anthropic-style endpoint served by this test on the app's own origin (no request leaves the machine).
// Desktop 1440x900 and phone 390x844 (touch):
//   - import the look-alike: "Reviewing the model…" with Cancel, then the card: the comparison, Suggested roles (accept one family), the quick-links
//     (tap "Slimmer body": a design whose row "Every kept part is inside" passes);
//   - a re-import while the review runs cancels it (the late answer never shows); the Settings toggle off makes no call; offline makes no call;
//   - a STEP imported as a model, "make a smaller enclosure", the mocked AI answers with a body too short for the device: the reply fails honestly
//     and the scorecard row says so;
//   - the same with a shell 0.4 times the device on every axis (inside the device box): checked, and fails saying where;
//   - a body below the bed says "below the bed" with Drop to bed (one undoable op, a real click or tap); too big says "too big for the print bed".
// SHOTS=<dir> saves screenshots.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_review: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });

const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticDeviceStep } = await import('./tools/synth-device.mjs');
const step = Buffer.from(await syntheticDeviceStep(R, { smalls: 40 }));

// the fake provider: review calls (their system prompt) get a review; prompt calls get the body the test set (too short for the device)
const mock = { calls: [], delay: 0, shell: null, shellReady: false, n: 0 };
const REVIEW = (n) => JSON.stringify({
  comparison: `Call ${n}: the parts take 41.5 x 13.9 x 25 mm inside a 62 x 32 x 40 mm old case.`,
  claims: [{ text: 'Most room is wasted along x.', numbers: ['old_case.clearance_mm.-x'] }],
  roles: [{ family: 'n:flexpart', role: 'sticks', why: 'a flex tail' }, { family: 'n:nothing', role: 'out' }],
  quick_links: [{ label: 'Slimmer body', ops: [{ op: 'design_enclosure', fit: 'tight' }] }, { label: 'Organic shell', ops: [{ op: 'design_enclosure', style: 'organic', fit: 'tight' }] }, { label: 'Broken', ops: [{ op: 'nope' }] }, { label: 'Heat check', ops: [{ op: 'design_enclosure' }], run: 'thermal' }],
});
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  if (q.method === 'POST' && q.url.startsWith('/mock/v1/messages')) {
    let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => {
      const j = JSON.parse(body), review = /^You review an imported device/.test(j.system || ''), n = ++mock.n;
      mock.calls.push({ review, max_tokens: j.max_tokens, size: body.length, text: JSON.stringify(j.messages) });
      const answer = () => { const text = review ? REVIEW(n) : JSON.stringify({ explanation: 'Designed a smaller organic shell.', ops: [{ op: 'add_feature', feature: { type: 'box', name: 'Organic shell', body: 'Shell', size: mock.shell.size.map(String), radius: '3', pos: mock.shell.pos.map(String), anchor: 'center' } }] }); s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } })); };
      const ready = (t) => (review || mock.shellReady || t > 200 ? answer() : setTimeout(() => ready(t + 1), 50)); // a prompt call waits until the test knows where the device is
      setTimeout(() => ready(0), review ? mock.delay : 0);
    });
    return;
  }
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [], nets = [];
const reply = (page) => page.evaluate(() => (document.querySelector('#reply') || {}).textContent || '');
const waitReply = async (page, re, ms = 120000) => { try { await page.waitForFunction((src) => new RegExp(src).test((document.querySelector('#reply') || {}).textContent || ''), re.source, { timeout: ms }); } catch (e) { throw new Error(`waiting for ${re}: the reply says "${(await reply(page)).slice(0, 400)}"`); } };
const press = async (page, sel, touch) => { await page.locator(sel).first().scrollIntoViewIfNeeded(); if (touch) await page.tap(sel); else await page.click(sel); };
const confirmIfAsked = async (page) => { for (let i = 0; i < 30; i++) { if (await page.evaluate(() => { const b = document.querySelector('dialog.confirm[open] [data-act=confirm]'); if (b) b.click(); return !!b; })) return; await page.waitForTimeout(100); } };
const importAsm = async (page, name = 'device-rev-B.step') => { await page.evaluate(() => { window.__af.S.asmPending = true; }); await page.setInputFiles('#file', { name, mimeType: 'application/step', buffer: step }); await confirmIfAsked(page); }; // a second import asks before it replaces the design
const openDetails = async (page, touch) => { if (await page.evaluate(() => { const b = document.querySelector('#reply .rc-body'); return !b || b.hidden; })) await press(page, '#reply .rc-det', touch); await page.waitForSelector('#reply #review-roles', { state: 'visible' }); };

async function run(label, ctx, touch) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(label + ': ' + e.message)); page.on('dialog', (d) => d.accept());
  if (process.env.DEBUG) { page.on('crash', () => console.log('CRASH')); page.on('close', () => console.log('CLOSE')); page.on('console', (m) => console.log('console', m.type(), m.text().slice(0, 200))); }
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.addInitScript((base) => { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('af.cfg', JSON.stringify({ provider: 'anthropic', base, model: 'mock-model', key: 'test-key' })); sessionStorage.setItem('seeded', '1'); } }, url + 'mock');
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.evaluate(() => window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }));

  // 1. a re-import while the review runs cancels it: the first answer is slow, the second lands
  mock.calls.length = 0; mock.delay = 4000;
  await importAsm(page);
  await waitReply(page, /Reviewing the model…/, 90000);
  assert.ok(await page.evaluate(() => !!document.querySelector('#reply [data-act=review-cancel]')), label + ': Cancel is offered');
  { // r16 Q10: the status and Cancel are whole and under the finger while the review runs (on a phone they lead the row; the chip row never clips them)
    const w = await page.evaluate(() => { const box = document.querySelector('#reply'), b = box.getBoundingClientRect(), whole = (e) => { const r = e.getBoundingClientRect(); for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const q = p.getBoundingClientRect(), cs = getComputedStyle(p); if (cs.overflowX !== 'visible' && (r.left < q.left - 0.5 || r.right > q.right + 0.5)) return false; } return r.left >= 0 && r.right <= innerWidth && r.width > 0; };
      const st = document.querySelector('#review-status'), c = document.querySelector('[data-act=review-cancel]'), cr = c.getBoundingClientRect(), e = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
      return { status: whole(st) && st.scrollWidth <= st.clientWidth + 1, cancel: whole(c), hit: !!e && (e === c || c.contains(e)), top: b.top, H: innerHeight, h: cr.height }; });
    assert.ok(w.status && w.cancel && w.hit, label + ': the review status and Cancel are whole and Cancel is under the finger: ' + JSON.stringify(w));
    if (touch) assert.ok(w.top >= w.H * 0.75 + 4 - 0.5 && w.h >= 43.5, label + ': the reviewing card stays below 75 % and Cancel is 44 px: ' + JSON.stringify(w));
  }
  const first = mock.n;
  mock.delay = 300; await importAsm(page);
  await waitReply(page, new RegExp(`Call ${first + 1}: the parts take`), 90000);
  await page.waitForTimeout(4500); // the first answer arrives now and must not show
  assert.doesNotMatch(await reply(page), new RegExp(`Call ${first}:`), label + ': the cancelled review never shows');
  assert.equal(mock.calls.filter((c) => c.review).length, 2, label + ': one call per import');
  for (const c of mock.calls) { assert.equal(c.max_tokens, 1200, 'bounded answer'); assert.ok(!/stepB64|ISO-10303/.test(c.text), label + ': no STEP bytes are sent'); assert.ok(c.size < 400000, 'small request: ' + c.size); }
  // 2. the card: comparison, the dropped link said, Suggested roles with Accept, quick-links
  const txt = await reply(page);
  assert.match(txt, /1 suggested quick-link dropped: it failed the check\./); assert.match(txt, /Most room is wasted along x\. \(from old_case\.clearance_mm\.-x\)/);
  assert.match(txt, /Reviewed by Anthropic: a numbers summary and small images was sent, no geometry\./);
  const chips = await page.evaluate(() => [...document.querySelectorAll('#review-links [data-link]')].map((b) => b.textContent));
  assert.deepEqual(chips, ['Slimmer body', 'Organic shell', 'Heat check'], label + ': the checked quick-links');
  await openDetails(page, touch);
  await press(page, '#review-roles summary', touch);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#review-roles .rvrole').length), 1, label + ': one suggested role (the unknown family is dropped)');
  const roleBefore = await page.evaluate(() => { const a = Object.values(window.__af.S.project.assets)[0]; return a.parts.find((p) => p.name === 'FLEXPART_2').role; });
  assert.equal(roleBefore, 'inside', label + ': never applied silently');
  if (shots) await page.screenshot({ path: path.join(shots, `review-${label}-card.png`) });
  await press(page, '#review-roles [data-accept="n:flexpart"]', touch);
  await page.waitForFunction(() => { const a = Object.values(window.__af.S.project.assets)[0]; return a.parts.find((p) => p.name === 'FLEXPART_2').role === 'sticks'; });
  assert.equal(await page.textContent('#review-roles [data-accept="n:flexpart"]'), 'Accepted');
  // 3. "Slimmer body": one undoable design; every kept part is inside
  const undo0 = await page.evaluate(() => window.__af.S.undo.length);
  await press(page, '#review-links [data-act=slimmer-body]', touch);
  await waitReply(page, /Wrapped \d+ parts/, 150000);
  const sc = await page.evaluate(async () => { const A = window.__af; const c = await A.S.result.check({}); const f = A.S.project.features.find((x) => x.type === 'enclosure'); return { row: c.checks.find((k) => /Every kept part is inside/.test(k.label)), level: f.spec.compact.level, undo: A.S.undo.length }; });
  assert.ok(sc.row && sc.row.pass, label + ': ' + JSON.stringify(sc.row)); assert.equal(sc.level, 1); assert.equal(sc.undo, undo0 + 1, label + ': one commit');
  if (shots) await page.screenshot({ path: path.join(shots, `review-${label}-slim.png`) });

  // 4. Settings toggle off: no call on import; the rules card says why
  if (touch) await page.evaluate(() => document.querySelector('#gear').click()); else await page.click('#gear');
  await page.waitForSelector('#settings[open]');
  assert.equal(await page.evaluate(() => document.querySelector('#s-review').checked), true, label + ': on by default with a key');
  assert.match(await page.getAttribute('#s-review-tip', 'title'), /numbers summary and small images/);
  await page.evaluate(() => { document.querySelector('#s-review').checked = false; document.querySelector('#sclose').click(); });
  let n0 = mock.calls.length; await importAsm(page);
  await waitReply(page, /AI review of new imports is off in Settings/, 90000);
  assert.equal(mock.calls.length, n0, label + ': no call with the toggle off');
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('#import-chips [data-link]')].map((b) => b.textContent).includes('Slimmer body')), label + ': the rules quick-links');
  // on demand from the panel: one call
  if (touch) await page.evaluate(() => window.__af.S.pane !== 'layers' && document.querySelector('#left [data-pane=layers]') && document.querySelector('#left [data-pane=layers]').click()); else await page.click('#left [data-pane=layers]');
  await page.waitForSelector('#asm-review', { state: 'attached' });
  await page.evaluate(() => document.querySelector('#asm-review').click());
  await waitReply(page, /Call \d+: the parts take/, 60000); assert.equal(mock.calls.length, n0 + 1, label + ': Review this model makes one call');
  // Sort parts with the model: the roles alone
  await page.evaluate(() => document.querySelector('#asm-sort').click());
  await waitReply(page, /The model suggests \d+ role change/, 60000);
  // 5. offline: no call, said plainly
  await page.evaluate(() => { localStorage.setItem('af.reviewAI', '1'); Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); });
  n0 = mock.calls.length; await importAsm(page);
  await waitReply(page, /Offline: no model call was made/, 90000);
  assert.equal(mock.calls.length, n0, label + ': no call offline');
  await page.evaluate(() => { delete navigator.onLine; });
  await page.close();
}

async function modelPath(label, ctx, touch) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(label + ': ' + e.message)); page.on('dialog', (d) => d.accept());
  await page.addInitScript((base) => { localStorage.clear(); localStorage.setItem('af.cfg', JSON.stringify({ provider: 'anthropic', base, model: 'mock-model', key: 'test-key' })); }, url + 'mock');
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  await page.evaluate(() => window.__af.commit({ ...window.__af.S.project, features: [], bodies: {} }));
  mock.delay = 0;
  await page.setInputFiles('#file', { name: 'device-model.step', mimeType: 'application/step', buffer: step }); // Import > Model
  await waitReply(page, /Call \d+:|Imported device-model/, 90000);
  assert.equal(await page.evaluate(() => Object.values(window.__af.S.project.assets)[0].kind || 'model'), 'model');
  // the mocked AI will answer with a box shorter than the device along its length
  await page.evaluate(() => { localStorage.setItem('af.reviewAI', '0'); });
  const n0 = mock.calls.length;
  // the conversion happens before the call: once it is an assembly, the mock gets the device box (a body 40 % shorter along the device's length)
  mock.shell = { pos: [0, 0, 0], size: [1, 1, 1] }; mock.shellReady = false;
  const watch = (async () => { for (let i = 0; i < 900; i++) { const b = await page.evaluate(() => (Object.values(window.__af.S.project.assets).some((a) => a.kind === 'assembly') ? window.__af.view.asmBox() : null)); if (b) { const c = b.min.map((v, k) => (v + b.max[k]) / 2), sz = b.max.map((v, k) => v - b.min[k]), L = sz.indexOf(Math.max(...sz)); mock.shell = { pos: c, size: sz.map((v, k) => (k === L ? v * 0.6 : v + 6)) }; mock.shellReady = true; return; } await page.waitForTimeout(50); } })();
  const asked = page.evaluate(() => window.__af.ask('make a smaller enclosure'));
  await watch; await asked;
  await waitReply(page, /The new body does not contain the device/, 120000);
  const txt = await reply(page);
  // r16 Q10 (changed on purpose): the failure leads the headline on every viewport; the conversion sentence follows behind DETAILS
  assert.match(await page.evaluate(() => document.querySelector('#reply .txt:not(.note) span').textContent), /^✕ The new body does not contain the device/, label + ': the failure is the headline');
  assert.equal(await page.getAttribute('#reply', 'data-problem'), '1', label + ': the card is a problem card (it never shrinks by itself)');
  assert.match(txt, /Read device-model as an assembly of 59 solids to design around it\./, label + ': the conversion is said in one sentence');
  if (touch) { const t = await page.evaluate(() => document.querySelector('#reply').getBoundingClientRect().top); assert.ok(t >= 844 * 0.75 + 4 - 0.5, label + ': the failure card stays below 75 %: ' + t); }
  assert.match(txt, /sampled points of .* are outside[\s\S]*it reaches [\d.]+ mm past [+-]x/i, label + ': where it fails (r16: the failure leads the headline, so its parenthesis "it reaches …" moves behind DETAILS as the next sentence)');
  assert.doesNotMatch(txt.split('Undo')[0], /Designed a smaller organic shell/, label + ': no "Designed…" for a body that does not contain the device');
  assert.equal(mock.calls.filter((c) => !c.review).length - mock.calls.slice(0, n0).filter((c) => !c.review).length, 1, 'one prompt call');
  const ai = JSON.parse(mock.calls.filter((c) => !c.review).pop().text)[0].content;
  assert.match(typeof ai === 'string' ? ai : JSON.stringify(ai), /kept_envelope_mm/, 'the AI sees the device sizes');
  const row = await page.evaluate(async () => { for (let i = 0; i < 100; i++) { const c = window.__af.S.card; if (c && c.res) return c.res.checks.find((k) => k.id === 'contain'); await new Promise((r) => setTimeout(r, 100)); } return null; });
  assert.ok(row && row.pass === false && /outside/.test(row.detail), label + ': the scorecard row fails: ' + JSON.stringify(row));
  if (shots) await page.screenshot({ path: path.join(shots, `review-${label}-model.png`) });
  // round 14 Q10: a shell 0.4 times the device on EVERY axis (centred, so its box sits inside the device box) is checked too, and fails saying where
  await page.evaluate(() => document.querySelector('#undo').click());
  await page.waitForFunction(() => !window.__af.S.project.features.some((f) => f.name === 'Organic shell'), null, { timeout: 20000 });
  { const b = await page.evaluate(() => window.__af.view.asmBox()), c = b.min.map((v, k) => (v + b.max[k]) / 2), sz = b.max.map((v, k) => v - b.min[k]); mock.shell = { pos: c, size: sz.map((v) => v * 0.4) }; }
  await page.evaluate(() => { window.__af.S.card = null; return window.__af.ask('make an even smaller shell'); });
  await waitReply(page, /The new body does not contain the device/, 120000);
  assert.match(await reply(page), /are outside[\s\S]*reaches [\d.]+ mm past [+-][xyz]/i, label + ': the 0.4-scale shell fails and says where it falls short');
  const row4 = await page.evaluate(async () => { for (let i = 0; i < 100; i++) { const c = window.__af.S.card; if (c && c.res) return c.res.checks.find((k) => k.id === 'contain'); await new Promise((r) => setTimeout(r, 100)); } return null; });
  assert.ok(row4 && row4.pass === false, label + ': the 0.4-scale scorecard row fails: ' + JSON.stringify(row4));

  // the bed: a body below the bed says so, with Drop to bed; too big says too big
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.features = [{ id: 'b1', type: 'box', name: 'Block', body: 'Block', op: 'add', size: ['20', '20', '10'], radius: '0', edges: 'vertical', anchor: 'center', pos: ['0', '0', '0'], rot: ['0', '0', '0'] }]; P.assets = {}; P.pcb = undefined; A.commit(P); });
  await page.waitForFunction(() => /below the bed/.test((document.querySelector('#stats') || {}).textContent || ''), null, { timeout: 20000 });
  assert.doesNotMatch(await page.textContent('#stats'), /too big/, label + ': below the bed is not "too big"');
  // a real click (desktop) or a real tap (phone) on the chip: it must be the element under the pointer (the readout around it lets events through)
  const hitChip = await page.evaluate(() => { const b = document.querySelector('#stats [data-act=drop-to-bed]'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { hit: !!e && b.contains(e), h: r.height, pe: getComputedStyle(b).pointerEvents }; });
  assert.ok(hitChip.hit && hitChip.pe === 'auto', label + ': Drop to bed is the element under the pointer: ' + JSON.stringify(hitChip));
  if (touch) assert.ok(hitChip.h >= 44 - 0.5, label + ': Drop to bed is a 44 px touch target: ' + hitChip.h);
  if (touch) await page.tap('#stats [data-act=drop-to-bed]'); else await page.click('#stats [data-act=drop-to-bed]');
  await page.waitForFunction(() => !/below the bed/.test(document.querySelector('#stats').textContent) && window.__af.S.result.bodies[0].bbox.min[2] > -1e-3, null, { timeout: 20000 });
  assert.match(await reply(page), /Dropped Block to the bed/);
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.settings.printVolume = [15, 15, 15]; A.commit(P); });
  await page.waitForFunction(() => /too big for the print bed/.test(document.querySelector('#stats').textContent), null, { timeout: 20000 });
  assert.equal(await page.evaluate(() => !!document.querySelector('#stats [data-act=drop-to-bed]')), false, label + ': nothing to drop when it is too big');
  await page.close();
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  if (process.env.ONLY !== 'phone') { const c = await browser.newContext({ viewport: { width: 1440, height: 900 } }); await run('desktop', c, false); await modelPath('desktop', c, false); await c.close(); }
  if (process.env.ONLY !== 'desktop') { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }); await run('phone', c, true); await modelPath('phone', c, true); await c.close(); }
} finally { await browser.close(); srv.close(); }
assert.deepEqual(errors, [], 'no page errors');
assert.deepEqual(nets, [], 'no requests beyond the app origin');
console.log('ok test_ui_review: the review card (mocked model) with roles, checked quick-links, cancel, toggle and offline; the STEP model path fails honestly; the bed label and Drop to bed');
