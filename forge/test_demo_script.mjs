// The client demo script (docs/DEMO_SCRIPT.md) must quote what the app shows. Headless: the labels it names are looked up in the sources.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const doc = fs.readFileSync(new URL('../docs/DEMO_SCRIPT.md', import.meta.url), 'utf8');
const rd = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const html = rd('./index.src.html'), main = rd('./src/main.js'), checks = rd('../packages/core/src/checks.js'), sampled = rd('./src/sampled-checks.js');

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

test('Step 3 waits for the "Wrapped …" sentence the card shows (not text behind DETAILS); step 2 names the Replace project confirmation; no quoted voxel template line', () => {
  assert.ok(main.includes("confirmLabel: 'Replace project'") && doc.includes('**Replace project**') && /no longer the untouched starter/.test(doc));
  assert.ok(rd('../packages/core/src/device.js').includes('return `Wrapped ${kept} part') && /wait for the reply to read "Wrapped …" before step 4 \(it shows on the card itself, no need to open DETAILS/.test(doc));
  assert.doesNotMatch(doc, /wait for the "ports open" text|reads "ports open"/, 'the old cue sat behind DETAILS');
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
  const occt = rd('../packages/kernel/src/occt/checks.js');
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
  const off = rd('./src/offline.js'), msg = rd('../packages/pwa/src/offline-words.js');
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

/** The lists the script gives in order, parsed from its text. */
function orderedLists(d) {
  const step = (n) => d.slice(d.indexOf(`\n${n}. `), d.indexOf(`\n${n + 1}. `)), quoted = (t) => [...t.matchAll(/"([^"\n]+)"/g)].map((m) => m[1]), bold = (t) => [...t.matchAll(/\*\*([^*\n]+)\*\*/g)].map((m) => m[1]);
  const s7 = step(7), inOrder = s7.slice(s7.indexOf('these rows in order:'), s7.indexOf('With Heat 3D never run')), four = s7.slice(s7.indexOf('there are four heat rows:'), s7.indexOf('from Heat 3D'));
  const style = bold(step(3).match(/\*\*Style\*\*: ([^(]+)\(/)[1]);
  const modelFor = step(0).match(/The \*\*Model\*\* field shows only for these: ([^(]+?) \(/)[1].split(/, | and /);
  const waitCue = step(3).match(/wait for the reply to read "([^"]+)"/)[1];
  const phone = d.slice(d.indexOf('## Phone variant')), phoneChips = bold(phone.match(/in this order: ((?:\*\*[^*]+\*\*(?:, )?)+)/)[1]);
  return { rows: quoted(inOrder), fourHeat: quoted(four), style, modelFor, waitCue, phoneChips };
}
/** The script's ordered rows against the pane's: per-part rows collapse to one PART token; the heat pair widens to the four rows when Heat ran too. Returns the mismatches (empty when they agree). */
function rowsAgainst(docRows, appRows) {
  const lists = orderedLists(doc), part = (t) => /^no interference: |^wall around /.test(t);
  const collapse = (xs, isPart) => xs.reduce((o, x) => { const t = isPart(x) ? 'PART' : x; if (!(t === 'PART' && o[o.length - 1] === 'PART')) o.push(t); return o; }, []);
  let want = collapse(docRows, (x) => /<part>/.test(x));
  const app = collapse(appRows, part);
  if (app.some((x) => /^Hottest part within limit$/.test(x))) { const i = want.indexOf('Hottest point within limit'); want = [...want.slice(0, i), ...lists.fourHeat, ...want.slice(i + 2)]; }
  const out = []; for (let i = 0; i < Math.max(want.length, app.length); i++) { const w = want[i], a = app[i]; if (w === undefined || a === undefined || !(w === 'PART' ? a === 'PART' : phraseRegex(w).test(a) && phraseRegex(w).exec(a).index === 0)) out.push(`#${i + 1}: script "${w}" vs app "${a}"`); }
  return out;
}

/**
 * Step 7's per-part rows against the pane: every part has "no interference: <part>"; the script says which parts also have "wall around <part> >= …"
 * (per part, or only per part that stays inside). `sticks` = the parts that stick out through an opening. Returns the mismatches.
 */
function wallRowsAgainst(d, appRows, sticks) {
  const s7 = d.slice(d.indexOf('\n7. '), d.indexOf('\n8. ')), insideOnly = /per part that stays inside, "wall around <part>/.test(s7), out = []; // CR-1 8a: every part has its wall row again (a part through its opening is measured outside it)
  for (const r of appRows) {
    const m = /^no interference: (.+)$/.exec(r); if (!m) continue;
    const has = appRows.some((x) => x.startsWith(`wall around ${m[1]} >= `)), want = !(insideOnly && sticks.includes(m[1]));
    if (has !== want) out.push(`${m[1]}: the script ${want ? 'lists' : 'leaves out'} its wall row, the app ${has ? 'shows' : 'has none'}`);
  }
  return out;
}
/** The phone sheet's icon tabs the script names ("icon tabs Layers, Params, Check;"). */
const sheetTabsOf = (d) => d.match(/bottom sheet with icon tabs ([^;.(]+)[;.]/)[1].trim().split(/, | and /);
/** The step 3 headline the script quotes, matched against the whole card line (nothing before or after it). */
const wholeWrapOf = (d) => d.match(/DETAILS holds the whole sentence: "(Wrapped N parts[^"]+)"/)[1];
const headlineOf = (d) => { const s3 = d.slice(d.indexOf('\n3. '), d.indexOf('\n4. ')); return s3.match(/"(Wrapped N parts[^"]+)"/)[1]; };
const whole = (phrase, t) => new RegExp('^' + phraseRegex(phrase).source + '\\.?$', 'i').test(t);

test('step 3 and step 7 words: the headline is the one sentence, DETAILS says the recess, the wall rows follow the script', () => {
  const H = headlineOf(doc), D = wholeWrapOf(doc), card = 'Wrapped 4 parts. Every port is reachable.'; assert.ok(whole(H, card)); assert.ok(!whole(H, card + ' Inside the outer face.'), 'a further sentence on the card is caught');
  // r19 Q9: a tip 1.9 mm in is not said to stick out; the card says it is reachable, how deep and why (the app's sentence on the generated file)
  const app = 'Wrapped 4 parts, the usb c receptacle with a very long manufacturer part name reachable through an opening, 1.9 mm below the surface (the board ends 2.6 mm short of the face); 45.2 x 13.0 x 31.6 mm against the old case 52.0 x 16.0 x 32.0; say organic or slimmer to change.';
  assert.ok(whole(D, app));
  assert.ok(!whole(D, app + ' Inside the outer face: the usb c receptacle 1.9 mm in (the board reaches as far); the opening stays open.'), 'a second sentence after it is caught (dry run 0, step 3)');
  assert.ok(phraseRegex('<part> reachable through an opening, <depth> mm below the surface (<why>)').test(app), 'the script quotes the recess wording DETAILS uses');
  assert.match(doc, /"Inside the outer face: <part> <depth> mm in \(<why>\); the opening stays open\."/, 'the script quotes the DETAILS line');
  const rows = ['no interference: BOARD', 'wall around BOARD >= 2.0 mm', 'no interference: USB', 'no interference: NUT', 'wall around NUT >= 2.0 mm'];
  // CR-1 8a: a part that sticks out keeps its wall row, measured outside its opening, as the script says
  assert.deepEqual(wallRowsAgainst(doc, [...rows, 'wall around USB >= 2.0 mm'], ['USB']), [], 'a part that sticks out has its wall row, as the script says');
  assert.notDeepEqual(wallRowsAgainst(doc, rows, ['USB']), [], 'a missing wall row for a part that sticks out is caught');
  assert.notDeepEqual(wallRowsAgainst(doc, [...rows, 'wall around USB >= 2.0 mm'].filter((r) => r !== 'wall around NUT >= 2.0 mm'), ['USB']), [], 'a missing wall row for a part inside is caught');
  assert.match(doc, /its wall is measured outside that opening/);
  assert.ok(whole('<temp> °C, limit 48 °C · estimate'.replace(/^/, '<metric> '), 'Outer surface (touch) 49 °C, limit 48 °C · estimate'));
  assert.match(doc, /The outer-surface detail reads "<temp> °C, limit 48 °C · estimate"/);
  assert.deepEqual(sheetTabsOf(doc), ['Layers', 'Params', 'Check']);
});

test('ordered lists: the parser reads the rows, the heat rows, the Style options, the Model providers, the wait cue and the phone chips from the script', () => {
  const L = orderedLists(doc);
  assert.deepEqual(L.style, ['plain', 'tapered', 'cell pattern', 'organic']);
  assert.ok(L.rows.indexOf('Every kept part is inside') === L.rows.indexOf('rear insertion path clear (...)') + 1 && L.rows.indexOf('fits A1 mini build volume (180³)') === L.rows.indexOf('Every kept part is inside') + 1, 'the kept-part row in its place: ' + L.rows.join(' | '));
  assert.deepEqual(L.fourHeat, ['Hottest part within limit', 'Outer surface within limit (touch)', 'Hottest point within limit', 'Outer surface within limit (touch)']);
  assert.deepEqual(L.phoneChips, ['Undo', 'Slimmer', 'Organic', 'Roomier', 'Heat', 'Make smaller', 'Point', 'More analyses']);
  assert.equal(L.waitCue, 'Wrapped …'); assert.deepEqual(L.modelFor, ['Anthropic key', 'Alloy credits code', 'Local server', 'OpenAI-compatible']);
  // the matcher: order matters, a missing or extra row is named
  const good = ['All features built', 'Produces a valid solid body', 'no interference: A', 'wall around A >= 2.0 mm', 'no interference: B', 'wall around B >= 2.0 mm', 'every part that sticks out has an opening through the wall', 'rear insertion path clear (BOARD)', 'Every kept part is inside', 'fits A1 mini build volume (180³)', 'every body is one solid (no stray pieces)', 'solid bodies are valid', 'Hottest point within limit', 'Outer surface within limit (touch)', 'Parts clear of the enclosure (sampled on the real part meshes)', 'Gap from the real parts to the wall (sampled)'];
  assert.deepEqual(rowsAgainst(L.rows, good), []);
  assert.notDeepEqual(rowsAgainst(L.rows, good.filter((x) => x !== 'Every kept part is inside')), [], 'a missing row is caught');
  const swapped = good.slice(); [swapped[8], swapped[9]] = [swapped[9], swapped[8]]; assert.notDeepEqual(rowsAgainst(L.rows, swapped), [], 'a row out of order is caught');
  // the Style list and the Model providers are the app's (from the sources)
  const pu = rd('./src/pcb-ui.js'); assert.deepEqual([...pu.match(/id: 'd-style'[\s\S]*?\]\.map/)[0].matchAll(/\['\w+', '([^']+)'\]/g)].map((m) => m[1]), L.style);
  assert.match(main, /\$\('#s-aibox'\)\.hidden = \['rules', 'claude', 'device'\]\.includes\(prov\)/, 'the Model field (in #s-aibox) hides for No AI, Built-in Claude and This device only');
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
      assert.equal(r.facts.verdict.verdict, '1 failing'); assert.equal(r.facts.verdict.gap, 0.32);
      assert.ok(r.facts.voxelNormal < r.facts.voxelCoarse && r.facts.normalMs > r.facts.coarseMs, `step 5: Normal has a smaller voxel and takes longer (${r.facts.voxelNormal} vs ${r.facts.voxelCoarse} mm, ${r.facts.normalMs} vs ${r.facts.coarseMs} ms)`);
      assert.deepEqual(r.trayOrder.map((t) => t.replace(/(?:Ctrl\+[A-Z]|Delete|[A-Z⌘⌫]+)$/, '').replace(/^(Move|Rotate|Duplicate|Copy|Hide|Unlock|Frame|Delete)\b.*/, '$1') || 'Delete'), ['Move', 'Rotate', 'Duplicate', 'Copy', 'Hide', 'Unlock', 'Frame', 'Delete', 'Improve this…'], 'the Layers More tray order the script lists');
      assert.deepEqual(r.keptRowButtons, ['Hide (H)', 'Unlock (L)', 'More actions']);
    }
    for (const t of ['the USB connector sits 1.9 mm in', 'Space around parts plus Wall, 2.6 mm', 'x -7..7, y 5.4..13, z -13.5..-7', 'from 8.4 to 13.0 mm', 'smallest gap 0.32 mm', 'reads "1 failing"']) assert.ok(doc.includes(t), 'the script still says: ' + t);
    // ORDERED lists and listed options, checked against what the app showed (a phrase that exists somewhere is not enough: dry runs 0 and 1)
    for (const r of [desktop, phone]) {
      const lists = orderedLists(doc), T = r === desktop ? 'desktop' : 'phone';
      assert.deepEqual(r.facts.styleOptions, lists.style, `${T}: step 3 names exactly the Style options, in order`);
      assert.deepEqual(Object.entries(r.facts.modelField).filter(([, on]) => on).map(([o]) => lists.modelFor.find((n) => o.startsWith(n)) || o), lists.modelFor, `${T}: step 0 lists exactly the providers that show the Model field`);
      assert.ok(phraseRegex(lists.waitCue).test(r.facts.designedReply) && phraseRegex(lists.waitCue).exec(r.facts.designedReply).index === 0, `${T}: step 3's wait cue "${lists.waitCue}" is what the card shows: "${r.facts.designedReply}"`);
      assert.deepEqual(rowsAgainst(lists.rows, r.facts.checkRows), [], `${T}: step 7's rows, in order, are the pane's rows: ${r.facts.checkRows.join(' | ')}`);
      assert.deepEqual(wallRowsAgainst(doc, r.facts.checkRows, r.facts.sticksOut), [], `${T}: step 7's wall rows per part: ${r.facts.checkRows.join(' | ')}`);
      assert.ok(whole(headlineOf(doc), r.facts.designedReply), `${T}: step 3's card line is the one sentence the script quotes, nothing more: "${r.facts.designedReply}"`);
      assert.ok(r.facts.designedDetails.some((t) => whole('Inside the outer face: <part> <depth> mm in (<why>); the opening stays open.', t)), `${T}: DETAILS says the recess: ${JSON.stringify(r.facts.designedDetails)}`);
      assert.deepEqual(r.facts.recess.map((x) => [x.tip, x.gap]), [[1.9, 2.6]], `${T}: the USB connector sits 1.9 mm in, the board edge 2.6 mm short of the rear face (as the script says)`);
      const outer = r.facts.checkDetails.filter(([n]) => n === 'Outer surface within limit (touch)');
      assert.ok(outer.length && outer.every(([, t]) => whole('<metric> <temp> °C, limit 48 °C · estimate', t.trim())), `${T}: the outer-surface detail reads as the script says: ${JSON.stringify(outer)}`);
    }
    assert.deepEqual(phone.facts.replyChips, orderedLists(doc).phoneChips, 'the phone variant lists the reply chips after a design, in order');
    assert.deepEqual(phone.facts.sheetTabs, sheetTabsOf(doc), 'the phone variant names exactly the sheet\'s icon tabs (dry run 1: it named an Inspect tab that never shows)');
    const three = ['Slimmer', 'Organic', 'Roomier'], ph = orderedLists(doc).phoneChips;
    assert.deepEqual(desktop.facts.replyChips, [...ph.filter((c) => !three.includes(c)), ...three], 'desktop: the three levers come after More analyses, as the script says');
  } finally { await browser.close(); srv.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }
});
