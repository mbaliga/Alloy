// Alloy credits: the server function and the browser provider (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler, { parseCodes, matchCode } from './api/claude.js';
import { callModel } from './src/ai.js';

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

// ── access-code check (Settings says "code accepted") and the AI-availability state (the "No AI" chip)
import { checkAccess, aiState, WORKS_WITHOUT_AI, NEEDS_AI } from './src/ai-status.js';
test('check mode confirms a code by name without calling the model', async () => {
  const { res, calls } = await run({ check: true });
  assert.equal(res.statusCode, 200); assert.deepEqual([res.body.ok, res.body.name], [true, 'client']);
  assert.ok(res.body.models.includes('claude-sonnet-5-5')); assert.equal(calls.length, 0, 'no upstream call');
  assert.equal((await run({ check: true }, { 'x-alloy-access': 'wrong-code-0000' })).res.statusCode, 401);
  assert.equal((await run({ check: true }, { origin: 'https://evil.example' })).res.statusCode, 403);
  assert.equal((await run({ check: true }, {}, { ...ENV, ANTHROPIC_API_KEY: '' })).res.statusCode, 503);
});
test('checkAccess reads every server answer into a state and a plain message', async () => {
  const via = (status, json) => async () => ({ ok: status < 300, status, json: async () => json });
  assert.equal((await checkAccess('')).state, 'empty');
  assert.equal((await checkAccess('abc1234')).state, 'short');
  const ok = await checkAccess('sample-code-7f3k', { fetchImpl: via(200, { ok: true, name: 'sample', models: ['m'] }) });
  assert.equal(ok.state, 'ok'); assert.match(ok.message, /accepted \(sample\)/);
  assert.equal((await checkAccess('sample-code-7f3k', { fetchImpl: via(401, {}) })).state, 'bad');
  assert.equal((await checkAccess('sample-code-7f3k', { fetchImpl: via(503, {}) })).state, 'off');
  assert.equal((await checkAccess('sample-code-7f3k', { fetchImpl: via(429, {}) })).state, 'busy');
  assert.equal((await checkAccess('sample-code-7f3k', { fetchImpl: async () => { throw new TypeError('network'); } })).state, 'offline');
  // the request is the free check, with the code in the header only
  let seen; await checkAccess('sample-code-7f3k', { fetchImpl: async (u, i) => { seen = { u, i }; return { ok: true, status: 200, json: async () => ({ ok: true }) }; } });
  assert.equal(seen.u, '/api/claude'); assert.deepEqual(JSON.parse(seen.i.body), { check: true }); assert.equal(seen.i.headers['x-alloy-access'], 'sample-code-7f3k');
});
test('aiState says when AI is off and why', () => {
  assert.equal(aiState({ provider: 'rules' }).on, false);
  assert.match(aiState({ provider: 'anthropic', key: '' }).reason, /No API key/);
  assert.match(aiState({ provider: 'alloy', key: '' }).reason, /No access code/);
  assert.equal(aiState({ provider: 'alloy', key: 'x'.repeat(10) }, { state: 'bad', message: 'Code not recognised.' }).on, false);
  assert.equal(aiState({ provider: 'alloy', key: 'x'.repeat(10) }, { state: 'off', message: 'not switched on' }).on, false);
  assert.equal(aiState({ provider: 'alloy', key: 'x'.repeat(10) }, { state: 'offline' }).on, true, 'an unreachable check does not switch AI off');
  assert.equal(aiState({ provider: 'alloy', key: 'x'.repeat(10) }, { state: 'ok', name: 'sample' }).via, 'Alloy credits (sample)');
  assert.equal(aiState({ provider: 'anthropic', key: 'k' }).on, true);
  assert.equal(aiState({ provider: 'claude' }, null, { hosted: false }).on, false);
  assert.equal(aiState({ provider: 'local', key: '' }).on, true);
  assert.ok(WORKS_WITHOUT_AI.length >= 4 && NEEDS_AI.length >= 2);
});
