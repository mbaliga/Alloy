// The map: Leaflet does pan, zoom and pinch; Plan draws everything itself from the area's own data, so it needs no map-tile provider.
// Three canvases: the still map, redrawn when the view or the plan changes, the live layer (drivers, lights, selection, drawing), and over
// both the names and the places, so that no car drives over a word.
import L from 'leaflet';
import { place, bez, lightsAt, spanOf } from '../network.js';
import { TYPES } from '../sim.js';
import { needsWidth } from '../checks.js';
import { nearest, inRing, hyp, bounds, cumLength, along, areaRings } from '../geo.js';
import { stretches, placeNames, shiftTo } from './labels.js';

const R = 6378137;
export class PlanMap {
  constructor(el, on) {
    this.el = el; this.on = on; this.data = null; this.o = { overlay: 'speed', walk: null };
    this.map = L.map(el, { zoomControl: false, attributionControl: false, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: true, zoomSnap: 0, zoomDelta: 0.5, wheelDebounceTime: 12, wheelPxPerZoomLevel: 110, minZoom: 12, maxZoom: 22, doubleClickZoom: false, boxZoom: false, tap: false, bounceAtZoomLimits: false });
    this.back = document.createElement('canvas'); this.live = document.createElement('canvas'); this.top = document.createElement('canvas'); for (const c of [this.back, this.live, this.top]) { c.className = 'cv'; el.appendChild(c); }
    this.map.setView([0, 0], 15); this.map.on('move zoom resize viewreset', () => { this.dirty = true; }); this.map.on('moveend', () => on.moved?.());
    new ResizeObserver(() => { this.map.invalidateSize(false); this.size(); }).observe(el); this.size(); this.pointer();
  }
  size() { const d = Math.min(2.5, devicePixelRatio || 1), w = this.el.clientWidth, h = this.el.clientHeight; this.dpr = d; this.w = w; this.h = h; for (const c of [this.back, this.live, this.top]) { c.width = Math.round(w * d); c.height = Math.round(h * d); c.style.width = w + 'px'; c.style.height = h + 'px'; } this.dirty = true; }
  /** metres <-> screen. Straight-line maths is exact enough here: under 0.2 m over a kilometre. */
  tr() { const v = this.data?.view; if (!v) return { k: 1, x: 0, y: 0 }; const p = this.map.latLngToContainerPoint(v.origin), k = (256 * 2 ** this.map.getZoom()) / (2 * Math.PI * R * Math.cos((v.origin[0] * Math.PI) / 180)); const q = this.map.latLngToLayerPoint(v.origin), o = this.map.layerPointToContainerPoint(q); return { k, x: p.x || o.x, y: p.y || o.y }; }
  toScreen(p) { const t = this.tr(); return [t.x + p[0] * t.k, t.y - p[1] * t.k]; }
  toWorld(x, y) { const t = this.tr(); return [(x - t.x) / t.k, -(y - t.y) / t.k]; }
  latlng(p) { const o = this.data.view.origin, m = (R * Math.PI) / 180; return [o[0] + p[1] / m, o[1] + p[0] / (m * Math.cos((o[0] * Math.PI) / 180))]; }
  /** Puts a box in the middle of what the controls leave free. On an upright phone it fills the height there and runs off the sides, or a wide area would be a strip. */
  fit(b = this.data.view.box, pad = this.pad?.() || [40, 90, 40, 130]) {
    const { k, left, top } = fitted(b, pad, this.w, this.h), o = this.data.view.origin, z = Math.log2((k * 2 * Math.PI * R * Math.cos((o[0] * Math.PI) / 180)) / 256); this.map.setView(this.latlng([left + this.w / 2 / k, top - this.h / 2 / k]), Math.max(12, Math.min(22, z)), { animate: false }); this.dirty = true;
  }
  /** Brings a spot into the middle, when it is not well in view. */
  look(p) { this.move(shiftTo(this.toScreen(p), this.pad?.() || [40, 90, 40, 130], this.w, this.h)); this.lent = null; }
  move([x, y]) { if (x || y) this.map.panBy([x, y], { animate: false }); this.dirty = true; }
  /** The same while a card is open, which takes pad from each side: the map remembers how far it went, to go back when the card closes. pts: what the card is about; the part of it that is nearest to the free middle is shown, or the spot that was tapped. */
  lend(pts, pad, tap = null) {
    const c = this.toWorld((pad[0] + this.w - pad[2]) / 2, (pad[1] + this.h - pad[3]) / 2), h = pts.length > 1 ? nearest(pts, ...c) : null, by = shiftTo(this.toScreen(tap || (h ? [h.x, h.y] : pts[0])), pad, this.w, this.h); if (!by[0] && !by[1]) return;
    const was = this.lent?.at === this.spot() ? this.lent.by : [0, 0]; this.move(by); this.lent = { by: [was[0] + by[0], was[1] + by[1]], at: this.spot() };
  }
  /** Back to where the map was before the card, unless the person has moved it since. */
  giveBack() { const q = this.lent; this.lent = null; if (q && q.at === this.spot()) this.move([-q.by[0], -q.by[1]]); }
  spot() { const c = this.map.getCenter(); return `${c.lat.toFixed(7)},${c.lng.toFixed(7)},${this.map.getZoom().toFixed(3)}`; }
  tiles(url, credit) { if (this.tl) { this.tl.remove(); this.tl = null; } if (url) this.tl = L.tileLayer(url, { attribution: credit, maxZoom: 22, maxNativeZoom: 19 }).addTo(this.map); this.dirty = true; }

  set(data) {
    this.data = data; const v = data.view, P = {};
    const poly = (rings) => { const p = new Path2D(); for (const r of rings) { r.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); p.closePath(); } return p; };
    const lines = (ls) => { const p = new Path2D(); for (const l of ls) l.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); return p; };
    P.green = poly(v.areas.filter((a) => a.kind === 'green').flatMap(areaRings)); P.water = poly(v.areas.filter((a) => a.kind === 'water').flatMap(areaRings)); P.stream = lines(v.areas.filter((a) => a.line).map((a) => a.line));
    P.build = poly(v.buildings.filter((b) => b.levels < 5).map((b) => b.ring)); P.tall = poly(v.buildings.filter((b) => b.levels >= 5).map((b) => b.ring)); P.walks = lines(v.walks.map((w) => w.pts)); P.rails = lines(v.rails.map((w) => w.pts));
    P.roads = []; const by = new Map(); for (const r of v.roads) { const w = (r.f + r.b) * r.laneW, side = r.foot ?? (r.cls === 'service' || r.cls === 'motorway' ? 0 : 1.5), key = `${w}|${side + (r.cycle || 0) + (r.park || 0)}|${r.closed ? 1 : 0}|${r.bridge ? 1 : 0}`; const e = by.get(key); if (e) e.push(r.pts); else by.set(key, [r.pts]); }
    for (const [k, l] of by) { const [w, e, closed, br] = k.split('|').map(Number); P.roads.push({ w, e, closed, br, p: lines(l) }); } P.roads.sort((a, b) => a.br - b.br || a.w - b.w);
    const at = new Map((v.blocks || []).map((n) => [n, 0])); P.blocks = lines(at.size ? v.roads.flatMap((r) => r.nodes.flatMap((n, i) => { if (!at.has(n) || at.get(n)) return []; at.set(n, 1); const a = r.pts[i ? i - 1 : 0], b = r.pts[i ? i : 1], l = hyp(a, b) || 1, k = ((r.f + r.b) * r.laneW) / 2 / l, [x, y] = r.pts[i], dx = (b[1] - a[1]) * k, dy = (a[0] - b[0]) * k; return [[[x - dx, y - dy], [x + dx, y + dy]]]; })) : []); this.named = stretches(v.source); P.changed = lines(v.source.filter((r) => v.touched.has(r.id)).map((r) => r.pts)); this.P = P; this.dirty = true;
  }
  colours() { const c = getComputedStyle(document.body), g = (n) => c.getPropertyValue(n).trim(); this.light = document.body.classList.contains('light'); this.c = { ink: g('--ink'), dim: g('--dim'), acc: g('--acc'), warn: g('--warn'), bad: g('--bad'), accRgb: g('--acc-rgb'), inkRgb: g('--ink-rgb'), ground: g('--ground'), build: g('--m-build'), tall: g('--m-tall'), road: g('--m-road'), edge: g('--m-edge'), green: g('--m-green'), water: g('--m-water'), walk: g('--m-walk'), mono: g('--mono') }; this.hatches = {}; this.dirty = true; }
  hatch(kind, col) {
    const key = kind + col; if (this.hatches[key]) return this.hatches[key]; const s = 9 * this.dpr, c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d'); x.strokeStyle = x.fillStyle = col; x.lineWidth = 1.1 * this.dpr; x.beginPath();
    if (kind === 'diagonal' || kind === 'cross') { x.moveTo(-1, s + 1); x.lineTo(s + 1, -1); x.moveTo(-1, 1); x.lineTo(1, -1); x.moveTo(s - 1, s + 1); x.lineTo(s + 1, s - 1); } if (kind === 'cross') { x.moveTo(-1, -1); x.lineTo(s + 1, s + 1); } if (kind === 'vertical' || kind === 'grid') { x.moveTo(s / 2, 0); x.lineTo(s / 2, s); } if (kind === 'horizontal' || kind === 'grid') { x.moveTo(0, s / 2); x.lineTo(s, s / 2); } x.stroke();
    if (kind === 'dots') { x.beginPath(); x.arc(s / 2, s / 2, 1.3 * this.dpr, 0, 7); x.fill(); } if (kind === 'tufts') { x.beginPath(); x.moveTo(s * 0.3, s * 0.7); x.lineTo(s * 0.5, s * 0.3); x.lineTo(s * 0.7, s * 0.7); x.stroke(); }
    return (this.hatches[key] = x.createPattern(c, 'repeat'));
  }

  still() {
    const x = this.back.getContext('2d'), d = this.dpr, C = this.c, v = this.data.view, t = this.tr(), P = this.P, k = t.k, px = 1 / k; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, this.back.width, this.back.height);
    if (!this.tl) { x.fillStyle = C.ground; x.fillRect(0, 0, this.back.width, this.back.height); }
    const world = () => x.setTransform(k * d, 0, 0, -k * d, t.x * d, t.y * d); this.o.ground?.under(x, t, d); const veil = this.o.ground?.shade ? 0.45 : 1; world(); this.used = []; x.lineJoin = x.lineCap = 'round';
    x.globalAlpha = veil; x.fillStyle = C.green; x.fill(P.green); x.fillStyle = C.water; x.fill(P.water); x.strokeStyle = C.water; x.lineWidth = Math.max(3, 1.5 * px); x.stroke(P.stream); x.globalAlpha = 1;
    if (k > 0.35) { x.strokeStyle = C.walk; x.lineWidth = Math.max(1.2, 0.8 * px); x.setLineDash([2.5, 2.5]); x.stroke(P.walks); x.setLineDash([]); }
    x.strokeStyle = C.dim; x.globalAlpha = 0.5; x.lineWidth = Math.max(1, px); x.setLineDash([6, 4]); x.stroke(P.rails); x.setLineDash([]); x.globalAlpha = 1;
    for (const r of P.roads) { x.strokeStyle = C.edge; x.lineWidth = Math.max(r.w + 2 * r.e, 2.2 * px); x.stroke(r.p); }
    for (const r of P.roads) { if (r.closed) continue; x.strokeStyle = C.road; x.lineWidth = Math.max(r.w, 1.3 * px); x.stroke(r.p); }
    if (k > 0.5) { x.lineCap = 'butt'; x.strokeStyle = C.ink; x.lineWidth = Math.max(0.8, 2 * px); x.stroke(P.blocks); x.lineCap = 'round'; } // where cars cannot get past
    for (const q of v.rounds || []) { x.beginPath(); x.arc(q.x, q.y, q.r - 2.5, 0, 7); x.fillStyle = C.ground; x.fill(); x.fillStyle = C.green; x.fill(); x.strokeStyle = C.edge; x.lineWidth = 1; x.stroke(); }
    x.lineCap = 'butt'; for (const r of P.roads) if (r.closed) { x.strokeStyle = C.dim; x.lineWidth = Math.max(r.w * 0.5, 1.5 * px); x.setLineDash([Math.max(0.6, px), Math.max(3.2, 5 * px)]); x.stroke(r.p); x.setLineDash([]); } x.lineCap = 'round';
    if (!this.o.walk) { x.globalAlpha = veil; x.fillStyle = C.build; x.fill(P.build); x.fillStyle = C.tall; x.fill(P.tall); x.globalAlpha = 1; } else this.walkLayer(x, px);
    // lanes and stop lines, once they are big enough to see
    if (k > 2.2) for (const l of this.data.net.links) { x.strokeStyle = C.ink; x.globalAlpha = 0.28; x.lineWidth = 0.13; x.setLineDash([2, 3]); for (let n = 1; n < l.lanes; n++) this.offset(x, l, n * l.laneW); x.setLineDash([]); if (l.twin >= 0 && l.twin > l.i) this.offset(x, l, l.W); x.globalAlpha = 1; }
    for (const [p, f] of this.data.facts) {
      const path = new Path2D(); p.ring.forEach((q, i) => (i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]))); path.closePath(); world(); x.fillStyle = C.ground; x.globalAlpha = 0.75; x.fill(path); x.globalAlpha = 1; x.save(); x.clip(path); x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = this.hatch(this.o.hatch(p.use), p.use === 'park' ? C.acc : C.dim); x.globalAlpha = 0.6; x.fillRect(0, 0, this.back.width, this.back.height); x.restore(); world();
      if (f.ring) { const b = new Path2D(); f.ring.forEach((q, i) => (i ? b.lineTo(q[0], q[1]) : b.moveTo(q[0], q[1]))); b.closePath(); x.fillStyle = C.ground; x.fill(b); x.fillStyle = `rgba(${C.accRgb},.38)`; x.fill(b); x.strokeStyle = C.acc; x.lineWidth = 1.2 * px; x.stroke(b); }
      x.strokeStyle = C.ink; x.lineWidth = 1.4 * px; x.stroke(path);
    }
    if (v.outline) { x.beginPath(); v.outline.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.closePath(); x.strokeStyle = C.dim; x.lineWidth = 1.4 * px; x.setLineDash([2 * px, 6 * px]); x.stroke(); x.setLineDash([]); } // the region that was drawn
    if (!this.o.walk && v.touched.size) { x.strokeStyle = C.acc; x.lineWidth = 2 * px; x.globalAlpha = 0.9; x.setLineDash([7 * px, 5 * px]); x.stroke(P.changed); x.setLineDash([]); x.globalAlpha = 1; }
    x.setTransform(d, 0, 0, d, 0, 0); this.o.ground?.over(x, t, d); if (!this.o.walk) this.arrows(x, t);
    const y = this.top.getContext('2d'); y.setTransform(1, 0, 0, 1, 0, 0); y.clearRect(0, 0, this.top.width, this.top.height); y.setTransform(d, 0, 0, d, 0, 0); this.places(y, t); this.labels(y, t); this.o.ground?.numbers(y, t, this.used);
  }
  /** Which way a one-way street goes: an arrow in the middle of it, and more along a long one. */
  arrows(x, t) {
    if (t.k < 0.5) return; const C = this.c, step = 110; x.strokeStyle = C.ink; x.lineWidth = 1.5; x.globalAlpha = 0.6; x.lineCap = x.lineJoin = 'round'; x.beginPath();
    for (const r of this.data.view.roads) {
      if (r.closed || !!r.f === !!r.b) continue; const c = r._c || (r._c = cumLength(r.pts)), L = c[c.length - 1], n = Math.floor((L * t.k) / step); if (L * t.k < 26) continue; const k = r.f ? 1 : -1, z = Math.max(3.5, Math.min(7, r.laneW * t.k * 0.7)), at = n < 2 ? [L * 0.35] : Array.from({ length: n }, (_, i) => (L * (i + 0.5)) / n);
      for (const s of at) { const p = along(r.pts, c, s), X = t.x + p.x * t.k, Y = t.y - p.y * t.k; if (X < -9 || Y < -9 || X > this.w + 9 || Y > this.h + 9) continue; const u = p.ux * k, v = -p.uy * k; x.moveTo(X - u * z, Y - v * z); x.lineTo(X + u * z, Y + v * z); x.moveTo(X + u * z - (u - v) * z * 0.7, Y + v * z - (v + u) * z * 0.7); x.lineTo(X + u * z, Y + v * z); x.lineTo(X + u * z - (u + v) * z * 0.7, Y + v * z - (v - u) * z * 0.7); }
    }
    x.stroke(); x.globalAlpha = 1;
  }
  offset(x, l, y) { const n = Math.max(1, Math.ceil(l.len / 12)); x.beginPath(); for (let i = 0; i <= n; i++) { const p = place(l, (l.len * i) / n, y, this.data.net.side); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); } x.stroke(); }
  walkLayer(x, px) {
    const w = this.o.walk, g = w.graph, T = w.T, C = this.c, B = [300, 600, 900]; const bands = B.map(() => new Path2D()), far = new Path2D();
    for (const [a, b] of g.lines) { const t = Math.max(T[a], T[b]), p = t <= 300 ? bands[0] : t <= 600 ? bands[1] : t <= 900 ? bands[2] : far; p.moveTo(...g.P[a]); p.lineTo(...g.P[b]); }
    const mid = C.build; for (const b of this.data.view.buildings) { const t = w.time.get(b.id), a = t <= 300 ? 0.85 : t <= 600 ? 0.5 : t <= 900 ? 0.24 : 0; x.beginPath(); b.ring.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.closePath(); x.fillStyle = mid; x.fill(); if (a) { x.fillStyle = `rgba(${C.accRgb},${a})`; x.fill(); } }
    // near is thick and solid, far is thin and dotted, so it reads without the colour
    [[far, 1, [1, 4], 0.35], [bands[2], 1.4, [3, 4], 0.7], [bands[1], 2.2, [9, 4], 0.85], [bands[0], 3.6, [], 1]].forEach(([p, wd, dash, al]) => { x.strokeStyle = C.acc; x.globalAlpha = al; x.lineWidth = wd * px; x.setLineDash(dash.map((q) => q * px)); x.stroke(p); }); x.setLineDash([]); x.globalAlpha = 1;
  }
  labels(x, t) {
    if (t.k < 0.4) return; const C = this.c, size = this.w < 700 ? 11.5 : 12, font = `500 ${size}px ${getComputedStyle(document.body).fontFamily}`; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; if (this.wordsIn !== font) { this.wordsIn = font; this.words = new Map(); } // how wide each name is, measured once
    const width = (s) => { if (!this.words.has(s)) this.words.set(s, x.measureText(s).width); return this.words.get(s); }; x.lineWidth = 4; x.strokeStyle = this.light ? C.road : C.ground; x.fillStyle = C.ink;
    for (const q of placeNames(this.named || [], t, { width, size, w: this.w, h: this.h, used: this.used })) { x.save(); x.translate(q.x, q.y); x.rotate(q.a); x.globalAlpha = 0.9; x.strokeText(q.text, 0, 0); x.globalAlpha = q.closed ? 0.7 : 1; x.fillText(q.text, 0, 0); x.restore(); }
  }
  places(x, t) {
    const C = this.c, G = { transit: 'T', school: 'S', health: '+', food: 'F', park: '' }; if (t.k < 0.4) return; x.font = `600 9px ${C.mono}`; x.textAlign = 'center'; x.textBaseline = 'middle'; const only = this.o.walk?.kind; const used = [];
    for (const p of this.data.view.places) { if (only ? p.kind !== only : t.k < 0.9 && !p.added) continue; if (!G[p.kind] && !only) continue; const sx = t.x + p.x * t.k, sy = t.y - p.y * t.k; if (sx < -9 || sy < -9 || sx > this.w + 9 || sy > this.h + 9 || used.some((u) => Math.hypot(u[0] - sx, u[1] - sy) < 13)) continue; used.push([sx, sy]); this.used.push([sx, sy, 8, 8]); x.beginPath(); x.arc(sx, sy, 7.5, 0, 7); x.fillStyle = only || p.added ? C.acc : C.ground; x.fill(); x.lineWidth = 1.2; x.strokeStyle = only ? C.ground : C.ink; x.stroke(); x.fillStyle = only || p.added ? C.ground : C.ink; x.fillText(G[p.kind] || 'P', sx, sy + 0.5); }
  }

  frame(sim, ahead = 0) {
    if (!this.data || !this.c || !this.w) return; if (this.dirty) { this.dirty = false; this.still(); } const faint = this.o.draw ? '0.35' : ''; if (this.top.style.opacity !== faint) this.top.style.opacity = faint; // the lengths of what is being drawn come first
    const x = this.live.getContext('2d'), d = this.dpr, t = this.tr(), k = t.k, C = this.c, net = this.data.net, side = net.side; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, this.live.width, this.live.height); x.setTransform(k * d, 0, 0, -k * d, t.x * d, t.y * d); x.lineCap = 'round'; x.lineJoin = 'round'; const px = 1 / k;
    if (this.o.shift && !this.o.walk) this.shifts(x, px); else if (sim && !this.o.walk) this.flow(x, net, px, side);
    if (!this.o.walk) this.selection(x, px, net, side);
    if (sim && !this.o.walk) {
      if (k > 0.8) for (const j of net.junctions) if (j.plan) { const st = lightsAt(j, sim.t); for (const l of j.ins) { const s = st.get(l.i)?.st; if (!s) continue; const a = place(l, l.len, 0.2, side), b = place(l, l.len, l.W - 0.2, side); x.beginPath(); if (s === 'r') { x.strokeStyle = C.bad; x.lineWidth = Math.max(0.9, 3 * px); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); } else { x.strokeStyle = s === 'g' ? C.acc : C.warn; x.lineWidth = Math.max(0.4, 1.6 * px); if (s === 'y') x.setLineDash([1, 1]); const e = place(l, Math.max(0, l.len - 5), l.W / 2, side), f = place(l, l.len, l.W / 2, side); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); if (s === 'g') { x.moveTo(e.x, e.y); x.lineTo(f.x, f.y); } } x.stroke(); x.setLineDash([]); } }
      this.drivers(x, sim, k, px, side, ahead);
    }
    x.setTransform(d, 0, 0, d, 0, 0); this.drawing(x, t); this.o.ground?.marks(x, t);
  }
  /** Streets that gain traffic get a whole band, those that lose it a broken one; the width is how much. */
  shifts(x, px) {
    const C = this.c, S = this.o.shift, top = Math.max(1, ...[...S.values()].map((g) => Math.abs(g.diff))); x.lineCap = 'butt'; x.globalAlpha = 0.75;
    for (const r of this.data.view.source) { const g = S.get(r.id); if (!g) continue; const more = g.verdict === 'more'; x.strokeStyle = more ? C.warn : C.acc; x.lineWidth = (4 + 12 * (Math.abs(g.diff) / top)) * px; x.setLineDash(more ? [] : [7 * px, 5 * px]); x.beginPath(); r.pts.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.stroke(); }
    x.setLineDash([]); x.globalAlpha = 1; x.lineCap = 'round';
  }
  /** Slow streets get a broad band beside the lane; free ones a hair line. Width carries it, colour repeats it. */
  flow(x, net, px, side) {
    const mode = this.o.overlay; if (mode === 'none') return; const C = this.c; let top = 1; if (mode === 'volume') for (const l of net.links) top = Math.max(top, l.st?.in || 0);
    for (const l of net.links) { if (!l.st || l.len < 6) continue; let w = 0, col = C.warn, al = 0.6; if (mode === 'speed') { if (l.st.in < 6 || l.st.present < 60) continue; const free = l.speed * l.st.present, r = l.st.dist / free; if (r > 0.6) continue; w = r > 0.4 ? 2.5 : r > 0.22 ? 5 : 8; col = r > 0.22 ? C.warn : C.bad; al = 0.42; } else { const r = (l.st.in || 0) / top; if (r < 0.02) continue; w = 1 + 11 * r; col = C.acc; al = 0.55; } x.strokeStyle = col; x.globalAlpha = al; x.lineWidth = w * px; this.offset(x, l, l.W / 2); } x.globalAlpha = 1;
  }
  drivers(x, sim, k, px, side, ahead) {
    const C = this.c, big = k > 1.1; const slow = this.light ? C.bad : C.bad; const m = [new Path2D(), new Path2D()], stops = new Path2D();
    const b0 = this.toWorld(-20, this.h + 20), b1 = this.toWorld(this.w + 20, -20);
    for (const p of sim.P) { const V = p.veh; if (!V.length) continue; const link = p.conns !== undefined;
      for (const v of V) { const s = Math.min(p.len, v.s + v.v * ahead); let q; if (link) q = place(p, s - v.len / 2, v.y, side); else { const A = v._a || 0, a = place(p.from, p.from.len, v.y, side), b = place(p.to, 0, v.yb, side), u = Math.max(0, Math.min(1, (s - v.len / 2) / p.len)), c = bez(a, b, u), e = bez(a, b, Math.min(1, u + 0.05)), f = bez(a, b, Math.max(0, u - 0.05)), h = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1; q = { x: c[0], y: c[1], ux: (e[0] - f[0]) / h, uy: (e[1] - f[1]) / h }; }
        if (q.x < b0[0] || q.y < b0[1] || q.x > b1[0] || q.y > b1[1]) continue; const L2 = big ? v.len / 2 : Math.max(v.len / 2, 2.7 * px), W2 = big ? v.w / 2 : Math.max(v.w / 2, (v.type === 'two' ? 0.95 : 1.55) * px), pth = m[v.type === 'bus' || v.type === 'truck' ? 1 : 0], ax = q.ux * L2, ay = q.uy * L2, bx = -q.uy * W2, by = q.ux * W2;
        pth.moveTo(q.x - ax + bx, q.y - ay + by); pth.lineTo(q.x + ax * 0.75 + bx, q.y + ay * 0.75 + by); pth.lineTo(q.x + ax + bx * 0.5, q.y + ay + by * 0.5); pth.lineTo(q.x + ax - bx * 0.5, q.y + ay - by * 0.5); pth.lineTo(q.x + ax * 0.75 - bx, q.y + ay * 0.75 - by); pth.lineTo(q.x - ax - bx, q.y - ay - by); pth.closePath();
        if (k > 2 && v.acc < -0.6) { stops.moveTo(q.x - ax + bx * 0.8, q.y - ay + by * 0.8); stops.lineTo(q.x - ax - bx * 0.8, q.y - ay - by * 0.8); } } }
    x.fillStyle = C.ink; x.fill(m[0]); x.fillStyle = C.acc; x.fill(m[1]); if (big) { x.strokeStyle = C.road; x.lineWidth = 0.8 * px; x.stroke(m[0]); x.stroke(m[1]); } x.strokeStyle = slow; x.lineWidth = 0.35; x.stroke(stops);
  }
  selection(x, px, net, side) {
    const s = this.o.sel, C = this.c, v = this.data.view; if (this.o.mark) { x.strokeStyle = C.warn; x.lineWidth = 5 * px; x.globalAlpha = 0.7; for (const id of this.o.mark) { const r = v.source.find((q) => q.id === id), b = r ? null : v.buildings.find((q) => q.id === id) || v.plots.find((q) => q.id === id); const pts = r ? r.pts : b ? [...b.ring, b.ring[0]] : null; if (pts) { x.beginPath(); pts.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.stroke(); } } x.globalAlpha = 1; }
    if (!s) { if (this.o.gates) for (const g of this.o.gates) { x.beginPath(); x.arc(g.x, g.y, 5 * px, 0, 7); x.fillStyle = g.counted ? C.acc : C.ground; x.fill(); x.lineWidth = 1.5 * px; x.strokeStyle = C.acc; x.stroke(); } return; }
    x.strokeStyle = C.acc; const ring = (r) => { x.beginPath(); r.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.closePath(); x.lineWidth = 3 * px; x.stroke(); };
    if (s.kind === 'street') for (const id of s.ids) { for (const r of v.source) if (r.id === id) { x.globalAlpha = 0.3; x.lineWidth = Math.max(needsWidth(r), 9 * px); x.beginPath(); r.pts.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.stroke(); x.globalAlpha = 1; x.lineWidth = 2 * px; x.stroke(); } }
    else if (s.kind === 'junction' || s.kind === 'gate') { x.beginPath(); x.arc(s.x, s.y, Math.max(s.r || 14, 13 * px), 0, 7); x.lineWidth = 2.5 * px; x.stroke(); x.globalAlpha = 0.18; x.fillStyle = C.acc; x.fill(); x.globalAlpha = 1; }
    else if (s.kind === 'plot') { const p = v.plots.find((q) => q.id === s.ids[0]); if (p) { ring(p.ring); for (const q of p.ring) { x.beginPath(); x.arc(q[0], q[1], 6 * px, 0, 7); x.fillStyle = C.ground; x.fill(); x.lineWidth = 2 * px; x.stroke(); } } }
    else if (s.kind === 'building') { const b = v.buildings.find((q) => q.id === s.ids[0]); if (b) ring(b.ring); } else if (s.kind === 'place') { const p = v.places.find((q) => q.id === s.ids[0]); if (p) { x.beginPath(); x.arc(p.x, p.y, 13 * px, 0, 7); x.lineWidth = 2.5 * px; x.stroke(); } }
  }
  drawing(x, t) {
    const D = this.o.draw; if (!D) return; const C = this.c, S = (p) => [t.x + p[0] * t.k, t.y - p[1] * t.k], pts = D.pts.map(S), h = D.hover ? S(D.hover) : null, all = h ? [...pts, h] : pts; if (!all.length) return;
    x.lineWidth = 2.5; x.strokeStyle = C.acc; x.lineJoin = 'round'; x.beginPath(); all.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); if (D.kind === 'plot' && all.length > 2) { x.closePath(); x.fillStyle = `rgba(${C.accRgb},.16)`; x.fill(); } x.stroke();
    pts.forEach((p, i) => { x.beginPath(); x.arc(...p, i === pts.length - 1 ? 7 : 5, 0, 7); x.fillStyle = C.ground; x.fill(); x.lineWidth = 2; x.stroke(); }); if (h && D.snap) { x.beginPath(); x.arc(...h, 10, 0, 7); x.lineWidth = 1.5; x.stroke(); }
    x.font = `600 11px ${C.mono}`; x.textAlign = 'center'; x.fillStyle = C.ink; x.strokeStyle = C.ground; x.lineWidth = 4; const W = h ? [...D.pts, D.hover] : D.pts; for (let i = 1; i < W.length; i++) { const a = S(W[i - 1]), b = S(W[i]); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 46) continue; const s = `${hyp(W[i - 1], W[i]).toFixed(hyp(W[i - 1], W[i]) < 100 ? 1 : 0)} m`, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2 - 10; x.strokeText(s, mx, my); x.fillText(s, mx, my); }
  }

  /** What is under a point, for a finger (wide) or a mouse or pen (narrow). */
  pick(wx, wy, r) {
    const { view: v, net } = this.data; for (const p of v.places) if (p.added && !p.ring && Math.hypot(p.x - wx, p.y - wy) < r) return { kind: 'place', ids: [p.id] };
    for (const p of [...v.plots].reverse()) if (inRing([wx, wy], p.ring)) return { kind: 'plot', ids: [p.id] };
    let bj = null; for (const j of net.junctions) { if (j.gate) { const d = Math.hypot(j.x - wx, j.y - wy); if (d < r * 1.3 && (!bj || d < bj.d)) bj = { d, j, gate: true }; continue; } if (j.ways < 3) continue; const d = Math.hypot(j.x - wx, j.y - wy); if (d < Math.max(r * 0.9, 7) && (!bj || d < bj.d)) bj = { d, j }; }
    if (bj) return { kind: bj.gate ? 'gate' : 'junction', at: bj.j.key, ...(bj.gate ? { x: bj.j.x, y: bj.j.y, r: 13 } : spanOf(bj.j)) };
    let br = null; for (const q of v.source) { const d = nearest(q.pts, wx, wy).d - ((q.f + q.b) * q.laneW) / 2; if (d < r * 0.8 && (!br || d < br.d)) br = { d, q }; } if (br) return { kind: 'street', ids: [br.q.id], name: br.q.name };
    for (const j of v.rounds || []) if (Math.hypot(j.x - wx, j.y - wy) < j.r + 2) return { kind: 'junction', at: j.at, x: j.x, y: j.y, r: j.r + 6 };
    for (const b of v.buildings) if (inRing([wx, wy], b.ring)) return { kind: 'building', ids: [b.id] }; return null;
  }
  /** Where a new point should land: on a corner, a street or the first point. */
  snapTo(p, r) { let best = null; const D = this.o.draw; if (D?.kind === 'plot' && D.pts.length > 2 && hyp(D.pts[0], p) < r) return { p: D.pts[0], close: true }; if (D?.kind !== 'street') return null; for (const q of this.data.view.source) { q.pts.forEach((c) => { const d = hyp(c, p); if (d < r && (!best || d * 0.7 < best.d)) best = { d: d * 0.7, p: c }; }); const n = nearest(q.pts, p[0], p[1]); if (n.d < r && (!best || n.d < best.d)) best = { d: n.d, p: [n.x, n.y] }; } return best; }

  pointer() {
    const el = this.el, reach = (e) => (e.pointerType === 'touch' ? 24 : e.pointerType === 'pen' ? 12 : 9), at = (e) => { const b = el.getBoundingClientRect(); return this.toWorld(e.clientX - b.left, e.clientY - b.top); }; let down = null, drag = null, many = 0;
    el.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary) { many = 1; down = null; return; } many = 0; if (e.button > 0 || !this.data) return; down = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      const s = this.o.sel; if (s?.kind === 'plot' && !this.o.draw && !this.o.locked?.(s.ids[0])) { const p = this.data.view.plots.find((q) => q.id === s.ids[0]), w = at(e), r = reach(e) / this.tr().k; const i = p ? p.ring.findIndex((q) => hyp(q, w) < r) : -1; if (i >= 0) { drag = { p, i, ring: p.ring.map((q) => [...q]) }; this.map.dragging.disable(); el.setPointerCapture?.(e.pointerId); } }
    }, true);
    el.addEventListener('pointermove', (e) => {
      if (!this.data) return; if (drag) { drag.ring[drag.i] = at(e); drag.moved = true; this.on.dragPlot(drag.p.id, drag.ring, false); return; }
      if (this.o.draw && e.pointerType !== 'touch') { const w = at(e), r = 14 / this.tr().k, s = this.snapTo(w, r); this.o.draw.hover = s ? s.p : w; this.o.draw.snap = !!s; } else if (!down && e.pointerType === 'mouse') el.style.cursor = this.o.draw ? 'crosshair' : this.pick(...at(e), 9 / this.tr().k) ? 'pointer' : '';
    });
    const up = (e) => {
      if (drag) { const d = drag; drag = null; this.map.dragging.enable(); if (d.moved) this.on.dragPlot(d.p.id, d.ring, true); down = null; return; }
      if (!down || many || !e.isPrimary) return; const far = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null; if (far > (e.pointerType === 'touch' ? 12 : 5) || e.type === 'pointercancel') return; const w = at(e), k = this.tr().k;
      this.tap = w; if (this.o.draw) { const s = this.snapTo(w, (reach(e) + 4) / k); this.on.point(s ? s.p : w, s?.close, e.pointerType); } else this.on.select(this.pick(w[0], w[1], reach(e) / k));
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', () => { if (this.o.draw) this.o.draw.hover = null; }); el.addEventListener('dblclick', () => this.on.finish?.());
  }
}
const UNDER = 40;
/** Metres to pixels, and the place in metres at the upper left of the screen, for a box in the free part of it. */
export function fitted(b, [l, t, r, d], w, h) {
  const fw = Math.max(40, w - l - r), fh = Math.max(40, h - t - d), bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]), all = Math.min(fw / bw, fh / bh), k = w < 700 && h > w ? Math.min(all * 2.4, Math.max(all, fh / bh)) : w >= 900 && h > 600 ? Math.max(all, Math.min(fw / bw, (fh + 2 * UNDER) / bh)) : all; // on a desktop it fills the width, and its ends may run a little way under the bars
  return { k, left: (b[0] + b[2]) / 2 - (l + fw / 2) / k, top: (b[1] + b[3]) / 2 + (t + fh / 2) / k };
}
export { bounds, TYPES };
