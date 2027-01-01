// The REPORTS page: one detailed report on whichever enclosure exists (the designed Shell + Cap, or the original case of an imported
// model): the space inside, the unused space, the clearance from every part to the walls, wall thickness, openings, mass and the print
// volume (src/space-report.js sampled + src/occt/space-exact.js exact), then the analyses picked here, run one after another with the
// existing runner and its defaults (ASSUMED stays ASSUMED). Shown on screen in sections; exported as one self-contained HTML page and the
// clearance table as CSV. Works offline and without an AI key: nothing here calls a model.
import { spaceReport, mergeExact, clearanceCsv, sideLabel } from './space-report.js';
import { subjectsOf, gatherSubject } from './report-subject.js';
import { spaceHtml, spaceAssumptions } from './report-html.js';
import { analysisSections } from './export-ui.js';
import { etaSeconds, etaText, loadHistory, remainingText } from './analysis/eta.js';
import { ensurePreview } from '../../packages/core/src/assembly.js';
import { bedSize } from '../../packages/core/src/tokens.js';
import { weightOf } from '../../packages/core/src/weight.js';
import { meshVolume } from '../../packages/core/src/assembly.js';
import { designKey } from './design-key.js';

export const REPORT_ANALYSES = [
  { kind: 'thermal', name: 'Heat', id: 'thermal-estimate', on: true },
  { kind: 'thermal3d', name: 'Heat 3D', id: 'thermal-3d', on: true },
  { kind: 'structural', name: 'Strength', id: 'structural', on: true },
  { kind: 'fatigue', name: 'Fatigue', id: 'fatigue', on: true },
  { kind: 'airflow', name: 'Airflow', id: 'airflow', on: false }, // slow: off unless picked
];
const STR_UP = 'xyz.mdhv.structural/structural';
const KEY = 'forge.reports';

export const REPORTS_CSS = `
#p-reports{display:flex;flex-direction:column;gap:10px}
#p-reports[hidden]{display:none}
.rp-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.rp-k{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.1em;text-transform:uppercase;color:var(--quiet)}
.rp-seg{display:inline-flex;gap:2px;padding:2px;border-radius:var(--item-r);background:var(--glass2)}
.rp-seg button{min-height:32px;padding:0 10px;border-radius:var(--item-r);font-family:var(--mono);font-size:var(--t-2);letter-spacing:.06em;text-transform:uppercase;color:var(--dim)}
.rp-seg button[aria-pressed=true]{background:var(--panel);color:var(--acc);box-shadow:0 0 0 1px color-mix(in srgb,var(--acc) 40%,transparent)}
.rp-an{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px}
.rp-an label{display:flex;align-items:center;gap:8px;min-height:36px;padding:0 8px;border-radius:var(--item-r);background:var(--glass2);font-size:var(--t-4);cursor:pointer}
.rp-an label .eta{margin:0 0 0 auto;font-family:var(--mono);font-size:var(--t-1)}
.rp-an input{accent-color:var(--acc);width:16px;height:16px}
.rp-doc{font-size:var(--t-4)}
.rp-doc h2{margin:16px 0 6px;font-family:var(--mono);font-size:var(--t-2);font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--dim)}
.rp-doc h3{margin:12px 0 4px;font-family:var(--mono);font-size:var(--t-1);font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:var(--quiet)}
.rp-doc .score{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
.rp-doc .score>div{padding:8px 10px;border-radius:var(--item-r);background:var(--glass2)}
.rp-doc .score>div.bad{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--bad) 60%,transparent)}
.rp-doc .score span.k{display:block;font-family:var(--mono);font-size:var(--t-1);letter-spacing:.08em;text-transform:uppercase;color:var(--quiet)}
.rp-doc .score b{display:block;margin:2px 0;font-size:var(--t-5);font-weight:600;color:var(--ink);overflow-wrap:anywhere}
.rp-doc .m{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.06em;text-transform:uppercase;color:var(--quiet);border:1px solid color-mix(in srgb,var(--quiet) 45%,transparent);border-radius:var(--r-sm);padding:0 4px;white-space:nowrap}
.rp-doc .m.exact{color:var(--acc);border-color:color-mix(in srgb,var(--acc) 50%,transparent)}.rp-doc .m.estimate{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 50%,transparent)}
.rp-doc .tw{overflow-x:auto;-webkit-overflow-scrolling:touch}
.rp-doc table{border-collapse:collapse;width:100%;font-size:var(--t-3)}
.rp-doc th{text-align:left;font-family:var(--mono);font-size:var(--t-1);font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:var(--quiet);padding:4px 6px}
.rp-doc td{padding:4px 6px;border-top:1px solid color-mix(in srgb,var(--quiet) 22%,transparent);vertical-align:top;overflow-wrap:anywhere}
.rp-doc td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.rp-doc tr.fail td{color:var(--bad)}
.rp-doc .dim,.rp-doc .sub{color:var(--quiet);font-size:var(--t-3);font-family:inherit;text-transform:none;letter-spacing:0}
.rp-doc .barw{display:inline-block;width:100px;height:8px;border-radius:var(--r-sm);background:var(--glass2);vertical-align:middle}.rp-doc .bar{display:block;height:8px;border-radius:var(--r-sm);background:var(--acc)}
.rp-doc ul{margin:4px 0;padding-left:18px}.rp-doc li{margin:2px 0}
.rp-doc .tag{font-family:var(--mono);font-size:var(--t-1);text-transform:uppercase;border-radius:var(--r-sm);padding:0 4px;border:1px solid color-mix(in srgb,var(--quiet) 45%,transparent)}.rp-doc .tag.assumed{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 55%,transparent)}
.rp-ana{padding:8px 10px;border-radius:var(--item-r);background:var(--glass2);margin:6px 0}
.rp-ana .v{margin:4px 0}
#p-reports summary{cursor:pointer;font-family:var(--mono);font-size:var(--t-1);letter-spacing:.08em;text-transform:uppercase;color:var(--quiet);padding:6px 0}
@media(pointer:coarse){.rp-seg button,.rp-an label,#p-reports .chip,#p-reports summary{min-height:44px}.rp-an input{width:20px;height:20px}}
/* the phone peek bar (Q12): on the Reports page a phone first shows one row (the state, Run, expand) above the page bar, so the middle of the view is the model; expand shows the whole report */
#p-reports .rppeek,#p-reports #rp-fold{display:none}
#p-reports>.sub{display:flex;align-items:center;gap:6px}
@media(max-width:899px){
 #left #p-reports.peek .rppeek{display:flex;gap:6px;align-items:center}
 #left #p-reports.peek>:not(.rppeek){display:none}
 #p-reports .rppeek .rp-pt{flex:1 1 0;min-width:0;font-size:var(--t-4);color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 #p-reports .rppeek .chip{flex:none;min-height:44px}
 #p-reports #rp-expand,#p-reports #rp-fold{min-width:44px;min-height:44px;justify-content:center}
 html body[data-page=reports] #left #p-reports:not(.peek) #rp-fold{display:inline-flex;align-items:center;margin:0 52px 0 auto} /* left of the sheet × */
 html body[data-page=reports] #left.sec.show:has(#p-reports.peek):not(#_){top:auto;height:auto;max-height:calc(var(--vh,100vh) * .25);overflow:hidden}
 html body[data-page=reports] #left.sec.show:has(#p-reports.peek) #p-reports{flex:none}
 html body[data-page=reports] #left.sec.show:has(#p-reports.peek) .sheet-close{display:none}
}
`;

export function mountReports(env) {
  const { S, h, $, tip, say, blip, download, slug } = env;
  const st = { peek: false, kind: null, pick: Object.fromEntries(REPORT_ANALYSES.map((a) => [a.kind, a.on])), running: false, progress: 0, text: '', error: '', report: null, ac: null, t0: 0 };
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && v.pick) for (const k of Object.keys(st.pick)) if (typeof v.pick[k] === 'boolean') st.pick[k] = v.pick[k]; } catch (_) { /* a private window: the defaults */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ pick: st.pick })); } catch (_) { /* not remembered */ } };
  let root = null, barEl = null, txtEl = null, peekTxt = null, active = false;
  const phone = () => typeof matchMedia === 'function' && matchMedia('(max-width:899px)').matches;
  if (typeof document !== 'undefined' && !document.getElementById('reports-style')) { const s = document.createElement('style'); s.id = 'reports-style'; s.textContent = REPORTS_CSS; document.head.append(s); }

  const subjects = () => subjectsOf(S.project, S.result);
  const kindNow = () => { const s = subjects(); if (st.kind === 'case' && s.case) return 'case'; if (st.kind === 'shell' && s.shell) return 'shell'; return s.shell ? 'shell' : s.case ? 'case' : null; };
  const etaOf = (a) => { const q = ((((S.project.ext || {})['xyz.mdhv.' + a.id] || {}).settings || {}).quality) || 'auto'; return a.id === 'airflow' ? { seconds: 90, measured: false } : etaSeconds({ id: a.id === 'fatigue' ? 'structural' : a.id, quality: q, history: loadHistory() }); };
  const setProg = (f, t) => { st.progress = f; st.text = t; if (barEl) barEl.style.width = Math.round(f * 100) + '%'; if (txtEl) txtEl.textContent = t; if (peekTxt) peekTxt.textContent = t; };
  const abortable = (p, signal) => new Promise((res, rej) => { const on = () => rej(Object.assign(new Error('Cancelled.'), { code: 'E_CANCELLED' })); if (signal.aborted) return on(); signal.addEventListener('abort', on, { once: true }); p.then(res, rej); });
  /** The report on screen is for the design it was made from: after a change, or in another project, it is not shown, not exported and not called ready (src/design-key.js). An Undo brings it back. */
  const report = () => (st.report && st.report.key === designKey(S.project, S.result) ? st.report : null);
  const OLD = 'The design changed since the last report. Run it again.';
  const cancelled = (e) => e && (e.code === 'E_CANCELLED' || /cancel/i.test(e.message || ''));

  async function run() {
    if (st.running) return;
    const kind = kindNow(); if (!kind) return;
    st.running = true; st.error = ''; st.ac = new AbortController(); st.t0 = Date.now(); const signal = st.ac.signal; setProg(0.01, 'Preparing…'); render(); blip(660);
    const picks = REPORT_ANALYSES.filter((a) => st.pick[a.kind]), ran = [];
    try {
      // the analyses switch on first (a project change), so everything below measures the build that follows
      const canAnalyse = kind === 'shell' || (S.result && S.result.bodies.length);
      const failed = {};
      if (picks.length && canAnalyse) for (const a of picks) { try { await env.ensureBuiltin(a.kind); if (a.kind === 'fatigue') await env.ensureBuiltin('structural'); } catch (e) { failed[a.kind] = String(e.message || e); } } // offline without the package files: that analysis says so, the rest go on
      await abortable(env.whenBuilt(), signal);
      const P = S.project, res = S.result, s = subjectsOf(P, res), key = designKey(P, res);
      let pv = null;
      if (s.asset) { setProg(0.03, 'Loading the imported model…'); const r = await abortable(ensurePreview(s.asset, P.assets[s.asset], env.loadImporter), signal); if (r.state === 'ready') pv = r.preview; }
      const sub = gatherSubject(P, res, kind === 'case' && !s.case ? 'shell' : kind, pv);
      const w = weightOf(P, sub.enclosure.map((m) => ({ name: kind === 'case' && s.case ? '' : m.name, volume: Math.abs(meshVolume(m.pos, m.idx)) }))); // an imported case has no material of its own: the project's density
      const sp = await spaceReport({ enclosure: sub.enclosure, parts: sub.parts, density: w.density, density_text: w.text, printVolume: (P.settings && P.settings.printVolume) || bedSize() },
        { signal, onProgress: (f, t) => setProg(0.05 + 0.3 * f, `Space: ${t}`) });
      let rep = sp;
      setProg(0.37, 'Measuring exactly…');
      const tx = Date.now(), tick = setInterval(() => setProg(Math.min(0.44, 0.37 + 0.07 * (Date.now() - tx) / 25000), `Measuring exactly: ${Math.round((Date.now() - tx) / 1000)} s (at most about 20 s of measuring)`), 1000);
      try {
        const order = sp.clearances.slice().sort((a, b) => (a.clearance_mm ?? 1e9) - (b.clearance_mm ?? 1e9)).map((c) => sub.exact.parts.find((p) => p.i === c.i)).filter(Boolean);
        const ex = await abortable(env.getOcct().space(kind === 'shell' && res && res.kernel === 'occt' ? res.id : null, P, { ...sub.exact, parts: order, pairs: sp.pairs.map((p) => [p.ia, p.ib]), budgetMs: 20000 }), signal);
        rep = mergeExact(sp, ex);
      } catch (e) { if (cancelled(e)) throw e; rep = { ...sp, caps: [...sp.caps, `no exact pass (${String(e.message || e)}): every value is sampled`] }; } finally { clearInterval(tick); }
      // the analyses, in order, with the runner's defaults
      if (picks.length && !canAnalyse) ran.push({ name: 'Analyses', error: 'they run on a designed enclosure; design one around the board first' });
      else for (const [n, a] of picks.entries()) {
        const base = 0.45 + 0.55 * n / picks.length, span = 0.55 / picks.length, [, ext, item] = env.BUILTIN[a.kind], t1 = Date.now(), guess = etaOf(a).seconds;
        setProg(base, `${a.name}: starting…`);
        if (failed[a.kind]) { ran.push({ name: a.name, id: `${ext}/${item}`, error: failed[a.kind] }); continue; }
        try {
          const r = await env.runner.run(S.project, S.result, ext, item, { signal, withUpstream: a.kind === 'fatigue' ? [STR_UP] : null, onProgress: (v) => setProg(base + span * v, `${a.name} (${n + 1}/${picks.length}): ${remainingText({ progress: v, elapsed: (Date.now() - t1) / 1000, guess })}`) });
          ran.push({ name: a.name, id: `${ext}/${item}`, seconds: r.seconds, cached: !!r.cached, invalid: r.invalid || null });
        } catch (e) { if (cancelled(e)) throw e; ran.push({ name: a.name, id: `${ext}/${item}`, error: String(e.message || e) }); }
      }
      const ids = ran.filter((r) => r.id && !r.error).map((r) => r.id);
      const analyses = ids.length ? (await analysisSections(S, env.runner)).filter((x) => ids.includes(x.id)) : [];
      if (designKey(S.project, S.result) !== key) throw new Error('The design changed while the report was made, so it was not kept. Run it again.');
      const subject = sub.label + (kind === 'case' && analyses.length ? ' · analyses on the new shell' : '');
      st.report = { key, kind, subject, rep, analyses, ran, when: Date.now(), seconds: (Date.now() - st.t0) / 1000 };
      say(`Report ready: ${Math.round(rep.unused.volume_mm3.value).toLocaleString('en')} mm³ unused, tightest part ${rep.clearanceStats.min ? rep.clearanceStats.min.clearance_mm.toFixed(2) + ' mm' : 'n/a'}.`); blip(980);
    } catch (e) { st.error = cancelled(e) ? 'Cancelled.' : String(e.message || e); blip(200, 0.08); }
    st.running = false; st.ac = null; render();
  }
  const cancel = () => { if (st.ac) st.ac.abort(); };

  async function exportHtml() {
    if (env.built && !await env.built()) return;
    const r = report(); if (!r) { say(OLD); return render(); }
    try {
      say('Preparing the report…');
      const { html } = await env.reportHtml({ space: r.rep, subject: r.subject, analyses: r.analyses.map((a) => a.id) });
      if (!await download(new Blob([html], { type: 'text/html' }), `${slug()}_detailed_report.html`)) return; // not saved: download() has said why
      say(`Saved ${slug()}_detailed_report.html: one printable page.`);
    } catch (e) { say('✕ Report: ' + String(e.message || e)); }
  }
  async function exportCsv() {
    if (env.built && !await env.built()) return;
    const r = report(); if (!r) { say(OLD); return render(); }
    if (!await download(new Blob([clearanceCsv(r.rep)], { type: 'text/csv' }), `${slug()}_clearances.csv`)) return;
    say(`Saved ${slug()}_clearances.csv: ${r.rep.clearances.length} parts.`);
  }

  // ───────── the page
  function render(el) {
    if (el) root = el; if (!root) return;
    root.textContent = ''; barEl = txtEl = peekTxt = null;
    const s = subjects(), kind = kindNow();
    root.classList.toggle('peek', !!st.peek);
    // the phone peek bar: what the report is doing, Run (or Cancel) and a button that opens the whole page; the whole page has a button that folds it back
    peekTxt = h('span', { class: 'rp-pt', id: 'rp-peek-t', 'aria-live': 'polite' }, peekText(kind));
    const peekAct = st.running ? h('button', { class: 'chip', id: 'rp-cancel-peek', type: 'button', onclick: cancel }, 'Cancel')
      : h('button', { class: 'chip on', id: 'rp-run-peek', type: 'button', disabled: !kind, title: 'Measure and run the picked analyses', onclick: run }, st.report ? 'Run again' : 'Run report');
    root.append(h('div', { class: 'rppeek' }, peekTxt, peekAct, h('button', { class: 'chip', id: 'rp-expand', type: 'button', 'aria-expanded': String(!st.peek), 'aria-label': 'Show the whole report', title: 'Show the whole report', onclick: () => { setPeek(false); blip(700); } }, '⌃')));
    const foldB = h('button', { class: 'chip', id: 'rp-fold', type: 'button', 'aria-label': 'Fold to see the model', title: 'Fold to see the model', onclick: () => { setPeek(true); blip(700); } }, '⌄');
    const [ib, it] = tip('Space, clearances and analyses of the enclosure in one report. Exact where curves are exact, sampled elsewhere, and labelled.');
    root.append(h('div', { class: 'sub' }, 'Report', ib, foldB), it);
    if (!kind) { root.append(h('div', { class: 'empty', id: 'rp-empty' }, 'No enclosure yet: import a model with its case, or design one.')); return; }
    // the subject
    const seg = h('div', { class: 'rp-seg', role: 'group', 'aria-label': 'Enclosure' });
    for (const [k, label, ok] of [['shell', 'New shell', s.shell], ['case', 'Original case', s.case]]) if (ok) seg.append(h('button', { type: 'button', id: 'rp-subj-' + k, 'aria-pressed': String(kind === k), disabled: st.running, onclick: () => { st.kind = k; render(); blip(740); } }, label));
    root.append(h('div', { class: 'rp-row', id: 'rp-subject' }, h('span', { class: 'rp-k' }, 'Enclosure'), seg));
    // the analyses
    const box = h('div', { class: 'rp-an', id: 'rp-analyses-pick', role: 'group', 'aria-label': 'Analyses' });
    let total = 0, measured = true;
    for (const a of REPORT_ANALYSES) {
      const e = etaOf(a); if (st.pick[a.kind] && e.seconds) { total += e.seconds; measured = measured && e.measured; }
      box.append(h('label', {}, h('input', { type: 'checkbox', 'data-an': a.kind, checked: st.pick[a.kind], disabled: st.running, onchange: (ev) => { st.pick[a.kind] = ev.target.checked; save(); render(); } }), a.name, h('span', { class: 'eta' }, e.seconds ? etaText(e.seconds, e.measured) : '')));
    }
    const [ab, at] = tip('Run one after another with their defaults; inputs nothing set are marked assumed.');
    root.append(h('div', { class: 'rp-row' }, h('span', { class: 'rp-k' }, 'Analyses'), ab), at, box);
    if (kind === 'case' && !(S.result && S.result.bodies.length)) root.append(h('div', { class: 'hint', id: 'rp-case-note' }, 'Analyses need a designed enclosure; the space report runs now.'));
    // run, progress, cancel
    if (st.running) {
      barEl = h('div', { class: 'pbar-fill', style: `width:${Math.round(st.progress * 100)}%` });
      txtEl = h('div', { class: 'eta', id: 'rp-progress', 'aria-live': 'polite' }, st.text);
      root.append(h('div', { class: 'pbar', role: 'progressbar', 'aria-label': 'Report progress' }, barEl), txtEl, h('div', { class: 'chips' }, h('button', { class: 'chip', id: 'rp-cancel', type: 'button', onclick: cancel }, 'Cancel')));
    } else {
      root.append(h('div', { class: 'chips rp-row' }, h('button', { class: 'chip on', id: 'rp-run', type: 'button', title: 'Measure and run the picked analyses', onclick: run }, st.report ? 'Run again' : 'Run report'), h('span', { class: 'eta', id: 'rp-eta' }, total ? `${etaText(total + 5, measured)} in all` : '')));
    }
    if (st.error) root.append(h('div', { class: st.error === 'Cancelled.' ? 'hint' : 'errbox', id: 'rp-error' }, st.error));
    const rep = report(); if (rep) root.append(reportView(rep)); else if (st.report && !st.running) root.append(h('div', { class: 'hint', id: 'rp-old', role: 'status' }, OLD));
  }

  function reportView(r) {
    const doc = h('div', { class: 'rp-doc', id: 'rp-out' });
    const tmp = document.createElement('div'); tmp.innerHTML = spaceHtml(r.rep, { subject: r.subject }); // escaped by spaceHtml; no script, no handler
    for (const t of tmp.querySelectorAll('table')) { const w = document.createElement('div'); w.className = 'tw'; t.replaceWith(w); w.append(t); }
    doc.append(...tmp.childNodes);
    const an = h('section', { id: 'rp-analyses' }, h('h2', {}, 'Analyses'));
    if (!r.ran.length) an.append(h('p', { class: 'dim' }, 'None picked.'));
    for (const x of r.ran) {
      const a = r.analyses.find((y) => y.id === x.id);
      if (x.error || !a) { an.append(h('div', { class: 'rp-ana' }, h('b', {}, x.name), ' ', h('span', { class: 'dim' }, x.error ? `not run: ${x.error}` : 'no result'))); continue; }
      an.append(h('div', { class: 'rp-ana', 'data-analysis': a.id }, h('b', {}, a.label), ' ', h('span', { class: 'tag' }, a.validity), x.cached ? h('span', { class: 'dim' }, ' same as last run') : null,
        a.verdict ? h('div', { class: 'v' }, a.verdict) : null,
        a.summary.length ? h('div', { class: 'tw' }, h('table', {}, h('tbody', {}, a.summary.slice(0, 6).map((q) => h('tr', {}, h('td', {}, q.label), h('td', { class: 'num' }, q.value)))))) : null));
    }
    const as = h('section', { id: 'rp-assumptions' }, h('h2', {}, 'Assumptions'), h('ul', {}, spaceAssumptions(r.rep).map((t) => h('li', {}, t)),
      r.analyses.flatMap((a) => a.assumptions.filter((t) => t.assumed).map((t) => h('li', {}, h('span', { class: 'tag assumed' }, 'assumed'), ` ${a.label}: ${t.text}`)))));
    const notes = r.analyses.flatMap((a) => a.warnings.map((w) => `${a.label}: ${w}`)); // long method notes from the analyses: folded, in full in the HTML export
    const wr = h('section', { id: 'rp-warnings' }, h('h2', {}, 'Warnings'), r.rep.warnings.length ? h('ul', {}, r.rep.warnings.map((w) => h('li', {}, w))) : h('p', { class: 'dim' }, 'None.'),
      notes.length ? h('details', { id: 'rp-notes' }, h('summary', {}, `Analysis notes (${notes.length})`), h('ul', {}, notes.map((w) => h('li', {}, w)))) : null);
    const ex = h('div', { class: 'chips rp-row', id: 'rp-export' }, h('span', { class: 'rp-k' }, 'Export'), h('button', { class: 'chip', id: 'rp-html', type: 'button', title: 'One printable page', onclick: exportHtml }, 'Report (.html)'), h('button', { class: 'chip', id: 'rp-csv', type: 'button', title: 'Clearance table', onclick: exportCsv }, 'Clearances (.csv)'));
    doc.append(an, as, wr, ex);
    return doc;
  }

  function peekText(kind) {
    if (st.running) return st.text || 'Running…';
    if (st.error) return st.error;
    if (st.report && !report()) return OLD;
    if (st.report) { const r = st.report.rep, m = r.clearanceStats.min; return `Ready: ${Math.round(r.unused.volume_mm3.value).toLocaleString('en')} mm³ unused, tightest ${m ? m.clearance_mm.toFixed(2) + ' mm' : 'n/a'}`; }
    return kind ? `Report on the ${kind === 'case' ? 'original case' : 'new shell'}` : 'No enclosure yet';
  }
  function setPeek(on) { st.peek = !!on; if (!root) return; root.classList.toggle('peek', st.peek); const b = root.querySelector('#rp-expand'); if (b) b.setAttribute('aria-expanded', String(!st.peek)); }
  /** The page bar changed page: a phone comes to Reports on the peek bar (the model stays in the middle); leaving drops it, so a popped-out window shows the whole page. */
  function page(p) { const now = p === 'reports'; if (now && !active) setPeek(phone()); else if (!now && active) setPeek(false); active = now; }

  /** From the app's pane refresh: draws again only when what the page shows has changed (the subject, a run, a result), so scrolling is kept. */
  let sig = '';
  function sync(el) {
    const s = subjects(), k = JSON.stringify([s, kindNow(), st.running, st.report && st.report.when, !!report(), st.error, S.result && S.result.bodies.length]);
    if (el === root && k === sig) return; sig = k; render(el);
  }
  return { render, sync, run, cancel, page, setPeek, peek: () => !!st.peek, state: st, sideLabel };
}
