// Everything Draft can do to the selection or the view, in ONE list (the same rule as Alloy Build's src/actions.js): the menu at the
// cursor (right-click, or press and hold), the row of choices beside the selection, the keyboard and the list of shortcuts (?) are
// all read from here, so a new action shows up in all four. No other code adds key handlers for actions.
//
// An action is { id, label, key (shown, and matched by keyOf), row (the icon it has in the row beside the selection, where inRow(c) allows it),
// when(c), run(c) }. `native` ones
// (copy, cut, paste) are left to the browser's own clipboard events, so they work with every keyboard and ask for no permission.
// `c` is the context main.js passes: the page, the selection and the functions that make changes.

/** The key text for an event, in the same form as `key` below ("Ctrl+D", "Shift+2", "Delete", "V"). */
export function keyOf(e) {
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key, parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl'); if (e.altKey) parts.push('Alt');
  const shifted = e.shiftKey && (e.key.length > 1 || /[A-Z0-9]/i.test(e.key) || /^(Digit|Key)/.test(e.code));
  if (shifted) parts.push('Shift');
  const base = /^Digit\d$/.test(e.code) && (e.shiftKey || e.altKey) ? e.code.slice(5) : /^Key[A-Z]$/.test(e.code) && e.altKey ? e.code.slice(3) : k === ' ' ? 'Space' : k === 'Backspace' ? 'Delete' : k; // Alt+letter types another letter on a Mac: read the key itself
  parts.push(base); return parts.join('+');
}

/** A key as this computer writes it: the symbols of a Mac, the words of anything else. */
export const keyWords = (key, mac) => (mac ? key.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : key);

/** What an action works on, said when something else is picked. */
const NEEDS = {
  Align: 'Pick two or more layers to line up.', 'spread-x': 'Pick three or more layers to space out.', 'spread-y': 'Pick three or more layers to space out.', group: 'Pick two or more layers to group.',
  dimension: 'Use the Dimension tool (D) and tap what to measure.', ungroup: 'Pick a group to ungroup.', edit: 'Pick one path or one text to edit.', offset: 'Pick one shape to offset.', join: 'Pick open paths that meet to join them.', apart: 'Pick one shape with holes to take apart.', fillet: 'Edit a path and pick the corner to round first.',
  'con-h': 'Pick lines, or a side of a path, to make level.', 'con-v': 'Pick lines, or a side of a path, to make upright.', 'con-par': 'Pick two lines to make parallel.', 'con-perp': 'Pick two lines to make square to each other.', 'con-eq': 'Pick two lines or two circles to make equal.', 'con-tan': 'Pick a circle, and a line or a circle it should touch.', 'con-conc': 'Pick two ellipses to share a centre.', 'con-join': 'Pick two open paths to join at their nearest ends.', 'con-clear': 'No constraint holds this.',
};
/** Why an action does nothing for what is picked, in words, or null when there is nothing to say. */
export function whyNot(a, c) {
  if (!a || a.native || !c.sel.length || ['Tools', 'File', 'Select', 'View', 'Page', 'Layer'].includes(a.group)) return null; const no = c.nodes.find((n) => c.locked(n.id)); if (no) return `${no.name} is locked. Unlock it first.`;
  if (['union', 'subtract', 'intersect', 'exclude'].includes(a.id)) { const odd = c.nodes.find((n) => !['rect', 'ellipse', 'path'].includes(n.type)); return odd ? `${odd.name} cannot be combined: only rectangles, ellipses and paths can.` : 'Pick two or more shapes to combine.'; } return NEEDS[a.id] || NEEDS[a.group] || null;
}
export function makeActions() {
  const one = (c) => c.sel.length === 1, any = (c) => c.sel.length > 0;
  const many = (c) => c.sel.length > 1 || c.nodes[0].type === 'group', styled = (n) => n.type !== 'group' || (n.children || []).some(styled), boxy = (n) => n.type === 'rect' || n.type === 'ellipse';
  const unlocked = (c) => any(c) && c.nodes.every((n) => !c.locked(n.id));
  const shapes = (c) => c.sel.length > 1 && unlocked(c) && c.nodes.every((n) => ['rect', 'ellipse', 'path'].includes(n.type));
  const alignable = (c) => unlocked(c) && (c.sel.length > 1 || c.inFrame());
  return [
    { id: 'tool-select', label: 'Select', key: 'V', group: 'Tools', when: () => true, run: (c) => c.setTool('select') },
    { id: 'tool-frame', label: 'Frame', key: 'F', group: 'Tools', when: () => true, run: (c) => c.setTool('frame') },
    { id: 'tool-rect', label: 'Rectangle', key: 'R', group: 'Tools', when: () => true, run: (c) => c.setTool('rect') },
    { id: 'tool-ellipse', label: 'Ellipse', key: 'O', group: 'Tools', when: () => true, run: (c) => c.setTool('ellipse') },
    { id: 'tool-line', label: 'Line', key: 'L', group: 'Tools', when: () => true, run: (c) => c.setTool('line') },
    { id: 'tool-pen', label: 'Pen', key: 'P', group: 'Tools', when: () => true, run: (c) => c.setTool('pen') },
    { id: 'tool-pencil', label: 'Pencil', key: 'Shift+P', group: 'Tools', when: () => true, run: (c) => c.setTool('pencil') },
    { id: 'tool-text', label: 'Text', key: 'T', group: 'Tools', when: () => true, run: (c) => c.setTool('text') },
    { id: 'tool-trim', label: 'Trim (tap the part of a line to cut away)', key: 'Shift+T', group: 'Tools', when: () => true, run: (c) => c.setTool('trim', true) },
    { id: 'tool-dim', label: 'Dimension (tap one thing, then another)', key: 'D', group: 'Tools', when: () => true, run: (c) => c.setTool('dim') },
    { id: 'tool-hand', label: 'Hand (pan)', key: 'H', group: 'Tools', when: () => true, run: (c) => c.setTool('hand') },
    { id: 'new', label: 'New drawing', key: 'Ctrl+Alt+N', group: 'File', when: () => true, run: (c) => c.newDrawing() },
    { id: 'open', label: 'Open or bring in a file', key: 'Ctrl+O', group: 'File', when: () => true, run: (c) => c.openFile() },
    { id: 'save', label: 'Save on this device', key: 'Ctrl+S', group: 'File', when: () => true, run: (c) => c.saveHere() },
    { id: 'save-copy', label: 'Save a copy as a file', key: 'Ctrl+Shift+S', group: 'File', when: () => true, run: (c) => c.saveCopy() },
    { id: 'export', label: 'Export', key: 'Ctrl+Alt+E', group: 'File', when: () => true, run: (c) => c.exportSheet() },
    { id: 'print', label: 'Print, by way of a PDF at true size', key: 'Ctrl+P', group: 'File', when: () => true, run: (c) => c.print() },
    { id: 'size', label: 'Position and size', key: 'Enter', group: 'Edit', row: 'size', when: any, run: (c) => c.openBox() },
    { id: 'style', label: 'Fill and stroke', key: 'Ctrl+Shift+F', group: 'Edit', row: 'drop', inRow: many, when: (c) => unlocked(c) && c.nodes.some(styled), run: (c) => c.openBox('fill') },
    { id: 'edit', label: 'Edit points or text', key: 'Ctrl+Shift+E', group: 'Edit', row: 'points', when: (c) => one(c) && ['path', 'text'].includes(c.nodes[0].type) && unlocked(c), run: (c) => c.edit() },
    { id: 'offset', label: 'Offset copy', key: 'Ctrl+Alt+O', group: 'Shape', when: (c) => one(c) && ['rect', 'ellipse', 'path'].includes(c.nodes[0].type) && unlocked(c), run: (c) => c.openBox('off') },
    { id: 'to-path', label: 'Turn into a path', key: 'Ctrl+Alt+B', group: 'Shape', when: (c) => unlocked(c) && c.nodes.some(boxy), run: (c) => c.toPath() },
    { id: 'fillet', label: 'Round this corner', key: 'Ctrl+Alt+F', group: 'Shape', row: 'round', when: (c) => c.anchor() !== null, run: (c) => c.openBox('fil') },
    { id: 'copy', label: 'Copy', key: 'Ctrl+C', group: 'Edit', native: true, when: any, run: (c) => c.copy() },
    { id: 'cut', label: 'Cut', key: 'Ctrl+X', group: 'Edit', native: true, when: unlocked, run: (c) => c.cut() },
    { id: 'paste', label: 'Paste', key: 'Ctrl+V', group: 'Edit', native: true, when: (c) => c.canPaste(), run: (c) => c.paste() },
    { id: 'duplicate', label: 'Duplicate', key: 'Ctrl+D', group: 'Edit', row: 'copy', when: unlocked, run: (c) => c.duplicate() },
    { id: 'group', label: 'Group', key: 'Ctrl+G', group: 'Edit', row: 'group', when: (c) => c.sel.length > 1 && unlocked(c), run: (c) => c.group() },
    { id: 'ungroup', label: 'Ungroup', key: 'Ctrl+Shift+G', group: 'Edit', row: 'ungroup', inRow: (c) => c.nodes.every((n) => n.type === 'group'), when: (c) => unlocked(c) && c.nodes.some((n) => n.type === 'group'), run: (c) => c.ungroup() },
    { id: 'turn-left', label: 'Turn a quarter left', key: 'Ctrl+Alt+Shift+R', group: 'Turn', when: unlocked, run: (c) => c.turnBy(90) },
    { id: 'turn-right', label: 'Turn a quarter right', key: 'Ctrl+Alt+R', group: 'Turn', when: unlocked, run: (c) => c.turnBy(-90) },
    { id: 'mirror-x', label: 'Mirror left to right', key: 'Ctrl+Alt+M', group: 'Turn', when: unlocked, run: (c) => c.mirror('x') },
    { id: 'mirror-y', label: 'Mirror top to bottom', key: 'Ctrl+Alt+Shift+M', group: 'Turn', when: unlocked, run: (c) => c.mirror('y') },
    { id: 'landscape', label: 'Swap width and height', key: 'Shift+R', group: 'Shape', row: 'swap', when: (c) => one(c) && c.nodes[0].type === 'frame' && unlocked(c), run: (c) => c.turn() },
    { id: 'grids', label: 'Layout grid', key: 'Ctrl+Alt+G', group: 'Shape', when: (c) => one(c) && c.nodes[0].type === 'frame' && unlocked(c), run: (c) => c.openBox('grids') },
    { id: 'front', label: 'Bring to front', key: 'Ctrl+]', group: 'Arrange', when: unlocked, run: (c) => c.restack('front') },
    { id: 'back', label: 'Send to back', key: 'Ctrl+[', group: 'Arrange', when: unlocked, run: (c) => c.restack('back') },
    { id: 'lock', label: 'Lock', key: 'Ctrl+Shift+L', group: 'Layer', when: (c) => any(c) && c.nodes.some((n) => !n.locked), run: (c) => c.lock(true) },
    { id: 'unlock', label: 'Unlock', key: 'Ctrl+Shift+L', group: 'Layer', row: 'open', when: (c) => any(c) && c.nodes.every((n) => n.locked), run: (c) => c.lock(false) },
    { id: 'hide', label: 'Hide', key: 'Ctrl+Shift+H', group: 'Layer', when: any, run: (c) => c.hide() },
    { id: 'dimension', label: 'Dimension', key: 'Shift+D', group: 'Constrain', row: 'dim', when: (c) => !!c.con('dims'), run: (c) => c.constrain('dims') },
    { id: 'con-h', label: 'Make level', key: 'Shift+H', group: 'Constrain', when: (c) => !!c.con('horizontal'), run: (c) => c.constrain('horizontal') },
    { id: 'con-v', label: 'Make upright', key: 'Shift+V', group: 'Constrain', when: (c) => !!c.con('vertical'), run: (c) => c.constrain('vertical') },
    { id: 'con-par', label: 'Make parallel', key: 'Shift+L', group: 'Constrain', when: (c) => !!c.con('parallel'), run: (c) => c.constrain('parallel') },
    { id: 'con-perp', label: 'Make square to each other', key: 'Shift+K', group: 'Constrain', when: (c) => !!c.con('perpendicular'), run: (c) => c.constrain('perpendicular') },
    { id: 'con-eq', label: 'Make equal', key: 'Shift+E', group: 'Constrain', when: (c) => !!c.con('equal'), run: (c) => c.constrain('equal') },
    { id: 'con-tan', label: 'Make them touch', key: 'Shift+G', group: 'Constrain', when: (c) => !!c.con('tangent'), run: (c) => c.constrain('tangent') },
    { id: 'con-conc', label: 'Share a centre', key: 'Shift+C', group: 'Constrain', when: (c) => !!c.con('concentric'), run: (c) => c.constrain('concentric') },
    { id: 'con-join', label: 'Join the nearest ends', key: 'Shift+J', group: 'Constrain', when: (c) => !!c.con('join'), run: (c) => c.constrain('join') },
    { id: 'con-fix', label: 'Fix in place', key: 'Shift+F', group: 'Constrain', when: (c) => !!c.con('fix'), run: (c) => c.constrain('fix') },
    { id: 'con-clear', label: 'Remove constraints', key: 'Shift+Delete', group: 'Constrain', danger: true, when: (c) => !!c.con('clear'), run: (c) => c.constrain('clear') },
    { id: 'union', label: 'Union', key: 'Ctrl+Alt+U', group: 'Combine', row: 'union', when: (c) => shapes(c), run: (c) => c.combine('union') },
    { id: 'subtract', label: 'Subtract', key: 'Ctrl+Alt+S', group: 'Combine', when: (c) => shapes(c), run: (c) => c.combine('subtract') },
    { id: 'intersect', label: 'Intersect', key: 'Ctrl+Alt+I', group: 'Combine', when: (c) => shapes(c), run: (c) => c.combine('intersect') },
    { id: 'exclude', label: 'Exclude', key: 'Ctrl+Alt+X', group: 'Combine', when: (c) => shapes(c), run: (c) => c.combine('exclude') },
    { id: 'join', label: 'Join into one outline', key: 'Ctrl+J', group: 'Combine', when: (c) => { const open = c.nodes.filter((n) => n.type === 'path' && !n.closed); return unlocked(c) && (open.length > 1 || (open.length === 1 && open[0].anchors.length > 2)); }, run: (c) => c.join() },
    { id: 'apart', label: 'Take apart', key: 'Ctrl+Alt+A', group: 'Combine', when: (c) => one(c) && c.nodes[0].type === 'path' && !!c.nodes[0].rings && unlocked(c), run: (c) => c.apart() },
    { id: 'align-left', label: 'Align left', key: 'Alt+A', group: 'Align', when: (c) => alignable(c), run: (c) => c.align('left') },
    { id: 'align-hcenter', label: 'Align centres across', key: 'Alt+H', group: 'Align', when: (c) => alignable(c), run: (c) => c.align('hcenter') },
    { id: 'align-right', label: 'Align right', key: 'Alt+D', group: 'Align', when: (c) => alignable(c), run: (c) => c.align('right') },
    { id: 'align-top', label: 'Align top', key: 'Alt+W', group: 'Align', when: (c) => alignable(c), run: (c) => c.align('top') },
    { id: 'align-vcenter', label: 'Align middles', key: 'Alt+V', group: 'Align', when: (c) => alignable(c), run: (c) => c.align('vcenter') },
    { id: 'align-bottom', label: 'Align bottom', key: 'Alt+S', group: 'Align', when: (c) => alignable(c), run: (c) => c.align('bottom') },
    { id: 'spread-x', label: 'Space evenly across', key: 'Alt+Shift+H', group: 'Align', when: (c) => c.sel.length > 2 && unlocked(c), run: (c) => c.distribute('x') },
    { id: 'spread-y', label: 'Space evenly down', key: 'Alt+Shift+V', group: 'Align', when: (c) => c.sel.length > 2 && unlocked(c), run: (c) => c.distribute('y') },
    { id: 'select-all', label: 'Select all', key: 'Ctrl+A', group: 'Select', when: (c) => c.list().length > 0, run: (c) => c.selectAll() },
    { id: 'several', label: 'Pick several', key: 'Shift+S', group: 'Select', row: 'several', inRow: (c) => c.touch && !c.several, when: (c) => c.list().length > 1, run: (c) => c.pickSeveral() },
    { id: 'enter', label: 'Go inside', key: 'Ctrl+Enter', group: 'Select', when: (c) => one(c) && (c.nodes[0].children || []).length > 0, run: (c) => c.enter() },
    { id: 'page-add', label: 'Add a page', key: 'Ctrl+Alt+P', group: 'Page', when: () => true, run: (c) => c.addPage() },
    { id: 'page-rename', label: 'Rename this page', key: 'Ctrl+Alt+Shift+P', group: 'Page', when: () => true, run: (c) => c.renamePage() },
    { id: 'page-delete', label: 'Delete this page', key: 'Ctrl+Shift+Delete', group: 'Page', danger: true, when: (c) => c.pages() > 1, run: (c) => c.deletePage() },
    { id: 'zoom-sel', label: 'Zoom to selection', key: 'Shift+2', group: 'View', when: any, run: (c) => c.zoomSel() },
    { id: 'zoom-fit', label: 'Zoom to fit', key: 'Shift+1', group: 'View', when: () => true, run: (c) => c.zoomFit() },
    { id: 'zoom-100', label: 'Zoom to 100%', key: 'Shift+0', group: 'View', when: () => true, run: (c) => c.zoom100() },
    { id: 'layers', label: 'Layers panel', key: 'Alt+1', group: 'View', when: () => true, run: (c) => c.toggleLayers() },
    { id: 'params', label: 'Parameters', key: 'Alt+2', group: 'View', when: () => true, run: (c) => c.toggleParams() },
    { id: 'ask', label: 'Ask for a change', key: '/', group: 'View', when: () => true, run: (c) => c.toggleAsk() },
    { id: 'delete', label: 'Delete', key: 'Delete', group: 'Edit', row: 'bin', danger: true, when: unlocked, run: (c) => c.remove() },
    { id: 'keys', label: 'Keyboard shortcuts', key: '?', group: 'View', when: () => true, run: (c) => c.showKeys() },
  ];
}
