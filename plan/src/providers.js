// The model settings as they are kept in the browser. Each provider keeps its own key, model and address, so trying another one loses none.
import { PROVIDERS, currentModel } from '../../packages/core/src/models.js';
const FIELDS = ['key', 'model', 'base'], own = (s, p) => s?.each?.[p] || (s?.provider === p ? s : {}), parse = (text) => { try { const s = JSON.parse(text || '{}'); return s && typeof s === 'object' ? s : {}; } catch { return {}; } };
/** The provider in use: { provider, key, model, base }. text: what is in the browser. */
export function modelNow(text) { const s = parse(text), p = Object.hasOwn(PROVIDERS, s.provider || '') ? s.provider : 'rules', o = own(s, p); return currentModel({ provider: p, key: o.key || '', model: o.model || PROVIDERS[p].model, base: o.base || PROVIDERS[p].base }); }
/** The text to keep after a change: another provider, or one field of the one in use. */
export function changeModel(text, change) {
  const s = parse(text), each = { ...s.each }; if (s.provider && !each[s.provider] && FIELDS.some((k) => s[k])) each[s.provider] = Object.fromEntries(FIELDS.map((k) => [k, s[k] || ''])); // settings from before each provider had its own
  const provider = change.provider || s.provider || 'rules', put = Object.fromEntries(Object.entries(change).filter(([k]) => FIELDS.includes(k))); if (Object.keys(put).length) each[provider] = { ...each[provider], ...Object.fromEntries(Object.entries(put).map(([k, v]) => [k, String(v).trim()])) }; return JSON.stringify({ provider, each });
}
