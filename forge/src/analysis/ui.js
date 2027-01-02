// The Analyze pane (docs/EXTENSIONS_SPEC.md section 2.3 and 3): pick an analysis, set the loads and conditions, run it (progress bar and
// Cancel), read the summary with its validity, draw its fields in the viewport (legend and probe), edit the thresholds of its checks,
// manage materials, export a report. Same style as the rest of the editor (docs/STYLE.md): glass, mono labels, explanations behind `i`
// tips, phone-first, and state is paired with a word and a shape, never colour alone.
import { fileName, idFor } from '../../../packages/core/src/file-name.js';
import { linePlot } from './line-plot.js';
import { allMaterials, materialOf, PROPS, toUi, fromUi, QUALITIES, SOURCES, DEFAULT_MATERIAL } from '../../../packages/core/src/analysis/materials.js';
import { units, FACES, ACCEL_ASSUMPTION, G0, USE_PRESETS, useWords, normUse, useOfHeat } from '../../../packages/core/src/analysis/conditions.js';
import { VALIDITY_TEXT, compare, unusedText } from './result.js';
import { resolveSetup } from '../../../packages/core/src/analysis/setup.js';
import { asUsed } from '../../../packages/core/src/box-lid.js';
import { buildReport } from './report.js';
import { buildRegister, registerContext, registerToCsv, registerToMarkdown } from './register.js';
import { buildTestPlan } from './testplan.js';
import { docHash } from '../../../packages/core/src/analysis/risk-history.js';
import { gridText, vectorFieldSamples, slicePlane } from '../../../packages/core/src/ext/overlay.js';
import { secLink, layerAt } from '../section-link.js';
import { writeZip } from '../../../packages/core/src/ext/zip.js';
import { mountDurability } from './durability-ui.js';
import { frameOfProject } from '../../../packages/core/src/sides.js';
import { verdictFor, leadOf } from './verdict.js';
import { isOpen, keepOpen } from '../fold.js';
import { designKey } from '../design-key.js';
import { etaSeconds, etaText, loadHistory, remember, remainingText } from './eta.js';
import { partTempTable } from './part-temps.js';
import { airflowPreflight } from './airflow-plan.js';
import { seedOps, holdBelow, assumedOf, assumedFor, ASSUMED_FOR } from '../../../packages/core/src/analysis/defaults.js';
import { detailLabel, metricLabel, rowLabel, ruleLabel, checkLabel, fieldLabel, analysisTitle, resultTiming, fmtValue, fmtRow, fmtWatts, TERMS } from '../../../packages/core/src/labels.js';

const notConverged = (r) => ((r.summary || []).find((x) => x.metric === 'converged') || {}).value === 0; // a run that has not settled says so on its badge, a refused one too (r15: a refusal with Converged no read only "experimental")
const BADGE = { validated: 'validated', estimate: 'estimate', experimental: 'experimental' }; // the mark in front comes from .vbadge
// The analyses that ship with Forge, always offered by plain name (a pick installs and switches one on from the app's own files: no Settings step).
export const BUILT_IN = [
  { kind: 'thermal', ext: 'xyz.mdhv.thermal-estimate', item: 'thermal-estimate', name: 'Heat (estimate)', what: 'Quick heat estimate' },
  { kind: 'thermal3d', ext: 'xyz.mdhv.thermal-3d', item: 'thermal-3d', name: 'Heat 3D', what: 'Heat through walls and parts' },
  { kind: 'airflow', ext: 'xyz.mdhv.airflow', item: 'airflow', name: 'Airflow', what: 'Coarse airflow estimate' },
  { kind: 'structural', ext: 'xyz.mdhv.structural', item: 'structural', name: 'Strength', what: 'Screening check of a drop' },
  { kind: 'fatigue', ext: 'xyz.mdhv.fatigue', item: 'fatigue', name: 'Fatigue', what: 'Life under repeated drops' },
];
const slug = (s) => String(s || 'part').replace(/[^\w-]+/g, '_');

export function mountAnalyze(env) {
  const { h, S, tip, say, blip, runner, extUi, client } = env;
  const st = { sel: '', running: false, userRun: false, jobs: null, jobsError: '', jobsBusy: false, progress: 0, result: null, rows: [], error: '', ac: null, shown: new Set(), slice: { axis: 'z', frac: 0.5 }, setup: null, recent: {} };
  let box = null, bar = null, remEl = null, rendering = false, renderAgain = false;
  const dur = mountDurability(env, { ops: (arr) => ops(arr), nextId: (p, items) => nextId(p, items), rerender: () => render(), repaintRegister: () => paintRegister() });
  // ───────── the risk register (A6e): the flags of every durability result that matches this design (read from the cache; nothing is run for it)
  let regBox = null, regBusy = false;
  const regKeyNow = () => `${inputKey()}|${st.regTick || 0}`;
  function paintRegister() { if (!regBox) return; regBox.textContent = ''; try { regBox.append(dur.registerBlock(st.regEntries || [], S.project.risk || null)); } catch (e) { regBox.append(h('div', { class: 'errbox warn' }, `The risk register could not be drawn: ${e.message}`)); } }
  async function refreshRegister(force = false) {
    if (regBusy) { st.regAgain = true; return; }
    const k = regKeyNow(); if (!force && st.regKey === k && st.regEntries) return;
    regBusy = true;
    try { st.regEntries = S.result ? await runner.flagEntries(S.project, S.result) : []; st.regKey = k; } catch (_) { st.regEntries = []; }
    regBusy = false; paintRegister(); if (st.regAgain) { st.regAgain = false; refreshRegister(); }
  }
  // A run the user started is recorded in the project's per-flag history under the state hash it ran on (typed op, quiet: it joins no undo step of its own and is restored by undo with the document).
  function recordRun(d, r, h0) {
    if (!env.recordRisk || !Array.isArray(r.flags) || r.invalid || docHash(S.project) !== h0) return;
    const fix = dur.fixNote(), after = fix && fix.hash === h0 ? `fix: ${fix.label}` : (env.lastChange ? env.lastChange() : null);
    try { env.recordRisk([{ op: 'record_risk_revision', revision: { hash: h0, t: Date.now(), after, analysis: { key: `${d.ext}/${d.item.id}`, validity: r.validity }, flags: r.flags } }]); } catch (e) { say(`The risk history could not record this run: ${e.message}`); }
  }

  const list = () => runner.declared(S.project);
  const current = () => { const l = list(); return l.find((d) => `${d.ext}/${d.item.id}` === st.sel) || l[0] || null; };
  const running = () => (st.running && st.runSel ? list().find((d) => `${d.ext}/${d.item.id}` === st.runSel) || null : null); // the analysis a run is going for, which may not be the one picked
  const ops = (arr) => { const ok = env.commitOps(arr); if (ok) { render(); } return ok; };
  const nextId = (prefix, items) => { let n = 1; while (items.some((x) => x.id === `${prefix}${n}`)) n++; return `${prefix}${n}`; };
  const conds = () => S.project.analysis.conditions;
  const needsRemote = (d) => !!(d && d.pkg.manifest.permissions.includes('compute.remote'));
  const runnerUrl = () => { const r = extUi.runner.get(); return r && r.url ? r.url : ''; };
  const bodies = () => (S.result ? S.result.bodies.map((b) => b.name) : []);
  // ───────── time before a run, and the one sentence after it
  const hasGpu = () => typeof navigator !== 'undefined' && !!navigator.gpu;
  const etaOf = (d) => { const q = ((((S.project.ext || {})[d.ext] || {}).settings || {}).quality) ?? ((d.item.settings || []).find((x) => x.key === 'quality') || {}).def ?? 'auto'; const e = etaSeconds({ id: d.item.id, quality: q, gpu: hasGpu(), history: loadHistory() }), cap = d.item.id === 'airflow' ? ((((S.project.ext || {})[d.ext] || {}).settings || {}).max_seconds) : 0; if (d.item.id === 'airflow') { const lim = cap > 0 ? cap : 90; return { seconds: lim, measured: false, key: e.key }; } return e; }; // ONE estimate for an airflow run: its time limit (the run stops by a work budget at that limit and by the clock at 1.6 x it); the note under the card says the same number
  const STR_UP = 'xyz.mdhv.structural/structural', SHORT = { heat: 'board heat', airflow: 'natural convection', mount: 'fixed base', preset: '1 m drop', duty: 'default duty', use: 'assumed use' };
  /** Write the defaults nothing was set for (analysis/defaults.js) into the project as one step that is not an undo entry: they are shown, editable and marked ASSUMED. */
  function materialize() {
    const d = current(), { ops: o } = seedOps(S.project, S.result, d ? ASSUMED_FOR[d.item.id] || null : null); if (!o.length) return false;
    return !!env.commitOps(o, { quiet: true });
  }
  const heatItem = (hs, w) => { const { assumed, ...rest } = hs; return { ...rest, power_W: Math.max(0, w) }; }; // a number a person typed is no longer a guess
  const ICON = { ok: '✓', warn: '△', bad: '✕', invalid: '⚠', info: 'ℹ' };
  function assumeControl(a) {
    const wrap = h('span', { class: 'assume', id: 'an-assume' });
    const btn = h('button', { class: 'chip', id: 'an-assume-btn', title: 'The board power is assumed' }, `Assuming ${fmtWatts(a.watts)} W: change`);
    btn.onclick = () => {
      const inp = h('input', { type: 'number', step: 'any', min: '0', value: String(a.watts), id: 'an-assume-w', 'aria-label': 'Board power in watts' });
      const set = async () => { const w = parseFloat(inp.value); if (!(w >= 0)) return say('Power must be zero or more watts.'); const hs = conds().heat.find((x) => x.id === a.heatId); if (!hs) return; if (ops([{ op: 'set_condition', list: 'heat', item: heatItem(hs, w) }])) { await new Promise((r) => setTimeout(r, 120)); run(); } };
      inp.onkeydown = (e) => { if (e.key === 'Enter') set(); };
      wrap.textContent = ''; wrap.append('Board power', inp, 'W', h('button', { class: 'chip on', id: 'an-assume-set', onclick: set }, 'Set and run again')); inp.focus();
    };
    wrap.append(btn); return wrap;
  }
  // what the run is doing, in words: the stage by how far along it is (the packages report a fraction only)
  function stageText(d, v) {
    const k = d && d.item ? d.item.id : '';
    const [a, b, c] = k === 'fatigue' ? ['Setting up', 'Working out the life', 'Reading the results'] : k === 'structural' ? ['Setting up the grid', 'Solving the stress', 'Reading the results'] : k === 'airflow' ? ['Building the air grid', 'Solving the airflow', 'Reading the results'] : k === 'thermal-3d' ? ['Building the 3D grid', 'Solving the heat', 'Reading the results'] : ['Setting up', 'Solving', 'Reading the results'];
    if (st.up && v < 0.9) return `Strength first (${Math.round(v / 0.9 * 100)} %) · `;
    return `${v < 0.1 ? a : v < 0.9 ? `${b} (${Math.round(v * 100)} %)` : c} · `;
  }
  function verdictData(r, d = current()) { // d: the analysis that produced r (a run that finished after another was picked passes its own)
    if (!d) return null;
    const P = S.project, setup = st.setup || resolveSetup(P, S.result), key = `${d.ext}:${d.item.id}:`;
    const limits = Object.fromEntries((d.item.checks || []).map((c) => [c.id, conds().limits[key + c.id] ?? c.limit]));
    const sib = d.item.id === 'thermal-estimate' ? 'thermal-3d' : d.item.id === 'thermal-3d' ? 'thermal-estimate' : null, rec = sib && st.recent[sib];
    const other = rec && rec.key === inputKey() ? { kind: sib === 'thermal-3d' ? 'heat3d' : 'heat', result: rec.result } : null;
    const siblings = {}; // every other temperature result of this same design, so each card discloses the gap to its siblings
    for (const [id, k] of [['thermal-estimate', 'heat'], ['thermal-3d', 'heat3d'], ['airflow', 'airflow']]) { const rc = id !== d.item.id && st.recent[id]; if (rc && rc.key === inputKey() && rc.result) siblings[k] = rc.result; }
    const bs = S.result ? asUsed(P, S.result).bodies : [], bbox = bs.length ? { min: [0, 1, 2].map((k) => Math.min(...bs.map((b) => b.bbox.min[k]))), max: [0, 1, 2].map((k) => Math.max(...bs.map((b) => b.bbox.max[k]))) } : null;
    const v = verdictFor({ id: d.item.id, result: r, setup, settings: ((P.ext || {})[d.ext] || {}).settings || {}, limits, other, siblings, bbox, frame: frameOfProject(P) }); if (!v) return null;
    return { d, v };
  }
  // the verdict: the sentence that answers, in ink with one mark before it; what stands behind it is folded under "Why" when it is long (open when the numbers are no answer)
  function verdictWords(level, label, text, ids = {}) {
    const [lead, rest] = leadOf(text), more = rest ? h('span', { class: 'vrest' }, ' ' + rest) : null, long = rest.length > 90;
    const body = h('span', { class: 'txt vt', ...(ids.text ? { id: ids.text } : {}) }, h('b', {}, lead), more), ico = h('span', { class: 'ico' }, ICON[level] || 'ℹ'), name = label ? h('div', { class: 'vhd' }, ico, h('span', { class: 'tag an-vlabel', ...(ids.label ? { id: ids.label } : {}) }, label)) : null, line = h('div', { class: 'vl' }, name ? null : ico, body); // what was worked out on a line of its own, the answer under it over the whole width
    const lines = name ? [name, line] : [line]; if (!long) return lines;
    let on = isOpen('verdict', level === 'invalid'); const why = h('button', { class: 'vmore', type: 'button', onclick: () => { on = !on; keepOpen('verdict', on); paint(); } }, 'Why'), paint = () => { more.hidden = !on; why.setAttribute('aria-expanded', String(on)); };
    paint(); return [...lines, why];
  }
  function verdictBlock(r) {
    const vd = verdictData(r); if (!vd) return null;
    const { d, v } = vd;
    const wrap = h('div', { class: `averdict ${v.level}`, id: 'an-verdict', 'data-level': v.level, role: v.level === 'invalid' ? 'alert' : 'status' }, ...verdictWords(v.level, v.label, v.text, { text: 'an-verdict-text', label: 'an-verdict-label' }));
    if (v.assumed) wrap.append(assumeControl(v.assumed));
    if (v.also) { // the other heat analysis, named, with its own verdict: never a headline from one analysis next to a row from the other
      const al = h('div', { class: `averdict also ${v.also.level}`, id: 'an-verdict-also', 'data-level': v.also.level, 'data-kind': v.also.kind, role: 'status' }, ...verdictWords(v.also.level, v.also.label, v.also.text));
      const out2 = h('div', { class: 'averdict-wrap' }, wrap, al);
      if (v.tip) { const [tb, tt] = tip(v.tip); wrap.append(tb); out2.append(tt); }
      if (r.fix) out2.append(h('div', { class: 'chips' }, h('button', { class: 'chip on', id: 'an-fix', onclick: () => applyFix(d, r.fix) }, r.fix.label)));
      return out2;
    }
    if (!v.tip && !r.fix) return wrap;
    const out = h('div', { class: 'averdict-wrap' }, wrap);
    if (v.tip) { const [tb, tt] = tip(v.tip); wrap.append(tb); out.append(tt); } // the technical caveats sit behind an i tip, the sentence stays plain
    if (r.fix) out.append(h('div', { class: 'chips' }, h('button', { class: 'chip on', id: 'an-fix', onclick: () => applyFix(d, r.fix) }, r.fix.label)));
    return out;
  }

  const inputKey = () => designKey(S.project, S.result); // what is on screen belongs to this design and no other (src/design-key.js)
  // the improving actions for a result (add vents, make cooler, ...): shown in the reply card and first in the pane (src/next-steps.js)
  const improveStrip = (r, d) => { try { return env.afterRun ? env.afterRun(r, d || current()) : null; } catch (_) { return null; } };
  const moreKey = 'alloy.an.settings';
  const readMore = () => { try { return localStorage.getItem(moreKey) === '1'; } catch (_) { return false; } };
  if (st.moreOpen === undefined) st.moreOpen = readMore();
  // ───────── running
  /** One tap from a result or a warning that says what to change: set the analysis settings it names, then run again. */
  async function applyFix(d, fix) {
    const stored = (S.project.ext && S.project.ext[d.ext] && S.project.ext[d.ext].settings) || {};
    if (!ops([{ op: 'ext_set', id: d.ext, key: 'settings', value: { ...stored, ...fix.settings } }])) return;
    await new Promise((r) => setTimeout(r, 120)); run();
  }
  const STALE = { code: 'E_STALE' };
  /** Put a result in the pane: its rows, its fields and the durability block. key: the design it is for. */
  async function show(d, r, key) {
    st.result = r; st.key = key; st.held = ''; st.setup = resolveSetup(S.project, S.result);
    const rows = await runner.rows(S.project, S.result, { run: false }); if (st.result !== r) return; st.rows = rows;
    st.shown = new Set((r.fields.filter((f) => f.kind !== 'vector')[0] ? [r.fields.filter((f) => f.kind !== 'vector')[0]] : r.fields.slice(0, 1)).map((f) => f.name)); if (r.modes && r.modes[0] && r.modes[0].field) st.shown = new Set(r.fields.filter((f) => f.name.startsWith(r.modes[0].field + ':')).map((f) => f.name)); // modes: the first mode shape is drawn
    refreshOverlays(); dur.setResult(r);
  }
  /**
   * The design changed, or is being built (building: the bodies are still the old ones). A result stays on screen only while the design it was worked out on is the one on
   * screen; otherwise it goes at once, and once the build has landed the stored result of this very design takes its place when there is one (an Undo, a new colour).
   */
  async function invalidate(building = false) {
    if (building) { if (st.result && inputKey() !== st.key) { drop(); render(); } return; }
    refreshRegister(); if (st.running) return;
    const key = inputKey(); if (st.result && key === st.key) return; if (st.result) drop();
    const d = current(), mine = d && `${d.ext}/${d.item.id}`; if (!d || st.held !== mine) return;
    const r = await runner.current(S.project, S.result, d.ext, d.item.id);
    if (!r || st.result || st.running || st.held !== mine || inputKey() !== key) return;
    await show(d, r, key); render();
  }
  /** Take the result off the screen, and remember which analysis it was: st.held. */
  function drop() { const d = current(); st.held = d ? `${d.ext}/${d.item.id}` : ''; st.result = null; st.rows = []; extUi.clearOverlaysOf('analysis'); dur.clear(); }
  async function run() {
    if (env.needEnclosure && env.needEnclosure()) return;
    const d = current(); if (!d) return;
    if (st.running) { const rd = running(); if (rd && `${rd.ext}/${rd.item.id}` !== `${d.ext}/${d.item.id}`) say(`${rd.item.label} is still running. Run ${d.item.label} when it finishes, or cancel it.`); return; } // one run at a time: say so rather than do nothing
    const seeded = materialize(); // what nothing was set for becomes visible, editable and marked ASSUMED before the run
    const mine = `${d.ext}/${d.item.id}`, here = () => st.sel === mine; // the person may pick another analysis while this one runs: its result then lands under its own name only (in the reply and the recent list), never in the other one's result box
    st.sel = mine; st.runSel = mine; st.running = true; st.userRun = true; st.progress = 0; st.t0 = Date.now(); st.error = ''; st.up = false; st.ac = new AbortController(); render(); blip(660);
    if (needsRemote(d)) setTimeout(refreshJobs, 700); // the job list follows the run (list and progress only; no geometry)
    let h0 = docHash(S.project);
    try {
      const chain = (d.item.upstream || []).includes(STR_UP) ? [STR_UP] : null; // Fatigue builds on Strength: use its stored result or run it first, with the same setup and defaults
      if (chain && env.ensureBuiltin) await env.ensureBuiltin('structural');
      const key = inputKey(); h0 = docHash(S.project); // the design this run is for
      const r = await runner.run(S.project, S.result, d.ext, d.item.id, { signal: st.ac.signal, withUpstream: chain, onStage: () => { st.up = true; }, onProgress: (v) => { st.progress = v; if (bar) bar.style.width = `${Math.round(v * 100)}%`; if (remEl) remEl.textContent = stageText(d, v) + remainingText({ progress: v, elapsed: (Date.now() - st.t0) / 1000, guess: etaOf(d).seconds }); } });
      if (!r.cached && !r.invalid) remember(etaOf(d).key, r.seconds);
      if (inputKey() !== key) { say(`${d.item.label}: done, but the design changed while it ran, so its answer is for the design before that. Run it again.`); blip(440); throw STALE; }
      st.recent[d.item.id] = { key, result: r };
      if (here()) await show(d, r, key);
      recordRun(d, r, h0); st.regTick = (st.regTick || 0) + 1;
      const top = (r.summary || []).filter((m) => typeof m.value === 'number' && Number.isFinite(m.value)).slice(0, 5).map((m) => `${metricLabel(m.metric)} ${fmtRow(m)}`).join(' · ');
      const vd0 = r.invalid ? null : verdictData(r, d), vv = vd0 && vd0.v, named = vv && (vv.kind === 'heat' || vv.kind === 'heat3d') ? `${vv.label}: ` : '';
      const vtext = vv ? named + vv.text + (vv.also ? ` ${vv.also.label}: ${vv.also.text}` : '') : '';
      const asm = assumedFor(d.item.id, assumedOf(S.project)).map((a) => SHORT[a.kind]).filter(Boolean);
      if (r.invalid) say(`${d.item.label}: not a valid result. ${r.invalid}`); else say((vtext ? vtext + ' ' : '') + `${d.item.label}: done${r.cached ? ' (cached)' : ` in ${r.seconds.toFixed(1)} s`}. ${r.validity === 'estimate' ? 'An estimate, not a validated result.' : `Validity: ${r.validity}.`}${top ? ' ' + top : ''}${asm.length ? ` Assumed: ${asm.join(', ')} (change under Analyze).` : ''}${/thermal/.test(d.ext) && !(S.project.analysis.conditions.heat || []).length ? ' No heat source is set, so everything stays at the ambient temperature: add the board power under Conditions (Heat sources).' : ''}`, improveStrip(r, d)); blip(980);
    } catch (e) { if (e !== STALE) { const msg = e.code === 'E_CONSENT' ? 'Nothing was sent: you did not confirm sending the design to the runner.' : e.code === 'E_CANCELLED' || /cancel/i.test(e.message) ? 'Cancelled.' : String(e.message || e); if (here()) { st.errKey = inputKey(); st.error = msg; } else say(`${d.item.label}: ${msg}`); blip(200, 0.08); } }
    st.running = false; st.userRun = false; st.ac = null; st.runSel = ''; invalidate(); render(); refreshRegister(true); if (needsRemote(d)) refreshJobs();
    return st.result;
  }
  const cancel = () => { if (st.ac) st.ac.abort(); const dlg = env.$('#remotedlg'); if (dlg && dlg.open) dlg.close('no'); };

  // ───────── consent: geometry leaves the browser only after this dialog, and only during a run the user started
  /** Called by the host when a package is about to send a request body to the runner. Resolves true only when the user presses "Send and run" in the dialog this call opens. */
  function requestConsent(info) {
    if (!st.userRun) return Promise.resolve(false); // an AI tool, a loop or a scorecard check can never upload
    const dlg = env.$('#remotedlg'), body = env.$('#remote-body'); if (!dlg || !body) return Promise.resolve(false);
    const d = current(), bs = S.result ? S.result.bodies : [], mb = (info.bytes / 1048576).toFixed(info.bytes < 1048576 ? 2 : 1);
    body.textContent = '';
    const [tb, tt] = tip('Only servers you set up are contacted. Your Alloy Runner receives the design only when you press Run.');
    body.append(
      h('p', { id: 'remote-url' }, 'This sends your design to the Alloy Runner at ', h('b', {}, info.url), tb), tt,
      h('div', { class: 'sub' }, `Sent (about ${mb} MB)`),
      h('ul', { id: 'remote-sent' }, ...bs.map((b) => h('li', {}, `${b.name}: triangle mesh, ${(b.tris || 0).toLocaleString('en')} triangles`)),
        h('li', {}, 'the material numbers of each body (stiffness, density, strengths, conductivity)'), h('li', {}, 'your mounts, loads, heat sources and ambient temperature'), h('li', {}, 'this analysis\'s settings')),
      h('div', { class: 'sub' }, 'Not sent'),
      h('ul', { id: 'remote-notsent' }, h('li', {}, 'your project file, its name, undo history or the other settings'), h('li', {}, 'parts on a PCB, reference parts, assets'), h('li', {}, 'your AI key or any other key'), h('li', {}, 'anything to any other address')),
      h('p', { class: 'hint' }, `Whoever runs that server can see the geometry. The runner deletes the job and files once Forge has downloaded the result${(((S.project.ext || {})[d && d.ext] || {}).settings || {}).keep === 'on' ? ' (you chose to keep it, so it stays there until you delete it)' : ''}.`));
    return new Promise((resolve) => {
      let answered = false; const done = (v) => { if (!answered) { answered = true; resolve(v); } };
      env.$('#remote-ok').onclick = () => { done(true); dlg.close('ok'); };
      env.$('#remote-no').onclick = () => { done(false); dlg.close('no'); };
      dlg.onclose = () => done(dlg.returnValue === 'ok'); dlg.returnValue = ''; dlg.showModal();
    });
  }

  // ───────── runner jobs (host-side calls to the runner URL only; no geometry)
  let pollTimer = null;
  async function refreshJobs() {
    const d = current(); if (!d || !needsRemote(d) || !client || !runnerUrl() || st.jobsBusy) return;
    st.jobsBusy = true;
    try { st.jobs = await client.list(); st.jobsError = ''; } catch (e) { st.jobs = null; st.jobsError = String(e.message || e); }
    st.jobsBusy = false; renderJobsOnly(); schedulePoll();
  }
  function schedulePoll() {
    clearTimeout(pollTimer); pollTimer = null;
    if ((S.pane !== 'analyze' && !S.analysisOut) || !(st.running || (st.jobs && st.jobs.some((j) => j.state === 'queued' || j.state === 'running')))) return;
    pollTimer = setTimeout(refreshJobs, 1500);
  }
  function renderJobsOnly() { const old = box && box.querySelector('#rjobs'); if (old) old.replaceWith(jobsBlock()); }
  function jobsBlock() {
    const wrap = h('div', { class: 'ajobs', id: 'rjobs' });
    const [ib, it] = tip('Runner jobs, newest first; finished jobs are deleted after download unless kept. Cancel stops a queued or running job.');
    wrap.append(h('div', { class: 'sub' }, 'Runner jobs', ib, h('button', { class: 'chip', id: 'rj-refresh', style: 'margin-left:auto', onclick: refreshJobs }, 'Refresh')), it);
    if (!runnerUrl()) { wrap.append(h('div', { class: 'hint' }, 'No runner is set: Settings > Extensions > Alloy Runner.')); return wrap; }
    if (st.jobsError) wrap.append(h('div', { class: 'errbox warn', id: 'rj-error' }, st.jobsError));
    else if (st.jobs && !st.jobs.length) wrap.append(h('div', { class: 'empty' }, 'No jobs on the runner'));
    for (const j of st.jobs || []) {
      const active = j.state === 'queued' || j.state === 'running', sym = { queued: '…', running: '▶', done: '✓', failed: '✕', cancelled: '◌' }[j.state] || '·';
      wrap.append(h('div', { class: 'row', 'data-job': j.id, 'data-state': j.state },
        h('span', { class: 'ico' }, sym), h('span', { class: 'nm' }, `${j.kind} · ${j.stage}`), h('span', { class: 'tag' }, `${j.state} ${Math.round((j.progress || 0) * 100)} %`),
        active ? h('button', { class: 'g', title: 'Cancel this job', 'data-job-cancel': j.id, onclick: async () => { try { await client.cancel(j.id); } catch (e) { say(String(e.message || e)); } refreshJobs(); } }, 'Cancel') : h('button', { class: 'g', title: 'Delete this job from the runner', 'data-job-delete': j.id, onclick: async () => { try { await client.remove(j.id); } catch (e) { say(String(e.message || e)); } refreshJobs(); } }, '✕')));
    }
    return wrap;
  }
  function remoteBlock(d) {
    const wrap = h('div', { class: 'aremote', id: 'aremote' });
    const url = runnerUrl();
    wrap.append(h('div', { class: 'hint', id: 'remote-note' }, url ? `Runs on your Alloy Runner at ${url}. Pressing run asks you to confirm before the design is sent.` : 'This analysis runs on your own Alloy Runner. Set its address and token under Settings > Extensions > Alloy Runner; nothing is sent until you confirm.'), jobsBlock());
    return wrap;
  }

  // ───────── overlays from the result's fields
  function overlayFor(f) {
    if (f.kind === 'surface') {
      const b = S.result && S.result.bodies.find((x) => x.name === f.body); if (!b) return null;
      const m = b.mesh || b.view;
      return { kind: 'surface', label: f.label || f.name, unit: f.unit, body: f.body, values: f.data, mesh: { pos: m.pos, idx: m.idx }, validity: st.result.validity, range: f.range || null, group: f.group || null, note: [f.note, f.grid ? gridText(f.grid) : null].filter(Boolean).join(' · ') || null, brief: f.brief || null };
    }
    if (f.kind === 'voxel') {
      const n = f.grid.dims['xyz'.indexOf(st.slice.axis)];
      return { kind: 'slice', label: f.name, unit: f.unit, field: { data: f.data, grid: f.grid }, axis: st.slice.axis, index: Math.round(st.slice.frac * (n - 1)), validity: st.result.validity, range: null, note: f.note || null, brief: f.brief || null,
        // the slice IS the section plane: moving it moves the cut, and the section bar moves it (secLink)
        onSlice: (axis, frac) => {
          const g = { data: f.data, grid: f.grid }, idx = Math.round(frac * (sliceCountOf(f.grid, axis) - 1));
          st.slice = { axis, frac }; if (secLink.set) secLink.set(axis, slicePlane(g, axis, idx).at);
          refreshOverlays();
        } };
    }
    if (f.kind === 'vector') {
      const v = vectorFieldSamples({ data: f.data, grid: f.grid });
      if (!v.values.length) return null;
      return { kind: 'vectors', label: f.name, unit: f.unit, positions: v.positions, vectors: v.vectors, values: v.values, lines: null, scale: null, validity: st.result.validity, range: null };
    }
    return null;
  }
  const sliceCountOf = (grid, axis) => grid.dims['xyz'.indexOf(axis)];
  const voxelField = () => (st.result ? st.result.fields.find((f) => f.kind === 'voxel' && st.shown.has(f.name)) : null);
  // the section bar moved: the slice follows it (same axis, the layer that holds the plane)
  secLink.subscribe((sec) => {
    const f = voxelField(); if (!f || !sec) return;
    const idx = layerAt(f.grid, sec.axis, sec.at), n = sliceCountOf(f.grid, sec.axis), frac = idx / Math.max(1, n - 1);
    if (st.slice.axis === sec.axis && Math.abs(st.slice.frac - frac) < 1e-9) return;
    st.slice = { axis: sec.axis, frac }; refreshOverlays();
  });
  function refreshOverlays() {
    extUi.clearOverlaysOf('analysis');
    if (!st.result) return;
    { // a slice and the section tool are one plane: a new slice takes the section's if one is on, otherwise it switches the section on at its own place
      const f = voxelField();
      if (f && st.linked !== st.result) {
        st.linked = st.result;
        if (S.sec && S.sec.on && secLink.current) { const sc = secLink.current, idx = layerAt(f.grid, sc.axis, sc.at); st.slice = { axis: sc.axis, frac: idx / Math.max(1, sliceCountOf(f.grid, sc.axis) - 1) }; }
        else if (secLink.set) { const idx = Math.round(st.slice.frac * (sliceCountOf(f.grid, st.slice.axis) - 1)); secLink.set(st.slice.axis, slicePlane({ data: f.data, grid: f.grid }, st.slice.axis, idx).at); }
      }
    }
    for (const f of st.result.fields) if (st.shown.has(f.name)) { const ov = overlayFor(f); if (ov) extUi.setOverlay('analysis', f.name, ov); }
  }

  // ───────── report
  async function exportReport() {
    const d = current(); if (!st.result || !d) return;
    const rows = await runner.rows(S.project, S.result, { run: false });
    const { md, json } = buildReport({ result: st.result, setup: st.setup || resolveSetup(S.project, S.result), project: S.project, analysis: d.item, rows });
    const png = Uint8Array.from(atob(env.snapshot().split(',')[1]), (c) => c.charCodeAt(0));
    const files = { 'report.md': md, 'report.json': JSON.stringify(json, null, 1), 'report.png': png };
    // the durability register and the test plan ride along when any durability result matches this design (suggestions for a qualified lab, not a certification)
    try {
      const entries = await runner.flagEntries(S.project, S.result);
      if (entries.length) { const reg = buildRegister(entries, S.project.risk || null), ctx = registerContext(S.project, entries); files['risk-register.csv'] = registerToCsv(reg, ctx); files['risk-register.md'] = registerToMarkdown(reg, ctx, { project: S.project.name }); files['test-plan.md'] = buildTestPlan({ project: S.project, entries, reg }).md; }
    } catch (_) { /* the report is still useful without the register */ }
    const zip = await writeZip(files);
    env.download(new Blob([zip], { type: 'application/zip' }), `${fileName(S.project.name)}_${slug(d.item.id)}_report.zip`); say('Report saved as a zip (risk register and test plan included).');
  }

  // ───────── sections
  const num = (v, fn, o = {}) => h('input', { type: 'number', step: 'any', value: v, 'aria-label': o.label || '', style: o.style || '', onchange: (e) => { const x = parseFloat(e.target.value); if (Number.isFinite(x)) fn(x); } });
  const sel = (opts, value, fn, label) => h('select', { 'aria-label': label || '', onchange: (e) => fn(e.target.value) }, opts.map((o) => h('option', { value: o.value ?? o, selected: (o.value ?? o) === value }, o.label ?? o)));

  const builtOf = (x) => BUILT_IN.find((b) => b.ext === x.ext && b.item === x.item.id);
  const whatText = (d) => { const b = d && builtOf(d); return b ? b.what : d && d.item.description ? d.item.description : ''; };
  // One list for everything: the four built-in analyses always (by plain name), then any other package that is switched on.
  function pickerSelect(l, d) {
    const have = new Set(l.map((x) => `${x.ext}/${x.item.id}`));
    const opts = BUILT_IN.map((b) => ({ value: `${b.ext}/${b.item}`, label: b.name }));
    for (const x of l) if (!builtOf(x)) opts.push({ value: `${x.ext}/${x.item.id}`, label: analysisTitle(x.item.label, x.pkg.manifest.name) });
    const cur = d ? `${d.ext}/${d.item.id}` : '';
    if (!cur) opts.unshift({ value: '', label: 'Pick an analysis' });
    return sel(opts, cur, (v) => {
      const b = BUILT_IN.find((x) => `${x.ext}/${x.item}` === v);
      if (b && !have.has(v) && env.openAnalysis) { env.openAnalysis(b.kind); return; } // not installed or not on yet: install from our own files, switch on, select
      st.sel = v; st.held = ''; st.result = null; st.rows = []; st.jobs = null; st.jobsError = ''; st.error = ''; refreshOverlays(); render();
    }, 'Analysis');
  }
  function analysisSection(parts) {
    const l = list(), d = current();
    const sec = h('div', { class: 'asec' });
    const [ib, it] = tip((d && d.item.description ? d.item.description + ' ' : '') + 'The setup is saved in the project; results stay in this browser. An experimental result never decides a pass or a fail.'); // one tip: what this does and how it runs
    sec.append(h('div', { class: 'shead' }, h('h2', {}, 'Analysis'), ib), it);
    sec.append(pickerSelect(l, d), h('div', { class: 'hint', id: 'an-what' }, whatText(d)));
    if (d && (d.item.settings || []).length) parts.inner.push(settingsBlock(d)); // behind "Settings"
    sec.append(h('div', { class: 'chips' },
      st.running ? h('button', { class: 'chip', id: 'an-cancel', onclick: cancel }, 'Cancel') : h('button', { class: 'chip on', id: 'an-run', disabled: (!S.result || !S.result.bodies.length) && !(env.noEnclosure && env.noEnclosure()), title: !S.result || !S.result.bodies.length ? 'Nothing to analyse yet' : 'Run this analysis', onclick: run }, 'Run'),
      (() => { const e = d && !st.running ? etaOf(d) : {}; return e.seconds ? h('span', { class: 'eta', id: 'an-eta' }, etaText(e.seconds, e.measured)) : null; })()));
    if (d && !st.running && d.item.id === 'airflow') { // say before running that it cannot, and offer the one change that lets it
      const pf = airflowPreflight({ bodies: S.result ? S.result.bodies : [], project: S.project, settings: (((S.project.ext || {})[d.ext] || {}).settings) || {}, gpu: hasGpu() });
      if (pf) sec.append(h('div', { class: 'errbox warn', id: 'an-preflight' }, pf.text, pf.capNeed ? h('div', { class: 'chips' }, h('button', { class: 'chip on', id: 'an-preflight-fix', onclick: () => applyFix(d, { label: 'Allow more time and run', settings: { max_seconds: pf.capNeed } }) }, `Allow ${pf.capNeed >= 90 ? Math.round(pf.capNeed / 60) + ' min' : pf.capNeed + ' s'} and run`)) : null));
    }
    if (st.running) { const rd = running() || d, other = rd && d && rd !== d; if (other) sec.append(h('div', { class: 'hint', id: 'an-other-running' }, `${rd.item.label} is running. Its result is reported when it finishes; run ${d.item.label} after it.`)); bar = h('div', { class: 'pbar-fill', style: `width:${Math.round(st.progress * 100)}%` }); sec.append(h('div', { class: 'pbar', role: 'progressbar', 'aria-label': `${rd ? rd.item.label : 'Analysis'} progress` }, bar)); remEl = h('div', { class: 'eta', id: 'an-remaining', 'aria-live': 'off' }, stageText(rd, st.progress) + remainingText({ progress: st.progress, elapsed: (Date.now() - (st.t0 || Date.now())) / 1000, guess: rd ? etaOf(rd).seconds : null })); sec.append(remEl); }
    if (st.error) sec.append(h('div', { class: st.error === 'Cancelled.' ? 'hint' : 'errbox', id: 'an-error' }, st.error));
    if (/nothing holds the model/.test(st.error || '') && S.result) sec.append(h('button', { class: 'chip', id: 'an-hold', type: 'button', title: 'Fixes each body by its underside', onclick: () => { if (ops(holdBelow(S.project, S.result))) setTimeout(run, 120); } }, 'Hold it from below'));
    if (st.result && !(st.running && st.result.invalid)) sec.append(resultBlock()); // a refusal is not left on screen (with its fix button) while a new run is going: it answered the old inputs
    if (d && needsRemote(d)) sec.append(remoteBlock(d));
    if (d) parts.inner.push(checksBlock(d));
    return sec;
  }

  // Settings declared by the analysis (contributes.analyses[].settings), stored in the project as ext[<package id>].settings through
  // the ext_set op, so they are saved with the document, undoable, and part of the result cache key.
  function settingsBlock(d) {
    const stored = (S.project.ext && S.project.ext[d.ext] && S.project.ext[d.ext].settings) || {}, cur = (k, def) => (stored[k] !== undefined ? stored[k] : def);
    const ASSUME = { mode: 'assumed_mode', preset: 'assumed_preset', drop_m: 'assumed_preset', preset_dir: 'assumed_preset', preset_g: 'assumed_preset', drop_stop_mm: 'assumed_preset' };
    const set = (key, value) => { const now = (S.project.ext && S.project.ext[d.ext] && S.project.ext[d.ext].settings) || {}, next = { ...now, [key]: value }; if (ASSUME[key]) delete next[ASSUME[key]]; return ops([{ op: 'ext_set', id: d.ext, key: 'settings', value: next }]); }; // an edit of a seeded setting is the person's own now; the settings are read as they are now, not as they were when this field was drawn
    const wrap = h('div', { class: 'asettings', id: 'an-settings' });
    const [ib, it] = tip('Saved with the project. A changed setting means a new run.');
    wrap.append(h('div', { class: 'sub' }, 'Settings', ib), it);
    for (const s of d.item.settings) {
      if (s.when) { const [wk, wv] = Object.entries(s.when)[0]; if (cur(wk, (d.item.settings.find((x) => x.key === wk) || {}).def) !== wv) continue; }
      const v = cur(s.key, s.def), [sb, st2] = s.tip ? tip(s.tip) : [null, null];
      const QL = { auto: 'Automatic', draft: 'Coarse (fastest)', normal: 'Normal (slower)', fine: 'More detail (slowest)' }, opts = s.key === 'quality' ? s.opts.map((o) => ({ value: o.value ?? o, label: QL[o.value ?? o] || (o.label ?? o) })) : s.opts;
      const ctl = s.kind === 'enum' ? sel(opts, v, (x) => set(s.key, x), s.label)
        : s.kind === 'bool' ? h('input', { type: 'checkbox', checked: !!v, 'aria-label': s.label, onchange: (e) => set(s.key, e.target.checked) })
        : h('input', { type: 'number', step: 'any', value: v, min: s.min, max: s.max, 'aria-label': s.label, style: 'width:90px', onchange: (e) => { const x = parseFloat(e.target.value); if (Number.isFinite(x)) set(s.key, Math.min(s.max ?? Infinity, Math.max(s.min ?? -Infinity, x))); } });
      ctl.setAttribute('data-setting', s.key);
      wrap.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, s.label), sb), ctl, s.unit ? h('span', { class: 'tag' }, s.unit) : null, ASSUME[s.key] && stored[ASSUME[s.key]] ? h('span', { class: 'tag assumed', 'data-assumed': s.key }, 'assumed') : null));
      if (st2) wrap.append(st2);
    }
    return wrap;
  }

  function resultBlock() {
    const r = st.result, wrap = h('div', { class: 'ares', id: 'an-result' });
    const [vb, vt] = tip(VALIDITY_TEXT[r.validity]);
    wrap.append(h('div', { class: 'sub' }, 'Result', h('span', { class: `vbadge ${r.validity}`, id: 'an-validity' }, notConverged(r) ? `${BADGE[r.validity]} · NOT CONVERGED` : BADGE[r.validity]), vb, h('span', { class: 'tag', style: 'margin-left:auto', title: resultTiming(r).tip }, resultTiming(r).text)), vt);
    const vdb = verdictBlock(r); if (vdb) wrap.append(vdb);
    const imp = improveStrip(r, current()); if (imp) { imp.id = 'an-improve'; wrap.append(imp); } // what to do about it, right under the sentence
    // then each declared check against its limit, in words and a mark (not colour alone), whether or not the check is switched on for the scorecard; none when the result is not valid or the check does not apply to this run
    const d = current(), vs = r.invalid ? [] : ((d && d.item.checks) || []).filter((c) => !(r.na || []).includes(c.id)).map((c) => {
      const m = r.summary.find((x) => x.metric === c.metric); if (!m || typeof m.value !== 'number') return null;
      const lim = conds().limits[`${d.ext}:${d.item.id}:${c.id}`] ?? c.limit, ok = compare(m.value, c.op, lim);
      if (/^dead_zone_/.test(c.metric) && (r.summary.find((x) => x.metric === 'converged') || {}).value === 0) return h('div', { class: 'verdict', 'data-verdict': c.id }, h('span', { class: 'ico' }, '–'), h('span', { class: 'nm' }, checkLabel(c.label)), h('b', {}, 'n/a (not settled)'));
      if (ok && r.unused) return h('div', { class: 'verdict', 'data-verdict': c.id, title: `Left out ${unusedText(r)}` }, h('span', { class: 'ico' }, '–'), h('span', { class: 'nm' }, checkLabel(c.label)), h('b', {}, 'cannot judge'));
      return h('div', { class: 'verdict ' + (ok ? 'pass' : 'fail'), 'data-verdict': c.id }, h('span', { class: 'ico' }, ok ? '✓' : '✕'), h('span', { class: 'nm' }, checkLabel(c.label)), h('b', {}, `${fmtRow(m, c.unit || m.unit)} ${ok ? 'within' : 'over'} ${lim}`));
    }).filter(Boolean);
    if (vs.length) wrap.append(h('div', { class: 'verdicts' }, vs));
    const nums = h('details', { class: 'xlog an-numbers', id: 'an-numbers' }, h('summary', { title: 'Every number, assumption and note' }, 'All numbers'));
    const unsettled = (r.summary.find((x) => x.metric === 'converged') || {}).value === 0, nAt = (s) => unsettled && /^dead_zone_/.test(s.metric); // a snapshot's dead-air share is not a number to quote
    nums.append(h('div', { class: 'facts' }, r.summary.filter((s) => !/^part_(mean|peak)\./.test(s.metric)).map((s) => h('div', { title: s.where ? `at ${s.where.map((v) => +v.toFixed(1)).join(', ')} mm` : TERMS[s.metric] || '', 'data-metric': s.metric, 'data-value': nAt(s) ? 'n/a' : typeof s.value === 'number' ? String(+s.value.toPrecision(5)) : String(s.value), 'data-unit': s.unit || '', ...(s.capped ? { 'data-capped': '1' } : {}) }, h('span', {}, rowLabel((current() || { item: {} }).item.id, s.metric, !!r.use)), h('b', {}, nAt(s) ? 'n/a (not settled)' : fmtRow(s))))));
    const pt = partTempTable(r, h); if (pt) wrap.append(pt);
    const mb = modesBlock(r); if (mb) wrap.append(mb);
    const sb = shockBlock(r); if (sb) wrap.append(sb);
    const rk = dur.riskBlock(r, (current() || {}).item); if (rk) wrap.append(rk);
    const allW = [...new Set(r.warnings)], isAsm = (w) => /^ASSUMED: /.test(w) || /^Body ".*?" has no material\b/.test(w), asmW = allW.filter(isAsm); // a body with no material runs as PLA: an assumption, tagged like the others (the report lists it so too)
    for (const w of asmW) nums.append(h('div', { class: 'errbox warn assumed', 'data-warning': '', 'data-assumed': '' }, h('span', { class: 'tag' }, 'ASSUMED'), ' ', w.replace(/^ASSUMED: /, '')));
    for (const w of allW) if (!isAsm(w)) nums.append(h('div', { class: 'errbox warn', 'data-warning': '' }, w));
    wrap.append(nums);
    if (r.invalid) nums.open = true; // when the numbers must not be read as an answer, the reasons are not folded away
    if (r.fields.length) {
      wrap.append(h('div', { class: 'sub' }, 'Fields'));
      for (const f of r.fields) {
        const on = st.shown.has(f.name), drawable = true;
        wrap.append(h('div', { class: 'row frow' + (on ? ' sel' : ''), 'data-frow': f.name }, // the name keeps its room; the grid line wraps under it (r15: a long grid line squeezed the name to nothing)
          h('span', { class: 'ico' }, f.kind === 'surface' ? '▦' : f.kind === 'voxel' ? '▤' : '➚'), h('span', { class: 'nm', title: f.name }, fieldLabel(f.name)),
          h('span', { class: 'tag' }, f.kind === 'voxel' ? gridText(f.grid) : f.kind === 'surface' ? `${f.data.length} vertices${f.grid ? ' · ' + gridText(f.grid) : ''}` : 'vectors, drawn as arrows'),
          h('button', { class: 'g' + (on ? ' on' : ''), disabled: !drawable, title: on ? 'Hide in viewport' : 'Show in viewport', 'aria-label': `${on ? 'Hide' : 'Show'} ${fieldLabel(f.name)} in viewport`, 'data-field': f.name, onclick: () => { on ? st.shown.delete(f.name) : st.shown.add(f.name); refreshOverlays(); render(); blip(on ? 360 : 700); } }, on ? '●' : '○')));
      }
    }
    wrap.append(h('div', { class: 'chips' }, h('button', { class: 'chip', id: 'an-report', onclick: exportReport }, 'Export report')));
    return wrap;
  }

  // The mode list of Modes and vibration (A6c): frequency, how much of the mass the mode moves along x, y and z, and a picker that draws one mode shape at a time
  // (the colour is the displacement relative to its own largest value: one scale per field, the number in the legend; the shape is static, not animated).
  function modesBlock(r) {
    const ms = r.modes; if (!ms || !ms.length) return null;
    const wrap = h('div', { class: 'amodes', id: 'modes-pane' });
    const [ib, it] = tip('Each row is a natural mode: its frequency and mass share along x, y, z. Pick one to draw it; a named part is rattling on its cradle.');
    wrap.append(h('div', { class: 'sub' }, 'Modes', ib), it);
    for (const m of ms) {
      const names = r.fields.filter((f) => m.field && f.name.startsWith(m.field + ':')).map((f) => f.name), on = names.length > 0 && names.every((n) => st.shown.has(n));
      const mx = Math.max(m.eff_mass.x, m.eff_mass.y, m.eff_mass.z), ax = ['x', 'y', 'z'].find((a) => m.eff_mass[a] === mx);
      const pick = () => { if (!names.length) return; for (const f of r.fields) if (/^mode_shape_\d+:/.test(f.name)) st.shown.delete(f.name); for (const n of names) st.shown.add(n); refreshOverlays(); render(); blip(700); };
      wrap.append(h('div', { class: 'row crow' + (on ? ' sel' : ''), role: 'button', tabindex: names.length ? '0' : '-1', 'aria-pressed': String(on), 'aria-label': `Mode ${m.index}, ${m.frequency_hz.toFixed(1)} hertz${names.length ? '' : ', no shape returned'}`, 'data-mode': String(m.index), 'data-freq': String(m.frequency_hz), style: names.length ? '' : 'opacity:.6', onclick: pick, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } } },
        h('span', { class: 'ico' }, on ? '●' : '○'), h('span', { class: 'nm' }, `mode ${m.index} · ${m.frequency_hz < 100 ? m.frequency_hz.toFixed(1) : m.frequency_hz.toFixed(0)} Hz`),
        h('span', { class: 'tag' }, `${(100 * mx).toFixed(0)} % of mass along ${ax}${m.part ? ` · ${m.part} on its cradle` : ''}`)));
    }
    return wrap;
  }

  // The pulse table and the shock response spectra of Shock (A6d): one row per pulse (peak stress, safety factor, amplification against quasi-static), one curve per pulse with the natural frequencies marked.
  function shockBlock(r) {
    const ps = r.pulses || [], cs = (r.series || []).filter((c) => c.scale); if (!ps.length && !cs.length) return null;
    const wrap = h('div', { class: 'ashock', id: 'shock-pane' });
    const [ib, it] = tip('Each row is one pulse: peak stress, safety factor, and amplification (1 means it rides rigidly). The curve is the shock response spectrum; ticks are modes.');
    wrap.append(h('div', { class: 'sub' }, 'Shock pulses', ib), it);
    for (const p of ps) {
      wrap.append(h('div', { class: 'row crow', 'data-pulse': p.id, 'data-stress': String(p.stress_mpa), 'data-sf': p.safety_factor == null ? '' : String(p.safety_factor), 'data-daf': String(p.daf) },
        h('span', { class: 'ico' }, p.placeholder ? '△' : '·'), h('span', { class: 'nm', title: p.source }, p.label),
        h('span', { class: 'tag' }, `${p.axis} · ${+p.stress_mpa.toPrecision(3)} MPa · ${p.safety_factor == null ? 'no strength' : 'SF ' + +p.safety_factor.toPrecision(3)} · amplification ${+p.daf.toPrecision(3)}${p.placeholder ? ' · placeholder' : ''}`)));
      for (const q of (p.parts || [])) wrap.append(h('div', { class: 'row crow sub2', 'data-pulse-part': `${p.id}:${q.name}` }, h('span', { class: 'ico' }, '·'), h('span', { class: 'nm' }, q.name), h('span', { class: 'tag' }, `${Math.round(q.accel_g)} g${q.limit_g ? ' of ' + q.limit_g + ' g' : ''}`)));
    }
    for (const c of cs) wrap.append(srsChart(c));
    return wrap;
  }
  function srsChart(c) {
    // log frequency axis (and log response when scale is loglog); the marks are vertical ticks with their mode number
    const W = 260, H = 84, lg = (v) => Math.log10(Math.max(v, 1e-9)), X = c.xs.map(lg), x0 = X[0], x1 = X[X.length - 1], loglog = c.scale === 'loglog';
    const Y = c.ys.map((v) => (loglog ? lg(v) : v)), y0 = loglog ? Math.min(...Y) : 0, y1 = Math.max(...Y, y0 + 1e-9);
    const px = (x) => ((x - x0) / Math.max(x1 - x0, 1e-9)) * W, py = (y) => H - ((y - y0) / Math.max(y1 - y0, 1e-9)) * H;
    const d = h('div', { class: 'rseries', 'data-series': c.name });
    d.append(h('div', { class: 'hint' }, `${c.name}. Peak ${+Math.max(...c.ys).toPrecision(3)} (${c.y}) between ${+c.xs[0].toPrecision(3)} and ${+c.xs[c.xs.length - 1].toPrecision(3)} Hz; log frequency axis, numbered ticks are the natural modes.`));
    d.append(h('div', { class: 'rspark', style: 'color:var(--acc)' }, linePlot({ w: W, h: H, label: c.name, points: X.map((x, i) => [px(x), py(Y[i])]), ticks: (c.marks || []).map((m) => ({ x: px(lg(m.x)), text: m.label })) })));
    return d;
  }

  function checksBlock(d) {
    const cs = d.item.checks || []; if (!cs.length) return h('div', {});
    const wrap = h('div', { class: 'achecks' });
    const [cb, ct] = tip('Thresholds for this analysis. A check on an experimental result is shown but never fails the design.');
    wrap.append(h('div', { class: 'sub' }, 'Checks', cb), ct);
    for (const c of cs) {
      if (st.result && (st.result.na || []).includes(c.id)) { wrap.append(h('div', { class: 'row crow', 'data-check': `${d.ext}:${d.item.id}:${c.id}`, 'data-na': '' }, h('span', { class: 'ico' }, '–'), h('span', { class: 'nm' }, c.label), h('span', { class: 'tag' }, 'not used for natural convection'))); continue; }
      const key = `${d.ext}:${d.item.id}:${c.id}`, lim = conds().limits[key] ?? c.limit, row = st.rows.find((r) => r.id === key);
      wrap.append(h('div', { class: 'row crow ' + (row ? (row.pass ? 'pass' : 'fail') : ''), 'data-check': key },
        h('span', { class: 'ico' }, row ? (row.pass ? '✓' : row.severity === 'advisory' ? '△' : '✕') : '·'), h('span', { class: 'nm' }, checkLabel(c.label)),
        h('span', { class: 'tag', title: `${c.metric} ${c.op}` }, ruleLabel(c.metric, c.op)), num(lim, (v) => ops([{ op: 'set_limit', key, value: v }]), { label: `${c.label} limit`, style: 'width:84px' }), h('span', { class: 'tag' }, c.unit || ''),
        row ? h('span', { class: 'tag' }, detailLabel(row.detail)) : null));
    }
    return wrap;
  }

  // ───────── how the device is used over time (analysis/shared/use-profile.js): the global profile and, per heat source, its own
  const U_UNITS = [['s', 1], ['min', 60], ['h', 3600]];
  const unitOf = (sec) => (sec >= 3600 && sec % 360 === 0 ? 'h' : sec >= 60 && sec % 60 === 0 ? 'min' : 's');
  const sameUse = (a, b) => JSON.stringify(a ? { mode: a.mode, on_s: a.on_s, off_s: a.off_s } : null) === JSON.stringify(b ? { mode: b.mode, on_s: b.on_s, off_s: b.off_s } : null);
  /** The controls of one profile: a preset list, and the numbers (with units) once it is not "Always on". `set(use)` receives a whole new profile (a person's edit is never ASSUMED). */
  function useEditor(cur, set, key, own) {
    const norm = normUse(cur), hit = USE_PRESETS.find((p) => sameUse(p.use, norm)), wrap = h('div', { class: 'usectl', 'data-use': key });
    const opts = [...USE_PRESETS.map((p) => ({ value: p.id, label: p.label })), ...(hit ? [] : [{ value: 'custom', label: `Custom (${useWords(cur)})` }])];
    const pick = (id) => { const p = USE_PRESETS.find((x) => x.id === id); if (!p) return; set(p.use ? { ...p.use } : own ? { mode: 'continuous' } : null); };
    const ps = sel(opts, hit ? hit.id : 'custom', pick, own ? 'Own use' : 'Use'); ps.dataset.useKind = 'preset';
    wrap.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'use')), ps));
    if (norm) {
      const one = norm.mode === 'once', numUnit = (sec, lbl, fn) => {
        const u = unitOf(sec), f = U_UNITS.find((x) => x[0] === u)[1], inp = num(+(sec / f).toFixed(4), () => {}, { label: lbl, style: 'width:76px' }), us = sel(U_UNITS.map((x) => x[0]), u, () => {}, `${lbl} unit`);
        const go = () => { const v = parseFloat(inp.value); if (Number.isFinite(v)) fn(v * U_UNITS.find((x) => x[0] === us.value)[1]); };
        inp.onchange = go; us.onchange = go; return h('span', { class: 'xrow', style: 'margin:0;flex-wrap:nowrap' }, inp, us);
      };
      const kind = sel([{ value: 'cycle', label: 'On and off' }, { value: 'once', label: 'One burst' }], norm.mode, (v) => set(v === 'once' ? { mode: 'once', on_s: norm.on_s } : { mode: 'cycle', on_s: norm.on_s, off_s: norm.off_s ?? Math.max(norm.on_s, 60) }), 'Kind of use');
      wrap.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'kind')), kind));
      wrap.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, one ? 'run' : 'on')), numUnit(norm.on_s, one ? 'Run length' : 'Time on', (sec) => set(one ? { mode: 'once', on_s: sec } : { mode: 'cycle', on_s: sec, off_s: norm.off_s }))));
      if (!one) wrap.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'off')), numUnit(norm.off_s, 'Time off', (sec) => set({ mode: 'cycle', on_s: norm.on_s, off_s: sec }))));
    }
    return wrap;
  }
  function useControl(c) {
    const cur = c.use || null, norm = normUse(cur), box = h('div', { class: 'ause', id: 'use-ctl' });
    const [ub, ut] = tip('Power is the power while on; always on is the default. Heat reports peak, average and left-running figures.');
    box.append(h('div', { class: 'sub' }, 'Use', ub), ut);
    box.append(useEditor(cur, (u) => ops([{ op: 'set_use', use: u }]), 'all', false));
    box.append(h('div', { class: 'fld' }, h('span', { class: 'lb' }), h('span', { class: 'rv', id: 'use-note', style: 'margin:0' }, cur && cur.assumed ? h('span', { class: 'tag assumed' }, 'ASSUMED') : null, cur && cur.assumed ? ' ' : '', cur ? useWords(cur) : 'always on', !cur ? h('span', { class: 'tag', style: 'margin-left:6px' }, 'default') : null)));
    return box;
  }
  function ownUseRow(c, hs) {
    const has = hs.use != null, row = h('div', { class: 'xrow own-use', 'data-own-use': hs.id });
    const eff = useOfHeat(c, hs), label = has ? 'own use' : 'follows the use above';
    row.append(h('button', { class: 'chip' + (has ? ' on' : ''), 'aria-pressed': has ? 'true' : 'false', 'aria-label': `Own use for ${hs.target.pcb != null ? hs.target.pcb : hs.target.body}`, title: 'Give this source its own use', onclick: () => ops([{ op: 'set_use', source: hs.id, use: has ? null : (eff ? { ...eff } : { mode: 'continuous' }) }]) }, 'Own use'), h('span', { class: 'tag' }, has ? (hs.use.assumed ? 'ASSUMED ' : '') + useWords(hs.use) : label));
    if (has) { const e = useEditor(hs.use, (u) => ops([{ op: 'set_use', source: hs.id, use: u }]), hs.id, true); e.style.flexBasis = '100%'; row.append(e); }
    return row;
  }

  function conditionsSection() {
    const c = conds(), sec = h('div', { class: 'asec' });
    const [ib, it] = tip('Loads and conditions are saved in the project and shared by all analyses. Shown in °C, W, N, Pa, m/s and g; positions in mm.');
    sec.append(h('div', { class: 'sub' }, 'Conditions', ib), it);
    sec.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'ambient °C')), num(+units.kToC(c.ambient.temperature_K).toFixed(2), (v) => ops([{ op: 'set_ambient', ambient: { temperature_K: units.cToK(v) } }]), { label: 'Ambient temperature °C' })));
    sec.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'air m/s')), num(c.ambient.airspeed_ms, (v) => ops([{ op: 'set_ambient', ambient: { airspeed_ms: Math.max(0, v) } }]), { label: 'Air speed m/s' }), h('span', { class: 'rv' }, c.ambient.airspeed_ms > 0 ? 'forced air' : 'still air')));
    sec.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'gravity')), sel(FACES, c.ambient.gravity, (v) => ops([{ op: 'set_ambient', ambient: { gravity: v } }]), 'Gravity direction')));
    // heat sources
    const pcb = ((S.project.pcb && S.project.pcb.components) || []).map((x) => x.name), bs = bodies();
    sec.append(h('div', { class: 'sub' }, 'Heat sources'));
    for (const hs of c.heat) { sec.append(h('div', { class: 'row', 'data-heat': hs.id }, h('span', { class: 'ico' }, '♨'), h('span', { class: 'nm' }, hs.target.pcb != null ? `PCB ${hs.target.pcb}` : `Body ${hs.target.body}`), num(hs.power_W, (v) => ops([{ op: 'set_condition', list: 'heat', item: heatItem(hs, v) }]), { label: 'Power W', style: 'width:76px' }), h('span', { class: 'tag' }, hs.assumed ? 'W · assumed' : 'W'), h('button', { class: 'g', title: 'Remove', onclick: () => ops([{ op: 'remove_condition', list: 'heat', id: hs.id }]) }, '✕'))); sec.append(ownUseRow(c, hs)); }
    const hTarget = h('select', { id: 'heat-target', 'aria-label': 'Heat source target' }, [...pcb.map((n) => h('option', { value: `pcb:${n}` }, `PCB ${n}`)), ...bs.map((n) => h('option', { value: `body:${n}` }, `Body ${n}`))]);
    const hW = h('input', { type: 'number', step: 'any', value: '1', id: 'heat-w', 'aria-label': 'Power W', style: 'width:76px' });
    sec.append(h('div', { class: 'xrow' }, hTarget, hW, h('button', { class: 'chip', id: 'heat-add', disabled: !hTarget.options.length, onclick: () => { const [k, ...r] = hTarget.value.split(':'); const w = parseFloat(hW.value); if (!(w >= 0)) return say('Power must be zero or more watts.'); const g = c.heat.find((x) => x.assumed); if (ops([{ op: 'set_condition', list: 'heat', item: { id: nextId('h', c.heat), target: { [k]: r.join(':') }, power_W: w } }]) && g) say(`${w} W added. The assumed ${g.power_W} W in ${g.target.pcb || g.target.body} is gone, so the total is what you set.`); } }, '+ add')));
    sec.append(useControl(c));
    // mounts
    sec.append(h('div', { class: 'sub' }, 'Mounts'));
    for (const m of c.mounts) sec.append(h('div', { class: 'row', 'data-mount': m.id }, h('span', { class: 'ico' }, m.kind === 'fixed' ? '⏚' : m.kind === 'slider' ? '⇔' : '≋'), h('span', { class: 'nm' }, `${m.kind} · ${m.body} ${m.face}`), h('span', { class: 'tag' }, m.kind === 'contact' ? `${m.conductance_W_m2K} W/m²K` : m.assumed ? `${m.kind} · assumed` : m.kind), h('button', { class: 'g', title: 'Remove', onclick: () => ops([{ op: 'remove_condition', list: 'mounts', id: m.id }]) }, '✕')));
    const mk = sel(['contact', 'fixed', 'slider'], 'contact', () => {}, 'Mount kind'), mb = sel(bs.length ? bs : [''], bs[0] || '', () => {}, 'Mount body'), mf = sel(FACES, '-z', () => {}, 'Mount face'), mc = h('input', { type: 'number', value: '50', step: 'any', 'aria-label': 'Contact conductance W/m²K', style: 'width:84px' });
    sec.append(h('div', { class: 'xrow' }, mk, mb, mf, mc, h('button', { class: 'chip', id: 'mount-add', disabled: !bs.length, onclick: () => ops([{ op: 'set_condition', list: 'mounts', item: { id: nextId('m', c.mounts), kind: mk.value, body: mb.value, face: mf.value, ...(mk.value === 'contact' ? { conductance_W_m2K: parseFloat(mc.value) || 0 } : {}) } }]) }, '+ add')));
    // loads
    const [lb, lt] = tip(ACCEL_ASSUMPTION + ' A drop or recoil becomes an equivalent g.');
    sec.append(h('div', { class: 'sub' }, 'Loads', lb), lt);
    for (const l of c.loads) sec.append(h('div', { class: 'row', 'data-load': l.id }, h('span', { class: 'ico' }, l.kind === 'acceleration' ? 'g' : l.kind === 'force' ? '➜' : 'P'),
      h('span', { class: 'nm' }, l.kind === 'acceleration' ? `${+units.ms2ToG(l.accel_ms2).toFixed(2)} g toward ${l.direction}` : l.kind === 'force' ? `${Math.hypot(...l.vector_N).toFixed(1)} N on ${l.body} ${l.face}` : `${l.pressure_Pa} Pa on ${l.body} ${l.face}`),
      h('span', { class: 'tag' }, l.kind === 'acceleration' ? 'quasi-static' : l.kind), h('button', { class: 'g', title: 'Remove', onclick: () => ops([{ op: 'remove_condition', list: 'loads', id: l.id }]) }, '✕')));
    const lk = sel(['acceleration', 'force', 'pressure'], 'acceleration', () => {}, 'Load kind'), lg = h('input', { type: 'number', value: '1000', step: 'any', 'aria-label': 'Load value (g, N or Pa)', style: 'width:84px' }), ld = sel(FACES, '-z', () => {}, 'Direction or face'), lbd = sel(bs.length ? bs : [''], bs[0] || '', () => {}, 'Load body');
    sec.append(h('div', { class: 'xrow' }, lk, lg, ld, lbd, h('button', { class: 'chip', id: 'load-add', onclick: () => {
      const v = parseFloat(lg.value); if (!Number.isFinite(v)) return say('Enter a number.');
      const item = lk.value === 'acceleration' ? { id: nextId('l', c.loads), kind: 'acceleration', accel_ms2: Math.abs(v) * G0, direction: ld.value }
        : lk.value === 'force' ? { id: nextId('l', c.loads), kind: 'force', body: lbd.value, face: ld.value, vector_N: ld.value.startsWith('-') ? [0, 0, 0].map((_, i) => ('xyz'[i] === ld.value[1] ? -Math.abs(v) : 0)) : [0, 0, 0].map((_, i) => ('xyz'[i] === ld.value[1] ? Math.abs(v) : 0)) }
        : { id: nextId('l', c.loads), kind: 'pressure', body: lbd.value, face: ld.value, pressure_Pa: v };
      ops([{ op: 'set_condition', list: 'loads', item }]); } }, '+ add')));
    return sec;
  }

  function materialsSection() {
    const sec = h('div', { class: 'asec' }), mats = [...allMaterials(S.project).values()];
    const [ib, it] = tip('Typical published values, not measurements; each shows its source and quality. Bodies with no material are assumed PLA, and results say so.');
    sec.append(h('div', { class: 'sub' }, 'Materials', ib), it);
    for (const n of bodies()) {
      const { material, assumed } = materialOf(S.project, n);
      sec.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, n)),
        h('select', { 'data-body-material': n, 'aria-label': `Material of ${n}`, onchange: (e) => ops([{ op: 'set_body_material', body: n, material: e.target.value || null }]) },
          [h('option', { value: '' }, `(not set: ${material.name} assumed)`), ...mats.map((m) => h('option', { value: m.id, selected: !assumed && m.id === material.id }, m.name))]), assumed ? h('span', { class: 'tag' }, 'assumed') : null));
    }
    // properties of the material of the selected body
    const selBody = S.selBody && bodies().includes(S.selBody) ? S.selBody : bodies()[0];
    if (selBody) {
      const { material } = materialOf(S.project, selBody);
      sec.append(h('details', { class: 'xlog' }, h('summary', {}, `${material.name} sources`),
        h('div', { class: 'facts' }, PROPS.map((p) => { const v = material.properties[p.k]; return h('div', { title: (v.sources || []).map((s) => (SOURCES[s] ? SOURCES[s].citation : s)).join('; ') + (v.note ? ' — ' + v.note : '') }, h('span', {}, p.label), v.value == null ? 'n/a' : `${toUi(p, v.value)} ${p.ui} · ${v.quality}${v.range ? ` (${toUi(p, v.range[0])} to ${toUi(p, v.range[1])})` : ''}`); })),
        h('div', { class: 'hint' }, material.notes || '')));
    }
    // custom materials
    for (const m of S.project.analysis.materials) sec.append(h('div', { class: 'row', 'data-material': m.id }, h('span', { class: 'ico' }, '◆'), h('span', { class: 'nm' }, m.name), h('span', { class: 'tag' }, 'yours'), h('button', { class: 'g', title: 'Remove', onclick: () => ops([{ op: 'remove_material', id: m.id }]) }, '✕')));
    const form = h('details', { class: 'xlog' }, h('summary', {}, 'Add a material')), name = h('input', { placeholder: 'name', 'aria-label': 'Material name', id: 'mat-name' });
    const inputs = PROPS.map((p) => h('label', { class: 'matf' }, h('span', { class: 'lb' }, `${p.label}${p.ui ? ' · ' + p.ui : ''}`), h('input', { type: 'number', step: 'any', 'data-prop': p.k, placeholder: p.k })));
    const qsel = sel(QUALITIES.filter((q) => q !== 'n/a'), 'measured', () => {}, 'Quality of the values');
    form.append(name, h('div', { class: 'matgrid' }, inputs), h('div', { class: 'xrow' }, qsel, h('button', { class: 'chip', id: 'mat-add', onclick: () => {
      const called = name.value.trim(), id = idFor(called.toLowerCase().replace(/_/g, '-'), (x) => mats.some((m) => m.id === x && m.name !== called), 'material', 32);
      const props = {};
      for (const p of PROPS) { const el = form.querySelector(`[data-prop="${p.k}"]`), v = el.value === '' ? null : fromUi(p, parseFloat(el.value)); props[p.k] = v == null ? { value: null, quality: 'n/a', sources: [] } : { value: v, quality: qsel.value, sources: ['user'] }; }
      ops([{ op: 'set_material', material: { id, name: name.value.trim(), class: 'custom', notes: 'Entered by the user.', properties: props } }]);
    } }, 'save')));
    sec.append(form);
    return sec;
  }

  function render(target) {
    if (target) box = target;
    if (!box) return;
    if (rendering) { renderAgain = true; return; } // a render started from inside a render (a change event fired while the old fields are taken out) runs once the outer one is done, never into the same box at the same time
    rendering = true;
    try { do { renderAgain = false; renderOnce(); } while (renderAgain); } finally { rendering = false; }
  }
  // Every commit rebuilds the model and the landed build re-renders this pane (main.js applyResult -> renderPanes), often seconds after
  // the commit that started it. That redraw must not take the field the person is in away from them: the focused field keeps its focus
  // and the number still being typed (not half-committed by the redraw); its change is sent on blur as the browser would have.
  function renderOnce() {
    const ae = document.activeElement, keepSel = (el) => (el.dataset.setting ? `[data-setting="${el.dataset.setting}"]` : el.id ? '#' + CSS.escape(el.id) : null);
    const own = window.event && window.event.type === 'change' && window.event.target === ae; // the field's own change (Tab, Enter, a tap elsewhere): focus goes where the person sent it
    const keep = !own && ae && box.contains(ae) && ae.tagName === 'INPUT' && /^(number|text)$/.test(ae.type) && keepSel(ae) ? { sel: keepSel(ae), value: ae.value, dirty: ae.value !== ae.defaultValue } : null;
    if (keep && keep.dirty) ae.value = ae.defaultValue; // so taking the old field out does not fire its change with the half-typed number
    bar = null; remEl = null; box.textContent = '';
    renderBody();
    if (keep) restoreEdit(keep);
  }
  function restoreEdit(keep) {
    const el = box.querySelector(keep.sel); if (!el || el.tagName !== 'INPUT') return;
    const shown = el.value; el.focus({ preventScroll: true });
    if (!keep.dirty || el.value === keep.value) { el.select(); return; } // just entered (nothing typed yet): as if tabbed into, so typing replaces the number
    el.value = keep.value;
    let sent = false; el.addEventListener('change', () => { sent = true; }, { once: true });
    el.addEventListener('blur', () => { if (!sent && el.value !== shown) el.dispatchEvent(new Event('change', { bubbles: true })); }, { once: true });
  }
  function renderBody() {
    if (st.error && st.errKey !== undefined && !st.running && st.errKey !== inputKey()) st.error = ''; // a message about the old setup goes away when the setup changed (a new run clears it too)
    if (!list().length) {
      box.append(h('div', { class: 'shead' }, h('h2', {}, 'Analysis')), h('div', { class: 'hint' }, 'Pick what to work out. It runs on this device.'),
        h('div', { class: 'chips', id: 'an-builtin' }, ...BUILT_IN.map((b) => h('button', { class: 'chip', 'data-an': b.kind, title: b.what, onclick: () => env.openAnalysis && env.openAnalysis(b.kind) }, b.name))));
      return;
    }
    const parts = { inner: [] }, main = analysisSection(parts);
    const more = h('details', { class: 'xlog an-more', id: 'an-more' }, h('summary', { title: 'Loads, materials and limits' }, 'Settings'), ...parts.inner, conditionsSection(), dur.dutySection(), dur.jointsSection(), materialsSection());
    if (st.moreOpen) more.open = true;
    more.addEventListener('toggle', () => { st.moreOpen = more.open; try { localStorage.setItem(moreKey, more.open ? '1' : '0'); } catch (_) {} });
    regBox = h('div', { id: 'risk-register-wrap' }); box.append(main, regBox, more); paintRegister(); refreshRegister();
    const cd = current(); if (cd && needsRemote(cd) && client && runnerUrl() && st.jobs === null && !st.jobsError && !st.jobsBusy) setTimeout(refreshJobs, 0);
  }

  return {
    render, openSettings() { st.moreOpen = true; const m = box && box.querySelector('#an-more'); if (m) m.open = true; }, refreshTabs() { /* always reachable: with nothing installed the pane offers the built-in analyses */ },
    /** Select an analysis by package and item id (the Analyze pane's dropdown). */
    select(ext, id) { st.sel = `${ext}/${id}`; st.held = ''; st.result = null; st.rows = []; st.jobs = null; st.jobsError = ''; st.error = ''; refreshOverlays(); },
    invalidate,
    state: st, run, cancel, requestConsent, refreshJobs,
  };
}
