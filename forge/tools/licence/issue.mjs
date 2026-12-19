#!/usr/bin/env node
// Issue Alloy Forge licence files, offline (milestone L-2). The owner runs this on their own machine; it makes no network request.
//
//   node tools/licence/issue.mjs keygen --out ~/alloy-keys/forge-licence.jwk
//       Writes a new private signing key (a JWK file, mode 600) to a path OUTSIDE this repository and prints the public key.
//       Paste the public key into PUBLIC_KEY in forge/src/licence.js and commit that one line. Never commit the .jwk file.
//
//   node tools/licence/issue.mjs issue --key ~/alloy-keys/forge-licence.jwk --name "Jo Bloggs" --edition student --expires 2027-08-31 \
//       [--issued 2026-12-19] [--out ~/licences/jo-bloggs.alloylicence]
//       The key can also come from ALLOY_LICENCE_KEY_FILE (a path) or ALLOY_LICENCE_KEY (the JWK text). Without --expires the licence
//       does not expire. Without --out the file is printed. Editions: student, personal, commercial, white-label.
//
//   node tools/licence/issue.mjs verify <file> [--pub <public key>]
//       Checks a licence file the way Forge does (against the key in src/licence.js unless --pub is given).
//
// Paths inside the repository are refused for the key and for licence files: the key is secret and a licence names a person.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { webcrypto } from 'node:crypto';
import { signLicence, verifyLicence, keyId, b64u, EDITIONS, PUBLIC_KEY, todayLocal } from '../../src/licence.js';

const subtle = webcrypto.subtle;
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** True when p resolves to a place inside this repository (symlinks followed where they exist). */
export function insideRepo(p, repo = REPO) {
  const real = (q) => { let cur = path.resolve(q), rest = []; while (!fs.existsSync(cur) && path.dirname(cur) !== cur) { rest.unshift(path.basename(cur)); cur = path.dirname(cur); } try { cur = fs.realpathSync(cur); } catch (_) { /* keep as is */ } return path.join(cur, ...rest); };
  const r = real(repo), t = real(p), rel = path.relative(r, t);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** A new key pair: { privateJwk, publicKey (base64url raw point), kid }. */
export async function keygen() {
  const pair = await subtle.generateKey(ALG, true, ['sign', 'verify']);
  const privateJwk = await subtle.exportKey('jwk', pair.privateKey), publicKey = b64u(await subtle.exportKey('raw', pair.publicKey));
  return { privateJwk, publicKey, kid: await keyId(publicKey, subtle) };
}

/** The licence file text for a name, an edition and dates. */
export async function issue({ privateJwk, name, edition, expires = null, issued = todayLocal(), id = webcrypto.randomUUID() }) {
  return signLicence({ name, edition, expires, issued, id }, privateJwk, { subtle });
}

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; o[k] = v; } else o._.push(a); }
  return o;
}
const home = (p) => (typeof p === 'string' && p.startsWith('~/') ? path.join(process.env.HOME || '', p.slice(2)) : p);

function readKey(o, env) {
  const file = home(o.key || env.ALLOY_LICENCE_KEY_FILE);
  if (file) {
    if (insideRepo(file)) throw new Error(`the key ${file} is inside the repository: move it outside, and never commit it`);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  if (env.ALLOY_LICENCE_KEY) return JSON.parse(env.ALLOY_LICENCE_KEY);
  throw new Error('no key: pass --key <path>, or set ALLOY_LICENCE_KEY_FILE or ALLOY_LICENCE_KEY');
}

export async function main(argv = process.argv.slice(2), { env = process.env, out = (s) => process.stdout.write(s) } = {}) {
  const o = args(argv), cmd = o._[0];
  if (cmd === 'keygen') {
    const dest = home(o.out); if (!dest || dest === true) throw new Error('keygen needs --out <path outside the repository>');
    if (insideRepo(dest)) throw new Error(`${dest} is inside the repository: choose a path outside it`);
    if (fs.existsSync(dest)) throw new Error(`${dest} exists already: keygen never overwrites a key`);
    const k = await keygen();
    fs.mkdirSync(path.dirname(path.resolve(dest)), { recursive: true });
    fs.writeFileSync(dest, JSON.stringify(k.privateJwk) + '\n', { mode: 0o600 });
    out(`Private key written to ${dest} (keep it safe and offline; anyone with it can issue licences).\n`);
    out(`Public key (key id ${k.kid}). Paste it into PUBLIC_KEY in forge/src/licence.js:\n${k.publicKey}\n`);
    return k;
  }
  if (cmd === 'issue') {
    const edition = String(o.edition || '');
    if (!EDITIONS[edition]) throw new Error(`--edition must be one of ${Object.keys(EDITIONS).join(', ')}`);
    if (!o.name || o.name === true) throw new Error('--name is needed');
    const text = await issue({ privateJwk: readKey(o, env), name: String(o.name), edition, expires: o.expires && o.expires !== 'never' ? String(o.expires) : null, ...(o.issued ? { issued: String(o.issued) } : {}) });
    if (o.out && o.out !== true) {
      const dest = home(o.out); if (insideRepo(dest)) throw new Error(`${dest} is inside the repository: a licence names a person, write it outside`);
      fs.writeFileSync(dest, text); out(`Licence written to ${dest}\n`);
    } else out(text);
    return text;
  }
  if (cmd === 'verify') {
    const file = home(o._[1]); if (!file) throw new Error('verify needs a licence file');
    const r = await verifyLicence(fs.readFileSync(file, 'utf8'), { publicKey: o.pub && o.pub !== true ? String(o.pub) : PUBLIC_KEY, subtle });
    out(r.ok ? `OK: ${EDITIONS[r.edition].label} edition for ${r.licence.name}, issued ${r.licence.issued}, ${r.licence.expires ? 'expires ' + r.licence.expires : 'does not expire'}.\n` : `Not valid: ${r.message}\n`);
    return r;
  }
  throw new Error('usage: issue.mjs keygen --out <path> | issue --key <path> --name <name> --edition <edition> [--expires YYYY-MM-DD] [--issued YYYY-MM-DD] [--out <file>] | verify <file> [--pub <key>]');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((r) => { if (r && r.ok === false) process.exitCode = 1; }, (e) => { process.stderr.write(`issue.mjs: ${e.message}\n`); process.exitCode = 1; });
}
