// Names people type, as names Git allows, and back. "Courtyard, lower roof" is the branch courtyard-lower-roof and reads "Courtyard lower roof".
export const HEAD = 'refs/heads/', TAG = 'refs/tags/';
export function slug(s) { const t = String(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, ''); return t || 'untitled'; }
export const label = (ref) => { const s = ref.replace(/^refs\/(heads|tags|remotes\/[^/]+)\//, '').replace(/-/g, ' ').trim(); return s.slice(0, 1).toUpperCase() + s.slice(1); };
export function free(name, taken) { let n = name; for (let i = 2; taken.has(n); i++) n = `${name}-${i}`; return n; }
