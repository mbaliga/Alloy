// The native shell bridge (src/native.js), headless: a fake window.Capacitor stands in for the iOS / Android runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nativePlatform, saveNative, blobToBase64, statusBarFor, readyNative, safeName, mimeFor, backAction, mountBack } from './src/native.js';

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
