// Contours and ground shading in the 3D and plan view. The ground is the site's own survey; where there is none, free satellite heights round the
// building can be shown as its surroundings. Those are to look at only: they never move a floor, a plinth or a drawing.
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { makeGround, gridFrom, gridContours, gridHeight, markHollows, finestStep, readGrid, STEPS, rangeOf, frameAt, fromGrid, toGrid, toMap, toSheet, GRADES } from '../../packages/site/src/index.js';
import { colourAt, scaleCss, scaleEnds, isMain, sayHeight, readingStep, numberSpots, hollowTicks } from '../../packages/site/src/relief.js';
import { freeHeights } from '../../packages/site/net/heights.js';

const K = 1e-3, REACH = 150;
/** Metres from [latitude, longitude] of the site to the sheet and back. */
export function placer(site) { const f = frameAt(site.lat, site.lon, { north: site.north || 0 }); return (x, y) => fromGrid(f.epsg, ...toMap(f, [x, y])); }

/** The ground to show, in metres on the sheet: { heightAt, lines(step), mesh, range, rec, sea, box }. `sea` + scene height = the height to read. */
export function reliefOf(model, free, at = [0, 0], half = 12) {
  const L = model.land, t = L?.surface && L.site.terrain.find((q) => q.grade === L.grade); if (t) { const s = L.surface, tri = s.triangles.flat(); return { rec: { ...t, relative: t.vertical }, own: true, sea: L.site.frame?.height || 0, heightAt: (x, y) => s.heightAt([x, y]), lines: (step) => markHollows(s.contours(step), s.heightAt), points: s.points, tri, range: [s.box.min[2], s.box.max[2]], box: [s.box.min[0], s.box.min[1], s.box.max[0], s.box.max[1]] }; }
  if (!free) return null; const g = makeGround({ free }), here = g.heightAt(...at) ?? g.mean, level = model.ground * K, sea = here - level; // level under the building: 30 m heights cannot say how one plot slopes
  const grid = gridFrom([at[0] - REACH, at[1] - REACH, at[0] + REACH, at[1] + REACH], 5, (x, y) => { const z = g.heightAt(x, y), d = Math.max(0, Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) - half - 10) / 30, k = Math.min(1, d); return z == null ? null : level + (z - here) * k * k * (3 - 2 * k); }), points = [], tri = []; for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) points.push([grid.x0 + i * 5, grid.y0 + j * 5, grid.z[j * grid.nx + i]]); for (let j = 0; j < grid.ny - 1; j++) for (let i = 0; i < grid.nx - 1; i++) { const c = j * grid.nx + i; tri.push(c, c + 1, c + grid.nx + 1, c, c + grid.nx + 1, c + grid.nx); }
  // lines at whole metres above the sea, not above the floor
  const high = { ...grid, z: grid.z.map((v) => v + sea) }; return { rec: free, own: false, sea, heightAt: (x, y) => gridHeight(grid, x, y), lines: (step) => gridContours(high, step, { least: 200 }).map((c) => ({ ...c, z: c.z - sea })), points, tri, range: rangeOf(grid), box: [grid.x0, grid.y0, grid.x0 + 2 * REACH, grid.y0 + 2 * REACH] };
}
/** A step that gives some lines but not a thicket, never closer than the heights support. */
export const stepFor = (r) => { const f = finestStep(r.rec); return STEPS.find((s) => s >= f && (r.range[1] - r.range[0]) / s <= 16) ?? STEPS.at(-1); };

/** app: { view, model(), site(), box(), light(), page(), store, blip, h, icon, changed() } */
export function createRelief(app) {
  const { view, store, h } = app, G = { lines: store.get('contours', false), shade: store.get('heights', false), step: 'auto', free: null, busy: false, fault: '', at: null, touched: store.get('contours', null) != null || store.get('heights', null) != null }; let R = null, seen = null, sprites = [], count = 0, step = 1, ends = [0, 1], where = '';
  const el = app.el, on = () => G.lines || G.shade;
  const middle = () => { const b = app.box(); return b ? { at: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], half: Math.max(b[2] - b[0], b[3] - b[1]) / 2 } : { at: [0, 0], half: 6 }; };
  const spotOf = (s) => [s.lat, s.lon, s.north].map((v) => Number(v).toFixed(4)).join();

  async function load() {
    const s = app.site(), key = spotOf(s); if (G.busy) return; G.busy = true; G.fault = ''; card(); const from = placer(s), { at } = middle(), box = [at[0] - REACH - 60, at[1] - REACH - 60, at[0] + REACH + 60, at[1] + REACH + 60];
    try { const pack = packed(s, from); G.free = pack || await freeHeights(box, from, {}); where = key; } catch (e) { G.free = null; G.fault = e.message || 'The heights did not arrive.'; } finally { G.busy = false; } draw(true);
  }
  /** Heights that came with the page, for the place they are for. */
  function packed(s, from) { let l = []; try { l = JSON.parse(document.getElementById('heights')?.textContent || '[]'); } catch { return null; } const p = l.find((q) => Math.hypot((q.lat - s.lat) * 111, (q.lon - s.lon) * 106) < 3); if (!p) return null; const g = readGrid(p.grid), f = frameAt(p.lat, p.lon), { at } = middle(), box = [at[0] - REACH - 60, at[1] - REACH - 60, at[0] + REACH + 60, at[1] + REACH + 60], grid = gridFrom(box, 30, (x, y) => { return gridHeight(g, ...toSheet(f, toGrid(f.epsg, ...from(x, y)))); }); return grid.z.some((v) => v === v) ? { ...p, grid } : null; }

  const texture = () => { const d = new Uint8Array(256 * 4); for (let i = 0; i < 256; i++) { const c = colourAt(i / 255, !app.light()); d.set([c[0], c[1], c[2], 255], i * 4); } const t = new THREE.DataTexture(d, 256, 1); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  function number(text, ink, halo) { const c = document.createElement('canvas'), k = 3; c.width = 60 * k; c.height = 20 * k; const x = c.getContext('2d'); x.font = `600 ${12 * k}px ui-monospace,Menlo,Consolas,monospace`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = 5 * k; x.strokeStyle = halo; x.strokeText(text, 30 * k, 10 * k); x.fillStyle = ink; x.fillText(text, 30 * k, 10 * k); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
  /** Builds what the switches ask for and hands it to the view. */
  function draw(force) {
    const m = app.model(); if (!m) return; const own = !!m.land?.surface; if (own && !G.touched) G.lines = true; // a survey has always shown its lines
    if (on() && !own && (!G.free || where !== spotOf(app.site()))) { if (!G.busy && !G.fault) { load(); } if (!G.free || where !== spotOf(app.site())) { R = null; seen = null; view.relief(null); card(); return; } }
    const c = middle(), key = own ? m.land.site : `${where}/${c.at.map(Math.round)}/${Math.round(c.half)}/${m.ground}`; if (force || key !== seen) { R = reliefOf(m, G.free, c.at, c.half); seen = key; } if (!on() || !R) { sprites = []; view.relief(null); card(); return; }
    step = G.step === 'auto' ? stepFor(R) : G.step; ends = scaleEnds(R.range, R.rec.relative || 0.05); const group = new THREE.Group(), light = app.light(), ink = light ? '#162026' : '#e8f0f4', halo = light ? '#f3f6f7' : '#0e1215';
    if (G.shade || !R.own) { const pos = R.points.flat(), uv = R.points.flatMap((p) => [Math.max(0, Math.min(1, (p[2] - ends[0]) / (ends[1] - ends[0]))) * 0.996 + 0.002, 0.5]), g0 = new THREE.BufferGeometry(); g0.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g0.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g0.setIndex(R.tri); g0.computeVertexNormals(); const s = new THREE.Mesh(g0, new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2, ...(G.shade ? { map: texture() } : { color: light ? 0xe4e8e4 : 0x2a3438 }) })); s.receiveShadow = true; s.position.z = -0.01; group.add(s); }
    sprites = []; count = 0; if (G.lines) {
      const all = R.lines(step), n = new Set(all.map((q) => q.z)).size, close = finestStep(R.rec) > step + 1e-9; count = all.length; for (const main of [false, true]) { const l = all.filter((q) => isMain(q.z + R.sea, step, n > 5 ? Infinity : n) === main); if (!l.length) continue; const P = []; for (const q of l) { const L = q.closed ? [...q.line, q.line[0]] : q.line; for (let i = 1; i < L.length; i++) P.push(L[i - 1][0], L[i - 1][1], q.z + 0.03, L[i][0], L[i][1], q.z + 0.03); if (q.hollow) { const w = Math.max(0.4, (R.box[2] - R.box[0]) / 60); for (const [a, b] of hollowTicks(q.line, w * 2.5, w)) P.push(a[0], a[1], q.z + 0.03, b[0], b[1], q.z + 0.03); } }
        const g = new LineSegmentsGeometry().setPositions(P), o = new LineSegments2(g, new LineMaterial({ color: ink, linewidth: main ? 2.2 : 1.2, transparent: true, opacity: main ? 0.95 : 0.6, fog: true, dashed: close, dashSize: 1.2, gapSize: 1 })); if (close) o.computeLineDistances(); o.frustumCulled = false; group.add(o);
        if (main || n <= 8) for (const q of l) for (const s of numberSpots(q.line, q.closed, (R.box[2] - R.box[0]) / 2, (R.box[2] - R.box[0]) / 14)) { if (sprites.length > 40) break; const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: number(sayHeight(q.z + R.sea, step), ink, halo), transparent: true, fog: true })); p.position.set(s.x, s.y, q.z + (R.box[2] - R.box[0]) / 220 + 0.05); p.onBeforeRender = fit; group.add(p); sprites.push(p); } }
    }
    view.relief(group, G.shade || !R.own); card();
  }
  /** Sets a number to its size on the screen, just before it is drawn. */
  function fit() { const k = view.mmPerPx([this.position.x / K, this.position.y / K, this.position.z / K]) * K; this.scale.set(60 * k, 20 * k, 1); this.updateMatrixWorld(true); }

  // ── the card
  const why = (r) => (R.own ? `${GRADES[r.grade].label}${r.source ? `, ${r.source}` : ''}. Nine in ten heights are within ${+r.vertical.toFixed(2)} m of the truth.` : `The surroundings, from ${r.source}${r.date ? `, measured ${r.date}` : ''}: one height every ${r.cell || 30} m, nine in ten within ${r.vertical} m of the truth, roofs and trees included. They are here to look at. The ground under the building is drawn level, and floors, plinth and drawings do not use them. For those, open a survey in File > Site and plot. ${r.credit ? r.credit[0].toUpperCase() + r.credit.slice(1) : ''}`);
  function reading() { if (!G.at || !R) return ['', matchMedia('(pointer:coarse)').matches ? 'Tap the ground for its height' : 'Point at the ground for its height']; const z = R.heightAt(...G.at); if (z == null) return ['', 'No height is known there']; const s = readingStep(R.rec.vertical); return [`${sayHeight(z + R.sea, s)} m`, R.own ? `survey, give or take ${+R.rec.vertical.toFixed(2)} m` : `above sea level, give or take ${Math.round(R.rec.vertical)} m`]; }
  function card() {
    const m = app.model(), show = app.page() === 'model'; el.hidden = !show; if (!show) return; const ib = (id, label, v, act) => h('button', { type: 'button', className: 'btn' + (v ? ' on' : ''), 'aria-pressed': String(!!v), 'data-g': id, text: label, on: { click: act } }), step1 = (d) => h('button', { type: 'button', className: 'ic', 'aria-label': d < 0 ? 'Closer lines' : 'Wider lines', text: d < 0 ? '−' : '+', disabled: STEPS[STEPS.indexOf(step) + d] == null, on: { click: () => { G.step = STEPS[STEPS.indexOf(step) + d]; app.blip(600); draw(); } } });
    const C = []; if (on()) {
      if (!R) C.push(h('p', { className: 'dim', text: G.busy ? 'Getting the heights' : `${G.fault || 'No heights yet.'} ${m?.land?.surface ? '' : 'A survey in File > Site and plot shows here too.'}` }), !G.busy && h('button', { type: 'button', className: 'btn', text: 'Try again', on: { click: () => { G.fault = ''; load(); } } }));
      else { const [a, b] = reading(), tip = h('p', { className: 'tip', hidden: true, text: why(R.rec) }), close = finestStep(R.rec) > step + 1e-9; C.push(h('div', { className: 'gz' }, h('b', { id: 'gz', text: a }), h('span', { id: 'gw', className: 'dim', text: b })), G.shade && h('div', { className: 'gs' }, h('i', { style: `background:${scaleCss(!app.light())}` }, h('u', { id: 'gm', hidden: true })), h('span', { text: sayHeight(ends[0] + R.sea, R.range[1] - R.range[0] < 5 ? 0.1 : 1) }), h('span', { text: `${sayHeight(ends[1] + R.sea, R.range[1] - R.range[0] < 5 ? 0.1 : 1)} m` })), G.lines && h('div', { className: 'gl' }, h('span', { className: 'dim', text: 'A line every' }), step1(-1), h('b', { text: `${step} m` }), step1(1), G.step !== 'auto' && h('button', { type: 'button', className: 'btn', text: 'Auto', on: { click: () => { G.step = 'auto'; draw(); } } })), G.lines && close && h('p', { className: 'warn', text: `Dashed lines are closer than the heights can be trusted. From ${finestStep(R.rec)} m on they hold` }), G.lines && !count && h('p', { className: 'dim', text: 'The ground is too flat for a line at this step' }), h('div', { className: 'gl' }, h('span', { className: 'dim', text: R.own ? `${GRADES[R.rec.grade].label}, good to ${+R.rec.vertical.toFixed(2)}\u00a0m` : `Surroundings, ${R.rec.short || R.rec.source}, good to ${R.rec.vertical}\u00a0m` }), h('button', { type: 'button', className: 'i', 'aria-label': 'Where the heights come from', html: app.icon('info'), on: { click: () => { tip.hidden = !tip.hidden; } } })), tip); }
    }
    el.replaceChildren(...(C.length ? [h('div', { className: 'glass', id: 'gcard' }, ...C.filter(Boolean))] : []), h('div', { className: 'glass bar', id: 'gpill', role: 'group', 'aria-label': 'Ground' }, ib('lines', 'Contours', G.lines, () => set('lines')), ib('shade', 'Heights', G.shade, () => set('shade')))); pin();
  }
  function pin() { const m = document.getElementById('gm'); if (!m || !R) return; const z = G.at ? R.heightAt(...G.at) : null; m.hidden = z == null; if (z != null) m.style.left = `${Math.max(0, Math.min(1, (z - ends[0]) / (ends[1] - ends[0]))) * 100}%`; }
  function set(k, v = !G[k]) { G[k] = v; G.touched = true; G.fault = ''; store.set('contours', G.lines); store.set('heights', G.shade); app.blip(v ? 700 : 480); draw(); }
  /** Where a line of sight meets the ground shown. */
  function meet(x, y) { if (!R) return null; const { o, d } = view.ray(x, y); let p = null; for (let t = 0; t < 900; t += 1) { const q = [o.x + d.x * t, o.y + d.y * t, o.z + d.z * t], z = R.heightAt(q[0], q[1]); if (z != null && q[2] <= z) { let lo = p ?? t, hi = t; for (let i = 0; i < 20; i++) { const k = (lo + hi) / 2, g = R.heightAt(o.x + d.x * k, o.y + d.y * k); if (g != null && o.z + d.z * k <= g) hi = k; else lo = k; } return [o.x + d.x * hi, o.y + d.y * hi]; } p = t; } return null; }
  let due = 0; view.el.addEventListener('pointermove', (e) => { if (!R || !on() || e.pointerType === 'touch' || e.buttons || e.timeStamp < due) return; due = e.timeStamp + 60; read(e.clientX, e.clientY); }); view.el.addEventListener('pointerup', (e) => { if (R && on() && e.pointerType === 'touch') read(e.clientX, e.clientY); });
  function read(x, y) { const p = meet(x, y); if (!p) return; G.at = p; const b = document.getElementById('gz'); if (!b) return; const [q, w] = reading(); b.textContent = q; document.getElementById('gw').textContent = w; pin(); }
  /** For the list of things to show (src/viewlist.js), once it is there. */
  const switches = [{ id: 'contours', label: 'Contour lines', group: 'Ground', on: () => G.lines, set: (v) => set('lines', v) }, { id: 'heights', label: 'Ground shading', group: 'Ground', on: () => G.shade, set: (v) => set('shade', v) }];
  return { draw, card, set, switches, get state() { return { lines: G.lines, shade: G.shade, step, count, own: R?.own, ready: !!R, fault: G.fault, at: G.at, range: R?.range, sea: R?.sea }; } };
}
