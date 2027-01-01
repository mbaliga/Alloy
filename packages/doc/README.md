# @alloy/doc

The document base every Alloy app can share: typed ops with locks and authorship, undo and redo, ids that stay unique across branches, and files that diff cleanly in git. Plain ES modules with no dependencies and no imports from outside this folder (`packages/core/test/boundary.test.mjs` keeps it so). It knows nothing about enclosures, streets or walls: each app brings its own ops. Licensed under the [Alloy Paid Commercial Licence](LICENSE).

Alloy Draft is built on it. Plan, Build and Forge each still have their own `applyOps`; this package is what they can move onto, one at a time (see "Adopting it" below).

## What is in it

| Module | Exports | What for |
| --- | --- | --- |
| `src/ops.js` | `defineOps(defs, options)`, `applyOps(registry, doc, ops, { actor, now, random })`, `tryOps(...)`, `OpError`, `actorOf`, `ACTORS` | The op registry and the one way a document changes. |
| `src/history.js` | `createHistory({ cap, most })` | Undo and redo for the open document (snapshots with labels, a cap by number and by weight, merged typing). |
| `src/ids.js` | `newId(prefix)`, `isId`, `nextMark(counters, prefix)`, `seedMarks(marks)` | Permanent random ids, and the short marks people read ("n16"). |
| `src/serialise.js` | `stringify(doc, { first, lines, indent })`, `canonical`, `readFile(text, opts)`, `checkFormat(data, opts)` | Stable text for git, and the "is this our file" checks. |
| `src/index.js` | all of the above | One import. |

### Ops

```js
import { defineOps, applyOps } from '../../packages/doc/src/index.js';

const OPS = defineOps({
  add_wall: {
    clean(op, doc, ctx) { /* check against doc, throw new Error('plain reason') to refuse */ return { op: 'add_wall', id: ctx.newId('w'), mark: ctx.mark('w'), a: op.a, b: op.b }; },
    apply(doc, op) { doc.elements.push({ id: op.id, mark: op.mark, type: 'wall', a: op.a, b: op.b }); }, // doc is a private copy
    say: (op) => `Wall ${op.mark} added`,          // one sentence for the log, read before the step
  },
  remove: { clean, apply, say, targets: (op) => [op.id] }, // a locked target refuses the step
  unlock: { by: ['person'], clean, apply, say },             // only a person may take it
}, { locked: (doc, id) => doc.elements.some((e) => e.id === id && e.locked), label: (doc, id) => nameOf(doc, id) });

const { doc, steps, log } = applyOps(OPS, current, ops, { actor: { kind: 'model', name: 'claude-sonnet-5-5', request: prompt } });
```

- **All or nothing.** Every op is checked for a known name and an allowed actor before any runs; then each is cleaned, checked against the locks and applied to one copy. The first refusal throws an `OpError` with a plain message, `index` (which step) and `op` (its name), and the document passed in is never changed. `tryOps` returns `{ ok: false, error, index, op }` instead of throwing. A `TypeError` or `ReferenceError` inside an app's op is a bug and is thrown as it is, not dressed as a refusal.
- **Locks.** `targets(op, doc)` names the ids a step changes; if `locked(doc, id)` is true for any, the step is refused with "*label* is locked. Unlock it first." The default `locked` reads `doc.locks` (a list of ids).
- **Authorship.** `actor` is `'person'`, `'rules'`, `'model'` or `{ kind, name?, request? }`. A model step must carry the request that caused it, or it is refused. Each returned step is `{ id, op, by, at, say }`: a permanent step id, the cleaned op, the actor, the time (`now()`, ISO text) and the sentence.
- **Ids are made in `clean`.** `ctx.newId(prefix)` and `ctx.mark(prefix)` put the new id and mark into the cleaned op, so the recorded step replays to the same document. Mark counters live in `doc.marks` (`options.marks` to rename the key) and only go up.

### Ids

`newId('w')` gives `w_` and 16 characters of base 32 (80 random bits from `crypto.getRandomValues`). Deleting `w_…` and adding another never reuses it, and two branches that each add a wall never make the same id. The visible mark (`w17`) is for people only: it is not reused on one line of work, but two branches may hand out the same mark, which is harmless because the id is the identity (a merge can renumber marks). `seedMarks(['n3', 'n16'])` gives `{ n: 16 }` for a file that has marks but no counters yet.

### Undo and redo

`const h = createHistory({ cap: 120 })`; before a change, `h.record(before, 'Wall w3 moved', { merge })`; `h.undo(current)` and `h.redo(current)` give `{ doc, label }` or `null`. A record with the same `merge` key straight after the last one is folded into it, so typing a name is one undo. With `most`, each record says what it costs to keep (`size`) and the oldest go when all of them weigh more.

For large documents, `defineOps(defs, { copy })` takes the app's own way to copy the document before the steps run. An app whose ops replace values and never write into them can copy only the lists and the things in them; Alloy Draft does, and afterwards puts the untouched layers of the old document back into the new one, so an undo step holds only what changed.

### Files

`stringify(doc, { lines: ['steps', 'elements'] })` puts the keys in a fixed order (`format`, `version`, `id`, `type`, `name` first, then A to Z, at every level), drops `undefined`, writes `-0` as `0`, refuses `NaN`, and puts each item of the named lists on one line: changing one element changes one line of the file. It is plain JSON. `readFile(text, { format: 'alloy-plan', version: 2, name: 'Alloy Plan', thing: 'plan' })` returns the data or throws "This is not an Alloy Plan file.", "This plan is damaged: …" or "This plan was made with a newer version of Alloy Plan. Update Alloy Plan to open it." (`formatKey`/`versionKey` for files that use other keys, like Build's `app` and `v`).

## Adopting it

One app at a time, each in its own session, with that app's tests unchanged and green.

1. **Ops.** Move each `case` of the app's `clean`/`normal` switch into a `defineOps` entry (`clean` keeps its checks and messages; `apply` is the matching branch of `resolve` or the reducer; `say` is the existing log sentence). The app's `applyOps(doc, ops, { by })` becomes a thin wrapper over this one, so callers do not change. Plan's `USER_ONLY` becomes `by: ['person']`; Build's `locked: true` on elements becomes the `locked` option.
2. **Ids.** Replace the counting `freeId`/`nextId` with `ctx.newId(prefix)` for the id and `ctx.mark(prefix)` for the visible name. Old files keep their ids (`s1`, `n16`): they are already unique within the file; call `seedMarks` on open so new marks continue after them. Anything that finds an element by what the user or the model typed should accept the mark as well as the id.
3. **Authorship.** Pass `actor` from the caller: the UI sends `'person'`, the rules reader `'rules'`, the model turn `{ kind: 'model', name: cfg.model, request: prompt }`. Keep the returned `steps`: they are what version history stores.
4. **Undo.** Replace the app's undo arrays with `createHistory({ cap })`.
5. **Saving.** Write with `stringify(doc, { lines: [...] })` (Plan: the steps of each option; Build: `elements`), read with `readFile`. Keep large data (Plan's base map) in its own file, as the history notes ask.

What the version-history work can rely on: ids from `newId` never repeat across branches; each step says who made it, when, and for a model the request; `stringify` gives byte-identical text for equal documents, one list item per line.

## Tests

`npm test` here (or `npm run test:doc` in `forge/`, and Forge's `npm test`) runs `test/doc.test.mjs` with a small made-up document.
