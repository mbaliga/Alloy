// Saving a file the app made. Browsers save it quietly with <a download>. An app opened from an iPhone or iPad Home Screen has no download
// list: there the link replaces the app with a preview that has no way back (WebKit bug 290847). So on those the system share sheet is used
// (Save to Files, AirDrop, Mail). The sheet only opens from a tap, and a long export outlives the tap that started it; then `askTap` shows
// a button and the sheet opens from that.
import { detectPlatform } from './platform.js';

/** True where <a download> must not be used. */
export const needsShareSheet = (platform) => platform.apple && platform.standalone;

/**
 * Save `blob` as `name`. askTap(name, go) must show a button that calls go() on a tap and resolve with what go() returned, or null when closed.
 * Resolves 'saved' (handed to the browser's downloads), 'shared' (the share sheet took it) or 'cancelled'; rejects when it could not be saved.
 */
export async function saveFile(blob, name, { win = globalThis.window, platform = detectPlatform(win), askTap = null } = {}) {
  const nav = win.navigator;
  if (needsShareSheet(platform) && nav.share && nav.canShare) {
    const file = new win.File([blob], name, { type: blob.type || 'application/octet-stream' });
    if (nav.canShare({ files: [file] })) {
      const share = async () => { try { await nav.share({ files: [file] }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; throw e; } };
      try { return await share(); }
      catch (e) {
        if (!(e && e.name === 'NotAllowedError') || !askTap) throw e; // the tap is too long ago
        return (await askTap(name, share)) || 'cancelled';
      }
    }
  }
  const doc = win.document, a = doc.createElement('a'), url = win.URL.createObjectURL(blob);
  a.href = url; a.download = name; a.hidden = true; doc.body.append(a); a.click(); a.remove();
  win.setTimeout(() => win.URL.revokeObjectURL(url), 60000); // Safari asks before it downloads: the address must outlive the question
  return 'saved';
}
