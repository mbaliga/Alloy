// Browser smoke test for A6e (Playwright). Part of `npm test` (needs PLAYWRIGHT and CHROME; without Playwright it says so and skips with exit 0):
//   npm run build && PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_register.mjs
// Install Joint and creep and Modes, run both (the register merges their flags, data gaps grouped and marked), set a duty profile and run again (a gap is resolved, the
// history says which revision and what preceded it; resolved flags stay listed and are filterable), the three exports (register CSV and markdown, test plan) are files with the
// expected first lines, the report zip carries them, Apply fix is one undo step and a run adds none, clearing the history is undone by one Undo.
// Then the same on a 390 px phone: no sideways scroll, touch targets of at least 36 px.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_register: Playwright is not available (set PLAYWRIGHT=/path/to/playwright/index.mjs).'); process.exit(0); }

const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const JC = 'xyz.mdhv.joint-creep', MOD = 'xyz.mdhv.modal';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
{ const nc = browser.newContext.bind(browser); browser.newContext = async (o) => { const c = await nc(o); await c.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} }); return c; }; }
const errors = [], nets = [];

async function open(viewport, mobile) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true, ...(mobile ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForSelector('#p-layers .row', { state: 'attached', timeout: 30000 });
  if (!(await page.isVisible('#gear'))) await page.click('#sb-more'); /* phone: the gear is in the status-bar sheet */ await page.click('#gear'); await page.click('#s-ext'); await page.waitForSelector('#extdlg[open]');
  for (const [sample, id] of [['joint-creep.alloyext', JC], ['modal.alloyext', MOD]]) { await page.click(`button[data-sample="${sample}"]`); await page.waitForSelector('#extconsent[open]'); await page.click('#extc-ok'); await page.waitForSelector(`.xpkg[data-ext="${id}"].on`); }
  await page.click('#extclose');
  return { ctx, page };
}
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && (() => { const l = document.querySelector('#p-analyze'); return !l || l.scrollWidth <= l.clientWidth + 1; })());
const smallTargets = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent && !e.classList.contains('i') && e.type !== 'checkbox' && (e.getBoundingClientRect().height < 36 || (e.getBoundingClientRect().width < 36 && e.tagName !== 'INPUT' && e.tagName !== 'SELECT'))).map((e) => e.outerHTML.slice(0, 90)), sel);
const run = async (page, id) => { await page.selectOption('#p-analyze select[aria-label="Analysis"]', id); await page.click('#an-run'); await page.waitForSelector('#an-cancel', { timeout: 10000 }).catch(() => {}); await page.waitForSelector('#an-run', { timeout: 280000 }); await page.waitForSelector('#risk-pane', { timeout: 120000 }).catch(async (e) => { throw new Error(`risk pane did not appear: ${e.message}`); }); await page.waitForFunction(() => !document.querySelector('#an-cancel')); };
const reg = (page) => page.$$eval('#risk-register [data-reg-flag]', (els) => els.map((e) => ({ id: e.dataset.regFlag, src: e.dataset.source, sev: e.dataset.severity, group: e.dataset.group, status: e.dataset.status })));
const U = (page) => page.evaluate(() => window.__af.S.undo.length);
const download = async (page, sel) => { const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click(sel)]); return { name: dl.suggestedFilename(), buf: fs.readFileSync(await dl.path()) }; };

async function flow(page, { phone }) {
  const bodies = await page.evaluate(() => window.__af.S.result.bodies.map((b) => b.name));
  await page.evaluate(({ bodies, MOD }) => {
    const A = window.__af, ops = [...bodies.map((b) => ({ op: 'set_body_material', body: b, material: 'petg' })), ...bodies.map((b, i) => ({ op: 'set_condition', list: 'mounts', item: { id: 'm' + i, kind: 'fixed', body: b, face: '-z' } })),
      { op: 'set_joint', joint: { id: 'J1', name: 'Clamp bolt', where: [0, 0, 0], axis: '+z', bolt: { size: 'M3', grade: '8.8', length_mm: 16 }, tightening: { mode: 'torque', method: 'nut_factor', torque_Nm: 0.9, nut_factor: 0.2 }, mu_clamp: 0.2, thread_locker: false, clamps: [{ body: bodies[0], thickness_mm: 6 }, { external: 'rail', material: 'steel-carbon', thickness_mm: 3 }], insert: 'none' } },
      { op: 'ext_set', id: MOD, key: 'settings', value: { quality: 'draft', backend: 'cpu', modes: 3 } }];
    A.commit(A.applyOps(A.S.project, ops, { actor: 'user' }).project);
  }, { bodies, MOD });
  await page.click('#t-an', { timeout: 10000 }); await page.waitForSelector('#an-run');
  const u0 = await U(page);
  // two analyses on one design: one revision, the register holds both packages' flags
  await run(page, `${JC}/joint-creep`); await run(page, `${MOD}/modal`);
  assert.equal(await U(page), u0, 'a run records its history without an undo step of its own');
  let rows = await reg(page); assert.ok(rows.some((r) => r.src.startsWith(JC)) && rows.some((r) => r.src.startsWith(MOD)), 'the register merges the flags of both packages: ' + JSON.stringify(rows.map((r) => r.src)));
  assert.match(await page.textContent('#reg-sources'), /Joint|joint/); assert.match(await page.textContent('#reg-sources'), /Mod|mode/i);
  const order = ['high', 'medium', 'low', 'info'], ranked = rows.filter((r) => r.group === 'ranked'), gaps = rows.filter((r) => r.group === 'data_gap');
  assert.ok(ranked.length > 0 && gaps.length > 0, 'ranked flags and data gaps'); assert.deepEqual(ranked.map((r) => r.sev), ranked.map((r) => r.sev).slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)), 'ranked by severity');
  assert.deepEqual(rows.map((r) => r.group).filter((g) => g !== 'resolved'), [...ranked.map(() => 'ranked'), ...gaps.map(() => 'data_gap')], 'data gaps are grouped after the ranked flags'); assert.match(await page.textContent('#reg-gaps'), /Data gaps \(\d+\)/);
  for (const el of await page.$$('#risk-register .regflag .ico')) assert.ok((await el.textContent()).trim().length >= 1, 'each register row has a shape as well as a word');
  { // r17 Q3: no two register rows read the same, and the header counts equal the rows it lists (data gaps included), the same tally as the card's RISK header
    const nm = await page.$$eval('#risk-register .regflag:not(.resolved)', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    assert.equal(new Set(nm).size, nm.length, 'every register row reads differently: ' + nm.join(' | '));
    const want = order.map((s) => `${rows.filter((r) => r.group !== 'resolved' && r.sev === s).length} ${s}`), head = await page.textContent('#reg-counts');
    for (const w of want) assert.ok(head.includes(w), `the register header counts what it lists (${w}): ${head}`);
    assert.match(head, new RegExp(`${gaps.length} of them data gaps?`));
  }
  let proj = await page.evaluate(() => window.__af.S.project.risk); assert.equal(proj.revisions.length, 1, 'both runs belong to one revision'); assert.equal(proj.revisions[0].analyses.length, 2);
  assert.ok(rows.every((r) => r.status === 'new'), 'the first run: every flag is new: ' + JSON.stringify([...new Set(rows.map((r) => r.status))]));
  assert.ok(rows.some((r) => r.id === 'duty:missing' && r.group === 'data_gap'), 'no duty profile is a data gap, never a default');
  // a duty profile: a design change. Run again: the gap is resolved, with the revision and what preceded it
  await page.selectOption('#duty-preset', 'handheld-light'); await page.waitForFunction(() => window.__af.S.project.analysis.conditions.duty);
  await page.waitForSelector('#reg-earlier', { timeout: 20000 }); assert.match(await page.textContent('#reg-earlier'), /no result for this design/, 'the modal result no longer matches: said, not claimed');
  await run(page, `${JC}/joint-creep`);
  proj = await page.evaluate(() => window.__af.S.project.risk); assert.equal(proj.revisions.length, 2, 'a changed design is the next revision'); assert.equal(proj.revisions[1].analyses.length, 1, 'only what was run is in it');
  rows = await reg(page); const resolved = rows.filter((r) => r.group === 'resolved');
  assert.ok(resolved.some((r) => r.id === 'duty:missing' && r.status === 'resolved'), 'the fixed data gap shows as resolved: ' + JSON.stringify(resolved));
  assert.ok(rows.some((r) => ['new', 'open', 'worsened', 'improved'].includes(r.status) && r.group !== 'resolved'), 'live flags carry a status');
  await page.click(`#risk-register .regflag[data-group="resolved"][data-reg-flag="duty:missing"]`); assert.match(await page.textContent('#risk-register .rdetail'), /resolved at revision 2/);
  assert.ok(!rows.some((r) => r.src.startsWith(MOD) && r.group !== 'resolved'), 'the modal flags are not shown as current');
  // filters
  await page.selectOption('#reg-view', 'resolved'); rows = await reg(page); assert.ok(rows.length > 0 && rows.every((r) => r.group === 'resolved'), 'the resolved filter shows resolved flags only');
  await page.selectOption('#reg-view', 'gaps'); rows = await reg(page); assert.ok(rows.every((r) => r.group === 'data_gap' || r.group === 'resolved') && rows.some((r) => r.group === 'data_gap'));
  await page.selectOption('#reg-view', 'all'); await page.click('#reg-resolved'); assert.equal((await reg(page)).filter((r) => r.group === 'resolved').length, 0, 'resolved hidden on request'); await page.click('#reg-resolved');
  assert.ok((await reg(page)).some((r) => r.group === 'resolved'), 'and shown again');
  // exports
  const csv = await download(page, '#reg-csv'); assert.match(csv.name, /_risk_register\.csv$/); const csvText = csv.buf.toString('utf8');
  assert.ok(csvText.startsWith('row_type,rank,group,status,source,id,mechanism,severity,confidence,body,where,metric,value,limit,margin,why,fix,fix_proposals,history\r\n'), csvText.slice(0, 120)); assert.match(csvText, /\r\nduty,/); assert.match(csvText, /\r\nassumption,/); assert.match(csvText, /resolved at revision 2/);
  const md = await download(page, '#reg-md'); assert.match(md.name, /_risk_register\.md$/); assert.ok(md.buf.toString('utf8').startsWith('# Risk register'), md.buf.toString('utf8').slice(0, 60)); assert.match(md.buf.toString('utf8'), /DATA GAPS/);
  const plan = await download(page, '#reg-plan'); assert.match(plan.name, /_test_plan\.md$/); const planText = plan.buf.toString('utf8');
  assert.ok(planText.startsWith('# Test plan (suggestions for a qualified lab)'), planText.slice(0, 80)); assert.match(planText, /not a certification/); assert.match(planText, /MIL-STD-810H method 516\.8/); assert.match(planText, /\[placeholder duty\]/);
  const zip = await download(page, '#an-report'); assert.match(zip.name, /_report\.zip$/); for (const n of ['report.md', 'risk-register.csv', 'risk-register.md', 'test-plan.md']) assert.ok(zip.buf.includes(Buffer.from(n)), `the report zip holds ${n}`);
  // Apply fix from the register: one undo step; the next run records which fix preceded it
  await page.selectOption('#reg-view', 'ranked'); const cands = await page.$$('#risk-register .regflag'); let applied = null;
  for (const c of cands) { await c.click(); const b = await page.$('#risk-register .rdetail [data-apply-fix]'); if (b) { applied = await b.getAttribute('data-apply-fix'); break; } }
  assert.ok(applied, 'a register flag offers a typed-op fix');
  const uBefore = await U(page); await page.click(`#risk-register .rdetail [data-apply-fix="${applied}"]`); await page.waitForFunction((n) => window.__af.S.undo.length === n + 1, uBefore); assert.equal(await U(page), uBefore + 1, 'Apply fix is one undo step');
  await run(page, `${JC}/joint-creep`); assert.equal(await U(page), uBefore + 1, 'the run after it adds none');
  proj = await page.evaluate(() => window.__af.S.project.risk); assert.equal(proj.revisions.length, 3); assert.match(proj.revisions[2].after, /^fix: /, 'the revision names the fix that preceded it');
  await page.selectOption('#reg-view', 'all'); assert.ok((await reg(page)).some((r) => ['improved', 'worsened', 'open'].includes(r.status)), 'status after the fix');
  // clear the history: one undo step, and Undo brings it back
  await page.click('#reg-clear'); await page.waitForFunction(() => !window.__af.S.project.risk); await page.click('#undo'); await page.waitForFunction(() => window.__af.S.project.risk && window.__af.S.project.risk.revisions.length === 3);
  if (phone) assert.equal(await noSideways(page), true, 'no sideways scroll with the register open: ' + JSON.stringify(await page.evaluate(() => { const p = document.querySelector('#p-analyze').getBoundingClientRect(); return [document.documentElement.scrollWidth, innerWidth, document.querySelector('#p-analyze').scrollWidth, document.querySelector('#p-analyze').clientWidth, [...document.querySelectorAll('#p-analyze *')].filter((e) => e.getBoundingClientRect().right > p.left + document.querySelector('#p-analyze').clientWidth + 0.5 && e.offsetParent).slice(0, 6).map((e) => e.tagName + '.' + e.className + '#' + e.id + ' ' + Math.round(e.getBoundingClientRect().right))]; })));
}

for (const [name, vp, mobile] of [['desktop', { width: 1280, height: 860 }, false], ['phone', { width: 390, height: 844 }, true]]) {
  const { ctx, page } = await open(vp, mobile);
  await flow(page, { phone: mobile });
  assert.equal(await noSideways(page), true, `no sideways scroll on ${name}`);
  if (mobile) assert.deepEqual(await smallTargets(page, '#risk-register button, #risk-register select, #risk-register .regflag, #risk-register summary'), [], `touch targets of the register are at least 36 px on ${name}`);
  await ctx.close();
}
assert.deepEqual(errors, [], 'no page errors'); assert.deepEqual(nets, [], 'no request leaves the origin');
await browser.close(); srv.close();
console.log('ok test_ui_register');
