// Pictures in model calls (headless, node --test): message parts, per-provider formats with a text fallback, the Alloy credits proxy's
// 4 MB cap for requests that carry images (256 KB stays for text), and the design loop sending the build's pictures to designer and critic.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import handler from './api/claude.js';
import { callModel } from '../packages/core/src/ai.js';
import { acceptsImages, withImages, toProvider } from '../packages/core/src/model-images.js';
import { wizardProject } from '../packages/core/src/model.js';
import { runDesignLoop } from './src/design-loop.js';

const JPG = 'data:image/jpeg;base64,' + Buffer.from('not really a jpeg').toString('base64');
const imgs = [{ label: 'Iso', src: JPG }, { label: 'Top', src: JPG }];

test('parts: withImages labels each picture; text-only providers get the text; each provider gets its own format', () => {
  const c = withImages('hello', imgs);
  assert.equal(c.filter((p) => p.type === 'image').length, 2); assert.deepEqual(c.filter((p) => p.type === 'text').map((p) => p.text), ['hello', 'IMAGE: Iso', 'IMAGE: Top']);
  assert.equal(withImages('hello', []), 'hello'); assert.equal(withImages('hello', [{ label: 'x', src: 'http://evil/x.png' }]), 'hello', 'only data URLs are ever sent');
  const m = [{ role: 'user', content: c }];
  assert.equal(toProvider(m, 'text')[0].content, 'hello\n\nIMAGE: Iso\n\nIMAGE: Top');
  assert.equal(toProvider(m, 'anthropic')[0].content[2].source.media_type, 'image/jpeg');
  assert.match(toProvider(m, 'openai')[0].content[2].image_url.url, /^data:image\/jpeg;base64,/);
  assert.equal(acceptsImages({ provider: 'anthropic' }), true); assert.equal(acceptsImages({ provider: 'alloy' }), true);
  assert.equal(acceptsImages({ provider: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-6-luna' }), true);
  assert.equal(acceptsImages({ provider: 'openai', base: 'http://localhost:1234/v1', model: 'qwen' }), false);
  assert.equal(acceptsImages({ provider: 'openai', base: 'http://localhost:1234/v1', model: 'qwen-vl', vision: true }), true);
  for (const p of ['local', 'device', 'claude', 'rules']) assert.equal(acceptsImages({ provider: p }), false);
});

test('callModel: anthropic and alloy send image blocks; openai-compatible only when it says so; local gets text', async () => {
  const orig = globalThis.fetch, seen = [];
  globalThis.fetch = async (url, init) => { seen.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ content: [{ text: 'ok' }], choices: [{ message: { content: 'ok' } }] }) }; };
  const msgs = [{ role: 'user', content: withImages('look', imgs) }];
  try {
    await callModel({ provider: 'anthropic', key: 'k', model: 'm' }, msgs, undefined, 'sys');
    assert.equal(seen[0].messages[0].content.filter((p) => p.type === 'image').length, 2);
    await callModel({ provider: 'alloy', key: 'k', model: 'm' }, msgs, undefined, 'sys');
    assert.equal(seen[1].messages[0].content.filter((p) => p.type === 'image').length, 2);
    await callModel({ provider: 'openai', base: 'https://api.openai.com/v1', key: 'k', model: 'gpt-6-luna' }, msgs, undefined, 'sys');
    assert.equal(seen[2].messages[1].content.filter((p) => p.type === 'image_url').length, 2);
    await callModel({ provider: 'openai', base: 'http://localhost:11434/v1', key: 'k', model: 'llama' }, msgs, undefined, 'sys');
    assert.equal(typeof seen[3].messages[1].content, 'string'); assert.match(seen[3].messages[1].content, /^look/); assert.ok(!JSON.stringify(seen[3]).includes('base64'));
    await callModel({ provider: 'local', base: 'http://localhost:11434/v1', model: 'llama' }, msgs, undefined, 'sys');
    assert.ok(!JSON.stringify(seen[4]).includes('base64'));
  } finally { globalThis.fetch = orig; }
});

const ENV = { ANTHROPIC_API_KEY: 'sk-test', ALLOY_ACCESS_CODES: 'client:abcd-1234-efgh' };
function run(body, size) {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'ok' }], usage: {} }) }; };
  const res = { statusCode: 0, headers: {}, setHeader() {}, end(b) { this.body = JSON.parse(b); } };
  const raw = Buffer.from(JSON.stringify(body));
  const req = { method: 'POST', headers: { host: 'forge.asystemofcells.com', origin: 'https://forge.asystemofcells.com', 'x-alloy-access': 'abcd-1234-efgh' }, [Symbol.asyncIterator]: async function* () { for (let i = 0; i < raw.length; i += 65536) yield raw.subarray(i, i + 65536); } };
  return handler(req, res, ENV, fetchImpl).then(() => ({ res, calls }));
}
const imgMsg = (kb) => [{ role: 'user', content: [{ type: 'text', text: 'x' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'A'.repeat(kb * 1024) } }] }];

test('proxy: 256 KB for text, 4 MB only when the request carries images; message and model checks stay', async () => {
  let r = await run({ model: 'claude-sonnet-5-5', messages: [{ role: 'user', content: 'a'.repeat(300 * 1024) }] });
  assert.equal(r.res.statusCode, 413, 'a big text request is still refused');
  r = await run({ model: 'claude-sonnet-5-5', messages: imgMsg(1500) });
  assert.equal(r.res.statusCode, 200, JSON.stringify(r.res.body)); assert.equal(r.calls[0].messages[0].content[1].type, 'image', 'the image block reaches the provider');
  r = await run({ model: 'claude-sonnet-5-5', messages: imgMsg(4200) });
  assert.equal(r.res.statusCode, 413, 'over 4 MB is refused even with images');
  r = await run({ model: 'gpt-evil', messages: imgMsg(10) }); assert.equal(r.res.statusCode, 400); assert.match(r.res.body.error.message, /Model not offered/);
  r = await run({ model: 'claude-sonnet-5-5', messages: [] }); assert.equal(r.res.statusCode, 400);
  r = await run({ model: 'claude-sonnet-5-5', messages: Array.from({ length: 41 }, () => imgMsg(1)[0]) }); assert.equal(r.res.statusCode, 400, 'too many messages');
});

let wasm; before(async () => { wasm = await Module(); wasm.setup(); });
test('loop: after a build the pictures go to the designer (next round) and the critic; a provider without images gets the text', async () => {
  const seen = [];
  const model = async (cfg, messages, signal, system) => { seen.push({ crit: /Score the design/.test(system), content: messages[0].content }); return /Score the design/.test(system) ? '{"score":9,"notes":["ok"]}' : JSON.stringify({ explanation: 'x', ops: [{ op: 'set_param', name: 'wall', expr: '0.4' }] }); };
  let renders = 0;
  const r = await runDesignLoop({ project: wizardProject(), wasm, goal: 'g', cfg: {}, styleBrief: 'calm and compact', maxRounds: 2, callModel: model, renderImages: async (b) => { renders++; assert.ok(b.bodies.length); return imgs; }, approve: () => ({ decision: 'approved' }) }).promise;
  assert.ok(renders >= 1);
  const crit = seen.filter((s) => s.crit), des = seen.filter((s) => !s.crit);
  assert.ok(des.length >= 2 && typeof des[0].content === 'string', 'round 1 has no picture yet');
  assert.ok(Array.isArray(des[1].content) && des[1].content.some((p) => p.type === 'image'), 'round 2 sees round 1');
  assert.match(JSON.stringify(des[1].content), /proportion, style and fit/);
  // the critic is skipped when hard checks fail (0.4 wall); a passing design gets the pictures
  const ok = await runDesignLoop({ project: wizardProject(), wasm, goal: 'g', cfg: {}, styleBrief: 'calm', maxRounds: 1, callModel: async (c, m, s, system) => { seen.push({ crit: /Score the design/.test(system), content: m[0].content }); return /Score the design/.test(system) ? '{"score":9,"notes":[]}' : '{"explanation":"x","ops":[]}'; }, renderImages: async () => imgs, approve: () => ({ decision: 'approved' }) }).promise;
  const c2 = seen.filter((s) => s.crit).pop(); assert.ok(c2 && Array.isArray(c2.content) && c2.content.some((p) => p.type === 'image'), 'the critic gets the pictures');
  // a failing renderer never blocks the loop
  const fail = await runDesignLoop({ project: wizardProject(), wasm, goal: 'g', cfg: {}, maxRounds: 1, callModel: async () => '{"explanation":"x","ops":[]}', renderImages: async () => { throw new Error('no gl'); }, approve: () => ({ decision: 'approved' }) }).promise;
  assert.ok(fail.state.startsWith('SUCCEEDED') || fail.rounds.length >= 1, fail.state);
});
