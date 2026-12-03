// The native shell bridge (src/native.js), headless: a fake window.Capacitor stands in for the iOS / Android runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nativePlatform, saveNative, saveDesktop, takeLaunchFiles, onLaunchFiles, blobToBase64, statusBarFor, readyNative, safeName, mimeFor, backAction, mountBack } from './src/native.js';

const fake = (platform = 'ios', over = {}) => {
  const calls = [];
  const plugins = {
    Filesystem: { writeFile: async (o) => { calls.push(['writeFile', o]); return { uri: 'file:///cache/' + o.path }; } },
    Share: { share: async (o) => { calls.push(['share', o]); if (over.shareError) throw new Error(over.shareError); } },
    StatusBar: { setStyle: (o) => { calls.push(['setStyle', o]); } },
    SplashScreen: { hide: () => { calls.push(['hide']); } },
  };
  const cls = new Set();
  const win = { Capacitor: { isNativePlatform: () => platform != null, getPlatform: () => platform, registerPlugin: (n) => plugins[n] }, document: { body: { classList: { add: (...c) => c.forEach((x) => cls.add(x)) } } } };
  return { win, calls, cls };
};

test('on the web nothing is native and nothing runs', async () => {
  assert.equal(nativePlatform({}), null); assert.equal(nativePlatform(undefined), null);
  assert.equal(nativePlatform({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }), null);
  statusBarFor('dark', {}); assert.equal(readyNative({ document: {} }), null);
});

test('the shell is recognised: ios, android', () => {
  assert.equal(nativePlatform(fake('ios').win), 'ios'); assert.equal(nativePlatform(fake('android').win), 'android');
});

test('base64 of binary bytes, including a file bigger than one chunk, round-trips', async () => {
  const u8 = new Uint8Array(100000); for (let i = 0; i < u8.length; i++) u8[i] = (i * 31 + 7) & 255;
  const b64 = await blobToBase64(new Blob([u8]));
  assert.deepEqual(new Uint8Array(Buffer.from(b64, 'base64')), u8);
});

test('saving writes the file to the cache and opens the share sheet with that file', async () => {
  const { win, calls } = fake('ios');
  const r = await saveNative(new Blob(['solid x\nendsolid x\n']), 'my enclosure/v2:final.stl', win);
  assert.equal(r, 'shared');
  const [w, s] = calls;
  assert.equal(w[0], 'writeFile'); assert.equal(w[1].directory, 'CACHE'); assert.equal(w[1].path, 'my enclosure_v2_final.stl', 'unsafe characters are replaced');
  assert.equal(Buffer.from(w[1].data, 'base64').toString(), 'solid x\nendsolid x\n');
  assert.equal(s[0], 'share'); assert.equal(s[1].url, 'file:///cache/my enclosure_v2_final.stl'); assert.match(s[1].dialogTitle, /final\.stl/);
});

test('dismissing the share sheet is a cancel, any other failure is passed on', async () => {
  await assert.rejects(saveNative(new Blob(['x']), 'a.stl', fake('android', { shareError: 'Share canceled' }).win), (e) => e.cancelled === true);
  await assert.rejects(saveNative(new Blob(['x']), 'a.stl', fake('android', { shareError: 'disk full' }).win), (e) => !e.cancelled && /disk full/.test(e.message));
});

test('the status bar follows the theme; ready marks the page and hides the splash screen', () => {
  const { win, calls, cls } = fake('ios');
  statusBarFor('light', win); statusBarFor('dark', win);
  assert.deepEqual(calls.filter((c) => c[0] === 'setStyle').map((c) => c[1].style), ['LIGHT', 'DARK']);
  assert.equal(readyNative(win), 'ios'); assert.ok(cls.has('native') && cls.has('native-ios')); assert.ok(calls.some((c) => c[0] === 'hide'));
});

test('every file Forge writes has a type, including the report and the print plate', () => {
  assert.equal(mimeFor('Report.html'), 'text/html'); assert.equal(mimeFor('plate.3mf'), 'model/3mf'); assert.equal(mimeFor('a.STEP'), 'model/step');
  assert.equal(mimeFor('a.stl'), 'model/stl'); assert.equal(mimeFor('p.json'), 'application/json'); assert.equal(mimeFor('x.unknown'), 'application/octet-stream');
});

test('a long name is cut without losing its extension', () => {
  const n = safeName('a'.repeat(300) + '.3mf'); assert.equal(n.length, 120); assert.ok(n.endsWith('.3mf'));
  assert.equal(safeName('Report.html'), 'Report.html');
});

test('the report and the 3MF go through the same cache + share path as the STL', async () => {
  for (const name of ['enclosure-report.html', 'enclosure-plate.3mf']) {
    const { win, calls } = fake('android'); await saveNative(new Blob(['x']), name, win);
    assert.equal(calls[0][1].path, name); assert.equal(calls[1][1].url, 'file:///cache/' + name);
  }
});

test('back button order: dialog, sheet, tab, then minimise', () => {
  const log = []; const mk = (k, open) => () => { if (open.v) { open.v = false; log.push(k); return true; } return false; };
  const o = { d: { v: true }, s: { v: true }, p: { v: true } };
  const ops = { dialog: mk('dialog', o.d), sheet: mk('sheet', o.s), page: mk('page', o.p) };
  assert.deepEqual([1, 2, 3, 4].map(() => backAction(ops)), ['dialog', 'sheet', 'page', 'minimise']);
  assert.equal(backAction({ dialog: () => { throw new Error('x'); }, sheet: () => true }), 'sheet', 'a failing step does not trap the button');
});

test('mountBack is android-only and minimises when nothing is left to close', () => {
  assert.equal(mountBack({}, fake('ios').win), null); assert.equal(mountBack({}, {}), null);
  let cb, min = 0; const f = fake('android'); const reg = f.win.Capacitor.registerPlugin;
  f.win.Capacitor.registerPlugin = (n) => n === 'App' ? { addListener: (e, fn) => { assert.equal(e, 'backButton'); cb = fn; return 1; }, minimizeApp: () => { min++; } } : reg(n);
  mountBack({ dialog: () => false, sheet: () => false, page: () => false }, f.win); cb(); assert.equal(min, 1);
  let closed = 0; mountBack({ sheet: () => { closed++; return true; } }, f.win); cb(); assert.equal(closed, 1); assert.equal(min, 1, 'closing a sheet does not minimise');
});

// ── desktop shell (Tauri 2): a fake __TAURI_INTERNALS__.invoke stands in for the Rust side ──
const tauri = (over = {}) => {
  const calls = [], cls = new Set();
  const invoke = async (cmd, args, opts) => { calls.push([cmd, args, opts]); if (over[cmd]) return over[cmd](args, opts); return null; };
  const listeners = {};
  const win = { __TAURI_INTERNALS__: { invoke }, __TAURI__: { event: { listen: async (n, f) => { listeners[n] = f; return () => { delete listeners[n]; }; } } }, document: { body: { classList: { add: (...c) => c.forEach((x) => cls.add(x)) } } } };
  return { win, calls, cls, listeners };
};

test('desktop: the Tauri runtime is recognised, a plain window or a Capacitor one is not', () => {
  assert.equal(nativePlatform(tauri().win), 'desktop');
  assert.equal(nativePlatform({ __TAURI__: { core: { invoke() {} } } }), 'desktop');
  assert.equal(nativePlatform({ __TAURI__: {} }), null, 'no invoke, no shell');
  assert.equal(nativePlatform({}), null);
  assert.equal(nativePlatform(fake('android').win), 'android');
});

test('desktop: saving sends the raw bytes and the file name to the save dialog command', async () => {
  const t = tauri({ save_file: () => '/home/me/enc.stl' });
  assert.equal(await saveNative(new Blob(['solid x\n']), 'my enclosure/v2:final.stl', t.win), 'saved');
  const [cmd, body, opts] = t.calls[0];
  assert.equal(cmd, 'save_file'); assert.ok(body instanceof Uint8Array); assert.equal(Buffer.from(body).toString(), 'solid x\n');
  assert.equal(decodeURIComponent(opts.headers['x-file-name']), 'my enclosure_v2_final.stl');
});

test('desktop: closing the dialog is a cancel; a failure is passed on; outside the shell saveDesktop refuses (the page then uses the browser download)', async () => {
  await assert.rejects(saveDesktop(new Blob(['x']), 'a.stl', tauri({ save_file: () => null }).win), (e) => e.cancelled === true);
  await assert.rejects(saveDesktop(new Blob(['x']), 'a.stl', tauri({ save_file: () => { throw new Error('disk full'); } }).win), (e) => !e.cancelled && /disk full/.test(e.message));
  await assert.rejects(saveDesktop(new Blob(['x']), 'a.stl', {}), /not running in the desktop app/);
  assert.equal(nativePlatform({}), null, 'main.js only calls saveNative when nativePlatform() is set: on the web the <a download> path runs');
});

test('desktop: files the OS opened come back as bytes; on the web there are none', async () => {
  const t = tauri({ take_launch_files: () => [{ name: 'part.step', bytes: [1, 2, 3] }] });
  const [f] = await takeLaunchFiles(t.win); assert.equal(f.name, 'part.step'); assert.deepEqual([...f.bytes], [1, 2, 3]);
  assert.deepEqual(await takeLaunchFiles({}), []);
  assert.deepEqual(await takeLaunchFiles(tauri({ take_launch_files: () => { throw new Error('x'); } }).win), []);
});

test('desktop: a second launch event reaches the page; the theme goes to the window; ready marks the page and needs no splash plugin', async () => {
  const t = tauri(); let n = 0;
  const off = onLaunchFiles(() => n++, t.win); await new Promise((r) => setTimeout(r, 0));
  t.listeners['alloy://open-files'](); assert.equal(n, 1); off(); assert.equal(t.listeners['alloy://open-files'], undefined);
  assert.equal(onLaunchFiles(() => {}, {}), null);
  statusBarFor('light', t.win); statusBarFor('dark', t.win);
  assert.deepEqual(t.calls.filter((c) => c[0] === 'plugin:window|set_theme').map((c) => c[1].value), ['light', 'dark']);
  assert.equal(readyNative(t.win), 'desktop'); assert.ok(t.cls.has('native') && t.cls.has('native-desktop'));
});
