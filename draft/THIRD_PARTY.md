# Third-party components

Alloy Draft itself is under the [Alloy Paid Commercial Licence](LICENSE). It includes two third-party libraries at run time: one for combining shapes and one for unpacking Figma files.

| Component | Licence | How it is used |
|---|---|---|
| `packages/doc`, `packages/pwa`, `packages/core` (`tokens.js`, `expr.js`, `models.js`), `packages/solver2d`, `packages/mcp` (`protocol.mjs`, `stdio.mjs`) | [Alloy Paid Commercial Licence](../LICENSE) | The document base (typed ops, undo, locks), installing and keeping the drawing on the device, the theme, expressions, the model connection, the 2D constraint solver, and the MCP plumbing of `bin/draft-mcp.mjs`; bundled into the page except the MCP parts |
| `packages/tokens` | [MIT](../packages/tokens/LICENSE) | Theme colours; bundled into the page |
| Alloy mark (`../forge/brand/`) | Own work | Logo and favicon |
| [polygon-clipping](https://github.com/mfogel/polygon-clipping) 0.15.7 | MIT | Combining outlines that are too tangled for Draft's own curves; bundled into the page |
| [splaytree](https://github.com/w8r/splay-tree) 3.2.4 | MIT | Used by polygon-clipping; bundled |
| [robust-predicates](https://github.com/mourner/robust-predicates) 3.0.3 | Unlicense | Used by polygon-clipping; bundled |
| [fzstd](https://github.com/101arrowz/fzstd) 0.1.1 | MIT | Unpacking zstd, which newer Figma files use; bundled into the page |
| [esbuild](https://github.com/evanw/esbuild) | MIT | Build tool only, not shipped |
