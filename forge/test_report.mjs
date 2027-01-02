// The printable report page (headless): one self-contained HTML string. Checks: no network references (no src/href/url() to http, no
// script, no link, no import), images only as data URIs, every section present, heat power labelled assumed unless the user set it,
// pass/fail rows, the comparison with the original case, validity labels, escaping, and the gathering code on a fake app state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReportHtml, scoreLabels } from './src/report-html.js';
import { sizeFacts, analysisSections } from './src/export-ui.js';

const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const base = () => ({
  name: 'Sensor <board> & case', when: Date.UTC(2026, 11, 3, 4, 0), kernel: 'occt', ghost: true,
  images: [['iso', 'Iso'], ['top', 'Top'], ['front', 'Side']].map(([id, label]) => ({ id, label, src: PX })),
  card: { passed: false, failed: ['wall'], checks: [{ label: 'No part collides with the case', pass: true, detail: '0 mm³' }, { label: 'Wall around parts', pass: false, detail: 'min 0.9 mm < 1.2 mm' }, { label: 'Hottest part within limit', pass: true, detail: '60.1 °C <= 85 °C', validity: 'estimate', severity: 'hard' }] },
  size: { envelope_mm: [40, 30, 20], plastic_mm3: 9000, density: 1.24, mass_g: 11.16, original: { envelope_mm: [70, 46, 26], plastic_mm3: 22000 }, bodies: [{ name: 'Shell', size_mm: [40, 30, 20], volume_mm3: 8000, mass_g: 9.9 }, { name: 'Cap', size_mm: [30, 10, 2], volume_mm3: 1000, mass_g: 1.2 }] },
  heat: [{ target: 'board part BOARD', power_W: 1, assumed: true }],
  analyses: [{ id: 'xyz.heat/thermal-estimate', label: 'Heat', validity: 'estimate', verdict: 'The hottest part reaches about 60 °C (limit 85 °C): looks fine. Assuming 1.0 W of board heat.', level: 'ok', summary: [{ label: 'Hottest part', value: '60.1 °C' }, { label: 'Part temperature (USB)', value: '48.2 °C' }], assumptions: [{ text: '1 W of heat in the board part BOARD (assumed)', assumed: true }, { text: 'Ambient 25 °C, still air' }], warnings: ['Vents were sized from the assumed power.'] }],
  warnings: ['Cap is not a valid solid'],
});

test('report: self-contained (no network, no script), data-URI images, every section, escaping', () => {
  const html = buildReportHtml(base());
  assert.ok(html.startsWith('<!doctype html>'));
  assert.doesNotMatch(html, /<script|<link|<iframe|<object|<embed|@import|<a\s/i);
  assert.doesNotMatch(html, /(src|href|action|poster|data)\s*=\s*["']\s*(https?:)?\/\//i, 'no attribute points at the network');
  assert.doesNotMatch(html, /url\(\s*["']?(https?:)?\/\//i, 'no css url() to the network');
  assert.equal([...html.matchAll(/<img [^>]*src="([^"]+)"/g)].every((m) => m[1].startsWith('data:image/')), true);
  assert.equal((html.match(/<img /g) || []).length, 3);
  for (const id of ['r-name', 'r-views', 'r-score', 'r-size', 'r-analyses', 'r-warnings']) assert.ok(html.includes(`id="${id}"`), 'section ' + id);
  assert.match(html, /Sensor &lt;board&gt; &amp; case/); assert.doesNotMatch(html, /Sensor <board>/);
  assert.match(html, /faint outline is the original case/);
});

test('report: scorecard rows pass/fail, comparison with the original case, validity labels, assumed heat', () => {
  const html = buildReportHtml(base());
  assert.equal((html.match(/mark p">PASS/g) || []).length, 2); assert.equal((html.match(/mark f">FAIL/g) || []).length, 1);
  assert.match(html, /1 check failing/); assert.match(html, /70\.0 × 46\.0 × 26\.0/); assert.match(html, /40\.0 × 30\.0 × 20\.0/);
  assert.match(html, /-5\d %/, 'volume change against the original'); assert.match(html, /-59 %/);
  assert.match(html, /<span class="tag">estimate<\/span>/); assert.match(html, /Estimate: a simplified model/);
  assert.match(html, /<span class="tag assumed">assumed<\/span>/); assert.match(html, /board part BOARD 1\.0 W <span class="tag assumed">assumed/);
  assert.match(html, /Part temperature \(USB\)/);
  assert.match(html, /Cap is not a valid solid/); assert.match(html, /Check failing: Wall around parts/);
  const set = base(); set.heat = [{ target: 'board part BOARD', power_W: 2.5, assumed: false }];
  const h2 = buildReportHtml(set); assert.match(h2, /2\.5 W <span class="tag">set by you<\/span>/); assert.doesNotMatch(h2, /BOARD 2\.5 W <span class="tag assumed"/);
});

test('report: two scorecard rows with the same words name the analysis they come from (Heat, Heat 3D)', () => {
  const d = base(); d.card = { passed: false, failed: ['xyz.heat:thermal-3d:max-outer-temp'], checks: [
    { id: 'xyz.heat:thermal-estimate:max-outer-temp', label: 'Outer surface within limit (touch)', pass: true, detail: '43.3 °C, limit 48 °C' },
    { id: 'xyz.heat:thermal-3d:max-outer-temp', label: 'Outer surface within limit (touch)', pass: false, detail: '55.4 °C, limit 48 °C' },
    { id: 'wall', label: 'Wall around parts', pass: true, detail: 'ok' }] };
  const html = buildReportHtml(d);
  assert.match(html, /Outer surface within limit \(touch\) \(Heat\)/); assert.match(html, /Outer surface within limit \(touch\) \(Heat 3D\)/);
  assert.equal((html.match(/Outer surface within limit \(touch\)(?! \()/g) || []).length, 0, 'no row is left with the bare, identical text');
  assert.match(html, /<td>Wall around parts<\/td>/, 'a label that is not repeated is left as it is');
  assert.deepEqual(scoreLabels([{ id: 'a:b:c', label: 'X', pass: true }, { id: 'a:b:d', label: 'Y', pass: true }]), ['X', 'Y']);
});

test('report: honest when there is nothing: no checks, no analyses, no images, no original case', () => {
  const html = buildReportHtml({ name: 'x', kernel: 'manifold', images: [], card: null, size: { envelope_mm: [10, 10, 10], plastic_mm3: 1000, density: 1.24, mass_g: 1.2, original: null, bodies: [] }, heat: [], analyses: [], warnings: [] });
  assert.match(html, /checks not run/); assert.match(html, /have not been run/); assert.match(html, /No analysis has been run/); assert.match(html, /No renders were available/); assert.match(html, /Estimates, made on fast curves/);
  assert.match(html, /no original case/); assert.doesNotMatch(html, /<img /);
});

test('gathering: size facts against the original, analysis sections only for results of this very design', async () => {
  const bodies = [{ name: 'Shell', volume: 8000, bbox: { min: [0, 0, 0], max: [40, 30, 20] } }, { name: 'Cap', volume: 1000, bbox: { min: [40, 5, 5], max: [42, 25, 15] } }, { name: 'ghost', ghost: true, volume: 0, bbox: { min: [0, 0, 0], max: [1, 1, 1] } }];
  const asm = { kind: 'assembly', orient: [1, 0, 0, 0, 1, 0, 0, 0, 1], parts: [{ name: 'CASE', tag: 'case', bbox: { min: [0, 0, 0], max: [70, 46, 26] }, vol: 22000 }] };
  const S = { project: { name: 'p', settings: { density: 1.24 }, assets: { a: asm }, bodies: {}, features: [], pcb: { components: [] }, analysis: { materials: [], conditions: { ambient: { temperature_K: 298.15, airspeed_ms: 0, gravity: 'down' }, heat: [{ id: 'board', target: { pcb: 'BOARD' }, power_W: 1, assumed: true }], mounts: [], loads: [], limits: {} } }, ext: {} }, result: { bodies } };
  const f = sizeFacts(S, null);
  assert.deepEqual(f.envelope_mm, [42, 20, 30], 'a case stands with y up: length, width, height'); assert.deepEqual(f.original.envelope_mm, [70, 26, 46], 'and so does the one it came in'); assert.equal(f.plastic_mm3, 9000); assert.equal(f.bodies.length, 2); assert.ok(f.original && f.original.plastic_mm3 === 22000);
  assert.ok(Math.abs(f.mass_g - 11.16) < 1e-9);
  const res = { id: 'xyz.heat/thermal-estimate', validity: 'estimate', summary: [{ metric: 'max_component_temp', value: 60.14, unit: '°C' }, { metric: 'total_heat', value: 1, unit: 'W' }], warnings: ['w1'], fields: [] };
  const mk = (fresh) => ({ declared: () => [{ ext: 'xyz.heat', item: { id: 'thermal-estimate', label: 'Heat', checks: [] } }, { ext: 'xyz.heat', item: { id: 'thermal-3d', label: 'Heat 3D', checks: [] } }], currentAll: async () => new Map(fresh ? [[res.id, res]] : []) });
  S.result.bodies = bodies.filter((b) => !b.ghost);
  const a = await analysisSections(S, mk(true));
  assert.equal(a.length, 1); assert.equal(a[0].label, 'Heat'); assert.equal(a[0].validity, 'estimate');
  assert.ok(a[0].summary.some((s) => /60\.1/.test(s.value)), JSON.stringify(a[0].summary));
  assert.ok(a[0].assumptions.some((t) => t.assumed && /assumed/.test(t.text)), 'the guessed power is flagged');
  assert.ok(a[0].assumptions.some((t) => /Ambient 25 °C, still air/.test(t.text)));
  assert.deepEqual(await analysisSections(S, mk(false)), [], 'nothing of an earlier version is in the report');
  S.project.analysis.conditions.heat = [{ id: 'board', target: { pcb: 'BOARD' }, power_W: 2, assumed: undefined }];
  const as = (await analysisSections(S, mk(true)))[0].assumptions; assert.ok(as.filter((t) => /of heat/.test(t.text)).every((t) => !t.assumed && /set by you/.test(t.text)), 'a number the user set is not marked assumed'); assert.ok(as.some((t) => t.assumed && /material chosen/.test(t.text)), 'a body with no material says PLA is assumed');
});

test('report: rows that have not run are "not run" (neutral) and the header says incomplete, never all pass; plain words; estimate labels', () => {
  const b = base();
  b.card = { passed: false, failed: ['x'], checks: [{ label: 'Wall around parts', pass: true, detail: '1.4 mm' }, { label: 'Heat 3D: hottest part within limit', pass: false, severity: 'advisory', detail: 'not run yet (Analyze > Run)' }] };
  b.analyses[0].warnings = ['Validity "estimate": the analytic cases pass (analysis-validation/cases/thermal-3d.json) but the 3D enclosure reference from the Alloy Runner (Elmer) does not exist yet, so the result is not claimed as validated.'];
  const html = buildReportHtml(b);
  assert.match(html, /incomplete: 1 not run yet/); assert.doesNotMatch(html, /all checks pass/); assert.doesNotMatch(html, /mark f">FAIL/);
  assert.match(html, /mark n">NOT RUN/); assert.match(html, /One tap to run it: Analyze, then Run/);
  assert.doesNotMatch(html, /analysis-validation|Elmer|thermal-3d\.json/); assert.match(html, /Validated on simple cases only: an estimate, not a sign-off/);
  assert.match(html, /Plastic \(cm³, estimate\)/); assert.match(html, /Mass \(g, estimate\)/);
  const real = base(); real.card.checks.push({ label: 'x', pass: false, severity: 'advisory', detail: 'not run yet' });
  assert.match(buildReportHtml(real), /1 check failing/, 'a real failure still shows as failing next to a not-run row');
  const ok = base(); ok.card = { passed: true, failed: [], checks: [{ label: 'a', pass: true, detail: '' }] }; assert.match(buildReportHtml(ok), /all checks pass/);
});

test('the report scorecard labels are the pane labels: one source (labels.js checkLabel), old wordings never reach the page, duplicates get their source', async () => {
  const { checkLabel } = await import('../packages/core/src/labels.js');
  // the labels an extension manifest or the exact checks carry, as stored, and what the Check pane shows (pcb-ui.js uses checkLabel on them)
  const rows = [
    { id: 'features', label: 'No failing features', pass: true, detail: '4 features built' },
    { id: 'xyz.mdhv.thermal-3d:thermal-3d:max-temp', label: 'Hottest point ≤ limit', pass: true, detail: 'max_temp 74.96 °C <= 85 °C · estimate', validity: 'estimate' },
    { id: 'xyz.mdhv.thermal-3d:thermal-3d:max-outer-temp', label: 'Outer surface ≤ limit (touch)', pass: false, detail: 'max_outer_surface_temp 53.56 °C <= 48 °C', validity: 'estimate' },
  ];
  const pane = rows.map((r) => checkLabel(r.label, r.pass));
  assert.deepEqual(pane, ['All features built', 'Hottest point within limit', 'Outer surface within limit (touch)']);
  assert.deepEqual(scoreLabels(rows), pane, 'the report row labels equal the pane labels');
  const d = base(); d.card = { passed: false, failed: ['x'], checks: rows };
  const html = buildReportHtml(d);
  assert.doesNotMatch(html, /No failing features|≤ limit|max_temp|max_outer_surface_temp/, 'no old wording or raw metric id reaches the report');
  assert.match(html, /All features built/); assert.match(html, /Outer surface \(touch\) 53\.56 °C ≤ 48 °C|53\.56 °C ≤ 48 °C/);
  // a failing features row reads the same in both places
  assert.equal(checkLabel('No failing features', false), 'Some features did not build'); assert.deepEqual(scoreLabels([{ id: 'features', label: 'No failing features', pass: false }]), ['Some features did not build']);
  // two rows that would read the same keep their source
  const dup = [{ id: 'xyz.heat:thermal-estimate:outer', label: 'Outer surface ≤ limit (touch)', pass: true }, { id: 'xyz.mdhv.thermal-3d:thermal-3d:max-outer-temp', label: 'Outer surface ≤ limit (touch)', pass: false }];
  assert.deepEqual(scoreLabels(dup), ['Outer surface within limit (touch) (Heat)', 'Outer surface within limit (touch) (Heat 3D)']);
});

test('the analysis section heading in the report uses the app\'s analysis names (Heat 3D, not Thermal 3D)', async () => {
  const { canonAnalysis } = await import('../packages/core/src/labels.js');
  assert.equal(canonAnalysis('Thermal 3D'), 'Heat 3D'); assert.equal(canonAnalysis('Thermal estimate'), 'Heat');
  const src = (await import('node:fs')).readFileSync(new URL('./src/export-ui.js', import.meta.url), 'utf8');
  assert.match(src, /label: canonAnalysis\(d\.item\.label \|\| d\.item\.id\)/);
});
