// Next steps after a result (headless): the heat result that says the vents are short offers "Add vents" and "Make cooler"; every strip keeps
// "Make smaller" and "Point at a part"; an edit offers "Heat again". `node --test test_next_steps.mjs`
import test from 'node:test';
import assert from 'node:assert/strict';
import { ventShortfall, ventTarget, afterRunStrip, afterEditStrip } from './src/next-steps.js';

// a tiny DOM-free h(): elements are plain objects
const h = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids: kids.flat().filter((k) => k != null) });
const labels = (strip) => strip.kids.filter((k) => k.tag === 'button').map((k) => k.attrs['data-label']);
const R = (installed, needed) => ({ summary: [{ metric: 'vent_area_installed', value: installed }, { metric: 'vent_area_needed', value: needed }] });
const proj = (n) => ({ features: [{ type: 'slot', name: 'Vents', auto: true, patN: String(n) }] });
const act = (log) => ({ addVents: (n) => log.push(['vents', n]), refine: () => log.push(['refine']), send: (t) => log.push(['send', t]), point: () => log.push(['point']), analyze: (k) => log.push(['an', k]) });

test('vent shortfall reads the heat result', () => {
  assert.deepEqual(ventShortfall(R(460, 700)), { installed: 460, needed: 700, short: true, missing: 240 });
  assert.equal(ventShortfall(R(700, 700)).short, false);
  assert.equal(ventShortfall({ summary: [] }), null);
});
test('vent target: more slots, at most 12, never fewer than one more', () => {
  const t = ventTarget(proj(5), R(460, 700)); assert.equal(t.cur, 5); assert.ok(t.want > 5 && t.want <= 12, JSON.stringify(t));
  assert.equal(ventTarget(proj(5), R(700, 700)), null);
  assert.equal(ventTarget(proj(12), R(460, 700)).atLimit, true);
});
test('heat with short vents: Add vents and Make cooler first, then the fixed ones', () => {
  const log = [], s = afterRunStrip({ h, project: proj(5), result: R(460, 700), kind: 'thermal', act: act(log) });
  assert.deepEqual(labels(s), ['Add vents', 'Make cooler', 'See it in 3D', 'Airflow', 'Make smaller', 'Point at a part']);
  assert.equal(s.attrs['data-coach'], '1', 'the reply card leaves a ready-made strip alone');
  const by = (l) => s.kids.find((k) => k.attrs && k.attrs['data-label'] === l);
  by('Add vents').attrs.onclick(); by('Make cooler').attrs.onclick(); by('Make smaller').attrs.onclick(); by('Point at a part').attrs.onclick();
  assert.equal(log[0][0], 'vents'); assert.ok(log[0][1] > 5); assert.deepEqual(log[1], ['refine']); assert.equal(log[2][0], 'send'); assert.deepEqual(log[3], ['point']);
  assert.match(by('Add vents').attrs.title, /460 mm² and about 700 mm² is needed/);
});
test('heat with enough vents, or another analysis: no vent chips, still not a dead end', () => {
  const ok = afterRunStrip({ h, project: proj(5), result: R(800, 700), kind: 'thermal', act: act([]) });
  assert.deepEqual(labels(ok), ['See it in 3D', 'Airflow', 'Make smaller', 'Point at a part']);
  const air = afterRunStrip({ h, project: proj(5), result: R(0, 0), kind: 'airflow', act: act([]) });
  assert.deepEqual(labels(air), ['Heat', 'Make smaller', 'Point at a part']);
});
test('after an edit: heat again, point, smaller; nothing without an enclosure', () => {
  assert.deepEqual(labels(afterEditStrip({ h, act: act([]), hasEnclosure: true })), ['Heat again', 'Point at a part', 'Make smaller']);
  assert.equal(afterEditStrip({ h, act: act([]), hasEnclosure: false }), null);
});
