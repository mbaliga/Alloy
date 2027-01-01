// What makes the built page an app to install (packages/pwa): the page with its tokens, the icons, the manifest and, written last because it lists every
// other file, the service worker. The manifest's id and the name given here must never change: each would make a second app on every device.
import fs from 'node:fs'; import path from 'node:path';
import { withTokens, manifestWithTokens } from '../../packages/core/src/tokens.js';
import { writeServiceWorker } from '../../packages/pwa/tools/service-worker.mjs';

const here = (p) => new URL('../' + p, import.meta.url);
export function appFiles(out) {
  const put = (f, text) => fs.writeFileSync(path.join(out, f), text); put('index.html', withTokens(fs.readFileSync(here('index.src.html'), 'utf8')));
  for (const f of ['alloy-logo.png', 'favicon-32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) fs.copyFileSync(here('brand/' + f), path.join(out, f));
  put('manifest.webmanifest', JSON.stringify(manifestWithTokens(JSON.parse(fs.readFileSync(here('brand/manifest.webmanifest'), 'utf8'))), null, 2) + '\n');
  fs.copyFileSync(here('../packages/sky/THIRD_PARTY.md'), path.join(out, 'star-list-licence.txt')); // the star list asks for its whole notice to travel with it
  return writeServiceWorker(out, { app: 'alloy-build' });
}
