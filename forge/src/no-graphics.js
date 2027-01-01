// When the browser gives the page no 3D graphics, Forge cannot draw and does not open. The project on this device is not lost with it: one calm card says how to turn 3D graphics on and
// hands over the project as a file. And when the graphics are taken away while it runs (a phone that needs the memory, a driver that restarts), one line says so.
import { fileName } from '../../packages/core/src/file-name.js';
import { detectPlatform } from '../../packages/pwa/src/platform.js';

/** How to turn 3D graphics on, for the browser in use. */
export function graphicsHelp({ browser = '', apple = false, os = '' } = {}) {
  if (apple) return 'Update this device, switch Lockdown Mode off for this site, and open the page again.';
  if (browser === 'firefox') return 'In Settings, under Performance, switch on hardware acceleration. Then start Firefox again.';
  return os === 'android' ? 'Close other tabs and apps, update the browser, and open the page again.' : 'In the browser settings, under System, switch on graphics acceleration. Then start the browser again.';
}
/** The card. project: what was saved here, or null. save(blob, name): puts a file on the device. */
export function noGraphicsCard({ h, project = null, save, reload, platform = detectPlatform() }) {
  const said = h('p', { class: 'note', role: 'status', hidden: true });
  const keep = project && project.features && project.features.length ? h('button', { class: 'btn', type: 'button', 'data-act': 'save-project', onclick: async () => {
    const name = `${fileName(project.name)}.alloy.json`; try { const how = await save(new Blob([JSON.stringify(project, null, 1)], { type: 'application/json' }), name); said.textContent = how === 'cancelled' ? 'Not saved.' : `Saved ${name}.`; } catch (_) { said.textContent = 'The file could not be saved here.'; } said.hidden = false;
  } }, 'Save my project as a file') : null;
  return h('main', { id: 'nographics', 'aria-labelledby': 'nographics-t' }, h('div', { class: 'glass ng-card' }, h('h1', { id: 'nographics-t' }, '3D graphics are off'), h('p', {}, 'Forge draws in 3D, and this browser gives it no 3D graphics.'), h('p', {}, graphicsHelp(platform)),
    keep ? h('p', { class: 'note' }, 'Your project is still on this device.') : null, h('div', { class: 'dact' }, keep, h('button', { class: keep ? 'btn ghost' : 'btn', type: 'button', 'data-act': 'reload', onclick: reload }, 'Try again')), said));
}
