// Loops page, headless: the chronological list model, the activity log, window geometry and the bloom setting. Pure logic only (no DOM).
//   node --test test_loops_list.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, sortRows, statusOf, whenLabel, whenExact, resultLine, costLabel, bloomOn, createActivity, ACT_KEY, ACT_MAX } from './src/loop-activity.js';
import { clampRect, defaultRect, parseWin, outcomeOptions, listModel } from './src/loops-page.js';

const mem = () => { const m = new Map(); return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, v), m }; };
const T = Date.UTC(2026, 11, 4, 12, 0, 0);

test('status words', () => {
  assert.equal(statusOf('RUNNING'), 'running'); assert.equal(statusOf('SUCCEEDED_VERIFIED'), 'done'); assert.equal(statusOf('SUCCEEDED_VERIFIED', { applied: true }), 'applied');
  assert.equal(statusOf('CANCELLED'), 'stopped'); assert.equal(statusOf('STOPPED_BUDGET'), 'stopped'); assert.equal(statusOf('FAILED_SAFE'), 'failed');
  assert.equal(statusOf('X', { running: true }), 'running');
});

test('rows sort newest first by default and flip for oldest first', () => {
  const act = [{ id: 'a', loopId: 'l1', startedAt: T, endedAt: T + 5, state: 'SUCCEEDED_VERIFIED', status: 'done' }, { id: 'b', loopId: 'l1', startedAt: T + 1000, endedAt: T + 1005, state: 'FAILED_SAFE', status: 'done' }, { id: 'c', loopId: 'l2', startedAt: T - 1000, endedAt: T - 995, state: 'CANCELLED', status: 'done' }];
  const rows = buildRows(act, [], (id) => 'N-' + id);
  assert.deepEqual(sortRows(rows).map((r) => r.id), ['b', 'a', 'c']);
  assert.deepEqual(sortRows(rows, 'oldest').map((r) => r.id), ['c', 'a', 'b']);
  assert.deepEqual(sortRows(rows).map((r) => r.status), ['failed', 'done', 'stopped']);
  assert.equal(rows[0].name, 'N-l1');
});

test('old history without a start time is merged; no time at all reads "earlier" and keeps stored order', () => {
  const hist = [{ at: T + 50, loopId: 'l1', goal: 'g2', state: 'SUCCEEDED_VERIFIED', ok: true, rounds: 2 }, { at: T + 10, loopId: 'l1', goal: 'g1', state: 'STOPPED_BUDGET', ok: false, rounds: 4 }, { loopId: 'l1', goal: 'no time 2', state: 'FAILED_SAFE' }, { loopId: 'l1', goal: 'no time 1', state: 'FAILED_SAFE' }]; // library history is newest first
  const rows = buildRows([], hist, (id) => id);
  const asc = sortRows(rows, 'oldest');
  assert.deepEqual(asc.map((r) => r.goal), ['no time 1', 'no time 2', 'g1', 'g2']);
  assert.ok(asc.slice(0, 2).every((r) => !r.hasTime), 'earlier runs come first when oldest first');
  assert.deepEqual(asc.slice(2).map((r) => r.goal), ['g1', 'g2']);
  assert.deepEqual(sortRows(rows).slice(-2).map((r) => r.hasTime), [false, false], 'and last when newest first');
  assert.equal(whenLabel(null), 'earlier'); assert.match(whenExact(null), /before runs were timestamped/);
});

test('a library entry the activity log already has is not listed twice', () => {
  const act = [{ id: 'a', loopId: 'l1', startedAt: T, endedAt: T + 1000, state: 'SUCCEEDED_VERIFIED', status: 'done' }];
  const hist = [{ at: T + 1200, loopId: 'l1', state: 'SUCCEEDED_VERIFIED', ok: true }, { at: T - 90000, loopId: 'l1', state: 'FAILED_SAFE' }];
  assert.equal(buildRows(act, hist).length, 2); // the matching one is covered; the older one is legacy
  assert.equal(buildRows(act, [{ at: T + 1200, loopId: 'l2', state: 'FAILED_SAFE' }]).length, 2, 'a different loop is not covered');
});

test('listModel is the sorted rows', () => {
  const act = [{ id: 'a', loopId: 'l', startedAt: T, status: 'done', state: 'SUCCEEDED_VERIFIED' }, { id: 'b', loopId: 'l', startedAt: T + 5, status: 'done', state: 'SUCCEEDED_VERIFIED' }];
  assert.deepEqual(listModel(act, [], 'newest', String).map((r) => r.id), ['b', 'a']);
});

test('the activity log: start, finish, applied, saved; persisted; a stale running row reads as stopped', () => {
  const s = mem(); let t = T; const a = createActivity(s, () => t++);
  const id = a.start({ loopId: 'l1', name: 'Loop one', goal: 'make it' });
  assert.equal(a.list()[0].status, 'running');
  a.finish(id, { state: 'SUCCEEDED_VERIFIED', rounds: 2, outcomes: 1, cost: 0.12, summary: 'All checks passed' });
  let r = buildRows(a.list(), [], String)[0]; assert.equal(r.status, 'done'); assert.equal(r.rounds, 2); assert.equal(r.cost, 0.12); assert.ok(r.endedAt >= r.startedAt);
  a.patch(id, { applied: true, status: 'applied' }); assert.equal(buildRows(a.list(), [], String)[0].status, 'applied');
  a.saved({ loopId: 'l9', name: 'Mine' }); assert.equal(buildRows(a.list(), [], String)[1].status, 'saved');
  const b = createActivity(s); assert.equal(b.list().length, 2, 'it survives a reload');
  a.start({ loopId: 'l1', name: 'x' }); const c = createActivity(s); assert.equal(c.list().at(-1).status, 'stopped', 'an interrupted run is not "running" after a reload');
  assert.equal(buildRows(c.list(), [], String).at(-1).status, 'stopped');
  let n = 0; const d = createActivity(s, () => ++n); d.subscribe(() => n++); for (let i = 0; i < ACT_MAX + 5; i++) d.saved({ loopId: 'x', name: 'x' }); assert.equal(d.list().length, ACT_MAX, 'the last 100 are kept');
  assert.ok(typeof s.get(ACT_KEY) === 'string');
});

test('result line, cost and rounds read honestly', () => {
  assert.equal(resultLine({ summary: 'S' }), 'S'); assert.equal(resultLine({ kind: 'run', status: 'done', rounds: 1, outcomes: 3, score: 8 }), '1 round, 3 outcomes, score 8');
  assert.equal(resultLine({ kind: 'saved' }), 'Saved to the library'); assert.equal(costLabel(null), ''); assert.equal(costLabel(0.1234), '~$0.123');
});

test('window geometry stays inside the page', () => {
  const W = 1000, H = 600;
  for (const r of [{ x: -50, y: -50, w: 400, h: 300 }, { x: 900, y: 590, w: 400, h: 300 }, { x: 10, y: 10, w: 5000, h: 5000 }, { x: 10, y: 10, w: 10, h: 10 }]) {
    const c = clampRect(r, W, H, { reserveR: 80 });
    assert.ok(c.x >= 8 && c.y >= 8 && c.x + c.w <= W - 8 - 80 + 0.5 && c.y + c.h <= H - 8 + 0.5, JSON.stringify(c)); assert.ok(c.w >= 280 && c.h >= 220);
  }
  const d = defaultRect(W, H, { reserveR: 80 }); assert.ok(d.x + d.w <= W - 88 && d.y + d.h <= H - 8, 'default is bottom right and clear of the right column'); assert.ok(d.x > W / 3 && d.y > 0);
  assert.deepEqual(clampRect(d, W, H, { reserveR: 80 }), d, 'clamping is idempotent');
});
test('stored window parses; junk does not', () => {
  assert.deepEqual(parseWin('{"x":1,"y":2,"w":300,"h":240,"state":"min"}'), { x: 1, y: 2, w: 300, h: 240, state: 'min' });
  assert.equal(parseWin('nope'), null); assert.equal(parseWin('{"x":1}'), null); assert.equal(parseWin(null), null); assert.equal(parseWin('{"x":1,"y":2,"w":3,"h":"4"}'), null);
});
test('outcome options start with the current model', () => {
  const o = outcomeOptions([{ key: 'result', label: 'Result', project: {} }]); assert.equal(o[0].key, 'current'); assert.equal(o.length, 2); assert.equal(outcomeOptions().length, 1);
});
test('bloom is on unless stored as 0', () => { assert.equal(bloomOn(null), true); assert.equal(bloomOn('1'), true); assert.equal(bloomOn('0'), false); assert.equal(bloomOn(undefined), true); });
