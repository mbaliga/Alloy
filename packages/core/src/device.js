// A device, not just a board: an imported assembly can hold a flex or PCB plate, a battery, a switch, pogo pins, magnets, hardware, hundreds of
// small parts and the old case. This module is the pure part of "wrap everything" (Node-testable, no DOM, no kernel):
//
//   families   solids grouped by name stem or by identical geometry, with ONE role per family (Inside, Sticks out, Old case, Leave out)
//   roles      stored on the part (p.role, p.roleSet when a person or the assistant chose it), mapped onto the tags the keep-outs are made from
//   clusters   small neighbouring parts merged into cluster boxes when there are more parts than the enclosure keeps one by one
//   openings   any kept part at or beyond the envelope face gets an opening through the wall (generalises the board-edge connector cut-outs)
//   organic    a smooth station table that follows the kept parts' sections (outer = parts + clearance + wall, smoothed, large corner radii)
//
// Everything is derived from names and boxes; nothing is hidden state. Every decision is a normal edit of the document (a role on a part).
import { baseName, orientBox, orientOf } from './assembly.js';
import { effAsset, live } from './part-ops.js';
import { portPads, portWide } from './part-overrides.js';
import { inCapitals, plainPartName } from './labels.js';
import { lengthWidthHeight as lwh } from './sides.js';

export const ROLES = ['inside', 'sticks', 'case', 'out'];
export const ROLE_LABEL = { inside: 'Inside', sticks: 'Sticks out', case: 'Old case', out: 'Leave out', board: 'Board' };
export const ROLE_TIP = {
  inside: 'Kept inside the new body. The body wraps it.',
  sticks: 'Kept inside, with an opening in the wall so you can reach it.',
  case: 'Part of the old case: not wrapped, drawn as a ghost, compared against.',
  out: 'Ignored: not wrapped and not drawn into the design.',
};
export const MAX_COMPONENTS = 40;      // keep-outs the enclosure builds one by one (the board included); the rest are merged into clusters
const CLUSTER_RESERVE = 8;
export const SMALL_MM = 8;
export const NO_AUTO_OPENING = new Set(['hardware', 'magnet', 'battery', 'small']); // kinds that never get an opening unless someone says they stick out             // a part whose longest side is at most this is a small part
const near = (v) => Math.round(v * 100) / 100;

const dimsOf = (b) => [0, 1, 2].map((k) => b.max[k] - b.min[k]);
const sorted = (b) => dimsOf(b).sort((x, y) => x - y);
const volOf = (b) => dimsOf(b).reduce((a, v) => a * Math.max(v, 0.01), 1);

// ── names
/** Words of a name for matching: lower case, separators as spaces, digits split off ("PIN1" -> "pin 1", "M3_NUT" -> "m 3 nut", "BarrelJack" -> "barrel jack"). */
export const words = (n) => ' ' + String(n || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z]{2,})/g, '$1 $2').toLowerCase().replace(/[_\-.:()]+/g, ' ').replace(/(\d+)/g, ' $1 ').replace(/\s+/g, ' ').trim() + ' ';
const stemOf = (n) => baseName(n).toLowerCase().replace(/[_\-.:]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(?<=[a-z]{2})\d+$/, ''); // "PIN1" and "PIN" are one family
const GENERIC = /^(open cascade\b.*|body|part|solid|shape|product|unnamed|noname|extruded|object|prt\d*|component|item|\d[\d ]*)$/;
/** A name that says nothing ("BODY-12", "part 3", a translator's name, a bare part number). */
export const isGeneric = (n) => { const s = stemOf(n); return !s || GENERIC.test(s) || !/[a-z]{3}/.test(s); };

// a board file often names a solid by its place on the board alone (J1, U3) and says elsewhere what it is: p.what (idf.js)
const saysOf = (p) => (p.what && isGeneric(p.name) ? p.what : p.name);
const CONTACT = /\bpogos?\b|\bspring (?:loaded )?(?:pin|contact|probe)s?\b|\bcontact pins?\b|^ pins? (?:\d+ )?$/; // a contact that touches something outside. "10 pin" and "pin header" are words for other things
/** What joins boards, chips and wires inside a case: pin headers, socket strips, sockets for chips. Nothing outside reaches them. "Header, 10-pin", "PinSocket_1x10_P2.54mm", "DIP-8_W7.62mm_Socket". */
const HEADER = /\b(?:headers?|hdr|pinhdr?|bergs?(?: ?sti[ck]k?s?)?|goldpins?)\b|\bpin (?:strips?|rows?|sockets?|arrays?|bars?|hd|d(?= \d)|male|female|straight|\d+ x \d+)\b|\b(?:socket|female|male) (?:strips?|rows?|bars?)\b|\b(?:strips?|rows?) sockets?\b|^ \d+ (?:x \d+|pins?) $/;
const SEATED = /\b(?:s?dip|sip|zif|plcc|soic|sop|dil|sil|ic|chip|cpu|mcu|esp|wroom|relay|crystal|module|transistor|valve|tube)\b/; // "socket" beside one of these holds a part
const PLUGGED = /\b(?:usb|hdmi|rj|ethernet|eth|jst|molex|phoenix|barrel|jack|sma|bnc|terminal|sd|sim|power|audio|dc|vga|dvi|xt|display ?port)\b/; // named for what plugs into it from outside, so "header" says only how it is mounted
const isHeader = (w) => (HEADER.test(w) || /\bsockets?\b/.test(w) && SEATED.test(w)) && !PLUGGED.test(w) && !CONTACT.test(w);
const KINDS = [
  ['connector', /\b(screw terminals?|terminal blocks?|barrel|(?:micro|mini) sd|jst|molex|phoenix)\b/],
  ['battery', /\b(batter\w*|lipo|li ion|cell|accu\w*)\b/], ['magnet', /\bmagnets?\b/],
  ['hardware', /\b(bolt|nut|screw|washer|standoff|spacer|rivet|allen|thread\w*|insert)\b|\bm\s?\d\b/],
  ['switch', /\b(switch|button|lever|sw|tact|tactile|push ?button)\b/], ['pin', CONTACT], ['usb', /\b(usb|jack|socket|receptacle|plug)\b/],
  ['led', /\bled\b/], ['connector', /\b(connector|conn|hdmi|display ?port|dvi|vga|rj ?\d+|ethernet|eth|sma|bnc|trr?s|d ?sub|db ?(?:9|15|25)|xt ?(?:30|60|90)|sd|(?:card|sim|sd) ?(?:slot|holder|reader|socket)|headphones?|coax\w*)\b/],
];
const REFDES = /^(?:j|cn|con)\s?\d+$/; // J1, CN2: a connector by the letter it carries, and nothing more is said
const SILICON = /\b(ic|phy|esd|tvs|hub|controller|transceiver|choke|filter|mux|driver|fuse)\b/; // the chip behind a plug is not the plug
const BURIED = /\b(ic|esp|soc|cpu|gpu|mcu|fpga|phy|ram|flash|emmc|wroom|wrover|module|antenna|chip|regulator|crystal|osc\w*|inductor|transformer|relay|resistor|heat ?sinks?|cap(?:acitor)?s?|electrolytic)\b/;
const CASEWORD = /\b(case|casing|housing|enclosure|shell|cover|lid)\b/;
const BOARDWORD = /\b(pcb|board|flex|fpc|pwb|pcba)\b/;
export const looksLikeCase = (name) => CASEWORD.test(words(name));
export const looksLikeBoard = (name) => BOARDWORD.test(words(name)) && !LAYERWORD.test(words(name));

const LAYERWORD = /\b(?:copper|cu|solder ?(?:mask|resist|paste)|mask|silk(?: ?screen)?|paste ?mask|stencil|court ?yard|overlay|legend|tracks?|traces?|vias?|zones?|fills?|(?:top|bottom|inner|mid|signal|power|ground|gnd)(?: \d+)? (?:layer|plane)|(?:f|b|in \d) (?:cu|mask|silks?|paste|fab|crtyd|courtyard|adhes?))\b/;
/** A name a board file gives to a layer of the board ("proj_copper", "F.Mask", "Top Layer"). */
export const looksLikeLayer = (name) => LAYERWORD.test(words(name));
const LAYER_NAMED = 0.3, LAYER_MUTE = 0.12, LAYER_SHARE = 0.25; // mm over a face of the board: a sheet called copper or mask, and any other, which is no thicker than that either; the share of the board that other one covers
/**
 * Copper, solder mask, silkscreen and paste come out of a board file as solids of their own: sheets on the faces of the board, or tracks and barrels in its thickness. They are the board,
 * not parts on it: nothing is wrapped, kept clear or heated for them. True when `p` is one: its name says so, or it is a thin sheet over a good share of the board, or as much of it and through the whole of its thickness (the copper of both faces with the plated holes between them). A small part is never
 * one for being small, thin or without a name. Both boxes stand as the case does (y up).
 */
export function isBoardLayer(p, board) {
  if (!board || !p || !p.bbox) return false; const b = arr(p.bbox), e = arr(board), named = looksLikeLayer(p.name) || looksLikeLayer(p.what || ''), over = Math.max(b[3] - e[3], e[2] - b[2]);
  if (over > (named ? LAYER_NAMED : LAYER_MUTE) + 1e-6 || b[0] < e[0] - 0.5 || b[1] > e[1] + 0.5 || b[4] < e[4] - 0.5 || b[5] > e[5] + 0.5) return false;
  if (named) return true; const kind = kindOfPart(p); if (kind !== 'part' && kind !== 'small' || /\b(?:pads?|contacts?|test ?points?|antenna|keys?|sensor|fingers?)\b/.test(words(p.name))) return false; // pads and contacts are reached by a finger or a pin
  return (b[3] - b[2] <= LAYER_MUTE + 1e-3 || b[2] <= e[2] + 1e-3 && b[3] >= e[3] - 1e-3) && (b[1] - b[0]) * (b[5] - b[4]) >= LAYER_SHARE * (e[1] - e[0]) * (e[5] - e[4]);
}

/** What a solid is, from its name and size: 'battery' | 'magnet' | 'hardware' | 'switch' | 'pin' | 'usb' | 'led' | 'connector' | 'small' | 'part'. */
export function kindOfPart(p) {
  const s = sorted(p.bbox);
  for (const n of [p.name, p.what]) { if (!n || (isGeneric(n) && !/\b(?:sw|sd|rj|led|usb|jst|sma|bnc|dvi|vga|eth)\b/.test(words(n)))) continue; const w = words(n); if (isHeader(w)) break; for (const [k, re] of KINDS) if (re.test(w) && !(SILICON.test(w) && /^(?:usb|connector|switch)$/.test(k))) return k; }
  return s[2] <= SMALL_MM ? 'small' : 'part';
}
const STICK_KINDS = new Set(['switch', 'pin', 'usb', 'led', 'connector']);
export const EDGE_NEAR = 6; // mm: a named connector set back this far from the board's edge is still reached from that side
const EDGE_FLUSH = 1, OVERHANG = 0.5;
const SIDES = ['-x', '+x', '-z', '+z'];
const arr = (b) => (Array.isArray(b) ? b : [b.min[0], b.max[0], b.min[1], b.max[1], b.min[2], b.max[2]]);
const across = (b, d) => { const o = d[1] === 'x' ? 2 : 0; return b[2 * o + 1] - b[2 * o]; };
/**
 * The side of the board a part is nearest to, and how far its end is from that edge (negative = it hangs over): { d, g }. Both boxes stand as the case does (y up).
 * A connector in a corner is at two edges: it faces the one it hangs over more, else the one its mouth is on: the narrow end of a jack, the wide side of anything else.
 */
export function boardSide(box, board, narrow = false) {
  const b = arr(box), e = arr(board), all = SIDES.map((d) => ({ d, g: gapTo(b, e, d) })).sort((x, y) => x.g - y.g);
  const near = all.filter((x) => x.g - all[0].g < 0.3); if (near.length > 1) near.sort((x, y) => (narrow ? 1 : -1) * (across(b, x.d) - across(b, y.d)));
  return near[0];
}
const NARROW = /\b(barrel|jack|rj|eth|ethernet|sma|bnc|usb a)\b/;
/**
 * What the place and the name say about a solid with no role of its own: { sticks, mouth }. mouth ('wide' | 'narrow') marks a connector at the board's edge: it is reached
 * from that side, never through the lid. Pins, switches, LEDs and named plugs stick out; so does a part without a telling name that hangs over the edge, or ends at it.
 */
export function reachOf(p, board) {
  const kind = kindOfPart(p), said = words(`${p.name} ${p.what || ''}`), named = kind === 'usb' || kind === 'connector', mouth = NARROW.test(said) ? 'narrow' : 'wide';
  if (kind === 'switch' || kind === 'pin' || kind === 'led') return { sticks: true };
  if (!board) return { sticks: STICK_KINDS.has(kind) };
  const { d, g } = boardSide(p.bbox, board, mouth === 'narrow'), slim = across(arr(p.bbox), d) < 0.75 * across(arr(board), d);
  if (named) return g <= EDGE_NEAR ? { sticks: true, mouth } : { sticks: kind === 'usb' };
  const id = String(p.name || '').toLowerCase().trim(), port = REFDES.test(id), mute = isGeneric(p.name) && !p.what && !/^[a-z]{1,2} ?\d+$/.test(id);
  if ((NO_AUTO_OPENING.has(kind) && !port) || !slim || BURIED.test(said) || SILICON.test(said) || /^u ?\d+$/.test(id)) return { sticks: false };
  const tall = dimsOf(p.bbox)[1]; return (g <= -OVERHANG && tall >= 0.5) || ![p.name, p.what || ''].some((n) => isHeader(words(n))) && (g <= EDGE_FLUSH && tall >= 1 && (port || mute)) ? { sticks: true, mouth } : { sticks: false };
}
/** The role a solid gets when nobody has said otherwise. */
export const autoRoleOf = (p, board = null) => (reachOf(p, board).sticks ? 'sticks' : 'inside');

// ── families
const sig = (p) => { const s = sorted(p.bbox).map((v) => Math.round(v * 10)); return s.join('x') + ':' + Math.round(Math.log2(Math.max(p.vol || 1, 1)) * 3); };
/** The family key of a solid: its name stem when the name says something, else its size class ("small parts") or its exact geometry. Independent of tags and roles. */
export function familyKey(p) {
  const n = saysOf(p); if (!isGeneric(n)) return 'n:' + stemOf(n);
  return kindOfPart(p) === 'small' ? 'g:small' : 'g:' + sig(p);
}
/** True for a solid that is a layer of the board (isBoardLayer), unless someone gave it a tag of its own. */
export const isLayer = (p) => !!p && !p.tag && p.role === 'layer';
/** The role a solid has now: 'board' | 'case' | 'sticks' | 'inside' | 'out' | '' (not kept, not said). A layer of the board is the board. */
export function roleOf(p) {
  if (!p || p.deleted) return '';
  if (p.tag === 'board' || isLayer(p)) return 'board';
  if (p.tag === 'case') return 'case';
  if (p.role === 'out') return 'out';
  if (p.tag === 'component' || p.tag === 'keepout' || p.tag === 'keep') return p.role === 'sticks' ? 'sticks' : 'inside';
  return '';
}
const PRIORITY = { board: 0, battery: 1, switch: 2, usb: 3, connector: 3, led: 3, pin: 4, magnet: 5, hardware: 6, part: 7, small: 9 };

/**
 * The families of an assembly (deleted solids left out): [{ key, label, kind, count, idx, role, roles, size_mm, auto }].
 * `role` is the one role every member has, or 'mixed'. The board is a member of its family with role 'board'.
 */
export function familiesOf(asset) {
  const a = effAsset(asset), by = new Map();
  a.parts.forEach((p, i) => {
    if (!live(p)) return;
    const k = familyKey(p); let f = by.get(k);
    if (!f) { f = { key: k, idx: [], kinds: new Map() }; by.set(k, f); }
    f.idx.push(i); const kd = kindOfPart(p); f.kinds.set(kd, (f.kinds.get(kd) || 0) + 1);
  });
  const out = [];
  for (const f of by.values()) {
    const ps = f.idx.map((i) => a.parts[i]), kind = [...f.kinds.entries()].sort((x, y) => y[1] - x[1])[0][0];
    const roles = {}; for (const p of ps) { const r = roleOf(p) || 'inside'; roles[r] = (roles[r] || 0) + 1; }
    const rk = Object.keys(roles), hasBoard = !!roles.board;
    const nonBoard = rk.filter((r) => r !== 'board');
    const role = hasBoard && !nonBoard.length ? 'board' : nonBoard.length === 1 ? nonBoard[0] : nonBoard.length ? 'mixed' : 'inside';
    const big = ps.reduce((m, p) => (volOf(p.bbox) > volOf(m.bbox) ? p : m), ps[0]);
    let label;
    if (f.key === 'g:small') label = 'small part';
    else if (hasBoard && f.idx.length === 1 && !isLayer(big)) label = /\b(flex|fpc)\b/.test(words(big.name)) ? 'flex board' : 'board';
    else if (f.key.startsWith('n:')) label = f.key.slice(2).replace(/\s+\d+$/, '').trim() || 'part';
    else label = kind === 'part' ? 'part' : kind;
    if (!hasBoard && /^g:[^s]/.test(f.key)) label = f.idx.length === 1 && String(big.name).length <= 18 && !/^open cascade/i.test(big.name) ? String(big.name).toLowerCase() : `part ${near(sorted(big.bbox)[2])} mm`;
    const caseish = ps.every((p) => p.tag === 'case');
    out.push({ key: f.key, label, kind: hasBoard && f.idx.length === 1 && !isLayer(big) ? 'board' : kind, count: f.idx.length, idx: f.idx, role, roles, size_mm: sorted(big.bbox).reverse().map((v) => Math.round(v * 10) / 10), auto: !ps.some((p) => p.roleSet), caseish });
  }
  out.sort((x, y) => (PRIORITY[x.kind] ?? 8) - (PRIORITY[y.kind] ?? 8) || y.count - x.count || (x.key < y.key ? -1 : 1));
  return out;
}
/** Find a family by key, by its label ("pins", "small parts") or by a part's index. Throws the plain reason. */
export function findFamily(asset, q) {
  const fams = familiesOf(asset);
  if (typeof q === 'number') { const f = fams.find((x) => x.idx.includes(q)); if (f) return f; }
  const s = String(q == null ? '' : q).toLowerCase().trim();
  let f = fams.find((x) => x.key.toLowerCase() === s);
  if (!f) { const t = s.replace(/s$/, ''); const m = fams.filter((x) => x.label.toLowerCase() === s || x.label.toLowerCase() === t || x.label.toLowerCase().includes(t)); if (m.length === 1) f = m[0]; else if (m.length > 1) throw new Error(`"${q}" fits ${m.length} families (${m.slice(0, 5).map((x) => x.key).join(', ')}); use a key`); }
  if (!f) throw new Error(`no family "${q}"; families: ${fams.slice(0, 12).map((x) => x.key).join(', ')}${fams.length > 12 ? ', ...' : ''}`);
  return f;
}
/** The plural of a label: "pin" -> "pins", "small part" -> "small parts". */
const plural = (l, n) => (n === 1 ? l : /s$/.test(l) ? l : l + 's');
/** One line for the top of the assembly: "226 solids: board, battery, switch, 4 pins, 2 magnets, 190 small parts, old case 5". */
export function summaryOf(asset) {
  const a = effAsset(asset), lv = a.parts.filter(live), fams = familiesOf(asset);
  const items = [];
  let cases = 0, out = 0;
  for (const f of fams) {
    const ps = f.idx.map((i) => a.parts[i]), c = ps.filter((p) => p.tag === 'case').length, o = ps.filter((p) => roleOf(p) === 'out').length;
    cases += c; out += o;
    const rest = f.count - c - o; if (rest <= 0) continue;
    items.push({ t: rest === 1 ? f.label : `${rest} ${plural(f.label, rest)}`, n: rest });
  }
  // the first seven in family order, and always the biggest family by count (178 small parts is never hidden inside "N more")
  let big = 0; items.forEach((x, k) => { if (x.n > items[big].n) big = k; });
  const shown = (big < 7 ? items.slice(0, 7) : [...items.slice(0, 6), items[big]]).map((x) => x.t), more = items.length - shown.length;
  return `${lv.length} solids: ${shown.join(', ')}${more > 0 ? `, ${more} more` : ''}${cases ? `, old case ${cases}` : ''}${out ? `, ${out} left out` : ''}`;
}

/** Set a role on a part (mutates). `by` marks it as chosen by a person or the assistant (not guessed). */
export function applyRole(p, role, by = true) {
  if (role === 'inside' || role === 'sticks') { p.tag = 'component'; p.role = role; }
  else if (role === 'case') { p.tag = 'case'; delete p.role; }
  else if (role === 'out') { p.tag = ''; p.role = 'out'; }
  else throw new Error(`role must be one of ${ROLES.join(', ')}`);
  if (by) p.roleSet = true; else delete p.roleSet;
  if (role !== 'sticks') delete p.face; // the side a Sticks-out part opens on (set_part_role face) goes with the role
}

// ── clusters
const unionBox = (bs) => [0, 1, 2].flatMap((k) => [Math.min(...bs.map((b) => b[2 * k])), Math.max(...bs.map((b) => b[2 * k + 1]))]);
/**
 * Merge small parts into at most `slots` cluster boxes: a grid over their centres, the cell size grown until few enough cells are occupied.
 * items: [{ i, box: [x0,x1,y0,y1,z0,z1] }]. Returns [{ members: [i], box }].
 */
export function clusterBoxes(items, slots) {
  if (!items.length || slots < 1) return [];
  const all = unionBox(items.map((q) => q.box)), ext = [all[1] - all[0], all[3] - all[2], all[5] - all[4]];
  let g = Math.max(2, Math.max(...ext) / 4);
  for (let it = 0; it < 12; it++, g *= 1.5) {
    const cells = new Map();
    for (const q of items) {
      const c = [(q.box[0] + q.box[1]) / 2 - all[0], (q.box[2] + q.box[3]) / 2 - all[2], (q.box[4] + q.box[5]) / 2 - all[4]].map((v) => Math.floor(v / g)).join(',');
      if (!cells.has(c)) cells.set(c, []); cells.get(c).push(q);
    }
    if (cells.size <= slots) return [...cells.values()].map((l) => ({ members: l.map((q) => q.i), box: unionBox(l.map((q) => q.box)).map(near) }));
  }
  return [{ members: items.map((q) => q.i), box: unionBox(items.map((q) => q.box)).map(near) }];
}

// ── openings: parts that reach the envelope
const FACES = ['-x', '+x', '-y', '+y', '-z', '+z'];
const AXIS = { x: 0, y: 1, z: 2 };
/** The box of everything the shell wraps (boxes of every component and cluster), [x0,x1,y0,y1,z0,z1]. */
export function envelopeBox(pcb) {
  const bs = (pcb.components || []).filter((c) => c.box).map((c) => c.box);
  return bs.length ? unionBox(bs) : null;
}
const gapTo = (box, env, dir) => { const a = AXIS[dir[1]], hi = dir[0] === '+'; return hi ? env[2 * a + 1] - box[2 * a + 1] : box[2 * a] - env[2 * a]; };
/** Parts that count as connector-like when they reach an envelope face: not small, not a body spanning the face. */
const connectorLike = (c) => { const [x0, x1, y0, y1, z0, z1] = c.box; return (x1 - x0) * (y1 - y0) * (z1 - z0) >= 20 || y1 - y0 >= 1.5; };
/** The part that stands between a part and the outside on one side, taking half of its cross-section or more: an opening there shows that one, and no finger or light gets past it. */
export function inTheWay(pcb, c, d) {
  const a = AXIS[d[1]], hi = d[0] === '+', o = [0, 1, 2].filter((k) => k !== a), lap = (b, k) => Math.max(0, Math.min(b[2 * k + 1], c.box[2 * k + 1]) - Math.max(b[2 * k], c.box[2 * k])), own = o.reduce((v, k) => v * (c.box[2 * k + 1] - c.box[2 * k]), 1);
  return (pcb.components || []).find((q) => q !== c && q.box && q.role !== 'board' && q.role !== 'keepout' && (hi ? q.box[2 * a] >= c.box[2 * a + 1] - 0.2 : q.box[2 * a + 1] <= c.box[2 * a] + 0.2) && o.reduce((v, k) => v * lap(q.box, k), 1) >= 0.5 * own) || null;
}
const AT_EDGE = 1; // mm: a switch or an LED as near as this to the edge of the board is used from that side
/**
 * The opening direction of each kept part that must be reachable from outside: { name: dir }.
 *   - a part that sticks out (comp.stick) gets one: on the side that was said, a connector at the board's edge (comp.mouth) on that edge, any other on the envelope face it is
 *     nearest to (an automatic role only when within `auto` mm of it, and with nothing in front of it); a switch or an LED on the board away from its edge faces away from the board;
 *   - a part kept inside, clear space and the board never do;
 *   - a part of a block made by hand (no solid behind it, so no role) that is not small and reaches within `edge` mm of a side, with a cross-section under SPAN of it, gets one.
 * `avoid` lists faces an automatic choice may not take (a side that was said is kept).
 * Pure over the pcb block; used by the design (cut-outs) and by the exact check (what must be open).
 */
export function openingDirs(pcb, { edge = 1.0, auto = 2.0, span = 0.75, avoid = [] } = {}) {
  const env = envelopeBox(pcb), out = {}, board = ((pcb && pcb.components) || []).find((c) => c.role === 'board' && c.box);
  if (!env) return out;
  for (const c of pcb.components || []) {
    if (!c.box || c.role === 'board' || c.role === 'keepout' || c.noOpen || c.members || (!c.stick && c.source)) continue;
    const cross = (a) => { const o = [0, 1, 2].filter((k) => k !== a); return o.every((k) => (c.box[2 * k + 1] - c.box[2 * k]) < (env[2 * k + 1] - env[2 * k]) * span + 1e-9); };
    if (c.stick && !c.openDir && c.mouth && board) { const s = boardSide(c.box, board.box, c.mouth === 'narrow'); if (!avoid.includes(s.d)) { out[c.name] = s.d; continue; } }
    let best = null;
    // the way out of a part that stands on the board is never through the board
    const on = board && [0, 2].every((k) => c.box[2 * k] < board.box[2 * k + 1] - 0.5 && c.box[2 * k + 1] > board.box[2 * k] + 0.5), shut = !on || c.openDir ? '' : c.box[2] >= board.box[3] - 0.2 ? '-y' : c.box[3] <= board.box[2] + 0.2 ? '+y' : '';
    const own = c.stick && c.stickAuto && !c.openDir, up = shut === '-y' ? '+y' : '-y'; // nobody said where it opens
    if (own && shut && !avoid.includes(up) && boardSide(c.box, board.box).g > AT_EDGE && !inTheWay(pcb, c, up)) { out[c.name] = up; continue; }
    for (const d of FACES) {
      if (d === shut || own && shut && inTheWay(pcb, c, d)) continue;
      const g = gapTo(c.box, env, d), a = AXIS[d[1]];
      if (avoid.includes(d) && !(c.stick && c.openDir)) continue; // a face the caller rules out for an automatic choice (a sliding lid)
      if (c.stick && c.openDir) { if (d === c.openDir) best = { d, g }; } // the side was said (set_part_role face): it opens there
      else if (c.stick) { if (g <= (c.stickAuto ? Math.max(auto, 0.4 * (env[2 * a + 1] - env[2 * a])) : 1e9) && (!best || g < best.g)) best = { d, g }; } // a named pin or switch reaches for the nearest face, up to 40 % of the way across
      else if (a !== 1 && g <= edge && connectorLike(c) && cross(a) && (!best || g < best.g)) best = { d, g }; // never through the top or the bottom unless it is said to stick out
    }
    if (best) out[c.name] = best.d;
  }
  return out;
}
/** The connectors at the board's edge that no opening reaches: [{ name, side, why }]. why is '' when nobody chose that. */
export function sealedConnectors(pcb) {
  const cs = (pcb && pcb.components) || [], board = cs.find((c) => c.role === 'board' && c.box); if (!board) return [];
  return cs.filter((c) => c.mouth && c.box && !c.opening && boardSide(c.box, board.box, c.mouth === 'narrow').g <= EDGE_FLUSH)
    .map((c) => ({ name: c.name, side: boardSide(c.box, board.box, c.mouth === 'narrow').d, why: c.noOpen ? 'kept inside' : '' }));
}
/**
 * Sticks-out parts protrude through their openings: the body is sized from the Inside parts, and a Sticks-out part counts on the side its
 * opening faces only up to `inset[dir]` mm inside the innermost tip on that side (where the outer face is to sit), never with its full length.
 * Its extent across that axis and in the other two axes still counts. On a side in `past` (a wall the parts have to pass on their way in) the outermost tip counts.
 * Returns { pcb (a copy with those boxes clipped; the original is not changed), tips: { dir: innermost tip }, parts: { dir: [component] } }.
 */
export function bodyPcb(pcb, dirs, inset = {}, past = new Set()) {
  const tips = {}, parts = {};
  for (const c of pcb.components || []) {
    const d = c.stick && dirs[c.name]; if (!d || !Array.isArray(c.box) || c.kind === 'cylinder') continue;
    const a = AXIS[d[1]], hi = d[0] === '+', t = c.box[2 * a + (hi ? 1 : 0)];
    tips[d] = tips[d] == null ? t : hi !== past.has(d) ? Math.min(tips[d], t) : Math.max(tips[d], t); (parts[d] = parts[d] || []).push(c);
  }
  if (!Object.keys(tips).length) return { pcb, tips, parts };
  const clipped = new Map();
  for (const [d, list] of Object.entries(parts)) {
    const a = AXIS[d[1]], hi = d[0] === '+', far = pcb.components.filter((c) => Array.isArray(c.box)).map((c) => c.box[2 * a + (hi ? 0 : 1)]);
    const v = hi ? Math.max(tips[d] - (inset[d] || 0), Math.min(...far)) : Math.min(tips[d] + (inset[d] || 0), Math.max(...far)); // never past the other side of the parts, which would push that wall out
    for (const c of list) { const b = c.box.slice(); if (past.has(d) && (hi ? b[2 * a + 1] <= v : b[2 * a] >= v)) continue; if (hi) { b[2 * a + 1] = v; b[2 * a] = Math.min(b[2 * a], v); } else { b[2 * a] = v; b[2 * a + 1] = Math.max(b[2 * a + 1], v); } clipped.set(c, b); }
  }
  // `through` (the side its opening faces) and `reach` (where its tip really is) let the planners keep the wall around the opening (CR-1 8a:
  // templates/pcb-enclosure/compact.js, organicStations)
  return { pcb: { ...pcb, components: pcb.components.map((c) => (clipped.has(c) ? { ...c, box: clipped.get(c), ...(past.has(dirs[c.name]) ? {} : { through: dirs[c.name], reach: c.box[2 * AXIS[dirs[c.name][1]] + (dirs[c.name][0] === '+' ? 1 : 0)] }) } : c)) }, tips, parts };
}
/**
 * Cut-out boxes for the parts that reach out (see openingDirs): the part's own cross-section plus `pad`, from `deep` mm inside its end to
 * `out` mm beyond the outside of the wall. On the rear (+x) the hole also goes through the cap (cap: true). Same result shape as portCutouts:
 * { cutouts, names, removed, dirs }. `portOverride(pcb, name)` gives { pad, shift, remove } per part (set_port).
 */
export function openingCutouts(pcb, wall, clearance, { pad: pad0 = 0.4, deep = 2.0, out = 3.0, over = () => null, extra = 2.5, skip = () => false, grow = null } = {}) {
  const env = envelopeBox(pcb), dirs = openingDirs(pcb), cutouts = [], names = [], removed = [];
  if (!env) return { cutouts, names, removed, dirs: {} };
  const reach = clearance + wall + out + extra;
  // the wall on a side stands at the innermost tip of the parts that go through it, so a part that reaches further out is cut free from there too, not from its own tip alone
  const wallAt = {}; for (const c of pcb.components || []) { const d = dirs[c.name]; if (!d || !c.box || gapTo(c.box, env, d) > EDGE_NEAR) continue; const a = AXIS[d[1]], t = c.box[2 * a + (d[0] === '+' ? 1 : 0)]; wallAt[d] = wallAt[d] == null ? t : d[0] === '+' ? Math.min(wallAt[d], t) : Math.max(wallAt[d], t); }
  for (const c of pcb.components || []) {
    const dir = dirs[c.name]; if (!dir) continue;
    if (skip(pcb, c)) { delete dirs[c.name]; continue; } // a part that must stay inside (E7: a connector with external false) gets no opening
    const ov = over(pcb, c.name) || {}, pads = portPads(ov, pad0), wide = portWide(dir), sh = Array.isArray(ov.shift) ? ov.shift.map(Number) : [0, 0, 0];
    if (ov.remove) { removed.push(c.name); continue; }
    const b = c.box, a = AXIS[dir[1]], hi = dir[0] === '+';
    let box = b.slice();
    for (const k of [0, 1, 2]) if (k !== a) { const pad = k === wide ? pads.w : pads.h; box[2 * k] = near(b[2 * k] - pad); box[2 * k + 1] = near(b[2 * k + 1] + pad); }
    if (hi) { box[2 * a] = near(Math.min(b[2 * a + 1], wallAt[dir] ?? Infinity) - deep); box[2 * a + 1] = near(env[2 * a + 1] + reach + (a === 0 ? 1 : 0)); } else { box[2 * a] = near(env[2 * a] - reach - (a === 0 ? 12 : 0)); box[2 * a + 1] = near(Math.max(b[2 * a], wallAt[dir] ?? -Infinity) + deep); } // the front also clears the tapered snout (up to 12 mm of body in front of the parts)
    if (c.slot) box[1] = near(Math.max(box[1], env[1] + reach)); // a contact in the wall of a sleeve slides in along it: open from there to past the rear
    if (grow) box = grow(pcb, c, dir, box); // E7: a tagged connector's opening passes its plug
    const moved = sh.some((v) => v) ? box.map((v, i) => near(v + (sh[i >> 1] || 0))) : box;
    cutouts.push({ name: 'port: ' + c.name, shape: 'box', box: moved, ...(dir === '+x' ? { cap: true } : {}) });
    names.push(c.name);
  }
  return { cutouts, names, removed, dirs };
}

// ── organic: a station table that follows the parts
/**
 * Stations of a smooth outer body around the boxes of the kept parts. At each station along x the envelope of the parts there (their boxes
 * from the front up to two station spacings behind it, so the ruled loft between stations never cuts a part or stands in its way), plus clearance and wall, with the
 * corner radius as large as the section allows (capped so the extra room it needs, 0.29 of the inner radius, stays small). The values are
 * smoothed by a three-tap average of values that are already the maximum over a wider window, so smoothing only ever adds room.
 * Returns { rows: [[x, hb, ht, yb, yt, rb, rt, zc]], xFront, xRear, yBottom, envelope_mm: [L, H, W], stations: n }.
 */
export function organicStations(pcb, { wall = 1.6, clearance = 0.3, kappa = 0.8, eMax = 1.5 } = {}) {
  const boxes = (pcb.components || []).filter((c) => c.box).map((c) => c.box);
  if (!boxes.length) throw new Error('the pcb block has no components');
  const A = unionBox(boxes), xa = A[0], xb = A[1], c = clearance, w = wall, L = Math.max(xb - xa, 1);
  const n = Math.max(9, Math.min(17, Math.round(L / 3) + 1)), xs = Array.from({ length: n }, (_, j) => xa + (L * j) / (n - 1));
  // the cover of a window: every box that overlaps it
  // and every box ahead of it: the parts go in from the rear, so the body is never smaller behind a part than the part needs to pass
  const win = (hi) => { const l = boxes.filter((b) => b[0] <= hi + 1e-6); return l.length ? unionBox(l) : A; };
  const env = xs.map((_, j) => win(xs[Math.min(n - 1, j + 2)]));
  const mean3 = (k, j) => (env[Math.max(0, j - 1)][k] + env[j][k] + env[Math.min(n - 1, j + 1)][k]) / 3;
  const rcap = w + eMax / 0.293, kk = Math.min(kappa, 0.95);
  // CR-1 (8a): a part that goes through its opening on a y or z side (bodyPcb's `through`, `reach` = its real tip) is measured up to its aperture,
  // `need` inside the face over it (checks.js throughWallPart), so the body around the opening has to keep `need` from it. Two things make that so:
  // the face over the part is flat along its length (the stations over it take the outermost of their faces, a flat land around the opening), and
  // a station over it takes a smaller corner radius until the rounded corners keep `need` from the part's cross-section at the aperture (its faces
  // stay where its first radius put them, so the tips stay flush).
  // MARGIN: the table is rounded to 0.01 mm and the loft runs between the stations, so the stations keep a little more than `need` (tight organic
  // read 1.19 of 1.2 without it)
  const MARGIN = 0.05;
  const thru = (pcb.components || []).filter((q) => q.through && q.box && /[yz]$/.test(q.through) && q.wall && !q.exposed);
  const inward = (zz, yy, H, yb, yt, r) => { const z = Math.abs(zz), cz = H - r; if (z > cz && yy < yb + r) return r - Math.hypot(z - cz, yy - (yb + r)); if (z > cz && yy > yt - r) return r - Math.hypot(z - cz, yy - (yt - r)); return Math.min(H - z, yy - yb, yt - yy); };
  const base = xs.map((x, j) => {
    const y0 = mean3(2, j), y1 = mean3(3, j), z0 = mean3(4, j), z1 = mean3(5, j);
    const a = (z1 - z0) / 2 + c, h = (y1 - y0) / 2 + c, m = Math.min(a, h) + w;
    const r = Math.max(w + 0.4, Math.min((kk * (m - 0.293 * w)) / (1 - 0.293 * kk), rcap));
    return { x, a, h, zc: (z0 + z1) / 2, yc: (y0 + y1) / 2, r, r0: r, add: { zp: 0, zn: 0, yp: 0, yn: 0 } };
  });
  const sec = (B, rr = B.r) => { const e = Math.max(0, 0.293 * (B.r0 - w)), H = B.a + w + e + (B.add.zp + B.add.zn) / 2, Hy = B.h + w + e + (B.add.yp + B.add.yn) / 2, zc = B.zc + (B.add.zp - B.add.zn) / 2, yc = B.yc + (B.add.yp - B.add.yn) / 2; return { H, zc, yb: yc - Hy, yt: yc + Hy, r: Math.min(rr, 0.95 * Math.min(H, Hy)) }; };
  const faceOf = (S, d) => (d === '+z' ? S.zc + S.H : d === '-z' ? S.zc - S.H : d === '+y' ? S.yt : S.yb);
  const needOf = (q) => c + (Number.isFinite(+q.wall.extra) ? +q.wall.extra : 1.0);
  const over = (q) => { const J = []; for (let j = 0; j < n; j++) if (xs[j] >= q.box[0] - 1e-6 && xs[j] <= q.box[1] + 1e-6) J.push(j); const lo = xs.findLastIndex((x) => x < q.box[0] - 1e-6), hi = xs.findIndex((x) => x > q.box[1] + 1e-6); if (lo >= 0) J.unshift(lo); if (hi >= 0) J.push(hi); return J; };
  const ok = (S, list) => list.every((q) => {
    const need = needOf(q), b = q.box.slice(), d = q.through, up = d[0] === '+', t = Number.isFinite(q.reach) ? q.reach : null, f = faceOf(S, d);
    if (d[1] === 'z') { if (up) b[5] = Math.max(b[4], Math.min(t ?? b[5], f - need)); else b[4] = Math.min(b[5], Math.max(t ?? b[4], f + need)); }
    else if (up) b[3] = Math.max(b[2], Math.min(t ?? b[3], f - need)); else b[2] = Math.min(b[3], Math.max(t ?? b[2], f + need));
    return [b[4], b[5]].every((zz) => [b[2], b[3]].every((yy) => inward(zz - S.zc, yy, S.H, S.yb, S.yt, S.r) >= need + MARGIN));
  });
  const overs = thru.map((q) => ({ q, J: over(q) }));
  for (let it = 0; it < 8 && thru.length; it++) {
    for (let j = 0; j < n; j++) { const list = overs.filter((o) => o.J.includes(j)).map((o) => o.q); while (list.length && base[j].r > w + 0.4 + 1e-9 && !ok(sec(base[j]), list)) base[j].r = Math.max(w + 0.4, base[j].r - 0.1); }
    let moved = false;
    for (const { q, J } of overs) {
      const d = q.through, up = d[0] === '+', fs = J.map((j) => faceOf(sec(base[j]), d)), m = up ? Math.max(...fs) : Math.min(...fs), key = { '+z': 'zp', '-z': 'zn', '+y': 'yp', '-y': 'yn' }[d];
      J.forEach((j, k) => { const gap = Math.abs(m - fs[k]); if (gap > 1e-4) { base[j].add[key] += gap; moved = true; } });
    }
    if (!moved) break;
  }
  const rows = base.map((B) => { const S = sec(B); return { x: B.x, H: S.H, yb: S.yb, yt: S.yt, r: S.r, zc: S.zc }; });
  const xF = xa - c - w, xR = xb + c + w, r2 = (v) => Math.round(v * 100) / 100;
  const row = (x, s) => { const q = r2(Math.max(0.4, s.r)); return [x, r2(s.H), r2(s.H), r2(s.yb), r2(s.yt), q, q, r2(s.zc)]; };
  const table = [row(r2(xF), rows[0]), ...rows.map((s) => row(r2(s.x), s)), row('rear-1.2', rows[n - 1]), row('rear', rows[n - 1])];
  const yBot = Math.min(...rows.map((s) => s.yb)), yTop = Math.max(...rows.map((s) => s.yt)), Wmax = Math.max(...rows.map((s) => 2 * s.H));
  return { rows: table, xFront: r2(xF), xRear: Math.ceil(xR * 100 - 1e-6) / 100 /* outwards: the cap stands right behind the board */, yBottom: r2(yBot), envelope_mm: [xR - xF, yTop - yBot, Wmax].map((v) => Math.round(v * 10) / 10), stations: n };
}

/** A solid's box in the oriented frame, moved by its offset (what the keep-outs use). */
export function keptBox(asset, i) { const e = effAsset(asset); return orientBox(e.parts[i].bbox, orientOf(asset)); }

const r1 = (v) => Math.round(v * 10) / 10;
/** Somebody closed the opening of this part (set_port remove). */
const isShut = (P, c) => !!(((P.pcb || {}).portOverrides || {})[c.name] || {}).remove;
/** What the assistant (and the summary line) need to know about the roles of an assembly: families, counts, and the envelope of what is wrapped and of the old case. */
export function wrapInfo(asset) {
  const e = effAsset(asset), M = orientOf(asset), lv = e.parts.map((p, i) => ({ p, i })).filter(({ p }) => live(p));
  const kept = lv.filter(({ p }) => ['board', 'inside', 'sticks'].includes(roleOf(p))), cases = lv.filter(({ p }) => p.tag === 'case'), out = lv.filter(({ p }) => roleOf(p) === 'out');
  const env = (l) => { if (!l.length) return null; const bs = l.map(({ p }) => orientBox(p.bbox, M)); const u = [0, 1, 2].map((k) => [Math.min(...bs.map((b) => b.min[k])), Math.max(...bs.map((b) => b.max[k]))]); return u.map(([a, b]) => r1(b - a)); };
  const board = lv.find(({ p }) => p.tag === 'board');
  return {
    summary: summaryOf(asset), board: board ? board.p.name : null, device: !board,
    wrapped: kept.length, sticks_out: kept.filter(({ p }) => p.role === 'sticks').length, left_out: out.length, old_case_parts: cases.length,
    kept_envelope_mm: env(kept), old_case_mm: env(cases),
    families: familiesOf(asset).slice(0, 40).map((f) => ({ key: f.key, label: f.label, count: f.count, role: f.role, size_mm: f.size_mm })),
  };
}

const pl = (l, n) => { const w = inCapitals(l); return n === 1 || /s$/.test(w) ? w : w + (/(?:ch|sh|x)$/.test(w) ? 'es' : 's'); }, BOARD_REF = /^[A-Z]{1,3}\d{1,4}$/;
/** A family label with its article: "the switch", but "part 2" and "part 30 mm" (a generic label that is a name, not a noun) take none. */
export const the = (label) => (/^(part \d|\d)/i.test(String(label)) || BOARD_REF.test(label) ? String(label) : 'the ' + inCapitals(label));
/**
 * One sentence after a design, from the document and the measured envelope: what was wrapped, what sticks out, how big it is against the old case, and what to
 * say next. "Wrapped 191 parts, 4 pin tips and part 60 mm stick out; 31.2 x 12.4 x 44.0 mm against the old case 55.7 x 34.7 x 40.0; say organic or less tight to change".
 * `env` is the measured envelope [x, y, z] in mm. Returns null when the document has no assembly.
 */
export function wrapSentence(P, env) {
  const id = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'); if (!id) return null;
  const a = P.assets[id], info = wrapInfo(a), enc = (P.features || []).find((f) => f.type === 'enclosure');
  const comps = ((P.pcb && P.pcb.components) || []).filter((c) => c.opening && !isShut(P, c) && c.source === id && typeof c.part === 'number' && a.parts[c.part]);
  const fams = new Map(familiesOf(a).map((f) => [f.key, f])), groups = new Map(), deep = new Map(), ports = new Map(), called = new Map(comps.map((c) => [familyKey(a.parts[c.part]), a.parts[c.part].name])); // called: one part of a board file goes by its own name there, J1
  const own = (k, f) => (BOARD_REF.test(called.get(k)) ? called.get(k) : f.label);
  // a tip more than 0.5 mm below the outer face does not stick out: it is reachable through its opening, and the sentence says how deep and why (round 19 Q9).
  // A part kept Inside that got an opening because it reaches the face (a connector at the edge) sits behind the wall: reachable, never "sticks out".
  for (const c of comps) {
    const k = familyKey(a.parts[c.part]);
    if (!c.stick) ports.set(k, (ports.get(k) || 0) + 1);
    else if (c.tipRecess > 0.5) { const g = deep.get(k) || { n: 0, r: 0, by: c.recessBy, gap: c.recessGap, past: c.recessPast, many: c.recessN > 1 }; g.n++; g.r = Math.max(g.r, c.tipRecess); deep.set(k, g); } else groups.set(k, (groups.get(k) || 0) + 1);
  }
  const name = (f, n, k) => (f.kind === 'pin' ? `${n} ${inCapitals(f.label)} tip${n === 1 ? '' : 's'}` : n === 1 ? the(own(k, f)) : `${n} ${pl(f.label, n)}`);
  const items = [...groups.entries()].sort((x, y) => y[1] - x[1]).map(([k, n]) => { const f = fams.get(k); return !f ? null : name(f, n, k); }).filter(Boolean);
  const nOut = [...groups.values()].reduce((t, n) => t + n, 0), clauses = [];
  if (items.length) clauses.push(`${items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0]} ${items.length === 1 && nOut === 1 ? 'sticks' : 'stick'} out`);
  const pi = [...ports.entries()].sort((x, y) => y[1] - x[1]).map(([k, n]) => { const f = fams.get(k); return !f ? null : n === 1 ? the(own(k, f)) : `${n} ${pl(f.label, n)}`; }).filter(Boolean), nPort = [...ports.values()].reduce((t, n) => t + n, 0);
  if (pi.length) clauses.push(`${pi.length > 1 ? pi.slice(0, -1).join(', ') + ' and ' + pi[pi.length - 1] : pi[0]} reachable through ${nPort === 1 ? 'an opening' : 'openings'}`);
  for (const [k, g] of [...deep.entries()].sort((x, y) => y[1].n - x[1].n)) {
    const f = fams.get(k); if (!f) continue;
    const why = g.past ? `the board ${g.past} behind the wall` : g.gap != null ? `${g.by || 'a part inside'} ${g.many ? 'end' : 'ends'} ${(+g.gap).toFixed(1)} mm short of the face` : `${g.by || 'a part inside'} ${g.many ? 'reach' : 'reaches'} as far`;
    clauses.push(`${name(f, g.n, k)} reachable through ${g.n === 1 ? 'an opening' : 'openings'}, ${(Math.round(g.r * 10) / 10).toFixed(1)} mm below the surface (${why})`);
  }
  const stick = clauses.length ? ', ' + clauses.join('; ') : '';
  const kept = ((P.pcb && P.pcb.kept) || []).filter((k) => k.source === id).length || info.wrapped, sz = (v) => lwh(v).map((x) => (Math.round(x * 10) / 10).toFixed(1)).join(' x ');
  const style = enc && enc.style, tight = !!(enc && enc.spec && enc.spec.compact && enc.spec.compact.level > 0);
  const hint = [style !== 'organic' ? 'organic' : 'boxy', tight ? 'less tight' : 'slimmer'].join(' or ');
  return `Wrapped ${kept} part${kept === 1 ? '' : 's'}${stick}; ${env ? sz(env) + ' mm' : 'size not measured'}${info.old_case_mm ? ` against the old case ${sz(info.old_case_mm)}` : ''}; say ${hint} to change`;
}

/** The same in a few words, for the card: "Wrapped 10 parts. Every port opens." deep: a connector sits too far in for a plug, so nothing is said of the ports. */
export function wrapHeadline(P, { deep = false } = {}) {
  const long = wrapSentence(P, null); if (!long) return null; const n = /^Wrapped \d+ parts?/.exec(long)[0], out = /^Wrapped \d+ parts?, ([^;]{1,60}? sticks? out)[;,]/.exec(long), pcb = P.pcb || {}, all = (pcb.components || []).filter((c) => c.opening), shut = all.filter((c) => isShut(P, c)).map((c) => plainPartName(c.name)), open = all.length > shut.length;
  const say = out ? `${out[1][0].toUpperCase()}${out[1].slice(1)}.` : '', closed = !shut.length ? '' : shut.length > 2 ? ` ${shut.length} ports are closed.` : ` ${shut.join(' and ')} ${shut.length > 1 ? 'are' : 'is'} closed.`; return `${n}.${say ? ` ${say}` : ''}${closed}${open && !deep ? (shut.length ? ' Every other port opens.' : ' Every port opens.') : ''}`;
}

/**
 * The tips an Inside part keeps inside the outer face (assembly-design.js), for DETAILS: how far in and why. "Inside the outer face: the pogo pin tips
 * 1.6 mm in (the magnet reaches as far); the openings stay open." When the holder ends short of the tip (a connector that overhangs the board edge),
 * it says so: "(the board ends 2.6 mm short of the face: its space and the wall)". '' when every tip is flush or proud.
 */
export function recessText(P) {
  const id = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'); if (!id) return '';
  const a = P.assets[id], fams = new Map(familiesOf(a).map((f) => [f.key, f]));
  const rc = ((P.pcb && P.pcb.components) || []).filter((c) => c.opening && c.source === id && typeof c.part === 'number' && a.parts[c.part] && c.tipRecess > 0.5), groups = new Map();
  for (const c of rc) { const k = familyKey(a.parts[c.part]), f = fams.get(k); const g = groups.get(k) || { f, n: 0, r: 0, by: c.recessBy, gap: c.recessGap, past: c.recessPast, many: c.recessN > 1 }; g.n++; g.r = Math.max(g.r, c.tipRecess); groups.set(k, g); }
  if (!groups.size) return '';
  const why = (g) => (g.past ? `the board ${g.past} behind the wall` : g.gap != null ? `${g.by || 'a part inside'} ${g.many ? 'end' : 'ends'} ${(+g.gap).toFixed(1)} mm short of the face: ${g.many ? 'their' : 'its'} space and the wall` : `${g.by || 'a part inside'} ${g.many ? 'reach' : 'reaches'} as far`);
  const txt = [...groups.values()].map((g) => `${!g.f ? 'a tip' : g.f.kind === 'pin' ? `the ${g.f.label} tip${g.n === 1 ? '' : 's'}` : g.n === 1 ? the(g.f.label) : `the ${pl(g.f.label, g.n)}`} ${(Math.round(g.r * 10) / 10).toFixed(1)} mm in (${why(g)})`);
  return `Inside the outer face: ${txt.join('; ')}; the opening${rc.length === 1 ? ' stays' : 's stay'} open.`;
}

/**
 * When the body is not clearly smaller than the old case, say which family of wrapped parts stretches it most and what leaving it out would give:
 * "The m3 bolt sets the size. Say "leave out the m3 bolt" to go about 30 % smaller (59.0 x 35.0 x 27.7 mm)." Returns '' when the body is well inside
 * the old case, there is no old case, or no single family would save a tenth of the volume.
 */
export function sizeHint(P, env) {
  const id = Object.keys(P.assets || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly'); if (!id || !env) return '';
  const a = P.assets[id], info = wrapInfo(a), old = info.old_case_mm; if (!old) return '';
  const vo = old[0] * old[1] * old[2], vn = env[0] * env[1] * env[2]; if (vn < 0.85 * vo) return '';
  const e = effAsset(a), M = orientOf(a), kept = new Map(e.parts.map((p, i) => [i, { p, b: orientBox(p.bbox, M) }]).filter(([, q]) => live(q.p) && ['inside', 'sticks', 'board'].includes(roleOf(q.p))));
  const dims = (skip) => { const bs = [...kept].filter(([i]) => !skip.has(i)).map(([, q]) => q.b); if (!bs.length) return null; return [0, 1, 2].map((k) => Math.max(...bs.map((b) => b.max[k])) - Math.min(...bs.map((b) => b.min[k]))); };
  const base = dims(new Set()); if (!base) return '';
  const v0 = base[0] * base[1] * base[2];
  let best = null;
  for (const f of familiesOf(a)) {
    if (f.role === 'board' || f.kind === 'board') continue;
    const skip = new Set(f.idx.filter((i) => kept.has(i) && a.parts[i].tag !== 'board')); if (!skip.size) continue;
    const d = dims(skip); if (!d) continue;
    const save = 1 - (d[0] * d[1] * d[2]) / v0; if (!best || save > best.save) best = { f, d, save };
  }
  if (!best || best.save < 0.1) return '';
  const lab = best.f.count > 1 ? plural(best.f.label, best.f.count) : best.f.label, r = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const T = best.f.count > 1 ? 'the ' + lab : the(lab);
  return `${T[0].toUpperCase() + T.slice(1)} ${best.f.count > 1 ? 'set' : 'sets'} the size. Say "leave out ${the(best.f.label)}" to go about ${Math.round(best.save * 100)} % smaller (${best.d.map(r).join(' x ')} mm).`;
}
