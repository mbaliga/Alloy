// The model that lives on the phone. Two kinds, both reached through one native plugin ("DeviceLLM") that the iOS and Android app
// shells provide; on the web, or in a shell that does not have the plugin yet, nothing here is available and Forge says so.
//   system   the OS model: Apple Foundation Models (iOS 26 and later, on a device with Apple Intelligence) and Android AICore / Gemini Nano
//   gguf     a GGUF file the person downloaded (see models-catalogue.js), run by an on-device llama.cpp engine
// The contract the native side implements (Capacitor plugin methods, all promise-returning):
//   status()                     -> { system: { available, name?, reason? }, gguf: { available, reason? }, downloaded: [{ id, bytes }] }
//   generate({ system, messages, model, signal-less }) -> { text }      model: 'system' or a downloaded id
//   download({ id, url, sha256 }) -> { id, bytes }                      resumable; progress events "deviceLLMProgress" { id, done, total }
//   remove({ id })               -> {}
// Nothing is sent anywhere by this module: a download fetches only the URL the person chose; generation is local.
import { nativePlatform } from './native.js';

const plugin = (win) => { const C = win.Capacitor; return C && C.registerPlugin ? C.registerPlugin('DeviceLLM') : C && C.Plugins && C.Plugins.DeviceLLM; };

/** The plugin, or null on the web. (A shell without the native part throws "not implemented" on first use; callers show that.) */
export function deviceModel(win = globalThis.window) {
  if (!['ios', 'android'].includes(nativePlatform(win))) return null; // the on-device model is a phone feature; the desktop shell uses a local server (Ollama) instead
  const P = plugin(win); if (!P) return null;
  const wrap = async (fn) => { try { return await fn(); } catch (e) { const m = String((e && (e.message || e.errorMessage)) || e); throw new Error(/not implemented|unimplemented/i.test(m) ? 'This build of the app does not include the on-device model yet.' : m); } };
  return {
    status: () => wrap(() => P.status()),
    generate: async ({ system, messages, model }) => (await wrap(() => P.generate({ system, messages, model: model || 'system' }))).text || '',
    download: (args) => wrap(() => P.download(args)),
    remove: (args) => wrap(() => P.remove(args)),
    onProgress: (fn) => P.addListener ? P.addListener('deviceLLMProgress', fn) : null,
  };
}
