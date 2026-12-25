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
  await ctx.addInitScript(() => { window.__ALLOY_START_EMPTY__ = true; }); // the script starts on the empty start card; a fresh visit opens the Pi Zero starter until the owner decides (src/start-card.js START_EMPTY)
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
    const rec = () => { const rp = document.querySelector('#reply'); if (rp && !rp.hidden) { const x = (rp.querySelector('.txt') || rp).textContent.replace(/\s+/g, ' ').trim(); if (x && !rseen.has(x)) { rseen.add(x); window.__replies.push(x); } } const t = document.querySelector('#offtoast'); if (t && !t.hidden) { const s = t.textContent.replace(/\s+/g, ' ').trim(); if (!seen.has(s)) { seen.add(s); window.__banner.push(s); window.__bannerT = Date.now(); } } if (t && t.hidden && window.__bannerT && !window.__bannerGone) window.__bannerGone = Date.now(); };
    new MutationObserver(rec).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const goHome = async () => { await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 }); };

  // ── step 1 first (it is the first thing a visitor sees): the untouched starter, the no-key line, the offline banner
  await goHome(); await settle(1500);
  await harvest('1 load');
  if (phone && await page.evaluate(() => document.querySelector('#left').classList.contains('show'))) bad('phone: the Layers sheet is open at load (the script says it is closed)');
  // the first screen is the empty start: the grid and one card (Upload a PCB, the Pi Zero example), no model yet
  if (!(await page.evaluate(() => { const c = document.querySelector('#startcard'); return !!c && !c.hidden && !window.__af.S.project.features.length && !Object.keys(window.__af.S.project.assets).length; }))) bad('a fresh visit does not open on the empty start card');
  if (!/Upload a PCB first/.test(await page.evaluate(() => document.querySelector('#ask').dataset.full || document.querySelector('#ask').placeholder))) bad('the prompt does not ask for the board first on the empty start');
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
  // r18 dry1: unrelated taps (the no-key line above, the model) leave the banner up: it fades by itself about 15 s after its last change, or on OK
  const bannerUp = () => page.evaluate(() => { const t = document.querySelector('#offtoast'); return !!t && !t.hidden && getComputedStyle(t).display !== 'none'; });
  if (n0 && await page.evaluate(() => !!window.__bannerT && !window.__bannerGone)) {
    if (!(await bannerUp())) bad('the offline banner went away after a tap on the No AI key line');
    if (phone) await page.touchscreen.tap(vp.width * 0.4, vp.height * 0.45); else await page.mouse.click(vp.width * 0.4, vp.height * 0.3);
    await settle(500); if (!(await bannerUp())) bad('the offline banner went away after a tap on the model');
  }
  await page.waitForFunction(() => /^Ready offline/.test((window.__banner || []).slice(-1)[0] || '') || (window.__banner || []).length > 3, null, { timeout: 60000 }).catch(() => {});
  await settle(500);
  const banner = await page.evaluate(() => window.__banner);
  for (const b of banner) { corpus.add(b); if (/\b(null|undefined|NaN)\b/.test(b)) bad(`the offline banner reads "${b}"`); }
  const states = { notReady: banner.find((b) => /^Not ready yet: stay online until this finishes\. The first visit has to be online\. 0 of \d+ files saved\./.test(b)), partial: banner.find((b) => /\b[1-9]\d* of \d+ files saved\./.test(b)), ready: banner.find((b) => /^Ready offline: \d+ files, \d+ MB/.test(b)) };
  for (const [k, v] of Object.entries(states)) if (!v) bad(`the offline banner never showed its "${k}" state: ${JSON.stringify(banner.slice(0, 3))}`);
  offerBands.push(states);
  await harvest('1 banner');
  { // it fades by itself: about 15 s after its last change (the script says so)
    await page.waitForFunction(() => !!window.__bannerGone, null, { timeout: 40000 }).catch(() => {});
    const f = await page.evaluate(() => ({ last: window.__bannerT, gone: window.__bannerGone }));
    facts.bannerFade = f.gone && f.last ? +((f.gone - f.last) / 1000).toFixed(1) : null;
    if (!(facts.bannerFade >= 12 && facts.bannerFade <= 20)) bad(`the offline banner did not fade by itself about 15 s after its last change (${facts.bannerFade} s)`);
  }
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
  facts.modelField = {}; // step 0: which providers show the Model field (the script lists them)
  for (const v of providers) { await page.selectOption('#s-provider', v); await settle(150); await harvest('0 settings ' + v); facts.modelField[await page.evaluate((x) => document.querySelector(`#s-provider option[value="${x}"]`).textContent, v)] = await page.isVisible('#s-model'); }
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
    if (await page.evaluate(() => { const lg = document.querySelector('#legend'), rp = document.querySelector('#reply'); if (!lg || lg.hidden || getComputedStyle(lg).display === 'none') return false; const p = lg.getBoundingClientRect(), q = rp.getBoundingClientRect(); return p.width > 0 && p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5; })) bad(`the opened reply card (DETAILS, step ${stepNo}) covers the result legend`);
    if (phone) { // a phone has no room for the rule: the card must at least end above the prompt row and stay on screen
      const g = await page.evaluate(() => { const r = document.querySelector('#reply').getBoundingClientRect(), a = document.querySelector('#ask').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, askTop: a.top, h: innerHeight }; });
      if (g.top < 0 || g.bottom > g.askTop + 1) bad(`phone: the opened reply card (step ${stepNo}) is off screen or over the prompt (${JSON.stringify(g)})`);
    }
    if (phone) await det.tap(); else await det.click();
    await settle(400);
  }

  if (!quick) {
  // ── step 2: import the board-plus-case assembly through the header Import menu
  // the fallback: the Pi Zero 2 W example on the start card (the board alone, its assumed values labelled)
  await press('#sc-example'); await page.waitForFunction(() => Object.keys(window.__af.S.project.assets).length === 1, null, { timeout: 30000 }); await settle(800); await ready(); await harvest('1 example');
  if (!(await page.evaluate(() => document.querySelector('#startcard').hidden))) bad('the start card is still there after the example loaded');
  if (phone) {
    // "tap Model to see 'Assembly: Raspberry Pi Zero 2 W' and '10 solids'; the line is then a short chip in the hint row: tap it once (the hint row folds away and the line takes its own row), tap again to shorten it"
    const chip = () => page.evaluate(() => { const e = document.querySelector('#nokey'), t = e && e.querySelector('.nk-t'), rp = document.querySelector('#reply'); if (!e || e.hidden || !t) return null; const r = t.getBoundingClientRect(); return { inrow: e.classList.contains('inrow') && !!e.closest('#reply') && !rp.hidden && rp.dataset.passive === '1', xp: e.classList.contains('xp'), x: r.left + r.width / 2, y: r.top + r.height / 2, hit: (() => { const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && !!h.closest('#nokey'); })() }; });
    const c0 = await chip(); // null when step 0's Done already put the line away (the script's order); test_ui_newproject checks a fresh load
    await press('#pt-design'); await settle(600); await harvest('1 example sheet');
    const lay = await page.evaluate(() => document.querySelector('#p-layers').textContent);
    if (!/Assembly: Raspberry Pi Zero 2 W/.test(lay)) bad('phone: Model does not show the example\'s "Assembly: Raspberry Pi Zero 2 W"');
    if (!/10 solids/i.test(lay)) bad('phone: Model does not show the example\'s "10 solids"');
    const c1 = c0 && await chip(); if (c0 && (!c1 || !c1.inrow || !c1.hit)) bad('phone: after tapping Model the no-key line is not a short chip in the hint row: ' + JSON.stringify(c1));
    await press('#pt-design'); await settle(400);
    const c2 = c0 && await chip(); if (!c0) { /* the line was put away in step 0 */ } else if (!c2 || !c2.inrow || !c2.hit) bad('phone: after closing the sheet the no-key chip is not back in the hint row: ' + JSON.stringify(c2));
    else {
      await page.touchscreen.tap(c2.x, c2.y); await settle(500);
      const c3 = await chip(); if (!c3 || c3.inrow || !c3.xp) bad('phone: a tap on the no-key chip does not fold the hint row and open the line on its own row: ' + JSON.stringify(c3));
      else { await page.touchscreen.tap(c3.x, c3.y); await settle(400); const c4 = await chip(); if (!c4 || c4.xp) bad('phone: a second tap on the no-key line does not shorten it'); }
    }
  }
  await openImport(); await harvest('2 import menu');
  await press('#impclose'); await settle(300);
  await sendPrompt('make it 3 mm taller'); await ready(); // a real edit: the project is no longer the untouched example, so the import asks first
  await openImport();
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), press('#impasm')]);
  await fc.setFiles(stepFile);
  await page.waitForSelector('#confirmdlg[open], dialog[open] .btn:has-text("Replace project")', { timeout: 15000 }).catch(() => bad('no "Import PCB assembly" confirmation after an edit'));
  await harvest('2 replace confirm');
  await press('dialog[open] button:has-text("Replace project")').catch(() => {});
  await page.waitForSelector('#design-enc', { timeout: 90000, state: 'attached' }); await settle(300); await harvest('2 import after confirm'); await ready(); await settle(800);
  // New project (the header, a "..." row on a phone): the project has content, so it asks; the empty start has the card again; Upload a PCB there needs no question
  if (phone && !(await page.isVisible('#new'))) { await press('#hmore'); await settle(); }
  await press('#new'); await page.waitForSelector('dialog[open] .btn:has-text("Replace project")', { timeout: 15000 }).catch(() => bad('no confirmation from New project on a project with content')); await harvest('2 new project confirm');
  await press('dialog[open] button:has-text("Replace project")').catch(() => {});
  await page.waitForFunction(() => { const c = document.querySelector('#startcard'); return c && !c.hidden; }, null, { timeout: 15000 }).catch(() => bad('New project did not give the empty start card')); await settle(500); await harvest('2 empty again');
  { const [fc2] = await Promise.all([page.waitForEvent('filechooser'), press('#sc-upload')]); await fc2.setFiles(stepFile); }
  await page.waitForSelector('#design-enc', { timeout: 90000, state: 'attached' }); await settle(300);
  if (await page.evaluate(() => !!document.querySelector('dialog[open]'))) bad('Upload a PCB on the empty start asked for a confirmation');
  await harvest('2 import reply'); await ready(); await settle(800);
  { // r18 Q7: the words the card shows (not DETAILS) name the solid count and the board, whole; Design an enclosure is whole and on top at rest
    await page.waitForSelector('#reply [data-review=rules]', { timeout: 20000 }).catch(() => {}); await settle(1500);
    const g = await page.evaluate(() => { const b = document.querySelector('#reply'), sp = b.querySelector('.txt:not(.note)>span'), c = b.querySelector('[data-act=design-enclosure]'), cr = c && c.getBoundingClientRect(), at = cr && document.elementFromPoint((cr.left + cr.right) / 2, (cr.top + cr.bottom) / 2);
      return { text: sp ? sp.textContent : '', whole: !!sp && sp.scrollWidth <= sp.clientWidth + 1 && sp.scrollHeight <= sp.clientHeight + 1, chip: !!c && !c.classList.contains('rc-cut') && cr.left >= 0 && cr.right <= innerWidth && c.contains(at) }; });
    facts.importHead = g.text;
    if (!/^Read board-in-case: \d+ solids, board found, \d+ parts? to wrap(, old case \d+)?\.$/.test(g.text) || !g.whole) bad(`step 2: the reply card does not show the solids and the board whole: ${JSON.stringify(g)}`);
    if (!g.chip) bad(`step 2: Design an enclosure is not whole and on top at rest: ${JSON.stringify(g)}`);
  }
  if (phone) { // the sheet stays closed so the model fills the view; the reply's Parts chip opens it (DEMO_SCRIPT phone variant)
    if (await page.evaluate(() => document.querySelector('#left').classList.contains('show'))) bad('the Layers sheet opened by itself after the PCB import on a phone');
    await press('#reply [data-act=parts]').catch(() => bad('no Parts chip on the import reply on a phone'));
    await page.waitForSelector('#left.show', { timeout: 15000 }).catch(() => bad('the Parts chip did not open the Layers sheet on a phone'));
  }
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
  facts.styleOptions = await page.evaluate(() => [...document.querySelectorAll('#d-style option')].map((o) => o.textContent.trim())); // the Style list, in order (the script names each)
  await press('#design-enc');
  { // r18 dry1: the "building… N s" badge reads whole at rest while the model builds (a phone: its own slot, never cut behind DETAILS)
    let b = null; for (let i = 0; i < 80 && !b; i++) { b = await page.evaluate(() => { const e = document.querySelector('#reply .nsb'); if (!e) return null; const r = e.getBoundingClientRect(), at = (x) => { const h = document.elementFromPoint(x, r.top + r.height / 2); return !!h && e.contains(h); }; return { text: e.textContent, whole: r.width > 0 && at(r.left + 2) && at(r.left + r.width / 2) && at(r.right - 2) && e.scrollWidth <= e.clientWidth + 1 && r.left >= 0 && r.right <= innerWidth }; }); if (!b) await page.waitForTimeout(100); }
    facts.building = b;
    if (!b) bad('step 3: no "building" badge on the reply while the model builds');
    else if (!b.whole || !/^building… \d+ s$/.test(b.text)) bad(`step 3: the "building" badge does not read whole: ${JSON.stringify(b)}`);
  }
  await settle(400); await harvest('3 designing');
  if (phone && await page.evaluate(() => document.querySelector('#left').classList.contains('show'))) bad('phone: the sheet did not close when design enclosure was pressed');
  // the wait cue is what the card SHOWS (innerText of its words, DETAILS closed), never text hidden behind DETAILS: the measured sentence that replaces "Designed a fitted enclosure." (on a phone the words lead the one chip row, src/reply-card.js placeTxt)
  const SHOWN = "(() => { const t = document.querySelector('#reply .txt:not(.note)'); return t && !document.querySelector('#reply').hidden ? t.innerText.replace(/\\s+/g, ' ').trim() : ''; })()";
  await page.waitForFunction(`(() => { const A = window.__af, t = ${SHOWN}; return !!(A.S.result && A.S.result.bodies.some((b) => b.name === 'Shell') && !A.S.busy && t && !/^Designed a fitted enclosure\\.$/.test(t) && !/^Building/.test(t)); })()`, null, { timeout: 300000 });
  facts.designedReply = await page.evaluate(SHOWN);
  if (await page.evaluate(() => { const b = document.querySelector('#reply .rc-body'); return !!b && !b.hidden; })) bad('step 3: the reply had DETAILS open when its wait cue was read');
  await page.waitForSelector('#reply [data-act=slimmer]', { timeout: 15000 }).catch(() => {});
  await settle(500); await harvest('3 designed');
  if (phone) { // the phone reply row: below 75 % + 4 px, every chip (scrolled into view along the row) whole, 44 px, under the finger, never under DETAILS or the x
    const rr = await page.evaluate(() => { const box = document.querySelector('#reply'), acts = box.querySelector('.rc-acts'), det = box.querySelector('.rc-det'), x = box.querySelector('.rc-x'); if (!acts) return { none: true };
      const R = (e) => e && e.getBoundingClientRect(), lap = (a, b) => !!b && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5, bad = [];
      for (const c of acts.querySelectorAll('.lnk, .chip')) { c.scrollIntoView({ inline: 'nearest', block: 'nearest' }); const b = R(c), a = R(acts), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); if (b.left < a.left - 0.5 || b.right > a.right + 0.5 || b.height < 43.5 || !e || !(e === c || c.contains(e)) || lap(b, R(det)) || lap(b, R(x))) bad.push((c.dataset.label || c.textContent).trim()); }
      acts.scrollLeft = 0; return { top: R(box).top, H: innerHeight, bad }; });
    if (rr.none) bad('phone: the designed reply has no chip row');
    else { if (rr.top < rr.H * 0.75 + 4 - 0.5) bad(`phone: the designed reply starts at ${Math.round(rr.top)}, above 75 % + 4 px`); if (rr.bad.length) bad(`phone: reply chips not whole, 44 px and tappable when scrolled to: ${rr.bad.join(', ')}`); }
  }
  // the reply's Undo and next steps, in the order a person sees them (left to right along the row, which scrolls sideways)
  facts.replyChips = await page.evaluate(() => { const row = document.querySelector('#reply .rc-acts'); if (!row) return []; const x0 = row.getBoundingClientRect().left - row.scrollLeft; return [...row.querySelectorAll('button.lnk, button.chip')].filter((b) => b.getClientRects().length && getComputedStyle(b).display !== 'none').map((b) => [b.getBoundingClientRect().left - x0, (b.dataset.label || b.textContent).replace(/ · .*/, '').trim()]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); });
  facts.shellTop0 = await page.evaluate(() => +window.__af.S.result.bodies.find((b) => b.name === 'Shell').bbox.max[1].toFixed(1));
  // what DETAILS holds after the design (the headline is the one sentence; a tip kept inside the outer face is said here), and the numbers behind it
  facts.designedDetails = await page.evaluate(() => [...document.querySelectorAll('#reply .rc-body > *')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean));
  facts.recess = await page.evaluate(() => (window.__af.S.project.pcb.components || []).filter((c) => c.tipRecess > 0.5).map((c) => ({ name: c.name, tip: c.tipRecess, gap: c.recessGap ?? null })));
  facts.sticksOut = await page.evaluate(() => (window.__af.S.project.pcb.components || []).filter((c) => c.stick && c.opening).map((c) => c.name));
  if (!quick) await openDetails('3');
  if (phone) { await press('#pt-design'); await settle(500); if (!(await page.evaluate(() => document.querySelector('#left').classList.contains('show')))) bad('phone: one tap on Model did not bring the sheet back after the design'); } // the sheet closed itself on design; Model brings it back
  if (phone) facts.sheetTabs = await page.evaluate(() => [...document.querySelectorAll('#left > .ptabs button')].filter((b) => b.getClientRects().length && getComputedStyle(b).display !== 'none').map((b) => b.dataset.tip || b.getAttribute('aria-label') || b.textContent.trim())); // the sheet's icon tabs, as the phone variant lists them

  // ── step 4: keep the clamp
  if (phone && !(await page.evaluate(() => document.querySelector('#left').classList.contains('show')))) await press('#pt-design');
  await page.click('[data-pane=layers]').catch(() => {});
  const lidSel = `#p-layers .asmrow[data-part="${lid}"] .nm`;
  if (!(await page.evaluate((l) => { const r = document.querySelector(`#p-layers .asmrow[data-part="${l}"]`); return r && r.classList.contains('sel'); }, lid))) await press(lidSel);
  await page.waitForSelector('[data-act=keep-region]:not([disabled])', { timeout: 15000 }); await page.locator('[data-act=keep-region]').first().scrollIntoViewIfNeeded();
  await press('[data-act=keep-region]'); await page.waitForSelector('[data-act=keep-end]'); await settle(); await harvest('4 keep panel');
  { // "six sliders (…) with number boxes": a number box per side (step 0.1, 44 px on a touch screen), not inside a label, so a tap on it never moves the slider
    const nb = await page.evaluate(() => [...document.querySelectorAll('.keepsl')].map((r) => { const n = r.querySelector('input[type=number]'), g = r.querySelector('input[type=range]'); return n && g ? { step: n.step, h: n.getBoundingClientRect().height, inLabel: !!n.closest('label'), name: g.dataset.keepSlider } : null; }));
    if (nb.length !== 6 || nb.some((x) => !x)) bad(`step 4 expects six sliders with number boxes, found ${JSON.stringify(nb)}`);
    else {
      if (nb.some((x) => x.step !== '0.1')) bad('the keep number boxes do not step by 0.1: ' + JSON.stringify(nb.map((x) => x.step)));
      if (nb.some((x) => x.inLabel)) bad('a keep number box sits inside a label: a tap on it moves the slider');
      if (phone && nb.some((x) => x.h < 43.5)) bad('a keep number box is under 44 px on a touch screen: ' + JSON.stringify(nb.map((x) => x.h)));
      const sl0 = await page.inputValue('[data-keep-slider=x0]'), box0 = await page.evaluate(() => window.__af.S.keepDraft.box[0]);
      await press('.keepsl [data-keep=x0]'); await settle(200);
      if (await page.inputValue('[data-keep-slider=x0]') !== sl0 || await page.evaluate(() => window.__af.S.keepDraft.box[0]) !== box0) bad('a tap on the x0 number box moved the slider');
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
    }
  }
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
  if (!rowInfo) bad('no kept row with a More actions button in Layers'); else { await settle(500); trayOrder = await page.evaluate(() => [...document.querySelectorAll('#ctxmenu button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim())); keptRowButtons = rowInfo; await harvest('4 kept row more tray'); if (await page.evaluate(() => { const e = document.querySelector('#gzhint'); return !!e && !e.hidden && getComputedStyle(e).display !== 'none'; })) bad('step 4: opening the kept row\'s More tray shows the lock pill before Move or Rotate is pressed'); await page.keyboard.press('Escape'); await settle(300); }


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
  // ── step 6 hand-off (r18 dry0): back on Model after Heat 3D the prompt takes a click across its width; the section bar is never over it or the dock;
  // on a desktop the legend never covers the part-size readout
  const promptFree = async (what) => {
    const g = await page.evaluate(() => { const ask = document.querySelector('#ask'), a = ask.getBoundingClientRect(), R = (s) => { const e = document.querySelector(s); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return r.width ? r : null; }, lap = (p, q) => !!(p && q && p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5);
      const hits = a.width ? [0.05, 0.3, 0.5, 0.7, 0.95].map((f) => { const e = document.elementFromPoint(a.left + a.width * f, a.top + a.height / 2); return e === ask ? 'ask' : e ? (e.id || e.className || e.tagName) : 'none'; }) : ['hidden'];
      return { hits, sec: lap(R('#secctl'), R('#promptbar')) || lap(R('#secctl'), R('#dock')), lgStats: lap(R('#legend'), R('#stats')) }; });
    if (!g.hits.every((x) => x === 'ask')) bad(`${what}: the prompt is covered (${g.hits.join(', ')})`);
    if (g.sec) bad(`${what}: the section bar lies over the prompt or the dock row`);
    if (g.lgStats) bad(`${what}: the result legend covers the part-size readout`);
  };
  // ── step 7: Model page -> Check -> run checks
  if (phone) { await press('#pt-design'); await settle(500); if (await page.evaluate(() => document.querySelector('#left').classList.contains('show'))) bad('phone step 7: the first tap on Model already opened the sheet (the script says it only leaves Analysis)'); await promptFree('step 6, phone, Model after Heat 3D'); }
  await toCheckPane();
  if (!phone) await promptFree('step 6, desktop, Model after Heat 3D'); await press('[data-pane=check]'); await page.waitForSelector('#run-checks'); await settle(400); await harvest('7 check pane before run'); await press('#run-checks');
  await waitChecks(); await settle(600);
  await harvest('7 check pane');
  facts.verdict = await page.evaluate(() => { const t = document.querySelector('#p-check').textContent; const m = t.match(/\d+ failing|all checks pass|incomplete: \d+ not run yet/); const g = t.match(/smallest ([\d.]+) mm/); return { verdict: m && m[0], gap: g && +g[1] }; });
  const paneLabels = await page.evaluate(() => [...document.querySelectorAll('#p-check .row .nm, #p-check .ckrow .nm, #p-check .nm')].map((e) => e.textContent.trim()).filter(Boolean));
  facts.checkRows = paneLabels.slice(); // in the order the pane lists them (the script lists them in order)
  facts.checkDetails = await page.evaluate(() => [...document.querySelectorAll('#p-check .row.crow')].map((r) => [r.querySelector('.nm').textContent.trim(), (r.querySelector('.tag') || {}).textContent || '']));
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
  // ── phone variant side states the main flow does not reach (the script quotes their words): a body under the bed (the readout's Drop to bed),
  // and an import review in progress ("Reviewing the model…" with Cancel). A fresh context; the model endpoint is answered by a route here and held
  // open while the words are read, then aborted: nothing leaves the machine
  if (phone && !quick) {
    const c2 = await browser.newContext({ viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const p2 = await c2.newPage(); p2.on('pageerror', (e) => errorsOut.push(e.message)); p2.on('dialog', (d) => d.accept());
    const base = new URL('mock-model-endpoint', url).href; let release = null; const held = new Promise((r) => { release = r; });
    await p2.route(base + '/**', async (route) => { await held; await route.abort().catch(() => {}); });
    await p2.addInitScript((b) => { if (!sessionStorage.getItem('seeded')) { localStorage.clear(); localStorage.setItem('af.cfg', JSON.stringify({ provider: 'anthropic', base: b, model: 'mock-model', key: 'test-key' })); sessionStorage.setItem('seeded', '1'); } }, base);
    await p2.goto(new URL('index.html?start=box', url).href); await p2.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 90000 });
    const take = async (name) => { const r = await p2.evaluate(HARVEST); for (const x of r.strings) corpus.add(x); byStep[name] = r.strings; steps.push({ name, bad: r.bad }); for (const b of r.bad) bad(`"${b}" shows null/undefined/NaN after ${name}`); };
    await p2.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.features = [{ id: 'b1', type: 'box', name: 'Block', body: 'Block', op: 'add', size: ['20', '20', '10'], radius: '0', edges: 'vertical', anchor: 'center', pos: ['0', '0', '-6'], rot: ['0', '0', '0'] }]; A.commit(P); });
    await p2.waitForFunction(() => !!document.querySelector('#stats [data-act=drop-to-bed]'), null, { timeout: 30000 }).catch(() => bad('a body under the bed shows no Drop to bed'));
    await p2.waitForTimeout(300); await take('phone: a body under the bed');
    await p2.evaluate(() => { window.__af.S.asmPending = true; });
    await p2.setInputFiles('#file', stepFile);
    for (let i = 0; i < 30; i++) { if (await p2.evaluate(() => { const b = document.querySelector('dialog.confirm[open] [data-act=confirm]'); if (b) b.click(); return !!b; })) break; await p2.waitForTimeout(100); }
    await p2.waitForSelector('#review-status', { state: 'visible', timeout: 120000 }).catch(() => bad('the import review never showed its status'));
    await p2.waitForTimeout(300); await take('phone: import review running');
    release(); await p2.waitForTimeout(300);
    await c2.close();
  }
  return { corpus: [...corpus], facts, byStep, trayOrder, keptRowButtons, steps, findings, errors: errorsOut, banner, offerBands };
}

// run alone: PLAYWRIGHT=... node tools/demo-drive.mjs desktop|phone [step-file]
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
  const { srv, url } = serveDist();
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const phone = process.argv[2] === 'phone';
    const stepFile = process.argv[3] || '/tmp/claude-0/oa1w/board-in-case.step'; // a board-in-case.step built by tools/synth-case.mjs; the corpus is written beside it
    const r = await driveScript({ browser, url, phone, stepFile, log: console.log });
    fs.writeFileSync(path.join(path.dirname(stepFile), `corpus-${phone ? 'phone' : 'desktop'}.json`), JSON.stringify(r, null, 1));
    console.log('findings:', r.findings.length ? r.findings : 'none'); console.log('errors:', r.errors);
  } finally { await browser.close(); srv.close(); }
}
