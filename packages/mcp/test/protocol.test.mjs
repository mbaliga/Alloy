// The protocol layer and the stdio framing on their own, with fake tools (fast; no kernel): JSON-RPC 2.0 errors, MCP's
// initialize handshake and version choice, tool results and tool errors, notifications that get no reply, and line framing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { createMcpServer, PROTOCOL_VERSIONS, ERR } from '../src/protocol.mjs';
import { serveStdio } from '../src/stdio.mjs';

const fakeTools = () => ({
  list: () => [{ name: 'echo', description: 'echo', inputSchema: { type: 'object', properties: {} } }, { name: 'boom', description: 'fails', inputSchema: { type: 'object', properties: {} } }],
  call: async (name, args) => (name === 'echo' ? { ok: true, result: { got: args } } : { ok: false, error: 'it broke' }),
});
const rpc = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
const ready = async (version = '2025-06-18') => { const s = createMcpServer({ tools: fakeTools() }); await s.handleLine(rpc(1, 'initialize', { protocolVersion: version, capabilities: {} })); return s; };

test('initialize: echoes a version it supports, offers its newest otherwise, and declares tools', async () => {
  for (const v of PROTOCOL_VERSIONS) { const r = await createMcpServer({ tools: fakeTools() }).handleLine(rpc(1, 'initialize', { protocolVersion: v })); assert.equal(r.result.protocolVersion, v); }
  const r = await createMcpServer({ tools: fakeTools(), info: { name: 'x', version: '9' }, instructions: 'hi' }).handleLine(rpc('a', 'initialize', { protocolVersion: '1999-01-01' }));
  assert.equal(r.id, 'a'); assert.equal(r.result.protocolVersion, PROTOCOL_VERSIONS[0]); assert.deepEqual(r.result.capabilities, { tools: { listChanged: false } });
  assert.deepEqual(r.result.serverInfo, { name: 'x', version: '9' }); assert.equal(r.result.instructions, 'hi');
  const bad = await createMcpServer({ tools: fakeTools() }).handleLine(rpc(2, 'initialize', {})); assert.equal(bad.error.code, ERR.INVALID_PARAMS);
  assert.throws(() => createMcpServer({}), /needs \{ tools/);
});

test('JSON-RPC errors: bad JSON, not 2.0, no method, a bad id, a batch, an unknown method; each with the right code and id', async () => {
  const s = await ready();
  const e = async (line, code, id) => { const r = await s.handleLine(line); assert.equal(r.jsonrpc, '2.0'); assert.equal(r.error.code, code, line); assert.equal(r.id, id, line); assert.equal(typeof r.error.message, 'string'); };
  await e('{not json', ERR.PARSE, null);
  await e('{"jsonrpc":"2.0","id":1,"method":"ping"', ERR.PARSE, null);
  await e('{"jsonrpc":"1.0","id":7,"method":"ping"}', ERR.INVALID_REQUEST, 7);
  await e('{"id":8,"method":"ping"}', ERR.INVALID_REQUEST, 8);
  await e('"just a string"', ERR.INVALID_REQUEST, null);
  await e('42', ERR.INVALID_REQUEST, null);
  await e('null', ERR.INVALID_REQUEST, null);
  await e('{"jsonrpc":"2.0","id":9}', ERR.INVALID_REQUEST, 9);
  await e('{"jsonrpc":"2.0","id":{"a":1},"method":"ping"}', ERR.INVALID_REQUEST, null);
  await e('{"jsonrpc":"2.0","id":10,"method":"ping","params":"x"}', ERR.INVALID_REQUEST, 10);
  await e('[{"jsonrpc":"2.0","id":11,"method":"ping"}]', ERR.INVALID_REQUEST, null);
  await e(rpc(12, 'resources/list'), ERR.METHOD_NOT_FOUND, 12);
  assert.deepEqual(await s.handleLine(rpc(13, 'ping')), { jsonrpc: '2.0', id: 13, result: {} });
});

test('notifications and client responses get no reply, whatever they say', async () => {
  const s = await ready();
  for (const line of ['{"jsonrpc":"2.0","method":"notifications/initialized"}', '{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}', '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"nope"}}', '{"jsonrpc":"2.0","method":"no/such"}', '{"jsonrpc":"2.0","id":5,"result":{}}'])
    assert.equal(await s.handleLine(line), null, line);
});

test('tools before initialize are refused; tools/list and tools/call after it; a tool failure is a result with isError, an unknown tool a -32602', async () => {
  const s = createMcpServer({ tools: fakeTools() });
  assert.equal((await s.handleLine(rpc(1, 'tools/list'))).error.code, ERR.INVALID_REQUEST);
  assert.equal((await s.handleLine(rpc(2, 'ping'))).result !== undefined, true, 'ping works before initialize');
  await s.handleLine(rpc(3, 'initialize', { protocolVersion: '2025-06-18' }));
  assert.deepEqual((await s.handleLine(rpc(4, 'tools/list'))).result.tools.map((t) => t.name), ['echo', 'boom']);
  const okr = await s.handleLine(rpc(5, 'tools/call', { name: 'echo', arguments: { a: 1 } }));
  assert.equal(okr.result.isError, false); assert.deepEqual(JSON.parse(okr.result.content[0].text), { got: { a: 1 } }); assert.deepEqual(okr.result.structuredContent, { got: { a: 1 } });
  const er = await s.handleLine(rpc(6, 'tools/call', { name: 'boom' }));
  assert.equal(er.result.isError, true); assert.equal(er.result.content[0].text, 'it broke'); assert.equal(er.error, undefined);
  const unk = await s.handleLine(rpc(7, 'tools/call', { name: 'rm_rf' })); assert.equal(unk.error.code, ERR.INVALID_PARAMS); assert.match(unk.error.message, /Unknown tool: rm_rf/);
  assert.equal((await s.handleLine(rpc(8, 'tools/call', {}))).error.code, ERR.INVALID_PARAMS);
  assert.equal((await s.handleLine(rpc(9, 'tools/call', { name: 'echo', arguments: [1] }))).error.code, ERR.INVALID_PARAMS);
  assert.equal((await s.handleLine(rpc(10, 'tools/list', { cursor: 5 }))).error.code, ERR.INVALID_PARAMS);
});

test('an older client gets no structuredContent (it came in 2025-06-18); a tools object that throws is an internal error, not a crash', async () => {
  const old = await ready('2024-11-05');
  const r = await old.handleLine(rpc(2, 'tools/call', { name: 'echo' })); assert.equal(r.result.structuredContent, undefined); assert.equal(r.result.isError, false);
  const s = createMcpServer({ tools: { list: () => [{ name: 't' }], call: async () => { throw new Error('bad host'); } } });
  await s.handleLine(rpc(1, 'initialize', { protocolVersion: '2025-06-18' }));
  const x = await s.handleLine(rpc(2, 'tools/call', { name: 't' })); assert.equal(x.error.code, ERR.INTERNAL); assert.match(x.error.message, /bad host/);
});

test('stdio framing: one message per line, CRLF and blank lines tolerated, split chunks and multibyte characters joined, an endless line dropped', async () => {
  const input = new PassThrough(), out = [];
  const server = createMcpServer({ tools: fakeTools() });
  let ended = false;
  const io = serveStdio({ server, input, write: (s) => out.push(s), maxLine: 300, onEnd: () => { ended = true; } });
  input.write(rpc(1, 'initialize', { protocolVersion: '2025-06-18' }) + '\r\n\n');
  const echo = Buffer.from(rpc(2, 'tools/call', { name: 'echo', arguments: { s: 'é—✓' } }) + '\n');
  input.write(echo.subarray(0, 60)); input.write(echo.subarray(60, 61)); input.write(echo.subarray(61)); // the cut falls inside multibyte characters
  input.write('x'.repeat(400)); input.write('y'.repeat(400) + '\n'); // too long: one error, the rest of the line skipped
  input.write(rpc(3, 'ping') + '\n');
  input.end(rpc(4, 'ping')); // the last line may come without a newline
  await new Promise((r) => setTimeout(r, 50)); await io.idle();
  assert.ok(out.every((s) => s.endsWith('\n') && s.indexOf('\n') === s.length - 1), 'one message per line');
  const msgs = out.map((s) => JSON.parse(s));
  assert.equal(msgs.find((m) => m.id === 1).result.protocolVersion, '2025-06-18');
  assert.deepEqual(JSON.parse(msgs.find((m) => m.id === 2).result.content[0].text), { got: { s: 'é—✓' } });
  const big = msgs.filter((m) => m.id === null); assert.equal(big.length, 1); assert.match(big[0].error.message, /too large/);
  assert.ok(msgs.some((m) => m.id === 3) && msgs.some((m) => m.id === 4), 'the server carries on after a dropped line');
  assert.equal(ended, true);
});
