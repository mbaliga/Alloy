// Plain words for the offline layer. Pure functions, no DOM, so they run in Node tests and inside the kernel client.

/** What a person sees when a file the app loads on first use (the 3D kernel, the STEP reader, an analysis) cannot be fetched. */
export const NEEDS_FILE = 'This needs a file that is not saved on this device yet. Connect once and it will be kept.';

const FETCHY = /NetworkError|Failed to fetch|Load failed|fetch failed|ERR_INTERNET|ERR_NETWORK|ERR_FAILED|prepare wasm|importScripts|Could not load the STEP reader/i;
/** True when an error looks like a file that could not be fetched (as opposed to a real error in the file or the design). */
export const isFetchFailure = (e) => FETCHY.test(String((e && e.message) || e || ''));
/** The message to show for an error from a loading step: the plain sentence for a failed fetch, the error's own words otherwise. */
export const friendly = (e) => (isFetchFailure(e) ? NEEDS_FILE : String((e && e.message) || e || ''));

/**
 * If the last build produced nothing because the kernel failed, a sentence that says so (and that the change is still in the design and
 * undoable); otherwise null. `S.result.fatal` is set by main.js when the kernel throws. A prompt must never read as a success then.
 */
export function kernelNote(S) {
  const fatal = S && S.result && S.result.fatal; if (!fatal) return null;
  const why = friendly(String(fatal).replace(/^OCCT kernel:\s*/i, ''));
  return `The design could not be built, so nothing new is on screen. ${why} Your request is still in the design: Undo takes it out.`;
}

const mb = (n) => Math.max(1, Math.round((n || 0) / 1e6)); // decimal MB, the figure a download or a file list shows

/**
 * The words for the offline state, one source for the header icon, the popover and the Settings row.
 * state: { phase: 'native'|'unsupported'|'checking'|'saving'|'ready'|'incomplete'|'error', done, total, bytes, error: 'quota'|'network'|null, secure, update }
 * -> { icon, line, detail, tone: 'ok'|'busy'|'warn'|'off', save: boolean }
 */
export function describeOffline(st) {
  const done = st.done || 0, total = st.total || 0;
  const ONLINE_FIRST = 'The first visit has to be online. A browser may clear stored data on its own (Safari after about 7 days unused): press Check offline now to confirm every file is still here.';
  switch (st.phase) {
    case 'native': return { icon: 'hard-drive', line: 'Works offline: built into this app', detail: 'The kernel, STEP reader and analyses are stored in the app.', tone: 'ok', save: false, check: false };
    case 'unsupported': return { icon: 'cloud-off', line: 'Offline: not available here', detail: st.protocol === 'file:' ? 'Opened from a file: browsers cannot keep it offline. Open Forge over https once, or install the app.' : st.secure === false ? 'This address is plain http. Browsers keep sites offline only over https or localhost. Everything else works while connected.' : 'This browser cannot keep files offline. Everything else works while connected.', tone: 'off', save: false, check: false };
    case 'saving': return { icon: 'hard-drive-download', line: 'Not ready yet: stay online until this finishes', detail: `Saved ${done} of ${total || '…'} files. It runs in the background and you can keep working, but closing the page or losing the connection stops it. ${ONLINE_FIRST}`, tone: 'busy', save: false, check: false };
    case 'ready': return { icon: 'hard-drive', line: `Ready offline: ${done || total} files, ${mb(st.bytes)} MB`, detail: `The kernel, STEP reader and analyses are stored on this device. Nothing is sent when you use them. ${ONLINE_FIRST}`, tone: 'ok', save: true, check: true };
    case 'incomplete': return { icon: 'triangle-alert', line: `Not ready yet: ${done} of ${total} files saved`, detail: 'Some files are missing from this device (the browser may have cleared them). Connect and press Try again.', tone: 'warn', save: true, check: true };
    case 'error': return st.error === 'quota'
      ? { icon: 'triangle-alert', line: 'Not ready yet: not enough storage', detail: `This device has no room for the ${mb(st.bytes)} MB. Free some space, then press Try again.`, tone: 'warn', save: true, check: false }
      : { icon: 'triangle-alert', line: 'Not ready yet: saving stopped', detail: 'The connection dropped before it finished. Stay online and press Try again.', tone: 'warn', save: true, check: false };
    default: return { icon: 'hard-drive', line: 'Offline: checking…', detail: 'Looking at what is saved on this device.', tone: 'busy', save: false, check: false };
  }
}

/** What the browser's storage promise means, in plain words (null when unknown). */
export function describePersist(st) {
  if (st.persisted === true) return 'Kept: your browser has agreed not to clear it when space runs low.';
  if (st.persisted === false && (st.phase === 'ready' || st.phase === 'incomplete')) return 'Not guaranteed: a browser may clear it (Safari after about 7 days). Check offline now finds gaps; Try again restores them.';
  return null;
}
/** The result of "Check offline now", in plain words. */
export function describeCheck(c) {
  if (!c) return null;
  if (c.silent) return 'Could not check: the offline worker did not answer. Reload the page and try again.';
  if (c.ok) return `Checked just now: all ${c.total} files are on this device.`;
  return c.total ? `Checked just now: ${c.total - c.done} of ${c.total} files are missing. Connect and press Try again.` : 'Checked just now: nothing is saved yet. Stay online until it finishes.';
}
