// A file name made from a name a person gave: letters and digits of every script stay ("Gehäuse für Zoë", "电池盒"), what a file system or a share sheet trips over becomes "_".
export function fileName(name, fallback = 'part') {
  const t = [...String(name ?? '').normalize('NFC').replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '_')].slice(0, 80).join('');
  if (!/[\p{L}\p{N}]/u.test(t)) return fallback; // nothing but signs
  return /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(t) ? `${t}_` : t; // names Windows keeps for itself
}

/**
 * An id of plain letters, digits and "-" for something a person named, that nothing else has: `taken(id)` says whether another thing holds it. Two names in a script such an id cannot
 * hold ("电池", "屏幕") get two ids, not one.
 */
export function idFor(name, taken = () => false, fallback = 'item', max = 40) {
  const base = String(name ?? '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max) || fallback; let id = base;
  for (let n = 2; taken(id); n++) id = `${base.slice(0, max - 4)}-${n}`;
  return id;
}
/** What the keep-out made from a part is called: the part's name without the marks a name may not have. Two that come out the same are numbered (pcb-tags.js). */
export const keepOutName = (name, i) => String(name || '').replace(/[^\w -]+/g, '').trim().slice(0, 64) || `part ${i}`;
