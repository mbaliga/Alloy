// packages/core and packages/kernel have no install of their own (see packages/core/README.md). When Build is the only app installed,
// their third-party imports (three, d3-delaunay) must resolve from here. This makes packages/node_modules a link to Build's install,
// and does nothing when Forge (forge/tools/link-packages.mjs) or a root workspace install already made one. Never fails the command.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'node_modules'), link = path.join(here, '..', '..', 'packages', 'node_modules');
try {
  let st = null; try { st = fs.lstatSync(link); } catch (_) { /* missing */ }
  if (st && st.isSymbolicLink() && !fs.existsSync(link)) { fs.unlinkSync(link); st = null; } // dangling
  if (!st && fs.existsSync(target)) {
    fs.symlinkSync(path.relative(path.dirname(link), target), link, process.platform === 'win32' ? 'junction' : 'dir');
    console.log('packages/node_modules -> alloy-build/node_modules');
  }
} catch (e) { console.log('link-packages skipped: ' + e.message); }
