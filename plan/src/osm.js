// Reads OpenStreetMap data (Overpass JSON or an .osm file) into Plan's base map. Keeps count of what the map said and what Plan
// had to assume, because OSM often leaves lane counts, speeds and heights out and a planner has to know which is which.
import { NotMap } from './said.js';
import { projector, area, centroid, bounds, dedupe, hyp, inRing } from './geo.js';
import { keepsLeft } from './where.js';
import { twins } from './street.js';

/** The turn signs Plan reads, by their OpenStreetMap name. */
export const TURNS = { no_left_turn: 'No left turn', no_right_turn: 'No right turn', no_straight_on: 'No way straight on', no_u_turn: 'No U-turn', only_left_turn: 'Left turn only', only_right_turn: 'Right turn only', only_straight_on: 'Straight on only' };

/** Road classes: rank (who gives way), lanes per direction, speed in km/h, lane width in m, through traffic at the edge (veh/h per direction on those lanes). The traffic is a guess set by hand, not taken from counts: lane for lane, a larger class always gets more. */
export const CLASSES = {
  motorway: { rank: 8, lanes: 3, speed: 100, laneW: 3.5, flow: 1800, label: 'Motorway' },
  trunk: { rank: 7, lanes: 2, speed: 80, laneW: 3.5, flow: 900, label: 'Trunk road' },
  primary: { rank: 6, lanes: 2, speed: 60, laneW: 3.5, flow: 450, label: 'Primary road' },
  secondary: { rank: 5, lanes: 1, speed: 50, laneW: 3.5, flow: 210, label: 'Secondary road' },
  tertiary: { rank: 4, lanes: 1, speed: 40, laneW: 3.25, flow: 110, label: 'Tertiary road' },
  unclassified: { rank: 3, lanes: 1, speed: 40, laneW: 3.0, flow: 30, label: 'Minor road' },
  residential: { rank: 2, lanes: 1, speed: 30, laneW: 3.0, flow: 15, label: 'Residential street' },
  living_street: { rank: 1, lanes: 1, speed: 15, laneW: 3.0, flow: 4, label: 'Living street' },
  service: { rank: 0, lanes: 1, speed: 15, laneW: 2.75, flow: 0, label: 'Service road' },
};
const LINKS = { motorway_link: 'motorway', trunk_link: 'trunk', primary_link: 'primary', secondary_link: 'secondary', tertiary_link: 'tertiary', road: 'unclassified', busway: null };
/** What kind of street a piece is, in words. A slip road or a ramp is no motorway to whoever reads it. */
export const kindOf = (r) => (r.slip ? (CLASSES[r.cls].rank > 6 ? 'Ramp' : 'Slip road') : CLASSES[r.cls].label);
export const WALKS = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'track', 'corridor']);
export { keepsLeft };

export const ATTRIBUTION = '© OpenStreetMap contributors';

/** Places to walk to, by the tags they carry. The query asks for these and no other shop or amenity, as points and as areas: most schools and hospitals are drawn as areas. */
const SEEK = { amenity: 'school|kindergarten|hospital|clinic|doctors|pharmacy|marketplace|bus_station', shop: 'supermarket|convenience|greengrocer|bakery|general', railway: 'station|halt|tram_stop|subway_entrance' };
const is = Object.fromEntries(Object.entries(SEEK).map(([k, v]) => [k, new RegExp(`^(${v})$`)]));
/** The Overpass query for one box. Asked for only when the user presses the button. */
export function overpassQuery([s, w, n, e]) {
  const b = [s, w, n, e].map((v) => v.toFixed(6)).join(',');
  return `[out:json][timeout:40];(way["highway"](${b});way["building"](${b});relation["building"]["type"="multipolygon"](${b});${['way', 'relation'].map((k) => `${k}["leisure"~"park|garden|pitch|playground"](${b});${k}["landuse"~"grass|forest|cemetery|recreation_ground|reservoir|basin"](${b});${k}["natural"~"water|wood"](${b});`).join('')}way["waterway"~"river|canal|stream"](${b});relation["waterway"="riverbank"](${b});way["natural"="coastline"](${b});relation["type"="restriction"](${b});way["railway"~"rail|subway|light_rail|tram"](${b});${Object.entries(SEEK).map(([k, v]) => `nwr["${k}"~"^(${v})$"](${b});`).join('')}node["highway"="bus_stop"](${b}););(._;>;);out body qt;`;
}

/** .osm XML to the same shape as Overpass JSON. */
export function parseOsmXml(text) {
  if (!/<osm[\s>]/.test(text)) throw new NotMap('This file holds no OpenStreetMap streets.');
  const un = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, d) => String.fromCodePoint(parseInt(d, 16))).replace(/&amp;/g, '&');
  const elements = []; let cur = null, box = null;
  const re = /<(\/?)([a-z]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/gi; let m;
  while ((m = re.exec(text))) {
    const [, close, tag, attrs, self] = m;
    if (close) { if (cur && tag === cur.type) { elements.push(cur); cur = null; } continue; }
    const a = {}; attrs.replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, d, s) => { a[k] = un(d ?? s); });
    if (tag === 'bounds') { const q = ['minlat', 'minlon', 'maxlat', 'maxlon'].map((k) => (a[k] === undefined ? NaN : +a[k])); if (q.every(Number.isFinite) && q[2] > q[0] && q[3] > q[1]) box = box ? { minlat: Math.min(box.minlat, q[0]), minlon: Math.min(box.minlon, q[1]), maxlat: Math.max(box.maxlat, q[2]), maxlon: Math.max(box.maxlon, q[3]) } : { minlat: q[0], minlon: q[1], maxlat: q[2], maxlon: q[3] }; continue; }
    if (tag === 'node' || tag === 'way' || tag === 'relation') {
      cur = { type: tag, id: +a.id };
      if (a.action === 'delete' || a.visible === 'false') { cur = self ? null : { type: tag, id: NaN }; if (self) continue; }
      if (tag === 'node') { cur.lat = +a.lat; cur.lon = +a.lon; } else if (tag === 'way') cur.nodes = []; else cur.members = [];
      if (self) { elements.push(cur); cur = null; }
    } else if (cur && tag === 'nd') cur.nodes.push(+a.ref);
    else if (cur && tag === 'member') cur.members.push({ type: a.type, ref: +a.ref, role: a.role });
    else if (cur && tag === 'tag') (cur.tags = cur.tags || {})[a.k] = a.v;
  }
  return { elements: elements.filter((e) => Number.isFinite(e.id)), ...(box ? { bounds: box } : {}) };
}

/** Reads text the user gave: Overpass JSON or .osm XML. */
export function parseOsmText(text) {
  const t = text.trimStart();
  if (!t) throw new Error('This file is empty.');
  if (t[0] === '{') { let j; try { j = JSON.parse(t); } catch { throw new Error('This file is damaged or cut short, so it cannot be read. Get it again.'); } if (!Array.isArray(j.elements)) throw new NotMap('This file holds no OpenStreetMap streets. Export the area as Overpass JSON or as an .osm file.'); return j; }
  return parseOsmXml(text);
}

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
function speedOf(v) { if (!v) return null; const n = num(v); if (n == null) return /walk/.test(v) ? 7 : null; return /mph/.test(v) ? Math.round(n * 1.609) : n; }
const inMetres = (v) => { const m = /^\s*(\d+(?:[.,]\d+)?)\s*(ft\b|feet|')?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in\b))?/.exec(v ?? ''); return m ? Math.round((m[2] ? +m[1].replace(',', '.') * 0.3048 + (m[3] || 0) * 0.0254 : +m[1].replace(',', '.')) * 100) / 100 || null : null; };
const TRACK = { lane: 1.5, yes: 1.5, opposite_lane: 1.5, track: 2, opposite_track: 2, separate: 2 }, PARKED = { diagonal: 4.5, perpendicular: 5 }, MOST = { foot: 12, cycle: 5, park: 6 }; // metres where the map gives no width; the most that set_street takes
/** What runs beside the lanes of a street, both sides of it together: { foot, cycle, park } in metres. What the tags do not speak of is left out; nought is what they say is not there. one: a one-way street, where a plain cycleway=lane is one lane. */
function besides(t, one) {
  const out = {}, of = (k, s, q = '') => t[`${k}:${s}${q}`] ?? t[`${k}:both${q}`], put = (k, v) => { if (v != null) out[k] = (out[k] || 0) + v; }, none = (v) => /^(no|none|no_parking|no_stopping|fire_lane)$/.test(v);
  for (const s of ['left', 'right']) {
    const wide = (k) => inMetres(of(k, s, ':width') ?? t[`${k}:width`]), walk = of('sidewalk', s) ?? (t.sidewalk === 'left' || t.sidewalk === 'right' ? (t.sidewalk === s ? 'yes' : 'no') : t.sidewalk === 'both' ? 'yes' : t.sidewalk), cycle = of('cycleway', s) ?? (one && s === 'right' && t.cycleway ? 'no' : t.cycleway), park = of('parking', s) ?? of('parking:lane', s), lies = of('parking', s, ':orientation') ?? park;
    put('foot', walk == null ? null : none(walk) ? 0 : /^(yes|separate)$/.test(walk) ? wide('sidewalk') || 1.5 : null); put('cycle', cycle == null ? null : TRACK[cycle] ? wide('cycleway') || TRACK[cycle] : 0); put('park', park == null ? null : none(park) ? 0 : wide('parking') || PARKED[lies] || 2);
  } return out;
}
/** Whether the map says anything of what runs beside the lanes here. */
export const besideTold = (r) => r.foot != null || r.cycle != null || r.park != null;
/** What cars may do: the tag closest to them decides, so motorcar goes before motor_vehicle, that before vehicle, and vehicle before access. */
const carTag = (t) => t.motorcar ?? t.motor_vehicle ?? t.vehicle ?? t.access;
/** Green or water, from the tags of an area. */
const landKind = (t) => (/park|garden|playground|pitch/.test(t.leisure || '') || /grass|forest|cemetery|recreation_ground/.test(t.landuse || '') || t.natural === 'wood' ? 'green' : t.natural === 'water' || /^(reservoir|basin)$/.test(t.landuse || '') || /^(riverbank|dock)$/.test(t.waterway || '') ? 'water' : null), isPark = (t) => (/park|garden|playground/.test(t.leisure || '') ? { park: true } : {});
const NO = new Set(['no', 'private', 'delivery', 'customers', 'agricultural', 'forestry', 'emergency', 'military', 'permit', 'destination_no']);

/** What a car cannot get past where nothing says who may. A gate stands open unless it is locked or the map says who it is for. */
const SHUTS = /^(bollard|block|jersey_barrier|concrete_barrier|cycle_barrier|motorcycle_barrier|planter|log|debris|chain|bus_trap|sump_buster|kissing_gate|stile|turnstile|full-height_turnstile)$/;
const stopsCars = (t) => (/gate$/.test(t.barrier || '') && t.locked === 'yes') || (t.barrier && carTag(t) == null ? SHUTS.test(t.barrier) : NO.has(t.barrier ? carTag(t) : t.motorcar ?? t.motor_vehicle ?? t.vehicle));
/** Lanes for buses only, which the map counts among the lanes of a street: [along, against, in all]. Along and against are 0 where the map does not say which way they go. */
function busLanes(t, one, left) {
  const num0 = (k) => Math.max(0, Math.round(num(t[`lanes:bus${k}`] ?? t[`lanes:psv${k}`]) || 0)), list = (k, q) => (t[k + q] || '').split('|'), marked = (q) => { const own = ['bus:lanes', 'psv:lanes'].map((k) => list(k, q).filter((v) => v === 'designated').length).find((n) => n); return own ?? ['motor_vehicle:lanes', 'vehicle:lanes', 'access:lanes'].map((k) => list(k, q).filter((v, i) => v === 'no' && list('bicycle:lanes', q)[i] !== 'designated').length).find((n) => n) ?? 0; };
  const lane = (side) => +/^(lane|opposite_lane)$/.test(t[`busway:${side}`] ?? t['busway:both'] ?? (one && side === (left ? 'right' : 'left') && t.busway !== 'opposite_lane' ? '' : t.busway) ?? '');
  for (const f of [num0, marked]) { const a = f(':forward'), b = f(':backward'), all = Math.max(a + b, f('')); if (all) return [a, b, all]; } const a = lane(left ? 'left' : 'right'), b = lane(left ? 'right' : 'left'); return [a, b, a + b];
}
/** A building that is one home, whatever its size. A terrace is, where each house is drawn by itself; a whole row in one outline is not. */
const oneHome = (b, ring) => /^(house|detached|semidetached_house|bungalow|cabin|static_caravan|houseboat)$/.test(b) || (b === 'terrace' && Math.abs(area(ring)) < 120);

const USE_TAGS = [ // what the building tag itself says comes first, then what else is written on it
  ['empty', (b, t) => /^(construction|ruins|ruin|abandoned|collapsed|proposed)$/.test(b) || [t.ruins, t.abandoned, t.disused].includes('yes')],
  ['parking', (b, t) => /^(parking|multi-?storey|carpark)$/.test(b) || /^(parking|bicycle_parking|motorcycle_parking)$/.test(t.amenity || '')],
  ['homes', (b) => /^(apartments|residential|house|detached|terrace|dormitory|semidetached_house|bungalow|cabin|farm|annexe|houseboat|static_caravan)$/.test(b)],
  ['shops', (b, t) => /^(retail|supermarket|kiosk|mall|commercial_retail)$/.test(b) || t.shop],
  ['offices', (b) => /^(office|commercial)$/.test(b)],
  ['school', (b) => /^(school|kindergarten|university|college)$/.test(b)],
  ['industry', (b) => /^(industrial|warehouse|manufacture|factory)$/.test(b)],
  ['civic', (b) => /^(hospital|public|civic|government|church|temple|mosque|cathedral|chapel|synagogue|shrine|monastery|religious|train_station|transportation|hotel|stadium|grandstand|sports_hall|sports_centre|pavilion|museum|fire_station)$/.test(b)],
  ['minor', (b) => /^(garage|garages|shed|roof|carport|greenhouse|service|hut|barn|stable|cowshed|sty|farm_auxiliary|toilets|bunker|transformer_tower|water_tower|storage_tank|silo|container|tent|guardhouse|gatehouse)$/.test(b)],
  ['school', (b, t) => /^(school|kindergarten|university|college|language_school|music_school|childcare)$/.test(t.amenity || '')],
  ['civic', (b, t) => /^(hospital|clinic|doctors|place_of_worship|monastery|townhall|courthouse|police|fire_station|library|community_centre|social_facility|theatre|cinema|arts_centre|events_venue|conference_centre|bus_station|public_building|prison|crematorium)$/.test(t.amenity || '') || /^(hotel|hostel|guest_house|motel|museum|gallery|attraction)$/.test(t.tourism || '') || /^(station|halt)$/.test(t.railway || '') || /^(stadium|sports_centre|sports_hall|fitness_centre)$/.test(t.leisure || '') || t.government || t.healthcare],
  ['industry', (b, t) => t.amenity === 'fuel' || t.industrial || /^(works|wastewater_plant|water_works)$/.test(t.man_made || '') || /^(substation|plant|generator)$/.test(t.power || '')],
  ['shops', (b, t) => /^(restaurant|cafe|fast_food|food_court|bar|pub|ice_cream|pharmacy|marketplace)$/.test(t.amenity || '')],
  ['offices', (b, t) => t.office || /^(bank|post_office|bureau_de_change)$/.test(t.amenity || '')],
  ['minor', (b, t) => /^(toilets|shelter|waste_disposal|recycling)$/.test(t.amenity || '') || /^(water_tower|storage_tank|silo|tower|chimney|pumping_station)$/.test(t.man_made || '')],
  ['homes', (b, t) => t.tourism === 'apartment'],
];
const useOf = (b, t) => (USE_TAGS.find(([, f]) => f(b, t)) || ['unknown'])[0];
const PLACE = [
  ['transit', (t) => is.railway.test(t.railway || '') || t.highway === 'bus_stop' || t.amenity === 'bus_station'],
  ['school', (t) => /^(school|kindergarten)$/.test(t.amenity || '')],
  ['health', (t) => /^(hospital|clinic|doctors|pharmacy)$/.test(t.amenity || '')],
  ['food', (t) => is.shop.test(t.shop || '') || t.amenity === 'marketplace'],
];
export const placeKind = (t) => (PLACE.find(([, f]) => f(t)) || [null])[0];

const SPILL = 45; // metres kept beyond a frame that was worked out, so that a street still has room to queue between its last junction and the edge
/**
 * The box a file was asked for, when the file does not say. An answer for a box holds every street and building with a part in it, whole, so its
 * outermost points lie far outside. But each of them reaches into the box, and that pins its four sides down: the box goes at least as far east
 * as where the easternmost one begins. A few may have come along with a sign or an outline from further off, so the very last ones do not count.
 * Returns [west, south, east, north] in degrees, or null where no more than a few streets end outside it, as in a file that is whole by itself.
 */
function frameOf(ways, nodes, bb) {
  const P = projector((bb[1] + bb[3]) / 2, (bb[0] + bb[2]) / 2), B = [], ends = new Map(), use = new Map(); for (const w of ways) { const t = w.tags || {}; if (!t.highway && !(t.building && t.building !== 'no')) continue; const pts = w.nodes.map((id) => nodes.get(id)).filter(Boolean).map((n) => P.to(n.lat, n.lon)); if (!pts.length) continue; B.push(bounds(pts)); if (t.highway && (CLASSES[t.highway] || LINKS[t.highway])) w.nodes.forEach((id, i) => { use.set(id, (use.get(id) || 0) + 1); if (i === 0 || i === w.nodes.length - 1) ends.set(id, nodes.get(id)); }); }
  const skip = Math.min(5, Math.ceil(B.length / 400)) * (B.length > 40), at = (k, dir) => B.map((b) => b[k]).sort((a, b) => dir * (a - b))[skip], F = [at(2, 1), at(3, 1), at(0, -1), at(1, -1)]; if (F[2] - F[0] < 200 || F[3] - F[1] < 200) return null;
  let past = 0; for (const [id, n] of ends) if (n && use.get(id) === 1) { const [x, y] = P.to(n.lat, n.lon); if (x < F[0] - 35 || y < F[1] - 35 || x > F[2] + 35 || y > F[3] + 35) past++; } if (past < 8) return null;
  const O = [...P.to(bb[1], bb[0]), ...P.to(bb[3], bb[2])], [s, w] = P.from(Math.max(O[0], F[0] - SPILL), Math.max(O[1], F[1] - SPILL)), [n, e] = P.from(Math.min(O[2], F[2] + SPILL), Math.min(O[3], F[3] + SPILL)); return [w, s, e, n];
}

/** Overpass JSON to the base map. `box` = [south, west, north, east] keeps the area to the box that was asked for. */
export function readOsm(json, { box = null, name = 'Untitled area', sample = false } = {}) {
  if (/timed out|out of memory|runtime error/i.test(json.remark || '')) throw new Error('The map server was too busy to finish. Try again in a minute, or pick a smaller size.'); // it answers 200 all the same, with nothing or only part of the area
  const nodes = new Map(), ways = new Map(), rels = [];
  for (const e of json.elements) { if (!e || typeof e !== 'object') continue; if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, Array.isArray(e.nodes) ? e : { ...e, nodes: [] }); else if (e.type === 'relation') rels.push({ ...e, members: Array.isArray(e.members) ? e.members.filter((m) => m && typeof m === 'object') : [] }); } // parts that came without their points or members count for nothing
  if (!nodes.size) throw new Error(box ? 'The map has nothing at all here. Pick somewhere else.' : 'This OpenStreetMap file has nothing in it. Export the area again.');
  if (!box && json.bounds) box = [json.bounds.minlat, json.bounds.minlon, json.bounds.maxlat, json.bounds.maxlon];
  let la0, lo0, bb;
  const roadNodes = []; for (const w of ways.values()) if (w.tags?.highway) for (const id of w.nodes) { const n = nodes.get(id); if (n) roadNodes.push([n.lon, n.lat]); }
  if (!roadNodes.length) throw new Error('This area has no streets in it.');
  let frame = null; if (box) bb = [box[1], box[0], box[3], box[2]]; else { bb = bounds(roadNodes); frame = frameOf(ways.values(), nodes, bb); if (frame) bb = frame; }
  lo0 = (bb[0] + bb[2]) / 2; la0 = (bb[1] + bb[3]) / 2;
  const P = projector(la0, lo0), [x0, y0] = P.to(bb[1], bb[0]), [x1, y1] = P.to(bb[3], bb[2]), B = [x0, y0, x1, y1];
  const inside = (p, m = 0) => p[0] >= B[0] - m && p[0] <= B[2] + m && p[1] >= B[1] - m && p[1] <= B[3] + m;
  const pos = new Map(), at = (id) => { let p = pos.get(id); if (!p) { const n = nodes.get(id); if (!n) return null; const q = P.to(n.lat, n.lon); pos.set(id, p = [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]); } return p; };
  const left = keepsLeft(la0, lo0), said = { lanes: 0, speed: 0, height: 0, beside: 0, limits: 0, miles: 0 }, tot = { road: 0, buildings: 0 };
  const roads = [], walks = [], buildings = [], areas = [], places = [], rails = [], grounds = [];

  // the runs of a way that are inside the box (one point past the edge is kept, so a road ends at the edge and not before it)
  const runs = (ids) => {
    const out = []; let run = [];
    for (let i = 0; i < ids.length; i++) {
      const p = at(ids[i]); if (!p) { if (run.length) run[run.length - 1][2] = true; if (run.length > 1) out.push(run); run = []; continue; } // the file stops here: the road goes on outside it
      if (inside(p, 1)) { if (!run.length && i > 0 && at(ids[i - 1]) && !inside(at(ids[i - 1]), 1)) run.push(clip(at(ids[i - 1]), p, ids[i - 1])); run.push([ids[i], p, i > 0 && !at(ids[i - 1])]); }
      else { if (run.length) { run.push(clip(p, at(ids[i - 1]), ids[i])); out.push(run); } else if (i > 0) { const c = across(ids[i - 1], ids[i]); if (c) out.push(c); } run = []; }
    }
    if (run.length > 1) out.push(run);
    return out.filter((r) => r.length > 1);
  };
  // the point where a road crosses the edge of the box
  const clip = (out, inn, id) => {
    let t = 1; const dx = out[0] - inn[0], dy = out[1] - inn[1];
    if (dx > 0) t = Math.min(t, (B[2] + 1 - inn[0]) / dx); if (dx < 0) t = Math.min(t, (B[0] - 1 - inn[0]) / dx);
    if (dy > 0) t = Math.min(t, (B[3] + 1 - inn[1]) / dy); if (dy < 0) t = Math.min(t, (B[1] - 1 - inn[1]) / dy);
    t = Math.max(0.02, Math.min(1, t)); return ['e' + id + ':' + Math.round(inn[0]) + ':' + Math.round(inn[1]), [inn[0] + dx * t, inn[1] + dy * t], true];
  };

  // a piece that comes in over one edge and leaves over another, with no map point in between
  const across = (i, k) => {
    const a = at(i), b = at(k); if (!a || !b) return null; const dx = b[0] - a[0], dy = b[1] - a[1]; let t0 = 0, t1 = 1; for (const [d, lo, hi] of [[dx, B[0] - 1 - a[0], B[2] + 1 - a[0]], [dy, B[1] - 1 - a[1], B[3] + 1 - a[1]]]) { if (Math.abs(d) < 1e-9) { if (lo > 0 || hi < 0) return null; continue; } const [p, q] = d > 0 ? [lo / d, hi / d] : [hi / d, lo / d]; t0 = Math.max(t0, p); t1 = Math.min(t1, q); }
    return (t1 - t0) * Math.hypot(dx, dy) < 2 ? null : [['a', t0], ['b', t1]].map(([s, t]) => ['e' + i + ':' + k + ':' + s, [a[0] + dx * t, a[1] + dy * t], true]);
  };

  const turned = new Set(), aside = new Map(); // points of streets that are drawn against their one way, and turned round here
  for (const w of ways.values()) {
    const t = w.tags || {}; let h = t.highway;
    if (h && t.area !== 'yes') {
      const isLink = h in LINKS; if (isLink) h = LINKS[h];
      if (h && CLASSES[h] && !NO.has(carTag(t)) && !(h === 'service' && /parking_aisle|driveway|emergency_access/.test(t.service || ''))) {
        const C = CLASSES[h], round = t.junction === 'roundabout' || t.junction === 'circular';
        const one = t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || round || (h === 'motorway' && t.oneway !== 'no'), back = t.oneway === '-1';
        const whole = (v) => { const n = num(v); return n == null || n <= 0 ? null : Math.max(1, Math.round(n)); }, given = whole(t.lanes), F0 = whole(t['lanes:forward']), K0 = whole(t['lanes:backward']), all = given ?? (F0 && K0 ? F0 + K0 : null), mid = one || back ? 0 : whole(t['lanes:both_ways']) || 0, rest = all - (given ? mid : 0), bus = all ? busLanes(t, one || back, left) : [0, 0, 0], least = one || back ? 1 : 2, off = Math.min(bus[2], Math.max(0, rest - least)), L = rest - off >= least ? rest - off : all, car = (v, n) => v && Math.max(1, v - (off ? n : 0)), F = car(F0, bus[0]), K = car(K0, bus[1]); let f, b, shared = false; // one side given: the other is what is left
        if (one || back) { f = L || F || K || (isLink ? 1 : C.lanes); b = 0; } else if (L === 1 && !F && !K) { f = b = 1; shared = true; } else if (L) { const half = Math.min(L - 1, Math.max(1, Math.ceil((L + (off ? bus[1] - bus[0] : 0)) / 2))); f = F ?? Math.max(1, K ? L - K : half); b = K ?? Math.max(1, F ? L - F : L - half); } else { f = b = C.lanes; }
        if (back) for (const id of w.nodes) turned.add(id);
        const no = (t.ref || '').split(';')[0].trim().replace(/^([AM]) (?=\d)/, '$1'), ref = C.rank > 3 && !isLink ? no : ''; // “A 2” would be read as part of “a 2 m footpath”
        const sp = speedOf(t.maxspeed), by = besides(t, one || back); if (sp) { said.limits++; if (/mph/.test(t.maxspeed)) said.miles++; } let ids = back ? [...w.nodes].reverse() : w.nodes;
        for (const r of runs(ids)) {
          const pts = r.map((q) => q[1]); let len = 0; for (let i = 1; i < pts.length; i++) len += hyp(pts[i - 1], pts[i]);
          if (len < 0.5) continue;
          tot.road += len; if (L && !shared) said.lanes += len; if (sp) said.speed += len;
          roads.push({ id: 'w' + w.id + (roads.some((q) => q.id === 'w' + w.id) ? '.' + roads.length : ''), cls: h, name: t.name || ref, ...(t.name && no !== t.name && /^\w{1,4}[ -]?\d+\w?$/.test(no) ? { ref: no } : {}), f: Math.min(6, Math.max(1, f)), b: Math.max(0, Math.min(6, b)), speed: Math.min(200, Math.max(5, sp || C.speed)), laneW: shared ? 2.2 : C.laneW, nodes: r.map((q) => String(q[0])), pts, ...(round ? { round: true } : {}), ...(isLink ? { slip: true } : {}), ...(t.bridge && t.bridge !== 'no' ? { bridge: true } : {}), ...(t.tunnel && t.tunnel !== 'no' ? { tunnel: true } : {}), ...(r[0][2] ? { edge0: true } : {}), ...(r[r.length - 1][2] ? { edge1: true } : {}), ...(L && !shared ? {} : { gl: 1 }), ...(shared ? { shared: 1 } : {}), ...(mid ? { mid: 1 } : {}), ...(off ? { busl: off } : {}), ...(t.foot === 'no' || t.motorroad === 'yes' ? { nowalk: 1 } : {}), ...(sp ? {} : { gs: 1 }) }); if (Object.keys(by).length) { aside.set(roads.at(-1), by); said.beside += len; }
        }
      } else if (t.highway && (WALKS.has(t.highway) || CLASSES[h]) && t.foot !== 'no' && !(NO.has(t.access) && !/yes|designated|permissive/.test(t.foot || ''))) for (const r of runs(w.nodes)) walks.push({ nodes: r.map((q) => String(q[0])), pts: r.map((q) => q[1]), kind: t.highway, ...((t.bridge && t.bridge !== 'no') || (t.tunnel && t.tunnel !== 'no') ? { over: 1 } : {}) });
    }
    const ring = w.nodes.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1] ? dedupe(w.nodes.map(at).filter(Boolean)) : null;
    if (t.building && t.building !== 'no' && ring && ring.length > 2) addBuilding('b' + w.id, ring, t);
    else if (ring && ring.length > 2) { if (/^(school|kindergarten|university|college|hospital|place_of_worship)$/.test(t.amenity || '')) grounds.push({ ring, b: bounds(ring), use: useOf('yes', t) }); const k = landKind(t); if (k && inside(centroid(ring), 300)) areas.push({ id: 'a' + w.id, kind: k, ring, name: t.name || '', ...isPark(t) }); }
    else if (t.natural === 'coastline') { for (const r of runs(w.nodes)) areas.push({ id: 'a' + w.id + (areas.some((a) => a.id === 'a' + w.id) ? '.' + areas.length : ''), kind: 'coast', line: r.map((q) => q[1]), name: '' }); } // the sea is to the right of the line, as drawn
    else if (/^(river|canal|stream)$/.test(t.waterway || '')) for (const r of runs(w.nodes)) areas.push({ id: 'a' + w.id, kind: 'stream', line: r.map((q) => q[1]), name: t.name || '' });
    if (/^(rail|subway|light_rail|tram)$/.test(t.railway || '') && t.tunnel !== 'yes') for (const r of runs(w.nodes)) rails.push({ pts: r.map((q) => q[1]), kind: t.railway });
  }
  const halves = twins(roads); for (const [r, by] of aside) for (const k in by) r[k] = Math.min(MOST[k], Math.round((by[k] / (halves.has(r.id) ? 1 : 2)) * 100) / 100); // a street has the same on both sides here, and one side of a divided road has it at its outer edge only
  function addBuilding(id, ring, t) {
    const c = centroid(ring); if (!inside(c)) return;
    if (area(ring) < 0) ring.reverse();
    tot.buildings++;
    const lv = Math.min(200, Math.max(0, num(t['building:levels']) || 0)), ht = Math.min(1000, Math.max(0, num(t.height) || 0)); if (lv || ht) said.height++;
    const use = useOf(t.building, t), levels = lv || (ht ? Math.max(1, Math.round(ht / 3.2)) : use === 'minor' ? 1 : 2);
    buildings.push({ id, ring: ring.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]), levels, h: ht || levels * 3.2, use, ...(use === 'homes' && oneHome(t.building, ring) ? { one: 1 } : {}), ...(t.name ? { name: t.name } : {}), ...(lv || ht ? {} : { gh: 1 }) });
  }
  for (const r of rels) { // multipolygons: buildings by their outer rings, green land and water with the holes in them
    const t = r.tags || {}, k = landKind(t); if (!(t.building && t.building !== 'no') && !(k && t.type !== 'boundary')) continue;
    const of = (inner) => r.members.filter((m) => m.type === 'way' && (m.role === 'inner') === inner), shapes = (inner) => rings(of(inner).map((m) => ways.get(m.ref)?.nodes).filter(Boolean)).map((ids) => dedupe(ids.map(at).filter(Boolean))).filter((q) => q.length > 2), holes = t.building ? [] : shapes(true); let n = 0;
    for (const ring of shapes(false)) {
      if (t.building) { addBuilding('r' + r.id + '.' + buildings.length, ring, t); continue; } const q = bounds(ring); if (q[0] > B[2] + 300 || q[1] > B[3] + 300 || q[2] < B[0] - 300 || q[3] < B[1] - 300) continue;
      const mine = holes.filter((h) => inRing(h[0], ring) || inRing(centroid(h), ring)); areas.push({ id: 'ar' + r.id + (n++ ? '.' + n : ''), kind: k, ring, name: t.name || '', ...isPark(t), ...(mine.length ? { holes: mine } : {}) });
    }
    if (n) for (const m of of(false)) { const i = areas.findIndex((a) => a.id === 'a' + m.ref && a.kind === k); if (i >= 0) areas.splice(i, 1); } // the same land drawn once more on its outer way
  }
  for (const b of buildings) if (b.use === 'unknown' && grounds.length) { const c = centroid(b.ring), g = grounds.find((q) => c[0] > q.b[0] && c[0] < q.b[2] && c[1] > q.b[1] && c[1] < q.b[3] && inRing(c, q.ring)); if (g) b.use = g.use; } // what stands in the grounds of a school or a hospital is part of it
  const signals = [], signs = [], blocks = [], minis = [], onRoads = new Map(); let signsUnread = 0, blocksUnread = 0; for (const r of roads) r.nodes.forEach((n, i) => onRoads.set(n, (onRoads.get(n) || 0) + (i === 0 || i === r.nodes.length - 1 ? 1 : 2)));
  for (const n of nodes.values()) {
    const t = n.tags; if (!t) continue;
    const arms = onRoads.get(String(n.id)) || 0; if (t.highway === 'traffic_signals' && !(/cross|pedest/.test(t.traffic_signals || '') && arms < 3)) signals.push(String(n.id)); // the ones for people crossing, a little way from a junction, do not work the junction
    if (t.highway === 'mini_roundabout' && arms > 2) minis.push(String(n.id));
    if (arms > 1 && stopsCars(t)) { if (arms === 2) blocks.push(String(n.id)); else blocksUnread++; } // on a crossing it does not say which street it shuts
    if (/^(stop|give_way)$/.test(t.highway || '') && onRoads.has(String(n.id))) { // which approach has to stop or give way
      const all = /^(all|[34]way)$/.test(t.stop || '') || t.all_way === 'yes', dir = /^(forward|backward)$/.test(t.direction || '') ? (turned.has(n.id) ? { forward: 'backward', backward: 'forward' }[t.direction] : t.direction) : null;
      if (onRoads.get(String(n.id)) > 2 && !all && t.stop !== 'minor') signsUnread++; else if (t.stop !== 'minor' || all) signs.push({ at: String(n.id), kind: t.highway, ...(all ? { all: true } : {}), ...(dir ? { dir } : {}) });
    }
    const k = placeKind(t); if (k) { const p = at(n.id); if (inside(p)) places.push({ id: 'n' + n.id, kind: k, name: t.name || '', x: p[0], y: p[1] }); }
  }
  const spot = (id, k, t, pts) => { // a place drawn as an area: people get to it from its edge; one that is a point on the map as well is not put in twice
    if (!pts.length) return; const ring = dedupe(pts), p = ring.length > 2 ? centroid(ring) : ring[0], q = bounds(ring), wide = ring.length > 2 && Math.max(q[2] - q[0], q[3] - q[1]) > 60; if (!inside(p)) return;
    if (places.some((o) => o.kind === k && (t.name ? o.name === t.name && hyp([o.x, o.y], p) < 250 : ring.length > 2 && !o.name && inRing([o.x, o.y], ring)))) return; places.push({ id, kind: k, name: t.name || '', x: p[0], y: p[1], ...(wide ? { ring } : {}) });
  };
  for (const w of ways.values()) { const k = w.tags && placeKind(w.tags); if (k) spot('pw' + w.id, k, w.tags, w.nodes.map(at).filter(Boolean)); }
  for (const r of rels) { const k = r.tags && placeKind(r.tags); if (!k) continue; const list = r.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => ways.get(m.ref)?.nodes).filter(Boolean), big = rings(list).map((ids) => ids.map(at).filter(Boolean)).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0]; spot('pr' + r.id, k, r.tags, big || list.flat().map(at).filter(Boolean).slice(0, 1)); }
  // signs that forbid a turn at one point. The ones for some hours or some vehicles, and the ones that run along a third street, are counted and left out
  const turns = []; let unread = 0; const drawn = new Set(roads.map((r) => r.id.replace(/\..*$/, '')));
  for (const r of rels) {
    const t = r.tags || {}; if (t.type !== 'restriction') continue; const of = (role) => r.members.filter((m) => m.role === role), from = of('from'), to = of('to'), via = of('via'), here = (m) => m.type === 'way' && drawn.has('w' + m.ref); if (!from.some(here) || !to.some(here)) continue;
    if (!TURNS[t.restriction] || t.day_on || t.day_off || t.hour_on || t.hour_off || /motorcar|motor_vehicle/.test(t.except || '') || via.length !== 1 || via[0].type !== 'node') { unread++; continue; }
    for (const f of from.filter(here)) for (const o of to.filter(here)) turns.push({ id: `t${r.id}${from.length * to.length > 1 ? '.' + turns.length : ''}`, kind: t.restriction, from: 'w' + f.ref, via: String(via[0].ref), to: 'w' + o.ref }); if (t['restriction:conditional']) unread++;
  }
  for (const a of areas) if (a.park) { const p = centroid(a.ring); if (inside(p)) places.push({ id: 'pk' + a.id, kind: 'park', name: a.name, x: p[0], y: p[1], ring: a.ring }); }
  if (!roads.length) throw new Error('This area has no streets that cars can use.');
  return {
    name, sample, origin: [la0, lo0], earth: 'wgs84', box: B, roads, walks, buildings, areas, places, rails, signals, signs, turns, blocks, minis, left, ...(said.miles > said.limits / 2 ? { mph: true } : {}),
    source: { from: sample ? 'invented' : 'OpenStreetMap', credit: sample ? '' : ATTRIBUTION, licence: sample ? '' : 'ODbL 1.0', date: json.osm3s?.timestamp_osm_base || '' },
    quality: { lanes: tot.road ? said.lanes / tot.road : 0, speed: tot.road ? said.speed / tot.road : 0, beside: tot.road ? said.beside / tot.road : 0, height: tot.buildings ? said.height / tot.buildings : 0, roadKm: tot.road / 1000, buildings: tot.buildings, turnsUnread: unread, signs: signs.length, signsUnread, blocks: blocks.length, blocksUnread, minis: minis.length, ...(frame ? { framed: 1 } : {}) },
  };
}
/** Joins the member ways of a multipolygon into closed rings. */
function rings(list) {
  const out = [], left = list.map((l) => [...l]);
  while (left.length) {
    const r = left.pop(); let grew = true;
    while (grew && r[0] !== r[r.length - 1]) {
      grew = false;
      for (let i = 0; i < left.length; i++) { const s = left[i], e = r[r.length - 1]; if (s[0] === e) r.push(...s.slice(1)); else if (s[s.length - 1] === e) r.push(...s.reverse().slice(1)); else continue; left.splice(i, 1); grew = true; break; }
    }
    if (r[0] === r[r.length - 1] && r.length > 3) out.push(r);
  }
  return out;
}
