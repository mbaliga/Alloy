// The MCP face of Forge's tool registry (forge/src/tools/registry.js). The registry does the work: read, apply typed ops,
// build, check, render, export. This file only adapts it to a client on the same machine that speaks JSON:
//   - one design document lives in this process; new_project and open_project replace it, save_project writes it;
//   - files come and go by path, and every path must stay inside the root folder the server was started with;
//   - bytes that are not files go as base64.
// The AI never edits geometry directly: the only way to change the document is apply_ops, which runs Forge's applyOps as
// the "ai" actor (validated, lock-checked, all or nothing), and every export is of a kernel build.
import { readFileSync, writeFileSync, mkdirSync, statSync, lstatSync, realpathSync, existsSync } from 'node:fs';
import { resolve, relative, isAbsolute, dirname, sep, join } from 'node:path';
import { createToolRegistry, TOOL_SPECS } from '../../../forge/src/tools/registry.js';
import { emptyProject, migrate } from '../../../forge/src/model.js';
import { readAssembly, previewCache, ensurePreview } from '../../../forge/src/assembly.js';
import { makeOps } from '../../../forge/src/occt/ops.js';
import { createSession } from '../../../forge/src/occt/session.js';
import { createLocalClient } from '../../../forge/src/occt/client.js';
import { systemPrompt } from '../../../forge/src/ai.js';
import { importForgeDep } from './forge-deps.mjs';

export const MAX_BOARD = 100 * 1024 * 1024;     // as the CLI
export const MAX_PROJECT = 200 * 1024 * 1024;   // a saved .alloy.json holds its boards as base64
export const MAX_INLINE = 8 * 1024 * 1024;      // a binary export returned inline (base64) instead of written to a path

const spec = (n) => TOOL_SPECS.find((t) => t.name === n);
const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false };
const PATH = (what) => ({ type: 'string', description: `${what}, relative to the server's root folder (or absolute inside it)` });

/** The tools an MCP client sees. Pass-through tools keep the registry's own description and schema. */
export const MCP_TOOLS = [
  { name: 'read_ops_reference', description: 'Read the typed ops vocabulary (every op, feature type and field) that apply_ops accepts. Read it once before writing ops. It is the in-app model\'s prompt: over MCP, ignore its reply format and send the ops to apply_ops.', inputSchema: NO_ARGS },
  { name: 'new_project', description: 'Start a new, empty design on the B-rep (OCCT) kernel, replacing the one in this session. Then read_board and apply_ops {"op":"design_enclosure","asset":"a1"}.', inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'the design\'s name (used for export file names)' } }, additionalProperties: false } },
  { name: 'open_project', description: 'Open a saved Alloy Forge project (.alloy.json), replacing the design in this session. Locks the user set in the app stay in force.', inputSchema: { type: 'object', properties: { path: PATH('the .alloy.json file') }, required: ['path'], additionalProperties: false } },
  { name: 'save_project', description: 'Save the design in this session as an Alloy Forge project (.alloy.json) that the app can open.', inputSchema: { type: 'object', properties: { path: PATH('where to write the .alloy.json file') }, required: ['path'], additionalProperties: false } },
  { name: 'read_project', description: spec('read_project').description, inputSchema: spec('read_project').input },
  { name: 'read_board', description: 'Read a board\'s STEP assembly into the design as an asset (id "a1" unless given) and list its parts with sizes. Give a path, or the file as base64. Then apply_ops {"op":"design_enclosure","asset":"a1"}.', inputSchema: { type: 'object', properties: { path: PATH('the STEP file (.step or .stp)'), data_base64: { type: 'string', description: 'the STEP file as base64, instead of a path' }, name: { type: 'string' }, id: { type: 'string' } }, additionalProperties: false } },
  { name: 'apply_ops', description: spec('apply_ops').description + ' The ops are listed by read_ops_reference; for an enclosure around an imported board use {"op":"design_enclosure","asset":"a1"}.', inputSchema: spec('apply_ops').input },
  { name: 'build', description: spec('build').description, inputSchema: spec('build').input },
  { name: 'check', description: spec('check').description, inputSchema: spec('check').input },
  { name: 'render', description: 'Draw the last build from the standard views as SVG (no browser needed). With dir, writes <view>.svg files there and returns their paths; without it returns the SVG text.', inputSchema: { type: 'object', properties: { views: spec('render').input.properties.views, dir: PATH('a folder to write the SVG files to') }, additionalProperties: false } },
  { name: 'export', description: 'Export the last build: step, 3mf, stl, report (one HTML page) or scorecard (JSON). With path, writes the file there; without it returns text formats as text and binary ones as base64 (up to 8 MB).', inputSchema: { type: 'object', properties: { format: spec('export').input.properties.format, path: PATH('where to write the file') }, required: ['format'], additionalProperties: false } },
];

const TYPES = { string: (v) => typeof v === 'string', array: Array.isArray, object: (v) => v !== null && typeof v === 'object' && !Array.isArray(v) };
/** The structural check for this file's own arguments (the registry checks its own again). Returns an error string or ''. */
export function checkMcpArgs(tool, args) {
  const s = tool.inputSchema;
  if (!TYPES.object(args)) return `${tool.name} takes an object of arguments`;
  for (const k of s.required || []) if (args[k] === undefined) return `${tool.name} needs "${k}"`;
  for (const [k, v] of Object.entries(args)) {
    const p = s.properties[k];
    if (!p) return `${tool.name} has no argument "${k}" (it takes: ${Object.keys(s.properties).join(', ') || 'none'})`;
    if (p.type && TYPES[p.type] && !TYPES[p.type](v)) return `"${k}" must be ${p.type === 'array' ? 'an array' : 'a ' + p.type}`;
    if (p.enum && !p.enum.includes(v)) return `"${k}" must be one of ${p.enum.join(', ')}`;
  }
  return '';
}

/** The kernel, loaded on first use (the OCCT wasm takes a few seconds), from Forge's own dependencies. */
function lazyKernel(forgeDir) {
  let k = null;
  return async () => {
    if (!k) k = (async () => {
      const R = await importForgeDep('replicad', forgeDir), initOC = (await importForgeDep('replicad-opencascadejs', forgeDir)).default;
      const occtImport = (await importForgeDep('occt-import-js', forgeDir)).default;
      const oc = await initOC(); R.setOC(oc);
      return { client: createLocalClient(createSession(makeOps(R, oc))), occt: await occtImport() };
    })().catch((e) => { k = null; throw e; });
    return k;
  };
}

/**
 * The tools object the protocol layer calls: { list(), call(name, args) -> { ok, result } | { ok: false, error } }, never throws.
 * opts.root: the only folder paths may name (default: the current directory). opts.kernel: inject a loaded { client, occt } (tests).
 */
export function createForgeTools({ root = process.cwd(), kernel = null, forgeDir } = {}) {
  const rootReal = realpathSync(resolve(root));
  const getKernel = kernel ? async () => kernel : lazyKernel(forgeDir);
  const fresh = (name) => { const P = emptyProject(); P.settings.kernel = 'occt'; if (name) P.name = name; return P; };
  let doc = fresh();
  const client = { build: async (P) => (await getKernel()).client.build(P) }; // the registry only builds; the kernel loads when it first does
  const readStep = async (bytes, name, id) => {
    const { asset, preview } = readAssembly((await getKernel()).occt, bytes, name);
    if (!asset.parts || !asset.parts.length) throw new Error('the board has no solid parts to design around');
    previewCache.put(id, asset, preview);
    return asset;
  };
  // actor stays the registry's default, "ai": an outside agent can never reach user-only ops (extensions, risk history, unlocking)
  const reg = createToolRegistry({ client, readStep, getProject: () => doc, setProject: (P) => { doc = P; }, now: () => Date.now() });

  /** A path inside the root, after following links; `forWrite` makes the parent folder (inside the root) when it is missing. */
  function inRoot(p, { forWrite = false } = {}) {
    if (typeof p !== 'string' || !p.trim()) throw new Error('the path is empty');
    if (p.includes('\0')) throw new Error('the path holds a NUL character');
    const abs = resolve(rootReal, p);
    const outside = (x) => { const r = relative(rootReal, x); return r === '..' || r.startsWith('..' + sep) || isAbsolute(r); };
    const viaLink = (x) => { if (outside(realpathSync(x))) throw new Error('the path leads outside the server\'s root folder through a link'); };
    if (outside(abs)) throw new Error(`the path is outside the server's root folder (${rootReal})`);
    if (!forWrite) { if (!existsSync(abs)) throw new Error(`not found: ${p}`); viaLink(abs); return realpathSync(abs); }
    let d = dirname(abs); while (!existsSync(d)) d = dirname(d);
    viaLink(d); // the nearest folder that exists must be inside the root after links, before anything is made under it
    mkdirSync(dirname(abs), { recursive: true }); viaLink(dirname(abs));
    let l = null; try { l = lstatSync(abs); } catch (_) { /* a new file */ }
    if (l && l.isSymbolicLink()) throw new Error(`the path is a link; write to a plain file: ${p}`); // a link (even a dangling one) could point anywhere
    if (l && l.isDirectory()) throw new Error(`the path is a folder: ${p}`);
    return abs;
  }
  function readChecked(p, max, what) {
    const abs = inRoot(p), st = statSync(abs);
    if (!st.isFile()) throw new Error(`${what} is not a file: ${p}`);
    if (st.size > max) throw new Error(`${what} is too large (${Math.round(st.size / 1e6)} MB; the limit is ${Math.round(max / 1e6)} MB)`);
    return readFileSync(abs);
  }
  const shown = (abs) => relative(rootReal, abs) || '.';
  const fromRegistry = async (name, args) => { const r = await reg.call(name, args); if (!r.ok) throw new Error(r.error); return r.result; };

  const impl = {
    read_ops_reference: () => ({ text: 'Over MCP: send these ops as the "ops" array of apply_ops. The reply format below is for the in-app model; ignore it.\n\n' + systemPrompt() }),

    new_project({ name }) { reg.dispose(); doc = fresh(name); return { name: doc.name, kernel: 'occt' }; },

    async open_project({ path }) {
      const text = readChecked(path, MAX_PROJECT, 'the project').toString('utf8');
      let p; try { p = JSON.parse(text); } catch (_) { throw new Error('the project is not JSON (an Alloy Forge project is a .alloy.json file)'); }
      if (!p || typeof p !== 'object' || !Array.isArray(p.features)) throw new Error('not an Alloy Forge project (it has no "features" list)');
      const P = migrate(p), notes = [];
      for (const [id, a] of Object.entries(P.assets || {})) {
        if (!a || a.kind !== 'assembly') continue;
        const pv = await ensurePreview(id, a, async () => (await getKernel()).occt);
        if (pv.state !== 'ready') notes.push(`board "${id}": ${pv.state === 'missing' ? 'saved without its STEP bytes; read_board it again to change parts' : pv.error}`);
      }
      reg.dispose(); doc = P;
      return { name: P.name, features: P.features.length, locked: P.features.filter((f) => f.locked).map((f) => f.name || f.id), notes };
    },

    save_project({ path }) {
      const abs = inRoot(path, { forWrite: true });
      writeFileSync(abs, JSON.stringify(doc, null, 1));
      return { path: shown(abs), bytes: statSync(abs).size };
    },

    read_project: () => fromRegistry('read_project', {}),

    async read_board({ path, data_base64, name, id }) {
      if ((path === undefined) === (data_base64 === undefined)) throw new Error('read_board needs "path" or "data_base64" (one of them)');
      let bytes;
      if (path !== undefined) {
        if (!/\.(step|stp)$/i.test(path)) throw new Error('the board must be a .step or .stp file');
        bytes = new Uint8Array(readChecked(path, MAX_BOARD, 'the board'));
      } else {
        if (data_base64.length > Math.ceil(MAX_BOARD / 3) * 4 + 4) throw new Error('the board is too large (the limit is 100 MB)');
        if (!/^[A-Za-z0-9+/=\s]*$/.test(data_base64)) throw new Error('"data_base64" is not base64');
        bytes = new Uint8Array(Buffer.from(data_base64, 'base64'));
        if (!bytes.length) throw new Error('"data_base64" is empty');
      }
      const boardName = name || (path ? path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') : 'board');
      try { return await fromRegistry('read_board', { bytes, name: boardName, ...(id ? { id } : {}) }); } catch (e) {
        throw new Error(/could not be read|ReadStepFile|abort|memory/i.test(e.message) ? 'could not read the board as STEP: ' + e.message.slice(0, 200) : e.message);
      }
    },

    async apply_ops({ ops }) {
      const r = await fromRegistry('apply_ops', { ops });
      return { log: r.log, features: doc.features.length }; // the full document (with board bytes) stays here: read_project shows it
    },

    build: () => fromRegistry('build', {}),
    check: () => fromRegistry('check', {}),

    async render({ views, dir }) {
      const r = await fromRegistry('render', views ? { views } : {});
      const images = r.images.map((im) => ({ id: im.id, label: im.label, svg: Buffer.from(im.src.split(',')[1], 'base64').toString('utf8') }));
      if (dir === undefined) return { images };
      const out = [];
      for (const im of images) { const abs = inRoot(join(dir, `${im.id}.svg`), { forWrite: true }); writeFileSync(abs, im.svg); out.push({ id: im.id, label: im.label, path: shown(abs) }); }
      return { images: out };
    },

    async export({ format, path }) {
      const x = await fromRegistry('export', { format });
      const data = x.bytes || Buffer.from(x.text, 'utf8');
      if (path !== undefined) {
        const abs = inRoot(path, { forWrite: true });
        writeFileSync(abs, data);
        return { format, path: shown(abs), bytes: data.length, mime: x.mime, notes: x.notes || [] };
      }
      if (x.text !== undefined) return { format, name: x.name, mime: x.mime, text: x.text, notes: x.notes || [] };
      if (x.bytes.length > MAX_INLINE) throw new Error(`the ${format} file is ${Math.round(x.bytes.length / 1e6)} MB, too large to return inline: give a path`);
      return { format, name: x.name, mime: x.mime, bytes: x.bytes.length, data_base64: Buffer.from(x.bytes).toString('base64'), notes: x.notes || [] };
    },
  };

  const byName = new Map(MCP_TOOLS.map((t) => [t.name, t]));
  return {
    list: () => MCP_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    /** Never throws. */
    async call(name, args = {}) {
      const tool = byName.get(name);
      if (!tool) return { ok: false, error: `no tool "${name}" (the tools are: ${[...byName.keys()].join(', ')})` };
      const bad = checkMcpArgs(tool, args); if (bad) return { ok: false, error: bad };
      try { return { ok: true, result: await impl[name](args) }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    },
    project: () => doc,
    root: rootReal,
    dispose: () => reg.dispose(),
  };
}

