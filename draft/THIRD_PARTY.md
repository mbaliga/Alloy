# Third-party components

Alloy Draft itself is under the [Alloy Paid Commercial Licence](LICENSE). It includes no third-party code at run time.

| Component | Licence | How it is used |
|---|---|---|
| `packages/doc`, `packages/pwa` (`keep.js`), `packages/core` (`tokens.js`) | [Alloy Paid Commercial Licence](../LICENSE) | The document base (typed ops, undo, locks), keeping the drawing on the device, and the theme; bundled into the page |
| `packages/tokens` | [MIT](../packages/tokens/LICENSE) | Theme colours; bundled into the page |
| Alloy mark (`../forge/brand/`) | Own work | Logo and favicon |
| [esbuild](https://github.com/evanw/esbuild) | MIT | Build tool only, not shipped |
