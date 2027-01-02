// Item 7: the AI prompt bar's core and the tools for agents: a model's answer becomes typed, checked, undoable steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { newDoc, act } from '../src/doc.js';
import { summary, applyPlan, askModel, systemPrompt, OPS_REFERENCE } from '../src/ai.js';
import { createDraftTools } from '../src/mcp-tools.mjs';
import { createMcpServer } from '../../packages/mcp/src/protocol.mjs';

const grey = { color: '#888888', opacity: 1 }, model = { kind: 'model', request: 'test' };
function start() { let d = newDoc(); const pg = d.pages[0].id; d = act(d, [{ op: 'add_shape', page: pg, kind: 'rect', x: 0, y: 0, w: 40, h: 20, fill: grey, name: 'Plate' }]).doc; return { d, pg, R: d.pages[0].nodes[0].id }; }

test('the model sees the drawing in a compact form, and its steps may name what they make', () => {
  const { d, pg, R } = start(), s = JSON.parse(summary(d, pg, [R]));
  assert.deepEqual([s.units, s.selection, s.layers[0].name, s.layers[0].w], ['mm', [R], 'Plate', 40]);
  assert.match(systemPrompt(), /ONE JSON object/); assert.match(OPS_REFERENCE, /"\$label"/);
  const r = applyPlan(d, [{ op: 'add_shape', kind: 'ellipse', x: 50, y: 0, w: 10, h: 10, fill: grey, as: 'hole' }, { op: 'add_constraint', type: 'distance', refs: [`${R}:ne`, '$hole:c'], dim: { off: 5 } }, { op: 'rename_node', id: '$hole', name: 'Hole' }], { page: pg, actor: model });
  assert.equal(r.doc.pages[0].nodes[1].name, 'Hole'); assert.equal(r.doc.pages[0].constraints.length, 1); assert.equal(r.steps[0].by.kind, 'model'); assert.equal(r.log.length, 3);
  assert.throws(() => applyPlan(d, [{ op: 'set_box', id: 'nope', x: 0, y: 0, w: 1, h: 1 }], { page: pg, actor: model }), /Step 1 \(set_box\): That layer is not on this page/);
  const locked = act(d, [{ op: 'lock_nodes', page: pg, ids: [R] }]).doc; assert.throws(() => applyPlan(locked, [{ op: 'move_nodes', ids: [R], dx: 1, dy: 0 }], { page: pg, actor: model }), /locked/);
  const big = act(d, [{ op: 'add_shape', page: pg, kind: 'path', anchors: Array.from({ length: 3000 }, (_, i) => ({ x: i, y: Math.sin(i) })), stroke: { color: '#000000', width: 0.2 } }]).doc;
  assert.ok(summary(big, pg, [], { limit: 20000 }).length <= 20000 + 80, 'a long path is cut short so the request stays small');
});

test('a refused answer goes back to the model to fix; a question gets words and no steps', async () => {
  const { d, pg, R } = start(), sent = [];
  const answers = ['```json\n{"explanation":"Wider","ops":[{"op":"set_box","id":"wrong","x":0,"y":0,"w":60,"h":20}]}\n```', JSON.stringify({ explanation: 'The plate is now 60 mm wide.', ops: [{ op: 'set_box', id: R, x: 0, y: 0, w: 60, h: 20 }] })];
  const call = async (cfg, msgs, signal, system) => { sent.push(msgs.map((m) => m.content).join('\n')); assert.match(system, /Alloy Draft/); return answers.shift(); };
  let doc = d; const out = await askModel({ cfg: {}, prompt: 'make the plate 60 wide', doc, page: pg, apply: (ops) => { const r = applyPlan(doc, ops, { page: pg, actor: model }); doc = r.doc; return r; }, call });
  assert.equal(doc.pages[0].nodes[0].w, 60); assert.equal(out.plan.explanation, 'The plate is now 60 mm wide.'); assert.match(sent[1], /That was refused: Step 1 \(set_box\)/);
  const q = await askModel({ cfg: {}, prompt: 'how wide is it?', doc, page: pg, apply: () => { throw new Error('no steps expected'); }, call: async () => '{"explanation":"60 mm.","ops":[]}' }); assert.equal(q.result, null);
  await assert.rejects(askModel({ cfg: {}, prompt: 'x', doc, page: pg, apply: () => null, call: async () => 'no json here', retries: 1 }), /valid JSON/);
});

test('an answer that ran out of room is not paid for again, and a refusal has words for the person', async () => {
  const { d, pg, R } = start(); let calls = 0, room = 0; await assert.rejects(askModel({ cfg: {}, prompt: 'add 60 holes', doc: d, page: pg, apply: () => null, call: async (c, m, s, sys, meta) => { calls++; room = meta.maxTokens; meta.cut = true; return '{"explanation":"Holes","ops":[{"op":"add_sh'; } }), (e) => e.cut === true); assert.equal(calls, 1); assert.ok(room >= 12000);
  assert.throws(() => applyPlan(d, [{ op: 'set_box', id: 'nope', x: 0, y: 0, w: 1, h: 1 }], { page: pg, actor: model }), (e) => !/Step|set_box/.test(e.plain) && /not on this page/.test(e.plain)); assert.ok(R); assert.match(OPS_REFERENCE, /"op":"to_path"/); assert.match(OPS_REFERENCE, /solid\|dashed\|centre/);
});

test('the tools for agents open, change, save and export a drawing inside their folder only', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-mcp-')), outside = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-out-'));
  try {
    fs.writeFileSync(path.join(root, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm" viewBox="0 0 20 10"><rect width="20" height="10" fill="#000"/></svg>');
    const tools = createDraftTools({ root }), server = createMcpServer({ tools, info: { name: 'alloy-draft', version: '0' } });
    const rpc = async (method, params, id = 1) => server.handleLine(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } })).result.serverInfo.name, 'alloy-draft');
    assert.deepEqual((await rpc('tools/list', {})).result.tools.map((t) => t.name), ['read_ops_reference', 'new_drawing', 'open_drawing', 'import_file', 'read_drawing', 'apply_ops', 'save_drawing', 'export']);
    const call = async (name, args) => { const r = (await rpc('tools/call', { name, arguments: args })).result; return { err: r.isError, v: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) }; };
    const pg = (await call('new_drawing', { name: 'Bracket' })).v.page;
    const a = await call('apply_ops', { ops: [{ op: 'add_shape', kind: 'rect', x: 0, y: 0, w: 30, h: 10, fill: grey, as: 'r' }, { op: 'add_constraint', type: 'distance', refs: ['$r:nw', '$r:ne'], axis: 'x', expr: '45' }], why: 'a 45 mm bracket' });
    assert.equal(a.err, false); assert.equal(tools.doc.pages[0].nodes[0].w, 45); assert.ok(Math.abs(tools.doc.pages[0].nodes[0].x) < 1e-9, 'its first point stays where it is');
    assert.match((await call('apply_ops', { ops: [{ op: 'set_box', id: 'x', x: 0, y: 0, w: 1, h: 1 }] })).v, /Step 1 \(set_box\)/);
    assert.equal((await call('import_file', { path: 'logo.svg', at: [100, 0] })).v.log[0], 'logo.svg brought in: 1 shape');
    assert.equal((await call('read_drawing', {})).v.layers.length, 2);
    assert.equal((await call('save_drawing', { path: 'out/b.alloy-draft' })).v.saved, path.join('out', 'b.alloy-draft'));
    assert.match((await call('export', { format: 'svg' })).v.text, /<svg[^>]+mm/); assert.match((await call('export', { format: 'forge' })).v.text, /"alloy-sketch"/); assert.ok((await call('export', { format: 'pdf', path: 'out/b.pdf' })).v.bytes > 500); assert.ok(fs.readFileSync(path.join(root, 'out/b.pdf')).subarray(0, 4).toString() === '%PDF');
    await call('new_drawing', { name: 'Sheets' }); const sheet = (x, as) => [{ op: 'add_frame', preset: 'a4', x, y: 0, as }, { op: 'add_shape', kind: 'rect', x: x + 20, y: 20, w: 30, h: 10, stroke: { color: '#000000', width: 0.35 }, parent: `$${as}` }], sizes = (v) => [...Buffer.from(v.base64, 'base64').toString('latin1').matchAll(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
    await call('apply_ops', { ops: sheet(0, 'a') }); assert.deepEqual(sizes((await call('export', { format: 'pdf' })).v), [[595.276, 841.89]], 'a sheet is the size of the paper'); assert.match((await call('export', { format: 'svg' })).v.text, /viewBox="0 0 210 297"/); await call('apply_ops', { ops: sheet(240, 'b') }); const two = (await call('export', { format: 'pdf' })).v; assert.equal(sizes(two).length, 2); assert.match(two.notes[0], /2 sheets, a page for each/);
    await call('new_drawing', {}); assert.match((await call('export', { format: 'pdf' })).v, /nothing on that page/); assert.equal((await call('open_drawing', { path: 'out/b.alloy-draft' })).v.name, 'Bracket'); assert.equal(pg.length > 0, true);
    assert.match((await call('save_drawing', { path: path.join(outside, 'x.alloy-draft') })).v, /outside the root folder/); assert.match((await call('open_drawing', { path: '../x' })).v, /outside the root folder|not found/);
    // and over stdio, as Claude Code runs it
    const child = spawn(process.execPath, [new URL('../bin/draft-mcp.mjs', import.meta.url).pathname, '--root', root], { stdio: ['pipe', 'pipe', 'pipe'] });
    const got = new Promise((ok) => { let buf = ''; child.stdout.on('data', (b) => { buf += b; const m = buf.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.id === 7); if (m) ok(m); }); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n' + JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' }) + '\n'); const r = await got; child.kill();
    assert.equal(r.id, 7); assert.equal(r.result.tools.length, 8);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});
