// Cloudflare Worker twin of api/claude.js (cloudflare/worker.js): same behaviour on Fetch-API Request/Response (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker, { handleClaude } from './cloudflare/worker.js';

const ENV = { ANTHROPIC_API_KEY: 'sk-test', ALLOY_ACCESS_CODES: 'client:abcd-1234-efgh, me:zzzz-9999-yyyy' };
const msg = [{ role: 'user', content: 'hi' }];
function run(body, { headers = {}, env = ENV, method = 'POST', raw, upstream = { status: 200, json: { content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 3, output_tokens: 1 } } } } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init: { ...init, body: JSON.parse(init.body) } }); return { ok: upstream.status < 300, status: upstream.status, json: async () => upstream.json }; };
  const req = new Request('https://forge.asystemofcells.com/api/claude', { method, headers: { origin: 'https://forge.asystemofcells.com', 'x-alloy-access': 'abcd-1234-efgh', 'content-type': 'application/json', ...headers }, body: method === 'POST' ? (raw ?? JSON.stringify(body)) : undefined });
  return handleClaude(req, env, fetchImpl).then(async (res) => ({ res, json: await res.json(), calls }));
}

test('a valid code is forwarded with the server key; the code itself is never forwarded; max_tokens capped', async () => {
  const { res, json, calls } = await run({ model: 'claude-sonnet-5-5', system: 's', messages: msg, max_tokens: 99999 });
  assert.equal(res.status, 200); assert.equal(json.content[0].text, 'ok');
  assert.equal(calls[0].init.headers['x-api-key'], 'sk-test');
  assert.equal(calls[0].init.body.max_tokens, 4096);
  assert.ok(!JSON.stringify(calls[0]).includes('abcd-1234-efgh'));
  assert.equal(res.headers.get('cache-control'), 'no-store');
});
test('refuses: wrong code, other origin, unlisted model, bad bodies, GET, missing key', async () => {
  assert.equal((await run({ messages: msg }, { headers: { 'x-alloy-access': 'nope-nope-nope' } })).res.status, 401);
  assert.equal((await run({ messages: msg }, { headers: { origin: 'https://evil.example' } })).res.status, 403);
  assert.equal((await run({ messages: msg }, { headers: { origin: '' } })).res.status, 403);
  assert.equal((await run({ model: 'gpt-x', messages: msg })).res.status, 400);
  assert.equal((await run({ messages: [] })).res.status, 400);
  assert.equal((await run({ messages: Array(41).fill(msg[0]) })).res.status, 400);
  assert.equal((await run(null, { raw: '{not json' })).res.status, 400);
  const get = await run(null, { method: 'GET' }); assert.equal(get.res.status, 405); assert.equal(get.res.headers.get('allow'), 'POST');
  assert.equal((await run({ messages: msg }, { env: { ALLOY_ACCESS_CODES: ENV.ALLOY_ACCESS_CODES } })).res.status, 503);
});
test('size: text over 256 KB is refused, a request with images may reach 4 MB, nothing over 4 MB', async () => {
  const big = 'x'.repeat(300 * 1024);
  assert.equal((await run({ messages: [{ role: 'user', content: big }] })).res.status, 413);
  const img = (n) => [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(n) } }, { type: 'text', text: 'look' }] }];
  assert.equal((await run({ messages: img(300 * 1024) })).res.status, 200);
  assert.equal((await run({ messages: img(5 * 1024 * 1024) })).res.status, 413);
});
test('upstream errors map like the Vercel function; a 401 from Anthropic is reported as a 502 misconfiguration', async () => {
  const a = await run({ messages: msg }, { upstream: { status: 401, json: { error: { message: 'bad key' } } } });
  assert.equal(a.res.status, 502); assert.match(a.json.error.message, /misconfigured/);
  const b = await run({ messages: msg }, { upstream: { status: 429, json: { error: { message: 'slow down' } } } });
  assert.equal(b.res.status, 429); assert.equal(b.json.error.message, 'slow down');
});
test('routing: only /api/claude runs the handler; everything else goes to the static assets binding', async () => {
  const seen = [];
  const env = { ...ENV, ASSETS: { fetch: async (r) => { seen.push(new URL(r.url).pathname); return new Response('asset'); } } };
  assert.equal(await (await worker.fetch(new Request('https://forge.asystemofcells.com/index.html'), env)).text(), 'asset');
  assert.deepEqual(seen, ['/index.html']);
  assert.equal((await worker.fetch(new Request('https://forge.asystemofcells.com/api/claude'), env)).status, 405);
});
test('Cloudflare config: assets served from dist, Worker only for /api/*, _headers shipped by the build after the offline manifest', () => {
  const cfg = fs.readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(cfg, /"directory": "\.\/dist"/); assert.match(cfg, /"run_worker_first": \["\/api\/\*"\]/); assert.match(cfg, /nodejs_compat/);
  const build = fs.readFileSync(new URL('./build.mjs', import.meta.url), 'utf8');
  assert.ok(build.indexOf("writeServiceWorker('dist'") < build.indexOf("copyFileSync('cloudflare/_headers'"), '_headers must be copied after the service worker manifest');
  for (const h of ['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options', 'Permissions-Policy']) assert.ok(fs.readFileSync(new URL('./cloudflare/_headers', import.meta.url), 'utf8').includes(h));
});
