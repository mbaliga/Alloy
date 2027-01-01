// Contours and heights on the map and in 3D: two switches that work alone or together, a card that says what they show and how far to trust
// it, the height under the pointer or the finger, and the slope between two points. The heights themselves are in src/ground.js.
import { gridOf } from '../geo.js';
import { groundOf, inventedHeights, packed } from '../ground.js';
import { readSurvey, aboutSurvey } from '../survey.js';
import { plain } from '../say.js';
import { finestStep, autoStep, STEPS, gridFrom } from '../../../packages/site/src/ground.js';
import { gridImage, liftFor, scaleCss, scaleEnds, isMain, sayHeight, readingStep, numberSpots, hollowTicks } from '../../../packages/site/src/relief.js';
import { freeHeights } from '../../../packages/site/net/heights.js';
import { boxAt, clear } from './labels.js';

const PIC = { contours: '<path d="M3 13c2-6 6-9 10-8s8 4 8 8-4 6-9 6-10-1-9-6z"/><path d="M8 12.500c1-3 3-4 5-3.500s3.500 2 3.500 3.700-2 2.600-4.300 2.600S7.500 14.500 8 12.500z"/>', heights: '<path d="M3 19l6-10 4 6 2.500-3.500L21 19z"/><path d="M7.300 12l1.700 1.600 1.600-2"/>', open: '<path d="M7 14l5-5 5 5"/>', shut: '<path d="M7 10l5 5 5-5"/>' };
const pic = (n, s = 18) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PIC[n]}</svg>`;
// heights that were fetched are kept on this device, so the same place opens again without asking
const shelf = { open: () => new Promise((ok, no) => { const r = indexedDB.open('alloy-heights', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), async do(mode, f) { try { const d = await shelf.open(); return await new Promise((ok) => { const r = f(d.transaction('h', mode).objectStore('h')); r.onsuccess = () => ok(r.result ?? null); r.onerror = () => ok(null); }); } catch { return null; } }, get: (k) => shelf.do('readonly', (s) => s.get(k)), async put(k, v) { const all = (await shelf.do('readonly', (s) => s.getAllKeys())) || []; if (all.length >= 8 && !all.includes(k)) await shelf.do('readwrite', (s) => s.delete(all[0])); return shelf.do('readwrite', (s) => s.put(v, k)); } };

/** app: { $, esc, icon, store, map, page(), narrow(), v3(), again3d(), note(), blip(), act(), dialog(), head(), stay() } */
export function createGround(app) {
  const { $, esc, icon, store, map } = app, G = { g: null, lines: store.get('contours') === '1', shade: store.get('heights') === '1', step: 'auto', open: null, busy: null, fault: '', at: null, tie: null }; let base = null, free = null, stepNow = 5, ends = [0, 1], sets = [], pics = null, count = 0, lift = 1;
  const wanted = () => G.lines || G.shade || app.page() === '3d', key = (b) => [...b.origin, ...b.box].map((v) => v.toFixed(4)).join(), dark = () => !document.body.classList.contains('light'), shown = () => ['map', 'walk', '3d'].includes(app.page());

  // ── getting the heights
  async function load(again = false) {
    const b = base; if (!b || G.busy === b || (free && !again)) return; G.busy = b; G.fault = ''; card();
    try { let r = b.source?.from === 'invented' || b.sample ? inventedHeights(b) : await shelf.get(key(b)); if (!r) { const P = gridOf(b); r = packed(await freeHeights(b.box, P.from, { server: store.get('heightserver') || '' })); shelf.put(key(b), r); } if (base !== b) return; free = r; } catch (e) { if (base === b) G.fault = e instanceof TypeError ? 'This page cannot reach the height server. Check the connection.' : plain(e, 'The heights did not arrive.'); } finally { if (G.busy === b) G.busy = null; } if (base === b && (free || b.ground?.surveys?.length)) { app.head(); const f = G.fault; make(); G.fault = G.fault || f; } else card();
  }
  function make() { try { G.g = groundOf(base, base.ground?.free || free); } catch (e) { G.g = null; G.fault = plain(e, 'These heights cannot be drawn.'); } pics = null; sets = []; if (G.g) { const f = G.g.base || G.g.patches[0].grid || gridFrom(G.g.patches[0].box, 5, (x, y) => G.g.patches[0].heightAt(x, y)); lift = liftFor(f); ends = scaleEnds(G.g.range(base.box) || G.g.range(), (G.g.free || G.g.patches[0].rec).relative || 0.5); } relief(true); }
  /** Called whenever the plan changes: a new area, a survey added or taken back. */
  function follow(p) { const b = p.base; if (base === b) return; const same = base && key(base) === key(b), was = base?.ground; base = b; if (!same) { free = null; G.at = G.tie = null; G.step = 'auto'; } if (same && was === b.ground) return; G.g = null; if (b.ground?.free || (b.ground?.surveys?.length && (free || !wanted()))) make(); else if (free) make(); else { relief(true); if (wanted()) load(); } }

  // ── what is drawn
  const px = () => (app.page() === '3d' ? Math.max(0.25, 900 / Math.hypot(base.box[2] - base.box[0], base.box[3] - base.box[1])) : map.tr().k), finest = () => Math.min(...[G.g.free, ...G.g.patches.map((p) => p.rec)].filter(Boolean).map(finestStep));
  function prepare() {
    if (!G.g || !G.lines) { sets = []; return; } const s = G.step === 'auto' ? autoStep({ slope: G.g.slope, perM: px(), finest: G.g.free ? finestStep(G.g.free) : finest(), relief: ends[1] - ends[0] }) : G.step; if (sets.length && s === stepNow && sets.g === G.g) return; stepNow = s;
    const all = G.g.contours(s), within = all.filter((c) => c.line.some((q) => q[0] > base.box[0] && q[0] < base.box[2] && q[1] > base.box[1] && q[1] < base.box[3])), n = new Set(within.map((c) => c.z)).size; count = n; sets = [];
    for (const main of [false, true]) for (const fine of [false, true]) { const l = all.filter((c) => isMain(c.z, s, n > 5 ? Infinity : n) === main && finestStep(c.rec) > s + 1e-9 === fine); if (l.length) sets.push({ main, dash: fine, lines: l, number: main || n <= 8, width: main ? 2 : 1.1, opacity: main ? 0.95 : 0.6, path: pathOf(l) }); } sets.g = G.g;
  }
  const pathOf = (l) => { const p = new Path2D(); for (const c of l) { c.line.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); if (c.closed) p.closePath(); } return p; };
  function pictures() {
    const d = dark(); if (pics?.d === d) return pics.l; const one = (g) => { const im = gridImage(g, { ends, dark: d, lift }), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').putImageData(new ImageData(im.data, im.width, im.height), 0, 0); return { c, x: g.x0 - g.dx / 2, y: g.y0 + (g.ny - 0.5) * g.dx, w: g.nx * g.dx, h: g.ny * g.dx }; };
    const l = []; if (G.g.base) l.push(one(G.g.base)); for (const p of [...G.g.patches].reverse()) l.push(one(p.grid || gridFrom(p.box, Math.max(0.2, Math.max(p.box[2] - p.box[0], p.box[3] - p.box[1]) / 500), (x, y) => p.heightAt(x, y)))); pics = { d, l }; return l;
  }
  const hook = {
    get shade() { return G.shade && !!G.g; },
    under(x, t, d) { if (!hook.shade) return; x.save(); x.setTransform(d, 0, 0, d, 0, 0); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; if (map.tl) x.globalAlpha = 0.75; for (const p of pictures()) x.drawImage(p.c, t.x + p.x * t.k, t.y - p.y * t.k, p.w * t.k, p.h * t.k); x.restore(); },
    over(x, t, d) {
      const C = map.c, u = 1 / t.k; if (!G.g || !(G.lines || G.shade)) return; x.save(); x.setTransform(t.k * d, 0, 0, -t.k * d, t.x * d, t.y * d); x.lineJoin = x.lineCap = 'round'; for (const p of G.g.patches) { const e = p.edge || p.rec.edge; x.beginPath(); if (e) { e.forEach((q, i) => (i ? x.lineTo(...q) : x.moveTo(...q))); x.closePath(); } else if (p.rec.grid) x.rect(p.box[0], p.box[1], p.box[2] - p.box[0], p.box[3] - p.box[1]); x.strokeStyle = C.ink; x.globalAlpha = 0.55; x.lineWidth = 1.2 * u; x.setLineDash([1 * u, 5 * u]); x.stroke(); x.setLineDash([]); x.globalAlpha = 1; } if (!G.lines) { x.restore(); hook.haze(x, t, d); return; } prepare();
      for (const s of sets) { x.strokeStyle = C.ground; x.globalAlpha = 0.5; x.lineWidth = (s.width + 2) * u; x.stroke(s.path); } for (const s of sets) { x.strokeStyle = C.ink; x.globalAlpha = s.opacity; x.lineWidth = s.width * u; if (s.dash) x.setLineDash([6 * u, 5 * u]); x.stroke(s.path); x.setLineDash([]); }
      x.globalAlpha = 0.9; x.lineWidth = 1.2 * u; x.beginPath(); for (const s of sets) for (const c of s.lines) if (c.hollow) for (const [a, b] of hollowTicks(c.line, 22 * u, 7 * u)) { x.moveTo(...a); x.lineTo(...b); } x.stroke(); x.restore(); hook.haze(x, t, d);
    },
    /** Where the heights end they fade into the page, so that the map has no edge to it. */
    haze(x, t, d) {
      if (!G.g.base) return; const b = G.g.box, c = base.box, w = map.w, h = map.h, X = (v) => t.x + v * t.k, Y = (v) => t.y - v * t.k, far = 2 * (w + h); x.save(); x.setTransform(d, 0, 0, d, 0, 0); x.globalCompositeOperation = 'destination-out';
      for (const [end, from, across] of [[X(b[0]), X(c[0]), true], [X(b[2]), X(c[2]), true], [Y(b[1]), Y(c[1]), false], [Y(b[3]), Y(c[3]), false]]) {
        const s = Math.sign(end - from) || 1, near = end - s * Math.min(Math.abs(end - from) * 0.75, 260), g = across ? x.createLinearGradient(near, 0, end - s, 0) : x.createLinearGradient(0, near, 0, end - s); for (const [q, a] of [[0, 0], [0.35, 0.16], [0.7, 0.68], [1, 1]]) g.addColorStop(q, `rgba(0,0,0,${a})`);
        x.fillStyle = g; const lo = s > 0 ? near : near - far, [l, r] = across ? [lo, 0] : [0, lo]; if (across) x.fillRect(l, 0, far, h); else x.fillRect(0, r, w, far);
      } x.restore();
    },
    numbers(x, t, used) {
      if (!G.g || !G.lines) return; const C = map.c; x.save(); x.font = `600 11px ${C.mono}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; for (const s of sets) if (s.number) for (const c of s.lines) { const n = sayHeight(c.z, stepNow), w = x.measureText(n).width; for (const q of numberSpots(c.line, c.closed, 300 / t.k, (w + 8) / t.k)) { const X = t.x + q.x * t.k, Y = t.y - q.y * t.k; const at = boxAt(X, Y, w, 14, q.a), o = G.g.base ? G.g.box : null, m = o && 0.25 * (base.box[0] - o[0]); if (X < 0 || Y < 0 || X > map.w || Y > map.h || (o && (q.x < o[0] + m || q.y < o[1] + m || q.x > o[2] - m || q.y > o[3] - m)) || !clear(at, used, 6)) continue; used.push(at); x.save(); x.translate(X, Y); x.rotate(-q.a); x.lineWidth = 4.5; x.strokeStyle = C.ground; x.strokeText(n, 0, 0); x.fillStyle = C.ink; x.fillText(n, 0, 0); x.restore(); } } x.restore();
    },
    /** The spot whose height is shown, and the two points of a slope. */
    marks(x, t) { const C = map.c, S = (p) => [t.x + p[0] * t.k, t.y - p[1] * t.k], dot = (p, r) => { x.beginPath(); x.arc(...S(p), r, 0, 7); x.fillStyle = C.ground; x.fill(); x.lineWidth = 2; x.strokeStyle = C.ink; x.stroke(); }; if (!G.g) return; if (G.tie) { const [a, b] = G.tie.pts; if (a && b) { x.beginPath(); x.moveTo(...S(a)); x.lineTo(...S(b)); x.lineWidth = 5; x.strokeStyle = C.ground; x.stroke(); x.lineWidth = 2; x.strokeStyle = C.ink; x.stroke(); } for (const p of G.tie.pts) dot(p, 6); } else if (G.at?.touch && (G.lines || G.shade)) dot(G.at.p, 5); },
  };
  map.o.ground = hook;
  /** Gives the 3D view what it needs and has it drawn. `fresh` = the shape of the ground changed, so the streets have to be laid again. */
  function relief(fresh = false) { map.dirty = true; const v = app.v3(); if (v) { v.ground = give(); if (app.page() === '3d' && v.data) { if (fresh) app.again3d(); else v.relief(); } } card(); }
  function give() { if (!G.g) return null; prepare(); return { g: G.g, lines: G.lines, shade: G.shade, ends, lift, sets, step: stepNow, ink: map.c.ink, halo: map.c.ground }; }

  // ── the card
  const why = (r) => (r.invented ? 'This district and its ground are made up.' : `${r.source}${r.date ? `, measured ${r.date}` : ''}.${r.cell ? ` One height every ${r.cell} m, so a street or a single plot is finer than it can show.` : ''} Nine in ten heights are within ${+r.vertical.toFixed(2)} m of the truth${r.relative ? `, and within ${+r.relative.toFixed(2)} m of each other nearby` : ''}.${r.surface ? ' Roofs and trees are part of it, so built-up streets read a little high.' : ''} Heights are above ${r.datum || 'the survey’s own zero'}.${r.credit ? ` ${r.credit[0].toUpperCase()}${r.credit.slice(1)}` : ''}`);
  const num = (z, r) => `${sayHeight(z, readingStep(r.vertical))} m`;
  function reading() {
    if (G.tie) { const [a, b] = G.tie.pts, m = a && b && G.g.between(a, b); if (!m) return ['', a ? 'Now the second point' : 'Tap the first point']; const s = Math.abs(m.slope), sure = Math.abs(m.rise) > m.vertical, st = readingStep(m.vertical); return [`${(s * 100).toFixed(s < 0.1 ? 1 : 0)} %`, `${m.rise < 0 ? 'down' : 'up'} ${sayHeight(Math.abs(m.rise), st)} m over ${Math.round(m.run).toLocaleString('en')} m${s > 0.005 ? `, 1\u00a0in\u00a0${Math.round(1 / s)}` : ''}${sure ? '' : '. That is less than these heights can tell apart'}`]; }
    if (!G.at) return ['', matchMedia('(pointer:coarse)').matches ? 'Tap the ground for its height' : 'Point at the ground for its height']; const o = G.g.at(...G.at.p); return o ? [num(o.z, o.from), o.from.invented ? 'above an invented sea' : `${o.from.grade === 'C' ? `give or take ${Math.round(o.from.vertical)} m` : `survey, give or take ${+o.from.vertical.toFixed(2)} m`}${o.shift ? `, ${sayHeight(o.z - o.shift, readingStep(o.from.vertical))} on its own zero` : ''}`] : ['', 'No height is known there'];
  }
  function profile() { const [a, b] = G.tie?.pts || [], m = a && b && G.g.between(a, b, 80); if (!m || m.line.length < 3) return ''; const z = m.line.map((p) => p[1]), lo = Math.min(...z), hi = Math.max(...z), H = Math.max(hi - lo, 2 * m.vertical, 1), mid = (lo + hi) / 2, P = m.line.map(([d, h]) => `${((d / m.run) * 100).toFixed(1)} ${(20 - ((h - mid) / H) * 32).toFixed(1)}`); return `<svg class="cut" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="The ground along the line"><path d="M0 40L${P.join('L')}L100 40Z" fill="var(--glass2)"/><path d="M${P.join('L')}" fill="none" stroke="var(--ink)" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`; }
  const openNow = () => G.open ?? !app.narrow();
  const card = () => app.stay(drawCard);
  function drawCard() {
    const el = $('#gnd'); if (!el) return; el.hidden = !shown(); if (el.hidden) return; const on = G.lines || G.shade; $('#gpill').innerHTML = [['contours', 'Contours', G.lines], ['heights', 'Heights', G.shade]].map(([id, t, v]) => `<button class="tab ${v ? 'on' : ''}" data-act="${id}" aria-pressed="${v}">${pic(id)}<span>${t}</span></button>`).join('');
    const c = $('#gcard'); c.hidden = !(on || G.tie); if (c.hidden) return; const r0 = $('#gcard .more')?.scrollTop; if (!G.g) { c.innerHTML = `<div class="gz"><span>${G.busy ? 'Getting the heights' : esc(G.fault || 'There are no heights here yet')}</span></div>${G.busy ? '' : '<div class="chips"><button class="chip" data-act="groundagain">Try again</button><button class="chip" data-act="groundadd">Add heights</button></div>'}`; return; }
    prepare(); const [big, small] = reading(), wide = openNow(), f = finest(), trust = G.g.free ? finestStep(G.g.free) : f, more = STEPS.indexOf(stepNow), rec = G.g.free || G.g.patches[0].rec, hollow = G.lines && sets.some((s) => s.lines.some((q) => q.hollow));
    c.innerHTML = `<div class="gz" aria-live="polite"><b id="gz">${big}</b><span id="gw">${esc(small)}</span><button class="ib" data-act="groundopen" aria-expanded="${wide}" aria-label="${wide ? 'Fewer details' : 'More details'}">${pic(wide ? 'shut' : 'open')}</button></div>${G.tie ? profile() : ''}
${G.shade ? `<div class="scale"><i style="background:${scaleCss(dark())}"><u id="gm" hidden></u></i><span>${sayHeight(ends[0])}</span><span>${sayHeight((ends[0] + ends[1]) / 2)}</span><span>${sayHeight(ends[1])} m</span></div>` : ''}
${G.lines ? `<div class="k"><svg width="30" height="12" aria-hidden="true"><path d="M1 6h28" stroke="var(--ink)" stroke-width="1.6" ${stepNow < trust ? 'stroke-dasharray="6 5"' : ''}/></svg><span>A line every</span><div class="step"><button data-act="groundstep" data-by="-1" aria-label="Closer lines" ${more > 0 ? '' : 'disabled'}>${icon('minus', 16)}</button><span class="n">${stepNow} m</span><button data-act="groundstep" data-by="1" aria-label="Wider lines" ${more < STEPS.length - 1 ? '' : 'disabled'}>${icon('plus', 16)}</button></div>${G.step === 'auto' ? '' : '<button class="chip" data-act="groundauto">Auto</button>'}</div>${stepNow < trust - 1e-9 && G.g.free ? `<p class="warnline">Dashed lines are closer than the heights can be trusted. From ${trust} m on they hold.</p>` : ''}${count ? '' : '<p class="sub">The ground here is too flat for a line at this step.</p>'}` : ''}
${wide ? `<div class="more">${hollow ? '<div class="k"><svg width="30" height="16" aria-hidden="true"><path d="M1 5h28M6 5v6M15 5v6M24 5v6" stroke="var(--ink)" stroke-width="1.5" fill="none"/></svg><span>Strokes point down into a hollow</span></div>' : ''}<div class="k"><span>${esc(rec.short || rec.source || 'Survey')}${rec.date && !rec.invented ? `, ${esc(rec.date)}` : ''}${rec.invented ? ' ground' : `, good to ${+rec.vertical.toFixed(2)}\u00a0m`}</span><button class="i" data-tip="${esc(why(rec))}" aria-label="Where the heights come from">i</button></div>${(base.ground?.surveys || []).map((s) => `<div class="k"><span>${esc(s.name || s.source || 'Survey')}, good to ${+s.vertical.toFixed(2)}\u00a0m</span><button class="i" data-tip="${esc(why(s) + (s.local ? ' It has its own zero, so Plan moved it as one piece onto the free heights.' : '') + ' The free heights around it are bent to meet it.')}" aria-label="About this survey">i</button><button class="ib" data-act="groundoff" data-id="${esc(s.id)}" aria-label="Remove this survey">${icon('trash', 16)}</button></div>`).join('')}<div class="chips"><button class="chip ${G.tie ? 'on' : ''}" data-act="slope" aria-pressed="${!!G.tie}">Slope</button><button class="chip" data-act="groundadd">Add heights</button></div></div>` : ''}`;
    if (r0) { const m = $('#gcard .more'); if (m) m.scrollTop = r0; } pin();
  }
  /** Moves the mark on the scale to the height being read. */
  function pin() { const m = $('#gm'); if (!m || !G.g) return; const z = G.at && !G.tie ? G.g.heightAt(...G.at.p) : null; m.hidden = z == null; if (z != null) m.style.left = `${Math.max(0, Math.min(1, (z - ends[0]) / (ends[1] - ends[0]))) * 100}%`; }
  function read(p, touch) { if (!G.g || !(G.lines || G.shade || G.tie) || !p) return; G.at = { p, touch }; const b = $('#gz'); if (!b) return card(); const [big, small] = reading(); b.textContent = big; $('#gw').textContent = small; pin(); }
  function tap(p) { if (!G.tie) return false; if (G.tie.pts.length >= 2) G.tie.pts = []; G.tie.pts.push(p.slice(0, 2)); app.blip(560 + 120 * G.tie.pts.length); card(); return true; }

  // ── the pointer, on the map and in 3D
  const m = $('#map'), here = (e) => { const b = m.getBoundingClientRect(); return map.toWorld(e.clientX - b.left, e.clientY - b.top); }; let from = null, due = 0;
  m.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' && !e.buttons && map.data) read(here(e), false); });
  const pick = map.on.select; map.on.select = (s) => { if (tap(map.tap)) return; if (matchMedia('(pointer:coarse)').matches) read(map.tap, true); pick(s); };
  const t3 = $('#v3d'); t3.addEventListener('pointerdown', (e) => { from = e.isPrimary ? [e.clientX, e.clientY] : null; }, true); t3.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch' || e.buttons || e.timeStamp < due) return; due = e.timeStamp + 40; read(app.v3()?.spot(e.clientX, e.clientY), false); }); t3.addEventListener('pointerup', (e) => { if (!from || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) return; const p = app.v3()?.spot(e.clientX, e.clientY); if (p && !tap(p)) read(p, true); });

  function set(what, v) { G[what] = v; store.set(what === 'lines' ? 'contours' : 'heights', v ? '1' : '0'); if (!v && !G.lines && !G.shade) G.tie = null; if (v && !G.g) load(); app.head(); relief(); }
  const acts = {
    contours: () => { app.blip(G.lines ? 480 : 700); set('lines', !G.lines); }, heights: () => { app.blip(G.shade ? 480 : 700); set('shade', !G.shade); }, groundopen: () => { G.open = !openNow(); app.blip(600); card(); }, groundagain: () => load(true),
    groundstep: (d) => { const i = STEPS.indexOf(stepNow) + Number(d.by); if (STEPS[i] == null) return; G.step = STEPS[i]; app.blip(600); relief(); }, groundauto: () => { G.step = 'auto'; app.blip(600); relief(); }, slope: () => { G.tie = G.tie ? null : { pts: [] }; app.blip(640); card(); map.dirty = true; if (G.tie && app.narrow()) { G.open = false; card(); } },
    groundoff: (d) => app.act([{ op: 'remove_ground', id: d.id }]), groundadd: () => bring(), groundput: () => put(),
  };

  // ── heights of one's own: a file is read and shown first, and goes in when the person says so
  let found = null;
  function bring(f) {
    found = null; app.dialog(`<h2>Add heights</h2><p class="sub">A survey takes the place of the free heights where it covers.</p><div class="f one"><label for="gg">How they were measured</label><select id="gg"><option value="A">On the ground, by a surveyor</option><option value="B">Laser or drone</option><option value="C">Satellite</option></select></div><label class="swf" style="gap:12px;cursor:pointer"><input type="checkbox" id="gl">They start from a bench mark on site, not sea level</label><p id="gsee" role="status" style="margin-top:12px" hidden></p><p class="warnline" id="gerr" role="alert"></p><div class="chips acts"><button type="button" class="btn" id="gput" data-act="groundput" hidden>Add them</button><label class="btn" id="gopen">Open a file<input class="vh" type="file" id="gfile" accept=".csv,.txt,.xyz,.pts"></label></div><p class="sub" style="margin:14px 0 0">What the file holds <button type="button" class="i" data-tip="One height to a line, with a heading such as Point, Easting, Northing, Elevation, or without one. Places can be metres from the middle of the map, latitude and longitude, or UTM on WGS 84. The file stays on this device." aria-label="What is this?">i</button></p>`); if (f) take(f);
  }
  async function take(f) { const el = $('#gsee'), err = $('#gerr'); found = null; err.textContent = ''; el.hidden = false; el.textContent = `Reading ${f.name}`; try { found = { ...readSurvey(await f.text(), base), file: f.name }; } catch (e) { err.textContent = plain(e, 'This file cannot be read as heights.'); } show(); }
  function show() {
    const el = $('#gsee'); if (!el) return; el.hidden = !found; $('#gput').hidden = !found; $('#gopen').classList.toggle('quiet', !!found); $('#gopen').firstChild.textContent = found ? 'Another file' : 'Open a file'; if (!found) return;
    let F = null; try { F = free || base.ground?.free ? groundOf({ ground: {} }, base.ground?.free || free) : null; } catch { /* nothing to hold them against */ } const a = aboutSurvey(found, { box: base.box, free: F && ((x, y) => F.heightAt(x, y)), local: $('#gl').checked }); el.textContent = `${found.file}: ${a.text}`; $('#gerr').textContent = a.warn;
  }
  function put() { if (!found) return; const r = app.act([{ op: 'add_ground', ground: { name: found.file.replace(/\.\w+$/, ''), grade: $('#gg').value, source: found.file, points: found.points, local: $('#gl').checked } }]); if (r.errors.length) { $('#gerr').textContent = r.errors[0]; return; } found = null; $('#dlg').close(); if (!G.lines && !G.shade) set('lines', true); }
  document.addEventListener('change', (e) => { if (e.target.id === 'gfile' && e.target.files[0]) { take(e.target.files[0]); e.target.value = ''; } if (e.target.id === 'gl') show(); });
  let kq = 0; map.map.on('zoomend', () => { if (G.lines && G.step === 'auto' && G.g) { clearTimeout(kq); kq = setTimeout(() => { card(); }, 120); } });

  /** Plain words about the ground, or null when they are about something else. Only whole requests: every word has to belong. */
  function words(text) {
    const t = ` ${String(text).toLowerCase().replace(/(\d)\s*m\b/g, '$1 m').replace(/[^\p{L}\p{N}.]+/gu, ' ').trim()} `, rest = t.replace(/ \d+(\.\d+)? (?=(m|metres?|meters?) )/g, ' ').replace(/\b(show|hide|turn|switch|put|on|off|the|me|please|with|and|no|without|only|contours?|lines?|every|at|m|met(?:er|re)s?|numbers|of|ground|heights?|terrain|elevations?|depressions?|shad(?:ed?|ing)|relief|highs?|lows?|map|as|well|land|slopes?|measure|a|between|two|points)\b/g, '').trim(); if (rest || !/ (contours?|contour lines?|heights?|terrain|elevations?|relief|slopes?|shading) /.test(t)) return null;
    const off = / (hide|off|no|without) /.test(t), lines = / contours? /.test(t), shade = / (heights?|terrain|elevations?|relief|shading|shaded) /.test(t), step = t.match(/ (\d+(?:\.\d+)?) (?:m|metres?|meters?) /); if (/ slopes? /.test(t) && !lines && !shade) { if (!G.lines && !G.shade) set('shade', true); G.tie = { pts: [] }; card(); return 'Tap two points for the slope between them.'; }
    if (step && lines) { const s = STEPS.find((q) => Math.abs(q - step[1]) < 1e-9); if (!s) return `Lines can be ${STEPS.join(', ')} m apart.`; G.step = s; } if (lines) set('lines', !off); if (shade) set('shade', !off); return `${[lines && 'Contours', shade && 'Heights'].filter(Boolean).join(' and ')} ${off ? 'off' : 'on'}${step && lines ? `, every ${step[1]} m` : ''}.`;
  }
  return { follow, relief, card, words, acts, give, bring, wants: () => { if (wanted() && !G.g) load(); }, get state() { return { ...G, step: stepNow, auto: G.step === 'auto', count, sets, ends, free: base?.ground?.free || free }; }, read, tap, load,
    /** Ends the measuring of a slope, so that what is picked next is picked and not measured to. */
    untie: () => { if (G.tie) { G.tie = null; map.dirty = true; card(); } },
    /** The plan with its free heights, for a file that can be opened without a connection. */
    whole: (p) => (free && !p.base.ground?.free ? { ...p, base: { ...p.base, ground: { ...p.base.ground, free } } } : p),
    credit: () => { const f = base?.ground?.free || free; return f && !f.invented && (G.lines || G.shade || app.page() === '3d') ? `Heights: ${f.short || f.source}` : ''; }, /** The notice that has to go with a picture of the heights, along its lower edge. */
    stamp(x, c, map) { const f = base?.ground?.free || free; if (!f || f.invented || !f.credit || !G.g || !(G.lines || G.shade || app.page() === '3d')) return; const k = map.dpr, t = `Heights ${f.credit}`; x.font = `${9 * k}px sans-serif`; const lines = []; let l = ''; for (const w of t.split(' ')) { if (x.measureText(`${l} ${w}`).width > c.width - 24 * k) { lines.push(l); l = w; } else l = l ? `${l} ${w}` : w; } lines.push(l); const h = (lines.length * 12 + 6) * k, y = c.height - 28 * k - h; x.globalAlpha = 0.85; x.fillStyle = map.c.ground; x.fillRect(0, y, c.width, h); x.globalAlpha = 1; x.fillStyle = map.c.ink; lines.forEach((q, i) => x.fillText(q, 12 * k, y + (12 * i + 12) * k)); } };
}
