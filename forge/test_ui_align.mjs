// One grid for the whole periphery (Playwright). For every viewport x theme x edge mode (vignette / boxes) and a few states (rest, reply + selection, a sheet open on a compact screen)
// it collects the boxes of the peripheral elements (listed by id below) and checks: elements stacked in one column share left and right edges (1 px), the bottom stack (note, reply,
// selection bar, tools + prompt row, page bar) is one column, the header cluster and the Inspector share both edges, tools pill and prompt pill are one row (same height, radius,
// centre), at most N distinct left / right edges for the whole periphery (printed on failure), the same radius and the same inner padding everywhere, no overlaps, nothing clipped,
// status-bar items on one centre line with even spacing. Needs a browser:
//   PLAYWRIGHT=/path/to/playwright/index.mjs node test_ui_align.mjs        (SHOTS=<dir> saves a screenshot per case; ONLY=1280 limits to one width)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_align: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/?start=box`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const errors = [];
const VIEWS = [
  ['1440x900', { width: 1440, height: 900 }, false], ['1280x720', { width: 1280, height: 720 }, false], ['1024x768', { width: 1024, height: 768 }, true],
  ['390x844', { width: 390, height: 844 }, true], ['852x393', { width: 852, height: 393 }, true],
];
// the periphery, by id: [name, selector]. The no-key note is a card of its own only when it sits alone (a child of #bottom); with the first-screen hint it is a chip inside that one slim row (src/hint-row.js)
const EL = {
  hdrL: 'header .hl', hdrR: '#topbar', insp: '#inspsec', left: '#left', note: '#bottom>#nokey', reply: '#reply', selbar: '#selbar', dock: '#dock', prompt: '#promptbar',
  bar: '#botstrip', toast: '#offtoast', stats: '#stats', triad: '#viewkit', rail: '#rail', legend: '#legend',
};
const COLUMN = ['note', 'reply', 'selbar', 'dock', 'prompt', 'bar']; // the bottom stack
const TOL = 1;

function collect() {
  const px = (v) => parseFloat(v) || 0;
  const probe = document.createElement('div'); probe.style.cssText = 'position:fixed;visibility:hidden;left:0;top:0;height:0'; document.body.append(probe); // custom properties hold calc() text: measure them
  const tok = (n) => { probe.style.width = `var(${n})`; return probe.getBoundingClientRect().width; };
  const out = { W: innerWidth, H: innerHeight, tok: { edge: tok('--edge'), pad: tok('--bar-pad'), padx: tok('--pad-x'), ctl: tok('--ctl'), gap: tok('--gap'), rowh: tok('--bar-h'), r: tok('--bar-r') }, el: {}, sb: [] };
  for (const [k, sel] of Object.entries(window.__EL)) {
    const e = document.querySelector(sel); if (!e) continue;
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e); if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
    const kids = [...e.querySelectorAll('button,textarea,input:not([type=file]),img,.nk-i,.btn-add,[data-itoggle]')].filter((c) => { const b = c.getBoundingClientRect(), s = getComputedStyle(c); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !c.closest('[hidden],#sbitems:not(:is(#sbitems))') && s.position !== 'absolute'; }).map((c) => c.getBoundingClientRect());
    const first = kids.length ? kids.reduce((a, b) => (b.left < a.left ? b : a)) : null, last = kids.length ? kids.reduce((a, b) => (b.right > a.right ? b : a)) : null;
    out.el[k] = { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height, cy: (r.top + r.bottom) / 2, rad: cs.borderTopLeftRadius, padL: px(cs.paddingLeft), padR: px(cs.paddingRight), inL: first ? first.left - r.left : null, inR: last ? r.right - last.right : null, show: e.classList.contains('show') };
  }
  const items = [...document.querySelectorAll('#sbitems > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).display !== 'none'; });
  probe.remove();
  out.sb = items.map((e) => { const r = e.getBoundingClientRect(); return { id: e.id || e.className, sep: e.classList.contains('sbsep'), l: r.left, r: r.right, cy: (r.top + r.bottom) / 2, h: r.height }; });
  const pt = document.querySelector('#ptabs'), st = document.querySelector('#statusbar'), bar = document.querySelector('#botstrip');
  const c = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
  out.cy = { tabs: c(pt), status: c(st), bar: c(bar) };
  return out;
}

function check(T, d, state) {
  const E = d.el, errs = [], need = (c, m) => { if (!c) errs.push(m); };
  const keys = Object.keys(E), compact = d.W < 900, fmt = (k) => `${k}[${E[k].l.toFixed(1)}..${E[k].r.toFixed(1)}]`;
  const sheet = state === 'sheet' || (compact && !!(E.insp && E.insp.show)); // a sheet opened by a selection covers the stack on purpose
  // 1. the bottom stack is one column: every row has the same left and right edge; tools + prompt are either one row (union) or each a full row
  if (!sheet) {
    const rows = [];
    for (const k of ['note', 'reply', 'selbar']) if (E[k]) rows.push([k, E[k].l, E[k].r]);
    const dk = E.dock, pk = E.prompt;
    if (dk && pk && Math.abs(dk.cy - pk.cy) <= TOL) rows.push(['dock+prompt', Math.min(dk.l, pk.l), Math.max(dk.r, pk.r)]);
    else { if (dk) rows.push(['dock', dk.l, dk.r]); if (pk) rows.push(['prompt', pk.l, pk.r]); }
    const L = rows[0][1], R = rows[0][2];
    for (const [k, l, r] of rows) need(Math.abs(l - L) <= TOL && Math.abs(r - R) <= TOL, `the bottom stack is one column: ${k} ${l.toFixed(1)}..${r.toFixed(1)} vs ${rows[0][0]} ${L.toFixed(1)}..${R.toFixed(1)}`);
    if (dk && pk && Math.abs(dk.cy - pk.cy) <= TOL) { need(Math.abs(dk.h - pk.h) <= TOL, `tools and prompt are one row: heights ${dk.h} vs ${pk.h}`); need(dk.rad === pk.rad, `tools and prompt share a radius ${dk.rad} vs ${pk.rad}`); need(Math.abs(pk.l - dk.r) <= d.tok.pad * 2 + 4 || Math.abs(dk.l - pk.r) <= d.tok.pad * 2 + 4, `tools and prompt are neighbours (gap ${Math.min(Math.abs(pk.l - dk.r), Math.abs(dk.l - pk.r))})`); }
    const ask = d.ask, nk = d.nkText;
    if (d.W < 760 && E.note && E.prompt && ask != null && nk != null && Math.abs(E.prompt.l - E.note.l) <= TOL) // only when the prompt starts at the column's left edge: on a phone the tools button sits left of it now need(Math.abs(ask - nk) <= TOL, `note text starts at x=${nk.toFixed(1)} but the prompt text at x=${ask.toFixed(1)}`);
    // the stack is compact and centred on a wide window (one width, <= 720), and uses the window margin on a narrow one
    if (d.W >= 760) need(Math.abs((L + R) / 2 - d.W / 2) <= TOL && R - L <= 720 + TOL, `the stack is compact and centred: ${L.toFixed(1)}..${R.toFixed(1)} in ${d.W}`); else need(Math.abs(L - d.tok.edge) <= TOL && Math.abs(d.W - R - d.tok.edge) <= TOL, `the stack uses the window margin ${d.tok.edge}: ${L.toFixed(1)}..${R.toFixed(1)} in ${d.W}`);
  }
  // 2. header cluster and Inspector share both edges (same width); the logo group and the left panel too
  if (E.insp && E.hdrR && !compact) need(Math.abs(E.insp.l - E.hdrR.l) <= TOL && Math.abs(E.insp.r - E.hdrR.r) <= TOL, `Inspector ${fmt('insp')} vs header cluster ${fmt('hdrR')}`);
  if (E.insp && E.hdrR && compact) {
    const span = [Math.min(E.hdrL ? E.hdrL.l : 1e9, E.hdrR.l), E.hdrR.r];
    const ok = (Math.abs(E.insp.l - E.hdrR.l) <= TOL && Math.abs(E.insp.r - E.hdrR.r) <= TOL) || (Math.abs(E.insp.l - span[0]) <= TOL && Math.abs(E.insp.r - span[1]) <= TOL) || (E.hdrL && Math.abs(E.insp.l - E.hdrL.l) <= TOL && Math.abs(E.insp.r - E.hdrL.r) <= TOL);
    need(ok, `Inspector ${fmt('insp')} shares both edges with the header cluster ${fmt('hdrR')}, the logo group ${E.hdrL ? fmt('hdrL') : '-'} or the header's span ${span.map((x) => x.toFixed(1))}`);
  }
  if (E.left && E.hdrL && !compact) need(Math.abs(E.left.l - E.hdrL.l) <= TOL && Math.abs(E.left.r - E.hdrL.r) <= TOL, `left panel ${fmt('left')} vs logo group ${fmt('hdrL')}`);
  if (E.hdrL && E.hdrR) { need(Math.abs(E.hdrL.cy - E.hdrR.cy) <= TOL && Math.abs(E.hdrL.h - E.hdrR.h) <= TOL, `header groups share a row: ${E.hdrL.t}/${E.hdrL.h} vs ${E.hdrR.t}/${E.hdrR.h}`); }
  // 3. right column: stats, triad and navigation bar end at the window margin, like everything else on the right
  // r16 (changed on purpose): under 600 px the readout lives under the header at the left margin, left of the navigation bar (out of the middle of the view)
  const statsTop = d.W < 600 && E.stats;
  if (statsTop && !sheet) { need(Math.abs(E.stats.l - d.tok.edge) <= TOL, `stats starts at the left margin on a phone: ${E.stats.l.toFixed(1)} vs ${d.tok.edge}`); if (E.rail) need(E.rail.l - E.stats.r >= d.tok.gap - TOL, `stats is as wide as its words and ends at least one --gap left of the navigation bar on a phone: ${(E.rail.l - E.stats.r).toFixed(1)} vs ${d.tok.gap}`); }
  for (const k of ['stats', 'triad', 'rail', 'hdrR', 'insp']) if (E[k] && !(sheet && k !== 'hdrR') && !(k === 'stats' && statsTop)) need(Math.abs(d.W - E[k].r - d.tok.edge) <= TOL, `${k} ends at the right margin: gap ${(d.W - E[k].r).toFixed(1)} vs ${d.tok.edge}`);
  if (E.triad && E.bar && d.W >= 1200 && d.H >= 600) need(Math.abs(E.bar.t - E.triad.b - d.tok.gap) <= TOL, `the triad's bottom is one --gap above the page bar: bar top ${E.bar.t.toFixed(1)}, triad bottom ${E.triad.b.toFixed(1)}, gap ${d.tok.gap}`);
  for (const k of ['hdrL', 'left']) if (E[k] && !(sheet && k === 'left')) need(Math.abs(E[k].l - d.tok.edge) <= TOL, `${k} starts at the left margin: ${E[k].l.toFixed(1)} vs ${d.tok.edge}`);
  // 4. row heights and radii: one family
  const rowH = d.tok.rowh;
  for (const k of ['hdrL', 'hdrR', 'bar']) if (E[k]) need(Math.abs(E[k].h - rowH) <= TOL, `${k} height ${E[k].h.toFixed(1)} is the row height ${rowH}`);
  for (const k of ['dock', 'prompt']) if (E[k] && !E[k].open) need(Math.abs(E[k].h - rowH) <= TOL, `${k} height ${E[k].h.toFixed(1)} is the row height ${rowH}`);
  for (const k of keys) if (k !== 'stats' && k !== 'triad' && !(k === 'rail' && false)) need(parseFloat(E[k].rad) === d.tok.r, `${k} radius ${E[k].rad} is the bar radius ${d.tok.r}px`);
  // 5. inner padding: the first and last control of a bar sit --bar-pad from its edge; cards pad their text by --pad-x
  for (const k of ['hdrL', 'hdrR', 'dock', 'prompt', 'bar', 'note']) if (E[k] && E[k].inL != null && !(k === 'prompt' && d.promptOpen)) {
    need(Math.abs(E[k].inL - d.tok.pad) <= TOL + 0.5 && Math.abs(E[k].inR - d.tok.pad) <= TOL + 0.5, `${k} first/last content inset ${E[k].inL.toFixed(1)}/${E[k].inR.toFixed(1)} vs --bar-pad ${d.tok.pad}`);
  }
  for (const k of ['insp', 'left']) if (E[k] && !sheet) need(Math.abs(E[k].padL - d.tok.padx) <= 0.6 && Math.abs(E[k].padR - d.tok.padx) <= 0.6, `${k} padding ${E[k].padL}/${E[k].padR} is --pad-x ${d.tok.padx}`);
  // 6. nothing clipped by the viewport; no overlaps (a sheet is meant to cover the stack)
  for (const k of keys) need(E[k].l >= -0.5 && E[k].t >= -0.5 && E[k].r <= d.W + 0.5 && E[k].b <= d.H + 0.5, `${k} is clipped by the viewport: ${E[k].l.toFixed(1)},${E[k].t.toFixed(1)},${E[k].r.toFixed(1)},${E[k].b.toFixed(1)} in ${d.W}x${d.H}`);
  if (!sheet) for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const a = E[keys[i]], b = E[keys[j]]; if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) need(false, `${keys[i]} overlaps ${keys[j]}`); }
  // 7. distinct edges for the whole periphery (the grid: margin, the cluster width and the left panel width, the tools/prompt split, the right column's own widths)
  const lefts = new Set(), rights = new Set(); const add = (s, v) => { for (const x of s) if (Math.abs(x - v) <= TOL) return; s.add(+v.toFixed(1)); };
  if (!sheet) for (const k of keys) { if (!['stats', 'triad', 'rail'].includes(k)) add(lefts, E[k].l); if (!(k === 'stats' && statsTop)) add(rights, E[k].r); } // the right column's items are right-aligned: their left edge is their own width
  need(lefts.size <= d.N.L, `${lefts.size} distinct left edges (> ${d.N.L}): ${[...lefts].sort((a, b) => a - b).join(', ')}`);
  need(rights.size <= d.N.R, `${rights.size} distinct right edges (> ${d.N.R}): ${[...rights].sort((a, b) => a - b).join(', ')}`);
  // 8. status bar: one centre line shared with the tabs and the bar; separators equal; the icons evenly spaced
  if (d.cy.tabs != null && d.cy.status != null) need(Math.abs(d.cy.tabs - d.cy.status) <= TOL && Math.abs(d.cy.tabs - d.cy.bar) <= TOL, `tabs ${d.cy.tabs} / status ${d.cy.status} / bar ${d.cy.bar} share a centre line`);
  const sb = d.sb;
  if (sb.length) {
    need(sb.every((x) => Math.abs(x.cy - sb[0].cy) <= TOL), `status items on one centre line: ${sb.map((x) => x.id + ':' + x.cy.toFixed(1)).join(' ')}`);
    const seps = sb.filter((x) => x.sep); need(seps.every((x) => Math.abs(x.h - seps[0].h) <= 0.5), 'separators are one height');
    const gaps = []; for (let i = 1; i < sb.length; i++) if (!sb[i].sep && !sb[i - 1].sep && !/sbread|kstate/.test(sb[i].id + sb[i - 1].id)) gaps.push(sb[i].l - sb[i - 1].r);
    need(gaps.every((g) => Math.abs(g - gaps[0]) <= TOL), `status items are evenly spaced: gaps ${gaps.map((g) => g.toFixed(1)).join(', ')}`);
  }
  if (errs.length) throw new Error(`${T}\n  - ` + errs.join('\n  - '));
}

let fails = 0, cases = 0;
for (const [name, vp, touch] of VIEWS.filter((v) => !process.env.ONLY || v[0].startsWith(process.env.ONLY))) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch && vp.width < 900, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 });
  await page.evaluate((EL) => { window.__EL = EL; }, EL);
  await page.waitForTimeout(500);
  for (const theme of ['dark', 'light']) {
    if ((await page.evaluate(() => window.__af.S.theme)) !== theme) { await page.evaluate(() => document.querySelector('#theme').click()); await page.waitForTimeout(1200); }
    for (const mode of ['vignette', 'boxes']) {
      await page.evaluate((m) => document.body.classList.toggle('vignette', m === 'vignette'), mode);
      for (const state of ['rest', 'sel', 'reply', ...(vp.width < 900 ? ['sheet'] : [])]) {
        const T = `${name} ${theme} ${mode} ${state}`;
        if (state === 'reply') await page.evaluate(() => { window.__af.replyCard.show('Wall is 2 mm. I made the lid 1 mm thicker and kept the vents where they were. Check the Params tab if you want to adjust it further.'); });
        if (state === 'sel') { await page.mouse.click(vp.width / 2, vp.height * 0.42); await page.waitForTimeout(400); }
        if (state === 'sheet') await page.evaluate(() => { document.querySelector('#inspsec').classList.add('show'); });
        await page.waitForFunction(() => { const b = document.querySelector('#bottom').getBoundingClientRect().top, v = parseFloat(document.documentElement.style.getPropertyValue('--bot-top')); return Math.abs(b - v) < 0.6; }, null, { timeout: 5000 }).catch(() => {}); // the measured stack top has caught up
        await page.waitForTimeout(250);
        const d = await page.evaluate(collect);
        d.N = { L: +(process.env.N_LEFT || 5), R: +(process.env.N_RIGHT || 5) };
        d.promptOpen = await page.evaluate(() => document.querySelector('#promptbar').classList.contains('open'));
        d.ask = await page.evaluate(() => { const a = document.querySelector('#ask'); if (!a || !a.getBoundingClientRect().width) return null; return a.getBoundingClientRect().left + parseFloat(getComputedStyle(a).paddingLeft); });
        d.nkText = await page.evaluate(() => { const a = document.querySelector('#bottom>#nokey .nk-t'); return a && a.getBoundingClientRect().width ? a.getBoundingClientRect().left : null; });
        if (shots) await page.screenshot({ path: path.join(shots, `${name}-${theme}-${mode}-${state}.png`) });
        if (state === 'sel' && !d.el.selbar) console.log(`note ${T}: the selection bar did not open (the click missed the model); not checked in this case`);
        cases++;
        try { check(T, d, state); } catch (e) { fails++; console.log(e.message); }
        if (state === 'sheet') await page.evaluate(() => { document.querySelector('#inspsec').classList.remove('show'); });
        if (state === 'sel') await page.keyboard.press('Escape');
        if (state === 'reply') await page.evaluate(() => { document.querySelector('#reply').hidden = true; });
      }
    }
  }
  await ctx.close();
}
assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
await browser.close(); srv.close();
if (fails) { console.log(`FAIL test_ui_align: ${fails} of ${cases} cases are out of line`); process.exit(1); }
console.log(`ok test_ui_align: ${cases} cases (viewport x theme x edge mode x state), one grid`);
