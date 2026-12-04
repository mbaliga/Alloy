// Is the model still building? A design or an edit commits typed ops at once and the B-rep kernel builds the solid in a Worker, which can take
// half a minute the first time. Anything that needs the finished solid (the NEXT chips: heat, airflow, refine) must not run on the old board
// in that window, and must never silently do nothing. The gate counts builds in flight (start on every scheduled rebuild, done when a result
// lands) and lets an action wait for the next landing. Pure and DOM-free so it is unit tested headless (test_labels.mjs).

export function createBuildGate() {
  let pending = 0, startedAt = 0, seq = 0;
  const waiters = [], subs = new Set();
  const notify = () => { for (const f of [...subs]) { try { f(api.state()); } catch (_) { /* a listener never stops the build */ } } };
  const api = {
    /** A rebuild was scheduled (a commit, an undo, a template). Safe to call many times: the newest build wins. */
    start() { if (!pending) startedAt = Date.now(); pending = 1; seq++; notify(); },
    /** A build landed (or failed): everything waiting can go. */
    done() { const was = pending; pending = 0; const ws = waiters.splice(0); for (const w of ws) w.resolve(true); if (was) notify(); },
    isBuilding() { return !!pending; },
    state() { return { building: !!pending, seconds: pending ? (Date.now() - startedAt) / 1000 : 0, seq }; },
    /** Resolves true when no build is in flight (at once if none is), or false if cancelled. */
    whenReady() { return pending ? new Promise((resolve) => waiters.push({ resolve })) : Promise.resolve(true); },
    /** Cancel what is waiting (the person changed their mind): resolves it false. */
    cancelWaiting() { const ws = waiters.splice(0); for (const w of ws) w.resolve(false); },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
  };
  return api;
}

/**
 * One queued action behind the gate. `queue(key, fn)` runs `fn` when the build lands; a later queue() replaces the earlier one (the earlier
 * is reported through onDrop so its chip can say so instead of vanishing). Returns a promise for fn's result, or false if replaced/cancelled.
 */
export function createActionQueue(gate, { onChange } = {}) {
  let cur = null;
  const set = (v) => { cur = v; if (onChange) onChange(cur ? cur.key : null); };
  return {
    get key() { return cur ? cur.key : null; },
    queue(key, fn) {
      if (cur) { const old = cur; old.dropped = true; }
      const mine = { key, dropped: false }; set(mine);
      return gate.whenReady().then(async (ok) => {
        if (cur !== mine) return false;
        set(null);
        if (!ok || mine.dropped) return false;
        return fn();
      });
    },
    cancel() { if (cur) { cur.dropped = true; set(null); } },
  };
}
