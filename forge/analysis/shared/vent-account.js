// ONE account of vent area, shared by Heat (estimate) and Airflow (bundled into both by tools/bundle-ext.mjs, so neither can drift).
// "Vents" are the designed vent features (the list src/vents.js measures from the document and stores with the heat estimate).
// "Other openings" are everything else a grid finds in the wall (ports, holes, seams): only Airflow can see them, and they are never counted as vents.
// ventAccount(list, found?) -> { designed_mm2, designed_count, found_count, found_mm2, other_mm2, clause }
//   list: [{ area_mm2 }] the designed vents; found: { count, area_mm2 } the wall openings a grid found (optional).
function ventAccount(list, found) {
  const vs = (Array.isArray(list) ? list : []).filter((v) => v && v.area_mm2 > 0), designed = vs.reduce((t, v) => t + v.area_mm2, 0);
  const f = found && Number.isFinite(found.count) && Number.isFinite(found.area_mm2) ? found : null, A = (x) => `${Math.round(x)} mm²`;
  const clause = designed > 0
    ? `Vent area: ${A(designed)} of designed vents${f ? `; the wall has ${f.count} opening${f.count === 1 ? '' : 's'}, ${A(f.area_mm2)} in all, which also counts ports, holes and seams` : ''}.`
    : `Vent area: 0 mm², the design has no vent features; ports, holes and seams are openings, not vents${f ? ` (this grid found ${f.count} of them, ${A(f.area_mm2)})` : ' (Airflow lists them)'}.`;
  return { designed_mm2: designed, designed_count: vs.length, found_count: f ? f.count : null, found_mm2: f ? f.area_mm2 : null, other_mm2: f ? Math.max(0, f.area_mm2 - designed) : null, clause };
}
