// The Forge design loop: a model proposes typed ops, Forge applies and builds them, deterministic checks verify, an
// optional critic scores against a style brief, and the loop repeats until the checks pass and the score clears the
// threshold; a person then approves before the result is applied. The graph is data (loops/enclosure-design.loop.json,
// run by the vendored loop engine in ./loop/); this file supplies the executors that give its nodes meaning.
//
// Rules this file keeps (see CLAUDE.md): the model never edits geometry directly. It returns typed ops, which go through
// applyOps (locks enforced in the ops layer), are built by the kernel, and only reach the user's project through
// onExport / commit, so they stay undoable. Nothing leaves the browser except the model call the user configured.

import { LoopRunDriver } from './loop/index.js';
import designLoop from '../loops/enclosure-design.loop.json' with { type: 'json' };
import { applyOps, projectForAI, clone, featureLocked, drivers, usesOcct } from '../../packages/core/src/model.js';
import { build as kernelBuild } from '../../packages/kernel/src/kernel.js';
import { withImages } from '../../packages/core/src/model-images.js';
import { callModel as defaultCallModel, systemPrompt, extractJSON, explainModelError, withTimeLimit } from '../../packages/core/src/ai.js';
import { runChecks } from '../../packages/core/src/checks.js';
import { registerDigest, riskFindingLines } from './analysis/register.js';

export const LOOP_DEFINITION = designLoop;
export const DEFAULT_THRESHOLD = 7;
export const VARIANT_HINTS = [
  'Balanced: a sensible, conventional design.',
  'Minimise print time and material: thinner (but still passing) walls, fewer and simpler features.',
  'Maximise robustness: generous walls, corner radii, screw bosses and ribs where they help.',
  'Compact: the smallest footprint that still clears the reference parts and passes every check.',
  'Easy assembly and serviceability: obvious screw access, snap or screw lid, generous clearances.',
  'Cooling and ports first: ventilation and port cut-outs get priority, then everything else.',
];

const est = (s) => Math.ceil(String(s ?? '').length / 4);
const r2 = (v) => Math.round(v * 100) / 100;

/** Locked items of a project in a comparable form (features, params, bodies). */
export function lockedSnapshot(P) {
  return JSON.stringify({
    features: (P.features || []).filter((f) => featureLocked(P, f)).map((f) => [f.id, f]).sort(),
    params: (P.params || []).filter((p) => p.locked).map((p) => [p.name, p.expr, p.locked]).sort(),
    bodies: Object.entries(P.bodies || {}).filter(([, b]) => b && b.locked).sort(),
    drivers: (P.params || []).filter((p) => (P.features || []).some((f) => featureLocked(P, f) && drivers(P, f).has(p.name))).map((p) => [p.name, p.expr]).sort(),
  });
}
/** True when everything locked in `base` is unchanged in `next` (defence in depth; applyOps already enforces it). */
export const lockedIntact = (base, next) => {
  const a = JSON.parse(lockedSnapshot(base)), b = JSON.parse(lockedSnapshot(next));
  const has = (list, key) => list.some((x) => JSON.stringify(x) === JSON.stringify(key));
  return ['features', 'params', 'bodies', 'drivers'].every((k) => a[k].every((x) => has(b[k], x)));
};
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
/** May a finished loop take the project's place? base: what it started from, now: what is open, mine: the result this pane applied last. 'locked': no. 'changed': only when the person says so, since their edits would go. */
export const takeover = ({ base, now, result, mine = null }) => (!lockedIntact(now, result) || !lockedIntact(base, result) ? 'locked' : same(now, base) || (mine && same(now, mine)) ? 'ok' : 'changed');

function summariseChecks(res) {
  return res.checks.map((c) => ({ id: c.id, label: c.label, pass: c.pass, detail: c.detail, ...(c.severity === 'advisory' ? { severity: c.severity } : {}) }));
}

/**
 * Run the design loop once.
 * @param {object} o
 *   project     base Forge project (not mutated)
 *   cfg         model config { provider, key, model, base } for ai.callModel
 *   wasm        initialised Manifold module
 *   occt        OCCT client (src/occt/client.js); used instead of Manifold whenever the project's kernel setting is "occt"
 *   goal, styleBrief, threshold, hint, maxRounds (4), minWall (1.2)
 *   maxTokens, maxCost, prices {inPerM,outPerM} (USD per million tokens; cost is only counted when set)
 *   approve(ctx) -> {decision:'approved'|'rejected', feedback?}   human gate (default: auto-approve)
 *   onExport(project)   called when approved; the host applies it (as one undoable commit)
 *   onRound(rounds), onProgress({steps,tokens,cost,limits,node}), onEvent(evt)
 *   signal      AbortSignal -> CANCELLED
 *   callModel / build / now   injectable for tests
 * @returns {{cancel, on, promise}}  promise resolves to the result object (see bottom of this function)
 */
export function runDesignLoop(o) {
  const def = o.definition || designLoop; // a loop from the library (src/loop-library.js); the built-in one when none is given
  const env = {
    callModel: o.callModel || defaultCallModel, build: o.build || kernelBuild, wasm: o.wasm, occt: o.occt || null,
    ext: o.ext || null, renderImages: o.renderImages || null, analysisSeconds: o.analysisSeconds ?? 120, minWall: o.minWall ?? 1.2, maxRounds: Math.max(1, o.maxRounds ?? 4), prices: o.prices || null,
  };
  const params = { goal: o.goal || 'Improve this enclosure.', styleBrief: o.styleBrief || '', threshold: o.threshold ?? DEFAULT_THRESHOLD, hint: o.hint || 'none' };
  const riskIn = (entries) => { try { return entries && entries.length ? registerDigest(entries) : null; } catch (_) { return null; } }; // the register digest of the A6 flags: bounded, no geometry, no key (src/analysis/register.js)
  const S = { risk: riskIn(o.riskEntries), analysisBudget: { left: o.analysisSeconds ?? 120 }, base: clone(o.project), current: clone(o.project), rounds: [], lastBuild: null, best: null, exported: null, feedback: null, reviewNotes: [], reviewBlocked: false, tokens: 0, cost: 0 };
  const round = () => S.rounds[S.rounds.length - 1];
  const tick = () => o.onRound && o.onRound(S.rounds);
  const disposeBuild = () => { try { S.lastBuild?.dispose(); } catch (_) { /* already freed */ } S.lastBuild = null; };
  const usageOf = (tin, tout, estimated) => {
    const cost = env.prices ? (tin * (env.prices.inPerM || 0) + tout * (env.prices.outPerM || 0)) / 1e6 : 0;
    return { tokensIn: tin, tokensOut: tout, cost, estimated };
  };
  const call = async (ctx, system, content, images = null) => {
    const meta = {};
    let text;
    try { text = await withTimeLimit(ctx.signal, 300000, (signal) => env.callModel(o.cfg || {}, [{ role: 'user', content: images && images.length ? withImages(content, images) : content }], signal, system, meta)); }
    catch (e) { if (ctx.signal?.aborted) throw e; throw Object.assign(new Error(explainModelError(o.cfg || {}, e)), { status: e.status }); } // callModel drops the pictures for a provider that cannot read them
    const u = meta.usage ? usageOf(meta.usage.inputTokens, meta.usage.outputTokens, false) : usageOf(est(system) + est(content), est(text), true);
    ctx.reportUsage(u);
    return text;
  };

  const executors = {
    'forge-designer': async (node, input, ctx) => {
      const n = S.rounds.length + 1;
      if (n > env.maxRounds) { // past the round budget: the step budget stops the run right after this; make no model call
        S.rounds.push({ n, overBudget: true, explanation: 'Round budget exhausted.', ops: [] }); tick();
        return { ops: [], explanation: 'round budget exhausted', skipped: true };
      }
      const findings = [];
      const b = input.outputs.build, c = input.outputs.check, k = input.outputs.critic;
      if (b && b.error) findings.push(`Your last ops were rejected: ${b.error}`);
      if (c && !c.passed) for (const x of c.checks.filter((x) => !x.pass)) findings.push(`${x.severity === 'advisory' ? 'ADVICE' : 'FAILED CHECK'} ${x.id} — ${x.label}: ${x.detail}`);
      if (k && !k.skipped && k.score < k.threshold) findings.push(`Critic scored ${k.score}/10 (need ${k.threshold}): ${(k.notes || []).join('; ')}`);
      const rk = (c && c.risk) || S.risk; if (rk) findings.push(...riskFindingLines(rk)); // A6e: the designer is told the mechanism, the why and the suggested fix of the durability flags; a fix still goes through applyOps, validation, locks and undo
      for (const rn of S.reviewNotes) findings.push(rn); S.reviewNotes = []; S.reviewBlocked = false;
      if (S.feedback) { findings.push(`The person reviewing rejected the last result: ${S.feedback}`); S.feedback = null; }
      const user = 'CURRENT STATE (JSON):\n' + JSON.stringify({ project: projectForAI(S.current) })
        + `\n\nGOAL: ${params.goal}\nROUND: ${n} of ${env.maxRounds}\n`
        + (findings.length ? 'FINDINGS FROM THE PREVIOUS ROUND (fix these first):\n- ' + findings.join('\n- ') + '\n' : 'This is the first round; no findings yet.\n')
        + 'Return the JSON object of typed ops now.';
      const rd = { n, explanation: '', ops: [], findings };
      S.rounds.push(rd); tick();
      const text = await call(ctx, systemPrompt() + '\n\nLOOP INSTRUCTIONS:\n' + input.system, user + (S.images && S.images.length ? '\nPictures of the last build are attached (iso, top, side, a mid section; the original case is the faint outline). Judge proportion, style and fit against the original from them.' : ''), S.images);
      try {
        const plan = extractJSON(text);
        rd.explanation = String(plan.explanation || '');
        rd.ops = Array.isArray(plan.ops) ? plan.ops : [];
      } catch (e) { rd.error = e.message; }
      tick();
      return { ops: rd.ops, explanation: rd.explanation, error: rd.error || null };
    },

    'forge-build': async (node, input, ctx) => {
      const rd = round();
      const ops = input.outputs.designer?.ops || [];
      const base = S.current;
      let error = rd.error || null, log = [];
      let next = base;
      if (ops.length) {
        try {
          const r = applyOps(base, ops);
          if (!lockedIntact(base, r.project)) throw new Error('the ops changed something the user locked');
          next = r.project; log = r.log;
        } catch (e) { error = e.message; }
      }
      disposeBuild();
      // one build entry for both kernels: Manifold is synchronous, OCCT runs in its worker (await handles both)
      // `env.ext` (optional) resolves package feature types into built-in features first; the saved design is never changed.
      const buildWith = async (P) => {
        const prep = env.ext ? await env.ext.prepare(P) : null;
        const PP = prep ? prep.project : P;
        let b;
        if (!usesOcct(P)) b = env.build(PP, env.wasm);
        else {
          if (!env.occt) throw new Error('the OCCT kernel is not available in this run');
          b = await env.occt.build(PP);
        }
        S.lastPrep = prep;
        return prep ? env.ext.mergeStatus(b, prep, P) : b;
      };
      let built;
      try { built = await buildWith(next); } catch (e) { error = error || `build failed: ${e.message}`; next = base; built = await buildWith(base); }
      S.lastBuild = built; S.candidate = next; if (!error) S.current = next;
      S.images = null; if (env.renderImages) { try { S.images = await env.renderImages(built, S.current); } catch (_) { S.images = null; /* pictures are a help, never a blocker */ } }
      rd.log = log; rd.opsError = error; tick();
      return { ok: !error, error, applied: log.length, log, bodies: built.bodies.map((x) => x.name) };
    },

    'forge-check': async (node, input, ctx) => {
      const rd = round();
      const P = S.current;
      // B-rep checks (exact booleans/distances, the enclosure scorecard) when the build came from the OCCT kernel; mesh checks otherwise
      let res = S.lastBuild.kernel === 'occt' ? await S.lastBuild.check({ minWall: env.minWall }) : runChecks(S.lastPrep?.project || P, S.lastBuild, { minWall: env.minWall });
      // analyses spend a shared time budget (analysisSeconds); when it is used up their rows say so instead of passing silently
      if (env.ext) {
        res = env.ext.mergeChecks(res, await env.ext.checkRows(P, { build: S.lastBuild, runAnalyses: true, budget: S.analysisBudget, signal: ctx.signal }));
        const sums = await env.ext.analysisSummaries(P, S.lastBuild); // the critic gets summary rows, never fields
        if (sums.length) res = { ...res, metrics: { ...(res.metrics || {}), analysis: sums } };
        try { const entries = env.ext.analysisFlags ? await env.ext.analysisFlags(P, S.lastBuild) : []; S.risk = riskIn(entries); } catch (_) { S.risk = null; } // the flags of the results that now match the built design (cached or just run); nothing is run for this
      }
      if (rd.opsError) { // surface a rejected round as a hard failure so the gateway iterates
        res.checks.unshift({ id: 'ops_valid', label: 'Proposed ops were valid and respected locks', severity: 'hard', pass: false, detail: rd.opsError });
        res.passed = false; res.failed.unshift('ops_valid');
      }
      rd.checks = summariseChecks(res); rd.metrics = res.metrics; rd.hardPassed = res.passed; rd.risk = S.risk || null; tick();
      return { passed: res.passed, failed: res.failed, checks: summariseChecks(res), metrics: res.metrics, risk: S.risk || null };
    },

    'forge-critic': async (node, input, ctx) => {
      const rd = round();
      const chk = input.outputs.check;
      const out = { score: 0, threshold: params.threshold, hardPassed: !!chk.passed, reviewsOk: !S.reviewBlocked, skipped: false, notes: [] };
      if (!params.styleBrief.trim()) { out.skipped = true; out.notes = ['no style brief; critic skipped']; }
      else if (!chk.passed) { out.skipped = true; out.notes = ['hard checks failed; critic skipped']; }
      else {
        try {
          const content = 'DESIGN (JSON):\n' + JSON.stringify({ project: projectForAI(S.current), metrics: chk.metrics, checks: chk.checks, ...(chk.risk ? { risk_register: { ...chk.risk, flags: chk.risk.flags.map(({ proposal, ...f }) => f) } } : {}) }) + (chk.risk ? '\n\nrisk_register is the digest of the durability flags (estimates, never certifications): weigh unresolved high or medium flags against the style and the goal.' : '') + '\n\nScore it now.';
          const text = await call(ctx, input.system, content + (S.images && S.images.length ? '\n\nPictures of this build are attached: judge proportion, style and fit against the original case (the faint outline) from them as well as from the numbers.' : ''), S.images);
          const j = extractJSON(text);
          const s = Number(j.score);
          if (!Number.isFinite(s)) throw new Error('critic returned no numeric score');
          out.score = Math.max(0, Math.min(10, r2(s)));
          out.notes = Array.isArray(j.notes) ? j.notes.map(String) : [];
        } catch (e) {
          if (ctx.signal?.aborted) throw e;
          // a critic failure must not trap the loop: treat as skipped and say so (the hard checks still gate)
          out.skipped = true; out.notes = [`critic unavailable (${e.message}); skipped`]; out.warning = true;
        }
      }
      rd.score = out.skipped ? null : out.score; rd.skipped = out.skipped; rd.notes = out.notes; rd.threshold = out.threshold;
      const pass = out.hardPassed && (out.skipped || out.score >= out.threshold);
      if (out.hardPassed && (!S.best || (out.score ?? 0) >= (S.best.score ?? 0))) S.best = { project: clone(S.current), score: out.skipped ? null : out.score, round: rd.n, checks: rd.checks };
      rd.passed = pass; tick();
      return out;
    },

    // A reviewer: a model reads the built design with its own question. Its notes go to the designer next round; a low score counts as a note.
    'forge-review': async (node, input, ctx) => {
      const rd = round(); const chk = input.outputs.check;
      const name = (node.config && node.config.name) || node.nodeId, out = { ok: true, skipped: false, score: null, notes: [], name };
      if (!chk || !chk.passed) { out.skipped = true; out.notes = ['hard checks failed; reviewer skipped']; }
      else {
        try {
          const content = 'DESIGN (JSON):\n' + JSON.stringify({ project: projectForAI(S.current), metrics: chk.metrics, checks: chk.checks }) + '\n\nReview it now.';
          const j = extractJSON(await call(ctx, input.system, content));
          out.notes = Array.isArray(j.notes) ? j.notes.map(String).slice(0, 8) : [];
          const sc = Number(j.score); if (Number.isFinite(sc)) { out.score = Math.max(0, Math.min(10, r2(sc))); out.ok = out.score >= params.threshold; }
          if (!out.ok) S.reviewBlocked = true;
          if (out.notes.length && !out.ok) S.reviewNotes.push(`REVIEWER ${name} scored ${out.score}/10 (need ${params.threshold}): ${out.notes.join('; ')}`);
          else if (out.notes.length) S.reviewNotes.push(`Reviewer ${name} (${out.score ?? 'no score'}): ${out.notes.join('; ')}`);
        } catch (e) { if (ctx.signal?.aborted) throw e; out.skipped = true; out.notes = [`reviewer unavailable (${e.message}); skipped`]; }
      }
      (rd.reviews = rd.reviews || []).push({ name, score: out.score, notes: out.notes, skipped: out.skipped }); tick();
      return out;
    },

    'forge-approve': async (node, input, ctx) => {
      const rd = round();
      const payload = { round: rd.n, project: S.current, checks: rd.checks, score: rd.score, notes: rd.notes, explanation: rd.explanation };
      let ans = { decision: 'approved' };
      if (o.approve) {
        ans = await new Promise((res, rej) => {
          if (ctx.signal?.aborted) return rej(new DOMException('aborted', 'AbortError'));
          ctx.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')), { once: true });
          Promise.resolve(o.approve(payload)).then(res, rej);
        });
      }
      const decision = ans.decision === 'approved' ? 'approved' : 'rejected';
      if (decision === 'rejected') S.feedback = ans.feedback || 'No reason given.';
      rd.decision = decision; rd.feedback = ans.feedback || null; tick();
      return { decision, feedback: ans.feedback || null };
    },

    'forge-export': async (node, input, ctx) => {
      S.exported = clone(S.current);
      if (o.onExport) await o.onExport(S.exported);
      return { exported: true, round: round().n };
    },
  };

  const driver = new LoopRunDriver({ executors });
  const maxSteps = Math.max(4, def.nodes.length - 2) * env.maxRounds + 4;
  const budget = { maxSteps };
  if (o.maxTokens) budget.maxTokensTotal = o.maxTokens;
  if (o.maxCost != null && env.prices) budget.maxCost = o.maxCost;
  const limits = { rounds: env.maxRounds, tokens: o.maxTokens || def.budgets.tokens, cost: o.maxCost ?? def.budgets.cost.amount };
  let live = { steps: 0, tokens: 0, cost: 0, node: null };
  const handle = driver.start(def, params.goal, {
    params, budget, signal: o.signal, onStep: (s) => {
      live = { steps: s.index + 1, tokens: live.tokens + (s.tokensIn || 0) + (s.tokensOut || 0), cost: live.cost + (s.cost || 0), node: s.nodeId, estimated: !!s.estimated };
      if (o.onProgress) o.onProgress({ ...live, limits, maxSteps });
    },
  });
  if (o.onEvent) handle.on('*', o.onEvent);

  const promise = handle.promise.then(({ run, result }) => {
    const state = run.runState;
    const ok = state === 'SUCCEEDED_VERIFIED';
    const last = S.rounds[S.rounds.length - 1];
    const bestEffort = S.best?.project || (S.current !== S.base ? S.current : null);
    const out = {
      state, ok, reason: run.terminalReason?.detail || result?.stoppedBecause || '', category: run.terminalReason?.category,
      rounds: S.rounds.filter((r) => !r.overBudget), usage: { steps: live.steps, tokens: live.tokens, cost: r2(live.cost * 1e4) / 1e4, estimated: live.estimated, analysisSeconds: r2(Math.max(0, env.analysisSeconds - S.analysisBudget.left)), limits: { ...limits, analysisSeconds: env.analysisSeconds } },
      project: S.exported, bestEffort: S.exported ? null : bestEffort ? clone(bestEffort) : null,
      score: S.best?.score ?? last?.score ?? null, checks: last?.checks || [], hint: params.hint, run, ledger: handle.ledger,
    };
    disposeBuild();
    return out;
  }, (e) => { disposeBuild(); throw e; });
  return { cancel: (r) => handle.cancel(r), on: handle.on, handle, promise };
}

/**
 * Fan out N independent loops in parallel (each with its own budget), differing by direction hint. Variants auto-approve:
 * a person chooses between finished variants instead of approving each one. Returns a promise of a list sorted best first.
 */
export async function runVariants(o) {
  const n = Math.max(1, Math.min(o.n || 3, VARIANT_HINTS.length));
  const runs = [];
  for (let i = 0; i < n; i++) {
    const hint = i === 0 && o.hint ? o.hint : VARIANT_HINTS[i % VARIANT_HINTS.length] + (o.hint && i ? ' ' + o.hint : '');
    const r = runDesignLoop({
      ...o, hint, approve: null, onExport: null,
      onRound: o.onVariantRound && ((rounds) => o.onVariantRound(i, rounds)),
      onProgress: o.onVariantProgress && ((p) => o.onVariantProgress(i, p)),
      onEvent: null,
    });
    runs.push(r);
  }
  o.signal?.addEventListener('abort', () => runs.forEach((r) => r.cancel('cancelled by user')), { once: true });
  const settled = await Promise.allSettled(runs.map((r) => r.promise));
  const list = settled.map((s, i) => {
    if (s.status === 'rejected') return { index: i, hint: VARIANT_HINTS[i], state: 'FAILED_SAFE', ok: false, error: s.reason?.message || String(s.reason), rounds: [], usage: null, score: null, project: null, checks: [] };
    const v = s.value;
    return { index: i, hint: v.hint, state: v.state, ok: v.ok, reason: v.reason, rounds: v.rounds, usage: v.usage, score: v.score, checks: v.checks, project: v.project || v.bestEffort, partial: !v.ok };
  });
  list.sort((a, b) => (b.ok - a.ok) || ((b.score ?? -1) - (a.score ?? -1)) || (a.index - b.index));
  return list;
}
