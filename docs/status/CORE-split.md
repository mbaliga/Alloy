# CORE-split · The shared core without Forge's enclosure code

Branch `claude/core-split`, from `main` at `33bc62f1`. The owner chose "Split only": the split, no Draft work. Nothing under `forge/src/loop/` changed; `packages/core/src/offline-msg.js`, `packages/site`, any history folder, and `plan/` and `alloy-build/` beyond three import lines were not touched. No licence text, tolerance, threshold or validity label changed; no dependency was added.

## Done list (from the session brief)

| Item | Status | Proof |
| --- | --- | --- |
| 1. Model connection without Forge's prompts: a module in `packages/core` whose import closure has no enclosure code; `ai.js` keeps Forge's prompts and re-exports the moved names; Plan and Build import the new module (import lines only); BYOK, no telemetry, keys in the browser unchanged | MET | `packages/core/src/models.js`. Boundary test "the model connection (models.js) reaches no enclosure code": its closure is exactly `models.js`, `model-images.js`, `device-model.js`, `native.js`, no third-party module. `packages/core/test/models.test.mjs` (5 tests): key rules, one request only to the configured endpoint with the configured key and the app's own instructions, no request without instructions/key/model, and `ai.js` re-exporting the same objects while its `callModel` still defaults to Forge's prompt. Plan: `plan/src/ui/main.js` line 19; Build: `alloy-build/src/app.js` line 4, `alloy-build/src/ai.js` line 3. Boundary test "Plan and Build take the model connection from models.js, not from Forge's ai.js". |
| 2. `packages/doc`: generic, small, dependency-free: op registry, all-or-nothing `applyOps` with locks, undo/redo with a cap, ids unique across branches with visible marks, authorship per step, stable serialiser, format/version check; tests; in Forge's `npm test`; README with an adoption guide; a note for the reviews | MET | `packages/doc/src/{ops,history,ids,serialise,index}.js`, `packages/doc/test/doc.test.mjs` (10 tests), `packages/doc/README.md`, `/mnt/project-files/alloy-review/core-split.md`. Forge `package.json`: in `test` and a new `test:doc`; root workspace `packages/doc` (so `npm run test:packages` runs it). Not adopted by any app (by the brief). |
| 3. Boundary test fails if the model module reaches enclosure code, and if `packages/doc` imports anything outside itself | MET | `packages/core/test/boundary.test.mjs` tests 7, 8 and 9. Break pass: adding `import { TYPES } from './model.js'` to `models.js` failed test 7; an import of `../../core/src/expr.js` and one of `node:fs` in `packages/doc/src/ids.js` each failed test 9; pointing Plan's import back at `ai.js` failed test 8. All reverted. |
| Licence | MET | `packages/doc/LICENSE` is a copy of `packages/core/LICENSE` (Alloy Paid Commercial Licence). `check-licences.py` lists it under the commercial text; `check-licences.test.py` copies it. |

## What moved

From `packages/core/src/ai.js` to the new `packages/core/src/models.js`, code unchanged except where said: `PROVIDERS`, `extractJSON`, `needsKey`, `noModel`, `hostedSample`, `callModel`, `testModel`, `explainModelError`.

- `callModel(cfg, messages, signal, system, meta)` in `models.js` takes the app's instructions as a required argument and refuses (before any request) without them. `ai.js` keeps a `callModel` with the old signature whose `system` defaults to Forge's `systemPrompt()`, so every Forge caller behaves as before. `assist`, `resolveField`, `systemPrompt` and `FIELD_SYSTEM` stay in `ai.js`.
- `model-images.js` and `device-model.js` did not move: they were already plain provider plumbing with no enclosure imports. `models.js` imports them and re-exports the image helpers, so an app needs one import.
- The page-touching glue entry in the boundary test moved from `ai.js` to `models.js` (where `hostedSample` reads `window.claude` now).

## `packages/doc` API

- `defineOps(defs, { locked, label, marks })` where each op is `{ clean(op, doc, ctx), apply(doc, op, ctx), say(op, doc), targets?(op, doc), by? }`.
- `applyOps(registry, doc, ops, { actor, now, random })` → `{ doc, steps, log }`; throws `OpError` (`message`, `index`, `op`) and leaves `doc` unchanged on the first refusal; `tryOps` answers instead. Unknown op names and actor restrictions are checked for every op before any runs. A locked target refuses with "… is locked. Unlock it first."
- Authorship: `actor` is `'person' | 'rules' | 'model'` or `{ kind, name, request }`; a model step without its request is refused. Each step is `{ id, op, by, at, say }`.
- Ids: `newId(prefix)` (80 random bits, base 32, never reused across branches), `ctx.newId`/`ctx.mark` inside `clean` so steps replay identically, mark counters in the document that only go up, `seedMarks` for old files.
- `createHistory({ cap })`: `record(before, label, { merge })`, `undo(current)`, `redo(current)`, `canUndo`, `canRedo`, `labels`, `clear`.
- `stringify(doc, { first, lines, indent })` (fixed key order, one item per line for named lists, plain JSON), `canonical`, `readFile(text, { format, version, name, thing, formatKey, versionKey })`, `checkFormat`.

## Tests run here

| Command | `main` (`33bc62f1`, clean worktree, same `node_modules`) | This branch |
| --- | --- | --- |
| `cd forge && npm run build` | passes; service worker 35 files | passes; 35 files, same names |
| `npm test`: the `node --test` list | 1179 tests, 1178 pass, 0 fail, 1 skipped | 1197 tests, 1196 pass, 0 fail, 1 skipped (the 18 new: boundary 3, models 5, doc 10) |
| `npm test`: follow-on headless suites | 11, 4, 13, 11, 12, all pass | 11, 4, 13, 11, 12, all pass |
| `npm test`: `test_ui_*` scripts | SKIP (no Playwright here) | the same SKIP lines |
| `npm run test:analysis` | 251 of 252 pass, 1 DIVERGE (documented), 2 skipped (need runner); exit 0 | the same report, line for line apart from timings: 251 of 252, 1 DIVERGE, 2 skipped; exit 0 |
| `npm run test:packages` (root, no root install) | n/a | core 17, doc 10, kernel 3, mcp 11, solver2d 71: all pass |
| Plan `npm test` | 46 of 46 | 46 of 46 |
| Build `npm test` | 56 of 56 | 56 of 56 |
| `python3 .github/workflows/check-licences.py` and its test | pass | pass, 8 tests |
| `node tools/copy-audit.mjs` | 33 over limit | the same 33 findings |

Plan and Build were installed with `npm ci` in their folders (lockfiles present).

### `dist/` of Forge

Same 36 files. Byte-identical except `app.js` (3,014,335 → 3,014,492 bytes: the minifier renames identifiers because the module order changed; the code moved verbatim apart from the `ai.js` wrapper and the instructions check, see `git diff 33bc62f -- packages/core/src/ai.js packages/core/src/models.js`) and `sw.js` (same size, new version hash).

### Bundle sizes of Plan and Build

| App | File | Before | After |
| --- | --- | --- | --- |
| Plan | `dist/index.html` | 1,852,176 bytes (app 1009 KB) | 1,751,256 bytes (app 910 KB): −100,920 bytes |
| Build | `dist/app.js` | 1,993,922 bytes | 1,966,816 bytes: −27,106 bytes |

Plan's bundle now holds four `packages/core` files (`models.js`, `model-images.js`, `device-model.js`, `native.js`). Build's still holds Forge's document model and the enclosure template: `packages/kernel/src/kernel.js` imports `TYPES` and `fieldsFor` from `packages/core/src/model.js`, which brings the template, organic recipes and extension templates. That is the next split (owner question 2).

## Not done

- No app adopts `packages/doc` (by the brief: Plan's and Build's threads are working in those folders, and Forge's `model.js` is large). The adoption guide is in `packages/doc/README.md`.
- `docs/ALLOY_FAMILY.md` still says the shared-package plan is "not started" and lists only S1 to S5; not edited here (plan files are edited in close-outs).
- No browser here: the Playwright UI scripts skip, as on `main`. Plan's and Build's `test:ui` were not run.
- Plan's `build.mjs` still stubs `d3-delaunay` for the template it no longer reaches; harmless, left alone (outside the import lines).

## Owner questions

1. Merge order: this branch changes three import lines in `plan/` and `alloy-build/`. If Plan's or Build's open work touches those lines, whichever merges second needs a one-line rebase.
2. Next split: take the kernel's dependency on Forge's document model out (so Build stops carrying the enclosure template), before or with Draft?
