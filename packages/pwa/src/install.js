// Installing the app from the browser. Chromium (Android, desktop) hands the page an install prompt; iPhone and iPad have none, so there the
// person adds it from the Share menu and the page can only show the steps. State and words; the app draws them.
import { detectPlatform } from './platform.js';

// The browser may offer the prompt before the app has started, so it is caught as soon as this file loads.
let caught = null; const waiting = new Set();
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); caught = e; for (const f of waiting) f(); });

/**
 * { state, subscribe(fn), prompt(), steps() }
 * state = { installed, how: 'prompt' | 'steps' | 'none', platform }
 *   installed  this window is the installed app, or it was installed from this page a moment ago
 *   how        'prompt': prompt() shows the browser's own dialog; 'steps': show steps(); 'none': this browser cannot install (or it is installed)
 */
export function createInstall({ win = globalThis.window, app = 'the app', native = null, takeCaught = () => caught } = {}) {
  const platform = detectPlatform(win), subs = new Set();
  const st = { installed: platform.standalone || !!native, how: 'none', platform };
  const settle = () => { st.how = st.installed || platform.inApp ? 'none' : takeCaught() ? 'prompt' : platform.apple || platform.os === 'android' ? 'steps' : 'none'; };
  const emit = () => { settle(); for (const f of subs) { try { f(st); } catch (_) { /* a view must not break the state */ } } };
  settle(); waiting.add(emit);
  if (win && win.addEventListener) win.addEventListener('appinstalled', () => { st.installed = true; caught = null; emit(); });
  /** Show the browser's install dialog (call it from a tap). Resolves 'accepted', 'dismissed' or 'unavailable'. A prompt can be used once. */
  async function prompt() {
    const p = takeCaught(); if (!p) return 'unavailable';
    caught = null;
    try { await p.prompt(); const { outcome } = await p.userChoice; emit(); return outcome; } catch (_) { emit(); return 'unavailable'; }
  }
  return { state: st, subscribe: (f) => { subs.add(f); return () => subs.delete(f); }, prompt, steps: () => installSteps(platform, app) };
}

/** The steps to install by hand, in order, for the browser in use. */
export function installSteps(platform, app = 'the app') {
  if (platform.apple) return [
    platform.browser === 'safari' && platform.os === 'ios' ? 'Tap Share. It may be behind the ••• button.' : 'Tap Share.',
    'Choose Add to Home Screen. It may be under More.',
    `Tap Add, then open ${app} from its icon.`,
  ];
  if (platform.os === 'android') return ["Open the browser's menu.", 'Choose Install or Add to Home screen.', `Open ${app} from its icon.`];
  return [];
}
