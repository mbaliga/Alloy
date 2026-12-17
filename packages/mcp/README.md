# Alloy MCP server

Alloy Forge's tool registry (`forge/src/tools/registry.js`) as a [Model Context Protocol](https://modelcontextprotocol.io) server over stdio, so an outside agent such as Claude Code can read a board, design an enclosure, build, check and export it with no browser. Milestone CORE-2 in `docs/BUILD_PLAN.md`.

The registry does the work; this package adapts it to an MCP client on the same machine. It has no dependencies of its own and uses Forge's (`cd forge && npm ci` first). It makes no network calls and sends no telemetry.

## Run

```sh
node packages/mcp/bin/alloy-mcp.mjs --root <folder>
```

`--root` is the only folder the tools may read boards and projects from and write exports to (default: the current folder). Paths outside it, including through `..` or a link, are refused.

To use it from Claude Code, from the folder that holds your board:

```sh
claude mcp add alloy -- node /path/to/alloy/packages/mcp/bin/alloy-mcp.mjs --root .
```

## Tools

| Tool | What it does |
| --- | --- |
| `read_ops_reference` | The typed ops vocabulary `apply_ops` accepts. |
| `new_project` | Start an empty design on the B-rep (OCCT) kernel. |
| `open_project`, `save_project` | Open or save an `.alloy.json` project, the app's own format. Locks set in the app stay in force. |
| `read_project` | The design without geometry. |
| `read_board` | Read a STEP board (a path, or base64) into the design as an asset and list its parts. |
| `apply_ops` | Apply typed ops: validated, lock-checked, all or nothing. The only way to change the design. |
| `build` | Build on the kernel; reports bodies, validity and any failing feature. |
| `check` | The exact checks; returns the scorecard. |
| `render` | The standard views as SVG, inline or written to a folder. |
| `export` | `step`, `3mf`, `stl`, `report` or `scorecard`, written to a path or returned inline. |

A typical run: `read_board {"path":"board.step"}`, `apply_ops {"ops":[{"op":"design_enclosure","asset":"a1"}]}`, `build`, `check`, then `export` each format to a path.

## Behaviour worth knowing

- One design per server process. Requests run one at a time, in order; `ping` is answered at once.
- The client acts as the `ai` actor: it cannot reach user-only ops (extensions, risk history) or change anything the user locked.
- A tool that fails returns a result with `isError: true` and a plain message. An unknown tool is a JSON-RPC error (-32602).
- Protocol versions 2025-06-18, 2025-03-26 and 2024-11-05. JSON-RPC batches are refused.
- stdout carries protocol messages only; anything Forge or the kernel prints goes to stderr.

## Tests

```sh
cd forge && npm run test:mcp
```

`test/protocol.test.mjs` covers the protocol layer and the stdio framing with fake tools. `test/mcp.test.mjs` starts the server as a child process and drives it over stdio on the real kernel with a synthetic board. Both also run in `cd forge && npm test`.

## Licence

The [Alloy Paid Commercial Licence](LICENSE), as for the other shared packages. See [LICENSING.md](../../LICENSING.md).
