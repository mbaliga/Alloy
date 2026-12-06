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
  assert.match(doc, /Layers list the row shows only Hide, Unlock \(the lock\) and More actions/);
  assert.match(doc, /Delete is not a row button: it is in the More tray/); assert.match(doc, /Delete, Move, Rotate and Hide disabled while the row is locked/);
  assert.doesNotMatch(doc, /\(lock and × buttons; × is disabled while locked\)/);
  // step 1: the line is shortened with an ellipsis; the tooltip holds the whole text; a tap opens it (so the script may say so), no long-press claim
  assert.ok(/text-overflow:ellipsis/.test(nk) && /title: TEXT/.test(nk) && /onclick: \(\) => expand\(\)/.test(nk), 'nokey.js: ellipsis, tooltip and tap-to-open');
  const step1 = doc.slice(doc.indexOf('\n1. '), doc.indexOf('\n2. '));
  assert.doesNotMatch(step1, /long-press/); assert.match(step1, /hover it for the whole text/); assert.match(step1, /on a phone tap the words/);
});

test('step 1 quotes the offline banner as offline.js words it; the phone sheet closes at the press; the phone Keep step says to tap Model', () => {
  const off = rd('./src/offline.js'), msg = rd('./src/offline-msg.js');
  // the banner: "<line>. The first visit has to be online. N of M files saved." and "Ready offline: N files, X MB"
  assert.ok(/`\$\{d\.line\}\. The first visit has to be online\. \$\{s\.done\} of \$\{s\.total \|\| '…'\} files saved\.`/.test(off), 'offline.js builds the saving banner');
  assert.ok(msg.includes("line: 'Not ready yet: stay online until this finishes'") && /Ready offline: \$\{done \|\| total\} files, \$\{mb\(st\.bytes\)\} MB/.test(msg));
  const step1 = doc.slice(doc.indexOf('\n1. '), doc.indexOf('\n2. '));
  assert.match(step1, /"Not ready yet: stay online until this finishes\. The first visit has to be online\. N of M files saved\."/);
  assert.match(step1, /"Ready offline: N files, 34 MB\."/);
  assert.doesNotMatch(doc, /Saved N of M files/);
  // the design button on a phone closes the sheet first, then does the work after the next paint
  assert.ok(/showSheet\('none'\); requestAnimationFrame\(\(\) => setTimeout\(go, 0\)\)/.test(main), 'design: the sheet closes at the press');
  assert.match(doc, /closes at once when you press \*\*design enclosure\*\*/); assert.doesNotMatch(doc, /about a second after you press/);
  // step 4 on a phone: the sheet hides the model, so the presenter taps Model to see the box, then reopens it for Keep it
  assert.match(doc, /On a phone the sheet hides the model: tap \*\*Model\*\* to close it and check the cyan box sits on the clamp \(Keep mode stays on\), then tap \*\*Model\*\* again to reopen the sheet\. Press \*\*Keep it\*\*/);
});
