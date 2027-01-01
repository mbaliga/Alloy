// Per-part temperatures in the Analyze pane (track C3): the Thermal 3D result carries part_mean.<slug> / part_peak.<slug> rows (°C) from the
// temperature field inside each PCB part's keep-out; the mean row carries `part` { name, kind, power_W, assumed, limit_C? }. This turns them
// into a small table. Pure `partTempRows` is Node-testable; `partTempTable` builds the DOM with the pane's own `h`.

/** [{ name, kind, mean, peak, limit, power_W, assumed, over }] hottest first; [] when the result has no part rows. */
export function partTempRows(result) {
  const rows = (result && result.summary) || [], peaks = new Map(rows.filter((r) => /^part_peak\./.test(r.metric)).map((r) => [r.metric.slice(10), r.value]));
  const out = [];
  for (const r of rows) {
    const m = /^part_mean\.(.+)$/.exec(r.metric); if (!m || !r.part) continue;
    const peak = peaks.has(m[1]) ? peaks.get(m[1]) : r.value, limit = Number.isFinite(r.part.limit_C) ? r.part.limit_C : null;
    out.push({ name: r.part.name, kind: r.part.kind, mean: r.value, peak, limit, power_W: r.part.power_W || 0, assumed: !!r.part.assumed, over: limit !== null && peak > limit });
  }
  return out.sort((a, b) => b.peak - a.peak);
}

export function partTempTable(result, h) {
  const rows = partTempRows(result); if (!rows.length) return null;
  const use = !!(result && result.use); // with a use profile the two columns are over time: the average and the peak during use
  const cell = (t, o = {}) => h('td', { style: 'padding:3px 6px;' + (o.right ? 'text-align:right;white-space:nowrap;' : 'overflow-wrap:anywhere;') + (o.style || '') }, t);
  const th = (t, right) => h('th', { style: 'padding:3px 6px;font-weight:500;color:var(--quiet);text-transform:uppercase;letter-spacing:.06em;font-size:var(--t-1);text-align:' + (right ? 'right' : 'left') }, t);
  return h('div', { class: 'part-temps', 'data-part-temps': '' },
    h('div', { class: 'sub' }, 'Part temperatures'),
    h('table', { style: 'width:100%;border-collapse:collapse;font-family:var(--mono);font-size:var(--t-2)' },
      h('thead', {}, h('tr', {}, th('Part'), th(use ? 'Avg °C' : 'Mean °C', true), th('Peak °C', true), th('Limit °C', true))),
      h('tbody', {}, rows.map((r) => h('tr', { 'data-part': r.name, 'data-over': r.over ? '1' : '0' },
        cell(`${r.name}${r.power_W ? ` · ${+r.power_W.toPrecision(3)} W${use ? ' on' : ''}${r.assumed ? ' assumed' : ''}` : ''}`),
        cell(r.mean.toFixed(1), { right: true }), cell(r.peak.toFixed(1), { right: true }),
        cell(r.limit === null ? '—' : `${r.limit}${r.over ? ' ✕ over' : ''}`, { right: true }))))),
    h('div', { class: 'tag', style: 'margin:4px 0 8px' }, use ? 'Estimate. Over time: the average, and the peak during use. A part is one lumped block (k 5 W/(m K)), so its peak is not a junction temperature. A limit shows only when the part has one.' : 'Estimate. Temperature inside each part\'s keep-out box; a part is one lumped block (k 5 W/(m K)), so its peak is not a junction temperature. A limit shows only when the part has one.'));
}
