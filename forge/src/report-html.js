// The printable report: ONE self-contained HTML page (inline CSS, images as data URIs, no scripts, no links, no network). Pure string
// building from plain data so it is testable headless; src/export-ui.js gathers the data from the live app.
//
//   buildReportHtml({ name, when, kernel, images:[{id,label,src}], ghost, card, size, heat, conditions, analyses, warnings, space?, subject? }) -> string
//   space: a space report (src/space-report.js) adds Summary, Space and clearances, and Assumptions
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
import { SIDE_AXES } from '../../packages/core/src/sides.js';
import { fmtLen, LEN } from './units.js';
import { checkLabel, detailLabel, cardRows, fmtWatts } from '../../packages/core/src/labels.js';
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
.m{font:10px ui-monospace,Menlo,Consolas,monospace;text-transform:uppercase;letter-spacing:.06em;color:#4a5a63;border:1px solid #cfd8dc;border-radius:4px;padding:0 4px;margin-left:4px;white-space:nowrap}.m.exact{color:#0d5a40;border-color:#9fd6c0}.m.estimate{color:#7a5200;border-color:#e2c27a}
.bar{display:inline-block;height:9px;background:#58b894;border-radius:2px;vertical-align:middle}.barw{display:inline-block;width:160px;background:#eef1f3;border-radius:2px;margin-right:6px}
.score{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}.score div{border:1px solid #cfd8dc;border-radius:8px;padding:8px 10px;break-inside:avoid}.score b{display:block;font-size:17px}.score span.k{font:10px ui-monospace,Menlo,Consolas,monospace;text-transform:uppercase;letter-spacing:.08em;color:#4a5a63}
.score div.bad{border-color:#e08a8a;background:#fff5f5}
.tag{font:11px ui-monospace,Menlo,Consolas,monospace;border:1px solid #b9c6cc;border-radius:4px;padding:0 5px;color:#4a5a63;text-transform:uppercase;letter-spacing:.06em}.tag.assumed{background:#fff3dc;border-color:#d9a845;color:#7a5200}
ul{margin:4px 0;padding-left:20px}footer{margin-top:34px;font-size:12px;color:#5b6a73;border-top:1px solid #cfd8dc;padding-top:8px}
@media (max-width:640px){.views{grid-template-columns:1fr}}
@media print{main{padding:0;max-width:none}h2{break-after:avoid}.an,table,figure{break-inside:avoid}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@page{size:A4;margin:14mm}`;

const table = (head, rows, cls = []) => `<table><thead><tr>${head.map((t, i) => `<th${cls[i] ? ` class="${cls[i]}"` : ''}>${esc(t)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
const tr = (cells, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}>${cells.join('')}</tr>`;
const td = (v, cls = '') => `<td${cls ? ` class="${cls}"` : ''}>${v}</td>`;

const SIDE_NAME = { ...Object.fromEntries(Object.entries(SIDE_AXES.case).map(([w, d]) => [d, `${w} ${d}`])), between: 'between the parts' };
const mtag = (m) => (m ? ` <span class="m ${esc(m)}">${esc(m)}</span>` : '');
const mm3 = (v) => (Number.isFinite(+v) ? `${Math.round(+v).toLocaleString('en')} mm³` : '–');
const mmv = (v) => (Number.isFinite(+v) ? `${(Math.round(+v * 100) / 100).toFixed(2)} mm` : '–');
const STATUS = { clear: 'clear', touching: 'touching', interferes: 'OVERLAPS', far: 'not reached' };
/** The space and clearance sections (src/space-report.js, merged with the exact pass). Every number has its unit and its method. */
export function spaceHtml(sp, { subject = '' } = {}) {
  const o = [], c = sp.clearanceStats || {}, bad = (sp.clearances || []).filter((x) => x.status === 'interferes'), touch = (sp.clearances || []).filter((x) => x.status === 'touching');
  const cell = (k, v, m, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><span class="k">${esc(k)}</span><b>${v}</b>${mtag(m)}</div>`;
  o.push(`<section id="r-summary"><h2>Summary</h2><p class="dim sub">${esc(subject)}${sp.grid ? ` · sampled on a ${esc(sp.grid.h)} mm grid` : ''}${sp.exact ? ` · exact measuring: ${esc(sp.exact.parts)} parts in ${esc(Math.round((sp.exact.seconds || 0) * 10) / 10)} s` : ''}</p><div class="score">`);
  o.push(cell('Inside space', mm3(sp.cavity.volume_mm3.value), sp.cavity.volume_mm3.method));
  o.push(cell('Parts', mm3(sp.parts.volume_mm3.value) + ` (${esc(sp.parts.count)})`, sp.parts.volume_mm3.method));
  o.push(cell('Unused space', `${mm3(sp.unused.volume_mm3.value)}${sp.unused.share != null ? ` · ${Math.round(sp.unused.share * 100)} %` : ''}`, sp.unused.volume_mm3.method));
  o.push(cell('Min clearance to walls', c.min ? `${mmv(c.min.clearance_mm)} · ${esc(c.min.name)}` : '–', c.method, bad.length ? 'bad' : ''));
  o.push(cell('Max of the minimum clearances', c.max ? `${mmv(c.max.clearance_mm)} · ${esc(c.max.name)}` : '–', c.method));
  o.push(cell('Overlapping the walls', `${bad.length} part${bad.length === 1 ? '' : 's'}${touch.length ? ` · ${touch.length} touching` : ''}`, c.method, bad.length ? 'bad' : ''));
  if (sp.wall) o.push(cell('Wall thickness', `${mmv(sp.wall.min)} min · ${mmv(sp.wall.mean)} mean · ${mmv(sp.wall.max)} max`, sp.wall.method));
  o.push(cell('Openings', String((sp.openings || []).length), 'sampled'));
  o.push(cell('Plastic', `${(Math.round(sp.enclosure.plastic_mm3.value / 100) / 10).toFixed(1)} cm³`, sp.enclosure.plastic_mm3.method));
  o.push(cell('Mass', `${(Math.round(sp.enclosure.mass_g.value * 10) / 10).toFixed(1)} g at ${esc(sp.enclosure.density)} g/cm³`, 'estimate'));
  o.push(cell('Print volume', sp.enclosure.print.fitsAsIs ? 'fits as placed' : sp.enclosure.print.fitsTurned ? 'fits when turned' : 'does not fit', 'exact', sp.enclosure.print.fitsTurned ? '' : 'bad'));
  o.push('</div></section>');

  o.push('<section id="r-space"><h2>Space and clearances</h2>');
  o.push(table(['Quantity', 'Value', 'Method'], [
    tr([td('Inside space (void)'), td(mm3(sp.cavity.volume_mm3.value), 'num'), td(esc(sp.cavity.volume_mm3.method) + (sp.cavity.volume_mm3.how ? `: ${esc(sp.cavity.volume_mm3.how)}` : `: ${esc(sp.cavity.note)}`))]),
    tr([td('Volume of the parts'), td(mm3(sp.parts.volume_mm3.value), 'num'), td(esc(sp.parts.volume_mm3.method))]),
    tr([td('Parts inside the void'), td(mm3(sp.parts.inCavity_mm3.value), 'num'), td(esc(sp.parts.inCavity_mm3.method))]),
    tr([td('Unused space'), td(`${mm3(sp.unused.volume_mm3.value)}${sp.unused.share != null ? ` (${Math.round(sp.unused.share * 100)} % of the void)` : ''}`, 'num'), td(esc(sp.unused.volume_mm3.method) + ': void minus the parts inside it')]),
    tr([td('Plastic volume'), td(mm3(sp.enclosure.plastic_mm3.value), 'num'), td(esc(sp.enclosure.plastic_mm3.method))]),
    tr([td('Centre of mass (plastic only, x y z)'), td(sp.enclosure.com.value ? esc(sp.enclosure.com.value.map((v) => v.toFixed(1)).join(' ')) + ' mm' : '–', 'num'), td(esc(sp.enclosure.com.method) + ', uniform density, parts left out')]),
    tr([td('Enclosure size (x × y × z)'), td(esc(sp.enclosure.size_mm.map((v) => v.toFixed(1)).join(' × ')) + ' mm', 'num'), td(`exact box; print volume ${esc(sp.enclosure.print.volume.join(' × '))} mm`)]),
  ], ['', 'num', '']));
  if (sp.cavity.exactNote) o.push(`<p class="dim sub">Exact void: ${esc(sp.cavity.exactNote)}.</p>`);
  if (sp.slack) o.push('<h3 class="sub">Free space along each axis</h3>' + table(['Axis', 'Low side', 'High side', 'Total'], ['x', 'y', 'z'].map((a) => tr([td(a), td(mmv(sp.slack[a][0]), 'num'), td(mmv(sp.slack[a][1]), 'num'), td(mmv(sp.slack[a][0] + sp.slack[a][1]), 'num')])), ['', 'num', 'num', 'num']) + `<p class="dim sub">From the parts' box to the void's box, each side; ${esc(sp.slack.method)}.</p>`);
  const sides = (sp.sides || []).filter((x) => x.volume_mm3 > 0), smax = Math.max(1, ...sides.map((x) => x.volume_mm3));
  if (sides.length) o.push('<h3 class="sub">Where the free space is</h3>' + table(['Side', 'Free space', ''], sides.sort((a, b) => b.volume_mm3 - a.volume_mm3).map((x) => tr([td(esc(SIDE_NAME[x.side] || x.side)), td(mm3(x.volume_mm3), 'num'), td(`<span class="barw"><span class="bar" style="width:${Math.round(x.volume_mm3 / smax * 100)}%"></span></span>`)])), ['', 'num', '']) + '<p class="dim sub">Free space beyond each side of the parts\' box; sampled.</p>');
  const many = (sp.clearances || []).length > 30;
  o.push(`<h3 class="sub">Clearance to the walls${many ? ' (grouped by family; the CSV lists every part)' : ''}</h3>`);
  if (many) o.push(table(['Family', 'Parts', 'Tightest', 'Min clearance', 'Nearest wall', 'Status'], (sp.families || []).map((f) => { const w = f.worst || {}; return tr([td(esc(f.family)), td(esc(f.count), 'num'), td(esc(w.name || '')), td(w.clearance_mm != null ? mmv(w.clearance_mm) + mtag(w.method) : '–', 'num'), td(esc(SIDE_NAME[w.side] || '')), td(esc(STATUS[w.status] || ''))], w.status === 'interferes' ? 'fail' : ''); }), ['', 'num', '', 'num', '', '']));
  else o.push(table(['Part', 'Min clearance', 'Nearest wall', 'Status'], (sp.clearances || []).map((x) => tr([td(esc(x.name)), td(x.clearance_mm != null ? mmv(x.clearance_mm) + mtag(x.method) : '–', 'num'), td(esc(SIDE_NAME[x.side] || '')), td(esc(STATUS[x.status] || '') + (x.overlap_mm3 ? ` ${esc(x.overlap_mm3)} mm³` : ''))], x.status === 'interferes' ? 'fail' : '')), ['', 'num', '', '']));
  if ((sp.pairs || []).length) o.push('<h3 class="sub">Closest parts to each other</h3>' + table(['Part', 'Part', 'Gap'], sp.pairs.map((p) => tr([td(esc(p.a)), td(esc(p.b)), td((p.overlap_mm3 ? `overlap ${esc(p.overlap_mm3)} mm³` : mmv(p.gap_mm)) + mtag(p.method), 'num')], p.overlap_mm3 ? 'fail' : '')), ['', '', 'num']) + `<p class="dim sub">${esc(sp.pairsChecked)} of ${esc(sp.pairsTotal)} pairs checked, closest first; the board is left out.</p>`);
  o.push('<h3 class="sub">Openings</h3>' + ((sp.openings || []).length ? table(['Side', 'Size', 'Area'], sp.openings.map((x) => tr([td(esc(SIDE_NAME[x.side] || x.side)), td(`${esc(x.size_mm[0])} × ${esc(x.size_mm[1])} mm (${esc(x.axes.join(' × '))})`, 'num'), td(`${esc(x.area_mm2)} mm²`, 'num')])), ['', 'num', 'num']) + '<p class="dim sub">Sampled: an opening narrower than a grid cell is missed.</p>' : '<p class="dim">None found on the grid.</p>'));
  o.push('</section>');
  return o.join('\n');
}
/** The method notes and the assumptions of a space report, as list items (plain text). */
export function spaceAssumptions(sp) {
  const a = [`Density ${sp.enclosure.density_text || `${sp.enclosure.density} g/cm³ (project setting)`}: the mass is an estimate.`,
    'exact: measured on the exact solids.', 'sampled: on meshes and a voxel grid; thinner features can be missed.', 'estimate: from an assumed value.',
    `The void is ${sp.cavity.volume_mm3.how || sp.cavity.note}.`,
    'Clearance: shortest distance from a part to the enclosure, toward its nearest wall.',
    'Wall thickness: sampled along x, y and z rays; slanted walls read thicker.', 'Wall min and max: the 2nd and 98th percentiles of those samples.'];
  for (const c of sp.caps || []) a.push('Capped: ' + c + '.');
  return a;
}

export function buildReportHtml(d) {
  UNIT = { len: d.units && LEN[d.units.len] ? d.units.len : 'mm', dec: d.units && d.units.dec != null ? Math.max(0, Math.min(4, d.units.dec)) : 1 };
  const out = [], name = d.name || 'Untitled', when = d.when ? new Date(d.when).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '';
  const card = d.card, { notRun, fails, look } = cardRows(card ? card.checks : []);
  const sizeNow = d.size || {};
  const verdictPill = !card ? '<span class="pill warn">checks not run</span>' : fails.length ? `<span class="pill bad">${fails.length} check${fails.length === 1 ? '' : 's'} failing</span>${notRun.length ? ` <span class="pill warn">${notRun.length} not run yet</span>` : ''}` : notRun.length ? `<span class="pill warn">incomplete: ${notRun.length} not run yet</span>` : `<span class="pill ok">all checks pass</span>${look.length ? ` <span class="pill warn">${look.length} to look at</span>` : ''}`;
  out.push(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(name)} (Alloy Forge report)</title><style>${CSS}</style></head><body><main>`);
  // d.edition: the licence edition written into every export of a marked edition (Student, Personal; src/licence.js editionMark)
  out.push(`<header><div class="mono dim sub">ALLOY FORGE · REPORT${d.edition ? ` · <span id="r-edition">${esc(String(d.edition).replace(/^Alloy Forge\s+/i, '').toUpperCase())}</span>` : ''}</div><h1 id="r-name">${esc(name)}</h1><div class="dim sub">${esc(when)} ${verdictPill}</div></header>`);

  if (d.space) out.push(spaceHtml(d.space, { subject: d.subject }));
  // 1 renders
  out.push('<section id="r-views"><h2>Views</h2>');
  if ((d.images || []).length) {
    out.push(`<div class="views">${d.images.map((im) => `<figure><img alt="${esc(im.label)} view of ${esc(name)}" src="${esc(im.src)}"><figcaption>${esc(im.label)}</figcaption></figure>`).join('')}</div>`);
    out.push(`<p class="dim sub">${d.away ? 'Drawn from the built model.' : 'Rendered in your browser from the same model as the editor.'}${d.ghost ? ' The faint outline is the original case the board came in, for comparison.' : ''}</p>`);
  } else out.push('<p class="dim">No renders were available (the 3D view could not be drawn).</p>');
  out.push('</section>');

  // 2 scorecard
  out.push(`<section id="r-score"><h2>Scorecard</h2><p class="dim sub">${esc(d.kernel === 'occt' ? 'Measured on exact curves.' : 'Estimates, made on fast curves.')}</p>`);
  const labels = card && card.checks.length ? scoreLabels(card.checks) : [];
  if (card && card.checks.length) out.push(table(['', 'Check', 'Detail'], card.checks.map((c, i) => { const nr = !c.pass && NOT_RUN.test(c.detail || ''); const look1 = look.includes(c); return tr([td(nr ? '<span class="mark n">NOT RUN</span>' : look1 ? '<span class="mark n">LOOK</span>' : `<span class="mark ${c.pass ? 'p' : 'f'}">${c.pass ? 'PASS' : 'FAIL'}</span>`), td(esc(labels[i]) + (c.severity === 'advisory' ? ' <span class="tag">advisory</span>' : '') + (c.validity && c.validity !== 'validated' ? ` <span class="tag">${esc(c.validity)}</span>` : '')), td(nr ? 'Not run yet. One tap to run it: Analyze, then Run, then export again.' : esc(detailLabel(c.detail || '')))], c.pass ? '' : nr ? 'notrun' : look1 ? 'look' : 'fail'); })));
  else out.push('<p class="dim">The checks have not been run for this design. Open the Check pane and press run checks, then export again.</p>');
  out.push('</section>');

  // 3 size and mass
  out.push('<section id="r-size"><h2>Size, volume and mass</h2>');
  const o = sizeNow.original;
  if (sizeNow.envelope_mm) {
    const vol = (e) => e.reduce((a, b) => a * b, 1);
    const rows = [tr([td(`Length × width × height${sizeNow.shut ? ', lid on' : ''} (${UNIT.len})`), td(esc(o ? o.envelope_mm.map(nl).join(' × ') : 'no original case'), 'num'), td(esc(sizeNow.envelope_mm.map(nl).join(' × ')), 'num'), td(o ? esc(pct(vol(sizeNow.envelope_mm), vol(o.envelope_mm)) + ' volume') : '', 'num')])];
    if (o && o.plastic_mm3) rows.push(tr([td('Plastic (cm³, estimate)'), td(n1(o.plastic_mm3 / 1000), 'num'), td(n1(sizeNow.plastic_mm3 / 1000), 'num'), td(esc(pct(sizeNow.plastic_mm3, o.plastic_mm3)), 'num')]));
    else rows.push(tr([td('Plastic (cm³, estimate)'), td('–', 'num'), td(n1((sizeNow.plastic_mm3 || 0) / 1000), 'num'), td('', 'num')]));
    rows.push(tr([td(`Mass (g, estimate) at ${esc(sizeNow.density)} g/cm³`), td(o && o.plastic_mm3 ? n1(o.plastic_mm3 / 1000 * sizeNow.density) : '–', 'num'), td(n1(sizeNow.mass_g), 'num'), td(o && o.plastic_mm3 ? esc(pct(sizeNow.plastic_mm3, o.plastic_mm3)) : '', 'num')]));
    out.push(table(['', o ? 'Original case' : 'Original', 'This design', 'Change'], rows, ['', 'num', 'num', 'num']));
    out.push(`<p class="dim sub">Mass is the printed plastic only (volume × density: ${esc(sizeNow.density_text || `${sizeNow.density} g/cm³, the project setting`)}). It is an estimate and ignores infill and walls the slicer will choose.${o ? ' Original-case plastic is measured from the imported case solids.' : ''}</p>`);
  }
  if ((sizeNow.bodies || []).length) out.push(table(['Body', `Length × width × height (${UNIT.len})`, 'Volume (cm³)', 'Mass (g)'], sizeNow.bodies.map((b) => tr([td(esc(b.name)), td(esc(b.size_mm.map(nl).join(' × ')), 'num'), td(n1(b.volume_mm3 / 1000), 'num'), td(n1(b.mass_g), 'num')])), ['', 'num', 'num', 'num']));
  if (d.frame) out.push(`<p class="dim sub" id="r-frame">${esc(d.frame)}</p>`);
  out.push('</section>');

  // 4 analyses
  out.push('<section id="r-analyses"><h2>Analyses</h2>');
  const heat = d.heat || [];
  if (heat.length) out.push(`<p class="sub"><b>Heat sources:</b> ${heat.map((h) => `${esc(h.target)} ${fmtWatts(h.power_W)} W${h.use ? ' while on' : ''} <span class="tag${h.assumed ? ' assumed' : ''}">${h.assumed ? 'assumed' : 'set by you'}</span>${h.use ? `, ${esc(h.use)} <span class="tag${h.useAssumed ? ' assumed' : ''}">${h.useAssumed ? 'assumed' : 'set by you'}</span>` : ''}`).join('; ')}</p>`);
  if ((d.analyses || []).length) {
    for (const a of d.analyses) {
      out.push(`<div class="an" data-analysis="${esc(a.id)}"><h3>${esc(a.label)} <span class="tag">${esc(a.validity)}</span></h3>`);
      if (a.verdict) out.push(`<div class="verdict ${esc(a.level || '')}">${esc(a.verdict)}</div>`);
      out.push(`<p class="dim sub">${esc(VALIDITY_SHORT[a.validity] || a.validity)}</p>`);
      if (a.summary.length) out.push(table(['Result', 'Value'], a.summary.map((s) => tr([td(esc(s.label)), td(esc(s.value), 'num')])), ['', 'num']));
      if (a.assumptions.length) out.push(`<div class="sub"><b>Assumptions</b></div><ul>${a.assumptions.map((t) => `<li>${t.assumed ? '<span class="tag assumed">assumed</span> ' : ''}${esc(t.text)}</li>`).join('')}</ul>`);
      if (a.warnings.length) out.push(`<div class="sub"><b>Warnings</b></div><ul>${a.warnings.map((t) => `<li>${esc(plainText(t))}</li>`).join('')}</ul>`);
      out.push('</div>');
    }
  } else if (d.away) out.push('<p class="dim" id="r-not-run">Not run: heat, airflow, strength, shock and the other analyses run in the Alloy Forge app, not here. Open the design there, run them under Analyze and export its report.</p>');
  else out.push('<p class="dim">No analysis has been run on this design as it is now (Analyze, then Run). A result of an earlier version is left out, and nothing is estimated here without a run.</p>');
  out.push('</section>');

  // 5 assumptions (the space report's methods, every assumed input of the analyses)
  if (d.space) {
    const as = spaceAssumptions(d.space).map((text) => ({ text })); for (const a of d.analyses || []) for (const t of a.assumptions || []) if (t.assumed) as.push({ text: `${a.label}: ${t.text}`, assumed: true });
    out.push(`<section id="r-assumptions"><h2>Assumptions</h2><ul>${as.map((t) => `<li>${t.assumed ? '<span class="tag assumed">assumed</span> ' : ''}${esc(t.text)}</li>`).join('')}</ul></section>`);
    for (const w of d.space.warnings || []) if (!(d.warnings || []).includes(w)) (d.warnings = d.warnings || []).push(w);
  }
  // 6 warnings
  const warns = [...(d.warnings || [])];
  for (const c of notRun) warns.push(`Not run yet: ${c.label}. Run it under Analyze${d.away ? ' in the Alloy Forge app' : ''}, then export again.`);
  for (const c of fails) warns.push(`Check failing: ${checkLabel(c.label, c.pass)}${c.detail ? ' (' + detailLabel(c.detail) + ')' : ''}`);
  for (const c of look) warns.push(`Worth a look: ${checkLabel(c.label, c.pass)}${c.detail ? ' (' + detailLabel(c.detail) + ')' : ''}`);
  out.push('<section id="r-warnings"><h2>Warnings</h2>');
  out.push(warns.length ? `<ul>${warns.map((w) => `<li>${esc(plainText(w))}</li>`).join('')}</ul>` : '<p class="dim">None.</p>');
  out.push('</section>');
  out.push(`<footer>Generated by Alloy Forge ${d.away ? 'on this computer' : 'in your browser'}: nothing in this file was sent anywhere and the page loads nothing. Results labelled estimate are simplified models; use them to compare designs, not as a sign-off. Print or save as PDF from the browser.</footer></main></body></html>`);
  return out.join('\n');
}
