// A body's mesh turned the way it is printed. One definition for the 3MF print plate (src/export-3mf.js) and the Print cost package, so the estimate
// is for the plate that is exported. Which face goes down is decided in packages/core/src/print-orient.js. Pure functions, no imports.

const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };

/** Rotation (row-major 3x3) taking the unit vector d onto (0,0,-1). */
export function rotateDown(d) {
  const a = unit(d), t = [0, 0, -1], c = a[0] * t[0] + a[1] * t[1] + a[2] * t[2];
  if (c > 1 - 1e-9) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (c < -1 + 1e-9) return [1, 0, 0, 0, -1, 0, 0, 0, -1]; // d = +z: half a turn about x
  const v = [a[1] * t[2] - a[2] * t[1], a[2] * t[0] - a[0] * t[2], a[0] * t[1] - a[1] * t[0]], k = 1 / (1 + c);
  return [1 - k * (v[1] * v[1] + v[2] * v[2]), -v[2] + k * v[0] * v[1], v[1] + k * v[0] * v[2],
    v[2] + k * v[0] * v[1], 1 - k * (v[0] * v[0] + v[2] * v[2]), -v[0] + k * v[1] * v[2],
    -v[1] + k * v[0] * v[2], v[0] + k * v[1] * v[2], 1 - k * (v[0] * v[0] + v[1] * v[1])];
}

/** Signed volume of an indexed triangle mesh (positive when the winding is outward). */
export function signedVolume(pos, idx) {
  let s = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    s += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  return s / 6;
}

/** Rotated copy of the mesh with its lowest point on z = 0 and its footprint corner at the origin. Winding is made outward. */
export function orientMesh(mesh, down, spin = false) {
  const R = rotateDown(down), p = mesh.pos, n = p.length / 3, out = new Float64Array(p.length);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    let X = R[0] * x + R[1] * y + R[2] * z, Y = R[3] * x + R[4] * y + R[5] * z; const Z = R[6] * x + R[7] * y + R[8] * z;
    if (spin) { const t = X; X = -Y; Y = t; } // a quarter turn about z
    out[i * 3] = X; out[i * 3 + 1] = Y; out[i * 3 + 2] = Z;
    if (X < mn[0]) mn[0] = X; if (Y < mn[1]) mn[1] = Y; if (Z < mn[2]) mn[2] = Z;
    if (X > mx[0]) mx[0] = X; if (Y > mx[1]) mx[1] = Y; if (Z > mx[2]) mx[2] = Z;
  }
  let idx = Uint32Array.from(mesh.idx);
  if (signedVolume(out, idx) < 0) for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  return { pos: out, idx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], min: mn };
}
