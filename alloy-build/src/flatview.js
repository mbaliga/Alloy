// The view where the browser has no WebGL: everything that asks the view something gets a plain answer, so the building, the drawings, the lists and
// the files go on working. No picture is made.
export function createFlatView(el) {
  const page = document.createElement('div'), none = () => null, nothing = () => {}; page.className = 'noview'; el.append(page); let plan = false;
  return {
    flat: true, el: page, controls: { enabled: true }, get plan() { return plan; }, setPlan(on) { plan = on; }, setLand: nothing, relief: nothing, setBodies: nothing, setUnder: nothing, setSun: nothing, setSky: nothing, setTheme: nothing, showFace: nothing, overlay: nothing, frame: nothing, showIn: nothing, goBack: nothing, look: nothing, nav: nothing, select: nothing, roof: nothing,
    pick: none, onPlane: none, alongLine: none, ray: () => ({ o: { x: 0, y: 0, z: 0 }, d: { x: 0, y: 0, z: 1 } }), toScreen: () => [innerWidth / 2, innerHeight / 2, false], mmPerPx: () => 10, shot: () => Promise.reject(new Error('There is no 3D view to take a picture of')), stats: () => ({ calls: 0, triangles: 0 }),
  };
}
