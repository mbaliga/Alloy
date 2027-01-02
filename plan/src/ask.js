// The prompt. With no AI model set it is read by rules (a small vocabulary, below); with the user's own key it goes to the model they
// chose. Either way the answer is a list of typed ops for applyOps, never a change to the map itself.
import { CLASSES, TURNS } from './osm.js';
import { USES } from './zoning.js';
import { PLACES, cornersOf, lanesText } from './doc.js';
import { needsWidth as widthOf } from './checks.js';
import { plotFacts, PLOT_DEFAULTS } from './zoning.js';
import { oneWay, twoWay, inLine, streetKeys, headingOf, mateOf, goesOne } from './street.js';
import { WAYS, wayOf } from './place.js';
import { lineLength } from './geo.js';
import { carries } from './study.js';

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The same, with the point kept inside a number: "2.5 m" stays 2.5. */
const words = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/(\d),(?=\d{3})/g, '$1').replace(/[^\p{L}\p{N}.]+/gu, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/(\d)(?=(?:m|km|kmh|kph|mph|ft)\b)/g, '$1 ').replace(/ +/g, ' ').trim();
const N = '(\\d+(?:\\.\\d+)?)';
/** How the last word of a street's name is cut short: "Station Rd" is Station Road, and a street that the map itself calls "Mill Rd" is found as Mill Road too. */
const ENDS = [['road', 'rd'], ['street', 'st', 'str'], ['avenue', 'ave', 'av'], ['lane', 'ln'], ['marg', 'mg'], ['boulevard', 'blvd'], ['drive', 'dr']];
/** The words with every street name in them written plainly: "J&K Road" or "J and K Road" is one street, not two things to do. */
function plainNames(text, view) {
  let t = String(text).normalize('NFKD').replace(/[̀-ͯ]/g, ''); const names = [...new Set(view.source.map((r) => r.name).filter((n) => n && /[^\p{L}\p{N}\s]/u.test(n) && norm(n)))].sort((a, b) => b.length - a.length);
  const gap = '[^\\p{L}\\p{N}]+', run = (q) => norm(q).split(' ').reduce((a, w, i, l) => a + (i ? (w.length === 1 && l[i - 1].length === 1 ? '[^\\p{L}\\p{N}]*' : gap) : '') + w, ''), swap = (re, n) => { t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${re}(?![\\p{L}\\p{N}])`, 'giu'), norm(n)); }; // K.H.B. Road is KHB Road too
  for (const n of names) swap(n.split('&').map(run).filter(Boolean).join(`(?:${gap}(?:and${gap})?)`), n);
  for (const n of new Set(view.source.map((r) => norm(r.name || '')))) { const w = n.split(' '), end = w.pop(), same = ENDS.find((l) => l.includes(end)); if (same && w.length) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${w.join('[^\\p{L}\\p{N}]+')}[^\\p{L}\\p{N}]+(?:${same.filter((q) => q !== end).join('|')})(?![\\p{L}\\p{N}])\\.?`, 'giu'), n); }
  // letters for a name: “M.G. Road” where the map has Mahatma Gandhi Road or MG Road, as long as no other street could be meant
  const short = new Map(), all = new Set(view.source.map((r) => r.name || '').filter(Boolean)); for (const n of all) { const w = n.normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean), end = ENDS.find((l) => l.includes(w.at(-1)?.toLowerCase())), head = w.slice(0, -1); if (!end || !head.length || !head.every((q) => /^\p{L}/u.test(q))) continue; const k = head.length > 1 ? head.map((q) => q[0]).join('') : /^\p{Lu}{2,4}$/u.test(head[0]) ? head[0] : ''; if (k) { const key = `${[...k.toLowerCase()].join('[^\\p{L}\\p{N}]*')}${gap}(?:${end.join('|')})`; short.set(key, [...(short.get(key) || []), n]); } }
  for (const [re, l] of short) if (l.length === 1) swap(re, l[0]);
  for (const n of all) { const m = /^(\p{L}{1,4})[\s-]*(\d+\p{L}?)$/u.exec(n); if (m) swap(`${m[1]}${/^[am]$/i.test(m[1]) ? '-?' : '[^\\p{L}\\p{N}]*'}${m[2]}`, n); } // I-70 and I70, but “a 2 m path” is no A2
  if (!findStreets(view, t)) { // “on Hosur” where only one street starts so. Said as a name is: with a capital, first of all, or right after “on”
    const plain = [...all].map((n) => ` ${norm(n)} `), heads = [...all].map((n) => [n, norm(n).split(' ')]).filter(([, w]) => w.length > 1 && ENDS.some((l) => l.includes(w.at(-1)))).map(([n, w]) => [n, w.slice(0, -1)]).filter(([, w]) => w.every((q) => /^\p{L}{3,}$/u.test(q)) && !w.every((q) => KNOWN.has(q)) && plain.filter((p) => p.includes(` ${w.join(' ')} `)).length === 1);
    for (const [n, w] of heads) { const re = new RegExp(`(\\b(?:on|along)\\s+)?(?<![\\p{L}\\p{N}])(${w.join('[^\\p{L}\\p{N}]+')})(?![\\p{L}\\p{N}])`, 'iu'), m = re.exec(t); if (!m) continue; const before = norm(t.slice(0, m.index)), next = norm(t.slice(m.index + m[0].length)), ours = (q) => !q || KNOWN.has(q) || SMALL.has(q); // in “1st Main”, “Hosur Lane” or “Hosur Bridge” it is part of another name
      if ((m[1] || !before || /^\p{Lu}/u.test(m[2])) && (m[1] || ours(before.split(' ').at(-1))) && !ENDS.flat().includes(next.split(' ')[0]) && !/^(main|cross|block|layout|phase|stage|sector|nagar|colony)\b/.test(next) && (ours(next.split(' ')[0]) || /^\d/.test(next))) { t = t.replace(m[0], `${m[1] || ''}${norm(n)}`); break; } }
  } return t;
}
/** The pieces of the streets that are named: { ids } or { no } when two streets apart from each other share a name and neither is selected. */
function named(view, names, sel) {
  const K = streetKeys(view.source), ids = []; for (const nm of names) { const l = view.source.filter((r) => r.name === nm && !r.ring), ks = [...new Set(l.map((r) => K.get(r.id)))], on = sel?.kind === 'street' ? K.get(sel.ids[0]) : null; if (ks.length > 1 && !ks.includes(on)) return { no: `${ks.length} separate streets here are called ${nm}. Tap the one you mean, then ask again.` }; ids.push(...l.filter((r) => ks.length < 2 || K.get(r.id) === on).map((r) => r.id)); }
  return { ids: view.source.filter((r) => ids.includes(r.id)).map((r) => r.id) };
}
/** Streets whose name appears in the words, longest name first. */
export function findStreets(view, words) {
  const w = ` ${norm(words)} `, names = [...new Set(view.source.map((r) => r.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  const hits = []; let left = w; for (const nm of names) { const k = ` ${norm(nm)} `; if (left.includes(k)) { hits.push(nm); left = left.replaceAll(k, ' / '); } }
  return hits.length ? { name: hits[0], names: hits, ids: view.source.filter((r) => hits.includes(r.name)).map((r) => r.id) } : null;
}
/** What Plan has no way to do yet, and what to say then. A request about one of these is refused, never half done. */
const CANNOT = [
  [/ (contours?|terrain|slopes?|elevation|topograph\w*|cut and fill|earthworks?) /, 'Plan shows the height of the ground but cannot shape it yet. Say “show contours” or “show heights” on its own.'],
  [/ (rain\w*|storm ?water|storm|floods?|flooding|flooded|drains?|drainage|runoff|groundwater|recharge|culverts?) /, 'Plan cannot work with rain, drains or groundwater yet.'],
  [/ (sewers?|sewage|sewerage|water mains?|water supply|pipes?|pipelines?|gas lines?|cables?) /, 'Plan cannot lay pipes or cables yet.'],
  [/ (bus lanes?|bus routes?|brts?|metro lines?|tram lines?|rail lines?|new line|timetables?) /, 'Plan has no bus lanes or public transport lines yet. You can add a stop on the map.'],
  [/(?<! h| kmh| kph| km| mph| pedestrian| play|\d) (zone|zoning|rezone|land use plan|master plan|overlay district) /, 'Plan cannot set rules for a whole zone yet. Draw a plot, and set its rules there.'],
  [/ (encroach\w*|illegal|ownership|owners?|land records?|survey numbers?|title deeds?) /, 'Plan does not know who owns the land or what was built without permission.'],
  [/ (costs?|budget|price|prices|rupees|crores?|lakhs?|noise|pollution|emissions?|carbon|air quality) /, 'Plan does not work out money, noise or pollution.'],
  [/ (flyovers?|underpass\w*|tunnels?|grade separat\w*) /, 'Plan cannot place a flyover or an underpass from words yet.'],
  [/ (trees?|street ?lights?|lighting|benches|landscap\w*) /, 'Plan has no trees or street furniture yet.'],
];
const QUESTION = /^ (how|what|why|which|who|where|when|is|are|does|do|did|will|would|should|has|have|can(?! (?:you|we|i) )) (?!about )/, NONE = ' Nothing was changed.';
/** "Could you please" and the like: what is left is the request. */
const LEAD = /^ (?:(?:please|hey|hi|hello|ok|okay|now|so) )*(?:(?:can|could|would|will) (?:you|we|i) |(?:i|we) (?:want|would like|d like|need)(?: you)? to |lets? (?:s )?|(?:we|you) (?:should|could|can) )?(?:(?:please|just|kindly|now) )*/;
/** A plain reason when the words ask for something Plan cannot do, or could only do in part. Null when nothing stands in the way. */
export function refusal(text, view, sel = null) {
  const t = ' ' + norm(text) + ' ', st = findStreets(view, text), strip = st ? st.names.reduce((q, nm) => q.replaceAll(` ${norm(nm)} `, ' '), t) : t, asked = t.replace(LEAD, ' '); for (const [re, why] of CANNOT) if (re.test(strip)) return why + NONE;
  if (/ (don t|dont|do not|doesn t|never|not|no longer|without|except|instead of|rather than|unless|avoid) /.test(strip)) return 'Plan reads simple requests and could get this one the wrong way round. Say only what should change.' + NONE;
  if (/ (\d+|hundreds?|thousands?|some|more|new) (?:new |more )?(homes|houses|flats|apartments|people|residents|jobs|offices|shops) /.test(t) && sel?.kind !== 'plot') return 'Draw a plot where they should go, and set its use and floors.' + NONE;
  if (QUESTION.test(asked) || (/\?\s*$/.test(text) && asked === t)) return 'Plan cannot answer questions without an AI model. The checks and the comparison show what it has worked out.';
  if (/ (if|when|once|until|after|before) /.test(strip)) return 'Plan makes a change now or not at all, so it cannot wait for something else.' + NONE;
  if (!st && sel?.kind !== 'street') return null;
  if (/ (sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|weekends?|weekdays?|nights?|daytime|during|from \d+|\d+ ?(am|pm)|hours) /.test(strip) && !/ peak /.test(t) && !/ (lanes?|km|kmh|kph|mph|speed|limit|m|wide) /.test(strip)) return 'Plan simulates one busy hour, so a change cannot hold for only some days or hours.' + NONE;
  if (/ (trucks?|lorr(y|ies)|heavy vehicles?|goods vehicles?|autos?|rickshaws?|two wheelers?|motorbikes?|motorcycles?|buses|taxis) /.test(strip)) return 'Plan opens or closes a street for all vehicles, not for one kind.' + NONE;
  if (/ (part|section|stretch|half|piece|between|end of) /.test(strip) && st) return 'Named streets are changed over their whole length. Tap the piece you mean on the map, then ask again.' + NONE;
  if (/ traffic /.test(strip) && / (\d+ (percent )?(more|less|extra|fewer)|(more|less|double|halve|increase|reduce)) /.test(strip) && st) return 'Traffic is set for the whole area or at its edges, not for one street.' + NONE;
  if (st && st.names.length > 1 && !/ and | but | meets? | cross(?:es)? | gives? way to | (?:priority|right of way) (?:over|at) | (?:main|major|priority) road at | first at |[,;&+]| \/ /.test(String(text).toLowerCase())) return 'That names more than one street. Name the ones to change with “and” between them.' + NONE;
  return null;
}
/** Lanes and footpaths that make a street this wide in all. Cycle tracks and parking stay as they are; what is left over after whole lanes goes to the footpaths. Half of a divided road has these on one side. */
export function lanesFor(r, wide) {
  const S = r.half ? 1 : 2, foot = Math.max(1.5, r.foot ?? 1.5), fixed = S * ((r.cycle || 0) + (r.park || 0)), one = r.f === 0 || r.b === 0, n = Math.floor((wide - fixed - S * foot + 1e-6) / r.laneW), each = one ? Math.min(6, n) : Math.min(6, Math.floor(n / 2)); if (each < 1) return null;
  const lanes = one ? each : each * 2, rest = Math.min(12, Math.round(((wide - fixed - lanes * r.laneW) / S) * 100) / 100); return { ...(r.f ? { f: each } : {}), ...(r.b ? { b: each } : {}), foot: rest };
}
const SLIM = 2.75; // metres: under this a bus and a car no longer pass in lanes side by side
/** The same lanes, made narrower, and the footpaths after them, for a street that loses a metre or two. Null when a lane has to go. */
export function slimmer(r, wide) {
  const S = r.half ? 1 : 2, n = r.f + r.b, foot = r.foot ?? 1.5, rest = wide - S * ((r.cycle || 0) + (r.park || 0)), down = (v) => Math.floor(v * 100 + 1e-6) / 100, laneW = Math.min(r.laneW, Math.max(Math.min(SLIM, r.laneW), down((rest - S * foot) / n))), left = down((rest - n * laneW) / S);
  return left < Math.min(1.5, foot) ? null : { ...(laneW < r.laneW ? { laneW } : {}), ...(Math.abs(left - foot) > 0.01 && left < foot + 0.3 ? { foot: left } : {}) };
}
/** The change that makes a street this wide in all, with what was asked for beside the width held as it is. h: { lanes, foot, laneW }, true for what is held. Null when it cannot be done. */
export function fitTo(r, wide, h = {}) {
  const own = widthOf(r); if (Math.abs(wide - own) < 0.01) return {}; if (!h.lanes && !h.foot && !h.laneW) return (wide < own && slimmer(r, wide)) || lanesFor(r, wide);
  const S = r.half ? 1 : 2, n = r.f + r.b, foot = r.foot ?? 1.5, rest = wide - S * ((r.cycle || 0) + (r.park || 0)), least = Math.min(SLIM, r.laneW) - 0.001, r2 = (v) => Math.round(v * 100) / 100, lane = (w) => (h.laneW ? (Math.abs(w - r.laneW) < 0.02 ? {} : null) : w >= least && w <= 5 ? { laneW: r2(w) } : null);
  if (h.lanes || wide < own) { // the lanes there are: the footpaths give or take first, then the lanes get another width
    const left = (rest - n * r.laneW) / S, low = Math.min(1.5, foot), slim = h.foot ? lane((rest - S * foot) / n) : left >= low - 0.001 && left <= 12 ? { foot: r2(left) } : lane((rest - S * low) / n); if (slim) return h.foot || 'foot' in slim || low === foot ? slim : { ...slim, foot: low }; if (h.lanes) return null;
  }
  if (!h.foot) return lanesFor(r, wide); const one = !r.f || !r.b, room = rest - S * foot, each = Math.max(1, Math.min(6, Math.floor(room / (one ? 1 : 2) / r.laneW + 1e-6))), w = lane(room / (one ? each : 2 * each)); return w && { ...(r.f ? { f: each } : {}), ...(r.b ? { b: each } : {}), ...w };
}
const COUNT = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, WANT = '(?:add|put in|put up|put|install|build|make|create|provide|paint|give|set up|set|have|lay|use|turn on|switch on|turn into|turn to|change to|change into|convert to|convert into)', OUT = '(?:remove|delete|drop|take out|take away|get rid of|turn off|switch off|scrap|undo|cancel|end|lift|clear|no more|no)';
const WIDE = '(m|met(?:er|re)s?|ft|feet|foot)', EACH = '(?: (?:on |in |at |along )?(?:each way|each side|per side|per direction|each direction|both ways|both sides|both directions|either side))', LIGHTS = '(?:traffic )?(?:signals?|lights?)', TURN = '(?:make|turn|set|change|convert|switch|go)(?: back)?(?: into| to)?(?: a)?', CARS = '(?: (?:to|for) (?:all )?(?:cars|traffic|vehicles|motor traffic|motor vehicles))';
const NOUN = { cycle: ['(?:cycle|bike|bicycle)(?: ?(?:tracks?|lanes?|paths?))?', 2, 'cycle tracks'], foot: ['(?:footpaths?|footways?|pavements?|sidewalks?)', 3, 'footpaths'], park: ['(?:street |on street |car )?parking(?: (?:bays?|spaces?|lanes?|places?))?', 2, 'parking'] };
const NOUNS = new RegExp(`((?:^| )(?:${Object.values(NOUN).map(([w]) => w).join('|')})) widths?(?= |$)`); // “footpath width” is the footpaths
const metres = (v, unit) => Math.round(+v * (/^f/.test(unit || '') ? 0.3048 : 1) * 100) / 100, rx = (s) => new RegExp(`^(?:${s})$`), tidy = (s) => s.replace(/ +/g, ' ').trim(), full = (r) => r.f + r.b;
const sets = (list) => { const by = new Map(); for (const [id, set] of list) { const k = JSON.stringify(set), e = by.get(k); if (e) e.ids.push(id); else by.set(k, { op: 'set_street', ids: [id], set }); } return { ops: [...by.values()] }; }, all = (P, set) => ({ ops: [{ op: 'set_street', ids: P.map((r) => r.id), set }] });
/** The pieces as these steps leave them. */
const after = (P, ops) => P.map((r) => Object.assign({}, r, ...ops.filter((o) => (o.ids || [o.id]).includes(r.id)).map((o) => o.set)));
/** What is said of the pieces that stay as they are, when only some can or have to change. */
const stays = (k, all, why) => (k ? `${k} of its ${all} pieces ${why(k > 1)} and ${k > 1 ? 'stay as they are' : 'stays as it is'}` : ''), there = (many) => `${many ? 'have' : 'has'} that already`;
/** 1 when the words ask for more, -1 for less, 0 when they only say how much. */
const goal = (t) => (/^(?:widen|broaden|increase|raise|expand|(?:go|take|bring|change) up)\b/.test(t) ? 1 : /^(?:narrow|reduce|cut|(?:go|take|bring|change) down)\b/.test(t) ? -1 : 0);
/** A road drawn as more than two lines side by side: which of them “4 lanes” is about, nobody can tell. */
const crowd = (P, nm) => (P.some((r) => r.half?.many && mateOf(r, P)) ? { no: `${nm} runs in more than two lines side by side here. Tap the one you mean, and say “this side”.` } : null);

/**
 * What can be said about a street. Each line has to match the whole of what is left once the street and the small words are out. P: its pieces
 * as they are by then, nm: its name. What comes back: { ops, say: its words, or a way to get them from the pieces as the whole request leaves
 * them, rest: what stayed, lanes: true when it was about how many lanes }, { had: so already } or { no: why not }. A line with 'width' at its
 * end is done after all else that is asked for the same street, so that the width is the one that was asked for. It gets { held, was } too.
 */
const STREET = [
  [rx(`(?:(?:close|shut|block)(?: off| down| up)?|(?:make )?closed|pedestriani[sz]e|make car free|car free|make(?: into)?(?: an?)? pedestrian(?:s)?(?: only)?(?: street| road| zone| area)?|pedestrians? only)${CARS}?`), (m, P, nm) => (P.every((r) => r.closed) ? { had: `${nm} is closed to cars already.` } : all(P, { closed: true }))],
  [rx('(?:no|ban|remove|take|stop|keep out)(?: all)? (?:cars|vehicles|traffic|motor traffic)(?: off| away)?'), (m, P, nm) => (P.every((r) => r.closed) ? { had: `${nm} is closed to cars already.` } : all(P, { closed: true }))],
  [rx('(?:keep|leave|stay)s? open'), (m, P, nm) => (P.some((r) => r.closed) ? all(P, { closed: false }) : { had: `${nm} stays open to cars.` })],
  [rx(`(?:re ?open|open|open up)(?: up)?(?: again)?${CARS}?(?: again)?`), (m, P, nm) => (P.some((r) => r.closed) ? all(P, { closed: false }) : { had: `${nm} is open to cars already.` })],
  [rx(`(?:${TURN} )?one way(?: street| road)?( (?:in )?(?:other|opposite) (?:way|direction)(?: round)?| reversed| back)?|(?:reverse|flip|swap|turn round|turn around)(?: direction)?(?: of)?(?: one way)?(?: direction| round| around)?`), (m, P, nm) => { const now = goesOne(P), back = !!m[1] || /^(reverse|flip|swap|turn (round|around))|one way (round|around)$/.test(m[0]); if (back && !now) return { no: P.some((r) => mateOf(r, P)) ? `${nm} is a divided road with a side for each direction, so there is no direction to turn round.` : `${nm} is not one-way, so there is no direction to turn round.` }; if (!back && now) return { had: `${nm} is one-way already.` }; return { ops: oneWay(P, back ? now < 0 : P[0].f > 0), say: (q) => `${nm}: ${lanesText(q)}` }; }],
  [rx(`(?:${TURN} )?one way(?: street| road)?(?: to| towards?| heading| going| in| direction)* ?(north|south|east|west)(?: ?(east|west))?(?: ?(?:bound|wards?|direction|only))?`), (m, P, nm) => { const to = m[2] ? `${m[1]}-${m[2]}` : m[1], h = headingOf(P), w = WAYS[to], L = Math.hypot(...h); if (!w) return null; const k = L > 1 ? (h[0] * w[0] + h[1] * w[1]) / (L * Math.hypot(...w)) : 0; if (Math.abs(k) < 0.35) return { no: `${nm} runs ${wayOf(-h[0], -h[1])} to ${wayOf(...h)}, so it cannot be one-way to the ${to}.` }; const ops = oneWay(P, k > 0).filter((o) => o.ids.some((id) => { const q = P.find((x) => x.id === id); return !!q.f !== !!o.set.f || !!q.b !== !!o.set.b; })); return ops.length ? { ops, say: `${nm}: one-way, towards the ${wayOf(h[0] * Math.sign(k), h[1] * Math.sign(k))}` } : { had: `${nm} is one-way towards the ${to} already.` }; }],
  [rx(`(?:(?:${TURN}|reclassify|class|classify)(?: as)? )(motorway|trunk|primary|secondary|tertiary|minor|residential|living|service)(?: (?:road|street))?`), (m, P, nm) => { const cls = { minor: 'unclassified', living: 'living_street' }[m[1]] || m[1]; return P.every((r) => r.cls === cls) ? { had: `${nm} is a ${CLASSES[cls].label.toLowerCase()} already.` } : all(P, { cls }); }],
  [rx(`(?:${TURN} )?two way(?: street| road| traffic)?(?: again)?|${OUT} one way(?: system| rule| restriction| street| traffic)?`), (m, P, nm) => { const split = P.some((r) => mateOf(r, P)); if (P.every((r) => (r.f && r.b) || (!r.b && mateOf(r, P)))) return { had: split ? `${nm} goes both ways already, with a side for each.` : `${nm} is two-way already.` }; const ops = twoWay(P).filter((o) => o.ids.some((id) => { const q = P.find((x) => x.id === id); return mateOf(q, P) ? q.b : !(q.f && q.b); })); return { ops, say: (q) => `${nm}: ${lanesText(q)}` }; }],
  [rx(`(?:add|put in|put|build|create)(?: an?| another| some)? ?(\\d+)?(?: more| extra| additional| new| another)* ?lanes?(${EACH})?|(?:(?:give|have|get|make) )?(?:another|an extra|extra|more|(\\d+) (?:more|extra|additional|another)) lanes?(${EACH})?|give a lane(?: more)?(${EACH})?`), (m, P, nm) => ((m[2] || m[4] || m[5]) && single(P, nm, `make ${nm} two way`)) || lanesBy(P, +(m[1] || m[3] || 1), !!(m[2] || m[4] || m[5]) || /^(?:add |give |have )?(?:more |some )+lanes|^add lanes/.test(m[0]), nm)], // “give it 2 lanes” says how many there should be, and is read below
  [rx(`(?:close|shut|remove|take away|take out|take|drop|cut|lose|delete|get rid of)(?: off| out)?(?: an?)? ?(\\d+)?(?: of)? ?lanes?(${EACH})?|(?:(\\d+) )?(?:fewer|less) lanes?(${EACH})?`), (m, P, nm) => ((m[2] || m[4]) && single(P, nm, `make ${nm} two way`)) || (/s$/.test(m[0].replace(new RegExp(EACH + '$'), '')) && !m[1] && !/fewer|less/.test(m[0]) ? { no: 'Say how many lanes to take away.' } : lanesBy(P, -(m[1] || m[3] || 1), !!(m[2] || m[4]) || (!m[3] && /^(fewer|less)/.test(m[0])), nm))],
  [rx(`(?:(?:${WANT}|change|go|reduce|cut|narrow|widen|increase|expand)(?: down| up)?(?: to| into)?(?: a)? )?(?:from \\d+(?: lanes?)? to )?(\\d+) lanes?(?: wide| road| street| in all| in total)?(${EACH})?`), (m, P, nm) => (m[2] && single(P, nm, `make ${nm} two way with ${m[1]} lane${m[1] === '1' ? '' : 's'} each way`)) || lanesTo(P, +m[1], !!m[2], nm, goal(m[0]))],
  [rx('(?:increase|reduce|cut|raise|change|set|bring) (?:number of )?lanes(?: up| down)?(?: from \\d+)? to (\\d+)'), (m, P, nm) => lanesTo(P, +m[1], false, nm, goal(m[0]))],
  [rx('(?:(?:change|go|take|bring|reduce|cut|narrow|widen|increase)(?: down| up)? )?from \\d+ lanes? to (\\d+)'), (m, P, nm) => lanesTo(P, +m[1], false, nm, goal(m[0]))],
  [rx('(?:widen|broaden|make wider|wider)'), (m, P, nm) => lanesBy(P, 1, true, nm)], [rx('(?:narrow|make narrower|narrower)'), (m, P, nm) => lanesBy(P, -1, true, nm)],
  [rx(`(widen|broaden|narrow) by ${N} ?${WIDE}${EACH}`), (m, P, nm, x) => widthTo(P, m[1], true, 2 * metres(m[2], m[3]), nm, x), 'width'],
  [rx(`(widen|broaden|narrow)(?: to| (by))? ${N} ?${WIDE}(?: wide| in all| across)?|(?:make |set )?(?:width )?(?:to |of |at )?${N} ?${WIDE} (?:wide|across|in width)|(?:make |set |change )?width(?: to| of| at)? ${N} ?${WIDE}|(?:make|set|change)(?: to| at)? ${N} ?${WIDE}`), (m, P, nm, x) => widthTo(P, m[1] || '', !!m[2], metres(m[3] || m[5] || m[7] || m[9], m[4] || m[6] || m[8] || m[10]), nm, x), 'width'],
  [rx('(?:make )?(?:lanes (?:wider|broader|narrower)|(?:wider|broader|narrower) lanes)|(?:widen|broaden|narrow) lanes'), () => ({ no: 'Say how wide the lanes should be, in metres.' })],
  [rx(`(?:make )?(wider|broader|narrower) by ${N} ?${WIDE}|(?:make )?(?:by )?${N} ?${WIDE} (wider|broader|narrower)`), (m, P, nm, x) => widthTo(P, (m[1] || m[6]) === 'narrower' ? 'narrow' : 'widen', true, metres(m[2] || m[4], m[3] || m[5]), nm, x), 'width'],
  [rx(`(widen|broaden|increase|raise|narrow|reduce|cut) (?:lanes?|lane widths?)(?: down| up)? to ${N} ?${WIDE}(?: wide)?`), (m, P, nm) => { const to = metres(m[2], m[3]), up = goal(m[1]), far = (r) => (r.laneW - to) * up >= 0, l = P.filter((r) => !far(r)); return l.length ? { ...all(l, { laneW: to }), rest: stays(P.length - l.length, P.length, there) } : { no: `The lanes of ${nm} are ${P[0].laneW} m wide already.` }; }],
  [rx(`(?:make |set |change )?(?:lanes?|lane widths?)(?: to| of| at)? ${N} ?${WIDE}(?: wide)?|${N} ?${WIDE}(?: wide)? lanes`), (m, P) => all(P, { laneW: metres(m[1] || m[3], m[2] || m[4]) })],
  ...Object.entries(NOUN).flatMap(([k, [w, usual, called]]) => [
    [rx(`${OUT}(?: all| any)? ${w}`), (m, P, nm) => (k !== 'foot' && P.every((r) => !r[k]) ? { had: P.some((r) => r[k] == null) ? `Plan knows of no ${called} on ${nm}.` : `${nm} has no ${called}.` } : all(P, { [k]: 0 }))],
    [rx(`(widen|broaden|extend|increase|narrow|reduce) ${w} by ${N} ?${WIDE}|(?:make )?${w} ${N} ?${WIDE} (wider|narrower)|add ${N} ?${WIDE} to ${w}`), (m, P) => { const d = metres(m[2] || m[4] || m[7], m[3] || m[5] || m[8]) * (/^(narrow|reduce)/.test(m[1] || m[6]) ? -1 : 1); return sets(P.map((r) => [r.id, { [k]: Math.max(0, Math.round(((r[k] ?? (k === 'foot' ? 1.5 : 0)) + d) * 100) / 100) }])); }],
    [rx(`(?:${WANT}(?: a)? )?(?:wider|broader|narrower) ${w}|(?:make )?${w} (?:wider|broader|narrower)`), () => ({ no: `Say how wide the ${called} should be, in metres.` })],
    [rx(`(?:(?:${WANT}|widen|broaden|extend|increase|narrow|reduce)(?: a| an| some| new)* )?(?:2 )?(?:${N} ?${WIDE}(?: wide)? )?${w}(?: (?:to|of|at|be|are|is|each))*(?: ${N} ?${WIDE}(?: wide)?)?${EACH}?`), (m, P) => (!m[1] && !m[3] && /^(widen|broaden|extend|increase|narrow|reduce)/.test(m[0]) ? { no: `Say how wide the ${called} should be, in metres.` } : m[1] && m[3] ? { no: 'That gives two widths.' } : all(P, { [k]: m[1] || m[3] ? metres(m[1] || m[3], m[2] || m[4]) : usual }))],
  ]),
  [rx('(?:remove|delete)'), (m, P, nm) => (P.every((r) => r.added) ? { ops: P.map((r) => ({ op: 'remove_street', id: r.id })) } : { no: `${nm} is on the map today. Say “close” to take cars off it.` })],
];
/** “Each way” said of a street that goes one way: nobody can tell whether it should go both ways from then on. One side of a divided road has lanes of its own. */
const single = (P, nm, say) => (P.some((r) => (!r.f || !r.b) && !r.half) ? { no: `${nm} is one-way. Say “${say}” if it should go both ways.` } : null);
/** Lanes more or fewer. each: on both sides; else that many in all, one at a time, where there are fewest (or most). A side keeps one lane, so that a street is not made one-way without a word. */
function lanesBy(P, by, each, nm) {
  const many = crowd(P, nm); if (many) return many; const line = inLine(P), out = [], stuck = [], add = each ? null : shared(P, by, line); for (const r of P) {
    if (add && mateOf(r, P)) { const k = r.f ? 'f' : 'b', v = r[k] + add[line.get(r.id) > 0 ? 0 : 1]; if (v === r[k]) continue; if (v < 1 || v > 6) stuck.push(r); else out.push([r.id, { [k]: v }]); continue; }
    const s = { f: r.f, b: r.b }, along = line.get(r.id) > 0 ? ['f', 'b'] : ['b', 'f'], step = Math.sign(by), left = () => ['f', 'b'].filter((k) => r[k] && s[k] + step >= 1 && s[k] + step <= 6); let ok = true;
    if (each) { for (const k of ['f', 'b']) if (r[k]) s[k] += by; ok = ['f', 'b'].every((k) => !r[k] || (s[k] >= 1 && s[k] <= 6)); } else for (let i = 0; i < Math.abs(by) && ok; i++) { const l = left(); if (!l.length) ok = false; else { const k = l.sort((a, b) => step * (s[a] - s[b]) || step * (along.indexOf(a) - along.indexOf(b)))[0]; s[k] += step; } }
    if (ok) out.push([r.id, s]); else stuck.push(r);
  }
  if (!out.length) { const r = stuck[0]; return { no: by > 0 ? `${nm} would have more than 6 lanes one way.` : mateOf(r, P) ? `${nm} does not have that many lanes to give up.` : full(r) === 1 ? `${nm} has one lane. Close it instead.` : r.f && r.b ? `${nm} has ${r.f === 1 && r.b === 1 ? 'one lane each way' : `${full(r)} lanes`}. To take that away, make it one-way or close it.` : `${nm} does not have that many lanes to give up.` }; }
  return { ...sets(out), lanes: true, rest: stays(stuck.length, P.length, () => 'cannot change'), say: (now) => { const first = now.find((q) => q.id === out[0][0]); return `${nm}: ${lanesText(mateOf(now[0], [first]) ? now : [first, ...now.filter((q) => q !== first)])}`; } };
}
/** Lanes that come to a divided road, or go from it, as [to the side that runs with the first piece, to the other]: one at a time, to the side with fewer. */
function shared(P, by, line) {
  const side = [0, 1].map((i) => P.filter((r) => mateOf(r, P) && line.get(r.id) > 0 === !i)); if (!side[0].length || !side[1].length) return null; const has = side.map((l) => { const L = l.reduce((a, r) => a + lineLength(r.pts), 0); return Math.round(l.reduce((a, r) => a + full(r) * lineLength(r.pts), 0) / (L || 1)); }), add = [0, 0], step = Math.sign(by);
  for (let i = 0; i < Math.abs(by); i++) { const ok = [0, 1].filter((j) => has[j] + add[j] + step >= 1 && has[j] + add[j] + step <= 6); if (!ok.length) return [by, by]; add[ok.sort((a, b) => step * (has[a] + add[a] - has[b] - add[b]) || step * (a - b))[0]] += step; } return add;
}
function lanesTo(P, k, each, nm, more = 0) {
  const many = each ? null : crowd(P, nm); if (many) return many; const line = inLine(P), pair = (r) => mateOf(r, P); if (k < 1 || (each ? k > 6 : k > 12)) return { no: 'A street has 1 to 6 lanes each way.' }; if (!each && k === 1 && P.some((r) => (r.f && r.b) || pair(r))) return { no: `${nm} is two-way, which takes two lanes in Plan. Say “one way” to leave one.` }; if (!each && k > 6 && P.some((r) => (!r.f || !r.b) && !pair(r))) return { no: 'A one-way street has 6 lanes at most.' };
  const up = Math.ceil(k / 2), down = Math.floor(k / 2), L = P.map((r) => [r.id, pair(r) ? { [r.f ? 'f' : 'b']: each ? k : line.get(r.id) > 0 ? up : down } : r.b === 0 ? { f: k } : r.f === 0 ? { b: k } : each ? { f: k, b: k } : line.get(r.id) < 0 ? { f: down, b: up } : { f: up, b: down }]);
  if (P.every((r, i) => Object.entries(L[i][1]).every(([q, v]) => r[q] === v))) return { had: `${nm} has that many lanes already.`, lanes: true };
  // “widen to 4 lanes” never takes a lane away: pieces that have as many or more stay as they are
  const has = (r) => { const m = pair(r); return each ? [r.f, r.b].filter(Boolean) : [full(r) + (m ? full(m) : 0)]; }, far = (r) => !!more && has(r).every((v) => (v - k) * more >= 0); if (P.every(far)) { const n = has(P[0])[0]; return { no: `${nm} has ${n} lane${n === 1 ? '' : 's'}${each ? ' each way' : ''} already.` }; }
  const list = L.filter((_, i) => !far(P[i])), first = list[0][0]; return { ...sets(list), lanes: true, rest: stays(P.length - list.length, P.length, there), say: P.some((r) => r.half && !pair(r)) ? null : (now) => `${nm}: ${lanesText([now.find((q) => q.id === first), ...now.filter((q) => q.id !== first)])}` };
}
/** held(id): what else this request sets on a piece. was: the pieces before it. */
function widthTo(P, verb, by, k, nm, { held = () => ({}), was = P } = {}) {
  const many = crowd(P, nm); if (many) return many; // the two sides of a divided road make up the width together, and share what it gains or loses
  const less = verb === 'narrow', first = new Map(was.map((r) => [r.id, r])), both = (r, l) => { const m = mateOf(r, l); return widthOf(r) + (m ? widthOf(m) : 0); }, num = (v) => +v.toFixed(1), even = P.every((r) => { const m = mateOf(r, P); return !m || mateOf(m, P) === r; });
  const all = P.map((r) => { const old = first.get(r.id), mate = mateOf(r, P), own = widthOf(r), now = both(r, P), before = both(old, was), want = by ? before + (less ? -k : k) : k; return { r, mate, now, before, want, far: !!verb && !by && (less ? before <= k : before >= k), mine: !mate ? want : by ? widthOf(old) + (want - before) / 2 : even ? own + (want - now) / 2 : want / 2 }; });
  if (all.every((q) => q.far)) { const l = all.map((q) => num(q.before)), lo = Math.min(...l), hi = Math.max(...l); return { no: `${nm} is already ${lo === hi ? lo : `${lo} to ${hi}`} m wide.` }; }
  const list = all.filter((q) => !q.far).map((q) => ({ ...q, set: fitTo(q.r, q.mine, held(q.r.id)) })), l = sets(list.filter((q) => q.set && Object.keys(q.set).length).map((q) => [q.r.id, q.set])), now = after(P, l.ops), bad = list.find((q) => !q.set) || (even && list.find((q) => Math.abs(both(now.find((x) => x.id === q.r.id), now) - q.want) > 0.12));
  if (bad) {
    const h = held(bad.r.id), r = bad.r, n = full(r) + (bad.mate ? full(bad.mate) : 0), w = [h.lanes && `${n} lane${n > 1 ? 's' : ''}`, h.laneW && `lanes of ${r.laneW} m`, h.foot && `${r.foot} m footpaths`, h.cycle && r.cycle && `${r.cycle} m cycle tracks`, h.park && r.park && `${r.park} m of parking`].filter(Boolean);
    return { no: w.length ? `${nm} cannot be ${num(bad.want)} m wide with ${w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w.at(-1)}` : w[0]}.` : bad.want < bad.now ? `${nm} cannot be that narrow and still have a lane and footpaths.` : `${nm} cannot be ${num(bad.want)} m wide. The most is 6 lanes each way and 12 m footpaths.` };
  }
  if (!l.ops.length) return { had: `${nm} is ${list.every((q) => Math.abs(q.before - q.want) < 0.05) ? `${num(list[0].want)} m wide already` : `then ${num(list[0].want)} m wide`}.` };
  const id = l.ops[0].ids[0], slim = list.some((q) => q.set.laneW); return { ...l, rest: stays(all.length - list.length, P.length, (m) => `${m ? 'are' : 'is'} that ${less ? 'narrow' : 'wide'} already`), say: (end) => { const s = end.find((q) => q.id === id), t = [s, ...end.filter((q) => q !== s)], mate = mateOf(s, t); return `${nm}: ${num(both(s, t))} m wide${mate ? ' over both sides' : ''}, ${mate ? (full(s) === full(mate) && lanesText(t).endsWith('each way') ? `${full(s)} lane${full(s) > 1 ? 's' : ''} each way` : `${lanesText(t)},`) : `${full(s)} lane${full(s) > 1 ? 's' : ''}`}${slim ? ` of ${s.laneW} m` : ''} and ${s.foot ?? 1.5} m footpaths`; } };
}
const DOWN = /(^| )(reduce|lower|cut|drop|decrease|slow|slower|down|less)( |$)/, UP = /(^| )(raise|increase|up|faster|higher|more)( |$)/, SPEAK = new Set('a an set make change put limit cap keep reduce lower cut drop decrease slow raise increase down up speed to of at by new maximum max zone slower faster higher less more have give into'.split(' '));
/** "30 km/h zone", "lower the speed by 10", "speed limit 25 mph". Null when the words are about something else. miles: the limits on this map are in miles, so a bare number is too. */
function speedTo(r, P, nm, miles = false) {
  const m = r.replace(/ ?from \d+(?: km h| mph)?(?= to )/, '').match(/^(.*?) ?(\d+(?:\.\d+)?) ?(km h|kmh|kph|kmph|km|mph|miles (?:an|per) hour|percent)?( .*)?$/); if (!m) return null; const [, pre, v, unit = '', post = ''] = m, rest = tidy(`${pre} ${post}`), w = rest.split(' ').filter(Boolean); if (!w.every((q) => SPEAK.has(q)) || !(/^(k|mi|mp)/.test(unit) || (!unit && w.length && v >= 10 && v <= 120 && v % 5 === 0 && w.every((q) => /^(make|set|change|put|limit|to|at|of)$/.test(q))) || w.some((q) => /^(speed|zone|limit|slow|slower|faster)$/.test(q)))) return null;
  const down = DOWN.test(rest), up = UP.test(rest), by = w.includes('by') || /(slower|faster|lower|higher|less|more)$/.test(tidy(post)), bare = miles && !unit, k = bare || /^mi|^mp/.test(unit) ? 1.609 : 1; if ((by && down === up) || (unit === 'percent' && !by)) return null;
  const to = (r) => Math.round(!by ? v * k : unit === 'percent' ? r.speed * (1 + ((down ? -1 : 1) * v) / 100) : r.speed + (down ? -1 : 1) * v * k); if (P.some((r) => to(r) < 5 || to(r) > 120)) return { no: `That would be ${to(P.find((r) => to(r) < 5 || to(r) > 120))} km/h. Plan takes speed limits from 5 to 120.` };
  const on = `The limit on ${nm.replace(/^The /, 'the ')} is ${P[0].speed} km/h already.`, far = (r) => !by && down !== up && (down ? to(r) >= r.speed : to(r) <= r.speed); if (P.every((r) => to(r) === r.speed)) return { had: on }; if (P.every(far)) return { no: on }; // “raise to 40” never lowers a piece that has 50
  const list = P.filter((r) => !far(r)); return { ...sets(list.map((r) => [r.id, { speed: to(r) }])), rest: [stays(P.length - list.length, P.length, there), bare && `${v} was taken as miles an hour, as on the signs here`].filter(Boolean).join('. ') };
}
const JUNCTION = [
  [rx(`(?:(?:${WANT}|turn|change|convert)(?: into| to| in)?(?: a| an)?(?: new)? )?(?:mini |small )?roundabout|(?:replace|swap|change|turn) ${LIGHTS} (?:with|for|into|to)(?: a)? (?:mini )?roundabout`), () => ({ type: 'roundabout' })],
  [rx(`${OUT} (?:mini )?roundabout`), (m, c) => (c.type === 'roundabout' ? { type: null } : { no: 'There is no new roundabout at this junction to remove.' })],
  [rx(`(?:${WANT}(?: a| some| new| in)* )?${LIGHTS}(?: in| on)?|signali[sz]e|(?:turn|switch) ${LIGHTS} on|(?:replace|swap|change|turn) roundabout (?:with|for|into|to) ${LIGHTS}`), () => ({ type: 'signal' })],
  [rx(`${OUT}(?: all| any)? ${LIGHTS}|(?:(?:turn|switch|take) )?${LIGHTS} (?:off|out|away)`), (m, c) => (c.now && c.now !== 'signal' ? { no: 'There are no signals at this junction.' } : { type: 'priority' })],
  [rx(`(?:(?:${WANT}|turn|change)(?: into| to| in)?(?: a)? )?(?:give way|yield|priority)(?: junction| signs?| lines?)?|(?:replace|swap|change|turn) (?:${LIGHTS}|roundabout) (?:with|for|into|to)(?: a)? (?:give way|yield)(?: signs?)?`), () => ({ type: 'priority' })],
  [rx(`(?:(?:${WANT}|turn|change)(?: into| to| in)?(?: an?)? )?(?:(?:all|4|3|four|three) way (?:stop|give way)|all give way|stop signs)(?: junction| signs?)?`), () => ({ type: 'allway' })],
  [rx(`(?:(?:set|make|change|put)(?: a)? )?(?:signal )?cycle(?: time| length)?(?: of| to| at| is)? ${N}(?: s| sec| secs| seconds?)?|${N} (?:s|sec|seconds?) (?:signal )?cycle`), (m) => ({ cycle: +(m[1] || m[2]) })],
  [rx('(?:(?:run|let|give|have) )?(?:(?:one|1) (?:road|street|approach|side) at a time|each (?:road|street|approach) (?:by itself|its own green))(?: go)?'), () => ({ phasing: 'split' })], [rx('(?:(?:run|let|give|have) )?(?:facing|opposite) (?:roads|streets|approaches|sides)(?: go)?(?: together| at same time)'), () => ({ phasing: 'paired' })],
  [rx('(?:(?:put|set|turn) )?back(?: as| how| to way)?(?: was)?(?: before)?|restore|reset'), () => ({ type: null })],
];
const MAINROAD = rx('(?:(?:make|set|give|let|have|turn into|keep) )?(?:as )?(?:a )?(?:(?:main|major|priority|through) (?:road|street|one)|main|priority|right of way|go(?:es)? first|has priority|has right of way)');
const KIND = { truck: 'trucks?|lorr(?:y|ies)|heavy vehicles', bus: 'bus(?:es)?', two: 'two wheelers?|motorbikes?|motorcycles?|scooters?', auto: 'autos?|auto rickshaws?|rickshaws?' }, MORE = 'more|extra|additional|higher', LESS = 'less|fewer|lower';
/** What holds for the whole area. */
const AREA = [
  [rx('compare(?: all)?(?: options?| them)?(?: (?:with|to|against) today)?'), () => ({ run: 'compare', say: 'Comparing the options.' })],
  [rx('(?:simulate|run|play|start|go)(?: traffic| simulation| drivers| cars)?'), () => ({ run: 'play', say: 'Drivers are on their way.' })], [rx('(?:pause|stop|halt|freeze)(?: simulation| traffic| drivers| cars| clock)?'), () => ({ run: 'pause', say: 'Paused.' })],
  [rx('(?:undo|take back|go back|step back|revert)(?: (?:last|that|change|step|one|it))*'), () => ({ run: 'undo' })], [rx('(?:redo|undo undo)(?: (?:last|that|change|step|one|it))*'), () => ({ run: 'redo' })],
  [rx('(?:(?:show|use|set|switch|change|go|run|simulate|look)(?: to| at)? )?(evening|pm|afternoon|morning|am) (?:peak|rush|peak hour|rush hour|traffic|peak traffic|rush hour traffic|peak hour traffic)'), (m) => ({ ops: [{ op: 'set_traffic', peak: /^(morning|am)$/.test(m[1]) ? 'am' : 'pm' }] })],
  [rx(`(?:(?:add|with|have|give|set|simulate|run|make) )?${N} percent (${MORE}|${LESS}) traffic`), (m, v) => level(v * (1 + ((RegExp(`^(?:${LESS})$`).test(m[2]) ? -1 : 1) * m[1]) / 100))],
  [rx(`(?:add|put on)(?: another)? ${N} percent(?: to| of)?(?: all)? traffic`), (m, v) => level(v * (1 + m[1] / 100))],
  [rx(`(increase|raise|grow|boost|turn up|put up|reduce|lower|cut|decrease|drop|turn down|bring down)(?: all)? traffic(?: level)?(?: (by|to))? ${N} percent|(?:(?:turn|put|bring) )?(?:all )?traffic (up|down)(?: by)? ${N} percent`), (m, v) => { const k = +(m[3] || m[5]) / 100, d = /^(reduce|lower|cut|decrease|drop|turn down|bring down)$/.test(m[1] || '') || m[4] === 'down' ? -1 : 1; return m[2] === 'to' ? (Math.sign(k - v) === d ? level(k) : { no: `All traffic is at ${Math.round(v * 100)} % already.` }) : level(v * (1 + d * k)); }],
  [rx(`(?:(?:set|make|put) )?(?:all )?traffic(?: level)?(?: to| at)? ${N} percent|${N} percent(?: of)?(?: all)? traffic`), (m) => level((m[1] || m[2]) / 100)], [rx('(double|twice|triple|halve|half)(?: as much)?(?: all)? traffic'), (m, v) => level(v * { double: 2, twice: 2, triple: 3, halve: 0.5, half: 0.5 }[m[1]])],
  [rx(`(?:(?:add|with|have|increase|raise|reduce|lower|cut|decrease|drop) ?)?(?:${MORE}|${LESS})? ?(?:all )?traffic`), () => ({ no: 'Say how much, like “20 % more traffic”.' })],
  [rx('(?:(?:make|let|set) )?(?:traffic |cars |drivers )?(?:keeps?|drives?|driving)(?: on)?(?: to)? (left|right)(?: ?hand)?(?: side)?(?: of road)?'), (m) => ({ ops: [{ op: 'set_setting', key: 'left', value: m[1] === 'left' }] })],
  [rx('(?:turn|switch|change|move|put|set)(?: all)? (?:traffic|cars|drivers|driving)(?: over)?(?: on)?(?: to)? (left|right)(?: ?hand)?(?: side)?(?: of road)?'), (m) => ({ ops: [{ op: 'set_setting', key: 'left', value: m[1] === 'left' }] })],
  [rx('(?:(?:use|set|with|have|make) )?(?:mixed|indian|mixed indian) (?:traffic|drivers)'), () => ({ ops: [{ op: 'set_drivers', preset: 'mixed' }] })],
  [rx('(?:(?:use|have|set|make|with) )?(calmer|calm|pushy|pushier|aggressive|more aggressive) (?:drivers|driving)|make drivers (calmer|calm|pushy|pushier|aggressive|more aggressive)'), (m) => ({ ops: [{ op: 'set_drivers', moods: /^calm/.test(m[1] || m[2]) ? { calm: 0.6, usual: 0.35, pushy: 0.05 } : { calm: 0.05, usual: 0.35, pushy: 0.6 } }] })],
  ...Object.entries(KIND).map(([k, w]) => [rx(`${OUT}(?: all| any)? (?:${w})`), () => ({ ops: [{ op: 'set_drivers', mix: { [k]: 0 } }] })]),
];
const level = (v) => (v > 5 ? { no: 'Plan goes up to 500 % of the traffic.' } : { ops: [{ op: 'set_traffic', level: Math.max(0, v) }] });
const SMALL = new Set('a an the to of on in at for with and me my us please it is be this that here there'.split(' ')), KNOWN = new Set([...STREET, ...JUNCTION, ...AREA].flatMap(([re]) => re.source.match(/[a-z]{2,}/g)).concat([...SPEAK], 'km h m mph kmh percent street road junction plot height'.split(' ')));
/** What to say about words that were not understood; null when none of them mean anything to Plan. */
function lostOn(r, named, known = false, plot = false) {
  const w = r.replace(/ ?§\d+/g, '').split(' ').filter((q) => q && !SMALL.has(q)), odd = w.filter((q) => !KNOWN.has(q) && !/^\d/.test(q)); if (/(?:^| )(?:everywhere|all over|all (?:the )?(?:streets|roads)|every (?:street|road)|(?:whole|entire) (?:area|map|district|town|city))(?: |$)/.test(r)) return 'Plan changes the streets you name or tap, not all of them at once.'; if (!plot && /(?:^| )(?:height|setbacks?|coverage|far|fsi|floors?|storeys?)(?: |$)/.test(r)) return 'Tap the plot you mean first.'; if (!named && odd.length === w.filter((q) => !/^\d/.test(q)).length) return null;
  const local = !known && r.match(/(?:^| )(\d+(?:st|nd|rd|th)?(?: \p{L})?|\p{L}{3,}) (?:main|cross|block|layout|phase|stage|sector|nagar|colony)(?: |$)/u); if (local && !KNOWN.has(local[1]) && !SMALL.has(local[1])) return 'No street on this map has that name. Tap the street you mean, then ask again.';
  const street = !known && r.match(/(?:^| )(\p{L}+) (?:road|street|marg|avenue|lane|rd|st|ave|ln)(?: |$)/u); if (street && !/^(new|a|an|to|of|on|one|two|each|every|main|side|whole|bus|cycle|bike|bicycle|extra|another|add|close|remove|more|pedestrian|quiet|quieter|calm|calmer|safe|safer|shared|busy|narrow|wide|wider|play|shopping)$/.test(street[1])) return 'No street on this map has that name. Tap the street you mean, then ask again.';
  if (/(?:^| )(?:add|put|build|place|new|make|open)(?: |$).*(?:^| )(?:stops?|stations?|schools?|hospitals?|clinics?|shops?|markets?)(?: |$)/.test(r)) return 'Plan cannot place that from words. Pick the pin among the tools and tap the spot, or type it in from the List.'; if (/(?:^| )(?:add|build|draw|new|make)(?: |$).*(?:^| )(?:street|road)(?: |$)/.test(r)) return 'Draw a new street with the street tool, or type it in from the List.';
  if (/ (?:one|1|left|right|north|south|east|west) side(?: |$)/.test(' ' + r)) return 'Plan keeps both sides of a street alike.'; return `Plan did not understand “${(odd.length ? odd : [r]).join(' ')}”.`;
}
const JWORD = '(?:junction|crossing|intersection|corner|crossroads)';
/** The junction where two named streets meet: { at } or { no }. */
function meeting(view, a, b) {
  const of = (nm) => view.source.filter((r) => r.name === nm && !r.closed), on = new Set(of(b).flatMap((r) => r.nodes)), pts = []; for (const r of of(a)) r.nodes.forEach((n, i) => { if (on.has(n) && !pts.some((q) => Math.hypot(q.p[0] - r.pts[i][0], q.p[1] - r.pts[i][1]) < 50)) pts.push({ n, p: r.pts[i] }); });
  return pts.length === 1 ? { at: pts[0].n } : { no: pts.length ? `${a} and ${b} meet in ${pts.length} places. Tap the junction you mean, then ask again.` : `${a} and ${b} do not meet on this map.` };
}
/** Words to ops. sel = what is selected: { kind: 'street'|'junction'|'plot'|'building'|'place', ids, at }. Returns { ops, say, run }, { no } when it has to refuse, or null when the words say nothing to it. A sentence is done whole or not at all. */
export function readByRules(text, view, sel = null) {
  text = plainNames(text, view).replace(/(?<![\p{L}\p{N}])(?:g|ground|stilt)(?: floor)?\s*(?:\+|plus)\s*(\d{1,2})(?:\s*(?:floors?|storeys?|stories|levels?|upper floors?))?(?![\p{L}\p{N}]|\s*(?:m|km|lanes?|%))/giu, (_, n) => `${+n + 1} floors`); const no0 = refusal(text, view, sel); if (no0) return { ops: [], no: no0 }; const fail = (why) => ({ ops: [], no: `${why}${NONE}` });
  // plain words, with the streets, the junctions and the numbers marked
  const raw = String(text).replace(/%/g, ' percent ').replace(/\s\/\s/g, ' slash ').replace(/([\s(])[-−](?=\d)/g, '$1 minus ').replace(/[;!?&+]|,(?!\d)|(?<=\p{L}{4})\.\s+(?=\p{L})/gu, ' and '), names = [...new Set(view.source.map((r) => r.name).filter(Boolean))], hits = findStreets(view, text)?.names || [];
  let t = ` ${words(raw)} `.replace(LEAD, ' ').replace(/ with (?:an? )?(?=(?:signal )?cycle (?:time |length )?(?:of |to )?\d|\d+ (?:s|sec|seconds?) (?:signal )?cycle )/, ' and ').replace(/ (?:should|must|needs? to|has to|ought to) (be|become|have|get) /g, (_, w) => (w[0] === 'b' ? ' make ' : ' have ')); hits.forEach((nm) => { const i = names.indexOf(nm); t = t.replaceAll(` ${norm(nm)} `, ` §${i} `); }); t = t.replace(/ both (?=§)/g, ' ').replace(/(§\d+) s /g, '$1 ');
  t = t.replace(new RegExp(` from ${N} ?(?:${WIDE} )?to (?=${N} ?${WIDE} )`, 'g'), ' to '); if (!new RegExp(` ${OUT} `).test(t)) t = t.replace(new RegExp(` with (?:an? )?(?=(?:${N} ?${WIDE} )?(?:wide )?(?:\\d+ |${Object.keys(COUNT).join(' |')} )?(?:lanes?|${NOUN.foot[0]}|${NOUN.cycle[0]}|${NOUN.park[0]}) )`, 'g'), ' and '); // “2 lanes with parking” is two things to do, but “remove a lane with parking” could be either
  t = t.replace(/ (?:make |let )?§(\d+) (?:(?:should|must|has to|needs to|to) )?gives? way to (?:the )?§(\d+) /, ' §$2 main road at junction of §$1 and §$2 ').replace(/ (?:make |let |give )?§(\d+) (?:(?:should|must|to) )?(?:(?:has|have|gets?|with) )?(?:priority|right of way) over (?:the )?§(\d+) /, ' §$1 main road at junction of §$1 and §$2 '); // who goes first, said of two streets
  t = t.replace(/ (?:give|let|make|set|have) (?:the )?§(\d+) (?:the |a )?(?:priority|right of way|(?:main|major|priority) road|(?:go |goes )?first) (?:at|where it meets) (?:the )?§(\d+) /, ' §$1 main road at junction of §$1 and §$2 ').replace(/ (?:traffic circle|rotary) /g, ' roundabout ');
  const cross = [], mark = (m, a, b) => ` ¶${cross.push([names[a], names[b]]) - 1} `; t = t.replace(new RegExp(` (?:(?:at|on|to|of|into|for|in|from) )?(?:the )?${JWORD} (?:of |at |between |where |on )?§(\\d+) (?:and|with|meets|crosses) §(\\d+)(?: meet| cross)? `), mark).replace(new RegExp(` (?:(?:at|on|to|of|for|where|from) )?§(\\d+) (?:and|with|meets|crosses) §(\\d+) (?:meet|cross|${JWORD}) `), mark).replace(/ §(\d+) slash §(\d+) /, mark).replace(/ slash /g, ' ');
  if (new RegExp(` (?:${LIGHTS}|roundabout|give way|stop signs|cycle(?: time)?) `).test(t)) t = t.replace(/ (?:at|where) (?:the )?§(\d+) (?:and|with|meets|crosses) §(\d+)(?: meet| cross)? /, mark);
  const segs = [], carry = { names: [], cross: null, verb: '' }, HALF = /^(?:make|set|change|turn|convert|reduce|lower|raise|increase|cut|limit|cap|give|keep|put)(?: speed(?: limit)?)?(?: down| up)?$/; let verb = '';
  for (const part of t.split(/ (?:and then|and also|and|then|also|plus|but) /)) {
    const g = { names: [], cross: null, sel: false, it: false }; let s = ` ${part.trim()} `;
    for (let m; (m = s.match(/ (?:(on|along|of|in|for|to|at|from) )?(?:the )?(?:whole |entire |whole of |all of )?([§¶])(\d+) /)); ) { if (m[2] === '§') g.names.push(names[+m[3]]); else g.cross = cross[+m[3]]; const lone = (m[1] === 'to' && !/^ (?:please )?(?:add|give|bring|put|apply|build|make)/.test(s)) || (m[1] === 'from' && !verb && !/^ (?:remove|take|delete|drop|clear)/.test(s)); s = s.replace(m[0], lone ? ` ${m[1]} ` : ' '); }
    if (g.names.length > 1) return fail('That names more than one street. Name the ones to change with “and” between them.');
    s = s.replace(/ (?:(?:on|along|of|in|for|to|at|from) )?(?:this|that) side(?: only| of (?:the |this |that )?(?:street|road|it))?(?: only)? /g, () => ((g.sel = g.side = true), ' ')); s = s.replace(/ (?:(?:on|along|of|in|for|to|at|from) )?(?:(?:this|that|the selected|selected) (?:street|road|lane|piece|stretch|junction|crossing|intersection|corner|plot|building|site|one)|the (?:street|road|junction|crossing|intersection|plot|building|site)) /g, () => ((g.sel = true), ' ')).replace(/ here /g, () => ((g.sel = true), ' ')).replace(/ (?:it|this|that) /g, () => ((g.it = true), ' '));
    s = tidy(s.replace(/ (?:the|please|just|now|kindly|again please) /g, ' ').replace(/ the /g, ' ').replace(/ (?:1|one|single) ?way /g, ' one way ').replace(/ oneway /g, ' one way ').replace(/ (?:2|both) way /g, ' two way ').replace(/ twoway /g, ' two way ').replace(/ (one|two|three|four|five|six|seven|eight|nine|ten)(?= (?!way))/g, (_, w) => ` ${COUNT[w]}`)).replace(/ kmph/g, ' kmh').replace(NOUNS, '$1');
    if (g.names.length && segs.length && new RegExp(`^${CARS.slice(3, -1).trim()}$`).test(s)) s = ''; // "close A and B to cars"
    if (!s) { if (segs.length && !carry.names.length) { const p = segs[segs.length - 1]; if (p.names.length && g.names.length) p.names.push(...g.names); else if (g.names.length) p.names = g.names; else if (g.cross) p.cross = g.cross; } else { carry.names.push(...g.names); carry.cross = carry.cross || g.cross; } continue; }
    if (g.names.length && !g.cross && HALF.test(s)) { carry.names.push(...g.names); carry.verb = s; continue; } // “make A and B one way”: the verb waits for the end of the sentence
    const last = segs[segs.length - 1]; if (g.names.length && last?.names.length && /^(?:widen|broaden|narrow|speed(?: limit)?)$/.test(last.r) && /^(?:to|by|at) /.test(s)) { segs.pop(); carry.names.push(...last.names); carry.verb = last.r; }
    if (carry.verb) { if (!new RegExp(`^${WANT}(?: |$)`).test(s)) s = `${carry.verb} ${s}`; carry.verb = ''; }
    if (carry.names.length || carry.cross) { g.names.unshift(...carry.names); g.cross = g.cross || carry.cross; carry.names = []; carry.cross = null; }
    if (g.names.length && /^\d+$/.test(s) && segs.length && speedTo(segs.at(-1).r, [{ speed: 30 }], '')) s = `speed limit ${s}`; // “40 on A and 30 on B”
    const v = s.match(new RegExp(`^${OUT} `)); if (v) verb = v[0]; else if (verb && new RegExp(`^(?:(?:${Object.values(NOUN).map(([w]) => w).join('|')}|${LIGHTS}|roundabout)$|one way|\\d* ?lanes?$)`).test(s)) s = verb + s; else verb = ''; // "remove the parking and the cycle tracks"
    segs.push({ ...g, r: s });
  }
  if (carry.verb && carry.names.length) segs.push({ ...carry, names: carry.names, sel: false, it: false, r: carry.verb });
  if (!segs.length) return hits.length ? fail('Say what should change there.') : null;
  // each part with what it is about: what it names, else what the part before was about, else what is selected
  const live = new Map(view.source.map((r) => [r.id, r])), ops = [], told = [], also = [], push = (l, text = null) => { for (const [i, o] of l.entries()) { ops.push(o); told.push(i && text !== null ? '' : text); if (o.op === 'set_street') for (const id of o.ids || [o.id]) live.set(id, { ...live.get(id), ...o.set, ...('cls' in o.set && !('laneW' in o.set) ? { laneW: CLASSES[o.set.cls].laneW } : {}) }); } }; let run = null, about = null; const plot = [];
  const was = new Map(live), held = new Map(), todo = [], step = (l) => todo.push({ ids: [], go: () => push(l) }); // what is to be done, in the order it was said
  const street = (g, ids, nm) => { // one thing asked of one street. Gives the answer when that ends the matter
    const P = ids.map((id) => live.get(id)), x = { held: (id) => held.get(id) || {}, was: ids.map((id) => was.get(id)) }, a = (g.st ? g.st[1](g.st[0], P, nm, x) : null) || speedTo(g.r, P, nm, view.mph); if (!a) return { out: g.jn ? fail('Tap the junction you mean, or name the two streets that meet there.') : wrong(g.r, true, g.names.length > 0, P) }; if (a.no) return { out: fail(a.no) };
    for (const id of ids) { const h = held.get(id) || {}; if (a.lanes) h.lanes = true; for (const o of a.ops || []) if (o.ids.includes(id)) for (const k of ['laneW', 'foot', 'cycle', 'park']) if (k in o.set) h[k] = true; held.set(id, h); }
    if (a.had) also.push(a.had); else push(a.ops, typeof a.say === 'function' ? () => a.say(ids.map((id) => live.get(id))) : a.say ?? null); if (a.rest) also.push(`${a.rest[0].toUpperCase()}${a.rest.slice(1)}`);
  };
  for (const [i, g] of segs.entries()) {
    const later = segs.slice(i + 1).find((q) => q.names.length || q.cross); let mine = g.cross ? { cross: g.cross } : g.names.length ? { names: g.names } : null;
    if (!mine && !g.sel) { const a = AREA.map(([re, f]) => { const m = g.r.match(re); return m && f(m, view.level ?? 1); }).find(Boolean); if (a && !(sel?.kind === 'street' && /^(no|ban|remove) (cars|traffic)$/.test(g.r))) { if (a.no) return fail(a.no); if (a.ops) step(a.ops); if (a.run) run = a.run; if (a.say) also.push(a.say); continue; } }
    if (!mine && !g.sel) { if (about) mine = about; else if (later && !g.it) { if (sel?.kind === 'street' || sel?.kind === 'junction') return fail('Say which street each change is for.'); mine = later.cross ? { cross: later.cross } : { names: later.names }; } } about = mine || about;
    if (!mine && sel?.kind === 'plot') { plot.push(g.r); continue; }
    if (!mine && (sel?.kind === 'building' || sel?.kind === 'place') && /^(remove|delete|demolish|take out|take away)$/.test(g.r)) { step([{ op: sel.kind === 'building' ? 'remove_building' : 'remove_place', id: sel.ids[0] }]); continue; }
    const on = []; // the streets it is about, each by itself: two that run different ways are not one
    for (const name of g.side ? [] : mine?.names || []) { const pick = named(view, [name], sel); if (pick.no) return fail(pick.no); if (pick.ids.length && !on.some((q) => q.nm === name)) on.push({ nm: name, ids: pick.ids }); }
    if ((!mine || g.side) && sel?.kind === 'street') { const pick = whole(sel.ids, g.side, live); if (pick.no) return fail(pick.no); on.push({ nm: pick.nm, ids: pick.P.map((r) => r.id) }); } else if (g.side) return fail('Tap the side you mean on the map first.');
    const st = STREET.map(([re, f, w]) => [g.r.match(re), f, w]).find(([m]) => m), jn = JUNCTION.map(([re, f]) => [g.r.match(re), f]).find(([m]) => m);
    if (g.names.length === 1 && MAINROAD.test(g.r)) { // the street that goes first where two meet
      const at = g.cross ? meeting(view, ...g.cross) : sel?.kind === 'junction' ? { at: sel.at } : null; if (!at) return fail('Tap the junction where it should go first, or name the street it meets there.'); if (at.no) return fail(at.no);
      const near = new Set(cornersOf(view, view.net, at.at)), r = view.source.find((q) => q.name === g.names[0] && q.nodes.some((n) => near.has(n))); if (!r) return fail(`${g.names[0]} does not come to that junction.`); step([{ op: 'set_junction', at: at.at, main: r.id }]); continue;
    }
    if (on.length) { const own = st && !(jn && !mine && sel?.kind === 'junction') ? st : null; for (const { ids, nm } of on) todo.push({ ids, width: own?.[2] === 'width', go: () => street({ ...g, st: own, jn }, ids, nm) }); continue; }
    const at = mine?.cross ? meeting(view, ...mine.cross) : sel?.kind === 'junction' ? { at: sel.at } : null; if (at?.no) return fail(at.no);
    if (at && jn) { const c = { type: view.control?.[at.at]?.type, now: view.net?.byKey.get(at.at)?.control }, a = jn[1](jn[0], c); if (a.no) return fail(a.no); if (a.type && a.type === c.now && c.type !== 'roundabout') also.push('That is how the junction is already.'); else step([{ op: 'set_junction', at: at.at, ...a }]); continue; }
    if (jn) return fail('Tap the junction you mean, or name the two streets that meet there.'); if (st || speedTo(g.r, [{ speed: 30 }], '')) return fail('Tap the street you mean, or name it.'); return wrong(g.r, hits.length > 0);
  }
  // the width of a street comes after all else that is asked for it, or the rest would change it again
  const meets = (a, b) => a.ids.some((id) => b.ids.includes(id)); if (todo.some((a, i) => a.width && todo.some((b, j) => j > i && b.width && meets(a, b)))) return fail('That gives two widths.');
  for (const t of todo.map((a, i) => ({ a, at: a.width ? Math.max(i, todo.findLastIndex((b) => meets(a, b)) + 0.5) : i })).sort((p, q) => p.at - q.at)) { const end = t.a.go(); if (end) return end.out; }
  function wrong(r, named, known, P = []) { const w = / (?:one|1|left|right|other|north|south|east|west) side(?: |$)/.test(' ' + r) && P.some((q) => q.half) ? 'Tap the side you mean on the map, then say what “this side” should be.' : lostOn(r, named, known, sel?.kind === 'plot'); return w ? fail(w) : null; }
  if (plot.length) { const a = readPlot(plot, view, sel); if (!a) return wrong(plot.join(' '), true); if (a.no) return fail(a.no); push(a.ops); if (a.say) also.push(a.say); }
  if (!ops.length && !run) return fail(also.join(' ')); const one = [], kept = [], place = new Map(view.source.map((r, i) => [r.id, i]));
  for (const [i, o] of ops.entries()) { // what is set on the same pieces, or the same on different ones, is one step, unless it is told in words of its own
    const k = one.length - 1, p = one[k], join = p?.op === 'set_street' && o.op === 'set_street' && p.ids && o.ids && kept[k] === null && told[i] === null;
    if (join && p.ids.join() === o.ids.join()) one[k] = { ...p, set: { ...p.set, ...o.set } }; else if (join && JSON.stringify(p.set) === JSON.stringify(o.set)) one[k] = { ...p, ids: [...new Set([...p.ids, ...o.ids])].sort((a, b) => place.get(a) - place.get(b)) }; else { one.push(o); kept.push(told[i]); }
  }
  const say0 = kept.map((t) => (typeof t === 'function' ? t() : t)), say = sentences([...say0.filter(Boolean), ...also]); return { ops: one, told: say0, also, ...(run ? { run } : {}), ...(say ? { say } : {}) };
}
/** The streets a selection stands for: of a divided road both sides, unless it says “this side”. */
function whole(ids, side, live) {
  const P = ids.map((id) => live.get(id)).filter(Boolean), nm = P[0]?.name || 'The street'; if (side) return { P, nm: `${nm}, this side` }; const on = new Set(ids), more = [...new Set(P.flatMap((r) => r.half?.of || []))].map((id) => live.get(id)).filter((q) => q && !on.has(q.id) && (on.has(q.half?.of[0]) || P.some((r) => r.half?.of[0] === q.id))), len = (l) => l.reduce((a, r) => a + lineLength(r.pts), 0);
  return more.some((q) => len([q]) > 2 * len(P) + 50) ? { no: `The other side of ${nm} is a much longer piece here. Say “this side”, or name the whole street.` } : { P: [...P, ...more], nm };
}
const sentences = (l) => l.map((t) => t.trim()).filter(Boolean).join('. ').replace(/([.!?])\./g, '$1'), MOST = 3;
/** What came of a request, for the line under the prompt: first everything that was done, then what was so already and what comes next. read: readByRules(), log: what applyOps did, a line a step, started: the option it began, if any, fixed: it corrected the map of today. */
export function reply(read, log, started = '', fixed = false) {
  const FIXED = ', corrected on the map', done = [...new Set(read.ops.map((_, i) => read.told?.[i] ?? log[i]).filter(Boolean).map((t) => (t.endsWith(FIXED) ? t.slice(0, -FIXED.length) : t)))], rest = done.length - MOST, l = rest > 0 ? [...done.slice(0, MOST), `And ${rest} more change${rest > 1 ? 's' : ''}`] : done, also = read.also || []; if (!l.length) return sentences(also);
  const out = l.length === 1 && !/[.!?]$/.test(l[0]) ? `${l[0]}${started ? `, in ${started}` : fixed ? FIXED : ''}` : sentences([...l, fixed ? `${l.length > 1 ? 'These are' : 'This is'} corrected on the map` : started ? `${l.length > 1 ? 'These are' : 'This is'} in ${started}` : '']); return also.length || l.length > 1 ? sentences([out, ...also, '']).replace(/([^.!?])$/, '$1.') : out;
}
const USE = [['mixed', 'homes over shops|mixed use|mixed'], ['homes', 'homes|housing|residential|flats|apartments'], ['offices', 'offices?'], ['shops', 'shops|retail|market'], ['school', 'school'], ['park', 'park|garden|green'], ['civic', 'library|public building|hall|clinic']], RATIO = '(?:far|fsi|floor space ratio|floor space index|floor area ratio)', COVER = '(?:site |ground )?coverage', FLOORS = '(?:floors?|storeys?|stories|storied|storeyed|levels?)', HIGH = '(?:max |maximum )?height(?: limit)?', OF = '(?: of| to| at)?';
/** What is asked of the selected plot, phrase by phrase; null when any word is left over. */
function readPlot(parts, view, sel) {
  const id = sel.ids[0], p = { ...PLOT_DEFAULTS, ring: [[0, 0], [100, 0], [100, 100], [0, 100]], ...view.plots?.find((q) => q.id === id) }, set = {}; if (/(?:^| )\d+ (?:more |new |extra )?(?:homes|flats|apartments|houses|units|dwellings)(?: |$)/.test(parts.join(' and '))) return { no: 'Set the floors or the ratio. The card shows how many homes that makes.' }; let t = ` ${parts.join(' and ')} `.replace(/ (?:on|from|at) (?:all|every|each|both) (?:the )?(?:sides?|four sides|edges?) /g, ' '), fl = null, more = ''; if (/^ (remove|delete)(?: plot)? $/.test(t)) return { ops: [{ op: 'remove_plot', id }] };
  const take = (re, f) => { const m = t.match(new RegExp(` ${re}(?= )`)); if (!m) return; t = t.replace(m[0], ' '); f(m); }, up = '(raise|increase|lower|reduce|cut|decrease)', sign = (w) => (/^(raise|increase)$/.test(w) ? 1 : -1), r2 = (v) => Math.round(v * 100) / 100;
  t = t.replace(new RegExp(` ${up} (?=(?:the )?(?:${RATIO}|${COVER}|setbacks?|${HIGH}|${FLOORS}) to )`, 'g'), ' '); take(`${up} ${HIGH} by ${N}(?: ?${WIDE})?`, (m) => { set.maxH = Math.max(3, r2((p.maxH || plotFacts(p).height) + sign(m[1]) * metres(m[2], m[3]))); });
  take(`${up} ${RATIO} by ${N}( percent)?`, (m) => { set.far = r2(m[3] ? p.far * (1 + (sign(m[1]) * m[2]) / 100) : p.far + sign(m[1]) * m[2]); }); take(`${up} ${COVER} by ${N}(?: percent)?`, (m) => { set.cover = r2(p.cover + (sign(m[1]) * m[2]) / (+m[2] > 1 ? 100 : 1)); }); take(`${up} setbacks? by ${N}(?: ?${WIDE})?`, (m) => { set.setback = r2(p.setback + sign(m[1]) * metres(m[2], m[3])); });
  take(`(?:no|remove|without) setbacks?`, () => { set.setback = 0; }); take(`(?:no|remove|without) ${HIGH}`, () => { set.maxH = 0; });
  take(`${RATIO}${OF} ${N}`, (m) => { set.far = +m[1]; }); take(`${N} ${RATIO}`, (m) => { set.far = +m[1]; }); take(`${N}(?: percent)? ${COVER}`, (m) => { set.cover = m[1] > 1 ? m[1] / 100 : +m[1]; }); take(`${COVER}${OF} ${N}(?: percent)?`, (m) => { set.cover = m[1] > 1 ? m[1] / 100 : +m[1]; });
  take(`${N} ?${WIDE} setbacks?`, (m) => { set.setback = metres(m[1], m[2]); }); take(`setbacks?${OF} ${N}(?: ?${WIDE})?`, (m) => { set.setback = metres(m[1], m[2]); }); take(`${HIGH}${OF} ${N}(?: ?${WIDE})?`, (m) => { set.maxH = metres(m[1], m[2]); }); take(`${N} ?${WIDE} (?:${HIGH}|high|tall)`, (m) => { set.maxH = metres(m[1], m[2]); });
  const now = () => plotFacts({ ...p, ...set }).floors; take(`(add|remove|take off|take away|cut|drop) (?:an? |another )?(\\d+)?(?: more| extra)? ?${FLOORS}`, (m) => { fl = Math.max(0, now() + (m[1] === 'add' ? 1 : -1) * (m[2] || 1)); }); take(`(\\d+) (more|extra|fewer|less) ${FLOORS}`, (m) => { fl = Math.max(0, now() + (/^(more|extra)$/.test(m[2]) ? 1 : -1) * m[1]); }); take(`(\\d+) ${FLOORS}(?: high| tall)?`, (m) => { fl = +m[1]; }); take(`${FLOORS}(?: to| at)? (\\d+)`, (m) => { fl = +m[1]; });
  for (const [k, w] of USE) if (!set.use) take(`(?:${w})`, () => { set.use = k; });
  if (tidy(t).split(' ').some((w) => w && !/^(and|a|an|make|set|change|turn|into|to|with|at|of|plot|have|give|use|for|build|be|as|put|up|in|is|building|on|ratio|height|limit)$/.test(w)) || (!Object.keys(set).length && fl == null)) return null; if (fl === 0) return { no: 'That leaves no floors.' };
  if (fl) { // the floors asked for, with the ratio that takes on this plot
    const far = set.far, f = plotFacts({ ...p, ...set, far: 1, maxH: 0 }), need = (fl * f.footprint) / (f.area || 1); set.maxH = Math.round(fl * p.floorH * 100) / 100; if (set.maxH > 400) return { no: `Plan goes up to a height limit of 400 m, which is ${Math.floor(400 / p.floorH)} floors here.` }; if (far == null && need > 25) return { no: `${fl} floors here take a floor space ratio of ${need.toFixed(1)}, and Plan goes up to 25. Ask for less coverage too.` };
    if (far == null && need > 0) set.far = Math.max(0.05, Math.floor(need * 1000) / 1000); const got = plotFacts({ ...p, ...set }).floors; if (need > 0 && got !== fl) more = `A ratio of ${set.far} fills ${got} floor${got === 1 ? '' : 's'} on this plot, not ${fl}. ${fl} floors take ${need.toFixed(2)}.`;
  }
  return { ops: [{ op: 'update_plot', id, set }], ...(more ? { say: more } : {}) };
}
export const HINTS = ['close this street to cars', 'one way', '30 km/h zone', 'roundabout here', '20 % more traffic', 'compare the options'];

export function planPrompt() {
  return `You are the planning copilot inside Alloy Plan, a tool for urban planning on a real map. You change the plan only by returning typed operations; the app checks each one, applies it, and the user can undo it.
UNITS: metres, x east and y north of the middle of the area. Speeds km/h; where the state has speed_signs "mph" a speed the person gives without a unit is in miles an hour, so turn it into km/h and say so. Traffic in vehicles per hour.
Reply with ONE JSON object and nothing else: {"explanation":"one or two plain sentences","ops":[...],"run":"play"|"compare"|null}
OPS:
{"op":"set_street","ids":["w1"],"set":{"f":1,"b":1,"speed":30,"closed":false,"laneW":3.25,"foot":2.5,"cycle":2,"park":0,"cls":"residential"}}  f and b are lanes along and against the drawn direction; one of them 0 = one-way. foot, cycle and park are metres on each side. Any subset of keys. Pieces of one street can be drawn in opposite directions: see "against" in the state. A street with "divided" in the state is one street to the person, drawn as two one-way lines side by side: each id holds its own side only, in f, with b 0. What is asked for the street is for both sides together: 4 lanes is f 2 on the ids of each side, 30 m wide is the two sides added up. To make it one-way turn one side round (f 0, b its lanes). It goes both ways already, and cannot be reversed. Never put lanes both ways on one side of it.
{"op":"add_street","pts":[[x,y],[x,y]],"cls":"${Object.keys(CLASSES).join('|')}","name":"","f":1,"b":1,"speed":40,"over":false}  ends join streets they touch; crossings become junctions unless over is true.
{"op":"remove_street","id":"s1"}  only streets added in this plan. To take cars off an existing street set closed.
{"op":"set_junction","at":"<junction id>","type":"signal|priority|allway|roundabout|null","main":"<street id>|null","cycle":90,"phasing":"paired|split","green":[..]}  main = the street that goes first where there is give way; null lets Plan choose. A divided road and what crosses it are one junction, whichever corner is named. How drivers behave at allway has not been checked against real streets: say so when you use it.
{"op":"add_plot","ring":[[x,y],...],"use":"${Object.keys(USES).join('|')}","far":2,"cover":0.4,"setback":4,"maxH":0,"name":""}  far = floor space ratio (FSI). cover = share of the plot built on. Buildings already standing inside the ring are taken as removed.
{"op":"update_plot","id":"p1","set":{...}} {"op":"remove_plot","id":"p1"} {"op":"remove_building","id":"b1"}
{"op":"add_place","kind":"${Object.keys(PLACES).join('|')}","x":0,"y":0,"name":""} {"op":"remove_place","id":"k1"}
{"op":"set_traffic","level":1.2,"peak":"am|pm"} (level scales all traffic, counted or not; 1 is today; counts themselves are the user's to change) {"op":"set_drivers","preset":"lanes|mixed"} or {"op":"set_drivers","moods":{"calm":0.2,"usual":0.6,"pushy":0.2},"mix":{"car":0.6,"two":0.3,"auto":0.05,"bus":0.02,"truck":0.03},"free":0.5,"informed":0.4}  shares 0 to 1; these hold for every option.
{"op":"add_option","name":""}  a new option copied from the open one. Changes on "Today" start a new option by themselves.
RULES: leave the id out of everything you add; it is given one. Use only ids given in the state below. Never invent a street, a count or a result. If results are given, quote them as simulated, not measured. Say what you assumed. If the request is unclear in a way that matters, return no ops and ask one short question. Things in "locked" may not be changed.
CANNOT: Plan can show the height of the ground (the person has buttons for contours and heights) but cannot shape it. Plan has no rain, drains, groundwater, pipes, bus lanes, public transport lines, zoning of whole districts, land ownership, costs, noise or pollution, and no change that holds for only some hours or some vehicles. For any of these return no ops and say plainly that Plan cannot do it yet. Never do part of a request, or something near it, without saying so. A street’s width is lanes x laneW + 2 x foot + 2 x cycle + 2 x park; each side of a divided road has foot, cycle and park once, at its outer edge, and the width of the road is both sides added up.`;
}
/** What the model is told about the plan: enough to act on, not the whole map. */
export function planState(project, view, net, sel, results) {
  const len = (r) => { let L = 0; for (let i = 1; i < r.pts.length; i++) L += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); return Math.round(L); };
  const by = new Map(), keys = streetKeys(view.source); for (const r of view.source) { const k = (r.name && (keys.get(r.id) || r.name)) || (sel?.ids?.includes(r.id) ? r.id : null); if (!k) continue; const e = by.get(k) || { name: r.name, ids: [], cls: r.cls, m: 0, lanes: [r.f, r.b], speed: r.speed, closed: r.closed || undefined, from: r.pts[0].map(Math.round), to: null }; e.ids.push(r.id); e.m += len(r); e.to = r.pts[r.pts.length - 1].map(Math.round); by.set(k, e); }
  for (const e of by.values()) if (e.ids.length > 1) { const s = inLine(e.ids.map((id) => view.source.find((r) => r.id === id))), l = e.ids.filter((id) => s.get(id) < 0); if (l.length) e.against = l; } // drawn the other way round than the first piece
  for (const e of by.values()) { const P = e.ids.map((id) => view.source.find((r) => r.id === id)), r = P[0], mate = mateOf(r, P), on = new Set(e.against); if (!P.some((q) => mateOf(q, P))) continue; if (mate) e.lanes = [r.f + mate.b, r.b + mate.f]; e.m = Math.round([...carries(P).values()].reduce((a, v) => a + v, 0)); e.divided = { one_side: e.ids.filter((id) => !on.has(id)), other_side: e.ids.filter((id) => on.has(id)) }; }
  const streets = [...by.values()].sort((a, b) => CLASSES[b.cls].rank - CLASSES[a.cls].rank || b.m - a.m).slice(0, 90);
  const junctions = net.junctions.filter((j) => j.control === 'signal' || (sel?.at && j.nodes.includes(sel.at))).slice(0, 60).map((j) => ({ at: j.key, control: j.control, x: Math.round(j.x), y: Math.round(j.y), streets: [...new Set(j.ins.concat(j.outs).map((l) => l.name).filter(Boolean))].slice(0, 4), cycle: j.plan?.cycle, ...(j.main ? { main_road: j.main.name || j.main.id } : {}), ...(j.signs?.length ? { turn_signs: j.signs.map((q) => `${TURNS[q.kind]}${q.from ? ` from ${q.from}` : ''}${q.to ? ` into ${q.to}` : ''}`) } : {}) }));
  return { area: project.name, half_size_m: [Math.round(view.box[2]), Math.round(view.box[3])], keeps_left: view.left, ...(view.mph ? { speed_signs: 'mph' } : {}), option: project.options.find((o) => o.id === project.active)?.name, options: project.options.map((o) => ({ id: o.id, name: o.name, changes: o.ops.length })), traffic: { level: project.traffic.level, peak: project.traffic.peak }, drivers: { mix: project.drivers.mix, moods: project.drivers.moods }, streets, junctions, plots: view.plots.map((p) => ({ id: p.id, name: p.name, use: p.use, far: p.far, cover: p.cover, setback: p.setback, at: p.ring[0].map(Math.round) })), places: view.places.filter((p) => p.added).slice(0, 20), selected: sel, locked: project.locks, results: results || null };
}
