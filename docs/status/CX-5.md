# CX-5 · CORE-2 · MCP server

The prerequisite `docs/status/CC-3.md` was present on `main`. The server is in `packages/mcp` (new). It is a hand-written stdio JSON-RPC 2.0 server over the E2 tool registry (`forge/src/tools/registry.js`) and adds no dependency. It makes no network call and sends no telemetry.

| CORE-2 Done item | Status | Evidence |
| --- | --- | --- |
| Claude Code builds, checks and exports an enclosure through MCP alone. | MET, for an MCP client over stdio. Not run with a live Claude Code model session. | `packages/mcp/test/mcp.test.mjs`, test "CORE-2: an MCP client builds, checks and exports an enclosure through MCP alone". It starts the server as a child process and speaks newline-delimited JSON-RPC over its stdio, as Claude Code does. It reads a synthetic STEP board by path, designs the enclosure with the typed op `design_enclosure`, builds (every body valid), checks (passes every hard check), renders four SVG views to files and exports STEP, 3MF, STL, the scorecard and the report to paths. It also asserts that every line on stdout is a JSON-RPC message. Claude Code's own `claude mcp list` health check reported the server as connected (run once by hand with a throwaway `HOME`; not in CI). No model session drove the tools, because that needs a model call this session did not make. |
| Over the E2 registry, stdio first. | MET | `packages/mcp/src/forge-tools.mjs` sends read_project, read_board, apply_ops, build, check, render and export to `createToolRegistry`, and the client acts as `ai`, the registry's default. The transport is `packages/mcp/src/stdio.mjs`. |

## Tools

The registry's seven tools, plus `read_ops_reference` (the ops vocabulary, from `systemPrompt()` in `forge/src/ai.js`), `new_project`, `open_project` and `save_project` (the app's `.alloy.json` format). Boards and outputs move by path, restricted to the folder given with `--root`, or as base64. The only way to change the design is `apply_ops`.

## Break

Each break below is a test that passes.

- Bad JSON, a line cut short, a non-2.0 message, no method, a bad id, a batch, an unknown method, and requests before `initialize`. Each gets the right JSON-RPC error and the server keeps going (`protocol.test.mjs`, and the "break: bad JSON..." test in `mcp.test.mjs`).
- An unknown tool returns -32602. Bad arguments, an unknown argument such as `actor`, invalid ops, a half-valid list of ops, and the user-only ops `set_extension` and `clear_risk_history` each return `isError`. The design is unchanged afterwards.
- A feature the user locked in the app stays locked after `open_project`. Editing it, removing it, unlocking it and running `design_enclosure` again are all refused, and the design still builds ("break: a feature the user locked...").
- Paths are checked for reading and writing: `..`, absolute paths outside the root, a link to a file outside, a link to a folder outside, new folders under such a link, a dangling link, and a folder given as a file name are refused. Nothing is written outside the root ("break: paths stay inside the root...").
- The CC-1 invalid fillet build reports its failing feature over MCP. The check fails and the report says so; nothing passes silently.
- Requests sent without waiting run in order on one document. A line over the size limit is dropped with one error. Multibyte characters split across chunks are joined correctly.

## Verify

I reread the Done list and checked each item against the files above. A fresh agent did not verify it: this session ran as the Codex lane, which runs the roles in order inside one task.

## Run the focused tests

```sh
cd forge
npm ci
npm run test:mcp
```

`npm run test:mcp`: 11 pass, 0 fail (about 15 seconds). Both test files were also added to the headless list in `npm test`. The full `npm test` result is in the pull request.

## Not done

- No live Claude Code session drove the tools with a model (see the first row).
- No HTTP transport. CORE-2 says stdio first.
- No MCP resources or prompts. The ops vocabulary is a tool (`read_ops_reference`).
- No CI hook. `forge.yml` runs `npm test` on every pull request, which now includes these tests. Its push filter on `main` does not list `packages/**`, so a push that touches only `packages/mcp` does not trigger it. The plan does not ask for a hook, so none was added.
- `packages/mcp/LICENSE` is a byte-identical copy of the approved commercial licence, as in the sibling packages. `.github/workflows/check-licences.py` does not list it yet. That script belongs to the CI lane and is not part of this row.
- The server does not cancel a running build (`notifications/cancelled` is ignored) and does not paginate `tools/list` (there are 11 tools).

## Outside `packages/mcp`

- `forge/package.json`: a `test:mcp` script, and the two test files added to `npm test`.
- `docs/status/CX-5.md` (this file).

No file in `forge/src` or `forge/templates` changed.
