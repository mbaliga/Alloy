// The Render tab: ON (owner decision 9b, 17 Dec 2026), bring-your-own-key only. Alloy provides no image model and no key and runs no image route: the
// person enters their own image provider, endpoint and key in Settings > Image model; the key stays in this browser (the chat key's rule: kept for the
// visit, remembered on this device only when asked) and goes only to that endpoint. Nothing is sent until an image model is set and Generate is pressed.
// RENDER_ENABLED is the one switch for a build that must ship without the tab (no RENDER tab, no pop-out window, no pane, no Settings image section,
// mountRender never called, providers.js refuses to send). Node tests can override it with setRenderEnabled(true|false|null).
let override = null;
export const RENDER_ENABLED = true; // the shipped default
export const renderEnabled = () => (override !== null ? override : RENDER_ENABLED);
export function setRenderEnabled(v) { override = v === null || v === undefined ? null : !!v; }
