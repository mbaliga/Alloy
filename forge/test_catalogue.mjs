// Settings > Extensions lists the packages that ship with Forge from src/ext/catalogue.js. Pure and fast: node --test test_catalogue.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CATALOGUE, PACKED, ICON_MAX, iconUrl } from './src/ext/catalogue.js';
import { loadPackage } from '../packages/core/src/ext/loader.js';
import { packDir } from './tools/pack-ext.mjs';

const dirs = fs.readdirSync('examples/ext').filter((d) => fs.existsSync(`examples/ext/${d}/alloy-extension.json`));
const manifest = (d) => JSON.parse(fs.readFileSync(`examples/ext/${d}/alloy-extension.json`, 'utf8'));

test('every package in examples/ext is listed once, with its own name and version', () => {
  assert.deepEqual([...PACKED].sort(), dirs.sort()); assert.equal(new Set(PACKED).size, PACKED.length);
  for (const x of CATALOGUE.flatMap((g) => g.items)) {
    const m = manifest(x.dir); assert.equal(m.id, 'xyz.mdhv.' + x.dir); assert.equal(x.name, m.name); assert.equal(x.v, m.version, `${x.dir}: the catalogue says another version`);
    assert.ok(x.what.length <= 50, `${x.dir}: one short line`); assert.doesNotMatch(x.what, /[.—]$/);
  }
});

test('every package but the samples opens with its own icon, and says in plain words what it does', async () => {
  const seen = new Set();
  for (const d of dirs) {
    const p = await loadPackage(await packDir(`examples/ext/${d}`)), url = iconUrl(p.files); if (d.startsWith('sample-')) { assert.equal(url, ''); continue; }
    assert.match(url, /^data:image\/svg\+xml;base64,/, d); assert.ok(!seen.has(url), `${d}: an icon of its own`); seen.add(url);
    const svg = Buffer.from(url.split(',')[1], 'base64').toString(); assert.doesNotMatch(svg, /<(script|image|text|foreignObject|use)\b|href=|\bon\w+=/, `${d}: shapes only`);
    const t = p.manifest.description; assert.ok(t.length >= 60 && t.length <= 230, `${d}: ${t.length} characters`); assert.doesNotMatch(t, /^(A|An) (template|plugin|extension|style pack)\b|—/i, d);
  }
});

test('iconUrl: an SVG first, a PNG next, and nothing for a package without one or with one that is too large', () => {
  const b = (n) => new Uint8Array(n).fill(65);
  assert.match(iconUrl(new Map([['icon.png', b(3)], ['icon.svg', b(3)]])), /^data:image\/svg\+xml;base64,QUFB$/); assert.match(iconUrl(new Map([['icon.png', b(20000)]])), /^data:image\/png/);
  assert.equal(iconUrl(new Map([['icon.svg', b(ICON_MAX + 1)]])), ''); assert.equal(iconUrl(new Map()), ''); assert.equal(iconUrl(null), '');
});
