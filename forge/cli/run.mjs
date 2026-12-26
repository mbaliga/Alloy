// alloy-forge: the command line on top of the tool registry (src/tools/registry.js). No browser.
//
//   alloy-forge run --board b.step --brief brief.md --variants 3 --out out/
//   alloy-forge tools            list the tools (what the in-app agent and this command share)
//
// Per variant it writes <out>/variant-N/ with the STEP, the 3MF plate, the scorecard (JSON) and the report (one HTML page), and <out>/summary.json.
// Reader: with a model key in the environment (ALLOY_FORGE_KEY or ANTHROPIC_API_KEY) the design loop makes the variants; without one the rules
// reader makes them at three sizes (normal, compact, tightest) and the summary says so. The key goes to the model endpoint and nowhere else.
// Exit code: 0 when the best variant passes every hard check, 1 when none does, 2 for bad arguments or an unreadable board.
import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync, readdirSync, rmSync, renameSync } from 'node:fs';
import { join, resolve, basename, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../../packages/kernel/src/occt/ops.js';
import { createSession } from '../../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../../packages/kernel/src/occt/client.js';
import { createToolRegistry, TOOL_SPECS } from '../src/tools/registry.js';
import { readAssembly } from '../../packages/core/src/assembly.js';
import { previewCache } from '../../packages/core/src/assembly.js';
import { emptyProject } from '../../packages/core/src/model.js';
import { PROVIDERS } from '../../packages/core/src/ai.js';
import { readCompact } from '../src/compact-words.js';
import { buildIdfProject, readIdf } from '../src/ecad/idf.js';
import { diffIdfBoards, idfChangeLines } from '../src/ecad/idf-diff.js';

export class UsageError extends Error {}
const MAX_BOARD = 100 * 1024 * 1024, MAX_BRIEF = 64 * 1024, MAX_VARIANTS = 12;
const FLAGS = { run: new Set(['--board', '--brief', '--variants', '--out', '--watch']), tools: new Set(['--json']) };

export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h') return { cmd: 'help' };
  if (!FLAGS[cmd]) throw new UsageError(`unknown command "${cmd}" (try: run, tools)`);
  const o = { cmd };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!FLAGS[cmd].has(a)) throw new UsageError(`unknown flag ${a} for "${cmd}"`);
    if (a === '--json') { o.json = true; continue; }
    if (a === '--watch') { o.watch = true; continue; }
    const v = rest[++i]; if (v == null || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
    o[a.slice(2)] = v;
  }
  if (cmd === 'run') {
    for (const k of ['board', 'out']) if (!o[k]) throw new UsageError(`run needs --${k}`);
    o.variants = o.variants === undefined ? 1 : Number(o.variants);
    if (!Number.isInteger(o.variants) || o.variants < 1 || o.variants > MAX_VARIANTS) throw new UsageError(`--variants is a whole number from 1 to ${MAX_VARIANTS}`);
  }
  return o;
}

export const HELP = `alloy-forge: design an enclosure for a board with no browser.

  alloy-forge run --board b.step [--brief brief.md] [--variants 3] --out out/
  alloy-forge run --board b.emn [--brief brief.md] [--variants 3] --out out/ --watch
  alloy-forge tools [--json]

For IDF, put the matching .emp library beside the .emn board. --watch runs once and then reruns after a board or library save.
Writes STEP, 3MF, the scorecard and the report for each variant, and summary.json. With ANTHROPIC_API_KEY (or ALLOY_FORGE_KEY) set, a model
makes the variants through the design loop; otherwise the rules reader makes up to three sizes. Exit 0: the best variant passes every hard check.
`;

export const modelKey = (env = process.env) => env.ALLOY_FORGE_KEY || env.ANTHROPIC_API_KEY || '';

let kernel = null;
async function getKernel() {
  if (kernel) return kernel;
  const oc = await initOC(); R.setOC(oc);
  const occt = await occtimportjs();
  kernel = { client: createLocalClient(createSession(makeOps(R, oc))), occt };
  return kernel;
}

function readFileChecked(path, max, what, exts) {
  if (!existsSync(path)) throw new UsageError(`${what} not found: ${path}`);
  const st = statSync(path);
  if (!st.isFile()) throw new UsageError(`${what} is not a file: ${path}`);
  if (st.size > max) throw new UsageError(`${what} is too large (${Math.round(st.size / 1e6)} MB; the limit is ${Math.round(max / 1e6)} MB)`);
  if (exts && !exts.test(path)) throw new UsageError(`${what} must be a ${exts.source.replace(/[\\$()]/g, '')} file`);
  return readFileSync(path);
}

const isIdf = (board) => /\.emn$/i.test(board);
function idfLibrary(board) {
  const folder = dirname(board), wanted = basename(board).replace(/\.emn$/i, '.emp');
  let entries;
  try { entries = readdirSync(folder); } catch (error) {
    if (error.code === 'ENOENT') return join(folder, wanted);
    throw error;
  }
  if (entries.includes(wanted)) return join(folder, wanted);
  const matches = entries.filter((entry) => entry.toLowerCase() === wanted.toLowerCase());
  if (matches.length > 1) throw new UsageError(`more than one IDF library matches ${wanted}`);
  return join(folder, matches[0] || wanted);
}

let idfWasm;
async function loadIdf(board, bytes) {
  const library = readFileChecked(idfLibrary(board), MAX_BOARD, 'the IDF library');
  try {
    const data = readIdf(bytes.toString('utf8'), library.toString('utf8'));
    if (!idfWasm) {
      const { default: Module } = await import('manifold-3d');
      idfWasm = await Module();
      idfWasm.setup();
    }
    return await buildIdfProject(data, idfWasm, 'a1');
  } catch (e) { throw new UsageError(`could not read the IDF pair: ${e.message || e}`); }
}

function writeSummary(out, summary) {
  const tmp = join(out, `.summary-${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(summary, null, 2));
  renameSync(tmp, join(out, 'summary.json'));
}

/** Variants from the rules reader: three sizes, the brief's own compact words first. */
export function rulesLevels(brief, n) {
  const rc = readCompact(brief || '', null), first = rc.words && Number.isInteger(rc.level) ? Math.max(0, Math.min(2, rc.level)) : null;
  const order = first == null ? [0, 1, 2] : [first, ...[0, 1, 2].filter((l) => l !== first)];
  return order.slice(0, n);
}

/** The STEP writer prints progress lines to stdout; keep them out of the command's own output. */
async function quiet(fn) {
  const w = process.stdout.write;
  process.stdout.write = () => true;
  try { return await fn(); } finally { process.stdout.write = w; }
}

/** One variant's outputs, written through the registry. Returns the row for summary.json. */
async function deliver(tools, dir, label) {
  mkdirSync(dir, { recursive: true });
  const built = await quiet(() => tools.call('build', {}));
  const row = { variant: label, built: built.ok && built.result.ok, files: [], failing: built.ok ? built.result.failing : [{ error: built.error }] };
  if (!built.ok || !built.result.ok) return { ...row, passed: false, failed: ['build'], notes: ['the build did not produce a clean solid body'] };
  const check = await tools.call('check', {});
  row.passed = check.ok && check.result.passed; row.failed = check.ok ? check.result.failed : ['check'];
  row.bodies = built.result.bodies;
  for (const format of ['step', '3mf', 'scorecard', 'report']) {
    const x = await quiet(() => tools.call('export', { format }));
    if (!x.ok) { (row.notes ||= []).push(`${format}: ${x.error}`); if (format === 'step') { row.passed = false; (row.failed ||= []).push('step export'); } continue; }
    writeFileSync(join(dir, x.result.name), x.result.bytes || x.result.text);
    row.files.push(x.result.name);
    for (const n of x.result.notes || []) (row.notes ||= []).push(`${format}: ${n}`);
  }
  return row;
}

/** For tests: the shared kernel (so a test can wrap the client). */
export const __kernelForTest = () => getKernel();

export async function runRun(o, { env = process.env, log = console.log, callModel = null, runVariants = null, kernelOverride = null, now = Date.now, previousBoard = null, previousSummary = null } = {}) {
  const board = resolve(o.board), out = resolve(o.out);
  const bytes = readFileChecked(board, MAX_BOARD, 'the board', /\.(step|stp|emn)$/i);
  const brief = o.brief ? readFileChecked(resolve(o.brief), MAX_BRIEF, 'the brief').toString('utf8') : '';
  const idf = isIdf(board) ? await loadIdf(board, bytes) : null;
  const { client, occt } = kernelOverride || await getKernel();
  const name = basename(board).replace(/\.[^.]+$/, '');
  let source = idf;
  if (!source) {
    try { source = readAssembly(occt, bytes, name); } catch (e) { throw new UsageError(`could not read the board as STEP: ${String(e.message || e).slice(0, 200)}`); }
  }
  const { asset, preview } = source;
  if (!asset.parts || !asset.parts.length) throw new UsageError('the board has no solid parts to design around');
  previewCache.put('a1', asset, preview);
  const boardSnapshot = idf?.project.pcb.board;
  const boardDiff = previousBoard && boardSnapshot ? diffIdfBoards(previousBoard, boardSnapshot) : null;
  if (boardDiff) {
    const lines = idfChangeLines(boardDiff);
    log(lines.length ? 'IDF changes:\n' + lines.map((line) => '  ' + line).join('\n') : 'IDF board geometry and placements are unchanged.');
  }
  mkdirSync(out, { recursive: true });
  // this command owns variant-N/ and summary.json in --out: clear last run's so stale files never pass for fresh ones
  for (const f of readdirSync(out)) if (/^variant-\d+$/.test(f)) rmSync(join(out, f), { recursive: true, force: true });
  if (!previousSummary) rmSync(join(out, 'summary.json'), { force: true });
  const base = () => { const P = idf ? structuredClone(idf.project) : emptyProject(); P.name = name; P.assets = { a1: asset }; return P; };
  const key = modelKey(env), rows = [], notes = [];
  const reg = (P) => { let cur = P; return createToolRegistry({ actor: 'user', client, getProject: () => cur, setProject: (n) => { cur = n; }, now }); };
  let reader;
  if (key) {
    reader = 'model';
    const P = base(); P.settings.kernel = 'occt';
    const rv = runVariants || (await import('../src/design-loop.js')).runVariants;
    const cfg = { provider: 'anthropic', key, model: env.ALLOY_FORGE_MODEL || PROVIDERS.anthropic.model }; // the app's own default for the provider: the endpoint refuses a request with no model
    const list = await rv({ project: P, occt: client, goal: brief || 'Design an enclosure for this board.', cfg, n: o.variants, maxRounds: Number(env.ALLOY_FORGE_ROUNDS || 4), ...(callModel ? { callModel } : {}) });
    for (let i = 0; i < list.length; i++) {
      const v = list[i], tools = reg(v.project || base());
      const row = await deliver(tools, join(out, `variant-${i + 1}`), i + 1);
      if (!v.ok) { const why = v.error || v.reason || ((v.rounds || []).map((r) => r && r.error).filter(Boolean).pop()); if (why) (row.notes ||= []).push('model loop: ' + String(why).slice(0, 300)); }
      rows.push({ ...row, loopOk: !!v.ok, rounds: (v.rounds || []).length, tokens: v.usage ? v.usage.tokens : 0 });
      tools.dispose();
    }
  } else {
    reader = 'rules';
    notes.push('No model key in the environment (ALLOY_FORGE_KEY or ANTHROPIC_API_KEY): the variants are the rules reader at different sizes, not a model. The brief is used only for its size words.');
    const levels = rulesLevels(brief, Math.min(o.variants, 3));
    if (o.variants > 3) notes.push(`The rules reader makes 3 sizes at most, so ${o.variants} variants became ${levels.length}.`);
    for (let i = 0; i < levels.length; i++) {
      const tools = reg(base());
      const ap = await tools.call('apply_ops', { ops: [{ op: 'design_enclosure', asset: 'a1', ...(levels[i] ? { compact: levels[i] } : {}) }] });
      const dir = join(out, `variant-${i + 1}`);
      if (!ap.ok) { rows.push({ variant: i + 1, built: false, passed: false, failed: ['apply_ops'], files: [], notes: [ap.error], level: levels[i] }); tools.dispose(); continue; }
      rows.push({ ...(await deliver(tools, dir, i + 1)), level: levels[i], rounds: 1, tokens: 0 });
      tools.dispose();
    }
  }
  const best = rows.findIndex((r) => r.passed);
  const summary = { board: basename(board), brief: brief ? 'read' : 'none', reader, requested: o.variants, variants: rows, best: best < 0 ? null : best + 1, passed: best >= 0, notes, ...(boardDiff ? { boardDiff } : {}) };
  writeSummary(out, summary);
  log(`${reader} reader: ${rows.filter((r) => r.passed).length} of ${rows.length} variant${rows.length === 1 ? '' : 's'} pass every hard check; best: ${best < 0 ? 'none' : '#' + (best + 1)}. Wrote ${out}`);
  for (const n of notes) log('note: ' + n);
  for (const r of rows) log(`  #${r.variant} ${r.passed ? 'PASS' : 'FAIL'}${r.failed && r.failed.length ? ' (' + r.failed.join(', ') + ')' : ''}: ${r.files.join(', ') || 'no files'}`);
  return { summary, code: best >= 0 ? 0 : 1, boardSnapshot };
}

function boardRevision(board) {
  let paths;
  try { paths = isIdf(board) ? [board, idfLibrary(board)] : [board]; } catch (error) {
    if (error instanceof UsageError) return 'invalid companion: ' + error.message;
    throw error;
  }
  return paths.map((path) => {
    const stat = statSync(path, { bigint: true, throwIfNoEntry: false });
    return stat ? `${path}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}` : path;
  }).join('\n');
}

async function watchRun(o, deps) {
  const board = resolve(o.board), out = resolve(o.out), stop = new AbortController();
  const onSignal = () => stop.abort();
  const log = deps.log || console.log, err = deps.err || console.error;
  let previous, lastSummary, attempted, observed, exitCode = 2;
  try {
    const old = JSON.parse(readFileSync(join(out, 'summary.json'), 'utf8'));
    if (old?.board === basename(board)) lastSummary = old;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  log(`Watching ${board}${isIdf(board) ? ' and its IDF library' : ''}. Press Ctrl+C to stop.`);
  try {
    while (!stop.signal.aborted) {
      try {
        const revision = boardRevision(board);
        if (observed === revision && attempted !== revision) {
          attempted = revision;
          if (lastSummary) {
            log('Board files changed. Previous enclosure is out of date.');
            writeSummary(out, { ...lastSummary, stale: true, passed: false, best: null });
          }
          const result = await runRun(o, { ...deps, previousBoard: previous, previousSummary: lastSummary });
          ({ boardSnapshot: previous, summary: lastSummary, code: exitCode } = result);
        }
        observed = revision;
      } catch (error) {
        if (!(error instanceof UsageError) && error.code !== 'ENOENT') throw error;
        exitCode = 2;
        err('alloy-forge: ' + error.message);
      }
      await delay(350, undefined, { signal: stop.signal });
    }
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
  return exitCode;
}

export async function main(argv, deps = {}) {
  const log = deps.log || console.log;
  let o;
  try { o = parseArgs(argv); } catch (e) { if (e instanceof UsageError) { (deps.err || console.error)('alloy-forge: ' + e.message); return 2; } throw e; }
  if (o.cmd === 'help') { log(HELP); return 0; }
  if (o.cmd === 'tools') { log(o.json ? JSON.stringify(TOOL_SPECS.map((t) => ({ name: t.name, description: t.description, input: t.input })), null, 2) : TOOL_SPECS.map((t) => `${t.name.padEnd(13)} ${t.description}`).join('\n')); return 0; }
  try { return o.watch ? await watchRun(o, deps) : (await runRun(o, deps)).code; } catch (e) { if (e instanceof UsageError) { (deps.err || console.error)('alloy-forge: ' + e.message); return 2; } throw e; }
}
