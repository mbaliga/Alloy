// The benchmark's boards: the synthetic ones in code (tools/synth-boards.mjs, never a real or owner-supplied model) with a one-line brief and
// the checks each must pass, plus a path for private boards that live OUTSIDE the repository.
//
// Private boards: point ALLOY_BENCH_PRIVATE (or --private <dir>) at a folder of *.json files, one board each:
//   { "name": "my board", "brief": "a case for it", "parts": [["BOARD", [x0, x1, y0, y1, z0, z1]], ["USB", [..]]], "expect": { "minWallRows": 1 } }
// Boxes are in the same z-up frame as the synthetic ones. Nothing from that folder is read, copied or printed beyond the board's name and
// the pass/fail numbers; keep client geometry out of the repository (CLAUDE.md).
import { readFileSync, readdirSync, existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { BOARDS, HOLES, projectFromParts } from '../synth-boards.mjs';

/** What every board must show after the rules reader has designed the enclosure and the B-rep kernel has built and checked it. */
export const REQUIRED_CHECKS = ['features', 'bodies', 'solid bodies are valid'];

const BRIEFS = {
  'pi zero like (65 x 30, header to 10 mm)': 'A case for this Pi-Zero-sized board with its header and connectors reachable.',
  'small sensor board (40 x 24, low parts)': 'A small case for this sensor board with its USB-C port open.',
  'large board (100 x 60) with a tall capacitor': 'A case for this large board; the tall capacitor and the Ethernet jack must fit.',
  'connectors hanging over the edges': 'A case for this board whose connectors hang over its edges.',
  'tall header in the middle (50 x 20)': 'A case for this board with a tall header in the middle.',
  'square board, a part in each corner (45 x 45)': 'A case for this square board with a part in each corner.',
  'connectors on the rear edge (60 x 28)': 'A case for this board with two USB connectors on the rear edge.',
  'board with its origin at a corner (off the centre line)': 'A case for this board whose origin is at a corner.',
  'thin board, no tall parts (30 x 18)': 'The smallest case for this thin board.',
};

/** A private file can ask for MORE than the defaults (more required checks, more wall rows), never less. */
const merge = (parts, expect) => {
  const e = expect && typeof expect === 'object' && !Array.isArray(expect) ? expect : {};
  const extra = Array.isArray(e.requiredChecks) ? e.requiredChecks.filter((x) => typeof x === 'string') : [];
  const rows = Number.isFinite(e.minWallRows) ? e.minWallRows : 0;
  return { passed: true, requiredChecks: [...new Set([...REQUIRED_CHECKS, ...extra])], minWallRows: Math.max(1, parts.length - 1, rows) };
};
const norm = (id, name, brief, parts, expect, priv = false, holes = null) => ({ id, name, brief, parts, priv, holes: holes ? holes.length : 0, expect: merge(parts, expect), build: () => projectFromParts(parts, name, 'a1', holes) });
const clean = (v, n) => String(v).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, n).trim();
const MAX_MM = 2000;
const boxOk = (b) => Array.isArray(b) && b.length === 6 && b.every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_MM) && b[0] < b[1] && b[2] < b[3] && b[4] < b[5];

export function syntheticBoards() {
  return Object.entries(BOARDS).map(([name, parts], i) => norm('S' + String(i + 1).padStart(2, '0'), name, BRIEFS[name] || 'A case for this board.', parts, {}, false, HOLES[name] || null));
}

/** Boards from a folder outside the repository. Returns { boards, skipped: [{file, why}] }. A skip reason is a fixed phrase: never a snippet of the file or a path. */
export function privateBoards(dir) {
  const out = { boards: [], skipped: [] };
  if (!dir) return out;
  if (!existsSync(dir)) { out.skipped.push({ file: 'private folder', why: 'folder not found' }); return out; }
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const file = clean(f, 60);
    try {
      if (lstatSync(join(dir, f)).isSymbolicLink()) throw new Error('is a symbolic link (not followed)');
      let j; try { j = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (_) { throw new Error('is not valid JSON'); }
      if (!j || typeof j.name !== 'string' || !clean(j.name, 80) || !Array.isArray(j.parts) || !j.parts.length) throw new Error('needs a name and a parts list');
      for (const p of j.parts) if (!Array.isArray(p) || typeof p[0] !== 'string' || !boxOk(p[1])) throw new Error(`every part is [name, [x0,x1,y0,y1,z0,z1]] with x0<x1, y0<y1, z0<z1 and every value within ${MAX_MM} mm`);
      out.boards.push(norm('P' + String(out.boards.length + 1).padStart(2, '0'), clean(j.name, 80), typeof j.brief === 'string' && clean(j.brief, 200) ? clean(j.brief, 200) : 'A case for this board.', j.parts, j.expect, true));
    } catch (e) { out.skipped.push({ file, why: e.message }); }
  }
  return out;
}
