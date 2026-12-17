// Load a package that Forge depends on from forge/node_modules (this package adds no dependencies of its own).
// A bare import from packages/mcp would not look in forge/node_modules, so resolve it from Forge's package.json and take the
// package's ESM entry where it has one, so the kernel is the same build Forge's own Node code uses.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const FORGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../forge');

function packageDir(entry, name) {
  for (let d = dirname(entry); d !== dirname(d); d = dirname(d)) {
    const pj = join(d, 'package.json');
    if (existsSync(pj)) { try { if (JSON.parse(readFileSync(pj, 'utf8')).name === name) return d; } catch (_) { /* not a package manifest */ } }
  }
  return null;
}

/** The URL of the ESM entry of `name` as Forge resolves it. Throws a plain message when Forge's dependencies are not installed. */
export function forgeDepUrl(name, forgeDir = FORGE_DIR) {
  const req = createRequire(join(forgeDir, 'package.json'));
  let entry;
  try { entry = req.resolve(name); } catch (_) { throw new Error(`Forge's dependency "${name}" is not installed: run "npm ci" in ${forgeDir}`); }
  const dir = packageDir(entry, name);
  if (dir) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')), x = pkg.exports && (typeof pkg.exports === 'string' ? pkg.exports : pkg.exports['.']);
    const esm = x && typeof x === 'object' ? (x.import || x.default) : typeof x === 'string' ? x : pkg.module;
    if (typeof esm === 'string' && existsSync(join(dir, esm))) return pathToFileURL(join(dir, esm)).href;
  }
  return pathToFileURL(entry).href;
}

export const importForgeDep = async (name, forgeDir) => import(forgeDepUrl(name, forgeDir));
