// The picture tool without a browser: its options, the pieces in the log and back, the round over the scenes, and that what each scene runs
// in the page needs nothing from outside the page. Whether a scene reaches its screen is seen only online.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import vm from 'node:vm';
import { APPS, DEVICES, PIECE, readArgs, readLog, serve, shotLines, walk, wanted } from './page-pictures.mjs';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
/** Something that can be read, called and looped over in any way a page's objects are. */
const anything = new Proxy(function any() {}, { get: (_, k) => (k === Symbol.iterator ? function* none() {} : k === Symbol.toPrimitive ? () => 1 : anything), apply: () => anything, construct: () => anything, set: () => true, has: () => true });
/** A browser that says yes to everything. What a scene runs in the page is run alone, so a name it does not carry with it is found. */
function yes({ locked = () => false, run = true } = {}) {
  const log = { opened: [], closed: 0, routes: [] };
  const inPage = async (f, a) => { if (!run) return [10, 10]; try { const r = vm.runInNewContext(typeof f === 'string' ? f : `(${f})(a)`, { a, window: anything, document: anything, innerWidth: 1440, innerHeight: 900, getComputedStyle: () => anything }); if (typeof r?.then === 'function' && r !== anything) await r; } catch (e) { if (e.name === 'ReferenceError') throw e; } return [10, 10]; };
  const locator = (sel) => ({ first() { return this; }, waitFor: async () => { if (locked(sel)) throw new Error(`locator.waitFor: Timeout 15000ms exceeded.\nCall log:\n  waiting for ${sel}`); }, click: async () => {}, tap: async () => {}, isVisible: async () => true, evaluate: async () => {} });
  const newContext = async (o) => { log.opened.push(o); return { setDefaultTimeout() {}, addInitScript: async () => {}, route: async (m, h) => { log.routes.push([m, h]); }, close: async () => { log.closed++; }, newCDPSession: async () => ({ send: async () => {} }), newPage: async () => ({ on() {}, goto: async () => {}, evaluate: inPage, waitForFunction: inPage, waitForTimeout: async () => {}, locator, fill: async () => {}, viewportSize: () => o.viewport, screenshot: async () => JPEG, keyboard: { press: async () => {} }, mouse: { move: async () => {}, down: async () => {}, up: async () => {}, click: async () => {} }, touchscreen: { tap: async () => {} } }) }; };
  return { newContext, log };
}
const round = async (o) => { const lines = [], n = await walk({ url: 'http://localhost:1/', settle: 0, say: (l) => lines.push(l), ...o }); return { n, lines, names: lines.filter((l) => l.startsWith('SHOT')).map((l) => l.split(' ')[1]) }; };

test('options are read, and a wrong one is named', () => {
  assert.deepEqual(readArgs(['--app', 'plan', '--dist', 'plan/dist', '--only', 'phone dark']), { app: 'plan', dist: 'plan/dist', only: 'phone dark' }); assert.equal(readArgs(['--app', 'forge', '--dist', 'd', '--only', '']).only, '');
  assert.throws(() => readArgs(['--app', 'slicer', '--dist', 'd']), /forge, plan, alloy-build, draft/); assert.throws(() => readArgs(['--app', 'plan']), /--dist/); assert.throws(() => readArgs(['--shots', 'x']), /"--shots" is not an option/); assert.throws(() => readArgs(['--app']), /needs a value/); assert.throws(() => readArgs(['--from', 'log']), /--out/);
});
test('--only takes all words of a group, and any group', () => {
  const n = 'forge-phone-dark-settings'; for (const [only, is] of [['', true], ['phone', true], ['phone dark', true], ['phone light', false], ['tablet, settings', true], [' , ', true], ['Settings', true]]) assert.equal(wanted(only, n), is, only);
});
test('a picture goes into the log in numbered pieces and comes back whole, past the times a log puts in front', () => {
  const big = Buffer.from(Array.from({ length: 100000 }, (_, i) => (i * 31) % 251)), lines = shotLines('plan-phone-dark-start', big), stamp = (l) => `2027-01-01T10:00:00.1234567Z ${l}`;
  assert.equal(lines.length, 3); assert.ok(lines.every((l) => l.split(' ')[3].length <= PIECE)); assert.match(lines[1], /^SHOT plan-phone-dark-start 2\/3 \S+$/); assert.match(shotLines('a', JPEG)[0], /^SHOT a 1\/1 \S+$/); assert.equal(shotLines('a', Buffer.alloc(45000)).length, 1, 'exactly one full piece');
  const { shots, broken } = readLog([stamp('##[group]Run node page-pictures.mjs'), ...lines.map(stamp), stamp('MISS a-b why'), stamp(shotLines('small', JPEG)[0]), stamp('SHOT half 2/2 AAAA')].join('\r\n'));
  assert.deepEqual(shots.get('plan-phone-dark-start'), big); assert.deepEqual(shots.get('small'), JPEG); assert.deepEqual(broken, ['half']);
});
test('each scene is shown per device and theme, and one that fails or hangs does not stop the rest', async () => {
  const b = yes(), app = { home: 'dark', page: '', keep: () => ({}), walks: [
    { open: async () => {}, scenes: [{ name: 'first', both: true, tablet: true, go: () => {} }, { name: 'broken', go: () => { throw new Error('the card is\nnot there\nat all'); } }, { name: 'stuck', ms: 20, go: () => new Promise(() => {}) }, { name: 'after', on: 'phone', go: async () => {} }] },
    { open: async () => { throw new Error('no answer'); }, scenes: [{ name: 'never', on: 'desktop', go: () => {} }, { name: 'nor', on: 'desktop', go: () => {} }] }] }, { n, lines, names } = await round({ name: 'forge', app, browser: b });
  assert.deepEqual(names.filter((x) => !/missed$/.test(x)), ['forge-desktop-dark-first', 'forge-desktop-light-first', 'forge-phone-dark-first', 'forge-phone-dark-after', 'forge-phone-light-first', 'forge-tablet-dark-first']);
  assert.deepEqual(lines.filter((l) => /^MISS forge-desktop/.test(l)), ['MISS forge-desktop-dark-broken the card is not there', 'MISS forge-desktop-dark-stuck not there after 0 s', 'MISS forge-desktop-dark-never no answer', 'MISS forge-desktop-dark-nor its page did not open']);
  assert.ok(names.includes('forge-desktop-dark-broken-missed'), 'how far it got is shown'); assert.deepEqual(n, { shots: 6, missed: 6 }); assert.equal(lines.at(-1), 'DONE forge: 6 pictures, 6 missed'); assert.equal(b.log.opened.length, b.log.closed, 'every page is closed');
  assert.equal(b.log.opened.filter((o) => o.viewport === DEVICES.phone.viewport).length, 3, 'a page that hung is opened afresh');
  const some = await round({ name: 'forge', app, browser: yes(), only: 'phone first' }); assert.deepEqual(some.names, ['forge-phone-dark-first', 'forge-phone-light-first']);
});
test('a scene whose control never shows is missed with the reason', async () => { const { lines } = await round({ name: 'plan', browser: yes({ locked: (s) => s === '#dlg[open]' }), only: 'desktop light settings' }); assert.match(lines[0], /^MISS plan-desktop-light-settings locator\.waitFor: Timeout 15000ms exceeded\. Call log:$/); });
for (const name of Object.keys(APPS)) test(`${name}: every scene runs to its end, with nothing taken from outside the page`, async () => {
  const b = yes(), { n, lines } = await round({ name, browser: b }), all = APPS[name].walks.flatMap((w) => w.scenes), names = all.map((s) => s.name); // the stand-in page finds the same things everywhere, so this is about the script and not the app
  assert.equal(new Set(names).size, names.length, 'names are used once'); assert.ok(names.every((x) => /^[\w-]+$/.test(x))); assert.equal(all.filter((s) => s.tablet).length, 2); assert.deepEqual(lines.filter((l) => l.startsWith('MISS') && !/the heat analysis says/.test(l)), []); assert.ok(n.shots > 40, String(n.shots));
});
test('the stand-in servers of Plan answer in the shape Plan reads', async () => {
  const b = yes(); await round({ name: 'plan', browser: b, only: 'desktop light start' }); const ask = async (url, body = '') => { const h = b.log.routes.filter(([m]) => m instanceof RegExp && m.test(url)).at(-1)[1]; let out; await h({ request: () => ({ url: () => url, postData: () => body }), fulfill: (o) => { out = o; } }); return out; };
  const tile = await ask('https://tiles.openfreemap.org/planet/v1/14/11762/7387.pbf'); assert.ok(Buffer.isBuffer(tile.body) && tile.body.length > 20); assert.match((await ask('https://tiles.openfreemap.org/planet')).body, /tiles/);
  assert.ok(JSON.parse((await ask('https://overpass.private.coffee/api/interpreter', 'data=way')).body).elements.length > 400); assert.deepEqual([...(await ask('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/5881/3693.png')).body.subarray(1, 4)], [80, 78, 71]);
  const [stop, no] = b.log.routes.find(([m]) => typeof m === 'function'); assert.equal(stop(new URL('https://example.com/a')), true); assert.equal(stop(new URL('http://localhost:1/app.js')), false); let cut = 0; await no({ abort: () => { cut++; } }); assert.equal(cut, 1);
});
test('a built app is served as a host does, and nothing beside it', async () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-')), dist = path.join(top, 'dist'); fs.mkdirSync(dist); fs.writeFileSync(path.join(dist, 'index.html'), '<p>hello'); fs.writeFileSync(path.join(dist, 'a.wasm'), 'w'); fs.writeFileSync(path.join(top, 'secret'), 's');
  const { srv, url } = await serve(dist); try { const get = (u) => fetch(url + u), home = await get('?start=box'); assert.equal(await home.text(), '<p>hello'); assert.match(home.headers.get('content-type'), /html/); assert.equal((await get('a.wasm')).headers.get('content-type'), 'application/wasm'); assert.equal((await get('..%2fsecret')).status, 404); assert.equal((await get('none')).status, 404); } finally { srv.closeAllConnections(); srv.close(); fs.rmSync(top, { recursive: true }); }
  await assert.rejects(serve(top), /build the app first/);
});
