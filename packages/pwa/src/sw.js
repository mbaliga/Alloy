/* The service worker of every Alloy web app (Alloy Paid Commercial Licence). Source of dist/sw.js: the app's build fills in the manifest
   constant below with the app's id, every file of the build with its hash, and a version hash (packages/pwa/tools/service-worker.mjs). It
   keeps the whole app on the device so it opens and works with no connection. Same-origin only: a request to any other origin is never
   touched or stored. Cache first for the saved files. A new version installs in the background and waits; the page offers
   "Update ready, reload" and only then does it take over (nothing reloads under the person).
   Two rules keep an update safe and small: a file is saved only if its bytes are the ones the build listed (a sign-in page of a public
   Wi-Fi, or a deploy caught halfway, is refused), and a file that did not change is copied from the version already on the device. */
const MANIFEST = __MANIFEST__;
const PREFIX = MANIFEST.app + '-';
const CACHE = PREFIX + MANIFEST.version;
const SHELL = 'index.html';
const FILES = MANIFEST.files;
const TOTAL_BYTES = FILES.reduce((n, f) => n + f[1], 0);
const urlOf = (p) => new URL(p, self.registration.scope).href;
const MO = { ignoreVary: true }; // a Vary header (Accept-Encoding) must not make a saved file look missing
const known = new Set(FILES.map((f) => f[0]));

async function tell(msg) {
  try { for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })) c.postMessage({ alloyOffline: true, version: MANIFEST.version, total: FILES.length, ...msg }); } catch (_) { /* no page is listening */ }
}
const HASH = 'x-alloy-hash'; // on every saved response: the hash of its bytes, so the next version can tell what it may reuse
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
class Mismatch extends Error {}
async function grab([p, , want]) {
  const get = (u) => fetch(u, { cache: 'no-cache', credentials: 'same-origin' }); // revalidate: a stale HTTP-cache copy never gets saved
  let r = await get(urlOf(p === SHELL ? './' : p));
  if (!r.ok && p === SHELL) r = await get(urlOf(p));
  if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + p);
  const body = await r.arrayBuffer(), got = hex(await crypto.subtle.digest('SHA-256', body));
  // a host may add to a page on its way out (a preview toolbar), so pages are not held to their hash; everything they load is
  if (got !== want && !p.endsWith('.html')) throw new Mismatch('not the file of this version: ' + p);
  const headers = new Headers(r.headers); headers.set(HASH, got);
  for (const h of ['content-encoding', 'content-length']) headers.delete(h); // the body is already decoded
  return new Response(body, { status: 200, headers }); // a plain copy also drops a redirect, which could not answer a navigation
}
/** The same bytes in a version saved earlier on this device, or null. */
async function reuse([p, , want], older) {
  for (const c of older) { const hit = await c.match(urlOf(p), MO); if (hit && hit.headers.get(HASH) === want) return hit; }
  return null;
}
const isQuota = (e) => !!e && (e.name === 'QuotaExceededError' || /quota/i.test(String(e.message)));

/** Save every file that is not in the cache yet (concurrency 4), reporting progress. Rejects on the first failure. */
async function fill(cache) {
  const missing = [];
  for (const f of FILES) if (!(await cache.match(urlOf(f[0]), MO))) missing.push(f);
  let done = FILES.length - missing.length;
  await tell({ type: 'progress', done });
  const older = missing.length ? await Promise.all((await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.open(k))) : [];
  let i = 0, failed = null;
  const lane = async () => {
    while (!failed && i < missing.length) {
      const f = missing[i++];
      try { await cache.put(urlOf(f[0]), (await reuse(f, older)) || await grab(f)); done++; await tell({ type: 'progress', done }); } catch (e) { failed = failed || e; }
    }
  };
  await Promise.all([lane(), lane(), lane(), lane()]);
  if (failed) throw failed;
}
async function fillReporting(cache) {
  try { await fill(cache); await tell({ type: 'complete' }); }
  catch (e) { await tell({ type: 'error', code: isQuota(e) ? 'quota' : e instanceof Mismatch ? 'mismatch' : 'network', message: String((e && e.message) || e) }); throw e; }
}
async function status() {
  const cache = await caches.open(CACHE); let cached = 0, cachedBytes = 0;
  for (const f of FILES) if (await cache.match(urlOf(f[0]), MO)) { cached++; cachedBytes += f[1]; }
  return { version: MANIFEST.version, total: FILES.length, totalBytes: TOTAL_BYTES, cached, cachedBytes };
}

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then(fillReporting)); }); // no skipWaiting: the person decides when to switch
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
    await tell({ type: 'active' });
  })());
});
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'skip') self.skipWaiting();
  else if (d.type === 'status') e.waitUntil(status().then((s) => { if (e.ports && e.ports[0]) e.ports[0].postMessage(s); else if (e.source) e.source.postMessage({ alloyOffline: true, type: 'status', ...s }); }));
  else if (d.type === 'refill') e.waitUntil(caches.open(CACHE).then(fillReporting).catch(() => {}));
});

async function shell(req) {
  const cache = await caches.open(CACHE), hit = await cache.match(urlOf(SHELL), MO);
  if (hit) return hit;
  return fetch(req);
}
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || req.headers.has('range')) return;
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return; // cross-origin and out-of-scope: never ours
  let rel = url.href.slice(self.registration.scope.length).split('?')[0].split('#')[0];
  // a page of the build reached by its clean URL (the host drops ".html": /timing.html -> /timing) is that page, not the app's shell
  if (req.mode === 'navigate' && rel && !known.has(rel) && known.has(rel + '.html') && rel + '.html' !== SHELL) rel += '.html';
  if (req.mode === 'navigate' && (rel === '' || rel === SHELL || rel === 'index' || !known.has(rel))) { e.respondWith(shell(req)); return; }
  if (!known.has(rel)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(urlOf(rel), MO)).then((hit) => hit || fetch(req)));
});
