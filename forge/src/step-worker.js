/* Alloy Forge STEP reader worker: reads a STEP file with occt-import-js off the main thread, so a big assembly (hundreds of solids, several seconds) never
 * freezes the page. Plain classic worker, no imports: it loads occt-import-js.js and its wasm from next to itself. LGPL-2.1 occt-import-js stays a separate file. */
var occt = null;
var OPTS = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.3 };
self.onmessage = function (e) {
  var d = e.data, base = d.base || '';
  var go = occt ? Promise.resolve(occt) : (function () { importScripts(base + 'occt-import-js.js'); return self.occtimportjs({ locateFile: function (p) { return base + p; } }).then(function (o) { occt = o; return o; }); })();
  go.then(function (o) {
    var r = o.ReadStepFile(d.bytes, OPTS);
    if (!r.success || !r.meshes.length) { self.postMessage({ id: d.id, ok: false, error: 'STEP file could not be read' }); return; }
    var meshes = [], tr = [];
    for (var i = 0; i < r.meshes.length; i++) {
      var m = r.meshes[i], pos = Float32Array.from(m.attributes.position.array), idx = Uint32Array.from(m.index.array);
      meshes.push({ name: m.name, pos: pos, idx: idx }); tr.push(pos.buffer, idx.buffer);
    }
    self.postMessage({ id: d.id, ok: true, meshes: meshes }, tr);
  }).catch(function (err) { self.postMessage({ id: d.id, ok: false, error: String(err && err.message || err) }); });
};
