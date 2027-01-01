// Render tab, headless (node --test): the pixel functions (mask, provider masks, depth, edges, resampling, the composite that keeps object pixels exact),
// the prompt builder and the text model's rewrite, the request builders per image provider against a mocked fetch (exact URLs, headers, body shape, and the
// key never reaching another host), and bring-your-own-key only (owner decision 9b: no Alloy image route or provider; nothing is sent without the person's own key,
// or for a local server without its address). The tab is on by default (src/render/flag.js). Every picture here is made in code: a synthetic box seen from above.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outSize, frameRect, alphaOf, withAlpha, grow, providerMask, flatten, depthMap, edgeMap, resampleCover, composite, changedInside, coverage, b64ToBytes, bytesToB64 } from './src/render/pixels.js';
import { modelContext, buildImagePrompt, rewriteMessages, parseRewrite, colourWord, REWRITE_SYSTEM } from './src/render/prompt.js';
import { IMAGE_PROVIDERS, buildRequest, readImage, generateImage, comfyWorkflow, imageSet, explainImageError, openaiSize, GEMINI_REVISION, currentImageModel } from './src/render/providers.js';
import { memoryGallery } from './src/render/gallery.js';
import { setRenderEnabled, renderEnabled, RENDER_ENABLED } from './src/render/flag.js';

// on by default; the switch-off path is tested at the end with setRenderEnabled(false)
setRenderEnabled(null);

// a synthetic layer set: W x H, a rectangle "object" with a soft (alpha 128) one-pixel rim, depth rising left to right on the object
function synth(W = 32, H = 24) {
  const beauty = new Uint8ClampedArray(W * H * 4), mask = new Uint8ClampedArray(W * H * 4), depth = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 4, inside = x >= 8 && x < 24 && y >= 6 && y < 18, rim = !inside && x >= 7 && x < 25 && y >= 5 && y < 19;
    const a = inside ? 255 : rim ? 128 : 0;
    mask[k] = mask[k + 1] = mask[k + 2] = a; mask[k + 3] = 255;
    beauty[k] = inside ? 200 + (x % 7) : 128; beauty[k + 1] = inside ? 60 + y : 128; beauty[k + 2] = inside ? 30 : 128; beauty[k + 3] = 255;
    depth[k] = depth[k + 1] = depth[k + 2] = inside ? 100 + x * 3 : 0; depth[k + 3] = 255;
  }
  return { W, H, beauty, mask, depth };
}

test('output sizes are multiples of 16 at the chosen aspect', () => {
  assert.deepEqual(outSize('1:1', 1024), { w: 1024, h: 1024 });
  assert.deepEqual(outSize('4:3', 1024), { w: 1024, h: 768 });
  assert.deepEqual(outSize('16:9', 1024), { w: 1024, h: 576 });
  for (const a of ['1:1', '4:3', '16:9']) for (const s of [768, 1024, 1536]) { const o = outSize(a, s); assert.equal(o.w % 16, 0); assert.equal(o.h % 16, 0); }
});
test('the framing guide fits the free part of the view at its aspect', () => {
  const f = frameRect(1440, 900, '16:9', { insetL: 364, pad: 100 });
  assert.ok(Math.abs(f.w / f.h - 16 / 9) < 0.01); assert.ok(f.x >= 364 + 100 - 1 && f.x + f.w <= 1440 - 100 + 1 && f.y >= 99 && f.y + f.h <= 801);
  const p = frameRect(390, 844, '1:1', { insetB: 344, pad: 66 });
  assert.equal(p.w, p.h); assert.ok(p.y + p.h <= 844 - 344 - 66 + 1, 'above the sheet');
});
test('masks: alpha from the mask layer; the provider keeps exactly the fully covered pixels (the ones the composite keeps); keep-alpha and white-edit are opposite', () => {
  const s = synth(), a = alphaOf(s.mask);
  assert.equal(a[6 * s.W + 8], 255); assert.equal(a[5 * s.W + 7], 128); assert.equal(a[0], 0);
  const g = grow(a, s.W, s.H, 1); assert.equal(g[4 * s.W + 6], 1, 'the rim grows by one'); assert.equal(g[0], 0);
  // Q11 (deliberate change): the mask used to be grown by a pixel, so a ring of alpha-0 pixels was marked "keep" while the composite took the model's pixel there
  const keep = providerMask(a, s.W, s.H, 'keep-alpha'), edit = providerMask(a, s.W, s.H, 'white-edit');
  for (let i = 0; i < a.length; i++) {
    const objectish = a[i] === 255;
    assert.equal(keep[i * 4 + 3], objectish ? 255 : 0, 'keep-alpha: opaque = keep, transparent = paint');
    assert.equal(edit[i * 4], objectish ? 0 : 255, 'white-edit: white = paint'); assert.equal(edit[i * 4 + 3], 255);
  }
  assert.ok(Math.abs(coverage(a) - (16 * 12 + 0) / (32 * 24) - (18 * 14 - 16 * 12) / (32 * 24)) < 1e-9);
});
test('flatten puts the object on the backdrop; withAlpha carries the alpha', () => {
  const s = synth(), a = alphaOf(s.mask), f = flatten(s.beauty, a, [10, 20, 30]), w = withAlpha(s.beauty, a);
  assert.deepEqual([...f.subarray(0, 4)], [10, 20, 30, 255]);
  const k = (6 * s.W + 8) * 4; assert.deepEqual([...f.subarray(k, k + 3)], [...s.beauty.subarray(k, k + 3)]);
  assert.equal(w[k + 3], 255); assert.equal(w[3], 0);
});
test('depth map: near is white, the background black; edges trace the silhouette', () => {
  const s = synth(), a = alphaOf(s.mask), d = depthMap(s.depth, a);
  assert.equal(d[0], 0); const left = d[(10 * s.W + 8) * 4], right = d[(10 * s.W + 23) * 4];
  assert.equal(left, 40); assert.equal(right, 255);
  const e = edgeMap(d, a, s.W, s.H);
  assert.equal(e[(10 * s.W + 15) * 4], 0, 'no edge inside a smooth ramp'); assert.equal(e[(10 * s.W + 7) * 4], 255, 'the silhouette (the outer rim) is an edge'); assert.equal(e[(1 * s.W + 1) * 4], 0);
});
test('resampleCover keeps the size asked and the content centred', () => {
  const src = new Uint8ClampedArray(4 * 4 * 4); for (let i = 0; i < 16; i++) { src[i * 4] = i * 16; src[i * 4 + 3] = 255; }
  const o = resampleCover(src, 4, 4, 8, 8); assert.equal(o.length, 8 * 8 * 4); assert.equal(o[3], 255);
  const same = resampleCover(src, 4, 4, 4, 4); assert.deepEqual([...same], [...src], 'same size is a copy');
  const wide = resampleCover(new Uint8ClampedArray(16 * 8 * 4).fill(200), 16, 8, 6, 6); assert.equal(wide.length, 6 * 6 * 4);
});
test('Faithful composite: every object pixel is the render, the background is the model, the rim is blended', () => {
  const s = synth(), a = alphaOf(s.mask), ai = new Uint8ClampedArray(s.beauty.length);
  for (let i = 0; i < ai.length; i += 4) { ai[i] = 5; ai[i + 1] = 250; ai[i + 2] = 9; ai[i + 3] = 255; } // a model that also repainted the object
  const out = composite(s.beauty, a, ai);
  assert.equal(changedInside(s.beauty, a, out), 0, 'object pixels unchanged');
  assert.deepEqual([...out.subarray(0, 4)], [5, 250, 9, 255], 'background from the model');
  const r = (5 * s.W + 7) * 4; assert.equal(out[r], Math.round(s.beauty[r] * 128 / 255 + 5 * 127 / 255), 'soft rim blended');
  assert.ok(changedInside(s.beauty, a, ai) > 0, 'and the check would catch a changed object');
});
test('Faithful composite over the backdrop (Q11): no pixel the provider was told to keep takes a model pixel, and an edge pixel swaps the backdrop for the model, not blends it in twice', () => {
  const W = 8, H = 1, bg = [128, 128, 128], obj = [200, 40, 10], aiC = [5, 250, 9], alphas = [0, 0, 64, 128, 192, 255, 255, 0];
  const alpha = Uint8Array.from(alphas), beauty = new Uint8ClampedArray(W * 4), ai = new Uint8ClampedArray(W * 4);
  for (let i = 0; i < W; i++) { const t = alphas[i] / 255; for (let c = 0; c < 3; c++) { beauty[i * 4 + c] = Math.round(obj[c] * t + bg[c] * (1 - t)); ai[i * 4 + c] = aiC[c]; } beauty[i * 4 + 3] = ai[i * 4 + 3] = 255; }
  const keep = providerMask(alpha, W, H, 'keep-alpha'), out = composite(beauty, alpha, ai, bg);
  for (let i = 0; i < W; i++) {
    const kept = keep[i * 4 + 3] === 255, t = alphas[i] / 255;
    if (kept) assert.deepEqual([...out.subarray(i * 4, i * 4 + 3)], [...beauty.subarray(i * 4, i * 4 + 3)], `pixel ${i} was marked keep: it is the render`);
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(out[i * 4 + c] - (obj[c] * t + aiC[c] * (1 - t))) <= 1.01, `pixel ${i} (alpha ${alphas[i]}) is object x t + model x (1 - t): ${out[i * 4 + c]} vs ${obj[c] * t + aiC[c] * (1 - t)}`);
  }
  assert.deepEqual([...keep].filter((_, k) => k % 4 === 3).map((v) => v === 255), alphas.map((x) => x === 255), 'kept = fully covered, exactly');
});
test('base64 round trip', () => { const b = new Uint8Array([0, 1, 2, 250, 255]); assert.deepEqual([...b64ToBytes(bytesToB64(b))], [...b]); assert.deepEqual([...b64ToBytes('data:image/png;base64,' + bytesToB64(b))], [...b]); });

// ---- the prompt
const BODIES = [{ name: 'Shell', bbox: { min: [-40, -25, 0], max: [40, 25, 18] }, color: '#a9b9c3' }, { name: 'Cap', bbox: { min: [-40, -25, 18], max: [40, 25, 21] } }];
test('model context: bodies, sizes in mm, plain colour words and finishes', () => {
  const c = modelContext({ name: 'Sensor pod', purpose: 'outdoor sensor', bodies: BODIES, looks: { Shell: { color: '#1a2350', finish: 'gloss' }, Cap: { color: '#f0f0f0', finish: 'nope' } } });
  assert.deepEqual(c.overall_mm, [80, 50, 21]); assert.deepEqual(c.bodies[0].size_mm, [80, 50, 18]);
  assert.deepEqual(c.bodies[0].look, { finish: 'gloss', colour: 'navy' }); assert.deepEqual(c.bodies[1].look, { finish: 'satin', colour: 'white' });
  assert.equal(colourWord('#c83030'), 'red'); assert.equal(colourWord('bad'), '');
  const p = modelContext({ bodies: [], parts: 1, asmLook: { color: '#141414', finish: 'metal' } }); assert.equal(p.overall_mm, null); assert.deepEqual(p.parts.look, { finish: 'metal', colour: 'black' });
});
test('the rules prompt: Faithful asks for the scene only, Creative names the maps; sizes and finishes are in it', () => {
  const c = modelContext({ name: 'Sensor pod', bodies: BODIES, looks: { Shell: { color: '#1a2350', finish: 'gloss' } } });
  const f = buildImagePrompt(c, { user: 'on a balcony rail', mood: 'outdoor', mode: 'faithful' }), cr = buildImagePrompt(c, { mode: 'creative', mood: 'dark' });
  assert.match(f, /Keep the object exactly/); assert.match(f, /80 x 50 x 21 mm/); assert.match(f, /navy glossy plastic/); assert.match(f, /balcony rail/); assert.match(f, /overcast daylight/);
  assert.match(cr, /depth map and edge map/); assert.doesNotMatch(cr, /Keep the object exactly/); assert.match(cr, /dark studio/);
});
test('the rewrite request carries the context as JSON; the answer is read from JSON, a fence or plain text', () => {
  const c = modelContext({ name: 'Pod', bodies: BODIES }), m = rewriteMessages(c, { user: 'hi', mood: 'desk', mode: 'creative' });
  assert.equal(m.length, 1); const j = JSON.parse(m[0].content.replace(/^CONTEXT \(JSON\):\n/, ''));
  assert.equal(j.mode, 'creative'); assert.equal(j.model.name, 'Pod'); assert.equal(j.user, 'hi');
  assert.match(REWRITE_SYSTEM, /faithful/); assert.match(REWRITE_SYSTEM, /\{"prompt":/);
  assert.equal(parseRewrite('{"prompt":"A pod on a desk."}'), 'A pod on a desk.');
  assert.equal(parseRewrite('Sure:\n```json\n{"prompt":"x  y"}\n```'), 'x y');
  assert.equal(parseRewrite('A plain prompt.'), 'A plain prompt.');
  assert.equal(parseRewrite('{"nope":1}'), ''); assert.equal(parseRewrite(''), '');
  assert.equal(parseRewrite('{"prompt":"' + 'a'.repeat(3000) + '"}').length, 1500);
});

// ---- providers, mocked fetch
const JOB = { mode: 'faithful', prompt: 'A pod on a desk.', aspect: '4:3', width: 1024, height: 768, image: bytesToB64(new Uint8Array([137, 80, 78, 71, 1])), object: bytesToB64(new Uint8Array([137, 80, 78, 71, 2])), maskKeep: bytesToB64(new Uint8Array([137, 80, 78, 71, 3])), maskEdit: bytesToB64(new Uint8Array([137, 80, 78, 71, 4])), depth: bytesToB64(new Uint8Array([137, 80, 78, 71, 5])), edges: bytesToB64(new Uint8Array([137, 80, 78, 71, 6])) };
const KEY = 'sk-SECRET-KEY-1234567890';
const PNG = bytesToB64(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
function mock(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    for (const [re, fn] of routes) if (re.test(String(url))) { const r = await fn(String(url), init); return { ok: (r.status || 200) < 300, status: r.status || 200, json: async () => r.json, arrayBuffer: async () => (r.bytes || new Uint8Array([1, 2, 3])).buffer, headers: { get: (k) => (k === 'content-type' ? r.type || 'image/png' : null) } }; }
    throw new TypeError('Failed to fetch ' + url);
  };
  return { f, calls };
}
const hostOf = (u) => { try { return new URL(u).host; } catch (_) { return '(relative)'; } };
function bodyText(b) { if (b == null) return ''; if (typeof b === 'string') return b; if (typeof FormData !== 'undefined' && b instanceof FormData) return [...b.entries()].map(([k, v]) => k + '=' + (typeof v === 'string' ? v : '[file]')).join('&'); return String(b); }
/** The key appears only in requests to the provider's own host. */
function noLeak(calls, home) {
  for (const c of calls) {
    const own = hostOf(c.url) === home, hs = JSON.stringify(c.init.headers || {}), bt = bodyText(c.init.body);
    if (!own) { assert.ok(!hs.includes(KEY) && !bt.includes(KEY), 'key sent to ' + c.url); assert.ok(!c.url.includes(KEY)); }
    assert.ok(!bt.includes(KEY), 'the key is never in a body');
  }
}

test('nothing is called unless an image model is set; a keyed provider needs its key', () => {
  assert.equal(imageSet({ provider: 'none' }), false); assert.equal(imageSet({ provider: 'openai', key: '' }), false); assert.equal(imageSet({ provider: 'openai', key: 'k' }), true); assert.equal(imageSet({ provider: 'comfyui' }), false, 'a local server counts only once its address is typed'); assert.equal(imageSet({ provider: 'comfyui', base: 'http://127.0.0.1:8188' }), true); assert.equal(imageSet({ provider: 'alloy', key: 'k' }), false, 'no Alloy image service'); assert.equal(imageSet({ provider: 'constructor', key: 'k' }), false);
  assert.throws(() => buildRequest({ provider: 'none' }, JOB), /No image model/);
});
test('OpenAI: multipart to /v1/images/edits, image[] + mask in Faithful, maps as more images in Creative; b64_json read', async () => {
  const rq = buildRequest({ provider: 'openai', key: KEY }, JOB);
  assert.equal(rq.url, 'https://api.openai.com/v1/images/edits'); assert.equal(rq.init.method, 'POST'); assert.equal(rq.init.headers.authorization, 'Bearer ' + KEY);
  const e = [...rq.init.body.entries()]; const names = e.map(([k]) => k);
  assert.deepEqual(names, ['model', 'prompt', 'size', 'n', 'image[]', 'mask']); assert.equal(e[0][1], 'gpt-image-2.6-sunburst'); assert.equal(e[2][1], '1536x1152'); assert.equal(e[4][1].type, 'image/png');
  const cr = buildRequest({ provider: 'openai', key: KEY, model: 'gpt-image-2.5-sunburst' }, { ...JOB, mode: 'creative' }); const ce = [...cr.init.body.entries()];
  assert.deepEqual(ce.map(([k]) => k), ['model', 'prompt', 'size', 'n', 'image[]', 'image[]', 'image[]']); assert.equal(ce[0][1], 'gpt-image-2.5-sunburst');
  assert.equal(openaiSize('1:1'), '1024x1024'); assert.equal(openaiSize('16:9'), '1536x864');
  const { f, calls } = mock([[/api\.openai\.com\/v1\/images\/edits$/, () => ({ json: { data: [{ b64_json: PNG }] } })]]);
  const out = await generateImage({ provider: 'openai', key: KEY }, JOB, { fetch: f });
  assert.deepEqual([...out.bytes], [...b64ToBytes(PNG)]); assert.equal(calls.length, 1); noLeak(calls, 'api.openai.com');
});
test('image settings saved with an OpenAI model that has ended move to the current one, at OpenAI only', () => {
  for (const m of ['gpt-image-1', 'gpt-image-2']) assert.equal(currentImageModel({ provider: 'openai', model: m, base: '' }).model, 'gpt-image-2.6-sunburst');
  assert.equal(currentImageModel({ provider: 'openai', model: 'gpt-image-2', base: 'https://proxy.test/v1' }).model, 'gpt-image-2');
  assert.equal(currentImageModel({ provider: 'openai', model: '', base: '' }).model, '');
  assert.equal(currentImageModel({ provider: 'openai', model: 'gpt-image-2.6-flare', base: '' }).model, 'gpt-image-2.6-flare');
});

test('Google: JSON to /v1beta/interactions with x-goog-api-key and Api-Revision; both answer shapes read', async () => {
  const rq = buildRequest({ provider: 'gemini', key: KEY }, JOB);
  assert.equal(rq.url, 'https://generativelanguage.googleapis.com/v1beta/interactions'); assert.equal(rq.init.headers['x-goog-api-key'], KEY); assert.equal(rq.init.headers['api-revision'], GEMINI_REVISION);
  const b = JSON.parse(rq.init.body); assert.equal(b.model, 'gemini-nano-banana-2.1'); assert.deepEqual(b.response_format, { type: 'image', aspect_ratio: '4:3' });
  assert.deepEqual(b.input.map((x) => x.type), ['text', 'image']); assert.equal(b.input[1].mime_type, 'image/png'); assert.equal(b.input[1].data, JOB.image);
  assert.equal(JSON.parse(buildRequest({ provider: 'gemini', key: KEY }, { ...JOB, mode: 'creative' }).init.body).input.length, 4);
  assert.deepEqual(readImage('gemini', { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'x' }, { type: 'image', data: PNG }] }] }), { b64: PNG, mime: undefined });
  assert.deepEqual(readImage('gemini', { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG } }] } }] }), { b64: PNG, mime: 'image/png' });
  const { f, calls } = mock([[/interactions$/, () => ({ json: { steps: [{ content: [{ type: 'image', data: PNG }] }] } })]]);
  await generateImage({ provider: 'gemini', key: KEY }, JOB, { fetch: f }); noLeak(calls, 'generativelanguage.googleapis.com');
});
test('fal.ai: Fill for Faithful, Kontext for Creative, "Key" auth; the picture URL is fetched without the key', async () => {
  const rq = buildRequest({ provider: 'fal', key: KEY }, JOB);
  assert.equal(rq.url, 'https://fal.run/fal-ai/flux-pro/v1/fill'); assert.equal(rq.init.headers.authorization, 'Key ' + KEY);
  const b = JSON.parse(rq.init.body); assert.ok(b.image_url.startsWith('data:image/png;base64,')); assert.ok(b.mask_url.endsWith(JOB.maskEdit)); assert.equal(b.sync_mode, true);
  const cr = buildRequest({ provider: 'fal', key: KEY }, { ...JOB, mode: 'creative' }); assert.equal(cr.url, 'https://fal.run/fal-ai/flux-pro/kontext'); assert.equal(JSON.parse(cr.init.body).aspect_ratio, '4:3'); assert.equal(JSON.parse(cr.init.body).mask_url, undefined);
  const { f, calls } = mock([[/^https:\/\/fal\.run\//, () => ({ json: { images: [{ url: 'https://v3.fal.media/files/out.png' }] } })], [/fal\.media/, () => ({ bytes: new Uint8Array([9, 9]) })]]);
  const out = await generateImage({ provider: 'fal', key: KEY }, JOB, { fetch: f });
  assert.deepEqual([...out.bytes], [9, 9]); assert.equal(calls.length, 2); assert.equal(calls[1].init.headers, undefined, 'no headers on the download'); noLeak(calls, 'fal.run');
});
test('Replicate: predictions with Prefer wait, polls urls.get on its own host, downloads bare; a browser refusal says CORS', async () => {
  const rq = buildRequest({ provider: 'replicate', key: KEY }, JOB);
  assert.equal(rq.url, 'https://api.replicate.com/v1/models/black-forest-labs/flux-fill-pro/predictions'); assert.equal(rq.init.headers.prefer, 'wait=60'); assert.equal(rq.init.headers.authorization, 'Bearer ' + KEY);
  assert.deepEqual(Object.keys(JSON.parse(rq.init.body).input), ['prompt', 'image', 'mask', 'output_format']);
  const cr = buildRequest({ provider: 'replicate', key: KEY }, { ...JOB, mode: 'creative' }); assert.match(cr.url, /flux-kontext-pro\/predictions$/); assert.ok(JSON.parse(cr.init.body).input.input_image.startsWith('data:'));
  let n = 0;
  const { f, calls } = mock([[/predictions$/, () => ({ json: { status: 'starting', urls: { get: 'https://api.replicate.com/v1/predictions/abc' } } })], [/predictions\/abc$/, () => (++n < 2 ? { json: { status: 'processing', urls: { get: 'https://api.replicate.com/v1/predictions/abc' } } } : { json: { status: 'succeeded', output: 'https://replicate.delivery/x/out.png' } })], [/replicate\.delivery/, () => ({ bytes: new Uint8Array([7]) })]]);
  const out = await generateImage({ provider: 'replicate', key: KEY }, JOB, { fetch: f, poll: 1 });
  assert.deepEqual([...out.bytes], [7]); assert.equal(calls.length, 4); noLeak(calls, 'api.replicate.com');
  const evil = mock([[/predictions$/, () => ({ json: { status: 'starting', urls: { get: 'https://evil.example/steal' } } })]]);
  await assert.rejects(generateImage({ provider: 'replicate', key: KEY }, JOB, { fetch: evil.f, poll: 1 }), /no status address/); noLeak(evil.calls, 'api.replicate.com');
  assert.match(explainImageError({ provider: 'replicate' }, new TypeError('Failed to fetch')), /CORS/);
});
test('ComfyUI: upload, queue a minimal workflow, poll history, fetch /view; Faithful inpaints the background, Creative uses a depth ControlNet', async () => {
  const fw = comfyWorkflow({ mode: 'faithful', prompt: 'p', image: 'a.png' }), cw = comfyWorkflow({ mode: 'creative', prompt: 'p', image: 'a.png', depth: 'd.png' });
  assert.equal(fw[5].class_type, 'VAEEncodeForInpaint'); assert.deepEqual(fw[5].inputs.mask, ['4', 1]); assert.equal(fw[7].inputs.denoise, 1); assert.equal(fw[9].class_type, 'SaveImage');
  assert.equal(cw[12].class_type, 'ControlNetApplyAdvanced'); assert.equal(cw[10].inputs.image, 'd.png'); assert.ok(cw[7].inputs.denoise < 1);
  let polls = 0;
  const { f, calls } = mock([[/upload\/image$/, () => ({ json: { name: 'forge-render.png', subfolder: '', type: 'input' } })], [/\/prompt$/, (u, init) => { const b = JSON.parse(init.body); assert.equal(b.client_id, 'alloy-forge'); assert.equal(b.prompt[2].inputs.text, JOB.prompt); return { json: { prompt_id: 'P1' } }; }],
    [/history\/P1$/, () => (++polls < 2 ? { json: {} } : { json: { P1: { outputs: { 9: { images: [{ filename: 'o.png', subfolder: '', type: 'output' }] } } } } })], [/\/view\?/, () => ({ bytes: new Uint8Array([4, 2]) })]]);
  const out = await generateImage({ provider: 'comfyui', base: 'http://127.0.0.1:8188' }, JOB, { fetch: f, poll: 1 });
  assert.deepEqual([...out.bytes], [4, 2]); assert.equal(calls[0].url, 'http://127.0.0.1:8188/upload/image'); assert.match(calls.at(-1).url, /\/view\?filename=o\.png&subfolder=&type=output$/);
  const c2 = mock([[/upload\/image$/, () => ({ json: { name: 'x.png' } })], [/\/prompt$/, () => ({ json: { prompt_id: 'P2' } })], [/history/, () => ({ json: {} })], [/interrupt$/, () => ({ json: {} })]]);
  const ac = new AbortController(); setTimeout(() => ac.abort(), 20);
  await assert.rejects(generateImage({ provider: 'comfyui', base: 'http://127.0.0.1:8188' }, JOB, { fetch: c2.f, poll: 5, signal: ac.signal }), (e) => e.name === 'AbortError');
  assert.ok(c2.calls.some((c) => /interrupt$/.test(c.url)), 'cancel interrupts ComfyUI');
});
test('bring your own key: no Alloy image provider or route, and no call without a key (or a typed address for a local server)', async () => {
  assert.ok(!Object.hasOwn(IMAGE_PROVIDERS, 'alloy'), 'no Alloy credits image provider');
  for (const [k, P] of Object.entries(IMAGE_PROVIDERS)) assert.ok(!/\/api\//.test(P.base), k + ': no Alloy route');
  assert.throws(() => buildRequest({ provider: 'alloy', key: 'x' }, JOB), /No image model/);
  let calls = 0; const f = async () => { calls++; return { ok: true, json: async () => ({}) }; };
  for (const c of [{ provider: 'none' }, { provider: 'openai' }, { provider: 'openai', key: '  ' }, { provider: 'gemini', key: '' }, { provider: 'fal' }, { provider: 'replicate' }, { provider: 'comfyui' }, { provider: 'alloy', key: 'abcd-1234' }, { provider: '__proto__', key: 'k' }])
    await assert.rejects(generateImage(c, JOB, { fetch: f }), /No image model is set/, JSON.stringify(c));
  assert.equal(calls, 0, 'nothing was sent');
  assert.match(explainImageError({ provider: 'replicate' }, new TypeError('Failed to fetch')), /proxy you run/); assert.doesNotMatch(explainImageError({ provider: 'fal' }, new TypeError('Failed to fetch')), /Alloy/);
});
test('a cancelled call stops; an error becomes plain words', async () => {
  const ac = new AbortController(); ac.abort();
  const f = async (u, init) => { if (init.signal && init.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' }); return { ok: true, json: async () => ({}) }; };
  await assert.rejects(generateImage({ provider: 'openai', key: KEY }, JOB, { fetch: f, signal: ac.signal }), (e) => e.name === 'AbortError');
  assert.equal(explainImageError({ provider: 'openai' }, Object.assign(new Error('x'), { name: 'AbortError' })), 'Cancelled.');
  assert.match(explainImageError({ provider: 'openai' }, new Error('401 Incorrect API key')), /refused the key/);
  const bad = mock([[/edits$/, () => ({ status: 400, json: { error: { message: 'Invalid size' } } })]]);
  await assert.rejects(generateImage({ provider: 'openai', key: KEY }, JOB, { fetch: bad.f }), /Invalid size/);
});
test('the gallery in memory keeps newest first', async () => { const g = memoryGallery(); await g.put({ id: 'a', at: 1 }); await g.put({ id: 'b', at: 2 }); assert.deepEqual((await g.list()).map((x) => x.id), ['b', 'a']); await g.remove('b'); assert.equal((await g.list()).length, 1); });

// the one switch: on by default (owner decision 9b); a build that switches it off sends nothing at all
test('flag: ON by default; switched OFF, generateImage refuses and fetch is never called', async () => {
  assert.equal(RENDER_ENABLED, true); assert.equal(renderEnabled(), true, 'default on');
  setRenderEnabled(false); assert.equal(renderEnabled(), false);
  let calls = 0; const f = async () => { calls++; return { ok: true, json: async () => ({}) }; };
  for (const p of ['openai', 'gemini', 'fal', 'replicate', 'comfyui']) await assert.rejects(generateImage({ provider: p, key: KEY, base: 'http://127.0.0.1:8188' }, JOB, { fetch: f }), /switched off/);
  const g = globalThis.fetch; let gc = 0; globalThis.fetch = () => { gc++; return Promise.reject(new Error('no')); };
  try { await assert.rejects(generateImage({ provider: 'openai', key: KEY }, JOB), /switched off/); } finally { globalThis.fetch = g; setRenderEnabled(null); }
  assert.equal(calls, 0); assert.equal(gc, 0); assert.equal(renderEnabled(), true);
});
test('every provider in the list has a label and a default base; keyed ones say so', () => {
  for (const [k, P] of Object.entries(IMAGE_PROVIDERS)) { assert.ok(P.label, k); if (k !== 'none') assert.ok(P.base, k); }
  assert.equal(IMAGE_PROVIDERS.replicate.browser, false); assert.equal(IMAGE_PROVIDERS.comfyui.key, false);
});
