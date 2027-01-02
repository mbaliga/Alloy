// A city pack: one city's map, streets, buildings and boundaries as plain files beside the page (tools/make-city.mjs makes them). With one,
// a region of that city opens with no map server.
const lonX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z), latY = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z); };
const bytes = (b64) => { const s = atob(b64), o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; };
/** Ground files to the shape that OpenStreetMap's servers answer in, so that one reader (readOsm) does for both. */
export function toElements(files) {
  const elements = [], at = new Map(), done = new Set(); let next = 1;
  const node = (x, y) => { const k = x * 4e8 + y; let id = at.get(k); if (!id) { at.set(k, id = next++); elements.push({ type: 'node', id, lat: y / 1e6, lon: x / 1e6 }); } return id; }, walk = (d, from) => { let x = 0, y = 0; const o = []; for (let i = from; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; o.push(node(x, y)); } return o; };
  let own = 1e9; for (const f of files) {
    for (const [id, tags, d] of f.ways) { if (done.has(id)) continue; done.add(id); elements.push({ type: 'way', id, tags, nodes: walk(d, 0) }); }
    for (const b of f.builds) { const t = typeof b[0] === 'object', nodes = walk(b, t ? 1 : 0); if (nodes.length > 2) elements.push({ type: 'way', id: own++, tags: t ? b[0] : { building: 'yes' }, nodes: [...nodes, nodes[0]] }); }
    for (const [tags, x, y] of f.nodes) elements.push({ type: 'node', id: (/^(traffic_signals|stop|give_way)$/.test(tags.highway || '') && at.get(x * 4e8 + y)) || own++, lat: y / 1e6, lon: x / 1e6, tags }); // a light stands on the corner of the street it is for
  }
  return { elements };
}
/** `get(name)` fetches one file of the pack and gives its contents as an object. */
export function openPack(info, get) {
  const kept = new Map(), once = (f) => { let p = kept.get(f); if (!p) kept.set(f, p = get(f).catch((e) => { kept.delete(f); throw e; })); return p; }, cells = new Set(info.cells), T = info.tiles;
  return {
    info, credit: info.credit, minZoom: T.min, maxZoom: T.max, box: info.box,
    holds: ([s, w, n, e]) => w >= info.box[0] && s >= info.box[1] && e <= info.box[2] && n <= info.box[3],
    async tile(z, x, y) { const f = z <= T.low ? 'map-low.json' : `map-${x >> (z - T.split)}-${y >> (z - T.split)}.json`, all = await once(f).catch(() => null), t = all?.[`${z}/${x}/${y}`]; return t ? bytes(t) : null; },
    async streets([s, w, n, e], tell) { const list = []; for (let x = lonX(w, info.cell); x <= lonX(e, info.cell); x++) for (let y = latY(n, info.cell); y <= latY(s, info.cell); y++) if (cells.has(`${x}-${y}`)) list.push(`ground-${x}-${y}.json`); let k = 0; const files = await Promise.all(list.map(async (f) => { const r = await get(f); tell?.(++k / list.length); return r; })); return { ...toElements(files), osm3s: { timestamp_osm_base: info.date } }; },
    async wards() { return (await once('wards.json')).map((q) => { let x = 0, y = 0; const ring = []; for (let i = 0; i < q.ring.length; i += 2) { x += q.ring[i]; y += q.ring[i + 1]; ring.push([y / 1e5, x / 1e5]); } return { name: q.name, kind: q.kind, ring }; }); },
  };
}
