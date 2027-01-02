// The building on this device: when something in it would be missed, and what happens to a saved one that cannot be opened. No page here.
import { emptyDoc, migrate, OpError } from './doc.js';
import { SAMPLES, sample } from './samples.js';

const flat = (d) => JSON.stringify({ ...d, uid: '', ...(Array.isArray(d?.rooms) ? { rooms: d.rooms.map(({ walls, ...r }) => r) } : {}) }, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((n) => [n, v[n]])) : v));
/** True when the building holds something a person would miss: anything but an empty page or a sample as it comes. Undo says nothing: it is empty after a reload. */
export function hasWork(doc) { if (!doc) return false; const it = flat(migrate(doc)); return ![emptyDoc(), ...Object.keys(SAMPLES).map((k) => sample(k))].some((d) => flat(migrate(d)) === it); }

/** Moves a saved building that cannot be opened aside, with the drawings it traces, next to any that are there. store: { get(k, d), set(k, v) true when kept }; own: the drawings this page holds itself, as Map(id -> drawing). */
export function setAside(store, doc, own = new Map()) { const assets = {}; for (const u of Array.isArray(doc?.underlays) ? doc.underlays : []) { const a = own.get(u?.asset) || store.get('asset.' + u?.asset, null); if (a) assets[u.asset] = a; } const one = Object.keys(assets).length ? { ...doc, assets } : doc, old = store.get('aside', null) || []; return old.some((x) => JSON.stringify(x) === JSON.stringify(one)) || store.set('aside', [...old, one]); }
// Two tabs with a building each and one place to save (packages/pwa/src/tabs.js finds out). Whichever one stays, the other is set aside first. Both give false when there is no room for that: then nothing has changed.
/** The building saved by the other tab stays: this tab's goes aside, if there is work in it. */
export function giveWay(store, doc, own) { return flat(store.get('doc', null)) === flat(doc) || !hasWork(doc) || setAside(store, doc, own); }
/** This tab's building stays: the saved one goes aside, and the drawings this one traces go back to where a reload looks for them. */
export function takeOver(store, doc, own) {
  const old = store.get('doc', null); let work = !!old; try { work = work && flat(old) !== flat(doc) && hasWork(old); } catch (_) { /* one this Build cannot read is kept too */ }
  if (work && !setAside(store, old)) return false; for (const [k, a] of own) store.set('asset.' + k, a); return true;
}
/** A building that is not saved over the other tab's yet is kept apart under this tab's mark, so that closing the tab loses nothing. It takes the place of the one this tab kept before. False when there is no room. */
export function keepApart(store, doc, own, tag) { if (!hasWork(doc)) return true; const had = store.get('aside', null) || [], rest = had.filter((x) => x?.apart !== tag), one = { ...doc, apart: tag }, assets = {}; for (const u of doc.underlays || []) { const a = own.get(u.asset) || store.get('asset.' + u.asset, null); if (a) assets[u.asset] = a; } if (Object.keys(assets).length) one.assets = assets; return store.set('aside', [...rest, one]); }
/** The person has chosen: what this tab kept apart is settled. */
export function dropApart(store, tag) { const had = store.get('aside', null) || [], rest = had.filter((x) => x?.apart !== tag); if (rest.length < had.length) store.set('aside', rest); }
/** What to open at the start: { doc or null, aside: buildings set aside, why, hold }. hold: it could not be moved aside, so nothing may be saved until the person has it. */
export function firstDoc(store, opens = () => {}) {
  const old = store.get('doc', null); let doc = null, why = '', hold = false;
  if (old) { try { doc = migrate(old); opens(doc); } catch (e) { doc = null; why = e instanceof OpError ? e.message : 'The saved copy is damaged'; hold = !setAside(store, old); } }
  return { doc, why, hold, aside: store.get('aside', null) || (hold ? [old] : []) };
}
