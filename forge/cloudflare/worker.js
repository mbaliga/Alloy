// Alloy Forge on Cloudflare Workers (PolyForm Noncommercial 1.0.0).
// Static files (dist/) are served by Workers static assets and never run this code. Only /api/claude does
// (wrangler.jsonc: assets.run_worker_first). It is the Fetch-API twin of api/claude.js (the Vercel function, which
// stays until the cutover): same codes, origin check, model list, caps and error messages, and it reuses that file's
// parseCodes / matchCode / hasImages so the two cannot drift. Prompts and replies are never logged.
import { parseCodes, matchCode, hasImages } from '../api/claude.js';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'];
const MAX_BODY = 256 * 1024;
const MAX_IMAGE_BODY = 4 * 1024 * 1024;
const MAX_MESSAGES = 40;
const PER_MINUTE = 20; // per code, per warm isolate (best effort; the Anthropic workspace spend cap is the real limit)

const hits = new Map();
function rateOk(name, now = Date.now()) {
  const a = (hits.get(name) || []).filter((t) => now - t < 60_000);
  if (a.length >= PER_MINUTE) { hits.set(name, a); return false; }
  a.push(now); hits.set(name, a); return true;
}
function allowedOrigin(origin, host, list) {
  if (!origin) return false;
  const allowed = (list || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  try { return new URL(origin).host === host; } catch (_) { return false; }
}
const send = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
const err = (status, message, extra) => send(status, { error: { type: 'alloy_proxy', message } }, extra);

/** Read the request body as text, refusing anything over `max` bytes without buffering the rest. */
async function readText(request, max) {
  const declared = Number(request.headers.get('content-length'));
  if (declared > max) throw Object.assign(new Error('too large'), { status: 413 });
  const reader = request.body ? request.body.getReader() : null;
  const chunks = []; let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); throw Object.assign(new Error('too large'), { status: 413 }); }
    chunks.push(value);
  }
  const all = new Uint8Array(size); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  return { text: new TextDecoder().decode(all), size };
}

export async function handleClaude(request, env, fetchImpl = fetch) {
  if (request.method !== 'POST') return err(405, 'Use POST.', { allow: 'POST' });
  if (!env.ANTHROPIC_API_KEY) return err(503, 'Alloy credits are not set up on this deployment.');
  const host = new URL(request.url).host;
  if (!allowedOrigin(request.headers.get('origin'), host, env.ALLOY_ALLOWED_ORIGINS)) return err(403, 'Requests must come from Alloy Forge.');
  const who = matchCode(request.headers.get('x-alloy-access'), parseCodes(env.ALLOY_ACCESS_CODES));
  if (!who) return err(401, 'That access code is not valid. Ask for a new one, or use your own API key.');
  if (!rateOk(who.name)) return err(429, 'Too many requests a minute on this code. Wait a moment.');
  let body;
  try {
    const { text, size } = await readText(request, MAX_IMAGE_BODY);
    body = JSON.parse(text || '{}');
    if (size > MAX_BODY && !hasImages(body)) throw Object.assign(new Error('too large'), { status: 413 });
  } catch (e) { return err(e.status || 400, e.status === 413 ? 'Request too large.' : 'Request was not valid JSON.'); }
  const models = (env.ALLOY_MODELS || DEFAULT_MODELS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const model = body.model || models[0];
  if (!models.includes(model)) return err(400, `Model not offered with Alloy credits. Use one of: ${models.join(', ')}.`);
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > MAX_MESSAGES) return err(400, 'Messages missing or too many.');
  const maxTokens = Math.min(+body.max_tokens || 4096, +(env.ALLOY_MAX_TOKENS || 4096));
  const out = { model, max_tokens: maxTokens, messages: body.messages };
  if (typeof body.system === 'string') out.system = body.system;
  const r = await fetchImpl(ANTHROPIC, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(out),
  });
  const j = await r.json().catch(() => ({}));
  console.log(JSON.stringify({ alloy_credits: who.name, model, status: r.status, in: j?.usage?.input_tokens ?? null, out: j?.usage?.output_tokens ?? null }));
  if (!r.ok) return err(r.status === 401 ? 502 : r.status, r.status === 401 ? 'Alloy credits are misconfigured (the server key was refused).' : (j?.error?.message || `Anthropic error ${r.status}`));
  return send(200, { content: j.content, usage: j.usage, model: j.model, stop_reason: j.stop_reason });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/claude') return handleClaude(request, env);
    return env.ASSETS.fetch(request); // anything else that reached the Worker: static files
  },
};
