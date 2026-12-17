import { rippleTheme, originOf } from './theme-ripple.js';
import Module from 'manifold-3d';
import wasmBin from '../node_modules/manifold-3d/manifold.wasm';
import { makeScope, checkSyntax } from './expr.js';
import { selectionActions, renderSelBar, openCtxMenu } from './selbar.js';
import { TYPES, fieldsFor, defaultFeature, emptyProject, wizardProject, WIZARD_DEFAULTS, applyOps, clone, featureLocked, bodyLocked, migrate, usesOcct, typeDef, extTypes } from './model.js';
import { paramLabel } from './labels.js';
import { build } from './kernel.js';
import { createView } from './view.js';
import { icon } from './icons.js';
import { mountChrome, buildToggles, setTip, setIcon, closePops, togglePop } from './chrome.js';
import { createLayersPanel } from './layers-panel.js';
import { checkMove } from './layers-tree.js';
import { describeChange } from './describe.js';
import { tipText, keymap } from './shortcuts.js';
import { VIEWS } from './viewnav.js';
import { confirmDialog } from './confirm.js';
import { toSTL, toOBJ, toSTEP, importFile, importAssembly, loadOcct, zipOne } from './io.js';
import { buildIdfProject, mountBoardImport } from './ecad/idf.js';
import { previewCache, ensurePreview, storable } from './assembly.js';
import { guessOrient, guessTags } from './assembly-design.js';
import { mountAskFocus, focusForAI, focusFromHit, focusFromSelection, selectionKey } from './ask-focus.js';
import { isUndoText, plainLabel as focusPlainLabel, plainPartName } from './local-focus.js';
import { runFocusPrompt } from './focus-run.js';
import { openingPickBoxes } from './focus-open.js';
import { describeHit, distanceRows } from './measure-hover.js';
import { mountViewport } from './viewport.js';
import { loadUnits, getUnits, setUnits, fmtLen, fmtLens, parseLen, toUnit, fromUnit } from './units.js';
import { mountStatusBar } from './statusbar.js';
import { mountViewKit } from './viewkit.js';
import { nativePlatform, saveNative, statusBarFor, readyNative } from './native.js';
import { runChecks } from './checks.js';
import { addDefaults, pickList, pointTable } from './modelling-ui.js'; // F8 modelling tools
import { isHoleType, HOLE_FAMILY, HOLE_LABEL } from './hole-types.js'; // HOLES
import { mountTools } from './tools.js'; // the three creation tools: Feature, Draw, Modify
import { organicAdd, organicInspector, organicStyle } from './organic-ui.js'; // ORGANIC
import { createOcctClient } from './occt/client.js';
import { createToolRegistry } from './tools/registry.js';
import { pcbEnclosureProject } from '../templates/pcb-enclosure/index.js';
import { piZeroProject } from '../templates/pi-zero-2w/index.js';
import { mountModels } from './models-ui.js';
import { mountOffline } from './offline.js';
import { NEEDS_FILE, isFetchFailure, kernelNote } from './offline-msg.js';
import { localPlan } from './local-prompt.js';
import { settle, stepText, compactState, reportParts, levelLabel } from './compact.js';
import { withoutTallest, assumedTallText, chipLabel, nice } from './compact-lever.js';
import { starterProject, ensureStarterPreview, STARTER } from './starter.js';
import { renderPcbSection, renderCheckPane, KSTATE } from './pcb-ui.js';
import { partActions, attachPartGizmo } from './parts-panel.js';
import { previewState } from './part-ops.js';
import { mountLoopPane } from './loop-pane.js';
import { createLibrary } from './loop-library.js';
import { assist, resolveField, PROVIDERS, needsKey, noModel, hostedSample, testModel, explainModelError } from './ai.js';
import { ExtRegistry, idbStore, memoryStore, enabledIn, projectEntry } from './ext/registry.js';
import { ExtHost, ExtError, browserWorkerFactory } from './ext/host.js';
import { ExtApi } from './ext/api.js';
import { createResolver, hasExtFeatures } from './ext/resolve.js';
import { createPaneHost } from './ext/panes.js';
import { mountExtensions } from './ext/ui.js';
import { createAnalysisRunner } from './analysis/runner.js';
import { createRunnerClient } from './analysis/runner-client.js';
import { mountAnalyze } from './analysis/ui.js';
import { syncVents } from './vents.js';
import { createBuildGate } from './build-gate.js';
import { mountReplyCard } from './reply-card.js';
import { mountUx } from './ux.js';
import { mountPageTabs, mountAlign, pageOf } from './page-tabs.js';
import { mountExports, renderViews, sampledForBuild } from './export-ui.js';
import { afterRunStrip, afterEditStrip } from './next-steps.js';
import { mountUx2 } from './ux2.js';
import { mountPanelStyle } from './panel-style.js';
import { mountVignette } from './vignette.js';
import { mountLoopsPage } from './loops-page.js';
import { mountPopout } from './popout.js';
import { createActivity } from './loop-activity.js';
import { mountNoKeyLine } from './nokey.js';
import { mountHintRow } from './hint-row.js';
import { createResultCache, idbStore as idbResultStore, memoryStore as memResultStore } from './analysis/cache.js';

const $ = (s, r = document) => r.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const store = {
  get(k) { try { return localStorage.getItem('af.' + k) ?? localStorage.getItem('sw.' + k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem('af.' + k, v); } catch (_) {} },
};

// ── tiny menu blips
let statusBar = null, actx = null, soundOn = store.get('sound') !== '0';
loadUnits();
const setSound = (on) => { soundOn = !!on; store.set('sound', soundOn ? '1' : '0'); const c = $('#s-sound'); if (c) c.checked = soundOn; };
// lengths: stored in mm; a field in a non-mm unit shows and takes the unit chosen in the status bar. An explicit suffix ('1.5in') always wins.
const isLenField = (fd) => /\bmm\b/.test((fd && fd.tip) || '');
const fieldShow = (fd, v) => (isLenField(fd) && getUnits().len !== 'mm' && isPlain(v) ? String(+toUnit(+v).toFixed(5)) : v ?? '');
const SUFFIX = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:mm|cm|m|in|ft|"|')\s*$/i;
function lenText(text, isLen) { if (SUFFIX.test(text)) return String(+parseLen(text).toFixed(6)); if (isLen && getUnits().len !== 'mm' && isPlain(text)) return String(+fromUnit(+text).toFixed(6)); return text; }
function blip(f = 660, d = 0.04) {
  if (!soundOn) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'square'; o.frequency.value = f; g.gain.value = 0.025;
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + d);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + d);
  } catch (_) {}
}

const S = {
  project: null, sel: null, selBody: null, solo: null, result: null, undo: [], redo: [], pick: null, measure: [], mode: 'orbit',
  clip: null, pane: 'layers', undoL: [], redoL: [], gizmo: 'translate', snap: true, theme: store.get('theme') || 'dark',
  card: null, cardTok: 0, kstate: 'idle', asmView: {}, asmSel: null, asmPrev: {}, asmFilter: '',
  cfg: { provider: 'rules', base: '', model: '', key: '' }, chat: [], busy: false,
};
const buildGate = createBuildGate();
let replyCard, ux, ux2, noKeyLine;
let offlineUi, viewportFx, askFocus, wasm, view, loopPane, layersPanel, chrome, tools = null, chromeEnv = {}, rebuildT = 0, previewT = 0;
let registry, extHost, resolver, panes, extUi, analysisRunner, analyzeUi; // extension host (src/ext): packages, Workers, resolver, pane bridge, UI
const typeOf = (f) => typeDef(f.type) || { label: String(f.type).split('/').pop(), icon: '◇', desc: 'Needs an extension that is not installed. The feature is kept exactly as it is.', missing: true };

// ───────────────────────── project lifecycle ─────────────────────────
const snapshot = () => JSON.stringify(S.project);
function commit(np) {
  try { syncVents(np, S.result); } catch (e) { console.warn('vents', e); } // the list the heat analysis reads follows the vent features (src/vents.js)
  if (np.features && np.features.some((f) => f.type === 'enclosure')) { prewarmHeat(); prewarmParts(); }
  S.undo.push(snapshot()); S.undoL.push(describeChange(S.project, np)); if (S.undo.length > 100) { S.undo.shift(); S.undoL.shift(); }
  S.redo = []; S.redoL = []; S.project = np; scheduleRebuild(); renderTop();
}
// The per-flag history (project.risk) records analysis runs that really happened, so a design Undo/Redo keeps it: the restored project takes the
// CURRENT log unless the snapshot has a longer one (Undo of "clear risk history"). Limit: Redo of a clear does not clear again.
function carryRisk(restored) { const cur = S.project.risk, was = restored.risk; if (cur && !(was && was.next > cur.next)) restored.risk = cur; return restored; }
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); S.redoL.push(S.undoL.pop()); S.project = carryRisk(JSON.parse(S.undo.pop())); scheduleRebuild(); renderTop(); blip(440); }
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); S.undoL.push(S.redoL.pop()); S.project = carryRisk(JSON.parse(S.redo.pop())); scheduleRebuild(); renderTop(); blip(520); }
function scheduleRebuild() { buildGate.start(); clearTimeout(rebuildT); rebuildT = setTimeout(() => rebuild().catch((e) => { console.error(e); buildGate.done(); }), 30); }
const meta = () => {
  const B = S.project.bodies || {};
  return { hidden: new Set(Object.keys(B).filter((k) => B[k].hidden)), solo: S.solo, selBody: S.selBody, printVolume: S.project.settings.printVolume };
};

function runBuild(p) {
  try { return build(p, wasm); }
  catch (e) { console.error(e); return { bodies: [], refs: [], status: {}, params: {}, dispose() {}, fatal: String(e.message || e) }; }
}
// The OCCT kernel (B-rep) lives in a Web Worker and is only loaded when a document uses it.
let occt = null, buildTok = 0;
// The tool registry the in-app agent applies its ops through (the command line uses the same one). The kernel client is a thin wrapper so the Worker loads only when a build is asked for.
let toolReg = null;
const agentTools = () => toolReg || (toolReg = createToolRegistry({ client: { build: (P, o) => getOcct().build(P, o) }, getProject: () => S.project }));
function getOcct() {
  if (!occt) occt = createOcctClient({ workerUrl: 'occt-worker.js', onState: (st, detail) => { S.kstate = st; S.kdetail = detail; renderKState(); } });
  return occt;
}
function renderKState() {
  const el = $('#kstate'); if (!el) return;
  const on = usesOcct(S.project);
  el.textContent = on ? (S.kstate === 'error' && S.kdetail ? 'kernel error: ' + S.kdetail : KSTATE[S.kstate] || '') : '';
  el.title = on ? 'The OCCT B-rep kernel runs in a background worker. The 22 MB Open CASCADE wasm loads once, on first use.' : '';
  document.body.classList.toggle('kbusy', on && (S.kstate === 'loading' || S.kstate === 'building'));
  $('#kernel').value = on ? 'occt' : 'manifold';
  const chip = $('#kchip'); if (chip) {
    $('#kname').textContent = on ? 'B-rep' : 'Mesh'; chip.classList.toggle('brep', on);
    setTip(chip, on ? 'Kernel: B-rep (exact)' : 'Kernel: Mesh (fast)');
    document.querySelectorAll('#kerneldlg .kcard').forEach((c) => c.setAttribute('aria-pressed', String((c.dataset.k === 'occt') === on)));
    const note = $('#kernel-note'); if (note) note.textContent = on ? 'B-rep keeps exact curves and writes true STEP. The 22 MB engine loads once.' : 'Mesh is fast and the default. B-rep gives exact surfaces, fillets and true STEP.';
  }
}
function applyResult(res) {
  predicted = null; // the build has landed: gizmos read the real geometry again
  view.clearBodyPreview(); // the shifted look of a just-moved body gives way to the real geometry
  if (S.result) S.result.dispose();
  S.result = res; if (analyzeUi) analyzeUi.invalidate();
  syncAssemblies(false); if (askFocus) askFocus.validate();
  const first = !S.fitted && (S.result.bodies.length || view.asmBox());
  view.setResult(S.result, meta());
  if (first) { view.fit(); S.fitted = true; }
  renderPanes(); renderInspector(); renderStats(); updateGizmo(); renderKState(); refreshBar();
  const wsig = (res.extWarnings || []).map((w) => w.message).join('|');
  if (wsig && wsig !== S.warnSig) say('⚠ ' + res.extWarnings.map((w) => w.message).join(' '));
  S.warnSig = wsig;
  while (rebuildWaiters.length) rebuildWaiters.shift()();
  buildGate.done();
  const j = JSON.stringify(S.project); // the assembly preview meshes are never in here (assembly.js cache)
  store.set('project', j.length < 4e6 ? j : storable(S.project)); // too big: drop assembly STEP bytes first (tags kept), then assets
  runCard(false);
}
// Resolves when the build started by the last commit has landed (the OCCT kernel builds in a Worker), so an analysis never reads a stale build.
const rebuildWaiters = [];
const rebuildDone = () => new Promise((res) => { rebuildWaiters.push(res); scheduleRebuild(); });
async function rebuild() {
  const tok = ++buildTok;
  // Package feature types are expanded into built-in features first; the kernel builds a derived project and the saved one is untouched.
  let prep = { project: S.project, derived: false, warnings: [], children: {}, errors: {} };
  if (resolver && hasExtFeatures(S.project)) { prep = await resolver.prepare(S.project); if (tok !== buildTok) return; }
  S.prep = prep;
  const fin = (res) => applyResult(prep.derived ? resolver.mergeStatus(res, prep, S.project) : res);
  if (!usesOcct(S.project)) { fin(runBuild(prep.project)); return; }
  renderKState();
  let res;
  try { res = await getOcct().build(prep.project); }
  catch (e) { console.error(e); res = { bodies: [], refs: [], status: {}, params: {}, dispose() {}, fatal: 'OCCT kernel: ' + String(e.message || e) }; }
  if (tok !== buildTok) { res.dispose && res.dispose(); return; } // a newer edit superseded this build
  fin(res);
}
// Imported assemblies: the preview meshes come from the in-memory cache, rebuilt from the STEP bytes when a saved project opens.
// S.asmPrev[id] = 'loading' | 'ready' | 'missing' (no STEP bytes: re-import to preview) | 'error: …'. S.asmView[id] = { hidden, onlyUntagged }.
function assemblies() { return Object.entries(S.project.assets || {}).filter(([, a]) => a && a.kind === 'assembly'); }
function syncAssemblies(redraw = true) {
  const list = [];
  for (const [id, a] of assemblies()) {
    ensureStarterPreview(id, a);
    const pv = previewCache.get(id, a);
    if (pv) { S.asmPrev[id] = 'ready'; const v = S.asmView[id] || {}; list.push({ id, preview: pv, orient: a.orient, ...previewState(a), hidden: !!v.hidden, onlyUntagged: !!v.onlyUntagged, sel: S.asmSel && S.asmSel.id === id ? S.asmSel.i : null }); continue; }
    if (S.asmPrev[id] === 'loading') continue;
    S.asmPrev[id] = a.stepB64 ? 'loading' : 'missing';
    if (a.stepB64) ensurePreview(id, a, () => loadOcct('')).then((r) => {
      S.asmPrev[id] = r.state === 'error' ? 'error: ' + r.error : r.state;
      if (r.state === 'ready') { syncAssemblies(); if (!S.fitted) { view.fit(); S.fitted = true; } }
      renderPanes();
    });
  }
  view.setAssemblies(list);
  if (redraw && S.result) view.setResult(S.result, meta());
  if (S.asmSel || selBarShowsPart) refreshBar(); // a part chosen in Layers offers "Improve this…" in the selection bar
  selBarShowsPart = !!S.asmSel;
}
let selBarShowsPart = false;
// Checks: exact B-rep scorecard on the OCCT path (runs in the worker), mesh estimates on Manifold.
async function runCard(force) {
  const R = S.result; if (!R) return;
  if (!usesOcct(S.project) && !force) { S.card = null; if (S.pane === 'check') renderCheck(); return; }
  const tok = ++S.cardTok;
  S.card = { busy: true }; if (S.pane === 'check') renderCheck();
  try {
    let res = R.kernel === 'occt' ? await R.check({}) : runChecks(S.prep?.project || S.project, R);
    if (resolver) res = resolver.mergeChecks(res, await resolver.checkRows(S.project, { build: R, runAnalyses: !!force, budget: { left: 60 } })); // rows from extensions; analyses only run when the user asks (60 s)
    if (R.kernel === 'occt') { const sr = sampledForBuild(S.project, R); if (sr.length) res = { ...res, checks: [...res.checks, ...sr] }; } // advisory rows sampled on the real part meshes (src/sampled-checks.js); the exact rows still decide the verdict
    if (tok !== S.cardTok) return;
    S.card = { res };
  } catch (e) { if (tok !== S.cardTok) return; S.card = { error: String(e.message || e) }; }
  renderCheck();
}
function renderCheck() { renderCheckPane($('#p-check'), { h, S, runCheck: runCard }); }
function preview(p) {
  if (usesOcct(p) || hasExtFeatures(p)) return; // no live drag preview on the B-rep kernel or with extension features: the build runs in a worker and lands on release
  clearTimeout(previewT);
  previewT = setTimeout(() => { const r = runBuild(p); view.setResult(r, meta()); if (S._prev) S._prev.dispose(); S._prev = r; }, 16);
}

// ───────────────────────── helpers ─────────────────────────
const r3 = (v) => +(+v).toFixed(3);
const isPlain = (e) => /^\s*-?\d+(\.\d+)?\s*$/.test(String(e));
function isExpr(text) {
  if (String(text).trim() === '') return true;
  try { checkSyntax(text); makeScope(S.project.params).ev(text); return true; } catch (_) { return false; }
}
function writeDelta(orig, origVal, newVal) {
  const d = r3(newVal - origVal);
  if (Math.abs(d) < 1e-4) return orig;
  if (isPlain(orig) || String(orig).trim() === '') return String(r3(newVal));
  const m = String(orig).match(/^(.*\S)\s*([+-])\s*(\d+(?:\.\d+)?)$/);
  if (m && !/[+\-*/%^(,]$/.test(m[1].trim())) {
    const n = r3((m[2] === '-' ? -1 : 1) * +m[3] + d);
    return Math.abs(n) < 1e-4 ? m[1] : `${m[1]} ${n >= 0 ? '+' : '-'} ${Math.abs(n)}`;
  }
  return `${orig} ${d >= 0 ? '+' : '-'} ${Math.abs(d)}`;
}
const selFeature = () => S.project.features.find((x) => x.id === S.sel);
function setBodyMeta(name, patch) {
  const np = clone(S.project); np.bodies = np.bodies || {};
  np.bodies[name] = { ...(np.bodies[name] || {}), ...patch };
  commit(np);
}

// ───────────────────────── panels ─────────────────────────
function renderTop() {
  $('#pname').value = S.project.name;
  $('#undo').disabled = !S.undo.length; $('#redo').disabled = !S.redo.length;
  setTip($('#undo'), S.undo.length ? `Undo ${S.undoL[S.undoL.length - 1] || 'change'}` : 'Nothing to undo', 'undo');
  setTip($('#redo'), S.redo.length ? `Redo ${S.redoL[S.redoL.length - 1] || 'change'}` : 'Nothing to redo', 'redo');
  // the prompt says what to ask for at this point of the work
  const asm = Object.values(S.project.assets || {}).find((a) => a && a.kind === 'assembly'), enc = S.project.features.some((f) => f.type === 'enclosure');
  const ask = $('#ask');
  if (ask) {
    ask.dataset.base = asm && !enc ? 'Design around this board…' : asm && enc ? 'Tap a part, or refine…' : 'Tap a part, then say what…';
    if (askFocus) askFocus.render(); else ask.placeholder = ask.dataset.base;
  }
  if (ux) ux.refresh();
}

let pageTabs = null, loopsPage = null, popout = null;
function renderPanes() {
  document.querySelectorAll('[data-pane]').forEach((b) => b.classList.toggle('on', b.dataset.pane === S.pane));
  document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.id !== 'p-' + S.pane && !(popout && ((p.id === 'p-analyze' && popout.isOut('analysis')) || (p.id === 'p-loop' && popout.isOut('loops')))); }); // a popped-out tab keeps its pane shown, in its window
  layersPanel.render(); renderParams(); renderCheck();
  if (loopPane) loopPane.refresh();
  if (extUi) { extUi.refreshTabs(); if (S.pane === 'ext') extUi.renderExtPane($('#p-ext')); refreshAddMenu(); }
  if (analyzeUi) { analyzeUi.refreshTabs(); if (S.pane === 'analyze' || (popout && popout.isOut('analysis'))) { const ap = $('#p-analyze'); if (popout && popout.isOut('analysis')) ap.hidden = false; analyzeUi.render(ap); } } // a popped-out Analysis window shows the pane wherever the left panel is
  if (pageTabs) pageTabs.sync();
}
// the creation menus rebuild when opened; an open one follows the packages switched on in this project
function refreshAddMenu() { if (tools) tools.refresh(); }
// Only the user changes which extensions are on: a typed op with actor 'user', one undoable step
// Built-in analyses: the four packages that ship with Forge (own code, same origin, listed in build.mjs) install and switch on with one
// press, with no consent dialog (that is for packages from elsewhere). They run in their own Worker like any package. Switched on with
// no scorecard checks, so they never change a pass or fail until the user adds them. The Alloy Runner is not built in: it sends geometry out.
const BUILTIN = { thermal: ['thermal-estimate', 'xyz.mdhv.thermal-estimate', 'thermal-estimate', 'Heat'], thermal3d: ['thermal-3d', 'xyz.mdhv.thermal-3d', 'thermal-3d', 'Heat 3D'], airflow: ['airflow', 'xyz.mdhv.airflow', 'airflow', 'Airflow'], structural: ['structural', 'xyz.mdhv.structural', 'structural', 'Strength'], fatigue: ['fatigue', 'xyz.mdhv.fatigue', 'fatigue', 'Fatigue'] };
// Once an enclosure exists the heat package is fetched (same origin) and installed in the background, so its first tap does not wait for the download. It is not switched on and nothing in the project changes.
let heatTries = 0;
async function prewarmHeat() {
  const ext = 'xyz.mdhv.thermal-estimate'; if (heatTries >= 2 || !registry || !extHost) return; heatTries++;
  try {
    if (!registry.get(ext)) { const r = await fetch('ext-samples/thermal-estimate.alloyext', { credentials: 'same-origin', referrerPolicy: 'no-referrer' }); if (!r.ok) return; await registry.install(new Uint8Array(await r.arrayBuffer())); }
    heatTries = 9; // installed (not switched on: that is the person's tap); the worker starts on the first run
  } catch (_) { /* offline or not served: the tap fetches it as before */ }
}
// E7: the component library (USB-C, micro-USB, JST-PH, barrel jack, tactile switches, LEDs, coin cells, LiPo pouches) ships with Forge
// like the built-in analyses: own file, same origin, installed in the background (once an enclosure exists) with no consent dialog. It is data only (typical
// datasheet values); nothing in the project changes until the person tags a part ("tag J1 as USB-C"). Offline or not served: the
// rules say the library is not installed, and Settings > Extensions can install it.
let partsTries = 0;
async function prewarmParts() {
  const ext = 'xyz.mdhv.component-library'; if (partsTries >= 2 || !registry) return; partsTries++;
  try { if (!registry.get(ext)) { const r = await fetch('ext-samples/component-library.alloyext', { credentials: 'same-origin', referrerPolicy: 'no-referrer' }); if (r.ok) await registry.install(new Uint8Array(await r.arrayBuffer())); } if (registry.get(ext)) partsTries = 9; } catch (_) { /* offline: see above */ }
}
// No enclosure yet (the board alone, or an empty project): an analysis has nothing to look at. Say so with a one-tap way forward, never silence.
const noEnclosure = () => !S.project.features.some((f) => f.type === 'enclosure') && (!S.project.features.length || !(S.result && S.result.bodies && S.result.bodies.length));
function needEnclosure() {
  if (!noEnclosure()) return false;
  const hasBoard = Object.values(S.project.assets || {}).some((a) => a && a.kind === 'assembly');
  if (pageOf(S.pane) !== 'design') { S.pane = S.lastDesign || 'layers'; renderPanes(); } // the answer shows on the Model page: the prompt is hidden behind Analysis
  if (matchMedia('(max-width:899px)').matches) showSheet('none'); // on a phone the sheet would hide the answer
  say('Design an enclosure first', h('div', { class: 'chips' }, h('button', { class: 'chip on', type: 'button', 'data-act': 'design-one', title: 'Fitted enclosure around the board', onclick: () => nextAct.send(hasBoard ? STARTER.prompts[0] : 'Design an enclosure') }, 'Design one')));
  return true;
}
// "More analyses": switches to the Analysis tab (Heat, Heat 3D, Airflow, Strength; one tap installs and switches it on)
function openPicker() {
  showSheet('analyze'); renderPanes(); const ap = $('#p-analyze'); if (ap) ap.scrollTop = 0; // just the Analysis tab: its chips are the picker
}
/** Install (from our own files) and switch on a built-in analysis without selecting it. Returns true when it was not there before. */
async function ensureBuiltin(kind) {
  const [file, ext, , label] = BUILTIN[kind] || BUILTIN.thermal; let fresh = false;
  if (!registry.get(ext)) {
    fresh = true; say(`Switching on ${label}…`);
    const r = await fetch(`ext-samples/${file}.alloyext`, { credentials: 'same-origin', referrerPolicy: 'no-referrer' }); // our own files: a host that gates them behind a login cookie (a preview deployment) needs it
    if (!r.ok) throw new Error(`the server answered ${r.status}`);
    extHost.stop(ext); panes.drop(ext); resolver.clear();
    await registry.install(new Uint8Array(await r.arrayBuffer()));
  }
  const m = registry.get(ext).manifest;
  if (!enabledIn(S.project, ext)) { const n0 = S.undo.length; setExtension({ op: 'set_extension', id: ext, name: m.name, version: m.version, enabled: true, checks: [] }); dropUndo(n0); /* switching an analysis on is not a design change: Undo keeps meaning the last edit */ fresh = true; }
  return fresh;
}
const dropUndo = (n0) => { if (S.undo.length > n0) { S.undo.length = n0; S.undoL.length = n0; renderTop(); } };
async function openAnalysis(kind, { run = false } = {}) {
  if (run && needEnclosure()) return;
  const [, ext, item] = BUILTIN[kind] || BUILTIN.thermal;
  let switching = false; // only the transient "Switching on…" note is cleared afterwards: a reply (with its Undo and next steps) that started this analysis must stay
  try {
    switching = !registry.get(ext);
    await ensureBuiltin(kind);
    extUi.refreshTabs(); analyzeUi.select(ext, item); showSheet('analyze'); /* opening an analysis, from a chip or anywhere, switches to the ANALYSIS tab */ renderPanes(); const ap = $('#p-analyze'); if (ap) ap.scrollTop = 0; blip(900); if (switching) say('');
    if (run && S.result && S.result.bodies.length) analyzeUi.run();
    else if (run && kernelNote(S)) say('✕ ' + kernelNote(S));
  } catch (e) { say('✕ ' + (isFetchFailure(e) ? NEEDS_FILE : String(e.message || e))); }
}
// Refine: the loop iterates against the checks. The thermal limits (hottest part, touch temperature) join them, so "cooler" is something it can measure.
async function refineInLoop() {
  await openAnalysis('thermal');
  const ext = 'xyz.mdhv.thermal-estimate', m = registry.get(ext);
  if (m && enabledIn(S.project, ext)) { const ids = ((m.manifest.contributes || {}).checks || []).map((c) => c.id); const cur = (S.project.extensions || []).find((e) => e.id === ext); if (ids.some((i) => !((cur && cur.checks) || []).includes(i))) setExtension({ op: 'set_extension', id: ext, name: m.manifest.name, version: m.manifest.version, enabled: true, checks: ids }); }
  showSheet('loop'); S.pane = 'loop'; renderPanes();
  loopPane.setGoal('Make it more compact and give it a cleaner look. Keep every check passing, including the hottest part under its limit; add vents if it runs hot.'); blip(740);
}
// the actions behind the "next steps" chips after an analysis or an edit (src/next-steps.js); each is a typed op or an existing prompt
const nextAct = {
  addVents: (n) => { const asm = Object.keys(S.project.assets || {}).find((k) => S.project.assets[k] && S.project.assets[k].kind === 'assembly'); if (!asm) return say('No board assembly to add vents to. Point at a part and say "add vents here".'); try { const r = applyOps(S.project, [{ op: 'design_enclosure', asset: asm, vents: n }], { actor: 'user' }); S.fitted = false; commit(r.project); blip(980); say(`Vents: ${n} slots per row. Run Heat again.`, h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), h('button', { class: 'lnk', onclick: () => { undo(); say('Undone.'); } }, 'Undo'))); } catch (e) { say('✕ ' + String(e.message || e)); } },
  refine: () => refineInLoop(), send: (t) => { $('#ask').value = t; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); sendPrompt(); },
  point: () => startPick(), analyze: (k) => openAnalysis(k, { run: true }), more: () => openPicker(),
};
function nextStrip() {
  const b = (k, t, tip) => h('button', { class: 'chip', type: 'button', 'data-an': k, title: tip, onclick: () => openAnalysis(k, { run: true }) }, t);
  return h('div', { class: 'nextstrip' }, h('span', { class: 'tag' }, 'next'), b('thermal', 'heat', 'Quick heat estimate'), b('airflow', 'airflow', 'Airflow through the vents'),
    b('thermal3d', 'heat 3D', 'Wall and part temperatures; slower than Heat'), b('structural', 'strength', 'Screening drop check'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'refine', title: 'Iterate against the checks', onclick: refineInLoop }, 'Refine loop'));
}
function setExtension(op) { const r = applyOps(S.project, [op], { actor: 'user' }); commit(r.project); }

// ── Layers panel: the actions behind its rows. Visibility and lock are user flags; reordering is the typed move_feature op.
function setFeatureFlag(f, flag, multi) {
  const np = clone(S.project);
  const ids = multi && multi.size > 1 ? [...multi].filter((k) => k[0] === 'f').map((k) => k.slice(2)) : [f.id];
  const targets = ids.map((id) => np.features.find((x) => x.id === id)).filter(Boolean);
  const want = !f[flag];
  let skipped = 0;
  for (const g of targets) { if (flag === 'suppressed' && featureLocked(S.project, g)) { skipped++; continue; } g[flag] = want; }
  if (skipped === targets.length) return say('Unlock it first.');
  commit(np); blip(flag === 'locked' ? (want ? 300 : 500) : 360);
  if (skipped) say(`${skipped} locked step${skipped > 1 ? 's' : ''} left as they were.`);
}
function setBodyFlag(name, flag, multi) {
  const np = clone(S.project); np.bodies = np.bodies || {};
  const names = multi && multi.size > 1 ? [...multi].filter((k) => k[0] === 'b').map((k) => k.slice(2)) : [name];
  const want = !(np.bodies[name] || {})[flag];
  for (const n of names) np.bodies[n] = { ...(np.bodies[n] || {}), [flag]: want };
  commit(np); blip(flag === 'locked' ? (want ? 300 : 500) : 360);
}
async function bulk(kind) {
  const keys = [...S.multi]; if (!keys.length) return;
  const fs = keys.filter((k) => k[0] === 'f').map((k) => S.project.features.find((x) => x.id === k.slice(2))).filter(Boolean);
  const bs = keys.filter((k) => k[0] === 'b').map((k) => k.slice(2));
  if (kind === 'del') {
    const del = fs.filter((f) => !featureLocked(S.project, f));
    if (!del.length) return say('Nothing to delete: steps are locked or are bodies. Use the row menu for bodies.');
    if (!await confirmDialog({ title: `Delete ${del.length} step${del.length > 1 ? 's' : ''}`, dontAsk: 'delete', lose: del.slice(0, 8).map((f) => `"${f.name}" (${f.type})`).concat(del.length > 8 ? [`and ${del.length - 8} more`] : []), note: 'Undo brings them back.' })) return;
    try { const r = applyOps(S.project, del.map((f) => ({ op: 'remove_feature', id: f.id })), { actor: 'user' }); S.sel = null; S.multi = new Set(); commit(r.project); blip(200, 0.08); if (del.length < keys.length) say('Locked steps and bodies were kept.'); } catch (e) { say(String(e.message || e)); }
    return;
  }
  const np = clone(S.project); np.bodies = np.bodies || {};
  const flag = kind === 'hide' ? 'suppressed' : 'locked', bflag = kind === 'hide' ? 'hidden' : 'locked';
  const want = !(fs.length ? fs.every((f) => f[flag]) : bs.every((n) => (np.bodies[n] || {})[bflag]));
  for (const f of fs) { const g = np.features.find((x) => x.id === f.id); if (flag === 'suppressed' && featureLocked(S.project, f)) continue; g[flag] = want; }
  for (const n of bs) np.bodies[n] = { ...(np.bodies[n] || {}), [bflag]: want };
  commit(np); blip(360);
}
// Reorder: checked first (locks, dependencies, locked neighbours), then applied as a typed op, then trial-built so a move that makes
// a step fail is refused with the build error. One undoable step.
function moveFeature(id, index, keepFocus) {
  const chk = checkMove(S.project, id, index);
  if (!chk.ok) { if (chk.reason) { say(chk.reason); blip(150, 0.1); } return false; }
  let r;
  try { r = applyOps(S.project, [{ op: 'move_feature', id, index: chk.index }], { actor: 'user' }); } catch (e) { say(String(e.message || e)); blip(150, 0.1); return false; }
  if (!usesOcct(r.project) && !hasExtFeatures(r.project)) {
    const pre = Object.entries(S.result?.status || {}).filter(([, v]) => v.ok === false).map(([k]) => k);
    const res = build(r.project, wasm);
    const bad = Object.entries(res.status).filter(([k, v]) => v.ok === false && !pre.includes(k));
    res.dispose();
    if (bad.length) { say(`Can't move there: "${r.project.features.find((x) => x.id === bad[0][0])?.name}" would fail (${bad[0][1].error}).`); blip(150, 0.1); return false; }
  }
  commit(r.project); blip(600);
  if (keepFocus) setTimeout(() => document.querySelector(`#p-layers [data-fid="${id}"]`)?.focus(), 80);
  return true;
}
function renameFeature(id, name) { const np = clone(S.project); const f = np.features.find((x) => x.id === id); if (!f) return; f.name = name; commit(np); blip(800); }
function openRowMenu(x, y) { openCtxMenu($('#ctxmenu'), withImprove(selectionActions(selCtx())), x, y, h); S.ctxAt = performance.now(); blip(700); }

function renderParams() {
  const box = $('#p-params'); box.textContent = '';
  const vals = S.result?.params || {};
  S.project.params.forEach((p, i) => {
    const v = vals[p.name], pl = paramLabel(p.name);
    const inp = h('input', { class: 'pe', value: p.expr, 'aria-label': pl.text, title: `${pl.text} (variable ${p.name})`, spellcheck: 'false', disabled: !!p.locked,
      onchange: (e) => fieldInput(e.target, { kind: 'param', name: p.name, apply: (expr, np) => { np.params.find((q) => q.name === p.name).expr = String(expr); } }) });
    box.append(h('div', { class: 'prow' + (p.locked ? ' locked' : '') },
      h('span', { class: 'pn', title: `${pl.text} (variable ${p.name})` }, pl.text), inp,
      h('span', { class: 'pv' }, isPlain(p.expr) ? '' : Number.isFinite(v) ? '= ' + (pl.unit === 'mm' ? fmtLen(v) : +v.toFixed(3)) : '= ?'),
      ibtn('ra g' + (p.locked ? ' on lk' : ''), p.locked ? 'lock' : 'lock-open', p.locked ? 'Unlock parameter' : 'Lock parameter', null, () => { const np = clone(S.project); np.params[i].locked = !np.params[i].locked; commit(np); blip(400); }),
      ibtn('ra g', 'trash-2', 'Remove parameter', null, () => { const np = clone(S.project); np.params.splice(i, 1); commit(np); }, { disabled: !!p.locked })));
  });
  const nn = h('input', { class: 'pn-in', placeholder: 'name', spellcheck: 'false' });
  const ne = h('input', { class: 'pe', placeholder: 'value, expression or words', spellcheck: 'false' });
  const add = () => {
    if (!/^[A-Za-z_]\w*$/.test(nn.value) || !ne.value.trim() || S.project.params.some((p) => p.name === nn.value)) { blip(150, 0.1); return; }
    const name = nn.value;
    if (isExpr(ne.value)) { const np = clone(S.project); np.params.push({ name, expr: ne.value.trim() }); commit(np); blip(880); return; }
    fieldInput(ne, { kind: 'param', name, isNew: true, apply: (expr, np) => { np.params.push({ name, expr: String(expr) }); } });
  };
  ne.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  box.append(h('div', { class: 'prow add' }, nn, ne, ibtn('ra g', 'plus', 'Add parameter', null, add)));
}

// Every numeric input accepts a number, an expression — or plain words, which the model turns into an expression.
async function fieldInput(input, o) {
  const text = lenText(input.value, !!o.len);
  const vec = o.kind === 'vec3';
  if (isExpr(text)) {
    const np = clone(S.project);
    o.apply(vec ? null : text, np, text);
    if (JSON.stringify(np) === snapshot()) return; // the same value again (a field that loses focus after Enter): not another undo step
    commit(np); return;
  }
  if (noModel(S.cfg)) { say('That isn’t a number or expression. Add an AI key in Settings to type values in words.'); input.value = o.prev ?? ''; return; }
  input.classList.add('nl'); input.disabled = true;
  say('✦ Working out “' + text + '”…');
  try {
    const f = selFeature();
    const out = await resolveField(S.cfg, {
      field: o.kind === 'param' ? 'parameter ' + o.name : o.field, kind: vec ? 'vec3' : 'num', text,
      feature: o.kind === 'param' ? null : f, params: S.project.params, values: S.result?.params, bodies: (S.result?.bodies || []).map((b) => ({ name: b.name, min: b.bbox.min.map(r3), max: b.bbox.max.map(r3) })),
    });
    const np = clone(S.project);
    for (const p of out.new_params) {
      if (!/^[A-Za-z_]\w*$/.test(p.name || '') || np.params.some((q) => q.name === p.name)) continue;
      checkSyntax(String(p.expr)); np.params.push({ name: p.name, expr: String(p.expr) });
    }
    const exprs = vec ? out.exprs.map(String) : [String(out.expr)];
    const sc = makeScope(np.params);
    exprs.forEach((e) => sc.ev(e));
    if (vec) o.applyVec(exprs, np); else o.apply(exprs[0], np);
    commit(np); blip(980);
    say(`✦ ${o.kind === 'param' ? o.name : o.field} ← ${exprs.join(', ')}` + (out.new_params.length ? `  (+ ${out.new_params.map((p) => p.name).join(', ')})` : '') + (out.note ? ' · ' + out.note : ''));
  } catch (e) { say('✕ ' + (e.message || e)); input.value = o.prev ?? ''; blip(150, 0.15); }
  input.classList.remove('nl'); input.disabled = false;
}

// A small icon button with a tooltip (title + aria-label) that names the action and, when it has one, its shortcut.
function ibtn(cls, ic, tip, keyId, onclick, extra = {}) {
  const b = h('button', { class: cls, type: 'button', onclick, ...extra }); b.append(icon(ic, 16)); setTip(b, tip, keyId); return b;
}
function tipToggle(text) {
  const tip = h('div', { class: 'tip', hidden: true }, text);
  const btn = h('button', { class: 'i', type: 'button', title: text, onclick: (e) => { e.preventDefault(); e.stopPropagation(); tip.hidden = !tip.hidden; } }, 'i');
  return [btn, tip];
}

function renderInspector() {
  const box = $('#insp'); box.textContent = '';
  const f = selFeature();
  $('#inspsec').classList.toggle('slim', !f && !S.selBody);
  if (!f && S.selBody) return renderBodyInspector(box);
  if (!f) { box.append(h('div', { class: 'empty' }, 'Select a feature or body')); return; }
  const scope = makeScope(S.project.params);
  const T = typeOf(f);
  const lk = featureLocked(S.project, f);
  const set = (k, v) => { const np = clone(S.project); np.features.find((x) => x.id === f.id)[k] = v; commit(np); };
  const resolved = (e) => { try { return isPlain(e) || e === '' ? '' : '= ' + +scope.ev(e).toFixed(3); } catch (_) { return '= ?'; } };
  const [ib, it] = tipToggle(T.desc);
  box.append(h('div', { class: 'ihead' }, h('b', {}, T.label), ib,
    h('span', { class: 'acts' },
      ibtn(f.locked ? 'on' : '', f.locked ? 'lock' : 'lock-open', f.locked ? 'Unlock' : 'Lock', 'lock', () => set('locked', !f.locked)),
      ibtn('', 'chevron-up', 'Move up in history', 'reorder', () => move(-1), { disabled: lk }),
      ibtn('', 'chevron-down', 'Move down in history', 'reorder', () => move(1), { disabled: lk }),
      ibtn('', 'copy', 'Duplicate', 'dup', dup),
      ibtn('', 'trash-2', 'Delete', 'del', del, { disabled: lk }))), it);
  if (lk) box.append(h('div', { class: 'lockline' }, f.locked ? 'Locked. The AI and the gizmo can’t change it.' : `Body ${f.body} is locked.`));
  if (isHoleType(f.type)) { // hole, rect hole, slot: switch kind in one tap; the sizes come first
    box.append(h('div', { class: 'seg holekind', role: 'group', 'aria-label': 'Kind of hole' }, HOLE_FAMILY.map((k) => h('button', { type: 'button', class: 'chip' + (f.type === k ? ' on' : ''), 'data-kind': k, 'aria-pressed': String(f.type === k), disabled: lk,
      onclick: () => { if (f.type === k) return; try { commit(applyOps(S.project, [{ op: 'retype_feature', id: f.id, type: k }], { actor: 'user' }).project); blip(800); } catch (e) { say(String(e.message || e)); } } }, HOLE_LABEL[k]))));
  }
  const flds = fieldsFor(f.type);
  if (isHoleType(f.type)) { const first = ['d', 'w', 'h', 'length', 'width', 'depth', 'rr', 'spin', 'cboreD', 'cboreDepth', 'cskD']; flds.sort((a, b) => (first.includes(a.k) ? first.indexOf(a.k) : 99) - (first.includes(b.k) ? first.indexOf(b.k) : 99)); }
  for (const fd of flds) {
    if (fd.show && !fd.show(f)) continue;
    if (fd.kind === 'json' && T.organic) continue; // ORGANIC: edited by the tables below
    const [tb, tt] = fd.tip ? tipToggle(fd.tip) : [null, null];
    const label = h('label', {}, h('span', { class: 'lb' }, fd.k), tb);
    let ctl;
    if (fd.kind === 'enum') ctl = h('select', { disabled: lk, 'data-f': fd.k, onchange: (e) => set(fd.k, e.target.value) }, fd.opts.map((o) => h('option', { value: o, selected: f[fd.k] === o }, o === '' ? '—' : o)));
    else if (fd.kind === 'vec3') {
      ctl = h('div', { class: 'vec' }, [0, 1, 2].map((i) => h('input', { value: fieldShow(fd, f[fd.k][i]), spellcheck: 'false', title: resolved(f[fd.k][i]), disabled: lk, 'data-f': fd.k + i,
        onchange: (e) => fieldInput(e.target, { kind: 'vec3', field: fd.k, len: isLenField(fd), prev: f[fd.k][i],
          apply: (_, np, text) => { np.features.find((x) => x.id === f.id)[fd.k][i] = text; },
          applyVec: (ex, np) => { np.features.find((x) => x.id === f.id)[fd.k] = ex; } }) })));
    } else if (fd.kind === 'num') {
      ctl = h('input', { value: fieldShow(fd, f[fd.k]), spellcheck: 'false', disabled: lk, 'data-f': fd.k,
        oninput: (e) => { if (!isPlain(e.target.value) || isLenField(fd) && getUnits().len !== 'mm') return; const np = clone(S.project); np.features.find((x) => x.id === f.id)[fd.k] = e.target.value.trim(); preview(np); }, // typing is live: the part rebuilds as you type, Enter / leaving the field is the one undo step
        onchange: (e) => fieldInput(e.target, { kind: 'num', field: fd.k, len: isLenField(fd), prev: f[fd.k], apply: (ex, np) => { np.features.find((x) => x.id === f.id)[fd.k] = ex; } }) });
    } else if (fd.kind === 'pts') ctl = pointTable(h, f, lk, (n) => set(fd.k, n));
    else if (pickList(fd, f, S.project, S.result)) ctl = h('select', { disabled: lk, 'data-f': fd.k, onchange: (e) => set(fd.k, e.target.value) }, pickList(fd, f, S.project, S.result).map((o) => h('option', { value: o, selected: f[fd.k] === o }, o === '' ? '—' : o)));
    else ctl = h('input', { value: f[fd.k] ?? '', spellcheck: 'false', disabled: lk && fd.k !== 'name', 'data-f': fd.k, onchange: (e) => set(fd.k, e.target.value) });
    const val = fd.kind === 'num' ? h('span', { class: 'rv' }, resolved(f[fd.k])) : null;
    box.append(h('div', { class: 'fld' + (fd.kind === 'vec3' ? ' v3' : '') }, label, ctl, val, tt));
  }
  if (T.organic) organicInspector(box, f, { h, tipToggle, locked: lk, set, ops: (ops) => { try { commit(applyOps(S.project, ops, { actor: 'user' }).project); } catch (e) { say(String(e.message || e)); renderInspector(); } } }); // ORGANIC
  box.append(h('div', { class: 'hint' }, 'Fields take numbers, expressions or plain words.'));
  const st = S.result?.status?.[f.id];
  if (st && st.ok === false) box.append(h('div', { class: 'errbox' }, st.error));
  if (st && st.warning) box.append(h('div', { class: 'errbox warn' }, st.warning));
  function move(d) { const i = S.project.features.findIndex((x) => x.id === f.id); const j = i + d; if (j < 0 || j >= S.project.features.length) return; moveFeature(f.id, j); }
  function dup() { const np = clone(S.project); const i = np.features.findIndex((x) => x.id === f.id); const g = clone(f); g.id = defaultFeature('box').id; g.name = f.name + ' copy'; g.locked = false; np.features.splice(i + 1, 0, g); S.sel = g.id; commit(np); blip(800); }
  async function del() { if (!await confirmDialog({ title: 'Delete step', dontAsk: 'delete', lose: [`"${f.name}" (${f.type}) and its settings`], note: 'Undo brings it back.' })) return; const np = clone(S.project); np.features = np.features.filter((x) => x.id !== f.id); S.sel = null; commit(np); blip(200, 0.08); }
}

function renderBodyInspector(box) {
  const name = S.selBody;
  const b = S.result?.bodies.find((x) => x.name === name) || S.result?.refs.find((x) => x.name === name);
  if (!b) { S.selBody = null; box.append(h('div', { class: 'empty' }, 'Select a feature or body')); return; }
  const m = (S.project.bodies || {})[name] || {};
  const sz = b.bbox.max.map((v, i) => v - b.bbox.min[i]);
  const ctr = b.bbox.max.map((v, i) => r3((v + b.bbox.min[i]) / 2));
  const dens = S.project.settings.density;
  const addF = (type, over) => {
    if (m.locked) return say('Body is locked.');
    const np = clone(S.project); const f = defaultFeature(type, { body: name, ...over }); np.features.push(f); S.sel = f.id; commit(np); blip(900);
  };
  box.append(h('div', { class: 'ihead' }, h('b', {}, b.ghost ? 'Reference' : 'Body'),
    h('span', { class: 'acts' },
      ibtn(m.locked ? 'on' : '', m.locked ? 'lock' : 'lock-open', m.locked ? 'Unlock' : 'Lock', 'lock', () => setBodyMeta(name, { locked: !m.locked })),
      ibtn('', m.hidden ? 'eye-off' : 'eye', m.hidden ? 'Show' : 'Hide', 'hide', () => setBodyMeta(name, { hidden: !m.hidden })))));
  const nameIn = h('input', { value: name, spellcheck: 'false', disabled: !!m.locked || b.ghost, onchange: (e) => renameBody(name, e.target.value.trim()) });
  box.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'name')), nameIn));
  if (!b.ghost) box.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'colour')), h('input', { type: 'color', value: b.color, onchange: (e) => setBodyMeta(name, { color: e.target.value }) })));
  if (!b.ghost) box.append(exportsFor().printField(name, b));
  box.append(h('div', { class: 'facts' },
    h('div', {}, h('span', {}, 'size'), fmtLens(sz, { dec: Math.max(2, getUnits().dec) })),
    h('div', {}, h('span', {}, 'centre'), fmtLens(ctr, { sep: ', ', dec: Math.max(2, getUnits().dec) })),
    b.ghost ? null : h('div', {}, h('span', {}, 'volume'), `${(b.volume / 1000).toFixed(2)} cm³ · ${(b.volume / 1000 * dens).toFixed(1)} g`),
    h('div', {}, h('span', {}, 'triangles'), String(b.tris))));
  if (!b.ghost) {
    box.append(h('div', { class: 'sub' }, 'Transform'));
    // icon buttons (the word is the tooltip and the accessible name; Show labels in Settings adds it beside the icon)
    const TF = { move: ['move', 'Move'], rotate: ['rotate-3d', 'Rotate'], scale: ['scaling', 'Scale'], shear: ['arrow-right-left', 'Shear'], twist: ['tornado', 'Twist'], taper: ['triangle', 'Taper'], bend: ['spline', 'Bend'] };
    const ib = (ic, label, fn, disabled, extra = {}, tip = label) => h('button', { class: 'ib ichip', type: 'button', disabled: !!disabled, title: tip, 'aria-label': tip, onclick: fn, ...extra }, icon(ic, 18), h('span', { class: 'lb' }, label));
    box.append(h('div', { class: 'chips ichips' }, Object.entries(TF).map(([md, [ic, tip]]) =>
      ib(ic, tip, () => addF('transform', { name: md[0].toUpperCase() + md.slice(1) + ' ' + name, mode: md, center: ctr.map(String), ...(md === 'twist' ? { amount: '45' } : md === 'taper' ? { amount: '0.7' } : md === 'bend' ? { amount: '30', axis: sz[0] >= sz[1] ? 'x' : 'y' } : {}) }), m.locked, { 'data-tf': md }, `${tip} ${name}`))));
    box.append(h('div', { class: 'sub' }, 'Add to body'));
    box.append(h('div', { class: 'chips ichips' },
      ib('circle-dot', 'Hole', () => addF('hole', { pos: [String(ctr[0]), String(ctr[1]), String(r3(b.bbox.max[2]))], dir: '-z', op: 'cut' }), m.locked, { 'data-add': 'hole' }, 'Hole: cut a hole at the top centre'),
      ib('cone', 'Boss', () => addF('standoff', { pos: [String(ctr[0]), String(ctr[1]), String(r3(b.bbox.min[2]))], op: 'add' }), m.locked, { 'data-add': 'boss' }, 'Boss: add a standoff at the bottom centre'),
      ib('split', 'Split', () => addF('split', { axis: 'z', offset: String(ctr[2]), other: name + 'Top' }), m.locked, { 'data-add': 'split' }, 'Split the body in two at its middle'),
      ib('upload', 'Export STL', () => doExport('stl', name), false, { 'data-add': 'export' }, `Export ${name} as STL`)));
  }
}

function renameBody(from, to) {
  if (!to || to === from || to === '*') return renderInspector();
  if ((S.result?.bodies || []).some((b) => b.name === to)) { say(`A body called ${to} already exists.`); return renderInspector(); }
  const np = clone(S.project);
  np.features.forEach((f) => { if (f.body === from) f.body = to; if (f.type === 'split' && f.other === from) f.other = to; });
  if (np.bodies?.[from]) { np.bodies[to] = np.bodies[from]; delete np.bodies[from]; }
  S.selBody = to; commit(np); blip(800);
}

function renderStats() {
  const R = S.result, box = $('#stats'); if (!R) return;
  box.textContent = '';
  const pv = S.project.settings.printVolume, dens = S.project.settings.density;
  const fits0 = (bb) => bb.min[0] >= -pv[0] / 2 && bb.max[0] <= pv[0] / 2 && bb.min[1] >= -pv[1] / 2 && bb.max[1] <= pv[1] / 2 && bb.min[2] >= -1e-3 && bb.max[2] <= pv[2];
  for (const b of R.bodies) {
    const sz = b.bbox.max.map((v, i) => v - b.bbox.min[i]);
    const fits = (bb) => b.noPlate || fits0(bb);
    box.append(h('div', { class: 'stat' + (S.selBody === b.name ? ' cur' : '') }, h('i', { style: `background:${b.color}` }), h('b', {}, b.name),
      h('span', { title: 'Size: width × depth × height' }, fmtLens(sz)),
      h('span', {}, `${(b.volume / 1000 * dens).toFixed(1)} g`),
      fits(b.bbox) ? null : h('span', { class: 'warn', title: `Over the ${pv.join(' × ')} mm print volume` }, 'too big for the print bed')));
  }
  if (R.fatal) box.append(h('div', { class: 'warn' }, R.fatal));
  const bad = Object.values(R.status).filter((s) => s.ok === false).length;
  if (bad) box.append(h('div', { class: 'warn' }, `${bad} feature${bad > 1 ? 's' : ''} failing`));
}

// ───────────────────────── selection + gizmo ─────────────────────────
function refreshSel() { renderPanes(); renderInspector(); renderStats(); view.setResult(S.result, meta()); updateGizmo(); refreshBar(); }

// ───────────────────────── universal actions (every mode) ─────────────────────────
const selCtx = () => ({ S, commit, refreshSel, refreshBar, setGizmo, setBodyMeta, view, say, blip, writeDelta, doExport, confirm: confirmDialog,
  ev: (e) => makeScope(S.project.params).ev(e) });
// "Improve this…": focus the prompt on what is selected or under the pointer and open it with that thing's one-tap actions (no model needed)
function improveThis(hit) {
  const f = hit ? focusFromHit(S, hit) : focusFromSelection(S); if (!f) return;
  askFocus.set(f); chromeEnv.openAsk && chromeEnv.openAsk(); blip(740);
}
function withImprove(acts, hit) {
  const f = hit ? focusFromHit(S, hit) : (acts.length || S.asmSel ? focusFromSelection(S) : null);
  return f ? [...acts, { id: 'improve', label: 'Improve this…', title: 'One-tap changes, no AI needed', run: () => improveThis(hit) }] : acts;
}
function selLabel() {
  if (S.asmSel && !S.sel && !S.selBody) { const a = S.project.assets[S.asmSel.id], p = a && a.parts[S.asmSel.i]; if (p) return `Part / ${p.name}`; }
  const f = selFeature();
  if (f) return `${typeOf(f).label} / ${f.name}`;
  if (S.selBody) return `Body / ${S.selBody}`;
  return S.clip ? 'Clipboard' : '';
}
function refreshBar() {
  const box = $('#selbar'); if (!box || !S.project) return;
  renderSelBar(box, withImprove([...partActions(selCtx()), ...selectionActions(selCtx())]), selLabel(), h, () => { S.sel = null; S.selBody = null; if (S.asmSel) { S.asmSel = null; syncAssemblies(false); } refreshSel(); blip(480); });
}
function runAction(id) {
  const a = selectionActions(selCtx()).find((x) => x.id === id);
  if (!a || a.disabled) return false;
  a.run(); return true;
}
function onContext(hit, x, y) {
  // right-click / long-press: select what is under the pointer (keeping a selected feature of that body), then show the actions
  if (hit && hit.asm) { S.asmSel = { id: hit.asm, i: hit.part }; S.sel = null; S.selBody = null; S.pick = null; syncAssemblies(false); refreshSel(); }
  else if (hit) { const f = selFeature(); if (!(f && f.body === hit.body) && S.selBody !== hit.body) { S.sel = null; S.selBody = hit.body; refreshSel(); } }
  else if (!S.clip) { S.sel = null; S.selBody = null; refreshSel(); }
  openCtxMenu($('#ctxmenu'), withImprove(hit && hit.asm ? [] : selectionActions(selCtx()), hit), x, y, h); S.ctxAt = performance.now(); blip(700);
}

// Every selectable thing either gets a gizmo in both modes or says, in one line near the selection bar, why not (and offers the one tap that fixes it).
let predicted = null; // the centre a body gizmo should sit at while the build of its last drag is still running (cleared when the build lands)
const gzVerb = () => (S.gizmo === 'rotate' ? 'rotate' : 'move');
function gzHint(r) {
  let el = $('#gzhint');
  if (!r || !r.why) { if (el) el.hidden = true; return; }
  if (!el) { el = h('div', { id: 'gzhint', class: 'glass', role: 'status' }); document.body.append(el); } // outside #bottom: it floats just above the central 50 % of the view, not in the stack over the model
  el.textContent = ''; el.append(h('span', {}, r.why));
  if (r.act) el.append(h('button', { class: 'chip', type: 'button', 'data-gzact': '1', onclick: (e) => { e.stopPropagation(); r.act.run(); blip(700); } }, r.act.label));
  el.hidden = false;
}
const setFeat = (f, patch) => { const np = clone(S.project); Object.assign(np.features.find((x) => x.id === f.id), patch); commit(np); };
function lockWhy(f) { // the reason a feature cannot be moved, with the one tap that lifts the user's own lock
  if (f.locked) return { why: `Locked: unlock to ${gzVerb()}`, act: { label: 'Unlock', run: () => setFeat(f, { locked: false }) } };
  return { why: `Body ${f.body} is locked: unlock to ${gzVerb()}`, act: { label: 'Unlock', run: () => setBodyMeta(f.body, { locked: false }) } };
}
// Returns null when a gizmo is attached (or an info note when it moves something other than the selection), else { why, act } and nothing attached.
function gizmoPlan(f) {
  view.detachGizmo();
  if (f) {
    if (featureLocked(S.project, f)) return lockWhy(f);
    if (f.suppressed) return { why: `Hidden: show it to ${gzVerb()}`, act: { label: 'Show', run: () => setFeat(f, { suppressed: false }) } };
    if (f.body !== '*' && S.project.bodies?.[f.body]?.hidden) return { why: `Hidden: show it to ${gzVerb()}`, act: { label: 'Show', run: () => setBodyMeta(f.body, { hidden: false }) } };
    if (f.type === 'sketch') return { why: 'Sketch: set its plane, offset and centre in the Inspector' }; // a profile has no body to drag
    const tf = f.type === 'transform' && (f.mode === 'move' || f.mode === 'rotate');
    if (tf && ((f.mode === 'move') === (S.gizmo !== 'rotate'))) return transformGizmo(f);
    if (!tf && Array.isArray(f.pos) && (S.gizmo !== 'rotate' || Array.isArray(f.rot))) return featureGizmo(f);
    // no placement of its own (or none for this mode): the gizmo works on the whole body, as a typed transform step
    if (f.body === '*') return { why: `Applies to every body: pick one body to ${gzVerb()}` };
    return bodyGizmo(f.body, `${S.gizmo === 'rotate' ? 'Rotates' : 'Moves'} body ${f.body}`);
  }
  if (S.selBody) return bodyGizmo(S.selBody);
  if (S.asmSel) return attachPartGizmo({ S, view, snapOpts });
  return null;
}
function updateGizmo() {
  const f = selFeature();
  document.querySelectorAll('[data-gz]').forEach((b) => { if (b.dataset.gz === 'snap') b.checked = S.snap; else b.classList.toggle('on', b.dataset.gz === S.gizmo); });
  // The gizmo works in every mode: Pick and Measure still take clicks, the gizmo takes drags.
  if (S.gizmo === 'off') { view.detachGizmo(); return gzHint(null); }
  const r = gizmoPlan(f);
  gzHint(r);
}
const snapOpts = () => (S.snap ? { t: 0.5, r: 15 } : null);
// `live(v)` shows a moved or turned body at its new place at once. It is only used where the exact build is slow (B-rep or extension features): on the mesh
// kernel the drag preview already rebuilds live.
const slowBuild = (p) => usesOcct(p) || hasExtFeatures(p);
const gizmoCbs = (apply, after, live) => ({
  change: (v) => { const p = apply(v, clone(S.project)); preview(p); if (live && slowBuild(p)) live(v); },
  end: (v) => { clearTimeout(previewT); const p = apply(v, clone(S.project)); commit(p); if (live && slowBuild(p)) live(v); blip(820); if (after) after(v); updateGizmo(); }, // the gizmo is re-based on what was just written, so a second drag before the build lands adds to the first
});
const sub3 = (a, b) => a.map((x, i) => r3(x - b[i]));
const bboxCentre = (bb) => bb.max.map((v, i) => r3((v + bb.min[i]) / 2));
const findBody = (name) => [...(S.result?.bodies || []), ...(S.result?.refs || [])].find((b) => b.name === name);
function featureGizmo(f) {
  const hasRot = Array.isArray(f.rot);
  const mode = S.gizmo === 'rotate' && hasRot ? 'rotate' : 'translate';
  let pos0, rot0;
  try { const sc = makeScope(S.project.params); pos0 = f.pos.map(sc.ev); rot0 = hasRot ? f.rot.map(sc.ev) : [0, 0, 0]; } catch (_) { return { why: 'Placement is an expression that cannot be read: edit it in the inspector' }; }
  view.attachGizmo(pos0, rot0, mode, snapOpts(), gizmoCbs((v, p) => {
    const g = p.features.find((x) => x.id === f.id);
    if (mode === 'translate') g.pos = f.pos.map((e, i) => writeDelta(e, pos0[i], v.pos[i]));
    else g.rot = f.rot.map((e, i) => writeDelta(e, rot0[i], v.rot[i]));
    return p;
  }));
  return null;
}
// A selected move/rotate transform: drag its offset or angles directly.
function transformGizmo(f) {
  const b = findBody(f.body); if (!b) return noBody(f.body);
  let sc; try { sc = makeScope(S.project.params); } catch (_) { return { why: 'A parameter cannot be read: fix it in Params' }; }
  const pc = predicted && predicted.key === f.id ? predicted.c : null;
  if (f.mode === 'move') {
    let off0; try { off0 = f.offset.map(sc.ev); } catch (_) { return { why: 'The offset is an expression that cannot be read' }; }
    const base = bboxCentre(b.bbox), c0 = pc || base;
    view.attachGizmo(c0, [0, 0, 0], 'translate', snapOpts(), gizmoCbs((v, p) => {
      p.features.find((x) => x.id === f.id).offset = f.offset.map((e, i) => writeDelta(e, off0[i], off0[i] + v.pos[i] - c0[i])); return p;
    }, (v) => { predicted = { key: f.id, c: v.pos.slice() }; }, (v) => view.setBodyPreview(f.body, { dpos: sub3(v.pos, base) })));
    return null;
  }
  let ctr, ang0; try { ctr = f.center.map(sc.ev); ang0 = f.angles.map(sc.ev); } catch (_) { return { why: 'The centre or angles are expressions that cannot be read' }; }
  view.attachGizmo(ctr, ang0, 'rotate', snapOpts(), gizmoCbs((v, p) => {
    p.features.find((x) => x.id === f.id).angles = f.angles.map((e, i) => writeDelta(e, ang0[i], v.rot[i])); return p;
  }, null, (v) => view.setBodyPreview(f.body, { rot: sub3(v.rot, ang0), centre: ctr })));
  return null;
}
const noBody = (name) => ({ why: buildGate.isBuilding() ? 'Building…' : `${name || 'This'} has no solid yet: nothing to ${gzVerb()}` });
// A selected body: dragging writes a move (or rotate) transform at the end of that body's history,
// reusing the last one if it is already the body's final step. Nothing is added until you drag.
function bodyGizmo(name, note) {
  const b = findBody(name);
  if (!b) return noBody(name);
  if (b.ghost) return { why: 'Reference only: pick the part or feature behind it' };
  if (bodyLocked(S.project, name)) return { why: `Locked: unlock to ${gzVerb()}`, act: { label: 'Unlock', run: () => setBodyMeta(name, { locked: false }) } };
  if (S.project.bodies?.[name]?.hidden) return { why: `Hidden: show it to ${gzVerb()}`, act: { label: 'Show', run: () => setBodyMeta(name, { hidden: false }) } };
  const mode = S.gizmo === 'rotate' ? 'rotate' : 'translate';
  const base = bboxCentre(b.bbox), c0 = predicted && predicted.key === 'body:' + name ? predicted.c : base;
  const sc = makeScope(S.project.params);
  const newId = defaultFeature('box').id;
  view.attachGizmo(c0, [0, 0, 0], mode, snapOpts(), gizmoCbs((v, p) => {
    const mine = p.features.filter((x) => x.body === name && !x.suppressed);
    const last = mine[mine.length - 1];
    const sameCentre = (t) => { try { return t.center.map(sc.ev).every((x, i) => Math.abs(x - c0[i]) < 1e-3); } catch (_) { return false; } };
    if (mode === 'translate') {
      const d = v.pos.map((x, i) => x - c0[i]);
      if (last && last.type === 'transform' && last.mode === 'move' && !last.locked) {
        try { last.offset = last.offset.map((e, i) => { const x = sc.ev(e); return writeDelta(e, x, x + d[i]); }); return p; } catch (_) {}
      }
      p.features.push(defaultFeature('transform', { id: newId, name: 'Move ' + name, body: name, mode: 'move', offset: d.map((x) => String(r3(x))) }));
    } else {
      if (last && last.type === 'transform' && last.mode === 'rotate' && !last.locked && sameCentre(last)) {
        try { last.angles = last.angles.map((e, i) => { const x = sc.ev(e); return writeDelta(e, x, x + v.rot[i]); }); return p; } catch (_) {}
      }
      p.features.push(defaultFeature('transform', { id: newId, name: 'Rotate ' + name, body: name, mode: 'rotate', center: c0.map(String), angles: v.rot.map((x) => String(r3(x))) }));
    }
    return p;
  }, (v) => { predicted = { key: 'body:' + name, c: mode === 'translate' ? v.pos.map(r3) : c0 }; },
  (v) => view.setBodyPreview(name, mode === 'translate' ? { dpos: sub3(v.pos, base) } : { rot: v.rot.map(r3), centre: c0 })));
  return note ? { why: note, info: true } : null;
}
function setGizmo(m) {
  if (m === 'snap') S.snap = !S.snap; else S.gizmo = S.gizmo === m ? 'off' : m;
  updateGizmo(); refreshBar(); blip(600);
}

function axisOf(n) { const a = n.map(Math.abs), i = a.indexOf(Math.max(...a)); return (n[i] >= 0 ? '+' : '-') + 'xyz'[i]; }
const flip = (d) => (d[0] === '+' ? '-' : '+') + d[1];
const r2 = (v) => String(+v.toFixed(2));
const r1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
function clearMeasure() { S.measure = []; tapInfo = null; tapProbe = null; view.setMarks([]); view.setHighlight(null); renderPick(); }

// ── Measure mode. One card: what is under the pointer (hover, or the last tap), the two points and the distance between them.
//   On a mouse the details follow the pointer in #hovercard; on a touch screen (no hover) a tap fills the same details into #pickbar.
const noHover = () => matchMedia('(hover: none)').matches;
let hoverCam = 'custom', hoverPart = null, tapInfo = null, tapProbe = null;
function infoFor(e) {
  if (!e || !S.project) return null;
  let asm = null;
  if (e.asm) { const a = S.project.assets[e.asm], p = a && a.parts[e.part], inf = view.asmInfo().find((x) => x.id === e.asm), box = inf && inf.partBoxes[e.part]; asm = p && box ? { name: plainPartName(p.name), box } : null; }
  try { return describeHit({ project: S.project, result: S.result, hit: e, density: S.project.settings.density, camera: { ...view.camBasis(), view: hoverCam }, asm }); } catch (_) { return null; }
}
function cardBody(info, pr) {
  const rows = info ? info.rows.slice() : [];
  if (pr) rows.splice(Math.max(0, rows.length - 1), 0, [pr.label, `${+pr.value.toFixed(3)}${pr.unit ? ' ' + pr.unit : ''} (${pr.validity})`]);
  return [h('div', { class: 'mht' }, info ? info.title : ''), h('dl', { class: 'mhrows' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))];
}
function setHover(e, x, y, pr) {
  const card = $('#hovercard'); if (!card) return;
  const info = S.mode === 'measure' ? infoFor(e) : null;
  if (hoverPart) { view.hoverPart(null, null); hoverPart = null; }
  if (!info) { card.hidden = true; if (S.mode === 'measure') view.setHighlight(null); return; }
  view.setHighlight(info.hl); if (info.hl.part) { view.hoverPart(info.hl.part.id, info.hl.part.i); hoverPart = info.hl.part; }
  card.textContent = ''; card.append(...cardBody(info, S.mode === 'measure' ? pr : null)); card.hidden = false;
  const w = card.offsetWidth, hh = card.offsetHeight, vw = innerWidth, vh = innerHeight;
  card.style.left = Math.max(8, Math.min(x + 18, vw - w - 8)) + 'px'; card.style.top = Math.max(8, y + 18 + hh > vh ? y - hh - 12 : y + 18) + 'px';
}
function onHover(e, x, y, pr) {
  if (tools && tools.hover(e, x, y)) return; // placing: the ghost follows the pointer, nothing else reacts
  setHover(e, x, y, pr);
  if (S.mode === 'orbit' && extUi) extUi.showProbe(pr, { hover: true }); // an analysis result on the model: its value under the pointer
  else if (S.mode !== 'measure' && extUi) extUi.showProbe(null, { hover: true });
}
function renderPick() {
  const box = $('#pickbar'); box.textContent = '';
  if (S.mode === 'measure') {
    box.classList.add('measure');
    const [a, b] = S.measure, pt = (p) => `X ${r1(p[0])}  Y ${r1(p[1])}  Z ${r1(p[2])} mm`;
    box.append(h('div', { class: 'mht' }, 'Measure'));
    if (!a) box.append(h('div', { class: 'dim', id: 'mhint' }, 'Hover anything to see its sizes; tap two points for a distance.'));
    if (a) box.append(h('dl', { class: 'mhrows' }, h('dt', {}, 'Point 1'), h('dd', {}, pt(a)), ...(b ? [h('dt', {}, 'Point 2'), h('dd', {}, pt(b))] : [])));
    if (b) box.append(h('dl', { class: 'mhrows mhdist' }, ...distanceRows(a, b).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
    else if (a) box.append(h('div', { class: 'dim' }, 'Tap a second point.'));
    if (tapInfo && noHover()) box.append(h('div', { class: 'mhsep' }), ...cardBody(tapInfo, tapProbe)); // no hover (touch): the tapped thing's details live here; with a mouse they follow the pointer instead
    if (a) box.append(h('button', { class: 'mclear', onclick: () => clearMeasure() }, 'Clear (Esc)'));
    box.hidden = false; return;
  }
  box.classList.remove('measure');
  if (S.mode === 'pick' && S.pick) {
    const p = S.pick;
    box.append(h('span', {}, p.point.map(r2).join('  ')), h('span', { class: 'dim' }, `${p.body} ${axisOf(p.normal)}`),
      h('button', { onclick: () => addAtPick('hole') }, '+ hole'), h('button', { onclick: () => addAtPick('standoff') }, '+ boss'));
    box.hidden = false; return;
  }
  box.hidden = true;
}
function addAtPick(type) {
  const p = S.pick; if (!p) return;
  if (bodyLocked(S.project, p.body)) return say(`Body ${p.body} is locked.`);
  const np = clone(S.project);
  const n = axisOf(p.normal);
  const f = defaultFeature(type, { pos: p.point.map(r2), body: p.body, dir: type === 'hole' ? flip(n) : n });
  np.features.push(f); S.sel = f.id; commit(np); blip(900); showSheet('insp');
}

function onPick(e, extra) {
  if (askFocus && askFocus.consume(e)) return; // Pick in the prompt panel: this click chooses what the request is about
  if (tools && tools.pick(e, extra)) return; // a placement tool is armed: this click places (or previews, on touch)
  if (e && e.opening && !e.body && (S.mode === 'measure' || S.mode === 'pick')) return; // a ray through an opening that hit nothing solid
  if (S.mode === 'measure') { if (!e) return; S.measure = S.measure.length >= 2 ? [e.point] : [...S.measure, e.point]; tapInfo = infoFor(e); tapProbe = (extra && extra.probe) || null; view.setMarks(S.measure); renderPick(); blip(700); return; }
  if (S.mode === 'pick') { if (!e || e.asm) return; S.pick = e; view.setMarks([e.point]); renderPick(); blip(700); return; }
  // orbit mode: click selects a body, empty space clears; a part of an imported assembly selects its row in Layers
  if (e && e.asm) { selectAsmPart(e.asm, e.part); return; }
  if (e && e.opening) { const cf = focusFromHit(S, e); if (cf && cf.kind === 'part') { selectAsmPart(cf.asset, cf.i); return; } } // a click on a connector opening selects the connector
  if (S.asmSel) { S.asmSel = null; syncAssemblies(false); }
  S.selBody = e ? e.body : null; S.sel = null; S.pick = e;
  refreshSel(); if (e) { blip(740); showSheet('insp'); }
}
function selectAsmPart(id, i) {
  S.asmSel = { id, i }; S.sel = null; S.selBody = null; S.pick = null;
  const a = S.project.assets[id], nm = a && a.parts[i] ? a.parts[i].name.toLowerCase() : '';
  if (S.asmFilter && !nm.includes(S.asmFilter.toLowerCase())) S.asmFilter = '';
  syncAssemblies(false); refreshSel(); showSheet('layers'); blip(740);
  const row = document.querySelector(`#p-layers .asmrow[data-asm="${id}"][data-part="${i}"]`);
  if (row) { row.scrollIntoView({ block: 'center' }); row.focus({ preventScroll: true }); }
}
function setMode(m) {
  S.mode = m; S.measure = []; S.pick = null; tapInfo = null; tapProbe = null; view.setMarks([]); view.setHighlight(null); { const hc = $('#hovercard'); if (hc) hc.hidden = true; }
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  renderPick(); updateGizmo(); refreshBar(); blip(560);
}

// ───────────────────────── sheets ─────────────────────────
const PANES = ['layers', 'params', 'check', 'loop', 'ext', 'analyze'];
function showSheet(name) {
  if (name === 'objects' || name === 'tree') name = 'layers';
  const mobile = matchMedia('(max-width:899px)').matches;
  if (PANES.includes(name)) { S.pane = name; renderPanes(); }
  else if (name === 'none' && mobile && pageOf(S.pane) === 'analysis') { S.pane = S.lastDesign || 'layers'; renderPanes(); } // closing the Analysis sheet on a phone returns to the Model page (the sheet is the page)
  else if (name === 'insp' && pageOf(S.pane) !== 'design') { S.pane = S.lastDesign || 'layers'; renderPanes(); } // the Inspector belongs to the Design tab
  const showLeft = PANES.includes(name);
  if (mobile) {
    $('#left').classList.toggle('show', showLeft);
    $('#inspsec').classList.toggle('show', name === 'insp');
  }
  const lf = $('#left'); view.setInset(mobile && showLeft && lf && pageOf(S.pane) === 'design' ? innerHeight * 0.5 : 0); // the sheet is at most half the screen
  document.querySelectorAll('.ptabs [data-sec]').forEach((b) => b.classList.toggle('on', mobile && b.dataset.sec === name));
}

// ───────────────────────── dialogs ─────────────────────────
// New, template and project import replace the whole document: always asked, never "don't ask again".
function projectSummary() {
  const P = S.project, nb = (S.result?.bodies || []).length;
  return [`Project "${P.name}": ${P.features.length} step${P.features.length === 1 ? '' : 's'}, ${nb} bod${nb === 1 ? 'y' : 'ies'}, ${P.params.length} parameter${P.params.length === 1 ? '' : 's'}`];
}
const confirmReplace = (title, extra) => confirmDialog({ title, confirmLabel: 'Replace project', lose: projectSummary().concat(extra || []), note: 'Undo (Ctrl+Z) restores the previous project during this session. Export it first to keep a file.' });
function openWizard() {
  const d = $('#wizard'), body = $('#wbody'); body.textContent = '';
  const w = { ...WIZARD_DEFAULTS, ports: WIZARD_DEFAULTS.ports.map((p) => ({ ...p })) };
  const labels = { pcbL: 'PCB length', pcbW: 'PCB width', pcbT: 'PCB thickness', clr: 'Clearance', wall: 'Wall', floor: 'Floor', lidT: 'Lid', cornerR: 'Corner radius', innerH: 'Height above floor', standoffH: 'Standoff height', standoffD: 'Standoff Ø', screwD: 'Screw pilot Ø', holeInset: 'Mount hole inset', lipH: 'Lid lip', lipTol: 'Lip tolerance' };
  const grid = h('div', { class: 'wgrid' });
  for (const k of Object.keys(labels)) grid.append(h('label', {}, h('span', {}, labels[k]), h('input', { type: 'number', step: 'any', value: w[k], oninput: (e) => { w[k] = parseFloat(e.target.value) || 0; } })));
  const portBox = h('div', { class: 'ports' });
  const drawPorts = () => {
    portBox.textContent = '';
    w.ports.forEach((p, i) => portBox.append(h('div', { class: 'port' },
      h('input', { value: p.name, class: 'pname', oninput: (e) => { p.name = e.target.value; } }),
      h('select', { onchange: (e) => { p.side = e.target.value; } }, ['-y', '+y', '-x', '+x'].map((s) => h('option', { value: s, selected: s === p.side }, s))),
      ...[['along', 'along'], ['z', 'lift'], ['w', 'w'], ['h', 'h']].map(([k, ph]) => h('input', { type: 'number', step: 'any', placeholder: ph, title: ph, value: p[k], oninput: (e) => { p[k] = parseFloat(e.target.value) || 0; } })),
      h('button', { class: 'x', onclick: () => { w.ports.splice(i, 1); drawPorts(); } }, '×'))));
  };
  drawPorts();
  const [tb, tt] = tipToggle('Wall cutouts. along = offset from centre; lift = height above the PCB; w × h = size.');
  body.append(grid, h('div', { class: 'sub' }, 'Ports', tb, h('button', { class: 'lnk', onclick: () => { w.ports.push({ name: 'Port', side: '-y', along: 0, z: 0, w: 8, h: 4 }); drawPorts(); } }, '+ add')), tt, portBox);
  $('#wgo').onclick = async () => {
    if (!await confirmReplace('Start a new enclosure')) return;
    const p = wizardProject({ ...w, name: S.project.name }); p.name = S.project.name; S.fitted = false; S.sel = null; S.selBody = null; commit(p); d.close(); blip(980);
  };
  d.showModal();
}

// The key field doubles as the access-code field for Alloy credits. One place decides what each provider shows and says.
const PROV_NAME = { rules: 'No AI (works offline)', claude: 'Built-in Claude', anthropic: 'Anthropic', alloy: 'Alloy credits', local: 'Local server', openai: 'OpenAI-compatible', device: 'this device\u2019s model' };
const PROV_HINT = {
  rules: 'Simple rules on this device; nothing is sent anywhere.',
  claude: 'Uses the Claude of this page, no key; hosted page only.',
  anthropic: 'Requests go to Anthropic with your key.',
  alloy: 'Requests go through Alloy credits with your access code.',
  local: 'Requests go to a model on your own network; most need no key.',
  openai: 'Requests go to your OpenAI-compatible endpoint with your key.',
  device: 'Uses the model built into this device, if any.',
};
const KEY_PLACEHOLDER = { anthropic: 'sk-ant-…', openai: 'sk-… (or your service\u2019s key)', alloy: 'your access code', local: 'optional: most local servers need none' };
/** The provider Settings should show: the one the app is actually running. A keyed provider with no key runs as "No AI". */
const effectiveProvider = (c) => (noModel(c) ? 'rules' : c.provider);
function keyLabel() {
  const prov = $('#s-provider')?.value, alloy = prov === 'alloy', l = $('#s-key-l'), tip = $('#s-key-tip'), key = $('#s-key');
  if (!l || !tip) return;
  l.firstChild.nodeValue = alloy ? 'Access code ' : 'API key ';
  key.setAttribute('aria-label', alloy ? 'Access code' : 'API key'); key.placeholder = KEY_PLACEHOLDER[prov] || '';
  tip.title = alloy ? 'An invite code from Alloy. Your prompts go to Alloy Forge\'s own server function, which forwards them to Anthropic on Alloy\'s credits. Nothing is stored there.' : 'Stays in this browser. Sent only to the endpoint above.';
  $('#s-aibox').hidden = ['rules', 'claude', 'device'].includes(prov);
  $('#s-prov-note').textContent = PROV_HINT[prov] || '';
  $('#s-test').textContent = alloy ? 'Test code' : 'Test key';
}
function fillAi() {
  $('#s-provider').value = effectiveProvider(S.cfg); $('#s-base').value = S.cfg.base || ''; $('#s-model').value = S.cfg.model || ''; $('#s-key').value = S.cfg.key || '';
  $('#s-key-st').textContent = ''; $('#s-key-st').className = '';
  const k = $('#s-key'); k.type = 'password'; $('#s-eye').textContent = 'Show'; $('#s-eye').setAttribute('aria-pressed', 'false'); $('#s-eye').setAttribute('aria-label', 'Show key');
  keyLabel();
}
function openSettings() {
  fillAi();
  try { $('#s-remember').checked = !!JSON.parse(store.get('cfg') || '{}').key; } catch (_) {}
  $('#s-sound').checked = soundOn; $('#s-labels').checked = document.body.classList.contains('labels'); $('#s-edge').checked = document.body.classList.contains('vignette'); $('#s-triad').checked = !document.body.classList.contains('notriad'); $('#s-bloom').checked = document.body.classList.contains('bloom'); $('#s-detail').value = S.project.settings.detail; $('#s-density').value = S.project.settings.density;
  $('#s-pv').value = S.project.settings.printVolume.join(',');
  noKeyLine && noKeyLine.dismiss();
  $('#settings').showModal();
}
/** The form's provider settings as a cfg, with the provider defaults filled in for anything left blank. */
function formCfg() {
  const provider = $('#s-provider').value, d = PROVIDERS[provider] || {};
  return { provider, base: $('#s-base').value.trim(), model: $('#s-model').value.trim() || d.model || '', key: $('#s-key').value.trim() };
}
/** "Test key": one minimal call to the configured endpoint, only after the press. Says "Key works" or the plain reason. */
async function testKeyNow() {
  const st = $('#s-key-st'), btn = $('#s-test'), cfg = formCfg();
  if (needsKey(cfg) && !cfg.key) { st.className = 'bad'; st.textContent = cfg.provider === 'alloy' ? 'Paste your access code first.' : 'Paste your key first.'; $('#s-key').focus(); return; }
  btn.disabled = true; st.className = ''; st.textContent = 'Testing…';
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 20000);
  try { await testModel(cfg, ac.signal); st.className = 'ok'; st.textContent = cfg.provider === 'alloy' ? 'Access code works.' : 'Key works.'; blip(900); }
  catch (e) { st.className = 'bad'; st.textContent = explainModelError(cfg, e, ac.signal.aborted); }
  finally { clearTimeout(to); btn.disabled = false; }
}
function saveSettings() {
  const prev = S.cfg.provider;
  S.cfg = { provider: $('#s-provider').value, base: $('#s-base').value.trim(), model: $('#s-model').value.trim(), key: $('#s-key').value.trim() };
  if (prev !== S.cfg.provider && !$('#s-model').dataset.touched) S.cfg.model = PROVIDERS[S.cfg.provider].model;
  store.set('cfg', JSON.stringify({ ...S.cfg, key: $('#s-remember').checked ? S.cfg.key : '' }));
  setSound($('#s-sound').checked); statusBar && statusBar.paintSound(soundOn);
  store.set('labels', $('#s-labels').checked ? '1' : '0'); store.set('edge', $('#s-edge').checked ? 'vignette' : 'boxes'); store.set('triad', $('#s-triad').checked ? '1' : '0'); store.set('bloom', $('#s-bloom').checked ? '1' : '0'); chrome && (chrome.applyLabels(), chrome.applyEdge(), chrome.applyTriad(), chrome.applyBloom());
  const np = clone(S.project);
  np.settings.detail = Math.max(8, Math.min(160, parseInt($('#s-detail').value) || 48));
  np.settings.density = parseFloat($('#s-density').value) || 1.24;
  const pv = $('#s-pv').value.split(',').map(parseFloat); if (pv.length === 3 && pv.every(Number.isFinite)) np.settings.printVolume = pv;
  if (JSON.stringify(np.settings) !== JSON.stringify(S.project.settings)) commit(np);
  const name = noModel(S.cfg) && S.cfg.provider !== 'rules' ? PROV_NAME.rules : PROV_NAME[S.cfg.provider];
  ux && ux.refresh(); noKeyLine && noKeyLine.refresh();
  ux2 && ux2.toast(S.cfg.key && !$('#s-remember').checked ? `Using ${name}. The key is kept for this visit only.` : `Saved on this device. Using ${name}.`, 3500);
}

// ───────────────────────── export / import ─────────────────────────
async function download(blob, name) {
  if (nativePlatform()) { // inside the iOS / iPadOS / Android app: no <a download> in a web view, so the share sheet (Save to Files, Drive, AirDrop…)
    try { await saveNative(blob, name); return say('Shared ' + name); }
    catch (e) { return say(e && e.cancelled ? 'Cancelled.' : '✕ Could not save ' + name + ': ' + (e && e.message || e)); }
  }
  let dl = null;
  try { dl = window.claude ? await window.claude.use('downloads') : null; } catch (_) {}
  if (dl) {
    const ext = name.split('.').pop();
    try {
      if (['json', 'txt', 'zip', 'html', '3mf'].includes(ext)) await dl.save({ filename: name, data: blob });
      else await dl.save({ filename: name.replace(/\.[^.]+$/, '') + '.zip', data: zipOne(name, new Uint8Array(await blob.arrayBuffer())) });
      return say('Saved ' + name + (ext === 'json' ? '' : ' (inside a .zip)'));
    } catch (e) { if (e && e.code !== 'declined') say('Download unavailable here: ' + (e.message || e.code)); return; }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
  ux2 && ux2.toast('Saved ' + name); // the browser saves quietly: say it, with the file name
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const slug = () => (S.project.name || 'part').replace(/[^\w-]+/g, '_');
// pictures of a loop round's build for the designer and the critic: the build is shown for a moment, drawn off-screen (src/export-ui.js), and the live view is put back
async function loopImages(build) {
  if (!build || !build.bodies || !build.bodies.length) return null;
  const live = S.result; view.setResult(build, meta());
  try { return renderViews(view, S, { width: 512, height: 384, theme: 'light', quality: 0.8, section: { axis: 'y', frac: 0.5, label: 'Mid section' } }).images; }
  finally { if (live) view.setResult(live, meta()); }
}
let exportsUi = null; // src/export-ui.js: Report (.html), 3MF print plate, the print-orientation field
const exportsFor = () => exportsUi || (exportsUi = mountExports({ S, view, h, say, download, get runner() { return analysisRunner; }, slug, setBodyMeta, runCard }));
function doExport(kind, body) {
  const bodies = S.result.bodies.filter((b) => !body || b.name === body);
  if (!bodies.length) return say('Nothing to export yet.');
  if (kind === 'stl') download(toSTL(bodies), `${slug()}${body ? '_' + body : ''}.stl`);
  if (kind === 'obj') download(toOBJ(bodies), `${slug()}.obj`);
  if (kind === 'step') {
    if (S.result.kernel === 'occt') { // true B-rep STEP from the OCCT kernel (not the faceted writer)
      ux2 && ux2.toast(`Preparing ${slug()}.stp…`, 9000); S.result.stepBlob(body ? [body] : undefined).then((b) => download(b, `${slug()}.stp`)).catch((e) => say('✕ STEP export: ' + e.message));
      return;
    }
    download(toSTEP(bodies, slug()), `${slug()}.stp`);
  }
  if (kind === 'json') download(new Blob([JSON.stringify(S.project, null, 1)], { type: 'application/json' }), `${slug()}.alloy.json`);
}
async function doImportAssembly(file) {
  if (!file) return;
  // A board starts its own design. The untouched starter (nothing edited yet) or an empty project is replaced silently; anything else asks first.
  const starter = !S.undo.length || (!S.project.features.length && !Object.keys(S.project.assets || {}).length);
  if (!starter && !(await confirmReplace('Import PCB assembly', [`The current design "${S.project.name || 'Untitled'}" is replaced by a new one built around ${file.name}`, 'Undo brings it back']))) return;
  say('Reading ' + file.name + '…');
  try {
    const re = S.asmReplace && S.project.assets[S.asmReplace]; S.asmReplace = null;
    const id = re ? Object.keys(S.project.assets).find((k) => S.project.assets[k] === re) : 'asm' + Date.now().toString(36);
    const a = await importAssembly(file, '', id);
    let np;
    if (re) {
      // re-import for the preview: the same solids keep their tags and the orientation
      if (re.parts.length === a.parts.length && re.parts.every((p, i) => p.name === a.parts[i].name)) { a.parts.forEach((p, i) => { p.tag = re.parts[i].tag || ''; }); if (re.orient) a.orient = re.orient; }
      else say('The solids differ from the ones tagged before; tags start over.');
      np = clone(S.project); np.assets[id] = a;
    } else {
      // first sight: guess the orientation, the board, the parts that matter and an original case, so the first picture is already readable
      a.orient = guessOrient(a); const g = guessTags(a); a.parts.forEach((p, i) => { p.tag = g.tags[i]; });
      np = emptyProject(); np.name = a.name.slice(0, 40) || 'Board'; np.assets[id] = a; a.guess = { board: g.board >= 0, components: g.components, cases: g.cases };
    }
    delete S.asmPrev[id]; S.asmSel = null; S.sel = null; S.selBody = null; S.fitted = false;
    commit(np);
    const g = a.guess;
    say(g ? `Read ${a.name}: ${a.parts.length} solids. ${g.board ? 'Found the board' : 'No board found'}${g.components ? `, ${g.components} parts that matter` : ''}${g.cases ? ' and the case it came in' : ''}. ${g.cases ? 'Ask for a more compact enclosure, or press redesign.' : 'Ask for an enclosure, or press design.'}` : `Read ${a.name}: ${a.parts.length} solids.`);
    showSheet('layers');
  } catch (e) { say(String(e.message || e)); }
}
async function doImport(file) {
  if (!file) return;
  if (S.asmPending) { S.asmPending = false; return doImportAssembly(file); }
  if (file.name.endsWith('.json')) {
    try { const p = JSON.parse(await file.text()); if (!p.features) throw new Error('not an Alloy Forge project'); if (!await confirmReplace('Open project', [`It is replaced by "${p.name || 'Untitled'}" from ${file.name}`])) return; S.fitted = false; commit(migrate(p)); S.sel = null; } catch (e) { say('Could not open: ' + e.message); }
    return;
  }
  say('Reading ' + file.name + '…');
  try {
    const a = await importFile(file, '');
    const id = 'a' + Date.now().toString(36);
    const np = clone(S.project); np.assets[id] = a;
    const f = defaultFeature('import', { asset: id, name: a.name, body: a.name.replace(/\W+/g, '_').slice(0, 24), op: 'add' });
    np.features.push(f); S.sel = f.id; S.fitted = false; commit(np);
    say(`Imported ${a.name}: ${a.tris} triangles`);
  } catch (e) { say(String(e.message || e)); }
}

// ───────────────────────── AI prompt bar ─────────────────────────
// First visit: the board is on the screen and the prompt is the way in. Chips fill the prompt and send it (no model needed).
function starterHint() {
  const P = S.project, asm = Object.values(P.assets || {}).find((a) => a && a.starter);
  if (!asm || P.features.some((f) => f.type === 'enclosure')) return;
  const inp = $('#ask'); if (inp) inp.placeholder = 'Describe your enclosure…';
  const chips = h('div', { class: 'chips starter' }, STARTER.prompts.map((t) => h('button', { class: 'chip', type: 'button', onclick: () => { $('#ask').value = t; sendPrompt(); } }, t)));
  say('Describe the enclosure you want, or tap one', chips, { passive: true });
}
/** Add a line (and an `i` tip with the longer explanation) to the reply without replacing it, so Undo and the next steps stay. */
function addNote(text, tip, rid) { if (replyCard) replyCard.note(text, tip ? tipToggle(tip) : null, rid); } // behind "details", on the reply it was made for (a replaced reply drops it)
function say(text, extra, opts) { if (replyCard) replyCard.show(text, extra, opts); } // src/reply-card.js: a compact card, details behind a toggle, honest NEXT chips
/**
 * After an enclosure is designed, the exact scorecard (B-rep: interference with the board and parts, wall around them) must pass. If it does
 * not, the design steps DOWN the ladder (src/compact.js): super compact -> compact -> normal -> a straight body, each time with the same walls
 * and clearance the person asked for and the reason said plainly; a step replaces the design that failed, so one Undo still goes back to before
 * the request. If nothing passes the failing rows are said. When a design stands, the reply gets the envelope against the smallest this board
 * allows. Returns true when the design that stands passes.
 */
async function designGuard({ before } = {}) {
  const rid = replyCard && replyCard.id();
  try {
    await rebuildDone(); let R = S.result; if (!R || R.kernel !== 'occt' || typeof R.check !== 'function') return true;
    const asm = Object.keys(S.project.assets || {}).find((k) => S.project.assets[k] && S.project.assets[k].kind === 'assembly');
    const bad = (x) => x.checks.filter((c) => !c.pass).map((c) => `${c.label}: ${c.detail}`);
    const check = async () => { await rebuildDone(); R = S.result; return R && typeof R.check === 'function' ? R.check({}) : { passed: true, checks: [] }; };
    const read = () => { const st = compactState(S.project); return { level: st ? st.level : 0, style: st ? st.style : '' }; };
    const redesign = async (o) => { const enc = S.project.features.find((f) => f.type === 'enclosure'); if (!enc || !asm) return; const r = applyOps(S.project, [{ op: 'design_enclosure', asset: asm, wall: +enc.wall, clearance: +enc.clearance, ...o }], { actor: 'user' }); S.project = r.project; scheduleRebuild(); renderTop(); };
    const out = await settle({ check, read, redesign });
    if (out.steps.length) addNote(out.steps.map(stepText).join(' '), null, rid);
    if (!out.passed) { if (replyCard && replyCard.id() !== rid) return false; /* a newer reply (the person went on to Heat) is not overwritten by a late verdict on the earlier request: the ops stay undoable */ say('This design fails the exact check: ' + bad(out.res).join('; ') + '. Undo, or ask for more room around the board.'); return false; }
    const st = compactState(S.project), env = out.res.metrics && out.res.metrics.envelope_mm;
    if (st && st.meta && env) {
      const rp = reportParts(st.meta, env, S.project.pcb), now = env[0] * env[1] * env[2] / 1000;
      if (replyCard) replyCard.headline(`Designed a fitted enclosure: ${fmtLens(env, { sep: ' x ' })}${(S.project.pcb.cutouts || []).some((c) => /^port:/.test(c.name || '')) ? ', ports open' : ''}.`, rid); // the card says what was made, in the past tense, once it is measured
      if (before != null && before > now + 0.05) addNote(`${(before - now).toFixed(1)} cm3 smaller than before (${before.toFixed(1)} to ${now.toFixed(1)} cm3, measured).`, null, rid);
      S.lastCm3 = now;
      const w = withoutTallest(S.project);
      if (w) { addNote(assumedTallText(w), null, rid); if (replyCard) replyCard.addChip(chipLabel(w), `Delete the assumed ${nice(w.name)} (undoable) and design the same enclosure again: about ${w.saving_cm3.toFixed(1)} cm3 smaller`, () => dropAssumed(w), { 'data-act': 'no-header' }, rid); }
      addNote(rp.head, rp.limits, rid);
    }
    return true;
  } catch (e) { return true; /* the guard never blocks the design: a check that cannot run says nothing */ }
}
/** Apply a plan the rules made (or a chip made) as typed ops, say what was done, check the design on the exact scorecard, then run the analysis it asked for. */
async function runLocalPlan(lp, { before } = {}) {
  const inp = $('#ask');
  try {
    const r = lp.ops.length ? applyOps(S.project, lp.ops, { actor: 'user' }) : null;
    if (r) { S.fitted = false; commit(r.project); blip(980); }
    inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt();
    const log = r ? r.log : [];
    const designed = lp.ops.some((o) => o.op === 'design_enclosure');
    say(lp.say, h('div', { class: 'log' }, log.map((l) => h('code', {}, l)), log.length ? h('button', { class: 'lnk', onclick: () => { undo(); say('Undone.'); } }, 'Undo') : null, designed && !lp.run ? nextStrip() : null));
    if (designed) await designGuard({ before });
    const kf = designed ? kernelNote(S) : null; // designGuard has waited for the build: if the kernel failed, say so (the ops stay undoable)
    if (kf) { say('✕ ' + kf, h('div', { class: 'log' }, h('button', { class: 'lnk', onclick: () => { undo(); say('Undone.'); } }, 'Undo'))); return; }
    if (lp.run) { await rebuildDone(); await openAnalysis(lp.run, { run: true }); }
  } catch (e) { say('✕ ' + String(e.message || e)); }
}
/** The chip "Without the header": delete the assumed tallest part and design the same enclosure again, in one undoable step. */
function dropAssumed(w) {
  const lv = compactState(S.project);
  return runLocalPlan({ ops: w.ops, run: null, understood: true, say: `Removed the assumed ${nice(w.name)} and designed the ${lv ? levelLabel(lv.level) : 'compact'} enclosure again. (Read by rules: no AI model was used.)` }, { before: S.lastCm3 });
}
/** "Point at a part": open the prompt panel and switch Pick on, so the next tap in the view chooses what the request is about. */
function startPick() { chromeEnv.openAsk && chromeEnv.openAsk(); const pk = $('#pf-pick'); if (pk && pk.getAttribute('aria-pressed') !== 'true') pk.click(); }
async function sendPrompt() {
  const inp = $('#ask'); const prompt = inp.value.trim();
  if (!prompt) return;
  if (matchMedia('(max-width:899px)').matches && $('#left').classList.contains('show') && pageOf(S.pane) === 'design') showSheet('none'); // a phone: sending steps the sheet aside
  if (S.busy) { say('Still working on your last request. Your text is kept: send it again in a moment.'); return; } // never a silent nothing
  if (isUndoText(prompt)) { inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); if (!S.undo.length) say('Nothing to undo yet: no change has been made in this session.'); else { undo(); say('Undid the last change.'); } return; }
  // a part or body selected since the focus was last set is what "this" means: adopt it (a stale selection that was already used or cleared is not brought back)
  if (askFocus && selectionKey(S) && selectionKey(S) !== S.focusSelKey) { const sf = focusFromSelection(S); if (sf) askFocus.set(sf); else S.focusSelKey = selectionKey(S); }
  const pointed = S.focus ? focusPlainLabel(S.project, S.focus) : '';
  if (S.focus && (noModel(S.cfg) || S.focusChip)) { // a request about what was pointed at is read against it first (src/local-focus.js): typed ops, never a silent redesign
    S.focusChip = false;
    const fr = await runFocusPrompt({ S, commit, rebuildDone, say, undo, blip, h, setFocus: (f) => askFocus.set(f), pick: startPick, collapse: () => { const c = $('#pclose'); if (c) c.click(); }, runAnalysis: async (k) => { await rebuildDone(); await openAnalysis(k, { run: true }); } }, prompt);
    if (fr) { if (fr === 'applied') { inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); } return; }
  }
  if (noModel(S.cfg)) { // no model: the words are read by rules (src/local-prompt.js) and become the same typed ops
    const lp = localPlan(prompt, S.project);
    if (!lp.understood) {
      if (!S.focus && /\b(this|these|that|here|it)\b/i.test(prompt)) { say('"' + prompt + '" is about one thing, and nothing is pointed at yet. Tap a part in the view (or a row in Layers) first, then say it again.', h('div', { class: 'chips' }, h('button', { class: 'chip', type: 'button', 'data-act': 'point', onclick: startPick }, 'Point at a part'))); return; }
      say(lp.say); return;
    }
    if (S.focus) { lp.say += ` (Read as a whole-case request, not about ${pointed}: the pointer was cleared.)`; askFocus.set(null); } // a leftover focus never reaches the next whole-case request
    await runLocalPlan(lp);
    return;
  }
  S.busy = true; document.body.classList.add('thinking'); say('Thinking…');
  const pre = Object.entries(S.result?.status || {}).filter(([, v]) => v.ok === false).map(([k]) => k);
  const f = selFeature();
  const summary = {
    bodies: (S.result?.bodies || []).map((b) => ({ name: b.name, size_mm: b.bbox.max.map((v, i) => r3(v - b.bbox.min[i])), min: b.bbox.min.map(r3), max: b.bbox.max.map(r3), volume_mm3: Math.round(b.volume), locked: bodyLocked(S.project, b.name) || undefined })),
    errors: Object.entries(S.result?.status || {}).filter(([, v]) => v.ok === false).map(([k, v]) => ({ feature: S.project.features.find((x) => x.id === k)?.name, error: v.error })),
    param_values: S.result?.params,
  };
  try {
    const out = await assist({
      cfg: S.cfg, history: S.chat, prompt, project: S.project, summary,
      selection: { focus: focusForAI(S.focus, S.project), selected_feature: f ? f.id : null, selected_body: S.selBody, picked: S.pick ? { point: S.pick.point.map(r2), normal_axis: axisOf(S.pick.normal), body: S.pick.body } : null },
      tools: agentTools(),
      afterApply: (r) => {
        if (usesOcct(r.project)) return r; // the B-rep build is async in a worker; the result is checked after it is applied
        const res = build(r.project, wasm);
        const newBad = Object.entries(res.status).filter(([k, v]) => v.ok === false && !pre.includes(k));
        const msg = newBad.map(([k, v]) => `"${r.project.features.find((x) => x.id === k)?.name}": ${v.error}`).join('; ');
        res.dispose();
        if (newBad.length) throw new Error('Build errors after applying: ' + msg);
        return r;
      },
    });
    S.chat.push({ role: 'user', content: 'REQUEST: ' + prompt }, { role: 'assistant', content: out.assistantText });
    S.chat = S.chat.slice(-8);
    if (out.res.log.length) { commit(out.res.project); blip(980); }
    const undoBtn = out.res.log.length ? h('button', { class: 'lnk', onclick: () => { undo(); say('Undone.'); } }, 'Undo') : null;
    const want = ['thermal', 'airflow', 'structural'].includes(out.plan.run) ? out.plan.run : null;
    say((out.plan.explanation || 'Done.') + (want ? ` Running ${want === 'thermal' ? 'the heat' : want} analysis…` : ''), h('div', { class: 'log' }, out.res.log.map((l) => h('code', {}, l)), undoBtn, out.res.log.some((l) => /enclosure/.test(l)) ? nextStrip() : null));
    inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt();
    const guarded = out.res.log.some((l) => /enclosure/.test(l)) && Object.values(S.project.assets || {}).some((a) => a && a.kind === 'assembly');
    if (guarded) await designGuard();
    const kf = guarded ? kernelNote(S) : null; // the kernel could not build it: say so, the ops stay undoable
    if (kf) say('✕ ' + kf, h('div', { class: 'log' }, h('button', { class: 'lnk', onclick: () => { undo(); say('Undone.'); } }, 'Undo')));
    else if (want) { await rebuildDone(); await openAnalysis(want, { run: true }); }
  } catch (e) { say('✕ ' + (e.name === 'AbortError' ? 'cancelled' : e.message)); blip(150, 0.15); }
  S.busy = false; document.body.classList.remove('thinking');
}

function setTheme(t) { S.theme = t; document.body.classList.toggle('light', t === 'light'); view.setTheme(t); statusBarFor(t); store.set('theme', t); if (panes) setTimeout(() => panes.theme(), 0); }

// ───────────────────────── boot ─────────────────────────
async function boot() {
  wasm = await Module({ wasmBinary: wasmBin }); wasm.setup();
  view = createView($('#vp'), { onPick, getOpenings: () => openingPickBoxes(S.project), isPicking: () => !!S.focusPick, onContext, onProbe: (p) => extUi && extUi.showProbe(p), onHover, tapMeasures: () => S.mode === 'measure', onCamera: (c) => { hoverCam = c.name; chromeEnv.onCamera && chromeEnv.onCamera(c); } });
  buildToggles();
  let proj = null;
  try { const saved = store.get('project'); proj = saved ? JSON.parse(saved) : null; } catch (_) {}
  S.project = proj && proj.features ? migrate(proj) : new URLSearchParams(location.search).get('start') === 'box' ? wizardProject({ name: 'Enclosure' }) : starterProject(); // ?start=box opens the old box and lid (tests)
  S.project.bodies = S.project.bodies || {};
  if (S.project.settings && S.project.settings.units) setUnits(S.project.settings.units); // a project saved with units opens in them
  let saw = false;
  try { const c = JSON.parse(store.get('cfg') || 'null'); if (c) { S.cfg = { ...S.cfg, ...c }; saw = true; } } catch (_) {}
  if (!saw && window.claude) hostedSample().then((s) => { if (s && !S.cfg.key) S.cfg.provider = 'claude'; });

  $('#pname').addEventListener('change', (e) => { const np = clone(S.project); np.name = e.target.value || 'Untitled'; commit(np); });
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#new').onclick = openWizard; $('#wclose').onclick = () => $('#wizard').close();
  const modelsUi = mountModels({ h, $, S, say, blip, applyCfg: (c) => { S.cfg = { ...S.cfg, ...c }; store.set('cfg', JSON.stringify({ ...S.cfg, key: '' })); if ($('#settings').open) fillAi(); ux && ux.refresh(); noKeyLine && noKeyLine.refresh(); } });
  $('#s-keys').onclick = () => chromeEnv.openShortcuts();
  $('#s-models').onclick = () => modelsUi.open(); $('#modelsclose').onclick = () => $('#modelsdlg').close();
  $('#gear').onclick = openSettings; $('#sclose').onclick = () => { saveSettings(); $('#settings').close(); };
  $('#s-provider').addEventListener('change', () => { keyLabel(); const d = PROVIDERS[$('#s-provider').value]; if (!$('#s-model').dataset.touched) $('#s-model').value = d.model; if (!$('#s-base').dataset.touched) $('#s-base').value = ''; $('#s-key-st').textContent = ''; $('#s-key-st').className = ''; });
  $('#s-base').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  $('#s-eye').onclick = () => { const k = $('#s-key'), show = k.type === 'password'; k.type = show ? 'text' : 'password'; $('#s-eye').textContent = show ? 'Hide' : 'Show'; $('#s-eye').setAttribute('aria-pressed', String(show)); $('#s-eye').setAttribute('aria-label', show ? 'Hide key' : 'Show key'); };
  $('#s-test').onclick = testKeyNow;
  $('#s-key').addEventListener('input', () => { $('#s-key-st').textContent = ''; $('#s-key-st').className = ''; });
  $('#theme').onclick = (e) => { const to = S.theme === 'light' ? 'dark' : 'light'; rippleTheme(() => setTheme(to), originOf(e.currentTarget || $('#theme'), innerWidth, innerHeight)); blip(620); }; // the new theme spreads from the button like a ripple (src/theme-ripple.js)
  $('#s-model').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  $('#kernel').onchange = (e) => { const np = clone(S.project); np.settings.kernel = e.target.value; commit(np); blip(640); };
  const template = async (t) => {
    if (!await confirmReplace('New from template')) return;
    if (t === 'pi-zero-2w') { const p = piZeroProject(); S.fitted = false; S.sel = null; S.selBody = null; commit(p); showSheet(matchMedia('(max-width:899px)').matches ? 'none' : 'check'); blip(980); say('Pi Zero 2 W enclosure loaded. Outline, holes and ports are from the official drawing; heights are assumed (templates/pi-zero-2w/SOURCE.md). The first build loads the B-rep kernel once.', undefined, { passive: true }); }
    if (t === 'pcb-enclosure') { const p = pcbEnclosureProject(); S.fitted = false; S.sel = null; S.selBody = null; commit(p); showSheet(matchMedia('(max-width:899px)').matches ? 'none' : 'check'); blip(980); say('PCB enclosure template: an invented demo board on the OCCT kernel. The first build loads the B-rep kernel (once).', undefined, { passive: true }); }
  };
  const pickFile = mountBoardImport($('#file'), {
    hint: $('#impasm small'),
    onFile: (file, kind) => {
      if (kind) S.asmPending = kind === 'assembly';
      return doImport(file);
    },
    onIdf: async (data) => {
      const previous = S.project;
      const starter = !S.undo.length || (!previous.features.length && !Object.keys(previous.assets || {}).length);
      if (!starter && !(await confirmReplace('Import PCB assembly', [`Open the IDF board ${data.name}`]))) return;
      const id = 'asm-idf-' + Date.now().toString(36);
      const { project, asset, preview } = await buildIdfProject(data, wasm, id);
      if (S.project !== previous) throw new Error('The project changed during import. Select the IDF pair again.');
      S.asmReplace = null; S.asmSel = null; S.sel = null; S.selBody = null; S.fitted = false;
      previewCache.put(id, asset, preview);
      commit(project);
      const mounts = data.holes.filter((hole) => hole.mounting && !hole.panel).length;
      const routing = data.keepouts.some(({ kind }) => kind !== 'PLACE_KEEPOUT') ? ' Routing and via keep-outs are saved as board data.' : '';
      const notes = data.omitted.length ? ` Skipped IDF sections: ${data.omitted.join(', ')}.` : '';
      say(`Read IDF board ${asset.name} with ${mounts} mounting ${mounts === 1 ? 'hole' : 'holes'}. Ask for an enclosure, or press design.${routing}${notes}`);
      showSheet('layers');
    },
    onError: (error) => say(String(error.message || error)),
  });
  const openKernel = () => { renderKState(); $('#kerneldlg').showModal(); }; $('#kclose').onclick = () => $('#kerneldlg').close();
  document.querySelectorAll('#kerneldlg .kcard').forEach((c) => { c.onclick = () => { const sel = $('#kernel'); if (sel.value !== c.dataset.k) { sel.value = c.dataset.k; sel.dispatchEvent(new Event('change')); } }; });
  // One typed feature added from a tool menu (Draw: organic shapes, packages; Modify: operations on the selection).
  const addType = (t, over = {}) => {
    if (organicAdd(t, { S, clone, commit, defaultFeature, applyOps, say, blip, showSheet, bodies: S.result?.bodies.map((b) => b.name) || [], bodyLocked, h })) return; // ORGANIC
    const bodies = S.result?.bodies.map((b) => b.name) || [];
    const target = S.selBody && !bodyLocked(S.project, S.selBody) ? S.selBody : bodies.find((b) => !bodyLocked(S.project, b)) || 'Body';
    const np = clone(S.project);
    const f = defaultFeature(t, { ...(t === 'sketch' ? {} : { body: target }), ...addDefaults(t, S.project, bodies, target), ...over }); if (S.pick && 'pos' in f) f.pos = S.pick.point.map(r2);
    if (S.pick && t === 'fillet') { f.edges = 'point'; f.at = S.pick.point.map((v) => String(r2(v))); } // a point picked on the model chooses the edge
    np.features.push(f); S.sel = f.id; commit(np); blip(900); showSheet('insp');
  };
  const exp = $('#expm');
  $('#exp').onclick = (e) => {
    e.stopPropagation(); exp.textContent = '';
    const item = (t, fn) => exp.append(h('button', { class: 'mi', onclick: () => { exp.hidden = true; fn(); } }, t));
    item('STEP', () => doExport('step')); item('STL (all bodies)', () => doExport('stl'));
    S.result.bodies.forEach((b) => item(`STL — ${b.name}`, () => doExport('stl', b.name)));
    item('OBJ', () => doExport('obj')); item('3MF (print plate)', () => exportsFor().threeMF()); item('Report (.html)', () => exportsFor().report()); item('Project (.json)', () => doExport('json'));
    if (matchMedia('(max-width:899px)').matches) { $('#hsec').classList.remove('open'); togglePop(exp, $('#hmore'), 'below'); return; } // phone: the "..." menu closes first and the list opens under its button, never on top of it
    const open = exp.hidden; closePops(); exp.hidden = !open;
  };
  // the click that ends a long-press must not close the menu it just opened
  document.addEventListener('click', () => { exp.hidden = true; if (performance.now() - (S.ctxAt || 0) > 600) $('#ctxmenu').hidden = true; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') exp.hidden = true; }); // Escape closes the desktop Export list, so the next click on Export opens it (it used to toggle it closed)
  addEventListener('wheel', () => { $('#ctxmenu').hidden = true; }, { passive: true });
  $('#send').onclick = sendPrompt;
  document.querySelectorAll('[data-pane]').forEach((b) => b.onclick = () => { if (pageOf(b.dataset.pane) !== 'design') showSheet(b.dataset.pane); else { S.pane = b.dataset.pane; renderPanes(); } blip(700); });
  document.querySelectorAll('[data-gz]').forEach((b) => b.onclick = () => setGizmo(b.dataset.gz));
  $('#edges').onclick = (e) => { view.setEdges(e.currentTarget.checked); blip(620); };
  document.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => setMode(b.dataset.mode));
  document.querySelectorAll('.ptabs [data-sec]').forEach((b) => b.onclick = () => { showSheet(b.dataset.sec); blip(740); }); // the phone's panel strip: Inspect (More has its own menu)
  document.querySelectorAll('#moremenu [data-sec]').forEach((b) => b.addEventListener('click', () => { showSheet(b.dataset.sec); blip(740); }));
  const mountChromeNow = () => {
    chromeEnv = { S, askFocus, view, h, blip, store, setMode, openKernel, template, pickFile, send: sendPrompt, centre: () => { if (!runAction('frame')) view.fit(); }, setView: (n) => { view.setView(n); blip(620); } };
    chromeEnv.viewkit = window.__vk = mountViewKit({ $, setView: (n) => { view.setView(n); blip(620); }, home: () => { view.setView('iso'); blip(620); } });
    chrome = mountChrome(chromeEnv);
    statusBar = mountStatusBar({ $, h, blip, S, store, setSound, soundOn: () => soundOn, onUnitsChange: () => { if (S.result) { renderPanes(); renderInspector(); renderStats(); } } });
    view.emitCamera();
  };
  // Shortcuts are data (src/shortcuts.js): the key map maps a key press to a command id, these are the handlers. A handler returns false when it did nothing.
  const click = (sel) => () => { const el = $(sel); if (!el) return false; el.click(); };
  const act = (id, fallback) => () => runAction(id) || (fallback ? (fallback(), true) : false);
  keymap.handle({
    undo: () => { undo(); }, redo: () => { redo(); },
    dup: act('dup'), copy: act('copy'), paste: act('paste'), del: act('del'),
    move: act('move', () => setGizmo('translate')), rotate: act('rotate', () => setGizmo('rotate')),
    hide: act('hide'), lock: act('lock'), solo: act('solo'),
    frame: act('frame', () => view.fit()), fit: () => { view.fit(); },
    deselect: () => { if (tools && tools.cancel()) return; $('#ctxmenu').hidden = true; if (S.mode === 'measure') clearMeasure(); S.sel = null; S.selBody = null; S.multi = new Set(); refreshSel(); },
    ...Object.fromEntries(VIEWS.map((v) => ['v-' + v.id, () => chromeEnv.setView(v.id)])),
    't-feature': () => tools.openMenu('feature'), 't-draw': () => tools.openMenu('draw'), 't-modify': () => tools.openMenu('modify'),
    'tool-hole': () => tools.arm('hole'), 'tool-rect-hole': () => tools.arm('rect_hole'), 'tool-slot': () => tools.arm('slot_hole'), 'tool-boss': () => tools.arm('standoff'), 'tool-box': () => tools.arm('box'), 'tool-sphere': () => tools.arm('sphere'),
    'm-orbit': () => setMode('orbit'), 'm-measure': () => setMode('measure'), proj: () => chromeEnv.toggleProj(), section: () => chromeEnv.toggleSection(),
    overlays: click('#layers-btn'), snap: click('[data-gz="snap"]'), grid: click('#gridtog'), edges: click('#edges'),
    'a-analysis': click('#t-an'), 'a-design': click('#pt-design'), 'a-loops': click('#pt-loops'), 'pop-design': () => popout.toggle('design', { focus: true }) || undefined, 'pop-loops': () => popout.toggle('loops', { focus: true }) || undefined, 'pop-analysis': () => popout.toggle('analysis', { focus: true }) || undefined, export: click('#exp'), settings: click('#gear'), theme: click('#theme'),
    shortcuts: () => { chromeEnv.openShortcuts(); },
  });
  addEventListener('keydown', (e) => {
    const t = e.target; if (t && ((t.matches && t.matches('input,select,textarea')) || t.isContentEditable)) return; // never while typing in a field
    if (keymap.capturing) return; // never while the Shortcuts dialog is listening for a new key
    if ([...document.querySelectorAll('dialog[open]')].some((d) => d.matches(':modal'))) return;
    const id = keymap.match(e); if (!id) return;
    if (keymap.run(id, e)) e.preventDefault();
  });
  { const st = document.createElement('style'); st.textContent = organicStyle(); document.head.append(st); } // ORGANIC
  tools = mountTools({ S, view, h, $, blip, say, noHover, infoFor, addType, setGizmo, bodyLocked, applyOps, commit, showSheet }); window.__tools = tools;

  // ───── extension host
  registry = new ExtRegistry({ store: typeof indexedDB !== 'undefined' ? idbStore() : memoryStore() });
  await registry.init().catch((e) => console.error('extensions:', e));
  const userStore = { get: (k) => { try { return JSON.parse(localStorage.getItem('af.ext.' + k)); } catch (_) { return undefined; } }, set: (k, v) => { try { localStorage.setItem('af.ext.' + k, JSON.stringify(v)); } catch (_) {} } };
  const api = new ExtApi({
    getProject: () => S.project, getBuild: () => S.result, isEnabled: (id) => enabledIn(S.project, id), userStore,
    commitOps: async (ops, { extId }) => { const r = applyOps(S.project, ops, { actor: 'ext', extId }); commit(r.project); return { log: r.log }; },
    brep: async (name) => {
      if (S.result?.kernel !== 'occt') throw new ExtError('E_UNAVAILABLE', 'B-rep access needs the OCCT kernel (switch the kernel in the header)');
      return new Uint8Array(await (await S.result.stepBlob([name])).arrayBuffer());
    },
    onOverlay: (e, i, o) => extUi.setOverlay(e, i, o), onPane: (m) => extUi.onPane(m),
    getRunner: () => { const r = extUi.runner.get(); return r.url ? r : null },
    remoteConsent: (info) => (analyzeUi ? analyzeUi.requestConsent(info) : false),
    gpuInfo: async () => {
      if (!navigator.gpu) return { available: false };
      try { const a = await navigator.gpu.requestAdapter(); if (!a) return { available: false }; const i = a.info || {}; return { available: true, adapter: [i.vendor, i.architecture, i.device].filter(Boolean).join(' ') || 'unknown', limits: { maxBufferSize: a.limits.maxBufferSize, maxStorageBufferBindingSize: a.limits.maxStorageBufferBindingSize } }; } catch (_) { return { available: false }; }
    },
  });
  extHost = new ExtHost({ createWorker: browserWorkerFactory, api });
  const runnerClient = createRunnerClient({ getRunner: () => { const r = extUi.runner.get(); return r.url ? r : null; } });
  analysisRunner = createAnalysisRunner({ registry, host: extHost, cache: createResultCache({ store: typeof indexedDB !== 'undefined' ? idbResultStore() : memResultStore() }) });
  resolver = createResolver({ registry, host: extHost, analysis: analysisRunner });
  const themeNow = () => { const cs = getComputedStyle(document.body); return { ink: cs.getPropertyValue('--ink').trim(), dim: cs.getPropertyValue('--dim').trim(), acc: cs.getPropertyValue('--acc').trim(), dark: S.theme !== 'light' }; };
  panes = createPaneHost({ host: extHost, getPkg: (id) => registry.get(id), getTheme: themeNow });
  extUi = mountExtensions({ client: runnerClient, h, $, tip: tipToggle, S, registry, host: extHost, resolver, panes, view, say, blip, setExtension, rebuild: scheduleRebuild, showSheet, renderPanes, refreshAddMenu });
  // the pop-out windows (src/popout.js): the page tabs are MODEL, LOOPS, ANALYSIS; an unselected tab dragged out becomes a window holding that page
  { const home = { p: null, next: null };
    popout = mountPopout({ S, $, h, store, view, blip, onChange: (p) => { if (pageTabs) pageTabs.paint(); if (p === 'analysis' || p === 'loops') renderPanes(); },
      adapters: {
        loops: { enter: (body) => loopsPage && loopsPage.host(body), leave: () => loopsPage && loopsPage.host(null) },
        analysis: { enter: (body) => { const ap = $('#p-analyze'); if (!home.p) { home.p = ap.parentNode; home.next = ap.nextSibling; } body.append(ap); ap.hidden = false; },
          leave: () => { const ap = $('#p-analyze'); if (home.p) { home.p.insertBefore(ap, home.next && home.next.parentNode === home.p ? home.next : null); home.p = null; } ap.hidden = S.pane !== 'analyze'; } },
      } }); }
  pageTabs = mountPageTabs({ S, $, blip, showSheet, getAnalyze: () => analyzeUi, onPage: () => loopsPage && loopsPage.sync(), pop: popout });
  analyzeUi = mountAnalyze({ openAnalysis, ensureBuiltin, dropUndo, noEnclosure, needEnclosure, h, $, S, view, closeSheet: () => { if (matchMedia('(max-width:899px)').matches) showSheet('none'); }, tip: tipToggle, say, blip, runner: analysisRunner, extUi, client: runnerClient, snapshot: () => view.snapshot(), download,
    afterRun: (r, d) => afterRunStrip({ h, project: S.project, result: r, kind: d && /thermal-3d/.test(d.item.id) ? 'thermal3d' : d && /thermal/.test(d.item.id) ? 'thermal' : d && /airflow/.test(d.item.id) ? 'airflow' : 'other', act: nextAct }),
    lastChange: () => S.undoL[S.undoL.length - 1] || null,
    // the per-flag history (A6e): a run the user started is recorded as a typed op WITHOUT an undo step or a rebuild of its own (it is part of the document, saved with it, and an undo restores the document as it was)
    recordRisk: (ops) => { S.project = applyOps(S.project, ops, { actor: 'user' }).project; const j = JSON.stringify(S.project); if (j.length < 4e6) store.set('project', j); return true; },
    commitOps: (ops) => { try { commit(applyOps(S.project, ops, { actor: 'user' }).project); return true; } catch (e) { say(String(e.message || e)); blip(200, 0.08); return false; } } });
  registry.subscribe(() => { resolver.clear(); });

  setTheme(S.theme);
  const loopAct = createActivity(store);
  loopPane = mountLoopPane({ act: loopAct, library: createLibrary(store), download, h, $, root: $('#p-loop'), getProject: () => S.project, getCfg: () => S.cfg, getWasm: () => wasm, getOcct, getExt: () => resolver, getRiskEntries: () => (resolver && S.result ? resolver.analysisFlags(S.project, S.result) : []), getImages: loopImages, commit, undo: async () => { if (await confirmDialog({ title: 'Revert loop result', confirmLabel: 'Revert', lose: [`The applied loop result: ${S.undoL[S.undoL.length - 1] || 'the last change'}`], note: 'It goes back to the project as it was before the loop applied it.' })) undo(); }, say, blip, needsKey, noModel, openSettings });
  // Loops page: the model window shows one outcome at a time. A preview is built from the outcome's project WITHOUT touching the document (S.project, undo stack,
  // S.result stay as they are); restore() puts the current model back. The B-rep kernel and extension features build in a worker, so those outcomes show a summary only.
  const loopPreview = (() => {
    let prev = null;
    const mesh = (p) => !usesOcct(p) && !hasExtFeatures(p);
    const summarize = (p, r) => {
      const own = !r; if (own) r = runBuild(p);
      try {
        const c = runChecks(p, r), bs = c.metrics.bodies || [], d = [0, 1, 2].map((i) => Math.max(...r.bodies.map((b) => b.bbox.max[i])) - Math.min(...r.bodies.map((b) => b.bbox.min[i])));
        const vol = bs.reduce((a, b) => a + b.volume_mm3, 0), dens = p.settings.density || 1.24, ok = c.checks.filter((x) => x.pass).length;
        return { size: r.bodies.length ? d.map((v) => Math.round(v * 10) / 10).join(' × ') + ' mm' : 'empty', mass: '~' + Math.round(vol / 1000 * dens * 10) / 10 + ' g at an assumed ' + dens + ' g/cm³', checks: `${ok}/${c.checks.length} pass` };
      } catch (e) { return { size: 'n/a', mass: 'n/a', checks: 'n/a' }; } finally { if (own && r.dispose) r.dispose(); }
    };
    return {
      summarize: (p) => (mesh(p) ? summarize(p) : { size: 'n/a', mass: 'n/a', checks: 'n/a' }),
      show(p) {
        if (!mesh(p)) { this.restore(); return { unsupported: 'B-rep and extension outcomes build in a worker. Summary only.', summary: null }; }
        const r = runBuild(p); view.setResult(r, meta()); if (prev) prev.dispose && prev.dispose(); prev = r;
        return { summary: summarize(p, r) };
      },
      restore() { if (!prev) return; if (S.result) view.setResult(S.result, meta()); prev.dispose && prev.dispose(); prev = null; },
    };
  })();
  loopsPage = mountLoopsPage({ S, $, h, store, pop: popout, pane: loopPane, act: loopAct, preview: loopPreview, hist: () => (loopPane.library ? loopPane.library.history() : []), say, blip });
  loopsPage.sync();
  layersPanel = createLayersPanel({ h, S, $, blip, say, tip: tipToggle, typeOf, refreshSel, showSheet, openMenu: openRowMenu, moveFeature, renameFeature, renameBody, setFeatureFlag, setBodyFlag, bulk,
    extName: (f) => projectEntry(S.project, f.ext)?.name || f.ext || 'extension', renderPcb: (box) => renderPcbSection(box, { h, S, commit, blip, say, view, tip: tipToggle, syncAssemblies, renderPanes, nextStrip, undo, updateGizmo, showSheet,
      design: (id, opts) => { const go = () => { try { const r = applyOps(S.project, [{ op: 'design_enclosure', asset: id, ...opts }], { actor: 'user' }); S.fitted = false; commit(r.project); blip(980); say('Designed a fitted enclosure. The first build loads the B-rep kernel (once).', h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l.replace(/^~ /, ''))), h('button', { class: 'lnk', onclick: () => { undo(); say('Undone.'); } }, 'Undo'), nextStrip())); designGuard(); } catch (e) { say('✕ ' + e.message); blip(200, 0.08); } };
        if (matchMedia('(max-width:899px)').matches) { showSheet('none'); requestAnimationFrame(() => setTimeout(go, 0)); } else go(); /* on a phone the sheet would hide the result and the next steps: it closes at the press, the work starts after the next paint, however long it takes */ },
      reimport: (id) => { S.asmReplace = id; chromeEnv.pickFile ? chromeEnv.pickFile('assembly') : null; } }) });
  askFocus = mountAskFocus({ S, $, say, blip, fold: () => { if (chromeEnv && chromeEnv.foldAsk) chromeEnv.foldAsk(); }, mark: (pts) => view.setMarks(pts), run: (t) => { if (S.busy) return; S.focusChip = true; $('#ask').value = t; sendPrompt(); } });
  replyCard = mountReplyCard({ S, h, $, gate: buildGate, send: (t) => { $('#ask').value = t; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); sendPrompt(); }, pickPart: () => { chromeEnv.openAsk && chromeEnv.openAsk(); const pk = $('#pf-pick'); if (pk && pk.getAttribute('aria-pressed') !== 'true') pk.click(); }, undo, more: () => openPicker(), after: () => afterEditStrip({ h, act: nextAct, hasEnclosure: S.project.features.some((f) => f.type === 'enclosure') }) });
  ux2 = mountUx2({ S, $, h, store, closeSheet: () => showSheet('none') });
  ux = mountUx({ S, $, h, noModel: () => noModel(S.cfg), view, closeSheet: () => showSheet('none'), openSettings, aiLabel: () => PROV_NAME[S.cfg.provider] || S.cfg.provider });
  noKeyLine = mountNoKeyLine({ S, $, h, noModel: () => noModel(S.cfg), openSettings });
  mountHintRow({ $, nokey: noKeyLine });
  mountChromeNow();
  offlineUi = mountOffline({ $, h, setIcon, setTip, togglePop, blip, tip: tipToggle, native: nativePlatform() });
  viewportFx = mountViewport({ $ });
  mountVignette(); mountPanelStyle(); mountAlign(); // last, so its id-weighted rules settle the panel and popover
  renderTop(); renderKState(); rebuild(); showSheet(matchMedia('(max-width:899px)').matches ? 'none' : 'layers'); pageTabs.restore();
  starterHint();
  window.__af = { popout, updateGizmo, refreshSel, infoFor, exportsFor, loopImages, get offline() { return offlineUi; }, replyCard, buildGate, ux, get loops() { return { library: loopPane && loopPane.library, canvas: loopPane && loopPane.canvas }; }, viewport: { setKeyboard: (px) => viewportFx.setKeyboard(px) }, openAnalysis, analyze: analyzeUi, S, ext: { registry, host: extHost, resolver, panes, ui: extUi }, rebuild, applyOps, commit, build: () => build(S.project, wasm), view, doExport, toSTEP, writeDelta, getOcct, runCard };
  document.body.classList.add('ready'); readyNative();
}
boot().catch((e) => { console.error(e); document.body.append(h('pre', { class: 'fatal' }, 'Failed to start: ' + e.message)); });
