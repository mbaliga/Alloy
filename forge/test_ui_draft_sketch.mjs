// Browser test (Playwright): sketches sent from Alloy Draft. An .alloy-sketch file (as Draft's File > Forge writes it: a rounded
// rectangle, a closed path with one corner rounded as a true arc, and an open path) is opened through Forge's own file input:
//   - the sketches join the project beside what is there, on the XY plane, in one undo step;
//   - extruded, the rounded corner is a true arc: the volume matches the exact area, not a chamfer or a polygon;
//   - no page errors and no requests beyond the app.
//   PLAYWRIGHT=... node test_ui_draft_sketch.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_draft_sketch: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], nets = [];
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(url).origin && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps({ ...A.S.project, features: [], bodies: {} }, [{ op: 'add_feature', feature: { type: 'box', name: 'Base', body: 'Base' } }], { actor: 'user' }).project); });
const built = () => page.waitForFunction(() => window.__af.S.result && !window.__af.buildGate.isBuilding(), null, { timeout: 120000 });
await built();

// what Draft writes for a 100 x 60 frame (y up, origin at its lower left corner); the 0.4142 bulge is a quarter circle turning left
const BULGE = Math.tan(Math.PI / 8).toFixed(4);
const file = { format: 'alloy-sketch', version: 1, units: 'mm', name: 'Check', origin: 'lower left', sketches: [
  { name: 'Plate', shape: 'rounded_rect', w: '50', h: '30', r: '4', cx: '35', cy: '35' },
  { name: 'Tab', shape: 'points', closed: 'closed', pts: [['0', '0'], ['20', '0'], ['20', '15', BULGE], ['15', '20'], ['0', '20']] },
  { name: 'Rail', shape: 'points', closed: 'open', pts: [['10', '10'], ['52', '10', BULGE], ['60', '18'], ['60', '40']] },
] };
const undo0 = await page.evaluate(() => window.__af.S.undo.length);
await page.setInputFiles('#file', { name: 'check.alloy-sketch', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
await page.waitForFunction(() => window.__af.S.project.features.length === 4, null, { timeout: 15000 }); await built();
let st = await page.evaluate(() => { const A = window.__af, F = A.S.project.features; return { names: F.map((f) => f.name), types: F.map((f) => f.type), planes: F.slice(1).map((f) => f.plane), undo: A.S.undo.length, ok: Object.values(A.S.result.status).every((s) => s.ok) }; });
assert.deepEqual(st.names, ['Base', 'Plate', 'Tab', 'Rail'], 'the sketches join the project beside what is there');
assert.deepEqual(st.types, ['box', 'sketch', 'sketch', 'sketch']); assert.deepEqual(st.planes, ['xy', 'xy', 'xy']);
assert.equal(st.undo, undo0 + 1, 'one undo step'); assert.ok(st.ok, 'every sketch builds');

// extrude two profiles: the volumes match the exact areas, so the rounded corner arrived as an arc
await page.evaluate(() => { const A = window.__af; A.commit(A.applyOps(A.S.project, [
  { op: 'add_feature', feature: { type: 'extrude', name: 'Plate solid', body: 'Plate solid', profile: 'Plate', mode: 'blind', dist: '5' } },
  { op: 'add_feature', feature: { type: 'extrude', name: 'Tab solid', body: 'Tab solid', profile: 'Tab', mode: 'blind', dist: '2' } },
], { actor: 'user' }).project); });
await built();
st = await page.evaluate(() => { const R = window.__af.S.result; return { ok: Object.values(R.status).every((s) => s.ok), vol: Object.fromEntries(R.bodies.map((b) => [b.name, b.volume])) }; });
assert.ok(st.ok, 'both extrudes build');
const near = (got, want, what) => assert.ok(Math.abs(got - want) / want < 0.003, `${what}: ${got} is not ${want}`);
near(st.vol['Plate solid'], (50 * 30 - (4 - Math.PI) * 16) * 5, 'rounded rectangle 50 x 30, r 4, 5 thick');
near(st.vol['Tab solid'], (400 - 25 + Math.PI * 25 / 4) * 2, 'square 20 with one corner rounded r 5, 2 thick (a chamfer would be 775)');

assert.deepEqual(errors, [], 'no page errors'); assert.deepEqual(nets, [], 'no requests beyond the app');
console.log('ok test_ui_draft_sketch: 3 sketches opened beside the project, arcs kept (volumes within 0.3 % of exact)');
await browser.close(); srv.close();
