// Runs the comparison off the page's own thread, so the map stays quick.
import { runOnce } from './study.js';
import { tune } from './tune.js';
self.onmessage = ({ data }) => {
  if (data.tune) { try { self.postMessage({ done: tune(data.project, data.tune, { onProgress: (f) => self.postMessage({ f }) }) }); } catch (e) { self.postMessage({ error: e.message }); } return; }
  const { project, id, seed, minutes, warm, key } = data;
  try { self.postMessage({ key, id, seed, done: runOnce(project, id, { seed, minutes, warm, onProgress: (f) => self.postMessage({ key, id, seed, f }) }) }); } catch (e) { self.postMessage({ key, id, seed, error: e.message }); }
};
