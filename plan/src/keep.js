// The plan on this device: when something in it would be missed, and where it is stored. The store takes an IndexedDB, so tests bring their own.
import { newProject, readProject } from './doc.js';

/** True when the plan holds something a person would miss: any area of their own, or a sample with anything changed in it. */
export function hasWork(p) {
  if (!p) return false; if (!p.base.sample) return true;
  const bare = (q) => { const { active, ...rest } = q; return JSON.stringify(rest, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((n) => [n, v[n]])) : v)); };
  return bare(p) !== bare(newProject(p.base));
}

/** put() resolves true only when the text is on disk. Nothing here throws: a private window simply keeps nothing, and says so. */
export function planStore(idb = globalThis.indexedDB) {
  const open = () => new Promise((ok, no) => { const r = idb.open('alloy-plan', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, f) => { const d = await open(); try { return await new Promise((ok, no) => { const t = d.transaction('p', mode), q = f(t.objectStore('p')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } };
  return {
    async put(v, key = 'last') { try { await run('readwrite', (s) => s.put(v, key)); return true; } catch { return false; } },
    async get(key = 'last') { try { return (await run('readonly', (s) => s.get(key))) ?? null; } catch { return null; } },
    async drop(key) { try { await run('readwrite', (s) => s.delete(key)); } catch { /* it stays until the next time */ } },
  };
}

/** Moves a saved plan aside, next to any that are there already, so that nothing is saved over it. False when it could not be stored. */
export async function setAside(store, text) { const old = (await store.get('aside')) || []; return old.includes(text) || store.put([...old, text], 'aside'); }
/** Lets one go. */
export async function dropAside(store, text) { const left = ((await store.get('aside')) || []).filter((t) => t !== text); return left.length ? store.put(left, 'aside') : store.drop('aside'); }

/**
 * What to open at the start: { plan or null, text, aside: the plans set aside, why, hold }. A saved plan that cannot be read is set aside before
 * anything is saved over it, and why says what is wrong with it. If that fails, hold is true: the page must not save until the person has it.
 */
export async function firstPlan(store, { fresh = false } = {}) {
  const text = await store.get(); let plan = null, why = '', hold = false;
  if (text) { try { plan = readProject(text); } catch (e) { why = e instanceof SyntaxError ? 'The saved copy is damaged.' : e.message; } }
  if (plan && fresh) { if (hasWork(plan)) why = 'This link starts with a sample.'; plan = null; }
  if (why) hold = !(await setAside(store, text));
  const aside = (await store.get('aside')) || (hold ? [text] : []); return { plan, text, aside, why, hold };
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
    async takeOver(text) { const theirs = await store.get(); if (theirs && theirs !== text && !(await setAside(store, theirs))) return false; tabs.start(); last = null; return (await this.save(text)) === 'kept'; },
  };
}
