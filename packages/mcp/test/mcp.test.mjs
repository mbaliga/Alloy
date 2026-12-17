// CORE-2 end to end: the MCP server started as a child process and driven over stdio the way Claude Code drives it, on the real
// B-rep kernel and a synthetic STEP board made in code (never a real or owner-supplied model). It reads the board, designs the
// enclosure with a typed op, builds, checks and exports it, with nothing on stdout but protocol. Then it is attacked: bad JSON,
// unknown tools and methods, invalid and user-only ops, a locked feature, paths outside the root and through links.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync, mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forgeDepUrl } from '../src/forge-deps.mjs';
import { syntheticAssemblyStep } from '../../../forge/tools/synth-assembly.mjs';
import { startServer } from './client.mjs';

let work, outside, boardBytes;
before(async () => {
  const R = await import(forgeDepUrl('replicad')), initOC = (await import(forgeDepUrl('replicad-opencascadejs'))).default;
  R.setOC(await initOC());
  boardBytes = await syntheticAssemblyStep(R);
  work = mkdtempSync(join(tmpdir(), 'alloy-mcp-'));
  outside = mkdtempSync(join(tmpdir(), 'alloy-mcp-outside-'));
  writeFileSync(join(work, 'board.step'), boardBytes);
  writeFileSync(join(work, 'junk.step'), 'this is not a STEP file');
  writeFileSync(join(work, 'board.txt'), 'x');
  writeFileSync(join(outside, 'secret.step'), boardBytes);
  writeFileSync(join(outside, 'keep.txt'), 'untouched');
  symlinkSync(join(outside, 'secret.step'), join(work, 'link.step'));
  symlinkSync(outside, join(work, 'linkdir'));
  symlinkSync(join(outside, 'gone.step'), join(work, 'dangling.step'));
});
after(() => { for (const d of [work, outside]) try { rmSync(d, { recursive: true, force: true }); } catch (_) { /* gone */ } });

/** Every line the server wrote to stdout is one JSON-RPC 2.0 message: no kernel chatter, no stray logging. */
function assertCleanStdout(c) {
  assert.ok(c.lines.length > 0);
  for (const line of c.lines) {
    let m; assert.doesNotThrow(() => { m = JSON.parse(line); }, `stdout holds a line that is not JSON: ${line.slice(0, 120)}`);
    assert.equal(m.jsonrpc, '2.0', line.slice(0, 120)); assert.ok('result' in m || 'error' in m, line.slice(0, 120));
  }
}
const fileStarts = (p, n) => readFileSync(p).subarray(0, n).toString();

test('CORE-2: an MCP client builds, checks and exports an enclosure through MCP alone (stdio, real kernel, synthetic board)', async () => {
  const c = startServer({ root: work });
  try {
    const init = await c.initialize();
    assert.equal(init.result.protocolVersion, '2025-06-18'); assert.equal(init.result.serverInfo.name, 'alloy-forge'); assert.ok(init.result.capabilities.tools);
    const list = (await c.request('tools/list')).result.tools, names = list.map((t) => t.name);
    for (const n of ['read_project', 'read_board', 'apply_ops', 'build', 'check', 'render', 'export', 'read_ops_reference', 'new_project', 'open_project', 'save_project']) assert.ok(names.includes(n), n);
    for (const t of list) { assert.ok(t.description.length > 20, t.name); assert.equal(t.inputSchema.type, 'object', t.name); }

    const ref = await c.call('read_ops_reference'); assert.equal(ref.isError, false); assert.match(ref.parsed.text, /"op":"design_enclosure"/);
    assert.equal((await c.call('new_project', { name: 'board' })).isError, false);
    const rb = await c.call('read_board', { path: 'board.step' });
    assert.equal(rb.isError, false, rb.text); assert.equal(rb.parsed.id, 'a1');
    assert.deepEqual(rb.parsed.parts.map((p) => p.name).sort(), ['BOARD', 'M3_NUT_1', 'M3_NUT_2', 'USB_C_RECEPTACLE_WITH_A_VERY_LONG_MANUFACTURER_PART_NAME']);
    assert.deepEqual(rb.parsed.parts.find((p) => p.name === 'BOARD').size_mm.slice().sort((a, b) => a - b), [1.6, 24, 40]);

    const ap = await c.call('apply_ops', { ops: [{ op: 'design_enclosure', asset: 'a1' }] });
    assert.equal(ap.isError, false, ap.text); assert.ok(ap.parsed.log.length > 0); assert.ok(ap.parsed.features > 0);
    const proj = (await c.call('read_project')).parsed.project;
    assert.ok(proj.features.some((f) => f.type === 'enclosure'), 'the enclosure feature is in the design'); assert.equal(proj.settings.kernel, 'occt');
    assert.ok(JSON.stringify(proj).length < 200000, 'read_project carries no geometry');

    const b = await c.call('build'); assert.equal(b.isError, false, b.text);
    assert.equal(b.parsed.ok, true, JSON.stringify(b.parsed.failing)); assert.ok(b.parsed.bodies.length >= 2, 'a shell and a cap');
    for (const body of b.parsed.bodies) { assert.equal(body.valid, true, body.name); assert.ok(body.volume_mm3 > 0, body.name); }
    assert.deepEqual(b.structuredContent, b.parsed, 'structured content and text agree');

    const ck = await c.call('check'); assert.equal(ck.isError, false, ck.text);
    assert.equal(ck.parsed.passed, true, 'the enclosure passes every hard check: ' + JSON.stringify(ck.parsed.failed));
    assert.ok(ck.parsed.checks.some((x) => x.id === 'bodies' && x.pass), 'the validity row is there');

    const rn = await c.call('render', { dir: 'out/views' }); assert.equal(rn.isError, false, rn.text);
    assert.deepEqual(rn.parsed.images.map((i) => i.path), ['out/views/iso.svg', 'out/views/top.svg', 'out/views/front.svg', 'out/views/right.svg']);
    for (const im of rn.parsed.images) { const svg = readFileSync(join(work, im.path), 'utf8'); assert.match(svg, /^<svg /); assert.ok((svg.match(/<path /g) || []).length > 10, im.path); }
    const inline = await c.call('render', { views: ['top'] }); assert.match(inline.parsed.images[0].svg, /^<svg /);

    const ex = {};
    for (const [format, path] of [['step', 'out/board.step'], ['3mf', 'out/board.3mf'], ['stl', 'out/board.stl'], ['scorecard', 'out/board_scorecard.json'], ['report', 'out/board_report.html']]) {
      ex[format] = await c.call('export', { format, path }); assert.equal(ex[format].isError, false, format + ': ' + ex[format].text);
      assert.equal(ex[format].parsed.path, path); assert.equal(statSync(join(work, path)).size, ex[format].parsed.bytes, format);
    }
    assert.match(fileStarts(join(work, 'out/board.step'), 14), /^ISO-10303-21;/);
    assert.equal(fileStarts(join(work, 'out/board.3mf'), 2), 'PK', '3MF is a zip');
    assert.ok(statSync(join(work, 'out/board.stl')).size > 84);
    const sc = JSON.parse(readFileSync(join(work, 'out/board_scorecard.json'), 'utf8')); assert.equal(sc.passed, true); assert.equal(sc.checks.length, ck.parsed.checks.length);
    const html = readFileSync(join(work, 'out/board_report.html'), 'utf8'); assert.match(html, /<!doctype html>/i); assert.equal((html.match(/data:image\/svg\+xml/g) || []).length, 4);
    assert.doesNotMatch(html, /<script|https?:\/\//i, 'the report is one offline page');
    const sci = await c.call('export', { format: 'scorecard' }); assert.equal(JSON.parse(sci.parsed.text).passed, true, 'a text export comes back inline without a path');
    const stepInline = await c.call('export', { format: 'step' }); assert.match(Buffer.from(stepInline.parsed.data_base64, 'base64').subarray(0, 14).toString(), /^ISO-10303-21;/, 'a binary export comes back as base64 without a path');

    const sv = await c.call('save_project', { path: 'out/board.alloy.json' }); assert.equal(sv.isError, false, sv.text);
    const saved = JSON.parse(readFileSync(join(work, 'out/board.alloy.json'), 'utf8')); assert.ok(saved.features.some((f) => f.type === 'enclosure')); assert.ok(saved.assets.a1.stepB64, 'the board travels with the project');

    assertCleanStdout(c);
    assert.doesNotMatch(c.lines.join('\n'), /Transferring Shape|WorkSession|Step File Name|Writing STEP/, 'the STEP writer never reached stdout');
  } finally { assert.equal(await c.close(), 0, 'the server exits 0 when its input ends'); }
});

test('break: bad JSON, requests before initialize, unknown tools and methods, bad arguments, invalid and user-only ops, nothing to export', async () => {
  const c = startServer({ root: work });
  try {
    const early = await c.request('tools/list'); assert.equal(early.error.code, -32600); assert.match(early.error.message, /initialize first/);
    await c.initialize();
    c.sendRaw('{"jsonrpc":"2.0","id":99,"method":"tools/list"\n'); // cut short
    const pe = await c.nextLoose(); assert.equal(pe.error.code, -32700); assert.equal(pe.id, null);
    c.sendRaw('not json at all\n'); assert.equal((await c.nextLoose()).error.code, -32700);
    assert.deepEqual((await c.request('ping')).result, {}, 'still alive after bad input');
    assert.equal((await c.request('prompts/get', { name: 'x' })).error.code, -32601);
    const unk = await c.call('delete_everything', {}); assert.equal(unk.rpcError.code, -32602); assert.match(unk.rpcError.message, /Unknown tool: delete_everything/);

    const before = (await c.call('read_project')).text;
    const bad = async (name, args, re) => { const r = await c.call(name, args); assert.equal(r.isError, true, `${name} ${JSON.stringify(args)} should fail: ${r.text}`); assert.match(r.text, re); return r; };
    await bad('apply_ops', {}, /needs "ops"/);
    await bad('apply_ops', { ops: 'design_enclosure' }, /must be an array/);
    await bad('apply_ops', { ops: [{ nope: 1 }] }, /every op is an object with an "op" name/);
    await bad('apply_ops', { ops: [{ op: 'no_such_op' }] }, /unknown op "no_such_op"/);
    await bad('apply_ops', { ops: [{ op: 'set_param', name: 'ok1', expr: '1' }, { op: 'set_param', name: '1 bad', expr: '1' }] }, /bad parameter name/);
    await bad('apply_ops', { ops: [], actor: 'user' }, /has no argument "actor"/);
    await bad('apply_ops', { ops: [{ op: 'set_extension', id: 'evil.pkg', enabled: true }] }, /only the user/);
    await bad('apply_ops', { ops: [{ op: 'clear_risk_history' }] }, /only the user/);
    await bad('apply_ops', { ops: [{ op: 'design_enclosure', asset: 'a9' }] }, /no imported PCB assembly/);
    assert.equal((await c.call('read_project')).text, before, 'nothing failed half way: the design is as it was');

    await bad('export', { format: 'step' }, /nothing to export/);
    await bad('export', { format: 'pdf' }, /must be one of step, 3mf, stl, report, scorecard/);
    await bad('export', {}, /needs "format"/);
    await bad('render', { views: ['side'] }, /may only hold iso, top, front, right/);
    await bad('build', { fast: true }, /has no argument "fast"/);
    await bad('new_project', { name: 5 }, /must be a string/);
    await bad('read_board', {}, /needs "path" or "data_base64"/);
    await bad('read_board', { path: 'board.step', data_base64: 'AAAA' }, /one of them/);
    await bad('read_board', { path: 'board.txt' }, /\.step or \.stp/);
    await bad('read_board', { path: 'missing.step' }, /not found/);
    await bad('read_board', { path: 'junk.step' }, /could not read the board as STEP/);
    await bad('read_board', { data_base64: '!!not base64!!' }, /not base64/);
    await bad('open_project', { path: 'board.step' }, /not JSON/);
    writeFileSync(join(work, 'notproject.json'), '{"a":1}'); await bad('open_project', { path: 'notproject.json' }, /not an Alloy Forge project/);

    // a board sent as bytes instead of a path
    const b64 = await c.call('read_board', { data_base64: Buffer.from(boardBytes).toString('base64'), name: 'sent', id: 'a2' });
    assert.equal(b64.isError, false, b64.text); assert.equal(b64.parsed.id, 'a2'); assert.equal(b64.parsed.parts.length, 4);

    // an invalid solid is never a silent success: the CC-1 fillet case fails its feature, the check fails, and the report says so
    await c.call('new_project', {});
    await c.call('apply_ops', { ops: [{ op: 'add_feature', feature: { type: 'box', name: 'a', body: 'A', size: [10, 10, 4] } }, { op: 'add_feature', feature: { type: 'fillet', body: 'A', radius: 3 } }] });
    const fb = await c.call('build'); assert.equal(fb.isError, false); assert.equal(fb.parsed.ok, false); assert.match(fb.parsed.failing[0].error, /invalid solid/);
    const fc = await c.call('check'); assert.equal(fc.parsed.passed, false); assert.ok(fc.parsed.failed.includes('features'));
    assert.match((await c.call('export', { format: 'report' })).parsed.text, /invalid solid/);

    // requests sent back to back without waiting run in order on one document
    const [r1, r2, r3] = await Promise.all([
      c.call('new_project', { name: 'order' }),
      c.call('apply_ops', { ops: [{ op: 'set_param', name: 'wall', expr: '2.5' }] }),
      c.call('read_project'),
    ]);
    assert.equal(r1.isError, false); assert.equal(r2.isError, false); assert.equal(r3.parsed.project.name, 'order'); assert.deepEqual(r3.parsed.project.params, [{ name: 'wall', expr: '2.5' }]);
    assertCleanStdout(c);
  } finally { await c.close(); }
});

test('break: paths stay inside the root, through .., absolute paths and links, for reading and for writing', async () => {
  const c = startServer({ root: work });
  try {
    await c.initialize();
    const bad = async (name, args, re) => { const r = await c.call(name, args); assert.equal(r.isError, true, `${name} ${JSON.stringify(args)} should fail: ${r.text}`); assert.match(r.text, re); };
    await bad('read_board', { path: '../' + outside.split('/').pop() + '/secret.step' }, /outside the server's root/);
    await bad('read_board', { path: join(outside, 'secret.step') }, /outside the server's root/);
    await bad('read_board', { path: 'link.step' }, /through a link/);
    await bad('read_board', { path: 'linkdir/secret.step' }, /through a link/);
    await bad('open_project', { path: '/etc/passwd' }, /outside the server's root/);
    await c.call('apply_ops', { ops: [{ op: 'add_feature', feature: { type: 'box', name: 'a', body: 'A', size: [10, 10, 4] } }] });
    assert.equal((await c.call('build')).parsed.ok, true);
    await bad('export', { format: 'stl', path: '../escape.stl' }, /outside the server's root/);
    await bad('export', { format: 'stl', path: join(outside, 'escape.stl') }, /outside the server's root/);
    await bad('export', { format: 'stl', path: 'linkdir/escape.stl' }, /through a link/);
    await bad('export', { format: 'stl', path: 'linkdir/new/deeper/escape.stl' }, /through a link/);
    await bad('export', { format: 'stl', path: 'link.step' }, /is a link/);
    await bad('export', { format: 'stl', path: 'dangling.step' }, /is a link/);
    await bad('save_project', { path: 'out' }, /folder|link/);
    await bad('render', { dir: 'linkdir' }, /through a link/);
    await bad('export', { format: 'stl', path: '' }, /empty/);
    assert.equal(existsSync(join(outside, 'escape.stl')), false); assert.equal(existsSync(join(outside, 'gone.step')), false); assert.equal(existsSync(join(outside, 'new')), false);
    assert.equal(readFileSync(join(outside, 'secret.step')).length, boardBytes.length, 'the file behind the link is untouched');
    const okw = await c.call('export', { format: 'stl', path: join(work, 'deep/er/box.stl') }); assert.equal(okw.isError, false, okw.text); assert.equal(okw.parsed.path, 'deep/er/box.stl', 'an absolute path inside the root is fine, and folders are made');
    assertCleanStdout(c);
  } finally { await c.close(); }
});

test('break: a feature the user locked in the app stays locked over MCP (open_project keeps the lock; edits, redesign and unlocking are refused)', async () => {
  const c = startServer({ root: work });
  try {
    await c.initialize();
    await c.call('new_project', { name: 'locked' });
    assert.equal((await c.call('read_board', { path: 'board.step' })).isError, false);
    assert.equal((await c.call('apply_ops', { ops: [{ op: 'design_enclosure', asset: 'a1' }] })).isError, false);
    mkdirSync(join(work, 'lk'), { recursive: true });
    assert.equal((await c.call('save_project', { path: 'lk/open.alloy.json' })).isError, false);
    const P = JSON.parse(readFileSync(join(work, 'lk/open.alloy.json'), 'utf8'));
    const enc = P.features.find((f) => f.type === 'enclosure'); enc.locked = true; // what the user does with the lock in the app
    writeFileSync(join(work, 'lk/locked.alloy.json'), JSON.stringify(P));

    const op = await c.call('open_project', { path: 'lk/locked.alloy.json' }); assert.equal(op.isError, false, op.text);
    assert.deepEqual(op.parsed.locked, [enc.name]); assert.deepEqual(op.parsed.notes, [], 'the board preview came back from the saved STEP bytes');
    const seen = (await c.call('read_project')).parsed.project.features.find((f) => f.id === enc.id); assert.equal(seen.locked, true, 'the client is told it is locked');
    const before = (await c.call('read_project')).text;
    for (const [ops, re] of [
      [[{ op: 'update_feature', id: enc.id, set: { wall: '3' } }], /locked by the user/],
      [[{ op: 'update_feature', id: enc.id, set: { locked: false } }], /locked by the user/],
      [[{ op: 'remove_feature', id: enc.id }], /locked by the user/],
      [[{ op: 'design_enclosure', asset: 'a1' }], /the enclosure is locked by the user/],
      [[{ op: 'set_param', name: 'x', expr: '1' }, { op: 'update_feature', id: enc.id, set: { wall: '3' } }], /locked by the user/],
    ]) { const r = await c.call('apply_ops', { ops }); assert.equal(r.isError, true, JSON.stringify(ops)); assert.match(r.text, re); }
    assert.equal((await c.call('read_project')).text, before, 'the lock held and nothing else changed');
    const b = await c.call('build'); assert.equal(b.parsed.ok, true, 'a locked design still builds');
    const ck = await c.call('check'); assert.equal(ck.isError, false);
    assertCleanStdout(c);
  } finally { await c.close(); }
});

test('the server starts with a plain usage error for bad arguments, and an older protocol version still works', async () => {
  const bad = startServer({ args: ['--bogus'] }); assert.equal(await bad.exited, 2); assert.match(bad.stderr(), /unknown argument --bogus/); assert.equal(bad.lines.length, 0, 'nothing on stdout');
  const noroot = startServer({ root: join(work, 'does-not-exist') }); assert.equal(await noroot.exited, 2); assert.match(noroot.stderr(), /ENOENT|no such/i);
  const c = startServer({ root: work });
  try {
    const init = await c.initialize('2024-11-05'); assert.equal(init.result.protocolVersion, '2024-11-05');
    const r = await c.call('read_project'); assert.equal(r.isError, false); assert.equal(r.structuredContent, undefined); assert.ok(r.parsed.project);
  } finally { await c.close(); }
});
