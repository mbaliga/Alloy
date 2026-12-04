// Regression tests for the owner's screenshot bugs (Playwright; skips without it):
//   1 Params panel: plain-words labels with units, compact 44 px rows, no raw variable names or monospace on the surface
//   2 Confirm dialogs: Cancel is readable in both themes (contrast measured), has a visible outline, and holds the initial focus
//   3 Loop library cards: no mid-word cut, rows padded, action buttons spaced and 44 px on touch
//   4 Stats readout: plain words for an oversize body, and never under a panel or the prompt bar (phone and desktop)
// PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_bugs.mjs   (LAYERS_NO_BUILD=1 skips the build)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_bugs: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const openPane = async (page, pane) => { for (let i = 0; i < 2 && !(await page.$('#left.show')); i++) await (page.tap ? page.click('#pt-design') : null); await page.click(`#left .ptabs [data-pane=${pane}]`); }; // the phone's panels live under the Design tab now
const url = `http://localhost:${srv.address().port}/index.html`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
async function open(vp, light, q = '?start=box') {
  const touch = vp.width < 900;
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + q); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  if (light) { if (!(await page.isVisible('#theme'))) await page.click('#sb-more'); await page.click('#theme'); } await page.waitForTimeout(400);
  page.__light = light; return page;
}
const shot = (page, n) => shots && page.screenshot({ path: path.join(shots, n + '.png') });
// WCAG contrast of a text colour over a background (both "rgb(...)" / "rgba(...)"; the background is composited over `under`)
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const rgba = (s) => { const m = s.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m[3] == null ? 1 : m[3]]; };
const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const light of [false, true]) {
  const T = light ? 'light' : 'dark';
  // ── 1 params, phone
  {
    const page = await open({ width: 390, height: 844 }, light);
    await openPane(page, 'params'); await page.waitForTimeout(500);
    const rows = await page.$$eval('#p-params .prow:not(.add)', (rs) => rs.map((r) => { const n = r.querySelector('.pn'), cs = getComputedStyle(n), root = getComputedStyle(document.body); return { h: r.getBoundingClientRect().height, label: n.textContent, title: n.title, font: cs.fontFamily, color: cs.color, acc: root.getPropertyValue('--acc'), ink: root.getPropertyValue('--ink'), field: r.querySelector('.pe').getBoundingClientRect().height, sameLine: Math.abs((n.getBoundingClientRect().top + n.getBoundingClientRect().height / 2) - (r.querySelector('.pe').getBoundingClientRect().top + r.querySelector('.pe').getBoundingClientRect().height / 2)) < 12 }; }));
    assert.ok(rows.length >= 15, T + ': the template has its parameters');
    for (const r of rows) {
      assert.ok(r.h <= 45, `${T}: params row is compact (${r.h}px, ${r.label})`);
      assert.ok(r.field >= 44 && r.field <= 45, `${T}: field is a 44 px target (${r.field})`);
      assert.ok(r.sameLine, `${T}: label and field sit side by side (${r.label})`);
      assert.ok(!/^[a-z]+[A-Z]?[a-zA-Z]*$/.test(r.label) || /\s/.test(r.label), `${T}: no raw variable name on the surface: ${r.label}`);
      assert.ok(!/mono/i.test(r.font) && !/courier/i.test(r.font), `${T}: params label is not monospace (${r.font})`);
      assert.match(r.title, /variable \w+/, 'the raw name stays in the title');
    }
    const byName = Object.fromEntries(rows.map((r) => [r.title.match(/variable (\w+)/)[1], r.label]));
    assert.equal(byName.pcbL, 'Board length, mm'); assert.equal(byName.clr, 'Clearance, mm'); assert.equal(byName.floorT, 'Floor thickness, mm'); assert.equal(byName.cornerR, 'Corner radius, mm');
    await shot(page, `params-phone-${T}`); await page.context().close();
  }
  // ── 2 confirm dialog, phone and desktop
  for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const page = await open(vp, light), W = `${T} ${vp.width}`;
    if (vp.width < 900) await openPane(page, 'layers');
    await page.click('#p-layers .row[data-key] .nm'); await page.keyboard.press('Delete'); await page.waitForSelector('dialog.confirm[open]'); await page.waitForTimeout(300);
    const d = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.confirm'), c = dlg.querySelector('[data-act=cancel]'), ok = dlg.querySelector('[data-act=confirm]'), cs = getComputedStyle(c), ds = getComputedStyle(dlg);
      const r = c.getBoundingClientRect(), o = ok.getBoundingClientRect(), a = document.activeElement;
      return { color: cs.color, bg: cs.backgroundColor, shadow: cs.boxShadow, dlg: ds.backgroundColor, h: r.height, w: r.width, okh: o.height, gap: o.left - r.right, active: a && a.dataset.act, okc: getComputedStyle(ok).color, okbg: getComputedStyle(ok).backgroundColor };
    });
    const page0 = light ? [255, 255, 255, 1] : [10, 14, 17, 1], dlgBg = over(rgba(d.dlg), page0);
    assert.ok(contrast(over(rgba(d.color), dlgBg), dlgBg) >= 4.5, `${W}: Cancel text readable (${d.color} on ${d.dlg})`);
    assert.ok(contrast(over(rgba(d.okc), over(rgba(d.okbg), dlgBg)), over(rgba(d.okbg), dlgBg)) >= 4.5, `${W}: confirm text readable`);
    assert.notEqual(d.shadow, 'none', `${W}: Cancel has a visible outline`);
    assert.equal(d.active, 'cancel', `${W}: Cancel holds the initial focus`);
    assert.ok(d.h >= 44 && d.okh >= 44, `${W}: both buttons are 44 px tall`);
    await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'confirm');
    await page.keyboard.press('Shift+Tab');
    const ring = await page.evaluate(() => { const c = document.activeElement; c.focus({ focusVisible: true }); const s = getComputedStyle(c); return [s.outlineStyle, parseFloat(s.outlineWidth)]; });
    assert.ok(ring[0] !== 'none' && ring[1] >= 2, `${W}: focus ring on Cancel (${ring})`);
    await shot(page, `confirm-${vp.width}-${T}`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    assert.equal(await page.$('dialog.confirm[open]'), null, 'Esc cancels');
    await page.context().close();
  }
  // ── 3 loop library cards, phone
  {
    const page = await open({ width: 390, height: 844 }, light);
    await page.click('#pt-loops'); await page.tap('#ls-ctl'); /* the controls card starts closed on a phone */ await page.click('#p-loop [data-view=lib]'); await page.waitForSelector('#lv-lib tr[data-loop]'); await page.waitForTimeout(300);
    const m = await page.$$eval('#lv-lib tr[data-loop]', (rs) => rs.map((r) => {
      const d = r.querySelector('.ldesc'), cs = getComputedStyle(d), tds = [...r.querySelectorAll('td[data-l]')], btns = [...r.querySelectorAll('td.acts button')].map((b) => b.getBoundingClientRect());
      const lh = parseFloat(cs.lineHeight) || 16; return { lines: Math.round(d.getBoundingClientRect().height / lh), ta: cs.textAlign, desc: d.textContent, title: d.title, clamp: cs.webkitLineClamp, ovf: cs.overflow, tds: tds.map((t) => { const b = t.querySelector(':scope > *') ? t.querySelector(':scope > *').getBoundingClientRect() : null; const k = getComputedStyle(t, '::before'); return { l: t.dataset.l, h: t.getBoundingClientRect().height, gap: parseFloat(getComputedStyle(t).columnGap), pw: parseFloat(k.minWidth) || 0 }; }),
        btns: btns.map((b) => ({ w: b.width, h: b.height, l: b.left, r: b.right, t: b.top, b: b.bottom })), right: r.getBoundingClientRect().right, vw: innerWidth };
    }));
    assert.ok(m.length >= 6, 'built-in loops listed');
    for (const r of m) {
      assert.equal(r.desc, r.title, `${T}: the full description is the tip, not a character-count cut`);
      assert.ok(r.clamp === '2' && r.ovf === 'hidden', `${T}: description is clamped by CSS, not sliced mid-word (${r.clamp})`);
      assert.ok(r.lines <= 2, `${T}: description shows at most two lines (${r.lines})`); assert.notEqual(r.ta, 'right', 'description is left aligned');
      for (const t of r.tds) { assert.ok(t.gap >= 12, `${T}: ${t.l} label and value are apart (${t.gap}px)`); assert.ok(t.h >= 28, `${T}: ${t.l} row is not cramped (${t.h}px)`); }
      assert.ok(r.btns.length >= 3);
      r.btns.forEach((b, i) => { assert.ok(b.h >= 44 && b.w >= 44, `${T}: loop action ${i} is a 44 px target (${b.w}x${b.h})`); const n = r.btns[i + 1]; if (n && Math.abs(n.t - b.t) < 4) assert.ok(n.l - b.r >= 7, `${T}: loop buttons are spaced (${n.l - b.r}px)`); assert.ok(b.r <= r.vw, 'buttons stay on screen'); });
    }
    await shot(page, `loops-phone-${T}`); await page.context().close();
  }
}

// ── 4 stats: an oversize body says so in words; the readout never sits under a panel or the prompt bar
for (const light of [false, true]) for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 1440, height: 900 }, { width: 1024, height: 700 }, { width: 900, height: 700 }]) {
  const T = `${light ? 'light' : 'dark'} ${vp.width}x${vp.height}`, phone = vp.width < 900;
  const page = await open(vp, light);
  // shrink the print volume through Settings so the body is too big for the bed
  if (!(await page.isVisible('#gear'))) await page.click('#sb-more'); await page.click('#gear'); await page.fill('#s-pv', '30,30,30'); await page.click('#sclose');
  await page.waitForTimeout(1500);
  const txt = await page.$eval('#stats', (e) => e.innerText);
  assert.match(txt, /too big for the print bed/, T + ': plain words for an oversize body');
  assert.ok(!/off plate/.test(txt), T + ': the old wording is gone');
  assert.match(await page.$eval('#stats .warn', (e) => e.title), /30 × 30 × 30 mm print volume/, T + ': build volume in the title');
  const check = async (what) => {
    const bad = await page.evaluate(() => {
      const vis = (e) => { if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return r.width && r.height ? r : null; };
      const s = vis(document.querySelector('#stats')); if (!s) return { hidden: true };
      const out = [], hit = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
      for (const sel of ['#left', '#bottom', '#reply', '#ptabs', '#rail', '#inspsec', '.hdr,header,#top', '#dock']) { const r = vis(document.querySelector(sel)); if (r && hit(s, r)) out.push(sel); }
      if (s.left < 0 || s.right > innerWidth + 0.5 || s.top < 0 || s.bottom > innerHeight) out.push('off screen');
      return { out, s: [s.left, s.top, s.right, s.bottom].map(Math.round) };
    });
    assert.ok(bad.hidden || bad.out.length === 0, `${T} (${what}): stats overlaps ${bad.out} at ${bad.s}`);
  };
  await check('no panel');
  if (phone) { await openPane(page, 'layers'); await page.waitForTimeout(400); await check('layers sheet'); await openPane(page, 'params'); await page.waitForTimeout(400); await check('params sheet'); }
  else { await page.click('.ptabs [data-pane=params]'); await page.waitForTimeout(300); await check('params panel'); }
  await shot(page, `stats-${T.replace(/ /g, '-')}`); await page.context().close();
}
assert.deepEqual(errors, [], 'no page errors');
await browser.close(); srv.close();
console.log('test_ui_bugs: ok');
