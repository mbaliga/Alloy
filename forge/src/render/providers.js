// Render tab: the image model the user configures (Settings > Image model). Claude models do not output images, so pictures come from a separate provider.
// The key stays in this browser and goes ONLY to that provider's host; a picture the provider hands back by URL is fetched without it. Nothing is called
// unless the person has set a provider with their own key (ComfyUI: their own address) and pressed Generate. Bring your own key only: Alloy provides no image
// model, no key and no route. The request builders are pure (no DOM); tested headless with a mocked fetch.
//
// Request formats were checked against each provider's public docs on 2026-12-08. What could NOT be confirmed there is marked UNVERIFIED below and in docs/FORGE_ROADMAP.md.
//  - OpenAI: POST {base}/images/edits, multipart, image[] + mask + prompt + model + size, response data[0].b64_json (developers.openai.com image guide).
//    gpt-image-1 was shut down on 2026-10-23 and gpt-image-2 ends on 2027-02-10 (deprecations page, read 2026-12-25); the default is
//    gpt-image-2.6-sunburst, which that page names for detailed work. UNVERIFIED: which pixels of the mask are edited (the current docs do not
//    say; the long-standing rule "fully transparent = edit" is used). Faithful never depends on it: the object's pixels are put back by the composite.
//  - Google: the docs now show the Interactions API, POST {base}/interactions with x-goog-api-key and Api-Revision, input [{type:text},{type:image,mime_type,data}],
//    response_format {type:image, aspect_ratio}. UNVERIFIED: the full response JSON (the docs show SDK reads of steps[].content[] image data); the reader also takes
//    the older generateContent shape (candidates[].content.parts[].inlineData). Browser (CORS) use: UNVERIFIED.
//  - fal.ai: POST https://fal.run/{model} with "Authorization: Key ...", JSON input, response images[].url (fal docs). Base64 data URIs are accepted as file inputs.
//    fal warns against keys in browser code. UNVERIFIED: the Fill endpoint id (fal-ai/flux-pro/v1/fill) and its mask_url field; browser (CORS) use.
//  - Replicate: POST https://api.replicate.com/v1/models/{owner}/{name}/predictions, Bearer token, "Prefer: wait=n", {input}, then urls.get until it settles
//    (Replicate HTTP docs; data URLs accepted for files, advised up to 256 KB). UNVERIFIED: the input names of flux-kontext-pro (input_image) and flux-fill-pro
//    (image, mask). Replicate does not serve browser calls (no CORS headers): from a browser it is refused unless the person points the endpoint at a proxy
//    they run themselves, and the message says so.
//  - ComfyUI (local): POST /upload/image (multipart image), POST /prompt {prompt, client_id} -> prompt_id, GET /history/{id}, GET /view, POST /interrupt (routes from
//    the ComfyUI server docs; UNVERIFIED: exact field names, taken from server.py as known). A page on another origin needs ComfyUI started with --enable-cors-header.
//    It takes no key, so it counts as set only once the person has typed its address (the endpoint) in Settings.
import { b64ToBytes, bytesToB64 } from './pixels.js';
import { renderEnabled } from './flag.js';

export const IMAGE_PROVIDERS = {
  none: { label: 'None', base: '', model: '', key: false },
  openai: { label: 'OpenAI Images', base: 'https://api.openai.com/v1', model: 'gpt-image-2.6-sunburst', key: true, browser: true },
  gemini: { label: 'Google Gemini image', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-nano-banana-2.1', key: true, browser: true },
  fal: { label: 'fal.ai Flux Kontext', base: 'https://fal.run', model: 'fal-ai/flux-pro/kontext', fill: 'fal-ai/flux-pro/v1/fill', key: true, browser: 'maybe' },
  replicate: { label: 'Replicate Flux Kontext', base: 'https://api.replicate.com/v1', model: 'black-forest-labs/flux-kontext-pro', fill: 'black-forest-labs/flux-fill-pro', key: true, browser: false },
  comfyui: { label: 'Local ComfyUI', base: 'http://127.0.0.1:8188', model: 'sd_xl_base_1.0.safetensors', controlnet: 'controlnet-depth-sdxl-1.0.safetensors', key: false, local: true },
};
/** Saved settings with an image model that OpenAI has ended, or is about to, moved to its successor. Only at OpenAI's own address. */
export const currentImageModel = (c) => (c.provider === 'openai' && ['gpt-image-1', 'gpt-image-2'].includes(c.model) && (!c.base || /^https:\/\/api\.openai\.com(\/|$)/.test(c.base)) ? { ...c, model: IMAGE_PROVIDERS.openai.model } : c);
export const GEMINI_REVISION = '2026-05-20';
/** Set = a provider the person picked with their own key (a local server without a key: its address typed in). Nothing is ever sent otherwise. */
export const imageSet = (c) => { const P = c && c.provider && c.provider !== 'none' && Object.hasOwn(IMAGE_PROVIDERS, c.provider) ? IMAGE_PROVIDERS[c.provider] : null; return !!(P && (P.key ? String(c.key || '').trim() : String(c.base || '').trim())); };
export const providerName = (c) => ((c && Object.hasOwn(IMAGE_PROVIDERS, c.provider || '')) ? IMAGE_PROVIDERS[c.provider] : IMAGE_PROVIDERS.none).label;
const baseOf = (c) => String(c.base || IMAGE_PROVIDERS[c.provider].base).replace(/\/$/, '');
const modelOf = (c, which = 'model') => (which === 'model' && c.model) || IMAGE_PROVIDERS[c.provider][which] || '';
const png = (b64) => new Blob([b64ToBytes(b64)], { type: 'image/png' });
const dataUri = (b64) => 'data:image/png;base64,' + String(b64).replace(/^data:[^,]*,/, '');

/** OpenAI size for an aspect: the three recommended sizes (custom sizes need gpt-image-2 or later). */
export function openaiSize(aspect) { return aspect === '1:1' ? '1024x1024' : aspect === '16:9' ? '1536x864' : '1536x1152'; }

/**
 * The job (what the Render tab hands over): { mode: 'faithful'|'creative', prompt, aspect, width, height,
 *   image: b64 PNG (the render over the mood backdrop, opaque), object: b64 PNG (the render with the object's alpha), maskKeep: b64 PNG (opaque = keep),
 *   maskEdit: b64 PNG (white = paint), depth: b64 PNG, edges: b64 PNG }.
 * Returns the first request: { url, init: { method, headers, body } }. Every header that carries the key is for the provider's own host.
 */
export function buildRequest(cfg, job) {
  const P = Object.hasOwn(IMAGE_PROVIDERS, cfg.provider || '') ? IMAGE_PROVIDERS[cfg.provider] : null; if (!P || cfg.provider === 'none') throw new Error('No image model is set. Pick one in Settings > Image model.');
  const faithful = job.mode !== 'creative', base = baseOf(cfg);
  if (cfg.provider === 'openai') {
    const f = new FormData();
    f.append('model', modelOf(cfg)); f.append('prompt', job.prompt); f.append('size', openaiSize(job.aspect)); f.append('n', '1');
    f.append('image[]', png(job.image), 'render.png');
    if (faithful) f.append('mask', png(job.maskKeep), 'mask.png');
    else { if (job.depth) f.append('image[]', png(job.depth), 'depth.png'); if (job.edges) f.append('image[]', png(job.edges), 'edges.png'); }
    return { url: base + '/images/edits', init: { method: 'POST', headers: { authorization: 'Bearer ' + cfg.key }, body: f } };
  }
  if (cfg.provider === 'gemini') {
    const input = [{ type: 'text', text: job.prompt }, { type: 'image', mime_type: 'image/png', data: job.image }];
    if (!faithful) { if (job.depth) input.push({ type: 'image', mime_type: 'image/png', data: job.depth }); if (job.edges) input.push({ type: 'image', mime_type: 'image/png', data: job.edges }); }
    return { url: base + '/interactions', init: { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key, 'api-revision': GEMINI_REVISION }, body: JSON.stringify({ model: modelOf(cfg), input, response_format: { type: 'image', aspect_ratio: job.aspect || '1:1' } }) } };
  }
  if (cfg.provider === 'fal') {
    const body = faithful ? { prompt: job.prompt, image_url: dataUri(job.image), mask_url: dataUri(job.maskEdit), output_format: 'png', sync_mode: true } : { prompt: job.prompt, image_url: dataUri(job.image), aspect_ratio: job.aspect || '1:1', output_format: 'png', sync_mode: true };
    return { url: base + '/' + (faithful ? modelOf(cfg, 'fill') : modelOf(cfg)), init: { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Key ' + cfg.key }, body: JSON.stringify(body) } };
  }
  if (cfg.provider === 'replicate') {
    const input = faithful ? { prompt: job.prompt, image: dataUri(job.image), mask: dataUri(job.maskEdit), output_format: 'png' } : { prompt: job.prompt, input_image: dataUri(job.image), aspect_ratio: job.aspect || '1:1', output_format: 'png' };
    return { url: `${base}/models/${faithful ? modelOf(cfg, 'fill') : modelOf(cfg)}/predictions`, init: { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key, prefer: 'wait=60' }, body: JSON.stringify({ input }) } };
  }
  if (cfg.provider === 'comfyui') { // the first call uploads the picture; the workflow names it (comfyWorkflow)
    const f = new FormData(); f.append('image', png(faithful ? job.object : job.image), 'forge-render.png'); f.append('overwrite', 'true');
    return { url: base + '/upload/image', init: { method: 'POST', body: f } };
  }
  throw new Error('Unknown image model.');
}

/**
 * The minimal ComfyUI workflow (API format). Faithful: inpaint the background of the uploaded render (LoadImage's MASK is 1 - alpha, so the background is painted
 * and the object is kept). Creative: img2img of the render guided by a depth ControlNet. Node ids are fixed; "9" saves the image.
 */
export function comfyWorkflow({ mode = 'faithful', prompt = '', image = 'forge-render.png', depth = 'forge-depth.png', ckpt, controlnet, seed = 1, steps = 24 } = {}) {
  const w = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt || IMAGE_PROVIDERS.comfyui.model } },
    2: { class_type: 'CLIPTextEncode', inputs: { clip: ['1', 1], text: prompt } },
    3: { class_type: 'CLIPTextEncode', inputs: { clip: ['1', 1], text: 'text, logo, watermark, distorted object' } },
    4: { class_type: 'LoadImage', inputs: { image } },
    8: { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['1', 2] } },
    9: { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'forge-render' } },
  };
  if (mode !== 'creative') {
    w[5] = { class_type: 'VAEEncodeForInpaint', inputs: { pixels: ['4', 0], vae: ['1', 2], mask: ['4', 1], grow_mask_by: 6 } };
    w[7] = { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['5', 0], seed, steps, cfg: 6, sampler_name: 'euler', scheduler: 'normal', denoise: 1 } };
  } else {
    w[10] = { class_type: 'LoadImage', inputs: { image: depth } };
    w[11] = { class_type: 'ControlNetLoader', inputs: { control_net_name: controlnet || IMAGE_PROVIDERS.comfyui.controlnet } };
    w[12] = { class_type: 'ControlNetApplyAdvanced', inputs: { positive: ['2', 0], negative: ['3', 0], control_net: ['11', 0], image: ['10', 0], strength: 0.8, start_percent: 0, end_percent: 1 } };
    w[5] = { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], vae: ['1', 2] } };
    w[7] = { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['12', 0], negative: ['12', 1], latent_image: ['5', 0], seed, steps, cfg: 6, sampler_name: 'euler', scheduler: 'normal', denoise: 0.65 } };
  }
  return w;
}

/** The picture in a provider's answer: { b64 } or { url } (fetched without the key), or null. */
export function readImage(provider, j) {
  if (!j || typeof j !== 'object') return null;
  if (provider === 'openai') { const d = j.data && j.data[0]; return d && d.b64_json ? { b64: d.b64_json } : d && d.url ? { url: d.url } : null; }
  if (provider === 'gemini') {
    for (const s of j.steps || j.outputs || []) for (const c of (s && (s.content || [s])) || []) if (c && c.type === 'image' && c.data) return { b64: c.data, mime: c.mime_type };
    for (const c of j.candidates || []) for (const p of (c.content && c.content.parts) || []) { const d = p.inlineData || p.inline_data; if (d && d.data) return { b64: d.data, mime: d.mimeType || d.mime_type }; }
    return null;
  }
  if (provider === 'fal') { const im = j.images && j.images[0]; return im && im.url ? (im.url.startsWith('data:') ? { b64: im.url } : { url: im.url }) : null; }
  if (provider === 'replicate') { const o = Array.isArray(j.output) ? j.output[0] : j.output; return typeof o === 'string' ? (o.startsWith('data:') ? { b64: o } : { url: o }) : null; }
  return null;
}

const errText = (j, r) => (j && (j.error && (j.error.message || j.error)) || j && j.detail || j && j.message) || `error ${r.status}`;
/** Plain words for a failed call. */
export function explainImageError(cfg, e) {
  const who = providerName(cfg), m = String((e && e.message) || e || '');
  if (e && e.name === 'AbortError') return 'Cancelled.';
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(m)) {
    if (cfg.provider === 'replicate') return 'Replicate refuses calls from a browser (CORS). Use another image model, or a proxy you run as the endpoint.';
    if (cfg.provider === 'fal') return 'fal.ai refused the call from this page (CORS or the key). Use another image model, or a proxy you run as the endpoint.';
    if (cfg.provider === 'comfyui') return 'Could not reach ComfyUI. Start it with --enable-cors-header and check the address.';
    return `Could not reach ${who}. Check your connection.`;
  }
  if (/\b401\b|\b403\b|unauthor|invalid.*key/i.test(m)) return `${who} refused the key. (${m})`;
  return `${who} said: ${m}`;
}

const wait = (ms, signal) => new Promise((res, rej) => { const t = setTimeout(res, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); }, { once: true }); });

/**
 * Run a job: the request, any polling the provider needs, and the picture's bytes. Returns { bytes: Uint8Array, mime }.
 * o: { fetch, signal, onStatus(text), poll (ms), timeout (ms) }. The key is sent only with requests to the provider's base; a result URL elsewhere is fetched bare.
 */
export async function generateImage(cfg, job, o = {}) {
  if (!renderEnabled()) throw new Error('The Render tab is switched off in this build; nothing was sent.');
  if (!imageSet(cfg)) throw new Error('No image model is set. Add your own in Settings > Image model; nothing was sent.'); // bring your own key: no key (or no address for a local server), no call
  const f = o.fetch || fetch, signal = o.signal, say = o.onStatus || (() => {}), poll = o.poll ?? 1500, deadline = Date.now() + (o.timeout ?? 180000);
  const who = providerName(cfg), base = baseOf(cfg);
  const call = async (url, init) => { const r = await f(url, { ...init, signal }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(errText(j, r)); return j; };
  const bytesFrom = async (img) => {
    if (!img) throw new Error(`${who} sent no picture.`);
    if (img.b64) return { bytes: b64ToBytes(img.b64), mime: img.mime || 'image/png' };
    const r = await f(img.url, { signal }); if (!r.ok) throw new Error(`picture download ${r.status}`); // no key on this request, whatever its host
    return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers && r.headers.get ? r.headers.get('content-type') || 'image/png' : 'image/png' };
  };
  const req = buildRequest(cfg, job);
  if (cfg.provider === 'comfyui') {
    say('Uploading to ComfyUI…');
    const up = await call(req.url, req.init); let depthName = null;
    if (job.mode === 'creative' && job.depth) { const fd = new FormData(); fd.append('image', png(job.depth), 'forge-depth.png'); fd.append('overwrite', 'true'); depthName = (await call(base + '/upload/image', { method: 'POST', body: fd })).name; }
    const wf = comfyWorkflow({ mode: job.mode, prompt: job.prompt, image: up.name || 'forge-render.png', depth: depthName || 'forge-depth.png', ckpt: cfg.model, controlnet: cfg.controlnet, seed: job.seed || 1 });
    const q = await call(base + '/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf, client_id: 'alloy-forge' }) });
    if (!q.prompt_id) throw new Error(q.error ? JSON.stringify(q.error).slice(0, 200) : 'ComfyUI did not queue the workflow.');
    const t0 = Date.now();
    try {
      for (;;) {
        if (Date.now() > deadline) throw new Error('ComfyUI took too long.');
        say(`ComfyUI working… ${Math.round((Date.now() - t0) / 1000)} s`);
        const h = await call(`${base}/history/${encodeURIComponent(q.prompt_id)}`, { method: 'GET' }), e = h[q.prompt_id];
        const ims = e && e.outputs && e.outputs['9'] && e.outputs['9'].images;
        if (ims && ims[0]) { const im = ims[0]; return bytesFrom({ url: `${base}/view?filename=${encodeURIComponent(im.filename)}&subfolder=${encodeURIComponent(im.subfolder || '')}&type=${encodeURIComponent(im.type || 'output')}` }); }
        await wait(poll, signal);
      }
    } catch (e) { if (e && e.name === 'AbortError') { try { await f(base + '/interrupt', { method: 'POST' }); } catch (_) { /* gone */ } } throw e; }
  }
  say(`Sending to ${who}…`);
  let j = await call(req.url, req.init);
  if (cfg.provider === 'replicate') {
    const t0 = Date.now();
    while (j && ['starting', 'processing'].includes(j.status)) {
      if (Date.now() > deadline) throw new Error('Replicate took too long.');
      const get = j.urls && j.urls.get; if (!get || !String(get).startsWith(base)) throw new Error('Replicate gave no status address.');
      say(`${who} working… ${Math.round((Date.now() - t0) / 1000)} s`); await wait(poll, signal);
      j = await call(get, { method: 'GET', headers: { authorization: 'Bearer ' + cfg.key } });
    }
    if (j && j.status && j.status !== 'succeeded') throw new Error(j.error || `prediction ${j.status}`);
  }
  return bytesFrom(readImage(cfg.provider, j));
}

export { bytesToB64 };
