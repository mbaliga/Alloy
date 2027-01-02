// The names a history is saved under. They are in every repository people have, so they stay as they are.
/** What makes a Git repository one of these histories (FORMAT.md): this file says which app's files it holds, and this line in a commit how the version came about. */
export const MARK = 'made-with.json', KIND = 'Version-Kind', KINDS = ['version', 'auto', 'ai', 'restore', 'merge', 'start', 'clone'];

// Names people type, as names Git allows, and back. "Night version, no boat" is the branch night-version-no-boat and reads "Night version no boat".
export const HEAD = 'refs/heads/', TAG = 'refs/tags/';
export function slug(s) { const t = String(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, ''); return t || 'untitled'; }
export const label = (ref) => { const s = ref.replace(/^refs\/(heads|tags|remotes\/[^/]+)\//, '').replace(/-/g, ' ').trim(); return s.slice(0, 1).toUpperCase() + s.slice(1); };
/** What a branch is called: as it was typed, where this browser knows that, or as its Git name reads. rec: the record of a design. */
export const called = (rec, ref) => rec.names?.[ref] || label(ref);
/** Keeps the name as typed beside the Git name of a branch, where the two read differently. */
export function keepName(rec, ref, name) {
  const t = String(name).replace(/\s+/g, ' ').trim().slice(0, 80).trim(), full = t + ref.slice(HEAD.length + slug(t).length).replace(/^-/, ' '), { [ref]: _was, ...names } = rec.names || {}; if (t && full !== label(ref)) names[ref] = full;
  if (Object.keys(names).length) rec.names = names; else delete rec.names;
}
export function free(name, taken) { let n = name; for (let i = 2; taken.has(n); i++) n = `${name}-${i}`; return n; }
