#!/usr/bin/env node
// alloy-mcp: Alloy Forge's tool registry as an MCP server over stdio.
//
//   node packages/mcp/bin/alloy-mcp.mjs [--root <folder>]
//
// --root: the only folder the tools may read boards and projects from or write exports to (default: the current folder).
// Needs Forge's dependencies installed (cd forge && npm ci). No network, no telemetry: the server talks to its client only.
import { readFileSync } from 'node:fs';

// stdout is the protocol channel. Keep the real writer for protocol messages and send everything else (console.log, the
// OCCT STEP writer's statistics) to stderr, before any Forge code loads.
const writeOut = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, enc, cb) => process.stderr.write(chunk, enc, cb);

const HELP = `alloy-mcp: Alloy Forge as an MCP server over stdio.

  alloy-mcp [--root <folder>]

--root  the folder the tools may read and write (default: the current folder)
`;

function parseArgs(argv) {
  const o = { root: process.cwd() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') return { help: true };
    if (a === '--root') { const v = argv[++i]; if (!v) throw new Error('--root needs a folder'); o.root = v; continue; }
    throw new Error(`unknown argument ${a}`);
  }
  return o;
}

let o;
try { o = parseArgs(process.argv.slice(2)); } catch (e) { process.stderr.write(`alloy-mcp: ${e.message}\n${HELP}`); process.exit(2); }
if (o.help) { process.stderr.write(HELP); process.exit(0); }

const { createMcpServer } = await import('../src/protocol.mjs');
const { serveStdio } = await import('../src/stdio.mjs');
let tools;
try { tools = (await import('../src/forge-tools.mjs')).createForgeTools({ root: o.root }); } catch (e) { process.stderr.write(`alloy-mcp: ${(e && e.message) || e}\n`); process.exit(2); }
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const server = createMcpServer({
  tools,
  info: { name: 'alloy-forge', title: 'Alloy Forge', version: pkg.version },
  instructions: 'Alloy Forge designs enclosures for circuit boards on a B-rep kernel. Typical run: read_board (a STEP file), apply_ops [{"op":"design_enclosure","asset":"a1"}], build, check (the scorecard is the judge), export step/3mf/report/scorecard to paths. Change the design only through apply_ops; read_ops_reference lists the ops.',
});
serveStdio({ server, input: process.stdin, write: writeOut, onEnd: () => { tools.dispose(); process.exit(0); } });
process.stderr.write(`alloy-mcp: ready (root ${tools.root})\n`);
