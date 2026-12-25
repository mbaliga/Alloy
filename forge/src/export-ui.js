// Export menu items that need the live app: Report (.html) and 3MF (print plate), plus the per-body print orientation field.
// The pure parts are src/report-html.js and src/export-3mf.js; this file gathers what they need from the project, the build, the
// checks and the analysis results, and draws the off-screen renders through view.capture (same scene as the editor).
import { frameText } from '../../packages/core/src/export-frame.js';
import { fieldValue } from '../../packages/core/src/expr.js';
import { buildReportHtml } from './report-html.js';
import { ORIENTS } from '../../packages/core/src/print-orient.js';
import { export3MF, ORIENT_LABEL, caseOrient } from './export-3mf.js';
import { bedState } from '../../packages/core/src/bed.js';
import { originalCase } from '../../packages/core/src/assembly-design.js';
import { previewCache } from '../../packages/core/src/assembly.js';
import { assemblyPartMesh } from './space-report.js';
import { sampleParts, sampledRows } from './sampled-checks.js';
import { resolveSetup } from '../../packages/core/src/analysis/setup.js';
import { asUsed } from '../../packages/core/src/box-lid.js';
import { frameOfProject } from '../../packages/core/src/sides.js';
import { verdictFor, powerWhy } from './analysis/verdict.js';
import { fillNotRun } from './analysis/scorecard.js';
import { assumedFor, withDefaults, ASSUMED_FOR } from '../../packages/core/src/analysis/defaults.js';
import { useWords, useOfHeat, normUse } from '../../packages/core/src/analysis/conditions.js';
import { metricLabel, rowLabel, fmtValue, fmtRow, canonAnalysis } from '../../packages/core/src/labels.js';
import { bedSize } from '../../packages/core/src/tokens.js';
import { densityText, massOf, weightOf } from '../../packages/core/src/weight.js';

/** Rows "sampled on the real part meshes" for the scorecard: the board and the parts tagged component, against the enclosure bodies. Advisory; [] when there is nothing to sample. */
export function sampledForBuild(P, build) {
  try {
    const enc = (P.features || []).find((f) => f.type === 'enclosure' && !f.suppressed); if (!enc || !build) return [];
    const names = new Set([enc.body || 'Shell', enc.capBody].filter(Boolean)), shell = (build.bodies || []).filter((b) => names.has(b.name) && b.mesh).map((b) => b.mesh);
    const id = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'); if (!id || !shell.length) return [];
    const asset = P.assets[id], pv = previewCache.get(id, asset); if (!pv) return [];
    const parts = []; asset.parts.forEach((p, i) => { if (!p.deleted && (p.tag === 'board' || p.tag === 'component')) parts.push({ name: p.name, ...assemblyPartMesh(asset, pv, i) }); });
    return parts.length ? sampledRows(sampleParts(shell, parts), { clearance: fieldValue(P, enc.clearance, 0.3) }) : [];
  } catch (_) { return []; /* a sample that cannot run says nothing */ }
}

const r1 = (v) => Math.round(v * 10) / 10;

/** Small off-screen images of the current build for a report or for the design loop's model calls: [{ id, label, src }] (data URLs). */
export function renderViews(view, S, { width = 640, height = 480, type = 'image/jpeg', quality = 0.85, theme = 'light', views = [['iso', 'Iso'], ['top', 'Top'], ['front', 'Side']], section = null } = {}) {
  const hasCase = Object.values(S.project.assets || {}).some((a) => a && a.kind === 'assembly' && (a.parts || []).some((p) => p.tag === 'case'));
  const specs = views.map(([v]) => ({ view: v }));
  if (section) specs.push({ view: section.view || 'back', section: { axis: section.axis || 'y', frac: section.frac ?? 0.5 } });
  const srcs = view.capture(specs, { width, height, type, quality, theme, ghost: hasCase ? 'case' : 'none' });
  const labels = views.map(([, l]) => l); if (section) labels.push(section.label || 'Section');
  return { images: srcs.map((src, i) => ({ id: specs[i].view + (specs[i].section ? '-section' : ''), label: labels[i], src })), ghost: hasCase };
}

/** The material and plate facts of a build, against the original case when the board came in one. */
export function sizeFacts(S, card) {
  const used = S.result ? asUsed(S.project, S.result) : null, bs = (used ? used.bodies : []).filter((b) => !b.ghost), w = weightOf(S.project, bs); // the outside size is the one it has in use, lid on
  const asm = Object.values(S.project.assets || {}).find((a) => a && a.kind === 'assembly'), oc = asm ? originalCase(asm) : null;
  let env = card && card.res && card.res.metrics && card.res.metrics.envelope_mm;
  if (!env && bs.length) { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (const b of bs) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], b.bbox.min[k]); mx[k] = Math.max(mx[k], b.bbox.max[k]); } env = mx.map((v, k) => v - mn[k]); }
  const plastic = bs.reduce((a, b) => a + (b.volume || 0), 0);
  return { envelope_mm: env, ...(used && used.shut ? { shut: used.shut } : {}), plastic_mm3: plastic, density: w.density, density_text: w.text, mass_g: w.grams, original: oc ? { envelope_mm: oc.envelope_mm, plastic_mm3: oc.plastic_mm3 } : null,
    bodies: bs.map((b) => ({ name: b.name, size_mm: b.bbox.max.map((v, k) => v - b.bbox.min[k]), volume_mm3: b.volume || 0, mass_g: massOf(S.project, b.name, b.volume), density_text: densityText(S.project, [b.name]) })) };
}

/** Analyses that have a result for the design as it is now: label, validity, the sentence, the numbers, the assumptions. A result of an earlier version or of another project is left out (analysis/runner.js current). */
export async function analysisSections(S, runner) {
  const out = [], P = S.project;
  if (!runner || !S.result) return out;
  const now = await runner.currentAll(P, S.result);
  const conds = (P.analysis && P.analysis.conditions) || { limits: {} };
  for (const d of runner.declared(P)) {
    const r = now.get(`${d.ext}/${d.item.id}`); if (!r) continue;
    let setup; try { setup = resolveSetup(withDefaults(P, S.result, ASSUMED_FOR[d.item.id] || null).project, S.result); } catch (_) { continue; } // what nothing was set for is what the run assumed, marked as such
    const key = `${d.ext}:${d.item.id}:`, limits = Object.fromEntries((d.item.checks || []).map((c) => [c.id, (conds.limits || {})[key + c.id] ?? c.limit]));
    let v = null; try { v = verdictFor({ id: d.item.id, result: r, setup, settings: ((P.ext || {})[d.ext] || {}).settings || {}, limits, frame: frameOfProject(P) }); } catch (_) { /* a result with no sentence */ }
    const c = setup.conditions, assumptions = [];
    for (const h of c.heat || []) assumptions.push({ text: `${h.power_W} W of heat in ${h.target.pcb != null ? 'the board part ' + h.target.pcb : 'body ' + h.target.body}${h.assumed ? ` (${powerWhy(h.basis)}, ${h.power_W} W was assumed: set the real power under Analyze > Conditions)` : ' (set by you)'}`, assumed: !!h.assumed });
    if (c.ambient) assumptions.push({ text: `Ambient ${r1(c.ambient.temperature_K - 273.15)} °C, ${c.ambient.airspeed_ms > 0 ? 'forced air ' + c.ambient.airspeed_ms + ' m/s' : 'still air'}${c.ambient.temperature_set ? '' : ' (nothing was set: room temperature)'}`, assumed: !c.ambient.temperature_set });
    for (const m of c.mounts || []) assumptions.push({ text: `${m.kind === 'contact' ? 'Contact' : m.kind === 'slider' ? 'Slider' : 'Fixed'} mount: ${m.body} ${m.face}${m.box ? ' within ' + m.box.join(', ') + ' mm' : ''}` });
    if (r.use) assumptions.push({ text: `Use: ${r.use.text}. The temperature rows are the peak during use; the average and the left-running figure are listed with them (estimate)`, assumed: !!r.use.assumed });
    for (const a of assumedFor(d.item.id, setup.assumed || [])) if (!(a.kind === 'heat' || a.kind === 'ambient')) assumptions.push({ text: a.text, assumed: true });
    for (const b of setup.bodies) if (b.assumed) assumptions.push({ text: `${b.name}: no material chosen, ${b.material.name} assumed`, assumed: true });
    out.push({ id: `${d.ext}/${d.item.id}`, label: canonAnalysis(d.item.label || d.item.id), validity: r.validity, verdict: v && v.text, level: v && v.level,
      summary: (r.summary || []).filter((s) => Number.isFinite(s.value)).map((s) => ({ label: rowLabel(d.item.id, s.metric, !!r.use), value: fmtRow(s) })), assumptions, warnings: r.warnings || [] });
  }
  return out;
}

/** env: { S, view, h, say, download, slug, setBodyMeta, runCard, runner, edition() -> 'Alloy Forge Student edition' | null }. Every file goes out
 *  through env.download, which applies the licence gate (src/licence.js prepareExport). */
export function mountExports(env) {
  const { S, view, h, say, download, slug, setBodyMeta, runCard, built = async () => true } = env; // built(): waits for the build in flight, false when there is no model to write

  /** The report page as an HTML string. extra: { space, subject, analyses: filter (ids) } adds the space sections (the Reports page). */
  async function reportHtml(extra = {}) {
      if (!(S.card && S.card.res)) await runCard(true); // no scorecard yet: run the checks first, the report is empty of them otherwise
      let card = S.card && S.card.res ? S.card.res : null;
      if (card && env.runner) { // a stored analysis result is never reported as NOT RUN (a Heat 3D result fills the heat rows, named)
        try { const rs = env.runner, P = S.project, now = await rs.currentAll(P, S.result); card = fillNotRun(card, { declared: rs.declared(P), resultOf: (ext, id) => now.get(`${ext}/${id}`) || null, limits: (P.analysis && P.analysis.conditions && P.analysis.conditions.limits) || {} }); } catch (_) { /* keep the card as it was */ }
      }
      let shots = { images: [], ghost: false };
      try { shots = renderViews(view, S); } catch (e) { /* the 3D view could not draw (no GL): the report says so */ }
      const warnings = [];
      for (const [k, v] of Object.entries(S.result.status || {})) if (v && v.ok === false) warnings.push(`${(S.project.features.find((f) => f.id === k) || {}).name || k}: ${v.error}`);
      for (const w of S.result.warnings || []) warnings.push(String(w));
      const bodies = (S.result.bodies || []).filter((b) => !b.ghost);
      for (const b of bodies) if (b.valid === false) warnings.push(`${b.name} is not a valid solid`);
      const sz = sizeFacts(S, S.card);
      const heat = ((S.project.analysis && S.project.analysis.conditions && S.project.analysis.conditions.heat) || []).map((x) => ({ target: x.target.pcb != null ? `board part ${x.target.pcb}` : `body ${x.target.body}`, power_W: x.power_W, assumed: !!x.assumed, ...(normUse(useOfHeat(S.project.analysis.conditions, x)) ? { use: useWords(useOfHeat(S.project.analysis.conditions, x)), useAssumed: !!(useOfHeat(S.project.analysis.conditions, x) || {}).assumed } : {}) }));
      let analyses = await analysisSections(S, env.runner); if (extra.analyses) analyses = analyses.filter((a) => extra.analyses.includes(a.id));
      return { html: buildReportHtml({ units: S.project.settings && S.project.settings.units, name: S.project.name || 'Untitled', when: Date.now(), kernel: S.result.kernel, images: shots.images, ghost: shots.ghost, card, size: sz, heat, analyses, warnings, space: extra.space, subject: extra.subject, edition: env.edition ? env.edition() : null, frame: frameText(S.project) }), card }; // edition: Student and Personal reports say so (src/licence.js)
  }
  async function report() {
    if (!await built()) return;
    if (!S.result || !S.result.bodies.length) return say('Nothing to report yet.');
    say('Preparing the report…');
    try {
      const { html, card } = await reportHtml();
      if (!await download(new Blob([html], { type: 'text/html' }), `${slug()}_report.html`)) return; // not saved: download() has said why
      say(`Report saved as ${slug()}_report.html: one page, printable (Print > Save as PDF).${card ? '' : ' The checks could not be run, so the scorecard section says so.'}`);
    } catch (e) { say('✕ Report: ' + String(e.message || e)); }
  }

  async function threeMF() {
    if (!await built()) return;
    const bodies = (S.result ? S.result.bodies : []).filter((b) => !b.ghost);
    if (!bodies.length) return say('Nothing to export yet.');
    const { plan, bytes } = export3MF(bodies, S.project);
    if (!await download(new Blob([bytes], { type: 'model/3mf' }), `${slug()}.3mf`)) return;
    const lines = plan.objects.map((o) => `${o.name}: ${o.label}`).join('; ');
    const n = plan.objects.length, pv = (S.project.settings && S.project.settings.printVolume) || bedSize();
    const moved = bodies.filter((b) => !b.noPlate && ['below', 'off'].includes(bedState(b.bbox, pv))).map((b) => b.name); // under the bed or beside the plate in the model: the plate places them; only a size over the plate is a warning
    say(`3MF print plate saved: ${n} object${n === 1 ? '' : 's'}, orientation under DETAILS. Plate ${plan.plate[0]} × ${plan.plate[1]} mm. Orientation of each body: ${lines}.${moved.length ? ` ${moved.join(', ')}: placed on the plate.` : ''}${plan.warnings.length ? ' ✕ ' + plan.warnings.join('; ') : ''} Also written to each object's metadata. It is a plain 3MF (no slicer settings); orientation as listed. Supports and filament are chosen in your slicer.`);
  }

  /** A row for the body inspector: how this body is turned for printing (used by the 3MF export). */
  function printField(name, body) {
    const cur = ((S.project.bodies || {})[name] || {}).print, val = cur && typeof cur.orient === 'string' ? cur.orient : '';
    const dflt = caseOrient(S.project, name) || { label: ORIENT_LABEL.auto };
    const sel = h('select', { id: 'print-orient', 'aria-label': 'Print orientation of ' + name, title: 'Orientation on the 3MF plate', onchange: (e) => setBodyMeta(name, { print: e.target.value ? { orient: e.target.value } : undefined }) },
      h('option', { value: '', selected: !val }, `default (${dflt.label})`), ...ORIENTS.map((k) => h('option', { value: k, selected: val === k }, ORIENT_LABEL[k])));
    return h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'print')), sel);
  }
  return { report, reportHtml, threeMF, printField };
}
