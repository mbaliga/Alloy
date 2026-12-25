// 3MF export for a print plate: every body is its own object, turned to a print orientation, and placed on the plate without overlaps.
// Pure functions (no DOM, no three.js), shared by the Export menu and the tests. 3MF core spec: a zip with [Content_Types].xml,
// _rels/.rels and 3D/3dmodel.model; unit millimetre; triangles wound counter-clockwise seen from outside (positive signed volume).
import { zipStore } from './zip-store.js';
import { bedSize, plateSize } from '../../packages/core/src/tokens.js';
import { signedVolume, resolveOrient, orientMesh } from '../analysis/shared/print-orient.js';
export { ORIENT_DOWN, ORIENT_LABEL, rotateDown, signedVolume, largestFlatFace, resolveOrient, orientMesh } from '../analysis/shared/print-orient.js';

/**
 * Shelf packing of footprints on a plate [W, D] with a gap. items: [{ name, size:[x,y,z] }]. Returns { at: {name:[x,y]}, over: [names that do not fit] }.
 * Footprints are the bounding boxes, so two placed objects can never overlap.
 */
export function layoutPlate(items, plate = plateSize(), { gap = 4, margin = 3 } = {}) {
  const order = [...items].sort((a, b) => Math.max(b.size[0], b.size[1]) - Math.max(a.size[0], a.size[1]));
  const at = {}, over = [], W = plate[0] - 2 * margin, D = plate[1] - 2 * margin;
  let x = 0, y = 0, rowH = 0;
  for (const it of order) {
    const [w, d] = it.size;
    if (w > W + 1e-6 || d > D + 1e-6 || it.size[2] > (plate[2] || Infinity)) over.push(it.name);
    if (x > 0 && x + w > W + 1e-6) { x = 0; y += rowH + gap; rowH = 0; }
    at[it.name] = [margin + x, margin + y]; x += w + gap; rowH = Math.max(rowH, d);
    if (y + d > D + 1e-6 && !over.includes(it.name)) over.push(it.name);
  }
  return { at, over };
}

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const num = (v) => { const s = (+v).toFixed(5); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') || '0' : s; };

/**
 * Plan the plate: orient every printable body and place it. bodies: [{ name, mesh:{pos,idx}, ghost?, volume? }].
 * Returns { objects: [{ name, pos, idx, size, at, volume, orient, label, source, fits }], plate, warnings }.
 */
export function planPlate(bodies, project, { plate = bedSize() } = {}) {
  const warnings = [], list = [];
  for (const b of bodies) {
    if (b.ghost || !b.mesh || !b.mesh.idx.length) continue;
    const o = resolveOrient(project, b, b.mesh);
    list.push({ b, o, m: orientMesh(b.mesh, o.down) });
  }
  // a body whose footprint is wider than deep packs tighter turned a quarter: only when that makes it fit the plate
  for (const it of list) if ((it.m.size[0] > plate[0] - 6 || it.m.size[1] > plate[1] - 6) && it.m.size[1] <= plate[0] - 6 && it.m.size[0] <= plate[1] - 6) it.m = orientMesh(it.b.mesh, it.o.down, true);
  const lay = layoutPlate(list.map((it) => ({ name: it.b.name, size: it.m.size })), plate);
  const objects = list.map((it) => {
    const at = lay.at[it.b.name], m = it.m, pos = new Float64Array(m.pos.length);
    for (let i = 0; i < pos.length; i += 3) { pos[i] = m.pos[i] - m.min[0] + at[0]; pos[i + 1] = m.pos[i + 1] - m.min[1] + at[1]; pos[i + 2] = m.pos[i + 2] - m.min[2]; }
    return { name: it.b.name, pos, idx: m.idx, size: m.size, at, volume: signedVolume(pos, m.idx), orient: it.o.orient, label: it.o.label, source: it.o.source, fits: !lay.over.includes(it.b.name) };
  });
  for (const o of objects) if (!o.fits) warnings.push(`${o.name} (${o.size.map((v) => v.toFixed(1)).join(' × ')} mm) does not fit the ${plate[0]} × ${plate[1]} mm plate in this orientation`);
  return { objects, plate, warnings };
}

/** The 3MF file (Uint8Array) for a planned plate. */
export function build3MF(plan, { title = 'Alloy Forge plate' } = {}) {
  let res = '', items = '';
  plan.objects.forEach((o, i) => {
    const id = i + 1; let v = '', t = '';
    for (let k = 0; k < o.pos.length; k += 3) v += `<vertex x="${num(o.pos[k])}" y="${num(o.pos[k + 1])}" z="${num(o.pos[k + 2])}"/>`;
    for (let k = 0; k < o.idx.length; k += 3) t += `<triangle v1="${o.idx[k]}" v2="${o.idx[k + 1]}" v3="${o.idx[k + 2]}"/>`;
    res += `<object id="${id}" name="${esc(o.name)}" type="model"><metadatagroup><metadata name="PrintOrientation">${esc(o.label)}</metadata></metadatagroup><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`;
    items += `<item objectid="${id}"/>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${esc(title)}</metadata><metadata name="Application">Alloy Forge</metadata><resources>${res}</resources><build>${items}</build></model>`;
  const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
  return zipStore([{ name: '[Content_Types].xml', data: types }, { name: '_rels/.rels', data: rels }, { name: '3D/3dmodel.model', data: model }]);
}

/** Convenience for the app: plan and build in one go. */
export function export3MF(bodies, project, opts = {}) {
  const plate = (project && project.settings && project.settings.printVolume) || bedSize();
  const plan = planPlate(bodies, project, { plate });
  return { plan, bytes: build3MF(plan, { title: (project && project.name) || 'Alloy Forge plate', ...opts }) };
}
