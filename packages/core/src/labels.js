// Plain words for the surface. The analysis packages, the kernel and the PCB tools speak in ids (max_component_temp, SURFACE_TEMPERATURE:SHELL,
// IN:REAR, REF); a person should read "Hottest part within limit", "Surface temperature (Shell)", "fits in from the rear", "Reference (not printed)".
// This module is pure (no DOM) so it is unit tested headless (test_labels.mjs). The UI calls it where an id would otherwise be printed;
// anything it does not know is humanised (snake_case to a sentence) rather than shown raw. Where a term has to stay, TERMS gives it a one-line
// explanation for an `i` tip (STYLE.md: explanatory copy lives behind an i tip, never on the surface).
import { fmtDur } from '../analysis/shared/use-profile.js';

/** snake_case / kebab-case / SCREAMING_CASE id to a short sentence: "max_component_temp" -> "Max component temp". */
export function humanize(id) {
  const s = String(id == null ? '' : id).replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

// metric id -> [name, unit hint]. The unit hint only decides the number format when the package gives no unit.
const METRICS = {
  max_component_temp: 'Hottest part', max_outer_surface_temp: 'Outer surface (touch)', max_exposed_part_temp: 'Hottest part sticking out of the case', board_temp: 'Board temperature', internal_air_temp: 'Air inside the case',
  total_heat: 'Heat produced', heat_out_convection: 'Heat lost to the air', heat_out_radiation: 'Heat radiated', heat_out_contact: 'Heat into the mount (contact)',
  heat_out_fixed_temp: 'Heat into the fixed-temperature face', heat_through_vents: 'Heat out through vents', vent_area_installed: 'Designed vent area', vent_area_needed: 'Vent area for the sizing target', vent_area_listed: 'Designed vent area', vent_area_found: 'Openings resolved by the grid (area)',
  time_limit: 'Time limit', vents: 'Openings resolved by the grid (count)', vent_count_design: 'Openings listed in the model (count)', vent_area_design: 'Openings listed in the model (area)', vent_area_grid: 'Grid cells given to the model openings (area)', max_temperature: 'Hottest solid (not conduction-resolved)', vent_flow: 'Air through the vents', target_temp: 'Vent sizing target (hottest part)', max_temp: 'Hottest point', end_max_temp: 'Hottest point at the end', time_to_limit: 'Time to reach the limit',
  limit_reached: 'Limit reached', run_time: 'Run time', energy_balance_error: 'Heat balance residual', equilibrium_error: 'Force balance residual',
  max_von_mises: 'Peak stress', max_von_mises_unsmoothed: 'Peak stress (raw)', min_safety_factor: 'Lowest safety factor', max_displacement: 'Largest movement',
  stiffness: 'Stiffness', strain_energy: 'Strain energy', applied_force: 'Applied force', reaction_force: 'Support force', stress_over_linear_limit: 'Stress over the linear limit',
  peak_on_boundary: 'Peak on the surface', total_mass: 'Total mass', carried_mass_g: 'Mass carried', total_volume: 'Total volume', solid_volume: 'Solid volume', max_density: 'Highest density',
  solver_residual: 'Solver residual', solver_iterations: 'Solver steps', solve_seconds: 'Solve time', dofs: 'Unknowns solved', voxel_size: 'Grid cell size', voxel_budget: 'Grid cell budget',
  active_voxels: 'Grid cells used', board_layer_cells: 'Board layer cells', thread_engagement_mm: 'Screw thread engagement', material_assumed: 'Material (assumed)', material_data: 'Material data', duty_profile: 'Duty cycle', joints: 'Joints',
  modes_found: 'Modes found', q_factor: 'Damping (Q, assumed)', pulses_evaluated: 'Pulses evaluated', dynamic_amplification_recoil: 'Dynamic amplification, recoil', dynamic_amplification_drop: 'Dynamic amplification, drop', shock_recoil_over_a3_static: 'Shock stress over the Structural stress',
  continuous_max_component_temp: 'Hottest part, left running', avg_max_component_temp: 'Hottest part, average', continuous_max_outer_surface_temp: 'Outer surface, left running', avg_max_outer_surface_temp: 'Outer surface, average',
  continuous_max_temp: 'Hottest point, left running', avg_max_temp: 'Hottest point, average', average_heat: 'Average heat', use_period: 'One on and off period', use_settle_time: 'Time to settle', use_cool_time: 'Time to cool (within 2 K)', use_settled: 'Settled',
  plastic_cm3: 'Plastic', shell_cm3: 'Shell', cap_cm3: 'Cap', mass_pla_g: 'Mass in PLA', mass_petg_g: 'Mass in PETG', overhang_share_pct: 'Overhang over 45°', vs_original_plastic_pct: 'Plastic vs the original', min_wall_sampled_mm: 'Thinnest wall (sampled)',
};
// The same metric id can mean a slightly different thing in each analysis: say which, in one clause, on the card that shows it.
const BY_ANALYSIS = {
  'thermal-3d': { max_component_temp: 'Hottest part (board excluded)', max_temp: 'Hottest point (board included)', continuous_max_component_temp: 'Hottest part, left running (board excluded)', avg_max_component_temp: 'Hottest part, average (board excluded)', continuous_max_temp: 'Hottest point, left running (board included)', avg_max_temp: 'Hottest point, average (board included)' },
  'thermal-estimate': { max_component_temp: 'Hottest part (board included)', continuous_max_component_temp: 'Hottest part, left running (board included)', avg_max_component_temp: 'Hottest part, average (board included)' },
  airflow: { max_temperature: 'Hottest solid (not conduction-resolved)' },
};
/** The label of a result row on one analysis's card. */
// With a use profile the temperature rows are the PEAK during use: the card says so
const PEAK_ROWS = /^(?:max_temp|max_component_temp|max_outer_surface_temp|max_exposed_part_temp|internal_air_temp|board_temp|component_temp[_:].+)$/i;
export function rowLabel(analysisId, id, use = false) {
  const o = BY_ANALYSIS[String(analysisId || '').split('.').pop()], base = (o && o[String(id).toLowerCase()]) || metricLabel(id);
  if (!use || !PEAK_ROWS.test(String(id))) return base;
  return / \(/.test(base) ? base.replace(' (', ', peak (') : `${base}, peak`;
}
/** "max_component_temp" -> "Hottest part". Unknown ids are humanised, never printed raw. */
export function metricLabel(id) {
  const raw = String(id || ''), k = raw.toLowerCase();
  if (METRICS[k]) return METRICS[k];
  // one temperature per part: component_temp_USB_DATA -> "Part temperature (USB DATA)" (the part's own spelling is kept)
  const m = raw.match(/^component_temp[_:](.+)$/i); if (m) return `Part temperature (${m[1].replace(/_+/g, ' ').trim()})`;
  return humanize(k);
}

const OPS = { '<=': 'within limit', '<': 'under the limit', '>=': 'at least the limit', '>': 'over the limit', '==': 'equal to the limit', '=': 'equal to the limit' };
/** The rule a check applies: ("max_component_temp", "<=") -> "Hottest part within limit". */
export function ruleLabel(metric, op) { return `${metricLabel(metric)} ${OPS[op] || humanize(op)}`.trim(); }
/** A check's outcome line ("max_component_temp 60.144 °C <= 85 °C · estimate"): metric ids in words, the operator as a symbol. */
export function detailLabel(detail) {
  return partsInWords(detail).replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, (id) => metricLabel(id)).replace(/ \([+-][xyz], ([\d.]+ mm³) of body between its tip and the outside\)/g, ' ($1 of plastic in front of it)').replace(/\s<=\s/g, ' ≤ ').replace(/\s>=\s/g, ' ≥ ');
}
/** A check's own label may carry the symbols ("Hottest part ≤ limit"): say them in words too. */
export function checkLabel(label0, pass) { const label = partsInWords(label0); if (/^No failing features$/i.test(String(label || '').trim())) return pass === false ? 'Some features did not build' : 'All features built'; return String(label || '').replace(/\s*≤\s*limit/i, ' within limit').replace(/\s*≥\s*limit/i, ' at least the limit').replace(/\s*<=\s*limit/i, ' within limit').replace(/\s*>=\s*limit/i, ' at least the limit'); }

/** Part names as words in a line that is read: "MICRO_SD_SOCKET at the front" -> "Micro SD socket at the front", "no interference: BOARD" -> "no interference: board". What stands in quotes is there to be typed, and stays. */
export function partsInWords(text) {
  return String(text == null ? '' : text).split(/("[^"]*")/).map((p, i) => (i % 2 && !/^"[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+"$/.test(p) ? p : p.replace(/(?<![\w.-])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?![\w-])/g, (n) => plainPartName(n)).replace(/(?<![\w-])BOARD\b(?!-)/g, 'board'))).join('');
}
/** An overlay or field name: "surface_temperature:Shell" or "SURFACE_TEMPERATURE:SHELL" -> "Surface temperature (Shell)". */
export function fieldLabel(name) {
  const s = String(name || ''), i = s.indexOf(':');
  if (!/[_:]/.test(s)) return s; // a name a person typed ("Inlet zone") is left as it is; only ids are rewritten
  if (i < 0) return humanize(s);
  const what = humanize(s.slice(0, i)), where = s.slice(i + 1).trim();
  if (!where) return what;
  // the body name keeps its case if it had any lower-case letters; an all-caps one from an upper-cased label is shown as written lower-case
  const w = /[a-z]/.test(where) || !/[A-Z]/.test(where) ? where : where[0] + where.slice(1).toLowerCase();
  return `${what} (${w})`;
}

/** The analysis picker / panel title: "Thermal estimate · Thermal estimate" is one name, not two. */
export const canonAnalysis = (t) => String(t || '').trim().replace(/^thermal estimate\b/i, 'Heat').replace(/^thermal 3d\b/i, 'Heat 3D').replace(/^structural\b/i, 'Strength').replace(/^air ?flow\b/i, 'Airflow');
export function analysisTitle(item, pkg) {
  const a = canonAnalysis(item), b = canonAnalysis(pkg);
  if (!b || a.toLowerCase() === b.toLowerCase() || a.toLowerCase().includes(b.toLowerCase())) return a || b;
  if (b.toLowerCase().includes(a.toLowerCase())) return b;
  return `${a} · ${b}`;
}

/** The result header's right-hand tag. */
export function resultTiming(r) { return r && r.cached ? { text: 'same as last run', tip: 'Unchanged since the last run: the saved result.' } : { text: `${(+(r && r.seconds) || 0).toFixed(1)} s`, tip: 'How long the solve took.' }; }

// Layer-row tags and the PCB legend.
const TAGS = {
  ref: { text: 'not printed', long: 'Not printed', tip: 'Reference (not printed): a ghost for checking fit.' },
  cut: { text: 'cut', long: 'Cut', tip: 'Cut: removes material.' },
  all: { text: 'all bodies', long: 'Applies to every body', tip: 'Applies to every body built before this step.' },
  int: { text: 'overlap only', long: 'Overlap only', tip: 'Keeps only where this overlaps the body.' },
  board: { text: 'board', long: 'Board', tip: 'The circuit board.' },
  component: { text: 'part', long: 'Part on the board', tip: 'A part on the board that gets room inside the case.' },
  keepout: { text: 'clear space', long: 'Clear space', tip: 'Space the case must keep free (a cable swing, a clearance volume). Also called kept clear.' },
  keep: { text: 'left as it is', long: 'Left as it is', tip: 'This volume stays in the shell, as in the original case (keep original).' },
  case: { text: 'original case', long: 'Original case', tip: 'The case the board came in: drawn as a ghost and compared against, never a keep-out.' },
};
/** { text, long, tip } for a layer-row or PCB tag. */
export function tagLabel(kind) { const k = String(kind || '').toLowerCase(); return TAGS[k] || { text: humanize(k).toLowerCase(), long: humanize(k), tip: humanize(k) }; }

/** The "PCB parts, 6 keep-outs" header. */
export function pcbPartsTitle(n) { return { title: 'Board parts (room around each)', count: `${n} part${n === 1 ? '' : 's'}`, tip: 'Each part on the board gets a cut-out in the case, with room around it. These are the keep-out volumes the case is designed around.' }; }

const SIDES = { rear: 'the rear', front: 'the front', top: 'the top', bottom: 'the bottom', left: 'the left', right: 'the right', back: 'the back' };
/** "IN:REAR" / "in:rear" / "rear" -> "fits in from the rear". */
export function insertLabel(v) { const s = String(v || '').replace(/^in:/i, '').trim().toLowerCase(); return s ? `fits in from ${SIDES[s] || s}` : ''; }
/** A PCB part's flags ("board · in:rear · emitter") in words. */
export function flagLabel(flag) {
  const f = String(flag || '').trim(), l = f.toLowerCase();
  if (/^in:/.test(l)) return insertLabel(l);
  return { board: 'board', component: 'part', keepout: 'clear space', keep: 'left as it is', emitter: 'gives off heat', exposed: 'sticks out through the case' }[l] || humanize(l).toLowerCase();
}

const KERNELS = {
  occt: { name: 'Exact curves', blurb: 'Exact curves (slower to start)', tip: 'True curved surfaces and exact STEP files. The engine loads once, on first use.' },
  manifold: { name: 'Fast', blurb: 'Fast, faceted', tip: 'Builds fast from triangles. Switch to exact curves for fillets and true STEP.' },
};
/** One plain sentence for each kernel card. */
export function kernelBlurb(kind) { return (KERNELS[kind === 'occt' || kind === 'brep' || kind === 'b-rep' ? 'occt' : 'manifold']); }

/** Short names for the three example prompts on the first screen (the full sentence is what is sent). */
export function promptLabel(prompt, i = 0) {
  const t = String(prompt || '').toLowerCase();
  const parts = [];
  if (/\b(as small as|thin|smallest|tiny|slim)\b/.test(t)) parts.push('Thin');
  else if (/\b(compact|small|tight)\b/.test(t)) parts.push('Compact');
  if (/\b(rugged|thick|tough|sturdy)\b/.test(t)) parts.push('Rugged');
  if (/\b(honeycomb|cell|pattern)\b/.test(t)) parts.push(/honeycomb/.test(t) ? 'honeycomb' : 'cell pattern');
  if (/\bports? open\b/.test(t)) parts.push('ports open');
  const s = parts.join(', ');
  if (s) return s[0].toUpperCase() + s.slice(1);
  const w = String(prompt || '').replace(/\s+/g, ' ').trim();
  return w.length > 26 ? w.slice(0, 25).replace(/\s+\S*$/, '') + '…' : w || `Example ${i + 1}`;
}

// Terms that have to stay on screen get a one-line explanation for an `i` tip.
export const TERMS = {
  estimate: 'An estimate: a quick model with stated assumptions. Good for comparing designs, not a substitute for a test.',
  validated: 'Validated: checked against a known reference case.',
  experimental: 'Experimental: shown for information; it never decides a pass or fail.',
  energy_balance_error: 'Heat in versus heat out. A tiny number means the solve closed.',
  cached: 'Nothing changed since the last run, so this is the saved result.',
  target_temp: 'The temperature the vent sizing aims the hottest part at (default 60 °C). It is not the pass limit: the verdict compares with the part limits (85 °C by default).',
  ref: TAGS.ref.tip,
};

const DEC = { '°C': 1, '°': 1, K: 1, W: 2, mW: 1, 'W/m²K': 0, 'mm²': 0, mm: 2, 'mm³': 0, cm3: 1, 'cm³': 1, g: 1, N: 1, MPa: 1, Pa: 0, '%': 0, s: 1, 'm/s': 2, 'm³/s': 4 };
/** A number at the precision a person reads: 60.144 °C -> "60.1 °C"; a residual like 4.4e-7 W -> "about 0 W". */
const YESNO = new Set(['converged', 'coarse', 'limit_reached', 'peak_on_boundary', 'use_settled']);
/** A summary row in words: fmtValue, and a capped row ({ capped: true }: the true value is above it) reads "over 100 000 years (capped)". */
export function fmtRow(row, unit = row && row.unit) {
  if (!row || !row.capped || typeof row.value !== 'number' || !Number.isFinite(row.value)) return fmtValue(row && row.metric, row && row.value, unit || '');
  const v = row.value, n = v >= 1e6 ? (([m, e]) => `${+m}e${+e}`)(v.toExponential(2).split('e')) : Math.round(v).toLocaleString('en').replace(/,/g, ' ');
  return `over ${n}${unit ? ' ' + unit : ''} (capped)`;
}
/** Watts as a person reads them: 1.0, 2.5, 12.0, and a small board's 0.04 or 0.35, never "0.0" for a number that was set. */
export const fmtWatts = (w) => { const v = +w; return !Number.isFinite(v) ? '–' : v === 0 ? '0' : Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 || Math.abs(v) >= 9.95 ? v.toFixed(1) : String(+v.toPrecision(2)); };
export function fmtValue(metric, value, unit) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value == null ? '' : String(value);
  const u = unit ? ' ' + unit : '';
  if (/^use_(?:period|settle_time|cool_time)$/i.test(String(metric))) return fmtDur(value); // a time in the words a person uses: 10 min, 1.5 h
  if (YESNO.has(String(metric).toLowerCase()) && (value === 0 || value === 1)) return value ? 'yes' : 'no'; // a flag reads as a word, never as 1 or 0
  if (/(error|residual)/i.test(String(metric)) && Math.abs(value) < 1e-3) return 'about 0' + u;
  const d = unit in DEC ? DEC[unit] : null;
  let s;
  if (d != null) s = value.toFixed(d).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  else s = String(+value.toPrecision(3));
  if (/^-?0$/.test(s) && value !== 0) s = String(+value.toPrecision(2));
  return s + u;
}

// The assembly controls of the Layers panel in plain words: [label, explanation for the i tip]. A person sees the label; the tip says the rest.
export const ASM_WORDS = {
  onlyUntagged: ['No role yet', 'Show only these'],
  space: ['Space around parts (mm)', 'The gap kept between each part and the wall of the case, in millimetres.'],
  wall: ['Wall (mm)', 'Wall thickness in millimetres.'],
  heat: ['Board heat (W)', 'How much heat the board gives off in watts. The heat check and the vents are sized from it.'],
  style: ['Style', 'Plain, tapered, or with a cell pattern in the wall.'],
  turn: ['Turn the board', 'Turns the board 90° about its length, height or width. The case follows the same orientation.'],
  noRole: ['No role', 'No role has been given to this solid yet.'],
  roles: { board: 'Board', component: 'Part', keepout: 'Room left free', keep: 'Left as it is', case: 'Original case' },
  axes: { x: 'length', y: 'height', z: 'width' },
};
/** A role in plain words ("keepout" -> "Room left free"); a role it does not know is humanised. */
export function roleLabel(role, fallback) { const r = String(role || '').toLowerCase(); return ASM_WORDS.roles[r] || fallback || humanize(r); }

// Parameter names are the variables the model's expressions use (pcbL, clr, wall). The panel shows them in plain words with the unit;
// the raw name stays in the title and in the edit tip. Unknown names are split at camelCase and underscores, never shown as typed.
export const PARAM_WORDS = {
  pcbL: ['Board length', 'mm'], pcbW: ['Board width', 'mm'], pcbT: ['Board thickness', 'mm'], boardH: ['Board height with its parts', 'mm'], clr: ['Clearance', 'mm'], wall: ['Wall thickness', 'mm'],
  floor: ['Floor thickness', 'mm'], floorT: ['Floor thickness', 'mm'], lidT: ['Lid thickness', 'mm'], cornerR: ['Corner radius', 'mm'], innerH: ['Height above floor', 'mm'],
  standoffH: ['Standoff height', 'mm'], standoffD: ['Standoff diameter', 'mm'], screwD: ['Screw pilot diameter', 'mm'], holeInset: ['Mount hole inset', 'mm'], holeInsetW: ['Mount hole inset across', 'mm'],
  lipH: ['Lid lip height', 'mm'], lipTol: ['Lip tolerance', 'mm'], lipW: ['Lip width', 'mm'],
  roomL: ['Extra room along the length', 'mm'], roomW: ['Extra room along the width', 'mm'],
  inL: ['Inside length', 'mm'], inW: ['Inside width', 'mm'], outL: ['Outside length', 'mm'], outW: ['Outside width', 'mm'], baseH: ['Base height', 'mm'], lidH: ['Lid height', 'mm'], lidGap: ['Gap the lid is drawn at', 'mm'],
};
/** "pcbL" -> { text: 'Board length, mm', name: 'Board length', unit: 'mm', known: true }; "myWidthX" -> 'My width x'. */
export function paramLabel(name) {
  const raw = String(name == null ? '' : name), w = PARAM_WORDS[raw];
  if (w) return { text: `${w[0]}, ${w[1]}`, name: w[0], unit: w[1], known: true };
  const spaced = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const t = spaced ? spaced[0].toUpperCase() + spaced.slice(1) : raw;
  return { text: t, name: t, unit: '', known: false };
}

// A part name from a CAD file can be very long (USB_C_RECEPTACLE_WITH_A_VERY_LONG_MANUFACTURER_PART_NAME). The surface shows a short label cut at a word,
// and the full name stays in a title; `expandNames` turns a line with short labels back into the full text for that title.
const FULL = new Map();
/** { text, title }: "USB_C_RECEPTACLE_WITH_A_VERY_LONG_NAME" -> "USB C RECEPTACLE WITH…" with the full name as the title. */
export function partLabel(name, max = 22) {
  const full = String(name == null ? '' : name).replace(/\s*\(.*$/, '').trim(), words = full.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  if (full.length <= max) return { text: full, title: full };
  const cut = words.slice(0, max).replace(/\s+\S*$/, '') || words.slice(0, max), text = cut + '…';
  FULL.set(text, full); return { text, title: full };
}
export function expandNames(line) { let s = String(line == null ? '' : line); for (const [short, full] of FULL) if (s.includes(short)) s = s.split(short).join(full); return s; }

/** What a replace would lose, in one line: 'Project "board-in-case": 6 solids in 1 assembly, 3 steps, 2 bodies' (r17: an imported assembly read
 *  "0 steps, 0 bodies, 0 parameters"). A count of zero is left out; nothing at all reads "nothing modelled yet". */
export function projectSummaryLine(P, nBodies = 0) {
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const asms = Object.values((P && P.assets) || {}).filter((a) => a && a.kind === 'assembly'), solids = asms.reduce((t, a) => t + ((a.parts || []).length), 0);
  const parts = [];
  if (asms.length) parts.push(`${pl(solids, 'solid', 'solids')} in ${pl(asms.length, 'assembly', 'assemblies')}`);
  const nf = ((P && P.features) || []).length, np = ((P && P.params) || []).length;
  if (nf) parts.push(pl(nf, 'step', 'steps')); if (nBodies) parts.push(pl(nBodies, 'body', 'bodies')); if (np) parts.push(pl(np, 'parameter', 'parameters'));
  return `Project "${(P && P.name) || 'Untitled'}": ${parts.length ? parts.join(', ') : 'nothing modelled yet'}`;
}

/** A row that only advises (a sample, an estimate of a package): it is shown, and never counted as a failing check. The exact rows decide. */
export const advises = (c) => !!c && c.severity === 'advisory';
const WAITS = /not run yet/i;
/** The rows of a scorecard by what they say: { fails, notRun, look }. look: advice worth a look. One reading for the Check pane, the report and the loops. */
export function cardRows(checks) {
  const not = (checks || []).filter((c) => !c.pass), notRun = not.filter((c) => WAITS.test(c.detail || '')), rest = not.filter((c) => !notRun.includes(c));
  return { fails: rest.filter((c) => !advises(c)), notRun, look: rest.filter(advises) };
}
/** One line for a scorecard: "all checks pass", "2 failing, 1 not run yet", "all checks pass, 1 to look at". */
export function cardVerdict(checks) {
  const { fails, notRun, look } = cardRows(checks), nr = notRun.length;
  return `${fails.length ? `${fails.length} failing${nr ? `, ${nr} not run yet` : ''}` : nr ? `incomplete: ${nr} not run yet` : 'all checks pass'}${look.length ? `, ${look.length} to look at` : ''}`;
}

const ACRONYMS = new Set(['USB', 'HDMI', 'GPIO', 'SOC', 'CPU', 'LED', 'PCB', 'SD', 'CSI', 'DSI', 'I2C', 'SPI', 'UART', 'RF', 'LCD', 'OLED', 'RJ45', 'HAT', 'IR', 'JST', 'MCU', 'RAM', 'DC', 'AC', 'TX', 'RX']);
/** The short names in a lower-case label as they are written: "mini hdmi" -> "mini HDMI", "usb b th" -> "USB B" (TH and SMD only say how it is soldered). */
export const inCapitals = (label) => String(label).replace(/\bsw tact\b/, 'tact switch').replace(/\s+(?:th|tht|smd|smt)\b/g, '').replace(/\s+\d+ \d+ ?mm\b/, '').split(' ').map((w, i, l) => (ACRONYMS.has(w.toUpperCase()) || /^[b-z]$/.test(w) && i && ACRONYMS.has(l[i - 1].toUpperCase()) ? w.toUpperCase() : w)).join(' ');
/** A part's name from a file in words: "USB_DATA" -> "USB data", "GPIO_HEADER (footprint)" -> "GPIO header". */
export function plainPartName(raw) {
  const words = String(raw || '').replace(/\(.*?\)/g, ' ').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return words.flatMap((w) => { const m = /^([A-Z]{4,})(\d+)$/.exec(w); return m && !ACRONYMS.has(m[1]) ? [m[1], m[2]] : [w]; }).map((w, i) => { // MAGNET1 is "magnet 1"
    if (/\d/.test(w) || w.length < 2 || (w !== w.toUpperCase() && w !== w.toLowerCase())) return w; // RP3A0, SoC, the C of USB C: as written
    if (ACRONYMS.has(w.toUpperCase())) return w.toUpperCase();
    return i === 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase();
  }).join(' ') || 'part';
}
