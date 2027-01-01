#!/usr/bin/env node
// draft-mcp: Alloy Draft's tools as an MCP server over stdio, for Claude Code and other agents on this computer.
//
//   node draft/bin/draft-mcp.mjs [--root <folder>]
//   claude mcp add alloy-draft -- node /path/to/alloy/draft/bin/draft-mcp.mjs --root .
//
// --root: the only folder the tools may read and write (default: the current folder). No network, no telemetry.
const writeOut = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, enc, cb) => process.stderr.write(chunk, enc, cb); // stdout carries protocol messages only
const args = process.argv.slice(2); let root = process.cwd();
for (let i = 0; i < args.length; i++) { if (args[i] === '--root' && args[i + 1]) root = args[++i]; else if (args[i] === '--help' || args[i] === '-h') { process.stderr.write('draft-mcp [--root <folder>]\n'); process.exit(0); } else { process.stderr.write(`draft-mcp: unknown argument ${args[i]}\n`); process.exit(2); } }
const { createMcpServer } = await import('../../packages/mcp/src/protocol.mjs');
const { serveStdio } = await import('../../packages/mcp/src/stdio.mjs');
const { createDraftTools } = await import('../src/mcp-tools.mjs');
let tools; try { tools = createDraftTools({ root }); } catch (e) { process.stderr.write(`draft-mcp: ${(e && e.message) || e}\n`); process.exit(2); }
const server = createMcpServer({ tools, info: { name: 'alloy-draft', version: '0.1.0' }, instructions: 'Alloy Draft: precise 2D drawings in millimetres. Call read_ops_reference first; change the drawing only with apply_ops; save_drawing or export to keep the result.' });
serveStdio({ server, input: process.stdin, write: (s) => writeOut(s), onEnd: () => process.exit(0) });
