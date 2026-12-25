// Which device and browser this page runs in, for the few places where phones differ (installing, saving a file, picking a file, storage).
// Pure: the window is passed in. Feature checks come first wherever one exists; the names below are only used where there is no feature to test.

/**
 * { os: 'ios' | 'ipados' | 'android' | 'desktop', apple, mobile, standalone, browser: 'safari' | 'chrome' | 'samsung' | 'firefox' | 'edge' | 'other', inApp }
 *   apple       iPhone or iPad: every browser there keeps data by WebKit's rules
 *   standalone  opened from its own icon (a Home Screen web app, or an installed app on Android or desktop)
 *   inApp       a page opened inside another app (Instagram, Gmail...), which cannot install anything
 */
export function detectPlatform(win = globalThis.window) {
  const nav = (win && win.navigator) || {}, ua = String(nav.userAgent || ''), touch = nav.maxTouchPoints || 0;
  // iPadOS Safari says it is a Mac; a Mac has no touch screen
  const os = /iPhone|iPod/.test(ua) ? 'ios' : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? 'ipados' : /Android/.test(ua) ? 'android' : 'desktop';
  const apple = os === 'ios' || os === 'ipados';
  const mode = (m) => { try { return !!(win.matchMedia && win.matchMedia(`(display-mode: ${m})`).matches); } catch (_) { return false; } };
  const standalone = nav.standalone === true || mode('standalone') || mode('minimal-ui') || mode('window-controls-overlay');
  const inApp = /FBAN|FBAV|Instagram|Line\/|GSA\/|; wv\)/.test(ua) || (apple && !standalone && !/Safari\//.test(ua));
  const browser = /SamsungBrowser/.test(ua) ? 'samsung' : /Firefox|FxiOS/.test(ua) ? 'firefox' : /Edg(A|iOS)?\//.test(ua) ? 'edge' : /Chrome|CriOS/.test(ua) ? 'chrome' : /Safari/.test(ua) || apple ? 'safari' : 'other';
  return { os, apple, mobile: os !== 'desktop', standalone, browser, inApp };
}

/**
 * Phones and tablets match a file picker's `accept` list against the types the system knows. STEP, STL and Alloy's own files are not among
 * them, so iOS shows those files greyed out. On those devices the list is dropped just before the picker opens; the app checks the file by
 * its name and content afterwards, as it does for a dropped file. On a computer the list stays: the picker there matches by extension.
 */
export function openFilePickers(win = globalThis.window, platform = detectPlatform(win)) {
  if (!platform.mobile || !win || !win.document) return () => {};
  const onClick = (e) => { const i = e.target; if (i && i.tagName === 'INPUT' && i.type === 'file' && i.hasAttribute('accept')) i.removeAttribute('accept'); };
  win.document.addEventListener('click', onClick, true);
  return () => win.document.removeEventListener('click', onClick, true);
}
