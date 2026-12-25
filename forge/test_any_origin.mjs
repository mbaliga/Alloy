// A board file has its origin wherever its program put it: a corner, the middle, a page that starts far off with y pointing down (negative numbers), and it may lie turned by a quarter.
// None of that is part of the design. The same board is designed at each place, in every way to close a case and every look, and has to give the same case up to the shift: the same walls,
// openings, vents, checks and mounts, the same answer from Heat, and the same result of a sentence. Exact checks on the mesh stand-in (tools/standin/kernel.mjs).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { applyOps, emptyProject } from '../packages/core/src/model.js';
import { ventsFromFeatures, syncVents } from '../packages/core/src/vents.js';
import { caseFaces } from '../packages/core/src/on-face.js';
import { caseFrame } from '../packages/core/src/meaning-types.js';
import { enclosureFrame, templateList } from '../packages/core/src/ext/templates.js';
import { ExtRegistry, memoryStore } from '../packages/core/src/ext/registry.js';
import { ExtHost } from '../packages/core/src/ext/host.js';
import { ExtApi } from '../packages/core/src/ext/api.js';
import { createResolver } from '../packages/core/src/ext/resolve.js';
import { createAnalysisRunner } from './src/analysis/runner.js';
import { createResultCache, memoryStore as memResults } from './src/analysis/cache.js';
import { packDir } from './tools/pack-ext.mjs';
import { projectFromParts, BOARDS } from './tools/synth-boards.mjs';
import { standInSession } from './tools/standin/kernel.mjs';
import { localPlan } from './src/local-prompt.js';

const S = standInSession(), HOSTS = []; after(() => HOSTS.forEach((h) => h.stopAll()));
const board = (re) => BOARDS[Object.keys(BOARDS).find((n) => re.test(n))], PI = board(/pi zero/), LARGE = board(/large board/);
const TURN = [(b) => b, ([a, b, c, d, ...z]) => [-d, -c, a, b, ...z], ([a, b, c, d, ...z]) => [-b, -a, -d, -c, ...z], ([a, b, c, d, ...z]) => [c, d, -b, -a, ...z]];
const put = (parts, [dx, dy], turn = 0) => parts.map(([n, b]) => { const q = TURN[turn](b); return [n, [q[0] + dx, q[1] + dx, q[2] + dy, q[3] + dy, q[4], q[5]]]; });
const PLACES = { 'a corner': [32.5, 15], 'the page of a sheet, y down': [130, -90], 'below and to the left': [-130, 90], 'an odd place': [47.333, 33.127] };
const LOOKS = { sleeve: {}, clamshell: { architecture: 'clamshell' }, snap: { architecture: 'snap' }, slide: { architecture: 'slide' }, tapered: { style: 'bullet' }, 'tapered clamshell': { style: 'bullet', architecture: 'clamshell' }, organic: { style: 'organic' }, cells: { style: 'cell' }, tightest: { compact: 2 } };
const design = (parts, at, turn, o) => applyOps(projectFromParts(put(parts, at, turn), 'b', 'a1'), [{ op: 'design_enclosure', asset: 'a1', ...o }], { actor: 'user' });

/** What a case is, seen from its own corner: every number less the least x, y, z of the built bodies. */
async function seen(P) {
  const b = await S.build(P), card = S.check(b.id), lo = [0, 1, 2].map((k) => Math.min(...b.bodies.map((x) => x.bbox.min[k]))), hi = [0, 1, 2].map((k) => Math.max(...b.bodies.map((x) => x.bbox.max[k])));
  const v = ventsFromFeatures(P, b, { final: true }), F = caseFaces(P), fr = enclosureFrame(P), cf = caseFrame(P, P.features.find((f) => f.type === 'enclosure')), less = (x, k) => x - lo[k];
  const out = { volume: b.bodies.map((x) => x.volume / 100), size: hi.map((q, k) => q - lo[k]), failing: card.checks.filter((c) => !c.pass && c.severity !== 'advisory').map((c) => c.label), broken: Object.values(b.status).filter((s) => s.ok === false).map((s) => s.error),
    vents: [v.total_mm2 / 10, v.count, v.skipped.length], ventBox: v.shell && [0, 1, 2].flatMap((k) => [less(v.shell.lo[k], k), less(v.shell.hi[k], k)]), openings: P.pcb.cutouts.filter((c) => c.box).map((c) => [c.name, ...c.box.map((w, i) => (typeof w === 'number' ? less(w, i >> 1) : w))]).sort((p, q) => (p[0] < q[0] ? -1 : 1)),
    mount: [0, 1, 2].flatMap((k) => [less(fr.outer.min[k], k), less(fr.outer.max[k], k)]), labels: [less(cf.x0, 0), less(cf.x1, 0), less(cf.zc, 2)], front: less(F.at('-x', [lo[0], 0, 0]), 0),
    steps: P.features.filter((f) => f.type !== 'enclosure').map((f) => [f.type, f.name, ...(f.pos || f.at || []).map((q, k) => less(+q, k))]), bodies: b.bodies.map((x) => ({ name: x.name, volume: x.volume, bbox: x.bbox })) };
  S.dispose(b.id); return out;
}
/** The first field that differs by more than `tol` in a number or at all in a word; '' when they are the same. */
function differs(a, b, tol = 0.12) {
  for (const k of Object.keys(a)) if (k !== 'bodies') { const flat = (v) => (Array.isArray(v) ? v.flatMap(flat) : [v]), x = flat(a[k]), y = flat(b[k]); if (x.length !== y.length || x.some((v, i) => (typeof v === 'number' ? !(Math.abs(v - y[i]) <= tol) : v !== y[i]))) return `${k}: ${JSON.stringify(a[k]).slice(0, 300)} is now ${JSON.stringify(b[k]).slice(0, 300)}`; }
  return '';
}

for (const [look, o] of Object.entries(LOOKS)) test(`${look}: the same board gives the same case wherever its origin is`, async () => {
  const bad = [];
  for (const [turn, parts] of [[0, PI], [1, LARGE]]) {
    const z = await seen(design(parts, [0, 0], turn, o).project); assert.deepEqual([z.failing, z.broken], [[], []], `${look}: a case that passes`);
    if (z.vents[1]) assert.ok(z.vents[0] > 5, 'its vents are open');
    for (const [place, at] of Object.entries(PLACES).filter((_, i) => i % 2 === turn)) { const r = design(parts, at, turn, o), d = differs(z, await seen(r.project)); if (d) bad.push(`${place}, turned ${turn}: ${d}`); assert.doesNotMatch(r.log.join('\n'), /vents: .*\(0 mm²/, 'the note says how open the vents are'); }
  }
  assert.deepEqual(bad, []);
}, { timeout: 110000 });

test('a quarter turn, or two or three, is the same board: the same size, walls, checks and air', async () => {
  for (const o of [LOOKS.sleeve, LOOKS.clamshell]) { const z = await seen(design(PI, [0, 0], 0, o).project); for (const turn of [1, 2, 3]) for (const at of [[0, 0], [130, -90]]) { const q = await seen(design(PI, at, turn, o).project), pick = ({ size, vents, failing, volume }) => ({ size, vents, failing, volume }); assert.equal(differs(pick(z), pick(q), 0.4), '', `turned ${turn} at ${at}`); } }
});

const SAID = ['make it 5 mm taller', 'make it 10 mm longer', 'engrave AB on the top', 'emboss V2 on the left side', 'engrave AB on the front', 'label the HDMI', 'add 3 vents', 'bigger openings', 'make the walls 2.4 mm', 'rounded corners 4 mm', 'tapered body'];
test('a sentence does the same to the case wherever the board is', async () => {
  for (const o of [LOOKS.sleeve, LOOKS.clamshell]) {
    const Z = design(PI, [0, 0], 1, o).project, z = await seen(Z), Q = design(PI, PLACES['the page of a sheet, y down'], 1, o).project, q = await seen(Q);
    for (const t of o === LOOKS.sleeve ? SAID : SAID.filter((_, i) => i % 3 === 0)) {
      const [a, b] = [localPlan(t, Z, { bodies: z.bodies }), localPlan(t, Q, { bodies: q.bodies })]; assert.ok(a.ops.length, t); assert.deepEqual(b.ops.map((x) => x.op), a.ops.map((x) => x.op), t);
      const [x, y] = [await seen(applyOps(Z, a.ops, { actor: 'user' }).project), await seen(applyOps(Q, b.ops, { actor: 'user' }).project)]; assert.deepEqual(y.broken, [], t); assert.equal(differs(x, y, 0.2), '', t);
      if (/engrave|emboss|label/.test(t)) assert.ok(Math.abs(y.bodies.reduce((s, m) => s + m.volume, 0) - q.bodies.reduce((s, m) => s + m.volume, 0)) > 0.5, `${t}: the letters are in the case`);
    }
  }
}, { timeout: 110000 });

const nodeWorker = (script) => { const w = new Worker(script, { eval: true }); return { post: (m) => w.postMessage(m), onMessage: (f) => w.on('message', f), onError: (f) => w.on('error', f), terminate: () => w.terminate() }; };
async function packages(dirs, box) { const registry = new ExtRegistry({ store: memoryStore() }), host = new ExtHost({ createWorker: nodeWorker, api: new ExtApi({ getProject: () => box.P || emptyProject(), getBuild: () => box.b, isEnabled: () => true, userStore: { get() {}, set() {} } }) }); HOSTS.push(host); for (const d of dirs) await registry.install(await packDir('examples/ext/' + d)); return { registry, host }; }

test('Heat gives the same temperatures wherever the board is, with the same air through the vents', async () => {
  const box = {}, { registry, host } = await packages(['thermal-estimate'], box), runner = createAnalysisRunner({ registry, host, cache: createResultCache({ store: memResults() }) }), HEAT = 'xyz.mdhv.thermal-estimate';
  for (const o of [{}, { architecture: 'clamshell' }]) {
    let first = null;
    for (const at of [[0, 0], ...Object.values(PLACES)]) {
      const P = design(PI, at, 0, { ...o, power_W: 3 }).project; P.extensions = [{ id: HEAT, enabled: true, name: HEAT, version: '0.1.0' }]; box.P = P; box.b = await S.build(P); syncVents(P, box.b, { final: true });
      const r = await runner.run(P, box.b, HEAT, runner.declared(P)[0].item.id), now = Object.fromEntries(r.summary.map((s) => [s.metric, s.value])); assert.ok(now.vent_area_installed > 100, `air gets in at ${at}`);
      if (!first) first = now; else for (const [k, v] of Object.entries(first)) assert.ok(Math.abs(now[k] - v) <= Math.max(0.1, Math.abs(v) * 0.005), `${k} at ${at}: ${v} and ${now[k]}`);
    }
  }
}, { timeout: 110000 });

test('a mount from a package is joined to the case wherever the board is', async () => {
  const box = {}, { registry, host } = await packages(['din-rail', 'wall-mount', 'desk-stand'], box), res = createResolver({ registry, host }); assert.ok(templateList().length >= 3);
  for (const t of ['add wall mount ears', 'add desk feet', 'add a DIN rail clip']) {
    const got = []; for (const at of [[0, 0], PLACES['the page of a sheet, y down']]) {
      const P = design(PI, at, 1, {}).project, r = localPlan(t, P, {}); assert.ok(r.ops.length, t); const N = applyOps(P, r.ops, { actor: 'user' }).project, prep = await res.prepare(N), b = await S.build(prep.project); res.mergeStatus(b, prep, N);
      const card = res.mergeChecks(S.check(b.id), await res.checkRows(N, { build: b })), shell = b.bodies.find((x) => x.name === 'Shell'); assert.equal(shell.solids, 1, `${t} at ${at}: one piece`); got.push([shell.volume / 100, ...[0, 1, 2].map((k) => shell.bbox.max[k] - shell.bbox.min[k]), card.checks.filter((c) => !c.pass).length]); S.dispose(b.id);
    }
    got[0].forEach((v, i) => assert.ok(Math.abs(v - got[1][i]) < 0.2, `${t}: ${got[0]} and ${got[1]}`));
  }
}, { timeout: 110000 });
