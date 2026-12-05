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
