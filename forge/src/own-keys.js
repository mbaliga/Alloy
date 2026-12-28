// One key, address and model name for every AI provider, so that choosing another one never sends it a key that was given for the first.
// Used by the text model and the image model in Settings. Pure: test_own_keys.mjs.
const text = (v) => (typeof v === 'string' ? v : '');
const FIELDS = ['key', 'base', 'model'];
const pick = (v) => Object.fromEntries(FIELDS.map((k) => [k, text(v && v[k])]));

/** saved: the settings as stored, { provider, key, base, model, own }. An older one had a single key: it belongs to the provider chosen then. needsKey(provider): false gets none. */
export function createOwnKeys(needsKey) {
  let own = {};
  const clean = (provider, v) => ({ ...pick(v), ...(needsKey(provider) ? {} : { key: '' }) });
  return {
    load(saved) { own = {}; for (const [p, v] of Object.entries((saved && saved.own) || {})) own[p] = clean(p, v); if (saved && saved.provider) own[saved.provider] = clean(saved.provider, saved); },
    /** The person leaves `from` with these values in the form and picks `to`: what the form shows then. */
    swap(from, values, to, model = '') { own[from] = clean(from, values); const next = own[to] || pick(null); return { ...next, model: next.model || model }; },
    put(provider, values) { own[provider] = clean(provider, values); },
    /** What to store; without the keys when they are not to be remembered. */
    stored(remember) { return Object.fromEntries(Object.entries(own).map(([p, v]) => [p, remember ? v : { ...v, key: '' }])); },
    get: (provider) => own[provider] || null,
  };
}
