// A minimal MCP client for the tests: starts the server as a child process and speaks newline-delimited JSON-RPC over its stdio,
// as Claude Code does. Every line the server writes to stdout is kept, so a test can assert that nothing but protocol came out.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const BIN = fileURLToPath(new URL('../bin/alloy-mcp.mjs', import.meta.url));

export function startServer({ root, args = [] } = {}) {
  const child = spawn(process.execPath, [BIN, ...(root ? ['--root', root] : []), ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [], waiting = new Map(), loose = [];
  let buf = '', stderr = '', nextId = 1;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d; let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1); lines.push(line);
      let msg; try { msg = JSON.parse(line); } catch (_) { continue; } // the stdout test reports it
      const w = msg && msg.id != null && waiting.get(msg.id);
      if (w) { waiting.delete(msg.id); w(msg); } else loose.push(msg);
    }
  });
  child.stderr.setEncoding('utf8'); child.stderr.on('data', (d) => { stderr += d; });
  const exited = new Promise((res) => child.on('exit', (code) => res(code)));
  const c = {
    child, lines, loose, exited,
    stderr: () => stderr,
    sendRaw: (text) => child.stdin.write(text),
    /** Sends a request and resolves with the whole response message. */
    request(method, params, id = nextId++) {
      const p = new Promise((res, rej) => {
        const t = setTimeout(() => { waiting.delete(id); rej(new Error(`no reply to ${method} (#${id}) in 240 s; stderr: ${stderr.slice(-500)}`)); }, 240000);
        waiting.set(id, (m) => { clearTimeout(t); res(m); });
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) }) + '\n');
      return p;
    },
    notify: (method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) }) + '\n'),
    /** Next message that matched no request (an error with id null). */
    async nextLoose(ms = 10000) { const t0 = Date.now(); while (!loose.length) { if (Date.now() - t0 > ms) throw new Error('no unmatched message arrived'); await new Promise((r) => setTimeout(r, 20)); } return loose.shift(); },
    async initialize(protocolVersion = '2025-06-18') {
      const r = await c.request('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'alloy-mcp-test', version: '1' } });
      c.notify('notifications/initialized'); return r;
    },
    /** tools/call; resolves with the result ({ content, isError, structuredContent }), and parsed: the JSON of its text when it is JSON. */
    async call(name, args) {
      const m = await c.request('tools/call', { name, ...(args === undefined ? {} : { arguments: args }) });
      if (m.error) return { rpcError: m.error };
      const text = m.result.content.map((x) => x.text).join('');
      let parsed = null; try { parsed = JSON.parse(text); } catch (_) { /* an error message */ }
      return { ...m.result, text, parsed };
    },
    async close() { child.stdin.end(); return exited; },
  };
  return c;
}
