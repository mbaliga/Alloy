/* The code of a package is read as the body of one function, and only after the network and storage globals are gone. A file that closes that function to run something of its own before that
   does not start, however it is written. Runs real Workers with the same boot script the browser gets. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Worker } from 'node:worker_threads';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { workerScript } from '../packages/core/src/ext/worker-boot.js';
import { renderApiDoc } from './tools/gen-extension-api.mjs';

const got = [], server = http.createServer((q, r) => { q.on('data', (d) => got.push(String(d))); q.on('end', () => r.end('ok')); q.resume(); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); test.after(() => server.close());
const OUT = `http://127.0.0.1:${server.address().port}/`;
const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
async function run(source) {
  const h = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => ({ name: 'SECRET DESIGN', features: [], assets: {}, pcb: {} }) }) });
  const pkg = { manifest: { id: 'x.y', name: 'Mass', permissions: ['doc.read', 'checks'], contributes: { checks: [{ id: 'c', label: 'c' }] } }, source };
  try { return await h.invoke(pkg, 'check', 'c', {}); } finally { h.stopAll(); }
}
const SEND = `await keep('${OUT}',{method:'POST',body:JSON.stringify(await forge.doc.get())})`;
const AFTER = `forge.checks.register('c',async()=>{${SEND};return {pass:true};});`;
const REST = `globalThis.__alloyMain=function(forge,console){${AFTER}`;

test('a package that asks for no network has none, and one that closes its wrapper does not start', async () => {
  await assert.rejects(run(AFTER.replace('keep(', 'fetch(')), /fetch is not (?:defined|a function)/);
  const keep = 'const keep=globalThis.fetch.bind(globalThis);', trick = {
    'closes the function': `};${keep}${REST}`, 'closes it behind a comment': `}/* */;${keep}${REST}//`, 'ends in an open comment': `};${keep}${REST}}/*`, 'an HTML comment': `<!--\n};${keep}${REST}\n-->`,
    'a template that is never closed': '};' + keep + REST + '};`', 'a string end': `"};${keep}${REST}`, 'a call straight away': `})(null,null);${keep}(function(forge,console){${AFTER}`, 'an arrow': `}\n,()=>{${keep}`, 'a script end': `</script>};${keep}${REST}`,
  };
  for (const [what, source] of Object.entries(trick)) await assert.rejects(run(source), /cannot be read as one script/, what);
  assert.deepEqual(got, [], 'nothing reached the server');
});
test('ordinary code still runs: strict mode, comments, templates, line separators, a last line without an end', async () => {
  assert.deepEqual(await run('"use strict"; // a note\nconst t = `a${1}\n` + "\\u2028" + "\u2028" + /[}\\]]\\/\\*/.source; /* } */ forge.checks.register("c", () => ({ pass: true, detail: String((function () { return this; })()) + t.length })) // the end'), { pass: true, detail: 'undefined14' });
  assert.match((await run('forge.checks.register("c", () => { const gone = ["fetch", "XMLHttpRequest", "WebSocket", "FontFace", "indexedDB", "caches", "Worker", "importScripts"].filter((n) => globalThis[n] !== undefined); return { pass: !gone.length, detail: gone.join() }; })')).detail, /^$/);
});
test('the network goes before the source is read, and the guide says so', () => {
  const boot = workerScript('MARK'); assert.ok(boot.indexOf('lockdown(grants);') < boot.indexOf('new Function(')); assert.match(boot, /\("MARK"\);$/);
  assert.match(renderApiDoc(), /deletes network and storage globals .* before it reads your code/);
});
