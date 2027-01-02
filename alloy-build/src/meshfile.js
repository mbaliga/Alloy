// Triangles out: OBJ with one named object per part and its material, and binary STL. Millimetres in, metres (OBJ, Y up) or mm (STL, Z up) out.
import { MATERIALS } from './doc.js';
/** The files of an OBJ export, [[name, text]]: the shape, and the materials it names. A material file's name has no spaces, as many readers stop at one. */
export function objFiles(bodies, name = 'building', note = '') { const m = name.normalize('NFKD').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'building'; return [[name + '.obj', obj(bodies, m, note)], [m + '.mtl', mtl(bodies)]]; }
export function obj(bodies, name = 'building', note = '') {
  const o = [`# Alloy Build, metres, Y up`, ...(note ? ['# ' + note.replace(/\s+/g, ' ')] : []), `mtllib ${name}.mtl`]; let n = 1;
  for (const b of bodies) { o.push(`o ${b.key.replace(/\W/g, '_')}`, `usemtl ${b.mat}`); const p = b.mesh.pos; for (let i = 0; i < p.length; i += 3) o.push(`v ${(p[i] / 1e3).toFixed(4)} ${(p[i + 2] / 1e3).toFixed(4)} ${(-p[i + 1] / 1e3).toFixed(4)}`); const t = b.mesh.idx; for (let i = 0; i < t.length; i += 3) o.push(`f ${t[i] + n} ${t[i + 1] + n} ${t[i + 2] + n}`); n += p.length / 3; }
  return o.join('\n') + '\n';
}
export const mtl = (bodies = null) => Object.entries(MATERIALS).filter(([k]) => !bodies || bodies.some((b) => b.mat === k)).map(([k, m]) => `newmtl ${k}\nKd ${[1, 3, 5].map((i) => (parseInt(m.color.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ')}\nd ${k === 'glass' ? 0.4 : 1}\n`).join('\n');
/** The 80 letters an STL starts with: what it is and, as far as there is room, what is not in it. missing: [name]. */
export function stlHead(missing = []) {
  const N = missing.map((m) => String(m).normalize('NFKD').replace(/[^\x20-\x7e]/g, '')), head = 'Alloy Build, mm'; if (!N.length) return head; for (let k = N.length; k >= 0; k--) { const more = N.length - k, s = `${head}. Not in this file: ${N.slice(0, k).join(', ')}${more ? `${k ? ' and ' : ''}${more} ${k ? 'more' : more > 1 ? 'parts' : 'part'}` : ''}`; if (s.length <= 80) return s; } return head;
}
export function stl(bodies, missing = []) {
  const n = bodies.reduce((s, b) => s + b.mesh.idx.length / 3, 0), buf = new ArrayBuffer(84 + n * 50), v = new DataView(buf); v.setUint32(80, n, true); let q = 84; [...stlHead(missing)].forEach((c, i) => v.setUint8(i, c.charCodeAt(0)));
  for (const { mesh: { pos: p, idx: t } } of bodies) for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((j) => p[t[i + k] * 3 + j])), u = b.map((x, j) => x - a[j]), w = c.map((x, j) => x - a[j]), m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...m) || 1; for (const x of [...m.map((x2) => x2 / l), ...a, ...b, ...c]) { v.setFloat32(q, x, true); q += 4; } q += 2; }
  return new Uint8Array(buf);
}
