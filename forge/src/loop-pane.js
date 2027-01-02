// The "Loop" pane: run the design loop (loops/enclosure-design.loop.json) against the open project, watch it work, and
// pick a result. DOM only; the loop itself lives in design-loop.js and is headless-tested. Style canon: glass panels,
// monospace uppercase labels, explanatory copy behind `i` tips, sounds via the host's blip(), phone-first.

import { LOOP_DEFINITION, runDesignLoop, runVariants, takeover, DEFAULT_THRESHOLD } from './design-loop.js';
import { confirmDialog } from './confirm.js';
import { undoLink } from './undo-link.js';
import { advises } from '../../packages/core/src/labels.js';
import { featureLocked } from '../../packages/core/src/model.js';
import { mountLoopCanvas } from './loop-canvas.js';
import { nameOf, defaultsOf, openDraft, exportLoops, FORGE_KINDS, fitsForge, OUTCOME_LABEL, withoutUnavailable } from './loop-library.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};

const STATE_LABEL = {
  SUCCEEDED_VERIFIED: 'Done: every check passed', STOPPED_BUDGET: 'Stopped: budget used up', CANCELLED: 'Stopped by you',
  FAILED_SAFE: 'Failed safely', STOPPED_POLICY: 'Stopped by policy', SUCCEEDED_UNVERIFIED: 'Finished, not verified',
};

/** Read-only SVG of the loop graph; returns {el, setActive(nodeId|null)}. */
export function loopGraph(def = LOOP_DEFINITION, { sfx = '' } = {}) {
  const P = (n) => n.presentation || { x: 0, y: 0 };
  const W = 78, H = 30;
  const byId = Object.fromEntries(def.nodes.map((n) => [n.nodeId, n]));
  const gate = Object.fromEntries((def.gateways || []).map((g) => [g.gatewayId, g]));
  const xs = def.nodes.map((n) => P(n).x), ys = def.nodes.map((n) => P(n).y);
  const midY = (Math.min(...ys) + Math.max(...ys)) / 2, isBack = (e) => { const a = byId[e.fromNodeId], b = byId[e.toNodeId]; return !!(a && b && P(b).x < P(a).x - 1); };
  const above = (e) => P(byId[e.fromNodeId]).y <= midY; // a back edge loops over the top of the graph from an upper-row node, under the bottom from a lower-row node
  const nUp = def.edges.filter((e) => isBack(e) && above(e)).length, nDown = def.edges.filter((e) => isBack(e) && !above(e)).length;
  const x0 = Math.min(...xs) - 10, y0 = Math.min(...ys) - 18 - 12 * nUp, x1 = Math.max(...xs) + W + 10, y1 = Math.max(...ys) + H + 18 + 12 * nDown;
  const root = svg('svg', { viewBox: `${x0} ${y0} ${x1 - x0} ${y1 - y0}`, class: 'lgraph', role: 'img', 'aria-label': 'Design loop graph' });
  root.append(svg('defs', {}, svg('marker', { id: 'lg-arr' + sfx, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto' }, svg('path', { d: 'M0 0L8 4L0 8z', fill: 'currentColor' }))));
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const labels = []; let laneUp = 0, laneDown = 0;
  for (const e of def.edges) {
    const a = byId[e.fromNodeId], b = byId[e.toNodeId]; if (!a || !b) continue;
    const pa = P(a), pb = P(b), ay = pa.y + H / 2, by = pb.y + H / 2, back = isBack(e), cxa = pa.x + W / 2, cxb = pb.x + W / 2;
    let d, lx, ly;
    if (Math.abs(pb.x - pa.x) <= 1 && Math.abs(pb.y - pa.y) > 1) { // same column: a straight vertical
      const dn = pb.y > pa.y; d = `M${cxa} ${dn ? pa.y + H : pa.y} V${dn ? pb.y - 2 : pb.y + H + 2}`; lx = cxa; ly = (pa.y + pb.y + H) / 2;
    } else if (back) { // along its own lane outside the graph, into the same side of the target
      const up = above(e), yl = up ? minY - 6 - 12 * (++laneUp) : maxY + H + 6 + 12 * (++laneDown), y1s = up ? pa.y : pa.y + H, y1t = up ? pb.y - 2 : pb.y + H + 2;
      d = `M${cxa} ${y1s} V${yl} H${cxb} V${y1t}`; lx = (cxa + cxb) / 2; ly = yl;
    } else if (Math.abs(ay - by) < 1) { // same row: straight
      const sx = pa.x + W, ex = pb.x; d = `M${sx} ${ay} H${ex - 2}`; lx = (sx + ex) / 2; ly = ay;
    } else { // another row: leave the right side, turn in the gap between the rows (or the column gap), enter the left side
      const sx = pa.x + W, ex = pb.x, skip = ex - sx > W + 30;
      if (skip) { const lo = Math.min(pa.y, pb.y), hi = Math.max(pa.y, pb.y), chY = lo + H + (hi - lo - H) / 2; d = `M${sx} ${ay} H${sx + 10} V${chY} H${ex - 10} V${by} H${ex - 2}`; lx = (sx + ex) / 2; ly = chY; }
      else { const mx = (sx + ex) / 2; d = `M${sx} ${ay} H${mx} V${by} H${ex - 2}`; lx = mx; ly = (ay + by) / 2; }
    }
    root.append(svg('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.2, 'stroke-linejoin': 'round', 'marker-end': `url(#lg-arr${sfx})`, class: 'le' + (back ? ' back' : ''), 'data-from': e.fromNodeId, 'data-to': e.toNodeId }));
    if (e.gatewayId) {
      const g = gate[e.gatewayId];
      const label = g?.outcomes.find((o) => o.targetNodeId === e.toNodeId)?.label || (g?.defaultOrTerminalFailurePath?.targetNodeId === e.toNodeId ? g.defaultOrTerminalFailurePath.label : '');
      if (label) labels.push({ label, x: lx, y: ly });
    }
  }
  for (const L of labels) { // labels sit on a small pill over the wire so no line runs through the letters
    const w = Math.max(18, L.label.length * 5 + 8);
    root.append(svg('rect', { x: L.x - w / 2, y: L.y - 6, width: w, height: 12, rx: 6, class: 'llbg' }), svg('text', { x: L.x, y: L.y + 3, class: 'll', 'text-anchor': 'middle' }, L.label));
  }
  const boxes = {};
  for (const n of def.nodes) {
    const p = P(n), pass = !!n.config?.passthrough;
    const g = svg('g', { class: 'ln' + (pass ? ' pass' : '') + (n.category === 'HUMAN_DECISION' ? ' human' : ''), 'data-node': n.nodeId });
    g.append(svg('rect', { x: p.x, y: p.y, width: W, height: H, rx: pass ? 15 : 8 }), svg('text', { x: p.x + W / 2, y: p.y + H / 2 + 3.5, 'text-anchor': 'middle' }, n.config?.name || n.nodeId));
    root.append(g); boxes[n.nodeId] = g;
  }
  return { el: root, setActive: (id) => { Object.entries(boxes).forEach(([k, g]) => g.classList.toggle('active', k === id)); root.querySelectorAll('.le').forEach((p) => p.classList.toggle('live', !!id && (p.dataset.from === id || p.dataset.to === id))); } };
}

/**
 * @param {object} host { h, $, root, getProject, getCfg, getWasm, commit, undo, say, blip, needsKey, openSettings }
 */
export function mountLoopPane(host) {
  const { h, root } = host;
  const st = { running: false, run: null, ac: null, rounds: [], progress: null, state: null, approval: null, variants: null, vprog: [], result: null, applied: false, form: { goal: '', styleBrief: '', maxRounds: 4, threshold: DEFAULT_THRESHOLD, maxTokens: 120000, maxCost: 1, inPerM: '', outPerM: '', minWall: '', n: 1 } };
  let graph = loopGraph();
  const act = host.act || null, outcomes = new Map(), listeners = new Set(); let runId = null, activeNode = null, mine = null; const bases = new WeakMap(); // the project each result was made from
  const emit = () => { for (const f of listeners) f(); };
  const setActive = (id) => { activeNode = id; graph.setActive(id); emit(); };
  const lib = host.library;
  let selId = 'forge.enclosure-design';
  const selDef = () => (lib && lib.get(selId)) || LOOP_DEFINITION;
  const profileOpts = () => ({ models: !host.noModel(host.getCfg()) });

  const tipBtn = (text) => { const tip = h('div', { class: 'tip', hidden: true }, text); const btn = h('button', { class: 'i', type: 'button', title: text, 'aria-label': 'More about this', 'aria-expanded': 'false', onclick: (e) => { e.preventDefault(); tip.hidden = !tip.hidden; btn.setAttribute('aria-expanded', String(!tip.hidden)); } }, 'i'); return [btn, tip]; };
  const num = (k, label, opt = {}) => h('label', { class: 'lf' }, h('span', {}, label), h('input', { type: 'number', min: opt.min ?? 0, step: opt.step ?? 'any', value: st.form[k], placeholder: opt.ph || '', oninput: (e) => { const v = e.target.value; st.form[k] = v === '' ? '' : Number(v); } }));

  // ---- static form
  const goal = h('textarea', { rows: 2, placeholder: 'Goal, e.g. "snap-fit lid, add vents"', oninput: (e) => { st.form.goal = e.target.value; } });
  const brief = h('input', { placeholder: 'Style, e.g. "calm, rounded"', oninput: (e) => { st.form.styleBrief = e.target.value; } });
  const lockline = h('div', { class: 'lockline', hidden: true });
  const runBtn = h('button', { class: 'btn', onclick: () => start() }, 'Run loop');
  const stopBtn = h('button', { class: 'btn ghost', hidden: true, onclick: () => stop() }, 'Stop');
  const meters = h('div', { class: 'meters', hidden: true });
  const status = h('div', { class: 'lstate', hidden: true });
  const approvalBox = h('div', { class: 'approval', hidden: true });
  const trace = h('div', { class: 'trace' });
  const vbox = h('div', { class: 'variants', hidden: true });
  const after = h('div', { class: 'afterline', hidden: true });

  root.append(
    h('div', { class: 'lhead' }, h('span', { class: 'mono' }, 'Design loop'), ...tipBtn('A model proposes changes, Forge builds and checks them, and repeats until all pass. You approve; locked items never change.')),
    graph.el, goal, brief, lockline,
    h('div', { class: 'lgrid' },
      num('maxRounds', 'Rounds', { min: 1, step: 1 }), num('threshold', 'Score ≥', { min: 0, step: 0.5 }),
      num('maxTokens', 'Token cap', { min: 1000, step: 1000 }), num('maxCost', 'Cost cap $', { min: 0, step: 0.1 }),
      num('n', 'Variants', { min: 1, step: 1 }), num('minWall', 'Min wall mm', { min: 0, step: 0.1, ph: '1.2' })),
    h('div', { class: 'lrow' }, h('span', { class: 'mono' }, 'Prices $/M tokens'), ...tipBtn('Optional. Cost is counted only with a price per million tokens. Token counts are estimates (characters ÷ 4) unless the provider reports usage.')),
    h('div', { class: 'lgrid two' }, num('inPerM', 'In', { ph: 'e.g. 3' }), num('outPerM', 'Out', { ph: 'e.g. 15' })),
    h('div', { class: 'lrow' }, h('span', { class: 'mono' }, 'Variants'), ...tipBtn('N runs N independent loops in parallel. You pick one; it applies as one undo step. Cost is about N times.')),
    h('div', { class: 'lbtns' }, runBtn, stopBtn), meters, status, approvalBox, trace, vbox, after,
  );

  /** The loop that will run: the picked one, with optional steps this app lacks left out. Throws (with the reason) when it cannot run here. */
  function runnable() {
    const def = selDef(), fit = fitsForge(def, profileOpts());
    if (fit.outcome === 'UNSUPPORTED' || fit.outcome === 'BLOCKED') throw new Error(`"${nameOf(def)}" cannot run in Forge: ${fit.findings[0].requirement} (${fit.findings[0].observed}). ${fit.findings[0].remediation}.`);
    if (fit.outcome === 'DEGRADED') { host.say(`Running "${nameOf(def)}" without ${fit.findings.filter((f) => f.degraded).map((f) => f.requirement.split('(').pop().replace(')', '')).join(', ')}: this app does not have ${fit.findings.length === 1 ? 'it' : 'them'}.`); return withoutUnavailable(def, fit); }
    return def;
  }
  function record(o) { if (lib) lib.record({ loopId: selId, goal: st.form.goal.trim() || '(default goal)', ...o }); renderHistory(); renderLibrary(); }
  function lockCount() {
    const P = host.getProject();
    return (P.features || []).filter((f) => featureLocked(P, f)).length + (P.params || []).filter((p) => p.locked).length + Object.values(P.bodies || {}).filter((b) => b && b.locked).length;
  }
  function refresh() {
    const n = lockCount();
    lockline.hidden = !n; lockline.textContent = n ? `${n} locked item${n > 1 ? 's' : ''}: the loop cannot change ${n > 1 ? 'them' : 'it'}.` : '';
    runBtn.disabled = st.running; stopBtn.hidden = !st.running;
  }

  const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(Math.round(n)));
  function renderMeters() {
    const p = st.progress; meters.hidden = !p;
    if (!p) return;
    const rounds = st.rounds.filter((r) => !r.overBudget).length;
    const cells = [['Rounds', `${rounds}/${p.limits.rounds}`], ['Tokens', `${fmt(p.tokens)}/${fmt(p.limits.tokens)}${p.estimated ? ' ~' : ''}`], ['Cost', st.form.inPerM !== '' || st.form.outPerM !== '' ? `$${p.cost.toFixed(3)}/$${p.limits.cost}` : 'n/a'], ['Steps', `${p.steps}/${p.maxSteps}`]];
    meters.textContent = '';
    for (const [k, v] of cells) meters.append(h('div', {}, h('span', {}, k), h('b', {}, v)));
  }
  function renderTrace(rounds = st.rounds, into = trace) {
    into.textContent = '';
    for (const r of rounds) {
      if (r.overBudget) continue;
      const box = h('div', { class: 'round' + (r.passed ? ' ok' : '') });
      box.append(h('div', { class: 'rh' }, h('span', { class: 'mono' }, `Round ${r.n}`), r.score != null ? h('span', { class: 'sc' }, `score ${r.score}${r.threshold != null ? ' / ' + r.threshold : ''}`) : null, r.hardPassed != null ? h('span', { class: r.hardPassed ? 'good' : 'warn' }, r.hardPassed ? 'checks pass' : 'checks fail') : null));
      if (r.explanation) box.append(h('div', { class: 'ex' }, r.explanation));
      if (r.error) box.append(h('div', { class: 'warn' }, r.error));
      if (r.log && r.log.length) box.append(h('pre', { class: 'ops' }, r.log.join('\n')));
      else if (r.ops && !r.log) box.append(h('div', { class: 'faint' }, `${r.ops.length} op${r.ops.length === 1 ? '' : 's'} proposed…`));
      for (const c of r.checks || []) box.append(h('div', { class: 'ck ' + (c.pass ? 'good' : advises(c) ? '' : 'bad') }, h('span', {}, c.pass ? '✓' : advises(c) ? 'i' : '✕'), h('span', {}, `${c.label}: ${c.detail}`)));
      if (r.notes && r.notes.length) box.append(h('div', { class: 'faint' }, r.notes.join(' · ')));
      if (r.decision) box.append(h('div', { class: r.decision === 'approved' ? 'good' : 'warn' }, `You ${r.decision}${r.feedback ? ': ' + r.feedback : ''}`));
      into.append(box);
    }
  }
  function renderStatus() {
    status.hidden = !st.state;
    if (!st.state) return;
    status.textContent = ''; status.className = 'lstate ' + (st.state === 'SUCCEEDED_VERIFIED' ? 'good' : st.state === 'RUNNING' ? '' : 'warn');
    status.append(h('span', { class: 'mono' }, st.state.replace(/_/g, ' ')), STATE_LABEL[st.state] ? ' · ' + STATE_LABEL[st.state] : '');
    if (st.reason && st.state !== 'RUNNING' && st.state !== 'SUCCEEDED_VERIFIED') status.append(h('div', { class: 'faint' }, st.reason));
  }

  function askApproval(payload) {
    return new Promise((resolve) => {
      host.blip(880, 0.08);
      approvalBox.hidden = false; approvalBox.textContent = '';
      const fb = h('input', { placeholder: 'What should change?' });
      const done = (d) => { approvalBox.hidden = true; st.approval = null; resolve({ decision: d, feedback: fb.value.trim() || (d === 'rejected' ? 'Please rework it.' : '') }); };
      approvalBox.append(h('div', { class: 'mono' }, 'Approve to apply'), h('div', { class: 'ex' }, `Round ${payload.round} passed${payload.score != null ? ` (score ${payload.score})` : ''}. ${payload.explanation || ''}`), fb,
        h('div', { class: 'lbtns' }, h('button', { class: 'btn', onclick: () => done('approved') }, 'Approve and apply'), h('button', { class: 'btn ghost', onclick: () => done('rejected') }, 'Rework')));
      st.approval = { done };
    });
  }

  function common(def) {
    const f = st.form;
    const prices = f.inPerM !== '' || f.outPerM !== '' ? { inPerM: Number(f.inPerM) || 0, outPerM: Number(f.outPerM) || 0 } : null;
    return {
      definition: def, project: host.getProject(), cfg: host.getCfg(), wasm: host.getWasm(), occt: host.getOcct ? host.getOcct() : null, ext: host.getExt ? host.getExt() : null, goal: f.goal.trim() || 'Improve this enclosure so it passes every check.', styleBrief: f.styleBrief,
      threshold: f.threshold === '' ? DEFAULT_THRESHOLD : f.threshold, maxRounds: f.maxRounds || 4, maxTokens: f.maxTokens || undefined, maxCost: f.maxCost === '' ? undefined : f.maxCost, prices, minWall: f.minWall === '' || f.minWall == null ? undefined : f.minWall,
    };
  }

  async function start() {
    if (st.running) return;
    if (host.noModel(host.getCfg())) { host.say('The loop needs a model. Pick one in Settings, then run it.'); host.openSettings(); return; }
    let def; try { def = runnable(); } catch (e) { host.say('✕ ' + e.message); return; }
    Object.assign(st, { running: true, rounds: [], progress: null, state: 'RUNNING', reason: '', variants: null, result: null, applied: false, ac: new AbortController() });
    runId = act ? act.start({ loopId: selId, name: nameOf(def), goal: st.form.goal.trim() || '(default goal)' }) : null; st.runId = runId;
    vbox.hidden = true; after.hidden = true; refresh(); renderTrace(); renderStatus(); host.blip(660); emit();
    const base = host.getProject();
    let riskEntries; try { riskEntries = host.getRiskEntries ? await host.getRiskEntries() : undefined; } catch (_) { riskEntries = undefined; } // the durability flags of the current design, from the cache: the designer's first round sees them (src/analysis/register.js)
    const o = { ...common(def), signal: st.ac.signal, riskEntries };
    try {
      if ((st.form.n || 1) > 1) await runMany(o, base);
      else await runOne(o, base);
    } catch (e) { st.state = 'FAILED_SAFE'; st.reason = e.message || String(e); host.blip(150, 0.15); }
    if (act && runId && act.list().find((a) => a.id === runId)?.status === 'running') act.finish(runId, { state: st.state, status: st.state === 'FAILED_SAFE' ? 'failed' : 'done', summary: st.reason || '', rounds: st.rounds.filter((r) => !r.overBudget).length });
    setActive(null); st.running = false; st.ac = null; refresh(); renderStatus(); renderMeters(); emit();
  }

  async function runOne(o, base) {
    const run = runDesignLoop({
      ...o,
      onRound: (rounds) => { st.rounds = rounds.slice(); renderTrace(); renderMeters(); },
      onProgress: (p) => { st.progress = p; renderMeters(); },
      onEvent: (e) => { if (e.type === 'node:started') setActive(e.nodeId); },
      approve: askApproval, renderImages: host.getImages || undefined,
      // the one write to the user's project: a single commit, so one Undo reverts the whole loop result
      onExport: (project) => applyResult(project, base),
    });
    st.run = run;
    const r = await run.promise;
    st.rounds = r.rounds; st.state = r.state; st.reason = r.reason; st.result = r;
    record({ state: r.state, ok: r.ok, rounds: r.rounds.length, score: r.score, tokens: r.usage && r.usage.tokens, cost: r.usage && r.usage.cost, reason: r.reason });
    renderTrace(); host.blip(r.ok ? 990 : 200, 0.12);
    const prj = r.project || r.bestEffort;
    if (prj) bases.set(prj, base);
    if (runId) { outcomes.set(runId, [...(prj ? [{ key: 'result', label: r.project ? 'Result' : 'Best attempt', project: prj, ok: !!r.ok, score: r.score, rounds: r.rounds.length }] : []), ...r.rounds.filter((x) => !x.overBudget).map((x) => ({ key: 'round' + x.n, label: 'Round ' + x.n, project: null, ok: !!x.passed, score: x.score, rounds: 1, checks: x.checks }))]);
      act.finish(runId, { state: r.state, rounds: r.rounds.filter((x) => !x.overBudget).length, outcomes: prj ? 1 : 0, score: r.score ?? null, tokens: r.usage && r.usage.tokens, cost: st.form.inPerM !== '' || st.form.outPerM !== '' ? (r.usage && r.usage.cost) ?? null : null, summary: r.ok ? 'All checks passed' + (r.score != null ? ', score ' + r.score : '') : (r.reason || STATE_LABEL[r.state] || '') }); }
    emit();
    if (!r.ok && r.bestEffort) {
      after.hidden = false; after.textContent = '';
      after.append(h('span', {}, 'The loop did not finish. '), h('button', { class: 'lnk', onclick: () => applyResult(r.bestEffort, base, 'best attempt') }, 'Use the best attempt so far'));
    }
  }

  async function runMany(o, base) {
    const n = Math.min(Math.max(2, st.form.n), 6);
    st.vprog = Array.from({ length: n }, () => ({ rounds: [], progress: null }));
    const draw = () => {
      vbox.hidden = false; vbox.textContent = '';
      vbox.append(h('div', { class: 'mono' }, `Variants running: ${n}`));
      st.vprog.forEach((v, i) => vbox.append(h('div', { class: 'vrow' }, h('b', {}, `#${i + 1}`), h('span', {}, `round ${v.rounds.filter((r) => !r.overBudget).length}`), h('span', { class: 'faint' }, v.progress ? `${fmt(v.progress.tokens)} tok` : ''))));
    };
    draw();
    const list = await runVariants({
      ...o, n, onVariantRound: (i, rounds) => { st.vprog[i].rounds = rounds; draw(); }, onVariantProgress: (i, p) => { st.vprog[i].progress = p; draw(); },
    });
    record({ state: list.some((v) => v.ok) ? 'SUCCEEDED_VERIFIED' : 'STOPPED_BUDGET', ok: list.some((v) => v.ok), rounds: list.reduce((a, v) => a + v.rounds.length, 0), score: list.find((v) => v.ok)?.score ?? null, reason: `${n} variants` });
    st.variants = list; st.state = list.some((v) => v.ok) ? 'SUCCEEDED_VERIFIED' : 'STOPPED_BUDGET'; st.reason = list.some((v) => v.ok) ? '' : 'no variant passed every check';
    renderVariants(base); host.blip(list.some((v) => v.ok) ? 990 : 200, 0.12);
    for (const v of list) if (v.project) bases.set(v.project, base);
    if (runId) { outcomes.set(runId, list.map((v) => ({ key: 'v' + (v.index + 1), label: 'Variant ' + (v.index + 1), project: v.project || null, ok: !!v.ok, score: v.score, rounds: v.rounds.length, checks: v.checks }))); const best = list.find((v) => v.ok);
      act.finish(runId, { state: st.state, rounds: list.reduce((a, v) => a + v.rounds.length, 0), outcomes: list.length, score: best?.score ?? null, tokens: list.reduce((a, v) => a + ((v.usage && v.usage.tokens) || 0), 0), summary: best ? `Variant #${best.index + 1} passed every check` : 'No variant passed every check' }); }
    emit();
  }

  function renderVariants(base) {
    vbox.hidden = false; vbox.textContent = '';
    vbox.append(h('div', { class: 'mono' }, 'Variants'), ...tipBtn('Best first: variants that passed every check, then by score. “Use” applies that variant as one undoable step. A variant that did not finish is its best attempt and is marked partial.'));
    st.variants.forEach((v) => {
      const row = h('div', { class: 'vrow col' });
      const head = h('div', { class: 'vh' }, h('b', {}, `#${v.index + 1}`), h('span', { class: v.ok ? 'good' : 'warn' }, v.ok ? 'passed' : (v.partial ? 'partial' : v.state)), h('span', {}, `${v.rounds.length} round${v.rounds.length === 1 ? '' : 's'}`),
        v.score != null ? h('span', {}, `score ${v.score}`) : null, v.usage ? h('span', { class: 'faint' }, `${fmt(v.usage.tokens)} tok`) : null,
        h('button', { class: 'btn', disabled: !v.project, onclick: () => applyResult(v.project, base, `variant #${v.index + 1}`) }, 'Use'));
      row.append(head, h('div', { class: 'faint' }, v.hint || ''));
      const bad = (v.checks || []).filter((c) => !c.pass && !advises(c));
      if (bad.length) row.append(h('div', { class: 'warn' }, bad.map((c) => c.label).join(' · ')));
      const det = h('details', {}, h('summary', {}, 'Trace')); const tr = h('div', { class: 'trace' }); renderTrace(v.rounds, tr); det.append(tr); row.append(det);
      vbox.append(row);
    });
  }

  async function applyResult(project, from, what = 'result') {
    const now = host.getProject(), can = takeover({ base: bases.get(project) || from, now, result: project, mine });
    if (can === 'locked') { host.say('The result would change something you locked, so it was not applied.'); host.blip(150, 0.15); return false; }
    if (can === 'changed' && !await host.confirmReplace('Apply the loop result', ['Everything changed since the loop started. The result was made from the project as it was then'])) return false;
    mine = project;
    host.commit(project); st.applied = true; host.blip(900); if (act && runId) act.patch(runId, { applied: true, status: 'applied', summary: 'Applied ' + what });
    after.hidden = false; after.textContent = '';
    after.append(h('span', {}, `Applied ${what}. `), undoLink({ h, S: host.steps, undo: () => host.undo(), say: (t) => host.say(t) }, undefined, () => { after.hidden = true; }));
    return true;
  }

  function stop() { st.approval?.done && st.approval.done('rejected'); st.ac?.abort(); st.run?.cancel(); host.blip(300, 0.08); }

  // ===== views: Run (the form above), Library (a table of loops), History (a table of runs), Canvas (design a loop)
  const runView = h('div', { class: 'lview', id: 'lv-run' }); while (root.firstChild) runView.append(root.firstChild);
  const libView = h('div', { class: 'lview', id: 'lv-lib', hidden: true }), histView = h('div', { class: 'lview', id: 'lv-hist', hidden: true }), canvasView = h('div', { class: 'lview', id: 'lv-canvas', hidden: true });
  const VIEWS = [['run', 'Run', runView, 'Run the loop you picked'], ['lib', 'Library', libView, 'Loops you can run'], ['hist', 'History', histView, 'Every run, newest first'], ['canvas', 'Editor', canvasView, 'Design a loop']];
  const tabBtns = {}; let view = 'run';
  const tabs = h('div', { class: 'seg lv-tabs', role: 'tablist', 'aria-label': 'Loop views' }, VIEWS.map(([k, label, , tip]) => (tabBtns[k] = h('button', { class: 'ib', type: 'button', role: 'tab', title: tip, 'data-view': k, 'aria-selected': k === view ? 'true' : 'false', 'aria-pressed': k === view ? 'true' : 'false', onclick: () => show(k) }, h('span', { class: 'lb' }, label)))));
  function show(k) { view = k; root.dataset.view = k; emit(); for (const [key, , el] of VIEWS) { el.hidden = key !== k; tabBtns[key].setAttribute('aria-pressed', String(key === k)); tabBtns[key].setAttribute('aria-selected', String(key === k)); } if (k === 'lib') renderLibrary(); if (k === 'hist') renderHistory(); }
  root.dataset.view = view; root.append(tabs, runView, libView, histView, canvasView);
  const small = (t, fn, o = {}) => h('button', { class: 'chip', type: 'button', disabled: !!o.disabled, title: o.tip || t, onclick: fn }, t);
  const when = (t) => { const d = new Date(t); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };

  // the loop picked for the Run view: its graph, its name, its defaults
  const runHead = h('div', { class: 'lcur' });
  runView.prepend(runHead);
  function choose(id, { go = true } = {}) {
    if (!lib || !lib.get(id)) return; selId = id; const def = lib.get(id), d = defaultsOf(def);
    Object.assign(st.form, { ...(d.goal !== undefined ? { goal: d.goal } : {}), ...(d.styleBrief !== undefined ? { styleBrief: d.styleBrief } : {}), ...(d.threshold !== undefined ? { threshold: d.threshold } : {}), ...(d.maxRounds !== undefined ? { maxRounds: d.maxRounds } : {}) });
    goal.value = st.form.goal; brief.value = st.form.styleBrief || '';
    runView.querySelectorAll('.lgrid input').forEach((i) => { const lab = i.parentNode.firstChild && i.parentNode.firstChild.textContent; if (lab === 'Rounds') i.value = st.form.maxRounds; if (lab === 'Score ≥') i.value = st.form.threshold; });
    const g = loopGraph(def); graph.el.replaceWith(g.el); graph = g; emit();
    runHead.textContent = ''; runHead.append(h('span', { class: 'mono' }, 'Loop'), h('b', { class: 'lcur-name' }, nameOf(def)), small('Change…', () => show('lib'), { tip: 'Pick another loop from the library' }));
    if (go) show('run'); renderLibrary();
  }

  function renderLibrary() {
    if (!lib) return; libView.textContent = '';
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; const r = lib.importText(await f.text()); renderLibrary(); host.say(r.loops.length ? `Imported ${r.loops.length} loop${r.loops.length === 1 ? '' : 's'}${r.rejected.length ? `; ${r.rejected.length} could not be used: ${r.rejected[0].errors[0]}` : ''}.` : `Nothing imported: ${r.rejected[0] ? r.rejected[0].errors[0] : 'the file has no loops'}.`); host.blip(r.loops.length ? 900 : 200, 0.1); } });
    const mine = lib.list().filter((x) => x.source !== 'built-in');
    libView.append(h('div', { class: 'lbtns' }, small('New loop', () => { openCanvas(lib.draft('asoc.quick-pass', 'New loop')); }, { tip: 'Start a loop on the canvas' }), small('Import…', () => fileIn.click(), { tip: 'Import loop files' }), small('Export yours', () => host.download(new Blob([exportLoops(mine.map((x) => x.def))], { type: 'application/json' }), 'alloy-loops.json'), { disabled: !mine.length, tip: 'Download your loops' }), fileIn));
    const rows = lib.list().map(({ def, source, stats }) => {
      const steps = openDraft(def, FORGE_KINDS).steps.filter((s) => !['start', 'end'].includes(s.kind)).length, fit = fitsForge(def, profileOpts());
      const last = stats.last;
      return h('tr', { 'data-loop': def.loopId, class: def.loopId === selId ? 'cur' : '' },
        h('td', { class: 'ln1', 'data-l': 'Loop' }, h('b', {}, nameOf(def)), h('small', { class: 'ldesc', title: def.objective ? String(def.objective) : '', onclick: (e) => e.currentTarget.classList.toggle('open') }, def.objective ? String(def.objective) : '')),
        h('td', { 'data-l': 'From' }, h('span', { class: 'src ' + source }, source)),
        h('td', { 'data-l': 'Steps' }, String(steps)),
        h('td', { 'data-l': 'Fits', title: fit.findings.map((f) => `${f.requirement}: ${f.observed}`).join('\n') || 'Everything this loop uses is in this app' }, h('span', { class: 'fit ' + (fit.runnable ? 'good' : 'warn') }, OUTCOME_LABEL[fit.outcome])),
        h('td', { 'data-l': 'Runs' }, stats.runs ? `${stats.runs} · ${stats.ok} done` : h('span', { class: 'faint' }, 'not run yet')),
        h('td', { 'data-l': 'Last' }, last ? h('span', { class: last.ok ? 'good' : 'warn' }, `${last.ok ? '✓' : '✕'} ${when(last.at)}`) : h('span', { class: 'faint' }, '—')),
        h('td', { class: 'acts' }, small('Run', () => choose(def.loopId), { disabled: !fit.runnable, tip: fit.runnable ? 'Use on the Run tab' : `This loop cannot run here: ${fit.findings[0] ? fit.findings[0].requirement + ' — ' + fit.findings[0].remediation : OUTCOME_LABEL[fit.outcome]}` }), small(source === 'built-in' ? 'View' : 'Edit', () => openCanvas(def), { tip: 'Open on the canvas' }), small('Copy', () => { try { const d = lib.duplicate(def.loopId); renderLibrary(); host.say(`Made "${nameOf(d)}".`); } catch (e) { host.say('✕ ' + e.message); } }, { tip: 'Make your own copy' }),
          small('Export', () => host.download(new Blob([exportLoops([def])], { type: 'application/json' }), `${def.loopId}.loop.json`), { tip: 'Download this loop as a file' }),
          source === 'built-in' ? null : small('Delete', async () => { if (!await confirmDialog({ title: 'Delete loop', lose: [`"${nameOf(def)}" from this device`, ...(stats.runs ? ['Its runs stay in the history'] : [])], note: 'There is no undo. Export it first to keep a copy.' })) return; lib.remove(def.loopId); if (selId === def.loopId) choose('forge.enclosure-design', { go: false }); renderLibrary(); }, { tip: 'Delete this loop' })));
    });
    libView.append(h('table', { class: 'ltable' }, h('thead', {}, h('tr', {}, ['Loop', 'From', 'Steps', 'Fits', 'Runs', 'Last run', ''].map((t) => h('th', {}, t)))), h('tbody', {}, rows)));
  }
  function renderHistory() {
    if (!lib) return; histView.textContent = '';
    const hist = lib.history();
    if (!hist.length) { histView.append(h('p', { class: 'faint' }, 'Nothing has run yet. Pick a loop in the Library and run it; every run is listed here, newest first.')); return; }
    histView.append(h('div', { class: 'lbtns' }, small('Clear history', async () => { if (!await confirmDialog({ title: 'Clear history', confirmLabel: 'Clear', lose: [`${hist.length} run${hist.length === 1 ? '' : 's'} from this list`], note: 'There is no undo. Your designs and loops stay.' })) return; lib.clearHistory(); renderHistory(); renderLibrary(); })));
    histView.append(h('table', { class: 'ltable' }, h('thead', {}, h('tr', {}, ['When', 'Loop', 'Goal', 'Result', 'Rounds', 'Score', 'Tokens', ''].map((t) => h('th', {}, t)))), h('tbody', {}, hist.map((e) => {
      const def = lib.get(e.loopId);
      return h('tr', {}, h('td', { 'data-l': 'When' }, when(e.at)), h('td', { 'data-l': 'Loop' }, def ? nameOf(def) : e.loopId), h('td', { class: 'ln1', 'data-l': 'Goal' }, h('small', {}, e.goal || '')),
        h('td', { 'data-l': 'Result', class: e.ok ? 'good' : 'warn' }, (e.ok ? '✓ ' : '✕ ') + (STATE_LABEL[e.state] || e.state || '')), h('td', { 'data-l': 'Rounds' }, e.rounds != null ? String(e.rounds) : '—'), h('td', { 'data-l': 'Score' }, e.score != null ? String(e.score) : '—'), h('td', { 'data-l': 'Tokens' }, e.tokens ? fmt(e.tokens) : '—'),
        h('td', { class: 'acts' }, def ? small('Run again', () => { choose(e.loopId); st.form.goal = e.goal === '(default goal)' ? st.form.goal : e.goal; goal.value = st.form.goal; }) : null));
    }))));
  }
  const canvas = lib ? mountLoopCanvas({ h, root: canvasView, library: lib, getProfileOpts: profileOpts, say: host.say, blip: host.blip, onSaved: (d) => { renderLibrary(); if (act && d) act.saved(d); }, onRun: (id) => choose(id) }) : null;
  async function openCanvas(def) {
    if (!canvas) return; if (canvas.isDirty() && !await confirmDialog({ title: 'Leave this loop', kind: 'leave', confirmLabel: 'Leave it', lose: ['The changes you did not save in the Editor'], note: 'Cancel, then press Save loop to keep them.' })) return;
    canvas.open(def); show('canvas');
  }
  if (lib) choose(selId, { go: false });
  renderLibrary(); renderHistory();

  refresh();
  /** Prefill the goal (the Refine shortcut) and focus it. */
  function setGoal(text) { show('run'); st.form.goal = text; goal.value = text; goal.focus(); }
  return { refresh, stop, state: st, setGoal, show, choose, openCanvas, library: lib, canvas, outcomes: (id) => outcomes.get(id) || [], subscribe: (f) => { listeners.add(f); return () => listeners.delete(f); },
    def: () => selDef(), activeNode: () => activeNode, view: () => view, applyOutcome: (project, label) => applyResult(project, host.getProject(), label) };
}
