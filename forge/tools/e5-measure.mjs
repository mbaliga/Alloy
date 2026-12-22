// E5 budget run: a 200-part STEP assembly made in code (no third-party file), read the way Forge reads it, with each step timed.
//   node tools/e5-measure.mjs [--parts 200] [--build]
// Reports: file size, preview read (occt-import-js), B-rep read (replicad importSTEP), binding parts to solids, outlines for every part,
// design_enclosure in box and real mode, and (with --build) a build plus the exact check in both modes. Peak RSS is sampled throughout.
// Node on this machine, not Chrome on a phone: read the numbers as relative, not as the phone budget.
import * as R from 'replicad';
import initOC from 'replicad-opencascadejs';
import occtimportjs from 'occt-import-js';
import { makeOps } from '../../packages/kernel/src/occt/ops.js';
import { createSession } from '../../packages/kernel/src/occt/session.js';
import { createLocalClient } from '../../packages/kernel/src/occt/client.js';
import { applyOps, emptyProject } from '../../packages/core/src/model.js';
import { readAssembly, previewCache } from '../../packages/core/src/assembly.js';
import { outlineOfVerts, partVerts } from '../../packages/core/src/part-shapes.js';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const N = +arg('--parts', 200), BUILD = process.argv.includes('--build');
let peak = 0; const sample = () => { peak = Math.max(peak, process.memoryUsage().rss); }; const timer = setInterval(sample, 20);
const ms = async (f) => { sample(); const t = performance.now(), v = await f(); sample(); return [v, Math.round(performance.now() - t)]; };
const mute = async (f) => { const w = process.stdout.write; process.stdout.write = () => true; try { return await f(); } finally { process.stdout.write = w; } };

const oc = await initOC(); R.setOC(oc);
const k = makeOps(R, oc), S = createSession(k), client = createLocalClient(S), occt = await occtimportjs();

// A board 180 x 120 with N-1 parts on a grid: chips (boxes), tall caps (cylinders standing), rolls (cylinders lying along x), and identical nuts.
const parts = [{ shape: R.makeBaseBox(180, 120, 1.6), name: 'BOARD' }];
const cols = 18, pitch = 9.5;
for (let i = 0; i < N - 1; i++) {
  const x = -85 + (i % cols) * pitch, y = -55 + Math.floor(i / cols) * pitch, kind = i % 4;
  let shape, name;
  if (kind === 0) { shape = R.makeBaseBox(6, 5, 1.2).translate(x, y, 1.6); name = 'CHIP'; }
  else if (kind === 1) { shape = R.makeCylinder(2.5, 4 + (i % 7), [x, y, 1.6], [0, 0, 1]); name = 'CAP'; }
  else if (kind === 2) { shape = R.makeCylinder(2, 7, [x - 3.5, y, 3.6], [1, 0, 0]); name = 'ROLL'; }
  else { shape = R.makeBaseBox(5, 5, 2.4).translate(x, y, 1.6); name = 'M3_NUT'; }
  parts.push({ shape, name });
}
const [bytes, tMake] = await ms(async () => new Uint8Array(await mute(() => R.exportSTEP(parts).arrayBuffer())));
const [{ asset, preview }, tPreview] = await ms(() => readAssembly(occt, bytes, 'synthetic-200'));
const P0 = emptyProject(); P0.assets.a1 = asset; previewCache.put('a1', asset, preview);
const [comp, tBrep] = await ms(() => R.importSTEP(new Blob([bytes])));
const [bind, tBind] = await ms(() => S.bindingOf(asset, comp));
const [outlines, tOutl] = await ms(() => asset.parts.map((_, i) => outlineOfVerts(partVerts(asset, preview, i)).outline));
const [Pbox, tBox] = await ms(() => applyOps(P0, [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' }).project);
const [Preal, tReal] = await ms(() => applyOps(Pbox, [{ op: 'set_part_shapes', mode: 'real' }], { actor: 'user' }).project);
const res = {
  parts: asset.parts.length, solids: bind.solids.length, unbound: bind.unbound.length, step_bytes: bytes.length, base64_bytes: asset.stepB64 ? asset.stepB64.length : 0,
  ms: { make_step: tMake, preview_read: tPreview, brep_read: tBrep, bind: tBind, outlines: tOutl, design_box: tBox, refit_real: tReal },
  outlines: outlines.filter(Boolean).length, components: (Preal.pcb.components || []).length, components_with_outline: (Preal.pcb.components || []).filter((c) => c.outline).length,
};
if (BUILD) for (const [m, P] of [['box', Pbox], ['real', Preal]]) {
  const [b, tb] = await ms(() => client.build(P)); const [sc, tc] = await ms(() => b.check({}));
  res.ms[`build_${m}`] = tb; res.ms[`check_${m}`] = tc; res[`check_${m}`] = { passed: sc.passed, rows: sc.checks.length, shapes: sc.metrics && sc.metrics.part_shapes };
}
clearInterval(timer); sample(); res.peak_rss_mb = Math.round(peak / 1e6);
console.log(JSON.stringify(res, null, 2));
process.exit(0);
