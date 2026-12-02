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

const mb = (n) => Math.max(1, Math.round((n || 0) / 1048576));

/**
 * The words for the offline state, one source for the header icon, the popover and the Settings row.
 * state: { phase: 'native'|'unsupported'|'checking'|'saving'|'ready'|'incomplete'|'error', done, total, bytes, error: 'quota'|'network'|null, secure, update }
 * -> { icon, line, detail, tone: 'ok'|'busy'|'warn'|'off', save: boolean }
 */
export function describeOffline(st) {
  const done = st.done || 0, total = st.total || 0;
  switch (st.phase) {
    case 'native': return { icon: 'hard-drive', line: 'Works offline: built into this app', detail: 'Everything is stored in the app: the 3D kernel, the STEP reader and every analysis.', tone: 'ok', save: false };
    case 'unsupported': return { icon: 'cloud-off', line: 'Works offline: not available in this browser', detail: st.secure === false ? 'Open Forge over https to keep it on this device.' : 'This browser cannot keep files for offline use. Everything else works while you are connected.', tone: 'off', save: false };
    case 'saving': return { icon: 'hard-drive-download', line: `Saving for offline use: ${done} of ${total || '…'} files`, detail: 'Keep this page open until it finishes. It runs in the background; you can keep working.', tone: 'busy', save: false };
    case 'ready': return { icon: 'hard-drive', line: `Works offline: ready (${mb(st.bytes)} MB)`, detail: 'Everything is stored on this device: the 3D kernel, the STEP reader and every analysis. Nothing is downloaded or sent when you use them.', tone: 'ok', save: true };
    case 'incomplete': return { icon: 'triangle-alert', line: `Works offline: ${done} of ${total} files saved`, detail: 'Some files are missing from this device. Connect and press Save again.', tone: 'warn', save: true };
    case 'error': return st.error === 'quota'
      ? { icon: 'triangle-alert', line: 'Works offline: not enough storage', detail: `This device has no room for the ${mb(st.bytes)} MB. Free some space, then press Save again.`, tone: 'warn', save: true }
      : { icon: 'triangle-alert', line: 'Works offline: could not save everything', detail: 'The connection dropped before it finished. Press Save again when you are online.', tone: 'warn', save: true };
    default: return { icon: 'hard-drive', line: 'Works offline: checking…', detail: 'Looking at what is saved on this device.', tone: 'busy', save: false };
  }
}
