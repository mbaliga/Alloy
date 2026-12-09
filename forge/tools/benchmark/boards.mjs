// The benchmark's boards: the synthetic ones in code (tools/synth-boards.mjs, never a real or owner-supplied model) with a one-line brief and
// the checks each must pass, plus a path for private boards that live OUTSIDE the repository.
//
// Private boards: point ALLOY_BENCH_PRIVATE (or --private <dir>) at a folder of *.json files, one board each:
//   { "name": "my board", "brief": "a case for it", "parts": [["BOARD", [x0, x1, y0, y1, z0, z1]], ["USB", [..]]], "expect": { "minWallRows": 1 } }
// Boxes are in the same z-up frame as the synthetic ones. Nothing from that folder is read, copied or printed beyond the board's name and
// the pass/fail numbers; keep client geometry out of the repository (CLAUDE.md).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOARDS, projectFromParts } from '../synth-boards.mjs';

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

const norm = (id, name, brief, parts, expect = {}) => ({ id, name, brief, parts, expect: { passed: true, requiredChecks: REQUIRED_CHECKS, minWallRows: Math.max(1, parts.length - 1), ...expect }, build: () => projectFromParts(parts, name) });

export function syntheticBoards() {
  return Object.entries(BOARDS).map(([name, parts], i) => norm('S' + String(i + 1).padStart(2, '0'), name, BRIEFS[name] || 'A case for this board.', parts));
}

/** Boards from a folder outside the repository. Returns { boards, skipped: [{file, why}] }. */
export function privateBoards(dir) {
  const out = { boards: [], skipped: [] };
  if (!dir) return out;
  if (!existsSync(dir)) { out.skipped.push({ file: dir, why: 'folder not found' }); return out; }
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const j = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      if (!j.name || !Array.isArray(j.parts) || !j.parts.length) throw new Error('needs a name and a parts list');
      for (const p of j.parts) if (!Array.isArray(p) || typeof p[0] !== 'string' || !Array.isArray(p[1]) || p[1].length !== 6 || p[1].some((v) => !Number.isFinite(v))) throw new Error('every part is [name, [x0,x1,y0,y1,z0,z1]]');
      out.boards.push(norm('P' + String(out.boards.length + 1).padStart(2, '0'), j.name, j.brief || 'A case for this board.', j.parts, j.expect || {}));
    } catch (e) { out.skipped.push({ file: f, why: e.message }); }
  }
  return out;
}
