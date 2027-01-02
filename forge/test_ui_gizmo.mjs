// The move and rotate gizmos (Playwright), part of `npm test`:
//   PLAYWRIGHT=/opt/node-tools/node_modules/playwright/index.mjs CHROME=/usr/bin/google-chrome node test_ui_gizmo.mjs
// Every selectable thing x both gizmo modes either gets a gizmo or says why in one line (#gzhint), never silence. Two scenes: the golden path
// (a synthetic board-in-case STEP, designed enclosure, the old clamp kept with keep_from) and a plain box project (vents, hole, boss, patterns,
// transforms, a split, a reference, locked / suppressed / hidden things). Drags go through the patched callbacks view.attachGizmo is given:
// they write typed ops / features and undo restores. A second drag while the first build is still running adds to the first. Desktop and phone (touch).
// SHOTS=<dir> saves screenshots of the gizmo on the clamp, the board, the Shell and a vents row in both modes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.log('SKIP test_ui_gizmo: Playwright is not available.'); process.exit(0); }
if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore' });
const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs');
R.setOC(await initOC());
const { syntheticCaseWithHookStep, KEEP_BOX_STEP } = await import('./tools/synth-case.mjs');
const { orientBox } = await import('../packages/core/src/assembly.js');
const step = Buffer.from(await syntheticCaseWithHookStep(R));
const dist = path.resolve('dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.alloyext': 'application/zip' };
const srv = http.createServer((q, s) => {
  const f = path.join(dist, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0);
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

// page side: select each object in each mode, record what view.attachGizmo got and what the hint says
const AUDIT = async (spec) => {
  const A = window.__af, S = A.S, v = A.view, out = [];
  if (!window.__gzPatched) { const oa = v.attachGizmo, od = v.detachGizmo; window.__gzLog = { att: null }; v.attachGizmo = (...a) => { window.__gzLog.att = { mode: a[2] }; window.__gzLast = a; return oa(...a); }; v.detachGizmo = (...a) => { window.__gzLog.att = null; return od(...a); }; window.__gzPatched = true; }
  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const o of spec) for (const mode of ['translate', 'rotate']) {
    S.sel = o.sel || null; S.selBody = o.body || null; S.asmSel = o.asm || null; S.gizmo = mode;
    window.__gzLog.att = null; v.detachGizmo(); A.refreshSel(); await settle();
    const hint = document.querySelector('#gzhint'), vis = hint && !hint.hidden && hint.offsetParent !== null;
    out.push({ kind: o.kind, name: o.name, mode, attached: window.__gzLog.att ? window.__gzLog.att.mode : null, hint: vis ? hint.querySelector('span').textContent.trim() : '', chip: vis && hint.querySelector('button') ? hint.querySelector('button').textContent : '' });
  }
  return out;
};
const table = (rows) => { const by = new Map(); for (const r of rows) { const k = r.kind + ' | ' + r.name; if (!by.has(k)) by.set(k, {}); by.get(k)[r.mode] = r.attached ? 'attached(' + r.attached + ')' + (r.hint ? ' + "' + r.hint + '"' : '') : r.hint ? 'hint "' + r.hint + '"' + (r.chip ? ' [' + r.chip + ']' : '') : 'SILENT'; } return [...by].map(([k, m]) => k.padEnd(60) + ' T: ' + String(m.translate).padEnd(40) + ' R: ' + m.rotate).join('\n'); };
const noSilence = (rows, label) => { const bad = rows.filter((r) => !r.attached && !r.hint); assert.deepEqual(bad.map((r) => `${r.kind}|${r.name}|${r.mode}`), [], label + ': every object x mode attaches or says why'); if (process.env.AUDIT) console.log(`=== ${label}\n` + table(rows)); };
const row = (rows, name, mode) => rows.find((r) => r.name === name && r.mode === mode);

const setup = async (phone) => {
  const errors = [], nets = [];
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}) });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => d.accept());
  page.on('request', (r) => { if (!r.url().startsWith(url) && !/^(data|blob):/.test(r.url())) nets.push(r.url()); });
  await page.goto(url + 'index.html?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
  return { ctx, page, errors, nets };
};
const idle = (page, t = 300000) => page.waitForFunction(() => { const A = window.__af; return !A.S.busy && !A.buildGate.isBuilding() && A.S.result && Object.values(A.S.result.status || {}).every((s) => s.ok !== false); }, null, { timeout: t });
const select = (page, o) => page.evaluate(async (o) => { const A = window.__af; A.S.sel = o.sel || null; A.S.selBody = o.body || null; A.S.asmSel = o.asm || null; A.S.gizmo = o.mode; window.__gzLast = null; A.view.detachGizmo(); A.refreshSel(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }, o);
// a drag the way the viewport reports it: live preview, then release
const drag = (page, dpos, drot) => page.evaluate(([dp, dr]) => { const [pos, rot, mode, , cbs] = window.__gzLast; const v = { pos: pos.map((x, i) => x + dp[i]), rot: rot.map((x, i) => x + dr[i]) }; cbs.change(v); cbs.end(v); return mode; }, [dpos, drot]);
const undo = (page) => page.evaluate(() => document.querySelector('#undo').click());
const bodyBox = (page, n) => page.evaluate((n) => { const b = [...window.__af.S.result.bodies, ...window.__af.S.result.refs].find((x) => x.name === n); return b && b.bbox; }, n);

async function golden(label, phone) {
  const { ctx, page, errors, nets } = await setup(phone);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${label}-${n}.png`) }); };
  await page.evaluate(() => { const A = window.__af; A.commit({ ...A.S.project, features: [], bodies: {} }); A.S.asmPending = true; });
  await page.setInputFiles('#file', { name: 'board-in-case.step', mimeType: 'application/step', buffer: step });
  await page.waitForSelector('#design-enc', { state: 'attached', timeout: 60000 });
  if (phone) { await page.waitForSelector('#reply [data-act="parts"]', { timeout: 30000 }); await page.tap('#reply [data-act="parts"]'); await page.waitForSelector('#design-enc', { timeout: 5000 }); } // a phone import leaves the sheet closed; the Parts chip opens it (round 15 Q7/Q10)
  await page.click('#design-enc'); await idle(page);
  const box = await page.evaluate(() => ({ M: Object.values(window.__af.S.project.assets)[0].orient, id: Object.keys(window.__af.S.project.assets)[0] }));
  const o = orientBox({ min: [KEEP_BOX_STEP[0], KEEP_BOX_STEP[2], KEEP_BOX_STEP[4]], max: [KEEP_BOX_STEP[1], KEEP_BOX_STEP[3], KEEP_BOX_STEP[5]] }, box.M);
  const kb = [o.min[0], o.max[0], o.min[1], o.max[1], o.min[2], o.max[2]].map((v) => Math.round(v * 10) / 10);
  await page.evaluate(({ kb, asset }) => { const A = window.__af; A.commit(A.applyOps(A.S.project, [{ op: 'keep_from', asset, part: 'CASE_TOP', box: kb }], { actor: 'ai' }).project); }, { kb, asset: box.id });
  await idle(page);
  const spec = await page.evaluate(() => { const A = window.__af, P = A.S.project, sp = [];
    for (const f of P.features) sp.push({ kind: 'feature:' + f.type + (f.locked ? ' (locked)' : ''), name: f.name, sel: f.id });
    for (const b of [...A.S.result.bodies, ...A.S.result.refs]) sp.push({ kind: 'body' + (b.ghost ? ' (ghost)' : ''), name: b.name, body: b.name });
    const id = Object.keys(P.assets)[0]; P.assets[id].parts.forEach((p, i) => sp.push({ kind: 'part tag=' + (p.tag || '-'), name: p.name, asm: { id, i } }));
    return sp; });
  let rows = await page.evaluate(AUDIT, spec);
  // variants: a hidden part, a locked part, a locked Shell
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)), id = Object.keys(P.assets)[0]; P.assets[id].parts[2].hidden = true; P.assets[id].parts[3].locked = true; A.commit(P); });
  await idle(page);
  const pv = spec.filter((x) => x.asm && (x.asm.i === 2 || x.asm.i === 3)).map((x) => ({ ...x, kind: x.kind + (x.asm.i === 2 ? ' HIDDEN' : ' LOCKED'), name: x.name + (x.asm.i === 2 ? ' (hidden)' : ' (locked)') }));
  rows = rows.concat(await page.evaluate(AUDIT, pv));
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.bodies = { ...(P.bodies || {}), Shell: { ...((P.bodies || {}).Shell || {}), locked: true } }; A.commit(P); });
  await idle(page);
  rows = rows.concat(await page.evaluate(AUDIT, [{ kind: 'body LOCKED', name: 'Shell (locked)', body: 'Shell' }, { kind: 'feature:enclosure body-locked', name: 'PCB enclosure (body locked)', sel: spec.find((x) => x.kind === 'feature:enclosure').sel }]));
  await page.evaluate(() => { const A = window.__af, P = JSON.parse(JSON.stringify(A.S.project)); P.bodies.Shell.locked = false; P.assets[Object.keys(P.assets)[0]].parts[2].hidden = false; P.assets[Object.keys(P.assets)[0]].parts[3].locked = false; A.commit(P); });
  await idle(page);
  noSilence(rows, label + ' golden path');
  // what each case says
  for (const m of ['translate', 'rotate']) {
    assert.equal(row(rows, 'Shell', m).attached, m, 'the Shell body gets both gizmos');
    assert.equal(row(rows, 'PCB enclosure', m).attached, m, 'the enclosure has no position: its body (Shell) takes the gizmo');
    assert.match(row(rows, 'PCB enclosure', m).hint, /body Shell/);
    for (const n of ['BOARD', 'CASE_TOP', 'CASE_BOTTOM', 'M3_NUT_1']) { const r = rows.find((x) => x.kind.startsWith('part') && x.name === n && x.mode === m); if (n === 'BOARD' && m === 'rotate') assert.match(r.hint, /The parts sit on the board, so it is moved, not turned/); else assert.equal(r.attached, m, `${n} (an assembly part) gets the ${m} gizmo`); }
    assert.match(row(rows, 'Kept from CASE_TOP', m).hint, /^Locked: unlock to/); assert.equal(row(rows, 'Kept from CASE_TOP', m).chip, 'Unlock');
    assert.match(row(rows, 'M3_NUT_1 (hidden)'.replace('M3_NUT_1', spec.find((x) => x.asm && x.asm.i === 2).name), m).hint, /^Hidden: show it to/);
    assert.match(rows.find((r) => r.name.endsWith('(locked)') && r.kind.startsWith('part') && r.mode === m).hint, /^Locked: unlock to/);
    assert.match(row(rows, 'Shell (locked)', m).hint, /^Locked: unlock to/);
    assert.match(row(rows, 'PCB enclosure (body locked)', m).hint, /is locked: unlock to|Locked: unlock to/);
    assert.match(rows.find((r) => r.kind === 'body (ghost)' && r.mode === m).hint, /^Reference only/);
  }
  // the one tap: Unlock on the clamp's feature
  const kf = spec.find((x) => x.kind.startsWith('feature:keep_from'));
  await select(page, { sel: kf.sel, mode: 'translate' });
  await page.click('#gzhint button'); await idle(page);
  assert.equal(await page.evaluate((id) => window.__af.S.project.features.find((f) => f.id === id).locked, kf.sel), false, 'the chip lifted the user\'s own lock');
  assert.equal(await page.evaluate(() => !!window.__gzLast), true, 'and the gizmo attached');
  await undo(page); await idle(page);
  assert.equal(await page.evaluate((id) => window.__af.S.project.features.find((f) => f.id === id).locked, kf.sel), true, 'undo locks it again');
  // the gizmo on the Shell: drag, a second drag while the build is still running adds to the first, undo restores
  const n0 = await page.evaluate(() => window.__af.S.project.features.length), b0 = await bodyBox(page, 'Shell');
  await select(page, { body: 'Shell', mode: 'translate' }); await shot('shell-move');
  assert.equal(await drag(page, [5, 0, 0], [0, 0, 0]), 'translate');
  assert.equal(await page.evaluate(() => window.__af.buildGate.isBuilding()), true, 'the build of the first drag is running');
  assert.equal(await page.evaluate(() => !!window.__gzLast && window.__af.S.project.features.filter((f) => f.type === 'transform' && f.body === 'Shell').length), 1);
  // the body shows at its new place at once, while the exact build is still running (not only when it lands)
  const sh1 = await page.evaluate(() => window.__af.view.bodyShift('Shell'));
  assert.ok(sh1 && Math.abs(sh1[0] - 5) < 0.01 && Math.abs(sh1[1]) < 0.01, 'the Shell is drawn 5 mm along x straight after the drag: ' + JSON.stringify(sh1));
  await drag(page, [3, 0, 0], [0, 0, 0]);
  const sh2 = await page.evaluate(() => window.__af.view.bodyShift('Shell'));
  assert.ok(sh2 && Math.abs(sh2[0] - 8) < 0.01, 'a second drag before the build lands shows the total, 8 mm: ' + JSON.stringify(sh2));
  const tf = await page.evaluate(() => window.__af.S.project.features.filter((f) => f.type === 'transform' && f.body === 'Shell').map((f) => f.offset));
  assert.deepEqual(tf, [['8', '0', '0']], 'the second drag added to the first instead of being lost or double counted');
  await idle(page);
  assert.equal(await page.evaluate(() => window.__af.view.bodyPreviewCount()), 0, 'the stand-in shift is dropped once the real build has landed');
  const b1 = await bodyBox(page, 'Shell'); assert.ok(Math.abs(b1.min[0] - b0.min[0] - 8) < 0.05, 'the Shell moved 8 mm: ' + (b1.min[0] - b0.min[0]));
  await undo(page); await undo(page); await idle(page);
  assert.equal(await page.evaluate(() => window.__af.S.project.features.length), n0, 'undo restores');
  // a rotate drag on the Shell (about its own centre), then undo
  await select(page, { body: 'Shell', mode: 'rotate' }); await shot('shell-rotate');
  assert.equal(await drag(page, [0, 0, 0], [0, 0, 30]), 'rotate');
  assert.deepEqual(await page.evaluate(() => { const f = window.__af.S.project.features.filter((f) => f.type === 'transform' && f.mode === 'rotate' && f.body === 'Shell')[0]; return f && f.angles; }), ['0', '0', '30']);
  await idle(page); await undo(page); await idle(page);
  // an assembly part, both modes: move_part and the new rotate_part, live preview then release, undo
  const ci = await page.evaluate(() => { const A = window.__af, P = A.S.project, id = Object.keys(P.assets)[0]; return { id, i: P.assets[id].parts.findIndex((p) => p.name === 'CASE_TOP') }; });
  await select(page, { asm: ci, mode: 'translate' }); await shot('clamp-move');
  const pb0 = await page.evaluate((i) => window.__af.view.asmInfo()[0].partBoxes[i], ci.i);
  await drag(page, [2, 0, 0], [0, 0, 0]); await idle(page);
  assert.deepEqual(await page.evaluate(({ id, i }) => window.__af.S.project.assets[id].parts[i].offset, ci), [2, 0, 0]);
  await undo(page); await idle(page);
  await select(page, { asm: ci, mode: 'rotate' }); await shot('clamp-rotate');
  assert.equal(await page.evaluate(() => window.__gzLast[2]), 'rotate');
  await page.evaluate(() => { const [pos, rot, , , cbs] = window.__gzLast; window.__gzV = { pos, rot: [rot[0], rot[1], rot[2] + 90] }; cbs.change(window.__gzV); });
  const pbL = await page.evaluate((i) => window.__af.view.asmInfo()[0].partBoxes[i], ci.i);
  const dim = (b) => b.max.map((v, k) => +(v - b.min[k]).toFixed(1));
  assert.notDeepEqual(dim(pbL), dim(pb0), 'the live preview turns the part');
  await page.evaluate(() => window.__gzLast[4].end(window.__gzV)); await idle(page);
  assert.deepEqual(await page.evaluate(({ id, i }) => window.__af.S.project.assets[id].parts[i].rot, ci), [0, 0, 90], 'rotate_part wrote the angles');
  await undo(page); await idle(page);
  assert.equal(await page.evaluate(({ id, i }) => window.__af.S.project.assets[id].parts[i].rot, ci), undefined, 'undo restores');
  assert.deepEqual(dim(await page.evaluate((i) => window.__af.view.asmInfo()[0].partBoxes[i], ci.i)), dim(pb0), 'and the preview is back');
  await select(page, { asm: { id: ci.id, i: 0 }, mode: 'translate' }); await shot('board-move');
  await select(page, { asm: { id: ci.id, i: 0 }, mode: 'rotate' }); await shot('board-rotate');
  // a vents row
  const vf = spec.find((x) => x.name === 'Vents'); await select(page, { sel: vf.sel, mode: 'translate' }); await shot('vents-move'); await select(page, { sel: vf.sel, mode: 'rotate' }); await shot('vents-rotate');
  await select(page, { sel: kf.sel, mode: 'rotate' }); await shot('hint-locked-clamp');
  if (phone) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'no sideways page scroll with the hint');
    const hb = await page.evaluate(() => { const b = document.querySelector('#gzhint button').getBoundingClientRect(); return [b.width, b.height]; });
    assert.ok(hb[1] >= 43.5, 'the hint\'s chip is a 44 px target on a phone: ' + hb);
  }
  assert.deepEqual(errors, [], label + ' no page errors: ' + errors.join(' | ')); assert.deepEqual(nets, [], 'nothing left the browser');
  await ctx.close();
}

async function plain(label, phone) {
  const { ctx, page, errors, nets } = await setup(phone);
  await page.evaluate(() => { const A = window.__af, F = (type, o) => ({ op: 'add_feature', feature: { type, ...o } });
    const r = A.applyOps({ ...A.S.project, features: [], bodies: {} }, [
      F('box', { name: 'Base', body: 'Base', size: ['60', '40', '10'], pos: ['0', '0', '5'] }),
      F('slot', { name: 'Vent row', body: 'Base', op: 'cut', pos: ['0', '0', '10'], pat: 'linear', patN: '4', patD: ['0', '6', '0'] }),
      F('hole', { name: 'Hole', body: 'Base', pos: ['10', '0', '10'] }), F('standoff', { name: 'Boss', body: 'Base', pos: ['-10', '0', '10'] }),
      F('cylinder', { name: 'Post', body: 'Post', pos: ['30', '30', '0'], rot: ['0', '0', '0'] }), F('sphere', { name: 'Ball', body: 'Ball', pos: ['-30', '30', '5'] }),
      F('shell_box', { name: 'Lid', body: 'Lid', pos: ['0', '-40', '0'] }),
      F('box', { name: 'Mirrored', body: 'Mir', size: ['5', '5', '5'], pos: ['20', '-20', '5'], mirror: 'x', pat: 'polar', patN: '3' }),
      F('transform', { name: 'Move Post', body: 'Post', mode: 'move', offset: ['1', '0', '0'] }), F('transform', { name: 'Rotate Ball', body: 'Ball', mode: 'rotate', angles: ['0', '0', '10'], center: ['-30', '30', '5'] }),
      F('transform', { name: 'Scale Base', body: 'Base', mode: 'scale', factor: ['1', '1', '1'] }), F('split', { name: 'Split Lid', body: 'Lid', axis: 'z', offset: '5', keep: 'below', other: 'LidTop' }),
      F('box', { name: 'Ghost box', body: 'Ghost', op: 'ref', size: ['5', '5', '5'], pos: ['0', '50', '2'] }),
      F('box', { name: 'Locked box', body: 'LockedF', size: ['5', '5', '5'], pos: ['40', '0', '2'] }), F('box', { name: 'Suppressed box', body: 'Supp', size: ['5', '5', '5'], pos: ['45', '0', '2'], suppressed: true }),
      F('box', { name: 'Body-locked box', body: 'LB', size: ['5', '5', '5'], pos: ['50', '0', '2'] }), F('box', { name: 'Hidden-body box', body: 'HB', size: ['5', '5', '5'], pos: ['55', '0', '2'] }),
    ], { actor: 'user' }).project;
    r.features.find((f) => f.name === 'Locked box').locked = true; r.bodies = { LB: { locked: true }, HB: { hidden: true } }; A.commit(r); });
  await idle(page, 120000);
  const spec = await page.evaluate(() => { const A = window.__af, sp = [];
    for (const f of A.S.project.features) sp.push({ kind: 'feature:' + f.type + (f.mode ? '/' + f.mode : ''), name: f.name, sel: f.id });
    for (const b of [...A.S.result.bodies, ...A.S.result.refs]) sp.push({ kind: 'body' + (b.ghost ? ' (ghost)' : ''), name: b.name, body: b.name });
    sp.push({ kind: 'body (hidden)', name: 'HB', body: 'HB' }); return sp; });
  const rows = await page.evaluate(AUDIT, spec); noSilence(rows, label + ' plain project');
  const at = (n, m, kind = 'feature') => rows.find((r) => r.name === n && r.mode === m && r.kind.startsWith(kind));
  for (const m of ['translate', 'rotate']) for (const n of ['Base', 'Vent row', 'Post', 'Ball', 'Lid', 'Mirrored', 'Move Post', 'Rotate Ball', 'Scale Base', 'Split Lid', 'Hole', 'Boss', 'Ghost box']) assert.equal(at(n, m).attached, m, `${n}: ${m} attaches`);
  assert.match(at('Hole', 'rotate').hint, /Rotates body Base/, 'a hole has a position but no rotation: Rotate turns its body, and says so');
  assert.match(at('Scale Base', 'translate').hint, /Moves body Base/);
  assert.match(at('Locked box', 'translate').hint, /^Locked: unlock to move/); assert.match(at('Suppressed box', 'rotate').hint, /^Hidden: show it/);
  assert.match(at('Body-locked box', 'translate').hint, /^Body LB is locked/); assert.match(at('Hidden-body box', 'translate').hint, /^Hidden: show it/);
  assert.match(at('Ghost box', 'translate', 'body').hint, /^Reference only/);
  // a hole in Rotate mode: the drag appends a rotate step to its body; undo restores
  const hole = spec.find((x) => x.name === 'Hole'), n0 = await page.evaluate(() => window.__af.S.project.features.length);
  await select(page, { sel: hole.sel, mode: 'rotate' }); await drag(page, [0, 0, 0], [0, 0, 45]);
  assert.deepEqual(await page.evaluate(() => { const f = window.__af.S.project.features.at(-1); return [f.type, f.mode, f.body, f.angles]; }), ['transform', 'rotate', 'Base', ['0', '0', '45']]);
  await idle(page, 120000); await undo(page); await idle(page, 120000);
  assert.equal(await page.evaluate(() => window.__af.S.project.features.length), n0, 'undo restores');
  // the vents row (pos and rot): its own position changes, no transform is added
  const vr = spec.find((x) => x.name === 'Vent row'); await select(page, { sel: vr.sel, mode: 'translate' }); await drag(page, [4, 0, 0], [0, 0, 0]);
  assert.deepEqual(await page.evaluate((id) => [window.__af.S.project.features.length, window.__af.S.project.features.find((f) => f.id === id).pos], vr.sel), [n0, ['4', '0', '10']]);
  await idle(page, 120000); await undo(page);
  // Show on a suppressed feature
  await select(page, { sel: spec.find((x) => x.name === 'Suppressed box').sel, mode: 'translate' }); await page.click('#gzhint button'); await idle(page, 120000);
  assert.equal(await page.evaluate(() => window.__af.S.project.features.find((f) => f.name === 'Suppressed box').suppressed), false);
  assert.deepEqual(errors, [], label + ' no page errors: ' + errors.join(' | ')); assert.deepEqual(nets, [], 'nothing left the browser');
  await ctx.close();
}
await plain('desktop', false);
await golden('desktop', false);
await plain('phone', true);
await golden('phone', true);
await browser.close(); srv.close();
console.log('ok test_ui_gizmo: every object x mode attaches or says why; drags write typed steps and undo restores; a second drag during a build adds; desktop and phone');
