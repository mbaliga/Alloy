// Alloy Draft's tools for an agent outside the browser (Claude Code and other MCP clients): open, read, change, save and export a
// drawing on this computer, through the same typed ops as the app, so locks, constraints and checks hold for an agent too.
// Paths are kept inside one root folder. No network, no telemetry. The MCP plumbing is packages/mcp (protocol.mjs, stdio.mjs).
import { readFileSync, writeFileSync, existsSync, realpathSync, mkdirSync, lstatSync } from 'node:fs';
import { resolve, relative, dirname, isAbsolute, sep } from 'node:path';
import { newDoc, toFile, fromFile } from './doc.js';
import { OPS_REFERENCE, applyPlan, fitPlan, summary } from './ai.js';
import { wordsIn } from './words.js';
import { readFile as readAnyFile, placeAt, inputsBox, exportSet, withDimensions, MAX_FILE } from './files.js';
import { clipReady } from './clip.js';
import { toSVG } from './svg.js';
import { toDXF } from './dxf.js';
import { toPDFPages } from './pdf.js';
import { isUnit } from './units.js';
import { toForgeSketch } from './forge-sketch.js';

const obj = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });
export const DRAFT_TOOLS = [
  { name: 'read_ops_reference', description: 'The typed ops apply_ops accepts, with how layers, points and sides are named.', inputSchema: obj({}) },
  { name: 'new_drawing', description: 'Start an empty drawing (it replaces the open one).', inputSchema: obj({ name: str('the drawing\'s name'), units: { type: 'string', enum: ['mm', 'cm', 'in', 'pt', 'px'] } }) },
  { name: 'open_drawing', description: 'Open an .alloy-draft drawing from a path inside the root folder (it replaces the open one).', inputSchema: obj({ path: str('the file') }, ['path']) },
  { name: 'import_file', description: 'Bring the layers of an SVG, DXF or Figma (.fig) file into the open drawing as one group.', inputSchema: obj({ path: str('the file'), page: str('page id (default: the first)'), at: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'where its middle goes, in mm (default: where the file put it)' } }, ['path']) },
  { name: 'read_drawing', description: 'The open drawing: units, pages, layers with their boxes, parameters and constraints.', inputSchema: obj({ page: str('page id (default: the first)') }) },
  { name: 'apply_ops', description: 'Change the drawing with typed ops (see read_ops_reference): checked, lock-respecting, solved against its constraints, all or nothing.', inputSchema: obj({ ops: { type: 'array', items: { type: 'object' } }, page: str('page id for ops that leave it out (default: the first)'), why: str('the request these ops carry out, kept with each step') }, ['ops']) },
  { name: 'save_drawing', description: 'Save the drawing as .alloy-draft to a path inside the root folder.', inputSchema: obj({ path: str('the file') }, ['path']) },
  { name: 'export', description: 'Export a page as SVG, DXF or PDF at true size, or as Alloy Forge sketches (forge, an .alloy-sketch file), to a path inside the root folder, or inline (SVG, DXF and forge as text, PDF as base64).', inputSchema: obj({ format: { type: 'string', enum: ['svg', 'dxf', 'pdf', 'forge'] }, path: str('the file (leave out to get it inline)'), page: str('page id (default: the first)'), dimensions: { type: 'boolean', description: 'draw the page\'s dimensions too (default: true; Forge sketches have none)' } }, ['format']) },
];

export function createDraftTools({ root = process.cwd() } = {}) {
  const rootReal = realpathSync(resolve(root));
  let doc = newDoc();
  const inRoot = (p, forWrite = false) => {
    if (typeof p !== 'string' || !p.trim()) throw new Error('the path is empty'); if (p.includes('\0')) throw new Error('the path holds a NUL character');
    const abs = resolve(rootReal, p), outside = (x) => { const r = relative(rootReal, x); return r === '..' || r.startsWith('..' + sep) || isAbsolute(r); };
    const viaLink = (x) => { if (outside(realpathSync(x))) throw new Error('the path leads outside the root folder through a link'); };
    if (outside(abs)) throw new Error(`the path is outside the root folder (${rootReal})`);
    if (!forWrite) { if (!existsSync(abs)) throw new Error(`not found: ${p}`); viaLink(abs); return realpathSync(abs); }
    let d = dirname(abs); while (!existsSync(d)) d = dirname(d); viaLink(d); mkdirSync(dirname(abs), { recursive: true }); viaLink(dirname(abs));
    let l = null; try { l = lstatSync(abs); } catch (_) { /* a new file */ } if (l && (l.isSymbolicLink() || l.isDirectory())) throw new Error(`write to a plain file, not a ${l.isDirectory() ? 'folder' : 'link'}: ${p}`);
    return abs;
  };
  const pageOf = (id) => { if (id === undefined) return doc.pages[0]; const p = doc.pages.find((q) => q.id === id); if (!p) throw new Error(`there is no page ${id}`); return p; };
  const shown = (abs) => relative(rootReal, abs) || '.';
  const read = (abs) => { const b = readFileSync(abs); if (b.length > MAX_FILE) throw new Error('the file is larger than 30 MB'); return new Uint8Array(b.buffer, b.byteOffset, b.length); };
  const run = {
    read_ops_reference: () => OPS_REFERENCE,
    new_drawing: ({ name, units }) => { if (units !== undefined && !isUnit(units)) throw new Error(`"${units}" is not a unit`); doc = newDoc({ name: name || 'Untitled', units: units || 'mm' }); return { page: doc.pages[0].id, name: doc.name, units: doc.units }; },
    open_drawing: ({ path }) => { const abs = inRoot(path); doc = fromFile(new TextDecoder().decode(read(abs))); return { opened: shown(abs), name: doc.name, pages: doc.pages.map((p) => ({ id: p.id, name: p.name, layers: p.nodes.length })) }; },
    import_file: async ({ path, page, at }) => {
      const abs = inRoot(path), r = await readAnyFile(abs, read(abs)); if (r.kind === 'drawing') throw new Error('that is a drawing: open it with open_drawing');
      const pg = pageOf(page), nodes = Array.isArray(at) ? placeAt(r.nodes, at) : r.nodes, name = abs.split(/[\\/]/).pop();
      const res = applyPlan(doc, [{ op: 'import_nodes', page: pg.id, nodes, name, ...(r.layer ? { layer: r.layer } : {}) }], { page: pg.id, actor: { kind: 'model', name: 'MCP client', request: `import ${name}` } });
      doc = res.doc; const b = inputsBox(nodes); return { group: res.steps[0].op.id, log: res.log, box: b, notes: [...r.notes, ...(r.sizeless ? ['the file gives no size, so it was read at 96 units to the inch'] : []), ...(r.moved ? ['the file lay far from its origin, so it was brought to the middle'] : [])] };
    },
    read_drawing: ({ page }) => JSON.parse(summary(doc, pageOf(page).id, [], { limit: 2e6 })),
    apply_ops: ({ ops, page, why }) => { const pg = pageOf(page), actor = { kind: 'model', name: 'MCP client', request: String(why || 'apply_ops from an MCP client').slice(0, 4000) }, res = fitPlan(doc, applyPlan(doc, ops, { page: pg.id, actor }), wordsIn, actor); doc = res.doc; return { log: res.log, made: res.steps.map((s) => s.op.id).filter(Boolean) }; },
    save_drawing: ({ path }) => { const abs = inRoot(path, true); writeFileSync(abs, toFile(doc)); return { saved: shown(abs) }; },
    export: ({ format, path, page, dimensions = true }) => {
      const pg = pageOf(page); if (!['svg', 'dxf', 'pdf', 'forge'].includes(format)) throw new Error('format is svg, dxf, pdf or forge');
      const all = exportSet(pg.nodes, null), set = (q) => (dimensions ? withDimensions(q, pg, doc.units) : q), sheets = !all ? [] : (format === 'pdf' && all.sheets ? all.sheets : [all]).map(set), nodes = sheets[0]?.nodes || [], box = sheets[0]?.box || null; if (!sheets.length && format !== 'forge') throw new Error('there is nothing on that page to export');
      const words = [...(format === 'dxf' ? [] : sheets.map((q) => q.cutOff).filter(Boolean)), ...(format === 'pdf' && all.sheets ? [`${sheets.length} sheets, a page for each${all.off ? `; ${all.off} layers beside them left out` : ''}`] : [])], sketch = format === 'forge' && toForgeSketch(pg.nodes, { name: doc.name }); if (sketch) { words.push(...sketch.notes); delete sketch.notes; }
      const out = sketch ? JSON.stringify(sketch, null, 1) : format === 'svg' ? toSVG(nodes, { box, title: doc.name }) : format === 'dxf' ? toDXF(nodes, { name: doc.name, notes: words }) : toPDFPages(sheets, { title: doc.name });
      const data = format === 'pdf' ? Buffer.from(out.bytes) : out, notes = format === 'pdf' ? [...words, ...out.notes] : words;
      if (path) { const abs = inRoot(path, true); writeFileSync(abs, data); return { written: shown(abs), bytes: Buffer.byteLength(data), ...(notes.length ? { notes } : {}) }; }
      return format === 'pdf' ? { base64: data.toString('base64'), notes } : { text: data, ...(notes.length ? { notes } : {}) };
    },
  };
  return {
    list: () => DRAFT_TOOLS,
    async call(name, args = {}) { await clipReady; try { if (!run[name]) throw new Error(`unknown tool ${name}`); return { ok: true, result: await run[name](args || {}) }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } },
    get doc() { return doc; },
  };
}
