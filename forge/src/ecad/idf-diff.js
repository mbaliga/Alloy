// Compare saved IDF measurements in Forge coordinates, independent of export record order.
import { buildIdfProject } from './idf.js';
import { clone } from '../../../packages/core/src/model.js';
import { readAgain } from '../../../packages/core/src/assembly-design.js';
import { pcbFromTags } from '../../../packages/core/src/pcb-tags.js';
import { carryAssembly, renumber } from '../../../packages/core/src/yours.js'; // what a person set on the board and its parts goes over

const encode = JSON.stringify;
const same = (a, b) => encode(a) === encode(b);
const ordered = (rows) => rows.map((row) => encode(row)).sort();

function loopKey(points) {
  // A ring can be exported starting at a different corner or in reverse winding.
  const tokens = points.map((point) => encode(point));
  const start = tokens.reduce((first, token, index) => token < tokens[first] ? index : first, 0);
  const forward = [...tokens.slice(start), ...tokens.slice(0, start)];
  const keys = [encode(forward), encode([forward[0], ...forward.slice(1).reverse()])];
  return keys.sort()[0];
}

const position = ({ center, offset, rotation, side }) => {
  const turn = rotation % 360;
  return { center, offset, rotation: turn < 0 ? turn + 360 : turn, side };
};
const properties = (part) => [part.geometry, part.part, part.height, part.status];
const groups = (rows) => {
  const result = new Map();
  for (const row of rows) {
    if (!result.has(row.refdes)) result.set(row.refdes, []);
    result.get(row.refdes).push(row);
  }
  return result;
};

export function diffIdfBoards(previous, next) {
  const diff = { moved: [], modified: [], added: [], removed: [], board: [] };
  const before = groups(previous.placements), after = groups(next.placements);
  for (const refdes of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const from = before.get(refdes), to = after.get(refdes);
    if (!from) diff.added.push(refdes);
    else if (!to) diff.removed.push(refdes);
    else if (from.length === 1 && to.length === 1) {
      if (!same(position(from[0]), position(to[0]))) diff.moved.push({ refdes, from: position(from[0]), to: position(to[0]) });
      if (!same(properties(from[0]), properties(to[0]))
        || (from[0].profile && to[0].profile && !same(ordered(from[0].profile.map(loopKey)), ordered(to[0].profile.map(loopKey))))) diff.modified.push(refdes);
    } else {
      // IDF mechanical items can share a reference designator. Report changes to the group
      // without claiming which physical item moved.
      const withProfile = [...from, ...to].every((part) => part.profile);
      const signature = (part) => [position(part), properties(part), withProfile ? ordered(part.profile.map(loopKey)) : null];
      if (!same(ordered(from.map(signature)), ordered(to.map(signature)))) diff.modified.push(refdes);
    }
  }

  if (!same(loopKey(previous.outline), loopKey(next.outline))
    || !same(ordered(previous.cutouts.map(loopKey)), ordered(next.cutouts.map(loopKey)))) diff.board.push('Board outline');
  if (previous.thickness !== next.thickness) diff.board.push('Board thickness');
  const drill = ({ diameter, center, plated, refdes, type, mounting, panel }) => [diameter, center, plated, refdes, type, mounting, panel];
  if (!same(ordered(previous.holes.map(drill)), ordered(next.holes.map(drill)))) diff.board.push('Drilled holes');
  const keepout = ({ kind, side, height, profile }) => [kind, side, height, ordered(profile.map(loopKey))];
  if (!same(ordered(previous.keepouts.map(keepout)), ordered(next.keepouts.map(keepout)))) diff.board.push('Keep-outs');
  return diff;
}

export const hasIdfChanges = (diff) => Object.values(diff).some((items) => items.length);

export function idfChangeLines(diff) {
  const location = ({ center: [x, z], offset, rotation, side }) => `${side} at (${x}, ${-z}) mm, offset ${offset} mm, rotation ${rotation}°`;
  return [
    ...diff.moved.map(({ refdes, from, to }) => `${refdes} moved from ${location(from)} to ${location(to)}`),
    ...diff.modified.map((refdes) => `${refdes} changed`),
    ...diff.added.map((refdes) => `${refdes} added`),
    ...diff.removed.map((refdes) => `${refdes} removed`),
    ...diff.board.map((label) => `${label} changed`),
  ];
}

export async function reimportIdf(previous, assetId, data, wasm) {
  const oldAsset = previous.assets[assetId];
  if (oldAsset?.kind !== 'assembly' || !previous.pcb?.board?.placements) throw new Error('Re-import needs an existing IDF board.');
  const next = await buildIdfProject(data, wasm, assetId);
  const diff = diffIdfBoards(previous.pcb.board, next.project.pcb.board);
  if (!hasIdfChanges(diff)) return { project: previous, diff };

  const updated = clone(previous);
  const { asset, map } = carryAssembly(oldAsset, next.asset);
  updated.assets[assetId] = asset; renumber(updated.pcb, assetId, map);
  updated.pcb.board = next.project.pcb.board;
  updated.pcb.name = asset.name;
  const { project } = pcbFromTags(updated, assetId, { addFeature: false });
  if (project.features.some(({ type }) => type === 'enclosure')) {
    const stale = project.pcb.stale;
    project.pcb.stale = {
      why: 'the IDF board changed',
      board: !!stale?.board || diff.board.length > 0,
      parts: [...new Set([...(stale?.parts || []), ...diff.moved.map(({ refdes }) => refdes), ...diff.modified, ...diff.added, ...diff.removed, ...diff.board])],
    };
  }
  return { ...next, project, asset: project.assets[assetId], diff };
}

/**
 * An IDF pair in the place of the board `id` of the design, whatever file that board came from: { project, asset, preview, said }. What a person set on the board, its parts,
 * the openings and the case stays; the drill table, the placements and the keep-outs are the new file's. `said`: what changed, in a sentence or two.
 */
export async function replaceWithIdf(previous, id, data, wasm) {
  const cased = previous.features.some(({ type, suppressed }) => type === 'enclosure' && !suppressed), after = cased ? ' Press redesign to fit the case to it.' : '';
  if (previous.pcb?.board?.placements) {
    const r = await reimportIdf(previous, id, data, wasm);
    if (!hasIdfChanges(r.diff)) { // the same board: only the file's own data and its preview are put back
      const next = await buildIdfProject(data, wasm, id), project = clone(previous), { asset } = carryAssembly(previous.assets[id], next.asset); project.assets[id] = asset;
      return { project, asset, preview: next.preview, said: `Read ${asset.name} again. Nothing on the board changed.` };
    }
    const { moved, modified, added, removed, board } = r.diff, some = (l, word) => (l.length ? `${l.slice(0, 5).join(', ')}${l.length > 5 ? ` and ${l.length - 5} more` : ''} ${word}` : '');
    const what = [some(moved.map((m) => m.refdes), 'moved'), some(modified, 'changed'), some(added, 'added'), some(removed, 'removed'), some(board.map((b) => b.toLowerCase()), 'changed')].filter(Boolean).join('; ');
    return { project: r.project, asset: r.asset, preview: r.preview, said: `${r.asset.name} is replaced: ${what}. What you set on its parts, the openings and the case is kept.${after}` };
  }
  const next = await buildIdfProject(data, wasm, id), r = readAgain(previous, id, next.asset), P = clone(r.project), a = P.assets[id];
  const known = new Map(next.asset.parts.map((p) => [p.key ?? p.name, p])); // the file says which solid is the board and which is clear space
  for (const p of a.parts) { const f = known.get(p.key ?? p.name); if (f && !p.roleSet && (f.tag === 'board' || f.tag === 'keepout' || !p.tag)) p.tag = f.tag; }
  P.pcb.board = next.project.pcb.board;
  const { project } = pcbFromTags(P, id, { addFeature: false }); if (cased) project.pcb.stale = { ...(r.project.pcb.stale || { parts: [], why: 'the IDF board changed' }), board: true };
  return { project, asset: project.assets[id], preview: next.preview, said: r.said };
}
