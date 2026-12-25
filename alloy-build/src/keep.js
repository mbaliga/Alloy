// The building on this device: when something in it would be missed, and what happens to a saved one that cannot be opened. No page here.
import { emptyDoc, migrate, OpError } from './doc.js';
import { SAMPLES, sample } from './samples.js';

const flat = (d) => JSON.stringify({ ...d, uid: '' }, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((n) => [n, v[n]])) : v));
/** True when the building holds something a person would miss: anything but an empty page or a sample as it comes. Undo says nothing: it is empty after a reload. */
export function hasWork(doc) { if (!doc) return false; const it = flat(migrate(doc)); return ![emptyDoc(), ...Object.keys(SAMPLES).map((k) => sample(k))].some((d) => flat(migrate(d)) === it); }

/** Moves a saved building that cannot be opened aside, with the drawings it traces, next to any that are there. store: { get(k, d), set(k, v) true when kept }. */
export function setAside(store, doc) { const assets = {}; for (const u of Array.isArray(doc?.underlays) ? doc.underlays : []) { const a = store.get('asset.' + u?.asset, null); if (a) assets[u.asset] = a; } const one = Object.keys(assets).length ? { ...doc, assets } : doc, old = store.get('aside', null) || []; return old.some((x) => JSON.stringify(x) === JSON.stringify(one)) || store.set('aside', [...old, one]); }
/** What to open at the start: { doc or null, aside: buildings set aside, why, hold }. hold: it could not be moved aside, so nothing may be saved until the person has it. */
export function firstDoc(store, opens = () => {}) {
  const old = store.get('doc', null); let doc = null, why = '', hold = false;
  if (old) { try { doc = migrate(old); opens(doc); } catch (e) { doc = null; why = e instanceof OpError ? e.message : 'The saved copy is damaged'; hold = !setAside(store, old); } }
  return { doc, why, hold, aside: store.get('aside', null) || (hold ? [old] : []) };
}
