// The packages that ship with Forge, as Settings > Extensions lists them: by what they are for, one plain line each. Pure data, checked by
// test_catalogue.mjs against examples/ext (every packed package is listed once, its id, name, version and icon match). build.mjs packs this list.
export const CATALOGUE = [
  { group: 'Analyses', items: [
    { dir: 'thermal-estimate', v: '0.1.1', name: 'Heat', what: 'How hot the board and the case get, in seconds' },
    { dir: 'thermal-3d', v: '0.1.2', name: 'Heat 3D', what: 'Heat through the walls and parts' },
    { dir: 'airflow', v: '0.3.1', name: 'Airflow', what: 'Air through the vents, and still corners' },
    { dir: 'structural', v: '0.1.1', name: 'Strength', what: 'Stress and bending from a drop or a load' },
    { dir: 'fatigue', v: '0.1.1', name: 'Fatigue', what: 'How long it lasts under repeated use' },
    { dir: 'joint-creep', v: '0.1.1', name: 'Joints and creep', what: 'Screws in plastic: slip, crushing, loosening' },
    { dir: 'modal', v: '0.1.1', name: 'Modes and vibration', what: 'The frequencies it rings at' },
    { dir: 'shock', v: '0.1.1', name: 'Shock', what: 'What a drop does to the case and the parts' },
    { dir: 'print-cost', v: '0.1.0', name: 'Print cost', what: 'Filament, time and money, before you slice' },
    { dir: 'runner', v: '0.1.1', name: 'Alloy Runner', what: 'Full 3D results from a solver you host' },
  ] },
  { group: 'Mounts and fittings', items: [
    { dir: 'desk-stand', v: '0.1.1', name: 'Desk stand', what: 'Four feet, level or tilted' },
    { dir: 'wall-mount', v: '0.1.1', name: 'Wall mount', what: 'Ears with screw holes or keyholes' },
    { dir: 'din-rail', v: '0.1.1', name: 'DIN rail mount', what: 'A clip for a 35 mm rail' },
    { dir: 'strain-relief', v: '0.1.0', name: 'Strain relief', what: 'Holds a cable with a cable tie' },
    { dir: 'battery-bay', v: '0.1.0', name: 'Battery bay', what: 'Round cells under the case' },
  ] },
  { group: 'Parts and looks', items: [
    { dir: 'component-library', v: '0.1.1', name: 'Component library', what: 'Tells Forge what a part on the board is' },
    { dir: 'style-workshop', v: '0.1.1', name: 'Workshop', what: 'Coarse cells, tight corners, safety orange' },
    { dir: 'style-lichen', v: '0.1.0', name: 'Lichen', what: 'Small shallow cells, soft corners, pale green' },
    { dir: 'style-kiln', v: '0.1.0', name: 'Kiln', what: 'Plain walls, round corners, terracotta' },
  ] },
  { group: 'For developers', items: [
    { dir: 'sample-rib', v: '0.1.0', name: 'Sample: rib', what: 'A feature type and a check' },
    { dir: 'sample-probe', v: '0.1.0', name: 'Sample: height probe', what: 'A pane and an overlay' },
    { dir: 'sample-mass', v: '0.1.0', name: 'Sample: mass properties', what: 'Two analyses' },
  ] },
];
export const PACKED = CATALOGUE.flatMap((g) => g.items.map((x) => x.dir));
export const ICON_MAX = 64 * 1024; // bytes

/** The picture a package carries in its root folder (icon.svg, else icon.png) as a data: address for an <img>, or '' without one. An SVG inside an <img> runs no script and loads nothing. */
export function iconUrl(files) {
  for (const [name, type] of [['icon.svg', 'image/svg+xml'], ['icon.png', 'image/png']]) {
    const b = files && files.get(name); if (!b || !b.length || b.length > ICON_MAX) continue;
    let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return `data:${type};base64,${btoa(s)}`;
  }
  return '';
}
