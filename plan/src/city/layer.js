// The city map as a Leaflet layer: Leaflet moves and zooms it, draw.js paints it.
import L from 'leaflet';
import { readTile } from './mvt.js';
import { drawTile, namesIn, LAYERS } from './draw.js';

/** `source.tile(z, x, y)` gives the bytes of a tile, or null where there is none. */
export const CityLayer = L.GridLayer.extend({
  initialize(source, colours, o) { this.source = source; this.colours = colours; this.seen = new Map(); L.GridLayer.prototype.initialize.call(this, { tileSize: 512, zoomOffset: -1, minNativeZoom: source.minZoom + 1, maxNativeZoom: source.maxZoom + 1, minZoom: 3, maxZoom: 19, updateWhenZooming: false, keepBuffer: 1, ...o }); },
  createTile(c, done) {
    const d = Math.min(2, globalThis.devicePixelRatio || 1), el = document.createElement('canvas'), z = c.z - 1, key = `${z}/${c.x}/${c.y}`; el.width = el.height = 512 * d; const n = 2 ** z, x = ((c.x % n) + n) % n; let live = this.seen.get(key);
    if (!live) this.seen.set(key, live = { z, x: c.x, y: c.y, data: null, p: this.source.tile(z, x, c.y).then((b) => { if (!b) return {}; try { return readTile(b, LAYERS); } catch (e) { throw new Error(`${e.message} ${b.length} bytes, ${[...b.slice(0, 16)]}`); } }) });
    live.p.then((T) => { live.data = T; const q = el.getContext('2d'); q.setTransform(d, 0, 0, d, 0, 0); const shown = this._map ? this._map.getZoom() : c.z; drawTile(q, T, 512, Math.max(c.z, Math.min(shown, c.z + (z >= this.source.maxZoom ? 5 : 0.5))), this.colours()); done(null, el); this.fire('drawn', { any: Object.values(T).some((l) => l?.list?.length) }); }, (e) => { this.seen.delete(key); this.fire('missed', { error: e, key }); done(e, el); });
    if (this.seen.size > 160) { const old = this.seen.keys().next().value; if (old !== key) this.seen.delete(old); } return el;
  },
  /** Draws every tile again. Leaflet's own redraw takes the map's zoom as it is, and with a zoom between two whole ones it asks for tiles that do not exist. */
  redraw() { if (this._map) { this._removeAllTiles(); this._resetView(); } return this; },
  /** The names in view, as { text, at: LatLng, ... }, without doubles. */
  names(map) {
    const z = map.getZoom(), tz = Math.max(this.source.minZoom, Math.min(this.source.maxZoom, Math.round(z) - 1)), b = map.getBounds().pad(0.25), out = [], had = new Map(); for (const t of this.seen.values()) { if (t.z !== tz || !t.data) continue; const n = 2 ** t.z; for (const q of namesIn(t.data, z)) { const lon = ((t.x + q.p[0] / q.e) / n) * 360 - 180, m = Math.PI * (1 - (2 * (t.y + q.p[1] / q.e)) / n), at = L.latLng((Math.atan(Math.sinh(m)) * 180) / Math.PI, lon); if (!b.contains(at)) continue; const k = q.kind + q.text, was = had.get(k); if (was && (q.kind !== 'road' || was.some((w) => map.distance(w, at) < 90000 / 2 ** (z - 8)))) continue; (was || had.set(k, []).get(k)).push(at); out.push({ ...q, at, len: q.len ? q.len * 512 * 2 ** (z - 1 - t.z) : 0 }); } }
    return out.sort((a, b2) => a.rank - b2.rank);
  },
});
