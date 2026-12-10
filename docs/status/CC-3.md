# CC-3 status: E2 tool registry and CLI

Branch `claude/cc-3-registry-cli`, from main after CC-2 (PR #58) merged. Prerequisite `docs/status/CC-2.md` was on main.

**No model key was set in this environment.** The CLI's model path (design loop with a key) is built and tested against an injected loop, but has never run against a real model. The rules reader path ran end to end on a real kernel.

## Done list

| Done item | State | Proof |
| --- | --- | --- |
| One registry (read, apply ops, build, check, render, export) | MET | `forge/src/tools/registry.js` (seven tools: read_project, read_board, apply_ops, build, check, render, export; argument checks; `call` never throws); `test_tools.mjs` (listing, arg checking, atomic and lock-respecting apply_ops, build/check/render/export on the real OCCT kernel, CC-1 invalid fillet reported, tools never throw). Render is a headless SVG painter (`src/tools/render-svg.js`), not the app's WebGL view |
| ... used by the in-app agent | PARTLY | `ai.assist` applies the agent's ops through `apply_ops` (`src/ai.js`, wired in `src/main.js` via `agentTools()`); tests "ai.assist applies ... through the registry" and "main.js applies ... through the registry". The agent does not call read, build, check, render or export through the registry, and the model is not handed `tools.list()`; the app's own build, check and export UI keep their code |
| ... and a command line | MET | `forge/cli/run.mjs`, bin `alloy-forge`; delivery (build, check, export) and, on the rules path, `apply_ops` all go through the registry. On the model path the design loop makes the variants outside the registry |
| `alloy-forge run --board b.step --brief brief.md --variants 3 --out out/` writes STEP, 3MF, scorecard and report with no browser | MET | `test_cli.mjs` "alloy-forge run ... --variants 3": per variant a valid STEP, a 3MF zip, scorecard JSON, a one-page report with 4 inline SVG images and no scripts or external links; nothing printed by the kernel; exit 0 |
| The in-app agent calls the same registry | PARTLY | As above: the same registry, for `apply_ops` only |

## Behaviour worth knowing
- Without a key the variants are the rules reader at up to three sizes (the brief's size words only set the order); the CLI and `summary.json` say so. With `ALLOY_FORGE_KEY` or `ANTHROPIC_API_KEY` the design loop makes them. The key never reaches a file or the output (test).
- Exit codes: 0 best variant passes every hard check; 1 none does (including a failed STEP export); 2 usage error.
- `--out`: this command clears its own `variant-N/` folders and `summary.json` first; other files are left alone.
- The registry fixes who is acting (`ai`, or the host's own choice in `env.actor`); a caller of `apply_ops` cannot ask to be `user`.

## Test state
`node --test test_tools.mjs test_cli.mjs`: 21 pass. Full `cd forge && npm test`: see the PR (run on the final commit).

## Review
Two roles after the build: a read-only attacker and a fresh verifier working from the Done list. Found and fixed: caller-chosen `actor` let a model reach user-only ops; a failed STEP export still passed; stale files in a reused `--out`; a rejected model key reported as a build failure; an empty STL export (the Blob was not read); a test expectation of mine that did not match the brief. The verifier's PARTLY marks on the in-app agent stand, and the registry header was corrected to say so.

## Outside the CC-3 row
- `forge/package.json`: `bin`, `alloy-forge` and `test:tools` scripts, and the two test files added to `npm test`.
- `forge/cli/` (the new CLI) and `forge/src/tools/` are new; `src/main.js` and `src/ai.js` changed (both inside `forge/src`).

## Not done
- Exposing the registry through the extension API (`src/ext/api.js`, `api-spec.js`, `docs/EXTENSION_API.md`): not done.
- `src/occt/session.js` and `forge/src/loop/` untouched.
- Real-model CLI run (no key).
- The in-app agent using read/build/check/render/export through the registry.
