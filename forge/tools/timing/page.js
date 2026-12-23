// The one-tap timing page (E9), served as dist/timing.html. One tap runs tools/timing/timing.mjs on this device: the B-rep kernel
// load, the starter design build, warm rebuilds, the scorecard and the 3D heat analysis, with the same code the app runs (the OCCT
// worker and the thermal-3d package in a Worker). It shows one table row and the full record to copy into docs/FORGE_ROADMAP.md.
// No telemetry, no network calls besides the app's own files from this origin: nothing measured here leaves the page.
import { createOcctClient } from '../../../packages/kernel/src/occt/client.js';
import { STEPS, SCHEMA, PASTE_FILE, PASTE_HEADING, runTimings, deviceInfo, markdownRow, resultJson, secText, WORKER_HARNESS } from './timing.mjs';
import T3D from '../../examples/ext/thermal-3d/main.js' with { type: 'text' };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let runs = 0, client = null, busy = false;
window.__timing = { state: 'idle', result: null, row: '' }; // read by the smoke test

if (matchMedia('(prefers-color-scheme: light)').matches) document.body.classList.add('light');
$('#paste-where').textContent = `${PASTE_FILE} > ${PASTE_HEADING.replace(/^#+\s*/, '')}`;
$('#steps').innerHTML = STEPS.map((s) => `<li data-step="${s.id}"><span class="nm">${esc(s.label)}<button class="i" type="button" aria-label="${esc(s.label)}: what is timed" data-tip="${esc(s.tip)}">i</button></span><span class="st mono" aria-live="polite">waiting</span></li>`).join('');
document.addEventListener('click', (e) => {
  const b = e.target.closest('.i'); document.querySelectorAll('.tipbox').forEach((t) => t.remove());
  if (!b) return; const t = document.createElement('div'); t.className = 'tipbox glass'; t.textContent = b.dataset.tip; b.closest('li, .row, header, section').appendChild(t);
});

function setStep(id, state, detail) {
  const li = document.querySelector(`[data-step="${id}"]`); if (!li) return;
  li.dataset.state = state;
  li.querySelector('.st').textContent = state === 'done' ? `${secText(detail)} s` : state === 'failed' ? 'failed' : state === 'running' ? 'running…' : 'waiting';
  let why = li.querySelector('.why');
  if (state === 'failed') { if (!why) { why = document.createElement('div'); why.className = 'why'; li.appendChild(why); } why.textContent = String(detail || 'no reason given'); } else if (why) why.remove();
}

/** The thermal-3d package in a Worker made from its bundle, as the app's extension host runs it. Resolves with { summary, warnings }. */
function analyzer() {
  const url = URL.createObjectURL(new Blob([T3D, WORKER_HARNESS], { type: 'text/javascript' }));
  const w = new Worker(url);
  const ready = new Promise((res, rej) => { w.onmessage = (e) => e.data.type === 'ready' && res(); w.onerror = (e) => rej(new Error(e.message || 'the analysis worker did not start')); });
  ready.catch(() => {}); // a worker that never starts fails the analysis step when it is reached, not as an unhandled rejection
  w.postMessage({ type: 'ping' });
  return {
    ready,
    run: (input) => new Promise((res, rej) => {
      w.onmessage = (e) => { const m = e.data; if (m.type === 'progress') setStep('analysis', 'running'); else if (m.type === 'done') res(m); else if (m.type === 'error') rej(new Error(m.message)); };
      w.onerror = (e) => rej(new Error(e.message || 'the analysis worker stopped'));
      w.postMessage({ type: 'run', input });
    }),
    stop() { w.terminate(); URL.revokeObjectURL(url); },
  };
}

async function gpuInfo() {
  try { if (!navigator.gpu) return null; const a = await navigator.gpu.requestAdapter(); if (!a) return null; return a.info || (a.requestAdapterInfo ? await a.requestAdapterInfo() : null); } catch (_) { return null; }
}

async function run() {
  if (busy) return; busy = true; runs++;
  const btn = $('#run'); btn.disabled = true; btn.textContent = 'RUNNING…'; $('#out').hidden = true;
  window.__timing.state = 'running';
  STEPS.forEach((s) => setStep(s.id, 'waiting'));
  if (client) client.terminate(); // a fresh worker each run, so the kernel load is timed again
  client = createOcctClient({ workerUrl: 'occt-worker.js' });
  const device = deviceInfo({ nav: navigator, scr: screen, dpr: devicePixelRatio, gpuInfo: await gpuInfo(), name: $('#dev').value, swControlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller) });
  const A = analyzer();
  let result;
  try {
    result = await runTimings({
      client, device, runIndex: runs, gpu: !!navigator.gpu, onStep: setStep,
      analyze: async (input) => { await A.ready; return A.run(input); },
    });
  } catch (e) { // runTimings never throws by design; if it does, say so rather than leave the button stuck
    result = { schema: SCHEMA, when: new Date().toISOString(), run: runs, device, steps: {}, failed: Object.fromEntries(STEPS.map((s) => [s.id, String((e && e.message) || e)])), analysis: null, notes: [], complete: false };
    STEPS.forEach((s) => setStep(s.id, 'failed', result.failed[s.id]));
  } finally { A.stop(); client.terminate(); client = null; }
  const row = markdownRow(result);
  $('#row').value = row; $('#json').textContent = resultJson(result);
  $('#verdict').textContent = result.complete ? 'Done. Copy the row into the roadmap.' : 'Some steps failed: the row says which, and each failed step says why.';
  $('#verdict').dataset.state = result.complete ? 'ok' : 'bad';
  $('#notes').textContent = result.notes.join(' ');
  $('#out').hidden = false;
  btn.disabled = false; btn.textContent = 'RUN AGAIN'; busy = false;
  window.__timing = { state: 'done', result, row };
}

async function copy(text, btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
    const t = document.createElement('textarea'); t.value = text; t.readOnly = true; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; } t.remove();
  }
  const was = btn.textContent; btn.textContent = ok ? 'COPIED' : 'SELECT AND COPY'; setTimeout(() => { btn.textContent = was; }, 1600);
}

$('#run').addEventListener('click', run);
$('#copy-row').addEventListener('click', (e) => copy($('#row').value, e.currentTarget));
$('#copy-json').addEventListener('click', (e) => copy($('#json').textContent, e.currentTarget));
