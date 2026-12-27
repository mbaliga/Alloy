// One view of a model: what it looks at, from which side, how steeply and how far. Moves glide; a touch stops them.
import * as THREE from 'three'; import { heightAt } from '../area.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export class View {
  constructor(world, o = {}) { const { W, H } = world.area; this.world = world; Object.assign(this, { x: W / 2, y: H / 2, az: -0.5, tilt: 0.95, dist: Math.hypot(W, H) * 1.6, fov: 30 }, o); this.go = null; }
  get state() { const { x, y, az, tilt, dist } = this; return { x, y, az, tilt, dist }; }
  fly(to, ms = 1100, calm = false) { const a = this.state, b = { ...a, ...to }; while (b.az - a.az > Math.PI) b.az -= 2 * Math.PI; while (b.az - a.az < -Math.PI) b.az += 2 * Math.PI; if (calm || !ms) { Object.assign(this, b); this.go = null; return; } this.go = { a, b, t0: performance.now(), ms, hop: Math.min(1, Math.hypot(b.x - a.x, b.y - a.y) / (a.dist + b.dist) * 1.2) }; }
  step(now) { const g = this.go; if (!g) return false; const t = clamp((now - g.t0) / g.ms, 0, 1), e = ease(t); for (const k in g.b) this[k] = g.a[k] + (g.b[k] - g.a[k]) * e; this.dist *= 1 + g.hop * Math.sin(Math.PI * t) * 0.6; if (t >= 1) this.go = null; return true; }
  keep() { const { W, H } = this.world.area, m = Math.hypot(W, H); this.x = clamp(this.x, 0, W); this.y = clamp(this.y, 0, H); this.dist = clamp(this.dist, m * 0.03, m * 3); this.tilt = clamp(this.tilt, 0.02, 1.42); }
  /** Sets a three.js camera for a pane. `turn` adds to the direction and `top` looks straight down. */
  aim(cam, aspect, { turn = 0, top = false, shiftY = 0, shiftX = 0 } = {}) {
    const w = this.world, tilt = top ? 0.001 : this.tilt, az = top ? 0 : this.az + turn, t = w.put(this.x, this.y), wide = aspect < 1 ? 1 + (1 / aspect - 1) * (top ? 1 : 0.9) : 1, d = this.dist * wide * (top ? 0.92 : 1); cam.fov = this.fov; cam.aspect = aspect; cam.up.set(0, 1, 0); if (top) cam.up.set(0, 0, -1);
    cam.position.set(t.x + d * Math.sin(tilt) * Math.sin(az), t.y + d * Math.cos(tilt), t.z + d * Math.sin(tilt) * Math.cos(az)); const x = cam.position.x + w.area.W / 2, y = w.area.H / 2 - cam.position.z; if (x > 0 && y > 0 && x < w.area.W && y < w.area.H) { const g = (heightAt(w.area, x, y) - w.area.lo) * w.exag + d * 0.03; if (cam.position.y < g) cam.position.y = g; }
    cam.lookAt(t); cam.near = Math.max(2, d * 0.04); cam.far = d + Math.hypot(w.area.W, w.area.H) * 2.2; cam.clearViewOffset?.(); if (shiftY || shiftX) cam.setViewOffset(1000 * aspect, 1000, shiftX * 1000 * aspect, shiftY * 1000, 1000 * aspect, 1000); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); return cam;
  }
  /** Where a ray from the eye meets the ground: { x, y } in metres, or null when it passes over the edge. */
  hit(ray) {
    const w = this.world, { W, H, lo, hi } = w.area, o = ray.origin, r = ray.direction, over = (hi - lo) * w.exag; let a = 0, b; if (r.y > -1e-4) return null; a = Math.max(0, (over - o.y) / r.y); b = -o.y / r.y; const at = (t) => { const x = o.x + r.x * t + W / 2, y = H / 2 - (o.z + r.z * t); return [x, y, o.y + r.y * t - (x < 0 || y < 0 || x > W || y > H ? -1e9 : (heightAt(w.area, x, y) - lo) * w.exag)]; };
    const n = 500; let p = a; for (let i = 0; i <= n; i++) { const t = a + ((b - a) * i) / n, q = at(t); if (q[2] <= 0) { let u = p, v = t; for (let k = 0; k < 18; k++) { const m = (u + v) / 2; if (at(m)[2] <= 0) v = m; else u = m; } const [x, y] = at(v); return { x, y, t: v }; } p = t; } return null;
  }
  /** The building a ray touches first, before it reaches the ground. */
  building(ray, ground) { const w = this.world, { W, H, lo } = w.area, o = ray.origin, r = ray.direction, end = ground ? ground.t : 1e9, from = Math.max(0, end - 320 * w.exag); if (!ground) return null; for (let t = from; t <= end + 2; t += 1.5) { const x = o.x + r.x * t + W / 2, y = H / 2 - (o.z + r.z * t), b = w.building(x, y); if (b && o.y + r.y * t <= (b.top - lo) * w.exag) return b; } return null; }
}
/** The flat point under the finger at the height of what is looked at, for dragging the ground along. */
export function onPlane(cam, nx, ny, h, out = new THREE.Vector3()) { out.set(nx, ny, 0.5).unproject(cam).sub(cam.position).normalize(); const t = (h - cam.position.y) / out.y; return t > 0 ? out.multiplyScalar(t).add(cam.position) : null; }
