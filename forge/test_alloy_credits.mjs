// Alloy credits: the server function and the browser provider (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { parseCodes, matchCode } from './api/claude.js';
import { callModel } from '../packages/core/src/ai.js';

const ENV = { ANTHROPIC_API_KEY: 'sk-test', ALLOY_ACCESS_CODES: 'client:abcd-1234-efgh, me:zzzz-9999-yyyy' };
function run(body, headers = {}, env = ENV, upstream = { status: 200, json: { content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 3, output_tokens: 1 } } }) {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init: { ...init, body: JSON.parse(init.body) } }); return { ok: upstream.status < 300, status: upstream.status, json: async () => upstream.json }; };
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = JSON.parse(b); } };
  const req = { method: 'POST', headers: { host: 'forge.asystemofcells.com', origin: 'https://forge.asystemofcells.com', 'x-alloy-access': 'abcd-1234-efgh', ...headers }, body };
  return handler(req, res, env, fetchImpl).then(() => ({ res, calls }));
}
const msg = [{ role: 'user', content: 'hi' }];

test('codes parse with names; short codes are ignored', () => {
  assert.deepEqual(parseCodes('a:12345678, 87654321, b:short'), [{ name: 'a', code: '12345678' }, { name: 'code2', code: '87654321' }]);
  assert.equal(matchCode('zzzz-9999-yyyy', parseCodes(ENV.ALLOY_ACCESS_CODES)).name, 'me');
  assert.equal(matchCode('nope', parseCodes(ENV.ALLOY_ACCESS_CODES)), null);
});
test('a valid code is forwarded with the server key; the code itself is never forwarded', async () => {
  const { res, calls } = await run({ model: 'claude-sonnet-5-5', system: 's', messages: msg, max_tokens: 99999 });
  assert.equal(res.statusCode, 200); assert.equal(res.body.content[0].text, 'ok');
  assert.equal(calls[0].init.headers['x-api-key'], 'sk-test');
  assert.equal(calls[0].init.body.max_tokens, 4096, 'max_tokens capped');
  assert.ok(!JSON.stringify(calls[0]).includes('abcd-1234-efgh'));
  assert.equal(res.headers['cache-control'], 'no-store');
});
test('refuses: wrong code, other origins, unlisted models, bad bodies, GET, missing key', async () => {
  assert.equal((await run({ messages: msg }, { 'x-alloy-access': 'wrong-code-0000' })).res.statusCode, 401);
  assert.equal((await run({ messages: msg }, { origin: 'https://evil.example' })).res.statusCode, 403);
  assert.equal((await run({ messages: msg }, { origin: undefined })).res.statusCode, 403);
  assert.equal((await run({ model: 'claude-3-opus', messages: msg })).res.statusCode, 400);
  assert.equal((await run({ messages: [] })).res.statusCode, 400);
  assert.equal((await run({ messages: msg }, {}, { ...ENV, ANTHROPIC_API_KEY: '' })).res.statusCode, 503);
  const r = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = JSON.parse(b); } };
  await handler({ method: 'GET', headers: {} }, r, ENV); assert.equal(r.statusCode, 405);
});
test('an upstream key rejection is reported as a server misconfiguration, not passed through', async () => {
  const { res } = await run({ messages: msg }, {}, ENV, { status: 401, json: { error: { message: 'invalid x-api-key' } } });
  assert.equal(res.statusCode, 502); assert.match(res.body.error.message, /misconfigured/);
});
test('per-code rate limit', async () => {
  const env = { ...ENV, ALLOY_ACCESS_CODES: 'rl:rate-limit-code' }; let last;
  for (let i = 0; i < 21; i++) last = await run({ messages: msg }, { 'x-alloy-access': 'rate-limit-code' }, env);
  assert.equal(last.res.statusCode, 429);
});
test('browser provider sends only the access code, to /api/claude', async () => {
  const seen = []; const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen.push({ url, init }); return { ok: true, json: async () => ({ content: [{ text: '{"ok":1}' }], usage: { input_tokens: 5, output_tokens: 2 } }) }; };
  try {
    const meta = {};
    const t = await callModel({ provider: 'alloy', base: '', model: 'claude-sonnet-5-5', key: 'abcd-1234-efgh' }, msg, undefined, 'sys', meta);
    assert.equal(t, '{"ok":1}'); assert.equal(seen[0].url, '/api/claude');
    assert.equal(seen[0].init.headers['x-alloy-access'], 'abcd-1234-efgh'); assert.ok(!('x-api-key' in seen[0].init.headers));
    assert.deepEqual(meta.usage, { inputTokens: 5, outputTokens: 2 });
    await assert.rejects(callModel({ provider: 'alloy', key: '' }, msg), /access code/);
  } finally { globalThis.fetch = orig; }
});
