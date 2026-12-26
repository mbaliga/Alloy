// The shared model connection (packages/core/src/models.js) on its own: the key rules, one request to the endpoint the user chose and
// nothing else, the app's own instructions, and ai.js keeping Forge's behaviour by re-exporting it. No network: fetch is replaced.
//   node --test packages/core/test/models.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/models.js';
import * as AI from '../src/ai.js';

/** Runs fn with a fetch that records every call and answers with `reply`. */
async function withFetch(reply, fn) {
  const calls = [], was = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => reply }; };
  try { return { out: await fn(), calls }; } finally { globalThis.fetch = was; }
}

test('key rules: which providers want a key, and when there is no usable model', () => {
  assert.equal(M.needsKey({ provider: 'anthropic' }), true);
  assert.equal(M.needsKey({ provider: 'local' }), false);
  assert.equal(M.noModel({ provider: 'anthropic', key: '' }), true);
  assert.equal(M.noModel({ provider: 'anthropic', key: 'k' }), false);
  assert.equal(M.noModel({ provider: 'rules' }), true);
  assert.equal(M.noModel({ provider: 'local' }), false);
  assert.deepEqual(Object.keys(M.PROVIDERS), ['claude', 'anthropic', 'alloy', 'openai', 'local', 'device', 'rules']);
});

test('extractJSON reads a bare object, a fenced one and one inside prose, and says so plainly otherwise', () => {
  assert.deepEqual(M.extractJSON('{"a":1}'), { a: 1 });
  assert.deepEqual(M.extractJSON('Here:\n```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(M.extractJSON('Sure. {"a":3} Done.'), { a: 3 });
  assert.throws(() => M.extractJSON('no json'), /did not return valid JSON/);
});

test('one request, only to the endpoint and with the key the user configured, carrying the app\'s own instructions', async () => {
  const { out, calls } = await withFetch({ content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 3, output_tokens: 1 } }, async () => {
    const meta = { maxTokens: 100 };
    const t = await M.callModel({ provider: 'anthropic', key: 'sk-test', model: 'm', base: 'https://example.test/' }, [{ role: 'user', content: 'q' }], undefined, 'PLAN RULES', meta);
    return { t, meta };
  });
  assert.equal(out.t, 'hi');
  assert.deepEqual(out.meta.usage, { inputTokens: 3, outputTokens: 1 });
  assert.equal(calls.length, 1, 'exactly one request');
  assert.equal(calls[0].url, 'https://example.test/v1/messages');
  assert.equal(calls[0].init.headers['x-api-key'], 'sk-test');
  assert.equal(calls[0].body.system, 'PLAN RULES');
  assert.equal(calls[0].body.max_tokens, 100);
  const o = await withFetch({ choices: [{ message: { content: 'ok' } }] }, () => M.callModel({ provider: 'local', key: '', model: 'llama', base: 'http://localhost:11434/v1' }, [{ role: 'user', content: 'q' }], undefined, 'BUILD RULES'));
  assert.equal(o.out, 'ok');
  assert.equal(o.calls[0].url, 'http://localhost:11434/v1/chat/completions');
  assert.equal(o.calls[0].init.headers.authorization, undefined, 'no key header when there is no key');
  assert.deepEqual(o.calls[0].body.messages[0], { role: 'system', content: 'BUILD RULES' });
});

test('no request is made without the app\'s instructions, without a key, or with no model', async () => {
  const { calls } = await withFetch({}, async () => {
    await assert.rejects(M.callModel({ provider: 'anthropic', key: 'k' }, [{ role: 'user', content: 'x' }]), /instructions/);
    await assert.rejects(M.callModel({ provider: 'anthropic', key: '' }, [{ role: 'user', content: 'x' }], undefined, 'S'), /Add your API key/);
    await assert.rejects(M.callModel({ provider: 'rules' }, [{ role: 'user', content: 'x' }], undefined, 'S'), /No model is selected/);
    await assert.rejects(M.callModel({ provider: 'claude' }, [{ role: 'user', content: 'x' }], undefined, 'S'), /only available on the hosted page/);
  });
  assert.equal(calls.length, 0);
});

test('ai.js re-exports the model connection unchanged and adds Forge\'s prompt only when none is given', async () => {
  for (const k of ['PROVIDERS', 'extractJSON', 'needsKey', 'noModel', 'hostedSample', 'testModel', 'explainModelError']) assert.equal(AI[k], M[k], `${k} is the same object in both`);
  assert.notEqual(AI.callModel, M.callModel);
  const { calls } = await withFetch({ content: [{ type: 'text', text: 'x' }] }, async () => {
    await AI.callModel({ provider: 'anthropic', key: 'k', model: 'm' }, [{ role: 'user', content: 'q' }]);
    await AI.callModel({ provider: 'anthropic', key: 'k', model: 'm' }, [{ role: 'user', content: 'q' }], undefined, 'OWN');
  });
  assert.equal(calls[0].body.system, AI.systemPrompt(), 'Forge\'s design-copilot prompt by default');
  assert.match(calls[0].body.system, /Alloy Forge/);
  assert.equal(calls[1].body.system, 'OWN');
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
});

test('OpenAI: the filled-in name is one that stays, a saved retired name moves on, and nobody else\'s setting is touched', () => {
  const next = M.PROVIDERS.openai.model;
  assert.equal(next, 'gpt-6-luna');
  assert.equal(M.acceptsImages({ provider: 'openai', model: next }), true, 'it still gets the pictures');
  assert.deepEqual(M.currentModel({ provider: 'openai', key: 'k', model: 'gpt-4.1', base: '' }), { provider: 'openai', key: 'k', model: next, base: '' });
  assert.equal(M.currentModel({ provider: 'openai', model: 'gpt-4.1', base: 'https://api.openai.com/v1/' }).model, next);
  for (const c of [{ provider: 'openai', model: 'gpt-4.1', base: 'https://my-gateway.test/v1' }, { provider: 'openai', model: 'gpt-5', base: '' }, { provider: 'local', model: 'gpt-4.1' }, { provider: 'rules' }]) assert.equal(M.currentModel(c), c);
});

test('OpenAI: a bounded call leaves room to think, other servers get the plain limit, and an answer spent on thinking says so', async () => {
  const ask = (cfg, reply) => withFetch(reply, () => M.callModel(cfg, [{ role: 'user', content: 'q' }], undefined, 'S', { maxTokens: 1200 }));
  const ok = { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] };
  const a = (await ask({ provider: 'openai', key: 'k', model: 'gpt-6-luna' }, ok)).calls[0].body;
  assert.equal(a.max_tokens, undefined); assert.equal(a.max_completion_tokens, 25000);
  const b = (await ask({ provider: 'openai', key: 'k', model: 'x', base: 'https://my-gateway.test/v1' }, ok)).calls[0].body;
  assert.equal(b.max_tokens, 1200); assert.equal(b.max_completion_tokens, undefined);
  await assert.rejects(ask({ provider: 'openai', key: 'k', model: 'gpt-6-luna' }, { choices: [{ message: { content: '' }, finish_reason: 'length' }] }), /wrote nothing/);
});
