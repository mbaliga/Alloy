// Two tabs of one app save to the same place. Without this the tab that saves last wins, and what the other one saved is gone without a word.
// Every save leaves a stamp in localStorage, which all tabs of the app share; a tab that finds a stamp it does not know must not save until
// the person has chosen. No DOM, no text: the app owns the question and what becomes of the copy that gives way.
//
//   const tabs = createTabs(store);         store: { get(k), set(k, v) } over localStorage
//   tabs.start();                           just before the saved work is read, and again once this tab has taken over
//   if (tabs.clear()) { save(); tabs.wrote(); } else ask();
//   tabs.watch(window, ask);                asks as soon as another tab saves, or when this one is looked at again

export function createTabs(store, key = 'tab') {
  const read = () => { try { return store.get(key) ?? null; } catch (_) { return null; } };
  let seen = read(), n = 0; const me = Math.random().toString(36).slice(2, 10);
  const clear = () => read() === seen;
  return {
    start() { seen = read(); },
    /** True when no other tab has saved since this one last read or saved. A browser that blocks storage has nothing to save over: true. */
    clear,
    wrote() { try { store.set(key, me + '.' + ++n); } catch (_) { /* blocked */ } seen = read(); },
    watch(win, stale) {
      const look = () => { if (!clear()) stale(); };
      win.addEventListener('storage', look); win.addEventListener('pageshow', look); win.addEventListener('focus', look);
      return () => { for (const e of ['storage', 'pageshow', 'focus']) win.removeEventListener(e, look); };
    },
  };
}
