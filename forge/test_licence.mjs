// Licence keys (milestone L-2, docs/BUILD_PLAN.md "Licensing milestones"), headless: node --test test_licence.mjs
// Written from the L-2 Done list. Every key here is a throwaway pair made at run time; the owner's private key is never in the repo.
//   1. a signed licence file unlocks its edition (Student, Personal, Commercial, White-label) with no network request
//   2. without one: the trial runs in full and says the days left; after it the sample boards still export and other projects do not
//   3. Student and Personal exports carry the edition in the report and the STEP header
//   4. the owner's script issues a licence offline from a name, an edition and a date, and it round-trips
//   5. a tampered, expired or wrongly signed file fails with a plain message
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  verifyLicence, signLicence, trialState, licenceState, stateLine, exportDecision, prepareExport, editionMark, markStepText, markStepBytes,
  isSampleProject, keyId, b64u, unb64u, dayNumber, EDITIONS, MSG, PUBLIC_KEY, TRIAL_UNDER_DAYS, TRIAL_KEY, LICENCE_KEY, FORMAT,
} from './src/licence.js';
import { createLicence } from './src/licence-ui.js';
import { main as issueMain, keygen, issue, insideRepo, REPO } from './tools/licence/issue.mjs';
import { toSTEP } from '../packages/core/src/io.js';
import { buildReportHtml } from './src/report-html.js';
import { mountExports } from './src/export-ui.js';
import { starterProject } from './src/starter.js';
import { emptyProject, wizardProject, applyOps } from '../packages/core/src/model.js';
import { piZeroProject } from './templates/pi-zero-2w/index.js';
import { pcbEnclosureProject } from '../packages/core/templates/pcb-enclosure/index.js';

const TODAY = '2026-12-19';
const memStore = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, String(v)) }; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'alloy-licence-'));
const addDays = (d, n) => new Date((dayNumber(d) + n) * 86400000).toISOString().slice(0, 10);
const quiet = { out: () => {} };

// one key pair for most tests, a second one for "wrong key"
const A = await keygen(), B = await keygen();
const lic = (fields = {}, key = A) => signLicence({ name: 'Jo Bloggs', edition: 'student', issued: TODAY, expires: null, id: 'test-1', ...fields }, key.privateJwk);
const check = (text, o = {}) => verifyLicence(text, { publicKey: A.publicKey, today: TODAY, ...o });

// A cube, for the STEP writer.
function cube(name = 'Body') {
  const pos = new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10]);
  const idx = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { name, mesh: { pos, idx } };
}
const stepHeader = (text) => text.slice(text.indexOf('HEADER;'), text.indexOf('ENDSEC;'));

/** Every way a page could reach the network, stubbed to count calls. Returns { calls, restore }. */
function trapNetwork() {
  const calls = [], saved = {};
  const trap = (name) => function () { calls.push(name); throw new Error(`network call: ${name}`); };
  for (const n of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']) { saved[n] = Object.getOwnPropertyDescriptor(globalThis, n); Object.defineProperty(globalThis, n, { value: trap(n), configurable: true, writable: true }); }
  saved.navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { ...(globalThis.navigator || {}), sendBeacon: trap('sendBeacon') }, configurable: true, writable: true });
  return { calls, restore() { for (const [n, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n]; } } };
}

// ───────────── 1. a signed licence unlocks its edition, offline ─────────────
test('every edition: a signed licence checks and unlocks export of any project, even after the trial', async () => {
  const over = trialState(memStore({ [TRIAL_KEY]: addDays(TODAY, -60) }), { today: TODAY });
  assert.equal(over.over, true);
  for (const edition of Object.keys(EDITIONS)) {
    const r = await check(await lic({ edition }));
    assert.equal(r.ok, true, `${edition}: ${r.message}`); assert.equal(r.edition, edition); assert.equal(r.licence.name, 'Jo Bloggs');
    const st = licenceState(r, over);
    assert.equal(st.mode, 'licensed');
    assert.equal(exportDecision(st, emptyProject(), 'part.stp').ok, true, `${edition} exports a project of your own`);
    assert.match(stateLine(st), new RegExp(`^${EDITIONS[edition].label} edition · Jo Bloggs · does not expire$`));
  }
  assert.deepEqual(Object.keys(EDITIONS), ['student', 'personal', 'commercial', 'white-label'], 'the four editions of the plan');
});

test('no network: checking, loading, the trial, the export gate and the issuing script make no request', async () => {
  const net = trapNetwork();
  try {
    const text = await lic({ edition: 'personal' });
    assert.equal((await check(text)).ok, true);
    const L = createLicence({ store: memStore(), today: TODAY, publicKey: A.publicKey });
    await L.ready; assert.equal((await L.load(text)).ok, true);
    const g = await L.prepare(emptyProject(), new Blob([await toSTEP([cube()]).text()]), 'part.stp'); assert.equal(g.ok, true);
    const d = tmp(); const key = path.join(d, 'k.jwk'), out = path.join(d, 'l.alloylicence');
    const k = await issueMain(['keygen', '--out', key], quiet);
    await issueMain(['issue', '--key', key, '--name', 'Ann Lee', '--edition', 'commercial', '--expires', '2030-01-01', '--out', out], quiet);
    assert.equal((await issueMain(['verify', out, '--pub', k.publicKey], quiet)).ok, true);
    assert.equal((await verifyLicence('{not json')).ok, false); // a failed check makes no request either
  } finally { net.restore(); }
  assert.deepEqual(net.calls, [], 'no fetch, XMLHttpRequest, WebSocket, EventSource or sendBeacon');
  // and nothing in the licence code could make one: none of the network APIs is named in it
  for (const f of ['src/licence.js', 'src/licence-ui.js', 'tools/licence/issue.mjs']) {
    const src = fs.readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import\s*\(|https?:\/\//, f);
  }
});

// ───────────── 2. the trial and the sample boards ─────────────
test('the trial: under 32 calendar days from the first run, days left counted down, recorded only in the store it is given', () => {
  assert.equal(TRIAL_UNDER_DAYS, 32);
  const s = memStore();
  const t1 = trialState(s, { today: TODAY });
  assert.deepEqual(t1, { start: TODAY, day: 1, left: 31, over: false }, 'day 1: 31 days of use, today included');
  assert.equal(s.get(TRIAL_KEY), TODAY, 'the start is recorded once');
  assert.equal(trialState(s, { today: addDays(TODAY, 1) }).left, 30);
  assert.equal(trialState(s, { today: addDays(TODAY, 30) }).left, 1, 'day 31 is the last day');
  assert.equal(trialState(s, { today: addDays(TODAY, 30) }).over, false);
  const end = trialState(s, { today: addDays(TODAY, 31) }); assert.equal(end.left, 0); assert.equal(end.over, true, 'day 32 is past the trial');
  assert.equal(s.get(TRIAL_KEY), TODAY, 'a later visit never moves the start');
  assert.equal(trialState(s, { today: addDays(TODAY, -5) }).left, 31, 'a clock set back counts as the first day, no more');
  assert.equal(stateLine(licenceState(null, t1)), 'Trial · 31 days left');
  assert.equal(stateLine(licenceState(null, trialState(s, { today: addDays(TODAY, 30) }))), 'Trial · 1 day left');
  assert.equal(stateLine(licenceState(null, end)), 'Trial ended · sample boards only');
  // a store that throws (a private window) still gives a trial: it starts again next visit, and nothing is claimed otherwise
  const broken = { get() { throw new Error('denied'); }, set() { throw new Error('denied'); } };
  assert.deepEqual(trialState(broken, { today: TODAY }), { start: TODAY, day: 1, left: 31, over: false });
});

test('during the trial everything exports; after it only the sample boards do, and a project always saves as .json', async () => {
  const s = memStore({ [TRIAL_KEY]: TODAY });
  const during = licenceState(null, trialState(s, { today: addDays(TODAY, 10) })), after = licenceState(null, trialState(s, { today: addDays(TODAY, 40) }));
  assert.equal(during.mode, 'trial'); assert.equal(after.mode, 'sample-only');
  const own = wizardProject({ name: 'Mine' }), imported = starterProject('s1');
  imported.assets.m1 = { name: 'my-board', tris: 12, bbox: { min: [0, 0, 0], max: [1, 1, 1] }, pos: '', idx: '' }; // a model of your own beside the starter
  const samples = { starter: starterProject('s2'), 'pi-zero-2w': Object.assign(piZeroProject(), { sample: 'pi-zero-2w' }), 'pcb-enclosure': Object.assign(pcbEnclosureProject(), { sample: 'pcb-enclosure' }) };
  for (const name of ['part.stp', 'part.stl', 'part.obj', 'part.3mf', 'part_report.html', 'part_clearances.csv', 'part-render.png']) {
    assert.equal(exportDecision(during, own, name).ok, true, `trial: ${name}`);
    const d = exportDecision(after, own, name); assert.equal(d.ok, false, `after the trial: ${name} of your own project`); assert.equal(d.message, MSG.trialOver);
    assert.equal(exportDecision(after, imported, name).ok, false, 'the starter with your own model added is your project');
    assert.equal(exportDecision(after, emptyProject(), name).ok, false);
    for (const [k, P] of Object.entries(samples)) assert.equal(exportDecision(after, P, name).ok, true, `after the trial the ${k} sample still exports ${name}`);
  }
  assert.equal(exportDecision(after, own, 'Mine.alloy.json').ok, true, 'your project still saves');
  // the sample stays a sample while you design on it (the starter after an enclosure is designed on it)
  const P = starterProject('s3'), r = applyOps(P, [{ op: 'design_enclosure' }], { actor: 'user' });
  assert.equal(isSampleProject(r.project), true);
  assert.equal(isSampleProject(Object.assign(wizardProject(), { sample: 'box' })), false, 'only the shipped boards count');
  // the gate itself says the same, plainly, through prepareExport
  const g = await prepareExport(after, own, new Blob(['x']), 'Mine.stl'); assert.deepEqual(g, { ok: false, message: MSG.trialOver });
  assert.match(MSG.trialOver, /sample boards still export/); assert.match(MSG.trialOver, /Settings > Licence/);
});

test('the app state: an export waits for the saved licence to be checked, a bad file keeps the good one, remove goes back to the trial terms', async () => {
  const good = await lic({ edition: 'commercial', name: 'Ann Lee' });
  const store = memStore({ [TRIAL_KEY]: addDays(TODAY, -100), [LICENCE_KEY]: good });
  const L = createLicence({ store, today: TODAY, publicKey: A.publicKey });
  assert.equal((await L.prepare(emptyProject(), new Blob(['x']), 'a.stl')).ok, true, 'the saved licence is checked before the first export decides');
  assert.equal(L.state.mode, 'licensed'); assert.equal(L.line(), 'Commercial edition · Ann Lee · does not expire');
  const r = await L.load('{"format":"alloy-licence/1","payload":"e30","signature":"AA"}');
  assert.equal(r.ok, false); assert.equal(L.state.mode, 'licensed', 'a file that does not check never replaces a good one'); assert.equal(store.get(LICENCE_KEY), good);
  await L.remove(); assert.equal(L.state.mode, 'sample-only');
  assert.equal((await L.prepare(emptyProject(), new Blob(['x']), 'a.stl')).ok, false);
  // Forge left open past a licence's last day: the next export goes by the trial terms and says why
  const until = await lic({ edition: 'personal', expires: TODAY });
  let day = TODAY; const E = createLicence({ store: memStore({ [TRIAL_KEY]: addDays(TODAY, -100), [LICENCE_KEY]: until }), publicKey: A.publicKey, today: () => day });
  assert.equal((await E.prepare(emptyProject(), new Blob(['x']), 'a.stl')).ok, true);
  day = addDays(TODAY, 1);
  assert.equal((await E.prepare(emptyProject(), new Blob(['x']), 'a.stl')).ok, false, 'the day after expiry, export of your own project is off again');
  assert.equal(E.state.problem, `This licence expired on ${TODAY}.`);
  // a fresh browser: the trial starts on the first run and the row says so
  const F = createLicence({ store: memStore(), today: TODAY, publicKey: A.publicKey }); await F.ready;
  assert.equal(F.line(), 'Trial · 31 days left');
});

// ───────────── 3. the edition in the report and the STEP header ─────────────
test('Student and Personal exports carry the edition in the STEP header (both writers) and the report; Commercial and White-label do not', async () => {
  const faceted = await toSTEP([cube()], 'Box').text();
  const occtStyle = "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Open CASCADE Model'),'2;1');\nFILE_NAME('Open CASCADE Shape Model','2026-12-19T00:00:00',('Author'),(\n    'Open CASCADE'),'Open CASCADE STEP processor 7.8','Open CASCADE 7.8'\n  ,'Unknown');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n#1 = APPLICATION_PROTOCOL_DEFINITION('international standard',\n  'automotive_design',2000,#2);\nENDSEC;\nEND-ISO-10303-21;\n";
  for (const edition of Object.keys(EDITIONS)) {
    const st = licenceState(await check(await lic({ edition })), trialState(memStore(), { today: TODAY }));
    const mark = editionMark(st), label = EDITIONS[edition].label;
    for (const [what, text] of [['faceted', faceted], ['OCCT', occtStyle]]) {
      const g = await prepareExport(st, emptyProject(), new Blob([text], { type: 'application/step' }), 'Box.stp');
      const out = await g.blob.text();
      if (EDITIONS[edition].mark) {
        assert.equal(mark, `Alloy Forge ${label} edition`);
        assert.match(stepHeader(out), new RegExp(`FILE_DESCRIPTION\\(\\('Alloy Forge ${label} edition','`), `${edition}, ${what}: the edition leads FILE_DESCRIPTION`);
        assert.equal(out.replace(`'Alloy Forge ${label} edition',`, ''), text, `${edition}, ${what}: nothing else in the file changes`);
      } else { assert.equal(mark, null); assert.equal(out, text, `${edition}, ${what}: the file is untouched`); }
    }
    const html = buildReportHtml({ name: 'Box', card: null, edition: mark });
    if (EDITIONS[edition].mark) assert.match(html, new RegExp(`ALLOY FORGE · REPORT · <span id="r-edition">${label.toUpperCase()} EDITION</span>`)); else assert.doesNotMatch(html, /r-edition/);
  }
  // the trial marks nothing; a header without FILE_DESCRIPTION gets one; quotes in a mark are escaped the STEP way
  assert.equal(editionMark(licenceState(null, trialState(memStore(), { today: TODAY }))), null);
  assert.equal(markStepText("ISO-10303-21;\nHEADER;\nENDSEC;\n", 'X'), "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('X'),'2;1');\nENDSEC;\n");
  assert.match(markStepText("HEADER;\nFILE_DESCRIPTION((),'2;1');\nENDSEC;", "Jo's"), /FILE_DESCRIPTION\(\('Jo''s'\),'2;1'\)/);
  // bytes: a name in UTF-8 after the header is carried over unchanged
  const bytes = new TextEncoder().encode(faceted.replace("PRODUCT('Box'", "PRODUCT('Bôx €'")), marked = markStepBytes(bytes, 'Alloy Forge Student edition');
  assert.equal(new TextDecoder().decode(marked).replace("'Alloy Forge Student edition',", ''), new TextDecoder().decode(bytes));
});

test('the Report export of the app (export-ui reportHtml) writes the edition it is given', async () => {
  const S = { project: { ...emptyProject(), name: 'Box' }, card: { res: { checks: [], metrics: {} } }, result: { kernel: 'manifold', bodies: [], status: {}, warnings: [] } };
  const view = { capture() { throw new Error('no GL here'); } };
  for (const [edition, want] of [['Alloy Forge Personal edition', /<span id="r-edition">PERSONAL EDITION<\/span>/], [null, null]]) {
    const ex = mountExports({ S, view, h: () => null, say: () => {}, download: async () => {}, slug: () => 'Box', setBodyMeta: () => {}, runCard: async () => {}, edition: () => edition });
    const { html } = await ex.reportHtml();
    if (want) assert.match(html, want); else assert.doesNotMatch(html, /r-edition/);
  }
});

// ───────────── 4. the owner's issuing script ─────────────
test('issue.mjs: keygen writes the private key outside the repo only, issue makes a licence from a name, an edition and a date, and it round-trips', async () => {
  const d = tmp(), key = path.join(d, 'keys', 'forge.jwk'), lines = [];
  const k = await issueMain(['keygen', '--out', key], { out: (s) => lines.push(s) });
  assert.equal((fs.statSync(key).mode & 0o777).toString(8), '600', 'the private key is readable by its owner only');
  assert.ok(lines.join('').includes(k.publicKey), 'the public key is printed to paste into src/licence.js');
  assert.equal(unb64u(k.publicKey).length, 65, 'an uncompressed P-256 point');
  await assert.rejects(issueMain(['keygen', '--out', key], quiet), /never overwrites/);
  await assert.rejects(issueMain(['keygen', '--out', path.join(REPO, 'forge', 'k.jwk')], quiet), /inside the repository/);
  await assert.rejects(issueMain(['keygen', '--out', path.join(REPO, 'nested', 'deeper', 'k.jwk')], quiet), /inside the repository/);
  assert.equal(fs.existsSync(path.join(REPO, 'forge', 'k.jwk')), false);
  assert.equal(insideRepo(os.tmpdir()), false);
  // issue: name, edition and a date; --expires is the date; the file checks against that key
  for (const edition of Object.keys(EDITIONS)) {
    const out = path.join(d, `${edition}.alloylicence`);
    await issueMain(['issue', '--key', key, '--name', 'Ann Lee', '--edition', edition, '--expires', '2027-08-31', '--issued', '2026-12-01', '--out', out], quiet);
    const r = await verifyLicence(fs.readFileSync(out, 'utf8'), { publicKey: k.publicKey, today: TODAY });
    assert.equal(r.ok, true, edition); assert.deepEqual({ ...r.licence, id: '' }, { product: 'alloy-forge', edition, name: 'Ann Lee', issued: '2026-12-01', expires: '2027-08-31', id: '', key: await keyId(k.publicKey) });
    const doc = JSON.parse(fs.readFileSync(out, 'utf8')); assert.equal(doc.format, FORMAT); assert.deepEqual(doc.licence, r.licence, 'the readable copy is the signed one');
  }
  // the key from the environment, printed to stdout; a licence that does not expire; plain refusals
  let printed = ''; await issueMain(['issue', '--name', 'Bo', '--edition', 'personal'], { env: { ALLOY_LICENCE_KEY_FILE: key }, out: (s) => { printed += s; } });
  assert.equal((await verifyLicence(printed, { publicKey: k.publicKey, today: TODAY })).licence.expires, null);
  printed = ''; await issueMain(['issue', '--name', 'Bo', '--edition', 'student', '--expires', 'never'], { env: { ALLOY_LICENCE_KEY: fs.readFileSync(key, 'utf8') }, out: (s) => { printed += s; } });
  assert.equal((await verifyLicence(printed, { publicKey: k.publicKey, today: TODAY })).ok, true);
  await assert.rejects(issueMain(['issue', '--key', key, '--name', 'Bo', '--edition', 'gold'], quiet), /--edition must be one of student, personal, commercial, white-label/);
  await assert.rejects(issueMain(['issue', '--key', key, '--edition', 'student'], quiet), /--name is needed/);
  await assert.rejects(issueMain(['issue', '--key', key, '--name', 'Bo', '--edition', 'student', '--expires', '2027-02-30'], quiet), /expires must be a date/);
  await assert.rejects(issueMain(['issue', '--name', 'Bo', '--edition', 'student'], { env: {}, ...quiet }), /no key/);
  await assert.rejects(issueMain(['issue', '--key', key, '--name', 'Bo', '--edition', 'student', '--out', path.join(REPO, 'x.alloylicence')], quiet), /inside the repository/);
  // verify command: Forge's own check, with a plain answer
  let said = ''; const v = await issueMain(['verify', path.join(d, 'student.alloylicence'), '--pub', k.publicKey], { out: (s) => { said += s; } });
  assert.equal(v.ok, true); assert.match(said, /^OK: Student edition for Ann Lee/);
  // the private key never went into the repository: no JWK with a private part is tracked or lying in the tree
  const repoFiles = fs.readdirSync(path.join(REPO, 'forge', 'tools', 'licence'));
  assert.deepEqual(repoFiles.sort(), ['issue.mjs']);
});

// ───────────── 5. failures, in plain words ─────────────
test('a tampered file fails with a plain message, whichever part was changed', async () => {
  const text = await lic({ edition: 'student', expires: '2027-01-31' }), doc = JSON.parse(text);
  const signedBody = (o) => JSON.stringify({ ...doc, payload: b64u(new TextEncoder().encode(JSON.stringify(o))) });
  const cases = {
    'edition upgraded in the payload': signedBody({ ...doc.licence, edition: 'commercial' }),
    'edition upgraded in both copies': JSON.stringify({ ...JSON.parse(signedBody({ ...doc.licence, edition: 'commercial' })), licence: { ...doc.licence, edition: 'commercial' } }),
    'expiry pushed out in both copies': JSON.stringify({ ...JSON.parse(signedBody({ ...doc.licence, expires: '2099-01-01' })), licence: { ...doc.licence, expires: '2099-01-01' } }),
    'readable copy edited only': JSON.stringify({ ...doc, licence: { ...doc.licence, name: 'Someone Else' } }),
    'signature changed': JSON.stringify({ ...doc, signature: doc.signature.slice(0, -2) + (doc.signature.endsWith('AA') ? 'BB' : 'AA') }),
    'signature cut short': JSON.stringify({ ...doc, signature: doc.signature.slice(0, 20) }),
    'payload not base64': JSON.stringify({ ...doc, payload: doc.payload + '!!' }),
  };
  for (const [what, t] of Object.entries(cases)) {
    const r = await check(t); assert.equal(r.ok, false, what); assert.equal(r.code, 'tampered', what); assert.equal(r.message, MSG.tampered, what);
  }
  assert.equal(MSG.tampered, 'This licence file was changed after it was issued. Load the file exactly as you received it.');
  for (const t of ['', 'hello', '{}', '[]', JSON.stringify({ ...doc, format: 'other/1' })]) { const r = await check(t); assert.equal(r.message, MSG.notLicence, t); }
  const other = await check(signedBody({ ...doc.licence, product: 'alloy-draft' })); assert.equal(other.message, MSG.otherProduct);
});

test('an expired file fails with a plain message naming the date; the last day still counts', async () => {
  const text = await lic({ edition: 'personal', issued: '2025-09-01', expires: '2026-08-31' });
  const r = await check(text); assert.equal(r.ok, false); assert.equal(r.code, 'expired'); assert.equal(r.message, 'This licence expired on 2026-08-31.');
  assert.equal((await check(text, { today: '2026-08-31' })).ok, true, 'valid through its last day');
  assert.equal((await check(text, { today: '2026-09-01' })).ok, false);
  const st = licenceState(r, trialState(memStore({ [TRIAL_KEY]: '2026-01-01' }), { today: TODAY }));
  assert.equal(st.mode, 'sample-only'); assert.equal(st.problem, 'This licence expired on 2026-08-31.', 'Settings shows why the licence no longer counts');
  const L = createLicence({ store: memStore(), today: TODAY, publicKey: A.publicKey }); await L.ready;
  assert.equal((await L.load(text)).message, 'This licence expired on 2026-08-31.');
});

test('a file signed with another key fails with a plain message; with no key built in, every file says so', async () => {
  const r = await check(await lic({ edition: 'commercial' }, B));
  assert.equal(r.ok, false); assert.equal(r.code, 'wrong-key'); assert.equal(r.message, MSG.wrongKey);
  assert.equal(MSG.wrongKey, 'This licence was signed with another key, not for this copy of Forge.');
  // the key Forge ships: empty until the owner runs keygen (then a 65-byte P-256 point, and nothing private)
  if (PUBLIC_KEY) assert.equal(unb64u(PUBLIC_KEY).length, 65, 'PUBLIC_KEY is a base64url uncompressed P-256 point');
  else {
    const n = await verifyLicence(await lic(), { today: TODAY });
    assert.equal(n.code, 'no-key'); assert.equal(n.message, 'This copy of Forge has no licence key built in yet. The trial still runs.');
  }
  assert.doesNotMatch(fs.readFileSync('src/licence.js', 'utf8'), /"d"\s*:|\bd:\s*'/, 'no private key material in the app');
  // a browser with no WebCrypto (a page opened from file://) says what to do
  const nc = await verifyLicence(await lic(), { publicKey: A.publicKey, today: TODAY, subtle: {} });
  assert.equal(nc.message, MSG.noCrypto);
});

test('a real B-rep STEP from the OCCT kernel, marked Student, still opens as the same valid solids', async () => {
  const [{ default: initOC }, R, { makeOps }, { createSession }] = await Promise.all([import('replicad-opencascadejs'), import('replicad'), import('../packages/kernel/src/occt/ops.js'), import('../packages/kernel/src/occt/session.js')]);
  const oc = await initOC(); R.setOC(oc); const k = makeOps(R, oc), S = createSession(k);
  const P = wizardProject({ name: 'Box' }); P.settings.kernel = 'occt';
  const r = await S.build(P), bytes = await S.stepBytes(r.id);
  const st = licenceState(await check(await lic({ edition: 'student' })), trialState(memStore(), { today: TODAY }));
  const g = await prepareExport(st, P, new Blob([bytes], { type: 'application/step' }), 'Box.stp');
  const out = new Uint8Array(await g.blob.arrayBuffer()), text = new TextDecoder().decode(out);
  assert.match(stepHeader(text), /FILE_DESCRIPTION\(\('Alloy Forge Student edition',/, 'the B-rep writer\'s header carries the edition');
  assert.equal(out.length - bytes.length, "'Alloy Forge Student edition',".length, 'only the edition was added');
  const back = await R.importSTEP(new Blob([out])), before = await R.importSTEP(new Blob([bytes]));
  assert.equal(back.solids.length, before.solids.length); assert.ok(back.solids.length > 0);
  assert.ok(back.solids.every((s) => k.isValid(s)), 'valid after re-import');
  back.solids.forEach((s, i) => assert.ok(Math.abs(k.volume(s) / k.volume(before.solids[i]) - 1) < 1e-9, 'same volume'));
  S.dispose(r.id);
});
