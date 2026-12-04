// The offline manifest: what the service worker (src/sw.js) saves on the device. It is derived from the built dist/ directory, so a new
// lazily loaded file (a kernel, a reader, an analysis package) is covered without anyone remembering to list it. build.mjs calls
// writeServiceWorker('dist') last; test_offline.mjs checks the same functions.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export const SW_NAME = 'sw.js';
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Every file under dir as a posix path relative to it, sorted, without the service worker itself. */
export function listFiles(dir) {
  const out = [];
  const walk = (d, rel) => { for (const f of fs.readdirSync(d).sort()) { const p = path.join(d, f), r = rel ? rel + '/' + f : f; if (fs.statSync(p).isDirectory()) walk(p, r); else if (r !== SW_NAME) out.push(r); } };
  walk(dir, '');
  return out;
}

/**
 * { version, bytes, files: [{ path, size, hash }] }. The version is a hash of every file's path and content plus the worker's own
 * source, so it changes whenever anything the person would run changes, and only then.
 */
export function buildManifest(dir, swSourceText = '') {
  const files = listFiles(dir).map((p) => { const buf = fs.readFileSync(path.join(dir, p)); return { path: p, size: buf.length, hash: sha(buf).slice(0, 16) }; });
  const version = sha(files.map((f) => f.path + ':' + f.hash).join('\n') + '\n' + sha(swSourceText)).slice(0, 12);
  return { version, bytes: files.reduce((n, f) => n + f.size, 0), files };
}

/** The worker source with the manifest filled in (the template holds the token __MANIFEST__ once). */
export function swSource(template, manifest) {
  if (template.split('__MANIFEST__').length !== 2) throw new Error('sw template must hold the token __MANIFEST__ exactly once');
  const slim = { version: manifest.version, files: manifest.files.map((f) => [f.path, f.size]) };
  return template.replace('__MANIFEST__', () => JSON.stringify(slim));
}

/** Read the template, derive the manifest from dir, write dir/sw.js. Returns the manifest. */
export function writeServiceWorker(dir = 'dist', templateFile = 'src/sw.js') {
  const template = fs.readFileSync(templateFile, 'utf8');
  const m = buildManifest(dir, template);
  fs.writeFileSync(path.join(dir, SW_NAME), swSource(template, m));
  return m;
}
