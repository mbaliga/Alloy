// The printable report: ONE self-contained HTML page (inline CSS, images as data URIs, no scripts, no links, no network). Pure string
// building from plain data so it is testable headless; src/export-ui.js gathers the data from the live app.
//
//   buildReportHtml({ name, when, kernel, images:[{id,label,src}], ghost, card, size, heat, conditions, analyses, warnings }) -> string
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
import { fmtLen, LEN } from './units.js';
import { checkLabel, detailLabel } from './labels.js';
let UNIT = { len: 'mm', dec: 1 }; // set per report from the project's units; geometry is always mm
const nl = (v) => (Number.isFinite(+v) ? fmtLen(+v, { unit: UNIT.len, dec: UNIT.dec, bare: true }) : '–');
const n1 = (v) => (Number.isFinite(+v) ? (Math.round(+v * 10) / 10).toFixed(1) : '–');
const pct = (a, b) => (b ? `${a / b - 1 > 0 ? '+' : ''}${Math.round((a / b - 1) * 100)} %` : '');
/** Plain words for the report: no file paths, no internal roadmap talk, no solver names. */
export function plainText(t) {
  return String(t == null ? '' : t)
    .replace(/^Validity "estimate":.*analysis-validation\/.*$/s, 'Validated on simple cases only: an estimate, not a sign-off.')
    .replace(/\s*\(?analysis-validation\/[\w./-]+\)?/g, '')
    .replace(/\bAlloy Runner \(Elmer\)/g, 'a full 3D reference')
    .replace(/\bElmer reference\b/g, 'full 3D reference').replace(/\bElmer\b/g, 'a full 3D reference')
    .trim();
}
const NOT_RUN = /not run yet/i;
const SOURCE = { 'thermal-estimate': 'Heat', 'thermal-3d': 'Heat 3D', airflow: 'Airflow', structural: 'Strength', fatigue: 'Fatigue' };
/** The scorecard labels, one per row. Two rows that would read the same (the Heat and the Heat 3D outer-surface checks) name the analysis they come from. Pure. */
export function scoreLabels(checks) {
  const base = checks.map((c) => checkLabel(c.label, c.pass)), seen = {};
  for (const l of base) seen[l] = (seen[l] || 0) + 1;
  return base.map((l, i) => {
    if (seen[l] < 2) return l;
    const aid = String(checks[i].id || '').split(':')[1], src = SOURCE[aid];
    return src ? `${l} (${src})` : l;
  });
}
const VALIDITY_SHORT = { estimate: 'Estimate: a simplified model for comparing designs and catching gross errors, not a sign-off.', validated: 'Validated on reference test cases within the stated tolerance.', experimental: 'Experimental: not validated; never decides a pass or fail.' };

const CSS = `
:root{color-scheme:light}*{box-sizing:border-box}
body{margin:0;background:#fff;color:#14191c;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:900px;margin:0 auto;padding:28px 20px 48px}
h1{font-size:26px;margin:2px 0 4px;letter-spacing:.2px}h2{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-family:ui-monospace,Menlo,Consolas,monospace;color:#4a5a63;border-bottom:1px solid #cfd8dc;padding-bottom:4px;margin:30px 0 10px}
.mono{font-family:ui-monospace,Menlo,Consolas,monospace}.dim{color:#5b6a73}.sub{font-size:12px}
.pill{display:inline-block;padding:2px 9px;border-radius:99px;border:1px solid #9fb0b8;font:11px/1.6 ui-monospace,Menlo,Consolas,monospace;text-transform:uppercase;letter-spacing:.08em}
.pill.ok{background:#e3f6ee;border-color:#58b894;color:#0d5a40}.pill.bad{background:#fde8e8;border-color:#e08a8a;color:#8a1c1c}.pill.warn{background:#fff3dc;border-color:#d9a845;color:#7a5200}
.views{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.views figure{margin:0}.views img{width:100%;display:block;border:1px solid #cfd8dc;border-radius:6px;background:#eef1f3}
figcaption{font-size:11px;color:#5b6a73;margin-top:3px;font-family:ui-monospace,Menlo,Consolas,monospace;text-transform:uppercase;letter-spacing:.08em}
table{border-collapse:collapse;width:100%;margin:6px 0}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #e1e7ea;vertical-align:top;font-size:13px}th{font:11px ui-monospace,Menlo,Consolas,monospace;text-transform:uppercase;letter-spacing:.08em;color:#4a5a63}
td.num{text-align:right;font-variant-numeric:tabular-nums}tr.fail td{background:#fff5f5}.mark{font-weight:700}.mark.p{color:#0d7a55}.mark.f{color:#b02020}.mark.n{color:#5b6a73}tr.notrun td{background:#f4f7f8;color:#4a5a63}
.an{border:1px solid #cfd8dc;border-radius:8px;padding:10px 14px;margin:10px 0;break-inside:avoid}.an h3{margin:0 0 4px;font-size:15px}
.verdict{margin:6px 0;padding:6px 10px;border-left:3px solid #9fb0b8;background:#f4f7f8}.verdict.ok{border-color:#58b894}.verdict.bad{border-color:#e08a8a}.verdict.warn{border-color:#d9a845}
.tag{font:11px ui-monospace,Menlo,Consolas,monospace;border:1px solid #b9c6cc;border-radius:4px;padding:0 5px;color:#4a5a63;text-transform:uppercase;letter-spacing:.06em}.tag.assumed{background:#fff3dc;border-color:#d9a845;color:#7a5200}
ul{margin:4px 0;padding-left:20px}footer{margin-top:34px;font-size:12px;color:#5b6a73;border-top:1px solid #cfd8dc;padding-top:8px}
@media (max-width:640px){.views{grid-template-columns:1fr}}
@media print{main{padding:0;max-width:none}h2{break-after:avoid}.an,table,figure{break-inside:avoid}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@page{size:A4;margin:14mm}`;

const table = (head, rows, cls = []) => `<table><thead><tr>${head.map((t, i) => `<th${cls[i] ? ` class="${cls[i]}"` : ''}>${esc(t)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
const tr = (cells, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}>${cells.join('')}</tr>`;
const td = (v, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${v}</td>`;

export function buildReportHtml(d) {
  UNIT = { len: d.units && LEN[d.units.len] ? d.units.len : 'mm', dec: d.units && d.units.dec != null ? Math.max(0, Math.min(4, d.units.dec)) : 1 };
  const out = [], name = d.name || 'Untitled', when = d.when ? new Date(d.when).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '';
  const card = d.card, notRun = card ? card.checks.filter((c) => !c.pass && NOT_RUN.test(c.detail || '')) : [], fails = card ? card.checks.filter((c) => !c.pass && !NOT_RUN.test(c.detail || '')) : [];
  const sizeNow = d.size || {};
  const verdictPill = !card ? '<span class="pill warn">checks not run</span>' : fails.length ? `<span class="pill bad">${fails.length} check${fails.length === 1 ? '' : 's'} failing</span>${notRun.length ? ` <span class="pill warn">${notRun.length} not run yet</span>` : ''}` : notRun.length ? `<span class="pill warn">incomplete: ${notRun.length} not run yet</span>` : '<span class="pill ok">all checks pass</span>';
  out.push(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(name)} (Alloy Forge report)</title><style>${CSS}</style></head><body><main>`);
  out.push(`<header><div class="mono dim sub">ALLOY FORGE · REPORT</div><h1 id="r-name">${esc(name)}</h1><div class="dim sub">${esc(when)} ${verdictPill}</div></header>`);

  // 1 renders
  out.push('<section id="r-views"><h2>Views</h2>');
  if ((d.images || []).length) {
    out.push(`<div class="views">${d.images.map((im) => `<figure><img alt="${esc(im.label)} view of ${esc(name)}" src="${esc(im.src)}"><figcaption>${esc(im.label)}</figcaption></figure>`).join('')}</div>`);
    out.push(`<p class="dim sub">Rendered in your browser from the same model as the editor.${d.ghost ? ' The faint outline is the original case the board came in, for comparison.' : ''}</p>`);
  } else out.push('<p class="dim">No renders were available (the 3D view could not be drawn).</p>');
  out.push('</section>');

  // 2 scorecard
  out.push(`<section id="r-score"><h2>Scorecard</h2><p class="dim sub">${esc(d.kernel === 'occt' ? 'Exact B-rep checks.' : 'Mesh checks: estimates, not exact.')}</p>`);
  const labels = card && card.checks.length ? scoreLabels(card.checks) : [];
  if (card && card.checks.length) out.push(table(['', 'Check', 'Detail'], card.checks.map((c, i) => { const nr = !c.pass && NOT_RUN.test(c.detail || ''); return tr([td(nr ? '<span class="mark n">NOT RUN</span>' : `<span class="mark ${c.pass ? 'p' : 'f'}">${c.pass ? 'PASS' : 'FAIL'}</span>`), td(esc(labels[i]) + (c.severity === 'advisory' ? ' <span class="tag">advisory</span>' : '') + (c.validity && c.validity !== 'validated' ? ` <span class="tag">${esc(c.validity)}</span>` : '')), td(nr ? 'Not run yet. One tap to run it: Analyze, then Run, then export again.' : esc(detailLabel(c.detail || '')))], c.pass ? '' : nr ? 'notrun' : 'fail'); })));
  else out.push('<p class="dim">The checks have not been run for this design. Open the Check pane and press run checks, then export again.</p>');
  out.push('</section>');

  // 3 size and mass
  out.push('<section id="r-size"><h2>Size, volume and mass</h2>');
  const o = sizeNow.original;
  if (sizeNow.envelope_mm) {
    const vol = (e) => e.reduce((a, b) => a * b, 1);
    const rows = [tr([td(`Envelope (${UNIT.len})`), td(esc(o ? o.envelope_mm.map(nl).join(' × ') : 'no original case'), 'num'), td(esc(sizeNow.envelope_mm.map(nl).join(' × ')), 'num'), td(o ? esc(pct(vol(sizeNow.envelope_mm), vol(o.envelope_mm)) + ' volume') : '', 'num')])];
    if (o && o.plastic_mm3) rows.push(tr([td('Plastic (cm³, estimate)'), td(n1(o.plastic_mm3 / 1000), 'num'), td(n1(sizeNow.plastic_mm3 / 1000), 'num'), td(esc(pct(sizeNow.plastic_mm3, o.plastic_mm3)), 'num')]));
    else rows.push(tr([td('Plastic (cm³, estimate)'), td('–', 'num'), td(n1((sizeNow.plastic_mm3 || 0) / 1000), 'num'), td('', 'num')]));
    rows.push(tr([td(`Mass (g, estimate) at ${esc(sizeNow.density)} g/cm³`), td(o && o.plastic_mm3 ? n1(o.plastic_mm3 / 1000 * sizeNow.density) : '–', 'num'), td(n1(sizeNow.mass_g), 'num'), td(o && o.plastic_mm3 ? esc(pct(sizeNow.plastic_mm3, o.plastic_mm3)) : '', 'num')]));
    out.push(table(['', o ? 'Original case' : 'Original', 'This design', 'Change'], rows, ['', 'num', 'num', 'num']));
    out.push(`<p class="dim sub">Mass is the printed plastic only (volume × the density in the project settings, ${esc(sizeNow.density)} g/cm³: an estimate, it ignores infill and walls the slicer will choose).${o ? ' Original-case plastic is measured from the imported case solids.' : ''}</p>`);
  }
  if ((sizeNow.bodies || []).length) out.push(table(['Body', `Size (${UNIT.len})`, 'Volume (cm³)', 'Mass (g)'], sizeNow.bodies.map((b) => tr([td(esc(b.name)), td(esc(b.size_mm.map(nl).join(' × ')), 'num'), td(n1(b.volume_mm3 / 1000), 'num'), td(n1(b.mass_g), 'num')])), ['', 'num', 'num', 'num']));
  out.push('</section>');

  // 4 analyses
  out.push('<section id="r-analyses"><h2>Analyses</h2>');
  const heat = d.heat || [];
  if (heat.length) out.push(`<p class="sub"><b>Heat sources:</b> ${heat.map((h) => `${esc(h.target)} ${n1(h.power_W)} W <span class="tag${h.assumed ? ' assumed' : ''}">${h.assumed ? 'assumed' : 'set by you'}</span>`).join('; ')}</p>`);
  if ((d.analyses || []).length) {
    for (const a of d.analyses) {
      out.push(`<div class="an" data-analysis="${esc(a.id)}"><h3>${esc(a.label)} <span class="tag">${esc(a.validity)}</span>${a.fresh === false ? ' <span class="tag assumed">older than the design: run again</span>' : ''}</h3>`);
      if (a.verdict) out.push(`<div class="verdict ${esc(a.level || '')}">${esc(a.verdict)}</div>`);
      out.push(`<p class="dim sub">${esc(VALIDITY_SHORT[a.validity] || a.validity)}</p>`);
      if (a.summary.length) out.push(table(['Result', 'Value'], a.summary.map((s) => tr([td(esc(s.label)), td(esc(s.value), 'num')])), ['', 'num']));
      if (a.assumptions.length) out.push(`<div class="sub"><b>Assumptions</b></div><ul>${a.assumptions.map((t) => `<li>${t.assumed ? '<span class="tag assumed">assumed</span> ' : ''}${esc(t.text)}</li>`).join('')}</ul>`);
      if (a.warnings.length) out.push(`<div class="sub"><b>Warnings</b></div><ul>${a.warnings.map((t) => `<li>${esc(plainText(t))}</li>`).join('')}</ul>`);
      out.push('</div>');
    }
  } else out.push('<p class="dim">No analysis has been run on this design yet (Analyze, then Run). Nothing is estimated here without a run.</p>');
  out.push('</section>');

  // 5 warnings
  const warns = [...(d.warnings || [])];
  for (const c of notRun) warns.push(`Not run yet: ${c.label}. Run it under Analyze, then export again.`);
  for (const c of fails) warns.push(`Check failing: ${checkLabel(c.label, c.pass)}${c.detail ? ' (' + detailLabel(c.detail) + ')' : ''}`);
  out.push('<section id="r-warnings"><h2>Warnings</h2>');
  out.push(warns.length ? `<ul>${warns.map((w) => `<li>${esc(plainText(w))}</li>`).join('')}</ul>` : '<p class="dim">None.</p>');
  out.push('</section>');
  out.push('<footer>Generated by Alloy Forge in your browser: nothing in this file was sent anywhere and the page loads nothing. Results labelled estimate are simplified models; use them to compare designs, not as a sign-off. Print or save as PDF from the browser.</footer></main></body></html>');
  return out.join('\n');
}
