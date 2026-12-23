// Licence keys (milestone L-2, docs/BUILD_PLAN.md): offline, signed licence files for the Student, Personal, Commercial and White-label
// editions, the trial and the export gate. Pure: no DOM, no storage of its own (the caller passes a { get, set } store) and no network.
// Nothing in this file calls fetch, XMLHttpRequest, WebSocket, EventSource or sendBeacon, and test_licence.mjs asserts that a licence
// check, an export decision and the issuing script never make a request.
//
// A licence file (.alloylicence) is JSON:
//   { "format": "alloy-licence/1",
//     "licence": { product, edition, name, issued, expires, id, key },   a readable copy; it must equal the signed payload
//     "payload": base64url of the UTF-8 JSON of that same object,         what is signed
//     "signature": base64url of an ECDSA P-256 / SHA-256 signature over the payload bytes (IEEE P1363, r || s, as WebCrypto gives it) }
//
// Why ECDSA P-256 and not Ed25519: Forge ships in the iOS app from iOS 15 and the Android app from API 24, and WebCrypto Ed25519 only
// arrived in Safari 17 and Chrome 137. P-256 is in every WebCrypto there is. Node's crypto.subtle (the issuing script) is the same API.
//
// The public key below is the owner's. It is generated offline with `node tools/licence/issue.mjs keygen --out <path outside the repo>`;
// the private key never enters the repository. While PUBLIC_KEY is empty no licence can be checked and the app says so plainly.

/** The owner's licence public key: base64url of the 65-byte uncompressed P-256 point. Empty until the owner runs keygen and pastes it here. */
export const PUBLIC_KEY = '';

export const FORMAT = 'alloy-licence/1';
export const PRODUCT = 'alloy-forge';

/**
 * The editions a licence can name. `mark`: the edition is written into the report and the STEP header of every export (Student, Personal).
 * The terms of each edition are in the accepted order (LICENSING.md); this table only says how Forge treats the file.
 */
export const EDITIONS = {
  student: { label: 'Student', mark: true },
  personal: { label: 'Personal', mark: true },
  commercial: { label: 'Commercial', mark: false },
  'white-label': { label: 'White-label', mark: false },
};

/**
 * The trial follows the wording proposed in the plan's Licensing section (PolyForm Free Trial 1.0.0): use for "less than 32 consecutive
 * calendar days". Day 1 is the first day Forge runs in this browser, so the last trial day is day 31. The start date is kept only in this
 * browser's storage; clearing it starts the trial again, and Forge does not try to stop that.
 */
export const TRIAL_UNDER_DAYS = 32;
export const TRIAL_KEY = 'trialStart';
export const LICENCE_KEY = 'licence';

const ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ───────────── plain messages (the UI shows these as they are) ─────────────
export const MSG = {
  notLicence: 'This is not an Alloy licence file. Choose the .alloylicence file you were sent.',
  otherProduct: 'This licence is for another Alloy product, not Forge.',
  tampered: 'This licence file was changed after it was issued. Load the file exactly as you received it.',
  wrongKey: 'This licence was signed with another key, not for this copy of Forge.',
  noKey: 'This copy of Forge has no licence key built in yet. The trial still runs.',
  noCrypto: 'This browser cannot check a licence here. Open Forge over https or in the Forge app, then load it again.',
  badEdition: (e) => `This licence names an edition Forge does not know (${e}).`,
  expired: (d) => `This licence expired on ${d}.`,
  trialOver: 'The trial has ended, so export is off for your own projects. The sample boards still export, and your project can still be saved as .json. Load a licence under Settings > Licence to export again.',
};

// ───────────── bytes ─────────────
const enc = new TextEncoder(), dec = new TextDecoder();
export function b64u(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('not base64url');
  const s = str.replace(/-/g, '+').replace(/_/g, '/'), pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  const bin = atob(s + pad), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const subtleOf = (s) => s || (globalThis.crypto && globalThis.crypto.subtle) || null;

/** A short id of a public key (first 16 hex digits of its SHA-256), carried in every licence so a file signed with another key says so. */
export async function keyId(publicKey, subtle) {
  const raw = typeof publicKey === 'string' ? unb64u(publicKey) : publicKey;
  const h = new Uint8Array(await subtleOf(subtle).digest('SHA-256', raw));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ───────────── dates (local calendar days) ─────────────
const pad2 = (n) => String(n).padStart(2, '0');
/** Today as YYYY-MM-DD in the local time zone. */
export const todayLocal = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** Whole days since 1970-01-01 for a YYYY-MM-DD date (calendar arithmetic, no time zone). */
export function dayNumber(s) {
  if (!DATE.test(s || '')) return NaN;
  const [y, m, d] = s.split('-').map(Number), t = Date.UTC(y, m - 1, d), back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return NaN; // 2026-02-30 is not a date
  return t / 86400000;
}
export const isDate = (s) => Number.isFinite(dayNumber(s));

// ───────────── the licence body ─────────────
const FIELDS = ['product', 'edition', 'name', 'issued', 'expires', 'id', 'key'];
/** The signed object, fields in a fixed order. Throws a plain message for a value the issuer must not sign. */
export function licenceBody({ edition, name, issued, expires = null, id, key }) {
  if (!EDITIONS[edition]) throw new Error(`edition must be one of ${Object.keys(EDITIONS).join(', ')}`);
  if (typeof name !== 'string' || !name.trim()) throw new Error('a licence needs the licensee name');
  if (!isDate(issued)) throw new Error('issued must be a date, YYYY-MM-DD');
  if (expires != null && !isDate(expires)) throw new Error('expires must be a date, YYYY-MM-DD, or left out for a licence that does not expire');
  if (expires != null && dayNumber(expires) < dayNumber(issued)) throw new Error('expires is before issued');
  return { product: PRODUCT, edition, name: name.trim(), issued, expires: expires ?? null, id: String(id), key: String(key) };
}
const sameBody = (a, b) => a && b && typeof a === 'object' && FIELDS.every((k) => a[k] === b[k]) && Object.keys(a).length === FIELDS.length;

/** Sign a licence with a private key (CryptoKey or JWK). Used by tools/licence/issue.mjs; tests use it with a throwaway key. Returns the file text. */
export async function signLicence(fields, privateKey, { subtle, publicKey } = {}) {
  const sub = subtleOf(subtle);
  const priv = privateKey && privateKey.type === 'private' ? privateKey : await sub.importKey('jwk', privateKey, ALG, false, ['sign']);
  let pub = publicKey;
  if (!pub && privateKey && privateKey.kty) { const { d, key_ops, ext, ...rest } = privateKey; pub = b64u(await sub.exportKey('raw', await sub.importKey('jwk', { ...rest, key_ops: ['verify'] }, ALG, true, ['verify']))); } // eslint-disable-line no-unused-vars
  if (!pub) throw new Error('signLicence needs the public key to stamp its id');
  const body = licenceBody({ ...fields, key: await keyId(pub, sub) });
  const bytes = enc.encode(JSON.stringify(body)), sig = new Uint8Array(await sub.sign(SIG, priv, bytes));
  return JSON.stringify({ format: FORMAT, licence: body, payload: b64u(bytes), signature: b64u(sig) }, null, 2) + '\n';
}

/**
 * Check a licence file, offline. Returns { ok: true, licence, edition } or { ok: false, code, message } with a message a person can act on.
 * opts: { publicKey (base64url, default PUBLIC_KEY), today (YYYY-MM-DD, default local today), subtle (WebCrypto, default globalThis.crypto.subtle) }
 * The order matters: the signature is checked before the expiry, so an edited expiry date reads as a changed file, not as a valid one.
 */
export async function verifyLicence(text, { publicKey = PUBLIC_KEY, today = todayLocal(), subtle } = {}) {
  const fail = (code, message) => ({ ok: false, code, message });
  let doc; try { doc = typeof text === 'string' ? JSON.parse(text) : text; } catch (_) { return fail('format', MSG.notLicence); }
  if (!doc || typeof doc !== 'object' || doc.format !== FORMAT || typeof doc.payload !== 'string' || typeof doc.signature !== 'string') return fail('format', MSG.notLicence);
  let bytes, body, sig;
  try { bytes = unb64u(doc.payload); body = JSON.parse(dec.decode(bytes)); sig = unb64u(doc.signature); } catch (_) { return fail('tampered', MSG.tampered); }
  if (!body || typeof body !== 'object') return fail('tampered', MSG.tampered);
  if (body.product !== PRODUCT) return fail('product', MSG.otherProduct);
  if (!publicKey) return fail('no-key', MSG.noKey);
  const sub = subtleOf(subtle);
  if (!sub || !sub.importKey) return fail('no-crypto', MSG.noCrypto);
  let good = false, kid;
  try {
    kid = await keyId(publicKey, sub);
    const pub = await sub.importKey('raw', unb64u(publicKey), ALG, false, ['verify']);
    good = sig.length === 64 && await sub.verify(SIG, pub, sig, bytes);
  } catch (_) { good = false; }
  if (!good) return body.key && kid && body.key !== kid ? fail('wrong-key', MSG.wrongKey) : fail('tampered', MSG.tampered);
  if (doc.licence !== undefined && !sameBody(doc.licence, body)) return fail('tampered', MSG.tampered); // the readable copy was edited
  if (!EDITIONS[body.edition]) return fail('edition', MSG.badEdition(String(body.edition)));
  if (!isDate(body.issued) || (body.expires != null && !isDate(body.expires))) return fail('tampered', MSG.tampered);
  if (body.expires != null && dayNumber(today) > dayNumber(body.expires)) return { ...fail('expired', MSG.expired(body.expires)), licence: body };
  return { ok: true, licence: body, edition: body.edition };
}

// ───────────── the trial ─────────────
/**
 * Where the trial stands. store: { get(key) -> string|null, set(key, value) }; the first call records today as the start (only in that
 * store, never sent). Returns { start, day (1 on the first day), left (days of use left, today included), over }.
 */
export function trialState(store, { today = todayLocal(), underDays = TRIAL_UNDER_DAYS, record = true } = {}) {
  let start = null; try { start = store && store.get(TRIAL_KEY); } catch (_) { start = null; }
  if (!isDate(start)) { start = today; if (record) { try { store && store.set(TRIAL_KEY, today); } catch (_) { /* private mode: the trial starts again next visit */ } } }
  const used = Math.max(0, dayNumber(today) - dayNumber(start)); // a clock set back before the start counts as the first day
  const left = Math.max(0, underDays - 1 - used);
  return { start, day: used + 1, left, over: left === 0 };
}

// ───────────── the state the app runs on ─────────────
/**
 * One state from the checked licence (or null) and the trial. mode: 'licensed' | 'trial' | 'sample-only'. edition is set only when
 * licensed; mark is true when exports carry the edition. problem is the plain message of a licence that did not check (it is kept so
 * Settings can show it), or null.
 */
export function licenceState(checked, trial) {
  if (checked && checked.ok) return { mode: 'licensed', edition: checked.edition, label: EDITIONS[checked.edition].label, mark: !!EDITIONS[checked.edition].mark, licence: checked.licence, trial, problem: null };
  const problem = checked && !checked.ok ? checked.message : null;
  return { mode: trial && !trial.over ? 'trial' : 'sample-only', edition: null, label: null, mark: false, licence: checked && checked.licence || null, trial, problem };
}

/** One line for the Settings row and the export menu. */
export function stateLine(st) {
  if (!st) return '';
  if (st.mode === 'licensed') return `${st.label} edition · ${st.licence.name} · ${st.licence.expires ? 'until ' + st.licence.expires : 'does not expire'}`;
  if (st.mode === 'trial') return `Trial · ${st.trial.left} day${st.trial.left === 1 ? '' : 's'} left`;
  return 'Trial ended · sample boards only';
}

// ───────────── sample boards ─────────────
/** Templates that count as sample boards (main.js stamps `sample` on the projects it makes from them). */
export const SAMPLE_TEMPLATES = ['pi-zero-2w', 'pcb-enclosure'];
/**
 * True for the sample boards Forge ships: the Pi Zero starter (built in code, `asset.starter`) and the two board templates. A project that
 * holds anything imported from outside (a STEP, STL or OBJ, another assembly) is not a sample board. This is a plain marker, not a lock.
 */
export function isSampleProject(P) {
  if (!P || typeof P !== 'object') return false;
  const assets = Object.values(P.assets || {});
  if (assets.some((a) => !(a && a.kind === 'assembly' && a.starter === true))) return false;
  if (assets.length) return true;
  return SAMPLE_TEMPLATES.includes(P.sample);
}

// ───────────── exports ─────────────
/** Files that are the person's own data, not a design export: a project or loop saved as .json always saves. */
export const alwaysAllowed = (name) => /\.json$/i.test(String(name || ''));

/** May this file be exported now? { ok: true } or { ok: false, message }. */
export function exportDecision(st, project, name) {
  if (alwaysAllowed(name)) return { ok: true };
  if (st && (st.mode === 'licensed' || st.mode === 'trial')) return { ok: true };
  if (isSampleProject(project)) return { ok: true };
  return { ok: false, message: MSG.trialOver };
}

/** The words written into exports for an edition that is marked, or null. */
export const editionMark = (st) => (st && st.mode === 'licensed' && st.mark ? `Alloy Forge ${st.label} edition` : null);

/** STEP text with the edition as the first entry of FILE_DESCRIPTION in the header (added when the header has none). */
export function markStepText(text, mark) {
  if (!mark) return text;
  const at = stepInsertAt(text); if (at < 0) return text;
  return text.slice(0, at.pos) + at.str(mark) + text.slice(at.pos);
}
/** Where the edition goes in a STEP header: { pos, str(mark) } or -1. Works on a latin1 view of the bytes too (index = byte offset). */
function stepInsertAt(head) {
  const h0 = head.indexOf('HEADER;'); if (h0 < 0) return -1;
  const end = head.indexOf('ENDSEC;', h0); const hdr = end < 0 ? head.slice(h0) : head.slice(h0, end);
  const m = /FILE_DESCRIPTION\s*\(\s*\(/.exec(hdr);
  const q = (mark) => `'${String(mark).replace(/'/g, "''")}'`;
  if (m) {
    const pos = h0 + m.index + m[0].length, empty = /^\s*\)/.test(head.slice(pos));
    return { pos, str: (mark) => q(mark) + (empty ? '' : ',') };
  }
  return { pos: h0 + 'HEADER;'.length, str: (mark) => `\nFILE_DESCRIPTION((${q(mark)}),'2;1');` };
}
/** The same on bytes, so a STEP with non-ASCII names is not re-encoded: only the header is read. */
export function markStepBytes(bytes, mark) {
  if (!mark) return bytes;
  const n = Math.min(bytes.length, 65536); let head = ''; for (let i = 0; i < n; i += 0x8000) head += String.fromCharCode(...bytes.subarray(i, Math.min(n, i + 0x8000)));
  const at = stepInsertAt(head); if (at < 0) return bytes;
  const ins = enc.encode(at.str(mark)), out = new Uint8Array(bytes.length + ins.length);
  out.set(bytes.subarray(0, at.pos)); out.set(ins, at.pos); out.set(bytes.subarray(at.pos), at.pos + ins.length);
  return out;
}

/**
 * The one gate every download in the app goes through (main.js download()). Returns { ok: true, blob } (a STEP marked with the edition
 * when the edition is marked) or { ok: false, message }.
 */
export async function prepareExport(st, project, blob, name) {
  const d = exportDecision(st, project, name); if (!d.ok) return d;
  const mark = editionMark(st);
  if (mark && /\.(stp|step)$/i.test(String(name || '')) && blob) {
    const bytes = markStepBytes(new Uint8Array(await blob.arrayBuffer()), mark);
    return { ok: true, blob: new Blob([bytes], { type: blob.type || 'application/step' }) };
  }
  return { ok: true, blob };
}
