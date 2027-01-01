// The bars on the screens people have, worked out from the page's own style rules: nothing may overlap, scroll out of reach or be too small
// to touch. (ui.mjs measures the same in a browser.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.src.html', import.meta.url), 'utf8'), css = html.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/\/\*[\s\S]*?\*\//g, '');
/** The rules as [media, selector list, declarations], in order. */
const rules = (() => { const out = [], go = (s, media) => { let i = 0; while (i < s.length) { const a = s.indexOf('{', i); if (a < 0) return; const head = s.slice(i, a).trim(); let d = 1, j = a + 1; while (d) { if (s[j] === '{') d++; if (s[j] === '}') d--; j++; } const body = s.slice(a + 1, j - 1); if (head.startsWith('@media')) go(body, head.slice(6).trim()); else if (!head.startsWith('@')) out.push([media, head.split(',').map((q) => q.trim()), body.split(/;(?![^(]*\))/).map((l) => { const k = l.indexOf(':'); return [l.slice(0, k).trim(), l.slice(k + 1).trim()]; }).filter(([k]) => k)]); i = j; } }; go(css, null); return out; })();
function screen({ w, h, touch }) {
  const yes = (m) => !m || m.split(',').some((one) => (one.match(/\(([^)]+)\)/g) || []).every((c) => { const [, k, v] = c.match(/\(([\w-]+):\s*([^)]+)\)/), n = parseFloat(v); return { 'max-width': w <= n, 'min-width': w >= n, 'max-height': h <= n, 'min-height': h >= n, pointer: v === (touch ? 'coarse' : 'fine') }[k] ?? false; }));
  const of = (...sel) => { const o = {}; for (const [m, list, decl] of rules) if (yes(m) && list.some((s) => sel.includes(s))) for (const [k, v] of decl) o[k] = v; return o; }, root = of(':root');
  const num = (v) => { let s = String(v), n = 0; while (/var\(/.test(s) && n++ < 50) s = s.replace(/var\((--[\w-]+)(?:,[^()]*)?\)/g, (_, k) => `(${root[k]})`); s = s.replace(/env\([^)]*\)/g, '0px').replace(/calc/g, '').replace(/(-?[\d.]+)(px|vw|dvh|vh)/g, (_, x, u) => `(${x}*${{ px: 1, vw: w / 100, vh: h / 100, dvh: h / 100 }[u]})`).replace(/min\(/g, 'Math.min(').replace(/max\(/g, 'Math.max('); return Function(`return ${s}`)(); };
  return { of, num, shown: (...sel) => of(...sel).display !== 'none' };
}
const SCREENS = { 'small phone': [320, 568, 1], 'iPhone SE': [375, 667, 1], 'iPhone SE in Safari': [375, 553, 1], 'iPhone 14': [390, 844, 1], 'large phone': [430, 932, 1], 'phone on its side': [844, 390, 1], 'small phone on its side': [667, 375, 1], 'phone on its side in Safari': [750, 342, 1], tablet: [768, 1024, 1], 'tablet on its side': [1024, 768, 1], laptop: [1280, 720, 0], desktop: [1920, 1080, 0], 'narrow window': [700, 600, 0] };
const part = (id) => html.slice(html.indexOf(`<div id="${id}"`), html.indexOf('</div>', html.indexOf(`<div id="${id}"`)));

for (const [name, [w, h, touch]] of Object.entries(SCREENS)) test(`the bars fit: ${name}, ${w} × ${h}`, () => {
  const s = screen({ w, h, touch }), ctl = s.num('var(--ctl)'), pad = s.num('var(--pad)'), gap = s.num('var(--gap)'); if (touch) assert.ok(ctl >= 44, 'large enough to touch');
  // the header: the name on the left, the buttons on the right, nothing between them overlapping, and room for "Not saved"
  const buttons = [...part('hr').matchAll(/id="(\w+)"/g)].map((m) => m[1]).filter((id) => id !== 'hr' && s.shown('.ib', '#' + id)).length, hr = buttons * ctl + (buttons - 1) * 2 + 2 * pad, x0 = s.num(s.of('#hl').left), xr = s.num(s.of('#hr').right), max = s.num(s.of('#hl')['max-width']);
  assert.ok(x0 + max <= w - xr - hr - gap + 0.5, `the name ends at ${x0 + max}, the buttons begin at ${w - xr - hr}`); const logo = s.shown('#logo') ? s.num(s.of('#logo').width) + 2 + s.num(s.of('#logo').margin.split(' ')[1]) : 0, sides = s.of('#pn').padding.split(' ').map(parseFloat), room = max - 2 * pad - logo - sides[1] - sides[3] - (s.shown('#pn .chev') ? 18 + 4 : 0); assert.ok(room >= 66, `${room} px for the name`);
  // the tools: below the header, all of them on the screen, and clear of the page bar
  const t = s.of('#tbar'), top = s.num(t.top), low = h - s.num(t.bottom), cols = s.num('var(--cols)'), tools = [...part('tbar').matchAll(/data-tool=/g)].length, tall = Math.ceil(tools / cols) * ctl + 2 * pad, tw = cols * ctl + 2 * pad;
  assert.ok(top >= s.num('var(--y0)') + ctl + 2 * pad, 'the tools start below the header'); assert.ok(tall <= low - top + 0.5, `the tools need ${tall} px and have ${low - top}`);
  const b = s.of('#bot'), botTop = h - s.num(b.bottom) - ctl - 2 * pad, left = s.num(b.left), right = w - s.num(b.right); assert.ok(low <= botTop || right <= w - xr - tw, 'the tools and the page bar do not meet'); assert.ok(botTop >= s.num('var(--y1)'), 'the page bar is below the header');
  // the page bar: everything in it at its narrowest
  const bar = part('bot'), see = (cls) => s.shown(...cls.split(/\s+/).map((c) => '.' + c)); let need = 2 * pad; for (const m of bar.matchAll(/<(button|select|label|span)\b[^>]*class="([^"]+)"[^>]*?(?:id="(\w+)")?[^>]*>/g)) { if (!see(m[2])) continue; const id = (m[0].match(/id="(\w+)"/) || [])[1]; need += 2 + (m[2].includes('gap') ? 4 : m[2].includes('ib') ? ctl : id === 'page' ? 70 : id === 'zoomv' ? (s.of('#zoomv').padding ? 48 : 76) : m[1] === 'label' ? 130 : 60); }
  const room2 = Math.min(right - left, b['max-width'] && b['max-width'] !== 'none' ? s.num(b['max-width']) : 1e9); assert.ok(need <= room2, `the page bar needs ${need} px and has ${room2}`);
  // what is left for drawing
  assert.ok(w - 22 - tw - xr >= 180, 'room to draw'); if (touch) for (const q of ['#note .ib', '.link', '.mtags button', '.tip', '.lb', '.menu button[role^=menu]']) { const o = s.of(q); assert.ok(parseFloat(o['min-height'] || o.height) >= 44, `${q} is ${o['min-height'] || o.height}`); }
});
test('type is on a short scale, corners are round the same way, and every drop-down has the same chevron', () => {
  const sizes = new Set([...css.matchAll(/font(?:-size)?:[^;}]*?([\d.]+)px/g)].map((m) => Number(m[1]))); assert.ok(Math.min(...sizes) >= 10.5, `smallest ${Math.min(...sizes)}`); assert.ok(sizes.size <= 9, [...sizes].join()); assert.match(css, /\.glass\{[^}]*border-radius:var\(--r\)/); assert.match(css, /--r:20px/);
  assert.doesNotMatch(css, /border(-(top|left|right|bottom))?:1px/, 'no hairlines'); assert.match(css, /select\{[^}]*var\(--chev\)/); assert.match(css, /\.drop\{[^}]*var\(--chev\)/); assert.match(css, /prefers-reduced-motion/);
});
test('the page lets nothing in from outside and runs no words from a file', () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]; assert.match(csp, /object-src 'none'/); assert.match(csp, /base-uri 'none'/); for (const f of ['main', 'layers', 'icon']) assert.doesNotMatch(fs.readFileSync(new URL(`../src/ui/${f}.js`, import.meta.url), 'utf8'), /innerHTML|insertAdjacentHTML|outerHTML|document\.write/, `${f}.js builds the page from elements, never from text read as HTML`);
});
