// The first page of Plan: choose a city, draw the region to work on, open it. One screen: the search over the map, the drawing tools under
// it. A plan that is already there is one tap away, and nothing here touches it until a new one is opened.
import L from 'leaflet';
import { CityLayer } from './layer.js';
import { drawNames } from './draw.js';
import { readCities, findCities, whereIs, fold } from './cities.js';
import * as G from './region.js';
import { liveMap, fetchRegion, fetchWards, openPack } from './source.js';
import { inRing } from '../geo.js';
import { CSS } from './start.css.js';
import { icon as shared } from '../ui/icons.js';
import { plain } from '../say.js';

const OWN = {
  hand: '<path d="M8 13V6.5a1.5 1.5 0 013 0V11m0-5.500a1.500 1.500 0 013 0V11m0-4a1.500 1.500 0 013 0v7a6 6 0 01-6 6h-.5a6 6 0 01-4.900-2.500L4 14.500a1.500 1.500 0 012.400-1.800L8 14"/>', rect: '<path d="M5 7h14v10H5z"/><circle cx="5" cy="7" r="1.400" fill="currentColor"/><circle cx="19" cy="17" r="1.400" fill="currentColor"/>',
  outline: '<path d="M6 17L4.500 8 12 4.500 20 9l-3.500 9.500z"/><circle cx="4.500" cy="8" r="1.300" fill="currentColor"/><circle cx="12" cy="4.500" r="1.300" fill="currentColor"/><circle cx="20" cy="9" r="1.300" fill="currentColor"/>', ward: '<path d="M4 6l6-2 5 2 5-1v13l-6 2-5-2-5 1zM10 4l1 6-7 2M11 10l9 1M11 10l-2 8"/>',
  folder: '<path d="M4 18V6h6l2 2.500h8V18z"/>', chevron: '<path d="M10 6l6 6-6 6"/>', alert: '<path d="M12 4l9 16H3zM12 10v4M12 17v.1"/>',
};
const icon = (n, s = 18) => (OWN[n] ? shared('none', s).replace(/<path.*(?=<\/svg>)/, OWN[n]) : shared(n, s));
/** Where Plan starts until someone picks another city, and a few to begin with. */
export const HOME = { name: 'Hyderabad', cc: 'IN', region: 'Telangana', at: [17.3985, 78.4583], people: 6810000 };
const FIRST = ['Hyderabad', 'Bengaluru', 'Mumbai', 'Delhi', 'Chennai', 'Kolkata', 'London', 'Singapore', 'New York', 'São Paulo', 'Nairobi', 'Tokyo'];
const TOOLS = [['move', 'Move', 'Move the map', 'hand'], ['rect', 'Rectangle', 'Draw a rectangle', 'rect'], ['outline', 'Outline', 'Draw an outline', 'outline'], ['ward', 'Wards', 'Pick a ward or district', 'ward']];
const SAY = { move: 'Go to the area you want, then draw it', rect: 'Drag from corner to corner', outline: 'Draw round the area, or tap its corners', ward: 'Tap a ward or district' };
const ll = (p) => [p.lat, p.lng];

export class CityStart {
  /** o: { esc, blip, store, server(), readPlace(text) -> { at, swapped } | null, placeHelp(text), open(base, note) -> once it is open or the person has said no, back(), more(), sample(), current() -> { name, note } | null } */
  constructor(o) { this.o = o; this.tool = 'move'; this.ring = null; this.box = false; this.draft = []; this.past = []; this.city = HOME; this.hit = null; this.cityList = null; this.wards = null; this.pack = null; this.busy = null; this.on = false; }
  $(q) { return this.el.querySelector(q); }

  async show({ first = false } = {}) {
    this.on = true; this.first = first; document.body.classList.add('starting'); if (!this.el) await this.build(); this.el.hidden = false; this.map.invalidateSize(false); this.paint(); this.dock(); this.carry(); this.loadCities();
  }
  hide() { if (!this.on) return; this.on = false; this.stop(); this.el.hidden = true; document.body.classList.remove('starting'); }

  // ── the page
  async build() {
    if (!document.getElementById('citycss')) { const s = document.createElement('style'); s.id = 'citycss'; s.textContent = CSS; document.head.append(s); }
    const el = this.el = document.createElement('section'); el.id = 'start'; el.setAttribute('aria-label', 'Choose a city and draw a region');
    el.innerHTML = `<div id="cmap" tabindex="0" role="application" aria-label="City map. With a region drawn: Shift and the arrows move it, plus and minus with Shift change its size."></div><canvas id="cink" aria-hidden="true"></canvas><div class="cshade"></div><div id="cwait" role="status" hidden></div>
      <div id="ctop"><form id="cbar" class="glass" role="search"><img alt="Alloy Plan" src="${document.getElementById('logo')?.src || ''}"><input id="cq" type="text" role="combobox" aria-expanded="false" aria-controls="clist" aria-autocomplete="list" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="search" aria-label="Search for a city" placeholder="Search for a city"><button type="button" class="ib" id="cclear" aria-label="Clear" hidden>${icon('x', 16)}</button><button type="button" class="ib" id="cmore" aria-label="Open a file, a link or the sample" title="Open a file, a link or the sample">${icon('folder')}</button></form><div id="clist" class="glass" role="listbox" aria-label="Cities" hidden></div><button id="ccarry" class="glass" hidden></button></div>
      <div id="cbot"><div id="csay" class="glass" role="status"></div><div id="cdock" class="glass"></div></div><div id="ccredit"></div>`;
    document.body.append(el); await this.findPack();
    const live = liveMap(this.o.store.get('citymap') || undefined), source = this.source = !this.pack ? live : this.only ? this.pack : { credit: `${this.o.esc(this.pack.credit)}. ${live.credit}`, minZoom: 0, maxZoom: 14, tile: async (z, x, y) => (await this.pack.tile(z, x, y)) || live.tile(z, x, y) }, m = this.map = L.map(this.$('#cmap'), { zoomControl: false, attributionControl: false, zoomSnap: 0, zoomDelta: 0.7, wheelDebounceTime: 12, wheelPxPerZoomLevel: 110, minZoom: Math.max(3, source.minZoom), maxZoom: 18, doubleClickZoom: false, boxZoom: false, fadeAnimation: false, bounceAtZoomLimits: false, worldCopyJump: true });
    this.credit(); this.colours(); this.layer = new CityLayer(source, () => this.C).addTo(m); this.layer.on('drawn', (e) => { this.stale = true; this.misses = 0; if (e.any) this.wait(''); this.ink(); }); this.layer.on('loading', () => this.wait('busy')); this.layer.on('load', () => this.wait(this.misses ? 'missed' : 'bare')); this.layer.on('missed', (e) => { this.trouble = `${e.key}: ${e.error?.message}`; this.misses = (this.misses || 0) + 1; if (this.misses !== 3 || !this.seenMap) return; this.say(this.pack ? '' : 'The map cannot be reached. You can still open a file or a map link.', 'warn'); });
    m.on('move zoom', () => this.ink()); m.on('moveend zoomend', () => { this.stale = true; this.ink(); if (this.tool === 'ward') this.needWards(); }); new ResizeObserver(() => this.el.style.setProperty('--creditup', `${Math.round(this.el.getBoundingClientRect().bottom - this.$('#cbot').getBoundingClientRect().top + 6)}px`)).observe(this.$('#cbot')); // on a phone the credit sits on top of the controls, however tall they are
    new ResizeObserver(() => { m.invalidateSize(false); this.stale = true; this.ink(); }).observe(this.$('#cmap')); new MutationObserver(() => { this.colours(); this.paint(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const last = this.recall(); this.city = last?.city || HOME; m.setView(last?.at || HOME.at, last?.zoom || (innerWidth < 700 ? 11.3 : 11.9), { animate: false }); if (last?.ring) { this.ring = last.ring; this.box = last.box; this.label = last.label; }
    this.$('#cq').value = this.city.name; this.listen(); this.pointer(); if (this.ring) this.see(this.ring);
  }
  /** A pack is named in the page by the build (see build.mjs), so the live app never asks for one that is not there. `only` is for a page that may not reach the web. */
  async findPack() { const meta = document.querySelector('meta[name="alloy-city-pack"]'), at = meta?.content; if (!at) return; this.only = 'only' in meta.dataset; const get = async (f) => { const r = await fetch(`${at}/${f}`); if (!r.ok) throw new Error(`This page is missing a part of its map (${f}).`); return r.json(); }; try { this.pack = openPack(await get('pack.json'), get); } catch { this.pack = null; } }
  /** What stands where the map will be, until the first of it is there. state: '' (there), 'busy', 'missed', 'bare'. */
  wait(state) {
    const el = this.$('#cwait'); clearTimeout(this.waitT); if (!state) { this.seenMap = true; el.hidden = true; return; } if (this.seenMap) return; if (state === 'busy') { if (el.hidden || !this.waits) this.waitT = setTimeout(() => this.waiting('busy'), 500); return; } this.waiting(state);
  }
  waiting(state) {
    const el = this.$('#cwait'), name = this.o.esc(this.city.spot ? 'this spot' : this.city.name), b = (c, t, q = 'quiet') => `<button type="button" class="btn ${q}" data-c="${c}">${t}</button>`; this.waits = state; el.hidden = false; el.className = state;
    el.innerHTML = { busy: `<b class="hd">Getting the map of ${name}</b><p>A few seconds on a good connection</p>`, bare: `<b class="hd">Nothing is mapped here</b><p>Move the map, or search for a city</p>`, missed: `<b class="hd">The map did not arrive</b><p>Check the connection and try again, or start without it</p><div class="chips">${b('again', 'Try again', '')}${b('sample', 'Sample district')}${b('more', 'Open a file')}</div>` }[state];
  }
  credit() { this.$('#ccredit').innerHTML = this.only && this.pack ? `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">${this.o.esc(this.pack.credit)}</a>` : this.source.credit; }
  colours() { const c = getComputedStyle(document.body), g = (n) => c.getPropertyValue(n).trim(); this.C = { ground: g('--ground'), green: g('--m-green'), water: g('--m-water'), build: g('--m-build'), edge: g('--m-edge'), road: g('--m-road'), walk: g('--m-walk'), ink: g('--ink'), dim: g('--dim'), acc: g('--acc'), accRgb: g('--acc-rgb'), warn: g('--warn'), bad: g('--bad'), mono: g('--mono') }; }
  paint() { if (this.layer) { this.colours(); this.layer.redraw(); this.stale = true; this.ink(); } }
  carry() { const b = this.$('#ccarry'), now = this.o.current(); b.hidden = !now; if (now) b.innerHTML = `<span><span class="mono">${this.first ? 'Carry on with' : 'Back to'}</span><b>${this.o.esc(now.name)}</b></span><small class="${now.bad ? 'bad' : ''}">${this.o.esc(now.note)}</small>${icon('chevron')}`; }

  // ── finding a city
  async loadCities() { if (this.cityList) return this.cityList; try { const r = await fetch('cities.txt'); if (!r.ok) throw new Error('no list'); this.cityList = readCities(await r.text()); const h = this.cityList.find((c) => c.name === HOME.name && c.cc === HOME.cc); if (h) h.at = HOME.at; } catch { this.cityList = null; } return this.cityList; }
  async search(q) {
    const list = this.cityList || (await this.loadCities()), place = this.o.readPlace(q); if (this.$('#cq').value !== q) return; let hits = [], line = '';
    if (place) { hits = [{ name: `${place.at[0].toFixed(4)}, ${place.at[1].toFixed(4)}`, at: place.at, spot: true, swapped: place.swapped }]; } else if (/^https?:|goo\.gl|maps\./i.test(q.trim())) line = this.o.placeHelp(q); else if (!list) { hits = [HOME]; line = 'The list of cities could not be loaded. You can paste a map link or coordinates here.'; } else if (!q.trim() || (fold(q) === fold(this.city.name) && !this.typed)) hits = FIRST.map((n) => list.find((c) => c.name === n)).filter(Boolean); else { hits = findCities(list, q); if (!hits.length) line = 'No city or town by that name. Try the nearest bigger one, or paste a map link here.'; }
    this.hits = hits; this.pick = this.typed && q.trim() && hits.length ? 0 : -1; const el = this.$('#clist'), e = this.o.esc; el.innerHTML = `${this.typed && q.trim() ? '' : '<div class="mono">Start from</div>'}${hits.map((c, i) => `<button type="button" role="option" id="co${i}" data-i="${i}" aria-selected="${i === this.pick}"><b>${e(c.name)}</b><span>${e(c.swapped ? 'This spot, read as longitude first' : c.spot ? 'This spot on the map' : whereIs(c))}</span></button>`).join('')}${line ? `<p>${e(line)}</p>` : ''}`; this.openList(true);
  }
  openList(on) { this.$('#clist').hidden = !on; this.$('#cq').setAttribute('aria-expanded', on); this.el.classList.toggle('listing', on); if (!on) { this.typed = false; this.$('#cq').removeAttribute('aria-activedescendant'); } this.$('#cclear').hidden = !on || !this.$('#cq').value; }
  choose(c) {
    if (!c) return; this.openList(false); this.$('#cq').blur(); this.$('#cq').value = c.name; if (this.ring && c.name === this.city.name && c.cc === this.city.cc && L.latLng(c.at).distanceTo(this.city.at) < 100) { this.see(this.ring); return; } // it is there already, with what was drawn
    this.clear(); this.city = c; this.wards = null; this.seenMap = false; this.o.blip(660); const z = c.spot ? 15 : c.people > 3e6 ? 11.6 : c.people > 5e5 ? 12.3 : c.people > 1e5 ? 13 : 13.8; this.map.setView(c.at, z - (innerWidth < 700 ? 0.5 : 0), { animate: false });
    if (this.only && this.pack && !this.pack.holds([c.at[0], c.at[1], c.at[0], c.at[1]])) this.say(`This page holds the map of ${this.pack.info.name} only. In the app, ${c.name} loads from the web.`, 'warn', true); else this.say(''); this.dock(); this.remember();
  }

  // ── the region
  set(ring, { box = this.box, keep = true, label = '' } = {}) { if (keep) this.past.push([this.ring, this.box, this.label, this.city]); if (this.past.length > 60) this.past.shift(); this.ring = ring; this.box = box; this.label = label; this.hint = ''; this.corner = -1; this.dock(); this.ink(); this.remember(); }
  clear(all) { if (this.ring && !all) this.past.push([this.ring, this.box, this.label, this.city]); if (all) this.past = []; this.ring = null; this.draft = []; this.corner = -1; this.hint = ''; this.label = ''; this.dock(); this.ink(); this.remember(); }
  undo() { if (this.draft.length) { this.draft.pop(); this.dock(); this.ink(); return; } if (!this.past.length) return; const was = this.past.pop(), away = was[3] !== this.city; [this.ring, this.box, this.label] = was; if (away) { this.city = was[3]; this.$('#cq').value = this.city.name; this.wards = null; this.say(''); if (this.ring) this.see(this.ring); } // back to the city it was drawn in
    this.hint = ''; this.corner = -1; this.o.blip(440); this.dock(); this.ink(); this.remember(); }
  use(tool, byKey) {
    this.stop(); this.tool = tool; this.draft = []; this.say(''); const m = this.map, drawing = tool === 'rect' || tool === 'outline'; m.dragging[drawing ? 'disable' : 'enable'](); this.el.classList.toggle('drawing', drawing); this.o.blip(tool === 'move' ? 520 : 700);
    if (tool === 'ward') this.needWards(); if (byKey && drawing) { this.set(G.squareAt(ll(m.getCenter()), this.aSize()), { box: tool === 'rect' }); this.use('move'); this.$('#cmap').focus({ preventScroll: true }); return; } this.dock(); this.ink();
  }
  /** A square that fits the screen as it stands, from 400 m to 2.2 km a side. */
  aSize() { const b = this.free(), a = this.map.containerPointToLatLng([b[0], b[1]]), c = this.map.containerPointToLatLng([b[2], b[1]]), d = this.map.containerPointToLatLng([b[0], b[3]]); return Math.max(0.4, Math.min(2.2, (Math.min(this.map.distance(a, c), this.map.distance(a, d)) / 1000) * 0.5)); }
  /** The part of the screen that nothing lies over: [left, top, right, bottom]. */
  free() { const w = this.map.getSize().x, h = this.map.getSize().y, t = this.$('#ctop').getBoundingClientRect(), b = this.$('#cbot').getBoundingClientRect(); return [14, Math.min(h * 0.4, t.bottom + 12), w - 14, Math.max(h * 0.5, b.top - 14)]; }
  see(ring) { const b = G.boxOf(ring), f = this.free(), s = this.map.getSize(); this.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { paddingTopLeft: [f[0] + 26, f[1] + 26], paddingBottomRight: [s.x - f[2] + 26, s.y - f[3] + 26], animate: false, maxZoom: 17 }); }

  /** Asks for the boundaries where the map is. Never while a region is being opened: that comes first, and looking round the map meanwhile must not end it. */
  async needWards() {
    if (this.busy) return; const mid = ll(this.map.getCenter()); if (this.pack && (this.only || this.pack.holds([...mid, ...mid]))) { this.wards = this.wards || (await this.pack.wards().catch(() => [])); if (this.tool === 'ward' && !this.wards.length) this.say('There are no ward boundaries on this map.', 'warn'); this.ink(); return; }
    const b = this.map.getBounds(), v = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]; if (v[2] - v[0] > 0.35 || v[3] - v[1] > 0.35) { this.say('Zoom in to see its boundaries'); this.wards = this.wards || []; this.wardBox = null; return; } const holds = (b) => b && v[0] >= b[0] && v[1] >= b[1] && v[2] <= b[2] && v[3] <= b[3]; if (holds(this.wardBox) || (this.wardAsk && holds(this.wardAsk.box))) return; // there, or on their way
    this.wardAsk?.abort(); const c = (this.wardAsk = new AbortController()), py = (v[2] - v[0]) * 0.3, px = (v[3] - v[1]) * 0.3, box = (c.box = [v[0] - py, v[1] - px, v[2] + py, v[3] + px]); this.say('Getting the boundaries…'); try { const got = await fetchWards(box, { server: this.o.server(), stop: c.signal, tell: (t) => t.busy && this.say('The free server is busy.', '', false, `Trying again in ${t.busy} s`) }); if (c.signal.aborted) return; this.wards = got; this.wardBox = box; this.say(got.length ? '' : 'The map has no ward or district boundaries here. Draw the region instead.', got.length ? '' : 'warn'); } catch (e) { if (e.name !== 'AbortError') this.say(plain(e, 'The boundaries did not arrive. Draw the region instead.'), 'warn'); } finally { if (this.wardAsk === c) this.wardAsk = null; } this.ink();
  }
  wardAt(p) { let best = null; for (const w of this.wards || []) if (inRing(p, w.ring)) { const a = G.km2(w.ring); if (!best || a < best.a) best = { a, w }; } return best?.w; }
  stop() { this.asking?.abort(); this.wardAsk?.abort(); this.asking = this.wardAsk = null; }
  /** What to call the plan: the ward, or the name on the map nearest the middle of the region, with the city. */
  nameIt() { if (this.label) return this.label; const c = L.latLng(G.centreOf(this.ring)), span = Math.sqrt(G.km2(this.ring)) * 700; let best = null; for (const n of this.layer.names(this.map)) { if (n.kind !== 'place' || /^(city|town)$/.test(n.cls)) continue; const d = c.distanceTo(n.at) + (n.cls === 'neighbourhood' ? 250 : 0); if (d < span + 250 && (!best || d < best.d)) best = { d, t: n.text }; } const city = this.city.spot ? '' : this.city.name; return best ? best.t : city || `${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`; }

  async go() {
    const j = G.judge(this.ring); if (!j.ok || this.busy) return; this.stop(); const c = (this.asking = new AbortController()), name = this.nameIt(), ring = this.ring; this.busy = { t: 'Getting the streets…', f: 0.05 }; this.dock(); this.o.blip(780);
    const tell = (t) => { if (!this.busy) return; if (t.busy) this.busy.t = `The free street server is busy. Trying again in ${t.busy} s`; else if (t.step === 'cut') this.busy = { t: 'Putting the plan together…', f: 0.9 }; else this.busy = { t: 'Getting the streets…', f: t.f ? 0.1 + t.f * 0.75 : 0.15 }; this.dock(); };
    try {
      if (this.only && this.pack && !this.pack.holds(G.boxOf(ring))) throw new Error(`This page holds the streets of ${this.pack.info.name} only.`);
      const base = await fetchRegion(ring, { name, city: this.city.spot ? '' : this.city.name, pack: this.pack, server: this.o.server(), stop: c.signal, tell }), s = G.judgeStreets(base.quality.roadKm, ring); this.asking = null; if (!s.ok) { this.fell({ text: s.text, km2: s.km2 }); return; }
      await this.o.open(base, s.text); this.fell(null); // the plan that is open stays when the person says so
    } catch (e) { this.asking = null; this.fell(e.name === 'AbortError' ? null : { text: plain(e, 'The streets did not arrive. Your region stays drawn, so you can try again.') }); }
  }
  /** Nothing was opened. hint: why, said at the region, or by itself when that has been put away meanwhile. */
  fell(hint) { this.busy = null; if (!this.on) return; if (this.tool === 'ward') this.needWards(); if (this.ring) this.hint = hint || ''; this.dock(); this.ink(); if (hint && !this.ring) this.say(hint.text, 'warn', true); }

  // ── words and buttons
  /** tick: words that change each second. They are shown, and not read out every time. */
  say(text, tone = '', stay = false, tick = '') { if (!this.el) return; const el = this.$('#csay'); if (tick && this.said === text && el.lastElementChild) { el.lastElementChild.textContent = ` ${tick}`; return; } this.said = text; el.className = 'glass' + (tone ? ' ' + tone : ''); el.textContent = text || (this.busy || (this.ring && this.tool === 'move') ? '' : SAY[this.tool]); el.hidden = !el.textContent; if (tick) { const s = document.createElement('span'); s.setAttribute('aria-hidden', 'true'); s.textContent = ` ${tick}`; el.append(s); } clearTimeout(this.sayT); if (text && !stay && tone) this.sayT = setTimeout(() => { if (this.said === text) this.say(''); }, 9000); }
  /** The words and buttons at the bottom. The button the keyboard is on is found again after they are drawn anew. */
  dock() { const d = this.$('#cdock'), a = document.activeElement, was = a?.dataset?.c && d.contains(a) ? a.dataset : null; this.drawDock(d); if (was && !a.isConnected) ([...d.querySelectorAll('[data-c]')].find((b) => b.dataset.c === was.c && b.dataset.id === was.id) || d.querySelector('[data-c=stop],[data-c=open],[aria-pressed=true]'))?.focus({ preventScroll: true }); }
  drawDock(d) {
    const { esc } = this.o; if (this.busy) { const there = d.querySelector('.cbusy'); if (there) { there.firstElementChild.textContent = this.busy.t; there.querySelector('b').style.width = `${Math.round(this.busy.f * 100)}%`; return; } d.innerHTML = `<div class="cbusy"><span>${esc(this.busy.t)}</span><button class="btn quiet" data-c="stop">Stop</button><i><b style="width:${Math.round(this.busy.f * 100)}%"></b></i></div>`; this.say(''); return; }
    const tools = `<div class="ctools" role="toolbar" aria-label="Drawing tools">${TOOLS.map(([id, t, tip, ic]) => `<button class="ctool" data-c="tool" data-id="${id}" aria-pressed="${this.tool === id}" aria-label="${tip}" title="${tip}">${icon(ic)}<span>${t}</span></button>`).join('')}</div>`;
    let info = ''; if (this.draft.length) info = `<div class="cinfo"><span class="csize">${this.draft.length < 3 ? `${this.draft.length} corner${this.draft.length > 1 ? 's' : ''}` : G.sizeText(G.km2(this.draft))}</span><span class="cgap"></span><button class="ib" data-c="undo" aria-label="Take back the last corner">${icon('undo')}</button><button class="btn" data-c="close" ${this.draft.length < 3 ? 'disabled' : ''}>Done</button></div>`;
    else if (this.ring) { const a = G.km2(this.ring), j = G.judge(this.ring), h = this.hint, bad = h || !j.ok, text = h ? h.text : j.text; info = `${text ? `<p class="cword ${bad ? 'bad' : 'warn'}">${icon('alert', 16)}<span>${esc(text)}</span></p>` : ''}<div class="cinfo"><span class="csize">${G.sizeText(a)}<small><span aria-hidden="true">${G.sidesText(this.ring)}</span><span class="vh">${G.spanText(this.ring)}</span></small></span><span class="cgap"></span>${this.corner >= 0 && !this.box && this.ring.length > 3 ? `<button class="ib" data-c="drop" aria-label="Remove this corner" title="Remove this corner">${icon('minus')}</button>` : ''}<button class="ib" data-c="undo" aria-label="Undo" title="Undo" ${this.past.length ? '' : 'disabled'}>${icon('undo')}</button><button class="ib" data-c="clear" aria-label="Remove the region" title="Remove the region">${icon('trash')}</button>${h?.km2 || j.fix ? `<button class="btn" data-c="fit">${h?.km2 ? 'Make it fit' : j.fix}</button>` : h ? '<button class="btn" data-c="open">Try again</button>' : j.ok ? `<button class="btn" data-c="open" aria-label="Open this region"><span class="wide">Open this region</span><span class="slim">Open</span></button>` : ''}</div>`; }
    else if (this.past.at(-1)?.[0]) info = `<div class="cinfo"><span class="csize"><small>Region put away</small></span><span class="cgap"></span><button class="ib" data-c="undo" aria-label="Bring the region back" title="Bring the region back">${icon('undo')}</button></div>`;
    d.innerHTML = info + tools; d.classList.toggle('has', !!info); if (!this.said) this.say('');
  }
  listen() {
    const q = this.$('#cq'), el = this.el;
    q.addEventListener('focus', () => { this.typed = false; q.select(); this.search(q.value); }); q.addEventListener('input', () => { this.typed = true; this.search(q.value); this.$('#cclear').hidden = !q.value; });
    q.addEventListener('keydown', (e) => { const n = this.hits?.length || 0; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (this.$('#clist').hidden) return this.search(q.value); if (!n) return; this.pick = (this.pick + (e.key === 'ArrowDown' ? 1 : n - (this.pick < 0 ? 0 : 1))) % n; [...el.querySelectorAll('#clist [role=option]')].forEach((b, i) => { b.setAttribute('aria-selected', i === this.pick); if (i === this.pick) b.scrollIntoView({ block: 'nearest' }); }); q.setAttribute('aria-activedescendant', 'co' + this.pick); } else if (e.key === 'Escape') { e.stopPropagation(); q.value = this.city.name; this.openList(false); q.blur(); } });
    this.$('#cbar').addEventListener('submit', async (e) => { e.preventDefault(); if (!(this.typed && q.value.trim()) && !(this.pick >= 0)) { q.value = this.city.name; this.openList(false); q.blur(); return; } /* nothing was typed or picked */ if (this.$('#clist').hidden || this.typed) await this.search(q.value); this.choose(this.hits?.[Math.max(0, this.pick)]); });
    el.addEventListener('pointerdown', (e) => { if (!e.target.closest('#ctop') && !this.$('#clist').hidden) { q.value = this.city.name; this.openList(false); q.blur(); } }, true);
    this.$('#clist').addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') e.preventDefault(); }); this.$('#clist').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) this.choose(this.hits[+b.dataset.i]); });
    this.$('#cclear').addEventListener('click', () => { q.value = ''; this.typed = false; q.focus(); this.search(''); }); this.$('#cmore').addEventListener('click', () => { this.openList(false); this.o.more(); }); this.$('#ccarry').addEventListener('click', () => { this.o.blip(520); this.o.back(); });
    const bot = this.$('#cbot'), doIt = (b, e) => { if (!b || b.disabled) return; this.did = b.dataset.c; const f = { tool: () => this.use(b.dataset.id, e.type === 'click' && e.detail === 0), undo: () => this.undo(), clear: () => { this.o.blip(300); this.clear(); }, close: () => this.close(), drop: () => { this.set(G.dropCorner(this.ring, this.corner), { box: false }); }, fit: () => { this.set(this.hint?.km2 ? G.resized(this.ring, this.hint.km2) : G.fitted(this.ring), { label: '' }); this.see(this.ring); }, open: () => this.go(), stop: () => { this.stop(); this.busy = null; this.dock(); } }[b.dataset.c]; f?.(); };
    // A press counts as the finger leaves the button it came down on. Waiting for the click would lose it where the browser makes none, as Chrome may for a tap soon after a drag, or where the button is drawn anew in between. The click that follows is then spent.
    // One button may come up where another was, as Stop does where the region was opened: the second tap of a quick two there is still about the first button, and does nothing. Any other press counts, however soon.
    const same = (b) => b && `${b.dataset.c} ${b.dataset.id || ''}`; let down = null, spent = -1e9, last = null; const twice = (e, k) => last && k !== last.k && e.timeStamp - last.t < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 24;
    bot.addEventListener('pointerdown', (e) => { const k = e.isPrimary && !(e.button > 0) ? same(e.target.closest('[data-c]')) : null; const again = k && twice(e, k); spent = again ? e.timeStamp : -1e9; down = again ? null : k; }); bot.addEventListener('pointercancel', () => { down = null; });
    bot.addEventListener('pointerup', (e) => { const was = down, b = document.elementFromPoint(e.clientX, e.clientY)?.closest('#cbot [data-c]'); down = null; if (!was || !e.isPrimary || same(b) !== was) return; spent = e.timeStamp; last = { k: was, t: e.timeStamp, x: e.clientX, y: e.clientY }; doIt(b, e); });
    bot.addEventListener('click', (e) => { if (e.detail && e.timeStamp - spent < 700) return; doIt(e.target.closest('[data-c]'), e); });
    this.$('#cwait').addEventListener('click', (e) => { const c = e.target.closest('[data-c]')?.dataset.c; if (c === 'again') { this.misses = 0; this.waiting('busy'); this.layer.redraw(); } if (c === 'sample') this.o.sample(); if (c === 'more') this.o.more(); });
    document.addEventListener('keydown', (e) => { if (this.on && !document.querySelector('dialog[open]')) this.key(e); });
  }
  key(e) {
    const on = e.target.id === 'cmap' || e.target === document.body; if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return; if (this.busy) { if (e.key === 'Escape') { this.stop(); this.busy = null; this.dock(); } return; }
    const k = e.key, r = this.ring, z = (e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z', done = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (z) { done(); this.undo(); } else if (k === 'Escape') { done(); if (this.draft.length || this.tool !== 'move') this.use('move'); else if (r) this.clear(); } else if (on && k === 'Enter' && this.draft.length > 2) { done(); this.close(); } else if (on && k === 'Enter' && this.tool === 'ward') { done(); this.takeWard(ll(this.map.getCenter())); } else if (on && k === 'Enter' && r) { done(); this.go(); } else if (on && r && e.shiftKey && /^Arrow/.test(k)) { done(); const s = Math.sqrt(G.km2(r)) / 1110, [dy, dx] = { ArrowUp: [s, 0], ArrowDown: [-s, 0], ArrowLeft: [0, -s], ArrowRight: [0, s] }[k]; this.set(G.shifted(r, [0, 0], [dy, dx])); } else if (on && r && e.shiftKey && /^[+=_-]$/.test(k)) { done(); this.set(G.resized(r, G.km2(r) * (k === '+' || k === '=' ? 1.2 : 1 / 1.2))); } else if (on && r && (k === 'Delete' || k === 'Backspace')) { done(); if (this.corner >= 0 && !this.box && r.length > 3) this.set(G.dropCorner(r, this.corner), { box: false }); else this.clear(); }
  }
  close() { if (this.draft.length < 3) return; const r = this.draft; this.draft = []; this.set(r, { box: false }); this.use('move'); }
  takeWard(p) { const w = this.wardAt(p); if (!w) return; this.o.blip(760); this.set(G.thinned(w.ring, 8), { box: false, label: w.name }); this.see(this.ring); }

  // ── fingers, pen and mouse
  /** What can be held at a point on the screen: a corner, the middle of a side, or the grip in the middle of the region. */
  grab(x, y, touch) {
    if (!this.ring || this.draft.length || this.tool === 'ward') return null; const r = touch ? 26 : 13, P = this.ring.map((p) => this.xy(p)), d = (p) => Math.hypot(p[0] - x, p[1] - y); let best = null;
    for (const h of this.handles(P)) { const q = d(h.p) - (h.kind === 'corner' ? 5 : 0); if (d(h.p) < r && (!best || q < best.q)) best = { ...h, q }; } return best;
  }
  handles(P) {
    const out = []; let last = null; P.forEach((p, i) => { const big = P.length > 24 && last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 30; if (!big || i === this.corner) { out.push({ kind: 'corner', i, p }); last = p; } }); P.forEach((p, i) => { const q = P[(i + 1) % P.length]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 74) out.push({ kind: 'side', i, p: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] }); });
    const c = this.xy(G.centreOf(this.ring)), b = P.reduce((s, p) => [Math.min(s[0], p[0]), Math.min(s[1], p[1]), Math.max(s[2], p[0]), Math.max(s[3], p[1])], [1e9, 1e9, -1e9, -1e9]); if (Math.min(b[2] - b[0], b[3] - b[1]) > 90) out.push({ kind: 'grip', p: c }); return out;
  }
  xy(p) { const q = this.map.latLngToContainerPoint(p); return [q.x, q.y]; }
  pointer() {
    const el = this.$('#cmap'), m = this.map, at = (e) => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, geo = (p) => ll(m.containerPointToLatLng(p)); let d = null; const down = new Set();
    const end = () => { d = null; if (this.tool === 'move' || this.tool === 'ward') m.dragging.enable(); };
    el.addEventListener('pointerdown', (e) => {
      if (e.isPrimary) down.clear(); down.add(e.pointerId); if (this.busy || e.button > 0) return;
      if (down.size > 1) { if (d) { if (d.was) { this.ring = d.was.ring; this.box = d.was.box; } this.stroke = null; this.temp = null; end(); this.dock(); this.ink(); } d = null; return; } // a second finger: it is a pinch, so what the first one began is taken back
      const p = at(e), h = this.grab(p[0], p[1], e.pointerType === 'touch'); if (h) { m.dragging.disable(); el.setPointerCapture?.(e.pointerId); d = { h, p, was: { ring: this.ring, box: this.box }, i: h.i }; if (h.kind === 'corner') this.corner = h.i; this.ink(); return; } d = { p, tool: this.tool, t: e.timeStamp }; if (this.tool === 'rect' || this.tool === 'outline') el.setPointerCapture?.(e.pointerId);
    }, true);
    el.addEventListener('pointermove', (e) => {
      const p = at(e); if (!d) { if (e.pointerType === 'mouse') { const h = this.grab(p[0], p[1]); el.style.cursor = h ? (h.kind === 'grip' ? 'move' : 'grab') : ''; if (this.draft.length) { this.hover = p; this.ink(); } if (this.tool === 'ward') { const w = this.wardAt(geo(p)); if (w !== this.over) { this.over = w; this.ink(); } } } return; }
      if (e.pointerType === 'mouse' && !e.buttons) return; const far = Math.hypot(p[0] - d.p[0], p[1] - d.p[1]); if (!d.go && far < (e.pointerType === 'touch' ? 9 : 4)) return; d.go = true;
      if (d.h) { const g = geo(p), { kind, i } = d.h, W = d.was; if (kind === 'corner') this.ring = G.moveCorner(W.ring, i, g, W.box); else if (kind === 'side') this.ring = W.box ? G.moveSide(W.ring, i, g) : G.addCorner(W.ring, i, g); else this.ring = G.shifted(W.ring, geo(d.p), g); this.hint = ''; this.dock(); this.ink(); }
      else if (d.tool === 'rect') { this.temp = G.rectangle(geo(d.p), geo(p)); this.ink(); } else if (d.tool === 'outline' && !this.draft.length) { const s = (this.stroke = this.stroke || [d.p]), l = s.at(-1); for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const q = at(c); if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 3) s.push(q); } this.ink(); }
    });
    const up = (e) => {
      down.delete(e.pointerId); const was = d; if (!was || !e.isPrimary) { if (!down.size) end(); return; } const p = at(e), off = e.type === 'pointercancel', touch = e.pointerType === 'touch'; end();
      if (was.h) { if (off) { this.ring = was.was.ring; } else if (was.go) { const r = this.ring; this.ring = was.was.ring; this.set(r, { box: was.was.box, label: was.h.kind === 'grip' ? '' : this.label }); if (was.h.kind === 'corner') this.corner = was.h.i; if (was.h.kind === 'side' && !was.was.box) this.corner = was.h.i + 1; this.o.blip(620); } this.dock(); this.ink(); return; }
      const { stroke, temp } = this; this.stroke = this.temp = null; if (off) { this.ink(); return; }
      if (was.tool === 'rect') { this.set(was.go && temp && G.km2(temp) > 0.0004 ? temp : G.squareAt(geo(p), this.aSize()), { box: true }); this.o.blip(740); this.use('move'); return; }
      if (was.tool === 'outline') {
        if (stroke?.length > 4) { let len = 0; for (let i = 1; i < stroke.length; i++) len += Math.hypot(stroke[i][0] - stroke[i - 1][0], stroke[i][1] - stroke[i - 1][1]); if (len > 90) { const ring = stroke.map(geo), px = m.distance(geo([p[0], p[1]]), geo([p[0] + 1, p[1]])); this.set(G.thinned(ring, px * 6, 40), { box: false }); this.o.blip(740); this.use('move'); return; } }
        if (was.go && this.draft.length === 0) { this.ink(); return; } const near = touch ? 28 : 14, f = this.draft[0] && this.xy(this.draft[0]); if (this.draft.length > 2 && Math.hypot(f[0] - p[0], f[1] - p[1]) < near) return this.close(); if (!this.draft.length && this.ring) { this.past.push([this.ring, this.box, this.label, this.city]); this.ring = null; } this.draft.push(geo(p)); this.hover = null; this.o.blip(520 + this.draft.length * 30); this.dock(); this.ink(); return;
      }
      if (was.go) return; if (was.tool === 'ward') return this.takeWard(geo(p)); if (this.corner >= 0) { this.corner = -1; this.dock(); this.ink(); }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('dblclick', () => { if (this.draft.length > 2) this.close(); else if (this.tool === 'move') m.setZoom(m.getZoom() + 1); });
  }

  // ── what is drawn over the map
  ink() { if (!this.on || this.due) return; this.due = requestAnimationFrame(() => { this.due = 0; this.over2(); }); }
  over2() {
    const cv = this.$('#cink'), m = this.map, { x: w, y: h } = m.getSize(), d = Math.min(2, devicePixelRatio || 1); if (!w) return; if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); cv.style.width = w + 'px'; cv.style.height = h + 'px'; }
    const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); if (this.stale) { this.stale = false; this.names = this.layer.names(m); } this.pencil(x, w, h);
  }
  pencil(x, w, h) {
    const C = this.C, trace = (P) => { x.beginPath(); P.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.closePath(); }, ring = this.temp || this.ring, P = ring?.map((p) => this.xy(p)), j = ring && G.judge(ring), wrong = ring && (!j.ok || this.hint), col = wrong ? C.warn : C.acc;
    if (this.tool === 'ward') { x.lineJoin = 'round'; for (const q of this.wards || []) { const W = q.ring.map((p) => this.xy(p)), b = W.reduce((s, p) => [Math.min(s[0], p[0]), Math.min(s[1], p[1]), Math.max(s[2], p[0]), Math.max(s[3], p[1])], [1e9, 1e9, -1e9, -1e9]); if (b[2] < 0 || b[3] < 0 || b[0] > w || b[1] > h) continue; trace(W); if (q === this.over) { x.fillStyle = `rgba(${C.accRgb},.14)`; x.fill(); } x.strokeStyle = C.ground; x.lineWidth = 3.4; x.stroke(); x.strokeStyle = C.dim; x.lineWidth = 1.3; x.setLineDash([6, 3]); x.stroke(); x.setLineDash([]); } }
    if (P) { x.beginPath(); x.rect(0, 0, w, h); P.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.closePath(); x.globalAlpha = 0.5; x.fillStyle = C.ground; x.fill('evenodd'); x.globalAlpha = 1; }
    drawNames(x, this.names || [], (at) => this.xy(at), C, w, h, getComputedStyle(document.body).fontFamily, P && !this.temp && this.tool !== 'ward' ? this.handles(P).map((q) => [...q.p, q.kind === 'grip' ? 20 : 12, q.kind === 'grip' ? 20 : 12]) : []); // no name under a handle
    x.lineJoin = x.lineCap = 'round'; if (P) { trace(P); x.strokeStyle = C.ground; x.lineWidth = 5; x.stroke(); x.strokeStyle = col; x.lineWidth = 2.6; if (wrong) x.setLineDash([9, 6]); x.stroke(); x.setLineDash([]); }
    if (P && !this.temp && this.tool !== 'ward') for (const q of this.handles(P)) {
      x.beginPath(); if (q.kind === 'grip') { x.arc(...q.p, 17, 0, 7); x.fillStyle = C.ground; x.globalAlpha = 0.92; x.fill(); x.globalAlpha = 1; x.strokeStyle = col; x.lineWidth = 1.6; x.beginPath(); const [a, b] = q.p; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { x.moveTo(a, b); x.lineTo(a + u * 9, b + v * 9); x.moveTo(a + u * 9 - (u ? u * 3 : 3), b + v * 9 - (v ? v * 3 : 3)); x.lineTo(a + u * 9, b + v * 9); x.lineTo(a + u * 9 - (u ? u * 3 : -3), b + v * 9 - (v ? v * 3 : -3)); } x.stroke(); continue; }
      const on = q.kind === 'corner' && q.i === this.corner; x.arc(...q.p, q.kind === 'corner' ? (on ? 9.5 : 7.5) : 4, 0, 7); x.fillStyle = on ? col : C.ground; x.fill(); x.strokeStyle = col; x.lineWidth = q.kind === 'corner' ? 2.4 : 1.6; x.stroke();
    }
    const D = this.draft.map((p) => this.xy(p)); if (D.length) { const L2 = this.hover ? [...D, this.hover] : D; x.beginPath(); L2.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); if (L2.length > 2) { x.fillStyle = `rgba(${C.accRgb},.12)`; x.fill(); } x.strokeStyle = C.acc; x.lineWidth = 2.6; x.stroke(); D.forEach((p, i) => { x.beginPath(); x.arc(...p, i ? 6 : 9, 0, 7); x.fillStyle = C.ground; x.fill(); x.lineWidth = 2.4; x.stroke(); }); }
    if (this.stroke) { x.beginPath(); this.stroke.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); x.fillStyle = `rgba(${C.accRgb},.12)`; x.fill(); x.strokeStyle = C.acc; x.lineWidth = 3; x.stroke(); }
    // the size, on the drawing itself, while a finger may be hiding the words below
    const live = this.temp || (this.stroke?.length > 8 ? this.stroke.map((p) => ll(this.map.containerPointToLatLng(p))) : null); if (live) { const Q = live.map((p) => this.xy(p)), cx = Q.reduce((s, p) => s + p[0], 0) / Q.length, top = Math.max(70, Math.min(...Q.map((p) => p[1])) - 22), a = G.km2(live), t = G.sizeText(a), bad = a > G.SIZE.most; x.font = `600 15px ${getComputedStyle(document.body).fontFamily}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 5; x.strokeStyle = C.ground; const s = bad ? `${t}, too big` : t; x.strokeText(s, cx, top); x.fillStyle = bad ? C.warn : C.ink; x.fillText(s, cx, top); }
  }

  // ── coming back to it
  remember() { const { map: m } = this; if (!m) return; try { this.o.store.set('start', JSON.stringify({ city: { name: this.city.name, cc: this.city.cc, region: this.city.region, at: this.city.at, people: this.city.people, spot: this.city.spot }, at: ll(m.getCenter()), zoom: m.getZoom(), ring: this.ring, box: this.box, label: this.label })); } catch { /* private window */ } }
  recall() { try { const s = JSON.parse(this.o.store.get('start') || 'null'), pt = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) < 85; if (!s || !pt(s.at) || !pt(s.city?.at) || typeof s.city.name !== 'string' || (this.only && this.pack && !this.pack.holds([...s.at, ...s.at]))) return null; if (s.ring && (!Array.isArray(s.ring) || !s.ring.every(pt) || s.ring.length < 3)) s.ring = null; s.zoom = Math.max(4, Math.min(18, +s.zoom || 12)); return s; } catch { return null; } }
}
