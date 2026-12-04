// Keyboard shortcuts as data: every shortcut is a command id with a label, a group and default key combos. The key map, the tooltips and the
// Shortcuts dialog all read this registry, so they cannot drift apart. Bindings can be changed per device (localStorage "forge.keys") and
// exported / imported as a small JSON. Handlers are not here: the app registers them by id (keymap.handle) so this file runs headless.
//
// A combo is a string like "Mod+Shift+Z", "G", "Delete", "?". Mod is Ctrl, or Cmd on a Mac (either key matches, as before).
// Modifier order is always Mod+Alt+Shift+Key. Shift is part of the combo for letters, digits and named keys; for a printable symbol
// ("?", "+", "/") the symbol already says it, so "?" is "?" and not "Shift+?".

export const isMac = (nav = typeof navigator !== 'undefined' ? navigator : null) => {
  if (!nav) return false;
  const p = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || '';
  return /mac|iphone|ipad/i.test(p); // display only: which symbols to show
};
export const MOD = () => (isMac() ? '⌘' : 'Ctrl+');

export const GROUPS = ['View', 'Selection', 'Tools', 'Edit', 'Analysis', 'Export', 'App'];
const VIEW_IDS = ['iso', 'top', 'bottom', 'front', 'back', 'left', 'right'];
const VIEW_LABELS = ['Iso', 'Top', 'Bottom', 'Front', 'Back', 'Left', 'Right'];
// keys: default combos (empty = unbound). fixed: shown for reference, not rebindable (mouse gestures, in-field keys); keys is then display text.
export const COMMANDS = [
  { id: 'undo', group: 'Edit', label: 'Undo', keys: ['Mod+Z'] },
  { id: 'redo', group: 'Edit', label: 'Redo', keys: ['Mod+Shift+Z', 'Mod+Y'] },
  { id: 'dup', group: 'Edit', label: 'Duplicate', keys: ['Mod+D'] },
  { id: 'copy', group: 'Edit', label: 'Copy', keys: ['Mod+C'] },
  { id: 'paste', group: 'Edit', label: 'Paste', keys: ['Mod+V'] },
  { id: 'del', group: 'Edit', label: 'Delete', keys: ['Delete', 'Backspace'] },
  { id: 'move', group: 'Tools', label: 'Move', keys: ['G', 'W'] },
  { id: 'rotate', group: 'Tools', label: 'Rotate', keys: ['R', 'E'] },
  { id: 'm-orbit', group: 'Tools', label: 'Select mode', keys: ['V'] },
  { id: 'm-measure', group: 'Tools', label: 'Measure mode', keys: ['M'] },
  { id: 't-feature', group: 'Tools', label: 'Feature tool: holes, slots, bosses', keys: ['A'] },
  { id: 't-draw', group: 'Tools', label: 'Draw tool: shapes', keys: ['D'] },
  { id: 't-modify', group: 'Tools', label: 'Modify tool', keys: ['T'] },
  { id: 'tool-hole', group: 'Tools', label: 'Place a hole', keys: [] },
  { id: 'tool-rect-hole', group: 'Tools', label: 'Place a rectangular hole', keys: [] },
  { id: 'tool-slot', group: 'Tools', label: 'Place a slot', keys: [] },
  { id: 'tool-boss', group: 'Tools', label: 'Place a boss', keys: [] },
  { id: 'tool-box', group: 'Tools', label: 'Draw a box', keys: [] },
  { id: 'tool-sphere', group: 'Tools', label: 'Draw a sphere', keys: [] },
  { id: 'snap', group: 'Tools', label: 'Snap on / off', keys: [] },
  { id: 'hide', group: 'Selection', label: 'Hide / show', keys: ['H'] },
  { id: 'lock', group: 'Selection', label: 'Lock / unlock', keys: ['L'] },
  { id: 'solo', group: 'Selection', label: 'Isolate body', keys: ['I'] },
  { id: 'deselect', group: 'Selection', label: 'Deselect', keys: ['Escape'] },
  { id: 'reorder', group: 'Selection', label: 'Move row up / down in history', keys: 'Alt+↑ / Alt+↓', fixed: true },
  { id: 'rename', group: 'Selection', label: 'Rename', keys: 'Double-click / F2', fixed: true },
  { id: 'multi', group: 'Selection', label: 'Add to selection / range', keys: 'mod+click / Shift+click', fixed: true },
  ...VIEW_IDS.map((v, i) => ({ id: 'v-' + v, group: 'View', label: VIEW_LABELS[i], keys: [String(i + 1)] })),
  { id: 'frame', group: 'View', label: 'Centre', keys: ['F'] }, // frames the selection, or fits everything when nothing is selected
  { id: 'fit', group: 'View', label: 'Fit all', keys: ['Shift+F'] },
  { id: 'proj', group: 'View', label: 'Perspective / orthographic', keys: ['P'] },
  { id: 'section', group: 'View', label: 'Section on / off', keys: ['S'] },
  { id: 'overlays', group: 'View', label: 'Overlays sheet', keys: ['O'] },
  { id: 'grid', group: 'View', label: 'Grid on / off', keys: [] },
  { id: 'edges', group: 'View', label: 'Edges on / off', keys: [] },
  { id: 'a-design', group: 'Analysis', label: 'Model page', keys: [] },
  { id: 'a-loops', group: 'Analysis', label: 'Loops page', keys: [] },
  { id: 'a-analysis', group: 'Analysis', label: 'Analysis page', keys: [] },
  { id: 'pop-design', group: 'Analysis', label: 'Pop the Model tab out / in', keys: [] },
  { id: 'pop-loops', group: 'Analysis', label: 'Pop the Loops tab out / in', keys: [] },
  { id: 'pop-analysis', group: 'Analysis', label: 'Pop the Analysis tab out / in', keys: [] },
  { id: 'export', group: 'Export', label: 'Export menu', keys: [] },
  { id: 'shortcuts', group: 'App', label: 'Shortcuts', keys: ['?'] },
  { id: 'settings', group: 'App', label: 'Settings', keys: [] },
  { id: 'theme', group: 'App', label: 'Light / dark', keys: [] },
];

// ───── combos
const MODS = ['Mod', 'Alt', 'Shift'];
const NAMED = { esc: 'Escape', escape: 'Escape', del: 'Delete', delete: 'Delete', backspace: 'Backspace', enter: 'Enter', return: 'Enter', tab: 'Tab', space: 'Space', ' ': 'Space', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert' };
const IGNORE_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Unidentified', 'CapsLock', 'OS', 'Process']);

/** Parse a combo string into { mods:Set, key }, or null. Accepts any case ("ctrl+z", "cmd+shift+z"). */
export function parseCombo(c) {
  if (typeof c !== 'string' || !c.trim()) return null;
  const mods = new Set(); let rest = c.trim();
  for (;;) {
    const m = /^(mod|ctrl|control|cmd|command|meta|alt|option|shift)\+(.+)$/i.exec(rest); if (!m) break;
    const n = m[1].toLowerCase(); mods.add(n === 'alt' || n === 'option' ? 'Alt' : n === 'shift' ? 'Shift' : 'Mod'); rest = m[2];
  }
  let key;
  if (NAMED[rest.toLowerCase()]) key = NAMED[rest.toLowerCase()];
  else if (/^f([1-9]|1[0-2])$/i.test(rest)) key = rest.toUpperCase();
  else if ([...rest].length === 1) key = rest.toUpperCase();
  else return null;
  return { mods, key };
}
const isSymbol = (key) => [...key].length === 1 && !/^[A-Z0-9]$/.test(key);
/** Canonical string for a parsed combo. A printable symbol drops Shift (it is already in the character). */
export function canon(p) {
  if (!p) return null;
  const mods = MODS.filter((m) => p.mods.has(m) && !(m === 'Shift' && isSymbol(p.key)));
  return [...mods, p.key].join('+');
}
export const normalize = (c) => canon(parseCombo(c));
/** The canonical combo a keydown event stands for, or null for a bare modifier press. */
export function eventCombo(e) {
  let key = e.key; if (!key || IGNORE_KEYS.has(key)) return null;
  if (e.altKey && /^Key[A-Z]$/.test(e.code || '')) key = e.code.slice(3); // Option on a Mac types symbols: use the physical key
  else if (e.altKey && /^Digit\d$/.test(e.code || '')) key = e.code.slice(5);
  if (key === ' ') key = 'Space';
  if (key.length === 1) key = key.toUpperCase();
  const mods = new Set(); if (e.ctrlKey || e.metaKey) mods.add('Mod'); if (e.altKey) mods.add('Alt'); if (e.shiftKey) mods.add('Shift');
  return canon({ mods, key });
}

// Combos the browser or the system keeps (closing the tab, reloading...), plus keys the page needs for focus and buttons.
const RESERVED = new Set(['Mod+W', 'Mod+T', 'Mod+N', 'Mod+Q', 'Mod+R', 'Mod+L', 'Mod+P', 'Mod+Shift+W', 'Mod+Shift+T', 'Mod+Shift+N', 'Mod+Shift+R', 'Mod+Shift+Q', 'Mod+Tab', 'Mod+Shift+Tab', 'Mod+Alt+I', 'Mod+Shift+I', 'Mod+Shift+J', 'Mod+Shift+Delete', 'Alt+F4', 'Alt+ArrowLeft', 'Alt+ArrowRight', 'Alt+Home', 'F1', 'F3', 'F5', 'F6', 'F7', 'F10', 'F11', 'F12', 'Mod+F5', 'Mod+Shift+F5', 'Tab', 'Shift+Tab', 'Enter', 'Space', 'Mod+Enter', 'Escape']);
/** A plain reason a combo cannot be used, or '' when it can. */
export function reservedReason(combo) {
  const p = parseCombo(combo); if (!p) return 'That is not a key combination.';
  const c = canon(p), shown = c.replace(/Mod/, 'Ctrl');
  if (c === 'Escape') return 'Esc is kept to cancel. Pick another.';
  if (c === 'Tab' || c === 'Shift+Tab' || c === 'Enter' || c === 'Space') return `${shown} is needed to move around and press buttons. Pick another.`;
  if (RESERVED.has(c) || (p.mods.has('Mod') && /^[1-9]$/.test(p.key) && !p.mods.has('Alt') && !p.mods.has('Shift'))) return `${shown} belongs to the browser. Pick another.`;
  return '';
}

// ───── display (never used to match, only to show)
const KEYNAME = { Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn' };
/** Key cap labels for a combo: ['Ctrl','Shift','Z'] or ['⌘','⇧','Z']. */
export function comboParts(c, mac = isMac()) {
  const p = parseCombo(c); if (!p) return [String(c)];
  const out = [];
  if (p.mods.has('Mod')) out.push(mac ? '⌘' : 'Ctrl');
  if (p.mods.has('Alt')) out.push(mac ? '⌥' : 'Alt');
  if (p.mods.has('Shift') && !isSymbol(p.key)) out.push(mac ? '⇧' : 'Shift');
  out.push(KEYNAME[p.key] || p.key); return out;
}
export const comboText = (c, mac = isMac()) => { const a = comboParts(c, mac); return mac ? a.join('') : a.join('+'); };
/** For fixed rows ("mod+click"): swaps mod+ for the platform's key. */
export const fmtKeys = (k, mod = MOD()) => String(k).replace(/mod\+/g, mod);

// ───── the keymap
const KEY = 'forge.keys';
export function createKeymap({ storage = (() => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (_) { return null; } })(), commands = COMMANDS, mac } = {}) {
  const cmds = new Map(commands.map((c) => [c.id, c]));
  const defaults = (c) => (c.fixed ? [] : (c.keys || []).map(normalize).filter(Boolean));
  let over = {}; // id -> [combo], only for commands the person changed
  const subs = new Set(); const handlers = {}; let capturing = false;
  const read = () => { try { const o = JSON.parse(storage && storage.getItem(KEY)); return o && typeof o === 'object' ? o : {}; } catch (_) { return {}; } };
  const write = () => { try { storage && storage.setItem(KEY, JSON.stringify(over)); } catch (_) { /* private mode: bindings last for this visit */ } };
  const bindings = (id) => { const c = cmds.get(id); if (!c || c.fixed) return []; return over[id] ? over[id] : defaults(c); };
  const clean = (o) => { const r = {}; for (const [id, v] of Object.entries(o || {})) { const c = cmds.get(id); if (!c || c.fixed || !Array.isArray(v)) continue; r[id] = [...new Set(v.map(normalize).filter((x) => x && !reservedReason(x)))]; } return r; };
  // a stored value edited by hand must not leave two commands on one combo: the first command in registry order keeps it
  const dedupe = () => { const seen = new Set(); for (const c of cmds.values()) { if (c.fixed) continue; const all = bindings(c.id), keep = all.filter((x) => !seen.has(x)); keep.forEach((x) => seen.add(x)); if (keep.length !== all.length) over[c.id] = keep; } };
  const load = () => { over = clean(read()); dedupe(); };
  const emit = () => subs.forEach((f) => { try { f(); } catch (_) { /* a listener must not break key handling */ } });
  const owner = (combo, except) => { for (const c of cmds.values()) if (!c.fixed && c.id !== except && bindings(c.id).includes(combo)) return c; return null; };
  const api = {
    commands: [...cmds.values()],
    get: (id) => cmds.get(id),
    bindings,
    isDefault: (id) => { const c = cmds.get(id); return !c || c.fixed || !over[id] || JSON.stringify(over[id]) === JSON.stringify(defaults(c)); },
    anyChanged: () => [...cmds.keys()].some((id) => !api.isDefault(id)),
    /** { ok, combo } | { error } (reserved or malformed) | { conflict: command, combo } when another command holds the combo. */
    check(id, combo) {
      const n = normalize(combo); if (!n) return { error: 'That is not a key combination.' };
      const why = reservedReason(n); if (why) return { error: why };
      const o = owner(n, id); return o ? { conflict: o, combo: n } : { ok: true, combo: n };
    },
    /** Make combo the one binding of id (null clears it). A conflict is refused unless replace is true: the other command then loses the combo. */
    set(id, combo, { replace = false } = {}) {
      const c = cmds.get(id); if (!c || c.fixed) return { error: 'That one is fixed.' };
      if (combo == null) { over[id] = []; write(); emit(); return { ok: true }; }
      const r = api.check(id, combo); if (!r.ok && !(r.conflict && replace)) return r;
      if (r.conflict) over[r.conflict.id] = bindings(r.conflict.id).filter((x) => x !== r.combo);
      over[id] = [r.combo]; write(); emit(); return { ok: true, combo: r.combo, replaced: r.conflict ? r.conflict.id : null };
    },
    /** Back to the default. A default combo another row has taken since moves off that row, so two never fire together. */
    reset(id) {
      delete over[id];
      const c = cmds.get(id); if (c) for (const b of defaults(c)) { const o = owner(b, id); if (o) over[o.id] = bindings(o.id).filter((x) => x !== b); }
      write(); emit();
    },
    resetAll() { over = {}; write(); emit(); },
    /** The command id a keydown stands for, or null. */
    match(e) { const k = eventCombo(e); if (!k) return null; const o = owner(k); return o ? o.id : null; },
    lookup(combo) { const o = owner(normalize(combo)); return o ? o.id : null; },
    /** Register handlers by command id: handle({ undo: () => ... }). A handler returns false when it did nothing. */
    handle(map) { Object.assign(handlers, map); },
    run(id, e) { const f = handlers[id]; return f ? f(e) !== false : false; },
    get capturing() { return capturing; },
    set capturing(v) { capturing = !!v; },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    // display
    label(id, mac2 = mac) { const c = cmds.get(id); if (!c) return ''; if (c.fixed) return fmtKeys(c.keys, mac2 == null ? MOD() : mac2 ? '⌘' : 'Ctrl+'); const b = bindings(id); return b.length ? comboText(b[0], mac2) : ''; },
    parts(id, mac2 = mac) { return bindings(id).map((b) => comboParts(b, mac2)); },
    // files
    exportJSON() { return JSON.stringify({ format: 'alloy-forge-keys', version: 1, keys: Object.fromEntries([...cmds.keys()].filter((id) => !api.isDefault(id)).map((id) => [id, bindings(id)])) }, null, 2); },
    /** Replace the changes with those in a file. Nothing changes if any part is wrong. */
    importJSON(text) {
      let o; try { o = JSON.parse(text); } catch (_) { return { error: 'That file is not JSON.' }; }
      if (!o || o.format !== 'alloy-forge-keys' || !o.keys || typeof o.keys !== 'object' || Array.isArray(o.keys)) return { error: 'That is not a Forge keys file.' };
      const next = {};
      for (const [id, v] of Object.entries(o.keys)) {
        const c = cmds.get(id); if (!c || c.fixed) return { error: `Unknown command: ${String(id).slice(0, 30)}.` };
        if (!Array.isArray(v)) return { error: `${c.label}: keys must be a list.` };
        const a = [];
        for (const x of v) { const n = normalize(x); if (!n) return { error: `${c.label}: "${String(x).slice(0, 20)}" is not a key.` }; const why = reservedReason(n); if (why) return { error: `${c.label}: ${why}` }; a.push(n); }
        next[id] = [...new Set(a)];
      }
      const prev = over; over = next;
      const seen = new Map();
      for (const c of cmds.values()) for (const b of bindings(c.id)) { if (seen.has(b)) { over = prev; return { error: `${comboText(b, false)} is on both ${seen.get(b)} and ${c.label}.` }; } seen.set(b, c.label); }
      write(); emit(); return { ok: true, count: Object.keys(next).length };
    },
    reload() { load(); emit(); },
  };
  load();
  return api;
}

// ───── the app's keymap, and the helpers tooltips use
export const keymap = createKeymap();
/** The shortcut for a command as text ("M", "Ctrl+Z", "" when unbound). Tooltips use it, so they follow a rebind. */
export const keyLabel = (id) => keymap.label(id);
export const keyFor = keyLabel;
// "Undo Move Lid (Ctrl+Z)": a name, then its shortcut when it has one.
export const tipText = (label, id) => { const k = id ? keyLabel(id) : ''; return k ? `${label} (${k})` : label; };
export const SHORTCUTS = COMMANDS;
