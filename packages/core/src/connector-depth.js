// How far behind the outside of the case each connector sits. An opening that goes right through the wall is not enough: a case made wider or longer leaves its
// connectors where the board holds them, at the end of a tunnel no plug reaches down. One reading for the scorecard (occt/checks.js), the replies and the ops.
//   a tagged connector   its library entry says how much of the plug stands in front of the receptacle (req.path), and its opening passes that plug's grip
//   a card slot          the length of a microSD card: further in, the whole card is inside and cannot be taken out
//   a flat cable         no limit: the cable runs out through the opening
//   any other connector  the project setting "connector depth" (CONNECTOR_DEPTH unless it is changed): how long a plug's metal part is taken to be
// A connector that the board itself holds back, or that a tapered nose covers, sits as deep in the case Forge makes by itself (ownDepths): nothing about that case was made
// too large, so it is something to look at and not a failed check. Pure functions over the document, Node-testable.
import { edgeConnectors } from './port-edges.js';
import { plainPartName } from './labels.js';
import { caseFaces } from './on-face.js';
import { portOverride } from './part-overrides.js';
import { kindOfPart } from './device.js';
import { designEnclosure } from './assembly-design.js';
import { compactState } from './compact.js';

export const CONNECTOR_DEPTH = 6; // mm, the project setting's value until somebody changes it (Settings, or set_setting connectorDepth)
export const CARD_LENGTH = 15; // mm: a microSD card is 15 x 11 mm
const r1 = (v) => Math.round(v * 10) / 10;
const said = (c) => `${c.name} ${c.what || ''}`.toLowerCase().replace(/[_\W]+/g, ' ');
const CARD = /\b(?:(?:micro|mini)?sd|sdhc|sdxc|tf|card)\b/, CABLE = /\b(?:camera|csi|dsi|fpc|ffc|flex|ribbon|flat cable)\b/;

/** What reaches a connector from outside: 'plug' | 'card' | 'cable', or null for what is not plugged (a switch, an LED, a contact). */
export function reachKind(c) {
  const t = said(c); if (CARD.test(t)) return 'card'; if (CABLE.test(t)) return 'cable';
  const b = c.box, kind = kindOfPart({ name: c.name, what: c.what, bbox: { min: [b[0], b[2], b[4]], max: [b[1], b[3], b[5]] } });
  return kind === 'usb' || kind === 'connector' || c.mouth ? 'plug' : null;
}
/** The furthest a connector may sit behind the outside: { limit in mm (Infinity: none), why }. */
export function reachLimit(P, c, setting = ((P && P.settings) || {}).connectorDepth) {
  const kind = reachKind(c), t = ((P.pcb || {}).partTypes || {})[c.name], own = setting > 0 ? setting : CONNECTOR_DEPTH;
  if (t && t.kind === 'connector' && t.req && t.req.path > 0) return { limit: t.req.path, why: `the part of a ${t.label} plug you hold is ${t.req.path} mm long` };
  if (kind === 'card') return { limit: CARD_LENGTH, why: `a microSD card is ${CARD_LENGTH} mm long` };
  if (kind === 'cable' || !kind) return { limit: Infinity, why: '' };
  return { limit: own, why: `the connector depth in Settings is ${own} mm` };
}
/** Every open connector of the case with how far it sits in, from the document alone: [{ name, dir, depth, limit, why, deep }]. `round`: mm of the wall beside the connector to count too, as the scorecard does (a rounded body slopes there). */
export function connectorDepths(P, round = 0) {
  const C = caseFaces(P); if (!C) return [];
  return edgeConnectors(P.pcb || {}).filter(({ comp }) => reachKind(comp) && !(portOverride(P.pcb, comp.name) || {}).remove).map(({ comp, dir }) => {
    const b = comp.box, a = 'xyz'.indexOf(dir[1]), mid = [0, 1, 2].map((k) => (b[2 * k] + b[2 * k + 1]) / 2), ends = a && round ? [mid[0], b[0] - round, b[1] + round] : [mid[0]], out = ends.map((x) => C.at(dir, [x, mid[1], mid[2]])).filter(Number.isFinite), depth = r1(dir[0] === '+' ? Math.max(...out) - b[2 * a + 1] : b[2 * a] - Math.min(...out)), l = reachLimit(P, comp);
    return { name: comp.name, dir, depth, ...l, deep: depth > l.limit + 0.05 };
  });
}
const depthsOf = new WeakMap();
/** How deep each connector sits in the case Forge makes by itself for this board, of the same kind and with the same walls: Map(name -> mm). Empty when there is no board to make one for. */
export function ownDepths(P) {
  const made = P && P.features; if (made && depthsOf.has(made)) return depthsOf.get(made);
  const out = new Map(), st = compactState(P || {}), id = Object.keys((P && P.assets) || {}).find((k) => P.assets[k] && P.assets[k].kind === 'assembly');
  if (st && id) try {
    const f = st.feature, opts = Object.fromEntries(Object.entries({ architecture: f.architecture, style: f.style, wall: st.wall, clearance: st.clearance, compact: st.level || undefined }).filter(([, v]) => v != null));
    for (const c of connectorDepths(designEnclosure({ ...P, features: [], params: [] }, id, opts).project, 4)) out.set(c.name, c.depth);
  } catch (_) { /* no other case to compare with: only the limit counts */ }
  if (made) depthsOf.set(made, out); return out;
}
/** Is this depth the board's own doing? 0.4 mm: a depth measured on the body against one read from the document. */
export const heldBack = (own, name, depth) => own.has(name) && depth <= own.get(name) + 0.4;
const list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0]);
/** What a change does to the connectors: a sentence for each limit that is now passed, or passed by more than before; '' when none is. */
export function depthText(before, after) {
  try {
    const was = new Map(connectorDepths(before).map((c) => [c.name, c])), now = connectorDepths(after).filter((c) => c.deep && !((was.get(c.name) || {}).deep && was.get(c.name).depth >= c.depth - 0.05)), own = now.length ? ownDepths(after) : null, by = new Map();
    for (const c of now) { const k = heldBack(own, c.name, c.depth) ? `check that your plug reaches (${c.why})` : `too deep to plug in: ${c.why}`; by.set(k, [...(by.get(k) || []), c]); }
    return [...by].map(([why, cs]) => { const d = [...new Set(cs.map((c) => c.depth))].sort((p, q) => p - q), many = cs.length > 1; return `${list(cs.map((c) => plainPartName(c.name)))} ${many ? 'are' : 'is'} now ${d.length > 1 ? `${d[0]} to ${d[d.length - 1]}` : d[0]} mm inside the case, ${why}.`; }).join(' ');
  } catch (_) { return ''; }
}
