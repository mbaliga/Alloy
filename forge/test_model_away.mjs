// With an AI key set, a request the model cannot answer is not a dead end: no connection, no answer in time or a service that is down hands the same words to Forge's own rules, which design the
// same case they do without a key. It can be stopped, it has a time limit, and every other failure is said in plain words. No network: fetch is replaced. Built on the stand-in kernel.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { askModel, awayPlan, awayNote } from './src/model-ask.js';
import { localPlan } from './src/local-prompt.js';
import { starterProject } from './src/starter.js';
import { createToolRegistry } from './src/tools/registry.js';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { withTimeLimit, modelAway, explainModelError, callModel } from '../packages/core/src/models.js';
import { standInSession } from './tools/standin/kernel.mjs';

const real = globalThis.fetch; afterEach(() => { globalThis.fetch = real; });
const S = standInSession(), cfg = { provider: 'anthropic', key: 'sk-test', model: 'm', base: '' };
let calls = 0; const answer = (fn) => { calls = 0; globalThis.fetch = async (url, init) => { calls++; return fn(url, init); }; };
const json = (status, body) => ({ ok: status < 400, status, json: async () => body }), down = () => { throw new TypeError('Failed to fetch'); };
const turn = (P, prompt, more = {}) => askModel({ cfg, history: [], prompt, project: P, summary: {}, selection: null, tools: createToolRegistry({ client: {}, getProject: () => P }), ...more });

test('offline, with a key set, "design an enclosure" around a Pi Zero board: the rules design it, it builds and passes its checks, and the reply says why', async () => {
  for (const words of ['design an enclosure', 'Design an enclosure for my Pi Zero with the ports open']) {
    const P = starterProject(); answer(down); const a = await turn(P, words);
    assert.equal(calls, 1, 'asked once'); assert.equal(a.away, true); assert.match(a.why, /^Could not reach Anthropic\. Check your connection/); assert.match(awayNote(a.why), /read this with its own rules/);
    const lp = awayPlan(words, P), same = localPlan(words, P); assert.equal(lp.understood, true); assert.deepEqual(lp.ops, same.ops, 'what it does without a key'); assert.doesNotMatch(lp.say, /Read by rules|No AI model/);
    const Q = applyOps(P, lp.ops, { actor: 'user' }).project, b = await S.build(Q), c = S.check(b.id); assert.deepEqual(b.bodies.map((x) => x.name), ['Shell', 'Cap']); assert.equal(c.passed, true, JSON.stringify(c.checks.filter((x) => !x.pass))); S.dispose(b.id); }
});
test('what the rules cannot read is said as such, without telling someone who has a key to add one', () => {
  const r = awayPlan('write me a poem about hinges', starterProject()); assert.equal(r.understood, false); assert.match(r.say, /^Forge's own rules found nothing to do/); assert.doesNotMatch(r.say, /AI key|No AI model/); assert.match(localPlan('write me a poem about hinges', starterProject()).say, /^The simple rules found nothing to do with .*Add an AI key/);
});
test('a service that is down or too busy, and a local server that is not running, are away; a refused key is not', async () => {
  for (const [status, away, say] of [[529, true, /is having trouble\. Try again in a minute/], [503, true, /having trouble/], [429, true, /busy, or your plan's limit/], [401, false, /refused the key/], [404, false, /Anthropic has no model called "m"\. Choose another in Settings\./]]) {
    answer(() => json(status, { error: { message: status === 404 ? 'no such model' : 'x' } })); const a = await turn(starterProject(), 'design an enclosure'); assert.equal(a.away, away, String(status)); assert.match(a.why, say); }
  answer(down); const l = await turn(starterProject(), 'design an enclosure', { cfg: { provider: 'local', key: '', model: 'x', base: 'http://localhost:1/v1' } }); assert.equal(l.away, true); assert.match(l.why, /Could not reach the local server.*Base URL/);
});
test('a request can be stopped, and one that hangs ends by itself, with a provider that heeds the signal and one that does not', async () => {
  const heeds = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))), deaf = () => new Promise(() => {});
  for (const how of [heeds, deaf]) {
    answer(how); const ac = new AbortController(), t = turn(starterProject(), 'design an enclosure', { signal: ac.signal }); setTimeout(() => ac.abort(), 10); assert.deepEqual(await t, { stopped: true });
    answer(how); const late = await turn(starterProject(), 'design an enclosure', { limitMs: 30 }); assert.equal(late.away, true); assert.match(late.why, /No answer from Anthropic in \d+ seconds/); }
  const gone = new AbortController(); gone.abort(); answer(deaf); assert.deepEqual(await turn(starterProject(), 'x', { signal: gone.signal }), { stopped: true }); assert.equal(calls, 0, 'nothing is sent once it is stopped');
  assert.equal(await withTimeLimit(null, 50, async () => 7), 7); assert.equal(explainModelError({ ...cfg, model: 'claude-old' }, { status: 404, message: 'model: claude-old' }), 'Anthropic has no model called "claude-old". Choose another in Settings.'); assert.match(explainModelError({ provider: 'openai', model: 'x' }, { status: 404, message: 'The model `x` does not exist' }), /The service has no model called "x"/); assert.equal(explainModelError(cfg, { timedOut: true, seconds: 180 }), 'No answer from Anthropic in 3 minutes. Check the address and your connection.'); assert.equal(modelAway(Object.assign(new Error('x'), { name: 'AbortError' })), false);
});
test('an answer that ran out of room is said as that, and is not asked for again; steps that do not fit are said as that', async () => {
  answer(() => json(200, { stop_reason: 'max_tokens', content: [{ text: '{"ops":[{"op":"add_fea' }] })); const a = await turn(starterProject(), 'design an enclosure'); assert.equal(calls, 1); assert.equal(a.away, false); assert.match(a.why, /^Anthropic ran out of room/);
  const meta = {}; answer(() => json(200, { choices: [{ finish_reason: 'length', message: { content: 'half' } }] })); await callModel({ provider: 'openai', key: 'k', model: 'm', base: '' }, [{ role: 'user', content: 'q' }], undefined, 'S', meta); assert.equal(meta.cut, true);
  answer(() => json(200, { stop_reason: 'end_turn', content: [{ text: 'no idea' }] })); const b = await turn(starterProject(), 'x'); assert.match(b.why, /gave an answer that could not be read/);
  answer(() => json(200, { stop_reason: 'end_turn', content: [{ text: '{"ops":[{"op":"fly"}]}' }] })); const c = await turn(emptyProject(), 'x'); assert.equal(calls, 3); assert.match(c.why, /^Anthropic's changes did not fit this design: /);
});
test('the page: every request goes through askModel, Send stops a running one, and a model that is away leads to the rules', () => {
  const s = fs.readFileSync('src/main.js', 'utf8'), a = fs.readFileSync('src/ask.js', 'utf8'); assert.match(a, /const ans = await \(E\.askModel \|\| askModel\)\(\{\s*signal: ac\.signal/); assert.match(s, /if \(S\.asking\) \{ S\.asking\.abort\(\)/); assert.match(a, /if \(ans\.away\)[^\n]*rulesTurn\(prompt, \{ convNote, away: ans\.why, done \}\)/); assert.doesNotMatch(s + a, /\bassist\(/);
});
