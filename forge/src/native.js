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
// Keeps the extension when a long name is cut: the share sheet and the Files app pick the app and the icon from it.
export function safeName(n) {
  const s = String(n || 'file').replace(/[\\/:*?"<>|]+/g, '_'); if (s.length <= 120) return s;
  const m = /\.[A-Za-z0-9]{1,8}$/.exec(s), ext = m ? m[0] : '';
  return s.slice(0, 120 - ext.length) + ext;
}

/** What each file Forge writes is, by extension (for the share sheet title and for tests; the OS reads the extension itself). */
export const MIME = {
  stl: 'model/stl', step: 'model/step', stp: 'model/step', '3mf': 'model/3mf', obj: 'model/obj', glb: 'model/gltf-binary',
  json: 'application/json', zip: 'application/zip', html: 'text/html', txt: 'text/plain', csv: 'text/csv', svg: 'image/svg+xml',
  png: 'image/png', alloy: 'application/json',
};
export const mimeFor = (name) => MIME[String(name || '').split('.').pop().toLowerCase()] || 'application/octet-stream';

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

/**
 * Android hardware / gesture back. Order: an open dialog, then an open sheet, then back to the Design tab, then minimise the app (never
 * exit: the project lives in memory and the app is not closed by a stray swipe). `ops` = { dialog(), sheet(), page() } each returns true
 * when it closed something. Needs the @capacitor/app plugin; without it the system default (finish) would apply.
 */
export function backAction(ops) {
  for (const k of ['dialog', 'sheet', 'page']) { try { if (ops[k] && ops[k]()) return k; } catch (_) { /* try the next */ } }
  return 'minimise';
}
export function mountBack(ops, win = globalThis.window) {
  if (nativePlatform(win) !== 'android') return null;
  try {
    const App = plugin(win, 'App');
    return App.addListener('backButton', () => { if (backAction(ops) === 'minimise') { try { App.minimizeApp(); } catch (_) { /* optional */ } } });
  } catch (_) { return null; }
}

/** The page may rotate freely on a tablet; on a phone nothing is forced. Kept as a function so a future lock is one place. */
export const orientationPolicy = () => 'any';
