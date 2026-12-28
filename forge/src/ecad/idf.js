// IDF 3 board and library input. IDF XY coordinates are millimetres after parsing,
// with height on Z. Forge uses Y for height, so the solid conversion is (x, z, -y).
import { IDF_AXES } from '../../../packages/core/src/export-frame.js';
import { isGeneric } from '../../../packages/core/src/device.js';
import { assemblyFromMeshes, IDENTITY } from '../../../packages/core/src/assembly.js';
import { toSTEP } from '../../../packages/core/src/io.js';
import { emptyProject } from '../../../packages/core/src/model.js';
import { pcbFromTags } from '../../../packages/core/src/pcb-tags.js';

const owners = ['ECAD', 'MCAD', 'UNOWNED'];
const sides = ['TOP', 'BOTTOM', 'BOTH'];
const layers = [...sides, 'INNER', 'ALL'];
const RAD = Math.PI / 180;

function fail(record, message) {
  throw new Error(`IDF ${record.file}, line ${record.line}: ${message}`);
}

function sections(text, file) {
  const sections = [];
  let section;
  for (const [index, raw] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const record = { file, line: index + 1, fields: [] };
    for (const token of line.matchAll(/"((?:[^"]|"")*)"|[^\s"]+|"/g)) {
      if (token[0] === '"') fail(record, 'unclosed quoted field');
      record.fields.push(token[1] === undefined ? token[0] : token[1].replaceAll('""', '"'));
    }
    const directive = /^\.[A-Z_]+$/i.test(line.split(/\s/, 1)[0]) ? record.fields[0].toUpperCase() : null;
    if (directive?.startsWith('.END_')) {
      if (!section || directive !== `.END_${section.name}`) fail(record, `unexpected ${directive}`);
      section = null;
    } else if (directive) {
      if (section) fail(record, `missing .END_${section.name}`);
      section = { ...record, name: directive.slice(1), rows: [] };
      sections.push(section);
    } else {
      if (!section) fail(record, 'record outside a section');
      section.rows.push(record);
    }
  }
  if (section) fail(section, `missing .END_${section.name}`);
  return sections;
}

function fields(record, length) {
  if (record.fields.length !== length) fail(record, `expected ${length} fields`);
  return record.fields;
}

function number(record, value, label) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value))) {
    fail(record, `invalid number for ${label}`);
  }
  return Number(value);
}

function distance(record, value, scale, label) {
  const mm = number(record, value, label) * scale;
  if (!Number.isFinite(Math.fround(mm))) fail(record, `${label} is outside the geometry range`);
  return mm;
}

function keyword(record, value, allowed, label) {
  const upper = value.toUpperCase();
  if (!allowed.includes(upper)) fail(record, `invalid ${label}: ${value}`);
  return upper;
}

function unit(record, value) {
  return keyword(record, value, ['MM', 'THOU'], 'units') === 'MM' ? 1 : 0.0254;
}

function header(list, file, type) {
  const first = list[0];
  if (first?.name !== 'HEADER' || !first.rows.length) fail({ file, line: 1 }, 'expected .HEADER');
  const duplicate = list.slice(1).find((section) => section.name === 'HEADER');
  if (duplicate) fail(duplicate, 'duplicate .HEADER');
  const [kind, version] = first.rows[0].fields;
  if (kind.toUpperCase() !== type || !/^3(?:\.0+)?$/.test(version)) fail(first, `expected an IDF 3 ${type} header`);
  return first;
}

const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const circlePoint = (center, radius, angle) => [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];

function arcPoints(a, b, degrees) {
  const angle = degrees * RAD, half = 0.5 / Math.tan(angle / 2);
  const center = [(a[0] + b[0]) / 2 - (b[1] - a[1]) * half, (a[1] + b[1]) / 2 + (b[0] - a[0]) * half];
  const radius = Math.hypot(a[0] - center[0], a[1] - center[1]);
  const start = Math.atan2(a[1] - center[1], a[0] - center[0]);
  const steps = Math.ceil(Math.abs(degrees) / 10);
  const samples = Array.from({ length: steps - 1 }, (_, i) => (i + 1) / steps);
  // Include the extrema even when the regular samples miss them.
  for (let quadrant = -6; quadrant <= 6; quadrant++) {
    const fraction = (quadrant * Math.PI / 2 - start) / angle;
    if (fraction > 0 && fraction < 1 && !samples.some((x) => Math.abs(x - fraction) < 1e-12)) samples.push(fraction);
  }
  samples.sort((x, y) => x - y);
  return [...samples.map((t) => circlePoint(center, radius, start + t * angle)), b];
}

function contours(rows, scale, section) {
  const loops = new Map();
  let current = -1;
  for (const row of rows) {
    const [loopId, x, y, sweep] = fields(row, 4);
    const id = number(row, loopId, 'loop index');
    if (!Number.isSafeInteger(id) || id < 0 || id < current) fail(row, 'invalid or out-of-order loop index');
    if (!loops.has(id)) loops.set(id, []);
    current = id;
    const angle = number(row, sweep, 'arc angle');
    if (Math.abs(angle) > 360) fail(row, 'arc angle exceeds 360 degrees');
    loops.get(id).push({ point: [distance(row, x, scale, 'X'), distance(row, y, scale, 'Y')], angle, row });
  }
  if (!loops.has(0)) fail(section, 'outline must start with loop 0');
  return [...loops.values()].map((loop) => {
    const first = loop[0];
    if (first.angle !== 0) fail(first.row, 'first point of an outline must have angle 0');
    const points = [first.point];
    for (let i = 1; i < loop.length; i++) {
      const { point, angle, row } = loop[i];
      const previous = loop[i - 1].point;
      if (samePoint(previous, point)) fail(row, 'outline has a zero-length edge');
      if (Math.abs(angle) === 360) {
        if (i !== 1 || loop.length !== 2) fail(row, 'a full circle must be its own loop');
        const radius = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
        return Array.from({ length: 36 }, (_, n) => circlePoint(previous, radius, n * 10 * RAD));
      }
      if (angle === 0) points.push(point);
      else points.push(...arcPoints(previous, point, angle));
    }
    if (!samePoint(first.point, points.at(-1))) fail(first.row, 'outline is not closed');
    points.pop();
    if (points.length < 3) fail(first.row, 'outline needs at least three vertices');
    return points;
  });
}

const key = (geometry, part) => JSON.stringify([geometry, part]);
function libraryDefinitions(text) {
  const list = sections(text, '.emp');
  const first = header(list, '.emp', 'LIBRARY_FILE');
  const definitions = new Map();
  for (const section of list) {
    if (section === first) continue;
    if (section.name !== 'ELECTRICAL' && section.name !== 'MECHANICAL') fail(section, `unsupported library section .${section.name}`);
    const [identity, ...rows] = section.rows;
    if (!identity) fail(section, 'missing component definition');
    const [geometry, part, units, thickness] = fields(identity, 4);
    if (!geometry && !part) fail(identity, 'component definition needs a geometry or part name');
    const scale = unit(identity, units);
    const height = distance(identity, thickness, scale, 'component height');
    if (height < 0) fail(identity, 'component height cannot be negative');
    const id = key(geometry, part);
    if (definitions.has(id)) fail(identity, `duplicate definition for ${geometry} / ${part}`);
    // Optional library properties follow the outline and are not required for placement.
    const profile = contours(rows.filter((row) => row.fields[0].toUpperCase() !== 'PROP'), scale, section);
    definitions.set(id, { height, profile });
  }
  return definitions;
}

function drilledHoles(section, scale) {
  return section.rows.map((row) => {
    const [dia, x, y, plating, refdes, holeType, owner] = fields(row, 7);
    const diameter = distance(row, dia, scale, 'drill diameter');
    if (diameter <= 0) fail(row, 'drill diameter must be positive');
    const plated = keyword(row, plating, ['PTH', 'NPTH'], 'plating') === 'PTH';
    keyword(row, owner, owners, 'hole owner');
    const type = holeType.toUpperCase();
    return { diameter, center: [distance(row, x, scale, 'X'), distance(row, y, scale, 'Y')], plated, refdes, type, mounting: type === 'MTG', panel: refdes.toUpperCase() === 'PANEL' };
  });
}

function placements(section, scale, definitions) {
  const result = [];
  for (let i = 0; i < section.rows.length; i += 2) {
    const row = section.rows[i], place = section.rows[i + 1];
    const [geometry, part, refdes] = fields(row, 3);
    if (!place) fail(row, 'missing placement coordinates');
    const [x, y, z, rotation, side, state] = fields(place, 6);
    const status = keyword(place, state, ['PLACED', 'UNPLACED', 'MCAD', 'ECAD'], 'placement status');
    const definition = definitions.get(key(geometry, part));
    if (!definition) fail(row, `${refdes}: missing .emp definition for ${geometry} / ${part}`);
    result.push({
      refdes, geometry, part, status,
      center: [distance(place, x, scale, 'X'), distance(place, y, scale, 'Y')],
      offset: distance(place, z, scale, 'placement offset'),
      rotation: number(place, rotation, 'rotation'),
      side: keyword(place, side, ['TOP', 'BOTTOM'], 'board side'),
      ...definition,
    });
  }
  return result;
}

function keepout(section, scale) {
  const heightBased = section.name === 'PLACE_KEEPOUT';
  const layerBased = section.name === 'ROUTE_KEEPOUT';
  const [property, ...others] = section.rows;
  let side = 'ALL', height = null;
  if (heightBased || layerBased) {
    if (!property) fail(section, 'missing keep-out properties');
    const [scope, value] = fields(property, heightBased ? 2 : 1);
    side = keyword(property, scope, heightBased ? sides : layers, 'keep-out side or layer');
    if (heightBased) {
      height = distance(property, value, scale, 'keep-out height');
      if (height < 0) fail(property, 'the placement keep-out height is negative');
    }
  }
  return { kind: section.name, side, height, profile: contours(heightBased || layerBased ? others : section.rows, scale, section) };
}

export function readIdf(emn, emp) {
  const definitions = libraryDefinitions(emp);
  const list = sections(emn, '.emn');
  const first = header(list, '.emn', 'BOARD_FILE');
  if (!first.rows[1]) fail(first, 'missing board name and units');
  const [name, units] = fields(first.rows[1], 2), scale = unit(first.rows[1], units);
  const board = list.filter(({ name }) => name === 'BOARD_OUTLINE');
  if (board.length !== 1) fail(first, 'expected exactly one .BOARD_OUTLINE');
  const [size, ...rows] = board[0].rows;
  if (!size) fail(board[0], 'missing board thickness');
  const [value] = fields(size, 1), thickness = distance(size, value, scale, 'board thickness');
  if (thickness <= 0) fail(size, 'board thickness must be positive');
  const [outline, ...cutouts] = contours(rows, scale, board[0]);
  const holes = [], regions = [], parts = [], omitted = new Set(), singletons = new Set(); let flat = 0;
  for (const section of list) {
    if (section.name === 'DRILLED_HOLES' || section.name === 'PLACEMENT') {
      if (singletons.has(section.name)) fail(section, `duplicate .${section.name}`);
      singletons.add(section.name);
    }
    switch (section.name) {
      case 'HEADER': case 'BOARD_OUTLINE': break;
      case 'DRILLED_HOLES': holes.push(...drilledHoles(section, scale)); break;
      case 'PLACEMENT': parts.push(...placements(section, scale, definitions)); break;
      case 'PLACE_KEEPOUT': case 'ROUTE_KEEPOUT': case 'VIA_KEEPOUT': {
        const region = keepout(section, scale);
        if (region.height === 0) flat++; else regions.push(region); // height 0 means no part at any height: a rule for the board layout, with no volume a case could keep free
        break;
      }
      case 'NOTES': case 'ROUTE_OUTLINE': case 'PLACE_OUTLINE': case 'PLACE_REGION': case 'OTHER_OUTLINE': omitted.add(section.name); break;
      default: fail(section, `unsupported board section .${section.name}`);
    }
  }
  if (flat) omitted.add(`PLACE_KEEPOUT with no height (${flat}, no volume to keep free)`);
  return { name, thickness, outline, cutouts, holes, keepouts: regions, placements: parts, omitted: [...omitted] };
}

export const isIdfFile = (file) => /\.(emn|emp)$/i.test(file.name);
export async function readIdfFiles(files) {
  const find = (ext) => files.find((file) => file.name.toLowerCase().endsWith(ext));
  const board = find('.emn'), library = find('.emp');
  if (files.length !== 2 || !board || !library) throw new Error('Select one IDF .emn and its .emp companion together.');
  if (board.name.slice(0, -4).toLowerCase() !== library.name.slice(0, -4).toLowerCase()) {
    throw new Error('The IDF .emn and .emp files must have the same base name.');
  }
  const [emn, emp] = await Promise.all([board.text(), library.text()]);
  return readIdf(emn, emp);
}

function area(loop) {
  const [ox, oy] = loop[0];
  return Math.abs(loop.reduce((sum, [x, y], i) => {
    const [u, v] = loop[(i + 1) % loop.length];
    return sum + (x - ox) * (v - oy) - (y - oy) * (u - ox);
  }, 0)) / 2;
}

function boardPlane([x, y]) { return [x, -y]; }

export async function buildIdfProject(data, { CrossSection }, id) {
  const allocations = [];
  const own = (value) => { allocations.push(value); return value; };
  const parts = [];
  const region = (loops, label) => {
    const shape = own(CrossSection.ofPolygons(loops, 'EvenOdd'));
    const expected = area(loops[0]) - loops.slice(1).reduce((sum, loop) => sum + area(loop), 0);
    const actual = shape.area();
    if (!(expected > 0) || !Number.isFinite(actual) || shape.numContour() !== loops.length
      || Math.abs(actual - expected) > Math.max(1e-7, expected * 1e-7)) {
      throw new Error(`IDF ${label} has an invalid outline or overlapping cutouts.`);
    }
    return shape;
  };
  const add = (name, tag, shape, base, height, what) => {
    const body = own(shape.extrude(height));
    if (body.isEmpty() || body.status() !== 'NoError') throw new Error(`IDF could not build a valid solid for ${name}.`);
    const raw = body.getMesh(), position = raw.vertProperties, stride = raw.numProp;
    const pos = new Float32Array(position.length / stride * 3);
    for (let i = 0, j = 0; i < position.length; i += stride, j += 3) {
      pos[j] = position[i];
      pos[j + 1] = position[i + 2] + base;
      pos[j + 2] = -position[i + 1];
    }
    if (!pos.every(Number.isFinite)) throw new Error(`IDF coordinates are outside the geometry range for ${name}.`);
    parts.push({ name, tag, what, mesh: { pos, idx: new Uint32Array(raw.triVerts) } });
  };
  try {
    let board = region([data.outline, ...data.cutouts], 'board');
    const drills = data.holes.filter((hole) => !hole.panel).map((hole) => {
      const disc = own(CrossSection.circle(hole.diameter / 2, 36));
      return own(disc.translate(hole.center));
    });
    if (drills.length) {
      board = own(board.subtract(own(CrossSection.union(drills))));
      if (board.decompose().map(own).length > 1) throw new Error('IDF drills split the board into separate pieces.');
    }
    add('BOARD', 'board', board, 0, data.thickness);
    for (const part of data.placements) {
      if (part.status === 'UNPLACED' || part.height === 0) continue;
      const bottom = part.side === 'BOTTOM';
      const angle = (bottom ? -part.rotation : part.rotation) * RAD;
      const cos = Math.cos(angle), sin = Math.sin(angle), [x0, y0] = part.center;
      const profile = part.profile.map((loop) => loop.map(([x, y]) => {
        const u = bottom ? -x : x;
        return [x0 + u * cos - y * sin, y0 + u * sin + y * cos];
      }));
      const base = bottom ? -part.offset - part.height : data.thickness + part.offset;
      add(part.refdes, 'component', region(profile, part.refdes), base, part.height, isGeneric(part.geometry) && !isGeneric(part.part) ? part.part : part.geometry || part.part);
    }
    for (const [index, item] of data.keepouts.entries()) {
      const shape = region(item.profile, `keep-out ${index + 1}`);
      if (item.kind !== 'PLACE_KEEPOUT') continue;
      const placements = item.side === 'BOTH' ? sides.slice(0, 2) : [item.side];
      for (const side of placements) {
        add(`Placement keep-out ${index + 1} (${side})`, 'keepout', shape, side === 'TOP' ? data.thickness : -item.height, item.height);
      }
    }
  } finally {
    for (const value of allocations.reverse()) value.delete();
  }

  const bytes = new Uint8Array(await toSTEP(parts, 'IDF board').arrayBuffer());
  const meshes = parts.map(({ name, mesh: { pos, idx } }) => ({ name, attributes: { position: { array: pos } }, index: { array: idx } }));
  const { asset, preview } = assemblyFromMeshes(meshes, bytes, data.name || 'IDF board');
  asset.orient = [...IDENTITY]; asset.axes = [...IDF_AXES];
  asset.parts.forEach((part, index) => { part.tag = parts[index].tag; if (parts[index].what) part.what = String(parts[index].what).slice(0, 64); delete part.holes; }); // what: the library name, which says what J1 is; the drill table says which holes are for screws

  const project = emptyProject();
  project.name = asset.name;
  project.assets[id] = asset;
  project.pcb.name = asset.name;
  project.pcb.board = {
    outline: data.outline.map(boardPlane),
    cutouts: data.cutouts.map((loop) => loop.map(boardPlane)),
    thickness: data.thickness,
    holes: data.holes.map((hole) => ({ ...hole, center: boardPlane(hole.center) })),
    keepouts: data.keepouts.map((item) => ({ ...item, profile: item.profile.map((loop) => loop.map(boardPlane)) })),
    placements: data.placements.map((part) => ({ ...part, center: boardPlane(part.center) })),
    omitted: data.omitted,
  };
  const tagged = pcbFromTags(project, id, { addFeature: false }).project;
  return { project: tagged, asset: tagged.assets[id], preview };
}

export function mountBoardImport(input, { onFile, onIdf, onError, hint, accepts = {} }) {
  let kind;
  if (hint) hint.textContent = 'STEP assembly or an IDF .emn and .emp pair';
  input.addEventListener('change', async () => {
    const files = Array.from(input.files || []);
    const selectedKind = kind;
    kind = undefined;
    input.value = '';
    if (!files.length) return;
    try {
      if ((selectedKind === 'assembly' || selectedKind === 'start') && files.some(isIdfFile)) {
        await onIdf(await readIdfFiles(files));
      } else {
        if (files.length !== 1) throw new Error('Select one file, or select the matching IDF .emn and .emp pair.');
        await onFile(files[0], selectedKind);
      }
    } catch (error) { onError(error); }
  });
  return (selection) => {
    kind = selection;
    input.multiple = kind === 'assembly' || kind === 'start'; // an IDF board is a pair of files
    input.accept = accepts[kind] || (kind === 'assembly' ? '.stp,.step,.emn,.emp' : kind === 'model' ? '.stp,.step,.stl,.obj' : '.json,.alloy-sketch');
    input.click();
  };
}
