// The first-visit board, the prompt that needs no model, the analysis defaults, and the model inventory. Headless.
import test from 'node:test';
import assert from 'node:assert/strict';
import { starterProject, starterAssembly, STARTER } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';
import { applyOps, emptyProject } from './src/model.js';
import { bundled, ollamaCommand, sizeText, fits, fetchCatalogue } from './src/models-catalogue.js';
import { deviceModel } from './src/device-model.js';
import { needsKey, noModel, callModel, PROVIDERS } from './src/ai.js';

const design = (text) => { const P = starterProject('a1'); const lp = localPlan(text, P); return { P, lp, r: lp.ops.length ? applyOps(P, lp.ops, { actor: 'user' }) : null }; };

test('the starter is the Pi Zero 2 W built in code: 6 solids, 65 x 30 mm board, board and parts tagged, nothing to download', () => {
  const { asset, preview } = starterAssembly();
  assert.equal(asset.parts.length, 6); assert.equal(preview.parts.length, 6); assert.equal(asset.stepB64, '');
  const b = asset.parts[0]; assert.deepEqual([b.bbox.max[0] - b.bbox.min[0], b.bbox.max[1] - b.bbox.min[1]], [65, 30]);
  assert.ok(asset.parts.every((p) => p.vol > 0), 'every solid has a volume');
  const P = starterProject('a1'), a = P.assets.a1;
  assert.equal(a.parts.filter((p) => p.tag === 'board').length, 1); assert.ok(a.parts.filter((p) => p.tag === 'component').length >= 4);
  assert.equal(P.features.length, 0, 'no enclosure yet: that is what the first prompt is for');
  assert.ok(STARTER.note.includes('assumption'));
});

test('one prompt, no model: "compact, honeycomb pattern" becomes a design_enclosure op with the words it understood', () => {
  const { lp, r } = design('Design a fitted enclosure around this board: compact, with a honeycomb pattern and vents over the chip.');
  assert.ok(lp.understood); const o = lp.ops[0]; assert.equal(o.op, 'design_enclosure'); assert.equal(o.style, 'cell'); assert.equal(o.wall, 1.2); assert.equal(o.clearance, 0.2);
  assert.ok(r.project.features.some((f) => f.type === 'enclosure'));
  assert.match(lp.say, /no AI model was used/);
});

test('rules read walls, clearance, power, style, ambient and what to run; nothing else is invented', () => {
  const P = starterProject('a1');
  let lp = localPlan('rugged tapered case, 3.5 mm walls, 2 W', P); assert.equal(lp.ops[0].style, 'bullet'); assert.equal(lp.ops[0].wall, 3.5); assert.equal(lp.ops[0].power_W, 2);
  lp = localPlan('run the heat analysis at 40 °C ambient', P); assert.equal(lp.run, 'thermal'); assert.equal(lp.ops.find((o) => o.op === 'set_ambient').ambient.temperature_K, 313.15); assert.ok(!lp.ops.some((o) => o.op === 'design_enclosure'));
  lp = localPlan('how does the airflow look', P); assert.equal(lp.run, 'airflow');
  lp = localPlan('is it strong enough for a drop', P); assert.equal(lp.run, 'structural');
  lp = localPlan('banana', P); assert.equal(lp.understood, false); assert.match(lp.say, /simple rules/);
  lp = localPlan('make it compact', emptyProject()); assert.equal(lp.understood, false, 'without a board there is nothing to design around'); assert.match(lp.say, /Import a board/);
});

test('design_enclosure leaves the analyses ready: heat on the board, gravity, vents low and high that the heat analysis uses, a mount, a drop', () => {
  const { r } = design('compact enclosure');
  const P = r.project, c = P.analysis.conditions;
  assert.equal(c.heat.length, 1); assert.equal(c.heat[0].power_W, STARTER.power_W); assert.equal(c.ambient.gravity, '-y');
  assert.deepEqual(P.features.filter((f) => f.type === 'slot').map((f) => f.name).sort(), ['Vents', 'Vents low']);
  const vents = P.ext['xyz.mdhv.thermal-estimate'].vents; assert.equal(vents.length, 2); assert.ok(vents[0].area_mm2 > 100); assert.ok(vents[1].z_mm > vents[0].z_mm, 'exhaust above intake');
  assert.equal(P.ext['xyz.mdhv.airflow'].settings.mode, 'natural'); assert.equal(c.mounts[0].kind, 'fixed'); assert.equal(P.ext['xyz.mdhv.structural'].settings.preset, 'drop');
  // asking again replaces the vents instead of stacking them, and "sealed" removes them
  const again = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', style: 'cell' }], { actor: 'user' }).project; assert.equal(again.features.filter((f) => f.type === 'slot').length, 2);
  const sealed = applyOps(P, [{ op: 'design_enclosure', asset: 'a1', vents: false }], { actor: 'user' }).project; assert.equal(sealed.features.filter((f) => f.type === 'slot').length, 0); assert.equal(sealed.ext['xyz.mdhv.thermal-estimate'].vents, undefined);
});

test('providers: keyed ones need a key; local, device and the hosted one do not; "no model" never calls out', async () => {
  for (const p of ['anthropic', 'alloy', 'openai']) assert.equal(needsKey({ provider: p }), true);
  for (const p of ['claude', 'local', 'device', 'rules']) assert.equal(needsKey({ provider: p }), false);
  assert.equal(noModel({ provider: 'rules' }), true); assert.equal(noModel({ provider: 'openai', key: '' }), true); assert.equal(noModel({ provider: 'openai', key: 'k' }), false); assert.equal(noModel({ provider: 'local' }), false);
  for (const k of ['local', 'device', 'rules']) assert.ok(PROVIDERS[k]);
  await assert.rejects(callModel({ provider: 'rules' }, [{ role: 'user', content: 'x' }]), /read by rules/);
  await assert.rejects(callModel({ provider: 'device' }, [{ role: 'user', content: 'x' }]), /no built-in model/);
});

test('a local server is called without a key, at the base URL given', async () => {
  const seen = []; const f = globalThis.fetch;
  globalThis.fetch = async (url, o) => { seen.push([url, o.headers]); return { ok: true, json: async () => ({ choices: [{ message: { content: '{"ops":[]}' } }] }) }; };
  try { const t = await callModel({ provider: 'local', base: 'http://localhost:11434/v1/', model: 'qwen2.5:3b', key: '' }, [{ role: 'user', content: 'hi' }]); assert.equal(t, '{"ops":[]}'); } finally { globalThis.fetch = f; }
  assert.equal(seen[0][0], 'http://localhost:11434/v1/chat/completions'); assert.equal(seen[0][1].authorization, undefined);
});

test('the inventory: a bundled snapshot of official GGUF models with provenance, an Ollama command, and a fit hint', () => {
  const c = bundled(); assert.ok(c.models.length >= 5); assert.match(c.source, /nooz/);
  assert.ok(c.models.every((m) => m.name && m.bytes > 0), 'named and sized');
  assert.ok(c.models.every((m) => !/abliterat/i.test(m.id)), 'official releases only');
  assert.ok(c.models.filter((m) => m.url).every((m) => m.url.startsWith('https://')), 'https downloads only');
  const q = c.models.find((m) => m.repo && m.quant); assert.match(ollamaCommand(q), /^ollama run hf\.co\/.+\/.+:Q4/); assert.equal(sizeText(1.1e9), '1.1 GB');
  assert.equal(fits({ bytes: 9e9 }, 8), false); assert.equal(fits({ bytes: 1e9 }, 8), true);
});

test('updating the list is an explicit fetch and a bad answer is an error, not a silent change', async () => {
  const ok = await fetchCatalogue(async () => ({ ok: true, json: async () => ({ lastUpdated: '2099-01-01', models: [{ id: 'x', name: 'X', kind: 'LLM_GGUF', policySafe: true, sizeBytes: 1e9, downloadUrl: 'http://insecure/x.gguf' }, { id: 'y', name: 'Y', kind: 'SD_IMAGE', sizeBytes: 1 }] }) }));
  assert.equal(ok.models.length, 1); assert.equal(ok.models[0].url, null, 'a non-https download is dropped'); assert.equal(ok.updated, '2099-01-01');
  await assert.rejects(fetchCatalogue(async () => ({ ok: false, status: 404 })), /404/); await assert.rejects(fetchCatalogue(async () => ({ ok: true, json: async () => ({}) })), /format/);
});

test('the device model: absent on the web; in a shell it goes through the DeviceLLM plugin and a missing native part is said plainly', async () => {
  assert.equal(deviceModel({}), null);
  const calls = []; const win = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios', registerPlugin: () => ({ generate: async (o) => { calls.push(o); return { text: 'hello' }; }, status: async () => ({ system: { available: true, name: 'Apple' } }) }) } };
  const d = deviceModel(win); assert.equal(await d.generate({ system: 's', messages: [{ role: 'user', content: 'x' }] }), 'hello'); assert.equal(calls[0].model, 'system'); assert.equal((await d.status()).system.name, 'Apple');
  const bare = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', registerPlugin: () => ({ generate: async () => { throw new Error('"DeviceLLM" plugin is not implemented on android'); } }) } };
  await assert.rejects(deviceModel(bare).generate({ messages: [] }), /does not include the on-device model yet/);
});

test('the enclosure has openings for the connectors: one through the wall per part at the board edge, a little larger than the part, none for parts inside', () => {
  const P = starterProject('a1'); const r = applyOps(P, [{ op: 'design_enclosure', asset: 'a1' }], { actor: 'user' });
  const cuts = r.project.pcb.cutouts; assert.deepEqual(cuts.map((c) => c.name).sort(), ['port: MINI_HDMI', 'port: USB_DATA', 'port: USB_POWER']);
  const board = r.project.pcb.components.find((c) => c.role === 'board').box, hdmi = r.project.pcb.components.find((c) => c.name === 'MINI_HDMI').box, cut = cuts.find((c) => c.name === 'port: MINI_HDMI').box;
  assert.ok(cut[0] < hdmi[0] && cut[1] > hdmi[1] && cut[2] < hdmi[2] && cut[3] > hdmi[3], 'larger than the part');
  assert.ok(cut[5] > board[5] + 0.3 + 1.6, 'runs out past the wall (board edge + clearance + wall)'); assert.ok(cut[4] < hdmi[5], 'starts inside the part\'s end');
  assert.ok(!cuts.some((c) => /GPIO|SoC|BOARD/.test(c.name)), 'the header footprint, the chip and the board get no opening');
  assert.match(r.log.join(' '), /ports: 3 openings/);
  // designing again replaces the openings instead of stacking them
  const again = applyOps(r.project, [{ op: 'design_enclosure', asset: 'a1', style: 'cell' }], { actor: 'user' }).project; assert.equal(again.pcb.cutouts.length, 3);
});

test('wall and clearance: the person\'s clearance is kept (the cap is sized from wall + clearance, not the clearance raised), a wall under 1.2 mm is raised to the printable floor, and the enclosure\'s own values are kept on the next design', () => {
  const thin = applyOps(starterProject('a1'), [{ op: 'design_enclosure', asset: 'a1', wall: 1.2, clearance: 0.2 }], { actor: 'user' });
  const f = thin.project.features.find((x) => x.type === 'enclosure'); assert.equal(+f.wall, 1.2); assert.equal(+f.clearance, 0.2); assert.doesNotMatch(thin.log.join(' '), /clearance raised/);
  assert.ok(f.spec.cap.thickness <= +f.wall + +f.clearance + 1e-9 && f.spec.cap.plugDepth <= f.spec.cap.thickness, 'the cap never reaches past wall + clearance behind the board: ' + JSON.stringify(f.spec.cap));
  const floor = applyOps(starterProject('a1'), [{ op: 'design_enclosure', asset: 'a1', wall: 0.8 }], { actor: 'user' }); assert.equal(+floor.project.features.find((x) => x.type === 'enclosure').wall, 1.2); assert.match(floor.log.join(' '), /wall raised to 1.2/);
  const zero = applyOps(starterProject('a1'), [{ op: 'design_enclosure', asset: 'a1', wall: 1.2, clearance: 0 }], { actor: 'user' }).project.features.find((x) => x.type === 'enclosure'); assert.equal(+zero.clearance, 0, 'an explicit 0 mm clearance is not raised');
  const kept = applyOps(thin.project, [{ op: 'design_enclosure', asset: 'a1', style: 'bullet' }], { actor: 'user' }).project.features.find((x) => x.type === 'enclosure'); assert.equal(kept.wall, f.wall); assert.equal(kept.clearance, f.clearance);
  assert.equal(localPlan('very thin walls, 0.5 mm wall', starterProject('a1')).ops[0].wall, 1.2);
});
