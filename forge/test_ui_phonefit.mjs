// Round 16 phone layout checks (Playwright), at 390x844 with touch; the desktop rows (1440x900, mouse) check that nothing moved there.
//   (1) the reply card after a design: its words and every next step (Undo, Slimmer, Organic, Roomier, Heat, Make smaller, Point, More analyses) in ONE
//       44 px row that scrolls sideways; each chip, scrolled into view, is whole, 44 px, under the finger and never under DETAILS or the x; the card
//       starts at or below 75 % + 4 px in every state the app puts it in (just designed, shrunk by its timer, a failure); a tap on DETAILS or on the
//       words grows it upward (never above 25 %) with the whole sentence and the details, scrolling inside, and a second tap puts it back;
//   (2) the part-size readout and its Drop to bed chip sit outside the middle of the view on the Model page; Drop to bed is a 44 px button under the finger;
//   (5) opening the More tray on a locked row shows no "Locked: unlock to move" pill until Move is pressed, and the pill never draws over the header menu.
//   PLAYWRIGHT=/opt/node22/lib/node_modules/playwright/index.mjs node test_ui_phonefit.mjs   (PHONEFIT_NO_BUILD=1 skips the build)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { serveDist } from './tools/demo-drive.mjs';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_phonefit: Playwright is not available.'); process.exit(0); }
if (!process.env.PHONEFIT_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const { srv, url } = serveDist(path.resolve('dist'));
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const PHONE = { width: 390, height: 844 }, DESK = { width: 1440, height: 900 };
async function visit(vp, touch, q) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  await page.goto(url + 'index.html' + q); await page.waitForFunction(() => document.body.classList.contains('ready') && window.__af?.S?.result, null, { timeout: 90000 }); await page.waitForTimeout(600);
  return { ctx, page };
}
const rect = (page, sel) => page.evaluate((q) => { const e = document.querySelector(q); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; }, sel);
const outsideCentre = (b, W, H) => b.r <= W * 0.25 + 0.5 || b.l >= W * 0.75 - 0.5 || b.b <= H * 0.25 + 0.5 || b.t >= H * 0.75 - 0.5;
// what in the middle 5 x 5 grid (25 % .. 75 % of both axes) is not the canvas
const grid5 = (page) => page.evaluate(() => { const out = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const x = innerWidth * (0.25 + 0.125 * i), y = innerHeight * (0.25 + 0.125 * j), e = document.elementFromPoint(x, y); if (e && e.tagName !== 'CANVAS') out.push(`${Math.round(x)},${Math.round(y)}:${e.id || e.className || e.tagName}`); } return out; });

// the reply row, chip by chip: scrolled into view inside the row, each chip is whole, 44 px, the element under its centre, and clear of DETAILS and the x
const ROW = () => {
  const box = document.querySelector('#reply'), acts = box.querySelector('.rc-acts'), det = box.querySelector('.rc-det'), x = box.querySelector('.rc-x'), txt = box.querySelector('.txt:not(.note)');
  const R = (e) => e.getBoundingClientRect(), lap = (a, b) => !!b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  acts.scrollLeft = 0;
  const b0 = R(box), tr = R(txt), ar = R(acts), dr = det && R(det), xr = R(x);
  const out = { top: b0.top, bottom: b0.bottom, rowH: b0.height, words: txt.textContent.trim(), wordsW: tr.width, wordsIn: tr.left >= b0.left - 0.5 && tr.right <= ar.right + 0.5 && tr.top >= b0.top - 0.5 && tr.bottom <= b0.bottom + 0.5,
    detOverActs: lap(ar, dr), xOverActs: lap(ar, xr), detH: dr ? dr.height : 0, xH: xr.height, chips: [], wide: document.documentElement.scrollWidth > innerWidth + 1 };
  for (const c of acts.querySelectorAll('.lnk, .chip')) {
    c.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    const b = R(c), a = R(acts), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    out.chips.push({ t: (c.dataset.label || c.textContent).trim(), h: b.height, whole: b.left >= a.left - 0.5 && b.right <= a.right + 0.5 && b.left >= 0 && b.right <= innerWidth, hit: !!e && (e === c || c.contains(e)), underDet: lap(b, dr), underX: lap(b, xr), top: b.top });
  }
  acts.scrollLeft = 0;
  return out;
};
const NEXT = ['Undo', 'Slimmer', 'Organic', 'Roomier', 'Heat', 'Make smaller', 'Point', 'More analyses'];
function checkRow(r, T, H) {
  assert.ok(r.top >= H * 0.75 + 4 - 0.5, `${T}: the card starts at ${r.top}, at or below 75 % + 4 px (${H * 0.75 + 4})`);
  assert.ok(r.rowH <= 44.5, `${T}: one 44 px row (${r.rowH})`);
  assert.ok(r.words.length > 8 && r.wordsW >= 60 && r.wordsIn, `${T}: the words show in the row: ${JSON.stringify(r.words.slice(0, 40))} ${r.wordsW}`);
  assert.equal(r.detOverActs, false, `${T}: DETAILS has its own slot`); assert.equal(r.xOverActs, false, `${T}: the x has its own slot`);
  assert.ok(r.detH >= 43.5 && r.xH >= 43.5, `${T}: DETAILS and the x are 44 px (${r.detH}, ${r.xH})`);
  const names = r.chips.map((c) => c.t); let i = 0; for (const n of names) if (n === NEXT[i]) i++;
  assert.equal(i, NEXT.length, `${T}: every next step, in order: ${JSON.stringify(names)}`);
  for (const c of r.chips) {
    assert.ok(c.whole, `${T}: ${c.t} is whole inside the row when scrolled to`); assert.ok(c.hit, `${T}: a tap on ${c.t} lands on it`);
    assert.ok(!c.underDet && !c.underX, `${T}: ${c.t} is not under DETAILS or the x`); assert.ok(c.h >= 43.5, `${T}: ${c.t} is ${c.h} px tall`);
  }
  assert.equal(r.wide, false, `${T}: no sideways page scroll`);
}
const SHEET = () => {
  const box = document.querySelector('#reply'), span = box.querySelector('.txt:not(.note) span'), body = box.querySelector('.rc-body');
  const b = box.getBoundingClientRect(); box.scrollTop = box.scrollHeight; const last = body && !body.hidden ? body.lastElementChild : null, lr = last && last.getBoundingClientRect(), b2 = box.getBoundingClientRect(); box.scrollTop = 0;
  return { sheet: box.dataset.sheet, top: b.top, bottom: b.bottom, whole: span.scrollHeight <= span.clientHeight + 1 && getComputedStyle(span).webkitLineClamp !== '1', details: !!last && lr.top >= b2.top - 0.5 && lr.bottom <= b2.bottom + 0.5, scrolls: box.scrollHeight > box.clientHeight + 1 ? getComputedStyle(box).overflowY : 'fits' };
};

// ── (1) the reply card, phone
{
  const T = 'phone reply', H = PHONE.height, { ctx, page } = await visit(PHONE, true, '?start=pizero');
  await page.evaluate(() => window.__af.replyCard.setDelays(2500, 6000));
  await page.tap('#reply .chips.starter .chip');
  await page.waitForFunction(() => /Wrapped/.test(document.querySelector('#reply .txt').textContent) && !!document.querySelector('#reply [data-act=slimmer]'), null, { timeout: 180000 });
  await page.waitForTimeout(400);
  checkRow(await page.evaluate(ROW), T + ' designed', H);
  assert.deepEqual(await grid5(page), [], T + ': the middle of the view is the canvas');
  if (shots) await page.screenshot({ path: path.join(shots, 'phonefit-reply.png') });
  await page.waitForFunction(() => document.querySelector('#reply').classList.contains('mini'), null, { timeout: 15000 });
  checkRow(await page.evaluate(ROW), T + ' shrunk by its timer', H);
  // DETAILS grows the card upward, with the whole sentence and the details; a second tap puts it back
  for (const [how, sel] of [['DETAILS', '#reply .rc-det'], ['the words', '#reply .txt:not(.note)']]) {
    await page.tap(sel); await page.waitForTimeout(500);
    const s = await page.evaluate(SHEET);
    assert.equal(s.sheet, '1', `${T}: a tap on ${how} opens the card`);
    assert.ok(s.top >= H * 0.25 - 0.5 && s.top < H * 0.75, `${T} ${how}: the opened card grows upward, never above 25 % (${s.top})`);
    assert.ok(s.whole, `${T} ${how}: the whole sentence shows`); assert.ok(s.details, `${T} ${how}: the details show (scrolling inside: ${s.scrolls})`);
    assert.ok(s.scrolls === 'fits' || s.scrolls === 'auto', `${T} ${how}: a long card scrolls inside`);
    if (shots) await page.screenshot({ path: path.join(shots, `phonefit-reply-open-${how.replace(/\W/g, '')}.png`) });
    await page.tap(sel); await page.waitForTimeout(500);
    assert.equal(await page.getAttribute('#reply', 'data-sheet'), '', `${T}: a second tap on ${how} closes it`);
    checkRow(await page.evaluate(ROW), `${T} after ${how} closed`, H);
  }
  // the app never opens it by itself on a phone (a sorted-parts review asks for it): the card stays one row
  await page.evaluate(() => window.__af.replyCard.openDetails());
  assert.equal(await page.getAttribute('#reply', 'data-sheet'), '', T + ': openDetails() from the app does not lay the card over the model');
  // a failure: the ✕ sentence leads, the card stays below 75 % + 4 px and keeps its next steps
  await page.evaluate(() => { const A = window.__af, u = document.createElement('button'); u.className = 'lnk'; u.textContent = 'Undo'; const log = document.createElement('div'); log.className = 'log'; const c = document.createElement('code'); c.textContent = 'add box Shell'; log.append(c, u); A.replyCard.show('Read gadget-model as an assembly of 29 solids to design around it. ✕ The new body does not contain the device: 24 of 504 sampled points of MAIN_PCB are outside (it reaches 4 mm past -x). Undo, or ask for a body around the whole device.', log); });
  await page.waitForTimeout(400);
  const f = await page.evaluate(() => { const b = document.querySelector('#reply'); return { top: b.getBoundingClientRect().top, head: b.querySelector('.txt span').textContent, problem: b.dataset.problem, chips: [...b.querySelectorAll('.rc-acts .chip, .rc-acts .lnk')].map((c) => c.textContent) }; });
  assert.ok(f.top >= H * 0.75 + 4 - 0.5, `${T} failure: the card starts below 75 % + 4 px (${f.top})`);
  assert.match(f.head, /^✕ The new body does not contain the device/, T + ': the failure leads the headline');
  assert.equal(f.problem, '1'); assert.ok(f.chips.includes('Undo'), T + ': the failure keeps Undo');
  await ctx.close();
}
// a real tap on the last chip after scrolling the chip row only (no DETAILS, no page scroll): More analyses opens the Analysis page
{
  const { ctx, page } = await visit(PHONE, true, '?start=pizero');
  await page.evaluate(() => window.__af.replyCard.setDelays(60000, 60000));
  await page.tap('#reply .chips.starter .chip');
  await page.waitForFunction(() => !!document.querySelector('#reply [data-act=more]') && !!document.querySelector('#reply [data-act=slimmer]'), null, { timeout: 180000 }); await page.waitForTimeout(300);
  const at = await page.evaluate(() => { const a = document.querySelector('#reply .rc-acts'), c = a.querySelector('[data-act=more]'); a.scrollLeft = 0; a.scrollLeft = c.offsetLeft + c.offsetWidth - a.clientWidth + 2; const r = c.getBoundingClientRect(), ar = a.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, whole: r.left >= ar.left - 0.5 && r.right <= ar.right + 0.5 }; });
  assert.ok(at.whole, 'phone reply: More analyses is whole once the row is scrolled to it');
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForFunction(() => document.body.dataset.page === 'analysis', null, { timeout: 10000 });
  await ctx.close();
}

// ── (2) the part-size readout and Drop to bed (phone: under the header, outside the middle; desktop: where it was, at the bottom right)
for (const [T, vp, touch] of [['phone', PHONE, true], ['desktop', DESK, false]]) {
  const { ctx, page } = await visit(vp, touch, '?start=box');
  const W = vp.width, H = vp.height;
  let s = await rect(page, '#stats');
  assert.ok(s && outsideCentre(s, W, H), `${T}: the readout is outside the middle of the view: ${JSON.stringify(s)}`);
  if (touch) assert.ok(s.b <= H * 0.25 + 0.5 && s.t >= (await rect(page, 'header')).b - 0.5, `${T}: on a phone it sits under the header, above 25 %: ${JSON.stringify(s)}`);
  else assert.ok(s.l >= W * 0.75 - 0.5 && s.t >= H * 0.75 - 0.5, `${T}: on a desktop it stays at the bottom right: ${JSON.stringify(s)}`);
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.features = [{ id: 'b1', type: 'box', name: 'Block', body: 'Block', op: 'add', size: ['20', '20', '10'], radius: '0', edges: 'vertical', anchor: 'center', pos: ['0', '0', '-6'], rot: ['0', '0', '0'] }]; A.commit(P); });
  await page.waitForFunction(() => !!document.querySelector('#stats [data-act=drop-to-bed]'), null, { timeout: 30000 }); await page.waitForTimeout(400);
  s = await rect(page, '#stats'); const chip = await rect(page, '#stats [data-act=drop-to-bed]');
  assert.ok(outsideCentre(s, W, H) && outsideCentre(chip, W, H), `${T}: the readout with Drop to bed is outside the middle: ${JSON.stringify({ s, chip })}`);
  if (touch) assert.ok(chip.h >= 43.5 && chip.w >= 43.5, `${T}: Drop to bed is a 44 px button: ${JSON.stringify(chip)}`);
  assert.equal(await page.evaluate(() => { const b = document.querySelector('#stats [data-act=drop-to-bed]'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && b.contains(e); }), true, `${T}: Drop to bed is under the finger`);
  assert.deepEqual((await grid5(page)).filter((x) => /stats|chip/.test(x)), [], `${T}: the 5x5 grid never hits the readout`);
  if (shots) await page.screenshot({ path: path.join(shots, `phonefit-stats-${T}.png`) });
  if (touch) await page.tap('#stats [data-act=drop-to-bed]'); else await page.click('#stats [data-act=drop-to-bed]');
  await page.waitForFunction(() => window.__af.S.result.bodies[0].bbox.min[2] > -1e-3, null, { timeout: 30000 });
  await ctx.close();
}

// ── (5) the More tray on a locked row: no lock pill until Move is pressed; the pill never over the header menu
{
  const T = 'phone tray', { ctx, page } = await visit(PHONE, true, '?start=box');
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.features[0].locked = true; P.features[0].id = 'fk1'; A.commit(P); A.S.sel = null; A.S.selBody = null; A.refreshSel(); });
  await page.waitForTimeout(500);
  const pill = () => rect(page, '#gzhint');
  if (!(await page.evaluate(() => document.querySelector('#left').classList.contains('show')))) await page.tap('#pt-design');
  await page.tap('#left [data-pane=layers]'); await page.waitForTimeout(300);
  await page.tap('#p-layers [data-fid="fk1"] [aria-label="More actions"], #p-layers [data-fid="fk1"] [title="More actions"]'); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__af.S.sel), 'fk1', T + ': the tray selects the row');
  assert.ok(await rect(page, '#ctxmenu'), T + ': the tray is open');
  assert.equal(await pill(), null, T + ': no lock pill while the tray is open');
  await page.tap('#p-layers [data-fid="fk1"] [aria-label="More actions"], #p-layers [data-fid="fk1"] [title="More actions"]'); await page.waitForTimeout(400); // a second press closes it, the row stays selected
  if (await rect(page, '#ctxmenu')) await page.evaluate(() => { document.querySelector('#ctxmenu').hidden = true; });
  assert.equal(await page.evaluate(() => window.__af.S.sel), 'fk1', T + ': the row stays selected');
  assert.equal(await pill(), null, T + ': no lock pill after the tray closes, Move was not pressed');
  // Move pressed: the pill says why (the gizmo stays in Move mode, it is not switched off)
  await page.tap('#pt-design'); await page.waitForTimeout(300); // the sheet steps aside
  await page.tap('#dock-more'); await page.waitForTimeout(200); await page.tap('#dock [data-gz=translate]'); await page.waitForTimeout(400);
  if (process.env.DEBUG) console.log(await page.evaluate(() => { const S = window.__af.S, e = document.querySelector('#gzhint'); return { sel: S.sel, gz: S.gizmo, q: S.gzQuiet, held: S.gzHeld, hint: e && e.outerHTML.slice(0, 200), disp: e && getComputedStyle(e).display, left: document.querySelector('#left').className }; }));
  const p = await page.evaluate(() => { const e = document.querySelector('#gzhint'); return e && !e.hidden && getComputedStyle(e).display !== 'none' ? e.textContent : ''; });
  assert.match(p, /Locked: unlock to move/, T + ': Move shows the reason');
  assert.equal(await page.evaluate(() => window.__af.S.gizmo), 'translate');
  // the header menu: the pill steps aside, every row of the menu is under the finger
  await page.tap('#hmore'); await page.waitForTimeout(300);
  assert.equal(await pill(), null, T + ': the pill is not drawn while the header menu is open');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#hsec .ib')].filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { id: b.id, hit: !!e && b.contains(e) }; }));
  assert.ok(rows.length && rows.every((r) => r.hit), T + ': every header menu row is under the finger: ' + JSON.stringify(rows));
  await page.tap('#hmore'); await page.waitForTimeout(300);
  assert.ok(await pill(), T + ': the pill is back once the menu closes');
  await ctx.close();
}

await browser.close(); srv.close();
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
console.log('test_ui_phonefit: ok');
