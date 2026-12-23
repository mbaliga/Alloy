// The shared packages (packages/core, packages/kernel) have no install of their own: Forge installs, builds and tests from forge/ alone
// (Vercel's Root Directory, GitHub CI). Their few third-party imports (three in the kernel's profile code, d3-delaunay in the enclosure
// template, replicad in the OCCT worker) are Forge's own dependencies. esbuild finds them through build.mjs's nodePaths; under Node, a bare
// import resolves by walking up from the importing file, so this makes packages/node_modules a link to forge/node_modules (a junction on
// Windows). Run by npm on postinstall, pretest and prebuild; never fails the command that runs it.
//   It does nothing when packages/node_modules already exists (a link, or a root workspace install) or when forge/node_modules is absent.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FORGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = path.join(FORGE, 'node_modules');
const LINK = path.join(FORGE, '..', 'packages', 'node_modules');

/** Make the link if it is missing. Returns what it did: 'linked', 'present' or 'skipped: <why>'. */
export function linkPackages({ target = TARGET, link = LINK } = {}) {
  try {
    if (!fs.existsSync(path.dirname(link))) return 'skipped: no packages/ folder';
    let st = null; try { st = fs.lstatSync(link); } catch (_) { /* missing */ }
    if (st) {
      if (st.isSymbolicLink() && !fs.existsSync(link)) fs.unlinkSync(link); // a dangling link from an older checkout: make it again
      else return 'present';
    }
    if (!fs.existsSync(target)) return 'skipped: forge/node_modules is not installed';
    fs.symlinkSync(path.relative(path.dirname(link), target), link, process.platform === 'win32' ? 'junction' : 'dir');
    return 'linked';
  } catch (e) { return 'skipped: ' + e.message; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = linkPackages();
  if (r !== 'present') console.log(`packages/node_modules -> forge/node_modules: ${r}`);
}
