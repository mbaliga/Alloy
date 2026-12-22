// The native app shells (iOS, iPadOS, Android) are Capacitor wrappers around the same web build. This is the whole of the native surface:
//   - are we inside a shell? (window.Capacitor is injected by the native runtime; on the web it does not exist and nothing here runs)
//   - saving a file. A phone web view has no <a download>, so a file is written to the app's cache and handed to the system share sheet
//     (iOS: "Save to Files", AirDrop, Mail; Android: Save to Drive / Files, Share).
//   - the status bar follows the theme; the splash screen is dismissed when the app is ready.
// Plugins are reached through window.Capacitor.registerPlugin, so nothing from @capacitor/* is bundled into the web build; the web
// build stays identical for browsers. No network, no telemetry: the shell loads the bundled files, never a remote page.

/** 'ios' | 'android' when running inside a native shell, else null. */
export function nativePlatform(win = globalThis.window) {
  const C = win && win.Capacitor;
  try { return C && typeof C.isNativePlatform === 'function' && C.isNativePlatform() ? C.getPlatform() : null; } catch (_) { return null; }
}

const plugin = (win, name) => { const C = win.Capacitor; return C.registerPlugin ? C.registerPlugin(name) : C.Plugins && C.Plugins[name]; };

/** base64 of a Blob, in chunks so a big STEP or STL does not overflow the call stack. */
export async function blobToBase64(blob) {
  const u8 = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
const safeName = (n) => String(n || 'file').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);

/**
 * Write the file to the app cache and open the system share sheet. Resolves 'shared'; rejects with { cancelled: true } when the person
 * dismissed the sheet, and with the plugin's error otherwise.
 */
export async function saveNative(blob, name, win = globalThis.window) {
  const FS = plugin(win, 'Filesystem'), Share = plugin(win, 'Share'), file = safeName(name);
  const written = await FS.writeFile({ path: file, data: await blobToBase64(blob), directory: 'CACHE', recursive: true });
  try { await Share.share({ title: file, url: written.uri, dialogTitle: 'Save ' + file }); }
  catch (e) { if (/cancel|dismiss/i.test(String(e && (e.message || e.errorMessage || e)))) { const c = new Error('cancelled'); c.cancelled = true; throw c; } throw e; }
  return 'shared';
}

/** Status bar text follows the theme (light text on the dark ground); fire and forget, a missing plugin is not an error. */
export function statusBarFor(theme, win = globalThis.window) {
  if (!nativePlatform(win)) return;
  try { plugin(win, 'StatusBar').setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' }); } catch (_) { /* optional */ }
}

/** Mark the page as native (CSS can tell), and dismiss the splash screen. */
export function readyNative(win = globalThis.window) {
  const p = nativePlatform(win); if (!p) return null;
  win.document.body.classList.add('native', 'native-' + p);
  try { plugin(win, 'SplashScreen').hide(); } catch (_) { /* optional */ }
  return p;
}
