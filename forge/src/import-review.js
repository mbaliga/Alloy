// The import review: after an assembly or a STEP model comes in (or on "Review this model" / "Sort parts"), one look at what the file holds and
// what the person can start with. Pure (Node-testable, no DOM, no network): the caller (main.js) makes the one model call, or none.
//
//   reviewSummary(P)            a compact, numbers-only summary built here: families, roles and how sure they are, the board candidates, the
//                               envelope of what is kept and of the old case, the old case's wall and its clearance per side, what reaches out,
//                               volumes, the print volume. Never mesh or STEP bytes; bounded in size (SUMMARY_MAX characters).
//   reviewRequest(summary)      the system prompt and the user text for ONE model call (max tokens bounded by REVIEW_MAX_TOKENS)
//   parseReview(text, P)        the model's JSON as typed ops and structured suggestions only: role proposals (set_part_role), a comparison tied
//                               to the numbers it was given, and 3 to 6 quick-links, each validated with applyOps on a clone (failures dropped)
//   rulesReview(P)              the same card from local rules when there is no model (the base heuristics: role summary, envelope numbers,
//                               rule-based quick-links)
//   validateLinks(P, links)     applyOps on a clone of P for each link: { links, dropped }
//   sortProposals(P)            the rules re-run on a copy: one row per family with the role it has and the role the rules give it
// Every op goes through applyOps, so locks, validation and undo are the same as for any other edit; nothing here changes P.
import { fieldValue } from '../../packages/core/src/expr.js';
import { applyOps } from '../../packages/core/src/model.js';
import { familiesOf, findFamily, summaryOf, roleOf, kindOfPart, isGeneric, wrapInfo, ROLES, ROLE_LABEL } from '../../packages/core/src/device.js';
import { effAsset, live } from '../../packages/core/src/part-ops.js';
import { orientOf, orientBox } from '../../packages/core/src/assembly.js';
import { guessTags, boardInfo } from '../../packages/core/src/assembly-design.js';
import { presetKeepBox } from './keep-region-ui.js';
import { extractJSON } from '../../packages/core/src/ai.js';
import { lengthWidthHeight as lwh } from '../../packages/core/src/sides.js';
import { bedSize, DEFAULT_DENSITY } from '../../packages/core/src/tokens.js';

export const SUMMARY_MAX = 7000;          // characters of JSON the summary may take
export const REVIEW_MAX_TOKENS = 1200;    // the one call's answer
export const MAX_LINKS = 6;
export const MIN_LINKS = 3;
const MAX_FAMILIES = 24;
const r1 = (v) => Math.round(v * 10) / 10;
const dims = (b) => [0, 1, 2].map((k) => b.max[k] - b.min[k]);
const union = (bs) => (bs.length ? { min: [0, 1, 2].map((k) => Math.min(...bs.map((b) => b.min[k]))), max: [0, 1, 2].map((k) => Math.max(...bs.map((b) => b.max[k]))) } : null);
const vol3 = (d) => d[0] * d[1] * d[2];
const FACES = ['-x', '+x', '-y', '+y', '-z', '+z'];

/** The id of the (last) imported assembly, or null. */
export const assemblyId = (P) => { const ids = Object.keys((P && P.assets) || {}).filter((k) => P.assets[k] && P.assets[k].kind === 'assembly'); return ids.length ? ids[ids.length - 1] : null; };
/** The model imports of the project (feature + asset), the ones a STEP model came in through. */
export const modelImports = (P) => ((P && P.features) || []).filter((f) => f.type === 'import' && P.assets && P.assets[f.asset]).map((f) => ({ f, a: P.assets[f.asset] }));

/** How sure the role of a family is: 'set' (a person or the assistant chose it), 'high' (a name that says what it is), 'medium', 'low'. */
export function confidenceOf(f, a) {
  if (!f.auto) return 'set';
  if (f.role === 'board' || f.kind === 'board') return 'high';
  if (f.caseish) return f.key.startsWith('n:') ? 'high' : 'medium';
  const p = a.parts[f.idx[0]];
  if (!isGeneric(p.name) && kindOfPart(p) !== 'part' && kindOfPart(p) !== 'small') return 'high';
  if (f.key === 'g:small') return 'medium';
  return f.key.startsWith('n:') ? 'medium' : 'low';
}

/**
 * The numbers-only summary of the project for the review. With an assembly: families, roles, envelopes, the old case, openings, volumes; with only a
 * model import: its bodies' sizes. `opts.bodies` (optional) are the measured built bodies [{ name, size_mm }]. Bounded: at most SUMMARY_MAX characters.
 */
export function reviewSummary(P, opts = {}) {
  const pv = (P.settings && P.settings.printVolume) || bedSize();
  const id = assemblyId(P);
  const enc = (P.features || []).find((f) => f.type === 'enclosure' && !f.suppressed);
  const out = { kind: id ? 'assembly' : 'model', print_volume_mm: pv.slice(0, 3), units: 'mm, mm3, g' };
  if (enc) out.enclosure = { style: enc.style || 'monolith', level: (enc.spec && enc.spec.compact && enc.spec.compact.level) || 0, wall_mm: fieldValue(P, enc.wall) || null, clearance_mm: fieldValue(P, enc.clearance) || null };
  if (Array.isArray(opts.bodies) && opts.bodies.length) out.bodies = opts.bodies.slice(0, 8).map((b) => ({ name: String(b.name).slice(0, 40), size_mm: (b.size_mm || []).map(r1) }));
  if (!id) {
    out.models = modelImports(P).slice(0, 6).map(({ f, a }) => { const s = Number(f.scale) || 1, d = a.bbox ? dims(a.bbox).map((v) => r1(v * s)) : null; return { name: String(a.name || f.name).slice(0, 40), size_mm: d, solids: a.solids || 1, triangles: a.tris || 0, volume_cm3: d ? r1(vol3(d) / 1000) : null }; });
    return bound(out);
  }
  const a = P.assets[id], e = effAsset(a), M = orientOf(a);
  const lv = e.parts.map((p, i) => ({ p, i, b: orientBox(p.bbox, M) })).filter(({ p }) => live(p));
  const fams = familiesOf(a);
  const info = wrapInfo(a);
  out.solids = lv.length;
  out.summary = summaryOf(a);
  out.families = fams.slice(0, MAX_FAMILIES).map((f) => ({ key: f.key, label: f.label, count: f.count, size_mm: f.size_mm, role: f.role, confidence: confidenceOf(f, a) }));
  if (fams.length > MAX_FAMILIES) out.more_families = fams.length - MAX_FAMILIES;
  // the board, and the plates that could have been it
  const bi = boardInfo(lv.map(({ p, b }) => ({ ...p, bbox: b })));
  const plates = lv.filter(({ b }) => { const s = dims(b).sort((x, y) => x - y); return s[0] / Math.max(s[2], 1e-6) < 0.1 && s[2] >= 5; }).sort((x, y) => { const ax = dims(x.b).sort((u, v) => v - u), ay = dims(y.b).sort((u, v) => v - u); return ay[0] * ay[1] - ax[0] * ax[1]; }).slice(0, 3);
  out.board = { chosen: info.board, device: info.device, why: bi.why, candidates: plates.map(({ p, b }) => ({ name: String(p.name).slice(0, 40), size_mm: dims(b).map(r1) })) };
  // envelopes: what is kept, the old case, and the room between them per side
  const kept = lv.filter(({ p }) => ['board', 'inside', 'sticks'].includes(roleOf(p))), cases = lv.filter(({ p }) => p.tag === 'case');
  const kb = union(kept.map((q) => q.b)), cb = union(cases.map((q) => q.b));
  if (kb) out.kept = { parts: kept.length, envelope_mm: dims(kb).map(r1), volume_cm3: r1(kept.reduce((s, { p, b }) => s + (p.vol || vol3(dims(b))), 0) / 1000) };
  if (cb) {
    const d = dims(cb), plastic = cases.reduce((s, { p }) => s + (p.vol || 0), 0), area = 2 * (d[0] * d[1] + d[1] * d[2] + d[0] * d[2]);
    const wall = area > 0 && plastic > 0 ? plastic / area : null; // plastic spread over the envelope's skin: an estimate of the wall
    out.old_case = { parts: cases.length, envelope_mm: d.map(r1), volume_cm3: r1(vol3(d) / 1000), plastic_cm3: r1(plastic / 1000), mass_g: r1((plastic / 1000) * ((P.settings && P.settings.density) || DEFAULT_DENSITY)), wall_mm_estimate: wall != null ? r1(wall) : null };
    if (kb) out.old_case.clearance_mm = Object.fromEntries(FACES.map((f) => { const k = 'xyz'.indexOf(f[1]), g = f[0] === '-' ? kb.min[k] - cb.min[k] : cb.max[k] - kb.max[k]; return [f, r1(g - (wall || 0))]; }));
  }
  // what reaches out: families that stick out, and other kept parts at a face of the kept envelope
  if (kb) {
    const sticks = fams.filter((f) => f.role === 'sticks').map((f) => ({ family: f.key, label: f.label, count: f.count }));
    const atFace = [];
    for (const { p, b } of kept) {
      if (roleOf(p) !== 'inside' || Math.max(...dims(b)) < 3) continue;
      for (const f of FACES) { const k = 'xyz'.indexOf(f[1]), g = f[0] === '-' ? b.min[k] - kb.min[k] : kb.max[k] - b.max[k]; if (g <= 0.5) { atFace.push({ part: String(p.name).slice(0, 32), face: f }); break; } }
      if (atFace.length >= 8) break;
    }
    out.openings = { sticks_out: sticks.slice(0, 8), inside_at_envelope_face: atFace };
  }
  return bound(out);
}
/** Keep the summary under SUMMARY_MAX characters: fewer families, then fewer details. */
function bound(o) {
  let s = JSON.stringify(o);
  while (s.length > SUMMARY_MAX && o.families && o.families.length > 4) { o.families = o.families.slice(0, Math.floor(o.families.length * 0.7)); s = JSON.stringify(o); }
  if (s.length > SUMMARY_MAX && o.openings) { delete o.openings.inside_at_envelope_face; s = JSON.stringify(o); }
  if (s.length > SUMMARY_MAX) { delete o.summary; delete o.board; }
  return o;
}

const REVIEW_SYSTEM = /* copy-audit:keep model prompt */ `You review an imported device for Alloy Forge, a CAD editor that wraps a device in a printed enclosure.
You get a numbers-only SUMMARY (JSON, millimetres) and maybe small pictures. Use only those numbers; never invent sizes.
Reply with ONE JSON object and nothing else:
{"comparison":"one or two plain sentences comparing the parts with the old case (or with the current enclosure), with numbers from the summary",
 "claims":[{"text":"one short claim: where space is wasted, how much smaller a fitted body could be, a risk (pins need openings, a battery needs access, a clamp worth keeping)","numbers":["summary keys it uses, e.g. kept.envelope_mm, old_case.clearance_mm.+x"]}],
 "roles":[{"family":"<families[].key>","role":"inside|sticks|case|out","why":"few words"}],
 "quick_links":[{"label":"at most 4 words","ops":[ ...typed ops... ],"run":"thermal|airflow|null"}]}
roles: only for families whose confidence is low or medium (or plainly wrong), never the board. inside = wrapped, sticks = wrapped with an opening in the wall, case = the old case, out = ignored.
quick_links: 3 to 6 things to start with, each the exact ops it runs. Ops you may use:
 {"op":"design_enclosure","fit":"tight|normal","style":"monolith|organic|bullet|cell","clearance":1.5}   (fit tight = slimmer; style organic = smooth body following the parts)
 {"op":"set_part_role","family":"<key>","role":"sticks"}   (then design_enclosure again when an enclosure exists)
 {"op":"set_part_clearance","part":"<part name>","mm":1}   (after design_enclosure: extra room around one part)
 {"op":"keep_from","part":"<old case part name>","box":[x0,x1,y0,y1,z0,z1],"body":"Shell","name":"Clamp"}   (after design_enclosure; only with numbers you were given)
 an analysis: "ops":[] or the design ops, with "run":"thermal".
Every claim must name the summary numbers it rests on. An enclosure must contain every kept part; smaller is relative to the old case or the current enclosure.`;

/** The system prompt and the user text for the one review call. */
export function reviewRequest(summary, { sort = false } = {}) {
  const text = (sort ? 'TASK: propose roles only (quick_links and claims may be empty).\n' : '') + 'SUMMARY (JSON):\n' + JSON.stringify(summary);
  return { system: REVIEW_SYSTEM, text, maxTokens: REVIEW_MAX_TOKENS };
}

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
/** One quick-link checked with applyOps on a clone of P: the clean link, or null (bad label, no ops and no run, ops that fail). */
function checkLink(P, l, seen, actor) {
  const label = String((l && l.label) || '').replace(/\s+/g, ' ').trim(), run = l && ['thermal', 'airflow', 'structural'].includes(l.run) ? l.run : null;
  const ops = Array.isArray(l && l.ops) ? l.ops.filter((o) => o && typeof o === 'object' && typeof o.op === 'string') : [];
  if (!label || words(label) > 4 || label.length > 32 || seen.has(label.toLowerCase()) || (!ops.length && !run)) return null;
  try { if (ops.length) applyOps(P, ops, { actor }); } catch (_) { return null; }
  if (run && !ops.length && !hasBody(P)) return null; // an analysis needs a body to run on
  seen.add(label.toLowerCase());
  return { label, ops, run, act: (l && l.act) || slug(label), tip: l && l.tip ? String(l.tip).slice(0, 60) : '' };
}
/** Validate quick-links with applyOps on a clone of P (actor as given). Drops links with a bad label, no ops and no run, or ops that fail; at most MAX_LINKS. */
export function validateLinks(P, links, { actor = 'ai' } = {}) {
  const ok = [], seen = new Set(), list = Array.isArray(links) ? links : [];
  for (const l of list) { const c = checkLink(P, l, seen, actor); if (c) ok.push(c); }
  return { links: ok.slice(0, MAX_LINKS), dropped: list.length - Math.min(ok.length, MAX_LINKS) };
}
/** The same, yielding between links (`pause` resolves after a tick) so a page stays responsive while a big assembly is designed for each check. */
export async function validateLinksAsync(P, links, { actor = 'ai', pause = () => new Promise((r) => setTimeout(r, 0)), signal = null } = {}) {
  const ok = [], seen = new Set(), list = Array.isArray(links) ? links : [];
  for (const l of list) { if (signal && signal.aborted) break; await pause(); const c = checkLink(P, l, seen, actor); if (c) ok.push(c); }
  return { links: ok.slice(0, MAX_LINKS), dropped: list.length - Math.min(ok.length, MAX_LINKS) };
}
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const hasBody = (P) => (P.features || []).some((f) => f.type === 'enclosure' || (f.op === 'add' && f.type !== 'import'));

/** Role proposals as typed ops, checked: a real family, a real role, not the board, a change, and the op applies. */
export function validateRoles(P, roles, { actor = 'ai' } = {}) {
  const id = assemblyId(P); if (!id) return { roles: [], dropped: Array.isArray(roles) ? roles.length : 0 };
  const a = P.assets[id], out = [], seen = new Set(); let dropped = 0;
  for (const r of Array.isArray(roles) ? roles : []) {
    let f; try { f = findFamily(a, r && r.family); } catch (_) { dropped++; continue; }
    const role = String((r && r.role) || '').toLowerCase().replace(/[ -]/g, '_'), m = { sticks_out: 'sticks', old_case: 'case', leave_out: 'out' }[role] || role;
    if (!ROLES.includes(m) || f.role === 'board' || f.role === m || seen.has(f.key)) { dropped++; continue; }
    const op = { op: 'set_part_role', asset: id, family: f.key, role: m };
    try { applyOps(P, [op], { actor }); } catch (_) { dropped++; continue; }
    seen.add(f.key); out.push({ family: f.key, label: f.label, count: f.count, from: f.role, to: m, why: String((r && r.why) || '').slice(0, 60), op });
  }
  return { roles: out, dropped };
}

/** The model's answer as a card: { comparison, claims, roles, links, dropped, by: 'model' }. Throws when the answer is not the JSON asked for. */
export function parseReview(text, P, summary, { validate = true } = {}) {
  const j = extractJSON(String(text || ''));
  const known = flatKeys(summary || reviewSummary(P));
  const claims = (Array.isArray(j.claims) ? j.claims : []).filter((c) => c && typeof c.text === 'string' && Array.isArray(c.numbers) && c.numbers.length && c.numbers.every((k) => known.has(String(k).replace(/\[\d+\]$/, '')))).slice(0, 4).map((c) => ({ text: c.text.slice(0, 160), numbers: c.numbers.map(String).slice(0, 4) }));
  const roles = validateRoles(P, j.roles);
  const raw = (Array.isArray(j.quick_links) ? j.quick_links : []).filter((l) => l && typeof l === 'object').map((l) => ({ ...l, ops: Array.isArray(l.ops) ? l.ops.map((o) => withAsset(P, o)) : [] }));
  const links = validate ? validateLinks(P, raw) : { links: raw, dropped: 0 };
  const comparison = String(j.comparison || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 280);
  return { by: 'model', comparison, claims, roles: roles.roles, links: links.links, dropped: links.dropped, rolesDropped: roles.dropped };
}
/** Every key path of the summary ("kept.envelope_mm", "old_case.clearance_mm.+x"), for tying claims to the numbers they rest on. */
function flatKeys(o, pre = '', out = new Set()) {
  if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) { const p = pre ? pre + '.' + k : k; out.add(p); flatKeys(v, p, out); }
  else if (Array.isArray(o) && o.length && typeof o[0] === 'object') o.forEach((v, i) => flatKeys(v, pre + '.' + i, out));
  return out;
}
const withAsset = (P, o) => (o && /^(design_enclosure|set_part_role)$/.test(o.op) && !o.asset && assemblyId(P) ? { ...o, asset: assemblyId(P) } : o);

// ── local rules
const sz = (v) => lwh(v).map((x) => r1(x).toFixed(1)).join(' x ');
/**
 * What a fitted body at the compact level would measure: the kept envelope plus 0.2 mm clearance and 1.2 mm walls on every side. An estimate the
 * card labels as one; the exact check after a design is the judge.
 */
export const fittedEstimate = (env) => env.map((v) => r1(v + 2 * (0.2 + 1.2)));

/** The rules' role for each family (the base heuristics re-run on a copy), against the role it has now: [{ family, label, count, from, to, why, op }]. */
export function sortProposals(P) {
  const id = assemblyId(P); if (!id) return [];
  const a = JSON.parse(JSON.stringify(P.assets[id])), g = guessTags(a), fams = familiesOf(P.assets[id]);
  return fams.filter((f) => f.role !== 'board').map((f) => {
    const votes = {}; for (const i of f.idx) { const r = g.tags[i] === 'case' ? 'case' : g.tags[i] === 'board' ? 'inside' : g.roles[i] || 'inside'; votes[r] = (votes[r] || 0) + 1; }
    const to = Object.entries(votes).sort((x, y) => y[1] - x[1])[0][0], p = P.assets[id].parts[f.idx[0]];
    const why = to === 'case' ? 'looks like the old case' : to === 'sticks' ? 'named like a pin, switch or connector' : isGeneric(p.name) ? 'no telling name' : 'by its name';
    return { family: f.key, label: f.label, count: f.count, from: f.role, to, why, auto: f.auto, confidence: confidenceOf(f, P.assets[id]), op: { op: 'set_part_role', asset: id, family: f.key, role: to } };
  });
}

/** The quick-links the rules offer for this project (not yet validated). */
export function ruleLinks(P) {
  const id = assemblyId(P); if (!id) return [];
  const a = P.assets[id], fams = familiesOf(a), enc = (P.features || []).some((f) => f.type === 'enclosure');
  const design = (o = {}) => ({ op: 'design_enclosure', asset: id, ...o });
  const pre = enc ? [] : [design()];
  const L = [
    { label: 'Slimmer body', act: 'slimmer', tip: 'Compact level: thin walls, tight fit', ops: [design({ fit: 'tight' })] },
    { label: 'Organic shell', act: 'organic', tip: 'A smooth body that follows the parts', ops: [design({ style: 'organic', fit: 'tight' })] },
  ];
  const pin = fams.find((f) => f.kind === 'pin' && f.role !== 'sticks' && f.role !== 'board' && f.role !== 'out');
  if (pin) L.push({ label: /pogo/i.test(pin.label) ? 'Open pogo pins' : 'Open the pins', act: 'open-pins', tip: 'Pins stick out through the wall', ops: [{ op: 'set_part_role', asset: id, family: pin.key, role: 'sticks' }, ...(enc ? [design()] : [])] });
  const e = effAsset(a), clampI = e.parts.findIndex((p) => live(p) && p.tag === 'case' && /\b(clamp|rail|mount|bracket|clip|hook)\b/i.test(String(p.name).replace(/[_\-.]+/g, ' ')));
  if (clampI >= 0) {
    let box = null; try { box = presetKeepBox(a, clampI, 'end', null, null); } catch (_) { box = null; }
    if (box) L.push({ label: 'Keep the clamp', act: 'keep-clamp', tip: 'Keep the old clamp end', ops: [...pre, { op: 'keep_from', part: a.parts[clampI].name, box, name: 'Clamp' }] });
  }
  const bat = fams.find((f) => f.kind === 'battery' && ['inside', 'sticks'].includes(f.role));
  if (bat) L.push({ label: 'Roomier for battery', act: 'roomy-battery', tip: '1 mm more room around it', ops: [...pre, { op: 'set_part_clearance', part: a.parts[bat.idx[0]].name, mm: 1 }] });
  L.push({ label: 'Heat check', act: 'heat', tip: 'Design, then run Heat', ops: pre, run: 'thermal' });
  return L;
}

/**
 * The card from local rules: the role summary, the envelope against the old case (and what a fitted body would measure), uncertain families with the
 * rules' role, and rule-based quick-links validated like the model's. { by: 'rules', comparison, claims, roles, links, dropped }.
 */
export function rulesReview(P, { validate = true } = {}) {
  const id = assemblyId(P);
  if (!id) {
    const m = modelImports(P)[0];
    const d = m && m.a.bbox ? dims(m.a.bbox).map((v) => v * (Number(m.f.scale) || 1)) : null;
    return { by: 'rules', comparison: d ? `${m.a.name}: ${sz(d)} mm${m.a.solids > 1 ? `, ${m.a.solids} solids` : ''}.` : '', claims: [], roles: [], links: [], dropped: 0 };
  }
  const s = reviewSummary(P), claims = [];
  let comparison = '';
  if (s.kept && s.old_case) {
    const fit = fittedEstimate(s.kept.envelope_mm), vo = vol3(s.old_case.envelope_mm), vf = vol3(fit), pct = Math.round((1 - vf / vo) * 100);
    comparison = `The kept parts take ${sz(s.kept.envelope_mm)} mm; the old case is ${sz(s.old_case.envelope_mm)} mm.`;
    if (pct > 0) { comparison += ` A tight fitted body could be about ${pct} % smaller (estimate).`; claims.push({ text: `Fitted at 1.2 mm walls: about ${sz(fit)} mm, ${pct} % below the old case.`, numbers: ['kept.envelope_mm', 'old_case.envelope_mm'] }); }
    const cl = s.old_case.clearance_mm || {}, worst = Object.entries(cl).sort((x, y) => y[1] - x[1])[0];
    if (worst && worst[1] > 2) claims.push({ text: `Most wasted room: ${worst[1].toFixed(1)} mm on ${worst[0]} inside the old case.`, numbers: ['old_case.clearance_mm.' + worst[0]] });
  } else if (s.kept) comparison = `The kept parts take ${sz(s.kept.envelope_mm)} mm; no old case found.`;
  const sticks = (s.openings && s.openings.sticks_out) || [];
  if (sticks.length) claims.push({ text: `Openings in the wall for: ${sticks.map((x) => (x.count > 1 ? `${x.count} ${x.label}s` : x.label)).join(', ')}.`, numbers: ['openings.sticks_out'] });
  const roles = sortProposals(P).filter((r) => r.from !== r.to && r.auto); // a role nobody chose that the rules read differently
  const v = validate ? validateLinks(P, ruleLinks(P), { actor: 'user' }) : { links: ruleLinks(P), dropped: 0 };
  return { by: 'rules', comparison, claims, roles, uncertain: (s.families || []).filter((f) => f.confidence === 'low').length, links: v.links, dropped: v.dropped };
}

export { ROLE_LABEL };

// ── a STEP model asked to be enclosed: read it again as an assembly
/** The first model import whose asset still has its STEP bytes ({ f, a }), or null. */
export const stepModelImport = (P) => modelImports(P).find(({ a }) => a.stepB64 && a.kind !== 'assembly') || null;
/** Words that ask for an enclosure (or a body around the device). */
export const asksEnclosure = (t) => /\b(enclos\w*|case|casing|housing|shell|wrap\w*|around (it|the (model|device|board)))\b/i.test(String(t || ''));
/**
 * Replace the model import (feature + asset) with the assembly read from the same STEP bytes, under `newId`. Pure: returns
 * { project, note } where note says, in one sentence, what was done (and that a move, turn or scale of the import is not carried over).
 */
export function modelToAssembly(P, f, asm, newId) {
  const np = JSON.parse(JSON.stringify(P));
  const i = np.features.findIndex((x) => x.id === f.id); if (i < 0) throw new Error('the model import is gone');
  const g = np.features[i];
  if (g.locked) throw new Error(`"${g.name}" is locked: unlock it to read it as an assembly`);
  np.features.splice(i, 1);
  if (!np.features.some((x) => x.asset === f.asset)) delete np.assets[f.asset];
  np.assets[newId] = asm;
  if (np.bodies && g.body && np.bodies[g.body] && !np.features.some((x) => x.body === g.body)) delete np.bodies[g.body];
  const n = asm.parts.length, s = fieldValue(np, g.scale);
  const placed = (Number.isFinite(s) && Math.abs(s - 1) > 1e-9) || (Array.isArray(g.pos) && g.pos.some((v) => fieldValue(np, v) !== 0)) || (Array.isArray(g.rot) && g.rot.some((v) => fieldValue(np, v) !== 0));
  const note = `Read ${asm.name} as an assembly of ${n} solid${n === 1 ? '' : 's'} to design around it${placed ? ', at the file’s own size and place' : ''}.`;
  return { project: np, note };
}
