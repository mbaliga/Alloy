// The building as IFC4 (reference-view style): spatial structure, walls with openings and the doors and windows that fill them, slabs,
// roofs, stairs, columns, volumes as proxies, spaces, materials and base quantities. Millimetres. A part keeps its id for as long as it lives:
// ids come from the building's own id and the part's, never from a name.
import { MATERIALS } from './doc.js';
import { missing, outdoors, OPEN } from './resolve.js';
import { dormerPane } from './parts.js';
import { volumeOf } from './volumes.js';
import { across } from './path.js';
import { area, along, dot, left, mid, mul, sub } from './geom.js';

const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
/** A stable 22-character IFC id from a seed (128 bits of four FNV-1a rounds: an id, not a secret). */
export function guid(seed) {
  const w = [0, 1, 2, 3].map((k) => { let h = 0x811c9dc5 ^ (k * 0x9e3779b1); for (const c of `${k}|${seed}`) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193); h ^= h >>> 13; } return h >>> 0; });
  let n = w.reduce((a, x) => (a << 32n) | BigInt(x), 0n), s = ''; for (let i = 0; i < 22; i++) { s = B64[Number(n & 63n)] + s; n >>= 6n; } return s;
}
const str = (s) => "'" + [...String(s)].map((c) => { const x = c.codePointAt(0); return c === "'" ? "''" : c === '\\' ? '\\\\' : x >= 32 && x < 127 ? c : x < 0x10000 ? `\\X2\\${x.toString(16).toUpperCase().padStart(4, '0')}\\X0\\` : `\\X4\\${x.toString(16).toUpperCase().padStart(8, '0')}\\X0\\`; }).join('') + "'";
const num = (v) => { const s = String(Math.round(v * 1e5) / 1e5); return s.includes('e') ? '0.' : s.includes('.') ? s : s + '.'; };

export function ifc(model, bodies, { stamp = '2026-01-01T00:00:00', key = model.doc.uid } = {}) {
  const L = [], put = (s) => { L.push(`#${L.length + 1}=${s};`); return `#${L.length}`; }, G = (x) => str(guid(`${key}|${x}`)), P3 = (p) => put(`IFCCARTESIANPOINT((${p.map(num).join(',')}))`), D3 = (p) => put(`IFCDIRECTION((${p.map(num).join(',')}))`), doc = model.doc;
  const O = P3([0, 0, 0]), Z = D3([0, 0, 1]), X = D3([1, 0, 0]), axis = (o = O) => put(`IFCAXIS2PLACEMENT3D(${o},${Z},${X})`), W0 = axis(), nr = doc.site.north * Math.PI / 180, ND = put(`IFCDIRECTION((${num(Math.sin(nr))},${num(Math.cos(nr))}))`);
  const org = put("IFCORGANIZATION($,'Alloy',$,$,$)"), per = put("IFCPERSON($,'','',$,$,$,$,$)"), po = put(`IFCPERSONANDORGANIZATION(${per},${org},$)`), app = put(`IFCAPPLICATION(${org},'0.1','Alloy Build','alloy-build')`), H = put(`IFCOWNERHISTORY(${po},${app},$,.NOCHANGE.,$,$,$,${Math.floor(Date.parse(stamp + 'Z') / 1000)})`);
  const units = put(`IFCUNITASSIGNMENT((${[put('IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)'), put('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)'), put('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)'), put('IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)')].join(',')}))`);
  const ctx = put(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${W0},${ND})`), body = put(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`), refc = put(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Reference','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`), foot = put(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Axis','Model',*,*,*,*,${ctx},$,.GRAPH_VIEW.,$)`);
  const proj = put(`IFCPROJECT(${G('project')},${H},${str(doc.name)},${missing(model) ? str(missing(model)) : '$'},$,$,$,(${ctx}),${units})`), place = (rel, z = 0) => put(`IFCLOCALPLACEMENT(${rel},${z ? axis(P3([0, 0, z])) : W0})`);
  const deg = (v) => { const s = v < 0 ? -1 : 1, a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60); return `(${s * d},${s * m},${s * Math.floor(((a - d) * 60 - m) * 60)})`; };
  const land = model.land, plotRep = land?.plot ? put(`IFCPRODUCTDEFINITIONSHAPE($,$,(${put(`IFCSHAPEREPRESENTATION(${put(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('FootPrint','Model',*,*,*,*,${ctx},$,.PLAN_VIEW.,$)`)},'FootPrint','Curve2D',(${put(`IFCPOLYLINE((${[...land.plot.outline, land.plot.outline[0]].map((p) => put(`IFCCARTESIANPOINT((${num(p[0])},${num(p[1])}))`)).join(',')}))`)}))`)}))`) : '$';
  const sp = place('$'), S0 = doc.site, sure = !!S0.sure, zero = land?.site.frame?.height ? land.site.frame.height * 1000 : null, // the survey's height of the plan's 0
     site = put(`IFCSITE(${G('site')},${H},${str((sure && S0.place) || 'Site')},$,$,${sp},${plotRep},$,.ELEMENT.,${sure ? `${deg(S0.lat)},${deg(S0.lon)}` : '$,$'},${zero == null ? '$' : num(zero)},$,$)`), bp = place(sp), bld = put(`IFCBUILDING(${G('building')},${H},${str(doc.name)},$,$,${bp},$,$,.ELEMENT.,${zero == null ? '$' : num(zero)},${num(model.ground + (zero || 0))},$)`);
  const st = model.levels.map((l) => { const p = place(bp, l.elev); return { l, p, id: put(`IFCBUILDINGSTOREY(${G('level' + l.id)},${H},${str(l.name)},$,$,${p},$,$,.ELEMENT.,${num(l.elev)})`), has: [], rooms: [] }; }), S = new Map(st.map((s) => [s.l.id, s]));
  put(`IFCRELAGGREGATES(${G('ra1')},${H},$,$,${proj},(${site}))`); put(`IFCRELAGGREGATES(${G('ra2')},${H},$,$,${site},(${bld}))`); put(`IFCRELAGGREGATES(${G('ra3')},${H},$,$,${bld},(${st.map((s) => s.id).join(',')}))`);
  const F = land?.site.frame; if (F && !F.unread) { const a = F.north * Math.PI / 180, crs = put(`IFCPROJECTEDCRS('EPSG:${F.epsg}',$,'WGS84',${F.datum ? str(F.datum) : '$'},'UTM',${str(`${F.epsg % 100}${F.epsg > 32700 ? 'S' : 'N'}`)},${put('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')})`); put(`IFCMAPCONVERSION(${ctx},${crs},${num(F.e)},${num(F.n)},${num(F.height)},${num(Math.cos(a))},${num(Math.sin(a))},0.001)`); }
  if (land?.surface) { const S = land.surface, fs = put(`IFCTRIANGULATEDFACESET(${put(`IFCCARTESIANPOINTLIST3D((${S.points.map((p) => `(${p.map((v) => num(v * 1000)).join(',')})`).join(',')}))`)},$,.F.,(${S.triangles.map((t) => `(${t.map((i) => i + 1).join(',')})`).join(',')}),$)`), g = put(`IFCGEOGRAPHICELEMENT(${G('ground')},${H},'Ground',$,$,${place(sp)},${put(`IFCPRODUCTDEFINITIONSHAPE($,$,(${put(`IFCSHAPEREPRESENTATION(${body},'Body','Tessellation',(${fs}))`)}))`)},$,.TERRAIN.)`); put(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G('cs')},${H},$,$,(${g}),${site})`); }
  const styles = new Map(), mats = new Map(), sets = new Map();
  const style = (m) => { if (!styles.has(m)) { const c = MATERIALS[m].color, v = [1, 3, 5].map((i) => num(parseInt(c.slice(i, i + 2), 16) / 255)); styles.set(m, put(`IFCSURFACESTYLE(${str(MATERIALS[m].label)},.BOTH.,(${put(`IFCSURFACESTYLESHADING(${put(`IFCCOLOURRGB($,${v.join(',')})`)},${m === 'glass' ? '0.6' : '0.'})`)}))`)); } return styles.get(m); };
  const paint = (it, m) => put(`IFCSTYLEDITEM(${it},(${style(m)}),$)`), rep = (items, type, ref) => put(`IFCSHAPEREPRESENTATION(${ref ? `${refc},'Reference'` : `${body},'Body'`},'${type}',(${items.join(',')}))`), shape = (r) => put(`IFCPRODUCTDEFINITIONSHAPE($,$,(${r.join(',')}))`);
  const ring = (pts) => put(`IFCPOLYLINE((${[...pts, pts[0]].map((p) => put(`IFCCARTESIANPOINT((${num(p[0])},${num(p[1])}))`)).join(',')}))`);
  const prism = (pts, z, h, holes = []) => { const pl = ring(pts), prof = holes.length ? `IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,${pl},(${holes.map(ring).join(',')}))` : `IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${pl})`; return put(`IFCEXTRUDEDAREASOLID(${put(prof)},${z ? axis(P3([0, 0, z])) : W0},${Z},${num(h)})`); };
  /** A part's own place: its origin, and the direction on plan its x axis takes. */
  const spot = (rel, p, x) => put(`IFCLOCALPLACEMENT(${rel},${put(`IFCAXIS2PLACEMENT3D(${P3(p)},${Z},${D3([...x, 0])})`)})`);
  const mesh = (b, z, F) => { const own = F ? (p) => { const d = sub(p, F.p); return [dot(d, F.x), dot(d, left(F.x)), p[2] - F.p[2]]; } : (p) => [p[0], p[1], p[2] - z];
    const m = new Map(), pts = [], id = new Array(b.mesh.pos.length / 3); for (let i = 0; i < id.length; i++) { const p = own([0, 1, 2].map((k) => b.mesh.pos[i * 3 + k])).map(num).join(','); if (!m.has(p)) { m.set(p, pts.length + 1); pts.push(`(${p})`); } id[i] = m.get(p); } const f = []; for (let i = 0; i < b.mesh.idx.length; i += 3) { const t = [0, 1, 2].map((k) => id[b.mesh.idx[i + k]]); if (new Set(t).size === 3) f.push(`(${t.join(',')})`); } return put(`IFCTRIANGULATEDFACESET(${put(`IFCCARTESIANPOINTLIST3D((${pts.join(',')}))`)},$,.T.,(${f.join(',')}),$)`); };
  const qty = (id, what, list) => { const q = list.map(([k, n, v]) => put(`IFCQUANTITY${k}(${str(n)},$,$,${num(v)},$)`)); const e = put(`IFCELEMENTQUANTITY(${G('q' + id)},${H},${str(what)},$,$,(${q.join(',')}))`); return e; }, rel = (id, el, def) => put(`IFCRELDEFINESBYPROPERTIES(${G('rq' + id)},${H},$,$,(${el}),${def})`);
  const pset = (id, name, list) => put(`IFCPROPERTYSET(${G('p' + id)},${H},${str(name)},$,(${list.map(([k, t, v]) => put(`IFCPROPERTYSINGLEVALUE(${str(k)},$,${t}(${v}),$)`)).join(',')}))`);
  const of = (id) => bodies.filter((b) => b.id === id), vol = (id) => volumeOf(bodies, id), mat = (m, el) => { if (!mats.has(m)) mats.set(m, []); mats.get(m).push(el); }, name = (o, t) => str(o.name || `${t} ${o.id}`);
  const meshes = (o, z, F, only = () => true) => { const bs = of(o.id).filter(only), items = bs.map((b) => { const it = mesh(b, z, F); paint(it, b.mat); return it; }); return items.length ? shape([rep(items, 'Tessellation')]) : '$'; };
  for (const o of model.items) {
    if (o.empty || o.host || o.type === 'repeat') continue; const s = S.get(o.level), z = s.l.elev; let e, q;
    if (o.type === 'wall') {
      const plain = o.kind !== 'curtain' && !o.lean && !o.bands && !o.cut?.length && o.h2 == null && !(o.endsUp && o.lv.walls.some((x) => x.lean)) && !(o.lv.roof && !o.lv.roof.empty && o.lv.roof.kind !== 'flat' && !o.src.h) && !model.items.some((v) => v.type === 'volume' && v.mode === 'cut'); let r;
      if (plain) { const its = [prism(o.poly, o.z0 - z, o.h), ...(o.down ? [prism(o.poly, o.z0 - o.down - z, o.down)] : [])]; for (const it of its) paint(it, o.mat); r = rep(its, 'SweptSolid'); } else { const its = of(o.id).map((b) => { const it = mesh(b, z); paint(it, b.mat); return it; }); if (!its.length) continue; r = rep(its, 'Tessellation'); } // under a pitched roof the shape already has its openings cut
      const ax = put(`IFCSHAPEREPRESENTATION(${foot},'Axis','Curve2D',(${put(`IFCPOLYLINE((${o.path.pts().map((p) => put(`IFCCARTESIANPOINT((${num(p[0])},${num(p[1])}))`)).join(',')}))`)}))`), pl = place(s.p);
      const glassy = o.kind === 'curtain'; e = put(`${glassy ? 'IFCCURTAINWALL' : 'IFCWALL'}(${G(o.id)},${H},${name(o, glassy ? 'Glass wall' : 'Wall')},$,$,${pl},${shape([ax, r])},${str(o.id)},.${plain ? 'STANDARD' : 'NOTDEFINED'}.)`);
      q = glassy ? qty(o.id, 'Qto_CurtainWallQuantities', [['LENGTH', 'Length', o.len], ['LENGTH', 'Width', o.t], ['LENGTH', 'Height', o.h]]) : qty(o.id, 'Qto_WallBaseQuantities', [['LENGTH', 'Length', o.len], ['LENGTH', 'Width', o.t], ['LENGTH', 'Height', o.h], ['AREA', 'GrossFootprintArea', area(o.poly) / 1e6], ['VOLUME', 'NetVolume', vol(o.id)]]);
      rel('p' + o.id, e, pset(o.id, glassy ? 'Pset_CurtainWallCommon' : 'Pset_WallCommon', [['IsExternal', 'IFCBOOLEAN', o.outer.length ? '.T.' : '.F.']]));
      for (const w of o.openings) {
        const u = w.u, n = w.n, c = w.c, hw = w.w / 2, ht = across(o.path, o.t, w.w) + 10, box = [[-hw, -ht], [hw, -ht], [hw, ht], [-hw, ht]].map(([x, y]) => [c[0] + u[0] * x + n[0] * y, c[1] + u[1] * x + n[1] * y]);
        const op = place(pl), host = put(`IFCOPENINGELEMENT(${G('o' + w.id)},${H},${str('Opening ' + w.id)},$,$,${op},${shape([rep([prism(box, w.z0 - z, w.h)], 'SweptSolid', !plain)])},$,.OPENING.)`); put(`IFCRELVOIDSELEMENT(${G('v' + w.id)},${H},$,$,${e},${host})`); // where the wall's shape is cut already, the opening is only its reference shape
        if (w.kind === 'opening') continue; const T = w.type === 'door', open = T && w.side !== 'left' ? -1 : 1, x = mul(u, open), F = { x, p: [...along(c, x, -hw), w.z0] }, sh = meshes(w, z, F); // y points the way the door opens, as IFC reads left and right
        const f = put(`${T ? 'IFCDOOR' : 'IFCWINDOW'}(${G(w.id)},${H},${name(w, T ? 'Door' : 'Window')},$,$,${spot(op, [F.p[0], F.p[1], w.z0 - z], x)},${sh},${str(w.id)},${num(w.h)},${num(w.w)},.${T ? 'DOOR' : 'WINDOW'}.,.${T ? { swing: (w.hinge === 'start') === (open > 0) ? 'SINGLE_SWING_LEFT' : 'SINGLE_SWING_RIGHT', double: 'DOUBLE_DOOR_SINGLE_SWING', sliding: 'DOUBLE_DOOR_SLIDING' }[w.kind] : 'NOTDEFINED'}.,$)`);
        put(`IFCRELFILLSELEMENT(${G('f' + w.id)},${H},$,$,${host},${f})`); s.has.push(f); mat(w.mat, f); rel(w.id, f, qty(w.id, T ? 'Qto_DoorBaseQuantities' : 'Qto_WindowBaseQuantities', [['LENGTH', 'Width', w.w], ['LENGTH', 'Height', w.h], ['AREA', 'Area', w.w * w.h / 1e6]])); rel('p' + w.id, f, pset(w.id, T ? 'Pset_DoorCommon' : 'Pset_WindowCommon', [['Reference', 'IFCIDENTIFIER', str(w.src.mark)], ['IsExternal', 'IFCBOOLEAN', w.outside ? '.T.' : '.F.']]));
      }
    } else {
      const pane = o.type === 'dormer' && dormerPane(o), isPane = (b) => b.role === 'window' || b.role === 'glass', sh = meshes(o, z, null, pane ? (b) => !isPane(b) : undefined); if (sh === '$') continue; const head = (t) => `${G(o.id)},${H},${name(o, t)},$,$,${place(s.p)},${sh},${str(o.id)}`;
      if (o.type === 'slab') { e = put(`IFCSLAB(${head('Floor')},.${s.l.index ? 'FLOOR' : 'BASESLAB'}.)`); q = qty(o.id, 'Qto_SlabBaseQuantities', [['LENGTH', 'Width', o.t], ['AREA', 'NetArea', vol(o.id) / (o.t / 1e3)], ['VOLUME', 'NetVolume', vol(o.id)]]); }
      if (o.type === 'roof') { e = put(`IFCROOF(${head('Roof')},.${{ flat: 'FLAT_ROOF', gable: 'GABLE_ROOF', hip: 'HIP_ROOF', shed: 'SHED_ROOF' }[o.kind]}.)`); q = qty(o.id, 'Qto_RoofBaseQuantities', [['AREA', 'NetArea', vol(o.id) / (o.t / 1e3)]]); }
      if (o.type === 'stair') { e = put(`IFCSTAIR(${head('Stair')},.${{ straight: 'STRAIGHT_RUN_STAIR', corner: 'QUARTER_TURN_STAIR' }[o.kind] || 'HALF_TURN_STAIR'}.)`); q = pset(o.id, 'Pset_StairCommon', [['NumberOfRiser', 'IFCCOUNTMEASURE', num(o.n)], ['RiserHeight', 'IFCPOSITIVELENGTHMEASURE', num(o.r)], ['TreadLength', 'IFCPOSITIVELENGTHMEASURE', num(o.tread)]]); }
      if (o.type === 'column') { e = put(`IFCCOLUMN(${head('Column')},.COLUMN.)`); q = qty(o.id, 'Qto_ColumnBaseQuantities', [['LENGTH', 'Length', o.h], ['VOLUME', 'NetVolume', vol(o.id)]]); }
      if (o.type === 'railing') { e = put(`IFCRAILING(${head('Railing')},.GUARDRAIL.)`); q = qty(o.id, 'Qto_RailingBaseQuantities', [['LENGTH', 'Length', o.lines.reduce((s, l) => s + l.reduce((t, p, i) => t + (i ? Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0), 0)]]); }
      if (o.type === 'dormer') { e = put(`IFCBUILDINGELEMENTPROXY(${head('Dormer')},.NOTDEFINED.)`); q = qty(o.id, 'Qto_BuildingElementProxyQuantities', [['VOLUME', 'NetVolume', vol(o.id)]]);
        if (pane && o.src.mark) { const w = o.id + '/window', x = mul(pane.u, dot(left(pane.u), pane.n) < 0 ? 1 : -1), F = { x, p: [...along(pane.c, x, -pane.w / 2), pane.z0] }, f = put(`IFCWINDOW(${G(w)},${H},${str(`Window in ${o.name || o.id}`)},$,$,${spot(place(s.p), [F.p[0], F.p[1], pane.z0 - z], x)},${meshes(o, z, F, isPane)},${str(w)},${num(pane.h)},${num(pane.w)},.WINDOW.,.NOTDEFINED.,$)`); s.has.push(f); mat('metal', f); rel(w, f, qty(w, 'Qto_WindowBaseQuantities', [['LENGTH', 'Width', pane.w], ['LENGTH', 'Height', pane.h], ['AREA', 'Area', pane.w * pane.h / 1e6]])); rel('p' + w, f, pset(w, 'Pset_WindowCommon', [['Reference', 'IFCIDENTIFIER', str(o.src.mark)], ['IsExternal', 'IFCBOOLEAN', '.T.']])); } }
      if (o.type === 'volume') { e = put(`IFCBUILDINGELEMENTPROXY(${head('Volume')},.NOTDEFINED.)`); q = qty(o.id, 'Qto_BuildingElementProxyQuantities', [['VOLUME', 'NetVolume', vol(o.id)]]); }
    }
    s.has.push(e); if (o.layers) { const k = o.build.id; if (!sets.has(k)) sets.set(k, { b: o.build, els: [] }); sets.get(k).els.push(e); } else mat(o.mat, e); if (q) rel(o.id, e, q);
  }
  const seen = new Set(), roomKey = (l, r) => { let k = 'room' + (r.tag?.id || [l.id, ...l.walls.filter((w) => r.poly.some((p, i) => w.path.near(mid(p, r.poly[(i + 1) % r.poly.length])).d < w.t / 2 + 5)).map((w) => w.id).sort()].join()); while (seen.has(k)) k += '+'; seen.add(k); return k; }; // a room without a name is known by the walls round it
  for (const s of st) {
    for (const r of s.l.rooms) {
      const rk = roomKey(s.l, r);
      const h = r.height, it = prism(r.poly, 0, h, r.holes), e = put(`IFCSPACE(${G(rk)},${H},${str(r.no)},${r.open ? str(OPEN[r.open]) : '$'},$,${place(s.p)},${shape([rep([it], 'SweptSolid')])},${str(r.name)},.ELEMENT.,.${outdoors(r) ? 'EXTERNAL' : 'INTERNAL'}.,$)`); // a void or a courtyard is a space without floor area
      rel(rk, e, qty(rk, 'Qto_SpaceBaseQuantities', [...(r.open ? [] : [['AREA', 'NetFloorArea', r.area]]), ['LENGTH', 'NetPerimeter', r.perimeter * 1e3], ['LENGTH', 'Height', h]])); s.rooms.push(e);
    }
    if (s.has.length) put(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${G('c' + s.l.id)},${H},$,$,(${s.has.join(',')}),${s.id})`); if (s.rooms.length) put(`IFCRELAGGREGATES(${G('rr' + s.l.id)},${H},$,$,${s.id},(${s.rooms.join(',')}))`);
  }
  const made = new Map(), stuff = (m) => { if (!made.has(m)) made.set(m, put(`IFCMATERIAL(${str(MATERIALS[m].label)},$,$)`)); return made.get(m); };
  for (const [m, els] of mats) put(`IFCRELASSOCIATESMATERIAL(${G('m' + m)},${H},$,$,(${els.join(',')}),${stuff(m)})`);
  for (const [k, { b, els }] of sets) put(`IFCRELASSOCIATESMATERIAL(${G('ms' + k)},${H},$,$,(${els.join(',')}),${put(`IFCMATERIALLAYERSET((${b.layers.map((l) => put(`IFCMATERIALLAYER(${l.mat === 'air' ? '$' : stuff(l.mat)},${num(l.t)},${l.mat === 'air' ? '.T.' : '.F.'},${str(MATERIALS[l.mat].label)},$,$,$)`)).join(',')}),${str(b.name)},$)`)})`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');\nFILE_NAME(${str(doc.name + '.ifc')},'${stamp}',(''),('Alloy'),'Alloy Build','Alloy Build','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${L.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
