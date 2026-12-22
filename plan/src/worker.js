// Runs the comparison off the page's own thread, so the map stays quick.
import { runOnce } from './study.js';
self.onmessage = ({ data }) => {
  const { project, id, seed, minutes, warm, key } = data;
  try { self.postMessage({ key, id, seed, done: runOnce(project, id, { seed, minutes, warm, onProgress: (f) => self.postMessage({ key, id, seed, f }) }) }); } catch (e) { self.postMessage({ key, id, seed, error: e.message }); }
};
