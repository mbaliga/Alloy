// The model connection every Alloy app shares: the providers, the key rules and one call to the endpoint the user chose. It knows nothing
// of what an app asks for: each app passes its own instructions (`system`). Forge's prompts stay in ai.js, which re-exports these names.
// Bring your own key: the key stays in the browser and goes only to the provider endpoint the user picked. No telemetry, no other call.
// Its import closure is this file, model-images.js, device-model.js and native.js (packages/core/test/boundary.test.mjs keeps it so).
import { acceptsImages, toProvider } from './model-images.js';
import { deviceModel } from './device-model.js';

export { acceptsImages, toProvider, textOf, hasImages, withImages } from './model-images.js';

export const PROVIDERS = {
  claude: { label: 'Claude (built in)', base: '', model: '' },
  anthropic: { label: 'Anthropic', base: 'https://api.anthropic.com', model: 'claude-sonnet-5-5' },
  alloy: { label: 'Alloy credits (access code)', base: '/api/claude', model: 'claude-sonnet-5-5' },
  openai: { label: 'OpenAI-compatible', base: 'https://api.openai.com/v1', model: 'gpt-6-luna' },
  local: { label: 'Local server (Ollama, LM Studio, llama.cpp)', base: 'http://localhost:11434/v1', model: '' },
  device: { label: 'This device (built into iOS or Android)', base: '', model: '' },
  rules: { label: 'No model (words read by rules)', base: '', model: '' },
};

/** OpenAI's own endpoint, not another server that speaks the same format. */
export const isOpenAI = (cfg) => { try { return new URL(cfg.base || PROVIDERS.openai.base).hostname === 'api.openai.com'; } catch (_) { return false; } };
/** Names earlier versions filled in themselves that OpenAI switches off (gpt-4.1: 14 Jan 2027, developers.openai.com/api/docs/deprecations). */
const RETIRED = { 'gpt-4.1': 'gpt-6-luna' };
/** Settings as saved, with a retired name moved to its successor. Another server may well offer a model of the same name, so those are left alone. */
export const currentModel = (cfg) => (cfg && cfg.provider === 'openai' && Object.hasOwn(RETIRED, cfg.model || '') && isOpenAI(cfg) ? { ...cfg, model: RETIRED[cfg.model] } : cfg);
/** OpenAI counts a reasoning model's thinking against the answer's limit and advises at least this much room, or the answer comes back empty. */
const OPENAI_ROOM = 25000;

/** The first JSON object in a model's answer: the whole text, a ```json fence, or the span from the first { to the last }. */
export function extractJSON(text) {
  const t = text.trim();
  try { return JSON.parse(t); } catch (_) {}
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return JSON.parse(fence[1]); } catch (_) {} }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) {} }
  throw new Error('The model did not return valid JSON.');
}

/** True when the provider is one that wants an API key or access code (not the hosted one, a local server, the device model or no model). */
export const needsKey = (cfg) => !['claude', 'local', 'device', 'rules'].includes(cfg.provider);
/** No usable model right now: the "no model" provider, or a keyed provider without its key. The app then falls back to its rules. */
export const noModel = (cfg) => cfg.provider === 'rules' || (needsKey(cfg) && !cfg.key);
/** The host's sample model where the page is hosted with one (window.claude); null elsewhere. */
export async function hostedSample() { try { return window.claude ? await window.claude.use('sample') : null; } catch (_) { return null; } }

/** A refusal from the provider, with its status kept: `modelAway` tells a service that is down or busy from a key it will not take. */
const refused = (r, j, name) => Object.assign(new Error(j?.error?.message || (typeof j?.error === 'string' && j.error) || `${name} error ${r.status}`), { status: r.status });
/** Runs `fn(signal)` with its own time limit: after `ms` the request is dropped and the error says `timedOut` and how long it waited. `signal` (the person's Stop) ends it too, as an AbortError. */
export async function withTimeLimit(signal, ms, fn) {
  if (!(ms > 0)) return fn(signal);
  const ac = new AbortController(), stop = () => ac.abort(); let late = false, timer = 0;
  if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', stop, { once: true }); }
  const ended = new Promise((_, rej) => { // a provider that takes no signal (the hosted one, the device's own model) is let go as well
    const on = () => rej(late ? Object.assign(new Error('The model did not answer in time.'), { timedOut: true, seconds: Math.round(ms / 1000) }) : Object.assign(new Error('Stopped.'), { name: 'AbortError' }));
    if (ac.signal.aborted) on(); else ac.signal.addEventListener('abort', on, { once: true });
  });
  timer = setTimeout(() => { late = true; ac.abort(); }, ms);
  try { return await Promise.race([ended, Promise.resolve().then(() => (ac.signal.aborted ? ended : fn(ac.signal)))]); } finally { clearTimeout(timer); if (signal) signal.removeEventListener('abort', stop); }
}
const NO_LINE = /Failed to fetch|NetworkError|Load failed|fetch failed|network connection was lost|Internet connection appears to be offline/i;
/** The model gave no answer at all: no connection, no answer in time, or a service that is down or too busy. Not a key that was refused, and not a person's Stop. */
export const modelAway = (e) => !!e && e.name !== 'AbortError' && (!!e.timedOut || [408, 425, 429].includes(e.status) || e.status >= 500 || NO_LINE.test(String(e.message || e)));

/**
 * One request to the provider in `cfg` ({ provider, key, model, base }). `system` is the app's own instructions (required).
 * `meta` (optional) receives `usage: { inputTokens, outputTokens }` when the provider reports it; `meta.maxTokens` bounds the answer (default 4096). `meta.cut` is set when the answer stopped at that bound.
 * Message content is a string or a list of parts (see model-images.js); images reach only providers that take them, the rest get the text.
 */
export async function callModel(cfg, messages, signal, system, meta = null) {
  if (typeof system !== 'string') throw new TypeError('callModel needs the app\'s instructions (system) as text.');
  const maxTokens = meta && Number.isFinite(meta.maxTokens) && meta.maxTokens > 0 ? Math.round(meta.maxTokens) : 4096;
  const okImg = acceptsImages(cfg);
  const textMsgs = toProvider(messages, 'text');
  if (!okImg) messages = textMsgs;
  if (cfg.provider === 'claude') {
    const sample = await hostedSample();
    if (!sample) throw new Error('Built-in Claude is only available on the hosted page. Pick a provider and add a key in Settings.');
    const turns = messages.map((m, i) => (i === 0 ? { role: 'user', content: system + '\n\n---\n\n' + m.content } : m));
    try { return (await sample(turns, { cache: false, signal })).text; }
    catch (e) { throw new Error(e && e.code === 'not_granted' ? 'Claude access was declined for this page.' : (e && e.message) || 'Claude request failed'); }
  }
  if (cfg.provider === 'rules') throw new Error('No model is selected: the prompt is read by rules. Pick a provider in Settings for free-form requests.');
  if (cfg.provider === 'device') {
    const dev = deviceModel();
    if (!dev) throw new Error('This device has no built-in model. Pick a local server or a provider in Settings.');
    return dev.generate({ system, messages, signal, model: cfg.model || '' });
  }
  if (needsKey(cfg) && !cfg.key) throw new Error(cfg.provider === 'alloy' ? 'Add your Alloy access code in Settings first.' : 'Add your API key in Settings first.');
  if (cfg.provider === 'alloy') {
    // Invite-only credits: the key stays on the server; this browser sends only the access code.
    const r = await fetch(cfg.base || PROVIDERS.alloy.base, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-alloy-access': cfg.key },
      body: JSON.stringify({ model: cfg.model || PROVIDERS.alloy.model, max_tokens: maxTokens, system, messages: toProvider(messages, 'anthropic') }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw refused(r, j, 'Alloy credits');
    if (meta && j.usage) meta.usage = { inputTokens: j.usage.input_tokens ?? 0, outputTokens: j.usage.output_tokens ?? 0 };
    if (meta) meta.cut = j.stop_reason === 'max_tokens';
    return (j.content || []).map((c) => c.text || '').join('');
  }
  if (cfg.provider === 'anthropic') {
    const r = await fetch((cfg.base || PROVIDERS.anthropic.base).replace(/\/$/, '') + '/v1/messages', {
      method: 'POST', signal,
      headers: {
        'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens, system, messages: toProvider(messages, 'anthropic') }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw refused(r, j, 'Anthropic API');
    if (meta && j.usage) meta.usage = { inputTokens: j.usage.input_tokens ?? 0, outputTokens: j.usage.output_tokens ?? 0 };
    if (meta) meta.cut = j.stop_reason === 'max_tokens';
    return (j.content || []).map((c) => c.text || '').join('');
  }
  const r = await fetch((cfg.base || PROVIDERS.openai.base).replace(/\/$/, '') + '/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...(cfg.key && needsKey(cfg) ? { authorization: 'Bearer ' + cfg.key } : {}) },
    body: JSON.stringify({ model: cfg.model, ...(!(meta && meta.maxTokens) ? {} : isOpenAI(cfg) ? { max_completion_tokens: Math.max(maxTokens, OPENAI_ROOM) } : { max_tokens: maxTokens }), messages: [{ role: 'system', content: system }, ...toProvider(messages, 'openai')] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw refused(r, j, 'API');
  if (meta && j.usage) meta.usage = { inputTokens: j.usage.prompt_tokens ?? 0, outputTokens: j.usage.completion_tokens ?? 0 };
  const c = j.choices?.[0], text = c?.message?.content || ''; if (meta) meta.cut = c?.finish_reason === 'length';
  if (!text && c?.finish_reason === 'length') throw new Error('The model used up its whole answer thinking and wrote nothing. Ask for less at once, or pick another model in Settings.');
  return text;
}

/**
 * "Test key": ONE minimal request to the endpoint the person configured, made only when they press the button. Resolves when the endpoint
 * accepts the key; throws the provider's own error otherwise. Nothing is sent anywhere else.
 */
export async function testModel(cfg, signal) {
  if (cfg.provider === 'rules' || cfg.provider === 'device') throw new Error('This choice needs no key.');
  const c = { ...cfg, model: cfg.model || (PROVIDERS[cfg.provider] || {}).model || '' };
  await callModel(c, [{ role: 'user', content: 'Reply with the single word: ok' }], signal, 'Reply with the single word: ok');
  return true;
}
/** Plain words for a failed call: the key was refused, the endpoint cannot be reached or is busy, the answer was no use, or the provider's own message. `seconds`: how long it was waited for. */
export function explainModelError(cfg, e, timedOut = false, seconds = (e && e.seconds) || 20) {
  const m = String((e && e.message) || e || '');
  const who = ({ anthropic: 'Anthropic', alloy: 'Alloy credits', openai: 'the service', local: 'the local server', claude: 'Claude', device: "this device's model" })[cfg.provider] || 'the provider', Who = who[0].toUpperCase() + who.slice(1);
  if (timedOut || (e && (e.timedOut || e.name === 'AbortError'))) return `No answer from ${who} in ${seconds >= 120 ? `${Math.round(seconds / 60)} minutes` : `${seconds} seconds`}. Check the address and your connection.`;
  if (NO_LINE.test(m)) return `Could not reach ${who}. Check your connection${cfg.base ? ' and the Base URL' : ''}.`;
  if (e && e.step) return `${Who}'s changes did not fit this design: ${m.replace(/\.$/, '')}.`;
  if (e && e.cut) return `${Who} ran out of room before it finished its answer. Ask for less at once.`;
  if (/did not return valid JSON/.test(m)) return `${Who} gave an answer that could not be read. Send it again, or say it in fewer words.`;
  if (/invalid x-api-key|authentication|unauthor|incorrect api key|invalid api key|invalid.*key|access code|\b401\b|\b403\b/i.test(m) || (e && (e.status === 401 || e.status === 403))) return `${Who} refused the ${cfg.provider === 'alloy' ? 'access code' : 'key'}: check it and try again. (${m})`;
  if (e && (e.status === 404 || e.status === 400) && /\bmodel\b/i.test(m) && /^model:|not[ _]found|does not exist|no such|unknown|invalid model|not a valid model/i.test(m)) return `${Who} has no model called "${cfg.model}". Choose another in Settings.`;
  if (e && e.status === 429) return `${Who} is busy, or your plan's limit is reached. Try again in a minute. (${m})`;
  if (e && e.status >= 500) return `${Who} is having trouble. Try again in a minute. (${m})`;
  return `${Who} said: ${m || 'an error'}`;
}
