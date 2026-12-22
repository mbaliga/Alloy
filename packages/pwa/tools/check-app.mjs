// Is a built web app ready to be installed on iPhone, iPad and Android? Reads the build folder only; every Alloy web app runs it in its build
// test, so a missing icon or a changed app id is caught before a release. Returns a list of plain sentences, empty when all is well.
import fs from 'fs';
import path from 'path';

/** Width and height of a PNG, and whether it has an alpha channel. */
export function pngInfo(file) {
  const b = fs.readFileSync(file); if (b.length < 26 || b.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG: ' + file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 4 || b[25] === 6 };
}

/** checkApp('dist', { app: 'alloy-draft', id: './' }) -> [] or the problems. */
export function checkApp(dir, { app, id = './' } = {}) {
  const out = [], at = (f) => path.join(dir, f), has = (f) => fs.existsSync(at(f)), need = (ok, msg) => { if (!ok) out.push(msg); };
  for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) need(has(f), `${f} is missing`);
  if (out.length) return out;
  const html = fs.readFileSync(at('index.html'), 'utf8'), m = JSON.parse(fs.readFileSync(at('manifest.webmanifest'), 'utf8')), sw = fs.readFileSync(at('sw.js'), 'utf8');
  // the page: what iPhone and iPad read, which take their icon and title from here
  need(/<link[^>]+rel="manifest"/.test(html), 'index.html does not link the manifest');
  need(/<meta[^>]+name="viewport"[^>]+viewport-fit=cover/.test(html), 'index.html: the viewport needs viewport-fit=cover, or the app stops at the notch');
  need(/name="apple-mobile-web-app-capable" content="yes"/.test(html), 'index.html: apple-mobile-web-app-capable is missing (iOS before 26 would open a browser tab)');
  need(/name="apple-mobile-web-app-title"/.test(html), 'index.html: apple-mobile-web-app-title is missing');
  const touch = (html.match(/<link[^>]+rel="apple-touch-icon"[^>]+href="([^"]+)"/) || [])[1];
  if (!touch || !has(touch)) out.push('index.html: the apple-touch-icon is missing'); else { const i = pngInfo(at(touch)); need(i.w === 180 && i.h === 180, 'the apple-touch-icon must be 180 x 180'); need(!i.alpha, 'the apple-touch-icon must be opaque: iOS turns transparency black'); }
  // the manifest: what Android and desktop read
  for (const k of ['name', 'short_name', 'start_url', 'scope', 'background_color', 'theme_color']) need(m[k], `manifest: ${k} is missing`);
  need(m.id === id, `manifest: id is ${JSON.stringify(m.id)}, not ${JSON.stringify(id)}. It must never change: a new id is a second app on every device`);
  need(m.display === 'standalone', 'manifest: display must be standalone');
  need((m.short_name || '').length <= 12, 'manifest: short_name is cut under the icon (12 letters at most)');
  const icons = m.icons || [];
  for (const i of icons) { if (!has(i.src)) { out.push(`manifest: ${i.src} is missing`); continue; } const p = pngInfo(at(i.src)); need(i.sizes === `${p.w}x${p.h}`, `manifest: ${i.src} is ${p.w}x${p.h}, not ${i.sizes}`); if (/maskable/.test(i.purpose || '')) need(!p.alpha, `manifest: ${i.src} is maskable and must be opaque`); }
  for (const s of ['192x192', '512x512']) need(icons.some((i) => i.sizes === s && !/maskable/.test(i.purpose || '')), `manifest: a plain ${s} icon is missing`);
  need(icons.some((i) => /maskable/.test(i.purpose || '')), 'manifest: a maskable icon is missing (Android would shrink the plain one onto white)');
  // the worker
  const filled = sw.match(/const MANIFEST = (\{.*\});/); need(filled, 'sw.js is not filled in: call writeServiceWorker last in the build');
  if (filled) { const w = JSON.parse(filled[1]); if (app) need(w.app === app, `sw.js belongs to ${w.app}, not ${app}`); for (const [f, size] of w.files) need(has(f) && fs.statSync(at(f)).size === size, `sw.js lists ${f}, which is not in the build as listed`); }
  return out;
}
