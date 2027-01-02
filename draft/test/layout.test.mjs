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
  return { of, num, yes, shown: (...sel) => of(...sel).display !== 'none' };
}
const SCREENS = { 'small phone': [320, 568, 1], 'iPhone SE': [375, 667, 1], 'iPhone SE in Safari': [375, 553, 1], 'iPhone 14': [390, 844, 1], 'large phone': [430, 932, 1], 'phone on its side': [844, 390, 1], 'small phone on its side': [667, 375, 1], 'phone on its side in Safari': [750, 342, 1], tablet: [768, 1024, 1], 'tablet on its side': [1024, 768, 1], laptop: [1280, 720, 0], desktop: [1920, 1080, 0], 'narrow window': [700, 600, 0] };
const part = (id) => html.slice(html.indexOf(`<div id="${id}"`), html.indexOf('</div>', html.indexOf(`<div id="${id}"`)));

/** Where the bars and cards stand, worked out from the rules: { left, top, right, bottom } each, with whatever a state hides left out. */
function boxes(s, { w, h, state = [] }) {
  const ctl = s.num('var(--ctl)'), pad = s.num('var(--pad)'), bar = ctl + 2 * pad, V = (v) => s.num(v), up = w <= 699 && h >= 521, flat = h <= 520, out = {}, side = (o, k) => (o[k] && o[k] !== 'auto' ? V(o[k]) : null);
  const hr = s.of('#hr'), buttons = [...part('hr').matchAll(/id="(\w+)"/g)].map((m) => m[1]).filter((id) => id !== 'hr' && s.shown('.ib', '#' + id)).length, hrw = buttons * ctl + (buttons - 1) * V(s.of('.top').gap) + 2 * pad, top = V(s.of('.top').top);
  out.hr = { left: w - V(hr.right) - hrw, right: w - V(hr.right), top, bottom: top + bar }; out.hl = { left: V(s.of('#hl').left), right: V(s.of('#hl').left) + V(s.of('#hl')['max-width']), top, bottom: top + bar };
  const t = s.of('#tbar'), cols = V('var(--cols)'), low = h - V(t.bottom); if (up) out.tbar = { left: V(t.left), right: w - V(t.right), top: low - V(t.height), bottom: low }; else { const tall = Math.ceil(11 / cols) * ctl + 2 * pad, room = low - V(t.top), y = V(t.top) + (room - tall) / 2; out.tbar = { left: w - V(t.right) - cols * ctl - 2 * pad, right: w - V(t.right), top: y, bottom: y + tall }; }
  const b = s.of('#bot'), bl = V(b.left), br = w - V(b.right), need = barNeeds(s, ctl, pad), bw = b.width === 'auto' ? br - bl : Math.min(need, br - bl, b['max-width'] && b['max-width'] !== 'none' ? V(b['max-width']) : 1e9), bx = bl + (br - bl - bw) / 2; out.bot = { left: bx, right: bx + bw, top: h - V(b.bottom) - bar, bottom: h - V(b.bottom) };
  for (const id of state) { // a card at its tallest
    const o = s.of('.card', ...(['sheet', 'params', 'boxcard'].includes(id) ? ['.side'] : []), '#' + id), L = side(o, 'left'), R = side(o, 'right'), W = o.width && o.width !== 'auto' ? V(o.width) : w - L - R, most = o['max-width'] && o['max-width'] !== 'none' ? V(o['max-width']) : 1e9, x0 = L !== null ? L : w - R - W, W2 = Math.min(W, most), x = x0 + (W - W2) / 2, tall = V(o['max-height']), T = side(o, 'top'), y = T !== null ? T : h - V(o.bottom) - tall; out[id] = { left: x, right: x + W2, top: y, bottom: y + tall };
  }
  const gone = (id) => rules.some(([m, list, decl]) => s.yes(m) && list.includes(`body.sheet #${id}`) && decl.some(([k, v]) => k === 'visibility' && v === 'hidden')); if (state.length && (up || flat)) for (const id of ['hl', 'tbar', 'bot']) if (gone(id)) delete out[id]; return { out, need };
}
/** How wide the page bar is when everything in it is at its narrowest. */
function barNeeds(s, ctl, pad) { const see = (cls) => s.shown(...cls.split(/\s+/).map((c) => '.' + c)); let need = 2 * pad; for (const m of part('bot').matchAll(/<(button|select|label|span)\b[^>]*class="([^"]+)"[^>]*>/g)) { if (!see(m[2]) || /dimmed/.test(m[2])) continue; const id = (m[0].match(/id="(\w+)"/) || [])[1]; need += 2 + (m[2].includes('gap') ? 4 : m[2].split(' ').includes('ib') ? ctl : id === 'page' ? 78 : id === 'zoomv' ? (s.of('#zoomv').padding ? 48 : 76) : m[1] === 'label' ? 130 : 60); } return need; }
const meet = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

for (const [name, [w, h, touch]] of Object.entries(SCREENS)) test(`the bars fit: ${name}, ${w} × ${h}`, () => {
  const s = screen({ w, h, touch }), ctl = s.num('var(--ctl)'), pad = s.num('var(--pad)'), gap = s.num('var(--gap)'), up = w <= 699 && h >= 521; if (touch) assert.ok(ctl >= 44, 'large enough to touch');
  const { out, need } = boxes(s, { w, h }), { hl, hr, tbar, bot } = out, list = Object.entries(out); for (const [a, p] of list) { assert.ok(p.left >= 0 && p.top >= 0 && p.right <= w + 0.5 && p.bottom <= h + 0.5, `${a} is on the screen: ${JSON.stringify(p)}`); for (const [b, q] of list) if (a < b) assert.ok(!meet(p, q), `${a} and ${b} meet: ${JSON.stringify([p, q])}`); }
  assert.ok(hl.right <= hr.left - gap + 0.5, 'a gap between the two parts of the header'); assert.ok(need <= bot.right - bot.left + 0.5, `the page bar needs ${need} px and has ${bot.right - bot.left}`);
  // room for the drawing's name, or for "Not saved" above it
  const logo = s.shown('#logo') && s.of('#logo').position !== 'absolute' ? s.num(s.of('#logo').width) + 2 + s.num(s.of('#logo').margin.split(' ')[1]) : 0, sides = s.of('#pn').padding.split(' ').map(parseFloat), room = hl.right - hl.left - 2 * pad - logo - sides[1] - (sides[3] ?? sides[1]) - (s.shown('#pn .chev') ? 18 : 0); assert.ok(room >= (w < 360 ? 66 : 92), `${room} px for the name`);
  // the tools: a row with names on a phone, each wide enough for its name; else all of them in the height there is
  const tools = [...part('tbar').matchAll(/<button class="([^"]+)"[^>]*?(?:data-tool|id)="(\w+)"[^]*?<span class="tw">(\w+)<\/span>/g)].map((m) => ({ cls: m[1], word: m[3] })); assert.equal(tools.length, 12);
  if (up) { const shown = tools.filter((t) => !t.cls.includes('more') && !(w <= 339 && t.cls.includes('tight'))), wide = shown.reduce((a, t) => a + Math.max(44, t.word.length * 5.8), 2 * pad); assert.ok(wide <= tbar.right - tbar.left, `the tools need ${wide} px and have ${tbar.right - tbar.left}`); assert.ok(shown.length >= 6 && shown.at(-1).word === 'More'); assert.ok(tbar.bottom - tbar.top - 2 * pad >= 44); assert.deepEqual([tbar.left, tbar.right], [bot.left, bot.right], 'the two rows are one column'); }
  else assert.ok(tbar.bottom <= h - s.num(s.of('#tbar').bottom) + 0.5 && tbar.top >= s.num('var(--y1)') - 0.5, `the tools need ${tbar.bottom - tbar.top} px`);
  // what is left for drawing
  assert.ok((up ? w - 22 : tbar.left - 22) >= 180 && (up ? tbar.top : bot.top) - hr.bottom >= 180, 'room to draw'); if (touch) for (const q of ['#note .ib', '.link', '.mtags button', '.tip', '.lb', '.menu button[role^=menu]']) { const o = s.of(q); assert.ok(parseFloat(o['min-height'] || o.height) >= 44, `${q} is ${o['min-height'] || o.height}`); }
});
test('an open card lies on no bar and on no other card, on every screen', () => {
  for (const [w, h, touch] of [...Object.values(SCREENS), [360, 640, 1], [768, 1024, 1], [1440, 900, 0], [900, 700, 0], [1280, 800, 1]]) {
    const s = screen({ w, h, touch }), one = w <= 899 || h <= 520, states = [...['sheet', 'params', 'boxcard', 'files', 'layers'].map((q) => [q]), ...(h <= 520 || w <= 899 ? [['gpop'], ['dpop']] : []), ...(one ? [] : ['files', 'layers'].flatMap((l) => ['sheet', 'params', 'boxcard'].map((q) => [l, q])))];
    for (const state of states) { const { out } = boxes(s, { w, h, state }), list = Object.entries(out); for (const q of state) assert.ok(out[q].left >= 0 && out[q].right <= w + 0.5 && out[q].top >= 0 && out[q].bottom <= h + 0.5 && out[q].bottom - out[q].top >= 200, `${q} at ${w} × ${h}: ${JSON.stringify(out[q])}`); for (const [a, p] of list) for (const [b, q] of list) if (a < b) assert.ok(!meet(p, q), `${w} × ${h}, ${state}: ${a} ${JSON.stringify(p)} and ${b} ${JSON.stringify(q)}`); }
  }
});
test('colours made from the theme are worked out where the theme is set, so the light theme has its own', () => {
  const at = (sel) => css.split(sel + '{').slice(1).map((q) => q.slice(0, q.indexOf('}'))).join(';'); for (const k of ['--soft', '--soft2', '--press']) { assert.ok(at('\nbody').includes(k + ':'), `${k} is set on body`); assert.ok(!at(':root').includes(k + ':'), `${k} on :root would stay in the dark theme's ink`); } assert.match(css, /\.sw::before\{[^}]*background:var\(--off-grey\)/, 'a switch has a track when it is off'); assert.match(css, /\.sw\[aria-checked=true\]::before\{background:var\(--acc\)/);
});
test('small capitals are for labels; what is pressed or picked is in sentence case', () => {
  const src = fs.readFileSync(new URL('../src/ui/main.js', import.meta.url), 'utf8'); for (const text of [html, src]) assert.doesNotMatch(text, /chip mono|mono chip/); for (const m of html.matchAll(/<(button|select)\b[^>]*class="([^"]*)"/g)) assert.ok(!m[2].split(' ').includes('mono'), m[0]); assert.doesNotMatch(css, /\.(chip|btn|link)\{[^}]*uppercase/);
});
test('every icon that is asked for is drawn', () => {
  const have = new Set([...html.matchAll(/<symbol id="i-([\w-]+)"/g)].map((m) => m[1])), src = ['main', 'layers', 'actions'].map((f) => fs.readFileSync(new URL(`../src/ui/${f}.js`, import.meta.url), 'utf8')).join('\n'); for (const m of [...html.matchAll(/href="#i-([\w-]+)"/g), ...src.matchAll(/icon\('([\w-]+)'/g), ...src.matchAll(/'#i-([\w-]+)'/g), ...src.matchAll(/row: '([\w-]+)'/g)]) assert.ok(have.has(m[1]), m[1]);
});
test('type is on a short scale, corners are round the same way, and every drop-down has the same chevron', () => {
  const sizes = new Set([...css.matchAll(/font(?:-size)?:[^;}]*?([\d.]+)px/g)].map((m) => Number(m[1]))); assert.ok(Math.min(...sizes) >= 10.5, `smallest ${Math.min(...sizes)}`); assert.ok(sizes.size <= 9, [...sizes].join()); assert.match(css, /\.glass\{[^}]*border-radius:var\(--r\)/); assert.match(css, /--r:20px/);
  assert.doesNotMatch(css, /border(-(top|left|right|bottom))?:1px/, 'no hairlines'); assert.match(css, /select\{[^}]*var\(--chev\)/); assert.match(css, /\.drop\{[^}]*var\(--chev\)/); assert.match(css, /prefers-reduced-motion/);
});
test('the page lets nothing in from outside and runs no words from a file', () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]; assert.match(csp, /object-src 'none'/); assert.match(csp, /base-uri 'none'/); for (const f of ['main', 'layers', 'icon']) assert.doesNotMatch(fs.readFileSync(new URL(`../src/ui/${f}.js`, import.meta.url), 'utf8'), /innerHTML|insertAdjacentHTML|outerHTML|document\.write/, `${f}.js builds the page from elements, never from text read as HTML`);
});
