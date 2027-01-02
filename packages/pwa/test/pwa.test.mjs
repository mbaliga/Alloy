// The shared install and offline setup, headless: node --test packages/pwa/test/pwa.test.mjs. The service worker's basic behaviour is also
// covered by forge/test_offline.mjs, and in a browser by forge/test_ui_offline.mjs and forge/test_ui_devices.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { detectPlatform, openFilePickers } from '../src/platform.js';
import { createInstall, installSteps } from '../src/install.js';
import { saveFile, needsShareSheet } from '../src/save-file.js';
import { createKeep, createStartGuard } from '../src/keep.js';
import { createTabs } from '../src/tabs.js';
import { createBack } from '../src/back.js';
import { createOffline } from '../src/offline.js';
import { describeWork, describeOffline, describePersist } from '../src/offline-words.js';
import { buildManifest, swSource, writeServiceWorker, TEMPLATE } from '../tools/service-worker.mjs';
import { checkApp } from '../tools/check-app.mjs';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  iphoneApp: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/150.0.0.0 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/140.0.0.0 Mobile Safari/537.36',
  firefox: 'Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
  webview: 'Mozilla/5.0 (Linux; Android 16; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/150.0.0.0 Mobile Safari/537.36',
};
const win = (ua, { touch = 5, app = false, legacy } = {}) => { const l = {}; return { l, navigator: { userAgent: ua, maxTouchPoints: touch, standalone: legacy }, matchMedia: (q) => ({ matches: app && /standalone/.test(q) }), addEventListener: (t, f) => { l[t] = f; } }; };
const plat = (...a) => detectPlatform(win(...a));

test('platform: iPhone, iPad (which says it is a Mac), Android, a computer; in a tab, installed, or inside another app', () => {
  assert.deepEqual(plat(UA.iphone), { os: 'ios', apple: true, mobile: true, standalone: false, browser: 'safari', inApp: false });
  assert.equal(plat(UA.mac, { touch: 5 }).os, 'ipados'); assert.equal(plat(UA.mac, { touch: 0 }).os, 'desktop');
  assert.equal(plat(UA.iphoneApp, { app: true }).standalone, true); assert.equal(plat(UA.iphoneApp, { app: true }).inApp, false, 'a Home Screen app has no Safari in its name and is not another app');
  assert.equal(plat(UA.iphone, { legacy: true }).standalone, true, 'navigator.standalone, the old iOS way');
  assert.equal(plat(UA.iphoneApp).inApp, true, 'a page inside another iPhone app'); assert.equal(plat(UA.webview).inApp, true);
  assert.deepEqual([plat(UA.iphoneChrome).browser, plat(UA.android).browser, plat(UA.samsung).browser, plat(UA.firefox).browser], ['chrome', 'chrome', 'samsung', 'firefox']);
  assert.equal(plat(UA.android).os, 'android'); assert.equal(detectPlatform({}).os, 'desktop');
});
test('file pickers: phones and tablets lose the type filter as the picker opens, a computer keeps it', () => {
  const run = (ua, touch) => { let click = null; const w = { ...win(ua, { touch }), document: { addEventListener: (t, f, cap) => { assert.equal(cap, true); click = f; } } }; openFilePickers(w); const at = new Set(['accept']); if (click) click({ target: { tagName: 'INPUT', type: 'file', hasAttribute: (a) => at.has(a), removeAttribute: (a) => at.delete(a) } }); return at.has('accept'); };
  assert.equal(run(UA.iphone), false); assert.equal(run(UA.android), false); assert.equal(run(UA.mac, 5), false); assert.equal(run(UA.mac, 0), true);
});

test('install: the browser prompt where there is one, steps on iPhone and iPad, nothing once installed or inside another app', async () => {
  let ev = { prompt: async () => { ev.shown = true; }, userChoice: Promise.resolve({ outcome: 'accepted' }) };
  let i = createInstall({ win: win(UA.android), takeCaught: () => { const e = ev; return e; } });
  assert.equal(i.state.how, 'prompt'); assert.equal(await i.prompt(), 'accepted'); assert.ok(ev.shown);
  const w = win(UA.android); i = createInstall({ win: w, takeCaught: () => null }); assert.equal(i.state.how, 'steps', 'Android without a prompt (Firefox): the menu'); assert.equal(await i.prompt(), 'unavailable');
  let told = 0; i.subscribe(() => told++); w.l.appinstalled(); assert.equal(i.state.installed, true); assert.equal(i.state.how, 'none'); assert.equal(told, 1);
  assert.equal(createInstall({ win: win(UA.iphone), takeCaught: () => null }).state.how, 'steps');
  assert.equal(createInstall({ win: win(UA.iphoneApp, { app: true }), takeCaught: () => null }).state.how, 'none');
  assert.equal(createInstall({ win: win(UA.webview), takeCaught: () => null }).state.how, 'none');
  assert.equal(createInstall({ win: win(UA.mac, { touch: 0 }), takeCaught: () => null }).state.how, 'none');
  assert.match(installSteps(plat(UA.iphone), 'Forge').join(' '), /Share.*Add to Home Screen.*open Forge from its icon/); assert.match(installSteps(plat(UA.firefox)).join(' '), /menu.*Install or Add to Home screen/);
});

const saver = (ua, opts, share) => { const did = []; const w = { ...win(ua, opts), File, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, setTimeout() {}, document: { createElement: () => ({ click() { did.push('link'); }, remove() {} }), body: { append() {} } } }; Object.assign(w.navigator, share ? { share: async (d) => { did.push('share ' + d.files[0].name); await share(did); }, canShare: () => true } : {}); return { w, did }; };
test('saving a file: the share sheet in an iPhone or iPad app, a download everywhere else', async () => {
  let s = saver(UA.iphoneApp, { app: true }, () => {}); assert.equal(await saveFile(new Blob(['x']), 'a.stp', { win: s.w }), 'shared'); assert.deepEqual(s.did, ['share a.stp']);
  for (const [ua, o] of [[UA.iphone, {}], [UA.android, { app: true }], [UA.mac, { touch: 0 }]]) { s = saver(ua, o, () => {}); assert.equal(await saveFile(new Blob(['x']), 'a.stp', { win: s.w }), 'saved'); assert.deepEqual(s.did, ['link']); }
  assert.equal(needsShareSheet(plat(UA.mac, { touch: 5, app: true })), true);
});
test('saving a file: a long export asks for a new tap; closing the sheet is a cancel; a real failure is reported', async () => {
  const err = (name) => Object.assign(new Error(name), { name });
  let n = 0, s = saver(UA.iphoneApp, { app: true }, () => { if (!n++) throw err('NotAllowedError'); });
  assert.equal(await saveFile(new Blob(['x']), 'a.stp', { win: s.w, askTap: (name, go) => { s.did.push('asked ' + name); return go(); } }), 'shared'); assert.deepEqual(s.did, ['share a.stp', 'asked a.stp', 'share a.stp']);
  s = saver(UA.iphoneApp, { app: true }, () => { throw err('NotAllowedError'); }); assert.equal(await saveFile(new Blob(['x']), 'a.stp', { win: s.w, askTap: async () => null }), 'cancelled');
  s = saver(UA.iphoneApp, { app: true }, () => { throw err('AbortError'); }); assert.equal(await saveFile(new Blob(['x']), 'a.stp', { win: s.w }), 'cancelled');
  s = saver(UA.iphoneApp, { app: true }, () => { throw err('DataError'); }); await assert.rejects(saveFile(new Blob(['x']), 'a.stp', { win: s.w }), { name: 'DataError' });
});

// a small IndexedDB: one store, requests that answer later, and faults on demand
function fakeIdb({ fail = null } = {}) {
  const data = new Map(), o = { data, fail, opens: 0, puts: 0 };
  o.open = () => { o.opens++; const r = {}; setTimeout(() => { if (o.fail === 'open') { r.error = new Error('blocked'); return r.onerror(); } r.result = { createObjectStore() {}, close() {}, transaction: (_, mode) => { if (o.fail === 'gone') { o.fail = null; throw Object.assign(new Error('connection lost'), { name: 'InvalidStateError' }); } const t = { objectStore: () => ({ get: (k) => { const q = { result: data.get(k) }; setTimeout(() => q.onsuccess?.(), 0); return q; }, put: (v, k) => { o.puts++; if (o.fail === 'quota') { t.error = Object.assign(new Error('full'), { name: 'QuotaExceededError' }); return {}; } data.set(k, structuredClone(v)); return {}; }, delete: (k) => { data.delete(k); return {}; } }) }; setTimeout(() => (t.error ? t.onabort() : t.oncomplete()), 4); return t; } }; r.onupgradeneeded && r.onupgradeneeded(); r.onsuccess(); }, 0); return r; };
  return o;
}
test('keep: a project of any size comes back, the newest save wins, and the same text again is not a change', async () => {
  const idb = fakeIdb(), k = createKeep({ name: 't', idb, now: () => 5 }); assert.equal(await k.load(), null);
  const big = 'x'.repeat(8e6); const all = await Promise.all([k.save('a'), k.save('b'), k.save(big)]); assert.deepEqual(all, [true, true, true]); assert.ok(idb.puts <= 2, 'saves made while one is running are merged');
  assert.equal((await createKeep({ name: 't', idb }).load()).text, big); assert.equal(k.state.bytes, 8e6);
  await k.exported(big); assert.equal(k.state.changed, false); const n = idb.puts; await k.save(big); assert.equal(idb.puts, n); assert.equal(k.state.changed, false);
  await k.save('c'); assert.equal(k.state.changed, true); const again = createKeep({ name: 't', idb }); await again.load(); assert.deepEqual([again.state.fileAt, again.state.changed], [5, true], 'when it was last saved to a file survives a restart');
});
test('keep: a save marked as mine never goes over what another window wrote, and goes on once that has been read', async () => {
  const idb = fakeIdb(), a = createKeep({ name: 't', idb }), b = createKeep({ name: 't', idb }); await a.save('one'); await b.load(); assert.equal(await a.save('two', { mine: true }), true); assert.equal(await b.save('other', { mine: true }), 'other'); assert.equal((await a.load()).text, 'two', 'nothing was written');
  assert.equal(await b.save('other', { mine: true }), 'other', 'and it is not taken for saved'); assert.equal(await b.exported('other', { mine: true }), 'other'); await b.load(); assert.equal(await b.save('other', { mine: true }), true); assert.equal(b.state.error, null);
});
test('keep: a full or blocked store is said, not swallowed; a lost connection (iOS after sleep) is opened again', async () => {
  let idb = fakeIdb({ fail: 'quota' }), k = createKeep({ name: 't', idb }); assert.equal(await k.save('a'), false); assert.equal(k.state.error, 'quota');
  idb.fail = null; assert.equal(await k.save('a'), true, 'the same text is tried again after a failure'); assert.equal(k.state.error, null);
  k = createKeep({ name: 't', idb: null }); assert.equal(await k.load(), null); assert.equal(await k.save('a'), false); assert.equal(k.state.error, 'blocked');
  idb = fakeIdb(); k = createKeep({ name: 't', idb }); await k.save('a'); idb.fail = 'gone'; assert.equal(await k.save('b'), true); assert.equal(idb.opens, 2);
});
test('keep: a save marked as mine that is refused on the spot says why, and goes on when there is room', async () => {
  const idb = fakeIdb(), open = idb.open, full = { on: true }; idb.open = () => { const r = open(); setTimeout(() => { const t = r.result.transaction; r.result.transaction = (...a) => { const x = t(...a), s = x.objectStore; x.objectStore = () => { const o = s(), put = o.put; o.put = (...b) => { if (full.on) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); return put(...b); }; return o; }; return x; }; }, 0); return r; };
  const k = createKeep({ name: 't', idb }); await k.load(); assert.equal(await k.save('a', { mine: true }), false); assert.equal(k.state.error, 'quota'); full.on = false; assert.equal(await k.save('a', { mine: true }), true); assert.equal(k.state.error, null);
});
test('keep: a store that never answers does not hold the start', async () => { const k = createKeep({ name: 't', idb: { open: () => ({}) } }); assert.equal(await k.load({ wait: 20 }), null); });
test('keep: a project put aside is not replaced by later saves', async () => {
  const k = createKeep({ name: 't', idb: fakeIdb() }); await k.save('heavy'); await k.setAside('heavy'); await k.save('new'); assert.equal(await k.aside(), 'heavy'); assert.equal((await k.load()).text, 'new'); await k.dropAside(); assert.equal(await k.aside(), null);
});
test('keep: the shelf holds every project that made room for another, the same one once, and says when there is no room', async () => {
  const idb = fakeIdb(); let t = 100; const k = createKeep({ name: 't', idb, now: () => ++t }); assert.deepEqual(await k.shelf.list(), []);
  const a = await k.shelf.put({ name: 'Lamp', info: '3 steps' }, 'one'), b = await k.shelf.put({ name: 'Clock' }, 'two'); assert.equal((await k.shelf.put({ name: 'Lamp' }, 'one')).id, a.id); await k.save('open now');
  const again = createKeep({ name: 't', idb }); assert.deepEqual((await again.shelf.list()).map((e) => [e.name, e.info, e.bytes]), [['Clock', '', 3], ['Lamp', '3 steps', 3]]); assert.equal(await again.shelf.text(a.id), 'one'); assert.equal((await again.load()).text, 'open now');
  await again.shelf.drop(a.id); assert.deepEqual((await k.shelf.list()).map((e) => e.id), [b.id]); assert.equal(await k.shelf.text(a.id), null); idb.fail = 'quota'; assert.equal(await k.shelf.put({ name: 'Big' }, 'x'), null); idb.fail = null; assert.equal((await k.shelf.list()).length, 1);
});
test('start guard: two starts that never finished trip it; a finished start or a normal close clears it', () => {
  const m = new Map(), g = createStartGuard({ get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) });
  assert.equal(g.begin(), false); assert.equal(g.begin(), false); assert.equal(g.begin(), true); g.done(); assert.equal(g.begin(), false); g.done(); assert.equal(g.begin(), false);
});
test('Android back: closes the sheet, then leaves the app alone', () => {
  let open = true, made = 0, closed = 0; const live = new Set(); class CloseWatcher { constructor() { made++; live.add(this); } destroy() { live.delete(this); } }
  const b = createBack({ win: { CloseWatcher }, isOpen: () => open, close: () => { closed++; open = false; } });
  b.sync(); b.sync(); assert.equal(made, 1); const [w] = live; live.delete(w); w.onclose(); assert.equal(closed, 1); assert.equal(b.active, false, 'nothing open: the next back is the system\'s');
  open = true; b.sync(); open = false; b.sync(); assert.equal(live.size, 0, 'closed by a tap: the watcher goes too'); createBack({ win: {}, isOpen: () => true, close() {} }).sync();
});

test('words: where the project is and what deletes it, per device', () => {
  const s = { fileAt: 0, changed: true, error: null }, d = (p, installed, st = s) => describeWork(st, { platform: p, installed });
  assert.match(d(plat(UA.iphone), false).detail, /Safari deletes it after 7 days without a visit\. Install Forge or save a project file/); assert.equal(d(plat(UA.iphone), false).tone, 'warn');
  assert.match(d(plat(UA.iphoneApp, { app: true }), true).detail, /Deleting the app from the Home Screen deletes it too/); assert.equal(d(plat(UA.android), true).line, 'Saved on this device');
  assert.match(d(plat(UA.android), true, { ...s, error: 'quota' }).line, /^Not saved/); assert.match(d(plat(UA.android), true, { ...s, error: 'blocked' }).detail, /project file/);
  assert.equal(d(plat(UA.android), true).file, 'No file copy yet.'); const t = Date.UTC(2026, 11, 22, 12); assert.equal(d(plat(UA.android), true, { fileAt: t, changed: false }).file, 'File copy saved 22 Dec.'); assert.equal(d(plat(UA.android), true, { fileAt: t, changed: true }).file, 'Changed since the file copy of 22 Dec.');
  const ready = { phase: 'ready', done: 1, total: 1, bytes: 1e6, persisted: false }; assert.doesNotMatch(describeOffline(ready, { installed: true }).detail + describePersist(ready, { installed: true }), /7 days/, 'an installed app is not cleared after 7 days'); assert.match(describeOffline(ready, { app: 'Draft', holds: 'The drawing tools' }).detail, /^The drawing tools are stored/);
});

// ── the worker: only this version's bytes, and only what changed
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-'));
const put = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
const template = fs.readFileSync(TEMPLATE, 'utf8');
function worker(files, { stores = new Map(), serve = files, app = 'alloy-test' } = {}) {
  const d = tmp(); for (const [k, v] of Object.entries(files)) put(d, k, v);
  const scope = 'https://a.test/', on = {}, posted = [], fetched = [];
  const caches = { open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); const s = stores.get(n); return { match: async (u) => s.get(String(u))?.clone(), put: async (u, r) => { s.set(String(u), r.clone()); } }; }, keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k) };
  const self = { registration: { scope }, location: { origin: 'https://a.test' }, clients: { matchAll: async () => [{ postMessage: (m) => posted.push(m) }], claim: async () => {} }, skipWaiting() {}, addEventListener: (t, f) => { on[t] = f; } };
  const fetch = async (u) => { const p = String(u).slice(scope.length) || 'index.html'; fetched.push(p); return p in serve ? new Response(serve[p], { headers: { 'content-type': 'text/x', 'content-length': '1' } }) : new Response('', { status: 404 }); };
  vm.runInNewContext(swSource(template, buildManifest(d, template), app), { self, caches, fetch, URL, Response, Headers, Uint8Array, crypto: globalThis.crypto, Promise, Set, Map, Error, JSON });
  const run = async (t, ev = {}) => { let p; on[t]({ ...ev, waitUntil: (x) => { p = x; } }); await p; };
  return { run, stores, posted, fetched };
}
test('worker: an update downloads only the files that changed and copies the rest from the version on the device', async () => {
  const v1 = { 'index.html': 'one', 'app.js': 'a1', 'big.wasm': 'W' }, a = worker(v1); await a.run('install'); await a.run('activate'); assert.equal(a.fetched.length, 3);
  const b = worker({ ...v1, 'index.html': 'two', 'app.js': 'a2' }, { stores: a.stores }); await b.run('install'); assert.deepEqual(b.fetched.sort(), ['app.js', 'index.html']);
  await b.run('activate'); const [name] = [...b.stores.keys()]; assert.equal(b.stores.size, 1); assert.equal(await b.stores.get(name).get('https://a.test/big.wasm').text(), 'W');
  assert.equal(b.stores.get(name).get('https://a.test/app.js').headers.get('content-type'), 'text/x', 'the type survives (WebAssembly needs it)');
});
test('worker: a file that is not this version is refused (a Wi-Fi sign-in page, a half-finished deploy); a page the host added to is not', async () => {
  const v = { 'index.html': 'page', 'app.js': 'code' };
  let w = worker(v, { serve: { ...v, 'app.js': '<html>Sign in</html>' } }); await assert.rejects(w.run('install')); assert.equal(w.posted.filter((m) => m.type === 'error').pop().code, 'mismatch'); assert.ok(![...w.stores.values()].some((s) => s.has('https://a.test/app.js')));
  w = worker(v, { serve: { ...v, 'index.html': 'page<!-- host -->' } }); await w.run('install'); assert.ok(w.posted.some((m) => m.type === 'complete'));
});
test('worker: two apps on one address keep to their own caches, and an app id is required', async () => {
  const stores = new Map(); await worker({ 'index.html': 'd' }, { stores, app: 'alloy-draft' }).run('install'); const p = worker({ 'index.html': 'p' }, { stores, app: 'alloy-plan' }); await p.run('install'); await p.run('activate'); assert.equal(stores.size, 2);
  assert.throws(() => swSource(template, { files: [] }), /app id/);
});

// ── updates
const machine = (over = {}) => { const l = {}, doc = {}, sent = []; const answer = (m, ports) => { sent.push(m.type); if (ports) ports[0].postMessage({ total: 1, totalBytes: 1, cached: 1 }); }; const w = () => { const x = { state: 'installed', on: [], postMessage: answer, addEventListener: (_, f) => x.on.push(f) }; return x; };
  const reg = { active: w(), waiting: null, installing: null, addEventListener() {}, updates: 0, update: async () => { reg.updates++; } }; let clock = 1e9, reloads = 0;
  const W = { isSecureContext: true, caches: {}, location: { protocol: 'https:', reload: () => reloads++ }, document: { visibilityState: 'visible', addEventListener: (t, f) => { doc[t] = f; } }, navigator: { onLine: true, serviceWorker: { controller: {}, register: async () => reg, addEventListener: (t, f) => { l[t] = f; } } } };
  return { o: createOffline({ win: W, now: () => clock, ...over }), reg, w, l, doc, W, sent, tick: (ms) => { clock += ms; }, reloads: () => reloads }; };
test('updates: an app left open for days looks for a new version when it comes to the front, at most hourly and not offline', async () => {
  const m = machine(); await m.o.start(); m.doc.visibilitychange(); assert.equal(m.reg.updates, 0); m.tick(61 * 60e3); m.W.navigator.onLine = false; m.doc.visibilitychange(); assert.equal(m.reg.updates, 0); m.W.navigator.onLine = true; m.doc.visibilitychange(); m.doc.visibilitychange(); assert.equal(m.reg.updates, 1);
});
test('updates: the work is saved before the reload, and there is no reload if it could not be', async () => {
  const log = []; let ok = false; const m = machine({ beforeReload: async () => { log.push('save'); return ok; } }); await m.o.start(); m.reg.waiting = m.w();
  assert.equal(await m.o.applyUpdate(), false); assert.ok(!m.sent.includes('skip')); assert.equal(m.reloads(), 0);
  ok = true; assert.equal(await m.o.applyUpdate(), true); assert.ok(m.sent.includes('skip')); m.reg.waiting.state = 'activated'; m.reg.waiting.on.forEach((f) => f()); assert.equal(m.reloads(), 1); assert.deepEqual(log, ['save', 'save']);
});
test('updates: a window whose version was replaced from another window says so; the first visit does not', async () => {
  let m = machine(); await m.o.start(); m.l.controllerchange(); assert.equal(m.o.state.replaced, true); await m.o.applyUpdate(); assert.equal(m.reloads(), 1);
  m = machine(); m.W.navigator.serviceWorker.controller = null; await m.o.start(); m.l.controllerchange(); assert.equal(m.o.state.replaced, false);
});

test('the package imports only itself', () => { const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'); for (const d of ['src', 'tools']) for (const f of fs.readdirSync(path.join(root, d)).filter((x) => /\.m?js$/.test(x))) for (const m of fs.readFileSync(path.join(root, d, f), 'utf8').matchAll(/^import[^'"]*['"]([^'"]+)['"]/gm)) assert.ok(/^(\.\/|fs$|path$|crypto$|url$)/.test(m[1]), `${f} imports ${m[1]}`); });

// ── the build check
const crc = (b) => { let c, r = 0xffffffff; for (const x of b) { c = (r ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; r = (r >>> 8) ^ c; } return (r ^ 0xffffffff) >>> 0; };
const png = (n, alpha) => { const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), b.length + 4); return o; }; const h = Buffer.alloc(13); h.writeUInt32BE(n, 0); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = alpha ? 6 : 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(Buffer.alloc((n * (alpha ? 4 : 3) + 1) * n))), chunk('IEND', Buffer.alloc(0))]); };
test('build check: a complete app passes; each missing piece is named', () => {
  const make = (change = {}) => { const d = tmp(), m = { id: './', name: 'Alloy Draft', short_name: 'Draft', start_url: './', scope: './', display: 'standalone', background_color: '#000', theme_color: '#000', icons: [{ src: 'i192.png', sizes: '192x192' }, { src: 'i512.png', sizes: '512x512' }, { src: 'mask.png', sizes: '512x512', purpose: 'maskable' }], ...change.manifest };
    put(d, 'index.html', change.html || '<link rel="manifest" href="manifest.webmanifest"><meta name="viewport" content="width=device-width,viewport-fit=cover"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Draft"><link rel="apple-touch-icon" href="touch.png">');
    put(d, 'manifest.webmanifest', JSON.stringify(m)); put(d, 'i192.png', png(192, true)); put(d, 'i512.png', png(512, true)); put(d, 'mask.png', png(512, !!change.maskAlpha)); put(d, 'touch.png', png(180, false)); writeServiceWorker(d, { app: 'alloy-draft' }); return d; };
  assert.deepEqual(checkApp(make(), { app: 'alloy-draft' }), []);
  assert.match(checkApp(make({ manifest: { id: 'x' } }))[0], /must never change/); assert.match(checkApp(make({ maskAlpha: true }))[0], /opaque/); assert.match(checkApp(make(), { app: 'alloy-plan' })[0], /belongs to alloy-draft/);
  assert.ok(checkApp(make({ html: '<p>' })).length >= 4); const d = make(); put(d, 'late.js', 'x'); fs.rmSync(path.join(d, 'i192.png')); assert.ok(checkApp(d).some((x) => /i192/.test(x))); assert.deepEqual(checkApp(tmp()), ['index.html is missing', 'manifest.webmanifest is missing', 'sw.js is missing']);
});

test('two tabs: the older one is told before it saves over the newer one, and may take over', () => {
  const disk = new Map(), store = { get: (k) => disk.get(k) ?? null, set: (k, v) => { disk.set(k, v); return true; } };
  const a = createTabs(store), b = createTabs(store); a.start(); b.start();
  assert.ok(a.clear() && b.clear());
  a.wrote(); assert.ok(a.clear(), 'its own save is no surprise'); assert.equal(b.clear(), false);
  const on = {}, win = { addEventListener: (e, f) => { on[e] = f; }, removeEventListener: (e) => { delete on[e]; } }; let asked = 0;
  const off = b.watch(win, () => { asked++; }); on.storage(); assert.equal(asked, 1);
  b.start(); b.wrote(); on.focus(); assert.equal(asked, 1, 'settled'); assert.equal(a.clear(), false, 'now the other one is behind'); off(); assert.deepEqual(on, {});
  const blocked = createTabs({ get() { throw new Error('no'); }, set() { throw new Error('no'); } }); blocked.start(); blocked.wrote(); assert.equal(blocked.clear(), true);
});
