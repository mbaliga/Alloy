// Pictures of the main screens of a web app, printed in the job log as text, for looking at the apps from a place that can read only logs.
//   PLAYWRIGHT=/path/to/playwright/index.mjs CHROME=/path/to/chrome \
//     node .github/workflows/page-pictures.mjs --app forge|plan|alloy-build|draft --dist <dir> [--only words] [--out dir]
// Online: start the app's workflow by hand with `pictures` ticked; `picture_words` is --only. Nothing else of that workflow runs then.
//
// Every scene is shown on a desktop (1440 x 900, a mouse) and a phone (390 x 844, touch), two of them on a tablet too (1024 x 768, touch), in
// the theme the app opens in and, where both matter, in the other one. A picture is a JPEG in CSS pixels called <app>-<device>-<theme>-<scene>:
//   SHOT name 1/3 <base64>     a piece of it, 60,000 characters at most; the pieces in their order are the file
//   MISS name why              the scene was not reached; <name>-missed shows how far it got
//   FAULT name what            the page reported an error of its own on the way
//   DONE app: 61 pictures, 2 missed
// --only takes the scenes whose name holds the words: all words of one group, groups parted by commas ("phone dark, tablet").
// --out also writes the pictures as files. To turn a saved log back into files:
//   node .github/workflows/page-pictures.mjs --from job.log --out dir
//
// A scene opens a page of its own, except where that page is slow to make (Forge's built case), which is then tidied between scenes. Nothing
// outside the page's own server is reached: the map, street and height servers of Plan are stand-ins with a made-up town. To add a scene, add
// { name, go } to the app's list below: `go` gets the helpers of hands(), `both` asks for the two themes, `tablet` for the tablet, `on` keeps
// it to one device and `ms` gives a slow one more time.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

export const PIECE = 60000;
export const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  tablet: { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};

// ── the log
export function readArgs(argv) {
  const o = { only: '' }, known = ['app', 'dist', 'only', 'out', 'from'];
  for (let i = 0; i < argv.length; i += 2) { const k = argv[i].replace(/^--/, ''); if (!argv[i].startsWith('--') || !known.includes(k)) throw new Error(`"${argv[i]}" is not an option. Options: ${known.map((q) => '--' + q).join(' ')}`); if (argv[i + 1] === undefined) throw new Error(`--${k} needs a value`); o[k] = argv[i + 1]; }
  if (o.from) { if (!o.out) throw new Error('--from needs --out, the folder for the pictures'); return o; }
  if (!APPS[o.app]) throw new Error(`--app is one of ${Object.keys(APPS).join(', ')}`); if (!o.dist) throw new Error('--dist needs the folder of the built app'); return o;
}
/** Whether a picture is asked for. */
export const wanted = (only, name) => { const g = String(only || '').toLowerCase().split(',').map((s) => s.trim().split(/\s+/).filter(Boolean)).filter((s) => s.length); return !g.length || g.some((words) => words.every((w) => name.toLowerCase().includes(w))); };
/** A picture as lines of the log. */
export function shotLines(name, bytes, piece = PIECE) { const s = Buffer.from(bytes).toString('base64'), n = Math.max(1, Math.ceil(s.length / piece)); return Array.from({ length: n }, (_, i) => `SHOT ${name} ${i + 1}/${n} ${s.slice(i * piece, (i + 1) * piece)}`); }
/** The pictures in a log, by name, and the names whose pieces are not all there. Whatever stands before SHOT on a line, such as the time, is passed over. */
export function readLog(text) {
  const parts = new Map(), shots = new Map(), broken = [];
  for (const line of text.split(/\r?\n/)) { const m = /(?:^|\s)SHOT (\S+) (\d+)\/(\d+) ([A-Za-z0-9+/=]+)\s*$/.exec(line); if (!m) continue; if (!parts.has(m[1])) parts.set(m[1], { n: +m[3], got: [] }); parts.get(m[1]).got[+m[2] - 1] = m[4]; }
  for (const [name, p] of parts) { if (Array.from({ length: p.n }, (_, i) => p.got[i]).some((s) => !s)) broken.push(name); else shots.set(name, Buffer.from(p.got.join(''), 'base64')); } return { shots, broken };
}
const plain = (e) => String(e?.message || e).split('\n').slice(0, 2).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300) || 'no reason given';
const within = (ms, work) => { let t; return Promise.race([work, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error(`not there after ${Math.round(ms / 1000)} s`), { hung: true })), ms); })]).finally(() => clearTimeout(t)); };

// ── what a scene can do to the page
function hands(p, c, device) {
  const touch = !!DEVICES[device].hasTouch; let cdp; const finger = async (type, pts) => { cdp ||= await c.newCDPSession(p); await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y })) }); };
  const t = {
    p, c, device, touch, phone: device === 'phone', look: (f, a) => p.evaluate(f, a), until: (f, a, ms = 20000) => p.waitForFunction(f, a, { timeout: ms }), shown: (sel, ms = 15000) => p.locator(sel).first().waitFor({ state: 'visible', timeout: ms }), rest: (ms) => p.waitForTimeout(ms), key: (k) => p.keyboard.press(k),
    /** Presses a control as a person would and, where it cannot be reached on this screen (folded away, or under something), by its own click. */
    press: async (sel) => { const l = p.locator(sel).first(); await l.waitFor({ state: 'attached', timeout: 15000 }); try { await (touch ? l.tap({ timeout: 4000 }) : l.click({ timeout: 4000 })); } catch { await l.evaluate((e) => e.click()); } },
    tapAt: ([x, y]) => (touch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y)),
    drag: async (a, z) => { const at = (i, n) => [0, 1].map((k) => a[k] + ((z[k] - a[k]) * i) / n); if (!touch) { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...z, { steps: 8 }); await p.mouse.up(); return; } await finger('touchStart', [a]); for (let i = 1; i <= 8; i++) { await finger('touchMove', [at(i, 8)]); await p.waitForTimeout(16); } await finger('touchEnd', []); await p.waitForTimeout(300); },
    /** The menu of what is there: a right-click, or press and hold. */
    menuAt: async ([x, y]) => { if (!touch) { await p.mouse.move(x, y); return p.mouse.click(x, y, { button: 'right' }); } await finger('touchStart', [[x, y]]); await p.waitForTimeout(800); await finger('touchEnd', []); },
  }; return t;
}

// ── Alloy Forge: the starter board, then one case built on it that the other scenes share
const forgeReady = (t) => t.until(() => document.body.classList.contains('ready') && !!window.__af, null, 90000);
const forgeBuilt = async (t) => {
  await forgeReady(t); await t.until(() => Object.keys(window.__af.S.project.assets).length > 0, null, 30000);
  await t.look(() => { window.__af.replyCard.setDelays(3600000, 3600000); window.__af.ask('compact enclosure with a honeycomb pattern'); });
  await t.until(() => { const A = window.__af, b = A.S.result?.bodies || []; return b.some((x) => x.name === 'Shell') && b.some((x) => x.name === 'Cap') && !A.S.busy && !A.buildGate.isBuilding(); }, null, 300000); await t.rest(800);
};
/** Everything a scene may have left open is closed, and the Model page is in front with nothing picked. */
const forgeTidy = async (t) => {
  for (let i = 0; i < 3 && await t.look(() => !!document.querySelector('dialog[open]')); i++) { await t.key('Escape'); await t.rest(150); }
  await t.look(() => { const $ = (q) => document.querySelector(q), A = window.__af; for (const d of document.querySelectorAll('dialog[open]')) d.close(); document.body.click(); for (const q of ['#hmore', '#sb-more', '#sb-view', '#dock-more', '#stats-fold']) if ($(q)?.getAttribute('aria-expanded') === 'true') $(q).click(); if ($('#reply[data-sheet="1"],#reply.open')) $('#reply .rc-det')?.click(); if (document.body.dataset.page !== 'design') $('#pt-design').click(); A.S.sel = null; A.S.selBody = null; A.refreshSel(); });
  await t.rest(200); await t.look(() => { if (innerWidth < 900 && document.querySelector('#left.show,#inspsec.show')) document.querySelector('#pt-design').click(); }); await t.rest(300);
};
const forgePanel = (pane) => async (t) => { if (t.phone && !await t.look(() => !!document.querySelector('#left.show'))) await t.press('#pt-design'); await t.press(`#left .ptabs [data-pane=${pane}]`); await t.shown(`#p-${pane}`); };
/** A place on the screen where the model is on top and a press picks a body of the case. */
const forgeSpot = async (t) => { const q = await t.look(() => { for (let j = 0; j <= 12; j++) for (let i = 0; i <= 12; i++) { const x = innerWidth * (0.3 + (0.4 * i) / 12), y = innerHeight * (0.3 + (0.35 * j) / 12); if (document.elementFromPoint(x, y)?.tagName === 'CANVAS' && /^(Shell|Cap)$/.test(window.__af.view.pickAt(x, y)?.body || '')) return [x, y]; } return null; }); if (!q) throw new Error('no place on the screen picks the case'); return q; };
const forgeHeader = async (t, sel) => { if (!await t.p.locator(sel).first().isVisible()) { await t.press('#hmore'); await t.rest(200); } await t.press(sel); };
const forgeHeat = async (t) => { await t.look(() => { window.__af.openAnalysis('thermal', { run: true }); }); await t.until(() => !!document.querySelector('#an-result #an-verdict,#an-error'), null, 180000); const e = await t.look(() => document.querySelector('#an-error')?.textContent || ''); if (e) throw new Error(`the heat analysis says: ${e}`); await t.rest(600); };
const FORGE = {
  home: 'dark', page: 'index.html', keep: (theme) => ({ 'af.theme': theme, 'af.sound': '0' }), walks: [
    { workers: 'allow', open: forgeReady, scenes: [{ name: 'start', both: true, tablet: true, go: async (t) => { await t.until(() => !!window.__af.view.asmBox(), null, 30000); await t.rest(800); } }] },
    { before: () => { window.__ALLOY_START_EMPTY__ = true; }, open: forgeReady, scenes: [{ name: 'new', both: true, go: (t) => t.shown('#startcard') }] },
    { query: '?start=pizero', open: forgeBuilt, ms: 420000, tidy: forgeTidy, scenes: [
      { name: 'built', both: true, tablet: true, go: (t) => t.shown('#reply') },
      { name: 'reply', both: true, go: async (t) => { await t.press('#reply .rc-det'); await t.shown('#reply[data-sheet="1"],#reply.open'); } },
      { name: 'part', both: true, go: async (t) => { await t.tapAt(await forgeSpot(t)); await t.until(() => !!window.__af.S.selBody); } },
      { name: 'part-menu', go: async (t) => { await t.menuAt(await forgeSpot(t)); await t.shown('#ctxmenu'); } },
      { name: 'layers', both: true, go: forgePanel('layers') }, { name: 'parameters', both: true, go: forgePanel('params') }, { name: 'check', both: true, go: forgePanel('check') },
      { name: 'tools', go: async (t) => { if (t.phone) await t.press('#dock-more'); await t.press('#t-feature'); } },
      { name: 'status', on: 'phone', go: async (t) => { await t.press('#sb-more'); await t.shown('#sbitems.open'); } },
      { name: 'view', on: 'desktop', both: true, go: async (t) => { await t.press('#sb-view'); await t.shown('#sbview.open'); } },
      { name: 'weights', both: true, go: async (t) => { await t.press('#stats-fold'); await t.shown('#stats-rows'); } },
      { name: 'loop', both: true, go: async (t) => { await t.press('#pt-loops'); await t.shown('#loopsurf'); } },
      { name: 'loop-controls', on: 'phone', go: async (t) => { await t.press('#pt-loops'); await t.shown('#loopsurf'); if (!await t.look(() => document.querySelector('#loopsurf').classList.contains('ctl-open'))) await t.press('#ls-ctl'); } },
      { name: 'analyze', both: true, go: async (t) => { await t.press('#t-an'); await t.shown('#p-analyze'); } },
      { name: 'render', both: true, go: async (t) => { await t.press('#pt-render'); await t.until(() => document.body.dataset.page === 'render' && !!window.__af.render.frame()); } },
      { name: 'render-controls', on: 'phone', go: async (t) => { await t.press('#pt-render'); await t.press('#r-expand'); await t.shown('#r-looks'); } },
      { name: 'reports', both: true, go: async (t) => { await t.press('#pt-reports'); await t.until(() => document.body.dataset.page === 'reports'); if (t.phone) await t.press('#rp-expand'); } },
      { name: 'settings', both: true, go: async (t) => { await t.press('#gear'); await t.shown('#settings[open]'); } },
      { name: 'export', both: true, go: async (t) => { await forgeHeader(t, '#exp'); await t.shown('#expm'); } },
      { name: 'import', both: true, go: async (t) => { await forgeHeader(t, '#imp'); await t.shown('#impdlg[open]'); } },
      { name: 'templates', both: true, go: async (t) => { await forgeHeader(t, '#tmpl'); await t.shown('#tmplm'); } },
      { name: 'box-sizes', both: true, go: async (t) => { await forgeHeader(t, '#tmpl'); await t.press('#tmplm [data-tmpl="box"]'); await t.shown('#wizard[open]'); } },
      { name: 'new-asks', go: async (t) => { await forgeHeader(t, '#new'); await t.shown('dialog.confirm[open]'); } },
      { name: 'heat', both: true, ms: 200000, go: forgeHeat },
      { name: 'heat-on-model', ms: 200000, go: async (t) => { await forgeHeat(t); await t.press('#pt-design'); } },
      { name: 'report', ms: 320000, go: async (t) => { // with the heat estimate alone: the other analyses take minutes each
        await t.press('#pt-reports'); await t.until(() => document.body.dataset.page === 'reports'); if (t.phone && await t.look(() => window.__af.reports.peek())) await t.press('#rp-expand');
        for (const k of ['thermal3d', 'structural', 'fatigue', 'airflow']) await t.look((id) => { const b = document.querySelector(`#p-reports input[data-an=${id}]`); if (b?.checked) b.click(); }, k);
        await t.press('#rp-run'); await t.until(() => !!document.querySelector('#rp-out,#rp-error'), null, 300000); } },
    ] },
  ],
};

// ── Alloy Build: the sample house
const buildReady = (t) => t.until(() => document.body.dataset.ready === '1', null, 60000);
const buildWith = (sample) => async (t) => { await buildReady(t); await t.look((k) => { const b = window.__build; b.load(b.sample(k)); b.S.sun.date = '2026-06-21'; b.S.sun.hour = 16; }, sample); await t.rest(200); };
const buildPlan = (t) => t.look(() => { const b = window.__build; b.togglePlan(true); b.view.frame(); });
const buildAt = (t, x, y, z = 0) => t.look((a) => window.__build.view.toScreen(a).slice(0, 2), [x, y, z]);
/** The panel of a part: under 1200 px it opens only when asked for, so that is asked here. */
const buildPart = (id) => async (t) => { await t.look((i) => { const b = window.__build; b.S.details = true; b.select([i]); }, id); await t.shown('#side'); };
const buildDrawing = (name) => async (t) => { await t.press('[data-p=draw]'); await t.shown('#sheet svg'); if (name) { const b = `#dnames button:text-is("${name}")`; if (await t.p.locator(b).first().isVisible()) await t.press(b); else await t.p.locator('#dnames select.pick').first().selectOption({ label: name }); await t.until(() => document.querySelector('#sheet svg') && document.querySelector('#sheet').getAttribute('aria-busy') !== 'true'); await t.rest(200); } };
const buildMenu = async (t, name) => { const own = `#top [aria-label="${name}"]`; if (await t.p.locator(own).first().isVisible()) return t.press(own); await t.press('#top [aria-label="History, File and Export"]'); await t.press(`.menu button:has-text("${name}")`); }; // on a phone these three share one button
const buildTop = (name, then) => async (t) => { await buildMenu(t, name); await t.shown(then); };
const BUILD = {
  home: 'light', page: '', keep: (theme) => ({ 'ab.cfg': JSON.stringify({ theme, sound: false }) }), walks: [
    { open: buildReady, scenes: [{ name: 'start', both: true, tablet: true, go: (t) => t.shown('#start') }] },
    { open: buildReady, scenes: [{ name: 'draw-room', go: (t) => t.press('#start button:has-text("Draw a room")') }] },
    { open: buildWith('house'), scenes: [{ name: 'lists-plot', both: true, go: async (t) => { await t.look(() => window.__build.commit([{ op: 'set_plot', pts: [[-3000, -3000], [13000, -3000], [13000, 11000], [-3000, 11000]], setbacks: [3000, 2000, 1500, 2000], height: 7000, coverage: 0.5, far: 1.5 }])); await t.press('[data-p=list]'); await t.shown('#p-list .i[aria-label="About the plot"]'); await t.look(() => document.querySelector('#p-list .i[aria-label="About the plot"]').scrollIntoView({ block: 'start' })); } }] },
    { open: buildWith('slope'), scenes: [{ name: 'ground', both: true, go: async (t) => { await t.until(() => window.__build.relief.state.ready); await t.press('[data-g=shade]'); await t.until(() => window.__build.relief.state.shade); } }, { name: 'ground-card', on: 'phone', go: async (t) => { await t.press('#gmore'); await t.shown('#gcard'); } }] },
    ...[
      { name: 'house', both: true, tablet: true, go: () => {} }, { name: 'plan', both: true, go: buildPlan },
      { name: 'wall', both: true, go: async (t) => { await t.look(() => window.__build.select(['w1'])); await t.shown('#near'); } },
      { name: 'wall-panel', both: true, go: buildPart('w1') }, { name: 'window-panel', go: buildPart('n2') }, { name: 'door-panel', go: buildPart('d1') }, { name: 'stair-panel', go: buildPart('t1') }, { name: 'roof-panel', go: buildPart('r1') }, { name: 'floor-panel', go: buildPart('s1') },
      { name: 'room', go: async (t) => { await buildPlan(t); await t.look(() => { window.__build.S.details = true; }); await t.tapAt(await buildAt(t, 8000, 2600)); await t.shown('#hands .size'); } },
      { name: 'parts', both: true, go: async (t) => { await t.look(() => document.activeElement?.blur()); await t.key('l'); await t.shown('#side'); } },
      { name: 'level', go: async (t) => { await t.press('#levels .lv button.on'); await t.shown('#dlg[open]'); } },
      { name: 'level-menu', go: async (t) => { await t.press('#levels [data-add]'); await t.shown('.menu'); } },
      { name: 'open-side', both: true, go: async (t) => { await t.look(() => window.__build.commit([{ op: 'cut_wall', id: 'w2', from: 4000, to: 6000 }])); await t.shown('#note .asks'); } },
      { name: 'one-room', go: async (t) => { await buildPlan(t); await t.look(() => window.__build.commit([{ op: 'remove', id: 'w8' }])); await t.shown('#note .asks'); } },
      { name: 'menu', both: true, go: async (t) => { await buildPlan(t); await t.menuAt(await buildAt(t, 3200, 0)); await t.shown('.cmenu'); } },
      { name: 'finder', both: true, go: async (t) => { await t.press('#addb'); await t.shown('.finder'); } },
      { name: 'what-is-shown', go: async (t) => { await t.press('#viewb'); await t.shown('.views'); } },
      { name: 'gestures', on: 'phone', go: async (t) => { await t.press('#top [aria-label="Settings"]'); await t.press('#dlg button:text-is("Gestures")'); await t.shown('#dlg .keys'); } },
      { name: 'site', both: true, go: async (t) => { await buildMenu(t, 'File'); await t.press('.menu button:has-text("Site and plot")'); await t.shown('#dlg[open]'); } },
      { name: 'survey', go: async (t) => { await t.look(() => { let s = 'Point,Easting,Northing,Reduced Level (m)', n = 1; for (let x = 0; x <= 30; x += 5) for (let y = 0; y <= 30; y += 5) s += `\n${n++},${1000 + x},${1000 + y},${(541 + 0.06 * y).toFixed(2)}`; window.__build.surveyBox('survey.csv', s); }); await t.shown('#dlg[open]'); } },
      { name: 'sun', both: true, tablet: false, go: async (t) => { await t.press('[data-p=sun]'); await t.shown('#side'); } },
      { name: 'sun-place', go: async (t) => { await t.press('[data-p=sun]'); await t.press('#place summary'); await t.shown('#place input'); } },
      { name: 'sun-town', go: async (t) => { await t.press('[data-p=sun]'); await t.press('#place summary'); await t.p.fill('#place input', 'Nagpur'); await t.key('Tab'); await t.until(() => /not in the list/.test(document.querySelector('#side').textContent)); } },
      { name: 'night', go: async (t) => { await t.press('[data-p=sun]'); await t.press('#side button:text-is("Next full moon")'); await t.until(() => !!document.querySelector('#skynight')?.textContent && !document.querySelector('#skypanes')?.textContent.includes('…'), null, 40000); } },
      { name: 'drawing', both: true, go: buildDrawing() }, { name: 'drawing-south', go: buildDrawing('South') }, { name: 'drawing-section', go: buildDrawing('Section A') }, { name: 'sheets', both: true, go: buildDrawing('Sheets') },
      { name: 'lists', both: true, go: async (t) => { await t.press('[data-p=list]'); await t.shown('#p-list input'); } },
      { name: 'settings', both: true, go: buildTop('Settings', '#dlg[open]') }, { name: 'file-menu', go: buildTop('File', '.menu') }, { name: 'export-menu', go: buildTop('Export', '.menu') },
      { name: 'history', both: true, go: async (t) => { await t.until(() => !!window.__build.H?.session.rec); await t.look(() => { const b = window.__build; b.commit([{ op: 'set', id: 'w1', set: { t: 300 } }]); b.commit([{ op: 'set', id: 'w1', set: { h: 2800 } }]); }); await buildTop('History', '.ah-g li')(t); } },
      { name: 'shortcuts', on: 'desktop', go: async (t) => { await t.look(() => window.__build.on.bar.keys()); await t.shown('#dlg[open]'); } },
    ].map((s) => ({ open: buildWith('house'), scenes: [s] })),
  ],
};

// ── Alloy Plan: a made-up town to start from, then the sample district
const from = (f) => import(new URL(`../../plan/${f}`, import.meta.url)), ALLOWED = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-amz-meta-x-imagery-sources' };
/** Stand-ins for the map, street and height servers, and where a place of the town is on the screen. */
async function townServers(t) {
  const [{ town, HYD }, { writeTile }, { degree }, { tile: heights }] = await Promise.all(['test/town.mjs', 'tools/mvt-write.mjs', 'src/geo.js', 'test/ui.ground.mjs'].map(from)), D = degree(HYD[0]), at = (x, y) => [HYD[1] + x / D.x, HYD[0] + y / D.y], street = (k, a, b, name) => [{ layer: 'transportation', type: 2, tags: { class: k }, c: [at(...a), at(...b)] }, ...(name ? [{ layer: 'transportation_name', type: 2, tags: { class: k, name }, c: [at(...a), at(...b)] }] : [])];
  const map = [{ layer: 'place', type: 1, tags: { class: 'city', name: 'Hyderabad', rank: 1 }, c: at(0, 2600) }, { layer: 'place', type: 1, tags: { class: 'suburb', name: 'Test Hills', rank: 3 }, c: at(-200, 100) }, { layer: 'water', type: 3, tags: { class: 'lake' }, c: [[at(1100, 200), at(1900, 200), at(1700, 900), at(1200, 800)]] }, { layer: 'park', type: 3, tags: { class: 'park' }, c: [[at(-700, 400), at(-420, 400), at(-420, 680), at(-700, 680)]] }];
  for (let i = 0; i <= 20; i++) { const v = (i - 10) * 100, k = i === 10 ? 'primary' : i % 5 ? 'minor' : 'tertiary', name = i === 10 && 'Middle Avenue'; map.push(...street(k, [v, -1000], [v, 1000], name), ...street(k, [-1000, v], [1000, v], name)); }
  const zxy = (r, ext) => new RegExp(`/(\\d+)/(\\d+)/(\\d+)\\.${ext}`).exec(r.request().url())?.slice(1).map(Number);
  await t.c.route(/openfreemap\.org/, (r) => { const q = zxy(r, 'pbf'); return q ? r.fulfill({ headers: ALLOWED, contentType: 'application/x-protobuf', body: Buffer.from(writeTile(...q, map.filter((f) => f.tags.class !== 'minor' || q[0] > 12))) }) : r.fulfill({ headers: ALLOWED, contentType: 'application/json', body: '{"tiles":["https://tiles.openfreemap.org/planet/v1/{z}/{x}/{y}.pbf"]}' }); });
  await t.c.route(/overpass/, (r) => r.fulfill({ headers: ALLOWED, contentType: 'application/json', body: JSON.stringify(/admin_level/.test(decodeURIComponent(r.request().postData() || '')) ? { elements: [] } : town()) }));
  await t.c.route(/amazonaws\.com/, (r) => { const [z, x, y] = zxy(r, 'png'), k = 2 ** (13 - z); return r.fulfill({ headers: { ...ALLOWED, 'x-amz-meta-x-imagery-sources': 'srtm/N17E078.tif' }, contentType: 'image/png', body: heights((i, j) => 520 + 22 * Math.sin(((x * 256 + i) * k) / 9) + 15 * Math.cos(((y * 256 + j) * k) / 7)) }); });
  t.middle = () => t.look(([q, z]) => window.__plan.start.map.setView(q, z, { animate: false }), [HYD, t.phone ? 14.6 : 15]); t.spot = (x, y) => t.look(([lo, la]) => window.__plan.start.xy([la, lo]), at(x, y));
}
const planReady = (t) => t.until(() => !!window.__plan?.D, null, 60000), planRegion = async (t) => { await t.middle(); await t.press('[data-c=tool][data-id=rect]'); await t.drag(await t.spot(-430, -430), await t.spot(430, 430)); await t.until(() => window.__plan.start.ring?.length === 4); await t.shown('[data-c=open]'); };
/** A street closed as Option A. */
const planClosed = (t, name = 'Station Road') => t.look((n) => { const P = window.__plan; P.act([{ op: 'set_street', ids: P.D.view.source.filter((q) => q.name === n).map((q) => q.id), set: { closed: true } }]); }, name);
const planJunction = (t) => t.look(() => { const P = window.__plan, j = P.D.net.junctions.find((q) => q.control === 'signal' && q.ways === 4); P.map.on.select({ kind: 'junction', at: j.key, x: j.x, y: j.y, r: 13 }); });
/** Station Road pressed on the map or, where a control lies over its middle, picked as the list of streets does it. */
const planStreet = async (t) => {
  const at = await t.look(() => { const P = window.__plan, r = P.D.view.source.find((q) => q.name === 'Station Road'), i = Math.floor(r.pts.length / 2) - 1, a = r.pts[i], b = r.pts[i + 1], q = P.map.toScreen([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); return document.elementFromPoint(...q)?.closest('#map') ? q : null; });
  if (at) await t.tapAt(at); else await t.look(() => { const P = window.__plan, r = P.D.view.source.find((q) => q.name === 'Station Road'); P.map.on.select({ kind: 'street', ids: [r.id], name: r.name }); }); await t.until(() => window.__plan.S.sel?.kind === 'street', null, 5000); await t.shown('#side');
};
/** A small town on a divided road, dropped on the page as a file; then the card of that road, both its sides. */
const planDivided = async (t) => {
  let id = 0; const el = [], N = (x, y) => { el.push({ type: 'node', id: ++id, lat: 12.935 + y / 110600, lon: 77.62 + x / 108500 }); return id; }, W = (nodes, tags) => el.push({ type: 'way', id: ++id, nodes, tags }), X = [-600, -200, 200, 600], A = X.map((x) => N(x, 8)), B = X.map((x) => N(x, -8)), T = { highway: 'primary', name: 'Ring Road', oneway: 'yes', lanes: '3' };
  W(A, T); W([...B].reverse(), T); for (const i of [1, 2]) W([N(X[i], 400), A[i], B[i], N(X[i], -400)], { highway: 'residential', name: `Cross ${i}` }); for (let x = -580; x < 580; x += 30) for (const y of [18, -30]) { if (Math.abs(Math.abs(x + 10) - 200) < 30) continue; const q = [[x, y], [x + 20, y], [x + 20, y + 12], [x, y + 12]].map((p) => N(...p)); W([...q, q[0]], { building: 'yes' }); }
  await t.look((text) => { const d = new window.DataTransfer(); d.items.add(new window.File([text], 'ring.json')); document.dispatchEvent(new window.DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }, JSON.stringify({ elements: el })); await t.until(() => window.__plan.S.project.name === 'ring', null, 15000);
  await t.look(() => { const P = window.__plan, r = P.D.view.source.find((q) => q.name === 'Ring Road'); P.S.scope = 'all'; P.map.on.select({ kind: 'street', ids: [r.id], name: r.name }); }); await t.shown('#side [data-act=scope]');
};
const planTab = (id) => async (t) => { await t.look((k) => { const P = window.__plan; P.S.sideOpen = true; P.S.tab = k; P.go('map'); }, id); await t.shown(`#st [data-id=${id}]`); };
const planCompared = async (t, name) => { await planClosed(t, name); await t.look(() => { const P = window.__plan; P.S.runs = 3; P.S.minutes = 5; P.go('compare'); }); await t.press('[data-act=runcmp]'); await t.until(() => Object.keys(window.__plan.S.table || {}).length > 1, null, 150000); await t.shown('#cmp .moved'); };
const planGround = async (t) => { await t.press('[data-act=contours]'); await t.press('[data-act=heights]'); await t.until(() => window.__plan.ground.state.sets.length > 0 && window.__plan.ground.state.shade); };
const planSolid = async (t) => { await t.press('[data-act=page][data-id="3d"]'); await t.shown('#v3d canvas'); await t.until(() => !!window.__plan.v3?.data, null, 30000); await t.rest(600); };
const planTop = (act, then) => async (t) => { const own = `#hr [data-act=${act}]`; if (await t.p.locator(own).first().isVisible()) await t.press(own); else { await t.press('#pn'); await t.press(`#dlg [data-act=${act}]`); } await t.shown(then); };
const PLAN = {
  home: 'light', page: '', keep: (theme) => ({ 'ap.theme': theme, 'ap.sound': '0' }), walks: [
    ...[
      { name: 'start', both: true, tablet: true, go: (t) => t.middle() },
      { name: 'cities', go: async (t) => { await t.press('#cq'); await t.shown('#clist [role=option]'); } },
      { name: 'other-ways', go: async (t) => { await t.press('#cmore'); await t.shown('#dlg[open]'); } },
      { name: 'region', both: true, go: planRegion },
      { name: 'region-open', go: async (t) => { await planRegion(t); await t.press('[data-c=open]'); await t.until(() => !window.__plan.start.on && !!window.__plan.S.project.base.outline, null, 30000); await t.until(() => window.__plan.sim?.n > 3, null, 30000); } },
    ].map((s) => ({ servers: townServers, open: planReady, scenes: [s] })),
    { open: planReady, scenes: [{ name: 'no-map', both: true, go: (t) => t.shown('#cwait.missed', 30000) }] }, // no map server answers
    ...[
      { name: 'drivers', both: true, tablet: true, go: (t) => t.until(() => window.__plan.sim.n > 30, null, 60000) },
      { name: 'street', both: true, go: planStreet },
      { name: 'bollards', both: true, go: async (t) => { await t.look(() => { const P = window.__plan; P.act([{ op: 'set_block', ids: P.D.view.source.filter((q) => q.name === 'Station Road').map((q) => q.id), on: true }]); }); await planStreet(t); await t.look(() => document.querySelector('#sb [data-act=unblock]').scrollIntoView({ block: 'center' })); } },
      { name: 'divided', go: planDivided },
      { name: 'junction', both: true, go: async (t) => { await planJunction(t); await t.shown('#side'); } },
      { name: 'count', go: async (t) => { await planJunction(t); await t.press('[data-act=count]'); await t.shown('#count'); } },
      { name: 'draw-plot', go: async (t) => { await t.press('[data-act=tool][data-id=plot]'); const w = t.p.viewportSize(); for (const [x, y] of [[0.32, 0.36], [0.56, 0.36], [0.57, 0.45], [0.31, 0.46]]) { await t.tapAt([w.width * x, w.height * y]); await t.rest(400); } } },
      { name: 'checks', both: true, go: async (t) => { await t.look(() => { const P = window.__plan; P.act([{ op: 'add_plot', ring: P.S.project.base.areas.find((q) => q.name === 'Mill Lake').ring, use: 'homes', far: 2 }]); }); await planTab('checks')(t); } },
      { name: 'traffic', both: true, go: planTab('drivers') }, { name: 'list', go: planTab('find') }, { name: 'add-street', go: async (t) => { await planTab('find')(t); await t.press('[data-act=form][data-id=street]'); await t.shown('#addform'); } },
      { name: 'asked', go: async (t) => { await t.p.fill('#q', 'widen Stadium Road to 24 m'); await t.press('#send'); await t.shown('#note'); } },
      { name: 'compared', both: true, ms: 200000, go: (t) => planCompared(t) }, { name: 'left-out', ms: 200000, go: (t) => planCompared(t, 'Peepal Lane') },
      { name: 'gains', ms: 200000, go: async (t) => { await planCompared(t); await t.press('[data-act=shiftmap]'); await t.shown('#legend'); } },
      { name: '3d', both: true, go: planSolid }, { name: 'walk', go: (t) => t.press('[data-act=page][data-id=walk]') },
      { name: 'ground', both: true, go: planGround }, { name: 'ground-3d', go: async (t) => { await planGround(t); await planSolid(t); } },
      { name: 'history', both: true, go: async (t) => { await t.until(() => !!window.__plan.H?.session.rec); await planClosed(t); await planTop('history', '.ah')(t); } },
      { name: 'changed', ms: 200000, go: async (t) => { await planCompared(t); await t.look(() => window.__plan.act([{ op: 'set_setting', key: 'left', value: false }])); await t.until(() => /The plan changed/.test(document.querySelector('#cmp h2').textContent)); } },
      { name: 'mix', go: async (t) => { await planTab('drivers')(t); await t.press('[data-fold=mix] summary'); await t.look(() => document.querySelector('[data-fold=mix]').scrollIntoView({ block: 'start' })); } },
      { name: 'survey', both: true, go: async (t) => { await t.look(() => window.__plan.ground.bring(new window.File(['Point,Easting,Northing,Elevation\n1,0,0,12.1\n2,50,0,12.4\n3,50,80,12.9\n4,0,80,12.2'], 'survey.csv'))); await t.until(() => /below the free heights/.test(document.querySelector('#gerr')?.textContent || '')); } },
      { name: 'plan-menu', go: async (t) => { await t.press('#pn'); await t.shown('#plname'); } }, { name: 'save', go: planTop('save', '#dlg[open]') }, { name: 'settings', both: true, go: planTop('settings', '#dlg[open]') },
    ].map((s) => ({ query: '?start=sample', open: async (t) => { await planReady(t); await t.until(() => !!window.__plan.sim, null, 30000); }, scenes: [s] })),
  ],
};

// ── Alloy Draft: a plate with two holes, a line, a triangle and a note, held by dimensions
/** The drawing, in the steps a person could take. Runs in the page; the test runs it on the document alone. */
export function plate({ change, page, id: P }) {
  const ink = { color: '#20303a', width: 0.5 }, shape = (kind, name, o) => ({ op: 'add_shape', page: P, kind, name, ...o }), id = (name) => page().nodes.find((n) => n.name === name).id, distance = (a, b, axis, expr, off) => ({ op: 'add_constraint', page: P, type: 'distance', refs: [a, b], axis, expr, dim: { off } });
  change([{ op: 'rename_drawing', name: 'Mounting plate' }, { op: 'add_frame', page: P, name: 'Sheet', x: 0, y: 0, w: 160, h: 115 },
    shape('rect', 'Plate', { x: 15, y: 25, w: 90, h: 50, radius: 6, fill: { color: '#cfe3d9', opacity: 1 }, stroke: ink }), shape('ellipse', 'Left hole', { x: 25, y: 42, w: 16, h: 16, fill: { color: '#ffffff', opacity: 1 }, stroke: ink }), shape('ellipse', 'Right hole', { x: 79, y: 42, w: 16, h: 16, fill: { color: '#ffffff', opacity: 1 }, stroke: ink }),
    shape('path', 'Base line', { anchors: [{ x: 15, y: 92 }, { x: 105, y: 92 }], stroke: ink }), shape('path', 'Marker', { anchors: [{ x: 124, y: 25 }, { x: 150, y: 25 }, { x: 137, y: 48 }], closed: true, fill: { color: '#e8c27a', opacity: 1 }, stroke: ink }), shape('text', 'Note', { x: 15, y: 98, w: 90, h: 7, text: 'Mounting plate, 3 mm', size: 5, fill: { color: '#20303a', opacity: 1 } })]);
  const p = id('Plate'); change([{ op: 'set_param', name: 'width', expr: '90' }, { op: 'set_param', name: 'hole', expr: '16' }, distance(`${p}:nw`, `${p}:ne`, 'x', 'width', 8), distance(`${p}:nw`, `${p}:sw`, 'y', '50', -8)]);
}
const draftReady = (t) => t.until(() => !!window.__draft?.ready, null, 30000);
const draftPlate = async (t) => { await draftReady(t); await t.p.evaluate(`(${plate})({ change: window.__draft.change, page: window.__draft.page, id: window.__draft.S.page })`); await t.look(() => { window.__draft.zoomFit(); document.querySelector('#note').hidden = true; }); await t.rest(200); };
/** A plate and its holes as they come from the tools, in the style a first drawing has. */
const draftDrawn = async (t) => {
  for (const [tool, x, y, w, h] of [['rect', 20, 20, 120, 70], ['ellipse', 32, 32, 12, 12], ['ellipse', 116, 32, 12, 12], ['ellipse', 32, 66, 12, 12], ['ellipse', 116, 66, 12, 12], ['ellipse', 65, 40, 30, 30]]) { const n = await t.look((k) => { window.__draft.setTool(k); return window.__draft.page().nodes.length; }, tool); await t.key('Enter'); await t.until((was) => window.__draft.page().nodes.length > was, n, 5000); await t.look((b) => { const d = window.__draft, page = d.S.page; d.change([{ op: 'set_box', page, id: d.page().nodes.at(-1).id, ...b }], { quiet: true }); }, { x, y, w, h }); }
  await t.look(() => { const d = window.__draft; d.S.sel.clear(); d.zoomFit(); document.querySelector('#note').hidden = true; }); await t.rest(200);
};
const draftAt = (t, x, y) => t.look(([a, b]) => { const r = document.querySelector('#cv').getBoundingClientRect(), { cam } = window.__draft.S; return [r.left + (a - cam.x) * cam.z, r.top + (b - cam.y) * cam.z]; }, [x, y]);
const draftPick = async (t, x, y, name) => { await t.tapAt(await draftAt(t, x, y)); await t.until((n) => { const d = window.__draft; return [...d.S.sel].some((i) => d.page().nodes.find((q) => q.id === i)?.name === n); }, name, 5000); };
const draftDo = (action, then) => async (t) => { if (!await t.p.locator(then).first().isVisible()) await t.look((a) => { window.__draft.runAction(a); }, action); await t.shown(then); };
const draftCard = (x, y, name) => async (t) => { await draftPick(t, x, y, name); await draftDo('size', '#boxcard')(t); };
const DRAFT = {
  home: 'light', page: '', keep: (theme) => ({ 'alloy.draft.theme': JSON.stringify(theme), 'alloy.draft.sound': 'false' }), walks: [
    { workers: 'allow', open: draftReady, scenes: [{ name: 'empty', both: true, tablet: true, go: () => {} }] }, { workers: 'allow', open: draftReady, scenes: [{ name: 'drawn', both: true, go: draftDrawn }] },
    ...[
      { name: 'drawing', both: true, tablet: true, go: () => {} },
      { name: 'picked', go: (t) => draftPick(t, 60, 35, 'Plate') }, { name: 'inspector', both: true, go: draftCard(60, 35, 'Plate') }, { name: 'inspector-text', go: draftCard(30, 101, 'Note') }, { name: 'inspector-hole', go: draftCard(33, 50, 'Left hole') },
      { name: 'menu', go: async (t) => { await draftPick(t, 137, 32, 'Marker'); await t.menuAt(await draftAt(t, 137, 32)); await t.shown('#cmenu'); } },
      { name: 'several', go: async (t) => { await draftPick(t, 60, 35, 'Plate'); await t.look(() => { window.__draft.runAction('several'); }); await t.tapAt(await draftAt(t, 137, 32)); await t.until(() => window.__draft.S.sel.size === 2, null, 5000); await t.shown('#scope'); } }, { name: 'inspector-several', both: true, go: async (t) => { await t.look(() => { window.__draft.runAction('select-all'); }); await draftDo('style', '#boxcard')(t); } },
      { name: 'dimension', go: async (t) => { await draftPick(t, 60, 92, 'Base line'); await draftDo('dimension', '#dpop')(t); } },
      { name: 'pen', both: true, go: async (t) => { await t.look(() => { window.__draft.setTool('pen'); }); for (const [x, y] of [[115, 60], [150, 60], [150, 84]]) { await t.tapAt(await draftAt(t, x, y)); await t.rest(150); } await t.shown('#scope-p'); } },
      { name: 'side', go: async (t) => { await draftPick(t, 137, 32, 'Marker'); await t.look(() => { window.__draft.runAction('edit'); }); await t.tapAt(await draftAt(t, 137, 25)); await t.until(() => window.__draft.S.sides.length === 1, null, 5000); await draftDo('dimension', '#dpop')(t); } },
      { name: 'layers', both: true, go: draftDo('layers', '#layers') }, { name: 'only-one', on: 'desktop', both: true, go: async (t) => { await draftDo('layers', '#layers')(t); await t.look(() => { document.querySelector('#ltree [aria-label="Show only Plate"]').click(); }); await t.shown('#scope'); } }, { name: 'parameters', both: true, go: draftDo('params', '#params') }, { name: 'shortcuts', on: 'desktop', go: draftDo('keys', '#keys') }, { name: 'tools', on: 'phone', go: async (t) => { await t.press('#toolsb'); await t.shown('#tmenu'); } }, { name: 'inspector-line', both: true, go: async (t) => { await draftPick(t, 60, 92, 'Base line'); await draftDo('size', '#boxcard')(t); } },
      { name: 'file', both: true, go: async (t) => { await t.press('#pn'); await t.shown('#files'); } }, { name: 'settings', both: true, go: async (t) => { await t.press('#set'); await t.shown('#sheet'); } },
      { name: 'ask', both: true, go: async (t) => { await t.press('#askb'); await t.shown('#ask'); } }, { name: 'zoom', go: async (t) => { await t.press('#zoomv'); await t.shown('#zmenu'); } },
    ].map((s) => ({ workers: 'allow', open: draftPlate, scenes: [s] })),
  ],
};
export const APPS = { forge: FORGE, plan: PLAN, 'alloy-build': BUILD, draft: DRAFT };

// ── the round
/** The built app as a host serves it. */
export async function serve(dist) {
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.alloyext': 'application/zip' }, root = path.resolve(dist);
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`no index.html in ${dist}: build the app first`);
  const srv = http.createServer((q, r) => { let f; try { f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); } catch { f = ''; } if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); return { srv, url: `http://localhost:${srv.address().port}/` };
}
const MS = { page: 90000, scene: 45000 };
/** Walks every scene asked for and says each picture as lines; a scene that fails is named and the next one goes on. Gives the counts. */
export async function walk({ name, app = APPS[name], browser, url, only = '', out = '', say = console.log, settle = 450 }) {
  const n = { shots: 0, missed: 0 }, put = (shot, bytes) => { for (const l of shotLines(shot, bytes)) say(l); if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, shot + '.jpg'), bytes); } }, miss = (shot, e) => { n.missed++; say(`MISS ${shot} ${plain(e)}`); };
  for (const device of Object.keys(DEVICES)) for (const theme of [app.home, app.home === 'dark' ? 'light' : 'dark']) for (const w of app.walks) {
    const todo = w.scenes.filter((s) => (theme === app.home || (s.both && device !== 'tablet')) && (device !== 'tablet' || s.tablet) && (!s.on || s.on === device) && wanted(only, `${name}-${device}-${theme}-${s.name}`)); if (!todo.length) continue;
    let c, p, t, at = '', opened; const called = (s) => `${name}-${device}-${theme}-${s.name}`, take = (ms = 20000) => within(ms, p.screenshot({ type: 'jpeg', quality: 55, scale: 'css', timeout: ms })), shut = async () => { const old = c; c = null; if (old) await within(10000, old.close()).catch(() => {}); };
    const open = async () => {
      c = await browser.newContext({ ...DEVICES[device], serviceWorkers: w.workers || 'block' }); c.setDefaultTimeout(15000); await c.route((u) => /^https?:/.test(u.protocol) && !u.href.startsWith(url), (r) => r.abort()); // later stand-ins come first
      await c.addInitScript((kv) => { try { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); } catch { /* storage is off */ } }, app.keep(theme)); if (w.before) await c.addInitScript(w.before);
      p = await c.newPage(); p.on('pageerror', (e) => say(`FAULT ${at} ${plain(e)}`)); p.on('dialog', (d) => d.dismiss().catch(() => {})); t = hands(p, c, device); if (w.servers) await w.servers(t); await p.goto(url + app.page + (w.query || '')); await w.open(t);
    };
    for (const s of todo) {
      at = called(s);
      try { if (!c) { opened = false; await within(w.ms || MS.page, open()); opened = true; } else if (w.tidy) await within(20000, w.tidy(t)); await within(s.ms || MS.scene, Promise.resolve(s.go(t))); await p.waitForTimeout(settle); put(at, await take()); n.shots++; }
      catch (e) {
        miss(at, e); if (p && !p.isClosed?.()) await take(8000).then((b) => put(at + '-missed', b)).catch(() => {});
        if (!opened) { for (const r of todo.slice(todo.indexOf(s) + 1)) miss(called(r), 'its page did not open'); break; }
        if (e.hung) await shut(); // a page that no longer answers is opened afresh for the next scene
      }
    }
    await shut();
  }
  say(`DONE ${name}: ${n.shots} pictures, ${n.missed} missed`); return n;
}

async function main() {
  let o; try { o = readArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 2; return; }
  if (o.from) { const { shots, broken } = readLog(fs.readFileSync(o.from, 'utf8')); fs.mkdirSync(o.out, { recursive: true }); for (const [k, v] of shots) fs.writeFileSync(path.join(o.out, k.replace(/[^\w.-]/g, '_') + '.jpg'), v); console.log(`${shots.size} pictures in ${o.out}${broken.length ? `; pieces are missing of ${broken.join(', ')}` : ''}`); return; }
  let pw; try { pw = await import(process.env.PLAYWRIGHT || 'playwright'); pw = pw.default || pw; } catch { console.error('Playwright is not installed. Set PLAYWRIGHT to its index.mjs'); process.exitCode = 1; return; }
  const { srv, url } = await serve(o.dist), browser = await pw.chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
  try { const n = await walk({ name: o.app, browser, url, only: o.only, out: o.out }); if (!n.shots) { console.error(n.missed ? 'No scene could be pictured.' : `No scene is called "${o.only}".`); process.exitCode = 1; } } finally { await browser.close(); srv.closeAllConnections(); srv.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
