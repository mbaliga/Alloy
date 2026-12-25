# Third-party components

Alloy Draft itself is under the [Alloy Paid Commercial Licence](LICENSE). It includes one third-party library at run time, for combining shapes.

| Component | Licence | How it is used |
|---|---|---|
| `packages/doc`, `packages/pwa` (`keep.js`), `packages/core` (`tokens.js`) | [Alloy Paid Commercial Licence](../LICENSE) | The document base (typed ops, undo, locks), keeping the drawing on the device, and the theme; bundled into the page |
| `packages/tokens` | [MIT](../packages/tokens/LICENSE) | Theme colours; bundled into the page |
| Alloy mark (`../forge/brand/`) | Own work | Logo and favicon |
| [polygon-clipping](https://github.com/mfogel/polygon-clipping) 0.15.7 | MIT | Union, subtract, intersect and exclude of shape outlines; bundled into the page |
| [splaytree](https://github.com/w8r/splay-tree) 3.2.4 | MIT | Used by polygon-clipping; bundled |
| [robust-predicates](https://github.com/mourner/robust-predicates) 3.0.3 | Unlicense | Used by polygon-clipping; bundled |
| [esbuild](https://github.com/evanw/esbuild) | MIT | Build tool only, not shipped |
