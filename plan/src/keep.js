// The plan on this device: when something in it would be missed, and where it is stored. The store takes an IndexedDB, so tests bring their own.
import { newProject, readProject } from './doc.js';
import { vetSteps } from './vet.js';

/** True when the plan holds something a person would miss: any area of their own, or a sample with anything changed in it. */
export function hasWork(p) {
  if (!p) return false; if (!p.base.sample || p.base.ground?.surveys?.length || p.base.source?.more?.length) return true; // a survey and added buildings are in the map itself
  const bare = (q) => { const { active, ...rest } = q; return JSON.stringify(rest, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((n) => [n, v[n]])) : v)); };
  return bare(p) !== bare(newProject(p.base));
}

const GOOD = new WeakSet(); // maps that are known to open again
/** The text to save, or null for a plan that could not be opened again: that one must never take the place of a good one. The map is looked through once, the rest every time. */
export function savable(p) { try { const text = JSON.stringify(p), { base, ...rest } = p; if (GOOD.has(base)) vetSteps(JSON.parse(JSON.stringify(rest))); else { readProject(text); GOOD.add(base); } return text; } catch { return null; } }

/** put() resolves true only when the text is on disk, and a browser that stores nothing at all has no plan. get() throws when it cannot read: that is not the same as finding nothing. */
export function planStore(idb = globalThis.indexedDB) {
  const open = () => new Promise((ok, no) => { const r = idb.open('alloy-plan', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, f) => { const d = await open(); try { return await new Promise((ok, no) => { const t = d.transaction('p', mode), q = f(t.objectStore('p')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } };
  return {
    async put(v, key = 'last') { try { await run('readwrite', (s) => s.put(v, key)); return true; } catch { return false; } },
    async get(key = 'last') { return idb ? (await run('readonly', (s) => s.get(key))) ?? null : null; },
    async drop(key) { try { await run('readwrite', (s) => s.delete(key)); } catch { /* it stays until the next time */ } },
  };
}

/** Moves a saved plan aside, next to any that are there already, so that nothing is saved over it. False when it could not be stored. */
export async function setAside(store, text) { let old; try { old = (await store.get('aside')) || []; } catch { return false; } return old.includes(text) || store.put([...old, text], 'aside'); }
/** Lets one go. */
export async function dropAside(store, text) { let old; try { old = (await store.get('aside')) || []; } catch { return false; } const left = old.filter((t) => t !== text); return left.length ? store.put(left, 'aside') : store.drop('aside'); }

/**
 * What to open at the start: { plan or null, text, aside: the plans set aside, why, hold }. A saved plan that cannot be read is set aside before
 * anything is saved over it, and why says what is wrong with it. If that fails, hold is 'aside': the page must not save until the person has it.
 * When the store cannot be read, hold is 'read': there may be a plan in it, so nothing may be saved until it has been read or let go.
 */
export async function firstPlan(store, { fresh = false } = {}) {
  let text, plan = null, why = '', hold = ''; try { text = await store.get(); } catch { return { plan, text: null, aside: [], why: 'This browser could not read the plan saved on this device.', hold: 'read' }; }
  if (text) { try { plan = readProject(text); } catch (e) { why = e instanceof SyntaxError ? 'The saved copy is damaged.' : e.message; } }
  if (plan && fresh) { if (hasWork(plan)) why = 'This link starts with a sample.'; plan = null; }
  if (why && !(await setAside(store, text))) hold = 'aside';
  let aside = []; try { aside = (await store.get('aside')) || []; } catch { /* they are still there the next time */ } if (hold && !aside.includes(text)) aside = [...aside, text]; return { plan, text, aside, why, hold };
}

/**
 * One saved plan, several tabs. tabs is createTabs() of packages/pwa. A tab saves only while nobody else has; once another tab has saved,
 * it is behind and saves nothing until the person has said which plan stays, and the other one is set aside first.
 */
export function keeper(store, tabs) {
  let last = null;
  return {
    /** The plan as it was read: saving it again unchanged would only make the other tabs ask. */
    loaded(text) { last = text; }, behind: () => !tabs.clear(),
    /** 'kept', 'same' (nothing new), 'behind' (another tab has saved) or 'lost' (this browser keeps nothing). */
    async save(text) { if (!tabs.clear()) return 'behind'; if (text === last) return 'same'; if (!(await store.put(text))) return 'lost'; tabs.wrote(); last = text; return 'kept'; },
    /** Before the newer plan is opened: this tab's plan goes aside. False when it could not be stored, and then nothing may be reloaded. */
    async giveWay(plan) { return !hasWork(plan) || setAside(store, JSON.stringify(plan)); },
    /** This tab's plan stays: what the other one saved goes aside, then this one is saved. */
    async takeOver(text) { let theirs; try { theirs = await store.get(); } catch { return false; } if (theirs && theirs !== text && !(await setAside(store, theirs))) return false; tabs.start(); last = null; return (await this.save(text)) === 'kept'; },
  };
}
