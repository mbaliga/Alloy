// Drives docs/DEMO_SCRIPT.md in a real browser, step by step, through the real UI (clicks and touch taps), on a STEP built in code.
// At every state the script visits it harvests what the app shows (visible text, accessible names, titles, placeholders, option and
// field values) into one corpus, so test_demo_script.mjs can assert that every UI phrase the script quotes exists in the built app,
// and it checks the layout rules the demo depends on (the Layers sheet above the prompt, the opened reply card off the model centre,
// no "null"/"undefined"/"NaN" in any visible text, the report labels equal the pane labels). Used by test_demo_script.mjs; run alone:
//   PLAYWRIGHT=... node tools/demo-drive.mjs desktop|phone     (needs dist built; serves it itself)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DIST = path.resolve(here, '..', 'dist');

/** A static server for dist with an absolute root (a rebuild never leaves it serving a deleted directory). */
export function serveDist(root = DIST) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png', '.alloyext': 'application/zip' };
  const srv = http.createServer((q, s) => {
    const u = q.url.split('?')[0], f = path.join(root, u === '/' ? 'index.html' : u);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
  }).listen(0);
  return { srv, url: `http://localhost:${srv.address().port}/` };
}

/** What the page shows right now, as plain strings: visible text nodes, accessible names, titles, tips, placeholders, option and field values. */
const HARVEST = () => {
  const out = new Set(), bad = [];
  const vis = (e) => { for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || x.hidden || +cs.opacity === 0) return false; } const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const add = (t) => { t = String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); if (t) out.add(t); };
  const root = document.body;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) { const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|OPTION)$/.test(p.tagName)) continue; if (!vis(p)) continue; add(n.textContent); }
  for (const e of root.querySelectorAll('*')) {
    if (e.tagName === 'OPTION') { const s = e.closest('select'); if (s && vis(s)) add(e.textContent); continue; }
    if (!vis(e)) continue;
    for (const a of ['aria-label', 'title', 'placeholder', 'data-tip', 'data-lbl', 'alt']) if (e.getAttribute && e.getAttribute(a)) add(e.getAttribute(a));
    if (e.tagName === 'INPUT' && e.type !== 'password') add(e.value);
  }
  // the visible text as a person reads it (block breaks kept): the "null" / "undefined" / "NaN" check runs on this and on the input values
  const txt = document.body.innerText + '\n' + [...document.querySelectorAll('input,textarea,select')].filter(vis).map((i) => (i.type === 'password' ? '' : i.value)).join('\n');
  for (const m of txt.matchAll(/(^|[^\w])(null|undefined|NaN)(?![\w])/g)) bad.push(txt.slice(Math.max(0, m.index - 30), m.index + 40).replace(/\s+/g, ' '));
  return { strings: [...out], bad };
};

/**
 * The UI phrases a script quotes: every "double-quoted" phrase and every **bold** label. Returns [{ phrase, section }] where section is the
 * "## " heading it sits under. `<name>` stands for any text and a lone N or M for a number; "..." / "…" at the end are dropped.
 */
export function scriptPhrases(doc) {
  const out = []; let section = '';
  for (const line of doc.split('\n')) {
    const h = line.match(/^##\s+(.*)/); if (h) { section = h[1]; continue; }
    for (const m of line.matchAll(/"([^"\n]{1,200})"|\*\*([^*\n]{1,200})\*\*/g)) out.push({ phrase: (m[1] ?? m[2]).trim(), section });
  }
  return out;
}
/** The pattern a quoted phrase must match in the app's text (case-insensitive: the app's labels are upper-cased by CSS and the script quotes them as read). */
export function phraseRegex(phrase) {
  const core = phrase.replace(/\s*(\.\.\.|…)\s*$/, '').replace(/[.:;,]\s*$/, '').trim();
  const src = core.split(/(<[^>]+>|\bN\b|\bM\b|\.\.\.)/).map((t, i) => (i % 2 ? (t === '...' ? '[^\\n]*?' : t[0] === '<' ? '[^\\n]+?' : '\\d+') : t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'))).join('');
  return new RegExp(src, 'i');
}

/**
 * Drive the whole script. opts: { url, browser, phone, stepFile, vp, log(msg) }.
 * Returns { corpus: string[], steps: { name, bad[] }[], findings: string[] } where each finding is a broken rule (empty when clean).
 */
export async function driveScript(opts) {
  const { browser, url, phone, stepFile } = opts, log = opts.log || (() => {});
  const quick = !!opts.quick, vp = opts.vp || (phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  const corpus = new Set(), findings = [], steps = [], offerBands = [], byStep = {}; let trayOrder = [], keptRowButtons = []; const facts = {};
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true, ...(phone ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  const tag = phone ? 'phone' : 'desktop', bad = (what) => findings.push(`${tag}: ${what}`);
  const press = async (sel, o) => { const loc = page.locator(sel).first(); if (phone) await loc.tap({ timeout: 15000, ...o }); else await loc.click({ timeout: 15000, ...o }); };
  const settle = (ms = 350) => page.waitForTimeout(ms);
  const harvest = async (name) => {
    const r = await page.evaluate(HARVEST);
    for (const s of r.strings) corpus.add(s);
    byStep[name] = r.strings;
    for (const x of await page.evaluate(() => window.__replies || [])) corpus.add(x);
    steps.push({ name, bad: r.bad });
    for (const b of r.bad) bad(`"${b}" shows null/undefined/NaN after ${name}`);
  };
  const ready = (t = 120000) => page.waitForFunction(() => { const A = window.__af; return A && A.S.result && !A.S.busy; }, null, { timeout: t });
  const off = [];
  // the offline banner: every text it ever holds, so the script can quote the real sentences (null / undefined / NaN are caught here too)
  await page.addInitScript(() => {
    window.__replies = []; const rseen = new Set(); // every text the reply card held (it is replaced within seconds, so a snapshot can miss it)
    window.__banner = []; const seen = new Set();
    const rec = () => { const rp = document.querySelector('#reply'); if (rp && !rp.hidden) { const x = (rp.querySelector('.txt') || rp).textContent.replace(/\s+/g, ' ').trim(); if (x && !rseen.has(x)) { rseen.add(x); window.__replies.push(x); } } const t = document.querySelector('#offtoast'); if (t && !t.hidden) { const s = t.textContent.replace(/\s+/g, ' ').trim(); if (!seen.has(s)) { seen.add(s); window.__banner.push(s); } } };
    new MutationObserver(rec).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const goHome = async () => { await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 }); };

  // ── step 1 first (it is the first thing a visitor sees): the untouched starter, the no-key line, the offline banner
  await goHome(); await settle(1500);
  await harvest('1 load');
  if (phone && await page.evaluate(() => document.querySelector('#left').classList.contains('show'))) bad('phone: the Layers sheet is open at load (the script says it is closed)');
  const starter = await page.evaluate(() => document.body.innerText);
  if (!/Raspberry Pi Zero 2 W/.test(await page.evaluate(() => window.__af.S.project.name || '')) && !/Raspberry Pi Zero 2 W/.test(starter)) { /* the starter's name is checked below against the Layers heading */ }
  // phone: the sheet is closed at load; one tap on Model shows the starter's Layers
  if (phone) { await press('#pt-design'); await settle(600); await harvest('1 starter sheet'); if (!/Assembly: Raspberry Pi Zero 2 W/.test(await page.evaluate(() => document.querySelector('#p-layers').textContent))) bad('phone: Model does not show the starter\'s "Assembly: Raspberry Pi Zero 2 W"'); await press('#pt-design'); await settle(400); }
  // the no-key line (phone: real taps; the first tap folds the hint row away and opens the whole line, the second shortens it)
  const nk = async () => page.evaluate(() => { const e = document.querySelector('#nokey'), t = e && e.querySelector('.nk-t'); if (!e || e.hidden || !t) return null; const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, xp: e.classList.contains('xp'), exp: t.getAttribute('aria-expanded'), full: t.scrollWidth <= t.clientWidth + 1 }; });
  const n0 = await nk();
  if (!n0) bad('the No AI key line is not showing on a fresh load');
  else {
    if (phone) {
      if (n0.h < 40 || n0.w < 40) bad(`the No AI key line is not a 44 px tap target (${Math.round(n0.w)} x ${Math.round(n0.h)})`);
      await page.touchscreen.tap(n0.x, n0.y); await settle(500);
      const n1 = await nk(); if (!n1 || !n1.xp || n1.exp !== 'true' || !n1.full) bad('tapping the No AI key line does not open it over all its lines');
      else {
        await harvest('1 no-key line open');
        await page.touchscreen.tap(n1.x, n1.y); await settle(500);
        const n2 = await nk(); if (!n2 || n2.xp) bad('a second tap on the No AI key line does not shorten it');
      }
    } else {
      const t = await page.evaluate(() => document.querySelector('#nokey .nk-t').title);
      if (!/^No AI key: working offline with simple rules\. Add one in Settings\.$/.test(t)) bad('the No AI key line has no hover text with the whole sentence');
    }
  }
  // the banner is read over about 12 s of a first visit: every state of it was recorded by the observer above
  await page.waitForFunction(() => /^Ready offline/.test((window.__banner || []).slice(-1)[0] || '') || (window.__banner || []).length > 3, null, { timeout: 60000 }).catch(() => {});
  await settle(500);
  const banner = await page.evaluate(() => window.__banner);
  for (const b of banner) { corpus.add(b); if (/\b(null|undefined|NaN)\b/.test(b)) bad(`the offline banner reads "${b}"`); }
  const states = { notReady: banner.find((b) => /^Not ready yet: stay online until this finishes\. The first visit has to be online\. 0 of \d+ files saved\./.test(b)), partial: banner.find((b) => /\b[1-9]\d* of \d+ files saved\./.test(b)), ready: banner.find((b) => /^Ready offline: \d+ files, \d+ MB/.test(b)) };
  for (const [k, v] of Object.entries(states)) if (!v) bad(`the offline banner never showed its "${k}" state: ${JSON.stringify(banner.slice(0, 3))}`);
  offerBands.push(states);
  await harvest('1 banner');
  await page.evaluate(() => { try { window.__af && 0; } catch (_) {} });

  // ── step 0: Settings
  const openSettings = async () => { if (phone) { await press('#sb-more'); await settle(); } await press('#gear'); await page.waitForSelector('#settings[open]'); await settle(); };
  await openSettings();
  await harvest('0 settings');
  const closeSettings0 = async () => { await press('#sclose'); await settle(); if (phone) await page.evaluate(() => { const b = document.querySelector('#sb-more'); if (b.getAttribute('aria-expanded') === 'true') b.click(); }); };
  // Settings opened and closed with nothing changed: what is still on screen (the script says what goes away)
  await closeSettings0(); await settle(500);
  facts.afterSettings = await page.evaluate(() => { const v = (e) => !!e && !e.hidden && e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none'; return { nokey: v(document.querySelector('#nokey')), banner: v(document.querySelector('#offtoast')), hint: v(document.querySelector('#reply')) }; });
  await openSettings();
  const providers = await page.evaluate(() => [...document.querySelectorAll('#s-provider option')].map((o) => o.value));
  for (const v of providers) { await page.selectOption('#s-provider', v); await settle(150); await harvest('0 settings ' + v); }
  const builtin = await page.evaluate(() => { const o = [...document.querySelectorAll('#s-provider option')].find((x) => /^Built-in Claude/.test(x.textContent)); return o && o.value; });
  const closeSettings = async () => { await press('#sclose'); await settle(); if (phone) await page.evaluate(() => { const b = document.querySelector('#sb-more'); if (b.getAttribute('aria-expanded') === 'true') b.click(); }); };
  const sendPrompt = async (text) => { await page.locator('#ask').click({ timeout: 15000 }); await page.fill('#ask', text); await press('#send'); await settle(1500); };
  if (builtin) { await page.selectOption('#s-provider', builtin); await closeSettings(); await sendPrompt('make it 3 mm taller'); await harvest('0 built-in claude prompt'); await openSettings(); }
  await page.selectOption('#s-provider', providers[0]);
  await closeSettings();

  // ── the chrome: header icons (names), the phone "..." rows, the page bar
  if (phone) { await press('#hmore'); await settle(); await harvest('header more (phone)'); await press('#hmore'); await settle(); }
  else await harvest('header (desktop)');

  const openImport = async () => { if (phone && !(await page.isVisible('#imp'))) { await press('#hmore'); await settle(); } await press('#imp'); await page.waitForSelector('#impdlg[open]'); await settle(); };
  const waitChecks = async () => { await page.waitForTimeout(400); await page.waitForFunction(() => { const b = document.querySelector('#run-checks'); return b && !/checking/.test(b.textContent) && window.__af.S.card && window.__af.S.card.res; }, null, { timeout: 120000 }); };
  const toCheckPane = async () => { await press('#pt-design'); await settle(500); if (phone && !(await page.evaluate(() => document.querySelector('#left').classList.contains('show')))) { await press('#pt-design'); await settle(500); } await press('[data-pane=check]'); await page.waitForSelector('#run-checks'); await settle(300); };
  const keptRows = () => page.evaluate(() => [...document.querySelectorAll('#p-layers .row, #p-layers .asmrow, #p-layers [data-id]')].filter((r) => /Kept from CASE_TOP/.test(r.textContent)).length);
  const shellTop = () => page.evaluate(() => +window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1].toFixed(1));
  const topIs = (v) => page.waitForFunction((v) => { const A = window.__af; if (A.S.busy || !A.S.result) return false; const b = A.S.result.bodies.find((x) => x.name === 'Shell'); return b && Math.abs(b.bbox.max[1] - v) < 0.06; }, v, { timeout: 240000 });
  async function openDetails(stepNo) {
    const det = page.locator('#reply .rc-det').first();
    if (!(await det.count()) || !(await det.isVisible())) { bad(`no DETAILS button on the reply at step ${stepNo}`); return; }
    await det.scrollIntoViewIfNeeded().catch(() => {});
    if (phone) await det.tap(); else await det.click();
    await settle(700);
    await harvest(`${stepNo} details open`);
    // desktop: the opened card lies off the middle of the model (a 5 x 5 grid over the central 25-75 % of the screen never hits it)
    const hits = await page.evaluate(({ W, H }) => { const bad = []; const card = document.querySelector('#reply'); for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const x = W * (0.25 + 0.5 * i / 4), y = H * (0.25 + 0.5 * j / 4); const e = document.elementFromPoint(Math.min(W - 1, x), Math.min(H - 1, y)); if (e && card && card.contains(e)) bad.push([Math.round(x), Math.round(y)]); } return bad; }, { W: vp.width, H: vp.height });
    if (!phone && hits.length) bad(`the opened reply card (DETAILS, step ${stepNo}) lies over the model centre at ${JSON.stringify(hits)}`);
    if (phone) { // a phone has no room for the rule: the card must at least end above the prompt row and stay on screen
      const g = await page.evaluate(() => { const r = document.querySelector('#reply').getBoundingClientRect(), a = document.querySelector('#ask').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, askTop: a.top, h: innerHeight }; });
      if (g.top < 0 || g.bottom > g.askTop + 1) bad(`phone: the opened reply card (step ${stepNo}) is off screen or over the prompt (${JSON.stringify(g)})`);
    }
    if (phone) await det.tap(); else await det.click();
    await settle(400);
  }

  if (!quick) {
  // ── step 2: import the board-plus-case assembly through the header Import menu
  await openImport(); await harvest('2 import menu');
  await press('#impclose'); await settle(300);
  await sendPrompt('make it 3 mm taller'); await ready(); // a real edit: the project is no longer the untouched starter, so the import asks first
  await openImport();
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), press('#impasm')]);
  await fc.setFiles(stepFile);
  await page.waitForSelector('#confirmdlg[open], dialog[open] .btn:has-text("Replace project")', { timeout: 15000 }).catch(() => bad('no "Import PCB assembly" confirmation after an edit'));
  await harvest('2 replace confirm');
  await press('dialog[open] button:has-text("Replace project")').catch(() => {});
  await page.waitForSelector('#design-enc', { timeout: 90000, state: 'attached' }); await settle(300); await harvest('2 import reply'); await ready(); await settle(800);
  if (phone) { await page.waitForSelector('#left.show', { timeout: 15000 }).catch(() => bad('the Layers sheet did not open by itself after the PCB import on a phone')); }
  await harvest('2 imported');
  const heading = await page.evaluate(() => document.querySelector('#p-layers').textContent || '');
  if (!/Assembly: /.test(heading)) bad('no "Assembly:" heading in Layers after the import');
  // the lid row: "..." tray
  const lid = await page.evaluate(() => { const r = [...document.querySelectorAll('#p-layers .asmrow')].find((x) => /CASE_TOP/.test(x.textContent)); return r ? r.dataset.part : null; });
  if (lid == null) bad('no CASE_TOP row in Layers');
  else {
    const moreSel = `#p-layers .asmrow[data-part="${lid}"] [data-act=more], #p-layers .asmrow[data-part="${lid}"] button[title^="More"]`;
    await press(moreSel); await settle(); await harvest('2 lid more tray');
    await press(moreSel); await settle();
  }

  // ── step 3: design the enclosure
  await press('#design-enc'); await settle(400); await harvest('3 designing');
  if (phone && await page.evaluate(() => document.querySelector('#left').classList.contains('show'))) bad('phone: the sheet did not close when design enclosure was pressed');
  await page.waitForFunction(() => { const A = window.__af; return A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && !A.S.busy && /ports open/.test((document.querySelector('#reply') || {}).textContent || ''); }, null, { timeout: 300000 });
  await settle(500); await harvest('3 designed');
  facts.shellTop0 = await page.evaluate(() => +window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1].toFixed(1));
  if (phone) { await press('#pt-design'); await settle(500); if (!(await page.evaluate(() => document.querySelector('#left').classList.contains('show')))) bad('phone: one tap on Model did not bring the sheet back after the design'); } // the sheet closed itself on design; Model brings it back

  // ── step 4: keep the clamp
  if (phone && !(await page.evaluate(() => document.querySelector('#left').classList.contains('show')))) await press('#pt-design');
  await page.click('[data-pane=layers]').catch(() => {});
  const lidSel = `#p-layers .asmrow[data-part="${lid}"] .nm`;
  if (!(await page.evaluate((l) => { const r = document.querySelector(`#p-layers .asmrow[data-part="${l}"]`); return r && r.classList.contains('sel'); }, lid))) await press(lidSel);
  await page.waitForSelector('[data-act=keep-region]:not([disabled])', { timeout: 15000 }); await page.locator('[data-act=keep-region]').first().scrollIntoViewIfNeeded();
  await press('[data-act=keep-region]'); await page.waitForSelector('[data-act=keep-end]'); await settle(); await harvest('4 keep panel');
  await press('[data-act=keep-end]'); await settle(); await harvest('4 clamp end');
  facts.keepBox = await page.evaluate(() => { const d = window.__af.S.keepDraft; return d && d.box ? d.box.map((v) => +(+v).toFixed(1)) : null; });
  if (phone) { await press('#pt-design'); await settle(500); await harvest('4 model closed'); await press('#pt-design'); await settle(500); }
  await press('[data-act=keep-apply]');
  await page.waitForFunction(() => window.__af.S.project.features.some((f) => f.type === 'keep_from'), null, { timeout: 15000 });
  if (await page.$('[data-act=keep-apply]')) bad('the Keep it button is still showing after the region was kept');
  if (phone && !(await page.evaluate(() => document.querySelector('#left').classList.contains('show')))) bad('phone: the sheet closed after Keep it (the script says it does not)');
  await page.waitForFunction((t) => { const A = window.__af; return !A.S.busy && A.S.result && A.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1] > t + 3; }, facts.shellTop0, { timeout: 240000 }); await settle(800); await harvest('4 kept');
  facts.shellTop1 = await page.evaluate(() => +window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1].toFixed(1));
  // DETAILS (script step 4): open it, then check where it lies
  await openDetails('4');
  // the Layers list rows and More tray for the kept rows
  const kept = await page.evaluate(() => [...document.querySelectorAll('#p-layers .row, #p-layers .asmrow, #p-layers [data-id]')].filter((r) => /Kept from CASE_TOP/.test(r.textContent)).length);
  if (kept < 2) bad(`step 4 expects two "Kept from CASE_TOP" rows, found ${kept}`);
  await harvest('4 kept rows');
  // Undo removes the rows and the Shell shrinks back; redo brings both back (each takes a rebuild)
  await press('#undo'); await topIs(facts.shellTop0).catch(() => bad(`step 4: Undo did not bring the Shell back to ${facts.shellTop0} mm`)); await settle(500);
  if ((await keptRows()) !== 0) bad('step 4: Undo left "Kept from CASE_TOP" rows in Layers');
  await press('#redo'); await topIs(facts.shellTop1).catch(() => bad(`step 4: redo did not bring the Shell back to ${facts.shellTop1} mm`)); await settle(500);
  if ((await keptRows()) < 2) bad('step 4: redo did not bring both rows back');
  // the kept row's own buttons and its More tray, in the order the app lists them
  const rowInfo = await page.evaluate(() => { const r = [...document.querySelectorAll('#p-layers .row')].find((x) => /Kept from CASE_TOP/.test(x.textContent) && x.querySelector('[title="More actions"],[aria-label="More actions"]')); if (!r) return null; const names = [...r.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.title || b.getAttribute('aria-label') || b.textContent.trim()); r.querySelector('[title="More actions"],[aria-label="More actions"]').click(); return names; });
  if (!rowInfo) bad('no kept row with a More actions button in Layers'); else { await settle(500); trayOrder = await page.evaluate(() => [...document.querySelectorAll('#ctxmenu button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim())); keptRowButtons = rowInfo; await harvest('4 kept row more tray'); await page.keyboard.press('Escape'); await settle(300); }


  // the Check pane before any analysis ran: the older verdict and the heat rows that say they are not run yet
  await press('[data-pane=check]'); await page.waitForSelector('#run-checks'); await settle(500); await harvest('4 check pane before the analyses');
  await press('#run-checks'); await waitChecks(); await settle(600); await harvest('4 check pane, run before the heat results');
  await page.click('[data-pane=layers]').catch(() => {});
  // ── step 5: Analysis -> Heat 3D, Coarse, run
  await press('#t-an'); await page.waitForSelector('#p-analyze', { state: 'visible' }); await settle(500); await harvest('5 analysis page');
  if (phone && (await page.isVisible('#ask'))) bad('phone: the prompt is still showing behind the Analysis sheet');
  await press('#p-analyze button:has-text("Heat 3D")'); await page.waitForSelector('#an-run', { timeout: 60000 }); await settle(400); await harvest('5 heat 3d ready');
  // Heat 3D is switched on but has not run: Check reads "incomplete" and its two heat rows say "Not run yet" (the older verdict step 7 warns about)
  await toCheckPane(); await page.evaluate(() => window.__af.runCard(false)); /* what the app itself does after every build: it never runs an analysis on its own */ await settle(1500); await waitChecks(); await harvest('5 check pane with Heat 3D not run');
  await press('#t-an'); await page.waitForSelector('#an-run', { timeout: 30000 }); await settle(500);
  await press('#an-more summary'); await settle(400); await harvest('5 settings open');
  const res = await page.evaluate(() => { const s = [...document.querySelectorAll('#an-settings select')].find((x) => [...x.options].some((o) => /Coarse/.test(o.textContent))); return s ? { id: s.id, v: [...s.options].find((o) => /Coarse/.test(o.textContent)).value } : null; });
  if (!res) bad('no Resolution select with a Coarse option under SETTINGS'); else { await page.evaluate((r) => { const s = r.id ? document.getElementById(r.id) : [...document.querySelectorAll('#an-settings select')].find((x) => [...x.options].some((o) => /Coarse/.test(o.textContent))); s.value = r.v; s.dispatchEvent(new Event('change', { bubbles: true })); }, res); await settle(300); }
  const runStart = Date.now(); await press('#an-run'); await page.waitForSelector('#an-result, #an-error', { timeout: 300000 }); await settle(600);
  if (await page.$('#an-error')) bad('Heat 3D ended in an error: ' + (await page.textContent('#an-error')).slice(0, 120));
  await harvest('5 heat 3d result');
  const voxel = () => page.evaluate(() => { const m = (document.querySelector('#an-result') || { textContent: '' }).textContent.match(/voxel ([\d.]+) mm/); return m ? +m[1] : null; });
  facts.voxelCoarse = await voxel(); facts.coarseMs = Date.now() - runStart;
  if (!facts.voxelCoarse) bad('step 5: the result has no "voxel <size> mm" line');
  // Normal: a smaller voxel, a longer run (the script says so); the previous result stays on screen while the rerun is in progress
  const setRes = (word) => page.evaluate((w) => { const s = [...document.querySelectorAll('#an-settings select')].find((x) => [...x.options].some((o) => new RegExp('^' + w).test(o.textContent))); if (!s) return false; s.value = [...s.options].find((o) => new RegExp('^' + w).test(o.textContent)).value; s.dispatchEvent(new Event('change', { bubbles: true })); return true; }, word);
  if (await setRes('Normal')) { await settle(300); const n0 = Date.now(); await press('#an-run'); await page.waitForFunction(() => document.querySelector('#an-run') && !document.querySelector('#an-cancel'), null, { timeout: 300000 }); await settle(800); facts.normalMs = Date.now() - n0; facts.voxelNormal = await voxel(); if (!(facts.voxelNormal < facts.voxelCoarse)) bad(`step 5: Normal did not give a smaller voxel (${facts.voxelNormal} vs ${facts.voxelCoarse} mm)`); }
  else bad('step 5: no Normal option under Resolution');
  // Heat (estimate) too, so both heat rows exist: the report then names the source of a row that would read twice
  const heatOpt = await page.evaluate(() => { const o = [...document.querySelectorAll('#p-analyze select[aria-label=Analysis] option')].find((x) => /^Heat \(estimate\)/.test(x.textContent)); return o && o.value; });
  if (!heatOpt) bad('no Heat (estimate) entry in the Analysis picker'); else await page.selectOption('#p-analyze select[aria-label=Analysis]', heatOpt);
  await settle(500); if (await page.$('#an-run')) { await press('#an-run'); await page.waitForSelector('#an-result, #an-error', { timeout: 120000 }); await settle(600); }
  await harvest('5 heat estimate result');
  // ── step 7: Model page -> Check -> run checks
  if (phone) { await press('#pt-design'); await settle(500); if (await page.evaluate(() => document.querySelector('#left').classList.contains('show'))) bad('phone step 7: the first tap on Model already opened the sheet (the script says it only leaves Analysis)'); }
  await toCheckPane(); await press('[data-pane=check]'); await page.waitForSelector('#run-checks'); await settle(400); await harvest('7 check pane before run'); await press('#run-checks');
  await waitChecks(); await settle(600);
  await harvest('7 check pane');
  facts.verdict = await page.evaluate(() => { const t = document.querySelector('#p-check').textContent; const m = t.match(/\d+ failing|all checks pass|incomplete: \d+ not run yet/); const g = t.match(/smallest ([\d.]+) mm/); return { verdict: m && m[0], gap: g && +g[1] }; });
  const paneLabels = await page.evaluate(() => [...document.querySelectorAll('#p-check .row .nm, #p-check .ckrow .nm, #p-check .nm')].map((e) => e.textContent.trim()).filter(Boolean));
  // ── step 8: Export -> Report (.html)
  const exportItem = async (lbl) => { if (!(await page.isVisible('#exp'))) { await press('#hmore'); await settle(300); } await press('#exp'); await page.waitForSelector('#expm button'); await harvest('export menu'); const [d] = await Promise.all([page.waitForEvent('download', { timeout: 180000 }), press(`#expm button:has-text("${lbl}")`)]); return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) }; };
  const rep = await exportItem('Report (.html)'); await settle(600); await harvest('8 report saved');
  const html = rep.bytes.toString('utf8');
  const rows = [...(html.match(/<h2>Scorecard<\/h2>[\s\S]*?<\/table>/) || [''])[0].matchAll(/<tr[^>]*><td><span class="mark [pfn]">[^<]*<\/span><\/td><td>([^<]*?)\s*(?:<span|<\/td>)/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&gt;/g, '>').replace(/&lt;/g, '<').trim());
  if (!rows.length) bad('no scorecard rows could be read from the saved report');
  const strip = (l) => l.replace(/ \((Heat|Heat 3D)\)$/, '');
  for (const r of rows) if (!paneLabels.some((p) => strip(r) === p)) bad(`the report row "${r}" is not a pane label`);
  for (const p of paneLabels) if (!rows.some((r) => strip(r) === p)) bad(`the pane row "${p}" is not in the report`);
  corpus.add(rep.name); for (const r of rows) corpus.add(r);
  for (const h of html.matchAll(/<h2>([^<]+)<\/h2>/g)) corpus.add(h[1]);
  for (const h of html.matchAll(/<span class="pill[^"]*">([^<]+)<\/span>/g)) corpus.add(h[1]);
  if (/\b(null|undefined|NaN)\b/.test(html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' '))) bad('the saved report has null/undefined/NaN in its text');
  // ── step 9: Export -> 3MF
  const m3 = await exportItem('3MF (print plate)'); await settle(800); await harvest('9 3mf saved');
  if (m3.bytes.subarray(0, 2).toString() !== 'PK') bad('the 3MF is not a zip');
  await openDetails('9');

  }

  // ── the Layers sheet (Overlays) and the prompt: the sheet always ends above the prompt row; the prompt takes a tap
  async function promptReachable(what) {
    const g = await page.evaluate(() => { const hit = (s) => { const a = document.querySelector(s); if (!a) return 'missing'; const r = a.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return a.contains(e) ? 'self' : (e ? (e.id || e.tagName + '.' + e.className) : 'none'); }; const d = document.querySelector('#layersdlg'), r = d.getBoundingClientRect(), a = document.querySelector('#ask').getBoundingClientRect(); return { open: d.open, bottom: r.bottom, askTop: a.top, ask: hit('#ask'), send: hit('#send') }; });
    if (g.ask !== 'self' || g.send !== 'self') bad(`${what}: the prompt or send is covered (${JSON.stringify(g)})`);
    if (g.open && g.bottom > g.askTop + 0.5) bad(`${what}: the Layers sheet ends below the top of the prompt row (${JSON.stringify(g)})`);
  }
  if (phone) {
    if (!quick) { await press('#layers-btn'); await page.waitForSelector('#layersdlg[open]'); await settle(500); await harvest('layers sheet (populated)'); await promptReachable('Layers sheet, populated list'); await press('#layers-btn'); await settle(300); await page.evaluate(() => { const d = document.querySelector('#layersdlg'); if (d.open) d.close(); }); }
    await press('#layers-btn'); await page.waitForSelector('#layersdlg[open]'); await settle(500);
    await harvest('layers sheet'); await promptReachable('Layers sheet');
    // import a model through the real header menu with the sheet open
    await openImport();
    const [fc2] = await Promise.all([page.waitForEvent('filechooser'), press('#imp-model')]);
    await fc2.setFiles(stepFile); await settle(1500); await ready(); await settle(6000);
    await promptReachable('Layers sheet after a Model import');
    await page.locator('#ask').tap({ timeout: 8000 }).catch(() => bad('the prompt could not be tapped with the Layers sheet open after an import'));
    await page.keyboard.type('x'); await page.keyboard.press('Backspace');
    // rotate: landscape and back
    const orig = vp; await page.setViewportSize({ width: orig.height, height: orig.width }); await settle(600); await promptReachable('Layers sheet in landscape');
    await page.setViewportSize(orig); await settle(600); await promptReachable('Layers sheet after rotating back');
    await press('#layers-btn'); await settle(300);
    await page.evaluate(() => { const d = document.querySelector('#layersdlg'); if (d.open) d.close(); });
  }
  await page.evaluate(() => { const A = window.__af; A.undo && 0; });

  const errorsOut = errors.slice();
  await ctx.close();
  return { corpus: [...corpus], facts, byStep, trayOrder, keptRowButtons, steps, findings, errors: errorsOut, banner, offerBands };
}

// run alone: PLAYWRIGHT=... node tools/demo-drive.mjs desktop|phone [step-file]
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
  const { srv, url } = serveDist();
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const phone = process.argv[2] === 'phone';
    const r = await driveScript({ browser, url, phone, stepFile: process.argv[3] || '/tmp/claude-0/oa1w/board-in-case.step', log: console.log });
    fs.writeFileSync(`/tmp/claude-0/oa1w/corpus-${phone ? 'phone' : 'desktop'}.json`, JSON.stringify(r, null, 1));
    console.log('findings:', r.findings.length ? r.findings : 'none'); console.log('errors:', r.errors);
  } finally { await browser.close(); srv.close(); }
}
