// Headless tests for offline use (node --test test_offline.mjs): the manifest the build derives from dist/, the service worker's
// behaviour (run in a sandbox with fake caches and fetch), the plain-language failures, the state machine and the kernel client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execSync } from 'node:child_process';
import { listFiles, buildManifest, swSource as fillSw, writeServiceWorker as writeSw, SW_NAME, TEMPLATE as TEMPLATE_FILE } from '../packages/pwa/tools/service-worker.mjs';
import { NEEDS_FILE, isFetchFailure, friendly, kernelNote } from '../packages/core/src/offline-msg.js';
import { describeOffline, describePersist, describeCheck } from '../packages/pwa/src/offline-words.js';
import { createOffline } from './src/offline.js';
import { checkApp } from '../packages/pwa/tools/check-app.mjs';
import { createOcctClient } from '../packages/kernel/src/occt/client.js';

const TEMPLATE = fs.readFileSync(TEMPLATE_FILE, 'utf8'), app = 'alloy-forge';
const swSource = (t, m) => fillSw(t, m, app), writeServiceWorker = (d) => writeSw(d, { app });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'offline-'));
const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const sample = () => { const d = tmp(); put(d, 'index.html', '<html>'); put(d, 'app.js', 'a'); put(d, 'occt/replicad_single.wasm', 'wasm'); put(d, 'ext-samples/x.alloyext', 'zip'); put(d, 'manifest.webmanifest', '{}'); put(d, 'sw.js', 'old worker'); return d; };

test('manifest: every file in the directory is listed, the worker itself is not', () => {
  const d = sample(), m = buildManifest(d, TEMPLATE);
  assert.deepEqual(m.files.map((f) => f.path), ['app.js', 'ext-samples/x.alloyext', 'index.html', 'manifest.webmanifest', 'occt/replicad_single.wasm']);
  assert.equal(m.bytes, 1 + 3 + 6 + 2 + 4);
  assert.ok(!listFiles(d).includes(SW_NAME));
});
test('manifest: the version changes when any content, name or the worker changes, and only then', () => {
  const d = sample(), v0 = buildManifest(d, TEMPLATE).version;
  assert.equal(buildManifest(d, TEMPLATE).version, v0, 'stable');
  put(d, 'app.js', 'b'); const v1 = buildManifest(d, TEMPLATE).version; assert.notEqual(v1, v0);
  put(d, 'app.js', 'a'); assert.equal(buildManifest(d, TEMPLATE).version, v0, 'back to the same bytes, back to the same version');
  put(d, 'new/lazy.wasm', 'x'); assert.notEqual(buildManifest(d, TEMPLATE).version, v0, 'a new lazy file is covered without editing a list');
  assert.notEqual(buildManifest(d, TEMPLATE + ' ').version, v0, 'a changed worker is a new version');
});
test('manifest: nothing cross-origin, nothing absolute, and the worker holds no URL of its own', () => {
  const d = sample(), m = buildManifest(d, TEMPLATE), src = swSource(TEMPLATE, m);
  for (const f of m.files) assert.ok(!/^[a-z]+:|^\/\//i.test(f.path) && !f.path.startsWith('/') && !f.path.includes('..'), f.path);
  assert.ok(!/https?:\/\//.test(src), 'no third-party URL in the worker');
  assert.throws(() => swSource('no token', m)); assert.throws(() => swSource('__MANIFEST__ __MANIFEST__', m));
});
test('manifest: the built dist/sw.js lists every file in dist', () => {
  const dist = path.resolve('dist');
  if (!fs.existsSync(path.join(dist, SW_NAME))) execSync('node build.mjs', { stdio: 'ignore' });
  const src = fs.readFileSync(path.join(dist, SW_NAME), 'utf8'), m = JSON.parse(src.match(/const MANIFEST = (\{.*\});/)[1]);
  const listed = m.files.map((f) => f[0]).sort(), real = listFiles(dist).filter((f) => f !== '_headers').sort(); // _headers is a Cloudflare platform file (cloudflare/_headers), never served, so never cached
  assert.deepEqual(listed, real);
  for (const need of ['app.js', 'index.html', 'occt-worker.js', 'occt/replicad_single.js', 'occt/replicad_single.wasm', 'occt-import-js.js', 'occt-import-js.wasm', 'manifest.webmanifest', 'icon-192.png', 'alloy-logo.png', 'LICENSE.occt-import-js.txt']) assert.ok(listed.includes(need), need);
  assert.ok(listed.filter((p) => p.startsWith('ext-samples/') && p.endsWith('.alloyext')).length >= 9, 'every sample analysis package');
  for (const [p, size] of m.files) assert.equal(fs.statSync(path.join(dist, p)).size, size, p);
  assert.ok(!/https?:\/\//.test(src));
  const w = writeServiceWorker(sample()); assert.ok(w.version);
  assert.deepEqual(checkApp('dist', { app }), [], 'the build can be installed on iPhone, iPad and Android');
});

// ── the service worker, in a sandbox: fake caches, fake fetch, a fake page
function sandbox({ files = { 'index.html': 'SHELL', 'app.js': 'APP', 'occt/replicad_single.wasm': 'WASM', 'ext-samples/t.alloyext': 'ZIP' }, quotaOn = null, failOn = null } = {}) {
  const opts = { failOn };
  const d = tmp(); for (const [k, v] of Object.entries(files)) put(d, k, v);
  const src = swSource(TEMPLATE, buildManifest(d, TEMPLATE));
  const scope = 'https://forge.test/app/', stores = new Map(), listeners = {}, posted = [], fetched = [];
  const client = { postMessage: (m) => posted.push(m) };
  const caches = {
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); const s = stores.get(n); return {
      match: async (u) => { const r = s.get(String(u)); return r ? r.clone() : undefined; },
      put: async (u, r) => { if (quotaOn && String(u).endsWith(quotaOn)) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } s.set(String(u), r.clone()); },
      keys: async () => [...s.keys()] }; },
    keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k),
  };
  const fetchImpl = async (u) => { u = String(u && u.url || u); fetched.push(u); if (opts.failOn && u.endsWith(opts.failOn)) throw new TypeError('Failed to fetch'); const rel = u.slice(scope.length).split('?')[0] || 'index.html'; if (!(rel in files)) return new Response('nope', { status: 404 }); return new Response(files[rel], { status: 200 }); };
  const flags = { skipped: false, claimed: false };
  const self = { registration: { scope }, location: { origin: 'https://forge.test', href: scope + 'sw.js' }, clients: { matchAll: async () => [client], claim: async () => { flags.claimed = true; } }, skipWaiting: () => { flags.skipped = true; }, addEventListener: (t, f) => { listeners[t] = f; } };
  vm.runInNewContext(src, { self, caches, fetch: fetchImpl, URL, Response, Promise, Set, Map, Error, JSON, console, crypto: globalThis.crypto, Headers, Uint8Array });
  const wait = async (type, ev = {}) => { let p; ev.waitUntil = (x) => { p = x; }; listeners[type](ev); await p; };
  const get = async (url, { mode = 'cors', method = 'GET', headers = {} } = {}) => { let out = null; const ev = { request: { url, mode, method, headers: new Headers(headers) }, respondWith: (p) => { out = p; } }; listeners.fetch(ev); return out ? { intercepted: true, res: await out } : { intercepted: false }; };
  return { opts, scope, stores, posted, fetched, wait, get, listeners, flags, self, files };
}
test('worker: install saves every file once, reports progress, and does not take over by itself', async () => {
  const sb = sandbox(); await sb.wait('install');
  const [name] = [...sb.stores.keys()]; assert.match(name, /^alloy-forge-[0-9a-f]{12}$/);
  assert.deepEqual([...sb.stores.get(name).keys()].sort(), Object.keys(sb.files).map((f) => sb.scope + f).sort());
  assert.ok(sb.fetched.includes(sb.scope), 'the shell is fetched as the root (a host may redirect /index.html)');
  assert.equal(sb.fetched.length, 4);
  const prog = sb.posted.filter((m) => m.type === 'progress').map((m) => m.done); assert.equal(prog[prog.length - 1], 4); assert.ok(sb.posted.some((m) => m.type === 'complete'));
  assert.equal(sb.flags.skipped, false, 'no skipWaiting on install: an update waits for the person');
});
test('worker: cache first, navigations get the saved shell, nothing cross-origin is touched', async () => {
  const sb = sandbox(); await sb.wait('install'); const n = sb.fetched.length;
  let r = await sb.get(sb.scope + 'occt/replicad_single.wasm'); assert.equal(await r.res.text(), 'WASM');
  r = await sb.get(sb.scope + 'app.js?v=3'); assert.equal(await r.res.text(), 'APP', 'a query string does not miss');
  r = await sb.get(sb.scope + '?start=box', { mode: 'navigate' }); assert.equal(await r.res.text(), 'SHELL');
  r = await sb.get(sb.scope + 'some/deep/link', { mode: 'navigate' }); assert.equal(await r.res.text(), 'SHELL');
  assert.equal(sb.fetched.length, n, 'served with no network request');
  assert.equal((await sb.get('https://cdn.example.com/lib.js')).intercepted, false, 'cross-origin is never intercepted');
  assert.equal((await sb.get('https://forge.test/other-app/x.js')).intercepted, false, 'out of scope is never intercepted');
  assert.equal((await sb.get(sb.scope + 'app.js', { method: 'POST' })).intercepted, false);
  assert.equal((await sb.get(sb.scope + 'occt/replicad_single.wasm', { headers: { range: 'bytes=0-9' } })).intercepted, false);
  assert.equal((await sb.get(sb.scope + 'not-in-the-build.js')).intercepted, false, 'an unlisted file goes to the network untouched');
});
test('worker: another page of the build (the timing page) opens as itself, by its file name and by its clean URL, never as the app shell', async () => {
  const sb = sandbox({ files: { 'index.html': 'SHELL', 'app.js': 'APP', 'timing.html': 'TIMING', 'timing.js': 'TJS' } }); await sb.wait('install'); const n = sb.fetched.length;
  let r = await sb.get(sb.scope + 'timing.html', { mode: 'navigate' }); assert.equal(await r.res.text(), 'TIMING');
  r = await sb.get(sb.scope + 'timing', { mode: 'navigate' }); assert.equal(await r.res.text(), 'TIMING', 'the host serves /timing.html at /timing (cleanUrls)');
  r = await sb.get(sb.scope + 'timing?x=1', { mode: 'navigate' }); assert.equal(await r.res.text(), 'TIMING');
  r = await sb.get(sb.scope + 'index', { mode: 'navigate' }); assert.equal(await r.res.text(), 'SHELL');
  r = await sb.get(sb.scope + 'timingx', { mode: 'navigate' }); assert.equal(await r.res.text(), 'SHELL', 'an unknown path is still the app');
  assert.equal(sb.fetched.length, n, 'served with no network request');
});
test('worker: a failed save stays installing, says why (quota or network), and Save again mends only what is missing', async () => {
  const q = sandbox({ quotaOn: 'occt/replicad_single.wasm' });
  await assert.rejects(q.wait('install'));
  assert.equal(q.posted.filter((m) => m.type === 'error').pop().code, 'quota');
  const sb = sandbox({ failOn: 'app.js' }); await assert.rejects(sb.wait('install'));
  assert.equal(sb.posted.filter((m) => m.type === 'error').pop().code, 'network');
  const [name] = [...sb.stores.keys()]; assert.ok(sb.stores.get(name).size < 4 && !sb.stores.get(name).has(sb.scope + 'app.js'));
  sb.opts.failOn = null; sb.fetched.length = 0; sb.posted.length = 0; const had = new Set(sb.stores.get(name).keys());
  await sb.wait('message', { data: { type: 'refill' } }); // the connection is back and the person pressed Save again
  assert.equal(sb.stores.get(name).size, 4); assert.ok(sb.fetched.every((u) => !had.has(u) || u === sb.scope), 'only what was missing is fetched');
  assert.ok(sb.posted.some((m) => m.type === 'complete'));
});
test('worker: activation clears older versions of its own caches only, and a status ask answers with the counts', async () => {
  const sb = sandbox(); await sb.wait('install');
  sb.stores.set('alloy-forge-old', new Map()); sb.stores.set('someone-elses', new Map());
  await sb.wait('activate'); assert.ok(!sb.stores.has('alloy-forge-old')); assert.ok(sb.stores.has('someone-elses')); assert.ok(sb.flags.claimed);
  let reply = null; await sb.wait('message', { data: { type: 'status' }, ports: [{ postMessage: (m) => { reply = m; } }] });
  assert.equal(reply.cached, 4); assert.equal(reply.total, 4); assert.equal(reply.totalBytes, 'SHELL'.length + 'APP'.length + 'WASM'.length + 'ZIP'.length);
  sb.listeners.message({ data: { type: 'skip' } }); assert.equal(sb.flags.skipped, true);
});
test('worker: a refill fetches only what is missing', async () => {
  const sb = sandbox(); await sb.wait('install'); const [name] = [...sb.stores.keys()];
  sb.stores.get(name).delete(sb.scope + 'app.js'); sb.fetched.length = 0; sb.posted.length = 0;
  await sb.wait('message', { data: { type: 'refill' } });
  assert.deepEqual(sb.fetched, [sb.scope + 'app.js']); assert.ok(sb.stores.get(name).has(sb.scope + 'app.js')); assert.ok(sb.posted.some((m) => m.type === 'complete'));
});

// ── words
test('plain words: a failed fetch becomes one sentence, real errors keep their own', () => {
  for (const m of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'failed to asynchronously prepare wasm: TypeError: Failed to fetch', 'Failed to fetch dynamically imported module: x']) assert.equal(friendly(new Error(m)), NEEDS_FILE, m);
  assert.equal(friendly(new Error('the server answered 500')), 'the server answered 500'); assert.ok(!isFetchFailure(new Error('E_BUILD: wall too thin')));
  assert.equal(NEEDS_FILE, 'This needs a file that is not saved on this device yet. Connect once and it will be kept.');
});
test('plain words: a prompt never reads as a success when the kernel could not build', () => {
  assert.equal(kernelNote({ result: { bodies: [{}] } }), null); assert.equal(kernelNote({ result: null }), null);
  const n = kernelNote({ result: { fatal: 'OCCT kernel: ' + NEEDS_FILE } }); assert.match(n, /could not be built/); assert.ok(n.includes(NEEDS_FILE)); assert.match(n, /Undo/);
  assert.match(kernelNote({ result: { fatal: 'OCCT kernel: Failed to fetch' } }), /not saved on this device/);
  assert.match(kernelNote({ result: { fatal: 'bad wall' } }), /bad wall/);
});
test('plain words: the offline status lines', () => {
  assert.equal(describeOffline({ phase: 'ready', done: 24, total: 24, bytes: 33.85e6 }).line, 'Ready offline: 24 files, 34 MB');
  const saving = describeOffline({ phase: 'saving', done: 12, total: 41 }); assert.equal(saving.line, 'Not ready yet: stay online until this finishes'); assert.match(saving.detail, /12 of 41 files/); assert.match(saving.detail, /first visit has to be online/i);
  assert.match(describeOffline({ phase: 'ready', done: 1, total: 1, bytes: 1e6 }).detail, /Safari after about 7 days/); assert.equal(describeOffline({ phase: 'ready', done: 1, total: 1, bytes: 1e6 }).check, true);
  assert.match(describeOffline({ phase: 'unsupported', secure: true }).line, /not available here/);
  assert.match(describeOffline({ phase: 'unsupported', secure: false }).detail, /plain http.*https.*localhost/);
  assert.match(describeOffline({ phase: 'unsupported', secure: false, protocol: 'file:' }).detail, /opened from a file/i);
  assert.match(describeOffline({ phase: 'error', error: 'quota', bytes: 33e6 }).detail, /Free some space/); assert.equal(describeOffline({ phase: 'incomplete', done: 3, total: 9 }).save, true);
  assert.match(describeOffline({ phase: 'error', error: 'network' }).line, /^Not ready yet/); assert.match(describeOffline({ phase: 'error', error: 'network' }).detail, /Try again/);
  assert.equal(describeOffline({ phase: 'native' }).save, false);
});
test('plain words: what the storage promise and the check mean', () => {
  assert.match(describePersist({ persisted: true }), /agreed not to clear it/);
  assert.match(describePersist({ persisted: false, phase: 'ready' }), /may clear it.*Safari after about 7 days/);
  assert.equal(describePersist({ persisted: null, phase: 'ready' }), null); assert.equal(describePersist({ persisted: false, phase: 'saving' }), null);
  assert.match(describeCheck({ ok: true, total: 24, done: 24 }), /all 24 files are on this device/);
  assert.match(describeCheck({ ok: false, total: 24, done: 20 }), /4 of 24 files are missing/);
  assert.match(describeCheck({ ok: false, silent: true }), /did not answer/); assert.equal(describeCheck(null), null);
});

// ── the state machine and the kernel client
test('state: not registered in a native shell, nor without a secure context or without service workers', async () => {
  const sw = { register: () => { throw new Error('must not register'); }, addEventListener() {} };
  let o = createOffline({ win: { isSecureContext: true, navigator: { serviceWorker: sw }, caches: {} }, native: 'android' }); await o.start(); assert.equal(o.state.phase, 'native');
  o = createOffline({ win: { isSecureContext: false, navigator: { serviceWorker: sw }, caches: {} } }); await o.start(); assert.equal(o.state.phase, 'unsupported'); assert.equal(o.state.secure, false);
  o = createOffline({ win: { isSecureContext: true, navigator: {} } }); await o.start(); assert.equal(o.state.phase, 'unsupported');
});
test('state: registers, asks for persistent storage, and reports ready, saving and an update waiting', async () => {
  const sent = []; let persisted = 0;
  const worker = (s) => ({ postMessage: (m, ports) => { sent.push(m.type); if (m.type === 'status') ports[0].postMessage(s); }, addEventListener() {}, state: 'activated' });
  const reg = { active: worker({ total: 5, totalBytes: 3e6, cached: 5 }), installing: null, waiting: null, addEventListener() {}, update: async () => {} };
  const nav = { serviceWorker: { controller: {}, addEventListener() {}, register: async (u, o) => { reg.url = u; reg.opts = o; return reg; } }, storage: { persist: async () => { persisted++; return true; }, estimate: async () => ({ usage: 1e6, quota: 1e9 }) }, onLine: true };
  const o = createOffline({ win: { isSecureContext: true, navigator: nav, caches: {} } }); await o.start();
  assert.equal(reg.url, 'sw.js'); assert.equal(reg.opts.updateViaCache, 'none'); assert.equal(persisted, 1, 'asked once, after the cache was complete'); assert.equal(o.state.persisted, true);
  assert.equal(o.state.phase, 'ready'); assert.equal(o.state.total, 5); assert.equal(o.state.quota, 1e9);
  reg.waiting = worker({ total: 5, totalBytes: 3e6, cached: 5 }); await o.refresh(); assert.equal(o.state.update, true);
  reg.active = worker({ total: 5, totalBytes: 3e6, cached: 2 }); reg.waiting = null; await o.refresh(); assert.equal(o.state.phase, 'incomplete'); assert.equal(o.state.done, 2);
  await o.saveAgain(); assert.ok(sent.includes('refill')); assert.equal(o.state.phase, 'saving');
});
test('state: storage is asked for only once the cache is complete; "Check offline now" looks at every file and says what it found', async () => {
  let persisted = 0, cached = 2;
  const worker = () => ({ postMessage: (m, ports) => { if (m.type === 'status') ports[0].postMessage({ total: 5, totalBytes: 3e6, cached }); }, addEventListener() {}, state: 'activated' });
  const reg = { active: worker(), installing: null, waiting: null, addEventListener() {}, update: async () => {} };
  const nav = { serviceWorker: { controller: {}, addEventListener() {}, register: async () => reg }, storage: { persist: async () => { persisted++; return false; } }, onLine: false };
  const o = createOffline({ win: { isSecureContext: true, navigator: nav, caches: {}, location: { protocol: 'https:' } } }); await o.start();
  assert.equal(o.state.phase, 'incomplete'); assert.equal(persisted, 0, 'no persistence request while the cache is incomplete');
  let c = await o.checkNow(); assert.equal(c.ok, false); assert.equal(c.done, 2); assert.equal(o.state.phase, 'incomplete', 'a check does not change the phase'); assert.match(describeCheck(c), /3 of 5 files are missing/);
  cached = 5; c = await o.checkNow(); assert.equal(c.ok, true); assert.equal(o.state.phase, 'ready'); assert.equal(persisted, 1); assert.equal(o.state.persisted, false);
  await o.refresh(); assert.equal(persisted, 1, 'asked once');
  reg.active = { postMessage() {}, addEventListener() {}, state: 'activated' }; c = await o.checkNow(); assert.equal(c.silent, true); assert.equal(c.ok, false);
});
test('kernel client: a worker file that cannot be fetched says so in one plain sentence and the kernel can retry', async () => {
  const states = []; class W { constructor() { setTimeout(() => this.onerror({ message: '' }), 0); } postMessage() {} terminate() {} }
  globalThis.Worker = W;
  const c = createOcctClient({ onState: (s, d) => states.push([s, d]) });
  await assert.rejects(c.build({ features: [] }), (e) => e.message === NEEDS_FILE);
  assert.ok(states.some(([s, d]) => s === 'error' && d === NEEDS_FILE));
  delete globalThis.Worker;
});
