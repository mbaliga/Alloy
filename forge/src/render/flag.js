// The Render tab is held back: it adds image-provider endpoints beyond the one model endpoint the user configures, and the owner has not approved it.
// ONE flag, OFF by default. With it off there is no RENDER tab, no pop-out window, no pane, no Settings image section, mountRender is never called and
// providers.js refuses to send. Tests turn it on with setRenderEnabled(true) (Node) or window.__ALLOY_RENDER__ = true before the page loads (browser).
let override = null;
export const renderEnabled = () => override !== null ? override : (typeof window !== 'undefined' && window.__ALLOY_RENDER__ === true);
export function setRenderEnabled(v) { override = v === null || v === undefined ? null : !!v; }
export const RENDER_ENABLED = false; // the shipped default; renderEnabled() is what the code reads
