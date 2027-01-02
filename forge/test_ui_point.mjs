// Browser test: point at a part or a spot and improve it, with NO AI model. Design an enclosure on the starter board by rules, select a
// connector (its layer row), see the one-tap actions under the focus chip, make its opening bigger, tap the shell top, add vents there,
// remove them again, get a specific message for what rules cannot do, a "Nothing changed" when nothing changed, the long-press / right-click
// "Improve this…" entry, and the same on a 390 px phone. Every change is a typed, undoable op.
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_point.mjs   (POINT_NO_BUILD=1 skips the build)
// Skips without Playwright. The B-rep kernel (22 MB wasm) loads on the first build, so this takes a minute or two.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_point: Playwright is not available.'); process.exit(0); }
if (!process.env.POINT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => { if (!/(set|release)PointerCapture/.test(e.message)) errors.push(e.message); }); // the camera controls capture a real pointer; the synthetic long-press below has none
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=pizero'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
assert.equal(await page.evaluate(() => window.__af.S.cfg.key), '', 'no model is configured');

const send = async (text) => { await page.fill('#ask', text); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send'); };
const built = (n = 1) => page.waitForFunction((n) => window.__af.S.result && window.__af.S.result.bodies.length >= 2 && window.__af.S.result.status && Object.values(window.__af.S.result.status).every((s) => s.ok !== undefined), n, { timeout: 120000 });
const reply = () => page.evaluate(() => document.querySelector('#reply').textContent);
const waitReply = async (re, t = 120000) => { try { await page.waitForFunction((src) => new RegExp(src, 'i').test(document.querySelector('#reply').textContent), re.source, { timeout: t }); } catch (e) { throw new Error(`waiting for ${re}: the reply says "${(await reply()).slice(0, 300)}"`); } };
const proj = () => page.evaluate(() => { const P = window.__af.S.project; return { pcb: P.pcb, feats: P.features.map((f) => ({ id: f.id, name: f.name, type: f.type, pos: f.pos, patN: f.patN, body: f.body })), wall: P.features.find((f) => f.type === 'enclosure')?.wall }; });
const vol = () => page.evaluate(() => window.__af.S.result.bodies.find((b) => b.name === 'Shell').volume);
const pickGuard = () => page.waitForTimeout(460); // a click within 450 ms of a pick in the view is swallowed on purpose (the ghost click of a tap, src/ask-focus.js): an idle page gets to the next press sooner than that
const settled = async () => { await page.waitForFunction(() => !document.querySelector('#reply').textContent.includes('Checking the fit'), null, { timeout: 120000 }); await page.waitForFunction(() => !window.__af.S.busy, null, { timeout: 120000 }); await page.waitForTimeout(400); };
const pickForAction = async ([x, y]) => {
  await page.mouse.click(x, y);
  // ask-focus.js suppresses clicks outside the viewport for 450 ms after a pick.
  const afterPick = await page.evaluate(() => performance.now());
  await page.waitForFunction((at) => performance.now() - at >= 450, afterPick);
};

// ───── (e) first use: the prompt says how to point, the two controls have their own visible names, no hover needed
const phFull = async () => page.evaluate(() => { const a = document.querySelector('#ask'); return a.dataset.full || a.placeholder; });
assert.match(await phFull(), /Tap a part, then say what|Design around this board|Tap a part, or refine|Describe your enclosure/, 'the placeholder says how to point: ' + await phFull());
await page.click('#spark'); await page.waitForSelector('#promptbar.open #pf-pick');
const pnames = await page.evaluate(() => ['#pf-pick', '#pf-sel'].map((q) => { const b = document.querySelector(q), r = b.getBoundingClientRect(); return { text: b.textContent.trim(), label: b.getAttribute('aria-label'), w: r.width, h: r.height }; }));
assert.deepEqual(pnames.map((x) => x.text), ['Point', 'Selected'], 'both controls have a visible text label, and they differ');
assert.ok(pnames.every((x) => x.w > 40 && x.label), 'visible and named');
assert.ok(await page.isVisible('#pf-how') && /Tap a part, then say what to change/.test(await page.textContent('#pf-how')), 'the first-use line is in the panel');
assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => /^pick$/i.test((b.dataset.lbl || b.textContent).trim())).length), 0, 'nothing else is called Pick');
if (shots) await page.screenshot({ path: path.join(shots, 'point-first-use.png') });
await page.click('#pclose');

// ───── (b)(d) before any enclosure: select a connector in Layers and just type: the selection is the focus; the answer is "Design an enclosure first" with a "Design one" chip
const usb0 = await page.evaluate(() => { const a = Object.entries(window.__af.S.project.assets)[0]; return { id: a[0], i: a[1].parts.findIndex((p) => p.name === 'USB_DATA') }; });
await page.click('[data-pane=layers]');
await page.click(`#p-layers .asmrow[data-asm="${usb0.id}"][data-part="${usb0.i}"] .nm`);
assert.ok(!(await page.evaluate(() => window.__af.S.focus)), 'nothing was set as the focus yet');
await send('make this opening bigger'); await waitReply(/Design an enclosure first/);
assert.equal(await page.evaluate(() => window.__af.S.focus && window.__af.S.focus.label), 'USB data', 'the selection was used as the focus');
assert.doesNotMatch(await reply(), /without an AI model/i);
assert.ok(await page.isVisible('#reply .rc-acts .chip:has-text("Design one")'), 'a Design one chip is visible in the reply');
assert.ok(await page.isVisible('#pf-chip') || await page.evaluate(() => document.querySelector('#promptbar').classList.contains('hasfocus')), 'the focus chip stays visible even with the panel folded');
if (shots) await page.screenshot({ path: path.join(shots, 'point-design-first.png') });
await page.click('#reply .rc-acts .chip:has-text("Design one")');
await waitReply(/Designed a fitted enclosure/); await built();
await page.waitForFunction(() => !/Checking|Thinking/.test(document.querySelector('#reply').textContent), null, { timeout: 60000 });
assert.ok(!(await page.evaluate(() => window.__af.S.focus)), 'a whole-case request clears the pointer');
assert.match(await reply(), /not about USB data/);
await page.evaluate(() => { window.__af.S.asmSel = null; });
// (e) the one-tap "Point at a part" chip lands on a working state: panel open, Pick on, the hint says what to tap
await page.waitForSelector('#reply [data-act=point]', { state: 'attached' });
await page.evaluate(() => document.querySelector('#reply [data-act=point]').click());
await page.waitForFunction(() => window.__af.S.focusPick === true, null, { timeout: 5000 });
assert.equal(await page.getAttribute('#pf-pick', 'aria-pressed'), 'true'); assert.ok(await page.isVisible('#promptbar.open #pf-hint'), 'the hint is visible'); assert.match(await page.textContent('#pf-hint'), /(Click|Tap) a part in the view/);
await page.click('#pf-pick'); assert.equal(await page.evaluate(() => window.__af.S.focusPick), false, 'tapping Point again cancels');
await page.click('#pclose');

// ───── design an enclosure by rules (no model), then point
await send('compact enclosure'); await built();
await page.waitForFunction(() => !/Checking|Thinking/.test(document.querySelector('#reply').textContent), null, { timeout: 60000 });
let P0 = await proj();
assert.deepEqual(P0.pcb.cutouts.filter((c) => /^port:/.test(c.name)).map((c) => c.name).sort(), ['port: CAMERA_CONNECTOR', 'port: MICRO_SD_SOCKET', 'port: MINI_HDMI', 'port: USB_DATA', 'port: USB_POWER'], 'an opening for each of the starter board\'s five edge connectors (the starter is the detailed Pi Zero-size board)');
assert.equal(P0.pcb.portOverrides, undefined, 'no overrides before anyone asks');
const v0 = await vol();

// a connector: its row in Layers, then the selection bar offers "Improve this…"
const usb = await page.evaluate(() => { const a = Object.entries(window.__af.S.project.assets)[0]; return { id: a[0], i: a[1].parts.findIndex((p) => p.name === 'USB_DATA') }; });
await page.click('[data-pane=layers]');
await page.click(`#p-layers .asmrow[data-asm="${usb.id}"][data-part="${usb.i}"] .nm`);
await page.waitForSelector('#selbar [data-act=improve]');
assert.match(await page.innerText('#selbar'), /USB_DATA/);
await page.click('#selbar [data-act=improve]');
await page.waitForSelector('#pf-chip:not([hidden])');
assert.equal(await page.textContent('#pf-name'), 'USB data connector', 'the chip says what was picked in plain words');
assert.equal(await page.evaluate(() => window.__af.S.focus.kind), 'part');
const labels = await page.$$eval('#pf-acts .pact', (b) => b.map((x) => x.textContent));
for (const want of ['Bigger opening', 'Smaller opening', 'Move up', 'Move down', 'Move left', 'Move right', 'Remove opening', 'More room', 'Less room', 'Add vents over it']) assert.ok(labels.includes(want), 'chip: ' + want + ' in ' + labels);
if (shots) await page.screenshot({ path: path.join(shots, 'point-part.png') });

// one tap: bigger opening. The cutout box grows by 0.5 mm on every side and the shell loses material there.
const box0 = P0.pcb.cutouts.find((c) => c.name === 'port: USB_DATA').box;
await page.click('#pf-acts .pact:has-text("bigger opening")');
await waitReply(/Opening for USB data connector: 0\.3 -> 0\.8 mm/); await settled();
let P1 = await proj(); const box1 = P1.pcb.cutouts.find((c) => c.name === 'port: USB_DATA').box;
assert.deepEqual(P1.pcb.portOverrides, { USB_DATA: { pad: 0.8 } });
assert.ok(Math.abs((box1[1] - box1[0]) - (box0[1] - box0[0] + 1)) < 0.02 && Math.abs((box1[3] - box1[2]) - (box0[3] - box0[2] + 1)) < 0.02, 'the opening grew by 0.5 mm per side: ' + box0 + ' -> ' + box1);
assert.match(await reply(), /Fit check/); 
const v1 = await vol(); assert.ok(v1 < v0 - 0.5, `the shell lost material at the opening: ${v0} -> ${v1}`);
assert.ok(await page.$('#reply button.lnk'), 'an Undo link (folded away while the prompt panel is open, by design)');
// typed words work the same, with a number
await page.fill('#ask', 'make the opening 1 mm wider'); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send');
await waitReply(/1 mm wider in total, half on each side[\s\S]*The opening is 10\.1 mm wide, 4\.6 mm high \(was 9\.1 by 4\.6 mm\)/); await settled();
// undo goes back one step
await page.evaluate(() => document.querySelector('#reply button.lnk').click()); await page.waitForFunction(() => document.querySelector('#reply').textContent.includes('Undone')); 
assert.deepEqual((await proj()).pcb.portOverrides, { USB_DATA: { pad: 0.8 } });
// move up: the opening moves, and we are told the connector did not
await page.click('#pf-acts .pact:has-text("move up")'); await waitReply(/Moved the opening for USB data connector 1 mm up/); await settled();
assert.deepEqual((await proj()).pcb.portOverrides.USB_DATA.shift, [0, 1, 0]);
assert.match(await reply(), /no longer covers it|did not move/);
// a redesign keeps what was asked for
await send('rugged'); await waitReply(/Designed a fitted enclosure/); await built(); await settled();
assert.deepEqual((await proj()).pcb.portOverrides.USB_DATA, { pad: 0.8, shift: [0, 1, 0] }, 'overrides survive design_enclosure');
// the whole-case request cleared the pointer (d); point at the connector again
assert.ok(!(await page.evaluate(() => window.__af.S.focus)), 'a whole-case request cleared the pointer');
await page.evaluate(() => { window.__af.S.asmSel = null; });
await page.click('[data-pane=layers]'); await page.click(`#p-layers .asmrow[data-asm="${usb.id}"][data-part="${usb.i}"] .nm`);
await page.waitForSelector('#selbar [data-act=improve]'); await page.click('#selbar [data-act=improve]'); await page.waitForSelector('#pf-chip:not([hidden])');
// "less room" when there is none to take away says so, and nothing changes
await page.click('#pf-acts .pact:has-text("less room")'); await waitReply(/has no extra room to take away/);
// what rules cannot do leads with the reason, names the focus and lists what can be done
await send('make it waterproof'); await waitReply(/Rules cannot read that request[\s\S]*About: USB data connector/);
assert.match(await reply(), /Try "bigger opening"/);
assert.equal((await proj()).pcb.portOverrides.USB_DATA.pad, 0.8, 'nothing was redesigned');
// "make" and "vents" no longer misfire: no redesign, no analysis
const n0 = await page.evaluate(() => window.__af.S.undo.length);
await send('make this part bigger'); await waitReply(/Opening for USB data connector/); await settled();
assert.ok(!/Designed a fitted enclosure|Running the/.test(await reply()));

// ───── a spot on the shell: tap it with Pick, then "add vents here"
await page.evaluate(() => window.__af.view.setView('right'));
await page.evaluate(() => window.__af.S.focus && 0);
await page.click('#pf-clear');
if (!(await page.isVisible('#pf-pick'))) await page.click('#spark'); // a reply with chips folds the panel
await page.click('#pf-pick');
const top = await page.evaluate(() => { const b = window.__af.S.result.bodies.find((x) => x.name === 'Shell'); return [-4.6, 8, b.bbox.max[2]]; }); // the face the Right view of a case looks at (+z), clear of the openings (all on the sides and ends)
const at = await page.evaluate((p) => window.__af.view.toScreen(p), top);
const hit = await page.evaluate((a) => window.__af.view.pickAt(a[0], a[1]), at);
assert.ok(hit && hit.body === 'Shell' && hit.normal[2] > 0.9, 'the view hits the top of the shell: ' + JSON.stringify(hit));
await pickForAction(at);
await page.waitForFunction(() => window.__af.S.focus && window.__af.S.focus.kind === 'point');
const F = await page.evaluate(() => window.__af.S.focus);
assert.equal(F.body, 'Shell'); assert.equal(F.face, '+z'); assert.equal(F.point.length, 3); assert.equal(F.normal.length, 3);
assert.ok(Math.hypot(F.point[0] - hit.point[0], F.point[2] - hit.point[2]) < 0.02, 'the picked point is kept');
assert.equal(await page.textContent('#pf-name'), 'Shell, right face');
const labels2 = await page.$$eval('#pf-acts .pact', (b) => b.map((x) => x.textContent));
for (const want of ['Add vents here', 'Add a hole here', 'Add a boss here', 'Thicker here', 'Add a rib here']) assert.ok(labels2.includes(want), 'chip: ' + want + ' in ' + labels2);
const vs = await vol();
await page.click('#pf-acts .pact:has-text("add vents here")');
await waitReply(/Added 5 vent slots/); await settled();
const P2 = await proj(); const vents = P2.feats.find((f) => /^Vents here/.test(f.name));
assert.ok(vents && vents.type === 'slot' && vents.body === 'Shell', 'a slot feature exists: ' + JSON.stringify(P2.feats.map((f) => f.name)));
const pos = vents.pos.map(Number), n = +vents.patN, mid = pos[0] + 4.6 * (n - 1) / 2;
assert.ok(Math.abs(mid - F.point[0]) < 3 && Math.abs(pos[1] - F.point[1]) < 5, `the row is centred within 3 mm of the picked point: row middle x ${mid}, y ${pos[1]}, point ${F.point}`);
const vs2 = await vol(); assert.ok(vs2 < vs - 20, `the vents cut the shell: ${vs} -> ${vs2}`);
assert.ok(await page.evaluate(() => window.__af.S.result.status[window.__af.S.project.features.find((f) => /^Vents here/.test(f.name)).id].ok), 'the vents built');
assert.ok(!/Running the/.test(await reply()), 'no airflow run was started');
if (shots) await page.screenshot({ path: path.join(shots, 'point-vents.png') });
// (a) "make these vents bigger" resizes the row that is there, never adds another set
const vw0 = await page.evaluate(() => { const f = window.__af.S.project.features.find((x) => /^Vents here/.test(x.name)); return { w: +f.width, l: +f.length, n: window.__af.S.project.features.filter((x) => x.type === 'slot').length }; });
await send('make these vents bigger'); await waitReply(/instead of adding more/); await settled();
const vw1 = await page.evaluate(() => { const f = window.__af.S.project.features.find((x) => /^Vents here/.test(x.name)); return { w: +f.width, l: +f.length, n: window.__af.S.project.features.filter((x) => x.type === 'slot').length }; });
assert.ok(vw1.w > vw0.w && vw1.l >= vw0.l && vw1.n === vw0.n, `resized, not added: ${JSON.stringify(vw0)} -> ${JSON.stringify(vw1)}`);
assert.ok(await page.evaluate(() => window.__af.S.result.status[window.__af.S.project.features.find((f) => /^Vents here/.test(f.name)).id].ok), 'the resized vents built');
// (c) "undo that" undoes it, with the focus still set
await send('undo that'); await waitReply(/Undid the last change/); await settled();
assert.equal(await page.evaluate(() => +window.__af.S.project.features.find((x) => /^Vents here/.test(x.name)).width), vw0.w, 'undone');
// (c) improve / cooler give chips, not a dead end
await send('improve this'); await waitReply(/What should change/); assert.ok(await page.isVisible('#reply .rc-acts .chip:has-text("add vents here")') || (await page.$$('#reply .chip')).length >= 3, 'chips under the improve reply');
await page.evaluate(() => { window.__af.S.focus && 0; });
// remove them again: "remove this vent" removes what we added (and not a guess)
await send('remove this vent'); await waitReply(/Removed "Vents here/); await settled();
assert.ok(!(await proj()).feats.some((f) => /^Vents here/.test(f.name)), 'removed');
// a hole of a given size, a boss, a pad: all typed features that build
await send('add a 4 mm hole here'); await waitReply(/Added a 4 mm hole/); await settled();
const hole = (await proj()).feats.find((f) => /^Hole here/.test(f.name)); assert.ok(hole && hole.type === 'hole');
await send('thicker here'); await waitReply(/Thickened the right of Shell/); await settled();
assert.ok((await proj()).feats.some((f) => /^Thicker here/.test(f.name)));
// something rules cannot do, with a focus: specific, never "found nothing"
await send('make it waterproof'); await waitReply(/Rules cannot read that request[\s\S]*About: Shell, right face/);
assert.match(await reply(), /add vents here/);
// repeating does not stack: the same ask says it is already there; a different size replaces the earlier patch
const nThick = async () => (await proj()).feats.filter((f) => /^Thicker here/.test(f.name)).length;
await send('thicker here'); await waitReply(/already there/); assert.equal(await nThick(), 1, 'no second patch');
await send('make this face thicker by 3 mm'); await waitReply(/replaces the earlier "Thicker here"/); await settled(); assert.equal(await nThick(), 1, 'the patch was updated, not stacked');
// "add a screw boss here" is a boss, not a hole
await send('add a screw boss here'); await waitReply(/boss/i); await settled();
assert.ok((await proj()).feats.some((f) => /^Boss here/.test(f.name) && f.type === 'standoff'), 'a boss feature: ' + JSON.stringify((await proj()).feats.map((f) => f.name)));
// specific answers, never a bare "can't read that"
await send('round this corner'); await waitReply(/one corner is not rounded by itself/);
await send('add text here'); await waitReply(/label recess/); await settled();

// ───── connectors are pickable in the 3D view: a click on (or through) the opening is the connector; a spot beside it resolves "this opening"
const OP = await page.evaluate(() => { const sh = window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox, out = {};
  for (const c of window.__af.S.project.pcb.cutouts.filter((x) => /^port:/.test(x.name))) { const b = c.box; out[c.name.slice(6)] = { box: b, top: b[5] > sh.max[2] + 0.5, zmax: sh.max[2] }; } return out; });
await page.click('#pf-clear'); await page.evaluate(() => window.__af.view.setView('right')); await page.waitForTimeout(400);
const usbBox = OP.USB_DATA.box, onTop = (x, y) => [x, y, OP.USB_DATA.zmax];
const usbAt = await page.evaluate((p) => window.__af.view.toScreen(p), onTop((usbBox[0] + usbBox[1]) / 2, (usbBox[2] + usbBox[3]) / 2));
const uh = await page.evaluate((a) => window.__af.view.pickAt(a[0], a[1]), usbAt);
assert.equal(uh && uh.opening, 'USB_DATA', 'a click on the opening reports the opening: ' + JSON.stringify(uh));
await page.click('#pclose', { timeout: 2000 }).catch(() => {}); await page.evaluate(() => { window.__af.S.focus = null; window.__af.S.mode = 'orbit'; });
await page.mouse.click(usbAt[0], usbAt[1]);
await page.waitForFunction(() => window.__af.S.asmSel, null, { timeout: 5000 });
assert.equal(await page.evaluate(() => { const S = window.__af.S, a = S.project.assets[S.asmSel.id]; return a.parts[S.asmSel.i].name; }), 'USB_DATA', 'the click selected the connector');
assert.match(await page.innerText('#selbar'), /USB_DATA/);
// the Point-at-a-part route: Pick, click the opening, the focus is the connector
await page.evaluate(() => { window.__af.S.asmSel = null; window.__af.view.detachGizmo(); }); // the part gizmo of the earlier selection must not sit over the connector
await page.evaluate(() => { const S = window.__af.S; S.focus = null; S.focusPick = true; S.mode = 'orbit'; });
await page.mouse.click(usbAt[0], usbAt[1]);
await page.waitForFunction(() => window.__af.S.focus && window.__af.S.focus.kind === 'part', null, { timeout: 5000 }); await pickGuard();
assert.equal(await page.evaluate(() => window.__af.S.focus.label), 'USB data connector', 'Pick landed on the connector');
// a spot on the shell 4 mm beside the Mini HDMI opening: "make this opening bigger" resolves to it and says its size before and after
const hb = OP.MINI_HDMI.box, spot = onTop(hb[1] + 4, (hb[2] + hb[3]) / 2), spotAt = await page.evaluate((p) => window.__af.view.toScreen(p), spot);
await page.evaluate(() => { const S = window.__af.S; S.focus = null; S.focusPick = true; });
await pickForAction(spotAt);
await page.waitForFunction(() => window.__af.S.focus && window.__af.S.focus.kind === 'point', null, { timeout: 5000 });
const padBefore = (await proj()).pcb.portOverrides?.MINI_HDMI?.pad;
await send('make this opening bigger'); await waitReply(/Nearest opening to where you pointed: Mini HDMI connector/); await settled();
assert.match(await reply(), /The opening is [\d.]+ mm wide, [\d.]+ mm high \(was [\d.]+ by [\d.]+ mm\)/);
assert.ok((await proj()).pcb.portOverrides.MINI_HDMI.pad > (padBefore ?? 0.3), 'the Mini HDMI opening grew');
// the whole Shell as the focus: never a global redesign
const wallNow = (await proj()).wall, undo0 = await page.evaluate(() => window.__af.S.undo.length);
await page.evaluate(() => { window.__af.S.focus = { kind: 'body', name: 'Shell' }; window.__af.askFocus && 0; });
await send('make this opening bigger'); await waitReply(/5 openings/);
assert.equal((await proj()).wall, wallNow, 'the walls are untouched'); assert.equal(await page.evaluate(() => window.__af.S.undo.length), undo0, 'nothing was applied');
assert.match(await reply(), /whole case was not touched/);

// ───── long-press / right-click on the model: "Improve this…" sets the focus and opens the panel
await page.click('#pclose', { timeout: 2000 }).catch(() => {}); await page.click('#pf-clear', { timeout: 2000 }).catch(() => {});
await page.evaluate(() => { window.__af.S.focus = null; });
await page.mouse.click(5, 450); // empty space, nothing selected
const at2 = await page.evaluate((p) => window.__af.view.toScreen(p), [top[0] + 12, 1, top[2]]);
await page.mouse.click(at2[0], at2[1], { button: 'right' });
await page.waitForSelector('#ctxmenu:not([hidden]) [data-act=improve]');
await page.click('#ctxmenu [data-act=improve]');
await page.waitForSelector('#promptbar.open #pf-chip:not([hidden])');
assert.equal(await page.textContent('#pf-name'), 'Shell, right face'); assert.ok((await page.$$('#pf-acts .pact')).length >= 5);

// ───── phone: the actions are reachable and big enough
await page.setViewportSize({ width: 390, height: 800 });
await page.waitForTimeout(300);
const btns = await page.$$eval('#pf-acts .pact', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; }));
const row = await page.$eval('#pf-acts', (e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height, ox: cs.overflowX, scroll: e.scrollWidth > e.clientWidth }; });
assert.ok(btns.length >= 5 && new Set(btns.map((r) => Math.round(r.t))).size === 1, 'the actions are ONE row on a phone: ' + JSON.stringify(btns)); // was: all on screen; now one sideways-scrolling row, at most 44 px tall, above the folded bar
assert.ok(row.l >= 0 && row.r <= 390 && row.t >= 0 && row.b <= 800 && row.h <= 44.5 && row.ox === 'auto' && btns[0].l >= row.l - 0.5 && btns[0].r <= row.r, 'the row is on screen, scrolls sideways and starts with the first action: ' + JSON.stringify(row));
await page.$eval('#pf-acts .pact:last-child', (e) => e.scrollIntoView({ inline: 'end', block: 'nearest' })); // the last action is reachable by scrolling
assert.ok(await page.$eval('#pf-acts .pact:last-child', (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= 390; }), 'the last action can be scrolled into view');
const phoneLbl = await page.evaluate(() => ['#pf-pick .pfl', '#pf-sel .pfl'].map((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return [e.textContent, r.width > 20 && getComputedStyle(e).display !== 'none']; }));
assert.deepEqual(phoneLbl, [['Point', true], ['Selected', true]], 'on a phone the two controls show their names (no hover tip)');
if (shots) await page.screenshot({ path: path.join(shots, 'point-phone.png') });
// long-press on the model (touch) opens the same menu with "Improve this…"
await page.click('#pclose', { timeout: 2000 }).catch(() => {}); await page.evaluate(() => { window.__af.S.focus = null; window.__af.S.asmSel = null; });
await page.evaluate(() => window.__af.view.setView('right')); await page.waitForTimeout(300);
const lp = await page.evaluate((p) => window.__af.view.toScreen(p), [top[0] + 12, 1, top[2]]);
await page.dispatchEvent('#vp canvas', 'pointerdown', { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: lp[0], clientY: lp[1], button: 0, buttons: 1 });
await page.waitForSelector('#ctxmenu:not([hidden]) [data-act=improve]', { timeout: 5000 });
await page.dispatchEvent('#vp canvas', 'pointerup', { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: lp[0], clientY: lp[1], button: 0 });
await page.click('#ctxmenu [data-act=improve]');
await page.waitForSelector('#promptbar.open #pf-chip:not([hidden])');
assert.match(await page.textContent('#pf-name'), /^Shell, \w+ face$/, 'long-press focused the spot: ' + await page.textContent('#pf-name'));

await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors'); assert.deepEqual(nets, [], 'no requests beyond the app origin');
console.log('ok test_ui_point: pick a connector and a spot, one-tap actions, bigger opening, vents here, messages, context menu, phone');
