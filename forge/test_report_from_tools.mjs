// The report that the command line and the MCP server write says the same of a design as the app's: its size and mass, the heat that is set on it, the date, and
// plainly that the analyses were not run there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps } from '../packages/core/src/model.js';
import { starterProject } from './src/starter.js';
import { createToolRegistry } from './src/tools/registry.js';
import { sizeFacts } from './src/export-ui.js';
import { standInSession } from './tools/standin/kernel.mjs';

const S = standInSession();
const client = { build: async (P) => { const b = await S.build(P); return { ...b, kernel: 'occt', check: (o) => S.check(b.id, o), dispose: () => S.dispose(b.id) }; } };
const text = (html) => html.replace(/<style>[\s\S]*?<\/style>/, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('a report from the tools has the size, the mass, the heat and the date, and says which part was not run', async () => {
  const P = applyOps(starterProject(), [{ op: 'design_enclosure', power_W: 2.5 }], { actor: 'user' }).project;
  const reg = createToolRegistry({ client, getProject: () => P, now: () => Date.UTC(2026, 11, 25, 8, 30) }), r = await reg.call('export', { format: 'report' });
  assert.ok(r.ok, r.error); const t = text(r.result.text), last = reg.last(), f = sizeFacts({ project: P, result: last.build }, { res: last.card });
  assert.match(t, /2026-12-25 08:30 UTC/);
  assert.ok(t.includes(f.envelope_mm.map((v) => v.toFixed(1)).join(' × ')), 'the outside size'); assert.ok(f.mass_g > 1 && t.includes(f.mass_g.toFixed(1)), 'the mass');
  assert.match(t, /Heat sources: board part \S+ 2\.5 W set by you/);
  assert.match(t, /Not run: heat, airflow, strength, shock/); assert.doesNotMatch(t, /in your browser/);
});

test('with no clock given, the report is dated today', async () => {
  const P = applyOps(starterProject(), [{ op: 'design_enclosure' }], { actor: 'user' }).project, r = await createToolRegistry({ client, getProject: () => P }).call('export', { format: 'report' });
  assert.ok(text(r.result.text).includes(new Date().toISOString().slice(0, 10)));
});
