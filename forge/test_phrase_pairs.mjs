// The rule every request keeps: a phrase Forge understands alone is not lost beside another one. Requests are built from two and three phrases (how the case closes, its look, vents, colour, material,
// walls, screws, corners, size, one opening, room for one part) in every order and joining, on a board, on cases of every kind with and without vents, and on the plain box and lid. Each phrase has to be in the
// design that comes out, or named in the reply with what became of it. A share of the requests runs here; ALL_PHRASES=1 runs every pair.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOps, wizardProject } from '../packages/core/src/model.js';
import { autoRows } from '../packages/core/src/vent-rows.js';
import { starterProject } from './src/starter.js';
import { localPlan } from './src/local-prompt.js';

const run = (P, ops) => applyOps(P, ops, { actor: 'user' }).project, enc = (P) => P.features.find((f) => f.type === 'enclosure') || {}, bodies = (P) => (enc(P).type ? [enc(P).body || 'Shell', enc(P).capBody || 'Cap'] : ['Base', 'Lid']);
const on = (P, key, v) => bodies(P).some((b) => ((P.bodies || {})[b] || {})[key] === v), did = (r, op) => r.ops.some((o) => o.op === op), arch = (P) => enc(P).architecture || 'sleeve';
// [kind, words, joined after a word with "in" or "with", is it in the design?, the words a reply must hold when it is not]
const PH = [
  ['close', 'snap fit', 'with', (P) => arch(P) === 'snap', /snap/i], ['close', 'clamshell', 'with', (P) => arch(P) === 'clamshell', /clamshell/i], ['close', 'sliding lid', 'with', (P) => arch(P) === 'slide', /slid/i],
  ['look', 'honeycomb pattern', 'with', (P) => enc(P).style === 'cell', /honeycomb|pattern/i], ['look', 'tapered body', 'with', (P) => enc(P).style === 'bullet', /taper/i], ['look', 'bullet nose', 'with', (P) => enc(P).style === 'bullet', /bullet|taper/i],
  ['vents', 'vents', 'with', (P) => autoRows(P).length > 0, /vents/i], ['colour', 'black', 'in', (P) => on(P, 'color', '#1d1f21'), /black/i], ['material', 'PETG', 'in', (P) => on(P, 'material', 'petg'), /petg/i], ['material', 'ABS', 'in', (P) => on(P, 'material', 'abs'), /abs/i],
  ['walls', '2 mm walls', 'with', (P) => +enc(P).wall === 2, /walls?/i], ['screws', 'M3 screws', 'with', (P) => enc(P).fastener === 'M3' && ['sleeve', 'clamshell'].includes(arch(P)), /screws/i], ['corners', 'rounded corners 4 mm', 'with', (P, r) => did(r, 'set_enclosure_stations') && /corners/.test(r.say), /corner/i],
  ['size', '5 mm wider', '', (P, r) => did(r, 'set_enclosure_stations') && /wide/.test(r.say), /wide|outside/i], ['compact', 'compact', '', () => false, /compact|normal size/i], ['opening', 'make the HDMI opening bigger', '', (P) => Object.entries(((P.pcb || {}).portOverrides) || {}).some(([k, v]) => /HDMI/.test(k) && v.pad > 0), /HDMI|opening/i],
  ['room', 'more room around the SoC', '', (P, r) => did(r, 'set_part_clearance'), /soc/i],
];
const made = (o) => run(starterProject(), [{ op: 'design_enclosure', ...o }]);
const PLACES = { 'a board': () => starterProject(), 'a case without vents': () => made({ vents: false }), 'a case': () => made({}), 'a clamshell': () => made({ architecture: 'clamshell' }), 'a snap fit': () => made({ architecture: 'snap' }), 'a sliding lid': () => made({ architecture: 'slide' }), 'a tapered case': () => made({ style: 'bullet' }) };
const joined = (list, j) => list.reduce((t, p, i) => (!i ? p[1] : t + (j === ' ' ? (p[2] ? ` ${p[2]} ${p[1]}` : `, ${p[1]}`) : j + p[1])), '');
function lost(P, text, list) {
  const r = localPlan(text, P, { bodies: [] }), Q = r.ops.length ? run(P, r.ops) : P, say = r.say.replace(/Try ".*$/, ''), unused = (/Not used: ([^.]*)/.exec(say) || ['', ''])[1].toLowerCase(), out = [];
  for (const p of list) { const there = p[3](Q, r); if (!there && !p[4].test(say)) out.push(`"${p[1]}" is lost`); if (there && p[1].toLowerCase().split(' ').some((w) => unused.includes(`"${w}"`))) out.push(`"${p[1]}" is done and said to be not used`); }
  return out.length ? `${text}: ${out.join(', ')} | ${r.say}` : '';
}
const pairs = PH.flatMap((a) => PH.filter((b) => b[0] !== a[0]).flatMap((b) => [', ', ' and ', ' '].map((j) => [[a, b], j]))), triples = PH.flatMap((a, i) => PH.flatMap((b, k) => PH.map((c, n) => [[a, b, c], [', ', ' and ', ' '][(i + k + n) % 3]]))).filter(([[a, b, c]]) => new Set([a[0], b[0], c[0]]).size === 3);
const share = (list, n, from) => (process.env.ALL_PHRASES ? list : list.filter((_, i) => i % Math.ceil(list.length / n) === from % Math.ceil(list.length / n)));

test('on the box and lid of the wizard: every pair and every triple', () => {
  const P = wizardProject({ name: 'Box' }), bad = []; for (const [list, j] of [...pairs, ...triples]) { const x = lost(P, joined(list, j), list); if (x) bad.push(x); }
  assert.equal(bad.length, 0, `${bad.length} of ${pairs.length + triples.length}:\n${bad.slice(0, 20).join('\n')}`);
});
for (const [k, [name, make]] of Object.entries(PLACES).entries()) test(`on ${name}: pairs and triples`, () => {
  const P = make(), bad = []; for (const [list, j] of [...share(pairs, 14, 7 * k + 3), ...(process.env.ALL_PHRASES ? [] : share(triples, 10, 11 * k + 5))]) { const x = lost(P, joined(list, j), list); if (x) bad.push(x); }
  assert.equal(bad.length, 0, `${bad.length}:\n${bad.slice(0, 20).join('\n')}`);
});
