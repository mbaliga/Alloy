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
