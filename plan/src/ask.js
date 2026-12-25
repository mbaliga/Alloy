// The prompt. With no AI model set it is read by rules (a small vocabulary, below); with the user's own key it goes to the model they
// chose. Either way the answer is a list of typed ops for applyOps, never a change to the map itself.
import { CLASSES } from './osm.js';
import { USES } from './zoning.js';
import { PLACES } from './doc.js';
import { needsWidth as widthOf } from './checks.js';
import { plotFacts, PLOT_DEFAULTS } from './zoning.js';
import { oneWay, twoWay, inLine } from './street.js';

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The same, with the point kept inside a number: "2.5 m" stays 2.5. */
const words = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/(\d),(?=\d{3})/g, '$1').replace(/[^\p{L}\p{N}.]+/gu, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/(\d)(?=(?:m|km|kmh|kph|mph|ft)\b)/g, '$1 ').replace(/ +/g, ' ').trim();
const N = '(\\d+(?:\\.\\d+)?)', UNIT = '(?: ?(m|met(?:er|re)s?|ft|feet|foot))?', JOIN = '(?: (?:of|to|at|be|are|is|each|side|wide|both|sides|on))*';
/** The size asked for with one of these names, before or after it, in metres. Null when none is given. */
function size(t, names) { const m = t.match(new RegExp(` ${N}${UNIT}(?: wide)?(?: (?:new|more|wider))? (?:${names}) `)) || t.match(new RegExp(` (?:${names})${JOIN} ${N}${UNIT} `)); return m ? Math.round(+m[1] * (/^f/.test(m[2] || '') ? 0.3048 : 1) * 100) / 100 : null; }
const CYCLE = '(?:cycle|bike|bicycle)(?: ?(?:tracks?|lanes?|paths?))?', FOOT = '(?:footpaths?|pavements?|sidewalks?)';
/** Streets whose name appears in the words, longest name first. */
export function findStreets(view, words) {
  const w = ` ${norm(words)} `, names = [...new Set(view.source.map((r) => r.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  const hits = []; let left = w; for (const nm of names) { const k = ` ${norm(nm)} `; if (left.includes(k)) { hits.push(nm); left = left.replaceAll(k, ' / '); } }
  return hits.length ? { name: hits[0], names: hits, ids: view.source.filter((r) => hits.includes(r.name)).map((r) => r.id) } : null;
}
/** What Plan has no way to do yet, and what to say then. A request about one of these is refused, never half done. */
const CANNOT = [
  [/ (contours?|terrain|slopes?|elevation|topograph\w*|cut and fill|earthworks?) /, 'Plan does not know the height of the ground yet, so it cannot show or use it.'],
  [/ (rain\w*|storm ?water|storm|floods?|flooding|flooded|drains?|drainage|runoff|groundwater|recharge|culverts?) /, 'Plan cannot work with rain, drains or groundwater yet.'],
  [/ (sewers?|sewage|sewerage|water mains?|water supply|pipes?|pipelines?|gas lines?|cables?) /, 'Plan cannot lay pipes or cables yet.'],
  [/ (bus lanes?|bus routes?|brts?|metro lines?|tram lines?|rail lines?|new line|timetables?) /, 'Plan has no bus lanes or public transport lines yet. You can add a stop on the map.'],
  [/(?<! h| kmh| kph| km| mph| \d) (zone|zoning|rezone|land use plan|master plan|overlay district) /, 'Plan cannot set rules for a whole zone yet. Draw a plot, and set its rules there.'],
  [/ (encroach\w*|illegal|ownership|owners?|land records?|survey numbers?|title deeds?) /, 'Plan does not know who owns the land or what was built without permission.'],
  [/ (costs?|budget|price|prices|rupees|crores?|lakhs?|noise|pollution|emissions?|carbon|air quality) /, 'Plan does not work out money, noise or pollution.'],
  [/ (flyovers?|underpass\w*|tunnels?|grade separat\w*) /, 'Plan cannot place a flyover or an underpass from words yet.'],
  [/ (trees?|street ?lights?|lighting|benches|landscap\w*) /, 'Plan has no trees or street furniture yet.'],
];
const QUESTION = /^ (how|what|why|which|who|where|when|is|are|does|do|did|will|would|should|has|have) (?!about )/;
/** A plain reason when the words ask for something Plan cannot do, or could only do in part. Null when nothing stands in the way. */
export function refusal(text, view, sel = null) {
  const t = ' ' + norm(text) + ' ', st = findStreets(view, text), tail = ' Nothing was changed.', strip = st ? st.names.reduce((q, nm) => q.replaceAll(` ${norm(nm)} `, ' '), t) : t; for (const [re, why] of CANNOT) if (re.test(strip)) return why + tail;
  if (/ (don t|dont|do not|never|without|except|instead of|unless) /.test(t)) return 'Plan reads simple requests and could get this one the wrong way round. Say only what should change.' + tail;
  if (/ (\d+|hundreds?|thousands?|some|more|new) (?:new |more )?(homes|houses|flats|apartments|people|residents|jobs|offices|shops) /.test(t) && sel?.kind !== 'plot') return 'Draw a plot where they should go, and set its use and floors.' + tail;
  if (QUESTION.test(t)) return 'Plan cannot answer questions without an AI model. The checks and the comparison show what it has worked out.';
  const named = !st && t.match(/ (\p{L}+) (road|street|lane|marg|avenue) /u); if (named && !/^(this|the|that|a|an|my|our|whole|entire|one|new|every|each|main|side|to|of|on|along|close|open|widen|narrow)$/.test(named[1])) return 'No street on this map has that name. Tap the street you mean, then ask again.' + tail;
  if (!st && sel?.kind !== 'street') return null;
  if (/ (sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|weekends?|weekdays?|nights?|daytime|during|from \d+|after \d+|until|\d+ ?(am|pm)|hours) /.test(strip) && !/ peak /.test(t)) return 'Plan simulates one busy hour, so a change cannot hold for only some days or hours.' + tail;
  if (/ (trucks?|lorr(y|ies)|heavy vehicles?|goods vehicles?|autos?|rickshaws?|two wheelers?|motorbikes?|motorcycles?|buses|taxis) /.test(strip)) return 'Plan opens or closes a street for all vehicles, not for one kind.' + tail;
  if (/ (part|section|stretch|half|piece|end|between) /.test(strip) && st) return 'Named streets are changed over their whole length. Tap the piece you mean on the map, then ask again.' + tail;
  if (/ traffic /.test(strip) && / (\d+ (percent )?(more|less|extra|fewer)|(more|less|double|halve|increase|reduce)) /.test(strip) && st) return 'Traffic is set for the whole area or at its edges, not for one street.' + tail;
  if (st && st.names.length > 1 && !/ and |,|&/.test(String(text).toLowerCase())) return 'That names more than one street. Name the ones to change with “and” between them.' + tail;
  return null;
}
/** Lanes and footpaths that make a street this wide in all. Cycle tracks and parking stay as they are; what is left over after whole lanes goes to the footpaths. */
export function lanesFor(r, wide) {
  const foot = Math.max(1.5, r.foot ?? 1.5), fixed = 2 * (r.cycle || 0) + 2 * (r.park || 0), one = r.f === 0 || r.b === 0, n = Math.floor((wide - fixed - 2 * foot + 1e-6) / r.laneW), each = one ? Math.min(6, n) : Math.min(6, Math.floor(n / 2)); if (each < 1) return null;
  const lanes = one ? each : each * 2, rest = Math.min(12, Math.round(((wide - fixed - lanes * r.laneW) / 2) * 20) / 20); return { ...(r.f ? { f: each } : {}), ...(r.b ? { b: each } : {}), foot: rest };
}
/** Words to ops. sel = what is selected: { kind: 'street'|'junction'|'plot'|'building', ids, at }. Returns { ops, say, run }, { no } when it has to refuse, or null when not understood. */
export function readByRules(text, view, sel = null) {
  const t = ' ' + words(text) + ' ', has = (...w) => w.some((q) => t.includes(' ' + q + ' ')), num = (re) => { const m = t.match(re); return m ? Number(m[1]) : null; };
  const st = findStreets(view, text), ids = st?.ids || (sel?.kind === 'street' ? sel.ids : null), many = (set) => ({ ops: [{ op: 'set_street', ids, set }] });
  const no = refusal(text, view, sel); if (no) return { ops: [], no };
  if (/ (simulate|run|play|start) /.test(t) && !/ (one way|street) /.test(t)) return { ops: [], run: 'play', say: 'Drivers are on their way.' };
  if (/ compare /.test(t)) return { ops: [], run: 'compare', say: 'Comparing the options.' };
  if (/ (evening|pm) /.test(t) && has('peak', 'rush', 'traffic')) return { ops: [{ op: 'set_traffic', peak: 'pm' }] };
  if (/ (morning|am) /.test(t) && has('peak', 'rush', 'traffic')) return { ops: [{ op: 'set_traffic', peak: 'am' }] };
  let m = t.match(/ (\d+(?:\.\d+)?) (?:percent )?(more|less|extra|fewer) traffic /) || t.match(/ traffic (?:up|down) (?:by )?(\d+(?:\.\d+)?) /);
  if (m) { const k = Number(m[1]) / 100, down = / (less|fewer|down) /.test(t); return { ops: [{ op: 'set_traffic', level: Math.max(0, (view.level ?? 1) * (down ? 1 - k : 1 + k)) }] }; }
  if (has('keep left', 'keeps left', 'drive on the left')) return { ops: [{ op: 'set_setting', key: 'left', value: true }] }; if (has('keep right', 'keeps right', 'drive on the right')) return { ops: [{ op: 'set_setting', key: 'left', value: false }] };
  if (has('mixed traffic', 'indian traffic', 'two wheelers', 'motorbikes', 'motorcycles') && !ids) return { ops: [{ op: 'set_drivers', preset: 'mixed' }] };
  if (has('calm drivers', 'calmer drivers')) return { ops: [{ op: 'set_drivers', moods: { calm: 0.6, usual: 0.35, pushy: 0.05 } }] }; if (has('pushy drivers', 'aggressive drivers')) return { ops: [{ op: 'set_drivers', moods: { calm: 0.05, usual: 0.35, pushy: 0.6 } }] };
  if (sel?.kind === 'junction' || (/ (junction|crossing|intersection|roundabout|signals?|traffic lights?) /.test(t) && sel?.at)) {
    const at = sel?.at; if (at) { if (has('roundabout')) return { ops: [{ op: 'set_junction', at, type: 'roundabout' }] }; const c = num(/ cycle (?:of |to )?(\d+) /); if (c) return { ops: [{ op: 'set_junction', at, cycle: c }] }; if (has('no signal', 'no signals', 'remove signal', 'remove signals', 'give way', 'remove the signals')) return { ops: [{ op: 'set_junction', at, type: 'priority' }] }; if (has('signal', 'signals', 'traffic light', 'traffic lights', 'lights')) return { ops: [{ op: 'set_junction', at, type: 'signal' }] }; if (has('all way', 'four way stop', 'stop signs')) return { ops: [{ op: 'set_junction', at, type: 'allway' }] }; }
  }
  if (sel?.kind === 'plot') {
    const p = { ...PLOT_DEFAULTS, ring: [[0, 0], [100, 0], [100, 100], [0, 100]], ...view.plots?.find((q) => q.id === sel.ids[0]) }, set = {}, far = num(new RegExp(` (?:far|fsi|floor space ratio|floor space index)(?: of| to)? ${N} `)), sb = size(t, 'setbacks?'), cv = num(new RegExp(` ${N} (?:percent )?(?:site )?coverage `)) ?? num(new RegExp(` coverage(?: of| to)? ${N} `)), fl = num(/ (\d+) (?:floors?|storeys?|stories|storied|storeyed) /); let more = '';
    if (far != null) set.far = far; if (sb != null) set.setback = sb; if (cv != null) set.cover = cv > 1 ? cv / 100 : cv;
    for (const [k, w] of Object.entries({ homes: ['homes', 'housing', 'residential', 'flats', 'apartments'], mixed: ['mixed use', 'homes over shops', 'mixed'], offices: ['office', 'offices'], shops: ['shops', 'retail', 'market'], school: ['school'], park: ['park', 'garden', 'green'], civic: ['library', 'hall', 'public building', 'clinic'] })) if (has(...w)) { set.use = k; break; }
    if (fl) { // the floors asked for, with the ratio that takes on this plot
      const f = plotFacts({ ...p, ...set, far: 1, maxH: 0 }), need = (fl * f.footprint) / (f.area || 1); set.maxH = Math.round(fl * p.floorH * 100) / 100; if (set.maxH > 400) return { ops: [], no: `Plan goes up to a height limit of 400 m, which is ${Math.floor(400 / p.floorH)} floors here. Nothing was changed.` }; if (far == null && need > 25) return { ops: [], no: `${fl} floors here take a floor space ratio of ${need.toFixed(1)}, and Plan goes up to 25. Ask for less coverage too. Nothing was changed.` };
      if (far == null && need > 0) set.far = Math.max(0.05, Math.floor(need * 1000) / 1000); const got = plotFacts({ ...p, ...set }).floors; if (need > 0 && got !== fl) more = `A ratio of ${set.far} fills ${got} floor${got === 1 ? '' : 's'} on this plot, not ${fl}. ${fl} floors take ${need.toFixed(2)}.`;
    }
    if (Object.keys(set).length) return { ops: [{ op: 'update_plot', id: sel.ids[0], set }], ...(more ? { say: more } : {}) }; if (has('remove', 'delete')) return { ops: [{ op: 'remove_plot', id: sel.ids[0] }] };
  }
  if (ids) {
    if (has('close', 'pedestrianise', 'pedestrianize', 'car free', 'no cars', 'shut')) return many({ closed: true }); if (has('open', 'reopen') && view.source.some((r) => ids.includes(r.id) && r.closed)) return many({ closed: false });
    const pieces = ids.map((id) => view.source.find((q) => q.id === id)).filter(Boolean); if (has('one way', 'oneway')) { const r = pieces[0], now = r.b === 0 || r.f === 0 ? r.b === 0 : null, back = has('other way', 'reverse', 'back'); return { ops: oneWay(pieces, back ? now === false : now !== false) }; } if (has('two way')) return { ops: twoWay(pieces) };
    const mph = num(new RegExp(` ${N} ?mph `)) ?? num(new RegExp(` ${N} miles (?:an|per) hour `)), sp = mph != null ? Math.round(mph * 1.609) : num(new RegExp(` ${N} ?(?:km h|kmh|kph|km|zone) `)) ?? num(new RegExp(` (?:limit|speed)(?: of| to| at)? ${N} `)); if (sp) return many({ speed: sp });
    const no0 = (what) => new RegExp(` (?:no|remove|without|delete|drop)(?: the| all| any)? ${what} `).test(t), extra = {}; if (new RegExp(` ${CYCLE} `).test(t)) extra.cycle = no0(CYCLE) ? 0 : size(t, CYCLE) ?? 2; if (new RegExp(` ${FOOT} `).test(t)) extra.foot = no0(FOOT) ? 0 : size(t, FOOT) ?? 3; if (Object.keys(extra).length) return many(extra);
    const met = text.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:m\b|met(?:er|re)s?\b)/); if (met && has('widen', 'wide', 'narrow', 'width', 'broaden')) {
      const by = / by /.test(t), k = Number(met[1]), list = ids.map((id) => { const r = view.source.find((q) => q.id === id), now = widthOf(r), want = by ? now + (has('narrow') ? -k : k) : k; return { r, now, want, set: lanesFor(r, want) }; }), nm = st?.name || 'The street';
      const w = Math.max(...list.map((q) => q.now)); if (has('widen', 'broaden') && !by && w >= k) return { ops: [], no: `${nm} is already ${+w.toFixed(1)} m wide. Nothing was changed.` }; if (list.some((q) => !q.set)) return { ops: [], no: `${nm} cannot be that narrow and still have a lane and footpaths. Nothing was changed.` };
      const s = list[0].set; return { ops: list.map((q) => ({ op: 'set_street', id: q.r.id, set: q.set })), say: `${nm}: ${+list[0].want.toFixed(1)} m wide, ${(s.f || 0) + (s.b || 0)} lanes and ${s.foot} m footpaths` };
    }
    const lanes = num(/ (\d) lanes? /), dir = lanes ?? (has('two lanes') ? 2 : has('three lanes') ? 3 : has('one lane') ? 1 : has('four lanes') ? 4 : null);
    if (has('add a lane', 'another lane', 'extra lane', 'widen')) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id); return { op: 'set_street', id, set: { ...(r.f ? { f: r.f + 1 } : {}), ...(r.b ? { b: r.b + 1 } : {}) } }; }) };
    if (has('remove a lane', 'fewer lanes', 'narrow', 'take a lane')) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id); return { op: 'set_street', id, set: { ...(r.f ? { f: Math.max(1, r.f - 1) } : {}), ...(r.b ? { b: Math.max(1, r.b - 1) } : {}) } }; }) };
    const line = inLine(pieces); if (dir) return { ops: ids.map((id) => { const r = view.source.find((q) => q.id === id), each = has('each way', 'each side', 'per direction', 'in each direction'); const up = Math.max(1, Math.ceil(dir / 2)), down = Math.max(1, Math.floor(dir / 2)); return { op: 'set_street', id, set: r.b === 0 ? { f: dir } : r.f === 0 ? { b: dir } : each ? { f: dir, b: dir } : line.get(id) < 0 ? { f: down, b: up } : { f: up, b: down } }; }) };
  }
  return null;
}
export const HINTS = ['close this street to cars', 'one way', '30 km/h zone', 'roundabout here', '20 % more traffic', 'compare the options'];

export function planPrompt() {
  return `You are the planning copilot inside Alloy Plan, a tool for urban planning on a real map. You change the plan only by returning typed operations; the app checks each one, applies it, and the user can undo it.
UNITS: metres, x east and y north of the middle of the area. Speeds km/h. Traffic in vehicles per hour.
Reply with ONE JSON object and nothing else: {"explanation":"one or two plain sentences","ops":[...],"run":"play"|"compare"|null}
OPS:
{"op":"set_street","ids":["w1"],"set":{"f":1,"b":1,"speed":30,"closed":false,"laneW":3.25,"foot":2.5,"cycle":2,"park":0,"cls":"residential"}}  f and b are lanes along and against the drawn direction; one of them 0 = one-way. foot, cycle and park are metres on each side. Any subset of keys. Pieces of one street can be drawn in opposite directions: see "against" in the state.
{"op":"add_street","pts":[[x,y],[x,y]],"cls":"${Object.keys(CLASSES).join('|')}","name":"","f":1,"b":1,"speed":40,"over":false}  ends join streets they touch; crossings become junctions unless over is true.
{"op":"remove_street","id":"s1"}  only streets added in this plan. To take cars off an existing street set closed.
{"op":"set_junction","at":"<junction id>","type":"signal|priority|allway|roundabout|null","cycle":90,"phasing":"paired|split","green":[..]}
{"op":"add_plot","ring":[[x,y],...],"use":"${Object.keys(USES).join('|')}","far":2,"cover":0.4,"setback":4,"maxH":0,"name":""}  far = floor space ratio (FSI). cover = share of the plot built on. Buildings already standing inside the ring are taken as removed.
{"op":"update_plot","id":"p1","set":{...}} {"op":"remove_plot","id":"p1"} {"op":"remove_building","id":"b1"}
{"op":"add_place","kind":"${Object.keys(PLACES).join('|')}","x":0,"y":0,"name":""} {"op":"remove_place","id":"k1"}
{"op":"set_traffic","level":1.2,"peak":"am|pm"} (level scales all traffic, counted or not; 1 is today; counts themselves are the user's to change) {"op":"set_drivers","preset":"lanes|mixed"} or {"op":"set_drivers","moods":{"calm":0.2,"usual":0.6,"pushy":0.2},"mix":{"car":0.6,"two":0.3,"auto":0.05,"bus":0.02,"truck":0.03},"free":0.5,"informed":0.4}  shares 0 to 1; these hold for every option.
{"op":"add_option","name":""}  a new option copied from the open one. Changes on "Today" start a new option by themselves.
RULES: use only ids given in the state below. Never invent a street, a count or a result. If results are given, quote them as simulated, not measured. Say what you assumed. If the request is unclear in a way that matters, return no ops and ask one short question. Things in "locked" may not be changed.
CANNOT: Plan has no ground heights, rain, drains, groundwater, pipes, bus lanes, public transport lines, zoning of whole districts, land ownership, costs, noise or pollution, and no change that holds for only some hours or some vehicles. For any of these return no ops and say plainly that Plan cannot do it yet. Never do part of a request, or something near it, without saying so. A street’s width is lanes x laneW + 2 x foot + 2 x cycle + 2 x park.`;
}
/** What the model is told about the plan: enough to act on, not the whole map. */
export function planState(project, view, net, sel, results) {
  const len = (r) => { let L = 0; for (let i = 1; i < r.pts.length; i++) L += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); return Math.round(L); };
  const by = new Map(); for (const r of view.source) { const k = r.name || (sel?.ids?.includes(r.id) ? r.id : null); if (!k) continue; const e = by.get(k) || { name: r.name, ids: [], cls: r.cls, m: 0, lanes: [r.f, r.b], speed: r.speed, closed: r.closed || undefined, from: r.pts[0].map(Math.round), to: null }; e.ids.push(r.id); e.m += len(r); e.to = r.pts[r.pts.length - 1].map(Math.round); by.set(k, e); }
  for (const e of by.values()) if (e.ids.length > 1) { const s = inLine(e.ids.map((id) => view.source.find((r) => r.id === id))), l = e.ids.filter((id) => s.get(id) < 0); if (l.length) e.against = l; } // drawn the other way round than the first piece
  const streets = [...by.values()].sort((a, b) => CLASSES[b.cls].rank - CLASSES[a.cls].rank || b.m - a.m).slice(0, 90);
  const junctions = net.junctions.filter((j) => j.control === 'signal' || (sel?.at && j.nodes.includes(sel.at))).slice(0, 60).map((j) => ({ at: j.key, control: j.control, x: Math.round(j.x), y: Math.round(j.y), streets: [...new Set(j.ins.concat(j.outs).map((l) => l.name).filter(Boolean))].slice(0, 4), cycle: j.plan?.cycle }));
  return { area: project.name, half_size_m: [Math.round(view.box[2]), Math.round(view.box[3])], keeps_left: view.left, option: project.options.find((o) => o.id === project.active)?.name, options: project.options.map((o) => ({ id: o.id, name: o.name, changes: o.ops.length })), traffic: { level: project.traffic.level, peak: project.traffic.peak }, drivers: { mix: project.drivers.mix, moods: project.drivers.moods }, streets, junctions, plots: view.plots.map((p) => ({ id: p.id, name: p.name, use: p.use, far: p.far, cover: p.cover, setback: p.setback, at: p.ring[0].map(Math.round) })), places: view.places.filter((p) => p.added).slice(0, 20), selected: sel, locked: project.locks, results: results || null };
}
