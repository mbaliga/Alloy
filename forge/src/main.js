import { fileName } from '../../packages/core/src/file-name.js';
import { rippleTheme, originOf } from './theme-ripple.js';
import Module from 'manifold-3d';
import wasmBin from '../node_modules/manifold-3d/manifold.wasm';
import { makeScope, checkSyntax } from '../../packages/core/src/expr.js';
import { renameStep, putStep } from '../../packages/core/src/recipe.js';
import { selectionActions, renderSelBar, openCtxMenu, lockRefusal, soloOf, badParamName, importedBody } from './selbar.js';
import { lockedUsers, paramUses, TYPES, fieldsFor, defaultFeature, emptyProject, wizardProject, WIZARD_DEFAULTS, applyOps, clone, featureLocked, bodyLocked, migrate, usesOcct, typeDef, extTypes } from '../../packages/core/src/model.js';
import { advises, paramLabel, projectSummaryLine } from '../../packages/core/src/labels.js';
import { build } from '../../packages/kernel/src/kernel.js';
import { createView } from './view.js';
import { icon } from './icons.js';
import { mountChrome, buildToggles, setTip, setIcon, closePops, togglePop } from './chrome.js';
import { createLayersPanel } from './layers-panel.js';
import { checkMove } from './layers-tree.js';
import { describeChange } from './describe.js';
import { tipText, keymap, keyLabel as keyName } from './shortcuts.js';
import { VIEWS } from './viewnav.js';
import { createPress } from './taps.js';
import { frameOfProject, sideWord, sideOf } from '../../packages/core/src/sides.js';
import { rememberFace, refreshFaces } from '../../packages/core/src/on-face.js';
import { confirmDialog } from './confirm.js';
import { toSTL, toOBJ, toSTEP, importFile, importAssembly, loadOcct, packAsset, zipOne } from '../../packages/core/src/io.js';
import { b64ToBytes } from '../../packages/core/src/b64.js';
import { closeGaps } from '../../packages/core/src/mesh-repair.js';
import { buildIdfProject, mountBoardImport, readIdfFiles, isIdfFile } from './ecad/idf.js';
import { replaceWithIdf } from './ecad/idf-diff.js';
import { previewCache, ensurePreview, storable } from '../../packages/core/src/assembly.js';
import { readAgain, guessOrient, guessTags, applyGuess } from '../../packages/core/src/assembly-design.js';
import { summaryOf, wrapSentence, recessText, sizeHint } from '../../packages/core/src/device.js';
import { canFlush, flushPlan, recessedTips } from './flush-tips.js';
import { keepEditing } from './keep-edit.js';
import { mountReview } from './review-ui.js'; // the review card after an import: one model call in the background, or the local rules
import { stepModelImport, asksEnclosure, modelToAssembly, assemblyId } from './import-review.js';
import { bedState, bedLabel, bedTitle, dropToBedOps } from '../../packages/core/src/bed.js';
import { containCheck, realRefs } from './device-refs.js';
import { mountAskFocus, focusForAI, focusFromHit, focusFromSelection, selectionKey } from './ask-focus.js';
import { isUndoText, plainLabel as focusPlainLabel, plainPartName } from './local-focus.js';
import { landed, runFocusPrompt, failingRows, reshapes, stepState, afterEdit } from './focus-run.js';
import { openingPickBoxes } from './focus-open.js';
import { describeHit, distanceRows, xyzText } from './measure-hover.js';
import { mountViewport } from './viewport.js';
import { isPlain, unitWord, showValue, readValue, showResult, numberTrouble, paramUnit, newParamUnit, mmHint, showMm, readMm, lengthBox } from './fields.js';
import { wizardProblems, asUsed } from '../../packages/core/src/box-lid.js';
import { unitOf } from '../../packages/core/src/field-units.js';
import { loadUnits, getUnits, keepUnits, openUnits, fmtLen, fmtLens } from './units.js';
import { mountStatusBar } from './statusbar.js';
import { mountViewKit } from './viewkit.js';
import { nativePlatform, saveNative, statusBarFor, readyNative } from '../../packages/core/src/native.js';
import { runChecks } from '../../packages/core/src/checks.js';
import { addDefaults, pickList, pointTable } from './modelling-ui.js'; // F8 modelling tools
import { setCaseField, refitNotes } from './case-fields.js';
import { isHoleType, HOLE_FAMILY, HOLE_LABEL } from '../../packages/core/src/hole-types.js'; // HOLES
import { exportFrame, inFrame, frameText } from '../../packages/core/src/export-frame.js';
import { fieldLabel, fieldTip, groupOf, optionLabel, repeats, typeAbout } from './field-labels.js';
import { nameFields } from './field-names.js'; // what a screen reader calls each field of the Inspector
import { addTurn, turnFrom } from './turns.js';
import { mountTools, FEATURE_ITEMS, centreHit, withWall } from './tools.js'; // the three creation tools: Feature, Draw, Modify
import { organicAdd, organicInspector, organicStyle } from './organic-ui.js'; // ORGANIC
import { createOcctClient } from '../../packages/kernel/src/occt/client.js';
import { createToolRegistry } from './tools/registry.js';
import { pcbEnclosureProject } from '../../packages/core/templates/pcb-enclosure/index.js';
import { piZeroProject } from '../templates/pi-zero-2w/index.js';
import { mountModels } from './models-ui.js';
import { mountOffline } from './offline.js';
import { mountApp, askTapWith, sheet } from './app-ui.js';
import { createWork, partWords } from './work.js';
import { noGraphicsCard } from './no-graphics.js';
import { builtOr, exportList } from './export-list.js';
import { createTabs } from '../../packages/pwa/src/tabs.js';
import { createOwnKeys } from './own-keys.js';
import { notBuilt } from './not-built.js';
import { hasWork } from './replace.js';
import { mountProjects } from './projects-ui.js';
import { createSnapshots } from './snapshots.js';
import { createKeep, createStartGuard } from '../../packages/pwa/src/keep.js';
import { saveFile } from '../../packages/pwa/src/save-file.js';
import { openFilePickers } from '../../packages/pwa/src/platform.js';
import { sketchFeatures, isDraftSketch } from './draft-sketch.js';
import { createBack } from '../../packages/pwa/src/back.js';
import { NEEDS_FILE, friendly, isFetchFailure, kernelNote } from '../../packages/core/src/offline-msg.js';
import { localPlan } from './local-prompt.js';
import { askModel, awayPlan, awayNote, AWAY_TAG } from './model-ask.js';
import { settle, stepsOnly, stepText, compactState, reportParts, levelLabel } from '../../packages/core/src/compact.js';
import { withoutTallest, assumedTallText, chipLabel, nice } from './compact-lever.js';
import { starterProject, ensureStarterPreview, STARTER } from './starter.js';
import { mountStartCard, startEmpty, isEmptyProject, uploadKind, START_ACCEPT, START_COPY } from './start-card.js';
import { renderPcbSection, renderCheckPane, KSTATE } from './pcb-ui.js';
import { partActions, attachPartGizmo } from './parts-panel.js';
import { previewState } from '../../packages/core/src/part-ops.js';
import { mountLoopPane } from './loop-pane.js';
import { createLibrary } from './loop-library.js';
import { resolveField, PROVIDERS, needsKey, noModel, hostedSample, testModel, explainModelError, callModel, currentModel, withTimeLimit } from '../../packages/core/src/ai.js';
import { ExtRegistry, idbStore, memoryStore, enabledIn, projectEntry } from '../../packages/core/src/ext/registry.js';
import { ExtHost, ExtError, browserWorkerFactory } from '../../packages/core/src/ext/host.js';
import { ExtApi, NEEDS_EXACT } from '../../packages/core/src/ext/api.js';
import { createResolver, hasExtFeatures } from '../../packages/core/src/ext/resolve.js';
import { createPaneHost } from './ext/panes.js';
import { mountExtensions } from './ext/ui.js';
import { createAnalysisRunner } from './analysis/runner.js';
import { takeStep } from './undo-steps.js';
import { createRunnerClient } from './analysis/runner-client.js';
import { mountAnalyze } from './analysis/ui.js';
import { syncVents, coveredText } from '../../packages/core/src/vents.js';
import { createBuildGate } from './build-gate.js';
import { mountReplyCard } from './reply-card.js';
import { mountUx } from './ux.js';
import { mountPageTabs, mountAlign, pageOf } from './page-tabs.js';
import { mountExports, renderViews, sampledForBuild } from './export-ui.js';
import { mountLicence } from './licence-ui.js';
import { mountRender, imageSettings } from './render/ui.js';
import { renderEnabled } from './render/flag.js'; // the Render page: AI visualizations of the posed model (an image model the user sets)
import { mountReports } from './reports-page.js';
import { afterRunStrip, afterEditStrip } from './next-steps.js';
import { mountUx2 } from './ux2.js';
import { mountPanelStyle } from './panel-style.js';
import { mountVignette } from './vignette.js';
import { mountLook } from './look.js';
import { isOpen, keepOpen } from './fold.js';
import { mountLoopsPage } from './loops-page.js';
import { mountPopout } from './popout.js';
import { createActivity } from './loop-activity.js';
import { mountNoKeyLine } from './nokey.js';
import { mountHintRow } from './hint-row.js';
import { createResultCache, idbStore as idbResultStore, memoryStore as memResultStore } from './analysis/cache.js';
import { heldTo, lacks, toolGap } from '../../packages/core/src/kernel-tools.js';
import { stepMark, undoLink } from './undo-link.js';
import { forget, otherDocument } from './new-document.js';
import { markOn, spokenName } from './spoken.js';
import { mountTabStrips } from './tab-strip.js';
import { plainReply } from './plain-reply.js';
import { readProjectSettings } from './project-settings.js';
import { CONNECTOR_DEPTH, depthText } from '../../packages/core/src/connector-depth.js';
import { assumedText, densityText, massOf, weightOf } from '../../packages/core/src/weight.js';

const $ = (s, r = document) => r.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  }
  const said = spokenName(tag, attrs, kids); if (said) e.setAttribute('aria-label', said);
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const store = {
  get(k) { try { return localStorage.getItem('af.' + k) ?? localStorage.getItem('sw.' + k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem('af.' + k, v); return true; } catch (_) { return false; } }, // false: no room, or storage is blocked
};
const keep = createKeep({ name: 'alloy-forge' }), tabs = createTabs(store), work = createWork({ store, keep, reduce: storable, tabs, onBehind: () => behind() }), startGuard = createStartGuard(store);

// ── tiny menu blips
let statusBar = null, actx = null, soundOn = store.get('sound') !== '0';
loadUnits();
const setSound = (on) => { soundOn = !!on; store.set('sound', soundOn ? '1' : '0'); const c = $('#s-sound'); if (c) c.checked = soundOn; };
// which fields are lengths, and how they are shown and typed: src/fields.js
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

const press = createPress();
const S = {
  project: null, sel: null, selBody: null, solo: null, result: null, undo: [], redo: [], pick: null, measure: [], mode: 'orbit',
  clip: null, pane: 'layers', undoL: [], redoL: [], gizmo: 'translate', snap: true, theme: store.get('theme') || 'dark',
  card: null, cardTok: 0, kstate: 'idle', asmView: {}, asmSel: null, asmPrev: {}, asmFilter: '',
  cfg: { provider: 'rules', base: '', model: '', key: '' }, chat: [], busy: false,
};
const buildGate = createBuildGate();
let replyCard, ux, ux2, noKeyLine, reviewUi, startCard = null;
let offlineUi, appUi, viewportFx, askFocus, wasm, view, loopPane, layersPanel, chrome, tools = null, chromeEnv = {}, rebuildT = 0, previewT = 0;
let registry, extHost, resolver, panes, extUi, analysisRunner, analyzeUi; // extension host (src/ext): packages, Workers, resolver, pane bridge, UI
const typeOf = (f) => typeDef(f.type) || { label: String(f.type).split('/').pop(), icon: '◇', desc: 'Needs an extension that is not installed. The feature is kept exactly as it is.', missing: true };

// ───────────────────────── project lifecycle ─────────────────────────
const snaps = createSnapshots(), snapshot = () => snaps.pack(S.project);
function commit(np, { quiet = false } = {}) { // quiet: a set-up step the app takes by itself (undo-steps.js)
  try { syncVents(np, S.result); } catch (e) { console.warn('vents', e); } // the list the heat analysis reads follows the vent features (src/vents.js)
  if (np.features && np.features.some((f) => f.type === 'enclosure')) { prewarmHeat(); prewarmParts(); }
  takeStep(S, { quiet, snapshot, label: () => describeChange(S.project, np), trim: (...l) => snaps.trim(...l) });
  try { refreshFaces(np, S.project); } catch (e) { console.warn('faces', e); } // a step moved, turned or copied by hand is on the face it stands on now
  S.project = keepUnits(np); scheduleRebuild(); renderTop(); renderKState(); // the kernel picker follows the document at once, not when its build lands
}
// The per-flag history (project.risk) records analysis runs that really happened, so a design Undo/Redo keeps it: the restored project takes the
// CURRENT log unless the snapshot has a longer one (Undo of "clear risk history"). Limit: Redo of a clear does not clear again.
function carryRisk(restored) { const cur = S.project.risk, was = restored.risk; if (cur && !(was && was.next > cur.next)) restored.risk = cur; return restored; }
function turnTo(p) { if (otherDocument(S.project, p)) S.chat = []; S.project = keepUnits(p); } // back over a New or an Open: the conversation was about the other design
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); S.redoL.push(S.undoL.pop()); turnTo(carryRisk(snaps.unpack(S.undo.pop()))); scheduleRebuild(); renderTop(); blip(440); }
const UNDO = { h, S, undo, say: (...a) => say(...a) }; // what an Undo beside a reply needs (undo-link.js)
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); S.undoL.push(S.redoL.pop()); turnTo(carryRisk(snaps.unpack(S.redo.pop()))); scheduleRebuild(); renderTop(); blip(520); }
function scheduleRebuild() { if (analyzeUi) analyzeUi.invalidate(true); buildGate.start(); clearTimeout(rebuildT); rebuildT = setTimeout(() => rebuild().catch((e) => { console.error(e); buildGate.done(); }), 30); }
const meta = () => {
  const B = S.project.bodies || {};
  return { hidden: new Set(Object.keys(B).filter((k) => B[k].hidden)), solo: soloOf(S), selBody: S.selBody, printVolume: S.project.settings.printVolume, frame: frameOfProject(S.project) };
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
  el.textContent = on ? (S.kstate === 'error' && S.kdetail ? 'Could not build: ' + friendly(S.kdetail) : KSTATE[S.kstate] || '') : '';
  el.title = on ? 'Exact curves build in the background. Their engine, 22 MB, loads once.' : '';
  document.body.classList.toggle('kbusy', on && (S.kstate === 'loading' || S.kstate === 'building'));
  $('#kernel').value = on ? 'occt' : 'manifold';
  const chip = $('#kchip'); if (chip) {
    $('#kname').textContent = on ? 'Exact' : 'Fast'; chip.classList.toggle('brep', on);
    setTip(chip, on ? 'Curves: exact' : 'Curves: fast');
    const stuck = heldTo(S.project, on ? 'manifold' : 'occt'); // the steps the other engine cannot make: its card is off, and the note names them
    document.querySelectorAll('#kerneldlg .kcard').forEach((c) => { const cur = (c.dataset.k === 'occt') === on; c.setAttribute('aria-pressed', String(cur)); c.disabled = !cur && stuck.length > 0; });
    const note = $('#kernel-note'); if (note) note.textContent = stuck.length ? `${stepsNamed(stuck)} ${stuck.length > 1 ? 'need' : 'needs'} ${on ? 'exact' : 'fast'} curves.` : on ? 'Exact curves give round edges and a true STEP file. The engine loads once (22 MB).' : 'Fast curves are the default. Change to exact ones for rounded edges and a true STEP file.';
  }
}
const untouched = () => isEmptyProject(S.project) && S.project.name === 'Untitled';
let toldPart = false; // said once, until it is whole again
const saveWork = async () => {
  const ok = await work.save(S.project, untouched());
  if (work.whole) toldPart = false; else if (!ok && !toldPart) { toldPart = true; say(partWords(work.kept)); }
  return ok;
}, saveChanged = () => work.saveChanged(S.project, untouched());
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
  startGuard.done(); // Forge opened and built: this start is a good one
  // an untouched empty project is not 'the project': the next visit starts empty again by itself, and a saved design is not overwritten by a New that was never used
  saveWork(); // the assembly preview meshes are never in the project (assembly.js cache)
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
  const cc = force || !S.containOn ? null : containCheck(S.prep?.project || S.project, R); // after an assistant turn built around a device, its scorecard keeps the row (a manifold card otherwise runs on demand)
  if (!usesOcct(S.project) && !force && !cc) { S.card = null; if (S.pane === 'check') renderCheck(); return; }
  const tok = ++S.cardTok;
  S.card = { busy: true }; if (S.pane === 'check') renderCheck();
  try {
    let res = R.kernel === 'occt' ? await R.check({}) : runChecks(S.prep?.project || S.project, R);
    if (resolver) res = resolver.mergeChecks(res, await resolver.checkRows(S.project, { build: R, runAnalyses: !!force, budget: { left: 60 } })); // rows from extensions; analyses only run when the user asks (60 s)
    if (R.kernel === 'occt') { const sr = sampledForBuild(S.project, R); if (sr.length) res = { ...res, checks: [...res.checks, ...sr] }; } // advisory rows sampled on the real part meshes (src/sampled-checks.js); the exact rows still decide the verdict
    const ck = cc || (force ? containCheck(S.prep?.project || S.project, R) : null);
    if (ck && !res.checks.some((x) => /^Every kept part is inside/.test(x.label || ''))) res = { ...res, checks: [...res.checks, ck], passed: res.passed && ck.pass, failed: ck.pass ? res.failed : [...(res.failed || []), 'contain'] };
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
/** Why a typed value cannot be read, when it was meant as a sum and not as words; else ''. */
function sumTrouble(text) { const t = String(text).trim(); if (/[a-z]\s+[a-z]/i.test(t) || !/^[\w\s.+\-*/%^(),]+$/.test(t)) return ''; try { checkSyntax(t); makeScope(S.project.params).ev(t); } catch (e) { return String(e.message || e); } return ''; }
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
  if (startCard) startCard.sync(); // the start card follows the project: gone as soon as there is something in it, and it does not come back by itself
  $('#pname').value = S.project.name; $('#pname').title = S.project.name || 'Project name'; // the whole name, when the field is too short for it
  $('#undo').disabled = !S.undo.length; $('#redo').disabled = !S.redo.length;
  setTip($('#undo'), S.undo.length ? `Undo ${S.undoL[S.undoL.length - 1] || 'change'}` : 'Nothing to undo', 'undo');
  setTip($('#redo'), S.redo.length ? `Redo ${S.redoL[S.redoL.length - 1] || 'change'}` : 'Nothing to redo', 'redo');
  // the prompt says what to ask for at this point of the work
  const asm = Object.values(S.project.assets || {}).find((a) => a && a.kind === 'assembly'), enc = S.project.features.some((f) => f.type === 'enclosure');
  const ask = $('#ask');
  if (ask) {
    ask.dataset.base = S.start ? START_COPY.placeholder : asm && !enc ? 'Design around this board…' : asm && enc ? 'Tap a part, or refine…' : 'Tap a part, then say what…';
    if (askFocus) askFocus.render(); else ask.placeholder = ask.dataset.base;
  }
  if (ux) ux.refresh();
}

let pageTabs = null, loopsPage = null, popout = null, renderUi = null, imgSettings = null, reportsUi = null;
// The panel strips: one tab is on, the Inspector's own while its sheet is open on a phone.
function markPanels() {
  const insp = matchMedia('(max-width:899px)').matches && $('#inspsec').classList.contains('show');
  document.querySelectorAll('[data-pane]').forEach((b) => markOn(b, !insp && b.dataset.pane === S.pane));
  document.querySelectorAll('.ptabs [data-sec]').forEach((b) => markOn(b, insp && b.dataset.sec === 'insp'));
}
function renderPanes() {
  markPanels();
  document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.id !== 'p-' + S.pane && !(popout && ((p.id === 'p-analyze' && popout.isOut('analysis')) || (p.id === 'p-loop' && popout.isOut('loops')) || (p.id === 'p-render' && popout.isOut('render')) || (p.id === 'p-reports' && popout.isOut('reports')))); }); // a popped-out tab keeps its pane shown, in its window
  keepEditing($('#left'), () => { layersPanel.render(); renderParams(); renderCheck(); }); // a redraw after a build keeps the field being typed in (src/keep-edit.js)
  if (loopPane) loopPane.refresh();
  if (extUi) { extUi.refreshTabs(); if (S.pane === 'ext') extUi.renderExtPane($('#p-ext')); refreshAddMenu(); }
  if (analyzeUi) { analyzeUi.refreshTabs(); if (S.pane === 'analyze' || (popout && popout.isOut('analysis'))) { const ap = $('#p-analyze'); if (popout && popout.isOut('analysis')) ap.hidden = false; analyzeUi.render(ap); } } // a popped-out Analysis window shows the pane wherever the left panel is
  if (reportsUi && (S.pane === 'reports' || (popout && popout.isOut('reports')))) { const rp = $('#p-reports'); if (popout && popout.isOut('reports')) rp.hidden = false; reportsUi.sync(rp); }
  if (renderUi && (S.pane === 'render' || (popout && popout.isOut('render')))) renderUi.refresh();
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
const usedBodies = () => (S.result && asUsed(S.project, S.result).bodies) || []; // the sizes and weights a question is answered with: a lid drawn above its box is measured shut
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
  if (!enabledIn(S.project, ext)) { setExtension({ op: 'set_extension', id: ext, name: m.name, version: m.version, enabled: true, checks: [] }, { quiet: true }); /* switching an analysis on is not a design change: Undo and Redo keep their steps */ fresh = true; }
  return fresh;
}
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
  addVents: (n) => { const asm = Object.keys(S.project.assets || {}).find((k) => S.project.assets[k] && S.project.assets[k].kind === 'assembly'); if (!asm) return say('No board assembly to add vents to. Point at a part and say "add vents here".'); try { const r = applyOps(S.project, [{ op: 'design_enclosure', asset: asm, vents: n }], { actor: 'user' }); S.fitted = false; S.solo = null; commit(r.project); blip(980); say(`Vents: ${n} slots per row. Run Heat again.`, h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink(UNDO))); } catch (e) { say('✕ ' + String(e.message || e)); } },
  refine: () => refineInLoop(), send: (t) => { $('#ask').value = t; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); sendPrompt(); },
  point: () => startPick(), analyze: (k) => openAnalysis(k, { run: true }), more: () => openPicker(),
};
function nextStrip() {
  const b = (k, t, tip) => h('button', { class: 'chip', type: 'button', 'data-an': k, title: tip, onclick: () => openAnalysis(k, { run: true }) }, t);
  return h('div', { class: 'nextstrip' }, h('span', { class: 'tag' }, 'next'), b('thermal', 'heat', 'Quick heat estimate'), b('airflow', 'airflow', 'Airflow through the vents'),
    b('thermal3d', 'heat 3D', 'Wall and part temperatures; slower than Heat'), b('structural', 'strength', 'Screening drop check'),
    h('button', { class: 'chip', type: 'button', 'data-act': 'refine', title: 'Iterate against the checks', onclick: refineInLoop }, 'Refine loop'));
}
function setExtension(op, how) { const r = applyOps(S.project, [op], { actor: 'user' }); commit(r.project, how); }

// ── Layers panel: the actions behind its rows. Visibility and lock are user flags; reordering is the typed move_feature op.
function setFeatureFlag(f, flag, multi) {
  const np = clone(S.project);
  const ids = multi && multi.size > 1 ? [...multi].filter((k) => k[0] === 'f').map((k) => k.slice(2)) : [f.id];
  const targets = ids.map((id) => np.features.find((x) => x.id === id)).filter(Boolean);
  const want = !f[flag];
  let skipped = 0;
  for (const g of targets) { if (flag === 'suppressed' && featureLocked(S.project, g)) { skipped++; continue; } g[flag] = want; }
  if (skipped === targets.length) return say('Unlock it first.');
  if (flag === 'suppressed') { if (!commitHeld(np)) return; } else commit(np);
  blip(flag === 'locked' ? (want ? 300 : 500) : 360);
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
  if (flag === 'suppressed') { if (!commitHeld(np)) return; } else commit(np);
  blip(360);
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
function renameFeature(id, name) { // what is built from a sketch follows its name
  const np = clone(S.project), f = np.features.find((x) => x.id === id); if (!f) return;
  try { renameStep(np, f, name); } catch (e) { sayNo(e); renderInspector(); return renderPanes(); }
  commit(np); blip(800);
}
const sayNo = (e) => { const m = String(e.message || e); say(m[0].toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.')); blip(150, 0.1); };
/** Commits a change to the steps, unless it would change something locked: then it says so and leaves the document alone. */
function commitHeld(np) { const why = lockRefusal(S.project, np); if (!why) { commit(np); return true; } say(why); blip(150, 0.1); renderInspector(); return false; }
function openRowMenu(x, y) { openCtxMenu($('#ctxmenu'), withImprove(selectionActions(selCtx())), x, y, h); press.opened(); blip(700); }

function renderParams() {
  const box = $('#p-params'); box.textContent = '';
  const vals = S.result?.params || {};
  S.project.params.forEach((p, i) => {
    const v = vals[p.name], pw = paramLabel(p.name), un = paramUnit(S.project, p.name), len = un === 'mm', pl = { ...pw, unit: un, text: un ? `${pw.name}, ${unitWord(un)}` : pw.name }, value = showValue(p.expr, un);
    const free = () => { const by = lockedUsers(S.project, p.name); if (by.length) { say(`${pl.name} also sets the size of ${by.slice(0, 3).map((f) => f.name).join(', ')}, which you locked. Unlock it first.`); blip(150, 0.1); } return !by.length; };
    const inp = h('input', { class: 'pe', value, 'aria-label': pl.text, title: `${pl.text} (variable ${p.name})`, spellcheck: 'false', disabled: !!p.locked,
      onchange: (e) => { if (!free()) { e.target.value = value; return; } fieldInput(e.target, { kind: 'param', name: p.name, unit: un, prev: value, apply: (expr, np) => { const r = applyOps(np, [{ op: 'set_param', name: p.name, expr: String(expr) }], { actor: 'user' }), notes = refitNotes(r.log); for (const k of Object.keys(np)) delete np[k]; Object.assign(np, r.project); if (notes.length) say(notes.join('. ') + '.'); } }); } }); // through the op, so a case whose wall is this parameter is fitted again
    box.append(h('div', { class: 'prow' + (p.locked ? ' locked' : '') },
      h('span', { class: 'pn', title: `${pl.text} (variable ${p.name})` }, pl.text), inp,
      h('span', { class: 'pv' }, isPlain(p.expr) ? '' : Number.isFinite(v) ? '= ' + (pl.unit === 'mm' ? fmtLen(v) : +v.toFixed(3)) : '= ?'),
      ibtn('ra g' + (p.locked ? ' on lk' : ''), p.locked ? 'lock' : 'lock-open', p.locked ? 'Unlock parameter' : 'Lock parameter', null, () => { const np = clone(S.project); np.params[i].locked = !np.params[i].locked; commit(np); blip(400); }),
      ibtn('ra g', 'trash-2', 'Remove parameter', null, async () => {
        if (!free()) return; const uses = paramUses(S.project, p.name);
        if (uses.length && !await confirmDialog({ title: 'Remove parameter', confirmLabel: 'Remove', dontAsk: 'delete', head: `These use ${pl.name} and keep the size they have`, lose: uses.slice(0, 6).map((u) => `"${u.name}"${u.kind === 'param' ? ' (parameter)' : ''}`).concat(uses.length > 6 ? [`and ${uses.length - 6} more`] : []), note: 'You can no longer change them all with one number. Undo brings it back.' })) return;
        try { commit(applyOps(S.project, [{ op: 'remove_param', name: p.name }], { actor: 'user' }).project); blip(200, 0.08); } catch (e) { sayNo(e); }
      }, { disabled: !!p.locked })));
  });
  if (!S.project.params.length) box.append(h('div', { class: 'empty' }, 'A number you name once can set many sizes.'));
  const nn = h('input', { class: 'pn-in', placeholder: 'Name', 'aria-label': 'Name of a new parameter', spellcheck: 'false' });
  const ne = h('input', { class: 'pe', placeholder: 'Value or sum', 'aria-label': 'Value or sum', spellcheck: 'false' });
  const conv = getUnits().len !== 'mm'; let picked = null; // with another unit picked, a new parameter says what its number is
  const nu = conv ? h('select', { class: 'pu', 'aria-label': 'What the number is', title: 'What the number is', onchange: (e) => { picked = e.target.value; } }, [['mm', getUnits().len], ['deg', 'deg'], ['', 'number']].map(([v, t]) => h('option', { value: v }, t))) : null, unitNow = () => (conv ? picked ?? newParamUnit(nn.value) : undefined);
  if (nu) nn.addEventListener('input', () => { nu.value = unitNow(); });
  const add = () => {
    const no = badParamName(S.project, nn.value); if (no || !ne.value.trim()) { if (no) say(no); blip(150, 0.1); return; }
    const name = nn.value, unit = unitNow();
    fieldInput(ne, { kind: 'param', name, unit, isNew: true, apply: (expr, np) => { np.params.push({ name, expr: String(expr).trim(), ...(unit ? { unit } : {}) }); blip(880); } });
  };
  ne.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  box.append(h('div', { class: 'prow add' }, nn, ne, nu, ibtn('ra g', 'plus', 'Add parameter', null, add)));
}

// Every numeric input accepts a number, an expression — or plain words, which the model turns into an expression.
async function fieldInput(input, o) {
  const text = readValue(input.value, o.unit), two = numberTrouble(input.value); if (two) { say(`${two} Nothing changed.`); input.value = o.prev ?? ''; blip(150, 0.1); return; }
  const vec = o.kind === 'vec3';
  if (isExpr(text)) {
    const np = clone(S.project);
    try { o.apply(vec ? null : text, np, text); } catch (e) { say(String(e.message || e)); input.value = o.prev ?? ''; blip(150, 0.1); return; }
    if (snaps.pack(np) === snapshot()) return; // the same value again (a field that loses focus after Enter): not another undo step
    if (commitHeld(np)) { const hint = mmHint(text, o.unit); if (hint) say(hint); } return;
  }
  if (noModel(S.cfg)) { const why = sumTrouble(text); say(why ? `${why}${/[.?!]$/.test(why) ? '' : '.'} Nothing was changed.` : 'That is not a number or a sum. To type values in words, add an AI key in Settings.'); input.value = o.prev ?? ''; return; }
  input.classList.add('nl'); input.disabled = true;
  say('✦ Working out “' + text + '”…');
  try {
    const f = selFeature();
    const out = await withTimeLimit(null, 60000, (signal) => resolveField(S.cfg, {
      field: o.kind === 'param' ? 'parameter ' + o.name : o.field, kind: vec ? 'vec3' : 'num', text,
      feature: o.kind === 'param' ? null : f, params: S.project.params, values: S.result?.params, bodies: (S.result?.bodies || []).map((b) => ({ name: b.name, min: b.bbox.min.map(r3), max: b.bbox.max.map(r3) })),
    }, signal)).catch((e) => { throw Object.assign(e, { fromModel: true }); });
    const np = clone(S.project);
    for (const p of out.new_params) {
      if (badParamName(np, p.name)) continue;
      checkSyntax(String(p.expr)); np.params.push({ name: p.name, expr: String(p.expr) });
    }
    const exprs = vec ? out.exprs.map(String) : [String(out.expr)];
    const sc = makeScope(np.params);
    exprs.forEach((e) => sc.ev(e));
    if (vec) o.applyVec(exprs, np); else o.apply(exprs[0], np);
    if (!commitHeld(np)) { input.classList.remove('nl'); input.disabled = false; return; } blip(980);
    say(`✦ ${o.kind === 'param' ? o.name : o.label || o.field} ← ${exprs.join(', ')}` + (out.new_params.length ? `  (+ ${out.new_params.map((p) => p.name).join(', ')})` : '') + (out.note ? ' · ' + out.note : ''));
  } catch (e) { say('✕ ' + (e.fromModel ? `${explainModelError(S.cfg, e)} Type a number instead.` : String(e.message || e))); input.value = o.prev ?? ''; blip(150, 0.15); }
  input.classList.remove('nl'); input.disabled = false;
}

// A small icon button with a tooltip (title + aria-label) that names the action and, when it has one, its shortcut.
function ibtn(cls, ic, tip, keyId, onclick, extra = {}) {
  const b = h('button', { class: cls, type: 'button', onclick, ...extra }); b.append(icon(ic, 16)); setTip(b, tip, keyId); return b;
}
function tipToggle(text) {
  const tip = h('div', { class: 'tip', hidden: true }, text);
  const btn = h('button', { class: 'i', type: 'button', title: text, 'aria-label': 'More about this', 'aria-expanded': 'false', onclick: (e) => { e.preventDefault(); e.stopPropagation(); tip.hidden = !tip.hidden; btn.setAttribute('aria-expanded', String(!tip.hidden)); } }, 'i');
  return [btn, tip];
}

function renderInspector() { drawInspector(); nameFields($('#insp')); }
function drawInspector() {
  const box = $('#insp'); box.textContent = '';
  const f = selFeature();
  $('#inspsec').classList.toggle('slim', !f && !S.selBody);
  if (!f && S.selBody) return renderBodyInspector(box);
  if (!f) { box.append(h('div', { class: 'empty' }, 'Select a feature or body')); return; }
  const scope = makeScope(S.project.params);
  const T = typeOf(f);
  const lk = featureLocked(S.project, f);
  const refit = (k, v, np) => { const c = setCaseField(np, f.id, k, v); if (!c) return false; for (const key of Object.keys(np)) delete np[key]; Object.assign(np, c.project); if (c.notes.length) say(c.notes.join('. ') + '.'); return true; }; // the wall of a case moves its outside too
  const set = (k, v) => { if (k === 'name') return renameFeature(f.id, v); if (f.type === 'enclosure') { const np = clone(S.project); try { if (refit(k, v, np)) return void commitHeld(np); } catch (e) { say(String(e.message || e)); renderInspector(); return; } } const np = clone(S.project); np.features.find((x) => x.id === f.id)[k] = v; if (k === 'locked') commit(np); else commitHeld(np); };
  const resolved = (e, u) => { try { return isPlain(e) || e === '' ? '' : showResult(scope.ev(e), u); } catch (_) { return '= ?'; } };
  const [ib, it] = tipToggle(typeAbout(f.type, T));
  box.append(h('div', { class: 'ihead' }, h('b', {}, T.label), ib,
    h('span', { class: 'acts' },
      ibtn(f.locked ? 'on' : '', f.locked ? 'lock' : 'lock-open', f.locked ? 'Unlock' : 'Lock', 'lock', () => set('locked', !f.locked)),
      ibtn('', 'chevron-up', 'Move up in history', 'reorder', () => move(-1), { disabled: lk }),
      ibtn('', 'chevron-down', 'Move down in history', 'reorder', () => move(1), { disabled: lk }),
      ibtn('', 'copy', 'Duplicate', 'dup', dup, { disabled: bodyLocked(S.project, f.body) }),
      ibtn('', 'trash-2', 'Delete', 'del', del, { disabled: lk }))), it);
  if (lk) box.append(h('div', { class: 'lockline' }, f.locked ? 'Locked. The AI and the gizmo can’t change it.' : `Body ${f.body} is locked.`));
  if (isHoleType(f.type)) { // hole, rect hole, slot: switch kind in one tap; the sizes come first
    box.append(h('div', { class: 'seg holekind', role: 'group', 'aria-label': 'Kind of hole' }, HOLE_FAMILY.map((k) => h('button', { type: 'button', class: 'chip' + (f.type === k ? ' on' : ''), 'data-kind': k, 'aria-pressed': String(f.type === k), disabled: lk,
      onclick: () => { if (f.type === k) return; try { commit(applyOps(S.project, [{ op: 'retype_feature', id: f.id, type: k }], { actor: 'user' }).project); blip(800); } catch (e) { say(String(e.message || e)); } } }, HOLE_LABEL[k]))));
  }
  const flds = fieldsFor(f.type); let more = null;
  if (isHoleType(f.type)) { const first = ['d', 'w', 'h', 'length', 'width', 'depth', 'rr', 'spin', 'cboreD', 'cboreDepth', 'cskD']; flds.sort((a, b) => (first.includes(a.k) ? first.indexOf(a.k) : 99) - (first.includes(b.k) ? first.indexOf(b.k) : 99)); }
  for (const fd of flds) {
    if (fd.show && !fd.show(f)) continue;
    if (fd.kind === 'json' && T.organic) continue; // ORGANIC: edited by the tables below
    const why = fieldTip(fd, f.type), [tb, tt] = why ? tipToggle(why) : [null, null];
    const un = unitOf(fd, f), uw = unitWord(un);
    const label = h('label', {}, h('span', { class: 'lb' }, fieldLabel(fd, f.type)), uw ? h('span', { class: 'un' }, uw) : null, tb);
    let ctl;
    if (fd.kind === 'enum') ctl = h('select', { disabled: lk, 'data-f': fd.k, onchange: (e) => set(fd.k, e.target.value) }, fd.opts.map((o) => h('option', { value: o, selected: f[fd.k] === o, disabled: f[fd.k] !== o && f.type === 'transform' && fd.k === 'mode' && !!toolGap(S.project, 'transform', o) }, optionLabel(fd.k, o, f.type))));
    else if (fd.kind === 'vec3') {
      ctl = h('div', { class: 'vec' }, [0, 1, 2].map((i) => h('input', { value: showValue(f[fd.k][i], un), spellcheck: 'false', title: resolved(f[fd.k][i], un), disabled: lk, 'data-f': fd.k + i,
        onchange: (e) => fieldInput(e.target, { kind: 'vec3', field: fd.k, label: fieldLabel(fd, f.type), unit: un, prev: showValue(f[fd.k][i], un),
          apply: (_, np, text) => { np.features.find((x) => x.id === f.id)[fd.k][i] = text; },
          applyVec: (ex, np) => { np.features.find((x) => x.id === f.id)[fd.k] = ex; } }) })));
    } else if (fd.kind === 'num') {
      ctl = h('input', { value: showValue(f[fd.k], un), spellcheck: 'false', disabled: lk, 'data-f': fd.k,
        oninput: (e) => { if (!isPlain(e.target.value) || un === 'mm' && getUnits().len !== 'mm') return; const np = clone(S.project), typed = e.target.value.trim(); try { const c = setCaseField(np, f.id, fd.k, typed); if (c) return void preview(c.project); } catch (_) { return; /* half a number, or a wall no case can have: wait for the rest */ } np.features.find((x) => x.id === f.id)[fd.k] = typed; preview(np); }, // typing is live: the part rebuilds as you type, Enter / leaving the field is the one undo step
        onchange: (e) => fieldInput(e.target, { kind: 'num', field: fd.k, label: fieldLabel(fd, f.type), unit: un, prev: showValue(f[fd.k], un), apply: (ex, np) => { if (!refit(fd.k, ex, np)) np.features.find((x) => x.id === f.id)[fd.k] = ex; } }) });
    } else if (fd.kind === 'pts') ctl = pointTable(h, f, lk, (n) => set(fd.k, n), () => (S.project.features.find((x) => x.id === f.id) || f)[fd.k]);
    else if (pickList(fd, f, S.project, S.result)) ctl = h('select', { disabled: lk, 'data-f': fd.k, onchange: (e) => set(fd.k, e.target.value) }, pickList(fd, f, S.project, S.result).map((o) => h('option', { value: o, selected: f[fd.k] === o }, o === '' ? (fd.k === 'to' ? 'The origin' : 'None') : o === '*' ? 'Every body' : o)));
    else ctl = h('input', { value: showValue(f[fd.k], un), spellcheck: 'false', disabled: lk && fd.k !== 'name', 'data-f': fd.k, onchange: (e) => set(fd.k, un ? readValue(e.target.value, un) : e.target.value) });
    const val = fd.kind === 'num' ? h('span', { class: 'rv' }, resolved(f[fd.k], un)) : null;
    const row = h('div', { class: 'fld' + (fd.kind === 'vec3' ? ' v3' : '') }, label, ctl, val, tt);
    if (groupOf(fd.k) !== 'repeat') { box.append(row); continue; }
    if (!more) { // copies of a step are one folded heading, which says what is set
      const now = repeats(f, (v) => { try { return scope.ev(v); } catch (_) { return NaN; } });
      more = h('details', { class: 'fgrp', open: S.openRepeat ?? !!now, ontoggle: (e) => { if (e.target.isConnected) S.openRepeat = e.target.open; } }, h('summary', {}, h('span', { class: 'lb' }, 'Repeat and mirror'), now ? h('span', { class: 'un' }, now) : null, icon('chevron-down', 14))); box.append(more);
    }
    more.append(row);
  }
  if (T.organic) organicInspector(box, f, { h, tipToggle, locked: lk, set, ops: (ops) => { try { commit(applyOps(S.project, ops, { actor: 'user' }).project); } catch (e) { say(String(e.message || e)); renderInspector(); } } }); // ORGANIC
  box.append(h('div', { class: 'hint' }, noModel(S.cfg) ? 'Fields take numbers or sums, such as wall * 2.' : 'Fields take numbers, sums such as wall * 2, or plain words.'));
  const st = S.result?.status?.[f.id];
  const exact = !usesOcct(S.project) && lacks('manifold', f.type, f.mode); // a step the fast curves cannot make: one tap changes the design to exact ones
  if (st && st.ok === false) box.append(h('div', { class: 'errbox' }, st.error, exact ? h('button', { class: 'chip', type: 'button', 'data-act': 'exact', onclick: () => useExact() }, 'Use exact curves') : null));
  if (st && st.warning) box.append(h('div', { class: 'errbox warn' }, st.warning));
  function move(d) { const i = S.project.features.findIndex((x) => x.id === f.id); const j = i + d; if (j < 0 || j >= S.project.features.length) return; moveFeature(f.id, j); }
  function dup() { runAction('dup'); }
  async function del() { if (!await confirmDialog({ title: 'Delete step', dontAsk: 'delete', lose: [`"${f.name}" and its settings`], note: 'Undo brings it back.' })) return; const np = clone(S.project); np.features = np.features.filter((x) => x.id !== f.id); if (commitHeld(np)) { S.sel = null; refreshSel(); blip(200, 0.08); } }
}

/** Changes the design to exact curves, or says which steps keep it from that. */
function useExact() {
  const by = heldTo(S.project, 'occt'); if (by.length) return say(`Exact curves cannot make ${stepsNamed(by)}. Delete or suppress ${by.length > 1 ? 'them' : 'it'} first.`);
  const np = clone(S.project); np.settings.kernel = 'occt'; commit(np); blip(640); say('Changed to exact curves. Undo goes back.');
}
const stepsNamed = (l) => l.slice(0, 2).map((f) => `"${f.name || typeOf(f).label}"`).join(', ') + (l.length > 2 ? ` and ${l.length - 2} more` : '');
function renderBodyInspector(box) {
  const name = S.selBody;
  const b = S.result?.bodies.find((x) => x.name === name) || S.result?.refs.find((x) => x.name === name);
  if (!b) { S.selBody = null; box.append(h('div', { class: 'empty' }, 'Select a feature or body')); return; }
  const m = (S.project.bodies || {})[name] || {};
  const sz = b.bbox.max.map((v, i) => v - b.bbox.min[i]);
  const ctr = b.bbox.max.map((v, i) => r3((v + b.bbox.min[i]) / 2));
  const addF = (type, over) => {
    if (m.locked) return say('Body is locked.');
    const np = clone(S.project); const f = defaultFeature(type, { body: name, ...over }); np.features.push(f); S.sel = f.id; commit(np); blip(900);
  };
  box.append(h('div', { class: 'ihead' }, h('b', {}, b.ghost ? 'Reference' : 'Body'),
    h('span', { class: 'acts' },
      ibtn(m.locked ? 'on' : '', m.locked ? 'lock' : 'lock-open', m.locked ? 'Unlock' : 'Lock', 'lock', () => setBodyMeta(name, { locked: !m.locked })),
      ibtn('', m.hidden ? 'eye-off' : 'eye', m.hidden ? 'Show' : 'Hide', 'hide', () => setBodyMeta(name, { hidden: !m.hidden })))));
  const nameIn = h('input', { value: name, spellcheck: 'false', disabled: !!m.locked || b.ghost, onchange: (e) => renameBody(name, e.target.value.trim()) });
  box.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'Name')), nameIn));
  if (!b.ghost) box.append(h('div', { class: 'fld' }, h('label', {}, h('span', { class: 'lb' }, 'Colour')), h('input', { type: 'color', value: b.color, onchange: (e) => setBodyMeta(name, { color: e.target.value }) })));
  if (!b.ghost) box.append(exportsFor().printField(name, b));
  box.append(h('div', { class: 'facts' },
    h('div', {}, h('span', {}, 'size'), fmtLens(sz, { dec: Math.max(2, getUnits().dec) })),
    h('div', {}, h('span', {}, 'centre'), fmtLens(ctr, { sep: ', ', dec: Math.max(2, getUnits().dec) })),
    b.ghost ? null : h('div', {}, h('span', {}, 'volume'), `${(b.volume / 1000).toFixed(2)} cm³`),
    b.ghost ? null : h('div', {}, h('span', {}, 'weight'), `${massOf(S.project, name, b.volume).toFixed(1)} g (${densityText(S.project, [name])})`),
    h('div', {}, h('span', {}, 'triangles'), String(b.tris))));
  if (!b.ghost) {
    box.append(h('div', { class: 'sub' }, 'Transform'));
    // icon buttons (the word is the tooltip and the accessible name; Show labels in Settings adds it beside the icon)
    const TF = { move: ['move', 'Move'], rotate: ['rotate-3d', 'Rotate'], scale: ['scaling', 'Scale'], shear: ['arrow-right-left', 'Shear'], twist: ['tornado', 'Twist'], taper: ['triangle', 'Taper'], bend: ['spline', 'Bend'] };
    const gapWhy = (md) => (toolGap(S.project, 'transform', md) || {}).why || '';
    const ib = (ic, label, fn, disabled, extra = {}, tip = label) => h('button', { class: 'ib ichip', type: 'button', disabled: !!disabled, title: tip, 'aria-label': tip, onclick: fn, ...extra }, icon(ic, 18), h('span', { class: 'lb' }, label));
    box.append(h('div', { class: 'chips ichips' }, Object.entries(TF).map(([md, [ic, tip]]) =>
      ib(ic, tip, () => addF('transform', { name: md[0].toUpperCase() + md.slice(1) + ' ' + name, mode: md, center: ctr.map(String), ...(md === 'twist' ? { amount: '45' } : md === 'taper' ? { amount: '0.7' } : md === 'bend' ? { amount: '30', axis: sz[0] >= sz[1] ? 'x' : 'y' } : {}) }), m.locked || !!gapWhy(md), { 'data-tf': md }, gapWhy(md) ? `${tip}: ${gapWhy(md).toLowerCase()}` : `${tip} ${name}`))));
    box.append(h('div', { class: 'sub' }, 'Add to body'));
    box.append(h('div', { class: 'chips ichips' },
      ib('circle-dot', 'Hole', () => { const { type, ...f } = FEATURE_ITEMS.find((x) => x.id === 'hole').make(withWall(centreHit('feature', { body: name, bodies: [b], frame: frameOfProject(S.project) }), [b])); addF(type, f); }, m.locked, { 'data-add': 'hole' }, 'Hole: cut a hole at the top centre'),
      ib('cone', 'Boss', () => { const up = sideOf('top', frameOfProject(S.project)), k = 'xyz'.indexOf(up[1]); addF('standoff', { pos: ctr.map((v, i) => String(i === k ? r3(b.bbox.min[i]) : v)), dir: up, op: 'add' }); }, m.locked, { 'data-add': 'boss' }, 'Boss: add a standoff at the bottom centre'),
      ib('split', 'Split', () => addF('split', { axis: 'z', offset: String(ctr[2]), other: name + 'Top' }), m.locked, { 'data-add': 'split' }, 'Split the body in two at its middle'),
      ib('upload', 'Export STL', () => doExport('stl', name), false, { 'data-add': 'export' }, `Export ${name} as STL`)));
  }
}

function renameBody(from, to) {
  if (!to || to === from || to === '*') return renderInspector();
  let r; try { r = applyOps(S.project, [{ op: 'rename_body', body: from, to }], { actor: 'user' }); } // the op reaches the loads, mounts, joints and steps that name the body
  catch (e) { const m = String(e.message || e).split(' — ')[0]; say(m[0].toUpperCase() + m.slice(1) + '.'); blip(200, 0.08); renderInspector(); return renderPanes(); }
  if (S.solo === from) S.solo = to;
  S.selBody = to; commit(r.project); blip(800);
}

/** "Drop to bed": one move transform on the body (a typed op, undoable; a locked body refuses it). */
function dropToBed(name) {
  const b = (S.result && S.result.bodies || []).find((x) => x.name === name); if (!b) return;
  const ops = dropToBedOps(name, b.bbox, S.project.settings.printVolume); if (!ops.length) return;
  try { const r = applyOps(S.project, ops, { actor: 'user' }); commit(r.project); blip(820); say(`Dropped ${name} to the bed.`, h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l)), undoLink(UNDO))); }
  catch (e) { say('✕ ' + String(e.message || e)); blip(200, 0.08); }
}
// The readout is one line, the weight of everything; it unfolds to a row per part. Folded it still says what is wrong (beside the plate, too big, a step that failed).
function renderStats() {
  const R = S.result, box = $('#stats'); if (!R) return;
  const open = isOpen('weight'), had = box.contains(document.activeElement); let wrong = false;
  box.textContent = ''; box.classList.toggle('folded', !open);
  const pv = S.project.settings.printVolume, rows = h('div', { class: 'stb', id: 'stats-rows' }), mass = R.bodies.map((b) => massOf(S.project, b.name, b.volume));
  R.bodies.forEach((b, i) => {
    const sz = b.bbox.max.map((v, k) => v - b.bbox.min[k]);
    const st = b.noPlate ? 'ok' : bedState(b.bbox, pv); // "too big" only when a side is longer than the print volume; under the bed or beside the plate is said as such (src/bed.js)
    const drop = st === 'below' || st === 'off' ? h('button', { class: 'chip', type: 'button', 'data-act': 'drop-to-bed', 'data-body': b.name, title: 'Move it onto the plate', onclick: () => dropToBed(b.name) }, 'Drop to bed') : null;
    if (st !== 'ok') wrong = true;
    rows.append(h('div', { class: 'stat' + (S.selBody === b.name ? ' cur' : '') + (st === 'ok' ? ' fine' : '') }, h('i', { style: `background:${b.color}` }), h('b', { title: b.name }, b.name),
      h('span', { 'data-size': b.name, title: 'Size: width × depth × height' }, fmtLens(sz)),
      h('span', { 'data-weight': b.name }, `${mass[i].toFixed(1)} g`),
      st === 'ok' ? null : h('span', { class: 'warn', 'data-bed': st, title: bedTitle(st, b.bbox, pv) }, bedLabel(st)), drop));
  });
  const guess = assumedText(S.project, R.bodies.map((b) => b.name)); if (guess) rows.append(h('div', { class: 'stnote', 'data-assumed': 'density' }, guess));
  if (R.fatal) rows.append(h('div', { class: 'warn' }, R.fatal));
  const bad = Object.values(R.status).filter((s) => s.ok === false).length;
  if (bad) rows.append(h('div', { class: 'warn' }, `${bad} step${bad > 1 ? 's' : ''} failing`));
  box.classList.toggle('tall', open || wrong || !!R.fatal || bad > 0);
  if (!R.bodies.length) { if (rows.childElementCount) box.append(rows); return; }
  const head = h('button', { class: 'sthead', id: 'stats-fold', type: 'button', 'aria-expanded': String(open), 'aria-controls': 'stats-rows', title: open ? 'Fold sizes and weights' : 'Show sizes and weights', onclick: () => { keepOpen('weight', !open); renderStats(); blip(520, 0.03); } },
    h('span', { class: 'stn' }, R.bodies.length > 1 ? `${R.bodies.length} parts` : 'Weight'), h('span', {}, `${mass.reduce((x, y) => x + y, 0).toFixed(1)} g`));
  box.append(head, rows); if (had) head.focus();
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
  renderSelBar(box, withImprove([...partActions(selCtx()), ...selectionActions(selCtx())]).map((a) => ({ ...a, run: (...x) => { refreshBar.actAt = performance.now(); return a.run(...x); } })), selLabel(), h, () => { S.sel = null; S.selBody = null; if (S.asmSel) { S.asmSel = null; syncAssemblies(false); } refreshSel(); blip(480); });
  // the selection bar and the reply share one row below the middle of the view: a new selection settles the reply (it gives way while settled), src/page-tabs.js
  // a selection act makes a new S.asmSel / S.pick object, so picking the same part again (after a deselect the bar never saw) still counts as new
  const key = box.hidden ? '' : selLabel(), ref = key ? S.asmSel || S.pick || null : null;
  if (key && (key !== refreshBar.key || (ref && ref !== refreshBar.ref)) && replyCard) replyCard.settle();
  refreshBar.key = key; refreshBar.ref = ref;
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
  openCtxMenu($('#ctxmenu'), withImprove(hit && hit.asm ? [] : selectionActions(selCtx()), hit), x, y, h); press.opened(); blip(700);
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
const setFeat = (f, patch) => { const np = clone(S.project); Object.assign(np.features.find((x) => x.id === f.id), patch); if ('locked' in patch) commit(np); else commitHeld(np); };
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
  document.querySelectorAll('[data-gz]').forEach((b) => { if (b.dataset.gz === 'snap') b.checked = S.snap; else markOn(b, b.dataset.gz === S.gizmo); });
  // The gizmo works in every mode: Pick and Measure still take clicks, the gizmo takes drags.
  if (S.gizmo === 'off') { view.detachGizmo(); return gzHint(null); }
  const r = gizmoPlan(f);
  // a row selected by opening its More tray (src/layers-panel.js) is quiet: its lock or hidden reason waits until Move or Rotate is pressed (or another selection)
  const k = S.sel ? 'f:' + S.sel : S.selBody ? 'b:' + S.selBody : '';
  if (S.gzQuiet && S.gzQuiet !== k) S.gzQuiet = '';
  S.gzHeld = !!(r && !r.info && S.gzQuiet);
  gzHint(S.gzHeld ? null : r);
}
const snapOpts = () => (S.snap ? { t: 0.5, r: 15 } : null);
// `live(v)` shows a moved or turned body at its new place at once. It is only used where the exact build is slow (B-rep or extension features): on the mesh
// kernel the drag preview already rebuilds live.
const slowBuild = (p) => usesOcct(p) || hasExtFeatures(p);
const gizmoCbs = (apply, after, live) => ({
  change: (v) => { const p = apply(v, clone(S.project)); preview(p); if (live && slowBuild(p)) live(v); },
  end: (v) => { clearTimeout(previewT); const p = apply(v, clone(S.project)); if (!commitHeld(p)) { scheduleRebuild(); updateGizmo(); return; } if (live && slowBuild(p)) live(v); blip(820); if (after) after(v); updateGizmo(); }, // the gizmo is re-based on what was just written, so a second drag before the build lands adds to the first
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
  }, null, (v) => view.setBodyPreview(f.body, { rot: turnFrom(ang0, v.rot), centre: ctr })));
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
        try { const sum = addTurn(last.angles, last.angles.map(sc.ev), v.rot, writeDelta); if (sum) { last.angles = sum; return p; } } catch (_) {}
      }
      p.features.push(defaultFeature('transform', { id: newId, name: 'Rotate ' + name, body: name, mode: 'rotate', center: c0.map(String), angles: v.rot.map((x) => String(r3(x))) }));
    }
    return p;
  }, (v) => { predicted = { key: 'body:' + name, c: mode === 'translate' ? v.pos.map(r3) : c0 }; },
  (v) => view.setBodyPreview(name, mode === 'translate' ? { dpos: sub3(v.pos, base) } : { rot: v.rot.map(r3), centre: c0 })));
  return note ? { why: note, info: true } : null;
}
function setGizmo(m) {
  if (m === 'snap') S.snap = !S.snap;
  else if (S.gzQuiet && S.gzHeld && m !== 'off') { S.gzQuiet = ''; S.gizmo = m; } // the first press on a quiet selection says why it cannot move, it does not switch the gizmo off
  else S.gizmo = S.gizmo === m ? 'off' : m;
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
    const [a, b] = S.measure, pt = (p) => xyzText(p);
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
    box.append(h('span', {}, xyzText(p.point)), h('span', { class: 'dim' }, `${p.body} ${axisOf(p.normal)}`),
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
  np.features.push(f); rememberFace(np, f); const over = f.op === 'add' ? coveredText(S.project, np) : ''; S.sel = f.id; commit(np); blip(900); showSheet('insp'); if (over) say(over);
}

function onPick(e, extra) {
  if (askFocus && askFocus.consume(e)) return; // Pick in the prompt panel: this click chooses what the request is about
  if (tools && tools.pick(e, extra)) return; // a placement tool is armed: this click places (or previews, on touch)
  if (pageOf(S.pane) === 'render' && !(popout && popout.isOut('render'))) return; // Q11: on the Render page a tap on the model is part of posing; selecting would open the Inspector and leave the page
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
  document.querySelectorAll('[data-mode]').forEach((b) => markOn(b, b.dataset.mode === m));
  renderPick(); updateGizmo(); refreshBar(); blip(560);
}

// ───────────────────────── sheets ─────────────────────────
const PANES = ['layers', 'params', 'check', 'loop', 'ext', 'analyze', 'reports', 'render'];
function showSheet(name) {
  if (name === 'objects' || name === 'tree') name = 'layers';
  const mobile = matchMedia('(max-width:899px)').matches;
  if (PANES.includes(name)) { S.pane = name; renderPanes(); }
  else if (name === 'none' && mobile && (pageOf(S.pane) === 'analysis' || pageOf(S.pane) === 'reports' || pageOf(S.pane) === 'render')) { S.pane = S.lastDesign || 'layers'; renderPanes(); } // closing the Analysis sheet on a phone returns to the Model page (the sheet is the page)
  else if (name === 'insp' && pageOf(S.pane) !== 'design') { S.pane = S.lastDesign || 'layers'; renderPanes(); } // the Inspector belongs to the Design tab
  const showLeft = PANES.includes(name);
  if (mobile) {
    $('#left').classList.toggle('show', showLeft);
    $('#inspsec').classList.toggle('show', name === 'insp');
  }
  clearOfSheet(!mobile ? null : name === 'insp' ? $('#inspsec') : showLeft && pageOf(S.pane) === 'design' ? $('#left') : null, name === 'insp');
  markPanels();
}
/** A phone: the model is centred between the header and the open sheet, and what was picked is moved into that band (no zoom, no turn). A sheet that stands at the side (a phone held sideways) leaves the view alone. */
function clearOfSheet(sheet, picked) {
  const r = sheet && sheet.getBoundingClientRect(), over = !!r && r.width > innerWidth * 0.7, top = $('header').getBoundingClientRect().bottom;
  view.setInset(over ? innerHeight - top - r.top : 0); if (!over || !picked) return;
  const f = selFeature(), b = [...builtOr(S.result).bodies, ...builtOr(S.result).refs].find((x) => x.name === (f ? f.body : S.selBody)); if (b && b.bbox) view.reveal(b.bbox, top + 12, r.top - 12);
}

// The Android back button closes the open sheet or menu before it leaves the installed app (packages/pwa/src/back.js).
function mountBack() {
  if (!/Android/.test(navigator.userAgent)) return;
  const menu = $('#hsec'), panels = [$('#left'), $('#inspsec')], open = () => menu.classList.contains('open') || panels.some((p) => p.classList.contains('show'));
  const back = createBack({ isOpen: open, close: () => { if (menu.classList.contains('open')) { menu.classList.remove('open'); $('#hmore').setAttribute('aria-expanded', 'false'); } else showSheet('none'); } });
  const mo = new MutationObserver(back.sync); for (const e of [menu, ...panels]) mo.observe(e, { attributes: true, attributeFilter: ['class'] });
}
// A project that kept Forge from starting twice was put aside (createStartGuard): offer it as a file, or to try again.
async function offerAside() {
  const text = await keep.aside(); if (!text) return;
  let p = null; try { p = JSON.parse(text); } catch (_) { return keep.dropAside(); }
  const file = `${fileName(p.name)}.alloy.json`;
  const pick = await sheet({ h, title: 'Project set aside', body: [h('p', { class: 'note' }, `Forge closed twice while opening "${p.name}". It is still on this device.`)], acts: [{ label: 'Later', ghost: true }, { label: 'Save file', ghost: true, act: 'aside-file', value: 'file' }, { label: 'Try again', act: 'aside-open', value: 'open' }] });
  if (pick === 'file' && await download(new Blob([text], { type: 'application/json' }), file)) await keep.dropAside();
  if (pick === 'open' && (!hasWork(S.project) || await confirmReplace('Open the project set aside'))) { startGuard.begin(); const np = openUnits(migrate(p)); forget(S, askFocus); commit(np); await rebuildDone(); await keep.dropAside(); }
}

// ───────────────────────── dialogs ─────────────────────────
// New, template and project import replace the whole document: always asked, never "don't ask again".
function projectSummary() {
  return [projectSummaryLine(S.project, (S.result?.bodies || []).length)];
}
const confirmReplace = async (title, extra) => {
  const work = hasWork(S.project), P = S.project; // the example board has nothing to put away
  if (!await confirmDialog({ title, kind: 'replace', confirmLabel: 'Replace project', ...(work ? { head: 'This will put away', note: 'It stays on this device, under Import > Recent projects.' } : { note: `Undo (${keyName('undo')}) brings it back this session.` }), lose: projectSummary().concat(extra || []) })) return false;
  if (!work || await putAway(P)) return true;
  return confirmDialog({ title: 'No room to keep it', kind: 'lose', confirmLabel: 'Replace anyway', lose: projectSummary(), note: 'This device has no room for a copy. Cancel, then save the project as a file first.' });
};
// Another tab of Forge saved since this one did. Both copies are kept: the one that gives way goes to Recent projects.
let asking = false;
async function behind() {
  if (asking || !document.body.classList.contains('ready')) return; asking = true;
  const mine = hasWork(S.project), room = () => say('✕ This device has no room for both copies, so nothing was replaced. Save this project as a file first.');
  const pick = await sheet({ h, title: 'Open in another tab', body: [h('p', { class: 'note' }, 'Another tab of Forge saved a newer project. This tab does not save until you choose. The other copy stays under Import > Recent projects.')], acts: [{ label: 'Keep this one', ghost: true, act: 'tab-keep', value: 'keep' }, { label: 'Show the newer one', act: 'tab-newer', value: 'newer' }] });
  if (pick === 'newer') { if (mine && !await putAway(S.project)) room(); else { location.reload(); return; } }
  if (pick === 'keep') { if (await work.takeOver((p) => { const m = migrate(p); return !hasWork(m) || putAway(m); })) saveWork(); else room(); }
  asking = false; // closed without choosing: asked again at the next change
}
// A large project that the browser would not hand over is still there: nothing is saved over it.
async function offerUnread() {
  const pick = await sheet({ h, title: 'Project not loaded', body: [h('p', { class: 'note' }, 'The browser could not read your saved project just now. It is still on this device, and Forge saves nothing over it. If you go on without it, save new work as a file.')], acts: [{ label: 'Go on without it', ghost: true }, { label: 'Try again', act: 'unread-retry', value: 'retry' }] });
  if (pick === 'retry') location.reload();
}
const putAway = (P) => keep.shelf.put({ name: P.name || 'Untitled', info: projectSummaryLine(P).replace(/^Project ".*": /s, '') }, JSON.stringify(P));
/** Opens a project from the shelf; the one open now goes there in its place, so nothing is asked. */
async function openShelved(text) {
  let p; try { p = JSON.parse(text); if (!p || !p.features) throw new Error('it is damaged'); p = migrate(p); } catch (e) { say('Could not open: ' + e.message); return false; }
  if (hasWork(S.project) && !await putAway(S.project) && !await confirmDialog({ title: 'No room to keep it', kind: 'lose', confirmLabel: 'Replace anyway', lose: projectSummary(), note: 'This device has no room for a copy. Cancel, then save the project as a file first.' })) return false;
  forget(S, askFocus); S.start = false; commit(openUnits(p)); await rebuildDone(); await work.flush(); return work.whole;
}
const projects = mountProjects({ h, shelf: keep.shelf, ask: confirmDialog, open: openShelved, say: (t) => say(t), blip: (f) => blip(f) });
// New project: the empty start (the card). A project with content asks first (Undo brings it back); an empty one just shows the card.
async function newProject() {
  if (!isEmptyProject(S.project)) {
    if (!await confirmReplace('New project')) return;
    const np = emptyProject(); forget(S, askFocus); S.start = true; commit(np);
  } else { S.start = true; renderTop(); }
  if (matchMedia('(max-width:899px)').matches) showSheet('none'); // on a phone a sheet left open would cover the card
  const r = $('#reply'); if (r && !r.hidden) { r.hidden = true; r.dispatchEvent(new CustomEvent('replyshown')); }
  blip(980);
}
// The example on the start card: the Pi Zero 2 W board alone, as the first screen used to be (not an edit, so the next upload replaces it without asking).
function loadExample() {
  S.project = keepUnits(starterProject()); S.undo = []; S.undoL = []; S.redo = []; S.redoL = []; forget(S, askFocus); S.start = false;
  scheduleRebuild(); renderTop(); starterHint(); blip(980);
}
// What a person gives the app to start from: a STEP or an IDF pair is read as a board with parts, an STL or OBJ as one model, a .json as a project.
function uploadFiles(files) {
  const list = [...(files || [])]; if (!list.length) return;
  S.asmReplace = null; // a new file, not the same board read again for its preview
  if (list.some(isIdfFile)) return readIdfFiles(list).then(openIdf).catch((e) => say(String(e.message || e)));
  const k = uploadKind(list[0].name);
  if (!k) { say('Not a file Forge reads. Use STEP, an IDF .emn and .emp pair, STL or OBJ (or an Alloy .json project, or sketches from Alloy Draft).'); return; }
  if (list.length > 1) { say(`Drop one file at a time: ${list.length} came at once, so none was opened. Only an IDF board is two files, .emn and .emp.`); return; }
  return k === 'step' ? doImportAssembly(list[0]) : doImport(list[0]);
}
// An IDF pair: a new design round the board, or the board of this design replaced by a newer one (Replace board file).
async function openIdf(data) {
  const previous = S.project, re = S.asmReplace && previous.assets[S.asmReplace] ? S.asmReplace : null;
  if (!re && hasWork(previous) && !(await confirmReplace('Import PCB assembly', [`Open the IDF board ${data.name}`]))) return;
  const id = re || 'asm-idf-' + Date.now().toString(36);
  const { project, asset, preview, said } = re ? await replaceWithIdf(previous, id, data, wasm) : await buildIdfProject(data, wasm, id);
  if (S.project !== previous) throw new Error('The project changed during import. Select the IDF pair again.');
  if (reviewUi) reviewUi.cancel(true); delete S.asmPrev[id];
  S.asmReplace = null; S.asmSel = null; S.sel = null; S.selBody = null; S.fitted = false; S.solo = null; if (!re) forget(S, askFocus);
  previewCache.put(id, asset, preview);
  commit(project);
  const mounts = data.holes.filter((hole) => hole.mounting && !hole.panel).length;
  const routing = data.keepouts.some(({ kind }) => kind !== 'PLACE_KEEPOUT') ? ' Routing and via keep-outs are saved as board data.' : '';
  const notes = data.omitted.length ? ` Skipped IDF sections: ${data.omitted.join(', ')}.` : '';
  say(re ? said + notes : `Read IDF board ${asset.name} with ${mounts} mounting ${mounts === 1 ? 'hole' : 'holes'}. Ask for an enclosure, or press design.${routing}${notes}`);
  showSheet('layers');
}
function openWizard() {
  const d = $('#wizard'), body = $('#wbody'); body.textContent = '';
  body.append(h('p', { class: 'wlead' }, `A plain box and lid, sizes in ${getUnits().len}. It is not designed around a board file.`));
  const w = { ...WIZARD_DEFAULTS, ports: WIZARD_DEFAULTS.ports.map((p) => ({ ...p })) };
  const labels = { pcbL: 'PCB length', pcbW: 'PCB width', pcbT: 'PCB thickness', clr: 'Clearance', wall: 'Wall', floor: 'Floor', lidT: 'Lid', cornerR: 'Corner radius', innerH: 'Height above floor', standoffH: 'Standoff height', standoffD: 'Standoff Ø', screwD: 'Screw pilot Ø', holeInset: 'Mount hole inset', lipH: 'Lid lip', lipTol: 'Lip tolerance' };
  const shown = (mm) => showMm(mm), typed = (t) => readMm(t); // the unit picked in the status bar; the project itself is in mm
  const grid = h('div', { class: 'wgrid' });
  for (const k of Object.keys(labels)) grid.append(h('label', {}, h('span', {}, labels[k]), h('input', { ...lengthBox(), value: shown(w[k]), oninput: (e) => { w[k] = typed(e.target.value); judge(); } })));
  const portBox = h('div', { class: 'ports' }), why = h('div', { id: 'wwhy', role: 'status' });
  // sizes that cannot make a box that closes are refused here, with the reason and the size that would do (packages/core/src/box-lid.js)
  const judge = () => { const l = wizardProblems(w, (v) => fmtLen(v)); why.textContent = ''; for (const p of l) why.append(h('div', { class: 'errbox', 'data-wizard-problem': p.key }, p.text)); $('#wgo').disabled = !!l.length; return !l.length; };
  const drawPorts = () => {
    portBox.textContent = '';
    w.ports.forEach((p, i) => portBox.append(h('div', { class: 'port' },
      h('input', { value: p.name, class: 'pname', 'aria-label': `Cutout ${i + 1}: name`, oninput: (e) => { p.name = e.target.value; judge(); } }),
      h('select', { 'aria-label': `Cutout ${i + 1}: side`, onchange: (e) => { p.side = e.target.value; judge(); } }, ['-y', '+y', '-x', '+x'].map((s) => h('option', { value: s, selected: s === p.side }, sideWord(s)))),
      ...[['along', 'along'], ['z', 'lift'], ['w', 'w'], ['h', 'h']].map(([k, ph]) => h('input', { ...lengthBox(), placeholder: ph, title: ph, 'aria-label': `Cutout ${i + 1}: ${{ w: 'width', h: 'height' }[ph] || ph}`, value: shown(p[k]), oninput: (e) => { p[k] = typed(e.target.value); judge(); } })),
      h('button', { class: 'x', 'aria-label': `Remove cutout ${i + 1}`, title: 'Remove', onclick: () => { w.ports.splice(i, 1); drawPorts(); judge(); } }, '×'))));
  };
  drawPorts();
  const [tb, tt] = tipToggle('Openings in the wall. Along is the offset from centre, lift the height above the board, w × h the size.');
  body.append(grid, h('div', { class: 'sub' }, 'Wall cutouts', tb, h('button', { class: 'lnk', onclick: () => { w.ports.push({ name: 'Port', side: '-y', along: 0, z: 0, w: 8, h: 4 }); drawPorts(); judge(); } }, '+ add')), tt, portBox, why);
  judge();
  $('#wgo').onclick = async () => {
    if (!judge()) return;
    if (!isEmptyProject(S.project) && !await confirmReplace('Start a new enclosure')) return;
    const p = wizardProject({ ...w, name: newName(S.project) }); forget(S, askFocus); commit(p); d.close(); blip(980);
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
  const rr = $('#s-reviewrow'); if (rr) rr.hidden = prov === 'rules';
  $('#s-prov-note').textContent = PROV_HINT[prov] || '';
  $('#s-test').textContent = alloy ? 'Test code' : 'Test key';
}
function fillAi() {
  shownProv = effectiveProvider(S.cfg); $('#s-provider').value = shownProv; $('#s-base').value = S.cfg.base || ''; $('#s-model').value = S.cfg.model || ''; $('#s-key').value = S.cfg.key || '';
  $('#s-key-st').textContent = ''; $('#s-key-st').className = '';
  const k = $('#s-key'); k.type = 'password'; $('#s-eye').textContent = 'Show'; $('#s-eye').setAttribute('aria-pressed', 'false'); $('#s-eye').setAttribute('aria-label', 'Show key');
  keyLabel();
}
function openSettings(focus) {
  fillAi(); if (imgSettings) imgSettings.fill();
  $('#s-remember').checked = keysKept();
  $('#s-sound').checked = soundOn; $('#s-labels').checked = document.body.classList.contains('labels'); $('#s-edge').checked = document.body.classList.contains('vignette'); $('#s-triad').checked = !document.body.classList.contains('notriad'); $('#s-bloom').checked = document.body.classList.contains('bloom'); $('#s-detail').value = S.project.settings.detail; $('#s-density').value = S.project.settings.density; $('#s-depth').value = S.project.settings.connectorDepth || CONNECTOR_DEPTH;
  $('#s-pv').value = S.project.settings.printVolume.join(' × '); showSettingProblems({});
  $('#s-review').checked = store.get('reviewAI') !== '0';
  noKeyLine && noKeyLine.dismiss();
  $('#settings').showModal();
  if (focus === 'image') { const el = $('#s-img-provider'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } }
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
const ownKeys = createOwnKeys((provider) => needsKey({ provider })); let shownProv = '';
const keysKept = () => { try { const c = JSON.parse(store.get('cfg') || '{}'); return !!c.key || Object.values(c.own || {}).some((v) => v && v.key); } catch (_) { return false; } };
const SETTING_FIELD = { detail: '#s-detail', density: '#s-density', connectorDepth: '#s-depth', printVolume: '#s-pv' };
/** The reason under each project setting that could not be read, and the first of them in focus. */
function showSettingProblems(problems) {
  for (const [k, sel] of Object.entries(SETTING_FIELD)) { const el = $(sel), st = $(sel + '-st'), why = problems[k] || ''; st.textContent = why; st.hidden = !why; if (why) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
  const first = Object.keys(SETTING_FIELD).find((k) => problems[k]); if (first) { const el = $(SETTING_FIELD[first]); el.scrollIntoView({ block: 'center' }); el.focus(); blip(200, 0.08); }
}
/** Saves the dialog. False when a project setting cannot be read: nothing is saved, and the field says why. */
function saveSettings() {
  const num = (sel) => ($(sel).validity.badInput ? '?' : $(sel).value); // a number field reads '' for letters: that is not a blank
  const typed = readProjectSettings({ detail: num('#s-detail'), density: num('#s-density'), connectorDepth: num('#s-depth'), printVolume: $('#s-pv').value });
  showSettingProblems(typed.problems); if (Object.keys(typed.problems).length) return false;
  const prev = S.cfg.provider, remember = $('#s-remember').checked;
  S.cfg = { provider: $('#s-provider').value, base: $('#s-base').value.trim(), model: $('#s-model').value.trim(), key: $('#s-key').value.trim() };
  if (prev !== S.cfg.provider && !$('#s-model').dataset.touched) S.cfg.model = PROVIDERS[S.cfg.provider].model;
  if (!needsKey(S.cfg)) S.cfg.key = '';
  ownKeys.put(S.cfg.provider, S.cfg); store.set('cfg', JSON.stringify({ ...S.cfg, key: remember ? S.cfg.key : '', own: ownKeys.stored(remember) }));
  if (imgSettings) { imgSettings.save(); renderUi && renderUi.refresh(); }
  setSound($('#s-sound').checked); statusBar && statusBar.paintSound(soundOn);
  store.set('reviewAI', $('#s-review').checked ? '1' : '0');
  store.set('labels', $('#s-labels').checked ? '1' : '0'); store.set('edge', $('#s-edge').checked ? 'vignette' : 'boxes'); store.set('triad', $('#s-triad').checked ? '1' : '0'); store.set('bloom', $('#s-bloom').checked ? '1' : '0'); chrome && (chrome.applyLabels(), chrome.applyEdge(), chrome.applyTriad(), chrome.applyBloom());
  const np = clone(S.project);
  if (np.settings.connectorDepth == null && typed.settings.connectorDepth === CONNECTOR_DEPTH) delete typed.settings.connectorDepth; // still the usual one: the document says nothing of it
  Object.assign(np.settings, typed.settings);
  if (JSON.stringify(np.settings) !== JSON.stringify(S.project.settings)) commit(np);
  const name = noModel(S.cfg) && S.cfg.provider !== 'rules' ? PROV_NAME.rules : PROV_NAME[S.cfg.provider];
  ux && ux.refresh(); noKeyLine && noKeyLine.refresh();
  ux2 && ux2.toast(S.cfg.key && !$('#s-remember').checked ? `Using ${name}. The key is kept for this visit only.` : `Saved on this device. Using ${name}.`, 3500);
  return true;
}

// ───────────────────────── export / import ─────────────────────────
// The licence (src/licence-ui.js, rules in src/licence.js): the Settings row and the gate below. Mounted on first use so an early export waits for it.
let licenceUi = null;
const licence = () => licenceUi || (licenceUi = mountLicence({ $, h, tip: tipToggle, blip, store, confirmDialog }));
async function download(blob, name) {
  // every file the app saves passes the licence gate: after the trial, export of a project that is not a sample board is off (a .json save
  // always goes); a Student or Personal licence writes its edition into the STEP header. Offline: nothing is sent to check a licence.
  const gate = await licence().prepare(S.project, blob, name);
  if (!gate.ok) { say(gate.message); blip(200, 0.08); return; }
  blob = gate.blob;
  if (nativePlatform()) { // inside the iOS / iPadOS / Android app: no <a download> in a web view, so the share sheet (Save to Files, Drive, AirDrop…)
    try { await saveNative(blob, name); say('Shared ' + name); return true; }
    catch (e) { return say(e && e.cancelled ? 'Cancelled.' : '✕ Could not save ' + name + ': ' + (e && e.message || e)); }
  }
  let dl = null;
  try { dl = window.claude ? await window.claude.use('downloads') : null; } catch (_) {}
  if (dl) {
    const ext = name.split('.').pop();
    try {
      if (['json', 'txt', 'zip', 'html', '3mf'].includes(ext)) await dl.save({ filename: name, data: blob });
      else await dl.save({ filename: name.replace(/\.[^.]+$/, '') + '.zip', data: zipOne(name, new Uint8Array(await blob.arrayBuffer())) });
      say('Saved ' + name + (ext === 'json' ? '' : ' (inside a .zip)')); return true;
    } catch (e) { if (e && e.code !== 'declined') say('Download unavailable here: ' + (e.message || e.code)); return; }
  }
  try {
    const how = await saveFile(blob, name, { askTap: askTapWith(h) });
    if (how === 'cancelled') return say('Cancelled.');
    ux2 && ux2.toast('Saved ' + name); return true; // the browser saves quietly: say it, with the file name
  } catch (e) { say('✕ Could not save ' + name + ': ' + (e && e.message || e)); }
}
const slug = () => fileName(S.project.name);
// pictures of a loop round's build for the designer and the critic: the build is shown for a moment, drawn off-screen (src/export-ui.js), and the live view is put back
async function loopImages(build) {
  if (!build || !build.bodies || !build.bodies.length) return null;
  const live = S.result; view.setResult(build, meta());
  try { return renderViews(view, S, { width: 512, height: 384, theme: 'light', quality: 0.8, section: { axis: 'y', frac: 0.5, label: 'Mid section' } }).images; }
  finally { if (live) view.setResult(live, meta()); }
}
let exportsUi = null; // src/export-ui.js: Report (.html), 3MF print plate, the print-orientation field
const exportsFor = () => exportsUi || (exportsUi = mountExports({ S, view, h, say, download, get runner() { return analysisRunner; }, slug, setBodyMeta, runCard, built, edition: () => licence().edition() }));
// A file always holds the shape on the page: an exact build can take half a minute, and until it lands S.result is still the shape from before the last change.
async function built() {
  if (buildGate.isBuilding()) { say('Building the latest change. The file follows.'); await buildGate.whenReady(); }
  if (S.result && S.result.fatal) { say('✕ The model could not be built, so there is no file. ' + friendly(String(S.result.fatal).replace(/^OCCT kernel:\s*/i, ''))); return false; }
  const gone = notBuilt(S.project, S.result);
  return !gone.length || confirmDialog({ title: 'Part of it did not build', kind: 'save', head: 'The file will lack', confirmLabel: 'Save without it', lose: gone, note: 'Fix these in the feature list first if you want them in the file.' });
}
// the project as a file of the person's own: the one copy no browser can clear, so the Settings row remembers when it was made
async function saveProjectFile() {
  const project = S.project;
  if (await download(new Blob([JSON.stringify(project, null, 1)], { type: 'application/json' }), `${slug()}.alloy.json`)) { await work.exported(project); if (S.project !== project) saveWork(); }
}
async function doExport(kind, body) {
  if (kind === 'json') return saveProjectFile(); // the project itself, with or without a solid
  if (!await built()) return;
  const bodies = builtOr(S.result).bodies.filter((b) => !body || b.name === body);
  if (!bodies.length) return say('Nothing to export yet.');
  const frame = exportFrame(S.project), placed = inFrame(bodies, frame); // next to the board, as its own file has it
  if (kind === 'stl') download(toSTL(placed), `${slug()}${body ? '_' + fileName(body) : ''}.stl`);
  if (kind === 'obj') download(toOBJ(placed), `${slug()}.obj`);
  if (kind === 'step') {
    if (S.result.kernel === 'occt') { // true B-rep STEP from the OCCT kernel (not the faceted writer)
      ux2 && ux2.toast(`Preparing ${slug()}.stp…`, 9000); S.result.stepBlob(body ? [body] : undefined, frame && frame.m).then((b) => download(b, `${slug()}.stp`)).catch((e) => say('✕ STEP export: ' + e.message));
      return;
    }
    download(toSTEP(placed, slug()), `${slug()}.stp`);
  }
}
async function doImportAssembly(file) {
  if (!file) return;
  if (reviewUi) reviewUi.cancel(true); // a new import cancels a review still running
  // A board starts its own design: a project with anything in it asks first (src/replace.js). Reading the same board again for its preview replaces nothing.
  const again = !!(S.asmReplace && S.project.assets[S.asmReplace]);
  if (!again && hasWork(S.project) && !(await confirmReplace('Import PCB assembly', [`The current design "${S.project.name || 'Untitled'}" is replaced by a new one built around ${file.name}`, 'Undo brings it back']))) return;
  say(`Reading ${file.name} (${file.size > 1e6 ? (file.size / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(file.size / 1024)) + ' KB'})…`);
  const tick = () => new Promise((r) => setTimeout(r, 0)); // let the message paint between the steps
  try {
    const re = S.asmReplace && S.project.assets[S.asmReplace]; S.asmReplace = null;
    const id = re ? Object.keys(S.project.assets).find((k) => S.project.assets[k] === re) : 'asm' + Date.now().toString(36);
    const a = await importAssembly(file, '', id, { onStage: (n) => say(`Sorting ${n} solids…`) }); // the STEP is read in a worker: the page stays responsive
    await tick();
    let np, reread = '';
    if (re) {
      const r = readAgain(S.project, id, a); np = r.project; reread = r.said; // everything that was set on the board and its solids stays, only what the file says is taken from the file
    } else {
      // first sight: guess the orientation, the board (or none: a device), every part to wrap and the old case, so the first picture is already readable
      a.orient = guessOrient(a); applyGuess(a, guessTags(a));
      np = emptyProject(); np.name = a.name.slice(0, 40) || 'Board'; np.assets[id] = a;
    }
    delete S.asmPrev[id]; S.asmSel = null; S.sel = null; S.selBody = null; S.fitted = false; S.solo = null; S.famOpen = {}; S.famAll = false; S.asmAllOpen = false; if (!re) forget(S, askFocus);
    commit(np);
    const g = a.guess;
    // the parts list: docked on a desktop; on a phone the sheet stays closed so the model fills the view, and the reply card offers a Parts chip that opens it
    const phone = matchMedia('(max-width:899px)').matches;
    const partsChip = () => (phone ? [h('button', { class: 'chip', type: 'button', 'data-act': 'parts', title: 'Open the parts list', onclick: () => showSheet('layers') }, 'Parts')] : []);
    const showParts = () => {
      if (!phone) { showSheet('layers'); return; }
      if ($('#left').classList.contains('show') && pageOf(S.pane) !== 'design') showSheet('none'); // an Analysis or Reports sheet steps back to the model
      if (S.pane !== 'layers') { S.pane = 'layers'; renderPanes(); }
    };
    if (re) { say(reread, h('div', { class: 'chips', id: 'import-chips' }, partsChip())); showParts(); return; }
    if (!g) { say(`Read ${a.name}: ${a.parts.length} solids.`, h('div', { class: 'chips', id: 'import-chips' }, partsChip())); showParts(); return; }
    // the invite (a fresh import only: the local prompt rules read it; nothing is invented) and the two body styles
    const mk = ([l, act, tt, fn]) => h('button', { class: 'chip', type: 'button', 'data-act': act, title: tt, onclick: fn }, l);
    const invite = ['Design an enclosure', 'design-enclosure', 'Sends "Design an enclosure" to the prompt', () => { $('#ask').value = 'Design an enclosure'; sendPrompt(); }];
    const chipDefs = [invite, ...[['Slimmer', 'slimmer body', 'A tighter body: 1.2 mm walls, 0.2 mm around the parts'], ['Organic', 'organic shape', 'A smooth body that follows the parts']].map(([l, t, tt]) => [l, l.toLowerCase(), tt, () => runLocalPlan(localPlan(t, S.project))])];
    const chips = h('div', { class: 'chips', id: 'import-chips' }, chipDefs.map(mk), partsChip());
    // the headline names the solid count and the board (r18 Q7: it is what a person sees; the families and the next words are under DETAILS)
    const nS = a.parts.filter((p) => !p.deleted).length, pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const head = `Read ${a.name}: ${pl(nS, 'solid')}, ${g.device ? 'no single board, wrapped as a device' : `board found, ${pl(g.components, 'part')} to wrap`}${g.cases ? `, old case ${g.cases}` : ''}.`;
    const said = `${head} ${summaryOf(a)}. ${g.cases ? 'Say "slimmer body" or "organic shape", or press redesign.' : 'Ask for an enclosure, say "slimmer body" or "organic shape", or press design.'}`;
    say(said, chips, { head: true });
    showParts();
    if (reviewUi) reviewUi.start({ kind: 'review', auto: true, importText: said, head: true, lead: () => [mk(invite), ...partsChip()] }); // in the background: the model's review (one call) or the rules' card with checked quick-links
  } catch (e) { say(String(e.message || e)); }
}
/** Sketches sent from Alloy Draft join the project beside what is there, as one change that Undo takes back. */
function addDraftSketches(j, from) {
  const { features, names } = sketchFeatures(j, { makeFeature: (over) => defaultFeature('sketch', over), taken: new Set(S.project.features.map((f) => f.name)) });
  const np = clone(S.project); np.features.push(...features); S.sel = features[0].id; commit(np); blip(900);
  say(`Added ${names.length === 1 ? `the sketch ${names[0]}` : `${names.length} sketches`} from ${from}. Extrude, revolve or sweep ${names.length === 1 ? 'it' : 'them'} by name.`);
}
async function doImport(file) {
  if (!file) return;
  if (S.startPick) { S.startPick = false; return uploadFiles([file]); }
  if (S.asmPending) { S.asmPending = false; return doImportAssembly(file); }
  if (/\.alloy-sketch$/i.test(file.name)) { try { addDraftSketches(JSON.parse(await file.text()), file.name); } catch (e) { say('Could not open: ' + e.message); } return; }
  if (file.name.endsWith('.json')) {
    try { const p = JSON.parse(await file.text()); if (isDraftSketch(p)) { addDraftSketches(p, file.name); return; } if (!p.features) throw new Error('not an Alloy Forge project'); if (!isEmptyProject(S.project) && !await confirmReplace('Open project', [`It is replaced by "${p.name || 'Untitled'}" from ${file.name}`])) return; const np = openUnits(migrate(p)); forget(S, askFocus); commit(np); } catch (e) { say('Could not open: ' + e.message); }
    return;
  }
  say('Reading ' + file.name + '…');
  try {
    const a = await importFile(file, '');
    const id = 'a' + Date.now().toString(36);
    const np = clone(S.project); np.assets[id] = a;
    const f = defaultFeature('import', { asset: id, name: a.name, body: importedBody(S.project, S.result, a.name), op: 'add' });
    if (!S.project.features.length && !Object.keys(S.project.assets || {}).length && S.project.name === 'Untitled') np.name = a.name.slice(0, 40) || 'Model'; // an upload that starts the project names it
    np.features.push(f); S.sel = f.id; S.fitted = false; S.solo = null; commit(np);
    await rebuildDone(); // whether it is a solid is known once it is built
    const st = (S.result && S.result.status[f.id]) || {}, said = `Imported ${a.name}: ${a.tris} triangles${a.solids > 1 ? `, ${a.solids} solids` : ''}.`;
    if (st.ok === false) { say(`✕ ${st.error}.`, h('div', { class: 'log' }, st.open ? h('button', { class: 'chip', type: 'button', 'data-act': 'close-gaps', title: 'Each hole gets a flat patch', onclick: () => mendImport(f.id) }, 'Close the gaps') : null, undoLink(UNDO))); return; }
    say(said);
    if (a.stepB64 && reviewUi) { reviewUi.cancel(true); reviewUi.start({ kind: 'review', auto: true, importText: said }); } // a STEP model is reviewed like an assembly
  } catch (e) { say(String(e.message || e)); }
}

/** "Close the gaps": the holes of an imported surface are patched, and it stays as it was when that does not make it a solid. One undoable step. */
async function mendImport(id) {
  const f = S.project.features.find((x) => x.id === id), a = f && S.project.assets[f.asset]; if (!a) return;
  const pos = new Float32Array(b64ToBytes(a.pos).buffer), idx = new Uint32Array(b64ToBytes(a.idx).buffer), m = closeGaps(pos, idx), np = clone(S.project), to = 'a' + Date.now().toString(36);
  np.assets[to] = packAsset(a.name, m.pos, m.idx); const g = np.features.find((x) => x.id === id); g.asset = to; if (!np.features.some((x) => x.asset === f.asset)) delete np.assets[f.asset];
  const r = m.closed ? runBuild(np) : null, ok = !!r && r.status[id].ok; if (r) r.dispose();
  if (!ok) { say(`✕ These gaps could not be closed here. ${a.name} stays a reference. Close them in the program that made it, or export it as STEP, and import it again.`); blip(150, 0.1); return; }
  commit(np); blip(980); say(`Closed ${m.holes || 'the'} ${m.holes === 1 ? 'gap' : 'gaps'} in ${a.name} with flat patches. Look it over before you print it.`, h('div', { class: 'log' }, undoLink(UNDO)));
}

/**
 * A STEP model asked to be enclosed: read it again as an assembly, through the same code as Import > Assembly (its solids apart, the board
 * or a device found, the old case tagged), say so in one sentence, and return true. False when there is nothing to convert.
 */
async function modelAsAssembly() {
  const m = stepModelImport(S.project); if (!m || assemblyId(S.project)) return false;
  const bytes = Uint8Array.from(atob(m.a.stepB64), (c) => c.charCodeAt(0)), id = 'asm' + Date.now().toString(36);
  say(`Reading ${m.a.name} as an assembly…`);
  const a = await importAssembly(new File([bytes], (m.a.name || 'model') + '.step'), '', id, { onStage: (n) => say(`Sorting ${n} solids…`) });
  a.orient = guessOrient(a); applyGuess(a, guessTags(a));
  const r = modelToAssembly(S.project, m.f, a, id);
  delete S.asmPrev[id]; S.asmSel = null; S.sel = null; S.selBody = null; S.fitted = false; S.solo = null;
  commit(r.project); await rebuildDone();
  S.convertNote = r.note;
  return true;
}
/** "Enclose it" on a model card: read it as an assembly, then design the enclosure (one more undoable commit). */
async function encloseModel() {
  try {
    if (!(await modelAsAssembly()) && !assemblyId(S.project)) { say('There is no STEP model to read as an assembly. Import > PCB assembly reads one.'); return; }
    const note = S.convertNote || ''; S.convertNote = '';
    await runLocalPlan({ ops: [{ op: 'design_enclosure', asset: assemblyId(S.project) }], run: null, understood: true, say: `${note} Designed an enclosure around it.`.trim(), lead: note });
  } catch (e) { say('✕ ' + String(e.message || e)); }
}
/** After an assistant turn that made printed bodies around a device: the containment row. A plain failure sentence, or null when it passes or does not apply. */
async function containmentVerdict() {
  await rebuildDone();
  const c = containCheck(S.prep?.project || S.project, S.result); if (!c) return null;
  S.containOn = true; runCard(false);
  return c.pass ? null : `✕ The new body does not contain the device: ${c.detail}. Undo, or ask for a body around the whole device.`;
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
function addNote(text, tip, rid) { if (replyCard) replyCard.note(plainReply(text), tip ? tipToggle(tip) : null, rid); } // behind "details", on the reply it was made for (a replaced reply drops it)
function say(text, extra, opts) { if (replyCard) replyCard.show(plainReply(text), extra, opts); } // src/reply-card.js: a compact card, details behind a toggle, honest NEXT chips
/**
 * After an enclosure is designed, the exact scorecard (B-rep: interference with the board and parts, wall around them) must pass. If it does
 * not, the design steps DOWN the ladder (src/compact.js): super compact -> compact -> normal -> a straight body, each time with the same walls
 * and clearance the person asked for and the reason said plainly; a step replaces the design that failed, so one Undo still goes back to before
 * the request. If nothing passes the failing rows are said. When a design stands, the reply gets the envelope against the smallest this board
 * allows. Returns true when the design that stands passes.
 */
async function designGuard({ before, lead = '' } = {}) {
  const L = (t) => (lead ? lead + ' ' : '') + t; // a model read again as an assembly says so in the final reply too, not only in the progress line
  const rid = replyCard && replyCard.id();
  try {
    // a big assembly takes a few seconds to build and check (in a worker, the page stays usable): say what is happening
    if (replyCard && Object.values(S.project.assets || {}).some((a) => a && a.kind === 'assembly' && a.parts.filter((p) => !p.deleted).length > 40)) replyCard.headline('Building the body, then checking that every part is inside…', rid);
    await rebuildDone(); let R = S.result; if (!R || R.kernel !== 'occt' || typeof R.check !== 'function') return true;
    const asm = Object.keys(S.project.assets || {}).find((k) => S.project.assets[k] && S.project.assets[k].kind === 'assembly');
    const bad = (x) => x.checks.filter((c) => !c.pass && !advises(c)).map((c) => `${c.label}: ${c.detail}`);
    // a Sticks-out tip below the surface is said on the card and fixed by its own chip (Make them flush): a looser level or a straight body would not
    // bring it out, so that row does not send the design down the ladder (it stays failing on the scorecard)
    const FLUSH_ROW = /^(?:Sticks-out tips flush or proud|connectors close enough to the outside to plug in)$/, gate = (x) => ({ ...x, passed: x.checks.every((c) => c.pass || advises(c) || FLUSH_ROW.test(c.label || c.check || '')) });
    const caseNow = () => JSON.stringify(S.project.features.find((f) => f.type === 'enclosure') || null); let mine = caseNow(), left = false; // an undo or another case made while this one was being checked: nothing is stepped down on top of it
    const check = async () => { if (left) return { passed: true, checks: [] }; await rebuildDone(); R = S.result; return R && typeof R.check === 'function' ? gate(await R.check({})) : { passed: true, checks: [] }; };
    const read = () => { const st = compactState(S.project); return { level: st ? st.level : 0, style: st ? st.style : '' }; };
    const redesign = async (o) => { const enc = S.project.features.find((f) => f.type === 'enclosure'); if (caseNow() !== mine) { left = true; return; } if (!enc || !asm) return; const r = applyOps(S.project, [{ op: 'design_enclosure', asset: asm, ...o }], { actor: 'user' }); S.project = r.project; mine = caseNow(); scheduleRebuild(); renderTop(); };
    const asked = S.project, restore = async () => { if (left || caseNow() !== mine) return false; S.project = keepUnits(asked); mine = caseNow(); scheduleRebuild(); renderTop(); await rebuildDone(); R = S.result; return true; }; // no rung passed: the case that was asked for stands, with its own look
    const out = await settle({ check, read, redesign, restore }); if (left) return true;
    if (out.steps.length) addNote(out.steps.map(stepText).join(' '), null, rid);
    if (!out.passed) { if (replyCard && replyCard.id() !== rid) return false; /* a newer reply (the person went on to Heat) is not overwritten by a late verdict on the earlier request: the ops stay undoable */ say(L('This design fails the exact check: ' + bad(out.res).join('; ') + (stepsOnly(out.res) ? '. The case itself is fine: change or remove that step, or undo.' : '. Undo, or ask for more room around the board.'))); return false; }
    const st = compactState(S.project), env = out.res.metrics && out.res.metrics.envelope_mm;
    if (st && st.meta && env) {
      const rp = reportParts(st.meta, env, S.project.pcb), now = env[0] * env[1] * env[2] / 1000;
      const ports = (S.project.pcb.cutouts || []).some((c) => /^port:/.test(c.name || '')), ws0 = wrapSentence(S.project, env), ws = ws0;
      if (replyCard) replyCard.headline(L(ws ? ws + '.' : `Designed a fitted enclosure: ${fmtLens(env, { sep: ' x ' })}${ports ? ', ports open' : ''}.`), rid);
      if (ws && ports && replyCard) replyCard.note(`With the ports open: ${(S.project.pcb.cutouts || []).filter((c) => /^port:/.test(c.name || '')).map((c) => c.name.replace(/^port:\s*/, '').replace(/_/g, ' ').toLowerCase()).join(', ')}.`, null, rid); // the wrap sentence names what sticks out; DETAILS says the ports are open (the demo script waits for it) // the card says what was made, in the past tense, once it is measured
      const rcx = ws && recessText(S.project); if (rcx) addNote(rcx, null, rid); // a tip an Inside part keeps inside the outer face: under DETAILS, the headline stays the one sentence the demo script quotes
      const deep = depthText({ features: [] }, S.project); if (deep) addNote(deep, null, rid);
      if (ws && asm && replyCard) { // one-tap levers on the reply: tighter, smooth, roomier (each is a design_enclosure op: undoable, checked again)
        const org = st.style === 'organic';
        const go = (ops, say2) => () => runLocalPlan({ ops, run: null, understood: true, say: say2 }, { before: S.lastCm3 });
        replyCard.addChip('Roomier', st.level > 0 ? 'One step looser' : '3 mm around the parts', go(st.level > 0 ? [{ op: 'design_enclosure', asset: asm, step: -1 }] : [{ op: 'design_enclosure', asset: asm, clearance: 3 }], st.level > 0 ? 'Roomier: one step looser.' : 'Roomier: 3 mm around the parts.'), { 'data-act': 'roomier' }, rid, true);
        replyCard.addChip(org ? 'Boxy' : 'Organic', org ? 'A straight body again' : 'A smooth body that follows the parts', go([{ op: 'design_enclosure', asset: asm, style: org ? 'monolith' : 'organic' }], org ? 'A straight body.' : 'An organic body: smooth outside, following the parts.'), { 'data-act': 'organic' }, rid, true);
        replyCard.addChip('Slimmer', 'One step tighter: 1.2 mm walls, 0.2 mm around the parts, margins from the parts', go([{ op: 'design_enclosure', asset: asm, step: 1 }], 'Slimmer: one step tighter.'), { 'data-act': 'slimmer' }, rid, true);
        // Sticks-out tips an Inside part keeps below the surface (round 19 Q9): one tap sets the parts that hold the face out to Sticks out and designs again
        if (canFlush(S.project)) { const by = [...new Set(recessedTips(S.project).map((c) => c.recessBy).filter(Boolean))].join(', '); const who = by || 'the parts that hold the face out'; replyCard.addChip('Make them flush', `Set ${who} to Sticks out and design again. The tips come to the surface; each opening faces the side of its tips.`, () => makeFlush(), { 'data-act': 'flush' }, rid, true); }
      }
      if (before != null && before > now + 0.05) addNote(`${(before - now).toFixed(1)} cm3 smaller than before (${before.toFixed(1)} to ${now.toFixed(1)} cm3, measured).`, null, rid);
      S.lastCm3 = now;
      const w = withoutTallest(S.project);
      if (w) { addNote(assumedTallText(w), null, rid); if (replyCard) replyCard.addChip(chipLabel(w), `Delete the assumed ${nice(w.name)} (undoable) and design the same enclosure again: about ${w.saving_cm3.toFixed(1)} cm3 smaller`, () => dropAssumed(w), { 'data-act': 'no-header' }, rid); }
      const sh = sizeHint(S.project, env); if (sh) addNote(sh, null, rid); // the body is not clearly smaller than the old case: which parts set the size, and the words to go smaller
      addNote(rp.head, rp.limits, rid);
    }
    return true;
  } catch (e) { return true; /* the guard never blocks the design: a check that cannot run says nothing */ }
}
/** Apply a plan the rules made (or a chip made) as typed ops, say what was done, check the design on the exact scorecard, then run the analysis it asked for. */
async function runLocalPlan(lp, { before, away = '' } = {}) { // away: why the model did not answer, when the rules stood in for it
  const inp = $('#ask');
  try {
    const env = { S, rebuildDone }, check = reshapes(S.project, lp.ops), rows = check ? await failingRows(env) : null, steps = stepState(S); // a case made taller or wider, or given a hole: no design guard follows, so the fit is compared with what it was
    const r = lp.ops.length ? applyOps(S.project, lp.ops, { actor: 'user' }) : null;
    if (r) { S.fitted = false; S.solo = null; commit(r.project); blip(980); } const step = stepMark(S); // the step the Undo of these replies is for
    inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt();
    const designed = lp.ops.some((o) => o.op === 'design_enclosure');
    const log = r ? r.log.filter((l) => !(designed && /^! the enclosure was designed with the old roles/.test(l))) : []; // a role changed and the design ran again in the same step: it is not out of date
    const reply = (text) => say(text, h('div', { class: 'log' }, log.map((l) => h('code', {}, l)), log.length ? undoLink(UNDO, step) : null, away ? h('span', { class: 'tag', title: awayNote(away) }, AWAY_TAG) : null, designed && !lp.run ? nextStrip() : null));
    reply(lp.say); if (away) addNote(awayNote(away)); const mine = replyCard ? replyCard.id() : 0;
    if (lp.note) addNote(lp.note);
    if (designed) await designGuard({ before, lead: lp.lead });
    else if (r) { // with or without a case, on either kernel: a step that did not build is never reported as done
      const v = await afterEdit(env, { was: steps, rows, ops: lp.ops }); if (v && (!replyCard || replyCard.id() === mine)) reply(v.failed ? '✕ ' + v.text : `${lp.say} ${v.text}`); if (v.failed) return;
    }
    const kf = designed ? kernelNote(S) : null; // designGuard has waited for the build: if the kernel failed, say so (the ops stay undoable)
    if (kf) { say('✕ ' + kf, h('div', { class: 'log' }, undoLink(UNDO, step))); return; }
    if (lp.run) { await rebuildDone(); await openAnalysis(lp.run, { run: true }); }
  } catch (e) { say('✕ ' + String(e.message || e)); }
}
/** The chip "Make them flush": the plan is tried on a copy (src/flush-tips.js), then applied as one undoable step; DETAILS names the parts it opened. */
function makeFlush() {
  const fp = flushPlan(S.project);
  if (!fp || !fp.ops) { say(`Could not make the tips flush${fp && fp.why ? ': ' + fp.why : ': the parts that hold the face out are locked or the board'}. Nothing was changed.`); return; }
  const list = fp.parts.join(', ');
  return runLocalPlan({ ops: fp.ops, run: null, understood: true, say: fp.flush ? 'Made the tips flush. Designed again with the parts that held the face out set to Sticks out.' : 'Some tips are still below the surface. Set the parts that held the face out to Sticks out and designed again.', note: `Opened ${list} (now Sticks out, on the same side as the tips)${fp.flush ? '' : `; still below the surface: ${fp.left.join(', ')} (${fp.why})`}.` }, { before: S.lastCm3 });
}
/** The chip "Without the header": delete the assumed tallest part and design the same enclosure again, in one undoable step. */
function dropAssumed(w) {
  const lv = compactState(S.project);
  return runLocalPlan({ ops: w.ops, run: null, understood: true, say: `Removed the assumed ${nice(w.name)} and designed the ${lv ? levelLabel(lv.level) : 'compact'} enclosure again. (Read by rules: no AI model was used.)` }, { before: S.lastCm3 });
}
/** "Point at a part": open the prompt panel and switch Pick on, so the next tap in the view chooses what the request is about. */
function startPick() { chromeEnv.openAsk && chromeEnv.openAsk(); const pk = $('#pf-pick'); if (pk && pk.getAttribute('aria-pressed') !== 'true') pk.click(); }
/**
 * A request read by rules (no model is set up, a chip of the pointer asked, or the model is away): about what is pointed at first (src/local-focus.js), then about the whole case
 * (src/local-prompt.js). The words become the same typed ops a model would give. True when it was answered. `chip`: only what is pointed at is tried, the rest is the model's.
 */
async function rulesTurn(prompt, { convNote = '', chip = false, away = '' } = {}) {
  const inp = $('#ask'), pointed = S.focus ? focusPlainLabel(S.project, S.focus) : '';
  if (S.focus) { // typed ops, never a silent redesign
    S.focusChip = false; const told = (text, ...rest) => { say(text, ...rest); if (away) addNote(awayNote(away)); };
    const fr = await runFocusPrompt({ S, commit, rebuildDone, say: told, undo, blip, h, setFocus: (f) => askFocus.set(f), pick: startPick, collapse: () => { const c = $('#pclose'); if (c) c.click(); }, runAnalysis: async (k) => { await rebuildDone(); await openAnalysis(k, { run: true }); } }, prompt);
    if (fr) { if (fr === 'applied') { inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); } return true; }
  }
  if (chip) return false;
  const lp = (away ? awayPlan : localPlan)(prompt, S.project, { bodies: usedBodies() });
  if (convNote) { lp.say = convNote + ' ' + lp.say; lp.lead = convNote; }
  if (!lp.understood) {
    if (!S.focus && /\b(this|these|that|here|it)\b/i.test(prompt)) { say((away ? `✕ ${away} ` : '') + '"' + prompt + '" is about one thing, and nothing is pointed at yet. Tap a part in the view (or a row in Layers) first, then say it again.', h('div', { class: 'chips' }, h('button', { class: 'chip', type: 'button', 'data-act': 'point', onclick: startPick }, 'Point at a part'))); return true; }
    say(away ? `✕ ${away} ${lp.say}` : lp.say); return true;
  }
  if (S.focus) { lp.say += ` (Read as a whole-case request, not about ${pointed}: the pointer was cleared.)`; askFocus.set(null); } // a leftover focus never reaches the next whole-case request
  await runLocalPlan(lp, { away });
  return true;
}
/** While a request is with the model, Send is Stop. */
function thinking(ac) {
  S.busy = !!ac; S.asking = ac || null; document.body.classList.toggle('thinking', !!ac);
  const b = $('#send'); setIcon(b, ac ? 'stop' : 'arrow-up', 18); setTip(b, ac ? 'Stop' : 'Send'); chromeEnv.syncPrompt && chromeEnv.syncPrompt();
}
async function sendPrompt() {
  const inp = $('#ask'); const prompt = inp.value.trim();
  if (!prompt) return;
  if (matchMedia('(max-width:899px)').matches && $('#left').classList.contains('show') && pageOf(S.pane) === 'design') showSheet('none'); // a phone: sending steps the sheet aside
  if (S.busy) { say(S.asking ? 'Still working on your last request. Your text is kept: press Stop to end that one, or wait.' : 'Still working on your last request. Your text is kept: send it again in a moment.'); return; } // never a silent nothing
  if (isUndoText(prompt)) { inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); if (!S.undo.length) say('Nothing to undo yet: no change has been made in this session.'); else { undo(); say('Undid the last change.'); } return; }
  if (asksEnclosure(prompt) && stepModelImport(S.project) && !assemblyId(S.project)) { // a STEP model imported as a model: read it as an assembly first, then design around it
    S.busy = true; // set before the read starts: a second Send while the file is being read gets "Still working", not a second read
    try { if (askFocus) askFocus.set(null); await modelAsAssembly(); S.focusSelKey = selectionKey(S); } catch (e) { say('✕ Could not read the model as an assembly: ' + String(e.message || e)); return; } finally { S.busy = false; }
  }
  // a part or body selected since the focus was last set is what "this" means: adopt it (a stale selection that was already used or cleared is not brought back)
  if (askFocus && selectionKey(S) && selectionKey(S) !== S.focusSelKey) { const sf = focusFromSelection(S); if (sf) askFocus.set(sf); else S.focusSelKey = selectionKey(S); }
  const convNote = S.convertNote || ''; S.convertNote = '';
  if (noModel(S.cfg) || S.focus && S.focusChip) { const done = await rulesTurn(prompt, { convNote, chip: !noModel(S.cfg) }); if (done || noModel(S.cfg)) return; }
  const ac = new AbortController(); thinking(ac); say('Thinking…');
  const pre = Object.entries(S.result?.status || {}).filter(([, v]) => v.ok === false).map(([k]) => k);
  const f = selFeature();
  const summary = {
    bodies: (S.result?.bodies || []).map((b) => ({ name: b.name, size_mm: b.bbox.max.map((v, i) => r3(v - b.bbox.min[i])), min: b.bbox.min.map(r3), max: b.bbox.max.map(r3), volume_mm3: Math.round(b.volume), locked: bodyLocked(S.project, b.name) || undefined })),
    refs: realRefs(S.result).filter((b) => b.bbox).map((b) => ({ name: b.name, size_mm: b.bbox.max.map((v, i) => r3(v - b.bbox.min[i])), min: b.bbox.min.map(r3), max: b.bbox.max.map(r3) })), // reference bodies: what an enclosure must contain
    errors: Object.entries(S.result?.status || {}).filter(([, v]) => v.ok === false).map(([k, v]) => ({ feature: S.project.features.find((x) => x.id === k)?.name, error: v.error })),
    param_values: S.result?.params,
  };
  try {
    let base = S.project;
    const ans = await askModel({
      signal: ac.signal, cfg: S.cfg, history: S.chat, prompt, project: S.project, summary,
      selection: { focus: focusForAI(S.focus, S.project), selected_feature: f ? f.id : null, selected_body: S.selBody, picked: S.pick ? { point: S.pick.point.map(r2), normal_axis: axisOf(S.pick.normal), body: S.pick.body } : null },
      tools: agentTools(),
      afterApply: (r) => {
        base = S.project; // what these ops were applied to
        if (usesOcct(r.project)) return r; // the B-rep build is async in a worker; the result is checked after it is applied
        const res = build(r.project, wasm);
        const newBad = Object.entries(res.status).filter(([k, v]) => v.ok === false && !pre.includes(k));
        const msg = newBad.map(([k, v]) => `"${r.project.features.find((x) => x.id === k)?.name}": ${v.error}`).join('; ');
        res.dispose();
        if (newBad.length) throw new Error('Build errors after applying: ' + msg);
        return r;
      },
    });
    thinking(null);
    if (ans.stopped) { say('Stopped. Nothing was changed.'); return; }
    if (ans.away) { S.busy = true; try { await rulesTurn(prompt, { convNote, away: ans.why }); } finally { S.busy = false; } return; }
    if (!ans.out) { blip(150, 0.15); const lp = awayPlan(prompt, S.project, { bodies: usedBodies() }); say('✕ ' + ans.why, lp.understood ? h('div', { class: 'chips' }, h('button', { class: 'chip', type: 'button', 'data-act': 'rules', title: 'Read it without the AI', onclick: () => rulesTurn(prompt, { convNote, away: ans.why }) }, 'Use rules instead')) : undefined); return; }
    const out = ans.out; S.busy = true;
    S.chat.push({ role: 'user', content: 'REQUEST: ' + prompt }, { role: 'assistant', content: out.assistantText });
    S.chat = S.chat.slice(-8);
    const env = { S, rebuildDone }, check = out.res.log.length > 0 && reshapes(S.project, out.plan.ops), was = check ? await failingRows(env) : null, steps = stepState(S);
    if (out.res.log.length) { out.res = landed(S.project, base, out.res, out.plan.ops, 'ai'); commit(out.res.project); blip(980); } const step = stepMark(S);
    const undoBtn = out.res.log.length ? undoLink(UNDO, step) : null;
    const want = ['thermal', 'airflow', 'structural'].includes(out.plan.run) ? out.plan.run : null;
    const bad = out.res.log.length ? await containmentVerdict() : null; // bodies made around the device must contain it: say so instead of "Designed…"
    const guarded = out.res.log.some((l) => /enclosure/.test(l)) && Object.values(S.project.assets || {}).some((a) => a && a.kind === 'assembly'), v = !bad && !guarded && out.res.log.length ? await afterEdit(env, { was: steps, rows: was, ops: out.plan.ops }) : '';
    const depth = out.res.log.length ? depthText(base, out.res.project) : '';
    if (bad) say(convNote ? convNote + ' ' + bad : bad, h('div', { class: 'log' }, out.res.log.map((l) => h('code', {}, l)), undoBtn));
    else if (v.failed) say((convNote ? convNote + ' ' : '') + '✕ ' + v.text, h('div', { class: 'log' }, out.res.log.map((l) => h('code', {}, l)), undoBtn));
    else say((convNote ? convNote + ' ' : '') + (out.plan.explanation || 'Done.') + (depth ? ' ' + depth : '') + (want ? ` Running ${want === 'thermal' ? 'the heat' : want} analysis…` : ''), h('div', { class: 'log' }, out.res.log.map((l) => h('code', {}, l)), undoBtn, out.res.log.some((l) => /enclosure/.test(l)) ? nextStrip() : null));
    inp.value = ''; chromeEnv.syncPrompt && chromeEnv.syncPrompt();
    if (bad || v.failed) return;
    if (guarded) await designGuard({ lead: convNote }); else if (v) addNote(v.text, null, replyCard ? replyCard.id() : 0);
    const kf = guarded ? kernelNote(S) : null; // the kernel could not build it: say so, the ops stay undoable
    if (kf) say('✕ ' + kf, h('div', { class: 'log' }, undoLink(UNDO, step)));
    else if (want) { await rebuildDone(); await openAnalysis(want, { run: true }); }
  } catch (e) { say('✕ ' + String(e.message || e)); blip(150, 0.15); }
  finally { thinking(null); }
}

function setTheme(t) { S.theme = t; document.body.classList.toggle('light', t === 'light'); view.setTheme(t); statusBarFor(t); store.set('theme', t); if (panes) setTimeout(() => panes.theme(), 0); }

// ───────────────────────── boot ─────────────────────────
let bootFailed = false;
async function boot() {
  wasm = await Module({ wasmBinary: wasmBin }); wasm.setup();
  // the saved project is read first: without 3D graphics Forge cannot open, and the work must still be within reach (src/no-graphics.js)
  const stuck = startGuard.begin(); // the last two starts never finished: most likely the saved project was too much for this device
  let proj = await work.load();
  const seen = { onGraphics: (back) => say(back ? 'The 3D view is back.' : 'This device switched the 3D view off for a moment. It comes back by itself; your work is safe.') };
  try { view = createView($('#vp'), { ...seen, onPick, getOpenings: () => openingPickBoxes(S.project), isPicking: () => !!S.focusPick, onContext, onProbe: (p) => extUi && extUi.showProbe(p), onHover, tapMeasures: () => S.mode === 'measure', onCamera: (c) => { hoverCam = c.name; chromeEnv.onCamera && chromeEnv.onCamera(c); } }); }
  catch (e) { console.error(e); bootFailed = true; startGuard.done(); document.body.append(noGraphicsCard({ h, project: proj, save: (blob, name) => saveFile(blob, name, { askTap: askTapWith(h) }), reload: () => location.reload() })); return; }
  buildToggles();
  addEventListener('pagehide', () => { if (!bootFailed) startGuard.done(); }); // closed or reloaded by the person, not by a crash
  if (stuck && proj && await keep.setAside(JSON.stringify(proj))) proj = null; else if (stuck) startGuard.done();
  const startQ = new URLSearchParams(location.search).get('start');
  // first visit (nothing saved): the Pi Zero starter, or (START_EMPTY, owner decision pending) an empty project and the start card. ?start=box opens the plain box and lid and ?start=pizero the Pi Zero example (tests)
  S.project = proj && proj.features ? migrate(proj) : startQ === 'box' ? wizardProject({ name: 'Enclosure' }) : startQ === 'pizero' ? starterProject() : startEmpty() ? emptyProject() : starterProject();
  S.start = isEmptyProject(S.project);
  S.project.bodies = S.project.bodies || {};
  openUnits(S.project); // a project saved with units opens in them
  let saw = false;
  try { const c = JSON.parse(store.get('cfg') || 'null'); if (c) { S.cfg = currentModel({ ...S.cfg, ...c }); delete S.cfg.own; ownKeys.load({ ...c, ...S.cfg }); if (!needsKey(S.cfg)) S.cfg.key = ''; saw = true; } } catch (_) {}
  if (!saw && window.claude) hostedSample().then((s) => { if (s && !S.cfg.key) S.cfg.provider = 'claude'; });

  $('#pname').addEventListener('change', (e) => { const np = clone(S.project); np.name = e.target.value || 'Untitled'; commit(np); });
  $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#new').onclick = newProject; $('#wclose').onclick = () => $('#wizard').close();
  const modelsUi = mountModels({ h, $, S, say, blip, applyCfg: (c) => { S.cfg = { ...S.cfg, ...c }; ownKeys.put(S.cfg.provider, S.cfg); store.set('cfg', JSON.stringify({ ...S.cfg, key: '', own: ownKeys.stored(keysKept()) })); if ($('#settings').open) fillAi(); ux && ux.refresh(); noKeyLine && noKeyLine.refresh(); } });
  $('#s-keys').onclick = () => chromeEnv.openShortcuts();
  $('#s-models').onclick = () => modelsUi.open(); $('#modelsclose').onclick = () => $('#modelsdlg').close();
  $('#gear').onclick = openSettings; $('#sclose').onclick = () => { if (saveSettings()) $('#settings').close(); };
  $('#settings').addEventListener('close', () => { offlineUi && offlineUi.dismissFirst && offlineUi.dismissFirst(); }); // Done or Esc: the first-run offline note goes with the no-key line (the demo script, step 0)
  $('#s-provider').addEventListener('change', () => { // every provider has its own key, address and model
    const to = $('#s-provider').value, v = ownKeys.swap(shownProv, { key: $('#s-key').value.trim(), base: $('#s-base').value.trim(), model: $('#s-model').value.trim() }, to, PROVIDERS[to].model); shownProv = to;
    $('#s-key').value = v.key; $('#s-base').value = v.base; $('#s-model').value = v.model; keyLabel(); $('#s-key-st').textContent = ''; $('#s-key-st').className = ''; });
  $('#s-base').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  $('#s-eye').onclick = () => { const k = $('#s-key'), show = k.type === 'password'; k.type = show ? 'text' : 'password'; $('#s-eye').textContent = show ? 'Hide' : 'Show'; $('#s-eye').setAttribute('aria-pressed', String(show)); $('#s-eye').setAttribute('aria-label', show ? 'Hide key' : 'Show key'); };
  $('#s-test').onclick = testKeyNow;
  $('#s-key').addEventListener('input', () => { $('#s-key-st').textContent = ''; $('#s-key-st').className = ''; });
  $('#theme').onclick = (e) => { const to = S.theme === 'light' ? 'dark' : 'light'; rippleTheme(() => setTheme(to), originOf(e.currentTarget || $('#theme'), innerWidth, innerHeight)); blip(620); }; // the new theme spreads from the button like a ripple (src/theme-ripple.js)
  $('#s-model').addEventListener('input', (e) => { e.target.dataset.touched = '1'; });
  $('#kernel').onchange = (e) => { const np = clone(S.project); np.settings.kernel = e.target.value; commit(np); blip(640); };
  const template = async (t) => {
    if (t === 'box') return openWizard(); // the plain box and lid keeps its own dialog; it asks before it replaces anything
    if (!isEmptyProject(S.project) && !await confirmReplace('New from template')) return;
    if (t === 'pi-zero-2w') { const p = piZeroProject(); p.sample = t; forget(S, askFocus); commit(p); showSheet(matchMedia('(max-width:899px)').matches ? 'none' : 'check'); blip(980); say('Pi Zero 2 W enclosure loaded. Outline, holes and ports are from the official drawing; heights are assumed. The first build loads the exact curves once.', undefined, { passive: true }); }
    if (t === 'pcb-enclosure') { const p = pcbEnclosureProject(); p.sample = t; forget(S, askFocus); commit(p); showSheet(matchMedia('(max-width:899px)').matches ? 'none' : 'check'); blip(980); say('PCB enclosure template loaded. The board is invented. The first build loads the exact curves once.', undefined, { passive: true }); }
  };
  const pickFile = mountBoardImport($('#file'), {
    hint: $('#impasm small'),
    accepts: { start: START_ACCEPT }, // the start card's Upload a PCB takes a STEP, an IDF pair, an STL or OBJ
    onFile: (file, kind) => {
      if (kind) { S.asmPending = kind === 'assembly'; S.startPick = kind === 'start'; }
      return doImport(file);
    },
    onIdf: openIdf,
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
    const gap = toolGap(S.project, t, f.mode); if (gap && gap.why) { say(`${(TYPES[t] || {}).label || t}: ${gap.why.toLowerCase()}. Nothing was changed.`); blip(150, 0.1); return; }
    if (gap) np.settings.kernel = gap.fix;
    putStep(np, f); if (!commitHeld(np)) return; S.sel = f.id; blip(900); showSheet('insp'); if (gap) say('Changed to exact curves, which this step needs. Undo goes back.');
  };
  const exp = $('#expm');
  $('#exp').onclick = (e) => { // the list is there from the start: a file waits for the build (built()), and the project itself needs none
    e.stopPropagation(); exp.textContent = '';
    const item = (t, fn) => exp.append(h('button', { class: 'mi', onclick: () => { exp.hidden = true; fn(); } }, t));
    for (const x of exportList(S.result)) item(x.label, () => (x.kind === '3mf' ? exportsFor().threeMF() : x.kind === 'report' ? exportsFor().report() : doExport(x.kind, x.body)));
    const stands = frameText(S.project); if (stands) { const [ib, it] = tipToggle(stands); ib.id = 'exp-frame'; exp.append(h('div', { class: 'exnote', onclick: (e) => e.stopPropagation() }, 'Where the files stand', ib, it)); }
    const lic = licence(); if (lic.state.mode !== 'licensed') exp.append(h('div', { id: 'exp-lic', 'data-mode': lic.state.mode }, lic.line())); // the trial days left, quietly, under the list
    if (matchMedia('(max-width:899px)').matches) { $('#hsec').classList.remove('open'); togglePop(exp, $('#hmore'), 'below'); return; } // phone: the "..." menu closes first and the list opens under its button, never on top of it
    const open = exp.hidden; closePops(); exp.hidden = !open;
  };
  document.addEventListener('click', () => { exp.hidden = true; if (!press.fresh()) $('#ctxmenu').hidden = true; });
  // a finger on the view: what its press opened (a sheet, the menu) is not pressed by the rest of the same press, however late that comes
  addEventListener('pointerdown', (e) => press.down(e.pointerType, e.target.tagName === 'CANVAS' && $('#vp').contains(e.target)), true);
  addEventListener('keydown', () => press.down('key', false), true);
  for (const t of ['mousedown', 'mouseup', 'click']) addEventListener(t, (e) => { if (!e.isTrusted || !press.stray($('#vp').contains(e.target))) return; e.preventDefault(); e.stopImmediatePropagation(); if (t === 'click') { closePops(); exp.hidden = true; } }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') exp.hidden = true; }); // Escape closes the desktop Export list, so the next click on Export opens it (it used to toggle it closed)
  addEventListener('wheel', () => { $('#ctxmenu').hidden = true; }, { passive: true });
  $('#send').onclick = () => { if (S.asking) { S.asking.abort(); blip(300); } else sendPrompt(); };
  document.querySelectorAll('[data-pane]').forEach((b) => b.onclick = () => { if (pageOf(b.dataset.pane) !== 'design') showSheet(b.dataset.pane); else { S.pane = b.dataset.pane; renderPanes(); } blip(700); });
  document.querySelectorAll('[data-gz]').forEach((b) => b.onclick = () => setGizmo(b.dataset.gz));
  $('#edges').onclick = (e) => { view.setEdges(e.currentTarget.checked); blip(620); };
  document.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => setMode(b.dataset.mode));
  document.querySelectorAll('.ptabs [data-sec]').forEach((b) => b.onclick = () => { showSheet(b.dataset.sec); blip(740); }); // the phone's panel strip: Inspect (More has its own menu)
  document.querySelectorAll('#moremenu [data-sec]').forEach((b) => b.addEventListener('click', () => { showSheet(b.dataset.sec); blip(740); }));
  const mountChromeNow = () => {
    chromeEnv = { S, askFocus, view, h, blip, store, setMode, openKernel, template, pickFile: (kind, again = null) => { S.asmReplace = again; pickFile(kind); }, recent: () => projects.show(), send: sendPrompt, centre: () => { if (!runAction('frame')) view.fit(); }, setView: (n) => { view.setView(n); blip(620); } };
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
  addEventListener('input', (e) => { if (e.target && e.target.matches && e.target.matches('input[type=number]')) e.target._typing = true; }, true); // a number box being typed in keeps its own undo
  addEventListener('change', (e) => { if (e.target) e.target._typing = false; }, true);
  addEventListener('focusin', (e) => { if (e.target) e.target._typing = false; }, true);
  addEventListener('keydown', (e) => {
    const t = e.target, idU = keymap.match(e);
    // never while typing in a field; but undo and redo reach the project from a control whose value is already applied (a select, a checkbox, a slider, or a
    // number box after Enter or Tab): an analysis setting is an op on the project, and Ctrl+Z there used to do nothing (r17)
    const applied = t && t.matches && (t.matches('select,input[type=checkbox],input[type=radio],input[type=range]') || (t.matches('input[type=number]') && !t._typing));
    if (t && ((t.matches && t.matches('input,select,textarea')) || t.isContentEditable) && !((idU === 'undo' || idU === 'redo') && applied)) return;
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
      if (S.result?.kernel !== 'occt') throw new ExtError('E_UNAVAILABLE', NEEDS_EXACT);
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
  if (!renderEnabled()) { for (const s of ['#pt-render', '#p-render', '#sg-img', '#s-img-note', '#s-img-box']) { const el = $(s); if (el) el.remove(); } const ip = $('#s-img-provider'); if (ip) (ip.closest('label') || ip).remove(); } // a build with the Render switch off (src/render/flag.js): no tab, pane or image settings
  // the pop-out windows (src/popout.js): the page tabs are MODEL, LOOPS, ANALYSIS; an unselected tab dragged out becomes a window holding that page
  { const home = { p: null, next: null, r: null, rn: null }, homeR = { p: null, next: null };
    popout = mountPopout({ S, $, h, store, view, blip, onChange: (p) => { if (pageTabs) pageTabs.paint(); if (p === 'analysis' || p === 'loops' || p === 'reports' || p === 'render') renderPanes(); },
      adapters: {
        loops: { enter: (body) => loopsPage && loopsPage.host(body), leave: () => loopsPage && loopsPage.host(null) },
        render: { enter: (body) => { const rp = $('#p-render'); if (!home.r) { home.r = rp.parentNode; home.rn = rp.nextSibling; } body.append(rp); rp.hidden = false; if (renderUi) renderUi.refresh(); },
          leave: () => { const rp = $('#p-render'); if (home.r) { home.r.insertBefore(rp, home.rn && home.rn.parentNode === home.r ? home.rn : null); home.r = null; } rp.hidden = S.pane !== 'render'; } },
        analysis: { enter: (body) => { const ap = $('#p-analyze'); if (!home.p) { home.p = ap.parentNode; home.next = ap.nextSibling; } body.append(ap); ap.hidden = false; },
          leave: () => { const ap = $('#p-analyze'); if (home.p) { home.p.insertBefore(ap, home.next && home.next.parentNode === home.p ? home.next : null); home.p = null; } ap.hidden = S.pane !== 'analyze'; } },
        reports: { enter: (body) => { const rp = $('#p-reports'); if (!homeR.p) { homeR.p = rp.parentNode; homeR.next = rp.nextSibling; } body.append(rp); rp.hidden = false; },
          leave: () => { const rp = $('#p-reports'); if (homeR.p) { homeR.p.insertBefore(rp, homeR.next && homeR.next.parentNode === homeR.p ? homeR.next : null); homeR.p = null; } rp.hidden = S.pane !== 'reports'; } },
      } }); }
  pageTabs = mountPageTabs({ S, $, blip, showSheet, getAnalyze: () => analyzeUi, onPage: (p) => { if (loopsPage) loopsPage.sync(); if (renderUi) renderUi.sync(p); if (reportsUi) reportsUi.page(p); }, pop: popout });
  analyzeUi = mountAnalyze({ openAnalysis, ensureBuiltin, noEnclosure, needEnclosure, h, $, S, view, closeSheet: () => { if (matchMedia('(max-width:899px)').matches) showSheet('none'); }, tip: tipToggle, say, blip, runner: analysisRunner, extUi, client: runnerClient, snapshot: () => view.snapshot(), download,
    afterRun: (r, d) => afterRunStrip({ h, project: S.project, result: r, kind: d && /thermal-3d/.test(d.item.id) ? 'thermal3d' : d && /thermal/.test(d.item.id) ? 'thermal' : d && /airflow/.test(d.item.id) ? 'airflow' : 'other', act: nextAct }),
    lastChange: () => S.undoL[S.undoL.length - 1] || null,
    // the per-flag history (A6e): a run the user started is recorded as a typed op WITHOUT an undo step or a rebuild of its own (it is part of the document, saved with it, and an undo restores the document as it was)
    recordRisk: (ops) => { S.project = applyOps(S.project, ops, { actor: 'user' }).project; saveWork(); return true; },
    commitOps: (ops, how) => { try { commit(applyOps(S.project, ops, { actor: 'user' }).project, how); return true; } catch (e) { say(String(e.message || e)); blip(200, 0.08); return false; } } });
  registry.subscribe(() => { resolver.clear(); });
  // the Reports page (src/reports-page.js): space, clearances and the picked analyses of whichever enclosure exists; offline, no AI key needed
  reportsUi = mountReports({ S, h, $, tip: tipToggle, say, blip, download, slug, getOcct, built, runner: analysisRunner, ensureBuiltin, BUILTIN, whenBuilt: () => buildGate.whenReady(), loadImporter: () => loadOcct(''), reportHtml: (x) => exportsFor().reportHtml(x) });
  reportsUi.page(pageOf(S.pane)); // a page restored at load: a phone opens Reports on its peek bar

  setTheme(S.theme);
  const loopAct = createActivity(store);
  loopPane = mountLoopPane({ steps: S, confirmReplace, act: loopAct, library: createLibrary(store), download, h, $, root: $('#p-loop'), getProject: () => S.project, getCfg: () => S.cfg, getWasm: () => wasm, getOcct, getExt: () => resolver, getRiskEntries: () => (resolver && S.result ? resolver.analysisFlags(S.project, S.result) : []), getImages: loopImages, commit, undo: async () => { if (await confirmDialog({ title: 'Revert loop result', confirmLabel: 'Revert', lose: [`The applied loop result: ${S.undoL[S.undoL.length - 1] || 'the last change'}`], note: 'It goes back to the project as it was before the loop applied it.' })) undo(); }, say, blip, needsKey, noModel, openSettings });
  // Loops page: the model window shows one outcome at a time. A preview is built from the outcome's project WITHOUT touching the document (S.project, undo stack,
  // S.result stay as they are); restore() puts the current model back. The B-rep kernel and extension features build in a worker, so those outcomes show a summary only.
  const loopPreview = (() => {
    let prev = null;
    const mesh = (p) => !usesOcct(p) && !hasExtFeatures(p);
    const summarize = (p, r) => {
      const own = !r; if (own) r = runBuild(p);
      try {
        const c = runChecks(p, r), bs = c.metrics.bodies || [], d = [0, 1, 2].map((i) => Math.max(...r.bodies.map((b) => b.bbox.max[i])) - Math.min(...r.bodies.map((b) => b.bbox.min[i])));
        const w = weightOf(p, bs.map((b) => ({ name: b.name, volume: b.volume_mm3 }))), hard = c.checks.filter((x) => !advises(x)), ok = hard.filter((x) => x.pass).length;
        return { size: r.bodies.length ? d.map((v) => Math.round(v * 10) / 10).join(' × ') + ' mm' : 'empty', mass: `~${Math.round(w.grams * 10) / 10} g (${w.text})`, checks: `${ok}/${hard.length} pass` };
      } catch (e) { return { size: 'n/a', mass: 'n/a', checks: 'n/a' }; } finally { if (own && r.dispose) r.dispose(); }
    };
    return {
      summarize: (p) => (mesh(p) ? summarize(p) : { size: 'n/a', mass: 'n/a', checks: 'n/a' }),
      show(p) {
        if (!mesh(p)) { this.restore(); return { unsupported: 'An outcome with exact curves or a package is shown as a summary only.', summary: null }; }
        const r = runBuild(p); view.setResult(r, meta()); if (prev) prev.dispose && prev.dispose(); prev = r;
        return { summary: summarize(p, r) };
      },
      restore() { if (!prev) return; if (S.result) view.setResult(S.result, meta()); prev.dispose && prev.dispose(); prev = null; },
    };
  })();
  loopsPage = mountLoopsPage({ S, $, h, store, pop: popout, pane: loopPane, act: loopAct, preview: loopPreview, hist: () => (loopPane.library ? loopPane.library.history() : []), say, blip });
  loopsPage.sync();
  if (renderEnabled()) imgSettings = imageSettings({ $, store }); if (imgSettings) imgSettings.wire();
  if (renderEnabled()) renderUi = mountRender({ S, $, h, view, store, tip: tipToggle, blip, download, imgCfg: () => imgSettings.get(), textReady: () => !noModel(S.cfg), textName: () => PROV_NAME[S.cfg.provider] || S.cfg.provider,
    callText: (messages, signal, system) => callModel(S.cfg, messages, signal, system), openSettings, isPopped: (p) => !!(popout && popout.isOut(p)) });
  layersPanel = createLayersPanel({ h, S, $, blip, say, tip: tipToggle, typeOf, refreshSel, showSheet, openMenu: openRowMenu, moveFeature, renameFeature, renameBody, setFeatureFlag, setBodyFlag, bulk,
    extName: (f) => projectEntry(S.project, f.ext)?.name || f.ext || 'extension', renderPcb: (box) => renderPcbSection(box, { h, S, commit, blip, say, view, tip: tipToggle, syncAssemblies, renderPanes, nextStrip, undo, updateGizmo, showSheet,
      design: (id, opts) => { const go = () => { try { const r = applyOps(S.project, [{ op: 'design_enclosure', asset: id, ...opts }], { actor: 'user' }); S.fitted = false; S.solo = null; S.asmDesign = null; /* the form shows the new enclosure's values */ commit(r.project); blip(980); say('Designed a fitted enclosure. The first build loads the B-rep kernel (once).', h('div', { class: 'log' }, r.log.map((l) => h('code', {}, l.replace(/^~ /, ''))), undoLink(UNDO), nextStrip())); designGuard(); } catch (e) { say('✕ ' + e.message); blip(200, 0.08); } };
        if (matchMedia('(max-width:899px)').matches) { showSheet('none'); requestAnimationFrame(() => setTimeout(go, 0)); } else go(); /* on a phone the sheet would hide the result and the next steps: it closes at the press, the work starts after the next paint, however long it takes */ },
      reimport: (id) => { chromeEnv.pickFile ? chromeEnv.pickFile('assembly', id) : null; }, review: (kind) => reviewUi && reviewUi.start({ kind }) }) });
  askFocus = mountAskFocus({ S, $, say, blip, fold: () => { if (chromeEnv && chromeEnv.foldAsk) chromeEnv.foldAsk(); }, mark: (pts) => view.setMarks(pts), run: (t) => { if (S.busy) return; S.focusChip = true; $('#ask').value = t; sendPrompt(); } });
  replyCard = mountReplyCard({ S, h, $, gate: buildGate, send: (t) => { $('#ask').value = t; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); sendPrompt(); }, pickPart: () => { chromeEnv.openAsk && chromeEnv.openAsk(); const pk = $('#pf-pick'); if (pk && pk.getAttribute('aria-pressed') !== 'true') pk.click(); }, undo, more: () => openPicker(), after: () => afterEditStrip({ h, act: nextAct, hasEnclosure: S.project.features.some((f) => f.type === 'enclosure') }) });
  // a new reply takes the bottom row over the selection that is current NOW: the next selection that differs from it (even one made again after a deselect
  // that never redrew the bar) makes the reply yield; a key left over from an older selection must not swallow it
  $('#reply').addEventListener('replyshown', () => { const b = $('#selbar'); refreshBar.key = b && !b.hidden && S.project ? selLabel() : ''; refreshBar.ref = refreshBar.key ? S.asmSel || S.pick || null : null;
    // the answer to a tap on the selection bar itself (Isolate, Frame…) leaves the bar where it is: the person is still working with that selection
    if (refreshBar.key && performance.now() - (refreshBar.actAt || -1e9) < 1500 && replyCard) replyCard.settle(); });
  reviewUi = mountReview({ S, h, say, card: () => replyCard, applyOps, commit, runLocalPlan, blip, renderPanes, noModel: () => noModel(S.cfg), cfg: () => S.cfg, reviewOn: () => store.get('reviewAI') !== '0', online: () => navigator.onLine !== false,
    callModel: (...a) => callModel(...a), explain: explainModelError, provName: () => PROV_NAME[S.cfg.provider] || S.cfg.provider, encloseModel,
    images: () => renderViews(view, S, { width: 320, height: 240, quality: 0.7, views: [['iso', 'Iso'], ['top', 'Top']] }).images });
  ux2 = mountUx2({ S, $, h, store, closeSheet: () => showSheet('none') });
  ux = mountUx({ S, $, h, noModel: () => noModel(S.cfg), view, closeSheet: () => showSheet('none'), openSettings, aiLabel: () => PROV_NAME[S.cfg.provider] || S.cfg.provider });
  noKeyLine = mountNoKeyLine({ S, $, h, noModel: () => noModel(S.cfg), openSettings });
  const hintRow = mountHintRow({ $, nokey: noKeyLine });
  mountChromeNow();
  startCard = mountStartCard({ S, h, tip: tipToggle, setIcon, upload: () => chromeEnv.pickFile('start'), example: loadExample, recent: () => projects.show(), hasRecent: () => projects.count(), nokey: noKeyLine, restore: () => hintRow.sync() });
  const hasFile = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  addEventListener('dragover', (e) => { if (hasFile(e)) e.preventDefault(); });
  addEventListener('drop', (e) => {
    if (!hasFile(e)) return; e.preventDefault();
    if ([...document.querySelectorAll('dialog[open]')].some((d) => d.matches(':modal'))) return; // a dialog is open: the file is not for the project
    uploadFiles(e.dataTransfer.files);
  });
  openFilePickers(); // phones grey out .step and .stl in a filtered picker
  appUi = mountApp({ $, h, tip: tipToggle, blip, keep, whole: () => work.whole, native: nativePlatform(), saveProject: saveProjectFile, hasProject: () => !isEmptyProject(S.project), hasLicence: () => licence().state.mode === 'licensed' });
  offlineUi = mountOffline({ $, h, setIcon, setTip, togglePop, blip, tip: tipToggle, native: nativePlatform(), install: appUi, beforeReload: () => { saveChanged(); return work.flush(); } });
  // a phone may close a page it put in the background, a build still running included: keep the project as it is now
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && document.body.classList.contains('ready')) saveChanged(); });
  mountBack();
  licence(); // the Settings row, the trial start recorded on this device, a saved licence checked (offline)
  viewportFx = mountViewport({ $ });
  mountTabStrips(); mountVignette(); mountPanelStyle(); mountAlign(); mountLook(); // last, so its id-weighted rules settle the panel and popover
  renderTop(); renderKState(); buildGate.start(); rebuild().catch((e) => { console.error(e); buildGate.done(); }); showSheet(matchMedia('(max-width:899px)').matches ? 'none' : 'layers'); pageTabs.restore();
  starterHint();
  window.__af = { get licence() { return licence(); }, get review() { return reviewUi; }, get render() { return renderUi; }, dropToBed, get reports() { return reportsUi; }, ask: (t) => { $('#ask').value = t; chromeEnv.syncPrompt && chromeEnv.syncPrompt(); return sendPrompt(); }, popout, updateGizmo, refreshSel, infoFor, exportsFor, loopImages, get offline() { return offlineUi; }, replyCard, buildGate, ux, get loops() { return { library: loopPane && loopPane.library, canvas: loopPane && loopPane.canvas }; }, viewport: { setKeyboard: (px) => viewportFx.setKeyboard(px) }, openAnalysis, analyze: analyzeUi, S, ext: { registry, host: extHost, resolver, panes, ui: extUi }, rebuild, applyOps, commit, renderPanes, build: () => build(S.project, wasm), view, doExport, toSTEP, writeDelta, getOcct, runCard };
  document.body.classList.add('ready'); readyNative();
  if (work.unread) offerUnread(); else offerAside();
  tabs.watch(window, behind);
}
boot().catch((e) => { bootFailed = true; console.error(e); document.body.append(h('pre', { class: 'fatal' }, 'Failed to start: ' + e.message)); });
