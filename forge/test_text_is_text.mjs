// Text from a package, a project, an opened file or a model's answer is text wherever it is shown: never markup of the page, a report, a drawing or a 3MF file. Two rules: the page
// makes markup from strings only where every piece is its own, and every builder of a file is fed hostile text in every field. Runs headless. Run: node --test test_text_is_text.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { linePlot } from './src/analysis/line-plot.js';
import { finalizeResult, validateResult } from './src/analysis/result.js';
import { buildReportHtml, spaceHtml } from './src/report-html.js';
import { spaceReport, boxMesh } from './src/space-report.js';
import { renderSvg } from './src/tools/render-svg.js';
import { export3MF } from './src/export-3mf.js';

const EVIL = 'J"\'><img src=x onerror=alert(1)><script>alert(2)</script><i a="';
/** Nothing of EVIL is markup in here: no tag it opens, no attribute it closes. */
const clean = (html, what) => { assert.doesNotMatch(html, /<img src=x|<script|<i a=/, what); for (const [, attrs] of html.matchAll(/<[a-z][\w:-]*((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>/gi)) assert.doesNotMatch(attrs.replace(/="[^"]*"/g, ''), /onerror|onclick|onload/i, what); const bare = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<!doctype html>|<\?xml[^>]*>/gi, '').replace(/<\/?[a-z][\w:-]*(?:\s+[\w:-]+="[^"]*"|\s+[\w:-]+)*\s*\/?>/gi, ''); assert.doesNotMatch(bare, /[<>]/, `${what}: a tag that is not one of ours`); };
/** The same data with the text put into one field after another, whatever was in it (a file can hold text where a number belongs), and into all text fields at once. */
function* hostile(data) {
  const paths = []; const walk = (v, p) => { if (v && typeof v === 'object' && !ArrayBuffer.isView(v)) for (const k of Object.keys(v)) walk(v[k], [...p, k]); else if (typeof v === 'string' || typeof v === 'number') paths.push([p, typeof v]); }; walk(data, []);
  const put = (d, p) => { let o = d; for (const k of p.slice(0, -1)) o = o[k]; o[p[p.length - 1]] = EVIL; return d; }, copy = () => structuredClone(data);
  for (const [p] of paths) yield [p.join('.'), put(copy(), p)];
  const all = copy(); for (const [p, t] of paths) if (t === 'string') put(all, p); yield ['every text at once', all];
}

test('the page makes markup from strings only where every piece is its own', () => {
  const OWN = [/^iconSvg\((?:'[a-z0-9-]+'|name|icon|el\.dataset\.ic), [^)]*\)+$/, /^DISC$/, /^''$/, /^spaceHtml\(/, /^paneDocument\(/, /^`<svg class="ic"[^`]*\$\{ICONS\[/]; let seen = 0;
  const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' || e.name === 'dist' ? [] : e.isDirectory() ? files(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : []));
  for (const f of [...files('src'), ...files('../packages/core/src'), ...files('../packages/pwa')]) for (const m of readFileSync(f, 'utf8').matchAll(/\.(?:innerHTML|outerHTML|srcdoc)\s*\+?=(?!=)\s*([^;]+)|\.insertAdjacentHTML\(\s*'[a-z]+'\s*,\s*([^;]+)|\b(document\.write|createContextualFragment|parseFromString|setHTMLUnsafe)\b/g)) { seen++; const v = (m[1] || m[2] || m[3]).trim(); assert.ok(OWN.some((re) => re.test(v)), `${f}: ${v.slice(0, 120)}`); }
  assert.ok(seen > 8); const page = readFileSync('index.src.html', 'utf8'), csp = /Content-Security-Policy" content="([^"]+)"/.exec(page)[1];
  assert.match(csp, /script-src-attr 'none'/); assert.match(csp, /object-src 'none'/); assert.doesNotMatch(page, /<[a-z][^>]*\son[a-z]+=/i, 'no event written as an attribute, which that policy would stop'); for (const m of page.matchAll(/<script\b([^>]*)>/g)) assert.match(m[1], /\bsrc=/);
  for (const d of readdirSync('examples/ext', { withFileTypes: true })) if (d.isDirectory()) for (const f of readdirSync(`examples/ext/${d.name}`)) if (f.endsWith('.html')) assert.doesNotMatch(readFileSync(`examples/ext/${d.name}/${f}`, 'utf8'), /<[a-z][^>]*\son[a-z]+=/i, `${d.name}/${f}`);
});
test('the curves beside a result: the names a package gives are text and attributes of nodes, never read as markup', () => {
  class Node { constructor(tag) { this.tag = tag; this.at = {}; this.kids = []; this.textContent = ''; } setAttribute(k, v) { this.at[k] = v; } append(...k) { this.kids.push(...k); } set innerHTML(v) { throw new Error('markup from a string'); } }
  const before = globalThis.document; globalThis.document = { createElementNS: (ns, t) => { assert.equal(ns, 'http://www.w3.org/2000/svg'); return new Node(t); } };
  try {
    const r = finalizeResult({ summary: [{ metric: 'm', value: 1, unit: 'N' }], warnings: [], fields: [], flags: [], validity: 'estimate', series: [{ name: EVIL, x: EVIL, y: EVIL, scale: 'loglog', xs: [1, 2], ys: [1, 2], marks: [{ x: 1, label: EVIL.slice(0, 40) }] }] }, { id: 'a.b/c', version: '1', inputsHash: 'h', warnings: [] }); validateResult(r, {}); const c = r.series[0];
    const s = linePlot({ w: 100, h: 50, label: `${c.name} against ${c.x}`, points: [[0, 1], [10, 2.04]], ticks: c.marks.map((m) => ({ x: 5, text: m.label })) });
    assert.equal(s.at['aria-label'], `${EVIL} against ${EVIL}`); assert.equal(s.kids[0].at.points, '0.0,1.0 10.0,2.0'); assert.deepEqual(s.kids.map((k) => k.tag), ['polyline', 'line', 'text']); assert.equal(s.kids[2].textContent, EVIL.slice(0, 40));
  } finally { globalThis.document = before; }
  for (const f of ['ui', 'durability-ui']) assert.match(readFileSync(`src/analysis/${f}.js`, 'utf8'), /linePlot\(\{/);
});
test('the printed report, the space report and the drawings hold hostile text in any field as text', async () => {
  const PX = 'data:image/png;base64,AA==', c = (x0, y0, z0, x1, y1, z1) => boxMesh([x0, x1, y0, y1, z0, z1]);
  const data = { name: 'n', when: 0, kernel: 'occt', edition: 'Alloy Forge Paid', ghost: true, subject: 's', frame: 'f', images: [{ id: 'iso', label: 'Iso', src: PX }],
    card: { passed: false, failed: ['w'], checks: [{ id: 'a:b', label: 'Wall', pass: true, detail: 'ok', validity: 'estimate', severity: 'hard' }, { id: 'c', label: 'Fits', pass: false, detail: 'no', severity: 'advisory' }] },
    size: { envelope_mm: [40, 30, 20], plastic_mm3: 9000, density: 1.24, density_text: 'd', mass_g: 11, original: { envelope_mm: [70, 46, 26], plastic_mm3: 22000 }, bodies: [{ name: 'Shell', size_mm: [40, 30, 20], volume_mm3: 8000, mass_g: 9.9, material: 'pla' }] },
    heat: [{ target: 't', power_W: 1, assumed: true, use: 'u', useAssumed: true }], conditions: { ambient_C: 25, note: 'c' }, analyses: [{ id: 'x/heat', label: 'Heat', validity: 'estimate', verdict: 'v', level: 'ok', summary: [{ label: 'l', value: 'v', unit: 'C' }], assumptions: [{ text: 't', assumed: true }], warnings: ['w'] }], warnings: ['w'] };
  let n = 0, threw = 0; const each = (d, make) => { for (const [where, bad] of hostile(d)) { let out; try { out = make(bad); } catch (_) { threw++; continue; } n++; clean(out, where); } };
  clean(buildReportHtml(data), 'as it is'); each(data, buildReportHtml); assert.ok(n > 40, `${n} fields tried, ${threw} refused`);
  const lid = c(0, 0, 28, 60, 40, 30), shell = [c(0, 0, 0, 60, 40, 2), c(0, 0, 2, 2, 40, 28), c(58, 0, 2, 60, 40, 28), c(2, 0, 2, 58, 2, 28), c(2, 38, 2, 58, 40, 28)];
  const join = (l) => { const pos = [], idx = []; for (const m of l) { const o = pos.length / 3; pos.push(...m.pos); for (const i of m.idx) idx.push(i + o); } return { pos: Float64Array.from(pos), idx: Uint32Array.from(idx) }; };
  const sp = await spaceReport({ enclosure: [{ name: 'Shell', ...join([...shell, lid]) }], parts: [{ name: 'U1', ...c(10, 10, 4, 20, 20, 12) }, { name: 'U2', ...c(30, 10, 4, 40, 20, 12) }], density: 1.24, printVolume: [180, 180, 180] }, { maxCells: 40000, tick: () => Promise.resolve() });
  n = 0; each(JSON.parse(JSON.stringify(sp)), (d) => spaceHtml(d, { subject: EVIL })); assert.ok(n > 20, `${n} fields of the space report tried, ${threw} refused`);
  clean(renderSvg([{ name: EVIL, color: EVIL, mesh: { pos: Float32Array.from(lid.pos), idx: Uint32Array.from(lid.idx) } }], { view: 'iso', title: EVIL }), 'a drawing'); clean(renderSvg([], { view: 'top', title: EVIL }), 'an empty drawing');
});
test('3MF: a name of our own has a namespace declared on the model, every plain name is one the core specification defines, and no name comes twice', () => {
  const cube = (() => { const c = []; for (let i = 0; i < 8; i++) c.push(i & 1 ? 9 : 0, i & 2 ? 9 : 0, i & 4 ? 9 : 0); return { pos: Float32Array.from(c), idx: Uint32Array.from([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]) }; })();
  const { bytes } = export3MF([{ name: 'A <b> & "c" \u0001 \ud83d', mesh: cube }], { name: 'Tom & "J" \u0002', features: [], settings: {} }), xml = new TextDecoder().decode(bytes), model = /<model [^>]*>/.exec(xml)[0];
  const KNOWN = ['Title', 'Designer', 'Description', 'Copyright', 'LicenseTerms', 'Rating', 'CreationDate', 'ModificationDate', 'Application'], names = [...xml.matchAll(/<metadata name="([^"]*)"/g)].map((m) => m[1]); assert.equal(names.length, 3);
  for (const n of names) if (n.includes(':')) assert.match(model, new RegExp(`xmlns:${n.split(':')[0]}="[^"]+"`), n); else assert.ok(KNOWN.includes(n), `${n} needs a namespace`);
  assert.equal(new Set(names).size, names.length); assert.match(xml, /name="A &lt;b&gt; &amp; &quot;c&quot;  "/); assert.doesNotMatch(xml.slice(xml.indexOf('<model'), xml.indexOf('</model>')), /[\x00-\x08\ud800-\udfff]/);
});
