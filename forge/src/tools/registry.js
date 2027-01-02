// The tool registry (E2): ONE set of tools (read, apply ops, build, check, render, export). The command line uses all of them; the in-app agent applies
// its ops through apply_ops (the other tools are available to it but the agent does not call them yet; the app's own build/check/export UI keeps its code).
// Environment-agnostic: no DOM, no fs, no network. The host supplies what it has through `env`:
//
//   const tools = createToolRegistry({ client, getProject, setProject, readStep })
//   await tools.call('apply_ops', { ops })   -> { ok: true, result } | { ok: false, error }     (never throws)
//   tools.list()                                    -> [{ name, description, input }]  (what a model is told)
//
// env.client       an OCCT build client (src/occt/client.js: createLocalClient in Node, the Worker client in the app)
// env.getProject() the document; env.setProject(P) stores a new one (omit it and apply_ops only RETURNS the new project, as in the app,
//                  where the host commits it as one undoable step)
// env.readStep(bytes, name) -> assembly asset  (Node: occt-import-js; the app reads STEP in io.js)
//
// The AI never edits geometry directly: apply_ops goes through applyOps (typed, validated, locks enforced), and every export is of a build.
import { fileName } from '../../../packages/core/src/file-name.js';
import { applyOps, projectForAI } from '../../../packages/core/src/model.js';
import { export3MF, stlBodies } from '../export-3mf.js';
import { buildReportHtml } from '../report-html.js';
import { sizeFacts, heatFacts } from '../report-facts.js';
import { toSTL } from '../../../packages/core/src/io.js';
import { exportFrame, filedMoves, frameText } from '../../../packages/core/src/export-frame.js';
import { renderSvg, svgDataUrl, VIEW_LABELS } from './render-svg.js';

const r2 = (v) => Math.round(v * 100) / 100;
const FORMATS = ['step', '3mf', 'stl', 'report', 'scorecard'];

/** The tools, as a model or a person reads them. `input` is a small JSON Schema; call() checks arguments against it. */
export const TOOL_SPECS = [
  { name: 'read_project', description: 'Read the current design: parameters, features, bodies and assets (without geometry).', input: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'read_board', description: 'Read a STEP board into the design and list its parts with sizes. A design_enclosure op then tags the parts.', input: { type: 'object', properties: { bytes: { type: 'object', description: 'the STEP file as a Uint8Array' }, name: { type: 'string' }, id: { type: 'string' } }, required: ['bytes'], additionalProperties: false } },
  { name: 'apply_ops', description: 'Apply typed ops to the design. The op list is in the model prompt (src/ai.js) and docs/EXTENSION_API.md. It includes set_part_role (the role of a family of solids or one solid of an imported assembly: inside, sticks, case, out), set_use (how the device is used over time for the heat analyses), set_part_shapes (box or real part shapes) and design_enclosure (fit, style incl. organic). Validated; locks are enforced; nothing is applied if any op fails.', input: { type: 'object', properties: { ops: { type: 'array', items: { type: 'object' } }, }, required: ['ops'], additionalProperties: false } },
  { name: 'build', description: 'Build the design on the B-rep kernel. Reports bodies, their validity and any failing feature.', input: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'check', description: 'Run the exact checks on the last build (building first if needed). Returns the scorecard.', input: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'render', description: 'Draw the last build from the standard views as SVG images (no browser needed).', input: { type: 'object', properties: { views: { type: 'array', items: { type: 'string', enum: Object.keys(VIEW_LABELS) } } }, additionalProperties: false } },
  { name: 'export', description: 'Write a file from the last build. Formats: step, 3mf, stl, report (one HTML page) or scorecard (JSON).', input: { type: 'object', properties: { format: { type: 'string', enum: FORMATS } }, required: ['format'], additionalProperties: false } },
];

const TYPE_OK = { object: (v) => v && typeof v === 'object' && !Array.isArray(v), array: Array.isArray, string: (v) => typeof v === 'string' };
/** A small structural check against a tool's `input` schema: required, types, enums, unknown keys. Returns an error string or ''. */
export function checkArgs(spec, args) {
  const sch = spec.input, a = args === undefined ? {} : args;
  if (!TYPE_OK.object(a)) return `${spec.name} takes an object of arguments`;
  for (const k of sch.required || []) if (a[k] === undefined) return `${spec.name} needs "${k}"`;
  for (const [k, v] of Object.entries(a)) {
    const p = sch.properties[k];
    if (!p) return `${spec.name} has no argument "${k}" (it takes: ${Object.keys(sch.properties).join(', ') || 'none'})`;
    if (p.type === 'object' && p.description && /Uint8Array/.test(p.description)) { if (!(v instanceof Uint8Array)) return `"${k}" must be a Uint8Array`; continue; }
    if (p.type && !(TYPE_OK[p.type] || (() => true))(v)) return `"${k}" must be ${p.type === 'array' ? 'an array' : 'a ' + p.type}`;
    if (p.enum && !p.enum.includes(v)) return `"${k}" must be one of ${p.enum.join(', ')}`;
    if (p.type === 'array' && p.items && p.items.enum && v.some((x) => !p.items.enum.includes(x))) return `"${k}" may only hold ${p.items.enum.join(', ')}`;
    if (k === 'ops' && v.some((o) => !o || typeof o !== 'object' || typeof o.op !== 'string')) return 'every op is an object with an "op" name';
  }
  return '';
}

export function createToolRegistry(env) {
  if (!env || !env.client || typeof env.getProject !== 'function') throw new Error('createToolRegistry needs { client, getProject }');
  let last = null; // { build, card, project }
  const dispose = () => { if (last && last.build) { try { last.build.dispose(); } catch (_) { /* already freed */ } } last = null; };

  const impl = {
    read_project: () => ({ project: projectForAI(env.getProject()) }),

    async read_board({ bytes, name = 'board', id = 'a1' }) {
      if (typeof env.readStep !== 'function') throw new Error('this host cannot read STEP files');
      const asset = await env.readStep(bytes, name, id);
      const P = JSON.parse(JSON.stringify(env.getProject())); P.assets = { ...(P.assets || {}), [id]: asset };
      if (!env.setProject) throw new Error('this host adds boards itself (the board is already in the design)');
      env.setProject(P); dispose();
      return { id, name: asset.name, parts: (asset.parts || []).map((p) => ({ name: p.name, size_mm: p.bbox ? p.bbox.max.map((v, i) => r2(v - p.bbox.min[i])) : null })) };
    },

    apply_ops({ ops }) {
      const r = applyOps(env.getProject(), ops, { actor: env.actor || 'ai' }); // the caller never chooses: a model driving the tools is 'ai' and cannot reach user-only ops; throws a plain message when an op is invalid or a lock stops it
      if (env.setProject) { env.setProject(r.project); dispose(); }
      return { log: r.log, project: r.project };
    },

    async build() {
      dispose();
      const P = env.getProject(), b = await env.client.build(P);
      last = { build: b, card: null, project: P };
      const failing = Object.entries(b.status || {}).filter(([, v]) => v && v.ok === false).map(([id, v]) => ({ feature: (P.features.find((f) => f.id === id) || {}).name || id, error: v.error }));
      return { ok: failing.length === 0 && b.bodies.some((x) => !x.ghost), bodies: b.bodies.filter((x) => !x.ghost).map((x) => ({ name: x.name, valid: x.valid !== false, volume_mm3: r2(x.volume), size_mm: x.bbox.max.map((v, i) => r2(v - x.bbox.min[i])) })), failing, warnings: b.warnings || [] };
    },

    async check() {
      if (!last) await impl.build();
      last.card = await last.build.check({});
      const c = last.card;
      return { passed: !!c.passed, failed: c.failed || [], checks: c.checks.map((x) => ({ id: x.id, label: x.label, pass: !!x.pass, detail: x.detail, ...(x.severity === 'advisory' ? { severity: x.severity } : {}) })), metrics: c.metrics || {} };
    },

    async render({ views = ['iso', 'top', 'front', 'right'] } = {}) {
      if (!last) await impl.build();
      const bodies = last.build.bodies.filter((b) => !b.ghost);
      return { images: views.map((v) => ({ id: v, label: VIEW_LABELS[v], src: svgDataUrl(renderSvg(bodies, { view: v, title: `${VIEW_LABELS[v]} view` })) })) };
    },

    async export({ format }) {
      if (!last) await impl.build();
      const P = last.project, bodies = last.build.bodies.filter((b) => !b.ghost), slug = fileName(P.name);
      if (!bodies.length) throw new Error('nothing to export: the build produced no solid body');
      // a file written from a build with failed features does not hold them: say so, one plain line each, so nobody ships it believing it is whole
      const left = [], frame = exportFrame(P);
      for (const [id, v] of Object.entries(last.build.status || {})) if (v && v.ok === false) left.push(`${(P.features.find((f) => f.id === id) || {}).name || id} failed and is not in this file: ${v.error}`);
      for (const b of bodies) if (b.valid === false) left.push(`${b.name} is not a valid solid and may not be usable in this file`);
      if (format === 'step') { const blob = await last.build.stepBlob(undefined, frame && frame.m, filedMoves(P)); return { name: slug + '.step', mime: 'application/step', bytes: new Uint8Array(await blob.arrayBuffer()), notes: left }; }
      if (format === '3mf') { const { plan, bytes } = export3MF(bodies, P); return { name: slug + '.3mf', mime: 'model/3mf', bytes, notes: [...(plan.warnings || []), ...left] }; }
      if (format === 'stl') return { name: slug + '.stl', mime: 'model/stl', bytes: new Uint8Array(await toSTL(stlBodies(P, last.build)).arrayBuffer()), notes: left };
      if (!last.card) await impl.check();
      if (format === 'scorecard') return { name: slug + '_scorecard.json', mime: 'application/json', text: JSON.stringify({ project: P.name || 'Untitled', passed: !!last.card.passed, failed: last.card.failed || [], checks: last.card.checks.map((x) => ({ id: x.id, label: x.label, pass: !!x.pass, detail: x.detail, ...(x.severity === 'advisory' ? { severity: x.severity } : {}) })), metrics: last.card.metrics || {} }, null, 2) };
      const warnings = [];
      for (const [k, v] of Object.entries(last.build.status || {})) if (v && v.ok === false) warnings.push(`${(P.features.find((f) => f.id === k) || {}).name || k}: ${v.error}`);
      for (const w of last.build.warnings || []) warnings.push(String(w));
      for (const b of bodies) if (b.valid === false) warnings.push(`${b.name} is not a valid solid`);
      const shots = await impl.render({});
      const html = buildReportHtml({ units: P.settings && P.settings.units, name: P.name || 'Untitled', when: (env.now || Date.now)(), kernel: last.build.kernel, images: shots.images, ghost: false, card: last.card, size: sizeFacts({ project: P, result: last.build }, { res: last.card }), heat: heatFacts(P), analyses: [], away: true, warnings, frame: frameText(P) });
      return { name: slug + '_report.html', mime: 'text/html', text: html };
    },
  };

  const byName = new Map(TOOL_SPECS.map((s) => [s.name, s]));
  return {
    list: () => TOOL_SPECS.map((s) => ({ name: s.name, description: s.description, input: s.input })),
    has: (n) => byName.has(n),
    /** Never throws: { ok: true, result } or { ok: false, error } with a plain message. */
    async call(name, args) {
      const spec = byName.get(name);
      if (!spec) return { ok: false, error: `no tool "${name}" (the tools are: ${[...byName.keys()].join(', ')})` };
      const bad = checkArgs(spec, args); if (bad) return { ok: false, error: bad };
      try { return { ok: true, result: await impl[name](args || {}) }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    },
    last: () => last, dispose,
  };
}
