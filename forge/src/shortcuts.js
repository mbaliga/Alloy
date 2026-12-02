// One table of keyboard shortcuts: it drives every tooltip and the "?" sheet, so they cannot drift apart.
export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
export const MOD = () => (isMac() ? '⌘' : 'Ctrl+');
export const SHORTCUTS = [
  { id: 'undo', group: 'Edit', label: 'Undo', keys: 'mod+Z' }, { id: 'redo', group: 'Edit', label: 'Redo', keys: 'mod+Shift+Z' },
  { id: 'dup', group: 'Edit', label: 'Duplicate', keys: 'mod+D' }, { id: 'copy', group: 'Edit', label: 'Copy', keys: 'mod+C' }, { id: 'paste', group: 'Edit', label: 'Paste', keys: 'mod+V' },
  { id: 'del', group: 'Edit', label: 'Delete', keys: 'Delete' },
  { id: 'move', group: 'Selection', label: 'Move', keys: 'G' }, { id: 'rotate', group: 'Selection', label: 'Rotate', keys: 'R' },
  { id: 'hide', group: 'Selection', label: 'Hide / show', keys: 'H' }, { id: 'lock', group: 'Selection', label: 'Lock / unlock', keys: 'L' },
  { id: 'solo', group: 'Selection', label: 'Isolate body', keys: 'I' }, { id: 'frame', group: 'Selection', label: 'Frame selection', keys: 'F' },
  { id: 'deselect', group: 'Selection', label: 'Deselect', keys: 'Esc' },
  { id: 'reorder', group: 'Layers', label: 'Move row up / down in history', keys: 'Alt+↑ / Alt+↓' },
  { id: 'rename', group: 'Layers', label: 'Rename', keys: 'Double-click / F2' },
  { id: 'multi', group: 'Layers', label: 'Add to selection / range', keys: 'mod+click / Shift+click' },
  { id: 'v-iso', group: 'View', label: 'Iso', keys: '1' }, { id: 'v-top', group: 'View', label: 'Top', keys: '2' }, { id: 'v-bottom', group: 'View', label: 'Bottom', keys: '3' },
  { id: 'v-front', group: 'View', label: 'Front', keys: '4' }, { id: 'v-back', group: 'View', label: 'Back', keys: '5' }, { id: 'v-left', group: 'View', label: 'Left', keys: '6' },
  { id: 'v-right', group: 'View', label: 'Right', keys: '7' }, { id: 'fit', group: 'View', label: 'Fit all', keys: 'F' },
  { id: 'proj', group: 'View', label: 'Perspective / orthographic', keys: 'P' }, { id: 'section', group: 'View', label: 'Section on / off', keys: 'S' },
  { id: 'm-orbit', group: 'Modes', label: 'Select mode', keys: 'V' }, { id: 'm-pick', group: 'Modes', label: 'Pick mode', keys: 'K' }, { id: 'm-measure', group: 'Modes', label: 'Measure mode', keys: 'M' },
  { id: 'overlays', group: 'View', label: 'Overlays sheet', keys: 'O' },
  { id: 'shortcuts', group: 'Help', label: 'This sheet', keys: '?' },
];
export const fmtKeys = (k, mod = MOD()) => String(k).replace(/mod\+/g, mod);
export const keyFor = (id) => { const s = SHORTCUTS.find((x) => x.id === id); return s ? fmtKeys(s.keys) : ''; };
// "Undo Move Lid (Ctrl+Z)": a name, then its shortcut when it has one.
export const tipText = (label, id) => { const k = id ? keyFor(id) : ''; return k ? `${label} (${k})` : label; };
