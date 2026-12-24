# packages/history

Version history for the Alloy apps, kept on the person's device as real Git objects. No dependencies, no server. The design and its reasons are in [docs/ALLOY_HISTORY.md](../../docs/ALLOY_HISTORY.md).

| File | What it holds |
| --- | --- |
| `src/bytes.js`, `src/objects.js`, `src/pack.js` | SHA-1, zlib, blobs, trees, commits, tags, packs and bundles, byte for byte as Git writes them |
| `src/store.js` | The browser's database, or memory |
| `src/repo.js` | Files to a tree and back, the order of versions, the version two branches last shared |
| `src/doc.js` | A design as text with one thing to a line; what differs; bringing two together |
| `src/session.js` | Everything a person can do: versions, branches, clones, comparing, syncing |
| `src/remotes.js` | A Git server, GitHub, a folder |
| `src/graph.js`, `src/panel.js` | The picture of the history and the panel both apps show |

## Using it in an app

1. Write an adapter like `plan/src/history.js` or `alloy-build/src/history.js`: files, sets of things with ids, and words for what changed.
2. Call `createHistory({ app, get, set, show, select, save, say, blip })` once the first design is open, then `open()`.
3. Tell it what happens: `step(log, 'you' or 'ai')`, `back()` and `again()` for undo and redo, `begin(before)` when another design is opened, `before()` and `asked(request)` around a request to a model. Refuse changes while `looking` is true.

## Tests

`npm test` needs Node 20 and Git. It checks every format against Git, and the connections against Git's own server program, a stand-in for GitHub and a real folder. `node test/ui.mjs` runs both built apps in Chrome, Firefox and WebKit (`PLAYWRIGHT` and `CHROME` say where they are).
