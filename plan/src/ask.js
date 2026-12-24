// The prompt. With no AI model set it is read by rules (a small vocabulary, below); with the user's own key it goes to the model they
// chose. Either way the answer is a list of typed ops for applyOps, never a change to the map itself.
import { CLASSES } from './osm.js';
import { USES } from './zoning.js';
import { PLACES } from './doc.js';

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Streets whose name appears in the words, longest name first. */
export function findStreets(view, words) {
  const w = ` ${norm(words)} `, names = [...new Set(view.source.map((r) => r.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  const hit = names.find((nm) => w.includes(` ${norm(nm)} `)); return hit ? { name: hit, ids: view.source.filter((r) => r.name === hit).map((r) => r.id) } : null;
}
/** Words to ops. sel = what is selected: { kind: 'street'|'junction'|'plot'|'building', ids, at }. Returns { ops, say, run } or null when not understood. */
export function readByRules(text, view, sel = null) {
  const t = ' ' + norm(text) + ' ', has = (...w) => w.some((q) => t.includes(' ' + q + ' ')), num = (re) => { const m = t.match(re); return m ? Number(m[1]) : null; };
  const st = findStreets(view, text), ids = st?.ids || (sel?.kind === 'street' ? sel.ids : null), many = (set) => ({ ops: [{ op: 'set_street', ids, set }] });
  if (/ (simulate|run|play|start) /.test(t) && !/ (one way|street) /.test(t)) return { ops: [], run: 'play', say: 'Drivers are on their way.' };
  if (/ compare /.test(t)) return { ops: [], run: 'compare', say: 'Comparing the options.' };
  if (/ (evening|pm) /.test(t) && has('peak', 'rush', 'traffic')) return { ops: [{ op: 'set_traffic', peak: 'pm' }] };
  if (/ (morning|am) /.test(t) && has('peak', 'rush', 'traffic')) return { ops: [{ op: 'set_traffic', peak: 'am' }] };
  let m = t.match(/ (\d+) (?:percent )?(more|less|extra|fewer) traffic /) || t.match(/ traffic (?:up|down) (?:by )?(\d+) /);
  if (m) { const k = Number(m[1]) / 100, down = / (less|fewer|down) /.test(t); return { ops: [{ op: 'set_traffic', level: Math.max(0, (view.level ?? 1) * (down ? 1 - k : 1 + k)) }] }; }
  if (has('keep left', 'keeps left', 'drive on the left')) return { ops: [{ op: 'set_setting', key: 'left', value: true }] }; if (has('keep right', 'keeps right', 'drive on the right')) return { ops: [{ op: 'set_setting', key: 'left', value: false }] };
  if (has('mixed traffic', 'indian traffic', 'two wheelers', 'motorbikes', 'motorcycles') && !ids) return { ops: [{ op: 'set_drivers', preset: 'mixed' }] };
  if (has('calm drivers', 'calmer drivers')) return { ops: [{ op: 'set_drivers', moods: { calm: 0.6, usual: 0.35, pushy: 0.05 } }] }; if (has('pushy drivers', 'aggressive drivers')) return { ops: [{ op: 'set_drivers', moods: { calm: 0.05, usual: 0.35, pushy: 0.6 } }] };
  if (sel?.kind === 'junction' || (/ (junction|crossing|intersection|roundabout|signals?|traffic lights?) /.test(t) && sel?.at)) {
    const at = sel?.at; if (at) { if (has('roundabout')) return { ops: [{ op: 'set_junction', at, type: 'roundabout' }] }; const c = num(/ cycle (?:of |to )?(\d+) /); if (c) return { ops: [{ op: 'set_junction', at, cycle: c }] }; if (has('no signal', 'no signals', 'remove signal', 'remove signals', 'give way', 'remove the signals')) return { ops: [{ op: 'set_junction', at, type: 'priority' }] }; if (has('signal', 'signals', 'traffic light', 'traffic lights', 'lights')) return { ops: [{ op: 'set_junction', at, type: 'signal' }] }; if (has('all way', 'four way stop', 'stop signs')) return { ops: [{ op: 'set_junction', at, type: 'allway' }] }; }
  }
  if (sel?.kind === 'plot') {
    const set = {}; const far = t.match(/ (?:far|fsi|floor space ratio)(?: of| to)? (\d+(?: \d+)?) /); if (far) set.far = Number(far[1].replace(' ', '.')); const fl = num(/ (\d+) (?:floors?|storeys?|stories) /); if (fl) { set.maxH = fl * 3.2; set.far = Math.max(set.far || 0, fl * 0.4); } const sb = num(/ setbacks?(?: of| to)? (\d+) /); if (sb != null) set.setback = sb;
    for (const [k, w] of Object.entries({ homes: ['homes', 'housing', 'residential', 'flats', 'apartments'], mixed: ['mixed use', 'homes over shops', 'mixed'], offices: ['office', 'offices'], shops: ['shops', 'retail', 'market'], school: ['school'], park: ['park', 'garden', 'green'], civic: ['library', 'hall', 'public building', 'clinic'] })) if (has(...w)) { set.use = k; break; }
    if (Object.keys(set).length) return { ops: [{ op: 'update_plot', id: sel.ids[0], set }] }; if (has('remove', 'delete')) return { ops: [{ op: 'remove_plot', id: sel.ids[0] }] };
  }
  if (ids) {
    if (has('close', 'pedestrianise', 'pedestrianize', 'car free', 'no cars', 'shut')) return many({ closed: true }); if (has('open', 'reopen')) return many({ closed: false });
    if (has('one way', 'oneway')) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id), k = Math.max(1, r.f, r.b); return { op: 'set_street', id, set: has('other way', 'reverse', 'back') ? { f: 0, b: k } : { f: k, b: 0 } }; }) }; if (has('two way')) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id), k = r.f + r.b; return { op: 'set_street', id, set: { f: Math.max(1, Math.ceil(k / 2)), b: Math.max(1, Math.floor(k / 2)) } }; }) };
    const sp = num(/ (\d+) ?(?:km h|kmh|kph|km|zone) /) ?? num(/ (?:limit|speed)(?: of| to)? (\d+) /); if (sp) return many({ speed: sp });
    const cy = num(/ (\d+(?: \d+)?) ?m? cycle /); if (has('cycle', 'bike', 'cycle track', 'cycle lane', 'cycle tracks')) return many({ cycle: has('no', 'remove') ? 0 : cy || 2 }); if (has('footpath', 'footpaths', 'pavement', 'pavements', 'sidewalk', 'sidewalks')) return many({ foot: num(/ (\d+) ?m /) || 3 });
    const lanes = num(/ (\d) lanes? /), dir = lanes ?? (has('two lanes') ? 2 : has('three lanes') ? 3 : has('one lane') ? 1 : has('four lanes') ? 4 : null);
    if (has('add a lane', 'another lane', 'extra lane', 'widen')) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id); return { op: 'set_street', id, set: { ...(r.f ? { f: r.f + 1 } : {}), ...(r.b ? { b: r.b + 1 } : {}) } }; }) };
    if (has('remove a lane', 'fewer lanes', 'narrow', 'take a lane')) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id); return { op: 'set_street', id, set: { ...(r.f ? { f: Math.max(1, r.f - 1) } : {}), ...(r.b ? { b: Math.max(1, r.b - 1) } : {}) } }; }) };
    if (dir) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id), each = has('each way', 'each side', 'per direction', 'in each direction'); return { op: 'set_street', id, set: r.b === 0 ? { f: dir } : each ? { f: dir, b: dir } : { f: Math.max(1, Math.ceil(dir / 2)), b: Math.max(1, Math.floor(dir / 2)) } }; }) };
  }
  return null;
}
export const HINTS = ['close this street to cars', 'one way', '30 km/h zone', 'roundabout here', '20 % more traffic', 'compare the options'];

export function planPrompt() {
  return `You are the planning copilot inside Alloy Plan, a tool for urban planning on a real map. You change the plan only by returning typed operations; the app checks each one, applies it, and the user can undo it.
UNITS: metres, x east and y north of the middle of the area. Speeds km/h. Traffic in vehicles per hour.
Reply with ONE JSON object and nothing else: {"explanation":"one or two plain sentences","ops":[...],"run":"play"|"compare"|null}
OPS:
{"op":"set_street","ids":["w1"],"set":{"f":1,"b":1,"speed":30,"closed":false,"laneW":3.25,"foot":2.5,"cycle":2,"park":0,"cls":"residential"}}  f and b are lanes along and against the drawn direction; one of them 0 = one-way. foot, cycle and park are metres on each side. Any subset of keys.
{"op":"add_street","pts":[[x,y],[x,y]],"cls":"${Object.keys(CLASSES).join('|')}","name":"","f":1,"b":1,"speed":40,"over":false}  ends join streets they touch; crossings become junctions unless over is true.
{"op":"remove_street","id":"s1"}  only streets added in this plan. To take cars off an existing street set closed.
{"op":"set_junction","at":"<junction id>","type":"signal|priority|allway|roundabout|null","cycle":90,"phasing":"paired|split","green":[..]}
{"op":"add_plot","ring":[[x,y],...],"use":"${Object.keys(USES).join('|')}","far":2,"cover":0.4,"setback":4,"maxH":0,"name":""}  far = floor space ratio (FSI). cover = share of the plot built on. Buildings already standing inside the ring are taken as removed.
{"op":"update_plot","id":"p1","set":{...}} {"op":"remove_plot","id":"p1"} {"op":"remove_building","id":"b1"}
{"op":"add_place","kind":"${Object.keys(PLACES).join('|')}","x":0,"y":0,"name":""} {"op":"remove_place","id":"k1"}
{"op":"set_traffic","level":1.2,"peak":"am|pm"} {"op":"set_drivers","preset":"lanes|mixed"} or {"op":"set_drivers","moods":{"calm":0.2,"usual":0.6,"pushy":0.2},"mix":{"car":0.6,"two":0.3,"auto":0.05,"bus":0.02,"truck":0.03},"free":0.5,"informed":0.4}  shares 0 to 1; these hold for every option.
{"op":"add_option","name":""}  a new option copied from the open one. Changes on "Today" start a new option by themselves.
RULES: use only ids given in the state below. Never invent a street, a count or a result. If results are given, quote them as simulated, not measured. Say what you assumed. If the request is unclear in a way that matters, return no ops and ask one short question. Things in "locked" may not be changed.`;
}
/** What the model is told about the plan: enough to act on, not the whole map. */
export function planState(project, view, net, sel, results) {
  const len = (r) => { let L = 0; for (let i = 1; i < r.pts.length; i++) L += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); return Math.round(L); };
  const by = new Map(); for (const r of view.source) { const k = r.name || (sel?.ids?.includes(r.id) ? r.id : null); if (!k) continue; const e = by.get(k) || { name: r.name, ids: [], cls: r.cls, m: 0, lanes: [r.f, r.b], speed: r.speed, closed: r.closed || undefined, from: r.pts[0].map(Math.round), to: null }; e.ids.push(r.id); e.m += len(r); e.to = r.pts[r.pts.length - 1].map(Math.round); by.set(k, e); }
  const streets = [...by.values()].sort((a, b) => CLASSES[b.cls].rank - CLASSES[a.cls].rank || b.m - a.m).slice(0, 90);
  const junctions = net.junctions.filter((j) => j.control === 'signal' || (sel?.at && j.nodes.includes(sel.at))).slice(0, 60).map((j) => ({ at: j.key, control: j.control, x: Math.round(j.x), y: Math.round(j.y), streets: [...new Set(j.ins.concat(j.outs).map((l) => l.name).filter(Boolean))].slice(0, 4), cycle: j.plan?.cycle }));
  return { area: project.name, half_size_m: [Math.round(view.box[2]), Math.round(view.box[3])], keeps_left: view.left, option: project.options.find((o) => o.id === project.active)?.name, options: project.options.map((o) => ({ id: o.id, name: o.name, changes: o.ops.length })), traffic: { level: project.traffic.level, peak: project.traffic.peak }, drivers: { mix: project.drivers.mix, moods: project.drivers.moods }, streets, junctions, plots: view.plots.map((p) => ({ id: p.id, name: p.name, use: p.use, far: p.far, cover: p.cover, setback: p.setback, at: p.ring[0].map(Math.round) })), places: view.places.filter((p) => p.added).slice(0, 20), selected: sel, locked: project.locks, results: results || null };
}
