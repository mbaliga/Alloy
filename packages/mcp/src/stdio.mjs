// MCP's stdio transport: one JSON-RPC message per line on stdin, one per line on stdout, UTF-8, no embedded newlines.
// Requests run one at a time in the order they came (they share one design document); ping is answered at once.
// stdout carries protocol messages only: the caller hands in `write` (the real stdout) after pointing process.stdout at
// stderr, so kernel chatter (OCCT's STEP writer prints statistics) can never corrupt the stream.
import { StringDecoder } from 'node:string_decoder';
import { ERR } from './protocol.mjs';

export const MAX_LINE = 160 * 1024 * 1024; // characters: room for a 100 MB board sent as base64

export function serveStdio({ server, input, write, maxLine = MAX_LINE, onEnd = () => {} }) {
  const decoder = new StringDecoder('utf8');
  let buf = '', skipping = false, chain = Promise.resolve();
  const send = (reply) => { if (reply) write(JSON.stringify(reply) + '\n'); };

  const handle = (line) => {
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!line.trim()) return;
    if (line.length < 4096 && line.includes('"ping"')) { // a liveness check does not wait behind a build
      let m = null; try { m = JSON.parse(line); } catch (_) { /* not JSON: the queue answers with a parse error */ }
      if (m && m.method === 'ping') { server.handleLine(line).then(send); return; }
    }
    chain = chain.then(() => server.handleLine(line)).then(send, (e) => send({ jsonrpc: '2.0', id: null, error: { code: ERR.INTERNAL, message: String((e && e.message) || e) } }));
  };

  input.on('data', (chunk) => {
    buf += typeof chunk === 'string' ? chunk : decoder.write(chunk);
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
      if (skipping) { skipping = false; continue; } // the tail of a line that was too long
      handle(line);
    }
    if (buf.length > maxLine) { // a line with no end in sight: drop it, say so once, and resume at the next newline
      buf = ''; if (!skipping) send({ jsonrpc: '2.0', id: null, error: { code: ERR.PARSE, message: `message too large (over ${maxLine} characters): dropped` } });
      skipping = true;
    }
  });
  input.on('end', () => {
    buf += decoder.end();
    if (buf && !skipping) handle(buf);
    buf = '';
    chain.then(onEnd, onEnd);
  });
  return { idle: () => chain };
}
