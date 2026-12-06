// The client demo script (docs/DEMO_SCRIPT.md) must quote what the app shows. Headless: the labels it names are looked up in the sources.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const doc = fs.readFileSync(new URL('../docs/DEMO_SCRIPT.md', import.meta.url), 'utf8');
const rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const html = rd('./index.src.html'), main = rd('./src/main.js'), checks = rd('./src/checks.js'), sampled = rd('./src/sampled-checks.js');

test('Settings: every provider option and the Bloom toggle are quoted as the app labels them', () => {
  const sel = html.match(/<select id="s-provider"[\s\S]*?<\/select>/)[0];
  for (const o of sel.matchAll(/<option value="\w+">([^<]+)<\/option>/g)) {
    const label = o[1].replace(/ \(.*$/, '') === 'Built-in Claude' ? o[1] : o[1];
    assert.ok(doc.includes(label) || doc.includes(label.replace(/ \(.*\)$/, '')), 'script names the option: ' + label);
  }
  assert.ok(doc.includes('**Built-in Claude (hosted page, no key)**'), 'exact Built-in Claude label');
  assert.ok(/id="s-bloom"/.test(html) && /Bloom/.test(html) && doc.includes('Bloom') && !/Loops glow off/.test(doc), 'Bloom is the Settings label');
});

test('Check step: no kept-region row is claimed unless checks.js has one; the heat and sampled rows come in the order the app shows', () => {
  const hasKeepCheck = /id:\s*'[a-z_]*keep[a-z_]*'/i.test(checks + sampled);
  assert.equal(/There is no row for the kept region/.test(doc), !hasKeepCheck, 'the script says there is no kept-region row exactly when checks.js has none');
  assert.doesNotMatch(doc, /kept region as part of the build/);
  assert.ok(checks.includes('Produces a solid body') && sampled.includes('Gap from the real parts to the wall (sampled)'));
  const step7 = doc.slice(doc.indexOf('\n7. '), doc.indexOf('\n8. '));
  const at = (t) => { const i = step7.indexOf(t); assert.ok(i > 0, 'script names ' + t); return i; };
  assert.ok(at('fits A1 mini build volume') < at('"Hottest point within limit" and "Outer surface within limit (touch)"') && at('"Outer surface within limit (touch)"; then the two sampled') < at('Parts clear of the enclosure (sampled on the real part meshes)'), 'heat rows before sampled rows');
  assert.match(doc, /With Heat 3D never run there are no heat rows at all/);
  assert.doesNotMatch(doc, /heat rows read "not run yet"|Without step 5 the heat rows/);
});

test('Step 3 waits for "ports open"; step 2 names the Replace project confirmation; no quoted voxel template line', () => {
  assert.ok(main.includes("confirmLabel: 'Replace project'") && doc.includes('**Replace project**') && /no longer the untouched starter/.test(doc));
  assert.ok(main.includes(', ports open') && /wait for the "ports open" text/.test(doc));
  assert.doesNotMatch(doc, /VOXEL <size> MM|= <n> CELLS/);
});

test('claims re-checked against two driven passes (desktop and phone) on the generated file', () => {
  const kr = rd('./src/keep-region-ui.js');
  // step 4: the chip boxes the stand-off feature wherever it sits; the old "end carrying the clamp" wording is gone
  assert.ok(kr.includes('export function clampBox') && /presetKeepBox[\s\S]{0,400}clampBox\(/.test(kr), 'the chip uses clampBox');
  assert.match(doc, /boxes the clamp-like feature[\s\S]*wherever it sits/);
  assert.doesNotMatch(doc, /picks the end of the part carrying the clamp-like feature/);
  // step 0 has no throwaway prompt; step 2 says the confirmation needs a real edit
  assert.doesNotMatch(doc, /throwaway prompt/);
  assert.match(doc, /it takes a real edit; Settings changes do not count/);
  // step 7: no sampled-failure claim, the verdict is stated for the generated file only
  assert.doesNotMatch(doc, /sampled rows about the USB connector fail/);
  assert.match(doc, /reads "1 failing": the outer-surface row/);
  assert.match(doc, /\\"incomplete: 2 not run yet\\"|"incomplete: 2 not run yet"/);
  // the "Assuming 1.0 W: change" line is conditional on Board heat being blank
  assert.match(doc, /shows only while Board heat \(step 3\) is blank/);
  // the left card is not claimed to be one fixed size; the reply drops the file extension
  assert.doesNotMatch(doc, /one fixed size/);
  assert.match(doc, /Read <file name without its extension>/);
  assert.ok(main.includes('`Read ${') || /Read \$\{/.test(main + rd('./src/pcb-ui.js')), 'the reply wording exists in the sources');
});

test('Check step: the wall row threshold follows Space around parts (clearance + part extra + 1.0), as occt/checks.js computes it, and the script says so', () => {
  const occt = rd('./src/occt/checks.js');
  assert.match(occt, /const need = enc\.clearance \+ partExtra\(pcb, c\) \+ \(c\.wall\.extra \?\? 1\.0\)/);
  assert.doesNotMatch(doc, /the number follows the Wall field/);
  assert.match(doc, /follows Space around parts, not Wall/);
  assert.match(doc, /limit 48 °C/);
});

test('step 4 row buttons and the step 1 no-key line are described as the app builds them', () => {
  const kr = rd('./src/keep-region-ui.js'), lp = rd('./src/layers-panel.js'), nk = rd('./src/nokey.js');
  // the KEEP A REGION list row: a lock button and a × (Remove) that is disabled while locked
  assert.ok(/title: 'Remove', disabled: !!f\.locked/.test(kr) && /'Unlock to edit'/.test(kr), 'the keep row: lock and a disabled-while-locked ×');
  assert.match(doc, /KEEP A REGION list the row has a lock button.*and a × button.*and × is disabled while the row is locked/s);
  // the Layers feature row: Hide, lock, More actions; Delete lives in the More tray
  assert.ok(/'More actions'/.test(lp) && /'lock'/.test(lp), 'the Layers row has a lock and More actions');
  assert.match(doc, /Layers list the row shows only three buttons, \*\*Hide \(H\)\*\*, \*\*Unlock \(L\)\*\* \(the lock\) and \*\*More actions\*\*/); // the wording follows the app's button titles (checked in the driven pass below)
  assert.match(doc, /Delete is not a row button: it is in the More tray/); assert.match(doc, /Delete, Move, Rotate and Hide disabled while the row is locked/);
  assert.doesNotMatch(doc, /\(lock and × buttons; × is disabled while locked\)/);
  // step 1: the line is shortened with an ellipsis; the tooltip holds the whole text; a tap opens it (so the script may say so), no long-press claim
  assert.ok(/text-overflow:ellipsis/.test(nk) && /title: TEXT/.test(nk) && /onclick: \(\) => expand\(\)/.test(nk), 'nokey.js: ellipsis, tooltip and tap-to-open');
  const step1 = doc.slice(doc.indexOf('\n1. '), doc.indexOf('\n2. '));
  assert.doesNotMatch(step1, /long-press/); assert.match(step1, /hover it for the whole text/); assert.match(step1, /tap it once and the hint row folds away for good while the line opens on its own row/); assert.match(step1, /tap it again to shorten it to one line/);
});

test('step 1 quotes the offline banner as offline.js words it; the phone sheet closes at the press; the phone Keep step says to tap Model', () => {
  const off = rd('./src/offline.js'), msg = rd('./src/offline-msg.js');
  // the banner: "<line>. The first visit has to be online. N of M files saved." and "Ready offline: N files, X MB"
  assert.ok(/`\$\{d\.line\}\. The first visit has to be online\. \$\{s\.done\} of \$\{s\.total \|\| '…'\} files saved\.`/.test(off), 'offline.js builds the saving banner');
  assert.ok(msg.includes("line: 'Not ready yet: stay online until this finishes'") && /Ready offline: \$\{done \|\| total\} files, \$\{mb\(st\.bytes\)\} MB/.test(msg));
  const step1 = doc.slice(doc.indexOf('\n1. '), doc.indexOf('\n2. '));
  assert.match(step1, /"Not ready yet: stay online until this finishes\. The first visit has to be online\. N of M files saved\."/);
  assert.match(step1, /"Ready offline: N files, M MB\. The first visit has to be online, and a browser may clear stored data \(Safari after about 7 days unused\)\."/);
  assert.doesNotMatch(doc, /Saved N of M files/);
  // the design button on a phone closes the sheet first, then does the work after the next paint
  assert.ok(/showSheet\('none'\); requestAnimationFrame\(\(\) => setTimeout\(go, 0\)\)/.test(main), 'design: the sheet closes at the press');
  assert.match(doc, /closes at once when you press \*\*design enclosure\*\*/); assert.doesNotMatch(doc, /about a second after you press/);
  // step 4 on a phone: the sheet hides the model, so the presenter taps Model to see the box, then reopens it for Keep it
  assert.match(doc, /On a phone the sheet hides the model: tap \*\*Model\*\* to close it and check the cyan box sits on the clamp \(Keep mode stays on\), then tap \*\*Model\*\* again to reopen the sheet\. Press \*\*Keep it\*\*/);
});

// ── The script is checked against the built app, mechanically. Every phrase the script puts in "double quotes" or **bold** must occur in what a real
// browser shows (visible text, accessible names, titles, placeholders) at the states the script visits. If the app's words change and the script does not
// follow, this test fails and names the phrase. The pass drives the whole script (desktop and phone, through the UI, on a STEP built in code): tools/demo-drive.mjs.
import path from 'node:path';
import { execSync } from 'node:child_process';
import { scriptPhrases, phraseRegex, driveScript, serveDist } from './tools/demo-drive.mjs';

// Quoted text that is not UI text, each with its reason. Anything else the script quotes must be in the app.
const NOT_UI = {
  'make it smaller': 'what the presenter types in step 6 (a model key is needed; there is no such chip)',
  'No AI key: …': 'the visible chip of the no-key line is cut with an ellipsis; its whole sentence is checked as the hover text',
};

test('phrase extraction: quotes and bold, placeholders, ellipses; a changed word is a miss', () => {
  const ph = scriptPhrases('## A\nSay "Read <file>: N solids." and **Keep it** then "x".\n## B\n"y"');
  assert.deepEqual(ph.map((p) => [p.phrase, p.section]), [['Read <file>: N solids.', 'A'], ['Keep it', 'A'], ['x', 'A'], ['y', 'B']]);
  assert.ok(phraseRegex('Read <file>: N solids.').test('Read board-in-case: 6 solids.'));
  assert.ok(phraseRegex('rear insertion path clear (...)').test('rear insertion path clear (BOARD, M3)'));
  assert.ok(phraseRegex('Keep it').test('KEEP IT') && !phraseRegex('Keep it').test('Keep them'));
  assert.ok(!phraseRegex('Hottest point ≤ limit').test('Hottest point within limit'), 'the old wording is not accepted for the new');
  assert.ok(scriptPhrases(doc).length > 100, 'the script quotes many labels');
});

let chromium = null; try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { /* no browser here */ }
test('every UI phrase the script quotes is in the built app (desktop and phone, driven through the UI)', { skip: !chromium && 'Playwright is not available', timeout: 3600000 }, async () => {
  if (!process.env.LAYERS_NO_BUILD) execSync('node build.mjs', { stdio: 'ignore', cwd: path.dirname(new URL(import.meta.url).pathname) });
  const { srv, url } = serveDist();
  const os = await import('node:os'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-script-')), stepFile = path.join(tmp, 'board-in-case.step'); // the script's own example file name: the reply quotes it
  const R = await import('replicad'), { default: initOC } = await import('replicad-opencascadejs'); R.setOC(await initOC());
  const { syntheticCaseWithHookStep } = await import('./tools/synth-case.mjs');
  fs.writeFileSync(stepFile, Buffer.from(await syntheticCaseWithHookStep(R)));
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const desktop = await driveScript({ browser, url, phone: false, stepFile });
    const phone = await driveScript({ browser, url, phone: true, stepFile });
    const small = await driveScript({ browser, url, phone: true, quick: true, vp: { width: 360, height: 740 }, stepFile });
    // the layout and text rules the demo depends on (the drive reports each break as a finding)
    assert.deepEqual([...desktop.findings, ...phone.findings, ...small.findings], [], 'no layout or text rule is broken while the script runs');
    assert.deepEqual([...desktop.errors, ...phone.errors, ...small.errors], [], 'no page errors');
    // phrases
    const join = (r) => r.corpus.join('\n');
    const all = join(desktop) + '\n' + join(phone) + '\n' + join(small), phoneOnly = join(phone) + '\n' + join(small);
    const missing = [];
    for (const { phrase, section } of scriptPhrases(doc)) {
      if (phrase in NOT_UI) continue;
      if (!phraseRegex(phrase).test(/^Phone variant/.test(section) ? phoneOnly : all)) missing.push(`${phrase}   [${section}]`);
    }
    assert.deepEqual(missing, [], 'every phrase the script quotes is shown by the app:\n  ' + missing.join('\n  '));
    // the app's words about the offline banner at its three states, with no null/undefined/NaN (the drive records every text the banner held)
    for (const r of [desktop, phone]) {
      assert.ok(r.offerBands.length && Object.values(r.offerBands[0]).every(Boolean), 'the banner showed not-ready, partial and ready states');
      assert.ok(r.banner.every((b) => !/\b(null|undefined|NaN)\b/.test(b)) && r.banner.every((b) => !/[a-z.)]OK$|finishesSaved/.test(b)), 'banner words are separated: ' + r.banner.slice(-1));
    }
    // step 1: both the no-key line and the banner are gone once Settings has been opened and closed (the script says so)
    for (const r of [desktop, phone]) assert.deepEqual(r.facts.afterSettings, { nokey: false, banner: false, hint: false });
    // numbers the script quotes (generated file, default Design settings)
    for (const r of [desktop, phone]) {
      assert.deepEqual(r.facts.keepBox, [-7, 7, 5.4, 13, -13.5, -7], 'step 4: the clamp-end box');
      assert.equal(r.facts.shellTop0, 8.4); assert.equal(r.facts.shellTop1, 13);
      assert.equal(r.facts.verdict.verdict, '1 failing'); assert.equal(r.facts.verdict.gap, 0.85);
      assert.ok(r.facts.voxelNormal < r.facts.voxelCoarse && r.facts.normalMs > r.facts.coarseMs, `step 5: Normal has a smaller voxel and takes longer (${r.facts.voxelNormal} vs ${r.facts.voxelCoarse} mm, ${r.facts.normalMs} vs ${r.facts.coarseMs} ms)`);
      assert.deepEqual(r.trayOrder.map((t) => t.replace(/[A-Z⌘⌫+]+$/, '').replace(/^(Move|Rotate|Duplicate|Copy|Hide|Unlock|Frame|Delete)\b.*/, '$1')), ['Move', 'Rotate', 'Duplicate', 'Copy', 'Hide', 'Unlock', 'Frame', 'Delete', 'Improve this…'], 'the Layers More tray order the script lists');
      assert.deepEqual(r.keptRowButtons, ['Hide (H)', 'Unlock (L)', 'More actions']);
    }
    for (const t of ['x -7..7, y 5.4..13, z -13.5..-7', 'from 8.4 to 13.0 mm', 'smallest gap 0.85 mm', 'reads "1 failing"']) assert.ok(doc.includes(t), 'the script still says: ' + t);
  } finally { await browser.close(); srv.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }
});
