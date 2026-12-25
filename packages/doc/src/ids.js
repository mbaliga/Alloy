// Ids that stay unique across branches, and the short marks people read.
// An id is permanent and random (80 bits), so two branches that each add an element never make the same id, and deleting one and adding
// another never reuses it. A mark ("n16") is only for people: it comes from a counter kept in the document that never goes back, so it is
// not reused on one line of work either; two branches may hand out the same mark, which is harmless because the id is the identity.

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'; // Crockford's base 32 in lower case: no i, l, o or u to misread
const ID = /^(?:[a-z][a-z0-9]{0,7}_)?[0-9a-hjkmnp-tv-z]{16}$/;
const MARK = /^([a-z]{1,8})([1-9][0-9]*)$/;

/** n random bytes from the platform (browser or Node 20+). Nothing is sent anywhere. */
export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** A new permanent id: 16 characters of base 32, with an optional lower-case prefix ("w_3k9q..."). `random` is for tests. */
export function newId(prefix = '', random = randomBytes) {
  if (prefix && !/^[a-z][a-z0-9]{0,7}$/.test(prefix)) throw new Error(`An id prefix is up to 8 lower-case letters or digits, starting with a letter (not "${prefix}").`);
  const b = random(10);
  let bits = 0, acc = 0, out = '';
  for (const x of b) { acc = (acc << 8) | x; bits += 8; while (bits >= 5) { bits -= 5; out += ALPHABET[(acc >> bits) & 31]; } acc &= (1 << bits) - 1; }
  return prefix ? `${prefix}_${out}` : out;
}
/** True for a string newId could have made. */
export const isId = (s) => typeof s === 'string' && ID.test(s);

/** The next visible mark for a prefix from a counter object ({ n: 16 } gives "n17"), and the counters after it. Never changes its input. */
export function nextMark(counters, prefix) {
  if (!/^[a-z]{1,8}$/.test(prefix)) throw new Error(`A mark prefix is up to 8 lower-case letters (not "${prefix}").`);
  const n = ((counters && counters[prefix]) | 0) + 1;
  return [prefix + n, { ...(counters || {}), [prefix]: n }];
}
/** Counters that continue after every mark in a list (for a file made before marks were counted): ["n3", "n16", "w2"] gives { n: 16, w: 2 }. */
export function seedMarks(marks, counters = {}) {
  const out = { ...counters };
  for (const m of marks) { const r = MARK.exec(String(m)); if (r) out[r[1]] = Math.max(out[r[1]] | 0, Number(r[2])); }
  return out;
}
