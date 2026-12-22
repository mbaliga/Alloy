// Copy audit: finds user-visible strings that break the terse-copy limits.
//   node tools/copy-audit.mjs            static scan of index.src.html and src/*.js (no browser)
//   PLAYWRIGHT=... CHROME=... node tools/copy-audit.mjs --dom   adds the built DOM in reachable states (needs `node build.mjs` first)
//   --json prints the findings as JSON; --list prints every finding (default prints the first 40 per kind)
// Limits: label 2 words; tooltip 6 words; i tip 2 sentences of at most 16 words; reply or note: first sentence at most 14 words,
// at most 4 sentences in all; visible prose (hint, note, empty state) at most 14 words and 1 sentence.
// Exit code is 1 when anything is over a limit.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2), WANT_DOM = argv.includes('--dom'), AS_JSON = argv.includes('--json'), LIST = argv.includes('--list');

export const LIMITS = { label: 2, tooltip: 6, tipSentences: 2, tipSentenceWords: 16, replyFirst: 14, replySentences: 4, proseWords: 14 };
export const words = (s) => String(s || '').replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, 'N').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; // symbols alone (+ · —) are not words
// sentences: split at . ! ? followed by a space and a capital, keeping decimals, "e.g." style short forms and units whole
export const sentences = (s) => String(s || '').replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, 'N').replace(/\b(e\.g|i\.e|vs|approx|etc)\./gi, '$1').split(/(?<=[.!?])\s+(?=[A-Z"“(])/).map((x) => x.trim()).filter(Boolean);
const maxSentenceWords = (s) => Math.max(0, ...sentences(s).map(words));

/** Classify one string by where it is used and return the problems (empty = fine). */
export function check(kind, text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim(), out = [];
  if (!t) return out;
  if (kind === 'label') { if (words(t) > LIMITS.label) out.push(`${words(t)} words (max ${LIMITS.label})`); }
  else if (kind === 'tooltip') { if (words(t) > LIMITS.tooltip) out.push(`${words(t)} words (max ${LIMITS.tooltip})`); }
  else if (kind === 'tip') {
    if (sentences(t).length > LIMITS.tipSentences) out.push(`${sentences(t).length} sentences (max ${LIMITS.tipSentences})`);
    if (maxSentenceWords(t) > LIMITS.tipSentenceWords) out.push(`a sentence of ${maxSentenceWords(t)} words (max ${LIMITS.tipSentenceWords})`);
  } else if (kind === 'reply') {
    const s = sentences(t);
    if (words(s[0]) > LIMITS.replyFirst) out.push(`first sentence ${words(s[0])} words (max ${LIMITS.replyFirst})`);
    if (s.length > LIMITS.replySentences) out.push(`${s.length} sentences (max ${LIMITS.replySentences})`);
  } else if (kind === 'prose') {
    if (words(t) > LIMITS.proseWords || sentences(t).length > 1) out.push(`${words(t)} words, ${sentences(t).length} sentences (max ${LIMITS.proseWords}, 1)`);
  }
  return out;
}

const findings = [];
const seen = new Set();
const add = (src, kind, text, where = '') => {
  const t = String(text || '').replace(/\s+/g, ' ').trim(); if (!t || !/[A-Za-z]{3}/.test(t)) return;
  const key = kind + '|' + t; if (seen.has(key)) return; seen.add(key);
  const why = check(kind, t); if (why.length) findings.push({ src, kind, where, text: t, why: why.join('; ') });
};

// ───────── static: HTML ─────────
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&hellip;/g, '…').replace(/&middot;/g, '·');
function scanHtml(file) {
  const html = fs.readFileSync(path.join(root, file), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<svg[\s\S]*?<\/svg>/gi, '');
  for (const t of html.matchAll(/<([a-z0-9]+)\b([^>]*)>/gi)) {
    const isI = t[1].toLowerCase() === 'button' && /class="i"/.test(t[2]); // the i button: its title is the i tip
    for (const m of t[2].matchAll(/\s(data-tip|title|aria-label|placeholder|data-lbl)="([^"]*)"/g)) add(file, isI && m[1] === 'title' ? 'tip' : 'tooltip', decode(m[2]), m[1]);
  }
  for (const m of html.matchAll(/<(button|summary)\b[^>]*>([\s\S]*?)<\/\1>/gi)) { if (/<(?:small|ul|span class)/i.test(m[2])) continue; /* a card: its parts are judged on their own */ add(file, 'label', decode(m[2].replace(/<[^>]+>/g, ' ')), '<' + m[1] + '>'); }
  for (const m of html.matchAll(/<(p|span|div|li|small)\b([^>]*)>([^<]{12,})<\/\1>/gi)) add(file, /class="[^"]*\btip\b/.test(m[2]) ? 'tip' : 'prose', decode(m[3]), '<' + m[1] + '>');
}
scanHtml('index.src.html');

// ───────── static: JS string literals ─────────
// A small tokenizer: skips comments and regex-free code, returns each string literal with the 60 characters of code before it.
function literals(src) {
  const out = []; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '\'' || c === '"' || c === '`') {
      const q = c; let j = i + 1, s = '', depth = 0;
      while (j < n) {
        const x = src[j];
        if (x === '\\') { s += src[j + 1] === 'n' ? ' ' : src[j + 1]; j += 2; continue; }
        if (q === '`' && x === '$' && src[j + 1] === '{') { depth++; s += '${'; j += 2; continue; }
        if (q === '`' && depth && x === '}') { depth--; s += '}'; j++; continue; }
        if (x === q && !depth) break;
        if (x === '\n' && q !== '`') break;
        s += x; j++;
      }
      out.push({ text: s, before: src.slice(Math.max(0, i - 70), i), line: src.slice(0, i).split('\n').length });
      i = j + 1; continue;
    }
    i++;
  }
  return out;
}
const CODEY = /^[\w.#\[\]=:>,*~+^$()\-"' |/%@!?&;{}\\<]*$/; // a selector, class list or other code word list
function kindOf(L) {
  const b = L.before.replace(/\s+$/, '');
  if (/(?:title|placeholder|'aria-label'|aria-label|'data-tip'|tip)\s*:\s*(?:[^,]*\?\s*)?$/.test(b) || /(?:setAttribute\(\s*'(?:title|aria-label|placeholder)'\s*,)\s*$/.test(b) || /\.title\s*=\s*$/.test(b)) return /tip\s*:\s*$/.test(b) && !/'data-tip'\s*:\s*$/.test(b) ? 'tip' : 'tooltip';
  if (/\b(?:tipToggle|env\.tip|tip|discToggle)\(\s*$/.test(b)) return 'tip';
  if (/\b(?:say|addNote|note|reply|status|toast|blip\w*|flash|setStatus|showError|fail|warn|alert|confirmDialog|askConfirm)\(\s*(?:[\w.]+\s*,\s*)?$/.test(b)) return 'reply';
  if (/\b(?:error|message|msg|text|warn|warning|reason|why|summary|detail|body|note|hint|empty|help|desc|description|lede|intro)\s*:\s*$/.test(b)) return 'reply';
  return 'other';
}
// every UI source file; not the op schema and loop prompts written for the model (model.js, design-loop.js), the style sheet, the icon set, the service worker, the extension API reference (docs for package authors), the model catalogue or the test plan (a document exported for a lab, not screen copy)
const SKIP = new Set(['model.js', 'design-loop.js', 'icons.js', 'sw.js', 'ux-style.js', 'ext/api-spec.js', 'models-catalogue.js', 'analysis/testplan.js']);
// forge/src, and the shared core and kernel packages that Forge's sources moved into (CC-11): the same files as before the move
const SRC_DIRS = ['src', '../packages/core/src', '../packages/kernel/src'];
const JS_FILES = SRC_DIRS.flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map(String).filter((f) => /\.js$/.test(f) && !/^(loop|occt)\//.test(f) && !SKIP.has(f)).map((f) => d + '/' + f));
function scanJs(file) {
  if (!fs.existsSync(path.join(root, file))) return;
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  for (const L of literals(src)) {
    if (/copy-audit:keep/.test(L.before)) continue; // model prompts and other text that is not UI copy
    const t = L.text.replace(/\s+/g, ' ').trim();
    if (words(t) < 3 || !/^[A-Z“"(≤≥✕⚠✓•]/.test(t) && !/^[a-z]+ [a-z]+ [a-z]+/.test(t)) continue;
    if (CODEY.test(t) && !/[.!?]/.test(t) && words(t) < 5) continue; // class lists, selectors
    if (/^(?:https?:|[\w-]+\/|[.#][\w-]+)/.test(t) || /[{};=]{2}/.test(t) && !/\$\{/.test(t) || /\bfunction\b|=>/.test(t)) continue;
    let k = kindOf(L);
    if (k === 'other') { if (words(t) > LIMITS.proseWords + 2 && /[a-z]{3}/.test(t) && /\s[a-z]{2,}\s/.test(t)) k = 'reply'; else continue; } // unclassified: only long prose is judged
    add(`${file}:${L.line}`, k, t);
  }
}
for (const f of JS_FILES) scanJs(f);


// ───────── static: package manifests and loop definitions (tips and descriptions the UI shows) ─────────
function scanJson(rel) {
  let d; try { d = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch (_) { return; }
  const walk = (o, key, trail) => {
    if (Array.isArray(o)) o.forEach((v, i) => walk(v, key, trail));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (k === 'agentTools' || k === 'schema') continue; walk(v, k, trail + '.' + k); }
    else if (typeof o === 'string' && /^(tip|description|objective)$/.test(key)) add(rel, 'tip', o, trail); // citations and material notes are provenance and stay verbatim
  };
  walk(d, '', '');
}
for (const dir of ['examples/ext', 'loops', 'analysis']) {
  const base = path.join(root, dir); if (!fs.existsSync(base)) continue;
  for (const f of fs.readdirSync(base, { recursive: true })) if (/\.json$/.test(f) && !/node_modules|package(-lock)?\.json|cases/.test(f)) scanJson(path.join(dir, String(f)));
}

// ───────── DOM: built page, reachable states ─────────
async function scanDom() {
  let chromium;
  try { ({ chromium } = await import(process.env.PLAYWRIGHT || 'playwright')); } catch (_) { console.error('SKIP --dom: Playwright is not available.'); return; }
  const dist = path.join(root, 'dist');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
  const srv = http.createServer((q, s) => { const u0 = q.url.split('?')[0], f = path.join(dist, u0 === '/' ? 'index.html' : u0); if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); }).listen(0);
  const url = `http://localhost:${srv.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('alloy.an.settings', '1'); } catch (_) {} });
  const page = await ctx.newPage(); page.on('dialog', (d) => d.accept()); page.on('pageerror', () => {});
  const collect = () => page.evaluate(() => {
    const out = [], vis = (e) => { for (let p = e; p; p = p.parentElement) { if (p.tagName === 'DETAILS' && !p.open && !(e.tagName === 'SUMMARY' && e.parentElement === p) && !(e.closest('summary'))) return false; if (p.hidden || p.tagName === 'DIALOG' && !p.open) return false; const cs = getComputedStyle(p); if (cs.display === 'none' || cs.visibility === 'hidden') return false; } return true; };
    const nm = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/)[0] : '');
    for (const e of document.querySelectorAll('[title],[data-tip],[aria-label],[placeholder]')) for (const a of ['title', 'data-tip', 'aria-label', 'placeholder']) { const v = e.getAttribute(a); if (v && (a === 'title' && e.classList.contains('i') ? false : true)) out.push({ kind: e.classList.contains('i') ? 'skip' : 'tooltip', text: v, where: nm(e) + '[' + a + ']' }); }
    for (const e of document.querySelectorAll('.tip')) out.push({ kind: 'tip', text: e.textContent, where: nm(e) });
    for (const e of document.querySelectorAll('.i[title]')) out.push({ kind: 'tip', text: e.getAttribute('title'), where: nm(e) + '[title]' });
    /* menu entries (.mi), import options (.opt) and cards (.kcard) are names of things; their parts are judged separately */ for (const e of document.querySelectorAll('button,summary,[role=tab],[role=switch],.chip')) { if (!vis(e) || e.closest('.tip,.chips.starter') || e.matches('.mi,.opt,.kcard') || e.querySelector('div,p,h1,h2,h3,h4,small')) continue; const t = [...e.childNodes].filter((n) => n.nodeType === 3 || n.nodeType === 1 && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(n.tagName)).map((n) => n.textContent).join(' '); out.push({ kind: 'label', text: t, where: nm(e) }); }
    for (const e of document.querySelectorAll('.chips.starter .chip')) if (vis(e)) out.push({ kind: 'tooltip', text: e.textContent, where: 'starter chip' });
    const prose = 'p,.hint,.note,.fhint,.sub,.faint,.empty,.txt,.warn,.err,.msg,li,.lede,[role=status],[role=alert]';
    for (const e of document.querySelectorAll(prose)) { if (!vis(e) || e.closest('.tip') || e.querySelector(prose)) continue; out.push({ kind: e.closest('#reply') ? 'reply' : 'prose', text: e.textContent, where: nm(e) }); }
    return out.filter((x) => x.kind !== 'skip');
  });
  const state = async (name, fn) => { try { if (fn) await fn(); await page.waitForTimeout(300); for (const x of await collect()) add('dom:' + name, x.kind, x.text, x.where); } catch (e) { console.error('state ' + name + ': ' + e.message.split('\n')[0]); } };
  const ask = async (t) => { await page.fill('#ask', t); await page.evaluate(() => document.querySelector('#ask').dispatchEvent(new Event('input', { bubbles: true }))); await page.click('#send'); await page.waitForTimeout(2500); };
  const esc = async () => { await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close())).catch(() => {}); };
  await page.goto(url + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await state('first load');
  await state('first load (no start)', async () => { await page.goto(url); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 }); });
  for (const [name, sel] of [['settings', '#gear'], ['export menu', '#exp'], ['new menu', '#new'], ['template menu', '#tmpl'], ['import', '#imp'], ['offline', '#offl'], ['more actions', '#hmore']]) await state(name, async () => { await page.click(sel, { timeout: 3000 }); }).then(esc);
  await page.goto(url + '?start=box'); await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 60000 });
  await state('after design', async () => { await ask('make an enclosure for a board 60 by 40 by 12 mm, 2 mm walls'); await page.waitForFunction(() => window.__af.S.result && window.__af.S.result.bodies.length, null, { timeout: 120000 }); });
  await state('after refinement', async () => { await ask('add a lid and make the walls 3 mm'); });
  await state('after nonsense', async () => { await ask('qwerty zxcv'); });
  for (const p of ['layers', 'params', 'check', 'inspect', 'more']) await state('pane ' + p, async () => { await page.evaluate((p) => { document.querySelector('#pt-design')?.click(); document.querySelector(`[data-pane=${p}]`)?.click(); }, p); });
  await state('kernel dialog', async () => { await page.evaluate(() => document.querySelector('#n-kernel')?.click()); });
  await esc();
  await state('analysis picker', async () => { await page.click('#t-an'); });
  await state('heat', async () => { await page.evaluate(() => window.__af.openAnalysis('thermal', { run: true })); await page.waitForFunction(() => window.__af.analyze.state.result || window.__af.analyze.state.error, null, { timeout: 120000 }); });
  await state('airflow', async () => { await page.evaluate(() => window.__af.openAnalysis('airflow', { run: true })); await page.waitForFunction(() => window.__af.analyze.state.result || window.__af.analyze.state.error, null, { timeout: 120000 }); });
  await state('loops', async () => { await page.click('#pt-loops'); });
  await state('part select', async () => { await page.evaluate(() => document.querySelector('#pf-pick')?.click()); });
  await browser.close(); srv.close();
}
if (WANT_DOM) await scanDom();

// ───────── report ─────────
const byKind = {}; for (const f of findings) (byKind[f.kind] ||= []).push(f);
if (AS_JSON) console.log(JSON.stringify({ total: findings.length, byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, v.length])), findings }, null, 1));
else {
  for (const [k, v] of Object.entries(byKind)) { console.log(`\n== ${k}: ${v.length} over limit`); for (const f of LIST ? v : v.slice(0, 40)) console.log(`- [${f.src}${f.where ? ' ' + f.where : ''}] ${f.why}\n    ${f.text.slice(0, 200)}`); }
  console.log(`\nTOTAL over limit: ${findings.length}` + (WANT_DOM ? '' : ' (static scan; add --dom for the built page)'));
}
process.exit(findings.length ? 1 : 0);
