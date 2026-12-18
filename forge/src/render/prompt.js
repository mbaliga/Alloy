// Render tab, words side. Pure: the model context (bodies, sizes in mm, looks, purpose), the image prompt built by rules,
// the request that asks the text model to rewrite it, and reading its answer. Tested headless (test_render.mjs).

export const FINISHES = ['matte', 'satin', 'gloss', 'metal', 'translucent'];
export const FINISH_WORDS = { matte: 'matte plastic', satin: 'satin plastic', gloss: 'glossy plastic', metal: 'brushed metal', translucent: 'translucent plastic' };
export const MOODS = {
  studio: { label: 'Studio', words: 'a clean photo studio sweep, soft key light, gentle floor shadow', backdrop: '#c9ced1' },
  desk: { label: 'Desk', words: 'a tidy wooden desk by a window, daylight, shallow depth of field', backdrop: '#b9a58c' },
  workshop: { label: 'Workshop', words: 'a maker workbench with tools out of focus, warm practical lights', backdrop: '#6f6457' },
  outdoor: { label: 'Outdoor', words: 'outdoors on a stone ledge, overcast daylight, soft background', backdrop: '#9fb0a6' },
  dark: { label: 'Dark', words: 'a dark studio, rim light, subtle reflections on a black floor', backdrop: '#1d2226' },
};
export const MODES = { faithful: 'Faithful', creative: 'Creative' };

const NAMED = [['black', [20, 20, 20]], ['white', [240, 240, 240]], ['grey', [128, 128, 128]], ['light grey', [200, 200, 200]], ['dark grey', [70, 70, 70]], ['red', [200, 40, 40]], ['orange', [235, 130, 40]], ['yellow', [235, 210, 60]],
  ['green', [60, 160, 80]], ['mint', [143, 240, 196]], ['teal', [30, 140, 140]], ['blue', [50, 100, 210]], ['navy', [25, 35, 80]], ['purple', [120, 70, 170]], ['pink', [235, 140, 190]], ['brown', [120, 80, 50]], ['beige', [215, 195, 160]]];
/** A plain colour word for a hex colour (nearest of a short list), so the prompt reads "matte navy", not "#1a2350". */
export function colourWord(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return '';
  const v = parseInt(m[1], 16), c = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  let best = NAMED[0], bd = Infinity; for (const n of NAMED) { const d = (n[1][0] - c[0]) ** 2 + (n[1][1] - c[1]) ** 2 + (n[1][2] - c[2]) ** 2; if (d < bd) { bd = d; best = n; } }
  return best[0];
}
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * What the image is about: { name, purpose, overall_mm, bodies: [{ name, size_mm, look }], parts } from the build and the looks chosen on the tab.
 * bodies: [{ name, bbox: { min, max } }] (the build's solid bodies); looks: name -> { color, finish }; parts: count of imported parts drawn.
 */
export function modelContext({ name = '', purpose = '', bodies = [], looks = {}, parts = 0, asmLook = null } = {}) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const bs = bodies.filter((b) => b && b.bbox).map((b) => {
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.bbox.min[k]); mx[k] = Math.max(mx[k], b.bbox.max[k]); }
    const lk = looks[b.name] || {};
    return { name: b.name, size_mm: [0, 1, 2].map((k) => r1(b.bbox.max[k] - b.bbox.min[k])), look: { finish: FINISHES.includes(lk.finish) ? lk.finish : 'satin', colour: colourWord(lk.color) || 'grey' } };
  });
  const out = { name: String(name || '').slice(0, 80), purpose: String(purpose || '').slice(0, 200), overall_mm: bs.length ? [0, 1, 2].map((k) => r1(mx[k] - mn[k])) : null, bodies: bs.slice(0, 24) };
  if (parts) out.parts = { count: parts, look: { finish: (asmLook && asmLook.finish) || 'satin', colour: colourWord(asmLook && asmLook.color) || 'grey' } };
  return out;
}

const lookWords = (lk) => `${lk.colour} ${FINISH_WORDS[lk.finish] || lk.finish}`;
/** The image prompt by rules (no text model, or before it answers). Faithful asks for the scene only; Creative asks for a picture of the object. */
export function buildImagePrompt(ctx, { user = '', mood = 'studio', mode = 'faithful' } = {}) {
  const m = MOODS[mood] || MOODS.studio, what = (ctx && ctx.name) ? `"${ctx.name}"` : 'a small product';
  const size = ctx && ctx.overall_mm ? ` It is about ${ctx.overall_mm.map((v) => Math.round(v)).join(' x ')} mm, so keep the scale of a hand-held object.` : '';
  const looks = ctx && ctx.bodies && ctx.bodies.length ? ' Finish: ' + ctx.bodies.slice(0, 6).map((b) => `${b.name} ${lookWords(b.look)}`).join(', ') + '.' : '';
  let ask = String(user || '').trim(); if (ask && !/[.!?]$/.test(ask)) ask += '.';
  if (mode === 'creative') return /* copy-audit:keep image model prompt */ `Product photograph of ${what}, following the reference render, depth map and edge map for its shape and pose.${size}${looks} Setting: ${m.words}.${ask ? ' ' + ask : ''} No text, no logos.`;
  return /* copy-audit:keep image model prompt */ `Photograph of a scene around ${what}. Keep the object exactly as given and paint only the surroundings, light and shadows to match its perspective.${size}${looks} Setting: ${m.words}.${ask ? ' ' + ask : ''} No text, no logos.`;
}

export const REWRITE_SYSTEM = /* copy-audit:keep model prompt */ `You write prompts for an image model that makes product visualizations from a CAD render. You get the model context (bodies, sizes in mm, finishes, purpose), the user's words, the scene mood and the mode.
Mode "faithful": the object's pixels are kept exactly; the image model paints only the scene around it. Describe the setting, light, camera feel and shadows; never ask to change the object.
Mode "creative": the image model redraws the object from the render, depth and edge maps; describe the object's finishes and the scene.
Keep sizes plausible for the mm given. No text or logos in the image. Under 120 words.
Reply with ONE JSON object and nothing else: {"prompt":"..."}`;

/** The request to the text model: one user turn with the context as JSON. */
export function rewriteMessages(ctx, { user = '', mood = 'studio', mode = 'faithful' } = {}) {
  return [{ role: 'user', content: 'CONTEXT (JSON):\n' + JSON.stringify({ model: ctx, mode, mood: (MOODS[mood] || MOODS.studio).words, user: String(user || '').slice(0, 1000) }) }];
}

/** The text model's answer -> the prompt: its JSON "prompt", else the plain text; trimmed and capped. Empty when nothing usable came back. */
export function parseRewrite(text) {
  const t = String(text || '').trim(); let p = '';
  const tryJ = (s) => { try { const j = JSON.parse(s); return j && typeof j.prompt === 'string' ? j.prompt : ''; } catch (_) { return ''; } };
  p = tryJ(t);
  if (!p) { const f = t.match(/```(?:json)?\s*([\s\S]*?)```/); if (f) p = tryJ(f[1]); }
  if (!p) { const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a >= 0 && b > a) p = tryJ(t.slice(a, b + 1)); }
  if (!p && !/^[{[]/.test(t)) p = t;
  return p.replace(/\s+/g, ' ').trim().slice(0, 1500);
}
