// The model each person brings: one key, address and model name for every provider, so that choosing another provider never sends it a key that
// was given for the first. `cfg` keeps the ones in use where packages/core/src/models.js looks for them, and all of them in `keys`. No page here.
import { PROVIDERS, needsKey, currentModel } from '../../packages/core/src/models.js';

const text = (v) => (typeof v === 'string' ? v : '');
/** Puts a provider's own key, address and model in use. One that needs no key, such as a local server, gets none. */
function use(cfg, provider) { const own = cfg.keys[provider] || {}; return Object.assign(cfg, currentModel({ ...cfg, provider, key: needsKey({ provider }) ? text(own.key) : '', base: text(own.base), model: text(own.model) || PROVIDERS[provider]?.model || '' })); }
/** Keeps what is in use now under its provider. */
export function keepOwn(cfg) { cfg.keys = { ...cfg.keys, [cfg.provider]: { key: needsKey(cfg) ? text(cfg.key) : '', base: text(cfg.base), model: text(cfg.model) } }; return cfg; }
export const chooseProvider = (cfg, provider) => use(keepOwn(cfg), provider);
/** The settings as saved, over the defaults. Older ones had a single key: it belongs to the provider that was chosen then. */
export function readCfg(saved, defaults) { const cfg = { ...defaults, ...saved }; if (!PROVIDERS[cfg.provider]) cfg.provider = defaults.provider; if (!cfg.keys || typeof cfg.keys !== 'object') { cfg.keys = {}; keepOwn(cfg); } return use(cfg, cfg.provider); }
