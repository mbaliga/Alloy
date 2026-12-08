// One cutting plane. The section tool (chrome.js) and the slice of a voxel result such as Heat 3D (analysis/ui.js) used to be two planes:
// the model was cut in one place and the colours drawn in another. They now share this link: moving either moves the other.
//   set(axis, at)    put the section plane at the world coordinate `at` on `axis` (switches the section on)
//   subscribe(fn)    fn({ axis, at } | null) is called whenever the section changes, by the bar or by set()
export const secLink = {
  set: null,
  subs: new Set(),
  subscribe(fn) { this.subs.add(fn); return () => this.subs.delete(fn); },
  notify(sec) { for (const fn of [...this.subs]) { try { fn(sec); } catch (e) { console.warn('section link', e); } } },
  current: null,
};
/** Index of the voxel layer holding world coordinate `at` along `axis`, clamped to the grid. */
export function layerAt(grid, axis, at) {
  const ax = 'xyz'.indexOf(axis), n = grid.dims[ax];
  return Math.max(0, Math.min(n - 1, Math.round((at - grid.origin[ax]) / grid.h - 0.5)));
}
