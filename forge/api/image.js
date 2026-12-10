// Alloy credits for pictures (the Render tab): the same gate as api/claude.js (access code, origin, body size, per-code rate limit), then ONE image
// provider whose key lives only in this function's environment. The browser sends the render, the masks or maps it needs and the prompt; the picture comes
// back as base64. Prompts and pictures are never logged or stored; only the code's name, the backend and the status are. Opt-in: without a backend key it
// answers 503. The request formats are the ones the browser uses (src/render/providers.js), so one place knows them.
import { parseCodes, matchCode, allowedOrigin, rateOk } from './claude.js';
import { generateImage, IMAGE_PROVIDERS } from '../src/render/providers.js';
import { bytesToB64 } from '../src/render/pixels.js';

export const MAX_BODY = 4 * 1024 * 1024; // the cap api/claude.js has for a request that carries images
const KEYS = { openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', fal: 'FAL_KEY', replicate: 'REPLICATE_API_TOKEN' };
const ASPECTS = ['1:1', '4:3', '16:9'];
const B64 = /^[A-Za-z0-9+/=]+$/;

const send = (res, status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(body)); };
const err = (res, status, message) => send(res, status, { error: { type: 'alloy_proxy', message } });
const tooLarge = () => Object.assign(new Error('too large'), { status: 413 });
async function readJson(req) {
  if (req.body && typeof req.body === 'object') { if (Buffer.byteLength(JSON.stringify(req.body)) > MAX_BODY) throw tooLarge(); return req.body; }
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > MAX_BODY) throw tooLarge(); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
/** The backend this deployment uses: ALLOY_IMAGE_BACKEND (openai | gemini | fal | replicate), default openai, and its key from the environment. */
export function backend(env) {
  const name = String(env.ALLOY_IMAGE_BACKEND || 'openai').trim();
  if (!KEYS[name]) return null;
  const key = env[KEYS[name]]; if (!key) return null;
  return { provider: name, key, model: env.ALLOY_IMAGE_MODEL || '', base: '' };
}

export default async function handler(req, res, env = process.env, fetchImpl = fetch) {
  if (req.method !== 'POST') { res.setHeader('allow', 'POST'); return err(res, 405, 'Use POST.'); }
  const cfg = backend(env);
  if (!cfg) return err(res, 503, 'Alloy credits for pictures are not set up on this deployment.');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!allowedOrigin(req.headers.origin, host, env.ALLOY_ALLOWED_ORIGINS)) return err(res, 403, 'Requests must come from Alloy Forge.');
  const who = matchCode(req.headers['x-alloy-access'], parseCodes(env.ALLOY_ACCESS_CODES));
  if (!who) return err(res, 401, 'That access code is not valid. Ask for a new one, or use your own image key.');
  if (!rateOk(who.name)) return err(res, 429, 'Too many requests a minute on this code. Wait a moment.');
  let b;
  try { b = await readJson(req); } catch (e) { return err(res, e.status || 400, e.status === 413 ? 'Request too large.' : 'Request was not valid JSON.'); }
  const mode = b.mode === 'creative' ? 'creative' : 'faithful';
  const need = mode === 'faithful' ? ['image', 'maskKeep', 'maskEdit'] : ['image'];
  if (typeof b.prompt !== 'string' || !b.prompt.trim() || b.prompt.length > 4000) return err(res, 400, 'Prompt missing or too long.');
  for (const k of [...need, 'depth', 'edges']) if (b[k] != null && (typeof b[k] !== 'string' || !B64.test(b[k]))) return err(res, 400, `Field ${k} is not base64 PNG.`);
  for (const k of need) if (!b[k]) return err(res, 400, `Field ${k} is missing.`);
  const job = { mode, prompt: b.prompt, aspect: ASPECTS.includes(b.aspect) ? b.aspect : '1:1', image: b.image, object: b.image, maskKeep: b.maskKeep, maskEdit: b.maskEdit, depth: b.depth || null, edges: b.edges || null };
  let out, status = 200;
  try { out = await generateImage(cfg, job, { fetch: fetchImpl, timeout: 55000 }); }
  catch (e) { status = 502; console.log(JSON.stringify({ alloy_image: who.name, backend: cfg.provider, status })); return err(res, 502, /\b401\b|\b403\b|unauthor|invalid.*key/i.test(String(e && e.message)) ? 'Alloy credits are misconfigured (the server key was refused).' : `The image model said: ${String((e && e.message) || e).slice(0, 300)}`); }
  console.log(JSON.stringify({ alloy_image: who.name, backend: cfg.provider, status }));
  return send(res, 200, { image: bytesToB64(out.bytes), mime: out.mime || 'image/png', backend: IMAGE_PROVIDERS[cfg.provider].label });
}
