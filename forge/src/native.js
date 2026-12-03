// The native app shells (iOS, iPadOS, Android: Capacitor; Windows, macOS, Linux: Tauri 2, see desktop/) are wrappers around the same web build. This is the whole of the native surface:
//   - are we inside a shell? (window.Capacitor is injected by the native runtime; on the web it does not exist and nothing here runs)
//   - saving a file. A phone web view has no <a download>, so a file is written to the app's cache and handed to the system share sheet
//     (iOS: "Save to Files", AirDrop, Mail; Android: Save to Drive / Files, Share).
//   - the status bar follows the theme; the splash screen is dismissed when the app is ready.
// Plugins are reached through window.Capacitor.registerPlugin, so nothing from @capacitor/* is bundled into the web build; the web
// build stays identical for browsers. No network, no telemetry: the shell loads the bundled files, never a remote page.

// The desktop shell (Tauri 2, forge/desktop) injects window.__TAURI_INTERNALS__ (and window.__TAURI__ with withGlobalTauri). Its own commands
// are reached through invoke(); nothing from @tauri-apps/* is bundled into the web build.
const tauriInvoke = (win) => {
  const t = win && (win.__TAURI_INTERNALS__ || (win.__TAURI__ && win.__TAURI__.core));
  return t && typeof t.invoke === 'function' ? t.invoke.bind(t) : null;
};

/** 'ios' | 'android' (Capacitor) | 'desktop' (Tauri) when running inside a native shell, else null. */
export function nativePlatform(win = globalThis.window) {
  try {
    const C = win && win.Capacitor;
    if (C && typeof C.isNativePlatform === 'function' && C.isNativePlatform()) return C.getPlatform();
    return tauriInvoke(win) ? 'desktop' : null;
  } catch (_) { return null; }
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
  if (nativePlatform(win) === 'desktop') return saveDesktop(blob, name, win);
  const FS = plugin(win, 'Filesystem'), Share = plugin(win, 'Share'), file = safeName(name);
  const written = await FS.writeFile({ path: file, data: await blobToBase64(blob), directory: 'CACHE', recursive: true });
  try { await Share.share({ title: file, url: written.uri, dialogTitle: 'Save ' + file }); }
  catch (e) { if (/cancel|dismiss/i.test(String(e && (e.message || e.errorMessage || e)))) { const c = new Error('cancelled'); c.cancelled = true; throw c; } throw e; }
  return 'shared';
}

/**
 * Desktop (Tauri): a real "Save as" dialog, then the bytes are written where the person chose. The raw bytes go to the Rust command
 * `save_file` as the request body (no base64, no JSON), the file name as a header. Resolves 'saved'; rejects { cancelled: true } when the
 * dialog was dismissed.
 */
export async function saveDesktop(blob, name, win = globalThis.window) {
  const invoke = tauriInvoke(win); if (!invoke) throw new Error('not running in the desktop app');
  const file = safeName(name);
  const path = await invoke('save_file', new Uint8Array(await blob.arrayBuffer()), { headers: { 'x-file-name': encodeURIComponent(file) } });
  if (!path) { const c = new Error('cancelled'); c.cancelled = true; throw c; }
  return 'saved';
}

/** Files the OS handed to the desktop app (double-click, "Open with", a second launch): [{ name, bytes: Uint8Array }]. [] on the web. */
export async function takeLaunchFiles(win = globalThis.window) {
  const invoke = tauriInvoke(win); if (!invoke) return [];
  try { const list = await invoke('take_launch_files'); return (list || []).map((f) => ({ name: f.name, bytes: Uint8Array.from(f.bytes) })); } catch (_) { return []; }
}

/** Call fn when the desktop app is asked to open more files while running (second instance, macOS open event). Returns an unlisten, or null. */
export function onLaunchFiles(fn, win = globalThis.window) {
  const ev = win && win.__TAURI__ && win.__TAURI__.event; if (!ev || typeof ev.listen !== 'function') return null;
  let off = null, dead = false;
  Promise.resolve(ev.listen('alloy://open-files', () => fn())).then((u) => { if (dead) u(); else off = u; }, () => {});
  return () => { dead = true; if (off) off(); };
}

/** Status bar text follows the theme (light text on the dark ground); fire and forget, a missing plugin is not an error. */
export function statusBarFor(theme, win = globalThis.window) {
  const p = nativePlatform(win); if (!p) return;
  if (p === 'desktop') { try { tauriInvoke(win)('plugin:window|set_theme', { value: theme === 'light' ? 'light' : 'dark' }); } catch (_) { /* optional */ } return; }
  try { plugin(win, 'StatusBar').setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' }); } catch (_) { /* optional */ }
}

/** Mark the page as native (CSS can tell), and dismiss the splash screen. */
export function readyNative(win = globalThis.window) {
  const p = nativePlatform(win); if (!p) return null;
  win.document.body.classList.add('native', 'native-' + p);
  if (p === 'desktop') return p;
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
