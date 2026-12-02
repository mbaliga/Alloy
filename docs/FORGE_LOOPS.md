# Forge loops: library, history, canvas

A **loop** is a design process Forge can run on the open project: a model proposes typed ops, Forge applies and builds them, deterministic
checks verify, reviewers and a critic say what they think, a person approves, and the result is applied as one undoable change. The model
never edits geometry directly; locks hold. A loop is a LoopDefinition v2 (the vendored engine in `forge/src/loop/` runs it).

**One core, shared.** The designer itself (drafts and edits with undo, validation, the library, the loop file format, the compatibility check) is `designer.js`, `library.js` and `compat.js` in `Shared-Libraries-asoc` `web/loop-engine`, vendored here with the rest of the engine (see its `DESIGNER.md`). `forge/src/loop-library.js` is only Forge's part: its step kinds, its profile (what it can run) and the loops it ships. Another app's designer edits the same loops the same way; only the screens differ.

The Loop pane has four views: **Run** (the form and the trace), **Library** (a table of every loop: where it is from, its steps, how often it
has run, the last result), **History** (every run, newest first, with a "Run again") and **Canvas** (design a loop).

## Steps

| Step | What it does | Rules |
|---|---|---|
| Start, End | where a run begins and stops | one each, fixed |
| Designer | the model proposes typed ops (prefers `design_enclosure` for an imported board) | one, needs a prompt |
| Build | applies the ops (validated, locks enforced) and builds | one |
| Check | hard checks plus the analysis checks you switched on | one |
| Reviewer | a model reads the built design with its own question; low scores block finishing and its notes go to the designer | any number, needs a Check |
| Critic | scores 0 to 10 against the style brief | at most one, needs a Check |
| Approve | a person approves before it is applied | at most one |
| Apply | applies the result to the project | one |

Wires can carry a test (for example "checks pass", "the reviewer is satisfied", "you approve"); a step with several ways out needs a test on all
but one, and the one without a test is where the loop goes otherwise. `validateLoop` (`src/loop-library.js`) runs the engine's validator plus these
rules, and a loop that does not validate cannot be saved. The canvas cannot make a step Forge has no executor for.

## What ships

`forge/loops/*.loop.json`, written by `node tools/make-loops.mjs` from the step model so they are valid by construction:

- **Enclosure design**: the general loop.
- **Cell-structure external enclosure** (`asoc.cell-enclosure`): the A System of Cells language, a Voronoi cell skin that is also the structure, rounded,
  ports open, vents folded into the cells; a cell reviewer, a style critic and your approval.
- **Compact cell enclosure**, **Cooling-first cell enclosure**, **Rugged cell enclosure**: the same language with a different priority and reviewer.
- **Quick cell pass**: design, build, check, apply; no critic, no approval; for a first look.

The ASoC style brief and prompts are the author's reading of "cell structure" from the enclosure generator's `cell` style; edit them on the canvas
(duplicate first: shipped loops are read-only).

## Loops from other apps, and what Forge can run

A loop file is the same format in every app, so a loop made elsewhere imports here. Whether it runs here is a separate question, answered per step by the shared compatibility check against Forge's profile: the Library table's **Fits** column shows it (*Fits*, *Needs a model*, *Fits, without some steps*, *Needs a provider*, *Not for this app*), and the canvas marks the steps that cannot run (`✕`) or would be left out (`–`) with the reason and the remedy. A loop asks for capability IDs, never for MCP servers; Forge's profile lists its own (`fb.forge.*`) and whatever connected providers declare they provide. Forge has no MCP client yet, so today its profile has none. A loop that uses another app's steps imports but shows *Not for this app*; a missing reviewer is skipped (reviewers are optional); the critic and the approval decide where the loop goes, so they never are.

## Import and export

Library > Import takes one loop, a list, or `{ "loops": [...] }` as `.json`. Every loop is validated; ones that fail are named and left out; an id that
clashes with one already there gets a number. Export writes one loop or all of yours. Imported loops are data: they run only Forge's own steps, so an
imported file cannot run code. The prompts in it do go to the model you configured, so read them as you would any prompt.

## Where things are kept

Your loops and the run record are in this browser's storage (`loops`, `looprun`), never sent anywhere. The run record keeps a summary per run
(loop, goal, result, rounds, score, tokens), the last 100, and never the project.

## Not done

- The loop needs a model (a key, a local server or the device model). With "No model" the prompt box still designs enclosures by rules, but a loop cannot run.
- Steps are Forge's own; there is no step type for running arbitrary code or calling other tools from a loop (extension loop steps exist in the
  extension API but are not offered on the canvas).
- A loop cannot be shared by link; it is a file.
