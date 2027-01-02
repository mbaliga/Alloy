// Where the camera has to stand so that something is in a given part of the window, seen from the same side. Works on any three.js camera.
import { Vector3 } from 'three';

const onScreen = (cam, p, w, h) => { const v = p.clone().project(cam); return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h, v.z < 1]; };
/** The box that points (Vector3, in the scene) take on the screen, or null when one lies behind the camera. */
export function boxOf(cam, pts, w, h) { const q = pts.map((p) => onScreen(cam, p, w, h)); if (q.some((p) => !p[2])) return null; const X = q.map((p) => p[0]), Y = q.map((p) => p[1]); return { left: Math.min(...X), right: Math.max(...X), top: Math.min(...Y), bottom: Math.max(...Y) }; }
/**
 * Slides cam and target, and steps back only where that is needed, until pts lie in r ({ left, top, right, bottom }, in pixels of a window w by h).
 * What is in r already stays where it is. Returns whether anything moved.
 */
export function fitIn(cam, target, pts, r, w, h) {
  if (!pts.length || r.right - r.left < 40 || r.bottom - r.top < 40) return false; const c = pts.reduce((s, p) => s.add(p), new Vector3()).divideScalar(pts.length), out = (k) => { if (cam.isOrthographicCamera) { cam.zoom /= k; cam.updateProjectionMatrix(); } else for (const p of [cam.position, target]) p.sub(c).multiplyScalar(k).add(c); }; let moved = false;
  for (let i = 0; i < 12; i++) {
    cam.lookAt(target); cam.updateMatrixWorld(); const b = boxOf(cam, pts, w, h); if (!b) { const to = cam.getWorldDirection(new Vector3()), near = Math.min(...pts.map((p) => p.clone().sub(cam.position).dot(to))), by = to.multiplyScalar(near - Math.max(1, cam.position.distanceTo(target))); cam.position.add(by); target.add(by); moved = true; continue; } /* behind the camera, or too near: straight back first */ if (b.left >= r.left - 1 && b.right <= r.right + 1 && b.top >= r.top - 1 && b.bottom <= r.bottom + 1) break; moved = true;
    const k = Math.max((b.right - b.left) / (r.right - r.left), (b.bottom - b.top) / (r.bottom - r.top)); if (k > 1) { out(k * 1.04); cam.lookAt(target); cam.updateMatrixWorld(); } const q = (k > 1 && boxOf(cam, pts, w, h)) || b, dx = (r.left + r.right - q.left - q.right) / 2, dy = (r.top + r.bottom - q.top - q.bottom) / 2;
    const px = cam.isOrthographicCamera ? (cam.top - cam.bottom) / cam.zoom / h : 2 * Math.tan(cam.fov * Math.PI / 360) * c.clone().sub(cam.position).dot(cam.getWorldDirection(new Vector3())) / h, by = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(-dx * px).add(new Vector3().setFromMatrixColumn(cam.matrixWorld, 1).multiplyScalar(dy * px)); cam.position.add(by); target.add(by);
  }
  cam.updateMatrixWorld(); return moved;
}
