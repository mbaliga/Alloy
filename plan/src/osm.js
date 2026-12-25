// Reads OpenStreetMap data (Overpass JSON or an .osm file) into Plan's base map. Keeps count of what the map said and what Plan
// had to assume, because OSM often leaves lane counts, speeds and heights out and a planner has to know which is which.
import { projector, area, centroid, bounds, dedupe, hyp, inRing } from './geo.js';
import { keepsLeft } from './where.js';

/** Road classes: rank (who gives way), lanes per direction, speed in km/h, lane width in m, through traffic at the edge (veh/h per direction). */
export const CLASSES = {
  motorway: { rank: 8, lanes: 3, speed: 100, laneW: 3.5, flow: 1800, label: 'Motorway' },
  trunk: { rank: 7, lanes: 2, speed: 80, laneW: 3.5, flow: 900, label: 'Trunk road' },
  primary: { rank: 6, lanes: 2, speed: 60, laneW: 3.5, flow: 150, label: 'Primary road' },
  secondary: { rank: 5, lanes: 1, speed: 50, laneW: 3.5, flow: 210, label: 'Secondary road' },
  tertiary: { rank: 4, lanes: 1, speed: 40, laneW: 3.25, flow: 110, label: 'Tertiary road' },
  unclassified: { rank: 3, lanes: 1, speed: 40, laneW: 3.0, flow: 30, label: 'Minor road' },
  residential: { rank: 2, lanes: 1, speed: 30, laneW: 3.0, flow: 15, label: 'Residential street' },
  living_street: { rank: 1, lanes: 1, speed: 15, laneW: 3.0, flow: 4, label: 'Living street' },
  service: { rank: 0, lanes: 1, speed: 15, laneW: 2.75, flow: 0, label: 'Service road' },
};
const LINKS = { motorway_link: 'motorway', trunk_link: 'trunk', primary_link: 'primary', secondary_link: 'secondary', tertiary_link: 'tertiary', road: 'unclassified', busway: null };
export const WALKS = new Set(['footway', 'path', 'pedestrian', 'steps', 'cycleway', 'track', 'corridor']);
export { keepsLeft };

export const ATTRIBUTION = '© OpenStreetMap contributors';

/** The Overpass query for one box. Asked for only when the user presses the button. */
export function overpassQuery([s, w, n, e]) {
  const b = [s, w, n, e].map((v) => v.toFixed(6)).join(',');
  return `[out:json][timeout:40];(way["highway"](${b});way["building"](${b});relation["building"]["type"="multipolygon"](${b});${['way', 'relation'].map((k) => `${k}["leisure"~"park|garden|pitch|playground"](${b});${k}["landuse"~"grass|forest|cemetery|recreation_ground"](${b});${k}["natural"~"water|wood"](${b});`).join('')}way["waterway"~"river|canal|stream"](${b});way["railway"~"rail|subway|light_rail|tram"](${b});node["amenity"](${b});node["shop"](${b});node["railway"~"station|tram_stop|subway_entrance"](${b});node["highway"="bus_stop"](${b}););(._;>;);out body qt;`;
}

/** .osm XML to the same shape as Overpass JSON. */
export function parseOsmXml(text) {
  if (!/<osm[\s>]/.test(text)) throw new Error('This is not an OpenStreetMap file: no <osm> element.');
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
  if (t[0] === '{') { const j = JSON.parse(t); if (!Array.isArray(j.elements)) throw new Error('This JSON has no "elements" list. Export the area as Overpass JSON or as an .osm file.'); return j; }
  return parseOsmXml(text);
}

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
function speedOf(v) { if (!v) return null; const n = num(v); if (n == null) return /walk/.test(v) ? 7 : null; return /mph/.test(v) ? Math.round(n * 1.609) : n; }
/** What cars may do: the tag closest to them decides, so motor_vehicle goes before vehicle, and vehicle before access. */
const carTag = (t) => t.motor_vehicle ?? t.vehicle ?? t.access;
/** Green or water, from the tags of an area. */
const landKind = (t) => (/park|garden|playground|pitch/.test(t.leisure || '') || /grass|forest|cemetery|recreation_ground/.test(t.landuse || '') || t.natural === 'wood' ? 'green' : t.natural === 'water' ? 'water' : null), isPark = (t) => (/park|garden|playground/.test(t.leisure || '') ? { park: true } : {});
const NO = new Set(['no', 'private', 'delivery', 'customers', 'agricultural', 'forestry', 'emergency', 'military', 'permit', 'destination_no']);

function useOf(b, t) {
  if (/^(apartments|residential|house|detached|terrace|dormitory|semidetached_house|bungalow)$/.test(b)) return 'homes';
  if (/^(retail|supermarket|kiosk|mall|commercial_retail)$/.test(b) || t.shop) return 'shops';
  if (/^(office|commercial)$/.test(b)) return 'offices';
  if (/^(school|kindergarten|university|college)$/.test(b)) return 'school';
  if (/^(industrial|warehouse|manufacture)$/.test(b)) return 'industry';
  if (/^(hospital|public|civic|government|church|temple|mosque|cathedral|train_station|hotel)$/.test(b)) return 'civic';
  if (/^(garage|garages|shed|roof|carport|greenhouse|service|hut)$/.test(b)) return 'minor';
  return 'unknown';
}
const PLACE = [
  ['transit', (t) => /^(station|tram_stop|subway_entrance|halt)$/.test(t.railway || '') || t.highway === 'bus_stop' || t.amenity === 'bus_station'],
  ['school', (t) => /^(school|kindergarten)$/.test(t.amenity || '')],
  ['health', (t) => /^(hospital|clinic|doctors|pharmacy)$/.test(t.amenity || '')],
  ['food', (t) => /^(supermarket|convenience|greengrocer|bakery|general)$/.test(t.shop || '') || t.amenity === 'marketplace'],
];
export const placeKind = (t) => (PLACE.find(([, f]) => f(t)) || [null])[0];

/** Overpass JSON to the base map. `box` = [south, west, north, east] keeps the area to the box that was asked for. */
export function readOsm(json, { box = null, name = 'Untitled area', sample = false } = {}) {
  if (/timed out|out of memory|runtime error/i.test(json.remark || '')) throw new Error('The map server was too busy to finish. Try again in a minute, or pick a smaller size.'); // it answers 200 all the same, with nothing or only part of the area
  const nodes = new Map(), ways = new Map(), rels = [];
  for (const e of json.elements) if (e.type === 'node') nodes.set(e.id, e); else if (e.type === 'way') ways.set(e.id, e); else rels.push(e);
  if (!nodes.size) throw new Error('This file has no map points in it.');
  if (!box && json.bounds) box = [json.bounds.minlat, json.bounds.minlon, json.bounds.maxlat, json.bounds.maxlon];
  let la0, lo0, bb;
  const roadNodes = []; for (const w of ways.values()) if (w.tags?.highway) for (const id of w.nodes) { const n = nodes.get(id); if (n) roadNodes.push([n.lon, n.lat]); }
  if (!roadNodes.length) throw new Error('This area has no streets in it.');
  if (box) bb = [box[1], box[0], box[3], box[2]]; else bb = bounds(roadNodes);
  lo0 = (bb[0] + bb[2]) / 2; la0 = (bb[1] + bb[3]) / 2;
  const P = projector(la0, lo0), [x0, y0] = P.to(bb[1], bb[0]), [x1, y1] = P.to(bb[3], bb[2]), B = [x0, y0, x1, y1];
  const inside = (p, m = 0) => p[0] >= B[0] - m && p[0] <= B[2] + m && p[1] >= B[1] - m && p[1] <= B[3] + m;
  const pos = new Map(), at = (id) => { let p = pos.get(id); if (!p) { const n = nodes.get(id); if (!n) return null; const q = P.to(n.lat, n.lon); pos.set(id, p = [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100]); } return p; };
  const said = { lanes: 0, speed: 0, height: 0 }, tot = { road: 0, buildings: 0 };
  const roads = [], walks = [], buildings = [], areas = [], places = [], rails = [];

  // the runs of a way that are inside the box (one point past the edge is kept, so a road ends at the edge and not before it)
  const runs = (ids) => {
    const out = []; let run = [];
    for (let i = 0; i < ids.length; i++) {
      const p = at(ids[i]); if (!p) { if (run.length) run[run.length - 1][2] = true; if (run.length > 1) out.push(run); run = []; continue; } // the file stops here: the road goes on outside it
      if (inside(p, 1)) { if (!run.length && i > 0 && at(ids[i - 1]) && !inside(at(ids[i - 1]), 1)) run.push(clip(at(ids[i - 1]), p, ids[i - 1])); run.push([ids[i], p, i > 0 && !at(ids[i - 1])]); }
      else { if (run.length) { run.push(clip(p, at(ids[i - 1]), ids[i])); out.push(run); } run = []; }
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

  for (const w of ways.values()) {
    const t = w.tags || {}; let h = t.highway;
    if (h && t.area !== 'yes') {
      const isLink = h in LINKS; if (isLink) h = LINKS[h];
      if (h && CLASSES[h] && !NO.has(carTag(t)) && !(h === 'service' && /parking_aisle|driveway|emergency_access/.test(t.service || ''))) {
        const C = CLASSES[h], round = t.junction === 'roundabout' || t.junction === 'circular';
        const one = t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || round || (h === 'motorway' && t.oneway !== 'no'), back = t.oneway === '-1';
        const L = num(t.lanes); let f, b, shared = false;
        if (one || back) { f = L || (isLink ? 1 : C.lanes); b = 0; } else if (L === 1 && !t['lanes:forward'] && !t['lanes:backward']) { f = b = 1; shared = true; } else if (L) { f = num(t['lanes:forward']) ?? Math.max(1, Math.ceil(L / 2)); b = num(t['lanes:backward']) ?? Math.max(1, Math.floor(L / 2)); } else { f = b = C.lanes; }
        const sp = speedOf(t.maxspeed); let ids = back ? [...w.nodes].reverse() : w.nodes;
        for (const r of runs(ids)) {
          const pts = r.map((q) => q[1]); let len = 0; for (let i = 1; i < pts.length; i++) len += hyp(pts[i - 1], pts[i]);
          if (len < 0.5) continue;
          tot.road += len; if (L && !shared) said.lanes += len; if (sp) said.speed += len;
          roads.push({ id: 'w' + w.id + (roads.some((q) => q.id === 'w' + w.id) ? '.' + roads.length : ''), cls: h, name: t.name || '', f: Math.min(6, Math.max(1, f)), b: Math.min(6, b), speed: Math.max(5, sp || C.speed), laneW: shared ? 2.2 : C.laneW, nodes: r.map((q) => String(q[0])), pts, ...(round ? { round: true } : {}), ...(isLink ? { slip: true } : {}), ...(t.bridge && t.bridge !== 'no' ? { bridge: true } : {}), ...(t.tunnel && t.tunnel !== 'no' ? { tunnel: true } : {}), ...(r[0][2] ? { edge0: true } : {}), ...(r[r.length - 1][2] ? { edge1: true } : {}), ...(L && !shared ? {} : { gl: 1 }), ...(shared ? { shared: 1 } : {}), ...(t.foot === 'no' || t.motorroad === 'yes' ? { nowalk: 1 } : {}), ...(sp ? {} : { gs: 1 }) });
        }
      } else if (t.highway && (WALKS.has(t.highway) || CLASSES[h]) && t.foot !== 'no' && !(NO.has(t.access) && !/yes|designated|permissive/.test(t.foot || ''))) for (const r of runs(w.nodes)) walks.push({ nodes: r.map((q) => String(q[0])), pts: r.map((q) => q[1]), kind: t.highway });
    }
    const ring = w.nodes.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1] ? dedupe(w.nodes.map(at).filter(Boolean)) : null;
    if (t.building && t.building !== 'no' && ring && ring.length > 2) addBuilding('b' + w.id, ring, t);
    else if (ring && ring.length > 2) { const k = landKind(t); if (k && inside(centroid(ring), 300)) areas.push({ id: 'a' + w.id, kind: k, ring, name: t.name || '', ...isPark(t) }); }
    else if (t.waterway && /river|canal|stream/.test(t.waterway)) for (const r of runs(w.nodes)) areas.push({ id: 'a' + w.id, kind: 'stream', line: r.map((q) => q[1]), name: t.name || '' });
    if (/^(rail|subway|light_rail|tram)$/.test(t.railway || '') && t.tunnel !== 'yes') for (const r of runs(w.nodes)) rails.push({ pts: r.map((q) => q[1]), kind: t.railway });
  }
  function addBuilding(id, ring, t) {
    const c = centroid(ring); if (!inside(c)) return;
    if (area(ring) < 0) ring.reverse();
    tot.buildings++;
    const lv = num(t['building:levels']), ht = num(t.height); if (lv || ht) said.height++;
    const use = useOf(t.building, t), levels = lv || (ht ? Math.max(1, Math.round(ht / 3.2)) : use === 'minor' ? 1 : 2);
    buildings.push({ id, ring: ring.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]), levels, h: ht || levels * 3.2, use, ...(t.name ? { name: t.name } : {}), ...(lv || ht ? {} : { gh: 1 }) });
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
  const signals = [];
  for (const n of nodes.values()) {
    const t = n.tags; if (!t) continue;
    if (t.highway === 'traffic_signals') signals.push(String(n.id));
    const k = placeKind(t); if (k) { const p = at(n.id); if (inside(p)) places.push({ id: 'n' + n.id, kind: k, name: t.name || '', x: p[0], y: p[1] }); }
  }
  for (const w of ways.values()) { const k = w.tags && placeKind(w.tags); if (k) { const pts = w.nodes.map(at).filter(Boolean); if (!pts.length) continue; const p = centroid(dedupe(pts)); if (inside(p)) places.push({ id: 'pw' + w.id, kind: k, name: w.tags.name || '', x: p[0], y: p[1] }); } }
  for (const a of areas) if (a.park) { const p = centroid(a.ring); if (inside(p)) places.push({ id: 'pk' + a.id, kind: 'park', name: a.name, x: p[0], y: p[1], ring: a.ring }); }
  if (!roads.length) throw new Error('This area has no streets that cars can use.');
  return {
    name, sample, origin: [la0, lo0], earth: 'wgs84', box: B, roads, walks, buildings, areas, places, rails, signals, left: keepsLeft(la0, lo0),
    source: { from: sample ? 'invented' : 'OpenStreetMap', credit: sample ? '' : ATTRIBUTION, licence: sample ? '' : 'ODbL 1.0', date: json.osm3s?.timestamp_osm_base || '' },
    quality: { lanes: tot.road ? said.lanes / tot.road : 0, speed: tot.road ? said.speed / tot.road : 0, height: tot.buildings ? said.height / tot.buildings : 0, roadKm: tot.road / 1000, buildings: tot.buildings },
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
