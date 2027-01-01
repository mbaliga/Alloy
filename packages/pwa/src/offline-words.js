// Plain words for the offline copy, the install state and where the person's work is kept. Pure functions, no DOM, so they run in Node tests.
// app: the name people see ("Forge"). holds: what the offline copy contains, as a plural subject ("The kernel, STEP reader and analyses").

const mb = (n) => Math.max(1, Math.round((n || 0) / 1e6)); // decimal MB, the figure a download or a file list shows

/**
 * The words for the offline state, one source for every place that shows it.
 * state: { phase: 'native'|'unsupported'|'checking'|'saving'|'ready'|'incomplete'|'error', done, total, bytes, error: 'quota'|'network'|'mismatch'|null, secure, update }
 * -> { icon, line, detail, tone: 'ok'|'busy'|'warn'|'off', save: boolean, check: boolean }
 */
export function describeOffline(st, { app = 'Forge', holds = 'The kernel, STEP reader and analyses', installed = false } = {}) {
  const done = st.done || 0, total = st.total || 0;
  const ONLINE_FIRST = 'The first visit has to be online.' + (installed ? '' : ' A browser may clear stored data (Safari after about 7 days); Check offline confirms every file is here.'); // an app on the Home Screen is exempt from Safari's 7 days
  switch (st.phase) {
    case 'native': return { icon: 'hard-drive', line: 'Works offline: built into this app', detail: `${holds} are stored in the app.`, tone: 'ok', save: false, check: false };
    case 'unsupported': return { icon: 'cloud-off', line: 'Offline: not available here', detail: st.protocol === 'file:' ? `Opened from a file: browsers cannot keep it offline. Open ${app} over https once, or install the app.` : st.secure === false ? 'This address is plain http. Browsers keep sites offline only over https or localhost. Everything else works while connected.' : 'This browser cannot keep files offline. Everything else works while connected.', tone: 'off', save: false, check: false };
    case 'saving': return { icon: 'hard-drive-download', line: 'Not ready yet: stay online until this finishes', detail: `Saved ${done} of ${total || '…'} files. It runs in the background and you can keep working, but closing the page or losing the connection stops it. ${ONLINE_FIRST}`, tone: 'busy', save: false, check: false };
    case 'ready': return { icon: 'hard-drive', line: `Ready offline: ${done || total} files, ${mb(st.bytes)} MB`, detail: `${holds} are stored on this device. Nothing is sent when you use them. ${ONLINE_FIRST}`, tone: 'ok', save: true, check: true };
    case 'incomplete': return { icon: 'triangle-alert', line: `Not ready yet: ${done} of ${total} files saved`, detail: 'Some files are missing from this device (the browser may have cleared them). Connect and press Try again.', tone: 'warn', save: true, check: true };
    case 'error': return st.error === 'quota'
      ? { icon: 'triangle-alert', line: 'Not ready yet: not enough storage', detail: `This device has no room for the ${mb(st.bytes)} MB. Free some space, then press Try again.`, tone: 'warn', save: true, check: false }
      : st.error === 'mismatch'
        ? { icon: 'triangle-alert', line: 'Not ready yet: saving stopped', detail: 'The network sent something other than the app. Sign in to this Wi-Fi if it asks, then press Try again.', tone: 'warn', save: true, check: false }
        : { icon: 'triangle-alert', line: 'Not ready yet: saving stopped', detail: 'The connection dropped before it finished. Stay online and press Try again.', tone: 'warn', save: true, check: false };
    default: return { icon: 'hard-drive', line: 'Offline: checking…', detail: 'Looking at what is saved on this device.', tone: 'busy', save: false, check: false };
  }
}

/** What the browser's storage promise means, in plain words (null when unknown, or when the app is installed on an iPhone or iPad, where it adds nothing). */
export function describePersist(st, { installed = false } = {}) {
  if (st.persisted === true) return 'Kept: your browser has agreed not to clear it when space runs low.';
  const again = st.phase === 'ready' ? 'Save again' : 'Try again'; // the button's own words (the app's offline card)
  if (st.persisted === false && (st.phase === 'ready' || st.phase === 'incomplete')) return installed ? `Not guaranteed: it may be cleared when this device runs out of space. ${again} restores it.` : `Not guaranteed: a browser may clear it (Safari after about 7 days). Check offline finds gaps; ${again} restores them.`;
  return null;
}
/** The result of "Check offline now", in plain words. */
export function describeCheck(c) {
  if (!c) return null;
  if (c.silent) return 'Could not check: the offline worker did not answer. Reload the page and try again.';
  if (c.ok) return `Checked just now: all ${c.total} files are on this device.`;
  return c.total ? `Checked just now: ${c.total - c.done} of ${c.total} files are missing. Connect and press Try again.` : 'Checked just now: nothing is saved yet. Stay online until it finishes.';
}

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/**
 * Where the person's work is and what would delete it. keep: createKeep().state; platform: detectPlatform(); installed: this is the installed app.
 * -> { line, detail, file, tone: 'ok'|'warn' }   file: whether a copy exists outside the browser
 */
export function describeWork(keep, { platform, installed = false, app = 'Forge' }) {
  const file = !keep.fileAt ? 'No file copy yet.' : keep.changed ? `Changed since the file copy of ${day(keep.fileAt)}.` : `File copy saved ${day(keep.fileAt)}.`;
  if (keep.error === 'quota') return { line: 'Not saved: this device is full', detail: 'Save a project file now, then free some space.', file, tone: 'warn' };
  if (keep.error) return { line: 'Not saved: this browser blocks storage', detail: 'Save a project file to keep your work.', file, tone: 'warn' };
  if (platform.apple && installed) return { line: 'Saved in this app', detail: 'Deleting the app from the Home Screen deletes it too.', file, tone: 'ok' };
  if (platform.apple) return { line: 'Saved in this browser only', detail: `${platform.browser === 'safari' ? 'Safari' : 'The browser'} deletes it after 7 days without a visit. Install ${app} or save a project file.`, file, tone: 'warn' };
  return { line: 'Saved on this device', detail: 'Clearing site data in the browser deletes it.', file, tone: 'ok' };
}
