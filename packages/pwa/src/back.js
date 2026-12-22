// The Android back button. In an installed app it leaves the app when nothing is in the way, so an open sheet must take it first.
// Chrome's CloseWatcher does that without touching the page's history. Where it does not exist nothing changes (dialogs already close by themselves).

/** createBack({ win, isOpen, close }) -> { sync() }. Call sync() whenever a sheet opened or closed. */
export function createBack({ win = globalThis.window, isOpen, close }) {
  let watcher = null;
  function sync() {
    if (!win || typeof win.CloseWatcher !== 'function') return;
    const open = !!isOpen();
    if (open && !watcher) {
      try { watcher = new win.CloseWatcher(); } catch (_) { watcher = null; return; }
      const mine = watcher; mine.onclose = () => { if (watcher === mine) { watcher = null; close(); sync(); } };
    } else if (!open && watcher) { const w = watcher; watcher = null; w.destroy(); }
  }
  return { sync, get active() { return !!watcher; } };
}
