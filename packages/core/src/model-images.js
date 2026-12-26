// Images in model calls (the design loop's pictures of what it just built). Message content is either a string or a list of parts:
//   { type: 'text', text } | { type: 'image', mime: 'image/jpeg', b64: '<base64>' }
// Providers that accept images get them in their own format; every other provider (and the built-in, device and rules paths) gets the text only.
export function acceptsImages(cfg) {
  if (!cfg) return false;
  if (cfg.provider === 'anthropic' || cfg.provider === 'alloy') return true;
  if (cfg.provider === 'openai') return cfg.vision === true || (/api\.openai\.com/.test(cfg.base || 'https://api.openai.com') && /^(gpt-4o|gpt-4\.1|gpt-[5-9]|o\d)/i.test(cfg.model || '')) ;
  return false;
}
export const textOf = (content) => (typeof content === 'string' ? content : (content || []).filter((p) => p.type === 'text').map((p) => p.text).join('\n\n'));
export const hasImages = (messages) => messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image'));

/** Messages in the shape the provider wants; images dropped (text kept) when it does not take them. kind: 'anthropic' | 'openai' | 'text'. */
export function toProvider(messages, kind) {
  return messages.map((m) => {
    if (typeof m.content === 'string') return m;
    if (kind === 'text') return { ...m, content: textOf(m.content) };
    if (kind === 'anthropic') return { ...m, content: m.content.map((p) => (p.type === 'image' ? { type: 'image', source: { type: 'base64', media_type: p.mime || 'image/jpeg', data: p.b64 } } : { type: 'text', text: p.text })) };
    return { ...m, content: m.content.map((p) => (p.type === 'image' ? { type: 'image_url', image_url: { url: `data:${p.mime || 'image/jpeg'};base64,${p.b64}` } } : { type: 'text', text: p.text })) };
  });
}

/** [{label, src: dataURL}] -> content parts: a label, then the picture, for each. Empty list gives the plain text. */
export function withImages(text, images) {
  if (!images || !images.length) return text;
  const parts = [{ type: 'text', text }];
  for (const im of images) {
    const m = /^data:([^;]+);base64,(.+)$/.exec(im.src || ''); if (!m) continue;
    parts.push({ type: 'text', text: `IMAGE: ${im.label}` }, { type: 'image', mime: m[1], b64: m[2] });
  }
  return parts.length > 1 ? parts : text;
}
