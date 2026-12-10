// Alloy credits: a minimal proxy so invited people can use Forge's AI without their own key.
// The Anthropic key lives only in this function's environment. Requests must carry an access
// code from ALLOY_ACCESS_CODES. Prompts and replies are never logged; only the code's name and
// token counts are. The hard spending cap is the Anthropic workspace limit (see forge/README.md).
import { timingSafeEqual, createHash } from 'node:crypto';

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'];
const MAX_BODY = 256 * 1024;       // bytes of JSON accepted from the browser
const MAX_IMAGE_BODY = 4 * 1024 * 1024; // the cap for a request that carries images (the design loop's pictures); text-only requests stay at MAX_BODY
const MAX_MESSAGES = 40;
const PER_MINUTE = 20;             // per code, per warm instance (best effort; the workspace cap is the real limit)

const hits = new Map();            // code name -> timestamps (ms) in the last minute

export function parseCodes(raw = '') {
  // "name:code, name2:code2" or bare "code" (named by its position)
  return String(raw).split(',').map((s) => s.trim()).filter(Boolean).map((s, i) => {
    const k = s.indexOf(':');
    return k > 0 ? { name: s.slice(0, k).trim(), code: s.slice(k + 1).trim() } : { name: 'code' + (i + 1), code: s };
  }).filter((c) => c.code.length >= 8);
}
const digest = (s) => createHash('sha256').update(String(s)).digest();
export function matchCode(given, codes) {
  if (!given) return null;
  const g = digest(given);
  let hit = null;
  for (const c of codes) if (timingSafeEqual(g, digest(c.code))) hit = c; // check all, no early exit
  return hit;
}
export function allowedOrigin(origin, host, list) {
  if (!origin) return false;
  const allowed = (list || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  try { return new URL(origin).host === host; } catch (_) { return false; }
}
export function rateOk(name, now = Date.now()) {
  const a = (hits.get(name) || []).filter((t) => now - t < 60_000);
  if (a.length >= PER_MINUTE) { hits.set(name, a); return false; }
  a.push(now); hits.set(name, a); return true;
}
const send = (res, status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(body)); };
const err = (res, status, message) => send(res, status, { error: { type: 'alloy_proxy', message } });

export const hasImages = (body) => Array.isArray(body && body.messages) && body.messages.some((m) => m && Array.isArray(m.content) && m.content.some((p) => p && p.type === 'image'));
const tooLarge = () => Object.assign(new Error('too large'), { status: 413 });
async function readJson(req) {
  if (req.body && typeof req.body === 'object') { // already parsed by the platform
    const size = Buffer.byteLength(JSON.stringify(req.body));
    if (size > MAX_IMAGE_BODY || (size > MAX_BODY && !hasImages(req.body))) throw tooLarge();
    return req.body;
  }
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > MAX_IMAGE_BODY) throw tooLarge(); chunks.push(c); }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  if (size > MAX_BODY && !hasImages(body)) throw tooLarge(); // only a request with image blocks may exceed 256 KB
  return body;
}

export default async function handler(req, res, env = process.env, fetchImpl = fetch) {
  if (req.method !== 'POST') { res.setHeader('allow', 'POST'); return err(res, 405, 'Use POST.'); }
  if (!env.ANTHROPIC_API_KEY) return err(res, 503, 'Alloy credits are not set up on this deployment.');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!allowedOrigin(req.headers.origin, host, env.ALLOY_ALLOWED_ORIGINS)) return err(res, 403, 'Requests must come from Alloy Forge.');
  const who = matchCode(req.headers['x-alloy-access'], parseCodes(env.ALLOY_ACCESS_CODES));
  if (!who) return err(res, 401, 'That access code is not valid. Ask for a new one, or use your own API key.');
  if (!rateOk(who.name)) return err(res, 429, 'Too many requests a minute on this code. Wait a moment.');
  let body;
  try { body = await readJson(req); } catch (e) { return err(res, e.status || 400, e.status === 413 ? 'Request too large.' : 'Request was not valid JSON.'); }
  const models = (env.ALLOY_MODELS || DEFAULT_MODELS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const model = body.model || models[0];
  if (!models.includes(model)) return err(res, 400, `Model not offered with Alloy credits. Use one of: ${models.join(', ')}.`);
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > MAX_MESSAGES) return err(res, 400, 'Messages missing or too many.');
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
  if (!r.ok) return err(res, r.status === 401 ? 502 : r.status, r.status === 401 ? 'Alloy credits are misconfigured (the server key was refused).' : (j?.error?.message || `Anthropic error ${r.status}`));
  return send(res, 200, { content: j.content, usage: j.usage, model: j.model, stop_reason: j.stop_reason });
}
