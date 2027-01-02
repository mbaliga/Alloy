// Works out the offset of a path of very many points off the page's own thread, so that the page stays at hand and it can be stopped.
import { offsetOf } from './edit.js';
self.onmessage = ({ data: { n, by } }) => { try { self.postMessage({ lists: offsetOf(n, by, 30000) }); } catch (e) { self.postMessage({ error: e.message }); } };
