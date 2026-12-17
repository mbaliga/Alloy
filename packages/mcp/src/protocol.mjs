// The MCP protocol layer: JSON-RPC 2.0 messages in, responses out. No transport, no Forge: the tools come in as an object
// with list() and call(name, args), so this file can be tested on its own. Methods: initialize, notifications/initialized,
// ping, tools/list, tools/call. Everything else that has an id gets "method not found"; notifications get no reply.
//
//   const server = createMcpServer({ tools, info: { name, version } });
//   const reply = await server.handleLine('{"jsonrpc":"2.0","id":1,"method":"ping"}');   // a response object, or null
//
// Error codes (JSON-RPC 2.0): -32700 parse error, -32600 invalid request, -32601 method not found, -32602 invalid params,
// -32603 internal error. A tool that runs and fails is not a protocol error: MCP reports it as a result with isError: true.

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']; // newest first; the first one is what we offer
export const ERR = { PARSE: -32700, INVALID_REQUEST: -32600, METHOD_NOT_FOUND: -32601, INVALID_PARAMS: -32602, INTERNAL: -32603 };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validId = (id) => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));
const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const ok = (id, result) => ({ jsonrpc: '2.0', id, result });

export function createMcpServer({ tools, info = { name: 'alloy-forge', version: '0.0.0' }, instructions = '' } = {}) {
  if (!tools || typeof tools.list !== 'function' || typeof tools.call !== 'function') throw new Error('createMcpServer needs { tools: { list, call } }');
  const state = { initialized: false, version: null, client: null };

  async function handleMessage(msg) {
    if (Array.isArray(msg)) return fail(null, ERR.INVALID_REQUEST, 'batches are not supported: send one JSON-RPC message per line');
    if (!isObj(msg) || msg.jsonrpc !== '2.0') return fail(validId(msg && msg.id) ? msg.id : null, ERR.INVALID_REQUEST, 'not a JSON-RPC 2.0 message (it needs "jsonrpc": "2.0")');
    const hasId = 'id' in msg;
    if (typeof msg.method !== 'string') {
      if (hasId && ('result' in msg || 'error' in msg)) return null; // a response from the client: this server sends no requests, so there is nothing to match
      return fail(validId(msg.id) ? msg.id : null, ERR.INVALID_REQUEST, 'a request needs a "method" string');
    }
    if (!hasId) { onNotification(msg); return null; } // notifications never get a reply, not even an error
    if (!validId(msg.id)) return fail(null, ERR.INVALID_REQUEST, 'the id must be a string or a number');
    if (msg.params !== undefined && !isObj(msg.params) && !Array.isArray(msg.params)) return fail(msg.id, ERR.INVALID_REQUEST, '"params" must be an object');
    const params = isObj(msg.params) ? msg.params : {};
    try { return await onRequest(msg.id, msg.method, params); } catch (e) { return fail(msg.id, ERR.INTERNAL, 'internal error: ' + String((e && e.message) || e)); }
  }

  function onNotification(msg) {
    if (msg.method === 'notifications/initialized') state.initialized = true;
    // notifications/cancelled and anything else: nothing to do (a running kernel build cannot be stopped part way)
  }

  async function onRequest(id, method, params) {
    if (method === 'ping') return ok(id, {});
    if (method === 'initialize') {
      if (typeof params.protocolVersion !== 'string') return fail(id, ERR.INVALID_PARAMS, 'initialize needs "protocolVersion"');
      state.version = PROTOCOL_VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0];
      state.client = isObj(params.clientInfo) ? params.clientInfo : null;
      const result = { protocolVersion: state.version, capabilities: { tools: { listChanged: false } }, serverInfo: info };
      if (instructions) result.instructions = instructions;
      return ok(id, result);
    }
    if (!state.version) return fail(id, ERR.INVALID_REQUEST, `"${method}" before "initialize": initialize first`);
    if (method === 'tools/list') {
      if (params.cursor !== undefined && typeof params.cursor !== 'string') return fail(id, ERR.INVALID_PARAMS, '"cursor" must be a string');
      return ok(id, { tools: tools.list() }); // one page: there are few tools, so no nextCursor
    }
    if (method === 'tools/call') {
      const { name, arguments: args } = params;
      if (typeof name !== 'string') return fail(id, ERR.INVALID_PARAMS, 'tools/call needs a tool "name"');
      if (!tools.list().some((t) => t.name === name)) return fail(id, ERR.INVALID_PARAMS, `Unknown tool: ${name}`);
      if (args !== undefined && !isObj(args)) return fail(id, ERR.INVALID_PARAMS, '"arguments" must be an object');
      const r = await tools.call(name, args || {});
      if (!r || !r.ok) return ok(id, { content: [{ type: 'text', text: String((r && r.error) || 'the tool failed') }], isError: true });
      const result = { content: [{ type: 'text', text: JSON.stringify(r.result, null, 2) }], isError: false };
      if (state.version >= '2025-06-18' && isObj(r.result)) result.structuredContent = r.result; // structured results came in 2025-06-18
      return ok(id, result);
    }
    return fail(id, ERR.METHOD_NOT_FOUND, `method not found: ${method}`);
  }

  return {
    /** One line of input (one JSON-RPC message). Returns the response to write, or null when there is none. Never throws. */
    async handleLine(line) {
      let msg;
      try { msg = JSON.parse(line); } catch (e) { return fail(null, ERR.PARSE, 'parse error: the line is not JSON'); }
      return handleMessage(msg);
    },
    handleMessage,
    state: () => ({ ...state }),
  };
}
